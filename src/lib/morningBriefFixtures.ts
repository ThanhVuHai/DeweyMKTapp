import type { PrismaClient } from '@prisma/client';
import { encrypt } from './crypto';
import type {
  BriefAdMappingInput,
  BriefCrmCoverageEvidence,
  BriefCrmLeadInput,
  BriefInsightInput,
  BriefKpiTargetInput,
} from './morningBrief';

export interface SyntheticMorningBriefScenario {
  insights: BriefInsightInput[];
  crmLeads: BriefCrmLeadInput[];
  adMap: Map<string, BriefAdMappingInput>;
  kpiTargets: BriefKpiTargetInput[];
  crmCoverageEvidence: BriefCrmCoverageEvidence[];
}

/**
 * Builds deterministic in-memory synthetic fixtures for unit testing Morning Brief scenarios:
 * - CG: Meeting KPI (includes 1 lead created Nov 30 that qualifies Dec 2)
 * - THT: Missing KPI target (1/40 QL)
 * - HP: 10 Meta Leads with unknown CRM coverage (0 CRM leads)
 * - OP: Confirmed zero QLeads (6 CRM leads, 0 QL)
 */
export function buildMorningBriefTestFixtures(): SyntheticMorningBriefScenario {
  const adMap = new Map<string, BriefAdMappingInput>([
    [
      'ad_cg_1',
      {
        adId: 'ad_cg_1',
        adAccountId: 'acc_1',
        campaignId: 'camp_cg_1',
        campus: 'CG',
        grade: 'G6',
        angle: 'IBOBJECTION',
        hookType: 'QUESTION',
        format: 'VIDEO',
        creator: 'Content Team A',
      },
    ],
    [
      'ad_tht_1',
      {
        adId: 'ad_tht_1',
        adAccountId: 'acc_1',
        campaignId: 'camp_tht_1',
        campus: 'THT',
        grade: 'G1',
        angle: 'TRANSITION',
        hookType: 'STORY',
        format: 'IMAGE',
        creator: 'Content Team A',
      },
    ],
    [
      'ad_hp_1',
      {
        adId: 'ad_hp_1',
        adAccountId: 'acc_1',
        campaignId: 'camp_hp_1',
        campus: 'HP',
        grade: 'G10',
        angle: 'SCHOLARSHIP',
        hookType: 'OFFER',
        format: 'VIDEO',
        creator: 'Content Team B',
      },
    ],
    [
      'ad_op_1',
      {
        adId: 'ad_op_1',
        adAccountId: 'acc_1',
        campaignId: 'camp_op_1',
        campus: 'OP',
        grade: 'G1',
        angle: 'FACILITIES',
        hookType: 'TOUR',
        format: 'CAROUSEL',
        creator: 'Content Team B',
      },
    ],
  ]);

  const insights: BriefInsightInput[] = [
    // Current window: 2026-12-01 .. 2026-12-04
    {
      date: new Date('2026-12-02T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_cg_1',
      campaignName: 'NAMNV_DEWEYCG_LEADADS_TS_011226_IB',
      adId: 'ad_cg_1',
      spend: 2000000,
      impressions: 16000,
      reach: 12000,
      clicks: 320,
      leads: 12,
    },
    {
      date: new Date('2026-12-02T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_tht_1',
      campaignName: 'NAMNV_DEWEYTHT_LEADADS_TS_011226_TRANSITION',
      adId: 'ad_tht_1',
      spend: 3200000,
      impressions: 22000,
      reach: 17000,
      clicks: 240,
      leads: 14,
    },
    {
      date: new Date('2026-12-03T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_hp_1',
      campaignName: 'LINHPT_DEWEYHP_LEADADS_TS_011226_SCHOLARSHIP',
      adId: 'ad_hp_1',
      spend: 2200000,
      impressions: 18000,
      reach: 14000,
      clicks: 270,
      leads: 10,
    },
    {
      date: new Date('2026-12-03T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_op_1',
      campaignName: 'LINHPT_DEWEYOP_LEADADS_TS_011226_FACILITIES',
      adId: 'ad_op_1',
      spend: 1800000,
      impressions: 15000,
      reach: 11000,
      clicks: 180,
      leads: 6,
    },
    // Historical window: 2026-11-27 .. 2026-11-30
    {
      date: new Date('2026-11-29T12:00:00Z'),
      adAccountId: 'acc_1',
      campaignId: 'camp_cg_1',
      campaignName: 'NAMNV_DEWEYCG_LEADADS_TS_011226_IB',
      adId: 'ad_cg_1',
      spend: 1800000,
      impressions: 15000,
      reach: 11000,
      clicks: 290,
      leads: 10,
    },
  ];

  const crmLeads: BriefCrmLeadInput[] = [
    // CG: 10 new CRM leads in Dec (3 qualified by cutoff) + 1 prior-month (Nov 30) lead qualified Dec 2 = 4 period QLs, 30% Lead -> QL
    {
      id: 'crm_cg_nov30',
      leadDate: new Date('2026-11-30T09:00:00Z'),
      updatedAt: new Date('2026-12-02T10:30:00Z'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-12-02T10:30:00.000Z' }),
    },
    ...['crm_cg_1', 'crm_cg_2', 'crm_cg_3'].map((id) => ({
      id,
      leadDate: new Date('2026-12-02T14:00:00Z'),
      updatedAt: new Date('2026-12-03T09:00:00Z'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-12-03T09:00:00.000Z' }),
    })),
    ...['crm_cg_4', 'crm_cg_5', 'crm_cg_6', 'crm_cg_7', 'crm_cg_8', 'crm_cg_9', 'crm_cg_10'].map((id) => ({
      id,
      leadDate: new Date('2026-12-02T15:00:00Z'),
      updatedAt: new Date('2026-12-02T15:00:00Z'),
      adId: 'ad_cg_1',
      campaignId: 'camp_cg_1',
      campus: 'CG',
      grade: 'G6',
      source: 'LeadAds',
      leadStatus: 'lead',
    })),

    // THT: 14 CRM leads, only 1 QL (missing target 40 QL)
    {
      id: 'crm_tht_1',
      leadDate: new Date('2026-12-02T11:00:00Z'),
      updatedAt: new Date('2026-12-03T11:00:00Z'),
      adId: 'ad_tht_1',
      campaignId: 'camp_tht_1',
      campus: 'THT',
      grade: 'G1',
      source: 'LeadAds',
      leadStatus: 'qualified_lead',
      rawJson: JSON.stringify({ qualifiedAt: '2026-12-03T11:00:00.000Z' }),
    },
    ...Array.from({ length: 13 }, (_, idx) => ({
      id: `crm_tht_${idx + 2}`,
      leadDate: new Date('2026-12-02T16:00:00Z'),
      updatedAt: new Date('2026-12-02T16:00:00Z'),
      adId: 'ad_tht_1',
      campaignId: 'camp_tht_1',
      campus: 'THT',
      grade: 'G1',
      source: 'LeadAds',
      leadStatus: idx < 5 ? 'rejected' : 'lead',
    })),

    // HP: ZERO CRM leads -> unknown CRM coverage!

    // OP: 6 CRM leads, ALL non-qualified -> confirmed zero QLeads!
    ...Array.from({ length: 6 }, (_, idx) => ({
      id: `crm_op_${idx + 1}`,
      leadDate: new Date('2026-12-03T13:00:00Z'),
      updatedAt: new Date('2026-12-03T13:00:00Z'),
      adId: 'ad_op_1',
      campaignId: 'camp_op_1',
      campus: 'OP',
      grade: 'G1',
      source: 'LeadAds',
      leadStatus: idx % 2 === 0 ? 'lead' : 'rejected',
    })),
  ];

  // Official monthly campus targets (grade = 'ALL', source = 'ALL').
  const kpiTargets: BriefKpiTargetInput[] = [
    { campus: 'CG', grade: 'ALL', source: 'ALL', targetQualifiedLeads: 20 },
    { campus: 'THT', grade: 'ALL', source: 'ALL', targetQualifiedLeads: 40 },
    { campus: 'HP', grade: 'ALL', source: 'ALL', targetQualifiedLeads: 30 },
    { campus: 'OP', grade: 'ALL', source: 'ALL', targetQualifiedLeads: 20 },
  ];

  const crmCoverageEvidence: BriefCrmCoverageEvidence[] = [
    {
      campus: 'CG',
      source: 'LeadAds',
      dateFrom: new Date('2026-11-25T00:00:00.000Z'),
      dateTo: new Date('2026-12-04T23:59:59.999Z'),
      status: 'confirmed',
      note: 'Synthetic completed CRM import for CG',
    },
    {
      campus: 'THT',
      source: 'LeadAds',
      dateFrom: new Date('2026-11-25T00:00:00.000Z'),
      dateTo: new Date('2026-12-04T23:59:59.999Z'),
      status: 'confirmed',
      note: 'Synthetic completed CRM import for THT',
    },
    {
      campus: 'OP',
      source: 'LeadAds',
      dateFrom: new Date('2026-11-25T00:00:00.000Z'),
      dateTo: new Date('2026-12-04T23:59:59.999Z'),
      status: 'confirmed',
      note: 'Synthetic completed CRM import for OP (0 QLs confirmed)',
    },
    // HP intentionally has NO coverage evidence -> defaults to 'unknown'
  ];

  return { insights, crmLeads, adMap, kpiTargets, crmCoverageEvidence };
}

/**
 * Seeds the disposable local PostgreSQL database with deterministic Morning Brief MVP fixtures
 * across two AdAccounts (for account switching) and Dec 2026 reporting dates.
 */
export async function seedMorningBriefFixtures(prisma: PrismaClient) {
  await prisma.syncLog.deleteMany({ where: { eventType: 'CRM_COVERAGE_EVIDENCE' } });
  await prisma.auditLog.deleteMany({});
  await prisma.recommendation.deleteMany({});
  await prisma.crmLead.deleteMany({});
  await prisma.kpiTarget.deleteMany({});
  await prisma.contentMapping.deleteMany({});
  await prisma.insightsDaily.deleteMany({});
  await prisma.creative.deleteMany({});
  await prisma.ad.deleteMany({});
  await prisma.adSet.deleteMany({});
  await prisma.campaign.deleteMany({});
  await prisma.adAccount.deleteMany({});
  await prisma.syncJob.deleteMany({});
  await prisma.metaConnection.deleteMany({});
  await prisma.user.deleteMany({});

  const adminUser = await prisma.user.create({
    data: {
      name: 'Dewey Admin',
      email: 'admin@dewey.edu.vn',
      passwordHash: 'admin123',
      role: 'admin',
    },
  });

  const connection = await prisma.metaConnection.create({
    data: {
      userId: adminUser.id,
      connectionName: 'Dewey Morning Brief Demo Connection',
      graphApiVersion: 'v25.0',
      encryptedAccessToken: encrypt('EAABwXyzFakeTokenForDemoPurpose123456'),
      status: 'connected',
      syncStartDate: new Date('2026-11-25'),
      syncFrequency: 'Daily',
      lastTestedAt: new Date('2026-12-04T07:00:00Z'),
      lastSyncAt: new Date('2026-12-04T07:05:00Z'),
    },
  });

  const mainAccount = await prisma.adAccount.create({
    data: {
      metaConnectionId: connection.id,
      accountId: 'act_2938472948',
      accountName: 'Dewey Main — Morning Brief',
      currency: 'VND',
      timezoneName: 'Asia/Ho_Chi_Minh',
      status: 'ACTIVE',
    },
  });

  const secondaryAccount = await prisma.adAccount.create({
    data: {
      metaConnectionId: connection.id,
      accountId: 'act_9988776655',
      accountName: 'Dewey Secondary — Account Switch',
      currency: 'VND',
      timezoneName: 'Asia/Ho_Chi_Minh',
      status: 'ACTIVE',
    },
  });

  const createAdUnit = async (opts: {
    adAccountDbId: string;
    campaignId: string;
    campaignName: string;
    adsetId: string;
    adId: string;
    campus: string;
    grade: string;
    angle: string;
    hookType: string;
    format: string;
    contentId: string;
  }) => {
    const campaign = await prisma.campaign.create({
      data: {
        adAccountId: opts.adAccountDbId,
        campaignId: opts.campaignId,
        campaignName: opts.campaignName,
        objective: 'LEADS',
        status: 'ACTIVE',
        effectiveStatus: 'ACTIVE',
        dailyBudget: 1000000,
      },
    });
    const adset = await prisma.adSet.create({
      data: {
        adAccountId: opts.adAccountDbId,
        campaignId: campaign.id,
        adsetId: opts.adsetId,
        adsetName: `AS_${opts.campus}_${opts.grade}`,
        status: 'ACTIVE',
        effectiveStatus: 'ACTIVE',
      },
    });
    const ad = await prisma.ad.create({
      data: {
        adAccountId: opts.adAccountDbId,
        campaignId: campaign.id,
        adsetId: adset.id,
        adId: opts.adId,
        adName: `${opts.contentId}_${opts.angle}`,
        status: 'ACTIVE',
        effectiveStatus: 'ACTIVE',
      },
    });
    await prisma.contentMapping.create({
      data: {
        adId: ad.id,
        contentId: opts.contentId,
        campus: opts.campus,
        grade: opts.grade,
        funnelStage: 'MOFU',
        campaignTheme: 'Tuyển sinh 2026-2027',
        angle: opts.angle,
        hookType: opts.hookType,
        format: opts.format,
        creator: 'Content Team A',
        contentStatus: 'testing',
      },
    });
  };

  await createAdUnit({
    adAccountDbId: mainAccount.id,
    campaignId: 'camp_cg_1',
    campaignName: 'NAMNV_DEWEYCG_LEADADS_TS_011226_IB',
    adsetId: 'as_cg_1',
    adId: 'ad_cg_1',
    campus: 'CG',
    grade: 'G6',
    angle: 'IBOBJECTION',
    hookType: 'QUESTION',
    format: 'VIDEO',
    contentId: 'C012',
  });
  await createAdUnit({
    adAccountDbId: mainAccount.id,
    campaignId: 'camp_tht_1',
    campaignName: 'NAMNV_DEWEYTHT_LEADADS_TS_011226_TRANSITION',
    adsetId: 'as_tht_1',
    adId: 'ad_tht_1',
    campus: 'THT',
    grade: 'G1',
    angle: 'TRANSITION',
    hookType: 'STORY',
    format: 'IMAGE',
    contentId: 'C034',
  });
  await createAdUnit({
    adAccountDbId: mainAccount.id,
    campaignId: 'camp_hp_1',
    campaignName: 'LINHPT_DEWEYHP_LEADADS_TS_011226_SCHOLARSHIP',
    adsetId: 'as_hp_1',
    adId: 'ad_hp_1',
    campus: 'HP',
    grade: 'G10',
    angle: 'SCHOLARSHIP',
    hookType: 'OFFER',
    format: 'VIDEO',
    contentId: 'C087',
  });
  await createAdUnit({
    adAccountDbId: mainAccount.id,
    campaignId: 'camp_op_1',
    campaignName: 'LINHPT_DEWEYOP_LEADADS_TS_011226_FACILITIES',
    adsetId: 'as_op_1',
    adId: 'ad_op_1',
    campus: 'OP',
    grade: 'G1',
    angle: 'FACILITIES',
    hookType: 'TOUR',
    format: 'CAROUSEL',
    contentId: 'C015',
  });

  // Secondary account ad unit for account switching verification
  await createAdUnit({
    adAccountDbId: secondaryAccount.id,
    campaignId: 'camp_sec_cg_1',
    campaignName: 'MINH_DEWEYCG_LEADADS_TS_011226_MASTER',
    adsetId: 'as_sec_cg_1',
    adId: 'ad_sec_cg_1',
    campus: 'CG',
    grade: 'G6',
    angle: 'MASTERY',
    hookType: 'STORY',
    format: 'VIDEO',
    contentId: 'C099',
  });

  const scenario = buildMorningBriefTestFixtures();

  for (const kpi of scenario.kpiTargets) {
    await prisma.kpiTarget.create({
      data: {
        month: 12,
        year: 2026,
        campus: kpi.campus,
        grade: kpi.grade,
        source: kpi.source,
        targetLeads: kpi.targetQualifiedLeads * 3,
        targetQualifiedLeads: kpi.targetQualifiedLeads,
        targetWl: Math.round(kpi.targetQualifiedLeads * 0.4),
        targetEnrollments: Math.round(kpi.targetQualifiedLeads * 0.2),
        monthlyBudget: 25000000,
      },
    });
  }

  for (const ins of scenario.insights) {
    const adAccountDbId = ins.adAccountId === 'acc_1' ? mainAccount.id : secondaryAccount.id;
    await prisma.insightsDaily.create({
      data: {
        date: ins.date,
        adAccountId: adAccountDbId,
        campaignId: ins.campaignId,
        campaignName: ins.campaignName,
        adsetId: `as_${ins.adId}`,
        adsetName: `AS_${ins.adId}`,
        adId: ins.adId,
        adName: ins.adId,
        level: 'ad',
        spend: ins.spend,
        impressions: ins.impressions,
        reach: ins.reach,
        clicks: ins.clicks,
        ctr: (ins.clicks / ins.impressions) * 100,
        cpc: ins.spend / ins.clicks,
        cpm: (ins.spend / ins.impressions) * 1000,
        leads: ins.leads,
        costPerLead: ins.leads > 0 ? ins.spend / ins.leads : 0,
      },
    });
  }

  // Secondary account insight
  await prisma.insightsDaily.create({
    data: {
      date: new Date('2026-12-03T12:00:00Z'),
      adAccountId: secondaryAccount.id,
      campaignId: 'camp_sec_cg_1',
      campaignName: 'MINH_DEWEYCG_LEADADS_TS_011226_MASTER',
      adsetId: 'as_sec_cg_1',
      adsetName: 'AS_sec_cg_1',
      adId: 'ad_sec_cg_1',
      adName: 'C099_MASTERY',
      level: 'ad',
      spend: 1500000,
      impressions: 12000,
      reach: 9500,
      clicks: 240,
      ctr: 2.0,
      cpc: 6250,
      cpm: 125000,
      leads: 8,
      costPerLead: 187500,
    },
  });

  for (const lead of scenario.crmLeads) {
    await prisma.crmLead.create({
      data: {
        leadDate: lead.leadDate,
        updatedAt: lead.updatedAt ?? lead.leadDate,
        phoneHash: `098***${lead.id.slice(-4)}`,
        emailHash: `${lead.id}@demo.dewey.edu.vn`,
        source: lead.source,
        campaignId: lead.campaignId ?? null,
        adId: lead.adId ?? null,
        campus: lead.campus,
        grade: lead.grade,
        leadStatus: lead.leadStatus,
        rawJson: lead.rawJson ?? null,
      },
    });
  }

  // Secondary account CRM leads (5 QL out of 8)
  for (let i = 0; i < 8; i++) {
    await prisma.crmLead.create({
      data: {
        leadDate: new Date('2026-12-03T14:00:00Z'),
        updatedAt: new Date('2026-12-03T15:00:00Z'),
        phoneHash: `091***000${i}`,
        emailHash: `sec_cg_${i}@demo.dewey.edu.vn`,
        source: 'LeadAds',
        campaignId: 'camp_sec_cg_1',
        adId: 'ad_sec_cg_1',
        campus: 'CG',
        grade: 'G6',
        leadStatus: i < 5 ? 'qualified_lead' : 'lead',
        rawJson: i < 5 ? JSON.stringify({ qualifiedAt: '2026-12-03T15:00:00.000Z' }) : null,
      },
    });
  }

  // Explicit CRM coverage evidence records (SyncLog) for mainAccount (CG, THT, OP confirmed; HP absent -> unknown)
  // and secondaryAccount (CG confirmed)
  const evidenceDateFrom = new Date('2026-11-25T00:00:00.000Z');
  const evidenceDateTo = new Date('2026-12-04T23:59:59.999Z');
  for (const ev of [
    { adAccountId: mainAccount.id, campus: 'CG', status: 'confirmed' },
    { adAccountId: mainAccount.id, campus: 'THT', status: 'confirmed' },
    { adAccountId: mainAccount.id, campus: 'OP', status: 'confirmed' },
    { adAccountId: secondaryAccount.id, campus: 'CG', status: 'confirmed' },
  ]) {
    await prisma.syncLog.create({
      data: {
        severity: 'INFO',
        module: 'SYSTEM',
        eventType: 'CRM_COVERAGE_EVIDENCE',
        message: `Synthetic CRM import evidence for ${ev.campus}: ${ev.status}`,
        adAccountId: ev.adAccountId,
        reportingDateFrom: evidenceDateFrom,
        reportingDateTo: evidenceDateTo,
        sanitizedMeta: {
          campus: ev.campus,
          source: 'LeadAds',
          status: ev.status,
        },
      },
    });
  }
}
