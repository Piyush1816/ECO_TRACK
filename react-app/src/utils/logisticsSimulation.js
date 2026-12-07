/**
 * Isolated Academic Demonstration Simulation State Machine.
 *
 * Strictly client-side, deterministic, and pure:
 * - Zero API calls or network requests.
 * - Never creates or modifies PostgreSQL pickups, dispatch offers, logistics events,
 *   partner notifications, recycling batches, or EPR ledger entries.
 * - Safe under React 19 <StrictMode> double-invocations (no side effects inside reducers/updaters).
 */

export const BASE_STEP_INTERVAL_MS = 2400;

export const SIMULATION_SPEEDS = Object.freeze([1, 2, 5]);

export const SIMULATED_STEPS = Object.freeze([
  Object.freeze({
    key: 'REQUEST_CREATED',
    label: '1. Pickup Request Created',
    status: 'PENDING',
    progressPct: 0,
    lat: 19.1136,
    lng: 72.8697,
    summary: 'Simulated citizen e-waste request created in Andheri West.',
    etaNote: 'Awaiting partner assignment',
  }),
  Object.freeze({
    key: 'PARTNER_ASSIGNED',
    label: '2. Nearest Eligible Partner Assigned',
    status: 'ASSIGNED',
    progressPct: 8,
    lat: 19.1136,
    lng: 72.8697,
    summary: 'Automatic dispatch assigned EcoCollect Partner Hub (1.8 km away).',
    etaNote: 'Awaiting partner acceptance',
  }),
  Object.freeze({
    key: 'PARTNER_ACCEPTED',
    label: '3. Partner Accepted Assignment',
    status: 'ACCEPTED',
    progressPct: 16,
    lat: 19.1165,
    lng: 72.8642,
    summary: 'Partner accepted assignment and enabled browser GPS location sharing.',
    etaNote: 'Estimated ~8–12 mins to citizen pickup',
  }),
  Object.freeze({
    key: 'PARTNER_EN_ROUTE_PICKUP',
    label: '4. Partner En Route to Citizen Pickup',
    status: 'PICKUP_IN_PROGRESS',
    progressPct: 32,
    lat: 19.1248,
    lng: 72.851,
    summary: 'Collection vehicle moving toward citizen pickup address.',
    etaNote: 'Estimated ~4–6 mins to citizen pickup (1.1 km remaining)',
  }),
  Object.freeze({
    key: 'PARTNER_ARRIVED_AT_PICKUP',
    label: '5. Partner Arrived at Pickup Location',
    status: 'PICKUP_IN_PROGRESS',
    progressPct: 48,
    lat: 19.1364,
    lng: 72.8296,
    summary:
      'Partner arrived at citizen pickup address. Physical collection still requires explicit confirmation.',
    etaNote: 'At citizen pickup site',
  }),
  Object.freeze({
    key: 'COLLECTION_STARTED',
    label: '6. E-Waste Inspection & Weighing Started',
    status: 'PICKUP_IN_PROGRESS',
    progressPct: 54,
    lat: 19.1364,
    lng: 72.8296,
    summary: 'Partner inspecting devices and verifying actual scale weight.',
    etaNote: 'On-site weighing in progress',
  }),
  Object.freeze({
    key: 'EWASTE_COLLECTED',
    label: '7. E-Waste Collected & Proof Recorded',
    status: 'COLLECTED',
    progressPct: 62,
    lat: 19.1364,
    lng: 72.8296,
    summary: 'Partner confirmed 4.50 kg e-waste collected with photographic proof.',
    etaNote: 'Ready for transit to designated recycling centre',
  }),
  Object.freeze({
    key: 'DELIVERY_STARTED',
    label: '8. En Route to Designated Recycling Centre',
    status: 'DELIVERY_IN_PROGRESS',
    progressPct: 78,
    lat: 19.152,
    lng: 72.8485,
    summary: 'Partner vehicle en route from citizen address to GreenCycle Facility.',
    etaNote: 'Estimated ~9–14 mins to Recycling Centre (2.9 km remaining)',
  }),
  Object.freeze({
    key: 'PARTNER_ARRIVED_AT_RECYCLER',
    label: '9. Arrived at Recycling Centre',
    status: 'DELIVERY_IN_PROGRESS',
    progressPct: 92,
    lat: 19.1663,
    lng: 72.868,
    summary:
      'Partner arrived at GreenCycle Facility loading bay. Handover confirmation required.',
    etaNote: 'At Recycling Centre loading bay',
  }),
  Object.freeze({
    key: 'RECYCLER_DELIVERY_VERIFIED',
    label: '10. Recycler Handover & Weight Verified',
    status: 'DELIVERED',
    progressPct: 97,
    lat: 19.1663,
    lng: 72.868,
    summary: 'Recycler verified 4.50 kg received weight with 0.00 kg discrepancy.',
    etaNote: 'Handover verified; queued for batch recovery',
  }),
  Object.freeze({
    key: 'RECYCLING_COMPLETED',
    label: '11. Recycling Batch Completed',
    status: 'RECYCLED',
    progressPct: 100,
    lat: 19.1663,
    lng: 72.868,
    summary: 'Material recovery completed and audited in EcoTrack lifecycle.',
    etaNote: 'End-to-end journey complete',
  }),
]);

/**
 * Returns the playback interval in milliseconds for a supported speed multiplier (1x, 2x, 5x).
 * 1x -> 2400ms, 2x -> 1200ms, 5x -> 480ms.
 */
export function getSimulationIntervalMs(speedMultiplier) {
  const validSpeed = SIMULATION_SPEEDS.includes(speedMultiplier) ? speedMultiplier : 1;
  return Math.max(400, Math.round(BASE_STEP_INTERVAL_MS / validSpeed));
}

/**
 * Computes SVG coordinates along the simulated route polyline:
 * Partner Hub (60, 145) -> Citizen Pickup Site (230, 65) -> Recycling Centre (410, 135).
 */
export function computeVehiclePosition(progressPct) {
  const numeric = typeof progressPct === 'number' && Number.isFinite(progressPct) ? progressPct : 0;
  const clamped = Math.max(0, Math.min(100, numeric));
  if (clamped <= 50) {
    const t = clamped / 50;
    return {
      x: Math.round(60 + (230 - 60) * t),
      y: Math.round(145 + (65 - 145) * t),
    };
  }
  const t = (clamped - 50) / 50;
  return {
    x: Math.round(230 + (410 - 230) * t),
    y: Math.round(65 + (135 - 65) * t),
  };
}

/**
 * Safely returns the current milestone definition for any index.
 */
export function getSimulatedStep(stepIndex) {
  const safeIdx =
    typeof stepIndex === 'number' && Number.isInteger(stepIndex)
      ? Math.max(0, Math.min(SIMULATED_STEPS.length - 1, stepIndex))
      : 0;
  return SIMULATED_STEPS[safeIdx];
}

function buildEventEntry(stepIndex, seq, timestamp) {
  const step = getSimulatedStep(stepIndex);
  return {
    id: `sim-event-${seq}-step-${stepIndex}`,
    stepIndex,
    stepKey: step.key,
    label: step.label,
    summary: step.summary,
    timestamp: timestamp || new Date().toLocaleTimeString(),
    simulated: true,
  };
}

/**
 * Creates a clean initial state for the isolated simulation panel.
 */
export function createInitialSimulationState(timestamp, initialSeq = 0) {
  const firstEntry = buildEventEntry(0, initialSeq, timestamp);
  return {
    stepIndex: 0,
    isPlaying: false,
    speedMultiplier: 1,
    nextEventSeq: initialSeq + 1,
    eventLog: [firstEntry],
  };
}

/**
 * Pure reducer governing all Academic Demonstration Simulation state transitions.
 * Guarantees:
 * - Atomic updates to stepIndex, isPlaying, and eventLog (no nested setState calls).
 * - Strictly unique monotonic event IDs (no duplicate React keys under StrictMode or rapid clicks).
 * - Automatic stop on reaching the final milestone (no trailing interval tick).
 * - Clamped step bounds so array access can never go out of range.
 */
export function simulationReducer(state, action) {
  const lastIndex = SIMULATED_STEPS.length - 1;

  switch (action?.type) {
    case 'PLAY': {
      if (state.isPlaying || state.stepIndex >= lastIndex) {
        return state;
      }
      return { ...state, isPlaying: true };
    }

    case 'PAUSE': {
      if (!state.isPlaying) {
        return state;
      }
      return { ...state, isPlaying: false };
    }

    case 'TOGGLE_PLAY': {
      if (state.isPlaying) {
        return { ...state, isPlaying: false };
      }
      if (state.stepIndex >= lastIndex) {
        return state;
      }
      return { ...state, isPlaying: true };
    }

    case 'TICK': {
      if (!state.isPlaying) {
        return state;
      }
      if (state.stepIndex >= lastIndex) {
        return { ...state, isPlaying: false };
      }
      const nextIdx = Math.min(lastIndex, state.stepIndex + 1);
      const entry = buildEventEntry(nextIdx, state.nextEventSeq, action.timestamp);
      return {
        ...state,
        stepIndex: nextIdx,
        isPlaying: nextIdx < lastIndex,
        nextEventSeq: state.nextEventSeq + 1,
        eventLog: [entry, ...state.eventLog],
      };
    }

    case 'NEXT_MILESTONE': {
      if (state.stepIndex >= lastIndex) {
        return state.isPlaying ? { ...state, isPlaying: false } : state;
      }
      const nextIdx = Math.min(lastIndex, state.stepIndex + 1);
      const entry = buildEventEntry(nextIdx, state.nextEventSeq, action.timestamp);
      return {
        ...state,
        stepIndex: nextIdx,
        isPlaying: false,
        nextEventSeq: state.nextEventSeq + 1,
        eventLog: [entry, ...state.eventLog],
      };
    }

    case 'RESET': {
      return createInitialSimulationState(action.timestamp, state.nextEventSeq);
    }

    case 'SET_SPEED': {
      const nextSpeed = action.speed;
      if (!SIMULATION_SPEEDS.includes(nextSpeed) || nextSpeed === state.speedMultiplier) {
        return state;
      }
      return {
        ...state,
        speedMultiplier: nextSpeed,
      };
    }

    default:
      return state;
  }
}
