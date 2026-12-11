import { prisma } from '@/lib/db';
import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { verifyAuth } from '@/lib/auth';
import { DataHealthService } from '@/lib/sync/dataHealthService';
import { normalizeAdAccountId } from '@/lib/meta';
import { Logger } from '@/lib/logger';
import { assertDatabaseIsolation } from '@/lib/sync/preflightGuard';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const correlationId = request.headers.get('x-correlation-id') || crypto.randomUUID();

  try {
    // 1. Authentication Check
    const auth = await verifyAuth(request);
    if (!auth.authenticated) {
      return NextResponse.json(
        {
          success: false,
          error: 'Chưa đăng nhập. Vui lòng đăng nhập lại để xem giám sát sức khỏe dữ liệu.',
          correlationId,
        },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawAccountId = (searchParams.get('adAccountId') || '').trim();
    const dateFrom = searchParams.get('dateFrom') || '2026-10-01';
    const dateTo = searchParams.get('dateTo') || '2026-10-31';

    if (!rawAccountId) {
      return NextResponse.json(
        { success: false, error: 'Thiếu adAccountId: hãy chọn tài khoản quảng cáo cần kiểm tra.', correlationId },
        { status: 400 }
      );
    }
    const targetAccountId = normalizeAdAccountId(rawAccountId);

    // 2. Scope: the account must be registered in AdAccount (DEW-102: no hardcoded whitelist)
    const registeredAccount = await prisma.adAccount.findUnique({
      where: { accountId: targetAccountId },
      select: { id: true },
    });
    if (!registeredAccount) {
      await Logger.warn(
        'SYSTEM',
        'AccountScopeRejected',
        `Tài khoản ${targetAccountId} chưa được liên kết trong hệ thống; từ chối kiểm tra sức khỏe dữ liệu.`,
        { correlationId, adAccountId: targetAccountId },
        { actor: auth.user?.email || 'admin' }
      );
      return NextResponse.json(
        {
          success: false,
          error: `Tài khoản ${targetAccountId} chưa được liên kết trong hệ thống.`,
          correlationId,
        },
        { status: 400 }
      );
    }

    // 3. Database Isolation Verification
    if (process.env.NODE_ENV !== 'test') {
      try {
        assertDatabaseIsolation();
      } catch (isolationErr: unknown) {
        const msg = isolationErr instanceof Error ? isolationErr.message : String(isolationErr);
        return NextResponse.json(
          {
            success: false,
            error: msg,
            correlationId,
          },
          { status: 403 }
        );
      }
    }

    // 4. Retrieve Centralized Data Health
    const healthResult = await DataHealthService.getDataHealth({
      adAccountId: targetAccountId,
      dateFrom,
      dateTo,
    });

    return NextResponse.json(healthResult);
  } catch (error: unknown) {
    console.error('DataHealth GET route error:', error);
    const message = error instanceof Error ? error.message : 'Unknown data health error';
    return NextResponse.json(
      {
        success: false,
        error: message,
        correlationId,
      },
      { status: 500 }
    );
  }
}
