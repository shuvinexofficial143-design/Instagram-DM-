import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { transform } from 'esbuild';

const source = (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/index.ts', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '');
const previewSource = await fs.readFile(new URL('../api/openai/chat.ts', import.meta.url), 'utf8');
const builderSource = await fs.readFile(new URL('../src/components/Automations/AutomationBuilder.tsx', import.meta.url), 'utf8');
const previewUiSource = await fs.readFile(new URL('../src/components/Automations/AiAssistantSetup.tsx', import.meta.url), 'utf8');
const compiled = await transform((await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/interactiveButtons.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/dmTurns.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/openaiConfig.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/criticalOwnerRules.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/customerFacts.ts',import.meta.url),'utf8')).replace(/^export /gm,'').replace(/^import .*;\n/gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/smartMemory.ts',import.meta.url),'utf8')).replace(/^export /gm,'').replace(/^import .*;\n/gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/salesPresentation.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/catalogRuntime.ts',import.meta.url),'utf8')).replace(/^export /gm,'').replace(/^import .*;\n/gm,'')+'\n'+source + '\nglobalThis.helpers = { getPlanQuota, aiTimeoutMs, canReuseSharedReply, sendInstagramText, isConversationalGreeting, validateCriticalOwnerRules };', { loader: 'ts', format: 'esm' });
function runtime(fetch = globalThis.fetch, env = {}) {
  const context = vm.createContext({ console, fetch, AbortSignal, setTimeout, clearTimeout, performance, crypto: globalThis.crypto,
    Deno: { env: { get: key => env[key] }, serve() {} } });
  vm.runInContext(compiled.code, context);
  return context.helpers;
}

test('quota uses a single verified entitlement RPC for a paid workspace', async () => {
  const admin = {rpc: async (name,args) => {
    assert.equal(name,'autoreply_billing_entitlement');
    assert.equal(args.p_workspace_id,'workspace');
    return {data:{plan:'pro',totalUsed:8,aiUsed:3,totalLimit:25000,aiLimit:15000}};
  }};
  const quota=await runtime().getPlanQuota(admin,'workspace');
  assert.equal(quota.plan,'pro');assert.equal(quota.totalLimit,25000);assert.equal(quota.totalUsed,8);
});
test('failed quota reads cannot grant a fresh allowance', async () => {
  const admin={rpc:async()=>({error:{code:'unavailable'},data:null})};
  await assert.rejects(runtime().getPlanQuota(admin,'workspace'),/allowance/);
});

test('shared replies are only used for first-contact nongreetings', () => {
  const h = runtime();
  assert.equal(h.canReuseSharedReply([], 'What is the price?'), true);
  assert.equal(h.canReuseSharedReply([{ role: 'user', content: 'my order is 123' }], 'What is the price?'), false);
  assert.equal(h.canReuseSharedReply([], 'hello'), false);
});

test('greeting detection recognizes Hindi and common English first-contact greetings', () => {
  const h = runtime();
  for (const greeting of ['Hi', 'Hello', 'Namaste', 'नमस्ते', 'नमस्कार', 'हाय', 'सुप्रभात']) {
    assert.equal(h.isConversationalGreeting(greeting), true, greeting);
  }
  assert.equal(h.isConversationalGreeting('What is the price?'), false);
});
test('AI deadline defaults to 8 seconds and stays bounded', () => {
  assert.equal(runtime().aiTimeoutMs(), 8000);
  assert.equal(runtime(undefined, { DM_AI_TIMEOUT_MS: 'bad' }).aiTimeoutMs(), 8000);
  assert.equal(runtime(undefined, { DM_AI_TIMEOUT_MS: '99999' }).aiTimeoutMs(), 12000);
  assert.equal(runtime(undefined, { DM_AI_TIMEOUT_MS: '1' }).aiTimeoutMs(), 2000);
});

test('send requires Meta message confirmation and carries a timeout', async () => {
  let signal;
  const h = runtime(async (_url, init) => { signal = init.signal; return Response.json({ message_id: 'confirmed' }); });
  assert.equal((await h.sendInstagramText('business', 'customer', 'token', 'reply')).message_id, 'confirmed');
  assert.ok(signal instanceof AbortSignal);
  await assert.rejects(runtime(async () => Response.json({})).sendInstagramText('b', 'c', 't', 'reply'), /confirm/);
});

test('ambiguous send failure never retries', async () => {
  let attempts = 0;
  const h = runtime(async () => { attempts++; throw new Error('timeout'); });
  await assert.rejects(h.sendInstagramText('b', 'c', 't', 'reply'), /timeout/);
  assert.equal(attempts, 1);
});


test('AI-generated buttons are sent inside an Instagram Generic Template card',async()=>{
  const requests=[];const fetch=async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return Response.json({message_id:'button-mid'});};
  await runtime(fetch).sendInstagramText('business','customer','token','Choose an option',[{type:'postback',title:'Pricing',payload:'show_pricing'}]);
  assert.equal(requests.length,1);assert.equal(requests[0].body.message.attachment.payload.template_type,'generic');
  assert.equal(requests[0].body.message.attachment.payload.elements.length,1);
  assert.deepEqual(requests[0].body.message.attachment.payload.elements[0].buttons,[{type:'postback',title:'Pricing',payload:'show_pricing'}]);
});


test('configured button groups use the shared reply generation instead of a second classifier request', () => {
  assert.doesNotMatch(source, /detectConfiguredInstagramButtonGroup/);
  assert.match(source, /applyConfiguredInstagramButtonGroup/);
  assert.match(source, /buttonGroups: buttonPermission \? configuredButtonGroups : \[\]/);
  assert.match(source, /const buttonRequired = \(configuredButtonGroups\.length > 0/);
});


test('live webhook and both preview modes use the shared Phase 1 prompt compiler', () => {
  assert.match(source, /prepareInstagramPromptContext/);
  assert.match(source, /promptContext\.buildRuntimePrompt/);
  assert.match(source, /owner_configured_welcome/);
  assert.match(source, /safePromptDiagnostics\(promptContext,\s*systemPrompt\)/);
  assert.match(previewSource, /prepareInstagramPromptContext/);
  assert.match(previewSource, /promptContext\.buildRuntimePrompt/);
});
test('AI preview shares live prompt compilation and returns the Meta interactive payload shape', () => {
  assert.match(previewSource, /prepareInstagramPromptContext/);
  assert.match(previewSource, /extractInstagramButtons/);
  assert.match(previewSource, /instagramButtonMessage/);
  assert.match(previewSource, /messagePayload:instagramButtonMessage/);
  assert.match(builderSource, /buttonGroups:aiButtonGroups,tone,language,selectedButton:selectedButton\|\|null/);
  assert.match(builderSource, /onTestButton=\{selection=>void testAI\(selection\.title,selection\)\}/);
  assert.match(previewUiSource, /aria-label="Preview Instagram postback buttons"/);
  assert.match(previewUiSource, /aria-label="Preview Instagram quick replies"/);
});


test('button selections route with structured context and Meta failures retain actionable diagnostics',()=>{
  assert.match(source,/buttonSelection = postback\.payload/);
  assert.match(source,/selectedButton: item\.buttonSelection/);
  assert.match(source,/shouldSuppressRepeatedInstagramMenu/);
  assert.match(source,/meta_error_code: err\?\.metaErrorCode/);
  assert.match(source,/requires_instagram_reconnect: Boolean\(err\?\.requiresInstagramReconnect\)/);
  assert.match(source,/delivery_rejected: Boolean\(err\?\.deliveryRejected\)/);
});


test('preview button clicks preserve postback versus quick-reply identity and use the live delivery payload builder',()=>{
  assert.match(previewSource,/selectedButton/);
  assert.match(previewSource,/shouldSuppressRepeatedInstagramMenu/);
  assert.match(previewSource,/messagePayload:instagramButtonMessage\(reply,buttons,quickReplies\)/);
  assert.match(builderSource,/selectedButton:selectedButton\|\|null/);
  assert.match(builderSource,/interactiveButtons:payload\.buttons/);
  assert.match(previewUiSource,/kind:'postback'/);
  assert.match(previewUiSource,/kind:'quick_reply'/);
  assert.match(previewUiSource,/testMessagePayload/);
  assert.match(previewUiSource,/deliveryPayload\?\.attachment/);
  assert.match(builderSource,/testMessagePayload=\{testMessagePayload\}/);
  assert.match(builderSource,/setTestMessagePayload\(payload\.messagePayload\|\|null\)/);
});


test('critical owner-rule validator allows verified facts and blocks unsupported price, discount, stock and order claims',()=>{
  const validate=runtime().validateCriticalOwnerRules;
  assert.equal(validate({draft:'The price is ₹1,299.',ownerPrompt:'',evidenceText:'Product price: ₹1,299'}).ok,true);
  assert.equal(validate({draft:'The price is ₹1,299.',ownerPrompt:'',evidenceText:'No price configured'}).violations.includes('unverified_price'),true);
  assert.equal(validate({draft:'You get 20% discount.',ownerPrompt:'We do not provide discounts.'}).violations.includes('unauthorized_discount'),true);
  assert.equal(validate({draft:'It is in stock and available now.',ownerPrompt:'',evidenceText:'Product availability: unavailable'}).violations.includes('unverified_availability'),true);
  assert.equal(validate({draft:'Your order is confirmed.',verifiedOrder:false}).violations.includes('unverified_order_confirmation'),true);
  assert.equal(validate({draft:'Your order is confirmed.',verifiedOrder:true}).ok,true);
});

test('critical owner-rule validator protects customer contact data and returns a localized safe fallback',()=>{
  const validate=runtime().validateCriticalOwnerRules;
  const blocked=validate({draft:'Contact us at other@example.com or +91 9876543210.',currentCustomerFacts:{phone:'9999999999'},language:'hi'});
  assert.equal(blocked.ok,false);
  assert.ok(blocked.violations.includes('unverified_customer_email'));
  assert.ok(blocked.violations.includes('unverified_customer_phone'));
  assert.match(blocked.safeReply,/सत्यापित/);
  const own=validate({draft:'Your email is me@example.com and phone 9999999999.',currentCustomerFacts:{email:'me@example.com',phone:'9999999999'}});
  assert.equal(own.ok,true);
});

test('live DM applies critical owner-rule validation before creating the outbound send payload',()=>{
  assert.match(source,/validateCriticalOwnerRules\(\{/);
  assert.ok(source.indexOf('validateCriticalOwnerRules({')<source.indexOf('const outgoingTextKey = normalizeReplyCacheKey(responseText)'));
  assert.match(source,/LIVE_DM_CRITICAL_OWNER_RULE_BLOCKED/);
});


test('critical owner-rule checks distinguish positive and negative stock evidence and preserve public business contacts',()=>{
  const validate=runtime().validateCriticalOwnerRules;
  const unavailable=validate({draft:'This item is in stock.',evidenceText:'Availability: unavailable'});
  assert.ok(unavailable.violations.includes('unverified_availability'));
  const available=validate({draft:'This item is available now.',evidenceText:'Availability: available now'});
  assert.equal(available.ok,true);
  const publicContact=validate({draft:'Call our shop at +91 9876543210 or write to help@example.com.',ownerPrompt:'Business phone: +91 9876543210; support email: help@example.com'});
  assert.equal(publicContact.ok,true);
  const unrelatedReference=validate({draft:'Your order reference number is 123456789012.'});
  assert.equal(unrelatedReference.violations.includes('unverified_customer_phone'),false);
});

test('critical owner-rule contact guard only treats contextual phone values as contact details',()=>{
  const validate=runtime().validateCriticalOwnerRules;
  const privateContact=validate({draft:'Please contact the other customer at +91 9876543210.',currentCustomerFacts:{phone:'9999999999'}});
  assert.ok(privateContact.violations.includes('unverified_customer_phone'));
  const currentContact=validate({draft:'Your phone number is 9999999999.',currentCustomerFacts:{phone:'9999999999'}});
  assert.equal(currentContact.ok,true);
});


test('preview uses the shared continuity decision and reports intent, flow, prompt version and separate delivery timing',()=>{
  assert.match(previewSource,/conversationContinuity\(previewHistory,null\)/);
  assert.match(previewSource,/continuity:previewContinuity/);
  assert.match(previewSource,/customer_type:previewContinuity\.returning\?'returning':'new'/);
  assert.match(previewSource,/flow_stage:previewContinuity\.stage/);
  assert.match(previewSource,/generation_ms:generationMs/);
  assert.match(previewSource,/delivery_status:'not_sent',delivery_ms:null/);
  assert.match(previewUiSource,/Preview runtime diagnostics/);
  assert.match(previewUiSource,/delivery time not measured/);
});

test('preview conversation reset clears local transcript, payload, diagnostics and pending requests',()=>{
  assert.match(builderSource,/previewVersion\.current\+\+;setTestHistory\(\[\]\)/);
  assert.match(builderSource,/setTestDiagnostics\(null\)/);
  assert.match(builderSource,/setTestMessagePayload\(null\)/);
  assert.match(builderSource,/setTestHistory\(previous=>\[\.\.\.previous/);
  assert.match(previewSource,/previewHistory=cleanHistory\(req\.body\.history\)/);
});


test('critical owner-rule contact allowlist accepts the nested verified customer fact shape',()=>{
  const validate=runtime().validateCriticalOwnerRules;
  const result=validate({draft:'Your phone number is 9999999999 and email is customer@example.com.',currentCustomerFacts:{
    phone:{value:'9999999999',source_message_id:'m1'},email:{value:'customer@example.com',source_message_id:'m2'}
  }});
  assert.equal(result.ok,true);
});


test('critical owner-rule price evidence must be a price field, not an unrelated matching number',()=>{
  const validate=runtime().validateCriticalOwnerRules;
  const result=validate({draft:'The price is ₹1299.',evidenceText:'SKU: 1299; quantity: 4'});
  assert.ok(result.violations.includes('unverified_price'));
  const verified=validate({draft:'The price is ₹1299.',evidenceText:'Product price: ₹1299'});
  assert.equal(verified.ok,true);
  const conflict=validate({draft:'It is available now.',evidenceText:'Availability: available and unavailable'});
  assert.ok(conflict.violations.includes('unverified_availability'));
});


test('critical private-data and false-order claims stop delivery and enter human handoff after validation',()=>{
  assert.match(source,/critical_owner_rule_validation/);
  assert.ok(source.includes("rule==='unverified_order_confirmation'||rule==='unverified_customer_email'||rule==='unverified_customer_phone'"));
  const validation=source.lastIndexOf('validateCriticalOwnerRules({');
  const handoff=source.lastIndexOf("reason:'critical_owner_rule_validation'");
  const delivery=source.lastIndexOf('reserveDeliveryQuota(admin,workspaceId,aiDeliveryKey');
  assert.ok(validation>=0&&handoff>validation&&delivery>handoff);
});


test('live and preview use the same current-turn intent classifier',()=>{
  assert.match(previewSource,/classifyConversationIntent\(input,req\.body\?\.selectedButton\)/);
  assert.match(previewSource,/selectedButton:req\.body\?\.selectedButton/);
  assert.match(builderSource,/setTestDiagnostics\(payload\.diagnostics/);
});


test('availability validator does not mistake ordinary support language for product stock claims', () => {
  const validate = runtime().validateCriticalOwnerRules;
  for (const draft of [
    "Hi! I'm available to help. What can I assist you with?",
    "I'm here and available to help with your questions.",
    "नमस्ते! मैं आपकी मदद के लिए उपलब्ध हूँ।",
    "The information is not available in this chat yet.",
  ]) {
    const result = validate({ draft, ownerPrompt: '', evidenceText: '', language: 'en' });
    assert.equal(result.ok, true, draft);
    assert.equal(result.violations.length, 0);
  }
});

test('availability validator still blocks unsupported product stock claims and accepts matching verified evidence', () => {
  const validate = runtime().validateCriticalOwnerRules;
  for (const draft of [
    "This product is available now.",
    "The item is in stock.",
    "The product is not available.",
    "This size is unavailable.",
  ]) {
    const result = validate({ draft, ownerPrompt: '', evidenceText: '' });
    assert.ok(result.violations.includes('unverified_availability'), draft);
  }
  const verifiedPositive = validate({
    draft: 'This product is available now.',
    evidenceText: 'availability: available',
  });
  assert.equal(verifiedPositive.ok, true);
  const verifiedNegative = validate({
    draft: 'The product is not available.',
    evidenceText: 'availability: unavailable',
  });
  assert.equal(verifiedNegative.ok, true);
  const conflict = validate({
    draft: 'This product is available now.',
    evidenceText: 'availability: available; stock status: out of stock',
  });
  assert.ok(conflict.violations.includes('unverified_availability'));
});
