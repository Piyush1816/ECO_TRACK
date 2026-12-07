import {
  registerCitizen,
  loginUser,
  getAuthoritativeUserProfile,
  updateUserProfile,
} from '../services/authService.js';
import { ROLES } from '../utils/constants.js';
import {
  isValidEmail,
  isValidFullName,
  isValidPassword,
  findForbiddenFields,
} from '../utils/validators.js';
import { validateCoordinatePair } from '../utils/geo.js';

export const FORBIDDEN_SELF_PROFILE_FIELDS = Object.freeze([
  'id',
  'userId',
  'user_id',
  'email',
  'role',
  'userRole',
  'user_role',
  'isActive',
  'is_active',
  'password',
  'passwordHash',
  'password_hash',
  'maxActiveJobs',
  'max_active_jobs',
  'availabilityStatus',
  'availability_status',
  'permissions',
]);

export function validateProfileUpdatePayload(rawBody) {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

  const restrictedFields = findForbiddenFields(body, FORBIDDEN_SELF_PROFILE_FIELDS);
  if (restrictedFields.length > 0) {
    return {
      ok: false,
      statusCode: 403,
      error:
        'Protected account identity and authorization fields (email, role, active status, ID, or admin limits) cannot be modified from profile settings.',
      details: { restrictedFields },
    };
  }

  const errors = {};
  const data = {};

  if (Object.prototype.hasOwnProperty.call(body, 'fullName')) {
    if (!isValidFullName(body.fullName)) {
      errors.fullName = 'Full name must be between 2 and 120 characters.';
    } else {
      data.fullName = body.fullName.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
    if (
      body.phone !== null &&
      (typeof body.phone !== 'string' || body.phone.trim().length > 32)
    ) {
      errors.phone = 'Phone number must be a text string of at most 32 characters.';
    } else {
      data.phone =
        body.phone === null || body.phone.trim() === '' ? null : body.phone.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'defaultAddress')) {
    if (
      body.defaultAddress !== null &&
      (typeof body.defaultAddress !== 'string' || body.defaultAddress.trim().length > 500)
    ) {
      errors.defaultAddress =
        'Default address must be a text string of at most 500 characters.';
    } else {
      data.defaultAddress =
        body.defaultAddress === null || body.defaultAddress.trim() === ''
          ? null
          : body.defaultAddress.trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'serviceArea')) {
    if (
      body.serviceArea !== null &&
      (typeof body.serviceArea !== 'string' || body.serviceArea.trim().length > 120)
    ) {
      errors.serviceArea =
        'Service area must be a text string of at most 120 characters.';
    } else {
      data.serviceArea =
        body.serviceArea === null || body.serviceArea.trim() === ''
          ? null
          : body.serviceArea.trim();
    }
  }

  const hasCoords =
    Object.prototype.hasOwnProperty.call(body, 'latitude') ||
    Object.prototype.hasOwnProperty.call(body, 'longitude');

  if (hasCoords) {
    if (
      (body.latitude === null || body.latitude === '') &&
      (body.longitude === null || body.longitude === '')
    ) {
      data.latitude = null;
      data.longitude = null;
    } else {
      const coordCheck = validateCoordinatePair(body.latitude, body.longitude, {
        required: false,
        fieldPrefix: 'Profile',
      });
      if (coordCheck.errors.length > 0) {
        errors.location = coordCheck.errors.join(' ');
      } else {
        data.latitude = coordCheck.latitude;
        data.longitude = coordCheck.longitude;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Validation failed.',
      details: errors,
    };
  }

  if (Object.keys(data).length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provide at least one editable profile field to update.',
    };
  }

  return { ok: true, data };
}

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
 * PATCH /api/v1/auth/me
 * Updates the authenticated user's editable profile fields (fullName, phone,
 * defaultAddress, serviceArea, and optional saved GPS coordinates).
 */
export async function updateMe(req, res, next) {
  try {
    const validation = validateProfileUpdatePayload(req.body);
    if (!validation.ok) {
      return res.status(validation.statusCode).json({
        error: validation.error,
        details: validation.details,
      });
    }

    const user = await updateUserProfile({
      userId: req.user.id,
      ...validation.data,
    });

    return res.status(200).json({
      message: 'Profile updated successfully.',
      user,
    });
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
