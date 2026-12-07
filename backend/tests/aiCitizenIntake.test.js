import test from 'node:test';
import assert from 'node:assert/strict';

import { ROLES, PICKUP_STATUSES } from '../src/utils/constants.js';
import { createGeminiClient } from '../src/ai/geminiClient.js';
import { createAiLogger } from '../src/ai/aiLogger.js';
import { createAiOrchestrator } from '../src/ai/orchestrator.js';
import { createPickupContextProvider } from '../src/ai/context/pickupContextProvider.js';
import {
  createCitizenIntakeService,
  mergeCitizenIntakeDraft,
  evaluateCitizenIntakeDraft,
  INTAKE_STAGES,
} from '../src/ai/services/citizenIntakeService.js';
import {
  validateCitizenIntakeChatPayload,
  validateCitizenIntakeConfirmPayload,
} from '../src/ai/validators/aiValidators.js';
import { rankEligiblePartners } from '../src/utils/geo.js';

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

const REFERENCE_DATE = new Date('2026-12-01T10:00:00Z');

function createIntakeMockGeminiClient(responseFactory) {
  return createGeminiClient({
    getApiKey: () => 'AIzaSyTestFakeKey12345678901234567890',
    getModel: () => 'gemini-3.1-flash-lite',
    getTimeoutMs: () => 5000,
    sdkFactory: () => ({
      models: {
        generateContent: async ({ contents }) => ({
          text: JSON.stringify(responseFactory(contents)),
        }),
      },
    }),
  });
}

function createSilentLogger() {
  return createAiLogger({
    isDatabaseConfigured: () => false,
  });
}

function createSilentPickupContext(recentCitizenPickups = []) {
  return createPickupContextProvider({
    isDatabaseConfigured: () => true,
    query: async () => ({ rows: recentCitizenPickups }),
  });
}

test('1 & 2. Citizen starts a pickup conversation and AI asks ONLY for missing fields while retaining collected details', async () => {
  const geminiClient = createIntakeMockGeminiClient(() => ({
    extractedFields: {
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Mobile Phone', quantity: 1 },
      ],
      categoryCode: 'IT_EQUIPMENT',
      pickupAddress: '',
      preferredPickupDate: '',
      estimatedWeightKg: 0,
      serviceArea: '',
      notes: '',
    },
    assistantReply:
      'I noted 2 Laptops and 1 Mobile Phone under IT & Computing Equipment. Please share your pickup address, preferred pickup date, estimated weight in kg, and service area.',
    suggestedQuickReplies: [
      'Address is Bh1, Lovely Professional University, service area LPU',
      'Preferred date 2026-12-03, estimated weight 4.5 kg',
    ],
  }));

  const service = createCitizenIntakeService({
    geminiClient,
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
  });

  const turn1 = await service.processCitizenIntakeTurn({
    user: USERS.CITIZEN_A,
    message: 'I want to recycle two laptops and one mobile phone.',
    draftPickup: {},
    referenceDate: REFERENCE_DATE,
  });

  assert.equal(turn1.stage, INTAKE_STAGES.COLLECTING_DETAILS);
  assert.equal(turn1.readyToConfirm, false);
  assert.equal(turn1.draftPickup.deviceItems.length, 2);
  assert.deepEqual(turn1.draftPickup.deviceItems, [
    { name: 'Laptop', quantity: 2 },
    { name: 'Mobile Phone', quantity: 1 },
  ]);
  assert.equal(turn1.draftPickup.categoryCode, 'IT_EQUIPMENT');
  // AI must not invent missing fields
  assert.equal(turn1.draftPickup.pickupAddress, null);
  assert.equal(turn1.draftPickup.preferredPickupDate, null);
  assert.equal(turn1.draftPickup.estimatedWeightKg, null);

  const missingFieldNames = turn1.missingRequiredFields.map((f) => f.field);
  assert.ok(!missingFieldNames.includes('deviceItems'));
  assert.ok(!missingFieldNames.includes('category'));
  assert.ok(missingFieldNames.includes('pickupAddress'));
  assert.ok(missingFieldNames.includes('preferredPickupDate'));
  assert.ok(missingFieldNames.includes('estimatedWeightKg'));
});

test('3. Citizen supplies address, date, weight, and service area across turns and reaches READY_FOR_CONFIRMATION', async () => {
  let turnIndex = 0;
  const geminiClient = createIntakeMockGeminiClient(() => {
    turnIndex += 1;
    if (turnIndex === 1) {
      return {
        extractedFields: {
          deviceItems: [
            { name: 'Laptop', quantity: 2 },
            { name: 'Mobile Phone', quantity: 1 },
          ],
          categoryCode: 'IT_EQUIPMENT',
        },
        assistantReply: 'Saved devices. What is your pickup address and preferred date?',
        suggestedQuickReplies: ['Bh1, Lovely Professional University, Phagwara'],
      };
    }
    return {
      extractedFields: {
        pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
        preferredPickupDate: '2026-12-03',
        estimatedWeightKg: 4.5,
        serviceArea: 'LPU',
        notes: 'Call at hostel gate',
      },
      assistantReply: 'All details collected.',
      suggestedQuickReplies: [],
    };
  });

  const service = createCitizenIntakeService({
    geminiClient,
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
  });

  const turn1 = await service.processCitizenIntakeTurn({
    user: USERS.CITIZEN_A,
    message: 'I want to recycle two laptops and one mobile phone.',
    draftPickup: {},
    referenceDate: REFERENCE_DATE,
  });

  const turn2 = await service.processCitizenIntakeTurn({
    user: USERS.CITIZEN_A,
    message:
      'Pickup address is Bh1, Lovely Professional University, Phagwara. Date 2026-12-03, weight 4.5 kg, service area LPU.',
    draftPickup: turn1.draftPickup,
    referenceDate: REFERENCE_DATE,
  });

  assert.equal(turn2.stage, INTAKE_STAGES.READY_FOR_CONFIRMATION);
  assert.equal(turn2.readyToConfirm, true);
  assert.equal(turn2.missingRequiredFields.length, 0);
  // Retains devices from Turn 1
  assert.equal(turn2.draftPickup.deviceItems.length, 2);
  assert.equal(turn2.draftPickup.itemsSummary, 'Laptop (2x), Mobile Phone (1x)');
  assert.equal(
    turn2.draftPickup.pickupAddress,
    'Bh1, Lovely Professional University, Phagwara'
  );
  assert.equal(turn2.draftPickup.preferredPickupDate, '2026-12-03');
  assert.equal(turn2.draftPickup.estimatedWeightKg, 4.5);
  assert.equal(turn2.draftPickup.serviceArea, 'LPU');
  assert.ok(turn2.confirmationSummary);
  assert.equal(turn2.confirmationSummary.serviceArea, 'LPU');
});

test('4. Incomplete request cannot be submitted via confirmCitizenIntakePickup', async () => {
  let createCalled = false;
  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
    createPickupFn: async () => {
      createCalled = true;
      return {};
    },
  });

  await assert.rejects(
    () =>
      service.confirmCitizenIntakePickup({
        user: USERS.CITIZEN_A,
        draftPickup: {
          deviceItems: [{ name: 'Laptop', quantity: 2 }],
          categoryCode: 'IT_EQUIPMENT',
          // Missing address, date, weight
        },
        idempotencyKey: 'idem_incomplete_request_001',
        confirmed: true,
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.equal(err.statusCode, 400);
      return true;
    }
  );
  assert.equal(createCalled, false);
});

test('5. Invalid device information is rejected by Validation Agent and cannot be submitted', async () => {
  let createCalled = false;
  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
    createPickupFn: async () => {
      createCalled = true;
      return {};
    },
  });

  // Evaluate draft with invalid quantity (0)
  const evalZeroQty = evaluateCitizenIntakeDraft({
    draft: {
      deviceItems: [{ name: 'Laptop', quantity: 0 }],
      categoryCode: 'IT_EQUIPMENT',
      pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
      preferredPickupDate: '2026-12-03',
      estimatedWeightKg: 3.5,
      serviceArea: 'LPU',
    },
    user: USERS.CITIZEN_A,
    referenceDate: REFERENCE_DATE,
  });
  assert.equal(evalZeroQty.stage, INTAKE_STAGES.VALIDATION_FAILED);
  assert.equal(evalZeroQty.readyToConfirm, false);

  await assert.rejects(
    () =>
      service.confirmCitizenIntakePickup({
        user: USERS.CITIZEN_A,
        draftPickup: {
          deviceItems: [{ name: 'Laptop', quantity: -2 }],
          categoryCode: 'IT_EQUIPMENT',
          pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
          preferredPickupDate: '2026-12-03',
          estimatedWeightKg: 3.5,
          serviceArea: 'LPU',
        },
        idempotencyKey: 'idem_invalid_device_002',
        confirmed: true,
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.equal(err.statusCode, 400);
      return true;
    }
  );

  // Ambiguous placeholder device name ("test") triggers blocking warning
  await assert.rejects(
    () =>
      service.confirmCitizenIntakePickup({
        user: USERS.CITIZEN_A,
        draftPickup: {
          deviceItems: [{ name: 'test', quantity: 1 }],
          categoryCode: 'IT_EQUIPMENT',
          pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
          preferredPickupDate: '2026-12-03',
          estimatedWeightKg: 2.0,
          serviceArea: 'LPU',
        },
        idempotencyKey: 'idem_ambiguous_device_003',
        confirmed: true,
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.equal(err.code, 'AI_VALIDATION_NEEDS_ATTENTION');
      return true;
    }
  );

  assert.equal(createCalled, false);
});

test('6, 7 & 8. Citizen explicitly confirms a valid request, pickup is created in PostgreSQL flow, and Stage 9 automatic dispatch assigns an eligible partner', async () => {
  const capturedCreateCalls = [];

  const candidatePartners = [
    {
      id: USERS.PARTNER.id,
      fullName: 'Vikram Partner',
      role: ROLES.COLLECTION_PARTNER,
      isActive: true,
      availabilityStatus: 'AVAILABLE',
      latitude: null,
      longitude: null,
      serviceArea: 'LPU',
      serviceRadiusKm: 25,
      maxActiveJobs: 5,
      activeJobsCount: 1,
    },
  ];

  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
    createPickupFn: async (payload) => {
      capturedCreateCalls.push(payload);
      // Deterministically run Stage 9 rankEligiblePartners just like autoAssignPickupInTransaction
      const ranked = rankEligiblePartners({
        pickup: {
          pickupLatitude: payload.pickupLatitude,
          pickupLongitude: payload.pickupLongitude,
          serviceArea: payload.serviceArea,
          pickupAddress: payload.pickupAddress,
        },
        partners: candidatePartners,
        excludedPartnerIds: [],
        defaultMaxActiveJobs: 5,
        defaultServiceRadiusKm: 25,
      });
      const chosen = ranked[0];

      return {
        pickup: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          requestCode: 'REQ-2026-AI0001',
          citizenId: payload.citizenId,
          category: { code: payload.categoryCode, name: 'IT & Computing Equipment' },
          deviceItems: payload.deviceItems,
          itemsSummary: payload.itemsSummary,
          estimatedWeightKg: payload.estimatedWeightKg,
          pickupAddress: payload.pickupAddress,
          serviceArea: payload.serviceArea,
          preferredPickupDate: payload.preferredPickupDate,
          status: chosen ? PICKUP_STATUSES.ASSIGNED : PICKUP_STATUSES.UNASSIGNED,
          assignedPartner: chosen
            ? { id: chosen.id, fullName: chosen.fullName }
            : null,
        },
        dispatch: chosen
          ? {
              assigned: true,
              status: PICKUP_STATUSES.ASSIGNED,
              partner: {
                id: chosen.id,
                fullName: chosen.fullName,
                distanceKm: chosen.distanceKm,
                matchMode: chosen.matchMode,
              },
            }
          : {
              assigned: false,
              status: PICKUP_STATUSES.UNASSIGNED,
              reason: 'NO_ELIGIBLE_PARTNER',
            },
        idempotentReplay: false,
      };
    },
  });

  // Unconfirmed call must be rejected
  await assert.rejects(
    () =>
      service.confirmCitizenIntakePickup({
        user: USERS.CITIZEN_A,
        draftPickup: {
          deviceItems: [
            { name: 'Laptop', quantity: 2 },
            { name: 'Mobile Phone', quantity: 1 },
          ],
          categoryCode: 'IT_EQUIPMENT',
          pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
          preferredPickupDate: '2026-12-03',
          estimatedWeightKg: 4.5,
          serviceArea: 'LPU',
        },
        idempotencyKey: 'idem_valid_confirm_001',
        confirmed: false,
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.equal(err.code, 'AI_CONFIRMATION_REQUIRED');
      return true;
    }
  );
  assert.equal(capturedCreateCalls.length, 0);

  // Explicit confirmation creates pickup & auto-assigns partner
  const confirmed = await service.confirmCitizenIntakePickup({
    user: USERS.CITIZEN_A,
    draftPickup: {
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Mobile Phone', quantity: 1 },
      ],
      categoryCode: 'IT_EQUIPMENT',
      pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
      preferredPickupDate: '2026-12-03',
      estimatedWeightKg: 4.5,
      serviceArea: 'LPU',
    },
    idempotencyKey: 'idem_valid_confirm_001',
    confirmed: true,
    referenceDate: REFERENCE_DATE,
  });

  assert.equal(capturedCreateCalls.length, 1);
  assert.equal(capturedCreateCalls[0].citizenId, USERS.CITIZEN_A.id);
  assert.equal(confirmed.success, true);
  assert.equal(confirmed.created, true);
  assert.equal(confirmed.pickup.requestCode, 'REQ-2026-AI0001');
  assert.equal(confirmed.pickup.status, PICKUP_STATUSES.ASSIGNED);
  assert.equal(confirmed.dispatch.assigned, true);
  assert.equal(confirmed.dispatch.partner.fullName, 'Vikram Partner');
  assert.equal(
    confirmed.statusMessage,
    'Your e-waste pickup request has been created successfully. A collection partner has been automatically assigned.'
  );
});

test('9. No eligible partner produces an honest UNASSIGNED result without fabricating an assignment', async () => {
  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
    createPickupFn: async (payload) => ({
      pickup: {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        requestCode: 'REQ-2026-AI0002',
        citizenId: payload.citizenId,
        deviceItems: payload.deviceItems,
        itemsSummary: payload.itemsSummary,
        estimatedWeightKg: payload.estimatedWeightKg,
        pickupAddress: payload.pickupAddress,
        serviceArea: payload.serviceArea,
        preferredPickupDate: payload.preferredPickupDate,
        status: PICKUP_STATUSES.UNASSIGNED,
        assignedPartner: null,
      },
      dispatch: {
        assigned: false,
        status: PICKUP_STATUSES.UNASSIGNED,
        reason: 'NO_ELIGIBLE_PARTNER',
      },
      idempotentReplay: false,
    }),
  });

  const result = await service.confirmCitizenIntakePickup({
    user: USERS.CITIZEN_A,
    draftPickup: {
      deviceItems: [{ name: 'Router', quantity: 2 }],
      categoryCode: 'IT_EQUIPMENT',
      pickupAddress: 'Remote Hill Station Road, Sector 9, Himachal',
      preferredPickupDate: '2026-12-04',
      estimatedWeightKg: 1.5,
      serviceArea: 'RemoteValley',
    },
    idempotencyKey: 'idem_unassigned_001',
    confirmed: true,
    referenceDate: REFERENCE_DATE,
  });

  assert.equal(result.success, true);
  assert.equal(result.pickup.status, PICKUP_STATUSES.UNASSIGNED);
  assert.equal(result.dispatch.assigned, false);
  assert.equal(result.pickup.assignedPartner, null);
  assert.match(result.statusMessage, /no eligible collection partner is currently available/i);
  assert.match(result.statusMessage, /UNASSIGNED/);
});

test('10. Duplicate confirmation with same idempotencyKey does not create duplicate pickups', async () => {
  let dbInsertCount = 0;

  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
    createPickupFn: async (payload) => {
      dbInsertCount += 1;
      return {
        pickup: {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          requestCode: `REQ-2026-DUP00${dbInsertCount}`,
          citizenId: payload.citizenId,
          status: PICKUP_STATUSES.ASSIGNED,
        },
        dispatch: {
          assigned: true,
          status: PICKUP_STATUSES.ASSIGNED,
          partner: { id: USERS.PARTNER.id, fullName: 'Vikram Partner', distanceKm: 2.1 },
        },
        idempotentReplay: false,
      };
    },
  });

  const validDraft = {
    deviceItems: [{ name: 'Monitor', quantity: 1 }],
    categoryCode: 'IT_EQUIPMENT',
    pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
    preferredPickupDate: '2026-12-05',
    estimatedWeightKg: 5.0,
    serviceArea: 'LPU',
  };

  // Concurrent double-click + sequential retry with identical idempotencyKey
  const [first, second] = await Promise.all([
    service.confirmCitizenIntakePickup({
      user: USERS.CITIZEN_A,
      draftPickup: validDraft,
      idempotencyKey: 'idem_dedup_key_12345',
      confirmed: true,
      referenceDate: REFERENCE_DATE,
    }),
    service.confirmCitizenIntakePickup({
      user: USERS.CITIZEN_A,
      draftPickup: validDraft,
      idempotencyKey: 'idem_dedup_key_12345',
      confirmed: true,
      referenceDate: REFERENCE_DATE,
    }),
  ]);

  const third = await service.confirmCitizenIntakePickup({
    user: USERS.CITIZEN_A,
    draftPickup: validDraft,
    idempotencyKey: 'idem_dedup_key_12345',
    confirmed: true,
    referenceDate: REFERENCE_DATE,
  });

  assert.equal(dbInsertCount, 1);
  assert.equal(first.pickup.requestCode, 'REQ-2026-DUP001');
  assert.equal(second.pickup.requestCode, 'REQ-2026-DUP001');
  assert.equal(third.pickup.requestCode, 'REQ-2026-DUP001');
  assert.equal(third.idempotentReplay, true);
});

test('11. Forged citizenId or userId is blocked with 403 and a citizen cannot create a pickup on behalf of another user', async () => {
  // Validator blocks forged citizenId at top level and inside draftPickup
  const topLevelCheck = validateCitizenIntakeConfirmPayload({
    confirmed: true,
    idempotencyKey: 'idem_forged_citizen_001',
    citizenId: USERS.CITIZEN_B.id,
    draftPickup: {
      deviceItems: [{ name: 'Laptop', quantity: 1 }],
    },
  });
  assert.equal(topLevelCheck.ok, false);
  assert.equal(topLevelCheck.statusCode, 403);

  const nestedDraftCheck = validateCitizenIntakeConfirmPayload({
    confirmed: true,
    idempotencyKey: 'idem_forged_citizen_002',
    draftPickup: {
      citizenId: USERS.CITIZEN_B.id,
      deviceItems: [{ name: 'Laptop', quantity: 1 }],
    },
  });
  assert.equal(nestedDraftCheck.ok, false);
  assert.equal(nestedDraftCheck.statusCode, 403);

  const chatForgedCheck = validateCitizenIntakeChatPayload({
    message: 'I want to recycle a laptop',
    userId: USERS.CITIZEN_B.id,
  });
  assert.equal(chatForgedCheck.ok, false);
  assert.equal(chatForgedCheck.statusCode, 403);

  // Service also blocks forged citizenId / assignedPartnerId / status directly
  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
  });

  await assert.rejects(
    () =>
      service.confirmCitizenIntakePickup({
        user: USERS.CITIZEN_A,
        draftPickup: {
          citizenId: USERS.CITIZEN_B.id,
          deviceItems: [{ name: 'Laptop', quantity: 1 }],
          categoryCode: 'IT_EQUIPMENT',
          pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
          preferredPickupDate: '2026-12-03',
          estimatedWeightKg: 2.5,
        },
        idempotencyKey: 'idem_forged_service_003',
        confirmed: true,
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.equal(err.statusCode, 403);
      assert.equal(err.code, 'AI_FORBIDDEN_FIELDS');
      return true;
    }
  );
});

test('12. Collection Partner, Recycler, and Admin permissions remain strictly enforced', async () => {
  const geminiClient = createIntakeMockGeminiClient(() => ({
    extractedFields: {},
    assistantReply: 'Test',
    suggestedQuickReplies: [],
  }));

  const service = createCitizenIntakeService({
    geminiClient,
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
  });

  for (const nonCitizenUser of [USERS.PARTNER, USERS.RECYCLER, USERS.ADMIN]) {
    await assert.rejects(
      () =>
        service.processCitizenIntakeTurn({
          user: nonCitizenUser,
          message: 'I want to recycle two laptops',
        }),
      (err) => {
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'AI_ROLE_FORBIDDEN');
        return true;
      }
    );

    await assert.rejects(
      () =>
        service.confirmCitizenIntakePickup({
          user: nonCitizenUser,
          draftPickup: {
            deviceItems: [{ name: 'Laptop', quantity: 1 }],
            categoryCode: 'IT_EQUIPMENT',
            pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
            preferredPickupDate: '2026-12-03',
            estimatedWeightKg: 2.5,
          },
          idempotencyKey: 'idem_role_check_001',
          confirmed: true,
        }),
      (err) => {
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'AI_ROLE_FORBIDDEN');
        return true;
      }
    );
  }

  // Meanwhile, Admin-only recommendDispatch remains restricted to ADMIN and forbidden for CITIZEN
  const orchestrator = createAiOrchestrator({
    geminiClient,
    logger: createSilentLogger(),
    pickupContextProvider: createSilentPickupContext(),
    citizenIntakeService: service,
  });

  await assert.rejects(
    () =>
      orchestrator.recommendDispatch({
        user: USERS.CITIZEN_A,
        requestCode: 'REQ-2026-AI0001',
      }),
    (err) => {
      assert.equal(err.statusCode, 403);
      assert.equal(err.code, 'AI_ROLE_FORBIDDEN');
      return true;
    }
  );
});

test('13. Gemini provider failure is handled cleanly and never fabricates a pickup confirmation', async () => {
  const failingGeminiClient = createGeminiClient({
    getApiKey: () => 'AIzaSyTestFakeKey12345678901234567890',
    getModel: () => 'gemini-3.1-flash-lite',
    getTimeoutMs: () => 5000,
    sdkFactory: () => ({
      models: {
        generateContent: async () => {
          const err = new Error('503 Service Unavailable: Model overloaded');
          err.status = 503;
          throw err;
        },
      },
    }),
  });

  const service = createCitizenIntakeService({
    geminiClient: failingGeminiClient,
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
  });

  await assert.rejects(
    () =>
      service.processCitizenIntakeTurn({
        user: USERS.CITIZEN_A,
        message: 'I want to recycle two laptops and one mobile phone.',
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.ok(err.statusCode >= 500);
      return true;
    }
  );
});

test('14. Database failure during confirmCitizenIntakePickup is handled safely without crashing or fabricating success', async () => {
  const service = createCitizenIntakeService({
    pickupContextProvider: createSilentPickupContext(),
    logger: createSilentLogger(),
    isDatabaseConfigured: () => false,
    createPickupFn: async () => {
      const dbErr = new Error('Connection terminated unexpectedly');
      dbErr.code = '57P01';
      throw dbErr;
    },
  });

  await assert.rejects(
    () =>
      service.confirmCitizenIntakePickup({
        user: USERS.CITIZEN_A,
        draftPickup: {
          deviceItems: [{ name: 'Laptop', quantity: 2 }],
          categoryCode: 'IT_EQUIPMENT',
          pickupAddress: 'Bh1, Lovely Professional University, Phagwara',
          preferredPickupDate: '2026-12-03',
          estimatedWeightKg: 3.8,
          serviceArea: 'LPU',
        },
        idempotencyKey: 'idem_db_failure_001',
        confirmed: true,
        referenceDate: REFERENCE_DATE,
      }),
    (err) => {
      assert.equal(err.statusCode, 503);
      assert.match(err.message, /No pickup was created/i);
      return true;
    }
  );
});

test('15. Merge utility preserves previously collected devices and fields across multi-turn updates', () => {
  const draft1 = mergeCitizenIntakeDraft(
    {},
    {
      deviceItems: [
        { name: 'Laptop', quantity: 2 },
        { name: 'Mobile Phone', quantity: 1 },
      ],
      categoryCode: 'IT_EQUIPMENT',
    }
  );

  assert.equal(draft1.deviceItems.length, 2);
  assert.equal(draft1.itemsSummary, 'Laptop (2x), Mobile Phone (1x)');

  const draft2 = mergeCitizenIntakeDraft(draft1, {
    pickupAddress: 'Bh1, Lovely Professional University',
    serviceArea: 'LPU',
  });

  assert.equal(draft2.deviceItems.length, 2);
  assert.equal(draft2.pickupAddress, 'Bh1, Lovely Professional University');
  assert.equal(draft2.serviceArea, 'LPU');

  // Adding another device merges without losing existing devices
  const draft3 = mergeCitizenIntakeDraft(draft2, {
    deviceItems: [{ name: 'Charger', quantity: 2 }],
    preferredPickupDate: '2026-12-03',
    estimatedWeightKg: 4.8,
  });

  assert.equal(draft3.deviceItems.length, 3);
  assert.equal(draft3.itemsSummary, 'Laptop (2x), Mobile Phone (1x), Charger (2x)');
  assert.equal(draft3.pickupAddress, 'Bh1, Lovely Professional University');
  assert.equal(draft3.preferredPickupDate, '2026-12-03');
  assert.equal(draft3.estimatedWeightKg, 4.8);
});
