CREATE OR REPLACE FUNCTION public.autoreply_admin_set_trial(
  p_workspace text,
  p_actor uuid,
  p_mode text,
  p_message_limit integer DEFAULT NULL,
  p_ai_limit integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  owner text := public.autoreply_usage_owner(p_workspace);
  trial_expiry timestamptz;
  changed boolean := false;
BEGIN
  IF current_user NOT IN ('service_role','postgres') THEN
    RAISE EXCEPTION 'Service role required' USING errcode = '42501';
  END IF;
  IF owner IS NULL OR owner = '' THEN
    RAISE EXCEPTION 'Customer workspace required';
  END IF;
  IF autoreply_private.owner_is_administrator(p_workspace) THEN
    RAISE EXCEPTION 'Administrator workspaces cannot receive customer trials';
  END IF;

  IF p_mode = 'grant' THEN
    IF p_actor IS NULL OR p_message_limit IS NULL OR p_message_limit < 0
       OR p_ai_limit IS NULL OR p_ai_limit < 0 THEN
      RAISE EXCEPTION 'Valid message and AI reply limits are required';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.autoreply_billing_subscriptions
      WHERE owner_user_id = owner
        AND plan_id IN ('starter','pro','business')
        AND expires_at > now()
    ) THEN
      RAISE EXCEPTION 'Customer already has an active paid plan';
    END IF;

    trial_expiry := now() + interval '7 days';
    INSERT INTO public.autoreply_trial_entitlements(
      owner_user_id,message_limit,ai_limit,starts_at,expires_at,status,
      created_by,updated_by,created_at,updated_at
    )
    VALUES(owner,p_message_limit,p_ai_limit,now(),trial_expiry,'active',p_actor,p_actor,now(),now())
    ON CONFLICT(owner_user_id) DO UPDATE SET
      message_limit=excluded.message_limit,
      ai_limit=excluded.ai_limit,
      starts_at=excluded.starts_at,
      expires_at=excluded.expires_at,
      status='active',
      updated_by=excluded.updated_by,
      updated_at=now();

    RETURN jsonb_build_object(
      'ok',true,'trialActive',true,'expiresAt',trial_expiry,
      'messageLimit',p_message_limit,'aiLimit',p_ai_limit
    );
  ELSIF p_mode = 'revoke' THEN
    UPDATE public.autoreply_trial_entitlements
       SET status='revoked',updated_by=p_actor,updated_at=now()
     WHERE owner_user_id=owner AND status='active';
    changed := FOUND;
    RETURN jsonb_build_object('ok',true,'revoked',changed);
  END IF;

  RAISE EXCEPTION 'Unsupported trial action';
END
$function$;
