import {DM_AI_MODEL,chatModelParams,customerAwareBusinessPrompt,buildInstagramRuntimePrompt} from '../../supabase/functions/instagram-live-webhook/openaiConfig.js';
import {extractConfiguredInstagramButtonGroups,extractInstagramButtons,applyConfiguredInstagramButtonGroup,instagramButtonMessage,promptAllowsInteractiveButtons,promptDisablesInteractiveButtons,customerRequestsInstagramButtons,pendingCustomerField} from '../../supabase/functions/instagram-live-webhook/interactiveButtons.js';
import {scanCustomerFacts} from '../../supabase/functions/instagram-live-webhook/customerFacts.js';
import { createClient } from '@supabase/supabase-js';
import { authenticatedWorkspace, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../../src/server/supabaseConfig.js';
import { loadCatalog, generateCatalogReply, safeImageUrl, catalogMessage } from '../../supabase/functions/instagram-live-webhook/catalogRuntime.js';
import { typedFetch as httpFetch } from '../../src/server/typedFetch.js';
import { enforceRateLimit, resolveAiIdentity } from '../_auth.js';
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || '').trim();
const OPENAI_MODEL = DM_AI_MODEL;
function cleanHistory(value: any): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(value)) return [];

  return value
    .slice(-20)
    .map((item: any) => {
      const role =
        item?.role === 'assistant' || item?.sender === 'ai' || item?.sender === 'assistant'
          ? 'assistant'
          : 'user';
      const content = String(item?.content ?? item?.text ?? '').trim().slice(0, 4000);
      return content ? { role, content } : null;
    })
    .filter(Boolean) as Array<{ role: 'user' | 'assistant'; content: string }>;
}

function maxTokensForLength(length: unknown): number {
  const normalized = String(length || '').toLowerCase();
  if (normalized === 'long') return 320;
  if (normalized === 'medium') return 180;
  return 90;
}

export default async function handler(req: any, res: any) {
  const isHealthCheck = req.method === 'GET' && String(req.query?.check || '') === '1';
  if (req.method !== 'POST' && !isHealthCheck) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const identity = await resolveAiIdentity(req, true);
  if (!identity) {
    return res.status(401).json({
      ok: false,
      error: 'Authentication or a valid connected Instagram workspace is required.',
    });
  }

  const rate = enforceRateLimit(identity.key + ':openai-chat', isHealthCheck ? 20 : 30, 60_000);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfter));
    return res.status(429).json({ ok: false, error: 'Too many AI requests. Please try again shortly.' });
  }

  if (isHealthCheck) {
    return res.status(200).json({
      ok: true,
      model: OPENAI_MODEL,
      endpoint: '/api/openai/chat',
    });
  }

  if (!OPENAI_API_KEY) {
    return res.status(503).json({
      ok: false,
      error: 'OPENAI_API_KEY is not configured in Vercel.',
      code: 'OPENAI_KEY_MISSING',
    });
  }

  if(req.body?.previewMode==='catalog') {
    try {
      const workspace=await authenticatedWorkspace(req);
      if(!workspace)return res.status(401).json({ok:false,error:'Sign in before testing product replies.'});
      const image=String(req.body?.image||'');
      const images=Array.isArray(req.body?.images)?req.body.images.map(String):(image?[image]:[]);
      if(images.length>5||images.some((url:string)=>!safeImageUrl(url,true)))return res.status(400).json({ok:false,error:'Choose up to five secure JPG, PNG or WebP images.'});
      if(image&&!safeImageUrl(image,true))return res.status(400).json({ok:false,error:'Choose a JPG, PNG or WebP image up to 2 MB.'});
      const input=String(req.body?.text||'').trim().slice(0,6000);
      if(!input&&!images.length)return res.status(400).json({ok:false,error:'Enter a message or choose a product image.'});
      const client=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{global:{headers:{Authorization:String(req.headers.authorization)}},auth:{persistSession:false,autoRefreshToken:false}});
      let catalog=null,warning='';
      if(req.body?.catalogId){try{catalog=await loadCatalog(client,workspace.id,String(req.body.catalogId));}catch(error:any){warning=error?.message||'Catalog could not be loaded.';}}
      const previewHistory=cleanHistory(req.body.history);
      const sources=[...previewHistory.filter(m=>m.role==='user').map((m,i)=>({id:'preview-'+i,text:m.content,timestamp:new Date(i).toISOString()})),{id:'preview-current',text:input,timestamp:new Date().toISOString()}];
      const scanned=await scanCustomerFacts({key:OPENAI_API_KEY,sources,history:previewHistory,fetcher:httpFetch});
      const ownerPrompt=customerAwareBusinessPrompt(req.body.systemInstruction,req.body.customerUsername||req.body.senderUsername||'');
      const suppliedGroups=Array.isArray(req.body.buttonGroups)?req.body.buttonGroups.slice(0,20):[];
      const suppliedGroupPrompt=suppliedGroups.map((group:any)=>'[[BUTTON_GROUP]]'+JSON.stringify(group)+'[[/BUTTON_GROUP]]').join('\n');
      const configuredGroups=extractConfiguredInstagramButtonGroups([ownerPrompt,suppliedGroupPrompt].filter(Boolean).join('\n'));
      const buttonsDisabled=promptDisablesInteractiveButtons(ownerPrompt);
      const buttonsEnabled=!buttonsDisabled&&(configuredGroups.length>0||promptAllowsInteractiveButtons(ownerPrompt)||customerRequestsInstagramButtons(input));
      const pendingField=pendingCustomerField(previewHistory);
      const replySettings=[
        '# REPLY SETTINGS',
        'Tone: '+String(req.body?.tone||'Friendly').slice(0,80)+'.',
        'Language: '+String(req.body?.language||'Auto detect').slice(0,80)+'.',
        'Human handoff: enabled.',
      ].join(' ');
      const systemPrompt=buildInstagramRuntimePrompt([ownerPrompt,replySettings].filter(Boolean).join('\n'),{
        buttonsEnabled,buttonGroups:configuredGroups,pendingField,
        automatedReplyCount:previewHistory.filter(message=>message.role==='assistant').length,
      });
      const result=await generateCatalogReply({customerFacts:scanned,key:OPENAI_API_KEY,model:OPENAI_MODEL,systemPrompt,history:previewHistory,text:input,images,postId:String(req.body?.postId||'').slice(0,200),catalog,catalogWarning:warning,timeoutMs:12000,maxTokens:250,fetcher:httpFetch});
      if(result.handoff)return res.status(200).json({ok:true,previewOnly:true,reply:'A human handoff would be requested.',buttons:[],quickReplies:[],messagePayload:null,catalog:null,warning:result.warning||warning,handoff:true});
      const parsed=extractInstagramButtons(result.text,buttonsEnabled);
      const configured=buttonsEnabled&&configuredGroups.length?applyConfiguredInstagramButtonGroup(result.text,configuredGroups):null;
      const reply=configured?.groupId?configured.text:parsed.text;
      const buttons=configured?.groupId?configured.buttons:parsed.buttons;
      const quickReplies=configured?.groupId?configured.quickReplies:parsed.quickReplies;
      return res.status(200).json({
        ok:true,previewOnly:true,reply,buttons,quickReplies,
        messagePayload:instagramButtonMessage(reply,buttons,quickReplies),
        catalog:result.catalog?{id:result.catalog.id,name:result.catalog.name,elements:result.catalog.elements,page:result.catalog.page,pages:result.catalog.pages,delivery_style:result.catalog.delivery_style,message_text:catalogMessage(result.catalog)}:null,
        warning:result.warning||warning,handoff:false,
      });
    }catch(error:any){return res.status(error.status||503).json({ok:false,error:'AI preview could not be completed. Please retry.'});}
  }

  const input = String(req.body?.text || '').trim();
  if (!input) {
    return res.status(400).json({ ok: false, error: 'Message text is required.' });
  }

  let systemInstruction: string;
  try {systemInstruction = customerAwareBusinessPrompt(
    req.body?.systemInstruction ||
      'You are a helpful Instagram DM assistant. Reply naturally, briefly, and only about the business.',
    req.body?.customerUsername || req.body?.senderUsername || ''
  );}catch(error:any){return res.status(400).json({ok:false,error:error.message});}

  const language = String(req.body?.language || 'Auto Detect');
  const personality = String(req.body?.personality || 'Friendly');
  const assistantName = String(req.body?.assistantName || 'Sales Assistant');

  const systemContent = [
    systemInstruction,
    `Assistant name: ${assistantName}.`,
    `Tone/personality: ${personality}.`,
    language !== 'Auto Detect'
      ? `Reply in ${language} unless the user explicitly asks for another language.`
      : 'Automatically reply in the language used by the customer.',
    'This is an Instagram DM conversation. Keep the answer concise, natural, helpful, and suitable for chat.',
  ].join('\n');

  const history = cleanHistory(req.body?.history);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const openaiResponse = await httpFetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...chatModelParams(maxTokensForLength(req.body?.maxReplyLength)),
        messages: [
          { role: 'system', content: systemContent },
          ...history,
          { role: 'user', content: input.slice(0, 6000) },
        ],
      }),
      signal: controller.signal,
    });

    const payload = await openaiResponse.json().catch(() => null);

    if (!openaiResponse.ok) {
      console.error('[OPENAI_CHAT_ERROR]', openaiResponse.status, payload?.error || payload);
      return res.status(openaiResponse.status).json({
        ok: false,
        error: payload?.error?.message || 'OpenAI request failed.',
        code: payload?.error?.code || 'OPENAI_REQUEST_FAILED',
      });
    }

    const reply = String(payload?.choices?.[0]?.message?.content || '').trim();
    if (!reply) {
      return res.status(502).json({
        ok: false,
        error: 'GPT-5.6 Luna returned an empty response.',
      });
    }

    return res.status(200).json({
      ok: true,
      model: payload?.model || OPENAI_MODEL,
      reply,
      usage: payload?.usage
        ? {
            prompt_tokens: payload.usage.prompt_tokens,
            completion_tokens: payload.usage.completion_tokens,
            total_tokens: payload.usage.total_tokens,
          }
        : undefined,
    });
  } catch (err: any) {
    console.error('[OPENAI_CHAT_FATAL]', err);
    return res.status(500).json({
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'OpenAI request timed out. Please try again.'
          : err?.message || 'OpenAI request failed.',
    });
  } finally {
    clearTimeout(timeout);
  }
}
