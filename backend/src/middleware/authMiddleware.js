import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';

/**
 * Verifies the Authorization: Bearer <token> header and loads the authoritative
 * user record (including current role and active status) from PostgreSQL.
 *
 * Security guarantees:
 * - Never trusts user roles submitted by the frontend.
 * - Never selects or returns password_hash.
 * - Rejects expired, malformed, or revoked/deactivated accounts.
 */
export async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required. Provide a valid Bearer token.',
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        error: 'Authentication token is missing.',
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwt.secret);
    } catch {
      return res.status(401).json({
        error: 'Invalid or expired authentication token.',
      });
    }

    const userResult = await query(
      `SELECT id, full_name, email, role, is_active
       FROM users
       WHERE id = $1`,
      [decoded.sub]
    );

    if (userResult.rows.length === 0) {
      return res.status(401).json({
        error: 'Authenticated user account no longer exists.',
      });
    }

    const user = userResult.rows[0];
    if (!user.is_active) {
      return res.status(403).json({
        error: 'Account is deactivated. Contact a platform administrator.',
      });
    }

    req.user = {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Enforces role-based authorization on the backend using the database-verified
 * role attached by authenticateToken.
 */
export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'You do not have permission to perform this action.',
      });
    }

    return next();
  };
}
