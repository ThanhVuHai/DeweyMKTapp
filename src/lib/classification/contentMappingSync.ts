import type { Prisma, PrismaClient } from '@prisma/client';
import {
  classifyCampusFromCampaignName,
  decideAutoMapping,
  type CampusClassificationStatus,
} from './v1';

/**
 * Batched V1 re-classification of ContentMapping rows.
 *
 * One read query loads the Ads in scope with their campaign name and current
 * mapping; writes are grouped into a single createMany plus one updateMany per
 * (field, value), all inside one transaction. No N+1.
 *  - campus is written only on isManual === false rows (guarded in WHERE).
 *  - contentId / format are only filled where the column is still NULL or ''
 *    (guarded in WHERE, also on isManual rows), so an existing value — or a
 *    concurrent manual edit — is never overwritten.
 */

type ClassificationDb = Pick<PrismaClient, 'ad' | 'contentMapping' | '$transaction'>;

export interface ReclassifyScope {
  /** AdAccount.id (UUID) values; omit for every account. */
  adAccountIds?: string[];
  /** Ad.id (UUID) values; omit for every Ad in the account scope. */
  adIds?: string[];
}

export interface ReclassifyResult {
  scanned: number;
  created: number;
  updated: number;
  /** isManual mappings whose empty contentId/format was filled (included in `updated`). */
  filledManual: number;
  unchanged: number;
  skippedManual: number;
  skippedEmpty: number;
  campusStatus: Record<CampusClassificationStatus, number>;
}

export const AUTO_MAPPING_NOTE = 'Tự động phân loại theo quy tắc V1 (campus từ tên Campaign, mã content + định dạng từ tên Ad).';

export async function reclassifyContentMappings(
  db: ClassificationDb,
  scope: ReclassifyScope = {}
): Promise<ReclassifyResult> {
  const where: Prisma.AdWhereInput = {};
  if (scope.adAccountIds) where.adAccountId = { in: scope.adAccountIds };
  if (scope.adIds) where.id = { in: scope.adIds };

  const ads = await db.ad.findMany({
    where,
    select: {
      id: true,
      adName: true,
      campaign: { select: { campaignName: true } },
      contentMapping: { select: { id: true, isManual: true, campus: true, contentId: true, format: true } },
    },
  });

  const result: ReclassifyResult = {
    scanned: ads.length,
    created: 0,
    updated: 0,
    filledManual: 0,
    unchanged: 0,
    skippedManual: 0,
    skippedEmpty: 0,
    campusStatus: { MAPPED: 0, CONFLICT: 0, UNMAPPED: 0 },
  };

  const creates: Prisma.ContentMappingCreateManyInput[] = [];
  // One group per (field, value); a row may appear in several groups.
  type PatchField = 'campus' | 'contentId' | 'format';
  const updateGroups = new Map<string, { field: PatchField; value: string | null; ids: string[] }>();
  const addToGroup = (field: PatchField, value: string | null, id: string) => {
    const key = `${field}\u0000${value ?? ''}`;
    const group = updateGroups.get(key) ?? { field, value, ids: [] };
    group.ids.push(id);
    updateGroups.set(key, group);
  };

  for (const ad of ads) {
    const campaignName = ad.campaign?.campaignName ?? null;
    result.campusStatus[classifyCampusFromCampaignName(campaignName).status]++;

    const decision = decideAutoMapping(ad.contentMapping, campaignName, ad.adName);
    switch (decision.action) {
      case 'skip_manual':
        result.skippedManual++;
        break;
      case 'skip_empty':
        result.skippedEmpty++;
        break;
      case 'unchanged':
        result.unchanged++;
        break;
      case 'create':
        creates.push({
          adId: ad.id,
          campus: decision.fields.campus,
          contentId: decision.fields.contentId,
          format: decision.fields.format,
          isManual: false,
          contentStatus: 'testing',
          note: AUTO_MAPPING_NOTE,
        });
        break;
      case 'update': {
        const id = ad.contentMapping!.id;
        const { patch } = decision;
        if ('campus' in patch) addToGroup('campus', patch.campus ?? null, id);
        if (patch.contentId) addToGroup('contentId', patch.contentId, id);
        if (patch.format) addToGroup('format', patch.format, id);
        result.updated++;
        if (decision.manual) result.filledManual++;
        break;
      }
    }
  }

  if (creates.length === 0 && updateGroups.size === 0) return result;

  const ops: Prisma.PrismaPromise<Prisma.BatchPayload>[] = [];
  if (creates.length > 0) {
    // skipDuplicates: an Ad mapped concurrently (e.g. manual edit) keeps its row.
    ops.push(db.contentMapping.createMany({ data: creates, skipDuplicates: true }));
  }
  for (const { field, value, ids } of updateGroups.values()) {
    const where: Prisma.ContentMappingWhereInput =
      field === 'campus'
        ? { id: { in: ids }, isManual: false }
        : { id: { in: ids }, OR: [{ [field]: null }, { [field]: '' }] };
    ops.push(db.contentMapping.updateMany({ where, data: { [field]: value } }));
  }

  const payloads = await db.$transaction(ops);
  if (creates.length > 0) result.created = payloads[0].count;
  return result;
}
