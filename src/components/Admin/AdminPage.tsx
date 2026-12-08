import { AdminEmailPreferences } from './AdminEmailPreferences';
import './admin-panel.css';
import {AdminWorkspaceManager} from './AdminWorkspaceManager';
import {AdminHandoffCenter,handoffRequest} from './AdminHandoffCenter';
import {AdminCampaignCenter} from './AdminCampaignCenter';
import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Users,
  Search,
  RefreshCw,
  Download,
  Instagram,
  Zap,
  MessageSquare,
  Clock,
  Calendar,
  ChevronUp,
  ChevronDown,
  ArrowUpDown,
  ExternalLink,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Mail,
  UserCheck,
  Eye,
  EyeOff,
  X,
  Lock,
  ArrowLeft,
  KeyRound,
  Filter,
  LogOut,
  Sparkles,
  Activity,
  CreditCard,
  Bot,
  HeartPulse,
  Settings,
  ReceiptText,
  LayoutDashboard,
  Database,
  Send,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AdminUserOverviewItem, AdminOverviewResponse } from '../../types';
import { UserAvatar } from '../Common/UserAvatar';
import { AdminSupportDesk } from '../Support/SupportDesk';
import { supabase } from '../../lib/supabase';
import { adminToolsRequest } from '../../lib/adminTools';

const Metric: React.FC<{ label: string; value: string | number }> = ({ label, value }) => (
  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">{label}</p>
    <p className="mt-1 text-xl font-black text-slate-900">{typeof value === 'number' ? value.toLocaleString() : value}</p>
  </div>
);

export const AdminPage: React.FC = () => {
  const { firebaseUser, user, setActiveTab } = useApp();

  const currentEmail = (firebaseUser?.email || user?.email || '').trim().toLowerCase();

  // Admin access uses the existing Supabase Google session. No second password gate.
  const isAdminAuthenticated = Boolean(firebaseUser && currentEmail);

  // Dashboard Data States
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isAccessDenied, setIsAccessDenied] = useState<boolean>(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(new Date());

  // Search, Filter & Sort states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'connected' | 'disconnected' | 'admins'>('all');
  const [sortBy, setSortBy] = useState<'last_login' | 'signup_date' | 'dms' | 'automations' | 'email'>('last_login');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [usersPage,setUsersPage]=useState(0);
  const usersPageSize=25;

  // Selected User Detail Modal
  const [selectedUser, setSelectedUser] = useState<AdminUserOverviewItem | null>(null);
  const [adminSection, setAdminSection] = useState<'dashboard' | 'users' | 'instagram' | 'automations' | 'plans' | 'payments' | 'support' | 'ai' | 'health' | 'activity' | 'settings' | 'campaigns' | 'handoffs'>(new URLSearchParams(location.search).has('customer')?'automations':'dashboard');
  const [handoffCount,setHandoffCount]=useState(0),[handoffError,setHandoffError]=useState(false);
  const refreshHandoffs=async()=>{try{const result=await handoffRequest('admin-handoffs',undefined,'&summary=1');setHandoffCount(result.openCount);setHandoffError(false);}catch{setHandoffError(true);}};
  useEffect(()=>{if(!isAdminAuthenticated)return;void refreshHandoffs();const timer=setInterval(()=>{if(!document.hidden)void refreshHandoffs();},10000);return()=>clearInterval(timer);},[firebaseUser?.uid]);
  const [platformData, setPlatformData] = useState<any>(null);
  const [planDrafts, setPlanDrafts] = useState<Record<string, any>>({});
  const [savingPlan, setSavingPlan] = useState<string>('');
  const [planSaveStatus,setPlanSaveStatus]=useState<Record<string,'saved'|'error'>>({});
  const [planSaveMessage,setPlanSaveMessage]=useState<Record<string,string>>({});
  const [serverTotals,setServerTotals]=useState<{documents:number;claims:number;dmHistory:number;runtimeContexts:number;profiles:number}|null>(null);
  const [serverTotalsError,setServerTotalsError]=useState('');
  useEffect(()=>{if(!isAdminAuthenticated)return;let live=true;void adminToolsRequest('admin-health-totals').then(r=>{if(live){setServerTotals(r.totals);setServerTotalsError('');}}).catch((err:any)=>{if(live){setServerTotals(null);setServerTotalsError(err?.message||'Exact counts unavailable.');}});return()=>{live=false;};},[isAdminAuthenticated,firebaseUser?.uid]);
  const [historyPage,setHistoryPage]=useState(0);
  const [historyRows,setHistoryRows]=useState<any[]>([]);
  const [historyHasMore,setHistoryHasMore]=useState(false);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [historyError,setHistoryError]=useState('');
  useEffect(()=>{
    if(adminSection!=='payments'&&adminSection!=='activity')return;
    let live=true;setHistoryLoading(true);setHistoryError('');setHistoryRows([]);
    const action=adminSection==='payments'?'admin-payments':'admin-audit';
    void adminToolsRequest(action,undefined,{offset:String(historyPage*50)})
      .then(result=>{if(live){setHistoryRows(result.records||[]);setHistoryHasMore(Boolean(result.hasMore));}})
      .catch((err:any)=>{if(live)setHistoryError(err?.message||'Could not load more records.');})
      .finally(()=>{if(live)setHistoryLoading(false);});
    return()=>{live=false;};
  },[adminSection,historyPage,firebaseUser?.uid]);

  const handleAdminLogout = async () => {
    await supabase.auth.signOut();
    window.location.assign('/');
  };

  // Admin V2 reads its source of truth directly from the authenticated Supabase admin endpoint.
  const fetchPlatformData = async () => {
    if (!isAdminAuthenticated) return;
    setLoading(true);
    setError(null);
    setIsAccessDenied(false);
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token || '';
    if (!token) throw new Error('Your administrator session has expired. Sign in again.');
    const res = await fetch('/api/workspace-data?action=admin-overview', {
      headers: { Authorization: `Bearer ${token}` }, cache:'no-store',
    });
    const result = await res.json();
    if (res.status === 401 || res.status === 403) {
      setIsAccessDenied(true);
      throw new Error(result?.error || 'Administrator access required');
    }
    if (!res.ok || !result?.ok) throw new Error(result?.error || 'Could not load platform data');
    setPlatformData(result);
    setPlanDrafts(Object.fromEntries((result.plans || []).map((p: any) => [p.id, { ...p }])));

    const accountsByUser = new Map((result.instagramAccounts || []).map((row: any) => [row.user_id, row]));
    const automationsByUser = new Map<string, number>();
    for (const row of result.activeAutomations || []) automationsByUser.set(row.user_id, (automationsByUser.get(row.user_id) || 0) + 1);
    const usageByUser = new Map<string, any>();
    for (const row of result.usageMonthly || []) {
      const prev = usageByUser.get(row.user_id) || { total_messages: 0, ai_replies: 0 };
      // Usage total_messages already includes AI replies. Subtracting AI
      // caused the Admin "DMs sent" card to systematically undercount.
      prev.total_messages += Math.max(0,Number(row.total_messages || 0));
      prev.ai_replies += Math.max(0,Number(row.ai_replies || 0));
      usageByUser.set(row.user_id, prev);
    }
    const contactsByUser = new Map<string,number>();
    for(const row of result.contactCounts || [])
      contactsByUser.set(String(row.owner_user_id),Math.max(0,Number(row.contact_count)||0));
    const realUsers: AdminUserOverviewItem[] = (result.profiles || []).map((profile: any) => {
      const accountRow: any = accountsByUser.get(profile.user_id);
      const account = accountRow?.account || {};
      const usage = usageByUser.get(profile.user_id) || { total_messages: 0, ai_replies: 0 };
      return {
        uid: profile.user_id, email: profile.email || '', displayName: profile.display_name || profile.email || 'User', photoURL: profile.avatar_url || '',
        first_login_at: profile.created_at, last_login_at: profile.last_login_at || profile.created_at, last_active_at: profile.last_active_at || profile.updated_at,
        role: profile.role === 'admin' ? 'admin' : 'user',
        instagram: { username: account.username || null, connected_at: accountRow?.created_at || null, status: accountRow && account.status === 'connected' ? 'active' : 'not_connected', followers_count: Number(account.followers_count || 0), profile_pic_url: account.profile_picture_url || account.profile_pic_url || null },
        stats: { total_dms_sent: Number(usage.total_messages || 0), total_automations: automationsByUser.get(profile.user_id) || 0, total_contacts: contactsByUser.get(profile.user_id) || 0, last_activity_time: profile.last_active_at || profile.updated_at || profile.created_at },
      };
    });
    const totalMessages = (result.usageMonthly || []).reduce((sum: number, row: any) => sum + Number(row.total_messages || 0), 0);
    const connectedAccounts=(result.instagramAccounts || []).filter((row:any)=>row.account?.status==='connected' && row.account?.username);
    setData({ success: true, isAdmin: true, requesterEmail: currentEmail, users: realUsers, totalUsers: realUsers.length, totalAutomatedDms: totalMessages, totalAutomations: (result.activeAutomations || []).length, configuredAdmins: [], overviewStats: { totalRegisteredUsers: realUsers.length, totalConnectedInstagram: connectedAccounts.length, totalDmsSent: totalMessages, totalActiveAutomations: (result.activeAutomations || []).length } });
    setLastRefreshedAt(new Date());
    setLoading(false);
  };

  useEffect(() => {
    if (!isAdminAuthenticated) { setLoading(false); return; }
    void fetchPlatformData().catch((err) => { setError(err?.message || 'Admin data failed'); setLoading(false); });
  }, [isAdminAuthenticated, currentEmail]);

  const savePlan = async (plan: any) => {
    const id=String(plan.id||'');
    setSavingPlan(id);
    setPlanSaveStatus(previous=>({...previous,[id]:undefined as any}));
    setPlanSaveMessage(previous=>({...previous,[id]:''}));
    const submitted={...plan,name:String(plan.name||'').trim(),price_inr:id==='free'?0:Number(plan.price_inr),billing_days:Number(plan.billing_days),total_messages:Number(plan.total_messages),ai_replies:Number(plan.ai_replies),instagram_accounts:Number(plan.instagram_accounts),automations_limit:plan.automations_limit===null||plan.automations_limit===''?null:Number(plan.automations_limit),is_active:id==='free'?true:Boolean(plan.is_active)};
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token || '';
      if(!token)throw new Error('Administrator session expired. Sign in again.');
      const res = await fetch('/api/workspace-data?action=admin-update-plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        cache:'no-store', body: JSON.stringify({ plan:submitted }),
      });
      const result = await res.json().catch(()=>null);
      if (!res.ok || !result?.ok || !result?.plan) throw new Error(result?.error || 'Plan update was not confirmed by the server.');
      const saved=result.plan;
      const fields=['name','price_inr','billing_days','total_messages','ai_replies','instagram_accounts','automations_limit','is_active'];
      const matches=(row:any)=>fields.every(key=>key==='automations_limit'
        ? (row[key]===null||row[key]==='')===(saved[key]===null||saved[key]==='')
          && (row[key]===null||row[key]===''||Number(row[key])===Number(saved[key]))
        : key==='is_active'?Boolean(row[key])===Boolean(saved[key])
        : key==='name'?String(row[key])===String(saved[key])
        : key==='price_inr'&&id==='free'?Number(row[key])===0:Number(row[key])===Number(saved[key]));
      if(!matches(submitted)||!matches(saved))throw new Error('Server returned plan values that do not match the submitted changes.');
      // The Edge Function performs a direct database read-back and only returns
      // verified:true when the canonical row matches every submitted field.
      if(result.verified!==true)throw new Error('The database did not confirm this plan update. No success was reported.');
      // Confirm the same row through the public Billing catalog endpoint so
      // customers will see the exact values just saved by the administrator.
      const catalogResponse=await fetch('/api/billing?action=plans',{cache:'no-store'});
      const catalogResult=await catalogResponse.json().catch(()=>null);
      if(!catalogResponse.ok||!catalogResult?.ok||!Array.isArray(catalogResult.plans))
        throw new Error('Database saved the plan, but the public Billing catalog could not be verified.');
      const publicPlan=catalogResult.plans.find((row:any)=>row.id===id);
      if(submitted.is_active){
        if(!publicPlan)throw new Error('Database saved the plan, but it is missing from the customer Billing page.');
        for(const key of ['name','price_inr','total_messages','ai_replies','instagram_accounts','automations_limit','billing_days']){
          const actual=key==='name'?String(publicPlan[key]):key==='automations_limit'?(publicPlan[key]===null||publicPlan[key]===''?null:Number(publicPlan[key])):Number(publicPlan[key]);
          const expected=key==='name'?submitted[key]:key==='automations_limit'?submitted[key]===null?null:Number(submitted[key]):Number(submitted[key]);
          if(actual!==expected)throw new Error('Database saved the plan, but the customer Billing catalog still has a different '+key+' value.');
        }
      }else if(publicPlan)throw new Error('Plan saved as inactive, but it is still listed on the customer Billing page.');
      const verified=saved;
      setPlatformData((previous:any)=>previous?{...previous,plans:(previous.plans||[]).map((row:any)=>row.id===id?verified:row)}:previous);
      setPlanDrafts((previous:any)=>({...previous,[id]:{...verified}}));
      setPlanSaveStatus(previous=>({...previous,[id]:'saved'}));
      setPlanSaveMessage(previous=>({...previous,[id]:'Database and customer Billing page verified'}));
      window.dispatchEvent(new Event('autoreply:plan-updated'));
    } catch(err:any) {
      setPlanSaveStatus(previous=>({...previous,[id]:'error'}));
      setPlanSaveMessage(previous=>({...previous,[id]:err?.message||'Could not save this plan. No changes were confirmed.'}));
    } finally { setSavingPlan(''); }
  };

  // Format Dates nicely
  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  const formatDateTime = (dateStr?: string | null) => {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '—';
    }
  };

  const formatRelativeTime = (dateStr?: string | null) => {
    if (!dateStr) return 'Never';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return 'Never';
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffMins = Math.floor(diffMs / (1000 * 60));
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 30) return `${diffDays}d ago`;
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    } catch {
      return '—';
    }
  };

  // Toggle sort order or column
  const handleSort = (column: typeof sortBy) => {
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortOrder('desc');
    }
  };

  // Filter and sort the user list
  const filteredAndSortedUsers = useMemo(() => {
    if (!data?.users) return [];

    let list = [...data.users];

    // 1. Search filter by email, displayName, ig_username, or uid
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((u) => {
        const emailMatch = (u.email || '').toLowerCase().includes(q);
        const nameMatch = (u.displayName || '').toLowerCase().includes(q);
        const igMatch = (u.instagram?.username || '').toLowerCase().includes(q);
        const uidMatch = (u.uid || '').toLowerCase().includes(q);
        return emailMatch || nameMatch || igMatch || uidMatch;
      });
    }

    // 2. Status filter
    if (statusFilter === 'connected') {
      list = list.filter((u) => u.instagram?.status === 'active' && u.instagram?.username);
    } else if (statusFilter === 'disconnected') {
      list = list.filter((u) => u.instagram?.status !== 'active' || !u.instagram?.username);
    } else if (statusFilter === 'admins') {
      list = list.filter((u) => u.role === 'admin');
    }

    // 3. Sorting
    list.sort((a, b) => {
      let comparison = 0;

      if (sortBy === 'email') {
        comparison = (a.email || '').localeCompare(b.email || '');
      } else if (sortBy === 'signup_date') {
        const timeA = new Date(a.first_login_at || 0).getTime();
        const timeB = new Date(b.first_login_at || 0).getTime();
        comparison = timeA - timeB;
      } else if (sortBy === 'last_login') {
        const timeA = new Date(a.last_login_at || a.last_active_at || 0).getTime();
        const timeB = new Date(b.last_login_at || b.last_active_at || 0).getTime();
        comparison = timeA - timeB;
      } else if (sortBy === 'dms') {
        comparison = (a.stats?.total_dms_sent || 0) - (b.stats?.total_dms_sent || 0);
      } else if (sortBy === 'automations') {
        comparison = (a.stats?.total_automations || 0) - (b.stats?.total_automations || 0);
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return list;
  }, [data?.users, searchQuery, statusFilter, sortBy, sortOrder]);
  useEffect(()=>{setUsersPage(0);},[searchQuery,statusFilter]);
  const totalUserPages=Math.max(1,Math.ceil(filteredAndSortedUsers.length/usersPageSize));
  const visibleUsers=filteredAndSortedUsers.slice(usersPage*usersPageSize,(usersPage+1)*usersPageSize);

  // Overall Stats calculation
  const totalRegisteredUsers = serverTotals?.profiles ?? platformData?.profiles?.length ?? data?.overviewStats?.totalRegisteredUsers ?? data?.totalUsers ?? (data?.users?.length || 0);
  const totalConnectedInstagram =
    platformData?.instagramAccounts?.filter((row:any)=>row.account?.status==='connected' && row.account?.username)?.length ?? data?.overviewStats?.totalConnectedInstagram ??
    (data?.users || []).filter((u) => u.instagram?.status === 'active' && u.instagram?.username).length;
  const disconnectedUsers = (data?.users || []).filter(u=>u.instagram?.status!=='active').length;
  const currentUsageMonth = new Date().toISOString().slice(0,7);
  const currentMonthUsage = (platformData?.usageMonthly || []).filter((r:any)=>r.month_key === currentUsageMonth);
  const totalDmsSentCombined =
    data?.overviewStats?.totalDmsSent ??
    data?.totalAutomatedDms ??
    (data?.users || []).reduce((acc, u) => acc + (u.stats?.total_dms_sent || 0), 0);
  const totalActiveAutomationsCombined =
    platformData?.activeAutomations?.length ?? data?.overviewStats?.totalActiveAutomations ??
    data?.totalAutomations ??
    (data?.users || []).reduce((acc, u) => acc + (u.stats?.total_automations || 0), 0);

  // CSV Export handler
  const handleExportCsv = () => {
    if (!filteredAndSortedUsers.length) return;

    const headers = [
      'Email/Gmail ID',
      'Display Name',
      'Role',
      'Signup Date',
      'Last Login Date & Time',
      'Connected Instagram Account',
      'Instagram Connection Date',
      'Total DMs Sent',
      'Total Automations Created',
      'Account Status',
      'Supabase User ID',
    ];

    const rows = filteredAndSortedUsers.map((u) => [
      u.email || '',
      u.displayName || '',
      u.role || 'user',
      u.first_login_at || '',
      u.last_login_at || '',
      u.instagram?.username ? '@' + u.instagram.username : 'Not Connected',
      u.instagram?.connected_at || '',
      u.stats?.total_dms_sent || 0,
      u.stats?.total_automations || 0,
      u.instagram?.status === 'active' && u.instagram?.username ? 'Active' : 'Inactive',
      u.uid,
    ]);

    const csvCell = (value:unknown) => {
      const raw=String(value ?? '');
      // Prevent spreadsheet formula injection when exporting untrusted profile fields.
      const safe=/^[=+@\t\r-]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replaceAll('"','""') + '"';
    };
    const csvContent='\uFEFF'+[headers.map(csvCell).join(','),...rows.map(r=>r.map(csvCell).join(','))].join('\r\n');
    const blobUrl=URL.createObjectURL(new Blob([csvContent],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');
    link.href=blobUrl;
    link.download=`autoreply_admin_users_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(blobUrl);
  };

  // ----------------------------------------------------
  // 1. GOOGLE SESSION GATE
  // ----------------------------------------------------
  if (!isAdminAuthenticated) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F7FAFF] p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-xl p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center mx-auto text-indigo-600">
            <Lock className="w-8 h-8" />
          </div>
          <div>
            <h2 className="text-2xl font-black text-slate-900">Admin Control Center</h2>
            <p className="mt-2 text-sm text-slate-500">Sign in to the main AutoReply app with the authorized Google account, then open /admin.</p>
          </div>
          <button onClick={() => window.location.assign('/')} className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition-all">
            Continue to Google Login
          </button>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // 2. ACCESS DENIED VIEW (if email not whitelisted on backend)
  // ----------------------------------------------------
  if (isAccessDenied) {
    return (
      <div className="min-h-[85vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-red-200 shadow-xl p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center mx-auto mb-5 shadow-inner">
            <ShieldAlert className="w-9 h-9 text-red-600" />
          </div>

          <h2 className="text-2xl font-black text-slate-900 mb-2">Access Denied</h2>
          <p className="text-sm font-bold text-red-600 mb-4 uppercase tracking-wider">
            Unauthorized Administrator Email
          </p>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            The Admin Dashboard requires authorized administrator email privileges. Your current account{' '}
            <span className="font-semibold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
              {currentEmail || 'Anonymous'}
            </span>{' '}
            is not on the authorized administrator whitelist.
          </p>

          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-left mb-6 text-xs text-slate-600 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>Backend Access Security</span>
            </div>
            <p>
              Access is managed privately by the workspace administrator. Sign in with an authorized account.
            </p>
            <p className="text-[11px] text-slate-500">
              Administrator email addresses are never published.
            </p>
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleAdminLogout}
              className="flex-1 py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
            >
              Sign Out of Admin
            </button>
            <button
              onClick={() => window.location.assign('/')}
              className="flex-1 py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Go to Home</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // 3. FULL ADMIN DASHBOARD VIEW
  // ----------------------------------------------------
  return (
    <div className="admin-page admin-shell p-4 sm:p-6 max-w-[1600px] mx-auto space-y-6">
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error} <button className="ml-2 underline" onClick={()=>void fetchPlatformData().catch((err)=>{setError(err?.message || 'Refresh failed');setLoading(false);})}>Retry</button></p>}
      {/* Top Header Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 shrink-0 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shadow-2xs">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-black tracking-tight text-slate-900">Admin Dashboard</h1>
                  <span className="px-2.5 py-0.5 text-xs font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300/60 rounded-full">
                    Administrator
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Platform overview, users, Instagram accounts, automations, usage and system operations.
                </p>
              </div>
            </div>
          </div>

          <div className="admin-header-actions flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => void fetchPlatformData().catch((err)=>{setError(err?.message || 'Admin refresh failed');setLoading(false);})}
              disabled={loading}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-300 rounded-xl transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60"
              title="Refresh Dashboard Overview"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : 'text-slate-500'}`} />
              <span>Refresh</span>
            </button>

            <button
              onClick={handleExportCsv}
              disabled={loading || !filteredAndSortedUsers.length}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shadow-xs shadow-indigo-600/20 cursor-pointer disabled:opacity-50"
              title="Export all users to CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              onClick={handleAdminLogout}
              className="px-3 py-2 bg-slate-100 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-600 text-xs font-bold border border-slate-200 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
              title="Lock Admin Session"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Lock Panel</span>
            </button>
          </div>
        </div>

        {/* Status Bar */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2 min-w-0 break-words">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>
              Admin: <strong className="text-slate-900 font-semibold">Google verified</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span>
              Email: <strong className="text-slate-900 font-semibold">{currentEmail || 'Signed-in administrator'}</strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span>Last sync: {lastRefreshedAt.toLocaleTimeString()}</span>
          </div>
        </div>
      </div>

      <div className="admin-layout">
        <aside className="admin-sidebar" aria-label="Administrator navigation">
          <div className="admin-sidebar-heading"><span>WORKSPACE</span><strong>Control center</strong></div>
          <nav className="admin-sidebar-nav">
            {[
              {title:'Overview',items:[['dashboard','Overview',LayoutDashboard]]},
              {title:'Customers & automation',items:[['users','Users & clients',Users],['instagram','Instagram accounts',Instagram],['automations','Automation manager',Zap],['campaigns','Campaign center',Send],['handoffs','Human handoffs',UserCheck],['support','Customer support',MessageSquare]]},
              {title:'Billing',items:[['plans','Plans & pricing',CreditCard],['payments','Payments',ReceiptText]]},
              {title:'Platform',items:[['ai','AI usage',Bot],['health','System health',HeartPulse],['activity','Admin activity',Activity],['settings','Settings',Settings]]},
            ].map((group:any)=><div className="admin-nav-group" key={group.title}>
              <p className="admin-nav-group-label">{group.title}</p>
              {group.items.map(([id,label,Icon]:any)=><button key={id} type="button" onClick={()=>{setAdminSection(id);setHistoryPage(0);}} aria-current={adminSection===id?'page':undefined} className="admin-nav-item">
                <Icon aria-hidden="true"/><span>{label}</span>{id==='handoffs'&&handoffCount>0&&<b>{handoffCount}</b>}
              </button>)}
            </div>)}
          </nav>
        </aside>
        <main className="admin-main space-y-6">
      {adminSection === 'dashboard' && (
        <section className="admin-overview" aria-label="Platform overview">
          <div className="admin-kpi-grid">
            <Metric label="Registered users" value={loading?'—':totalRegisteredUsers}/>
            <Metric label="Connected Instagram" value={loading?'—':totalConnectedInstagram}/>
            <Metric label="Messages sent" value={loading?'—':totalDmsSentCombined}/>
            <Metric label="Active automations" value={loading?'—':totalActiveAutomationsCombined}/>
          </div>
          <div className="admin-overview-grid">
            <section className="admin-data-panel">
              <div className="admin-panel-heading"><div><h2>Recent billing orders</h2><p>Latest order records returned by the billing database</p></div><button type="button" onClick={()=>{setAdminSection('payments');setHistoryPage(0);}}>View all</button></div>
              {loading?<div className="admin-loading-rows" role="status">Loading billing records…</div>:
                (platformData?.billingOrders||[]).slice(0,6).length?
                <div className="admin-table-wrap"><table className="admin-data-table"><thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th></tr></thead><tbody>
                  {(platformData?.billingOrders||[]).slice(0,6).map((order:any)=><tr key={order.order_id}><td>{formatDateTime(order.created_at)}</td><td>{order.plan_id||'—'}</td><td>₹{Number(order.amount_inr||0).toLocaleString('en-IN')}</td><td><span className={'admin-status '+(order.status==='paid'?'is-success':order.status==='failed'?'is-danger':'')}>{order.status||'Unknown'}</span></td></tr>)}
                </tbody></table></div>:<div className="admin-empty-state">No billing orders have been returned yet.</div>}
            </section>
            <section className="admin-data-panel">
              <div className="admin-panel-heading"><div><h2>Recent admin activity</h2><p>Latest recorded administrator actions</p></div><button type="button" onClick={()=>{setAdminSection('activity');setHistoryPage(0);}}>View all</button></div>
              {loading?<div className="admin-loading-rows" role="status">Loading activity…</div>:
                (platformData?.auditLogs||[]).slice(0,6).length?
                <div className="admin-table-wrap"><table className="admin-data-table"><thead><tr><th>Action</th><th>Admin</th><th>Date</th></tr></thead><tbody>
                  {(platformData?.auditLogs||[]).slice(0,6).map((log:any)=><tr key={log.id}><td><strong>{log.action||'—'}</strong><small>{log.entity_type||'—'}{log.entity_id?' · '+log.entity_id:''}</small></td><td>{log.admin_email||'—'}</td><td>{formatDateTime(log.created_at)}</td></tr>)}
                </tbody></table></div>:<div className="admin-empty-state">No administrator activity has been recorded yet.</div>}
            </section>
          </div>
        </section>
      )}
      {handoffCount>0&&<div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-semibold text-amber-950">{handoffCount} conversation{handoffCount===1?'':'s'} handed over · AI is paused</p><button className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-amber-900" onClick={()=>setAdminSection('handoffs')}>Review handoffs</button></div>}
      {handoffError&&<p role="alert" className="text-sm text-rose-700">Handoff notifications are temporarily unavailable. <button className="underline" onClick={()=>void refreshHandoffs()}>Retry</button></p>}
      {adminSection === 'handoffs' && <AdminHandoffCenter onChanged={()=>void refreshHandoffs()}/>}
      {adminSection === 'automations'  && <AdminWorkspaceManager/>}
      {adminSection === 'campaigns' && <AdminCampaignCenter/>}
      {adminSection !== 'dashboard' && adminSection !== 'users' && adminSection !== 'automations' && adminSection !== 'campaigns' && adminSection !== 'handoffs' && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-6 md:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-indigo-500">Admin Control Center</p>
              <h2 className="mt-1 text-2xl font-black text-slate-900">
                {{instagram:'Instagram Accounts',automations:'Automations',plans:'Plans & Pricing',payments:'Payments & Receipts',support:'Customer Support',ai:'AI Usage',health:'System Health',activity:'Admin Activity',settings:'Platform Settings'}[adminSection]}
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-500">
                {{instagram:'Monitor connected Instagram channels and connection health without exposing access tokens.',automations:'Review active and paused workflows across customer workspaces.',plans:'Manage the central subscription catalog, quotas and account limits.',payments:'Track purchases, payment status, renewals and receipt records.',support:'Respond to customer tickets, track refund applications and review cancellations.',ai:'Monitor AI replies and usage so quotas and costs stay visible.',health:'Watch webhook, database, AI and Instagram delivery health from one place.',activity:'Keep an audit trail of sensitive administrator actions.',settings:'Manage global platform controls and operational configuration.'}[adminSection]}
              </p>
            </div>
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600"><Database className="h-5 w-5" /></div>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {adminSection === 'instagram' && <>
              <Metric label="Connected" value={totalConnectedInstagram}/>
              <Metric label="Registered users" value={totalRegisteredUsers}/>
              <Metric label="Users without connection" value={disconnectedUsers}/>
              <Metric label="Stored Instagram links" value={platformData?.instagramAccounts?.length ?? 0}/>
              <div className="sm:col-span-2 lg:col-span-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Instagram account</th><th className="p-3">Workspace user ID</th><th className="p-3">Status</th><th className="p-3">Last updated</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{(platformData?.instagramAccounts||[]).length?(platformData.instagramAccounts.map((row:any)=><tr key={row.user_id}><td className="p-3 font-semibold">@{row.account?.username||'—'}</td><td className="p-3 font-mono text-xs">{row.user_id}</td><td className="p-3"><span className={'admin-status '+(row.account?.status==='connected'?'is-success':'')}>{row.account?.status||'Not connected'}</span></td><td className="p-3">{formatDateTime(row.updated_at||row.created_at)}</td></tr>)):<tr><td colSpan={4} className="p-8 text-center text-slate-500">No Instagram account records found.</td></tr>}</tbody>
                </table>
              </div>
            </>}
            {adminSection === 'ai' && <>
              <Metric label="Monthly standard replies" value={currentMonthUsage.reduce((sum:number,r:any)=>sum+Math.max(0,Number(r.total_messages||0)-Number(r.ai_replies||0)),0)}/>
              <Metric label="Monthly AI replies" value={currentMonthUsage.reduce((sum:number,r:any)=>sum+Number(r.ai_replies||0),0)}/>
              <Metric label="Recent DM history (max 250)" value={platformData?.dmHistory?.length ?? 0}/>
              <Metric label="Recent message claims (max 500)" value={platformData?.messageClaims?.length ?? 0}/>
              <div className="sm:col-span-2 lg:col-span-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full min-w-[560px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Workspace user ID</th><th className="p-3">Usage month</th><th className="p-3">Standard replies</th><th className="p-3">AI replies</th><th className="p-3">Last updated</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{currentMonthUsage.length?currentMonthUsage.map((row:any)=><tr key={row.user_id+'-'+row.month_key}><td className="p-3 font-mono text-xs">{row.user_id}</td><td className="p-3">{row.month_key}</td><td className="p-3">{Math.max(0,Number(row.total_messages||0)-Number(row.ai_replies||0)).toLocaleString()}</td><td className="p-3">{Number(row.ai_replies||0).toLocaleString()}</td><td className="p-3">{formatDateTime(row.updated_at)}</td></tr>):<tr><td colSpan={5} className="p-8 text-center text-slate-500">No usage records for the current month.</td></tr>}</tbody>
                </table>
              </div>
            </>}
            {adminSection === 'health' && <>
              {serverTotalsError&&<p role="alert" className="sm:col-span-2 lg:col-span-4 text-rose-700">{serverTotalsError}</p>}
              <Metric label="Message claims (exact)" value={serverTotals?.claims ?? '—'}/>
              <Metric label="Stored documents (exact)" value={serverTotals?.documents ?? '—'}/>
              <Metric label="Runtime contexts (exact)" value={serverTotals?.runtimeContexts ?? '—'}/>
              <Metric label="DM history threads (exact)" value={serverTotals?.dmHistory ?? '—'}/>
              <div className="sm:col-span-2 lg:col-span-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Automation</th><th className="p-3">Status</th><th className="p-3">Instagram user ID</th><th className="p-3">Last updated</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{(platformData?.runtimeContexts||[]).length?platformData.runtimeContexts.map((row:any)=><tr key={row.ig_user_id}><td className="p-3 font-semibold">{row.automation?.name||row.automation_id||'—'}</td><td className="p-3">{row.automation?.status||'Unknown'}</td><td className="p-3 font-mono text-xs">{row.ig_user_id}</td><td className="p-3">{formatDateTime(row.updated_at)}</td></tr>):<tr><td colSpan={4} className="p-8 text-center text-slate-500">No recent runtime contexts returned.</td></tr>}</tbody>
                </table>
              </div>
            </>}
            {adminSection === 'plans' && <div className="sm:col-span-2 lg:col-span-4 grid gap-4 lg:grid-cols-2">{(platformData?.plans || []).map((plan:any) => { const p=planDrafts[plan.id] || plan; const field=(key:string,label:string)=><label className="text-xs font-bold text-slate-600">{label}<input type="number" value={p[key] ?? ''} onChange={e=>{setPlanSaveStatus(s=>({...s,[plan.id]:undefined as any}));setPlanSaveMessage(s=>({...s,[plan.id]:''}));setPlanDrafts((d:any)=>({...d,[plan.id]:{...p,[key]:e.target.value}}));}} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"/></label>; return <div key={plan.id} className="rounded-2xl border border-slate-200 p-5"><div className="mb-4 flex items-center justify-between"><div><p className="text-lg font-black text-slate-900">{p.name}</p><p className="text-xs text-slate-400">{plan.id}</p></div><label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={Boolean(p.is_active)} onChange={e=>setPlanDrafts((d:any)=>({...d,[plan.id]:{...p,is_active:e.target.checked}}))}/> Active</label></div><label className="mb-3 block text-xs font-bold text-slate-600">Display name<input value={p.name||''} onChange={e=>setPlanDrafts((d:any)=>({...d,[plan.id]:{...p,name:e.target.value}}))} maxLength={64} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"/></label><div className="grid grid-cols-2 gap-3">{field('price_inr','Price ₹')}{field('billing_days','Billing days')}{field('total_messages','Standard replies · DM/comment/story')}{field('ai_replies','AI replies (separate)')}{field('instagram_accounts','Instagram accounts')}{field('automations_limit','Automations (blank = unlimited)')}</div><p className="my-3 text-xs text-slate-500">Standard and AI monthly reply quotas are independent. Price changes apply to new Cashfree orders; existing orders keep their original amount.</p><button onClick={()=>savePlan(p)} disabled={savingPlan===plan.id} className="mt-4 w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white disabled:opacity-50">{savingPlan===plan.id?'Saving...':'Save Plan'}</button>{planSaveStatus[plan.id]==='saved'&&<p role="status" className="mt-3 flex items-center gap-2 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4"/>Saved and verified in Database</p>}{planSaveStatus[plan.id]==='error'&&<p role="alert" className="mt-3 text-xs font-semibold text-rose-700">{planSaveMessage[plan.id]}</p>}</div>})}</div>}
            {adminSection === 'activity' && <div className="sm:col-span-2 lg:col-span-4 space-y-3">
              {historyError&&<p role="alert" className="text-rose-700">{historyError}</p>}
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="p-3">Action</th><th className="p-3">Entity</th><th className="p-3">Administrator</th><th className="p-3">Date</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyLoading?<tr><td colSpan={4} className="p-8 text-center text-slate-500">Loading audit records…</td></tr>:historyRows.length?historyRows.map((log:any)=><tr key={log.id}><td className="p-3 font-semibold text-slate-900">{log.action||'—'}</td><td className="p-3">{log.entity_type||'—'}{log.entity_id?' · '+log.entity_id:''}</td><td className="p-3">{log.admin_email||'—'}</td><td className="p-3 whitespace-nowrap">{formatDateTime(log.created_at)}</td></tr>):<tr><td colSpan={4} className="p-8 text-center text-slate-500">No admin changes recorded on this page.</td></tr>}
                  </tbody>
                </table>
              </div>
              {!historyLoading&&<div className="flex items-center gap-3"><button type="button" disabled={historyPage===0} onClick={()=>setHistoryPage(p=>Math.max(0,p-1))}>Previous</button><span>Page {historyPage+1}</span><button type="button" disabled={!historyHasMore} onClick={()=>setHistoryPage(p=>p+1)}>Next</button></div>}
            </div>}
            {adminSection === 'support' && <div className="sm:col-span-2 lg:col-span-4"><AdminSupportDesk /></div>}
            {adminSection === 'payments' && <div className="sm:col-span-2 lg:col-span-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-bold text-slate-950">Verified payment orders</h3>
              <p className="mt-1 text-xs text-slate-500">Only Cashfree-verified paid orders can activate a subscription. Pending orders do not grant access.</p>
              <table className="mt-4 w-full min-w-[690px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Date</th><th className="p-3">Plan</th><th className="p-3">Amount</th><th className="p-3">Order status</th><th className="p-3">Activation</th><th className="p-3">Order reference</th></tr></thead><tbody>{historyRows.map((o:any)=><tr key={o.order_id} className="border-t border-slate-100"><td className="p-3">{formatDateTime(o.created_at)}</td><td className="p-3 font-semibold">{o.plan_id}</td><td className="p-3">₹{Number(o.amount_inr).toLocaleString('en-IN')}</td><td className="p-3">{o.status}</td><td className="p-3">{o.activation_status}</td><td className="p-3 font-mono text-[11px]">{o.order_id}</td></tr>)}</tbody></table>
              {historyError&&<p role="alert" className="p-3 text-rose-700">{historyError}</p>}{historyLoading?<p className="p-3">Loading payment orders…</p>:!historyRows.length&&<p className="py-8 text-center text-sm text-slate-500">No payment orders on this page.</p>}<div className="flex items-center gap-3 p-3"><button disabled={historyPage===0} onClick={()=>setHistoryPage(p=>Math.max(0,p-1))}>Previous</button><span>Page {historyPage+1}</span><button disabled={!historyHasMore} onClick={()=>setHistoryPage(p=>p+1)}>Next</button></div>
            </div>}
            {adminSection === 'settings' && <div className="sm:col-span-2 lg:col-span-4"><AdminEmailPreferences/></div>}
          </div>
        </div>
      )}

      {adminSection === 'users' && <>
      {/* DETAILED USERS TABLE */}
      {/* ---------------------------------------------------- */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Table Controls Bar */}
        <div className="p-5 border-b border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Search bar */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by email, name, Instagram handle..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs md:text-sm text-slate-900 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All ({data?.users?.length || 0})
            </button>

            <button
              onClick={() => setStatusFilter('connected')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'connected'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Connected ({totalConnectedInstagram})</span>
            </button>

            <button
              onClick={() => setStatusFilter('disconnected')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'disconnected'
                  ? 'bg-slate-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Not Connected</span>
            </button>

            <button
              onClick={() => setStatusFilter('admins')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'admins'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admins</span>
            </button>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs md:text-sm text-slate-700">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-bold uppercase tracking-wider select-none">
              <tr>
                {/* 1. Email/Gmail ID */}
                <th className="py-3.5 px-4 font-bold">
                  <button
                    onClick={() => handleSort('email')}
                    className="flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Email / Gmail ID</span>
                    {sortBy === 'email' ? (
                      sortOrder === 'asc' ? <ChevronUp className="w-3 h-3 text-indigo-600" /> : <ChevronDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                </th>

                {/* 2. Signup Date */}
                <th className="py-3.5 px-4 font-bold">
                  <button
                    onClick={() => handleSort('signup_date')}
                    className="flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Signup Date</span>
                    {sortBy === 'signup_date' ? (
                      sortOrder === 'asc' ? <ChevronUp className="w-3 h-3 text-indigo-600" /> : <ChevronDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                </th>

                {/* 3. Last Login Date & Time */}
                <th className="py-3.5 px-4 font-bold">
                  <button
                    onClick={() => handleSort('last_login')}
                    className="flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Last Login Date & Time</span>
                    {sortBy === 'last_login' ? (
                      sortOrder === 'asc' ? <ChevronUp className="w-3 h-3 text-indigo-600" /> : <ChevronDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                </th>

                {/* 4. Connected Instagram Account */}
                <th className="py-3.5 px-4 font-bold">
                  <span>Connected Instagram Account</span>
                </th>

                {/* 5. Instagram Connection Date */}
                <th className="py-3.5 px-4 font-bold">
                  <span>Connection Date</span>
                </th>

                {/* 6. Total DMs Sent */}
                <th className="py-3.5 px-4 font-bold">
                  <button
                    onClick={() => handleSort('dms')}
                    className="flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Total DMs Sent</span>
                    {sortBy === 'dms' ? (
                      sortOrder === 'asc' ? <ChevronUp className="w-3 h-3 text-indigo-600" /> : <ChevronDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                </th>

                {/* 7. Total Automations Created */}
                <th className="py-3.5 px-4 font-bold">
                  <button
                    onClick={() => handleSort('automations')}
                    className="flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Automations</span>
                    {sortBy === 'automations' ? (
                      sortOrder === 'asc' ? <ChevronUp className="w-3 h-3 text-indigo-600" /> : <ChevronDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                </th>

                {/* 8. Account Status */}
                <th className="py-3.5 px-4 font-bold text-center">
                  <span>Account Status</span>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="w-6 h-6 animate-spin text-indigo-600" />
                      <p className="font-semibold text-sm">Aggregating users and activity stats from Supabase...</p>
                    </div>
                  </td>
                </tr>
              ) : filteredAndSortedUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                      <Users className="w-10 h-10 text-slate-300" />
                      <p className="font-bold text-slate-800 text-sm">No users found</p>
                      <p className="text-xs text-slate-500">
                        {searchQuery
                          ? `No users matched "${searchQuery}". Try clearing your search.`
                          : 'No user profiles currently registered in Supabase.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                visibleUsers.map((item) => {
                  const isConnected = item.instagram?.status === 'active' && Boolean(item.instagram?.username);
                  const isOwner = item.role === 'admin';

                  return (
                    <tr
                      key={item.uid}
                      onClick={() => setSelectedUser(item)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                    >
                      {/* 1. Email / Gmail ID */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <UserAvatar
                            src={item.photoURL}
                            name={item.displayName || item.email}
                            size="md"
                            className="shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-slate-900 truncate">{item.displayName || 'User'}</p>
                              {isOwner && (
                                <span className="px-1.5 py-0.2 text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300/60 rounded">
                                  Owner
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 font-mono truncate">{item.email}</p><div className="flex gap-3 text-xs text-indigo-700">{['Open Now','Give AI Replies'].map((label,i)=>i===0?
  <button key={label} className="font-semibold underline" onClick={async event=>{event.stopPropagation();try{await adminToolsRequest('admin-support-start',{workspaceId:item.uid});window.location.assign('/');}catch(err:any){setError(err?.message||'Could not open the customer workspace.');}}}>Open Real Workspace</button>:
  <a key={label} target="_blank" rel="noopener noreferrer" onClick={event=>event.stopPropagation()} href={'/admin?customer='+encodeURIComponent(item.email||item.uid)+'#allowance'}>{label}</a>)}</div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Signup Date */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-900">{formatDate(item.first_login_at)}</p>
                          <p className="text-xs text-slate-400">{formatRelativeTime(item.first_login_at)}</p>
                        </div>
                      </td>

                      {/* 3. Last Login Date & Time */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-slate-900">{formatDateTime(item.last_login_at)}</p>
                          <p className="text-xs text-slate-400">{formatRelativeTime(item.last_login_at)}</p>
                        </div>
                      </td>

                      {/* 4. Connected Instagram Account */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {isConnected ? (
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 p-0.5 shrink-0">
                              <UserAvatar
                                src={item.instagram?.profile_pic_url}
                                name={item.instagram?.username || 'IG'}
                                size="sm"
                                className="w-full h-full rounded-full"
                              />
                            </div>
                            <div>
                              <p className="font-bold text-slate-900">@{item.instagram?.username}</p>
                              {item.instagram?.followers_count !== undefined && (
                                <p className="text-[11px] text-slate-400">
                                  {item.instagram.followers_count.toLocaleString()} followers
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                            Not Connected
                          </span>
                        )}
                      </td>

                      {/* 5. Instagram Connection Date */}
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-600">
                        {isConnected && item.instagram?.connected_at ? (
                          <div className="space-y-0.5">
                            <p className="font-semibold text-slate-900">{formatDate(item.instagram.connected_at)}</p>
                            <p className="text-[11px] text-slate-400">{formatRelativeTime(item.instagram.connected_at)}</p>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      {/* 6. Total DMs Sent */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-slate-900 text-sm">
                            {(item.stats?.total_dms_sent || 0).toLocaleString()}
                          </span>
                          {item.stats?.total_dms_sent && item.stats.total_dms_sent > 0 ? (
                            <span className="text-[11px] text-blue-600 font-bold bg-blue-50 px-1.5 py-0.5 rounded">
                              DMs
                            </span>
                          ) : null}
                        </div>
                      </td>

                      {/* 7. Total Automations Created */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-slate-900 text-sm">
                            {(item.stats?.total_automations || 0).toLocaleString()}
                          </span>
                          {item.stats?.total_automations && item.stats.total_automations > 0 ? (
                            <span className="text-[11px] text-violet-600 font-bold bg-violet-50 px-1.5 py-0.5 rounded">
                              rules
                            </span>
                          ) : null}
                        </div>
                      </td>

                      {/* 8. Account Status (Active = green, Not Connected / Inactive = gray) */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {isConnected ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300/60 shadow-2xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                            Inactive
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer Summary */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            Showing <strong className="text-slate-900 font-semibold">{filteredAndSortedUsers.length ? usersPage*usersPageSize+1 : 0}–{Math.min((usersPage+1)*usersPageSize,filteredAndSortedUsers.length)}</strong> of{' '}
            <strong className="text-slate-900 font-semibold">{data?.users?.length || 0}</strong> registered accounts
          </div>

          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              {totalConnectedInstagram} Active Instagram Accounts
            </span>
            <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span>
              {totalDmsSentCombined.toLocaleString()} Automated DMs Sent
            </span>
            <div className="admin-users-pagination">
              <button type="button" disabled={usersPage===0} onClick={()=>setUsersPage(page=>Math.max(0,page-1))}>Previous</button>
              <span>Page {usersPage+1} of {totalUserPages}</span>
              <button type="button" disabled={usersPage+1>=totalUserPages} onClick={()=>setUsersPage(page=>Math.min(totalUserPages-1,page+1))}>Next</button>
            </div>
          </div>
        </div>
      </div>

      </>}

        </main>
      </div>

      {/* USER DETAIL MODAL */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-3">
                <UserAvatar
                  src={selectedUser.photoURL}
                  name={selectedUser.displayName || selectedUser.email}
                  size="lg"
                />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-black text-slate-900">{selectedUser.displayName || 'User'}</h3>
                    {selectedUser.role === 'admin' && (
                      <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300/60 rounded-full">
                        Admin Owner
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-mono">{selectedUser.email}</p>
                </div>
              </div>

              <button
                onClick={() => setSelectedUser(null)}
                className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer shadow-2xs"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 text-xs text-slate-700 max-h-[70vh] overflow-y-auto">
              {/* Instagram Channel Section */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                    <Instagram className="w-4 h-4 text-pink-600" />
                    Connected Instagram Channel
                  </span>
                  {selectedUser.instagram?.status === 'active' && selectedUser.instagram?.username ? (
                    <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 font-bold rounded-full text-[10px] border border-emerald-300/60">
                      Active
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 bg-slate-200 text-slate-600 font-bold rounded-full text-[10px]">
                      Not Connected
                    </span>
                  )}
                </div>

                {selectedUser.instagram?.username ? (
                  <div className="flex items-center gap-3 pt-1">
                    <UserAvatar
                      src={selectedUser.instagram.profile_pic_url}
                      name={selectedUser.instagram.username}
                      size="md"
                    />
                    <div>
                      <p className="font-black text-slate-900 text-sm">@{selectedUser.instagram.username}</p>
                      <p className="text-slate-500 text-xs">
                        Connected: {formatDateTime(selectedUser.instagram.connected_at)} ({formatRelativeTime(selectedUser.instagram.connected_at)})
                      </p>
                      {selectedUser.instagram.followers_count !== undefined && (
                        <p className="text-slate-500 text-xs">
                          Followers: {selectedUser.instagram.followers_count.toLocaleString()}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500 text-xs italic">
                    This user has not yet connected an Instagram business or creator account.
                  </p>
                )}
              </div>

              {/* Usage Stats Breakdown */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-blue-50/60 border border-blue-100 rounded-xl text-center">
                  <p className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">Total DMs Sent</p>
                  <p className="text-xl font-black text-blue-700 mt-0.5">
                    {(selectedUser.stats?.total_dms_sent || 0).toLocaleString()}
                  </p>
                </div>

                <div className="p-3 bg-violet-50/60 border border-violet-100 rounded-xl text-center">
                  <p className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">Automations</p>
                  <p className="text-xl font-black text-violet-700 mt-0.5">
                    {(selectedUser.stats?.total_automations || 0).toLocaleString()}
                  </p>
                </div>

                <div className="p-3 bg-indigo-50/60 border border-indigo-100 rounded-xl text-center">
                  <p className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">Contacts</p>
                  <p className="text-xl font-black text-indigo-700 mt-0.5">
                    {(selectedUser.stats?.total_contacts || 0).toLocaleString()}
                  </p>
                </div>
              </div>

              {/* Account Timeline & Metadata */}
              <div className="space-y-2 border-t border-slate-100 pt-4">
                <p className="font-bold text-slate-900 uppercase tracking-wider text-[11px]">
                  Account Activity & Timestamps
                </p>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <p className="text-slate-400 text-[10px] uppercase font-bold">Signup / First Login</p>
                    <p className="font-bold text-slate-800 mt-0.5">{formatDateTime(selectedUser.first_login_at)}</p>
                    <p className="text-slate-500 text-[11px]">{formatRelativeTime(selectedUser.first_login_at)}</p>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <p className="text-slate-400 text-[10px] uppercase font-bold">Last Login Date & Time</p>
                    <p className="font-bold text-slate-800 mt-0.5">{formatDateTime(selectedUser.last_login_at)}</p>
                    <p className="text-slate-500 text-[11px]">{formatRelativeTime(selectedUser.last_login_at)}</p>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <p className="text-slate-400 text-[10px] uppercase font-bold">Supabase User UID</p>
                  <p className="font-mono text-slate-700 text-xs break-all mt-0.5">{selectedUser.uid}</p>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setSelectedUser(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
