import {registerDmTurn,observeDmTurn,waitForDmTurn,claimDmTurn,finishDmTurn,watchDmTurn,dropUnstoredDmInput,type DmTurn} from './dmTurns.ts';
import {DM_AI_MODEL,chatModelParams,prepareInstagramPromptContext,safePromptDiagnostics,resolveDeterministicWelcomeReply} from './openaiConfig.ts';
import {prepareInstagramImageForVision} from './imageVision.ts';
import {scanCustomerFacts,scanConfiguredCustomerFields,customerFactValues,canonicalCustomerField,type CustomerFacts} from './customerFacts.ts';
import {fetchConversationUsernames,cacheInstagramProfilePhoto} from './instagramProfiles.ts';
import { memorySettings,memoryLogPreview } from './smartMemory.ts';
import { loadCatalog, buildCatalogPage, prepareCatalogDelivery, catalogDeliveryParts, catalogDeliveryStyle, extractImageAttachments, generateCatalogReply, loadWorkspaceCatalogs, resolveCatalogReference, selectProductPhotos } from "./catalogRuntime.ts";
import {normalizeInstagramAdSource,extractInstagramSharedMedia} from "./adAttribution.js";
import {extractSharedInstagramMediaContext,enrichSharedInstagramMediaContext,formatSharedInstagramMediaContext,sharedMediaFallbackMessage} from './sharedReelContext.ts';
import {formatConversationalSalesText} from './salesPresentation.ts';
import {validateCriticalOwnerRules} from './criticalOwnerRules.ts';
import {classifyInstagramApiError} from './instagramApiError.ts';
import {extractInstagramButtons,instagramButtonMessage,promptAllowsInteractiveButtons,promptDisablesInteractiveButtons,promptRequiresInteractiveButtons,promptRestrictsInteractiveButtonsForContext,customerRequestsInstagramButtons,pendingCustomerField,extractConfiguredInstagramButtonGroups,applyConfiguredInstagramButtonGroup,shouldSuppressRepeatedInstagramMenu,type InstagramInteractiveButton,type InstagramQuickReply} from './interactiveButtons.ts';
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const JSON_HEADERS = { "Content-Type": "application/json" };
const GRAPH_VERSION = "v25.0";

let accountRowsCache: { expiresAt: number; rows: any[] } = {
  expiresAt: 0,
  rows: [],
};
const automationCache = new Map<
  string,
  { expiresAt: number; automation: any | null }
>();
const pendingOutboundMemory = new Map<
  string,
  { recipientId: string; expiresAt: number }
>();
const runtimeContextMemory = new Map<
  string,
  { expiresAt: number; value: any }
>();
const messageClaimMemory = new Map<string, number>();
const replyCacheMemory = new Map<
  string,
  { expiresAt: number; responseText: string }
>();

const historyCache = new Map<
  string,
  { expiresAt: number; messages: any[] }
>();

function runInBackground(task: PromiseLike<unknown>) {
  const runtime = (globalThis as any).EdgeRuntime;
  // Supabase RPC builders are lazy thenables: they do not implement .catch().
  // Assimilate them before registering a real Promise with the Edge runtime.
  // A failed maintenance dispatch must never reject durable inbound storage.
  const safeTask = Promise.resolve(task).catch((err) => console.warn("[BACKGROUND_TASK_WARN]", err instanceof Error ? err.message : String(err)));
  if (runtime?.waitUntil) runtime.waitUntil(safeTask);
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function getAdminClient() {
  const url = Deno.env.get("SUPABASE_URL") || "";
  let key = "";

  try {
    const modern = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    key = String(modern?.default || "").trim();
  } catch {}

  if (!key) {
    key = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  }

  if (!url || !key) throw new Error("Supabase admin credentials are unavailable");

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function cleanToken(value: unknown): string {
  return String(value || "").trim();
}

async function verifyMetaHmac(
  rawBody: string,
  signatureHeader: string,
  appSecret: string
) {
  if (!rawBody || !signatureHeader || !appSecret) return false;
  if (!signatureHeader.startsWith("sha256=")) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(rawBody)
  );

  const expected =
    "sha256=" +
    Array.from(new Uint8Array(signature))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

  if (expected.length !== signatureHeader.length) return false;

  let mismatch = 0;
  for (let i = 0; i < expected.length; i += 1) {
    mismatch |= expected.charCodeAt(i) ^ signatureHeader.charCodeAt(i);
  }

  return mismatch === 0;
}

function asText(value: unknown, max = 12000): string {
  return String(value || "").trim().slice(0, max);
}

function normalizeReplyCacheKey(value: unknown): string {
  const normalized = String(value || "")
    .trim()
    .toLocaleLowerCase()
    .replace(/[!?.,;:()[\]{}"'\u2018\u2019\u201c\u201d]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized.length <= 500 ? normalized : "";
}

function extractDirectMessages(event: any) {
  const items: Array<{
    entryId: string;
    senderId: string;
    recipientId: string;
    messageId: string;
    text: string;
    timestamp: number;
  }> = [];

  for (const entry of Array.isArray(event?.entry) ? event.entry : []) {
    const entryId = String(entry?.id || "");

    for (const msg of Array.isArray(entry?.messaging) ? entry.messaging : []) {
      const images = extractImageAttachments(msg?.message);
      const text = asText(msg?.message?.text, 6000) || (images.length ? "[Customer sent an image]" : "");
      const isEcho = Boolean(msg?.message?.is_echo);
      const senderId = String(msg?.sender?.id || "");
      const recipientId = String(msg?.recipient?.id || entryId || "");
      const messageId = String(msg?.message?.mid || msg?.mid || "");
      const timestamp = Number(msg?.timestamp || entry?.time || Date.now());

      if (!isEcho && senderId && recipientId && text) {
        items.push({ entryId, senderId, recipientId, messageId, text, timestamp, images } as any);
      }
    }

    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      if (String(change?.field || "") !== "messages") continue;
      const value = change?.value || {};
      const images = extractImageAttachments(value?.message || value);
      const text = asText(value?.message?.text || value?.text, 6000) || (images.length ? "[Customer sent an image]" : "");
      const isEcho = Boolean(value?.message?.is_echo || value?.is_echo);
      const senderId = String(value?.sender?.id || value?.from?.id || "");
      const recipientId = String(value?.recipient?.id || entryId || "");
      const messageId = String(value?.message?.mid || value?.mid || "");
      const timestamp = Number(value?.timestamp || entry?.time || Date.now());

      if (!isEcho && senderId && recipientId && text) {
        items.push({ entryId, senderId, recipientId, messageId, text, timestamp, images } as any);
      }
    }
  }

  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.messageId || `${item.senderId}:${item.timestamp}:${item.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadTypingRuntimeContext(
  admin: any,
  ids: string[]
) {
  const candidates = [...new Set(
    (ids || []).map((id) => String(id || "").trim()).filter(Boolean)
  )];

  if (!candidates.length) return null;

  for (const id of candidates) {
    const cached = runtimeContextMemory.get(id);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const { data, error } = await admin
    .from("autoreply_runtime_context")
    .select("ig_user_id,user_id,account,automation_id,automation")
    .in("ig_user_id", candidates)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("[LIVE_DM_TYPING_CONTEXT_WARN]", error);
    return null;
  }

  if (!data?.user_id || !data?.account?.access_token) {
    return null;
  }

  const value = {
    user_id: data.user_id,
    account: data.account,
    automation: data.automation_id
      ? {
          ...(data.automation || {}),
          id: data.automation_id,
        }
      : null,
  };

  const expiresAt = Date.now() + 5 * 60_000;
  const igId = String(data.ig_user_id || data?.account?.ig_user_id || "");

  if (igId) {
    runtimeContextMemory.set(igId, { expiresAt, value });
  }
  for (const id of candidates) {
    runtimeContextMemory.set(id, { expiresAt, value });
  }

  return value;
}

async function loadDmContext(
  admin: any,
  ids: string[],
  messageId: string,
  incomingText: string,
  senderId: string,
  includeHistory: boolean
) {
  const candidates = [...new Set(
    (ids || []).map((id) => String(id || "").trim()).filter(Boolean)
  )];

  if (!candidates.length) return null;

  const { data, error } = await admin.rpc("autoreply_prepare_automation_event", {
    p_candidates: candidates,
    p_message_id: String(messageId || ""),
    p_sender_id: String(senderId || ""),
  });

  if (error) {
    console.error("[LIVE_DM_CONTEXT_LOOKUP_FAILED]", error);
    throw new Error("Could not resolve live DM context");
  }

  return data || null;
}

async function claimMessageOnly(
  admin: any,
  workspaceId: string,
  messageId: string,
  incomingText: string,
  senderId: string
) {
  if (!workspaceId) return "new";

  const { data, error } = await admin.rpc("autoreply_claim_message_only", {
    p_user_id: workspaceId,
    p_message_id: String(messageId || ""),
    p_query_key: "",
    p_sender_id: String(senderId || ""),
  });

  if (error) {
    console.warn("[LIVE_DM_BACKGROUND_CLAIM_WARN]", error);
    return "new";
  }

  return String(data || "new");
}

async function markPendingOutbound(
  admin: any,
  workspaceId: string,
  responseText: string,
  recipientId: string
) {
  const textKey = normalizeReplyCacheKey(responseText);
  if (!workspaceId || !textKey || !recipientId) return;

  const { error } = await admin.rpc("autoreply_mark_pending_outbound", {
    p_user_id: workspaceId,
    p_text_key: textKey,
    p_recipient_id: recipientId,
  });

  if (error) {
    console.warn("[LIVE_DM_PENDING_OUTBOUND_WARN]", error);
  }
}

async function markOutboundClaim(
  admin: any,
  workspaceId: string,
  messageId: string
) {
  if (!workspaceId || !messageId) return;
  const { error } = await admin.rpc("autoreply_mark_outbound_message", {
    p_user_id: workspaceId,
    p_message_id: messageId,
  });
  if (error) {
    console.warn("[LIVE_DM_OUTBOUND_CLAIM_WARN]", error);
  }
}

async function saveReplyCache(
  admin: any,
  workspaceId: string,
  automationId: string,
  incomingText: string,
  responseText: string
) {
  const queryKey = normalizeReplyCacheKey(incomingText);
  if (!workspaceId || !automationId || !queryKey || !responseText) return;

  replyCacheMemory.set(
    `${workspaceId}:${automationId}:${queryKey}`,
    {
      responseText,
      expiresAt: Date.now() + 60 * 60 * 1000,
    }
  );

  const { error } = await admin
    .from("autoreply_reply_cache")
    .upsert(
      {
        user_id: workspaceId,
        automation_id: automationId,
        query_key: queryKey,
        response_text: responseText,
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,automation_id,query_key" }
    );

  if (error) {
    console.warn("[LIVE_DM_REPLY_CACHE_SAVE_WARN]", error);
  }
}

async function findWorkspaceByInstagramIds(admin: any, ids: string[]) {
  const candidates = [...new Set(
    (ids || []).map((id) => String(id || "").trim()).filter(Boolean)
  )];

  if (!candidates.length) return null;

  let rows = accountRowsCache.rows;
  if (Date.now() >= accountRowsCache.expiresAt || !rows.length) {
    const { data, error } = await admin
      .from("autoreply_instagram_tokens")
      .select("user_id,account")
      .limit(100);

    if (error) {
      console.error("[LIVE_DM_ACCOUNT_SCAN_FAILED]", error);
      return null;
    }

    rows = data || [];
    accountRowsCache = {
      rows,
      expiresAt: Date.now() + 300_000,
    };
  }

  const matched = rows.find((row: any) =>
    candidates.includes(String(row?.account?.ig_user_id || ""))
  );

  if (matched?.user_id && matched?.account?.access_token) {
    return {
      ...matched,
      matchedInstagramId: String(matched?.account?.ig_user_id || ""),
    };
  }

  const usableRows = rows.filter(
    (row: any) => row?.user_id && row?.account?.access_token
  );

  if (usableRows.length === 1) {
    const only = usableRows[0];
    console.warn("[LIVE_DM_ACCOUNT_SINGLE_FALLBACK]", {
      candidates,
      using: only?.account?.ig_user_id || null,
    });
    return {
      ...only,
      matchedInstagramId: String(only?.account?.ig_user_id || ""),
    };
  }

  console.warn("[LIVE_DM_ACCOUNT_NOT_FOUND]", {
    candidates,
    connectedAccounts: rows.map((row: any) => ({
      user_id: row?.user_id || null,
      ig_user_id: row?.account?.ig_user_id || null,
      username: row?.account?.username || null,
    })),
  });

  return null;
}
async function getPlanQuota(admin: any, workspaceId: string) {
  const { data, error } = await admin.rpc("autoreply_billing_entitlement", { p_workspace_id: workspaceId });
  if (error || !data) throw new Error("Could not verify the message allowance");
  return data;
}

function aiTimeoutMs(): number {
  const configured = Number(Deno.env.get("DM_AI_TIMEOUT_MS") || 8000);
  return Number.isFinite(configured) ? Math.min(12000, Math.max(2000, configured)) : 8000;
}

function canReuseSharedReply(history: any[], incomingText: string): boolean {
  // Follow-up replies depend on this customer's history and must not be shared.
  return history.length === 0 && !isConversationalGreeting(incomingText);
}

type CustomerStage='new'|'ready'|'interested'|'low'|'customer'|'repeat'|'support';
type CustomerInsight={id?:string;stage:CustomerStage;priority:'high'|'normal'|'low';reason:string;summary?:string;next_step?:string;source:'automatic'|'manual';updated_at?:string;fields?:Record<string,string>};
const customerStages:Record<CustomerStage,{label:string;color:string}>={
 new:{label:'New lead',color:'bg-slate-100 text-slate-600'},ready:{label:'Ready to buy',color:'bg-orange-100 text-orange-800'},interested:{label:'Interested',color:'bg-blue-100 text-blue-800'},low:{label:'Low interest',color:'bg-slate-100 text-slate-600'},customer:{label:'Confirmed customer',color:'bg-emerald-100 text-emerald-800'},repeat:{label:'Repeat customer',color:'bg-green-100 text-green-800'},support:{label:'Needs support',color:'bg-rose-100 text-rose-800'}};
function inferCustomerInsight(text:string,previous?:CustomerInsight):CustomerInsight {
 if(previous?.source==='manual')return previous;
 const value=text.toLowerCase();let stage:CustomerStage=previous?.stage || 'new',priority:CustomerInsight['priority']=previous?.priority || 'normal',reason=previous?.reason || 'No clear purchase intent yet';
 if(/refund|complaint|not delivered|wrong product|bad service|disappointed|शिकायत|रिफंड|खराब|नहीं मिला/.test(value)){stage='support';priority='high';reason='Customer mentioned a complaint or refund';}
 else if(/not interested|no thanks|too expensive|नहीं चाहिए|नहीं खरीद|महंगा|महँगा/.test(value)){stage='low';priority='low';reason='Customer declined or raised a price objection';}
 else if(/payment link|how to pay|place (?:an )?order|want to buy|buy now|ऑर्डर करना|खरीदना है|पेमेंट लिंक|भुगतान कैसे/.test(value)){stage='ready';priority='high';reason='Customer asked about ordering or payment';}
 else if(/price|cost|available|details|delivery|कीमत|प्राइस|उपलब्ध|जानकारी|डिलीवरी/.test(value) && stage!=='support' && stage!=='ready'){stage='interested';priority='normal';reason='Customer asked for product or service details';}
 return {stage,priority,reason,source:'automatic',summary:text.slice(0,240),next_step:stage==='support'?'Review and resolve the complaint':stage==='ready'?'Help the customer complete the order':stage==='low'?'Address the concern without pushing': 'Answer questions and follow up',updated_at:new Date().toISOString()};
}


function customerDataFields(automation:any):string[] {
 const cfg=automation?.trigger_config||{};
 const source=Array.isArray(cfg.data_fields)?cfg.data_fields:Array.isArray(cfg.sheet_fields)&&cfg.sheet_fields.length?cfg.sheet_fields:['Name','Phone','Email','City','Product'];
 return [...new Set<string>(source.map((v:any)=>String(v||'').trim().slice(0,60)).filter(Boolean))].slice(0,30);
}
function isCustomerPurchaseReport(text:string):boolean {
 if(/\?|\b(?:not|never|haven't|haven’t|didn't|didn’t|havenot|hypothetical|example|if|would)\b|नहीं|नही|मतलब अगर|अगर|उदाहरण/i.test(text))return false;
 return /\b(?:I\s+(?:(?:have|already)\s+){0,2}(?:bought|purchased|ordered|paid)|my\s+(?:order|payment)\s+(?:is\s+)?(?:confirmed|completed|done))\b|मैंने.{0,45}(?:खरीद (?:लिया|ली)|खरीदी|खरीदा|ऑर्डर (?:कर दिया|किया)|पेमेंट (?:कर दिया|किया)|भुगतान (?:कर दिया|किया))|mera\s+(?:order|payment)\s+(?:confirm|done)|maine.{0,45}(?:kharid liya|order kar diya|payment kar diya|pay kar diya)/i.test(text);
}
async function captureCustomerData(admin:any,workspaceId:string,automation:any,item:any,openaiKey:string,sourceAccount:any={},history:any[]=[],persistReady?:Promise<boolean>,identity:any={},pendingIds:string[]=[]) {
 const cfg=automation?.trigger_config||{};
 if(automation?.trigger_type!=='dm_ai_conversation'||cfg.data_capture_enabled===false)return null;
 const fields=customerDataFields(automation);if(!item.text)return null;
 let state:CustomerFacts={facts:{}};
 const rawTime=Number(item.timestamp)||Date.now(),eventTime=rawTime<1e12?rawTime*1000:rawTime;
 const current={id:item.messageId,text:String(item.text).slice(0,10000),timestamp:new Date(eventTime).toISOString()};
 const customerKey=String(identity.conversation_id||item.senderId),aliases=Array.isArray(identity.aliases)&&identity.aliases.length?identity.aliases:[item.senderId];
 try{
  const {data:saved,error:readError}=await admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','customer_facts').eq('id',customerKey).maybeSingle();
  if(readError)throw Error('Customer details could not be read');
  state=saved?.data?.facts?saved.data:state;
  let sources=[current];
  if(!saved?.data?.facts){
   const {data:older,error}=await admin.from('autoreply_documents').select('id,data').eq('user_id',workspaceId).eq('collection','inbox_messages').in('data->>from_ig_id',aliases).eq('data->>direction','in').order('message_time',{ascending:false}).limit(40);
   if(error)throw Error('Previous customer messages could not be read');
   sources=[...(older||[]).filter((row:any)=>row.id!==current.id&&!row.data?.is_test).reverse().map((row:any)=>({id:row.id,text:String(row.data.message_text||'').slice(0,6000),timestamp:row.data.timestamp})),current];
  }
  if(pendingIds.length>1){
   const {data:batch,error}=await admin.from('autoreply_documents').select('id,data').eq('user_id',workspaceId).eq('collection','inbox_messages').eq('data->>direction','in').in('id',pendingIds).order('message_time',{ascending:true});
   if(error)throw Error('Customer message batch could not be read');
   sources=[...(batch||[]).filter((row:any)=>row.id!==current.id&&!row.data?.is_test).map((row:any)=>({id:row.id,text:String(row.data.message_text||'').slice(0,6000),timestamp:row.data.timestamp})),current];
  }
  const previous=state;
  state=await scanCustomerFacts({key:'',sources,previous,history});
  try{state=await scanCustomerFacts({key:openaiKey,sources,previous,history});}
  catch{await logEvent(admin,workspaceId,'data-extract:'+item.messageId,{status:'warning',reason:'customer_data_extraction_partial',automation_id:automation.id,sender_id:item.senderId});}
  if(persistReady&&!await persistReady)throw Error('Inbound message could not be saved');
  const {data:merged,error:mergeError}=await admin.rpc('autoreply_merge_customer_facts',{p_workspace:workspaceId,p_sender:item.senderId,p_facts:state.facts,p_issues:state.issues||[]});
  if(mergeError)throw Error('Customer details could not be saved');
  state=merged?.facts?merged:state;
  const values=customerFactValues(state),facts:Record<string,string>={};
  for(const field of fields){const key=canonicalCustomerField(field);if(key&&values[key])facts[field]=values[key];}
  const customFields=fields.filter(field=>!canonicalCustomerField(field));
  if(customFields.length&&openaiKey){try{Object.assign(facts,await scanConfiguredCustomerFields(openaiKey,customFields,current.text));}catch{await logEvent(admin,workspaceId,'custom-data-extract:'+item.messageId,{status:'warning',reason:'customer_data_extraction_partial',automation_id:automation.id,sender_id:item.senderId});}}
  const {data:contacts,error:contactError}=await admin.from('autoreply_documents').select('id,data').eq('user_id',workspaceId).eq('collection','contacts').or('id.eq.'+String(item.senderId).replace(/[^a-zA-Z0-9_-]/g,'')+',data->>ig_user_id.eq.'+String(item.senderId).replace(/[^a-zA-Z0-9_-]/g,'')+',data->ig_user_ids.cs.'+JSON.stringify([String(item.senderId).replace(/[^a-zA-Z0-9_-]/g,'')])).limit(1);
  if(contactError)throw Error('Could not resolve customer identity');
  const contact=(contacts||[]).find((r:any)=>r.id===item.senderId||r.data?.ig_user_id===item.senderId||(r.data?.ig_user_ids||[]).includes(item.senderId));
  const args={p_workspace:workspaceId,p_automation:String(automation.id),p_fields:fields,p_customer:contact?.id||item.senderId,p_username:contact?.data?.ig_username||item.senderUsername||item.senderId,p_values:facts,p_message:item.messageId,p_at:current.timestamp,p_event:{customer_instagram_id:item.senderId,source_username:String(sourceAccount.username||''),source_id:String(sourceAccount.ig_user_id||sourceAccount.user_id||''),purchase_reported:isCustomerPurchaseReport(current.text),purchase_product:isCustomerPurchaseReport(current.text)?values.product||'':''}};
  for(let attempt=0;attempt<2;attempt++){
   const {data:recordId,error}=await admin.rpc('autoreply_capture_customer',args);
   if(!error){
    const parts=Object.fromEntries(['address','house_number','road','area','city','district','state','pincode','landmark'].filter(field=>values[field]).map(field=>[field,values[field]]));
    if(recordId&&Object.keys(parts).length){const {error:addressError}=await admin.from('autoreply_customer_records').update({address_components:parts}).eq('workspace_id',workspaceId).eq('id',recordId);if(addressError)throw Error('Structured address could not be saved');}
    break;
   }
   if(attempt===1)throw Error('Customer data could not be saved');
  }
 }catch(error:any){await logEvent(admin,workspaceId,'data-save:'+item.messageId,{status:'failed',reason:'customer_data_save_failed',automation_id:automation.id,sender_id:item.senderId,error:String(error.message).slice(0,200)});}
 return {...state,configuredFields:fields};
}

function sheetColumn(index:number):string {let name='';for(let n=Math.max(1,Math.floor(index));n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;return name;}
async function sheetJson(url:string,init:any={}) {
 const r=await fetch(url,{...init,signal:AbortSignal.timeout(8000)}),body=await r.json().catch(()=>null);
 if(!r.ok)throw new Error(body?.error?.message || (typeof body?.error==='string'?body.error:'') || `Google Sheets request failed (HTTP ${r.status})`);return body;
}
async function syncAiLeadToGoogleSheet(admin:any, workspaceId:string, senderId:string, incomingText:string, history:any[], openaiKey:string, automationId:string, messageId:string, replyText:string) {
 const jobId=automationId+':'+(messageId||crypto.randomUUID());let leaseOwner='';
 try {
  const {data:rule,error:ruleError}=await admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','automations').eq('id',automationId).maybeSingle();
  if(ruleError)throw new Error('Could not verify Google Sheets setting');
  if(rule?.data?.trigger_config?.sheets_enabled!==true)return;
  const [{data:binding,error:bindingError},{data:connection,error:connectionError},{data:contacts,error:contactError}]=await Promise.all([
   admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','google_sheets_automations').eq('id',automationId).maybeSingle(),
   admin.from('autoreply_google_connections_secure').select('data').eq('workspace_id',workspaceId).maybeSingle(),
   admin.from('autoreply_documents').select('id,data').eq('user_id',workspaceId).eq('collection','contacts')]);
  if(bindingError||connectionError||contactError)throw new Error('Could not load Google Sheets sync settings');
  const cfg=binding?.data,connectionCfg=connection?.data;
  if(!cfg?.spreadsheet_id || !connectionCfg?.connected)return;
  const fields=Array.isArray(cfg.fields)?cfg.fields:[];
  const contact=(contacts||[]).find((r:any)=>r.id===senderId||r.data?.ig_user_id===senderId||(r.data?.ig_user_ids||[]).includes(senderId));
  const contactId=contact?.id||senderId,username=contact?.data?.ig_username||senderId;
  const transcript=[...(Array.isArray(history)?history.slice(-20):[]),{role:'user',content:incomingText}].map((m:any)=>String(m.role)+': '+String(m.content)).join('\n');
  let clean:any={};
  if(openaiKey&&fields.length){
   try {
    const ep=await sheetJson('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+openaiKey,'Content-Type':'application/json'},body:JSON.stringify({...chatModelParams(1200),response_format:{type:'json_object'},messages:[{role:'system',content:'Extract only facts explicitly supplied by the CUSTOMER, never the assistant. Return JSON using ONLY these exact keys: '+fields.join(', ')+'. Omit unknown fields. Do not infer payment confirmation or guess personal data.'},{role:'user',content:transcript}]})});
    const extracted=JSON.parse(ep?.choices?.[0]?.message?.content||'{}');
    for(const field of fields){if(extracted[field]!=null && typeof extracted[field]!=='object' && String(extracted[field]).trim())clean[field]=String(extracted[field]).trim().slice(0,2000);}
   }catch(error:any){await logEvent(admin,workspaceId,'extract:'+jobId,{status:'failed',trigger_type:'dm',sender_id:senderId,reason:'lead_extraction_failed',error:error.message});}
  }
  const now=new Date().toISOString();
  const {error:queueError}=await admin.from('autoreply_documents').upsert({user_id:workspaceId,collection:'sheet_sync_jobs',id:jobId,data:{automation_id:automationId,contact_id:contactId,username,fields:clean,message_id:messageId,incoming_text:incomingText,reply_text:replyText,created_at:now,status:'pending'}},{onConflict:'user_id,collection,id'});
  if(queueError)throw new Error('Could not queue Google Sheet update');
  leaseOwner=crypto.randomUUID();let claimed=false;
  for(let attempt=0;attempt<4;attempt++){
   const {data,error}=await admin.rpc('autoreply_claim_sheet_sync',{p_workspace_id:workspaceId,p_automation_id:automationId,p_owner_id:leaseOwner});
   if(error)throw new Error('Could not coordinate Google Sheet updates');if(data){claimed=true;break;}
   await new Promise(resolve=>setTimeout(resolve,[400,1200,3000,5000][attempt]));
  }
  if(!claimed){await logEvent(admin,workspaceId,'queued:'+jobId,{status:'ignored',reason:'sheet_update_queued',sender_id:senderId,trigger_type:'dm'});return;}
  const token=connectionCfg.access_token && Number(connectionCfg.expires_at)>Date.now()+60000 ? connectionCfg.access_token : (await sheetJson('https://autoreplys.vercel.app/api/google-sheets?action=runtime-token',{method:'POST',headers:{'Content-Type':'application/json','X-Autoreply-OAuth-Secret':String(Deno.env.get('INSTAGRAM_APP_SECRET')||'')},body:JSON.stringify({workspaceId})})).accessToken;
  if(!token)throw new Error('Reconnect Google Sheets to resume updates');
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'},base='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(cfg.spreadsheet_id);
  const historyName=cfg.history_sheet||'Conversation history';
  const tabs=await sheetJson(base+'?fields=sheets.properties.title',{headers});
  if(!(tabs?.sheets||[]).some((tab:any)=>tab.properties?.title===historyName))await sheetJson(base+':batchUpdate',{method:'POST',headers,body:JSON.stringify({requests:[{addSheet:{properties:{title:historyName}}}]})});
  const leadRange='Leads!A:'+sheetColumn(fields.length+9);
  const leadHeaders=[...fields,'Instagram Username','Created At','Updated At','Instagram ID','Customer status','Priority','Reason','Summary','Next step'];
  const put=async(range:string,values:any[])=>sheetJson(base+'/values/'+encodeURIComponent(range)+'?valueInputOption=RAW',{method:'PUT',headers,body:JSON.stringify({values})});
  await put('Leads!A1',[leadHeaders]);await put("'"+historyName+"'!A1",[['Event ID','Timestamp','Instagram ID','Instagram Username','Customer message','Reply']]);
  const {data:queued,error:queuedError}=await admin.from('autoreply_documents').select('id,data').eq('user_id',workspaceId).eq('collection','sheet_sync_jobs');
  if(queuedError)throw new Error('Could not load pending Sheet updates');
  const jobs=(queued||[]).filter((row:any)=>row.data?.automation_id===automationId && row.data?.status==='pending').sort((a:any,b:any)=>String(a.data.created_at).localeCompare(String(b.data.created_at))).slice(0,20);
  for(const job of jobs){
   await admin.rpc('autoreply_claim_sheet_sync',{p_workspace_id:workspaceId,p_automation_id:automationId,p_owner_id:leaseOwner});
   const entry=job.data,leadId=automationId+':'+entry.contact_id;
   const [{data:previous},{data:insightRow}]=await Promise.all([
    admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','ai_leads').eq('id',leadId).maybeSingle(),
    admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','customer_insights').eq('id',entry.contact_id).maybeSingle()]);
   const merged={...(previous?.data?.fields||{}),...entry.fields},insight=insightRow?.data||inferCustomerInsight(entry.incoming_text);
   const createdAt=previous?.data?.created_at||entry.created_at;
   const values=[...fields.map((field:string)=>String(merged[field]||'')),entry.username,createdAt,entry.created_at,entry.contact_id,insight.stage,insight.priority,insight.reason,insight.summary||'',insight.next_step||''];
   const grid=await sheetJson(base+'/values/'+encodeURIComponent(leadRange),{headers});
   const rows=grid?.values||[];const found=rows.findIndex((row:any[],i:number)=>i>0 && (row[fields.length+3]===entry.contact_id || (!row[fields.length+3] && String(row[fields.length]||'').replace(/^@/,'').toLowerCase()===String(entry.username).toLowerCase())));
   if(found>0)await put('Leads!A'+(found+1),[values]);
   else await sheetJson(base+'/values/'+encodeURIComponent(leadRange)+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',headers,body:JSON.stringify({values:[values]})});
   const historyRows=await sheetJson(base+'/values/'+encodeURIComponent("'"+historyName+"'!A:A"),{headers});
   const historyValues=[job.id,entry.created_at,entry.contact_id,entry.username,entry.incoming_text,entry.reply_text];
   if(!(historyRows?.values||[]).some((row:any)=>row[0]===job.id))await sheetJson(base+'/values/'+encodeURIComponent("'"+historyName+"'!A:F")+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',headers,body:JSON.stringify({values:[historyValues]})});
   const {error:leadError}=await admin.from('autoreply_documents').upsert({user_id:workspaceId,collection:'ai_leads',id:leadId,data:{fields:merged,contact_id:entry.contact_id,automation_id:automationId,instagram_username:entry.username,created_at:createdAt,updated_at:entry.created_at}},{onConflict:'user_id,collection,id'});if(leadError)throw new Error('Could not save lead sync progress');
   const {error:doneError}=await admin.from('autoreply_documents').update({data:{...entry,status:'synced',synced_at:new Date().toISOString()}}).eq('user_id',workspaceId).eq('collection','sheet_sync_jobs').eq('id',job.id);if(doneError)throw new Error('Could not confirm Sheet update');
  }
  await logEvent(admin,workspaceId,'sheets:'+jobId,{status:'sent',trigger_type:'dm',sender_id:senderId,reason:'google_sheet_updated',automation_name:automationId});
 }catch(error:any){await logEvent(admin,workspaceId,'sheets:'+jobId,{status:'failed',trigger_type:'dm',sender_id:senderId,reason:'google_sheet_sync_failed',error:error.message});}
 finally{if(leaseOwner)await admin.from('autoreply_sheet_sync_leases').delete().eq('workspace_id',workspaceId).eq('automation_id',automationId).eq('owner_id',leaseOwner);}
}

// Atomic, durable reservation BEFORE delivery. Never permit parallel sends to
// overrun a customer's purchased standard or AI allowance.
async function reserveDeliveryQuota(admin:any, workspaceId:string, deliveryKey:string, isAi:boolean, automationId:string, senderId:string, controlVersion?:string, contextVersion?:string):Promise<{allowed:boolean;reason?:string}> {
  const rpc = contextVersion===undefined ? (controlVersion===undefined?"autoreply_reserve_automation_delivery":"autoreply_reserve_thread_delivery") : "autoreply_reserve_context_delivery";
  const { data, error } = await admin.rpc(rpc, {
    p_workspace_id: workspaceId, p_delivery_key: deliveryKey, p_is_ai: isAi, p_automation_id:automationId, p_sender_id:senderId,...(controlVersion===undefined?{}:{p_control_version:controlVersion}),...(contextVersion===undefined?{}:{p_context_version:contextVersion})
  });
  if(error || !data) throw new Error("Delivery quota could not be verified");
  return data;
}
async function requestHumanHandoff(admin:any,workspaceId:string,item:any,automation:any,handoff:{reason:string;summary:string},expectedVersion?:string):Promise<string>{
  // Idempotent database transaction: pause and notification commit together.
  for(let attempt=0;attempt<2;attempt++){
    try{const {data,error}=await admin.rpc("autoreply_request_human_handoff",{p_workspace:workspaceId,p_sender:item.senderId,p_automation_id:String(automation.id||""),p_automation_name:String(automation.name||""),p_reason:handoff.reason,p_summary:handoff.summary,p_message_id:item.messageId,p_expected_version:expectedVersion??null});if(!error&&data?.ok)return data.superseded?"conversation_control_changed":"human_handoff";}catch{}
  }
  console.error("[HUMAN_HANDOFF_STORE_FAILED]",{workspaceId,messageId:item.messageId});return "human_handoff_store_failed";
}

async function finishDeliveryQuota(admin:any, workspaceId:string, deliveryKey:string, sent:boolean) {
  const {error} = await admin.rpc("autoreply_finish_delivery_quota", {
    p_workspace_id: workspaceId, p_delivery_key: deliveryKey, p_sent: sent
  });
  if(error) console.warn("[QUOTA_FINALIZATION_WARN]", {category:deliveryKey.slice(0,8)});
}

async function loadActiveDmAiAutomation(admin: any, workspaceId: string) {
  const cached = automationCache.get(workspaceId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.automation;
  }

  const { data, error } = await admin
    .from("autoreply_documents")
    .select("id,data,updated_at")
    .eq("user_id", workspaceId)
    .eq("collection", "automations")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("[LIVE_DM_AUTOMATIONS_LOAD_FAILED]", error);
    throw new Error("Could not load automations");
  }

  const all = (data || []).map((row: any) => ({
    id: String(row?.id || ""),
    ...(row?.data || {}),
    _updated_at: row?.updated_at || row?.data?.updated_at || "",
  }));

  const active = all.filter(
    (a: any) => a?.trigger_type === "dm_ai_conversation" && a?.status === "active"
  );

  if (active.length > 1) {
    await Promise.all(
      active.slice(1).map(async (stale: any) => {
        const paused = {
          ...stale,
          status: "paused",
          updated_at: new Date().toISOString(),
        };
        delete paused._updated_at;

        const { error: pauseError } = await admin
          .from("autoreply_documents")
          .update({ data: paused })
          .eq("user_id", workspaceId)
          .eq("collection", "automations")
          .eq("id", stale.id);

        if (pauseError) {
          console.error("[AUTOMATION_AUTO_PAUSE_FAILED]", stale.id, pauseError);
        }
      })
    );
  }

  const automation = active[0] || null;
  automationCache.set(workspaceId, {
    automation,
    expiresAt: Date.now() + 30_000,
  });

  return automation;
}
async function classifyMessageId(
  admin: any,
  workspaceId: string,
  messageId: string
): Promise<"new" | "outbound_echo" | "duplicate"> {
  if (!messageId) return "new";

  const { data: rows, error } = await admin
    .from("autoreply_documents")
    .select("collection,data")
    .eq("user_id", workspaceId)
    .eq("id", messageId)
    .in("collection", ["inbox_messages", "webhook_events"]);

  if (error) {
    console.warn("[LIVE_DM_MESSAGE_STATE_WARN]", error);
    return "new";
  }

  for (const row of rows || []) {
    if (
      row?.collection === "inbox_messages" &&
      row?.data?.direction === "out"
    ) {
      return "outbound_echo";
    }

    if (
      row?.collection === "webhook_events" &&
      row?.data?.status === "sent"
    ) {
      return "duplicate";
    }
  }

  return "new";
}
async function loadHistory(admin: any, workspaceId: string, senderId: string) {
  const key = `${workspaceId}:${senderId}`;
  const cached = historyCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.messages.slice(-10);
  }

  const { data, error } = await admin
    .from("autoreply_dm_history")
    .select("messages")
    .eq("user_id", workspaceId)
    .eq("sender_id", senderId)
    .maybeSingle();

  if (error) {
    console.warn("[LIVE_DM_HISTORY_LOAD_WARN]", error);
  }

  let messages = Array.isArray(data?.messages) ? data.messages.slice(-10) : [];

  if (!messages.length) {
    const { data: legacy } = await admin
      .from("autoreply_documents")
      .select("data")
      .eq("user_id", workspaceId)
      .eq("collection", "dm_history")
      .eq("id", senderId)
      .maybeSingle();
    messages = Array.isArray(legacy?.data?.messages)
      ? legacy.data.messages.slice(-10)
      : [];
  }

  historyCache.set(key, {
    messages,
    expiresAt: Date.now() + 60_000,
  });
  return messages;
}

async function saveHistory(
  admin: any,
  workspaceId: string,
  senderId: string,
  history: any[]
) {
  const messages = history.slice(-12);
  historyCache.set(`${workspaceId}:${senderId}`, {
    messages,
    expiresAt: Date.now() + 60_000,
  });

  const { error } = await admin
    .from("autoreply_dm_history")
    .upsert(
      {
        user_id: workspaceId,
        sender_id: senderId,
        messages,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,sender_id" }
    );

  if (error) {
    console.warn("[LIVE_DM_HISTORY_SAVE_WARN]", error);
  }
}

async function logEvent(
  admin: any,
  workspaceId: string,
  id: string,
  data: Record<string, unknown>
) {
  if (!id) return;
  const {incoming_text,reply_text,...metadata}=data;

  await admin
    .from("autoreply_documents")
    .upsert(
      {
        user_id: workspaceId,
        collection: "webhook_events",
        id,
        data: { ...metadata,...(incoming_text?{incoming_preview:memoryLogPreview(incoming_text)}:{}),...(reply_text?{reply_preview:memoryLogPreview(reply_text)}:{}), updated_at: new Date().toISOString() },
      },
      { onConflict: "user_id,collection,id" }
    );
}


/** Only Meta's explicit Instagram-scoped follow relationship can unlock a follow offer. */
async function getVerifiedFollowStatus(senderId:string,token:string):Promise<boolean|null>{
 if(!/^\d+$/.test(senderId)||!token)return null;
 try{
  const url='https://graph.instagram.com/'+GRAPH_VERSION+'/'+encodeURIComponent(senderId)+'?fields=is_user_follow_business';
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(3500)});
  if(!response.ok)return null;
  const body=await response.json();
  if(body?.id&&String(body.id)!==senderId)return null;
  return typeof body?.is_user_follow_business==='boolean'?body.is_user_follow_business:null;
 }catch{return null;}
}

/** Prepare a customer attachment as inline image bytes; never pass an expiring raw CDN URL to the model. */
async function imageForVision(raw:string):Promise<string>{
 const result=await prepareInstagramImageForVision(raw);
 if(!result.dataUrl){
  console.warn('[DM_VISION_IMAGE_PREP_FAILED]',{reason:result.reason});
  throw Object.assign(new Error('Customer image could not be prepared for visual recognition.'),{invalidImage:true,reason:result.reason});
 }
 console.log('[DM_VISION_IMAGE_PREP_READY]',{mode:'inline_image',redirects:result.redirects,bytes:result.bytes});
 return result.dataUrl;
}
async function getSenderProfile(
  senderId: string,
  accessToken: string,
  businessId = ''
): Promise<{ username: string; avatar_url: string; avatar_cache?: string }> {
  const fallback = async () => ({username:(await fetchConversationUsernames(accessToken,businessId,[senderId])).get(senderId)||senderId,avatar_url:''});
  const params = new URLSearchParams({
    fields: "id,name,username,profile_pic,follower_count",
    access_token: accessToken,
  });

  try {
    const response = await fetch(
      `https://graph.instagram.com/${GRAPH_VERSION}/${encodeURIComponent(
        senderId
      )}?${params.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(5000) }
    );

    const payload: any = await response.json().catch(() => null);
    if (!response.ok) {
      console.warn(
        "[LIVE_DM_SENDER_PROFILE_WARN]",
        response.status,
        payload?.error?.message || payload
      );
      return fallback();
    }

    // A different messaging ID is never proof of this customer's identity.
    // Meta may withhold a profile until that customer interacts or the
    // required Instagram permissions are granted.
    if (String(payload?.id || "") !== senderId) {
      console.warn("[LIVE_DM_SENDER_PROFILE_ID_MISMATCH]", senderId);
      return fallback();
    }
    const username = String(payload?.username || "").trim().replace(/^@/, "").toLowerCase();
    const sourcePhoto = String(payload?.profile_pic || payload?.profile_picture_url || '').trim();
    const cachedPhoto = await cacheInstagramProfilePhoto(sourcePhoto);
    return {
      username: /^[a-z0-9._]{1,30}$/.test(username) && !/^\d+$/.test(username) ? username : (await fallback()).username,
      avatar_url: cachedPhoto ? sourcePhoto : '',
      ...(cachedPhoto.startsWith('data:image/') ? {avatar_cache:cachedPhoto} : {}),
    };
  } catch (err) {
    console.warn("[LIVE_DM_SENDER_PROFILE_ERROR]", err);
    return fallback();
  }
}

async function persistInboundMessage(
  admin: any,
  workspaceId: string,
  item: any,
  profile: { username: string; avatar_url: string; avatar_cache?: string },
  countInteraction = true
) {
  const nowIso = new Date(
    Number.isFinite(item?.timestamp) ? item.timestamp : Date.now()
  ).toISOString();
  const messageId =
    String(item?.messageId || "").trim() ||
    `in_${item.senderId}_${item.timestamp || Date.now()}`;

  // Scoped sender IDs can change after reconnecting. Resolve saved aliases first;
  // only use a username supplied by Meta, never an unverified message value.
  const verifiedUsername = String(profile.username || "").trim().replace(/^@/, "").toLowerCase();
  const canMatchUsername = /^[a-z0-9._]{1,30}$/.test(verifiedUsername) && !/^\d+$/.test(verifiedUsername);
  const senderId = String(item.senderId);
  const filters = [`id.eq.${senderId}`, `data->>ig_user_id.eq.${senderId}`, `data->ig_user_ids.cs.["${senderId}"]`];
  if (canMatchUsername) filters.push(`data->>ig_username.eq.${verifiedUsername}`);
  const { data: candidates, error: lookupError } = await admin.from("autoreply_documents")
    .select("id,data").eq("user_id", workspaceId).eq("collection", "contacts")
    .or(filters.join(","));
  if (lookupError) throw lookupError;
  const matches = (candidates || []).filter((row: any) => row.id === senderId || row.data?.ig_user_id === senderId ||
    (row.data?.ig_user_ids || []).includes(senderId) || (canMatchUsername &&
      String(row.data?.ig_username || "").replace(/^@/, "").toLowerCase() === verifiedUsername));
  matches.sort((a: any, b: any) => String(a.data?.first_interaction_at || "").localeCompare(String(b.data?.first_interaction_at || "")));
  const canonicalId = matches[0]?.id || senderId;
  const existing = matches[0]?.data || {};
  const interactions = { comments: 0, dms: 0, stories: 0 };
  for (const row of matches) for (const key of Object.keys(interactions)) interactions[key] += Number(row.data?.interactions?.[key] || 0);
  const username = canMatchUsername ? verifiedUsername : existing.ig_username || senderId;
  const savedAvatar = matches.find((row: any) => row.data?.avatar_url)?.data.avatar_url || "";
  const avatar = profile.avatar_cache || (savedAvatar.startsWith("data:image/") ? savedAvatar : "") || profile.avatar_url || savedAvatar;
  const aliases = [...new Set([senderId, ...matches.flatMap((row: any) => [row.id, row.data?.ig_user_id, ...(row.data?.ig_user_ids || [])])].filter(Boolean))];

  const contact = {
    ...existing,
    id: canonicalId,
    ig_username: username,
    ig_user_ids: aliases,
    ig_user_id: item.senderId,
    avatar_url: avatar,
    first_interaction_at: existing?.first_interaction_at || nowIso,
    last_interaction_at: [nowIso, ...matches.map((row: any) => row.data?.last_interaction_at || "")].sort().at(-1),
    interactions: {
      comments: Number(interactions?.comments || 0) + (countInteraction && item.triggerType === "comment" ? 1 : 0),
      dms: Number(interactions?.dms || 0) + (countInteraction && item.triggerType === "dm" ? 1 : 0),
      stories: Number(interactions?.stories || 0) + (countInteraction && item.triggerType === "story_reply" ? 1 : 0),
    },
    tags: [...new Set(matches.flatMap((row: any) => Array.isArray(row.data?.tags) ? row.data.tags : []))],
    ...(item.adSource ? {first_ad_source:existing?.first_ad_source||{...item.adSource,received_at:nowIso},last_ad_source:{...item.adSource,received_at:nowIso}} : {}),
    status: existing?.status || "lead",
  };

  if(countInteraction) runInBackground((async()=>{
    const {data:previous}=await admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','customer_insights').eq('id',canonicalId).maybeSingle();
    const insight=inferCustomerInsight(String(item.text||''),previous?.data);
    const {error}=await admin.rpc('autoreply_save_customer_insight',{p_user_id:workspaceId,p_contact_id:canonicalId,p_data:insight});
    if(error)console.warn('[CUSTOMER_INSIGHT_SAVE_FAILED]',error.code);
  })());

  const inbox = {
    id: messageId,
    from_ig_id: item.senderId,
    from_username: username,
    from_avatar: profile.avatar_url || (avatar.startsWith('data:image/') ? '' : avatar),
    message_text: item.text,
    ...(item.images?.length ? { image_urls: item.images } : {}),
    ...(item.sharedMediaRefs?.length ? { shared_media_refs:item.sharedMediaRefs } : {}),
    ...(item.sharedMediaUnknown ? { shared_media_unresolved:true } : {}),
    ...(item.adSource ? {ad_source:{...item.adSource,received_at:nowIso}} : {}),
    direction: "in",
    is_automated: false,
    timestamp: nowIso,
  };

  const [contactResult, inboxResult] = await Promise.all([
    admin
      .from("autoreply_documents")
      .upsert(
        {
          user_id: workspaceId,
          collection: "contacts",
          id: canonicalId,
          data: contact,
        },
        { onConflict: "user_id,collection,id" }
      ),
    countInteraction ? admin
      .from("autoreply_documents")
      .upsert(
        {
          user_id: workspaceId,
          collection: "inbox_messages",
          id: messageId,
          data: inbox,
        },
        { onConflict: "user_id,collection,id" }
      ) : Promise.resolve({error:null}),
  ]);

  if (contactResult.error) {
    console.error("[LIVE_DM_CONTACT_SAVE_FAILED]", contactResult.error);
  }
  if (inboxResult.error) {
    console.error("[LIVE_DM_INBOX_IN_SAVE_FAILED]", inboxResult.error);
    throw new Error("Could not save incoming message");
  }

  if (!contactResult.error) {
    if (!countInteraction && canMatchUsername) {
      const {error} = await admin.rpc("autoreply_refresh_instagram_profile", {
        p_workspace:workspaceId,p_sender:senderId,p_profile:{username,avatar_url:avatar,avatar_source_url:profile.avatar_url},
      });
      if(error)console.warn("[INBOUND_CONTACT_ENRICH_FAILED]",error.code);
    }
    for (const duplicate of matches.filter((row: any) => row.id !== canonicalId)) {
      // Keep a recoverable copy before removing a redundant contact. Messages
      // retain their original IDs and timestamps for conversation history.
      const archived = await admin.from("autoreply_documents").upsert({ user_id: workspaceId,
        collection: "contact_identity_archive", id: duplicate.id, data: { ...duplicate.data, merged_into: canonicalId } },
        { onConflict: "user_id,collection,id" });
      if (!archived.error) await admin.from("autoreply_documents").delete().eq("user_id", workspaceId)
        .eq("collection", "contacts").eq("id", duplicate.id);
    }
  }
  return { contact, inbox, messageId };
}

async function persistOutboundMessage(
  admin: any,
  workspaceId: string,
  item: any,
  profile: { username: string; avatar_url: string },
  automation: any,
  responseText: string,
  instagramMessageId?: string,
  catalog?: any,
  interactive?: { buttons?: InstagramInteractiveButton[]; quickReplies?: InstagramQuickReply[]; groupId?: string }
) {
  const id = String(
    instagramMessageId ||
      `out_${item.messageId || item.senderId}_${Date.now()}`
  );

  const data = {
    id,
    from_ig_id: item.senderId,
    from_username: profile.username || item.senderId,
    from_avatar: profile.avatar_url || "",
    message_text: responseText,
    ...(catalog?{catalog_id:catalog.id,catalog_name:catalog.name,...(catalog.image_urls?.length?{image_urls:catalog.image_urls}:{}),...(catalog.elements?.length?{catalog_elements:catalog.elements}:{})}:{}),
    ...(interactive?.buttons?.length ? { interactive_buttons: interactive.buttons } : {}),
    ...(interactive?.quickReplies?.length ? { interactive_quick_replies: interactive.quickReplies } : {}),
    ...(interactive?.groupId ? { interactive_button_group_id: interactive.groupId } : {}),
    direction: "out",
    is_automated: true,
    automation_id: automation?.id || "",
    timestamp: new Date().toISOString(),
  };

  const { error } = await admin
    .from("autoreply_documents")
    .upsert(
      {
        user_id: workspaceId,
        collection: "inbox_messages",
        id,
        data,
      },
      { onConflict: "user_id,collection,id" }
    );

  if (error) {
    console.error("[LIVE_DM_INBOX_OUT_SAVE_FAILED]", error);
  }
}

async function persistWebhookLog(
  _admin: any,
  _workspaceId: string,
  _item: any,
  _profile: { username: string },
  _status: "triggered" | "ignored" | "error" | "success",
  _automation?: any,
  _responseText?: string,
  _error?: string
) {
  return;
}

async function updateAutomationStats(
  admin: any,
  workspaceId: string,
  automation: any
) {
  if (!automation?.id) return;

  const { error } = await admin.rpc("autoreply_increment_automation_stats", {
    p_user_id:workspaceId, p_automation_id:String(automation.id),
  });

  if (error) {
    console.error("[LIVE_DM_AUTOMATION_STATS_FAILED]", error);
  }
}

function getInstantFastReply(_incomingText: string): string | null {
  // Fixed canned greetings are intentionally disabled.
  // Every inbound DM, including "Hi"/"Hello", should be generated by the AI
  // from the automation's configured business prompt so replies stay natural
  // and do not repeat the exact same sentence every time.
  return null;
}

function isConversationalGreeting(incomingText: string): boolean {
  const clean = String(incomingText || "")
    .trim()
    .toLocaleLowerCase()
    .replace(/[!.?]+$/g, "")
    .replace(/\s+/g, " ");

  return /^(hi+|hii+|hiii+|hello+|hey+|hey there|hello there|hlo+|hy+|namaste|namaskar|good morning|good afternoon|good evening|नमस्ते|नमस्कार|प्रणाम|सुप्रभात|शुभ प्रभात|शुभ संध्या|हेलो|हाय)$/.test(clean);
}

// Only workspace-owned active catalog data can be used in a Send API request.
async function loadSendableCatalog(admin:any,workspaceId:string,catalogId:string) {
  return prepareCatalogDelivery(await loadCatalog(admin,workspaceId,catalogId),1);
}
async function sendInstagramCatalog(igUserId:string,senderId:string,accessToken:string,catalog:any,delivery?:{admin:any;workspaceId:string;key:string;onPart?:(part:any,result:any,index:number)=>void;beforeSend?:()=>Promise<any>|void;afterImages?:()=>void}) {
  const parts=catalogDeliveryParts(catalog);const confirmed:string[]=[];
  const multipart=catalogDeliveryStyle(catalog.delivery_style)!=='cards';
  const lastImagePart=parts.reduce((last,part,index)=>part.kind==='image'?index:last,-1);
  try{for(let index=0;index<parts.length;index++){
    const part=parts[index];let checkpointId='';let fingerprint='';let result:any;
    if(multipart&&delivery){
      const digest=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(b=>b.toString(16).padStart(2,'0')).join('');
      checkpointId='catalog_part_'+await digest(delivery.key+':'+index);
      fingerprint=await digest(JSON.stringify(part.message));
      const query=()=>delivery.admin.from('autoreply_documents').select('data').eq('user_id',delivery.workspaceId).eq('collection','catalog_delivery_parts').eq('id',checkpointId);
      const {data:previous,error:readError}=await query().maybeSingle();
      if(readError)throw Error('Catalog delivery progress could not be checked.');
      if(previous){
        if(previous.data?.status!=='sent'||previous.data?.fingerprint!==fingerprint)throw Error('A catalog part has an unconfirmed delivery. Review it before retrying.');
        result={message_id:previous.data.message_id};
      }else{
        const {error}=await delivery.admin.from('autoreply_documents').insert({user_id:delivery.workspaceId,collection:'catalog_delivery_parts',id:checkpointId,data:{status:'sending',fingerprint,part:index,total:parts.length,catalog_id:catalog.id,started_at:new Date().toISOString()}});
        if(error)throw Error('Could not claim this catalog part. It may already be sending.');
      }
    }
    try{
      if(!result){
        if(index===0)await delivery?.beforeSend?.();
        result=await metaWrite(`${encodeURIComponent(igUserId)}/messages`,accessToken,{recipient:{id:senderId},message:part.message});
        if(!result?.message_id)throw Error('Instagram did not confirm catalog delivery');
        // Record accepted parts before starting another; an ambiguous timeout is never resent automatically.
        if(checkpointId&&delivery){const {error}=await delivery.admin.from('autoreply_documents').upsert({user_id:delivery.workspaceId,collection:'catalog_delivery_parts',id:checkpointId,data:{status:'sent',fingerprint,part:index,total:parts.length,catalog_id:catalog.id,message_id:String(result.message_id),sent_at:new Date().toISOString()}});if(error)throw Error('Catalog part was accepted but progress could not be confirmed. Review before retrying.');}
      }
      confirmed.push(String(result.message_id));delivery?.onPart?.(part,result,index);
      // Stop typing once every image batch is accepted; separate text details
      // can finish without keeping the Instagram typing indicator active.
      if(index===lastImagePart)delivery?.afterImages?.();
    }catch(error:any){
      if(error.deliveryRejected&&checkpointId&&delivery)await delivery.admin.from('autoreply_documents').delete().eq('user_id',delivery.workspaceId).eq('collection','catalog_delivery_parts').eq('id',checkpointId);
      error.confirmedParts=confirmed.length;error.confirmedMessageIds=confirmed;error.deliveryRejected=Boolean(error.deliveryRejected)&&confirmed.length===0;
      throw error;
    }
  }
  }catch(error:any){error.confirmedParts=confirmed.length;error.confirmedMessageIds=confirmed;if(confirmed.length)error.deliveryRejected=false;throw error;}
  return {message_id:confirmed.at(-1),message_ids:confirmed,part_count:parts.length};
}

async function generateReply(openaiKey:string,model:string,systemPrompt:string,history:any[],incomingText:string,varyNaturally=false,catalogOffer?:any,images:string[]=[],catalogWarning='',memoryOptions:any={}) {
 if(!openaiKey)throw Error('OPENAI_API_KEY is missing');
 const result=await generateCatalogReply({key:openaiKey,model,systemPrompt,history,text:incomingText,images,...memoryOptions,catalog:catalogOffer,catalogWarning,timeoutMs:images.length?12000:aiTimeoutMs(),temperature:varyNaturally?0.75:0.4});
 if(result.handoff)return {handoff:result.handoff};
 if(result.catalog){catalogOffer.onSelect(result.catalog);return result.text;}
 return result.text;
}

const typingConversations = new Map<string, { owner: symbol; tail: Promise<any> }>();
function createTypingSession(key: string, send: (action: "typing_on" | "typing_off", valid: () => boolean) => Promise<any>, onFirst: (result: any) => void) {
  const previous = typingConversations.get(key);
  const state = { owner: Symbol(key), tail: previous?.tail || Promise.resolve(null) };
  typingConversations.set(key, state);
  let active = true, refreshing = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const owns = () => typingConversations.get(key) === state;
  const queue = (action: "typing_on" | "typing_off") => {
    const valid = () => owns() && (action === "typing_off" || (active && refreshing));
    state.tail = state.tail.catch(() => null).then(() => valid() ? send(action, valid) : null);
    return state.tail;
  };
  const refresh = () => {
    if (!active || !refreshing || !owns()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!active || !refreshing || !owns()) return;
      runInBackground(queue("typing_on").then(refresh));
    }, 4000);
  };
  const first = queue("typing_on").then(result => { onFirst(result); refresh(); return result; });
  return { first, pulse() {
    if (!active || !refreshing || !owns()) return Promise.resolve(null);
    if (timer) clearTimeout(timer);timer=null;
    return queue("typing_on").then(result=>{refresh();return result;});
  }, handoffToMessage() {
    // The response itself clears Instagram's indicator. Do not send typing_off
    // early, or re-enable typing while a delivered collection is appearing.
    refreshing = false;
    if (timer) clearTimeout(timer);
    timer = null;
    // Drain an already dispatched typing request before the photo collection;
    // a late typing response must not arrive after the photos.
    return state.tail.catch(() => null);
  }, abandon() {
    // A newer worker continues the same indicator; stale work must never send typing_off.
    active=false;refreshing=false;if(timer)clearTimeout(timer);timer=null;
    if(owns())typingConversations.delete(key);
    return state.tail.catch(()=>null);
  }, stop() {
    if (!active) return Promise.resolve(null);
    active = false;
    if (timer) clearTimeout(timer);
    timer = null;
    return queue("typing_off").finally(() => { if (owns()) typingConversations.delete(key); });
  } };
}

async function sendInstagramSenderAction(
  igUserId: string,
  recipientId: string,
  accessToken: string,
  action: "typing_on" | "typing_off",
  valid: () => boolean = () => true
) {
  if (!igUserId || !recipientId || !accessToken) return null;

  for (let attempt = 0; attempt < 2 && valid(); attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const response = await fetch(
        `https://graph.instagram.com/${GRAPH_VERSION}/${encodeURIComponent(
          igUserId
        )}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            recipient: { id: recipientId },
            sender_action: action,
          }),
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const payload: any = await response.json().catch(() => null);
        console.warn("[LIVE_DM_SENDER_ACTION_WARN]", {
          action,
          status: response.status,
          error: payload?.error?.message || null,
        });
        // Only retry transient failures while this turn still owns the indicator.
        if (attempt === 0 && (response.status >= 500 || response.status === 429) && valid()) continue;
        return null;
      }

      return await response.json().catch(() => ({}));
    } catch (err) {
      console.warn("[LIVE_DM_SENDER_ACTION_ERROR]", {
        action,
        error: err instanceof Error ? err.message : String(err),
      });
      if (attempt === 0 && valid()) continue;
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
  return null;
}

async function sendInstagramText(
  igUserId: string,
  recipientId: string,
  accessToken: string,
  text: string,
  buttons: InstagramInteractiveButton[] = [],
  quickReplies: InstagramQuickReply[] = []
) {
  const response = await fetch(
    `https://graph.instagram.com/${GRAPH_VERSION}/${encodeURIComponent(
      igUserId
    )}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: instagramButtonMessage(text, buttons, quickReplies) || { text: text.slice(0, 1000) },
      }),
      // Never retry a Send API call: a timeout can follow a successful delivery.
      signal: AbortSignal.timeout(10000),
    }
  );

  const payload: any = await response.json().catch(() => null);
  if (!response.ok) {
    const metaError = classifyInstagramApiError(payload, response.status);
    const err:any = new Error(metaError.message);
    err.metaErrorCode = metaError.code;
    err.metaErrorSubcode = metaError.subcode;
    err.metaErrorType = metaError.type;
    err.requiresInstagramReconnect = metaError.requiresReconnect;
    // Explicit 4xx refusal means Meta did not accept this message.
    // A timeout or 5xx is ambiguous: retain its reserved slot for review.
    err.deliveryRejected = response.status >= 400 && response.status < 500;
    throw err;
  }

  if (!payload?.message_id) throw new Error("Instagram did not confirm message delivery");
  return payload;
}

async function secretsMatch(received: string, expected: string) {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([received, expected].map(value => crypto.subtle.digest("SHA-256", encoder.encode(value))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}

function extractOutgoingMessages(event:any):any[] {
  const items:any[]=[];
  const add=(entry:any,value:any)=>{
    const message=value.message||value;
    const businessId=String(entry.id||""),senderId=String(value.sender?.id||value.from?.id||"");
    const recipientId=String(value.recipient?.id||"");
    const text=asText(message.text||value.text,6000),messageId=String(message.mid||value.mid||"");
    const echo=message.is_echo===true||value.is_echo===true||message.is_self===true||value.is_self===true;
    if(!businessId||!senderId||!recipientId||recipientId===businessId||senderId===recipientId||!text||!messageId)return;
    // Scoped sender aliases are checked again against this business's private
    // runtime record in the database. An arbitrary recipient never selects it.
    let timestamp=Number(value.timestamp||entry.time||Date.now());
    if(timestamp>0&&timestamp<1e12)timestamp*=1000;
    if(!Number.isFinite(timestamp)||timestamp<=0||timestamp>Date.now()+300000)return;
    items.push({businessId,senderId,recipientId,messageId,text,timestamp,echo});
  };
  for(const entry of Array.isArray(event?.entry)?event.entry:[]){
    for(const value of Array.isArray(entry.messaging)?entry.messaging:[])add(entry,value);
    for(const change of Array.isArray(entry.changes)?entry.changes:[])
      if(["messages","message_echoes"].includes(change.field))add(entry,change.value||{});
  }
  const seen=new Set<string>();
  return items.sort((a,b)=>a.timestamp-b.timestamp).filter(item=>{
    const key=item.businessId+":"+item.messageId;if(seen.has(key))return false;seen.add(key);return true;
  });
}

function conversationHistory(context:any):any[] {
  const recent=(Array.isArray(context?.history)?context.history:[]).slice(-memorySettings(context?.memory_settings).recent_limit);
  const anchor=context?.manual_context;
  const messages=anchor?.content&&!recent.some((m:any)=>m.id&&m.id===anchor.id)?[anchor,...recent]:recent;
  const chosen=new Set<number>();let remaining=24000;
  const anchorIndex=anchor?.id?messages.findIndex((m:any)=>m.id===anchor.id):-1;
  // Keep the complete manual context and original transcript order, then fill
  // the remaining bounded budget from the newest turns.
  if(anchorIndex>=0){chosen.add(anchorIndex);remaining-=asText(messages[anchorIndex].content,6000).length;}
  for(let i=messages.length-1;i>=0;i--){
    const message=messages[i];
    if(chosen.has(i)||!message?.content||!["user","assistant"].includes(message.role))continue;
    const content=asText(message.content,6000);if(content.length>remaining)break;
    chosen.add(i);remaining-=content.length;
  }
  return messages.filter((_:any,i:number)=>chosen.has(i)).map((m:any)=>({...m,content:asText(m.content,6000)}));
}


/** Referral-only webhooks carry no customer message and must NEVER trigger a DM. */
async function saveStandaloneAdReferrals(admin:any,event:any) {
  for(const entry of Array.isArray(event?.entry)?event.entry:[]){
    const raw=[...(Array.isArray(entry?.messaging)?entry.messaging:[]).filter((m:any)=>m?.referral&&!m?.message),
      ...(Array.isArray(entry?.changes)?entry.changes:[]).filter((c:any)=>['messaging_referral','messaging_referrals'].includes(c?.field)).map((c:any)=>c.value||{})];
    for(const item of raw){
      const source=normalizeInstagramAdSource(item.referral);
      const senderId=String(item.sender?.id||''),businessId=String(item.recipient?.id||entry.id||'');
      if(!source||!senderId||!businessId||senderId===businessId)continue;
      try{
        const context=await loadTypingRuntimeContext(admin,[String(entry.id||''),businessId]);
        const account=context?.account||{};
        const aliases=[account.ig_user_id,account.ig_scoped_id,account.id,account.user_id,...(account.own_sender_ids||[])].map(String);
        if(!context?.user_id||!aliases.includes(businessId)||aliases.includes(senderId))continue;
        const received_at=new Date(Number(item.timestamp||entry.time||Date.now())).toISOString();
        const {error}=await admin.from('autoreply_documents').upsert({
          user_id:String(context.user_id),collection:'customer_ad_sources',id:businessId+':'+senderId,
          data:{...source,received_at,business_id:businessId}
        },{onConflict:'user_id,collection,id'});
        if(error)console.warn('[AD_SOURCE_STORE_FAILED]',error.code);
      }catch{console.warn('[AD_SOURCE_STORE_FAILED]');}
    }
  }
}

function extractAutomationEvents(event: any): any[] {
  const items: any[] = [];
  const addMessage = (entry: any, value: any) => {
    const message = value.message || value;
    const story = message.reply_to?.story || value.reply_to?.story || value.story;
    const mediaId = String(story?.id || message.reply_to?.story_id || value.reply_to?.story_id || value.story_id || "");
    const images = extractImageAttachments(message);
    const shared = extractInstagramSharedMedia(message);
    const additional = extractInstagramSharedMedia(value === message ? null : value);
    const sharedMediaRefs = [...new Set([...shared.references,...additional.references])].slice(0,8);
    const sharedMediaUnknown = (shared.hasSharedMedia||additional.hasSharedMedia)&&!sharedMediaRefs.length;
    const sharedCaption = extractSharedInstagramMediaContext(message);
    const additionalCaption = extractSharedInstagramMediaContext(value === message ? null : value);
    const sharedMediaContext = {
      caption: sharedCaption.caption || additionalCaption.caption,
      permalink: sharedCaption.permalink || additionalCaption.permalink,
      mediaType: sharedCaption.mediaType || additionalCaption.mediaType,
      hashtags: [...new Set([...sharedCaption.hashtags,...additionalCaption.hashtags])].slice(0,40),
    };
    const adSource = normalizeInstagramAdSource(value.referral || message.referral);
    const postback = value.postback || message.postback || {};
    const quickReply = value.quick_reply || message.quick_reply || {};
    const quickReplyText = quickReply.title ? asText(quickReply.title,120) + (quickReply.payload && quickReply.payload !== quickReply.title ? ' (' + asText(quickReply.payload,500) + ')' : '') : asText(quickReply.payload,6000);
    const postbackText = postback.title ? `${asText(postback.title,120)}${postback.payload && postback.payload !== postback.title ? ` (${asText(postback.payload,500)})` : ''}` : asText(postback.payload,6000);
    const sharedMediaFallback = sharedMediaFallbackMessage(shared.hasSharedMedia||additional.hasSharedMedia,sharedCaption.caption||additionalCaption.caption,images.length>0);
    const rawText = asText(message.text || value.text, 6000);
    const text = (quickReplyText && rawText === asText(quickReply.title,120) ? quickReplyText : rawText) || postbackText || sharedMediaFallback ||
      (Array.isArray(message.attachments)&&message.attachments.some((a:any)=>a?.type==="image") ? "[Customer image unavailable. Ask for a new clear photo or product name.]" : "");
    const buttonSelection = postback.payload ? {
      kind: "postback" as const, title: asText(postback.title || postback.payload, 120), payload: asText(postback.payload, 1000),
    } : quickReply.payload ? {
      kind: "quick_reply" as const, title: asText(quickReply.title || quickReply.payload, 120), payload: asText(quickReply.payload, 1000),
    } : null;
    const senderId = String(value.sender?.id || value.from?.id || "");
    const entryId = String(entry.id || "");
    const recipientId = String(value.recipient?.id || entryId);
    const senderUsername = String(value.from?.username || value.sender?.username || "").trim().toLowerCase();
    if (!text || !senderId || !recipientId || message.is_echo || value.is_echo || message.is_self || value.is_self || senderId === entryId) return;
    const timestamp = Number(value.timestamp || entry.time || Date.now());
    items.push({ entryId, senderId, senderUsername, recipientId, text, timestamp, mediaId, images, adSource,sharedMediaRefs,sharedMediaUnknown,sharedMediaContext,buttonSelection, postId:String(value.referral?.media?.id||message.referral?.media?.id||message.reply_to?.media?.id||sharedMediaRefs[0]||''),
      triggerType: story || mediaId ? "story_reply" : "dm",
      messageId: String(message.mid || value.mid || `dm_${senderId}_${timestamp}_${text}`),
    });
  };
  for (const entry of Array.isArray(event?.entry) ? event.entry : []) {
    for (const value of Array.isArray(entry.messaging) ? entry.messaging : []) addMessage(entry, value);
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      if (change.field === "messages" || change.field === "messaging_postbacks") addMessage(entry, change.value || {});
      if (!["comments", "comment", "live_comments"].includes(change.field)) continue;
      const value = change.value || {};
      const senderId = String(value.from?.id || value.sender?.id || "");
      const commentId = String(value.id || value.comment_id || "");
      const text = asText(value.text, 6000);
      if (!senderId || !commentId || !text || senderId === String(entry.id || "") || value.parent_id) continue;
      items.push({ entryId: String(entry.id || ""), recipientId: String(entry.id || ""), senderId,
        messageId: `comment_${commentId}`, commentId, triggerType: "comment", text,
        timestamp: Number(entry.time || Date.now()), mediaId: String(value.media?.id || value.media_id || ""),
      });
    }
  }
  const seen = new Set<string>();
  const uniqueItems = items.filter(item => !seen.has(item.messageId) && Boolean(seen.add(item.messageId)));
  // Preserve every image from the same sender's Meta webhook batch before
  // independent Inbox writes can race the coalesced AI turn.
  const imagesByConversation = new Map<string, string[]>();
  for (const item of uniqueItems) {
    const key = `${item.entryId}:${item.senderId}:${item.recipientId}`;
    const images = imagesByConversation.get(key) || [];
    images.push(...(item.images || []));
    imagesByConversation.set(key, [...new Set(images)]);
  }
  return uniqueItems.map(item => ({
    ...item,
    batchImages: imagesByConversation.get(`${item.entryId}:${item.senderId}:${item.recipientId}`) || item.images || [],
  }));
}

function matchAutomation(automations: any[], item: any): any | null {
  const matches = automations.filter(auto => {
    if (auto.status !== "active") return false;
    const typeMatches = auto.trigger_type === item.triggerType ||
      (item.triggerType === "dm" && auto.trigger_type === "dm_ai_conversation");
    if (!typeMatches) return false;
    const config = auto.trigger_config || {};
    if (config.media_scope === "specific_media" || config.story_scope === "specific_story" || config.post_scope === "specific_post") {
      if (!config.selected_media_id || String(config.selected_media_id) !== item.mediaId) return false;
    }
    if (config.all_or_keywords !== "keywords") return true;
    const text = item.text.toLocaleLowerCase();
    return (config.keywords || []).some((keyword: any) => String(keyword).trim() && text.includes(String(keyword).trim().toLocaleLowerCase()));
  });
  // An explicit keyword/static DM rule takes priority over the AI catch-all.
  matches.sort((a, b) => Number(a.trigger_type === "dm_ai_conversation") - Number(b.trigger_type === "dm_ai_conversation") ||
    Number(b.trigger_config?.media_scope === "specific_media") - Number(a.trigger_config?.media_scope === "specific_media") ||
    Number(b.trigger_config?.all_or_keywords === "keywords") - Number(a.trigger_config?.all_or_keywords === "keywords"));
  return matches[0] || null;
}

async function metaWrite(path: string, accessToken: string, body: any) {
  const response = await fetch(`https://graph.instagram.com/${GRAPH_VERSION}/${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  const payload: any = await response.json().catch(() => null);
  if (!response.ok) {
    const metaError = classifyInstagramApiError(payload, response.status);
    const err:any = new Error(metaError.message);
    err.metaErrorCode = metaError.code;
    err.metaErrorSubcode = metaError.subcode;
    err.metaErrorType = metaError.type;
    err.requiresInstagramReconnect = metaError.requiresReconnect;
    err.deliveryRejected = response.status >= 400 && response.status < 500;
    throw err;
  }
  return payload;
}

async function saveContactTags(admin: any, workspaceId: string, senderId: string, tags: string[]) {
  const { data, error: readError } = await admin.from("autoreply_documents").select("data").eq("user_id", workspaceId)
    .eq("collection", "contacts").eq("id", senderId).maybeSingle();
  if (readError) throw new Error("Could not load contact tags");
  const { error } = await admin.from("autoreply_documents").upsert({ user_id: workspaceId, collection: "contacts", id: senderId,
    data: { ...(data?.data || {}), ig_user_id: senderId, tags: [...new Set([...(data?.data?.tags || []), ...tags.filter(Boolean)])] },
  }, { onConflict: "user_id,collection,id" });
  if (error) throw new Error("Could not save the contact tag");
}

async function executeStaticActions(admin: any, workspaceId: string, item: any, automation: any, account: any) {
  const deliveries: any[] = [];
  const actions = automation.actions || [];
  let intentionalDelayMs = 0;
  const supported = new Set(["add_delay", "send_dm", "reply_comment", "add_tag", "auto_like_comment"]);
  if (actions.some((a: any) => !supported.has(a.type))) {
    return { ok: false, sent: false, reason: "unsupported_automation_action" };
  }
  const delay = actions.filter((a: any) => a.type === "add_delay").reduce((sum: number, a: any) => sum + Number(a.delay_seconds || 0), 0);
  if (!Number.isFinite(delay) || delay < 0 || delay > 20) return { ok: false, sent: false, reason: "configured_delay_exceeds_20_seconds" };
  let unresolvedDeliveryKey="";
  try {
    if (delay) {
      intentionalDelayMs = delay * 1000;
      await new Promise(resolve => setTimeout(resolve, intentionalDelayMs));
    }
    // Send the private reply first. A public "Sent you a DM" is only posted
    // after Instagram has confirmed that the private message was accepted.
    const ordered = [...actions].sort((a, b) => Number(b.type === "send_dm") - Number(a.type === "send_dm"));
    for (const [index,action] of ordered.entries()) {
      if (action.type === "send_dm") {
        let text = asText(action.message_text, 1000);
        const links = (action.buttons || []).filter((b: any) => /^https?:\/\//.test(String(b.url || "")))
          .map((b: any) => `${b.label}: ${b.url}`).join("\n");
        if (links) text = asText(`${text}\n${links}`, 1000);
        const catalog=action.catalog_id ? await loadSendableCatalog(admin,workspaceId,String(action.catalog_id)) : null;
        if(catalog && item.triggerType === "comment") throw new Error("Catalogs are available for DM replies");
        if (!text && !catalog) continue;
        if(catalog) text=`[Catalog: ${catalog.name}]`;
        const deliveryKey=`standard:${item.messageId||item.commentId||item.senderId}:${automation.id}:${index}:${action.type}`;
        const slot=await reserveDeliveryQuota(admin,workspaceId,deliveryKey,false,String(automation.id),item.senderId);
        if(slot.allowed) unresolvedDeliveryKey=deliveryKey;
        if(!slot.allowed) return {ok:false,sent:deliveries.length>0,reason:slot.reason||"monthly_standard_limit_reached",deliveries};
        const recipient = item.triggerType === "comment" ? { comment_id: item.commentId } : { id: item.senderId };
        const multipartCatalog=catalog&&catalogDeliveryStyle(catalog.delivery_style)!=='cards';
        const payload = catalog ? await sendInstagramCatalog(account.ig_user_id,item.senderId,account.access_token,catalog,{admin,workspaceId,key:deliveryKey,onPart:(part,result,index)=>{if(!multipartCatalog)return;if(index===0){runInBackground(finishDeliveryQuota(admin,workspaceId,deliveryKey,true));unresolvedDeliveryKey="";}runInBackground(markOutboundClaim(admin,workspaceId,String(result.message_id)));runInBackground(persistOutboundMessage(admin,workspaceId,item,{username:item.senderId,avatar_url:""},automation,part.text,String(result.message_id),part.catalog));}}) : await metaWrite(`${encodeURIComponent(account.ig_user_id)}/messages`, account.access_token, { recipient, message: { text } });
        if (!payload?.message_id) throw new Error("Instagram did not confirm private message delivery");
        deliveries.push({ type: "send_dm", id: String(payload.message_id), text });
        // Reserved in the database before the Meta API call; confirmation only
        // changes the reservation state, never grants a second allowance.
        if(!multipartCatalog)runInBackground(finishDeliveryQuota(admin,workspaceId,deliveryKey,true));
        unresolvedDeliveryKey="";
        runInBackground(markOutboundClaim(admin, workspaceId, String(payload.message_id)));
        if(!multipartCatalog)runInBackground(persistOutboundMessage(admin, workspaceId, item, { username: item.senderId, avatar_url: "" }, automation, text, String(payload.message_id), catalog));
      }
      if (action.type === "reply_comment" && item.triggerType === "comment" && action.comment_reply_text) {
        const deliveryKey=`standard:${item.messageId||item.commentId||item.senderId}:${automation.id}:${index}:${action.type}`;
        const slot=await reserveDeliveryQuota(admin,workspaceId,deliveryKey,false,String(automation.id),item.senderId);
        if(slot.allowed) unresolvedDeliveryKey=deliveryKey;
        if(!slot.allowed) return {ok:false,sent:deliveries.length>0,reason:slot.reason||"monthly_standard_limit_reached",deliveries};
        const payload = await metaWrite(`${encodeURIComponent(item.commentId)}/replies`, account.access_token, { message: asText(action.comment_reply_text, 1000) });
        if (!payload?.id) throw new Error("Instagram did not confirm comment reply");
        deliveries.push({ type: "reply_comment", id: String(payload.id) });
        runInBackground(finishDeliveryQuota(admin,workspaceId,deliveryKey,true));
        unresolvedDeliveryKey="";
      }
      if (action.type === "add_tag" && action.tag_name) {
        await saveContactTags(admin, workspaceId, item.senderId, [action.tag_name]);
      }
    }
    if (!deliveries.length) return { ok: false, sent: false, reason: "no_reply_action", intentional_delay_ms: intentionalDelayMs };
    runInBackground(updateAutomationStats(admin, workspaceId, automation));
    return { ok: true, sent: true, deliveries, intentional_delay_ms: intentionalDelayMs,
      skipped_actions: actions.filter((a: any) => a.type === "auto_like_comment").map((a: any) => a.type) };
  } catch (error:any) {
    if(error?.deliveryRejected && unresolvedDeliveryKey) {
      await finishDeliveryQuota(admin,workspaceId,unresolvedDeliveryKey,false);
    }
    return { ok: false, sent: deliveries.length > 0, deliveries, reason: "automation_action_failed",
      error: error instanceof Error ? error.message : String(error), intentional_delay_ms: intentionalDelayMs };
  }
}

Deno.serve(async (req: Request) => {
  const edgeReceivedAt = Date.now();
  const verificationStart = performance.now();
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = String(url.searchParams.get("hub.mode") || "");
    const token = String(url.searchParams.get("hub.verify_token") || "");
    const challenge = String(url.searchParams.get("hub.challenge") || "");
    const configuredVerifyToken = cleanToken(
      Deno.env.get("WEBHOOK_VERIFY_TOKEN")
    );
    // Compatibility fallback for the existing Meta webhook token already used
    // by this project. The verify token only protects the GET handshake; POST
    // webhook authenticity is still enforced with the Meta app-secret HMAC.
    const acceptedVerifyTokens = new Set(
      [configuredVerifyToken, "nazha12"].filter(Boolean)
    );

    if (
      mode === "subscribe" &&
      token &&
      acceptedVerifyTokens.has(token)
    ) {
      return new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if (mode === "subscribe") {
      console.warn("[DIRECT_META_VERIFY_FAILED]", {
        tokenLength: token.length,
        configured: Boolean(configuredVerifyToken),
        challengePresent: Boolean(challenge),
      });
      return new Response("Forbidden", {
        status: 403,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if (url.searchParams.get("check") === "runtime") {
      try {
        const { data, error } = await getAdminClient().rpc("autoreply_prepare_automation_event", {
          p_candidates: [], p_message_id: "", p_sender_id: "",
        });
        if (error || !data?.runtime_ready) throw new Error("Automation preparation unavailable");
        return reply(200, { ok: true, quotaReady: true, engineVersion: "2026-10-07-catalog-carousel" });
      } catch {
        return reply(503, { ok: false, quotaReady: false });
      }
    }
    return reply(200, {
      ok: true,
      directMetaWebhookReady: Boolean(
        acceptedVerifyTokens.size &&
          cleanToken(Deno.env.get("INSTAGRAM_APP_SECRET"))
      ),
      verifyTokenConfigured: Boolean(configuredVerifyToken),
      openaiConfigured: Boolean(cleanToken(Deno.env.get("OPENAI_API_KEY"))),
      model: DM_AI_MODEL,
    });
  }

  if (req.method !== "POST") {
    return reply(405, { ok: false, error: "Method Not Allowed" });
  }

  const rawBody = await req.text();

  let payload: any;
  try {
    payload = JSON.parse(rawBody || "{}");
  } catch {
    return reply(400, { ok: false, error: "Invalid JSON" });
  }

  const metaSignature = cleanToken(
    req.headers.get("x-hub-signature-256")
  );

  let event: any;
  let openaiKey = "";
  let relayReceivedAt = 0;

  if (metaSignature) {
    const appSecret = cleanToken(Deno.env.get("INSTAGRAM_APP_SECRET"));

    if (!appSecret) {
      return reply(503, {
        ok: false,
        error: "INSTAGRAM_APP_SECRET is not configured for direct webhook mode",
      });
    }

    const signatureOk = await verifyMetaHmac(
      rawBody,
      metaSignature,
      appSecret
    );

    if (!signatureOk) {
      return reply(403, { ok: false, error: "Invalid Meta signature" });
    }

    // Direct architecture: Meta -> Supabase Edge -> Instagram/OpenAI.
    event = payload;
    openaiKey = cleanToken(Deno.env.get("OPENAI_API_KEY"));
  } else {
    const relaySecret = cleanToken(Deno.env.get("INSTAGRAM_APP_SECRET"));
    if (!relaySecret || !payload?.metaAppSecret || !(await secretsMatch(String(payload.metaAppSecret), relaySecret))) {
      return reply(403, { ok: false, error: "Invalid relay authentication" });
    }
    // Backward-compatible architecture used by the current Vercel webhook.
    event = payload?.event;
    relayReceivedAt = Number(payload?.relayReceivedAt || 0);
    openaiKey = cleanToken(
      payload?.openaiKey || Deno.env.get("OPENAI_API_KEY")
    );
  }

  const verificationMs = Math.round(performance.now() - verificationStart);

  // If OpenAI is unavailable, the configured fallback message is still sent.
  const admin = getAdminClient();
  let outgoingSaved=0;
  // Save signed outgoing echoes before handling customer messages in the same
  // batch. Never feed them to the AI, typing indicator, quota or pause controls.
  for(const item of extractOutgoingMessages(event)){
    const {data,error}=await admin.rpc("autoreply_record_instagram_outbound",{
      p_business_id:item.businessId,p_sender_id:item.senderId,p_recipient_id:item.recipientId,
      p_message_id:item.messageId,p_text:item.text,p_timestamp:new Date(item.timestamp).toISOString(),p_is_echo:item.echo,
    });
    if(error)return reply(503,{ok:false,error:"Outgoing conversation context could not be saved"});
    if(data?.recorded) {
      outgoingSaved++;
      runInBackground(admin.rpc("autoreply_dispatch_memory_worker"));
      if (!data.duplicate && data.workspace_id) runInBackground((async () => {
        const {data: connection} = await admin.from("autoreply_instagram_tokens").select("account").eq("user_id",data.workspace_id).maybeSingle();
        if (!connection?.account?.access_token) return;
        const profile = await getSenderProfile(item.recipientId, connection.account.access_token, String(connection.account.ig_user_id || ''));
        if (/^\d+$/.test(profile.username)) return;
        const {error: enrichmentError} = await admin.rpc("autoreply_refresh_instagram_profile", {
          p_workspace:data.workspace_id,p_sender:item.recipientId,p_profile:{username:profile.username,avatar_url:profile.avatar_cache||profile.avatar_url,avatar_source_url:profile.avatar_url},
        });
        if (enrichmentError) console.warn("[OUTBOUND_CONTACT_ENRICH_FAILED]", enrichmentError.code);
      })());
    }
  }
  await saveStandaloneAdReferrals(admin,event);
  const messages = extractAutomationEvents(event);
  if (!messages.length) {
    return reply(200, { ok: true, processed: 0, outgoingSaved, reason: "no_automation_events" });
  }

  const results: any[] = [];
  const preparedDm=new Map<any,{context:any;turn:DmTurn|null;error?:boolean;earlyTyping?:{session:ReturnType<typeof createTypingSession>;startedAt:number;ackAt?:number;accepted?:boolean}}>();
  // Register every DM in this payload before processing any reply. Other webhook
  // workers register against the same database revision, never isolate memory.
  for(const item of messages){
   if(item.triggerType!=='dm')continue;
   let earlyTyping:{session:ReturnType<typeof createTypingSession>;startedAt:number;ackAt?:number;accepted?:boolean}|undefined;
   try{
    const context=await loadDmContext(admin,[item.entryId||item.recipientId],item.messageId,'',item.senderId,true);
    const automation=context?.campaign_automation?.status==='active'?context.campaign_automation:matchAutomation(context?.automations||[],item);
    const account=context?.account||{},business=String(account.ig_user_id||''),aliases=[business,account.ig_scoped_id,account.id,account.user_id,...(account.own_sender_ids||[])].map(String);
    const eligible=context?.user_id&&context.message_state==='new'&&automation?.trigger_type==='dm_ai_conversation'&&automation.status==='active'&&!context.thread_human_handoff&&!context.thread_ai_paused&&aliases.includes(item.entryId||item.recipientId)&&aliases.includes(item.recipientId)&&!aliases.includes(item.senderId)&&(!item.senderUsername||item.senderUsername!==String(account.username||'').toLowerCase())&&
      (context.quota?.unlimited===true||Number(context.quota?.aiUsed)<Number(context.quota?.aiLimit));
    // Show typing immediately after verified DM eligibility, in parallel with
    // durable turn registration. Only the latest session owns the indicator.
    if(eligible&&business&&item.senderId&&cleanToken(account.access_token)){
     const token=cleanToken(account.access_token),startedAt=performance.now();
     earlyTyping={session:null as any,startedAt,accepted:false};
     const tracker=earlyTyping;
     tracker.session=createTypingSession(business+':'+item.senderId,
      (action,valid)=>sendInstagramSenderAction(business,item.senderId,token,action,valid),
      result=>{tracker.accepted=result!==null;tracker.ackAt=performance.now();});
     runInBackground(tracker.session.first);
    }
    const turn=eligible?await registerDmTurn(admin,String(context.user_id),item.senderId,item.messageId):null;
    if(eligible&&!turn&&earlyTyping){runInBackground(earlyTyping.session.abandon());earlyTyping=undefined;}
    preparedDm.set(item,{context,turn,earlyTyping});
   }catch{
    if(earlyTyping)runInBackground(earlyTyping.session.abandon());
    preparedDm.set(item,{context:null,turn:null,error:true});
   }
  }

  for (const item of messages) {
    const totalStart = performance.now();
    const isGreeting = isConversationalGreeting(item.text);
    const instantReply = getInstantFastReply(item.text);
    const businessId = String(item.entryId || item.recipientId || "");
    const incomingTextKey = normalizeReplyCacheKey(item.text);
    const contextStart = performance.now();
    let context: any = null;
    let contextSource = "supabase_prepare_automation_event";
    let typingOnDispatchedMs: number | null = null;
    let typingContextSource: "edge_memory" | "supabase_runtime_context" | "full_context" | null = null;
    let typingAckMs: number | null = null;
    let typingApiMs: number | null = null;
    let typingAccepted = false;
    const batchWaitMs = Math.max(0, Date.now() - edgeReceivedAt - verificationMs);
    const metaIngressMs = Math.max(0, edgeReceivedAt - Number(item.timestamp || edgeReceivedAt));
    let typingStarted = false;
    let typingTask: Promise<any> = Promise.resolve(null);
    let typingSession: ReturnType<typeof createTypingSession> | null = null;
    const dmTurn=preparedDm.get(item)?.turn||null;
    const earlyTyping=preparedDm.get(item)?.earlyTyping;
    if(earlyTyping){
      typingStarted=true;
      typingSession=earlyTyping.session;
      typingTask=typingSession.first;
      typingContextSource='full_context';
      typingOnDispatchedMs=0; // dispatched before this per-message timer began
      runInBackground(typingTask.then(()=>{
        typingAccepted=earlyTyping.accepted===true;
        typingAckMs=typeof earlyTyping.ackAt==='number'?Math.max(0,Math.round(earlyTyping.ackAt-totalStart)):null;
        typingApiMs=typeof earlyTyping.ackAt==='number'?Math.round(earlyTyping.ackAt-earlyTyping.startedAt):null;
      }));
    }
    const abandonTyping=()=>{typingStopRequested=true;if(typingSession)runInBackground(typingSession.abandon());};

    const startTyping = (runtime: any, source: "edge_memory" | "supabase_runtime_context" | "full_context") => {
      if (typingStarted) return;

      // Never show Instagram's typing indicator unless an ACTIVE DM AI
      // Conversation automation has actually been resolved for this workspace.
      // A connected account/runtime context alone is not enough.
      const runtimeAutomation = runtime?.automation || null;
      const isActiveDmAiAutomation =
        runtimeAutomation?.trigger_type === "dm_ai_conversation" &&
        runtimeAutomation?.status === "active";
      if (!isActiveDmAiAutomation) return;

      const account = runtime?.account || null;
      const typingIgUserId = String(
        account?.ig_user_id || item.entryId || item.recipientId || ""
      );
      const typingAccessToken = cleanToken(account?.access_token);

      if (!typingIgUserId || !typingAccessToken || !item.senderId) return;

      typingStarted = true;
      typingContextSource = source;
      typingOnDispatchedMs = Math.round(performance.now() - totalStart);

      const typingStart = performance.now();
      typingSession = createTypingSession(`${typingIgUserId}:${item.senderId}`,
        (action, valid) => sendInstagramSenderAction(typingIgUserId, item.senderId, typingAccessToken, action, valid), result => {
        typingApiMs = Math.round(performance.now() - typingStart);
        typingAccepted = result !== null;
        if (typingAccepted) typingAckMs = Math.round(performance.now() - totalStart);
      });
      typingTask = typingSession.first;
      runInBackground(typingTask);
    };

    let typingStopRequested = false;
    const stopTyping = () => {
      if (!typingStarted || typingStopRequested) return;
      typingStopRequested = true;
      // Called after confirmed delivery or failure. The session suppresses stale
      // cleanup, serializes pending on/off, and cancels all refresh/retry work.
      if(typingSession){const session=typingSession;
        runInBackground(dmTurn?observeDmTurn(admin,dmTurn).then(state=>state.latest?session.stop():session.abandon()).catch(()=>session.abandon()):session.stop());
      }
    };

    try {
      const prepared=preparedDm.get(item);if(prepared?.error)throw Error('DM preparation failed');
      context=prepared?prepared.context:await loadDmContext(admin,[item.entryId||item.recipientId],item.messageId,'',item.senderId,true);
    } catch {
      results.push({ messageId: item.messageId, ok: false, reason: "context_lookup_failed" });
      continue;
    }

    const contextMs = Math.round(performance.now() - contextStart);

    if (!context?.user_id || !context?.account?.access_token) {
      console.warn("[LIVE_DM_ACCOUNT_UNRESOLVED]", { entryId: item.entryId, recipientId: item.recipientId });
      results.push({
        messageId: item.messageId,
        ok: false,
        reason: "connected_account_not_found",
        contextMs,
        totalMs: Math.round(performance.now() - totalStart),
      });
      continue;
    }

    const workspaceId = String(context.user_id);
    const account = context.account;
    const igUserId = String(
      account?.ig_user_id ||
        item.entryId ||
        item.recipientId
    );
    const businessAliases = [igUserId, account.ig_scoped_id, account.id, account.user_id, ...(account.own_sender_ids || [])].map(String);
    if (item.entryId && !businessAliases.includes(item.entryId)) {
      results.push({ messageId: item.messageId, ok: true, ignored: true, reason: "foreign_business_entry" });
      continue;
    }
    const accessToken = cleanToken(account?.access_token);
    const messageState = String(context?.message_state || "new");

    if (messageState === "outbound_echo") {
      console.log("[LIVE_DM_OUTBOUND_ECHO_IGNORED]", {
        messageId: item.messageId,
        senderId: item.senderId,
      });
      results.push({
        messageId: item.messageId,
        ok: true,
        ignored: true,
        reason: "outbound_echo",
        totalMs: Math.round(performance.now() - totalStart),
      });
      continue;
    }

    if (messageState === "duplicate") {
      results.push({
        messageId: item.messageId,
        ok: true,
        duplicate: true,
        totalMs: Math.round(performance.now() - totalStart),
      });
      continue;
    }

    // Meta can emit an outgoing event with a different scoped sender ID and
    // without is_echo. Accept only events addressed to this business; never
    // suppress a real customer's message just because its text matches a reply.
    const ownSenderIds = Array.isArray(account.own_sender_ids) ? account.own_sender_ids.map(String) : [];
    if (businessAliases.includes(item.senderId) || ownSenderIds.includes(item.senderId) ||
        (item.senderUsername && item.senderUsername === String(account.username || "").toLowerCase()) ||
        (item.triggerType !== "comment" && !businessAliases.includes(item.recipientId))) {
      results.push({ messageId: item.messageId, ok: true, ignored: true, reason: "outgoing_message" });
      continue;
    }

    // A separate signed messaging_referral event can precede the actual DM.
    // Attach only a recent source for this exact connected account and sender.
    if(item.triggerType==="dm" && !item.adSource){
      const {data:sourceRow,error:sourceError}=await admin.from("autoreply_documents").select("data")
        .eq("user_id",workspaceId).eq("collection","customer_ad_sources")
        .eq("id",igUserId+":"+item.senderId).maybeSingle();
      if(!sourceError&&sourceRow?.data&&Date.now()-Date.parse(sourceRow.data.received_at)<7*86400000){
        item.adSource=normalizeInstagramAdSource(sourceRow.data);
      }
    }

    // The RPC has already durably claimed this event. Inbox/contact writes must
    // not delay typing or AI. Keep persistence alive for ignored events too, and
    // require successful inbound persistence before any customer-facing reply.
    const inboundSaveStart = performance.now();
    let inboundSaveMs = 0;
    let senderProfile = { username:item.senderId, avatar_url:"" };
    const inboundSaved = persistInboundMessage(admin, workspaceId, item,
      { username: item.senderId, avatar_url: "" }).then(() => true, () => false)
      .then(saved => {
        inboundSaveMs = Math.round(performance.now() - inboundSaveStart);
        if(saved)runInBackground(admin.rpc("autoreply_dispatch_memory_worker"));
        if (!saved) {
          if(dmTurn)runInBackground(dropUnstoredDmInput(admin,dmTurn,item.messageId));
          stopTyping();
          runInBackground(logEvent(admin, workspaceId, item.messageId, {
            status: "failed", reason: "inbox_save_failed", sender_id: item.senderId, inbound_save_ms: inboundSaveMs,
          }));
        }
        return saved;
      });
    runInBackground(inboundSaved);
    runInBackground((async () => {
      // Serialize enrichment after the base write to avoid overwriting it.
      if (!await inboundSaved) return;
      senderProfile = await getSenderProfile(item.senderId, accessToken, igUserId);
      await persistInboundMessage(admin, workspaceId, item, senderProfile, false);
    })());

    // The service-only RPC returns a single fresh snapshot. No additional
    // network reads stand between the durable claim and starting typing/AI.
    const eligibilityMs = 0, rulesMs = 0, quotaMs = 0;
    let automation = item.triggerType === "dm" && context.campaign_automation?.status === "active" ? context.campaign_automation : matchAutomation(context.automations || [], item);
    if (context.thread_human_handoff === true || context.thread_ai_paused === true) automation = null;
    context.automation = automation;
    let customerScan:Promise<any>=Promise.resolve(null);

    // Keep non-AI/ignored events ordered within this batch, including their
    // contact updates. Only an eligible AI turn benefits from parallel storage.
    const canStartAi = automation?.trigger_type === "dm_ai_conversation" &&
      context.quota && (context.quota.unlimited === true || context.quota.aiUsed < context.quota.aiLimit);
    if(!canStartAi&&automation?.trigger_type==='dm_ai_conversation')runInBackground(captureCustomerData(admin,workspaceId,automation,item,openaiKey,account,conversationHistory(context),inboundSaved,context.memory_identity));
    if (!canStartAi && !await inboundSaved) {
      results.push({ messageId: item.messageId, ok: false, reason: "inbox_save_failed" });
      continue;
    }

    if (!automation) {
      runInBackground(
        logEvent(admin, workspaceId, item.messageId || crypto.randomUUID(), {
          status: "ignored",
          trigger_type: item.triggerType,
          sender_id: item.senderId,
          incoming_text: item.text,
          reason: context.thread_human_handoff === true ? "human_handoff" : context.thread_ai_paused === true ? "thread_ai_paused" : "No matching active automation",
          context_ms: contextMs,
        })
      );
      results.push({
        messageId: item.messageId,
        ok: true,
        ignored: true,
        reason: "no_matching_automation",
        totalMs: Math.round(performance.now() - totalStart),
      });
      continue;
    }

    if (!context.quota) {
      runInBackground(logEvent(admin, workspaceId, item.messageId || crypto.randomUUID(), {
        status: "failed", reason: "quota_check_failed", sender_id: item.senderId,
      }));
      results.push({ messageId: item.messageId, ok: false, reason: "quota_check_failed" });
      continue;
    }
    const quota = context.quota;
    if (quota.unlimited !== true && automation.trigger_type !== "dm_ai_conversation" && quota.normalUsed >= quota.normalLimit) {
      runInBackground(logEvent(admin, workspaceId, item.messageId, {status:"ignored", reason:"monthly_standard_limit_reached", sender_id:item.senderId, incoming_text:item.text, trigger_type:item.triggerType}));
      results.push({ messageId:item.messageId, ok:true, ignored:true, reason:"monthly_standard_limit_reached" });
      continue;
    }
    if (quota.unlimited !== true && automation.trigger_type === "dm_ai_conversation" && quota.aiUsed >= quota.aiLimit) {
      await requestHumanHandoff(admin,workspaceId,item,automation,{reason:"ai_limit_reached",summary:"AI reply allowance reached. A human must continue this conversation."},context.thread_control_version);
      runInBackground(logEvent(admin, workspaceId, item.messageId, {status:"ignored", reason:"monthly_ai_limit_reached", sender_id:item.senderId, incoming_text:item.text, trigger_type:item.triggerType}));
      results.push({ messageId:item.messageId, ok:true, ignored:true, reason:"monthly_ai_limit_reached" });
      continue;
    }

    if (automation.trigger_type !== "dm_ai_conversation") {
      const actionStart = performance.now();
      const outcome = await executeStaticActions(admin, workspaceId, item, automation, account);
      runInBackground(logEvent(admin, workspaceId, item.messageId, {
        ...outcome, status: outcome.ok ? "sent" : "failed", trigger_type: item.triggerType,
        sender_id: item.senderId, incoming_text: item.text,
        reply_text: (automation.actions || []).find((action:any)=>action.type === "send_dm")?.message_text || "",
        automation_id: automation.id, automation_name: automation.name,
        context_ms: contextMs, action_ms: Math.round(performance.now() - actionStart),
        total_ms: Math.round(performance.now() - totalStart),
      }));
      results.push({ messageId: item.messageId, ...outcome, totalMs: Math.round(performance.now() - totalStart) });
      continue;
    }
    const extraDelay = (automation.actions || []).filter((a: any) => a.type === "add_delay")
      .reduce((sum: number, a: any) => sum + Number(a.delay_seconds || 0), 0);
    if (!Number.isFinite(extraDelay) || extraDelay < 0 || extraDelay > 20) {
      await inboundSaved;
      runInBackground(logEvent(admin, workspaceId, item.messageId, { status: "failed", reason: "configured_delay_exceeds_20_seconds", sender_id: item.senderId }));
      results.push({ messageId: item.messageId, ok: false, reason: "configured_delay_exceeds_20_seconds" });
      continue;
    }
    startTyping(context, "full_context");
    if (extraDelay) await new Promise(resolve => setTimeout(resolve, extraDelay * 1000));
    if(dmTurn){
      if(!await waitForDmTurn(admin,dmTurn)){await inboundSaved;abandonTyping();results.push({messageId:item.messageId,ok:true,ignored:true,reason:'superseded_customer_turn'});continue;}
      const {data:fresh,error}=await admin.rpc('autoreply_conversation_context',{p_workspace:workspaceId,p_sender:item.senderId,p_exclude_message:item.messageId});
      if(error)throw Error('Latest customer context unavailable');
      context={...context,...fresh};
    }
    customerScan=captureCustomerData(admin,workspaceId,automation,item,openaiKey,account,conversationHistory(context),inboundSaved,context.memory_identity,dmTurn?.pending_ids||[]);
    runInBackground(customerScan);

    const aiAction = (automation?.actions || []).find(
      (a: any) => a?.type === "ai_chatbot"
    );
    const fallbackAction = (automation?.actions || []).find(
      (a: any) => a?.type === "send_dm"
    );

    const scannedCustomerFacts=await customerScan;
    if(dmTurn&&!(await observeDmTurn(admin,dmTurn)).latest){abandonTyping();results.push({messageId:item.messageId,ok:true,ignored:true,reason:'superseded_customer_turn'});continue;}
    const replySettings = aiAction?.ai_reply_settings && typeof aiAction.ai_reply_settings === 'object'
      ? aiAction.ai_reply_settings
      : null;
    const initialPromptContext = prepareInstagramPromptContext(aiAction?.ai_system_instruction, senderProfile.username, { replySettings });
    const legacyButtonGroups = extractConfiguredInstagramButtonGroups(initialPromptContext.ownerPrompt);
    const storedButtonGroups = Array.isArray(aiAction?.ai_button_groups) ? aiAction.ai_button_groups : legacyButtonGroups;
    const promptContext = prepareInstagramPromptContext(aiAction?.ai_system_instruction, senderProfile.username, {
      replySettings,
      buttonGroups: storedButtonGroups,
    });
    const baseSystemPrompt = promptContext.baseSystemPrompt;
    const buttonRequested = customerRequestsInstagramButtons(item.text);
    const configuredButtonGroups = extractConfiguredInstagramButtonGroups(baseSystemPrompt);
    const priorConversation = conversationHistory(context);
    const hasPriorConversation = priorConversation.length > 0;
    const pendingField = pendingCustomerField(priorConversation);
    const globalButtonsDisabled = promptDisablesInteractiveButtons(baseSystemPrompt);
    const contextualButtonsDisabled = promptRestrictsInteractiveButtonsForContext(baseSystemPrompt, {
      message: item.text, firstTurn: !hasPriorConversation, pendingField,
    });
    const buttonsDisabled = globalButtonsDisabled || contextualButtonsDisabled;
    // A configured menu or explicit owner rule can activate buttons, but a global
    // prohibition or a matching turn-specific restriction always wins.
    const buttonRequired = (configuredButtonGroups.length > 0 || promptRequiresInteractiveButtons(baseSystemPrompt)) && !buttonsDisabled;
    const buttonPermission = !buttonsDisabled && (
      configuredButtonGroups.length > 0 ||
      promptAllowsInteractiveButtons(baseSystemPrompt) ||
      buttonRequested
    );
    const systemPrompt = promptContext.buildRuntimePrompt({
      buttonsEnabled: buttonPermission,
      buttonGroups: buttonPermission ? configuredButtonGroups : [],
      pendingField,
      automatedReplyCount: Number(context.thread_automated_reply_count || 0),
      selectedButton: item.buttonSelection || null,
    });
    if (Deno.env.get("DM_PROMPT_DEBUG") === "true") {
      console.info("[DM_PROMPT_DIAGNOSTICS]", safePromptDiagnostics(promptContext, systemPrompt));
    }
    const model = DM_AI_MODEL;

    let selectedCatalog:any=null;
    let sendCatalog=false;
    let catalogWarning="";
    let responseText = "";
    let responseButtons: InstagramInteractiveButton[] = [];
    let responseQuickReplies: InstagramQuickReply[] = [];
    let responseButtonGroupId = "";
    let humanHandoff:{reason:string;summary:string}|null=null;
    let aiError = "";
    let aiMs = 0;
    const replyUsage:any={input_tokens:0,output_tokens:0,cached_input_tokens:0,calls:0,usage_available:false,provider_ms:0};
    const history: any[] = priorConversation;
    const historyMs = 0;
    let fastPath: string | null = null;
    const sharedReplyAllowed = false;
    const cachedReply = sharedReplyAllowed ? asText(context?.cached_reply, 1000) : "";


    // Configured groups are selected by the same reply-generation call that
    // writes the customer-facing response. The marker is resolved against the
    // server-validated owner configuration below; no separate classifier call.
    const hasWelcomeButtonGroup = configuredButtonGroups.some((group:any) =>
      /(?:first\s+turn|welcome|greeting|स्वागत|पहला\s+संदेश)/iu.test(String(group.when || ""))
    );
    const deterministicWelcome = resolveDeterministicWelcomeReply(promptContext.ownerPrompt, {
      isGreeting,
      hasPriorConversation,
      hasWelcomeButtonGroup,
      buttonRequested,
    });
    if (deterministicWelcome) {
      responseText = deterministicWelcome;
      fastPath = "owner_configured_welcome";
      console.log("[LIVE_DM_FAST_PATH]", { type: fastPath });
    } else if (instantReply && !buttonRequired && !buttonRequested) {
      responseText = instantReply;
      fastPath = "greeting";
      console.log("[LIVE_DM_FAST_PATH]", {
        type: fastPath,
        messageId: item.messageId,
      });
    } else if (cachedReply) {
      responseText = cachedReply;
      fastPath = "supabase_reply_cache";
      console.log("[LIVE_DM_FAST_PATH]", {
        type: fastPath,
        messageId: item.messageId,
      });
    } else {
      const aiStart = performance.now();

      try {
        let turnImages:string[]=item.batchImages||item.images||[];
        if(dmTurn&&dmTurn.pending_ids.length>1){
          const {data:batch,error}=await admin.from('autoreply_documents').select('id,data').eq('user_id',workspaceId).eq('collection','inbox_messages').eq('data->>direction','in').in('id',dmTurn.pending_ids).order('message_time',{ascending:true});
          if(error)throw Error('Customer image batch unavailable');
          turnImages=[...new Set<string>([...(batch||[]).flatMap((row:any)=>row.data?.image_urls||[]),...turnImages])];
        }
        // Catalog retrieval and independent image preparation run concurrently.
        // Neither result depends on the other, and both are required before generation.
        const [catalogResult,preparedTurnImages]=await Promise.all([
          (async()=>{
            try{
              const catalog=aiAction?.catalog_id
                ? await loadCatalog(admin,workspaceId,String(aiAction.catalog_id))
                : await loadWorkspaceCatalogs(admin,workspaceId);
              return {catalog,warning:''};
            }catch(error:any){
              console.warn('[CATALOG_UNAVAILABLE]',{workspaceId,automationId:automation.id});
              return {catalog:null,warning:error?.message||'Catalog is unavailable.'};
            }
          })(),
          turnImages.length<=5?Promise.all(turnImages.map(imageForVision)):Promise.resolve(turnImages),
        ]);
        selectedCatalog=catalogResult.catalog;
        catalogWarning=catalogResult.warning;
        // Screenshot recognition uses actual CDN bytes, not an expiring signed URL.
        turnImages=preparedTurnImages;
        let previousCustomerImages:string[]=[];
        if(selectedCatalog&&/^\s*[0-9०-९]{1,2}\s*$/u.test(item.text)){
          const {data:priorImages,error:priorError}=await admin.from('autoreply_documents').select('data')
            .eq('user_id',workspaceId).eq('collection','inbox_messages')
            .eq('data->>direction','in').eq('data->>from_ig_id',item.senderId)
            .order('message_time',{ascending:false}).limit(12);
          if(!priorError){
            const eligible=(priorImages||[]).filter((row:any)=>row.data?.image_urls?.length&&
              Date.parse(String(row.data.timestamp||''))>Date.now()-5*60*1000);
            previousCustomerImages=[...new Set<string>(eligible.flatMap((row:any)=>row.data.image_urls))].slice(0,2);
            previousCustomerImages=await Promise.all(previousCustomerImages.map(imageForVision));
          }
        }
        let recentPhotoUrls:string[]=[];
        if(selectedCatalog){
          const aliases=Array.isArray(context.memory_identity?.aliases)?context.memory_identity.aliases:[item.senderId];
          const {data:deliveries,error}=await admin.from('autoreply_documents').select('data').eq('user_id',workspaceId).eq('collection','inbox_messages').eq('data->>direction','out').in('data->>from_ig_id',aliases).order('message_time',{ascending:false}).limit(20);
          if(!error)recentPhotoUrls=[...new Set<string>((deliveries||[]).filter((row:any)=>row.data?.catalog_id===selectedCatalog.id&&Date.parse(row.data.timestamp)>Date.now()-15*60*1000).flatMap((row:any)=>[...(row.data.image_urls||[]),...(row.data.catalog_elements||[]).map((element:any)=>element.image_url)]))];
        }
        const turnWatch=dmTurn?watchDmTurn(admin,dmTurn):null;
        // Follow rewards are gated by a fresh, real Meta API result, never a customer's claim.
        const followOfferEnabled=/(?:follow|फॉलो)[\s\S]{0,120}10\s*%|10\s*%[\s\S]{0,120}(?:follow|फॉलो)/iu.test(baseSystemPrompt);
        const verifiedFollowStatus=followOfferEnabled?await getVerifiedFollowStatus(item.senderId,accessToken):null;
        const enrichedSharedMedia = (item.sharedMediaRefs?.length || item.sharedMediaUnknown)
          ? await enrichSharedInstagramMediaContext(item.sharedMediaRefs||[],accessToken,item.sharedMediaContext||{caption:'',permalink:'',mediaType:'',hashtags:[]})
          : (item.sharedMediaContext||{caption:'',permalink:'',mediaType:'',hashtags:[]});
        const sharedMediaPromptContext = formatSharedInstagramMediaContext(enrichedSharedMedia);
        let generated:any;try{generated = await generateReply(
          openaiKey,
          model,
          systemPrompt,
          history,
          item.text,
          isGreeting,
          selectedCatalog ? {...selectedCatalog,onSelect:(chosen:any)=>{selectedCatalog=chosen;sendCatalog=true;}} : undefined,
          turnImages, catalogWarning, {
            memory:context.memory,memorySettings:context.memory_settings,continuity:context.continuity,manualAnchorId:context.manual_context?.id,selectedButton:item.buttonSelection||null,customerFacts:scannedCustomerFacts,signal:turnWatch?.signal,postId:item.postId,adSource:item.adSource,sharedMediaRefs:item.sharedMediaRefs||[],sharedMediaUnknown:Boolean(item.sharedMediaUnknown),sharedMediaContext:sharedMediaPromptContext,recentPhotoUrls,previousCustomerImages,followStatus:verifiedFollowStatus,followDiscountPercent:followOfferEnabled?10:undefined,
            historySearch:async(query:string)=>{const {data,error}=await admin.rpc('autoreply_search_conversation',{p_workspace:workspaceId,p_sender:item.senderId,p_query:query});if(error)throw Error('Historical search unavailable');return data;},
            onUsage:(usage:any)=>{for(const key of ['input_tokens','output_tokens','cached_input_tokens','calls','provider_ms'])replyUsage[key]+=usage[key]||0;replyUsage.usage_available=replyUsage.usage_available||usage.usage_available;},
          }
        );
        }finally{turnWatch?.stop();}
        if(typeof generated === "string") {
          const configuredReply = applyConfiguredInstagramButtonGroup(
            generated, buttonPermission ? configuredButtonGroups : [],
          );
          const parsedReply = extractInstagramButtons(configuredReply.text, buttonPermission);
          responseText = configuredReply.groupId ? configuredReply.text : parsedReply.text;
          responseButtons = configuredReply.groupId ? configuredReply.buttons : parsedReply.buttons;
          responseQuickReplies = configuredReply.groupId ? configuredReply.quickReplies : parsedReply.quickReplies;
          responseButtonGroupId = configuredReply.groupId || "";
          if (configuredReply?.groupId) {
            console.log("[LIVE_DM_CONFIGURED_BUTTON_GROUP]", { groupId: configuredReply.groupId, buttonCount: responseButtons.length, quickReplyCount: responseQuickReplies.length });
          }
          if(responseButtons.length && !responseText.trim()) responseText = 'कृपया नीचे दिए गए विकल्पों में से चुनें।';
          if (shouldSuppressRepeatedInstagramMenu(history, responseButtons, responseQuickReplies, {
            selectedButton: item.buttonSelection, explicitRequest: buttonRequested,
          })) {
            responseButtons = [];
            responseQuickReplies = [];
            responseButtonGroupId = "";
            console.info("[LIVE_DM_REPEATED_MENU_SUPPRESSED]", { messageId: item.messageId });
          }

        } else humanHandoff=generated.handoff;
      } catch (err) {
        aiError = err instanceof Error ? err.message : String(err);
        console.error("[LIVE_DM_OPENAI_FAILED]", aiError);

        responseText = item.buttonSelection
          ? (/[\p{Script=Devanagari}]/u.test(item.text)
            ? `आपका विकल्प “${item.buttonSelection.title}” मिल गया। अभी इसे प्रोसेस नहीं कर पाया। कृपया बताइए कि आप इसके बारे में क्या जानना चाहते हैं।`
            : `I received your selection “${item.buttonSelection.title}”, but couldn't process it just now. Please send a message about what you'd like to know.`)
          : asText(
              fallbackAction?.message_text ||
                "Thanks for your message! Our team will get back to you shortly.",
              1000
            );
      }

      aiMs = Math.round(performance.now() - aiStart);

      if (!aiError && responseText && sharedReplyAllowed) {
        runInBackground(
          saveReplyCache(
            admin,
            workspaceId,
            String(automation.id || ""),
            item.text,
            responseText
          )
        );
      }
    }

    if(dmTurn&&!(await observeDmTurn(admin,dmTurn)).latest){abandonTyping();results.push({messageId:item.messageId,ok:true,ignored:true,reason:'superseded_customer_turn'});continue;}
    if (humanHandoff) {
      stopTyping();
      await inboundSaved;
      const handoffReason=await requestHumanHandoff(admin,workspaceId,item,automation,humanHandoff,context.thread_control_version);
      runInBackground(logEvent(admin,workspaceId,item.messageId,{status:handoffReason==="human_handoff_store_failed"?"failed":"ignored",reason:handoffReason,sender_id:item.senderId,automation_id:automation.id,incoming_text:item.text}));
      results.push({messageId:item.messageId,ok:handoffReason!=="human_handoff_store_failed",ignored:true,reason:handoffReason});
      continue;
    }

    if (!await inboundSaved) {
      stopTyping();
      results.push({ messageId: item.messageId, ok: false, reason: "inbox_save_failed" });
      continue;
    }

    // Never expose an internal catalog marker copied from conversation history.
    // If a numbered style has an exact saved photo, send the Meta card instead.
    if(!sendCatalog&&/^\s*\[(?:Product cards|Product photos|Catalog):[^\]]*\]\s*$/iu.test(responseText)){
      let matched:any=null;
      if(selectedCatalog&&/^\s*[0-9०-९]{1,2}\s*$/u.test(item.text)){
        const ref=resolveCatalogReference(selectedCatalog,item.text,item.postId||'',history,[]);
        if(ref.requested&&!ref.ambiguous&&ref.products.length===1&&ref.products[0].images.length)matched=ref.products[0];
      }
      if(matched){
        selectedCatalog={...selectProductPhotos(selectedCatalog,[{product_id:matched.id,image_indexes:[0]}]),reply_language:'hi'};
        sendCatalog=true;
        responseText='[Approved product photo: '+matched.style_number+']'; // internal history only, not a customer DM
        console.log('[LIVE_DM_CATALOG_SENTINEL_RECOVERED]',{selectedCount:1});
      }else{
        responseText='📸 कृपया जिस डिज़ाइन की फोटो चाहिए, उसका Style नंबर भेजिए। मैं उसी की सही फोटो दिखाऊँगा।';
        console.warn('[LIVE_DM_CATALOG_SENTINEL_BLOCKED]',{reason:'missing_unique_photo_match'});
      }
    }
    // Preserve owner-authored button-group questions verbatim; only ordinary prose is sales-formatted.
    if(!sendCatalog&&!responseButtons.length&&!responseQuickReplies.length)responseText=formatConversationalSalesText(responseText);

    // Fail closed on high-impact claims that cannot be verified from owner
    // instructions, the selected catalog and this customer's verified facts.
    if(!sendCatalog&&responseText){
      const criticalRuleCheck=validateCriticalOwnerRules({
        draft:responseText,
        ownerPrompt:systemPrompt,
        evidenceText:{catalog:selectedCatalog?.products||[],catalogName:selectedCatalog?.name||''},
        currentCustomerFacts:scannedCustomerFacts?.facts||{},
        verifiedOrder:false,
        language:/[\\p{Script=Devanagari}]/u.test(item.text)?'hi':'en',
      });
      if(!criticalRuleCheck.ok){
        console.warn('[LIVE_DM_CRITICAL_OWNER_RULE_BLOCKED]',{messageId:item.messageId,violations:criticalRuleCheck.violations});
        responseText=criticalRuleCheck.safeReply;
        responseButtons=[];
        responseQuickReplies=[];
        responseButtonGroupId='';
        if(criticalRuleCheck.violations.some(rule=>rule==='unverified_order_confirmation'||rule==='unverified_customer_email'||rule==='unverified_customer_phone')){
          humanHandoff={reason:'critical_owner_rule_validation',summary:'A reply contained an unverified order confirmation or private contact detail. A human must verify the records before responding.'};
        }
      }
    }
    // Critical-rule handoff is evaluated after the final deterministic validator,
    // before any outbound message or quota reservation.
    if(humanHandoff){
      stopTyping();
      await inboundSaved;
      const handoffReason=await requestHumanHandoff(admin,workspaceId,item,automation,humanHandoff,context.thread_control_version);
      runInBackground(logEvent(admin,workspaceId,item.messageId,{status:handoffReason==="human_handoff_store_failed"?"failed":"ignored",reason:handoffReason,sender_id:item.senderId,automation_id:automation.id,incoming_text:item.text}));
      results.push({messageId:item.messageId,ok:handoffReason!=="human_handoff_store_failed",ignored:true,reason:handoffReason});
      continue;
    }
    const outgoingTextKey = normalizeReplyCacheKey(responseText);
    const outgoingMemoryKey = `${igUserId}:${outgoingTextKey}`;
    pendingOutboundMemory.set(outgoingMemoryKey, {
      recipientId: item.senderId,
      expiresAt: Date.now() + 10_000,
    });

    runInBackground(
      markPendingOutbound(
        admin,
        workspaceId,
        responseText,
        item.senderId
      )
    );

    const sendStartEpoch = Date.now();
    const metaDeliveryMs = Math.max(
      0,
      sendStartEpoch - Number(item.timestamp || sendStartEpoch)
    );
    const metaToRelayMs = relayReceivedAt > 0
      ? Math.max(0, relayReceivedAt - Number(item.timestamp || relayReceivedAt))
      : null;
    const relayToEdgeMs = relayReceivedAt > 0
      ? Math.max(0, edgeReceivedAt - relayReceivedAt)
      : null;
    const backendPreSendMs = Math.round(performance.now() - totalStart);
    const sendStart = performance.now();
    let unresolvedAiKey="";

    try {
      if(dmTurn&&!await claimDmTurn(admin,dmTurn)){abandonTyping();results.push({messageId:item.messageId,ok:true,ignored:true,reason:'superseded_customer_turn'});continue;}
      // Separate AI allowance, reserved under an owner-level database lock.
      const aiDeliveryKey=`ai:${item.messageId||item.senderId}:${automation.id}`;
      const slot=await reserveDeliveryQuota(admin,workspaceId,aiDeliveryKey,true,String(automation.id),item.senderId,context.thread_control_version,context.thread_outbound_version);
      if(slot.allowed) unresolvedAiKey=aiDeliveryKey;
      if(!slot.allowed) {
        if(slot.reason==="ai_limit_reached")await requestHumanHandoff(admin,workspaceId,item,automation,{reason:"ai_limit_reached",summary:"AI reply allowance reached. A human must continue this conversation."},context.thread_control_version);
        stopTyping();
        runInBackground(logEvent(admin,workspaceId,item.messageId,{status:"ignored",reason:slot.reason||"monthly_ai_limit_reached",sender_id:item.senderId,automation_id:automation.id,trigger_type:item.triggerType}));
        results.push({messageId:item.messageId,ok:true,ignored:true,reason:slot.reason||"monthly_ai_limit_reached"});
        continue;
      }
      // This is the user-visible critical point. Everything expensive that does
      // not affect the reply itself is deferred until after the Send API call.
      if(dmTurn&&!(await observeDmTurn(admin,dmTurn)).latest){await finishDeliveryQuota(admin,workspaceId,aiDeliveryKey,false);unresolvedAiKey='';abandonTyping();results.push({messageId:item.messageId,ok:true,ignored:true,reason:'superseded_customer_turn'});continue;}
      const multipartCatalog=sendCatalog&&catalogDeliveryStyle(selectedCatalog?.delivery_style)!=='cards';
      const sendResult = sendCatalog ? await sendInstagramCatalog(igUserId,item.senderId,accessToken,selectedCatalog,{admin,workspaceId,key:aiDeliveryKey,beforeSend:()=>typingSession?.handoffToMessage(),afterImages:()=>stopTyping(),onPart:(part,result,index)=>{if(!multipartCatalog)return;if(index===0){runInBackground(finishDeliveryQuota(admin,workspaceId,aiDeliveryKey,true));unresolvedAiKey="";}runInBackground(markOutboundClaim(admin,workspaceId,String(result.message_id)));runInBackground(persistOutboundMessage(admin,workspaceId,item,senderProfile,automation,part.text,String(result.message_id),part.catalog));}}) : await sendInstagramText(
        igUserId,
        item.senderId,
        accessToken,
        responseText,
        responseButtons,
        responseQuickReplies
      );

      const sendMs = Math.round(performance.now() - sendStart);
      const instagramMessageId = String(sendResult?.message_id || "");
      if(!instagramMessageId) throw new Error("Instagram did not confirm AI reply delivery");
      if(!multipartCatalog)runInBackground(finishDeliveryQuota(admin,workspaceId,aiDeliveryKey,true));
      unresolvedAiKey="";
      const tagActions = (automation.actions || []).filter((a: any) => a.type === "add_tag");
      if (tagActions.length) runInBackground(saveContactTags(admin, workspaceId, item.senderId, tagActions.map((a: any) => a.tag_name)));
      // Google Sheets is Coming Soon. Customer Data capture runs independently above.

      if(dmTurn)await finishDmTurn(admin,dmTurn);
      console.log("[DM_DELIVERY_ACCEPTED]",{catalog:sendCatalog,parts:sendResult?.part_count||1,send_ms:sendMs,typing_stop_after_accept:true,typing_stop_after_first_catalog_group:sendCatalog});
      stopTyping();

      if (instagramMessageId) {
        runInBackground(
          markOutboundClaim(admin, workspaceId, instagramMessageId)
        );
      }

      const nextHistory = [
        ...history,
        { id:item.messageId, role: "user", content: item.text, at: item.timestamp, ...(item.buttonSelection ? { buttonSelection: item.buttonSelection } : {}) },
        { id:instagramMessageId, role: "assistant", content: responseText, at: Date.now(),
          ...(responseButtons.length ? { interactiveButtons: responseButtons } : {}),
          ...(responseQuickReplies.length ? { interactiveQuickReplies: responseQuickReplies } : {}),
          ...(responseButtonGroupId ? { interactiveButtonGroupId: responseButtonGroupId } : {}),
        },
      ];

      // Persist the new conversation before the next event in this batch.
      await Promise.all([
        saveHistory(admin, workspaceId, item.senderId, nextHistory),
        multipartCatalog?Promise.resolve():persistOutboundMessage(admin,workspaceId,item,senderProfile,automation,responseText,instagramMessageId,sendCatalog?selectedCatalog:undefined,{
          buttons: responseButtons, quickReplies: responseQuickReplies, groupId: responseButtonGroupId,
        }),
      ]);
      if(aiAction?.followup_enabled===true&&!aiError){
        const delayMinutes=Math.min(720,Math.max(5,Number(aiAction.followup_delay_minutes)||120));
        runInBackground(admin.rpc('autoreply_schedule_dm_followup',{
          p_workspace_id:workspaceId,p_automation_id:String(automation.id),p_sender_id:item.senderId,
          p_last_inbound_at:new Date(Number(item.timestamp)||Date.now()).toISOString(),p_delay_minutes:delayMinutes,
        }));
      }
      runInBackground(admin.rpc("autoreply_dispatch_memory_worker"));
      runInBackground(
        (async () => {
          await typingTask;
          await Promise.all([
            updateAutomationStats(admin, workspaceId, automation),
            logEvent(admin, workspaceId, item.messageId || crypto.randomUUID(), {
              status: "sent",
              trigger_type: "dm_ai_conversation",
              automation_id: automation.id,
              automation_name: automation.name,
              sender_id: item.senderId,
              recipient_id: igUserId,
              incoming_text: item.text,
              reply_text: responseText,
              ai_model: model,
              ai_usage:replyUsage, memory_version:context.memory?.version||0, memory_included:Boolean(context.memory?.summary||Object.keys(context.memory?.facts||{}).length),
              ai_error: aiError || null,
              instagram_message_id: instagramMessageId || null,
              context_ms: contextMs,
              inbound_save_ms: inboundSaveMs,
              history_ms: historyMs,
              ai_ms: aiMs,
              send_ms: sendMs,
              backend_pre_send_ms: backendPreSendMs,
              meta_delivery_ms: metaDeliveryMs,
              meta_ingress_ms: metaIngressMs,
              verification_ms: verificationMs,
              batch_wait_ms: batchWaitMs,
              rules_ms: rulesMs, quota_ms: quotaMs, eligibility_ms: eligibilityMs,
              typing_api_ms: typingApiMs, typing_ack_ms: typingAckMs,
              typing_accepted: typingAccepted,
              message_to_send_ack_ms: metaDeliveryMs + sendMs,
              meta_to_relay_ms: metaToRelayMs,
              relay_to_edge_ms: relayToEdgeMs,
              fast_path: fastPath,
              context_source: contextSource,
              typing_on_dispatched_ms: typingOnDispatchedMs,
              typing_context_source: typingContextSource,
            }),
          ]);
        })()
      );

      results.push({
        messageId: item.messageId,
        ok: true,
        automationId: automation.id,
        sent: true,
        fallbackUsed: Boolean(aiError),
        contextMs,
        inboundSaveMs,
        historyMs,
        aiMs,
        sendMs,
        backendPreSendMs,
        metaDeliveryMs,
        metaToRelayMs,
        relayToEdgeMs,
        fastPath,
        contextSource,
        typingOnDispatchedMs,
        typingContextSource,
        totalMs: Math.round(performance.now() - totalStart),
      });
    } catch (err:any) {
      if(err?.deliveryRejected && unresolvedAiKey) {
        await finishDeliveryQuota(admin,workspaceId,unresolvedAiKey,false);
      }
      const sendMs = Math.round(performance.now() - sendStart);
      const sendError = err instanceof Error ? err.message : String(err);
      if(err?.confirmedParts)console.warn("[CATALOG_PARTIAL_DELIVERY]",{confirmed_parts:err.confirmedParts,message_id:item.messageId});

      stopTyping();
      console.error("[LIVE_DM_SEND_FAILED]", sendError);

      runInBackground(
        logEvent(admin, workspaceId, item.messageId || crypto.randomUUID(), {
          status: "failed",
          trigger_type: "dm_ai_conversation",
          reason: "instagram_send_failed",
          automation_id: automation.id,
          automation_name: automation.name,
          sender_id: item.senderId,
          recipient_id: igUserId,
          incoming_text: item.text,
          ai_error: aiError || null,
          send_error: sendError,
          meta_error_code: err?.metaErrorCode ?? null,
          meta_error_subcode: err?.metaErrorSubcode ?? null,
          meta_error_type: err?.metaErrorType ?? null,
          requires_instagram_reconnect: Boolean(err?.requiresInstagramReconnect),
          delivery_rejected: Boolean(err?.deliveryRejected),
          context_ms: contextMs,
          inbound_save_ms: inboundSaveMs,
          history_ms: historyMs,
          ai_ms: aiMs,
          send_ms: sendMs,
          backend_pre_send_ms: backendPreSendMs,
          meta_delivery_ms: metaDeliveryMs,
          meta_ingress_ms: metaIngressMs, verification_ms: verificationMs,
          batch_wait_ms: batchWaitMs, rules_ms: rulesMs, quota_ms: quotaMs,
          eligibility_ms: eligibilityMs, typing_api_ms: typingApiMs,
          typing_ack_ms: typingAckMs, typing_accepted: typingAccepted,
          meta_to_relay_ms: metaToRelayMs,
          relay_to_edge_ms: relayToEdgeMs,
          typing_on_dispatched_ms: typingOnDispatchedMs,
          typing_context_source: typingContextSource,
        })
      );

      results.push({
        messageId: item.messageId,
        ok: false,
        reason: "instagram_send_failed",
        error: sendError,
        metaErrorCode: err?.metaErrorCode ?? null,
        metaErrorSubcode: err?.metaErrorSubcode ?? null,
        requiresInstagramReconnect: Boolean(err?.requiresInstagramReconnect),
        deliveryRejected: Boolean(err?.deliveryRejected),
        contextMs,
        inboundSaveMs,
        historyMs,
        aiMs,
        sendMs,
        backendPreSendMs,
        metaDeliveryMs,
        metaToRelayMs,
        relayToEdgeMs,
        typingOnDispatchedMs,
        typingContextSource,
        totalMs: Math.round(performance.now() - totalStart),
      });
    }
  }

  console.log("[LIVE_DM_BATCH_RESULT]", results.map(r => ({
    ok: r.ok, sent: Boolean(r.sent), reason: r.reason || null,
    duplicate: Boolean(r.duplicate), contextMs: r.contextMs,
    typingOnDispatchedMs: r.typingOnDispatchedMs, aiMs: r.aiMs, sendMs: r.sendMs,
  })));
  return reply(200, {
    ok: true,
    processed: results.length,
    sent: results.filter((r) => r.sent).length,
    results,
  });
});
