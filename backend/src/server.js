import app from './app.js';
import { env } from './config/env.js';
import {
  closePool,
  ensureLogisticsDispatchSchema,
  ensurePickupDeviceItemsSchema,
  ensurePickupIdempotencySchema,
  isDatabaseConfigured,
} from './config/db.js';

if (isDatabaseConfigured()) {
  ensurePickupDeviceItemsSchema()
    .then(() => ensureLogisticsDispatchSchema())
    .then(() => ensurePickupIdempotencySchema())
    .catch((err) => {
      console.error('Schema check warning:', err.message);
    });
}

const server = app.listen(env.port, () => {
  console.log(
    `EcoTrack Express API listening on http://localhost:${env.port} (${env.nodeEnv})`
  );
  console.log(
    'Note: PostgreSQL connection is initialized lazily on database requests.'
  );
});

async function shutdown(signal) {
  console.log(`Received ${signal}. Closing EcoTrack backend server...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
