import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

// Read signing key from server-side environment; generate an ephemeral in-memory
// key only for non-production local runs when not yet configured.
let resolvedJwtSecret = process.env.JWT_SECRET;
if (!resolvedJwtSecret) {
  if (isProduction) {
    throw new Error('JWT_SECRET environment variable must be set in production.');
  }
  resolvedJwtSecret = crypto.randomBytes(32).toString('hex');
}

const allowedOrigins = (
  process.env.CORS_ORIGIN || 'http://localhost:3000,http://localhost:3001'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,
  port: Number.parseInt(process.env.PORT || '4000', 10),
  corsOrigins: allowedOrigins,
  db: {
    connectionString: (process.env.DATABASE_URL || '').trim(),
    host: (process.env.DB_HOST || process.env.PGHOST || 'localhost').trim(),
    port: Number.parseInt(process.env.DB_PORT || process.env.PGPORT || '5432', 10),
    database: (process.env.DB_NAME || process.env.PGDATABASE || 'ecotrack').trim(),
    user: (process.env.DB_USER || process.env.PGUSER || '').trim(),
    password: process.env.DB_PASSWORD || process.env.PGPASSWORD || '',
    sslPreference: (process.env.DB_SSL || 'true').trim().toLowerCase(),
    ssl: (process.env.DB_SSL || 'true').trim().toLowerCase() !== 'false',
    max: Number.parseInt(process.env.DB_POOL_MAX || '10', 10),
  },
  jwt: {
    secret: resolvedJwtSecret,
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
  },
  security: {
    bcryptSaltRounds: Math.max(
      10,
      Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10)
    ),
    loginRateLimitWindowMs: Number.parseInt(
      process.env.LOGIN_RATE_LIMIT_WINDOW_MS || '900000',
      10
    ),
    loginRateLimitMax: Number.parseInt(
      process.env.LOGIN_RATE_LIMIT_MAX || '10',
      10
    ),
  },
  bootstrap: {
    secret: (process.env.ADMIN_BOOTSTRAP_SECRET || '').trim(),
    minSecretLength: 16,
  },
  dispatch: {
    acceptanceTimeoutMinutes: Math.max(
      1,
      Number.parseInt(process.env.DISPATCH_ACCEPTANCE_TIMEOUT_MINUTES || '15', 10)
    ),
    maxActiveJobsPerPartner: Math.max(
      1,
      Number.parseInt(process.env.DISPATCH_MAX_ACTIVE_JOBS_PER_PARTNER || '3', 10)
    ),
    defaultServiceRadiusKm: Math.max(
      1,
      Number.parseFloat(process.env.DISPATCH_DEFAULT_RADIUS_KM || '25')
    ),
  },
  ai: {
    apiKey: (process.env.GEMINI_API_KEY || '').trim(),
    model: (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim(),
    timeoutMs: Math.max(
      2000,
      Number.parseInt(process.env.AI_REQUEST_TIMEOUT_MS || '20000', 10)
    ),
    rateLimitWindowMs: Math.max(
      1000,
      Number.parseInt(process.env.AI_RATE_LIMIT_WINDOW_MS || '60000', 10)
    ),
    rateLimitMax: Math.max(
      1,
      Number.parseInt(process.env.AI_RATE_LIMIT_MAX || '20', 10)
    ),
  },
};

