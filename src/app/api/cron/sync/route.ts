import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { MetaSyncEngine, FUNCTION_TIMEOUT_MS } from '@/lib/sync/metaSyncEngine';
import { isMockToken, MetaApiService } from '@/lib/meta';

export const maxDuration = 300; // Max serverless function timeout (Fluid Compute up to 300s)

// Do not start another account when less than this budget remains in the invocation.
const MIN_ACCOUNT_START_BUDGET_MS = 60 * 1000;

type CronAccountStatus = 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'SKIPPED_MOCK_TOKEN' | 'SKIPPED_BUDGET';

interface CronAccountResult {
  adAccountId: string;
  accountName: string;
  status: CronAccountStatus;
  jobId?: string;
  error?: string;
}

/**
 * Scheduled Meta Ads Daily Synchronization Endpoint
 * Triggered by Vercel Cron Jobs (0 2 * * *) or an authorized external scheduler.
 * Fail-closed authentication using CRON_SECRET.
 */
async function handleScheduledSync(request: Request) {
  try {
    // 1. Verify CRON_SECRET
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret) {
      console.error('[CRON ERROR]: CRON_SECRET environment variable is not configured.');
      return NextResponse.json(
        {
          success: false,
          error: 'CRON_SECRET chưa được cấu hình trong Environment Variables.',
        },
        { status: 401 }
      );
    }

    const expectedHeader = `Bearer ${cronSecret}`;
    if (!authHeader || authHeader !== expectedHeader) {
      console.warn('[CRON UNAUTHORIZED]: Invalid or missing authorization header.');
      return NextResponse.json(
        {
          success: false,
          error: 'Truy cập không hợp lệ: Yêu cầu Authorization Bearer header chứa CRON_SECRET chính xác.',
        },
        { status: 401 }
      );
    }

    const invocationStart = Date.now();
    const deadlineAt = invocationStart + FUNCTION_TIMEOUT_MS;

    // 2. Resolve every ACTIVE ad account on a connected Meta connection (DEW-102: no hardcoded whitelist).
    // Least-recently-updated first, so accounts skipped for budget get priority on the next run.
    const accounts = await prisma.adAccount.findMany({
      where: { status: 'ACTIVE', metaConnection: { status: 'connected' } },
      include: { metaConnection: true },
      orderBy: { updatedAt: 'asc' },
    });

    if (accounts.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'Không có tài khoản quảng cáo ACTIVE nào thuộc kết nối Meta "connected" để chạy cron sync.',
          accounts: [],
        },
        { status: 200 }
      );
    }

    // 3. Historical Lookback Window (Default: Last 7 days to capture delayed conversions)
    const now = new Date();
    const dateTo = now.toISOString().split('T')[0];
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const dateFrom = sevenDaysAgo.toISOString().split('T')[0];

    // 4. Sync each account independently: a failure, lock or rate limit on one account
    // is recorded and never aborts the remaining accounts.
    const results: CronAccountResult[] = [];
    for (const account of accounts) {
      const base = { adAccountId: account.accountId, accountName: account.accountName };

      // Guard: Prevent running real cron with mock demo tokens
      const decryptedToken = MetaApiService.getDecryptedToken(account.metaConnection);
      if (isMockToken(decryptedToken) && process.env.NODE_ENV !== 'test') {
        results.push({ ...base, status: 'SKIPPED_MOCK_TOKEN', error: 'Kết nối dùng Token Demo (MOCK).' });
        continue;
      }

      if (deadlineAt - Date.now() < MIN_ACCOUNT_START_BUDGET_MS) {
        results.push({
          ...base,
          status: 'SKIPPED_BUDGET',
          error: 'Không đủ quỹ thời gian trong lần chạy này; sẽ được ưu tiên ở lần chạy sau.',
        });
        continue;
      }

      try {
        const syncResult = await MetaSyncEngine.syncAdAccount(account.metaConnection, {
          adAccountId: account.accountId,
          dateFrom,
          dateTo,
          jobType: 'scheduled_cron',
          deadlineAt,
        });
        results.push({
          ...base,
          status: syncResult.status === 'SUCCESS' ? 'SUCCESS' : syncResult.status === 'PARTIAL' ? 'PARTIAL' : 'FAILED',
          jobId: syncResult.jobId,
        });
      } catch (accountError: unknown) {
        const errorMsg = accountError instanceof Error ? accountError.message : 'Unknown account sync error';
        console.error(`[CRON SYNC ACCOUNT FAILED] ${account.accountId}:`, errorMsg);
        results.push({ ...base, status: 'FAILED', error: errorMsg });
      }
    }

    const failed = results.filter(r => r.status === 'FAILED').length;
    const skippedBudget = results.filter(r => r.status === 'SKIPPED_BUDGET').length;
    return NextResponse.json({
      success: failed === 0,
      message:
        failed === 0
          ? `Cron sync hoàn tất cho ${results.length} tài khoản` +
            (skippedBudget > 0 ? ` (${skippedBudget} tài khoản dời sang lần chạy sau do hết quỹ thời gian).` : '.')
          : `Cron sync hoàn tất với ${failed}/${results.length} tài khoản lỗi; các tài khoản khác không bị ảnh hưởng.`,
      timestamp: new Date().toISOString(),
      dateRange: { since: dateFrom, until: dateTo },
      accounts: results,
    });
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown cron error';
    console.error('[CRON SYNC FAILED]:', error);
    return NextResponse.json(
      {
        success: false,
        error: errorMsg,
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handleScheduledSync(request);
}

export async function POST(request: Request) {
  return handleScheduledSync(request);
}
