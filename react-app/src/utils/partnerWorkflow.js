/**
 * Canonical Collection Partner workflow stage definitions and pure grouping helpers.
 * Mirrors backend/src/utils/constants.js (PARTNER_WORKFLOW_STAGES / PARTNER_STAGE_STATUSES)
 * so dashboard counters and tab lists always stay synchronized with PostgreSQL state.
 */

export const PARTNER_WORKFLOW_STAGES = Object.freeze({
  NEW_ASSIGNMENTS: 'NEW_ASSIGNMENTS',
  ACTIVE_PICKUP: 'ACTIVE_PICKUP',
  RECYCLER_DELIVERY: 'RECYCLER_DELIVERY',
  DELIVERY_HISTORY: 'DELIVERY_HISTORY',
});

export const PARTNER_STAGE_STATUSES = Object.freeze({
  [PARTNER_WORKFLOW_STAGES.NEW_ASSIGNMENTS]: Object.freeze(['ASSIGNED']),
  [PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP]: Object.freeze([
    'ACCEPTED',
    'PICKUP_IN_PROGRESS',
  ]),
  [PARTNER_WORKFLOW_STAGES.RECYCLER_DELIVERY]: Object.freeze([
    'COLLECTED',
    'DELIVERY_IN_PROGRESS',
    'AWAITING_RECYCLER_VERIFICATION',
  ]),
  [PARTNER_WORKFLOW_STAGES.DELIVERY_HISTORY]: Object.freeze([
    'DELIVERED',
    'RECYCLED',
    'CANCELLED',
  ]),
});

const ACCEPTED_OR_BEYOND_SET = new Set([
  'ACCEPTED',
  'PICKUP_IN_PROGRESS',
  'COLLECTED',
  'DELIVERY_IN_PROGRESS',
  'AWAITING_RECYCLER_VERIFICATION',
  'DELIVERED',
  'RECYCLED',
]);

/**
 * Returns true once a pickup assignment has been accepted (or progressed beyond acceptance),
 * including legacy Stage 5 rows carrying status='ASSIGNED' with partnerAcceptedAt set.
 */
export function isPickupAccepted(pickup) {
  if (!pickup || typeof pickup !== 'object') return false;
  return Boolean(
    pickup.isAccepted ||
      pickup.partnerAcceptedAt ||
      ACCEPTED_OR_BEYOND_SET.has(pickup.status)
  );
}

/**
 * Classifies a partner pickup into one of the 4 canonical partner dashboard stages.
 * Prefers backend-computed workflowStage when valid, with identical deterministic fallback.
 */
export function classifyPartnerPickupStage(pickup) {
  if (!pickup || typeof pickup !== 'object') return null;

  if (
    pickup.workflowStage &&
    Object.values(PARTNER_WORKFLOW_STAGES).includes(pickup.workflowStage)
  ) {
    // Defensive guard: never allow an accepted pickup to remain in NEW_ASSIGNMENTS
    if (
      pickup.workflowStage === PARTNER_WORKFLOW_STAGES.NEW_ASSIGNMENTS &&
      isPickupAccepted(pickup)
    ) {
      return PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP;
    }
    return pickup.workflowStage;
  }

  const status = pickup.status;
  if (status === 'ASSIGNED') {
    return isPickupAccepted(pickup)
      ? PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP
      : PARTNER_WORKFLOW_STAGES.NEW_ASSIGNMENTS;
  }

  if (PARTNER_STAGE_STATUSES[PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP].includes(status)) {
    return PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP;
  }
  if (PARTNER_STAGE_STATUSES[PARTNER_WORKFLOW_STAGES.RECYCLER_DELIVERY].includes(status)) {
    return PARTNER_WORKFLOW_STAGES.RECYCLER_DELIVERY;
  }
  if (PARTNER_STAGE_STATUSES[PARTNER_WORKFLOW_STAGES.DELIVERY_HISTORY].includes(status)) {
    return PARTNER_WORKFLOW_STAGES.DELIVERY_HISTORY;
  }
  return null;
}

/**
 * Groups partner pickups deterministically into the 4 operational dashboard buckets.
 */
export function groupPartnerPickups(pickups = []) {
  const grouped = {
    newAssignments: [],
    activePickup: [],
    recyclerDelivery: [],
    history: [],
  };

  if (!Array.isArray(pickups)) {
    return grouped;
  }

  for (const pickup of pickups) {
    const stage = classifyPartnerPickupStage(pickup);
    if (stage === PARTNER_WORKFLOW_STAGES.NEW_ASSIGNMENTS) {
      grouped.newAssignments.push(pickup);
    } else if (stage === PARTNER_WORKFLOW_STAGES.ACTIVE_PICKUP) {
      grouped.activePickup.push(pickup);
    } else if (stage === PARTNER_WORKFLOW_STAGES.RECYCLER_DELIVERY) {
      grouped.recyclerDelivery.push(pickup);
    } else if (stage === PARTNER_WORKFLOW_STAGES.DELIVERY_HISTORY) {
      grouped.history.push(pickup);
    }
  }

  return grouped;
}

/**
 * Replaces an updated pickup returned by the backend in-place (or prepends if not present)
 * so UI lists and counts reflect the authoritative server transition immediately.
 */
export function upsertPartnerPickup(pickups = [], updatedPickup) {
  if (!updatedPickup || !updatedPickup.id) {
    return Array.isArray(pickups) ? pickups : [];
  }
  const list = Array.isArray(pickups) ? pickups : [];
  let replaced = false;
  const next = list.map((item) => {
    if (item.id === updatedPickup.id) {
      replaced = true;
      return updatedPickup;
    }
    return item;
  });
  return replaced ? next : [updatedPickup, ...next];
}

/**
 * Removes a pickup from the partner's local list (e.g., after rejection/reassignment).
 */
export function removePartnerPickup(pickups = [], pickupId) {
  if (!pickupId || !Array.isArray(pickups)) return Array.isArray(pickups) ? pickups : [];
  return pickups.filter((item) => item.id !== pickupId);
}
