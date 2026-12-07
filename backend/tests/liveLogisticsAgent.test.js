import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AGENT_IDS,
  AGENT_OPERATIONAL_STATUSES,
  defaultAgentRegistry,
} from '../src/ai/agentRegistry.js';
import { defaultAgentRouter } from '../src/ai/agentRouter.js';
import {
  createLiveLogisticsAgent,
  evaluateJourneyLogisticsDeterministically,
} from '../src/ai/agents/liveLogisticsAgent.js';
import { createLogisticsContextProvider } from '../src/ai/context/logisticsContextProvider.js';
import {
  validatePartnerLocationSharingPayload,
  validatePartnerLiveLocationPingPayload,
  validatePartnerMilestonePayload,
} from '../src/utils/partnerValidators.js';
import {
  validateLogisticsAnalysisPayload,
  validateAiAskPayload,
} from '../src/ai/validators/aiValidators.js';
import {
  buildAuthorizedPartnerLiveLocation,
  buildCanonicalJourneyMilestones,
} from '../src/services/pickupService.js';
import { createNotificationIfNotExists } from '../src/services/notificationService.js';
import {
  ROLES,
  PICKUP_STATUSES,
  LOGISTICS_EVENT_TYPES,
  NOTIFICATION_TYPES,
} from '../src/utils/constants.js';

// ---------------------------------------------------------------------------
// 1. Authenticated Partner Location Update & Payload Validation
// ---------------------------------------------------------------------------
test('Live Logistics 1: Authenticated partner location ping & consent validators accept valid coordinates and normalize optional pickupId/accuracy', () => {
  const sharingValidated = validatePartnerLocationSharingPayload({
    locationSharingEnabled: true,
  });
  assert.equal(sharingValidated.ok, true);
  assert.equal(sharingValidated.data.enabled, true);

  const pingValidated = validatePartnerLiveLocationPingPayload({
    latitude: 12.9716,
    longitude: 77.5946,
    accuracyM: 14.5,
    pickupId: '11111111-1111-4111-8111-111111111111',
  });

  assert.equal(pingValidated.ok, true);
  assert.equal(pingValidated.data.latitude, 12.9716);
  assert.equal(pingValidated.data.longitude, 77.5946);
  assert.equal(pingValidated.data.accuracyM, 14.5);
  assert.equal(pingValidated.data.pickupId, '11111111-1111-4111-8111-111111111111');
});

// ---------------------------------------------------------------------------
// 2. Unauthorized Location Update Rejection (Cross-Partner Spoofing Rejected)
// ---------------------------------------------------------------------------
test('Live Logistics 2: Client-supplied partnerId or userId in location endpoints is rejected with 403', () => {
  const spoofedPing = validatePartnerLiveLocationPingPayload({
    partnerId: 'another-partner-uuid',
    latitude: 12.9716,
    longitude: 77.5946,
  });
  assert.equal(spoofedPing.ok, false);
  assert.equal(spoofedPing.statusCode, 403);

  const spoofedSharing = validatePartnerLocationSharingPayload({
    userId: 'another-partner-uuid',
    locationSharingEnabled: true,
  });
  assert.equal(spoofedSharing.ok, false);
  assert.equal(spoofedSharing.statusCode, 403);
});

// ---------------------------------------------------------------------------
// 3. Invalid Coordinate Rejection
// ---------------------------------------------------------------------------
test('Live Logistics 3: Out-of-range, non-numeric, or missing coordinates are rejected with 400', () => {
  const outOfRangeLat = validatePartnerLiveLocationPingPayload({
    latitude: 95.5,
    longitude: 77.59,
  });
  assert.equal(outOfRangeLat.ok, false);
  assert.equal(outOfRangeLat.statusCode, 400);

  const outOfRangeLng = validatePartnerLiveLocationPingPayload({
    latitude: 12.97,
    longitude: -195.0,
  });
  assert.equal(outOfRangeLng.ok, false);
  assert.equal(outOfRangeLng.statusCode, 400);

  const nonNumeric = validatePartnerLiveLocationPingPayload({
    latitude: 'invalid',
    longitude: 77.59,
  });
  assert.equal(nonNumeric.ok, false);
  assert.equal(nonNumeric.statusCode, 400);

  const emptyPayload = validatePartnerLiveLocationPingPayload({});
  assert.equal(emptyPayload.ok, false);
  assert.equal(emptyPayload.statusCode, 400);
});

// ---------------------------------------------------------------------------
// 4. Location Permission Unavailable / Sharing Disabled Handling
// ---------------------------------------------------------------------------
test('Live Logistics 4: When partner disables location sharing or denies browser permission, coordinates are withheld cleanly', () => {
  const liveSnapshot = buildAuthorizedPartnerLiveLocation(
    {
      status: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      pickup_latitude: 12.9716,
      pickup_longitude: 77.5946,
      assigned_partner_id: 'partner-user-1',
      assigned_partner_location_sharing_enabled: false,
      assigned_partner_latitude: 12.9611,
      assigned_partner_longitude: 77.5844,
      assigned_partner_last_location_updated_at: new Date().toISOString(),
    },
    { staleThresholdMinutes: 15 }
  );

  assert.equal(liveSnapshot.authorized, false);
  assert.equal(liveSnapshot.trackingState, 'SHARING_DISABLED');
  assert.equal(liveSnapshot.coordinates, null);
  assert.equal(liveSnapshot.routeEstimate, null);
});

// ---------------------------------------------------------------------------
// 5. Stale Location Detection
// ---------------------------------------------------------------------------
test('Live Logistics 5: Stale partner GPS coordinates are flagged as STALE_GPS and never produce a false live ETA', () => {
  const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();

  const liveSnapshot = buildAuthorizedPartnerLiveLocation(
    {
      status: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      pickup_latitude: 12.9716,
      pickup_longitude: 77.5946,
      assigned_partner_id: 'partner-user-1',
      assigned_partner_location_sharing_enabled: true,
      assigned_partner_latitude: 12.95,
      assigned_partner_longitude: 77.58,
      assigned_partner_last_location_updated_at: thirtyMinutesAgo,
    },
    { staleThresholdMinutes: 15 }
  );

  assert.equal(liveSnapshot.authorized, true);
  assert.equal(liveSnapshot.trackingState, 'STALE_GPS');
  assert.equal(liveSnapshot.isStale, true);
  assert.ok(liveSnapshot.ageMinutes >= 29);
  assert.equal(
    liveSnapshot.routeEstimate?.estimatedArrivalMinutesRange,
    null,
    'Stale GPS must never produce a live arrival window estimate'
  );
});

// ---------------------------------------------------------------------------
// 6. Correct Citizen Tracking Access Within Active Transit Window
// ---------------------------------------------------------------------------
test('Live Logistics 6: Authorized citizen receives partner coordinates and Haversine ETA window during active transit, and access closes once completed', () => {
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();

  const liveSnapshot = buildAuthorizedPartnerLiveLocation(
    {
      status: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
      pickup_latitude: 12.9716,
      pickup_longitude: 77.5946,
      assigned_partner_id: 'partner-user-1',
      assigned_partner_location_sharing_enabled: true,
      assigned_partner_latitude: 12.9352,
      assigned_partner_longitude: 77.6245,
      assigned_partner_location_accuracy_m: 12,
      assigned_partner_last_location_updated_at: twoMinutesAgo,
    },
    { staleThresholdMinutes: 15 }
  );

  assert.equal(liveSnapshot.authorized, true);
  assert.equal(liveSnapshot.trackingState, 'LIVE_GPS');
  assert.equal(liveSnapshot.isStale, false);
  assert.ok(liveSnapshot.coordinates);
  assert.equal(liveSnapshot.coordinates.latitude, 12.9352);
  assert.equal(liveSnapshot.coordinates.longitude, 77.6245);
  assert.ok(liveSnapshot.routeEstimate);
  assert.ok(liveSnapshot.routeEstimate.distanceRemainingKm > 0);
  assert.ok(liveSnapshot.routeEstimate.estimatedArrivalMinutesRange.min >= 1);
  assert.ok(
    liveSnapshot.routeEstimate.estimatedArrivalMinutesRange.max >=
      liveSnapshot.routeEstimate.estimatedArrivalMinutesRange.min
  );

  // Verify terminal status revokes live coordinates
  const completedSnapshot = buildAuthorizedPartnerLiveLocation(
    {
      status: PICKUP_STATUSES.RECYCLED,
      pickup_latitude: 12.9716,
      pickup_longitude: 77.5946,
      assigned_partner_id: 'partner-user-1',
      assigned_partner_location_sharing_enabled: true,
      assigned_partner_latitude: 12.9352,
      assigned_partner_longitude: 77.6245,
      assigned_partner_last_location_updated_at: twoMinutesAgo,
    },
    { staleThresholdMinutes: 15 }
  );

  assert.equal(completedSnapshot.authorized, false);
  assert.equal(completedSnapshot.trackingState, 'OUTSIDE_ACTIVE_TRANSIT');
  assert.equal(completedSnapshot.coordinates, null);
});

// ---------------------------------------------------------------------------
// 7. Cross-Citizen Tracking Access Rejection
// ---------------------------------------------------------------------------
test('Live Logistics 7: Citizen cannot inspect or run logistics analysis on another citizen pickup', async () => {
  const provider = createLogisticsContextProvider({
    isDatabaseConfigured: () => true,
    ensureSchema: async () => {},
    query: async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM dispatch_settings')) {
        return { rows: [] };
      }
      if (normalized.includes('FROM pickup_requests pr')) {
        return {
          rows: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              request_code: 'REQ-2026-OWNERA',
              citizen_id: 'citizen-user-a',
              assigned_partner_id: 'partner-user-1',
              status: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  await assert.rejects(
    () =>
      provider.resolveLogisticsContext({
        user: { id: 'citizen-user-b', role: ROLES.CITIZEN },
        pickupId: '11111111-1111-4111-8111-111111111111',
      }),
    (err) => err.statusCode === 403 && /another citizen/i.test(err.message)
  );
});

// ---------------------------------------------------------------------------
// 8. Partner Journey Milestone Transitions & Canonical 11-Step Milestone Progress
// ---------------------------------------------------------------------------
test('Live Logistics 8: Canonical 11-step journey milestones reflect ARRIVED_AT_PICKUP and COLLECTION_STARTED without auto-completing collection/delivery', () => {
  const pickup = {
    id: 'pickup-1',
    status: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
    createdAt: '2026-12-06T08:50:00.000Z',
    partnerAcceptedAt: '2026-12-06T09:05:00.000Z',
    pickupStartedAt: '2026-12-06T09:15:00.000Z',
    arrivedAtPickupAt: '2026-12-06T09:35:00.000Z',
    collectionStartedAt: '2026-12-06T09:40:00.000Z',
    assignedPartner: { id: 'partner-1', fullName: 'GreenCycle Partner' },
  };

  const events = [
    {
      eventType: LOGISTICS_EVENT_TYPES.PARTNER_ASSIGNED,
      createdAt: '2026-12-06T09:00:00.000Z',
    },
    {
      eventType: LOGISTICS_EVENT_TYPES.PARTNER_ACCEPTED,
      createdAt: '2026-12-06T09:05:00.000Z',
    },
    {
      eventType: LOGISTICS_EVENT_TYPES.PICKUP_STARTED,
      createdAt: '2026-12-06T09:15:00.000Z',
    },
    {
      eventType: LOGISTICS_EVENT_TYPES.PARTNER_ARRIVED_AT_PICKUP,
      createdAt: '2026-12-06T09:35:00.000Z',
    },
    {
      eventType: LOGISTICS_EVENT_TYPES.COLLECTION_STARTED,
      createdAt: '2026-12-06T09:40:00.000Z',
    },
  ];

  const milestones = buildCanonicalJourneyMilestones(pickup, events);

  assert.equal(milestones.length, 11);
  const arrivedStep = milestones.find((m) => m.key === 'PARTNER_ARRIVED_AT_PICKUP');
  const collectionStartedStep = milestones.find((m) => m.key === 'COLLECTION_IN_PROGRESS');
  const collectedStep = milestones.find((m) => m.key === 'EWASTE_COLLECTED');

  assert.ok(arrivedStep?.completed, 'PARTNER_ARRIVED_AT_PICKUP should be completed');
  assert.ok(collectionStartedStep?.completed, 'COLLECTION_IN_PROGRESS should be completed');
  assert.equal(
    collectedStep?.completed,
    false,
    'EWASTE_COLLECTED must remain false until partner submits verified weight and device items'
  );
});

// ---------------------------------------------------------------------------
// 9 & 10. Milestone Payload Validation & Notification Deduplication
// ---------------------------------------------------------------------------
test('Live Logistics 9 & 10: Milestone payload validator blocks forged status/partnerId fields and createNotificationIfNotExists prevents duplicate notifications', async () => {
  // Valid milestone note passes
  const milestonePayload = validatePartnerMilestonePayload({
    notes: 'Arrived at main reception desk',
  });
  assert.equal(milestonePayload.ok, true);
  assert.equal(milestonePayload.data.notes, 'Arrived at main reception desk');

  // Forged status or partnerId rejected with 403
  const forgedMilestone = validatePartnerMilestonePayload({
    status: 'COLLECTED',
    notes: 'Forged status attempt',
  });
  assert.equal(forgedMilestone.ok, false);
  assert.equal(forgedMilestone.statusCode, 403);

  // Notification deduplication check
  const fakeClient = {
    query: async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM notifications WHERE user_id = $1')) {
        return {
          rows: [
            {
              id: 'existing-notif-1',
              user_id: 'citizen-1',
              type: NOTIFICATION_TYPES.PARTNER_ARRIVED,
              title: 'Partner Arrived',
              message: 'Partner has arrived',
              related_pickup_id: 'pickup-1',
              is_read: false,
              created_at: '2026-12-06T10:00:00.000Z',
            },
          ],
        };
      }
      throw new Error('Should not insert duplicate notification');
    },
  };

  const notifResult = await createNotificationIfNotExists(fakeClient, {
    userId: 'citizen-1',
    type: NOTIFICATION_TYPES.PARTNER_ARRIVED,
    title: 'Partner Arrived',
    message: 'Partner has arrived',
    relatedPickupId: 'pickup-1',
  });

  assert.equal(notifResult.deduplicated, true);
  assert.equal(notifResult.notification.id, 'existing-notif-1');
});

// ---------------------------------------------------------------------------
// 11. Delayed Journey & Unexpected Route Deviation Detection
// ---------------------------------------------------------------------------
test('Live Logistics 11: Deterministic journey evaluator detects pickup transit delay, stale GPS, and verified route deviation', () => {
  const twoHoursAgo = new Date(Date.now() - 120 * 60 * 1000).toISOString();
  const fortyMinsAgo = new Date(Date.now() - 40 * 60 * 1000).toISOString();

  const pickup = {
    id: 'pickup-delayed-1',
    requestCode: 'REQ-2026-DELAY1',
    status: PICKUP_STATUSES.PICKUP_IN_PROGRESS,
    pickupLatitude: 12.9716,
    pickupLongitude: 77.5946,
    pickupStartedAt: twoHoursAgo,
    partnerAcceptedAt: twoHoursAgo,
    assignedPartner: {
      id: 'partner-1',
      fullName: 'GreenCycle Partner',
      locationSharingEnabled: true,
      lastLocationUpdatedAt: fortyMinsAgo,
      rawLatitude: 13.05,
      rawLongitude: 77.68,
    },
    partnerLiveLocation: {
      authorized: true,
      trackingState: 'STALE_GPS',
      locationSharingEnabled: true,
      isStale: true,
      ageMinutes: 40,
      staleThresholdMinutes: 15,
      lastUpdatedAt: fortyMinsAgo,
      coordinates: { latitude: 13.05, longitude: 77.68, accuracyM: 15 },
      routeEstimate: null,
    },
  };

  // Location logs ordered newest-first (as returned by partner_location_logs ORDER BY recorded_at DESC)
  // Latest log (index 0) is further away from pickup than previous log (index 1) by >= 1.5 km
  const locationLogs = [
    {
      latitude: 13.05,
      longitude: 77.68,
      recordedAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    },
    {
      latitude: 12.98,
      longitude: 77.6,
      recordedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    },
  ];

  const evaluation = evaluateJourneyLogisticsDeterministically({
    pickup,
    events: [
      {
        eventType: LOGISTICS_EVENT_TYPES.PICKUP_STARTED,
        summary: 'Partner started journey',
        createdAt: twoHoursAgo,
      },
    ],
    locationLogs,
    milestones: [],
    dispatchSettings: {
      staleLocationThresholdMinutes: 15,
      journeyStartDelayMinutes: 30,
      pickupTransitDelayMinutes: 60,
      deliveryTransitDelayMinutes: 90,
    },
  });

  const issueCodes = evaluation.detectedIssues.map((i) => i.code);
  assert.ok(issueCodes.includes('PICKUP_DELAYED'), 'Expected PICKUP_DELAYED');
  assert.ok(issueCodes.includes('PARTNER_LOCATION_STALE'), 'Expected PARTNER_LOCATION_STALE');
  assert.ok(
    issueCodes.includes('UNEXPECTED_ROUTE_DEVIATION'),
    'Expected UNEXPECTED_ROUTE_DEVIATION when GPS trajectory diverges by >= 1.5 km'
  );
  assert.ok(['MEDIUM', 'HIGH'].includes(evaluation.riskLevel));
  assert.equal(evaluation.humanInterventionRequired, true);
});

// ---------------------------------------------------------------------------
// 12. AI Logistics Analysis With Missing Data (Honest Fallback, Zero Fabrication)
// ---------------------------------------------------------------------------
test('Live Logistics 12: Live Logistics Agent returns honest UNKNOWN risk level when pickup record is missing and never fabricates coordinates or ETAs', async () => {
  const mockGeminiClient = {
    generateStructuredResponse: async () => ({
      text: JSON.stringify({
        answer:
          'No active or historical pickup request was found in PostgreSQL for your query. No GPS coordinates or ETA can be reported.',
        keyPoints: [
          'Pickup record not found in PostgreSQL.',
          'Live GPS coordinates and ETA are withheld when no verified pickup exists.',
        ],
        suggestedFollowUps: ['How do I schedule a new e-waste pickup?'],
        disclaimer:
          'EcoTrack Live Logistics Agent only reports verified PostgreSQL telemetry and never fabricates GPS coordinates or ETAs.',
      }),
      model: 'gemini-2.5-flash',
      latencyMs: 42,
    }),
  };

  const mockContextProvider = {
    resolveLogisticsContext: async () => ({
      mode: 'SINGLE_JOURNEY',
      databaseAvailable: true,
      dispatchSettings: { staleLocationThresholdMinutes: 15 },
      targetPickup: null,
      events: [],
      locationLogs: [],
      milestones: [],
      activeJourneys: [],
      partners: [],
    }),
  };

  const agent = createLiveLogisticsAgent({
    geminiClient: mockGeminiClient,
    logisticsContextProvider: mockContextProvider,
  });

  const result = await agent.execute({
    user: { id: 'citizen-1', role: ROLES.CITIZEN },
    prompt: 'Where is my partner?',
    pickupId: '00000000-0000-4000-8000-000000000999',
  });

  assert.equal(result.logisticsAnalysis.pickupFound, false);
  assert.equal(result.logisticsAnalysis.currentJourneyStatus, 'NO_ACTIVE_PICKUP_FOUND');
  assert.equal(result.logisticsAnalysis.riskLevel, 'UNKNOWN');
  assert.equal(result.logisticsAnalysis.humanInterventionRequired, false);
  assert.equal(result.logisticsAnalysis.locationTelemetry.coordinates, null);
  assert.equal(result.logisticsAnalysis.locationTelemetry.routeEstimate, null);
});

// ---------------------------------------------------------------------------
// 13. Admin Intervention & Fleet Monitor Permissions
// ---------------------------------------------------------------------------
test('Live Logistics 13: Non-admin user cannot trigger fleet-wide logistics monitor mode (403 AI_LOGISTICS_FORBIDDEN)', async () => {
  const provider = createLogisticsContextProvider({
    isDatabaseConfigured: () => true,
    ensureSchema: async () => {},
    query: async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM dispatch_settings')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
  });

  await assert.rejects(
    () =>
      provider.resolveLogisticsContext({
        user: { id: 'citizen-1', role: ROLES.CITIZEN },
        prompt: 'Show all delayed pickups across the fleet',
      }),
    (err) => err.statusCode === 403 && err.code === 'AI_LOGISTICS_FORBIDDEN'
  );
});

// ---------------------------------------------------------------------------
// 14 & 15. Agent Registry, Intent Router & Existing Workflow Compatibility
// ---------------------------------------------------------------------------
test('Live Logistics 14 & 15: live-logistics-agent is registered as OPERATIONAL and automatically routed for journey/tracking questions while preserving validation and dispatch routing', () => {
  const agent = defaultAgentRegistry.getAgentById(AGENT_IDS.LIVE_LOGISTICS_AGENT);
  assert.ok(agent, 'Expected live-logistics-agent in registry');
  assert.equal(agent.operationalStatus, AGENT_OPERATIONAL_STATUSES.OPERATIONAL);

  const operationalIds = defaultAgentRegistry.listOperationalAgents().map((a) => a.id);
  assert.ok(operationalIds.includes(AGENT_IDS.LIVE_LOGISTICS_AGENT));
  assert.ok(operationalIds.includes(AGENT_IDS.GENERAL_ASSISTANT));
  assert.ok(operationalIds.includes(AGENT_IDS.VALIDATION_AGENT));
  assert.ok(operationalIds.includes(AGENT_IDS.DISPATCH_AGENT));

  // Question about partner tracking/ETA routes automatically to LIVE_LOGISTICS_AGENT
  const logisticsRouting = defaultAgentRouter.routeRequest({
    user: { id: 'citizen-1', role: ROLES.CITIZEN },
    prompt: 'Where is my assigned collection partner right now and is my pickup delayed?',
  });
  assert.equal(logisticsRouting.executingAgent.id, AGENT_IDS.LIVE_LOGISTICS_AGENT);

  // Explicit agentId validation accepts live-logistics-agent
  const validatedAsk = validateAiAskPayload({
    prompt: 'Check stalled journeys',
    agentId: 'live-logistics-agent',
  });
  assert.equal(validatedAsk.ok, true);
  assert.equal(validatedAsk.data.agentId, 'live-logistics-agent');

  const validatedAnalyze = validateLogisticsAnalysisPayload({
    pickupId: '11111111-1111-4111-8111-111111111111',
    prompt: 'Check live route telemetry',
  });
  assert.equal(validatedAnalyze.ok, true);
  assert.equal(validatedAnalyze.data.pickupId, '11111111-1111-4111-8111-111111111111');
});
