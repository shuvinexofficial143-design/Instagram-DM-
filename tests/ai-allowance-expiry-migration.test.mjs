import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(
  new URL('../supabase/migrations/20261208090000_fix_expired_ai_allowance_fallback.sql', import.meta.url),
  'utf8'
);

test('billing entitlement selects the newest allowance before evaluating expiry', () => {
  const select = migration.match(/select\s+\*\s+into adjustment[\s\S]*?limit 1;/i)?.[0] || '';
  assert.match(select, /where owner_id\s*=\s*public\.autoreply_usage_owner\(p_workspace_id\)/i);
  assert.match(select, /order by id desc\s+limit 1/i);
  assert.doesNotMatch(select, /mode\s*<>\s*'extra'/i);
});

test('an expired newest allowance returns the base billing plan', () => {
  assert.match(
    migration,
    /adjustment\.expires_at\s+is not null\s+and adjustment\.expires_at\s*<=\s*now\(\)[\s\S]*?then\s+return base/i
  );
});

test('the one-time allowance still counts only its own sent and reserved AI replies', () => {
  assert.match(migration, /adjustment\.mode\s*=\s*'once'/i);
  assert.match(migration, /state in \('sent',\s*'reserved'\)/i);
  assert.match(migration, /created_at\s*>=\s*adjustment\.created_at/i);
});

test('the billing entitlement RPC remains service-role only', () => {
  assert.match(migration, /revoke all on function public\.autoreply_billing_entitlement\(text\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.autoreply_billing_entitlement\(text\) to service_role/i);
});
