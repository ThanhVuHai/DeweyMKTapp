import type { PrismaClient, Prisma } from '@prisma/client';
import { MetaApiService, type MetaConnectionParam, type MetaCreativeRecord, type RequestRetryOptions } from '@/lib/meta';

/**
 * Post-insights structure enrichment (Sprint 3, read-only on Meta):
 *  - AdSet.destinationType  <- adset `destination_type`   (DEW-302 channel classification)
 *  - Campaign.objective     <- campaign `objective`       (DEW-301 CTR benchmark grouping)
 *  - Creative + Ad.creativeId <- ad `creative{...}`        (DEW-301 creative preview)
 *
 * Only Graph GET requests (`?ids=` batches of 50). DB writes are idempotent and
 * grouped: one updateMany per distinct value, creatives upserted by creativeId.
 */

type EnrichmentDb = Pick<PrismaClient, 'adSet' | 'campaign' | 'ad' | 'creative' | '$transaction'>;

export interface StructureEnrichmentResult {
  adsetsUpdated: number;
  campaignsUpdated: number;
  creativesUpserted: number;
  adsLinked: number;
}

const CREATIVE_FIELDS =
  'creative{id,name,title,body,image_url,thumbnail_url,video_id,object_story_id,call_to_action_type,object_url}';

function groupIdsByValue(entries: Array<[string, string | null | undefined]>): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const [id, value] of entries) {
    if (!value) continue; // never overwrite a stored value with "unknown"
    const list = groups.get(value) ?? [];
    list.push(id);
    groups.set(value, list);
  }
  return groups;
}

export async function enrichStructureMetadata(
  db: EnrichmentDb,
  params: {
    connection: MetaConnectionParam;
    dbAdAccountId: string;
    adsetIds: string[];
    campaignIds: string[];
    adIds: string[];
    retryOptions?: RequestRetryOptions;
    meta?: Pick<typeof MetaApiService, 'getObjectsByIds'>;
  }
): Promise<StructureEnrichmentResult> {
  const meta = params.meta ?? MetaApiService;
  const result: StructureEnrichmentResult = { adsetsUpdated: 0, campaignsUpdated: 0, creativesUpserted: 0, adsLinked: 0 };

  const [adsets, campaigns, ads] = await Promise.all([
    meta.getObjectsByIds<{ id?: string; destination_type?: string }>(params.adsetIds, 'destination_type', params.connection, params.retryOptions),
    meta.getObjectsByIds<{ id?: string; objective?: string }>(params.campaignIds, 'objective', params.connection, params.retryOptions),
    meta.getObjectsByIds<{ id?: string; creative?: MetaCreativeRecord }>(params.adIds, CREATIVE_FIELDS, params.connection, params.retryOptions),
  ]);

  const ops: Prisma.PrismaPromise<Prisma.BatchPayload>[] = [];
  for (const [destinationType, ids] of groupIdsByValue(
    Array.from(adsets.entries()).map(([id, a]) => [id, a.destination_type])
  )) {
    ops.push(db.adSet.updateMany({ where: { adsetId: { in: ids } }, data: { destinationType } }));
  }
  const adsetOpCount = ops.length;
  for (const [objective, ids] of groupIdsByValue(
    Array.from(campaigns.entries()).map(([id, c]) => [id, c.objective])
  )) {
    ops.push(db.campaign.updateMany({ where: { campaignId: { in: ids } }, data: { objective } }));
  }
  if (ops.length > 0) {
    const payloads = await db.$transaction(ops);
    payloads.forEach((p, idx) => {
      if (idx < adsetOpCount) result.adsetsUpdated += p.count;
      else result.campaignsUpdated += p.count;
    });
  }

  // Creatives: upsert each distinct creative, then link ads grouped by creative.
  const creatives = new Map<string, MetaCreativeRecord>();
  const adCreative: Array<[string, string]> = [];
  for (const [adId, ad] of ads) {
    const c = ad.creative;
    if (!c?.id) continue;
    creatives.set(c.id, c);
    adCreative.push([adId, c.id]);
  }
  if (creatives.size > 0) {
    const upserts = Array.from(creatives.values()).map(c => {
      const data = {
        name: c.name ?? null,
        title: c.title ?? null,
        body: c.body ?? null,
        imageUrl: c.image_url ?? null,
        thumbnailUrl: c.thumbnail_url ?? null,
        videoId: c.video_id ?? null,
        objectStoryId: c.object_story_id ?? null,
        callToActionType: c.call_to_action_type ?? null,
        linkUrl: c.object_url ?? null,
      };
      return db.creative.upsert({
        where: { creativeId: c.id },
        update: data,
        create: { creativeId: c.id, adAccountId: params.dbAdAccountId, ...data },
      });
    });
    const links = Array.from(groupIdsByValue(adCreative).entries()).map(([creativeId, adIds]) =>
      db.ad.updateMany({ where: { adId: { in: adIds } }, data: { creativeId } })
    );
    const out = await db.$transaction([...upserts, ...links]);
    result.creativesUpserted = upserts.length;
    result.adsLinked = (out.slice(upserts.length) as Prisma.BatchPayload[]).reduce((s, p) => s + p.count, 0);
  }

  return result;
}
