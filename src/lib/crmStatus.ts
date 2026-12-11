/**
 * CRM data state — DEW-303. Pure (client-safe); the DB lookup lives in crmStatusServer.ts.
 *
 *  NO_DATA      : CRM not imported (yet) for this scope: no CrmLead rows / import history
 *                 at all, or Meta leads in the selected period with no CRM leads for it
 *                 (e.g. CRM imported for another month or account only).
 *  IMPORT_ERROR : an actual import failure — the latest CRM_CSV_IMPORT log failed.
 *  CONNECTED    : CRM metrics are trustworthy for the period.
 *
 * Whenever the status is not CONNECTED every CRM-derived metric is null (rendered
 * as N/A, never 0) and lead-quality alerts are suppressed.
 */

export type CrmStatus = 'NO_DATA' | 'IMPORT_ERROR' | 'CONNECTED';

export type CrmStatusReason =
  | 'NO_CRM_HISTORY'
  | 'LATEST_IMPORT_FAILED'
  | 'NO_CRM_LEADS_IN_PERIOD'
  | 'OK';

export const CRM_NO_DATA_LABEL = 'Chưa có dữ liệu CRM';
export const CRM_IMPORT_ERROR_LABEL = 'Lỗi nhập dữ liệu CRM';

export interface CrmStatusInput {
  /** CrmLead rows in the whole table (any date, any account). */
  totalCrmLeads: number;
  /** Latest CRM import log, or null when no import was ever recorded. */
  latestImport: { failed: boolean } | null;
  /** Meta leads (InsightsDaily.leads) in the selected period and filters. */
  metaLeadsInPeriod: number;
  /** CRM leads in the selected period and filters. */
  crmLeadsInPeriod: number;
}

export interface CrmStatusResult {
  status: CrmStatus;
  reason: CrmStatusReason;
}

export function classifyCrmStatus(input: CrmStatusInput): CrmStatusResult {
  const hasHistory = input.latestImport !== null || input.totalCrmLeads > 0;
  if (!hasHistory) return { status: 'NO_DATA', reason: 'NO_CRM_HISTORY' };
  if (input.latestImport?.failed) return { status: 'IMPORT_ERROR', reason: 'LATEST_IMPORT_FAILED' };
  // Missing CRM rows for the period/filters is "not imported yet", not an import error:
  // the error state is reserved for a failed import so the two labels stay distinct.
  if (input.metaLeadsInPeriod > 0 && input.crmLeadsInPeriod === 0) {
    return { status: 'NO_DATA', reason: 'NO_CRM_LEADS_IN_PERIOD' };
  }
  return { status: 'CONNECTED', reason: 'OK' };
}

export function isCrmConnected(status: CrmStatus | null | undefined): status is 'CONNECTED' {
  return status === 'CONNECTED';
}

/** Subtext rendered under N/A for CRM metrics; null when CRM is connected. */
export function crmStatusLabel(status: CrmStatus | null | undefined): string | null {
  if (status === 'NO_DATA') return CRM_NO_DATA_LABEL;
  if (status === 'IMPORT_ERROR') return CRM_IMPORT_ERROR_LABEL;
  return null;
}

/** Returns the value only when CRM is connected, otherwise null (never 0). */
export function crmValue<T>(status: CrmStatus, value: T): T | null {
  return status === 'CONNECTED' ? value : null;
}
