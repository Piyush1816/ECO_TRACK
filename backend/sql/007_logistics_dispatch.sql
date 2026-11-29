-- =============================================================================
-- EcoTrack – Migration 007: Intelligent Dispatch & End-to-End Partner Logistics
-- (Stage 9)
-- =============================================================================
-- Purpose:
--   Non-destructively extends the Stages 1-8 PostgreSQL schema to support:
--     1. Extended pickup_requests lifecycle statuses & optional pickup coordinates,
--        service area, designated recycler, dispatch distance & stage timestamps.
--     2. Collection Partner availability, coordinates, service area/radius,
--        workload limit, and Recycler facility location metadata on users.
--     3. dispatch_assignments table tracking every automatic/manual offer,
--        acceptance, rejection (with reason), timeout, and preventing duplicate
--        concurrent active partner offers per pickup.
--     4. pickup_logistics_events append-only audit & citizen timeline table.
--     5. delivery_records table tracking the same partner's transport of
--        collected e-waste to the designated recycling centre and the
--        recycler's independent received-weight verification & discrepancy log.
--     6. notifications table for persisted database-backed in-app notifications.
--     7. dispatch_settings single-row operational config table.
--
-- Backward compatibility:
--   - Preserves all existing rows and Stage 1-8 columns/tables untouched.
--   - Legacy pickup statuses ('PENDING', 'ASSIGNED', 'COLLECTED', 'RECYCLED',
--     'CANCELLED') remain valid.
--   - Existing collection_records without delivery_records remain eligible for
--     recycling batches once verified.
--
-- Execution order (safe, non-destructive, idempotent):
--   psql -U <db_user> -d ecotrack -f backend/sql/007_logistics_dispatch.sql
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. EXTEND USERS (Partner availability/location & Recycler facility profile)
-- -----------------------------------------------------------------------------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS availability_status VARCHAR(24) NOT NULL DEFAULT 'UNAVAILABLE',
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS service_area VARCHAR(120),
  ADD COLUMN IF NOT EXISTS service_radius_km NUMERIC(6, 2) NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS max_active_jobs INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS facility_name VARCHAR(160),
  ADD COLUMN IF NOT EXISTS facility_address TEXT,
  ADD COLUMN IF NOT EXISTS last_location_updated_at TIMESTAMPTZ;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_availability_status;
ALTER TABLE users
  ADD CONSTRAINT chk_users_availability_status CHECK (
    availability_status IN ('AVAILABLE', 'UNAVAILABLE')
  );

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_coordinates_pair;
ALTER TABLE users
  ADD CONSTRAINT chk_users_coordinates_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (
      latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND latitude >= -90 AND latitude <= 90
      AND longitude >= -180 AND longitude <= 180
    )
  );

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_service_radius;
ALTER TABLE users
  ADD CONSTRAINT chk_users_service_radius CHECK (
    service_radius_km > 0 AND service_radius_km <= 500
  );

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS chk_users_max_active_jobs;
ALTER TABLE users
  ADD CONSTRAINT chk_users_max_active_jobs CHECK (
    max_active_jobs >= 1 AND max_active_jobs <= 50
  );

CREATE INDEX IF NOT EXISTS idx_users_partner_dispatch
  ON users (role, is_active, availability_status);

-- -----------------------------------------------------------------------------
-- 2. EXTEND PICKUP REQUESTS (12-state lifecycle, location, recycler & timestamps)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  constraint_rec RECORD;
BEGIN
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.pickup_requests'::regclass
      AND contype = 'c'
      AND conname IN (
        'pickup_requests_status_check',
        'chk_pickup_requests_status',
        'chk_pickup_partner_assignment'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.pickup_requests DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
  END LOOP;
END $$;

ALTER TABLE pickup_requests
  ALTER COLUMN status TYPE VARCHAR(40);

ALTER TABLE pickup_requests
  ADD COLUMN IF NOT EXISTS pickup_latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS pickup_longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS service_area VARCHAR(120),
  ADD COLUMN IF NOT EXISTS assigned_recycler_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS assignment_distance_km NUMERIC(8, 2),
  ADD COLUMN IF NOT EXISTS acceptance_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pickup_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivery_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recycler_verified_at TIMESTAMPTZ;

ALTER TABLE pickup_requests
  ADD CONSTRAINT chk_pickup_requests_status CHECK (
    status IN (
      'PENDING',
      'UNASSIGNED',
      'ASSIGNED',
      'ACCEPTED',
      'PICKUP_IN_PROGRESS',
      'COLLECTED',
      'DELIVERY_IN_PROGRESS',
      'DELIVERED',
      'AWAITING_RECYCLER_VERIFICATION',
      'RECYCLED',
      'CANCELLED',
      'REASSIGNMENT_REQUIRED'
    )
  );

ALTER TABLE pickup_requests
  ADD CONSTRAINT chk_pickup_partner_assignment CHECK (
    (status IN ('PENDING', 'UNASSIGNED', 'REASSIGNMENT_REQUIRED') AND assigned_partner_id IS NULL)
    OR (
      status IN (
        'ASSIGNED',
        'ACCEPTED',
        'PICKUP_IN_PROGRESS',
        'COLLECTED',
        'DELIVERY_IN_PROGRESS',
        'DELIVERED',
        'AWAITING_RECYCLER_VERIFICATION',
        'RECYCLED'
      )
      AND assigned_partner_id IS NOT NULL
    )
    OR (status = 'CANCELLED')
  );

ALTER TABLE pickup_requests
  DROP CONSTRAINT IF EXISTS chk_pickup_coordinates_pair;
ALTER TABLE pickup_requests
  ADD CONSTRAINT chk_pickup_coordinates_pair CHECK (
    (pickup_latitude IS NULL AND pickup_longitude IS NULL)
    OR (
      pickup_latitude IS NOT NULL
      AND pickup_longitude IS NOT NULL
      AND pickup_latitude >= -90 AND pickup_latitude <= 90
      AND pickup_longitude >= -180 AND pickup_longitude <= 180
    )
  );

ALTER TABLE pickup_requests
  DROP CONSTRAINT IF EXISTS chk_pickup_assignment_distance;
ALTER TABLE pickup_requests
  ADD CONSTRAINT chk_pickup_assignment_distance CHECK (
    assignment_distance_km IS NULL OR assignment_distance_km >= 0
  );

CREATE INDEX IF NOT EXISTS idx_pickup_requests_recycler
  ON pickup_requests (assigned_recycler_id);

CREATE INDEX IF NOT EXISTS idx_pickup_requests_acceptance_expires
  ON pickup_requests (status, acceptance_expires_at)
  WHERE status = 'ASSIGNED';

-- -----------------------------------------------------------------------------
-- 3. EXTEND COLLECTION RECORDS (Collected device adjustments & proof metadata)
-- -----------------------------------------------------------------------------
ALTER TABLE collection_records
  ADD COLUMN IF NOT EXISTS collected_device_items JSONB,
  ADD COLUMN IF NOT EXISTS proof_photo_meta JSONB,
  ADD COLUMN IF NOT EXISTS proof_photo_data TEXT;

-- -----------------------------------------------------------------------------
-- 4. DISPATCH ASSIGNMENTS (Offer, acceptance, rejection & timeout history)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dispatch_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pickup_request_id UUID NOT NULL REFERENCES pickup_requests(id) ON DELETE RESTRICT,
  partner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assignment_source VARCHAR(24) NOT NULL
    CHECK (assignment_source IN ('AUTO_DISPATCH', 'AUTO_RETRY', 'ADMIN_MANUAL')),
  offer_status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (offer_status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'TIMED_OUT', 'REASSIGNED', 'CANCELLED')),
  distance_km NUMERIC(8, 2) CHECK (distance_km IS NULL OR distance_km >= 0),
  assigned_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  expires_at TIMESTAMPTZ,
  responded_at TIMESTAMPTZ,
  rejection_reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce at most ONE active (PENDING or ACCEPTED) partner offer per pickup
CREATE UNIQUE INDEX IF NOT EXISTS uq_dispatch_active_offer_per_pickup
  ON dispatch_assignments (pickup_request_id)
  WHERE offer_status IN ('PENDING', 'ACCEPTED');

CREATE INDEX IF NOT EXISTS idx_dispatch_assignments_pickup
  ON dispatch_assignments (pickup_request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dispatch_assignments_partner
  ON dispatch_assignments (partner_id, offer_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dispatch_assignments_expiry
  ON dispatch_assignments (offer_status, expires_at)
  WHERE offer_status = 'PENDING';

DROP TRIGGER IF EXISTS trg_dispatch_assignments_updated_at ON dispatch_assignments;
CREATE TRIGGER trg_dispatch_assignments_updated_at
  BEFORE UPDATE ON dispatch_assignments
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. PICKUP LOGISTICS EVENTS (Immutable chronological timeline & audit trail)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pickup_logistics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pickup_request_id UUID NOT NULL REFERENCES pickup_requests(id) ON DELETE RESTRICT,
  event_type VARCHAR(48) NOT NULL,
  actor_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(32),
  from_status VARCHAR(40),
  to_status VARCHAR(40),
  summary TEXT NOT NULL CHECK (char_length(trim(summary)) >= 3),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pickup_logistics_events_pickup
  ON pickup_logistics_events (pickup_request_id, created_at ASC);

CREATE OR REPLACE FUNCTION prevent_logistics_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'pickup_logistics_events is append-only; UPDATE and DELETE are prohibited.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pickup_logistics_events_immutable ON pickup_logistics_events;
CREATE TRIGGER trg_pickup_logistics_events_immutable
  BEFORE UPDATE OR DELETE ON pickup_logistics_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_logistics_event_mutation();

-- -----------------------------------------------------------------------------
-- 6. DELIVERY RECORDS (Partner-to-Recycler handover & receipt verification)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS delivery_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pickup_request_id UUID NOT NULL UNIQUE REFERENCES pickup_requests(id) ON DELETE RESTRICT,
  collection_record_id UUID NOT NULL UNIQUE REFERENCES collection_records(id) ON DELETE RESTRICT,
  collection_partner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recycler_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  delivered_weight_kg NUMERIC(10, 3)
    CHECK (delivered_weight_kg IS NULL OR (delivered_weight_kg > 0 AND delivered_weight_kg <= 10000)),
  received_weight_kg NUMERIC(10, 3)
    CHECK (received_weight_kg IS NULL OR (received_weight_kg > 0 AND received_weight_kg <= 10000)),
  weight_discrepancy_kg NUMERIC(10, 3),
  delivery_status VARCHAR(32) NOT NULL DEFAULT 'IN_TRANSIT'
    CHECK (delivery_status IN ('IN_TRANSIT', 'AWAITING_VERIFICATION', 'VERIFIED', 'REJECTED')),
  acknowledgement_ref VARCHAR(120),
  delivery_notes TEXT,
  proof_photo_meta JSONB,
  proof_photo_data TEXT,
  receipt_notes TEXT,
  rejection_reason TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  verified_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_delivery_verification_actor CHECK (
    (delivery_status IN ('IN_TRANSIT', 'AWAITING_VERIFICATION') AND verified_by IS NULL AND verified_at IS NULL)
    OR (delivery_status IN ('VERIFIED', 'REJECTED') AND verified_by IS NOT NULL AND verified_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_delivery_records_partner
  ON delivery_records (collection_partner_id, delivery_status);

CREATE INDEX IF NOT EXISTS idx_delivery_records_recycler
  ON delivery_records (recycler_id, delivery_status, created_at DESC);

DROP TRIGGER IF EXISTS trg_delivery_records_updated_at ON delivery_records;
CREATE TRIGGER trg_delivery_records_updated_at
  BEFORE UPDATE ON delivery_records
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. IN-APP NOTIFICATIONS (Database-backed per-user operational alerts)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(48) NOT NULL,
  title VARCHAR(160) NOT NULL CHECK (char_length(trim(title)) >= 2),
  message TEXT NOT NULL CHECK (char_length(trim(message)) >= 2),
  related_pickup_id UUID REFERENCES pickup_requests(id) ON DELETE SET NULL,
  related_delivery_id UUID REFERENCES delivery_records(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, is_read, created_at DESC);

-- -----------------------------------------------------------------------------
-- 8. DISPATCH SETTINGS (Single-row configurable server parameters)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dispatch_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  acceptance_timeout_minutes INTEGER NOT NULL DEFAULT 15
    CHECK (acceptance_timeout_minutes >= 1 AND acceptance_timeout_minutes <= 1440),
  max_active_jobs_per_partner INTEGER NOT NULL DEFAULT 3
    CHECK (max_active_jobs_per_partner >= 1 AND max_active_jobs_per_partner <= 50),
  default_service_radius_km NUMERIC(6, 2) NOT NULL DEFAULT 25
    CHECK (default_service_radius_km > 0 AND default_service_radius_km <= 500),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO dispatch_settings (id, acceptance_timeout_minutes, max_active_jobs_per_partner, default_service_radius_km)
VALUES (1, 15, 3, 25)
ON CONFLICT (id) DO NOTHING;

COMMIT;
