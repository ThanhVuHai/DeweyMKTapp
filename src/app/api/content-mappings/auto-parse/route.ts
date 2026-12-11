import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { cookies } from 'next/headers';
import { resolveAccountList } from '@/lib/accountScope';
import { reclassifyContentMappings } from '@/lib/classification/contentMappingSync';

/**
 * POST /api/content-mappings/auto-parse[?accountIds=act_1,act_2]
 *
 * V1 re-classification sweep (docs/classification-rules.md):
 *  - campus from Campaign.campaignName (deweyho/deweytht/deweycg/deweyop/deweyhp),
 *  - contentId + format from a [CT]<n>[VMDBG]<n> token in Ad.adName (legacy CONTENT_CODE_... fallback),
 *  - no grade classification,
 *  - creates missing mappings and refreshes campus on automatic ones (never on isManual ones),
 *  - contentId / format are only filled when empty — also on isManual mappings — never overwritten.
 */
export async function POST(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const { searchParams } = new URL(request.url);
    const accountScope = await resolveAccountList(
      prisma,
      searchParams.get('accountIds') ?? searchParams.get('accountId')
    );
    if (accountScope.kind === 'not_found') {
      return NextResponse.json(
        { success: false, errorCode: 'ACCOUNT_NOT_FOUND', error: 'Không tìm thấy tài khoản quảng cáo được chọn.' },
        { status: 404 }
      );
    }

    const result = await reclassifyContentMappings(prisma, {
      adAccountIds: accountScope.kind === 'accounts' ? accountScope.accounts.map(a => a.id) : undefined,
    });

    if (result.created > 0 || result.updated > 0) {
      let userId: string | null = null;
      try {
        const cookieStore = await cookies();
        const sessionCookie = cookieStore.get('session');
        if (sessionCookie && sessionCookie.value) {
          const parsedCookie = JSON.parse(sessionCookie.value) as { id?: string };
          userId = parsedCookie.id || null;
        }
      } catch {
        // Session cookie optional
      }

      await prisma.auditLog.create({
        data: {
          userId,
          action: 'AUTO_PARSE_CONTENT_MAPPINGS',
          entityType: 'CONTENT_MAPPING',
          entityId: 'BATCH',
          afterJson: JSON.stringify({ rules: 'V1', ...result }),
        },
      });
    }

    const { campusStatus } = result;
    return NextResponse.json({
      success: true,
      message:
        `Phân loại V1: tạo mới ${result.created}, cập nhật ${result.updated}, giữ nguyên ${result.unchanged}, ` +
        `bổ sung mã/định dạng cho ${result.filledManual} mapping nhập tay, bỏ qua ${result.skippedManual} mapping nhập tay. Campaign: ${campusStatus.MAPPED} xác định, ` +
        `${campusStatus.CONFLICT} xung đột, ${campusStatus.UNMAPPED} chưa xác định.`,
      count: result.created + result.updated,
      ...result,
    });
  } catch (error: unknown) {
    console.error('Auto parse content mappings failed:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
