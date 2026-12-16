import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [editor,page,runtime] = await Promise.all([
  readFile(new URL('../src/components/Catalog/ProductImages.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/Catalog/CatalogPage.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/functions/instagram-live-webhook/catalogRuntime.ts', import.meta.url), 'utf8'),
]);

test('catalog product editor, save validation and live runtime cap each product at five photos', () => {
  assert.match(editor, /images\.length \+ files\.length > 5/);
  assert.match(editor, /images\.length >= 5/);
  assert.match(page, /images\.length>5/);
  assert.match(runtime, /Array\.isArray\(row\.data\.images\)[\s\S]{0,180}slice\(0,5\)/);
  assert.match(runtime, /Array\.isArray\(r\.data\.images\)[\s\S]{0,180}slice\(0,5\)/);
});
