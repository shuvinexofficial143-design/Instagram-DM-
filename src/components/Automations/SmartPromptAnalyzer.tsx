import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, Sparkles } from 'lucide-react';
import { PromptAnalysisResult } from '../../types';
import { auth } from '../../lib/supabase';

interface Props {
  currentPrompt: string;
  onAnalysisComplete: (result: PromptAnalysisResult) => void;
}

export const SmartPromptAnalyzer: React.FC<Props> = ({ currentPrompt, onAnalysisComplete }) => {
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [detectedGroups,setDetectedGroups]=useState<Array<{id:string;when:string;question:string;buttons:Array<{title:string;payload:string}>}>>([]);
  const currentPromptRef=useRef(currentPrompt);
  currentPromptRef.current=currentPrompt;
  useEffect(()=>{setSuccess('');setError('');setDetectedGroups([]);},[currentPrompt]);

  const analyze=async()=>{
    if(!currentPrompt.trim()){setError('पहले AI को क्या करना है, वह लिखें।');return;}
    const promptSnapshot=currentPrompt;
    setLoading(true);setError('');setSuccess('');setDetectedGroups([]);
    try{
      const token=await auth.currentUser?.getIdToken();
      if(!token) throw new Error('Prompt analyze करने के लिए sign in करें.');
      const res=await fetch('/api/openai/analyze-prompt',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},credentials:'same-origin',body:JSON.stringify({prompt:promptSnapshot})});
      const data=await res.json().catch(()=>null);
      if(!res.ok||!data?.analysis) throw new Error(data?.error||'Prompt analysis failed.');
      if(currentPromptRef.current!==promptSnapshot) throw new Error('Prompt changed while analysis was running. Run setup again to analyze the latest version.');
      const enrichedAnalysis:PromptAnalysisResult={
        ...data.analysis,
        analysis_status:data.analysis_status||'fallback',
        analysis_version:Number(data.analysis_version)||1,
        source_prompt_hash:String(data.source_prompt_hash||''),
        detected_language:String(data.analysis.detected_language||'Unknown'),
      };
      onAnalysisComplete(enrichedAnalysis);
      const groups=Array.isArray(enrichedAnalysis.button_groups)?enrichedAnalysis.button_groups:[];
      setDetectedGroups(groups);
      const count=groups.length;
      const options=groups.reduce((total,group)=>total+(Array.isArray(group.buttons)?group.buttons.length:0),0);
      const status=enrichedAnalysis.analysis_status==='success'?'Analysis complete':enrichedAnalysis.analysis_status==='partial'?'Partial local analysis':'Local fallback analysis';
      const warning=Array.isArray((data as any).analysis_warnings)?String((data as any).analysis_warnings[0]||''):'';
      setSuccess(`${status}. Original prompt unchanged · ${count} button flow${count===1?'':'s'} and ${options} button option${options===1?'':'s'} detected${enrichedAnalysis.source_prompt_hash?' · source verified':''}${warning?' · '+warning:''}.`);
    }catch(e:any){setError(e?.message||'Prompt analyze नहीं हो पाया.');}
    finally{setLoading(false)}
  };

  return <>
    <button type="button" onClick={analyze} disabled={loading||!currentPrompt.trim()} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-bold text-white shadow-lg shadow-indigo-100 transition hover:bg-indigo-700 disabled:opacity-50">
      {loading?<><RefreshCw className="h-4 w-4 animate-spin"/>Understanding your prompt…</>:<><Sparkles className="h-4 w-4"/>Use this setup</>}
    </button>
    <p className="mt-2 text-center text-xs font-semibold text-slate-400">Keeps your prompt exactly as written and privately builds its reply structure, intent conditions and button flows.</p>
    {error&&<div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800"><AlertCircle className="h-4 w-4"/>{error}</div>}
    {success&&<div role="status" className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-800"><div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0"/>{success}</div>{detectedGroups.length>0&&<div className="mt-3 space-y-2">{detectedGroups.map(group=><div key={group.id} className="rounded-lg border border-emerald-100 bg-white p-3"><p className="font-bold text-slate-800">{group.question}</p><p className="mt-1 text-[11px] text-slate-500">When: {group.when}</p><div className="mt-2 flex flex-wrap gap-1.5">{group.buttons.map(button=><span key={button.payload} className="rounded-full bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700">{button.title}</span>)}</div></div>)}</div>}</div>}
  </>;
};
