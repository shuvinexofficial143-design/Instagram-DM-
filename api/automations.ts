import {createHash} from 'node:crypto';
import {businessPrompt} from '../supabase/functions/instagram-live-webhook/openaiConfig.js';
import { typedFetch as httpFetch } from '../src/server/typedFetch.js';
import { guestStoreHeaders } from '../src/server/guestStoreAuth.js';
import { SUPABASE_URL, authenticatedWorkspace, UpstreamError, authenticatedUser } from '../src/server/supabaseConfig.js';
import {getAdminSupportSession} from '../src/server/adminSupport.js';
import {runAdminOperation} from '../src/server/adminOperations.js';

const GUEST_COOKIE = 'autoreply_guest_workspace';

export function validatePromptAnalysisMetadata(automation:any):void {
  for(const action of Array.isArray(automation?.actions)?automation.actions:[]){
    if(action?.type!=='ai_chatbot')continue;
    const prompt=String(action.ai_system_instruction||'');
    const metadata=action.ai_prompt_analysis;
    if(!metadata||typeof metadata!=='object'){delete action.ai_prompt_analysis;continue;}
    const actualHash=createHash('sha256').update(prompt,'utf8').digest('hex');
    const status=['success','partial','fallback'].includes(String(metadata.analysis_status))?String(metadata.analysis_status):'fallback';
    const language=['Hindi','English','Hinglish','Mixed','Unknown'].includes(String(metadata.detected_language))?String(metadata.detected_language):'Unknown';
    if(Number(metadata.analysis_version)!==1||String(metadata.source_prompt_hash||'')!==actualHash){
      delete action.ai_prompt_analysis;
      continue;
    }
    action.ai_prompt_analysis={analysis_status:status,analysis_version:1,source_prompt_hash:actualHash,detected_language:language,analyzed_at:new Date().toISOString()};
  }
}

function validateAiButtonGroups(automation: any): string {
  if (!Array.isArray(automation?.actions)) return 'Automation actions must be an array.';
  for (const [actionIndex, action] of automation.actions.entries()) {
    if (action?.type !== 'ai_chatbot' || action?.ai_button_groups == null) continue;
    if (!Array.isArray(action.ai_button_groups) || action.ai_button_groups.length > 20) {
      return `AI button groups in action ${actionIndex + 1} are invalid.`;
    }
    const ids = new Set<string>();
    for (const [groupIndex, group] of action.ai_button_groups.entries()) {
      const id = String(group?.id || '').trim();
      const buttons = group?.buttons;
      const quickReplies = group?.quick_replies ?? group?.quickReplies;
      const hasButtons = Array.isArray(buttons) && buttons.length > 0;
      const hasQuickReplies = Array.isArray(quickReplies) && quickReplies.length > 0;
      const choices = hasButtons ? buttons : hasQuickReplies ? quickReplies : [];
      if (!/^[a-z0-9_-]{1,48}$/iu.test(id) || ids.has(id.toLowerCase()) ||
          !String(group?.when || '').trim() || !String(group?.question || '').trim() ||
          hasButtons === hasQuickReplies || !Array.isArray(choices) || choices.length < 1 || choices.length > 3) {
        return `AI button group ${groupIndex + 1} in action ${actionIndex + 1} must have a unique ID, condition, question and one to three buttons or quick replies.`;
      }
      ids.add(id.toLowerCase());
      const payloads = new Set<string>();
      for (const [buttonIndex, button] of choices.entries()) {
        const title = String(button?.title || '').trim();
        const type = hasButtons ? String(button?.type || 'postback') : 'quick_reply';
        if (!title || Array.from(title).length > 20) {
          return `Option ${buttonIndex + 1} in group ${id} must have a title of at most 20 characters.`;
        }
        if (type === 'postback' || type === 'quick_reply') {
          const payload = String(button?.payload || (type === 'quick_reply' ? button?.title : '') || '').trim();
          if (!payload || payload.length > 1000 || /[\u0000-\u001f\u007f]/u.test(payload) || payloads.has(payload.toLowerCase())) {
            return `Option ${buttonIndex + 1} in group ${id} must have a unique payload.`;
          }
          payloads.add(payload.toLowerCase());
        } else if (type === 'web_url') {
          const url = String(button?.url || '').trim();
          try {
            const parsed = new URL(url);
            if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || url.length > 2000 || /[\u0000-\u001f\u007f]/u.test(url)) {
              return `Web URL button ${buttonIndex + 1} in group ${id} must use a valid HTTPS URL.`;
            }
          } catch {
            return `Web URL button ${buttonIndex + 1} in group ${id} must use a valid HTTPS URL.`;
          }
        } else {
          return `Option ${buttonIndex + 1} in group ${id} has an unsupported option type.`;
        }
      }
    }
  }
  return '';
}

function getCookie(req: any, name: string): string {
  const raw = String(req?.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    const value = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return '';
}

function isWorkspaceId(value: string): boolean {
  return /^guest_[a-f0-9-]{16,}$/i.test(value) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function callStore(body: Record<string, unknown>, authorization: string, timeoutMs = 18000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await httpFetch(
      `${SUPABASE_URL}/functions/v1/instagram-account-store`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...guestStoreHeaders(), ...(authorization ? {Authorization:authorization} : {}) },
        body: JSON.stringify(body),
        signal: controller.signal,
      }
    );
    const payload = await response.json().catch(() => null);
    return { response, payload };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: any, res: any) {
  try {
    const authenticatedUid = (await authenticatedWorkspace(req))?.id || "";
    if (req.headers?.authorization && !authenticatedUid) return res.status(401).json({ ok: false, error: "Your login session expired. Please sign in again." });
    const workspaceId = authenticatedUid || getCookie(req, GUEST_COOKIE);

    if (!isWorkspaceId(workspaceId)) {
      return res.status(401).json({
        ok: false,
        error: 'Your workspace session is unavailable. Sign in again and retry.',
      });
    }

    // The real customer's Automation page keeps its normal API. Support writes
    // use the existing audited administrator RPC, never customer credentials.
    const support=await getAdminSupportSession(req);
    if(support){
      const actor=await authenticatedUser(req);
      if(!actor)return res.status(401).json({ok:false,error:'Admin sign-in required.'});
      const operate=(action:string,body:any={})=>runAdminOperation({
        ...req,query:{action,workspaceId},body:{workspaceId,...body}
      },actor);
      if(req.method==='GET'){
        const data=await operate('admin-workspace');
        return res.status(200).json({ok:true,automations:data.automations||[]});
      }
      if(req.method==='POST'){
        const automation=req.body?.automation;
        if(!automation || JSON.stringify(automation).length>100000)return res.status(400).json({ok:false,error:'Invalid automation.'});
        validatePromptAnalysisMetadata(automation);
        const buttonError=validateAiButtonGroups(automation);
        if(buttonError)return res.status(400).json({ok:false,error:buttonError});
        await operate('admin-automation-save',{automation,overrideLimit:false});
        return res.status(200).json({ok:true,automation});
      }
      if(req.method==='PATCH'){
        const automationId=String(req.body?.automationId||''),status=String(req.body?.status||'');
        if(status==='active'){
          const current=await operate('admin-workspace');
          const selected=(current.automations||[]).find((item:any)=>String(item?.id||'')===automationId);
          if(!selected)return res.status(404).json({ok:false,error:'Automation was not found in this workspace.'});
          const buttonError=validateAiButtonGroups(selected);
          if(buttonError)return res.status(400).json({ok:false,error:buttonError});
        }
        await operate('admin-automation-status',{automationId,status});
        return res.status(200).json({ok:true,automationId,status});
      }
      if(req.method==='DELETE'){
        const automationId=String(req.query?.id||req.body?.automationId||'');
        await operate('admin-automation-delete',{automationId});
        return res.status(200).json({ok:true,automationId});
      }
      return res.status(405).json({ok:false,error:'Method Not Allowed'});
    }

    if (req.method === 'GET' && String(req.query?.action||'') === 'versions') {
      const automationId=String(req.query?.automationId||'');
      if(!/^auto_[a-zA-Z0-9_-]{4,}$/.test(automationId))return res.status(400).json({ok:false,error:'Invalid automation ID.'});
      const {response,payload}=await callStore({action:'list_automation_versions',workspaceId,automationId},String(req.headers?.authorization||''));
      if(!response.ok||!payload?.ok)return res.status(response.status>=400?response.status:503).json({ok:false,error:payload?.error||'Automation versions could not be loaded.'});
      return res.status(200).json({ok:true,versions:Array.isArray(payload.versions)?payload.versions:[]});
    }

    if (req.method === 'GET') {
      const { response, payload } = await callStore({
        action: 'list_automations',
        workspaceId,
      }, String(req.headers?.authorization || ''));

      if (!response.ok || !payload?.ok) {
        return res.status(response.status >= 400 ? response.status : 500).json({
          ok: false,
          error: payload?.error || 'Automations could not be loaded.',
        });
      }

      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).json({
        ok: true,
        automations: Array.isArray(payload?.automations) ? payload.automations : [],
      });
    }

    if (req.method === 'PATCH') {
      const automationId=String(req.body?.automationId || ''), status=String(req.body?.status || '');
      if (!/^auto_[a-zA-Z0-9_-]{4,}$/.test(automationId) || !['active','paused'].includes(status))
        return res.status(400).json({ok:false,error:'Invalid automation status change.'});
      if(status==='active'){
        const {response:listResponse,payload:listPayload}=await callStore({action:'list_automations',workspaceId},String(req.headers?.authorization || ''));
        if(!listResponse.ok||!listPayload?.ok)return res.status(listResponse.status>=400?listResponse.status:503).json({ok:false,error:listPayload?.error||'Automation could not be validated before activation.'});
        const selected=(Array.isArray(listPayload.automations)?listPayload.automations:[]).find((item:any)=>String(item?.id||'')===automationId);
        if(!selected)return res.status(404).json({ok:false,error:'Automation was not found in this workspace.'});
        const buttonError=validateAiButtonGroups(selected);
        if(buttonError)return res.status(400).json({ok:false,error:buttonError});
      }
      const {response,payload}=await callStore({action:'set_automation_status',workspaceId,automationId,status},String(req.headers?.authorization || ''));
      return res.status(response.status).json(payload || {ok:false,error:'Could not save automation status.'});
    }

    if (req.method === 'POST' && req.body?.action === 'rollback') {
      const automationId=String(req.body?.automationId||''),version=Number(req.body?.version);
      if(!/^auto_[a-zA-Z0-9_-]{4,}$/.test(automationId)||!Number.isSafeInteger(version)||version<1)
        return res.status(400).json({ok:false,error:'A valid automation and version are required.'});
      const {response:historyResponse,payload:historyPayload}=await callStore({action:'list_automation_versions',workspaceId,automationId,includeSnapshot:true},String(req.headers?.authorization||''));
      if(!historyResponse.ok||!historyPayload?.ok)return res.status(503).json({ok:false,error:'The selected version could not be validated.'});
      const selectedVersion=(historyPayload.versions||[]).find((item:any)=>Number(item.version)===version);
      if(!selectedVersion?.snapshot)return res.status(404).json({ok:false,error:'That automation version is no longer available.'});
      const buttonError=validateAiButtonGroups(selectedVersion.snapshot);
      if(buttonError)return res.status(409).json({ok:false,error:'The selected historical version is not publishable: '+buttonError});
      const {response,payload}=await callStore({action:'rollback_automation',workspaceId,automationId,version},String(req.headers?.authorization||''));
      if(!response.ok||!payload?.ok)return res.status(response.status>=400?response.status:503).json({ok:false,error:payload?.error||'Automation rollback failed.'});
      return res.status(200).json({ok:true,automation:payload.automation,restoredFromVersion:payload.restoredFromVersion,configVersion:payload.configVersion});
    }

    if (req.method === 'POST') {
      const automation = req.body?.automation;
      if (!automation || typeof automation !== 'object') {
        return res.status(400).json({ ok: false, error: 'Automation data is required.' });
      }
      validatePromptAnalysisMetadata(automation);
      const buttonError=validateAiButtonGroups(automation);
      if(buttonError)return res.status(400).json({ok:false,error:buttonError});
      for(const action of automation.actions||[]){if(action.type==='ai_chatbot'){try{businessPrompt(action.ai_system_instruction);}catch(error:any){return res.status(400).json({ok:false,error:error.message});}}}
      // Reject malformed automation data before saving.
      // The Edge store still enforces the authoritative plan limits.
      const automationId = String(automation.id || '');
      const automationName = String(automation.name || '').trim();
      if (!/^auto_[a-zA-Z0-9_-]{4,}$/.test(automationId) ||
          !automationName ||
          !String(automation.trigger_type || '').trim() ||
          !Array.isArray(automation.actions)) {
        return res.status(400).json({ ok: false, error: 'Automation data is incomplete.' });
      }
      if (JSON.stringify(automation).length > 100000) {
        return res.status(413).json({ ok: false, error: 'Automation is too large.' });
      }

      // Sheets integration is optional; saving an AI automation must not provision a sheet.

      const { response, payload } = await callStore({
        action: 'save_automation',
        workspaceId,
        automation,
      }, String(req.headers?.authorization || ''));

      if (!response.ok || !payload?.ok) {
        return res.status(response.status >= 400 ? response.status : 500).json({
          ok: false,
          code: payload?.code || '',
          error: payload?.error || 'Automation could not be saved.',
        });
      }

      return res.status(200).json({
        ok: true,
        automation: payload?.automation || automation,
        pausedAutomationIds: Array.isArray(payload?.pausedAutomationIds)
          ? payload.pausedAutomationIds
          : [],
      });
    }

    if (req.method === 'DELETE') {
      const automationId = String(req.query?.id || req.body?.automationId || '').trim();
      if (!automationId) {
        return res.status(400).json({ ok: false, error: 'Automation id is required.' });
      }

      const { response, payload } = await callStore({
        action: 'delete_automation',
        workspaceId,
        automationId,
      }, String(req.headers?.authorization || ''));

      if (!response.ok || !payload?.ok) {
        return res.status(response.status >= 400 ? response.status : 500).json({
          ok: false,
          error: payload?.error || 'Automation could not be deleted.',
        });
      }

      return res.status(200).json({ ok: true, automationId });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  } catch (err: any) {
    console.error('[AUTOMATIONS_API_FATAL]', err);
    return res.status(err instanceof UpstreamError ? 503 : err?.status || 500).json({
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'Automation request timed out. Please try again.'
          : err?.message || 'Automation request failed.',
    });
  }
}
