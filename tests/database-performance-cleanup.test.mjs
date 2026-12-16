import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [runtimeMigration, indexMigration, inboxPageMigration, backendGrantsMigration, supportRefundIndexMigration, runtimeContextIndexMigration] = await Promise.all([
  readFile(new URL('../supabase/migrations/20261216054048_optimize_runtime_rls_memory_and_cleanup.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261216054252_index_billing_foreign_keys_and_expire_support_sessions.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261216072611_fix_inbox_page_unread_count_ambiguity.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261216072753_revoke_client_grants_on_backend_only_tables.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261216073215_drop_duplicate_support_refunds_order_index.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/20261216073236_drop_duplicate_runtime_context_user_index.sql', import.meta.url), 'utf8'),
]);

test('RLS policies use one consolidated permissive policy per action and init-plan auth.uid', () => {
  for (const name of [
    'autoreply_documents_access_select',
    'autoreply_documents_access_insert',
    'autoreply_documents_access_update',
    'autoreply_documents_access_delete',
    'autoreply_instagram_memberships_access_select',
    'autoreply_profiles_access_select',
    'autoreply_profiles_insert_own',
    'autoreply_profiles_update_own',
    'autoreply_usage_read_own',
  ]) assert.match(runtimeMigration, new RegExp('CREATE POLICY ' + name, 'i'));
  assert.match(runtimeMigration, /\(SELECT auth\.uid\(\)\)/i);
  assert.match(runtimeMigration, /autoreply_private\.autoreply_support_access/i);
  assert.match(runtimeMigration, /SECURITY INVOKER/i);
  assert.doesNotMatch(runtimeMigration, /DROP POLICY IF EXISTS autoreply_automation_backend/i);
});

test('memory reconciliation is separated from the one-minute dispatcher', () => {
  const start = runtimeMigration.indexOf('CREATE OR REPLACE FUNCTION public.autoreply_dispatch_memory_worker');
  const end = runtimeMigration.indexOf('$function$;', start);
  assert.ok(start >= 0 && end > start);
  const dispatcher = runtimeMigration.slice(start, end);
  assert.doesNotMatch(dispatcher, /autoreply_reconcile_memory_jobs/i);
  assert.match(runtimeMigration, /autoreply-memory-reconcile','\*\/5 \* \* \* \*'/i);
});

test('only expired runtime rows are purged and cron history retains 30 days', () => {
  for (const table of ['autoreply_message_claims', 'autoreply_pending_outbound', 'autoreply_reply_cache']) {
    assert.match(runtimeMigration, new RegExp('DELETE FROM public\\.' + table + ' WHERE expires_at < now\\(\\)', 'i'));
  }
  assert.match(runtimeMigration, /start_time < now\(\) - interval '30 days'/i);
  assert.match(runtimeMigration, /autoreply-runtime-cleanup','15 3 \* \* \*'/i);
});

test('billing foreign-key columns receive covering indexes', () => {
  for (const name of [
    'autoreply_billing_orders_plan_id_idx',
    'autoreply_billing_subscriptions_last_order_id_idx',
    'autoreply_billing_subscriptions_plan_id_idx',
    'autoreply_checkout_choices_plan_id_idx',
  ]) assert.match(indexMigration, new RegExp('CREATE INDEX IF NOT EXISTS ' + name, 'i'));
  assert.match(indexMigration, /autoreply_admin_support_sessions WHERE expires_at < now\(\)/i);
  assert.doesNotMatch(indexMigration, /DROP TABLE|TRUNCATE|DROP INDEX/i);
});

test('inbox page pagination and unread aggregation use unambiguous identifiers', () => {
  assert.match(inboxPageMigration, /CREATE OR REPLACE FUNCTION public\.autoreply_inbox_page/i);
  assert.match(inboxPageMigration, /page_limit integer/i);
  assert.match(inboxPageMigration, /count\(\*\) AS unread_count/i);
  assert.match(inboxPageMigration, /jsonb_object_agg\(sender, unread_count\)/i);
  assert.match(inboxPageMigration, /'unread_counts'/i);
  assert.doesNotMatch(inboxPageMigration, /\bamount\b/i);
});

test('backend-only runtime, token, billing and audit tables revoke browser-role grants', () => {
  for (const table of [
    'autoreply_active_automations',
    'autoreply_admin_audit_logs',
    'autoreply_dm_history',
    'autoreply_instagram_tokens',
    'autoreply_message_claims',
    'autoreply_pending_outbound',
    'autoreply_plans',
    'autoreply_reply_cache',
    'autoreply_runtime_context',
  ]) assert.match(backendGrantsMigration, new RegExp('public\\.' + table, 'i'));
  assert.match(backendGrantsMigration, /FROM PUBLIC, anon, authenticated/i);
  assert.doesNotMatch(backendGrantsMigration, /DROP TABLE|TRUNCATE|DELETE FROM/i);
});

test('duplicate non-unique indexes are removed while unique constraints remain', () => {
  assert.match(supportRefundIndexMigration, /DROP INDEX IF EXISTS public\.autoreply_support_refunds_order_idx/i);
  assert.match(runtimeContextIndexMigration, /DROP INDEX IF EXISTS public\.autoreply_runtime_context_user_idx/i);
  assert.doesNotMatch(supportRefundIndexMigration + runtimeContextIndexMigration, /DROP CONSTRAINT|DROP TABLE|TRUNCATE/i);
});
