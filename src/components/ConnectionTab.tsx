'use client';

import React from 'react';
import {
  Settings,
  ShieldCheck,
  Trash2,
  RefreshCw,
  Eye,
  EyeOff,
  Check,
  ShieldAlert,
  AlertCircle,
  Plus,
  Link as LinkIcon,
  Info,
  Key,
  Search,
  X,
  Calendar,
  CheckCircle2,
  Activity,
  Server,
  Database,
  GitBranch,
  AlertTriangle,
} from 'lucide-react';
import { formatDate, formatVNDFull } from '@/lib/metrics';

interface ConnectionTabProps {
  currentRole: string;
  triggerRefresh: number;
  onRefresh: () => void;
  onResumeJob?: (job: { id: string; adAccountId?: string | null; dateFrom?: string | null; dateTo?: string | null }) => void;
}

interface AdAccountItem {
  id: string;
  accountId: string;
  accountName: string;
  currency: string;
  timezoneName: string;
  businessId?: string | null;
  status?: string | null;
}

interface MetaConnectionItem {
  id: string;
  connectionName: string;
  graphApiVersion: string;
  encryptedAccessToken: string;
  status: 'connected' | 'disconnected' | 'error' | string;
  lastTestedAt?: string | null;
  lastSyncAt?: string | null;
  syncStartDate: string;
  syncFrequency: string;
  adAccounts: AdAccountItem[];
  isMock?: boolean;
  dataMode?: 'LIVE' | 'MOCK';
}

interface DiagnosticDetails {
  userName?: string;
  userId?: string;
  permissions?: string[];
  hasAdsRead?: boolean;
  hasBusinessManagement?: boolean;
  linkedAccountsCount?: number;
  status?: string;
}

interface FeedbackState {
  type: 'success' | 'error' | 'info';
  title: string;
  message: string;
  details?: DiagnosticDetails | string | null;
}

export default function ConnectionTab({ currentRole, triggerRefresh, onRefresh, onResumeJob }: ConnectionTabProps) {
  const [connections, setConnections] = React.useState<MetaConnectionItem[]>([]);
  // All ad accounts linked to any connection (DEW-102: no hardcoded single account)
  const linkedAccounts = React.useMemo(() => {
    const map = new Map<string, AdAccountItem>();
    connections.forEach(conn => conn.adAccounts?.forEach(acc => map.set(acc.accountId, acc)));
    return Array.from(map.values());
  }, [connections]);
  const [healthAccountId, setHealthAccountId] = React.useState('');
  const effectiveHealthAccountId = healthAccountId || linkedAccounts[0]?.accountId || '';
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Form states for new connection
  const [connectionName, setConnectionName] = React.useState('Dewey Main Ads Account');
  const [graphApiVersion, setGraphApiVersion] = React.useState('v25.0');
  const [accessToken, setAccessToken] = React.useState('');
  const [initialAccountId, setInitialAccountId] = React.useState('');
  const [appId, setAppId] = React.useState('');
  const [appSecret, setAppSecret] = React.useState('');
  const [syncStartDate, setSyncStartDate] = React.useState('2026-05-15');
  const [syncFrequency, setSyncFrequency] = React.useState('Daily');

  const [showToken, setShowToken] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  // Per-connection action states
  const [testingId, setTestingId] = React.useState<string | null>(null);
  const [syncingId, setSyncingId] = React.useState<string | null>(null);
  const [manualAccountInputs, setManualAccountInputs] = React.useState<Record<string, string>>({});
  const [addingAccountId, setAddingAccountId] = React.useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = React.useState<Record<string, FeedbackState>>({});

  // Update Token Modal state
  const [updateTokenConn, setUpdateTokenConn] = React.useState<MetaConnectionItem | null>(null);
  const [newTokenInput, setNewTokenInput] = React.useState('');
  const [updatingToken, setUpdatingToken] = React.useState(false);
  const [updateTokenError, setUpdateTokenError] = React.useState<string | null>(null);

  // Inspect Modal state
  interface InspectResultData {
    success: boolean;
    dataMode: 'LIVE' | 'MOCK';
    accountId: string;
    dateRange: { since: string; until: string };
    accountInsightsSummary?: {
      spend: number;
      impressions: number;
      clicks: number;
      reach: number;
    } | null;
    campaigns?: { count: number; sample: Array<{ id: string; name: string; status: string }> };
    adsets?: { count: number };
    ads?: { count: number };
    error?: string | null;
  }
  const [inspectAccount, setInspectAccount] = React.useState<{
    connectionId: string;
    accountId: string;
    accountName: string;
  } | null>(null);
  const [inspectDateFrom, setInspectDateFrom] = React.useState('2026-10-01');
  const [inspectDateTo, setInspectDateTo] = React.useState('2026-10-31');
  const [inspecting, setInspecting] = React.useState(false);
  const [inspectResult, setInspectResult] = React.useState<InspectResultData | null>(null);
  const [inspectError, setInspectError] = React.useState<string | null>(null);

  // Preflight Health Check state
  interface PreflightData {
    success: boolean;
    timestamp: string;
    environment: {
      vercelEnv: string;
      region: string;
      deploymentUrl: string;
    };
    git: {
      branch: string;
      commit: string;
      commitMessage?: string;
    };
    database: {
      connected: boolean;
      isLocal: boolean;
      isNeon: boolean;
      isPooled: boolean;
      maskedHost: string;
      databaseName?: string;
      error?: string;
    };
    databaseIsolation: {
      status: 'PASS' | 'FAIL' | 'NOT_VERIFIED';
      isIsolated: boolean;
      actualEndpointId: string;
      expectedEndpointId: string | null;
      message: string;
      reason?: string;
    };
    meta: {
      connectionExists: boolean;
      connectionName?: string;
      status?: string;
      dataMode: 'LIVE' | 'MOCK' | 'UNKNOWN' | 'MIXED';
      tokenValid: boolean;
      hasAdsRead: boolean;
      hasBusinessManagement: boolean;
      userName?: string;
      error?: string;
    };
    accounts: Array<{
      id: string;
      accountId: string;
      accountName: string;
      dataMode: 'LIVE' | 'MOCK' | 'UNKNOWN';
      accessible: boolean;
      status: 'READY' | 'BLOCKED';
      blockers: string[];
    }>;
    accountsSummary: { total: number; ready: number; blocked: number };
    task2Readiness: {
      status: 'READY' | 'PARTIAL' | 'BLOCKED';
      blockers: string[];
      canExecuteSync: boolean;
    };
  }
  const [preflightData, setPreflightData] = React.useState<PreflightData | null>(null);
  const [checkingPreflight, setCheckingPreflight] = React.useState(false);
  const [preflightError, setPreflightError] = React.useState<string | null>(null);

  const handleRunPreflight = async () => {
    setCheckingPreflight(true);
    setPreflightError(null);
    try {
      const res = await fetch('/api/system/preflight');
      const data = await res.json();
      if (res.ok && data.success) {
        setPreflightData(data);
      } else {
        setPreflightError(data.error || 'Kiểm tra tiền kiểm thất bại');
      }
    } catch (err: unknown) {
      setPreflightError((err as Error).message || 'Lỗi mạng khi gọi preflight check');
    } finally {
      setCheckingPreflight(false);
    }
  };

  // Sync Jobs History & Summary state
  interface SyncJobItem {
    id: string;
    jobType: string;
    status: string;
    adAccountId?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    startedAt?: string | null;
    finishedAt?: string | null;
    errorMessage?: string | null;
    canResume?: boolean;
  }
  interface SyncSummaryData {
    targetAccountId: string;
    lastSuccessfulSync: string | null;
    persistedCounts: {
      campaigns: number;
      adsets: number;
      ads: number;
      insightsDaily: number;
    };
    persistedMetrics: {
      totalSpend: number;
      totalImpressions: number;
      totalClicks: number;
    };
  }
  const [syncHistory, setSyncHistory] = React.useState<SyncJobItem[]>([]);
  const [syncSummary, setSyncSummary] = React.useState<SyncSummaryData | null>(null);
  const [loadingSyncJobs, setLoadingSyncJobs] = React.useState(false);
  const [recoveringStaleJobs, setRecoveringStaleJobs] = React.useState(false);

  const fetchSyncJobs = React.useCallback(async () => {
    setLoadingSyncJobs(true);
    try {
      const res = await fetch('/api/meta/sync/jobs?limit=5');
      const data = await res.json();
      if (data.success) {
        setSyncHistory(data.jobs || []);
        setSyncSummary(data.summary || null);
      }
    } catch {
      // Ignored
    } finally {
      setLoadingSyncJobs(false);
    }
  }, []);

  const handleRecoverStaleJobs = async () => {
    setRecoveringStaleJobs(true);
    try {
      const res = await fetch('/api/meta/sync/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // No adAccountId: recover stale locks for every account
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.success) {
        await fetchSyncJobs();
        alert(data.message || 'Đã kiểm tra và giải phóng lock.');
      } else {
        alert(data.error || 'Thu hồi lock thất bại.');
      }
    } catch (err: unknown) {
      alert((err as Error).message || 'Lỗi mạng khi thu hồi lock');
    } finally {
      setRecoveringStaleJobs(false);
    }
  };

  // Task 2.5: Data Reconciliation state
  interface MetricComparisonItem {
    meta: number;
    neon: number;
    difference: number;
    differencePct: number;
    match: boolean;
  }
  interface DateReconciliationRow {
    date: string;
    status: 'MATCH' | 'MISMATCH' | 'INCOMPLETE' | 'EMPTY_DAY';
    spend: MetricComparisonItem;
    impressions: MetricComparisonItem;
    clicks: MetricComparisonItem;
    neonInsightsCount: number;
    isEmptyDay: boolean;
    notes?: string;
  }
  interface ReconciliationData {
    success: boolean;
    overallStatus: 'MATCH' | 'MISMATCH' | 'INCOMPLETE' | 'ERROR';
    adAccountId: string;
    dateRange: {
      dateFrom: string;
      dateTo: string;
      totalDays: number;
    };
    totals: {
      spend: MetricComparisonItem;
      impressions: MetricComparisonItem;
      clicks: MetricComparisonItem;
      neonInsightsCount: number;
    };
    dailyBreakdown: DateReconciliationRow[];
    integrity: {
      hasDuplicates: boolean;
      duplicateCount: number;
      missingDates: string[];
      unexpectedDates: string[];
      notes: string[];
    };
    verifiedAt: string;
    durationMs: number;
    error?: string;
  }

  const [reconcileAccountId, setReconcileAccountId] = React.useState('');
  const effectiveReconcileAccountId = reconcileAccountId || linkedAccounts[0]?.accountId || '';
  const [reconcileDateFrom, setReconcileDateFrom] = React.useState('2026-10-01');
  const [reconcileDateTo, setReconcileDateTo] = React.useState('2026-10-31');
  const [reconciling, setReconciling] = React.useState(false);
  const [reconcileResult, setReconcileResult] = React.useState<ReconciliationData | null>(null);
  const [reconcileError, setReconcileError] = React.useState<string | null>(null);

  const handleRunReconciliation = async () => {
    setReconciling(true);
    setReconcileError(null);
    try {
      const res = await fetch('/api/meta/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adAccountId: effectiveReconcileAccountId,
          dateFrom: reconcileDateFrom,
          dateTo: reconcileDateTo,
        }),
      });
      const data = await res.json();
      if (!data.success && data.error) {
        setReconcileError(data.error);
        if (data.overallStatus) {
          setReconcileResult(data);
        }
      } else {
        setReconcileResult(data);
      }
    } catch (err: unknown) {
      setReconcileError(err instanceof Error ? err.message : 'Lỗi kết nối khi thực hiện đối soát');
    } finally {
      setReconciling(false);
    }
  };

  // Task 2.6: Data Health Monitor state
  interface DateHealthRow {
    adAccountId: string;
    reportingDate: string;
    syncStatus: string;
    verificationStatus: string;
    displayStatus: 'VERIFIED' | 'UNVERIFIED' | 'MISMATCH' | 'FAILED' | 'REFRESH_FAILED' | 'MISSING' | 'IN_PROGRESS' | 'STALE';
    lastSyncAt: string | null;
    lastVerifiedAt: string | null;
    latestJobId: string | null;
    insightsCount: number;
    spend: number;
    impressions: number;
    clicks: number;
    metricDifferences: {
      spendDiff: number;
      impressionsDiff: number;
      clicksDiff: number;
    } | null;
    lastError: string | null;
    retryEligible: boolean;
    nextEligibleAt: string | null;
    isEmptyDay: boolean;
    isFuture: boolean;
    isBeforeStart: boolean;
    hasHistoricalData?: boolean;
    latestRefreshFailed?: boolean;
  }
  interface DataHealthData {
    success: boolean;
    adAccountId: string;
    accountTimezone: string;
    syncStartDate: string;
    dateRange: {
      dateFrom: string;
      dateTo: string;
      totalDays: number;
    };
    summary: {
      totalExpected: number;
      verified: number;
      unverified: number;
      mismatch: number;
      failed: number;
      refreshFailed: number;
      missing: number;
      inProgress: number;
      stale: number;
      totalSpend: number;
      totalImpressions: number;
      totalClicks: number;
      totalInsights: number;
    };
    dates: DateHealthRow[];
    checkedAt: string;
  }

  const [healthDateFrom, setHealthDateFrom] = React.useState('2026-10-01');
  const [healthDateTo, setHealthDateTo] = React.useState('2026-10-31');
  const [loadingHealth, setLoadingHealth] = React.useState(false);
  const [healthData, setHealthData] = React.useState<DataHealthData | null>(null);
  const [selectedHealthDate, setSelectedHealthDate] = React.useState<DateHealthRow | null>(null);
  const [healthError, setHealthError] = React.useState<string | null>(null);

  const fetchHealthData = React.useCallback(async () => {
    if (!effectiveHealthAccountId) return;
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const res = await fetch(
        `/api/meta/data-health?adAccountId=${encodeURIComponent(effectiveHealthAccountId)}&dateFrom=${healthDateFrom}&dateTo=${healthDateTo}`
      );
      const data = await res.json();
      if (data.success) {
        setHealthData(data);
        setSelectedHealthDate((prev: DateHealthRow | null) => {
          if (prev) {
            const updated = data.dates.find((d: DateHealthRow) => d.reportingDate === prev.reportingDate);
            return updated || (data.dates.length > 0 ? data.dates[0] : null);
          }
          return data.dates.length > 0 ? data.dates[0] : null;
        });
      } else {
        setHealthError(data.error || 'Không thể tải báo cáo sức khỏe dữ liệu');
      }
    } catch (err: unknown) {
      setHealthError(err instanceof Error ? err.message : 'Lỗi kết nối khi tải sức khỏe dữ liệu');
    } finally {
      setLoadingHealth(false);
    }
  }, [effectiveHealthAccountId, healthDateFrom, healthDateTo]);

  React.useEffect(() => {
    fetchHealthData();
  }, [fetchHealthData]);

  React.useEffect(() => {
    async function fetchConnections() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/meta/connections');
        const result = await res.json();
        if (result.error) {
          setError(result.error);
        } else {
          setConnections(result.connections || []);
        }
      } catch (err: unknown) {
        setError((err as Error).message || 'Failed to load connections');
      } finally {
        setLoading(false);
      }
    }
    fetchConnections();
    fetchSyncJobs();
  }, [triggerRefresh, fetchSyncJobs]);

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (currentRole !== 'admin') {
      alert('Chỉ có tài khoản Admin mới có quyền thêm/sửa kết nối Meta API.');
      return;
    }

    if (!accessToken.trim()) {
      alert('Vui lòng nhập Access Token!');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/meta/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectionName,
          graphApiVersion,
          accessToken: accessToken.trim(),
          adAccountId: initialAccountId.trim() || undefined,
          appId: appId.trim() || undefined,
          appSecret: appSecret.trim() || undefined,
          syncStartDate,
          syncFrequency,
        }),
      });

      const result = await res.json();
      if (result.success) {
        setAccessToken('');
        setInitialAccountId('');
        setAppId('');
        setAppSecret('');
        onRefresh();
        alert('Đã lưu thông tin kết nối thành công! Bạn có thể bấm "Xác thực (Test)" hoặc "Đồng bộ Accounts".');
      } else {
        alert(result.error || 'Lỗi khi lưu kết nối');
      }
    } catch (err: unknown) {
      alert('Lỗi: ' + (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenUpdateToken = (conn: MetaConnectionItem) => {
    setUpdateTokenConn(conn);
    setNewTokenInput('');
    setUpdateTokenError(null);
  };

  const handleSubmitUpdateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!updateTokenConn) return;
    if (!newTokenInput.trim()) {
      setUpdateTokenError('Vui lòng nhập Access Token mới!');
      return;
    }

    setUpdatingToken(true);
    setUpdateTokenError(null);
    try {
      const res = await fetch(`/api/meta/connections/${updateTokenConn.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: newTokenInput.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || 'Cập nhật token thành công!');
        setUpdateTokenConn(null);
        setNewTokenInput('');
        onRefresh();
      } else {
        setUpdateTokenError(data.error || 'Cập nhật token thất bại.');
      }
    } catch (err: unknown) {
      setUpdateTokenError((err as Error).message || 'Lỗi mạng khi cập nhật token.');
    } finally {
      setUpdatingToken(false);
    }
  };

  const handleOpenInspect = (connectionId: string, accountId: string, accountName: string) => {
    setInspectAccount({ connectionId, accountId, accountName });
    setInspectResult(null);
    setInspectError(null);
  };

  const handleExecuteInspect = async () => {
    if (!inspectAccount) return;
    setInspecting(true);
    setInspectError(null);
    setInspectResult(null);

    try {
      const res = await fetch(`/api/meta/connections/${inspectAccount.connectionId}/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: inspectAccount.accountId,
          dateFrom: inspectDateFrom,
          dateTo: inspectDateTo,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setInspectResult(data);
      } else {
        setInspectError(data.error || 'Soát xét (Inspect) thất bại từ Meta API.');
      }
    } catch (err: unknown) {
      setInspectError((err as Error).message || 'Lỗi mạng khi gọi Inspect API.');
    } finally {
      setInspecting(false);
    }
  };

  const handleTestConnection = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/meta/connections/${id}/test`, { method: 'POST' });
      const result = await res.json();
      if (result.success) {
        setFeedbackMap(prev => ({
          ...prev,
          [id]: {
            type: 'success',
            title: 'Xác thực Token thành công!',
            message: result.message || 'Token Meta API hợp lệ và sẵn sàng kết nối.',
            details: result.details,
          },
        }));
        onRefresh();
      } else {
        setFeedbackMap(prev => ({
          ...prev,
          [id]: {
            type: 'error',
            title: 'Xác thực Token không thành công',
            message: result.error || 'Token không hợp lệ hoặc đã hết hạn.',
            details: result.technicalDetails,
          },
        }));
      }
    } catch (err: unknown) {
      setFeedbackMap(prev => ({
        ...prev,
        [id]: {
          type: 'error',
          title: 'Lỗi kết nối mạng',
          message: (err as Error).message || 'Không thể gửi yêu cầu kiểm tra token.',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const handleFetchAccounts = async (id: string) => {
    setSyncingId(id);
    try {
      const res = await fetch(`/api/meta/connections/${id}/fetch-ad-accounts`, { method: 'POST' });
      const result = await res.json();
      if (result.success) {
        setFeedbackMap(prev => ({
          ...prev,
          [id]: {
            type: 'success',
            title: 'Đồng bộ Ad Accounts thành công!',
            message: result.message || `Đã tìm thấy ${result.accounts?.length || 0} tài khoản quảng cáo.`,
          },
        }));
        onRefresh();
      } else {
        setFeedbackMap(prev => ({
          ...prev,
          [id]: {
            type: 'error',
            title: 'Đồng bộ Ad Accounts thất bại',
            message: result.error || 'Không thể lấy danh sách tài khoản quảng cáo.',
            details: result.technicalDetails,
          },
        }));
      }
    } catch (err: unknown) {
      setFeedbackMap(prev => ({
        ...prev,
        [id]: {
          type: 'error',
          title: 'Lỗi đường truyền',
          message: (err as Error).message || 'Lỗi khi gọi API đồng bộ accounts.',
        },
      }));
    } finally {
      setSyncingId(null);
    }
  };

  const handleAddManualAccount = async (connectionId: string) => {
    const rawInput = manualAccountInputs[connectionId] || '';
    if (!rawInput.trim()) {
      alert('Vui lòng nhập Ad Account ID (ví dụ: act_2938472948 hoặc 2938472948)!');
      return;
    }

    setAddingAccountId(connectionId);
    try {
      const res = await fetch(`/api/meta/connections/${connectionId}/ad-accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: rawInput.trim() }),
      });
      const result = await res.json();

      if (result.success) {
        setManualAccountInputs(prev => ({ ...prev, [connectionId]: '' }));
        setFeedbackMap(prev => ({
          ...prev,
          [connectionId]: {
            type: 'success',
            title: 'Liên kết Ad Account thành công!',
            message: result.message,
          },
        }));
        onRefresh();
      } else {
        setFeedbackMap(prev => ({
          ...prev,
          [connectionId]: {
            type: 'error',
            title: 'Không thể liên kết Ad Account',
            message: result.error || 'Tài khoản không tồn tại hoặc Token không có quyền truy cập.',
            details: result.technicalDetails,
          },
        }));
      }
    } catch (err: unknown) {
      setFeedbackMap(prev => ({
        ...prev,
        [connectionId]: {
          type: 'error',
          title: 'Lỗi hệ thống',
          message: (err as Error).message || 'Lỗi khi kiểm tra tài khoản.',
        },
      }));
    } finally {
      setAddingAccountId(null);
    }
  };

  const handleUnlinkAccount = async (connectionId: string, accountId: string) => {
    if (!confirm(`Bạn có chắc chắn muốn gỡ tài khoản ${accountId} khỏi kết nối này?`)) return;

    try {
      const res = await fetch(
        `/api/meta/connections/${connectionId}/ad-accounts?accountId=${encodeURIComponent(accountId)}`,
        { method: 'DELETE' }
      );
      const result = await res.json();
      if (result.success) {
        onRefresh();
      } else {
        alert(result.error || 'Không thể gỡ tài khoản');
      }
    } catch (err: unknown) {
      alert('Lỗi: ' + (err as Error).message);
    }
  };

  const handleRemoveConnection = async (id: string) => {
    if (currentRole !== 'admin') {
      alert('Chỉ có tài khoản Admin mới có quyền xóa kết nối API.');
      return;
    }
    if (
      !confirm(
        'Bạn có chắc chắn muốn XÓA kết nối này? Mọi dữ liệu chiến dịch và insights đồng bộ liên quan cũng sẽ bị xóa khỏi cơ sở dữ liệu!'
      )
    )
      return;

    try {
      const res = await fetch(`/api/meta/connections/${id}`, { method: 'DELETE' });
      const result = await res.json();
      if (result.success) {
        onRefresh();
        setFeedbackMap(prev => {
          const updated = { ...prev };
          delete updated[id];
          return updated;
        });
        alert('Đã gỡ bỏ kết nối Meta thành công.');
      } else {
        alert(result.error || 'Failed to remove connection');
      }
    } catch (err: unknown) {
      alert('Error: ' + (err as Error).message);
    }
  };

  const isAdmin = currentRole === 'admin';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Configuration Form (Left Panel) */}
      <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl space-y-4">
        <div>
          <h3 className="font-extrabold text-lg text-slate-200 flex items-center">
            <Settings className="w-5 h-5 text-indigo-400 mr-2" /> Thiết lập kết nối Meta API
          </h3>
          <p className="text-xs text-slate-500">Nhập Access Token và cấu hình để kết nối với Meta Marketing API</p>
        </div>

        {!isAdmin && (
          <div className="p-3.5 bg-rose-950/20 border border-rose-500/20 rounded-xl text-3xs text-rose-300 flex items-center space-x-2">
            <ShieldAlert className="w-4.5 h-4.5 shrink-0" /> <span>Chỉ Admin mới sửa được API credentials.</span>
          </div>
        )}

        <form onSubmit={handleCreateConnection} className="space-y-4 text-xs">
          <div>
            <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">
              Tên kết nối (Connection Name)
            </label>
            <input
              type="text"
              value={connectionName}
              onChange={e => setConnectionName(e.target.value)}
              disabled={!isAdmin}
              placeholder="Dewey School Main Ads"
              className="w-full px-3.5 py-2.5 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Graph API Version</label>
              <input
                type="text"
                value={graphApiVersion}
                onChange={e => setGraphApiVersion(e.target.value)}
                disabled={!isAdmin}
                placeholder="v25.0"
                className="w-full px-3.5 py-2.5 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none font-mono text-2xs"
              />
            </div>
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">
                Ad Account ID (Tùy chọn)
              </label>
              <input
                type="text"
                value={initialAccountId}
                onChange={e => setInitialAccountId(e.target.value)}
                disabled={!isAdmin}
                placeholder="act_2938472948"
                className="w-full px-3.5 py-2.5 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none font-mono text-2xs"
              />
            </div>
          </div>

          <div>
            <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">
              Meta Access Token
            </label>
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={accessToken}
                onChange={e => setAccessToken(e.target.value)}
                disabled={!isAdmin}
                placeholder="Nhập User Access Token hoặc System User Token"
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none font-mono text-2xs"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-350"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-4xs text-slate-500 mt-1">
              Token được mã hóa AES-256 an toàn trong database. Hệ thống không bao giờ hiển thị token đầy đủ ra giao diện.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-slate-850 pt-4">
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Ngày bắt đầu Sync</label>
              <input
                type="date"
                value={syncStartDate}
                onChange={e => setSyncStartDate(e.target.value)}
                disabled={!isAdmin}
                className="w-full px-3.5 py-2.5 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
              />
            </div>
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Tần suất Sync tự động</label>
              <select
                value={syncFrequency}
                onChange={e => setSyncFrequency(e.target.value)}
                disabled={!isAdmin}
                className="w-full px-3.5 py-2.5 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
              >
                <option value="Manual">Thủ công (Manual)</option>
                <option value="Every 1 hour">Mỗi 1 giờ</option>
                <option value="Every 6 hours">Mỗi 6 giờ</option>
                <option value="Daily">Hàng ngày (Daily)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5 text-3xs text-slate-500 leading-relaxed border-t border-slate-850 pt-4">
            <span className="font-extrabold uppercase text-slate-400 block">Quy chuẩn quyền hạn Token:</span>
            <p>
              • <span className="font-bold text-emerald-400">ads_read</span>: Bắt buộc. Đọc tài khoản, chiến dịch, nhóm quảng cáo, bài quảng cáo và insights.
            </p>
            <p>
              • <span className="font-bold text-sky-400">business_management</span>: Tùy chọn. Chỉ cần khi muốn lấy thông tin tổ chức Business Manager. Không ảnh hưởng đến đồng bộ Ad Accounts.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting || !isAdmin}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl shadow-lg transition-colors flex items-center justify-center space-x-2"
          >
            <ShieldCheck className="w-4.5 h-4.5" /> <span>Lưu kết nối</span>
          </button>
        </form>

        {/* System Health & Task 2 Preflight Section */}
        <div className="border-t border-slate-850 pt-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h4 className="font-extrabold text-xs text-slate-200 flex items-center gap-1.5 uppercase tracking-wider">
              <Activity className="w-4 h-4 text-emerald-400" /> Tiền kiểm Hạ tầng & Cách ly DB
            </h4>
            <button
              type="button"
              onClick={handleRunPreflight}
              disabled={checkingPreflight}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-4xs font-bold transition-all flex items-center space-x-1 shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${checkingPreflight ? 'animate-spin' : ''}`} />
              <span>{checkingPreflight ? 'Đang kiểm tra...' : 'Run Health Check'}</span>
            </button>
          </div>

          <p className="text-4xs text-slate-500 leading-normal">
            Kiểm tra độc lập branch isolation của Neon PostgreSQL (tránh ghi nhầm Production) và xác thực quyền Meta Marketing API.
          </p>

          {preflightError && (
            <div className="p-3 bg-rose-950/30 border border-rose-500/30 rounded-xl text-3xs text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{preflightError}</span>
            </div>
          )}

          {preflightData && (
            <div className="space-y-3 text-3xs">
              {/* Overall Task 2 Readiness Badge */}
              <div
                className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                  preflightData.task2Readiness.status === 'READY'
                    ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-300'
                    : 'bg-amber-950/25 border-amber-500/35 text-amber-300'
                }`}
              >
                {preflightData.task2Readiness.status === 'READY' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold uppercase">
                      Đánh giá Task 2: {preflightData.task2Readiness.status}
                    </span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-4xs font-mono font-bold uppercase ${
                        preflightData.task2Readiness.status === 'READY'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {preflightData.task2Readiness.canExecuteSync ? 'ĐỦ ĐIỀU KIỆN SYNC' : 'CHƯA ĐỦ ĐIỀU KIỆN'}
                    </span>
                  </div>
                  {preflightData.task2Readiness.blockers.length > 0 && (
                    <ul className="text-4xs text-slate-400 space-y-0.5 pl-3 list-disc">
                      {preflightData.task2Readiness.blockers.map((b, idx) => (
                        <li key={idx} className="text-amber-300/90">{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Detail Metrics Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {/* 1. Môi trường & Git */}
                <div className="bg-slate-950/40 p-2.5 rounded-xl border border-slate-850 space-y-1">
                  <span className="text-slate-500 font-bold block uppercase text-4xs flex items-center gap-1">
                    <Server className="w-3 h-3 text-slate-400" /> Môi trường & Git
                  </span>
                  <div className="text-slate-200 font-mono text-4xs space-y-0.5">
                    <div>Env: <span className="text-indigo-400 font-bold uppercase">{preflightData.environment.vercelEnv}</span> ({preflightData.environment.region})</div>
                    <div className="truncate flex items-center gap-1">
                      <GitBranch className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                      <span className="text-slate-300">{preflightData.git.branch}</span>
                    </div>
                    <div>Commit: <span className="text-slate-400 font-bold">{preflightData.git.commit}</span></div>
                  </div>
                </div>

                {/* 2. Database Connectivity */}
                <div className="bg-slate-950/40 p-2.5 rounded-xl border border-slate-850 space-y-1">
                  <span className="text-slate-500 font-bold block uppercase text-4xs flex items-center gap-1">
                    <Database className="w-3 h-3 text-slate-400" /> Kết nối Database
                  </span>
                  <div className="text-slate-200 font-mono text-4xs space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span>Trạng thái:</span>
                      <span className={preflightData.database.connected ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {preflightData.database.connected ? '✓ Đã kết nối' : '✗ Thất bại'}
                      </span>
                    </div>
                    <div className="truncate text-slate-400" title={preflightData.database.maskedHost}>
                      Host: {preflightData.database.maskedHost}
                    </div>
                    {preflightData.database.databaseName && (
                      <div className="text-slate-500">DB: {preflightData.database.databaseName}</div>
                    )}
                  </div>
                </div>

                {/* 3. Database Branch Isolation */}
                <div className="bg-slate-950/40 p-2.5 rounded-xl border border-slate-850 space-y-1 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-bold uppercase text-4xs flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-indigo-400" /> Cách ly Database (Neon Branch)
                    </span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-4xs font-bold uppercase border ${
                        preflightData.databaseIsolation.status === 'PASS'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : preflightData.databaseIsolation.status === 'FAIL'
                          ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                          : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      }`}
                    >
                      {preflightData.databaseIsolation.status}
                    </span>
                  </div>
                  <p className="text-4xs text-slate-400 leading-normal">
                    {preflightData.databaseIsolation.message}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-4xs font-mono text-slate-400 pt-1 border-t border-slate-850/60">
                    <div>
                      <span className="text-slate-500 block">Actual Endpoint:</span>
                      <span className="text-slate-200">{preflightData.databaseIsolation.actualEndpointId || 'None'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Expected Endpoint:</span>
                      <span className="text-slate-200">{preflightData.databaseIsolation.expectedEndpointId || 'Chưa đặt'}</span>
                    </div>
                  </div>
                </div>

                {/* 4. Meta Token & Account Status */}
                <div className="bg-slate-950/40 p-2.5 rounded-xl border border-slate-850 space-y-1 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-bold uppercase text-4xs flex items-center gap-1">
                      <Key className="w-3 h-3 text-amber-400" /> Meta API & Tài khoản quảng cáo
                    </span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-4xs font-bold uppercase border ${
                        preflightData.meta.dataMode === 'LIVE'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      }`}
                    >
                      {preflightData.meta.dataMode}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-4xs font-mono text-slate-400">
                    <div>
                      <span className="text-slate-500 block">Token Meta:</span>
                      <span className={preflightData.meta.tokenValid ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {preflightData.meta.tokenValid ? '✓ Hợp lệ (ads_read)' : '✗ Không hợp lệ'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Tài khoản sẵn sàng:</span>
                      <span
                        className={
                          preflightData.accountsSummary.total > 0 &&
                          preflightData.accountsSummary.ready === preflightData.accountsSummary.total
                            ? 'text-emerald-400 font-bold'
                            : 'text-amber-400 font-bold'
                        }
                      >
                        {preflightData.accountsSummary.ready}/{preflightData.accountsSummary.total}
                      </span>
                    </div>
                  </div>
                  {preflightData.accounts.length > 0 && (
                    <ul className="pt-1 space-y-0.5 text-4xs font-mono">
                      {preflightData.accounts.map(acc => (
                        <li key={acc.id} className="flex items-center justify-between gap-2">
                          <span className="text-slate-300 truncate" title={acc.blockers.join(' · ')}>
                            {acc.accountName} <span className="text-slate-500">({acc.accountId})</span>
                          </span>
                          <span className={acc.status === 'READY' ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                            {acc.status === 'READY' ? '✓ READY' : `BLOCKED (${acc.blockers.length})`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Connection List Panel (Right Panel) */}
      <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl lg:col-span-2 space-y-6">
        <div>
          <h3 className="font-extrabold text-lg text-slate-200">Danh sách kết nối đã lưu</h3>
          <p className="text-xs text-slate-500">Quản lý trạng thái xác thực Meta API và danh sách Ad Accounts</p>
        </div>

        {loading ? (
          <div className="text-center py-10 text-slate-500 text-xs animate-pulse">Đang tải kết nối...</div>
        ) : error ? (
          <div className="text-xs text-rose-400">{error}</div>
        ) : connections.length === 0 ? (
          <div className="text-center py-16 border border-dashed border-slate-850 rounded-2xl text-slate-500 text-xs">
            Chưa có kết nối Meta Ads nào được tạo. Hãy nhập thông tin và lưu kết nối đầu tiên!
          </div>
        ) : (
          <div className="space-y-6">
            {connections.map(conn => {
              const feedback = feedbackMap[conn.id];
              const manualAcc = manualAccountInputs[conn.id] || '';

              return (
                <div key={conn.id} className="bg-slate-950/40 border border-slate-850 p-5 rounded-2xl space-y-5">
                  {/* Connection Header & Action Buttons */}
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        <span className="font-bold text-sm text-slate-200">{conn.connectionName}</span>
                        
                        {/* Data Mode Badge (LIVE vs MOCK) */}
                        <span
                          className={`px-2 py-0.5 text-3xs font-extrabold border rounded-full uppercase flex items-center gap-1.5 ${
                            conn.isMock
                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              conn.isMock ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'
                            }`}
                          />
                          {conn.isMock ? 'MOCK (Demo)' : 'LIVE (Meta API)'}
                        </span>

                        {/* Token Status Badge */}
                        <span
                          className={`px-2 py-0.5 text-3xs font-extrabold border rounded-full uppercase ${
                            conn.status === 'connected'
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : conn.status === 'error'
                              ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {conn.status === 'connected' ? 'Token hợp lệ' : conn.status === 'error' ? 'Lỗi kết nối' : 'Chưa kiểm tra'}
                        </span>

                        {/* Account Count Badge */}
                        <span className="px-2 py-0.5 text-3xs font-medium bg-slate-800/80 text-slate-300 border border-slate-700/60 rounded-full">
                          {conn.adAccounts?.length || 0} Ad Accounts
                        </span>
                      </div>

                      <div className="text-3xs text-slate-500 space-x-3">
                        <span>
                          Phiên bản: <span className="font-mono text-slate-400">{conn.graphApiVersion}</span>
                        </span>
                        <span>
                          Token: <span className="font-mono text-slate-400">{conn.encryptedAccessToken}</span>
                        </span>
                        {conn.lastTestedAt && (
                          <span>
                            Kiểm tra: <span className="text-slate-400">{formatDate(conn.lastTestedAt)}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex space-x-2 shrink-0">
                      {/* Button Đổi Token */}
                      {isAdmin && (
                        <button
                          onClick={() => handleOpenUpdateToken(conn)}
                          className="flex items-center space-x-1 px-3 py-1.5 bg-amber-600/15 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 rounded-lg text-3xs font-bold transition-all shadow-md"
                          title="Cập nhật User Access Token mới từ Meta"
                        >
                          <Key className="w-3 h-3 text-amber-400" />
                          <span>Đổi Token</span>
                        </button>
                      )}

                      {/* Button Test / Xác thực */}
                      <button
                        onClick={() => handleTestConnection(conn.id)}
                        disabled={testingId === conn.id}
                        className="flex items-center space-x-1 px-3 py-1.5 bg-indigo-650 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-3xs font-bold transition-all border border-indigo-500/20 shadow-md"
                        title="Kiểm tra tính hợp lệ của Token và quyền hạn"
                      >
                        <RefreshCw className={`w-3 h-3 ${testingId === conn.id ? 'animate-spin' : ''}`} />
                        <span>Xác thực (Test)</span>
                      </button>

                      {/* Button Đồng bộ Accounts (Chỉ dùng ads_read) */}
                      <button
                        onClick={() => handleFetchAccounts(conn.id)}
                        disabled={syncingId === conn.id}
                        className="flex items-center space-x-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 rounded-lg text-3xs font-bold transition-all shadow-md"
                        title="Tự động tìm kiếm các Ad Account được cấp quyền trong Token (yêu cầu ads_read)"
                      >
                        <RefreshCw className={`w-3 h-3 ${syncingId === conn.id ? 'animate-spin' : ''}`} />
                        <span>Đồng bộ Accounts</span>
                      </button>

                      {/* Button Gỡ kết nối */}
                      {isAdmin && (
                        <button
                          onClick={() => handleRemoveConnection(conn.id)}
                          className="p-1.5 bg-slate-900 border border-slate-800 hover:bg-rose-500/15 text-slate-500 hover:text-rose-400 rounded-lg transition-all"
                          title="Gỡ kết nối"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Feedback / Diagnosis Banner */}
                  {feedback && (
                    <div
                      className={`p-4 rounded-xl border text-xs leading-relaxed ${
                        feedback.type === 'success'
                          ? 'bg-emerald-950/15 border-emerald-500/25 text-slate-300'
                          : 'bg-rose-950/15 border-rose-500/25 text-rose-300'
                      }`}
                    >
                      <div className="flex items-start">
                        {feedback.type === 'success' ? (
                          <Check className="w-4 h-4 mr-2 shrink-0 mt-0.5 text-emerald-400" />
                        ) : (
                          <AlertCircle className="w-4 h-4 mr-2 shrink-0 mt-0.5 text-rose-400" />
                        )}
                        <div className="space-y-1">
                          <span className="font-bold block">{feedback.title}</span>
                          <p className="text-3xs text-slate-400 leading-normal">{feedback.message}</p>

                          {/* Detailed test output if available */}
                          {feedback.details && typeof feedback.details === 'object' && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-3xs text-slate-400 border-t border-slate-800/60 pt-2 mt-2">
                              {feedback.details.userName && (
                                <div>
                                  <span className="text-slate-500 block">Người dùng:</span>
                                  <span className="font-semibold text-slate-200">{feedback.details.userName}</span>
                                </div>
                              )}
                              {feedback.details.hasAdsRead !== undefined && (
                                <div>
                                  <span className="text-slate-500 block">Quyền ads_read:</span>
                                  <span className={feedback.details.hasAdsRead ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                    {feedback.details.hasAdsRead ? '✓ Đã cấp' : '✗ Thiếu'}
                                  </span>
                                </div>
                              )}
                              {feedback.details.hasBusinessManagement !== undefined && (
                                <div>
                                  <span className="text-slate-500 block">Business Manager:</span>
                                  <span className={feedback.details.hasBusinessManagement ? 'text-sky-400 font-bold' : 'text-slate-400'}>
                                    {feedback.details.hasBusinessManagement ? '✓ Đã cấp' : 'Tùy chọn'}
                                  </span>
                                </div>
                              )}
                              {feedback.details.linkedAccountsCount !== undefined && (
                                <div>
                                  <span className="text-slate-500 block">Tài khoản liên kết:</span>
                                  <span className="font-semibold text-slate-200">{feedback.details.linkedAccountsCount}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Technical details if present */}
                          {typeof feedback.details === 'string' && (
                            <p className="text-4xs font-mono text-slate-500 mt-1 break-all">
                              {feedback.details}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Manual Account ID Entry Form */}
                  <div className="p-3.5 bg-slate-900/40 border border-slate-850/80 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-3xs text-slate-400 font-bold uppercase tracking-wider flex items-center">
                        <Plus className="w-3.5 h-3.5 mr-1 text-indigo-400" /> Nhập Ad Account ID thủ công
                      </span>
                      <span className="text-4xs text-slate-500">
                        Hỗ trợ cả dạng <code className="text-slate-400">act_123456789</code> hoặc <code className="text-slate-400">123456789</code>
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={manualAcc}
                        onChange={e =>
                          setManualAccountInputs(prev => ({
                            ...prev,
                            [conn.id]: e.target.value,
                          }))
                        }
                        placeholder="Nhập Ad Account ID (ví dụ: act_2938472948)"
                        className="flex-1 px-3 py-2 bg-slate-950/60 border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-600 focus:outline-none font-mono text-2xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddManualAccount(conn.id)}
                        disabled={addingAccountId === conn.id}
                        className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-3xs font-bold transition-all flex items-center space-x-1 shrink-0 shadow-sm"
                      >
                        <LinkIcon className={`w-3 h-3 ${addingAccountId === conn.id ? 'animate-spin' : ''}`} />
                        <span>Kiểm tra & Thêm</span>
                      </button>
                    </div>
                  </div>

                  {/* Linked Ad Accounts List */}
                  <div className="border-t border-slate-850 pt-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-3xs text-slate-500 font-bold uppercase tracking-wider block">
                        Các tài khoản quảng cáo có thể truy cập ({conn.adAccounts?.length || 0}):
                      </span>
                      {conn.adAccounts?.length === 0 && (
                        <span className="text-4xs text-amber-400/90 flex items-center">
                          <Info className="w-3 h-3 mr-1" /> Chưa có account nào. Hãy bấm &quot;Đồng bộ Accounts&quot; hoặc nhập thủ công ở trên.
                        </span>
                      )}
                    </div>

                    {conn.adAccounts && conn.adAccounts.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {conn.adAccounts.map(acc => (
                          <div
                            key={acc.id}
                            className="bg-slate-950/30 p-3 border border-slate-900 rounded-xl flex justify-between items-center text-3xs group hover:border-slate-800 transition-colors"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center space-x-1.5">
                                <span className="font-bold text-slate-300">{acc.accountName}</span>
                                <span
                                  className={`px-1.5 py-0.2 text-4xs font-bold rounded ${
                                    acc.status === 'ACTIVE'
                                      ? 'bg-emerald-500/10 text-emerald-400'
                                      : 'bg-rose-500/10 text-rose-400'
                                  }`}
                                >
                                  {acc.status || 'ACTIVE'}
                                </span>
                              </div>
                              <span className="text-slate-500 block font-mono text-3xs">{acc.accountId}</span>
                              {acc.businessId && (
                                <span className="text-4xs text-slate-600 block">BM: {acc.businessId}</span>
                              )}
                            </div>

                            <div className="flex items-center space-x-2">
                              <div className="text-right text-slate-400">
                                <span className="font-bold block uppercase">{acc.currency}</span>
                                <span className="text-slate-500 block text-4xs">{acc.timezoneName}</span>
                              </div>

                              {/* Button Inspect Live Data */}
                              <button
                                onClick={() => handleOpenInspect(conn.id, acc.accountId, acc.accountName)}
                                className="px-2 py-1 bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 rounded-lg text-4xs font-bold transition-all flex items-center space-x-1 shrink-0"
                                title="Soát xét dữ liệu Live Meta Ads (Inspect)"
                              >
                                <Search className="w-3 h-3 text-indigo-400" />
                                <span>Inspect</span>
                              </button>

                              {isAdmin && (
                                <button
                                  onClick={() => handleUnlinkAccount(conn.id, acc.accountId)}
                                  className="p-1 text-slate-600 hover:text-rose-400 opacity-60 group-hover:opacity-100 transition-opacity"
                                  title="Gỡ tài khoản này"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-4 bg-slate-950/20 border border-dashed border-slate-850 rounded-xl text-center text-slate-500 text-3xs">
                        Chưa liên kết tài khoản quảng cáo nào. Bấm &quot;Đồng bộ Accounts&quot; để tự động quét từ token, hoặc nhập mã ID vào ô phía trên.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sync Engine & Neon Persistence Summary (Task 2) */}
        <div className="bg-slate-950/40 border border-slate-850 p-5 rounded-2xl space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h4 className="font-extrabold text-sm text-slate-200 flex items-center gap-2">
                <Database className="w-4 h-4 text-indigo-400" />
                Đồng bộ Dữ liệu Meta Ads & Lưu trữ Neon PostgreSQL
              </h4>
              <p className="text-3xs text-slate-500 mt-0.5">
                Quản lý tiến trình đồng bộ dữ liệu vào Neon, trạng thái lập lịch hàng ngày và lịch sử thực thi.
              </p>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              <button
                type="button"
                onClick={handleRecoverStaleJobs}
                disabled={recoveringStaleJobs}
                title="Quét và thu hồi các tiến trình bị timeout hoặc chết kết nối để giải phóng lock"
                className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg text-3xs font-bold transition-all flex items-center space-x-1"
              >
                <ShieldAlert className={`w-3 h-3 ${recoveringStaleJobs ? 'animate-spin' : ''}`} />
                <span>{recoveringStaleJobs ? 'Đang kiểm tra...' : 'Thu hồi Stale Lock'}</span>
              </button>
              <button
                type="button"
                onClick={fetchSyncJobs}
                disabled={loadingSyncJobs}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg text-3xs font-bold transition-all flex items-center space-x-1"
              >
                <RefreshCw className={`w-3 h-3 ${loadingSyncJobs ? 'animate-spin' : ''}`} />
                <span>Làm mới Lịch sử</span>
              </button>
            </div>
          </div>

          {/* Overview KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-3xs">
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-850 space-y-1">
              <span className="text-slate-500 font-bold uppercase text-4xs block">Tài khoản Kích hoạt Sync</span>
              <span className="font-bold text-slate-200 block truncate">
                {linkedAccounts.filter(a => a.status === 'ACTIVE').length} tài khoản ACTIVE
              </span>
              <span className="px-1.5 py-0.2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded text-4xs font-bold uppercase inline-block">
                BẬT (ACTIVE)
              </span>
            </div>

            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-850 space-y-1">
              <span className="text-slate-500 font-bold uppercase text-4xs block">Lập lịch Tự động (Cron)</span>
              <span className="font-bold text-slate-200 block">Hàng ngày 09:00 AM</span>
              <span className="text-slate-500 text-4xs block">02:00 UTC (Vercel Cron)</span>
              <span className="text-amber-400/80 text-4xs block pt-0.5">
                (Lưu ý: Vercel Cron chỉ tự động chạy trên Production. Trên Preview, đồng bộ qua nút &quot;Sync Now&quot;)
              </span>
            </div>

            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-850 space-y-1">
              <span className="text-slate-500 font-bold uppercase text-4xs block">Lần Sync Thành Công</span>
              <span className="font-bold text-emerald-400 block truncate">
                {syncSummary?.lastSuccessfulSync ? formatDate(syncSummary.lastSuccessfulSync) : 'Chưa có'}
              </span>
              <span className="text-slate-500 text-4xs block">Attribution: 7 ngày</span>
            </div>

            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-850 space-y-1">
              <span className="text-slate-500 font-bold uppercase text-4xs block">Dữ liệu Neon Stored</span>
              <span className="font-extrabold text-indigo-400 block">
                {formatVNDFull(syncSummary?.persistedMetrics.totalSpend || 0)}
              </span>
              <span className="text-slate-500 text-4xs block">
                {syncSummary?.persistedCounts.insightsDaily || 0} Daily Insights
              </span>
            </div>
          </div>

          {/* Sync History Table */}
          <div className="space-y-2 pt-2 border-t border-slate-850">
            <span className="text-3xs font-bold text-slate-400 uppercase tracking-wider block">
              Lịch sử Thực thi Gần nhất (5 Jobs):
            </span>

            {syncHistory.length === 0 ? (
              <div className="text-center py-6 border border-dashed border-slate-850 rounded-xl text-slate-500 text-3xs">
                Chưa có tiến trình đồng bộ nào được ghi nhận. Bấm nút &quot;Sync Now&quot; trên thanh điều hướng để chạy đồng bộ đầu tiên!
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-3xs text-slate-400">
                  <thead className="bg-slate-900/80 text-4xs text-slate-500 uppercase font-semibold">
                    <tr>
                      <th className="p-2">Job ID</th>
                      <th className="p-2">Loại tác vụ</th>
                      <th className="p-2">Tài khoản</th>
                      <th className="p-2">Trạng thái</th>
                      <th className="p-2">Thời gian &amp; Thời lượng</th>
                      <th className="p-2">Tiến độ / Ghi chú / Lỗi</th>
                      <th className="p-2">Hành động</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-850">
                    {syncHistory.map(job => {
                      const isSuccess = job.status === 'success';
                      const isRunning = job.status === 'running';
                      const isTimeout = job.status === 'timeout' || job.status === 'interrupted';
                      const isFailed = job.status === 'failed';

                      // Calculate execution duration
                      let durationText = '';
                      if (job.finishedAt && job.startedAt) {
                        const durSec = Math.max(1, Math.round((new Date(job.finishedAt).getTime() - new Date(job.startedAt).getTime()) / 1000));
                        durationText = ` (${durSec}s)`;
                      } else if (isRunning && job.startedAt) {
                        const elapsedSec = Math.round((Date.now() - new Date(job.startedAt).getTime()) / 1000);
                        durationText = ` (${elapsedSec}s đang chạy)`;
                      }

                      return (
                        <tr key={job.id} className="hover:bg-slate-900/30">
                          <td className="p-2 font-mono text-4xs text-slate-300">{job.id.slice(0, 8)}</td>
                          <td className="p-2">
                            <span className="font-medium text-slate-200">
                              {job.jobType === 'scheduled_cron' ? 'Lập lịch (Cron)' : 'Thủ công (Manual)'}
                            </span>
                          </td>
                          <td className="p-2 font-mono text-4xs">{job.adAccountId || 'N/A'}</td>
                          <td className="p-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-4xs font-bold uppercase ${
                                isSuccess
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : isRunning
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse'
                                  : isTimeout
                                  ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              }`}
                            >
                              {job.status}
                            </span>
                          </td>
                          <td className="p-2 text-4xs font-mono text-slate-400 whitespace-nowrap">
                            <span>{job.startedAt ? formatDate(job.startedAt) : 'N/A'}</span>
                            {durationText && <span className="text-slate-500 font-semibold">{durationText}</span>}
                          </td>
                          <td className="p-2 text-4xs max-w-sm truncate">
                            {isRunning ? (
                              <span className="text-amber-300 font-medium">
                                {job.errorMessage || 'Đang thực thi đồng bộ dữ liệu...'}
                              </span>
                            ) : isSuccess ? (
                              <span className="text-emerald-400 font-medium">
                                Đồng bộ hoàn tất an toàn
                              </span>
                            ) : isTimeout ? (
                              <span className="text-orange-300 font-medium" title={job.errorMessage || ''}>
                                {job.errorMessage || 'Hết hạn lease (Timeout) - Đã giải phóng lock an toàn'}
                              </span>
                            ) : isFailed ? (
                              <span className="text-rose-400 font-medium" title={job.errorMessage || ''}>
                                {job.errorMessage || 'Tiến trình thất bại'}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-medium">
                                {job.errorMessage || job.status}
                              </span>
                            )}
                          </td>
                          <td className="p-2">
                            {(job.status === 'partial' || job.status === 'timeout' || Boolean(job.canResume)) && onResumeJob ? (
                              <button
                                type="button"
                                onClick={() => onResumeJob(job)}
                                className="px-2 py-0.5 bg-amber-600/30 hover:bg-amber-600/50 text-amber-300 border border-amber-500/30 rounded text-4xs font-bold transition-all flex items-center gap-1 shadow-sm"
                                title="Tiếp tục đồng bộ các ngày còn lại từ checkpoint"
                              >
                                <RefreshCw className="w-2.5 h-2.5" />
                                <span>Resume</span>
                              </button>
                            ) : (
                              <span className="text-4xs text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Task 2.5: Data Reconciliation Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Đối soát Dữ liệu Độc lập (Data Reconciliation — Task 2.5)</span>
            </h3>
            <p className="text-2xs text-slate-400 mt-1">
              So sánh đối chiếu trực tiếp giữa chỉ số cấp Account từ Meta Marketing API và dữ liệu Ad-level tổng hợp lưu trong Neon PostgreSQL.
            </p>
          </div>
          {reconcileResult && (
            <div className="flex items-center gap-2">
              <span className="text-3xs text-slate-400">Kiểm tra lúc:</span>
              <span className="text-3xs font-mono font-medium text-slate-300">
                {reconcileResult.verifiedAt.replace('T', ' ').slice(0, 19)} ({reconcileResult.durationMs}ms)
              </span>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4">
            <label className="text-3xs text-slate-400 font-semibold block mb-1 uppercase">
              Tài khoản Quảng cáo
            </label>
            <select
              value={effectiveReconcileAccountId}
              onChange={e => setReconcileAccountId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              {linkedAccounts.length === 0 && <option value="">Chưa có tài khoản liên kết</option>}
              {linkedAccounts.map(acc => (
                <option key={acc.accountId} value={acc.accountId}>
                  {acc.accountName} ({acc.accountId})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="text-3xs text-slate-400 font-semibold block mb-1 uppercase">
              Từ ngày
            </label>
            <input
              type="date"
              value={reconcileDateFrom}
              onChange={e => setReconcileDateFrom(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="text-3xs text-slate-400 font-semibold block mb-1 uppercase">
              Đến ngày
            </label>
            <input
              type="date"
              value={reconcileDateTo}
              onChange={e => setReconcileDateTo(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div className="sm:col-span-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setReconcileDateFrom('2026-10-01');
                setReconcileDateTo('2026-10-31');
              }}
              className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-3xs font-semibold transition-all border border-slate-700"
            >
              Tháng 10 (31 ngày)
            </button>
            <button
              type="button"
              onClick={() => {
                setReconcileDateFrom('2026-10-01');
                setReconcileDateTo('2026-10-07');
              }}
              className="px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-3xs font-semibold transition-all border border-slate-700"
            >
              7 ngày đầu
            </button>
            <button
              type="button"
              disabled={reconciling}
              onClick={handleRunReconciliation}
              className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2"
            >
              {reconciling ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang đối soát...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Chạy Đối soát</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Error message */}
        {reconcileError && (
          <div className="p-3.5 bg-rose-950/30 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{reconcileError}</span>
          </div>
        )}

        {/* Reconciliation Results */}
        {reconcileResult && (
          <div className="space-y-4 pt-2">
            {/* Status Banner */}
            <div
              className={`p-4 rounded-2xl border flex items-center justify-between ${
                reconcileResult.overallStatus === 'MATCH'
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                  : reconcileResult.overallStatus === 'MISMATCH'
                  ? 'bg-rose-950/30 border-rose-500/40 text-rose-300'
                  : reconcileResult.overallStatus === 'INCOMPLETE'
                  ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                  : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
              }`}
            >
              <div className="flex items-center gap-3">
                {reconcileResult.overallStatus === 'MATCH' ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black tracking-wide uppercase px-2 py-0.5 rounded-full bg-slate-900 border">
                      {reconcileResult.overallStatus}
                    </span>
                    <span className="text-xs font-bold">
                      {reconcileResult.overallStatus === 'MATCH'
                        ? `Toàn bộ ${reconcileResult.dateRange.totalDays} ngày báo cáo và 3 chỉ số cốt lõi khớp 100% với Meta API.`
                        : reconcileResult.overallStatus === 'MISMATCH'
                        ? 'Phát hiện chênh lệch chỉ số giữa dữ liệu Meta API và Neon PostgreSQL.'
                        : reconcileResult.overallStatus === 'INCOMPLETE'
                        ? `Có ${reconcileResult.integrity.missingDates.length} ngày chưa có dữ liệu đồng bộ hoàn tất.`
                        : 'Lỗi khi thực hiện truy vấn đối soát dữ liệu.'}
                    </span>
                  </div>
                  <p className="text-3xs text-slate-400 mt-1">
                    Khoảng thời gian: {reconcileResult.dateRange.dateFrom} đến {reconcileResult.dateRange.dateTo} ({reconcileResult.dateRange.totalDays} ngày) • {reconcileResult.totals.neonInsightsCount} bản ghi InsightsDaily
                  </p>
                </div>
              </div>
            </div>

            {/* Metric Comparison Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Spend */}
              <div className={`p-4 rounded-2xl border ${reconcileResult.totals.spend.match ? 'bg-slate-950/60 border-slate-800' : 'bg-rose-950/20 border-rose-500/40'}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-3xs font-bold uppercase text-slate-400">Chi tiêu (Spend)</span>
                  <span className={`text-4xs font-bold px-1.5 py-0.5 rounded ${reconcileResult.totals.spend.match ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                    {reconcileResult.totals.spend.match ? 'KHỚP' : `${reconcileResult.totals.spend.differencePct}%`}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-2xs">
                    <span className="text-slate-500">Meta API:</span>
                    <span className="font-mono text-slate-200">{formatVNDFull(reconcileResult.totals.spend.meta)}</span>
                  </div>
                  <div className="flex justify-between text-2xs">
                    <span className="text-slate-500">Neon DB:</span>
                    <span className="font-mono text-slate-200">{formatVNDFull(reconcileResult.totals.spend.neon)}</span>
                  </div>
                  <div className="flex justify-between text-2xs pt-1 border-t border-slate-800">
                    <span className="text-slate-400 font-medium">Chênh lệch:</span>
                    <span className={`font-mono font-bold ${reconcileResult.totals.spend.difference === 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {reconcileResult.totals.spend.difference === 0 ? '0 VND' : `${reconcileResult.totals.spend.difference.toLocaleString()} VND`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Impressions */}
              <div className={`p-4 rounded-2xl border ${reconcileResult.totals.impressions.match ? 'bg-slate-950/60 border-slate-800' : 'bg-rose-950/20 border-rose-500/40'}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-3xs font-bold uppercase text-slate-400">Hiển thị (Impressions)</span>
                  <span className={`text-4xs font-bold px-1.5 py-0.5 rounded ${reconcileResult.totals.impressions.match ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                    {reconcileResult.totals.impressions.match ? 'KHỚP' : `${reconcileResult.totals.impressions.differencePct}%`}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-2xs">
                    <span className="text-slate-500">Meta API:</span>
                    <span className="font-mono text-slate-200">{reconcileResult.totals.impressions.meta.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-2xs">
                    <span className="text-slate-500">Neon DB:</span>
                    <span className="font-mono text-slate-200">{reconcileResult.totals.impressions.neon.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-2xs pt-1 border-t border-slate-800">
                    <span className="text-slate-400 font-medium">Chênh lệch:</span>
                    <span className={`font-mono font-bold ${reconcileResult.totals.impressions.difference === 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {reconcileResult.totals.impressions.difference.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Clicks */}
              <div className={`p-4 rounded-2xl border ${reconcileResult.totals.clicks.match ? 'bg-slate-950/60 border-slate-800' : 'bg-rose-950/20 border-rose-500/40'}`}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-3xs font-bold uppercase text-slate-400">Nhấp chuột (Clicks)</span>
                  <span className={`text-4xs font-bold px-1.5 py-0.5 rounded ${reconcileResult.totals.clicks.match ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                    {reconcileResult.totals.clicks.match ? 'KHỚP' : `${reconcileResult.totals.clicks.differencePct}%`}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-2xs">
                    <span className="text-slate-500">Meta API:</span>
                    <span className="font-mono text-slate-200">{reconcileResult.totals.clicks.meta.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-2xs">
                    <span className="text-slate-500">Neon DB:</span>
                    <span className="font-mono text-slate-200">{reconcileResult.totals.clicks.neon.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-2xs pt-1 border-t border-slate-800">
                    <span className="text-slate-400 font-medium">Chênh lệch:</span>
                    <span className={`font-mono font-bold ${reconcileResult.totals.clicks.difference === 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {reconcileResult.totals.clicks.difference.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Daily Discrepancy Breakdown Table */}
            <div className="border border-slate-800 rounded-2xl overflow-hidden bg-slate-950/40">
              <div className="p-3 border-b border-slate-800/80 bg-slate-900/40 flex items-center justify-between">
                <span className="text-3xs font-bold text-slate-300 uppercase tracking-wider">
                  Chi tiết Đối soát Từng Ngày ({reconcileResult.dailyBreakdown.length} ngày)
                </span>
                <span className="text-4xs text-slate-400">
                  {reconcileResult.dailyBreakdown.filter(d => d.status === 'MATCH' || d.status === 'EMPTY_DAY').length}/{reconcileResult.dailyBreakdown.length} ngày khớp
                </span>
              </div>
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-left border-collapse text-3xs">
                  <thead>
                    <tr className="bg-slate-900/80 text-slate-400 border-b border-slate-800 font-semibold sticky top-0">
                      <th className="p-2">Ngày</th>
                      <th className="p-2">Trạng thái</th>
                      <th className="p-2">Chi tiêu (Meta / Neon)</th>
                      <th className="p-2">Hiển thị (Meta / Neon)</th>
                      <th className="p-2">Clicks (Meta / Neon)</th>
                      <th className="p-2">Insights</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40 font-mono">
                    {reconcileResult.dailyBreakdown.map(item => (
                      <tr key={item.date} className={item.status === 'MISMATCH' ? 'bg-rose-950/20' : 'hover:bg-slate-800/20'}>
                        <td className="p-2 font-medium text-slate-200">{item.date}</td>
                        <td className="p-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-4xs font-bold ${
                              item.status === 'MATCH'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : item.status === 'EMPTY_DAY'
                                ? 'bg-blue-500/20 text-blue-300'
                                : item.status === 'INCOMPLETE'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="p-2 text-slate-300">
                          {item.spend.meta.toLocaleString()} / {item.spend.neon.toLocaleString()}
                          {item.spend.difference !== 0 && (
                            <span className="text-rose-400 ml-1">({item.spend.difference > 0 ? `+${item.spend.difference}` : item.spend.difference})</span>
                          )}
                        </td>
                        <td className="p-2 text-slate-300">
                          {item.impressions.meta.toLocaleString()} / {item.impressions.neon.toLocaleString()}
                          {item.impressions.difference !== 0 && (
                            <span className="text-rose-400 ml-1">({item.impressions.difference > 0 ? `+${item.impressions.difference}` : item.impressions.difference})</span>
                          )}
                        </td>
                        <td className="p-2 text-slate-300">
                          {item.clicks.meta.toLocaleString()} / {item.clicks.neon.toLocaleString()}
                          {item.clicks.difference !== 0 && (
                            <span className="text-rose-400 ml-1">({item.clicks.difference > 0 ? `+${item.clicks.difference}` : item.clicks.difference})</span>
                          )}
                        </td>
                        <td className="p-2 text-slate-400">{item.neonInsightsCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Task 2.6: Data Health Monitor Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>Giám sát Sức khỏe Dữ liệu (Data Health Monitor — Task 2.6)</span>
            </h3>
            <p className="text-2xs text-slate-400 mt-1">
              Theo dõi tập trung tình trạng đồng bộ và đối soát từng ngày: Đã xác minh, Chưa xác minh, Khuyết thiếu, Lỗi hoặc Cũ cần làm mới.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {healthData && (
              <span className="text-3xs font-mono text-slate-400">
                Cập nhật: {healthData.checkedAt.replace('T', ' ').slice(0, 19)}
              </span>
            )}
            <button
              type="button"
              disabled={loadingHealth}
              onClick={() => fetchHealthData()}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold transition-all border border-slate-700 flex items-center gap-1.5"
              title="Tải lại sức khỏe dữ liệu"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingHealth ? 'animate-spin text-indigo-400' : ''}`} />
              <span className="text-3xs">Làm mới</span>
            </button>
          </div>
        </div>

        {/* Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4">
            <label className="text-3xs text-slate-400 font-semibold block mb-1 uppercase">
              Tài khoản Quảng cáo
            </label>
            <select
              value={effectiveHealthAccountId}
              onChange={e => setHealthAccountId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              {linkedAccounts.length === 0 && <option value="">Chưa có tài khoản liên kết</option>}
              {linkedAccounts.map(acc => (
                <option key={acc.accountId} value={acc.accountId}>
                  {acc.accountName} ({acc.accountId})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <label className="text-3xs text-slate-400 font-semibold block mb-1 uppercase">
              Từ ngày
            </label>
            <input
              type="date"
              value={healthDateFrom}
              onChange={e => setHealthDateFrom(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="text-3xs text-slate-400 font-semibold block mb-1 uppercase">
              Đến ngày
            </label>
            <input
              type="date"
              value={healthDateTo}
              onChange={e => setHealthDateTo(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div className="sm:col-span-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setHealthDateFrom('2026-10-01');
                setHealthDateTo('2026-10-31');
              }}
              className="w-full px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-3xs font-semibold transition-all border border-slate-700"
            >
              Tháng 10 (31 ngày)
            </button>
          </div>
        </div>

        {healthError && (
          <div className="p-3 bg-rose-950/30 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{healthError}</span>
          </div>
        )}

        {healthData && (
          <div className="space-y-6">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-center">
              <div className="p-2.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                <span className="text-4xs text-slate-400 uppercase font-bold block mb-1">Tổng Ngày</span>
                <span className="text-sm font-extrabold text-slate-100 font-mono">{healthData.summary.totalExpected}</span>
              </div>
              <div className="p-2.5 bg-emerald-950/20 border border-emerald-500/30 rounded-xl">
                <span className="text-4xs text-emerald-400 uppercase font-bold block mb-1">Đã Xác Minh</span>
                <span className="text-sm font-extrabold text-emerald-300 font-mono">{healthData.summary.verified}</span>
              </div>
              <div className="p-2.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                <span className="text-4xs text-slate-400 uppercase font-bold block mb-1">Chưa Đối Soát</span>
                <span className="text-sm font-extrabold text-slate-300 font-mono">{healthData.summary.unverified}</span>
              </div>
              <div className="p-2.5 bg-rose-950/20 border border-rose-500/30 rounded-xl">
                <span className="text-4xs text-rose-400 uppercase font-bold block mb-1">Lệch Số Liệu</span>
                <span className="text-sm font-extrabold text-rose-300 font-mono">{healthData.summary.mismatch}</span>
              </div>
              <div className="p-2.5 bg-amber-950/20 border border-amber-500/30 rounded-xl">
                <span className="text-4xs text-amber-400 uppercase font-bold block mb-1">Khuyết Thiếu</span>
                <span className="text-sm font-extrabold text-amber-300 font-mono">{healthData.summary.missing}</span>
              </div>
              <div className="p-2.5 bg-rose-950/20 border border-rose-500/30 rounded-xl">
                <span className="text-4xs text-rose-400 uppercase font-bold block mb-1">Đồng Bộ Lỗi</span>
                <span className="text-sm font-extrabold text-rose-300 font-mono">{healthData.summary.failed}</span>
              </div>
              <div className="p-2.5 bg-red-950/30 border border-red-500/40 rounded-xl">
                <span className="text-4xs text-red-400 uppercase font-bold block mb-1">Làm Mới Lỗi</span>
                <span className="text-sm font-extrabold text-red-300 font-mono">{healthData.summary.refreshFailed}</span>
              </div>
              <div className="p-2.5 bg-orange-950/20 border border-orange-500/30 rounded-xl">
                <span className="text-4xs text-orange-400 uppercase font-bold block mb-1">Cũ Cần Refresh</span>
                <span className="text-sm font-extrabold text-orange-300 font-mono">{healthData.summary.stale}</span>
              </div>
            </div>

            {/* Date-Level Matrix & Detail Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Date Matrix / Calendar Grid (7 cols) */}
              <div className="lg:col-span-8 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-3xs font-bold text-slate-400 uppercase tracking-wider">
                    Ma Trận Sức Khỏe Dữ Liệu Theo Ngày ({healthData.dates.length} ngày)
                  </span>
                  <span className="text-4xs text-slate-500">
                    Bấm vào từng ngày để xem chi tiết
                  </span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                  {healthData.dates.map(d => {
                    const isSelected = selectedHealthDate?.reportingDate === d.reportingDate;
                    const dayNum = d.reportingDate.slice(-2);
                    const statusColors = {
                      VERIFIED: 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300 hover:border-emerald-400',
                      UNVERIFIED: 'bg-slate-950/60 border-slate-700/60 text-slate-300 hover:border-slate-500',
                      MISMATCH: 'bg-rose-950/30 border-rose-500/50 text-rose-300 hover:border-rose-400',
                      FAILED: 'bg-rose-950/40 border-rose-600/60 text-rose-300 hover:border-rose-400',
                      REFRESH_FAILED: 'bg-red-950/40 border-red-500/60 text-red-300 hover:border-red-400',
                      MISSING: 'bg-amber-950/30 border-amber-500/50 text-amber-300 hover:border-amber-400',
                      IN_PROGRESS: 'bg-purple-950/30 border-purple-500/50 text-purple-300 animate-pulse',
                      STALE: 'bg-orange-950/30 border-orange-500/50 text-orange-300 hover:border-orange-400',
                    }[d.displayStatus] || 'bg-slate-950 border-slate-800 text-slate-400';

                    return (
                      <button
                        key={d.reportingDate}
                        type="button"
                        onClick={() => setSelectedHealthDate(d)}
                        className={`p-2 rounded-xl border text-left transition-all relative flex flex-col justify-between h-16 ${statusColors} ${
                          isSelected ? 'ring-2 ring-indigo-500 shadow-lg' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className="text-xs font-black font-mono">{dayNum}</span>
                          <span className="text-5xs font-bold uppercase tracking-tight">
                            {d.displayStatus === 'VERIFIED' ? '✓' : d.displayStatus === 'REFRESH_FAILED' ? '⚠' : d.displayStatus === 'MISMATCH' ? '≠' : d.displayStatus === 'MISSING' ? '✕' : ''}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-4xs font-mono block truncate opacity-90">
                            {d.spend > 0 ? `${(d.spend / 1000000).toFixed(1)}M` : d.isEmptyDay ? '0đ' : '—'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Status Legend */}
                <div className="flex flex-wrap items-center gap-3 pt-2 text-4xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-emerald-500/40 border border-emerald-500" />
                    <span>Đã Xác Minh (VERIFIED)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-slate-700 border border-slate-600" />
                    <span>Chưa Đối Soát (UNVERIFIED)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-rose-500/40 border border-rose-500" />
                    <span>Lệch Số Liệu (MISMATCH)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-red-500/40 border border-red-500" />
                    <span>Làm Mới Lỗi (REFRESH_FAILED)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-amber-500/40 border border-amber-500" />
                    <span>Khuyết Thiếu (MISSING)</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded bg-orange-500/40 border border-orange-500" />
                    <span>Cũ Cần Refresh (STALE)</span>
                  </span>
                </div>
              </div>

              {/* Right: Selected Date Detail Card (4 cols) */}
              <div className="lg:col-span-4 bg-slate-950/70 border border-slate-800 rounded-2xl p-4.5 space-y-4">
                {selectedHealthDate ? (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                      <div>
                        <span className="text-4xs text-slate-500 uppercase font-semibold block">Ngày báo cáo</span>
                        <h4 className="text-sm font-black font-mono text-slate-100">{selectedHealthDate.reportingDate}</h4>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-3xs font-extrabold uppercase ${
                          selectedHealthDate.displayStatus === 'VERIFIED'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : selectedHealthDate.displayStatus === 'MISMATCH'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            : selectedHealthDate.displayStatus === 'REFRESH_FAILED'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                            : selectedHealthDate.displayStatus === 'MISSING'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : selectedHealthDate.displayStatus === 'STALE'
                            ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {selectedHealthDate.displayStatus}
                      </span>
                    </div>

                    {/* Refresh Failed Alert Banner */}
                    {selectedHealthDate.displayStatus === 'REFRESH_FAILED' && (
                      <div className="p-3 bg-red-950/40 border border-red-500/40 rounded-xl space-y-1 text-3xs text-red-200">
                        <span className="font-bold block text-4xs uppercase text-red-400 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" /> Lần làm mới dữ liệu gần nhất đã thất bại
                        </span>
                        <p className="text-4xs leading-relaxed opacity-90">
                          Dữ liệu lịch sử đã lưu trước đó vẫn được bảo toàn để phục vụ báo cáo ({formatVNDFull(selectedHealthDate.spend)}, {selectedHealthDate.insightsCount} bản ghi), nhưng hệ thống chưa thể cập nhật dữ liệu mới nhất từ Meta API.
                        </p>
                      </div>
                    )}

                    {/* Status Info */}
                    <div className="space-y-2 text-3xs">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Trạng thái đồng bộ:</span>
                        <span className="font-mono text-slate-200 font-bold">{selectedHealthDate.syncStatus}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Trạng thái đối soát:</span>
                        <span className="font-mono text-slate-200 font-bold">{selectedHealthDate.verificationStatus}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Parent Job ID:</span>
                        <span className="font-mono text-slate-300">{selectedHealthDate.latestJobId || '—'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Đồng bộ lúc:</span>
                        <span className="font-mono text-slate-400">
                          {selectedHealthDate.lastSyncAt ? selectedHealthDate.lastSyncAt.slice(0, 19).replace('T', ' ') : 'Chưa có'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Đối soát lúc:</span>
                        <span className="font-mono text-slate-400">
                          {selectedHealthDate.lastVerifiedAt ? selectedHealthDate.lastVerifiedAt.slice(0, 19).replace('T', ' ') : 'Chưa đối soát'}
                        </span>
                      </div>
                    </div>

                    {/* Metric Values */}
                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <span className="text-4xs text-slate-500 uppercase font-semibold block">Số liệu lưu trong Neon</span>
                      <div className="grid grid-cols-2 gap-2 text-3xs font-mono">
                        <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                          <span className="text-4xs text-slate-500 block">Chi tiêu</span>
                          <span className="font-bold text-slate-100">{formatVNDFull(selectedHealthDate.spend)}</span>
                        </div>
                        <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                          <span className="text-4xs text-slate-500 block">Hiển thị</span>
                          <span className="font-bold text-slate-100">{selectedHealthDate.impressions.toLocaleString()}</span>
                        </div>
                        <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                          <span className="text-4xs text-slate-500 block">Clicks</span>
                          <span className="font-bold text-slate-100">{selectedHealthDate.clicks.toLocaleString()}</span>
                        </div>
                        <div className="p-2 bg-slate-900 border border-slate-800 rounded-lg">
                          <span className="text-4xs text-slate-500 block">Bản ghi Ad</span>
                          <span className="font-bold text-slate-100">{selectedHealthDate.insightsCount}</span>
                        </div>
                      </div>
                    </div>

                    {/* Differences if Mismatch */}
                    {selectedHealthDate.metricDifferences && (
                      <div className="p-3 bg-rose-950/20 border border-rose-500/30 rounded-xl space-y-1 text-3xs">
                        <span className="text-4xs font-bold uppercase text-rose-400 block">Chênh lệch với Meta API</span>
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-400">Lệch Chi tiêu:</span>
                          <span className="font-bold text-rose-300">{selectedHealthDate.metricDifferences.spendDiff.toLocaleString()} VND</span>
                        </div>
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-400">Lệch Hiển thị:</span>
                          <span className="font-bold text-rose-300">{selectedHealthDate.metricDifferences.impressionsDiff.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between font-mono">
                          <span className="text-slate-400">Lệch Clicks:</span>
                          <span className="font-bold text-rose-300">{selectedHealthDate.metricDifferences.clicksDiff.toLocaleString()}</span>
                        </div>
                      </div>
                    )}

                    {/* Error info if Failed */}
                    {selectedHealthDate.lastError && (
                      <div className="p-3 bg-rose-950/30 border border-rose-500/30 rounded-xl space-y-1 text-3xs text-rose-300">
                        <span className="font-bold block text-4xs uppercase text-rose-400">Thông điệp lỗi gần nhất</span>
                        <p className="font-mono text-4xs leading-relaxed">{selectedHealthDate.lastError}</p>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="p-8 text-center text-slate-500 text-xs">
                    Chọn một ngày trên ma trận để xem chi tiết
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Cập nhật Token (Update Access Token) */}
      {updateTokenConn && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-base font-extrabold text-slate-100 flex items-center gap-2">
                  <Key className="w-5 h-5 text-amber-400" /> Cập nhật Meta Access Token
                </h4>
                <p className="text-xs text-slate-400 mt-1">
                  Kết nối: <span className="font-bold text-slate-200">{updateTokenConn.connectionName}</span>
                </p>
              </div>
              <button
                onClick={() => setUpdateTokenConn(null)}
                className="p-1 text-slate-500 hover:text-slate-300 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitUpdateToken} className="space-y-4">
              <div>
                <label className="text-slate-400 text-3xs font-semibold block mb-1.5 uppercase">
                  Meta User Access Token Mới
                </label>
                <textarea
                  rows={4}
                  value={newTokenInput}
                  onChange={e => setNewTokenInput(e.target.value)}
                  placeholder="Dán mã Meta Access Token (User Token / System User Token) từ Meta Graph API Explorer..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-slate-200 text-2xs font-mono focus:outline-none focus:border-indigo-500"
                />
                <p className="text-4xs text-slate-500 mt-1">
                  Hệ thống sẽ ngay lập tức gọi Meta Graph API để xác thực quyền <code className="text-emerald-400">ads_read</code> và mã hóa AES-256 trước khi lưu.
                </p>
              </div>

              {updateTokenError && (
                <div className="p-3 bg-rose-950/30 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{updateTokenError}</span>
                </div>
              )}

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUpdateTokenConn(null)}
                  disabled={updatingToken}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={updatingToken}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-lg disabled:opacity-50"
                >
                  {updatingToken && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{updatingToken ? 'Đang xác thực & lưu...' : 'Lưu & Xác thực Token'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Inspect Live Data (Soát xét dữ liệu Live Meta Ads) */}
      {inspectAccount && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full p-6 space-y-5 shadow-2xl my-8">
            <div className="flex items-start justify-between border-b border-slate-800/80 pb-4">
              <div>
                <div className="flex items-center space-x-2">
                  <Search className="w-5 h-5 text-indigo-400" />
                  <h4 className="text-base font-extrabold text-slate-100">
                    Soát xét dữ liệu trực tiếp (Meta Inspect API)
                  </h4>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Tài khoản: <span className="font-bold text-slate-200">{inspectAccount.accountName}</span> (
                  <code className="text-indigo-400 font-mono">{inspectAccount.accountId}</code>)
                </p>
              </div>
              <button
                onClick={() => setInspectAccount(null)}
                className="p-1 text-slate-500 hover:text-slate-300 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter Date Range */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-950/40 p-3.5 rounded-xl border border-slate-850">
              <div>
                <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-slate-500" /> Từ ngày (Date From)
                </label>
                <input
                  type="date"
                  value={inspectDateFrom}
                  onChange={e => setInspectDateFrom(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-slate-200 text-2xs focus:outline-none"
                />
              </div>
              <div>
                <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-slate-500" /> Đến ngày (Date To)
                </label>
                <input
                  type="date"
                  value={inspectDateTo}
                  onChange={e => setInspectDateTo(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-slate-200 text-2xs focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleExecuteInspect}
                disabled={inspecting}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center space-x-2 shadow-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} />
                <span>{inspecting ? 'Đang truy vấn Meta Graph API...' : 'Chạy Inspect (Soát xét)'}</span>
              </button>
            </div>

            {/* Error Banner */}
            {inspectError && (
              <div className="p-3.5 bg-rose-950/30 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{inspectError}</span>
              </div>
            )}

            {/* Inspect Result Display */}
            {inspectResult && (
              <div className="space-y-4 pt-2">
                {/* Data Mode Banner */}
                <div
                  className={`p-3.5 rounded-xl border flex items-center justify-between ${
                    inspectResult.dataMode === 'LIVE'
                      ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                      : 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <div>
                      <span className="font-extrabold text-xs block">
                        Chế độ dữ liệu: {inspectResult.dataMode === 'LIVE' ? 'LIVE (Dữ liệu Thật từ Meta)' : 'MOCK (Dữ liệu Giả lập)'}
                      </span>
                      <span className="text-3xs opacity-80">
                        Khoảng thời gian: {inspectResult.dateRange?.since} → {inspectResult.dateRange?.until}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-3xs font-extrabold uppercase border ${
                      inspectResult.dataMode === 'LIVE'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {inspectResult.dataMode}
                  </span>
                </div>

                {/* Account Insights Summary KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-850">
                    <span className="text-4xs uppercase tracking-wider text-slate-500 font-bold block mb-1">
                      Tổng chi tiêu (Spend)
                    </span>
                    <span className="text-sm font-extrabold text-indigo-400">
                      {formatVNDFull(inspectResult.accountInsightsSummary?.spend || 0)}
                    </span>
                  </div>
                  <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-850">
                    <span className="text-4xs uppercase tracking-wider text-slate-500 font-bold block mb-1">
                      Lượt hiển thị (Impressions)
                    </span>
                    <span className="text-sm font-extrabold text-slate-200">
                      {(inspectResult.accountInsightsSummary?.impressions || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-850">
                    <span className="text-4xs uppercase tracking-wider text-slate-500 font-bold block mb-1">
                      Lượt click (Clicks)
                    </span>
                    <span className="text-sm font-extrabold text-slate-200">
                      {(inspectResult.accountInsightsSummary?.clicks || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-slate-950/50 p-3 rounded-xl border border-slate-850">
                    <span className="text-4xs uppercase tracking-wider text-slate-500 font-bold block mb-1">
                      Lượt tiếp cận (Reach)
                    </span>
                    <span className="text-sm font-extrabold text-slate-200">
                      {(inspectResult.accountInsightsSummary?.reach || 0).toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Entity Counts */}
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-slate-950/30 p-2.5 rounded-xl border border-slate-850">
                    <span className="text-3xs text-slate-400 block">Chiến dịch (Campaigns)</span>
                    <span className="text-base font-bold text-slate-200">
                      {inspectResult.campaigns?.count || 0}
                    </span>
                  </div>
                  <div className="bg-slate-950/30 p-2.5 rounded-xl border border-slate-850">
                    <span className="text-3xs text-slate-400 block">Nhóm QC (Ad Sets)</span>
                    <span className="text-base font-bold text-slate-200">
                      {inspectResult.adsets?.count || 0}
                    </span>
                  </div>
                  <div className="bg-slate-950/30 p-2.5 rounded-xl border border-slate-850">
                    <span className="text-3xs text-slate-400 block">Mẫu QC (Ads)</span>
                    <span className="text-base font-bold text-slate-200">
                      {inspectResult.ads?.count || 0}
                    </span>
                  </div>
                </div>

                {/* Target Account Benchmark Comparison (For GIS Hà Nội act_1380498158917028) */}
                {inspectAccount.accountId.includes('1380498158917028') && (
                  <div className="p-3.5 bg-slate-950/60 rounded-xl border border-indigo-500/20 space-y-2">
                    <span className="text-3xs uppercase font-extrabold text-indigo-300 block tracking-wider">
                      ★ Đối chiếu chuẩn Meta Graph API Explorer (Tháng 10/2026):
                    </span>
                    <div className="grid grid-cols-3 gap-2 text-3xs">
                      <div>
                        <span className="text-slate-500 block">Spend Chuẩn:</span>
                        <span className="font-mono text-emerald-400 font-bold">293.127.866 đ</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Impressions Chuẩn:</span>
                        <span className="font-mono text-slate-300 font-bold">4.508.895</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Clicks Chuẩn:</span>
                        <span className="font-mono text-slate-300 font-bold">68.567</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Campaign Sample List */}
                {inspectResult.campaigns?.sample && inspectResult.campaigns.sample.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-3xs font-bold text-slate-400 uppercase tracking-wider block">
                      Mẫu Chiến dịch ({inspectResult.campaigns.sample.length}):
                    </span>
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                      {inspectResult.campaigns.sample.map(camp => (
                        <div
                          key={camp.id}
                          className="p-2 bg-slate-950/40 border border-slate-850 rounded-lg flex items-center justify-between text-3xs"
                        >
                          <div className="truncate mr-2">
                            <span className="font-semibold text-slate-200 block truncate">{camp.name}</span>
                            <span className="font-mono text-4xs text-slate-500">{camp.id}</span>
                          </div>
                          <span className="px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded text-4xs font-mono uppercase shrink-0">
                            {camp.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
