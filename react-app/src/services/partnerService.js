import { apiGet, apiPost, apiPatch } from '../lib/apiClient';

/**
 * Stage 5 & 9 Collection Partner Logistics APIs (/api/v1/partner/*)
 */

export function getPartnerProfile({ signal } = {}) {
  return apiGet('/partner/profile', { signal });
}

export function updatePartnerProfile({
  fullName,
  phone,
  defaultAddress,
  serviceArea,
  serviceRadiusKm,
  latitude,
  longitude,
}) {
  const payload = {};
  if (fullName !== undefined) payload.fullName = fullName.trim();
  if (phone !== undefined) payload.phone = phone === null ? null : phone.trim() || null;
  if (defaultAddress !== undefined) {
    payload.defaultAddress =
      defaultAddress === null ? null : defaultAddress.trim() || null;
  }
  if (serviceArea !== undefined) {
    payload.serviceArea = serviceArea === null ? null : serviceArea.trim() || null;
  }
  if (serviceRadiusKm !== undefined && serviceRadiusKm !== '') {
    payload.serviceRadiusKm = Number(serviceRadiusKm);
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
  return apiPatch('/partner/profile', payload);
}

export function updatePartnerAvailability(availabilityStatus) {
  return apiPatch('/partner/availability', { availabilityStatus });
}

export function updatePartnerLocation({ latitude, longitude, serviceArea, serviceRadiusKm, maxActiveJobs }) {
  const payload = {};
  if (
    latitude !== undefined &&
    longitude !== undefined &&
    latitude !== '' &&
    longitude !== ''
  ) {
    payload.latitude = latitude === null ? null : Number(latitude);
    payload.longitude = longitude === null ? null : Number(longitude);
  }
  if (serviceArea !== undefined) {
    payload.serviceArea = serviceArea === null ? null : serviceArea.trim();
  }
  if (serviceRadiusKm !== undefined && serviceRadiusKm !== '') {
    payload.serviceRadiusKm = Number(serviceRadiusKm);
  }
  if (maxActiveJobs !== undefined && maxActiveJobs !== '') {
    payload.maxActiveJobs = Number(maxActiveJobs);
  }
  return apiPatch('/partner/location', payload);
}

export function listPartnerPickups(
  { page = 1, limit = 50, status = '', preferredPickupDate = '', search = '' } = {},
  { signal } = {}
) {
  return apiGet('/partner/pickups', {
    query: { page, limit, status, preferredPickupDate, search },
    signal,
  });
}

export function getPartnerPickupById(pickupId, { signal } = {}) {
  return apiGet(`/partner/pickups/${encodeURIComponent(pickupId)}`, { signal });
}

export function acceptPartnerPickup(pickupId) {
  return apiPatch(`/partner/pickups/${encodeURIComponent(pickupId)}/accept`, {});
}

export function rejectPartnerPickup(pickupId, { reason }) {
  return apiPatch(`/partner/pickups/${encodeURIComponent(pickupId)}/reject`, {
    reason: reason.trim(),
  });
}

export function startPartnerPickup(pickupId) {
  return apiPatch(`/partner/pickups/${encodeURIComponent(pickupId)}/start-pickup`, {});
}

export function submitPartnerCollection(
  pickupId,
  { actualWeightKg, notes, collectedDeviceItems, proofPhoto }
) {
  const payload = {
    actualWeightKg: Number(actualWeightKg),
  };
  if (notes !== undefined && notes !== null && notes.trim() !== '') {
    payload.notes = notes.trim();
  }
  if (Array.isArray(collectedDeviceItems) && collectedDeviceItems.length > 0) {
    payload.collectedDeviceItems = collectedDeviceItems;
  }
  if (proofPhoto) {
    payload.proofPhoto = proofPhoto;
  }
  return apiPost(`/partner/pickups/${encodeURIComponent(pickupId)}/collect`, payload);
}

export function startPartnerDelivery(pickupId) {
  return apiPatch(`/partner/pickups/${encodeURIComponent(pickupId)}/start-delivery`, {});
}

export function submitPartnerDelivery(
  pickupId,
  { deliveredWeightKg, acknowledgementRef, deliveryNotes, proofPhoto }
) {
  const payload = {
    deliveredWeightKg: Number(deliveredWeightKg),
    acknowledgementRef: acknowledgementRef.trim(),
  };
  if (deliveryNotes !== undefined && deliveryNotes !== null && deliveryNotes.trim() !== '') {
    payload.deliveryNotes = deliveryNotes.trim();
  }
  if (proofPhoto) {
    payload.proofPhoto = proofPhoto;
  }
  return apiPost(`/partner/pickups/${encodeURIComponent(pickupId)}/deliver`, payload);
}

export function updatePartnerLocationSharing(enabled) {
  return apiPatch('/partner/location-sharing', {
    enabled: Boolean(enabled),
  });
}

export function sendPartnerLocationPing({
  latitude,
  longitude,
  accuracyM = null,
  pickupId = null,
}) {
  const payload = {
    latitude: Number(latitude),
    longitude: Number(longitude),
  };
  if (accuracyM !== null && accuracyM !== undefined && accuracyM !== '') {
    payload.accuracyM = Number(accuracyM);
  }
  if (pickupId) {
    payload.pickupId = pickupId;
  }
  return apiPost('/partner/location/ping', payload);
}

export function markPartnerArrivedAtPickup(pickupId, { notes = '' } = {}) {
  const payload = {};
  if (notes && notes.trim()) {
    payload.notes = notes.trim();
  }
  return apiPatch(`/partner/pickups/${encodeURIComponent(pickupId)}/arrive-pickup`, payload);
}

export function startPartnerCollectionAtPickup(pickupId, { notes = '' } = {}) {
  const payload = {};
  if (notes && notes.trim()) {
    payload.notes = notes.trim();
  }
  return apiPatch(
    `/partner/pickups/${encodeURIComponent(pickupId)}/start-collection`,
    payload
  );
}

export function markPartnerArrivedAtRecycler(pickupId, { notes = '' } = {}) {
  const payload = {};
  if (notes && notes.trim()) {
    payload.notes = notes.trim();
  }
  return apiPatch(
    `/partner/pickups/${encodeURIComponent(pickupId)}/arrive-recycler`,
    payload
  );
}

export function listPartnerCollections(
  { page = 1, limit = 10, verificationStatus = '' } = {},
  { signal } = {}
) {
  return apiGet('/partner/collections', {
    query: { page, limit, verificationStatus },
    signal,
  });
}

export function getPartnerCollectionById(collectionId, { signal } = {}) {
  return apiGet(`/partner/collections/${encodeURIComponent(collectionId)}`, { signal });
}

