import { Router } from 'express';
import {
  checkDatabaseConnection,
  isDatabaseConfigured,
  query,
} from '../config/db.js';
import { defaultGeminiClient } from '../ai/geminiClient.js';

const router = Router();

/**
 * Safe combined API & PostgreSQL connectivity health-check endpoint.
 * Never exposes connection strings, credentials, hostnames, or raw SQL errors.
 */
router.get('/', async (_req, res) => {
  const timestamp = new Date().toISOString();

  if (!isDatabaseConfigured()) {
    return res.status(200).json({
      status: 'ok',
      service: 'ecotrack-backend',
      api: 'reachable',
      database: {
        configured: false,
        status: 'not_configured',
        schemaInitialized: false,
        message:
          'PostgreSQL DATABASE_URL secret is not configured. Add DATABASE_URL in Google AI Studio Secrets to enable database-backed operations.',
      },
      timestamp,
    });
  }

  try {
    const dbStatus = await checkDatabaseConnection();
    return res.status(200).json({
      status: 'ok',
      service: 'ecotrack-backend',
      api: 'reachable',
      database: {
        configured: true,
        status: 'connected',
        schemaInitialized: Boolean(dbStatus?.schema_initialized),
        serverTime: dbStatus?.server_time || null,
      },
      timestamp,
    });
  } catch {
    return res.status(503).json({
      status: 'degraded',
      service: 'ecotrack-backend',
      api: 'reachable',
      database: {
        configured: true,
        status: 'unavailable',
        schemaInitialized: false,
        message:
          'PostgreSQL could not be reached. Verify the server-side DATABASE_URL secret, SSL setting, and database availability.',
      },
      timestamp,
    });
  }
});

/**
 * Explicit PostgreSQL connectivity check endpoint.
 */
router.get('/db', async (_req, res) => {
  if (!isDatabaseConfigured()) {
    return res.status(503).json({
      status: 'not_configured',
      configured: false,
      schemaInitialized: false,
      error:
        'PostgreSQL DATABASE_URL is not configured. Add DATABASE_URL in Google AI Studio Secrets.',
    });
  }

  try {
    const dbStatus = await checkDatabaseConnection();
    return res.status(200).json({
      status: 'connected',
      configured: true,
      schemaInitialized: Boolean(dbStatus?.schema_initialized),
      serverTime: dbStatus?.server_time || null,
    });
  } catch {
    return res.status(503).json({
      status: 'unavailable',
      configured: true,
      schemaInitialized: false,
      error:
        'PostgreSQL is not reachable. Verify the server-side DATABASE_URL secret and database availability.',
    });
  }
});

/**
 * Safe Gemini AI configuration health endpoint (never exposes secrets or keys).
 */
router.get('/ai', async (req, res) => {
  const config = defaultGeminiClient.getConfigurationStatus();
  let recentHistoryStats = [];
  let sampleUser = null;

  if (isDatabaseConfigured()) {
    try {
      const histRes = await query(
        `SELECT execution_status, model_id, error_code, latency_ms, created_at, structured_response
         FROM ai_conversation_history
         ORDER BY created_at DESC
         LIMIT 5`
      );
      recentHistoryStats = histRes.rows.map((r) => ({
        execution_status: r.execution_status,
        model_id: /^AIza/i.test(String(r.model_id || ''))
          ? 'gemini-2.5-flash (misconfigured GEMINI_MODEL redacted)'
          : r.model_id,
        error_code: r.error_code,
        latency_ms: r.latency_ms,
        created_at: r.created_at,
        errorDiagnostics:
          r.structured_response && r.structured_response.error
            ? r.structured_response
            : null,
      }));
      const userRes = await query(
        `SELECT id, role, full_name FROM users ORDER BY created_at ASC LIMIT 1`
      );
      sampleUser = userRes.rows[0] || null;
    } catch {
      recentHistoryStats = [];
    }
  }

  let liveProbe = null;
  const isLocalhost =
    req.hostname === 'localhost' || req.hostname === '127.0.0.1';
  if (isLocalhost && req.query?.probe === '1') {
    const { defaultAiOrchestrator } = await import('../ai/orchestrator.js');
    const testUser = sampleUser
      ? {
          id: sampleUser.id,
          role: sampleUser.role,
          fullName: sampleUser.full_name,
        }
      : {
          id: '00000000-0000-4000-8000-000000000001',
          role: 'ADMIN',
          fullName: 'Diagnostic Probe User',
        };
    try {
      const probeResult = await defaultAiOrchestrator.ask({
        user: testUser,
        prompt:
          'Explain how EcoTrack automatically assigns a collection partner.',
      });
      liveProbe = {
        success: true,
        model: probeResult.model,
        latencyMs: probeResult.latencyMs,
        persistenceMode: probeResult.persistenceMode,
        routingMode: probeResult.routing?.mode,
        answerPreview: String(probeResult.response?.answer || '').slice(0, 300),
        keyPointsCount: Array.isArray(probeResult.response?.keyPoints)
          ? probeResult.response.keyPoints.length
          : 0,
        suggestedFollowUpsCount: Array.isArray(
          probeResult.response?.suggestedFollowUps
        )
          ? probeResult.response.suggestedFollowUps.length
          : 0,
      };
    } catch (probeErr) {
      liveProbe = {
        success: false,
        statusCode: probeErr.statusCode || 502,
        code: probeErr.code || 'AI_PROVIDER_ERROR',
        category: probeErr.category || 'UNKNOWN_PROVIDER_ERROR',
        message: probeErr.message,
        diagnostics: probeErr.diagnostics || null,
      };
    }
  }

  const updatedConfig = defaultGeminiClient.getConfigurationStatus();

  return res.status(200).json({
    status: updatedConfig.configured ? 'configured' : 'not_configured',
    aiConfigured: updatedConfig.configured,
    provider: updatedConfig.provider,
    model: updatedConfig.model,
    configuredModel: updatedConfig.configuredModel,
    rawEnvModelDefined: Boolean(
      process.env.GEMINI_MODEL && process.env.GEMINI_MODEL.trim()
    ),
    isModelFallback: updatedConfig.isModelFallback,
    warning: updatedConfig.warning,
    keyDiagnostics: updatedConfig.keyDiagnostics,
    recentHistoryStats,
    liveProbe,
    timestamp: new Date().toISOString(),
  });
});

export default router;

