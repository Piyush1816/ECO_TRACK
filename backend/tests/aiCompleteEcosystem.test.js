import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROLES } from '../src/utils/constants.js';
import { AGENT_IDS } from '../src/ai/agentRegistry.js';
import { createGeminiClient } from '../src/ai/geminiClient.js';
import { createAiLogger } from '../src/ai/aiLogger.js';
import { createAiOrchestrator } from '../src/ai/orchestrator.js';
import { evaluateCollectionVerificationDeterministically } from '../src/ai/agents/verificationAgent.js';
import { evaluateRecyclingBatchDeterministically } from '../src/ai/agents/recyclingAgent.js';
import { evaluateEprComplianceDeterministically } from '../src/ai/agents/eprComplianceAgent.js';
import { computePlatformIntelligenceAnalytics } from '../src/ai/context/intelligenceContextProvider.js';
import {
  validateVerificationAgentPayload,
  validateRecyclingAgentPayload,
  validateEprCompliancePayload,
  validateIntelligenceAgentPayload,
} from '../src/ai/validators/aiValidators.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

const USERS = {
  CITIZEN: {
    id: '11111111-1111-4111-8111-111111111111',
    role: ROLES.CITIZEN,
    fullName: 'Asha Citizen',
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

function createMockGeminiClient() {
  return createGeminiClient({
    getApiKey: () => 'mock-valid-complete-ecosystem-key-123456',
    getModel: () => 'gemini-3-flash-preview',
    sdkFactory: (_apiKey) => ({
      models: {
        generateContent: async ({ contents }) => ({
          text: JSON.stringify({
            answer: `Advisory analysis completed for EcoTrack multi-agent context (${String(contents).slice(0, 60)}).`,
            keyPoints: [
              'Deterministic PostgreSQL metrics verified',
              'Strictly read-only advisory output — no business tables modified',
            ],
            suggestedFollowUps: [
              'Show next operational step',
              'Review audit checklist',
            ],
            disclaimer:
              'Advisory AI response. Final verification and EPR credit issuance require human Administrator approval.',
          }),
        }),
      },
    }),
  });
}

// ============================================================================
// 1. Verification Agent Tests (Stage A)
// ============================================================================
test('1. Verification Agent: normal collection & delivery evidence within tolerance classifies as READY_FOR_HUMAN_REVIEW and never claims photo proof proves weight', () => {
  const report = evaluateCollectionVerificationDeterministically({
    collectionRecordId: 'col-001',
    pickupRequestId: 'pickup-001',
    requestCode: 'REQ-2026-0001',
    pickupStatus: 'DELIVERED',
    categoryName: 'IT & Telecom Equipment',
    estimatedWeightKg: 5.0,
    actualCollectedWeightKg: 5.1,
    collectionDate: '2026-12-06',
    collectionVerificationStatus: 'PENDING',
    collectionProofPhoto: {
      hasPhotoBinary: true,
      meta: { mimeType: 'image/jpeg' },
    },
    deliveryRecord: {
      deliveredWeightKg: 5.1,
      receivedWeightKg: 5.08,
      deliveryStatus: 'VERIFIED',
      acknowledgementRef: 'ACK-2026-9001',
      hasProofPhotoBinary: true,
      proofPhotoMeta: { mimeType: 'image/jpeg' },
    },
    requestedDeviceItems: [
      { name: 'Laptop', quantity: 2 },
      { name: 'Adapter', quantity: 1 },
    ],
    collectedDeviceItems: [
      { name: 'Laptop', quantity: 2 },
      { name: 'Adapter', quantity: 1 },
    ],
    potentialDuplicateRecords: [],
  });

  assert.equal(report.recordFound, true);
  assert.equal(report.verificationClassification, 'READY_FOR_HUMAN_REVIEW');
  assert.equal(report.riskLevel, 'LOW');
  assert.equal(report.adminReviewRequired, true);
  assert.equal(report.discrepancies.length, 0);
  assert.equal(report.suspiciousSignals.length, 0);
  assert.equal(report.deviceComparison.requestedTotalQty, 3);
  assert.equal(report.deviceComparison.collectedTotalQty, 3);
  assert.match(report.honestyNotice, /do not independently prove scale weight/i);
});

test('2. Verification Agent: detects significant weight variance, missing proof, and duplicate collection records accurately', () => {
  const discrepancyReport = evaluateCollectionVerificationDeterministically({
    collectionRecordId: 'col-002',
    pickupRequestId: 'pickup-002',
    requestCode: 'REQ-2026-0002',
    pickupStatus: 'AWAITING_RECYCLER_VERIFICATION',
    categoryName: 'Consumer Electronics',
    estimatedWeightKg: 10.0,
    actualCollectedWeightKg: 10.0,
    collectionDate: '2026-12-06',
    collectionVerificationStatus: 'PENDING',
    collectionProofPhoto: {
      hasPhotoBinary: false,
      meta: null,
    },
    deliveryRecord: {
      deliveredWeightKg: 9.8,
      receivedWeightKg: 6.2, // > 10% discrepancy between partner delivered and recycler received
      deliveryStatus: 'VERIFIED',
      acknowledgementRef: 'ACK-2026-9002',
      hasProofPhotoBinary: false,
    },
    requestedDeviceItems: [{ name: 'Desktop PC', quantity: 2 }],
    collectedDeviceItems: [{ name: 'Desktop PC', quantity: 1 }],
    potentialDuplicateRecords: [{ id: 'col-dup-99', requestCode: 'REQ-2026-0099' }],
  });

  assert.equal(discrepancyReport.verificationClassification, 'HIGH_RISK');
  assert.equal(discrepancyReport.riskLevel, 'HIGH');
  assert.ok(
    discrepancyReport.suspiciousSignals.some(
      (s) => s.code === 'POTENTIAL_DUPLICATE_COLLECTION'
    )
  );
  assert.ok(
    discrepancyReport.discrepancies.some(
      (d) => d.code === 'DELIVERED_VS_RECEIVED_DISCREPANCY'
    )
  );
  assert.ok(
    discrepancyReport.discrepancies.some((d) => d.code === 'DEVICE_QUANTITY_VARIANCE')
  );
});

// ============================================================================
// 2. Recycling Agent Tests (Stage B)
// ============================================================================
test('3. Recycling Agent: validates deterministic mass balance (Input = Recovered + Residue within 0.001 kg), recovery %, and residue %', () => {
  const balancedReport = evaluateRecyclingBatchDeterministically({
    id: 'batch-001',
    batchCode: 'BATCH-2026-0001',
    status: 'COMPLETED',
    totalInputWeightKg: 20.0,
    recoveredWeightKg: 17.5,
    residueWeightKg: 2.5,
    processingMethod: 'Mechanical dismantling and precious metal separation',
    hasEprCreditIssued: false,
    items: [
      {
        collectionRecordId: 'col-1',
        allocatedWeightKg: 12.0,
        collectionVerificationStatus: 'VERIFIED',
        deliveryStatus: 'VERIFIED',
        categoryCode: 'IT_TELECOM',
        categoryName: 'IT & Telecom Equipment',
      },
      {
        collectionRecordId: 'col-2',
        allocatedWeightKg: 8.0,
        collectionVerificationStatus: 'VERIFIED',
        deliveryStatus: 'VERIFIED',
        categoryCode: 'CONSUMER_ELEC',
        categoryName: 'Consumer Electronics',
      },
    ],
  });

  assert.equal(balancedReport.batchFound, true);
  assert.equal(balancedReport.readinessStatus, 'READY_FOR_ADMIN_VERIFICATION');
  assert.equal(balancedReport.riskLevel, 'LOW');
  assert.equal(balancedReport.calculations.isMassBalanced, true);
  assert.equal(balancedReport.calculations.isOutputExceedingInput, false);
  assert.equal(balancedReport.calculations.recoveryPercentage, 87.5);
  assert.equal(balancedReport.calculations.residuePercentage, 12.5);
  assert.equal(balancedReport.categoryBreakdown.length, 2);
});

test('4. Recycling Agent: flags output > input mass balance violation and unverified linked collections', () => {
  const invalidReport = evaluateRecyclingBatchDeterministically({
    id: 'batch-002',
    batchCode: 'BATCH-2026-0002',
    status: 'COMPLETED',
    totalInputWeightKg: 10.0,
    recoveredWeightKg: 9.0,
    residueWeightKg: 2.5, // 11.5 kg > 10.0 kg input
    processingMethod: '',
    hasEprCreditIssued: false,
    items: [
      {
        collectionRecordId: 'col-unverified',
        allocatedWeightKg: 10.0,
        collectionVerificationStatus: 'PENDING',
        deliveryStatus: 'AWAITING_VERIFICATION',
        categoryCode: 'IT_TELECOM',
        categoryName: 'IT Equipment',
      },
    ],
  });

  assert.equal(invalidReport.readinessStatus, 'MASS_BALANCE_OR_ELIGIBILITY_ERROR');
  assert.equal(invalidReport.riskLevel, 'HIGH');
  assert.equal(invalidReport.calculations.isOutputExceedingInput, true);
  assert.equal(invalidReport.calculations.isMassBalanced, false);
  assert.ok(
    invalidReport.issues.some((i) => i.code === 'OUTPUT_EXCEEDS_INPUT_WEIGHT')
  );
  assert.ok(
    invalidReport.issues.some((i) => i.code === 'UNVERIFIED_COLLECTION_RECORDS_IN_BATCH')
  );
});

// ============================================================================
// 3. EPR Compliance Agent Tests (Stage C)
// ============================================================================
test('5. EPR Compliance Agent: audits eligible VERIFIED batch, computes configurable conversion preview without inventing statutory rates, and blocks double issuance', () => {
  // 5a. Eligible verified batch with no existing credit
  const eligibleReport = evaluateEprComplianceDeterministically({
    batchId: 'batch-verified-1',
    batchCode: 'BATCH-2026-VERIFIED',
    batchStatus: 'VERIFIED',
    recyclerName: USERS.RECYCLER.fullName,
    recyclerOrganization: 'GreenCycle Processing Ltd',
    inputWeightKg: 25.0,
    recoveredWeightKg: 21.5,
    residueWeightKg: 3.5,
    recoveryPercentage: 86.0,
    processingNotes: 'Certified dismantling & sorting',
    verifiedBy: USERS.ADMIN.id,
    verifiedAt: '2026-12-05T10:00:00.000Z',
    proposedConversionFactor: 1.25,
    proposedConversionBasis: 'Configurable Preview Schedule (1.25 credits/kg recovered)',
    items: [
      {
        collectionRecordId: 'col-1',
        verifiedWeightKg: 15.0,
        collectionVerificationStatus: 'VERIFIED',
        deliveryStatus: 'VERIFIED',
        hasCollectionProof: true,
        hasDeliveryProof: true,
        ewasteCategory: 'IT & Telecom Equipment',
      },
      {
        collectionRecordId: 'col-2',
        verifiedWeightKg: 10.0,
        collectionVerificationStatus: 'VERIFIED',
        deliveryStatus: 'VERIFIED',
        hasCollectionProof: true,
        hasDeliveryProof: true,
        ewasteCategory: 'Consumer Electronics',
      },
    ],
    ledgerEntries: [],
    replacedBatchLedgerEntries: [],
  });

  assert.equal(eligibleReport.found, true);
  assert.equal(eligibleReport.eligibilityDecision, 'ELIGIBLE_FOR_ADMIN_ISSUANCE');
  assert.equal(eligibleReport.isEligibleForIssuance, true);
  assert.equal(eligibleReport.verifiedWeightBasis.verifiedRecycledWeightKg, 21.5);
  assert.equal(eligibleReport.proposedCreditPreview.proposedCreditAmount, 26.875);
  assert.equal(eligibleReport.requiresHumanIssuance, true);

  // 5b. Batch with existing active EPR credit is blocked from double issuance (ALREADY_ISSUED)
  const doubleIssueReport = evaluateEprComplianceDeterministically({
    batchId: 'batch-issued-1',
    batchCode: 'BATCH-2026-ISSUED',
    batchStatus: 'VERIFIED',
    recyclerName: USERS.RECYCLER.fullName,
    inputWeightKg: 25.0,
    recoveredWeightKg: 21.5,
    residueWeightKg: 3.5,
    recoveryPercentage: 86.0,
    processingNotes: 'Certified dismantling & sorting',
    verifiedBy: USERS.ADMIN.id,
    items: [
      {
        collectionRecordId: 'col-1',
        verifiedWeightKg: 25.0,
        collectionVerificationStatus: 'VERIFIED',
        deliveryStatus: 'VERIFIED',
        hasCollectionProof: true,
        hasDeliveryProof: true,
        ewasteCategory: 'IT Equipment',
      },
    ],
    ledgerEntries: [
      {
        id: 'epr-1',
        entryCode: 'EPR-2026-0001',
        entryType: 'CREDIT_ISSUED',
        creditAmount: 26.875,
        signedCreditEffect: 26.875,
      },
    ],
    replacedBatchLedgerEntries: [],
  });

  assert.equal(doubleIssueReport.eligibilityDecision, 'ALREADY_ISSUED');
  assert.equal(doubleIssueReport.isEligibleForIssuance, false);
  assert.equal(doubleIssueReport.existingLedgerSummary.hasPrimaryCreditIssued, true);
  assert.equal(doubleIssueReport.existingLedgerSummary.netCreditBalance, 26.875);
});

// ============================================================================
// 4. Intelligence Agent Analytics & Orchestrator Integration Tests (Stage D/E/F)
// ============================================================================
test('6. Intelligence Agent: computes all 5 analytical pillars from database rows and reports honest predictive confidence limits', async () => {
  const analytics = await computePlatformIntelligenceAnalytics(
    { serviceArea: 'LPU' },
    {
      isDatabaseConfigured: () => true,
      query: async (sql) => {
        if (sql.includes('COUNT(*)::int AS total_pickups')) {
          return {
            rows: [
              {
                total_pickups: 2,
                completed_pickups: 1,
                pending_pickups: 1,
                unassigned_pickups: 0,
                cancelled_pickups: 0,
                total_estimated_weight_kg: 8.5,
                avg_assignment_minutes: 3.2,
                avg_collection_hours: 4.5,
              },
            ],
          };
        }
        if (sql.includes('GROUP BY COALESCE(NULLIF(TRIM(pr.service_area)')) {
          return {
            rows: [
              {
                service_area: 'LPU',
                total_requests: 2,
                unassigned_count: 0,
                completed_count: 1,
                estimated_weight_kg: 8.5,
                last_7d_requests: 2,
                prior_7d_requests: 1,
              },
            ],
          };
        }
        if (sql.includes("WHERE u.role = 'COLLECTION_PARTNER'") && sql.includes('completed_collections')) {
          return {
            rows: [
              {
                partner_id: USERS.PARTNER.id,
                partner_name: USERS.PARTNER.fullName,
                service_area: 'LPU',
                availability_status: 'AVAILABLE',
                is_active: true,
                max_active_jobs: 5,
                active_jobs: 1,
                completed_collections: 4,
                total_collected_weight_kg: 18.4,
                timed_out_assignments: 1,
                declined_assignments: 0,
              },
            ],
          };
        }
        if (sql.includes('AS active_journeys')) {
          return {
            rows: [
              {
                active_journeys: 1,
                acceptance_delayed_count: 0,
                journey_start_delayed_count: 0,
                pickup_transit_delayed_count: 0,
                delivery_transit_delayed_count: 0,
                avg_delivery_duration_hours: 2.5,
              },
            ],
          };
        }
        if (sql.includes('FROM dispatch_assignments')) {
          return {
            rows: [
              {
                successful_assignments: 4,
                failed_or_timed_out_assignments: 1,
                timed_out_count: 1,
                declined_count: 0,
              },
            ],
          };
        }
        if (sql.includes('fresh_gps_partners')) {
          return {
            rows: [
              {
                total_partners: 1,
                fresh_gps_partners: 1,
                stale_gps_partners: 0,
                profile_coordinates_only_partners: 0,
                missing_coordinates_partners: 0,
              },
            ],
          };
        }
        if (sql.includes('COUNT(*)::int AS total_batches')) {
          return {
            rows: [
              {
                total_batches: 1,
                created_batches: 0,
                in_progress_batches: 0,
                completed_batches: 0,
                verified_batches: 1,
                rejected_batches: 0,
                total_recycled_input_weight_kg: 10.0,
                total_recovered_weight_kg: 8.8,
                total_residue_weight_kg: 1.2,
              },
            ],
          };
        }
        if (sql.includes('total_collection_records')) {
          return {
            rows: [
              {
                total_collection_records: 2,
                verified_collection_records: 2,
                pending_collection_records: 0,
                rejected_collection_records: 0,
                total_collected_weight_kg: 10.0,
                total_verified_collected_weight_kg: 10.0,
              },
            ],
          };
        }
        if (sql.includes('FROM recycling_batches rb') && sql.includes('LIMIT 25')) {
          return {
            rows: [
              {
                batch_id: 'b1',
                batch_code: 'BATCH-1',
                status: 'VERIFIED',
                total_input_weight_kg: 10.0,
                recovered_weight_kg: 8.8,
                residue_weight_kg: 1.2,
                created_at: new Date().toISOString(),
                recycler_organization: 'GreenCycle Ltd',
                recycler_name: USERS.RECYCLER.fullName,
              },
            ],
          };
        }
        if (sql.includes('credit_issued_entries_count')) {
          return {
            rows: [
              {
                credit_issued_entries_count: 1,
                adjustment_entries_count: 0,
                reversal_entries_count: 0,
                primary_credits_issued_total: 11.0,
                net_credit_balance: 11.0,
                total_credited_recycled_weight_kg: 8.8,
              },
            ],
          };
        }
        if (sql.includes('eligible_verified_batches_pending_epr')) {
          return {
            rows: [
              {
                eligible_verified_batches_pending_epr: 0,
                proposed_pending_weight_kg: 0,
              },
            ],
          };
        }
        return { rows: [] };
      },
    }
  );

  assert.equal(analytics.databaseAvailable, true);
  assert.equal(analytics.collectionAnalytics.totalPickups, 2);
  assert.equal(analytics.logisticsAnalytics.successfulAssignments, 4);
  assert.equal(analytics.logisticsAnalytics.timedOutAssignments, 1);
  assert.equal(analytics.recyclingAnalytics.batchesByStatus.total, 1);
  assert.equal(analytics.recyclingAnalytics.overallRecoveryPercentage, 88);
  assert.equal(analytics.eprAnalytics.netCreditBalance, 11);
  assert.ok(Array.isArray(analytics.predictiveIntelligence.demandForecastByArea));
  assert.equal(analytics.predictiveIntelligence.demandForecastByArea.length, 1);
  assert.equal(
    analytics.predictiveIntelligence.confidenceLevel,
    'LOW_SAMPLE_SIZE_EXPLORATORY'
  );
  assert.ok(analytics.predictiveIntelligence.dataLimitations);
});

test('7. Orchestrator routes all 8 operational agents and enforces strict RBAC across dedicated Phase 3–6 methods', async () => {
  const mockGemini = createMockGeminiClient();
  const logger = createAiLogger({ isDatabaseConfigured: () => false });

  const orchestrator = createAiOrchestrator({
    geminiClient: mockGemini,
    logger,
    verificationContextProvider: {
      resolveVerificationContext: async () => ({
        databaseAvailable: false,
        targetRecord: {
          collectionRecordId: 'col-test',
          pickupRequestId: 'pickup-test',
          requestCode: 'REQ-2026-0001',
          estimatedWeightKg: 4.0,
          actualCollectedWeightKg: 4.0,
          collectionDate: '2026-12-06',
          collectionVerificationStatus: 'PENDING',
          collectionProofPhoto: { hasPhotoBinary: true, meta: { mimeType: 'image/jpeg' } },
          deliveryRecord: {
            deliveredWeightKg: 4.0,
            receivedWeightKg: 4.0,
            deliveryStatus: 'VERIFIED',
            acknowledgementRef: 'ACK-1',
            hasProofPhotoBinary: true,
          },
          requestedDeviceItems: [{ name: 'Laptop', quantity: 1 }],
          collectedDeviceItems: [{ name: 'Laptop', quantity: 1 }],
          potentialDuplicateRecords: [],
        },
      }),
    },
    recyclingContextProvider: {
      resolveRecyclingContext: async () => ({
        databaseAvailable: false,
        mode: 'DRAFT_BATCH',
        targetBatch: {
          id: 'batch-test',
          batchCode: 'BATCH-2026-0001',
          status: 'COMPLETED',
          totalInputWeightKg: 10.0,
          recoveredWeightKg: 8.5,
          residueWeightKg: 1.5,
          processingMethod: 'Manual dismantling',
          items: [],
        },
      }),
    },
    eprContextProvider: {
      resolveEprContext: async () => ({
        databaseAvailable: false,
        batchContext: {
          batchId: 'batch-test',
          batchCode: 'BATCH-2026-0001',
          batchStatus: 'VERIFIED',
          recyclerName: USERS.RECYCLER.fullName,
          inputWeightKg: 10.0,
          recoveredWeightKg: 8.5,
          residueWeightKg: 1.5,
          recoveryPercentage: 85.0,
          processingNotes: 'Manual dismantling',
          verifiedBy: USERS.ADMIN.id,
          items: [
            {
              collectionRecordId: 'col-1',
              verifiedWeightKg: 10.0,
              collectionVerificationStatus: 'VERIFIED',
              deliveryStatus: 'VERIFIED',
              hasCollectionProof: true,
              hasDeliveryProof: true,
              ewasteCategory: 'IT Equipment',
            },
          ],
          ledgerEntries: [],
          replacedBatchLedgerEntries: [],
        },
      }),
    },
    intelligenceContextProvider: {
      resolveIntelligenceContext: async () => ({
        analytics: await computePlatformIntelligenceAnalytics(
          {},
          { isDatabaseConfigured: () => false }
        ),
      }),
    },
  });

  // 7a. Admin/Recycler/Partner can invoke authorized Phase 3–6 orchestrator methods
  const verRes = await orchestrator.verifyCollection({
    user: USERS.ADMIN,
    requestCode: 'REQ-2026-0001',
  });
  assert.equal(verRes.routing.executingAgent.id, AGENT_IDS.VERIFICATION_AGENT);
  assert.ok(verRes.verificationReport);

  const recRes = await orchestrator.analyzeRecycling({
    user: USERS.RECYCLER,
    batchCode: 'BATCH-2026-0001',
  });
  assert.equal(recRes.routing.executingAgent.id, AGENT_IDS.RECYCLING_AGENT);
  assert.ok(recRes.recyclingReport);

  const eprRes = await orchestrator.analyzeEprCompliance({
    user: USERS.ADMIN,
    batchCode: 'BATCH-2026-0001',
  });
  assert.equal(eprRes.routing.executingAgent.id, AGENT_IDS.EPR_COMPLIANCE_AGENT);
  assert.ok(eprRes.eprComplianceReport);

  const intRes = await orchestrator.generateIntelligence({
    user: USERS.ADMIN,
    prompt: 'Generate executive operational briefing',
  });
  assert.equal(intRes.routing.executingAgent.id, AGENT_IDS.INTELLIGENCE_AGENT);
  assert.ok(intRes.intelligenceReport);

  // 7b. RBAC: Citizen is blocked from Verification, Recycling, EPR Compliance, and Intelligence endpoints
  await assert.rejects(
    () => orchestrator.verifyCollection({ user: USERS.CITIZEN }),
    (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
  );
  await assert.rejects(
    () => orchestrator.analyzeRecycling({ user: USERS.CITIZEN }),
    (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
  );
  await assert.rejects(
    () => orchestrator.analyzeEprCompliance({ user: USERS.CITIZEN }),
    (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
  );
  await assert.rejects(
    () => orchestrator.generateIntelligence({ user: USERS.RECYCLER }),
    (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
  );
});

test('8. Phase 3–6 Payload Validators reject forged fields and validate inputs', () => {
  assert.equal(validateVerificationAgentPayload({ apiKey: 'secret' }).ok, false);
  assert.equal(
    validateVerificationAgentPayload({ requestCode: 'REQ-2026-0001' }).ok,
    true
  );
  assert.equal(
    validateRecyclingAgentPayload({
      draftBatch: { totalInputWeightKg: 10, recoveredWeightKg: 8, residueWeightKg: 2 },
    }).ok,
    true
  );
  assert.equal(
    validateEprCompliancePayload({
      batchCode: 'BATCH-2026-0001',
      proposedConversionFactor: 1.25,
    }).ok,
    true
  );
  assert.equal(
    validateIntelligenceAgentPayload({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-07',
      serviceArea: 'LPU',
    }).ok,
    true
  );
});

test('9. Safety Invariant: Phase 3–6 AI files never execute INSERT/UPDATE/DELETE against EcoTrack business or ledger tables', async () => {
  const newAiFiles = [
    'src/ai/context/verificationContextProvider.js',
    'src/ai/agents/verificationAgent.js',
    'src/ai/context/recyclingContextProvider.js',
    'src/ai/agents/recyclingAgent.js',
    'src/ai/context/eprContextProvider.js',
    'src/ai/agents/eprComplianceAgent.js',
    'src/ai/context/intelligenceContextProvider.js',
    'src/ai/agents/intelligenceAgent.js',
  ];

  for (const relPath of newAiFiles) {
    const content = await fs.readFile(path.join(BACKEND_ROOT, relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /\b(?:UPDATE|DELETE\s+FROM|INSERT\s+INTO)\s+(?:users|role_audit_logs|pickup_requests|dispatch_assignments|collection_records|delivery_records|recycling_batches|recycling_batch_items|recycling_batch_recovery_authorizations|epr_ledger)\b/i,
      `AI module ${relPath} must never mutate EcoTrack business or ledger tables`
    );
  }
});
