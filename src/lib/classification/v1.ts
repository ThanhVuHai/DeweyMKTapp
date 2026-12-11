/**
 * Campaign Classification Engine — V1 (pure functions, no DB access).
 *
 * Spec: docs/classification-rules.md
 *  - Campus is detected from the CAMPAIGN name only (never the Ad name).
 *  - Five campus codes, case-insensitive, matched on token boundaries so that a
 *    code embedded in a longer word is never picked up.
 *  - HO is a standalone campus: it is never split or allocated to other campuses.
 *  - >= 2 distinct codes  -> CONFLICT (campus left empty, needs manual review).
 *  - 0 codes              -> UNMAPPED.
 *  - Content ID + format come from a [CT]<n>[VMDBG]<n> token in the Ad name
 *    (legacy fallback: CONTENT_CODE_CONTENT_NAME_NICHE). Grade is NOT classified
 *    at the Ad level in V1.
 */

export const CAMPUS_CODE_MAP = {
  deweyho: 'HO',
  deweytht: 'THT',
  deweycg: 'CG',
  deweyop: 'OP',
  deweyhp: 'HP',
} as const;

export type CampusCode = (typeof CAMPUS_CODE_MAP)[keyof typeof CAMPUS_CODE_MAP];

/** All campuses supported by the V1 classifier, in display order. */
export const V1_CAMPUSES: readonly CampusCode[] = ['CG', 'THT', 'HP', 'OP', 'HO'];

/** Campuses that are classified independently and never receive allocated spend. */
export const STANDALONE_CAMPUSES: ReadonlySet<CampusCode> = new Set<CampusCode>(['HO']);

export type CampusClassificationStatus = 'MAPPED' | 'CONFLICT' | 'UNMAPPED';

export interface CampusClassification {
  status: CampusClassificationStatus;
  /** Set only when status === 'MAPPED'. */
  campus: CampusCode | null;
  /** Distinct campuses detected, in order of first appearance. */
  matchedCampuses: CampusCode[];
  /** True when the campus is standalone (HO) and must not be allocated. */
  standalone: boolean;
}

// A token boundary is anything that is not an ASCII letter or digit (underscore,
// space, dash, dot, pipe, Vietnamese letters, ...). Lookarounds keep the match
// exact: "deweycg" matches in "NAM_DEWEYCG_LEAD" but not in "XDEWEYCG" or "DEWEYCG2".
const CAMPUS_TOKEN_REGEX = new RegExp(
  `(?<![a-z0-9])(${Object.keys(CAMPUS_CODE_MAP).join('|')})(?![a-z0-9])`,
  'gi'
);

export function isCampusCode(value: unknown): value is CampusCode {
  return typeof value === 'string' && (V1_CAMPUSES as readonly string[]).includes(value);
}

export function classifyCampusFromCampaignName(campaignName: string | null | undefined): CampusClassification {
  const matched: CampusCode[] = [];
  if (campaignName) {
    for (const m of campaignName.matchAll(CAMPUS_TOKEN_REGEX)) {
      const campus = CAMPUS_CODE_MAP[m[1].toLowerCase() as keyof typeof CAMPUS_CODE_MAP];
      if (!matched.includes(campus)) matched.push(campus);
    }
  }

  if (matched.length === 1) {
    const campus = matched[0];
    return { status: 'MAPPED', campus, matchedCampuses: matched, standalone: STANDALONE_CAMPUSES.has(campus) };
  }
  return {
    status: matched.length === 0 ? 'UNMAPPED' : 'CONFLICT',
    campus: null,
    matchedCampuses: matched,
    standalone: false,
  };
}

/** CONTENT_CODE, e.g. C012, C46V46, C41.2D41.2 (spec: C[0-9]+[VDIP]?[0-9]*, decimals allowed). */
const CONTENT_CODE_REGEX = /^C\d+(?:\.\d+)?(?:[VDIP]\d+(?:\.\d+)?)?$/i;

export interface AdNameParseResult {
  valid: boolean;
  contentCode: string | null;
  contentName: string | null;
  niche: string | null;
  /** Why the name does not follow the V1 convention (only when valid === false). */
  reason?: 'EMPTY' | 'SEGMENT_COUNT' | 'INVALID_CONTENT_CODE' | 'EMPTY_SEGMENT';
}

export function isValidContentCode(code: string): boolean {
  return CONTENT_CODE_REGEX.test(code.trim());
}

/**
 * Parse an Ad name with the V1 convention CONTENT_CODE_CONTENT_NAME_NICHE.
 * Exactly three underscore-separated, non-empty segments are required; the
 * content name and niche may contain spaces and Vietnamese characters.
 */
export function parseAdNameV1(adName: string | null | undefined): AdNameParseResult {
  const invalid = (reason: AdNameParseResult['reason']): AdNameParseResult => ({
    valid: false,
    contentCode: null,
    contentName: null,
    niche: null,
    reason,
  });

  const trimmed = (adName ?? '').trim();
  if (!trimmed) return invalid('EMPTY');

  const segments = trimmed.split('_').map((s) => s.trim());
  if (segments.length !== 3) return invalid('SEGMENT_COUNT');
  if (segments.some((s) => s.length === 0)) return invalid('EMPTY_SEGMENT');

  const [code, contentName, niche] = segments;
  if (!isValidContentCode(code)) return invalid('INVALID_CONTENT_CODE');

  return { valid: true, contentCode: code.toUpperCase(), contentName, niche };
}

/**
 * Content ID + media format, matched anywhere in a name on token boundaries
 * (start/end, space, underscore or dash):
 *   T130M130_...                        -> T130M130 (VIDEO)
 *   C81.1V81_...                        -> C81.1V81 (VIDEO)
 *   C75G75_...                          -> C75G75   (COLLAGE)
 *   Check in Dewey_T253M253_Cơ sở vật chất -> T253M253 (VIDEO)
 * `T` is a legacy prefix equivalent to `C`; `M` is a legacy media code equivalent to `V`.
 */
export const CONTENT_ID_REGEX = /(?:^|[\s_-])([CT]\d+(?:\.\d+)?)([VMDBG])(\d+(?:\.\d+)?)(?=$|[\s_-])/i;

/**
 * Media code -> ContentMapping.format. Values match the Content Mapping modal options
 * (VIDEO / IMAGE = "Ảnh đơn" / ALBUM / COLLAGE = "Ảnh ghép").
 */
export const CONTENT_FORMAT_BY_CODE = {
  V: 'VIDEO',
  M: 'VIDEO', // legacy media code
  D: 'IMAGE',
  B: 'ALBUM',
  G: 'COLLAGE',
} as const;

export type ContentFormat = (typeof CONTENT_FORMAT_BY_CODE)[keyof typeof CONTENT_FORMAT_BY_CODE];

export interface ContentIdMatch {
  contentId: string;
  formatCode: keyof typeof CONTENT_FORMAT_BY_CODE;
  format: ContentFormat;
}

export function extractContentId(name: string | null | undefined): ContentIdMatch | null {
  if (!name) return null;
  const match = CONTENT_ID_REGEX.exec(name);
  if (!match) return null;
  const formatCode = match[2].toUpperCase() as keyof typeof CONTENT_FORMAT_BY_CODE;
  return {
    contentId: (match[1] + match[2] + match[3]).toUpperCase(),
    formatCode,
    format: CONTENT_FORMAT_BY_CODE[formatCode],
  };
}

/**
 * contentId/format detected from an Ad name: the token rule above first, then the
 * legacy CONTENT_CODE_CONTENT_NAME_NICHE parse (e.g. `C012_...`, no format).
 */
export function detectContentFromAdName(adName: string | null | undefined): {
  contentId: string | null;
  format: ContentFormat | null;
} {
  const token = extractContentId(adName);
  if (token) return { contentId: token.contentId, format: token.format };
  return { contentId: parseAdNameV1(adName).contentCode, format: null };
}

export interface AutoMappingFields {
  campus: CampusCode | null;
  contentId: string | null;
  format: ContentFormat | null;
}

/** Only the fields an automatic sweep is allowed to write on an existing mapping. */
export interface MappingPatch {
  campus?: CampusCode | null;
  contentId?: string;
  format?: ContentFormat;
}

export interface ExistingMappingState {
  isManual: boolean;
  campus: string | null;
  contentId: string | null;
  format?: string | null;
}

export type MappingDecision =
  | { action: 'skip_manual' }
  | { action: 'unchanged' }
  | { action: 'skip_empty' }
  | { action: 'create'; fields: AutoMappingFields }
  | { action: 'update'; patch: MappingPatch; manual: boolean };

const isBlank = (value: string | null | undefined) => value === null || value === undefined || value === '';

/**
 * Decide what the automatic sweep may do for one Ad.
 *  - Campus is owned by the campaign classification on automatic mappings:
 *    renaming a campaign (e.g. UNMAPPED -> deweyop) updates it; CONFLICT/UNMAPPED
 *    clears it. Campus is never written on an isManual mapping.
 *  - contentId and format are only FILLED when currently null/empty, also on
 *    isManual mappings; an existing value is never overwritten.
 *  - No mapping is created for an Ad that yields neither a campus nor a code.
 */
export function decideAutoMapping(
  existing: ExistingMappingState | null,
  campaignName: string | null | undefined,
  adName: string | null | undefined
): MappingDecision {
  const campus = classifyCampusFromCampaignName(campaignName).campus;
  const { contentId, format } = detectContentFromAdName(adName);

  if (!existing) {
    if (!campus && !contentId) return { action: 'skip_empty' };
    return { action: 'create', fields: { campus, contentId, format } };
  }

  const patch: MappingPatch = {};
  if (!existing.isManual && campus !== existing.campus) patch.campus = campus;
  if (contentId && isBlank(existing.contentId)) patch.contentId = contentId;
  if (format && isBlank(existing.format)) patch.format = format;

  if (Object.keys(patch).length === 0) {
    return existing.isManual ? { action: 'skip_manual' } : { action: 'unchanged' };
  }
  return { action: 'update', patch, manual: existing.isManual };
}
