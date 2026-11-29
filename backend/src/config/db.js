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
        row.dispatch_exists &&
        row.delivery_exists &&
        row.events_exists &&
        row.notifications_exists
      ) {
        return { applied: true, alreadyExisted: true };
      }

      const sqlPath = path.resolve(__dirname, '../../sql/007_logistics_dispatch.sql');
      const sqlContent = fs.readFileSync(sqlPath, 'utf8');
      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query(sqlContent);
      } finally {
        client.release();
      }

      return { applied: true, alreadyExisted: false };
    } catch (error) {
      logisticsSchemaPromise = null;
      console.error(
        'Warning: Could not auto-apply 007_logistics_dispatch.sql:',
        error.message
      );
      return { applied: false, reason: error.message };
    }
  })();

  return logisticsSchemaPromise;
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
