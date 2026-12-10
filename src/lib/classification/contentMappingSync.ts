import type { Prisma, PrismaClient } from '@prisma/client';
import {
  classifyCampusFromCampaignName,
  decideAutoMapping,
  type AutoMappingFields,
  type CampusClassificationStatus,
} from './v1';

/**
 * Batched V1 re-classification of ContentMapping rows.
 *
 * One read query loads the Ads in scope with their campaign name and current
 * mapping; writes are grouped into a single createMany plus one updateMany per
 * distinct (campus, contentId) value, all inside one transaction. No N+1.
 * Mappings with isManual === true are never written (also enforced in the
 * updateMany WHERE clause, so a concurrent manual edit wins).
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
  unchanged: number;
  skippedManual: number;
  skippedEmpty: number;
  campusStatus: Record<CampusClassificationStatus, number>;
}

export const AUTO_MAPPING_NOTE = 'Tự động phân loại theo quy tắc V1 (campus từ tên Campaign, mã content từ tên Ad).';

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
      contentMapping: { select: { id: true, isManual: true, campus: true, contentId: true } },
    },
  });

  const result: ReclassifyResult = {
    scanned: ads.length,
    created: 0,
    updated: 0,
    unchanged: 0,
    skippedManual: 0,
    skippedEmpty: 0,
    campusStatus: { MAPPED: 0, CONFLICT: 0, UNMAPPED: 0 },
  };

  const creates: Prisma.ContentMappingCreateManyInput[] = [];
  const updateGroups = new Map<string, { fields: AutoMappingFields; ids: string[] }>();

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
          isManual: false,
          contentStatus: 'testing',
          note: AUTO_MAPPING_NOTE,
        });
        break;
      case 'update': {
        const key = `${decision.fields.campus ?? ''}\u0000${decision.fields.contentId ?? ''}`;
        const group = updateGroups.get(key) ?? { fields: decision.fields, ids: [] };
        group.ids.push(ad.contentMapping!.id);
        updateGroups.set(key, group);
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
  for (const { fields, ids } of updateGroups.values()) {
    ops.push(
      db.contentMapping.updateMany({
        where: { id: { in: ids }, isManual: false },
        data: { campus: fields.campus, contentId: fields.contentId },
      })
    );
  }

  const payloads = await db.$transaction(ops);
  let i = 0;
  if (creates.length > 0) result.created = payloads[i++].count;
  for (; i < payloads.length; i++) result.updated += payloads[i].count;
  return result;
}
