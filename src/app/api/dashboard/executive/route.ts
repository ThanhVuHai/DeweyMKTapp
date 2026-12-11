import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { CAMPUS_SCOPE_GRADE, attainmentPct, resolveDashboardKpiTarget, SYSTEM_SCOPE_CAMPUS } from '@/lib/kpiScope';
import {
  adAccountWhere,
  filterCrmLeadsByAccount,
  readAccountFilterParam,
  resolveAdAccountScope,
  scopeMetaObjectIds,
} from '@/lib/accountScope';
import { calculateMetrics, safeDivide } from '@/lib/metrics';
import { crmValue, isCrmConnected } from '@/lib/crmStatus';
import { CHANNELS, UNKNOWN_CHANNEL_LABEL } from '@/lib/channel';
import {
  channelForInsight,
  filterDashboardInsights,
  loadChannelContext,
  loadCrmStatus,
} from '@/lib/dashboardData';
import type { Recommendation } from '@prisma/client';

const QL_STATUSES = ['qualified_lead', 'wl', 'enrolled'];
const WL_STATUSES = ['wl', 'enrolled'];
/** Recommendation types that depend on CRM data; hidden when CRM is not CONNECTED. */
const CRM_DEPENDENT_RECOMMENDATIONS = ['CHECK_LEAD_QUALITY', 'CHECK_SALES'];

export async function GET(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const { searchParams } = new URL(request.url);
    const dateFromParam = searchParams.get('dateFrom');
    const dateToParam = searchParams.get('dateTo');
    const campusFilter = searchParams.get('campus') || undefined;
    const sourceFilter = searchParams.get('source') || undefined;
    // DEW-304: per-grade dashboard filtering is deferred; any `grade` param is ignored.
    const accountScope = await resolveAdAccountScope(prisma, readAccountFilterParam(searchParams));

    // Default dates: last 30 days
    const now = new Date();
    const defaultStart = new Date();
    defaultStart.setDate(now.getDate() - 30);

    const start = dateFromParam ? new Date(dateFromParam) : defaultStart;
    const end = dateToParam ? new Date(dateToParam) : now;
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    const currentMonth = end.getMonth() + 1;
    const currentYear = end.getFullYear();
    const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
    const daysPassed = end.getDate();
    const remainingDays = Math.max(1, daysInMonth - daysPassed);

    // 1. KPI targets, locked to grade = 'ALL' (DEW-304)
    const kpiTargets = await prisma.kpiTarget.findMany({
      where: {
        month: currentMonth,
        year: currentYear,
        grade: { equals: CAMPUS_SCOPE_GRADE, mode: 'insensitive' },
        ...(campusFilter ? { campus: campusFilter } : {}),
        ...(sourceFilter ? { source: sourceFilter } : {}),
      },
    });
    const kpi = resolveDashboardKpiTarget({ kpiTargets, campus: campusFilter, sourceFilter });

    // 2. Ad-level insights, filtered exactly like the overview (same helper) so the
    //    Meta Leads totals match under identical filters (DEW-303).
    const insights = await prisma.insightsDaily.findMany({
      where: { level: 'ad', ...adAccountWhere(accountScope), date: { gte: start, lte: end } },
    });
    const adIds = Array.from(new Set(insights.map(i => i.adId)));
    const ads = await prisma.ad.findMany({
      where: { adId: { in: adIds } },
      include: { contentMapping: true },
    });
    const adMappingMap = new Map<string, { campus?: string | null } | undefined>();
    ads.forEach(ad => {
      if (ad.contentMapping) adMappingMap.set(ad.adId, ad.contentMapping);
    });
    const channelCtx = await loadChannelContext(prisma, insights);
    const filteredInsights = filterDashboardInsights(insights, {
      adMappingMap,
      channelCtx,
      campusFilter,
      sourceFilter,
    });

    // CRM leads (account-scoped, same campus/source filters)
    const crmLeads = filterCrmLeadsByAccount(
      await prisma.crmLead.findMany({ where: { leadDate: { gte: start, lte: end } } }),
      accountScope
    ).filter(l => (!campusFilter || l.campus === campusFilter) && (!sourceFilter || l.source === sourceFilter));

    let totalSpend = 0;
    let totalLeads = 0;
    let totalImpressions = 0;
    let totalReach = 0;
    for (const i of filteredInsights) {
      totalSpend += i.spend;
      totalLeads += i.leads;
      totalImpressions += i.impressions;
      totalReach += i.reach;
    }

    const crm = await loadCrmStatus(prisma, {
      metaLeadsInPeriod: totalLeads,
      crmLeadsInPeriod: crmLeads.length,
    });
    const crmConnected = isCrmConnected(crm.status);

    // 3. Campus breakdown (campus-wide, grade = 'ALL'). Targets come from each
    //    campus' own rows; the campus = 'ALL' summary row is never a segment.
    type Segment = { campus: string; spend: number; leads: number; ql: number; wl: number };
    const segments = new Map<string, Segment>();
    const segmentFor = (campus: string) => {
      let seg = segments.get(campus);
      if (!seg) {
        seg = { campus, spend: 0, leads: 0, ql: 0, wl: 0 };
        segments.set(campus, seg);
      }
      return seg;
    };
    for (const k of kpiTargets) {
      if (k.campus.trim().toUpperCase() !== SYSTEM_SCOPE_CAMPUS) segmentFor(k.campus);
    }
    for (const i of filteredInsights) {
      const campus = adMappingMap.get(i.adId)?.campus;
      if (!campus) continue;
      const seg = segmentFor(campus);
      seg.spend += i.spend;
      seg.leads += i.leads;
    }
    if (crmConnected) {
      for (const lead of crmLeads) {
        const seg = lead.campus ? segments.get(lead.campus) : undefined;
        if (!seg) continue;
        if (QL_STATUSES.includes(lead.leadStatus)) seg.ql++;
        if (WL_STATUSES.includes(lead.leadStatus)) seg.wl++;
      }
    }

    const timeRatio = daysPassed / daysInMonth;
    const campusGradePerformance = Array.from(segments.values()).map(seg => {
      const target = resolveDashboardKpiTarget({ kpiTargets, campus: seg.campus, sourceFilter });
      const kpiProgressPct = attainmentPct(seg.leads, target.targetLeads);

      let status = 'Chưa đặt KPI';
      if (kpiProgressPct !== null) {
        const expectedRatio = timeRatio * 0.85; // allow 15% slack
        const progressRatio = kpiProgressPct / 100;
        status = 'On track';
        if (progressRatio < expectedRatio * 0.5) status = 'Critical';
        else if (progressRatio < expectedRatio * 0.8) status = 'At risk';
        else if (progressRatio < expectedRatio) status = 'Slightly behind';
      }

      return {
        campus: seg.campus,
        grade: CAMPUS_SCOPE_GRADE,
        spend: seg.spend,
        leads: seg.leads,
        cpl: safeDivide(seg.spend, seg.leads, null),
        ql: crmValue(crm.status, seg.ql),
        cpql: crmValue(crm.status, safeDivide(seg.spend, seg.ql, null)),
        wl: crmValue(crm.status, seg.wl),
        cpwl: crmValue(crm.status, safeDivide(seg.spend, seg.wl, null)),
        kpiProgressPct,
        forecastLeads: Math.round((seg.leads / daysPassed) * daysInMonth),
        status,
        monthlyBudget: target.monthlyBudget,
        targetLeads: target.targetLeads,
      };
    });

    // 4. Channel breakdown by AdSet destination_type (DEW-302). Spend and Meta
    //    leads come from InsightsDaily; QL comes from CRM lead.source when connected.
    type ChannelBucket = { spend: number; leads: number };
    const byChannel = new Map<string, ChannelBucket>();
    for (const i of filteredInsights) {
      const key = channelForInsight(i, channelCtx) ?? UNKNOWN_CHANNEL_LABEL;
      const b = byChannel.get(key) ?? { spend: 0, leads: 0 };
      b.spend += i.spend;
      b.leads += i.leads;
      byChannel.set(key, b);
    }
    const channelKeys: string[] = [...CHANNELS];
    const unknown = byChannel.get(UNKNOWN_CHANNEL_LABEL);
    if (unknown && (unknown.spend > 0 || unknown.leads > 0)) channelKeys.push(UNKNOWN_CHANNEL_LABEL);

    const sourceBreakdown = channelKeys.map(src => {
      const b = byChannel.get(src) ?? { spend: 0, leads: 0 };
      const srcCrm = crmLeads.filter(l => l.source === src);
      const qlCount = srcCrm.filter(l => QL_STATUSES.includes(l.leadStatus)).length;
      const wlCount = srcCrm.filter(l => WL_STATUSES.includes(l.leadStatus)).length;
      const metrics = calculateMetrics({
        spend: b.spend,
        impressions: 0, reach: 0, clicks: 0, linkClicks: 0,
        leads: b.leads,
        qualifiedLeads: qlCount,
        wlLeads: wlCount,
      });
      const isKnownChannel = src !== UNKNOWN_CHANNEL_LABEL;
      return {
        source: src,
        spend: b.spend,
        leads: b.leads,
        cpl: metrics.cpl,
        ql: isKnownChannel ? crmValue(crm.status, qlCount) : null,
        cpql: isKnownChannel ? crmValue(crm.status, metrics.cpql) : null,
        wl: isKnownChannel ? crmValue(crm.status, wlCount) : null,
        cpwl: isKnownChannel ? crmValue(crm.status, metrics.cpwl) : null,
        leadToQlRate: isKnownChannel ? crmValue(crm.status, metrics.leadToQlRate) : null,
        qlToWlRate: isKnownChannel ? crmValue(crm.status, metrics.qlToWlRate) : null,
      };
    });

    // 5. Totals. Meta Leads come from InsightsDaily (never CrmLead.length).
    const totalQL = crmLeads.filter(l => QL_STATUSES.includes(l.leadStatus)).length;
    const totalWL = crmLeads.filter(l => WL_STATUSES.includes(l.leadStatus)).length;
    const actualQL = crmValue(crm.status, totalQL);
    const actualWL = crmValue(crm.status, totalWL);

    const forecastLeads = Math.round((totalLeads / daysPassed) * daysInMonth);
    const gapToTarget = kpi.targetLeads === null ? null : Math.max(0, kpi.targetLeads - totalLeads);
    const requiredDailyLeads = gapToTarget === null ? null : Math.max(0, gapToTarget / remainingDays);
    const budgetRemaining = kpi.monthlyBudget === null ? null : Math.max(0, kpi.monthlyBudget - totalSpend);

    // 6. Management Recommendations (Next Actions)
    // Recommendations have no account column: scope by the accounts' campaign/adset/ad Meta IDs
    const scopedObjectIds = scopeMetaObjectIds(accountScope);
    const recommendations = await prisma.recommendation.findMany({
      where: {
        status: 'pending',
        ...(scopedObjectIds === null ? {} : { objectId: { in: scopedObjectIds } }),
        ...(crmConnected ? {} : { recommendationType: { notIn: CRM_DEPENDENT_RECOMMENDATIONS } }),
      },
      orderBy: { date: 'desc' },
      take: 5,
    });

    const managementActions = recommendations.map((rec: Recommendation) => {
      let impact = 'MEDIUM';
      if (rec.severity === 'high') impact = 'HIGH';
      if (rec.recommendationType === 'CUT') impact = 'HIGH (Save Cost)';
      if (rec.recommendationType === 'SCALE') impact = 'HIGH (Scale Leads)';

      return {
        action: rec.title,
        reason: rec.reason,
        impact,
        owner: rec.assignedTo || 'Unassigned',
        status: rec.status,
        id: rec.id,
      };
    });

    return NextResponse.json({
      crmStatus: crm.status,
      crmStatusReason: crm.reason,
      kpiProgress: {
        kpiScope: kpi.scope,
        targetLeads: kpi.targetLeads,
        actualLeads: totalLeads,
        achievedLeadsPct: attainmentPct(totalLeads, kpi.targetLeads),
        forecastLeads,
        gapToTarget,
        requiredDailyLeads,
        targetQL: kpi.targetQualifiedLeads,
        actualQL,
        qlAttainmentPct: attainmentPct(actualQL, kpi.targetQualifiedLeads),
        targetWL: kpi.targetWl,
        actualWL,
        wlAttainmentPct: attainmentPct(actualWL, kpi.targetWl),
        totalBudget: kpi.monthlyBudget,
        spend: totalSpend,
        budgetUsedPct: attainmentPct(totalSpend, kpi.monthlyBudget),
        budgetRemaining,
        // Cumulative reach (sum of daily per-ad reach), frequency over it.
        impressions: totalImpressions,
        reach: totalReach,
        frequency: totalReach > 0 ? totalImpressions / totalReach : null,
      },
      campusGradePerformance,
      sourceBreakdown,
      managementActions,
    });
  } catch (error: unknown) {
    console.error('Executive API error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Internal server error: ' + message },
      { status: 500 }
    );
  }
}
