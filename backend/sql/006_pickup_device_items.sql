-- =============================================================================
-- EcoTrack – Migration 006: Structured Multi-Device Items for Pickup Requests
-- =============================================================================
-- Purpose:
--   Adds an optional structured JSONB column `device_items` to `pickup_requests`
--   so citizens can record multiple electronic devices with individual positive
--   integer quantities (e.g., [{"name":"Adapter","quantity":1},{"name":"Laptop","quantity":2}]).
--
-- Backward compatibility:
--   - Preserves the existing `items_summary TEXT NOT NULL` column and its CHECK
--     constraint (`char_length(trim(items_summary)) >= 4`).
--   - Existing legacy rows remain untouched with `device_items = NULL` and their
--     original plain-text `items_summary` preserved.
--   - New and updated multi-device requests populate both `device_items` (JSONB)
--     and a human-readable `items_summary` string (e.g., "Adapter (1x), Laptop (2x)")
--     so existing search filters and reports continue working seamlessly.
--
-- Execution order (safe, non-destructive, idempotent):
--   psql -U <db_user> -d ecotrack -f backend/sql/006_pickup_device_items.sql
-- =============================================================================

BEGIN;

ALTER TABLE pickup_requests
  ADD COLUMN IF NOT EXISTS device_items JSONB;

ALTER TABLE pickup_requests
  DROP CONSTRAINT IF EXISTS chk_pickup_device_items_array;

ALTER TABLE pickup_requests
  ADD CONSTRAINT chk_pickup_device_items_array CHECK (
    device_items IS NULL
    OR (
      jsonb_typeof(device_items) = 'array'
      AND jsonb_array_length(device_items) >= 1
      AND jsonb_array_length(device_items) <= 50
    )
  );

COMMIT;
