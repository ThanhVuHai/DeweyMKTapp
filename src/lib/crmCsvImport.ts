import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { getVnCalendarParts } from './morningBrief';

export interface ParsedCrmCsvRow {
  rowNumber: number;
  crmId: string | null;
  phoneHash: string;
  leadDate: Date;
  detailStatus: string;
  qleadStatus: string;
  leadStatus: string;
  campus: string;
  utmCampaign: string;
  rawUtmContent: string;
  sourceDetail: string;
  source: string;
  qualifiedAt: Date | null;
  missingQualificationDate: boolean;
  angle: string;
  canonicalUtmContent: string;
  reconciledUtmContent: string;
}

export interface CrmImportReviewItem {
  rowNumber: number;
  crmId: string | null;
  phoneHash: string;
  campus: string;
  reason: string;
}

export interface CrmImportSummary {
  mode: 'dry-run' | 'apply';
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  review: number;
  missingQualificationDateCount: number;
  reviewItems: CrmImportReviewItem[];
  campusPeriodTotals: Array<{
    campus: string;
    period: string;
    crmLeads: number;
    periodQls: number;
    priorMonthOriginQls: number;
  }>;
}

/**
 * Normalizes a phone number string without logging or exposing raw PII.
 * Converts Vietnamese +84/84 prefixes to leading 0; preserves international numbers with +.
 */
export function normalizePhone(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84') && digits.length >= 11) {
    return '0' + digits.slice(2);
  }
  if (hasPlus) {
    return '+' + digits;
  }
  return digits;
}

export function hashNormalizedPhone(normalizedPhone: string): string {
  if (!normalizedPhone) return 'sha256_empty';
  const digest = crypto.createHash('sha256').update(normalizedPhone).digest('hex');
  return `sha256_${digest.slice(0, 24)}`;
}

export function mapCampusName(rawCampus: string): string {
  const c = (rawCampus || '').trim().toLowerCase();
  if (c === 'cầu giấy' || c === 'cg') return 'CG';
  if (c === 'tây hồ tây' || c === 'tht') return 'THT';
  if (c === 'ocean park' || c === 'op') return 'OP';
  if (c === 'dương kinh' || c === 'hải phòng' || c === 'hp') return 'HP';
  return rawCampus.trim() || 'UNMAPPED';
}

export function mapSourceDetail(rawSource: string): string {
  const s = (rawSource || '').trim().toLowerCase();
  if (s.includes('leadads') || s.includes('lead ads')) return 'LeadAds';
  if (s.includes('messenger')) return 'Messenger';
  if (s.includes('conversion')) return 'Conversion';
  return rawSource.trim() || 'Other';
}

export function mapLeadStatus(qleadStatus: string, detailStatus: string): string {
  const q = (qleadStatus || '').trim().toLowerCase();
  if (q === 'qualified lead' || q === 'qualified_lead') return 'qualified_lead';
  const d = (detailStatus || '').trim().toLowerCase();
  if (d === 'từ chối' || d === 'sai thông tin' || d === 'không có nhu cầu') return 'rejected';
  return 'lead';
}

function makeVnDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return null;
  }
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T12:00:00.000+07:00`;
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return null;
  const parts = getVnCalendarParts(dt);
  if (parts.year !== year || parts.month !== month || parts.day !== day) return null;
  return dt;
}

/**
 * Parses Vietnamese DD/MM/YYYY and ISO dates in Asia/Ho_Chi_Minh.
 * For qualification dates (when referenceLeadDate is supplied), handles mixed-locale
 * exports where month/day were swapped (e.g. 11/26/2026 or 11/03/2026 < leadDate 03/11/2026).
 */
export function parseCrmDateInVn(
  raw: string,
  options?: { referenceLeadDate?: Date }
): Date | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  // ISO format YYYY-MM-DD or full ISO timestamp
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const dt = trimmed.length === 10
      ? new Date(`${trimmed}T12:00:00.000+07:00`)
      : new Date(trimmed);
    return isNaN(dt.getTime()) ? null : dt;
  }

  // Slash format DD/MM/YYYY or DD/MM/YY (or MM/DD/YYYY fallback)
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!match) return null;
  const first = Number(match[1]);
  const second = Number(match[2]);
  const rawYear = Number(match[3]);
  const year = match[3].length === 2 ? 2000 + rawYear : rawYear;

  const dmy = makeVnDate(year, second, first);
  const mdy = makeVnDate(year, first, second);

  if (!dmy && mdy) return mdy;
  if (dmy && options?.referenceLeadDate && mdy) {
    const refParts = getVnCalendarParts(options.referenceLeadDate);
    const dmyParts = getVnCalendarParts(dmy);
    const mdyParts = getVnCalendarParts(mdy);
    if (dmyParts.dateStr < refParts.dateStr && mdyParts.dateStr >= refParts.dateStr) {
      return mdy;
    }
  }
  return dmy;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export function parseCrmCsv(csvText: string): ParsedCrmCsvRow[] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const idx = (name: string) => headers.findIndex((h) => h === name);

  const colId = idx('ID');
  const colPhone = idx('SĐT');
  const colLeadDate = idx('Ngày Tạo Lead');
  const colDetailStatus = idx('Trạng thái Lead');
  const colQleadStatus = idx('Trạng Thái Qlead');
  const colCampus = idx('Cơ sở');
  const colUtmCampaign = idx('UTM Campaign');
  const colUtmContent = idx('UTM Content');
  const colSourceDetail = idx('Nguồn cấp 2');
  const colQualDate = idx('Ngày Qlead');
  const colAngle = idx('Angle');
  const colCanonicalUtm = idx('True UTM Content');
  const colReconciledUtm = idx('UTM Content đối soát');

  const rows: ParsedCrmCsvRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const get = (c: number) => (c >= 0 && c < cols.length ? cols[c].trim() : '');

    const crmId = get(colId) || null;
    const normalizedPhone = normalizePhone(get(colPhone));
    const phoneHash = hashNormalizedPhone(normalizedPhone);
    const leadDate = parseCrmDateInVn(get(colLeadDate));
    if (!leadDate) continue;

    const detailStatus = get(colDetailStatus);
    const qleadStatus = get(colQleadStatus);
    const leadStatus = mapLeadStatus(qleadStatus, detailStatus);
    const campus = mapCampusName(get(colCampus));
    const sourceDetail = get(colSourceDetail);
    const source = mapSourceDetail(sourceDetail);
    const qualifiedAt = parseCrmDateInVn(get(colQualDate), { referenceLeadDate: leadDate });
    const missingQualificationDate = leadStatus === 'qualified_lead' && qualifiedAt === null;

    rows.push({
      rowNumber: i + 1,
      crmId,
      phoneHash,
      leadDate,
      detailStatus,
      qleadStatus,
      leadStatus,
      campus,
      utmCampaign: get(colUtmCampaign),
      rawUtmContent: get(colUtmContent),
      sourceDetail,
      source,
      qualifiedAt,
      missingQualificationDate,
      angle: get(colAngle),
      canonicalUtmContent: get(colCanonicalUtm),
      reconciledUtmContent: get(colReconciledUtm),
    });
  }

  return rows;
}

function buildRowRawJson(row: ParsedCrmCsvRow): string {
  return JSON.stringify({
    crmId: row.crmId,
    detailStatus: row.detailStatus,
    qleadStatus: row.qleadStatus,
    utmCampaign: row.utmCampaign || null,
    rawUtmContent: row.rawUtmContent || null,
    sourceDetail: row.sourceDetail || null,
    qualifiedAt: row.qualifiedAt ? row.qualifiedAt.toISOString() : null,
    missingQualificationDate: row.missingQualificationDate,
    angle: row.angle || null,
    canonicalUtmContent: row.canonicalUtmContent,
    reconciledUtmContent: row.reconciledUtmContent || null,
    importSource: 'crm_csv',
  });
}

function extractCrmId(rawJson: string | null): string | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as { crmId?: string | null };
    return parsed.crmId || null;
  } catch {
    return null;
  }
}

/**
 * Imports a CRM CSV export. In apply mode every run is recorded as a
 * CRM_CSV_IMPORT SyncLog entry: INFO/WARN on success, ERROR (status FAILED) on
 * failure, so dashboards can tell "CRM never configured" (NO_DATA) from
 * "latest import failed" (IMPORT_ERROR).
 */
export async function importCrmCsvToDb(
  prisma: PrismaClient,
  csvText: string,
  options: { mode: 'dry-run' | 'apply'; markCoverageConfirmed?: boolean }
): Promise<CrmImportSummary> {
  try {
    return await importCrmCsvToDbInner(prisma, csvText, options);
  } catch (error: unknown) {
    if (options.mode === 'apply') {
      await recordCrmImportFailure(prisma, error);
    }
    throw error;
  }
}

/** Records a failed CRM import. Only the error class and a truncated message are kept (no row data / PII). */
export async function recordCrmImportFailure(prisma: PrismaClient, error: unknown): Promise<void> {
  const errorName = error instanceof Error ? error.name : 'Error';
  const errorMessage = (error instanceof Error ? error.message : String(error)).slice(0, 300);
  try {
    await prisma.syncLog.create({
      data: {
        severity: 'ERROR',
        module: 'SYSTEM',
        eventType: 'CRM_CSV_IMPORT',
        message: `CRM CSV import failed: ${errorName}`,
        sanitizedMeta: { status: 'FAILED', errorName, errorMessage },
      },
    });
  } catch {
    // Logging must never mask the original import error.
  }
}

async function importCrmCsvToDbInner(
  prisma: PrismaClient,
  csvText: string,
  options: { mode: 'dry-run' | 'apply'; markCoverageConfirmed?: boolean }
): Promise<CrmImportSummary> {
  const rows = parseCrmCsv(csvText);
  const existing = await prisma.crmLead.findMany({
    select: {
      id: true,
      leadDate: true,
      phoneHash: true,
      emailHash: true,
      source: true,
      contentId: true,
      campus: true,
      grade: true,
      leadStatus: true,
      rejectReason: true,
      rawJson: true,
    },
  });

  type ExistingRow = (typeof existing)[number];
  const byCrmId = new Map<string, ExistingRow[]>();
  const byPhoneHash = new Map<string, ExistingRow[]>();

  for (const ex of existing) {
    const crmId = extractCrmId(ex.rawJson);
    if (crmId) {
      const list = byCrmId.get(crmId) || [];
      list.push(ex);
      byCrmId.set(crmId, list);
    }
    if (ex.phoneHash) {
      const list = byPhoneHash.get(ex.phoneHash) || [];
      list.push(ex);
      byPhoneHash.set(ex.phoneHash, list);
    }
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let review = 0;
  let missingQualificationDateCount = 0;
  const reviewItems: CrmImportReviewItem[] = [];
  const seenBatchCrmIds = new Set<string>();

  for (const row of rows) {
    if (row.missingQualificationDate) missingQualificationDateCount++;

    if (row.crmId) {
      if (seenBatchCrmIds.has(row.crmId)) {
        review++;
        reviewItems.push({
          rowNumber: row.rowNumber,
          crmId: row.crmId,
          phoneHash: row.phoneHash,
          campus: row.campus,
          reason: 'Duplicate CRM ID within import batch',
        });
        continue;
      }
      seenBatchCrmIds.add(row.crmId);
    }

    let matched: ExistingRow | null = null;
    let conflictReason: string | null = null;

    if (row.crmId) {
      const idMatches = byCrmId.get(row.crmId) || [];
      if (idMatches.length > 1) {
        conflictReason = 'Multiple existing records share the same CRM ID';
      } else if (idMatches.length === 1) {
        matched = idMatches[0];
      } else {
        // Newly supplied CRM ID: link by normalized phone only when unique & consistent
        const phoneMatches = byPhoneHash.get(row.phoneHash) || [];
        if (phoneMatches.length > 1) {
          conflictReason = 'Multiple existing records share normalized phone; cannot uniquely link new CRM ID';
        } else if (phoneMatches.length === 1) {
          const candidate = phoneMatches[0];
          const existingCrmId = extractCrmId(candidate.rawJson);
          if (existingCrmId && existingCrmId !== row.crmId) {
            conflictReason = 'Normalized phone matches record with a different CRM ID';
          } else if (candidate.campus !== row.campus) {
            conflictReason = 'Normalized phone matches record with a different campus';
          } else {
            matched = candidate;
          }
        }
      }
    } else {
      // Missing CRM ID: link by normalized phone only when unique & consistent
      const phoneMatches = byPhoneHash.get(row.phoneHash) || [];
      if (phoneMatches.length > 1) {
        conflictReason = 'ID-less row matches multiple existing records by normalized phone';
      } else if (phoneMatches.length === 1) {
        const candidate = phoneMatches[0];
        if (candidate.campus !== row.campus) {
          conflictReason = 'ID-less row phone matches record with a different campus';
        } else {
          matched = candidate;
        }
      }
    }

    if (conflictReason) {
      review++;
      reviewItems.push({
        rowNumber: row.rowNumber,
        crmId: row.crmId,
        phoneHash: row.phoneHash,
        campus: row.campus,
        reason: conflictReason,
      });
      continue;
    }

    const nextRawJson = buildRowRawJson(row);
    const nextContentId = row.canonicalUtmContent ? row.canonicalUtmContent : null;
    const nextRejectReason = row.leadStatus === 'rejected' ? row.detailStatus : null;

    if (matched) {
      const isSame =
        matched.leadDate.getTime() === row.leadDate.getTime() &&
        matched.phoneHash === row.phoneHash &&
        matched.source === row.source &&
        matched.campus === row.campus &&
        matched.leadStatus === row.leadStatus &&
        (matched.contentId ?? null) === nextContentId &&
        (matched.rejectReason ?? null) === nextRejectReason &&
        matched.rawJson === nextRawJson;

      if (isSame) {
        unchanged++;
      } else {
        updated++;
        if (options.mode === 'apply') {
          await prisma.crmLead.update({
            where: { id: matched.id },
            data: {
              leadDate: row.leadDate,
              phoneHash: row.phoneHash,
              source: row.source,
              contentId: nextContentId,
              campus: row.campus,
              leadStatus: row.leadStatus,
              rejectReason: nextRejectReason,
              rawJson: nextRawJson,
            },
          });
        }
        // Keep in-memory index consistent
        matched.rawJson = nextRawJson;
        if (row.crmId && !byCrmId.has(row.crmId)) {
          byCrmId.set(row.crmId, [matched]);
        }
      }
    } else {
      created++;
      const newEmailHash = row.crmId
        ? `crm_${row.crmId}@import.local`
        : `${row.phoneHash}_${getVnCalendarParts(row.leadDate).dateStr}@import.local`;
      if (options.mode === 'apply') {
        const createdRow = await prisma.crmLead.create({
          data: {
            leadDate: row.leadDate,
            phoneHash: row.phoneHash,
            emailHash: newEmailHash,
            source: row.source,
            contentId: nextContentId,
            campus: row.campus,
            grade: 'General',
            leadStatus: row.leadStatus,
            rejectReason: nextRejectReason,
            rawJson: nextRawJson,
          },
        });
        if (row.crmId) byCrmId.set(row.crmId, [createdRow]);
        const pList = byPhoneHash.get(row.phoneHash) || [];
        pList.push(createdRow);
        byPhoneHash.set(row.phoneHash, pList);
      } else {
        const syntheticExisting: ExistingRow = {
          id: `dry_${row.rowNumber}`,
          leadDate: row.leadDate,
          phoneHash: row.phoneHash,
          emailHash: newEmailHash,
          source: row.source,
          contentId: nextContentId,
          campus: row.campus,
          grade: 'General',
          leadStatus: row.leadStatus,
          rejectReason: nextRejectReason,
          rawJson: nextRawJson,
        };
        if (row.crmId) byCrmId.set(row.crmId, [syntheticExisting]);
        const pList = byPhoneHash.get(row.phoneHash) || [];
        pList.push(syntheticExisting);
        byPhoneHash.set(row.phoneHash, pList);
      }
    }
  }

  // Compute deduplicated Lead & period QL totals by campus and month (YYYY-MM)
  const leadSetByCampusPeriod = new Map<string, Set<string>>();
  const qlCountByCampusPeriod = new Map<string, number>();
  const priorOriginQlByCampusPeriod = new Map<string, number>();

  for (const row of rows) {
    const cParts = getVnCalendarParts(row.leadDate);
    const cPeriod = `${cParts.year}-${String(cParts.month).padStart(2, '0')}`;
    const cKey = `${row.campus}__${cPeriod}`;
    if (!leadSetByCampusPeriod.has(cKey)) leadSetByCampusPeriod.set(cKey, new Set());
    leadSetByCampusPeriod.get(cKey)!.add(`${row.phoneHash}__${cParts.dateStr}`);

    if (row.leadStatus === 'qualified_lead' && row.qualifiedAt) {
      const qParts = getVnCalendarParts(row.qualifiedAt);
      const qPeriod = `${qParts.year}-${String(qParts.month).padStart(2, '0')}`;
      const qKey = `${row.campus}__${qPeriod}`;
      qlCountByCampusPeriod.set(qKey, (qlCountByCampusPeriod.get(qKey) || 0) + 1);
      if (cPeriod !== qPeriod) {
        priorOriginQlByCampusPeriod.set(qKey, (priorOriginQlByCampusPeriod.get(qKey) || 0) + 1);
      }
    }
  }

  const allKeys = Array.from(
    new Set([...leadSetByCampusPeriod.keys(), ...qlCountByCampusPeriod.keys()])
  ).sort();
  const campusPeriodTotals = allKeys.map((key) => {
    const [campus, period] = key.split('__');
    return {
      campus,
      period,
      crmLeads: leadSetByCampusPeriod.get(key)?.size || 0,
      periodQls: qlCountByCampusPeriod.get(key) || 0,
      priorMonthOriginQls: priorOriginQlByCampusPeriod.get(key) || 0,
    };
  });

  if (options.mode === 'apply') {
    // Persist distinct pending review items idempotently (keyed by correlationId)
    for (const item of reviewItems) {
      const dedupeKey = crypto
        .createHash('sha256')
        .update(`${item.crmId || 'no_id'}__${item.phoneHash}__${item.reason}`)
        .digest('hex')
        .slice(0, 24);
      const existingReview = await prisma.syncLog.findFirst({
        where: { eventType: 'CRM_IMPORT_REVIEW', correlationId: dedupeKey },
        select: { id: true },
      });
      if (!existingReview) {
        await prisma.syncLog.create({
          data: {
            severity: 'WARN',
            module: 'SYSTEM',
            eventType: 'CRM_IMPORT_REVIEW',
            correlationId: dedupeKey,
            message: `Pending CRM review (row ${item.rowNumber}, campus ${item.campus}): ${item.reason}`,
            sanitizedMeta: {
              rowNumber: item.rowNumber,
              crmId: item.crmId,
              phoneHash: item.phoneHash,
              campus: item.campus,
              reason: item.reason,
              status: 'pending_review',
            },
          },
        });
      }
    }

    await prisma.syncLog.create({
      data: {
        severity: review > 0 ? 'WARN' : 'INFO',
        module: 'SYSTEM',
        eventType: 'CRM_CSV_IMPORT',
        message: `CRM CSV import applied: created=${created}, updated=${updated}, unchanged=${unchanged}, review=${review}`,
        recordCount: rows.length,
        sanitizedMeta: {
          status: 'SUCCEEDED',
          created,
          updated,
          unchanged,
          review,
          missingQualificationDateCount,
          markCoverageConfirmed: Boolean(options.markCoverageConfirmed),
        },
      },
    });
  }

  return {
    mode: options.mode,
    totalRows: rows.length,
    created,
    updated,
    unchanged,
    review,
    missingQualificationDateCount,
    reviewItems,
    campusPeriodTotals,
  };
}
