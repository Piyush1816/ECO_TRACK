import { useReducer, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  FlaskConical,
  Truck,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  SIMULATED_STEPS,
  SIMULATION_SPEEDS,
  computeVehiclePosition,
  createInitialSimulationState,
  getSimulatedStep,
  getSimulationIntervalMs,
  simulationReducer,
} from '../../utils/logisticsSimulation';

/**
 * Isolated Academic Demonstration Simulation Mode.
 * Strictly client-side state only — never mutates real PostgreSQL pickup, partner, or delivery records.
 */
export default function LogisticsSimulationPanel() {
  const [state, dispatch] = useReducer(
    simulationReducer,
    undefined,
    () => createInitialSimulationState(new Date().toLocaleTimeString())
  );
  const timerRef = useRef(null);

  const { stepIndex, isPlaying, speedMultiplier, eventLog } = state;
  const isComplete = stepIndex >= SIMULATED_STEPS.length - 1;
  const currentStep = getSimulatedStep(stepIndex);
  const vehiclePos = computeVehiclePosition(currentStep.progressPct);
  const milestoneProgressPct = Math.round(((stepIndex + 1) / SIMULATED_STEPS.length) * 100);

  useEffect(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (!isPlaying) {
      return undefined;
    }

    const intervalMs = getSimulationIntervalMs(speedMultiplier);
    timerRef.current = setInterval(() => {
      dispatch({
        type: 'TICK',
        timestamp: new Date().toLocaleTimeString(),
      });
    }, intervalMs);

    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isPlaying, speedMultiplier]);

  function handleTogglePlay() {
    dispatch({ type: 'TOGGLE_PLAY' });
  }

  function handleStepForward() {
    dispatch({
      type: 'NEXT_MILESTONE',
      timestamp: new Date().toLocaleTimeString(),
    });
  }

  function handleReset() {
    dispatch({
      type: 'RESET',
      timestamp: new Date().toLocaleTimeString(),
    });
  }

  function handleSpeedChange(speed) {
    dispatch({ type: 'SET_SPEED', speed });
  }

  return (
    <div
      data-testid="logistics-simulation-panel"
      className="rounded-xl border-2 border-dashed border-amber-400/80 dark:border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/15 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider bg-amber-500 text-white shadow-xs">
            <FlaskConical className="w-3.5 h-3.5" />
            SIMULATED — ACADEMIC DEMONSTRATION
          </span>
          <span className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
            Isolated sandbox (does not modify real PostgreSQL records)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isComplete && !isPlaying}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#087F8C] text-white hover:bg-[#123F46] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play Demo'}</span>
          </button>

          <button
            type="button"
            onClick={handleStepForward}
            disabled={isComplete}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1F2C30] text-[#123F46] dark:text-[#EAF3F3] hover:bg-[#F5F9F8] dark:hover:bg-[#25343A] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>Next Milestone</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1F2C30] text-[#123F46] dark:text-[#EAF3F3] hover:bg-[#F5F9F8] dark:hover:bg-[#25343A] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <div className="inline-flex items-center rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1F2C30] p-0.5 text-[11px]">
            {SIMULATION_SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => handleSpeedChange(spd)}
                aria-pressed={speedMultiplier === spd}
                className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                  speedMultiplier === spd
                    ? 'bg-[#087F8C] text-white'
                    : 'text-[#25343A]/70 dark:text-[#A9BEC0]'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Simulated Route Map Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3 rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-[#F5F9F8] dark:bg-[#172226] p-3">
          <div className="flex items-center justify-between text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0] mb-2">
            <span className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Simulated GPS Route Visualizer (SIM-REQ-DEMO)
            </span>
            <span className="font-mono">
              Simulated Lat/Lng: {currentStep.lat.toFixed(4)}, {currentStep.lng.toFixed(4)}
            </span>
          </div>

          <svg
            viewBox="0 0 470 190"
            className="w-full h-44 rounded-lg bg-gradient-to-br from-[#EAF4F3] to-[#DCECE9] dark:from-[#1A282C] dark:to-[#131D20] border border-[#E2EAE9] dark:border-[#2A3C41]"
          >
            {/* Grid lines */}
            <line x1="0" y1="45" x2="470" y2="45" stroke="currentColor" strokeOpacity="0.06" />
            <line x1="0" y1="95" x2="470" y2="95" stroke="currentColor" strokeOpacity="0.06" />
            <line x1="0" y1="145" x2="470" y2="145" stroke="currentColor" strokeOpacity="0.06" />
            <line x1="120" y1="0" x2="120" y2="190" stroke="currentColor" strokeOpacity="0.06" />
            <line x1="235" y1="0" x2="235" y2="190" stroke="currentColor" strokeOpacity="0.06" />
            <line x1="350" y1="0" x2="350" y2="190" stroke="currentColor" strokeOpacity="0.06" />

            {/* Route Polyline: Partner Hub -> Citizen Pickup -> Recycling Facility */}
            <polyline
              points="60,145 230,65 410,135"
              fill="none"
              stroke="#087F8C"
              strokeWidth="3"
              strokeDasharray="6 4"
              strokeOpacity="0.45"
            />

            {/* Node 1: Partner Hub */}
            <circle cx="60" cy="145" r="10" fill="#123F46" />
            <text
              x="60"
              y="170"
              textAnchor="middle"
              className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold"
            >
              Partner Hub
            </text>

            {/* Node 2: Citizen Pickup Address */}
            <circle cx="230" cy="65" r="11" fill="#087F8C" />
            <text
              x="230"
              y="42"
              textAnchor="middle"
              className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold"
            >
              Citizen Pickup Site
            </text>

            {/* Node 3: Recycling Centre */}
            <circle cx="410" cy="135" r="11" fill="#059669" />
            <text
              x="410"
              y="162"
              textAnchor="middle"
              className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold"
            >
              Recycling Centre
            </text>

            {/* Moving Simulated Partner Marker */}
            <g transform={`translate(${vehiclePos.x}, ${vehiclePos.y})`}>
              <circle r="14" fill="#F59E0B" fillOpacity="0.25" />
              <circle r="8" fill="#D97706" stroke="#FFFFFF" strokeWidth="2" />
            </g>
          </svg>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                <Truck className="w-3.5 h-3.5 text-amber-600" />
                {currentStep.label}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-white dark:bg-[#1F2C30] border border-[#E2EAE9] dark:border-[#30464C]">
                Status: {currentStep.status}
              </span>
            </div>
            <span className="text-[11px] font-medium text-[#087F8C] dark:text-[#54D6BE]">
              {currentStep.etaNote} (Simulated)
            </span>
          </div>
        </div>

        {/* Simulated Milestone Progress & Event Log */}
        <div className="lg:col-span-2 rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1F2C30] p-3 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1.5">
              <span>Simulated Milestone Progress</span>
              <span className="font-mono text-[#087F8C] dark:text-[#54D6BE]">
                Step {stepIndex + 1} / {SIMULATED_STEPS.length}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#E2EAE9] dark:bg-[#30464C] overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all duration-300"
                style={{ width: `${milestoneProgressPct}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#25343A]/85 dark:text-[#A9BEC0] leading-relaxed">
              {currentStep.summary}
            </p>
          </div>

          <div className="border-t border-[#E2EAE9] dark:border-[#30464C] pt-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#25343A]/60 dark:text-[#A9BEC0] mb-1.5">
              Simulated Event Stream
            </p>
            <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
              {eventLog.map((item) => (
                <div
                  key={item.id}
                  className="text-[11px] flex items-start justify-between gap-2 text-[#25343A]/85 dark:text-[#A9BEC0]"
                >
                  <span className="inline-flex items-center gap-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                    <CheckCircle2 className="w-3 h-3 text-amber-500 shrink-0" />
                    {item.label}
                  </span>
                  <span className="font-mono text-[10px] opacity-75 shrink-0 flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5" />
                    {item.timestamp}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
