-- Migration: 20261210_add_adset_destination_type
-- Description: Additive. Adds AdSet."destinationType" (Meta `destination_type`, DEW-302)
-- used to classify the conversion channel (Messenger / LeadAds / Conversion).
-- Generated with `prisma migrate diff`, made idempotent. Nullable, no backfill:
-- the value is filled by the next Meta sync; legacy rows fall back to actionsJson
-- and Campaign.objective at query time.

BEGIN;

ALTER TABLE "AdSet" ADD COLUMN IF NOT EXISTS "destinationType" TEXT;

COMMIT;
