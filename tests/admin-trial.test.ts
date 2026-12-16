import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adminOperationMethods, runAdminOperation } from '../src/server/adminOperations';

const admin={id:'12345678-1234-4234-8234-123456789012',email:'admin@example.test'};
const workspace='22345678-1234-4234-8234-123456789012';
const originalFetch=globalThis.fetch;
const originalKey=process.env.SUPABASE_SERVICE_ROLE_KEY;

test.beforeEach(()=>{process.env.SUPABASE_SERVICE_ROLE_KEY='private-test-key';});
test.afterEach(()=>{
  globalThis.fetch=originalFetch;
  if(originalKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY=originalKey;
});

function request(mode:string,messageLimit?:number,aiLimit?:number){
  return {query:{action:'admin-trial'},body:{workspaceId:workspace,mode,messageLimit,aiLimit}};
}
function fixture(options:{
  before:any;after:any;rpcError?:string;
}){
  const calls:{url:string;payload:any}[]=[];
  let entitlementRead=0;
  globalThis.fetch=async(url:any,init:any)=>{
    const u=String(url),payload=init?.body?JSON.parse(init.body):undefined;
    calls.push({url:u,payload});
    if(u.includes('autoreply_instagram_memberships?'))
      return Response.json([{workspace_id:workspace,owner_user_id:workspace,profile:{}}]);
    if(u.includes('rpc/autoreply_plan_entitlement'))
      return Response.json(++entitlementRead===1?options.before:options.after);
    if(u.includes('rpc/autoreply_admin_set_trial')){
      if(options.rpcError)return Response.json({message:options.rpcError},{status:400});
      return Response.json({ok:true});
    }
    if(u.includes('autoreply_admin_audit_logs'))return Response.json([]);
    throw Error('Unexpected downstream request: '+u);
  };
  return calls;
}

test('admin can grant a seven-day trial with separate message and AI limits',async()=>{
  assert.equal(adminOperationMethods['admin-trial'],'POST');
  const calls=fixture({
    before:{plan:'free',trialActive:false},
    after:{plan:'trial',planName:'7-day trial',trialActive:true,trialMessageLimit:5000,trialAiLimit:1000}
  });
  const result=await runAdminOperation(request('grant',5000,1000),admin);
  assert.equal(result.ok,true);
  assert.equal(result.entitlement.plan,'trial');
  assert.equal(result.entitlement.trialActive,true);
  const mutation=calls.find(c=>c.url.includes('rpc/autoreply_admin_set_trial'));
  assert.equal(mutation?.payload.p_workspace,workspace);
  assert.equal(mutation?.payload.p_actor,admin.id);
  assert.equal(mutation?.payload.p_mode,'grant');
  assert.equal(mutation?.payload.p_message_limit,5000);
  assert.equal(mutation?.payload.p_ai_limit,1000);
  assert.ok(calls.some(c=>c.url.includes('autoreply_admin_audit_logs')));
  assert.ok(!calls.some(c=>/billing_orders|billing_subscriptions|cashfree/i.test(c.url)));
});

test('admin can end a trial and the customer returns to the normal plan',async()=>{
  const calls=fixture({
    before:{plan:'trial',trialActive:true,trialMessageLimit:5000,trialAiLimit:1000},
    after:{plan:'free',trialActive:false,trialStatus:'revoked'}
  });
  const result=await runAdminOperation(request('revoke'),admin);
  assert.equal(result.ok,true);
  assert.equal(result.entitlement.plan,'free');
  const mutation=calls.find(c=>c.url.includes('rpc/autoreply_admin_set_trial'));
  assert.equal(mutation?.payload.p_mode,'revoke');
  assert.equal(mutation?.payload.p_message_limit,null);
  assert.equal(mutation?.payload.p_ai_limit,null);
  assert.ok(calls.some(c=>c.url.includes('autoreply_admin_audit_logs')));
});

test('invalid trial limits never reach the database mutation',async()=>{
  for(const [messages,ai] of [[-1,100],[100,1.5],[2147483648,100],[100,-1],[100,2147483648]] as const){
    const calls=fixture({before:{plan:'free'},after:{plan:'free'}});
    await assert.rejects(runAdminOperation(request('grant',messages,ai),admin),/valid standard-message and AI-reply limits/);
    assert.equal(calls.filter(c=>c.url.includes('rpc/autoreply_admin_set_trial')).length,0);
  }
});

test('an active paid plan conflict is surfaced and never written to audit as a grant',async()=>{
  const calls=fixture({
    before:{plan:'pro',trialActive:false},
    after:{plan:'pro',trialActive:false},
    rpcError:'Customer already has an active paid plan'
  });
  await assert.rejects(runAdminOperation(request('grant',5000,1000),admin),/active paid plan/);
  assert.equal(calls.filter(c=>c.url.includes('autoreply_admin_audit_logs')).length,0);
});

test('admin workspace exposes the seven-day trial and separate limit controls',async()=>{
  const component=await readFile(new URL('../src/components/Admin/AdminTrialControl.tsx',import.meta.url),'utf8');
  assert.match(component,/Start 7-day trial/);
  assert.match(component,/Standard messages \/ chats for 7 days/);
  assert.match(component,/AI replies for 7 days/);
  assert.match(component,/End trial/);
});
test('trial is a protected seven-day entitlement with service-role-only storage',async()=>{
  const migration=await readFile(new URL('../supabase/migrations/20261216074103_add_admin_managed_seven_day_trials.sql',import.meta.url),'utf8');
  const ownerGuard=await readFile(new URL('../supabase/migrations/20261216074130_fix_admin_trial_owner_guard_schema.sql',import.meta.url),'utf8');
  assert.match(migration,/CREATE TABLE public\.autoreply_trial_entitlements/i);
  assert.match(migration,/ENABLE ROW LEVEL SECURITY/i);
  assert.match(migration,/FROM PUBLIC, anon, authenticated/i);
  assert.match(migration,/GRANT ALL PRIVILEGES ON TABLE public\.autoreply_trial_entitlements TO service_role/i);
  assert.match(migration,/now\(\) \+ interval '7 days'/i);
  assert.match(migration,/plan_id IN \('starter','pro','business'\)/i);
  assert.match(migration,/trialActive',true/i);
  assert.match(ownerGuard,/autoreply_private\.owner_is_administrator/i);
  assert.doesNotMatch(ownerGuard,/public\.autoreply_private/i);
});
