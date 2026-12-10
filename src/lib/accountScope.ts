/**
 * Ad account scoping shared by dashboard APIs.
 *
 * The UI account filter sends Meta account IDs (e.g. `act_123`), while InsightsDaily,
 * Campaign, AdSet and Ad store the internal AdAccount UUID in `adAccountId`.
 * Every dashboard route must resolve the filter through here instead of comparing
 * raw query values to `adAccountId`.
 *
 * Accepted filter values (`?accountIds=` or legacy `?accountId=`):
 * - empty or `ALL`                 → all accounts
 * - one or more comma-separated IDs → Meta IDs (`act_123` / `123`) or internal UUIDs
 */

export const ALL_ACCOUNTS_TOKEN = 'ALL';
/** Upper bound on IDs accepted in one filter, to keep queries bounded. */
export const MAX_ACCOUNT_IDS = 50;

export type AdAccountScope =
  | { kind: 'all' }
  | {
      kind: 'accounts';
      /** Internal AdAccount.id values (UUID) — match `adAccountId` columns. */
      adAccountIds: string[];
      /** Meta account IDs (act_...) of the resolved accounts, same order as adAccountIds. */
      metaAccountIds: string[];
      /** Meta IDs of the accounts' structure, used to scope CRM leads and recommendations. */
      campaignIds: Set<string>;
      adsetIds: Set<string>;
      adIds: Set<string>;
      /** Requested IDs that were malformed or not found (ignored). */
      unresolved: string[];
    }
  /** Every requested ID was malformed or unknown: matches nothing (never falls back to all). */
  | { kind: 'not_found'; requested: string[] };

/** Minimal Prisma surface needed to resolve a scope (keeps the helper unit-testable). */
export interface AccountScopeDb {
  adAccount: {
    findMany(args: {
      where: { OR: Array<{ id: { in: string[] } } | { accountId: { in: string[] } }> };
      select: { id: true; accountId: true };
    }): Promise<Array<{ id: string; accountId: string }>>;
  };
  campaign: {
    findMany(args: {
      where: { adAccountId: { in: string[] } };
      select: { campaignId: true };
    }): Promise<Array<{ campaignId: string }>>;
  };
  adSet: {
    findMany(args: {
      where: { adAccountId: { in: string[] } };
      select: { adsetId: true };
    }): Promise<Array<{ adsetId: string }>>;
  };
  ad: {
    findMany(args: { where: { adAccountId: { in: string[] } }; select: { adId: true } }): Promise<
      Array<{ adId: string }>
    >;
  };
}

const META_ID_RE = /^act_\d{1,32}$/;
const BARE_META_ID_RE = /^\d{1,32}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ParsedAccountFilter {
  all: boolean;
  /** Normalized, de-duplicated, well-formed IDs (act_... or UUID). */
  ids: string[];
  /** Tokens rejected before any DB lookup (malformed or over the limit). */
  invalid: string[];
}

/** Parses a raw filter value. Pure; performs no DB access. */
export function parseAccountFilter(raw: string | null | undefined): ParsedAccountFilter {
  const tokens = (raw ?? '')
    .split(',')
    .map(t => t.trim())
    .filter(Boolean);
  if (tokens.length === 0 || tokens.some(t => t.toUpperCase() === ALL_ACCOUNTS_TOKEN)) {
    return { all: true, ids: [], invalid: [] };
  }

  const ids: string[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    let normalized: string | null = null;
    if (META_ID_RE.test(token)) normalized = token;
    else if (BARE_META_ID_RE.test(token)) normalized = `act_${token}`;
    else if (UUID_RE.test(token)) normalized = token.toLowerCase();

    if (!normalized) invalid.push(token);
    else if (!ids.includes(normalized)) {
      if (ids.length >= MAX_ACCOUNT_IDS) invalid.push(token);
      else ids.push(normalized);
    }
  }
  return { all: false, ids, invalid };
}

/** Reads the account filter from a query string: `accountIds` (multi) wins over legacy `accountId`. */
export function readAccountFilterParam(searchParams: URLSearchParams): string | null {
  return searchParams.get('accountIds') ?? searchParams.get('accountId');
}

export type AccountListScope =
  | { kind: 'all' }
  | { kind: 'accounts'; accounts: Array<{ id: string; accountId: string }>; unresolved: string[] }
  | { kind: 'not_found'; requested: string[] };

/**
 * Resolves the filter to AdAccount rows only (one query, no campaign/ad lookups).
 * Used by routes that iterate accounts (system checks, re-classification). Read-only.
 */
export async function resolveAccountList(
  db: Pick<AccountScopeDb, 'adAccount'>,
  raw: string | null | undefined
): Promise<AccountListScope> {
  const parsed = parseAccountFilter(raw);
  if (parsed.all) return { kind: 'all' };
  if (parsed.ids.length === 0) return { kind: 'not_found', requested: parsed.invalid };

  const accounts = await db.adAccount.findMany({
    where: { OR: [{ id: { in: parsed.ids } }, { accountId: { in: parsed.ids } }] },
    select: { id: true, accountId: true },
  });

  const matched = accounts.filter(a => parsed.ids.includes(a.id.toLowerCase()) || parsed.ids.includes(a.accountId));
  const unresolved = [
    ...parsed.invalid,
    ...parsed.ids.filter(id => !matched.some(a => a.id.toLowerCase() === id || a.accountId === id)),
  ];
  if (matched.length === 0) return { kind: 'not_found', requested: unresolved };
  return { kind: 'accounts', accounts: matched, unresolved };
}

/** Resolves the account filter to internal AdAccount UUIDs. Read-only. */
export async function resolveAdAccountScope(
  db: AccountScopeDb,
  raw: string | null | undefined
): Promise<AdAccountScope> {
  const list = await resolveAccountList(db, raw);
  if (list.kind !== 'accounts') return list;
  const { accounts: matched, unresolved } = list;

  const adAccountIds = matched.map(a => a.id);
  const [campaigns, adsets, ads] = await Promise.all([
    db.campaign.findMany({ where: { adAccountId: { in: adAccountIds } }, select: { campaignId: true } }),
    db.adSet.findMany({ where: { adAccountId: { in: adAccountIds } }, select: { adsetId: true } }),
    db.ad.findMany({ where: { adAccountId: { in: adAccountIds } }, select: { adId: true } }),
  ]);

  return {
    kind: 'accounts',
    adAccountIds,
    metaAccountIds: matched.map(a => a.accountId),
    campaignIds: new Set(campaigns.map(c => c.campaignId)),
    adsetIds: new Set(adsets.map(a => a.adsetId)),
    adIds: new Set(ads.map(a => a.adId)),
    unresolved,
  };
}

/**
 * Prisma `where` fragment for tables keyed by `adAccountId` (InsightsDaily, Ad, ...).
 * An unknown account matches nothing rather than silently falling back to all accounts.
 */
export function adAccountWhere(scope: AdAccountScope): { adAccountId?: { in: string[] } } {
  if (scope.kind === 'all') return {};
  if (scope.kind === 'not_found') return { adAccountId: { in: [] } };
  return { adAccountId: { in: scope.adAccountIds } };
}

/** Keeps CRM leads attributed (by ad or campaign Meta ID) to the selected accounts. */
export function filterCrmLeadsByAccount<
  T extends { adId?: string | null; campaignId?: string | null },
>(leads: T[], scope: AdAccountScope): T[] {
  if (scope.kind === 'all') return leads;
  if (scope.kind === 'not_found') return [];
  return leads.filter(
    l =>
      (!!l.adId && scope.adIds.has(l.adId)) ||
      (!!l.campaignId && scope.campaignIds.has(l.campaignId))
  );
}

/** Meta IDs (campaign/adset/ad) of the scope, for tables without an account column. */
export function scopeMetaObjectIds(scope: AdAccountScope): string[] | null {
  if (scope.kind === 'all') return null;
  if (scope.kind === 'not_found') return [];
  return [...scope.campaignIds, ...scope.adsetIds, ...scope.adIds];
}
