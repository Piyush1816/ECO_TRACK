import { apiGet, apiPost } from '../lib/apiClient';

/**
 * Fetches live EcoTrack AI Orchestrator status, model identifier, and
 * database conversation persistence status.
 * Never returns or exposes API keys.
 */
export function fetchAiSystemStatus() {
  return apiGet('/ai/status');
}

/**
 * Fetches the catalog of registered EcoTrack AI agents (1 operational General
 * Assistant + 7 operational specialized domain agents) with role accessibility info.
 */
export function fetchRegisteredAiAgents() {
  return apiGet('/ai/agents');
}

/**
 * Sends a natural-language question to the EcoTrack AI Orchestrator.
 */
export function askEcoTrackAi({
  prompt,
  agentId = null,
  pickupId = null,
  requestCode = null,
  draftPickup = null,
  simulatedPickup = null,
  collectionRecordId = null,
  batchId = null,
  batchCode = null,
  draftBatch = null,
  proposedConversionFactor = null,
  proposedConversionBasis = null,
  dateFrom = null,
  dateTo = null,
  serviceArea = null,
}) {
  const payload = { prompt };
  if (agentId) payload.agentId = agentId;
  if (pickupId) payload.pickupId = pickupId;
  if (requestCode) payload.requestCode = requestCode;
  if (draftPickup) payload.draftPickup = draftPickup;
  if (simulatedPickup) payload.simulatedPickup = simulatedPickup;
  if (collectionRecordId) payload.collectionRecordId = collectionRecordId;
  if (batchId) payload.batchId = batchId;
  if (batchCode) payload.batchCode = batchCode;
  if (draftBatch) payload.draftBatch = draftBatch;
  if (proposedConversionFactor !== null && proposedConversionFactor !== undefined) {
    payload.proposedConversionFactor = proposedConversionFactor;
  }
  if (proposedConversionBasis) payload.proposedConversionBasis = proposedConversionBasis;
  if (dateFrom) payload.dateFrom = dateFrom;
  if (dateTo) payload.dateTo = dateTo;
  if (serviceArea) payload.serviceArea = serviceArea;
  return apiPost('/ai/ask', payload);
}

/**
 * Executes the Phase 2 Validation Agent via POST /api/v1/ai/validate-pickup.
 */
export function validatePickupWithAi({
  pickupId = null,
  requestCode = null,
  draftPickup = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (pickupId) payload.pickupId = pickupId;
  if (requestCode) payload.requestCode = requestCode;
  if (draftPickup) payload.draftPickup = draftPickup;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/validate-pickup', payload);
}

/**
 * Executes the Phase 2 Intelligent Dispatch Agent via POST /api/v1/ai/recommend-dispatch (ADMIN only).
 */
export function recommendDispatchWithAi({
  pickupId = null,
  requestCode = null,
  simulatedPickup = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (pickupId) payload.pickupId = pickupId;
  if (requestCode) payload.requestCode = requestCode;
  if (simulatedPickup) payload.simulatedPickup = simulatedPickup;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/recommend-dispatch', payload);
}

/**
 * Executes the Phase 3 Verification Agent via POST /api/v1/ai/verify-collection.
 */
export function verifyCollectionWithAi({
  collectionRecordId = null,
  pickupId = null,
  requestCode = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (collectionRecordId) payload.collectionRecordId = collectionRecordId;
  if (pickupId) payload.pickupId = pickupId;
  if (requestCode) payload.requestCode = requestCode;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/verify-collection', payload);
}

/**
 * Executes the Phase 4 Recycling Agent via POST /api/v1/ai/analyze-recycling.
 */
export function analyzeRecyclingWithAi({
  batchId = null,
  batchCode = null,
  draftBatch = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (batchId) payload.batchId = batchId;
  if (batchCode) payload.batchCode = batchCode;
  if (draftBatch) payload.draftBatch = draftBatch;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/analyze-recycling', payload);
}

/**
 * Executes the Phase 5 EPR Compliance Agent via POST /api/v1/ai/analyze-epr.
 */
export function analyzeEprWithAi({
  batchId = null,
  batchCode = null,
  proposedConversionFactor = null,
  proposedConversionBasis = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (batchId) payload.batchId = batchId;
  if (batchCode) payload.batchCode = batchCode;
  if (
    proposedConversionFactor !== null &&
    proposedConversionFactor !== undefined &&
    proposedConversionFactor !== ''
  ) {
    payload.proposedConversionFactor = Number(proposedConversionFactor);
  }
  if (proposedConversionBasis) payload.proposedConversionBasis = proposedConversionBasis;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/analyze-epr', payload);
}

/**
 * Executes the Phase 6 Intelligence Agent with LLM synthesis via POST /api/v1/ai/generate-intelligence (ADMIN only).
 */
export function generateIntelligenceWithAi({
  dateFrom = null,
  dateTo = null,
  serviceArea = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (dateFrom) payload.dateFrom = dateFrom;
  if (dateTo) payload.dateTo = dateTo;
  if (serviceArea) payload.serviceArea = serviceArea;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/generate-intelligence', payload);
}

/**
 * Fetches deterministic PostgreSQL operational analytics & predictive intelligence via GET /api/v1/ai/intelligence/analytics (ADMIN only).
 */
export function fetchPlatformIntelligenceAnalytics({
  dateFrom = '',
  dateTo = '',
  serviceArea = '',
  signal,
} = {}) {
  return apiGet('/ai/intelligence/analytics', {
    query: {
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      serviceArea: serviceArea || undefined,
    },
    signal,
  });
}

/**
 * Executes the Live Logistics Agent via POST /api/v1/ai/analyze-logistics.
 */
export function analyzeLogisticsWithAi({
  pickupId = null,
  requestCode = null,
  prompt = null,
} = {}) {
  const payload = {};
  if (pickupId) payload.pickupId = pickupId;
  if (requestCode) payload.requestCode = requestCode;
  if (prompt) payload.prompt = prompt;
  return apiPost('/ai/analyze-logistics', payload);
}

/**
 * Sends a conversational turn to the Citizen AI Pickup Intake workflow
 * via POST /api/v1/ai/intake/chat (CITIZEN only).
 */
export function sendCitizenIntakeMessage({
  message,
  draftPickup = {},
  conversationHistory = [],
}) {
  return apiPost('/ai/intake/chat', {
    message,
    draftPickup,
    conversationHistory,
  });
}

/**
 * Explicitly confirms a validated Citizen pickup draft to create the real
 * PostgreSQL pickup request and run Stage 9 automatic partner dispatch
 * via POST /api/v1/ai/intake/confirm (CITIZEN only).
 */
export function confirmCitizenIntakePickup({
  draftPickup,
  idempotencyKey,
  confirmed = true,
}) {
  return apiPost('/ai/intake/confirm', {
    draftPickup,
    idempotencyKey,
    confirmed,
  });
}

/**
 * Fetches the authenticated user's own AI conversation history.
 */
export function fetchMyAiHistory({ limit = 15, agentId = null } = {}) {
  return apiGet('/ai/history', {
    query: {
      limit,
      agentId: agentId || undefined,
    },
  });
}
