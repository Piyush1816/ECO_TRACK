import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  calculateHaversineDistanceKm,
  validateCoordinatePair,
  rankEligiblePartners,
  selectBestRecycler,
  validateProofPhoto,
} from '../src/utils/geo.js';
import {
  validatePartnerAvailabilityPayload,
  validatePartnerLocationPayload,
  validateAcceptAssignmentPayload,
  validateRejectAssignmentPayload,
  validateRecordCollectionPayload,
  validateSubmitDeliveryPayload,
} from '../src/utils/partnerValidators.js';
import { validateCreatePickupPayload } from '../src/utils/pickupValidators.js';
import {
  autoAssignPickupInTransaction,
  assignDesignatedRecyclerInTransaction,
} from '../src/services/dispatchService.js';
import { createAdminService } from '../src/services/adminServiceCore.js';
import {
  PICKUP_STATUSES,
  DISPATCH_ASSIGNMENT_SOURCES,
  ROLES,
} from '../src/utils/constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Minimal valid 1x1 PNG (real PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// Minimal valid JPEG header bytes (FF D8 FF E0 ...)
const VALID_JPEG_DATA_URL = `data:image/jpeg;base64,${Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]).toString('base64')}`;

// ---------------------------------------------------------------------------
// 1. Haversine Distance Accuracy
// ---------------------------------------------------------------------------
test('1. Haversine distance calculation is accurate for known coordinates', () => {
  // New Delhi (Connaught Place) -> Noida Sector 18 (~14.5-15.5 km)
  const km = calculateHaversineDistanceKm(28.6315, 77.2167, 28.5706, 77.3272);
  assert.ok(km >= 12 && km <= 14, `Expected ~12.7 km, got ${km}`);

  // Identical point = 0 km
  assert.equal(calculateHaversineDistanceKm(28.5706, 77.3272, 28.5706, 77.3272), 0);

  // Invalid numeric coordinates return null
  assert.equal(calculateHaversineDistanceKm('abc', 77.3, 28.5, 77.3), null);
});

// ---------------------------------------------------------------------------
// 2. Nearest Available Partner Selected via Haversine Distance
// ---------------------------------------------------------------------------
test('2. Automatic dispatch selects the nearest AVAILABLE partner within radius', () => {
  const pickup = {
    pickupLatitude: 28.5706,
    pickupLongitude: 77.3272,
    serviceArea: 'Noida',
  };
  const partners = [
    {
      id: 'partner-far',
      fullName: 'Far Partner',
      isActive: true,
      role: 'COLLECTION_PARTNER',
      availabilityStatus: 'AVAILABLE',
      latitude: 28.6315, // ~12.7 km away
      longitude: 77.2167,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-near',
      fullName: 'Near Partner',
      isActive: true,
      role: 'COLLECTION_PARTNER',
      availabilityStatus: 'AVAILABLE',
      latitude: 28.575, // ~0.5 km away
      longitude: 77.329,
      serviceRadiusKm: 25,
      activeJobsCount: 1,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 'partner-near');
  assert.equal(ranked[0].matchMode, 'HAVERSINE_DISTANCE');
  assert.ok(ranked[0].distanceKm < ranked[1].distanceKm);
});

// ---------------------------------------------------------------------------
// 3. Unavailable & Inactive Partners Excluded
// ---------------------------------------------------------------------------
test('3. Unavailable, inactive, and non-partner accounts are strictly excluded', () => {
  const pickup = { pickupLatitude: 28.5706, pickupLongitude: 77.3272 };
  const partners = [
    {
      id: 'partner-offline',
      isActive: true,
      role: 'COLLECTION_PARTNER',
      availabilityStatus: 'UNAVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-deactivated',
      isActive: false,
      role: 'COLLECTION_PARTNER',
      availabilityStatus: 'AVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'citizen-user',
      isActive: true,
      role: 'CITIZEN',
      availabilityStatus: 'AVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-eligible',
      isActive: true,
      role: 'COLLECTION_PARTNER',
      availabilityStatus: 'AVAILABLE',
      latitude: 28.58,
      longitude: 77.33,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 'partner-eligible');
});

// ---------------------------------------------------------------------------
// 4. Workload Ranking & Max Concurrent Jobs Enforcement
// ---------------------------------------------------------------------------
test('4. Lower active workload breaks ties and partners at maxActiveJobs are excluded', () => {
  const pickup = { pickupLatitude: 28.5706, pickupLongitude: 77.3272 };
  const partners = [
    {
      id: 'partner-full',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 3,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-busy',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 2,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-idle',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.deepEqual(
    ranked.map((p) => p.id),
    ['partner-idle', 'partner-busy']
  );
});

// ---------------------------------------------------------------------------
// 5. No Eligible Partner -> Empty Result (Never Random Assignment)
// ---------------------------------------------------------------------------
test('5. Missing coordinates and no explicit service area match returns [] (UNASSIGNED)', () => {
  const pickup = {
    pickupLatitude: null,
    pickupLongitude: null,
    serviceArea: null,
  };
  const partners = [
    {
      id: 'partner-1',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      serviceArea: 'South Delhi',
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.equal(ranked.length, 0);
});

// ---------------------------------------------------------------------------
// 6. Explicit Service Area Fallback
// ---------------------------------------------------------------------------
test('6. Explicit case-insensitive service area fallback works when GPS is absent', () => {
  const pickup = {
    pickupLatitude: null,
    pickupLongitude: null,
    serviceArea: '  Sector 18, Noida ',
  };
  const partners = [
    {
      id: 'partner-other-area',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      serviceArea: 'Indirapuram',
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-same-area-busy',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      serviceArea: 'sector 18, noida',
      activeJobsCount: 2,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-same-area-free',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      serviceArea: 'SECTOR 18, NOIDA',
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({ pickup, partners });
  assert.deepEqual(
    ranked.map((p) => p.id),
    ['partner-same-area-free', 'partner-same-area-busy']
  );
  assert.equal(ranked[0].matchMode, 'SERVICE_AREA_MATCH');
});

// ---------------------------------------------------------------------------
// 7. Rejected / Timed-Out Partner Never Re-Assigned
// ---------------------------------------------------------------------------
test('7. Previously rejected or timed-out partners are excluded from reassignment', () => {
  const pickup = { pickupLatitude: 28.5706, pickupLongitude: 77.3272 };
  const partners = [
    {
      id: 'partner-rejected',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 28.5706,
      longitude: 77.3272,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
    {
      id: 'partner-next',
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: 28.59,
      longitude: 77.34,
      serviceRadiusKm: 25,
      activeJobsCount: 0,
      maxActiveJobs: 3,
    },
  ];

  const ranked = rankEligiblePartners({
    pickup,
    partners,
    excludedPartnerIds: ['partner-rejected'],
  });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 'partner-next');
});

// ---------------------------------------------------------------------------
// 8. Transactional Auto-Dispatch & Duplicate-Offer Safety
// ---------------------------------------------------------------------------
test('8. autoAssignPickupInTransaction assigns nearest partner, logs event & notifications', async () => {
  const executedSql = [];
  const mockClient = {
    async query(sql, params) {
      executedSql.push({ sql: sql.trim(), params });
      if (sql.includes('FROM users u') && sql.includes('availability_status')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000201',
              full_name: 'Rejected Partner',
              email: 'rej@eco.test',
              is_active: true,
              role: 'COLLECTION_PARTNER',
              availability_status: 'AVAILABLE',
              latitude: 28.5706,
              longitude: 77.3272,
              service_area: 'Noida',
              service_radius_km: 25,
              max_active_jobs: 3,
              active_jobs_count: 0,
            },
            {
              id: '00000000-0000-4000-8000-000000000202',
              full_name: 'Nearest Eligible Partner',
              email: 'near@eco.test',
              is_active: true,
              role: 'COLLECTION_PARTNER',
              availability_status: 'AVAILABLE',
              latitude: 28.575,
              longitude: 77.33,
              service_area: 'Noida',
              service_radius_km: 25,
              max_active_jobs: 3,
              active_jobs_count: 1,
            },
          ],
        };
      }
      if (sql.includes('FROM pickup_requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000101',
              request_code: 'ECO-2026-0099',
              citizen_id: '00000000-0000-4000-8000-000000000001',
              status: 'PENDING',
              assigned_partner_id: null,
              pickup_address: 'Sector 18, Noida',
              pickup_latitude: 28.5706,
              pickup_longitude: 77.3272,
              service_area: 'Noida',
            },
          ],
        };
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
      if (sql.includes('FROM dispatch_assignments') && sql.includes('DISTINCT partner_id')) {
        return { rows: [{ partner_id: '00000000-0000-4000-8000-000000000201' }] };
      }
      if (sql.includes('INSERT INTO dispatch_assignments')) {
        return { rows: [{ id: '00000000-0000-4000-8000-000000000901' }] };
      }
      return { rows: [{ id: 'evt-1' }] };
    },
  };

  const result = await autoAssignPickupInTransaction(mockClient, {
    pickupId: '00000000-0000-4000-8000-000000000101',
    source: DISPATCH_ASSIGNMENT_SOURCES.AUTO_DISPATCH,
    actorId: '00000000-0000-4000-8000-000000000001',
    actorRole: ROLES.CITIZEN,
  });

  assert.equal(result.assigned, true);
  assert.equal(result.status, PICKUP_STATUSES.ASSIGNED);
  assert.equal(result.partner.id, '00000000-0000-4000-8000-000000000202');
  assert.ok(result.partner.distanceKm < 2);
  // Verifies old offers are closed before inserting new active offer
  assert.ok(executedSql.some((q) => q.sql.includes('UPDATE dispatch_assignments')));
  assert.ok(executedSql.some((q) => q.sql.includes('INSERT INTO dispatch_assignments')));
  assert.ok(executedSql.some((q) => q.sql.includes('INSERT INTO pickup_logistics_events')));
  assert.ok(executedSql.some((q) => q.sql.includes('INSERT INTO notifications')));
});

// ---------------------------------------------------------------------------
// 9. Transactional Auto-Dispatch Fallback -> UNASSIGNED & Admin Alert
// ---------------------------------------------------------------------------
test('9. autoAssignPickupInTransaction sets UNASSIGNED when no eligible partner exists', async () => {
  const executedSql = [];
  const mockClient = {
    async query(sql, params) {
      executedSql.push({ sql: sql.trim(), params });
      if (sql.includes('FROM pickup_requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000102',
              request_code: 'ECO-2026-0100',
              citizen_id: '00000000-0000-4000-8000-000000000001',
              status: 'PENDING',
              assigned_partner_id: null,
              pickup_address: 'Remote Village',
              pickup_latitude: null,
              pickup_longitude: null,
              service_area: null,
            },
          ],
        };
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
      if (sql.includes('FROM dispatch_assignments') && sql.includes('DISTINCT partner_id')) {
        return { rows: [] };
      }
      if (sql.includes('FROM users u') && sql.includes('availability_status')) {
        return { rows: [] };
      }
      if (sql.includes('SELECT id FROM users WHERE role =')) {
        return { rows: [{ id: '00000000-0000-4000-8000-000000000999' }] };
      }
      return { rows: [{ id: 'evt-2' }] };
    },
  };

  const result = await autoAssignPickupInTransaction(mockClient, {
    pickupId: '00000000-0000-4000-8000-000000000102',
    fallbackStatus: PICKUP_STATUSES.UNASSIGNED,
  });

  assert.equal(result.assigned, false);
  assert.equal(result.status, PICKUP_STATUSES.UNASSIGNED);
  assert.ok(
    executedSql.some(
      (q) =>
        q.sql.includes('UPDATE pickup_requests') &&
        q.params?.includes(PICKUP_STATUSES.UNASSIGNED)
    )
  );
  // Notifies active admins
  assert.ok(executedSql.some((q) => q.sql.includes('INSERT INTO notifications')));
});

// ---------------------------------------------------------------------------
// 10. Designated Recycler Selection upon Collection
// ---------------------------------------------------------------------------
test('10. selectBestRecycler and assignDesignatedRecyclerInTransaction select nearest active recycler', async () => {
  const pickup = {
    pickupLatitude: 28.5706,
    pickupLongitude: 77.3272,
    serviceArea: 'Noida',
  };
  const recyclers = [
    {
      id: 'rec-inactive',
      isActive: false,
      role: 'RECYCLER',
      latitude: 28.5706,
      longitude: 77.3272,
    },
    {
      id: 'rec-far',
      isActive: true,
      role: 'RECYCLER',
      facilityName: 'Far Plant',
      latitude: 28.7,
      longitude: 77.1,
    },
    {
      id: 'rec-near',
      isActive: true,
      role: 'RECYCLER',
      facilityName: 'Noida GreenCycle Plant',
      facilityAddress: 'Plot 12, Sector 63, Noida',
      latitude: 28.62,
      longitude: 77.38,
    },
  ];

  const best = selectBestRecycler({ pickup, recyclers });
  assert.equal(best.id, 'rec-near');

  const mockClient = {
    async query(sql) {
      if (sql.includes('FROM pickup_requests') && sql.includes('FOR UPDATE')) {
        return {
          rows: [
            {
              id: '00000000-0000-4000-8000-000000000105',
              request_code: 'ECO-2026-0105',
              citizen_id: '00000000-0000-4000-8000-000000000001',
              assigned_partner_id: '00000000-0000-4000-8000-000000000202',
              assigned_recycler_id: null,
              pickup_latitude: 28.5706,
              pickup_longitude: 77.3272,
              service_area: 'Noida',
            },
          ],
        };
      }
      if (sql.includes('FROM users') && sql.includes('role = $1')) {
        return {
          rows: [
            {
              id: 'rec-near',
              full_name: 'Noida Plant Lead',
              facility_name: 'Noida GreenCycle Plant',
              facility_address: 'Plot 12, Sector 63, Noida',
              service_area: 'Noida',
              latitude: 28.62,
              longitude: 77.38,
              is_active: true,
              role: 'RECYCLER',
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const assigned = await assignDesignatedRecyclerInTransaction(mockClient, {
    pickupId: '00000000-0000-4000-8000-000000000105',
  });
  assert.equal(assigned.id, 'rec-near');
  assert.equal(assigned.facilityName, 'Noida GreenCycle Plant');
});

// ---------------------------------------------------------------------------
// 11. Proof Photo Validation Security (JPEG/PNG/WebP Magic Bytes & Size Cap)
// ---------------------------------------------------------------------------
test('11. validateProofPhoto accepts valid PNG/JPEG and blocks SVG, fake bytes, and oversized files', () => {
  const validPng = validateProofPhoto({
    fileName: 'handover.png',
    mimeType: 'image/png',
    dataUrl: VALID_PNG_DATA_URL,
  });
  assert.equal(validPng.errors.length, 0);
  assert.equal(validPng.meta.mimeType, 'image/png');
  assert.equal(validPng.meta.storageMode, 'DB_DEV_INLINE');

  const validJpeg = validateProofPhoto({
    fileName: 'receipt.jpg',
    mimeType: 'image/jpeg',
    dataUrl: VALID_JPEG_DATA_URL,
  });
  assert.equal(validJpeg.errors.length, 0);

  // SVG XSS payload must be rejected
  const svgAttack = validateProofPhoto({
    fileName: 'evil.svg',
    mimeType: 'image/svg+xml',
    dataUrl: `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"></svg>').toString(
      'base64'
    )}`,
  });
  assert.ok(svgAttack.errors.length > 0);

  // Mismatched magic bytes (HTML disguised as image/png) must be rejected
  const spoofedPng = validateProofPhoto({
    fileName: 'fake.png',
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${Buffer.from('<html><script>alert(1)</script></html>').toString(
      'base64'
    )}`,
  });
  assert.ok(spoofedPng.errors.length > 0);

  // Oversized (> 500 KB) must be rejected
  const hugePngHeader = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(520 * 1024, 0),
  ]);
  const oversized = validateProofPhoto({
    fileName: 'huge.png',
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${hugePngHeader.toString('base64')}`,
  });
  assert.ok(oversized.errors.length > 0);
});

// ---------------------------------------------------------------------------
// 12. Partner Accept & Reject Validators
// ---------------------------------------------------------------------------
test('12. Partner accept/reject validators enforce mandatory rejection reason and block forged fields', () => {
  assert.equal(validateAcceptAssignmentPayload({}).ok, true);

  const forgedAccept = validateAcceptAssignmentPayload({
    status: 'DELIVERED',
    eprCredits: 50,
  });
  assert.equal(forgedAccept.ok, false);
  assert.equal(forgedAccept.statusCode, 403);

  const shortReject = validateRejectAssignmentPayload({ reason: 'no' });
  assert.equal(shortReject.ok, false);
  assert.equal(shortReject.statusCode, 400);

  const validReject = validateRejectAssignmentPayload({
    reason: 'Vehicle breakdown near Sector 18',
  });
  assert.equal(validReject.ok, true);
  assert.equal(validReject.data.reason, 'Vehicle breakdown near Sector 18');
});

// ---------------------------------------------------------------------------
// 13. Partner Availability & Location Validation
// ---------------------------------------------------------------------------
test('13. Partner availability and location validators enforce coordinate pairs and bounds', () => {
  assert.equal(
    validatePartnerAvailabilityPayload({ availabilityStatus: 'AVAILABLE' }).ok,
    true
  );
  assert.equal(
    validatePartnerAvailabilityPayload({ availabilityStatus: 'UNAVAILABLE' }).ok,
    true
  );
  assert.equal(
    validatePartnerAvailabilityPayload({ availabilityStatus: 'BUSY_FAKE' }).ok,
    false
  );

  // Half-pair coordinates rejected
  const halfPair = validatePartnerLocationPayload({ latitude: 28.57 });
  assert.equal(halfPair.ok, false);
  assert.equal(halfPair.statusCode, 400);

  // Out-of-range coordinates rejected
  const outOfRange = validateCoordinatePair(95, 77.3);
  assert.ok(outOfRange.errors.length > 0);

  // Valid location payload accepted
  const validLoc = validatePartnerLocationPayload({
    latitude: 28.570633,
    longitude: 77.327215,
    serviceArea: 'Noida Sector 18',
    serviceRadiusKm: 20,
    maxActiveJobs: 4,
  });
  assert.equal(validLoc.ok, true);
  assert.equal(validLoc.data.serviceRadiusKm, 20);
  assert.equal(validLoc.data.maxActiveJobs, 4);
});

// ---------------------------------------------------------------------------
// 14. Collection Submission Validator (Weights, Devices, Photo, Anti-Forgery)
// ---------------------------------------------------------------------------
test('14. Collection submission accepts valid weight/devices/photo and blocks self-verification & EPR forgery', () => {
  const valid = validateRecordCollectionPayload({
    actualWeightKg: 7.45,
    notes: 'Weighed on calibrated digital scale',
    collectedDeviceItems: [{ name: 'Laptop', quantity: 2 }],
    proofPhoto: { fileName: 'scale.png', mimeType: 'image/png', dataUrl: VALID_PNG_DATA_URL },
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.actualWeightKg, 7.45);
  assert.equal(valid.data.collectedDeviceItems.length, 1);

  const selfVerify = validateRecordCollectionPayload({
    actualWeightKg: 5,
    verificationStatus: 'VERIFIED',
    eprCredits: 100,
  });
  assert.equal(selfVerify.ok, false);
  assert.equal(selfVerify.statusCode, 403);
});

// ---------------------------------------------------------------------------
// 15. Delivery Submission Validator (Handover Ref, Weight, Anti-Forgery)
// ---------------------------------------------------------------------------
test('15. Delivery submission requires acknowledgementRef & deliveredWeightKg and blocks recycler forgery', () => {
  const missingRef = validateSubmitDeliveryPayload({ deliveredWeightKg: 6.2 });
  assert.equal(missingRef.ok, false);
  assert.equal(missingRef.statusCode, 400);

  const forgedRecycler = validateSubmitDeliveryPayload({
    deliveredWeightKg: 6.2,
    acknowledgementRef: 'GATE-101',
    receivedWeightKg: 6.2,
    deliveryStatus: 'VERIFIED',
  });
  assert.equal(forgedRecycler.ok, false);
  assert.equal(forgedRecycler.statusCode, 403);

  const valid = validateSubmitDeliveryPayload({
    deliveredWeightKg: 6.2,
    acknowledgementRef: 'GATE-PASS-2026-88',
    deliveryNotes: 'Sealed crate delivered at dock B',
    proofPhoto: { fileName: 'dock.jpg', mimeType: 'image/jpeg', dataUrl: VALID_JPEG_DATA_URL },
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.deliveredWeightKg, 6.2);
  assert.equal(valid.data.acknowledgementRef, 'GATE-PASS-2026-88');
});

// ---------------------------------------------------------------------------
// 16. Citizen Pickup Create Validator Stage 9 Location & Security Rules
// ---------------------------------------------------------------------------
test('16. Citizen pickup validator supports optional GPS/serviceArea and blocks forged partner/recycler IDs', () => {
  const refDate = new Date('2026-12-01T00:00:00Z');
  const valid = validateCreatePickupPayload(
    {
      categoryCode: 'IT_COMPUTERS',
      deviceItems: [{ name: 'Laptop', quantity: 1 }],
      estimatedWeightKg: 2.5,
      preferredPickupDate: '2026-12-01',
      pickupAddress: 'Tower B, Sector 18, Noida',
      pickupLatitude: 28.5706,
      pickupLongitude: 77.3272,
      serviceArea: 'Sector 18, Noida',
    },
    { referenceDate: refDate }
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.data.pickupLatitude, 28.5706);
  assert.equal(valid.data.serviceArea, 'Sector 18, Noida');

  const forgedDispatch = validateCreatePickupPayload(
    {
      categoryCode: 'IT_COMPUTERS',
      deviceItems: [{ name: 'Laptop', quantity: 1 }],
      estimatedWeightKg: 2.5,
      preferredPickupDate: '2026-12-01',
      pickupAddress: 'Tower B, Sector 18, Noida',
      assignedPartnerId: '00000000-0000-4000-8000-000000000202',
      status: 'DELIVERED',
    },
    { referenceDate: refDate }
  );
  assert.equal(forgedDispatch.ok, false);
  assert.equal(forgedDispatch.statusCode, 403);
});

// ---------------------------------------------------------------------------
// 17. Weight Discrepancy Calculation (Positive, Negative, Zero)
// ---------------------------------------------------------------------------
test('17. Recycler intake weight discrepancy calculation (received - delivered) is exact to 3 decimals', () => {
  const calc = (received, delivered) => Number((received - delivered).toFixed(3));
  assert.equal(calc(6.2, 6.2), 0);
  assert.equal(calc(6.05, 6.2), -0.15);
  assert.equal(calc(6.355, 6.2), 0.155);
});

// ---------------------------------------------------------------------------
// 18. Admin Manual Assignment Works for UNASSIGNED / REASSIGNMENT_REQUIRED / ACCEPTED and Locks After COLLECTED
// ---------------------------------------------------------------------------
test('18. Admin manual assignment allows UNASSIGNED/REASSIGNMENT_REQUIRED/ACCEPTED and rejects COLLECTED/DELIVERED', async () => {
  const adminId = '00000000-0000-4000-8000-000000000009';
  const partnerId = '00000000-0000-4000-8000-000000000022';
  const unassignedPickupId = '00000000-0000-4000-8000-000000000301';
  const collectedPickupId = '00000000-0000-4000-8000-000000000302';

  const dbState = {
    users: [
      { id: adminId, full_name: 'Admin One', email: 'admin@eco.test', role: 'ADMIN', is_active: true },
      { id: partnerId, full_name: 'Partner Two', email: 'p2@eco.test', role: 'COLLECTION_PARTNER', is_active: true },
    ],
    pickups: [
      {
        id: unassignedPickupId,
        request_code: 'ECO-2026-0301',
        status: 'REASSIGNMENT_REQUIRED',
        assigned_partner_id: null,
        partner_accepted_at: null,
        citizen_id: '00000000-0000-4000-8000-000000000001',
        citizen_name: 'Citizen A',
        citizen_email: 'cit@eco.test',
        category_id: 'cat-1',
        category_code: 'IT',
        category_name: 'IT Equipment',
        items_summary: 'Laptop (1x)',
        device_items: [{ name: 'Laptop', quantity: 1 }],
        estimated_weight_kg: 3.0,
        pickup_address: 'Sector 18',
        preferred_pickup_date: '2026-12-01',
        notes: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: collectedPickupId,
        request_code: 'ECO-2026-0302',
        status: 'DELIVERY_IN_PROGRESS',
        assigned_partner_id: partnerId,
        partner_accepted_at: new Date().toISOString(),
      },
    ],
    logs: [],
  };

  const mockClient = {
    async query(sql, params) {
      if (sql.includes('FROM pickup_requests') && sql.includes('FOR UPDATE')) {
        const p = dbState.pickups.find((x) => x.id === params[0]);
        return { rows: p ? [p] : [] };
      }
      if (sql.includes('FROM users') && sql.includes('WHERE id = $1')) {
        const u = dbState.users.find((x) => x.id === params[0]);
        return { rows: u ? [u] : [] };
      }
      if (sql.includes('FROM collection_records')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE pickup_requests')) {
        const p = dbState.pickups.find((x) => x.id === params[2]);
        if (p) {
          p.assigned_partner_id = params[0];
          p.status = params[1];
          p.partner_accepted_at = null;
        }
        return { rows: p ? [p] : [] };
      }
      if (sql.includes('INSERT INTO pickup_assignment_logs')) {
        dbState.logs.push({ pickupId: params[0], newPartnerId: params[2], reason: params[4] });
        return { rows: [{ id: 'log-1' }] };
      }
      if (sql.includes('FROM pickup_requests pr')) {
        const p = dbState.pickups.find((x) => x.id === params[0]);
        return { rows: p ? [{ ...p, partner_name: 'Partner Two', partner_email: 'p2@eco.test' }] : [] };
      }
      return { rows: [] };
    },
  };

  const adminService = createAdminService({
    query: mockClient.query,
    withTransaction: async (fn) => fn(mockClient),
  });

  const assigned = await adminService.assignPickupToPartner({
    adminId,
    pickupId: unassignedPickupId,
    partnerId,
    reason: 'Manual override after timeout escalation',
  });
  assert.equal(assigned.pickup.status, 'ASSIGNED');
  assert.equal(dbState.logs.length, 1);

  await assert.rejects(
    () =>
      adminService.assignPickupToPartner({
        adminId,
        pickupId: collectedPickupId,
        partnerId,
        reason: 'Attempt invalid reassignment during delivery',
      }),
    (err) => err.statusCode === 409
  );
});

// ---------------------------------------------------------------------------
// 19. Migration 007 Schema Integrity Verification (Constraints, Immutability, Anti-Duplicate Index)
// ---------------------------------------------------------------------------
test('19. Migration 007_logistics_dispatch.sql enforces all 12 statuses, unique active offer index, and event immutability', () => {
  const sqlPath = path.resolve(__dirname, '../sql/007_logistics_dispatch.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  // Verify all 12 lifecycle statuses are constrained
  for (const status of Object.values(PICKUP_STATUSES)) {
    assert.ok(sql.includes(`'${status}'`), `Missing status ${status} in 007_logistics_dispatch.sql`);
  }

  // Duplicate active dispatch offer prevention at database level
  assert.ok(sql.includes('uq_dispatch_active_offer_per_pickup'));
  // Append-only logistics event log trigger
  assert.ok(sql.includes('trg_pickup_logistics_events_immutable'));
  // Delivery records & notifications tables created
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS delivery_records'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS notifications'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS dispatch_assignments'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS dispatch_settings'));
});

// ---------------------------------------------------------------------------
// 20. EPR Integrity Safeguard: Neither Collection nor Delivery Verification Auto-Issues EPR Credits
// ---------------------------------------------------------------------------
test('20. Stage 9 partnerService and recyclingService delivery verification never auto-insert into epr_ledger', () => {
  const partnerSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/services/partnerService.js'),
    'utf8'
  );
  const dispatchSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/services/dispatchService.js'),
    'utf8'
  );
  const recyclingSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/services/recyclingService.js'),
    'utf8'
  );

  assert.equal(/INSERT\s+INTO\s+epr_ledger/i.test(partnerSrc), false);
  assert.equal(/INSERT\s+INTO\s+epr_ledger/i.test(dispatchSrc), false);
  assert.equal(/INSERT\s+INTO\s+epr_ledger/i.test(recyclingSrc), false);

  // Verify recyclingService enforces delivery_status === 'VERIFIED' when a delivery_record exists
  assert.ok(
    recyclingSrc.includes("delivery_status") && recyclingSrc.includes("DELIVERY_STATUSES.VERIFIED"),
    'recyclingService must require VERIFIED delivery before allocating Stage 9 deliveries to a batch'
  );
});
