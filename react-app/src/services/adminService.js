import { apiGet, apiPost, apiPatch } from '../lib/apiClient';

/**
 * Stage 7 Admin APIs (/api/v1/admin/*) & Stage 6 Admin EPR Ledger APIs (/api/v1/epr/*)
 */

// 1. Dashboard Statistics & Stage 9 Logistics Monitoring
export function fetchAdminDashboardStats({ signal } = {}) {
  return apiGet('/admin/dashboard/stats', { signal });
}

export function fetchAdminLogisticsOverview({ signal } = {}) {
  return apiGet('/admin/logistics/overview', { signal });
}

export function listAdminLogisticsPartners({ signal } = {}) {
  return apiGet('/admin/logistics/partners', { signal });
}

export function getAdminPickupHistory(pickupId, { signal } = {}) {
  return apiGet(`/admin/pickups/${encodeURIComponent(pickupId)}/history`, { signal });
}

export function retryAdminPickupDispatch(pickupId) {
  return apiPost(`/admin/pickups/${encodeURIComponent(pickupId)}/retry-dispatch`, {});
}

export function processAdminDispatchTimeouts() {
  return apiPost('/admin/dispatch/process-timeouts', {});
}

export function updateAdminLogisticsAutomation({
  automationPaused,
  staleLocationThresholdMinutes = null,
  defaultServiceRadiusKm = null,
  maxActiveJobsPerPartner = null,
  acceptanceTimeoutMinutes = null,
  journeyStartDelayMinutes = null,
  pickupTransitDelayMinutes = null,
  deliveryTransitDelayMinutes = null,
  defaultCitizenPickupLocation = null,
  defaultPartnerServiceArea = null,
  defaultRecyclerCity = null,
}) {
  const payload = {};
  if (typeof automationPaused === 'boolean') {
    payload.automationPaused = automationPaused;
  }
  const numericFields = {
    staleLocationThresholdMinutes,
    defaultServiceRadiusKm,
    maxActiveJobsPerPartner,
    acceptanceTimeoutMinutes,
    journeyStartDelayMinutes,
    pickupTransitDelayMinutes,
    deliveryTransitDelayMinutes,
  };
  for (const [key, val] of Object.entries(numericFields)) {
    if (val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))) {
      payload[key] = Number(val);
    }
  }
  if (typeof defaultCitizenPickupLocation === 'string' && defaultCitizenPickupLocation.trim()) {
    payload.defaultCitizenPickupLocation = defaultCitizenPickupLocation.trim();
  }
  if (typeof defaultPartnerServiceArea === 'string' && defaultPartnerServiceArea.trim()) {
    payload.defaultPartnerServiceArea = defaultPartnerServiceArea.trim();
  }
  if (typeof defaultRecyclerCity === 'string' && defaultRecyclerCity.trim()) {
    payload.defaultRecyclerCity = defaultRecyclerCity.trim();
  }
  return apiPatch('/admin/logistics/automation', payload);
}

export function updateAdminDefaultLocations({
  defaultCitizenPickupLocation,
  defaultPartnerServiceArea,
  defaultRecyclerCity,
}) {
  const payload = {};
  if (defaultCitizenPickupLocation !== undefined) {
    payload.defaultCitizenPickupLocation = String(defaultCitizenPickupLocation).trim();
  }
  if (defaultPartnerServiceArea !== undefined) {
    payload.defaultPartnerServiceArea = String(defaultPartnerServiceArea).trim();
  }
  if (defaultRecyclerCity !== undefined) {
    payload.defaultRecyclerCity = String(defaultRecyclerCity).trim();
  }
  return apiPatch('/admin/settings/default-locations', payload);
}

export function resolveAdminPickupException(pickupId, { resolutionNotes }) {
  return apiPost(`/admin/pickups/${encodeURIComponent(pickupId)}/resolve-exception`, {
    resolutionNotes: resolutionNotes.trim(),
  });
}

export function scanAdminActiveJourneys() {
  return apiPost('/admin/logistics/scan-journeys', {});
}

// 2. Pickup Management & Assignment
export function listAdminPickups(
  {
    page = 1,
    limit = 10,
    status = '',
    assignedPartnerId = '',
    categoryId = '',
    categoryCode = '',
    search = '',
  } = {},
  { signal } = {}
) {
  return apiGet('/admin/pickups', {
    query: { page, limit, status, assignedPartnerId, categoryId, categoryCode, search },
    signal,
  });
}

export function assignAdminPickup(pickupId, { partnerId, reason }) {
  return apiPatch(`/admin/pickups/${encodeURIComponent(pickupId)}/assign`, {
    partnerId,
    reason: reason.trim(),
  });
}

// 3. Collection Verification
export function listAdminCollections(
  {
    page = 1,
    limit = 10,
    verificationStatus = '',
    partnerId = '',
    date = '',
    dateFrom = '',
    dateTo = '',
  } = {},
  { signal } = {}
) {
  return apiGet('/admin/collections', {
    query: { page, limit, verificationStatus, partnerId, date, dateFrom, dateTo },
    signal,
  });
}

export function getAdminCollectionById(collectionId, { signal } = {}) {
  return apiGet(`/admin/collections/${encodeURIComponent(collectionId)}`, { signal });
}

export function reviewAdminCollection(collectionId, { decision, reason }) {
  return apiPatch(`/admin/collections/${encodeURIComponent(collectionId)}/review`, {
    decision,
    reason: reason.trim(),
  });
}

// 4. Recycling Batch Verification
export function listAdminBatches(
  { page = 1, limit = 10, status = '', recyclerId = '' } = {},
  { signal } = {}
) {
  return apiGet('/admin/recycling/batches', {
    query: { page, limit, status, recyclerId },
    signal,
  });
}

export function getAdminBatchById(batchId, { signal } = {}) {
  return apiGet(`/admin/recycling/batches/${encodeURIComponent(batchId)}`, { signal });
}

export function reviewAdminBatch(batchId, { decision, reason }) {
  const payload = { decision };
  if (reason && reason.trim()) {
    payload.reason = reason.trim();
  }
  return apiPatch(`/admin/recycling/batches/${encodeURIComponent(batchId)}/review`, payload);
}

export function getAdminBatchRecoveryEligibility(batchId, { signal } = {}) {
  return apiGet(
    `/admin/recycling/batches/${encodeURIComponent(batchId)}/recovery-eligibility`,
    { signal }
  );
}

export function authorizeAdminBatchReprocessing(batchId, { reason }) {
  return apiPost(
    `/admin/recycling/batches/${encodeURIComponent(batchId)}/authorize-reprocessing`,
    { reason: reason.trim() }
  );
}

export function listAdminRecoveryAuthorizations(
  { page = 1, limit = 20, status = '', originalBatchId = '', recyclerId = '' } = {},
  { signal } = {}
) {
  return apiGet('/admin/recycling/recovery-authorizations', {
    query: { page, limit, status, originalBatchId, recyclerId },
    signal,
  });
}

export function getAdminRecoveryAuthorizationById(authorizationId, { signal } = {}) {
  return apiGet(
    `/admin/recycling/recovery-authorizations/${encodeURIComponent(authorizationId)}`,
    { signal }
  );
}

// 5. User Role & Account Status Management
export function listAdminUsers(
  { page = 1, limit = 10, role = '', isActive = '', search = '' } = {},
  { signal } = {}
) {
  return apiGet('/admin/users', {
    query: { page, limit, role, isActive, search },
    signal,
  });
}

export function changeAdminUserRole(userId, { role, reason }) {
  return apiPatch(`/admin/users/${encodeURIComponent(userId)}/role`, {
    role,
    reason: reason.trim(),
  });
}

export function changeAdminUserStatus(userId, { isActive, reason }) {
  return apiPatch(`/admin/users/${encodeURIComponent(userId)}/status`, {
    isActive: Boolean(isActive),
    reason: reason.trim(),
  });
}

// 6. Stage 6 EPR Ledger APIs (ADMIN-only)
export function listEprLedgerEntries(
  { page = 1, limit = 10, entryType = '', recyclingBatchId = '', dateFrom = '', dateTo = '' } = {},
  { signal } = {}
) {
  return apiGet('/epr/ledger', {
    query: { page, limit, entryType, recyclingBatchId, dateFrom, dateTo },
    signal,
  });
}

export function getEprLedgerEntryById(entryId, { signal } = {}) {
  return apiGet(`/epr/ledger/${encodeURIComponent(entryId)}`, { signal });
}

export function issueEprCredits({
  recyclingBatchId,
  verifiedRecycledWeightKg,
  creditAmount,
  creditUnit,
  conversionBasis,
  auditNotes,
}) {
  const payload = {
    recyclingBatchId,
    creditAmount: Number(creditAmount),
    conversionBasis: conversionBasis.trim(),
  };
  if (
    verifiedRecycledWeightKg !== '' &&
    verifiedRecycledWeightKg !== undefined &&
    verifiedRecycledWeightKg !== null
  ) {
    payload.verifiedRecycledWeightKg = Number(verifiedRecycledWeightKg);
  }
  if (creditUnit && creditUnit.trim()) {
    payload.creditUnit = creditUnit.trim();
  }
  if (auditNotes && auditNotes.trim()) {
    payload.auditNotes = auditNotes.trim();
  }
  return apiPost('/epr/ledger', payload);
}

export function adjustEprLedgerEntry(
  entryId,
  { entryType, reason, creditAmount, verifiedRecycledWeightKg, conversionBasis }
) {
  const payload = {
    entryType,
    reason: reason.trim(),
  };
  if (creditAmount !== '' && creditAmount !== undefined && creditAmount !== null) {
    payload.creditAmount = Number(creditAmount);
  }
  if (
    verifiedRecycledWeightKg !== '' &&
    verifiedRecycledWeightKg !== undefined &&
    verifiedRecycledWeightKg !== null
  ) {
    payload.verifiedRecycledWeightKg = Number(verifiedRecycledWeightKg);
  }
  if (conversionBasis && conversionBasis.trim()) {
    payload.conversionBasis = conversionBasis.trim();
  }
  return apiPost(`/epr/ledger/${encodeURIComponent(entryId)}/adjustment`, payload);
}
