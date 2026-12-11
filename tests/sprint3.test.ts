import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/db';
import { SINGLE_USER_PASSWORD } from '../src/lib/auth';
import {
  benchmarkWindow,
  computeCtrVsBenchmark,
  FALLBACK_BENCHMARK_CTR,
  resolveCtrBenchmark,
} from '../src/lib/ctrBenchmark';
import {
  channelFromActionsJson,
  channelFromDestinationType,
  channelFromObjective,
  resolveChannel,
} from '../src/lib/channel';
import {
  classifyCrmStatus,
  crmStatusLabel,
  CRM_IMPORT_ERROR_LABEL,
  CRM_NO_DATA_LABEL,
} from '../src/lib/crmStatus';
import { loadCrmStatus, loadCtrBenchmarks } from '../src/lib/dashboardData';
import { attainmentPct, resolveDashboardKpiTarget } from '../src/lib/kpiScope';
import { calculateMetrics } from '../src/lib/metrics';
import { generateRecommendationForObject } from '../src/lib/recommendations';
import { shouldShowReachFootnote, inclusiveDayCount } from '../src/lib/reachCopy';
import { importCrmCsvToDb } from '../src/lib/crmCsvImport';
import { GET as overviewGET } from '../src/app/api/dashboard/overview/route';
import { GET as executiveGET } from '../src/app/api/dashboard/executive/route';
import { GET as funnelGET } from '../src/app/api/dashboard/funnel/route';
import { GET as adsOptimizationGET } from '../src/app/api/dashboard/ads-optimization/route';

// ===========================================================================
// DEW-301: ctrVsBenchmark (pure)
// ===========================================================================

test('ctrVsBenchmark: < 1,000 impressions -> null (still sampling)', () => {
  assert.equal(computeCtrVsBenchmark({ clicks: 50, impressions: 999 }, 1.5), null);
  assert.notEqual(computeCtrVsBenchmark({ clicks: 50, impressions: 1000 }, 1.5), null);
});

test('ctrVsBenchmark: ((adCtr - benchmark) / benchmark) * 100', () => {
  // ad CTR 3% vs 2% benchmark -> +50%
  assert.equal(computeCtrVsBenchmark({ clicks: 60, impressions: 2000 }, 2), 50);
  // ad CTR 1% vs 2% benchmark -> -50%
  assert.equal(computeCtrVsBenchmark({ clicks: 20, impressions: 2000 }, 2), -50);
});

test('benchmark: < 10,000 account impressions in 14 days -> 1.5% fallback', () => {
  assert.deepEqual(
    resolveCtrBenchmark({ accountWindowImpressions: 9_999, objectiveWindowTotals: { clicks: 999, impressions: 9_999 } }),
    { benchmarkCtr: FALLBACK_BENCHMARK_CTR, source: 'FALLBACK' }
  );
  assert.deepEqual(
    resolveCtrBenchmark({ accountWindowImpressions: 10_000, objectiveWindowTotals: { clicks: 250, impressions: 10_000 } }),
    { benchmarkCtr: 2.5, source: 'ACCOUNT_OBJECTIVE_14D' }
  );
  // Objective group without impressions also falls back.
  assert.equal(resolveCtrBenchmark({ accountWindowImpressions: 50_000, objectiveWindowTotals: undefined }).source, 'FALLBACK');
});

test('benchmark window: 14 calendar days ending on the selected end date', () => {
  const w = benchmarkWindow(new Date(2026, 11, 10, 15, 0, 0));
  assert.equal(w.start.getDate(), 27); // Nov 27 .. Dec 10 inclusive = 14 days
  assert.equal(w.start.getMonth(), 10);
  assert.equal(w.end.getDate(), 10);
});

test('loadCtrBenchmarks: weighted CTR per (account, objective), one groupBy + one campaign lookup', async () => {
  let groupByCalls = 0;
  let groupByWhere: Record<string, unknown> | undefined;
  const db = {
    insightsDaily: {
      groupBy: async (args: { where: Record<string, unknown> }) => {
        groupByCalls++;
        groupByWhere = args.where;
        return [
          { adAccountId: 'A', campaignId: 'c_lead', _sum: { clicks: 300, impressions: 10_000 } },
          { adAccountId: 'A', campaignId: 'c_lead2', _sum: { clicks: 100, impressions: 10_000 } },
          { adAccountId: 'A', campaignId: 'c_msg', _sum: { clicks: 50, impressions: 5_000 } },
          { adAccountId: 'B', campaignId: 'c_b', _sum: { clicks: 500, impressions: 5_000 } },
        ];
      },
    },
    campaign: {
      findMany: async () => [
        { campaignId: 'c_lead', objective: 'OUTCOME_LEADS' },
        { campaignId: 'c_lead2', objective: 'OUTCOME_LEADS' },
        { campaignId: 'c_msg', objective: 'MESSAGES' },
        { campaignId: 'c_b', objective: 'OUTCOME_LEADS' },
      ],
    },
  } as unknown as Parameters<typeof loadCtrBenchmarks>[0];

  const table = await loadCtrBenchmarks(db, { end: new Date(2026, 11, 10) });
  assert.equal(groupByCalls, 1);
  assert.equal(groupByWhere?.level, 'ad', 'only ad-level rows (no level double counting)');
  // Account A: 25,000 impressions -> real benchmark. OUTCOME_LEADS = (300+100)/(20,000) = 2%
  assert.deepEqual(table.get('A', 'OUTCOME_LEADS'), { benchmarkCtr: 2, source: 'ACCOUNT_OBJECTIVE_14D' });
  assert.deepEqual(table.get('A', 'MESSAGES'), { benchmarkCtr: 1, source: 'ACCOUNT_OBJECTIVE_14D' });
  // Account B: only 5,000 impressions -> fallback 1.5%
  assert.deepEqual(table.get('B', 'OUTCOME_LEADS'), { benchmarkCtr: 1.5, source: 'FALLBACK' });
});

// ===========================================================================
// DEW-302: channel mapping, frequency, reach copy (pure)
// ===========================================================================

test('channel: AdSet destination_type mapping', () => {
  assert.equal(channelFromDestinationType('MESSENGER'), 'Messenger');
  assert.equal(channelFromDestinationType('INSTAGRAM_DIRECT'), 'Messenger');
  assert.equal(channelFromDestinationType('WHATSAPP'), 'Messenger');
  assert.equal(channelFromDestinationType('ON_AD'), 'LeadAds');
  assert.equal(channelFromDestinationType('WEBSITE'), 'Conversion');
  assert.equal(channelFromDestinationType('on_ad'), 'LeadAds', 'case-insensitive');
  assert.equal(channelFromDestinationType('PHONE_CALL'), null);
  assert.equal(channelFromDestinationType(null), null);
});

test('channel: legacy actionsJson fallback (messaging > website > lead form)', () => {
  const j = (a: Array<{ action_type: string; value: string }>) => JSON.stringify(a);
  assert.equal(channelFromActionsJson(j([{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '4' }])), 'Messenger');
  assert.equal(channelFromActionsJson(j([{ action_type: 'lead', value: '7' }])), 'LeadAds');
  assert.equal(channelFromActionsJson(j([{ action_type: 'onsite_conversion.lead_grouped', value: '7' }])), 'LeadAds');
  // Meta's aggregate `lead` also counts pixel leads: website wins.
  assert.equal(
    channelFromActionsJson(j([{ action_type: 'lead', value: '3' }, { action_type: 'offsite_conversion.fb_pixel_lead', value: '3' }])),
    'Conversion'
  );
  assert.equal(channelFromActionsJson(j([{ action_type: 'link_click', value: '9' }])), null);
  assert.equal(channelFromActionsJson('not json'), null);
  assert.equal(channelFromActionsJson(null), null);
});

test('channel: resolution priority destinationType > actionsJson > objective; never campaign name', () => {
  const leadActions = JSON.stringify([{ action_type: 'lead', value: '2' }]);
  assert.deepEqual(resolveChannel({ destinationType: 'MESSENGER', actionsJson: leadActions, campaignObjective: 'LEAD_GENERATION' }), {
    channel: 'Messenger',
    source: 'DESTINATION_TYPE',
  });
  assert.deepEqual(resolveChannel({ destinationType: null, actionsJson: leadActions, campaignObjective: 'MESSAGES' }), {
    channel: 'LeadAds',
    source: 'ACTIONS',
  });
  assert.deepEqual(resolveChannel({ destinationType: null, actionsJson: null, campaignObjective: 'MESSAGES' }), {
    channel: 'Messenger',
    source: 'OBJECTIVE',
  });
  assert.equal(channelFromObjective('OUTCOME_LEADS'), null, 'ambiguous objective is not guessed');
  // A known but unmapped destination is not overridden by weaker signals.
  assert.equal(resolveChannel({ destinationType: 'PHONE_CALL', actionsJson: leadActions }).channel, null);
});

test('frequency = impressions / cumulative reach; null when reach is 0 (no 1.0 default)', () => {
  const base = { spend: 0, clicks: 0, linkClicks: 0, leads: 0 };
  assert.equal(calculateMetrics({ ...base, impressions: 300, reach: 120 }).frequency, 2.5);
  assert.equal(calculateMetrics({ ...base, impressions: 300, reach: 0 }).frequency, null);
});

test('reach footnote: shown for >= 2 days or > 1 account', () => {
  assert.equal(inclusiveDayCount('2026-12-01', '2026-12-01'), 1);
  assert.equal(inclusiveDayCount('2026-12-01', '2026-12-02'), 2);
  assert.equal(shouldShowReachFootnote({ dateFrom: '2026-12-01', dateTo: '2026-12-01', accountCount: 1 }), false);
  assert.equal(shouldShowReachFootnote({ dateFrom: '2026-12-01', dateTo: '2026-12-02', accountCount: 1 }), true);
  assert.equal(shouldShowReachFootnote({ dateFrom: '2026-12-01', dateTo: '2026-12-01', accountCount: 2 }), true);
});

// ===========================================================================
// DEW-303: crmStatus
// ===========================================================================

test('crmStatus: NO_DATA when the CRM table is empty and nothing was ever imported', () => {
  assert.deepEqual(
    classifyCrmStatus({ totalCrmLeads: 0, latestImport: null, metaLeadsInPeriod: 40, crmLeadsInPeriod: 0 }),
    { status: 'NO_DATA', reason: 'NO_CRM_HISTORY' }
  );
  assert.equal(crmStatusLabel('NO_DATA'), 'Chưa có dữ liệu CRM');
});

test('crmStatus: IMPORT_ERROR when the latest import failed', () => {
  assert.deepEqual(
    classifyCrmStatus({ totalCrmLeads: 120, latestImport: { failed: true }, metaLeadsInPeriod: 0, crmLeadsInPeriod: 10 }),
    { status: 'IMPORT_ERROR', reason: 'LATEST_IMPORT_FAILED' }
  );
  // History exists only as an import log (table still empty) and the import failed.
  assert.equal(
    classifyCrmStatus({ totalCrmLeads: 0, latestImport: { failed: true }, metaLeadsInPeriod: 0, crmLeadsInPeriod: 0 }).status,
    'IMPORT_ERROR'
  );
  assert.equal(crmStatusLabel('IMPORT_ERROR'), 'Lỗi nhập dữ liệu CRM');
});

test('crmStatus: NO_DATA (not an error) when Meta leads exist in the period but CRM was not imported for it', () => {
  assert.deepEqual(
    classifyCrmStatus({ totalCrmLeads: 120, latestImport: { failed: false }, metaLeadsInPeriod: 15, crmLeadsInPeriod: 0 }),
    { status: 'NO_DATA', reason: 'NO_CRM_LEADS_IN_PERIOD' }
  );
  // Seed/demo CRM rows elsewhere but no import log at all: still "not imported".
  assert.equal(
    classifyCrmStatus({ totalCrmLeads: 39, latestImport: null, metaLeadsInPeriod: 60, crmLeadsInPeriod: 0 }).status,
    'NO_DATA'
  );
});

test('crmStatus: CONNECTED otherwise (including quiet periods with no Meta leads)', () => {
  assert.equal(
    classifyCrmStatus({ totalCrmLeads: 120, latestImport: { failed: false }, metaLeadsInPeriod: 15, crmLeadsInPeriod: 9 }).status,
    'CONNECTED'
  );
  assert.equal(
    classifyCrmStatus({ totalCrmLeads: 120, latestImport: null, metaLeadsInPeriod: 0, crmLeadsInPeriod: 0 }).status,
    'CONNECTED'
  );
  assert.equal(crmStatusLabel('CONNECTED'), null);
  assert.notEqual(CRM_NO_DATA_LABEL, CRM_IMPORT_ERROR_LABEL);
});

test('loadCrmStatus: a failed CRM_CSV_IMPORT log (severity ERROR) -> IMPORT_ERROR', async () => {
  const db = {
    crmLead: { count: async () => 50 },
    syncLog: { findFirst: async () => ({ severity: 'ERROR', sanitizedMeta: { status: 'FAILED' } }) },
  } as unknown as Parameters<typeof loadCrmStatus>[0];
  const r = await loadCrmStatus(db, { metaLeadsInPeriod: 5, crmLeadsInPeriod: 5 });
  assert.equal(r.status, 'IMPORT_ERROR');
});

test('CRM import failure is recorded as CRM_CSV_IMPORT with severity ERROR, then rethrown', async () => {
  const logs: Array<{ severity: string; eventType: string; sanitizedMeta: Record<string, unknown> }> = [];
  const fakePrisma = {
    crmLead: {
      findMany: async () => {
        throw new Error('database unavailable');
      },
    },
    syncLog: {
      create: async (args: { data: { severity: string; eventType: string; sanitizedMeta: Record<string, unknown> } }) => {
        logs.push(args.data);
        return args.data;
      },
    },
  } as unknown as Parameters<typeof importCrmCsvToDb>[0];

  await assert.rejects(importCrmCsvToDb(fakePrisma, 'a,b\n1,2', { mode: 'apply' }), /database unavailable/);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].eventType, 'CRM_CSV_IMPORT');
  assert.equal(logs[0].severity, 'ERROR');
  assert.equal(logs[0].sanitizedMeta.status, 'FAILED');

  // Dry runs never write import history.
  await assert.rejects(importCrmCsvToDb(fakePrisma, 'a,b\n1,2', { mode: 'dry-run' }));
  assert.equal(logs.length, 1);
});

test('recommendations: lead-quality alerts are disabled unless CRM is CONNECTED', () => {
  const obj = {
    id: 'ad1', name: 'Ad 1', type: 'ad' as const,
    spend: 1_500_000, impressions: 100_000, reach: 60_000, clicks: 1_500, linkClicks: 1_200,
    leads: 10, qualifiedLeads: 0, wlLeads: 0,
  };
  assert.equal(generateRecommendationForObject({ ...obj, crmStatus: 'CONNECTED' }).recommendationType, 'CHECK_LEAD_QUALITY');
  for (const crmStatus of ['NO_DATA', 'IMPORT_ERROR'] as const) {
    const rec = generateRecommendationForObject({ ...obj, crmStatus });
    assert.notEqual(rec.recommendationType, 'CHECK_LEAD_QUALITY', crmStatus);
    assert.notEqual(rec.recommendationType, 'CHECK_SALES', crmStatus);
    assert.equal(rec.evidence.qualifiedLeads, undefined, 'no fabricated 0 QL in evidence');
  }
});

test('recommendations: REFRESH_CREATIVE uses ctrVsBenchmark (no hardcoded trend)', () => {
  const obj = {
    id: 'ad2', name: 'Ad 2', type: 'ad' as const,
    spend: 1_500_000, impressions: 90_000, reach: 20_000, clicks: 300, linkClicks: 250, leads: 6,
  };
  assert.equal(generateRecommendationForObject({ ...obj, ctrVsBenchmark: -35 }).recommendationType, 'REFRESH_CREATIVE');
  assert.notEqual(generateRecommendationForObject({ ...obj, ctrVsBenchmark: null }).recommendationType, 'REFRESH_CREATIVE');
  assert.notEqual(generateRecommendationForObject({ ...obj, ctrVsBenchmark: 5 }).recommendationType, 'REFRESH_CREATIVE');
});

// ===========================================================================
// DEW-304: KPI targets (pure)
// ===========================================================================

const kpiRow = (campus: string, grade: string, targetLeads: number, monthlyBudget = 0, source = 'ALL') => ({
  campus, grade, source, targetLeads, targetQualifiedLeads: Math.round(targetLeads / 2), targetWl: 0, monthlyBudget,
});

test('dashboard KPI: campus view reads that campus ALL row only (grade rows ignored)', () => {
  const r = resolveDashboardKpiTarget({
    kpiTargets: [kpiRow('CG', 'ALL', 300), kpiRow('CG', 'G1', 100), kpiRow('THT', 'ALL', 200)],
    campus: 'CG',
  });
  assert.equal(r.targetLeads, 300);
  assert.equal(r.scope, 'campus');
});

test('dashboard KPI: system view prefers campus=ALL summary row, never adds campus rows to it', () => {
  const withSystemRow = resolveDashboardKpiTarget({
    kpiTargets: [kpiRow('ALL', 'ALL', 1000), kpiRow('CG', 'ALL', 300), kpiRow('THT', 'ALL', 200)],
  });
  assert.equal(withSystemRow.targetLeads, 1000);
  assert.equal(withSystemRow.scope, 'system_row');

  const withoutSystemRow = resolveDashboardKpiTarget({
    kpiTargets: [kpiRow('CG', 'ALL', 300), kpiRow('THT', 'ALL', 200), kpiRow('CG', 'G6', 10)],
  });
  assert.equal(withoutSystemRow.targetLeads, 500);
  assert.equal(withoutSystemRow.scope, 'campus_sum');
});

test('dashboard KPI: no matching rows -> null targets (no 150 / 50M defaults)', () => {
  const r = resolveDashboardKpiTarget({ kpiTargets: [kpiRow('CG', 'G1', 100)] });
  assert.deepEqual(
    [r.targetLeads, r.targetQualifiedLeads, r.targetWl, r.monthlyBudget, r.scope],
    [null, null, null, null, 'none']
  );
  assert.equal(attainmentPct(42, null), null);
  assert.equal(attainmentPct(42, 0), null);
  assert.equal(attainmentPct(50, 200), 25);
});

// ===========================================================================
// Route-level checks with a stubbed Prisma client
// ===========================================================================

type Where = Record<string, unknown>;

interface Fixture {
  kpiTargets?: Array<ReturnType<typeof kpiRow>>;
  crmLeads?: Array<Record<string, unknown>>;
  crmTotal?: number;
  latestImport?: { severity: string; sanitizedMeta: Record<string, unknown> } | null;
}

const D1 = new Date('2026-12-01T05:00:00.000Z');
const D2 = new Date('2026-12-02T05:00:00.000Z');

const insight = (o: Partial<Record<string, unknown>>) => ({
  date: D1,
  adAccountId: 'acc-1',
  campaignId: 'camp_cg',
  campaignName: 'NAM_DEWEYCG_MSG_VIDEO_LEADS', // keywords deliberately misleading
  adsetId: 'as_form',
  adsetName: 'AS',
  adId: 'ad_cg',
  adName: 'C1_Video_Niche',
  level: 'ad',
  spend: 1_000_000,
  impressions: 20_000,
  reach: 8_000,
  clicks: 400,
  linkClicks: 300,
  leads: 10,
  landingPageViews: 0,
  actionsJson: null,
  ...o,
});

const INSIGHTS = [
  insight({}),
  insight({ date: D2, leads: 5, spend: 500_000, impressions: 10_000, reach: 6_000, clicks: 150 }),
  insight({ adId: 'ad_tht', adsetId: 'as_msg', campaignId: 'camp_tht', campaignName: 'X_DEWEYTHT_LEADADS', leads: 7, spend: 700_000 }),
  // legacy adset without destinationType: channel from actionsJson (website)
  insight({
    adId: 'ad_web', adsetId: 'as_legacy', campaignId: 'camp_cg', leads: 3, spend: 300_000,
    impressions: 800, clicks: 8, reach: 500,
    actionsJson: JSON.stringify([{ action_type: 'offsite_conversion.fb_pixel_lead', value: '3' }, { action_type: 'lead', value: '3' }]),
  }),
];

const ADS = [
  { adId: 'ad_cg', effectiveStatus: 'ACTIVE', creativeId: 'cr_1', campaign: { campaignName: 'NAM_DEWEYCG_MSG_VIDEO_LEADS' }, contentMapping: { campus: 'CG', grade: null, funnelStage: null } },
  { adId: 'ad_tht', effectiveStatus: 'ACTIVE', creativeId: null, campaign: { campaignName: 'X_DEWEYTHT_LEADADS' }, contentMapping: { campus: 'THT', grade: null, funnelStage: null } },
  { adId: 'ad_web', effectiveStatus: 'ACTIVE', creativeId: null, campaign: { campaignName: 'NAM_DEWEYCG_MSG_VIDEO_LEADS' }, contentMapping: { campus: 'CG', grade: null, funnelStage: null } },
];

async function withDashboardStubs<T>(fx: Fixture, fn: () => Promise<T>): Promise<T> {
  const p = prisma as unknown as Record<string, Record<string, unknown>>;
  const stubs: Array<[string, string, unknown]> = [
    ['kpiTarget', 'findMany', async (args: { where: Where }) => {
      const w = args.where as { grade?: { equals: string }; campus?: string; source?: string };
      return (fx.kpiTargets ?? []).filter(r =>
        (!w.grade || r.grade.toUpperCase() === w.grade.equals.toUpperCase()) &&
        (!w.campus || r.campus === w.campus) &&
        (!w.source || r.source === w.source)
      );
    }],
    ['insightsDaily', 'findMany', async () => INSIGHTS],
    ['insightsDaily', 'groupBy', async () => [
      { adAccountId: 'acc-1', campaignId: 'camp_cg', _sum: { clicks: 400, impressions: 20_000 } }, // 2% benchmark
    ]],
    ['ad', 'findMany', async () => ADS],
    ['adSet', 'findMany', async () => [
      { adsetId: 'as_form', destinationType: 'ON_AD' },
      { adsetId: 'as_msg', destinationType: 'MESSENGER' },
      { adsetId: 'as_legacy', destinationType: null },
    ]],
    ['campaign', 'findMany', async () => [
      { campaignId: 'camp_cg', objective: 'OUTCOME_LEADS', dailyBudget: null, lifetimeBudget: null, effectiveStatus: 'ACTIVE' },
      { campaignId: 'camp_tht', objective: 'OUTCOME_LEADS', dailyBudget: null, lifetimeBudget: null, effectiveStatus: 'ACTIVE' },
    ]],
    ['creative', 'findMany', async () => [
      { creativeId: 'cr_1', title: 'Tham quan Dewey CG', body: 'Đăng ký tham quan', thumbnailUrl: 'https://cdn.example/t.jpg', imageUrl: null, callToActionType: 'SIGN_UP', linkUrl: null, videoId: 'v1' },
    ]],
    ['crmLead', 'findMany', async () => fx.crmLeads ?? []],
    ['crmLead', 'count', async () => fx.crmTotal ?? (fx.crmLeads?.length ?? 0)],
    ['syncLog', 'findFirst', async () => fx.latestImport ?? null],
    ['recommendation', 'findMany', async () => []],
  ];
  const originals = stubs.map(([m, k]) => p[m][k]);
  stubs.forEach(([m, k, impl]) => { p[m][k] = impl; });
  try {
    return await fn();
  } finally {
    stubs.forEach(([m, k], i) => { p[m][k] = originals[i]; });
  }
}

const auth = { Authorization: `Bearer ${SINGLE_USER_PASSWORD}` };
const DATES = 'dateFrom=2026-12-01&dateTo=2026-12-02';
const call = async (handler: (r: Request) => Promise<Response>, path: string) => {
  const res = await handler(new Request(`http://x${path}`, { headers: auth }));
  assert.equal(res.status, 200, path);
  return res.json();
};

test('DEW-304 routes: empty KpiTarget -> null targets, no fabricated 150 / 50M / 510 defaults', async () => {
  await withDashboardStubs({ kpiTargets: [] }, async () => {
    const ov = await call(overviewGET, `/api/dashboard/overview?${DATES}`);
    assert.equal(ov.summary.targetLeads, null);
    assert.equal(ov.summary.targetBudget, null);
    assert.equal(ov.summary.leadsAttainmentPct, null);
    assert.equal(ov.summary.budgetUsedPct, null);
    assert.equal(ov.summary.kpiScope, 'none');

    const ex = await call(executiveGET, `/api/dashboard/executive?${DATES}`);
    assert.equal(ex.kpiProgress.targetLeads, null);
    assert.equal(ex.kpiProgress.totalBudget, null);
    assert.equal(ex.kpiProgress.achievedLeadsPct, null);
    assert.equal(ex.kpiProgress.gapToTarget, null);
    const json = JSON.stringify([ov.summary, ex.kpiProgress]);
    for (const fabricated of ['50000000', '100000000', ':150,', ':510,', ':185,']) {
      assert.ok(!json.includes(fabricated), `no fabricated default ${fabricated}`);
    }
  });
});

test('DEW-304 routes: system view uses campus=ALL row; grade param is ignored (locked to ALL)', async () => {
  const kpiTargets = [kpiRow('ALL', 'ALL', 1000, 90_000_000), kpiRow('CG', 'ALL', 300, 30_000_000), kpiRow('CG', 'G1', 100), kpiRow('THT', 'ALL', 200)];
  await withDashboardStubs({ kpiTargets }, async () => {
    const ov = await call(overviewGET, `/api/dashboard/overview?${DATES}`);
    assert.equal(ov.summary.targetLeads, 1000, 'summary row only, not 1000+300+200');
    assert.equal(ov.summary.targetBudget, 90_000_000);
    const ovCg = await call(overviewGET, `/api/dashboard/overview?${DATES}&campus=CG&grade=G1`);
    assert.equal(ovCg.summary.targetLeads, 300, 'grade param ignored on the overview');

    const ex = await call(executiveGET, `/api/dashboard/executive?${DATES}&grade=G1`);
    assert.equal(ex.kpiProgress.targetLeads, 1000);
    const segs = ex.campusGradePerformance as Array<{ campus: string; grade: string; targetLeads: number | null }>;
    assert.ok(!segs.some(s => s.campus === 'ALL'), 'the summary row is never a campus segment');
    assert.deepEqual(segs.map(s => [s.campus, s.grade, s.targetLeads]).sort(), [['CG', 'ALL', 300], ['THT', 'ALL', 200]]);
  });
});

test('DEW-303 routes: Meta Leads match between overview and executive under identical filters', async () => {
  await withDashboardStubs({ crmLeads: [] }, async () => {
    for (const q of ['', '&campus=CG', '&campus=THT', '&source=LeadAds', '&source=Messenger', '&source=Conversion', '&campus=CG&source=LeadAds']) {
      const ov = await call(overviewGET, `/api/dashboard/overview?${DATES}${q}`);
      const ex = await call(executiveGET, `/api/dashboard/executive?${DATES}${q}`);
      assert.equal(ex.kpiProgress.actualLeads, ov.summary.leads, `filters "${q}"`);
    }
    const all = await call(executiveGET, `/api/dashboard/executive?${DATES}`);
    assert.equal(all.kpiProgress.actualLeads, 25, 'InsightsDaily.leads, not CrmLead.length (0)');
  });
});

test('DEW-302 routes: channel breakdown follows AdSet destination_type, not campaign keywords', async () => {
  await withDashboardStubs({ crmLeads: [] }, async () => {
    const ex = await call(executiveGET, `/api/dashboard/executive?${DATES}`);
    const by = Object.fromEntries((ex.sourceBreakdown as Array<{ source: string; leads: number }>).map(s => [s.source, s.leads]));
    // as_form ON_AD -> LeadAds even though the campaign name contains "MSG"
    assert.deepEqual(by, { LeadAds: 15, Messenger: 7, Conversion: 3 });

    const ov = await call(overviewGET, `/api/dashboard/overview?${DATES}`);
    assert.equal(ov.summary.reach, 8_000 + 6_000 + 8_000 + 500, 'cumulative SUM(reach)');
    assert.equal(ov.summary.reachIsCumulative, true);
    assert.equal(ov.summary.frequency, ov.summary.impressions / ov.summary.reach);
  });
});

test('DEW-303 routes: NO_DATA vs IMPORT_ERROR return null CRM metrics with distinct states', async () => {
  // NO_DATA: empty CRM, no import history
  await withDashboardStubs({ crmLeads: [], crmTotal: 0, latestImport: null }, async () => {
    const ov = await call(overviewGET, `/api/dashboard/overview?${DATES}`);
    assert.equal(ov.summary.crmStatus, 'NO_DATA');
    for (const k of ['qualifiedLeads', 'cpql', 'leadToQlRate', 'qlToEnrolledRate']) {
      assert.equal(ov.summary[k], null, `overview ${k}`);
    }
    const fn = await call(funnelGET, `/api/dashboard/funnel?${DATES}`);
    assert.equal(fn.crmStatus, 'NO_DATA');
    assert.equal(fn.crmStatusLabel, 'Chưa có dữ liệu CRM');
    assert.equal(fn.funnelStages.find((s: { name: string }) => s.name === 'Qualified Leads').value, null);
    assert.ok(!fn.diagnostics.some((d: { stage: string }) => d.stage.includes('QL')), 'no lead-quality alerts');
  });

  // IMPORT_ERROR: history exists but the latest import failed
  await withDashboardStubs(
    { crmLeads: [], crmTotal: 80, latestImport: { severity: 'ERROR', sanitizedMeta: { status: 'FAILED' } } },
    async () => {
      const ex = await call(executiveGET, `/api/dashboard/executive?${DATES}`);
      assert.equal(ex.crmStatus, 'IMPORT_ERROR');
      assert.equal(ex.kpiProgress.actualQL, null);
      assert.equal(ex.kpiProgress.actualLeads, 25, 'Meta leads are still reported');
      const fn = await call(funnelGET, `/api/dashboard/funnel?${DATES}`);
      assert.equal(fn.crmStatusLabel, 'Lỗi nhập dữ liệu CRM');
      assert.ok(fn.diagnostics.some((d: { metric: string }) => d.metric === 'Lỗi nhập dữ liệu CRM'), 'import warning shown');
      assert.ok(!fn.diagnostics.some((d: { stage: string }) => d.stage === 'Lead → QL'), 'no ad-quality alert');
    }
  );

  // CONNECTED: CRM leads present for the period
  const lead = (status: string) => ({ id: status + Math.random(), leadDate: D1, campus: 'CG', grade: 'G1', source: 'LeadAds', leadStatus: status, adId: 'ad_cg' });
  await withDashboardStubs(
    { crmLeads: [lead('qualified_lead'), lead('enrolled'), lead('lead')], latestImport: { severity: 'INFO', sanitizedMeta: { status: 'SUCCEEDED' } } },
    async () => {
      const ov = await call(overviewGET, `/api/dashboard/overview?${DATES}`);
      assert.equal(ov.summary.crmStatus, 'CONNECTED');
      assert.equal(ov.summary.qualifiedLeads, 2);
      assert.equal(ov.summary.qlToEnrolledRate, 50);
    }
  );
});

test('DEW-301 route: ads-optimization returns real creative + ctrVsBenchmark, no mock values', async () => {
  await withDashboardStubs({ crmLeads: [], crmTotal: 0 }, async () => {
    const res = await call(adsOptimizationGET, `/api/dashboard/ads-optimization?level=ad&${DATES}`);
    const byId = Object.fromEntries((res.data as Array<{ id: string }>).map(d => [d.id, d])) as Record<string, Record<string, unknown>>;

    // ad_cg: 30,000 impressions, 550 clicks -> CTR 1.8333% vs 2% benchmark -> -8.33%
    assert.equal(byId.ad_cg.benchmarkCtr, 2);
    assert.equal(byId.ad_cg.benchmarkSource, 'ACCOUNT_OBJECTIVE_14D');
    assert.ok(Math.abs((byId.ad_cg.ctrVsBenchmark as number) - (-8.3333)) < 0.01);
    assert.deepEqual(byId.ad_cg.creative, {
      creativeId: 'cr_1', title: 'Tham quan Dewey CG', body: 'Đăng ký tham quan', thumbnailUrl: 'https://cdn.example/t.jpg',
      imageUrl: null, callToActionType: 'SIGN_UP', linkUrl: null, videoId: 'v1',
    });
    // ad_web: 800 impressions -> still sampling
    assert.equal(byId.ad_web.ctrVsBenchmark, null);
    assert.equal(byId.ad_web.ctrSampling, true);
    assert.equal(byId.ad_web.creative, null, 'no placeholder creative');
    // CRM not configured -> QL null
    assert.equal(byId.ad_cg.ql, null);
    assert.equal(byId.ad_cg.cpql, null);
    assert.equal(res.crmStatus, 'NO_DATA');

    const json = JSON.stringify(res);
    for (const mock of ['MOCK', 'dewey.edu.vn', 'Tuyển sinh hệ chuẩn quốc tế', 'Placeholder']) {
      assert.ok(!json.includes(mock), `no mock value "${mock}"`);
    }
  });
});
