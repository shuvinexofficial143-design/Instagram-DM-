import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/migrations/20261208091000_catalog_flatten_variants.sql',import.meta.url),'utf8');
test('legacy catalog metadata is removed without recreating old variant products',()=>{
 assert.match(migration,/data - 'variants' - 'parent_product_id' - 'variant_id'/i);
 assert.match(migration,/where collection = 'catalog_products'/i);
 assert.doesNotMatch(migration,/jsonb_array_elements|insert into public\.autoreply_documents/i);
});
test('current catalog and standalone product rows are retained',()=>{
 assert.doesNotMatch(migration,/delete from public\.autoreply_documents/i);
 assert.doesNotMatch(migration,/drop table|truncate/i);
 assert.match(migration,/notify pgrst/i);
});
