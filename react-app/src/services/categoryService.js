import { apiGet } from '../lib/apiClient';

/**
 * GET /api/v1/categories
 * Fetches active e-waste categories directly from PostgreSQL ewaste_categories.
 */
export function fetchEwasteCategories({ signal } = {}) {
  return apiGet('/categories', { auth: false, signal });
}
