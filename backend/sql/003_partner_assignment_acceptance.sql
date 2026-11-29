-- =============================================================================
-- EcoTrack – Migration 003: Collection Partner Assignment Acceptance (Stage 5)
-- =============================================================================
-- Purpose:
--   Stage 2 (001_schema.sql) modeled pickup_requests.status as:
--     ('PENDING', 'ASSIGNED', 'COLLECTED', 'RECYCLED', 'CANCELLED')
--   without a dedicated timestamp indicating when an assigned collection partner
--   explicitly accepted the assignment.
--
--   Rather than mutating the existing status enum (which preserves full
--   compatibility with Stage 4 citizen cancellation and chk_pickup_partner_assignment),
--   this migration safely adds:
--     1. pickup_requests.partner_accepted_at (TIMESTAMPTZ, nullable, default NULL)
--     2. CHECK constraint chk_pickup_partner_acceptance ensuring acceptance can
--        only be recorded when assigned_partner_id IS NOT NULL
--     3. Index idx_pickup_requests_partner_accepted for partner queue queries
--
-- Execution order (non-destructive, idempotent):
--   psql -U <db_user> -d ecotrack -f backend/sql/003_partner_assignment_acceptance.sql
-- =============================================================================

BEGIN;

ALTER TABLE pickup_requests
  ADD COLUMN IF NOT EXISTS partner_accepted_at TIMESTAMPTZ;

ALTER TABLE pickup_requests
  DROP CONSTRAINT IF EXISTS chk_pickup_partner_acceptance;

ALTER TABLE pickup_requests
  ADD CONSTRAINT chk_pickup_partner_acceptance CHECK (
    partner_accepted_at IS NULL
    OR assigned_partner_id IS NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_pickup_requests_partner_accepted
  ON pickup_requests (assigned_partner_id, partner_accepted_at);

COMMIT;
