import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {requestAutomationMutation} from '../src/lib/automationMutations';
import handler, {validatePromptAnalysisMetadata} from '../api/automations';
import {createHash} from 'node:crypto';
const originalFetch=globalThis.fetch;
test.afterEach(()=>{globalThis.fetch=originalFetch;});
const rule={id:'auto_fixture_one',name:'Fixture',trigger_type:'dm',trigger_config:{},actions:[{type:'send_dm',message_text:'Hello'}],status:'paused'} as any;
const scope=()=>({workspaceId:'workspace-a',ownerId:'owner-a',currentOwnerId:()=> 'owner-a',getToken:async()=> 'verified-session'});
test('saving stays pending until the server confirms the record',async()=>{
 let release!:(v:Response)=>void;let settled=false;
 globalThis.fetch=()=>new Promise<Response>(resolve=>{release=resolve;});
 const saving=requestAutomationMutation({method:'POST',automation:rule},scope()).then(value=>{settled=true;return value;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);
 release(Response.json({ok:true,automation:{...rule,name:'Confirmed name'}}));assert.equal((await saving).automation.name,'Confirmed name');
});
test('failed validation is surfaced without retrying or pretending the draft was saved',async()=>{
 let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({ok:false,error:'Plan limit reached'},{status:403});};
 await assert.rejects(requestAutomationMutation({method:'POST',automation:rule},scope()),/Plan limit reached/);assert.equal(calls,1);
});
test('a network retry remains pinned to the original workspace and rule ID',async()=>{
 const writes:any[]=[];globalThis.fetch=async(url:any,init:any)=>{writes.push({url,headers:init.headers,body:JSON.parse(init.body)});if(writes.length===1)throw new TypeError('Network lost');return Response.json({ok:true,automation:rule});};
 await requestAutomationMutation({method:'POST',automation:rule},scope());assert.equal(writes.length,2);
 for(const row of writes){assert.equal(row.headers['X-Autoreply-Workspace'],'workspace-a');assert.equal(row.body.automation.id,rule.id);}
});
test('switching logins while obtaining a token stops the write before dispatch',async()=>{
 let owner='owner-a',calls=0;globalThis.fetch=async()=>{calls++;return Response.json({ok:true,automation:rule});};
 await assert.rejects(requestAutomationMutation({method:'POST',automation:rule},{...scope(),currentOwnerId:()=>owner,getToken:async()=>{owner='owner-b';return 'other-session';}}),/login changed/);assert.equal(calls,0);
});
test('a login change between network retries cannot save under the replacement login',async()=>{
 let owner='owner-a',calls=0;globalThis.fetch=async()=>{calls++;owner='owner-b';throw new TypeError('Network lost');};
 await assert.rejects(requestAutomationMutation({method:'POST',automation:rule},{...scope(),currentOwnerId:()=>owner}),/login changed/);assert.equal(calls,1);
});
test('a successful HTTP response without a saved record is not a successful save',async()=>{
 globalThis.fetch=async()=>Response.json({ok:true});await assert.rejects(requestAutomationMutation({method:'POST',automation:rule},scope()),/did not confirm/);
});
test('a failed delete remains a failed operation and uses the exact account and ID',async()=>{
 const writes:any[]=[];globalThis.fetch=async(url:any,init:any)=>{writes.push({url,headers:init.headers});return Response.json({ok:false,error:'Delete unavailable'},{status:503});};
 await assert.rejects(requestAutomationMutation({method:'DELETE',id:rule.id},scope()),/Delete unavailable/);assert.ok(writes.every(row=>row.url.includes(rule.id)&&row.headers['X-Autoreply-Workspace']==='workspace-a'));
});
test('the API relays a server save rejection, including the plan error code',async()=>{
 const owner='00000000-0000-4000-8000-000000000098';let saves=0;
 globalThis.fetch=async(url:any,init:any)=>{if(String(url).includes('/auth/v1/user'))return Response.json({id:owner});saves++;const payload=JSON.parse(init.body);assert.equal(payload.workspaceId,owner);assert.equal(payload.action,'save_automation');return Response.json({ok:false,code:'AUTOMATION_LIMIT_REACHED',error:'Plan limit reached'},{status:403});};
 const res={statusCode:0,body:null as any,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
 await handler({method:'POST',headers:{authorization:'Bearer valid'},body:{automation:rule}},res);assert.equal(res.statusCode,403);assert.equal(res.body.code,'AUTOMATION_LIMIT_REACHED');assert.equal(saves,1);
});

test('API rejects an AI menu with four buttons before saving',async()=>{
 const owner='00000000-0000-4000-8000-000000000098';let storeWrites=0;
 globalThis.fetch=async(url:any)=>{if(String(url).includes('/auth/v1/user'))return Response.json({id:owner});storeWrites++;return Response.json({ok:true});};
 const invalid={...rule,actions:[{type:'ai_chatbot',ai_system_instruction:'Owner rules',ai_button_groups:[{id:'main',when:'Customer asks',question:'Choose',buttons:[1,2,3,4].map(n=>({title:'Option '+n,payload:'option_'+n}))}]}]};
 const res={statusCode:0,body:null as any,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
 await handler({method:'POST',headers:{authorization:'Bearer valid'},body:{automation:invalid}},res);
 assert.equal(res.statusCode,400);assert.match(res.body.error,/one to three buttons/);assert.equal(storeWrites,0);
});
test('activation validates the stored button configuration before publishing',async()=>{
 const owner='00000000-0000-4000-8000-000000000098';let statusWrites=0;
 const invalid={...rule,actions:[{type:'ai_chatbot',ai_system_instruction:'Owner rules',ai_button_groups:[{id:'main',when:'Customer asks',question:'Choose',buttons:[{title:'First',payload:'first'},{title:'Second',payload:'first'}]}]}]};
 globalThis.fetch=async(url:any,init:any)=>{if(String(url).includes('/auth/v1/user'))return Response.json({id:owner});const body=JSON.parse(init.body);if(body.action==='list_automations')return Response.json({ok:true,automations:[invalid]});if(body.action==='set_automation_status')statusWrites++;return Response.json({ok:true});};
 const res={statusCode:0,body:null as any,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
 await handler({method:'PATCH',headers:{authorization:'Bearer valid'},body:{automationId:rule.id,status:'active'}},res);
 assert.equal(res.statusCode,400);assert.match(res.body.error,/unique payload/);assert.equal(statusWrites,0);
});


test('prompt analysis provenance is persisted only for the exact saved owner prompt',()=>{
 const prompt='Owner source prompt remains unchanged.';
 const hash=createHash('sha256').update(prompt,'utf8').digest('hex');
 const automation={...rule,actions:[{type:'ai_chatbot',ai_system_instruction:prompt,ai_prompt_analysis:{analysis_status:'success',analysis_version:1,source_prompt_hash:hash,detected_language:'English',analyzed_at:'stale'}}]};
 validatePromptAnalysisMetadata(automation);
 assert.equal(automation.actions[0].ai_system_instruction,prompt);
 assert.equal(automation.actions[0].ai_prompt_analysis.source_prompt_hash,hash);
 assert.equal(automation.actions[0].ai_prompt_analysis.analysis_version,1);
 assert.notEqual(automation.actions[0].ai_prompt_analysis.analyzed_at,'stale');
});

test('stale or unsupported prompt analysis metadata is discarded',()=>{
 const automation={...rule,actions:[{type:'ai_chatbot',ai_system_instruction:'Changed owner prompt',ai_prompt_analysis:{analysis_status:'success',analysis_version:1,source_prompt_hash:'old-hash',detected_language:'English'}}]};
 validatePromptAnalysisMetadata(automation);
 assert.equal('ai_prompt_analysis' in automation.actions[0],false);
});


test('API accepts valid HTTPS web URL buttons and rejects unsafe URLs before saving',async()=>{
 const owner='00000000-0000-4000-8000-000000000098';
 const call=async(button:any)=>{
  let storeWrites=0;
  globalThis.fetch=async(url:any)=>{
   if(String(url).includes('/auth/v1/user'))return Response.json({id:owner});
   storeWrites++;return Response.json({ok:true,automation:rule});
  };
  const automation={...rule,actions:[{type:'ai_chatbot',ai_system_instruction:'Owner rules',ai_button_groups:[{
   id:'main',when:'Customer asks for website',question:'Open our website?',buttons:[button]
  }]}]};
  const res={statusCode:0,body:null as any,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
  await handler({method:'POST',headers:{authorization:'Bearer valid'},body:{automation}},res);
  return {res,storeWrites};
 };
 const valid=await call({type:'web_url',title:'Visit Site',url:'https://example.com'});
 assert.equal(valid.res.statusCode,200);assert.equal(valid.storeWrites,1);
 const invalid=await call({type:'web_url',title:'Visit Site',url:'https://user:pass@example.com'});
 assert.equal(invalid.res.statusCode,400);assert.match(invalid.res.body.error,/valid HTTPS URL/);assert.equal(invalid.storeWrites,0);
});


test('API validates quick replies as a separate three-choice group',async()=>{
 const owner='00000000-0000-4000-8000-000000000098';let storeWrites=0;
 const automation={...rule,actions:[{type:'ai_chatbot',ai_system_instruction:'Owner rules',ai_button_groups:[{
  id:'quick_menu',when:'Customer asks to choose',question:'Choose one',quick_replies:[
   {title:'Demo',payload:'demo'},{title:'Pricing',payload:'pricing'}
  ]
 }]}]};
 globalThis.fetch=async(url:any)=>{if(String(url).includes('/auth/v1/user'))return Response.json({id:owner});storeWrites++;return Response.json({ok:true,automation});};
 const res={statusCode:0,body:null as any,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
 await handler({method:'POST',headers:{authorization:'Bearer valid'},body:{automation}},res);
 assert.equal(res.statusCode,200);assert.equal(storeWrites,1);
});


test('versioned automation migration is additive, workspace-scoped and rollback always restores a paused draft',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261226100000_versioned_automation_configuration.sql',import.meta.url),'utf8');
 assert.match(migration,/create table if not exists public\.autoreply_automation_versions/);
 assert.match(migration,/primary key \(workspace_id, automation_id, version\)/);
 assert.match(migration,/where d\.collection='automations'/);
 assert.match(migration,/on conflict\(workspace_id,automation_id,version\) do nothing/);
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/autoreply_rollback_automation/);
 assert.match(migration,/autoreply_delete_automation/);assert.match(migration,/notify pgrst,'reload schema'/);
 assert.match(migration,/jsonb_build_object\('status','paused'/);
 assert.match(migration,/version_channel:=case when saved->>'status'='active' then 'live' else 'draft' end/);
 assert.match(migration,/live_version/);assert.match(migration,/draft_version/);
 assert.match(migration,/version <= greatest\(0,next_version-50\)/);
});

test('automation store scopes version reads and independently reads back saved and rolled-back rows',()=>{
 const store=readFileSync(new URL('../supabase/functions/instagram-account-store/index.ts',import.meta.url),'utf8');
 assert.match(store,/eq\("workspace_id",workspaceId\)\.eq\("automation_id",id\)/);
 assert.match(store,/AUTOMATION_READBACK_FAILED/);
 assert.match(store,/if\(data\?\.savedAsDraft===true\)/);assert.match(store,/verified\?\.data\?\.status==="active"/);
 assert.match(store,/automationConfigMatches\(draftRow\.snapshot/);assert.match(store,/stableJson\(saved\.actions/);
 assert.match(store,/autoreply_rollback_automation/);
 assert.match(store,/verified\.data\.status!=="paused"/);
 assert.match(store,/automationConfigMatches\(verified\.data,data\.automation/);
});

test('rollback API validates the selected historical button configuration before mutation',()=>{
 const source=readFileSync(new URL('../api/automations.ts',import.meta.url),'utf8');
 assert.match(source,/action:'list_automation_versions',workspaceId,automationId,includeSnapshot:true/);
 assert.ok(source.indexOf('validateAiButtonGroups(selectedVersion.snapshot)')<source.indexOf("action:'rollback_automation'"));
 assert.match(source,/restoredFromVersion/);
});


test('automation builder exposes a confirmed paused-draft restore action and refreshes workspace state',()=>{
 const builder=readFileSync(new URL('../src/components/Automations/AutomationBuilder.tsx',import.meta.url),'utf8');
 const context=readFileSync(new URL('../src/context/AppContext.tsx',import.meta.url),'utf8');
 assert.match(builder,/Automation version history/);
 assert.match(builder,/Restore as draft/);
 assert.match(builder,/Restore this version as a paused draft/);
 assert.match(context,/restoreAutomationVersion/);
 assert.match(context,/setAutomations\(previous=>reconcileAutomationRecords/);
});


test('saving a draft for an active automation records a draft snapshot without pausing or replacing the live row',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261226100000_versioned_automation_configuration.sql',import.meta.url),'utf8');
 const branch=migration.slice(migration.indexOf('if save_as_separate_draft then'),migration.indexOf("if version_channel='live' then"));
 assert.match(migration,/save_as_separate_draft:=coalesce\(current_data->>'status'='active',false\) and p_automation->>'status'='paused'/);
 assert.match(branch,/values\(p_user_id,rule_id,next_version,'draft',saved\)/);
 assert.match(branch,/update public\.autoreply_documents set data=current_data/);
 assert.match(branch,/draft_version',next_version/);
 assert.doesNotMatch(branch,/set data=excluded\.data/);
 assert.match(branch,/configChannel','live'/);
 assert.match(branch,/pausedAutomationIds','\[\]'::jsonb/);
});
