import React,{useEffect,useState} from 'react';
import {adminToolsRequest as request} from '../../lib/adminTools';

type TrialEntitlement={
  plan?:string;
  trialActive?:boolean;
  trialStatus?:string;
  trialExpiresAt?:string|null;
  trialMessageLimit?:number|null;
  trialAiLimit?:number|null;
  baseMessageLimit?:number|null;
  baseAiLimit?:number|null;
};
type Props={workspaceId:string;entitlement:TrialEntitlement;reload:()=>Promise<boolean>|void};

const formatDate=(value?:string|null)=>{
  if(!value)return '';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'':date.toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
};

export function AdminTrialControl({workspaceId,entitlement,reload}:Props){
  const [messageLimit,setMessageLimit]=useState(String(entitlement.trialMessageLimit??entitlement.baseMessageLimit??1500));
  const [aiLimit,setAiLimit]=useState(String(entitlement.trialAiLimit??entitlement.baseAiLimit??250));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const active=entitlement.trialActive===true;
  const trialExists=active||entitlement.trialStatus==='suspended';
  const paidPlan=['starter','pro','business','administrator'].includes(String(entitlement.plan||''));
  const status=active?'Active':entitlement.trialStatus==='expired'?'Expired':entitlement.trialStatus==='revoked'?'Ended':entitlement.trialStatus==='suspended'?'Paused by paid plan':'Not started';

  useEffect(()=>{
    setMessageLimit(String(entitlement.trialMessageLimit??entitlement.baseMessageLimit??1500));
    setAiLimit(String(entitlement.trialAiLimit??entitlement.baseAiLimit??250));
  },[workspaceId,entitlement.trialMessageLimit,entitlement.trialAiLimit,entitlement.baseMessageLimit,entitlement.baseAiLimit]);

  const apply=async(mode:'grant'|'revoke')=>{
    setBusy(true);setError('');setNotice('');
    try{
      if(mode==='grant'){
        const messages=Number(messageLimit),ai=Number(aiLimit);
        if(!messageLimit.trim()||!aiLimit.trim()||!Number.isSafeInteger(messages)||messages<0||messages>2147483647||!Number.isSafeInteger(ai)||ai<0||ai>2147483647)
          throw new Error('Enter valid whole-number message and AI reply limits.');
        if(active&&!window.confirm('Restart this customer’s 7-day trial from today and replace both limits?'))return;
        await request('admin-trial',{workspaceId,mode,messageLimit:messages,aiLimit:ai});
      }else{
        if(!window.confirm('End this customer’s active 7-day trial now? They will return to their Free or paid plan limits.'))return;
        await request('admin-trial',{workspaceId,mode});
      }
      const refreshed=await reload();
      setNotice(refreshed===false?'Saved, but refresh the workspace to verify the latest trial status.':mode==='grant'?'The 7-day trial and both limits are active.':'The trial has ended; normal plan limits now apply.');
    }catch(e:any){setError(e?.message||'Could not update the customer trial.');}
    finally{setBusy(false);}
  };

  return <section className="at-panel" aria-label="Customer seven-day trial">
    <div className="at-workspace-head">
      <div><span className="at-eyebrow">CUSTOMER TRIAL</span><h3>7-Day Free Trial</h3><p>Set separate standard-message and AI-reply limits. After seven days, the customer automatically returns to their Free or paid plan.</p></div>
      <span className={'at-pill '+(active?'at-active':'')}>{status}</span>
    </div>
    {active&&<p className="at-info">Active until {formatDate(entitlement.trialExpiresAt)}. Paid plans take precedence if the customer purchases during the trial.</p>}
    {paidPlan&&!active&&<p className="at-info">A paid or administrator plan is active. A trial cannot override it.</p>}
    <div className="at-form-grid">
      <label>Standard messages / chats for 7 days
        <input type="number" min="0" max="2147483647" step="1" inputMode="numeric" value={messageLimit} onChange={e=>setMessageLimit(e.target.value)} disabled={busy||paidPlan}/>
      </label>
      <label>AI replies for 7 days
        <input type="number" min="0" max="2147483647" step="1" inputMode="numeric" value={aiLimit} onChange={e=>setAiLimit(e.target.value)} disabled={busy||paidPlan}/>
      </label>
    </div>
    <div className="at-actions">
      <button type="button" className="at-primary" disabled={busy||paidPlan} onClick={()=>void apply('grant')}>{busy?'Saving…':active?'Update & restart 7-day trial':'Start 7-day trial'}</button>
      {trialExists&&<button type="button" className="at-danger" disabled={busy} onClick={()=>void apply('revoke')}>End trial</button>}
    </div>
    {error&&<p className="at-error" role="alert">{error}</p>}
    {notice&&<p className="at-success" role="status">{notice}</p>}
  </section>;
}
