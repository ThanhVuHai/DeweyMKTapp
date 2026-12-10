import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCampusFromCampaignName,
  decideAutoMapping,
  parseAdNameV1,
  V1_CAMPUSES,
} from '../src/lib/classification/v1';
import { reclassifyContentMappings } from '../src/lib/classification/contentMappingSync';

// ---------------------------------------------------------------------------
// DEW-201: campus detection from the CAMPAIGN name
// ---------------------------------------------------------------------------

test('V1 campus: deweyop campaign maps to OP', () => {
  const r = classifyCampusFromCampaignName('LINHPT_DEWEYOP_LEADADS_TS_011226_FACILITIES');
  assert.equal(r.status, 'MAPPED');
  assert.equal(r.campus, 'OP');
  assert.equal(r.standalone, false);
});

test('V1 campus: deweyho maps to HO and is standalone (never allocated)', () => {
  const r = classifyCampusFromCampaignName('namnv_deweyho_leadads_ts_011226_brand');
  assert.equal(r.status, 'MAPPED');
  assert.equal(r.campus, 'HO');
  assert.equal(r.standalone, true);
});

test('V1 campus: all five codes, case-insensitive', () => {
  const cases: Array<[string, string]> = [
    ['A_DEWEYHO_B', 'HO'],
    ['A_DeweyTHT_B', 'THT'],
    ['A_deweycg_B', 'CG'],
    ['A_DEWEYOP_B', 'OP'],
    ['A_deweyHP_B', 'HP'],
  ];
  for (const [name, campus] of cases) {
    assert.equal(classifyCampusFromCampaignName(name).campus, campus, name);
  }
  assert.deepEqual([...V1_CAMPUSES].sort(), ['CG', 'HO', 'HP', 'OP', 'THT']);
});

test('V1 campus: two different codes -> CONFLICT with no campus', () => {
  const r = classifyCampusFromCampaignName('NAMNV_DEWEYCG_DEWEYOP_LEADADS_TS_011226');
  assert.equal(r.status, 'CONFLICT');
  assert.equal(r.campus, null);
  assert.deepEqual(r.matchedCampuses, ['CG', 'OP']);
});

test('V1 campus: HO together with another code is a CONFLICT too (HO is never merged)', () => {
  const r = classifyCampusFromCampaignName('X_DEWEYHO_DEWEYTHT_Y');
  assert.equal(r.status, 'CONFLICT');
  assert.equal(r.campus, null);
});

test('V1 campus: same code repeated stays MAPPED', () => {
  const r = classifyCampusFromCampaignName('DEWEYCG_LEADADS_deweycg_retarget');
  assert.equal(r.status, 'MAPPED');
  assert.equal(r.campus, 'CG');
});

test('V1 campus: no code -> UNMAPPED', () => {
  for (const name of ['NAMNV_LEADADS_TS_011226_IB', '', null, undefined, 'CG_G6_MOFU_IB_VIDEO_NA_C012']) {
    const r = classifyCampusFromCampaignName(name);
    assert.equal(r.status, 'UNMAPPED', String(name));
    assert.equal(r.campus, null);
  }
});

test('V1 campus: token boundaries prevent substring misidentification', () => {
  for (const name of ['XDEWEYCG_LEAD', 'DEWEYCG2_LEAD', 'LEAD_deweyopx', 'mydeweyhp']) {
    assert.equal(classifyCampusFromCampaignName(name).status, 'UNMAPPED', name);
  }
  // Separators other than underscore still count as boundaries.
  assert.equal(classifyCampusFromCampaignName('Tuyển sinh deweytht - tháng 12').campus, 'THT');
  assert.equal(classifyCampusFromCampaignName('[DEWEYHP] Retarget').campus, 'HP');
});

// ---------------------------------------------------------------------------
// DEW-201: Ad name CONTENT_CODE_CONTENT_NAME_NICHE (no grade)
// ---------------------------------------------------------------------------

test('V1 ad name: parses the three segments', () => {
  const r = parseAdNameV1('C46V46_Video Mastery_Chương trình Mastery');
  assert.deepEqual(r, {
    valid: true,
    contentCode: 'C46V46',
    contentName: 'Video Mastery',
    niche: 'Chương trình Mastery',
  });
  assert.equal(parseAdNameV1('C41.2D41.2_Học bổng_Tuyển sinh lớp 6').contentCode, 'C41.2D41.2');
  assert.equal(parseAdNameV1('c012_IB Objection_IB').contentCode, 'C012');
  assert.ok(!('grade' in r), 'V1 does not classify grade at the Ad level');
});

test('V1 ad name: rejects names that do not follow the convention', () => {
  assert.equal(parseAdNameV1('C012_IBOBJECTION').reason, 'SEGMENT_COUNT');
  assert.equal(parseAdNameV1('CG_G6_MOFU_IBOBJECTION_VIDEO_NA_C012').reason, 'SEGMENT_COUNT');
  assert.equal(parseAdNameV1('X012_Video_Niche').reason, 'INVALID_CONTENT_CODE');
  assert.equal(parseAdNameV1('C012__Niche').reason, 'EMPTY_SEGMENT');
  assert.equal(parseAdNameV1('   ').reason, 'EMPTY');
  assert.equal(parseAdNameV1('C012_IBOBJECTION').contentCode, null);
});

// ---------------------------------------------------------------------------
// DEW-202: isManual protection and re-classification decisions
// ---------------------------------------------------------------------------

test('V1 decision: isManual=true mappings are never touched', () => {
  const d = decideAutoMapping(
    { isManual: true, campus: 'CG', contentId: 'C001' },
    'X_DEWEYOP_Y',
    'C999_New_Niche'
  );
  assert.deepEqual(d, { action: 'skip_manual' });
});

test('V1 decision: renamed UNMAPPED campaign updates campus on the next sweep', () => {
  const existing = { isManual: false, campus: null, contentId: 'C012' };
  assert.deepEqual(decideAutoMapping(existing, 'NAMNV_LEADADS_TS', 'C012_IB_Niche'), { action: 'unchanged' });
  assert.deepEqual(decideAutoMapping(existing, 'NAMNV_DEWEYOP_LEADADS_TS', 'C012_IB_Niche'), {
    action: 'update',
    fields: { campus: 'OP', contentId: 'C012' },
  });
});

test('V1 decision: CONFLICT clears an automatic campus; legacy content code is kept', () => {
  const d = decideAutoMapping(
    { isManual: false, campus: 'CG', contentId: 'C012' },
    'A_DEWEYCG_DEWEYHP_B',
    'CG_G6_MOFU_IB_VIDEO_NA_C012'
  );
  assert.deepEqual(d, { action: 'update', fields: { campus: null, contentId: 'C012' } });
});

test('V1 decision: create only when something was classified', () => {
  assert.deepEqual(decideAutoMapping(null, 'A_DEWEYHO_B', 'C1_Name_Niche'), {
    action: 'create',
    fields: { campus: 'HO', contentId: 'C1' },
  });
  assert.deepEqual(decideAutoMapping(null, 'NO_CODE', 'free text'), { action: 'skip_empty' });
});

type FakeAd = {
  id: string;
  adName: string;
  campaign: { campaignName: string } | null;
  contentMapping: { id: string; isManual: boolean; campus: string | null; contentId: string | null } | null;
};

function fakeDb(ads: FakeAd[]) {
  const calls = {
    findMany: [] as unknown[],
    createMany: [] as Array<{ data: Array<Record<string, unknown>> }>,
    updateMany: [] as Array<{ where: { id: { in: string[] }; isManual: boolean }; data: Record<string, unknown> }>,
    transactions: 0,
  };
  const db = {
    ad: {
      findMany: async (args: unknown) => {
        calls.findMany.push(args);
        return ads;
      },
    },
    contentMapping: {
      createMany: (args: { data: Array<Record<string, unknown>> }) => {
        calls.createMany.push(args);
        return Promise.resolve({ count: args.data.length });
      },
      updateMany: (args: { where: { id: { in: string[] }; isManual: boolean }; data: Record<string, unknown> }) => {
        calls.updateMany.push(args);
        return Promise.resolve({ count: args.where.id.in.length });
      },
    },
    $transaction: async (ops: Array<Promise<{ count: number }>>) => {
      calls.transactions++;
      return Promise.all(ops);
    },
  };
  return { db: db as unknown as Parameters<typeof reclassifyContentMappings>[0], calls };
}

test('V1 sweep: batched writes, manual rows protected, one read + one transaction', async () => {
  const ads: FakeAd[] = [
    // manual override on a campaign that would now classify differently -> untouched
    { id: 'a1', adName: 'C1_A_N', campaign: { campaignName: 'X_DEWEYOP_Y' }, contentMapping: { id: 'm1', isManual: true, campus: 'CG', contentId: 'C1' } },
    // automatic, campaign renamed from UNMAPPED to deweyop -> update
    { id: 'a2', adName: 'C2_A_N', campaign: { campaignName: 'X_DEWEYOP_Y' }, contentMapping: { id: 'm2', isManual: false, campus: null, contentId: 'C2' } },
    // automatic, same target values as a2's group key? (different contentId -> separate group)
    { id: 'a3', adName: 'C3_A_N', campaign: { campaignName: 'X_DEWEYOP_Y' }, contentMapping: { id: 'm3', isManual: false, campus: null, contentId: 'C3' } },
    // no mapping yet -> create
    { id: 'a4', adName: 'C4_A_N', campaign: { campaignName: 'X_DEWEYHO_Y' }, contentMapping: null },
    // conflict, no mapping, invalid ad name -> nothing to create
    { id: 'a5', adName: 'legacy name', campaign: { campaignName: 'X_DEWEYCG_DEWEYHP' }, contentMapping: null },
    // unchanged
    { id: 'a6', adName: 'C6_A_N', campaign: { campaignName: 'X_DEWEYTHT_Y' }, contentMapping: { id: 'm6', isManual: false, campus: 'THT', contentId: 'C6' } },
  ];
  const { db, calls } = fakeDb(ads);
  const result = await reclassifyContentMappings(db, { adAccountIds: ['acc-1'] });

  assert.equal(calls.findMany.length, 1, 'single read query');
  assert.equal(calls.transactions, 1, 'single write transaction');
  assert.equal(calls.createMany.length, 1);
  assert.deepEqual(calls.createMany[0].data.map(d => [d.adId, d.campus, d.contentId, d.isManual]), [['a4', 'HO', 'C4', false]]);

  const updatedIds = calls.updateMany.flatMap(u => u.where.id.in).sort();
  assert.deepEqual(updatedIds, ['m2', 'm3']);
  assert.ok(!updatedIds.includes('m1'), 'manual mapping is never written');
  assert.ok(calls.updateMany.every(u => u.where.isManual === false), 'updateMany guards on isManual=false');
  assert.ok(calls.updateMany.every(u => !('grade' in u.data)), 'grade is not auto-classified');

  assert.equal(result.skippedManual, 1);
  assert.equal(result.created, 1);
  assert.equal(result.updated, 2);
  assert.equal(result.unchanged, 1);
  assert.equal(result.skippedEmpty, 1);
  assert.deepEqual(result.campusStatus, { MAPPED: 5, CONFLICT: 1, UNMAPPED: 0 });
});

test('V1 sweep: updates with identical target values share one updateMany', async () => {
  const ads: FakeAd[] = [1, 2, 3].map(n => ({
    id: `a${n}`,
    adName: 'not v1',
    campaign: { campaignName: 'X_DEWEYCG_Y' },
    contentMapping: { id: `m${n}`, isManual: false, campus: null, contentId: null },
  }));
  const { db, calls } = fakeDb(ads);
  await reclassifyContentMappings(db);
  assert.equal(calls.updateMany.length, 1);
  assert.deepEqual(calls.updateMany[0].where.id.in, ['m1', 'm2', 'm3']);
  assert.deepEqual(calls.updateMany[0].data, { campus: 'CG', contentId: null });
});

test('V1 sweep: nothing to write -> no transaction', async () => {
  const { db, calls } = fakeDb([
    { id: 'a1', adName: 'C1_A_N', campaign: { campaignName: 'X_DEWEYCG_Y' }, contentMapping: { id: 'm1', isManual: true, campus: 'HP', contentId: 'C9' } },
  ]);
  const r = await reclassifyContentMappings(db);
  assert.equal(calls.transactions, 0);
  assert.equal(r.skippedManual, 1);
});

// DEW-203 route checks were superseded by DEW-304 (grade locked to 'ALL');
// see tests/sprint3.test.ts.

// ---------------------------------------------------------------------------
// DEW-105: overall status from per-account preflight results
// ---------------------------------------------------------------------------

test('DEW-105 summarizeAccountStatuses: READY / PARTIAL / BLOCKED', async () => {
  const { summarizeAccountStatuses } = await import('../src/lib/system/accountTargets');
  const ready = { status: 'READY' as const };
  const blocked = { status: 'BLOCKED' as const };
  assert.equal(summarizeAccountStatuses([ready, ready], false), 'READY');
  assert.equal(summarizeAccountStatuses([ready, blocked], false), 'PARTIAL');
  assert.equal(summarizeAccountStatuses([blocked], false), 'BLOCKED');
  assert.equal(summarizeAccountStatuses([], false), 'BLOCKED');
  assert.equal(summarizeAccountStatuses([ready], true), 'BLOCKED', 'a global blocker wins');
});
