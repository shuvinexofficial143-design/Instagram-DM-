-- Versioned automation configuration history. This migration is additive:
-- existing automation rows, customer data and delivery counters are preserved.
create table if not exists public.autoreply_automation_versions (
  workspace_id text not null,
  automation_id text not null,
  version bigint not null check (version > 0),
  channel text not null check (channel in ('draft','live')),
  snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
  created_at timestamptz not null default now(),
  primary key (workspace_id, automation_id, version)
);
create index if not exists autoreply_automation_versions_recent
  on public.autoreply_automation_versions(workspace_id, automation_id, version desc);
-- Preserve a rollback point for every existing automation without rewriting it.
insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
select d.user_id,d.id,1,case when d.data->>'status'='active' then 'live' else 'draft' end,d.data
from public.autoreply_documents d
where d.collection='automations' and jsonb_typeof(d.data)='object'
on conflict(workspace_id,automation_id,version) do nothing;
alter table public.autoreply_automation_versions enable row level security;
revoke all on public.autoreply_automation_versions from public, anon, authenticated;
grant select, insert, delete on public.autoreply_automation_versions to service_role;

-- Preserve the existing transaction, billing check and one-active-AI invariant,
-- while recording every accepted configuration in the same transaction.
create or replace function public.autoreply_save_automation(p_user_id text,p_automation jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 rule_id text:=p_automation->>'id'; name text:=btrim(p_automation->>'name'); kind text:=p_automation->>'trigger_type';
 current_data jsonb; saved jsonb; limits jsonb; paused jsonb:='[]'; total integer;
 next_version bigint; version_channel text; paused_row record; paused_version bigint; live_version bigint; paused_snapshot jsonb; save_as_separate_draft boolean:=false;
 stamp text:=to_char(clock_timestamp() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
 if rule_id is null or rule_id !~ '^auto_[a-zA-Z0-9_-]{4,}$' or coalesce(name,'')='' or length(name)>120
 or kind is null or kind not in ('dm','comment','story_reply','dm_ai_conversation')
 or coalesce(p_automation->>'status','') not in ('active','paused')
 or jsonb_typeof(p_automation->'actions') is distinct from 'array'
 then return jsonb_build_object('ok',false,'status',400,'error','Enter a valid automation name, type, status and actions.');end if;
 if length(p_automation::text)>100000 or jsonb_array_length(p_automation->'actions') not between 1 and 20 then
  return jsonb_build_object('ok',false,'status',400,'error','Use between 1 and 20 actions within the automation size limit.');end if;
 if exists(select 1 from jsonb_array_elements(p_automation->'actions') a
 where coalesce(a->>'type','') not in ('send_dm','reply_comment','ai_chatbot','add_delay','add_tag','auto_like_comment')) then
  return jsonb_build_object('ok',false,'status',400,'error','Unsupported automation action.');end if;
 perform pg_advisory_xact_lock(hashtextextended('autoreply_automation_status:'||p_user_id,0));
 select data into current_data from public.autoreply_documents where user_id=p_user_id and collection='automations' and id=rule_id for update;
 save_as_separate_draft:=coalesce(current_data->>'status'='active',false) and p_automation->>'status'='paused';
 if exists(select 1 from public.autoreply_documents d where d.user_id=p_user_id and d.collection='automations' and d.id<>rule_id and lower(btrim(d.data->>'name'))=lower(name)) then
  return jsonb_build_object('ok',false,'status',409,'code','AUTOMATION_NAME_EXISTS','error','Another automation already uses this name. Choose a different name.');end if;
 limits:=public.autoreply_billing_entitlement(p_user_id);
 if limits is null then raise exception 'Automation allowance unavailable';end if;
 if current_data is null and limits->'automationLimit' is distinct from 'null'::jsonb then
  select count(*) into total from public.autoreply_documents where user_id=p_user_id and collection='automations';
  if total>=coalesce((limits->>'automationLimit')::integer,0) then
   return jsonb_build_object('ok',false,'status',403,'code','AUTOMATION_LIMIT_REACHED','error','This plan''s automation limit has been reached. Upgrade to add more automations.');end if;
 end if;
 saved:=(p_automation-'id'-'stats'-'created_at'-'updated_at'-'config_version'-'config_channel')||jsonb_build_object('name',name,'created_at',coalesce(current_data->>'created_at',stamp),'updated_at',stamp,
  'stats',coalesce(current_data->'stats','{"runs":0,"dms_sent":0,"unique_users":0,"open_rate":-1}'::jsonb));
 if kind='dm_ai_conversation' and saved->>'status'='active' then
  for paused_row in
   update public.autoreply_documents d set data=d.data||jsonb_build_object('status','paused','updated_at',stamp)
   where d.user_id=p_user_id and d.collection='automations' and d.id<>rule_id
    and d.data->>'trigger_type'='dm_ai_conversation' and d.data->>'status'='active'
   returning d.id,d.data
  loop
   paused:=paused||jsonb_build_array(paused_row.id);
   select coalesce(max(v.version),0)+1 into paused_version from public.autoreply_automation_versions v
    where v.workspace_id=p_user_id and v.automation_id=paused_row.id;
   update public.autoreply_documents set data=data||jsonb_build_object('config_version',paused_version,'config_channel','live','live_version',paused_version)
    where user_id=p_user_id and collection='automations' and id=paused_row.id returning data into paused_snapshot;
   insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
    values(p_user_id,paused_row.id,paused_version,'live',paused_snapshot);
  end loop;
 end if;
 version_channel:=case when saved->>'status'='active' then 'live' else 'draft' end;
 select coalesce(max(v.version),0)+1 into next_version from public.autoreply_automation_versions v
  where v.workspace_id=p_user_id and v.automation_id=rule_id;
 select max(v.version) into live_version from public.autoreply_automation_versions v
  where v.workspace_id=p_user_id and v.automation_id=rule_id and v.channel='live';
 if save_as_separate_draft then
  -- Saving a draft for an already-live rule must not pause or overwrite its
  -- running configuration. The draft is versioned independently and can be
  -- explicitly restored as paused before publishing.
  saved:=saved||jsonb_build_object('config_version',next_version,'config_channel','draft',
   'live_version',coalesce(live_version,1),'draft_version',next_version);
  insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
   values(p_user_id,rule_id,next_version,'draft',saved);
  current_data:=current_data||jsonb_build_object(
   'config_version',coalesce(nullif(current_data->>'config_version','')::bigint,live_version,1),
   'config_channel','live',
   'live_version',coalesce(nullif(current_data->>'live_version','')::bigint,live_version,1),
   'draft_version',next_version,'draft_updated_at',stamp);
  update public.autoreply_documents set data=current_data
   where user_id=p_user_id and collection='automations' and id=rule_id;
  delete from public.autoreply_automation_versions v where v.workspace_id=p_user_id and v.automation_id=rule_id
   and v.version <= greatest(0,next_version-50);
  return jsonb_build_object('ok',true,'automation',current_data||jsonb_build_object('id',rule_id),
   'configVersion',current_data->>'config_version','configChannel','live','draftVersion',next_version,'savedAsDraft',true,'pausedAutomationIds','[]'::jsonb);
 end if;
 if version_channel='live' then
  saved:=saved||jsonb_build_object('config_version',next_version,'config_channel','live','live_version',next_version,'draft_version',null);
 else
  saved:=saved||jsonb_build_object('config_version',next_version,'config_channel','draft','live_version',live_version,'draft_version',next_version);
 end if;
 insert into public.autoreply_documents(user_id,collection,id,data) values(p_user_id,'automations',rule_id,saved)
 on conflict(user_id,collection,id) do update set data=excluded.data returning data into saved;
 insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
  values(p_user_id,rule_id,next_version,version_channel,saved);
 delete from public.autoreply_automation_versions v where v.workspace_id=p_user_id and v.automation_id=rule_id
  and v.version <= greatest(0,next_version-50);
 return jsonb_build_object('ok',true,'automation',saved||jsonb_build_object('id',rule_id),
  'configVersion',next_version,'configChannel',version_channel,'pausedAutomationIds',paused);
end $$;
revoke all on function public.autoreply_save_automation(text,jsonb) from public,anon,authenticated;
grant execute on function public.autoreply_save_automation(text,jsonb) to service_role;

-- A status transition is serialized with saves and is recorded as a new version.
create or replace function public.autoreply_set_automation_status(p_user_id text,p_automation_id text,p_status text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_data jsonb; v_paused jsonb:='[]'::jsonb; v_row record; v_version bigint; v_channel text;
 v_now text:=to_char(clock_timestamp() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); paused_snapshot jsonb;
begin
 if p_status is null or p_status not in ('active','paused') then raise exception 'Invalid automation status'; end if;
 perform pg_advisory_xact_lock(hashtextextended('autoreply_automation_status:'||p_user_id,0));
 select data into v_data from public.autoreply_documents where user_id=p_user_id and collection='automations' and id=p_automation_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if p_status='active' and jsonb_typeof(v_data->'actions') is distinct from 'array' then
  return jsonb_build_object('ok',false,'reason','invalid_configuration');
 end if;
 if p_status='active' and v_data->>'trigger_type'='dm_ai_conversation' then
  for v_row in
   update public.autoreply_documents d set data=d.data||jsonb_build_object('status','paused','updated_at',v_now)
   where d.user_id=p_user_id and d.collection='automations' and d.id<>p_automation_id
    and d.data->>'trigger_type'='dm_ai_conversation' and d.data->>'status'='active'
   returning d.id,d.data
  loop
   v_paused:=v_paused||jsonb_build_array(v_row.id);
   select coalesce(max(version),0)+1 into v_version from public.autoreply_automation_versions
    where workspace_id=p_user_id and automation_id=v_row.id;
   update public.autoreply_documents set data=data||jsonb_build_object('config_version',v_version,'config_channel','live','live_version',v_version)
    where user_id=p_user_id and collection='automations' and id=v_row.id returning data into paused_snapshot;
   insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
    values(p_user_id,v_row.id,v_version,'live',paused_snapshot);
  end loop;
 end if;
 update public.autoreply_documents d set data=d.data||jsonb_build_object('status',p_status,'updated_at',v_now)
 where d.user_id=p_user_id and d.collection='automations' and d.id=p_automation_id returning data into v_data;
 select coalesce(max(version),0)+1 into v_version from public.autoreply_automation_versions
  where workspace_id=p_user_id and automation_id=p_automation_id;
 v_channel:=case when p_status='active' then 'live' else coalesce(v_data->>'config_channel','draft') end;
 v_data:=v_data||jsonb_build_object('config_version',v_version,'config_channel',v_channel,
  'live_version',case when p_status='active' then to_jsonb(v_version) else coalesce(v_data->'live_version','null'::jsonb) end,
  'draft_version',case when p_status='active' then 'null'::jsonb else coalesce(v_data->'draft_version','null'::jsonb) end);
 update public.autoreply_documents set data=v_data
  where user_id=p_user_id and collection='automations' and id=p_automation_id;
 insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
  values(p_user_id,p_automation_id,v_version,v_channel,v_data);
 return jsonb_build_object('ok',true,'automation',v_data||jsonb_build_object('id',p_automation_id),
  'configVersion',v_version,'configChannel',v_channel,'pausedAutomationIds',v_paused);
end;
$$;
revoke all on function public.autoreply_set_automation_status(text,text,text) from public,anon,authenticated;
grant execute on function public.autoreply_set_automation_status(text,text,text) to service_role;

-- Rollback is deliberately draft-only. It cannot silently reactivate live messaging.
create or replace function public.autoreply_rollback_automation(p_user_id text,p_automation_id text,p_version bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare current_data jsonb; source_snapshot jsonb; restored jsonb; next_version bigint;
 stamp text:=to_char(clock_timestamp() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
 if p_version is null or p_version<1 then return jsonb_build_object('ok',false,'reason','invalid_version');end if;
 perform pg_advisory_xact_lock(hashtextextended('autoreply_automation_status:'||p_user_id,0));
 select data into current_data from public.autoreply_documents
  where user_id=p_user_id and collection='automations' and id=p_automation_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','not_found');end if;
 select snapshot into source_snapshot from public.autoreply_automation_versions
  where workspace_id=p_user_id and automation_id=p_automation_id and version=p_version;
 if not found then return jsonb_build_object('ok',false,'reason','version_not_found');end if;
 if jsonb_typeof(source_snapshot->'actions') is distinct from 'array' then
  return jsonb_build_object('ok',false,'reason','invalid_version_snapshot');end if;
 restored:=(source_snapshot-'config_version'-'config_channel'-'stats'-'created_at'-'updated_at')
  ||jsonb_build_object('status','paused','stats',coalesce(current_data->'stats','{"runs":0,"dms_sent":0,"unique_users":0,"open_rate":-1}'::jsonb),
   'created_at',coalesce(current_data->>'created_at',stamp),'updated_at',stamp);
 select coalesce(max(version),0)+1 into next_version from public.autoreply_automation_versions
  where workspace_id=p_user_id and automation_id=p_automation_id;
 restored:=restored||jsonb_build_object('config_version',next_version,'config_channel','draft',
  'draft_version',next_version,'live_version',coalesce(current_data->'live_version','null'::jsonb));
 update public.autoreply_documents set data=restored
  where user_id=p_user_id and collection='automations' and id=p_automation_id;
 insert into public.autoreply_automation_versions(workspace_id,automation_id,version,channel,snapshot)
  values(p_user_id,p_automation_id,next_version,'draft',restored);
 delete from public.autoreply_automation_versions where workspace_id=p_user_id and automation_id=p_automation_id
  and version <= greatest(0,next_version-50);
 return jsonb_build_object('ok',true,'automation',restored||jsonb_build_object('id',p_automation_id),
  'configVersion',next_version,'configChannel','draft','restoredFromVersion',p_version);
end $$;
revoke all on function public.autoreply_rollback_automation(text,text,bigint) from public,anon,authenticated;
grant execute on function public.autoreply_rollback_automation(text,text,bigint) to service_role;
notify pgrst,'reload schema';


-- Deleting a rule also deletes its retained prompt snapshots, in the same transaction.
create or replace function public.autoreply_delete_automation(p_user_id text,p_automation_id text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare deleted_count integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('autoreply_automation_status:'||p_user_id,0));
 delete from public.autoreply_documents where user_id=p_user_id and collection='automations' and id=p_automation_id;
 get diagnostics deleted_count=row_count;
 if deleted_count=0 then return jsonb_build_object('ok',false,'reason','not_found');end if;
 delete from public.autoreply_automation_versions where workspace_id=p_user_id and automation_id=p_automation_id;
 return jsonb_build_object('ok',true,'automationId',p_automation_id);
end $$;
revoke all on function public.autoreply_delete_automation(text,text) from public,anon,authenticated;
grant execute on function public.autoreply_delete_automation(text,text) to service_role;
notify pgrst,'reload schema';
