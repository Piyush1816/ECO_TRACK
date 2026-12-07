import { Type } from '@google/genai';
import {
  query as defaultQuery,
  isDatabaseConfigured as defaultIsDatabaseConfigured,
} from '../../config/db.js';
import { ROLES } from '../../utils/constants.js';
import {
  validateCreatePickupPayload,
  FORBIDDEN_CITIZEN_PICKUP_FIELDS,
} from '../../utils/pickupValidators.js';
import {
  findForbiddenFields,
  isValidPickupDate,
  parseValidWeightKg,
} from '../../utils/validators.js';
import {
  formatDeviceItemsSummary,
  validateAndNormalizeDeviceItems,
} from '../../utils/deviceItems.js';
import { createPickupRequest as defaultCreatePickupRequest } from '../../services/pickupService.js';
import {
  defaultGeminiClient,
  classifyGeminiError,
} from '../geminiClient.js';
import { defaultAiLogger } from '../aiLogger.js';
import { defaultPickupContextProvider } from '../context/pickupContextProvider.js';
import {
  evaluatePickupValidationDeterministically,
  VALIDATION_STATUSES,
} from '../agents/validationAgent.js';
import { AGENT_IDS } from '../agentRegistry.js';

const FALLBACK_CATEGORIES = Object.freeze([
  { id: null, code: 'IT_EQUIPMENT', name: 'IT & Computing Equipment' },
  { id: null, code: 'MOBILE_DEVICES', name: 'Mobile & Communication Devices' },
  { id: null, code: 'LARGE_APPLIANCES', name: 'Large Household Appliances' },
  { id: null, code: 'SMALL_APPLIANCES', name: 'Small Consumer Electronics' },
  { id: null, code: 'BATTERIES', name: 'Batteries & Power Storage' },
  { id: null, code: 'LIGHTING', name: 'Lighting & Lamps' },
  { id: null, code: 'MIXED_EWASTE', name: 'Mixed E-Waste' },
]);

export const INTAKE_STAGES = Object.freeze({
  COLLECTING_DETAILS: 'COLLECTING_DETAILS',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  NEEDS_ATTENTION: 'NEEDS_ATTENTION',
  READY_FOR_CONFIRMATION: 'READY_FOR_CONFIRMATION',
});

export const CITIZEN_INTAKE_RESPONSE_SCHEMA = Object.freeze({
  type: Type.OBJECT,
  properties: {
    extractedFields: {
      type: Type.OBJECT,
      description:
        'ONLY fields explicitly stated by the citizen in their latest message. Leave fields omitted or null if NOT stated by the citizen. NEVER invent addresses, dates, weights, coordinates, or contact info.',
      properties: {
        deviceItems: {
          type: Type.ARRAY,
          description:
            'Electronic devices and whole-number quantities explicitly mentioned in the citizen message.',
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              quantity: { type: Type.INTEGER },
            },
            required: ['name', 'quantity'],
          },
        },
        replaceDeviceItems: {
          type: Type.BOOLEAN,
          description:
            'Set true ONLY if the citizen explicitly asked to replace or clear previously listed devices.',
        },
        categoryCode: {
          type: Type.STRING,
          description:
            'Exact e-waste category code from the provided catalog if clearly specified or strongly implied by the devices; otherwise empty string.',
        },
        pickupAddress: {
          type: Type.STRING,
          description:
            'Pickup street/building address explicitly provided by the citizen; empty string if not mentioned.',
        },
        preferredPickupDate: {
          type: Type.STRING,
          description:
            'Preferred pickup date in YYYY-MM-DD format if explicitly stated (including relative dates like tomorrow calculated from todayIso); empty string if not mentioned.',
        },
        estimatedWeightKg: {
          type: Type.NUMBER,
          description:
            'Estimated total weight in kilograms ONLY if explicitly stated by the citizen (e.g., "5 kg"); 0 or omit if not mentioned.',
        },
        serviceArea: {
          type: Type.STRING,
          description:
            'Service area / locality / campus / zone / city explicitly stated by the citizen (including a named zone/campus/city inside their address, e.g., "LPU", "Jalandhar", "Sector 18, Noida"); empty string if no zone/locality was mentioned. Never invent a location.',
        },
        notes: {
          type: Type.STRING,
          description:
            'Additional pickup instructions or handling notes explicitly stated by the citizen; empty string if not mentioned.',
        },
      },
    },
    assistantReply: {
      type: Type.STRING,
      description:
        'Friendly, concise response to the citizen acknowledging what was captured and asking ONLY for remaining missing details or validation fixes. Never claim a pickup has been created or a partner assigned yet.',
    },
    suggestedQuickReplies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        '2 to 3 short example replies the citizen can click or adapt for their next message.',
    },
  },
  required: ['extractedFields', 'assistantReply', 'suggestedQuickReplies'],
});

function createIntakeError(statusCode, message, code, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) {
    err.details = details;
  }
  return err;
}

function getTodayIso(referenceDate = new Date()) {
  const d = referenceDate instanceof Date ? referenceDate : new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function resolveCategoryMatch(draft, categories) {
  if (!draft || !Array.isArray(categories) || categories.length === 0) {
    return null;
  }

  if (draft.categoryId) {
    const byId = categories.find(
      (c) => c.id && String(c.id).toLowerCase() === String(draft.categoryId).toLowerCase()
    );
    if (byId) return byId;
  }

  if (draft.categoryCode) {
    const targetCode = String(draft.categoryCode).trim().toUpperCase();
    const byCode = categories.find(
      (c) => c.code && String(c.code).trim().toUpperCase() === targetCode
    );
    if (byCode) return byCode;
  }

  if (draft.categoryName) {
    const targetName = String(draft.categoryName).trim().toLowerCase();
    const byName = categories.find(
      (c) =>
        (c.name && c.name.trim().toLowerCase() === targetName) ||
        (c.name && c.name.trim().toLowerCase().includes(targetName)) ||
        (c.code && c.code.trim().toLowerCase() === targetName)
    );
    if (byName) return byName;
  }

  return null;
}

/**
 * Safely merges newly extracted citizen fields into the existing conversational
 * draft without losing previously collected fields or inventing missing data.
 */
export function mergeCitizenIntakeDraft(
  currentDraft = {},
  extracted = {},
  categories = FALLBACK_CATEGORIES
) {
  const base =
    currentDraft && typeof currentDraft === 'object' && !Array.isArray(currentDraft)
      ? { ...currentDraft }
      : {};
  const ext =
    extracted && typeof extracted === 'object' && !Array.isArray(extracted)
      ? extracted
      : {};

  // 1. Merge device items
  const existingDevices = Array.isArray(base.deviceItems)
    ? base.deviceItems
        .filter((d) => d && typeof d === 'object')
        .map((d) => ({
          name: typeof d.name === 'string' ? d.name.trim() : '',
          quantity: d.quantity,
        }))
    : [];

  let nextDevices = existingDevices;
  if (Array.isArray(ext.deviceItems) && ext.deviceItems.length > 0) {
    const incoming = ext.deviceItems
      .filter((d) => d && typeof d === 'object' && typeof d.name === 'string' && d.name.trim())
      .map((d) => ({
        name: d.name.trim().slice(0, 80),
        quantity: Number(d.quantity),
      }));

    if (incoming.length > 0) {
      if (ext.replaceDeviceItems === true) {
        nextDevices = incoming;
      } else {
        const merged = [...existingDevices];
        for (const item of incoming) {
          const idx = merged.findIndex(
            (existing) =>
              typeof existing.name === 'string' &&
              existing.name.trim().toLowerCase() === item.name.toLowerCase()
          );
          if (idx >= 0) {
            merged[idx] = { name: item.name, quantity: item.quantity };
          } else {
            merged.push(item);
          }
        }
        nextDevices = merged;
      }
    }
  }

  // 2. Merge scalar fields (retain previously collected values when new turn leaves them empty/null)
  const pickString = (newVal, prevVal, maxLen) => {
    if (typeof newVal === 'string' && newVal.trim().length > 0) {
      return newVal.trim().slice(0, maxLen);
    }
    if (typeof prevVal === 'string' && prevVal.trim().length > 0) {
      return prevVal.trim().slice(0, maxLen);
    }
    return null;
  };

  const pickupAddress = pickString(ext.pickupAddress, base.pickupAddress, 500);
  const preferredPickupDate = pickString(
    ext.preferredPickupDate,
    base.preferredPickupDate,
    20
  );
  const serviceArea = pickString(ext.serviceArea, base.serviceArea, 120);
  const notes = pickString(ext.notes, base.notes, 1000);

  let estimatedWeightKg =
    base.estimatedWeightKg !== undefined &&
    base.estimatedWeightKg !== null &&
    base.estimatedWeightKg !== ''
      ? Number(base.estimatedWeightKg)
      : null;

  if (
    ext.estimatedWeightKg !== undefined &&
    ext.estimatedWeightKg !== null &&
    ext.estimatedWeightKg !== '' &&
    Number.isFinite(Number(ext.estimatedWeightKg)) &&
    Number(ext.estimatedWeightKg) > 0
  ) {
    estimatedWeightKg = Number(ext.estimatedWeightKg);
  }

  // Preserve coordinates only if explicitly present on client draft (never invented by AI)
  const pickupLatitude =
    base.pickupLatitude !== undefined &&
    base.pickupLatitude !== null &&
    base.pickupLatitude !== '' &&
    Number.isFinite(Number(base.pickupLatitude))
      ? Number(base.pickupLatitude)
      : null;
  const pickupLongitude =
    base.pickupLongitude !== undefined &&
    base.pickupLongitude !== null &&
    base.pickupLongitude !== '' &&
    Number.isFinite(Number(base.pickupLongitude))
      ? Number(base.pickupLongitude)
      : null;

  // 3. Resolve e-waste category
  const candidateCategory = {
    categoryId: base.categoryId || null,
    categoryCode:
      typeof ext.categoryCode === 'string' && ext.categoryCode.trim()
        ? ext.categoryCode.trim().toUpperCase()
        : base.categoryCode || null,
    categoryName: base.categoryName || null,
  };

  // If citizen specified a new categoryCode that differs from previous, prefer the new code
  if (
    typeof ext.categoryCode === 'string' &&
    ext.categoryCode.trim() &&
    ext.categoryCode.trim().toUpperCase() !== String(base.categoryCode || '').toUpperCase()
  ) {
    candidateCategory.categoryId = null;
    candidateCategory.categoryName = null;
  }

  const matchedCat = resolveCategoryMatch(candidateCategory, categories);

  const validNormalizedDevices =
    nextDevices.length > 0 ? validateAndNormalizeDeviceItems(nextDevices) : null;
  const itemsSummary = validNormalizedDevices?.ok
    ? validNormalizedDevices.itemsSummary
    : nextDevices.length > 0
      ? formatDeviceItemsSummary(
          nextDevices.filter(
            (d) =>
              typeof d.name === 'string' &&
              d.name.trim() &&
              Number.isInteger(Number(d.quantity)) &&
              Number(d.quantity) >= 1
          )
        ) || null
      : null;

  return {
    deviceItems: nextDevices,
    itemsSummary,
    categoryId: matchedCat?.id || candidateCategory.categoryId || null,
    categoryCode: matchedCat?.code || candidateCategory.categoryCode || null,
    categoryName: matchedCat?.name || candidateCategory.categoryName || null,
    pickupAddress,
    preferredPickupDate,
    estimatedWeightKg,
    serviceArea,
    pickupLatitude,
    pickupLongitude,
    notes,
  };
}

/**
 * Classifies Validation Agent warnings into blocking data-integrity/duplicate
 * issues vs. non-blocking advisory notices (such as missing GPS when a valid
 * Stage 9 serviceArea is provided).
 */
export function classifyBlockingValidationWarnings(warnings = []) {
  if (!Array.isArray(warnings)) return [];
  return warnings.filter((warning) => {
    if (typeof warning !== 'string') return false;
    const text = warning.toLowerCase();
    // Missing GPS with service-area fallback is explicitly allowed by Stage 9 rules
    if (text.includes('pickup gps coordinates are unavailable')) {
      return false;
    }
    // Missing both GPS & serviceArea is advisory (falls back to UNASSIGNED)
    if (text.includes('neither gps coordinates nor an explicit servicearea')) {
      return false;
    }
    // High quantity advisory when realistic is informational unless duplicate/ambiguous/implausible
    if (
      text.includes('potential duplicate pickup request') ||
      text.includes('ambiguous or placeholder-like') ||
      text.includes('duplicate device entry') ||
      text.includes('inconsistent weight-to-quantity ratio') ||
      text.includes('unusually heavy weight-to-quantity ratio') ||
      text.includes('inconsistent device descriptions')
    ) {
      return true;
    }
    return false;
  });
}

/**
 * Deterministically evaluates a citizen's intake draft using the existing
 * Validation Agent and backend pickup payload validator.
 */
export function evaluateCitizenIntakeDraft({
  draft,
  recentCitizenPickups = [],
  user = null,
  referenceDate = new Date(),
}) {
  const missingRequiredFields = [];
  const invalidFieldReasons = [];

  const hasDevices = Array.isArray(draft.deviceItems) && draft.deviceItems.length > 0;
  if (!hasDevices) {
    missingRequiredFields.push({
      field: 'deviceItems',
      label: 'Devices & quantities',
      hint: 'e.g., 2 Laptops and 1 Mobile Phone',
    });
  } else {
    const devCheck = validateAndNormalizeDeviceItems(draft.deviceItems);
    if (!devCheck.ok) {
      invalidFieldReasons.push(devCheck.error);
    }
  }

  const hasCategory = Boolean(draft.categoryId || draft.categoryCode);
  if (!hasCategory) {
    missingRequiredFields.push({
      field: 'category',
      label: 'E-waste category',
      hint: 'e.g., IT Equipment, Mobile Devices, Small Appliances',
    });
  }

  if (!draft.pickupAddress || !draft.pickupAddress.trim()) {
    missingRequiredFields.push({
      field: 'pickupAddress',
      label: 'Pickup address',
      hint: 'Full street/hostel/building address (at least 10 characters)',
    });
  } else if (draft.pickupAddress.trim().length < 10) {
    invalidFieldReasons.push(
      'Pickup address must be at least 10 characters long so the collection partner can locate it.'
    );
  }

  if (!draft.preferredPickupDate || !draft.preferredPickupDate.trim()) {
    missingRequiredFields.push({
      field: 'preferredPickupDate',
      label: 'Preferred pickup date',
      hint: 'YYYY-MM-DD (today or within the next 365 days)',
    });
  } else if (!isValidPickupDate(draft.preferredPickupDate, { referenceDate })) {
    invalidFieldReasons.push(
      'Preferred pickup date must be a valid YYYY-MM-DD date from today up to 365 days ahead.'
    );
  }

  if (
    draft.estimatedWeightKg === null ||
    draft.estimatedWeightKg === undefined ||
    draft.estimatedWeightKg === ''
  ) {
    missingRequiredFields.push({
      field: 'estimatedWeightKg',
      label: 'Estimated weight (kg)',
      hint: 'Approximate total weight in kilograms (e.g., 4.5 kg)',
    });
  } else {
    const parsedW = parseValidWeightKg(draft.estimatedWeightKg);
    if (parsedW === null || parsedW > 5000) {
      invalidFieldReasons.push(
        'Estimated weight must be a positive number up to 5000 kg (max 3 decimal places).'
      );
    }
  }

  const hasCoordinates =
    draft.pickupLatitude !== null &&
    draft.pickupLatitude !== undefined &&
    draft.pickupLongitude !== null &&
    draft.pickupLongitude !== undefined &&
    Number.isFinite(Number(draft.pickupLatitude)) &&
    Number.isFinite(Number(draft.pickupLongitude));

  const hasServiceArea =
    typeof draft.serviceArea === 'string' && draft.serviceArea.trim().length > 0;

  const recommendedOptionalFields = [];
  if (!hasCoordinates && !hasServiceArea) {
    recommendedOptionalFields.push({
      field: 'serviceArea',
      label: 'Service area or GPS location',
      hint: 'Provide a service area (e.g., "LPU", "Jalandhar") or attach GPS coordinates for automatic partner dispatch',
    });
  }

  // Run the existing deterministic Validation Agent rules
  const targetPickupForValidation = {
    id: null,
    requestCode: 'AI-INTAKE-DRAFT',
    citizenId: user?.id || null,
    citizenName: user?.fullName || null,
    citizenEmailPresent: true,
    category: {
      id: draft.categoryId || null,
      code: draft.categoryCode || null,
      name: draft.categoryName || null,
    },
    itemsSummary: draft.itemsSummary || null,
    deviceItems: Array.isArray(draft.deviceItems) ? draft.deviceItems : null,
    rawDeviceItemsPresent: Array.isArray(draft.deviceItems) && draft.deviceItems.length > 0,
    estimatedWeightKg: draft.estimatedWeightKg,
    pickupAddress: draft.pickupAddress,
    pickupLatitude: draft.pickupLatitude,
    pickupLongitude: draft.pickupLongitude,
    serviceArea: draft.serviceArea,
    preferredPickupDate: draft.preferredPickupDate,
    status: 'DRAFT',
    notes: draft.notes,
  };

  const validationReport = evaluatePickupValidationDeterministically({
    targetPickup: targetPickupForValidation,
    recentPickups: recentCitizenPickups,
  });

  // Also run authoritative backend payload validation when required fields are supplied
  let backendValidation = null;
  if (missingRequiredFields.length === 0) {
    const candidatePayload = {
      ...(draft.categoryId ? { categoryId: draft.categoryId } : {}),
      ...(!draft.categoryId && draft.categoryCode ? { categoryCode: draft.categoryCode } : {}),
      deviceItems: draft.deviceItems,
      estimatedWeightKg: draft.estimatedWeightKg,
      preferredPickupDate: draft.preferredPickupDate,
      pickupAddress: draft.pickupAddress,
      ...(hasCoordinates
        ? {
            pickupLatitude: draft.pickupLatitude,
            pickupLongitude: draft.pickupLongitude,
          }
        : {}),
      ...(hasServiceArea ? { serviceArea: draft.serviceArea } : {}),
      ...(draft.notes ? { notes: draft.notes } : {}),
    };
    backendValidation = validateCreatePickupPayload(candidatePayload, { referenceDate });
  }

  const blockingWarnings = classifyBlockingValidationWarnings(validationReport.warnings);

  let stage = INTAKE_STAGES.COLLECTING_DETAILS;
  if (invalidFieldReasons.length > 0) {
    stage = INTAKE_STAGES.VALIDATION_FAILED;
  } else if (missingRequiredFields.length > 0) {
    stage = INTAKE_STAGES.COLLECTING_DETAILS;
  } else if (
    validationReport.validationStatus === VALIDATION_STATUSES.INVALID ||
    (backendValidation && !backendValidation.ok)
  ) {
    stage = INTAKE_STAGES.VALIDATION_FAILED;
  } else if (blockingWarnings.length > 0) {
    stage = INTAKE_STAGES.NEEDS_ATTENTION;
  } else {
    stage = INTAKE_STAGES.READY_FOR_CONFIRMATION;
  }

  const readyToConfirm = stage === INTAKE_STAGES.READY_FOR_CONFIRMATION;

  const confirmationSummary = readyToConfirm
    ? {
        deviceItems: draft.deviceItems,
        itemsSummary: draft.itemsSummary,
        category: {
          id: draft.categoryId || null,
          code: draft.categoryCode || null,
          name: draft.categoryName || draft.categoryCode || 'Selected Category',
        },
        pickupAddress: draft.pickupAddress,
        preferredPickupDate: draft.preferredPickupDate,
        estimatedWeightKg: Number(draft.estimatedWeightKg),
        serviceArea: draft.serviceArea || null,
        hasCoordinates,
        pickupLatitude: hasCoordinates ? draft.pickupLatitude : null,
        pickupLongitude: hasCoordinates ? draft.pickupLongitude : null,
        notes: draft.notes || null,
        dispatchReadinessNote: hasCoordinates
          ? 'GPS coordinates attached — Stage 9 will match the nearest eligible partner by Haversine distance.'
          : hasServiceArea
            ? `Service area "${draft.serviceArea}" set — Stage 9 will automatically match an available partner serving this area.`
            : 'Neither GPS coordinates nor a service area is specified — request can still be created, but may queue as UNASSIGNED for manual Admin dispatch unless you add a service area or GPS.',
      }
    : null;

  return {
    stage,
    readyToConfirm,
    missingRequiredFields,
    recommendedOptionalFields,
    invalidFieldReasons,
    blockingWarnings,
    validationReport,
    backendValidation,
    confirmationSummary,
  };
}

function buildIntakeSystemPrompt({ categories, todayIso, currentDraft }) {
  const categoryList = categories
    .map((c) => `- ${c.code}: ${c.name}`)
    .join('\n');

  return `You are the EcoTrack Citizen Pickup Intake Assistant.
Your job is to help an authenticated Citizen prepare a complete, accurate e-waste pickup request through natural conversation.

TODAY'S DATE (UTC): ${todayIso}

VALID ECOTRACK E-WASTE CATEGORIES (use exact code):
${categoryList}

CURRENT COLLECTED DRAFT SO FAR:
${JSON.stringify(currentDraft, null, 2)}

STRICT NON-NEGOTIABLE RULES:
1. Extract ONLY details explicitly provided by the citizen in their latest message.
2. NEVER invent or fabricate a pickup address, preferred date, estimated weight, service area, GPS coordinates, phone number, or notes. Leave unmentioned fields empty/null/omitted.
3. Convert natural device mentions into structured deviceItems (e.g., "two laptops and one mobile phone" -> [{"name":"Laptop","quantity":2},{"name":"Mobile Phone","quantity":1}]).
4. If the citizen mentions a relative date like "tomorrow" or "next Monday", convert it accurately to YYYY-MM-DD using TODAY'S DATE (${todayIso}). If they did not mention a date, leave preferredPickupDate empty.
5. If devices clearly fit one of the valid category codes (e.g., laptops/monitors -> IT_EQUIPMENT; phones/tablets -> MOBILE_DEVICES; mixed laptops + phones -> IT_EQUIPMENT or MIXED_EWASTE), you may set categoryCode ONLY if not already set or if the citizen asks to change it.
6. Retain all previously collected details in your reply and ask ONLY for the missing information needed (devices & quantities, e-waste category, pickup address, preferred pickup date, estimated weight in kg, and service area when neither GPS nor service area is set yet so automatic partner dispatch can match without Admin intervention). If the citizen explicitly states a campus, zone, locality, or city in their message or address (e.g., "LPU", "Phagwara", "Sector 18, Noida"), populate serviceArea with that explicitly stated zone; otherwise leave serviceArea empty.
7. NEVER claim that the pickup request has already been created or that a collection partner has been assigned. The backend creates the pickup ONLY after the citizen explicitly clicks Confirm Pickup.
8. Never output SQL, internal system details, or API keys.

Return strictly valid JSON matching the responseSchema.`;
}

function buildAuthoritativeAssistantReply({
  llmReply,
  evaluation,
  draft,
}) {
  const cleanLlmReply = typeof llmReply === 'string' ? llmReply.trim() : '';

  // Guard against any hallucinated claim that pickup is already created during chat turn
  const hallucinatedCreation =
    /\b(?:pickup\s+request\s+has\s+been\s+created|has\s+been\s+automatically\s+assigned|partner\s+has\s+been\s+assigned|request\s+code\s+REQ-)\b/i.test(
      cleanLlmReply
    );

  if (evaluation.stage === INTAKE_STAGES.READY_FOR_CONFIRMATION) {
    const locationText = draft.serviceArea
      ? `Service Area: ${draft.serviceArea}`
      : draft.pickupLatitude !== null && draft.pickupLongitude !== null
        ? 'GPS coordinates attached'
        : 'No service area or GPS specified (will queue for manual Admin dispatch if no partner matches)';

    return `All required pickup details are collected and passed EcoTrack validation (${draft.itemsSummary}, ${draft.estimatedWeightKg} kg on ${draft.preferredPickupDate} at ${draft.pickupAddress}; ${locationText}). Please review the confirmation summary and click "Confirm Pickup" to create your request and run automatic partner dispatch.`;
  }

  if (evaluation.stage === INTAKE_STAGES.VALIDATION_FAILED) {
    const issueList = [
      ...evaluation.invalidFieldReasons,
      ...(evaluation.validationReport?.errors || []),
    ];
    const uniqueIssues = [...new Set(issueList)].slice(0, 4);
    return `Before we can confirm your pickup request, please fix the following validation issue(s): ${uniqueIssues.join(' ')}`;
  }

  if (evaluation.stage === INTAKE_STAGES.NEEDS_ATTENTION) {
    return `Your pickup details need attention before submission: ${evaluation.blockingWarnings.join(' ')} Please update the affected details so we can proceed to confirmation.`;
  }

  // COLLECTING_DETAILS
  const missingLabels = evaluation.missingRequiredFields.map((m) => m.label);
  const needsServiceAreaHint = evaluation.recommendedOptionalFields.length > 0;

  if (!cleanLlmReply || hallucinatedCreation) {
    const askList = needsServiceAreaHint
      ? [...missingLabels, 'service area (recommended for automatic partner dispatch)']
      : missingLabels;
    return `Got it — I've saved the details you provided so far. Could you please share the remaining information: ${askList.join(', ')}?`;
  }

  return cleanLlmReply;
}

/**
 * Factory for EcoTrack Autonomous Citizen Intake & Automatic Dispatch Service.
 */
export function createCitizenIntakeService({
  geminiClient = defaultGeminiClient,
  pickupContextProvider = defaultPickupContextProvider,
  createPickupFn = defaultCreatePickupRequest,
  query = defaultQuery,
  isDatabaseConfigured = defaultIsDatabaseConfigured,
  logger = defaultAiLogger,
} = {}) {
  // Per-process idempotency guard: prevents duplicate submissions on concurrent
  // double-clicks or rapid retries even before DB commit completes.
  const inFlightConfirmations = new Map();
  const completedConfirmations = new Map();
  const MAX_CACHED_CONFIRMATIONS = 500;

  function cacheCompletedConfirmation(compositeKey, result) {
    if (completedConfirmations.size >= MAX_CACHED_CONFIRMATIONS) {
      const oldestKey = completedConfirmations.keys().next().value;
      if (oldestKey) {
        completedConfirmations.delete(oldestKey);
      }
    }
    completedConfirmations.set(compositeKey, result);
  }

  async function loadActiveCategories() {
    if (!isDatabaseConfigured()) {
      return { categories: [...FALLBACK_CATEGORIES], source: 'fallback' };
    }
    try {
      const res = await query(
        `SELECT id, code, name, description
         FROM ewaste_categories
         WHERE is_active = TRUE
         ORDER BY name ASC`
      );
      if (Array.isArray(res?.rows) && res.rows.length > 0) {
        return {
          categories: res.rows.map((r) => ({
            id: r.id,
            code: r.code,
            name: r.name,
            description: r.description || null,
          })),
          source: 'database',
        };
      }
    } catch {
      // Safe read-only fallback when DB is temporarily unavailable during conversational draft collection
    }
    return { categories: [...FALLBACK_CATEGORIES], source: 'fallback' };
  }

  /**
   * Processes one conversational turn of Citizen AI Pickup Intake.
   * Never mutates business tables and never creates a pickup request.
   */
  async function processCitizenIntakeTurn({
    user,
    message,
    draftPickup = {},
    conversationHistory = [],
    referenceDate = new Date(),
  }) {
    const startedAt = Date.now();

    if (!user || !user.id || user.role !== ROLES.CITIZEN) {
      throw createIntakeError(
        403,
        'Only authenticated Citizens can use the Conversational Pickup Intake workflow.',
        'AI_ROLE_FORBIDDEN'
      );
    }

    const geminiConfig = geminiClient.getConfigurationStatus();
    if (!geminiConfig.configured) {
      const latencyMs = Date.now() - startedAt;
      await logger.recordExecution({
        userId: user.id,
        userRole: user.role,
        agentId: AGENT_IDS.GENERAL_ASSISTANT,
        agentName: 'EcoTrack General Assistant (Citizen Intake)',
        prompt: message,
        answer: null,
        structuredResponse: {
          error: true,
          code: 'AI_NOT_CONFIGURED',
          sanitizedMessage: 'GEMINI_API_KEY is not configured on the server.',
        },
        executionStatus: 'UNCONFIGURED',
        model: geminiConfig.model,
        latencyMs,
        errorCode: 'AI_NOT_CONFIGURED',
      });
      throw createIntakeError(
        503,
        'Gemini AI is not configured on the server. Set GEMINI_API_KEY in server environment variables to enable conversational pickup intake.',
        'AI_NOT_CONFIGURED'
      );
    }

    const { categories } = await loadActiveCategories();
    const todayIso = getTodayIso(referenceDate);

    // Sanitize existing draft before passing to Gemini
    const sanitizedCurrentDraft = mergeCitizenIntakeDraft(draftPickup, {}, categories);
    const systemInstruction = buildIntakeSystemPrompt({
      categories,
      todayIso,
      currentDraft: sanitizedCurrentDraft,
    });

    const historyText = Array.isArray(conversationHistory) && conversationHistory.length > 0
      ? conversationHistory
          .slice(-8)
          .map(
            (turn) =>
              `${turn.role === 'assistant' ? 'Assistant' : 'Citizen'}: ${String(turn.content || '').slice(0, 400)}`
          )
          .join('\n')
      : 'None';

    const structuredPrompt = `RECENT CONVERSATION:\n${historyText}\n\nLATEST CITIZEN MESSAGE:\n${message}`;

    let modelUsed = geminiConfig.model;
    let parsedLlmOutput = null;

    try {
      const llmResult = await geminiClient.generateStructuredResponse({
        prompt: structuredPrompt,
        systemInstruction,
        responseSchema: CITIZEN_INTAKE_RESPONSE_SCHEMA,
      });
      modelUsed = llmResult?.model || geminiConfig.model;

      const rawText = typeof llmResult?.rawText === 'string' ? llmResult.rawText.trim() : '';
      if (!rawText) {
        throw createIntakeError(
          502,
          'AI provider returned an empty intake extraction response.',
          'AI_INVALID_RESPONSE'
        );
      }

      try {
        parsedLlmOutput = JSON.parse(rawText);
      } catch {
        throw createIntakeError(
          502,
          'AI provider returned malformed JSON during citizen pickup intake.',
          'AI_INVALID_RESPONSE'
        );
      }

      if (!parsedLlmOutput || typeof parsedLlmOutput !== 'object' || Array.isArray(parsedLlmOutput)) {
        throw createIntakeError(
          502,
          'AI provider response did not match the citizen intake schema.',
          'AI_INVALID_RESPONSE'
        );
      }
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const classified = classifyGeminiError(error, {
        model: error?.model || geminiConfig.model,
        timeoutMs: geminiConfig.timeoutMs,
      });

      await logger.recordExecution({
        userId: user.id,
        userRole: user.role,
        agentId: AGENT_IDS.GENERAL_ASSISTANT,
        agentName: 'EcoTrack General Assistant (Citizen Intake)',
        prompt: message,
        answer: null,
        structuredResponse: {
          error: true,
          ...(classified.diagnostics || {
            code: classified.code || 'AI_PROVIDER_ERROR',
            sanitizedMessage: classified.message,
          }),
        },
        executionStatus: 'PROVIDER_ERROR',
        model: classified.model || geminiConfig.model,
        latencyMs,
        errorCode: classified.category || classified.code || 'AI_PROVIDER_ERROR',
      });

      throw classified;
    }

    // Merge newly extracted fields deterministically into draft
    const mergedDraft = mergeCitizenIntakeDraft(
      sanitizedCurrentDraft,
      parsedLlmOutput.extractedFields || {},
      categories
    );

    // Fetch citizen's recent pickups via existing read-only context provider for duplicate detection
    let recentCitizenPickups = [];
    try {
      const ctx = await pickupContextProvider.getPickupValidationContext({
        user,
        draftPickup: mergedDraft,
        prompt: 'Validate conversational citizen pickup intake draft',
      });
      recentCitizenPickups = Array.isArray(ctx?.recentCitizenPickups)
        ? ctx.recentCitizenPickups
        : [];
    } catch {
      recentCitizenPickups = [];
    }

    const evaluation = evaluateCitizenIntakeDraft({
      draft: mergedDraft,
      recentCitizenPickups,
      user,
      referenceDate,
    });

    const assistantReply = buildAuthoritativeAssistantReply({
      llmReply: parsedLlmOutput.assistantReply,
      evaluation,
      draft: mergedDraft,
    });

    const suggestedQuickReplies = Array.isArray(parsedLlmOutput.suggestedQuickReplies)
      ? parsedLlmOutput.suggestedQuickReplies
          .filter((item) => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 140))
          .slice(0, 3)
      : [];

    const latencyMs = Date.now() - startedAt;

    const auditRecord = await logger.recordExecution({
      userId: user.id,
      userRole: user.role,
      agentId: AGENT_IDS.GENERAL_ASSISTANT,
      agentName: 'EcoTrack General Assistant (Citizen Intake)',
      prompt: message,
      answer: assistantReply,
      structuredResponse: {
        workflow: 'CITIZEN_CONVERSATIONAL_INTAKE',
        stage: evaluation.stage,
        readyToConfirm: evaluation.readyToConfirm,
        draftPickup: mergedDraft,
        missingRequiredFields: evaluation.missingRequiredFields.map((m) => m.field),
        validationStatus: evaluation.validationReport.validationStatus,
      },
      executionStatus: 'COMPLETED',
      model: modelUsed,
      latencyMs,
    });

    return {
      id: auditRecord.id,
      workflow: 'CITIZEN_CONVERSATIONAL_INTAKE',
      stage: evaluation.stage,
      readyToConfirm: evaluation.readyToConfirm,
      assistantReply,
      suggestedQuickReplies,
      draftPickup: mergedDraft,
      missingRequiredFields: evaluation.missingRequiredFields,
      recommendedOptionalFields: evaluation.recommendedOptionalFields,
      invalidFieldReasons: evaluation.invalidFieldReasons,
      blockingWarnings: evaluation.blockingWarnings,
      validationReport: evaluation.validationReport,
      confirmationSummary: evaluation.confirmationSummary,
      availableCategories: categories,
      model: modelUsed,
      latencyMs,
      createdAt: auditRecord.createdAt,
    };
  }

  /**
   * Explicitly confirms a validated Citizen intake draft, creates the real
   * pickup request via the authoritative pickupService (which executes Stage 9
   * automatic partner dispatch inside a PostgreSQL transaction), and prevents
   * duplicate submissions via per-citizen idempotency keys.
   */
  async function confirmCitizenIntakePickup({
    user,
    draftPickup,
    idempotencyKey,
    confirmed,
    referenceDate = new Date(),
  }) {
    const startedAt = Date.now();

    if (!user || !user.id || user.role !== ROLES.CITIZEN) {
      throw createIntakeError(
        403,
        'Only authenticated Citizens are authorized to confirm and submit pickup requests.',
        'AI_ROLE_FORBIDDEN'
      );
    }

    if (confirmed !== true) {
      throw createIntakeError(
        400,
        'Explicit citizen confirmation (confirmed: true) is required before creating a pickup request.',
        'AI_CONFIRMATION_REQUIRED'
      );
    }

    if (
      typeof idempotencyKey !== 'string' ||
      !/^[A-Za-z0-9_-]{8,128}$/.test(idempotencyKey.trim())
    ) {
      throw createIntakeError(
        400,
        'A valid idempotencyKey (8–128 alphanumeric, hyphen, or underscore characters) is required to prevent duplicate pickup creation.',
        'AI_IDEMPOTENCY_KEY_REQUIRED'
      );
    }

    if (!draftPickup || typeof draftPickup !== 'object' || Array.isArray(draftPickup)) {
      throw createIntakeError(
        400,
        'A complete pickup draft object is required for confirmation.',
        'AI_INVALID_DRAFT'
      );
    }

    // Strictly block any forged citizenId / userId / status / assignedPartnerId / EPR fields
    const forbiddenInDraft = findForbiddenFields(draftPickup, [
      ...FORBIDDEN_CITIZEN_PICKUP_FIELDS,
      'userId',
      'user_id',
      'role',
      'userRole',
    ]);
    if (forbiddenInDraft.length > 0) {
      throw createIntakeError(
        403,
        'Pickup draft contains restricted fields (such as citizenId, userId, status, or assignedPartnerId) that citizens cannot set.',
        'AI_FORBIDDEN_FIELDS',
        { restrictedFields: forbiddenInDraft }
      );
    }

    const cleanKey = idempotencyKey.trim();
    const compositeKey = `${user.id}:${cleanKey}`;

    // 1. Check in-process completed cache (idempotent replay)
    if (completedConfirmations.has(compositeKey)) {
      const cached = completedConfirmations.get(compositeKey);
      return {
        ...cached,
        idempotentReplay: true,
      };
    }

    // 2. Join in-flight confirmation if user double-clicked rapidly
    if (inFlightConfirmations.has(compositeKey)) {
      const inFlightResult = await inFlightConfirmations.get(compositeKey);
      return {
        ...inFlightResult,
        idempotentReplay: true,
      };
    }

    const executionPromise = (async () => {
      // Load categories so categoryCode can resolve if categoryId wasn't attached
      const { categories } = await loadActiveCategories();
      const mergedDraft = mergeCitizenIntakeDraft(draftPickup, {}, categories);

      // Build strict backend submission payload
      const submissionPayload = {
        ...(mergedDraft.categoryId ? { categoryId: mergedDraft.categoryId } : {}),
        ...(!mergedDraft.categoryId && mergedDraft.categoryCode
          ? { categoryCode: mergedDraft.categoryCode }
          : {}),
        deviceItems: mergedDraft.deviceItems,
        estimatedWeightKg: mergedDraft.estimatedWeightKg,
        preferredPickupDate: mergedDraft.preferredPickupDate,
        pickupAddress: mergedDraft.pickupAddress,
        ...(mergedDraft.pickupLatitude !== null && mergedDraft.pickupLongitude !== null
          ? {
              pickupLatitude: mergedDraft.pickupLatitude,
              pickupLongitude: mergedDraft.pickupLongitude,
            }
          : {}),
        ...(mergedDraft.serviceArea ? { serviceArea: mergedDraft.serviceArea } : {}),
        ...(mergedDraft.notes ? { notes: mergedDraft.notes } : {}),
      };

      // Step A: Authoritative backend payload validation (same validator as POST /api/v1/pickups)
      const backendCheck = validateCreatePickupPayload(submissionPayload, {
        referenceDate,
      });
      if (!backendCheck.ok) {
        throw createIntakeError(
          backendCheck.statusCode || 400,
          backendCheck.error || 'Pickup request validation failed.',
          'AI_PICKUP_VALIDATION_FAILED',
          backendCheck.details || null
        );
      }

      // Step B: Deterministic Validation Agent evaluation (including duplicate check)
      let recentCitizenPickups = [];
      try {
        const ctx = await pickupContextProvider.getPickupValidationContext({
          user,
          draftPickup: mergedDraft,
          prompt: 'Final pre-submission verification before citizen pickup creation',
        });
        recentCitizenPickups = Array.isArray(ctx?.recentCitizenPickups)
          ? ctx.recentCitizenPickups
          : [];
      } catch {
        recentCitizenPickups = [];
      }

      const evaluation = evaluateCitizenIntakeDraft({
        draft: mergedDraft,
        recentCitizenPickups,
        user,
        referenceDate,
      });

      if (
        evaluation.stage === INTAKE_STAGES.COLLECTING_DETAILS ||
        evaluation.stage === INTAKE_STAGES.VALIDATION_FAILED
      ) {
        const allErrors = [
          ...evaluation.invalidFieldReasons,
          ...(evaluation.validationReport?.errors || []),
        ];
        throw createIntakeError(
          400,
          allErrors[0] ||
            'Pickup request failed Validation Agent checks and cannot be submitted.',
          'AI_VALIDATION_AGENT_REJECTED',
          {
            validationStatus: evaluation.validationReport.validationStatus,
            errors: allErrors,
            missingRequiredFields: evaluation.missingRequiredFields,
          }
        );
      }

      if (evaluation.blockingWarnings.length > 0) {
        throw createIntakeError(
          400,
          evaluation.blockingWarnings[0] ||
            'Pickup request has unresolved Validation Agent warnings requiring attention before submission.',
          'AI_VALIDATION_NEEDS_ATTENTION',
          {
            validationStatus: evaluation.validationReport.validationStatus,
            blockingWarnings: evaluation.blockingWarnings,
          }
        );
      }

      // Step C: Create the REAL pickup request in PostgreSQL via existing pickupService,
      // strictly binding citizenId to the authenticated JWT user.id and running Stage 9 dispatch.
      let creationResult;
      try {
        creationResult = await createPickupFn({
          citizenId: user.id,
          ...backendCheck.data,
          idempotencyKey: cleanKey,
        });
      } catch (dbError) {
        const latencyMs = Date.now() - startedAt;
        await logger.recordExecution({
          userId: user.id,
          userRole: user.role,
          agentId: AGENT_IDS.GENERAL_ASSISTANT,
          agentName: 'EcoTrack General Assistant (Citizen Intake Confirm)',
          prompt: `Confirm pickup submission (${backendCheck.data.itemsSummary})`,
          answer: null,
          structuredResponse: {
            error: true,
            code: dbError?.code || 'PICKUP_CREATION_FAILED',
            sanitizedMessage:
              dbError?.statusCode && dbError.statusCode < 500
                ? dbError.message
                : 'Database error occurred while creating pickup request.',
          },
          executionStatus: 'EXECUTION_ERROR',
          model: 'deterministic-backend-service',
          latencyMs,
          errorCode: String(dbError?.code || 'PICKUP_CREATION_FAILED').slice(0, 64),
        });

        if (dbError?.statusCode && dbError.statusCode >= 400 && dbError.statusCode < 500) {
          throw dbError;
        }
        throw createIntakeError(
          dbError?.statusCode || 503,
          'Unable to create your pickup request right now because the database could not complete the transaction. No pickup was created — please try again shortly.',
          dbError?.code || 'PICKUP_DB_ERROR'
        );
      }

      const pickup = creationResult?.pickup || null;
      const dispatch = creationResult?.dispatch || {
        assigned: false,
        status: pickup?.status || 'UNASSIGNED',
        reason: 'NO_ELIGIBLE_PARTNER',
      };
      const idempotentReplay = Boolean(creationResult?.idempotentReplay);

      const isAssigned = Boolean(dispatch?.assigned && dispatch?.partner);
      const statusMessage = isAssigned
        ? 'Your e-waste pickup request has been created successfully. A collection partner has been automatically assigned.'
        : dispatch?.explanation
          ? `Your e-waste pickup request has been created successfully, but no eligible collection partner is currently available for automatic assignment. ${dispatch.explanation} Your request is queued as UNASSIGNED.`
          : 'Your e-waste pickup request has been created successfully, but no eligible collection partner is currently available for automatic assignment. Your request is queued as UNASSIGNED and an administrator has been notified.';

      const latencyMs = Date.now() - startedAt;

      const auditRecord = await logger.recordExecution({
        userId: user.id,
        userRole: user.role,
        agentId: AGENT_IDS.GENERAL_ASSISTANT,
        agentName: 'EcoTrack General Assistant (Citizen Intake Confirm)',
        prompt: `Confirmed pickup intake (${pickup?.requestCode || backendCheck.data.itemsSummary})`,
        answer: statusMessage,
        structuredResponse: {
          workflow: 'CITIZEN_INTAKE_CONFIRMED',
          pickupId: pickup?.id || null,
          requestCode: pickup?.requestCode || null,
          pickupStatus: pickup?.status || null,
          dispatchAssigned: isAssigned,
          assignedPartnerName: dispatch?.partner?.fullName || null,
          idempotentReplay,
        },
        executionStatus: 'COMPLETED',
        model: 'stage9-auto-dispatch',
        latencyMs,
      });

      const responsePayload = {
        success: true,
        created: true,
        idempotentReplay,
        workflow: 'CITIZEN_INTAKE_CONFIRMED',
        auditId: auditRecord.id,
        statusMessage,
        pickup,
        dispatch,
        validationReport: evaluation.validationReport,
        latencyMs,
        createdAt: auditRecord.createdAt,
      };

      cacheCompletedConfirmation(compositeKey, responsePayload);
      return responsePayload;
    })();

    inFlightConfirmations.set(compositeKey, executionPromise);
    try {
      return await executionPromise;
    } finally {
      inFlightConfirmations.delete(compositeKey);
    }
  }

  return {
    processCitizenIntakeTurn,
    confirmCitizenIntakePickup,
  };
}

export const defaultCitizenIntakeService = createCitizenIntakeService();
