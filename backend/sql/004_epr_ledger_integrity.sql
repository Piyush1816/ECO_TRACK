-- =============================================================================
-- EcoTrack – Migration 004: EPR Ledger Audit & Immutability Integrity (Stage 6)
-- =============================================================================
-- Purpose:
--   Hardens epr_ledger created in 001_schema.sql without altering existing
--   columns or breaking prior migrations:
--     1. Partial unique index preventing duplicate CREDIT_ISSUED entries for
--        the same recycling_batch_id (even under concurrent admin requests).
--     2. Partial unique index preventing duplicate REVERSAL entries against
--        the same related_ledger_id.
--     3. BEFORE UPDATE OR DELETE trigger enforcing append-only immutability on
--        epr_ledger at the PostgreSQL database level.
--
-- Execution order (non-destructive, idempotent):
--   psql -U <db_user> -d ecotrack -f backend/sql/004_epr_ledger_integrity.sql
-- =============================================================================

BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_epr_ledger_credit_issued_per_batch
  ON epr_ledger (recycling_batch_id)
  WHERE entry_type = 'CREDIT_ISSUED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_epr_ledger_single_reversal_per_entry
  ON epr_ledger (related_ledger_id)
  WHERE entry_type = 'REVERSAL';

CREATE OR REPLACE FUNCTION prevent_epr_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'epr_ledger entries are immutable and cannot be updated or deleted; record a linked ADJUSTMENT or REVERSAL entry instead.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_epr_ledger_immutable ON epr_ledger;
CREATE TRIGGER trg_epr_ledger_immutable
  BEFORE UPDATE OR DELETE ON epr_ledger
  FOR EACH ROW
  EXECUTE FUNCTION prevent_epr_ledger_mutation();

COMMIT;
