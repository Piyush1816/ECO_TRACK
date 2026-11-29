import {
  registerCitizen,
  loginUser,
  getAuthoritativeUserProfile,
} from '../services/authService.js';
import { ROLES } from '../utils/constants.js';
import {
  isValidEmail,
  isValidFullName,
  isValidPassword,
} from '../utils/validators.js';

/**
 * POST /api/v1/auth/register
 * Public registration endpoint — creates CITIZEN accounts exclusively.
 */
export async function register(req, res, next) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { fullName, email, password, phone, defaultAddress, role } = body;

    // Never allow public registration to claim privileged roles
    if (role !== undefined && role !== null && String(role).toUpperCase() !== ROLES.CITIZEN) {
      return res.status(403).json({
        error:
          'Public registration creates CITIZEN accounts only. Privileged roles (COLLECTION_PARTNER, RECYCLER, ADMIN) must be assigned by an authenticated administrator.',
      });
    }

    const validationErrors = {};

    if (!isValidFullName(fullName)) {
      validationErrors.fullName = 'Full name must be between 2 and 120 characters.';
    }
    if (!isValidEmail(email)) {
      validationErrors.email = 'A valid email address is required.';
    }
    if (!isValidPassword(password)) {
      validationErrors.password = 'Password must be between 8 and 128 characters.';
    }
    if (phone !== undefined && phone !== null && typeof phone !== 'string') {
      validationErrors.phone = 'Phone must be a text string.';
    }
    if (
      defaultAddress !== undefined &&
      defaultAddress !== null &&
      typeof defaultAddress !== 'string'
    ) {
      validationErrors.defaultAddress = 'Default address must be a text string.';
    }

    if (Object.keys(validationErrors).length > 0) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: validationErrors,
      });
    }

    const user = await registerCitizen({
      fullName,
      email,
      password,
      phone,
      defaultAddress,
    });

    return res.status(201).json({
      message: 'Citizen account registered successfully.',
      user,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/v1/auth/login
 * Validates credentials, verifies bcrypt hash, checks active status, and issues a signed JWT.
 */
export async function login(req, res, next) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { email, password } = body;

    const validationErrors = {};
    if (!isValidEmail(email)) {
      validationErrors.email = 'A valid email address is required.';
    }
    if (typeof password !== 'string' || password.length === 0) {
      validationErrors.password = 'Password is required.';
    }

    if (Object.keys(validationErrors).length > 0) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: validationErrors,
      });
    }

    const authResult = await loginUser({ email, password });

    return res.status(200).json({
      message: 'Authentication successful.',
      ...authResult,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/v1/auth/me
 * Returns the authenticated user's authoritative profile from PostgreSQL.
 */
export async function getMe(req, res, next) {
  try {
    const user = await getAuthoritativeUserProfile(req.user.id);
    return res.status(200).json({ user });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/v1/auth/logout
 *
 * Stateless JWT Logout Notice:
 * EcoTrack uses stateless signed Bearer JWTs in Stage 3 without a server-side token
 * revocation/denylist store. Calling this endpoint confirms logout intent so the client
 * clears the JWT from memory, but the previously issued JWT is NOT revoked server-side
 * and remains cryptographically valid until its configured JWT_EXPIRES_IN expiration.
 */
export function logout(_req, res) {
  return res.status(200).json({
    message:
      'Logout acknowledged. Discard the Bearer token on the client to end the session.',
    statelessJwtLimitation:
      'Server-side token revocation is not enabled in Stage 3; existing tokens expire automatically based on JWT_EXPIRES_IN.',
  });
}
