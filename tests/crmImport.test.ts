import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  parseCrmCsv,
  normalizePhone,
  hashNormalizedPhone,
  parseCrmDateInVn,
  importCrmCsvToDb,
} from '../src/lib/crmCsvImport';
import { dedupeCrmCreationLeads, resolveCrmCoverage } from '../src/lib/morningBrief';

test('CRM CSV parser: preserves string IDs/phones, maps Dương Kinh -> HP, keeps blank L, parses VN & ISO dates', () => {
  const csv = [
    'ID,SĐT,Ngày Tạo Lead,Trạng thái Lead,Trạng Thái Qlead,Cơ sở,UTM Campaign,UTM Content,Nguồn cấp 2,Ngày Qlead,Angle,True UTM Content',
    '5438549000491377100,0967298798,01/11/2026,Đang chăm sóc,Qualified Lead,Dương Kinh,camp_1,raw_1,Facebook Leadads,2026-12-02,Cơ sở vật chất,',
  ].join('\n');

  const rows = parseCrmCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].crmId, '5438549000491377100');
  assert.equal(typeof rows[0].crmId, 'string');
  assert.equal(rows[0].campus, 'HP');
  assert.equal(rows[0].source, 'LeadAds');
  assert.equal(rows[0].canonicalUtmContent, '');
  assert.equal(rows[0].leadStatus, 'qualified_lead');
  assert.ok(rows[0].phoneHash.startsWith('sha256_'));
  assert.equal(rows[0].phoneHash.includes('0967298798'), false);

  const vnDate = parseCrmDateInVn('01/11/2026');
  const isoDate = parseCrmDateInVn('2026-12-02');
  assert.ok(vnDate);
  assert.ok(isoDate);
  assert.equal(normalizePhone('+84 967 298 798'), '0967298798');
  assert.equal(hashNormalizedPhone('0967298798'), rows[0].phoneHash);
});

test('CRM CSV import: second batch links previously ID-less lead by unique phone, updates it, and keeps Lead count unchanged', async () => {
  const prisma = new PrismaClient();
  const uniquePhone = '0999888777';
  const phoneHash = hashNormalizedPhone(uniquePhone);

  try {
    await prisma.crmLead.deleteMany({ where: { phoneHash } });

    const batch1 = [
      'ID,SĐT,Ngày Tạo Lead,Trạng thái Lead,Trạng Thái Qlead,Cơ sở,UTM Campaign,UTM Content,Nguồn cấp 2,Ngày Qlead,Angle,True UTM Content',
      `,${uniquePhone},03/11/2026,Đang chăm sóc,Lead,Dương Kinh,camp_hp,raw_hp,Facebook Leadads,,Cơ sở vật chất,`,
    ].join('\n');

    const dryRes = await importCrmCsvToDb(prisma, batch1, { mode: 'dry-run' });
    assert.equal(dryRes.created, 1);
    assert.equal(await prisma.crmLead.count({ where: { phoneHash } }), 0);

    const apply1 = await importCrmCsvToDb(prisma, batch1, { mode: 'apply' });
    assert.equal(apply1.created, 1);
    assert.equal(apply1.updated, 0);
    assert.equal(await prisma.crmLead.count({ where: { phoneHash } }), 1);

    // Retry batch 1 -> 0 created, 0 updated, 1 unchanged
    const retry1 = await importCrmCsvToDb(prisma, batch1, { mode: 'apply' });
    assert.equal(retry1.created, 0);
    assert.equal(retry1.updated, 0);
    assert.equal(retry1.unchanged, 1);

    // Batch 2: previously ID-less lead now receives CRM ID and qualification date Dec 2
    const batch2 = [
      'ID,SĐT,Ngày Tạo Lead,Trạng thái Lead,Trạng Thái Qlead,Cơ sở,UTM Campaign,UTM Content,Nguồn cấp 2,Ngày Qlead,Angle,True UTM Content',
      `5438549000499999999,${uniquePhone},03/11/2026,Show up,Qualified Lead,Dương Kinh,camp_hp,raw_hp,Facebook Leadads,02/12/2026,Cơ sở vật chất,C100`,
    ].join('\n');

    const apply2 = await importCrmCsvToDb(prisma, batch2, { mode: 'apply' });
    assert.equal(apply2.created, 0);
    assert.equal(apply2.updated, 1);
    assert.equal(apply2.review, 0);
    assert.equal(await prisma.crmLead.count({ where: { phoneHash } }), 1);

    const updatedRow = await prisma.crmLead.findFirst({ where: { phoneHash } });
    assert.ok(updatedRow);
    assert.equal(updatedRow.leadStatus, 'qualified_lead');
    assert.equal(updatedRow.contentId, 'C100');
    const raw = JSON.parse(updatedRow.rawJson || '{}');
    assert.equal(raw.crmId, '5438549000499999999');
    assert.ok(raw.qualifiedAt);
  } finally {
    await prisma.crmLead.deleteMany({ where: { phoneHash } });
    await prisma.$disconnect();
  }
});

test('CRM dedup and coverage guard: deduplicates same phone+creationDate and never auto-confirms coverage from sample', () => {
  const deduped = dedupeCrmCreationLeads([
    {
      id: 'a1',
      leadDate: new Date('2026-11-08T12:00:00+07:00'),
      phoneHash: 'sha256_same',
      campus: 'THT',
      grade: 'General',
      source: 'LeadAds',
      leadStatus: 'lead',
    },
    {
      id: 'a2',
      leadDate: new Date('2026-11-08T15:00:00+07:00'),
      phoneHash: 'sha256_same',
      campus: 'THT',
      grade: 'General',
      source: 'LeadAds',
      leadStatus: 'lead',
    },
  ]);
  assert.equal(deduped.length, 1);

  const coverage = resolveCrmCoverage({
    evidenceList: [],
    campus: 'HP',
    start: new Date('2026-11-01T00:00:00+07:00'),
    end: new Date('2026-12-08T23:59:59+07:00'),
  });
  assert.equal(coverage, 'unknown');

  const syntheticCsv = [
    'ID,SĐT,Ngày Tạo Lead,Trạng thái Lead,Trạng Thái Qlead,Cơ sở,UTM Campaign,UTM Content,Nguồn cấp 2,Ngày Qlead,Angle,True UTM Content',
    '5438549000490000001,0901112223,01/12/2026,Đang chăm sóc,Lead,Cầu Giấy,CampA,RawA,Facebook Leadads,,AngleA,CanonA',
    '5438549000490000002,0901112224,02/12/2026,Đang chăm sóc,Qualified Lead,Tây Hồ Tây,CampB,RawB,Facebook Leadads,02/12/2026,AngleB,',
  ].join('\n');
  const parsedFixture = parseCrmCsv(syntheticCsv);
  assert.equal(parsedFixture.length, 2);
});
