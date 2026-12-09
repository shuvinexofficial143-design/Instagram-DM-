-- Durable, one-shot AI DM follow-ups. A new inbound customer message cancels
-- any pending or leased follow-up before it can be dispatched.
create table if not exists public.autoreply_dm_followups (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  automation_id text not null,
  sender_id text not null,
  last_inbound_at timestamptz not null,
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','processing','sent','cancelled','failed','unknown')),
  lease_id uuid,
  lease_until timestamptz,
  message_id text,
  reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,automation_id,sender_id)
);
create index if not exists autoreply_dm_followups_due_idx
  on public.autoreply_dm_followups(due_at,created_at) where status='pending';
alter table public.autoreply_dm_followups enable row level security;
revoke all on public.autoreply_dm_followups from public,anon,authenticated;
grant select,insert,update,delete on public.autoreply_dm_followups to service_role;

create or replace function public.autoreply_schedule_dm_followup(
  p_workspace_id text,p_automation_id text,p_sender_id text,p_last_inbound_at timestamptz,p_delay_minutes integer
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
  if p_delay_minutes not between 5 and 720 or p_last_inbound_at is null then raise exception 'Invalid follow-up schedule'; end if;
  if not exists(
    select 1 from public.autoreply_documents d,
      lateral jsonb_array_elements(coalesce(d.data->'actions','[]'::jsonb)) a
    where d.user_id=p_workspace_id and d.collection='automations' and d.id=p_automation_id
      and d.data->>'status'='active' and a->>'type'='ai_chatbot' and a->'followup_enabled'='true'::jsonb
  ) then return null; end if;
  insert into public.autoreply_dm_followups(workspace_id,automation_id,sender_id,last_inbound_at,due_at,status,lease_id,lease_until,message_id,reason,updated_at)
  values(p_workspace_id,p_automation_id,p_sender_id,p_last_inbound_at,now()+make_interval(mins=>p_delay_minutes),'pending',null,null,null,'',now())
  on conflict(workspace_id,automation_id,sender_id) do update set
    last_inbound_at=excluded.last_inbound_at,due_at=excluded.due_at,status='pending',lease_id=null,lease_until=null,message_id=null,reason='',updated_at=now()
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.autoreply_schedule_dm_followup(text,text,text,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.autoreply_schedule_dm_followup(text,text,text,timestamptz,integer) to service_role;

create or replace function public.autoreply_cancel_dm_followups_on_inbound()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.collection='inbox_messages' and new.data->>'direction'='in' then
    update public.autoreply_dm_followups set status='cancelled',lease_id=null,lease_until=null,reason='Customer replied',updated_at=now()
    where workspace_id=new.user_id and sender_id=coalesce(new.data->>'from_ig_id',new.id) and status in ('pending','processing');
  elsif new.collection='inbox_messages' and new.data->>'direction'='out' and new.data->'is_automated' is distinct from 'true'::jsonb then
    update public.autoreply_dm_followups set status='cancelled',lease_id=null,lease_until=null,reason='Human replied',updated_at=now()
    where workspace_id=new.user_id and sender_id=coalesce(new.data->>'from_ig_id',new.id) and status in ('pending','processing');
  elsif new.collection='ai_thread_controls' and new.data->'paused'='true'::jsonb then
    update public.autoreply_dm_followups set status='cancelled',lease_id=null,lease_until=null,reason='AI paused or handed off',updated_at=now()
    where workspace_id=new.user_id and sender_id=new.id and status in ('pending','processing');
  end if;
  return new;
end $$;
drop trigger if exists autoreply_cancel_dm_followups_after_inbound on public.autoreply_documents;
create trigger autoreply_cancel_dm_followups_after_inbound
after insert or update of data,collection on public.autoreply_documents
for each row execute function public.autoreply_cancel_dm_followups_on_inbound();

create or replace function public.autoreply_claim_dm_followups(p_limit integer default 5)
returns table(id uuid,lease_id uuid,workspace_id text,automation_id text,sender_id text,last_inbound_at timestamptz,ai_system_instruction text)
language plpgsql security invoker set search_path='' as $$
begin
  update public.autoreply_dm_followups f set status='unknown',reason='Worker lease expired; delivery was not retried to prevent duplicates.',updated_at=now()
  where f.status='processing' and f.lease_until<now();
  return query
  with candidates as (
    select f.id from public.autoreply_dm_followups f
    join public.autoreply_documents d on d.user_id=f.workspace_id and d.collection='automations' and d.id=f.automation_id and d.data->>'status'='active'
    cross join lateral jsonb_array_elements(coalesce(d.data->'actions','[]'::jsonb)) a
    where f.status='pending' and f.due_at<=now() and f.last_inbound_at>now()-interval '24 hours'
      and a->>'type'='ai_chatbot' and a->'followup_enabled'='true'::jsonb
      and not exists(select 1 from public.autoreply_documents m where m.user_id=f.workspace_id and m.collection='inbox_messages'
        and m.data->>'direction'='in' and m.data->>'from_ig_id'=f.sender_id
        and public.autoreply_campaign_message_time(m.data->>'timestamp')>f.last_inbound_at)
      and not exists(select 1 from public.autoreply_documents c where c.user_id=f.workspace_id and c.collection='ai_thread_controls'
        and c.id=f.sender_id and c.data->'paused'='true'::jsonb)
    order by f.due_at,f.created_at limit least(greatest(p_limit,1),10) for update of f skip locked
  ),claimed as (
    update public.autoreply_dm_followups f set status='processing',lease_id=gen_random_uuid(),lease_until=now()+interval '4 minutes',updated_at=now()
    from candidates c where f.id=c.id returning f.*
  )
  select c.id,c.lease_id,c.workspace_id,c.automation_id,c.sender_id,c.last_inbound_at,a->>'ai_system_instruction'
  from claimed c join public.autoreply_documents d on d.user_id=c.workspace_id and d.collection='automations' and d.id=c.automation_id
  cross join lateral jsonb_array_elements(coalesce(d.data->'actions','[]'::jsonb)) a where a->>'type'='ai_chatbot';
end $$;
revoke all on function public.autoreply_claim_dm_followups(integer) from public,anon,authenticated;
grant execute on function public.autoreply_claim_dm_followups(integer) to service_role;

create or replace function public.autoreply_dm_followup_still_due(p_id uuid,p_lease uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
  select 1 from public.autoreply_dm_followups f
  join public.autoreply_documents d on d.user_id=f.workspace_id and d.collection='automations' and d.id=f.automation_id and d.data->>'status'='active'
  join public.autoreply_instagram_tokens t on t.user_id=f.workspace_id and nullif(t.account->>'access_token','') is not null
  where f.id=p_id and f.lease_id=p_lease and f.status='processing' and f.lease_until>now() and f.last_inbound_at>now()-interval '24 hours'
    and exists(select 1 from jsonb_array_elements(coalesce(d.data->'actions','[]'::jsonb)) a where a->>'type'='ai_chatbot' and a->'followup_enabled'='true'::jsonb)
    and not exists(select 1 from public.autoreply_documents m where m.user_id=f.workspace_id and m.collection='inbox_messages'
      and m.data->>'direction'='in' and m.data->>'from_ig_id'=f.sender_id
      and public.autoreply_campaign_message_time(m.data->>'timestamp')>f.last_inbound_at)
    and not exists(select 1 from public.autoreply_documents c where c.user_id=f.workspace_id and c.collection='ai_thread_controls'
      and c.id=f.sender_id and c.data->'paused'='true'::jsonb)
 );
$$;
revoke all on function public.autoreply_dm_followup_still_due(uuid,uuid) from public,anon,authenticated;
grant execute on function public.autoreply_dm_followup_still_due(uuid,uuid) to service_role;

create or replace function public.autoreply_finish_dm_followup(p_id uuid,p_lease uuid,p_status text,p_message_id text,p_text text,p_reason text default '')
returns void language plpgsql security invoker set search_path='' as $$
declare v_job public.autoreply_dm_followups%rowtype;
begin
 if p_status not in ('sent','cancelled','failed','unknown') then raise exception 'Invalid follow-up status'; end if;
 update public.autoreply_dm_followups set status=p_status,message_id=p_message_id,reason=left(coalesce(p_reason,''),500),lease_id=null,lease_until=null,updated_at=now()
 where id=p_id and lease_id=p_lease and status='processing' returning * into v_job;
 if not found or p_status<>'sent' then return; end if;
 insert into public.autoreply_documents(user_id,collection,id,data)
 values(v_job.workspace_id,'inbox_messages',p_message_id,jsonb_build_object(
   'from_ig_id',v_job.sender_id,'message_text',left(coalesce(p_text,''),1000),'direction','out','is_automated',true,
   'automation_id',v_job.automation_id,'is_read',true,'delivery_status','sent','is_followup',true,
   'timestamp',to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
 on conflict(user_id,collection,id) do nothing;
end $$;
revoke all on function public.autoreply_finish_dm_followup(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.autoreply_finish_dm_followup(uuid,uuid,text,text,text,text) to service_role;

create or replace function public.autoreply_dispatch_dm_followup_worker() returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.autoreply_dm_followups where status='pending' and due_at<=now()) then
  perform net.http_post(url:='https://dwgxmmftybxwpurgsxkx.supabase.co/functions/v1/instagram-dm-followup-worker',
   headers:=jsonb_build_object('Content-Type','application/json','x-campaign-cron',(select decrypted_secret from vault.decrypted_secrets where name='autoreply_campaign_worker_secret')),
   body:='{}'::jsonb,timeout_milliseconds:=90000);
 end if;
end $$;
revoke all on function public.autoreply_dispatch_dm_followup_worker() from public,anon,authenticated;
grant execute on function public.autoreply_dispatch_dm_followup_worker() to service_role;
select cron.schedule('autoreply-dm-followup-worker','* * * * *','select public.autoreply_dispatch_dm_followup_worker()');
notify pgrst,'reload schema';
