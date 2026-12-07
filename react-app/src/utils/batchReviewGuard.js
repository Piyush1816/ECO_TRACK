/**
 * Pure safeguards for the Admin Recycling Batch Review workflow.
 * Ensures a batch review modal NEVER silently defaults to REJECTED,
 * and requires an explicit decision, explicit confirmation checkbox,
 * and a >= 5 character reason before submitting a REJECTED decision.
 */

export const BATCH_REVIEW_DECISIONS = Object.freeze({
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

export function getInitialBatchReviewState() {
  return {
    decision: '',
    reason: '',
    confirmRejection: false,
    error: null,
  };
}

export function validateBatchReviewSubmission({
  batch,
  decision,
  reason,
  confirmRejection = false,
}) {
  if (!batch || !batch.id) {
    return {
      ok: false,
      error: 'No recycling batch is selected for review.',
    };
  }

  if (batch.status === 'VERIFIED' || batch.status === 'REJECTED') {
    return {
      ok: false,
      error: `Batch ${batch.batchCode || batch.id} has already been reviewed (${batch.status}) and cannot be modified.`,
    };
  }

  if (
    decision !== BATCH_REVIEW_DECISIONS.VERIFIED &&
    decision !== BATCH_REVIEW_DECISIONS.REJECTED
  ) {
    return {
      ok: false,
      error: 'Please explicitly select a review decision (VERIFIED or REJECTED) before submitting.',
    };
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

  if (decision === BATCH_REVIEW_DECISIONS.VERIFIED) {
    if (batch.status !== 'COMPLETED') {
      return {
        ok: false,
        error: `Only COMPLETED batches can be verified. Current status is ${batch.status}.`,
      };
    }
    if (trimmedReason.length > 0 && trimmedReason.length < 5) {
      return {
        ok: false,
        error: 'Verification reason must be at least 5 characters when provided.',
      };
    }
    return {
      ok: true,
      decision,
      reason: trimmedReason,
    };
  }

  // decision === 'REJECTED'
  if (trimmedReason.length < 5) {
    return {
      ok: false,
      error: 'A rejection reason of at least 5 characters is required.',
    };
  }

  if (confirmRejection !== true) {
    return {
      ok: false,
      error: 'Please check the confirmation box to permanently reject this recycling batch.',
    };
  }

  return {
    ok: true,
    decision,
    reason: trimmedReason,
  };
}
