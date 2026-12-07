import {
  isDatabaseConfigured as defaultIsDatabaseConfigured,
  query as defaultQuery,
  ensureBatchRecoverySchema as defaultEnsureBatchRecoverySchema,
  ensureLogisticsDispatchSchema as defaultEnsureLogisticsDispatchSchema,
  ensureLiveLogisticsSchema as defaultEnsureLiveLogisticsSchema,
} from '../../config/db.js';
import { ROLES } from '../../utils/constants.js';

function createIntelligenceRoleError(message) {
  const err = new Error(message);
  err.statusCode = 403;
  err.code = 'AI_ROLE_FORBIDDEN';
  return err;
}

function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.round(num * 100) / 100;
}

function round3(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.round(num * 1000) / 1000;
}

function normalizeDateInput(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function normalizeServiceAreaFilter(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Queries real PostgreSQL tables to compute comprehensive operational analytics
 * and predictive intelligence across:
 *   A. Collection Analytics
 *   B. Logistics Analytics
 *   C. Recycling Analytics
 *   D. EPR Analytics
 *   E. Predictive Intelligence (demand forecasts, workload imbalance, bottlenecks, delay estimates, anomalies)
 */
export async function computePlatformIntelligenceAnalytics(
  { dateFrom = null, dateTo = null, serviceArea = null } = {},
  { query = defaultQuery, isDatabaseConfigured = defaultIsDatabaseConfigured } = {}
) {
  const normalizedFrom = normalizeDateInput(dateFrom);
  const normalizedTo = normalizeDateInput(dateTo);
  const normalizedArea = normalizeServiceAreaFilter(serviceArea);

  if (!isDatabaseConfigured()) {
    return {
      generatedAt: new Date().toISOString(),
      databaseAvailable: false,
      filters: {
        dateFrom: normalizedFrom,
        dateTo: normalizedTo,
        serviceArea: normalizedArea,
      },
      collectionAnalytics: {
        totalPickups: 0,
        completedPickups: 0,
        pendingPickups: 0,
        unassignedPickups: 0,
        cancelledPickups: 0,
        totalEstimatedWeightKg: 0,
        avgAssignmentMinutes: null,
        avgCollectionHours: null,
        partnerPerformance: [],
        serviceAreaDemand: [],
      },
      logisticsAnalytics: {
        activeJourneys: 0,
        delayedJourneys: 0,
        delayedBreakdown: {
          acceptanceDelayed: 0,
          journeyStartDelayed: 0,
          pickupTransitDelayed: 0,
          deliveryTransitDelayed: 0,
        },
        successfulAssignments: 0,
        failedOrTimedOutAssignments: 0,
        timedOutAssignments: 0,
        declinedAssignments: 0,
        avgDeliveryDurationHours: null,
        partnerWorkload: [],
        locationFreshness: {
          totalPartners: 0,
          freshGpsPartners: 0,
          staleGpsPartners: 0,
          profileCoordinatesOnlyPartners: 0,
          missingCoordinatesPartners: 0,
        },
      },
      recyclingAnalytics: {
        totalCollectedWeightKg: 0,
        totalVerifiedCollectedWeightKg: 0,
        totalRecycledInputWeightKg: 0,
        totalRecoveredWeightKg: 0,
        totalResidueWeightKg: 0,
        overallRecoveryPercentage: null,
        overallResiduePercentage: null,
        collectionVerificationBreakdown: { total: 0, verified: 0, pending: 0, rejected: 0 },
        batchesByStatus: {
          total: 0,
          CREATED: 0,
          IN_PROGRESS: 0,
          COMPLETED: 0,
          VERIFIED: 0,
          REJECTED: 0,
        },
        recentBatches: [],
      },
      eprAnalytics: {
        eligibleVerifiedBatchesPendingEpr: 0,
        proposedPendingWeightKg: 0,
        proposedPendingCreditsReference: 0,
        approvedCreditsIssuedTotal: 0,
        netCreditBalance: 0,
        totalCreditedRecycledWeightKg: 0,
        ledgerEntriesBreakdown: { CREDIT_ISSUED: 0, ADJUSTMENT: 0, REVERSAL: 0 },
        pendingBatchVerificationCount: 0,
        rejectedBatchesCount: 0,
        creditsByCategory: [],
        complianceExceptions: {
          rejectedCollectionsCount: 0,
          rejectedBatchesCount: 0,
          reversalLedgerCount: 0,
        },
      },
      predictiveIntelligence: {
        confidenceLevel: 'LOW_SAMPLE_SIZE_EXPLORATORY',
        sampleSizeSummary: {
          pickupRecordsAnalyzed: 0,
          recyclingBatchesAnalyzed: 0,
          partnersAnalyzed: 0,
        },
        dataLimitations: 'PostgreSQL database is not connected.',
        demandForecastByArea: [],
        workloadImbalanceAlerts: [],
        dispatchBottlenecks: [],
        operationalDelayEstimates: {
          currentlyDelayedJourneys: 0,
          delayedBreakdown: {
            acceptanceDelayed: 0,
            journeyStartDelayed: 0,
            pickupTransitDelayed: 0,
            deliveryTransitDelayed: 0,
          },
          estimatedAssignmentLatencyMinutes: null,
          estimatedCollectionTurnaroundHours: null,
          estimatedRecyclerDeliveryHours: null,
          delayRiskAssessment: 'Database unavailable.',
        },
        recyclingTrendAnomalies: [],
        capacityRecommendations: ['Configure DATABASE_URL to enable live PostgreSQL analytics.'],
      },
    };
  }

  try {
    await defaultEnsureLogisticsDispatchSchema();
    await defaultEnsureLiveLogisticsSchema();
    await defaultEnsureBatchRecoverySchema();
  } catch {
    // Proceed read-only
  }

  const pickupWhereClauses = [];
  const pickupParams = [];

  if (normalizedFrom) {
    pickupParams.push(normalizedFrom);
    pickupWhereClauses.push(`pr.created_at >= $${pickupParams.length}::timestamptz`);
  }
  if (normalizedTo) {
    pickupParams.push(normalizedTo);
    pickupWhereClauses.push(`pr.created_at <= $${pickupParams.length}::timestamptz`);
  }
  if (normalizedArea) {
    pickupParams.push(normalizedArea.toLowerCase());
    pickupWhereClauses.push(
      `LOWER(TRIM(COALESCE(pr.service_area, ''))) = $${pickupParams.length}`
    );
  }

  const pickupWhereSql =
    pickupWhereClauses.length > 0 ? `WHERE ${pickupWhereClauses.join(' AND ')}` : '';

  // 1. Collection Analytics: pickup status summary & durations
  const collectionSummaryResult = await query(
    `SELECT
       COUNT(*)::int AS total_pickups,
       COUNT(*) FILTER (
         WHERE pr.status IN (
           'COLLECTED',
           'DELIVERY_IN_PROGRESS',
           'DELIVERED',
           'DELIVERED_TO_RECYCLER',
           'AWAITING_RECYCLER_VERIFICATION',
           'RECYCLER_VERIFIED',
           'RECYCLED'
         )
       )::int AS completed_pickups,
       COUNT(*) FILTER (
         WHERE pr.status IN (
           'PENDING',
           'UNASSIGNED',
           'REASSIGNMENT_REQUIRED',
           'REQUESTED',
           'ASSIGNED',
           'ACCEPTED',
           'PICKUP_IN_PROGRESS'
         )
       )::int AS pending_pickups,
       COUNT(*) FILTER (
         WHERE pr.status IN ('PENDING', 'UNASSIGNED', 'REASSIGNMENT_REQUIRED', 'REQUESTED')
           AND pr.assigned_partner_id IS NULL
       )::int AS unassigned_pickups,
       COUNT(*) FILTER (WHERE pr.status = 'CANCELLED')::int AS cancelled_pickups,
       COALESCE(SUM(pr.estimated_weight_kg), 0)::numeric(12,3) AS total_estimated_weight_kg,
       AVG(EXTRACT(EPOCH FROM (da.assigned_at - pr.created_at)) / 60.0)
         FILTER (WHERE da.assigned_at IS NOT NULL AND da.assigned_at >= pr.created_at) AS avg_assignment_minutes,
       AVG(EXTRACT(EPOCH FROM (cr.created_at - pr.created_at)) / 3600.0)
         FILTER (WHERE cr.created_at IS NOT NULL AND cr.created_at >= pr.created_at) AS avg_collection_hours
     FROM pickup_requests pr
     LEFT JOIN LATERAL (
       SELECT created_at AS assigned_at
       FROM dispatch_assignments d
       WHERE d.pickup_request_id = pr.id
       ORDER BY d.created_at ASC
       LIMIT 1
     ) da ON TRUE
     LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
     ${pickupWhereSql}`,
    pickupParams
  );

  const colSummary = collectionSummaryResult.rows[0] || {};

  // Service-area demand & recent vs prior 7-day trend for demand forecasting
  const serviceAreaDemandResult = await query(
    `SELECT
       COALESCE(NULLIF(TRIM(pr.service_area), ''), 'Unspecified') AS service_area,
       COUNT(*)::int AS total_requests,
       COUNT(*) FILTER (
         WHERE pr.status IN ('PENDING', 'UNASSIGNED', 'REASSIGNMENT_REQUIRED', 'REQUESTED')
           AND pr.assigned_partner_id IS NULL
       )::int AS unassigned_count,
       COUNT(*) FILTER (
         WHERE pr.status IN (
           'COLLECTED',
           'DELIVERY_IN_PROGRESS',
           'DELIVERED',
           'DELIVERED_TO_RECYCLER',
           'AWAITING_RECYCLER_VERIFICATION',
           'RECYCLER_VERIFIED',
           'RECYCLED'
         )
       )::int AS completed_count,
       COALESCE(SUM(pr.estimated_weight_kg), 0)::numeric(12,3) AS estimated_weight_kg,
       COUNT(*) FILTER (WHERE pr.created_at >= NOW() - INTERVAL '7 days')::int AS last_7d_requests,
       COUNT(*) FILTER (WHERE pr.created_at >= NOW() - INTERVAL '14 days' AND pr.created_at < NOW() - INTERVAL '7 days')::int AS prior_7d_requests
     FROM pickup_requests pr
     ${pickupWhereSql}
     GROUP BY COALESCE(NULLIF(TRIM(pr.service_area), ''), 'Unspecified')
     ORDER BY total_requests DESC, service_area ASC`,
    pickupParams
  );

  // Partner performance & workload
  const partnerPerformanceResult = await query(
    `SELECT
       u.id AS partner_id,
       u.full_name AS partner_name,
       u.service_area,
       u.availability_status,
       u.is_active,
       u.max_active_jobs,
       COUNT(DISTINCT pr.id) FILTER (
         WHERE pr.status IN (
           'ASSIGNED',
           'ACCEPTED',
           'PICKUP_IN_PROGRESS',
           'COLLECTED',
           'DELIVERY_IN_PROGRESS',
           'AWAITING_RECYCLER_VERIFICATION'
         )
       )::int AS active_jobs,
       COUNT(DISTINCT cr.id)::int AS completed_collections,
       COALESCE(SUM(cr.actual_weight_kg), 0)::numeric(12,3) AS total_collected_weight_kg,
       COUNT(DISTINCT da.id) FILTER (WHERE da.offer_status = 'TIMED_OUT')::int AS timed_out_assignments,
       COUNT(DISTINCT da.id) FILTER (WHERE da.offer_status = 'REJECTED')::int AS declined_assignments
     FROM users u
     LEFT JOIN pickup_requests pr ON pr.assigned_partner_id = u.id
     LEFT JOIN collection_records cr ON cr.collection_partner_id = u.id
     LEFT JOIN dispatch_assignments da ON da.partner_id = u.id
     WHERE u.role = 'COLLECTION_PARTNER'
     GROUP BY u.id, u.full_name, u.service_area, u.availability_status, u.is_active, u.max_active_jobs
     ORDER BY completed_collections DESC, active_jobs DESC, u.full_name ASC`
  );

  // 2. Logistics Analytics
  const logisticsSummaryResult = await query(
    `SELECT
       COUNT(*) FILTER (
         WHERE pr.status IN (
           'ASSIGNED',
           'ACCEPTED',
           'PICKUP_IN_PROGRESS',
           'COLLECTED',
           'DELIVERY_IN_PROGRESS',
           'AWAITING_RECYCLER_VERIFICATION'
         )
       )::int AS active_journeys,
       COUNT(*) FILTER (
         WHERE pr.status = 'ASSIGNED' AND pr.updated_at < NOW() - INTERVAL '30 minutes'
       )::int AS acceptance_delayed_count,
       COUNT(*) FILTER (
         WHERE pr.status = 'ACCEPTED' AND pr.updated_at < NOW() - INTERVAL '30 minutes'
       )::int AS journey_start_delayed_count,
       COUNT(*) FILTER (
         WHERE pr.status = 'PICKUP_IN_PROGRESS' AND pr.updated_at < NOW() - INTERVAL '90 minutes'
       )::int AS pickup_transit_delayed_count,
       COUNT(*) FILTER (
         WHERE pr.status IN ('COLLECTED', 'DELIVERY_IN_PROGRESS') AND pr.updated_at < NOW() - INTERVAL '120 minutes'
       )::int AS delivery_transit_delayed_count,
       AVG(EXTRACT(EPOCH FROM (dr.created_at - cr.created_at)) / 3600.0)
         FILTER (WHERE dr.created_at IS NOT NULL AND cr.created_at IS NOT NULL AND dr.created_at >= cr.created_at)
         AS avg_delivery_duration_hours
     FROM pickup_requests pr
     LEFT JOIN collection_records cr ON cr.pickup_request_id = pr.id
     LEFT JOIN delivery_records dr ON dr.collection_record_id = cr.id
     ${pickupWhereSql}`,
    pickupParams
  );

  const dispatchStatsResult = await query(
    `SELECT
       COUNT(*) FILTER (WHERE offer_status IN ('PENDING', 'ACCEPTED'))::int AS successful_assignments,
       COUNT(*) FILTER (WHERE offer_status IN ('REJECTED', 'TIMED_OUT', 'REASSIGNED', 'CANCELLED'))::int AS failed_or_timed_out_assignments,
       COUNT(*) FILTER (WHERE offer_status = 'TIMED_OUT')::int AS timed_out_count,
       COUNT(*) FILTER (WHERE offer_status = 'REJECTED')::int AS declined_count
     FROM dispatch_assignments`
  );

  const locationFreshnessResult = await query(
    `SELECT
       COUNT(DISTINCT u.id)::int AS total_partners,
       COUNT(DISTINCT u.id) FILTER (
         WHERE latest_loc.recorded_at IS NOT NULL AND latest_loc.recorded_at >= NOW() - INTERVAL '20 minutes'
       )::int AS fresh_gps_partners,
       COUNT(DISTINCT u.id) FILTER (
         WHERE latest_loc.recorded_at IS NOT NULL AND latest_loc.recorded_at < NOW() - INTERVAL '20 minutes'
       )::int AS stale_gps_partners,
       COUNT(DISTINCT u.id) FILTER (
         WHERE latest_loc.recorded_at IS NULL AND u.latitude IS NOT NULL AND u.longitude IS NOT NULL
       )::int AS profile_coordinates_only_partners,
       COUNT(DISTINCT u.id) FILTER (
         WHERE latest_loc.recorded_at IS NULL AND (u.latitude IS NULL OR u.longitude IS NULL)
       )::int AS missing_coordinates_partners
     FROM users u
     LEFT JOIN LATERAL (
       SELECT recorded_at
       FROM partner_location_logs pll
       WHERE pll.partner_id = u.id
       ORDER BY pll.recorded_at DESC
       LIMIT 1
     ) latest_loc ON TRUE
     WHERE u.role = 'COLLECTION_PARTNER'`
  );

  // 3. Recycling Analytics
  const batchWhereClauses = [];
  const batchParams = [];
  if (normalizedFrom) {
    batchParams.push(normalizedFrom);
    batchWhereClauses.push(`rb.created_at >= $${batchParams.length}::timestamptz`);
  }
  if (normalizedTo) {
    batchParams.push(normalizedTo);
    batchWhereClauses.push(`rb.created_at <= $${batchParams.length}::timestamptz`);
  }
  const batchWhereSql =
    batchWhereClauses.length > 0 ? `WHERE ${batchWhereClauses.join(' AND ')}` : '';

  const recyclingSummaryResult = await query(
    `SELECT
       COUNT(*)::int AS total_batches,
       COUNT(*) FILTER (WHERE rb.status IN ('RECEIVED', 'CREATED'))::int AS created_batches,
       COUNT(*) FILTER (WHERE rb.status = 'IN_PROGRESS')::int AS in_progress_batches,
       COUNT(*) FILTER (WHERE rb.status = 'COMPLETED')::int AS completed_batches,
       COUNT(*) FILTER (WHERE rb.status = 'VERIFIED')::int AS verified_batches,
       COUNT(*) FILTER (WHERE rb.status = 'REJECTED')::int AS rejected_batches,
       COALESCE(SUM(rb.total_input_weight_kg), 0)::numeric(12,3) AS total_recycled_input_weight_kg,
       COALESCE(SUM(rb.recovered_weight_kg), 0)::numeric(12,3) AS total_recovered_weight_kg,
       COALESCE(SUM(rb.residue_weight_kg), 0)::numeric(12,3) AS total_residue_weight_kg
     FROM recycling_batches rb
     ${batchWhereSql}`,
    batchParams
  );

  const collectionWeightsResult = await query(
    `SELECT
       COUNT(*)::int AS total_collection_records,
       COUNT(*) FILTER (WHERE cr.verification_status = 'VERIFIED')::int AS verified_collection_records,
       COUNT(*) FILTER (WHERE cr.verification_status = 'PENDING')::int AS pending_collection_records,
       COUNT(*) FILTER (WHERE cr.verification_status = 'REJECTED')::int AS rejected_collection_records,
       COALESCE(SUM(cr.actual_weight_kg), 0)::numeric(12,3) AS total_collected_weight_kg,
       COALESCE(SUM(cr.actual_weight_kg) FILTER (WHERE cr.verification_status = 'VERIFIED'), 0)::numeric(12,3) AS total_verified_collected_weight_kg
     FROM collection_records cr
     INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
     ${pickupWhereSql}`,
    pickupParams
  );

  // Batch yield details for anomaly detection
  const recentBatchesResult = await query(
    `SELECT
       rb.id AS batch_id,
       rb.batch_code,
       rb.status,
       rb.total_input_weight_kg,
       rb.recovered_weight_kg,
       rb.residue_weight_kg,
       rb.created_at,
       u.facility_name AS recycler_organization,
       u.full_name AS recycler_name
     FROM recycling_batches rb
     INNER JOIN users u ON u.id = rb.recycler_id
     ${batchWhereSql}
     ORDER BY rb.created_at DESC
     LIMIT 25`,
    batchParams
  );

  // 4. EPR Analytics
  const eprSummaryResult = await query(
    `SELECT
       COUNT(*) FILTER (WHERE el.entry_type = 'CREDIT_ISSUED')::int AS credit_issued_entries_count,
       COUNT(*) FILTER (WHERE el.entry_type = 'ADJUSTMENT')::int AS adjustment_entries_count,
       COUNT(*) FILTER (WHERE el.entry_type = 'REVERSAL')::int AS reversal_entries_count,
       COALESCE(SUM(el.credit_amount) FILTER (WHERE el.entry_type = 'CREDIT_ISSUED'), 0)::numeric(14,4) AS primary_credits_issued_total,
       COALESCE(
         SUM(
           CASE
             WHEN el.entry_type = 'REVERSAL' THEN -el.credit_amount
             ELSE el.credit_amount
           END
         ),
         0
       )::numeric(14,4) AS net_credit_balance,
       COALESCE(SUM(el.verified_recycled_weight_kg) FILTER (WHERE el.entry_type = 'CREDIT_ISSUED'), 0)::numeric(12,3) AS total_credited_recycled_weight_kg
     FROM epr_ledger el`
  );

  const eligiblePendingEprResult = await query(
    `SELECT
       COUNT(*)::int AS eligible_verified_batches_pending_epr,
       COALESCE(SUM(rb.recovered_weight_kg), 0)::numeric(12,3) AS proposed_pending_weight_kg
     FROM recycling_batches rb
     LEFT JOIN epr_ledger el
       ON el.recycling_batch_id = rb.id
      AND el.entry_type = 'CREDIT_ISSUED'
     WHERE rb.status = 'VERIFIED'
       AND el.id IS NULL`
  );

  const eprByCategoryResult = await query(
    `SELECT
       ec.name AS category,
       COUNT(DISTINCT rb.id)::int AS batch_count,
       COUNT(DISTINCT cr.id)::int AS collection_count,
       COALESCE(SUM(rbi.allocated_weight_kg), 0)::numeric(12,3) AS verified_category_weight_kg
     FROM recycling_batches rb
     INNER JOIN recycling_batch_items rbi ON rbi.recycling_batch_id = COALESCE(rb.replaces_batch_id, rb.id)
     INNER JOIN collection_records cr ON cr.id = rbi.collection_record_id
     INNER JOIN pickup_requests pr ON pr.id = cr.pickup_request_id
     INNER JOIN ewaste_categories ec ON ec.id = pr.category_id
     WHERE rb.status = 'VERIFIED'
     GROUP BY ec.name
     ORDER BY verified_category_weight_kg DESC`
  );

  // Assemble Section A: Collection Analytics
  const serviceAreaDemand = serviceAreaDemandResult.rows.map((row) => ({
    serviceArea: row.service_area,
    totalRequests: Number(row.total_requests || 0),
    unassignedCount: Number(row.unassigned_count || 0),
    completedCount: Number(row.completed_count || 0),
    estimatedWeightKg: round3(row.estimated_weight_kg),
    last7dRequests: Number(row.last_7d_requests || 0),
    prior7dRequests: Number(row.prior_7d_requests || 0),
  }));

  const partnerPerformance = partnerPerformanceResult.rows.map((row) => {
    const activeJobs = Number(row.active_jobs || 0);
    const maxActiveJobs = Number(row.max_active_jobs || 5);
    const utilizationPct = maxActiveJobs > 0 ? round2((activeJobs / maxActiveJobs) * 100) : 0;
    return {
      partnerId: row.partner_id,
      partnerName: row.partner_name,
      serviceArea: row.service_area || 'Unspecified',
      availabilityStatus: row.availability_status,
      isActive: Boolean(row.is_active),
      activeJobs,
      maxActiveJobs,
      utilizationPercentage: utilizationPct,
      completedCollections: Number(row.completed_collections || 0),
      totalCollectedWeightKg: round3(row.total_collected_weight_kg),
      timedOutAssignments: Number(row.timed_out_assignments || 0),
      declinedAssignments: Number(row.declined_assignments || 0),
    };
  });

  const collectionAnalytics = {
    totalPickups: Number(colSummary.total_pickups || 0),
    completedPickups: Number(colSummary.completed_pickups || 0),
    pendingPickups: Number(colSummary.pending_pickups || 0),
    unassignedPickups: Number(colSummary.unassigned_pickups || 0),
    cancelledPickups: Number(colSummary.cancelled_pickups || 0),
    totalEstimatedWeightKg: round3(colSummary.total_estimated_weight_kg),
    avgAssignmentMinutes:
      colSummary.avg_assignment_minutes !== null &&
      colSummary.avg_assignment_minutes !== undefined
        ? round2(colSummary.avg_assignment_minutes)
        : null,
    avgCollectionHours:
      colSummary.avg_collection_hours !== null &&
      colSummary.avg_collection_hours !== undefined
        ? round2(colSummary.avg_collection_hours)
        : null,
    partnerPerformance,
    serviceAreaDemand,
  };

  // Assemble Section B: Logistics Analytics
  const logSummary = logisticsSummaryResult.rows[0] || {};
  const dispSummary = dispatchStatsResult.rows[0] || {};
  const locSummary = locationFreshnessResult.rows[0] || {};

  const delayedBreakdown = {
    acceptanceDelayed: Number(logSummary.acceptance_delayed_count || 0),
    journeyStartDelayed: Number(logSummary.journey_start_delayed_count || 0),
    pickupTransitDelayed: Number(logSummary.pickup_transit_delayed_count || 0),
    deliveryTransitDelayed: Number(logSummary.delivery_transit_delayed_count || 0),
  };
  const totalDelayedJourneys =
    delayedBreakdown.acceptanceDelayed +
    delayedBreakdown.journeyStartDelayed +
    delayedBreakdown.pickupTransitDelayed +
    delayedBreakdown.deliveryTransitDelayed;

  const logisticsAnalytics = {
    activeJourneys: Number(logSummary.active_journeys || 0),
    delayedJourneys: totalDelayedJourneys,
    delayedBreakdown,
    successfulAssignments: Number(dispSummary.successful_assignments || 0),
    failedOrTimedOutAssignments: Number(dispSummary.failed_or_timed_out_assignments || 0),
    timedOutAssignments: Number(dispSummary.timed_out_count || 0),
    declinedAssignments: Number(dispSummary.declined_count || 0),
    avgDeliveryDurationHours:
      logSummary.avg_delivery_duration_hours !== null &&
      logSummary.avg_delivery_duration_hours !== undefined
        ? round2(logSummary.avg_delivery_duration_hours)
        : null,
    partnerWorkload: partnerPerformance.map((p) => ({
      partnerId: p.partnerId,
      partnerName: p.partnerName,
      serviceArea: p.serviceArea,
      availabilityStatus: p.availabilityStatus,
      activeJobs: p.activeJobs,
      maxActiveJobs: p.maxActiveJobs,
      utilizationPercentage: p.utilizationPercentage,
    })),
    locationFreshness: {
      totalPartners: Number(locSummary.total_partners || 0),
      freshGpsPartners: Number(locSummary.fresh_gps_partners || 0),
      staleGpsPartners: Number(locSummary.stale_gps_partners || 0),
      profileCoordinatesOnlyPartners: Number(
        locSummary.profile_coordinates_only_partners || 0
      ),
      missingCoordinatesPartners: Number(locSummary.missing_coordinates_partners || 0),
    },
  };

  // Assemble Section C: Recycling Analytics
  const recSummary = recyclingSummaryResult.rows[0] || {};
  const colWeights = collectionWeightsResult.rows[0] || {};
  const totalRecycledInputWeightKg = round3(recSummary.total_recycled_input_weight_kg);
  const totalRecoveredWeightKg = round3(recSummary.total_recovered_weight_kg);
  const totalResidueWeightKg = round3(recSummary.total_residue_weight_kg);
  const overallRecoveryPercentage =
    totalRecycledInputWeightKg > 0
      ? round2((totalRecoveredWeightKg / totalRecycledInputWeightKg) * 100)
      : null;
  const overallResiduePercentage =
    totalRecycledInputWeightKg > 0
      ? round2((totalResidueWeightKg / totalRecycledInputWeightKg) * 100)
      : null;

  const recentBatches = recentBatchesResult.rows.map((b) => {
    const inputKg = round3(b.total_input_weight_kg);
    const recKg = b.recovered_weight_kg !== null ? round3(b.recovered_weight_kg) : null;
    const resKg = b.residue_weight_kg !== null ? round3(b.residue_weight_kg) : null;
    const recoveryPct =
      inputKg > 0 && recKg !== null ? round2((recKg / inputKg) * 100) : null;
    return {
      batchId: b.batch_id,
      batchCode: b.batch_code,
      status: b.status,
      recyclerName: b.recycler_organization || b.recycler_name,
      inputWeightKg: inputKg,
      recoveredWeightKg: recKg,
      residueWeightKg: resKg,
      recoveryPercentage: recoveryPct,
      createdAt: b.created_at,
    };
  });

  const recyclingAnalytics = {
    totalCollectedWeightKg: round3(colWeights.total_collected_weight_kg),
    totalVerifiedCollectedWeightKg: round3(colWeights.total_verified_collected_weight_kg),
    totalRecycledInputWeightKg,
    totalRecoveredWeightKg,
    totalResidueWeightKg,
    overallRecoveryPercentage,
    overallResiduePercentage,
    collectionVerificationBreakdown: {
      total: Number(colWeights.total_collection_records || 0),
      verified: Number(colWeights.verified_collection_records || 0),
      pending: Number(colWeights.pending_collection_records || 0),
      rejected: Number(colWeights.rejected_collection_records || 0),
    },
    batchesByStatus: {
      total: Number(recSummary.total_batches || 0),
      CREATED: Number(recSummary.created_batches || 0),
      IN_PROGRESS: Number(recSummary.in_progress_batches || 0),
      COMPLETED: Number(recSummary.completed_batches || 0),
      VERIFIED: Number(recSummary.verified_batches || 0),
      REJECTED: Number(recSummary.rejected_batches || 0),
    },
    recentBatches,
  };

  // Assemble Section D: EPR Analytics
  const eprRow = eprSummaryResult.rows[0] || {};
  const pendingEprRow = eligiblePendingEprResult.rows[0] || {};

  const eprAnalytics = {
    eligibleVerifiedBatchesPendingEpr: Number(
      pendingEprRow.eligible_verified_batches_pending_epr || 0
    ),
    proposedPendingWeightKg: round3(pendingEprRow.proposed_pending_weight_kg),
    proposedPendingCreditsReference: round3(pendingEprRow.proposed_pending_weight_kg),
    approvedCreditsIssuedTotal: round2(eprRow.primary_credits_issued_total),
    netCreditBalance: round2(eprRow.net_credit_balance),
    totalCreditedRecycledWeightKg: round3(eprRow.total_credited_recycled_weight_kg),
    ledgerEntriesBreakdown: {
      CREDIT_ISSUED: Number(eprRow.credit_issued_entries_count || 0),
      ADJUSTMENT: Number(eprRow.adjustment_entries_count || 0),
      REVERSAL: Number(eprRow.reversal_entries_count || 0),
    },
    pendingBatchVerificationCount: Number(recSummary.completed_batches || 0),
    rejectedBatchesCount: Number(recSummary.rejected_batches || 0),
    creditsByCategory: eprByCategoryResult.rows.map((cat) => ({
      category: cat.category,
      batchCount: Number(cat.batch_count || 0),
      collectionCount: Number(cat.collection_count || 0),
      verifiedWeightKg: round3(cat.verified_category_weight_kg),
    })),
    complianceExceptions: {
      rejectedCollectionsCount: Number(colWeights.rejected_collection_records || 0),
      rejectedBatchesCount: Number(recSummary.rejected_batches || 0),
      reversalLedgerCount: Number(eprRow.reversal_entries_count || 0),
    },
  };

  // Assemble Section E: Predictive Intelligence & Risk Forecasts
  const totalSamplePickups = collectionAnalytics.totalPickups;
  const totalSampleBatches = recyclingAnalytics.batchesByStatus.total;
  const confidenceLevel =
    totalSamplePickups >= 20 && totalSampleBatches >= 5
      ? 'MODERATE_EMPIRICAL_CONFIDENCE'
      : 'LOW_SAMPLE_SIZE_EXPLORATORY';

  const demandForecastByArea = serviceAreaDemand.map((area) => {
    const activePartnersInArea = partnerPerformance.filter(
      (p) =>
        p.isActive &&
        p.availabilityStatus === 'AVAILABLE' &&
        p.serviceArea.toLowerCase() === area.serviceArea.toLowerCase()
    ).length;

    const weeklyBaseline =
      area.last7dRequests > 0
        ? area.last7dRequests
        : area.prior7dRequests > 0
        ? area.prior7dRequests
        : Math.max(1, Math.ceil(area.totalRequests / 2));

    const trendDelta = area.last7dRequests - area.prior7dRequests;
    const projectedNext7dRequests = Math.max(
      area.unassignedCount,
      Math.round(weeklyBaseline + Math.max(0, trendDelta * 0.5))
    );

    let demandPressure = 'BALANCED';
    if (area.unassignedCount > 0 && activePartnersInArea === 0) {
      demandPressure = 'CRITICAL_NO_AVAILABLE_PARTNER';
    } else if (projectedNext7dRequests > activePartnersInArea * 4) {
      demandPressure = 'HIGH_DEMAND_PRESSURE';
    }

    return {
      serviceArea: area.serviceArea,
      historicalTotalRequests: area.totalRequests,
      last7dRequests: area.last7dRequests,
      prior7dRequests: area.prior7dRequests,
      currentlyUnassigned: area.unassignedCount,
      availablePartnersInArea: activePartnersInArea,
      projectedNext7dRequests,
      demandPressure,
    };
  });

  const workloadImbalanceAlerts = [];
  for (const partner of partnerPerformance) {
    if (partner.utilizationPercentage >= 80) {
      workloadImbalanceAlerts.push({
        partnerId: partner.partnerId,
        partnerName: partner.partnerName,
        serviceArea: partner.serviceArea,
        severity: partner.utilizationPercentage >= 100 ? 'HIGH' : 'MEDIUM',
        issue: `High active job utilization (${partner.activeJobs}/${partner.maxActiveJobs} active jobs, ${partner.utilizationPercentage}%).`,
        recommendation: `Rebalance incoming pickups in ${partner.serviceArea} to under-utilized partners or increase partner capacity.`,
      });
    } else if (
      partner.isActive &&
      partner.availabilityStatus !== 'AVAILABLE' &&
      partner.activeJobs === 0
    ) {
      workloadImbalanceAlerts.push({
        partnerId: partner.partnerId,
        partnerName: partner.partnerName,
        serviceArea: partner.serviceArea,
        severity: 'LOW',
        issue: `Partner is marked ${partner.availabilityStatus} with 0 active jobs.`,
        recommendation: `Confirm partner shift availability in ${partner.serviceArea} to expand automatic dispatch coverage.`,
      });
    }
  }

  const dispatchBottlenecks = [];
  if (collectionAnalytics.unassignedPickups > 0) {
    dispatchBottlenecks.push({
      code: 'UNASSIGNED_PICKUP_QUEUE',
      severity: 'HIGH',
      count: collectionAnalytics.unassignedPickups,
      detail: `${collectionAnalytics.unassignedPickups} pickup request(s) are currently unassigned in REQUESTED status.`,
      recommendedAction:
        'Ensure active collection partners have matching service areas or GPS coordinates within service radius.',
    });
  }
  if (
    logisticsAnalytics.timedOutAssignments > 0 ||
    logisticsAnalytics.declinedAssignments > 0
  ) {
    dispatchBottlenecks.push({
      code: 'PARTNER_ACCEPTANCE_ATTRITION',
      severity: 'MEDIUM',
      count:
        logisticsAnalytics.timedOutAssignments + logisticsAnalytics.declinedAssignments,
      detail: `${logisticsAnalytics.timedOutAssignments} expired/timed-out and ${logisticsAnalytics.declinedAssignments} declined dispatch assignment(s) recorded.`,
      recommendedAction:
        'Monitor partner acceptance SLAs and run SLA checks to automatically reassign stalled pickups.',
    });
  }
  if (logisticsAnalytics.locationFreshness.missingCoordinatesPartners > 0) {
    dispatchBottlenecks.push({
      code: 'PARTNER_MISSING_GPS_COORDINATES',
      severity: 'LOW',
      count: logisticsAnalytics.locationFreshness.missingCoordinatesPartners,
      detail: `${logisticsAnalytics.locationFreshness.missingCoordinatesPartners} partner(s) have no GPS coordinates recorded, relying solely on service-area text matching.`,
      recommendedAction:
        'Request collection partners to update their live GPS location from the Partner Portal.',
    });
  }

  const operationalDelayEstimates = {
    currentlyDelayedJourneys: totalDelayedJourneys,
    delayedBreakdown,
    estimatedAssignmentLatencyMinutes: collectionAnalytics.avgAssignmentMinutes ?? 5,
    estimatedCollectionTurnaroundHours: collectionAnalytics.avgCollectionHours ?? 24,
    estimatedRecyclerDeliveryHours: logisticsAnalytics.avgDeliveryDurationHours ?? 12,
    delayRiskAssessment:
      totalDelayedJourneys > 0
        ? `${totalDelayedJourneys} active journey(s) currently exceed configured stage SLA thresholds.`
        : 'All active journeys are currently within configured stage SLA thresholds.',
  };

  const recyclingTrendAnomalies = [];
  for (const batch of recyclingAnalytics.recentBatches) {
    if (batch.recoveryPercentage !== null && batch.recoveryPercentage < 40 && batch.recoveredWeightKg > 0) {
      recyclingTrendAnomalies.push({
        batchCode: batch.batchCode,
        recyclerName: batch.recyclerName,
        anomalyType: 'LOW_RECOVERY_YIELD',
        recoveryPercentage: batch.recoveryPercentage,
        detail: `Batch ${batch.batchCode} recorded a ${batch.recoveryPercentage}% recovery rate (<40% threshold).`,
      });
    } else if (batch.recoveryPercentage !== null && batch.recoveryPercentage > 98) {
      recyclingTrendAnomalies.push({
        batchCode: batch.batchCode,
        recyclerName: batch.recyclerName,
        anomalyType: 'NEAR_ZERO_RESIDUE_YIELD',
        recoveryPercentage: batch.recoveryPercentage,
        detail: `Batch ${batch.batchCode} recorded a ${batch.recoveryPercentage}% recovery rate (>98% threshold). Verify residue weighing log.`,
      });
    }
  }

  const capacityRecommendations = [];
  for (const areaForecast of demandForecastByArea) {
    if (areaForecast.demandPressure === 'CRITICAL_NO_AVAILABLE_PARTNER') {
      capacityRecommendations.push(
        `Activate or onboard at least 1 available collection partner in ${areaForecast.serviceArea} to clear ${areaForecast.currentlyUnassigned} unassigned pickup(s).`
      );
    } else if (areaForecast.demandPressure === 'HIGH_DEMAND_PRESSURE') {
      capacityRecommendations.push(
        `Increase partner capacity in ${areaForecast.serviceArea} (projected 7-day demand: ${areaForecast.projectedNext7dRequests} pickups across ${areaForecast.availablePartnersInArea} available partner(s)).`
      );
    }
  }
  if (recyclingAnalytics.collectionVerificationBreakdown.pending > 0) {
    capacityRecommendations.push(
      `Clear ${recyclingAnalytics.collectionVerificationBreakdown.pending} pending collection verification record(s) in Admin Review to unlock recycler batch creation.`
    );
  }
  if (eprAnalytics.pendingBatchVerificationCount > 0) {
    capacityRecommendations.push(
      `Review ${eprAnalytics.pendingBatchVerificationCount} COMPLETED recycling batch(es) awaiting Admin verification.`
    );
  }
  if (eprAnalytics.eligibleVerifiedBatchesPendingEpr > 0) {
    capacityRecommendations.push(
      `Review ${eprAnalytics.eligibleVerifiedBatchesPendingEpr} VERIFIED batch(es) (${eprAnalytics.proposedPendingWeightKg} kg recovered material) eligible for Admin EPR credit issuance.`
    );
  }
  if (capacityRecommendations.length === 0) {
    capacityRecommendations.push(
      'Platform capacity across collection, logistics, recycling verification, and EPR issuance is currently balanced.'
    );
  }

  const predictiveIntelligence = {
    confidenceLevel,
    sampleSizeSummary: {
      pickupRecordsAnalyzed: totalSamplePickups,
      recyclingBatchesAnalyzed: totalSampleBatches,
      partnersAnalyzed: partnerPerformance.length,
    },
    dataLimitations:
      totalSamplePickups < 20
        ? 'Historical dataset contains fewer than 20 pickup requests in the selected window; forecasts represent short-horizon empirical projections rather than seasonal statistical models.'
        : 'Projections are derived from rolling 7-day and 14-day empirical PostgreSQL operational metrics.',
    demandForecastByArea,
    workloadImbalanceAlerts,
    dispatchBottlenecks,
    operationalDelayEstimates,
    recyclingTrendAnomalies,
    capacityRecommendations,
  };

  return {
    generatedAt: new Date().toISOString(),
    databaseAvailable: true,
    filters: {
      dateFrom: normalizedFrom,
      dateTo: normalizedTo,
      serviceArea: normalizedArea,
    },
    collectionAnalytics,
    logisticsAnalytics,
    recyclingAnalytics,
    eprAnalytics,
    predictiveIntelligence,
  };
}

export function createIntelligenceContextProvider({
  query = defaultQuery,
  isDatabaseConfigured = defaultIsDatabaseConfigured,
} = {}) {
  async function resolveIntelligenceContext({
    user,
    dateFrom = null,
    dateTo = null,
    serviceArea = null,
  }) {
    if (!user || user.role !== ROLES.ADMIN) {
      throw createIntelligenceRoleError(
        'Only Administrators can access platform-wide operational intelligence analytics.'
      );
    }

    const analytics = await computePlatformIntelligenceAnalytics(
      { dateFrom, dateTo, serviceArea },
      { query, isDatabaseConfigured }
    );

    return {
      provider: 'intelligence-context-provider',
      scope: 'PLATFORM_OPERATIONAL_INTELLIGENCE',
      analytics,
    };
  }

  return {
    name: 'intelligence-context-provider',
    resolveIntelligenceContext,
    async provide({ user, requestContext = {} }) {
      return resolveIntelligenceContext({
        user,
        dateFrom: requestContext.dateFrom || null,
        dateTo: requestContext.dateTo || null,
        serviceArea: requestContext.serviceArea || null,
      });
    },
  };
}

export const defaultIntelligenceContextProvider = createIntelligenceContextProvider();
