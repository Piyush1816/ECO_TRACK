-- =============================================================================
-- EcoTrack – Migration 005: Admin Verification, Assignment & User Audit (Stage 7)
-- =============================================================================
-- Purpose:
--   Safely extends the schema from migrations 001-004 without altering or
--   breaking previously initialized databases:
--     1. pickup_assignment_logs: Immutable audit history of every admin pickup
--        partner assignment and reassignment (previous partner, new partner,
--        acting admin, reason, timestamp).
--     2. collection_records review metadata: Adds verified_at (TIMESTAMPTZ) and
--        review_reason (TEXT) so admin review timestamps and reasons are stored
--        without overwriting partner collection notes.
--     3. recycling_batches review metadata: Adds review_reason (TEXT) alongside
--        existing verified_by and verified_at columns.
--     4. user_status_audit_logs: Immutable audit trail for admin account
--        activation and deactivation actions.
--
-- Execution order (non-destructive, idempotent):
--   psql -U <db_user> -d ecotrack -f backend/sql/005_admin_management.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. PICKUP ASSIGNMENT LOGS (Auditable history of partner assignments)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pickup_assignment_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pickup_request_id UUID NOT NULL REFERENCES pickup_requests(id) ON DELETE RESTRICT,
  previous_partner_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  new_partner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pickup_assignment_logs_pickup
  ON pickup_assignment_logs (pickup_request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pickup_assignment_logs_new_partner
  ON pickup_assignment_logs (new_partner_id);

CREATE INDEX IF NOT EXISTS idx_pickup_assignment_logs_admin
  ON pickup_assignment_logs (assigned_by);

-- -----------------------------------------------------------------------------
-- 2. COLLECTION RECORDS REVIEW METADATA (Non-destructive nullable additions)
-- -----------------------------------------------------------------------------
ALTER TABLE collection_records
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_reason TEXT;

ALTER TABLE collection_records
  DROP CONSTRAINT IF EXISTS chk_collection_review_reason_length;

ALTER TABLE collection_records
  ADD CONSTRAINT chk_collection_review_reason_length CHECK (
    review_reason IS NULL OR char_length(trim(review_reason)) >= 5
  );

-- -----------------------------------------------------------------------------
-- 3. RECYCLING BATCHES REVIEW METADATA (Non-destructive nullable addition)
-- -----------------------------------------------------------------------------
ALTER TABLE recycling_batches
  ADD COLUMN IF NOT EXISTS review_reason TEXT;

ALTER TABLE recycling_batches
  DROP CONSTRAINT IF EXISTS chk_recycling_review_reason_length;

ALTER TABLE recycling_batches
  ADD CONSTRAINT chk_recycling_review_reason_length CHECK (
    review_reason IS NULL OR char_length(trim(review_reason)) >= 5
  );

-- -----------------------------------------------------------------------------
-- 4. USER STATUS AUDIT LOGS (Immutable audit trail for account status changes)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_status_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_is_active BOOLEAN NOT NULL,
  new_is_active BOOLEAN NOT NULL,
  changed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_user_status_changed CHECK (previous_is_active <> new_is_active)
);

CREATE INDEX IF NOT EXISTS idx_user_status_audit_target
  ON user_status_audit_logs (target_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_status_audit_changed_by
  ON user_status_audit_logs (changed_by);

COMMIT;
