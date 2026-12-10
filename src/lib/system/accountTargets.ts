import { prisma } from '@/lib/db';
import { resolveAccountList } from '@/lib/accountScope';

/**
 * Account selection shared by the system diagnostics routes (preflight, migrate).
 *  - No filter: every linked AdAccount whose status is ACTIVE.
 *  - `accountIds` / `accountId` filter (act_..., bare digits or UUID, comma-separated):
 *    exactly those accounts, whatever their status, so a disabled account can still
 *    be diagnosed (it is reported as NOT_ACTIVE rather than silently dropped).
 * Read-only.
 */

export async function loadSystemCheckAccounts(searchParams: URLSearchParams) {
  const raw = searchParams.get('accountIds') ?? searchParams.get('accountId');
  const list = await resolveAccountList(prisma, raw);
  if (list.kind === 'not_found') {
    return { kind: 'not_found' as const, requested: list.requested };
  }

  const accounts = await prisma.adAccount.findMany({
    where: list.kind === 'accounts' ? { id: { in: list.accounts.map(a => a.id) } } : { status: 'ACTIVE' },
    include: { metaConnection: true },
    orderBy: { accountName: 'asc' },
  });

  return {
    kind: 'ok' as const,
    filtered: list.kind === 'accounts',
    accounts,
    unresolved: list.kind === 'accounts' ? list.unresolved : [],
  };
}

export type SystemCheckAccount = Extract<
  Awaited<ReturnType<typeof loadSystemCheckAccounts>>,
  { kind: 'ok' }
>['accounts'][number];

export interface AccountInsightsSnapshot {
  insightsCount: number;
  storedSpend: number;
}

/** One grouped aggregate over InsightsDaily for the given AdAccount UUIDs. */
export async function snapshotAccountInsights(
  adAccountIds: string[]
): Promise<Map<string, AccountInsightsSnapshot>> {
  const snapshot = new Map<string, AccountInsightsSnapshot>();
  for (const id of adAccountIds) snapshot.set(id, { insightsCount: 0, storedSpend: 0 });
  if (adAccountIds.length === 0) return snapshot;

  const rows = await prisma.insightsDaily.groupBy({
    by: ['adAccountId'],
    where: { adAccountId: { in: adAccountIds } },
    _count: { _all: true },
    _sum: { spend: true },
  });
  for (const row of rows) {
    snapshot.set(row.adAccountId, {
      insightsCount: row._count._all,
      storedSpend: Math.round(row._sum.spend ?? 0),
    });
  }
  return snapshot;
}

/** Overall status from per-account readiness. */
export function summarizeAccountStatuses<T extends { status: 'READY' | 'BLOCKED' }>(
  accounts: T[],
  globalBlocked: boolean
): 'READY' | 'PARTIAL' | 'BLOCKED' {
  if (globalBlocked || accounts.length === 0) return 'BLOCKED';
  const ready = accounts.filter(a => a.status === 'READY').length;
  if (ready === accounts.length) return 'READY';
  return ready > 0 ? 'PARTIAL' : 'BLOCKED';
}
