import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2";
import {DM_AI_MODEL,chatModelParams,businessPrompt} from "../instagram-live-webhook/openaiConfig.ts";

const json=(status:number,body:any)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function client(){let key=String(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'');try{key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||key;}catch{}return createClient(Deno.env.get('SUPABASE_URL')||'',key,{auth:{persistSession:false,autoRefreshToken:false}});}
async function rpc(admin:any,name:string,args:any={}){const {data,error}=await admin.rpc(name,args);if(error)throw new Error(name+' unavailable');return data;}

export async function processDmFollowupBatch(admin:any,transport:typeof fetch=fetch,apiKey=String(Deno.env.get('OPENAI_API_KEY')||'')){
 const jobs=await rpc(admin,'autoreply_claim_dm_followups',{p_limit:5});let sent=0,cancelled=0,failed=0,unknown=0;
 for(const job of jobs||[]){
  const finish=(status:string,messageId:string|null,text:string,reason:string)=>rpc(admin,'autoreply_finish_dm_followup',{p_id:job.id,p_lease:job.lease_id,p_status:status,p_message_id:messageId,p_text:text,p_reason:reason});
  const deliveryKey='dm-followup:'+job.id;let reserved=false,dispatched=false;
  try{
   if(!await rpc(admin,'autoreply_dm_followup_still_due',{p_id:job.id,p_lease:job.lease_id})){
    await finish('cancelled',null,'','Customer replied, automation paused, or messaging window closed.');cancelled++;continue;
   }
   const {data:token,error:tokenError}=await admin.from('autoreply_instagram_tokens').select('account').eq('user_id',job.workspace_id).maybeSingle();
   const account=token?.account||{};const accessToken=String(account.access_token||'');const businessId=String(account.ig_user_id||'');
   if(tokenError||!accessToken||!businessId){await finish('failed',null,'','Instagram account is disconnected.');failed++;continue;}
   const eligibility=await rpc(admin,'autoreply_campaign_eligibility',{p_workspace:job.workspace_id,p_identifiers:[job.sender_id]});
   if(eligibility?.[0]?.eligible!==true){await finish('cancelled',null,'','Instagram messaging window is no longer open.');cancelled++;continue;}
   const quota=await rpc(admin,'autoreply_reserve_automation_delivery',{p_workspace_id:job.workspace_id,p_delivery_key:deliveryKey,p_is_ai:true,p_automation_id:job.automation_id,p_sender_id:job.sender_id});
   if(!quota?.allowed){await finish('failed',null,'',String(quota?.reason||'AI follow-up allowance unavailable'));failed++;continue;}
   reserved=true;
   if(!apiKey)throw new Error('OpenAI service is unavailable');
   const {data:rows,error:historyError}=await admin.from('autoreply_documents').select('data').eq('user_id',job.workspace_id)
    .eq('collection','inbox_messages').eq('data->>from_ig_id',job.sender_id).order('message_time',{ascending:false}).limit(24);
   if(historyError)throw new Error('Conversation history unavailable');
   const transcript=(rows||[]).slice().reverse().map((row:any)=>({role:row.data?.direction==='in'?'user':'assistant',content:String(row.data?.message_text||'').slice(0,1200)}))
    .filter((m:any)=>m.content).slice(-16);
   const instruction=businessPrompt(job.ai_system_instruction,'You are a helpful Instagram business assistant.');
   const messages=[
    {role:'system',content:instruction+'\n\nYou are sending exactly one delayed follow-up because the customer has not replied to the latest business message. Write one brief, natural, polite message in the same language as the conversation. Refer to the actual context; do not repeat the previous reply, invent discounts or facts, pressure the customer, ask for information already provided, or imply an order is confirmed. If the conversation appears resolved or the customer declined, respond with an empty string.'},
    ...transcript,
    {role:'user',content:'Write the single follow-up message now. Return only the message text, or an empty string if no follow-up is appropriate.'}
   ];
   const ai=await transport('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({...chatModelParams(220,DM_AI_MODEL,'none'),messages}),signal:AbortSignal.timeout(18000)});
   const aiBody:any=await ai.json().catch(()=>null);
   if(!ai.ok)throw new Error('AI follow-up generation failed');
   const text=String(aiBody?.choices?.[0]?.message?.content||'').trim().slice(0,1000);
   if(!text){await finish('cancelled',null,'','AI determined no follow-up was appropriate.');await rpc(admin,'autoreply_finish_delivery_quota',{p_workspace_id:job.workspace_id,p_delivery_key:deliveryKey,p_sent:false});cancelled++;continue;}
   if(!await rpc(admin,'autoreply_dm_followup_still_due',{p_id:job.id,p_lease:job.lease_id})){
    await finish('cancelled',null,'','Customer replied before dispatch.');await rpc(admin,'autoreply_finish_delivery_quota',{p_workspace_id:job.workspace_id,p_delivery_key:deliveryKey,p_sent:false});cancelled++;continue;
   }
   dispatched=true;
   const result=await transport(`https://graph.instagram.com/v25.0/${encodeURIComponent(businessId)}/messages`,{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:JSON.stringify({recipient:{id:job.sender_id},message:{text}}),signal:AbortSignal.timeout(12000)});
   const body:any=await result.json().catch(()=>null);
   if(result.ok&&body?.message_id){
    await finish('sent',String(body.message_id),text,'');
    await rpc(admin,'autoreply_mark_outbound_message',{p_user_id:job.workspace_id,p_message_id:String(body.message_id)});
    await rpc(admin,'autoreply_finish_delivery_quota',{p_workspace_id:job.workspace_id,p_delivery_key:deliveryKey,p_sent:true});
    await rpc(admin,'autoreply_dispatch_memory_worker');sent++;
   }else if(result.status>=400&&result.status<500){
    await finish('failed',null,'',String(body?.error?.message||'Instagram rejected the follow-up'));
    await rpc(admin,'autoreply_finish_delivery_quota',{p_workspace_id:job.workspace_id,p_delivery_key:deliveryKey,p_sent:false});failed++;
   }else{
    await finish('unknown',null,'','Instagram did not confirm delivery; the message will not be retried.');unknown++;
   }
  }catch(error:any){
   try{await finish(dispatched?'unknown':'failed',null,'',dispatched?'Delivery confirmation interrupted; the message will not be retried.':String(error?.message||'Follow-up worker failed'));}catch{}
   if(reserved&&!dispatched)try{await rpc(admin,'autoreply_finish_delivery_quota',{p_workspace_id:job.workspace_id,p_delivery_key:deliveryKey,p_sent:false});}catch{}
   if(dispatched)unknown++;else failed++;
  }
 }
 return {claimed:(jobs||[]).length,sent,cancelled,failed,unknown};
}

Deno.serve(async(req:Request)=>{
 if(req.method==='GET')return json(200,{ok:true,worker:'instagram-dm-followup-worker'});
 if(req.method!=='POST')return json(405,{ok:false});
 try{const admin=client(),secret=req.headers.get('x-campaign-cron')||'';
  if(!secret||!await rpc(admin,'autoreply_campaign_worker_authorized',{p_secret:secret}))return json(401,{ok:false,error:'Worker authorization required'});
  return json(200,{ok:true,...await processDmFollowupBatch(admin)});
 }catch(error){console.error('[DM_FOLLOWUP_WORKER_FAILED]',error instanceof Error?error.message:String(error));return json(503,{ok:false,error:'Follow-up service unavailable'});}
});
