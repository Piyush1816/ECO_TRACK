import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import {
  DISPATCH_ASSIGNMENT_SOURCES,
  DISPATCH_OFFER_STATUSES,
  LOGISTICS_EVENT_TYPES,
  NOTIFICATION_TYPES,
  PARTNER_AVAILABILITY_STATUSES,
  PICKUP_STATUSES,
  ROLES,
} from '../utils/constants.js';
import {
  diagnoseDispatchIneligibility,
  rankEligiblePartners,
  selectBestRecycler,
} from '../utils/geo.js';
import { createNotification, notifyActiveAdmins } from './notificationService.js';

export const ACTIVE_WORKLOAD_STATUSES = Object.freeze([
  PICKUP_STATUSES.ASSIGNED,
  PICKUP_STATUSES.ACCEPTED,
  PICKUP_STATUSES.PICKUP_IN_PROGRESS,
  PICKUP_STATUSES.COLLECTED,
  PICKUP_STATUSES.DELIVERY_IN_PROGRESS,
]);

/**
 * Appends an immutable event to pickup_logistics_events.
 */
export async function recordLogisticsEvent(
  client,
  {
    pickupRequestId,
    eventType,
    actorId = null,
    actorRole = null,
    fromStatus = null,
    toStatus = null,
    summary,
    metadata = {},
  }
) {
  const result = await client.query(
    `INSERT INTO pickup_logistics_events (
       pickup_request_id,
       event_type,
       actor_id,
       actor_role,
       from_status,
       to_status,
       summary,
       metadata
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING id, pickup_request_id, event_type, actor_id, actor_role, from_status, to_status, summary, metadata, created_at`,
    [
      pickupRequestId,
      eventType,
      actorId,
      actorRole,
      fromStatus,
      toStatus,
      summary,
      JSON.stringify(metadata || {}),
    ]
  );
  return result.rows[0] || null;
}

export const DEFAULT_LOCATION_SUGGESTIONS = Object.freeze({
  defaultCitizenPickupLocation:
    'Lovely Professional University (LPU), Phagwara, Punjab, India',
  defaultPartnerServiceArea:
    'Lovely Professional University (LPU), Phagwara, Punjab, India',
  defaultRecyclerCity: 'Jalandhar, Punjab, India',
});

/**
 * Reads dispatch operational settings (falling back cleanly to env & default location suggestions).
 */
export async function getDispatchSettings(executor = null) {
  const run = executor?.query ? executor.query.bind(executor) : query;
  try {
    const res = await run(
      `SELECT *
       FROM dispatch_settings
       WHERE id = 1`
    );
    if (res.rows.length > 0) {
      const r = res.rows[0];
      return {
        acceptanceTimeoutMinutes: Number(
          r.acceptance_timeout_minutes ?? env.dispatch.acceptanceTimeoutMinutes
        ),
        maxActiveJobsPerPartner: Number(
          r.max_active_jobs_per_partner ?? env.dispatch.maxActiveJobsPerPartner
        ),
        defaultServiceRadiusKm: Number(
          r.default_service_radius_km ?? env.dispatch.defaultServiceRadiusKm
        ),
        automationPaused: Boolean(r.automation_paused),
        staleLocationThresholdMinutes: Number(r.stale_location_threshold_minutes ?? 15),
        journeyStartDelayMinutes: Number(r.journey_start_delay_minutes ?? 30),
        pickupTransitDelayMinutes: Number(r.pickup_transit_delay_minutes ?? 60),
        deliveryTransitDelayMinutes: Number(r.delivery_transit_delay_minutes ?? 90),
        defaultCitizenPickupLocation:
          (typeof r.default_citizen_pickup_location === 'string' &&
            r.default_citizen_pickup_location.trim()) ||
          DEFAULT_LOCATION_SUGGESTIONS.defaultCitizenPickupLocation,
        defaultPartnerServiceArea:
          (typeof r.default_partner_service_area === 'string' &&
            r.default_partner_service_area.trim()) ||
          DEFAULT_LOCATION_SUGGESTIONS.defaultPartnerServiceArea,
        defaultRecyclerCity:
          (typeof r.default_recycler_city === 'string' &&
            r.default_recycler_city.trim()) ||
          DEFAULT_LOCATION_SUGGESTIONS.defaultRecyclerCity,
      };
    }
  } catch {
    // Fallback to environment defaults if dispatch_settings table is absent in minimal mocks
  }
  return {
    acceptanceTimeoutMinutes: env.dispatch.acceptanceTimeoutMinutes,
    maxActiveJobsPerPartner: env.dispatch.maxActiveJobsPerPartner,
    defaultServiceRadiusKm: env.dispatch.defaultServiceRadiusKm,
    automationPaused: false,
    staleLocationThresholdMinutes: 15,
    journeyStartDelayMinutes: 30,
    pickupTransitDelayMinutes: 60,
    deliveryTransitDelayMinutes: 90,
    ...DEFAULT_LOCATION_SUGGESTIONS,
  };
}

/**
 * Runs inside an active PostgreSQL transaction with the pickup row locked (FOR UPDATE).
 * Evaluates active AVAILABLE collection partners, excludes any partner who previously
 * rejected or timed out for this pickup, ranks deterministically (nearest distance primary,
 * lowest active workload secondary; explicit service-area fallback when GPS missing),
 * and assigns the winning partner OR marks the pickup UNASSIGNED / REASSIGNMENT_REQUIRED.
 */
export async function autoAssignPickupInTransaction(
  client,
  {
    pickupId,
    source = DISPATCH_ASSIGNMENT_SOURCES.AUTO_DISPATCH,
    extraExcludedPartnerIds = [],
    actorId = null,
    actorRole = null,
    fallbackStatus = PICKUP_STATUSES.UNASSIGNED,
    recordFailureEvent = true,
  }
) {
  const pickupRes = await client.query(
    `SELECT
       id,
       request_code,
       citizen_id,
       status,
       assigned_partner_id,
       pickup_address,
       pickup_latitude,
       pickup_longitude,
       service_area
     FROM pickup_requests
     WHERE id = $1
     FOR UPDATE`,
    [pickupId]
  );

  if (pickupRes.rows.length === 0) {
    return { assigned: false, reason: 'PICKUP_NOT_FOUND' };
  }

  const pickup = pickupRes.rows[0];
  const previousStatus = pickup.status;

  // Exclude all partners who previously rejected or timed out for this pickup
  const priorRes = await client.query(
    `SELECT DISTINCT partner_id
     FROM dispatch_assignments
     WHERE pickup_request_id = $1
       AND offer_status IN ($2, $3)`,
    [pickupId, DISPATCH_OFFER_STATUSES.REJECTED, DISPATCH_OFFER_STATUSES.TIMED_OUT]
  );

  const excludedIds = [
    ...priorRes.rows.map((r) => String(r.partner_id)),
    ...extraExcludedPartnerIds.map((id) => String(id)),
  ];

  const settings = await getDispatchSettings(client);

  if (settings.automationPaused && source === DISPATCH_ASSIGNMENT_SOURCES.AUTO_DISPATCH) {
    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           assigned_partner_id = NULL,
           assignment_distance_km = NULL,
           acceptance_expires_at = NULL,
           partner_accepted_at = NULL
       WHERE id = $2`,
      [fallbackStatus, pickupId]
    );
    const pausedMessage =
      'Automatic partner dispatch is currently paused by an administrator. Queued for manual assignment or automation resume.';
    if (recordFailureEvent) {
      await recordLogisticsEvent(client, {
        pickupRequestId: pickupId,
        eventType: LOGISTICS_EVENT_TYPES.UNASSIGNED_NO_PARTNER,
        actorId,
        actorRole,
        fromStatus: previousStatus,
        toStatus: fallbackStatus,
        summary: pausedMessage,
        metadata: {
          source,
          reason: 'AUTOMATION_PAUSED',
          diagnosticMessage: pausedMessage,
        },
      });
    }
    return {
      assigned: false,
      status: fallbackStatus,
      reason: 'AUTOMATION_PAUSED',
      diagnosticMessage: pausedMessage,
    };
  }

  // Fetch all active, AVAILABLE collection partners along with their current active workload
  const partnersRes = await client.query(
    `SELECT
       u.id,
       u.full_name,
       u.email,
       u.role,
       u.is_active,
       u.availability_status,
       u.latitude,
       u.longitude,
       u.service_area,
       u.service_radius_km,
       u.max_active_jobs,
       COALESCE(w.active_jobs_count, 0)::int AS active_jobs_count
     FROM users u
     LEFT JOIN (
       SELECT assigned_partner_id, COUNT(*)::int AS active_jobs_count
       FROM pickup_requests
       WHERE assigned_partner_id IS NOT NULL
         AND status = ANY($1::text[])
       GROUP BY assigned_partner_id
     ) w ON w.assigned_partner_id = u.id
     WHERE u.role = $2
       AND u.is_active = TRUE
       AND u.availability_status = $3
     FOR UPDATE OF u`,
    [ACTIVE_WORKLOAD_STATUSES, ROLES.COLLECTION_PARTNER, PARTNER_AVAILABILITY_STATUSES.AVAILABLE]
  );

  const candidatePartners = partnersRes.rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active,
    availabilityStatus: row.availability_status,
    latitude: row.latitude !== null ? Number(row.latitude) : null,
    longitude: row.longitude !== null ? Number(row.longitude) : null,
    serviceArea: row.service_area || null,
    serviceRadiusKm:
      row.service_radius_km !== null
        ? Number(row.service_radius_km)
        : settings.defaultServiceRadiusKm,
    maxActiveJobs:
      row.max_active_jobs !== null
        ? Number(row.max_active_jobs)
        : settings.maxActiveJobsPerPartner,
    activeJobsCount: Number(row.active_jobs_count || 0),
  }));

  const ranked = rankEligiblePartners({
    pickup: {
      pickupLatitude: pickup.pickup_latitude !== null ? Number(pickup.pickup_latitude) : null,
      pickupLongitude: pickup.pickup_longitude !== null ? Number(pickup.pickup_longitude) : null,
      serviceArea: pickup.service_area || null,
      pickupAddress: pickup.pickup_address || '',
    },
    partners: candidatePartners,
    excludedPartnerIds: excludedIds,
    defaultMaxActiveJobs: settings.maxActiveJobsPerPartner,
    defaultServiceRadiusKm: settings.defaultServiceRadiusKm,
  });

  if (ranked.length === 0) {
    let fleetCounts = null;
    if (candidatePartners.length === 0) {
      try {
        const fleetRes = await client.query(
          `SELECT
             COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_total,
             COUNT(*) FILTER (WHERE is_active = TRUE AND availability_status = $2)::int AS available_total
           FROM users
           WHERE role = $1`,
          [ROLES.COLLECTION_PARTNER, PARTNER_AVAILABILITY_STATUSES.AVAILABLE]
        );
        const fleetRow = fleetRes?.rows?.[0];
        if (fleetRow && fleetRow.active_total !== undefined) {
          fleetCounts = {
            activeTotal: Number(fleetRow.active_total || 0),
            availableTotal: Number(fleetRow.available_total || 0),
          };
        }
      } catch {
        fleetCounts = null;
      }
    }

    const diagnostic = diagnoseDispatchIneligibility({
      pickup: {
        pickupLatitude: pickup.pickup_latitude !== null ? Number(pickup.pickup_latitude) : null,
        pickupLongitude: pickup.pickup_longitude !== null ? Number(pickup.pickup_longitude) : null,
        serviceArea: pickup.service_area || null,
        pickupAddress: pickup.pickup_address || '',
      },
      candidatePartners,
      fleetCounts,
      excludedPartnerIds: excludedIds,
      defaultMaxActiveJobs: settings.maxActiveJobsPerPartner,
      defaultServiceRadiusKm: settings.defaultServiceRadiusKm,
      fallbackStatus,
    });

    if (!recordFailureEvent) {
      return {
        assigned: false,
        status: previousStatus,
        reason: diagnostic.code,
        explanation: diagnostic.summary,
        candidatesChecked: candidatePartners.length,
        diagnosticCounts: diagnostic.counts,
      };
    }

    // No eligible partner found -> safely mark UNASSIGNED or REASSIGNMENT_REQUIRED
    await client.query(
      `UPDATE pickup_requests
       SET status = $1,
           assigned_partner_id = NULL,
           partner_accepted_at = NULL,
           assignment_distance_km = NULL,
           acceptance_expires_at = NULL
       WHERE id = $2`,
      [fallbackStatus, pickupId]
    );

    const summary = diagnostic.summary;

    await recordLogisticsEvent(client, {
      pickupRequestId: pickupId,
      eventType: LOGISTICS_EVENT_TYPES.UNASSIGNED_NO_PARTNER,
      actorId,
      actorRole,
      fromStatus: previousStatus,
      toStatus: fallbackStatus,
      summary,
      metadata: {
        diagnosticReason: diagnostic.code,
        diagnosticCounts: diagnostic.counts,
        excludedPartnerCount: excludedIds.length,
        availableCandidatesChecked: candidatePartners.length,
      },
    });

    await notifyActiveAdmins(client, {
      type: NOTIFICATION_TYPES.REASSIGNMENT_NEEDED,
      title: `Manual Dispatch Needed: ${pickup.request_code}`,
      message: `${pickup.request_code} could not be automatically matched (${diagnostic.code}) and is now ${fallbackStatus}. ${summary}`,
      relatedPickupId: pickupId,
    });

    return {
      assigned: false,
      status: fallbackStatus,
      reason: diagnostic.code,
      explanation: summary,
      candidatesChecked: candidatePartners.length,
      diagnosticCounts: diagnostic.counts,
    };
  }

  const chosen = ranked[0];
  const expiresAt = new Date(Date.now() + settings.acceptanceTimeoutMinutes * 60 * 1000);

  // Close any lingering pending/accepted offer defensively before creating the new offer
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
     SET status = $1,
         assigned_partner_id = $2,
         partner_accepted_at = NULL,
         assignment_distance_km = $3,
         acceptance_expires_at = $4
     WHERE id = $5`,
    [PICKUP_STATUSES.ASSIGNED, chosen.id, chosen.distanceKm, expiresAt, pickupId]
  );

  const offerRes = await client.query(
    `INSERT INTO dispatch_assignments (
       pickup_request_id,
       partner_id,
       assignment_source,
       offer_status,
       distance_km,
       assigned_by,
       expires_at,
       notes
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, partner_id, assignment_source, offer_status, distance_km, expires_at, created_at`,
    [
      pickupId,
      chosen.id,
      source,
      DISPATCH_OFFER_STATUSES.PENDING,
      chosen.distanceKm,
      actorId,
      expiresAt,
      chosen.matchMode === 'HAVERSINE_DISTANCE'
        ? `Matched by Haversine distance (${chosen.distanceKm} km, active jobs: ${chosen.activeJobsCount}).`
        : `Matched by explicit service area (${chosen.serviceArea}, active jobs: ${chosen.activeJobsCount}).`,
    ]
  );

  const distLabel =
    chosen.distanceKm !== null ? ` (${chosen.distanceKm} km away)` : ` (${chosen.serviceArea})`;

  await recordLogisticsEvent(client, {
    pickupRequestId: pickupId,
    eventType: LOGISTICS_EVENT_TYPES.PARTNER_ASSIGNED,
    actorId,
    actorRole: actorRole || 'SYSTEM',
    fromStatus: previousStatus,
    toStatus: PICKUP_STATUSES.ASSIGNED,
    summary: `Collection partner ${chosen.fullName} was automatically assigned${distLabel}. Awaiting partner acceptance.`,
    metadata: {
      partnerId: chosen.id,
      partnerName: chosen.fullName,
      distanceKm: chosen.distanceKm,
      matchMode: chosen.matchMode,
      activeJobsCount: chosen.activeJobsCount,
      expiresAt: expiresAt.toISOString(),
      source,
    },
  });

  await Promise.all([
    createNotification(client, {
      userId: chosen.id,
      type: NOTIFICATION_TYPES.PICKUP_ASSIGNED,
      title: `New Pickup Assigned: ${pickup.request_code}`,
      message: `You have been assigned pickup ${pickup.request_code}${distLabel}. Accept within ${settings.acceptanceTimeoutMinutes} minutes.`,
      relatedPickupId: pickupId,
    }),
    createNotification(client, {
      userId: pickup.citizen_id,
      type: NOTIFICATION_TYPES.PICKUP_ASSIGNED,
      title: `Partner Assigned: ${pickup.request_code}`,
      message: `${chosen.fullName} has been assigned to your pickup request ${pickup.request_code} and will confirm shortly.`,
      relatedPickupId: pickupId,
    }),
  ]);

  return {
    assigned: true,
    status: PICKUP_STATUSES.ASSIGNED,
    partner: {
      id: chosen.id,
      fullName: chosen.fullName,
      distanceKm: chosen.distanceKm,
      matchMode: chosen.matchMode,
    },
    offer: offerRes.rows[0],
  };
}

/**
 * Selects and assigns the designated active RECYCLER for a collected pickup.
 */
export async function assignDesignatedRecyclerInTransaction(
  client,
  { pickupId, actorId = null, actorRole = null }
) {
  const pickupRes = await client.query(
    `SELECT id, request_code, citizen_id, assigned_partner_id, assigned_recycler_id, pickup_latitude, pickup_longitude, service_area
     FROM pickup_requests
     WHERE id = $1
     FOR UPDATE`,
    [pickupId]
  );

  if (pickupRes.rows.length === 0) {
    return null;
  }

  const pickup = pickupRes.rows[0];
  if (pickup.assigned_recycler_id) {
    const existingRes = await client.query(
      `SELECT id, full_name, facility_name, facility_address, service_area, latitude, longitude
       FROM users WHERE id = $1`,
      [pickup.assigned_recycler_id]
    );
    return existingRes.rows[0] || null;
  }

  const recyclersRes = await client.query(
    `SELECT id, full_name, role, is_active, facility_name, facility_address, service_area, latitude, longitude
     FROM users
     WHERE role = $1
       AND is_active = TRUE`,
    [ROLES.RECYCLER]
  );

  const selected = selectBestRecycler({
    pickup: {
      pickupLatitude: pickup.pickup_latitude !== null ? Number(pickup.pickup_latitude) : null,
      pickupLongitude: pickup.pickup_longitude !== null ? Number(pickup.pickup_longitude) : null,
      serviceArea: pickup.service_area || null,
    },
    recyclers: recyclersRes.rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      role: r.role,
      isActive: r.is_active,
      facilityName: r.facility_name || r.full_name,
      facilityAddress: r.facility_address || r.default_address || null,
      serviceArea: r.service_area || null,
      latitude: r.latitude !== null ? Number(r.latitude) : null,
      longitude: r.longitude !== null ? Number(r.longitude) : null,
    })),
  });

  if (!selected) {
    await notifyActiveAdmins(client, {
      type: NOTIFICATION_TYPES.ADMIN_ALERT,
      title: `No Active Recycler for ${pickup.request_code}`,
      message: `Pickup ${pickup.request_code} was collected, but no active RECYCLER account exists to receive delivery.`,
      relatedPickupId: pickupId,
    });
    return null;
  }

  await client.query(
    `UPDATE pickup_requests
     SET assigned_recycler_id = $1
     WHERE id = $2`,
    [selected.id, pickupId]
  );

  await recordLogisticsEvent(client, {
    pickupRequestId: pickupId,
    eventType: LOGISTICS_EVENT_TYPES.RECYCLER_ASSIGNED,
    actorId,
    actorRole: actorRole || 'SYSTEM',
    fromStatus: PICKUP_STATUSES.COLLECTED,
    toStatus: PICKUP_STATUSES.COLLECTED,
    summary: `Designated recycling centre assigned: ${selected.facilityName}.`,
    metadata: {
      recyclerId: selected.id,
      recyclerName: selected.fullName,
      facilityName: selected.facilityName,
      distanceKm: selected.distanceKm,
    },
  });

  return selected;
}

/**
 * Processes all expired ASSIGNED offers whose acceptance_expires_at <= NOW().
 * Safe to invoke on-demand (e.g., before listing queues) or via Admin API endpoint.
 * Uses FOR UPDATE SKIP LOCKED to remain safe under concurrent requests.
 */
export async function processExpiredAssignments({ actorId = null, actorRole = 'SYSTEM' } = {}) {
  return withTransaction(async (client) => {
    const expiredRes = await client.query(
      `SELECT id, request_code, citizen_id, assigned_partner_id
       FROM pickup_requests
       WHERE status = $1
         AND partner_accepted_at IS NULL
         AND acceptance_expires_at IS NOT NULL
         AND acceptance_expires_at <= NOW()
       ORDER BY acceptance_expires_at ASC
       LIMIT 25
       FOR UPDATE SKIP LOCKED`,
      [PICKUP_STATUSES.ASSIGNED]
    );

    const processed = [];

    for (const row of expiredRes.rows) {
      const timedOutPartnerId = row.assigned_partner_id;

      await client.query(
        `UPDATE dispatch_assignments
         SET offer_status = $1,
             responded_at = NOW(),
             notes = COALESCE(notes || ' ', '') || 'Offer timed out without partner acceptance.'
         WHERE pickup_request_id = $2
           AND partner_id = $3
           AND offer_status = $4`,
        [
          DISPATCH_OFFER_STATUSES.TIMED_OUT,
          row.id,
          timedOutPartnerId,
          DISPATCH_OFFER_STATUSES.PENDING,
        ]
      );

      await recordLogisticsEvent(client, {
        pickupRequestId: row.id,
        eventType: LOGISTICS_EVENT_TYPES.ASSIGNMENT_TIMED_OUT,
        actorId,
        actorRole,
        fromStatus: PICKUP_STATUSES.ASSIGNED,
        toStatus: PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
        summary: 'Partner acceptance window expired. Reassigning to next eligible collection partner.',
        metadata: {
          timedOutPartnerId,
        },
      });

      if (timedOutPartnerId) {
        await createNotification(client, {
          userId: timedOutPartnerId,
          type: NOTIFICATION_TYPES.ASSIGNMENT_TIMED_OUT,
          title: `Assignment Timed Out: ${row.request_code}`,
          message: `Your acceptance window for ${row.request_code} expired and the job was returned to dispatch.`,
          relatedPickupId: row.id,
        });
      }

      const redispatch = await autoAssignPickupInTransaction(client, {
        pickupId: row.id,
        source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_RETRY,
        extraExcludedPartnerIds: timedOutPartnerId ? [timedOutPartnerId] : [],
        actorId,
        actorRole,
        fallbackStatus: PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
      });

      processed.push({
        pickupId: row.id,
        requestCode: row.request_code,
        timedOutPartnerId,
        reassigned: redispatch.assigned,
        newStatus: redispatch.status,
        newPartnerId: redispatch.partner?.id || null,
      });
    }

    return {
      processedCount: processed.length,
      processed,
    };
  });
}

/**
 * Re-runs the single existing automatic dispatch engine for waiting unassigned
 * pickups (PENDING, UNASSIGNED, REASSIGNMENT_REQUIRED) when partner availability,
 * service area, coordinates, or job capacity changes.
 *
 * Uses FOR UPDATE SKIP LOCKED and recordFailureEvent: false so non-matching
 * pickups remain untouched without duplicate timeline events or admin alerts.
 */
export async function retryEligibleUnassignedPickups({
  actorId = null,
  actorRole = 'SYSTEM',
  limit = 10,
} = {}) {
  const safeLimit = Math.min(25, Math.max(1, Number.parseInt(String(limit), 10) || 10));

  return withTransaction(async (client) => {
    const waitingRes = await client.query(
      `SELECT id, request_code, status
       FROM pickup_requests
       WHERE status = ANY($1::text[])
         AND assigned_partner_id IS NULL
       ORDER BY created_at ASC, id ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED`,
      [
        [
          PICKUP_STATUSES.PENDING,
          PICKUP_STATUSES.UNASSIGNED,
          PICKUP_STATUSES.REASSIGNMENT_REQUIRED,
        ],
        safeLimit,
      ]
    );

    const assignedPickups = [];

    for (const row of waitingRes.rows) {
      const dispatch = await autoAssignPickupInTransaction(client, {
        pickupId: row.id,
        source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_RETRY,
        actorId,
        actorRole,
        fallbackStatus: row.status,
        recordFailureEvent: false,
      });

      if (dispatch.assigned) {
        assignedPickups.push({
          pickupId: row.id,
          requestCode: row.request_code,
          partnerId: dispatch.partner?.id || null,
          partnerName: dispatch.partner?.fullName || null,
          matchMode: dispatch.partner?.matchMode || null,
          distanceKm: dispatch.partner?.distanceKm ?? null,
        });
      }
    }

    return {
      checkedCount: waitingRes.rows.length,
      assignedCount: assignedPickups.length,
      assignedPickups,
    };
  });
}

/**
 * Retrieves chronological pickup logistics events for a pickup.
 */
export async function fetchPickupLogisticsEvents(pickupId, { includeInternalMetadata = false } = {}) {
  const result = await query(
    `SELECT
       e.id,
       e.pickup_request_id,
       e.event_type,
       e.actor_id,
       e.actor_role,
       u.full_name AS actor_name,
       e.from_status,
       e.to_status,
       e.summary,
       e.metadata,
       e.created_at
     FROM pickup_logistics_events e
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.pickup_request_id = $1
     ORDER BY e.created_at ASC, e.id ASC`,
    [pickupId]
  );

  return result.rows.map((row) => ({
    id: row.id,
    eventType: row.event_type,
    actorRole: row.actor_role || 'SYSTEM',
    actorName: row.actor_name || null,
    fromStatus: row.from_status || null,
    toStatus: row.to_status || null,
    summary: row.summary,
    metadata: includeInternalMetadata ? row.metadata || {} : sanitizePublicMetadata(row.metadata),
    createdAt: row.created_at,
  }));
}

function sanitizePublicMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    return {};
  }
  const safe = {};
  const allowedKeys = [
    'partnerName',
    'facilityName',
    'recyclerName',
    'distanceKm',
    'actualWeightKg',
    'deliveredWeightKg',
    'receivedWeightKg',
    'weightDiscrepancyKg',
    'acknowledgementRef',
  ];
  for (const key of allowedKeys) {
    if (metadata[key] !== undefined && metadata[key] !== null) {
      safe[key] = metadata[key];
    }
  }
  return safe;
}
