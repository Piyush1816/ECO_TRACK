/**
 * Structured multi-device validation, normalization, and formatting utilities
 * for EcoTrack pickup requests.
 *
 * Canonical stored JSONB format:
 *   [
 *     { "name": "Adapter", "quantity": 1 },
 *     { "name": "Tablet", "quantity": 1 },
 *     { "name": "Laptop", "quantity": 2 }
 *   ]
 */

export const MAX_DEVICE_ITEMS = 50;
export const MAX_DEVICE_NAME_LENGTH = 80;
export const MAX_DEVICE_QUANTITY = 10000;
export const MAX_ITEMS_SUMMARY_LENGTH = 1000;

function normalizeDeviceName(rawName) {
  if (typeof rawName !== 'string') {
    return '';
  }
  return rawName.replace(/\s+/g, ' ').trim();
}

function parseStrictPositiveInteger(rawQty) {
  if (typeof rawQty === 'number') {
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > MAX_DEVICE_QUANTITY) {
      return null;
    }
    return rawQty;
  }

  if (typeof rawQty === 'string') {
    const trimmed = rawQty.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_DEVICE_QUANTITY) {
      return null;
    }
    return parsed;
  }

  return null;
}

/**
 * Formats a normalized deviceItems array into a clean human-readable summary
 * stored in pickup_requests.items_summary (preserving full-text ILIKE search
 * and satisfying CHECK (char_length(trim(items_summary)) >= 4)).
 */
export function formatDeviceItemsSummary(deviceItems) {
  if (!Array.isArray(deviceItems) || deviceItems.length === 0) {
    return '';
  }
  return deviceItems.map((item) => `${item.name} (${item.quantity}x)`).join(', ');
}

/**
 * Validates and normalizes an incoming deviceItems array from API payloads.
 * Enforces:
 * - Non-empty array (1..50 entries)
 * - Non-empty device name (1..80 chars)
 * - Positive integer quantity (1..10000)
 * - Case-insensitive unique device names
 * - Derived itemsSummary length between 4 and 1000 characters
 */
export function validateAndNormalizeDeviceItems(rawItems) {
  if (!Array.isArray(rawItems)) {
    return {
      ok: false,
      error: 'Devices must be provided as a non-empty list of device objects.',
    };
  }

  if (rawItems.length === 0) {
    return {
      ok: false,
      error: 'Add at least one electronic device with its quantity.',
    };
  }

  if (rawItems.length > MAX_DEVICE_ITEMS) {
    return {
      ok: false,
      error: `A pickup request can include at most ${MAX_DEVICE_ITEMS} distinct devices.`,
    };
  }

  const normalized = [];
  const seenNames = new Set();

  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const entry = rawItems[idx];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return {
        ok: false,
        error: `Device entry #${idx + 1} must be an object containing name and quantity.`,
      };
    }

    const name = normalizeDeviceName(entry.name);
    if (name.length === 0) {
      return {
        ok: false,
        error: `Device #${idx + 1} must include a non-empty device name.`,
      };
    }

    if (name.length > MAX_DEVICE_NAME_LENGTH) {
      return {
        ok: false,
        error: `Device name "${name.slice(0, 24)}..." must be at most ${MAX_DEVICE_NAME_LENGTH} characters.`,
      };
    }

    const quantity = parseStrictPositiveInteger(entry.quantity);
    if (quantity === null) {
      return {
        ok: false,
        error: `Quantity for "${name}" must be a positive whole number between 1 and ${MAX_DEVICE_QUANTITY}.`,
      };
    }

    const key = name.toLowerCase();
    if (seenNames.has(key)) {
      return {
        ok: false,
        error: `Duplicate device "${name}" is not allowed. Combine quantities under a single entry.`,
      };
    }

    seenNames.add(key);
    normalized.push({ name, quantity });
  }

  const summary = formatDeviceItemsSummary(normalized);
  if (summary.length < 4 || summary.length > MAX_ITEMS_SUMMARY_LENGTH) {
    return {
      ok: false,
      error: `Combined device details must be between 4 and ${MAX_ITEMS_SUMMARY_LENGTH} characters.`,
    };
  }

  return {
    ok: true,
    deviceItems: normalized,
    itemsSummary: summary,
  };
}

/**
 * Safely extracts stored device_items JSONB from a PostgreSQL row.
 * Returns null for legacy plain-text pickup requests where device_items is NULL.
 */
export function extractStoredDeviceItems(rawValue) {
  if (rawValue === null || rawValue === undefined) {
    return null;
  }

  let parsed = rawValue;
  if (typeof rawValue === 'string') {
    try {
      parsed = JSON.parse(rawValue);
    } catch {
      return null;
    }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return null;
  }

  const cleaned = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const name = normalizeDeviceName(entry.name);
    const quantity = parseStrictPositiveInteger(entry.quantity);
    if (name && quantity !== null) {
      cleaned.push({ name, quantity });
    }
  }

  return cleaned.length > 0 ? cleaned : null;
}
