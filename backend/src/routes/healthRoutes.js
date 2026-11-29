import { Router } from 'express';
import {
  checkDatabaseConnection,
  isDatabaseConfigured,
} from '../config/db.js';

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

export default router;
