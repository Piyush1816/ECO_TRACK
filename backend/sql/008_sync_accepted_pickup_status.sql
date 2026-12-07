-- =============================================================================
-- EcoTrack – Migration 008: Synchronize Legacy Accepted Pickup Statuses
-- =============================================================================
-- Purpose:
--   Safely and idempotently reconciles any pickup_requests rows that were
--   accepted under the pre-Stage-9 schema (where acceptance recorded
--   partner_accepted_at while leaving status = 'ASSIGNED') so they use the
--   canonical Stage 9 status = 'ACCEPTED', and synchronizes dispatch_assignments
--   without creating duplicate offers or modifying/deleting any user or pickup
--   records.
--
-- Non-destructive & idempotent:
--   psql -U <db_user> -d ecotrack -f backend/sql/008_sync_accepted_pickup_status.sql
-- =============================================================================

BEGIN;

-- 1. Promote any accepted pickup still carrying legacy status 'ASSIGNED' to 'ACCEPTED'
UPDATE pickup_requests
SET status = 'ACCEPTED',
    acceptance_expires_at = NULL
WHERE status = 'ASSIGNED'
  AND assigned_partner_id IS NOT NULL
  AND partner_accepted_at IS NOT NULL;

-- 2. Synchronize any still-PENDING dispatch_assignments rows for pickups already
--    accepted or progressed further in the logistics lifecycle
UPDATE dispatch_assignments da
SET offer_status = 'ACCEPTED',
    responded_at = COALESCE(da.responded_at, pr.partner_accepted_at, NOW())
FROM pickup_requests pr
WHERE da.pickup_request_id = pr.id
  AND da.partner_id = pr.assigned_partner_id
  AND da.offer_status = 'PENDING'
  AND (
    pr.partner_accepted_at IS NOT NULL
    OR pr.status IN (
      'ACCEPTED',
      'PICKUP_IN_PROGRESS',
      'COLLECTED',
      'DELIVERY_IN_PROGRESS',
      'AWAITING_RECYCLER_VERIFICATION',
      'DELIVERED',
      'RECYCLED'
    )
  );

-- 3. For pre-Stage-9 accepted pickups that have no active dispatch_assignments row yet,
--    insert a single ACCEPTED record while respecting uq_dispatch_active_offer_per_pickup
INSERT INTO dispatch_assignments (
  pickup_request_id,
  partner_id,
  assignment_source,
  offer_status,
  distance_km,
  responded_at,
  notes
)
SELECT
  pr.id,
  pr.assigned_partner_id,
  'ADMIN_MANUAL',
  'ACCEPTED',
  pr.assignment_distance_km,
  COALESCE(pr.partner_accepted_at, pr.updated_at, NOW()),
  'Backfilled accepted assignment status during Stage 9 synchronization.'
FROM pickup_requests pr
WHERE pr.status = 'ACCEPTED'
  AND pr.assigned_partner_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM dispatch_assignments da
    WHERE da.pickup_request_id = pr.id
      AND da.offer_status IN ('PENDING', 'ACCEPTED')
  );

COMMIT;
