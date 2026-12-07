import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

/**
 * Protects login endpoints against brute-force credential stuffing attempts.
 * Ready to mount on POST /api/v1/auth/login in Stage 3.
 */
export const loginRateLimiter = rateLimit({
  windowMs: env.security.loginRateLimitWindowMs,
  max: env.security.loginRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many login attempts from this address. Please try again later.',
  },
});

/**
 * Strictly limits attempts against the one-time initial administrator bootstrap endpoint.
 */
export const bootstrapRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many bootstrap attempts from this address. Please try again later.',
  },
});

/**
 * Rate-limits POST /api/v1/ai/ask requests per IP / user to prevent automated
 * quota exhaustion against the server-side Gemini API.
 */
export const aiAskRateLimiter = rateLimit({
  windowMs: env.ai?.rateLimitWindowMs || 60 * 1000,
  max: env.ai?.rateLimitMax || 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many AI assistant requests. Please wait a minute before asking another question.',
  },
});

