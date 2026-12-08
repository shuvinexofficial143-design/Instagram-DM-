import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(
  new URL('../supabase/migrations/20261208091000_catalog_flatten_variants.sql', import.meta.url),
  'utf8'
);

test('legacy nested variants are copied into standalone catalog product rows', () => {
  assert.match(migration, /insert into public\.autoreply_documents\(user_id, collection, id, data\)/i);
  assert.match(migration, /jsonb_array_elements\\(case when jsonb_typeof\\(parent\\.data->'variants'\\) = 'array'/i);
  assert.match(migration, /'catalog_id', coalesce\(parent\.data->>'catalog_id', 'default'\)/i);
  assert.match(migration, /'name', left\(trim\(child\.value->>'name'\), 150\)/i);
  assert.match(migration, /'price', coalesce\(nullif\(trim\(child\.value->>'price'\), ''\), parent\.data->>'price', ''\)/i);
});

test('variant photos and order requirements are preserved during flattening', () => {
  assert.match(migration, /'images', case[\s\S]*?child\.value->'images'[\s\S]*?parent\.data->'images'/i);
  assert.match(migration, /'customer_photo_min'/i);
  assert.match(migration, /'customer_photo_max'/i);
  assert.match(migration, /'required_customer_fields'/i);
  assert.match(migration, /'customer_instructions'/i);
  assert.match(migration, /'sales_notes'/i);
});

test('migration refuses ID collisions and deletes parent only after inserting children', () => {
  const insertAt = migration.indexOf('insert into public.autoreply_documents');
  const deleteAt = migration.indexOf('delete from public.autoreply_documents parent');
  assert.ok(migration.indexOf('raise exception') < insertAt);
  assert.ok(insertAt >= 0 && deleteAt > insertAt);
});

test('obsolete nested variant fields are removed after migration', () => {
  assert.match(migration, /data - 'variants' - 'parent_product_id' - 'variant_id' - 'collection_name'/i);
});
