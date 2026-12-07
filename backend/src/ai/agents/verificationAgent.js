import { Type } from '@google/genai';
import { AGENT_IDS } from '../agentRegistry.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';
import { defaultVerificationContextProvider } from '../context/verificationContextProvider.js';
import { COLLECTION_VERIFICATION_STATUSES, DELIVERY_STATUSES } from '../../utils/constants.js';

export const VERIFICATION_STATUS_CLASSES = Object.freeze({
  READY_FOR_HUMAN_REVIEW: 'READY_FOR_HUMAN_REVIEW',
  NEEDS_MORE_EVIDENCE: 'NEEDS_MORE_EVIDENCE',
  DISCREPANCY_DETECTED: 'DISCREPANCY_DETECTED',
  HIGH_RISK: 'HIGH_RISK',
  ALREADY_VERIFIED: 'ALREADY_VERIFIED',
});

export const VERIFICATION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Fact-based advisory analysis of the collection record, delivery handover, weight comparisons, proof metadata, and whether Admin review is required. Never invent statutory discrepancy tolerances or claim a photograph proves actual weight.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise bullet points summarizing the verification findings.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Advisory reminder that the Verification Agent never approves or rejects collection records, never alters verified weights, and never issues EPR credits.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
};

function round3(value) {
  if (!Number.isFinite(Number(value))) return null;
  return Math.round(Number(value) * 1000) / 1000;
}

function round2(value) {
  if (!Number.isFinite(Number(value))) return null;
  return Math.round(Number(value) * 100) / 100;
}

/**
 * Deterministically evaluates collection evidence, partner-submitted weight,
 * recycler delivery handover, and device items without inventing official statutory
 * tolerances or claiming photo proof proves weight.
 */
export function evaluateCollectionVerificationDeterministically(record) {
  if (!record) {
    return {
      recordFound: false,
      collectionRecordId: null,
      requestCode: null,
      verificationClassification: VERIFICATION_STATUS_CLASSES.NEEDS_MORE_EVIDENCE,
      riskLevel: 'UNKNOWN',
      adminReviewRequired: false,
      weightComparison: null,
      evidenceChecklist: [],
      discrepancies: [],
      suspiciousSignals: [],
      recommendedAction:
        'No matching collection record was found in PostgreSQL. Ensure the pickup has been collected by the assigned partner first.',
      honestyNotice:
        'No collection record exists for the specified query; no weight or evidence evaluation was fabricated.',
    };
  }

  const estimatedKg = record.estimatedWeightKg;
  const collectedKg = record.actualCollectedWeightKg;
  const deliveredKg = record.deliveryRecord?.deliveredWeightKg ?? null;
  const receivedKg = record.deliveryRecord?.receivedWeightKg ?? null;

  const collectedMinusEstimatedKg =
    estimatedKg !== null && collectedKg !== null ? round3(collectedKg - estimatedKg) : null;
  const collectedVsEstimatedPct =
    estimatedKg && estimatedKg > 0 && collectedMinusEstimatedKg !== null
      ? round2((collectedMinusEstimatedKg / estimatedKg) * 100)
      : null;

  const deliveredMinusCollectedKg =
    deliveredKg !== null && collectedKg !== null ? round3(deliveredKg - collectedKg) : null;

  const receivedMinusDeliveredKg =
    receivedKg !== null && deliveredKg !== null ? round3(receivedKg - deliveredKg) : null;
  const receivedVsDeliveredPct =
    deliveredKg && deliveredKg > 0 && receivedMinusDeliveredKg !== null
      ? round2((receivedMinusDeliveredKg / deliveredKg) * 100)
      : null;

  const receivedMinusCollectedKg =
    receivedKg !== null && collectedKg !== null ? round3(receivedKg - collectedKg) : null;

  const weightComparison = {
    estimatedWeightKg: estimatedKg,
    actualCollectedWeightKg: collectedKg,
    partnerDeliveredWeightKg: deliveredKg,
    recyclerReceivedWeightKg: receivedKg,
    collectedMinusEstimatedKg,
    collectedVsEstimatedPct,
    deliveredMinusCollectedKg,
    receivedMinusDeliveredKg,
    receivedVsDeliveredPct,
    receivedMinusCollectedKg,
  };

  const requestedDevices = Array.isArray(record.requestedDeviceItems)
    ? record.requestedDeviceItems
    : [];
  const collectedDevices = Array.isArray(record.collectedDeviceItems)
    ? record.collectedDeviceItems
    : [];

  const requestedTotalQty = requestedDevices.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0),
    0
  );
  const collectedTotalQty = collectedDevices.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0),
    0
  );

  const hasCollectionPhoto = Boolean(
    record.collectionProofPhoto?.hasPhotoBinary || record.collectionProofPhoto?.meta
  );
  const hasDeliveryRecord = Boolean(record.deliveryRecord);
  const hasAcknowledgementRef = Boolean(
    record.deliveryRecord?.acknowledgementRef &&
      record.deliveryRecord.acknowledgementRef.trim().length >= 3
  );
  const hasDeliveryPhoto = Boolean(
    record.deliveryRecord?.hasProofPhotoBinary || record.deliveryRecord?.proofPhotoMeta
  );

  const evidenceChecklist = [
    {
      item: 'Partner Actual Collected Weight Recorded',
      present: collectedKg !== null && collectedKg > 0,
      detail:
        collectedKg !== null ? `${collectedKg} kg recorded on ${record.collectionDate}` : 'Missing',
    },
    {
      item: 'Structured Collected Device Items Logged',
      present: collectedDevices.length > 0,
      detail:
        collectedDevices.length > 0
          ? `${collectedDevices.length} device line(s) (${collectedTotalQty} total unit(s))`
          : 'No structured collected device tags recorded; relies on pickup summary.',
    },
    {
      item: 'Collection Proof Photograph Attached',
      present: hasCollectionPhoto,
      detail: hasCollectionPhoto
        ? `Photo metadata attached (${record.collectionProofPhoto?.meta?.mimeType || 'image'}). Note: A photograph documents visual presence only and does not independently prove scale weight.`
        : 'No collection proof photograph uploaded (optional but recommended for high-variance pickups).',
    },
    {
      item: 'Recycler Delivery & Handover Reference',
      present: hasDeliveryRecord && hasAcknowledgementRef,
      detail: hasDeliveryRecord
        ? `Status: ${record.deliveryRecord.deliveryStatus} | Ref: ${record.deliveryRecord.acknowledgementRef || 'Missing'}`
        : 'Not yet delivered to recycling facility.',
    },
    {
      item: 'Recycler Independent Intake Weight Confirmation',
      present: receivedKg !== null && receivedKg > 0,
      detail:
        receivedKg !== null
          ? `Recycler recorded ${receivedKg} kg received (${record.deliveryRecord.deliveryStatus})`
          : 'Awaiting recycler scale weight confirmation.',
    },
  ];

  const discrepancies = [];
  const suspiciousSignals = [];

  // 1. Check partner-collected vs citizen-estimated weight difference
  if (
    collectedVsEstimatedPct !== null &&
    Math.abs(collectedVsEstimatedPct) >= 35 &&
    Math.abs(collectedMinusEstimatedKg) >= 2
  ) {
    discrepancies.push({
      code: 'ESTIMATED_VS_COLLECTED_VARIANCE',
      severity: Math.abs(collectedVsEstimatedPct) >= 75 ? 'HIGH' : 'MEDIUM',
      description: `Partner collected weight (${collectedKg} kg) differs from citizen estimated weight (${estimatedKg} kg) by ${collectedMinusEstimatedKg > 0 ? '+' : ''}${collectedMinusEstimatedKg} kg (${collectedVsEstimatedPct > 0 ? '+' : ''}${collectedVsEstimatedPct}%).`,
    });
  }

  // 2. Check partner-collected vs partner-delivered weight difference
  if (
    deliveredMinusCollectedKg !== null &&
    Math.abs(deliveredMinusCollectedKg) > 0.05
  ) {
    discrepancies.push({
      code: 'COLLECTED_VS_DELIVERED_MISMATCH',
      severity: Math.abs(deliveredMinusCollectedKg) >= 1.0 ? 'HIGH' : 'MEDIUM',
      description: `Partner delivered weight (${deliveredKg} kg) differs from partner collected weight (${collectedKg} kg) by ${deliveredMinusCollectedKg > 0 ? '+' : ''}${deliveredMinusCollectedKg} kg.`,
    });
  }

  // 3. Check partner-delivered vs recycler-received weight difference (chain-of-custody variance)
  if (
    receivedMinusDeliveredKg !== null &&
    Math.abs(receivedMinusDeliveredKg) > 0.05
  ) {
    const absDiff = Math.abs(receivedMinusDeliveredKg);
    const absPct = Math.abs(receivedVsDeliveredPct || 0);
    const isHigh = absDiff >= 1.5 || absPct >= 10;
    discrepancies.push({
      code: 'DELIVERED_VS_RECEIVED_DISCREPANCY',
      severity: isHigh ? 'HIGH' : 'MEDIUM',
      description: `Recycler received weight (${receivedKg} kg) differs from partner delivered weight (${deliveredKg} kg) by ${receivedMinusDeliveredKg > 0 ? '+' : ''}${receivedMinusDeliveredKg} kg (${receivedVsDeliveredPct > 0 ? '+' : ''}${receivedVsDeliveredPct}%).`,
    });
  }

  // 4. Check device quantity mismatch between requested and collected
  if (
    requestedDevices.length > 0 &&
    collectedDevices.length > 0 &&
    requestedTotalQty !== collectedTotalQty
  ) {
    discrepancies.push({
      code: 'DEVICE_QUANTITY_VARIANCE',
      severity: 'MEDIUM',
      description: `Citizen requested ${requestedTotalQty} total device unit(s), whereas partner recorded ${collectedTotalQty} collected unit(s).`,
    });
  }

  // 5. Check delivery rejection
  if (record.deliveryRecord?.deliveryStatus === DELIVERY_STATUSES.REJECTED) {
    suspiciousSignals.push({
      code: 'RECYCLER_DELIVERY_REJECTED',
      severity: 'HIGH',
      description: `Recycler rejected the incoming delivery${record.deliveryRecord.rejectionReason ? `: ${record.deliveryRecord.rejectionReason}` : '.'}`,
    });
  }

  // 6. Check potential duplicate collection records
  if (
    Array.isArray(record.potentialDuplicateRecords) &&
    record.potentialDuplicateRecords.length > 0
  ) {
    suspiciousSignals.push({
      code: 'POTENTIAL_DUPLICATE_COLLECTION',
      severity: 'HIGH',
      description: `Found ${record.potentialDuplicateRecords.length} other collection record(s) submitted by the same partner for the same citizen on ${record.collectionDate}.`,
    });
  }

  // 7. Missing evidence when significant variance exists
  const hasSignificantVariance = discrepancies.length > 0;
  const missingEvidenceOnVariance =
    hasSignificantVariance && (!hasCollectionPhoto || (hasDeliveryRecord && !hasDeliveryPhoto));

  // Determine overall structured classification
  let verificationClassification = VERIFICATION_STATUS_CLASSES.READY_FOR_HUMAN_REVIEW;
  let riskLevel = 'LOW';
  let adminReviewRequired = true;

  if (
    record.collectionVerificationStatus === COLLECTION_VERIFICATION_STATUSES.VERIFIED &&
    (!record.deliveryRecord ||
      record.deliveryRecord.deliveryStatus === DELIVERY_STATUSES.VERIFIED) &&
    discrepancies.length === 0 &&
    suspiciousSignals.length === 0
  ) {
    verificationClassification = VERIFICATION_STATUS_CLASSES.ALREADY_VERIFIED;
    riskLevel = 'LOW';
    adminReviewRequired = false;
  } else if (
    suspiciousSignals.some((s) => s.severity === 'HIGH') ||
    discrepancies.some((d) => d.severity === 'HIGH')
  ) {
    verificationClassification = VERIFICATION_STATUS_CLASSES.HIGH_RISK;
    riskLevel = 'HIGH';
    adminReviewRequired = true;
  } else if (discrepancies.length > 0) {
    verificationClassification = VERIFICATION_STATUS_CLASSES.DISCREPANCY_DETECTED;
    riskLevel = 'MEDIUM';
    adminReviewRequired = true;
  } else if (
    collectedDevices.length === 0 ||
    missingEvidenceOnVariance ||
    (hasDeliveryRecord && !hasAcknowledgementRef)
  ) {
    verificationClassification = VERIFICATION_STATUS_CLASSES.NEEDS_MORE_EVIDENCE;
    riskLevel = 'MEDIUM';
    adminReviewRequired = true;
  }

  let recommendedAction =
    'Record has consistent weights and handover references; ready for standard Administrator verification review.';
  if (verificationClassification === VERIFICATION_STATUS_CLASSES.ALREADY_VERIFIED) {
    recommendedAction =
      'Collection record is already VERIFIED and consistent across the chain of custody; eligible for recycling batch allocation.';
  } else if (verificationClassification === VERIFICATION_STATUS_CLASSES.HIGH_RISK) {
    recommendedAction =
      'Hold verification approval and perform manual Administrator audit of partner collection notes, recycler intake scale ticket, and duplicate records.';
  } else if (verificationClassification === VERIFICATION_STATUS_CLASSES.DISCREPANCY_DETECTED) {
    recommendedAction =
      'Administrator should inspect the weight variance and device quantity differences before deciding whether to approve or reject the collection record.';
  } else if (verificationClassification === VERIFICATION_STATUS_CLASSES.NEEDS_MORE_EVIDENCE) {
    recommendedAction =
      'Request complete structured device tags, handover acknowledgement reference, or supporting scale documentation before verification.';
  }

  return {
    recordFound: true,
    collectionRecordId: record.collectionRecordId,
    pickupRequestId: record.pickupRequestId,
    requestCode: record.requestCode,
    collectionVerificationStatus: record.collectionVerificationStatus,
    deliveryStatus: record.deliveryRecord?.deliveryStatus ?? 'NOT_DELIVERED_YET',
    verificationClassification,
    riskLevel,
    adminReviewRequired,
    weightComparison,
    deviceComparison: {
      requestedTotalQty,
      collectedTotalQty,
      requestedDeviceItems: requestedDevices,
      collectedDeviceItems: collectedDevices,
    },
    evidenceChecklist,
    discrepancies,
    suspiciousSignals,
    recommendedAction,
    honestyNotice:
      'Weight differences are calculated deterministically from PostgreSQL records. Uploaded photographs document visual presence only and do not independently prove scale weight or material authenticity.',
  };
}

/**
 * Creates the operational Phase 3 Verification Agent (`verification-agent`).
 */
export function createVerificationAgent({
  geminiClient,
  verificationContextProvider = defaultVerificationContextProvider,
} = {}) {
  async function execute({
    user,
    prompt = '',
    collectionRecordId = null,
    pickupId = null,
    requestCode = null,
  }) {
    const context = await verificationContextProvider.resolveVerificationContext({
      user,
      collectionRecordId,
      pickupId,
      requestCode,
      prompt,
    });

    const deterministicReport = evaluateCollectionVerificationDeterministically(
      context.targetRecord
    );

    const systemInstruction = `You are the EcoTrack Verification Agent (${AGENT_IDS.VERIFICATION_AGENT}).
Your role is to assist Administrators, Recyclers, and Collection Partners by analyzing e-waste collection evidence, partner-submitted weights, recycler delivery handover records, and weight discrepancies.

NON-NEGOTIABLE RULES:
1. Use ONLY the deterministic calculations in DETERMINISTIC_VERIFICATION_REPORT. Never invent weights, device counts, or statutory discrepancy tolerances.
2. Never claim that an uploaded photograph proves actual scale weight or material authenticity.
3. You are strictly advisory: never claim to approve or reject a collection record, alter verified weights, or issue EPR credits.
4. Clearly state the classification (${deterministicReport.verificationClassification}) and whether Administrator review is required.
5. Return valid JSON matching the required schema (answer, keyPoints, suggestedFollowUps, disclaimer).`;

    const structuredPrompt = `USER QUESTION:
${prompt || 'Analyze this collection record, delivery handover, and weight discrepancy status.'}

DETERMINISTIC_VERIFICATION_REPORT:
${JSON.stringify(deterministicReport, null, 2)}`;

    const rawResult = await geminiClient.generateStructuredResponse({
      prompt: structuredPrompt,
      systemInstruction,
      responseSchema: VERIFICATION_RESPONSE_SCHEMA,
    });

    const normalized = validateAndNormalizeAgentResponse(
      rawResult.rawText ?? rawResult.text
    );

    return {
      output: normalized,
      response: normalized,
      verificationReport: {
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
    id: AGENT_IDS.VERIFICATION_AGENT,
    execute,
  };
}
