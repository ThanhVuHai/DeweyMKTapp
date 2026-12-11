import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adAccountWhere,
  filterCrmLeadsByAccount,
  MAX_ACCOUNT_IDS,
  parseAccountFilter,
  readAccountFilterParam,
  resolveAdAccountScope,
  scopeMetaObjectIds,
  type AccountScopeDb,
} from '../src/lib/accountScope';
import { resolveCrmCoverage, type BriefCrmCoverageEvidence } from '../src/lib/morningBrief';

const UUID_REAL = '11111111-1111-4111-8111-111111111111';
const UUID_DEMO = '22222222-2222-4222-8222-222222222222';
const UUID_UNKNOWN = '99999999-9999-4999-8999-999999999999';

// adAccountId columns hold the internal UUID; the UI sends Meta act_ IDs.
const ACCOUNTS = [
  { id: UUID_REAL, accountId: 'act_1380498158917028' },
  { id: UUID_DEMO, accountId: 'act_2938472948' },
];
const CAMPAIGNS = [
  { adAccountId: UUID_REAL, campaignId: 'camp_real' },
  { adAccountId: UUID_DEMO, campaignId: 'camp_demo' },
];
const ADSETS = [
  { adAccountId: UUID_REAL, adsetId: 'adset_real' },
  { adAccountId: UUID_DEMO, adsetId: 'adset_demo' },
];
const ADS = [
  { adAccountId: UUID_REAL, adId: 'ad_real' },
  { adAccountId: UUID_DEMO, adId: 'ad_demo' },
];

function fakeDb() {
  const calls: string[] = [];
  const db: AccountScopeDb = {
    adAccount: {
      async findMany({ where }) {
        calls.push('adAccount.findMany');
        const ids = where.OR.flatMap(c => ('id' in c ? c.id.in : c.accountId.in));
        return ACCOUNTS.filter(a => ids.includes(a.id) || ids.includes(a.accountId));
      },
    },
    campaign: {
      async findMany({ where }) {
        return CAMPAIGNS.filter(c => where.adAccountId.in.includes(c.adAccountId));
      },
    },
    adSet: {
      async findMany({ where }) {
        return ADSETS.filter(c => where.adAccountId.in.includes(c.adAccountId));
      },
    },
    ad: {
      async findMany({ where }) {
        return ADS.filter(c => where.adAccountId.in.includes(c.adAccountId));
      },
    },
  };
  return { db, calls };
}

test('parseAccountFilter: empty and ALL mean all accounts; IDs are normalized and de-duplicated', () => {
  for (const raw of [undefined, null, '', ' , ', 'ALL', 'all', 'act_1,ALL']) {
    assert.deepEqual(parseAccountFilter(raw), { all: true, ids: [], invalid: [] });
  }
  assert.deepEqual(parseAccountFilter(` act_1 , 1 ,act_1, ${UUID_REAL.toUpperCase()} `), {
    all: false,
    ids: ['act_1', UUID_REAL],
    invalid: [],
  });
});

test('parseAccountFilter: malformed tokens are rejected before any DB lookup; list size is bounded', () => {
  const parsed = parseAccountFilter("act_1,act_abc,'; DROP TABLE x;--,act_,12ab");
  assert.deepEqual(parsed.ids, ['act_1']);
  assert.deepEqual(parsed.invalid, ['act_abc', "'; DROP TABLE x;--", 'act_', '12ab']);

  const many = Array.from({ length: MAX_ACCOUNT_IDS + 5 }, (_, i) => `act_${i + 1}`).join(',');
  const bounded = parseAccountFilter(many);
  assert.equal(bounded.ids.length, MAX_ACCOUNT_IDS);
  assert.equal(bounded.invalid.length, 5);
});

test('readAccountFilterParam: accountIds wins over legacy accountId', () => {
  assert.equal(readAccountFilterParam(new URLSearchParams('accountIds=act_1,act_2&accountId=act_3')), 'act_1,act_2');
  assert.equal(readAccountFilterParam(new URLSearchParams('accountId=act_3')), 'act_3');
  assert.equal(readAccountFilterParam(new URLSearchParams('')), null);
});

test('Account scope: single Meta act_ ID resolves to the internal UUID used by InsightsDaily.adAccountId', async () => {
  const { db } = fakeDb();
  const scope = await resolveAdAccountScope(db, 'act_1380498158917028');
  assert.equal(scope.kind, 'accounts');
  if (scope.kind !== 'accounts') return;
  assert.deepEqual(scope.adAccountIds, [UUID_REAL]);
  assert.deepEqual(scope.metaAccountIds, ['act_1380498158917028']);
  assert.deepEqual([...scope.campaignIds], ['camp_real']);
  assert.deepEqual([...scope.adsetIds], ['adset_real']);
  assert.deepEqual([...scope.adIds], ['ad_real']);
  assert.deepEqual(scope.unresolved, []);
  assert.deepEqual(adAccountWhere(scope), { adAccountId: { in: [UUID_REAL] } });
});

test('Account scope: multi-select of Meta IDs and UUIDs resolves to { in: [uuids] }', async () => {
  const { db } = fakeDb();
  const scope = await resolveAdAccountScope(db, `act_1380498158917028,${UUID_DEMO}`);
  assert.equal(scope.kind, 'accounts');
  if (scope.kind !== 'accounts') return;
  assert.deepEqual([...scope.adAccountIds].sort(), [UUID_REAL, UUID_DEMO].sort());
  assert.deepEqual(adAccountWhere(scope), { adAccountId: { in: scope.adAccountIds } });
  assert.deepEqual([...scope.campaignIds].sort(), ['camp_demo', 'camp_real']);
  assert.deepEqual(scopeMetaObjectIds(scope)?.sort(), ['ad_demo', 'ad_real', 'adset_demo', 'adset_real', 'camp_demo', 'camp_real']);
});

test('Account scope: empty or ALL means all accounts and does not query the DB', async () => {
  const { db, calls } = fakeDb();
  for (const raw of [undefined, null, '', '   ', 'ALL']) {
    const scope = await resolveAdAccountScope(db, raw);
    assert.equal(scope.kind, 'all');
    assert.deepEqual(adAccountWhere(scope), {});
    assert.equal(scopeMetaObjectIds(scope), null);
  }
  assert.equal(calls.length, 0);
});

test('Account scope: mixed valid and invalid IDs keep the valid accounts and report the rest', async () => {
  const { db } = fakeDb();
  const scope = await resolveAdAccountScope(db, `act_2938472948,act_000,not-an-id,${UUID_UNKNOWN}`);
  assert.equal(scope.kind, 'accounts');
  if (scope.kind !== 'accounts') return;
  assert.deepEqual(scope.adAccountIds, [UUID_DEMO]);
  assert.deepEqual(scope.unresolved.sort(), ['act_000', 'not-an-id', UUID_UNKNOWN].sort());
});

test('Account scope: only unknown or malformed IDs match nothing (never fall back to all accounts)', async () => {
  const { db, calls } = fakeDb();
  const unknown = await resolveAdAccountScope(db, 'act_000,act_111');
  assert.equal(unknown.kind, 'not_found');
  assert.deepEqual(adAccountWhere(unknown), { adAccountId: { in: [] } });
  assert.deepEqual(scopeMetaObjectIds(unknown), []);
  assert.deepEqual(filterCrmLeadsByAccount([{ adId: 'ad_real', campaignId: 'camp_real' }], unknown), []);

  const before = calls.length;
  const malformed = await resolveAdAccountScope(db, 'xyz,<script>');
  assert.equal(malformed.kind, 'not_found');
  assert.equal(calls.length, before, 'malformed-only filters must not hit the DB');
});

test('Account scope: CRM leads are kept only when attributed to a selected account by ad or campaign', async () => {
  const { db } = fakeDb();
  const leads = [
    { id: 1, adId: 'ad_real', campaignId: null },
    { id: 2, adId: null, campaignId: 'camp_real' },
    { id: 3, adId: 'ad_demo', campaignId: 'camp_demo' },
    { id: 4, adId: null, campaignId: null },
  ];
  const real = await resolveAdAccountScope(db, 'act_1380498158917028');
  assert.deepEqual(filterCrmLeadsByAccount(leads, real).map(l => l.id), [1, 2]);

  const both = await resolveAdAccountScope(db, 'act_1380498158917028,act_2938472948');
  assert.deepEqual(filterCrmLeadsByAccount(leads, both).map(l => l.id), [1, 2, 3]);

  const all = await resolveAdAccountScope(db, 'ALL');
  assert.deepEqual(filterCrmLeadsByAccount(leads, all).map(l => l.id), [1, 2, 3, 4]);
});

test('CRM coverage with several accounts is confirmed only when every selected account is confirmed', () => {
  const start = new Date('2026-12-01T00:00:00Z');
  const end = new Date('2026-12-04T23:59:59Z');
  const window = { dateFrom: new Date('2026-11-25T00:00:00Z'), dateTo: new Date('2026-12-05T00:00:00Z') };
  const confirmedReal: BriefCrmCoverageEvidence = { campus: 'CG', adAccountId: UUID_REAL, status: 'confirmed', ...window };
  const confirmedDemo: BriefCrmCoverageEvidence = { campus: 'CG', adAccountId: UUID_DEMO, status: 'confirmed', ...window };
  const partialDemo: BriefCrmCoverageEvidence = { ...confirmedDemo, status: 'partial' };
  const base = { campus: 'CG', start, end, accountIds: [UUID_REAL, UUID_DEMO] };

  assert.equal(resolveCrmCoverage({ ...base, evidenceList: [confirmedReal, confirmedDemo] }), 'confirmed');
  assert.equal(resolveCrmCoverage({ ...base, evidenceList: [confirmedReal, partialDemo] }), 'partial');
  // Evidence for one account never counts as coverage for the other
  assert.equal(resolveCrmCoverage({ ...base, evidenceList: [confirmedReal] }), 'unknown');
  // A single selected account behaves like the legacy accountId
  assert.equal(
    resolveCrmCoverage({ campus: 'CG', start, end, accountIds: [UUID_REAL], evidenceList: [confirmedReal] }),
    'confirmed'
  );
});

test('Topbar: mixed-currency warning is driven by distinct currencies of the selection', async () => {
  const { selectedCurrencies } = await import('../src/components/AccountMultiSelect');
  const accounts = [
    { accountId: 'act_1', accountName: 'A', currency: 'VND' },
    { accountId: 'act_2', accountName: 'B', currency: 'VND' },
    { accountId: 'act_3', accountName: 'C', currency: 'USD' },
  ];
  assert.deepEqual(selectedCurrencies(accounts, ['act_1', 'act_2']), ['VND']);
  assert.deepEqual(selectedCurrencies(accounts, ['act_1', 'act_3']).sort(), ['USD', 'VND']);
  // Empty selection = all accounts
  assert.deepEqual(selectedCurrencies(accounts, []).sort(), ['USD', 'VND']);
});
