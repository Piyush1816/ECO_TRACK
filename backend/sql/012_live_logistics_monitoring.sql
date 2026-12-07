-- ============================================================================
-- EcoTrack Migration 012: Live Logistics Agent & Autonomous Journey Monitoring
-- Safe, idempotent, non-destructive extensions for:
-- 1. Collection Partner explicit location sharing toggle & accuracy telemetry
-- 2. Granular pickup & recycler arrival / collection start timestamps + exception resolution
-- 3. Autonomous journey monitor SLA thresholds & pause/resume automation flag
-- 4. Bounded partner_location_logs table for active journey telemetry & route deviation analysis
-- ============================================================================

-- 1. Extend users with explicit browser location sharing toggle and GPS accuracy
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS location_sharing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS location_accuracy_m NUMERIC(8, 2);

-- 2. Extend pickup_requests with granular journey milestone timestamps & exception resolution fields
ALTER TABLE pickup_requests
  ADD COLUMN IF NOT EXISTS arrived_at_pickup_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS collection_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS arrived_at_recycler_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exception_resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exception_resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS exception_resolution_notes TEXT;

-- 3. Extend dispatch_settings with automation pause flag and live monitoring thresholds
ALTER TABLE dispatch_settings
  ADD COLUMN IF NOT EXISTS automation_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS stale_location_threshold_minutes INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS journey_start_delay_minutes INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS pickup_transit_delay_minutes INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS delivery_transit_delay_minutes INTEGER NOT NULL DEFAULT 90;

-- 4. Bounded partner location history table for active journeys & route deviation checks
CREATE TABLE IF NOT EXISTS partner_location_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pickup_request_id UUID REFERENCES pickup_requests(id) ON DELETE SET NULL,
  latitude NUMERIC(9, 6) NOT NULL CHECK (latitude >= -90 AND latitude <= 90),
  longitude NUMERIC(9, 6) NOT NULL CHECK (longitude >= -180 AND longitude <= 180),
  accuracy_m NUMERIC(8, 2),
  source VARCHAR(24) NOT NULL DEFAULT 'BROWSER_GPS',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_location_logs_partner_recorded
  ON partner_location_logs (partner_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_partner_location_logs_pickup_recorded
  ON partner_location_logs (pickup_request_id, recorded_at DESC);
