import {
  query,
  withTransaction,
  ensureLogisticsDispatchSchema,
  ensureLiveLogisticsSchema,
  ensureDefaultLocationSettingsSchema,
} from '../config/db.js';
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
  DEFAULT_LOCATION_SUGGESTIONS,
  autoAssignPickupInTransaction,
  fetchPickupLogisticsEvents,
  getDispatchSettings,
  processExpiredAssignments,
  recordLogisticsEvent,
} from './dispatchService.js';
import {
  HYDRATED_PICKUP_SELECT,
  formatPickupRequest,
  buildCanonicalJourneyMilestones,
} from './pickupService.js';
import { evaluateJourneyLogisticsDeterministically } from '../ai/agents/liveLogisticsAgent.js';
import {
  createNotification,
  createNotificationIfNotExists,
  notifyActiveAdmins,
} from './notificationService.js';

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Returns database-derived Stage 9 & Live Logistics operational counters, active journey
 * evaluations, and dispatch automation settings for the Admin Console.
 */
export async function getAdminLogisticsOverview() {
  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();
  await ensureDefaultLocationSettingsSchema();
  await processExpiredAssignments().catch(() => {});

  const dispatchSettings = await getDispatchSettings();
  const staleThresholdMinutes = Number(
    dispatchSettings.staleLocationThresholdMinutes || 15
  );

  const [pickupRes, deliveryRes, partnerRes, overdueRes, activePickupsRes] =
    await Promise.all([
      query(
        `SELECT
           COUNT(*)::int AS total_requests,
           COUNT(*) FILTER (WHERE status IN ('PENDING', 'UNASSIGNED'))::int AS unassigned_requests,
           COUNT(*) FILTER (WHERE status = 'REASSIGNMENT_REQUIRED')::int AS reassignment_required,
           COUNT(*) FILTER (WHERE status = 'ASSIGNED' AND partner_accepted_at IS NULL)::int AS assigned_pending_acceptance,
           COUNT(*) FILTER (WHERE status = 'ACCEPTED' OR (status = 'ASSIGNED' AND partner_accepted_at IS NOT NULL))::int AS accepted_pickups,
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
           COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive_partners,
           COUNT(*) FILTER (WHERE is_active = TRUE AND location_sharing_enabled = TRUE)::int AS location_sharing_partners,
           COUNT(*) FILTER (
             WHERE is_active = TRUE
               AND (
                 latitude IS NULL
                 OR longitude IS NULL
                 OR last_location_updated_at IS NULL
                 OR last_location_updated_at < NOW() - ($2::text || ' minutes')::interval
               )
           )::int AS stale_location_partners
         FROM users
         WHERE role = $1`,
        [ROLES.COLLECTION_PARTNER, String(staleThresholdMinutes)]
      ),
      query(
        `SELECT COUNT(*)::int AS overdue_assignments
         FROM pickup_requests
         WHERE status = 'ASSIGNED'
           AND partner_accepted_at IS NULL
           AND acceptance_expires_at IS NOT NULL
           AND acceptance_expires_at <= NOW()`
      ),
      query(
        `${HYDRATED_PICKUP_SELECT}
         WHERE pr.status NOT IN ('RECYCLED', 'CANCELLED')
         ORDER BY pr.updated_at DESC
         LIMIT 30`
      ),
    ]);

  const p = pickupRes.rows[0] || {};
  const d = deliveryRes.rows[0] || {};
  const u = partnerRes.rows[0] || {};
  const o = overdueRes.rows[0] || {};

  const now = new Date();
  const activeJourneys = activePickupsRes.rows.map((row) => {
    const formatted = formatPickupRequest(row, {
      referenceTime: now,
      staleThresholdMinutes,
    });
    const milestones = buildCanonicalJourneyMilestones(formatted, []);
    const evaluation = evaluateJourneyLogisticsDeterministically({
      pickup: formatted,
      events: [],
      locationLogs: [],
      milestones,
      dispatchSettings,
      referenceTime: now,
    });

    return {
      id: formatted.id,
      requestCode: formatted.requestCode,
      status: formatted.status,
      pickupAddress: formatted.pickupAddress,
      serviceArea: formatted.serviceArea,
      citizen: formatted.citizen,
      assignedPartner: formatted.assignedPartner,
      assignedRecycler: formatted.assignedRecycler,
      partnerLiveLocation: formatted.partnerLiveLocation,
      arrivedAtPickupAt: formatted.arrivedAtPickupAt,
      collectionStartedAt: formatted.collectionStartedAt,
      arrivedAtRecyclerAt: formatted.arrivedAtRecyclerAt,
      exceptionResolvedAt: formatted.exceptionResolvedAt,
      exceptionResolutionNotes: formatted.exceptionResolutionNotes,
      riskLevel: evaluation.riskLevel,
      potentialIssue: evaluation.potentialIssue,
      recommendedAction: evaluation.recommendedAction,
      humanInterventionRequired: evaluation.humanInterventionRequired,
      detectedIssues: evaluation.detectedIssues,
      completedMilestoneCount: milestones.filter((m) => m.completed).length,
      totalMilestoneCount: milestones.length,
      updatedAt: formatted.updatedAt || formatted.createdAt,
    };
  });

  const stalledJourneysCount = activeJourneys.filter(
    (j) => j.detectedIssues.length > 0
  ).length;
  const interventionRequiredCount = activeJourneys.filter(
    (j) => j.humanInterventionRequired
  ).length;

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
    stalledJourneysCount,
    interventionRequiredCount,
    dispatchSettings: {
      automationPaused: Boolean(dispatchSettings.automationPaused),
      defaultServiceRadiusKm: Number(
        dispatchSettings.defaultServiceRadiusKm || 25
      ),
      maxActiveJobsPerPartner: Number(
        dispatchSettings.maxActiveJobsPerPartner || 3
      ),
      staleLocationThresholdMinutes: staleThresholdMinutes,
      journeyStartDelayMinutes: Number(
        dispatchSettings.journeyStartDelayMinutes || 30
      ),
      pickupTransitDelayMinutes: Number(
        dispatchSettings.pickupTransitDelayMinutes || 90
      ),
      deliveryTransitDelayMinutes: Number(
        dispatchSettings.deliveryTransitDelayMinutes || 120
      ),
      acceptanceTimeoutMinutes: Number(
        dispatchSettings.acceptanceTimeoutMinutes || 30
      ),
      defaultCitizenPickupLocation:
        dispatchSettings.defaultCitizenPickupLocation ||
        DEFAULT_LOCATION_SUGGESTIONS.citizenPickupLocation,
      defaultPartnerServiceArea:
        dispatchSettings.defaultPartnerServiceArea ||
        DEFAULT_LOCATION_SUGGESTIONS.partnerServiceArea,
      defaultRecyclerCity:
        dispatchSettings.defaultRecyclerCity ||
        DEFAULT_LOCATION_SUGGESTIONS.recyclerCity,
    },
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
      locationSharingEnabled: Number(u.location_sharing_partners || 0),
      staleLocation: Number(u.stale_location_partners || 0),
    },
    activeJourneys,
  };
}

/**
 * Lists all collection partners with availability, service area, coordinates presence,
 * location sharing toggle, GPS staleness, active job workload, max concurrent job limit,
 * and verified deliveries count.
 */
export async function listAdminPartnersStatus() {
  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();

  const dispatchSettings = await getDispatchSettings();
  const staleThresholdMinutes = Number(
    dispatchSettings.staleLocationThresholdMinutes || 15
  );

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
       u.location_sharing_enabled,
       u.location_accuracy_m,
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

  const nowMs = Date.now();
  return res.rows.map((r) => {
    const hasCoordinates = r.latitude !== null && r.longitude !== null;
    const updatedMs = r.last_location_updated_at
      ? new Date(r.last_location_updated_at).getTime()
      : NaN;
    const locationAgeMinutes = Number.isFinite(updatedMs)
      ? Math.max(0, Number(((nowMs - updatedMs) / 60000).toFixed(1)))
      : null;
    const isLocationStale =
      !hasCoordinates ||
      locationAgeMinutes === null ||
      locationAgeMinutes > staleThresholdMinutes;

    return {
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
      hasCoordinates,
      latitude: r.latitude !== null ? Number(r.latitude) : null,
      longitude: r.longitude !== null ? Number(r.longitude) : null,
      locationSharingEnabled: Boolean(r.location_sharing_enabled),
      locationAccuracyM:
        r.location_accuracy_m !== null && r.location_accuracy_m !== undefined
          ? Number(r.location_accuracy_m)
          : null,
      lastLocationUpdatedAt: r.last_location_updated_at ?? null,
      locationAgeMinutes,
      isLocationStale,
    };
  });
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

/**
 * Updates dispatch automation pause state and configurable SLA / dispatch governance parameters (ADMIN only).
 */
export async function updateAdminLogisticsAutomation({
  adminId,
  automationPaused = null,
  staleLocationThresholdMinutes = null,
  defaultServiceRadiusKm = null,
  maxActiveJobsPerPartner = null,
  acceptanceTimeoutMinutes = null,
  journeyStartDelayMinutes = null,
  pickupTransitDelayMinutes = null,
  deliveryTransitDelayMinutes = null,
  defaultCitizenPickupLocation = null,
  defaultPartnerServiceArea = null,
  defaultRecyclerCity = null,
}) {
  if (!adminId) {
    throw createHttpError(403, 'Administrator authentication is required.');
  }

  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();
  await ensureDefaultLocationSettingsSchema();

  const pausedBool =
    typeof automationPaused === 'boolean' ? automationPaused : null;

  const clampInt = (val, min, max) =>
    val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))
      ? Math.max(min, Math.min(max, Math.round(Number(val))))
      : null;

  const clampFloat = (val, min, max) =>
    val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))
      ? Math.round(Math.max(min, Math.min(max, Number(val))) * 100) / 100
      : null;

  const normalizeLocation = (val, maxLen) => {
    if (val === null || val === undefined) return null;
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    if (trimmed.length < 2 || trimmed.length > maxLen) return null;
    return trimmed;
  };

  const staleThresholdInt = clampInt(staleLocationThresholdMinutes, 5, 240);
  const serviceRadiusNum = clampFloat(defaultServiceRadiusKm, 1, 500);
  const maxActiveJobsInt = clampInt(maxActiveJobsPerPartner, 1, 50);
  const acceptanceTimeoutInt = clampInt(acceptanceTimeoutMinutes, 5, 1440);
  const journeyStartInt = clampInt(journeyStartDelayMinutes, 5, 1440);
  const pickupTransitInt = clampInt(pickupTransitDelayMinutes, 10, 2880);
  const deliveryTransitInt = clampInt(deliveryTransitDelayMinutes, 10, 4320);
  const citizenDefaultLoc = normalizeLocation(defaultCitizenPickupLocation, 255);
  const partnerDefaultArea = normalizeLocation(defaultPartnerServiceArea, 255);
  const recyclerDefaultCity = normalizeLocation(defaultRecyclerCity, 160);

  await query(
    `UPDATE dispatch_settings
     SET automation_paused = COALESCE($1, automation_paused),
         stale_location_threshold_minutes = COALESCE($2, stale_location_threshold_minutes),
         default_service_radius_km = COALESCE($3, default_service_radius_km),
         max_active_jobs_per_partner = COALESCE($4, max_active_jobs_per_partner),
         acceptance_timeout_minutes = COALESCE($5, acceptance_timeout_minutes),
         journey_start_delay_minutes = COALESCE($6, journey_start_delay_minutes),
         pickup_transit_delay_minutes = COALESCE($7, pickup_transit_delay_minutes),
         delivery_transit_delay_minutes = COALESCE($8, delivery_transit_delay_minutes),
         default_citizen_pickup_location = COALESCE($9, default_citizen_pickup_location),
         default_partner_service_area = COALESCE($10, default_partner_service_area),
         default_recycler_city = COALESCE($11, default_recycler_city),
         updated_at = NOW()
     WHERE id = 1`,
    [
      pausedBool,
      staleThresholdInt,
      serviceRadiusNum,
      maxActiveJobsInt,
      acceptanceTimeoutInt,
      journeyStartInt,
      pickupTransitInt,
      deliveryTransitInt,
      citizenDefaultLoc,
      partnerDefaultArea,
      recyclerDefaultCity,
    ]
  );

  const settings = await getDispatchSettings();
  return {
    automationPaused: Boolean(settings.automationPaused),
    defaultServiceRadiusKm: Number(settings.defaultServiceRadiusKm || 25),
    maxActiveJobsPerPartner: Number(settings.maxActiveJobsPerPartner || 5),
    acceptanceTimeoutMinutes: Number(settings.acceptanceTimeoutMinutes || 30),
    staleLocationThresholdMinutes: Number(
      settings.staleLocationThresholdMinutes || 15
    ),
    journeyStartDelayMinutes: Number(settings.journeyStartDelayMinutes || 30),
    pickupTransitDelayMinutes: Number(settings.pickupTransitDelayMinutes || 90),
    deliveryTransitDelayMinutes: Number(
      settings.deliveryTransitDelayMinutes || 120
    ),
    defaultCitizenPickupLocation:
      settings.defaultCitizenPickupLocation ||
      DEFAULT_LOCATION_SUGGESTIONS.citizenPickupLocation,
    defaultPartnerServiceArea:
      settings.defaultPartnerServiceArea ||
      DEFAULT_LOCATION_SUGGESTIONS.partnerServiceArea,
    defaultRecyclerCity:
      settings.defaultRecyclerCity ||
      DEFAULT_LOCATION_SUGGESTIONS.recyclerCity,
  };
}

/**
 * Updates configurable default demonstration locations without modifying any
 * historical pickup requests or existing saved user profiles (ADMIN only).
 */
export async function updateAdminDefaultLocations({
  adminId,
  defaultCitizenPickupLocation = null,
  defaultPartnerServiceArea = null,
  defaultRecyclerCity = null,
}) {
  const settings = await updateAdminLogisticsAutomation({
    adminId,
    defaultCitizenPickupLocation,
    defaultPartnerServiceArea,
    defaultRecyclerCity,
  });

  return {
    citizenPickupLocation: settings.defaultCitizenPickupLocation,
    partnerServiceArea: settings.defaultPartnerServiceArea,
    recyclerCity: settings.defaultRecyclerCity,
    defaultCitizenPickupLocation: settings.defaultCitizenPickupLocation,
    defaultPartnerServiceArea: settings.defaultPartnerServiceArea,
    defaultRecyclerCity: settings.defaultRecyclerCity,
  };
}

/**
 * Resolves a logistics exception on a pickup request and records an auditable timeline event (ADMIN only).
 */
export async function resolveAdminLogisticsException({
  adminId,
  pickupId,
  resolutionNotes,
}) {
  if (!adminId) {
    throw createHttpError(403, 'Administrator authentication is required.');
  }

  const trimmedNotes =
    typeof resolutionNotes === 'string' ? resolutionNotes.trim() : '';
  if (trimmedNotes.length < 3 || trimmedNotes.length > 1000) {
    throw createHttpError(
      400,
      'Resolution notes between 3 and 1000 characters are required.'
    );
  }

  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();

  return withTransaction(async (client) => {
    const check = await client.query(
      `SELECT id, request_code, status, citizen_id, assigned_partner_id
       FROM pickup_requests
       WHERE id = $1
       FOR UPDATE`,
      [pickupId]
    );

    if (check.rows.length === 0) {
      throw createHttpError(404, 'Pickup request not found.');
    }

    const row = check.rows[0];
    const updateRes = await client.query(
      `UPDATE pickup_requests
       SET exception_resolved_at = NOW(),
           exception_resolved_by = $1,
           exception_resolution_notes = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING exception_resolved_at`,
      [adminId, trimmedNotes, pickupId]
    );

    const resolvedAt = updateRes.rows[0]?.exception_resolved_at;

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.LOGISTICS_EXCEPTION_RESOLVED,
      actorId: adminId,
      actorRole: ROLES.ADMIN,
      fromStatus: row.status,
      toStatus: row.status,
      summary: `Administrator resolved logistics exception: ${trimmedNotes}`,
      metadata: {
        resolutionNotes: trimmedNotes,
        resolvedAt: resolvedAt ? new Date(resolvedAt).toISOString() : null,
      },
    });

    await createNotificationIfNotExists(client, {
      userId: row.citizen_id,
      type: NOTIFICATION_TYPES.LOGISTICS_EXCEPTION_RESOLVED,
      title: `Logistics Update: ${row.request_code}`,
      message: `Administrator reviewed and resolved the logistics status on ${row.request_code}: ${trimmedNotes}`,
      relatedPickupId: pickupId,
      dedupeWindowMinutes: 15,
    });

    if (row.assigned_partner_id) {
      await createNotificationIfNotExists(client, {
        userId: row.assigned_partner_id,
        type: NOTIFICATION_TYPES.LOGISTICS_EXCEPTION_RESOLVED,
        title: `Logistics Exception Resolved: ${row.request_code}`,
        message: `Admin resolution recorded for ${row.request_code}: ${trimmedNotes}`,
        relatedPickupId: pickupId,
        dedupeWindowMinutes: 15,
      });
    }

    return {
      pickupId,
      requestCode: row.request_code,
      status: row.status,
      exceptionResolvedAt: resolvedAt,
      exceptionResolutionNotes: trimmedNotes,
    };
  });
}

/**
 * Autonomous Journey Monitor Scan: evaluates active pickup journeys against configured
 * SLA and GPS staleness thresholds, records delay events if needed, and dispatches
 * deduplicated notifications to affected partners, citizens, and administrators.
 */
export async function runAutonomousJourneyMonitorScan({ adminId = null } = {}) {
  await ensureLogisticsDispatchSchema();
  await ensureLiveLogisticsSchema();
  await processExpiredAssignments({
    actorId: adminId,
    actorRole: ROLES.ADMIN,
  }).catch(() => {});

  const dispatchSettings = await getDispatchSettings();
  const staleThresholdMinutes = Number(
    dispatchSettings.staleLocationThresholdMinutes || 15
  );

  const res = await query(
    `${HYDRATED_PICKUP_SELECT}
     WHERE pr.status IN (
       'ASSIGNED',
       'ACCEPTED',
       'PICKUP_IN_PROGRESS',
       'COLLECTED',
       'DELIVERY_IN_PROGRESS',
       'AWAITING_RECYCLER_VERIFICATION'
     )
     ORDER BY pr.updated_at ASC
     LIMIT 40`
  );

  const now = new Date();
  let delayedCount = 0;
  let interventionRequiredCount = 0;
  let notificationsCreated = 0;
  const evaluatedJourneys = [];

  for (const row of res.rows) {
    const formatted = formatPickupRequest(row, {
      referenceTime: now,
      staleThresholdMinutes,
    });
    const milestones = buildCanonicalJourneyMilestones(formatted, []);
    const evaluation = evaluateJourneyLogisticsDeterministically({
      pickup: formatted,
      events: [],
      locationLogs: [],
      milestones,
      dispatchSettings,
      referenceTime: now,
    });

    if (evaluation.detectedIssues.length > 0) {
      delayedCount += 1;
    }
    if (evaluation.humanInterventionRequired) {
      interventionRequiredCount += 1;
    }

    const primaryIssue = evaluation.detectedIssues[0] || null;
    if (primaryIssue) {
      const issueSummary = primaryIssue.detail || primaryIssue.title || evaluation.potentialIssue;
      if (formatted.assignedPartner?.id) {
        const partnerNotif = await createNotificationIfNotExists(
          { query },
          {
            userId: formatted.assignedPartner.id,
            type: NOTIFICATION_TYPES.JOURNEY_DELAY_ALERT,
            title: `Journey Action Needed: ${formatted.requestCode}`,
            message: `${issueSummary} Recommended action: ${evaluation.recommendedAction}`,
            relatedPickupId: formatted.id,
            dedupeWindowMinutes: 30,
          }
        );
        if (partnerNotif && !partnerNotif.deduplicated) {
          notificationsCreated += 1;
        }
      }

      if (
        ['PICKUP_DELAYED', 'DELIVERY_DELAYED', 'ASSIGNMENT_ACCEPTANCE_OVERDUE'].includes(
          primaryIssue.code
        ) &&
        formatted.citizenId
      ) {
        const citizenNotif = await createNotificationIfNotExists(
          { query },
          {
            userId: formatted.citizenId,
            type: NOTIFICATION_TYPES.JOURNEY_DELAY_ALERT,
            title: `Pickup Status Notice: ${formatted.requestCode}`,
            message: `EcoTrack Live Logistics Monitor detected a transit delay on ${formatted.requestCode}. Our operations team is monitoring the journey.`,
            relatedPickupId: formatted.id,
            dedupeWindowMinutes: 60,
          }
        );
        if (citizenNotif && !citizenNotif.deduplicated) {
          notificationsCreated += 1;
        }
      }

      if (evaluation.humanInterventionRequired) {
        await notifyActiveAdmins(
          { query },
          {
            type: NOTIFICATION_TYPES.JOURNEY_DELAY_ALERT,
            title: `Intervention Required: ${formatted.requestCode}`,
            message: `${issueSummary} (${formatted.requestCode}).`,
            relatedPickupId: formatted.id,
            deduplicate: true,
            dedupeWindowMinutes: 30,
          }
        );
      }
    }

    evaluatedJourneys.push({
      pickupId: formatted.id,
      requestCode: formatted.requestCode,
      status: formatted.status,
      riskLevel: evaluation.riskLevel,
      potentialIssue: evaluation.potentialIssue,
      humanInterventionRequired: evaluation.humanInterventionRequired,
      detectedIssues: evaluation.detectedIssues,
    });
  }

  return {
    scannedCount: evaluatedJourneys.length,
    delayedCount,
    interventionRequiredCount,
    notificationsCreated,
    evaluatedJourneys,
  };
}

