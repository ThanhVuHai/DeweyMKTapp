'use client';

import React from 'react';
import {
  Activity, Users, DollarSign, Target, Award, ShieldAlert,
  AlertTriangle, CheckCircle, Info, ChevronDown, ChevronUp
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

interface DiagnosisTabProps {
  filters: {
    accountIds: string; // comma-separated Meta account IDs; empty = all accounts
    dateFrom: string;
    dateTo: string;
    campus: string;
    grade: string;
    source: string;
  };
  triggerRefresh: number;
}

interface DiagnosisAlert {
  id?: string;
  type?: string;
  title: string;
  severity: 'high' | 'medium' | 'low';
  confidence: 'high' | 'medium' | 'low';
  message: string;
  rootCause: string;
  recommendedActions: string[];
  actionRequired?: string;
}

interface SkippedRule {
  ruleName?: string;
  type?: string;
  reason: string;
}

interface QlCreationBreakdown {
  total: number | null;
  sameMonth: number | null;
  priorMonths: number | null;
  unknownCreationMonth: number | null;
  sameMonthLabel: string;
  priorMonthsLabel: string;
  unknownCreationMonthLabel: string;
}

interface GradeAllocationProgressRow {
  kind: 'allocated' | 'remaining';
  label: string;
  grades: string[];
  targetLeads: number | null;
  targetQualifiedLeads: number | null;
  leads: number | null;
  qualifiedLeads: number | null;
}

interface CampusBriefItem {
  campus: string;
  campusName: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  metaLeads: number;
  metaCpl: number | null;
  leads: number | null;
  crmLeadCount: number;
  crmCoverage: 'confirmed' | 'partial' | 'unknown';
  qualifiedLeads: number | null;
  cohortQualifiedLeads?: number | null;
  qlBreakdown?: QlCreationBreakdown;
  kpiTargetQL: number;
  qlGap: number | null;
  achievementRate: number | null;
  gradeAllocationProgress?: { rows: GradeAllocationProgressRow[]; overAllocated: boolean } | null;
  leadToQlRate: number | null;
  leadToQlBasis?: string;
  cpl: number | null;
  cpql: number | null;
  status: 'meeting_kpi' | 'behind_pacing' | 'partial_crm' | 'unknown_crm' | 'zero_ql' | 'no_target';
  statusLabel: string;
  nextAction: string;
  evidenceSummary: string;
}

interface SegmentBreakdownItem {
  campus: string;
  grade: string;
  source: string;
  spend: number;
  metaLeads?: number;
  leads: number | null;
  crmLeadCount?: number;
  crmCoverage?: 'confirmed' | 'partial' | 'unknown';
  qualifiedLeads: number | null;
  leadToQlRate: number | null;
  cpql: number | null;
  status: string;
  kpiTargetQL?: number;
}

interface ContentAttributionItem {
  angle: string;
  hookType: string;
  format: string;
  creator: string;
  spend: number;
  metaLeads?: number;
  leads: number | null;
  qualifiedLeads: number | null;
  leadToQlRate: number | null;
  cpl: number | null;
  cpql: number | null;
}

interface DailyTrendDiagnosis {
  date: string;
  spend: number;
  metaLeads?: number;
  leads: number | null;
  qualifiedLeads: number | null;
  dayStatus?: 'verified_with_ql' | 'verified_zero' | 'missing_day' | 'unverified_crm';
  dayStatusLabel?: string;
  leadToQlRate: number | null;
  cpl: number | null;
  cpql: number | null;
}

interface DiagnosisSummary {
  spend: number;
  impressions: number;
  metaLeads?: number;
  metaCpl?: number | null;
  leads: number | null;
  confirmedCrmLeads?: number;
  cpl: number | null;
  qualifiedLeads: number | null;
  cohortQualifiedLeads?: number | null;
  confirmedQualifiedLeads?: number;
  qlBreakdown?: QlCreationBreakdown;
  confirmedQlBreakdown?: QlCreationBreakdown;
  verifiedContributingCampuses?: string[];
  verifiedCampusBreakdown?: { campus: string; leads: number; qualifiedLeads: number }[];
  summaryReconciliationNote?: string;
  crmCoverage?: 'confirmed' | 'partial' | 'unknown';
  kpiTargetQL: number;
  qlForecast: number | null;
  forecastNote?: string;
  cpql: number | null;
  leadToQlRate: number | null;
  leadToQlBasis?: string;
}

interface DiagnosticsMeta {
  rulesEvaluated: number;
  alertsTriggered: number;
  scannedRulesCount?: number;
  activeAlertsCount?: number;
  skippedRules: SkippedRule[];
}

interface DataQuality {
  unmatchedCrmLeads: number;
  unmatchedInsights: number;
  unattributedQualifiedLeads: number;
  missingQualificationDateCount?: number;
  unknownCrmCampuses?: string[];
  partialCrmCampuses?: string[];
  reachReliabilityNote?: string;
  warnings: string[];
}

interface DiagnosisData {
  summary: DiagnosisSummary;
  campusBrief?: CampusBriefItem[];
  diagnostics: DiagnosisAlert[];
  diagnosticsMeta: DiagnosticsMeta;
  segmentBreakdown: SegmentBreakdownItem[];
  contentAttribution: ContentAttributionItem[];
  dailyTrends: DailyTrendDiagnosis[];
  dataQuality: DataQuality;
}

export default function DiagnosisTab({ filters, triggerRefresh }: DiagnosisTabProps) {
  const [data, setData] = React.useState<DiagnosisData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [expandedSkipped, setExpandedSkipped] = React.useState(false);
  const [dataQualityCollapsed, setDataQualityCollapsed] = React.useState(false);

  React.useEffect(() => {
    async function fetchDiagnosisData() {
      // Mandate date filter parameters
      if (!filters.dateFrom || !filters.dateTo) {
        setLoading(false);
        setData(null);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const queryParams = new URLSearchParams({
          accountIds: filters.accountIds,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
          campus: filters.campus,
          grade: filters.grade,
          source: filters.source,
        });

        const res = await fetch(`/api/dashboard/ql-diagnosis?${queryParams.toString()}`);
        const result = await res.json();

        if (!res.ok) {
          throw new Error(result.error || 'Failed to fetch diagnosis data');
        }

        setData(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
        setError(message);
      } finally {
        setLoading(false);
      }
    }

    fetchDiagnosisData();
  }, [filters, triggerRefresh]);

  // Formatter utilities
  function formatVNDValue(amount: number | null | undefined): string {
    if (amount === null || amount === undefined) return 'N/A';
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
      .format(amount)
      .replace('₫', 'đ')
      .trim();
  }

  function formatPercent(val: number | null | undefined): string {
    if (val === null || val === undefined) return 'N/A';
    return `${val.toFixed(1)}%`;
  }

  function formatNumber(val: number | null | undefined): string {
    if (val === null || val === undefined) return 'N/A';
    return val.toLocaleString('vi-VN');
  }

  // Date Check validation
  if (!filters.dateFrom || !filters.dateTo) {
    return (
      <div className="flex flex-col items-center justify-center p-16 text-center border-2 border-dashed border-slate-800 rounded-3xl bg-slate-900/20 backdrop-blur-md">
        <CalendarIcon className="w-16 h-16 text-indigo-400 opacity-60 mb-6 animate-bounce" />
        <h3 className="font-bold text-xl text-slate-200">Khoảng thời gian chưa được chọn</h3>
        <p className="text-slate-400 max-w-md mt-2 text-sm">
          Vui lòng chọn khoảng thời gian **dateFrom** và **dateTo** trên thanh bộ lọc phía trên để chạy chẩn đoán Qualified Leads (QL).
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map(n => (
            <div key={n} className="h-32 bg-slate-800/50 rounded-2xl border border-slate-700/50" />
          ))}
        </div>
        <div className="h-48 bg-slate-800/50 rounded-2xl border border-slate-700/50" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-96 bg-slate-800/50 rounded-2xl border border-slate-700/50" />
          <div className="h-96 bg-slate-800/50 rounded-2xl border border-slate-700/50" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-950/20 border border-rose-500/50 text-rose-200 p-6 rounded-2xl flex items-start space-x-4">
        <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-1" />
        <div>
          <h3 className="font-semibold text-lg">Lỗi Chẩn Đoán</h3>
          <p className="text-sm opacity-90 mt-1">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { summary, campusBrief = [], segmentBreakdown, contentAttribution, dailyTrends, diagnostics, diagnosticsMeta, dataQuality } = data;

  const cards = [
    {
      title: 'Chi Phí Quảng Cáo',
      value: formatVNDValue(summary.spend),
      sub: `${formatNumber(summary.impressions)} Lượt hiển thị`,
      icon: DollarSign,
      color: 'from-pink-500 to-rose-500',
    },
    {
      title: 'Tổng Leads (CRM)',
      value: summary.leads !== null
        ? `${formatNumber(summary.leads)} Leads`
        : summary.crmCoverage === 'partial'
          ? `${formatNumber(summary.confirmedCrmLeads)} Leads (Partial)`
          : 'N/A',
      sub: `CPL (CRM): ${formatVNDValue(summary.cpl)} · Meta Leads (nền tảng): ${formatNumber(summary.metaLeads)}`,
      icon: Users,
      color: 'from-emerald-500 to-teal-500',
    },
    {
      title: 'Tổng QL đạt chuẩn trong kỳ',
      value: summary.qualifiedLeads !== null
        ? `${formatNumber(summary.qualifiedLeads)} / ${formatNumber(summary.kpiTargetQL)} QL`
        : summary.crmCoverage === 'partial'
          ? `${formatNumber(summary.confirmedQualifiedLeads)} QL (Partial)`
          : `N/A / ${formatNumber(summary.kpiTargetQL)} QL`,
      sub: summary.summaryReconciliationNote || (
        summary.qlForecast !== null
          ? `Dự báo cuối tháng: ${formatNumber(summary.qlForecast)} QL`
          : `Dự báo: N/A (${summary.forecastNote})`
      ),
      breakdown: summary.qualifiedLeads !== null ? summary.qlBreakdown : summary.confirmedQlBreakdown,
      icon: Target,
      color: 'from-violet-500 to-indigo-500',
    },
    {
      title: 'CPQL Trung Bình',
      value: formatVNDValue(summary.cpql),
      sub: summary.leadToQlBasis || `Cohort Lead→QL: ${formatPercent(summary.leadToQlRate)}`,
      icon: Award,
      color: 'from-amber-500 to-orange-500',
    }
  ];

  return (
    <div className="space-y-8 text-slate-300">

      {/* 1. Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {cards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <div key={idx} className="relative overflow-hidden group bg-slate-900/60 border border-slate-800/80 p-6 rounded-2xl shadow-xl">
              <div className={`absolute top-0 right-0 w-24 h-24 bg-gradient-to-br ${card.color} opacity-5 blur-2xl group-hover:opacity-15 transition-opacity rounded-full`} />
              <div className="flex justify-between items-start">
                <div className="space-y-2">
                  <span className="text-slate-400 text-xs font-semibold uppercase tracking-wider">{card.title}</span>
                  <div className="text-2xl font-extrabold text-slate-100">{card.value}</div>
                  <span className="text-slate-400 text-xs block font-medium">{card.sub}</span>
                  {'breakdown' in card && card.breakdown && card.breakdown.total !== null && (
                    <div className="pt-1.5 space-y-0.5 text-3xs text-slate-300 border-t border-slate-800/70">
                      <div>• {card.breakdown.sameMonthLabel}: <span className="font-bold text-slate-100">{card.breakdown.sameMonth}</span></div>
                      <div>• {card.breakdown.priorMonthsLabel}: <span className="font-bold text-slate-100">{card.breakdown.priorMonths}</span></div>
                      {(card.breakdown.unknownCreationMonth ?? 0) > 0 && (
                        <div>• {card.breakdown.unknownCreationMonthLabel}: <span className="font-bold text-amber-300">{card.breakdown.unknownCreationMonth}</span></div>
                      )}
                    </div>
                  )}
                </div>
                <div className={`p-3 bg-gradient-to-br ${card.color} rounded-xl shadow-lg`}>
                  <Icon className="w-5 h-5 text-white" />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 1.5 Morning Decision Brief by Campus (CG, THT, HP, OP) */}
      {campusBrief.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-extrabold text-lg text-slate-200 uppercase tracking-wider">
                Morning Decision Brief — Theo Cơ Sở
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Tóm tắt hiệu suất & hành động tiếp theo dựa trên bằng chứng cho CG, THT, HP, OP
              </p>
            </div>
            <span className="text-2xs font-extrabold uppercase bg-indigo-950/60 border border-indigo-500/30 rounded-lg px-2.5 py-1 text-indigo-300">
              Morning Brief MVP
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {campusBrief.map((camp) => {
              const badgeStyle =
                camp.status === 'meeting_kpi'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : camp.status === 'unknown_crm' || camp.status === 'partial_crm'
                    ? 'bg-slate-700/40 text-slate-300 border-slate-600/60'
                    : camp.status === 'zero_ql' || camp.status === 'behind_pacing'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/40';

              return (
                <div
                  key={camp.campus}
                  className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-6 shadow-xl space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-400">
                          {camp.campus}
                        </span>
                        <h4 className="font-extrabold text-base text-slate-100">
                          {camp.campusName}
                        </h4>
                        <span className="text-2xs text-slate-400 block mt-0.5">
                          {camp.evidenceSummary}
                        </span>
                      </div>
                      <span className={`text-3xs font-bold uppercase border px-2.5 py-1 rounded-full shrink-0 ${badgeStyle}`}>
                        {camp.statusLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-3">
                        <span className="text-slate-400 text-3xs block">Chi phí / CPL (CRM)</span>
                        <span className="font-bold text-slate-100 block mt-0.5">{formatVNDValue(camp.spend)}</span>
                        <span className="text-slate-400 text-3xs block">CPL: {formatVNDValue(camp.cpl)}</span>
                      </div>
                      <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-3">
                        <span className="text-slate-400 text-3xs block">Leads (CRM) / Meta</span>
                        <span className="font-bold text-slate-100 block mt-0.5">{formatNumber(camp.leads)} CRM</span>
                        <span className="text-slate-400 text-3xs block">
                          Meta (nền tảng): {formatNumber(camp.metaLeads)} · CTR {formatPercent(camp.ctr)}
                        </span>
                      </div>
                      <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-3">
                        <span className="text-slate-400 text-3xs block">Tổng QL đạt chuẩn trong kỳ</span>
                        <span className="font-bold text-slate-100 block mt-0.5">
                          {formatNumber(camp.qualifiedLeads)} / {formatNumber(camp.kpiTargetQL)}
                        </span>
                        <span className="text-slate-400 text-3xs block">
                          Đạt: {formatPercent(camp.achievementRate)}
                        </span>
                      </div>
                      <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-3">
                        <span className="text-slate-400 text-3xs block">CPQL / Lead→QL</span>
                        <span className="font-bold text-indigo-300 block mt-0.5">{formatVNDValue(camp.cpql)}</span>
                        <span className="text-slate-400 text-3xs block">
                          Cohort: {formatPercent(camp.leadToQlRate)}
                        </span>
                      </div>
                    </div>
                    {camp.gradeAllocationProgress && (
                      <div className="text-3xs text-slate-300 bg-slate-950/30 border border-slate-800/60 rounded-lg px-3 py-2 space-y-1">
                        <div className="font-bold text-slate-200">Tiến độ theo phân bổ khối</div>
                        <table className="w-full">
                          <thead className="text-slate-500">
                            <tr>
                              <th className="text-left font-semibold py-0.5">Nhóm</th>
                              <th className="text-right font-semibold py-0.5">Leads (CRM) / Mục tiêu</th>
                              <th className="text-right font-semibold py-0.5">QL / Mục tiêu</th>
                            </tr>
                          </thead>
                          <tbody>
                            {camp.gradeAllocationProgress.rows.map(row => (
                              <tr key={`${row.kind}-${row.label}`} className="border-t border-slate-800/40">
                                <td className="py-0.5">
                                  <span className={row.kind === 'remaining' ? 'text-slate-400' : 'text-slate-200 font-semibold'}>
                                    {row.label}
                                  </span>
                                  {row.kind === 'remaining' && row.grades.length > 0 && (
                                    <span className="text-slate-500 block">
                                      {row.grades.map(g => g.replace(/^G(\d+)$/i, 'K$1')).join(', ')} · kể cả lead chưa gắn khối
                                    </span>
                                  )}
                                </td>
                                <td className="text-right py-0.5 text-slate-100">
                                  {formatNumber(row.leads)} / {formatNumber(row.targetLeads)}
                                </td>
                                <td className="text-right py-0.5 text-slate-100">
                                  {formatNumber(row.qualifiedLeads)} / {formatNumber(row.targetQualifiedLeads)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {camp.gradeAllocationProgress.overAllocated && (
                          <div className="text-amber-300">
                            Tổng phân bổ theo khối đang vượt KPI chung cơ sở; KPI chính thức vẫn là KPI chung cơ sở.
                          </div>
                        )}
                      </div>
                    )}
                    {camp.qlBreakdown && camp.qlBreakdown.total !== null && (
                      <div className="text-3xs text-slate-300 bg-slate-950/30 border border-slate-800/60 rounded-lg px-3 py-2 space-y-0.5">
                        <div className="font-bold text-slate-200">
                          Tổng QL đạt chuẩn trong kỳ ({camp.qlBreakdown.total}):
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                          <span>• {camp.qlBreakdown.sameMonthLabel}: <strong className="text-slate-100">{camp.qlBreakdown.sameMonth}</strong></span>
                          <span>• {camp.qlBreakdown.priorMonthsLabel}: <strong className="text-slate-100">{camp.qlBreakdown.priorMonths}</strong></span>
                          {(camp.qlBreakdown.unknownCreationMonth ?? 0) > 0 && (
                            <span>• {camp.qlBreakdown.unknownCreationMonthLabel}: <strong className="text-amber-300">{camp.qlBreakdown.unknownCreationMonth}</strong></span>
                          )}
                        </div>
                      </div>
                    )}
                    {camp.leadToQlBasis && (
                      <p className="text-3xs text-slate-400 bg-slate-950/30 border border-slate-800/60 rounded-lg px-3 py-1.5">
                        {camp.leadToQlBasis}
                      </p>
                    )}
                  </div>

                  <div className="bg-indigo-950/20 border border-indigo-500/20 rounded-xl p-3.5 space-y-1">
                    <span className="text-3xs font-extrabold text-indigo-400 uppercase tracking-wider block">
                      Hành động tiếp theo (Evidence-based)
                    </span>
                    <p className="text-xs text-slate-200 leading-relaxed">{camp.nextAction}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Data Quality Audit Banner */}
      <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl overflow-hidden shadow-xl">
        <button
          onClick={() => setDataQualityCollapsed(!dataQualityCollapsed)}
          className="w-full flex items-center justify-between px-6 py-4 hover:bg-slate-800/10 transition-all text-left"
        >
          <div className="flex items-center space-x-3">
            {dataQuality.warnings.length > 0 ? (
              <div className="flex items-center space-x-2 text-amber-400">
                <AlertTriangle className="w-5 h-5 animate-pulse" />
                <span className="font-extrabold text-sm uppercase tracking-wider">Cảnh báo chất lượng dữ liệu ({dataQuality.warnings.length})</span>
              </div>
            ) : (
              <div className="flex items-center space-x-2 text-emerald-400">
                <CheckCircle className="w-5 h-5" />
                <span className="font-extrabold text-sm uppercase tracking-wider">Chất lượng dữ liệu OK</span>
              </div>
            )}
          </div>
          {dataQualityCollapsed ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
        </button>

        {!dataQualityCollapsed && (
          <div className="p-6 border-t border-slate-800/80 bg-slate-950/20 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="bg-slate-900/80 border border-slate-850 p-4 rounded-xl">
                <span className="text-slate-400 block mb-1">CRM Leads không khớp adId:</span>
                <span className="text-lg font-bold text-slate-200">{dataQuality.unmatchedCrmLeads}</span>
              </div>
              <div className="bg-slate-900/80 border border-slate-850 p-4 rounded-xl">
                <span className="text-slate-400 block mb-1">Daily Insights không khớp adId:</span>
                <span className="text-lg font-bold text-slate-200">{dataQuality.unmatchedInsights}</span>
              </div>
              <div className="bg-slate-900/80 border border-slate-850 p-4 rounded-xl">
                <span className="text-slate-400 block mb-1">QL không có mapping:</span>
                <span className="text-lg font-bold text-slate-200">{dataQuality.unattributedQualifiedLeads}</span>
              </div>
            </div>

            {dataQuality.warnings.length > 0 && (
              <div className="bg-amber-950/20 border border-amber-500/30 text-amber-200 p-4 rounded-xl space-y-2">
                <span className="text-xs font-extrabold uppercase tracking-wide flex items-center">
                  <AlertTriangle className="w-4 h-4 mr-1 text-amber-400" /> Chi tiết cảnh báo:
                </span>
                <ul className="list-disc pl-5 text-xs space-y-1 opacity-90">
                  {dataQuality.warnings.map((warn: string, idx: number) => (
                    <li key={idx}>{warn}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Diagnostics Alerts */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-extrabold text-lg text-slate-200 uppercase tracking-wider">Chẩn đoán Engine (QL Diagnostics)</h3>
            <p className="text-xs text-slate-400 mt-0.5">Các phân tích tự động từ động cơ chẩn đoán</p>
          </div>
          <span className="text-2xs font-extrabold uppercase bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-slate-400">
            Trực thuộc Sprint 1A
          </span>
        </div>

        {diagnostics.length === 0 ? (
          <div className="bg-slate-900/40 border border-slate-850 p-8 rounded-2xl text-center space-y-3">
            <Activity className="w-10 h-10 text-indigo-400/60 mx-auto" />
            <h4 className="font-bold text-sm text-slate-200">Không có cảnh báo chẩn đoán quan trọng nào được phát hiện trong khoảng thời gian này.</h4>
            <div className="flex items-center justify-center space-x-6 text-3xs text-slate-400 uppercase font-semibold">
              <span>Đã chạy: {diagnosticsMeta.rulesEvaluated} quy tắc</span>
              <span>Kích hoạt: {diagnosticsMeta.alertsTriggered} cảnh báo</span>
              <span>Bỏ qua: {diagnosticsMeta.skippedRules.length} quy tắc</span>
            </div>

            {/* Expand skipped reasons */}
            <div className="pt-2">
              <button
                onClick={() => setExpandedSkipped(!expandedSkipped)}
                className="text-indigo-400 hover:text-indigo-300 font-extrabold text-xs transition-colors flex items-center mx-auto space-x-1"
              >
                <span>{expandedSkipped ? 'Ẩn chi tiết quy tắc đã bỏ qua' : 'Hiển thị chi tiết quy tắc đã bỏ qua'}</span>
                {expandedSkipped ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {expandedSkipped && (
              <div className="bg-slate-950/40 border border-slate-850 p-4 rounded-xl text-left max-w-xl mx-auto space-y-2.5">
                <span className="text-3xs font-extrabold text-indigo-300 uppercase tracking-wider block">Nhật ký quy tắc đã quét:</span>
                <div className="space-y-1.5 text-xs">
                  {diagnosticsMeta.skippedRules.map((skip: SkippedRule, idx: number) => (
                    <div key={idx} className="flex items-start space-x-2 bg-slate-900/50 p-2.5 rounded border border-slate-850/30">
                      <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-slate-300 text-xs block">{skip.type}</span>
                        <span className="text-slate-400 text-3xs block mt-0.5">{skip.reason}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {diagnostics.map((alert: DiagnosisAlert, idx: number) => {
              const isHigh = alert.severity === 'high';
              const confColors =
                alert.confidence === 'high' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' :
                alert.confidence === 'medium' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
                'bg-slate-800/40 text-slate-300 border-slate-700/50';

              return (
                <div
                  key={idx}
                  className={`bg-slate-900/60 border rounded-2xl p-6 shadow-xl space-y-4 flex flex-col justify-between ${isHigh ? 'border-rose-500/30' : 'border-amber-500/30'}`}
                >
                  <div className="space-y-3">
                    <div className="flex justify-between items-start gap-4">
                      <h4 className="font-extrabold text-sm text-slate-200">{alert.title}</h4>
                      <span className={`text-3xs font-bold uppercase border px-2 py-0.5 rounded-full shrink-0 ${confColors}`}>
                        Tin cậy: {alert.confidence}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed">{alert.message}</p>

                    <div className="text-2xs bg-slate-950/20 border border-slate-850 p-3 rounded-xl">
                      <span className="font-bold text-slate-300 block mb-1">Nguyên nhân cốt lõi (Root Cause):</span>
                      <span className="text-slate-400">{alert.rootCause}</span>
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-2">
                    <span className="text-3xs font-extrabold text-indigo-400 uppercase tracking-wider block">Hành động đề xuất:</span>
                    <ul className="list-disc pl-5 text-xs space-y-1.5 text-slate-300">
                      {alert.recommendedActions.map((act: string, aIdx: number) => (
                        <li key={aIdx}>{act}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Spend, Leads, and QL daily trend chart */}
      <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h3 className="font-extrabold text-lg text-slate-200 uppercase tracking-wider">Biểu đồ xu hướng</h3>
            <p className="text-xs text-slate-400 mt-0.5">Biến động Spend và QLs theo ngày</p>
          </div>
          <div className="flex space-x-4 text-xs font-semibold">
            <span className="flex items-center text-indigo-400"><span className="w-2.5 h-2.5 bg-indigo-500 rounded-full mr-2" />Spend</span>
            <span className="flex items-center text-teal-400"><span className="w-2.5 h-2.5 bg-teal-500 rounded-full mr-2" />QLs</span>
          </div>
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={dailyTrends} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="spendGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="qlGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#14b8a6" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="date" tickFormatter={d => d.substring(8,10) + '/' + d.substring(5,7)} stroke="#64748b" tick={{ fontSize: 9 }} />
              <YAxis yAxisId="left" stroke="#6366f1" tickFormatter={v => formatNumber(v)} tick={{ fontSize: 9 }} />
              <YAxis yAxisId="right" orientation="right" stroke="#14b8a6" tick={{ fontSize: 9 }} />
              <Tooltip
                contentStyle={{ backgroundColor: '#0b1325', borderColor: '#334155', borderRadius: '12px' }}
                labelFormatter={d => d}
                formatter={(value: unknown, name: unknown) => [
                  name === 'spend'
                    ? formatVNDValue(Number(value))
                    : value === null || value === undefined
                      ? 'N/A'
                      : String(value),
                  name === 'spend' ? 'Spend' : 'QLs xác nhận'
                ]}
              />
              <Area yAxisId="left" type="monotone" dataKey="spend" name="spend" stroke="#6366f1" strokeWidth={2} fillOpacity={1} fill="url(#spendGrad)" />
              <Area yAxisId="right" type="monotone" dataKey="qualifiedLeads" name="qualifiedLeads" stroke="#14b8a6" strokeWidth={2} fillOpacity={1} fill="url(#qlGrad)" connectNulls={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {dailyTrends.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-800/70 space-y-2">
            {summary.summaryReconciliationNote && (
              <p className="text-2xs text-slate-400">{summary.summaryReconciliationNote}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {dailyTrends.map((d) => {
                const pillStyle =
                  d.dayStatus === 'verified_with_ql'
                    ? 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                    : d.dayStatus === 'verified_zero'
                      ? 'bg-slate-800/70 text-slate-300 border-slate-700'
                      : d.dayStatus === 'missing_day'
                        ? 'bg-slate-950/60 text-slate-500 border-slate-800 border-dashed'
                        : 'bg-amber-500/10 text-amber-300 border-amber-500/30';
                return (
                  <span key={d.date} className={`text-3xs px-2.5 py-1 rounded-lg border ${pillStyle}`}>
                    {d.date.slice(5)}: {d.qualifiedLeads !== null ? `${d.qualifiedLeads} QL` : 'N/A'} ({d.dayStatusLabel || d.dayStatus})
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 5. Breakdown Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Segment Breakdown */}
        <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <h3 className="font-extrabold text-md text-slate-200 uppercase tracking-wider">Phân tích Segment (Breakdown)</h3>
              <p className="text-xs text-slate-400 mt-0.5">Hiệu suất chi tiết của từng Campus, Grade, và Source</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-400 font-semibold">
                    <th className="py-2.5">Segment</th>
                    <th className="py-2.5 text-right">Spend</th>
                    <th className="py-2.5 text-right">Leads (CRM)</th>
                    <th className="py-2.5 text-right">QLs</th>
                    <th className="py-2.5 text-right">Rate</th>
                    <th className="py-2.5 text-right">CPQL</th>
                    <th className="py-2.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-850">
                  {segmentBreakdown.map((seg: SegmentBreakdownItem, index: number) => {
                    let statusColor = 'bg-emerald-500';
                    let statusText = 'On Track';
                    if (seg.status === 'unknown_crm') {
                      statusColor = 'bg-slate-400';
                      statusText = 'CRM N/A';
                    } else if (seg.status === 'partial_crm') {
                      statusColor = 'bg-amber-400';
                      statusText = 'CRM Partial';
                    } else if (seg.status === 'critical') {
                      statusColor = 'bg-rose-500';
                      statusText = 'Critical';
                    } else if (seg.status === 'at_risk') {
                      statusColor = 'bg-amber-500';
                      statusText = 'At Risk';
                    }

                    return (
                      <tr key={index} className="hover:bg-slate-850/20 transition-all text-slate-300">
                        <td className="py-3 font-medium">
                          <span className="block text-slate-200">{seg.campus} - {seg.grade}</span>
                          <span className="text-3xs text-slate-400 block">{seg.source}</span>
                        </td>
                        <td className="py-3 text-right">{formatVNDValue(seg.spend)}</td>
                        <td className="py-3 text-right">{formatNumber(seg.leads)}</td>
                        <td className="py-3 text-right font-extrabold text-slate-100">{formatNumber(seg.qualifiedLeads)}</td>
                        <td className="py-3 text-right">{formatPercent(seg.leadToQlRate)}</td>
                        <td className="py-3 text-right text-indigo-300">{formatVNDValue(seg.cpql)}</td>
                        <td className="py-3 text-center">
                          <span className="inline-flex items-center space-x-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
                            <span className="text-3xs uppercase font-extrabold">{statusText}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Content Attribution */}
        <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl flex flex-col justify-between">
          <div className="space-y-4">
            <div>
              <h3 className="font-extrabold text-md text-slate-200 uppercase tracking-wider">Phân tích Content Attribution</h3>
              <p className="text-xs text-slate-400 mt-0.5">Phân tích hiệu quả chuyển đổi dựa trên ContentMapping</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-400 font-semibold">
                    <th className="py-2.5">Angle / Hook</th>
                    <th className="py-2.5 text-right">Spend</th>
                    <th className="py-2.5 text-right">Leads (CRM)</th>
                    <th className="py-2.5 text-right">QLs</th>
                    <th className="py-2.5 text-right">Rate</th>
                    <th className="py-2.5 text-right">CPL</th>
                    <th className="py-2.5 text-right">CPQL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-850">
                  {contentAttribution.map((c: ContentAttributionItem, index: number) => (
                    <tr key={index} className="hover:bg-slate-850/20 transition-all text-slate-300">
                      <td className="py-3 font-medium">
                        <span className="block text-slate-200 truncate max-w-[120px]" title={c.angle}>{c.angle}</span>
                        <span className="text-3xs text-slate-400 block">{c.hookType} | {c.format}</span>
                      </td>
                      <td className="py-3 text-right">{formatVNDValue(c.spend)}</td>
                      <td className="py-3 text-right">{formatNumber(c.leads)}</td>
                      <td className="py-3 text-right font-extrabold text-slate-100">{formatNumber(c.qualifiedLeads)}</td>
                      <td className="py-3 text-right">{formatPercent(c.leadToQlRate)}</td>
                      <td className="py-3 text-right text-slate-400">{formatVNDValue(c.cpl)}</td>
                      <td className="py-3 text-right text-indigo-300 font-semibold">{formatVNDValue(c.cpql)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

      </div>

    </div>
  );
}

// Simple Calendar helper icon component
function CalendarIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  );
}
