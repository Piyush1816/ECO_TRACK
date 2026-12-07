import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROLES, PICKUP_STATUSES } from '../src/utils/constants.js';
import { AGENT_IDS } from '../src/ai/agentRegistry.js';
import { createGeminiClient } from '../src/ai/geminiClient.js';
import { createAiLogger } from '../src/ai/aiLogger.js';
import { createAiOrchestrator } from '../src/ai/orchestrator.js';
import { createPickupContextProvider } from '../src/ai/context/pickupContextProvider.js';
import { createDispatchContextProvider } from '../src/ai/context/dispatchContextProvider.js';
import {
  parseLegacyItemsSummary,
  normalizeMissingOrUnknownFields,
  evaluatePickupValidationDeterministically,
  createValidationAgent,
} from '../src/ai/agents/validationAgent.js';
import {
  evaluateDispatchDeterministically,
  createDispatchAgent,
} from '../src/ai/agents/dispatchAgent.js';
import { formatAdminPickup } from '../src/services/adminServiceCore.js';
import { validateCreatePickupPayload } from '../src/utils/pickupValidators.js';
import { validatePartnerLocationPayload } from '../src/utils/partnerValidators.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

const USERS = {
  CITIZEN_A: {
    id: '11111111-1111-4111-8111-111111111111',
    role: ROLES.CITIZEN,
    fullName: 'Asha Citizen',
  },
  CITIZEN_B: {
    id: '99999999-9999-4999-8999-999999999999',
    role: ROLES.CITIZEN,
    fullName: 'Rohan Citizen',
  },
  PARTNER: {
    id: '22222222-2222-4222-8222-222222222222',
    role: ROLES.COLLECTION_PARTNER,
    fullName: 'Vikram Partner',
  },
  RECYCLER: {
    id: '33333333-3333-4333-8333-333333333333',
    role: ROLES.RECYCLER,
    fullName: 'Pritam Recycler',
  },
  ADMIN: {
    id: '44444444-4444-4444-8444-444444444444',
    role: ROLES.ADMIN,
    fullName: 'EcoTrack Admin',
  },
};

function createMockGeminiClient(customAnswer = null) {
  return createGeminiClient({
    getApiKey: () => 'mock-valid-phase2-gemini-key-123456',
    getModel: () => 'gemini-3.1-flash-lite',
    sdkFactory: (_apiKey) => ({
      models: {
        generateContent: async ({ contents }) => ({
          text: JSON.stringify({
            answer:
              customAnswer ||
              `Phase 2 advisory analysis completed for request context (${String(contents).slice(0, 60)}).`,
            keyPoints: [
              'Evaluated deterministic backend metrics',
              'Strictly advisory — no database records mutated',
            ],
            suggestedFollowUps: [
              'What corrections are recommended?',
              'Which collection partners are eligible?',
            ],
            disclaimer:
              'Advisory AI response. All operational changes must be performed through authenticated EcoTrack workflows.',
          }),
        }),
      },
    }),
  });
}

// ============================================================================
// 1. Validation Agent Tests
// ============================================================================
test('1. Validation Agent: valid multi-device pickup request passes with VALID status and high score', async () => {
  const report = evaluatePickupValidationDeterministically({
    mode: 'EXISTING_PICKUP',
    targetPickup: {
      id: 'pickup-001',
      requestCode: 'PR-2026-0001',
      citizenId: USERS.CITIZEN_A.id,
      citizenName: USERS.CITIZEN_A.fullName,
      citizenEmail: 'asha@example.com',
      citizenPhone: '+91-9876543210',
      categoryId: 'cat-it',
      categoryName: 'IT & Telecom Equipment',
      itemsSummary: 'Laptop — 2x, Adapter — 1x, Monitor — 1x',
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Adapter', quantity: 1 },
        { name: 'Monitor', quantity: 1 },
      ],
      estimatedWeightKg: 6.5,
      pickupAddress: '42 Green Tech Park, Outer Ring Road, Bengaluru 560103',
      pickupLatitude: 12.9352,
      pickupLongitude: 77.6245,
      preferredDate: '2026-12-05',
      status: PICKUP_STATUSES.ASSIGNED,
    },
    siblingPickups: [],
  });

  assert.equal(report.validationStatus, 'VALID');
  assert.ok(report.validationScore >= 85);
  assert.equal(report.errors.length, 0);
  assert.equal(report.evaluatedPickup.totalUnits, 4);
  assert.match(report.scoreDisclaimer, /not.*legally binding/i);
});

test('2. Validation Agent: legacy items_summary pickup request is parsed and validated with backward compatibility', async () => {
  const parsedDevices = parseLegacyItemsSummary('Tablet — 1x, Old Router 2x, Keyboard');
  assert.equal(parsedDevices.length, 3);
  assert.equal(parsedDevices[0].name, 'Tablet');
  assert.equal(parsedDevices[0].quantity, 1);
  assert.equal(parsedDevices[1].name, 'Old Router');
  assert.equal(parsedDevices[1].quantity, 2);
  assert.equal(parsedDevices[2].name, 'Keyboard');
  assert.equal(parsedDevices[2].quantity, 1);

  const report = evaluatePickupValidationDeterministically({
    mode: 'EXISTING_PICKUP',
    targetPickup: {
      id: 'pickup-legacy-002',
      requestCode: 'PR-2026-0002',
      citizenId: USERS.CITIZEN_A.id,
      citizenName: USERS.CITIZEN_A.fullName,
      citizenEmail: 'asha@example.com',
      citizenPhone: null, // Missing phone -> UNKNOWN
      categoryId: 'cat-it',
      categoryName: 'Consumer Electronics',
      itemsSummary: 'Tablet — 1x, Old Router 2x',
      deviceItems: [], // Legacy record with empty device_items JSONB
      estimatedWeightKg: 1.8,
      pickupAddress: '18 Residency Road, Central District, Bengaluru',
      pickupLatitude: 12.9716,
      pickupLongitude: 77.5946,
      preferredDate: '2026-12-06',
      status: PICKUP_STATUSES.REQUESTED,
    },
    siblingPickups: [],
  });

  assert.equal(report.evaluatedPickup.isLegacyItemsSummaryOnly, true);
  assert.equal(report.evaluatedPickup.totalUnits, 3);
  assert.ok(
    report.missingOrUnknownFields.some((f) => /UNKNOWN/i.test(String(f)))
  );
});

test('3. Validation Agent: missing device details, invalid device quantity, and missing pickup address produce INVALID status and actionable corrections', async () => {
  const report = evaluatePickupValidationDeterministically({
    mode: 'PRE_SUBMISSION_DRAFT',
    targetPickup: {
      id: null,
      requestCode: 'DRAFT-FORM',
      citizenId: USERS.CITIZEN_A.id,
      categoryName: 'Consumer Electronics',
      itemsSummary: '',
      deviceItems: [{ name: '', quantity: 0 }],
      estimatedWeightKg: -2,
      pickupAddress: 'Short',
      pickupLatitude: null,
      pickupLongitude: null,
      preferredDate: null,
      status: 'DRAFT',
    },
    siblingPickups: [],
  });

  assert.equal(report.validationStatus, 'INVALID');
  assert.ok(report.errors.length >= 3);
  assert.ok(report.recommendedCorrections.length >= 2);
});

test('4. Validation Agent: detects duplicate active pickup requests and unusual device quantities without accusing user of fraud', async () => {
  const report = evaluatePickupValidationDeterministically({
    mode: 'EXISTING_PICKUP',
    targetPickup: {
      id: 'pickup-dup-1',
      requestCode: 'PR-2026-0010',
      citizenId: USERS.CITIZEN_A.id,
      citizenName: USERS.CITIZEN_A.fullName,
      citizenEmail: 'asha@example.com',
      citizenPhone: '+91-9876543210',
      categoryId: 'cat-it',
      categoryName: 'IT Equipment',
      itemsSummary: 'Laptop — 35x',
      deviceItems: [{ name: 'Laptop', quantity: 35 }],
      estimatedWeightKg: 0.1, // Implausibly low for 35 laptops
      pickupAddress: '42 Green Tech Park, Outer Ring Road, Bengaluru',
      pickupLatitude: 12.9352,
      pickupLongitude: 77.6245,
      preferredDate: '2026-12-10',
      status: PICKUP_STATUSES.ASSIGNED,
    },
    siblingPickups: [
      {
        id: 'pickup-dup-0',
        requestCode: 'PR-2026-0009',
        citizenId: USERS.CITIZEN_A.id,
        categoryId: 'cat-it',
        itemsSummary: 'Laptop — 35x',
        deviceItems: [{ name: 'Laptop', quantity: 35 }],
        pickupAddress: '42 Green Tech Park, Outer Ring Road, Bengaluru',
        status: PICKUP_STATUSES.ACCEPTED,
      },
    ],
  });

  assert.equal(report.validationStatus, 'NEEDS_ATTENTION');
  assert.ok(
    report.warnings.some((w) => /Potential duplicate pickup request detected/i.test(w))
  );
  assert.ok(
    report.warnings.some((w) => /Unusually high single-device quantity/i.test(w))
  );
  assert.ok(
    report.warnings.some((w) => /Inconsistent weight-to-quantity ratio/i.test(w))
  );
  // Ensure advisory language never accuses citizen of fraud
  assert.doesNotMatch(JSON.stringify(report), /\bfraud\b/i);
});

test('5. Validation Agent: citizen cannot validate another citizen\'s pickup request (403 AI_OWNERSHIP_FORBIDDEN)', async () => {
  const provider = createPickupContextProvider({
    isDatabaseConfigured: () => true,
    query: async (sql) => {
      if (sql.includes('WHERE UPPER(pr.request_code) = $1')) {
        return {
          rows: [
            {
              id: 'pickup-citizen-b',
              request_code: 'PR-2026-0099',
              citizen_id: USERS.CITIZEN_B.id,
              citizen_name: USERS.CITIZEN_B.fullName,
              citizen_email: 'rohan@example.com',
              category_id: 'cat-1',
              category_name: 'Large Appliances',
              items_summary: 'Refrigerator — 1x',
              device_items: [{ name: 'Refrigerator', quantity: 1 }],
              estimated_weight_kg: 45,
              pickup_address: '99 MG Road, Bengaluru',
              status: PICKUP_STATUSES.ASSIGNED,
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  await assert.rejects(
    () =>
      provider.getPickupValidationContext({
        user: USERS.CITIZEN_A,
        requestCode: 'PR-2026-0099',
        prompt: 'Validate pickup request PR-2026-0099',
      }),
    (err) => err.statusCode === 403 && err.code === 'AI_OWNERSHIP_FORBIDDEN'
  );
});

// ============================================================================
// 2. Intelligent Dispatch Agent Tests
// ============================================================================
const MOCK_DISPATCH_SETTINGS = {
  maxActiveJobsPerPartner: 5,
  defaultServiceRadiusKm: 15,
  acceptanceTimeoutMinutes: 15,
};

const MOCK_TARGET_PICKUP = {
  id: 'pickup-dispatch-1',
  requestCode: 'PR-2026-0100',
  citizenId: USERS.CITIZEN_A.id,
  citizenName: USERS.CITIZEN_A.fullName,
  categoryName: 'IT Equipment',
  itemsSummary: 'Laptop — 2x, Monitor — 1x',
  deviceItems: [
    { name: 'Laptop', quantity: 2 },
    { name: 'Monitor', quantity: 1 },
  ],
  estimatedWeightKg: 5.2,
  pickupAddress: 'Koramangala 4th Block, Bengaluru',
  pickupLatitude: 12.9352,
  pickupLongitude: 77.6245,
  serviceArea: 'Bengaluru South',
  status: PICKUP_STATUSES.UNASSIGNED,
  existingAssignedPartnerId: null,
  existingAssignedPartnerName: null,
};

test('6. Dispatch Agent: recommends eligible available partner within service radius and ranks lower-workload partner higher when distance is comparable', async () => {
  const partners = [
    {
      partnerId: 'partner-near-low-load',
      partnerName: 'Aarav Logistics (Near & Low Load)',
      availabilityStatus: 'AVAILABLE',
      isActive: true,
      serviceArea: 'Bengaluru South',
      serviceRadiusKm: 15,
      latitude: 12.938,
      longitude: 77.628,
      activeJobsCount: 1,
    },
    {
      partnerId: 'partner-farther-higher-load',
      partnerName: 'Kiran Express (Farther & Higher Load)',
      availabilityStatus: 'AVAILABLE',
      isActive: true,
      serviceArea: 'Bengaluru South',
      serviceRadiusKm: 15,
      latitude: 12.9716,
      longitude: 77.5946,
      activeJobsCount: 3,
    },
  ];

  const recommendation = evaluateDispatchDeterministically({
    dispatchSettings: MOCK_DISPATCH_SETTINGS,
    targetPickup: MOCK_TARGET_PICKUP,
    partners,
    excludedPartnerIds: [],
  });

  assert.equal(
    recommendation.advisoryBanner,
    'AI Recommendation — Not an Actual Assignment'
  );
  assert.equal(recommendation.eligibilityResult, 'ELIGIBLE_PARTNER_FOUND');
  assert.equal(recommendation.recommendedPartnerId, 'partner-near-low-load');
  assert.equal(
    recommendation.recommendedPartnerName,
    'Aarav Logistics (Near & Low Load)'
  );
  assert.ok(recommendation.estimatedDistanceKm < 2);
  assert.equal(recommendation.currentActiveWorkload, 1);
  assert.equal(recommendation.maximumJobCapacity, 5);
  assert.equal(recommendation.alternativeEligiblePartners.length, 1);
  assert.equal(
    recommendation.alternativeEligiblePartners[0].partnerId,
    'partner-farther-higher-load'
  );
});

test('7. Dispatch Agent: excludes partners that are OFFLINE/BUSY, outside service radius, or at max active jobs with clear reasons', async () => {
  const partners = [
    {
      partnerId: 'partner-offline',
      partnerName: 'Offline Partner',
      availabilityStatus: 'OFFLINE',
      isActive: true,
      serviceArea: 'Bengaluru South',
      serviceRadiusKm: 15,
      latitude: 12.9355,
      longitude: 77.625,
      activeJobsCount: 0,
    },
    {
      partnerId: 'partner-over-cap',
      partnerName: 'Max Capacity Partner',
      availabilityStatus: 'AVAILABLE',
      isActive: true,
      serviceArea: 'Bengaluru South',
      serviceRadiusKm: 15,
      latitude: 12.936,
      longitude: 77.626,
      activeJobsCount: 5, // Equal to maxActiveJobsPerPartner (5)
    },
    {
      partnerId: 'partner-out-of-radius',
      partnerName: 'Out of Radius Partner',
      availabilityStatus: 'AVAILABLE',
      isActive: true,
      serviceArea: 'Mysuru',
      serviceRadiusKm: 10,
      latitude: 12.2958, // ~125 km away
      longitude: 76.6394,
      activeJobsCount: 0,
    },
  ];

  const recommendation = evaluateDispatchDeterministically({
    dispatchSettings: MOCK_DISPATCH_SETTINGS,
    targetPickup: MOCK_TARGET_PICKUP,
    partners,
    excludedPartnerIds: [],
  });

  assert.equal(recommendation.eligibilityResult, 'NO_ELIGIBLE_PARTNER');
  assert.equal(recommendation.recommendedPartnerId, null);
  assert.equal(recommendation.ineligiblePartners.length, 3);

  const offlineReason = recommendation.ineligiblePartners.find(
    (p) => p.partnerId === 'partner-offline'
  );
  assert.ok(offlineReason.reasons.some((r) => /OFFLINE/i.test(r)));

  const capReason = recommendation.ineligiblePartners.find(
    (p) => p.partnerId === 'partner-over-cap'
  );
  assert.ok(
    capReason.reasons.some((r) => /maximum active job capacity \(5\/5/i.test(r))
  );

  const radiusReason = recommendation.ineligiblePartners.find(
    (p) => p.partnerId === 'partner-out-of-radius'
  );
  assert.ok(
    radiusReason.reasons.some((r) => /exceeds partner service radius/i.test(r))
  );
});

test('8. Dispatch Agent: non-Admin users cannot invoke multi-partner dispatch recommendation endpoint (403 AI_ROLE_FORBIDDEN)', async () => {
  const orchestrator = createAiOrchestrator({
    geminiClient: createMockGeminiClient(),
    logger: createAiLogger({ isDatabaseConfigured: () => false }),
  });

  for (const nonAdminUser of [USERS.CITIZEN_A, USERS.PARTNER, USERS.RECYCLER]) {
    await assert.rejects(
      () =>
        orchestrator.recommendDispatch({
          user: nonAdminUser,
          requestCode: 'PR-2026-0100',
        }),
      (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
    );
  }
});

// ============================================================================
// 3. Orchestrator Routing & Database-Offline Fallback Tests
// ============================================================================
test('9. Orchestrator routes validation questions to Validation Agent, dispatch questions to Dispatch Agent, and planned agents to planned notices', async () => {
  const mockPickupProvider = createPickupContextProvider({
    isDatabaseConfigured: () => true,
    query: async (sql) => {
      if (sql.includes('AND pr.id <> $2')) {
        return { rows: [] };
      }
      return {
        rows: [
          {
            id: 'pickup-001',
            request_code: 'PR-2026-0001',
            citizen_id: USERS.CITIZEN_A.id,
            citizen_name: USERS.CITIZEN_A.fullName,
            citizen_email: 'asha@example.com',
            citizen_is_active: true,
            category_id: 'cat-it',
            category_code: 'IT',
            category_name: 'IT Equipment',
            items_summary: 'Laptop — 2x, Adapter — 1x',
            device_items: [
              { name: 'Laptop', quantity: 2 },
              { name: 'Adapter', quantity: 1 },
            ],
            estimated_weight_kg: 3.5,
            pickup_address: '42 Green Tech Park, Outer Ring Road, Bengaluru',
            pickup_latitude: 12.9352,
            pickup_longitude: 77.6245,
            service_area: 'Bengaluru South',
            preferred_pickup_date: '2026-12-05',
            status: PICKUP_STATUSES.ASSIGNED,
          },
        ],
      };
    },
  });

  const mockDispatchProvider = createDispatchContextProvider({
    isDatabaseConfigured: () => true,
    query: async (sql) => {
      if (sql.includes('FROM dispatch_settings')) {
        return {
          rows: [
            {
              max_active_jobs_per_partner: 5,
              default_service_radius_km: 15,
              acceptance_timeout_minutes: 15,
            },
          ],
        };
      }
      if (sql.includes('WHERE u.role = $2')) {
        return {
          rows: [
            {
              id: 'partner-001',
              full_name: 'Vikram Partner',
              role: 'COLLECTION_PARTNER',
              is_active: true,
              availability_status: 'AVAILABLE',
              service_area: 'Bengaluru',
              service_radius_km: 15,
              max_active_jobs: 5,
              latitude: 12.938,
              longitude: 77.628,
              active_jobs_count: 1,
            },
          ],
        };
      }
      if (sql.includes('FROM pickup_requests pr')) {
        return {
          rows: [
            {
              id: 'pickup-001',
              request_code: 'PR-2026-0001',
              citizen_id: USERS.CITIZEN_A.id,
              category_id: 'cat-it',
              category_code: 'IT',
              category_name: 'IT Equipment',
              items_summary: 'Laptop — 2x',
              estimated_weight_kg: 3.5,
              pickup_address: '42 Green Tech Park, Bengaluru',
              pickup_latitude: 12.9352,
              pickup_longitude: 77.6245,
              service_area: 'Bengaluru',
              preferred_pickup_date: '2026-12-05',
              status: PICKUP_STATUSES.UNASSIGNED,
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  const orchestrator = createAiOrchestrator({
    geminiClient: createMockGeminiClient(),
    logger: createAiLogger({ isDatabaseConfigured: () => false }),
    pickupContextProvider: mockPickupProvider,
    dispatchContextProvider: mockDispatchProvider,
  });

  // 9a. Auto-route validation prompt to Validation Agent
  const valRes = await orchestrator.ask({
    user: USERS.CITIZEN_A,
    prompt: 'Validate my latest pickup request',
  });
  assert.equal(valRes.routing.executingAgent.id, AGENT_IDS.VALIDATION_AGENT);
  assert.equal(valRes.routing.executingAgent.operationalStatus, 'OPERATIONAL');
  assert.ok(valRes.validationReport);
  assert.equal(valRes.validationReport.validationStatus, 'VALID');

  // 9b. Auto-route dispatch prompt from ADMIN to Dispatch Agent
  const dispRes = await orchestrator.ask({
    user: USERS.ADMIN,
    prompt: 'Which collection partner is best for pickup request PR-2026-0001?',
  });
  assert.equal(dispRes.routing.executingAgent.id, AGENT_IDS.DISPATCH_AGENT);
  assert.equal(dispRes.routing.executingAgent.operationalStatus, 'OPERATIONAL');
  assert.ok(dispRes.dispatchRecommendation);
  assert.equal(
    dispRes.dispatchRecommendation.recommendedPartnerName,
    'Vikram Partner'
  );

  // 9c. Phase 4 Recycling Agent now executes as an OPERATIONAL specialized agent
  const recyclingRes = await orchestrator.ask({
    user: USERS.RECYCLER,
    prompt: 'Analyze batch yield ratio with the Recycling Agent',
    requestedAgentId: AGENT_IDS.RECYCLING_AGENT,
  });
  assert.equal(recyclingRes.routing.mode, 'DIRECT_OPERATIONAL');
  assert.equal(
    recyclingRes.routing.executingAgent.id,
    AGENT_IDS.RECYCLING_AGENT
  );
  assert.equal(
    recyclingRes.routing.executingAgent.operationalStatus,
    'OPERATIONAL'
  );
  assert.ok(recyclingRes.recyclingReport);
});

test('10. Both Validation Agent and Dispatch Agent continue working gracefully if PostgreSQL becomes temporarily unavailable', async () => {
  const offlinePickupProvider = createPickupContextProvider({
    isDatabaseConfigured: () => true,
    query: async () => {
      throw new Error('Neon connection quota temporarily exceeded');
    },
  });

  const offlineDispatchProvider = createDispatchContextProvider({
    isDatabaseConfigured: () => true,
    query: async () => {
      throw new Error('Neon connection quota temporarily exceeded');
    },
  });

  const validationAgent = createValidationAgent({
    geminiClient: createMockGeminiClient(),
    pickupContextProvider: offlinePickupProvider,
  });

  const valResult = await validationAgent.execute({
    user: USERS.CITIZEN_A,
    prompt: 'Validate device list: Laptop 2x, Adapter 1x',
  });
  assert.equal(valResult.contextMetadata.databaseAvailable, false);
  assert.ok(valResult.validationReport);
  assert.ok(
    ['VALID', 'NEEDS_ATTENTION'].includes(
      valResult.validationReport.validationStatus
    )
  );

  const dispatchAgent = createDispatchAgent({
    geminiClient: createMockGeminiClient(),
    dispatchContextProvider: offlineDispatchProvider,
  });

  const dispResult = await dispatchAgent.execute({
    user: USERS.ADMIN,
    prompt: 'Which collection partner is best for pickup request PR-2026-0001?',
  });
  assert.equal(dispResult.contextMetadata.databaseAvailable, false);
  assert.ok(dispResult.dispatchRecommendation);
  assert.equal(
    dispResult.dispatchRecommendation.advisoryBanner,
    'AI Recommendation — Not an Actual Assignment'
  );
});

test('11. Phase 2 AI files never execute INSERT/UPDATE/DELETE against EcoTrack business tables', async () => {
  const phase2Files = [
    'src/ai/context/pickupContextProvider.js',
    'src/ai/context/dispatchContextProvider.js',
    'src/ai/agents/validationAgent.js',
    'src/ai/agents/dispatchAgent.js',
  ];

  for (const relPath of phase2Files) {
    const content = await fs.readFile(path.join(BACKEND_ROOT, relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /\b(?:UPDATE|DELETE\s+FROM|INSERT\s+INTO)\s+(?:users|role_audit_logs|pickup_requests|dispatch_assignments|collection_records|delivery_records|recycling_batches|recycling_batch_items|recycling_batch_recovery_authorizations|epr_ledger)\b/i,
      `Phase 2 AI module ${relPath} must never mutate EcoTrack business or ledger tables`
    );
  }
});

test('12. normalizeMissingOrUnknownFields filters null, undefined, empty strings, and malformed undefined tokens while normalizing string and object entries', () => {
  const normalized = normalizeMissingOrUnknownFields([
    null,
    undefined,
    '',
    '   ',
    'undefined',
    'null',
    '[object Object]',
    'undefined: undefined',
    'null: null',
    { field: undefined, value: undefined },
    { field: 'pickupCoordinates', value: 'UNKNOWN' },
    'preferredPickupDate: UNKNOWN',
    'preferredPickupDate: UNKNOWN', // duplicate should be deduplicated
  ]);

  assert.deepEqual(normalized, [
    'pickupCoordinates: UNKNOWN',
    'preferredPickupDate: UNKNOWN',
  ]);
  for (const item of normalized) {
    assert.doesNotMatch(item, /\bundefined\b/i);
    assert.doesNotMatch(item, /\[object Object\]/i);
  }
});

test('13. Pre-submission draft validation with structured deviceItems, address, preferredPickupDate, weight, and GPS coordinates returns zero missingOrUnknownFields', async () => {
  const provider = createPickupContextProvider({
    isDatabaseConfigured: () => false,
  });

  const ctx = await provider.getPickupValidationContext({
    user: USERS.CITIZEN_A,
    draftPickup: {
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Adapter', quantity: 1 },
        { name: 'Monitor', quantity: 1 },
      ],
      pickupAddress: '42 Green Tech Park, Outer Ring Road, Bengaluru 560103',
      preferredPickupDate: '2026-12-10',
      estimatedWeightKg: 4.5,
      categoryName: 'IT & Telecom Equipment',
      serviceArea: 'Bengaluru South',
      pickupLatitude: 12.9352,
      pickupLongitude: 77.6245,
    },
  });

  const report = evaluatePickupValidationDeterministically({
    targetPickup: ctx.targetPickup,
    recentCitizenPickups: ctx.recentCitizenPickups,
  });

  assert.equal(report.validationStatus, 'VALID');
  assert.equal(report.validationScore, 100);
  assert.equal(report.errors.length, 0);
  assert.equal(report.warnings.length, 0);
  assert.deepEqual(report.missingOrUnknownFields, []);
  assert.equal(report.evaluatedPickup.totalUnits, 4);
  assert.equal(
    report.evaluatedPickup.itemsSummary,
    'Laptop (2x), Adapter (1x), Monitor (1x)'
  );
});

test('14. Omitting GPS coordinates when serviceArea is provided uses service-area fallback warning and never marks the request INVALID', () => {
  const report = evaluatePickupValidationDeterministically({
    targetPickup: {
      requestCode: 'DRAFT-SERVICE-AREA-FALLBACK',
      citizenName: USERS.CITIZEN_A.fullName,
      citizenEmailPresent: true,
      categoryName: 'Consumer Electronics',
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Adapter', quantity: 1 },
      ],
      itemsSummary: 'Laptop (2x), Adapter (1x)',
      pickupAddress: '42 Green Tech Park, Outer Ring Road, Bengaluru 560103',
      preferredPickupDate: '2026-12-12',
      estimatedWeightKg: 3.8,
      serviceArea: 'Bengaluru South',
      pickupLatitude: null,
      pickupLongitude: null,
    },
    recentCitizenPickups: [],
  });

  assert.notEqual(report.validationStatus, 'INVALID');
  assert.equal(report.validationStatus, 'NEEDS_ATTENTION');
  assert.equal(report.errors.length, 0);
  assert.ok(
    report.warnings.some((w) => /service-area fallback/i.test(w))
  );
  assert.ok(
    report.missingOrUnknownFields.every((f) => !/\bundefined\b/i.test(f))
  );
});

test('15. End-to-End Dispatch Data Consistency: LPU serviceArea without GPS coordinates is preserved across Citizen validation, Partner configuration, Admin pickup formatter, and Dispatch Agent service-area fallback recommendation', async () => {
  // 1. Validate Collection Partner profile configuration with serviceArea = 'LPU' and cleared GPS coordinates (null)
  const partnerConfigCheck = validatePartnerLocationPayload({
    serviceArea: 'LPU',
    serviceRadiusKm: 25,
    maxActiveJobs: 3,
    latitude: null,
    longitude: null,
  });
  assert.equal(partnerConfigCheck.error, undefined);
  assert.equal(partnerConfigCheck.data.serviceArea, 'LPU');
  assert.equal(partnerConfigCheck.data.latitude, null);
  assert.equal(partnerConfigCheck.data.longitude, null);

  // 2. Validate Citizen pickup payload with pickupAddress = 'Bh1, Lovely Professional University', serviceArea = 'LPU', preferredPickupDate = '2026-12-02', no GPS
  const citizenPickupCheck = validateCreatePickupPayload(
    {
      categoryId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Adapter', quantity: 1 },
      ],
      estimatedWeightKg: 3.5,
      pickupAddress: 'Bh1, Lovely Professional University',
      preferredPickupDate: '2026-12-02',
      serviceArea: 'LPU',
    },
    { referenceDate: new Date('2026-12-01T00:00:00Z') }
  );
  assert.equal(citizenPickupCheck.error, undefined);
  assert.equal(citizenPickupCheck.data.serviceArea, 'LPU');
  assert.equal(citizenPickupCheck.data.pickupLatitude, null);
  assert.equal(citizenPickupCheck.data.pickupLongitude, null);

  // 3. Verify Admin Pickup formatter (formatAdminPickup used by listAdminPickups) preserves serviceArea and GPS fields
  const simulatedDbRow = {
    id: 'pppppppp-pppp-4ppp-8ppp-pppppppppppp',
    request_code: 'REQ-2026-0099',
    status: PICKUP_STATUSES.ASSIGNED,
    items_summary: 'Laptop (2x), Adapter (1x)',
    device_items: [
      { name: 'Laptop', quantity: 2 },
      { name: 'Adapter', quantity: 1 },
    ],
    estimated_weight_kg: '3.50',
    pickup_address: 'Bh1, Lovely Professional University',
    pickup_latitude: null,
    pickup_longitude: null,
    service_area: 'LPU',
    assignment_distance_km: null,
    preferred_pickup_date: '2026-12-02',
    partner_accepted_at: null,
    notes: null,
    category_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    category_code: 'IT_TELECOM',
    category_name: 'IT & Telecom Equipment',
    citizen_id: USERS.CITIZEN_A.id,
    citizen_name: USERS.CITIZEN_A.fullName,
    citizen_email: 'asha@ecotrack.local',
    citizen_phone: '9876543210',
    assigned_partner_id: USERS.PARTNER.id,
    assigned_partner_name: USERS.PARTNER.fullName,
    assigned_partner_email: 'vikram@ecotrack.local',
    collection_record_id: null,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
  };

  const adminFormatted = formatAdminPickup(simulatedDbRow);
  assert.equal(adminFormatted.serviceArea, 'LPU');
  assert.equal(adminFormatted.pickupLatitude, null);
  assert.equal(adminFormatted.pickupLongitude, null);
  assert.equal(adminFormatted.preferredPickupDate, '2026-12-02');
  assert.equal(adminFormatted.pickupAddress, 'Bh1, Lovely Professional University');

  // 4. Verify DispatchContextProvider + DispatchAgent reads serviceArea='LPU', preferredPickupDate='2026-12-02' and recommends the LPU partner via SERVICE_AREA_MATCH
  const mockDispatchProvider = createDispatchContextProvider({
    isDatabaseConfigured: () => true,
    query: async (sql) => {
      if (sql.includes('FROM users u')) {
        return {
          rows: [
            {
              id: USERS.PARTNER.id,
              full_name: 'Vikram LPU Partner',
              role: ROLES.COLLECTION_PARTNER,
              is_active: true,
              availability_status: 'AVAILABLE',
              latitude: null,
              longitude: null,
              service_area: 'LPU',
              service_radius_km: '25',
              max_active_jobs: 3,
              active_jobs_count: 0,
            },
            {
              id: '55555555-5555-4555-8555-555555555555',
              full_name: 'Noida Partner',
              role: ROLES.COLLECTION_PARTNER,
              is_active: true,
              availability_status: 'AVAILABLE',
              latitude: null,
              longitude: null,
              service_area: 'Sector 18 Noida',
              service_radius_km: '25',
              max_active_jobs: 3,
              active_jobs_count: 0,
            },
          ],
        };
      }
      if (sql.includes('FROM pickup_requests pr')) {
        return {
          rows: [simulatedDbRow],
        };
      }
      return { rows: [] };
    },
  });

  const dispatchAgent = createDispatchAgent({
    geminiClient: createMockGeminiClient(),
    dispatchContextProvider: mockDispatchProvider,
  });

  const result = await dispatchAgent.execute({
    user: USERS.ADMIN,
    requestCode: 'REQ-2026-0099',
    requireAdminForFleet: true,
    prompt: 'Analyze dispatch eligibility for REQ-2026-0099',
  });

  const rec = result.dispatchRecommendation;
  assert.ok(rec);
  assert.equal(rec.advisoryOnly, true);
  assert.equal(rec.mutationPerformed, false);
  assert.equal(rec.advisoryBanner, 'AI Recommendation — Not an Actual Assignment');
  assert.equal(rec.targetPickup.requestCode, 'REQ-2026-0099');
  assert.equal(rec.targetPickup.serviceArea, 'LPU');
  assert.equal(rec.targetPickup.preferredPickupDate, '2026-12-02');
  assert.equal(rec.targetPickup.pickupAddress, 'Bh1, Lovely Professional University');
  assert.equal(rec.targetPickup.pickupLatitude, null);
  assert.equal(rec.targetPickup.pickupLongitude, null);
  assert.equal(rec.eligibilityResult, 'ELIGIBLE_PARTNER_FOUND');
  assert.equal(rec.recommendedPartnerId, USERS.PARTNER.id);
  assert.equal(rec.recommendedPartnerName, 'Vikram LPU Partner');
  assert.equal(rec.recommendedPartner.matchMode, 'SERVICE_AREA_MATCH');
  assert.equal(rec.ineligiblePartners.length, 1);
  assert.equal(rec.ineligiblePartners[0].partnerName, 'Noida Partner');
});


