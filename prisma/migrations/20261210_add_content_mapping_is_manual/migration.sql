-- Migration: 20261210_add_content_mapping_is_manual
-- Description: Additive. Adds ContentMapping."isManual" (DEW-202) so the V1
-- auto-classification sweep never overwrites a user's manual mapping.
-- Generated with `prisma migrate diff` (HEAD schema -> current schema), then made
-- idempotent and extended with a protective backfill.

BEGIN;

ALTER TABLE "ContentMapping" ADD COLUMN IF NOT EXISTS "isManual" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: rows that a user already set by hand (campus or content code saved
-- through POST /api/content-mappings, recorded as UPSERT_CONTENT_MAPPING in the
-- audit log) are protected. Note-only saves do not count as a classification
-- override. Rows created by the legacy auto-parser or the demo seed stay automatic.
UPDATE "ContentMapping" cm
SET "isManual" = true
WHERE cm."isManual" = false
  AND EXISTS (
    SELECT 1
    FROM "AuditLog" a
    WHERE a."action" = 'UPSERT_CONTENT_MAPPING'
      AND a."entityType" = 'CONTENT_MAPPING'
      AND a."entityId" = cm."id"
      AND (a."afterJson" LIKE '%"campus":%' OR a."afterJson" LIKE '%"contentId":%')
  );

COMMIT;
