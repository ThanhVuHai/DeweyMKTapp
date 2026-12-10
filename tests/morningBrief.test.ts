import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMorningBriefDiagnosis } from '../src/lib/morningBrief';
import { buildMorningBriefTestFixtures } from '../src/lib/morningBriefFixtures';
import { GET as getQlDiagnosis } from '../src/app/api/dashboard/ql-diagnosis/route';
import { SINGLE_USER_PASSWORD } from '../src/lib/auth';

// Dashboard APIs require authentication (DEW-103)
const AUTH = { headers: { authorization: `Bearer ${SINGLE_USER_PASSWORD}` } };

function makeWindow() {
  const start = new Date('2026-12-01');
  const end = new Date('2026-12-04');
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);
  const durationMs = end.getTime() - start.getTime();
  const histStart = new Date(start.getTime() - durationMs - 1);
  const histEnd = new Date(start.getTime() - 1);
  return { start, end, histStart, histEnd };
}

test('Morning Brief: shows CG, THT, HP, OP with evidence-based next actions and statuses', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    ...fx,
  });

  assert.deepEqual(
    res.campusBrief.map((c) => c.campus),
    ['CG', 'THT', 'HP', 'OP']
  );

  for (const camp of res.campusBrief) {
    assert.ok(camp.nextAction.length > 20, `${camp.campus} should have an evidence-based nextAction`);
    assert.ok(camp.nextAction.includes(camp.campus), `${camp.campus} nextAction should cite campus`);
  }

  const cg = res.campusBrief.find((c) => c.campus === 'CG')!;
  assert.equal(cg.status, 'meeting_kpi');
  assert.equal(cg.qualifiedLeads, 4);

  const tht = res.campusBrief.find((c) => c.campus === 'THT')!;
  assert.equal(tht.status, 'behind_pacing');
  assert.equal(tht.statusLabel, 'Chậm tiến độ');
  assert.equal(tht.qualifiedLeads, 1);

  // Check diagnostic text is Vietnamese with observed metric, hypothesis, and verification step
  const thtDeficit = res.diagnostics.find(
    (d) => d.type === 'CAMPUS_DEFICIT' && d.evidence.campus === 'THT'
  )!;
  assert.ok(thtDeficit.message.includes('1/40 QL'));
  assert.ok(thtDeficit.rootCause.includes('Giả thuyết chưa kiểm chứng'));
  assert.ok(thtDeficit.recommendedActions[0].includes('Bước kiểm tra'));
});

test('Morning Brief: HP with 10 Meta Leads and unknown CRM coverage marks CPQL & Lead-to-QL as N/A and suppresses unsupported alerts', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    ...fx,
    campusFilter: 'HP',
  });

  assert.equal(res.summary.metaLeads, 10);
  assert.equal(res.summary.metaCpl, 220000);
  assert.equal(res.summary.leads, null); // CRM unknown -> N/A
  assert.equal(res.summary.cpl, null);
  assert.equal(res.summary.spend, 2200000);
  assert.equal(res.summary.impressions, 18000);
  assert.equal(res.summary.clicks, 270);
  assert.equal(res.summary.crmCoverage, 'unknown');
  assert.equal(res.summary.qualifiedLeads, null);
  assert.equal(res.summary.cpql, null);
  assert.equal(res.summary.leadToQlRate, null);

  const hp = res.campusBrief[0];
  assert.equal(hp.campus, 'HP');
  assert.equal(hp.metaLeads, 10);
  assert.equal(hp.metaCpl, 220000);
  assert.equal(hp.leads, null);
  assert.equal(hp.cpl, null);
  assert.equal(hp.crmCoverage, 'unknown');
  assert.equal(hp.qualifiedLeads, null);
  assert.equal(hp.cpql, null);
  assert.equal(hp.leadToQlRate, null);

  assert.equal(
    res.diagnostics.some((d) => d.type !== 'MEDIA_CTR_DROP'),
    false
  );
  assert.ok(res.diagnosticsMeta.skippedRules.some((r) => r.type === 'QUALITY_MISMATCH'));
  assert.ok(res.diagnosticsMeta.skippedRules.some((r) => r.type === 'CAMPUS_DEFICIT_HP'));
});

test('Regression: 5 CRM rows / 10 Meta Leads without import evidence cannot confirm coverage', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const fiveHpRows = Array.from({ length: 5 }, (_, idx) => ({
    id: `crm_hp_no_ev_${idx}`,
    leadDate: new Date('2026-12-03T10:00:00Z'),
    updatedAt: new Date('2026-12-03T11:00:00Z'),
    adId: 'ad_hp_1',
    campaignId: 'camp_hp_1',
    campus: 'HP',
    grade: 'G10',
    source: 'LeadAds',
    leadStatus: idx === 0 ? 'qualified_lead' : 'lead',
    rawJson: idx === 0 ? JSON.stringify({ qualifiedAt: '2026-12-03T11:00:00.000Z' }) : null,
  }));

  // Explicitly ensure NO coverage evidence for HP
  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: [...fx.crmLeads, ...fiveHpRows],
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: fx.crmCoverageEvidence.filter((e) => e.campus !== 'HP'),
    campusFilter: 'HP',
  });

  assert.equal(res.summary.crmCoverage, 'unknown');
  assert.equal(res.summary.qualifiedLeads, null);
  assert.equal(res.summary.cpql, null);
  assert.equal(res.summary.leadToQlRate, null);
  assert.equal(res.campusBrief[0].crmCoverage, 'unknown');
  assert.equal(res.campusBrief[0].crmLeadCount, 5);
  assert.equal(res.campusBrief[0].qualifiedLeads, null);
});

test('Regression: 0 CRM / 0 Meta without evidence remains unknown', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: [], // 0 Meta
    crmLeads: [], // 0 CRM
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: [], // No evidence
    campusFilter: 'HP',
  });

  assert.equal(res.summary.metaLeads, 0);
  assert.equal(res.summary.leads, null);
  assert.equal(res.summary.crmCoverage, 'unknown');
  assert.equal(res.summary.qualifiedLeads, null);
  assert.equal(res.summary.cpql, null);
  assert.equal(res.summary.leadToQlRate, null);
  assert.equal(res.campusBrief[0].crmCoverage, 'unknown');
});

test('Regression: explicitly complete CRM with 0 QLeads and positive cohort denominator gives 0% Lead-to-QL and N/A CPQL', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    ...fx,
    campusFilter: 'OP',
  });

  assert.equal(res.summary.crmCoverage, 'confirmed');
  assert.equal(res.summary.leads, 6);
  assert.equal(res.summary.qualifiedLeads, 0);
  assert.equal(res.summary.leadToQlRate, 0);
  assert.equal(res.summary.cpql, null);

  const op = res.campusBrief[0];
  assert.equal(op.status, 'zero_ql');
  assert.equal(op.crmCoverage, 'confirmed');
  assert.equal(op.qualifiedLeads, 0);
  assert.equal(op.leadToQlRate, 0);
  assert.equal(op.cpql, null);
});

test('Regression: incomplete HP data cannot suppress valid diagnostics for another campus', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  // HP has NO coverage evidence (unknown), while CG, THT, OP are explicitly confirmed
  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    ...fx,
  });

  // HP is unknown & its deficit alert is suppressed
  const hp = res.campusBrief.find((c) => c.campus === 'HP')!;
  assert.equal(hp.crmCoverage, 'unknown');
  assert.ok(res.diagnosticsMeta.skippedRules.some((r) => r.type === 'CAMPUS_DEFICIT_HP'));

  // THT is confirmed and behind target -> CAMPUS_DEFICIT MUST still fire for THT
  const thtDeficit = res.diagnostics.find(
    (d) => d.type === 'CAMPUS_DEFICIT' && d.evidence.campus === 'THT'
  );
  assert.ok(thtDeficit, 'CAMPUS_DEFICIT for confirmed THT must not be suppressed by incomplete HP');

  // CREATIVE_WASTE on confirmed THT ad (3.2M spend, 1 QL) must fire, while HP ad must NOT fire
  const creativeWaste = res.diagnostics.filter((d) => d.type === 'CREATIVE_WASTE');
  assert.ok(creativeWaste.some((d) => d.evidence.angle === 'TRANSITION'));
  assert.equal(
    creativeWaste.some((d) => d.evidence.angle === 'SCHOLARSHIP'),
    false,
    'HP unknown-CRM ad must not trigger CREATIVE_WASTE'
  );
});

test('Regression: media-only diagnostic (MEDIA_CTR_DROP) is preserved when CRM is unknown and Reach/Frequency limitation is kept', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const mediaInsights = [
    // Historical HP: 12,000 impressions, 240 clicks -> 2.00% CTR
    {
      date: new Date('2026-11-28T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_hp_1',
      campaignName: 'LINHPT_DEWEYHP_LEADADS_TS_011226_SCHOLARSHIP',
      adId: 'ad_hp_1',
      spend: 1500000,
      impressions: 12000,
      reach: 9000,
      clicks: 240,
      leads: 8,
    },
    // Current HP (multi-day): 8,000 impressions, 80 clicks -> 1.00% CTR (50% drop!)
    {
      date: new Date('2026-12-02T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_hp_1',
      campaignName: 'LINHPT_DEWEYHP_LEADADS_TS_011226_SCHOLARSHIP',
      adId: 'ad_hp_1',
      spend: 1000000,
      impressions: 4000,
      reach: 3200,
      clicks: 40,
      leads: 5,
    },
    {
      date: new Date('2026-12-03T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_hp_1',
      campaignName: 'LINHPT_DEWEYHP_LEADADS_TS_011226_SCHOLARSHIP',
      adId: 'ad_hp_1',
      spend: 1200000,
      impressions: 4000,
      reach: 3100,
      clicks: 40,
      leads: 5,
    },
  ];

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: mediaInsights,
    crmLeads: [],
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: [], // CRM unknown
    campusFilter: 'HP',
  });

  // Multi-day daily reach must NOT be summed
  assert.equal(res.summary.reach, null);
  assert.ok(res.summary.reachNote.includes('Reach'));

  // Media-only diagnostic fires despite unknown CRM
  const mediaAlert = res.diagnostics.find((d) => d.type === 'MEDIA_CTR_DROP');
  assert.ok(mediaAlert, 'MEDIA_CTR_DROP should fire when media sample is reliable');

  // CRM-dependent alerts remain suppressed
  assert.equal(
    res.diagnostics.some((d) => d.type !== 'MEDIA_CTR_DROP'),
    false
  );
});

test('Morning Brief: lead created Nov 30 that qualifies Dec 2 is counted on Dec 2 in Dec 1-4 window', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const nov30LeadOnly = fx.crmLeads.filter((l) => l.id === 'crm_cg_nov30');

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: nov30LeadOnly,
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: fx.crmCoverageEvidence,
    campusFilter: 'CG',
  });

  assert.equal(res.summary.confirmedQualifiedLeads, 1);
  const dec2Trend = res.dailyTrends.find((d) => d.date === '2026-12-02');
  assert.ok(dec2Trend, '2026-12-02 trend entry should exist');
  assert.equal(dec2Trend.qualifiedLeads, 1);
});

test('Regression: 12 Meta Leads, 10 CRM Leads (3 qualified by cutoff), 1 prior-month QL -> 10 Leads, 4 QLs, 30% Lead->QL, invariant to Meta Leads', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const runWithMetaLeads = (metaLeadsCount: number) => {
    const modifiedInsights = fx.insights.map((ins) =>
      ins.adId === 'ad_cg_1' && ins.date >= start ? { ...ins, leads: metaLeadsCount } : ins
    );
    return computeMorningBriefDiagnosis({
      dateFromStr: '2026-12-01',
      dateToStr: '2026-12-04',
      start,
      end,
      histStart,
      histEnd,
      insights: modifiedInsights,
      crmLeads: fx.crmLeads,
      adMap: fx.adMap,
      kpiTargets: fx.kpiTargets,
      crmCoverageEvidence: fx.crmCoverageEvidence,
      campusFilter: 'CG',
    });
  };

  const base = runWithMetaLeads(12);
  const cgBase = base.campusBrief[0];
  assert.equal(cgBase.metaLeads, 12);
  assert.equal(cgBase.leads, 10);
  assert.equal(cgBase.qualifiedLeads, 4);
  assert.equal(cgBase.cohortQualifiedLeads, 3);
  assert.equal(cgBase.leadToQlRate, 30);
  assert.equal(cgBase.cpl, 200000); // 2,000,000 / 10 CRM Leads
  assert.equal(cgBase.cpql, 500000); // 2,000,000 / 4 period CRM QLs
  assert.ok(cgBase.leadToQlBasis.includes('3 QL'));
  assert.ok(cgBase.leadToQlBasis.includes('10 CRM Leads'));

  // Changing ONLY Meta Lead count (12 -> 99 and 12 -> 1) must leave Leads, period QLs, Lead->QL, CPL, CPQL unchanged
  for (const altMeta of [99, 1]) {
    const alt = runWithMetaLeads(altMeta);
    const cgAlt = alt.campusBrief[0];
    assert.equal(cgAlt.metaLeads, altMeta);
    assert.equal(cgAlt.leads, 10);
    assert.equal(cgAlt.qualifiedLeads, 4);
    assert.equal(cgAlt.leadToQlRate, 30);
    assert.equal(cgAlt.cpl, 200000);
    assert.equal(cgAlt.cpql, 500000);
  }
});

test('Regression: genuinely missing KPI target (kpiTargetQL=0) shows Chưa đặt KPI and no CAMPUS_DEFICIT alert', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: fx.crmLeads,
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets.filter((k) => k.campus !== 'THT'), // THT genuinely has no KPI target
    crmCoverageEvidence: fx.crmCoverageEvidence,
    campusFilter: 'THT',
  });

  const tht = res.campusBrief[0];
  assert.equal(tht.kpiTargetQL, 0);
  assert.equal(tht.status, 'no_target');
  assert.equal(tht.statusLabel, 'Chưa đặt KPI');
  assert.equal(
    res.diagnostics.some((d) => d.type === 'CAMPUS_DEFICIT'),
    false
  );
  assert.ok(res.diagnosticsMeta.skippedRules.some((r) => r.type === 'CAMPUS_DEFICIT_THT'));
});

test('Regression: summary and dailyTrends reconcile verified campuses and distinguish missing days from verified zero', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    ...fx,
  });

  assert.deepEqual(res.summary.verifiedContributingCampuses, ['CG', 'THT', 'OP']);
  const breakdownSum = res.summary.verifiedCampusBreakdown.reduce((s, b) => s + b.qualifiedLeads, 0);
  assert.equal(breakdownSum, res.summary.confirmedQualifiedLeads);
  assert.equal(res.summary.confirmedQualifiedLeads, 5);

  assert.equal(res.dailyTrends.length, 4);
  const dec1 = res.dailyTrends.find((d) => d.date === '2026-12-01')!;
  const dec2 = res.dailyTrends.find((d) => d.date === '2026-12-02')!;
  const dec4 = res.dailyTrends.find((d) => d.date === '2026-12-04')!;
  assert.equal(dec1.dayStatus, 'missing_day');
  assert.equal(dec1.qualifiedLeads, null);
  assert.equal(dec2.dayStatus, 'verified_with_ql');
  assert.equal(dec4.dayStatus, 'missing_day');
  assert.equal(dec4.qualifiedLeads, null);

  // Also verify confirmed-zero day on OP-only view
  const opRes = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    ...fx,
    campusFilter: 'OP',
  });
  const opDec3 = opRes.dailyTrends.find((d) => d.date === '2026-12-03')!;
  assert.equal(opDec3.dayStatus, 'verified_zero');
  assert.equal(opDec3.qualifiedLeads, 0);
});

test('Regression: editing a November-qualified lead in December does not create a December QLead', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const novQualifiedEditedInDec = [
    {
      id: 'crm_cg_nov_edited_dec',
      leadDate: new Date('2026-11-25T10:00:00Z'),
      updatedAt: new Date('2026-12-03T15:00:00Z'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-11-28T10:00:00.000Z' }),
    },
  ];

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: novQualifiedEditedInDec,
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: fx.crmCoverageEvidence,
    campusFilter: 'CG',
  });

  assert.equal(res.summary.confirmedQualifiedLeads, 0);
  assert.equal(res.dataQuality.missingQualificationDateCount, 0);
});

test('Regression: qualified lead missing explicit qualification date is not fabricated and surfaces limitation', () => {
  const { start, end, histStart, histEnd } = makeWindow();
  const fx = buildMorningBriefTestFixtures();

  const missingQualDateLead = [
    {
      id: 'crm_cg_missing_qdate',
      leadDate: new Date('2026-12-02T10:00:00Z'),
      updatedAt: new Date('2026-12-03T15:00:00Z'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: null,
    },
  ];

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: missingQualDateLead,
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: fx.crmCoverageEvidence,
    campusFilter: 'CG',
  });

  assert.equal(res.summary.confirmedQualifiedLeads, 0);
  assert.equal(res.dataQuality.missingQualificationDateCount, 1);
  assert.ok(
    res.dataQuality.warnings.some((w) => w.includes('Ngày Qlead')),
    'Warning should surface missing Ngày Qlead limitation'
  );
});

test('GET /api/dashboard/ql-diagnosis: account switching scopes both insights and CRM leads', async () => {
  const reqMain = new Request(
    'http://localhost:3000/api/dashboard/ql-diagnosis?accountId=act_2938472948&dateFrom=2026-12-01&dateTo=2026-12-04',
    AUTH
  );
  const resMain = await getQlDiagnosis(reqMain);
  assert.equal(resMain.status, 200);
  const dataMain = await resMain.json();

  const reqSec = new Request(
    'http://localhost:3000/api/dashboard/ql-diagnosis?accountId=act_9988776655&dateFrom=2026-12-01&dateTo=2026-12-04',
    AUTH
  );
  const resSec = await getQlDiagnosis(reqSec);
  assert.equal(resSec.status, 200);
  const dataSec = await resSec.json();

  assert.equal(dataMain.summary.metaLeads, 42);
  assert.equal(dataMain.summary.crmCoverage, 'partial');
  assert.equal(dataMain.summary.leads, null);
  assert.equal(dataMain.summary.confirmedCrmLeads, 30); // 10 CG + 14 THT + 6 OP
  assert.equal(dataMain.summary.qualifiedLeads, null);
  assert.equal(dataMain.summary.confirmedQualifiedLeads, 5);
  assert.equal(dataSec.summary.metaLeads, 8);
  assert.equal(dataSec.summary.crmCoverage, 'partial'); // THT/HP/OP have no evidence on secondaryAccount; CG is confirmed
  assert.equal(dataSec.summary.confirmedCrmLeads, 8);
  assert.equal(dataSec.summary.confirmedQualifiedLeads, 5);
  assert.notEqual(dataMain.summary.spend, dataSec.summary.spend);
});

test('CG QL creation breakdown: Dec 2 = 1 (0+1) and Dec 1-4 = 4 (3+1) via API and domain', async () => {
  // Dec 2 only via API
  const reqDec2 = new Request(
    'http://localhost:3000/api/dashboard/ql-diagnosis?accountId=act_2938472948&campus=CG&dateFrom=2026-12-02&dateTo=2026-12-02',
    AUTH
  );
  const resDec2 = await getQlDiagnosis(reqDec2);
  assert.equal(resDec2.status, 200);
  const dataDec2 = await resDec2.json();
  const cgDec2 = dataDec2.campusBrief[0];
  assert.equal(cgDec2.qualifiedLeads, 1);
  assert.equal(cgDec2.qlBreakdown.total, 1);
  assert.equal(cgDec2.qlBreakdown.sameMonth, 0);
  assert.equal(cgDec2.qlBreakdown.priorMonths, 1);
  assert.equal(cgDec2.qlBreakdown.unknownCreationMonth, 0);
  assert.equal(cgDec2.qlBreakdown.sameMonthLabel, 'Từ Lead tạo trong tháng 12');
  assert.equal(cgDec2.qlBreakdown.priorMonthsLabel, 'Từ Lead tạo trước 01/12');

  // Dec 1-4 via API
  const reqDec14 = new Request(
    'http://localhost:3000/api/dashboard/ql-diagnosis?accountId=act_2938472948&campus=CG&dateFrom=2026-12-01&dateTo=2026-12-04',
    AUTH
  );
  const resDec14 = await getQlDiagnosis(reqDec14);
  assert.equal(resDec14.status, 200);
  const dataDec14 = await resDec14.json();
  const cgDec14 = dataDec14.campusBrief[0];
  assert.equal(cgDec14.qualifiedLeads, 4);
  assert.equal(cgDec14.qlBreakdown.total, 4);
  assert.equal(cgDec14.qlBreakdown.sameMonth, 3);
  assert.equal(cgDec14.qlBreakdown.priorMonths, 1);
  assert.equal(cgDec14.qlBreakdown.unknownCreationMonth, 0);
  assert.equal(cgDec14.qlBreakdown.sameMonthLabel, 'Từ Lead tạo trong tháng 12');
  assert.equal(cgDec14.qlBreakdown.priorMonthsLabel, 'Từ Lead tạo trước 01/12');
});

test('Regression: lead created Dec 1 and qualified Dec 2 with only Dec 2 selected belongs to same-month group', () => {
  const start = new Date('2026-12-02T00:00:00.000+07:00');
  const end = new Date('2026-12-02T23:59:59.999+07:00');
  const durationMs = end.getTime() - start.getTime();
  const histStart = new Date(start.getTime() - durationMs - 1);
  const histEnd = new Date(start.getTime() - 1);
  const fx = buildMorningBriefTestFixtures();

  const dec1ToDec2Lead = [
    {
      id: 'crm_cg_dec1_qual_dec2',
      leadDate: new Date('2026-12-01T10:00:00.000+07:00'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-12-02T14:00:00.000+07:00' }),
    },
  ];

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-02',
    dateToStr: '2026-12-02',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: dec1ToDec2Lead,
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: fx.crmCoverageEvidence,
    campusFilter: 'CG',
  });

  const cg = res.campusBrief[0];
  assert.equal(cg.qualifiedLeads, 1);
  assert.equal(cg.qlBreakdown.total, 1);
  assert.equal(cg.qlBreakdown.sameMonth, 1);
  assert.equal(cg.qlBreakdown.priorMonths, 0);
  assert.equal(cg.qlBreakdown.sameMonthLabel, 'Từ Lead tạo trong tháng 12');
  assert.equal(cg.qlBreakdown.priorMonthsLabel, 'Từ Lead tạo trước 01/12');
});

test('Regression: multi-month selection & creation date later than qualification date reconciles to total', () => {
  const start = new Date('2026-11-25T00:00:00.000+07:00');
  const end = new Date('2026-12-04T23:59:59.999+07:00');
  const durationMs = end.getTime() - start.getTime();
  const histStart = new Date(start.getTime() - durationMs - 1);
  const histEnd = new Date(start.getTime() - 1);
  const fx = buildMorningBriefTestFixtures();

  const leads = [
    // Qualified Nov 28, created Nov 26 -> sameMonth relative to Nov
    {
      id: 'crm_cg_nov_same',
      leadDate: new Date('2026-11-26T10:00:00.000+07:00'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-11-28T10:00:00.000+07:00' }),
    },
    // Qualified Dec 2, created Dec 5 (later than qualification date!) -> unknownCreationMonth
    {
      id: 'crm_cg_invalid_cdate',
      leadDate: new Date('2026-12-05T10:00:00.000+07:00'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-12-02T10:00:00.000+07:00' }),
    },
  ];

  const multiMonthEvidence = [
    {
      campus: 'CG',
      source: 'LeadAds',
      dateFrom: new Date('2026-11-25T00:00:00.000+07:00'),
      dateTo: new Date('2026-12-04T23:59:59.999+07:00'),
      status: 'confirmed' as const,
    },
  ];

  const res = computeMorningBriefDiagnosis({
    dateFromStr: '2026-11-25',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart,
    histEnd,
    insights: fx.insights,
    crmLeads: leads,
    adMap: fx.adMap,
    kpiTargets: fx.kpiTargets,
    crmCoverageEvidence: multiMonthEvidence,
    campusFilter: 'CG',
  });

  const cg = res.campusBrief[0];
  assert.equal(cg.qlBreakdown.sameMonthLabel, 'Từ Lead tạo cùng tháng đạt chuẩn');
  assert.equal(cg.qlBreakdown.priorMonthsLabel, 'Từ Lead tạo từ các tháng trước');
  assert.equal(cg.qlBreakdown.total, 2);
  assert.equal(cg.qlBreakdown.sameMonth, 1);
  assert.equal(cg.qlBreakdown.priorMonths, 0);
  assert.equal(cg.qlBreakdown.unknownCreationMonth, 1);
  assert.equal(
    (cg.qlBreakdown.sameMonth ?? 0) +
      (cg.qlBreakdown.priorMonths ?? 0) +
      (cg.qlBreakdown.unknownCreationMonth ?? 0),
    cg.qlBreakdown.total
  );
});
