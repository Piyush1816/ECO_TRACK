import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { query, withTransaction } from '../config/db.js';
import { formatSafeUser } from './authService.js';
import { ROLES, ROLE_CHANGE_SOURCES } from '../utils/constants.js';
import {
  isValidEmail,
  isValidFullName,
  isValidPassword,
  normalizeEmail,
} from '../utils/validators.js';

export const ADMIN_BOOTSTRAP_LOCK_KEY = 84729104;
export const ADMIN_MIN_PASSWORD_LENGTH = 12;

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

/**
 * Checks whether the server-side ADMIN_BOOTSTRAP_SECRET is configured with
 * sufficient entropy (minimum 16 characters). Never exposes the secret value.
 */
export function isBootstrapSecretConfigured(secretValue = env.bootstrap.secret) {
  return (
    typeof secretValue === 'string' &&
    secretValue.trim().length >= env.bootstrap.minSecretLength
  );
}

/**
 * Constant-time verification of the one-time bootstrap secret using SHA-256 digests
 * and crypto.timingSafeEqual so length/content timing leaks cannot occur.
 */
export function verifyBootstrapSecret(
  providedSecret,
  expectedSecret = env.bootstrap.secret
) {
  if (
    typeof providedSecret !== 'string' ||
    !providedSecret.trim() ||
    !isBootstrapSecretConfigured(expectedSecret)
  ) {
    return false;
  }

  const expectedDigest = crypto
    .createHash('sha256')
    .update(expectedSecret.trim(), 'utf8')
    .digest();
  const providedDigest = crypto
    .createHash('sha256')
    .update(providedSecret.trim(), 'utf8')
    .digest();

  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

/**
 * Validates input payload for one-time initial administrator creation.
 */
export function validateBootstrapAdminInput({ fullName, email, password }) {
  const errors = {};

  if (!isValidFullName(fullName)) {
    errors.fullName = 'Full name must be between 2 and 120 characters.';
  }
  if (!isValidEmail(email)) {
    errors.email = 'A valid email address is required.';
  }
  if (
    !isValidPassword(password) ||
    typeof password !== 'string' ||
    password.length < ADMIN_MIN_PASSWORD_LENGTH
  ) {
    errors.password = `Administrator password must be between ${ADMIN_MIN_PASSWORD_LENGTH} and 128 characters.`;
  }

  return errors;
}

/**
 * Returns safe boolean status of the one-time admin bootstrap mechanism.
 * Never returns user emails, secrets, password hashes, or row counts.
 */
export async function getBootstrapStatus({
  queryFn = query,
  configuredSecret = env.bootstrap.secret,
} = {}) {
  const result = await queryFn(
    'SELECT COUNT(*)::int AS admin_count FROM users WHERE role = $1',
    [ROLES.ADMIN]
  );

  const adminExists = Number(result.rows[0]?.admin_count || 0) > 0;
  const bootstrapSecretConfigured = isBootstrapSecretConfigured(configuredSecret);
  const bootstrapEnabled = !adminExists && bootstrapSecretConfigured;

  let lockedReason = null;
  if (adminExists) {
    lockedReason =
      'An administrator account already exists. One-time admin bootstrap is permanently disabled.';
  } else if (!bootstrapSecretConfigured) {
    lockedReason =
      'One-time admin bootstrap is currently disabled. Set ADMIN_BOOTSTRAP_SECRET (16+ characters) in Google AI Studio Secrets to enable it.';
  }

  return {
    adminExists,
    bootstrapSecretConfigured,
    bootstrapEnabled,
    lockedReason,
  };
}

/**
 * Atomically provisions the single initial ADMIN account inside a PostgreSQL
 * transaction guarded by an advisory lock, hashing the password with bcrypt
 * and recording an INITIAL_BOOTSTRAP row in role_audit_logs.
 *
 * Permanently refuses to run once any ADMIN row exists in users.
 */
export async function provisionInitialAdmin(
  {
    fullName,
    email,
    password,
    reason = 'One-time initial platform administrator provisioning.',
  },
  { withTransactionFn = withTransaction } = {}
) {
  const validationErrors = validateBootstrapAdminInput({
    fullName,
    email,
    password,
  });

  if (Object.keys(validationErrors).length > 0) {
    throw createHttpError(400, 'Validation failed.', validationErrors);
  }

  const normalizedEmail = normalizeEmail(email);
  const passwordHash = await bcrypt.hash(password, env.security.bcryptSaltRounds);

  const createdAdmin = await withTransactionFn(async (client) => {
    // Acquire transaction-scoped advisory lock to prevent concurrent duplicate admins
    await client.query('SELECT pg_advisory_xact_lock($1)', [
      ADMIN_BOOTSTRAP_LOCK_KEY,
    ]);

    const existingAdmins = await client.query(
      'SELECT COUNT(*)::int AS admin_count FROM users WHERE role = $1',
      [ROLES.ADMIN]
    );

    if (Number(existingAdmins.rows[0]?.admin_count || 0) > 0) {
      throw createHttpError(
        409,
        'Initial administrator provisioning is permanently locked: an ADMIN account already exists. Use authenticated Admin role-assignment APIs for subsequent role changes.'
      );
    }

    const existingEmail = await client.query(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [normalizedEmail]
    );

    if (existingEmail.rows.length > 0) {
      throw createHttpError(
        409,
        'An account with this email address already exists. Use a unique email address for the initial administrator account.'
      );
    }

    const userInsert = await client.query(
      `INSERT INTO users (full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id, full_name, email, role, phone, default_address, is_active, created_at, updated_at`,
      [fullName.trim(), normalizedEmail, passwordHash, ROLES.ADMIN]
    );

    const adminRow = userInsert.rows[0];

    await client.query(
      `INSERT INTO role_audit_logs (
         target_user_id,
         previous_role,
         new_role,
         changed_by,
         change_source,
         reason
       )
       VALUES ($1, NULL, $2, NULL, $3, $4)`,
      [
        adminRow.id,
        ROLES.ADMIN,
        ROLE_CHANGE_SOURCES.INITIAL_BOOTSTRAP,
        reason,
      ]
    );

    return formatSafeUser(adminRow);
  });

  return createdAdmin;
}
