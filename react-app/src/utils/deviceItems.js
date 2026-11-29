/**
 * Frontend multi-device parsing, validation, serialization, and legacy
 * plain-text hydration helpers for EcoTrack pickup requests.
 */

export const MAX_DEVICE_ITEMS = 50;
export const MAX_DEVICE_NAME_LENGTH = 80;
export const MAX_DEVICE_QUANTITY = 10000;

function normalizeWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function cleanDeviceName(raw) {
  return normalizeWhitespace(raw).replace(/^[\s\-—·,:;()]+|[\s\-—·,:;()]+$/g, '').trim();
}

/**
 * Parses a single user input string like:
 * - "Adapter 1x"
 * - "Tablet 1x"
 * - "Laptop 2x"
 * - "2x Laptop"
 * - "Laptop - 2x" / "Laptop (2x)" / "Laptop 2" / "Laptop x2"
 *
 * Rejects missing device names, missing quantities, zero/negative quantities,
 * and decimal quantities with clear inline validation messages.
 */
export function parseDeviceEntryInput(rawText) {
  const input = normalizeWhitespace(rawText);
  if (!input) {
    return {
      ok: false,
      code: 'MISSING_NAME',
      error: 'Enter a device name and quantity (e.g. Adapter 1x).',
    };
  }

  // Pure quantity token with no device name (e.g. "2x", "1", "0x", "-2x", "x3")
  if (/^[x×]?\s*[+-]?\d+(?:\.\d+)?\s*[x×]?$/i.test(input)) {
    return {
      ok: false,
      code: 'MISSING_NAME',
      error: 'Please enter a device name before the quantity (e.g. Adapter 1x).',
    };
  }

  let rawName = '';
  let rawQty = null;

  // 1. Trailing quantity format: "Adapter 1x", "Laptop -2x", "Dell XPS 13 2x", "Laptop - 2x", "Laptop (2x)", "Laptop x2"
  const trailingMatch = input.match(
    /^(.*)(?:[\s,·—]+|\s+-\s+|\s*\(\s*)(?:[x×]\s*)?([+-]?\d+(?:\.\d+)?)\s*[x×]?\)?$/i
  );

  if (trailingMatch) {
    rawName = trailingMatch[1];
    rawQty = trailingMatch[2];
  } else {
    // 2. Leading quantity format: "2x Laptop", "2 x Tablet", "0x Adapter", "-2x Laptop"
    const leadingMatch = input.match(
      /^(?:[x×]\s*)?([+-]?\d+(?:\.\d+)?)\s*[x×]\s+(.+)$/i
    );
    if (leadingMatch) {
      rawQty = leadingMatch[1];
      rawName = leadingMatch[2];
    }
  }

  if (rawQty === null) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      error: 'Include a positive whole quantity with the device name (e.g. Adapter 1x).',
    };
  }

  const name = cleanDeviceName(rawName);
  if (!name) {
    return {
      ok: false,
      code: 'MISSING_NAME',
      error: 'Device name cannot be empty (e.g. Adapter 1x).',
    };
  }

  if (name.length > MAX_DEVICE_NAME_LENGTH) {
    return {
      ok: false,
      code: 'NAME_TOO_LONG',
      error: `Device name must be at most ${MAX_DEVICE_NAME_LENGTH} characters.`,
    };
  }

  // Strictly require a positive integer (rejects 0, -2, +0, 1.5, etc.)
  if (!/^\d+$/.test(rawQty)) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      error: 'Quantity must be a positive whole number greater than 0 (e.g. 1x, 2x).',
    };
  }

  const quantity = Number.parseInt(rawQty, 10);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_DEVICE_QUANTITY) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      error: `Quantity must be a whole number between 1 and ${MAX_DEVICE_QUANTITY}.`,
    };
  }

  return {
    ok: true,
    item: { name, quantity },
  };
}

/**
 * Finds an existing device index using case-insensitive comparison.
 */
export function findDuplicateDeviceIndex(devices, candidateName) {
  if (!Array.isArray(devices) || !candidateName) return -1;
  const target = normalizeWhitespace(candidateName).toLowerCase();
  return devices.findIndex((item) => normalizeWhitespace(item?.name).toLowerCase() === target);
}

/**
 * Formats structured devices into the readable summary string matching the backend.
 */
export function formatDeviceItemsSummary(devices) {
  if (!Array.isArray(devices) || devices.length === 0) return '';
  return devices.map((item) => `${item.name} (${item.quantity}x)`).join(', ');
}

/**
 * Hydrates a pickup record into editable multi-device tags for the Edit Modal.
 * - Structured records return their exact saved `deviceItems`.
 * - Legacy plain-text records parse comma/semicolon-separated entries cleanly
 *   (defaulting unquantified segments to 1x) without silently discarding text.
 */
export function hydrateDevicesForEdit(pickup) {
  if (Array.isArray(pickup?.deviceItems) && pickup.deviceItems.length > 0) {
    return {
      devices: pickup.deviceItems.map((item) => ({
        name: normalizeWhitespace(item.name),
        quantity: Number(item.quantity),
      })),
      isLegacyConverted: false,
      originalSummary: pickup.itemsSummary || '',
    };
  }

  const legacyText = normalizeWhitespace(pickup?.itemsSummary);
  if (!legacyText) {
    return {
      devices: [],
      isLegacyConverted: false,
      originalSummary: '',
    };
  }

  const segments = legacyText
    .split(/[,;]+/)
    .map((part) => normalizeWhitespace(part))
    .filter(Boolean);

  const devices = [];
  for (const segment of segments) {
    const parsed = parseDeviceEntryInput(segment);
    const candidate = parsed.ok
      ? parsed.item
      : {
          name: segment.slice(0, MAX_DEVICE_NAME_LENGTH),
          quantity: 1,
        };

    const existingIdx = findDuplicateDeviceIndex(devices, candidate.name);
    if (existingIdx >= 0) {
      devices[existingIdx] = {
        ...devices[existingIdx],
        quantity: Math.min(
          MAX_DEVICE_QUANTITY,
          devices[existingIdx].quantity + candidate.quantity
        ),
      };
    } else if (devices.length < MAX_DEVICE_ITEMS) {
      devices.push(candidate);
    }
  }

  return {
    devices,
    isLegacyConverted: true,
    originalSummary: legacyText,
  };
}
