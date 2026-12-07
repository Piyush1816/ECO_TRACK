import { useState } from 'react';
import {
  MapPin,
  Navigation,
  Truck,
  Factory,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  FlaskConical,
  ShieldAlert,
  Radio,
} from 'lucide-react';
import { analyzeLogisticsWithAi } from '../../services/aiService';
import LogisticsSimulationPanel from './LogisticsSimulationPanel';

function formatRelativeTime(iso) {
  if (!iso) return 'No GPS timestamp recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown timestamp';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function computePartnerMapPosition(status, pickup) {
  switch (status) {
    case 'PENDING':
    case 'UNASSIGNED':
    case 'REASSIGNMENT_REQUIRED':
    case 'ASSIGNED':
      return { x: 65, y: 140, active: false };
    case 'ACCEPTED':
      return { x: 95, y: 122, active: true };
    case 'PICKUP_IN_PROGRESS':
      if (pickup?.collectionStartedAt || pickup?.arrivedAtPickupAt) {
        return { x: 230, y: 65, active: true };
      }
      return { x: 165, y: 92, active: true };
    case 'COLLECTED':
      return { x: 230, y: 65, active: true };
    case 'DELIVERY_IN_PROGRESS':
      if (pickup?.arrivedAtRecyclerAt) {
        return { x: 405, y: 135, active: true };
      }
      return { x: 320, y: 100, active: true };
    case 'AWAITING_RECYCLER_VERIFICATION':
    case 'DELIVERED':
    case 'RECYCLED':
      return { x: 405, y: 135, active: false };
    default:
      return { x: 65, y: 140, active: false };
  }
}

/**
 * Real-Time Citizen & Operations Live Journey Tracker.
 * Displays authorized partner live GPS status, honest staleness badges, Haversine distance/ETA
 * (only when fresh coordinates exist), 11-step milestone progress bar, AI Live Logistics Agent
 * on-demand analysis, and an optional isolated Academic Simulation Mode toggle.
 */
export default function LiveJourneyTracker({ pickup, journeySummary = null }) {
  const [aiAnalysis, setAiAnalysis] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [showSimulation, setShowSimulation] = useState(false);

  if (!pickup) return null;

  const liveLoc = pickup.partnerLiveLocation || journeySummary?.partnerLiveLocation || null;
  const trackingState = liveLoc?.trackingState || 'UNASSIGNED';
  const hasAuthorizedCoords =
    Boolean(liveLoc?.coordinates) &&
    typeof liveLoc.coordinates.latitude === 'number' &&
    typeof liveLoc.coordinates.longitude === 'number';
  const routeEstimate = liveLoc?.routeEstimate || null;

  const milestones = journeySummary?.milestones || [];
  const completedCount =
    journeySummary?.completedMilestonesCount ??
    (milestones.filter((m) => m.state === 'COMPLETED').length || 1);
  const totalCount = journeySummary?.totalMilestonesCount || 11;
  const progressPct = Math.min(100, Math.round((completedCount / totalCount) * 100));

  const markerPos = computePartnerMapPosition(pickup.status, pickup);

  async function handleRunAiLogisticsAnalysis() {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await analyzeLogisticsWithAi({
        pickupId: pickup.id,
        requestCode: pickup.requestCode,
      });
      setAiAnalysis(res);
    } catch (err) {
      setAiError(
        err?.message || 'Unable to run Live Logistics Agent analysis at this time.'
      );
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 11-Milestone Progress Bar Header */}
      <div className="rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-[#F5F9F8] dark:bg-[#1A262A] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              <Navigation className="w-3.5 h-3.5 text-[#087F8C] dark:text-[#54D6BE]" />
              End-to-End Collection & Recycling Journey
            </span>
            <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-white dark:bg-[#25343A] text-[#087F8C] dark:text-[#54D6BE] border border-[#E2EAE9] dark:border-[#30464C]">
              {completedCount} / {totalCount} Milestones
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunAiLogisticsAnalysis}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#087F8C] text-white hover:bg-[#123F46] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{aiLoading ? 'Analyzing Journey...' : 'Ask Live Logistics Agent'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSimulation((s) => !s)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-amber-400/80 dark:border-amber-600/70 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 hover:bg-amber-100/80 transition-colors cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>
                {showSimulation ? 'Hide Academic Demo' : 'Academic Simulation Demo'}
              </span>
            </button>
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-[#E2EAE9] dark:bg-[#30464C] overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#087F8C] to-emerald-500 transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Live GPS Route & Telemetry Map Panel */}
      <div className="rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1F2C30] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Partner Live Location & Route Telemetry
            </span>
            {trackingState === 'LIVE_GPS' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Radio className="w-3 h-3 animate-pulse" />
                LIVE BROWSER GPS
              </span>
            )}
            {trackingState === 'STALE_GPS' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <AlertTriangle className="w-3 h-3" />
                STALE GPS ({liveLoc?.ageMinutes ?? '?'}m ago)
              </span>
            )}
            {trackingState === 'SHARING_DISABLED' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                GPS SHARING OFF — MANUAL MILESTONES
              </span>
            )}
            {!['LIVE_GPS', 'STALE_GPS', 'SHARING_DISABLED'].includes(trackingState) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {trackingState.replace(/_/g, ' ')}
              </span>
            )}
          </div>

          {liveLoc?.lastUpdatedAt && (
            <span className="text-[11px] font-mono text-[#25343A]/70 dark:text-[#A9BEC0] flex items-center gap-1">
              <Clock className="w-3 h-3" />
              Last GPS ping: {formatRelativeTime(liveLoc.lastUpdatedAt)}
            </span>
          )}
        </div>

        <svg
          viewBox="0 0 470 175"
          className="w-full h-40 rounded-lg bg-gradient-to-br from-[#F1F7F6] to-[#E3F0EE] dark:from-[#172226] dark:to-[#121B1E] border border-[#E2EAE9] dark:border-[#2C3E44]"
        >
          <polyline
            points="65,140 230,65 405,135"
            fill="none"
            stroke="#087F8C"
            strokeWidth="3"
            strokeDasharray="6 4"
            strokeOpacity="0.5"
          />

          {/* Partner Base Node */}
          <circle cx="65" cy="140" r="9" fill="#123F46" />
          <text
            x="65"
            y="162"
            textAnchor="middle"
            className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold"
          >
            {pickup.assignedPartner?.fullName || 'Partner Hub'}
          </text>

          {/* Citizen Pickup Location Node */}
          <circle cx="230" cy="65" r="10" fill="#087F8C" />
          <text
            x="230"
            y="42"
            textAnchor="middle"
            className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold"
          >
            Citizen Pickup ({pickup.serviceArea || 'Pickup Site'})
          </text>

          {/* Designated Recycling Centre Node */}
          <circle cx="405" cy="135" r="10" fill="#059669" />
          <text
            x="405"
            y="158"
            textAnchor="middle"
            className="fill-[#123F46] dark:fill-[#EAF3F3] text-[10px] font-semibold"
          >
            {pickup.assignedRecycler?.facilityName || 'Recycling Centre'}
          </text>

          {/* Partner Vehicle Position Marker */}
          {pickup.assignedPartner && (
            <g transform={`translate(${markerPos.x}, ${markerPos.y})`}>
              {trackingState === 'LIVE_GPS' && (
                <circle r="15" fill="#10B981" fillOpacity="0.25" />
              )}
              <circle
                r="8"
                fill={
                  trackingState === 'LIVE_GPS'
                    ? '#059669'
                    : trackingState === 'STALE_GPS'
                      ? '#D97706'
                      : '#087F8C'
                }
                stroke="#FFFFFF"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>

        {/* Coordinate & Estimated Arrival Telemetry Footer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-lg bg-[#F5F9F8] dark:bg-[#172226] p-2.5 border border-[#E2EAE9] dark:border-[#2C3E44]">
            <p className="text-[11px] font-semibold text-[#25343A]/70 dark:text-[#A9BEC0] flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#087F8C]" />
              Authorized Partner Coordinates
            </p>
            {hasAuthorizedCoords ? (
              <p className="mt-1 font-mono text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                {liveLoc.coordinates.latitude.toFixed(5)},{' '}
                {liveLoc.coordinates.longitude.toFixed(5)}
                {liveLoc.accuracyM ? ` (±${Math.round(liveLoc.accuracyM)}m)` : ''}
                {liveLoc.isStale ? ' [STALE — NOT LIVE]' : ' [LIVE]'}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0]">
                {liveLoc?.visibilityReason ||
                  'Live partner coordinates are only shared while your pickup is in active transit and partner browser GPS sharing is enabled.'}
              </p>
            )}
          </div>

          <div className="rounded-lg bg-[#F5F9F8] dark:bg-[#172226] p-2.5 border border-[#E2EAE9] dark:border-[#2C3E44]">
            <p className="text-[11px] font-semibold text-[#25343A]/70 dark:text-[#A9BEC0] flex items-center gap-1">
              <Truck className="w-3.5 h-3.5 text-[#087F8C]" />
              Route Distance & Estimated Arrival Window
            </p>
            {routeEstimate && !liveLoc?.isStale ? (
              <p className="mt-1 text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                {routeEstimate.distanceKm} km to {routeEstimate.destinationLabel} •{' '}
                <span className="text-[#087F8C] dark:text-[#54D6BE]">
                  Estimated ~{routeEstimate.estimatedMinutesMin}–
                  {routeEstimate.estimatedMinutesMax} mins
                </span>
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0]">
                {liveLoc?.isStale
                  ? 'ETA withheld because partner GPS update is stale. Tracking relies on verified milestone timestamps.'
                  : 'Estimated arrival window appears automatically when live partner and destination GPS coordinates are active.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Live Logistics Agent Inline Analysis Result */}
      {aiError && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
          {aiError}
        </div>
      )}

      {aiAnalysis && (
        <div className="rounded-xl border border-[#087F8C]/35 bg-[#087F8C]/5 dark:bg-[#087F8C]/10 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <span className="text-xs font-bold text-[#123F46] dark:text-[#EAF3F3]">
                Live Logistics Agent Assessment
              </span>
            </div>
            {aiAnalysis.logisticsAnalysis?.riskLevel && (
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                  aiAnalysis.logisticsAnalysis.riskLevel === 'HIGH'
                    ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                    : aiAnalysis.logisticsAnalysis.riskLevel === 'MEDIUM'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                Risk: {aiAnalysis.logisticsAnalysis.riskLevel}
              </span>
            )}
          </div>

          <p className="text-xs text-[#123F46] dark:text-[#EAF3F3] leading-relaxed">
            {aiAnalysis.response?.answer ||
              aiAnalysis.logisticsAnalysis?.explanation}
          </p>

          {aiAnalysis.logisticsAnalysis && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
              <div className="rounded-lg bg-white/80 dark:bg-[#1F2C30] p-2 border border-[#E2EAE9] dark:border-[#30464C]">
                <span className="font-semibold text-[#25343A]/70 dark:text-[#A9BEC0] block">
                  Observed Status / Issue:
                </span>
                <span className="text-[#123F46] dark:text-[#EAF3F3]">
                  {aiAnalysis.logisticsAnalysis.potentialIssue}
                </span>
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-[#1F2C30] p-2 border border-[#E2EAE9] dark:border-[#30464C]">
                <span className="font-semibold text-[#25343A]/70 dark:text-[#A9BEC0] block">
                  Recommended Next Step:
                </span>
                <span className="text-[#123F46] dark:text-[#EAF3F3]">
                  {aiAnalysis.logisticsAnalysis.recommendedAction}
                </span>
              </div>
            </div>
          )}

          {aiAnalysis.logisticsAnalysis?.humanInterventionRequired && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                Human administrator review recommended for this journey exception.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Optional Isolated Academic Simulation Panel */}
      {showSimulation && <LogisticsSimulationPanel />}
    </div>
  );
}
