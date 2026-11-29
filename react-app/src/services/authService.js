import { apiGet, apiPost } from '../lib/apiClient';

/**
 * POST /api/v1/auth/register
 * Registers a public CITIZEN account. Always submits role = 'CITIZEN' and never allows privileged roles.
 */
export function registerCitizenAccount({
  fullName,
  email,
  password,
  phone,
  defaultAddress,
}) {
  const payload = {
    fullName: fullName.trim(),
    email: email.trim(),
    password,
    role: 'CITIZEN',
  };
  if (phone && phone.trim()) {
    payload.phone = phone.trim();
  }
  if (defaultAddress && defaultAddress.trim()) {
    payload.defaultAddress = defaultAddress.trim();
  }
  return apiPost('/auth/register', payload, { auth: false });
}

/**
 * POST /api/v1/auth/login
 * Authenticates credentials and returns { token, tokenType, expiresIn, user }.
 */
export function loginWithCredentials({ email, password }) {
  return apiPost(
    '/auth/login',
    {
      email: email.trim(),
      password,
    },
    { auth: false, suppressUnauthorizedHandler: true }
  );
}

/**
 * GET /api/v1/auth/me
 * Retrieves the database-authoritative user profile and current role.
 */
export function fetchCurrentUserProfile({ signal } = {}) {
  return apiGet('/auth/me', {
    auth: true,
    signal,
    suppressUnauthorizedHandler: true,
  });
}

/**
 * POST /api/v1/auth/logout
 * Acknowledges client-side logout (stateless JWT).
 */
export function logoutSession() {
  return apiPost('/auth/logout', {}, { auth: true, suppressUnauthorizedHandler: true });
}

/**
 * GET /api/v1/system/bootstrap-admin/status
 * Checks whether one-time initial administrator setup is currently enabled.
 */
export function fetchAdminBootstrapStatus({ signal } = {}) {
  return apiGet('/system/bootstrap-admin/status', {
    auth: false,
    signal,
    suppressUnauthorizedHandler: true,
  });
}

/**
 * POST /api/v1/system/bootstrap-admin
 * Submits one-time initial administrator provisioning authorized by the server-side
 * ADMIN_BOOTSTRAP_SECRET passed via X-Bootstrap-Secret header.
 */
export function submitAdminBootstrap({
  bootstrapSecret,
  fullName,
  email,
  password,
}) {
  return apiPost(
    '/system/bootstrap-admin',
    {
      fullName: fullName.trim(),
      email: email.trim(),
      password,
    },
    {
      auth: false,
      headers: {
        'X-Bootstrap-Secret': bootstrapSecret.trim(),
      },
      suppressUnauthorizedHandler: true,
    }
  );
}
