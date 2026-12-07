-- =============================================================================
-- EcoTrack – Migration 009: Admin-Authorized Recycling Batch Recovery
-- =============================================================================
-- Purpose:
--   Safely and idempotently introduces an auditable, Admin-authorized recovery
--   workflow for accidentally or incorrectly rejected recycling batches without
--   modifying or deleting any existing rejected batch, collection allocation,
--   or EPR ledger entry.
--
--   1. recycling_batch_recovery_authorizations:
--      - Records every explicit Admin authorization to reprocess a REJECTED batch.
--      - Captures original_batch_id, recycler_id, authorized_by (Admin),
--        mandatory recovery_reason, authorized_at, status, replacement_batch_id
--        (nullable until used), used_at, created_at, and updated_at.
--      - Enforces at most ONE active/used authorization per original batch via
--        partial unique index uq_recovery_active_or_used_per_original_batch.
--      - Enforces 1-to-1 replacement_batch_id uniqueness and USED state consistency.
--   2. recycling_batches relationship columns (non-destructive, nullable):
--      - replaces_batch_id: references the original REJECTED recycling batch.
--      - recovery_authorization_id: references the authorizing recovery record.
--      - Partial unique indexes guarantee one rejected batch and one recovery
--        authorization can never produce multiple replacement batches.
--   3. Preserves recycling_batch_items.collection_record_id UNIQUE and all
--      existing EPR ledger immutability rules untouched.
--
-- Execution order (non-destructive, idempotent):
--   psql -U <db_user> -d ecotrack -f backend/sql/009_recycling_batch_recovery.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. RECYCLING BATCH RECOVERY AUTHORIZATIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recycling_batch_recovery_authorizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_batch_id UUID NOT NULL REFERENCES recycling_batches(id) ON DELETE RESTRICT,
  recycler_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  authorized_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recovery_reason TEXT NOT NULL
    CHECK (char_length(trim(recovery_reason)) >= 5),
  authorized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(24) NOT NULL DEFAULT 'AUTHORIZED'
    CHECK (status IN ('AUTHORIZED', 'USED', 'REVOKED', 'EXPIRED')),
  replacement_batch_id UUID UNIQUE REFERENCES recycling_batches(id) ON DELETE RESTRICT,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_recovery_replacement_distinct CHECK (
    replacement_batch_id IS NULL OR replacement_batch_id <> original_batch_id
  ),
  CONSTRAINT chk_recovery_used_state CHECK (
    (status = 'USED' AND replacement_batch_id IS NOT NULL AND used_at IS NOT NULL)
    OR (status <> 'USED' AND replacement_batch_id IS NULL AND used_at IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_recovery_active_or_used_per_original_batch
  ON recycling_batch_recovery_authorizations (original_batch_id)
  WHERE status IN ('AUTHORIZED', 'USED');

CREATE INDEX IF NOT EXISTS idx_recovery_auth_original_batch
  ON recycling_batch_recovery_authorizations (original_batch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_recovery_auth_recycler_status
  ON recycling_batch_recovery_authorizations (recycler_id, status, authorized_at DESC);

CREATE INDEX IF NOT EXISTS idx_recovery_auth_admin
  ON recycling_batch_recovery_authorizations (authorized_by, authorized_at DESC);

DROP TRIGGER IF EXISTS trg_batch_recovery_authorizations_updated_at
  ON recycling_batch_recovery_authorizations;
CREATE TRIGGER trg_batch_recovery_authorizations_updated_at
  BEFORE UPDATE ON recycling_batch_recovery_authorizations
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. REPLACEMENT BATCH AUDIT LINKAGE ON RECYCLING_BATCHES
-- -----------------------------------------------------------------------------
ALTER TABLE recycling_batches
  ADD COLUMN IF NOT EXISTS replaces_batch_id UUID
    REFERENCES recycling_batches(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS recovery_authorization_id UUID
    REFERENCES recycling_batch_recovery_authorizations(id) ON DELETE RESTRICT;

ALTER TABLE recycling_batches
  DROP CONSTRAINT IF EXISTS chk_recycling_batch_replaces_distinct;

ALTER TABLE recycling_batches
  ADD CONSTRAINT chk_recycling_batch_replaces_distinct CHECK (
    replaces_batch_id IS NULL OR replaces_batch_id <> id
  );

ALTER TABLE recycling_batches
  DROP CONSTRAINT IF EXISTS chk_recycling_batch_recovery_pair;

ALTER TABLE recycling_batches
  ADD CONSTRAINT chk_recycling_batch_recovery_pair CHECK (
    (replaces_batch_id IS NULL AND recovery_authorization_id IS NULL)
    OR (replaces_batch_id IS NOT NULL AND recovery_authorization_id IS NOT NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_recycling_batches_replaces_batch_id
  ON recycling_batches (replaces_batch_id)
  WHERE replaces_batch_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_recycling_batches_recovery_auth_id
  ON recycling_batches (recovery_authorization_id)
  WHERE recovery_authorization_id IS NOT NULL;

COMMIT;
