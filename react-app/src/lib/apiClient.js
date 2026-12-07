/**
 * EcoTrack Centralized REST API Client
 *
 * Communicates with the Node.js + Express.js + PostgreSQL backend over same-origin
 * '/api/v1' routes served by the full-stack server.
 * Never reads or stores DATABASE_URL, JWT_SECRET, or client-trusted user roles.
 */

const TOKEN_STORAGE_KEY = 'ecotrack_jwt_token';

export const API_CONFIG = Object.freeze({
  baseUrl: '/api/v1',
});

let inMemoryToken = null;
let unauthorizedHandler = null;

export class ApiError extends Error {
  constructor(
    message,
    {
      status = 0,
      code = null,
      category = null,
      diagnostics = null,
      details = null,
      isNetworkError = false,
    } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.category = category;
    this.diagnostics = diagnostics;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

export function getAuthToken() {
  if (inMemoryToken) {
    return inMemoryToken;
  }
  try {
    const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored && typeof stored === 'string' && stored.trim()) {
      inMemoryToken = stored.trim();
      return inMemoryToken;
    }
  } catch {
    // Storage access unavailable
  }
  return null;
}

export function setAuthToken(token) {
  const normalized =
    typeof token === 'string' && token.trim() ? token.trim() : null;
  inMemoryToken = normalized;
  try {
    if (normalized) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Storage access unavailable
  }
}

export function clearAuthToken() {
  setAuthToken(null);
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

export function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export function formatApiErrorMessage(error, fallback = 'Request failed. Please try again.') {
  if (!error) return fallback;
  if (error instanceof ApiError) {
    if (error.details && typeof error.details === 'object' && !Array.isArray(error.details)) {
      const detailValues = Object.values(error.details).filter(
        (v) => typeof v === 'string' && v.trim()
      );
      if (detailValues.length > 0 && error.message === 'Validation failed.') {
        return detailValues.join(' ');
      }
    }
    return error.message || fallback;
  }
  if (typeof error.message === 'string' && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

export async function apiRequest(
  path,
  {
    method = 'GET',
    body,
    query,
    headers: customHeaders,
    auth = true,
    signal,
    suppressUnauthorizedHandler = false,
  } = {}
) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const queryString = query ? buildQueryString(query) : '';
  const url = `${API_CONFIG.baseUrl}${normalizedPath}${queryString}`;

  const headers = {
    Accept: 'application/json',
    ...(customHeaders && typeof customHeaders === 'object' ? customHeaders : {}),
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (networkErr) {
    if (networkErr?.name === 'AbortError') {
      throw networkErr;
    }
    throw new ApiError(
      `Unable to reach the EcoTrack API (${API_CONFIG.baseUrl}). Verify the application server is running and try again.`,
      { status: 0, isNetworkError: true }
    );
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    const text = await response.text().catch(() => '');
    data = text ? { message: text } : null;
  }

  if (!response.ok) {
    const errorMessage =
      data?.error ||
      data?.message ||
      `Request failed with status ${response.status}.`;
    const apiError = new ApiError(errorMessage, {
      status: response.status,
      code: data?.code ?? null,
      category: data?.category ?? data?.diagnostics?.category ?? null,
      diagnostics: data?.diagnostics ?? null,
      details: data?.details ?? null,
    });

    if (
      response.status === 401 &&
      auth &&
      !suppressUnauthorizedHandler &&
      unauthorizedHandler
    ) {
      unauthorizedHandler(apiError);
    }

    throw apiError;
  }

  return data;
}

export function apiGet(path, options = {}) {
  return apiRequest(path, { ...options, method: 'GET' });
}

export function apiPost(path, body, options = {}) {
  return apiRequest(path, { ...options, method: 'POST', body });
}

export function apiPatch(path, body, options = {}) {
  return apiRequest(path, { ...options, method: 'PATCH', body });
}

export function apiPut(path, body, options = {}) {
  return apiRequest(path, { ...options, method: 'PUT', body });
}

export function apiDelete(path, options = {}) {
  return apiRequest(path, { ...options, method: 'DELETE' });
}
