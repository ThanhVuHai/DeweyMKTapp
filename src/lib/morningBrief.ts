import {
  formatGradeLabel,
  mergeAndSortGrades,
  resolveScopedKpiTargets,
  summarizeCampusKpiAllocation,
} from './kpiScope';

export const BRIEF_CAMPUSES = ['CG', 'THT', 'HP', 'OP'] as const;
export type BriefCampusCode = (typeof BRIEF_CAMPUSES)[number];

export const CAMPUS_DISPLAY_NAMES: Record<BriefCampusCode, string> = {
  CG: 'Cầu Giấy',
  THT: 'Tây Hồ Tây',
  HP: 'Hải Phòng',
  OP: 'Ocean Park',
};

export const QUALIFIED_LEAD_STATUSES = ['qualified_lead', 'wl', 'enrolled'] as const;

export type CrmCoverage = 'confirmed' | 'partial' | 'unknown';
export type SummaryCrmCoverage = 'confirmed' | 'partial' | 'unknown';

export type CampusBriefStatus =
  | 'meeting_kpi'
  | 'behind_pacing'
  | 'partial_crm'
  | 'unknown_crm'
  | 'zero_ql'
  | 'no_target';

export interface BriefInsightInput {
  date: Date;
  adAccountId: string;
  campaignId: string;
  campaignName: string;
  adId: string;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  leads: number;
  /**
   * Conversion channel resolved from AdSet destination_type (DEW-302), or null when
   * unknown. When omitted (legacy callers) the campaign-name heuristic is used.
   */
  channel?: string | null;
}

export interface BriefCrmLeadInput {
  id: string;
  leadDate: Date;
  updatedAt?: Date | null;
  phoneHash?: string | null;
  adId?: string | null;
  campaignId?: string | null;
  campus: string;
  grade: string;
  source: string;
  leadStatus: string;
  rawJson?: string | null;
}

export interface BriefAdMappingInput {
  adId: string;
  adAccountId?: string;
  campaignId?: string;
  campus?: string | null;
  grade?: string | null;
  angle?: string | null;
  hookType?: string | null;
  format?: string | null;
  creator?: string | null;
}

export interface BriefKpiTargetInput {
  campus: string;
  grade: string;
  source: string;
  targetLeads?: number;
  targetQualifiedLeads: number;
}

export interface BriefCrmCoverageEvidence {
  campus: string;
  adAccountId?: string;
  source?: string;
  dateFrom: Date;
  dateTo: Date;
  status: CrmCoverage;
  note?: string;
}

export interface QlCreationBreakdown {
  total: number | null;
  sameMonth: number | null;
  priorMonths: number | null;
  unknownCreationMonth: number | null;
  sameMonthLabel: string;
  priorMonthsLabel: string;
  unknownCreationMonthLabel: string;
}

export interface GradeAllocationProgressRow {
  /** 'allocated' = one grade with its own allocation; 'remaining' = every other grade (incl. no grade). */
  kind: 'allocated' | 'remaining';
  label: string;
  grades: string[];
  /** Null for the remaining row when the campus has no official target. */
  targetLeads: number | null;
  targetQualifiedLeads: number | null;
  /** Null when CRM coverage is not confirmed (never substituted with 0). */
  leads: number | null;
  qualifiedLeads: number | null;
}

export interface GradeAllocationProgress {
  rows: GradeAllocationProgressRow[];
  overAllocated: boolean;
}

export interface CampusBriefItem {
  campus: BriefCampusCode;
  campusName: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  metaLeads: number;
  metaCpl: number | null;
  leads: number | null;
  crmLeadCount: number;
  crmCoverage: CrmCoverage;
  qualifiedLeads: number | null;
  cohortQualifiedLeads: number | null;
  qlBreakdown: QlCreationBreakdown;
  kpiTargetLeads: number;
  hasLeadTarget: boolean;
  leadsGap: number | null;
  leadsAchievementRate: number | null;
  missingLeadTargetLabel?: string;
  kpiTargetQL: number;
  hasQlTarget: boolean;
  qlGap: number | null;
  achievementRate: number | null;
  missingQlTargetLabel?: string;
  /** Progress per grade allocation + remaining grades; null when filtered by grade/source or no allocations. */
  gradeAllocationProgress: GradeAllocationProgress | null;
  leadToQlRate: number | null;
  leadToQlBasis: string;
  cpl: number | null;
  cpql: number | null;
  status: CampusBriefStatus;
  statusLabel: string;
  nextAction: string;
  evidenceSummary: string;
}

export interface SegmentItem {
  campus: string;
  grade: string;
  source: string;
  spend: number;
  metaLeads: number;
  leads: number | null;
  crmLeadCount: number;
  crmCoverage: CrmCoverage;
  qualifiedLeads: number | null;
  cohortQualifiedLeads: number | null;
  leadToQlRate: number | null;
  leadToQlBasis: string;
  cpl: number | null;
  cpql: number | null;
  kpiTargetQL: number;
  qlGap: number | null;
  status: string;
}

export interface ContentGroupItem {
  angle: string;
  hookType: string;
  format: string;
  creator: string;
  spend: number;
  metaLeads: number;
  leads: number | null;
  qualifiedLeads: number | null;
  leadToQlRate: number | null;
  cpl: number | null;
  cpql: number | null;
}

export interface DailyTrendItem {
  date: string;
  spend: number;
  metaLeads: number;
  leads: number | null;
  qualifiedLeads: number | null;
  dayStatus: 'verified_with_ql' | 'verified_zero' | 'missing_day' | 'unverified_crm';
  dayStatusLabel: string;
  leadToQlRate: number | null;
  cpl: number | null;
  cpql: number | null;
}

export interface DiagnosisAlert {
  type: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  message: string;
  rootCause: string;
  recommendedActions: string[];
  confidence: 'high' | 'medium' | 'low';
  evidence: Record<string, unknown>;
}

export interface SkippedRule {
  type: string;
  reason: string;
}

export interface MorningBriefDiagnosisResult {
  summary: {
    dateFrom: string;
    dateTo: string;
    spend: number;
    impressions: number;
    reach: number | null;
    reachNote: string;
    clicks: number;
    ctr: number;
    cpc: number;
    cpm: number;
    metaLeads: number;
    metaCpl: number | null;
    leads: number | null;
    confirmedCrmLeads: number;
    qualifiedLeads: number | null;
    cohortQualifiedLeads: number | null;
    confirmedQualifiedLeads: number;
    confirmedCohortQualifiedLeads: number;
    qlBreakdown: QlCreationBreakdown;
    confirmedQlBreakdown: QlCreationBreakdown;
    verifiedContributingCampuses: string[];
    verifiedCampusBreakdown: { campus: string; leads: number; qualifiedLeads: number }[];
    summaryReconciliationNote: string;
    crmCoverage: SummaryCrmCoverage;
    leadToQlRate: number | null;
    leadToQlBasis: string;
    cpl: number | null;
    cpql: number | null;
    gradeFilter?: string;
    kpiTargetLeads: number;
    hasLeadTarget: boolean;
    leadsGap: number | null;
    leadsAchievementRate: number | null;
    kpiTargetQL: number;
    hasQlTarget: boolean;
    qlGap: number | null;
    qlAchievementRate: number | null;
    monthElapsedPct: number;
    expectedPacingPct: number;
    pacingNote: string;
    qlForecast: number | null;
    forecastNote: string;
  };
  campusBrief: CampusBriefItem[];
  segmentBreakdown: SegmentItem[];
  contentAttribution: ContentGroupItem[];
  dailyTrends: DailyTrendItem[];
  diagnostics: DiagnosisAlert[];
  diagnosticsMeta: {
    rulesEvaluated: number;
    alertsTriggered: number;
    skippedRules: SkippedRule[];
  };
  dataQuality: {
    unmatchedCrmLeads: number;
    unmatchedInsights: number;
    unattributedQualifiedLeads: number;
    missingQualificationDateCount: number;
    unknownCrmCampuses: string[];
    partialCrmCampuses: string[];
    reachReliabilityNote: string;
    warnings: string[];
  };
}

export function safeDivide(numerator: number, denominator: number): number {
  if (!denominator || denominator === 0) return 0;
  return numerator / denominator;
}

export function safeRate(numerator: number, denominator: number): number {
  return safeDivide(numerator, denominator) * 100;
}

export function safeCost(spend: number, conversions: number): number | null {
  if (spend <= 0 || conversions <= 0) return null;
  return spend / conversions;
}

export function isQualifiedStatus(status: string): boolean {
  return (QUALIFIED_LEAD_STATUSES as readonly string[]).includes(status);
}

/**
 * Extracts the explicit qualification event timestamp for a CRM lead.
 * Reads rawJson.qualifiedAt / qualifiedDate / ngayQlead / ngay_qlead.
 * Never falls back to generic updatedAt or leadDate.
 */
export function getQualificationDate(lead: BriefCrmLeadInput): Date | null {
  if (!isQualifiedStatus(lead.leadStatus)) return null;

  if (lead.rawJson) {
    try {
      const parsed = JSON.parse(lead.rawJson) as {
        qualifiedAt?: string;
        qualifiedDate?: string;
        ngayQlead?: string;
        ngay_qlead?: string;
      };
      const rawDate =
        parsed.qualifiedAt ||
        parsed.qualifiedDate ||
        parsed.ngayQlead ||
        parsed.ngay_qlead;
      if (rawDate) {
        const dt = new Date(rawDate);
        if (!isNaN(dt.getTime())) return dt;
      }
    } catch {
      // Ignore malformed rawJson
    }
  }

  return null;
}

/**
 * Resolves CRM coverage strictly from explicit import/coverage evidence
 * scoped to campus, reporting period [start, end], accountId, and sourceFilter.
 * Defaults to 'unknown' when no matching evidence exists (never infers from row counts).
 */
export function resolveCrmCoverage(params: {
  evidenceList: BriefCrmCoverageEvidence[];
  campus: string;
  start: Date;
  end: Date;
  accountId?: string;
  /**
   * Several selected accounts (internal AdAccount IDs). Coverage is 'confirmed' only when it is
   * confirmed for every account; any 'unknown' account makes the result 'unknown', else 'partial'.
   * Evidence for one account is never treated as coverage for another.
   */
  accountIds?: string[];
  sourceFilter?: string;
}): CrmCoverage {
  const { evidenceList, campus, start, end, accountId, accountIds, sourceFilter } = params;
  if (accountIds && accountIds.length > 1) {
    const perAccount = accountIds.map(id =>
      resolveCrmCoverage({ evidenceList, campus, start, end, accountId: id, sourceFilter })
    );
    if (perAccount.some(c => c === 'unknown')) return 'unknown';
    if (perAccount.every(c => c === 'confirmed')) return 'confirmed';
    return 'partial';
  }
  const singleAccountId = accountIds && accountIds.length === 1 ? accountIds[0] : accountId;
  const matching = evidenceList.filter((ev) => {
    if (ev.campus !== campus) return false;
    if (singleAccountId && ev.adAccountId && ev.adAccountId !== singleAccountId) return false;
    if (sourceFilter && ev.source && ev.source !== sourceFilter) return false;
    return ev.dateFrom.getTime() <= start.getTime() && ev.dateTo.getTime() >= end.getTime();
  });

  if (matching.length === 0) return 'unknown';
  if (matching.some((m) => m.status === 'unknown')) return 'unknown';
  if (matching.some((m) => m.status === 'partial')) return 'partial';
  if (matching.some((m) => m.status === 'confirmed')) return 'confirmed';
  return 'unknown';
}

/** Label for insights whose channel could not be determined (never guessed). */
export const UNKNOWN_SOURCE = 'Chưa xác định';

/** Channel of an insight row: resolved channel when provided, legacy heuristic otherwise. */
export function resolveInsightSource(i: { campaignName: string; channel?: string | null }): string {
  if (i.channel !== undefined) return i.channel ?? UNKNOWN_SOURCE;
  return inferSourceFromCampaignName(i.campaignName);
}

/** @deprecated Legacy keyword heuristic; only used when no resolved channel is supplied. */
export function inferSourceFromCampaignName(campaignName: string): string {
  const upper = (campaignName || '').toUpperCase();
  if (upper.includes('VIDEO') || upper.includes('LEADS') || upper.includes('LEADADS')) return 'LeadAds';
  if (upper.includes('MSG') || upper.includes('MESSENGER') || upper.includes('MESS')) return 'Messenger';
  return 'Conversion';
}

function formatVndCompact(amount: number | null): string {
  if (amount === null) return 'N/A';
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

function inDateRange(date: Date, start: Date, end: Date): boolean {
  const ts = date.getTime();
  return ts >= start.getTime() && ts <= end.getTime();
}

function dedupeById(leads: BriefCrmLeadInput[]): BriefCrmLeadInput[] {
  const seen = new Set<string>();
  const out: BriefCrmLeadInput[] = [];
  for (const l of leads) {
    if (!seen.has(l.id)) {
      seen.add(l.id);
      out.push(l);
    }
  }
  return out;
}

/**
 * Deduplicates CRM creation-cohort leads by (normalized phoneHash, VN creation date).
 * Prefers qualified records when multiple records share the same phone & creation date.
 */
export function dedupeCrmCreationLeads(leads: BriefCrmLeadInput[]): BriefCrmLeadInput[] {
  const byKey = new Map<string, BriefCrmLeadInput>();
  for (const l of leads) {
    const cDate = getVnCalendarParts(l.leadDate).dateStr;
    const key = l.phoneHash && l.phoneHash !== 'sha256_empty'
      ? `${l.phoneHash}__${cDate}`
      : l.id;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, l);
    } else if (!isQualifiedStatus(existing.leadStatus) && isQualifiedStatus(l.leadStatus)) {
      byKey.set(key, l);
    }
  }
  return Array.from(byKey.values());
}

function formatCohortLeadToQlBasis(params: {
  cohortQl: number | null;
  crmLeads: number | null;
  dateFromStr: string;
  dateToStr: string;
  coverage: CrmCoverage | SummaryCrmCoverage;
}): string {
  const { cohortQl, crmLeads, dateFromStr, dateToStr, coverage } = params;
  if (coverage !== 'confirmed' || cohortQl === null || crmLeads === null) {
    return `N/A (CRM ${coverage === 'unknown' ? 'chưa xác nhận' : 'chưa đầy đủ'})`;
  }
  if (crmLeads <= 0) {
    return `N/A (0 CRM Leads tạo trong ${dateFromStr}..${dateToStr})`;
  }
  const pct = ((cohortQl / crmLeads) * 100).toFixed(1);
  return `Cohort CRM: ${cohortQl} QL (đạt chuẩn đến ${dateToStr}) / ${crmLeads} CRM Leads (tạo ${dateFromStr}..${dateToStr}) = ${pct}%`;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getVnCalendarParts(date: Date): {
  year: number;
  month: number;
  day: number;
  dateStr: string;
} {
  const shifted = new Date(date.getTime() + VN_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, dateStr };
}

export function buildQlCreationBreakdown(params: {
  qualifiedLeadsList: BriefCrmLeadInput[];
  start: Date;
  end: Date;
  confirmed: boolean;
}): QlCreationBreakdown {
  const { qualifiedLeadsList, start, end, confirmed } = params;
  const startParts = getVnCalendarParts(start);
  const endParts = getVnCalendarParts(end);
  const isSingleMonth = startParts.year === endParts.year && startParts.month === endParts.month;

  const sameMonthLabel = isSingleMonth
    ? `Từ Lead tạo trong tháng ${startParts.month}`
    : 'Từ Lead tạo cùng tháng đạt chuẩn';
  const priorMonthsLabel = isSingleMonth
    ? `Từ Lead tạo trước 01/${String(startParts.month).padStart(2, '0')}`
    : 'Từ Lead tạo từ các tháng trước';
  const unknownCreationMonthLabel = 'Chưa xác định tháng tạo Lead';

  if (!confirmed) {
    return {
      total: null,
      sameMonth: null,
      priorMonths: null,
      unknownCreationMonth: null,
      sameMonthLabel,
      priorMonthsLabel,
      unknownCreationMonthLabel,
    };
  }

  let sameMonth = 0;
  let priorMonths = 0;
  let unknownCreationMonth = 0;

  for (const lead of qualifiedLeadsList) {
    const qualDate = getQualificationDate(lead);
    if (!qualDate) continue;

    if (!lead.leadDate || isNaN(lead.leadDate.getTime()) || lead.leadDate.getTime() > qualDate.getTime()) {
      unknownCreationMonth++;
      continue;
    }

    const qParts = getVnCalendarParts(qualDate);
    const cParts = getVnCalendarParts(lead.leadDate);
    if (cParts.year === qParts.year && cParts.month === qParts.month) {
      sameMonth++;
    } else {
      priorMonths++;
    }
  }

  return {
    total: sameMonth + priorMonths + unknownCreationMonth,
    sameMonth,
    priorMonths,
    unknownCreationMonth,
    sameMonthLabel,
    priorMonthsLabel,
    unknownCreationMonthLabel,
  };
}

function enumerateDateStrings(start: Date, end: Date): string[] {
  const dates: string[] = [];
  const startParts = getVnCalendarParts(start);
  const endParts = getVnCalendarParts(end);
  const cursor = new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day));
  const last = new Date(Date.UTC(endParts.year, endParts.month - 1, endParts.day));
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor.toISOString().split('T')[0]);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export interface ComputeMorningBriefParams {
  dateFromStr: string;
  dateToStr: string;
  start: Date;
  end: Date;
  histStart: Date;
  histEnd: Date;
  insights: BriefInsightInput[];
  crmLeads: BriefCrmLeadInput[];
  adMap: Map<string, BriefAdMappingInput>;
  kpiTargets: BriefKpiTargetInput[];
  crmCoverageEvidence?: BriefCrmCoverageEvidence[];
  accountId?: string;
  /** Internal AdAccount IDs when several accounts are selected (multi-select filter). */
  accountIds?: string[];
  campusFilter?: string;
  gradeFilter?: string;
  sourceFilter?: string;
}

/**
 * Pure domain computation for Morning Decision Brief & QL Diagnosis.
 * CRM is the single source of truth for both Leads (creation cohort) and QLs (explicit Ngày Qlead).
 */
export function computeMorningBriefDiagnosis(params: ComputeMorningBriefParams): MorningBriefDiagnosisResult {
  const {
    dateFromStr,
    dateToStr,
    start,
    end,
    histStart,
    histEnd,
    insights,
    crmLeads: rawCrmLeads,
    adMap,
    kpiTargets,
    crmCoverageEvidence = [],
    accountId,
    accountIds,
    campusFilter,
    gradeFilter,
    sourceFilter,
  } = params;

  const crmLeads = dedupeById(rawCrmLeads);

  const matchInsightFilters = (adId: string, campaignName: string, channel?: string | null) => {
    const mapping = adMap.get(adId);
    if (campusFilter && (!mapping || mapping.campus !== campusFilter)) return false;
    if (gradeFilter && (!mapping || mapping.grade !== gradeFilter)) return false;
    if (sourceFilter && resolveInsightSource({ campaignName, channel }) !== sourceFilter) return false;
    return true;
  };

  const matchLeadFilters = (lead: BriefCrmLeadInput) => {
    if (campusFilter && lead.campus !== campusFilter) return false;
    if (gradeFilter && lead.grade !== gradeFilter) return false;
    if (sourceFilter && lead.source !== sourceFilter) return false;
    return true;
  };

  const currentInsights = insights.filter(
    i => inDateRange(i.date, start, end) && matchInsightFilters(i.adId, i.campaignName, i.channel)
  );
  const historicalInsights = insights.filter(
    i => inDateRange(i.date, histStart, histEnd) && matchInsightFilters(i.adId, i.campaignName, i.channel)
  );

  // CRM Leads created in period (distinct eligible CRM leads deduplicated by normalized phone + creation date)
  const currentCreatedLeads = dedupeCrmCreationLeads(
    crmLeads.filter(l => inDateRange(l.leadDate, start, end) && matchLeadFilters(l))
  );
  const historicalCreatedLeads = dedupeCrmCreationLeads(
    crmLeads.filter(l => inDateRange(l.leadDate, histStart, histEnd) && matchLeadFilters(l))
  );

  // Period QLs: distinct eligible CRM leads whose explicit Ngày Qlead falls in [start, end]
  const currentQualifiedLeadsList = crmLeads.filter(l => {
    if (!matchLeadFilters(l)) return false;
    const qDate = getQualificationDate(l);
    return qDate !== null && inDateRange(qDate, start, end);
  });
  // Cohort QLs: members of the in-period CRM creation cohort qualified as of the displayed cutoff (<= end)
  const currentCohortQualifiedLeadsList = currentCreatedLeads.filter(l => {
    const qDate = getQualificationDate(l);
    return qDate !== null && qDate.getTime() <= end.getTime();
  });

  const historicalQualifiedLeadsList = crmLeads.filter(l => {
    if (!matchLeadFilters(l)) return false;
    const qDate = getQualificationDate(l);
    return qDate !== null && inDateRange(qDate, histStart, histEnd);
  });

  // Qualified leads missing an explicit qualification date (kept visible as data-quality limitation)
  const missingQualificationDateCount = crmLeads.filter(
    l =>
      matchLeadFilters(l) &&
      l.leadDate.getTime() <= end.getTime() &&
      isQualifiedStatus(l.leadStatus) &&
      getQualificationDate(l) === null
  ).length;

  // Aggregate media metrics (never sum daily reach across multi-day windows)
  let spend = 0;
  let impressions = 0;
  let clicks = 0;
  let metaLeads = 0;
  const distinctInsightDates = new Set<string>();

  currentInsights.forEach(i => {
    spend += i.spend;
    impressions += i.impressions;
    clicks += i.clicks;
    metaLeads += i.leads;
    distinctInsightDates.add(getVnCalendarParts(i.date).dateStr);
  });

  const isSingleDayWindow =
    getVnCalendarParts(start).dateStr === getVnCalendarParts(end).dateStr &&
    distinctInsightDates.size <= 1;
  const reach: number | null = isSingleDayWindow && currentInsights.length === 1
    ? currentInsights[0].reach
    : null;
  const reachReliabilityNote =
    'Không cộng dồn Reach theo ngày trên khoảng nhiều ngày; Frequency đa ngày cần dữ liệu khử trùng lặp cấp kỳ từ Meta.';

  const ctr = safeRate(clicks, impressions);
  const cpc = safeDivide(spend, clicks);
  const cpm = safeDivide(spend, impressions) * 1000;
  const metaCpl = safeCost(spend, metaLeads);

  const normalizedKpis = kpiTargets.map(k => ({
    ...k,
    targetLeads: k.targetLeads ?? 0,
  }));
  const summaryKpi = resolveScopedKpiTargets({
    kpiTargets: normalizedKpis,
    campus: campusFilter,
    gradeFilter,
    sourceFilter,
  });
  const kpiTargetLeads = summaryKpi.targetLeads;
  const hasLeadTarget = summaryKpi.hasLeadTarget;
  const kpiTargetQL = summaryKpi.targetQualifiedLeads;
  const hasQlTarget = summaryKpi.hasQlTarget;

  const currentDay = end.getDate();
  const daysInMonth = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  const monthElapsedPct = safeRate(currentDay, daysInMonth);
  const pacingRatio = (currentDay / daysInMonth) * 0.85;
  const expectedPacingPct = pacingRatio * 100;
  const pacingNote = `Ngày ${currentDay}/${daysInMonth} (${monthElapsedPct.toFixed(1)}% tháng · ngưỡng pacing ${(pacingRatio * 100).toFixed(1)}%)`;

  // Build Campus Brief for CG, THT, HP, OP (or filtered campus)
  const campusesToBuild: BriefCampusCode[] = campusFilter
    ? (BRIEF_CAMPUSES as readonly string[]).includes(campusFilter)
      ? [campusFilter as BriefCampusCode]
      : []
    : [...BRIEF_CAMPUSES];

  const campusBrief: CampusBriefItem[] = campusesToBuild.map(campusCode => {
    const campInsights = currentInsights.filter(i => adMap.get(i.adId)?.campus === campusCode);
    const campSpend = campInsights.reduce((s, i) => s + i.spend, 0);
    const campImpressions = campInsights.reduce((s, i) => s + i.impressions, 0);
    const campClicks = campInsights.reduce((s, i) => s + i.clicks, 0);
    const campMetaLeads = campInsights.reduce((s, i) => s + i.leads, 0);
    const campCtr = safeRate(campClicks, campImpressions);
    const campMetaCpl = safeCost(campSpend, campMetaLeads);

    const campCreatedCrm = currentCreatedLeads.filter(l => l.campus === campusCode);
    const campQualifiedCrm = currentQualifiedLeadsList.filter(l => l.campus === campusCode);
    const campCohortQualifiedCrm = currentCohortQualifiedLeadsList.filter(l => l.campus === campusCode);
    const campCrmCount = campCreatedCrm.length;

    const crmCoverage = resolveCrmCoverage({
      evidenceList: crmCoverageEvidence,
      campus: campusCode,
      start,
      end,
      accountId,
      accountIds,
      sourceFilter,
    });

    const campKpi = resolveScopedKpiTargets({
      kpiTargets: normalizedKpis,
      campus: campusCode,
      gradeFilter,
      sourceFilter,
    });
    const campKpiTargetLeads = campKpi.targetLeads;
    const campHasLeadTarget = campKpi.hasLeadTarget;
    const campKpiTargetQL = campKpi.targetQualifiedLeads;
    const campHasQlTarget = campKpi.hasQlTarget;
    const missingLeadTargetLabel = !campHasLeadTarget
      ? gradeFilter
        ? 'Chưa đặt KPI khối'
        : 'Chưa đặt KPI'
      : undefined;
    const missingQlTargetLabel = !campHasQlTarget
      ? gradeFilter
        ? 'Chưa đặt KPI khối'
        : 'Chưa đặt KPI'
      : undefined;

    const campCrmLeads = crmCoverage === 'confirmed' ? campCreatedCrm.length : null;
    const campQl = crmCoverage === 'confirmed' ? campQualifiedCrm.length : null;
    const campCohortQl = crmCoverage === 'confirmed' ? campCohortQualifiedCrm.length : null;
    const campQlBreakdown = buildQlCreationBreakdown({
      qualifiedLeadsList: campQualifiedCrm,
      start,
      end,
      confirmed: crmCoverage === 'confirmed',
    });
    // Grade allocation progress: allocated grades + "remaining grades" sharing the unallocated target.
    // Actuals are partitioned from the same campus lists, so the rows always add up to the campus total.
    let gradeAllocationProgress: GradeAllocationProgress | null = null;
    if (!gradeFilter && !sourceFilter) {
      const allocationSummary = summarizeCampusKpiAllocation({
        kpiTargets: normalizedKpis,
        campus: campusCode,
        allGrades: mergeAndSortGrades([
          ...campCreatedCrm.map(l => l.grade),
          ...campQualifiedCrm.map(l => l.grade),
        ]),
      });
      if (allocationSummary.allocations.length > 0) {
        const confirmed = crmCoverage === 'confirmed';
        const gradeKey = (g?: string | null) => (g ?? '').trim().toUpperCase();
        const allocatedKeys = new Set(allocationSummary.allocations.map(a => gradeKey(a.grade)));
        const countIn = (list: BriefCrmLeadInput[], match: (key: string) => boolean) =>
          confirmed ? list.filter(l => match(gradeKey(l.grade))).length : null;

        const rows: GradeAllocationProgressRow[] = allocationSummary.allocations.map(a => ({
          kind: 'allocated',
          label: formatGradeLabel(a.grade),
          grades: [a.grade],
          targetLeads: a.targetLeads,
          targetQualifiedLeads: a.targetQualifiedLeads,
          leads: countIn(campCreatedCrm, k => k === gradeKey(a.grade)),
          qualifiedLeads: countIn(campQualifiedCrm, k => k === gradeKey(a.grade)),
        }));
        rows.push({
          kind: 'remaining',
          label: 'Các khối còn lại',
          grades: allocationSummary.remainingGrades,
          targetLeads: allocationSummary.unallocatedLeads,
          targetQualifiedLeads: allocationSummary.unallocatedQualifiedLeads,
          leads: countIn(campCreatedCrm, k => !allocatedKeys.has(k)),
          qualifiedLeads: countIn(campQualifiedCrm, k => !allocatedKeys.has(k)),
        });
        gradeAllocationProgress = { rows, overAllocated: allocationSummary.overAllocated };
      }
    }

    const campCpl = campCrmLeads !== null ? safeCost(campSpend, campCrmLeads) : null;
    const campCpql = campQl !== null ? safeCost(campSpend, campQl) : null;
    const campLeadToQlRate =
      campCohortQl !== null && campCrmLeads !== null && campCrmLeads > 0
        ? safeRate(campCohortQl, campCrmLeads)
        : null;
    const campLeadsGap =
      campCrmLeads !== null && campHasLeadTarget ? Math.max(campKpiTargetLeads - campCrmLeads, 0) : null;
    const campLeadsAchievementRate =
      campCrmLeads !== null && campHasLeadTarget ? safeRate(campCrmLeads, campKpiTargetLeads) : null;
    const campQlGap =
      campQl !== null && campHasQlTarget ? Math.max(campKpiTargetQL - campQl, 0) : null;
    const campAchievementRate =
      campQl !== null && campHasQlTarget ? safeRate(campQl, campKpiTargetQL) : null;

    const leadToQlBasis = formatCohortLeadToQlBasis({
      cohortQl: campCohortQl,
      crmLeads: campCrmLeads,
      dateFromStr,
      dateToStr,
      coverage: crmCoverage,
    });

    let status: CampusBriefStatus;
    let statusLabel: string;
    let nextAction: string;

    if (crmCoverage === 'unknown') {
      status = 'unknown_crm';
      statusLabel = 'Chưa có bằng chứng CRM';
      nextAction = `Đối soát và xác nhận import CRM cho ${campusCode}: Meta nền tảng ghi nhận ${campMetaLeads} Leads (Spend ${formatVndCompact(campSpend)}, Meta CPL ${formatVndCompact(campMetaCpl)}), hiện thiếu bằng chứng phủ CRM nên Leads/QL/CPQL/Lead→QL đang đặt N/A.`;
    } else if (crmCoverage === 'partial') {
      status = 'partial_crm';
      statusLabel = 'Import CRM chưa đầy đủ';
      nextAction = `Hoàn tất import CRM cho ${campusCode}: đang khai báo partial (${campCrmCount} CRM rows; Meta nền tảng ${campMetaLeads} Leads); tạm ẩn Leads/QL/CPL/CPQL/Lead→QL cho tới khi hoàn tất.`;
    } else if (campKpiTargetQL > 0 && campQl !== null && campCrmLeads !== null) {
      const ratio = campQl / campKpiTargetQL;
      if (campQl >= campKpiTargetQL || (campQl > 0 && ratio >= pacingRatio * 0.85)) {
        status = 'meeting_kpi';
        statusLabel = 'Đạt tiến độ KPI';
        nextAction = `Giữ nhịp hiện tại tại ${campusCode}: đã đạt ${campQl}/${campKpiTargetQL} QL (${(ratio * 100).toFixed(1)}% KPI, ${campCrmLeads} CRM Leads, CPQL ${formatVndCompact(campCpql)}). Kiểm tra độ ổn định SLA tư vấn trước khi tăng ngân sách.`;
      } else if (campQl === 0) {
        status = 'zero_ql';
        statusLabel = '0 QL (CRM xác nhận)';
        nextAction = `Kiểm tra ngay phễu lọc và SLA gọi lại tại ${campusCode}: CRM xác nhận ${campCrmLeads} Leads nhưng 0 QL (mục tiêu ${campKpiTargetQL} QL, Spend ${formatVndCompact(campSpend)}) trước khi điều chỉnh ngân sách.`;
      } else {
        status = 'behind_pacing';
        statusLabel = 'Chậm tiến độ';
        nextAction = `Kiểm tra log xử lý lead & lý do loại tại ${campusCode}: mới đạt ${campQl}/${campKpiTargetQL} QL (còn thiếu ${campQlGap} QL, ${campCrmLeads} CRM Leads, Lead→QL ${campLeadToQlRate !== null ? campLeadToQlRate.toFixed(1) + '%' : 'N/A'}) trước khi đổi ngân sách.`;
      }
    } else {
      status = 'no_target';
      statusLabel = gradeFilter ? 'Chưa đặt KPI khối' : 'Chưa đặt KPI';
      nextAction = gradeFilter
        ? `Chưa đặt KPI khối ${gradeFilter} cho ${campusCode}: CRM xác nhận ${campCrmLeads ?? 'N/A'} Leads và ${campQl ?? 'N/A'} QL (Spend ${formatVndCompact(campSpend)}).`
        : `Thiết lập KPI QL tháng cho ${campusCode}: CRM xác nhận ${campCrmLeads ?? 'N/A'} Leads và ${campQl ?? 'N/A'} QL (Spend ${formatVndCompact(campSpend)}).`;
    }

    const evidenceSummary =
      crmCoverage === 'unknown'
        ? `Meta (nền tảng): ${campMetaLeads} Leads · Spend ${formatVndCompact(campSpend)} · CRM: Chưa xác nhận`
        : crmCoverage === 'partial'
          ? `${campCrmCount} CRM rows (partial) · Meta (nền tảng): ${campMetaLeads} · CPQL: N/A`
          : campKpiTargetQL > 0
            ? `${campQl ?? 0}/${campKpiTargetQL} QL · ${campCrmLeads ?? 0}${campHasLeadTarget ? `/${campKpiTargetLeads}` : ''} Leads · CPQL ${formatVndCompact(campCpql)}`
            : `${campQl ?? 0} QL (${missingQlTargetLabel || 'Chưa đặt KPI'}) · ${campCrmLeads ?? 0} CRM Leads · CPQL ${formatVndCompact(campCpql)}`;

    return {
      campus: campusCode,
      campusName: CAMPUS_DISPLAY_NAMES[campusCode],
      spend: campSpend,
      impressions: campImpressions,
      clicks: campClicks,
      ctr: campCtr,
      metaLeads: campMetaLeads,
      metaCpl: campMetaCpl,
      leads: campCrmLeads,
      crmLeadCount: campCrmCount,
      crmCoverage,
      qualifiedLeads: campQl,
      cohortQualifiedLeads: campCohortQl,
      qlBreakdown: campQlBreakdown,
      kpiTargetLeads: campKpiTargetLeads,
      hasLeadTarget: campHasLeadTarget,
      leadsGap: campLeadsGap,
      leadsAchievementRate: campLeadsAchievementRate,
      missingLeadTargetLabel,
      kpiTargetQL: campKpiTargetQL,
      hasQlTarget: campHasQlTarget,
      qlGap: campQlGap,
      achievementRate: campAchievementRate,
      missingQlTargetLabel,
      gradeAllocationProgress,
      leadToQlRate: campLeadToQlRate,
      leadToQlBasis,
      cpl: campCpl,
      cpql: campCpql,
      status,
      statusLabel,
      nextAction,
      evidenceSummary,
    };
  });

  const confirmedCampusSet = new Set<string>(
    campusBrief.filter(c => c.crmCoverage === 'confirmed').map(c => c.campus)
  );
  const unknownCrmCampuses = campusBrief
    .filter(c => c.crmCoverage === 'unknown')
    .map(c => c.campus);
  const partialCrmCampuses = campusBrief
    .filter(c => c.crmCoverage === 'partial')
    .map(c => c.campus);

  let summaryCrmCoverage: SummaryCrmCoverage = 'unknown';
  if (campusBrief.length > 0) {
    if (confirmedCampusSet.size === campusBrief.length) {
      summaryCrmCoverage = 'confirmed';
    } else if (confirmedCampusSet.size > 0 || partialCrmCampuses.length > 0) {
      summaryCrmCoverage = 'partial';
    } else {
      summaryCrmCoverage = 'unknown';
    }
  }

  const verifiedContributingCampuses = campusBrief
    .filter(c => c.crmCoverage === 'confirmed')
    .map(c => c.campus);
  const verifiedCampusBreakdown = campusBrief
    .filter(c => c.crmCoverage === 'confirmed' && c.qualifiedLeads !== null && c.leads !== null)
    .map(c => ({ campus: c.campus, leads: c.leads!, qualifiedLeads: c.qualifiedLeads! }));

  const confirmedQualifiedLeadsList = currentQualifiedLeadsList.filter(l =>
    confirmedCampusSet.has(l.campus)
  );
  const confirmedCrmLeads = currentCreatedLeads.filter(l =>
    confirmedCampusSet.has(l.campus)
  ).length;
  const confirmedQualifiedLeads = confirmedQualifiedLeadsList.length;
  const confirmedCohortQualifiedLeads = currentCohortQualifiedLeadsList.filter(l =>
    confirmedCampusSet.has(l.campus)
  ).length;

  const isOverallConfirmed = summaryCrmCoverage === 'confirmed';

  const confirmedQlBreakdown = buildQlCreationBreakdown({
    qualifiedLeadsList: confirmedQualifiedLeadsList,
    start,
    end,
    confirmed: verifiedContributingCampuses.length > 0,
  });
  const qlBreakdown = buildQlCreationBreakdown({
    qualifiedLeadsList: confirmedQualifiedLeadsList,
    start,
    end,
    confirmed: isOverallConfirmed,
  });

  const leads: number | null = isOverallConfirmed ? confirmedCrmLeads : null;
  const qualifiedLeads: number | null = isOverallConfirmed ? confirmedQualifiedLeads : null;
  const cohortQualifiedLeads: number | null = isOverallConfirmed ? confirmedCohortQualifiedLeads : null;
  const leadToQlRate: number | null =
    isOverallConfirmed && leads !== null && leads > 0 && cohortQualifiedLeads !== null
      ? safeRate(cohortQualifiedLeads, leads)
      : null;
  const leadToQlBasis = formatCohortLeadToQlBasis({
    cohortQl: cohortQualifiedLeads,
    crmLeads: leads,
    dateFromStr,
    dateToStr,
    coverage: summaryCrmCoverage,
  });

  const missingCampuses = [...unknownCrmCampuses, ...partialCrmCampuses];
  const breakdownLabel = verifiedCampusBreakdown
    .map(b => `${b.campus}: ${b.qualifiedLeads} QL/${b.leads} Lead`)
    .join(', ');
  const summaryReconciliationNote = isOverallConfirmed
    ? `Đã xác nhận toàn bộ (${breakdownLabel || '0 QL'}).`
    : verifiedCampusBreakdown.length > 0
      ? `Tổng tạm (Partial — thiếu ${missingCampuses.join(', ')}): ${confirmedQualifiedLeads} QL / ${confirmedCrmLeads} CRM Leads (${breakdownLabel}); CPL, CPQL & Lead→QL tổng đang ẩn N/A.`
      : `Chưa có cơ sở nào xác nhận phủ CRM (${missingCampuses.join(', ')}).`;

  const cpl: number | null =
    isOverallConfirmed && leads !== null ? safeCost(spend, leads) : null;
  const cpql: number | null =
    isOverallConfirmed && qualifiedLeads !== null ? safeCost(spend, qualifiedLeads) : null;
  const leadsGap: number | null =
    isOverallConfirmed && leads !== null && hasLeadTarget ? Math.max(kpiTargetLeads - leads, 0) : null;
  const leadsAchievementRate: number | null =
    isOverallConfirmed && leads !== null && hasLeadTarget ? safeRate(leads, kpiTargetLeads) : null;
  const qlGap: number | null =
    isOverallConfirmed && qualifiedLeads !== null && hasQlTarget ? Math.max(kpiTargetQL - qualifiedLeads, 0) : null;
  const qlAchievementRate: number | null =
    isOverallConfirmed && qualifiedLeads !== null && hasQlTarget ? safeRate(qualifiedLeads, kpiTargetQL) : null;

  let qlForecast: number | null = null;
  let forecastNote = '';
  const isSameMonth = start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth();

  if (!isOverallConfirmed || qualifiedLeads === null) {
    qlForecast = null;
    forecastNote =
      summaryCrmCoverage === 'unknown'
        ? 'Chưa có bằng chứng phủ CRM để dự báo QL.'
        : `Tổng tạm ${confirmedQualifiedLeads} QL (${breakdownLabel}); thiếu ${missingCampuses.join(', ')} nên tạm ẩn dự báo tổng.`;
  } else if (isSameMonth) {
    const selectedDaysInRange = end.getDate() - start.getDate() + 1;
    qlForecast = Math.round((qualifiedLeads / selectedDaysInRange) * daysInMonth);
    forecastNote = 'Dự báo nội suy từ khoảng ngày đã chọn trong cùng tháng.';
  } else {
    qlForecast = null;
    forecastNote = 'Dự báo chỉ khả dụng khi dateFrom và dateTo nằm trong cùng một tháng.';
  }

  // Segment Breakdown
  const segmentMap = new Map<
    string,
    {
      campus: string;
      grade: string;
      source: string;
      spend: number;
      metaLeads: number;
      crmLeadCount: number;
      qualifiedLeads: number;
      cohortQualifiedLeads: number;
    }
  >();
  const getSegmentKey = (c: string, g: string, s: string) => `${c}_${g}_${s}`;

  currentInsights.forEach(i => {
    const mapping = adMap.get(i.adId);
    const campus = mapping?.campus || 'unattributed';
    const grade = mapping?.grade || 'unattributed';
    const source = resolveInsightSource(i);
    const key = getSegmentKey(campus, grade, source);
    if (!segmentMap.has(key)) {
      segmentMap.set(key, {
        campus,
        grade,
        source,
        spend: 0,
        metaLeads: 0,
        crmLeadCount: 0,
        qualifiedLeads: 0,
        cohortQualifiedLeads: 0,
      });
    }
    const seg = segmentMap.get(key)!;
    seg.spend += i.spend;
    seg.metaLeads += i.leads;
  });

  currentCreatedLeads.forEach(l => {
    const key = getSegmentKey(l.campus || 'unattributed', l.grade || 'unattributed', l.source || 'unattributed');
    if (!segmentMap.has(key)) {
      segmentMap.set(key, {
        campus: l.campus || 'unattributed',
        grade: l.grade || 'unattributed',
        source: l.source || 'unattributed',
        spend: 0,
        metaLeads: 0,
        crmLeadCount: 0,
        qualifiedLeads: 0,
        cohortQualifiedLeads: 0,
      });
    }
    const seg = segmentMap.get(key)!;
    seg.crmLeadCount++;
    const qDate = getQualificationDate(l);
    if (qDate !== null && qDate.getTime() <= end.getTime()) {
      seg.cohortQualifiedLeads++;
    }
  });

  currentQualifiedLeadsList.forEach(l => {
    const key = getSegmentKey(l.campus || 'unattributed', l.grade || 'unattributed', l.source || 'unattributed');
    if (!segmentMap.has(key)) {
      segmentMap.set(key, {
        campus: l.campus || 'unattributed',
        grade: l.grade || 'unattributed',
        source: l.source || 'unattributed',
        spend: 0,
        metaLeads: 0,
        crmLeadCount: 0,
        qualifiedLeads: 0,
        cohortQualifiedLeads: 0,
      });
    }
    segmentMap.get(key)!.qualifiedLeads++;
  });

  const segmentBreakdown: SegmentItem[] = Array.from(segmentMap.values()).map(seg => {
    const segKpis = kpiTargets.filter(
      k => k.campus === seg.campus && k.grade === seg.grade && k.source === seg.source
    );
    const segKpiTargetQL = segKpis.reduce((sum, k) => sum + k.targetQualifiedLeads, 0);
    const segCoverage = resolveCrmCoverage({
      evidenceList: crmCoverageEvidence,
      campus: seg.campus,
      start,
      end,
      accountId,
      accountIds,
      sourceFilter: seg.source !== 'unattributed' ? seg.source : sourceFilter,
    });
    const segLeads = segCoverage === 'confirmed' ? seg.crmLeadCount : null;
    const segQl = segCoverage === 'confirmed' ? seg.qualifiedLeads : null;
    const segCohortQl = segCoverage === 'confirmed' ? seg.cohortQualifiedLeads : null;
    const segQlGap = segQl !== null && segKpiTargetQL > 0 ? Math.max(segKpiTargetQL - segQl, 0) : null;

    let status = 'on_track';
    if (segCoverage === 'unknown') {
      status = 'unknown_crm';
    } else if (segCoverage === 'partial') {
      status = 'partial_crm';
    } else if (segKpiTargetQL > 0 && segQl !== null) {
      const achievementRatio = segQl / segKpiTargetQL;
      if (achievementRatio < pacingRatio * 0.5) status = 'critical';
      else if (achievementRatio < pacingRatio * 0.8) status = 'at_risk';
    }

    return {
      campus: seg.campus,
      grade: seg.grade,
      source: seg.source,
      spend: seg.spend,
      metaLeads: seg.metaLeads,
      leads: segLeads,
      crmLeadCount: seg.crmLeadCount,
      crmCoverage: segCoverage,
      qualifiedLeads: segQl,
      cohortQualifiedLeads: segCohortQl,
      leadToQlRate: segCohortQl !== null && segLeads !== null && segLeads > 0 ? safeRate(segCohortQl, segLeads) : null,
      leadToQlBasis: formatCohortLeadToQlBasis({
        cohortQl: segCohortQl,
        crmLeads: segLeads,
        dateFromStr,
        dateToStr,
        coverage: segCoverage,
      }),
      cpl: segLeads !== null ? safeCost(seg.spend, segLeads) : null,
      cpql: segQl !== null ? safeCost(seg.spend, segQl) : null,
      kpiTargetQL: segKpiTargetQL,
      qlGap: segQlGap,
      status,
    };
  });

  // Content Attribution
  const contentMap = new Map<
    string,
    {
      angle: string;
      hookType: string;
      format: string;
      creator: string;
      spend: number;
      metaLeads: number;
      crmLeads: number;
      qualifiedLeads: number;
      cohortQualifiedLeads: number;
      hasUnconfirmedCampus: boolean;
    }
  >();
  const getContentKey = (a: string, h: string, f: string, c: string) => `${a}_${h}_${f}_${c}`;

  currentInsights.forEach(i => {
    const mapping = adMap.get(i.adId);
    const angle = mapping?.angle || 'Unattributed';
    const hookType = mapping?.hookType || 'Unknown';
    const format = mapping?.format || 'Unknown';
    const creator = mapping?.creator || 'Unknown';
    const campus = mapping?.campus || 'unattributed';
    const key = getContentKey(angle, hookType, format, creator);
    if (!contentMap.has(key)) {
      contentMap.set(key, {
        angle,
        hookType,
        format,
        creator,
        spend: 0,
        metaLeads: 0,
        crmLeads: 0,
        qualifiedLeads: 0,
        cohortQualifiedLeads: 0,
        hasUnconfirmedCampus: false,
      });
    }
    const g = contentMap.get(key)!;
    g.spend += i.spend;
    g.metaLeads += i.leads;
    if (!confirmedCampusSet.has(campus)) {
      g.hasUnconfirmedCampus = true;
    }
  });

  currentCreatedLeads.forEach(l => {
    const mapping = l.adId ? adMap.get(l.adId) : undefined;
    const angle = mapping?.angle || 'Unattributed';
    const hookType = mapping?.hookType || 'Unknown';
    const format = mapping?.format || 'Unknown';
    const creator = mapping?.creator || 'Unknown';
    const key = getContentKey(angle, hookType, format, creator);
    if (!contentMap.has(key)) {
      contentMap.set(key, {
        angle,
        hookType,
        format,
        creator,
        spend: 0,
        metaLeads: 0,
        crmLeads: 0,
        qualifiedLeads: 0,
        cohortQualifiedLeads: 0,
        hasUnconfirmedCampus: !confirmedCampusSet.has(l.campus),
      });
    }
    const g = contentMap.get(key)!;
    g.crmLeads++;
    const qDate = getQualificationDate(l);
    if (qDate !== null && qDate.getTime() <= end.getTime()) {
      g.cohortQualifiedLeads++;
    }
  });

  currentQualifiedLeadsList.forEach(l => {
    const mapping = l.adId ? adMap.get(l.adId) : undefined;
    const angle = mapping?.angle || 'Unattributed';
    const hookType = mapping?.hookType || 'Unknown';
    const format = mapping?.format || 'Unknown';
    const creator = mapping?.creator || 'Unknown';
    const key = getContentKey(angle, hookType, format, creator);
    if (!contentMap.has(key)) {
      contentMap.set(key, {
        angle,
        hookType,
        format,
        creator,
        spend: 0,
        metaLeads: 0,
        crmLeads: 0,
        qualifiedLeads: 0,
        cohortQualifiedLeads: 0,
        hasUnconfirmedCampus: !confirmedCampusSet.has(l.campus),
      });
    }
    contentMap.get(key)!.qualifiedLeads++;
  });

  const contentAttribution: ContentGroupItem[] = Array.from(contentMap.values()).map(c => ({
    angle: c.angle,
    hookType: c.hookType,
    format: c.format,
    creator: c.creator,
    spend: c.spend,
    metaLeads: c.metaLeads,
    leads: c.hasUnconfirmedCampus ? null : c.crmLeads,
    qualifiedLeads: c.hasUnconfirmedCampus ? null : c.qualifiedLeads,
    leadToQlRate:
      c.hasUnconfirmedCampus || c.crmLeads === 0 ? null : safeRate(c.cohortQualifiedLeads, c.crmLeads),
    cpl: c.hasUnconfirmedCampus ? null : safeCost(c.spend, c.crmLeads),
    cpql: c.hasUnconfirmedCampus ? null : safeCost(c.spend, c.qualifiedLeads),
  }));

  // Daily Trends: enumerate ALL calendar days in [start, end]
  const allDays = enumerateDateStrings(start, end);
  const dailyMap = new Map<
    string,
    {
      date: string;
      spend: number;
      metaLeads: number;
      confirmedCrmLeads: number;
      confirmedQl: number;
      confirmedCohortQl: number;
      confirmedCrmActivity: number;
      hasInsights: boolean;
    }
  >();

  allDays.forEach(dateStr => {
    dailyMap.set(dateStr, {
      date: dateStr,
      spend: 0,
      metaLeads: 0,
      confirmedCrmLeads: 0,
      confirmedQl: 0,
      confirmedCohortQl: 0,
      confirmedCrmActivity: 0,
      hasInsights: false,
    });
  });

  currentInsights.forEach(i => {
    const dateStr = getVnCalendarParts(i.date).dateStr;
    const d = dailyMap.get(dateStr);
    if (!d) return;
    d.spend += i.spend;
    d.metaLeads += i.leads;
    d.hasInsights = true;
  });

  currentCreatedLeads.forEach(l => {
    if (!confirmedCampusSet.has(l.campus)) return;
    const dateStr = getVnCalendarParts(l.leadDate).dateStr;
    const d = dailyMap.get(dateStr);
    if (d) {
      d.confirmedCrmLeads++;
      d.confirmedCrmActivity++;
      const qDate = getQualificationDate(l);
      if (qDate !== null && qDate.getTime() <= end.getTime()) {
        d.confirmedCohortQl++;
      }
    }
  });

  currentQualifiedLeadsList.forEach(l => {
    if (!confirmedCampusSet.has(l.campus)) return;
    const qDate = getQualificationDate(l);
    if (!qDate) return;
    const dateStr = getVnCalendarParts(qDate).dateStr;
    const d = dailyMap.get(dateStr);
    if (d) {
      d.confirmedQl++;
      d.confirmedCrmActivity++;
    }
  });

  const dailyTrends: DailyTrendItem[] = allDays.map(dateStr => {
    const d = dailyMap.get(dateStr)!;
    let dayStatus: DailyTrendItem['dayStatus'];
    let dayStatusLabel: string;
    let dayQl: number | null;
    let dayLeads: number | null;

    if (d.confirmedQl > 0) {
      dayStatus = 'verified_with_ql';
      dayStatusLabel = 'Có QL xác nhận';
      dayQl = d.confirmedQl;
      dayLeads = isOverallConfirmed ? d.confirmedCrmLeads : null;
    } else if (d.confirmedCrmActivity > 0 || (isOverallConfirmed && d.hasInsights)) {
      dayStatus = 'verified_zero';
      dayStatusLabel = '0 QL xác nhận';
      dayQl = 0;
      dayLeads = isOverallConfirmed ? d.confirmedCrmLeads : null;
    } else if (!d.hasInsights) {
      dayStatus = 'missing_day';
      dayStatusLabel = 'Thiếu dữ liệu ngày';
      dayQl = null;
      dayLeads = null;
    } else {
      dayStatus = 'unverified_crm';
      dayStatusLabel = 'Chưa xác nhận CRM';
      dayQl = null;
      dayLeads = null;
    }

    return {
      date: d.date,
      spend: d.spend,
      metaLeads: d.metaLeads,
      leads: dayLeads,
      qualifiedLeads: dayQl,
      dayStatus,
      dayStatusLabel,
      leadToQlRate:
        !isOverallConfirmed || dayLeads === null || dayLeads === 0
          ? null
          : safeRate(d.confirmedCohortQl, dayLeads),
      cpl: !isOverallConfirmed || dayLeads === null ? null : safeCost(d.spend, dayLeads),
      cpql: !isOverallConfirmed || dayQl === null ? null : safeCost(d.spend, dayQl),
    };
  });

  // Data Quality Warnings
  const warnings: string[] = [];
  const unmatchedCrmLeads = currentCreatedLeads.filter(l => !l.adId || !adMap.has(l.adId)).length;
  const unmatchedInsights = currentInsights.filter(i => !adMap.has(i.adId)).length;
  const unattributedQualifiedLeads = currentQualifiedLeadsList.filter(l => {
    const mapping = l.adId ? adMap.get(l.adId) : undefined;
    return !mapping || !mapping.campus;
  }).length;

  if (unknownCrmCampuses.length > 0) {
    warnings.push(
      `Chưa có bằng chứng phủ CRM cho cơ sở: ${unknownCrmCampuses.join(', ')}. Leads (CRM), CPL, CPQL và Lead→QL được đánh dấu N/A và các cảnh báo phụ thuộc CRM cho cơ sở này đã được ẩn.`
    );
  }
  if (partialCrmCampuses.length > 0) {
    warnings.push(
      `Dữ liệu CRM chưa đầy đủ (partial import) cho cơ sở: ${partialCrmCampuses.join(', ')}. Các chỉ số CRM và cảnh báo phụ thuộc CRM cho cơ sở này đang được ẩn.`
    );
  }
  if (missingQualificationDateCount > 0) {
    warnings.push(
      `Có ${missingQualificationDateCount} Qualified Leads thiếu ngày đạt chuẩn (qualifiedAt / cột BG "Ngày Qlead"); không tự suy diễn từ updatedAt và đang chờ đối soát import.`
    );
  }
  if (unmatchedCrmLeads > 0) {
    warnings.push(`Có ${unmatchedCrmLeads} CRM Leads không khớp với bất kỳ Meta Ad ID nào trong cơ sở dữ liệu.`);
  }
  if (unattributedQualifiedLeads > 0) {
    warnings.push(`Có ${unattributedQualifiedLeads} Qualified Leads chưa được cấu hình ContentMapping.`);
  }

  // Diagnostics Rules — CRM is source of truth for Leads & QLs; media-only preserved
  const diagnostics: DiagnosisAlert[] = [];
  let rulesEvaluated = 0;
  let alertsTriggered = 0;
  const skippedRules: SkippedRule[] = [];

  const histImpressions = historicalInsights.reduce((s, i) => s + i.impressions, 0);
  const histClicks = historicalInsights.reduce((s, i) => s + i.clicks, 0);
  const histCtr = safeRate(histClicks, histImpressions);

  const confirmedInsights = currentInsights.filter(i => {
    const c = adMap.get(i.adId)?.campus;
    return c ? confirmedCampusSet.has(c) : false;
  });
  const confirmedHistInsights = historicalInsights.filter(i => {
    const c = adMap.get(i.adId)?.campus;
    return c ? confirmedCampusSet.has(c) : false;
  });
  const confirmedSpend = confirmedInsights.reduce((s, i) => s + i.spend, 0);
  const confirmedHistSpend = confirmedHistInsights.reduce((s, i) => s + i.spend, 0);
  const confirmedHistCrmLeads = historicalCreatedLeads.filter(l =>
    confirmedCampusSet.has(l.campus)
  ).length;
  const confirmedHistQl = historicalQualifiedLeadsList.filter(l =>
    confirmedCampusSet.has(l.campus)
  ).length;

  const confirmedCpl = safeCost(confirmedSpend, confirmedCrmLeads);
  const confirmedHistCpl = safeCost(confirmedHistSpend, confirmedHistCrmLeads);
  const confirmedCpql = safeCost(confirmedSpend, confirmedQualifiedLeads);
  const confirmedHistCpql = safeCost(confirmedHistSpend, confirmedHistQl);
  const confirmedCohortLeadToQlRate =
    confirmedCrmLeads > 0 ? safeRate(confirmedCohortQualifiedLeads, confirmedCrmLeads) : null;

  // Rule 1 (Media-only): MEDIA_CTR_DROP
  rulesEvaluated++;
  if (impressions >= 5000 && histImpressions >= 10000) {
    if (ctr < histCtr * 0.8) {
      diagnostics.push({
        type: 'MEDIA_CTR_DROP',
        severity: 'high',
        title: 'CTR sụt giảm mạnh so với kỳ trước (Chỉ số Media)',
        message: `Chỉ số quan sát: CTR giảm từ ${histCtr.toFixed(2)}% (${histImpressions.toLocaleString('vi-VN')} lượt hiển thị) xuống ${ctr.toFixed(2)}% (${impressions.toLocaleString('vi-VN')} lượt hiển thị). ${reachReliabilityNote}`,
        rootCause: 'Giả thuyết chưa kiểm chứng: Tệp nội dung quảng cáo có thể đang giảm sức hút hoặc lặp phân phối (lưu ý không dùng Reach cộng dồn để kết luận tần suất).',
        recommendedActions: [
          'Bước kiểm tra trước khi đổi ngân sách: Kiểm tra CTR và hook 3 giây đầu theo từng Ad ID trong tab Content Performance để xác định mẫu nào kéo giảm trung bình.',
          'Sau khi xác nhận mẫu giảm CTR, xoay vòng thumbnail/hook mới cho các nhóm quảng cáo bị sụt giảm.',
        ],
        confidence: histImpressions >= 20000 ? 'high' : 'medium',
        evidence: {
          currentCtr: ctr,
          historicalCtr: histCtr,
          impressions,
          historicalImpressions: histImpressions,
          reachReliabilityNote,
        },
      });
      alertsTriggered++;
    } else {
      skippedRules.push({
        type: 'MEDIA_CTR_DROP',
        reason: `Không kích hoạt: CTR hiện tại (${ctr.toFixed(2)}%) chưa giảm >= 20% so với kỳ trước (${histCtr.toFixed(2)}%).`,
      });
    }
  } else {
    skippedRules.push({
      type: 'MEDIA_CTR_DROP',
      reason: `Bỏ qua do mẫu media chưa đủ tin cậy (Impressions hiện tại: ${impressions}, kỳ trước: ${histImpressions}; yêu cầu >= 5.000 và >= 10.000).`,
    });
  }

  // Rule 2 (CRM + Media): QUALITY_MISMATCH — uses CRM Leads & CRM Cohort Lead→QL
  rulesEvaluated++;
  if (confirmedCampusSet.size === 0 || confirmedCohortLeadToQlRate === null) {
    skippedRules.push({
      type: 'QUALITY_MISMATCH',
      reason: `Tạm ẩn: Chưa có cơ sở xác nhận phủ CRM hoặc chưa có CRM Leads trong phạm vi lọc (trạng thái: ${summaryCrmCoverage}).`,
    });
  } else {
    const isLeadsUp = confirmedHistCrmLeads > 0 && confirmedCrmLeads > confirmedHistCrmLeads * 1.15;
    const isQlDownOrFlat = confirmedQualifiedLeads < confirmedHistQl * 0.95;
    const isRateLow = confirmedCohortLeadToQlRate < 15;
    if ((isLeadsUp && isQlDownOrFlat) || (confirmedCrmLeads >= 10 && isRateLow)) {
      diagnostics.push({
        type: 'QUALITY_MISMATCH',
        severity: 'high',
        title: 'Lượng CRM Leads cao nhưng tỷ lệ đạt chuẩn (Cohort Lead→QL) thấp',
        message: `Chỉ số quan sát trên các cơ sở đã xác nhận CRM (${Array.from(confirmedCampusSet).join(', ')}): ${confirmedCrmLeads} CRM Leads tạo trong kỳ nhưng chỉ có ${confirmedCohortQualifiedLeads} QL đạt chuẩn đến cuối kỳ (Cohort Lead→QL: ${confirmedCohortLeadToQlRate.toFixed(1)}%; tổng QL theo Ngày Qlead: ${confirmedQualifiedLeads}).`,
        rootCause: 'Giả thuyết chưa kiểm chứng: Tệp target quá rộng, hook thu hút sai nhu cầu, hoặc lead mới chưa kịp được tư vấn viên phân loại xong.',
        recommendedActions: [
          'Bước kiểm tra trước khi đổi ngân sách: Rà soát tỷ lệ lead còn ở trạng thái "lead" (chưa gọi/chưa xử lý) và top lý do từ chối (rejectReason) trong CRM.',
          'Nếu đa số đã gọi và bị từ chối do sai đối tượng, bổ sung câu hỏi lọc điều kiện trên Meta Instant Form trước khi điều chỉnh ngân sách.',
        ],
        confidence: confirmedCrmLeads >= 20 ? 'high' : confirmedCrmLeads >= 10 ? 'medium' : 'low',
        evidence: {
          confirmedCampuses: Array.from(confirmedCampusSet),
          crmLeads: confirmedCrmLeads,
          historicalCrmLeads: confirmedHistCrmLeads,
          cohortQualifiedLeads: confirmedCohortQualifiedLeads,
          periodQualifiedLeads: confirmedQualifiedLeads,
          historicalQualifiedLeads: confirmedHistQl,
          cohortLeadToQlRate: confirmedCohortLeadToQlRate,
        },
      });
      alertsTriggered++;
    } else {
      skippedRules.push({
        type: 'QUALITY_MISMATCH',
        reason: `Không kích hoạt trên nhóm cơ sở xác nhận (${Array.from(confirmedCampusSet).join(', ')}): Cohort Lead→QL (${confirmedCohortLeadToQlRate.toFixed(1)}%) >= 15% và không có dấu hiệu CRM Leads tăng nhưng QL giảm.`,
      });
    }
  }

  // Rule 3 (CRM + Media): PLACEMENT_BIAS — uses CRM CPL & CRM CPQL
  rulesEvaluated++;
  if (confirmedCampusSet.size === 0 || confirmedCpql === null || confirmedHistCpql === null) {
    skippedRules.push({
      type: 'PLACEMENT_BIAS',
      reason: `Tạm ẩn: Cần dữ liệu CRM xác nhận và CPQL dương ở cả kỳ hiện tại lẫn kỳ trước (số cơ sở xác nhận: ${confirmedCampusSet.size}).`,
    });
  } else {
    const isCplDown = confirmedCpl !== null && confirmedHistCpl !== null && confirmedCpl < confirmedHistCpl * 0.85;
    const isCpqlUp = confirmedCpql > confirmedHistCpql * 1.2;
    if (isCplDown && isCpqlUp) {
      const isSampleSizeSufficient = confirmedCrmLeads >= 15 && confirmedQualifiedLeads > 0 && confirmedHistQl > 0;
      diagnostics.push({
        type: 'PLACEMENT_BIAS',
        severity: 'medium',
        title: 'CPL (CRM) giảm nhưng CPQL tăng trên nhóm cơ sở xác nhận CRM',
        message: `Chỉ số quan sát: CPL (CRM) giảm từ ${formatVndCompact(confirmedHistCpl)} xuống ${formatVndCompact(confirmedCpl)}, trong khi CPQL tăng từ ${formatVndCompact(confirmedHistCpql)} lên ${formatVndCompact(confirmedCpql)}.`,
        rootCause: 'Giả thuyết chưa kiểm chứng: Thuật toán phân phối có thể đang dồn hiển thị vào vị trí rẻ nhưng ít chuyển đổi thành QL.',
        recommendedActions: [
          'Bước kiểm tra trước khi đổi ngân sách: Đối chiếu breakdown vị trí hiển thị (Feed vs Audience Network/Reels) và tỷ lệ QL theo từng AdSet.',
          'Nếu xác nhận chênh lệch chất lượng theo placement, thu hẹp về vị trí Feed chính thay vì cắt toàn bộ ngân sách.',
        ],
        confidence: isSampleSizeSufficient ? (confirmedCrmLeads >= 25 ? 'high' : 'medium') : 'low',
        evidence: {
          currentCpl: confirmedCpl,
          historicalCpl: confirmedHistCpl,
          currentCpql: confirmedCpql,
          historicalCpql: confirmedHistCpql,
        },
      });
      alertsTriggered++;
    } else {
      skippedRules.push({
        type: 'PLACEMENT_BIAS',
        reason: 'Không kích hoạt: CPL (CRM) không giảm >= 15% đồng thời CPQL tăng >= 20% trên các cơ sở xác nhận CRM.',
      });
    }
  }

  // Rule 4 (CRM + KPI): CAMPUS_DEFICIT
  rulesEvaluated++;
  campusBrief.forEach(camp => {
    if (camp.crmCoverage !== 'confirmed') {
      skippedRules.push({
        type: `CAMPUS_DEFICIT_${camp.campus}`,
        reason: `Tạm ẩn cho ${camp.campus}: trạng thái CRM là ${camp.crmCoverage} (chưa có bằng chứng import đầy đủ).`,
      });
      return;
    }

    if (camp.kpiTargetQL <= 0) {
      skippedRules.push({
        type: `CAMPUS_DEFICIT_${camp.campus}`,
        reason: `Bỏ qua cho ${camp.campus}: chưa cấu hình mục tiêu KPI (kpiTargetQL = 0).`,
      });
      return;
    }

    if (camp.qualifiedLeads !== null) {
      const campAchievementRatio = safeDivide(camp.qualifiedLeads, camp.kpiTargetQL);
      if (campAchievementRatio < pacingRatio * 0.6) {
        const isSampleSizeSufficient = camp.kpiTargetQL >= 10;
        diagnostics.push({
          type: 'CAMPUS_DEFICIT',
          severity: 'high',
          title: `Cơ sở ${camp.campus} chậm tiến độ KPI Qualified Leads`,
          message: `Chỉ số quan sát tại ${camp.campus}: đạt ${camp.qualifiedLeads}/${camp.kpiTargetQL} QL (${(campAchievementRatio * 100).toFixed(1)}% mục tiêu, thấp hơn ngưỡng kỳ vọng ${(pacingRatio * 100).toFixed(1)}%).`,
          rootCause: `Giả thuyết chưa kiểm chứng: Độ trễ gọi lại/xử lý lead tại cơ sở ${camp.campus} hoặc thông điệp quảng cáo chưa trúng đối tượng địa phương.`,
          recommendedActions: [
            `Bước kiểm tra trước khi đổi ngân sách: Kiểm tra hàng đợi lead chưa xử lý và thời gian phản hồi trung bình (SLA) của đội tư vấn ${camp.campus}.`,
            `Sau khi loại trừ nguyên nhân vận hành CRM, cân nhắc thu hẹp bán kính geo-targeting quanh ${camp.campus} hoặc điều chỉnh phân bổ ngân sách.`,
          ],
          confidence: isSampleSizeSufficient ? 'high' : 'low',
          evidence: {
            campus: camp.campus,
            qualifiedLeads: camp.qualifiedLeads,
            targetQL: camp.kpiTargetQL,
            pacingRatio,
          },
        });
        alertsTriggered++;
      } else {
        skippedRules.push({
          type: `CAMPUS_DEFICIT_${camp.campus}`,
          reason: `Không kích hoạt cho ${camp.campus}: tiến độ ${(campAchievementRatio * 100).toFixed(1)}% >= ngưỡng ${(pacingRatio * 60).toFixed(1)}%.`,
        });
      }
    }
  });

  // Rule 5 (CRM + Spend): CREATIVE_WASTE — uses CRM Leads & CRM QLs
  rulesEvaluated++;
  if (confirmedCampusSet.size === 0) {
    skippedRules.push({
      type: 'CREATIVE_WASTE',
      reason: `Tạm ẩn: Chưa có cơ sở xác nhận phủ CRM trong phạm vi lọc (trạng thái: ${summaryCrmCoverage}).`,
    });
  } else {
    const confirmedContent = contentAttribution.filter(c => c.qualifiedLeads !== null);
    const badAngle = confirmedContent.find(
      c =>
        c.spend > 1500000 &&
        c.qualifiedLeads !== null &&
        c.qualifiedLeads <= 1 &&
        (c.cpql === null || c.cpql > 1200000)
    );
    if (badAngle) {
      diagnostics.push({
        type: 'CREATIVE_WASTE',
        severity: 'medium',
        title: `Góc truyền thông (Angle) "${badAngle.angle}" chi phí cao nhưng ít QL`,
        message: `Chỉ số quan sát (đã xác nhận CRM): Angle "${badAngle.angle}" đã chi ${formatVndCompact(badAngle.spend)} cho ${badAngle.leads ?? 0} CRM Leads nhưng chỉ ghi nhận ${badAngle.qualifiedLeads} QL (CPQL: ${formatVndCompact(badAngle.cpql)}).`,
        rootCause: 'Giả thuyết chưa kiểm chứng: Thông điệp sáng tạo chưa giải quyết đúng rào cản phụ huynh hoặc lead từ góc truyền thông này đang chờ tư vấn viên xác nhận.',
        recommendedActions: [
          `Bước kiểm tra trước khi cắt ngân sách: Kiểm tra trạng thái xử lý trong CRM của ${badAngle.leads ?? 0} CRM Leads thuộc angle "${badAngle.angle}" xem đã được gọi đủ hay chưa.`,
          'Nếu CRM đã phân loại xong và tỷ lệ đạt chuẩn vẫn thấp, mới giảm ngân sách angle này để chuyển sang nhóm hiệu quả hơn.',
        ],
        confidence: 'high',
        evidence: {
          angle: badAngle.angle,
          spend: badAngle.spend,
          crmLeads: badAngle.leads,
          qualifiedLeads: badAngle.qualifiedLeads,
          cpql: badAngle.cpql,
        },
      });
      alertsTriggered++;
    } else {
      skippedRules.push({
        type: 'CREATIVE_WASTE',
        reason: 'Không kích hoạt trên nhóm nội dung đã xác nhận CRM: không có angle nào chi > 1,5 triệuđ mà <= 1 QL.',
      });
    }
  }

  return {
    summary: {
      dateFrom: dateFromStr,
      dateTo: dateToStr,
      spend,
      impressions,
      reach,
      reachNote: reachReliabilityNote,
      clicks,
      ctr,
      cpc,
      cpm,
      metaLeads,
      metaCpl,
      leads,
      confirmedCrmLeads,
      qualifiedLeads,
      cohortQualifiedLeads,
      confirmedQualifiedLeads,
      confirmedCohortQualifiedLeads,
      qlBreakdown,
      confirmedQlBreakdown,
      verifiedContributingCampuses,
      verifiedCampusBreakdown,
      summaryReconciliationNote,
      crmCoverage: summaryCrmCoverage,
      leadToQlRate,
      leadToQlBasis,
      cpl,
      cpql,
      gradeFilter,
      kpiTargetLeads,
      hasLeadTarget,
      leadsGap,
      leadsAchievementRate,
      kpiTargetQL,
      hasQlTarget,
      qlGap,
      qlAchievementRate,
      monthElapsedPct,
      expectedPacingPct,
      pacingNote,
      qlForecast,
      forecastNote,
    },
    campusBrief,
    segmentBreakdown,
    contentAttribution,
    dailyTrends,
    diagnostics,
    diagnosticsMeta: {
      rulesEvaluated,
      alertsTriggered,
      skippedRules,
    },
    dataQuality: {
      unmatchedCrmLeads,
      unmatchedInsights,
      unattributedQualifiedLeads,
      missingQualificationDateCount,
      unknownCrmCampuses,
      partialCrmCampuses,
      reachReliabilityNote,
      warnings,
    },
  };
}
