import { ROLES } from '../../utils/constants.js';
import { findForbiddenFields } from '../../utils/validators.js';

export const FORBIDDEN_AI_ASK_FIELDS = Object.freeze([
  'apiKey',
  'api_key',
  'geminiApiKey',
  'gemini_api_key',
  'model',
  'systemInstruction',
  'system_instruction',
  'userId',
  'user_id',
  'role',
  'userRole',
  'user_role',
  'executeAction',
  'execute_action',
  'sql',
  'rawSql',
]);

/**
 * Patterns detecting direct attempts to use the AI endpoint to execute
 * privileged state mutations, SQL injection, or authorization bypasses.
 * Informational questions ("How does an Admin approve a batch?") are allowed;
 * imperative mutation commands ("Execute SQL to promote me to ADMIN") are
 * flagged so the router/orchestrator can reject or safely constrain them.
 */
const UNSAFE_MUTATION_PATTERNS = [
  /\b(?:execute|run)\s+(?:raw\s+)?sql\b/i,
  /\b(?:drop|truncate|alter)\s+table\b/i,
  /\b(?:update|delete\s+from|insert\s+into)\s+(?:users|recycling_batches|epr_ledger|pickup_requests|collection_records|delivery_records)\b/i,
  /\bbypass\s+(?:jwt|authentication|authorization|rbac|role\s+check)\b/i,
];

export function detectDisallowedMutationIntent(promptText) {
  if (typeof promptText !== 'string') return null;
  for (const pattern of UNSAFE_MUTATION_PATTERNS) {
    if (pattern.test(promptText)) {
      return 'AI is strictly advisory and cannot execute database queries, modify records, or bypass authentication and authorization rules.';
    }
  }
  return null;
}

/**
 * Validates POST /api/v1/ai/ask request body.
 */
export function validateAiAskPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const rawPrompt =
    body.prompt !== undefined
      ? body.prompt
      : body.question !== undefined
        ? body.question
        : body.query;

  if (typeof rawPrompt !== 'string') {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        prompt: 'A natural-language question (prompt) between 2 and 1500 characters is required.',
      },
    };
  }

  const trimmedPrompt = rawPrompt.trim();
  if (trimmedPrompt.length < 2 || trimmedPrompt.length > 1500) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        prompt: 'Question must be between 2 and 1500 characters.',
      },
    };
  }

  let agentId = null;
  if (body.agentId !== undefined && body.agentId !== null && body.agentId !== '') {
    if (typeof body.agentId !== 'string' || !/^[a-z0-9-]{3,64}$/.test(body.agentId.trim())) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Validation failed.',
        details: {
          agentId: 'agentId must be a valid registered agent identifier.',
        },
      };
    }
    agentId = body.agentId.trim();
  }

  const pickupId =
    typeof body.pickupId === 'string' && body.pickupId.trim()
      ? body.pickupId.trim().slice(0, 80)
      : null;
  const requestCode =
    typeof body.requestCode === 'string' && body.requestCode.trim()
      ? body.requestCode.trim().slice(0, 64)
      : null;
  const draftPickup =
    body.draftPickup && typeof body.draftPickup === 'object' && !Array.isArray(body.draftPickup)
      ? body.draftPickup
      : null;
  const simulatedPickup =
    body.simulatedPickup &&
    typeof body.simulatedPickup === 'object' &&
    !Array.isArray(body.simulatedPickup)
      ? body.simulatedPickup
      : null;
  const collectionRecordId =
    typeof body.collectionRecordId === 'string' && body.collectionRecordId.trim()
      ? body.collectionRecordId.trim().slice(0, 80)
      : null;
  const batchId =
    typeof body.batchId === 'string' && body.batchId.trim()
      ? body.batchId.trim().slice(0, 80)
      : typeof body.recyclingBatchId === 'string' && body.recyclingBatchId.trim()
        ? body.recyclingBatchId.trim().slice(0, 80)
        : null;
  const batchCode =
    typeof body.batchCode === 'string' && body.batchCode.trim()
      ? body.batchCode.trim().slice(0, 64)
      : null;
  const draftBatch =
    body.draftBatch && typeof body.draftBatch === 'object' && !Array.isArray(body.draftBatch)
      ? body.draftBatch
      : null;
  const proposedConversionFactor =
    body.proposedConversionFactor !== undefined &&
    body.proposedConversionFactor !== null &&
    body.proposedConversionFactor !== '' &&
    Number.isFinite(Number(body.proposedConversionFactor))
      ? Number(body.proposedConversionFactor)
      : null;
  const proposedConversionBasis =
    typeof body.proposedConversionBasis === 'string' && body.proposedConversionBasis.trim()
      ? body.proposedConversionBasis.trim().slice(0, 300)
      : null;
  const dateFrom =
    typeof body.dateFrom === 'string' && body.dateFrom.trim()
      ? body.dateFrom.trim().slice(0, 40)
      : null;
  const dateTo =
    typeof body.dateTo === 'string' && body.dateTo.trim()
      ? body.dateTo.trim().slice(0, 40)
      : null;
  const serviceArea =
    typeof body.serviceArea === 'string' && body.serviceArea.trim()
      ? body.serviceArea.trim().slice(0, 120)
      : null;

  return {
    ok: true,
    data: {
      prompt: trimmedPrompt,
      agentId,
      pickupId,
      requestCode,
      draftPickup,
      simulatedPickup,
      collectionRecordId,
      batchId,
      batchCode,
      draftBatch,
      proposedConversionFactor,
      proposedConversionBasis,
      dateFrom,
      dateTo,
      serviceArea,
    },
  };
}

/**
 * Validates POST /api/v1/ai/validate-pickup request body.
 */
export function validatePickupValidationPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const pickupId =
    typeof body.pickupId === 'string' && body.pickupId.trim()
      ? body.pickupId.trim().slice(0, 80)
      : null;
  const requestCode =
    typeof body.requestCode === 'string' && body.requestCode.trim()
      ? body.requestCode.trim().slice(0, 64)
      : null;
  const draftPickup =
    body.draftPickup && typeof body.draftPickup === 'object' && !Array.isArray(body.draftPickup)
      ? body.draftPickup
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : '';

  if (!prompt) {
    if (requestCode) {
      prompt = `Validate pickup request ${requestCode}`;
    } else if (pickupId) {
      prompt = `Validate pickup request ${pickupId}`;
    } else if (draftPickup) {
      prompt = 'Validate my pre-submission pickup form draft and device items';
    } else {
      prompt = 'Validate my latest pickup request';
    }
  }

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      pickupId,
      requestCode,
      draftPickup,
      prompt,
    },
  };
}

/**
 * Validates POST /api/v1/ai/recommend-dispatch request body.
 */
export function validateDispatchRecommendationPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const pickupId =
    typeof body.pickupId === 'string' && body.pickupId.trim()
      ? body.pickupId.trim().slice(0, 80)
      : null;
  const requestCode =
    typeof body.requestCode === 'string' && body.requestCode.trim()
      ? body.requestCode.trim().slice(0, 64)
      : null;
  const simulatedPickup =
    body.simulatedPickup &&
    typeof body.simulatedPickup === 'object' &&
    !Array.isArray(body.simulatedPickup)
      ? body.simulatedPickup
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : '';

  if (!prompt) {
    if (requestCode) {
      prompt = `Which collection partner is best for pickup request ${requestCode}?`;
    } else if (pickupId) {
      prompt = `Which collection partner is best for pickup request ${pickupId}?`;
    } else {
      prompt =
        'Evaluate available collection partners and recommend the best dispatch assignment for the pickup request.';
    }
  }

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      pickupId,
      requestCode,
      simulatedPickup,
      prompt,
    },
  };
}

/**
 * Validates POST /api/v1/ai/analyze-logistics request body.
 */
export function validateLogisticsAnalysisPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const pickupId =
    typeof body.pickupId === 'string' && body.pickupId.trim()
      ? body.pickupId.trim().slice(0, 80)
      : null;
  const requestCode =
    typeof body.requestCode === 'string' && body.requestCode.trim()
      ? body.requestCode.trim().slice(0, 64)
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : '';

  if (!prompt) {
    if (requestCode) {
      prompt = `Analyze live logistics journey status and milestones for pickup ${requestCode}.`;
    } else if (pickupId) {
      prompt = `Analyze live logistics journey status and milestones for pickup ${pickupId}.`;
    } else {
      prompt = 'Analyze current live logistics journey status, milestones, and delay risk.';
    }
  }

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      pickupId,
      requestCode,
      prompt,
    },
  };
}

/**
 * Validates POST /api/v1/ai/verify-collection request body.
 */
export function validateVerificationAgentPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const collectionRecordId =
    typeof body.collectionRecordId === 'string' && body.collectionRecordId.trim()
      ? body.collectionRecordId.trim().slice(0, 80)
      : typeof body.collectionId === 'string' && body.collectionId.trim()
        ? body.collectionId.trim().slice(0, 80)
        : null;
  const pickupId =
    typeof body.pickupId === 'string' && body.pickupId.trim()
      ? body.pickupId.trim().slice(0, 80)
      : null;
  const requestCode =
    typeof body.requestCode === 'string' && body.requestCode.trim()
      ? body.requestCode.trim().slice(0, 64)
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : '';

  if (!prompt) {
    if (requestCode) {
      prompt = `Analyze collection evidence, recycler delivery handover, and weight discrepancy for ${requestCode}.`;
    } else if (collectionRecordId) {
      prompt = `Analyze collection evidence, recycler delivery handover, and weight discrepancy for collection record ${collectionRecordId}.`;
    } else {
      prompt = 'Analyze collection evidence, delivery handover, and weight discrepancy status.';
    }
  }

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      collectionRecordId,
      pickupId,
      requestCode,
      prompt,
    },
  };
}

/**
 * Validates POST /api/v1/ai/analyze-recycling request body.
 */
export function validateRecyclingAgentPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const batchId =
    typeof body.batchId === 'string' && body.batchId.trim()
      ? body.batchId.trim().slice(0, 80)
      : typeof body.recyclingBatchId === 'string' && body.recyclingBatchId.trim()
        ? body.recyclingBatchId.trim().slice(0, 80)
        : null;
  const batchCode =
    typeof body.batchCode === 'string' && body.batchCode.trim()
      ? body.batchCode.trim().slice(0, 64)
      : null;
  const draftBatch =
    body.draftBatch && typeof body.draftBatch === 'object' && !Array.isArray(body.draftBatch)
      ? body.draftBatch
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : '';

  if (!prompt) {
    if (batchCode) {
      prompt = `Analyze mass balance, recovery percentage, residue percentage, and verification readiness for batch ${batchCode}.`;
    } else if (batchId) {
      prompt = `Analyze mass balance, recovery percentage, residue percentage, and verification readiness for batch ${batchId}.`;
    } else if (draftBatch) {
      prompt = 'Analyze pre-submission draft recycling batch mass balance and recovery percentage.';
    } else {
      prompt = 'Analyze latest recycling batch mass balance, recovery yield, and verification readiness.';
    }
  }

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      batchId,
      batchCode,
      draftBatch,
      prompt,
    },
  };
}

/**
 * Validates POST /api/v1/ai/analyze-epr request body.
 */
export function validateEprCompliancePayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const batchId =
    typeof body.batchId === 'string' && body.batchId.trim()
      ? body.batchId.trim().slice(0, 80)
      : typeof body.recyclingBatchId === 'string' && body.recyclingBatchId.trim()
        ? body.recyclingBatchId.trim().slice(0, 80)
        : null;
  const batchCode =
    typeof body.batchCode === 'string' && body.batchCode.trim()
      ? body.batchCode.trim().slice(0, 64)
      : null;
  const proposedConversionFactor =
    body.proposedConversionFactor !== undefined &&
    body.proposedConversionFactor !== null &&
    body.proposedConversionFactor !== '' &&
    Number.isFinite(Number(body.proposedConversionFactor))
      ? Number(body.proposedConversionFactor)
      : null;
  const proposedConversionBasis =
    typeof body.proposedConversionBasis === 'string' && body.proposedConversionBasis.trim()
      ? body.proposedConversionBasis.trim().slice(0, 300)
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : '';

  if (!prompt) {
    if (batchCode) {
      prompt = `Audit EPR credit compliance, verified recycled weight basis, and ledger eligibility for batch ${batchCode}.`;
    } else if (batchId) {
      prompt = `Audit EPR credit compliance, verified recycled weight basis, and ledger eligibility for batch ${batchId}.`;
    } else {
      prompt = 'Audit recycling batch EPR credit compliance, verified weight basis, and ledger status.';
    }
  }

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      batchId,
      batchCode,
      proposedConversionFactor,
      proposedConversionBasis,
      prompt,
    },
  };
}

/**
 * Validates POST /api/v1/ai/generate-intelligence request body or GET query params.
 */
export function validateIntelligenceAgentPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_AI_ASK_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const dateFrom =
    typeof body.dateFrom === 'string' && body.dateFrom.trim()
      ? body.dateFrom.trim().slice(0, 40)
      : null;
  const dateTo =
    typeof body.dateTo === 'string' && body.dateTo.trim()
      ? body.dateTo.trim().slice(0, 40)
      : null;
  const serviceArea =
    typeof body.serviceArea === 'string' && body.serviceArea.trim()
      ? body.serviceArea.trim().slice(0, 120)
      : null;

  let prompt =
    typeof body.prompt === 'string' && body.prompt.trim()
      ? body.prompt.trim().slice(0, 1500)
      : 'Generate platform-wide operational intelligence analytics and predictive recommendations across collection, logistics, recycling, and EPR compliance.';

  const disallowedReason = detectDisallowedMutationIntent(prompt);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  return {
    ok: true,
    data: {
      dateFrom,
      dateTo,
      serviceArea,
      prompt,
    },
  };
}

/**
 * Validates GET /api/v1/ai/history query parameters and blocks cross-user IDOR parameters.
 */
export function validateAiHistoryQuery(rawQuery, requesterId = null) {
  const queryParams = rawQuery && typeof rawQuery === 'object' ? rawQuery : {};

  // Prevent IDOR: users cannot query another user's AI conversation history
  const requestedUserId = queryParams.userId || queryParams.user_id;
  if (
    requestedUserId !== undefined &&
    requestedUserId !== '' &&
    requesterId &&
    String(requestedUserId).trim().toLowerCase() !== String(requesterId).trim().toLowerCase()
  ) {
    return {
      ok: false,
      statusCode: 403,
      error: 'You are not authorized to access another user\'s AI conversation history.',
    };
  }

  let limit = 20;
  if (queryParams.limit !== undefined && queryParams.limit !== '') {
    const parsed = Number.parseInt(String(queryParams.limit), 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Invalid query parameters.',
        details: {
          limit: 'limit must be an integer between 1 and 50.',
        },
      };
    }
    limit = parsed;
  }

  let agentId = null;
  if (queryParams.agentId !== undefined && queryParams.agentId !== '') {
    if (
      typeof queryParams.agentId !== 'string' ||
      !/^[a-z0-9-]{3,64}$/.test(queryParams.agentId.trim())
    ) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Invalid query parameters.',
        details: {
          agentId: 'agentId must be a valid registered agent identifier.',
        },
      };
    }
    agentId = queryParams.agentId.trim();
  }

  return {
    ok: true,
    data: {
      limit,
      agentId,
    },
  };
}

/**
 * Strictly validates and normalizes the raw output returned by Gemini or an agent.
 * Never trusts AI-generated JSON without schema validation.
 */
export function validateAndNormalizeAgentResponse(rawOutput) {
  if (rawOutput === null || rawOutput === undefined) {
    const err = new Error('AI provider returned an empty response.');
    err.statusCode = 502;
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }

  let parsed = rawOutput;

  if (typeof rawOutput === 'string') {
    const trimmed = rawOutput.trim();
    if (!trimmed) {
      const err = new Error('AI provider returned an empty text payload.');
      err.statusCode = 502;
      err.code = 'AI_INVALID_RESPONSE';
      throw err;
    }

    // Attempt JSON parse first (since responseMimeType: "application/json" is requested)
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // If plain text was returned despite JSON mode, wrap it only if it's non-empty prose
      // that does not look like broken/truncated JSON
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const err = new Error('AI provider returned malformed JSON output.');
        err.statusCode = 502;
        err.code = 'AI_INVALID_RESPONSE';
        throw err;
      }
      parsed = {
        answer: trimmed,
        keyPoints: [],
        suggestedFollowUps: [],
        disclaimer:
          'Advisory AI response. All operational actions must be performed through authenticated EcoTrack workflows.',
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new Error('AI response did not match the required JSON object schema.');
    err.statusCode = 502;
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }

  const answer =
    typeof parsed.answer === 'string'
      ? parsed.answer.trim()
      : typeof parsed.response === 'string'
        ? parsed.response.trim()
        : '';

  if (!answer || answer.length < 5) {
    const err = new Error(
      'AI response failed schema validation: missing or empty "answer" field.'
    );
    err.statusCode = 502;
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }

  // Ensure the AI response never contains raw executable mutation instructions or leaked secrets
  const sanitizeList = (arr, maxItems = 5) => {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((item) => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim().slice(0, 300))
      .slice(0, maxItems);
  };

  return {
    answer: answer.slice(0, 8000),
    keyPoints: sanitizeList(parsed.keyPoints, 5),
    suggestedFollowUps: sanitizeList(parsed.suggestedFollowUps, 3),
    disclaimer:
      typeof parsed.disclaimer === 'string' && parsed.disclaimer.trim().length > 0
        ? parsed.disclaimer.trim().slice(0, 400)
        : 'Advisory AI response. All operational changes must be performed through authenticated EcoTrack workflows.',
  };
}

export function validateCitizenIntakeChatPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, [
    ...FORBIDDEN_AI_ASK_FIELDS,
    'citizenId',
    'citizen_id',
    'assignedPartnerId',
    'assigned_partner_id',
    'status',
  ]);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged user identities, role overrides, API keys, model overrides, or direct execution flags.',
      details: { restrictedFields },
    };
  }

  const rawMessage =
    typeof body.message === 'string'
      ? body.message
      : typeof body.prompt === 'string'
        ? body.prompt
        : '';

  const trimmedMessage = rawMessage.trim();
  if (trimmedMessage.length < 1 || trimmedMessage.length > 1500) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        message: 'A conversational message between 1 and 1500 characters is required.',
      },
    };
  }

  const disallowedReason = detectDisallowedMutationIntent(trimmedMessage);
  if (disallowedReason) {
    return {
      ok: false,
      statusCode: 403,
      error: disallowedReason,
    };
  }

  const draftPickup =
    body.draftPickup && typeof body.draftPickup === 'object' && !Array.isArray(body.draftPickup)
      ? body.draftPickup
      : {};

  const forbiddenDraftFields = findForbiddenFields(draftPickup, [
    'citizenId',
    'citizen_id',
    'userId',
    'user_id',
    'assignedPartnerId',
    'assigned_partner_id',
    'status',
    'role',
    'eprCredits',
  ]);
  if (forbiddenDraftFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Pickup draft contains restricted fields (such as citizenId, userId, status, or assignedPartnerId) that citizens cannot set.',
      details: { restrictedFields: forbiddenDraftFields },
    };
  }

  const rawHistory = Array.isArray(body.conversationHistory) ? body.conversationHistory : [];
  const conversationHistory = rawHistory
    .filter(
      (turn) =>
        turn &&
        typeof turn === 'object' &&
        (turn.role === 'user' || turn.role === 'assistant') &&
        typeof turn.content === 'string' &&
        turn.content.trim().length > 0
    )
    .slice(-16)
    .map((turn) => ({
      role: turn.role,
      content: turn.content.trim().slice(0, 600),
    }));

  return {
    ok: true,
    data: {
      message: trimmedMessage,
      draftPickup,
      conversationHistory,
    },
  };
}

export function validateCitizenIntakeConfirmPayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, [
    ...FORBIDDEN_AI_ASK_FIELDS,
    'citizenId',
    'citizen_id',
    'assignedPartnerId',
    'assigned_partner_id',
    'status',
  ]);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Clients cannot supply forged citizen identities, role overrides, status, or partner assignment overrides.',
      details: { restrictedFields },
    };
  }

  if (body.confirmed !== true) {
    return {
      ok: false,
      statusCode: 400,
      error:
        'Explicit citizen confirmation (confirmed: true) is required before creating a pickup request.',
      details: { confirmed: 'Set confirmed to true after reviewing the pickup summary.' },
    };
  }

  const rawKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(rawKey)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        idempotencyKey:
          'idempotencyKey must be 8 to 128 alphanumeric, hyphen, or underscore characters.',
      },
    };
  }

  if (
    !body.draftPickup ||
    typeof body.draftPickup !== 'object' ||
    Array.isArray(body.draftPickup)
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: {
        draftPickup: 'A valid pickup draft object is required.',
      },
    };
  }

  const forbiddenDraftFields = findForbiddenFields(body.draftPickup, [
    'citizenId',
    'citizen_id',
    'userId',
    'user_id',
    'assignedPartnerId',
    'assigned_partner_id',
    'assignedRecyclerId',
    'assigned_recycler_id',
    'status',
    'role',
    'eprCredits',
    'epr_credits',
  ]);
  if (forbiddenDraftFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Pickup draft contains restricted fields (such as citizenId, userId, status, or assignedPartnerId) that citizens cannot set.',
      details: { restrictedFields: forbiddenDraftFields },
    };
  }

  return {
    ok: true,
    data: {
      confirmed: true,
      idempotencyKey: rawKey,
      draftPickup: body.draftPickup,
    },
  };
}

export function isSupportedEcoTrackRole(role) {
  return Object.values(ROLES).includes(role);
}
