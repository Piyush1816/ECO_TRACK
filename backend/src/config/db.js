import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { env } from './env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const { Pool } = pg;

let poolInstance = null;

/**
 * Returns true if PostgreSQL connection settings are configured via DATABASE_URL
 * or explicit database credentials. Never exposes credential values.
 */
export function isDatabaseConfigured() {
  if (env.db.connectionString) {
    return true;
  }
  return Boolean(env.db.user && env.db.database);
}

/**
 * Resolves PostgreSQL SSL settings safely:
 * - Honors explicit DB_SSL=false or sslmode=disable
 * - Defaults to TLS enabled (DB_SSL=true) for Neon PostgreSQL connections
 */
function resolveSslOption() {
  if (env.db.sslPreference === 'false') {
    return false;
  }

  if (env.db.connectionString) {
    try {
      const parsed = new URL(env.db.connectionString);
      const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
      if (sslMode === 'disable') {
        return false;
      }
      return { rejectUnauthorized: false };
    } catch {
      return env.db.ssl ? { rejectUnauthorized: false } : false;
    }
  }

  return env.db.ssl ? { rejectUnauthorized: false } : false;
}

/**
 * Lazily initializes and returns the PostgreSQL connection pool.
 * Does not require a live PostgreSQL server at module import time.
 */
export function getPool() {
  if (!isDatabaseConfigured()) {
    const err = new Error(
      'PostgreSQL database is not configured. Add the DATABASE_URL secret in Google AI Studio Secrets and restart the server.'
    );
    err.statusCode = 503;
    err.code = 'DB_NOT_CONFIGURED';
    throw err;
  }

  if (!poolInstance) {
    const ssl = resolveSslOption();
    const config = env.db.connectionString
      ? {
          connectionString: env.db.connectionString,
          ssl,
          max: env.db.max,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        }
      : {
          host: env.db.host,
          port: env.db.port,
          database: env.db.database,
          user: env.db.user,
          password: env.db.password,
          ssl,
          max: env.db.max,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        };

    poolInstance = new Pool(config);

    poolInstance.on('error', (err) => {
      console.error('Unexpected PostgreSQL idle client error:', err.message);
    });
  }

  return poolInstance;
}

/**
 * Executes a single parameterized SQL query.
 * Always pass user values via the `params` array ($1, $2, ...).
 */
export async function query(text, params = []) {
  const pool = getPool();
  return pool.query(text, params);
}

/**
 * Executes a multi-step database operation inside a PostgreSQL transaction.
 * Automatically commits on success and rolls back completely on any error.
 *
 * Used for:
 * - Creating collection records and updating pickup status
 * - Assigning collection partners
 * - Processing recycling batches and linking collection records
 * - Recording EPR ledger entries
 * - Updating privileged user roles with audit logs
 */
export async function withTransaction(callback) {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('PostgreSQL transaction rollback error:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Tests live connectivity against the configured PostgreSQL instance and checks
 * whether the EcoTrack core schema tables have been initialized.
 */
export async function checkDatabaseConnection() {
  const result = await query(
    "SELECT NOW() AS server_time, (to_regclass('public.users') IS NOT NULL) AS schema_initialized"
  );
  return result.rows[0];
}

let deviceItemsSchemaPromise = null;

/**
 * Safely and idempotently ensures `pickup_requests.device_items` (JSONB) exists
 * (matching backend/sql/006_pickup_device_items.sql) when the base schema is
 * already initialized. Never alters or discards existing `items_summary` data.
 */
export async function ensurePickupDeviceItemsSchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (deviceItemsSchemaPromise) {
    return deviceItemsSchemaPromise;
  }

  deviceItemsSchemaPromise = (async () => {
    try {
      const check = await query(
        `SELECT
           (to_regclass('public.pickup_requests') IS NOT NULL) AS table_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'pickup_requests'
               AND column_name = 'device_items'
           ) AS column_exists`
      );
      const row = check.rows[0];
      if (!row?.table_exists) {
        deviceItemsSchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }
      if (row.column_exists) {
        return { applied: true, alreadyExisted: true };
      }

      await withTransaction(async (client) => {
        await client.query(`
          ALTER TABLE pickup_requests
            ADD COLUMN IF NOT EXISTS device_items JSONB
        `);
        await client.query(`
          ALTER TABLE pickup_requests
            DROP CONSTRAINT IF EXISTS chk_pickup_device_items_array
        `);
        await client.query(`
          ALTER TABLE pickup_requests
            ADD CONSTRAINT chk_pickup_device_items_array CHECK (
              device_items IS NULL
              OR (
                jsonb_typeof(device_items) = 'array'
                AND jsonb_array_length(device_items) >= 1
                AND jsonb_array_length(device_items) <= 50
              )
            )
        `);
      });

      return { applied: true, alreadyExisted: false };
    } catch (error) {
      deviceItemsSchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 006_pickup_device_items.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return deviceItemsSchemaPromise;
}

let logisticsSchemaPromise = null;

/**
 * Safely and idempotently applies backend/sql/007_logistics_dispatch.sql
 * (Stage 9 dispatch, delivery records, logistics timeline, notifications, and
 * partner/recycler location columns) when the base schema is initialized.
 */
export async function ensureLogisticsDispatchSchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (logisticsSchemaPromise) {
    return logisticsSchemaPromise;
  }

  logisticsSchemaPromise = (async () => {
    try {
      const check = await query(
        `SELECT
           (to_regclass('public.pickup_requests') IS NOT NULL) AS base_exists,
           (to_regclass('public.dispatch_assignments') IS NOT NULL) AS dispatch_exists,
           (to_regclass('public.delivery_records') IS NOT NULL) AS delivery_exists,
           (to_regclass('public.pickup_logistics_events') IS NOT NULL) AS events_exists,
           (to_regclass('public.notifications') IS NOT NULL) AS notifications_exists`
      );
      const row = check.rows[0];
      if (!row?.base_exists) {
        logisticsSchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }

      if (
        !row.dispatch_exists ||
        !row.delivery_exists ||
        !row.events_exists ||
        !row.notifications_exists
      ) {
        const sqlPath = path.resolve(__dirname, '../../sql/007_logistics_dispatch.sql');
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const pool = getPool();
        const client = await pool.connect();
        try {
          await client.query(sqlContent);
        } finally {
          client.release();
        }
      }

      // Idempotently reconcile any pre-Stage-9 accepted pickups (status='ASSIGNED' with
      // partner_accepted_at IS NOT NULL) so they carry canonical status='ACCEPTED' and
      // matching dispatch_assignments state.
      const syncSqlPath = path.resolve(
        __dirname,
        '../../sql/008_sync_accepted_pickup_status.sql'
      );
      if (fs.existsSync(syncSqlPath)) {
        const syncSql = fs.readFileSync(syncSqlPath, 'utf8');
        const pool = getPool();
        const syncClient = await pool.connect();
        try {
          await syncClient.query(syncSql);
        } finally {
          syncClient.release();
        }
      }

      return {
        applied: true,
        alreadyExisted: Boolean(
          row.dispatch_exists &&
            row.delivery_exists &&
            row.events_exists &&
            row.notifications_exists
        ),
      };
    } catch (error) {
      logisticsSchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply Stage 9 logistics schema migrations:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return logisticsSchemaPromise;
}

let batchRecoverySchemaPromise = null;

/**
 * Safely and idempotently applies backend/sql/009_recycling_batch_recovery.sql
 * when the base schema is already initialized. Never alters or deletes existing
 * recycling batches, collection records, or EPR ledger entries.
 */
export async function ensureBatchRecoverySchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (batchRecoverySchemaPromise) {
    return batchRecoverySchemaPromise;
  }

  batchRecoverySchemaPromise = (async () => {
    try {
      const check = await query(
        `SELECT
           (to_regclass('public.recycling_batches') IS NOT NULL) AS base_exists,
           (to_regclass('public.recycling_batch_recovery_authorizations') IS NOT NULL) AS auth_table_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'recycling_batches'
               AND column_name = 'replaces_batch_id'
           ) AS replaces_col_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'recycling_batches'
               AND column_name = 'recovery_authorization_id'
           ) AS auth_col_exists`
      );
      const row = check.rows[0];
      if (!row?.base_exists) {
        batchRecoverySchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }

      if (!row.auth_table_exists || !row.replaces_col_exists || !row.auth_col_exists) {
        const sqlPath = path.resolve(
          __dirname,
          '../../sql/009_recycling_batch_recovery.sql'
        );
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const pool = getPool();
        const client = await pool.connect();
        try {
          await client.query(sqlContent);
        } finally {
          client.release();
        }
        return { applied: true, alreadyExisted: false };
      }

      return { applied: true, alreadyExisted: true };
    } catch (error) {
      batchRecoverySchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 009_recycling_batch_recovery.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return batchRecoverySchemaPromise;
}

let aiConversationSchemaPromise = null;

/**
 * Safely and idempotently applies backend/sql/010_ai_conversation_history.sql
 * when the base schema is already initialized. If the database is unreachable
 * or unconfigured, returns { applied: false } gracefully without throwing.
 */
export async function ensureAiConversationHistorySchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (aiConversationSchemaPromise) {
    return aiConversationSchemaPromise;
  }

  aiConversationSchemaPromise = (async () => {
    try {
      const check = await query(
        `SELECT
           (to_regclass('public.users') IS NOT NULL) AS base_exists,
           (to_regclass('public.ai_conversation_history') IS NOT NULL) AS ai_table_exists`
      );
      const row = check.rows[0];
      if (!row?.base_exists) {
        aiConversationSchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }

      if (!row.ai_table_exists) {
        const sqlPath = path.resolve(
          __dirname,
          '../../sql/010_ai_conversation_history.sql'
        );
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const pool = getPool();
        const client = await pool.connect();
        try {
          await client.query(sqlContent);
        } finally {
          client.release();
        }
        return { applied: true, alreadyExisted: false };
      }

      // Scrub any historical rows where GEMINI_MODEL was accidentally set to an API key
      await query(
        `UPDATE ai_conversation_history
         SET model_id = 'gemini-3.1-flash-lite (misconfigured GEMINI_MODEL redacted)',
             error_code = 'MODEL_NOT_FOUND',
             structured_response = COALESCE(
               structured_response,
               '{"error":true,"category":"MODEL_NOT_FOUND","code":"AI_MODEL_NOT_FOUND","httpStatus":404,"providerStatus":404,"providerCode":"INVALID_GEMINI_MODEL_ENV","sanitizedMessage":"GEMINI_MODEL environment variable was set to an API key instead of a Gemini model name.","model":"gemini-3.1-flash-lite","timedOut":false,"suggestedAction":"Resolved automatically by falling back to gemini-3.1-flash-lite. Update GEMINI_MODEL to gemini-3.1-flash-lite in Settings > Secrets."}'::jsonb
             )
         WHERE model_id LIKE 'AIza%'
            OR model_id LIKE '%misconfigured GEMINI_MODEL redacted%'`
      );

      return { applied: true, alreadyExisted: true };
    } catch (error) {
      aiConversationSchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 010_ai_conversation_history.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return aiConversationSchemaPromise;
}

let pickupIdempotencySchemaPromise = null;

/**
 * Safely and idempotently applies backend/sql/011_pickup_idempotency_key.sql
 * (`pickup_requests.idempotency_key` + partial unique index per citizen) when
 * the base schema is already initialized. Never alters existing pickup rows.
 */
export async function ensurePickupIdempotencySchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (pickupIdempotencySchemaPromise) {
    return pickupIdempotencySchemaPromise;
  }

  pickupIdempotencySchemaPromise = (async () => {
    try {
      const check = await query(
        `SELECT
           (to_regclass('public.pickup_requests') IS NOT NULL) AS table_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'pickup_requests'
               AND column_name = 'idempotency_key'
           ) AS column_exists`
      );
      const row = check.rows[0];
      if (!row?.table_exists) {
        pickupIdempotencySchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }

      if (!row.column_exists) {
        const sqlPath = path.resolve(
          __dirname,
          '../../sql/011_pickup_idempotency_key.sql'
        );
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const pool = getPool();
        const client = await pool.connect();
        try {
          await client.query(sqlContent);
        } finally {
          client.release();
        }
        return { applied: true, alreadyExisted: false };
      }

      return { applied: true, alreadyExisted: true };
    } catch (error) {
      pickupIdempotencySchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 011_pickup_idempotency_key.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return pickupIdempotencySchemaPromise;
}

let liveLogisticsSchemaPromise = null;

/**
 * Safely and idempotently applies backend/sql/012_live_logistics_monitoring.sql
 * when the base schema is already initialized. Never alters or deletes existing
 * pickup requests, users, or logistics events.
 */
export async function ensureLiveLogisticsSchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (liveLogisticsSchemaPromise) {
    return liveLogisticsSchemaPromise;
  }

  liveLogisticsSchemaPromise = (async () => {
    try {
      await ensureLogisticsDispatchSchema();
      const check = await query(
        `SELECT
           (to_regclass('public.pickup_requests') IS NOT NULL) AS table_exists,
           (to_regclass('public.partner_location_logs') IS NOT NULL) AS logs_table_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'users'
               AND column_name = 'location_sharing_enabled'
           ) AS sharing_col_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'pickup_requests'
               AND column_name = 'arrived_at_pickup_at'
           ) AS arrived_col_exists`
      );
      const row = check.rows[0];
      if (!row?.table_exists) {
        liveLogisticsSchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }

      if (!row.logs_table_exists || !row.sharing_col_exists || !row.arrived_col_exists) {
        const sqlPath = path.resolve(
          __dirname,
          '../../sql/012_live_logistics_monitoring.sql'
        );
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const pool = getPool();
        const client = await pool.connect();
        try {
          await client.query(sqlContent);
        } finally {
          client.release();
        }
        return { applied: true, alreadyExisted: false };
      }

      return { applied: true, alreadyExisted: true };
    } catch (error) {
      liveLogisticsSchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 012_live_logistics_monitoring.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return liveLogisticsSchemaPromise;
}

let defaultLocationSettingsSchemaPromise = null;

/**
 * Safely and idempotently applies backend/sql/013_default_location_settings.sql
 * to add configurable default location suggestion columns to dispatch_settings.
 * Never alters historical pickup requests or existing user profiles.
 */
export async function ensureDefaultLocationSettingsSchema() {
  if (!isDatabaseConfigured()) {
    return { applied: false, reason: 'not_configured' };
  }

  if (defaultLocationSettingsSchemaPromise) {
    return defaultLocationSettingsSchemaPromise;
  }

  defaultLocationSettingsSchemaPromise = (async () => {
    try {
      await ensureLogisticsDispatchSchema();
      const check = await query(
        `SELECT
           (to_regclass('public.dispatch_settings') IS NOT NULL) AS table_exists,
           EXISTS (
             SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'dispatch_settings'
               AND column_name = 'default_citizen_pickup_location'
           ) AS col_exists`
      );
      const row = check.rows[0];
      if (!row?.table_exists) {
        defaultLocationSettingsSchemaPromise = null;
        return { applied: false, reason: 'schema_not_initialized' };
      }

      if (!row.col_exists) {
        const sqlPath = path.resolve(
          __dirname,
          '../../sql/013_default_location_settings.sql'
        );
        const sqlContent = fs.readFileSync(sqlPath, 'utf8');
        const pool = getPool();
        const client = await pool.connect();
        try {
          await client.query(sqlContent);
        } finally {
          client.release();
        }
        return { applied: true, alreadyExisted: false };
      }

      return { applied: true, alreadyExisted: true };
    } catch (error) {
      defaultLocationSettingsSchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 013_default_location_settings.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return defaultLocationSettingsSchemaPromise;
}

/**
 * Cleanly shuts down the pool on server exit.
 */
export async function closePool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

