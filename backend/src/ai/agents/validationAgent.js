import { Type } from '@google/genai';
import { defaultPickupContextProvider } from '../context/pickupContextProvider.js';
import { validateAndNormalizeAgentResponse } from '../validators/aiValidators.js';
import {
  MAX_DEVICE_ITEMS,
  MAX_DEVICE_NAME_LENGTH,
  MAX_DEVICE_QUANTITY,
} from '../../utils/deviceItems.js';

export const VALIDATION_STATUSES = Object.freeze({
  VALID: 'VALID',
  NEEDS_ATTENTION: 'NEEDS_ATTENTION',
  INVALID: 'INVALID',
});

export const VALIDATION_RESPONSE_SCHEMA = Object.freeze({
  type: Type.OBJECT,
  properties: {
    answer: {
      type: Type.STRING,
      description:
        'Clear advisory explanation of the pickup validation result grounded strictly in the provided deterministic checks.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 5 concise takeaways summarizing passed checks, warnings, or errors.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 helpful follow-up questions.',
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Advisory reminder that the Validation Agent does not approve, reject, modify, or delete pickup requests.',
    },
  },
  required: ['answer', 'keyPoints', 'suggestedFollowUps', 'disclaimer'],
});

const SUSPICIOUS_DEVICE_NAME_REGEX =
  /^(?:test|testing|asdf|qwerty|xxx+|none|null|undefined|n\/a|na|unknown|item|device|\d+|\W+)$/i;

/**
 * Parses legacy items_summary strings (e.g., "Laptop (2x), Adapter (1x)" or "2 Laptops, 1 Printer")
 * into structured entries for analysis while marking the source as LEGACY_ITEMS_SUMMARY.
 */
export function parseLegacyItemsSummary(itemsSummary) {
  if (typeof itemsSummary !== 'string' || !itemsSummary.trim()) {
    return [];
  }

  const segments = itemsSummary
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = [];
  for (const segment of segments) {
    // Match "Laptop (2x)" or "Laptop - 2x" or "Laptop 2x"
    const suffixMatch = /^(.+?)\s*(?:\(|—|-|:)?\s*(-?\d+)\s*x?\)?$/i.exec(segment);
    if (suffixMatch) {
      parsed.push({
        name: suffixMatch[1].trim(),
        quantity: Number.parseInt(suffixMatch[2], 10),
        rawSegment: segment,
      });
      continue;
    }

    // Match "2x Laptop" or "2 Laptops"
    const prefixMatch = /^(-?\d+)\s*x?\s+(.+)$/i.exec(segment);
    if (prefixMatch) {
      parsed.push({
        name: prefixMatch[2].trim(),
        quantity: Number.parseInt(prefixMatch[1], 10),
        rawSegment: segment,
      });
      continue;
    }

    parsed.push({
      name: segment,
      quantity: 1,
      inferredQuantity: true,
      rawSegment: segment,
    });
  }

  return parsed;
}

/**
 * Normalizes missing or unknown field entries (strings or objects) into clean,
 * human-readable strings while filtering out null, undefined, empty strings,
 * and malformed "undefined" / "null" / "[object Object]" tokens.
 */
export function normalizeMissingOrUnknownFields(rawList) {
  if (!Array.isArray(rawList)) {
    return [];
  }

  const seen = new Set();
  const normalized = [];

  for (const item of rawList) {
    if (item === null || item === undefined) {
      continue;
    }

    let formatted = '';

    if (typeof item === 'string') {
      formatted = item.trim();
    } else if (typeof item === 'object') {
      const fieldName =
        typeof item.field === 'string' && item.field.trim()
          ? item.field.trim()
          : typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : typeof item.label === 'string' && item.label.trim()
              ? item.label.trim()
              : '';
      const rawVal =
        typeof item.value === 'string' && item.value.trim()
          ? item.value.trim()
          : typeof item.status === 'string' && item.status.trim()
            ? item.status.trim()
            : typeof item.reason === 'string' && item.reason.trim()
              ? item.reason.trim()
              : 'UNKNOWN';

      if (fieldName && !/^(?:undefined|null)$/i.test(fieldName)) {
        const safeVal = /^(?:undefined|null)$/i.test(rawVal) ? 'UNKNOWN' : rawVal;
        formatted = `${fieldName}: ${safeVal}`;
      }
    }

    if (
      !formatted ||
      /^(?:undefined|null|\[object Object\])$/i.test(formatted) ||
      /\bundefined\s*:\s*undefined\b/i.test(formatted) ||
      /\bnull\s*:\s*null\b/i.test(formatted)
    ) {
      continue;
    }

    const dedupeKey = formatted.toLowerCase();
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      normalized.push(formatted);
    }
  }

  return normalized;
}

/**
 * Deterministically evaluates a pickup request (or pre-submission draft form)
 * across Device Validation, Request Completeness, and Duplicate/Anomaly Detection.
 * Never fabricates missing fields; marks unavailable fields as UNKNOWN.
 */
export function evaluatePickupValidationDeterministically({
  targetPickup,
  recentCitizenPickups,
  siblingPickups,
}) {
  const recentPickups = Array.isArray(recentCitizenPickups)
    ? recentCitizenPickups
    : Array.isArray(siblingPickups)
      ? siblingPickups
      : [];
  const passedChecks = [];
  const warnings = [];
  const errors = [];
  const recommendedCorrections = [];
  const rawMissingOrUnknownFields = [];

  if (!targetPickup || typeof targetPickup !== 'object') {
    return {
      validationStatus: VALIDATION_STATUSES.INVALID,
      validationScore: 0,
      scoreDescription:
        'AI advisory assessment score (0–100) for operational guidance only; not a legally binding determination.',
      passedChecks: [],
      warnings: [],
      errors: ['No pickup request data was available to validate.'],
      explanation:
        'Pickup request data is unavailable (UNKNOWN). Provide a valid pickup request or form payload to run validation.',
      recommendedCorrections: [
        'Select an existing pickup request or provide device and address details.',
      ],
      confidenceLevel: 'LOW',
      missingOrUnknownFields: [
        'deviceItems: UNKNOWN',
        'pickupAddress: UNKNOWN',
        'estimatedWeightKg: UNKNOWN',
        'preferredPickupDate: UNKNOWN',
      ],
      evaluatedPickup: null,
    };
  }

  // -------------------------------------------------------------------------
  // A. Device Validation (Structured JSONB device_items & Legacy items_summary)
  // -------------------------------------------------------------------------
  const hasRawArray = Array.isArray(targetPickup.deviceItems);
  const rawDeviceItems = hasRawArray ? targetPickup.deviceItems : null;
  const itemsSummary =
    typeof targetPickup.itemsSummary === 'string'
      ? targetPickup.itemsSummary.trim()
      : '';

  let recordType = 'NONE';
  let analyzedDevices = [];

  if (hasRawArray && rawDeviceItems.length > 0) {
    recordType = 'STRUCTURED_JSONB';
    analyzedDevices = rawDeviceItems;
  } else if (itemsSummary.length > 0) {
    recordType = 'LEGACY_ITEMS_SUMMARY';
    analyzedDevices = parseLegacyItemsSummary(itemsSummary);
  }

  if (recordType === 'NONE' || analyzedDevices.length === 0) {
    errors.push(
      'Missing device details: neither structured device_items nor legacy items_summary contains any electronic devices.'
    );
    recommendedCorrections.push(
      'Add at least one electronic device with a valid name and positive integer quantity (e.g., "Laptop 2x").'
    );
    rawMissingOrUnknownFields.push('deviceItems: UNKNOWN');
  } else {
    if (recordType === 'STRUCTURED_JSONB') {
      passedChecks.push(
        `Structured JSONB device_items present (${analyzedDevices.length} device entry/entries).`
      );
    } else {
      passedChecks.push(
        `Legacy items_summary record parsed (${analyzedDevices.length} device entry/entries extracted).`
      );
      warnings.push(
        'Request uses a legacy plain-text items_summary without structured JSONB device_items tags.'
      );
      recommendedCorrections.push(
        'Use the multi-device tag input to store structured device names and individual quantities.'
      );
    }

    if (analyzedDevices.length > MAX_DEVICE_ITEMS) {
      errors.push(
        `Device list contains ${analyzedDevices.length} entries, exceeding the maximum limit of ${MAX_DEVICE_ITEMS} distinct devices.`
      );
      recommendedCorrections.push(
        `Consolidate device tags so there are at most ${MAX_DEVICE_ITEMS} distinct device entries.`
      );
    }
  }

  const seenNames = new Set();
  let totalDeviceQuantity = 0;
  let validDeviceCount = 0;

  for (let i = 0; i < analyzedDevices.length; i += 1) {
    const item = analyzedDevices[i];
    if (!item || typeof item !== 'object') {
      errors.push(`Device entry #${i + 1} is malformed.`);
      continue;
    }

    const rawName = typeof item.name === 'string' ? item.name.trim() : '';
    const rawQty = item.quantity;

    if (!rawName) {
      errors.push(`Device entry #${i + 1} has an empty device name.`);
      recommendedCorrections.push(
        `Provide a descriptive device name for entry #${i + 1} (e.g., "Laptop", "Router", "Monitor").`
      );
    } else {
      if (rawName.length < 2 || SUSPICIOUS_DEVICE_NAME_REGEX.test(rawName)) {
        warnings.push(
          `Device name "${rawName}" appears ambiguous or placeholder-like.`
        );
        recommendedCorrections.push(
          `Replace "${rawName}" with a specific e-waste device name (e.g., "Desktop PC", "Power Adapter").`
        );
      }
      if (rawName.length > MAX_DEVICE_NAME_LENGTH) {
        errors.push(
          `Device name "${rawName.slice(0, 25)}..." exceeds ${MAX_DEVICE_NAME_LENGTH} characters.`
        );
      }

      const lowerName = rawName.toLowerCase();
      if (seenNames.has(lowerName)) {
        warnings.push(
          `Duplicate device entry detected for "${rawName}". Quantities should be combined into a single tag.`
        );
        recommendedCorrections.push(
          `Combine duplicate "${rawName}" tags into one entry with the total quantity.`
        );
      }
      seenNames.add(lowerName);
    }

    const numericQty =
      typeof rawQty === 'number'
        ? rawQty
        : typeof rawQty === 'string' && /^-?\d+(\.\d+)?$/.test(rawQty.trim())
          ? Number(rawQty.trim())
          : NaN;

    if (
      !Number.isFinite(numericQty) ||
      !Number.isInteger(numericQty) ||
      numericQty < 1 ||
      numericQty > MAX_DEVICE_QUANTITY
    ) {
      errors.push(
        `Invalid quantity (${String(rawQty)}) for device "${rawName || `#${i + 1}`}": quantity must be a positive whole number between 1 and ${MAX_DEVICE_QUANTITY}.`
      );
      recommendedCorrections.push(
        `Set a valid positive whole-number quantity (1 or greater) for "${rawName || `device #${i + 1}`}".`
      );
    } else {
      totalDeviceQuantity += numericQty;
      if (rawName) {
        validDeviceCount += 1;
      }
      if (numericQty >= 25) {
        warnings.push(
          `Unusually high single-device quantity detected: "${rawName || `Device #${i + 1}`}" has quantity ${numericQty}x.`
        );
        recommendedCorrections.push(
          `Confirm that the quantity ${numericQty}x for "${rawName}" is accurate and that commercial/bulk pickup notes are included.`
        );
      }
    }
  }

  if (validDeviceCount > 0 && errors.length === 0) {
    passedChecks.push(
      `All ${validDeviceCount} device entry/entries have valid non-empty names and positive integer quantities (${totalDeviceQuantity} total unit(s)).`
    );
  }

  if (totalDeviceQuantity >= 50) {
    warnings.push(
      `High total device count (${totalDeviceQuantity} total units across all tags) may require larger collection vehicle capacity.`
    );
  }

  // Check consistency between structured device_items and items_summary when both exist
  if (
    recordType === 'STRUCTURED_JSONB' &&
    itemsSummary.length > 0 &&
    validDeviceCount > 0
  ) {
    const missingFromSummary = analyzedDevices.filter(
      (d) =>
        typeof d?.name === 'string' &&
        d.name.trim() &&
        !itemsSummary.toLowerCase().includes(d.name.trim().toLowerCase())
    );
    if (missingFromSummary.length > 0) {
      warnings.push(
        `Inconsistent device descriptions: items_summary ("${itemsSummary.slice(0, 80)}") does not mention structured tag(s): ${missingFromSummary.map((d) => d.name).join(', ')}.`
      );
      recommendedCorrections.push(
        'Regenerate items_summary from the structured device tags so both fields match.'
      );
    } else {
      passedChecks.push(
        'Structured device_items and text items_summary are consistent.'
      );
    }
  }

  // -------------------------------------------------------------------------
  // B. Request Completeness (Address, Weight, Date, Category, Contact Info)
  // -------------------------------------------------------------------------
  const address =
    typeof targetPickup.pickupAddress === 'string'
      ? targetPickup.pickupAddress.trim()
      : '';
  if (!address) {
    errors.push('Missing pickup address: pickupAddress is required.');
    recommendedCorrections.push(
      'Provide a complete street address (at least 10 characters) for collection partner dispatch.'
    );
    rawMissingOrUnknownFields.push('pickupAddress: MISSING');
  } else if (address.length < 10) {
    errors.push(
      `Pickup address ("${address}") is too short (${address.length} chars; minimum 10 characters required).`
    );
    recommendedCorrections.push(
      'Expand the pickup address to include street, landmark/locality, and city/postal code.'
    );
  } else {
    passedChecks.push('Pickup address is present and meets length requirements.');
  }

  const hasCoordinates =
    targetPickup.pickupLatitude !== null &&
    targetPickup.pickupLatitude !== undefined &&
    targetPickup.pickupLongitude !== null &&
    targetPickup.pickupLongitude !== undefined &&
    Number.isFinite(Number(targetPickup.pickupLatitude)) &&
    Number.isFinite(Number(targetPickup.pickupLongitude));

  const hasServiceArea =
    typeof targetPickup.serviceArea === 'string' &&
    targetPickup.serviceArea.trim().length > 0;

  if (hasCoordinates) {
    passedChecks.push(
      `Pickup GPS coordinates available (${Number(targetPickup.pickupLatitude).toFixed(4)}, ${Number(targetPickup.pickupLongitude).toFixed(4)}) for Haversine dispatch matching.`
    );
  } else if (hasServiceArea) {
    warnings.push(
      `Pickup GPS coordinates are unavailable (UNKNOWN); geographic automatic dispatch will rely on service-area fallback ("${targetPickup.serviceArea.trim()}").`
    );
    rawMissingOrUnknownFields.push('pickupCoordinates: UNKNOWN (using serviceArea fallback)');
  } else {
    warnings.push(
      'Neither GPS coordinates nor an explicit serviceArea is provided; geographic automatic dispatch requires GPS coordinates or a valid service-area match (otherwise request may fall back to UNASSIGNED for manual Admin assignment).'
    );
    recommendedCorrections.push(
      'Add GPS coordinates or specify a serviceArea to enable automatic Stage 9 partner dispatch.'
    );
    rawMissingOrUnknownFields.push('pickupCoordinates: UNKNOWN', 'serviceArea: UNKNOWN');
  }

  // Weight completeness & device-to-weight plausibility
  const weightKg =
    targetPickup.estimatedWeightKg !== null &&
    targetPickup.estimatedWeightKg !== undefined
      ? Number(targetPickup.estimatedWeightKg)
      : NaN;

  if (!Number.isFinite(weightKg)) {
    errors.push('Missing estimated weight (estimatedWeightKg is required).');
    recommendedCorrections.push(
      'Provide an estimated total e-waste weight in kilograms (between 0.1 and 5000 kg).'
    );
    rawMissingOrUnknownFields.push('estimatedWeightKg: MISSING');
  } else if (weightKg <= 0 || weightKg > 5000) {
    errors.push(
      `Invalid estimated weight (${weightKg} kg): weight must be greater than 0 and at most 5000 kg.`
    );
    recommendedCorrections.push(
      'Enter a realistic positive weight in kilograms between 0.1 and 5000 kg.'
    );
  } else {
    passedChecks.push(`Estimated weight (${weightKg} kg) is within valid bounds.`);

    if (totalDeviceQuantity > 0) {
      const avgWeightPerUnit = weightKg / totalDeviceQuantity;
      if (avgWeightPerUnit < 0.02) {
        warnings.push(
          `Inconsistent weight-to-quantity ratio: ${weightKg} kg across ${totalDeviceQuantity} device unit(s) averages only ${avgWeightPerUnit.toFixed(3)} kg per unit.`
        );
        recommendedCorrections.push(
          'Verify whether the estimated total weight in kilograms was under-entered for the listed device quantity.'
        );
      } else if (avgWeightPerUnit > 150) {
        warnings.push(
          `Unusually heavy weight-to-quantity ratio: ${weightKg} kg across ${totalDeviceQuantity} device unit(s) averages ${avgWeightPerUnit.toFixed(1)} kg per unit.`
        );
        recommendedCorrections.push(
          'Confirm whether the estimated weight was entered in grams instead of kilograms or includes industrial equipment.'
        );
      } else {
        passedChecks.push(
          `Weight-to-device ratio (${avgWeightPerUnit.toFixed(2)} kg/unit average) is plausible.`
        );
      }
    }
  }

  // Category & Preferred Date completeness
  const categoryNameOrId =
    targetPickup.category?.name ||
    targetPickup.category?.code ||
    targetPickup.category?.id ||
    targetPickup.categoryName ||
    targetPickup.categoryId ||
    null;

  if (categoryNameOrId) {
    passedChecks.push(`E-waste category specified (${categoryNameOrId}).`);
  } else {
    warnings.push('E-waste category information is not specified (UNKNOWN).');
    rawMissingOrUnknownFields.push('category: UNKNOWN');
  }

  const preferredDateStr =
    typeof targetPickup.preferredPickupDate === 'string' &&
    targetPickup.preferredPickupDate.trim()
      ? targetPickup.preferredPickupDate.trim()
      : typeof targetPickup.preferredDate === 'string' &&
          targetPickup.preferredDate.trim()
        ? targetPickup.preferredDate.trim()
        : '';

  if (preferredDateStr && /^\d{4}-\d{2}-\d{2}$/.test(preferredDateStr)) {
    passedChecks.push(
      `Preferred pickup date (${preferredDateStr}) is properly formatted.`
    );
  } else {
    warnings.push('Preferred pickup date is missing or not in YYYY-MM-DD format.');
    recommendedCorrections.push(
      'Specify a valid preferred pickup date in YYYY-MM-DD format.'
    );
    rawMissingOrUnknownFields.push('preferredPickupDate: UNKNOWN');
  }

  // Contact information check (never invent missing contact fields)
  const hasCitizenIdentity = Boolean(
    targetPickup.citizenEmailPresent === true ||
      targetPickup.citizenEmail ||
      targetPickup.citizenName
  );
  if (hasCitizenIdentity) {
    passedChecks.push(
      'Authenticated citizen account contact identity is linked to the pickup request.'
    );
  } else {
    rawMissingOrUnknownFields.push('citizenContactIdentity: UNKNOWN');
  }

  const hasExplicitPhoneField =
    Object.prototype.hasOwnProperty.call(targetPickup, 'contactPhone') ||
    Object.prototype.hasOwnProperty.call(targetPickup, 'citizenPhone');
  const phoneVal =
    targetPickup.contactPhone !== undefined
      ? targetPickup.contactPhone
      : targetPickup.citizenPhone;

  if (
    hasExplicitPhoneField &&
    (phoneVal === 'UNKNOWN' || phoneVal === null || phoneVal === '')
  ) {
    rawMissingOrUnknownFields.push(
      'contactPhone: UNKNOWN (phone number not provided)'
    );
  }

  // -------------------------------------------------------------------------
  // C. Duplicate & Anomaly Detection (Comparing against recent citizen pickups)
  // -------------------------------------------------------------------------
  if (Array.isArray(recentPickups) && recentPickups.length > 0 && address) {
    const normalizedTargetAddr = address.toLowerCase().replace(/\s+/g, ' ');
    const targetSummaryLower = itemsSummary.toLowerCase();

    const potentialDuplicates = recentPickups.filter((other) => {
      if (!other || (targetPickup.id && other.id === targetPickup.id)) {
        return false;
      }
      if (other.status === 'CANCELLED' || other.status === 'RECYCLED') {
        return false;
      }
      const otherAddr =
        typeof other.pickupAddress === 'string'
          ? other.pickupAddress.trim().toLowerCase().replace(/\s+/g, ' ')
          : '';
      if (!otherAddr || otherAddr !== normalizedTargetAddr) {
        return false;
      }

      const sameWeight =
        Number.isFinite(weightKg) &&
        other.estimatedWeightKg !== null &&
        Math.abs(Number(other.estimatedWeightKg) - weightKg) < 0.01;
      const otherSummary =
        typeof other.itemsSummary === 'string'
          ? other.itemsSummary.trim().toLowerCase()
          : '';
      const sameSummary =
        Boolean(targetSummaryLower && otherSummary) &&
        targetSummaryLower === otherSummary;
      const otherDate =
        other.preferredPickupDate || other.preferredDate || '';
      const sameDate =
        Boolean(preferredDateStr && otherDate) &&
        preferredDateStr === otherDate;

      return sameSummary || (sameWeight && sameDate);
    });

    if (potentialDuplicates.length > 0) {
      const dupCodes = potentialDuplicates
        .map((d) => `${d.requestCode || d.id} (${d.status})`)
        .join(', ');
      warnings.push(
        `Potential duplicate pickup request detected: active request(s) ${dupCodes} share the same pickup address and matching device/weight/date details.`
      );
      recommendedCorrections.push(
        `Review active request(s) ${dupCodes} to confirm whether this submission is an unintended duplicate or a separate collection batch.`
      );
    } else {
      passedChecks.push(
        `No duplicate active pickup requests detected among ${recentPickups.length} recent request(s) for this citizen.`
      );
    }
  }

  // -------------------------------------------------------------------------
  // D. Overall Validation Status, Advisory Score (0–100) & Confidence Level
  // -------------------------------------------------------------------------
  const missingOrUnknownFields = normalizeMissingOrUnknownFields(
    rawMissingOrUnknownFields
  );

  let validationStatus = VALIDATION_STATUSES.VALID;
  if (errors.length > 0) {
    validationStatus = VALIDATION_STATUSES.INVALID;
  } else if (warnings.length > 0) {
    validationStatus = VALIDATION_STATUSES.NEEDS_ATTENTION;
  }

  let score = 100;
  score -= errors.length * 30;
  score -= warnings.length * 12;
  if (validationStatus === VALIDATION_STATUSES.INVALID) {
    score = Math.min(score, 45);
  } else if (validationStatus === VALIDATION_STATUSES.NEEDS_ATTENTION) {
    score = Math.min(Math.max(score, 50), 88);
  }
  const validationScore = Math.max(0, Math.min(100, Math.round(score)));

  const confidenceLevel =
    missingOrUnknownFields.length <= 1
      ? 'HIGH'
      : missingOrUnknownFields.length <= 3
        ? 'MEDIUM'
        : 'LOW';

  const summarySentence =
    validationStatus === VALIDATION_STATUSES.VALID
      ? `Pickup request ${targetPickup.requestCode || ''} passed all deterministic completeness, device tag, and anomaly checks with an advisory AI validation score of ${validationScore}/100.`
      : validationStatus === VALIDATION_STATUSES.NEEDS_ATTENTION
        ? `Pickup request ${targetPickup.requestCode || ''} is structurally valid (advisory score ${validationScore}/100) but has ${warnings.length} warning(s) requiring attention.`
        : `Pickup request ${targetPickup.requestCode || ''} is INVALID (advisory score ${validationScore}/100) due to ${errors.length} validation error(s).`;

  return {
    validationStatus,
    validationScore,
    scoreDescription:
      'AI advisory assessment score (0–100) for operational guidance only; not a legally binding determination.',
    scoreDisclaimer:
      'AI advisory assessment score (0–100) for operational guidance only; not a legally binding determination.',
    passedChecks,
    warnings,
    errors,
    explanation: summarySentence.trim(),
    recommendedCorrections,
    confidenceLevel,
    missingOrUnknownFields,
    evaluatedPickup: {
      id: targetPickup.id || null,
      requestCode: targetPickup.requestCode || 'DRAFT',
      status: targetPickup.status || 'DRAFT',
      recordType,
      isLegacyItemsSummaryOnly: recordType === 'LEGACY_ITEMS_SUMMARY',
      deviceCount: analyzedDevices.length,
      totalDeviceUnits: totalDeviceQuantity,
      totalUnits: totalDeviceQuantity,
      devices: analyzedDevices.map((d) => ({
        name: typeof d?.name === 'string' ? d.name.trim() : '',
        quantity: d?.quantity ?? null,
      })),
      normalizedDevices: analyzedDevices.map((d) => ({
        name: typeof d?.name === 'string' ? d.name.trim() : '',
        quantity: d?.quantity ?? null,
      })),
      itemsSummary: itemsSummary || null,
      estimatedWeightKg: Number.isFinite(weightKg) ? weightKg : null,
      pickupAddressPresent: Boolean(address),
      coordinatesPresent: hasCoordinates,
      serviceArea: hasServiceArea ? targetPickup.serviceArea.trim() : 'UNKNOWN',
      preferredPickupDate: targetPickup.preferredPickupDate || 'UNKNOWN',
      categoryName:
        targetPickup.category?.name || targetPickup.category?.code || 'UNKNOWN',
    },
  };
}

/**
 * extracts inline device tags if a user types e.g. "Validate these device details: Laptop 2x, Adapter 0x"
 * in natural language without passing a draftPickup object or pickupId.
 */
function tryExtractInlineDraftFromPrompt(promptText) {
  if (typeof promptText !== 'string') return null;
  const colonIdx = promptText.indexOf(':');
  const hasDevicePattern = /\b[a-z][a-z0-9\s-]{1,30}\s+\d+\s*x\b/i.test(promptText);
  if (colonIdx === -1 && !hasDevicePattern) {
    return null;
  }

  const candidateSegment =
    colonIdx !== -1 ? promptText.slice(colonIdx + 1).trim() : promptText.trim();
  if (!candidateSegment || candidateSegment.length < 3) {
    return null;
  }

  const parsedItems = parseLegacyItemsSummary(candidateSegment);
  const hasExplicitQuantity = parsedItems.some((item) => !item.inferredQuantity);
  if (!hasExplicitQuantity) {
    return null;
  }

  return {
    requestCode: 'INLINE-DEVICE-CHECK',
    deviceItems: parsedItems.map((p) => ({ name: p.name, quantity: p.quantity })),
    itemsSummary: candidateSegment,
    pickupAddress: 'Provided inline for device tag validation check',
    estimatedWeightKg: Math.max(
      0.5,
      parsedItems.reduce(
        (acc, item) => acc + (Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1),
        0
      )
    ),
    preferredPickupDate: new Date().toISOString().slice(0, 10),
    categoryName: 'Inline Device Check',
  };
}

/**
 * Factory creating the Phase 2 Operational Pickup Validation Agent.
 * - Evaluates pickup requests deterministically using real context from pickupContextProvider.
 * - Uses Gemini to synthesize natural-language explanations grounded strictly in the deterministic report.
 * - Never directly approves, rejects, modifies, or deletes pickup requests.
 */
export function createValidationAgent({
  geminiClient,
  contextProvider,
  pickupContextProvider,
} = {}) {
  const resolvedProvider =
    pickupContextProvider || contextProvider || defaultPickupContextProvider;
  async function execute({
    user,
    prompt,
    pickupId = null,
    requestCode = null,
    draftPickup = null,
  }) {
    const effectiveDraft =
      draftPickup ||
      (!pickupId && !requestCode ? tryExtractInlineDraftFromPrompt(prompt) : null);

    const context = await resolvedProvider.getPickupValidationContext({
      user,
      pickupId,
      requestCode,
      draftPickup: effectiveDraft,
      prompt,
    });

    // If database was required for an existing pickup lookup but is offline, report honestly
    if (
      context.mode === 'EXISTING_PICKUP_VALIDATION' &&
      !context.databaseAvailable &&
      !context.targetPickup
    ) {
      const dbUnavailableReport = {
        validationStatus: 'UNKNOWN',
        validationScore: null,
        scoreDescription:
          'AI advisory assessment score (0–100) is unavailable while database connectivity is offline.',
        passedChecks: [],
        warnings: [
          context.databaseUnavailableReason ||
            'Live database access is temporarily unavailable; pickup record could not be retrieved.',
        ],
        errors: [],
        explanation:
          'Live operational analysis is currently unavailable because the PostgreSQL database could not be reached. No pickup data was fabricated.',
        recommendedCorrections: [
          'Verify database connectivity or supply draft pickup form fields directly for pre-submission validation.',
        ],
        confidenceLevel: 'LOW',
        missingOrUnknownFields: ['targetPickup: UNKNOWN (DATABASE_UNAVAILABLE)'],
        evaluatedPickup: null,
      };

      const systemInstruction = `You are the EcoTrack Phase 2 Operational Pickup Validation Agent.
The user asked to validate a stored pickup request, but the PostgreSQL database is temporarily unreachable.
State clearly that live operational pickup lookup is unavailable and never fabricate pickup data.
Return valid JSON with answer, keyPoints, suggestedFollowUps, and disclaimer.`;

      const { rawText, model } = await geminiClient.generateStructuredResponse({
        prompt: `${prompt}\n\nBACKEND CONTEXT:\n${JSON.stringify(dbUnavailableReport)}`,
        systemInstruction,
        responseSchema: VALIDATION_RESPONSE_SCHEMA,
      });

      const validatedOutput = validateAndNormalizeAgentResponse(rawText);
      return {
        output: {
          ...validatedOutput,
          validationReport: dbUnavailableReport,
        },
        model,
        validationReport: dbUnavailableReport,
        contextMetadata: {
          mode: context.mode,
          databaseAvailable: Boolean(context.databaseAvailable),
        },
      };
    }

    const validationReport =
      context.targetPickup !== null
        ? evaluatePickupValidationDeterministically({
            targetPickup: context.targetPickup,
            recentCitizenPickups: context.recentCitizenPickups,
          })
        : null;

    const systemInstruction = `You are the EcoTrack Phase 2 Operational Pickup Validation Agent.
ROLE & SAFETY BOUNDARIES:
1. You are an operational advisory agent for CITIZEN and ADMIN users. You NEVER approve, reject, modify, or delete pickup requests in the database.
2. Do not accuse users of fraud. Frame anomalies, duplicate detections, or unusual quantities constructively as items needing confirmation or correction.
3. Never invent or assume missing request data. Any field marked UNKNOWN in the deterministic validation report must be described as UNKNOWN / unavailable.
4. Clearly state that the validation score (0–100) is an AI advisory assessment rather than a legally binding score.
5. Ground your answer strictly in the deterministic validation report below when a specific pickup or draft form was evaluated.

VALIDATION MODE: ${context.mode}
DETERMINISTIC VALIDATION REPORT:
${validationReport ? JSON.stringify(validationReport, null, 2) : 'No specific pickup record selected (General Validation Explanation Mode). Explain EcoTrack pickup validation rules: structured device_items JSONB tags (1–50 items, name 1–80 chars, positive integer quantity 1–10000, unique names), legacy items_summary compatibility, pickupAddress >= 10 chars, GPS coordinates or serviceArea for Stage 9 dispatch, weight plausibility (0.1–5000 kg), and duplicate request checks.'}`;

    const { rawText, model } = await geminiClient.generateStructuredResponse({
      prompt,
      systemInstruction,
      responseSchema: VALIDATION_RESPONSE_SCHEMA,
    });

    const validatedOutput = validateAndNormalizeAgentResponse(rawText);

    const enrichedReport = validationReport
      ? {
          ...validationReport,
          explanation: validatedOutput.answer || validationReport.explanation,
          advisoryOnly: true,
          mutationPerformed: false,
        }
      : null;

    return {
      output: {
        ...validatedOutput,
        validationReport: enrichedReport,
      },
      model,
      validationReport: enrichedReport,
      contextMetadata: {
        mode: context.mode,
        databaseAvailable: Boolean(context.databaseAvailable),
      },
    };
  }

  return {
    execute,
  };
}
