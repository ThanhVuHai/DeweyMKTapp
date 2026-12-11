/**
 * Fast-testing CTR benchmark — DEW-301.
 * Pure functions (no DB) so they can be unit-tested and reused by the UI.
 *
 * For 1–2 day ad tests on high daily budgets a 3-day CTR trend is meaningless;
 * instead an ad's CTR in the selected period is compared with the rolling 14-day
 * weighted CTR of its own ad account and campaign objective.
 */

/** Below this many impressions in the selected period the ad is still sampling. */
export const MIN_AD_IMPRESSIONS_FOR_BENCHMARK = 1_000;
/** Below this many account impressions in the 14-day window the benchmark falls back. */
export const MIN_ACCOUNT_IMPRESSIONS_FOR_BENCHMARK = 10_000;
/** Fallback benchmark CTR (%) when the account has too little recent delivery. */
export const FALLBACK_BENCHMARK_CTR = 1.5;
export const BENCHMARK_WINDOW_DAYS = 14;

export const CTR_SAMPLING_LABEL = 'Đang lấy mẫu';

export type BenchmarkSource = 'ACCOUNT_OBJECTIVE_14D' | 'FALLBACK';

export interface CtrBenchmark {
  benchmarkCtr: number;
  source: BenchmarkSource;
}

export interface DeliveryTotals {
  clicks: number;
  impressions: number;
}

/** Key for a (account, objective) benchmark group. A missing objective is its own group. */
export function benchmarkKey(adAccountId: string, objective: string | null | undefined): string {
  return `${adAccountId}\u0000${(objective ?? '').trim().toUpperCase()}`;
}

/** Weighted CTR in % (SUM(clicks) / SUM(impressions) * 100); null when there are no impressions. */
export function weightedCtr(totals: DeliveryTotals): number | null {
  if (!totals.impressions || totals.impressions <= 0) return null;
  return (totals.clicks / totals.impressions) * 100;
}

/**
 * Resolve the benchmark for one ad account + objective from 14-day totals.
 * Falls back to 1.5% when the account delivered < 10,000 impressions in the window
 * or the objective group has no impressions at all.
 */
export function resolveCtrBenchmark(params: {
  accountWindowImpressions: number;
  objectiveWindowTotals: DeliveryTotals | undefined;
}): CtrBenchmark {
  if (params.accountWindowImpressions < MIN_ACCOUNT_IMPRESSIONS_FOR_BENCHMARK) {
    return { benchmarkCtr: FALLBACK_BENCHMARK_CTR, source: 'FALLBACK' };
  }
  const ctr = params.objectiveWindowTotals ? weightedCtr(params.objectiveWindowTotals) : null;
  if (ctr === null || ctr <= 0) {
    return { benchmarkCtr: FALLBACK_BENCHMARK_CTR, source: 'FALLBACK' };
  }
  return { benchmarkCtr: ctr, source: 'ACCOUNT_OBJECTIVE_14D' };
}

/**
 * ((adCtr - benchmarkCtr) / benchmarkCtr) * 100, or null while the ad has fewer
 * than 1,000 impressions in the selected period (still sampling).
 */
export function computeCtrVsBenchmark(ad: DeliveryTotals, benchmarkCtr: number): number | null {
  if (ad.impressions < MIN_AD_IMPRESSIONS_FOR_BENCHMARK) return null;
  if (!(benchmarkCtr > 0)) return null;
  const adCtr = (ad.clicks / ad.impressions) * 100;
  return ((adCtr - benchmarkCtr) / benchmarkCtr) * 100;
}

/** Inclusive [start, end] window of `days` calendar days ending on `end`'s day. */
export function benchmarkWindow(end: Date, days = BENCHMARK_WINDOW_DAYS): { start: Date; end: Date } {
  const windowEnd = new Date(end);
  windowEnd.setHours(23, 59, 59, 999);
  const windowStart = new Date(end);
  windowStart.setHours(0, 0, 0, 0);
  windowStart.setDate(windowStart.getDate() - (days - 1));
  return { start: windowStart, end: windowEnd };
}
