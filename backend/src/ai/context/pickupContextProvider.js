import {
  query as defaultQuery,
  isDatabaseConfigured as defaultIsDatabaseConfigured,
} from '../../config/db.js';
import { extractStoredDeviceItems } from '../../utils/deviceItems.js';
import { ROLES } from '../../utils/constants.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REQUEST_CODE_EXTRACT_REGEX = /\b(REQ-\d{4}-[A-Z0-9]{4,12}|PR-[A-Z0-9-]{2,16})\b/i;
const UUID_EXTRACT_REGEX =
  /\b([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\b/i;

function createContextError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Extracts a pickup request reference (pickupId UUID, requestCode like REQ-2026-XXXX,
 * or "latest" intent) from explicit parameters or natural-language prompt text.
 */
export function extractPickupReferenceFromInput({
  pickupId = null,
  requestCode = null,
  prompt = '',
} = {}) {
  if (typeof pickupId === 'string' && pickupId.trim()) {
    const trimmed = pickupId.trim();
    if (UUID_REGEX.test(trimmed)) {
      return { pickupId: trimmed, requestCode: null, useLatest: false };
    }
    return { pickupId: null, requestCode: trimmed.toUpperCase(), useLatest: false };
  }

  if (typeof requestCode === 'string' && requestCode.trim()) {
    return {
      pickupId: null,
      requestCode: requestCode.trim().toUpperCase(),
      useLatest: false,
    };
  }

  const text = typeof prompt === 'string' ? prompt : '';
  const codeMatch = REQUEST_CODE_EXTRACT_REGEX.exec(text);
  if (codeMatch) {
    return {
      pickupId: null,
      requestCode: codeMatch[1].toUpperCase(),
      useLatest: false,
    };
  }

  const uuidMatch = UUID_EXTRACT_REGEX.exec(text);
  if (uuidMatch) {
    return {
      pickupId: uuidMatch[1],
      requestCode: null,
      useLatest: false,
    };
  }

  const wantsLatest =
    /\b(?:my\s+latest|latest\s+pickup|most\s+recent\s+pickup|my\s+recent\s+pickup|my\s+last\s+pickup|my\s+pickup\s+request|current\s+pickup)\b/i.test(
      text
    );

  return {
    pickupId: null,
    requestCode: null,
    useLatest: wantsLatest,
  };
}

function sanitizePickupRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestCode: row.request_code,
    citizenId: row.citizen_id,
    citizenName: row.citizen_name ?? null,
    citizenEmailPresent: Boolean(row.citizen_email && String(row.citizen_email).trim()),
    citizenAccountActive:
      row.citizen_is_active !== undefined ? Boolean(row.citizen_is_active) : true,
    category: {
      id: row.category_id ?? null,
      code: row.category_code ?? null,
      name: row.category_name ?? null,
    },
    itemsSummary: row.items_summary ?? null,
    deviceItems: extractStoredDeviceItems(row.device_items),
    rawDeviceItemsPresent: row.device_items !== null && row.device_items !== undefined,
    estimatedWeightKg:
      row.estimated_weight_kg !== null && row.estimated_weight_kg !== undefined
        ? Number(row.estimated_weight_kg)
        : null,
    pickupAddress: row.pickup_address ?? null,
    pickupLatitude:
      row.pickup_latitude !== null && row.pickup_latitude !== undefined
        ? Number(row.pickup_latitude)
        : null,
    pickupLongitude:
      row.pickup_longitude !== null && row.pickup_longitude !== undefined
        ? Number(row.pickup_longitude)
        : null,
    serviceArea: row.service_area ?? null,
    preferredPickupDate: row.preferred_pickup_date ?? null,
    status: row.status ?? null,
    notes: row.notes ?? null,
    assignedPartnerId: row.assigned_partner_id ?? null,
    assignedPartnerName: row.assigned_partner_name ?? null,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : row.created_at
          ? String(row.created_at)
          : null,
  };
}

const PICKUP_CONTEXT_SELECT_SQL = `
  SELECT
    pr.id,
    pr.request_code,
    pr.citizen_id,
    citizen.full_name AS citizen_name,
    citizen.email AS citizen_email,
    citizen.is_active AS citizen_is_active,
    pr.category_id,
    ec.code AS category_code,
    ec.name AS category_name,
    pr.items_summary,
    pr.device_items,
    pr.estimated_weight_kg,
    pr.pickup_address,
    pr.pickup_latitude,
    pr.pickup_longitude,
    pr.service_area,
    TO_CHAR(pr.preferred_pickup_date, 'YYYY-MM-DD') AS preferred_pickup_date,
    pr.status,
    pr.notes,
    pr.assigned_partner_id,
    partner.full_name AS assigned_partner_name,
    pr.created_at
  FROM pickup_requests pr
  LEFT JOIN ewaste_categories ec ON ec.id = pr.category_id
  LEFT JOIN users citizen ON citizen.id = pr.citizen_id
  LEFT JOIN users partner ON partner.id = pr.assigned_partner_id
`;

/**
 * Modular read-only context provider for the Phase 2 Validation Agent.
 * - Uses parameterized SQL only.
 * - Enforces CITIZEN ownership (citizens can only inspect their own pickup requests).
 * - Allows ADMIN to inspect any authorized pickup request.
 * - Never exposes passwords, tokens, credentials, or sensitive fields.
 * - Degrades safely when PostgreSQL is unavailable without fabricating data.
 */
export function createPickupContextProvider({
  query = defaultQuery,
  isDatabaseConfigured = defaultIsDatabaseConfigured,
} = {}) {
  async function getPickupValidationContext({
    user,
    pickupId = null,
    requestCode = null,
    draftPickup = null,
    prompt = '',
  }) {
    if (!user || !user.id || !user.role) {
      throw createContextError(
        403,
        'Authenticated user context is required for pickup validation.',
        'AI_UNAUTHORIZED_ROLE'
      );
    }

    if (user.role !== ROLES.CITIZEN && user.role !== ROLES.ADMIN) {
      throw createContextError(
        403,
        `Your role (${user.role}) is not authorized to use the Pickup Validation Agent. Allowed roles: CITIZEN, ADMIN.`,
        'AI_ROLE_FORBIDDEN'
      );
    }

    // Mode 3: Pre-submission draft form validation
    if (draftPickup && typeof draftPickup === 'object' && !Array.isArray(draftPickup)) {
      let recentCitizenPickups = [];
      let databaseAvailable = false;

      if (isDatabaseConfigured()) {
        try {
          const targetCitizenId =
            user.role === ROLES.ADMIN && draftPickup.citizenId
              ? draftPickup.citizenId
              : user.id;
          const recentRes = await query(
            `${PICKUP_CONTEXT_SELECT_SQL}
             WHERE pr.citizen_id = $1
             ORDER BY pr.created_at DESC
             LIMIT 10`,
            [targetCitizenId]
          );
          recentCitizenPickups = recentRes.rows.map(sanitizePickupRow);
          databaseAvailable = true;
        } catch {
          databaseAvailable = false;
        }
      }

      const normalizedDraftDevices = Array.isArray(draftPickup.deviceItems)
        ? draftPickup.deviceItems
        : null;
      const derivedItemsSummary =
        typeof draftPickup.itemsSummary === 'string' && draftPickup.itemsSummary.trim()
          ? draftPickup.itemsSummary.trim()
          : Array.isArray(normalizedDraftDevices) && normalizedDraftDevices.length > 0
            ? normalizedDraftDevices
                .filter((d) => d && typeof d.name === 'string' && d.name.trim())
                .map((d) => `${d.name.trim()} (${d.quantity}x)`)
                .join(', ')
            : null;

      return {
        mode: 'PRE_SUBMISSION_FORM_VALIDATION',
        databaseAvailable,
        targetPickup: {
          id: null,
          requestCode: draftPickup.requestCode || 'DRAFT-PRE-SUBMISSION',
          citizenId: user.id,
          citizenName: user.fullName || null,
          citizenEmailPresent: true,
          category: {
            id: draftPickup.categoryId ?? null,
            code: draftPickup.categoryCode ?? null,
            name: draftPickup.categoryName ?? null,
          },
          itemsSummary: derivedItemsSummary,
          deviceItems: normalizedDraftDevices,
          rawDeviceItemsPresent: Array.isArray(normalizedDraftDevices),
          estimatedWeightKg:
            draftPickup.estimatedWeightKg !== undefined &&
            draftPickup.estimatedWeightKg !== null &&
            draftPickup.estimatedWeightKg !== ''
              ? Number(draftPickup.estimatedWeightKg)
              : null,
          pickupAddress:
            typeof draftPickup.pickupAddress === 'string'
              ? draftPickup.pickupAddress
              : null,
          pickupLatitude:
            draftPickup.pickupLatitude !== undefined &&
            draftPickup.pickupLatitude !== null &&
            draftPickup.pickupLatitude !== ''
              ? Number(draftPickup.pickupLatitude)
              : null,
          pickupLongitude:
            draftPickup.pickupLongitude !== undefined &&
            draftPickup.pickupLongitude !== null &&
            draftPickup.pickupLongitude !== ''
              ? Number(draftPickup.pickupLongitude)
              : null,
          serviceArea:
            typeof draftPickup.serviceArea === 'string'
              ? draftPickup.serviceArea
              : null,
          preferredPickupDate:
            typeof draftPickup.preferredPickupDate === 'string'
              ? draftPickup.preferredPickupDate
              : typeof draftPickup.preferredDate === 'string'
                ? draftPickup.preferredDate
                : null,
          status: 'DRAFT',
          notes: typeof draftPickup.notes === 'string' ? draftPickup.notes : null,
          ...(draftPickup.contactPhone !== undefined
            ? { contactPhone: draftPickup.contactPhone }
            : {}),
        },
        recentCitizenPickups,
      };
    }

    const ref = extractPickupReferenceFromInput({ pickupId, requestCode, prompt });
    const hasSpecificTarget = Boolean(ref.pickupId || ref.requestCode || ref.useLatest);

    if (!hasSpecificTarget) {
      return {
        mode: 'GENERAL_VALIDATION_EXPLANATION',
        databaseAvailable: isDatabaseConfigured(),
        targetPickup: null,
        recentCitizenPickups: [],
      };
    }

    if (!isDatabaseConfigured()) {
      return {
        mode: 'EXISTING_PICKUP_VALIDATION',
        databaseAvailable: false,
        databaseUnavailableReason:
          'PostgreSQL database is not configured or temporarily unavailable. Live pickup record lookup cannot be performed.',
        requestedReference: ref,
        targetPickup: null,
        recentCitizenPickups: [],
      };
    }

    let pickupRow = null;
    try {
      if (ref.pickupId) {
        const res = await query(
          `${PICKUP_CONTEXT_SELECT_SQL}
           WHERE pr.id = $1
           LIMIT 1`,
          [ref.pickupId]
        );
        pickupRow = res.rows[0] || null;
      } else if (ref.requestCode) {
        const res = await query(
          `${PICKUP_CONTEXT_SELECT_SQL}
           WHERE UPPER(pr.request_code) = $1
           LIMIT 1`,
          [ref.requestCode.toUpperCase()]
        );
        pickupRow = res.rows[0] || null;
      } else if (ref.useLatest) {
        const res =
          user.role === ROLES.CITIZEN
            ? await query(
                `${PICKUP_CONTEXT_SELECT_SQL}
                 WHERE pr.citizen_id = $1
                 ORDER BY pr.created_at DESC
                 LIMIT 1`,
                [user.id]
              )
            : await query(
                `${PICKUP_CONTEXT_SELECT_SQL}
                 ORDER BY pr.created_at DESC
                 LIMIT 1`
              );
        pickupRow = res.rows[0] || null;
      }
    } catch {
      return {
        mode: 'EXISTING_PICKUP_VALIDATION',
        databaseAvailable: false,
        databaseUnavailableReason:
          'PostgreSQL database is temporarily unreachable. Live pickup record lookup is unavailable.',
        requestedReference: ref,
        targetPickup: null,
        recentCitizenPickups: [],
      };
    }

    if (!pickupRow) {
      throw createContextError(
        404,
        ref.requestCode
          ? `Pickup request "${ref.requestCode}" was not found.`
          : ref.pickupId
            ? `Pickup request "${ref.pickupId}" was not found.`
            : 'No pickup requests were found for validation.',
        'AI_PICKUP_NOT_FOUND'
      );
    }

    // Ownership protection: a CITIZEN may only validate their own pickup requests
    if (
      user.role === ROLES.CITIZEN &&
      String(pickupRow.citizen_id) !== String(user.id)
    ) {
      throw createContextError(
        403,
        'You are only authorized to validate your own pickup requests.',
        'AI_OWNERSHIP_FORBIDDEN'
      );
    }

    const targetPickup = sanitizePickupRow(pickupRow);

    // Fetch other recent pickup requests by the same citizen for duplicate detection
    let recentCitizenPickups = [];
    try {
      const siblingRes = await query(
        `${PICKUP_CONTEXT_SELECT_SQL}
         WHERE pr.citizen_id = $1
           AND pr.id <> $2
         ORDER BY pr.created_at DESC
         LIMIT 10`,
        [pickupRow.citizen_id, pickupRow.id]
      );
      recentCitizenPickups = siblingRes.rows.map(sanitizePickupRow);
    } catch {
      recentCitizenPickups = [];
    }

    return {
      mode: 'EXISTING_PICKUP_VALIDATION',
      databaseAvailable: true,
      requestedReference: ref,
      targetPickup,
      recentCitizenPickups,
    };
  }

  return {
    getPickupValidationContext,
  };
}

export const defaultPickupContextProvider = createPickupContextProvider();
