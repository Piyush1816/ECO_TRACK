import { useState, useEffect } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  FlaskConical,
  Truck,
  MapPin,
  Factory,
  CheckCircle2,
  Clock,
} from 'lucide-react';

const SIMULATED_STEPS = [
  {
    key: 'REQUEST_CREATED',
    label: '1. Pickup Request Created',
    status: 'PENDING',
    progressPct: 0,
    lat: 19.1136,
    lng: 72.8697,
    summary: 'Simulated citizen e-waste request created in Andheri West.',
    etaNote: 'Awaiting partner assignment',
  },
  {
    key: 'PARTNER_ASSIGNED',
    label: '2. Nearest Eligible Partner Assigned',
    status: 'ASSIGNED',
    progressPct: 8,
    lat: 19.1136,
    lng: 72.8697,
    summary: 'Automatic dispatch assigned EcoCollect Partner Hub (1.8 km away).',
    etaNote: 'Awaiting partner acceptance',
  },
  {
    key: 'PARTNER_ACCEPTED',
    label: '3. Partner Accepted Assignment',
    status: 'ACCEPTED',
    progressPct: 16,
    lat: 19.1165,
    lng: 72.8642,
    summary: 'Partner accepted assignment and enabled browser GPS location sharing.',
    etaNote: 'Estimated ~8–12 mins to citizen pickup',
  },
  {
    key: 'PARTNER_EN_ROUTE_PICKUP',
    label: '4. Partner En Route to Citizen Pickup',
    status: 'PICKUP_IN_PROGRESS',
    progressPct: 32,
    lat: 19.1248,
    lng: 72.851,
    summary: 'Collection vehicle moving toward citizen pickup address.',
    etaNote: 'Estimated ~4–6 mins to citizen pickup (1.1 km remaining)',
  },
  {
    key: 'PARTNER_ARRIVED_AT_PICKUP',
    label: '5. Partner Arrived at Pickup Location',
    status: 'PICKUP_IN_PROGRESS',
    progressPct: 48,
    lat: 19.1364,
    lng: 72.8296,
    summary: 'Partner arrived at citizen pickup address. Physical collection still requires explicit confirmation.',
    etaNote: 'At citizen pickup site',
  },
  {
    key: 'COLLECTION_STARTED',
    label: '6. E-Waste Inspection & Weighing Started',
    status: 'PICKUP_IN_PROGRESS',
    progressPct: 54,
    lat: 19.1364,
    lng: 72.8296,
    summary: 'Partner inspecting devices and verifying actual scale weight.',
    etaNote: 'On-site weighing in progress',
  },
  {
    key: 'EWASTE_COLLECTED',
    label: '7. E-Waste Collected & Proof Recorded',
    status: 'COLLECTED',
    progressPct: 62,
    lat: 19.1364,
    lng: 72.8296,
    summary: 'Partner confirmed 4.50 kg e-waste collected with photographic proof.',
    etaNote: 'Ready for transit to designated recycling centre',
  },
  {
    key: 'DELIVERY_STARTED',
    label: '8. En Route to Designated Recycling Centre',
    status: 'DELIVERY_IN_PROGRESS',
    progressPct: 78,
    lat: 19.152,
    lng: 72.8485,
    summary: 'Partner vehicle en route from citizen address to GreenCycle Facility.',
    etaNote: 'Estimated ~9–14 mins to Recycling Centre (2.9 km remaining)',
  },
  {
    key: 'PARTNER_ARRIVED_AT_RECYCLER',
    label: '9. Arrived at Recycling Centre',
    status: 'DELIVERY_IN_PROGRESS',
    progressPct: 92,
    lat: 19.1663,
    lng: 72.868,
    summary: 'Partner arrived at GreenCycle Facility loading bay. Handover confirmation required.',
    etaNote: 'At Recycling Centre loading bay',
  },
  {
    key: 'RECYCLER_DELIVERY_VERIFIED',
    label: '10. Recycler Handover & Weight Verified',
    status: 'DELIVERED',
    progressPct: 97,
    lat: 19.1663,
    lng: 72.868,
    summary: 'Recycler verified 4.50 kg received weight with 0.00 kg discrepancy.',
    etaNote: 'Handover verified; queued for batch recovery',
  },
  {
    key: 'RECYCLING_COMPLETED',
    label: '11. Recycling Batch Completed',
    status: 'RECYCLED',
    progressPct: 100,
    lat: 19.1663,
    lng: 72.868,
    summary: 'Material recovery completed and audited in EcoTrack lifecycle.',
    etaNote: 'End-to-end journey complete',
  },
];

// Waypoints along SVG path: Partner Hub (60, 145) -> Citizen Pickup (230, 65) -> Recycling Centre (410, 135)
function computeVehiclePosition(progressPct) {
  const clamped = Math.max(0, Math.min(100, progressPct));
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
 * Isolated Academic Demonstration Simulation Mode.
 * Strictly client-side state only — never mutates real PostgreSQL pickup, partner, or delivery records.
 */
export default function LogisticsSimulationPanel() {
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [eventLog, setEventLog] = useState(() => [
    {
      id: 'sim-0',
      stepKey: SIMULATED_STEPS[0].key,
      label: SIMULATED_STEPS[0].label,
      summary: SIMULATED_STEPS[0].summary,
      timestamp: new Date().toLocaleTimeString(),
    },
  ]);

  const currentStep = SIMULATED_STEPS[stepIndex] || SIMULATED_STEPS[0];
  const vehiclePos = computeVehiclePosition(currentStep.progressPct);

  useEffect(() => {
    if (!isPlaying) return undefined;
    const intervalMs = Math.max(600, Math.round(2400 / speedMultiplier));
    const timer = setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= SIMULATED_STEPS.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        const nextIdx = prev + 1;
        const nextStep = SIMULATED_STEPS[nextIdx];
        setEventLog((log) => [
          {
            id: `sim-${nextIdx}-${Date.now()}`,
            stepKey: nextStep.key,
            label: nextStep.label,
            summary: nextStep.summary,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...log,
        ]);
        return nextIdx;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isPlaying, speedMultiplier]);

  function handleStepForward() {
    setIsPlaying(false);
    setStepIndex((prev) => {
      if (prev >= SIMULATED_STEPS.length - 1) return prev;
      const nextIdx = prev + 1;
      const nextStep = SIMULATED_STEPS[nextIdx];
      setEventLog((log) => [
        {
          id: `sim-${nextIdx}-${Date.now()}`,
          stepKey: nextStep.key,
          label: nextStep.label,
          summary: nextStep.summary,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...log,
      ]);
      return nextIdx;
    });
  }

  function handleReset() {
    setIsPlaying(false);
    setStepIndex(0);
    setEventLog([
      {
        id: `sim-reset-${Date.now()}`,
        stepKey: SIMULATED_STEPS[0].key,
        label: SIMULATED_STEPS[0].label,
        summary: SIMULATED_STEPS[0].summary,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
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
            onClick={() => setIsPlaying((p) => !p)}
            disabled={stepIndex >= SIMULATED_STEPS.length - 1 && !isPlaying}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#087F8C] text-white hover:bg-[#123F46] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play Demo'}</span>
          </button>

          <button
            type="button"
            onClick={handleStepForward}
            disabled={stepIndex >= SIMULATED_STEPS.length - 1}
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
            {[1, 2, 5].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setSpeedMultiplier(spd)}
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
            <text x="60" y="170" textAnchor="middle" className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold">
              Partner Hub
            </text>

            {/* Node 2: Citizen Pickup Address */}
            <circle cx="230" cy="65" r="11" fill="#087F8C" />
            <text x="230" y="42" textAnchor="middle" className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold">
              Citizen Pickup Site
            </text>

            {/* Node 3: Recycling Centre */}
            <circle cx="410" cy="135" r="11" fill="#059669" />
            <text x="410" y="162" textAnchor="middle" className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold">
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
                style={{
                  width: `${Math.round(((stepIndex + 1) / SIMULATED_STEPS.length) * 100)}%`,
                }}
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
