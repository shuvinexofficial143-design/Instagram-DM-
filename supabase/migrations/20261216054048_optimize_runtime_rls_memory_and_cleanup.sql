
CREATE OR REPLACE FUNCTION autoreply_private.autoreply_support_access(p_workspace text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
 SELECT (SELECT auth.uid()) IS NOT NULL AND EXISTS (
  SELECT 1
  FROM public.autoreply_admin_support_sessions s
  WHERE s.admin_user_id = (SELECT auth.uid())
    AND s.expires_at > now()
    AND (
      s.customer_owner_id = p_workspace
      OR EXISTS (
        SELECT 1 FROM public.autoreply_instagram_memberships m
        WHERE m.workspace_id = p_workspace
          AND m.owner_user_id = s.customer_owner_id
      )
    )
 );
$function$;

GRANT USAGE ON SCHEMA autoreply_private TO authenticated;
REVOKE ALL ON FUNCTION autoreply_private.autoreply_support_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION autoreply_private.autoreply_support_access(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.autoreply_support_access(p_workspace text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path TO ''
AS $function$
 SELECT autoreply_private.autoreply_support_access(p_workspace);
$function$;
REVOKE ALL ON FUNCTION public.autoreply_support_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.autoreply_support_access(text) TO authenticated, service_role;

DROP POLICY IF EXISTS autoreply_admin_support_read_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS instagram_member_read_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS users_read_own_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS autoreply_admin_support_insert_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS instagram_member_insert_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS users_insert_own_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS autoreply_admin_support_update_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS instagram_member_update_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS users_update_own_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS autoreply_admin_support_delete_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS instagram_member_delete_documents ON public.autoreply_documents;
DROP POLICY IF EXISTS users_delete_own_documents ON public.autoreply_documents;

CREATE POLICY autoreply_documents_access_select
ON public.autoreply_documents AS PERMISSIVE FOR SELECT TO authenticated
USING (
 user_id = (SELECT auth.uid())::text
 OR EXISTS (
   SELECT 1 FROM public.autoreply_instagram_memberships m
   WHERE m.workspace_id = autoreply_documents.user_id
     AND m.owner_user_id = (SELECT auth.uid())::text
 )
 OR autoreply_private.autoreply_support_access(user_id)
);
CREATE POLICY autoreply_documents_access_insert
ON public.autoreply_documents AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (
 user_id = (SELECT auth.uid())::text
 OR EXISTS (
   SELECT 1 FROM public.autoreply_instagram_memberships m
   WHERE m.workspace_id = autoreply_documents.user_id
     AND m.owner_user_id = (SELECT auth.uid())::text
 )
 OR autoreply_private.autoreply_support_access(user_id)
);
CREATE POLICY autoreply_documents_access_update
ON public.autoreply_documents AS PERMISSIVE FOR UPDATE TO authenticated
USING (
 user_id = (SELECT auth.uid())::text
 OR EXISTS (
   SELECT 1 FROM public.autoreply_instagram_memberships m
   WHERE m.workspace_id = autoreply_documents.user_id
     AND m.owner_user_id = (SELECT auth.uid())::text
 )
 OR autoreply_private.autoreply_support_access(user_id)
)
WITH CHECK (
 user_id = (SELECT auth.uid())::text
 OR EXISTS (
   SELECT 1 FROM public.autoreply_instagram_memberships m
   WHERE m.workspace_id = autoreply_documents.user_id
     AND m.owner_user_id = (SELECT auth.uid())::text
 )
 OR autoreply_private.autoreply_support_access(user_id)
);
CREATE POLICY autoreply_documents_access_delete
ON public.autoreply_documents AS PERMISSIVE FOR DELETE TO authenticated
USING (
 user_id = (SELECT auth.uid())::text
 OR EXISTS (
   SELECT 1 FROM public.autoreply_instagram_memberships m
   WHERE m.workspace_id = autoreply_documents.user_id
     AND m.owner_user_id = (SELECT auth.uid())::text
 )
 OR autoreply_private.autoreply_support_access(user_id)
);

DROP POLICY IF EXISTS autoreply_admin_support_read_memberships ON public.autoreply_instagram_memberships;
DROP POLICY IF EXISTS instagram_memberships_owner_read ON public.autoreply_instagram_memberships;
CREATE POLICY autoreply_instagram_memberships_access_select
ON public.autoreply_instagram_memberships AS PERMISSIVE FOR SELECT TO authenticated
USING (
 owner_user_id = (SELECT auth.uid())::text
 OR autoreply_private.autoreply_support_access(workspace_id)
);

DROP POLICY IF EXISTS autoreply_admin_support_read_profiles ON public.autoreply_profiles;
DROP POLICY IF EXISTS users_read_own_profile ON public.autoreply_profiles;
DROP POLICY IF EXISTS users_insert_own_profile ON public.autoreply_profiles;
DROP POLICY IF EXISTS users_update_own_profile ON public.autoreply_profiles;
CREATE POLICY autoreply_profiles_access_select
ON public.autoreply_profiles AS PERMISSIVE FOR SELECT TO authenticated
USING (
 user_id = (SELECT auth.uid())::text
 OR autoreply_private.autoreply_support_access(user_id)
);
CREATE POLICY autoreply_profiles_insert_own
ON public.autoreply_profiles AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid())::text);
CREATE POLICY autoreply_profiles_update_own
ON public.autoreply_profiles AS PERMISSIVE FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid())::text)
WITH CHECK (user_id = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS users_read_own_usage ON public.autoreply_usage_monthly;
CREATE POLICY autoreply_usage_read_own
ON public.autoreply_usage_monthly AS PERMISSIVE FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid())::text);

CREATE OR REPLACE FUNCTION public.autoreply_dispatch_memory_worker()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $function$
begin
 update public.autoreply_memory_runtime
 set last_dispatch_at=now()
 where id=1 and enabled and dispatch_enabled
   and last_dispatch_at<now()-interval '2 seconds';
 if not found then return; end if;
 if exists(
   select 1 from public.autoreply_memory_jobs
   where (status='pending' and next_attempt_at<=now())
      or (status='processing' and locked_until<now())
 ) then
  perform net.http_post(
   url:='https://dwgxmmftybxwpurgsxkx.supabase.co/functions/v1/instagram-memory-worker',
   headers:=jsonb_build_object(
     'Content-Type','application/json',
     'x-memory-cron',(select decrypted_secret from vault.decrypted_secrets where name='autoreply_memory_worker_secret')
   ),
   body:='{}'::jsonb,
   timeout_milliseconds:=90000
  );
 end if;
end $function$;

CREATE OR REPLACE FUNCTION autoreply_private.cleanup_expired_runtime_rows()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
 DELETE FROM public.autoreply_message_claims WHERE expires_at < now();
 DELETE FROM public.autoreply_pending_outbound WHERE expires_at < now();
 DELETE FROM public.autoreply_reply_cache WHERE expires_at < now();
 DELETE FROM cron.job_run_details WHERE start_time < now() - interval '30 days';
END;
$function$;
REVOKE ALL ON FUNCTION autoreply_private.cleanup_expired_runtime_rows() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION autoreply_private.cleanup_expired_runtime_rows() TO service_role;

DO $schedule$
DECLARE existing_job bigint;
BEGIN
 FOR existing_job IN SELECT jobid FROM cron.job WHERE jobname='autoreply-memory-reconcile' LOOP
  PERFORM cron.unschedule(existing_job);
 END LOOP;
 PERFORM cron.schedule('autoreply-memory-reconcile','*/5 * * * *','SELECT public.autoreply_reconcile_memory_jobs()');

 FOR existing_job IN SELECT jobid FROM cron.job WHERE jobname='autoreply-runtime-cleanup' LOOP
  PERFORM cron.unschedule(existing_job);
 END LOOP;
 PERFORM cron.schedule('autoreply-runtime-cleanup','15 3 * * *','SELECT autoreply_private.cleanup_expired_runtime_rows()');
END
$schedule$;

SELECT autoreply_private.cleanup_expired_runtime_rows();
NOTIFY pgrst, 'reload schema';
