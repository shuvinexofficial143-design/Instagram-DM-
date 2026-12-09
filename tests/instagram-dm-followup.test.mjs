import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const webhook=read('supabase/functions/instagram-live-webhook/index.ts');
const worker=read('supabase/functions/instagram-dm-followup-worker/index.ts');
const migration=read('supabase/migrations/20261209150000_instagram_dm_followups.sql');
const builder=read('src/components/Automations/AutomationBuilder.tsx');

test('Instagram AI webhook parses messaging postbacks as normal customer turns',()=>{
 assert.match(webhook,/postback\.title/);assert.match(webhook,/postback\.payload/);
 assert.match(webhook,/change\.field === "messages" \|\| change\.field === "messaging_postbacks"/);
});
test('AI follow-up is scheduled only after a confirmed AI message and uses saved automation settings',()=>{
 assert.match(webhook,/if\(aiAction\?\.followup_enabled===true&&!aiError\)/);
 assert.match(webhook,/autoreply_schedule_dm_followup/);
 assert.match(builder,/followup_enabled:followupEnabled,followup_delay_minutes:followupDelayMinutes/);
 assert.match(builder,/Send one follow-up if the customer does not reply/);
});
test('new inbound messages cancel pending follow-ups and workers recheck before dispatch',()=>{
 assert.match(migration,/autoreply_cancel_dm_followups_after_inbound/);
 assert.match(migration,/status in \('pending','processing'\)/);
 assert.match(worker,/autoreply_dm_followup_still_due/);
 assert.match(migration,/f\.last_inbound_at>now\(\)-interval '24 hours'/);
 assert.match(migration,/c\.data->'human_handoff'|c\.data->'paused'/);
});
test('follow-up worker does not blindly retry ambiguous Instagram sends',()=>{
 assert.match(worker,/Delivery confirmation interrupted; the message will not be retried/);
 assert.match(migration,/Worker lease expired; delivery was not retried to prevent duplicates/);
 assert.match(migration,/unique\(workspace_id,automation_id,sender_id\)/);
});

test('follow-up worker persists its confirmed Inbox row without relying on an untracked outbound RPC',()=>{
 assert.match(migration,/insert into public\.autoreply_documents\(user_id,collection,id,data\)/);
 assert.match(worker,/autoreply_finish_delivery_quota/);
 assert.doesNotMatch(worker,/autoreply_mark_outbound_message/);
});
