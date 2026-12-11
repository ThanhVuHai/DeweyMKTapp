import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { verifyAuth } from '@/lib/auth';
import { MetaSyncEngine } from '@/lib/sync/metaSyncEngine';
import { recordUserAction } from '@/lib/audit';

export const dynamic = 'force-dynamic';

// GET: Fetch recent sync jobs and execution history (with auto-recovery of stale jobs)
export async function GET(request: Request) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.authenticated) {
      return NextResponse.json(
        { error: 'Chưa đăng nhập. Vui lòng đăng nhập lại.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const limit = Math.min(parseInt(searchParams.get('limit') || '10', 10), 50);
    const adAccountId = searchParams.get('adAccountId');

    // 1. Auto-recover any stale RUNNING jobs whose lease has expired
    await MetaSyncEngine.recoverStaleJobs(adAccountId || undefined);

    const whereClause: { adAccountId?: string } = {};
    if (adAccountId) {
      whereClause.adAccountId = adAccountId;
    }

    const jobs = await prisma.syncJob.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        metaConnection: {
          select: {
            connectionName: true,
            status: true,
          },
        },
      },
    });

    // Last successful sync and persisted counts: for the requested account, or all accounts (DEW-102)
    const targetAccountId = adAccountId || 'ALL';
    const accountRelationFilter = adAccountId ? { adAccount: { accountId: adAccountId } } : {};
    const lastSuccessJob = await prisma.syncJob.findFirst({
      where: {
        ...(adAccountId ? { adAccountId } : {}),
        status: 'success',
      },
      orderBy: { finishedAt: 'desc' },
    });

    const [campaignCount, adsetCount, adCount, insightsCount] = await Promise.all([
      prisma.campaign.count({
        where: accountRelationFilter,
      }),
      prisma.adSet.count({
        where: accountRelationFilter,
      }),
      prisma.ad.count({
        where: accountRelationFilter,
      }),
      prisma.insightsDaily.count({
        where: accountRelationFilter,
      }),
    ]);

    // Aggregate spend, impressions, clicks stored in Neon for the same scope
    const aggregates = await prisma.insightsDaily.aggregate({
      where: accountRelationFilter,
      _sum: {
        spend: true,
        impressions: true,
        clicks: true,
      },
    });

    const formattedJobs = jobs.map(j => ({
      ...j,
      canResume: j.status === 'partial' || j.status === 'timeout',
    }));

    return NextResponse.json({
      success: true,
      jobs: formattedJobs,
      summary: {
        targetAccountId,
        lastSuccessfulSync: lastSuccessJob?.finishedAt || null,
        persistedCounts: {
          campaigns: campaignCount,
          adsets: adsetCount,
          ads: adCount,
          insightsDaily: insightsCount,
        },
        persistedMetrics: {
          totalSpend: Math.round(aggregates._sum.spend || 0),
          totalImpressions: aggregates._sum.impressions || 0,
          totalClicks: aggregates._sum.clicks || 0,
        },
      },
    });
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}

// POST: Explicitly trigger stale job recovery and unlock accounts
export async function POST(request: Request) {
  try {
    const auth = await verifyAuth(request);
    if (!auth.authenticated) {
      return NextResponse.json(
        { error: 'Chưa đăng nhập. Vui lòng đăng nhập lại.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const recoveryResult = await MetaSyncEngine.recoverStaleJobs(body.adAccountId);

    // Record user action
    await recordUserAction({
      userId: auth.user?.id || null,
      actorEmail: auth.user?.email || 'admin',
      action: 'RECOVER_STALE_LOCKS_REQUESTED',
      entityType: 'SyncJob',
      entityId: body.adAccountId || 'ALL_ACCOUNTS',
      after: recoveryResult,
    });

    return NextResponse.json({
      success: true,
      message: `Đã kiểm tra và thu hồi ${recoveryResult.recoveredCount} tiến trình quá hạn lease.`,
      recoveredCount: recoveryResult.recoveredCount,
      recoveredJobIds: recoveryResult.recoveredJobIds,
    });
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}
