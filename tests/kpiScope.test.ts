import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMorningBriefDiagnosis,
  type BriefCrmLeadInput,
  type BriefCrmCoverageEvidence,
  type BriefKpiTargetInput,
} from '../src/lib/morningBrief';
import { resolveScopedKpiTargets, summarizeCampusKpiAllocation } from '../src/lib/kpiScope';

// CG acceptance example: official 300 Leads / 150 QLeads; G1 allocated 100/50; G6 allocated 10/5.
type KpiRow = BriefKpiTargetInput & { targetLeads: number };

const CG_OFFICIAL: KpiRow = {
  campus: 'CG',
  grade: 'ALL',
  source: 'ALL',
  targetLeads: 300,
  targetQualifiedLeads: 150,
};
const CG_G1: KpiRow = { campus: 'CG', grade: 'G1', source: 'ALL', targetLeads: 100, targetQualifiedLeads: 50 };
const CG_G6: KpiRow = { campus: 'CG', grade: 'G6', source: 'ALL', targetLeads: 10, targetQualifiedLeads: 5 };

const CG_G1_QUALIFIED_LEAD: BriefCrmLeadInput = {
  id: 'kpi_cg_g1_1',
  leadDate: new Date('2026-12-02T09:00:00Z'),
  updatedAt: new Date('2026-12-03T09:00:00Z'),
  campus: 'CG',
  grade: 'G1',
  source: 'LeadAds',
  leadStatus: 'qualified_lead',
  rawJson: JSON.stringify({ qualifiedAt: '2026-12-03T09:00:00.000Z' }),
};

// A CG lead in a grade with no allocation (G3)
const CG_G3_LEAD: BriefCrmLeadInput = {
  id: 'kpi_cg_g3_1',
  leadDate: new Date('2026-12-02T10:00:00Z'),
  updatedAt: new Date('2026-12-02T10:00:00Z'),
  campus: 'CG',
  grade: 'G3',
  source: 'LeadAds',
  leadStatus: 'lead',
};

const CG_CONFIRMED: BriefCrmCoverageEvidence[] = [
  {
    campus: 'CG',
    dateFrom: new Date('2026-11-25T00:00:00.000Z'),
    dateTo: new Date('2026-12-04T23:59:59.999Z'),
    status: 'confirmed',
    note: 'Synthetic completed CRM import for CG',
  },
];

function runBrief(params: {
  kpiTargets: BriefKpiTargetInput[];
  crmLeads: BriefCrmLeadInput[];
  gradeFilter?: string;
  campusFilter?: string;
}) {
  const start = new Date('2026-12-01');
  const end = new Date('2026-12-04');
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);
  const durationMs = end.getTime() - start.getTime();
  return computeMorningBriefDiagnosis({
    dateFromStr: '2026-12-01',
    dateToStr: '2026-12-04',
    start,
    end,
    histStart: new Date(start.getTime() - durationMs - 1),
    histEnd: new Date(start.getTime() - 1),
    insights: [],
    crmLeads: params.crmLeads,
    adMap: new Map(),
    kpiTargets: params.kpiTargets,
    crmCoverageEvidence: CG_CONFIRMED,
    campusFilter: params.campusFilter,
    gradeFilter: params.gradeFilter,
  });
}

test('KPI allocation: CG 300/150 with G1 100/50 and G6 10/5 leaves 190/95 unallocated; official stays 300/150', () => {
  const kpiTargets = [CG_OFFICIAL, CG_G1, CG_G6];
  const summary = summarizeCampusKpiAllocation({ kpiTargets, campus: 'CG' });
  assert.deepEqual(summary.official, { targetLeads: 300, targetQualifiedLeads: 150 });
  assert.deepEqual(
    summary.allocations.map(a => [a.grade, a.targetLeads, a.targetQualifiedLeads]),
    [
      ['G1', 100, 50],
      ['G6', 10, 5],
    ]
  );
  assert.equal(summary.allocatedLeads, 110);
  assert.equal(summary.allocatedQualifiedLeads, 55);
  assert.equal(summary.unallocatedLeads, 190);
  assert.equal(summary.unallocatedQualifiedLeads, 95);
  assert.equal(summary.overAllocated, false);

  // Official campus target is never the sum of allocations
  const official = resolveScopedKpiTargets({ kpiTargets, campus: 'CG' });
  assert.equal(official.targetLeads, 300);
  assert.equal(official.targetQualifiedLeads, 150);
});

test('Morning Brief: one CG Grade 1 lead counts 1/300 for CG and 1/100 for Grade 1 (Leads and QLeads)', () => {
  const kpiTargets = [CG_OFFICIAL, CG_G1, CG_G6];
  const crmLeads = [CG_G1_QUALIFIED_LEAD];

  const all = runBrief({ kpiTargets, crmLeads });
  assert.deepEqual(all.campusBrief.map(c => c.campus), ['CG', 'THT', 'HP', 'OP']);
  const cg = all.campusBrief.find(c => c.campus === 'CG')!;
  assert.equal(cg.leads, 1);
  assert.equal(cg.kpiTargetLeads, 300);
  assert.equal(cg.qualifiedLeads, 1);
  assert.equal(cg.kpiTargetQL, 150);
  assert.equal(cg.leadsGap, 299);
  assert.equal(cg.qlGap, 149);
  assert.notEqual(cg.status, 'no_target');
  assert.equal(all.summary.kpiTargetLeads, 300);
  assert.equal(all.summary.kpiTargetQL, 150);

  const g1 = runBrief({ kpiTargets, crmLeads, gradeFilter: 'G1' }).campusBrief.find(c => c.campus === 'CG')!;
  assert.equal(g1.leads, 1);
  assert.equal(g1.kpiTargetLeads, 100);
  assert.equal(g1.qualifiedLeads, 1);
  assert.equal(g1.kpiTargetQL, 50);

  const g6 = runBrief({ kpiTargets, crmLeads, gradeFilter: 'G6' }).campusBrief.find(c => c.campus === 'CG')!;
  assert.equal(g6.leads, 0);
  assert.equal(g6.kpiTargetLeads, 10);
  assert.equal(g6.kpiTargetQL, 5);
});

test('Morning Brief: CG total includes leads from grades without an allocation', () => {
  const kpiTargets = [CG_OFFICIAL, CG_G1, CG_G6];
  const crmLeads = [CG_G1_QUALIFIED_LEAD, CG_G3_LEAD];

  const cg = runBrief({ kpiTargets, crmLeads, campusFilter: 'CG' }).campusBrief[0];
  assert.equal(cg.leads, 2, 'G3 lead must count toward the inclusive CG total');
  assert.equal(cg.qualifiedLeads, 1);
  assert.equal(cg.kpiTargetLeads, 300);
  assert.equal(cg.kpiTargetQL, 150);

  const g3 = runBrief({ kpiTargets, crmLeads, campusFilter: 'CG', gradeFilter: 'G3' }).campusBrief[0];
  assert.equal(g3.leads, 1);
  assert.equal(g3.kpiTargetLeads, 0);
  assert.equal(g3.hasLeadTarget, false);
  assert.equal(g3.status, 'no_target');
  assert.equal(g3.statusLabel, 'Chưa đặt KPI khối');
});

test('Morning Brief: grade allocations without an official CG target report no_target and are not summed into one', () => {
  const kpiTargets = [CG_G1, CG_G6];
  const crmLeads = [CG_G1_QUALIFIED_LEAD];

  const cg = runBrief({ kpiTargets, crmLeads, campusFilter: 'CG' }).campusBrief[0];
  assert.equal(cg.status, 'no_target');
  assert.equal(cg.statusLabel, 'Chưa đặt KPI');
  assert.equal(cg.kpiTargetLeads, 0);
  assert.equal(cg.kpiTargetQL, 0);
  assert.equal(cg.leads, 1);

  // Allocations remain available
  const g1 = runBrief({ kpiTargets, crmLeads, campusFilter: 'CG', gradeFilter: 'G1' }).campusBrief[0];
  assert.equal(g1.kpiTargetLeads, 100);
  assert.equal(g1.kpiTargetQL, 50);
  assert.notEqual(g1.status, 'no_target');

  const summary = summarizeCampusKpiAllocation({ kpiTargets, campus: 'CG' });
  assert.equal(summary.official, null);
  assert.equal(summary.allocatedLeads, 110);
  assert.equal(summary.allocatedQualifiedLeads, 55);
  assert.equal(summary.unallocatedLeads, null);
  assert.equal(summary.unallocatedQualifiedLeads, null);
});

test('KPI scope: official campus target requires source ALL (per-source campus rows are not summed into it)', () => {
  const kpiTargets = [
    { campus: 'CG', grade: 'ALL', source: 'LeadAds', targetLeads: 80, targetQualifiedLeads: 40 },
    { campus: 'CG', grade: 'ALL', source: 'Messenger', targetLeads: 20, targetQualifiedLeads: 10 },
  ];
  const res = resolveScopedKpiTargets({ kpiTargets, campus: 'CG' });
  assert.equal(res.hasAnyTarget, false);
  assert.equal(res.targetLeads, 0);

  // An explicit source filter still matches its own row
  const leadAds = resolveScopedKpiTargets({ kpiTargets, campus: 'CG', sourceFilter: 'LeadAds' });
  assert.equal(leadAds.targetLeads, 80);
});

test('KPI allocation: remainder after G1, G6, G10 allocations is the shared target of the remaining grades', () => {
  const kpiTargets: KpiRow[] = [
    CG_OFFICIAL,
    CG_G1,
    CG_G6,
    { campus: 'CG', grade: 'G10', source: 'ALL', targetLeads: 40, targetQualifiedLeads: 20 },
  ];
  const summary = summarizeCampusKpiAllocation({ kpiTargets, campus: 'CG' });
  assert.equal(summary.allocatedLeads, 150);
  assert.equal(summary.allocatedQualifiedLeads, 75);
  assert.equal(summary.unallocatedLeads, 150);
  assert.equal(summary.unallocatedQualifiedLeads, 75);
  assert.deepEqual(summary.remainingGrades, ['G2', 'G3', 'G4', 'G5', 'G7', 'G8', 'G9', 'G11', 'G12']);

  // Over-allocation is reported (warning only); the official target is unchanged
  const over = summarizeCampusKpiAllocation({
    kpiTargets: [...kpiTargets, { campus: 'CG', grade: 'G2', source: 'ALL', targetLeads: 200, targetQualifiedLeads: 10 }],
    campus: 'CG',
  });
  assert.equal(over.overAllocated, true);
  assert.equal(over.unallocatedLeads, -50);
  assert.deepEqual(over.official, { targetLeads: 300, targetQualifiedLeads: 150 });
});

test('Morning Brief: grade allocation progress splits CG actuals into allocated grades + remaining grades', () => {
  const kpiTargets = [CG_OFFICIAL, CG_G1, CG_G6];
  const noGradeLead: BriefCrmLeadInput = { ...CG_G3_LEAD, id: 'kpi_cg_nograde_1', grade: '' };
  const crmLeads = [CG_G1_QUALIFIED_LEAD, CG_G3_LEAD, noGradeLead];

  const cg = runBrief({ kpiTargets, crmLeads, campusFilter: 'CG' }).campusBrief[0];
  const progress = cg.gradeAllocationProgress;
  assert.ok(progress);
  assert.deepEqual(
    progress.rows.map(r => [r.kind, r.label, r.leads, r.targetLeads, r.qualifiedLeads, r.targetQualifiedLeads]),
    [
      ['allocated', 'Khối 1', 1, 100, 1, 50],
      ['allocated', 'Khối 6', 0, 10, 0, 5],
      ['remaining', 'Các khối còn lại', 2, 190, 0, 95],
    ]
  );
  const remaining = progress.rows[2];
  assert.ok(remaining.grades.includes('G3'));
  assert.equal(remaining.grades.includes('G1'), false);
  assert.equal(remaining.grades.includes('G6'), false);
  assert.equal(progress.overAllocated, false);

  // Rows add up to the inclusive campus total
  assert.equal(progress.rows.reduce((s, r) => s + (r.leads ?? 0), 0), cg.leads);
  assert.equal(progress.rows.reduce((s, r) => s + (r.qualifiedLeads ?? 0), 0), cg.qualifiedLeads);
  // Official campus target is unchanged
  assert.equal(cg.kpiTargetLeads, 300);
  assert.equal(cg.kpiTargetQL, 150);
});

test('Morning Brief: grade allocation progress uses N/A for unconfirmed CRM and for remaining target without official target', () => {
  // THT has allocations but no CRM coverage evidence -> actuals N/A, not 0
  const tht = runBrief({
    kpiTargets: [
      { campus: 'THT', grade: 'ALL', source: 'ALL', targetLeads: 200, targetQualifiedLeads: 80 },
      { campus: 'THT', grade: 'G1', source: 'ALL', targetLeads: 50, targetQualifiedLeads: 20 },
    ],
    crmLeads: [],
    campusFilter: 'THT',
  }).campusBrief[0];
  assert.equal(tht.crmCoverage, 'unknown');
  assert.ok(tht.gradeAllocationProgress);
  for (const row of tht.gradeAllocationProgress.rows) {
    assert.equal(row.leads, null);
    assert.equal(row.qualifiedLeads, null);
  }
  assert.equal(tht.gradeAllocationProgress.rows[1].targetLeads, 150);

  // CG allocations without an official target -> remaining target N/A, campus no_target
  const cg = runBrief({ kpiTargets: [CG_G1, CG_G6], crmLeads: [CG_G1_QUALIFIED_LEAD], campusFilter: 'CG' }).campusBrief[0];
  assert.equal(cg.status, 'no_target');
  const remaining = cg.gradeAllocationProgress!.rows.find(r => r.kind === 'remaining')!;
  assert.equal(remaining.targetLeads, null);
  assert.equal(remaining.targetQualifiedLeads, null);
  assert.equal(remaining.leads, 0);
});

test('Morning Brief: grade allocation progress is omitted with a grade/source filter or without allocations', () => {
  const crmLeads = [CG_G1_QUALIFIED_LEAD];
  const withGrade = runBrief({ kpiTargets: [CG_OFFICIAL, CG_G1], crmLeads, campusFilter: 'CG', gradeFilter: 'G1' });
  assert.equal(withGrade.campusBrief[0].gradeAllocationProgress, null);

  const noAllocations = runBrief({ kpiTargets: [CG_OFFICIAL], crmLeads, campusFilter: 'CG' });
  assert.equal(noAllocations.campusBrief[0].gradeAllocationProgress, null);
});
