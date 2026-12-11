'use client';

import React from 'react';
import { 
  LayoutDashboard, Target, Activity, BarChart2, Layers, ShieldAlert, 
  Settings, FolderKanban, Users, ClipboardList, RefreshCw, Sparkles,
  ChevronLeft, ChevronRight, UserCheck, Calendar, X, CheckCircle2,
  AlertTriangle, Database
} from 'lucide-react';
import { formatVNDFull } from '@/lib/metrics';
import AccountMultiSelect from '@/components/AccountMultiSelect';
import { CONFIGURED_GRADES, formatGradeLabel, mergeAndSortGrades } from '@/lib/kpiScope';

// Tabs imports
import OverviewTab from '@/components/OverviewTab';
import ExecutiveTab from '@/components/ExecutiveTab';
import OptimizationTab from '@/components/OptimizationTab';
import ContentTab from '@/components/ContentTab';
import FunnelTab from '@/components/FunnelTab';
import KpiTab from '@/components/KpiTab';
import MappingTab from '@/components/MappingTab';
import ConnectionTab from '@/components/ConnectionTab';
import AuditTab from '@/components/AuditTab';
import DiagnosisTab from '@/components/DiagnosisTab';

type SidebarTab = 
  | 'overview' 
  | 'executive' 
  | 'optimization' 
  | 'content' 
  | 'funnel' 
  | 'kpis' 
  | 'mapping' 
  | 'connections' 
  | 'audit'
  | 'diagnosis';

interface AdAccountOption {
  accountId: string;
  accountName: string;
  currency?: string;
  timezoneName?: string;
  status?: string | null;
}

interface ConnectionItem {
  id: string;
  connectionName: string;
  adAccounts?: AdAccountOption[];
}

export default function DashboardPage() {
  const [activeTab, setActiveTab] = React.useState<SidebarTab>('overview');
  const gradeLocked = activeTab === 'overview' || activeTab === 'executive';
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(true);
  
  // Single-user authentication state
  const [isAuthenticated, setIsAuthenticated] = React.useState<boolean | null>(null);
  const [loginPassword, setLoginPassword] = React.useState('');
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [loggingIn, setLoggingIn] = React.useState(false);

  // Global Filters
  // Applied account filter (Meta account IDs, act_...). Empty = all accounts.
  const [selectedAccountIds, setSelectedAccountIds] = React.useState<string[]>([]);
  const accountIdsParam = selectedAccountIds.join(',');
  const [dateFrom, setDateFrom] = React.useState('2026-12-01');
  const [dateTo, setDateTo] = React.useState('2026-12-04');
  const [campus, setCampus] = React.useState('');
  const [grade, setGrade] = React.useState('');
  const [source] = React.useState('');
  
  const [triggerRefresh, setTriggerRefresh] = React.useState(0);
  const [syncing, setSyncing] = React.useState(false);
  const [seeding, setSeeding] = React.useState(false);
  const [demoResetEnabled, setDemoResetEnabled] = React.useState(false);
  const [accountsList, setAccountsList] = React.useState<AdAccountOption[]>([]);
  const [gradeOptions, setGradeOptions] = React.useState<string[]>([...CONFIGURED_GRADES]);
  // Accounts in scope: the selected ones, or every listed account when "all" is selected.
  const scopedAccountCount = selectedAccountIds.length > 0 ? selectedAccountIds.length : accountsList.length;

  // Sync Now Modal state
  interface DailyChunkData {
    date: string;
    status: 'SUCCESS' | 'FAILED' | 'UNPROCESSED';
    insightsCount: number;
    spend: number;
    impressions: number;
    clicks: number;
    durationMs: number;
    fromCheckpoint?: boolean;
    error?: string;
  }

  interface SyncResultData {
    success: boolean;
    status?: 'SUCCESS' | 'PARTIAL' | 'FAILED';
    jobId: string;
    jobType: string;
    adAccountId: string;
    accountName: string;
    dateRange: { since: string; until: string };
    datesSummary?: {
      totalDates: number;
      successfulCount: number;
      failedCount: number;
      unprocessedCount: number;
      successfulDates: string[];
      failedDates: Array<{ date: string; error: string; metaErrorCode?: number }>;
      unprocessedDates: string[];
    };
    chunks?: DailyChunkData[];
    counts: {
      campaignsUpserted: number;
      adsetsUpserted: number;
      adsUpserted: number;
      insightsUpserted: number;
    };
    metrics: {
      totalSpend: number;
      totalImpressions: number;
      totalClicks: number;
    };
    timings?: Record<string, number>;
    executionTimeMs: number;
    error?: string;
  }
  const [showSyncModal, setShowSyncModal] = React.useState(false);
  const [syncModalAccount, setSyncModalAccount] = React.useState(''); // Meta account ID (act_...)
  const [syncModalDateFrom, setSyncModalDateFrom] = React.useState('2026-10-01');
  const [syncModalDateTo, setSyncModalDateTo] = React.useState('2026-10-31');
  const [syncForce, setSyncForce] = React.useState(false);
  const [syncMode, setSyncMode] = React.useState<'resume' | 'full'>('resume');
  const [syncParentJobId, setSyncParentJobId] = React.useState<string | undefined>(undefined);
  const [syncResultData, setSyncResultData] = React.useState<SyncResultData | null>(null);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  // Which button started the running sync (main modal button vs. orange "resume remaining dates").
  const [syncTrigger, setSyncTrigger] = React.useState<'main' | 'resume'>('main');
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);

  // Elapsed timer for the sync modal buttons. Derived from Date.now() - startedAt on every tick,
  // so it stays accurate even when the browser throttles timers in a background tab.
  React.useEffect(() => {
    if (!syncing || !showSyncModal) return;
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(id);
      setElapsedSeconds(0); // sync finished / failed, or the modal was closed
    };
  }, [syncing, showSyncModal]);

  const elapsedLabel = (
    <span className="tabular-nums">
      {String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:{String(elapsedSeconds % 60).padStart(2, '0')}
    </span>
  );

  const handleOpenSyncModal = () => {
    setShowSyncModal(true);
    setSyncParentJobId(undefined);
    setSyncMode('resume');
    setSyncError(null);
  };

  const handleResumeFromHistory = (job: { id: string; adAccountId?: string | null; dateFrom?: string | null; dateTo?: string | null }) => {
    if (job.adAccountId) setSyncModalAccount(job.adAccountId);
    if (job.dateFrom) setSyncModalDateFrom(job.dateFrom.split('T')[0]);
    if (job.dateTo) setSyncModalDateTo(job.dateTo.split('T')[0]);
    setSyncParentJobId(job.id);
    setSyncMode('resume');
    setShowSyncModal(true);
    setSyncError(null);
  };

  const handleExecuteSyncNow = async () => {
    if (!syncModalAccount) {
      setSyncError('Vui lòng chọn tài khoản quảng cáo cần đồng bộ.');
      return;
    }
    setSyncing(true);
    setSyncError(null);
    setSyncResultData(null);
    try {
      const res = await fetch('/api/meta/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          adAccountId: syncModalAccount,
          dateFrom: syncModalDateFrom,
          dateTo: syncModalDateTo,
          force: syncForce,
          mode: syncMode,
          parentJobId: syncParentJobId,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const rawText = await res.text();
        const shortText = rawText
          ? rawText.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim().slice(0, 150)
          : '';
        if (res.status === 504) {
          setSyncError(
            `[HTTP 504 Gateway Timeout] Yêu cầu bị ngắt do quá thời gian thực thi Serverless trên Vercel. ` +
            `Hệ thống sẽ tự động thu hồi lock an toàn.`
          );
        } else {
          setSyncError(
            `[HTTP ${res.status}] Máy chủ trả về phản hồi không phải JSON (${res.statusText || 'Lỗi server'}). ` +
            `${shortText ? `Chi tiết: ${shortText}` : 'Có thể yêu cầu đã quá thời gian xử lý.'}`
          );
        }
        return;
      }

      let result: Record<string, unknown> | null = null;
      try {
        result = await res.json();
      } catch (jsonErr: unknown) {
        setSyncError(`[HTTP ${res.status}] Không thể đọc phản hồi JSON: ${(jsonErr as Error).message}`);
        return;
      }

      if (res.ok && result?.success) {
        setSyncResultData(result.data as SyncResultData);
        setTriggerRefresh(prev => prev + 1);
      } else {
        const parseErr = (err: unknown): string => {
          if (!err) return 'Đồng bộ dữ liệu Meta thất bại';
          if (typeof err === 'string') return err;
          if (typeof err === 'object') {
            const o = err as Record<string, unknown>;
            if (typeof o.message === 'string') return o.message;
            if (typeof o.error === 'string') return o.error;
            if (typeof o.error === 'object' && o.error !== null) {
              const nested = o.error as Record<string, unknown>;
              if (typeof nested.message === 'string') return nested.message;
              if (typeof nested.code === 'string') return `[${nested.code}] ${nested.message || JSON.stringify(nested)}`;
            }
            if (typeof o.code === 'string' && typeof o.message === 'string') return `[${o.code}] ${o.message}`;
            try {
              const s = JSON.stringify(err);
              return s === '{}' ? 'Đồng bộ dữ liệu Meta thất bại' : s;
            } catch {
              return 'Đồng bộ dữ liệu Meta thất bại';
            }
          }
          return String(err);
        };

        const errorMsg = parseErr(result?.error || result);
        const codeInfo = result?.errorCode ? `[${result.errorCode}] ` : '';
        const stageInfo = result?.stage ? `(Giai đoạn: ${result.stage}) ` : '';
        const idInfo = result?.correlationId ? `[ID: ${String(result.correlationId).slice(0, 8)}] ` : '';
        setSyncError(`${codeInfo}${stageInfo}${idInfo}${errorMsg}`);
      }
    } catch (err: unknown) {
      const parseCatchErr = (e: unknown): string => {
        if (!e) return 'Lỗi mạng khi thực hiện đồng bộ';
        if (typeof e === 'string') return e;
        if (e instanceof Error) return e.message;
        if (typeof e === 'object') {
          const o = e as Record<string, unknown>;
          if (typeof o.message === 'string') return o.message;
          try { return JSON.stringify(e); } catch { return 'Lỗi mạng khi thực hiện đồng bộ'; }
        }
        return String(e);
      };

      const rawMsg = parseCatchErr(err);
      if (rawMsg.includes('The string did not match the expected pattern') || rawMsg.includes('JSON')) {
        setSyncError('Phản hồi từ máy chủ không đúng định dạng JSON (có thể do Vercel Function timeout hoặc phản hồi HTML). Vui lòng thử lại.');
      } else {
        setSyncError(rawMsg);
      }
    } finally {
      setSyncing(false);
    }
  };

  // Check auth session on mount
  React.useEffect(() => {
    async function checkAuth() {
      try {
        const res = await fetch('/api/auth/me');
        const data = await res.json();
        setIsAuthenticated(!!data.user);
      } catch {
        setIsAuthenticated(false);
      }
    }
    checkAuth();
  }, []);

  // Fetch Accounts to populate dropdown
  React.useEffect(() => {
    if (!isAuthenticated) return;
    let ignore = false;
    async function loadAccounts() {
      try {
        const res = await fetch('/api/meta/connections');
        const data = (await res.json()) as { connections?: ConnectionItem[] };
        if (!ignore && data.connections) {
          const map = new Map<string, AdAccountOption>();
          data.connections.forEach(conn => {
            if (conn.adAccounts) {
              conn.adAccounts.forEach(acc => {
                map.set(acc.accountId, acc);
              });
            }
          });
          setAccountsList(Array.from(map.values()));
        }

        const demoRes = await fetch('/api/sync/seed');
        if (demoRes.ok) {
          const demoData = (await demoRes.json()) as { enabled?: boolean };
          if (!ignore) setDemoResetEnabled(demoData.enabled === true);
        }

        const gradeRes = await fetch('/api/filters/grades');
        if (gradeRes.ok) {
          const gradeData = (await gradeRes.json()) as { grades?: string[] };
          if (!ignore && Array.isArray(gradeData.grades)) {
            setGradeOptions(mergeAndSortGrades(gradeData.grades));
          }
        }
      } catch {
        // Ignored
      }
    }

    loadAccounts();
    return () => {
      ignore = true;
    };
  }, [triggerRefresh, isAuthenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginPassword.trim()) {
      setLoginError('Vui lòng nhập mật khẩu');
      return;
    }
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setIsAuthenticated(true);
        setTriggerRefresh(prev => prev + 1);
      } else {
        setLoginError(data.error || 'Mật khẩu không chính xác');
      }
    } catch (err: unknown) {
      setLoginError((err as Error).message || 'Lỗi kết nối máy chủ');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setIsAuthenticated(false);
    }
  };

  const handleSeedDemoData = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      const res = await fetch('/api/sync/seed', { method: 'POST' });
      const result = await res.json();
      if (result.success) {
        setTriggerRefresh(prev => prev + 1);
        alert('Database đã được Reset & Ghi nạp dữ liệu Mock mẫu hoàn chỉnh.');
      } else {
        alert(result.error || 'Seed failed');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      alert('Error: ' + message);
    } finally {
      setSeeding(false);
    }
  };

  // Single-user navigation items (all unlocked)
  const navigationItems = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'executive', label: 'Executive Dashboard', icon: Target },
    { key: 'optimization', label: 'Ads Optimization', icon: Activity },
    { key: 'content', label: 'Content Performance', icon: BarChart2 },
    { key: 'funnel', label: 'Funnel Analysis', icon: Layers },
    { key: 'diagnosis', label: 'QL Diagnosis', icon: ShieldAlert },
    { key: 'kpis', label: 'KPI Settings', icon: FolderKanban },
    { key: 'mapping', label: 'Content Mapping', icon: ClipboardList },
    { key: 'connections', label: 'Meta API Settings', icon: Settings },
    { key: 'audit', label: 'Audit Logs', icon: Users },
  ];

  const renderActiveTabContent = () => {
    const filters = {
      accountIds: accountIdsParam,
      dateFrom,
      dateTo,
      campus,
      grade,
      source
    };
    // DEW-304: Overview / Executive KPIs are locked to grade = 'ALL'.
    const campusLevelFilters = { ...filters, grade: '', accountCount: scopedAccountCount };

    switch (activeTab) {
      case 'overview':
        return <OverviewTab filters={campusLevelFilters} triggerRefresh={triggerRefresh} />;
      case 'executive':
        return (
          <ExecutiveTab 
            filters={campusLevelFilters} 
            currentRole="admin" 
            triggerRefresh={triggerRefresh}
            onRefresh={() => setTriggerRefresh(prev => prev + 1)}
          />
        );
      case 'optimization':
        return <OptimizationTab filters={filters} triggerRefresh={triggerRefresh} />;
      case 'content':
        return (
          <ContentTab 
            filters={{ accountIds: accountIdsParam, dateFrom, dateTo }} 
            triggerRefresh={triggerRefresh}
            onRefresh={() => setTriggerRefresh(prev => prev + 1)}
          />
        );
      case 'funnel':
        return <FunnelTab filters={filters} triggerRefresh={triggerRefresh} />;
      case 'kpis':
        return (
          <KpiTab 
            currentRole="admin" 
            triggerRefresh={triggerRefresh}
            onRefresh={() => setTriggerRefresh(prev => prev + 1)}
          />
        );
      case 'mapping':
        return (
          <MappingTab 
            currentRole="admin" 
            triggerRefresh={triggerRefresh}
            onRefresh={() => setTriggerRefresh(prev => prev + 1)}
          />
        );
      case 'connections':
        return (
          <ConnectionTab 
            currentRole="admin" 
            triggerRefresh={triggerRefresh}
            onRefresh={() => setTriggerRefresh(prev => prev + 1)}
            onResumeJob={handleResumeFromHistory}
          />
        );
      case 'audit':
        return <AuditTab triggerRefresh={triggerRefresh} />;
      case 'diagnosis':
        return <DiagnosisTab filters={filters} triggerRefresh={triggerRefresh} />;
      default:
        return <OverviewTab filters={campusLevelFilters} triggerRefresh={triggerRefresh} />;
    }
  };

  // Auth Loading
  if (isAuthenticated === null) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#070b13] text-slate-400 text-xs">
        Đang khởi động hệ thống...
      </div>
    );
  }

  // Single-User Login Gate
  if (isAuthenticated === false) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#070b13] p-4 selection:bg-indigo-500 selection:text-white">
        <div className="max-w-sm w-full bg-slate-900/90 border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex p-3 bg-indigo-600/10 border border-indigo-500/20 rounded-2xl text-indigo-400 mb-2">
              <Sparkles className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-black text-slate-100 tracking-tight">DeweyMKTapp</h1>
            <p className="text-xs text-slate-400">Marketing Analytics & Meta Ads Optimization</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-3xs font-extrabold uppercase text-slate-400 mb-1.5">
                Mật khẩu truy cập
              </label>
              <input
                type="password"
                value={loginPassword}
                onChange={e => setLoginPassword(e.target.value)}
                placeholder="Nhập mật khẩu..."
                className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                autoFocus
              />
            </div>

            {loginError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-3xs text-rose-400 font-medium">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all"
            >
              {loggingIn ? 'Đang xác thực...' : 'Đăng nhập Dashboard'}
            </button>
          </form>

          <div className="text-center text-4xs text-slate-500 font-mono">
            Single-User Protected Environment • The Dewey Schools
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#070b13] text-slate-100 font-sans selection:bg-indigo-500 selection:text-white overflow-x-hidden">
      
      {/* SIDEBAR NAVIGATION */}
      <aside className={`fixed inset-y-0 left-0 z-50 bg-slate-900/40 backdrop-blur-3xl border-r border-slate-800/80 flex flex-col justify-between transition-all duration-300 ${isSidebarOpen ? 'w-64' : 'w-20'}`}>
        <div>
          {/* Logo & Toggle */}
          <div className="p-5 flex items-center justify-between">
            {isSidebarOpen ? (
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-indigo-600 rounded-xl shadow-lg shadow-indigo-600/30">
                  <Sparkles className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h1 className="font-black text-sm tracking-tight text-slate-100">DeweyMKTapp</h1>
                  <span className="text-4xs text-slate-500 font-bold block uppercase tracking-wider">Internal Ads Ops</span>
                </div>
              </div>
            ) : (
              <div className="mx-auto p-2 bg-indigo-600 rounded-xl">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
            )}
            
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-1 hover:bg-slate-800 text-slate-500 hover:text-slate-300 rounded-lg transition-all"
            >
              {isSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>

          {/* Nav Links */}
          <nav className="px-3 space-y-1">
            {navigationItems.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.key;
              
              return (
                <button
                  key={item.key}
                  onClick={() => setActiveTab(item.key as SidebarTab)}
                  className={`w-full flex items-center space-x-3.5 px-4 py-3 text-xs font-bold rounded-xl transition-all ${isActive ? 'bg-indigo-600/95 text-white shadow-lg shadow-indigo-600/25 border-l-3 border-indigo-400' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/20'}`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-350'}`} />
                  {isSidebarOpen && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer info */}
        <div className="p-4 border-t border-slate-800/60">
          {isSidebarOpen ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-4xs text-slate-500">
                <span>Database</span>
                <span className="text-emerald-400 font-bold">Neon Postgres</span>
              </div>
              <div className="flex items-center justify-between text-4xs text-slate-500">
                <span>API Status</span>
                <span className="text-emerald-400 font-bold">v25.0 Live</span>
              </div>
            </div>
          ) : (
            <div className="w-2 h-2 rounded-full bg-emerald-500 mx-auto" />
          )}
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className={`flex-1 transition-all duration-300 ${isSidebarOpen ? 'pl-64' : 'pl-20'} min-h-screen flex flex-col`}>
        
        {/* TOP FILTER BAR */}
        <header className="sticky top-0 z-40 bg-[#070b13]/80 backdrop-blur-xl border-b border-slate-800/80 px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            {/* Ad Account Selector */}
            <div className="flex items-center space-x-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 shadow-inner">
              <span className="text-3xs text-slate-400 font-bold uppercase tracking-wider">Account:</span>
              <AccountMultiSelect
                accounts={accountsList.map(acc => ({
                  accountId: acc.accountId,
                  accountName: acc.accountName || acc.accountId,
                  currency: acc.currency,
                  status: acc.status,
                }))}
                value={selectedAccountIds}
                onApply={setSelectedAccountIds}
              />
            </div>

            {/* Campus Selector */}
            <div className="flex items-center space-x-1.5 bg-slate-900/50 border border-slate-800/60 rounded-xl px-3 py-1.5">
              <span className="text-3xs text-slate-400 font-bold">Campus:</span>
              <select 
                value={campus}
                onChange={e => setCampus(e.target.value)}
                className="bg-transparent border-0 text-slate-200 text-3xs font-semibold focus:outline-none"
              >
                <option value="" className="bg-slate-900">Tất cả</option>
                <option value="CG" className="bg-slate-900">Cầu Giấy</option>
                <option value="THT" className="bg-slate-900">Tây Hồ Tây</option>
                <option value="OP" className="bg-slate-900">Ocean Park</option>
                <option value="HP" className="bg-slate-900">Hải Phòng</option>
                <option value="HO" className="bg-slate-900">Head Office</option>
              </select>
            </div>

            {/* Grade Selector — disabled on Overview / Executive (KPI locked to grade = 'ALL', DEW-304) */}
            <div
              className={`flex items-center space-x-1.5 bg-slate-900/50 border border-slate-800/60 rounded-xl px-3 py-1.5 ${gradeLocked ? 'opacity-50' : ''}`}
              title={gradeLocked ? 'KPI trên Overview / Executive tính theo cấp cơ sở & toàn hệ thống (grade = ALL). Bộ lọc khối tạm hoãn.' : undefined}
            >
              <span className="text-3xs text-slate-400 font-bold">Grade:</span>
              <select 
                value={gradeLocked ? '' : grade}
                onChange={e => setGrade(e.target.value)}
                disabled={gradeLocked}
                aria-label="Lọc theo khối"
                className="bg-transparent border-0 text-slate-200 text-3xs font-semibold focus:outline-none disabled:cursor-not-allowed"
              >
                <option value="" className="bg-slate-900">Tất cả khối</option>
                {gradeOptions.map(g => (
                  <option key={g} value={g} className="bg-slate-900">
                    {formatGradeLabel(g)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Date Range & Action Buttons */}
          <div className="flex items-center space-x-3">
            <div className="flex items-center space-x-1.5 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-slate-400">
              <Calendar className="w-3.5 h-3.5 text-indigo-400" />
              <input
                type="date"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                className="bg-transparent border-0 text-slate-200 text-3xs focus:outline-none w-20"
              />
              <span className="text-3xs text-slate-600">-</span>
              <input
                type="date"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                className="bg-transparent border-0 text-slate-200 text-3xs focus:outline-none w-20"
              />
            </div>

            {/* Single User Badge & Logout */}
            <div className="flex items-center space-x-2 bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-1.5">
              <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-slate-300 text-3xs font-bold">Admin</span>
              <button
                onClick={handleLogout}
                className="text-4xs text-slate-500 hover:text-rose-400 transition-colors ml-1 font-semibold"
                title="Đăng xuất"
              >
                (Thoát)
              </button>
            </div>

            {/* Sync Now Action */}
            <button
              onClick={handleOpenSyncModal}
              disabled={syncing}
              className="flex items-center space-x-1.5 px-4.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-lg shadow-indigo-600/15 transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
            </button>

            {/* Seed Demo Data Button (only when ENABLE_DEMO_RESET=true outside production) */}
            {demoResetEnabled && (
            <button
              onClick={handleSeedDemoData}
              disabled={seeding}
              className="flex items-center space-x-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 rounded-xl text-3xs font-bold transition-all border border-slate-700"
              title="Reset và nạp lại dữ liệu Mock hoàn chỉnh"
            >
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>{seeding ? 'Seeding...' : 'Reset Demo'}</span>
            </button>
            )}
          </div>
        </header>

        {/* DYNAMIC TAB VIEW */}
        <div className="flex-1 p-8">
          {renderActiveTabContent()}
        </div>

        {/* SYNC NOW MODAL (TASK 2 META SYNC ENGINE) */}
        {showSyncModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full p-6 space-y-5 shadow-2xl my-8">
              <div className="flex items-start justify-between border-b border-slate-800/80 pb-4">
                <div>
                  <div className="flex items-center space-x-2">
                    <Database className="w-5 h-5 text-indigo-400" />
                    <h4 className="text-base font-extrabold text-slate-100">
                      Đồng bộ Dữ liệu Meta Ads vào Neon PostgreSQL
                    </h4>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Trích xuất chiến dịch, nhóm quảng cáo, bài quảng cáo và chỉ số Daily Insights trực tiếp từ Meta Marketing API.
                  </p>
                </div>
                <button
                  onClick={() => setShowSyncModal(false)}
                  className="p-1 text-slate-500 hover:text-slate-300 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Account Selector */}
              <div className="space-y-1.5">
                <label className="text-slate-400 text-3xs font-semibold block uppercase">
                  Tài khoản quảng cáo (Ad Account)
                </label>
                <select
                  value={syncModalAccount}
                  onChange={e => setSyncModalAccount(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-xs focus:outline-none"
                >
                  <option value="" disabled>
                    — Chọn tài khoản —
                  </option>
                  {accountsList.map(a => {
                    const isActive = (a.status || 'ACTIVE').toUpperCase() === 'ACTIVE';
                    return (
                      <option key={a.accountId} value={a.accountId} disabled={!isActive}>
                        {a.accountName} ({a.accountId}){isActive ? '' : ` — [${a.status}]`}
                      </option>
                    );
                  })}
                </select>
                <p className="text-4xs text-slate-500 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  Chỉ tài khoản đã liên kết và ở trạng thái ACTIVE mới được đồng bộ (chỉ đọc từ Meta).
                </p>
              </div>

              {/* Date Range Selection & Quick Presets */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-400 text-3xs font-semibold uppercase">
                    Khoảng thời gian đồng bộ (Date Range)
                  </label>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSyncModalDateFrom('2026-10-01');
                        setSyncModalDateTo('2026-10-31');
                      }}
                      className="px-2 py-0.5 bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 rounded text-4xs font-bold"
                    >
                      Tháng 10/2026 (Nghiệm thu)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        const to = now.toISOString().split('T')[0];
                        const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
                        setSyncModalDateFrom(from);
                        setSyncModalDateTo(to);
                      }}
                      className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded text-4xs font-bold"
                    >
                      7 ngày qua
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 bg-slate-950/40 p-3 rounded-xl border border-slate-850">
                  <div>
                    <label className="text-slate-500 text-4xs font-semibold block mb-1 uppercase">
                      Từ ngày (Date From)
                    </label>
                    <input
                      type="date"
                      value={syncModalDateFrom}
                      onChange={e => setSyncModalDateFrom(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-slate-200 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 text-4xs font-semibold block mb-1 uppercase">
                      Đến ngày (Date To)
                    </label>
                    <input
                      type="date"
                      value={syncModalDateTo}
                      onChange={e => setSyncModalDateTo(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-slate-200 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                {/* Sync Mode selector (Resume vs Full Refresh) */}
                <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-850 space-y-2">
                  <span className="text-slate-400 text-4xs font-semibold block uppercase">
                    Chế độ đồng bộ (Sync Mode)
                  </span>
                  <div className="grid grid-cols-2 gap-2 text-3xs">
                    <button
                      type="button"
                      onClick={() => setSyncMode('resume')}
                      className={`p-2 rounded-lg border text-left flex flex-col gap-0.5 transition-all ${
                        syncMode === 'resume'
                          ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <span className="font-bold">Tiếp tục (Resume)</span>
                      <span className="text-4xs text-slate-500">Bỏ qua ngày đã hoàn thành, chỉ chạy ngày còn thiếu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSyncMode('full');
                        setSyncParentJobId(undefined);
                      }}
                      className={`p-2 rounded-lg border text-left flex flex-col gap-0.5 transition-all ${
                        syncMode === 'full'
                          ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <span className="font-bold">Làm mới (Full Refresh)</span>
                      <span className="text-4xs text-slate-500">Tải lại toàn bộ các ngày từ Meta Graph API</span>
                    </button>
                  </div>
                  {syncParentJobId && (
                    <p className="text-4xs text-amber-400/90 font-mono">
                      Tiếp tục từ Parent Job: {syncParentJobId.slice(0, 8)}
                    </p>
                  )}
                </div>

                {/* Force sync option */}
                <div className="flex items-center space-x-2 px-1">
                  <input
                    type="checkbox"
                    id="syncForceCheck"
                    checked={syncForce}
                    onChange={e => setSyncForce(e.target.checked)}
                    className="rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-0"
                  />
                  <label htmlFor="syncForceCheck" className="text-4xs text-slate-400 cursor-pointer select-none">
                    Bỏ qua bộ đệm checkpoint và ép buộc chạy lại (Force Refresh)
                  </label>
                </div>
              </div>

              {/* Action Button */}
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSyncTrigger('main');
                    handleExecuteSyncNow();
                  }}
                  disabled={syncing}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center space-x-2 shadow-lg"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? <>Đang thực hiện đồng bộ vào Neon... ({elapsedLabel})</> : syncMode === 'resume' ? 'Bắt đầu Đồng bộ / Tiếp tục (Resume)' : 'Bắt đầu Làm mới (Full Refresh)'}</span>
                </button>
              </div>

              {/* Orange resume button while "resume remaining dates" is running
                  (the sync result that holds the original button is cleared at sync start). */}
              {syncing && syncTrigger === 'resume' && (
                <button
                  type="button"
                  disabled={syncing}
                  className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs flex items-center justify-center space-x-2 transition-all shadow-md"
                >
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang đồng bộ nốt các ngày còn lại... ({elapsedLabel})</span>
                </button>
              )}

              {/* Error Message */}
              {syncError && (
                <div className="p-3.5 bg-rose-950/30 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{syncError}</span>
                </div>
              )}

              {/* Sync Result Details */}
              {syncResultData && (
                <div
                  className={`p-4 rounded-2xl border space-y-3 ${
                    syncResultData.status === 'SUCCESS' || (!syncResultData.status && syncResultData.success)
                      ? 'bg-slate-950/60 border-emerald-500/30'
                      : syncResultData.status === 'PARTIAL'
                      ? 'bg-slate-950/60 border-amber-500/30'
                      : 'bg-slate-950/60 border-rose-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 font-bold text-xs">
                      {syncResultData.status === 'SUCCESS' || (!syncResultData.status && syncResultData.success) ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span className="text-emerald-400">
                            Đồng bộ thành công! (Tất cả {syncResultData.datesSummary?.totalDates || 1} ngày hoàn tất)
                          </span>
                        </>
                      ) : syncResultData.status === 'PARTIAL' ? (
                        <>
                          <AlertTriangle className="w-4 h-4 text-amber-400" />
                          <span className="text-amber-400">
                            Đồng bộ một phần (PARTIAL) — {syncResultData.datesSummary?.successfulCount}/{syncResultData.datesSummary?.totalDates} ngày thành công
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4 text-rose-400" />
                          <span className="text-rose-400">
                            Đồng bộ thất bại (FAILED) — 0/{syncResultData.datesSummary?.totalDates || 1} ngày thành công
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-4xs text-slate-500 font-mono">
                      Job: {syncResultData.jobId.slice(0, 8)} • {syncResultData.executionTimeMs}ms
                    </span>
                  </div>

                  {/* Quick Resume Button for PARTIAL Status */}
                  {syncResultData.status === 'PARTIAL' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSyncParentJobId(syncResultData.jobId);
                        setSyncMode('resume');
                        setSyncTrigger('resume');
                        handleExecuteSyncNow();
                      }}
                      disabled={syncing}
                      className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs flex items-center justify-center space-x-2 transition-all shadow-md"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      <span>
                        {syncing && syncTrigger === 'resume'
                          ? <>Đang đồng bộ nốt các ngày còn lại... ({elapsedLabel})</>
                          : 'Tiếp tục đồng bộ các ngày còn lại (Resume Remaining Dates)'}
                      </span>
                    </button>
                  )}

                  {/* Daily Chunks Breakdown */}
                  {syncResultData.chunks && syncResultData.chunks.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-4xs font-bold uppercase text-slate-400 tracking-wider flex items-center justify-between">
                        <span>Chi tiết các ngày (Date Chunks)</span>
                        <span className="text-slate-500 font-normal">
                          {syncResultData.datesSummary?.successfulCount || 0} thành công • {syncResultData.datesSummary?.failedCount || 0} lỗi • {syncResultData.datesSummary?.unprocessedCount || 0} chưa xử lý
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
                        {syncResultData.chunks.map(chunk => (
                          <div
                            key={chunk.date}
                            className={`p-2 rounded-lg border text-4xs flex items-center justify-between ${
                              chunk.status === 'SUCCESS'
                                ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-300'
                                : chunk.status === 'FAILED'
                                ? 'bg-rose-950/20 border-rose-500/20 text-rose-300'
                                : 'bg-slate-900/40 border-slate-700/30 text-slate-400'
                            }`}
                          >
                            <div className="flex items-center space-x-1.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  chunk.status === 'SUCCESS'
                                    ? 'bg-emerald-400'
                                    : chunk.status === 'FAILED'
                                    ? 'bg-rose-400'
                                    : 'bg-slate-500'
                                }`}
                              />
                              <span className="font-mono font-bold">{chunk.date}</span>
                              {chunk.fromCheckpoint && (
                                <span className="px-1.5 py-0.2 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded text-5xs font-bold uppercase tracking-wider">
                                  Checkpoint
                                </span>
                              )}
                            </div>
                            <div className="text-right">
                              {chunk.status === 'SUCCESS' ? (
                                <span>{chunk.insightsCount} QC • {formatVNDFull(chunk.spend)}</span>
                              ) : chunk.status === 'FAILED' ? (
                                <span className="text-rose-400 truncate max-w-[150px] inline-block" title={chunk.error}>
                                  {chunk.error || 'Lỗi truy vấn'}
                                </span>
                              ) : (
                                <span className="text-slate-500">Chưa xử lý (Quỹ thời gian)</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-3xs">
                    <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-850">
                      <span className="text-slate-500 block text-4xs uppercase">Chiến dịch</span>
                      <span className="font-bold text-slate-200 text-xs">
                        {syncResultData.counts.campaignsUpserted}
                      </span>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-850">
                      <span className="text-slate-500 block text-4xs uppercase">Nhóm QC</span>
                      <span className="font-bold text-slate-200 text-xs">
                        {syncResultData.counts.adsetsUpserted}
                      </span>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-850">
                      <span className="text-slate-500 block text-4xs uppercase">Mẫu QC</span>
                      <span className="font-bold text-slate-200 text-xs">
                        {syncResultData.counts.adsUpserted}
                      </span>
                    </div>
                    <div className="bg-slate-900/60 p-2 rounded-lg border border-slate-850">
                      <span className="text-slate-500 block text-4xs uppercase">Daily Insights</span>
                      <span className="font-bold text-indigo-400 text-xs">
                        {syncResultData.counts.insightsUpserted}
                      </span>
                    </div>
                  </div>

                  {/* Stored Metrics Overview */}
                  <div className="p-3 bg-slate-900/40 rounded-xl border border-slate-800/80 grid grid-cols-3 gap-2 text-center text-3xs">
                    <div>
                      <span className="text-slate-500 block text-4xs uppercase">Tổng Chi Tiêu (Spend)</span>
                      <span className="font-extrabold text-emerald-400 text-xs">
                        {formatVNDFull(syncResultData.metrics.totalSpend)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-4xs uppercase">Lượt Hiển Thị</span>
                      <span className="font-bold text-slate-200 text-xs">
                        {syncResultData.metrics.totalImpressions.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-4xs uppercase">Lượt Click</span>
                      <span className="font-bold text-slate-200 text-xs">
                        {syncResultData.metrics.totalClicks.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
