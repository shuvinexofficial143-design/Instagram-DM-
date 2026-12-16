-- Always evaluate the newest allowance first. Filtering expired "extra" rows
-- before ordering can resurrect an older custom/unlimited override.
create or replace function public.autoreply_billing_entitlement(p_workspace_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path=''
as $$
declare
  base jsonb := public.autoreply_plan_entitlement(p_workspace_id);
  adjustment public.autoreply_ai_allowance_history%rowtype;
begin
  select *
    into adjustment
    from public.autoreply_ai_allowance_history
   where owner_id = public.autoreply_usage_owner(p_workspace_id)
   order by id desc
   limit 1;

  -- An expired latest override must fall back to the purchased/base plan,
  -- never to an older administrator override.
  if not found
     or adjustment.mode = 'plan'
     or (adjustment.expires_at is not null and adjustment.expires_at <= now()) then
    return base;
  end if;

  if adjustment.mode = 'once' then
    base := base || jsonb_build_object(
      'aiUsed',
      (
        select count(*)
          from public.autoreply_delivery_quota_reservations
         where owner_user_id = adjustment.owner_id
           and is_ai
           and state in ('sent', 'reserved')
           and created_at >= adjustment.created_at
      )
    );
  end if;

  return base || jsonb_build_object(
    'aiAllowanceMode', adjustment.mode,
    'aiAllowanceExpiresAt', adjustment.expires_at,
    'aiLimit', case when adjustment.mode = 'off' then 0 else adjustment.reply_limit end
  );
end;
$$;

revoke all on function public.autoreply_billing_entitlement(text) from public, anon, authenticated;
grant execute on function public.autoreply_billing_entitlement(text) to service_role;
notify pgrst, 'reload schema';
