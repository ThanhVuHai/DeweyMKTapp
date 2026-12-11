import type { PrismaClient } from '@prisma/client';
import { classifyCrmStatus, type CrmStatusResult } from './crmStatus';
import { resolveChannel, type Channel } from './channel';
import {
  benchmarkKey,
  benchmarkWindow,
  resolveCtrBenchmark,
  type CtrBenchmark,
  type DeliveryTotals,
} from './ctrBenchmark';

/**
 * Shared, read-only data helpers for the dashboard routes (Sprint 3).
 * Every helper issues a bounded number of batched queries (no per-row lookups).
 */

type Db = Pick<PrismaClient, 'crmLead' | 'syncLog' | 'adSet' | 'campaign' | 'insightsDaily'>;

export const CRM_IMPORT_EVENT = 'CRM_CSV_IMPORT';

// ---------------------------------------------------------------------------
// CRM status (DEW-303)
// ---------------------------------------------------------------------------

/** Two small queries: CrmLead count and the latest CRM import log. */
export async function loadCrmStatus(
  db: Pick<PrismaClient, 'crmLead' | 'syncLog'>,
  period: { metaLeadsInPeriod: number; crmLeadsInPeriod: number }
): Promise<CrmStatusResult> {
  const [totalCrmLeads, latestImport] = await Promise.all([
    db.crmLead.count(),
    db.syncLog.findFirst({
      where: { eventType: CRM_IMPORT_EVENT },
      orderBy: { createdAt: 'desc' },
      select: { severity: true, sanitizedMeta: true },
    }),
  ]);
  const meta = (latestImport?.sanitizedMeta ?? null) as { status?: string } | null;
  return classifyCrmStatus({
    totalCrmLeads,
    latestImport: latestImport
      ? { failed: latestImport.severity === 'ERROR' || meta?.status === 'FAILED' }
      : null,
    metaLeadsInPeriod: period.metaLeadsInPeriod,
    crmLeadsInPeriod: period.crmLeadsInPeriod,
  });
}

// ---------------------------------------------------------------------------
// Channel by AdSet destination_type (DEW-302)
// ---------------------------------------------------------------------------

export interface ChannelContext {
  /** Meta adset_id -> destinationType */
  adsetDestination: Map<string, string | null>;
  /** Meta campaign_id -> objective */
  campaignObjective: Map<string, string | null>;
}

/** Two queries keyed by the Meta IDs present in the insight rows. */
export async function loadChannelContext(
  db: Pick<PrismaClient, 'adSet' | 'campaign'>,
  rows: Array<{ adsetId: string; campaignId: string }>
): Promise<ChannelContext> {
  const adsetIds = Array.from(new Set(rows.map(r => r.adsetId).filter(Boolean)));
  const campaignIds = Array.from(new Set(rows.map(r => r.campaignId).filter(Boolean)));
  const [adsets, campaigns] = await Promise.all([
    adsetIds.length
      ? db.adSet.findMany({ where: { adsetId: { in: adsetIds } }, select: { adsetId: true, destinationType: true } })
      : Promise.resolve([]),
    campaignIds.length
      ? db.campaign.findMany({ where: { campaignId: { in: campaignIds } }, select: { campaignId: true, objective: true } })
      : Promise.resolve([]),
  ]);
  return {
    adsetDestination: new Map(adsets.map(a => [a.adsetId, a.destinationType])),
    campaignObjective: new Map(campaigns.map(c => [c.campaignId, c.objective])),
  };
}

export function channelForInsight(
  row: { adsetId: string; campaignId: string; actionsJson?: string | null },
  ctx: ChannelContext
): Channel | null {
  return resolveChannel({
    destinationType: ctx.adsetDestination.get(row.adsetId) ?? null,
    actionsJson: row.actionsJson ?? null,
    campaignObjective: ctx.campaignObjective.get(row.campaignId) ?? null,
  }).channel;
}

// ---------------------------------------------------------------------------
// Shared insight filter: overview and executive use the exact same rows so the
// Meta Leads totals always match under identical filters (DEW-303).
// ---------------------------------------------------------------------------

export function filterDashboardInsights<
  T extends { adId: string; adsetId: string; campaignId: string; actionsJson?: string | null }
>(
  insights: T[],
  opts: {
    adMappingMap: Map<string, { campus?: string | null } | undefined>;
    channelCtx: ChannelContext;
    campusFilter?: string;
    sourceFilter?: string;
  }
): T[] {
  return insights.filter(i => {
    if (opts.campusFilter) {
      const mapping = opts.adMappingMap.get(i.adId);
      if (!mapping || mapping.campus !== opts.campusFilter) return false;
    }
    if (opts.sourceFilter && channelForInsight(i, opts.channelCtx) !== opts.sourceFilter) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Rolling 14-day CTR benchmark per (account, objective) (DEW-301)
// ---------------------------------------------------------------------------

export interface CtrBenchmarkTable {
  get(adAccountId: string, objective: string | null | undefined): CtrBenchmark;
  window: { start: Date; end: Date };
}

/**
 * One grouped aggregate over ad-level InsightsDaily in the 14-day window ending on
 * `end`, plus one Campaign lookup for objectives. Only ad-level rows are summed so
 * campaign/adset rows of the same delivery are never double-counted.
 */
export async function loadCtrBenchmarks(
  db: Pick<PrismaClient, 'insightsDaily' | 'campaign'>,
  params: { end: Date; adAccountIds?: string[] }
): Promise<CtrBenchmarkTable> {
  const window = benchmarkWindow(params.end);
  const grouped = await db.insightsDaily.groupBy({
    by: ['adAccountId', 'campaignId'],
    where: {
      level: 'ad',
      date: { gte: window.start, lte: window.end },
      ...(params.adAccountIds ? { adAccountId: { in: params.adAccountIds } } : {}),
    },
    _sum: { clicks: true, impressions: true },
  });

  const campaignIds = Array.from(new Set(grouped.map(g => g.campaignId)));
  const campaigns = campaignIds.length
    ? await db.campaign.findMany({
        where: { campaignId: { in: campaignIds } },
        select: { campaignId: true, objective: true },
      })
    : [];
  const objectiveByCampaign = new Map(campaigns.map(c => [c.campaignId, c.objective]));

  const accountImpressions = new Map<string, number>();
  const groupTotals = new Map<string, DeliveryTotals>();
  for (const g of grouped) {
    const clicks = g._sum.clicks ?? 0;
    const impressions = g._sum.impressions ?? 0;
    accountImpressions.set(g.adAccountId, (accountImpressions.get(g.adAccountId) ?? 0) + impressions);
    const key = benchmarkKey(g.adAccountId, objectiveByCampaign.get(g.campaignId));
    const t = groupTotals.get(key) ?? { clicks: 0, impressions: 0 };
    t.clicks += clicks;
    t.impressions += impressions;
    groupTotals.set(key, t);
  }

  return {
    window,
    get(adAccountId, objective) {
      return resolveCtrBenchmark({
        accountWindowImpressions: accountImpressions.get(adAccountId) ?? 0,
        objectiveWindowTotals: groupTotals.get(benchmarkKey(adAccountId, objective)),
      });
    },
  };
}

export type { Db as DashboardDb };
