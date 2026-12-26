import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { transform } from 'esbuild';
import { createHmac } from 'node:crypto';

const source = (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/interactiveButtons.ts', import.meta.url), 'utf8')).replace(/^export /gm, '') + '\n' + (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/sharedReelContext.ts', import.meta.url), 'utf8')).replace(/^export /gm, '') + '\n' + (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/instagramProfiles.ts', import.meta.url), 'utf8')).replace(/^export /gm, '') + '\n' + (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/instagramApiError.ts', import.meta.url), 'utf8')).replace(/^export /gm, '') + '\n' + (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/index.ts', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
const imageVisionSource = (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/imageVision.ts', import.meta.url), 'utf8')).replace(/^export /gm, '');
const criticalOwnerRulesSource = (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/criticalOwnerRules.ts', import.meta.url), 'utf8')).replace(/^export /gm, '');
const compiled = await transform(imageVisionSource + '\n' + (await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/dmTurns.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/openaiConfig.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/customerFacts.ts',import.meta.url),'utf8')).replace(/^export /gm,'').replace(/^import .*;\n/gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/smartMemory.ts',import.meta.url),'utf8')).replace(/^export /gm,'').replace(/^import .*;\n/gm,'')+'\n'+criticalOwnerRulesSource+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/adAttribution.js',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/salesPresentation.ts',import.meta.url),'utf8')).replace(/^export /gm,'')+'\n'+(await fs.readFile(new URL('../supabase/functions/instagram-live-webhook/catalogRuntime.ts',import.meta.url),'utf8')).replace(/^export /gm,'').replace(/^import .*;\n/gm,'')+'\n'+source + '\nglobalThis.helpers = { getSenderProfile, extractAutomationEvents, extractOutgoingMessages, conversationHistory, matchAutomation, executeStaticActions, createTypingSession, persistInboundMessage, loadSendableCatalog, sendInstagramCatalog };', { loader: 'ts', format: 'esm' });
const ai = { id: 'ai-rule', name: 'AI', status: 'active', trigger_type: 'dm_ai_conversation', trigger_config: {},
  actions: [{ type: 'ai_chatbot', ai_system_instruction: 'Sell watches' }, { type: 'send_dm', message_text: 'Fallback reply' }] };
const staticRule = (type, config = {}) => ({ id: type + '-rule', name: type, status: 'active', trigger_type: type, trigger_config: config,
  actions: [{ type: 'send_dm', message_text: 'Static reply' }] });

function fixture(automations = [ai], options = {}) {
  const writes = [], apiCalls = [], aiInputs = [], rpcCalls = [], claims = new Set(), history = new Map(), tasks = [], deliveryKeys = new Set();
  const partLedger=new Map(),turns=new Map();
  const inbox=new Map((options.initialInbox||[]).map(row=>[row.id,row]));
  const threadRows=sender=>[...inbox.values()].filter(r=>r.data.from_ig_id===sender).sort((a,b)=>Date.parse(a.data.timestamp)-Date.parse(b.data.timestamp)||a.id.localeCompare(b.id));
  const outboundVersion=sender=>JSON.stringify(threadRows(sender).filter(r=>r.data.direction==='out').map(r=>[r.id,r.data.message_text]));
  let standardUsed=options.quotaUsed||0, aiUsedCount=options.aiUsed||0;
  const account = { ig_user_id: 'business', username: 'business_handle', access_token: 'test-token', own_sender_ids: options.ownSenderIds || [] };
  const admin = {
    from(table) {
      let columns = '', mutation = null, filters = {};
      const query = {
        select(value) { columns = value; return query; },
        eq(key, value) { filters[key] = value; return query; },
        or() { return query; }, delete() { mutation = { deleted: true, ...filters }; return query; }, in(key,values) { filters['in:'+key]=values;return query; }, order() { return query; }, range() { return query; }, limit() { return query; },
        insert(value) { mutation = {...value,__insert:true}; return query; }, upsert(value) { mutation = value; return query; }, update(value) { mutation = value; return query; },
        async maybeSingle() { return result(true); },
        then(resolve, reject) { return Promise.resolve(result(false)).then(resolve, reject); },
      };
      async function result(single) {
        if (mutation) {
          if(mutation.__insert&&partLedger.has(mutation.id))return {data:null,error:{code:'23505'}};
          if((mutation.collection||filters.collection)==='catalog_delivery_parts'){if(mutation.deleted)partLedger.delete(filters.id);else partLedger.set(mutation.id,mutation);}
          writes.push({ table, ...mutation, ...(mutation.deleted ? filters : {}) });
          if (table === 'autoreply_dm_history') history.set(mutation.sender_id, mutation.messages);
          if(table==='autoreply_documents'&&mutation.collection==='inbox_messages')inbox.set(mutation.id,mutation);
          return { data: null, error: null };
        }
        if (table === 'autoreply_plans') {
          assert.equal(columns, 'id,total_messages,ai_replies');
          return options.quotaError ? { error: { code: 'network' } } : { data: { id: 'free', total_messages: 1500, ai_replies: 1000 } };
        }
        if (table === 'autoreply_profiles') throw new Error('Production identity table has no data column');
        if (table === 'autoreply_documents' && filters.collection === 'automations') {
          options.onRulesStart?.();
          if (options.rulesGate) await options.rulesGate;
          return { data: automations.map(a => ({ id: a.id, data: a })) };
        }
        if (table === 'autoreply_documents' && filters.collection === 'contacts') {
          options.onInboundStart?.();
          if (options.inboundGate) await options.inboundGate;
          if (options.inboundFails) return { data: null, error: { code: 'database' } };
          return { data: options.contacts || [] };
        }
        if(table==='autoreply_documents'&&filters.collection==='inbox_messages'&&filters['data->>direction']){
          assert.equal(filters.user_id,'workspace');
          return {data:[...inbox.values()].filter(row=>row.data.direction===filters['data->>direction']&&(!filters['in:id']||filters['in:id'].includes(row.id))&&(!filters['in:data->>from_ig_id']||filters['in:data->>from_ig_id'].includes(row.data.from_ig_id)))};
        }
        if (table === 'autoreply_documents' && filters.collection === 'catalog_delivery_parts')return {data:partLedger.get(filters.id)||null,error:null};
        if (table === 'autoreply_documents' && filters.collection === 'catalogs') { const c=(options.catalogs||[]).find(c=>c.id===filters.id);return {data:c?{id:c.id,data:c}:null}; }
        if (table === 'autoreply_documents' && filters.collection === 'catalog_products') return {data:(options.products||[]).map(p=>({id:p.id,data:p}))};
        if (table === 'autoreply_documents') return { data: single ? null : [] };
        return { data: single ? null : [] };
      }
      return query;
    },
    async rpc(name, args) {
      rpcCalls.push({name,args});
      if(name==='autoreply_dm_turn'){
        if(args.p_action==='register'&&options.turnRegistrationGate)await options.turnRegistrationGate;
        const key=args.p_workspace+':'+args.p_sender;let turn=turns.get(key)||{revision:0,pending_ids:[],seen:new Map(),phase:'collecting'};
        if(args.p_action==='register'){
          if(turn.seen.has(args.p_message))return {data:{...turn,revision:turn.seen.get(args.p_message)}};
          turn={...turn,revision:turn.revision+1,pending_ids:[...turn.pending_ids,args.p_message],phase:'collecting'};turn.seen.set(args.p_message,turn.revision);turns.set(key,turn);
        }
        const latest=args.p_revision===turn.revision;let claimed=false;
        if(args.p_action==='claim'&&latest&&turn.phase==='collecting'){turn.phase='sending';claimed=true;}
        if(args.p_action==='finish'&&latest){turn.phase='sent';turn.pending_ids=[];}
        return {data:{revision:turn.revision,pending_ids:turn.pending_ids,latest,ready:true,quiet_ms:0,claimed,phase:turn.phase}};
      }
      if(name==='autoreply_conversation_context'){
        const saved=threadRows(args.p_sender).filter(r=>r.id!==args.p_exclude_message);
        return {data:{history:saved.slice(-20).map(r=>({id:r.id,role:r.data.direction==='out'?'assistant':'user',content:r.data.message_text,at:Date.parse(r.data.timestamp)})),thread_outbound_version:outboundVersion(args.p_sender)}};
      }
      if(name==='autoreply_record_instagram_outbound'){
        if(options.outboundStoreFails)return {error:{message:'Store unavailable'}};
        if(args.p_business_id!=='business'||args.p_recipient_id==='business'||(!args.p_is_echo&&args.p_sender_id!=='business'&&!account.own_sender_ids.includes(args.p_sender_id)))return {data:{recorded:false}};
        const duplicate=inbox.has(args.p_message_id);
        if(!duplicate){const row={user_id:'workspace',collection:'inbox_messages',id:args.p_message_id,data:{from_ig_id:args.p_recipient_id,direction:'out',is_automated:false,message_text:args.p_text,timestamp:args.p_timestamp}};inbox.set(row.id,row);writes.push({table:'autoreply_documents',...row});}
        return {data:{recorded:true,duplicate}};
      }
      if(name==='autoreply_request_human_handoff'){
        if(options.handoffStoreFails)return {error:{message:'Database unavailable'}};
        if(options.controlChanged)return {data:{ok:true,superseded:true}};
        options.handoffPaused=true;
        writes.push({collection:'ai_thread_controls',id:args.p_sender,data:{paused:true,human_handoff:true}});
        writes.push({collection:'workspace_notices',data:{type:'human_handoff'}});
        return {data:{ok:true,created:true,id:'handoff-fixture'}};
      }
      if (name === 'autoreply_get_usage') {
        options.onUsageStart?.();
        if (options.usageGate) await options.usageGate;
        return { data: { total_messages: options.quotaUsed || 0, ai_replies: 0 } };
      }
      if(name === 'autoreply_increment_automation_stats') {options.onStats?.(args);return {data:null,error:null};}
      if(name === 'autoreply_reserve_automation_delivery'||name === 'autoreply_reserve_thread_delivery'||name === 'autoreply_reserve_context_delivery') {
        if(name==='autoreply_reserve_context_delivery'&&(options.contextChanged||args.p_context_version!==outboundVersion(args.p_sender_id)))return {data:{allowed:false,reason:'conversation_context_changed'}};
        if(options.disconnected)return {data:{allowed:false,reason:'instagram_disconnected'}};
        if(options.automationPaused)return {data:{allowed:false,reason:'automation_paused_or_deleted'}};
        if(options.handoffPaused)return {data:{allowed:false,reason:'conversation_ai_paused'}};
        if(options.controlChanged)return {data:{allowed:false,reason:'conversation_control_changed'}};
        if(options.threadPaused)return {data:{allowed:false,reason:'conversation_ai_paused'}};
        if(options.quotaError) return {data:null,error:{code:'quota_unavailable'}};
        const isAi=args.p_is_ai,used=isAi?aiUsedCount:standardUsed,limit=1500;
        if(deliveryKeys.has(args.p_delivery_key)) return {data:{allowed:false,reason:'already_claimed'},error:null};
        if(!options.unlimited&&used>=limit) return {data:{allowed:false,reason:isAi?'ai_limit_reached':'normal_limit_reached'},error:null};
        deliveryKeys.add(args.p_delivery_key);
        if(isAi) aiUsedCount++; else standardUsed++;
        return {data:{allowed:true,reason:'reserved'},error:null};
      }
      if(name === 'autoreply_capture_customer' && options.captureFails)return {data:null,error:{message:'Customer data store unavailable'}};
      if(name === 'autoreply_finish_delivery_quota') return {data:true,error:null};
      if (name === 'autoreply_prepare_automation_event') {
        options.onPrepare?.();
        if (options.prepareGate) await options.prepareGate;
        if (options.quotaError) return { data: null, error: { code: 'database' } };
        const duplicate = claims.has(args.p_message_id);
        claims.add(args.p_message_id);
        const saved=threadRows(args.p_sender_id).filter(r=>r.id!==args.p_message_id);
        return { data: { user_id: 'workspace', account, automation: ai,
          automations:automations.map(a=>({...a})), campaign_automation:options.campaignAutomation||null, thread_ai_paused:options.threadPausedAtPrepare===true||options.handoffPaused===true,thread_human_handoff:options.handoffPaused===true,thread_control_version:"", quota: { normalUsed: options.quotaUsed || 0, normalLimit: options.unlimited?null:1500, unlimited:options.unlimited===true, totalUsed: options.quotaUsed || 0, totalLimit:1500, aiUsed: options.aiUsed || 0, aiLimit: options.unlimited?null:1500 },
          history: saved.length?saved.slice(-12).map(r=>({id:r.id,role:r.data.direction==='out'?'assistant':'user',content:r.data.message_text,at:Date.parse(r.data.timestamp)})):history.get(args.p_sender_id)||[],
          manual_context:saved.filter(r=>r.data.direction==='out'&&r.data.is_automated===false).map(r=>({id:r.id,role:'assistant',content:r.data.message_text,at:Date.parse(r.data.timestamp)})).at(-1)||null,
          thread_outbound_version:outboundVersion(args.p_sender_id), message_state: duplicate ? 'duplicate' : 'new' } };
      }
      return { data: {}, error: null };
    },
  };
  // PostgrestBuilder is a lazy PromiseLike with .then(), not a native Promise.
  // Model the real SDK here so background dispatch cannot be hidden by async mocks.
  const nativeRpc = admin.rpc.bind(admin);
  admin.rpc = (name, args) => name === 'autoreply_dispatch_memory_worker'
    ? { then(resolve, reject) { return nativeRpc(name, args).then(resolve, reject); } }
    : nativeRpc(name, args);
  let handler;
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} }, Request, Response, URL, URLSearchParams, btoa, TextEncoder, AbortController, AbortSignal, setTimeout: options.setTimeout || setTimeout, clearTimeout: options.clearTimeout || clearTimeout, performance, crypto: globalThis.crypto,
    createClient: () => admin,
    EdgeRuntime: { waitUntil: task => tasks.push(task) },
    Deno: { env: { get: key => ({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', INSTAGRAM_APP_SECRET: 'relay-secret', OPENAI_API_KEY: options.noAI ? '' : 'ai-key' })[key] }, serve: value => { handler = value; } },
    fetch: async (url, init = {}) => {
      const body = JSON.parse(init.body || '{}');
      if (String(url).includes('lookaside.fbsbx.com')) { const bytes=String(url).includes('customer-b')?new Uint8Array([0xff,0xd8,0xff,0xe0,0x00,0x10,0x4a,0x46,0x49,0x46,0x42]):new Uint8Array([0xff,0xd8,0xff,0xe0,0x00,0x10,0x4a,0x46,0x49,0x46]); return new Response(bytes, { status: 200, headers: { 'content-type': 'image/jpeg' } }); }
      if (String(url).includes('api.openai.com')) {
        if(body.response_format?.type==='json_object'){options.onDetailScan?.();const vision=body.messages.some(m=>Array.isArray(m.content));if(vision)options.onVisionRequest?.(body);if(vision&&options.visionFails)return Response.json({error:{message:'Image unavailable'}},{status:400});return Response.json({choices:[{message:{content:vision?JSON.stringify(options.products?.length?{matches:(options.photoSelections||[{product_id:options.products[0].id,image_indexes:[0]}]).map((selection,input_index)=>({input_index,product_id:selection.product_id,image_index:selection.image_indexes[0],confidence:0.99,distinctive:true,ambiguous:false}))}:{description:'Silver watch with adjustable strap',uncertain:false}):'{}'}}]});}
        aiInputs.push(body.messages);
        if(options.handoff)return Response.json({choices:[{message:{tool_calls:[{function:{name:'handoff_to_human',arguments:options.malformedHandoff?'{bad-json':JSON.stringify({reason:'customer_requested',summary:'Customer wants a human',workspaceId:'forged-target'})}}]}}]});
        if(options.onAIStart)await options.onAIStart(body);
        if (options.aiFails) return Response.json({ error: { message: 'AI outage' } }, { status: 503 });
        return Response.json({ choices: [{ message: options.photoSelections ? {tool_calls:[{id:'photos',type:'function',function:{name:'send_product_photos',arguments:JSON.stringify({selections:options.photoSelections,caption:options.aiCaption||''})}}]} : options.chooseCatalog ? {tool_calls:[{function:{name:'send_catalog',arguments:JSON.stringify({page:options.catalogPage||1,caption:options.aiCaption||''})}}]} : { content: 'AI: ' + body.messages.at(-1).content } }] });
      }
      if (String(url).includes('graph.instagram.com')) {
        apiCalls.push({ url: String(url), body, signal: init.signal });
        if (body.message && options.sendFails) return Response.json({ error: { message: 'Missing permission' } }, { status: 403 });
        if (body.sender_action === 'typing_on') options.onTypingAttempt?.(apiCalls.filter(c=>c.body.sender_action==='typing_on').length);
        if (body.sender_action === 'typing_on' && options.typingGate) await options.typingGate;
        if (body.sender_action === 'typing_on' && options.typingFailure && apiCalls.filter(c=>c.body.sender_action==='typing_on').length===1) return Response.json({error:{message:'Temporary error'}},{status:options.typingFailure});
        if (body.message) { const number=apiCalls.filter(call=>call.body.message).length;options.onMessage?.(number,body);if(options.failMessageAt===number)return Response.json({error:{message:'Rejected part'}},{status:403});if(options.ambiguousMessageAt===number)throw Error('Network timeout');if(options.messageGateAt===number)await options.messageGate;options.onSend?.(); if (options.sendGate) await options.sendGate; return Response.json({ message_id: 'out-' + apiCalls.length }); }
        if (String(url).endsWith('/replies')) return Response.json({ id: 'public-reply' });
        if(String(url).includes('/conversations?'))return Response.json({data:options.profileConversations||[]});
        return Response.json(options.senderProfile||{username:'customer'},{status:options.profileHttpStatus||200});
      }
      throw new Error('Unexpected network request ' + url);
    },
  });
  vm.runInContext(compiled.code, context);
  return {
    helpers: context.helpers, apiCalls, aiInputs, rpcCalls, writes,partLedger,
    sendCatalog:(catalog,key='test-delivery')=>context.helpers.sendInstagramCatalog('business','customer','test-token',catalog,{admin,workspaceId:'workspace',key}),
    persist: (item, profile, count = true) => context.helpers.persistInboundMessage(admin, "workspace", item, profile, count),
    async post(event, secret = 'relay-secret') {
      const response = await handler(new Request('https://project.supabase.co/functions/v1/instagram-live-webhook', { method: 'POST',
        body: JSON.stringify({ event, metaAppSecret: secret }) }));
      for (let i = 0; i < tasks.length; i++) await tasks[i];
      return { status: response.status, body: await response.json() };
    },
    async direct(event, secret = 'relay-secret') {
      const body = JSON.stringify(event);
      const signature = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
      const response = await handler(new Request('https://project.supabase.co/functions/v1/instagram-live-webhook', {
        method: 'POST', body, headers: { 'x-hub-signature-256': signature },
      }));
      for (let i = 0; i < tasks.length; i++) await tasks[i];
      return { status: response.status, body: await response.json() };
    },
  };
}

const dm = (id = 'm1', text = 'price?', extras = {}) => ({ object: 'instagram', entry: [{ id: 'business', time: Date.now(), messaging: [
  { sender: { id: 'customer' }, recipient: { id: 'business' }, timestamp: Date.now(), message: { mid: id, text, ...extras } },
] }] });
test('a new outbound recipient gets its real handle from the verified conversation without waiting for dashboard refresh',async()=>{
 const f=fixture([ai],{senderProfile:{error:{code:230,message:'User consent required'}},profileHttpStatus:500,profileConversations:[{participants:{data:[{id:'17840000000000001',username:'business'},{id:'770000000000001',username:'new_real_customer'}]}}]});
 const profile=await f.helpers.getSenderProfile('770000000000001','test-token','17840000000000001');
 assert.equal(profile.username,'new_real_customer');assert.equal(profile.avatar_url,'');
 assert.equal(f.apiCalls.filter(call=>call.body.message).length,0);
});
const comment = (media = 'post1', text = 'price') => ({ object: 'instagram', entry: [{ id: 'business', time: Date.now(), changes: [
  { field: 'comments', value: { id: 'comment1', text, from: { id: 'customer' }, media: { id: media } } },
] }] });

const outgoing=(id='manual-intro',text='Our automation demo includes setup help.',recipient='customer')=>({object:'instagram',entry:[{id:'business',messaging:[{sender:{id:'business'},recipient:{id:recipient},timestamp:Date.now(),message:{mid:id,text,is_echo:true}}]}]});
test('signed native Instagram message is saved as context, never an AI trigger, then the reply sees it and the business prompt',async()=>{
 const f=fixture();const intro='Our demo includes setup help. '+'Important business details. '.repeat(60)+'The trial lasts five days.';
 assert.equal((await f.direct(outgoing('manual-intro',intro))).body.outgoingSaved,1);
 assert.equal(f.aiInputs.length,0);assert.equal(f.apiCalls.length,0);
 assert.equal(f.writes.filter(w=>w.collection==='ai_thread_controls').length,0);
 assert.equal((await f.post(dm('customer-reply','Yes, how do I set it up?'))).body.sent,1);
 const input=f.aiInputs[0];assert.ok(input[0].content.includes('Sell watches'));
 assert.equal(input.filter(m=>m.role==='assistant'&&m.content===intro).length,1);
 assert.equal(input.at(-1).content,'Yes, how do I set it up?');
});
test('native outgoing messages remain available across handler reloads without enabling a paused conversation',async()=>{
 const first=fixture();await first.post(outgoing());
 const saved=first.writes.filter(w=>w.collection==='inbox_messages');
 const restarted=fixture([ai],{initialInbox:saved});await restarted.post(dm('after-restart'));
 assert.ok(restarted.aiInputs[0].some(m=>m.content.includes('Our automation demo includes setup help')));
 const paused=fixture([ai],{initialInbox:saved,handoffPaused:true});await paused.post(outgoing('manual-takeover','I am helping you manually.'));
 assert.equal((await paused.post(dm('still-paused'))).body.sent,0);assert.equal(paused.aiInputs.length,0);
 assert.equal(paused.writes.some(w=>w.collection==='ai_thread_controls'),false);
});
test('duplicate echoes do not duplicate context and another customer cannot see the manual intro',async()=>{
 const f=fixture();const event=outgoing();event.entry[0].changes=[{field:'messages',value:event.entry[0].messaging[0]}];
 await f.post(event);await f.post(event);
 assert.equal(f.writes.filter(w=>w.id==='manual-intro').length,1);
 const other=dm('unrelated','What is this?');other.entry[0].messaging[0].sender.id='another-customer';await f.post(other);
 assert.ok(!f.aiInputs[0].some(m=>m.content.includes('Our automation demo includes setup help')));
});
test('outgoing echoes in both Meta payload shapes are stored before a customer reply in the same batch',async()=>{
 const f=fixture();const event=dm('mixed-reply','How does your demo work?');
 event.entry[0].changes=[{field:'message_echoes',value:outgoing().entry[0].messaging[0]}];
 assert.equal((await f.post(event)).body.sent,1);
 assert.ok(f.aiInputs[0].some(m=>m.role==='assistant'&&m.content.includes('Our automation demo')));
});
test('an unflagged business outgoing is context; invalid signatures and failed storage never cause AI or a send',async()=>{
 const f=fixture();const event=outgoing();delete event.entry[0].messaging[0].message.is_echo;
 assert.equal((await f.direct(event,'invalid')).status,403);assert.equal(f.writes.length,0);
 assert.equal((await f.post(event)).body.outgoingSaved,1);assert.equal(f.apiCalls.length,0);
 const failed=fixture([ai],{outboundStoreFails:true});assert.equal((await failed.post(event)).status,503);assert.equal(failed.apiCalls.length,0);
 const retry=fixture();await retry.post(event);assert.equal(retry.aiInputs.length,0);
});
test('a new business message during generation blocks the stale AI answer before dispatch',async()=>{
 const options={onAIStart:()=>{options.contextChanged=true;}};const f=fixture([ai],options);
 const r=await f.post(dm('context-race'));assert.equal(r.body.sent,0);assert.equal(r.body.results[0].reason,'conversation_context_changed');
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 assert.ok(f.rpcCalls.some(c=>c.name==='autoreply_reserve_context_delivery'&&typeof c.args.p_context_version==='string'));
});
test('manual context remains complete beyond twelve recent turns and is kept in chronological order within the window',()=>{
 const f=fixture();const anchor={id:'intro',role:'assistant',content:'x'.repeat(5000)};
 const recent=Array.from({length:12},(_,i)=>({id:'turn-'+i,role:i%2?'assistant':'user',content:'Turn '+i}));
 const old=f.helpers.conversationHistory({history:recent,manual_context:anchor});assert.equal(old[0].content,anchor.content);assert.equal(old.length,13);
 const current=f.helpers.conversationHistory({history:[recent[0],anchor,recent[1]],manual_context:anchor});
 assert.deepEqual(Array.from(current,m=>m.id),['turn-0','intro','turn-1']);
 const huge=f.helpers.conversationHistory({history:recent.map(m=>({...m,content:'y'.repeat(6000)})),manual_context:anchor});
 assert.ok(huge.reduce((n,m)=>n+m.content.length,0)<=24000);assert.equal(huge[0].content.length,5000);
});

test('signed ad referral is stored on the customer message and guides the selected catalog product',async()=>{
 const seller={...ai,actions:ai.actions.map(action=>action.type==='ai_chatbot'?{...action,catalog_id:'products'}:action)};
 const f=fixture([seller],{catalogs:[{id:'products',name:'Gift catalog',active:true}],products:[
  {id:'frame',catalog_id:'products',name:'Photo Frame',price:'₹250',description:'Gift photo frame',active:true,images:[],ad_refs:['12000111111']},
  {id:'necklace',catalog_id:'products',name:'Love Pair Necklace',price:'₹360',description:'Gift necklace',active:true,images:[],ad_refs:['12000222222']},
 ]});
 const event=dm('ad-referral','What is the price?',{referral:{ad_id:'12000222222',source:'ADS'}});
 assert.equal((await f.direct(event,'wrong')).status,403);
 assert.equal(f.writes.length,0);
 const result=await f.direct(event);
 assert.equal(result.body.sent,1);
 const inbound=f.writes.find(w=>w.collection==='inbox_messages'&&w.id==='ad-referral');
 assert.equal(inbound?.data?.ad_source?.ad_id,'12000222222');
 assert.equal(f.writes.find(w=>w.collection==='contacts')?.data?.last_ad_source?.ad_id,'12000222222');
 assert.match(f.aiInputs[0][0].content,/Meta-reported product source DATA/);
 assert.match(f.aiInputs[0][0].content,/"name":"Love Pair Necklace"/);
});
test('first AI DM generates and sends a confirmed reply against real schema', async () => {
  const f = fixture(); const r = await f.post(dm());
  assert.equal(r.status, 200); assert.equal(r.body.sent, 1); assert.equal(f.aiInputs.length, 1);
  assert.equal(f.apiCalls.filter(c => c.body.message).length, 1);
  assert.deepEqual(f.apiCalls.filter(c => c.body.sender_action).map(c => c.body.sender_action), ['typing_on', 'typing_off']);
  assert.ok(f.apiCalls.findIndex(c => c.body.sender_action === 'typing_off') > f.apiCalls.findIndex(c => c.body.message), 'Typing is stopped after the send request');
});
test('unlimited administrator continues AI replies beyond all plan quotas',async()=>{
 const f=fixture([ai],{unlimited:true,aiUsed:200000,quotaUsed:200000});const r=await f.post(dm());
 assert.equal(r.body.sent,1);assert.equal(f.aiInputs.length,1);
 assert.ok(f.rpcCalls.some(c=>['autoreply_reserve_automation_delivery','autoreply_reserve_thread_delivery','autoreply_reserve_context_delivery'].includes(c.name)&&c.args.p_is_ai===true));
 const duplicate=await f.post(dm());assert.equal(duplicate.body.sent,0);
});
test('unlimited administrator continues standard replies without bypassing a paused automation',async()=>{
 const f=fixture([staticRule('dm')],{unlimited:true,quotaUsed:200000});assert.equal((await f.post(dm())).body.sent,1);
 const paused=fixture([{...ai,status:'paused'}],{unlimited:true,aiUsed:200000});assert.equal((await paused.post(dm())).body.sent,0);
 const disconnected=fixture([ai],{unlimited:true,aiUsed:200000,disconnected:true});assert.equal((await disconnected.post(dm())).body.sent,0);
});
test('two messages in one payload produce one reply using both messages', async () => {
 const f=fixture();const event=dm('m1','My name is Arun');event.entry[0].messaging.push(dm('m2','Mohan Colony, Tarana').entry[0].messaging[0]);
 const result=await f.post(event);assert.equal(result.body.sent,1);assert.equal(f.aiInputs.length,1);
 assert.ok(f.aiInputs[0].some(m=>m.role==='user'&&m.content==='My name is Arun'));
 assert.equal(f.aiInputs[0].at(-1).content,'Mohan Colony, Tarana');
 assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_off').length,1);
 assert.deepEqual([...new Set(f.writes.filter(w=>w.collection==='inbox_messages'&&w.data.direction==='in').map(w=>w.id))].sort(),['m1','m2']);
});

test('webhook retry never sends a duplicate reply', async () => {
  const f = fixture(); await f.post(dm()); const r = await f.post(dm());
  assert.equal(r.body.sent, 0); assert.equal(r.body.results[0].duplicate, true);
  assert.equal(f.apiCalls.filter(c => c.body.message).length, 1);
});
test('AI failure sends the configured fallback and turns typing off', async () => {
  const f = fixture([ai], { aiFails: true }); const r = await f.post(dm());
  assert.equal(r.body.sent, 1); assert.equal(r.body.results[0].fallbackUsed, true);
  assert.equal(f.apiCalls.find(c => c.body.message).body.message.text, 'Fallback reply');
});
test('static keyword DM takes precedence over AI without an AI request', async () => {
  const f = fixture([ai, staticRule('dm', { all_or_keywords: 'keywords', keywords: ['price'] })]); const r = await f.post(dm());
  assert.equal(r.body.sent, 1); assert.equal(f.aiInputs.length, 0);
  assert.equal(f.apiCalls.find(c => c.body.message).body.message.text, 'Static reply');
});
test('story rules target the selected story and never fall through to AI', async () => {
  const f = fixture([ai, staticRule('story_reply', { media_scope: 'specific_media', selected_media_id: 'story1' })]);
  assert.equal((await f.post(dm('storymsg', 'nice', { reply_to: { story: { id: 'story1' } } }))).body.sent, 1);
  assert.equal((await f.post(dm('otherstory', 'nice', { reply_to: { story: { id: 'other' } } }))).body.sent, 0);
  assert.equal(f.aiInputs.length, 0);
});
test('comments send one private reply by comment_id before the public reply', async () => {
  const rule = staticRule('comment', { media_scope: 'specific_media', selected_media_id: 'post1' });
  rule.actions.unshift({ type: 'reply_comment', comment_reply_text: 'Sent you a DM' });
  const f = fixture([ai, rule]); const r = await f.post(comment());
  assert.equal(r.body.sent, 1); assert.equal(f.aiInputs.length, 0);
  const sends=f.apiCalls.filter(c=>c.body.message||c.body.sender_action);
  assert.equal(sends[0].body.recipient.comment_id, 'comment1');
  assert.equal(sends[1].body.message, 'Sent you a DM');
  assert.ok(f.apiCalls.every(c => c.signal instanceof AbortSignal));
});
test('comment media and keyword mismatches send nothing', async () => {
  const f = fixture([ai, staticRule('comment', { media_scope: 'specific_media', selected_media_id: 'post1', all_or_keywords: 'keywords', keywords: ['price'] })]);
  assert.equal((await f.post(comment('post2'))).body.sent, 0);
  assert.equal((await f.post(comment('post1', 'hello'))).body.sent, 0);
});
test('failed private reply cannot publish a false sent-you-a-DM comment', async () => {
  const rule = staticRule('comment'); rule.actions.push({ type: 'reply_comment', comment_reply_text: 'Sent you a DM' });
  const f = fixture([rule], { sendFails: true }); const r = await f.post(comment());
  assert.equal(r.body.sent, 0); assert.equal(r.body.results[0].reason, 'automation_action_failed');
  assert.equal(f.apiCalls.filter(c=>c.body.message||c.body.sender_action).length, 1);
  assert.ok(f.rpcCalls.some(c=>c.name==='autoreply_finish_delivery_quota' && c.args.p_sent===false),'confirmed provider rejection releases its standard quota slot');
});
test('definitive AI send rejection returns the AI quota reservation',async()=>{
  const f=fixture([ai],{sendFails:true});const r=await f.post(dm('ai-denied'));
  assert.equal(r.body.sent,0);
  assert.ok(f.rpcCalls.some(c=>c.name==='autoreply_finish_delivery_quota' && c.args.p_sent===false),'rejected AI send releases quota');
});
test('preparation or quota failure blocks send before typing and returns an error', async () => {
  const f = fixture([ai], { quotaError: true }); const r = await f.post(dm());
  assert.equal(r.body.results[0].reason, 'context_lookup_failed'); assert.equal(f.apiCalls.length, 0);

});
test('exhausted AI quota never starts typing', async () => {
  const f = fixture([ai], { aiUsed: 1500 }); const r = await f.post(dm());
  assert.equal(r.body.results[0].reason, 'monthly_ai_limit_reached'); assert.equal(f.apiCalls.filter(c=>c.body.message||c.body.sender_action).length, 0);
});
test('standard allowance exhaustion does not stop separately purchased AI replies',async()=>{
 const f=fixture([ai],{quotaUsed:1500});const r=await f.post(dm());
 assert.equal(r.body.sent,1);
});
test('standard DM and comment replies stop at independent standard allowance',async()=>{
 const f=fixture([staticRule('dm',{all_or_keywords:'all'})],{quotaUsed:1500});const r=await f.post(dm());
 assert.equal(r.body.results[0].reason,'monthly_standard_limit_reached');
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
});
test('paused automations and echo notifications send nothing', async () => {
  const f = fixture([{ ...ai, status: 'paused' }]); assert.equal((await f.post(dm())).body.sent, 0);
  assert.equal((await f.post(dm('echo', 'test', { is_echo: true }))).body.processed, 0);
});
test('untrusted relay payload cannot trigger an automation', async () => {
  const f = fixture(); assert.equal((await f.post(dm(), 'wrong')).status, 403); assert.equal(f.apiCalls.length, 0);
});
test('signed direct Meta webhook delivers, while an invalid signature cannot send', async () => {
  const f = fixture(); assert.equal((await f.direct(dm('invalid'), 'wrong')).status, 403);
  assert.equal((await f.direct(dm())).body.sent, 1);
});
test('two customers using identical words are never mistaken for an echo', async () => {
  const f = fixture(); await f.post(dm('first', 'price?'));
  const event = dm('second', 'price?'); event.entry[0].messaging[0].sender.id = 'another-customer';
  assert.equal((await f.post(event)).body.sent, 1);
});
test('oversized configured delay fails visibly without holding the request open', async () => {
  const rule = staticRule('dm'); rule.actions.unshift({ type: 'add_delay', delay_seconds: 3600 });
  const f = fixture([rule]); const r = await f.post(dm());
  assert.equal(r.body.results[0].reason, 'configured_delay_exceeds_20_seconds'); assert.equal(f.apiCalls.filter(c=>c.body.message||c.body.sender_action).length, 0);
});
test('a legacy unsupported auto-like cannot prevent the comment DM from sending', async () => {
  const rule = staticRule('comment'); rule.actions.unshift({ type: 'auto_like_comment' });
  const f = fixture([rule]); const r = await f.post(comment());
  assert.equal(r.body.sent, 1); assert.deepEqual(r.body.results[0].skipped_actions, ['auto_like_comment']);
});


function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
async function withinDeadline(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Independent read/send did not start')), 1000);
  })]); } finally { clearTimeout(timer); }
}
test('one preparation RPC gates typing and AI without separate rule/usage network reads', async () => {
  const ready = deferred(), started = deferred();
  const f = fixture([ai], { prepareGate: ready.promise, onPrepare: started.resolve,
    onRulesStart: () => { throw new Error('Rules should be in the preparation RPC'); },
    onUsageStart: () => { throw new Error('Usage should be in the preparation RPC'); } });
  const request = f.post(dm());
  try { await withinDeadline(started.promise); assert.equal(f.apiCalls.length, 0); assert.equal(f.aiInputs.length, 0); }
  finally { ready.resolve(); }
  assert.equal((await request).body.sent, 1);
});
test('typing is dispatched while the eligible DM turn is still being registered',async()=>{
 const registration=deferred(),typing=deferred();
 const f=fixture([ai],{turnRegistrationGate:registration.promise,onTypingAttempt:()=>typing.resolve()});
 const request=f.post(dm('typing-before-register','I want to see photo frames'));
 try{
  await withinDeadline(typing.promise);
  assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_on').length,1);
  assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 }finally{registration.resolve();}
 const response=await request;
 assert.equal(response.body.sent,1);
 assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_off').length,1);
});
test('slow typing acknowledgement cannot delay generating and sending the reply', async () => {
  const typing = deferred(), sent = deferred();
  const f = fixture([ai], { typingGate: typing.promise, onSend: sent.resolve });
  const request = f.post(dm());
  try { await withinDeadline(sent.promise); assert.equal(f.aiInputs.length, 1); }
  finally { typing.resolve(); }
  await request;
  const log = f.writes.find(w => w.collection === 'webhook_events' && w.data.status === 'sent').data;
  for (const field of ['meta_ingress_ms', 'verification_ms', 'rules_ms', 'quota_ms', 'eligibility_ms', 'typing_api_ms', 'typing_ack_ms', 'message_to_send_ack_ms']) {
    assert.equal(typeof log[field], 'number', field);
    assert.ok(log[field] >= 0, field);
  }
  assert.equal(log.typing_accepted, true);
});
test('unflagged outgoing event with a different business sender scope cannot trigger AI', async () => {
  const f = fixture(); const event = dm('outgoing', 'AI reply');
  event.entry[0].messaging[0].sender.id = 'business-in-another-scope';
  event.entry[0].messaging[0].recipient.id = 'customer';
  const r = await f.post(event);
  assert.equal(r.body.results[0].reason, 'outgoing_message');
  assert.equal(f.aiInputs.length, 0); assert.equal(f.apiCalls.length, 0);
});

test('self notification without recipient or echo flag cannot trigger AI', async () => {
  const f = fixture(); const event = dm('self', 'Our outgoing reply');
  const message = event.entry[0].messaging[0];
  delete message.recipient; delete message.sender;
  message.from = { id: 'another-business-scope', username: 'business_handle' };
  assert.equal((await f.post(event)).body.sent, 0);
  assert.equal(f.aiInputs.length, 0); assert.equal(f.apiCalls.length, 0);
});
test('is_self notifications never generate an AI reply', async () => {
  const f = fixture(); assert.equal((await f.post(dm('self', 'Reply', { is_self: true }))).body.processed, 0);
  assert.equal(f.aiInputs.length, 0);
});

test('typing stays active throughout a slow Send API request and stops after confirmation', async () => {
  const delivery = deferred(), sending = deferred();
  const f = fixture([ai], { sendGate: delivery.promise, onSend: sending.resolve });
  const request = f.post(dm());
  try {
    await withinDeadline(sending.promise);
    await new Promise(done => setImmediate(done));
    assert.ok(f.apiCalls.some(c => c.body.sender_action === 'typing_on'));
    assert.equal(f.apiCalls.some(c => c.body.sender_action === 'typing_off'), false,
      'No empty gap while Meta is still accepting the message');
  } finally { delivery.resolve(); }
  assert.equal((await request).body.sent, 1);
  assert.equal(f.apiCalls.filter(c => c.body.sender_action === 'typing_off').length, 1);
});


test('transient typing failure retries independently while AI sends one reply', async () => {
  const gate=deferred(),retried=deferred();
  const f = fixture([ai], { typingFailure: 500,sendGate:gate.promise,onTypingAttempt:n=>{if(n===2)retried.resolve();} });
  const request=f.post(dm('retry-typing'));
  try { await retried.promise; } finally { gate.resolve(); }
  await request;
  assert.equal(f.aiInputs.length, 1);
  assert.equal(f.apiCalls.filter(c=>c.body.message).length, 1);
  assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_on').length, 2);
});

test('a stale turn cannot turn off the next turn while the first typing request is pending', async () => {
  const f = fixture(), pending = deferred(), entered = deferred(), calls=[];
  const first=f.helpers.createTypingSession('conversation',async(action)=>{calls.push('old:'+action);entered.resolve();await pending.promise;return {};},()=>{});
  await entered.promise;
  const oldStop=first.stop();
  const second=f.helpers.createTypingSession('conversation',async(action)=>{calls.push('new:'+action);return {};},()=>{});
  pending.resolve();
  await Promise.all([first.first,oldStop,second.first]);
  assert.deepEqual(calls,['old:typing_on','new:typing_on']);
  await second.stop();
  assert.deepEqual(calls,['old:typing_on','new:typing_on','new:typing_off']);
});

test('permanent typing errors do not retry or prevent the text reply', async()=>{
  const f=fixture([ai],{typingFailure:403});
  await f.post(dm('denied-typing'));
  assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_on').length,1);
  assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);
});


test('long replies refresh typing and stopping cancels the scheduled refresh', async()=>{
  const timers=new Map();let next=0;const calls=[];
  const f=fixture([ai],{setTimeout:(callback,ms)=>{const id=++next;timers.set(id,{callback,ms});return id;},clearTimeout:id=>timers.delete(id)});
  const session=f.helpers.createTypingSession('refresh-conversation',async action=>{calls.push(action);return {};},()=>{});
  await session.first;
  assert.equal(timers.size,1);
  const [id,timer]=[...timers.entries()][0];assert.equal(timer.ms,4000);
  timers.delete(id);timer.callback();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['typing_on','typing_on']);assert.equal(timers.size,1);
  await session.stop();
  assert.equal(timers.size,0);assert.deepEqual(calls,['typing_on','typing_on','typing_off']);
});


test('inbox receives messages with every automation off and no usage or typing', async () => {
  const f = fixture([{ ...ai, status: 'paused' }]);
  const r = await f.post(dm('paused-inbound'));
  assert.equal(r.body.sent, 0);
  assert.ok(f.writes.some(row => row.collection === 'inbox_messages' && row.id === 'paused-inbound' && row.data.direction === 'in'));
  assert.equal(f.apiCalls.filter(call => call.body?.sender_action || call.body?.message).length, 0);
  assert.equal(f.writes.filter(row => row.collection === 'inbox_messages' && row.data.direction === 'out').length, 0);
});
test('inbox receives messages when quota is exhausted or a keyword does not match', async () => {
  for (const f of [fixture([ai], {aiUsed:1500}), fixture([staticRule('dm',{all_or_keywords:'keywords',keywords:['buy']})])]) {
    const r = await f.post(dm('unreplied-inbound','hello'));
    assert.equal(r.body.sent,0);
    assert.ok(f.writes.some(row => row.collection === 'inbox_messages' && row.id === 'unreplied-inbound'));
  }
});


test('verified username reconciles changed sender IDs and preserves earliest contact history', async () => {
  const f = fixture([], { contacts: [
    { id: 'old', data: { ig_user_id: 'old', ig_username: 'customer', first_interaction_at: '2026-09-01T00:00:00Z', interactions: { dms: 7 }, tags: ['VIP'], status: 'converted', avatar_url: 'saved-photo' } },
    { id: 'new', data: { ig_user_id: 'new', ig_username: 'customer', first_interaction_at: '2026-10-01T00:00:00Z', interactions: { dms: 12 }, tags: ['New'] } },
  ] });
  const saved = await f.persist({ senderId: 'new', messageId: 'm', triggerType: 'dm', timestamp: Date.now(), text: 'hello' }, { username: 'customer', avatar_url: '' }, false);
  assert.equal(saved.contact.id, 'old'); assert.equal(saved.contact.ig_user_id, 'new');
  assert.equal(saved.contact.interactions.dms, 19); assert.equal(saved.contact.status, 'converted');
  assert.equal(saved.contact.first_interaction_at, '2026-09-01T00:00:00Z');
  assert.equal(saved.inbox.from_avatar, 'saved-photo');
  assert.deepEqual(Array.from(saved.contact.ig_user_ids).sort(), ['new', 'old']);
  assert.ok(f.writes.some(w => w.collection === 'contact_identity_archive' && w.id === 'new'));
  assert.ok(f.writes.some(w => w.deleted && w.id === 'new'));
});

test('numeric fallback keeps saved username and photo when Meta profile lookup fails', async () => {
  const f = fixture([], { contacts: [{ id: 'original', data: { ig_user_id: '123456789', ig_user_ids: ['123456789'], ig_username: 'customer', avatar_url: 'photo', interactions: { dms: 7 } } }] });
  const saved = await f.persist({ senderId: '123456789', messageId: 'm', triggerType: 'dm', timestamp: Date.now(), text: 'hi' }, { username: '123456789', avatar_url: '' });
  assert.equal(saved.contact.id, 'original'); assert.equal(saved.inbox.from_username, 'customer');
  assert.equal(saved.inbox.from_avatar, 'photo'); assert.equal(saved.contact.interactions.dms, 8);
});

test('different verified usernames are never merged', async () => {
  const f = fixture([], { contacts: [{ id: 'other', data: { ig_user_id: 'other', ig_username: 'someone_else', interactions: { dms: 9 } } }] });
  const saved = await f.persist({ senderId: 'new', messageId: 'm', triggerType: 'dm', timestamp: Date.now(), text: 'hi' }, { username: 'customer', avatar_url: '' });
  assert.equal(saved.contact.id, 'new'); assert.equal(saved.contact.interactions.dms, 1);
  assert.equal(f.writes.filter(w => w.deleted).length, 0);
});


test('typing and detail scan start during storage; reply generation waits for evidence persistence', async () => {
  const storage = deferred(), typing = deferred(), generation = deferred();
  const f = fixture([ai], { inboundGate: storage.promise,
    onTypingAttempt: typing.resolve, onDetailScan: generation.resolve });
  const request = f.post(dm());
  try {
    await withinDeadline(Promise.all([typing.promise, generation.promise]));
    assert.equal(f.aiInputs.length, 0);
    assert.equal(f.apiCalls.some(c => c.body.message), false);
    assert.equal(f.apiCalls.some(c => c.body.sender_action === 'typing_off'), false);
  } finally { storage.resolve(); }
  const r = await request;
  assert.equal(r.body.sent, 1);
  const log = f.writes.find(w => w.collection === 'webhook_events' && w.data.status === 'sent').data;
  assert.equal(typeof log.inbound_save_ms, 'number');
});

test('failed inbound storage blocks delivery and cleans up typing after parallel AI', async () => {
  const f = fixture([ai], { inboundFails: true });
  const r = await f.post(dm());
  assert.equal(r.body.sent, 0);
  assert.equal(r.body.results[0].reason, 'inbox_save_failed');
  assert.equal(f.apiCalls.some(c => c.body.message), false);
  assert.equal(f.apiCalls.filter(c => c.body.sender_action === 'typing_off').length, 1);
});

test('static automation cannot send when inbound storage fails', async () => {
  const f = fixture([staticRule('dm')], { inboundFails: true });
  const r = await f.post(dm());
  assert.equal(r.body.sent, 0);
  assert.equal(r.body.results[0].reason, 'inbox_save_failed');
  assert.equal(f.apiCalls.length, 0);
});


test('verified own sender scopes are ignored before inbox, typing, AI and usage writes', async () => {
  const f = fixture([ai], { ownSenderIds: ['business-secondary-scope'] });
  const event = dm('self-alias', 'A reply mirrored without is_echo');
  event.entry[0].messaging[0].sender.id = 'business-secondary-scope';
  const r = await f.post(event);
  assert.equal(r.body.sent, 0);
  assert.equal(r.body.results[0].reason, 'outgoing_message');
  assert.equal(f.apiCalls.length, 0);
  assert.equal(f.aiInputs.length, 0);
  assert.equal(f.writes.some(w => ['contacts', 'inbox_messages'].includes(w.collection)), false);
  assert.equal((await f.post(dm('customer-after-self', 'A reply mirrored without is_echo'))).body.sent, 1);
});

const photoProducts=[{id:'watch',catalog_id:'watches',name:'Silver watch',price:'₹399',description:'Adjustable strap',url:'https://shop.example/watch',active:true,images:['https://images.example/front.jpg','https://images.example/back.jpg']}];
const photoCatalog=[{id:'watches',name:'Watches',active:true}];
test('normal DM sends one swipeable carousel with product photos and counts one confirmed message',async()=>{
 const rule=staticRule('dm');rule.actions=[{type:'send_dm',catalog_id:'watches',message_text:''}];
 const f=fixture([rule],{catalogs:photoCatalog,products:photoProducts});await f.post(dm('catalog-dm'));
 const sent=f.apiCalls.filter(c=>c.body.message);assert.equal(sent.length,1);
 const payload=sent[0].body.message.attachment.payload;assert.equal(payload.template_type,'generic');assert.equal(payload.elements.length,2);
 assert.equal(payload.elements[0].title,'Silver watch');assert.equal(payload.elements[0].buttons[0].url,'https://shop.example/watch');
 assert.ok(f.writes.some(w=>w.collection==='inbox_messages'&&w.data.catalog_id==='watches'));assert.equal(f.aiInputs.length,0);assert.equal(f.rpcCalls.filter(c=>['autoreply_reserve_automation_delivery','autoreply_reserve_thread_delivery','autoreply_reserve_context_delivery'].includes(c.name)).length,1);
});
test('AI can select an approved catalog without a second AI request; normal questions remain text',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',ai_system_instruction:'Sell watches',catalog_id:'watches'}]};
 for(const chooseCatalog of [true,false]){
 const f=fixture([rule],{catalogs:photoCatalog,products:photoProducts,chooseCatalog,onAIStart:body=>assert.ok(body.tools.some(t=>t.function.name==='send_catalog'))});await f.post(dm('ai-catalog-'+chooseCatalog,'show product photos'));
 const sent=f.apiCalls.filter(c=>c.body.message);assert.equal(sent.length,1);// The explicit catalog request is handled in one AI pass; no second classifier call.
 assert.equal(f.aiInputs.length,1);
 assert.equal(Boolean(sent[0].body.message.attachment),chooseCatalog);assert.ok(f.apiCalls.some(c=>c.body.sender_action==='typing_off'));
 }
});
test('missing, inactive, image-free and unsafe catalogs cannot be sent',async()=>{
 const rule=staticRule('dm');rule.actions=[{type:'send_dm',catalog_id:'watches'}];
 for(const options of [{catalogs:[],products:photoProducts},{catalogs:[{...photoCatalog[0],active:false}],products:photoProducts},{catalogs:photoCatalog,products:[{...photoProducts[0],images:[]}]},{catalogs:photoCatalog,products:[{...photoProducts[0],images:['http://unsafe.example/image.jpg']}]}]){
 const f=fixture([rule],options);await f.post(dm());assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 }
});
test('failed catalog delivery cannot create a sent catalog in the inbox',async()=>{
 const rule=staticRule('dm');rule.actions=[{type:'send_dm',catalog_id:'watches'}];
 const f=fixture([rule],{catalogs:photoCatalog,products:photoProducts,sendFails:true});await f.post(dm());
 assert.ok(!f.writes.some(w=>w.collection==='inbox_messages'&&w.data.direction==='out'));
});

test('customer data capture failure does not block a confirmed Instagram reply',async()=>{
 const f=fixture([ai],{captureFails:true});const response=await f.post(dm('capture-outage','My name is Asha'));
 assert.equal(response.body.sent,1);assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);
 assert.equal(f.rpcCalls.filter(c=>c.name==='autoreply_capture_customer').length,2);
 assert.ok(f.writes.some(w=>w.collection==='webhook_events'&&w.data.reason==='customer_data_save_failed'));
});
test('customer data is captured even when reply quota has been exhausted',async()=>{
 const f=fixture([ai],{aiUsed:1500});const response=await f.post(dm('capture-no-quota','Phone 9876543210'));
 assert.equal(response.body.sent,0);assert.ok(f.rpcCalls.some(c=>c.name==='autoreply_capture_customer'));
});


test('OFF during AI generation blocks dispatch and never writes the old active snapshot',async()=>{
 const options={};options.onAIStart=()=>{options.automationPaused=true;};
 const f=fixture([ai],options);const result=await f.post(dm('pause-during-generation'));
 assert.equal(result.body.sent,0);assert.equal(result.body.results[0].reason,'automation_paused_or_deleted');
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 assert.equal(f.writes.filter(row=>row.collection==='automations').length,0);
});
test('disconnect during AI generation blocks the pending reply',async()=>{
 const options={};options.onAIStart=()=>{options.disconnected=true;};const f=fixture([ai],options);
 const result=await f.post(dm('disconnect-during-generation'));assert.equal(result.body.sent,0);
 assert.equal(result.body.results[0].reason,'instagram_disconnected');
});
test('durable conversation takeover blocks new AI turns and takeover during generation blocks sends',async()=>{
 const f=fixture([ai],{threadPausedAtPrepare:true});const result=await f.post(dm('thread-paused'));
 assert.equal(result.body.sent,0);assert.equal(f.aiInputs.length,0);
 assert.ok(f.writes.some(row=>row.collection==='inbox_messages'&&row.data.direction==='in'));
 const options={};options.onAIStart=()=>{options.threadPaused=true;};const pending=fixture([ai],options);
 const blocked=await pending.post(dm('thread-takeover-during-generation'));assert.equal(blocked.body.sent,0);
 assert.equal(blocked.body.results[0].reason,'conversation_ai_paused');
});
test('completed replies update only the atomic stats RPC',async()=>{
 const f=fixture();await f.post(dm('stats-atomic'));
 assert.ok(f.rpcCalls.some(call=>call.name==='autoreply_increment_automation_stats'&&call.args.p_automation_id===ai.id));
 assert.equal(f.writes.filter(row=>row.collection==='automations').length,0);
});

const campaignRule={...ai,id:'campaign_fixture',name:'Campaign follow-up',actions:[{type:'ai_chatbot',ai_system_instruction:'Discuss the campaign offer'},{type:'send_dm',message_text:'Fallback'}]};
test('campaign reply uses its own prompt and multi-turn history while global automation remains OFF',async()=>{
 const paused={...ai,status:'paused'};const f=fixture([paused],{campaignAutomation:campaignRule});
 const first=await f.post(dm('campaign-reply-1','Tell me more'));assert.equal(first.body.sent,1);
 const second=await f.post(dm('campaign-reply-2','Can I order?'));assert.equal(second.body.sent,1);
 assert.ok(f.aiInputs[0].some(m=>m.content.includes('Discuss the campaign offer')));
 assert.ok(f.aiInputs[1].some(m=>m.role==='assistant'&&m.content.includes('Tell me more')));
 assert.equal(paused.status,'paused');assert.ok(!f.writes.some(w=>w.collection==='automations'));
});
test('campaign follow-up respects human takeover and stops before dispatch if disabled while AI is preparing',async()=>{
 const takeover=fixture([{...ai,status:'paused'}],{campaignAutomation:campaignRule,threadPausedAtPrepare:true});await takeover.post(dm('campaign-takeover'));assert.equal(takeover.apiCalls.filter(c=>c.body.message).length,0);
 const stopped=fixture([{...ai,status:'paused'}],{campaignAutomation:campaignRule,automationPaused:true});await stopped.post(dm('campaign-stopped'));assert.equal(stopped.apiCalls.filter(c=>c.body.message).length,0);
 const off=fixture([{...ai,status:'paused'}]);await off.post(dm('campaign-off'));assert.equal(off.aiInputs.length,0);
});

test('AI tool handoff atomically pauses its own thread and sends no text or catalog',async()=>{
 const options={handoff:true};const f=fixture([ai],options);const r=await f.post(dm('handoff-first','I want a human'));
 assert.equal(r.body.sent,0);assert.equal(r.body.results[0].reason,'human_handoff');
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 const request=f.rpcCalls.find(c=>c.name==='autoreply_request_human_handoff').args;
 assert.equal(request.p_workspace,'workspace');assert.equal(request.p_sender,'customer');assert.equal(request.p_reason,'customer_requested');assert.equal(request.p_expected_version,'');
 assert.ok(!JSON.stringify(request).includes('forged-target'));
 assert.equal(f.writes.filter(w=>w.collection==='workspace_notices').length,1);
 await f.post(dm('handoff-next','Are you there?'));assert.equal(f.aiInputs.length,1);assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 options.handoffPaused=false;options.handoff=false;assert.equal((await f.post(dm('human-resumed','Continue please'))).body.sent,1);
});
test('handoff remains terminal with malformed tool arguments or storage failure',async()=>{
 for(const options of [{handoff:true,malformedHandoff:true},{handoff:true,handoffStoreFails:true}]){
  const f=fixture([ai],options);const result=await f.post(dm());assert.equal(result.body.sent,0);assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
  assert.equal(result.body.results[0].reason,options.handoffStoreFails?'human_handoff_store_failed':'human_handoff');
  assert.equal(f.rpcCalls.filter(c=>c.name==='autoreply_request_human_handoff').length,options.handoffStoreFails?2:1);
 }
});
test('quota exhaustion hands off once while later incoming messages still reach Inbox',async()=>{
 const f=fixture([ai],{aiUsed:1500});await f.post(dm('quota-handoff'));assert.equal(f.aiInputs.length,0);
 assert.equal(f.rpcCalls.filter(c=>c.name==='autoreply_request_human_handoff').length,1);
 await f.post(dm('quota-next'));assert.equal(f.rpcCalls.filter(c=>c.name==='autoreply_request_human_handoff').length,1);
 assert.ok(f.writes.some(w=>w.collection==='inbox_messages'&&w.id==='quota-next'));
});
test('campaign and keyword automation cannot interrupt a handed-over conversation',async()=>{
 const campaign={...ai,id:'campaign_example',name:'Campaign'};
 for(const rules of [[ai],[staticRule('dm')]]){
  const f=fixture(rules,{handoffPaused:true,campaignAutomation:campaign});const r=await f.post(dm());assert.equal(r.body.sent,0);assert.equal(f.aiInputs.length,0);
 }
});
test('paused and refused AI replies record the exact inbound ID and actual stop reason',async()=>{
 for(const [options,reason] of [[{handoffPaused:true},'human_handoff'],[{threadPausedAtPrepare:true},'thread_ai_paused'],[{controlChanged:true},'conversation_control_changed'],[{sendFails:true},'instagram_send_failed']]){
  const f=fixture([ai],options);await f.post(dm('diagnosed-mid'));
  const event=f.writes.find(w=>w.collection==='webhook_events'&&w.id==='diagnosed-mid');
  assert.ok(event);assert.equal(event.data.sender_id,'customer');assert.equal(event.data.reason,reason);
  if(options.sendFails)assert.equal(event.data.send_error,'Missing permission');
  assert.equal(f.writes.filter(w=>w.collection==='inbox_messages'&&w.data.direction==='out').length,0);
 }
});
test('a manual pause and resume during generation invalidates the old AI answer and handoff decision',async()=>{
 const options={onAIStart:()=>{options.controlChanged=true;}};const f=fixture([ai],options);
 assert.equal((await f.post(dm())).body.results[0].reason,'conversation_control_changed');assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);
 const stale={handoff:true,controlChanged:true};const h=fixture([ai],stale);assert.equal((await h.post(dm())).body.results[0].reason,'conversation_control_changed');
 assert.equal(h.writes.filter(w=>w.collection==='workspace_notices').length,0);
});


test('signed image-only DMs reach vision and Inbox and send only selected product photos',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',ai_system_instruction:'Sell watches',catalog_id:'watches'}]};
 const f=fixture([rule],{catalogs:photoCatalog,products:photoProducts,photoSelections:[{product_id:'watch',image_indexes:[1]}],onVisionRequest:body=>{const image=body.messages.flatMap(m=>Array.isArray(m.content)?m.content:[]).find(p=>p.type==='image_url');assert.ok(image?.image_url?.url?.startsWith('data:image/jpeg;base64,'));}});
 const event=dm('photo-only','');event.entry[0].messaging[0].message.attachments=[{type:'image',payload:{url:'https://lookaside.fbsbx.com/customer.jpg'}}];
 const result=await f.direct(event);assert.equal(result.status,200);
 assert.ok(f.writes.some(w=>w.collection==='inbox_messages'&&w.data.image_urls?.[0]==='https://lookaside.fbsbx.com/customer.jpg'));
 const sent=f.apiCalls.filter(c=>c.body.message);assert.equal(sent.length,1);assert.equal(sent[0].body.message.attachment.payload.elements.length,1);assert.equal(sent[0].body.message.attachment.payload.elements[0].image_url,'https://images.example/back.jpg');
});
test('text-plus-image and changes payloads retain attachments; image echoes never trigger AI',()=>{
 const f=fixture();const event=dm('image-and-text','Is this available?');event.entry[0].messaging[0].message.attachments=[{type:'image',payload:{url:'https://lookaside.fbsbx.com/customer.jpg'}}];
 let rows=f.helpers.extractAutomationEvents(event);assert.equal(rows.length,1);assert.equal(rows[0].images.length,1);assert.equal(rows[0].text,'Is this available?');
 const value=event.entry[0].messaging[0];rows=f.helpers.extractAutomationEvents({entry:[{id:'business',changes:[{field:'messages',value}]}]});assert.equal(rows[0].images.length,1);
 value.message.is_echo=true;assert.equal(f.helpers.extractAutomationEvents(event).length,0);
});
test('large AI catalogs can send later pages instead of failing the whole reply',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',ai_system_instruction:'Sell watches',catalog_id:'watches'}]};
 const products=Array.from({length:16},(_,i)=>({...photoProducts[0],id:'watch_'+i,name:'Watch '+i,images:['https://images.example/'+i+'.jpg']}));
 const f=fixture([rule],{catalogs:photoCatalog,products,chooseCatalog:true,catalogPage:2});await f.post(dm('next-page','Show more watches'));
 const sent=f.apiCalls.find(c=>c.body.message);assert.ok(sent?.body.message?.attachment?.payload,JSON.stringify(f.apiCalls.filter(c=>c.body.message).map(c=>c.body.message)));assert.equal(sent.body.message.attachment.payload.elements.length,6);assert.equal(sent.body.message.attachment.payload.elements[0].title,'Watch 10');
});
test('inactive catalog no longer replaces an ordinary AI answer with fallback',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',ai_system_instruction:'Our shop is in Ujjain',catalog_id:'watches'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],active:false}],products:photoProducts,onAIStart:body=>assert.deepEqual(body.tools.map(tool=>tool.function.name).sort(),['handoff_to_human','search_conversation_history'])});await f.post(dm('inactive-catalog','Where is your shop?'));
 const sent=f.apiCalls.find(c=>c.body.message);assert.ok(sent.body.message.text.startsWith('AI:'));assert.notEqual(sent.body.message.text,'Fallback reply');
});
test('text-only catalog product remains in AI knowledge without a photo requirement',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',ai_system_instruction:'Sell watches',catalog_id:'watches'}]};
 const f=fixture([rule],{catalogs:photoCatalog,products:[{...photoProducts[0],images:[]}],onAIStart:body=>assert.ok(body.messages[0].content.includes('₹399'))});await f.post(dm('text-product','What is the price?'));
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);
});

// A disconnected account can still emit a second view of the same DM.
// The entry belongs to that account; the recipient must never re-route it.
test('a foreign business entry cannot create a numeric incoming thread in the sole connected account',async()=>{
 const f=fixture();const event=dm('foreign-view','Our opening message');
 event.entry[0].id='disconnected-business';event.entry[0].messaging[0].recipient.id='business';
 const r=await f.post(event);
 assert.equal(r.body.results[0].reason,'foreign_business_entry');
 assert.equal(f.writes.filter(w=>w.collection==='inbox_messages'||w.collection==='contacts').length,0);
 assert.equal(f.aiInputs.length,0);assert.equal(f.apiCalls.length,0);
 const call=f.rpcCalls.find(c=>c.name==='autoreply_prepare_automation_event');
 assert.deepEqual(Array.from(call.args.p_candidates),['disconnected-business']);
});
test('verified business recipient aliases still accept a real customer inbound DM',async()=>{
 const f=fixture([ai],{ownSenderIds:['business-scoped']});const event=dm('scoped-recipient','How does it work?');
 event.entry[0].messaging[0].recipient.id='business-scoped';
 const r=await f.post(event);assert.equal(r.body.sent,1);assert.equal(f.aiInputs.length,1);
});


test('inbound profile refresh retains a cached photo when a new CDN URL cannot be cached', async () => {
  const cached='data:image/jpeg;base64,/9j/2Q==';
  const f=fixture([], {contacts:[{id:'123456789',data:{ig_user_id:'123456789',ig_username:'customer',avatar_url:cached,interactions:{dms:7}}}]});
  const saved=await f.persist({senderId:'123456789',messageId:'cache-preserved',text:'Hello',timestamp:Date.now(),triggerType:'dm'},{username:'customer',avatar_url:'https://scontent.cdninstagram.com/expired.jpg'});
  assert.equal(saved.contact.avatar_url,cached);
  assert.equal(saved.contact.interactions.dms,8);
  assert.equal(saved.inbox.from_avatar,'https://scontent.cdninstagram.com/expired.jpg');
});


test('a catalog sends one photo collection followed by details with one logical reservation',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_details'}],products:photoProducts,chooseCatalog:true});await f.post(dm('plain-gallery','Show catalog'));
 const sent=f.apiCalls.filter(c=>c.body.message);assert.equal(sent.length,2);assert.equal(sent[0].body.message.attachment,undefined);assert.deepEqual(sent[0].body.message.attachments.map(a=>a.payload.url),photoProducts[0].images);assert.match(sent[1].body.message.text,/Silver watch/);assert.match(sent[1].body.message.text,/₹399/);
 assert.equal(f.rpcCalls.filter(c=>c.name==='autoreply_reserve_context_delivery').length,1);assert.equal(f.partLedger.size,2);
 const inbox=f.writes.filter(w=>w.collection==='inbox_messages'&&w.data.direction==='out');assert.equal(inbox.length,2);assert.deepEqual(Array.from(inbox[0].data.image_urls),photoProducts[0].images);
 const first=f.apiCalls.findIndex(c=>c.body.message);assert.ok(f.apiCalls.findIndex(c=>c.body.sender_action==='typing_off')>first);assert.equal(f.apiCalls.slice(first).some(c=>c.body.sender_action==='typing_on'),false);
});
test('collection send retains the indicator until acceptance, then never restarts it for details',async()=>{
 const gate=deferred(),entered=deferred();const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_details'}],products:photoProducts,chooseCatalog:true,messageGateAt:1,messageGate:gate.promise,onMessage:n=>{if(n===1)entered.resolve();}});
 const request=f.post(dm('slow-gallery','Show catalog'));try{await withinDeadline(entered.promise);assert.equal(f.apiCalls.some(c=>c.body.sender_action==='typing_off'),false);assert.ok(f.apiCalls.some(c=>c.body.sender_action==='typing_on'));assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);}finally{gate.resolve();}await request;
 const sentIndex=f.apiCalls.findIndex(c=>c.body.message);assert.equal(f.apiCalls.slice(sentIndex).some(c=>c.body.sender_action==='typing_on'),false);assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_off').length,1);
});
test('typing stays off while the separate information message is still pending',async()=>{
 const gate=deferred(),entered=deferred();const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_details'}],products:photoProducts,chooseCatalog:true,messageGateAt:2,messageGate:gate.promise,onMessage:n=>{if(n===2)entered.resolve();}});
 const request=f.post(dm('slow-details','Show catalog'));try{await withinDeadline(entered.promise);assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_off').length,1);const first=f.apiCalls.findIndex(c=>c.body.message);assert.equal(f.apiCalls.slice(first).some(c=>c.body.sender_action==='typing_on'),false);}finally{gate.resolve();}await request;
});
test('partial collection failure saves the accepted group and never sends the final summary',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const products=Array.from({length:3},(_,n)=>({...photoProducts[0],id:'watch-'+n,images:Array.from({length:5},(_,i)=>'https://img.example/'+(n*5+i)+'.jpg')}));
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_details'}],products,chooseCatalog:true,failMessageAt:2});await f.post(dm('partial-gallery','Show catalog'));
 const sent=f.apiCalls.filter(c=>c.body.message);assert.equal(sent.length,2);assert.equal(sent[0].body.message.attachments.length,10,JSON.stringify(sent.map(c=>c.body.message)));assert.equal(sent[1].body.message.attachments.length,5);assert.equal(f.apiCalls.some(c=>c.body.message?.text),false);
 const inbox=f.writes.filter(w=>w.collection==='inbox_messages'&&w.data.direction==='out');assert.equal(inbox.length,1);assert.equal(inbox[0].data.image_urls.length,10);assert.equal(f.rpcCalls.some(c=>c.name==='autoreply_finish_delivery_quota'&&c.args.p_sent===false),false);
 assert.ok(f.apiCalls.some(c=>c.body.sender_action==='typing_off'));
});
test('rejected photo collection never falls back to individual photo messages',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_details'}],products:photoProducts,chooseCatalog:true,failMessageAt:1});await f.post(dm('rejected-gallery','Show catalog'));
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);assert.equal(f.apiCalls.some(c=>c.body.message?.attachment?.type==='image'),false);assert.equal(f.writes.filter(w=>w.collection==='inbox_messages'&&w.data.direction==='out').length,0);
 assert.ok(f.rpcCalls.some(c=>c.name==='autoreply_finish_delivery_quota'&&c.args.p_sent===false));
});
test('confirmed collection is skipped on replay while an uncertain collection blocks resending',async()=>{
 const catalog={id:'watches',name:'Watches',delivery_style:'photos_only',products:photoProducts,elements:photoProducts[0].images.map(image_url=>({image_url,title:'Silver watch'}))};
 const f=fixture([]);await f.sendCatalog(catalog);await f.sendCatalog(catalog);assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);
 const unknown=fixture([],{ambiguousMessageAt:1});await assert.rejects(unknown.sendCatalog(catalog),/timeout/);await assert.rejects(unknown.sendCatalog(catalog),/unconfirmed/);assert.equal(unknown.apiCalls.filter(c=>c.body.message).length,1);
});
test('message handoff cancels a scheduled typing refresh without an early typing_off',async()=>{
 const timers=new Map();let next=0;const calls=[];
 const f=fixture([],{setTimeout:(callback,ms)=>{const id=++next;timers.set(id,{callback,ms});return id;},clearTimeout:id=>timers.delete(id)});
 const session=f.helpers.createTypingSession('collection-handoff',async action=>{calls.push(action);return {};},()=>{});await session.first;
 const stale=[...timers.values()][0];session.handoffToMessage();assert.equal(timers.size,0);assert.deepEqual(calls,['typing_on']);
 stale.callback();await session.pulse();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls,['typing_on']);await session.stop();assert.deepEqual(calls,['typing_on','typing_off']);
});
test('fixed catalog automation also sends a collection and one details message',async()=>{
 const rule={...staticRule('dm',{keywords:['catalog']}),actions:[{type:'send_dm',catalog_id:'watches',message_text:'Catalog'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_details'}],products:photoProducts});await f.post(dm('static-collection','catalog'));
 const sent=f.apiCalls.filter(c=>c.body.message);assert.equal(sent.length,2);assert.equal(sent[0].body.message.attachments.length,2);assert.match(sent[1].body.message.text,/₹399/);
});

test('a pending typing request settles before dispatching the photo collection',async()=>{
 const gate=deferred(),started=deferred();const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const f=fixture([rule],{catalogs:[{...photoCatalog[0],delivery_style:'photos_only'}],products:photoProducts,chooseCatalog:true,typingGate:gate.promise,onTypingAttempt:()=>started.resolve()});
 const request=f.post(dm('typing-before-group','Show catalog'));try{await withinDeadline(started.promise);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.apiCalls.filter(c=>c.body.message).length,0);}finally{gate.resolve();}await request;
 const first=f.apiCalls.findIndex(c=>c.body.message);assert.ok(first>=0);assert.equal(f.apiCalls.slice(first).some(c=>c.body.sender_action==='typing_on'),false);
});

test('a new message during generation supersedes the old draft without a second send',async()=>{
 const started=deferred(),release=deferred();const f=fixture([ai],{onAIStart:async body=>{if(body.messages.at(-1).content==='हाँ'){started.resolve();await release.promise;}}});
 const first=f.post(dm('overlap-1','हाँ'));await withinDeadline(started.promise);
 const second=await f.post(dm('overlap-2','मेरा नाम अरुण शर्मा है'));
 release.resolve();const old=await first;
 assert.equal(second.body.sent,1);assert.equal(old.body.sent,0);
 assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);
 assert.equal(f.apiCalls.filter(c=>c.body.sender_action==='typing_off').length,1);
 assert.equal(old.body.results[0].reason,'superseded_customer_turn');
});
test('repeated yes messages in one burst have a single outgoing reply',async()=>{
 const f=fixture();const event=dm('yes-1','हाँ');event.entry[0].messaging.push(dm('yes-2','हाँ').entry[0].messaging[0]);
 const result=await f.post(event);assert.equal(result.body.sent,1);assert.equal(f.apiCalls.filter(c=>c.body.message).length,1);
});

test('Style Number uses current scoped catalog metadata and sends one photo without a vision call',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const f=fixture([rule],{chooseCatalog:true,catalogs:photoCatalog,products:photoProducts.map(p=>({...p,style_number:'07',cod:'Available',delivery_time:'5–7 days'}))});
 await f.post(dm('style-direct','Style 07 दिखाओ'));
 const messages=f.apiCalls.filter(c=>c.body.message);assert.equal(messages.length,1);assert.equal(messages[0].body.message.attachment.payload.elements.length,1);assert.equal(f.aiInputs.length,0);
});
test('confirmed recent catalog images are scoped to this customer and explicit resends still work',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 const initialInbox=[{id:'prior-image',user_id:'workspace',collection:'inbox_messages',data:{from_ig_id:'customer',direction:'out',catalog_id:'watches',image_urls:[photoProducts[0].images[0]],message_text:'[Product photos]',timestamp:new Date().toISOString()}}];
 const f=fixture([rule],{chooseCatalog:true,catalogs:photoCatalog,products:photoProducts.map(p=>({...p,style_number:'07'})),initialInbox});
 await f.post(dm('style-already-sent','Style 07 दिखाओ'));
 let messages=f.apiCalls.filter(c=>c.body.message);assert.equal(messages.length,1);assert.ok(messages[0].body.message.text);assert.equal(messages[0].body.message.attachment,undefined);
 await f.post(dm('style-resend','Style 07 फिर से भेजो'));
 messages=f.apiCalls.filter(c=>c.body.message);assert.equal(messages.length,2);assert.equal(messages[1].body.message.attachment.payload.elements.length,1);
 const foreign=fixture([rule],{chooseCatalog:true,catalogs:photoCatalog,products:photoProducts.map(p=>({...p,style_number:'07'})),initialInbox:initialInbox.map(row=>({...row,data:{...row.data,from_ig_id:'other-customer'}}))});
 await foreign.post(dm('style-other-customer','Style 07 दिखाओ'));assert.ok(foreign.apiCalls.find(c=>c.body.message)?.body.message.attachment);
});
test('rapid separate image messages are coalesced and every pending image reaches one comparison',async()=>{
 const rule={...ai,actions:[{type:'ai_chatbot',catalog_id:'watches',ai_system_instruction:'Sell watches'}]};
 let seenCalls=[];const f=fixture([rule],{catalogs:photoCatalog,products:photoProducts,onVisionRequest:body=>{seenCalls.push(body.messages[1].content.filter(c=>c.image_url).map(c=>c.image_url.url));}});
 const event=dm('first-photo','');event.entry[0].messaging[0].message.attachments=[{type:'image',payload:{url:'https://lookaside.fbsbx.com/customer-a.jpg'}}];
 const second=structuredClone(event.entry[0].messaging[0]);second.message.mid='second-photo';second.message.attachments=[{type:'image',payload:{url:'https://lookaside.fbsbx.com/customer-b.jpg'}}];event.entry[0].messaging.push(second);
 const parsed=f.helpers.extractAutomationEvents(event);assert.equal(parsed.length,2);assert.ok(parsed.every(item=>item.batchImages?.length===2),'Webhook parser lost batched images: '+JSON.stringify(parsed.map(item=>({id:item.messageId,images:item.images,batch:item.batchImages}))));
 await f.post(event);const comparisons=seenCalls.map(urls=>urls.filter(url=>url.startsWith('data:image/jpeg;base64,')));assert.ok(comparisons.some(urls=>urls.length===2),'Customer images were not compared together: '+JSON.stringify(comparisons));
 // The fixture supplies only one match, so the incomplete multi-image result safely asks for clarification once.
 const messages=f.apiCalls.filter(c=>c.body.message);assert.equal(messages.length,1);assert.ok(messages[0].body.message.text);assert.equal(messages[0].body.message.attachment,undefined);
});

test('signed Instagram DM Reel share keeps verified context and follows the configured AI opening flow',async()=>{
 const rule={...ai,actions:ai.actions.map(a=>a.type==='ai_chatbot'?{...a,catalog_id:'products'}:a)};
 const products=[{id:'frame',catalog_id:'products',name:'Heart Frame',price:'₹299',description:'Personalized frame',active:true,images:['https://images.example/heart.jpg'],reel_refs:['https://www.instagram.com/reel/FrameAbC/'],customer_photo_min:15,customer_photo_max:20},
 {id:'pendant',catalog_id:'products',name:'Love Pair Necklace',price:'₹360',description:'White',active:true,images:['https://images.example/necklace.jpg'],reel_refs:['https://www.instagram.com/reel/PendantX/']}];
 const f=fixture([rule],{catalogs:[{id:'products',name:'Store',active:true}],products});
 const ev=dm('reel-share','',{attachments:[{type:'share',payload:{url:'https://www.instagram.com/reel/FrameAbC/?igsh=abc'}}]});
 const response=await f.direct(ev);
 assert.equal(response.body.sent,1);
 assert.ok(f.aiInputs.length>=1);
 const inbound=f.writes.find(w=>w.collection==='inbox_messages'&&w.id==='reel-share');
 assert.deepEqual(Array.from(inbound.data.shared_media_refs),['https://www.instagram.com/reel/FrameAbC/?igsh=abc']);
 assert.ok(f.aiInputs.some(messages=>messages.some(m=>String(m.content).includes('Heart Frame'))),'Verified product context was not passed to AI');
 const sent=f.apiCalls.find(c=>c.body.message);
 assert.ok(sent?.body.message.text);
 assert.equal(sent.body.message.attachment,undefined,'Sharing a Reel alone must not auto-send product photos');
});
test('text Instagram Post links keep the link context but do not auto-send a product photo',async()=>{
 const rule={...ai,actions:ai.actions.map(a=>a.type==='ai_chatbot'?{...a,catalog_id:'products'}:a)};
 const f=fixture([rule],{catalogs:[{id:'products',name:'Store',active:true}],products:[
  {id:'frame',catalog_id:'products',name:'Photo Frame',price:'₹250',active:true,images:['https://images.example/f.jpg'],reel_refs:['https://www.instagram.com/p/PhotoPost1/']}
 ]});
 const r=await f.direct(dm('post-link','https://www.instagram.com/p/PhotoPost1/'));
 assert.equal(r.body.sent,1);
 assert.equal(f.aiInputs.length,1);
 const sent=f.apiCalls.find(c=>c.body.message);
 assert.ok(sent?.body.message.text);
 assert.equal(sent.body.message.attachment,undefined);
});
test('unmapped shared Reel continues the greeting flow without borrowing an old Ad ID or sending unrelated photos',async()=>{
 const rule={...ai,actions:ai.actions.map(a=>a.type==='ai_chatbot'?{...a,catalog_id:'products'}:a)};
 const f=fixture([rule],{catalogs:[{id:'products',name:'Store',active:true}],products:[
 {id:'necklace',catalog_id:'products',name:'Necklace',price:'₹360',active:true,images:['https://images.example/n.jpg'],ad_refs:['12022222'],reel_refs:['https://www.instagram.com/reel/Known/']}
 ]});
 const r=await f.direct(dm('unmapped-share','',{attachments:[{type:'share',payload:{url:'https://www.instagram.com/reel/OtherUnknown/'}}],referral:{ad_id:'12022222'}}));
 assert.equal(r.body.sent,1);
 assert.ok(f.aiInputs.length>=1);
 assert.equal(f.apiCalls.some(c=>c.body.message?.attachment),false);
 const allMessages=f.aiInputs.flat();
 const prompt=allMessages.map(m=>String(m.content||'')).join('\\n');
 const customerTurn=allMessages.filter(m=>m.role==='user').at(-1)?.content||'';
 assert.ok(String(customerTurn).startsWith('Hi'+String.fromCharCode(10)));
 assert.match(prompt,/https:\/\/www.instagram.com\/reel\/OtherUnknown\//);
});


test('an Instagram button postback becomes a customer DM turn with the selected option and payload',()=>{
  const {helpers}=fixture();const {extractAutomationEvents}=helpers;
  const items=extractAutomationEvents({entry:[{id:'business',messaging:[{sender:{id:'123456789'},recipient:{id:'business'},timestamp:1765300000000,postback:{title:'Pricing',payload:'show_pricing'}}]}]});
  assert.equal(items.length,1);assert.equal(items[0].triggerType,'dm');assert.match(items[0].text,/Pricing/);assert.match(items[0].text,/show_pricing/);
});
test('tapping an Instagram button produces a follow-up AI reply for the selected option',async()=>{
 const f=fixture([ai]);
 const event=dm('button-postback','');
 event.entry[0].messaging[0].postback={title:'Pricing',payload:'show_pricing'};
 const result=await f.direct(event);
 assert.equal(result.body.sent,1);
 assert.ok(f.aiInputs.length>=1);
 assert.ok(f.aiInputs.some(messages=>messages.some(m=>String(m.content).includes('Pricing (show_pricing)'))));
 assert.ok(f.apiCalls.some(c=>c.body.message?.text));
});
