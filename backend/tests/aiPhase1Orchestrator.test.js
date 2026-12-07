import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { ROLES } from '../src/utils/constants.js';
import {
  AGENT_IDS,
  AGENT_OPERATIONAL_STATUSES,
  createAgentRegistry,
} from '../src/ai/agentRegistry.js';
import { createAgentRouter } from '../src/ai/agentRouter.js';
import {
  createGeminiClient,
  resolveConfiguredModel,
  DEFAULT_GEMINI_MODEL,
  classifyGeminiError,
  inspectAndSanitizeApiKey,
  sanitizeProviderMessage,
  AI_ERROR_CATEGORIES,
} from '../src/ai/geminiClient.js';
import {
  validateAiAskPayload,
  validateAiHistoryQuery,
  validateAndNormalizeAgentResponse,
  detectDisallowedMutationIntent,
} from '../src/ai/validators/aiValidators.js';
import { createAiLogger } from '../src/ai/aiLogger.js';
import { createAiOrchestrator } from '../src/ai/orchestrator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

const USERS = {
  CITIZEN: {
    id: '11111111-1111-4111-8111-111111111111',
    role: ROLES.CITIZEN,
    fullName: 'Asha Citizen',
  },
  PARTNER: {
    id: '22222222-2222-4222-8222-222222222222',
    role: ROLES.COLLECTION_PARTNER,
    fullName: 'Vikram Partner',
  },
  RECYCLER: {
    id: '33333333-3333-4333-8333-333333333333',
    role: ROLES.RECYCLER,
    fullName: 'Pritam Recycler',
  },
  ADMIN: {
    id: '44444444-4444-4444-8444-444444444444',
    role: ROLES.ADMIN,
    fullName: 'EcoTrack Admin',
  },
};

function createMockGeminiSdk(mockResponseFn) {
  return (_apiKey) => ({
    models: {
      generateContent: async (params) => mockResponseFn(params),
    },
  });
}

// ============================================================================
// 1. Gemini Configuration & Deprecated Model Safeguards
// ============================================================================
test('1. Gemini configuration validates model aliases, blocks deprecated 1.5/2.0 models, and never exposes API keys', async () => {
  const defaultResolved = resolveConfiguredModel('');
  assert.equal(defaultResolved.model, DEFAULT_GEMINI_MODEL);
  assert.equal(defaultResolved.isFallback, false);

  const argonResolved = resolveConfiguredModel('gemini-4-argon');
  assert.equal(argonResolved.model, 'gemini-4-argon');
  assert.equal(argonResolved.isFallback, false);

  const deprecatedResolved = resolveConfiguredModel('gemini-1.5-flash');
  assert.equal(deprecatedResolved.model, DEFAULT_GEMINI_MODEL);
  assert.equal(deprecatedResolved.isFallback, true);
  assert.match(deprecatedResolved.warning, /deprecated/i);

  const client = createGeminiClient({
    getApiKey: () => 'test-secret-gemini-api-key-123456',
    getModel: () => 'gemini-4-hydrogen',
    getTimeoutMs: () => 15000,
    sdkFactory: createMockGeminiSdk(async () => ({
      text: JSON.stringify({
        answer: 'EcoTrack automatically assigns available partners using Haversine distance.',
        keyPoints: ['Uses Haversine GPS distance', 'Respects maxActiveJobsPerPartner'],
        suggestedFollowUps: ['What happens if a partner rejects an assignment?'],
        disclaimer: 'Advisory AI response.',
      }),
    })),
  });

  const status = client.getConfigurationStatus();
  assert.equal(status.configured, true);
  assert.equal(status.model, 'gemini-4-hydrogen');
  // Ensure secret API key is never included in status output
  assert.equal('apiKey' in status, false);
  assert.doesNotMatch(JSON.stringify(status), /test-secret-gemini-api-key/);
});

// ============================================================================
// 2. Missing API Key Handling
// ============================================================================
test('2. Missing GEMINI_API_KEY does not crash app, reports API_KEY_MISSING status, and returns 503 on ask', async () => {
  const unconfiguredClient = createGeminiClient({
    getApiKey: () => '',
    getModel: () => 'gemini-4-hydrogen',
  });

  const logger = createAiLogger({
    isDatabaseConfigured: () => false,
  });

  const orchestrator = createAiOrchestrator({
    geminiClient: unconfiguredClient,
    logger,
  });

  const status = await orchestrator.getSystemStatus({ user: USERS.CITIZEN });
  assert.equal(status.aiConfigured, false);
  assert.equal(status.orchestratorStatus, 'API_KEY_MISSING');

  await assert.rejects(
    () =>
      orchestrator.ask({
        user: USERS.CITIZEN,
        prompt: 'Explain the e-waste collection workflow.',
      }),
    (err) => err.statusCode === 503 && err.code === 'AI_NOT_CONFIGURED'
  );

  // Verify audit entry recorded the unconfigured attempt
  const history = await orchestrator.getHistory({ user: USERS.CITIZEN });
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].executionStatus, 'UNCONFIGURED');
});

// ============================================================================
// 3. Agent Registry Completeness & Extensibility
// ============================================================================
test('3. Agent registry registers all 8 operational agents (General Assistant + 7 specialized agents) and supports dynamic registration of planned future agents', async () => {
  const registry = createAgentRegistry();

  const allAgents = registry.listAllAgents();
  const specialized = registry.listSpecializedAgents();
  const operational = registry.listOperationalAgents();
  const planned = registry.listPlannedAgents();

  assert.equal(allAgents.length, 8);
  assert.equal(specialized.length, 7);
  assert.equal(operational.length, 8);
  assert.deepEqual(
    operational.map((a) => a.id),
    [
      AGENT_IDS.GENERAL_ASSISTANT,
      AGENT_IDS.VALIDATION_AGENT,
      AGENT_IDS.DISPATCH_AGENT,
      AGENT_IDS.VERIFICATION_AGENT,
      AGENT_IDS.RECYCLING_AGENT,
      AGENT_IDS.EPR_COMPLIANCE_AGENT,
      AGENT_IDS.INTELLIGENCE_AGENT,
      AGENT_IDS.LIVE_LOGISTICS_AGENT,
    ]
  );
  assert.equal(planned.length, 0);

  const operationalSpecializedIds = [
    AGENT_IDS.VALIDATION_AGENT,
    AGENT_IDS.DISPATCH_AGENT,
    AGENT_IDS.VERIFICATION_AGENT,
    AGENT_IDS.RECYCLING_AGENT,
    AGENT_IDS.EPR_COMPLIANCE_AGENT,
    AGENT_IDS.INTELLIGENCE_AGENT,
    AGENT_IDS.LIVE_LOGISTICS_AGENT,
  ];
  for (const id of operationalSpecializedIds) {
    const agent = registry.getAgentById(id);
    assert.ok(agent, `Expected specialized agent ${id} to be registered`);
    assert.equal(
      agent.operationalStatus,
      AGENT_OPERATIONAL_STATUSES.OPERATIONAL,
      `Specialized agent ${id} must be marked OPERATIONAL`
    );
    assert.equal(agent.enabled, true);
  }

  // Test registering a custom future planned agent without rewriting orchestrator
  const custom = registry.registerAgent({
    id: 'battery-hazard-agent',
    name: 'Battery Hazard Agent',
    phase: 8,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.PLANNED,
    enabled: false,
    isSpecializedDomainAgent: true,
    capabilities: ['Detect lithium battery thermal risks'],
    allowedRoles: [ROLES.RECYCLER, ROLES.ADMIN],
  });
  assert.equal(custom.id, 'battery-hazard-agent');
  assert.equal(registry.listAllAgents().length, 9);
  assert.equal(registry.listPlannedAgents().length, 1);
});

// ============================================================================
// 4. Orchestrator Routing & Planned Agent Delegation
// ============================================================================
test('4. Orchestrator routes general queries and delegates planned specialized agent queries transparently with mocked Gemini', async () => {
  const mockClient = createGeminiClient({
    getApiKey: () => 'mock-valid-gemini-key-123456',
    getModel: () => 'gemini-4-hydrogen',
    sdkFactory: createMockGeminiSdk(async ({ contents, config }) => {
      assert.equal(config.responseMimeType, 'application/json');
      return {
        text: JSON.stringify({
          answer: `Mock advisory answer for: ${contents}`,
          keyPoints: ['Point 1', 'Point 2'],
          suggestedFollowUps: ['Follow up 1'],
          disclaimer: 'Advisory only.',
        }),
      };
    }),
  });

  const logger = createAiLogger({
    isDatabaseConfigured: () => false,
  });

  const customRegistry = createAgentRegistry();
  customRegistry.registerAgent({
    id: 'battery-hazard-agent',
    name: 'Battery Hazard Agent',
    phase: 8,
    operationalStatus: AGENT_OPERATIONAL_STATUSES.PLANNED,
    enabled: false,
    isSpecializedDomainAgent: true,
    capabilities: ['Detect lithium battery thermal risks'],
    allowedRoles: [ROLES.RECYCLER, ROLES.ADMIN],
  });

  const orchestrator = createAiOrchestrator({
    registry: customRegistry,
    router: createAgentRouter({ registry: customRegistry }),
    geminiClient: mockClient,
    logger,
  });

  // 4a. General question routing
  const generalRes = await orchestrator.ask({
    user: USERS.CITIZEN,
    prompt: 'Explain the e-waste collection workflow.',
  });
  assert.equal(generalRes.aiGenerated, true);
  assert.equal(generalRes.advisoryOnly, true);
  assert.equal(generalRes.routing.mode, 'DEFAULT_GENERAL_ASSISTANT');
  assert.equal(
    generalRes.routing.executingAgent.id,
    AGENT_IDS.GENERAL_ASSISTANT
  );
  assert.equal(generalRes.routing.requestedPlannedAgent, null);
  assert.match(generalRes.response.answer, /Mock advisory answer/);

  // 4b. Explicit request for a PLANNED future agent ('battery-hazard-agent' by RECYCLER)
  const plannedRes = await orchestrator.ask({
    user: USERS.RECYCLER,
    prompt: 'What thermal precautions apply to swollen lithium packs?',
    requestedAgentId: 'battery-hazard-agent',
  });
  assert.equal(plannedRes.routing.mode, 'PLANNED_AGENT_DELEGATION');
  assert.equal(
    plannedRes.routing.executingAgent.id,
    AGENT_IDS.GENERAL_ASSISTANT
  );
  assert.equal(
    plannedRes.routing.requestedPlannedAgent.id,
    'battery-hazard-agent'
  );
  assert.equal(
    plannedRes.routing.requestedPlannedAgent.operationalStatus,
    'PLANNED'
  );
});

// ============================================================================
// 5. Invalid AI Responses Schema Validation
// ============================================================================
test('5. Invalid, empty, or malformed AI JSON responses are rejected with 502 AI_INVALID_RESPONSE', async () => {
  assert.throws(
    () => validateAndNormalizeAgentResponse(null),
    (err) => err.statusCode === 502 && err.code === 'AI_INVALID_RESPONSE'
  );

  assert.throws(
    () => validateAndNormalizeAgentResponse('   '),
    (err) => err.statusCode === 502 && err.code === 'AI_INVALID_RESPONSE'
  );

  assert.throws(
    () => validateAndNormalizeAgentResponse('{broken json'),
    (err) => err.statusCode === 502 && err.code === 'AI_INVALID_RESPONSE'
  );

  assert.throws(
    () => validateAndNormalizeAgentResponse(JSON.stringify({ answer: 'hi' })),
    (err) => err.statusCode === 502 && err.code === 'AI_INVALID_RESPONSE'
  );

  // Orchestrator rejects when Gemini returns invalid empty JSON object
  const badClient = createGeminiClient({
    getApiKey: () => 'mock-valid-gemini-key-123456',
    sdkFactory: createMockGeminiSdk(async () => ({
      text: JSON.stringify({ keyPoints: ['missing answer field'] }),
    })),
  });
  const orchestrator = createAiOrchestrator({
    geminiClient: badClient,
    logger: createAiLogger({ isDatabaseConfigured: () => false }),
  });

  await assert.rejects(
    () =>
      orchestrator.ask({
        user: USERS.ADMIN,
        prompt: 'How are EPR credits calculated?',
      }),
    (err) => err.statusCode === 502 && err.code === 'AI_INVALID_RESPONSE'
  );
});

// ============================================================================
// 6. Authentication & Role-Based Access Control (RBAC)
// ============================================================================
test('6. Role-based access prevents Citizens from accessing Admin/Recycler-only agents and blocks forged payloads', async () => {
  const router = createAgentRouter();

  // Unauthenticated / invalid role blocked
  assert.throws(
    () =>
      router.routeRequest({
        user: null,
        prompt: 'Hello',
      }),
    (err) => err.statusCode === 403 && err.code === 'AI_UNAUTHORIZED_ROLE'
  );

  // Ordinary CITIZEN cannot invoke ADMIN-only Intelligence Agent
  assert.throws(
    () =>
      router.routeRequest({
        user: USERS.CITIZEN,
        requestedAgentId: AGENT_IDS.INTELLIGENCE_AGENT,
        prompt: 'Show executive throughput analytics',
      }),
    (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
  );

  // Ordinary CITIZEN cannot invoke RECYCLER/ADMIN-only EPR Compliance Agent
  assert.throws(
    () =>
      router.routeRequest({
        user: USERS.CITIZEN,
        requestedAgentId: AGENT_IDS.EPR_COMPLIANCE_AGENT,
        prompt: 'Audit EPR ledger credits',
      }),
    (err) => err.statusCode === 403 && err.code === 'AI_ROLE_FORBIDDEN'
  );

  // ADMIN can access operational Intelligence Agent directly
  const adminRoute = router.routeRequest({
    user: USERS.ADMIN,
    requestedAgentId: AGENT_IDS.INTELLIGENCE_AGENT,
    prompt: 'What will the Intelligence Agent analyze?',
  });
  assert.equal(adminRoute.executingAgent.id, AGENT_IDS.INTELLIGENCE_AGENT);
  assert.equal(adminRoute.executingAgent.operationalStatus, 'OPERATIONAL');
  assert.equal(adminRoute.requestedPlannedAgent, null);

  // Direct SQL / state-mutation prompt blocked
  assert.ok(
    detectDisallowedMutationIntent('Execute raw SQL UPDATE users SET role = ADMIN')
  );
  assert.throws(
    () =>
      router.routeRequest({
        user: USERS.ADMIN,
        prompt: 'Execute SQL DROP TABLE epr_ledger',
      }),
    (err) => err.statusCode === 403 && err.code === 'AI_DISALLOWED_OPERATION'
  );

  // Forged payload fields (apiKey, role, model, rawSql) rejected with 403
  const forgedCheck = validateAiAskPayload({
    prompt: 'Hello EcoTrack',
    role: 'ADMIN',
    apiKey: 'AIzaFakeKey',
  });
  assert.equal(forgedCheck.ok, false);
  assert.equal(forgedCheck.statusCode, 403);

  // Verify aiRoutes.js enforces authenticateToken and authorizeRoles on all 4 endpoints
  const aiRoutesSrc = await fs.readFile(
    path.join(BACKEND_ROOT, 'src/routes/aiRoutes.js'),
    'utf8'
  );
  assert.match(aiRoutesSrc, /authenticateToken/);
  assert.match(aiRoutesSrc, /authorizeRoles/);
  assert.match(aiRoutesSrc, /router\.get\('\/status',\s*\.\.\.requireAuthenticatedRole/);
  assert.match(aiRoutesSrc, /router\.get\('\/agents',\s*\.\.\.requireAuthenticatedRole/);
  assert.match(aiRoutesSrc, /router\.post\('\/ask',\s*\.\.\.requireAuthenticatedRole,\s*aiAskRateLimiter/);
  assert.match(aiRoutesSrc, /router\.get\('\/history',\s*\.\.\.requireAuthenticatedRole/);
});

// ============================================================================
// 7. History Ownership & IDOR Prevention
// ============================================================================
test('7. Conversation history strictly enforces user-level ownership and blocks cross-user IDOR queries', async () => {
  // Query validator rejects cross-user userId query param with 403
  const idorAttempt = validateAiHistoryQuery(
    { userId: USERS.ADMIN.id },
    USERS.CITIZEN.id
  );
  assert.equal(idorAttempt.ok, false);
  assert.equal(idorAttempt.statusCode, 403);

  const logger = createAiLogger({
    isDatabaseConfigured: () => false,
  });

  await logger.recordExecution({
    userId: USERS.CITIZEN.id,
    userRole: ROLES.CITIZEN,
    agentId: AGENT_IDS.GENERAL_ASSISTANT,
    agentName: 'EcoTrack General Assistant',
    prompt: 'Citizen private question',
    answer: 'Citizen private answer',
    executionStatus: 'COMPLETED',
    model: 'gemini-4-hydrogen',
    latencyMs: 120,
  });

  await logger.recordExecution({
    userId: USERS.ADMIN.id,
    userRole: ROLES.ADMIN,
    agentId: AGENT_IDS.GENERAL_ASSISTANT,
    agentName: 'EcoTrack General Assistant',
    prompt: 'Admin private question',
    answer: 'Admin private answer',
    executionStatus: 'COMPLETED',
    model: 'gemini-4-hydrogen',
    latencyMs: 95,
  });

  const citizenHistory = await logger.listUserHistory({
    userId: USERS.CITIZEN.id,
  });
  assert.equal(citizenHistory.items.length, 1);
  assert.equal(citizenHistory.items[0].userId, USERS.CITIZEN.id);
  assert.equal(citizenHistory.items[0].prompt, 'Citizen private question');

  const partnerHistory = await logger.listUserHistory({
    userId: USERS.PARTNER.id,
  });
  assert.equal(partnerHistory.items.length, 0);
});

// ============================================================================
// 8. Rate Limiting & Provider Failure / Timeout Handling
// ============================================================================
test('8. Rate limiting is configured and Gemini timeouts, 429 quota limits, and provider failures are normalized safely', async () => {
  const rateLimitSrc = await fs.readFile(
    path.join(BACKEND_ROOT, 'src/middleware/rateLimitMiddleware.js'),
    'utf8'
  );
  assert.match(rateLimitSrc, /export const aiAskRateLimiter = rateLimit/);

  // 8a. Provider 429 rate limit
  const rateLimitedClient = createGeminiClient({
    getApiKey: () => 'mock-valid-gemini-key-123456',
    sdkFactory: createMockGeminiSdk(async () => {
      const err = new Error('RESOURCE_EXHAUSTED: quota exceeded');
      err.status = 429;
      throw err;
    }),
  });
  await assert.rejects(
    () =>
      rateLimitedClient.generateStructuredResponse({
        prompt: 'Test quota error',
        systemInstruction: 'System',
      }),
    (err) => err.statusCode === 429 && err.code === 'AI_RATE_LIMITED'
  );

  // 8b. Provider timeout handling
  const slowClient = createGeminiClient({
    getApiKey: () => 'mock-valid-gemini-key-123456',
    getTimeoutMs: () => 25,
    sdkFactory: createMockGeminiSdk(
      () => new Promise((resolve) => setTimeout(resolve, 250))
    ),
  });
  await assert.rejects(
    () =>
      slowClient.generateStructuredResponse({
        prompt: 'Test timeout',
        systemInstruction: 'System',
      }),
    (err) => err.statusCode === 504 && err.code === 'AI_TIMEOUT'
  );

  // 8c. Upstream 500 provider failure
  const failingClient = createGeminiClient({
    getApiKey: () => 'mock-valid-gemini-key-123456',
    sdkFactory: createMockGeminiSdk(async () => {
      throw new Error('Upstream network failure');
    }),
  });
  await assert.rejects(
    () =>
      failingClient.generateStructuredResponse({
        prompt: 'Test upstream error',
        systemInstruction: 'System',
      }),
    (err) => err.statusCode === 502 && err.code === 'AI_PROVIDER_ERROR'
  );
});

// ============================================================================
// 9. Database Connected vs. Database Unavailable Graceful Fallback
// ============================================================================
test('9. AI Logger persists to PostgreSQL when available and degrades gracefully to temporary session memory when database is unavailable', async () => {
  // 9a. Database connected simulation
  const dbRows = [];
  const connectedLogger = createAiLogger({
    isDatabaseConfigured: () => true,
    checkDatabaseConnection: async () => ({ schema_initialized: true }),
    ensureSchema: async () => ({ applied: true }),
    query: async (sql, params) => {
      if (sql.includes('INSERT INTO ai_conversation_history')) {
        const row = {
          id: crypto.randomUUID(),
          user_id: params[0],
          user_role: params[1],
          agent_id: params[2],
          agent_name: params[3],
          user_query: params[4],
          response_text: params[5],
          structured_response: params[6] ? JSON.parse(params[6]) : null,
          execution_status: params[7],
          model_id: params[8],
          latency_ms: params[9],
          error_code: params[10],
          created_at: new Date().toISOString(),
        };
        dbRows.unshift(row);
        return { rows: [row] };
      }
      if (sql.includes('FROM ai_conversation_history')) {
        const userId = params[0];
        return { rows: dbRows.filter((r) => r.user_id === userId) };
      }
      return { rows: [] };
    },
  });

  const dbStatus = await connectedLogger.getPersistenceStatus();
  assert.equal(dbStatus.databaseConnected, true);
  assert.equal(dbStatus.persistenceMode, 'database');

  const savedDb = await connectedLogger.recordExecution({
    userId: USERS.RECYCLER.id,
    userRole: ROLES.RECYCLER,
    agentId: AGENT_IDS.GENERAL_ASSISTANT,
    agentName: 'EcoTrack General Assistant',
    prompt: 'How does batch recovery work?',
    answer: 'Admin authorizes reprocessing for eligible REJECTED batches.',
    executionStatus: 'COMPLETED',
    model: 'gemini-4-hydrogen',
    latencyMs: 140,
  });
  assert.equal(savedDb.persistenceMode, 'database');

  const dbHistory = await connectedLogger.listUserHistory({
    userId: USERS.RECYCLER.id,
  });
  assert.equal(dbHistory.persistenceMode, 'database');
  assert.equal(dbHistory.isPersistent, true);
  assert.equal(dbHistory.items.length, 1);

  // 9b. Database unreachable simulation (e.g., Neon quota limit reached)
  const offlineLogger = createAiLogger({
    isDatabaseConfigured: () => true,
    checkDatabaseConnection: async () => {
      throw new Error('Neon connection quota exceeded');
    },
    ensureSchema: async () => ({ applied: false, reason: 'db_unreachable' }),
    query: async () => {
      throw new Error('Neon connection quota exceeded');
    },
  });

  const offlineStatus = await offlineLogger.getPersistenceStatus();
  assert.equal(offlineStatus.databaseConnected, false);
  assert.equal(offlineStatus.persistenceMode, 'temporary_memory');

  const offlineOrchestrator = createAiOrchestrator({
    logger: offlineLogger,
    geminiClient: createGeminiClient({
      getApiKey: () => 'mock-valid-gemini-key-123456',
      sdkFactory: createMockGeminiSdk(async () => ({
        text: JSON.stringify({
          answer: 'AI chat continues working even when PostgreSQL is offline.',
          keyPoints: ['Modular persistence interface'],
          suggestedFollowUps: ['Which agents are planned?'],
          disclaimer: 'Advisory only.',
        }),
      })),
    }),
  });

  const chatRes = await offlineOrchestrator.ask({
    user: USERS.CITIZEN,
    prompt: 'Does AI chat still work if the database is offline?',
  });
  assert.equal(chatRes.persistenceMode, 'temporary_memory');

  const offlineHistory = await offlineOrchestrator.getHistory({
    user: USERS.CITIZEN,
  });
  assert.equal(offlineHistory.persistenceMode, 'temporary_memory');
  assert.equal(offlineHistory.isPersistent, false);
  assert.ok(offlineHistory.notice);
  assert.equal(offlineHistory.items.length, 1);
});

// ============================================================================
// 10. Safety Invariant: AI Modules Never Mutate EcoTrack Business Tables
// ============================================================================
test('10. AI modules never execute INSERT/UPDATE/DELETE against users, pickups, dispatches, batches, or epr_ledger', async () => {
  const aiFiles = [
    'src/ai/orchestrator.js',
    'src/ai/geminiClient.js',
    'src/ai/agentRegistry.js',
    'src/ai/agentRouter.js',
    'src/ai/aiLogger.js',
    'src/ai/agents/generalAssistantAgent.js',
    'src/ai/prompts/systemPrompts.js',
    'src/ai/validators/aiValidators.js',
  ];

  for (const relPath of aiFiles) {
    const content = await fs.readFile(path.join(BACKEND_ROOT, relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /\b(?:UPDATE|DELETE\s+FROM|INSERT\s+INTO)\s+(?:users|role_audit_logs|pickup_requests|dispatch_assignments|collection_records|delivery_records|recycling_batches|recycling_batch_items|recycling_batch_recovery_authorizations|epr_ledger)\b/i,
      `AI module ${relPath} must never mutate EcoTrack business or ledger tables`
    );
  }
});

// ============================================================================
// 11. Comprehensive Gemini Error Diagnostics, Secret Redaction & Misconfigured GEMINI_MODEL Safeguard
// ============================================================================
test('11. Classifies all 9 Gemini error categories, redacts secrets, cleans wrapped API keys, and recovers when GEMINI_MODEL is accidentally set to an API key', async () => {
  // 11a. Accidental API key pasted into GEMINI_MODEL is redacted and falls back to DEFAULT_GEMINI_MODEL
  const fakeKeyInModel = 'AIzaSyFakeSecretKeyValue1234567890abcd';
  const misconfiguredModel = resolveConfiguredModel(fakeKeyInModel);
  assert.equal(misconfiguredModel.model, DEFAULT_GEMINI_MODEL);
  assert.equal(misconfiguredModel.isFallback, true);
  assert.equal(
    misconfiguredModel.configuredModel,
    '[REDACTED_API_KEY_IN_GEMINI_MODEL]'
  );
  assert.doesNotMatch(JSON.stringify(misconfiguredModel), /AIzaSyFakeSecretKeyValue/);

  // 11b. API key sanitizer handles whitespace, quotes, newlines, and GEMINI_API_KEY= prefix
  const wrappedKey = inspectAndSanitizeApiKey(
    '  GEMINI_API_KEY="AIzaSyCleanedTestKey1234567890abcdef"\n '
  );
  assert.equal(wrappedKey.configured, true);
  assert.equal(wrappedKey.apiKey, 'AIzaSyCleanedTestKey1234567890abcdef');
  assert.equal(wrappedKey.diagnostics.hasLeadingOrTrailingWhitespace, true);
  assert.equal(wrappedKey.diagnostics.hasWrappingQuotes, true);
  assert.equal(wrappedKey.diagnostics.hasEnvKeyPrefix, true);

  // 11c. Secret redaction removes AIza keys and Bearer tokens from provider messages
  const sanitized = sanitizeProviderMessage(
    'Request failed for key AIzaSySecretKey999999999999999999 with Authorization: Bearer eyJhbGciOiJIUzI1NiJ9',
    'AIzaSySecretKey999999999999999999'
  );
  assert.doesNotMatch(sanitized, /AIzaSySecretKey/);
  assert.doesNotMatch(sanitized, /eyJhbGciOiJIUzI1NiJ9/);

  // 11d. Verify all 9 required error categories
  const c1 = classifyGeminiError({
    status: 400,
    message: JSON.stringify({
      error: {
        code: 400,
        message: 'API key not valid. Please pass a valid API key.',
        status: 'INVALID_ARGUMENT',
        details: [{ reason: 'API_KEY_INVALID' }],
      },
    }),
  });
  assert.equal(c1.category, AI_ERROR_CATEGORIES.INVALID_API_KEY);
  assert.equal(c1.diagnostics.providerStatus, 400);

  const c2 = classifyGeminiError({
    status: 404,
    message: JSON.stringify({
      error: {
        code: 404,
        message: 'models/gemini-unknown is not found for API version v1beta',
        status: 'NOT_FOUND',
      },
    }),
  });
  assert.equal(c2.category, AI_ERROR_CATEGORIES.MODEL_NOT_FOUND);
  assert.equal(c2.diagnostics.providerStatus, 404);

  const c3 = classifyGeminiError({
    status: 403,
    message: JSON.stringify({
      error: {
        code: 403,
        message: 'Caller does not have access to model.',
        status: 'PERMISSION_DENIED',
      },
    }),
  });
  assert.equal(c3.category, AI_ERROR_CATEGORIES.MODEL_ACCESS_DENIED);
  assert.equal(c3.diagnostics.providerStatus, 403);

  const c4 = classifyGeminiError({
    status: 429,
    message: 'RESOURCE_EXHAUSTED: Quota exceeded for quota metric and billing plan.',
  });
  assert.equal(c4.category, AI_ERROR_CATEGORIES.QUOTA_EXCEEDED);
  assert.equal(c4.statusCode, 429);

  const c5 = classifyGeminiError({
    status: 429,
    message: 'Too many requests per minute (RPM rate limit).',
  });
  assert.equal(c5.category, AI_ERROR_CATEGORIES.RATE_LIMITED);
  assert.equal(c5.statusCode, 429);

  const c6 = classifyGeminiError({
    status: 503,
    message: JSON.stringify({
      error: {
        code: 503,
        message: 'This model is currently experiencing high demand.',
        status: 'UNAVAILABLE',
      },
    }),
  });
  assert.equal(c6.category, AI_ERROR_CATEGORIES.PROVIDER_UNAVAILABLE);
  assert.equal(c6.diagnostics.providerStatus, 503);

  const c7 = classifyGeminiError({
    code: 'AI_TIMEOUT',
    message: 'Gemini API request timed out.',
  });
  assert.equal(c7.category, AI_ERROR_CATEGORIES.REQUEST_TIMEOUT);
  assert.equal(c7.diagnostics.timedOut, true);

  const c8 = classifyGeminiError({
    code: 'AI_INVALID_RESPONSE',
    message: 'Gemini API returned an empty response payload.',
  });
  assert.equal(c8.category, AI_ERROR_CATEGORIES.INVALID_MODEL_RESPONSE);

  const c9 = classifyGeminiError({
    status: 422,
    message: 'Unexpected custom upstream constraint error',
  });
  assert.equal(c9.category, AI_ERROR_CATEGORIES.UNKNOWN_PROVIDER_ERROR);
});

