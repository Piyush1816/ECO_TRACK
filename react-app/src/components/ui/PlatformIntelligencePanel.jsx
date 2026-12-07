import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  RefreshCw,
  Download,
  Sparkles,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Truck,
  Recycle,
  Award,
  TrendingUp,
} from 'lucide-react';
import Card from './Card';
import Button from './Button';
import Badge from './Badge';
import { StatusNotice, LoadingState } from './WorkspaceFeedback';
import { formatApiErrorMessage } from '../../lib/apiClient';
import {
  fetchPlatformIntelligenceAnalytics,
  generateIntelligenceWithAi,
} from '../../services/aiService';

export default function PlatformIntelligencePanel({ onAiBriefingGenerated = null }) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [serviceArea, setServiceArea] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiBriefingResult, setAiBriefingResult] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPlatformIntelligenceAnalytics({
        dateFrom,
        dateTo,
        serviceArea,
      });
      setAnalytics(res?.analytics || null);
    } catch (err) {
      setError(
        formatApiErrorMessage(err, 'Unable to load platform operational intelligence analytics.')
      );
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, serviceArea]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleGenerateAiBriefing = async () => {
    if (generatingAi) return;
    setGeneratingAi(true);
    setError(null);
    try {
      const res = await generateIntelligenceWithAi({
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
        serviceArea: serviceArea || null,
        prompt:
          'Synthesize an executive operational intelligence briefing across collection, live logistics, recycling mass balance, EPR compliance, and predictive capacity forecasts.',
      });
      setAiBriefingResult(res);
      if (res?.intelligenceReport) {
        setAnalytics(res.intelligenceReport);
      }
      if (typeof onAiBriefingGenerated === 'function') {
        onAiBriefingGenerated(res);
      }
    } catch (err) {
      setError(
        formatApiErrorMessage(err, 'Unable to run Intelligence Agent executive synthesis.')
      );
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleExportJson = () => {
    if (!analytics) return;
    const blob = new Blob([JSON.stringify(analytics, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ecotrack-intelligence-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !analytics) {
    return <LoadingState label="Computing PostgreSQL operational analytics & predictive models..." />;
  }

  const col = analytics?.collectionAnalytics || {};
  const log = analytics?.logisticsAnalytics || {};
  const rec = analytics?.recyclingAnalytics || {};
  const epr = analytics?.eprAnalytics || {};
  const pred = analytics?.predictiveIntelligence || {};

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#087F8C] dark:text-[#54D6BE]">
              <BarChart3 className="w-4 h-4" />
              <span>Operational Phase 6 · Intelligence Agent &amp; Predictive Operations</span>
            </div>
            <h2 className="text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
              Platform Intelligence &amp; Predictive Analytics Dashboard
            </h2>
            <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
              Real-time PostgreSQL operational metrics across Collection, Live Logistics, Recycling mass balance, EPR ledger compliance, and empirical demand forecasting.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={loadAnalytics}
              disabled={loading || generatingAi}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Metrics</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportJson}
              disabled={!analytics}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON Report</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleGenerateAiBriefing}
              disabled={generatingAi}
            >
              {generatingAi ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing AI Briefing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Run Intelligence Agent Briefing</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
          <div>
            <label className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1">
              Date From
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1">
              Date To
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1">
              Service Area Filter
            </label>
            <input
              type="text"
              value={serviceArea}
              onChange={(e) => setServiceArea(e.target.value)}
              placeholder="e.g. Bengaluru South (or all)"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3]"
            />
          </div>
          <div className="flex items-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
                setServiceArea('');
              }}
              className="w-full"
            >
              Reset Filters
            </Button>
          </div>
        </div>
      </Card>

      {error && (
        <StatusNotice variant="error" title="Intelligence Analytics Notice" onDismiss={() => setError(null)}>
          {error}
        </StatusNotice>
      )}

      {/* AI Executive Briefing Card (when generated) */}
      {aiBriefingResult?.response && (
        <Card className="p-5 sm:p-6 space-y-3 border-2 border-[#087F8C] dark:border-[#54D6BE]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E2EAE9] dark:border-[#30464C]">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                Intelligence Agent Executive Operational Briefing
              </h3>
            </div>
            <Badge variant="teal">
              Confidence: {pred.confidenceLevel || 'LOW_SAMPLE_SIZE_EXPLORATORY'}
            </Badge>
          </div>
          <p className="text-sm text-[#25343A] dark:text-[#EAF3F3] whitespace-pre-line leading-relaxed">
            {aiBriefingResult.response.answer}
          </p>
          {Array.isArray(aiBriefingResult.response.keyPoints) &&
            aiBriefingResult.response.keyPoints.length > 0 && (
              <ul className="list-disc list-inside space-y-1 text-xs text-[#25343A]/85 dark:text-[#A9BEC0] pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                {aiBriefingResult.response.keyPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            )}
        </Card>
      )}

      {/* 4 Core Analytics Pillar Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE]">
            <span>A. Collection Operations</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {col.totalPickups ?? 0} Pickups
          </p>
          <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] font-mono">
            {col.completedPickups ?? 0} completed · {col.pendingPickups ?? 0} active ·{' '}
            {col.unassignedPickups ?? 0} unassigned
          </p>
          <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
            Avg Assign: {col.avgAssignmentMinutes !== null ? `${col.avgAssignmentMinutes}m` : 'N/A'} ·
            Avg Collect: {col.avgCollectionHours !== null ? `${col.avgCollectionHours}h` : 'N/A'}
          </p>
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE]">
            <span>B. Live Logistics Health</span>
            <Truck className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {log.activeJourneys ?? 0} Active
          </p>
          <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] font-mono">
            {log.delayedJourneys ?? 0} delayed · {log.successfulAssignments ?? 0} assigned
          </p>
          <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
            GPS Fresh: {log.locationFreshness?.freshGpsPartners ?? 0}/
            {log.locationFreshness?.totalPartners ?? 0} partners
          </p>
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE]">
            <span>C. Recycling Mass Balance</span>
            <Recycle className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {rec.totalRecoveredWeightKg ?? 0} kg
          </p>
          <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] font-mono">
            Input: {rec.totalRecycledInputWeightKg ?? 0} kg · Residue: {rec.totalResidueWeightKg ?? 0} kg
          </p>
          <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
            Recovery Yield:{' '}
            {rec.overallRecoveryPercentage !== null ? `${rec.overallRecoveryPercentage}%` : 'N/A'} ·
            Verified Batches: {rec.batchesByStatus?.VERIFIED ?? 0}
          </p>
        </Card>

        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE]">
            <span>D. EPR Ledger &amp; Credits</span>
            <Award className="w-4 h-4" />
          </div>
          <p className="text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {epr.netCreditBalance ?? 0} Credits
          </p>
          <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] font-mono">
            Primary Issued: {epr.approvedCreditsIssuedTotal ?? 0} ({epr.totalCreditedRecycledWeightKg ?? 0} kg)
          </p>
          <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
            Eligible Batches Pending EPR: {epr.eligibleVerifiedBatchesPendingEpr ?? 0} (
            {epr.proposedPendingWeightKg ?? 0} kg)
          </p>
        </Card>
      </div>

      {/* Section E: Predictive Intelligence & Capacity Recommendations */}
      <Card className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-[#087F8C] dark:text-[#54D6BE]" />
            <div>
              <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                E. Predictive Intelligence, Demand Forecasts &amp; Bottleneck Detection
              </h3>
              <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                {pred.dataLimitations}
              </p>
            </div>
          </div>
          <Badge variant="neutral">Confidence: {pred.confidenceLevel}</Badge>
        </div>

        {/* Service-Area Demand Forecast Table */}
        {Array.isArray(pred.demandForecastByArea) && pred.demandForecastByArea.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#123F46] dark:text-[#EAF3F3]">
              Service-Area Pickup Demand &amp; 7-Day Empirical Projection
            </h4>
            <div className="overflow-x-auto rounded-xl border border-[#E2EAE9] dark:border-[#30464C]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F1F8F7] dark:bg-[#16262C] border-b border-[#E2EAE9] dark:border-[#30464C] text-[#123F46] dark:text-[#EAF3F3]">
                    <th className="py-2.5 px-3 font-semibold">Service Area</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Total Pickups</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Unassigned</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Available Partners</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Projected Next 7d</th>
                    <th className="py-2.5 px-3 font-semibold">Demand Pressure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C]">
                  {pred.demandForecastByArea.map((area) => (
                    <tr key={area.serviceArea}>
                      <td className="py-2 px-3 font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        {area.serviceArea}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {area.historicalTotalRequests}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {area.currentlyUnassigned}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        {area.availablePartnersInArea}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#087F8C] dark:text-[#54D6BE]">
                        {area.projectedNext7dRequests}
                      </td>
                      <td className="py-2 px-3">
                        <Badge
                          variant={
                            area.demandPressure === 'BALANCED'
                              ? 'success'
                              : area.demandPressure === 'CRITICAL_NO_AVAILABLE_PARTNER'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {area.demandPressure}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Actionable Capacity Recommendations & Bottlenecks */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-2">
            <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Actionable Capacity &amp; Compliance Recommendations
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-[#25343A]/90 dark:text-[#A9BEC0]">
              {(pred.capacityRecommendations || []).map((recItem, idx) => (
                <li key={idx}>{recItem}</li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 space-y-2">
            <p className="font-semibold text-amber-900 dark:text-amber-300">
              Dispatch Bottlenecks &amp; Workload Alerts
            </p>
            {(pred.dispatchBottlenecks || []).length === 0 &&
            (pred.workloadImbalanceAlerts || []).length === 0 ? (
              <p className="text-amber-800/80 dark:text-amber-300/80">
                No active dispatch bottlenecks or partner workload imbalances detected.
              </p>
            ) : (
              <ul className="list-disc list-inside space-y-1.5 text-amber-950 dark:text-amber-100">
                {(pred.dispatchBottlenecks || []).map((b, idx) => (
                  <li key={`b-${idx}`}>
                    <span className="font-mono font-semibold">[{b.severity}]</span> {b.detail}
                  </li>
                ))}
                {(pred.workloadImbalanceAlerts || []).map((w, idx) => (
                  <li key={`w-${idx}`}>
                    <span className="font-mono font-semibold">[{w.partnerName}]</span> {w.issue}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
