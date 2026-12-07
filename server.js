/**
 * EcoTrack Full-Stack Server Entry Point (Google AI Studio Preview & Production)
 *
 * Serves:
 * - All existing Stages 1–8 Express REST APIs under same-origin /api/v1/*
 * - React + Vite frontend (via Vite middleware in dev, or react-app/dist in production)
 *
 * Preserves PostgreSQL connectivity via server-side DATABASE_URL (and DB_* fallbacks).
 * No TypeScript, no mock data, no Supabase/Firebase.
 */

import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { mountBackendApi } from './backend/src/app.js';
import {
  closePool,
  ensureAiConversationHistorySchema,
  ensureBatchRecoverySchema,
  ensureDefaultLocationSettingsSchema,
  ensureLiveLogisticsSchema,
  ensureLogisticsDispatchSchema,
  ensurePickupDeviceItemsSchema,
  ensurePickupIdempotencySchema,
  isDatabaseConfigured,
} from './backend/src/config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REACT_ROOT = path.resolve(__dirname, 'react-app');
const REACT_DIST_DIR = path.resolve(REACT_ROOT, 'dist');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Google AI Studio Preview proxies to port 3000 in development mode.
const PORT = IS_PRODUCTION
  ? Number.parseInt(process.env.PORT || '3000', 10)
  : 3000;
const HOST = '0.0.0.0';

async function warmDatabaseSchemasInBackground() {
  if (!isDatabaseConfigured()) {
    return;
  }
  try {
    await ensurePickupDeviceItemsSchema();
    await ensureLogisticsDispatchSchema();
    await ensureLiveLogisticsSchema();
    await ensureDefaultLocationSettingsSchema();
    await ensureBatchRecoverySchema();
    await ensureAiConversationHistorySchema();
    await ensurePickupIdempotencySchema();
  } catch (err) {
    console.warn('Background database schema warm-up notice:', err?.message || err);
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  // Mount all existing EcoTrack Stages 1–9 & AI API routes under /api/v1
  mountBackendApi(app);

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(REACT_ROOT, 'vite.config.js'),
      server: {
        middlewareMode: true,
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : {
                server,
              },
      },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    if (fs.existsSync(REACT_DIST_DIR)) {
      app.use(express.static(REACT_DIST_DIR));
    }

    const indexHtmlPath = path.resolve(REACT_DIST_DIR, 'index.html');
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        return next();
      }
      if (!fs.existsSync(indexHtmlPath)) {
        return res.status(503).send('Frontend production build not found. Run npm run build.');
      }
      return res.sendFile(indexHtmlPath);
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(
      `EcoTrack full-stack server running on http://${HOST}:${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`
    );
    console.log(
      `Same-origin API mounted at /api/v1 | PostgreSQL configured: ${isDatabaseConfigured() ? 'yes' : 'no (set DATABASE_URL secret)'}`
    );
    warmDatabaseSchemasInBackground();
  });

  async function shutdown(signal) {
    console.log(`Received ${signal}. Shutting down EcoTrack full-stack server...`);
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start EcoTrack full-stack server:', err);
  process.exit(1);
});
