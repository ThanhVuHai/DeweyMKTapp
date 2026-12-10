export const CAMPUS_SCOPE_GRADE = 'ALL';
export const CAMPUS_SCOPE_SOURCE = 'ALL';

export const CONFIGURED_CAMPUSES = [
  { code: 'CG', name: 'Cầu Giấy' },
  { code: 'THT', name: 'Tây Hồ Tây' },
  { code: 'HP', name: 'Hải Phòng' },
  { code: 'OP', name: 'Ocean Park' },
] as const;

export const CONFIGURED_GRADES = [
  'G1',
  'G2',
  'G3',
  'G4',
  'G5',
  'G6',
  'G7',
  'G8',
  'G9',
  'G10',
  'G11',
  'G12',
] as const;

export function isCampusWideGrade(grade?: string | null): boolean {
  return (grade ?? '').trim().toUpperCase() === CAMPUS_SCOPE_GRADE;
}

export function isCampusWideSource(source?: string | null): boolean {
  return (source ?? '').trim().toUpperCase() === CAMPUS_SCOPE_SOURCE;
}

export function formatGradeLabel(grade: string): string {
  const trimmed = grade.trim();
  if (!trimmed || trimmed.toUpperCase() === CAMPUS_SCOPE_GRADE) {
    return 'Tất cả khối';
  }
  const match = /^G(\d+)$/i.exec(trimmed);
  if (match) {
    return `Khối ${match[1]}`;
  }
  return trimmed;
}

export function mergeAndSortGrades(
  availableGrades: ReadonlyArray<string | null | undefined>,
  configuredGrades: readonly string[] = CONFIGURED_GRADES
): string[] {
  const unique = new Set<string>();

  for (const g of configuredGrades) {
    const trimmed = g.trim();
    if (trimmed && trimmed.toUpperCase() !== CAMPUS_SCOPE_GRADE && trimmed.toLowerCase() !== 'unattributed') {
      unique.add(trimmed);
    }
  }

  for (const g of availableGrades) {
    if (!g) continue;
    const trimmed = g.trim();
    if (trimmed && trimmed.toUpperCase() !== CAMPUS_SCOPE_GRADE && trimmed.toLowerCase() !== 'unattributed') {
      unique.add(trimmed);
    }
  }

  return Array.from(unique).sort((a, b) => {
    const matchA = /^G(\d+)$/i.exec(a);
    const matchB = /^G(\d+)$/i.exec(b);
    if (matchA && matchB) {
      return Number(matchA[1]) - Number(matchB[1]);
    }
    if (matchA) return -1;
    if (matchB) return 1;
    return a.localeCompare(b, 'vi');
  });
}

export interface ScopedKpiTargetLike {
  campus: string;
  grade: string;
  source: string;
  targetLeads: number;
  targetQualifiedLeads: number;
  targetWl?: number;
  monthlyBudget?: number;
}

export interface ScopedKpiResolution<T extends ScopedKpiTargetLike> {
  matchedTargets: T[];
  targetLeads: number;
  targetQualifiedLeads: number;
  targetWl: number;
  monthlyBudget: number;
  hasLeadTarget: boolean;
  hasQlTarget: boolean;
  hasAnyTarget: boolean;
}

/**
 * Resolves KPI targets strictly by scope:
 * - When gradeFilter is empty ("Tất cả khối"): uses ONLY the official campus target
 *   (grade === 'ALL' and, without a source filter, source === 'ALL').
 *   Grade allocations are never summed into, or used to infer, the official campus target.
 * - When gradeFilter is selected: uses ONLY that grade's allocation (grade === gradeFilter).
 *   Never falls back to campus-level targets.
 */
export function resolveScopedKpiTargets<T extends ScopedKpiTargetLike>(params: {
  kpiTargets: T[];
  campus?: string;
  gradeFilter?: string;
  sourceFilter?: string;
}): ScopedKpiResolution<T> {
  const { kpiTargets, campus, gradeFilter, sourceFilter } = params;
  const normalizedGrade = gradeFilter?.trim();
  const normalizedSource = sourceFilter?.trim();

  const gradeScoped = kpiTargets.filter(k => {
    if (campus && k.campus !== campus) return false;
    if (normalizedGrade) {
      return k.grade.trim().toUpperCase() === normalizedGrade.toUpperCase();
    }
    return isCampusWideGrade(k.grade);
  });

  // Group by campus to apply source precedence cleanly per campus
  const byCampus = new Map<string, T[]>();
  for (const row of gradeScoped) {
    const list = byCampus.get(row.campus) ?? [];
    list.push(row);
    byCampus.set(row.campus, list);
  }

  const matchedTargets: T[] = [];
  for (const rows of byCampus.values()) {
    if (normalizedSource) {
      const exactSource = rows.filter(
        r => r.source.trim().toUpperCase() === normalizedSource.toUpperCase()
      );
      matchedTargets.push(...exactSource);
    } else {
      const allSourceRows = rows.filter(r => isCampusWideSource(r.source));
      if (allSourceRows.length > 0 || !normalizedGrade) {
        // Official campus target must be the explicit ALL/ALL row — no inference from per-source rows.
        matchedTargets.push(...allSourceRows);
      } else {
        // Legacy grade allocations stored per source: treat their sum as the grade allocation.
        matchedTargets.push(...rows);
      }
    }
  }

  const targetLeads = matchedTargets.reduce((sum, k) => sum + (k.targetLeads || 0), 0);
  const targetQualifiedLeads = matchedTargets.reduce(
    (sum, k) => sum + (k.targetQualifiedLeads || 0),
    0
  );
  const targetWl = matchedTargets.reduce((sum, k) => sum + (k.targetWl || 0), 0);
  const monthlyBudget = matchedTargets.reduce((sum, k) => sum + (k.monthlyBudget || 0), 0);

  return {
    matchedTargets,
    targetLeads,
    targetQualifiedLeads,
    targetWl,
    monthlyBudget,
    hasLeadTarget: targetLeads > 0,
    hasQlTarget: targetQualifiedLeads > 0,
    hasAnyTarget: matchedTargets.length > 0,
  };
}

export interface GradeAllocation {
  grade: string;
  targetLeads: number;
  targetQualifiedLeads: number;
}

export interface CampusKpiAllocationSummary {
  campus: string;
  /** Official campus target (grade = 'ALL', source = 'ALL'), or null when not configured. */
  official: { targetLeads: number; targetQualifiedLeads: number } | null;
  allocations: GradeAllocation[];
  allocatedLeads: number;
  allocatedQualifiedLeads: number;
  /**
   * Target for the remaining grades (official minus grade allocations), i.e. the shared target
   * of every grade without its own allocation. Null when there is no official target.
   */
  unallocatedLeads: number | null;
  unallocatedQualifiedLeads: number | null;
  /** Grades without their own allocation; they share the unallocated target. */
  remainingGrades: string[];
  overAllocated: boolean;
}

/**
 * Describes how an official campus target is allocated to grades for one period.
 * `kpiTargets` must already be limited to a single month/year.
 * Unallocated = official target − grade allocations = target of the remaining grades
 * (a target split, NOT a performance gap).
 */
export function summarizeCampusKpiAllocation<T extends ScopedKpiTargetLike>(params: {
  kpiTargets: T[];
  campus: string;
  /** All grades the campus reports on; defaults to the configured grades. */
  allGrades?: readonly string[];
}): CampusKpiAllocationSummary {
  const { kpiTargets, campus, allGrades = CONFIGURED_GRADES } = params;
  const campusRows = kpiTargets.filter(k => k.campus === campus);

  const officialRes = resolveScopedKpiTargets({ kpiTargets: campusRows, campus });
  const official = officialRes.hasAnyTarget
    ? {
        targetLeads: officialRes.targetLeads,
        targetQualifiedLeads: officialRes.targetQualifiedLeads,
      }
    : null;

  const grades = mergeAndSortGrades(
    campusRows.filter(k => !isCampusWideGrade(k.grade)).map(k => k.grade),
    []
  );
  const allocations: GradeAllocation[] = grades
    .map(grade => {
      const res = resolveScopedKpiTargets({ kpiTargets: campusRows, campus, gradeFilter: grade });
      return {
        grade,
        targetLeads: res.targetLeads,
        targetQualifiedLeads: res.targetQualifiedLeads,
        hasAny: res.hasAnyTarget,
      };
    })
    .filter(a => a.hasAny)
    .map(({ grade, targetLeads, targetQualifiedLeads }) => ({ grade, targetLeads, targetQualifiedLeads }));

  const allocatedLeads = allocations.reduce((s, a) => s + a.targetLeads, 0);
  const allocatedQualifiedLeads = allocations.reduce((s, a) => s + a.targetQualifiedLeads, 0);
  const unallocatedLeads = official ? official.targetLeads - allocatedLeads : null;
  const unallocatedQualifiedLeads = official
    ? official.targetQualifiedLeads - allocatedQualifiedLeads
    : null;

  return {
    campus,
    official,
    allocations,
    allocatedLeads,
    allocatedQualifiedLeads,
    unallocatedLeads,
    unallocatedQualifiedLeads,
    remainingGrades: mergeAndSortGrades(allGrades, []).filter(
      g => !allocations.some(a => a.grade.toUpperCase() === g.toUpperCase())
    ),
    overAllocated:
      (unallocatedLeads !== null && unallocatedLeads < 0) ||
      (unallocatedQualifiedLeads !== null && unallocatedQualifiedLeads < 0),
  };
}

// ---------------------------------------------------------------------------
// DEW-304: dashboard KPI targets (overview / executive)
// ---------------------------------------------------------------------------

/** Campus value of an optional system-wide summary row in KpiTarget. */
export const SYSTEM_SCOPE_CAMPUS = 'ALL';
/** UI subtext when no KPI target exists for the selection. */
export const KPI_NOT_SET_LABEL = 'Chưa đặt KPI';

export type DashboardKpiScope = 'campus' | 'system_row' | 'campus_sum' | 'none';

export interface DashboardKpiTarget {
  /** null when no KpiTarget row matches (never a fabricated default). */
  targetLeads: number | null;
  targetQualifiedLeads: number | null;
  targetWl: number | null;
  monthlyBudget: number | null;
  scope: DashboardKpiScope;
  matchedTargets: ScopedKpiTargetLike[];
}

/**
 * Dashboard KPI targets are locked to grade = 'ALL' (per-grade targets are deferred).
 *  - Campus selected: that campus' official ALL/ALL row(s).
 *  - System-wide: a campus = 'ALL' summary row wins when it exists; otherwise the
 *    individual campus rows are summed. The two are never added together.
 *  - Nothing matches: every target is null (UI shows "Chưa đặt KPI").
 */
export function resolveDashboardKpiTarget<T extends ScopedKpiTargetLike>(params: {
  kpiTargets: T[];
  campus?: string;
  sourceFilter?: string;
}): DashboardKpiTarget {
  const campusWide = params.kpiTargets.filter(k => isCampusWideGrade(k.grade));
  const isSystemRow = (k: T) => k.campus.trim().toUpperCase() === SYSTEM_SCOPE_CAMPUS;

  let scope: DashboardKpiScope;
  let rows: T[];
  if (params.campus) {
    scope = 'campus';
    rows = campusWide.filter(k => k.campus === params.campus);
  } else {
    const systemRows = campusWide.filter(isSystemRow);
    if (systemRows.length > 0) {
      scope = 'system_row';
      rows = systemRows;
    } else {
      scope = 'campus_sum';
      rows = campusWide.filter(k => !isSystemRow(k));
    }
  }

  const resolved = resolveScopedKpiTargets({ kpiTargets: rows, sourceFilter: params.sourceFilter });
  if (!resolved.hasAnyTarget) {
    return {
      targetLeads: null,
      targetQualifiedLeads: null,
      targetWl: null,
      monthlyBudget: null,
      scope: 'none',
      matchedTargets: [],
    };
  }
  return {
    targetLeads: resolved.targetLeads,
    targetQualifiedLeads: resolved.targetQualifiedLeads,
    targetWl: resolved.targetWl,
    monthlyBudget: resolved.monthlyBudget,
    scope,
    matchedTargets: resolved.matchedTargets,
  };
}

/** actual / target * 100, or null when the target is missing or 0. */
export function attainmentPct(actual: number | null, target: number | null): number | null {
  if (actual === null || target === null || target <= 0) return null;
  return (actual / target) * 100;
}
