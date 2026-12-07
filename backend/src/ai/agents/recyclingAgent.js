import { Type } from '@google/genai';
import { AGENT_IDS } from '../agentRegistry.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';
import { defaultRecyclingContextProvider } from '../context/recyclingContextProvider.js';
import {
  COLLECTION_VERIFICATION_STATUSES,
  DELIVERY_STATUSES,
  RECYCLING_BATCH_STATUSES,
} from '../../utils/constants.js';

export const MASS_BALANCE_TOLERANCE_KG = 0.001;

export const RECYCLING_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Fact-based advisory analysis of the recycling batch mass balance, recovery percentage, residue percentage, processing method completeness, and readiness for independent Admin verification. Never invent material compositions or environmental impact figures.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise bullet points summarizing the recycling batch findings.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Advisory reminder that the Recycling Agent never marks a batch as completed or verified and never alters batch records.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
};

function round3(value) {
  if (!Number.isFinite(Number(value))) return 0;
  return Math.round(Number(value) * 1000) / 1000;
}

function round2(value) {
  if (!Number.isFinite(Number(value))) return 0;
  return Math.round(Number(value) * 100) / 100;
}

/**
 * Deterministic Recycling Batch Evaluator (Phase 4).
 * Computes exact Recovery Percentage, Residue Percentage, and validates:
 *   Input Weight = Recovered Material Weight + Residue Weight (within 0.001 kg rounding tolerance).
 * Never invents material compositions or environmental impact figures.
 */
export function evaluateRecyclingBatchDeterministically(batch) {
  if (!batch) {
    return {
      batchFound: false,
      batchCode: null,
      readinessStatus: 'NO_BATCH_FOUND',
      riskLevel: 'UNKNOWN',
      calculations: null,
      categoryBreakdown: [],
      issues: [],
      recommendations: [
        'Select verified incoming collection records in the Recycler Portal or specify a valid batch code to run Recycling Agent analysis.',
      ],
      honestyNotice:
        'No recycling batch or draft payload was found; no recovery percentages or material compositions were fabricated.',
    };
  }

  const inputKg = round3(batch.totalInputWeightKg);
  const recoveredKg = round3(batch.recoveredWeightKg);
  const residueKg = round3(batch.residueWeightKg);
  const accountedOutputKg = round3(recoveredKg + residueKg);
  const unaccountedBalanceKg = round3(inputKg - accountedOutputKg);

  const recoveryPercentage = inputKg > 0 ? round2((recoveredKg / inputKg) * 100) : 0;
  const residuePercentage = inputKg > 0 ? round2((residueKg / inputKg) * 100) : 0;
  const accountedPercentage = inputKg > 0 ? round2((accountedOutputKg / inputKg) * 100) : 0;

  const isMassBalanced =
    inputKg > 0 && Math.abs(unaccountedBalanceKg) <= MASS_BALANCE_TOLERANCE_KG;
  const isOutputExceedingInput = accountedOutputKg - inputKg > MASS_BALANCE_TOLERANCE_KG;

  const items = Array.isArray(batch.items) ? batch.items : [];
  const sumAllocatedWeightKg = round3(
    items.reduce((sum, item) => sum + Number(item.allocatedWeightKg || 0), 0)
  );

  // Aggregate category composition strictly from linked collection records
  const categoryMap = new Map();
  for (const item of items) {
    const key = item.categoryCode || 'UNCLASSIFIED';
    const existing = categoryMap.get(key) || {
      categoryCode: key,
      categoryName: item.categoryName || key,
      recordCount: 0,
      allocatedWeightKg: 0,
    };
    existing.recordCount += 1;
    existing.allocatedWeightKg = round3(
      existing.allocatedWeightKg + Number(item.allocatedWeightKg || 0)
    );
    categoryMap.set(key, existing);
  }
  const categoryBreakdown = Array.from(categoryMap.values());

  const issues = [];
  const recommendations = [];

  if (inputKg <= 0) {
    issues.push({
      code: 'INVALID_INPUT_WEIGHT',
      severity: 'HIGH',
      description: 'Total input weight must be greater than 0 kg.',
    });
  }

  if (isOutputExceedingInput) {
    issues.push({
      code: 'OUTPUT_EXCEEDS_INPUT_WEIGHT',
      severity: 'HIGH',
      description: `Recovered weight (${recoveredKg} kg) + residue weight (${residueKg} kg) = ${accountedOutputKg} kg, which exceeds total input weight (${inputKg} kg) by ${round3(accountedOutputKg - inputKg)} kg. PostgreSQL constraint chk_batch_weights_balance will reject this submission.`,
    });
    recommendations.push(
      `Reduce recovered or residue weight so that recoveredWeightKg + residueWeightKg equals totalInputWeightKg (${inputKg} kg).`
    );
  } else if (!isMassBalanced && inputKg > 0) {
    const isCompletedStage =
      batch.status === RECYCLING_BATCH_STATUSES.COMPLETED ||
      batch.status === RECYCLING_BATCH_STATUSES.VERIFIED;
    issues.push({
      code: 'INCOMPLETE_MASS_BALANCE',
      severity: isCompletedStage ? 'HIGH' : 'MEDIUM',
      description: `Input weight (${inputKg} kg) does not equal recovered (${recoveredKg} kg) + residue (${residueKg} kg) = ${accountedOutputKg} kg. Unaccounted mass balance: ${unaccountedBalanceKg} kg.`,
    });
    recommendations.push(
      `Account for the remaining ${unaccountedBalanceKg} kg across recovered material weight and residue weight before marking the batch COMPLETED.`
    );
  }

  if (
    items.length > 0 &&
    inputKg > 0 &&
    Math.abs(inputKg - sumAllocatedWeightKg) > MASS_BALANCE_TOLERANCE_KG
  ) {
    issues.push({
      code: 'INPUT_VS_ALLOCATED_ITEMS_MISMATCH',
      severity: 'MEDIUM',
      description: `Batch totalInputWeightKg (${inputKg} kg) differs from the sum of linked collection record weights (${sumAllocatedWeightKg} kg).`,
    });
  }

  const unverifiedItems = items.filter(
    (i) => i.collectionVerificationStatus !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
  );
  if (unverifiedItems.length > 0) {
    issues.push({
      code: 'UNVERIFIED_COLLECTION_RECORDS_IN_BATCH',
      severity: 'HIGH',
      description: `${unverifiedItems.length} linked collection record(s) are not in VERIFIED status.`,
    });
  }

  const unverifiedDeliveries = items.filter(
    (i) => i.deliveryStatus && i.deliveryStatus !== DELIVERY_STATUSES.VERIFIED
  );
  if (unverifiedDeliveries.length > 0) {
    issues.push({
      code: 'UNVERIFIED_DELIVERY_RECORDS_IN_BATCH',
      severity: 'HIGH',
      description: `${unverifiedDeliveries.length} linked delivery record(s) have not been verified by the recycler facility.`,
    });
  }

  if (!batch.processingMethod || String(batch.processingMethod).trim().length < 5) {
    issues.push({
      code: 'MISSING_PROCESSING_METHOD',
      severity: 'MEDIUM',
      description:
        'Processing method is missing or too brief. Document the mechanical dismantling, shredding, or material separation process used.',
    });
    recommendations.push(
      'Provide a clear processingMethod description (e.g., "Manual dismantling, PCB depopulation, and ferrous/non-ferrous separation").'
    );
  }

  // Detect unusual material recovery patterns when mass balance is present
  if (inputKg > 0 && accountedOutputKg > 0) {
    if (recoveryPercentage >= 99.5) {
      issues.push({
        code: 'UNUSUALLY_HIGH_RECOVERY_YIELD',
        severity: 'MEDIUM',
        description: `Recovery percentage is ${recoveryPercentage}% with near-zero residue (${residuePercentage}%). E-waste dismantling typically produces non-recoverable casing, adhesive, or slag residue.`,
      });
      recommendations.push(
        'Document the reason for near-100% material recovery in the batch notes so the reviewing Administrator can verify the yield.'
      );
    } else if (recoveryPercentage < 35 && recoveredKg > 0) {
      issues.push({
        code: 'UNUSUALLY_LOW_RECOVERY_YIELD',
        severity: 'MEDIUM',
        description: `Recovery percentage is low (${recoveryPercentage}%) while residue accounts for ${residuePercentage}% (${residueKg} kg).`,
      });
      recommendations.push(
        'Explain the high residue fraction (e.g., damaged composite plastics or non-recyclable glass) in batch notes prior to Admin review.'
      );
    }
  }

  let readinessStatus = 'READY_FOR_ADMIN_VERIFICATION';
  let riskLevel = 'LOW';

  if (batch.status === RECYCLING_BATCH_STATUSES.VERIFIED) {
    readinessStatus = 'ALREADY_VERIFIED';
    riskLevel = 'LOW';
  } else if (batch.status === RECYCLING_BATCH_STATUSES.REJECTED) {
    readinessStatus = batch.replacementBatchCode
      ? 'REPLACED_BY_AUTHORIZED_REPROCESSING'
      : 'REJECTED_ELIGIBLE_FOR_ADMIN_RECOVERY_REVIEW';
    riskLevel = 'HIGH';
  } else if (issues.some((i) => i.severity === 'HIGH')) {
    readinessStatus = 'MASS_BALANCE_OR_ELIGIBILITY_ERROR';
    riskLevel = 'HIGH';
  } else if (!isMassBalanced || issues.length > 0) {
    readinessStatus = 'NEEDS_BATCH_COMPLETION_DETAILS';
    riskLevel = 'MEDIUM';
  }

  if (recommendations.length === 0) {
    recommendations.push(
      batch.status === RECYCLING_BATCH_STATUSES.VERIFIED
        ? 'Batch is verified and mass-balanced; ready for Admin EPR compliance review.'
        : 'Mass balance (Input = Recovered + Residue) and processing metadata are complete; ready for COMPLETED status and independent Admin verification.'
    );
  }

  return {
    batchFound: true,
    batchId: batch.id,
    batchCode: batch.batchCode,
    isDraft: Boolean(batch.isDraft),
    currentBatchStatus: batch.status,
    readinessStatus,
    riskLevel,
    calculations: {
      totalInputWeightKg: inputKg,
      recoveredWeightKg: recoveredKg,
      residueWeightKg: residueKg,
      accountedOutputWeightKg: accountedOutputKg,
      unaccountedBalanceKg,
      sumAllocatedCollectionWeightKg: sumAllocatedWeightKg,
      recoveryPercentage,
      residuePercentage,
      accountedPercentage,
      isMassBalanced,
      isOutputExceedingInput,
      roundingToleranceKg: MASS_BALANCE_TOLERANCE_KG,
      formula:
        'Recovery % = (Recovered Weight / Input Weight) × 100 | Residue % = (Residue Weight / Input Weight) × 100 | Mass Balance: Input Weight = Recovered Weight + Residue Weight',
    },
    processingMethod: batch.processingMethod ?? null,
    reprocessingLineage: {
      replacesBatchId: batch.replacesBatchId ?? null,
      replacesBatchCode: batch.replacesBatchCode ?? null,
      recoveryAuthorizationId: batch.recoveryAuthorizationId ?? null,
      replacementBatchId: batch.replacementBatchId ?? null,
      replacementBatchCode: batch.replacementBatchCode ?? null,
      hasEprCreditIssued: Boolean(batch.hasEprCreditIssued),
    },
    categoryBreakdown,
    linkedCollectionCount: items.length,
    issues,
    recommendations,
    honestyNotice:
      'All recovery and residue percentages are calculated deterministically from recorded batch weights. No unmeasured chemical compositions or environmental impact claims are fabricated.',
  };
}

/**
 * Creates the operational Phase 4 Recycling Agent (`recycling-agent`).
 */
export function createRecyclingAgent({
  geminiClient,
  recyclingContextProvider = defaultRecyclingContextProvider,
} = {}) {
  async function execute({
    user,
    prompt = '',
    batchId = null,
    batchCode = null,
    draftBatch = null,
  }) {
    const context = await recyclingContextProvider.resolveRecyclingContext({
      user,
      batchId,
      batchCode,
      draftBatch,
      prompt,
    });

    const deterministicReport = evaluateRecyclingBatchDeterministically(
      context.targetBatch
    );

    const systemInstruction = `You are the EcoTrack Recycling Agent (${AGENT_IDS.RECYCLING_AGENT}).
Your role is to assist Recyclers and Administrators in analyzing recycling batch mass balance, recovery percentages, residue percentages, and batch documentation readiness.

NON-NEGOTIABLE RULES:
1. Use ONLY the deterministic calculations in DETERMINISTIC_RECYCLING_REPORT (Recovery % = (Recovered / Input) * 100, Residue % = (Residue / Input) * 100, and Input = Recovered + Residue).
2. Never invent material chemical compositions, recovery weights, or environmental impact figures.
3. Never claim to mark a batch as completed or approve/verify a batch; final batch verification is exclusively an independent Administrator action.
4. Return valid JSON matching the required schema (answer, keyPoints, suggestedFollowUps, disclaimer).`;

    const structuredPrompt = `USER QUESTION:
${prompt || 'Analyze this recycling batch mass balance, recovery percentage, residue percentage, and verification readiness.'}

DETERMINISTIC_RECYCLING_REPORT:
${JSON.stringify(deterministicReport, null, 2)}`;

    const rawResult = await geminiClient.generateStructuredResponse({
      prompt: structuredPrompt,
      systemInstruction,
      responseSchema: RECYCLING_RESPONSE_SCHEMA,
    });

    const normalized = validateAndNormalizeAgentResponse(
      rawResult.rawText ?? rawResult.text
    );

    return {
      output: normalized,
      response: normalized,
      recyclingReport: {
        advisoryOnly: true,
        mutationPerformed: false,
        evaluatedAt: new Date().toISOString(),
        ...deterministicReport,
      },
      model: rawResult.model,
      latencyMs: rawResult.latencyMs,
    };
  }

  return {
    id: AGENT_IDS.RECYCLING_AGENT,
    execute,
  };
}
