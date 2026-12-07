import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import pickupRoutes from './routes/pickupRoutes.js';
import partnerRoutes from './routes/partnerRoutes.js';
import recyclingRoutes from './routes/recyclingRoutes.js';
import eprRoutes from './routes/eprRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import bootstrapRoutes from './routes/bootstrapRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import { notFoundHandler, errorHandler } from './middleware/errorMiddleware.js';

function isSameOriginRequest(req, origin) {
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
      return false;
    }
    const rawHost = req.header('X-Forwarded-Host') || req.header('Host') || '';
    const requestHost = rawHost.split(',')[0].trim().toLowerCase();
    return Boolean(requestHost) && parsedOrigin.host.toLowerCase() === requestHost;
  } catch {
    return false;
  }
}

function createCorsMiddleware() {
  return cors((req, callback) => {
    const origin = req.header('Origin');

    if (!origin || env.corsOrigins.includes(origin) || isSameOriginRequest(req, origin)) {
      return callback(null, {
        origin: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Bootstrap-Secret'],
      });
    }

    const corsErr = new Error('Origin not allowed by CORS policy.');
    corsErr.statusCode = 403;
    return callback(corsErr);
  });
}

/**
 * Mounts all EcoTrack Stages 1–9 REST API routes onto an Express app under /api/v1.
 * Shared by both the standalone backend server (backend/src/server.js) and the
 * full-stack Google AI Studio server (server.js).
 */
export function mountBackendApi(app) {
  app.set('trust proxy', 1);

  // Strict CORS policy scoped to /api/v1: allows same-origin requests and explicit
  // CORS_ORIGIN allowlist entries. Never uses wildcard '*' on authenticated endpoints.
  app.use('/api/v1', createCorsMiddleware());
  app.use('/api/v1', express.json({ limit: '2mb' }));

  // Stage 1: Health & diagnostics routes
  app.use('/api/v1/health', healthRoutes);

  // Stage 3: Authentication & user profile routes
  app.use('/api/v1/auth', authRoutes);

  // Stage 4: Citizen pickup request routes
  app.use('/api/v1/pickups', pickupRoutes);

  // Stage 5 & 9: Collection partner dispatch, acceptance, pickup & delivery routes
  app.use('/api/v1/partner', partnerRoutes);

  // Stage 6 & 9: Recycling delivery verification, batch management & EPR ledger routes
  app.use('/api/v1/recycling', recyclingRoutes);
  app.use('/api/v1/epr', eprRoutes);

  // Stage 7 & 9: Admin verification, dispatch monitoring, assignment & role management routes
  app.use('/api/v1/admin', adminRoutes);

  // Stage 9: Authenticated in-app notifications
  app.use('/api/v1/notifications', notificationRoutes);

  // Phase 1 AI Foundation: Multi-Agent Orchestrator & Advisory Assistant routes
  app.use('/api/v1/ai', aiRoutes);

  // Reference lookup routes (active e-waste categories & configurable default locations)
  app.use('/api/v1/categories', categoryRoutes);
  app.use('/api/v1/settings', settingsRoutes);

  // Secret-gated one-time initial administrator bootstrap (permanently disabled once an ADMIN exists)
  app.use('/api/v1/system/bootstrap-admin', bootstrapRoutes);

  // API-scoped 404 & error handlers so non-/api/v1 paths fall through to the React SPA
  app.use('/api/v1', notFoundHandler);
  app.use('/api/v1', errorHandler);

  return app;
}

const app = express();
mountBackendApi(app);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
