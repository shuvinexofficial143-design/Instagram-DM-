CREATE TABLE public.autoreply_trial_entitlements (
  owner_user_id text PRIMARY KEY,
  message_limit integer NOT NULL CHECK (message_limit >= 0),
  ai_limit integer NOT NULL CHECK (ai_limit >= 0),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_by uuid NOT NULL,
  updated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > starts_at)
);

ALTER TABLE public.autoreply_trial_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.autoreply_trial_entitlements FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.autoreply_trial_entitlements TO service_role;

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

REVOKE ALL ON FUNCTION public.autoreply_admin_set_trial(text,uuid,text,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autoreply_admin_set_trial(text,uuid,text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.autoreply_billing_entitlement_metered(p_workspace_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  owner_id text := public.autoreply_usage_owner(p_workspace_id);
  s public.autoreply_billing_subscriptions%rowtype;
  p public.autoreply_plans%rowtype;
  t public.autoreply_trial_entitlements%rowtype;
  usage jsonb;
  has_paid_subscription boolean := false;
  has_subscription boolean := false;
  carry boolean := false;
  normal_used integer;
  ai_used integer;
  normal_limit integer;
  ai_limit integer;
  trial_status text := 'none';
BEGIN
  SELECT * INTO t
  FROM public.autoreply_trial_entitlements
  WHERE owner_user_id=owner_id;

  SELECT * INTO s
  FROM public.autoreply_billing_subscriptions
  WHERE owner_user_id=owner_id
    AND plan_id IN ('starter','pro','business')
    AND expires_at > now();
  has_paid_subscription := FOUND;

  IF NOT has_paid_subscription
     AND t.owner_user_id IS NOT NULL
     AND t.status='active'
     AND t.starts_at <= now()
     AND t.expires_at > now() THEN
    SELECT * INTO p FROM public.autoreply_plans WHERE id='free';
    IF NOT FOUND THEN RAISE EXCEPTION 'Free plan configuration unavailable'; END IF;
    usage := public.autoreply_get_usage(owner_id);
    ai_used := greatest(0,coalesce((usage->>'ai_replies')::integer,0));
    normal_used := greatest(0,coalesce((usage->>'total_messages')::integer,0)-ai_used);
    RETURN jsonb_build_object(
      'plan','trial','planName','7-day trial','priceInr',0,'billingDays',7,
      'normalUsed',normal_used,'normalLimit',t.message_limit,
      'totalUsed',normal_used,'totalLimit',t.message_limit,
      'aiUsed',ai_used,'aiLimit',t.ai_limit,
      'accounts',p.instagram_accounts,'automationLimit',p.automations_limit,
      'expiresAt',t.expires_at,'renewal','none','source','admin_trial',
      'baseMessageLimit',t.message_limit,'baseAiLimit',t.ai_limit,
      'freeBonusMessages',0,'freeBonusAi',0,'freeBonusExpiresAt',null,
      'trialActive',true,'trialStatus','active','trialStartedAt',t.starts_at,
      'trialExpiresAt',t.expires_at,'trialMessageLimit',t.message_limit,
      'trialAiLimit',t.ai_limit
    );
  END IF;

  IF NOT has_paid_subscription THEN
    SELECT * INTO s
    FROM public.autoreply_billing_subscriptions
    WHERE owner_user_id=owner_id
      AND plan_id='free'
      AND expires_at > now();
    has_subscription := FOUND;
  END IF;

  SELECT * INTO p FROM public.autoreply_plans WHERE id=coalesce(s.plan_id,'free');
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan configuration unavailable'; END IF;

  usage := public.autoreply_get_usage(owner_id);
  ai_used := greatest(0,coalesce((usage->>'ai_replies')::integer,0));
  normal_used := greatest(0,coalesce((usage->>'total_messages')::integer,0)-ai_used);
  carry := coalesce(s.carry_expires_at > now(),false);
  normal_limit := p.total_messages + CASE WHEN carry THEN s.carry_messages ELSE 0 END;
  ai_limit := p.ai_replies + CASE WHEN carry THEN s.carry_ai ELSE 0 END;

  IF t.owner_user_id IS NULL THEN
    trial_status := 'none';
  ELSIF t.status='revoked' THEN
    trial_status := 'revoked';
  ELSIF t.expires_at <= now() THEN
    trial_status := 'expired';
  ELSIF has_paid_subscription THEN
    trial_status := 'suspended';
  ELSE
    trial_status := 'inactive';
  END IF;

  RETURN jsonb_build_object(
    'plan',p.id,'planName',p.name,'priceInr',p.price_inr,'billingDays',p.billing_days,
    'normalUsed',normal_used,'normalLimit',normal_limit,
    'totalUsed',normal_used,'totalLimit',normal_limit,
    'aiUsed',ai_used,'aiLimit',ai_limit,
    'accounts',p.instagram_accounts,'automationLimit',p.automations_limit,
    'expiresAt',CASE WHEN has_paid_subscription OR has_subscription THEN s.expires_at ELSE NULL END,
    'renewal','manual','source','database',
    'baseMessageLimit',p.total_messages,'baseAiLimit',p.ai_replies,
    'freeBonusMessages',CASE WHEN carry THEN s.carry_messages ELSE 0 END,
    'freeBonusAi',CASE WHEN carry THEN s.carry_ai ELSE 0 END,
    'freeBonusExpiresAt',CASE WHEN carry THEN s.carry_expires_at ELSE NULL END,
    'trialActive',false,'trialStatus',trial_status,
    'trialStartedAt',t.starts_at,'trialExpiresAt',t.expires_at,
    'trialMessageLimit',t.message_limit,'trialAiLimit',t.ai_limit
  );
END
$function$;
