import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query, ensureLogisticsDispatchSchema } from '../config/db.js';
import { ROLES } from '../utils/constants.js';
import { normalizeEmail } from '../utils/validators.js';

// Precomputed dummy bcrypt hash used when an email is not found during login
// so invalid-email and invalid-password timings stay consistent.
const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7H4Q4o6M6x8Z8o7M6x8Z8o7M6x8Z8o.';

function createHttpError(statusCode, message, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) {
    err.details = details;
  }
  return err;
}

/**
 * Formats a PostgreSQL users row into a safe API response object.
 * Never includes password_hash or internal database metadata.
 */
export function formatSafeUser(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    phone: row.phone ?? null,
    defaultAddress: row.default_address ?? null,
    serviceArea: row.service_area ?? null,
    latitude:
      row.latitude !== null && row.latitude !== undefined
        ? Number(row.latitude)
        : null,
    longitude:
      row.longitude !== null && row.longitude !== undefined
        ? Number(row.longitude)
        : null,
    facilityName: row.facility_name ?? null,
    facilityAddress: row.facility_address ?? null,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Registers a new public user account.
 * Security: Always enforces ROLES.CITIZEN server-side regardless of input.
 */
export async function registerCitizen({
  fullName,
  email,
  password,
  phone = null,
  defaultAddress = null,
}) {
  const normalizedEmail = normalizeEmail(email);

  const existingResult = await query(
    'SELECT id FROM users WHERE LOWER(email) = $1',
    [normalizedEmail]
  );

  if (existingResult.rows.length > 0) {
    throw createHttpError(409, 'An account with this email address already exists.');
  }

  const passwordHash = await bcrypt.hash(password, env.security.bcryptSaltRounds);

  const insertResult = await query(
    `INSERT INTO users (
       full_name,
       email,
       password_hash,
       role,
       phone,
       default_address,
       is_active
     )
     VALUES ($1, $2, $3, $4, $5, $6, TRUE)
     RETURNING id, full_name, email, role, phone, default_address, is_active, created_at, updated_at`,
    [
      fullName.trim(),
      normalizedEmail,
      passwordHash,
      ROLES.CITIZEN,
      phone ? phone.trim() : null,
      defaultAddress ? defaultAddress.trim() : null,
    ]
  );

  return formatSafeUser(insertResult.rows[0]);
}

/**
 * Authenticates a user with email & password and returns a signed JWT + safe user profile.
 */
export async function loginUser({ email, password }) {
  await ensureLogisticsDispatchSchema().catch(() => {});
  const normalizedEmail = normalizeEmail(email);

  const result = await query(
    `SELECT
       id, full_name, email, password_hash, role, phone, default_address,
       service_area, latitude, longitude, facility_name, facility_address,
       is_active, created_at, updated_at
     FROM users
     WHERE LOWER(email) = $1`,
    [normalizedEmail]
  );

  if (result.rows.length === 0) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw createHttpError(401, 'Invalid email or password.');
  }

  const userRow = result.rows[0];
  const isPasswordValid = await bcrypt.compare(password, userRow.password_hash);

  if (!isPasswordValid) {
    throw createHttpError(401, 'Invalid email or password.');
  }

  if (!userRow.is_active) {
    throw createHttpError(
      403,
      'Account is inactive. Contact a platform administrator.'
    );
  }

  const token = jwt.sign(
    {
      sub: userRow.id,
      role: userRow.role,
    },
    env.jwt.secret,
    {
      expiresIn: env.jwt.expiresIn,
    }
  );

  return {
    token,
    tokenType: 'Bearer',
    expiresIn: env.jwt.expiresIn,
    user: formatSafeUser(userRow),
  };
}

/**
 * Retrieves the authoritative profile for an authenticated user directly from PostgreSQL.
 * Never selects password_hash.
 */
export async function getAuthoritativeUserProfile(userId) {
  await ensureLogisticsDispatchSchema().catch(() => {});
  const result = await query(
    `SELECT
       id, full_name, email, role, phone, default_address,
       service_area, latitude, longitude, facility_name, facility_address,
       is_active, created_at, updated_at
     FROM users
     WHERE id = $1`,
    [userId]
  );

  if (result.rows.length === 0) {
    throw createHttpError(404, 'User account not found.');
  }

  const userRow = result.rows[0];
  if (!userRow.is_active) {
    throw createHttpError(
      403,
      'Account is inactive. Contact a platform administrator.'
    );
  }

  return formatSafeUser(userRow);
}

/**
 * Updates editable self-profile fields for the authenticated user (fullName, phone,
 * defaultAddress, serviceArea, and optional saved GPS coordinates).
 * Strictly scopes UPDATE to the authenticated user's own active row and never alters
 * email, role, password_hash, is_active, or admin-controlled limits.
 */
export async function updateUserProfile({
  userId,
  fullName,
  phone,
  defaultAddress,
  serviceArea,
  latitude,
  longitude,
}) {
  await ensureLogisticsDispatchSchema().catch(() => {});

  const setClauses = [];
  const params = [];

  if (fullName !== undefined) {
    params.push(fullName);
    setClauses.push(`full_name = $${params.length}`);
  }
  if (phone !== undefined) {
    params.push(phone);
    setClauses.push(`phone = $${params.length}`);
  }
  if (defaultAddress !== undefined) {
    params.push(defaultAddress);
    setClauses.push(`default_address = $${params.length}`);
  }
  if (serviceArea !== undefined) {
    params.push(serviceArea);
    setClauses.push(`service_area = $${params.length}`);
  }
  if (latitude !== undefined && longitude !== undefined) {
    params.push(latitude);
    setClauses.push(`latitude = $${params.length}`);
    params.push(longitude);
    setClauses.push(`longitude = $${params.length}`);
    setClauses.push(
      latitude === null && longitude === null
        ? 'last_location_updated_at = NULL'
        : 'last_location_updated_at = NOW()'
    );
  }

  if (setClauses.length === 0) {
    throw createHttpError(400, 'Provide at least one editable profile field to update.');
  }

  setClauses.push('updated_at = NOW()');
  params.push(userId);
  const idIdx = params.length;

  const result = await query(
    `UPDATE users
     SET ${setClauses.join(', ')}
     WHERE id = $${idIdx} AND is_active = TRUE
     RETURNING
       id, full_name, email, role, phone, default_address,
       service_area, latitude, longitude, facility_name, facility_address,
       is_active, created_at, updated_at`,
    params
  );

  if (result.rows.length === 0) {
    throw createHttpError(404, 'Active user account not found.');
  }

  return formatSafeUser(result.rows[0]);
}
