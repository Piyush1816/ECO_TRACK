import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DISPATCH_ASSIGNMENT_SOURCES,
  PICKUP_STATUSES,
  ROLES,
} from '../src/utils/constants.js';
import {
  normalizeServiceArea,
  extractServiceAreaSegments,
  doServiceAreasMatch,
  diagnoseDispatchIneligibility,
  rankEligiblePartners,
} from '../src/utils/geo.js';
import { autoAssignPickupInTransaction } from '../src/services/dispatchService.js';
import { evaluateDispatchDeterministically } from '../src/ai/agents/dispatchAgent.js';
import {
  createCitizenIntakeService,
  mergeCitizenIntakeDraft,
} from '../src/ai/services/citizenIntakeService.js';
import { createPickupContextProvider } from '../src/ai/context/pickupContextProvider.js';
import { createAiLogger } from '../src/ai/aiLogger.js';

const REFERENCE_DATE = new Date('2026-12-01T10:00:00Z');

function createDispatchMockClient({
  pickupRow,
  availablePartnerRows = [],
  fleetCountsRow = null,
  excludedPartnerIds = [],
}) {
  const executedSql = [];
  const client = {
    async query(sql, params) {
      executedSql.push({ sql: sql.trim(), params });

      if (sql.includes('FROM users u') && sql.includes('FOR UPDATE OF u')) {
        return { rows: availablePartnerRows };
      }
      if (sql.includes('AS active_total') && sql.includes('FROM users')) {
        return { rows: fleetCountsRow ? [fleetCountsRow] : [] };
      }
      if (sql.includes('FROM pickup_requests') && sql.includes('FOR UPDATE')) {
        return { rows: pickupRow ? [pickupRow] : [] };
      }
      if (sql.includes('FROM dispatch_assignments') && sql.includes('DISTINCT partner_id')) {
        return { rows: excludedPartnerIds.map((partner_id) => ({ partner_id })) };
      }
      if (sql.includes('FROM dispatch_settings')) {
        return {
          rows: [
            {
              acceptance_timeout_minutes: 15,
              max_active_jobs_per_partner: 3,
              default_service_radius_km: 25,
            },
          ],
        };
      }
      if (sql.includes('SELECT id FROM users WHERE role =')) {
        return { rows: [{ id: '00000000-0000-4000-8000-000000000999' }] };
      }
      if (sql.includes('INSERT INTO dispatch_assignments')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000801',
              partner_id: params[1],
              assignment_source: params[2],
              offer_status: params[3],
              distance_km: params[4],
              expires_at: params[6],
              created_at: new Date().toISOString(),
            },
          ],
        };
      }
      return { rows: [{ id: 'evt-mock-1' }] };
    },
  };

  return { client, executedSql };
}

// ---------------------------------------------------------------------------
// 1. Matching service areas without GPS (case, whitespace, punctuation, zones)
// ---------------------------------------------------------------------------
test('1. Matching service areas without GPS qualify reliably across case, whitespace, punctuation, and explicit zone lists', () => {
  assert.equal(normalizeServiceArea('  Sector-18,  Noida '), 'sector 18 noida');
  assert.deepEqual(
    extractServiceAreaSegments('Lovely Professional University (LPU), Phagwara'),
    ['lpu', 'lovely professional university', 'phagwara']
  );

  // Case + whitespace + punctuation
  assert.equal(doServiceAreasMatch('  lpu  ', 'LPU'), true);
  assert.equal(doServiceAreasMatch('Sector 18, Noida', 'sector-18 noida'), true);
  // Multi-zone partner list and parenthetical alias
  assert.equal(doServiceAreasMatch('LPU', 'LPU, Phagwara, Jalandhar'), true);
  assert.equal(doServiceAreasMatch('LPU, Phagwara', 'LPU'), true);
  assert.equal(doServiceAreasMatch('Lovely Professional University (LPU)', 'LPU'), true);

  const pickup = {
    pickupLatitude: null,
    pickupLongitude: null,
    serviceArea: '  LPU  ',
    pickupAddress: 'BH1, Lovely Professional University',
  };

  const partners = [
    {
      id: 'partner-lpu-busy',
      fullName: 'Busy LPU Partner',
      isActive: true,
      role: ROLES.COLLECTION_PARTNER,
      availabilityStatus: 'AVAILABLE',
      latitude: null,
      longitude: null,
      serviceArea: 'LPU, Phagwara',
      activeJobsCount: 2,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-lpu-free',
      fullName: 'Free LPU Partner',
      isActive: true,
      role: ROLES.COLLECTION_PARTNER,
      availabilityStatus: 'AVAILABLE',
      latitude: null,
      longitude: null,
      serviceArea: 'lpu',
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.deepEqual(
    ranked.map((p) => p.id),
    ['partner-lpu-free', 'partner-lpu-busy']
  );
  assert.equal(ranked[0].matchMode, 'SERVICE_AREA_MATCH');
  assert.equal(ranked[0].distanceKm, null);

  // Dispatch Agent must agree 100% with Stage 9 rankEligiblePartners
  const advisory = evaluateDispatchDeterministically({
    targetPickup: pickup,
    partners,
  });
  assert.equal(advisory.eligibilityResult, 'ELIGIBLE_PARTNER_FOUND');
  assert.equal(advisory.recommendedPartnerId, 'partner-lpu-free');
  assert.equal(advisory.alternativeEligiblePartners.length, 1);
  assert.equal(advisory.alternativeEligiblePartners[0].partnerId, 'partner-lpu-busy');
});

// ---------------------------------------------------------------------------
// 2. Mismatched service areas (strictly rejected, never match unrelated areas)
// ---------------------------------------------------------------------------
test('2. Mismatched and cross-city service areas never match and diagnose SERVICE_AREA_MISMATCH', async () => {
  assert.equal(doServiceAreasMatch('LPU', 'Amritsar'), false);
  assert.equal(doServiceAreasMatch('Noida', 'Greater Noida'), false);
  assert.equal(doServiceAreasMatch('PU', 'LPU'), false);
  assert.equal(doServiceAreasMatch('Sector 18, Gurgaon', 'Sector 18, Noida'), false);

  const { client, executedSql } = createDispatchMockClient({
    pickupRow: {
      id: '00000000-0000-4000-8000-000000000501',
      request_code: 'REQ-2026-MISMATCH',
      citizen_id: '00000000-0000-4000-8000-000000000001',
      status: 'PENDING',
      assigned_partner_id: null,
      pickup_address: 'Block A, Sector 18, Gurgaon',
      pickup_latitude: null,
      pickup_longitude: null,
      service_area: 'Sector 18, Gurgaon',
    },
    availablePartnerRows: [
      {
        id: '00000000-0000-4000-8000-000000000601',
        full_name: 'Noida Partner',
        email: 'noida@eco.test',
        role: ROLES.COLLECTION_PARTNER,
        is_active: true,
        availability_status: 'AVAILABLE',
        latitude: null,
        longitude: null,
        service_area: 'Sector 18, Noida',
        service_radius_km: 25,
        max_active_jobs: 3,
        active_jobs_count: 0,
      },
    ],
  });

  const result = await autoAssignPickupInTransaction(client, {
    pickupId: '00000000-0000-4000-8000-000000000501',
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
  });

  assert.equal(result.assigned, false);
  assert.equal(result.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(result.reason, 'SERVICE_AREA_MISMATCH');
  assert.match(result.explanation, /Sector 18, Gurgaon/i);
  assert.ok(executedSql.some((q) => q.sql.includes('INSERT INTO pickup_logistics_events')));
});

// ---------------------------------------------------------------------------
// 3. Missing partner service area
// ---------------------------------------------------------------------------
test('3. Missing partner service area without GPS fails cleanly with PARTNERS_MISSING_SERVICE_AREA', async () => {
  const { client } = createDispatchMockClient({
    pickupRow: {
      id: '00000000-0000-4000-8000-000000000502',
      request_code: 'REQ-2026-NOPAREA',
      citizen_id: '00000000-0000-4000-8000-000000000001',
      status: 'PENDING',
      assigned_partner_id: null,
      pickup_address: 'BH1, Lovely Professional University',
      pickup_latitude: null,
      pickup_longitude: null,
      service_area: 'LPU',
    },
    availablePartnerRows: [
      {
        id: '00000000-0000-4000-8000-000000000602',
        full_name: 'Unconfigured Partner',
        email: 'unconf@eco.test',
        role: ROLES.COLLECTION_PARTNER,
        is_active: true,
        availability_status: 'AVAILABLE',
        latitude: null,
        longitude: null,
        service_area: null,
        service_radius_km: 25,
        max_active_jobs: 3,
        active_jobs_count: 0,
      },
    ],
  });

  const result = await autoAssignPickupInTransaction(client, {
    pickupId: '00000000-0000-4000-8000-000000000502',
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
  });

  assert.equal(result.assigned, false);
  assert.equal(result.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(result.reason, 'PARTNERS_MISSING_SERVICE_AREA');
  assert.match(result.explanation, /do not have a service area configured/i);
});

// ---------------------------------------------------------------------------
// 4. Missing pickup service area without GPS
// ---------------------------------------------------------------------------
test('4. Missing pickup service area without GPS returns UNASSIGNED with MISSING_PICKUP_LOCATION_AND_SERVICE_AREA', async () => {
  const { client } = createDispatchMockClient({
    pickupRow: {
      id: '00000000-0000-4000-8000-000000000503',
      request_code: 'REQ-2026-NOLOC',
      citizen_id: '00000000-0000-4000-8000-000000000001',
      status: 'PENDING',
      assigned_partner_id: null,
      pickup_address: 'BH1, Hostel Block, Phagwara',
      pickup_latitude: null,
      pickup_longitude: null,
      service_area: null,
    },
    availablePartnerRows: [
      {
        id: '00000000-0000-4000-8000-000000000603',
        full_name: 'LPU Partner',
        email: 'lpu@eco.test',
        role: ROLES.COLLECTION_PARTNER,
        is_active: true,
        availability_status: 'AVAILABLE',
        latitude: null,
        longitude: null,
        service_area: 'LPU',
        service_radius_km: 25,
        max_active_jobs: 3,
        active_jobs_count: 0,
      },
    ],
  });

  const result = await autoAssignPickupInTransaction(client, {
    pickupId: '00000000-0000-4000-8000-000000000503',
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
  });

  assert.equal(result.assigned, false);
  assert.equal(result.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(result.reason, 'MISSING_PICKUP_LOCATION_AND_SERVICE_AREA');
  assert.match(result.explanation, /neither GPS coordinates nor a service area/i);
});

// ---------------------------------------------------------------------------
// 5. GPS-based nearest eligible partner & service-radius enforcement
// ---------------------------------------------------------------------------
test('5. GPS-based dispatch picks nearest eligible partner within serviceRadiusKm and reports OUTSIDE_SERVICE_RADIUS when out of range', () => {
  const pickup = {
    pickupLatitude: 31.255992,
    pickupLongitude: 75.705143,
    serviceArea: null,
  };

  const partners = [
    {
      id: 'partner-far-out-of-radius',
      fullName: 'Far Partner',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 31.634,
      longitude: 74.8723,
      serviceRadiusKm: 20,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-mid',
      fullName: 'Mid Partner',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 31.326,
      longitude: 75.5762,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-nearest',
      fullName: 'Nearest Partner',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 31.257,
      longitude: 75.706,
      serviceRadiusKm: 10,
      activeJobsCount: 1,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.deepEqual(
    ranked.map((p) => p.id),
    ['partner-nearest', 'partner-mid']
  );
  assert.equal(ranked[0].matchMode, 'HAVERSINE_DISTANCE');
  assert.ok(ranked[0].distanceKm < 1);

  // When only out-of-radius partner exists
  const outOnly = rankEligiblePartners({
    pickup,
    partners: [partners[0]],
  });
  assert.equal(outOnly.length, 0);

  const diag = diagnoseDispatchIneligibility({
    pickup,
    candidatePartners: [partners[0]],
  });
  assert.equal(diag.code, 'OUTSIDE_SERVICE_RADIUS');
});

// ---------------------------------------------------------------------------
// 6. Partner unavailable
// ---------------------------------------------------------------------------
test('6. Unavailable partners are never assigned and diagnose ALL_PARTNERS_UNAVAILABLE', async () => {
  const ranked = rankEligiblePartners({
    pickup: { pickupLatitude: null, pickupLongitude: null, serviceArea: 'LPU' },
    partners: [
      {
        id: 'partner-offline',
        isActive: true,
        availabilityStatus: 'UNAVAILABLE',
        serviceArea: 'LPU',
        activeJobsCount: 0,
        maxActiveJobs: 3,
      },
    ],
  });
  assert.equal(ranked.length, 0);

  const { client } = createDispatchMockClient({
    pickupRow: {
      id: '00000000-0000-4000-8000-000000000506',
      request_code: 'REQ-2026-OFFLINE',
      citizen_id: '00000000-0000-4000-8000-000000000001',
      status: 'PENDING',
      assigned_partner_id: null,
      pickup_address: 'BH1, Lovely Professional University',
      pickup_latitude: null,
      pickup_longitude: null,
      service_area: 'LPU',
    },
    availablePartnerRows: [],
    fleetCountsRow: { active_total: 2, available_total: 0 },
  });

  const result = await autoAssignPickupInTransaction(client, {
    pickupId: '00000000-0000-4000-8000-000000000506',
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
  });

  assert.equal(result.assigned, false);
  assert.equal(result.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(result.reason, 'ALL_PARTNERS_UNAVAILABLE');
  assert.match(result.explanation, /UNAVAILABLE/);
});

// ---------------------------------------------------------------------------
// 7. Partner capacity exceeded
// ---------------------------------------------------------------------------
test('7. Partners at or above maxActiveJobs are excluded and diagnose ALL_PARTNERS_AT_CAPACITY', async () => {
  const { client } = createDispatchMockClient({
    pickupRow: {
      id: '00000000-0000-4000-8000-000000000507',
      request_code: 'REQ-2026-FULLCAP',
      citizen_id: '00000000-0000-4000-8000-000000000001',
      status: 'PENDING',
      assigned_partner_id: null,
      pickup_address: 'BH1, Lovely Professional University',
      pickup_latitude: null,
      pickup_longitude: null,
      service_area: 'LPU',
    },
    availablePartnerRows: [
      {
        id: '00000000-0000-4000-8000-000000000607',
        full_name: 'At-Capacity LPU Partner',
        email: 'full@eco.test',
        role: ROLES.COLLECTION_PARTNER,
        is_active: true,
        availability_status: 'AVAILABLE',
        latitude: null,
        longitude: null,
        service_area: 'LPU',
        service_radius_km: 25,
        max_active_jobs: 3,
        active_jobs_count: 3,
      },
    ],
  });

  const result = await autoAssignPickupInTransaction(client, {
    pickupId: '00000000-0000-4000-8000-000000000507',
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
  });

  assert.equal(result.assigned, false);
  assert.equal(result.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(result.reason, 'ALL_PARTNERS_AT_CAPACITY');
  assert.match(result.explanation, /maximum active job capacity/i);
});

// ---------------------------------------------------------------------------
// 8. End-to-end Citizen AI Intake Confirmation -> Transactional Auto-Dispatch
// ---------------------------------------------------------------------------
test('8. Citizen AI intake preserves serviceArea and automatically assigns matching partner inside transaction on confirmation', async () => {
  const citizen = {
    id: '11111111-1111-4111-8111-111111111111',
    role: ROLES.CITIZEN,
    fullName: 'Asha Citizen',
  };

  // Verify draft merging never silently discards serviceArea across turns
  const turn1Draft = mergeCitizenIntakeDraft(
    {},
    {
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Mobile Phone', quantity: 1 },
      ],
      categoryCode: 'IT_EQUIPMENT',
      serviceArea: '  LPU, Phagwara  ',
    }
  );
  const turn2Draft = mergeCitizenIntakeDraft(turn1Draft, {
    pickupAddress: 'BH1, Lovely Professional University, Phagwara',
    preferredPickupDate: '2026-12-03',
    estimatedWeightKg: 4.5,
    serviceArea: '', // empty on later turn must retain previously captured serviceArea
  });

  assert.equal(turn2Draft.serviceArea, 'LPU, Phagwara');

  let persistedServiceArea = null;
  let transactionExecutedSql = [];

  const service = createCitizenIntakeService({
    pickupContextProvider: createPickupContextProvider({
      isDatabaseConfigured: () => true,
      query: async () => ({ rows: [] }),
    }),
    logger: createAiLogger({ isDatabaseConfigured: () => false }),
    isDatabaseConfigured: () => false,
    createPickupFn: async (payload) => {
      persistedServiceArea = payload.serviceArea;

      const pickupId = '00000000-0000-4000-8000-000000000508';
      const { client, executedSql } = createDispatchMockClient({
        pickupRow: {
          id: pickupId,
          request_code: 'REQ-2026-AUTO001',
          citizen_id: payload.citizenId,
          status: PICKUP_STATUSES.PENDING,
          assigned_partner_id: null,
          pickup_address: payload.pickupAddress,
          pickup_latitude: payload.pickupLatitude ?? null,
          pickup_longitude: payload.pickupLongitude ?? null,
          service_area: payload.serviceArea,
        },
        availablePartnerRows: [
          {
            id: '00000000-0000-4000-8000-000000000608',
            full_name: 'Vikram LPU Partner',
            email: 'vikram@eco.test',
            role: ROLES.COLLECTION_PARTNER,
            is_active: true,
            availability_status: 'AVAILABLE',
            latitude: null,
            longitude: null,
            service_area: 'LPU',
            service_radius_km: 25,
            max_active_jobs: 3,
            active_jobs_count: 0,
          },
        ],
      });

      const dispatch = await autoAssignPickupInTransaction(client, {
        pickupId,
        source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_DISPATCH,
        actorId: payload.citizenId,
        actorRole: ROLES.CITIZEN,
        fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
      });
      transactionExecutedSql = executedSql;

      return {
        pickup: {
          id: pickupId,
          requestCode: 'REQ-2026-AUTO001',
          citizenId: payload.citizenId,
          itemsSummary: payload.itemsSummary,
          estimatedWeightKg: payload.estimatedWeightKg,
          pickupAddress: payload.pickupAddress,
          serviceArea: payload.serviceArea,
          preferredPickupDate: payload.preferredPickupDate,
          status: dispatch.status,
          assignedPartner: dispatch.assigned ? dispatch.partner : null,
        },
        dispatch,
        idempotentReplay: false,
      };
    },
  });

  const confirmed = await service.confirmCitizenIntakePickup({
    user: citizen,
    draftPickup: turn2Draft,
    idempotencyKey: 'idem_dispatch_eligibility_008',
    confirmed: true,
    referenceDate: REFERENCE_DATE,
  });

  assert.equal(persistedServiceArea, 'LPU, Phagwara');
  assert.equal(confirmed.success, true);
  assert.equal(confirmed.pickup.status, PICKUP_STATUSES.ASSIGNED);
  assert.equal(confirmed.dispatch.assigned, true);
  assert.equal(confirmed.dispatch.partner.fullName, 'Vikram LPU Partner');
  assert.equal(confirmed.dispatch.partner.matchMode, 'SERVICE_AREA_MATCH');
  assert.ok(transactionExecutedSql.some((q) => q.sql.includes('INSERT INTO dispatch_assignments')));
  assert.ok(transactionExecutedSql.some((q) => q.sql.includes('INSERT INTO notifications')));
});

// ---------------------------------------------------------------------------
// 9. Silent opportunistic retry (recordFailureEvent: false) does not spam logs
// ---------------------------------------------------------------------------
test('9. Opportunistic retry with recordFailureEvent=false does not mutate pickup or spam events when still ineligible', async () => {
  const { client, executedSql } = createDispatchMockClient({
    pickupRow: {
      id: '00000000-0000-4000-8000-000000000509',
      request_code: 'REQ-2026-WAIT01',
      citizen_id: '00000000-0000-4000-8000-000000000001',
      status: PICKUP_STATUSES.UNASSIGNED,
      assigned_partner_id: null,
      pickup_address: 'Remote Area',
      pickup_latitude: null,
      pickup_longitude: null,
      service_area: 'RemoteZone',
    },
    availablePartnerRows: [
      {
        id: '00000000-0000-4000-8000-000000000609',
        full_name: 'LPU Partner',
        email: 'lpu@eco.test',
        role: ROLES.COLLECTION_PARTNER,
        is_active: true,
        availability_status: 'AVAILABLE',
        latitude: null,
        longitude: null,
        service_area: 'LPU',
        service_radius_km: 25,
        max_active_jobs: 3,
        active_jobs_count: 0,
      },
    ],
  });

  const retryResult = await autoAssignPickupInTransaction(client, {
    pickupId: '00000000-0000-4000-8000-000000000509',
    source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_RETRY,
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
    recordFailureEvent: false,
  });

  assert.equal(retryResult.assigned, false);
  assert.equal(retryResult.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(retryResult.reason, 'SERVICE_AREA_MISMATCH');
  assert.equal(
    executedSql.some((q) => q.sql.includes('UPDATE pickup_requests')),
    false
  );
  assert.equal(
    executedSql.some((q) => q.sql.includes('INSERT INTO pickup_logistics_events')),
    false
  );
  assert.equal(
    executedSql.some((q) => q.sql.includes('INSERT INTO notifications')),
    false
  );
});
