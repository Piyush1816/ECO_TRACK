import {
  getBootstrapStatus,
  provisionInitialAdmin,
  verifyBootstrapSecret,
} from '../services/bootstrapAdminService.js';
import { findForbiddenFields } from '../utils/validators.js';

const FORBIDDEN_BOOTSTRAP_FIELDS = Object.freeze([
  'role',
  'isActive',
  'is_active',
  'id',
  'passwordHash',
  'password_hash',
]);

/**
 * GET /api/v1/system/bootstrap-admin/status
 * Reports safe boolean status of the one-time admin bootstrap mechanism.
 * Never returns secrets, emails, passwords, or hashes.
 */
export async function getBootstrapAdminStatus(_req, res, next) {
  try {
    const status = await getBootstrapStatus();
    return res.status(200).json(status);
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/v1/system/bootstrap-admin
 * Secret-gated, one-time initial administrator provisioning endpoint.
 *
 * Security gates (enforced in order):
 * 1. Permanently disabled if any ADMIN account already exists in PostgreSQL.
 * 2. Disabled unless server-side ADMIN_BOOTSTRAP_SECRET (16+ chars) is set in Secrets.
 * 3. Requires matching X-Bootstrap-Secret header verified with crypto.timingSafeEqual.
 * 4. Rejects privileged/forged body fields and enforces strong 12+ char password.
 * 5. Atomically inserts 1 ADMIN user (bcrypt) + INITIAL_BOOTSTRAP role_audit_logs row.
 */
export async function bootstrapAdmin(req, res, next) {
  try {
    const status = await getBootstrapStatus();

    if (status.adminExists) {
      return res.status(403).json({
        error:
          'Initial administrator bootstrap is permanently disabled because an administrator account already exists.',
        bootstrapDisabled: true,
      });
    }

    if (!status.bootstrapSecretConfigured) {
      return res.status(403).json({
        error:
          'Initial administrator bootstrap is disabled. Configure ADMIN_BOOTSTRAP_SECRET (minimum 16 characters) in Google AI Studio Secrets to enable one-time setup.',
        bootstrapDisabled: true,
      });
    }

    const providedSecret = req.header('X-Bootstrap-Secret') || '';
    if (!verifyBootstrapSecret(providedSecret)) {
      return res.status(403).json({
        error: 'Invalid or missing one-time bootstrap initialization secret.',
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const forbiddenFields = findForbiddenFields(body, FORBIDDEN_BOOTSTRAP_FIELDS);
    if (forbiddenFields.length > 0) {
      return res.status(403).json({
        error: `Restricted field(s) cannot be submitted during bootstrap: ${forbiddenFields.join(', ')}.`,
      });
    }

    const createdAdmin = await provisionInitialAdmin({
      fullName: body.fullName,
      email: body.email,
      password: body.password,
      reason:
        'One-time initial platform administrator provisioning via secret-gated bootstrap endpoint.',
    });

    return res.status(201).json({
      message:
        'Initial administrator account created successfully. One-time bootstrap is now permanently locked.',
      user: createdAdmin,
      bootstrapDisabled: true,
    });
  } catch (error) {
    return next(error);
  }
}
