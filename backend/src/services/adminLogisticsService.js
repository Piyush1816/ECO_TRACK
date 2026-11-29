import { query, withTransaction, ensureLogisticsDispatchSchema } from '../config/db.js';
import {
  DISPATCH_ASSIGNMENT_SOURCES,
  DISPATCH_OFFER_STATUSES,
  LOGISTICS_EVENT_TYPES,
  NOTIFICATION_TYPES,
  PICKUP_STATUSES,
  ROLES,
} from '../utils/constants.js';
import { extractStoredDeviceItems } from '../utils/deviceItems.js';
import {
  ACTIVE_WORKLOAD_STATUSES,
  autoAssignPickupInTransaction,
  fetchPickupLogisticsEvents,
  getDispatchSettings,
  processExpiredAssignments,
  recordLogisticsEvent,
} from './dispatchService.js';
import { createNotification } from './notificationService.js';

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Returns database-derived Stage 9 operational logistics counters for the Admin Console.
 */
export async function getAdminLogisticsOverview() {
  await ensureLogisticsDispatchSchema();
  await processExpiredAssignments().catch(() => {});

  const [pickupRes, deliveryRes, partnerRes, overdueRes] = await Promise.all([
    query(
      `SELECT
         COUNT(*)::int AS total_requests,
         COUNT(*) FILTER (WHERE status IN ('PENDING', 'UNASSIGNED'))::int AS unassigned_requests,
         COUNT(*) FILTER (WHERE status = 'REASSIGNMENT_REQUIRED')::int AS reassignment_required,
         COUNT(*) FILTER (WHERE status = 'ASSIGNED')::int AS assigned_pending_acceptance,
         COUNT(*) FILTER (WHERE status = 'ACCEPTED')::int AS accepted_pickups,
         COUNT(*) FILTER (WHERE status = 'PICKUP_IN_PROGRESS')::int AS pickups_in_progress,
         COUNT(*) FILTER (WHERE status = 'COLLECTED')::int AS collected_pending_delivery,
         COUNT(*) FILTER (WHERE status = 'DELIVERY_IN_PROGRESS')::int AS deliveries_in_progress,
         COUNT(*) FILTER (WHERE status = 'AWAITING_RECYCLER_VERIFICATION')::int AS awaiting_recycler_verification,
         COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS verified_deliveries,
         COUNT(*) FILTER (WHERE status = 'RECYCLED')::int AS recycled_requests,
         COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_requests
       FROM pickup_requests`
    ),
    query(
      `SELECT
         COUNT(*)::int AS total_deliveries,
         COUNT(*) FILTER (WHERE delivery_status = 'IN_TRANSIT')::int AS in_transit,
         COUNT(*) FILTER (WHERE delivery_status = 'AWAITING_VERIFICATION')::int AS awaiting_verification,
         COUNT(*) FILTER (WHERE delivery_status = 'VERIFIED')::int AS verified,
         COUNT(*) FILTER (WHERE delivery_status = 'REJECTED')::int AS rejected
       FROM delivery_records`
    ),
    query(
      `SELECT
         COUNT(*)::int AS total_partners,
         COUNT(*) FILTER (WHERE is_active = TRUE AND availability_status = 'AVAILABLE')::int AS available_partners,
         COUNT(*) FILTER (WHERE is_active = TRUE AND availability_status = 'UNAVAILABLE')::int AS unavailable_partners,
         COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive_partners
       FROM users
       WHERE role = $1`,
      [ROLES.COLLECTION_PARTNER]
    ),
    query(
      `SELECT COUNT(*)::int AS overdue_assignments
       FROM pickup_requests
       WHERE status = 'ASSIGNED'
         AND partner_accepted_at IS NULL
         AND acceptance_expires_at IS NOT NULL
         AND acceptance_expires_at <= NOW()`
    ),
  ]);

  const p = pickupRes.rows[0] || {};
  const d = deliveryRes.rows[0] || {};
  const u = partnerRes.rows[0] || {};
  const o = overdueRes.rows[0] || {};

  return {
    totalRequests: Number(p.total_requests || 0),
    unassignedRequests: Number(p.unassigned_requests || 0),
    reassignmentRequired: Number(p.reassignment_required || 0),
    assignedPendingAcceptance: Number(p.assigned_pending_acceptance || 0),
    acceptedPickups: Number(p.accepted_pickups || 0),
    pickupsInProgress: Number(p.pickups_in_progress || 0),
    collectedPendingDelivery: Number(p.collected_pending_delivery || 0),
    deliveriesInProgress: Number(p.deliveries_in_progress || 0),
    awaitingRecyclerVerification: Number(p.awaiting_recycler_verification || 0),
    verifiedDeliveries: Number(p.verified_deliveries || 0),
    recycledRequests: Number(p.recycled_requests || 0),
    cancelledRequests: Number(p.cancelled_requests || 0),
    overdueAssignments: Number(o.overdue_assignments || 0),
    deliveries: {
      total: Number(d.total_deliveries || 0),
      inTransit: Number(d.in_transit || 0),
      awaitingVerification: Number(d.awaiting_verification || 0),
      verified: Number(d.verified || 0),
      rejected: Number(d.rejected || 0),
    },
    partners: {
      total: Number(u.total_partners || 0),
      available: Number(u.available_partners || 0),
      unavailable: Number(u.unavailable_partners || 0),
      inactive: Number(u.inactive_partners || 0),
    },
  };
}

/**
 * Lists all collection partners with availability, service area, coordinates presence,
 * active job workload, max concurrent job limit, and verified deliveries count.
 */
export async function listAdminPartnersStatus() {
  await ensureLogisticsDispatchSchema();

  const res = await query(
    `SELECT
       u.id,
       u.full_name,
       u.email,
       u.phone,
       u.is_active,
       u.availability_status,
       u.service_area,
       u.service_radius_km,
       u.max_active_jobs,
       u.latitude,
       u.longitude,
       u.last_location_updated_at,
       COALESCE(w.active_jobs_count, 0)::int AS active_jobs_count,
       COALESCE(d.completed_deliveries, 0)::int AS completed_deliveries
     FROM users u
     LEFT JOIN (
       SELECT assigned_partner_id, COUNT(*)::int AS active_jobs_count
       FROM pickup_requests
       WHERE assigned_partner_id IS NOT NULL
         AND status = ANY($1::text[])
       GROUP BY assigned_partner_id
     ) w ON w.assigned_partner_id = u.id
     LEFT JOIN (
       SELECT collection_partner_id, COUNT(*)::int AS completed_deliveries
       FROM delivery_records
       WHERE delivery_status = 'VERIFIED'
       GROUP BY collection_partner_id
     ) d ON d.collection_partner_id = u.id
     WHERE u.role = $2
     ORDER BY u.is_active DESC, u.availability_status ASC, active_jobs_count ASC, u.full_name ASC`,
    [ACTIVE_WORKLOAD_STATUSES, ROLES.COLLECTION_PARTNER]
  );

  return res.rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone ?? null,
    isActive: Boolean(r.is_active),
    availabilityStatus: r.availability_status || 'UNAVAILABLE',
    serviceArea: r.service_area ?? null,
    serviceRadiusKm: r.service_radius_km !== null ? Number(r.service_radius_km) : 25,
    maxActiveJobs: r.max_active_jobs !== null ? Number(r.max_active_jobs) : 3,
    activeJobsCount: Number(r.active_jobs_count || 0),
    completedDeliveries: Number(r.completed_deliveries || 0),
    hasCoordinates: r.latitude !== null && r.longitude !== null,
    latitude: r.latitude !== null ? Number(r.latitude) : null,
    longitude: r.longitude !== null ? Number(r.longitude) : null,
    lastLocationUpdatedAt: r.last_location_updated_at ?? null,
  }));
}

/**
 * Retrieves full dispatch history, manual assignment logs, timeline events, and
 * collection/delivery proof evidence for a specific pickup request (ADMIN only).
 */
export async function getAdminPickupLogisticsHistory({ pickupId }) {
  await ensureLogisticsDispatchSchema();

  const pickupRes = await query(
    `SELECT
       pr.id,
       pr.request_code,
       pr.status,
       pr.items_summary,
       pr.device_items,
       pr.estimated_weight_kg,
       pr.pickup_address,
       pr.service_area,
       pr.assignment_distance_km,
       pr.acceptance_expires_at,
       pr.partner_accepted_at,
       pr.pickup_started_at,
       pr.delivery_started_at,
       pr.delivered_at,
       pr.recycler_verified_at,
       pr.created_at,
       citizen.full_name AS citizen_name,
       citizen.email AS citizen_email,
       partner.id AS partner_id,
       partner.full_name AS partner_name,
       partner.email AS partner_email,
       recycler.id AS recycler_id,
       recycler.full_name AS recycler_name,
       recycler.facility_name AS recycler_facility_name,
       recycler.facility_address AS recycler_facility_address,
       cr.id AS collection_id,
       cr.actual_weight_kg,
       cr.collection_date,
       cr.verification_status AS collection_verification_status,
       cr.notes AS collection_notes,
       cr.collected_device_items,
       cr.proof_photo_meta AS collection_proof_meta,
       cr.proof_photo_data AS collection_proof_data,
       dr.id AS delivery_id,
       dr.delivery_status,
       dr.delivered_weight_kg,
       dr.received_weight_kg,
       dr.weight_discrepancy_kg,
       dr.acknowledgement_ref,
       dr.delivery_notes,
       dr.receipt_notes,
       dr.rejection_reason AS delivery_rejection_reason,
       dr.proof_photo_meta AS delivery_proof_meta,
       dr.proof_photo_data AS delivery_proof_data,
       dr.started_at AS delivery_started_record_at,
       dr.delivered_at AS delivery_delivered_record_at,
       dr.verified_at AS delivery_verified_record_at
     FROM pickup_requests pr
     INNER JOIN users citizen ON citizen.id = pr.citizen_id
     LEFT JOIN users partner ON partner.id = pr.assigned_partner_id
     LEFT JOIN users recycler ON recycler.id = pr.assigned_recycler_id
     LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
     LEFT JOIN delivery_records dr ON dr.pickup_request_id = pr.id
     WHERE pr.id = $1`,
    [pickupId]
  );

  if (pickupRes.rows.length === 0) {
    throw createHttpError(404, 'Pickup request not found.');
  }

  const row = pickupRes.rows[0];

  const [offersRes, manualLogsRes, events] = await Promise.all([
    query(
      `SELECT
         da.id,
         da.partner_id,
         p.full_name AS partner_name,
         p.email AS partner_email,
         da.assignment_source,
         da.offer_status,
         da.distance_km,
         da.expires_at,
         da.responded_at,
         da.rejection_reason,
         da.notes,
         da.created_at
       FROM dispatch_assignments da
       INNER JOIN users p ON p.id = da.partner_id
       WHERE da.pickup_request_id = $1
       ORDER BY da.created_at DESC`,
      [pickupId]
    ),
    query(
      `SELECT
         pal.id,
         pal.previous_partner_id,
         prev_p.full_name AS previous_partner_name,
         pal.new_partner_id,
         new_p.full_name AS new_partner_name,
         pal.assigned_by,
         admin_u.full_name AS assigned_by_name,
         pal.reason,
         pal.created_at
       FROM pickup_assignment_logs pal
       LEFT JOIN users prev_p ON prev_p.id = pal.previous_partner_id
       INNER JOIN users new_p ON new_p.id = pal.new_partner_id
       INNER JOIN users admin_u ON admin_u.id = pal.assigned_by
       WHERE pal.pickup_request_id = $1
       ORDER BY pal.created_at DESC`,
      [pickupId]
    ),
    fetchPickupLogisticsEvents(pickupId, { includeInternalMetadata: true }),
  ]);

  return {
    pickup: {
      id: row.id,
      requestCode: row.request_code,
      status: row.status,
      itemsSummary: row.items_summary,
      deviceItems: extractStoredDeviceItems(row.device_items),
      estimatedWeightKg: Number(row.estimated_weight_kg),
      pickupAddress: row.pickup_address,
      serviceArea: row.service_area ?? null,
      assignmentDistanceKm:
        row.assignment_distance_km !== null ? Number(row.assignment_distance_km) : null,
      acceptanceExpiresAt: row.acceptance_expires_at ?? null,
      citizen: { fullName: row.citizen_name, email: row.citizen_email },
      assignedPartner: row.partner_id
        ? { id: row.partner_id, fullName: row.partner_name, email: row.partner_email }
        : null,
      assignedRecycler: row.recycler_id
        ? {
            id: row.recycler_id,
            fullName: row.recycler_name,
            facilityName: row.recycler_facility_name || row.recycler_name,
            facilityAddress: row.recycler_facility_address ?? null,
          }
        : null,
      createdAt: row.created_at,
    },
    collectionEvidence: row.collection_id
      ? {
          id: row.collection_id,
          actualWeightKg: Number(row.actual_weight_kg),
          collectionDate: row.collection_date,
          verificationStatus: row.collection_verification_status,
          notes: row.collection_notes ?? null,
          collectedDeviceItems: extractStoredDeviceItems(row.collected_device_items),
          proofPhotoMeta: row.collection_proof_meta ?? null,
          proofPhotoData: row.collection_proof_data ?? null,
        }
      : null,
    deliveryEvidence: row.delivery_id
      ? {
          id: row.delivery_id,
          deliveryStatus: row.delivery_status,
          deliveredWeightKg:
            row.delivered_weight_kg !== null ? Number(row.delivered_weight_kg) : null,
          receivedWeightKg:
            row.received_weight_kg !== null ? Number(row.received_weight_kg) : null,
          weightDiscrepancyKg:
            row.weight_discrepancy_kg !== null ? Number(row.weight_discrepancy_kg) : null,
          acknowledgementRef: row.acknowledgement_ref ?? null,
          deliveryNotes: row.delivery_notes ?? null,
          receiptNotes: row.receipt_notes ?? null,
          rejectionReason: row.delivery_rejection_reason ?? null,
          proofPhotoMeta: row.delivery_proof_meta ?? null,
          proofPhotoData: row.delivery_proof_data ?? null,
          startedAt: row.delivery_started_record_at ?? null,
          deliveredAt: row.delivery_delivered_record_at ?? null,
          verifiedAt: row.delivery_verified_record_at ?? null,
        }
      : null,
    dispatchOffers: offersRes.rows.map((o) => ({
      id: o.id,
      partnerId: o.partner_id,
      partnerName: o.partner_name,
      partnerEmail: o.partner_email,
      assignmentSource: o.assignment_source,
      offerStatus: o.offer_status,
      distanceKm: o.distance_km !== null ? Number(o.distance_km) : null,
      expiresAt: o.expires_at ?? null,
      respondedAt: o.responded_at ?? null,
      rejectionReason: o.rejection_reason ?? null,
      notes: o.notes ?? null,
      createdAt: o.created_at,
    })),
    manualAssignmentLogs: manualLogsRes.rows.map((l) => ({
      id: l.id,
      previousPartnerName: l.previous_partner_name ?? null,
      newPartnerName: l.new_partner_name,
      assignedByName: l.assigned_by_name,
      reason: l.reason,
      createdAt: l.created_at,
    })),
    events,
  };
}

/**
 * Allows an authenticated ADMIN to re-run automatic partner dispatch on an eligible
 * unassigned pickup (PENDING, UNASSIGNED, REASSIGNMENT_REQUIRED).
 */
export async function retryAdminPickupDispatch({ adminId, pickupId }) {
  await ensureLogisticsDispatchSchema();
  return withTransaction(async (client) => {
    const check = await client.query(
      `SELECT id, status FROM pickup_requests WHERE id = $1 FOR UPDATE`,
      [pickupId]
    );
    if (check.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const allowed = new Set([
      PICKUP_STATUSES.PENDING,
      PICKUP_STATUSES.UNASSIGNED,
      PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
    ]);
    if (!allowed.has(check.rows[0].status)) {
      throw createHttpError(
        409,
        `Automatic dispatch retry is only allowed for PENDING, UNASSIGNED, or REASSIGNMENT_REQUIRED pickups. Current status: ${check.rows[0].status}.`
      );
    }

    return autoAssignPickupInTransaction(client, {
      pickupId,
      source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_RETRY,
      actorId: adminId,
      actorRole: ROLES.ADMIN,
      fallbackStatus: PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
    });
  });
}

/**
 * Admin-triggered explicit processing of all timed-out acceptance windows.
 */
export async function triggerProcessExpiredDispatches({ adminId }) {
  await ensureLogisticsDispatchSchema();
  return processExpiredAssignments({
    actorId: adminId,
    actorRole: ROLES.ADMIN,
  });
}

/**
 * Synchronizes Stage 9 dispatch offer, acceptance deadline, logistics timeline event,
 * and notifications after an Admin manual assignment/reassignment succeeds.
 */
export async function syncManualAssignmentLogistics({
  adminId,
  pickupId,
  partnerId,
  reason,
  reassigned = false,
}) {
  await ensureLogisticsDispatchSchema();
  return withTransaction(async (client) => {
    const pickupRes = await client.query(
      `SELECT id, request_code, citizen_id
       FROM pickup_requests
       WHERE id = $1
       FOR UPDATE`,
      [pickupId]
    );
    if (pickupRes.rows.length === 0) return;

    const pickup = pickupRes.rows[0];
    const partnerRes = await client.query(`SELECT full_name FROM users WHERE id = $1`, [partnerId]);
    const partnerName = partnerRes.rows[0]?.full_name || 'Collection partner';

    const settings = await getDispatchSettings(client);
    const expiresAt = new Date(Date.now() + settings.acceptanceTimeoutMinutes * 60 * 1000);

    await client.query(
      `UPDATE dispatch_assignments
       SET offer_status = $1,
           responded_at = COALESCE(responded_at, NOW())
       WHERE pickup_request_id = $2
         AND offer_status IN ($3, $4)`,
      [
        DISPATCH_OFFER_STATUSES.REASSIGNED,
        pickupId,
        DISPATCH_OFFER_STATUSES.PENDING,
        DISPATCH_OFFER_STATUSES.ACCEPTED,
      ]
    );

    await client.query(
      `UPDATE pickup_requests
       SET acceptance_expires_at = $1
       WHERE id = $2`,
      [expiresAt, pickupId]
    );

    await client.query(
      `INSERT INTO dispatch_assignments (
         pickup_request_id,
         partner_id,
         assignment_source,
         offer_status,
         assigned_by,
         expires_at,
         notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        pickupId,
        partnerId,
        DISPATCH_ASSIGNMENT_SOURCES.ADMIN_MANUAL,
        DISPATCH_OFFER_STATUSES.PENDING,
        adminId,
        expiresAt,
        reason,
      ]
    );

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.ADMIN_MANUAL_ASSIGNED,
      actorId: adminId,
      actorRole: ROLES.ADMIN,
      fromStatus: reassigned ? PICKUP_STATUSES.ASSIGNED : PICKUP_STATUSES.UNASSIGNED,
      toStatus: PICKUP_STATUSES.ASSIGNED,
      summary: `Administrator ${reassigned ? 'reassigned' : 'assigned'} ${partnerName} (${reason}).`,
      metadata: {
        partnerId,
        partnerName,
        reason,
        expiresAt: expiresAt.toISOString(),
      },
    });

    await Promise.all([
      createNotification(client, {
        userId: partnerId,
        type: NOTIFICATION_TYPES.PICKUP_ASSIGNED,
        title: `Admin Assigned Pickup: ${pickup.request_code}`,
        message: `An administrator assigned pickup ${pickup.request_code} to you. Accept within ${settings.acceptanceTimeoutMinutes} minutes.`,
        relatedPickupId: pickupId,
      }),
      createNotification(client, {
        userId: pickup.citizen_id,
        type: NOTIFICATION_TYPES.PICKUP_ASSIGNED,
        title: `Partner Assigned: ${pickup.request_code}`,
        message: `${partnerName} has been assigned to your pickup request ${pickup.request_code}.`,
        relatedPickupId: pickupId,
      }),
    ]);
  });
}
