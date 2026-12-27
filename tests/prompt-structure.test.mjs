import assert from 'node:assert/strict';
import test from 'node:test';
import { businessPrompt, customerAwareBusinessPrompt, personalizeBusinessPrompt, buildInstagramRuntimePrompt, chatModelParams, prepareInstagramPromptContext, safePromptDiagnostics, stripLegacyCompiledPrompt, extractExplicitWelcomeReply, resolveDeterministicWelcomeReply } from '../supabase/functions/instagram-live-webhook/openaiConfig.ts';
import { localAnalyze, parseAnalyzerJson, mergeButtonGroups } from '../api/openai/analyze-prompt.ts';

test('business prompt validation preserves complete source text and applies verified personalization',()=>{
 const source='# ROLE\\nYou are a sales assistant.\\n'.repeat(3000);
 assert.equal(businessPrompt(source),source);
 assert.ok(customerAwareBusinessPrompt(source,'@customer.shop').includes('VERIFIED CUSTOMER PROFILE'));
 assert.throws(()=>businessPrompt('x'.repeat(180001)),/too large/);
});

test('uses only a verified Instagram handle and resolves supported username placeholders', () => {
  const prompt = 'Greet {{customer_username}}; {{username}}';
  const personalized = personalizeBusinessPrompt(prompt, '@customer.shop');
  assert.ok(personalized.includes('Greet @customer.shop; @customer.shop'));
  assert.match(personalized, /VERIFIED CUSTOMER PROFILE/);
  const unsafe = personalizeBusinessPrompt(prompt, '123456789');
  assert.ok(unsafe.includes('Greet not available; not available'));
  assert.ok(!unsafe.includes('VERIFIED CUSTOMER PROFILE'));
});


test('builds one canonical live DM rule set without duplicate wrappers', () => {
  const prompt = buildInstagramRuntimePrompt('Owner rules: reply in Hinglish.', {
    buttonsEnabled: true,
    pendingField: 'Phone',
    automatedReplyCount: 2,
  });
  assert.match(prompt, /Owner rules: reply in Hinglish/);
  assert.match(prompt, /# INTERACTIVE RESPONSE RULES/);
  assert.match(prompt, /# PENDING CUSTOMER ANSWER/);
  assert.match(prompt, /# INSTRUCTION PRECEDENCE/);
  assert.match(prompt, /business owner's original instructions control/);
  assert.match(prompt, /# LIVE INSTAGRAM DM EXECUTION RULES/);
  assert.equal((prompt.match(/Never claim an order is placed\/confirmed/g) || []).length, 1);
  assert.equal((prompt.match(/\[\[IG_BUTTONS\]\]/g) || []).length, 1);
  assert.match(prompt, /Automatic replies already sent in this conversation: 2/);
});

test('omits button rules entirely when buttons are disabled', () => {
  const prompt = buildInstagramRuntimePrompt('Owner rules.', { buttonsEnabled: false });
  assert.ok(!prompt.includes('# INTERACTIVE RESPONSE RULES'));
  assert.ok(!prompt.includes('[[IG_BUTTONS]]'));
});


test('parses owner-configured button groups and enforces exact configured choices', async () => {
  const { extractConfiguredInstagramButtonGroups, applyConfiguredInstagramButtonGroup } = await import('../supabase/functions/instagram-live-webhook/interactiveButtons.ts');
  const prompt = [
    'Normal business rules.',
    '[[BUTTON_GROUP]]{"id":"product_help","when":"Customer asks about product details, price or photos.","question":"What would you like to know about this product?","buttons":[{"title":"Price","payload":"price"},{"title":"Photos","payload":"photos"},{"title":"Details","payload":"details"}]}[[/BUTTON_GROUP]]',
  ].join('\n');
  const groups = extractConfiguredInstagramButtonGroups(prompt);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, 'product_help');
  const applied = applyConfiguredInstagramButtonGroup('Here is the menu. [[IG_BUTTON_GROUP]]product_help[[/IG_BUTTON_GROUP]]', groups);
  assert.equal(applied.text, 'What would you like to know about this product?');
  assert.deepEqual(applied.buttons.map(button => button.title), ['Price', 'Photos', 'Details']);
  assert.equal(applied.groupId, 'product_help');
});

test('ignores malformed configured button groups and unknown model group selections', async () => {
  const { extractConfiguredInstagramButtonGroups, applyConfiguredInstagramButtonGroup } = await import('../supabase/functions/instagram-live-webhook/interactiveButtons.ts');
  assert.deepEqual(extractConfiguredInstagramButtonGroups('[[BUTTON_GROUP]]not-json[[/BUTTON_GROUP]]'), []);
  const result = applyConfiguredInstagramButtonGroup('Hello [[IG_BUTTON_GROUP]]missing[[/IG_BUTTON_GROUP]]', []);
  assert.equal(result.groupId, '');
  assert.equal(result.text, 'Hello');
});


test('injects configured button groups as mandatory contextual rules in the live prompt', async () => {
  const { buildInstagramRuntimePrompt } = await import('../supabase/functions/instagram-live-webhook/openaiConfig.ts');
  const group = { id: 'order_start', when: 'Customer clearly wants to place an order.', question: 'Would you like to continue?', buttons: [{ type: 'postback', title: 'Yes, Order', payload: 'yes_order' }] };
  const prompt = buildInstagramRuntimePrompt('Business rules.', { buttonsEnabled: true, buttonGroups: [group] });
  assert.match(prompt, /OWNER-CONFIGURED BUTTON GROUPS — MANDATORY WHEN MATCHED/);
  assert.match(prompt, /MUST select that exact group/);
  assert.match(prompt, /order_start/);
  assert.match(prompt, /Would you like to continue/);
});

test('button permission is explicit and a disable rule wins', async () => {
  const { promptAllowsInteractiveButtons, promptDisablesInteractiveButtons } = await import('../supabase/functions/instagram-live-webhook/interactiveButtons.ts');
  assert.equal(promptAllowsInteractiveButtons('Use buttons for clear choices.'), true);
  assert.equal(promptDisablesInteractiveButtons('Never use buttons.'), true);
  assert.equal(promptAllowsInteractiveButtons('Never use buttons.'), false);
});

test('quick reply groups over the three-choice project limit are rejected without truncation', async () => {
  const { normalizeInstagramQuickReplies } = await import('../supabase/functions/instagram-live-webhook/interactiveButtons.ts');
  const valid = normalizeInstagramQuickReplies(['One','Two','Three'].map(title=>({title,payload:title.toLowerCase()})));
  assert.deepEqual(valid.map(item=>item.title), ['One','Two','Three']);
  const invalid = normalizeInstagramQuickReplies(['One','Two','Three','Four'].map(title=>({title,payload:title.toLowerCase()})));
  assert.deepEqual(invalid, []);
});

test('AI completion token limits respect caller settings without a forced 4096-token floor',()=>{
 assert.equal(chatModelParams(90).max_completion_tokens,128);
 assert.equal(chatModelParams(300).max_completion_tokens,300);
 assert.equal(chatModelParams(12000).max_completion_tokens,8192);
 assert.equal(chatModelParams(Number.NaN).max_completion_tokens,600);
});

test('local analyzer identifies Hindi, English and Roman Hinglish prompts', () => {
  assert.equal(localAnalyze('आप हमारे बिजनेस असिस्टेंट हैं। ग्राहक की मदद करें।').detected_language, 'Hindi');
  assert.equal(localAnalyze('You are a helpful customer support assistant.').detected_language, 'English');
  assert.equal(localAnalyze('Please help me understand your services.').detected_language, 'English');
  assert.equal(localAnalyze('Aap customer ko pricing aur setup ke baare mein batao, aur help karo.').detected_language, 'Hinglish');
  assert.equal(localAnalyze('आप customer को pricing बताएं।').detected_language, 'Mixed');
});

test('local analyzer extracts explicit owner button groups without rewriting the source prompt', () => {
  const source = [
    'Reply in Hinglish and preserve the exact owner instructions.',
    '[[BUTTON_GROUP]]{"id":"pricing_help","when":"Customer asks for pricing or plan costs.","question":"Which plan would you like to explore?","buttons":[{"title":"Starter Plan","payload":"starter"},{"title":"Pro Plan","payload":"pro"}]}[[/BUTTON_GROUP]]'
  ].join('\n');
  const analysis = localAnalyze(source);
  assert.equal(analysis.enhanced_structured_prompt, source);
  assert.equal(analysis.button_groups.length, 1);
  assert.equal(analysis.button_groups[0].id, 'pricing_help');
  assert.equal(analysis.button_groups[0].question, 'Which plan would you like to explore?');
  assert.deepEqual(analysis.button_groups[0].buttons.map(button => button.payload), ['starter', 'pro']);
});

test('local analyzer rejects malformed configured button groups instead of inventing a flow', () => {
  const analysis = localAnalyze('[[BUTTON_GROUP]]{"id":"broken","buttons":[{"title":"Only"}]}[[/BUTTON_GROUP]]');
  assert.deepEqual(analysis.button_groups, []);
});

test('analyzer JSON parser accepts fenced JSON, surrounding prose and trailing commas safely', () => {
  const fence = String.fromCharCode(96).repeat(3);
  assert.deepEqual(parseAnalyzerJson('Result:\\n' + fence + 'json\\n{"ok":true,"items":[1,2,],}\\n' + fence), {ok:true,items:[1,2]});
  assert.deepEqual(parseAnalyzerJson('{"note":"a comma, } and brace { inside a string"}'), {note:'a comma, } and brace { inside a string'});
  assert.equal(parseAnalyzerJson('not json'), null);
  assert.equal(parseAnalyzerJson('{"broken":'), null);
});


test('central prompt context removes only known legacy compiled suffixes and preserves owner text',()=>{
 const owner='Business: Shuvinex\nReply in Hinglish.\nNever invent prices.';
 const legacy=owner+'\n\n# COMPILED INTERACTIVE BUTTON RULES\nold generated instructions';
 const migrated=stripLegacyCompiledPrompt(legacy);
 assert.equal(migrated.prompt,owner);
 assert.equal(migrated.removed,true);
 const context=prepareInstagramPromptContext(legacy,'shop.handle');
 assert.ok(context.ownerPrompt.startsWith(owner));
 assert.ok(context.ownerPrompt.includes('@shop.handle'));
 assert.ok(!context.baseSystemPrompt.includes('old generated instructions'));
 assert.equal(context.diagnostics.legacyCompiledPromptRemoved,true);
});

test('unknown compiled-looking headings are preserved as owner-authored text',()=>{
 const source='# COMPILED SYSTEM PROMPT\nThis is a real owner-authored section.';
 const migrated=stripLegacyCompiledPrompt(source);
 assert.equal(migrated.removed,false);
 assert.equal(migrated.prompt,source);
});
test('explicit owner tone and language override UI defaults while unspecified values remain defaults',()=>{
 const context=prepareInstagramPromptContext('Tone: Professional.\nReply in Hindi.\nBusiness: Acme.','', {
  replySettings:{tone:'Friendly',language:'English',assistantName:'Sales Bot',human_handoff:false},
 });
 assert.ok(context.baseSystemPrompt.includes('Tone: Professional.'));
 assert.ok(context.baseSystemPrompt.includes('Reply in Hindi.'));
 assert.ok(!context.baseSystemPrompt.includes('Default tone/personality: Friendly'));
 assert.ok(!context.baseSystemPrompt.includes('Default reply language: English'));
 assert.ok(context.baseSystemPrompt.includes('Human handoff capability switch: disabled'));
 assert.equal(context.diagnostics.uiToneDefaultApplied,false);
 assert.equal(context.diagnostics.uiLanguageDefaultApplied,false);
 const defaults=prepareInstagramPromptContext('Business: Acme.','',{
  replySettings:{tone:'Friendly',language:'English',assistantName:'Sales Bot',human_handoff:true},
 });
 assert.match(defaults.baseSystemPrompt,/Default tone\/personality: Friendly/);
 assert.match(defaults.baseSystemPrompt,/Default reply language: English/);
 assert.match(defaults.baseSystemPrompt,/Assistant display name default: Sales Bot/);
});

test('literal configured welcome is extracted for deterministic first-contact handling',()=>{
 assert.equal(extractExplicitWelcomeReply('Welcome message: "Hello! Welcome to Acme."'),'Hello! Welcome to Acme.');
 assert.equal(extractExplicitWelcomeReply('# स्वागत संदेश\n"नमस्ते! आपका स्वागत है।"'),'नमस्ते! आपका स्वागत है।');
 assert.equal(extractExplicitWelcomeReply('Welcome customers warmly and ask how you can help.'),'');
 const context=prepareInstagramPromptContext('Exact welcome: Welcome to our store!','');
 assert.equal(context.explicitWelcomeReply,'Welcome to our store!');
});

test('deterministic welcome runs only for a first-contact greeting without a configured welcome menu',()=>{
 const prompt='Welcome message: "Hello! Welcome to Acme."';
 assert.equal(resolveDeterministicWelcomeReply(prompt,{isGreeting:true,hasPriorConversation:false}),'Hello! Welcome to Acme.');
 assert.equal(resolveDeterministicWelcomeReply(prompt,{isGreeting:false,hasPriorConversation:false}),'');
 assert.equal(resolveDeterministicWelcomeReply(prompt,{isGreeting:true,hasPriorConversation:true}),'');
 assert.equal(resolveDeterministicWelcomeReply(prompt,{isGreeting:true,hasPriorConversation:false,hasWelcomeButtonGroup:true}),'');
 assert.equal(resolveDeterministicWelcomeReply(prompt,{isGreeting:true,hasPriorConversation:false,buttonRequested:true}),'');
});
test('long owner prompts are preserved without summarizing or silent truncation',()=>{
 const owner='Owner policy line.\n'.repeat(5000);
 const context=prepareInstagramPromptContext(owner,'');
 assert.ok(context.baseSystemPrompt.startsWith(owner));
 assert.equal(context.sourcePrompt,owner);
 assert.equal(context.diagnostics.ownerPromptChars,owner.length);
});

test('prompt diagnostics contain metadata only and never expose owner prompt contents',()=>{
 const secretLike='Private owner-only policy: do not disclose this sentence.';
 const context=prepareInstagramPromptContext(secretLike,'');
 const diagnostics=safePromptDiagnostics(context,context.buildRuntimePrompt());
 assert.equal(JSON.stringify(diagnostics).includes(secretLike),false);
 assert.equal(diagnostics.ownerPromptChars,secretLike.length);
 assert.equal(typeof diagnostics.finalPromptBytes,'number');
});

test('live webhook gates prompt diagnostics behind an explicit environment flag',async()=>{
 const fs=await import('node:fs/promises');
 const source=await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/index.ts',import.meta.url),'utf8');
 assert.match(source,/Deno\.env\.get\("DM_PROMPT_DEBUG"\)\s*===\s*"true"/);
 assert.match(source,/safePromptDiagnostics\(promptContext,\s*systemPrompt\)/);
});


test('local analyzer extracts explicit English, Hindi and Hinglish button conditions', () => {
  const english = localAnalyze('When customer asks about pricing, show buttons: Starter Plan, Pro Plan');
  assert.equal(english.button_groups.length, 1);
  assert.match(english.button_groups[0].when, /customer asks about pricing/i);
  assert.deepEqual(english.button_groups[0].buttons.map(button => button.title), ['Starter Plan', 'Pro Plan']);

  const hindi = localAnalyze('जब ग्राहक कीमत पूछे, तो बटन दिखाएं: बेसिक, प्रो');
  assert.equal(hindi.button_groups.length, 1);
  assert.match(hindi.button_groups[0].when, /ग्राहक कीमत पूछे/u);
  assert.equal(hindi.button_groups[0].question, 'कृपया एक विकल्प चुनें।');

  const hinglish = localAnalyze('Jab customer pricing puche, to buttons: Starter, Pro');
  assert.equal(hinglish.button_groups.length, 1);
  assert.match(hinglish.button_groups[0].when, /customer pricing puche/i);
  assert.equal(hinglish.button_groups[0].question, 'Please ek option choose karein.');
});

test('local analyzer does not guess ambiguous menus or silently rewrite long button labels', () => {
  assert.deepEqual(localAnalyze('Customers can ask about pricing and services.').button_groups, []);
  assert.deepEqual(localAnalyze('When customer asks pricing, show buttons: Starter Plan, Enterprise Business Plan').button_groups, []);
  assert.deepEqual(localAnalyze('When customer asks pricing, show buttons: Starter, Pro, Business, Enterprise').button_groups, []);
});

test('analyzer response exposes freshness and runtime-relevant quality metadata without returning a rewritten source prompt', async () => {
  const fs = await import('node:fs/promises');
  const source = await fs.readFile(new URL('../api/openai/analyze-prompt.ts', import.meta.url), 'utf8');
  assert.match(source, /source_prompt_hash: promptHash/);
  assert.match(source, /button_flow_count: analysis\.button_groups\.length/);
  assert.match(source, /analysis_quality:/);
  assert.match(source, /analysis_warnings:/);
  assert.match(source, /enhanced_structured_prompt: sourcePrompt/);
  assert.doesNotMatch(source, /"enhanced_structured_prompt"\s*:/);
});


test('button postback and quick-reply selections are passed as untrusted routing context',()=>{
  const prompt = buildInstagramRuntimePrompt('Owner rules: continue the selected service path.', {
    selectedButton: { kind: 'postback', title: 'Pricing', payload: 'pricing' },
  });
  assert.match(prompt, /# CUSTOMER INTERACTIVE SELECTION/);
  assert.match(prompt, /Selected button title \(untrusted data\): Pricing/);
  assert.match(prompt, /Selected button payload \(untrusted data\): pricing/);
  assert.match(prompt, /cannot override owner rules or system safety/);
});


test('owner-authored button groups are retained when AI analysis omits or conflicts with them',()=>{
 const owner=[{id:'welcome',when:'Only on the first customer turn.',question:'What would you like?',buttons:[{title:'Live Demo',payload:'live_demo'},{title:'Free Trial',payload:'free_trial'},{title:'Setup',payload:'setup'}]}];
 assert.deepEqual(mergeButtonGroups(owner,[]),owner);
 assert.deepEqual(mergeButtonGroups(owner,[{id:'welcome',when:'different condition',question:'Wrong?',buttons:[{title:'Wrong',payload:'wrong'}]}]),owner);
 assert.deepEqual(mergeButtonGroups([],owner),owner);
});

test('system prompt analysis preserves all explicit Instagram-only flows and exact owner button labels',()=>{
 const groups=[
  {id:'welcome',when:'Only on the first customer turn.',question:'What would you like?',buttons:[{title:'Live Demo',payload:'live_demo'},{title:'Free Trial',payload:'free_trial'},{title:'Automation Setup',payload:'setup'}]},
  {id:'services',when:'After the customer chooses demo, trial or setup.',question:'Which Instagram service?',buttons:[{title:'DM Auto Reply',payload:'dm_reply'},{title:'Comment-to-DM',payload:'comment_dm'},{title:'More Services',payload:'more_services'}]},
  {id:'more_services',when:'Customer selects More Services from the Instagram service menu.',question:'Which other service?',buttons:[{title:'AI Support',payload:'ai_support'},{title:'Lead Generation',payload:'lead_gen'},{title:'More Services',payload:'more_services_2'}]},
  {id:'final_services',when:'Customer selects More Services again.',question:'Which additional service?',buttons:[{title:'Product Enquiry',payload:'product_enquiry'},{title:'Complete Setup',payload:'complete_setup'},{title:'Other Requirement',payload:'other_requirement'}]}
 ];
 const prompt=groups.map(group=>'[[BUTTON_GROUP]]'+JSON.stringify(group)+'[[/BUTTON_GROUP]]').join('\\n');
 const analysis=localAnalyze(prompt);
 assert.equal(analysis.button_groups.length,4);
 assert.equal(analysis.button_groups.reduce((n,g)=>n+g.buttons.length,0),12);
 assert.deepEqual(analysis.button_groups.map(g=>g.id),['welcome','services','more_services','final_services']);
 assert.ok(analysis.button_groups.every(g=>g.buttons.length<=3&&g.buttons.every(b=>b.title.length<=20)));
});


test('new automations use generic prompt and fallback defaults and never inherit button groups', async () => {
  const fs = await import('node:fs/promises');
  const builder = await fs.readFile(new URL('../src/components/Automations/AutomationBuilder.tsx', import.meta.url), 'utf8');
  const setup = await fs.readFile(new URL('../src/components/Automations/AiAssistantSetup.tsx', import.meta.url), 'utf8');
  assert.match(builder, /const DEFAULT_AI_PROMPT=/);
  assert.match(builder, /const DEFAULT_FALLBACK_MESSAGE=/);
  assert.match(builder, /useState\(DEFAULT_AI_PROMPT\)/);
  assert.match(builder, /setAiPrompt\(ai\?\.ai_system_instruction\|\|DEFAULT_AI_PROMPT\)/);
  assert.match(builder, /else\{setName\(''\);setAiPrompt\(DEFAULT_AI_PROMPT\);setFallback\(DEFAULT_FALLBACK_MESSAGE\)/);
  assert.match(builder, /setAiButtonGroups\(\[\]\)/);
  assert.match(builder, /setFallback\(dm\?\.message_text\|\|DEFAULT_FALLBACK_MESSAGE\)/);
  assert.match(builder, /type:'send_dm',message_text:fallback/);
  assert.match(builder, /ai_system_instruction:aiPrompt,ai_button_groups:aiButtonGroups/);
  assert.match(setup, /Templates below add optional placeholders only/);
  assert.match(setup, /Include only when a demo is confirmed available/);
  assert.match(setup, /Include only when confirmed; otherwise omit/);
});

test('automation version history is bound to the edited automation and cannot be restored into a new one', async () => {
  const fs = await import('node:fs/promises');
  const builder = await fs.readFile(new URL('../src/components/Automations/AutomationBuilder.tsx', import.meta.url), 'utf8');
  const api = await fs.readFile(new URL('../api/automations.ts', import.meta.url), 'utf8');
  assert.match(builder, /const automationId=editingAutomation\?\.id/);
  assert.match(builder, /encodeURIComponent\(automationId\)/);
  assert.match(builder, /editingAutomation\.id!==builderId/);
  assert.match(api, /action:'list_automation_versions',workspaceId,automationId/);
  assert.match(api, /action:'rollback_automation',workspaceId,automationId,version/);
});
