REVOKE ALL PRIVILEGES ON TABLE
  public.autoreply_active_automations,
  public.autoreply_admin_audit_logs,
  public.autoreply_dm_history,
  public.autoreply_instagram_tokens,
  public.autoreply_message_claims,
  public.autoreply_pending_outbound,
  public.autoreply_plans,
  public.autoreply_reply_cache,
  public.autoreply_runtime_context
FROM PUBLIC, anon, authenticated;
