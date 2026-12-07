import crypto from 'crypto';
import {
  query as defaultQuery,
  isDatabaseConfigured as defaultIsDatabaseConfigured,
  checkDatabaseConnection as defaultCheckDatabaseConnection,
  ensureAiConversationHistorySchema as defaultEnsureAiSchema,
} from '../config/db.js';

const MAX_SESSION_ENTRIES_PER_USER = 50;

function sanitizeModelIdentifier(rawModelId) {
  const value = String(rawModelId || 'gemini-3.1-flash-lite').trim();
  if (/^AIza[0-9A-Za-z_-]{10,}/i.test(value)) {
    return 'gemini-3.1-flash-lite (misconfigured GEMINI_MODEL redacted)';
  }
  return value.slice(0, 120);
}

function formatHistoryRow(row, persistenceMode = 'database') {
  const structured = row.structured_response ?? null;
  const safeModelId = sanitizeModelIdentifier(row.model_id);
  const errorDiagnostics =
    structured && typeof structured === 'object' && structured.error === true
      ? {
          category: structured.category || row.error_code || null,
          code: structured.code || row.error_code || null,
          httpStatus: structured.httpStatus || null,
          providerStatus: structured.providerStatus ?? null,
          providerCode: structured.providerCode || null,
          sanitizedMessage: structured.sanitizedMessage || null,
          model: sanitizeModelIdentifier(structured.model || row.model_id),
          timedOut: Boolean(structured.timedOut),
          suggestedAction: structured.suggestedAction || null,
        }
      : null;

  return {
    id: row.id,
    userId: row.user_id,
    userRole: row.user_role,
    agentId: row.agent_id,
    agentName: row.agent_name,
    prompt: row.user_query,
    answer: row.response_text ?? null,
    structuredResponse: structured,
    errorDiagnostics,
    executionStatus: row.execution_status,
    model: safeModelId,
    latencyMs: Number(row.latency_ms || 0),
    errorCode: row.error_code ?? null,
    persistenceMode,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

/**
 * Creates a modular AI Logger & Conversation History service.
 * - Uses PostgreSQL (`ai_conversation_history`) whenever the configured database
 *   is reachable and Migration 010 is applied.
 * - Gracefully degrades to a user-scoped temporary in-memory store if database
 *   connectivity is unavailable (e.g., Neon quota exhausted), clearly labeling
 *   the persistence mode as `temporary_memory` and never claiming database
 *   persistence when degraded.
 * - Strictly enforces user-level ownership (`user_id = requester.id`) on reads.
 */
export function createAiLogger({
  query = defaultQuery,
  isDatabaseConfigured = defaultIsDatabaseConfigured,
  checkDatabaseConnection = defaultCheckDatabaseConnection,
  ensureSchema = defaultEnsureAiSchema,
} = {}) {
  // User-scoped temporary fallback map: userId -> Array<entry>
  const memoryStoreByUser = new Map();

  function recordInTemporaryMemory(entry) {
    const userEntries = memoryStoreByUser.get(entry.user_id) || [];
    userEntries.unshift(entry);
    if (userEntries.length > MAX_SESSION_ENTRIES_PER_USER) {
      userEntries.length = MAX_SESSION_ENTRIES_PER_USER;
    }
    memoryStoreByUser.set(entry.user_id, userEntries);
    return formatHistoryRow(entry, 'temporary_memory');
  }

  async function getPersistenceStatus() {
    if (!isDatabaseConfigured()) {
      return {
        databaseConfigured: false,
        databaseConnected: false,
        historyTableReady: false,
        persistenceMode: 'temporary_memory',
        message:
          'Database connection is not configured. AI conversation history is using temporary in-memory session storage.',
      };
    }

    try {
      await checkDatabaseConnection();
      const schemaResult = await ensureSchema();
      if (!schemaResult?.applied) {
        return {
          databaseConfigured: true,
          databaseConnected: true,
          historyTableReady: false,
          persistenceMode: 'temporary_memory',
          message:
            'Database is connected, but the AI history schema is not initialized yet. Using temporary in-memory session storage.',
        };
      }

      return {
        databaseConfigured: true,
        databaseConnected: true,
        historyTableReady: true,
        persistenceMode: 'database',
        message:
          'PostgreSQL database is connected and persistent AI conversation history is active.',
      };
    } catch {
      return {
        databaseConfigured: true,
        databaseConnected: false,
        historyTableReady: false,
        persistenceMode: 'temporary_memory',
        message:
          'Configured PostgreSQL database is currently unreachable. AI chat remains available with temporary in-memory session history.',
      };
    }
  }

  async function recordExecution({
    userId,
    userRole,
    agentId,
    agentName,
    prompt,
    answer = null,
    structuredResponse = null,
    executionStatus,
    model,
    latencyMs = 0,
    errorCode = null,
  }) {
    const safeLatency = Math.max(0, Math.round(Number(latencyMs) || 0));
    const safeModel = sanitizeModelIdentifier(model);
    const fallbackRow = {
      id: crypto.randomUUID(),
      user_id: userId,
      user_role: userRole,
      agent_id: agentId,
      agent_name: agentName,
      user_query: String(prompt || '').slice(0, 2000),
      response_text: answer ? String(answer).slice(0, 8000) : null,
      structured_response: structuredResponse || null,
      execution_status: executionStatus,
      model_id: safeModel,
      latency_ms: safeLatency,
      error_code: errorCode ? String(errorCode).slice(0, 64) : null,
      created_at: new Date().toISOString(),
    };

    if (!isDatabaseConfigured()) {
      return recordInTemporaryMemory(fallbackRow);
    }

    try {
      const schemaState = await ensureSchema();
      if (!schemaState?.applied) {
        return recordInTemporaryMemory(fallbackRow);
      }

      const insertResult = await query(
        `INSERT INTO ai_conversation_history (
           user_id,
           user_role,
           agent_id,
           agent_name,
           user_query,
           response_text,
           structured_response,
           execution_status,
           model_id,
           latency_ms,
           error_code
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING
           id,
           user_id,
           user_role,
           agent_id,
           agent_name,
           user_query,
           response_text,
           structured_response,
           execution_status,
           model_id,
           latency_ms,
           error_code,
           created_at`,
        [
          fallbackRow.user_id,
          fallbackRow.user_role,
          fallbackRow.agent_id,
          fallbackRow.agent_name,
          fallbackRow.user_query,
          fallbackRow.response_text,
          fallbackRow.structured_response
            ? JSON.stringify(fallbackRow.structured_response)
            : null,
          fallbackRow.execution_status,
          fallbackRow.model_id,
          fallbackRow.latency_ms,
          fallbackRow.error_code,
        ]
      );

      return formatHistoryRow(insertResult.rows[0], 'database');
    } catch {
      return recordInTemporaryMemory(fallbackRow);
    }
  }

  async function listUserHistory({ userId, limit = 20, agentId = null }) {
    if (!userId || typeof userId !== 'string') {
      const err = new Error('Authenticated userId is required to fetch AI history.');
      err.statusCode = 403;
      throw err;
    }

    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));

    if (isDatabaseConfigured()) {
      try {
        const schemaState = await ensureSchema();
        if (schemaState?.applied) {
          const params = [userId];
          let agentFilterSql = '';
          if (agentId) {
            params.push(agentId);
            agentFilterSql = `AND agent_id = $${params.length}`;
          }
          params.push(safeLimit);

          const result = await query(
            `SELECT
               id,
               user_id,
               user_role,
               agent_id,
               agent_name,
               user_query,
               response_text,
               structured_response,
               execution_status,
               model_id,
               latency_ms,
               error_code,
               created_at
             FROM ai_conversation_history
             WHERE user_id = $1
               ${agentFilterSql}
             ORDER BY created_at DESC, id DESC
             LIMIT $${params.length}`,
            params
          );

          return {
            persistenceMode: 'database',
            isPersistent: true,
            notice: null,
            items: result.rows.map((row) => formatHistoryRow(row, 'database')),
          };
        }
      } catch {
        // Fall through to temporary session memory if DB query fails
      }
    }

    const memItems = (memoryStoreByUser.get(userId) || [])
      .filter((item) => !agentId || item.agent_id === agentId)
      .slice(0, safeLimit)
      .map((item) => formatHistoryRow(item, 'temporary_memory'));

    return {
      persistenceMode: 'temporary_memory',
      isPersistent: false,
      notice:
        'Database persistence is currently unavailable; displaying temporary session conversation history.',
      items: memItems,
    };
  }

  return {
    getPersistenceStatus,
    recordExecution,
    listUserHistory,
  };
}

export const defaultAiLogger = createAiLogger();
