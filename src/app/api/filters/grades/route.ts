import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { CONFIGURED_GRADES, mergeAndSortGrades } from '@/lib/kpiScope';

export async function GET(request: Request) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const [crmGrades, mappingGrades, kpiGrades] = await Promise.all([
      prisma.crmLead.findMany({
        // CrmLead.grade is non-nullable; exclude blanks only
        where: { grade: { not: '' } },
        select: { grade: true },
        distinct: ['grade'],
      }),
      prisma.contentMapping.findMany({
        where: { grade: { not: null } },
        select: { grade: true },
        distinct: ['grade'],
      }),
      prisma.kpiTarget.findMany({
        select: { grade: true },
        distinct: ['grade'],
      }),
    ]);

    const grades = mergeAndSortGrades([
      ...crmGrades.map(r => r.grade),
      ...mappingGrades.map(r => r.grade),
      ...kpiGrades.map(r => r.grade),
    ]);

    return NextResponse.json({
      grades,
      configuredGrades: [...CONFIGURED_GRADES],
    });
  } catch (error: unknown) {
    console.error('List grades error:', error);
    return NextResponse.json({
      grades: [...CONFIGURED_GRADES],
      configuredGrades: [...CONFIGURED_GRADES],
    });
  }
}
