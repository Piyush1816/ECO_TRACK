-- ============================================================================
-- EcoTrack Migration 013: Configurable Default Demonstration Location Settings
-- Safe, idempotent, non-destructive extension to dispatch_settings (id = 1).
--
-- Notes:
-- - These defaults are strictly editable suggestions for new records/setup.
-- - Updating these defaults NEVER mutates historical pickup requests or
--   existing user profiles.
-- - A default service area or city is never treated as verified GPS coordinates.
-- ============================================================================

ALTER TABLE dispatch_settings
  ADD COLUMN IF NOT EXISTS default_citizen_pickup_location VARCHAR(255) NOT NULL
    DEFAULT 'Lovely Professional University (LPU), Phagwara, Punjab, India',
  ADD COLUMN IF NOT EXISTS default_partner_service_area VARCHAR(160) NOT NULL
    DEFAULT 'Lovely Professional University (LPU), Phagwara, Punjab, India',
  ADD COLUMN IF NOT EXISTS default_recycler_city VARCHAR(160) NOT NULL
    DEFAULT 'Jalandhar, Punjab, India';
