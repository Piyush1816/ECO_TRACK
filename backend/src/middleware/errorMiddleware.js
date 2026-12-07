import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  return res.status(404).json({
    error: `Route ${req.method} ${req.originalUrl} not found.`,
  });
}

/**
 * Centralized error handler.
 * Maps PostgreSQL integrity error codes to safe client messages without leaking
 * internal SQL details, connection strings, or stack traces.
 */
export function errorHandler(err, _req, res, _next) {
  if (err.code === '23505') {
    return res.status(409).json({
      error: 'A record with this unique identifier already exists.',
    });
  }

  if (err.code === '23503') {
    return res.status(400).json({
      error: 'Referenced record does not exist or cannot be removed while in use.',
    });
  }

  if (err.code === '23514') {
    return res.status(400).json({
      error: 'Submitted data violates a database integrity constraint.',
    });
  }

  if (err.code === '22P02') {
    return res.status(400).json({
      error: 'Invalid identifier or input format.',
    });
  }

  if (err.code === 'DB_NOT_CONFIGURED') {
    return res.status(503).json({
      error:
        'PostgreSQL database is not configured. Add the DATABASE_URL secret in Google AI Studio Secrets and restart the server.',
    });
  }

  if (err.code === '42P01') {
    return res.status(503).json({
      error:
        'PostgreSQL database schema is not initialized. Apply backend/sql/001_schema.sql through 005_admin_management.sql to your database.',
    });
  }

  if (
    err.code === 'ECONNREFUSED' ||
    err.code === 'ENOTFOUND' ||
    err.code === 'ETIMEDOUT' ||
    err.code === 'ECONNRESET' ||
    err.code === '28P01' ||
    err.code === '3D000' ||
    err.code === '57P03'
  ) {
    return res.status(503).json({
      error:
        'PostgreSQL database is currently unreachable. Verify your server-side DATABASE_URL secret and database availability.',
    });
  }

  const statusCode = err.statusCode || 500;
  const isAiDiagnosticError = Boolean(
    (typeof err.code === 'string' && err.code.startsWith('AI_')) ||
      err.diagnostics
  );

  const response = {
    error:
      statusCode >= 500 && !isAiDiagnosticError
        ? 'An internal server error occurred.'
        : err.message || 'Request failed.',
  };

  if (err.code && (statusCode < 500 || isAiDiagnosticError)) {
    response.code = err.code;
  }

  if (err.category && isAiDiagnosticError) {
    response.category = err.category;
  }

  if (err.diagnostics && isAiDiagnosticError) {
    response.diagnostics = err.diagnostics;
  }

  if ((statusCode < 500 || isAiDiagnosticError) && err.details) {
    response.details = err.details;
  }

  if (!env.isProduction && statusCode >= 500) {
    console.error('[Backend Error]', err.message);
  }

  return res.status(statusCode).json(response);
}

