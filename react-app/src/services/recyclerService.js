import { apiGet, apiPost, apiPatch } from '../lib/apiClient';

/**
 * Stage 6 & 9 Recycling Delivery Verification & Batch APIs (/api/v1/recycling/*)
 */

export function getRecyclerFacilityProfile({ signal } = {}) {
  return apiGet('/recycling/profile/facility', { signal });
}

export function updateRecyclerFacilityProfile({
  fullName,
  phone,
  facilityName,
  facilityAddress,
  serviceArea,
  latitude,
  longitude,
}) {
  const payload = {};
  if (fullName !== undefined) payload.fullName = fullName.trim();
  if (phone !== undefined) payload.phone = phone === null ? null : phone.trim() || null;
  if (facilityName !== undefined) payload.facilityName = facilityName.trim();
  if (facilityAddress !== undefined) {
    payload.facilityAddress =
      facilityAddress === null ? null : facilityAddress.trim() || null;
  }
  if (serviceArea !== undefined) {
    payload.serviceArea = serviceArea === null ? null : serviceArea.trim() || null;
  }
  if (latitude !== undefined || longitude !== undefined) {
    if (
      (latitude === null || latitude === '') &&
      (longitude === null || longitude === '')
    ) {
      payload.latitude = null;
      payload.longitude = null;
    } else if (latitude !== '' && longitude !== '') {
      payload.latitude = Number(latitude);
      payload.longitude = Number(longitude);
    }
  }
  return apiPatch('/recycling/profile/facility', payload);
}

export function listIncomingDeliveries(
  { page = 1, limit = 20, status = '' } = {},
  { signal } = {}
) {
  return apiGet('/recycling/deliveries', {
    query: { page, limit, status },
    signal,
  });
}

export function getIncomingDeliveryById(deliveryId, { signal } = {}) {
  return apiGet(`/recycling/deliveries/${encodeURIComponent(deliveryId)}`, { signal });
}

export function verifyIncomingDelivery(
  deliveryId,
  { decision, receivedWeightKg, receiptNotes, rejectionReason }
) {
  const payload = { decision };
  if (receivedWeightKg !== '' && receivedWeightKg !== undefined && receivedWeightKg !== null) {
    payload.receivedWeightKg = Number(receivedWeightKg);
  }
  if (receiptNotes !== undefined && receiptNotes !== null && receiptNotes.trim() !== '') {
    payload.receiptNotes = receiptNotes.trim();
  }
  if (rejectionReason !== undefined && rejectionReason !== null && rejectionReason.trim() !== '') {
    payload.rejectionReason = rejectionReason.trim();
  }
  return apiPatch(`/recycling/deliveries/${encodeURIComponent(deliveryId)}/verify`, payload);
}

export function listEligibleVerifiedCollections(
  { page = 1, limit = 50 } = {},
  { signal } = {}
) {
  return apiGet('/recycling/eligible-collections', {
    query: { page, limit },
    signal,
  });
}

export function listRecyclingBatches(
  { page = 1, limit = 10, status = '', date = '', dateFrom = '', dateTo = '' } = {},
  { signal } = {}
) {
  return apiGet('/recycling/batches', {
    query: { page, limit, status, date, dateFrom, dateTo },
    signal,
  });
}

export function getRecyclingBatchById(batchId, { signal } = {}) {
  return apiGet(`/recycling/batches/${encodeURIComponent(batchId)}`, { signal });
}

export function createRecyclingBatch({
  batchCode,
  collectionRecordIds,
  totalInputWeightKg,
  recoveredWeightKg,
  residueWeightKg,
  processingMethod,
  notes,
}) {
  const payload = {
    collectionRecordIds,
  };
  if (batchCode && batchCode.trim()) payload.batchCode = batchCode.trim().toUpperCase();
  if (totalInputWeightKg !== '' && totalInputWeightKg !== undefined && totalInputWeightKg !== null) {
    payload.totalInputWeightKg = Number(totalInputWeightKg);
  }
  if (recoveredWeightKg !== '' && recoveredWeightKg !== undefined && recoveredWeightKg !== null) {
    payload.recoveredWeightKg = Number(recoveredWeightKg);
  }
  if (residueWeightKg !== '' && residueWeightKg !== undefined && residueWeightKg !== null) {
    payload.residueWeightKg = Number(residueWeightKg);
  }
  if (processingMethod && processingMethod.trim()) {
    payload.processingMethod = processingMethod.trim();
  }
  if (notes && notes.trim()) {
    payload.notes = notes.trim();
  }
  return apiPost('/recycling/batches', payload);
}

export function updateRecyclingBatch(batchId, updates) {
  const payload = {};
  if (updates.status) payload.status = updates.status;
  if (updates.recoveredWeightKg !== '' && updates.recoveredWeightKg !== undefined) {
    payload.recoveredWeightKg = Number(updates.recoveredWeightKg);
  }
  if (updates.residueWeightKg !== '' && updates.residueWeightKg !== undefined) {
    payload.residueWeightKg = Number(updates.residueWeightKg);
  }
  if (updates.processingMethod !== undefined) {
    payload.processingMethod =
      updates.processingMethod === null || updates.processingMethod.trim() === ''
        ? null
        : updates.processingMethod.trim();
  }
  if (updates.notes !== undefined) {
    payload.notes =
      updates.notes === null || updates.notes.trim() === ''
        ? null
        : updates.notes.trim();
  }
  return apiPatch(`/recycling/batches/${encodeURIComponent(batchId)}`, payload);
}

export function listRecyclerRecoveryAuthorizations(
  { page = 1, limit = 20, status = '' } = {},
  { signal } = {}
) {
  return apiGet('/recycling/recovery-authorizations', {
    query: { page, limit, status },
    signal,
  });
}

export function getRecyclerRecoveryAuthorizationById(authorizationId, { signal } = {}) {
  return apiGet(
    `/recycling/recovery-authorizations/${encodeURIComponent(authorizationId)}`,
    { signal }
  );
}

export function createReplacementBatchFromAuthorization(
  authorizationId,
  { batchCode, recoveredWeightKg, residueWeightKg, processingMethod, notes } = {}
) {
  const payload = {};
  if (batchCode && batchCode.trim()) {
    payload.batchCode = batchCode.trim().toUpperCase();
  }
  if (
    recoveredWeightKg !== '' &&
    recoveredWeightKg !== undefined &&
    recoveredWeightKg !== null
  ) {
    payload.recoveredWeightKg = Number(recoveredWeightKg);
  }
  if (
    residueWeightKg !== '' &&
    residueWeightKg !== undefined &&
    residueWeightKg !== null
  ) {
    payload.residueWeightKg = Number(residueWeightKg);
  }
  if (processingMethod && processingMethod.trim()) {
    payload.processingMethod = processingMethod.trim();
  }
  if (notes && notes.trim()) {
    payload.notes = notes.trim();
  }
  return apiPost(
    `/recycling/recovery-authorizations/${encodeURIComponent(authorizationId)}/create-replacement`,
    payload
  );
}
