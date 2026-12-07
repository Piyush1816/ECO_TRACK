import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SIMULATED_STEPS,
  SIMULATION_SPEEDS,
  computeVehiclePosition,
  createInitialSimulationState,
  getSimulatedStep,
  getSimulationIntervalMs,
  simulationReducer,
} from '../../react-app/src/utils/logisticsSimulation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

test('Academic simulation starts cleanly at step 0 with SIMULATED isolation', () => {
  const initial = createInitialSimulationState('10:00:00 AM');
  assert.equal(initial.stepIndex, 0);
  assert.equal(initial.isPlaying, false);
  assert.equal(initial.speedMultiplier, 1);
  assert.equal(initial.eventLog.length, 1);
  assert.equal(initial.eventLog[0].stepKey, 'REQUEST_CREATED');
  assert.equal(initial.eventLog[0].simulated, true);
  assert.equal(SIMULATED_STEPS.length, 11);
});

test('Play Demo playback advances one milestone per tick, preserves unique keys, and stops atomically on step 11', () => {
  let state = createInitialSimulationState('10:00:00 AM');
  state = simulationReducer(state, { type: 'TOGGLE_PLAY' });
  assert.equal(state.isPlaying, true);

  // Repeated PLAY clicks while playing must be idempotent
  const sameState = simulationReducer(state, { type: 'PLAY' });
  assert.equal(sameState, state);

  // Advance through all 10 remaining milestones
  for (let expectedIdx = 1; expectedIdx < SIMULATED_STEPS.length; expectedIdx += 1) {
    state = simulationReducer(state, {
      type: 'TICK',
      timestamp: `10:00:${String(expectedIdx).padStart(2, '0')} AM`,
    });
    assert.equal(state.stepIndex, expectedIdx);
    assert.equal(state.eventLog.length, expectedIdx + 1);
    assert.equal(state.eventLog[0].stepKey, SIMULATED_STEPS[expectedIdx].key);

    if (expectedIdx < SIMULATED_STEPS.length - 1) {
      assert.equal(state.isPlaying, true);
    } else {
      // Stops immediately upon reaching the final milestone (no trailing interval tick)
      assert.equal(state.isPlaying, false);
    }
  }

  // Every event key must be unique and ordered newest -> oldest without duplicates
  const ids = state.eventLog.map((e) => e.id);
  assert.equal(new Set(ids).size, SIMULATED_STEPS.length);
  const stepKeysChronological = [...state.eventLog].reverse().map((e) => e.stepKey);
  assert.deepEqual(
    stepKeysChronological,
    SIMULATED_STEPS.map((s) => s.key)
  );

  // Clicking Play Demo or ticking after completion cannot overflow array bounds
  const afterCompletePlay = simulationReducer(state, { type: 'TOGGLE_PLAY' });
  assert.equal(afterCompletePlay.isPlaying, false);
  assert.equal(afterCompletePlay.stepIndex, SIMULATED_STEPS.length - 1);

  const afterCompleteTick = simulationReducer(state, { type: 'TICK', timestamp: '10:01:00 AM' });
  assert.equal(afterCompleteTick.stepIndex, SIMULATED_STEPS.length - 1);
  assert.equal(afterCompleteTick.eventLog.length, SIMULATED_STEPS.length);
});

test('Next Milestone advances exactly one milestone, pauses active playback, and clamps at end', () => {
  let state = createInitialSimulationState('10:00:00 AM');
  state = simulationReducer(state, { type: 'PLAY' });
  assert.equal(state.isPlaying, true);

  state = simulationReducer(state, { type: 'NEXT_MILESTONE', timestamp: '10:00:01 AM' });
  assert.equal(state.isPlaying, false);
  assert.equal(state.stepIndex, 1);
  assert.equal(state.eventLog.length, 2);
  assert.equal(state.eventLog[0].stepKey, 'PARTNER_ASSIGNED');

  // Calling NEXT_MILESTONE twice in the exact same timestamp still yields unique IDs
  state = simulationReducer(state, { type: 'NEXT_MILESTONE', timestamp: '10:00:01 AM' });
  assert.equal(state.stepIndex, 2);
  assert.equal(state.eventLog.length, 3);
  assert.equal(new Set(state.eventLog.map((e) => e.id)).size, 3);

  // Advance to the end and verify extra clicks do not overflow or duplicate events
  for (let i = 0; i < 20; i += 1) {
    state = simulationReducer(state, { type: 'NEXT_MILESTONE', timestamp: '10:00:02 AM' });
  }
  assert.equal(state.stepIndex, SIMULATED_STEPS.length - 1);
  assert.equal(state.eventLog.length, SIMULATED_STEPS.length);
  assert.equal(new Set(state.eventLog.map((e) => e.id)).size, SIMULATED_STEPS.length);
});

test('Reset returns simulation cleanly to initial state with fresh unique event ID', () => {
  let state = createInitialSimulationState('10:00:00 AM');
  const firstInitialId = state.eventLog[0].id;

  state = simulationReducer(state, { type: 'SET_SPEED', speed: 5 });
  state = simulationReducer(state, { type: 'PLAY' });
  state = simulationReducer(state, { type: 'TICK', timestamp: '10:00:01 AM' });
  state = simulationReducer(state, { type: 'TICK', timestamp: '10:00:02 AM' });
  assert.equal(state.stepIndex, 2);
  assert.equal(state.speedMultiplier, 5);

  state = simulationReducer(state, { type: 'RESET', timestamp: '10:00:03 AM' });
  assert.equal(state.stepIndex, 0);
  assert.equal(state.isPlaying, false);
  assert.equal(state.speedMultiplier, 1);
  assert.equal(state.eventLog.length, 1);
  assert.equal(state.eventLog[0].stepKey, 'REQUEST_CREATED');
  assert.notEqual(state.eventLog[0].id, firstInitialId);
});

test('Speed controls (1x, 2x, 5x) calculate accurate intervals and reject unsupported values', () => {
  assert.deepEqual([...SIMULATION_SPEEDS], [1, 2, 5]);
  assert.equal(getSimulationIntervalMs(1), 2400);
  assert.equal(getSimulationIntervalMs(2), 1200);
  assert.equal(getSimulationIntervalMs(5), 480);
  assert.equal(getSimulationIntervalMs(99), 2400);
  assert.equal(getSimulationIntervalMs(0), 2400);

  let state = createInitialSimulationState('10:00:00 AM');
  state = simulationReducer(state, { type: 'SET_SPEED', speed: 2 });
  assert.equal(state.speedMultiplier, 2);
  state = simulationReducer(state, { type: 'SET_SPEED', speed: 5 });
  assert.equal(state.speedMultiplier, 5);
  const unchanged = simulationReducer(state, { type: 'SET_SPEED', speed: 10 });
  assert.equal(unchanged, state);
});

test('Simulated route coordinates and step lookup handle boundary and invalid inputs safely', () => {
  assert.deepEqual(computeVehiclePosition(0), { x: 60, y: 145 });
  assert.deepEqual(computeVehiclePosition(50), { x: 230, y: 65 });
  assert.deepEqual(computeVehiclePosition(100), { x: 410, y: 135 });
  assert.deepEqual(computeVehiclePosition(-25), { x: 60, y: 145 });
  assert.deepEqual(computeVehiclePosition(250), { x: 410, y: 135 });
  assert.deepEqual(computeVehiclePosition(Number.NaN), { x: 60, y: 145 });

  assert.equal(getSimulatedStep(-5).key, 'REQUEST_CREATED');
  assert.equal(getSimulatedStep(999).key, 'RECYCLING_COMPLETED');
  assert.equal(getSimulatedStep(undefined).key, 'REQUEST_CREATED');
});

test('Academic Simulation modules enforce strict isolation (zero API, DB, dispatch, or EPR imports)', () => {
  const panelSource = fs.readFileSync(
    path.join(repoRoot, 'react-app/src/components/ui/LogisticsSimulationPanel.jsx'),
    'utf8'
  );
  const stateSource = fs.readFileSync(
    path.join(repoRoot, 'react-app/src/utils/logisticsSimulation.js'),
    'utf8'
  );

  for (const src of [panelSource, stateSource]) {
    assert.doesNotMatch(src, /services\/(admin|pickup|partner|recycler|notification|ai)Service/);
    assert.doesNotMatch(src, /apiClient|fetch\(|axios|\/api\/v1\//);
    assert.doesNotMatch(src, /epr_ledger|pickup_requests|dispatch_offers|logistics_events/);
  }
  assert.match(panelSource, /SIMULATED — ACADEMIC DEMONSTRATION/);
  assert.match(panelSource, /clearInterval/);
});
