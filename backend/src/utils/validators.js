/**
 * Server-side input validation helpers for EcoTrack REST APIs.
 */

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim());
}

export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

export function isValidFullName(fullName) {
  return (
    typeof fullName === 'string' &&
    fullName.trim().length >= 2 &&
    fullName.trim().length <= 120
  );
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function isPositiveNumber(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    return false;
  }
  const num = Number(value);
  return Number.isFinite(num) && num > 0;
}

export function isNonNegativeNumber(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    return false;
  }
  const num = Number(value);
  return Number.isFinite(num) && num >= 0;
}

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * Validates estimated/actual e-waste weight in kg matching PostgreSQL NUMERIC(10,3)
 * and CHECK (weight > 0 AND weight <= 10000).
 */
export function parseValidWeightKg(value, { maxKg = 10000 } = {}) {
  if (!isPositiveNumber(value)) {
    return null;
  }
  const rounded = Math.round(Number(value) * 1000) / 1000;
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded > maxKg) {
    return null;
  }
  return rounded;
}

/**
 * Checks whether a string is a real YYYY-MM-DD calendar date (e.g. rejects 2026-02-30).
 */
export function isValidIsoDate(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  const match = ISO_DATE_REGEX.exec(trimmed);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Returns today's calendar date as YYYY-MM-DD based on server local time.
 */
export function getLocalTodayIsoDate(referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validates that a YYYY-MM-DD pickup date is a real date, not in the past,
 * and within maxDaysAhead (default 365 days).
 */
export function isValidPickupDate(
  value,
  { referenceDate = new Date(), maxDaysAhead = 365 } = {}
) {
  if (!isValidIsoDate(value)) {
    return false;
  }
  const trimmed = value.trim();
  const todayIso = getLocalTodayIsoDate(referenceDate);
  if (trimmed < todayIso) {
    return false;
  }

  const [tYear, tMonth, tDay] = todayIso.split('-').map(Number);
  const [dYear, dMonth, dDay] = trimmed.split('-').map(Number);
  const todayUtcMs = Date.UTC(tYear, tMonth - 1, tDay);
  const targetUtcMs = Date.UTC(dYear, dMonth - 1, dDay);
  const diffDays = (targetUtcMs - todayUtcMs) / (1000 * 60 * 60 * 24);

  return diffDays >= 0 && diffDays <= maxDaysAhead;
}

export function isValidTextLength(value, minLength, maxLength) {
  if (typeof value !== 'string') {
    return false;
  }
  const len = value.trim().length;
  return len >= minLength && len <= maxLength;
}

export function parsePositiveInt(value, fallback, { min = 1, max = 100 } = {}) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (!/^\d+$/.test(String(value).trim())) {
    return null;
  }
  const parsed = Number.parseInt(String(value).trim(), 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

/**
 * Escapes PostgreSQL LIKE/ILIKE metacharacters (\, %, _) for safe literal substring search.
 */
export function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

/**
 * Returns any restricted field names present in an incoming request body.
 */
export function findForbiddenFields(body, forbiddenFieldNames) {
  if (!body || typeof body !== 'object') {
    return [];
  }
  return forbiddenFieldNames.filter((field) =>
    Object.prototype.hasOwnProperty.call(body, field)
  );
}
