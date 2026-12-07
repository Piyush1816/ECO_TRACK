-- =============================================================================
-- EcoTrack Migration 011: Pickup Request Idempotency Key (Additive & Safe)
-- =============================================================================
-- Adds an optional nullable `idempotency_key` column to `pickup_requests` and a
-- partial unique index scoped per citizen `(citizen_id, idempotency_key)`.
-- Prevents duplicate pickup creation on double-clicks, network retries, or
-- repeated AI intake confirmation calls without altering existing records.
-- =============================================================================

ALTER TABLE pickup_requests
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pickup_requests_citizen_idempotency
  ON pickup_requests (citizen_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
