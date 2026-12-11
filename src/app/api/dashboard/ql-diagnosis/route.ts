import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { channelForInsight, loadChannelContext } from '@/lib/dashboardData';
import {
  adAccountWhere,
  filterCrmLeadsByAccount,
  readAccountFilterParam,
  resolveAdAccountScope,
} from '@/lib/accountScope';
import {
  computeMorningBriefDiagnosis,
  getVnCalendarParts,
  QUALIFIED_LEAD_STATUSES,
  type BriefAdMappingInput,
  type BriefCrmCoverageEvidence,
  type CrmCoverage,
} from '@/lib/morningBrief';

function parseVnBoundary(dateStr: string, boundary: 'start' | 'end'): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}T${boundary === 'start' ? '00:00:00.000' : '23:59:59.999'}+07:00`);
  }
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    if (boundary === 'start') d.setHours(0, 0, 0, 0);
    else d.setHours(23, 59, 59, 999);
  }
  return d;
}

export async function GET(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const { searchParams } = new URL(request.url);
    const dateFromStr = searchParams.get('dateFrom');
    const dateToStr = searchParams.get('dateTo');
    const campusFilter = searchParams.get('campus') || undefined;
    const gradeFilter = searchParams.get('grade') || undefined;
    const sourceFilter = searchParams.get('source') || undefined;
    const accountFilter = readAccountFilterParam(searchParams);

    if (!dateFromStr || !dateToStr) {
      return NextResponse.json(
        { error: 'dateFrom and dateTo are required.' },
        { status: 400 }
      );
    }

    const start = parseVnBoundary(dateFromStr, 'start');
    const end = parseVnBoundary(dateToStr, 'end');

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return NextResponse.json(
        { error: 'Invalid date formats provided.' },
        { status: 400 }
      );
    }

    const durationMs = end.getTime() - start.getTime();
    const histStart = new Date(start.getTime() - durationMs - 1);
    const histEnd = new Date(start.getTime() - 1);

    // Resolve the account filter (one or more Meta act_... IDs or internal UUIDs) via the shared helper
    const accountScope = await resolveAdAccountScope(prisma, accountFilter);
    const scopedAccountIds = accountScope.kind === 'accounts' ? accountScope.adAccountIds : undefined;

    if (accountScope.kind === 'not_found') {
      const emptyResult = computeMorningBriefDiagnosis({
        dateFromStr,
        dateToStr,
        start,
        end,
        histStart,
        histEnd,
        insights: [],
        crmLeads: [],
        adMap: new Map(),
        kpiTargets: [],
        campusFilter,
        gradeFilter,
        sourceFilter,
      });
      return NextResponse.json(emptyResult);
    }

    const rawInsights = await prisma.insightsDaily.findMany({
      where: {
        level: 'ad',
        ...adAccountWhere(accountScope),
        date: {
          gte: histStart,
          lte: end,
        },
      },
    });
    // DEW-302: channel from AdSet destination_type (fallback: actionsJson, objective).
    const channelCtx = await loadChannelContext(prisma, rawInsights);
    const insights = rawInsights.map(i => ({ ...i, channel: channelForInsight(i, channelCtx) }));

    const rawCrmLeads = await prisma.crmLead.findMany({
      where: {
        OR: [
          {
            leadDate: {
              gte: histStart,
              lte: end,
            },
          },
          {
            AND: [
              { leadStatus: { in: [...QUALIFIED_LEAD_STATUSES] } },
              { leadDate: { lte: end } },
            ],
          },
        ],
      },
    });

    // Scope CRM leads to the selected ad accounts (by ad or campaign Meta ID)
    const crmLeads = filterCrmLeadsByAccount(rawCrmLeads, accountScope);

    const insightAdIds = insights.map(i => i.adId);
    const leadAdIds = crmLeads.map(l => l.adId).filter((id): id is string => !!id);
    const allAdIds = Array.from(new Set([...insightAdIds, ...leadAdIds]));

    const ads = await prisma.ad.findMany({
      where: { adId: { in: allAdIds } },
      include: { contentMapping: true },
    });

    const adMap = new Map<string, BriefAdMappingInput>();
    ads.forEach(ad => {
      adMap.set(ad.adId, {
        adId: ad.adId,
        adAccountId: ad.adAccountId,
        campaignId: ad.campaignId,
        campus: ad.contentMapping?.campus,
        grade: ad.contentMapping?.grade,
        angle: ad.contentMapping?.angle,
        hookType: ad.contentMapping?.hookType,
        format: ad.contentMapping?.format,
        creator: ad.contentMapping?.creator,
      });
    });

    const endVnParts = getVnCalendarParts(end);
    const targetMonth = endVnParts.month;
    const targetYear = endVnParts.year;
    const kpiTargets = await prisma.kpiTarget.findMany({
      where: {
        month: targetMonth,
        year: targetYear,
      },
    });

    const coverageLogs = await prisma.syncLog.findMany({
      where: {
        eventType: 'CRM_COVERAGE_EVIDENCE',
        ...(scopedAccountIds ? { adAccountId: { in: scopedAccountIds } } : {}),
      },
    });

    const crmCoverageEvidence: BriefCrmCoverageEvidence[] = [];
    coverageLogs.forEach((log) => {
      const meta = (log.sanitizedMeta || {}) as {
        campus?: string;
        source?: string;
        status?: CrmCoverage;
        note?: string;
      };
      if (meta.campus && meta.status && log.reportingDateFrom && log.reportingDateTo) {
        crmCoverageEvidence.push({
          campus: meta.campus,
          adAccountId: log.adAccountId || undefined,
          source: meta.source || undefined,
          dateFrom: log.reportingDateFrom,
          dateTo: log.reportingDateTo,
          status: meta.status,
          note: meta.note,
        });
      }
    });

    const result = computeMorningBriefDiagnosis({
      dateFromStr,
      dateToStr,
      start,
      end,
      histStart,
      histEnd,
      insights,
      crmLeads,
      adMap,
      kpiTargets,
      crmCoverageEvidence,
      accountId: scopedAccountIds?.length === 1 ? scopedAccountIds[0] : undefined,
      accountIds: scopedAccountIds,
      campusFilter,
      gradeFilter,
      sourceFilter,
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    console.error('QL Diagnosis API error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Internal server error: ' + message },
      { status: 500 }
    );
  }
}
