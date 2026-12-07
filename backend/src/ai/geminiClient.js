import { GoogleGenAI, Type } from '@google/genai';
import { env } from '../config/env.js';

export const ALLOWED_GEMINI_MODELS = Object.freeze([
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';

export const FALLBACK_MODEL_CANDIDATES = Object.freeze([
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
]);

export const AI_ERROR_CATEGORIES = Object.freeze({
  INVALID_API_KEY: 'INVALID_API_KEY',
  MODEL_NOT_FOUND: 'MODEL_NOT_FOUND',
  MODEL_ACCESS_DENIED: 'MODEL_ACCESS_DENIED',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  RATE_LIMITED: 'RATE_LIMITED',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  REQUEST_TIMEOUT: 'REQUEST_TIMEOUT',
  INVALID_MODEL_RESPONSE: 'INVALID_MODEL_RESPONSE',
  UNKNOWN_PROVIDER_ERROR: 'UNKNOWN_PROVIDER_ERROR',
});

/**
 * Response schema enforced on Gemini structured JSON outputs for the
 * EcoTrack Phase 1 AI Orchestrator.
 */
export const ADVISORY_RESPONSE_SCHEMA = Object.freeze({
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Comprehensive, accurate advisory answer to the user question based on EcoTrack workflows.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise bullet points summarizing key takeaways.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 relevant follow-up questions the user can ask next.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Brief reminder that EcoTrack AI is advisory only and cannot directly mutate platform records.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
});

/**
 * Cleans an API key value from common env copy-paste mistakes (leading/trailing
 * whitespace, wrapping quotes, accidental "GEMINI_API_KEY=" prefix, or newlines)
 * while recording safe non-secret formatting diagnostics.
 */
export function inspectAndSanitizeApiKey(rawKey) {
  const original = typeof rawKey === 'string' ? rawKey : '';
  const hasLeadingOrTrailingWhitespace = original !== original.trim();
  const hasNewlines = /[\r\n]/.test(original);

  let cleaned = original.trim();
  const hasEnvKeyPrefix = /^(?:GEMINI_)?API_KEY\s*=/i.test(cleaned);
  if (hasEnvKeyPrefix) {
    cleaned = cleaned.replace(/^(?:GEMINI_)?API_KEY\s*=\s*/i, '').trim();
  }

  const hasWrappingQuotes =
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"));
  if (hasWrappingQuotes && cleaned.length >= 2) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  cleaned = cleaned.replace(/[\r\n]+/g, '').trim();

  const looksLikeModelName = /^(?:models\/)?(?:gemini|gemma|learnlm)-/i.test(cleaned);
  const isPlaceholder =
    !cleaned ||
    looksLikeModelName ||
    /^(your_.*|replace_.*|my_.*api_key.*|enter_.*|placeholder.*|changeme|<.*>|null|undefined|none|false)$/i.test(
      cleaned
    );

  const looksLikeGoogleApiKey = /^AIza[0-9A-Za-z_-]{20,}$/.test(cleaned);
  const configured = Boolean(!isPlaceholder && cleaned.length >= 10);

  return {
    apiKey: isPlaceholder ? '' : cleaned,
    configured,
    diagnostics: {
      present: Boolean(original && original.length > 0),
      configured,
      length: isPlaceholder ? 0 : cleaned.length,
      hasLeadingOrTrailingWhitespace,
      hasNewlines,
      hasWrappingQuotes,
      hasEnvKeyPrefix,
      isPlaceholder: Boolean(original && isPlaceholder),
      looksLikeModelName,
      looksLikeGoogleApiKey,
    },
  };
}

/**
 * Sanitizes any provider error message so that API keys, bearer tokens, or
 * sensitive query parameters can never leak into logs, database rows, or client JSON.
 */
export function sanitizeProviderMessage(text, apiKeyToRedact = '') {
  if (typeof text !== 'string' || !text.trim()) {
    return '';
  }

  let sanitized = text;
  if (apiKeyToRedact && apiKeyToRedact.length >= 6) {
    sanitized = sanitized.split(apiKeyToRedact).join('[REDACTED_KEY]');
  }

  sanitized = sanitized
    .replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED_API_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED_TOKEN]')
    .replace(/(x-goog-api-key["'\s:=]+)[^\s"',}]+/gi, '$1[REDACTED]');

  return sanitized.trim().slice(0, 600);
}

/**
 * Resolves a safe, supported Gemini model name from GEMINI_MODEL.
 * - Normalizes quotes, whitespace, and leading "models/" prefix.
 * - Detects if GEMINI_MODEL was accidentally set to an API key (e.g. "AIza...")
 *   or a non-model string, redacts the value so it is never echoed in status,
 *   logs, or database records, and falls back to DEFAULT_GEMINI_MODEL.
 */
export function resolveConfiguredModel(rawModel = env.ai?.model) {
  let candidate = typeof rawModel === 'string' ? rawModel.trim() : '';
  if (
    (candidate.startsWith('"') && candidate.endsWith('"')) ||
    (candidate.startsWith("'") && candidate.endsWith("'"))
  ) {
    candidate = candidate.slice(1, -1).trim();
  }
  if (/^GEMINI_MODEL\s*=/i.test(candidate)) {
    candidate = candidate.replace(/^GEMINI_MODEL\s*=\s*/i, '').trim();
  }
  if (/^models\//i.test(candidate)) {
    candidate = candidate.replace(/^models\//i, '').trim();
  }

  if (!candidate) {
    return {
      model: DEFAULT_GEMINI_MODEL,
      configuredModel: DEFAULT_GEMINI_MODEL,
      isFallback: false,
      warning: null,
    };
  }

  // CRITICAL SAFEGUARD: Check if GEMINI_MODEL was accidentally populated with a Google API key or secret token
  if (/^AIza[0-9A-Za-z_-]{10,}/i.test(candidate)) {
    return {
      model: DEFAULT_GEMINI_MODEL,
      configuredModel: '[REDACTED_API_KEY_IN_GEMINI_MODEL]',
      isFallback: true,
      warning: `GEMINI_MODEL environment variable was set to an API key instead of a model name; redacted value and fell back to "${DEFAULT_GEMINI_MODEL}".`,
    };
  }

  const lower = candidate.toLowerCase();
  const aliasMap = {
    'gemini-flash': DEFAULT_GEMINI_MODEL,
    'gemini-3.8-flash': 'gemini-3.8-flash',
    'gemini-4-flash': 'gemini-4-hydrogen',
    'gemini-hydrogen': 'gemini-4-hydrogen',
    'gemini-4-hydrogen': 'gemini-4-hydrogen',
    'gemini-lite': 'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite': 'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite-preview': 'gemini-3.1-flash-lite-preview',
    'gemini-3-flash-preview': 'gemini-3-flash-preview',
    'gemini-pro': 'gemini-4-neon',
    'gemini-4-neon': 'gemini-4-neon',
    'gemini-argon': 'gemini-4-argon',
    'gemini-4-argon': 'gemini-4-argon',
    'gemini-carbon': 'gemini-4-carbon',
    'gemini-4-carbon': 'gemini-4-carbon',
  };

  if (aliasMap[lower]) {
    return {
      model: aliasMap[lower],
      configuredModel: candidate,
      isFallback: false,
      warning: null,
    };
  }

  // Block deprecated / retired 1.5, 2.0, and 2.5 models explicitly
  if (/^gemini-(1\.5|2\.0|2\.5)/i.test(candidate)) {
    return {
      model: DEFAULT_GEMINI_MODEL,
      configuredModel: candidate,
      isFallback: true,
      warning: `Configured model "${candidate}" is deprecated and retired; falling back to "${DEFAULT_GEMINI_MODEL}".`,
    };
  }

  // Reject any malformed identifier that does not start with gemini- / gemma- / learnlm-
  if (!/^(?:gemini|gemma|learnlm)-[a-z0-9._-]+$/i.test(candidate)) {
    return {
      model: DEFAULT_GEMINI_MODEL,
      configuredModel: '[INVALID_MODEL_IDENTIFIER]',
      isFallback: true,
      warning: `GEMINI_MODEL contained an invalid model identifier format; falling back to "${DEFAULT_GEMINI_MODEL}".`,
    };
  }

  return {
    model: candidate,
    configuredModel: candidate,
    isFallback: false,
    warning: null,
  };
}

/**
 * Extracts structured HTTP status, provider error code, and human-readable
 * message from @google/genai ApiError or standard Error instances.
 */
export function parseUpstreamGeminiError(error, apiKeyToRedact = '') {
  const rawMessage = String(error?.message || '');
  let httpStatus = Number(error?.status || error?.statusCode || 0) || null;
  let providerCode =
    typeof error?.code === 'string' ? error.code : null;
  let upstreamMessage = rawMessage;
  let errorReason = null;

  // @google/genai ApiError often puts JSON in error.message: {"error":{"code":400,"message":"...","status":"INVALID_ARGUMENT","details":[...]}}
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart));
      const errObj = parsed?.error || parsed;
      if (errObj && typeof errObj === 'object') {
        if (!httpStatus && typeof errObj.code === 'number') {
          httpStatus = errObj.code;
        }
        if (typeof errObj.status === 'string' && errObj.status.trim()) {
          providerCode = errObj.status.trim();
        }
        if (typeof errObj.message === 'string' && errObj.message.trim()) {
          upstreamMessage = errObj.message.trim();
        }
        if (Array.isArray(errObj.details)) {
          const reasonDetail = errObj.details.find(
            (d) => d && typeof d.reason === 'string' && d.reason.trim()
          );
          if (reasonDetail) {
            errorReason = reasonDetail.reason.trim();
          }
        }
      }
    } catch {
      // Not valid JSON; keep rawMessage
    }
  }

  const combinedCode = errorReason || providerCode || null;
  const sanitizedMessage = sanitizeProviderMessage(
    upstreamMessage || 'Upstream Gemini provider error.',
    apiKeyToRedact
  );

  return {
    httpStatus,
    providerCode: combinedCode,
    errorReason,
    sanitizedMessage,
    rawCombined: sanitizeProviderMessage(
      `${combinedCode || ''} ${upstreamMessage} ${rawMessage}`,
      apiKeyToRedact
    ),
  };
}

/**
 * Classifies any Gemini SDK / provider error into one of the 9 required categories
 * and produces a safe diagnostic object + HTTP error.
 */
export function classifyGeminiError(
  error,
  {
    model = DEFAULT_GEMINI_MODEL,
    timeoutMs = 20000,
    apiKeyToRedact = '',
  } = {}
) {
  if (error?.diagnostics && error?.category) {
    return error;
  }

  const parsed = parseUpstreamGeminiError(error, apiKeyToRedact);
  const { httpStatus, providerCode, sanitizedMessage, rawCombined } = parsed;
  const resolvedModel = error?.model || model || DEFAULT_GEMINI_MODEL;

  let category = AI_ERROR_CATEGORIES.UNKNOWN_PROVIDER_ERROR;
  let statusCode = 502;
  let code = 'AI_PROVIDER_ERROR';
  let userMessage =
    'Unable to complete AI request due to an upstream provider error.';
  let suggestedAction =
    'Review the provider diagnostic message and verify GEMINI_API_KEY and GEMINI_MODEL in server configuration.';
  let timedOut = false;

  if (
    error?.code === 'AI_TIMEOUT' ||
    error?.name === 'AbortError' ||
    httpStatus === 504 ||
    /DEADLINE_EXCEEDED|timed out|request timeout/i.test(rawCombined)
  ) {
    category = AI_ERROR_CATEGORIES.REQUEST_TIMEOUT;
    statusCode = 504;
    code = 'AI_TIMEOUT';
    timedOut = true;
    userMessage = `AI request timed out after ${Math.round(
      (Number(timeoutMs) || 20000) / 1000
    )} seconds while waiting for model "${resolvedModel}".`;
    suggestedAction =
      'Retry with a concise question or increase AI_REQUEST_TIMEOUT_MS if the model is experiencing high latency.';
  } else if (
    error?.code === 'AI_INVALID_RESPONSE' ||
    /empty response payload|returned invalid JSON|missing a valid "answer"|not a valid JSON object/i.test(
      rawCombined
    )
  ) {
    category = AI_ERROR_CATEGORIES.INVALID_MODEL_RESPONSE;
    statusCode = 502;
    code = 'AI_INVALID_RESPONSE';
    userMessage = `Gemini model "${resolvedModel}" returned an incomplete or non-JSON response: ${sanitizedMessage}`;
    suggestedAction =
      'Retry your question. If the issue persists, ensure GEMINI_MODEL is set to a JSON-schema compatible model such as gemini-3.1-flash-lite.';
  } else if (
    error?.code === 'AI_NOT_CONFIGURED' ||
    httpStatus === 401 ||
    providerCode === 'API_KEY_INVALID' ||
    /API_KEY_INVALID|API key not valid|invalid api key|API_KEY_EXPIRED|API key expired|API_KEY_SERVICE_BLOCKED|UNAUTHENTICATED/i.test(
      rawCombined
    )
  ) {
    category = AI_ERROR_CATEGORIES.INVALID_API_KEY;
    statusCode = 503;
    code =
      error?.code === 'AI_NOT_CONFIGURED' ? 'AI_NOT_CONFIGURED' : 'AI_AUTH_ERROR';
    userMessage =
      error?.code === 'AI_NOT_CONFIGURED'
        ? 'Gemini AI is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets to enable live AI generation.'
        : `Gemini API key was rejected by Google Generative AI (${providerCode || 'INVALID_API_KEY'}): ${sanitizedMessage}`;
    suggestedAction =
      'Open Google AI Studio Settings > Secrets, verify that GEMINI_API_KEY contains a valid active Google Gemini API key without quotes or spaces, and restart the server.';
  } else if (
    httpStatus === 404 ||
    providerCode === 'NOT_FOUND' ||
    /NOT_FOUND|is not found for API version|no longer available to new users|model.*not found|not supported for generateContent|Unknown model/i.test(
      rawCombined
    )
  ) {
    category = AI_ERROR_CATEGORIES.MODEL_NOT_FOUND;
    statusCode = 502;
    code = 'AI_MODEL_NOT_FOUND';
    userMessage = `Configured Gemini model "${resolvedModel}" is not found or not supported by the provider: ${sanitizedMessage}`;
    suggestedAction =
      'Update GEMINI_MODEL in server environment variables to a supported model such as "gemini-3.1-flash-lite".';
  } else if (
    httpStatus === 403 ||
    providerCode === 'PERMISSION_DENIED' ||
    /PERMISSION_DENIED|does not have access|not authorized|permission denied|billing.*required/i.test(
      rawCombined
    )
  ) {
    category = AI_ERROR_CATEGORIES.MODEL_ACCESS_DENIED;
    statusCode = 503;
    code = 'AI_MODEL_ACCESS_DENIED';
    userMessage = `Access to Gemini model "${resolvedModel}" was denied for the configured API key: ${sanitizedMessage}`;
    suggestedAction =
      'Verify that the configured GEMINI_API_KEY has Generative Language API access enabled and permission to use the configured model (e.g., gemini-3.1-flash-lite).';
  } else if (
    httpStatus === 429 ||
    providerCode === 'RESOURCE_EXHAUSTED' ||
    /RESOURCE_EXHAUSTED|quota|rate limit|too many requests|429/i.test(rawCombined)
  ) {
    const isQuota =
      /quota|billing|daily limit|free_tier|limit: 0|check your plan/i.test(
        rawCombined
      );
    category = isQuota
      ? AI_ERROR_CATEGORIES.QUOTA_EXCEEDED
      : AI_ERROR_CATEGORIES.RATE_LIMITED;
    statusCode = 429;
    code = 'AI_RATE_LIMITED';
    userMessage = isQuota
      ? `Gemini API quota exceeded for model "${resolvedModel}": ${sanitizedMessage}`
      : `Gemini API rate limit reached for model "${resolvedModel}": ${sanitizedMessage}`;
    suggestedAction = isQuota
      ? 'Check your Google AI Studio / Cloud project quota and billing status, or switch GEMINI_MODEL to a model with available quota.'
      : 'Wait 15–30 seconds before sending the next AI request.';
  } else if (
    httpStatus === 500 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    providerCode === 'UNAVAILABLE' ||
    providerCode === 'INTERNAL' ||
    /UNAVAILABLE|INTERNAL|overloaded|high demand|temporarily unavailable|ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed|network error/i.test(
      rawCombined
    )
  ) {
    category = AI_ERROR_CATEGORIES.PROVIDER_UNAVAILABLE;
    statusCode = 503;
    code = 'AI_PROVIDER_ERROR';
    userMessage = `Gemini AI service is temporarily unavailable or unreachable for model "${resolvedModel}": ${sanitizedMessage}`;
    suggestedAction =
      'Wait a few moments and retry your request. Verify outbound network access if the error persists.';
  } else {
    category = AI_ERROR_CATEGORIES.UNKNOWN_PROVIDER_ERROR;
    statusCode = 502;
    code = 'AI_PROVIDER_ERROR';
    userMessage = `Gemini API request failed (${providerCode || httpStatus || 'UNKNOWN_PROVIDER_ERROR'}): ${sanitizedMessage}`;
    suggestedAction =
      'Inspect the diagnostic details below and verify GEMINI_API_KEY and GEMINI_MODEL configuration.';
  }

  const diagnostics = {
    category,
    code,
    httpStatus: httpStatus || statusCode,
    providerStatus: httpStatus,
    providerCode: providerCode || code,
    sanitizedMessage: sanitizedMessage || userMessage,
    model: resolvedModel,
    timedOut,
    suggestedAction,
  };

  const err = new Error(userMessage);
  err.statusCode = statusCode;
  err.code = code;
  err.category = category;
  err.model = resolvedModel;
  err.timedOut = timedOut;
  err.diagnostics = diagnostics;
  err.details = {
    category: diagnostics.category,
    code: diagnostics.code,
    providerStatus: diagnostics.providerStatus,
    providerCode: diagnostics.providerCode,
    sanitizedMessage: diagnostics.sanitizedMessage,
    model: diagnostics.model,
    timedOut: diagnostics.timedOut,
    suggestedAction: diagnostics.suggestedAction,
  };
  return err;
}

/**
 * Backwards-compatible wrapper around classifyGeminiError.
 */
export function normalizeGeminiError(error, timeoutMs = 20000, model = DEFAULT_GEMINI_MODEL) {
  return classifyGeminiError(error, { model, timeoutMs });
}

/**
 * Creates a server-side Gemini client wrapper with configurable API key,
 * model resolution, automatic fallback when an unsupported model alias returns
 * MODEL_NOT_FOUND, timeout protection, and DI support for unit tests.
 */
export function createGeminiClient({
  getRawApiKey = () => {
    const primary =
      process.env.GEMINI_API_KEY !== undefined
        ? process.env.GEMINI_API_KEY
        : env.ai?.apiKey || '';
    if (inspectAndSanitizeApiKey(primary).configured) {
      return primary;
    }
    const secondary = process.env.API_KEY || '';
    if (inspectAndSanitizeApiKey(secondary).configured) {
      return secondary;
    }
    return primary;
  },
  getApiKey,
  getModel = () =>
    (process.env.GEMINI_MODEL || env.ai?.model || DEFAULT_GEMINI_MODEL).trim(),
  getTimeoutMs = () => env.ai?.timeoutMs || 20000,
  enableAutoModelFallback = true,
  sdkFactory = (apiKey) =>
    new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
} = {}) {
  // Remember a verified working fallback model in memory so subsequent calls don't re-hit a 404 model
  let verifiedFallbackModel = null;

  function resolveKeyMetadata() {
    const raw =
      typeof getApiKey === 'function' ? getApiKey() : getRawApiKey();
    return inspectAndSanitizeApiKey(raw);
  }

  function getConfigurationStatus() {
    const keyMeta = resolveKeyMetadata();
    const modelInfo = resolveConfiguredModel(getModel());
    const activeModel = verifiedFallbackModel || modelInfo.model;

    return {
      configured: keyMeta.configured,
      provider: 'google-genai',
      model: activeModel,
      configuredModel: modelInfo.configuredModel,
      isModelFallback: Boolean(verifiedFallbackModel) || modelInfo.isFallback,
      warning: verifiedFallbackModel
        ? `Configured model "${modelInfo.model}" was unavailable for this API key; automatically routed to verified compatible model "${verifiedFallbackModel}".`
        : modelInfo.warning || null,
      timeoutMs: getTimeoutMs(),
      keyDiagnostics: keyMeta.diagnostics,
    };
  }

  async function callModelOnce({
    ai,
    model,
    prompt,
    systemInstruction,
    responseSchema,
    timeoutMs,
    apiKey,
  }) {
    let timeoutHandle = null;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutHandle = setTimeout(() => {
        const timeoutErr = new Error('Gemini API request timed out.');
        timeoutErr.code = 'AI_TIMEOUT';
        timeoutErr.model = model;
        reject(timeoutErr);
      }, timeoutMs);
    });

    try {
      const config = {
        responseMimeType: 'application/json',
        responseSchema,
      };
      if (systemInstruction) {
        config.systemInstruction = systemInstruction;
      }

      const generationPromise = ai.models.generateContent({
        model,
        contents: prompt,
        config,
      });

      const response = await Promise.race([generationPromise, timeoutPromise]);
      const rawText =
        typeof response?.text === 'string'
          ? response.text
          : response?.candidates?.[0]?.content?.parts
              ?.map((p) => p?.text || '')
              .join('') || '';

      if (typeof rawText !== 'string' || !rawText.trim()) {
        const emptyErr = new Error('Gemini API returned an empty response payload.');
        emptyErr.statusCode = 502;
        emptyErr.code = 'AI_INVALID_RESPONSE';
        emptyErr.model = model;
        throw emptyErr;
      }

      return {
        rawText: rawText.trim(),
        model,
      };
    } catch (error) {
      throw classifyGeminiError(error, {
        model,
        timeoutMs,
        apiKeyToRedact: apiKey,
      });
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  async function generateStructuredResponse({
    prompt,
    systemInstruction,
    responseSchema = ADVISORY_RESPONSE_SCHEMA,
  }) {
    const keyMeta = resolveKeyMetadata();
    const status = getConfigurationStatus();

    if (!keyMeta.configured) {
      const notConfErr = new Error(
        'Gemini AI is not configured on the server. Set GEMINI_API_KEY in server environment variables (Settings > Secrets) to enable live AI generation.'
      );
      notConfErr.statusCode = 503;
      notConfErr.code = 'AI_NOT_CONFIGURED';
      throw classifyGeminiError(notConfErr, {
        model: status.model,
        timeoutMs: status.timeoutMs,
      });
    }

    const apiKey = keyMeta.apiKey;
    const timeoutMs = status.timeoutMs;
    const ai = sdkFactory(apiKey);
    const primaryModel = status.model;

    try {
      return await callModelOnce({
        ai,
        model: primaryModel,
        prompt,
        systemInstruction,
        responseSchema,
        timeoutMs,
        apiKey,
      });
    } catch (primaryError) {
      const classifiedPrimary = classifyGeminiError(primaryError, {
        model: primaryModel,
        timeoutMs,
        apiKeyToRedact: apiKey,
      });

      // If the configured/default model is not found, not accessible, rate-limited per-model,
      // or experiencing temporary 503 high demand / timeout, attempt compatible Flash fallback models
      // (including a brief retry pass for transient 503 high-demand spikes).
      const shouldTryFallbacks =
        enableAutoModelFallback &&
        !getApiKey && // keep explicit unit-test mock behavior deterministic when getApiKey is injected
        classifiedPrimary.category !== AI_ERROR_CATEGORIES.INVALID_API_KEY &&
        classifiedPrimary.category !== AI_ERROR_CATEGORIES.INVALID_MODEL_RESPONSE;

      if (shouldTryFallbacks) {
        const otherCandidates = FALLBACK_MODEL_CANDIDATES.filter(
          (candidate) => candidate !== primaryModel
        );
        // Pass 1: try other Flash candidates; Pass 2: if 503 high demand, wait 900ms and retry primary + candidates
        const attemptPlan = [
          ...otherCandidates.map((m) => ({ model: m, delayMs: 0 })),
          { model: primaryModel, delayMs: 900 },
          ...otherCandidates.map((m) => ({ model: m, delayMs: 600 })),
        ];

        let lastFallbackError = null;
        for (const step of attemptPlan) {
          if (step.delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, step.delayMs));
          }
          try {
            const result = await callModelOnce({
              ai,
              model: step.model,
              prompt,
              systemInstruction,
              responseSchema,
              timeoutMs: Math.min(timeoutMs, 15000),
              apiKey,
            });
            verifiedFallbackModel = step.model;
            return {
              ...result,
              configuredModel: status.configuredModel,
              isModelFallback: step.model !== primaryModel || status.isModelFallback,
            };
          } catch (fallbackErr) {
            const classifiedFallback = classifyGeminiError(fallbackErr, {
              model: step.model,
              timeoutMs,
              apiKeyToRedact: apiKey,
            });
            lastFallbackError = classifiedFallback;
            // If the API key itself is invalid, stop trying other models immediately
            if (
              classifiedFallback.category === AI_ERROR_CATEGORIES.INVALID_API_KEY
            ) {
              throw classifiedFallback;
            }
          }
        }
        if (
          lastFallbackError &&
          classifiedPrimary.category === AI_ERROR_CATEGORIES.MODEL_NOT_FOUND
        ) {
          throw lastFallbackError;
        }
      }

      throw classifiedPrimary;
    }
  }

  return {
    getConfigurationStatus,
    generateStructuredResponse,
  };
}

export const defaultGeminiClient = createGeminiClient();

