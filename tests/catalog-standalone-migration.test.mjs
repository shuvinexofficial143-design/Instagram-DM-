import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261216054020_flatten_legacy_catalog_variants.sql', import.meta.url), 'utf8');

test('legacy nested variants are removed without deleting standalone product rows', () => {
  assert.match(migration, /data\s*=\s*data\s*-\s*'variants'\s*-\s*'parent_product_id'\s*-\s*'variant_id'/i);
  assert.match(migration, /where collection\s*=\s*'catalog_products'/i);
  assert.doesNotMatch(migration, /jsonb_array_elements|insert into public\.autoreply_documents/i);
  assert.doesNotMatch(migration, /delete from public\.autoreply_documents|drop table|truncate/i);
});

test('catalog style and Instagram source metadata are preserved', () => {
  assert.doesNotMatch(migration, /data\s*-\s*'style_number'|data\s*-\s*'ad_refs'|data\s*-\s*'reel_refs'|data\s*-\s*'post_refs'/i);
  assert.match(migration, /notify pgrst/i);
});
