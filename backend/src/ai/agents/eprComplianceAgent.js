import { Type } from '@google/genai';
import { AGENT_IDS } from '../agentRegistry.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';
import { defaultEprContextProvider } from '../context/eprContextProvider.js';
import {
  COLLECTION_VERIFICATION_STATUSES,
  DELIVERY_STATUSES,
  RECYCLING_BATCH_STATUSES,
  EPR_ENTRY_TYPES,
} from '../../utils/constants.js';

export const EPR_ELIGIBILITY_DECISIONS = Object.freeze({
  ELIGIBLE_FOR_ADMIN_ISSUANCE: 'ELIGIBLE_FOR_ADMIN_ISSUANCE',
  ALREADY_ISSUED: 'ALREADY_ISSUED',
  INELIGIBLE_BATCH_NOT_VERIFIED: 'INELIGIBLE_BATCH_NOT_VERIFIED',
  INELIGIBLE_UNVERIFIED_COLLECTIONS: 'INELIGIBLE_UNVERIFIED_COLLECTIONS',
  INELIGIBLE_REPLACEMENT_CONFLICT: 'INELIGIBLE_REPLACEMENT_CONFLICT',
  NEEDS_DOCUMENTATION: 'NEEDS_DOCUMENTATION',
});

export const EPR_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Fact-based advisory audit of the recycling batch EPR credit eligibility, verified recycled weight basis, proposed credit calculation preview, missing documentation, and replacement lineage. Never invent statutory EPR regulations or claim credits were issued.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise bullet points summarizing the EPR compliance findings.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Advisory reminder that the EPR Compliance Agent never issues EPR credits or alters the immutable epr_ledger; all EPR credit issuance requires explicit Administrator approval.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
};

function roundWeight(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.round(value * 1000) / 1000;
}

function roundCredits(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.round(value * 10000) / 10000;
}

/**
 * Pure deterministic EPR credit eligibility and compliance evaluation.
 * Never issues credits, never mutates database state, and never invents
 * statutory rates or legal advice.
 */
export function evaluateEprComplianceDeterministically(batchContext) {
  if (!batchContext) {
    return {
      found: false,
      eligibilityDecision: EPR_ELIGIBILITY_DECISIONS.NEEDS_DOCUMENTATION,
      isEligibleForIssuance: false,
      verifiedWeightBasis: null,
      proposedCreditPreview: null,
      existingLedgerSummary: null,
      replacementAudit: { isReplacementBatch: false },
      missingDocumentation: ['Target recycling batch record was not found in PostgreSQL.'],
      riskIndicators: [],
      auditSummary: 'No recycling batch was found to evaluate for EPR credit eligibility.',
      recommendedAdminAction:
        'Select an existing VERIFIED recycling batch to run an EPR compliance audit.',
      requiresHumanIssuance: true,
    };
  }

  const items = Array.isArray(batchContext.items) ? batchContext.items : [];
  const ledgerEntries = Array.isArray(batchContext.ledgerEntries)
    ? batchContext.ledgerEntries
    : [];
  const replacedLedgerEntries = Array.isArray(batchContext.replacedBatchLedgerEntries)
    ? batchContext.replacedBatchLedgerEntries
    : [];

  const creditIssuedEntry =
    ledgerEntries.find((entry) => entry.entryType === EPR_ENTRY_TYPES.CREDIT_ISSUED) || null;
  const netIssuedCredits =
    roundCredits(
      ledgerEntries.reduce(
        (sum, entry) =>
          sum +
          (typeof entry.signedCreditEffect === 'number'
            ? entry.signedCreditEffect
            : entry.entryType === EPR_ENTRY_TYPES.REVERSAL
            ? -(Number(entry.creditAmount) || 0)
            : Number(entry.creditAmount) || 0),
        0
      )
    ) || 0;

  const replacedBatchHadCreditIssued = replacedLedgerEntries.some(
    (entry) => entry.entryType === EPR_ENTRY_TYPES.CREDIT_ISSUED
  );
  const replacedBatchNetCredits =
    roundCredits(
      replacedLedgerEntries.reduce(
        (sum, entry) =>
          sum +
          (typeof entry.signedCreditEffect === 'number'
            ? entry.signedCreditEffect
            : entry.entryType === EPR_ENTRY_TYPES.REVERSAL
            ? -(Number(entry.creditAmount) || 0)
            : Number(entry.creditAmount) || 0),
        0
      )
    ) || 0;

  const totalVerifiedCollectedWeightKg = roundWeight(
    items.reduce(
      (sum, item) =>
        sum + (typeof item.verifiedWeightKg === 'number' ? item.verifiedWeightKg : 0),
      0
    )
  );
  const inputWeightKg = roundWeight(batchContext.inputWeightKg);
  const recoveredWeightKg = roundWeight(batchContext.recoveredWeightKg);
  const residueWeightKg = roundWeight(batchContext.residueWeightKg);

  // Verified recycled weight basis in eprService.createEprLedgerEntry is batch.recovered_weight_kg
  const verifiedRecycledWeightBasisKg = recoveredWeightKg;

  const unverifiedCollections = items.filter(
    (item) => item.collectionVerificationStatus !== COLLECTION_VERIFICATION_STATUSES.VERIFIED
  );
  const unconfirmedDeliveries = items.filter(
    (item) => item.deliveryStatus && item.deliveryStatus !== DELIVERY_STATUSES.VERIFIED
  );
  const collectionsMissingProof = items.filter((item) => !item.hasCollectionProof);
  const deliveriesMissingProof = items.filter((item) => !item.hasDeliveryProof);

  const missingDocumentation = [];
  const riskIndicators = [];

  if (items.length === 0) {
    missingDocumentation.push('No linked collection records found in recycling_batch_items.');
  }
  if (unverifiedCollections.length > 0) {
    missingDocumentation.push(
      `${unverifiedCollections.length} linked collection record(s) do not have VERIFIED status.`
    );
  }
  if (unconfirmedDeliveries.length > 0) {
    missingDocumentation.push(
      `${unconfirmedDeliveries.length} linked delivery record(s) do not have VERIFIED status.`
    );
  }
  if (collectionsMissingProof.length > 0) {
    missingDocumentation.push(
      `${collectionsMissingProof.length} linked collection record(s) have no attached collection proof photograph.`
    );
  }
  if (deliveriesMissingProof.length > 0) {
    missingDocumentation.push(
      `${deliveriesMissingProof.length} linked delivery record(s) are missing handover acknowledgement reference or proof photo.`
    );
  }
  if (!batchContext.processingNotes || String(batchContext.processingNotes).trim().length === 0) {
    missingDocumentation.push('Recycler processing method / notes were not recorded on the batch.');
  }
  if (
    batchContext.batchStatus === RECYCLING_BATCH_STATUSES.VERIFIED &&
    !batchContext.verifiedBy
  ) {
    missingDocumentation.push('Administrator verification metadata (verifiedBy) is incomplete.');
  }

  // Mass balance check on the batch
  let massBalanceDiscrepancyKg = null;
  if (inputWeightKg !== null && recoveredWeightKg !== null && residueWeightKg !== null) {
    massBalanceDiscrepancyKg = roundWeight(
      Math.abs(inputWeightKg - (recoveredWeightKg + residueWeightKg))
    );
    if (massBalanceDiscrepancyKg > 0.001) {
      riskIndicators.push({
        code: 'BATCH_MASS_BALANCE_MISMATCH',
        severity: 'CRITICAL',
        detail: `Batch input weight (${inputWeightKg} kg) does not equal recovered (${recoveredWeightKg} kg) + residue (${residueWeightKg} kg).`,
      });
    }
  } else if (
    batchContext.batchStatus === RECYCLING_BATCH_STATUSES.COMPLETED ||
    batchContext.batchStatus === RECYCLING_BATCH_STATUSES.VERIFIED
  ) {
    missingDocumentation.push(
      'Recovered weight or residue weight is missing from the completed/verified batch.'
    );
  }

  // Input weight vs linked verified collection weight check
  if (inputWeightKg !== null && totalVerifiedCollectedWeightKg !== null && items.length > 0) {
    const inputDiff = roundWeight(Math.abs(inputWeightKg - totalVerifiedCollectedWeightKg));
    if (inputDiff > 0.001) {
      riskIndicators.push({
        code: 'INPUT_VS_VERIFIED_COLLECTION_MISMATCH',
        severity: 'HIGH',
        detail: `Batch input weight (${inputWeightKg} kg) differs from sum of linked verified collection weights (${totalVerifiedCollectedWeightKg} kg) by ${inputDiff} kg.`,
      });
    }
  }

  // Replacement batch checks
  if (batchContext.replacesBatchId) {
    if (!batchContext.recoveryAuthorizationId) {
      riskIndicators.push({
        code: 'UNLINKED_RECOVERY_AUTHORIZATION',
        severity: 'HIGH',
        detail: `Batch replaces ${batchContext.replacesBatchCode || batchContext.replacesBatchId} without a linked recovery authorization ID.`,
      });
    }
    if (
      batchContext.replacesBatchStatus &&
      batchContext.replacesBatchStatus !== RECYCLING_BATCH_STATUSES.REJECTED
    ) {
      riskIndicators.push({
        code: 'REPLACED_BATCH_NOT_REJECTED',
        severity: 'CRITICAL',
        detail: `Replaced batch ${batchContext.replacesBatchCode || batchContext.replacesBatchId} currently has status ${batchContext.replacesBatchStatus} instead of REJECTED.`,
      });
    }
    if (replacedLedgerEntries.length > 0 || replacedBatchHadCreditIssued) {
      riskIndicators.push({
        code: 'REPLACED_BATCH_HAS_EPR_LEDGER_ENTRIES',
        severity: 'CRITICAL',
        detail: `Original batch ${batchContext.replacesBatchCode || batchContext.replacesBatchId} already has ${replacedLedgerEntries.length} EPR ledger entry/entries (net credits: ${replacedBatchNetCredits}). EcoTrack blocks credit issuance on replacement batches if the original batch has ledger entries.`,
      });
    }
  }

  // Category breakdown for EPR visibility
  const categoryMap = new Map();
  for (const item of items) {
    const cat = item.ewasteCategory || 'UNSPECIFIED';
    const current = categoryMap.get(cat) || {
      category: cat,
      itemCount: 0,
      verifiedWeightKg: 0,
    };
    current.itemCount += 1;
    current.verifiedWeightKg = roundWeight(
      current.verifiedWeightKg +
        (typeof item.verifiedWeightKg === 'number' ? item.verifiedWeightKg : 0)
    );
    categoryMap.set(cat, current);
  }

  // Proposed credit calculation preview (advisory only; admin provides explicit creditAmount & conversionBasis)
  const conversionFactor =
    typeof batchContext.proposedConversionFactor === 'number' &&
    batchContext.proposedConversionFactor > 0
      ? batchContext.proposedConversionFactor
      : 1.0;

  const isDefaultReferenceFactor = !(
    typeof batchContext.proposedConversionFactor === 'number' &&
    batchContext.proposedConversionFactor > 0
  );

  const proposedCreditAmount =
    typeof verifiedRecycledWeightBasisKg === 'number' && verifiedRecycledWeightBasisKg > 0
      ? roundCredits(verifiedRecycledWeightBasisKg * conversionFactor)
      : null;

  const proposedConversionBasisText =
    batchContext.proposedConversionBasis ||
    (isDefaultReferenceFactor
      ? '1.0000 EPR credit per 1.000 kg of verified recovered material weight (1:1 reference preview; Administrator must confirm exact creditAmount and conversionBasis upon issuance)'
      : `Admin-configured conversion factor of ${conversionFactor} credit(s) per 1.000 kg of verified recovered material weight`);

  // Determine eligibility classification
  let eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.ELIGIBLE_FOR_ADMIN_ISSUANCE;
  let isEligibleForIssuance = false;

  if (creditIssuedEntry) {
    eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.ALREADY_ISSUED;
    isEligibleForIssuance = false;
  } else if (batchContext.batchStatus !== RECYCLING_BATCH_STATUSES.VERIFIED) {
    eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.INELIGIBLE_BATCH_NOT_VERIFIED;
    isEligibleForIssuance = false;
  } else if (
    unverifiedCollections.length > 0 ||
    unconfirmedDeliveries.length > 0 ||
    items.length === 0
  ) {
    eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.INELIGIBLE_UNVERIFIED_COLLECTIONS;
    isEligibleForIssuance = false;
  } else if (
    riskIndicators.some((r) =>
      [
        'REPLACED_BATCH_NOT_REJECTED',
        'REPLACED_BATCH_HAS_EPR_LEDGER_ENTRIES',
        'BATCH_MASS_BALANCE_MISMATCH',
      ].includes(r.code)
    )
  ) {
    eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.INELIGIBLE_REPLACEMENT_CONFLICT;
    isEligibleForIssuance = false;
  } else if (
    typeof verifiedRecycledWeightBasisKg !== 'number' ||
    verifiedRecycledWeightBasisKg <= 0
  ) {
    eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.NEEDS_DOCUMENTATION;
    isEligibleForIssuance = false;
  } else {
    eligibilityDecision = EPR_ELIGIBILITY_DECISIONS.ELIGIBLE_FOR_ADMIN_ISSUANCE;
    isEligibleForIssuance = true;
  }

  let auditSummary;
  let recommendedAdminAction;

  switch (eligibilityDecision) {
    case EPR_ELIGIBILITY_DECISIONS.ALREADY_ISSUED:
      auditSummary = `EPR credits have already been issued for batch ${batchContext.batchCode} under ledger entry ${creditIssuedEntry.entryCode} (${creditIssuedEntry.creditAmount} credits; net ledger balance: ${netIssuedCredits} credits). Duplicate CREDIT_ISSUED entries are blocked by database constraints.`;
      recommendedAdminAction =
        'No primary credit issuance needed. Use ADJUSTMENT or REVERSAL ledger entries only if a verified correction is required.';
      break;
    case EPR_ELIGIBILITY_DECISIONS.INELIGIBLE_BATCH_NOT_VERIFIED:
      auditSummary = `Batch ${batchContext.batchCode} currently has status ${batchContext.batchStatus}. EcoTrack requires a batch to reach VERIFIED status before EPR credits can be issued.`;
      recommendedAdminAction =
        batchContext.batchStatus === RECYCLING_BATCH_STATUSES.COMPLETED
          ? 'Review and verify the completed recycling batch first, then proceed to EPR credit issuance.'
          : 'Wait for the recycler to complete batch processing and submit it for Admin verification.';
      break;
    case EPR_ELIGIBILITY_DECISIONS.INELIGIBLE_UNVERIFIED_COLLECTIONS:
      auditSummary = `Batch ${batchContext.batchCode} has ${unverifiedCollections.length} unverified collection(s) or ${unconfirmedDeliveries.length} unverified delivery record(s). All underlying chain-of-custody records must be verified.`;
      recommendedAdminAction =
        'Audit and verify all linked collection and delivery records before issuing EPR credits.';
      break;
    case EPR_ELIGIBILITY_DECISIONS.INELIGIBLE_REPLACEMENT_CONFLICT:
      auditSummary = `Batch ${batchContext.batchCode} has a critical replacement-batch or mass-balance conflict (${riskIndicators.map((r) => r.code).join(', ')}).`;
      recommendedAdminAction =
        'Resolve replacement-batch lineage or mass-balance conflict before issuing credits.';
      break;
    case EPR_ELIGIBILITY_DECISIONS.NEEDS_DOCUMENTATION:
      auditSummary = `Batch ${batchContext.batchCode} is missing required weight basis or chain-of-custody documentation.`;
      recommendedAdminAction =
        'Complete missing batch documentation and weight verification before issuing EPR credits.';
      break;
    default:
      auditSummary = `Batch ${batchContext.batchCode} is VERIFIED with ${verifiedRecycledWeightBasisKg} kg of recovered material (${batchContext.recoveryPercentage}% recovery rate across ${items.length} verified collection record(s)) and no existing CREDIT_ISSUED entry. It is eligible for Administrator EPR credit issuance.`;
      recommendedAdminAction = `Proceed with Admin EPR credit issuance using verified recycled weight basis ${verifiedRecycledWeightBasisKg} kg (reference preview: ${proposedCreditAmount} credits).`;
      break;
  }

  return {
    found: true,
    batchId: batchContext.batchId,
    batchCode: batchContext.batchCode,
    batchStatus: batchContext.batchStatus,
    recyclerName: batchContext.recyclerName,
    beneficiaryOrganization: batchContext.recyclerOrganization || batchContext.recyclerName,
    eligibilityDecision,
    isEligibleForIssuance,
    verifiedWeightBasis: {
      verifiedRecycledWeightKg: verifiedRecycledWeightBasisKg,
      inputWeightKg,
      residueWeightKg,
      recoveryPercentage: batchContext.recoveryPercentage,
      totalVerifiedCollectedWeightKg,
      linkedCollectionCount: items.length,
      categoryBreakdown: Array.from(categoryMap.values()),
    },
    proposedCreditPreview: {
      verifiedRecycledWeightKg: verifiedRecycledWeightBasisKg,
      conversionFactorUsed: conversionFactor,
      isDefaultReferenceFactor,
      proposedCreditAmount,
      proposedConversionBasis: proposedConversionBasisText,
      beneficiaryOrganization: batchContext.recyclerOrganization || batchContext.recyclerName,
      advisoryNotice:
        'Advisory calculation preview only. EcoTrack requires an Administrator to explicitly confirm creditAmount and conversionBasis when recording an immutable CREDIT_ISSUED entry.',
    },
    existingLedgerSummary: {
      hasPrimaryCreditIssued: Boolean(creditIssuedEntry),
      primaryCreditEntryCode: creditIssuedEntry ? creditIssuedEntry.entryCode : null,
      primaryCreditAmount: creditIssuedEntry ? creditIssuedEntry.creditAmount : null,
      netCreditBalance: netIssuedCredits,
      entryCount: ledgerEntries.length,
      entries: ledgerEntries,
    },
    replacementAudit: batchContext.replacesBatchId
      ? {
          isReplacementBatch: true,
          replacesBatchId: batchContext.replacesBatchId,
          replacesBatchCode: batchContext.replacesBatchCode,
          replacesBatchStatus: batchContext.replacesBatchStatus,
          recoveryAuthorizationId: batchContext.recoveryAuthorizationId,
          recoveryAuthorizationNotes: batchContext.recoveryAuthorizationNotes,
          replacedBatchHadCreditIssued,
          replacedBatchNetCredits,
        }
      : {
          isReplacementBatch: false,
        },
    missingDocumentation,
    riskIndicators,
    auditSummary,
    recommendedAdminAction,
    requiresHumanIssuance: true,
  };
}

export function createEprComplianceAgent({
  geminiClient,
  eprContextProvider = defaultEprContextProvider,
} = {}) {
  async function execute({
    user,
    prompt = '',
    batchId = null,
    batchCode = null,
    proposedConversionFactor = null,
    proposedConversionBasis = null,
  }) {
    const context = await eprContextProvider.resolveEprContext({
      user,
      batchId,
      batchCode,
      proposedConversionFactor,
      proposedConversionBasis,
      prompt,
    });

    const deterministicReport = evaluateEprComplianceDeterministically(
      context?.batchContext || null
    );

    const systemInstruction = `You are the EcoTrack EPR Compliance Agent (${AGENT_IDS.EPR_COMPLIANCE_AGENT}).
Your role is to audit verified recycling batches for Extended Producer Responsibility (EPR) credit eligibility, verified recycled weight basis, replacement-batch lineage, and immutable ledger history.

NON-NEGOTIABLE RULES:
1. Use ONLY the deterministic findings in DETERMINISTIC_EPR_COMPLIANCE_REPORT.
2. Never claim that you have issued EPR credits or altered the epr_ledger.
3. Never invent statutory EPR regulations, legal citations, or conversion factors.
4. Clearly report the eligibilityDecision (${deterministicReport.eligibilityDecision}), verifiedRecycledWeightKg, and proposedCreditAmount preview.
5. Return valid JSON matching the required schema (answer, keyPoints, suggestedFollowUps, disclaimer).`;

    const structuredPrompt = `USER QUESTION:
${prompt || 'Audit this recycling batch for EPR credit compliance and eligibility.'}

DETERMINISTIC_EPR_COMPLIANCE_REPORT:
${JSON.stringify(deterministicReport, null, 2)}`;

    const rawResult = await geminiClient.generateStructuredResponse({
      prompt: structuredPrompt,
      systemInstruction,
      responseSchema: EPR_RESPONSE_SCHEMA,
    });

    const normalized = validateAndNormalizeAgentResponse(
      rawResult.rawText ?? rawResult.text
    );

    return {
      output: normalized,
      response: normalized,
      eprComplianceReport: {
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
    id: AGENT_IDS.EPR_COMPLIANCE_AGENT,
    execute,
  };
}
