import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { seedDatabase } from '@/lib/seedData';
import { cookies } from 'next/headers';
import { requireAuth } from '@/lib/auth';
import { isDemoResetEnabled } from '@/lib/demoReset';

const DEMO_RESET_DISABLED_MESSAGE =
  'Reset Demo đã bị vô hiệu hóa (chỉ bật khi NODE_ENV khác production và ENABLE_DEMO_RESET=true).';

// GET: Whether demo reset is available (used by the UI to show or hide the button)
export async function GET(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;
  return NextResponse.json({ enabled: isDemoResetEnabled() });
}

export async function POST(request: Request) {
  // Disabled endpoint is refused for everyone, before any other work
  if (!isDemoResetEnabled()) {
    return NextResponse.json(
      { success: false, errorCode: 'DEMO_RESET_DISABLED', error: DEMO_RESET_DISABLED_MESSAGE },
      { status: 403 }
    );
  }

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    // Audit log details
    let userId: string | null = null;
    try {
      const cookieStore = await cookies();
      const sessionCookie = cookieStore.get('session');
      if (sessionCookie && sessionCookie.value) {
        const userData = JSON.parse(sessionCookie.value) as { id?: string };
        userId = userData.id || null;
      }
    } catch {
      // Session cookie optional
    }

    await seedDatabase(prisma);

    // Record audit log
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'SEED_DEMO_DATA',
        entityType: 'DATABASE',
        entityId: 'ALL',
        afterJson: JSON.stringify({ message: 'Seeded demo records for all dashboards' }),
      },
    });

    return NextResponse.json({ success: true, message: 'Seeded demo data successfully!' });
  } catch (error: unknown) {
    console.error('Seed API error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Failed to seed database: ' + message },
      { status: 500 }
    );
  }
}
