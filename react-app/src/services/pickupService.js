import { apiGet, apiPost, apiPatch } from '../lib/apiClient';

/**
 * Stage 4 & 9 Citizen Pickup Request & Tracking APIs (/api/v1/pickups/*)
 */

export function listMyPickups(
  { page = 1, limit = 10, status = '', categoryId = '', categoryCode = '', search = '' } = {},
  { signal } = {}
) {
  return apiGet('/pickups/my', {
    query: { page, limit, status, categoryId, categoryCode, search },
    signal,
  });
}

export function createPickupRequest({
  categoryId,
  categoryCode,
  deviceItems,
  itemsSummary,
  estimatedWeightKg,
  preferredPickupDate,
  pickupAddress,
  pickupLatitude,
  pickupLongitude,
  serviceArea,
  notes,
}) {
  const payload = {
    estimatedWeightKg: Number(estimatedWeightKg),
    preferredPickupDate,
    pickupAddress: pickupAddress.trim(),
  };
  if (Array.isArray(deviceItems)) {
    payload.deviceItems = deviceItems.map((item) => ({
      name: String(item.name).trim(),
      quantity: Number(item.quantity),
    }));
  } else if (typeof itemsSummary === 'string') {
    payload.itemsSummary = itemsSummary.trim();
  }
  if (categoryId) {
    payload.categoryId = categoryId;
  } else if (categoryCode) {
    payload.categoryCode = categoryCode;
  }
  if (
    pickupLatitude !== '' &&
    pickupLatitude !== null &&
    pickupLatitude !== undefined &&
    pickupLongitude !== '' &&
    pickupLongitude !== null &&
    pickupLongitude !== undefined
  ) {
    payload.pickupLatitude = Number(pickupLatitude);
    payload.pickupLongitude = Number(pickupLongitude);
  }
  if (serviceArea && serviceArea.trim()) {
    payload.serviceArea = serviceArea.trim();
  }
  if (notes !== undefined && notes !== null && notes.trim() !== '') {
    payload.notes = notes.trim();
  }
  return apiPost('/pickups', payload);
}

export function getMyPickupById(pickupId, { signal } = {}) {
  return apiGet(`/pickups/${encodeURIComponent(pickupId)}`, { signal });
}

export function getMyPickupTimeline(pickupId, { signal } = {}) {
  return apiGet(`/pickups/${encodeURIComponent(pickupId)}/timeline`, { signal });
}

export function updateMyPickup(pickupId, updates) {
  const payload = {};
  if (updates.categoryId) payload.categoryId = updates.categoryId;
  if (updates.categoryCode) payload.categoryCode = updates.categoryCode;
  if (Array.isArray(updates.deviceItems)) {
    payload.deviceItems = updates.deviceItems.map((item) => ({
      name: String(item.name).trim(),
      quantity: Number(item.quantity),
    }));
  } else if (updates.itemsSummary !== undefined) {
    payload.itemsSummary = updates.itemsSummary.trim();
  }
  if (updates.estimatedWeightKg !== undefined) {
    payload.estimatedWeightKg = Number(updates.estimatedWeightKg);
  }
  if (updates.preferredPickupDate !== undefined) {
    payload.preferredPickupDate = updates.preferredPickupDate;
  }
  if (updates.pickupAddress !== undefined) {
    payload.pickupAddress = updates.pickupAddress.trim();
  }
  if (updates.serviceArea !== undefined) {
    payload.serviceArea =
      updates.serviceArea === null || updates.serviceArea.trim() === ''
        ? null
        : updates.serviceArea.trim();
  }
  if (updates.notes !== undefined) {
    payload.notes =
      updates.notes === null || updates.notes.trim() === ''
        ? null
        : updates.notes.trim();
  }
  return apiPatch(`/pickups/${encodeURIComponent(pickupId)}`, payload);
}

export function cancelMyPickup(pickupId, reason = '') {
  const payload = reason && reason.trim() ? { reason: reason.trim() } : {};
  return apiPatch(`/pickups/${encodeURIComponent(pickupId)}/cancel`, payload);
}

/**
 * Derives live summary counts from actual backend pickup records returned by PostgreSQL.
 */
export function calculateCitizenMetrics(pickups = [], totalItemsOverride = null) {
  const activeStatuses = new Set([
    'PENDING',
    'UNASSIGNED',
    'REASSIGNMENT_REQUIRED',
    'ASSIGNED',
    'ACCEPTED',
    'PICKUP_IN_PROGRESS',
    'COLLECTED',
    'DELIVERY_IN_PROGRESS',
    'AWAITING_RECYCLER_VERIFICATION',
  ]);
  const pendingStatuses = new Set([
    'PENDING',
    'UNASSIGNED',
    'REASSIGNMENT_REQUIRED',
    'ASSIGNED',
  ]);
  const completedStatuses = new Set(['DELIVERED', 'RECYCLED']);

  const totalRequests =
    typeof totalItemsOverride === 'number' ? totalItemsOverride : pickups.length;
  const activeRequests = pickups.filter((p) => activeStatuses.has(p.status)).length;
  const pendingRequests = pickups.filter((p) => pendingStatuses.has(p.status)).length;
  const completedRequests = pickups.filter((p) => completedStatuses.has(p.status)).length;

  const totalVerifiedWeight = pickups.reduce((sum, p) => {
    if (
      p.collectionRecord &&
      p.collectionRecord.verificationStatus === 'VERIFIED' &&
      typeof p.collectionRecord.actualWeightKg === 'number'
    ) {
      return sum + p.collectionRecord.actualWeightKg;
    }
    return sum;
  }, 0);

  return {
    totalRequests,
    activeRequests,
    pendingRequests,
    completedRequests,
    totalVerifiedWeight: Number(totalVerifiedWeight.toFixed(2)),
  };
}
