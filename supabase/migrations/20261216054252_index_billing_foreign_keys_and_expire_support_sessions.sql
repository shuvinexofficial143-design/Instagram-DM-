CREATE INDEX IF NOT EXISTS autoreply_billing_orders_plan_id_idx
  ON public.autoreply_billing_orders(plan_id);
CREATE INDEX IF NOT EXISTS autoreply_billing_subscriptions_last_order_id_idx
  ON public.autoreply_billing_subscriptions(last_order_id);
CREATE INDEX IF NOT EXISTS autoreply_billing_subscriptions_plan_id_idx
  ON public.autoreply_billing_subscriptions(plan_id);
CREATE INDEX IF NOT EXISTS autoreply_checkout_choices_plan_id_idx
  ON public.autoreply_checkout_choices(plan_id);

CREATE OR REPLACE FUNCTION autoreply_private.cleanup_expired_runtime_rows()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
 DELETE FROM public.autoreply_message_claims WHERE expires_at < now();
 DELETE FROM public.autoreply_pending_outbound WHERE expires_at < now();
 DELETE FROM public.autoreply_reply_cache WHERE expires_at < now();
 DELETE FROM public.autoreply_admin_support_sessions WHERE expires_at < now();
 DELETE FROM cron.job_run_details WHERE start_time < now() - interval '30 days';
END;
$function$;

SELECT autoreply_private.cleanup_expired_runtime_rows();
