import test from 'node:test';
import assert from 'node:assert/strict';
import { DM_AI_MODEL, chatModelParams } from '../supabase/functions/instagram-live-webhook/openaiConfig.ts';

test('customer-facing AI uses a supported GPT-6 Luna API model', () => {
  assert.equal(DM_AI_MODEL, 'gpt-6-luna');
  assert.equal(chatModelParams(256).model, 'gpt-6-luna');
});
