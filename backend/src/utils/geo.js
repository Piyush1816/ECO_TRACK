/**
 * EcoTrack Stage 9 – Geolocation, Distance, Proof Image Validation & Dispatch Ranking Utilities
 *
 * Pure, deterministic helpers used by both the server-side Automatic Dispatch Engine
 * and automated unit/integration tests.
 */

const EARTH_RADIUS_KM = 6371;
const ALLOWED_PROOF_MIME_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PROOF_BYTES = 500 * 1024; // 500 KB safe limit for DB-backed dev storage

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes the great-circle distance in kilometers between two WGS84 coordinates
 * using the Haversine formula. Returns a number rounded to 2 decimal places.
 */
export function calculateHaversineDistanceKm(lat1, lng1, lat2, lng2) {
  const aLat = Number(lat1);
  const aLng = Number(lng1);
  const bLat = Number(lat2);
  const bLng = Number(lng2);

  if (
    !Number.isFinite(aLat) ||
    !Number.isFinite(aLng) ||
    !Number.isFinite(bLat) ||
    !Number.isFinite(bLng)
  ) {
    return null;
  }

  const dLat = toRadians(bLat - aLat);
  const dLng = toRadians(bLng - aLng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const h =
    sinLat * sinLat +
    Math.cos(toRadians(aLat)) * Math.cos(toRadians(bLat)) * sinLng * sinLng;

  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

/**
 * Validates an optional latitude/longitude pair.
 * Both must be provided together (or both omitted/null).
 */
export function validateCoordinatePair(rawLat, rawLng, { required = false, fieldPrefix = '' } = {}) {
  const latEmpty = rawLat === undefined || rawLat === null || rawLat === '';
  const lngEmpty = rawLng === undefined || rawLng === null || rawLng === '';
  const prefix = fieldPrefix ? `${fieldPrefix} ` : '';

  if (latEmpty && lngEmpty) {
    if (required) {
      return {
        errors: [`${prefix}latitude and longitude are required.`],
        latitude: null,
        longitude: null,
      };
    }
    return { errors: [], latitude: null, longitude: null };
  }

  if (latEmpty !== lngEmpty) {
    return {
      errors: [`Both ${prefix}latitude and ${prefix}longitude must be provided together.`],
      latitude: null,
      longitude: null,
    };
  }

  const lat = Number(rawLat);
  const lng = Number(rawLng);
  const errors = [];

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.push(`${prefix}latitude must be a valid number between -90 and 90.`);
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.push(`${prefix}longitude must be a valid number between -180 and 180.`);
  }

  if (errors.length > 0) {
    return { errors, latitude: null, longitude: null };
  }

  return {
    errors: [],
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
  };
}

/**
 * Normalizes a service area string for safe, case-insensitive, whitespace- and
 * punctuation-tolerant matching (e.g. "  Sector-18, Noida " -> "sector 18 noida").
 */
export function normalizeServiceArea(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value
    .replace(/[.,/_|;&()-]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Extracts explicit normalized zone segments from a service area string,
 * supporting delimited multi-zone values (e.g. "LPU, Phagwara / Jalandhar")
 * and parenthetical aliases (e.g. "Lovely Professional University (LPU)").
 */
export function extractServiceAreaSegments(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return [];
  }

  const rawParts = [];

  // Extract parenthetical aliases like "(LPU)" as distinct candidate segments
  const withoutParens = value.replace(/\(([^)]+)\)/g, (_match, inner) => {
    if (inner && inner.trim()) {
      rawParts.push(...inner.split(/[,;/|&]+/));
    }
    return ' ';
  });

  rawParts.push(...withoutParens.split(/[,;/|&]+/));

  const seen = new Set();
  const segments = [];
  for (const part of rawParts) {
    const normalized = normalizeServiceArea(part);
    if (normalized.length >= 2 && !seen.has(normalized)) {
      seen.add(normalized);
      segments.push(normalized);
    }
  }
  return segments;
}

/**
 * Safely checks whether a pickup service area matches a partner/recycler service area.
 *
 * Rules:
 * - Missing/empty area on either side NEVER matches.
 * - Exact canonical normalized equality matches (handles case, extra whitespace,
 *   and punctuation differences such as "Sector-18, Noida" vs "Sector 18 Noida").
 * - Multi-zone or parenthetical alias equality matches ONLY when one side's full
 *   canonical area equals an entire explicit segment of the other side
 *   (e.g., partner "LPU, Phagwara" matches pickup "LPU", or pickup "LPU, Phagwara" /
 *   "Lovely Professional University (LPU)" matches partner "LPU").
 * - Never performs loose substring matching, and rejects cross-city collisions
 *   such as "Sector 18, Gurgaon" vs "Sector 18, Noida" or "Noida" vs "Greater Noida".
 */
export function doServiceAreasMatch(pickupArea, partnerArea) {
  const pickupNorm = normalizeServiceArea(pickupArea);
  const partnerNorm = normalizeServiceArea(partnerArea);

  if (!pickupNorm || !partnerNorm) {
    return false;
  }

  if (pickupNorm === partnerNorm) {
    return true;
  }

  const partnerSegments = extractServiceAreaSegments(partnerArea);
  if (partnerSegments.includes(pickupNorm)) {
    return true;
  }

  const pickupSegments = extractServiceAreaSegments(pickupArea);
  if (pickupSegments.includes(partnerNorm)) {
    return true;
  }

  return false;
}

function hasValidCoords(lat, lng) {
  return (
    lat !== null &&
    lat !== undefined &&
    lng !== null &&
    lng !== undefined &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng))
  );
}

/**
 * Deterministically diagnoses the exact operational reason why automatic dispatch
 * found zero eligible partners for a pickup request.
 */
export function diagnoseDispatchIneligibility({
  pickup,
  candidatePartners = [],
  fleetCounts = null,
  excludedPartnerIds = [],
  defaultMaxActiveJobs = 3,
  defaultServiceRadiusKm = 25,
  fallbackStatus = 'UNASSIGNED',
}) {
  const excludedSet = new Set((excludedPartnerIds || []).map((id) => String(id)));
  const isReassign = fallbackStatus === 'REASSIGNMENT_REQUIRED';
  const queueSuffix = isReassign
    ? 'Flagged for administrator assignment or automatic retry.'
    : 'Queued for automatic retry when an eligible partner becomes available or administrator assignment.';

  const availablePartners = (candidatePartners || []).filter(
    (p) =>
      p &&
      p.id &&
      p.isActive !== false &&
      (!p.role || p.role === 'COLLECTION_PARTNER') &&
      p.availabilityStatus === 'AVAILABLE'
  );

  const pickupHasCoords = hasValidCoords(pickup?.pickupLatitude, pickup?.pickupLongitude);
  const pickupAreaNorm = normalizeServiceArea(pickup?.serviceArea);
  const pickupAreaRaw =
    typeof pickup?.serviceArea === 'string' && pickup.serviceArea.trim()
      ? pickup.serviceArea.trim()
      : null;

  const counts = {
    availablePartners: availablePartners.length,
    excludedPartners: 0,
    atCapacityPartners: 0,
    openCapacityPartners: 0,
    partnersWithCoords: 0,
    partnersWithServiceArea: 0,
    outOfRadiusPartners: 0,
  };

  if (availablePartners.length === 0) {
    if (fleetCounts && Number(fleetCounts.activeTotal) === 0) {
      return {
        code: 'NO_ACTIVE_PARTNERS',
        summary: `No active collection partners exist in the system. ${queueSuffix}`,
        counts,
      };
    }
    if (fleetCounts && Number(fleetCounts.activeTotal) > 0 && Number(fleetCounts.availableTotal) === 0) {
      return {
        code: 'ALL_PARTNERS_UNAVAILABLE',
        summary: `All active collection partners (${fleetCounts.activeTotal}) are currently UNAVAILABLE. ${queueSuffix}`,
        counts,
      };
    }
    return {
      code: 'NO_AVAILABLE_PARTNERS',
      summary: isReassign
        ? 'No additional available collection partner is currently online. Flagged for administrator assignment.'
        : `No active collection partner is currently marked AVAILABLE. ${queueSuffix}`,
      counts,
    };
  }

  const nonExcluded = [];
  for (const partner of availablePartners) {
    if (excludedSet.has(String(partner.id))) {
      counts.excludedPartners += 1;
    } else {
      nonExcluded.push(partner);
    }
  }

  if (nonExcluded.length === 0) {
    return {
      code: 'ALL_PARTNERS_EXCLUDED',
      summary: `All currently available collection partners previously rejected or timed out on this pickup. ${queueSuffix}`,
      counts,
    };
  }

  const openCapacity = [];
  for (const partner of nonExcluded) {
    const activeJobs = Number(partner.activeJobsCount ?? 0);
    const maxJobs = Number(partner.maxActiveJobs ?? defaultMaxActiveJobs);
    if (!Number.isFinite(activeJobs) || activeJobs >= maxJobs) {
      counts.atCapacityPartners += 1;
    } else {
      openCapacity.push(partner);
    }
  }

  counts.openCapacityPartners = openCapacity.length;

  if (openCapacity.length === 0) {
    return {
      code: 'ALL_PARTNERS_AT_CAPACITY',
      summary: `All available collection partners (${counts.atCapacityPartners}) are currently at maximum active job capacity. ${queueSuffix}`,
      counts,
    };
  }

  for (const partner of openCapacity) {
    const pHasCoords = hasValidCoords(partner.latitude, partner.longitude);
    const pHasArea = Boolean(normalizeServiceArea(partner.serviceArea));
    if (pHasCoords) {
      counts.partnersWithCoords += 1;
      if (pickupHasCoords) {
        const dist = calculateHaversineDistanceKm(
          pickup.pickupLatitude,
          pickup.pickupLongitude,
          partner.latitude,
          partner.longitude
        );
        const radiusKm = Number(partner.serviceRadiusKm ?? defaultServiceRadiusKm);
        if (dist !== null && dist > radiusKm) {
          counts.outOfRadiusPartners += 1;
        }
      }
    }
    if (pHasArea) {
      counts.partnersWithServiceArea += 1;
    }
  }

  if (!pickupHasCoords && !pickupAreaNorm) {
    return {
      code: 'MISSING_PICKUP_LOCATION_AND_SERVICE_AREA',
      summary: `Pickup request has neither GPS coordinates nor a service area configured for automatic matching. ${queueSuffix}`,
      counts,
    };
  }

  if (!pickupHasCoords) {
    if (counts.partnersWithServiceArea === 0) {
      return {
        code: 'PARTNERS_MISSING_SERVICE_AREA',
        summary: `Available collection partners do not have a service area configured to match "${pickupAreaRaw}". ${queueSuffix}`,
        counts,
      };
    }
    return {
      code: 'SERVICE_AREA_MISMATCH',
      summary: `No available collection partner with open capacity serves service area "${pickupAreaRaw}". ${queueSuffix}`,
      counts,
    };
  }

  // Pickup has GPS coordinates
  if (counts.outOfRadiusPartners > 0) {
    return {
      code: 'OUTSIDE_SERVICE_RADIUS',
      summary: pickupAreaRaw
        ? `Pickup GPS location is outside the service radius of available partners and none matched service area "${pickupAreaRaw}". ${queueSuffix}`
        : `Pickup GPS location is outside the configured service radius of all available collection partners. ${queueSuffix}`,
      counts,
    };
  }

  if (counts.partnersWithCoords === 0 && counts.partnersWithServiceArea === 0) {
    return {
      code: 'PARTNERS_MISSING_LOCATION_AND_SERVICE_AREA',
      summary: `Available collection partners lack both GPS coordinates and service area configuration. ${queueSuffix}`,
      counts,
    };
  }

  return {
    code: 'NO_ELIGIBLE_PARTNER',
    summary: `No eligible available collection partner matched distance or service area. ${queueSuffix}`,
    counts,
  };
}

/**
 * Deterministically ranks eligible active & available Collection Partners for a pickup.
 *
 * Rules:
 * 1. Excludes partners who are inactive, UNAVAILABLE, in excludedPartnerIds,
 *    or already at/above their active workload limit.
 * 2. When pickup has valid coordinates:
 *    - Considers partners with valid coordinates whose Haversine distance <= partner's serviceRadiusKm.
 *    - Primary sort: nearest distance (ascending).
 *    - Secondary sort: lowest activeJobsCount (ascending).
 *    - Deterministic tie-breaker: partner id (ascending).
 *    - If NO coordinate-matched partner is within radius, falls back ONLY to a safe
 *      explicit serviceArea match (never an arbitrary/random partner).
 * 3. When pickup lacks coordinates:
 *    - Matches ONLY partners whose explicit serviceArea matches pickup.serviceArea
 *      via doServiceAreasMatch() (normalized case/whitespace/punctuation & explicit zones).
 *    - Sorted by lowest activeJobsCount ascending, then id ascending.
 *    - If neither coordinates nor explicit serviceArea match, returns [] so the pickup
 *      safely becomes UNASSIGNED / REASSIGNMENT_REQUIRED.
 */
export function rankEligiblePartners({
  pickup,
  partners,
  excludedPartnerIds = [],
  defaultMaxActiveJobs = 3,
  defaultServiceRadiusKm = 25,
}) {
  const excludedSet = new Set(excludedPartnerIds.map((id) => String(id)));

  const baseEligible = (partners || []).filter((partner) => {
    if (!partner || !partner.id) return false;
    if (partner.isActive === false) return false;
    if (partner.role && partner.role !== 'COLLECTION_PARTNER') return false;
    if (partner.availabilityStatus !== 'AVAILABLE') return false;
    if (excludedSet.has(String(partner.id))) return false;

    const activeJobs = Number(partner.activeJobsCount ?? 0);
    const maxJobs = Number(partner.maxActiveJobs ?? defaultMaxActiveJobs);
    if (!Number.isFinite(activeJobs) || activeJobs >= maxJobs) {
      return false;
    }

    return true;
  });

  const hasPickupCoords = hasValidCoords(pickup?.pickupLatitude, pickup?.pickupLongitude);

  if (hasPickupCoords) {
    const geoMatched = [];
    for (const partner of baseEligible) {
      if (!hasValidCoords(partner.latitude, partner.longitude)) continue;

      const distanceKm = calculateHaversineDistanceKm(
        pickup.pickupLatitude,
        pickup.pickupLongitude,
        partner.latitude,
        partner.longitude
      );
      const radiusKm = Number(partner.serviceRadiusKm ?? defaultServiceRadiusKm);

      if (distanceKm !== null && distanceKm <= radiusKm) {
        geoMatched.push({
          ...partner,
          distanceKm,
          matchMode: 'HAVERSINE_DISTANCE',
        });
      }
    }

    if (geoMatched.length > 0) {
      geoMatched.sort((a, b) => {
        if (a.distanceKm !== b.distanceKm) {
          return a.distanceKm - b.distanceKm;
        }
        const jobsA = Number(a.activeJobsCount ?? 0);
        const jobsB = Number(b.activeJobsCount ?? 0);
        if (jobsA !== jobsB) {
          return jobsA - jobsB;
        }
        return String(a.id).localeCompare(String(b.id));
      });
      return geoMatched;
    }
  }

  // Explicit service-area fallback when GPS coordinates are unavailable or out of radius
  const pickupArea = normalizeServiceArea(pickup?.serviceArea);
  if (!pickupArea) {
    return [];
  }

  const areaMatched = baseEligible
    .filter((partner) => doServiceAreasMatch(pickup?.serviceArea, partner.serviceArea))
    .map((partner) => ({
      ...partner,
      distanceKm: null,
      matchMode: 'SERVICE_AREA_MATCH',
    }));

  areaMatched.sort((a, b) => {
    const jobsA = Number(a.activeJobsCount ?? 0);
    const jobsB = Number(b.activeJobsCount ?? 0);
    if (jobsA !== jobsB) {
      return jobsA - jobsB;
    }
    return String(a.id).localeCompare(String(b.id));
  });

  return areaMatched;
}

/**
 * Selects the designated active Recycling Centre for a collected pickup.
 * Primary: nearest active RECYCLER by Haversine distance if coordinates exist.
 * Secondary: explicit serviceArea match.
 * Tertiary: earliest active RECYCLER with configured facility details (or any active RECYCLER)
 * so single-facility deployments work smoothly; returns null if no active recycler exists.
 */
export function selectBestRecycler({ pickup, recyclers }) {
  const activeRecyclers = (recyclers || []).filter(
    (r) => r && r.id && r.isActive !== false && (!r.role || r.role === 'RECYCLER')
  );

  if (activeRecyclers.length === 0) {
    return null;
  }

  const hasPickupCoords = hasValidCoords(pickup?.pickupLatitude, pickup?.pickupLongitude);

  if (hasPickupCoords) {
    const withDist = activeRecyclers
      .filter((r) => hasValidCoords(r.latitude, r.longitude))
      .map((r) => ({
        ...r,
        distanceKm: calculateHaversineDistanceKm(
          pickup.pickupLatitude,
          pickup.pickupLongitude,
          r.latitude,
          r.longitude
        ),
      }))
      .filter((r) => r.distanceKm !== null);

    if (withDist.length > 0) {
      withDist.sort((a, b) => {
        if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
        return String(a.id).localeCompare(String(b.id));
      });
      return withDist[0];
    }
  }

  const pickupArea = normalizeServiceArea(pickup?.serviceArea);
  if (pickupArea) {
    const areaMatch = activeRecyclers.find((r) =>
      doServiceAreasMatch(pickup?.serviceArea, r.serviceArea)
    );
    if (areaMatch) {
      return { ...areaMatch, distanceKm: null };
    }
  }

  // Deterministic fallback to first active recycler (preferring one with facility address set)
  const sorted = [...activeRecyclers].sort((a, b) => {
    const aHasAddr = a.facilityAddress ? 0 : 1;
    const bHasAddr = b.facilityAddress ? 0 : 1;
    if (aHasAddr !== bHasAddr) return aHasAddr - bHasAddr;
    return String(a.id).localeCompare(String(b.id));
  });

  return { ...sorted[0], distanceKm: null };
}

/**
 * Strictly validates optional proof photo payload (safe image metadata + optional
 * validated JPEG/PNG/WebP data URL up to 500 KB). Rejects SVG, HTML, scripts,
 * non-image MIME types, and oversized payloads.
 */
export function validateProofPhoto(proofPhoto) {
  if (proofPhoto === undefined || proofPhoto === null || proofPhoto === '') {
    return { errors: [], meta: null, data: null };
  }

  if (typeof proofPhoto !== 'object' || Array.isArray(proofPhoto)) {
    return {
      errors: ['proofPhoto must be an object with safe image metadata.'],
      meta: null,
      data: null,
    };
  }

  const errors = [];
  const rawFileName =
    typeof proofPhoto.fileName === 'string' ? proofPhoto.fileName.trim() : 'proof-photo';
  const safeFileName = rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'proof-photo';

  const rawDataUrl =
    typeof proofPhoto.dataUrl === 'string' ? proofPhoto.dataUrl.trim() : '';
  const rawMime =
    typeof proofPhoto.mimeType === 'string' ? proofPhoto.mimeType.trim().toLowerCase() : '';

  if (rawDataUrl) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(rawDataUrl);
    if (!match) {
      errors.push('Proof image must be a valid JPEG, PNG, or WebP base64 image.');
      return { errors, meta: null, data: null };
    }

    const mimeType = match[1];
    const base64Body = match[2];
    const estimatedBytes = Math.floor((base64Body.length * 3) / 4);

    if (estimatedBytes <= 0 || estimatedBytes > MAX_PROOF_BYTES) {
      errors.push('Proof image exceeds the maximum allowed size of 500 KB.');
      return { errors, meta: null, data: null };
    }

    // Verify magic bytes for JPEG / PNG / WebP
    const headerBuf = Buffer.from(base64Body.slice(0, 24), 'base64');
    const isJpeg =
      mimeType === 'image/jpeg' &&
      headerBuf.length >= 3 &&
      headerBuf[0] === 0xff &&
      headerBuf[1] === 0xd8 &&
      headerBuf[2] === 0xff;
    const isPng =
      mimeType === 'image/png' &&
      headerBuf.length >= 8 &&
      headerBuf[0] === 0x89 &&
      headerBuf[1] === 0x50 &&
      headerBuf[2] === 0x4e &&
      headerBuf[3] === 0x47;
    const isWebp =
      mimeType === 'image/webp' &&
      headerBuf.length >= 12 &&
      headerBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      headerBuf.subarray(8, 12).toString('ascii') === 'WEBP';

    if (!isJpeg && !isPng && !isWebp) {
      errors.push('Proof image content does not match its declared JPEG, PNG, or WebP type.');
      return { errors, meta: null, data: null };
    }

    return {
      errors: [],
      meta: {
        fileName: safeFileName,
        mimeType,
        sizeBytes: estimatedBytes,
        storageMode: 'DB_DEV_INLINE',
        capturedAt: new Date().toISOString(),
      },
      data: rawDataUrl,
    };
  }

  // Metadata-only mode (e.g., reference tag or filename without binary payload)
  if (rawMime && !ALLOWED_PROOF_MIME_TYPES.includes(rawMime)) {
    errors.push('Proof image MIME type must be image/jpeg, image/png, or image/webp.');
    return { errors, meta: null, data: null };
  }

  const referenceNote =
    typeof proofPhoto.reference === 'string' ? proofPhoto.reference.trim().slice(0, 200) : null;

  return {
    errors: [],
    meta: {
      fileName: safeFileName,
      mimeType: rawMime || 'image/jpeg',
      sizeBytes: Number.isFinite(Number(proofPhoto.sizeBytes))
        ? Math.min(MAX_PROOF_BYTES, Math.max(0, Number(proofPhoto.sizeBytes)))
        : 0,
      reference: referenceNote,
      storageMode: 'METADATA_ONLY',
      capturedAt: new Date().toISOString(),
    },
    data: null,
  };
}
