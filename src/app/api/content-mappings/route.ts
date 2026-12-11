import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { cookies } from 'next/headers';
import { classifyCampusFromCampaignName, isCampusCode, parseAdNameV1, V1_CAMPUSES } from '@/lib/classification/v1';
import { reclassifyContentMappings } from '@/lib/classification/contentMappingSync';

// GET: List all mappings
export async function GET(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const rows = await prisma.contentMapping.findMany({
      include: {
        ad: {
          include: {
            campaign: true,
          },
        },
      },
    });
    // V1 classification status is derived from the current names (no extra columns).
    const mappings = rows.map(m => {
      const campusClass = classifyCampusFromCampaignName(m.ad?.campaign?.campaignName);
      const adParse = parseAdNameV1(m.ad?.adName);
      return {
        ...m,
        classification: {
          campusStatus: campusClass.status,
          detectedCampus: campusClass.campus,
          matchedCampuses: campusClass.matchedCampuses,
          standalone: campusClass.standalone,
          adNameValid: adParse.valid,
          contentName: adParse.contentName,
          niche: adParse.niche,
        },
      };
    });
    return NextResponse.json({ mappings, campuses: V1_CAMPUSES });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// POST: Add or edit a mapping for a specific ad
export async function POST(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json();
    const {
      adId,
      contentId,
      campus,
      grade,
      funnelStage,
      campaignTheme,
      angle,
      insight,
      hookType,
      format,
      offer,
      creator,
      contentStatus = 'testing',
      note,
    } = body;

    if (!adId) {
      return NextResponse.json({ error: 'adId is required' }, { status: 400 });
    }

    if (campus !== undefined && campus !== null && campus !== '' && !isCampusCode(campus)) {
      return NextResponse.json(
        { error: `campus không hợp lệ. Giá trị cho phép: ${V1_CAMPUSES.join(', ')}` },
        { status: 400 }
      );
    }

    // Accept the internal Ad.id (UUID) or the Meta ad_id (what the dashboards expose).
    const adRow = await prisma.ad.findFirst({
      where: { OR: [{ id: String(adId) }, { adId: String(adId) }] },
      select: { id: true },
    });
    if (!adRow) {
      return NextResponse.json({ error: 'Không tìm thấy quảng cáo' }, { status: 404 });
    }
    const adDbId = adRow.id;

    // Release a mapping back to automatic V1 classification.
    if (body.isManual === false) {
      const released = await prisma.contentMapping.updateMany({ where: { adId: adDbId }, data: { isManual: false } });
      if (released.count === 0) {
        return NextResponse.json({ error: 'Mapping không tồn tại' }, { status: 404 });
      }
      await reclassifyContentMappings(prisma, { adIds: [adDbId] });
      const mapping = await prisma.contentMapping.findUnique({ where: { adId: adDbId } });
      await prisma.auditLog.create({
        data: {
          userId: await readSessionUserId(),
          action: 'RELEASE_CONTENT_MAPPING_TO_AUTO',
          entityType: 'CONTENT_MAPPING',
          entityId: mapping?.id ?? adDbId,
          afterJson: JSON.stringify(mapping),
        },
      });
      return NextResponse.json({ success: true, mapping });
    }

    // Editing a classified field (campus / content code) is a manual override:
    // the V1 sweep will never overwrite it. Note-only saves do not lock the row.
    const classificationOverride = 'campus' in body || 'contentId' in body;
    const isManual = classificationOverride ? true : undefined;
    const campusValue = campus === '' ? null : campus;

    const mapping = await prisma.contentMapping.upsert({
      where: { adId: adDbId },
      update: {
        isManual,
        contentId,
        campus: campusValue,
        grade,
        funnelStage,
        campaignTheme,
        angle,
        insight,
        hookType,
        format,
        offer,
        creator,
        contentStatus,
        note,
      },
      create: {
        adId: adDbId,
        isManual: isManual ?? false,
        contentId,
        campus: campusValue,
        grade,
        funnelStage,
        campaignTheme,
        angle,
        insight,
        hookType,
        format,
        offer,
        creator,
        contentStatus,
        note,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: await readSessionUserId(),
        action: 'UPSERT_CONTENT_MAPPING',
        entityType: 'CONTENT_MAPPING',
        entityId: mapping.id,
        afterJson: JSON.stringify(body),
      },
    });

    return NextResponse.json({ success: true, mapping });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function readSessionUserId(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get('session');
    if (sessionCookie && sessionCookie.value) {
      const parsedCookie = JSON.parse(sessionCookie.value) as { id?: string };
      return parsedCookie.id || null;
    }
  } catch {
    // Session cookie optional
  }
  return null;
}
