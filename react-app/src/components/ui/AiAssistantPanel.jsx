import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Send,
  RefreshCw,
  Loader2,
  ShieldCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  History,
  MessageSquare,
  ClipboardCheck,
  Truck,
  Sparkles,
  Layers,
  Database,
  Cpu,
  MapPin,
  Calendar,
  Scale,
  Info,
  ArrowUpRight,
  RotateCcw,
  Lock,
  FileCheck2,
  Recycle,
  Award,
  BarChart3,
  Navigation,
} from 'lucide-react';
import Card from './Card';
import Button from './Button';
import Badge from './Badge';
import DeviceTagInput from './DeviceTagInput';
import DeviceTagList from './DeviceTagList';
import CitizenAiPickupIntake from './CitizenAiPickupIntake';
import PlatformIntelligencePanel from './PlatformIntelligencePanel';
import {
  VerificationAgentReportCard,
  RecyclingAgentReportCard,
  EprComplianceAgentReportCard,
} from './Phase3To6AgentReportCards';
import { StatusNotice, LoadingState } from './WorkspaceFeedback';
import { formatApiErrorMessage } from '../../lib/apiClient';
import { formatDeviceItemsSummary } from '../../utils/deviceItems';
import {
  fetchAiSystemStatus,
  fetchRegisteredAiAgents,
  askEcoTrackAi,
  validatePickupWithAi,
  recommendDispatchWithAi,
  fetchMyAiHistory,
} from '../../services/aiService';
import { listMyPickups } from '../../services/pickupService';
import { listAdminPickups } from '../../services/adminService';
import { fetchEwasteCategories } from '../../services/categoryService';

const SUGGESTED_QUESTIONS_BY_ROLE = {
  CITIZEN: [
    'Validate my latest pickup request',
    'Where is my e-waste pickup right now?',
    'Validate device list: Laptop 2x, Adapter 1x, Monitor 1x',
    'How does EcoTrack automatically assign collection partners?',
    'Which AI agents are available in EcoTrack?',
  ],
  COLLECTION_PARTNER: [
    'Verify collection evidence and weight discrepancy for my latest pickup',
    'What is happening with my current request journey?',
    'How does EcoTrack assign collection partners?',
    'What happens during partner pickup collection and recycler handover?',
    'Which AI agents are available in EcoTrack?',
  ],
  RECYCLER: [
    'Analyze my latest recycling batch mass balance and recovery percentage',
    'Audit my latest recycling batch for EPR credit compliance and eligibility',
    'Verify collection evidence and received weight discrepancy on incoming deliveries',
    'What happens when an Admin rejects a recycling batch and authorizes recovery?',
    'Which AI agents are available in EcoTrack?',
  ],
  ADMIN: [
    'Generate executive analytics and predictive intelligence across the platform',
    'Audit the latest recycling batch for EPR credit compliance and eligibility',
    'Analyze mass balance and recovery percentage for the latest recycling batch',
    'Verify collection evidence and weight discrepancy for the latest collection record',
    'Which collection partner is best for the latest pickup request?',
    'Show all delayed pickups and journeys that need intervention',
  ],
};

const AGENT_ICON_MAP = {
  'general-assistant': Bot,
  'validation-agent': ClipboardCheck,
  'dispatch-agent': Truck,
  'verification-agent': FileCheck2,
  'recycling-agent': Recycle,
  'epr-compliance-agent': Award,
  'intelligence-agent': BarChart3,
  'live-logistics-agent': Navigation,
};

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTimestamp(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return d.toLocaleString();
}

/**
 * Safely normalizes missingOrUnknownFields whether items are strings or objects.
 * Never outputs "undefined", "null", or "[object Object]".
 */
export function normalizeMissingOrUnknownFields(rawList) {
  if (!Array.isArray(rawList)) {
    return [];
  }

  const seen = new Set();
  const result = [];

  for (const entry of rawList) {
    if (entry === null || entry === undefined) {
      continue;
    }

    let formatted = '';
    if (typeof entry === 'string') {
      formatted = entry.trim();
    } else if (typeof entry === 'object') {
      const field =
        typeof entry.field === 'string' && entry.field.trim()
          ? entry.field.trim()
          : typeof entry.name === 'string' && entry.name.trim()
            ? entry.name.trim()
            : typeof entry.label === 'string' && entry.label.trim()
              ? entry.label.trim()
              : '';
      const val =
        typeof entry.value === 'string' && entry.value.trim()
          ? entry.value.trim()
          : typeof entry.status === 'string' && entry.status.trim()
            ? entry.status.trim()
            : typeof entry.reason === 'string' && entry.reason.trim()
              ? entry.reason.trim()
              : 'UNKNOWN';

      if (field && !/^(?:undefined|null)$/i.test(field)) {
        const cleanVal = /^(?:undefined|null)$/i.test(val) ? 'UNKNOWN' : val;
        formatted = `${field}: ${cleanVal}`;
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

    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(formatted);
    }
  }

  return result;
}

function getValidationStatusConfig(status) {
  if (status === 'VALID') {
    return {
      label: 'VALID',
      badgeClasses:
        'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
      icon: CheckCircle2,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    };
  }
  if (status === 'INVALID') {
    return {
      label: 'INVALID',
      badgeClasses:
        'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800',
      icon: XCircle,
      iconColor: 'text-red-600 dark:text-red-400',
    };
  }
  return {
    label: status || 'NEEDS_ATTENTION',
    badgeClasses:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800',
    icon: AlertTriangle,
    iconColor: 'text-amber-600 dark:text-amber-400',
  };
}

function getExecutionStatusBadge(status) {
  if (status === 'COMPLETED') {
    return {
      label: 'COMPLETED',
      classes:
        'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
    };
  }
  if (status === 'PLANNED_AGENT_NOTICE') {
    return {
      label: 'PLANNED AGENT NOTICE',
      classes:
        'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
    };
  }
  if (status === 'PROVIDER_ERROR' || status === 'UNCONFIGURED') {
    return {
      label: status,
      classes:
        'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60',
    };
  }
  return {
    label: status || 'RECORDED',
    classes:
      'bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#A9BEC0] border-[#E2EAE9] dark:border-[#30464C]',
  };
}

export default function AiAssistantPanel({
  userRole = 'CITIZEN',
  onPickupCreated = null,
  onViewPickupTracking = null,
}) {
  const isCitizen = userRole === 'CITIZEN';
  const canUseValidationAgent = userRole === 'CITIZEN' || userRole === 'ADMIN';
  const canUseDispatchRecommendation = userRole === 'ADMIN';
  const hasOperationalTools = canUseValidationAgent || canUseDispatchRecommendation;

  // Top-level Workspace Tab: 'intake' (CITIZEN) | 'tools' | 'ask' | 'overview' | 'history'
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState(
    isCitizen ? 'intake' : hasOperationalTools ? 'tools' : 'ask'
  );

  // Active Operational Agent inside 'tools' tab: 'validation-agent' | 'dispatch-agent'
  const [activeToolAgent, setActiveToolAgent] = useState(
    canUseValidationAgent ? 'validation-agent' : 'dispatch-agent'
  );

  const [statusData, setStatusData] = useState(null);
  const [agentsData, setAgentsData] = useState({
    generalAssistant: null,
    specializedAgents: [],
    allAgents: [],
  });
  const [historyData, setHistoryData] = useState({
    persistenceMode: 'database',
    isPersistent: true,
    notice: null,
    items: [],
  });
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  // Selectable Pickups & Categories for Validation / Dispatch tools
  const [availablePickups, setAvailablePickups] = useState([]);
  const [pickupsLoading, setPickupsLoading] = useState(false);
  const [categories, setCategories] = useState([]);

  // Ask AI Chat State
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [promptInput, setPromptInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(null);
  const [askErrorDiagnostics, setAskErrorDiagnostics] = useState(null);
  const [latestTurn, setLatestTurn] = useState(null);

  // Phase 2 Validation Agent Tool State
  const [validationMode, setValidationMode] = useState('DRAFT_FORM'); // 'EXISTING_PICKUP' | 'DRAFT_FORM'
  const [selectedValidationPickupCode, setSelectedValidationPickupCode] = useState('');
  const [validationRequestCode, setValidationRequestCode] = useState('');

  // Structured Pre-Submission Validation Form State
  const [draftDeviceItems, setDraftDeviceItems] = useState([
    { name: 'Laptop', quantity: 2 },
    { name: 'Adapter', quantity: 1 },
    { name: 'Monitor', quantity: 1 },
  ]);
  const [draftCategoryName, setDraftCategoryName] = useState('IT & Telecom Equipment');
  const [draftPickupAddress, setDraftPickupAddress] = useState(
    '42 Green Tech Park, Outer Ring Road, Bengaluru 560103'
  );
  const [draftPreferredDate, setDraftPreferredDate] = useState(getTodayIsoDate());
  const [draftEstimatedWeightKg, setDraftEstimatedWeightKg] = useState('4.5');
  const [draftServiceArea, setDraftServiceArea] = useState('Bengaluru South');
  const [draftLatitude, setDraftLatitude] = useState('');
  const [draftLongitude, setDraftLongitude] = useState('');
  const [draftFormErrors, setDraftFormErrors] = useState({});
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState(null);

  // Phase 2 Intelligent Dispatch Agent Tool State (Admin)
  const [selectedDispatchPickupCode, setSelectedDispatchPickupCode] = useState('');
  const [dispatchRequestCode, setDispatchRequestCode] = useState('');

  const loadAiWorkspace = useCallback(async () => {
    setInitialLoading(true);
    setLoadError(null);
    try {
      const [statusRes, agentsRes, historyRes] = await Promise.all([
        fetchAiSystemStatus(),
        fetchRegisteredAiAgents(),
        fetchMyAiHistory({ limit: 20 }),
      ]);
      setStatusData(statusRes);
      setAgentsData({
        generalAssistant: agentsRes?.generalAssistant || null,
        specializedAgents: Array.isArray(agentsRes?.specializedAgents)
          ? agentsRes.specializedAgents
          : [],
        allAgents: Array.isArray(agentsRes?.allAgents) ? agentsRes.allAgents : [],
      });
      setHistoryData({
        persistenceMode: historyRes?.persistenceMode || 'database',
        isPersistent: Boolean(historyRes?.isPersistent),
        notice: historyRes?.notice || null,
        items: Array.isArray(historyRes?.items) ? historyRes.items : [],
      });
    } catch (err) {
      setLoadError(formatApiErrorMessage(err, 'Unable to load EcoTrack Intelligence Center.'));
    } finally {
      setInitialLoading(false);
    }
  }, []);

  const loadContextPickupsAndCategories = useCallback(async () => {
    if (!canUseValidationAgent && !canUseDispatchRecommendation) return;

    setPickupsLoading(true);
    try {
      const pickupPromise =
        userRole === 'ADMIN'
          ? listAdminPickups({ page: 1, limit: 25 })
          : listMyPickups({ page: 1, limit: 25 });
      const categoryPromise = fetchEwasteCategories().catch(() => ({ categories: [] }));

      const [pickupRes, categoryRes] = await Promise.all([pickupPromise, categoryPromise]);
      const rows = Array.isArray(pickupRes?.pickups) ? pickupRes.pickups : [];
      setAvailablePickups(rows);

      const catList = Array.isArray(categoryRes?.categories) ? categoryRes.categories : [];
      if (catList.length > 0) {
        setCategories(catList);
        setDraftCategoryName((prev) => prev || catList[0].name);
      }
    } catch {
      setAvailablePickups([]);
    } finally {
      setPickupsLoading(false);
    }
  }, [canUseValidationAgent, canUseDispatchRecommendation, userRole]);

  useEffect(() => {
    loadAiWorkspace();
    loadContextPickupsAndCategories();
  }, [loadAiWorkspace, loadContextPickupsAndCategories]);

  const refreshStatusAndHistory = async () => {
    const [refreshedStatus, refreshedHistory] = await Promise.all([
      fetchAiSystemStatus().catch(() => null),
      fetchMyAiHistory({ limit: 20 }).catch(() => null),
    ]);
    if (refreshedStatus) {
      setStatusData(refreshedStatus);
    }
    if (refreshedHistory) {
      setHistoryData({
        persistenceMode: refreshedHistory?.persistenceMode || 'database',
        isPersistent: Boolean(refreshedHistory?.isPersistent),
        notice: refreshedHistory?.notice || null,
        items: Array.isArray(refreshedHistory?.items) ? refreshedHistory.items : [],
      });
    }
  };

  const handleUseCurrentGps = () => {
    setGpsNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice(
        'Browser geolocation is unavailable. Stage 9 automatic dispatch will use your Service Area fallback.'
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraftLatitude(pos.coords.latitude.toFixed(6));
        setDraftLongitude(pos.coords.longitude.toFixed(6));
        setGpsNotice('GPS coordinates attached for Haversine nearest-partner evaluation.');
        setLocatingGps(false);
      },
      () => {
        setGpsNotice(
          'Location permission unavailable. You can still validate using Service Area fallback.'
        );
        setLocatingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  /**
   * Client-side pre-validation check matching EcoTrack's pickup form rules.
   * Returns an object of field errors so the user sees immediate inline feedback,
   * while still allowing advisory AI evaluation when desired.
   */
  const computeDraftFieldErrors = useCallback(() => {
    const errs = {};
    if (!Array.isArray(draftDeviceItems) || draftDeviceItems.length === 0) {
      errs.deviceItems = 'Add at least one electronic device with a positive quantity.';
    }
    const trimmedAddress = draftPickupAddress.trim();
    if (!trimmedAddress) {
      errs.pickupAddress = 'Pickup address is required.';
    } else if (trimmedAddress.length < 10) {
      errs.pickupAddress = `Pickup address must be at least 10 characters (currently ${trimmedAddress.length}).`;
    }
    if (!draftPreferredDate || !/^\d{4}-\d{2}-\d{2}$/.test(draftPreferredDate.trim())) {
      errs.preferredPickupDate = 'Select a valid preferred pickup date (YYYY-MM-DD).';
    }
    const numWeight = Number(draftEstimatedWeightKg);
    if (
      draftEstimatedWeightKg === '' ||
      !Number.isFinite(numWeight) ||
      numWeight <= 0 ||
      numWeight > 5000
    ) {
      errs.estimatedWeightKg =
        'Enter an estimated weight between 0.1 kg and 5000 kg.';
    }
    return errs;
  }, [
    draftDeviceItems,
    draftPickupAddress,
    draftPreferredDate,
    draftEstimatedWeightKg,
  ]);

  const handleAskSubmit = async (e, overridePrompt = null, overrideAgentId = undefined) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    const questionText = (overridePrompt !== null ? overridePrompt : promptInput).trim();
    if (!questionText || asking) return;

    const targetAgent =
      overrideAgentId !== undefined ? overrideAgentId : selectedAgentId || null;

    setAsking(true);
    setAskError(null);
    setAskErrorDiagnostics(null);

    try {
      const result = await askEcoTrackAi({
        prompt: questionText,
        agentId: targetAgent,
      });
      setLatestTurn({
        prompt: questionText,
        result,
      });
      if (overridePrompt === null) {
        setPromptInput('');
      }
      await refreshStatusAndHistory();
    } catch (err) {
      setAskError(
        formatApiErrorMessage(
          err,
          'Unable to complete your AI request. Verify server AI configuration and try again.'
        )
      );
      setAskErrorDiagnostics(err?.diagnostics || err?.details || null);
      await refreshStatusAndHistory();
    } finally {
      setAsking(false);
    }
  };

  const handleRunValidationTool = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (asking || !canUseValidationAgent) return;

    if (validationMode === 'DRAFT_FORM') {
      const fieldErrors = computeDraftFieldErrors();
      setDraftFormErrors(fieldErrors);
    } else {
      setDraftFormErrors({});
    }

    setAsking(true);
    setAskError(null);
    setAskErrorDiagnostics(null);

    try {
      let payload;
      let displayPrompt;

      if (validationMode === 'DRAFT_FORM') {
        const parsedWeight =
          draftEstimatedWeightKg !== '' && Number.isFinite(Number(draftEstimatedWeightKg))
            ? Number(draftEstimatedWeightKg)
            : null;
        const formattedSummary = formatDeviceItemsSummary(draftDeviceItems);
        const latNum =
          draftLatitude !== '' && Number.isFinite(Number(draftLatitude))
            ? Number(draftLatitude)
            : null;
        const lngNum =
          draftLongitude !== '' && Number.isFinite(Number(draftLongitude))
            ? Number(draftLongitude)
            : null;

        payload = {
          draftPickup: {
            deviceItems: draftDeviceItems,
            itemsSummary: formattedSummary,
            pickupAddress: draftPickupAddress.trim(),
            preferredPickupDate: draftPreferredDate.trim() || null,
            estimatedWeightKg: parsedWeight,
            categoryName: draftCategoryName || 'Consumer & IT Electronics',
            serviceArea: draftServiceArea.trim() || null,
            pickupLatitude: latNum,
            pickupLongitude: lngNum,
          },
          prompt: `Validate pre-submission pickup draft: devices "${formattedSummary || 'none'}", address "${draftPickupAddress.trim() || 'missing'}", preferred date "${draftPreferredDate || 'missing'}", estimated weight ${parsedWeight ?? 'unspecified'} kg, service area "${draftServiceArea.trim() || 'unspecified'}".`,
        };
        displayPrompt = payload.prompt;
      } else {
        const effectiveCode = (
          validationRequestCode.trim() ||
          selectedValidationPickupCode ||
          ''
        ).trim();

        payload = {
          requestCode: effectiveCode || null,
          prompt: effectiveCode
            ? `Validate pickup request ${effectiveCode} and check structured device quantities, request completeness, and duplicate anomalies.`
            : 'Validate my latest pickup request and check structured device quantities, request completeness, and duplicate anomalies.',
        };
        displayPrompt = payload.prompt;
      }

      const result = await validatePickupWithAi(payload);
      setLatestTurn({
        prompt: displayPrompt,
        result,
      });
      await refreshStatusAndHistory();
    } catch (err) {
      setAskError(
        formatApiErrorMessage(err, 'Unable to run pickup validation with Validation Agent.')
      );
      setAskErrorDiagnostics(err?.diagnostics || err?.details || null);
      await refreshStatusAndHistory();
    } finally {
      setAsking(false);
    }
  };

  const handleRunDispatchTool = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (asking || !canUseDispatchRecommendation) return;

    setAsking(true);
    setAskError(null);
    setAskErrorDiagnostics(null);

    try {
      const effectiveCode = (
        dispatchRequestCode.trim() ||
        selectedDispatchPickupCode ||
        ''
      ).trim();

      const displayPrompt = effectiveCode
        ? `Analyze dispatch eligibility and recommend the optimal collection partner for pickup request ${effectiveCode}. Compare eligible partners, distances, and active workloads.`
        : 'Analyze dispatch eligibility and recommend the optimal collection partner for the latest pickup request. Compare eligible partners, distances, and active workloads.';

      const result = await recommendDispatchWithAi({
        requestCode: effectiveCode || null,
        prompt: displayPrompt,
      });
      setLatestTurn({
        prompt: displayPrompt,
        result,
      });
      await refreshStatusAndHistory();
    } catch (err) {
      setAskError(
        formatApiErrorMessage(err, 'Unable to run dispatch analysis with Dispatch Agent.')
      );
      setAskErrorDiagnostics(err?.diagnostics || err?.details || null);
      await refreshStatusAndHistory();
    } finally {
      setAsking(false);
    }
  };

  const suggestedQuestions =
    SUGGESTED_QUESTIONS_BY_ROLE[userRole] || SUGGESTED_QUESTIONS_BY_ROLE.CITIZEN;

  // Only allow selecting operational agents accessible to the user's role in the direct router selector
  const operationalAccessibleAgents = useMemo(
    () =>
      agentsData.allAgents.filter(
        (a) => a.accessibleToCurrentRole && a.operationalStatus === 'OPERATIONAL' && a.enabled
      ),
    [agentsData.allAgents]
  );

  const allRegisteredAgents = useMemo(() => {
    if (Array.isArray(agentsData.allAgents) && agentsData.allAgents.length > 0) {
      return agentsData.allAgents;
    }
    const list = [];
    if (agentsData.generalAssistant) {
      list.push(agentsData.generalAssistant);
    }
    if (Array.isArray(agentsData.specializedAgents)) {
      list.push(...agentsData.specializedAgents);
    }
    return list;
  }, [agentsData]);

  const activeValidationReport =
    latestTurn?.result?.validationReport ||
    latestTurn?.result?.response?.validationReport ||
    null;

  const activeDispatchRecommendation =
    latestTurn?.result?.dispatchRecommendation ||
    latestTurn?.result?.response?.dispatchRecommendation ||
    null;

  const activeLogisticsAnalysis =
    latestTurn?.result?.logisticsAnalysis ||
    latestTurn?.result?.response?.logisticsAnalysis ||
    null;

  const activeVerificationReport =
    latestTurn?.result?.verificationReport ||
    latestTurn?.result?.response?.verificationReport ||
    null;

  const activeRecyclingReport =
    latestTurn?.result?.recyclingReport ||
    latestTurn?.result?.response?.recyclingReport ||
    null;

  const activeEprComplianceReport =
    latestTurn?.result?.eprComplianceReport ||
    latestTurn?.result?.response?.eprComplianceReport ||
    null;

  const normalizedMissingFields = useMemo(
    () =>
      normalizeMissingOrUnknownFields(
        activeValidationReport?.missingOrUnknownFields || []
      ),
    [activeValidationReport]
  );

  const totalDraftUnits = useMemo(
    () =>
      draftDeviceItems.reduce(
        (sum, item) => sum + (Number(item?.quantity) > 0 ? Number(item.quantity) : 0),
        0
      ),
    [draftDeviceItems]
  );

  if (initialLoading) {
    return <LoadingState label="Loading EcoTrack Intelligence Center..." />;
  }

  const operationalCount = statusData?.agentSummary?.operationalCount ?? 8;
  const plannedCount = statusData?.agentSummary?.specializedPlannedCount ?? 0;
  const currentModelName = statusData?.model || 'gemini-3.1-flash-lite';
  const isAiConfigured = Boolean(statusData?.aiConfigured);
  const isPersistentStorage =
    statusData?.persistence?.persistenceMode === 'database' || historyData.isPersistent;

  return (
    <div className="space-y-6">
      {/* =====================================================================
          A. AI WORKSPACE HEADER
          ===================================================================== */}
      <div className="bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#087F8C] dark:text-[#54D6BE]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>EcoTrack AI · Phase {statusData?.phase || 2} Multi-Agent Architecture</span>
              </span>
              <span aria-hidden="true" className="text-[#25343A]/30 dark:text-[#A9BEC0]/40">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-[#25343A]/75 dark:text-[#A9BEC0]">
                Role: {userRole}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
              EcoTrack Intelligence Center
            </h1>
            <p className="text-sm text-[#25343A]/80 dark:text-[#A9BEC0] max-w-3xl">
              Intelligent assistance for e-waste collection, logistics and recycling operations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#16262C] text-xs font-medium text-[#123F46] dark:text-[#EAF3F3]">
              {isAiConfigured ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span>{isAiConfigured ? 'AI Ready' : 'API Key Unconfigured'}</span>
              <span aria-hidden="true" className="text-[#25343A]/30 dark:text-[#A9BEC0]/40">
                |
              </span>
              <span className="font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                {currentModelName}
              </span>
              <span aria-hidden="true" className="text-[#25343A]/30 dark:text-[#A9BEC0]/40">
                |
              </span>
              <span className="font-mono tabular-nums">
                {operationalCount} Active Agents
              </span>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                loadAiWorkspace();
                loadContextPickupsAndCategories();
              }}
              disabled={initialLoading || asking}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Status</span>
            </Button>
          </div>
        </div>

        {/* Advisory Safety Boundary Strip */}
        <div className="mt-4 pt-3.5 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0" />
            <span>
              <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Deterministic Safety Boundary:
              </strong>{' '}
              {isCitizen
                ? 'Advisory AI queries are read-only. Confirmed Citizen AI Pickup Intake requests are validated deterministically and submitted through EcoTrack’s authenticated pickup & Stage 9 automatic dispatch service.'
                : 'AI responses are strictly read-only advisory evaluations and never mutate pickups, Stage 9 dispatch assignments, recycling batches, or EPR credits.'}
            </span>
          </div>
          {statusData?.warning && (
            <span className="text-amber-700 dark:text-amber-300 font-medium shrink-0">
              {statusData.warning}
            </span>
          )}
        </div>
      </div>

      {loadError && (
        <StatusNotice
          variant="error"
          title="AI Workspace Error"
          onDismiss={() => setLoadError(null)}
        >
          {loadError}
        </StatusNotice>
      )}

      {/* =====================================================================
          B. AI SYSTEM OVERVIEW (5 Compact Metric Cards)
          ===================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <Card padding="p-4" className="flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
            <span className="font-medium">Operational Agents</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2">
            <p className="text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {operationalCount}
            </p>
            <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] mt-0.5 truncate">
              General, Validation &amp; Dispatch
            </p>
          </div>
        </Card>

        <Card padding="p-4" className="flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
            <span className="font-medium">Planned Agents</span>
            <Layers className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-2">
            <p className="text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {plannedCount}
            </p>
            <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] mt-0.5 truncate">
              Roadmap Phases 3–7
            </p>
          </div>
        </Card>

        <Card padding="p-4" className="flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
            <span className="font-medium">Current AI Model</span>
            <Cpu className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0" />
          </div>
          <div className="mt-2">
            <p
              className="text-sm font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] truncate"
              title={currentModelName}
            >
              {currentModelName}
            </p>
            <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] mt-0.5 truncate">
              Structured JSON Advisory
            </p>
          </div>
        </Card>

        <Card padding="p-4" className="flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
            <span className="font-medium">AI System Status</span>
            <ShieldCheck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0" />
          </div>
          <div className="mt-2">
            <p className="text-sm font-bold text-[#123F46] dark:text-[#EAF3F3] truncate">
              {isAiConfigured ? 'Operational' : 'Unconfigured'}
            </p>
            <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] mt-0.5 truncate">
              {isAiConfigured ? 'Live Gemini SDK Active' : 'GEMINI_API_KEY Required'}
            </p>
          </div>
        </Card>

        <Card padding="p-4" className="flex flex-col justify-between sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
            <span className="font-medium">Conversation Storage</span>
            <Database className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0" />
          </div>
          <div className="mt-2">
            <p className="text-sm font-bold text-[#123F46] dark:text-[#EAF3F3] truncate">
              {isPersistentStorage ? 'PostgreSQL Persistent' : 'Session Memory'}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#25343A]/65 dark:text-[#A9BEC0] mt-0.5 truncate">
              {historyData.items.length} recent turn(s) loaded
            </p>
          </div>
        </Card>
      </div>

      {/* =====================================================================
          D. WORKSPACE NAVIGATION TABS (Overview | Agent Tools | Ask AI | History)
          ===================================================================== */}
      <div className="border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-3 pb-3">
        <div
          role="tablist"
          aria-label="EcoTrack Intelligence Center sections"
          className="flex flex-wrap items-center gap-2"
        >
          {isCitizen && (
            <button
              type="button"
              role="tab"
              aria-selected={activeWorkspaceTab === 'intake'}
              onClick={() => setActiveWorkspaceTab('intake')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeWorkspaceTab === 'intake'
                  ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                  : 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>AI Pickup Intake</span>
            </button>
          )}

          {hasOperationalTools && (
            <button
              type="button"
              role="tab"
              aria-selected={activeWorkspaceTab === 'tools'}
              onClick={() => setActiveWorkspaceTab('tools')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeWorkspaceTab === 'tools'
                  ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                  : 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE]'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Agent Tools</span>
            </button>
          )}

          {userRole === 'ADMIN' && (
            <button
              type="button"
              role="tab"
              aria-selected={activeWorkspaceTab === 'intelligence'}
              onClick={() => setActiveWorkspaceTab('intelligence')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeWorkspaceTab === 'intelligence'
                  ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                  : 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE]'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Platform Intelligence &amp; Analytics</span>
            </button>
          )}

          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === 'ask'}
            onClick={() => setActiveWorkspaceTab('ask')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
              activeWorkspaceTab === 'ask'
                ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                : 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE]'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Ask AI</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === 'overview'}
            onClick={() => setActiveWorkspaceTab('overview')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
              activeWorkspaceTab === 'overview'
                ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                : 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE]'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Agent Catalog ({allRegisteredAgents.length || 8})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === 'history'}
            onClick={() => setActiveWorkspaceTab('history')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
              activeWorkspaceTab === 'history'
                ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                : 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C] dark:hover:border-[#54D6BE]'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Conversation History ({historyData.items.length})</span>
          </button>
        </div>

        {latestTurn && (
          <div className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] font-mono tabular-nums">
            Latest response: {latestTurn.result?.routing?.executingAgent?.name || 'AI Agent'} (
            {latestTurn.result?.latencyMs ?? '—'} ms)
          </div>
        )}
      </div>

      {/* =====================================================================
          ADMIN PLATFORM INTELLIGENCE & PREDICTIVE ANALYTICS TAB
          ===================================================================== */}
      {userRole === 'ADMIN' && activeWorkspaceTab === 'intelligence' && (
        <PlatformIntelligencePanel
          onAiBriefingGenerated={() => {
            refreshStatusAndHistory();
          }}
        />
      )}

      {/* =====================================================================
          CITIZEN CONVERSATIONAL PICKUP INTAKE TAB
          ===================================================================== */}
      {isCitizen && activeWorkspaceTab === 'intake' && (
        <CitizenAiPickupIntake
          categories={categories}
          isAiConfigured={isAiConfigured}
          onPickupCreated={(res) => {
            loadContextPickupsAndCategories();
            if (typeof onPickupCreated === 'function') {
              onPickupCreated(res);
            }
          }}
          onViewPickupTracking={onViewPickupTracking}
          onHistoryRefresh={refreshStatusAndHistory}
        />
      )}

      {/* Global Error Notice if a tool or chat request failed */}
      {askError && (
        <StatusNotice
          variant="error"
          title={
            askErrorDiagnostics?.category
              ? `AI Request Notice — ${askErrorDiagnostics.category}`
              : 'AI Request Notice'
          }
          onDismiss={() => {
            setAskError(null);
            setAskErrorDiagnostics(null);
          }}
        >
          <div className="space-y-1.5">
            <p>{askError}</p>
            {askErrorDiagnostics && typeof askErrorDiagnostics === 'object' && (
              <div className="text-xs space-y-1 pt-1 border-t border-red-200/60 dark:border-red-800/50">
                <p className="font-mono">
                  Category: {askErrorDiagnostics.category || 'UNKNOWN_PROVIDER_ERROR'}
                  {askErrorDiagnostics.model ? ` · Model: ${askErrorDiagnostics.model}` : ''}
                  {askErrorDiagnostics.providerStatus
                    ? ` · HTTP ${askErrorDiagnostics.providerStatus}`
                    : ''}
                </p>
                {askErrorDiagnostics.suggestedAction && (
                  <p className="font-medium">
                    Recommended Action: {askErrorDiagnostics.suggestedAction}
                  </p>
                )}
              </div>
            )}
          </div>
        </StatusNotice>
      )}

      {/* =====================================================================
          TAB 1: AGENT TOOLS WORKSPACE (Focused Operational Tools + Live Result)
          ===================================================================== */}
      {activeWorkspaceTab === 'tools' && hasOperationalTools && (
        <div className="space-y-6">
          {/* Operational Tool Selector Bar (when user has access to both Validation & Dispatch) */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl p-4">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#087F8C] dark:text-[#54D6BE]">
                Focused Operational Agent Tool
              </p>
              <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
                Select an operational Phase 2 agent to run deterministic + AI advisory evaluations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canUseValidationAgent && (
                <button
                  type="button"
                  onClick={() => setActiveToolAgent('validation-agent')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    activeToolAgent === 'validation-agent'
                      ? 'bg-[#123F46] text-white border-[#123F46] dark:bg-[#54D6BE] dark:text-[#101B20] dark:border-[#54D6BE] font-semibold'
                      : 'bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C]'
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Validation Agent</span>
                </button>
              )}

              {canUseDispatchRecommendation && (
                <button
                  type="button"
                  onClick={() => setActiveToolAgent('dispatch-agent')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    activeToolAgent === 'dispatch-agent'
                      ? 'bg-[#123F46] text-white border-[#123F46] dark:bg-[#54D6BE] dark:text-[#101B20] dark:border-[#54D6BE] font-semibold'
                      : 'bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C] hover:border-[#087F8C]'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Intelligent Dispatch Agent</span>
                </button>
              )}
            </div>
          </div>

          {/* -----------------------------------------------------------------
              FOCUSED TOOL A: VALIDATION AGENT (CITIZEN & ADMIN)
              ----------------------------------------------------------------- */}
          {activeToolAgent === 'validation-agent' && canUseValidationAgent && (
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-[#E2EAE9] dark:border-[#30464C]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488] dark:text-[#54D6BE]">
                    <ClipboardCheck className="w-4 h-4" />
                    <span>Operational · Phase 2 Pickup Validation Agent</span>
                  </div>
                  <h2 className="text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
                    Pickup Request &amp; Multi-Device Pre-Submission Validator
                  </h2>
                  <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                    Validates structured multi-device tags, quantities, weight plausibility, pickup address, preferred date, GPS/service-area readiness, and duplicate anomalies.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setValidationMode('DRAFT_FORM')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      validationMode === 'DRAFT_FORM'
                        ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                        : 'bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C]'
                    }`}
                  >
                    Pre-Validate Pickup Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => setValidationMode('EXISTING_PICKUP')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      validationMode === 'EXISTING_PICKUP'
                        ? 'bg-[#087F8C] text-white border-[#087F8C] dark:bg-[#19A7A0] dark:text-[#0B171B] dark:border-[#19A7A0] font-semibold'
                        : 'bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] border-[#E2EAE9] dark:border-[#30464C]'
                    }`}
                  >
                    Validate Existing Request
                  </button>
                </div>
              </div>

              <form onSubmit={handleRunValidationTool} className="space-y-5">
                {validationMode === 'EXISTING_PICKUP' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="validation-pickup-selector"
                        className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                      >
                        Select Existing Pickup Request{' '}
                        {pickupsLoading ? '(Loading...)' : `(${availablePickups.length} available)`}
                      </label>
                      <select
                        id="validation-pickup-selector"
                        value={selectedValidationPickupCode}
                        onChange={(e) => {
                          setSelectedValidationPickupCode(e.target.value);
                          setValidationRequestCode(e.target.value);
                        }}
                        disabled={asking}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
                      >
                        <option value="">
                          Latest Authorized Pickup Request (Auto-Select)
                        </option>
                        {availablePickups.map((p) => (
                          <option key={p.id || p.requestCode} value={p.requestCode}>
                            {p.requestCode} — {p.status} · Area: {p.serviceArea || 'Not Specified'} ·{' '}
                            {p.preferredPickupDate || 'Date N/A'} · {p.estimatedWeightKg} kg (
                            {p.itemsSummary
                              ? p.itemsSummary.slice(0, 36)
                              : 'Structured Devices'}
                            )
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="validation-request-code"
                        className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                      >
                        Or Enter Request Code Manually
                      </label>
                      <input
                        id="validation-request-code"
                        type="text"
                        value={validationRequestCode}
                        onChange={(e) => setValidationRequestCode(e.target.value)}
                        disabled={asking}
                        placeholder="e.g. REQ-2026-0001 (or leave blank for latest)"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Pre-Submission Draft vs Persisted Pickup Notice */}
                    <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100">
                      <Info className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                      <div>
                        <strong className="font-semibold text-amber-800 dark:text-amber-300">
                          Pre-Submission Draft Mode (In-Memory Only):
                        </strong>{' '}
                        Validating a draft here checks your form inputs before submission and does{' '}
                        <strong className="font-semibold">not</strong> create or update a pickup request in PostgreSQL. To test an actual pickup request in the Admin Dispatch Agent, submit or edit the pickup request via the Citizen Portal (with Service Area such as{' '}
                        <span className="font-mono font-semibold">LPU</span>), or switch to{' '}
                        <strong className="font-semibold">Validate Existing Request</strong>.
                      </div>
                    </div>

                    {/* Structured Multi-Device Tag Input (Part 3.2) */}
                    <div className="p-4 rounded-xl bg-[#F1F8F7]/60 dark:bg-[#16262C]/60 border border-[#E2EAE9] dark:border-[#30464C] space-y-3">
                      <DeviceTagInput
                        id="ai-validation-device-tag-input"
                        label="Electronic Devices & Quantities (Structured Multi-Device Tags)"
                        devices={draftDeviceItems}
                        onChange={(nextDevices) => {
                          setDraftDeviceItems(nextDevices);
                          if (draftFormErrors.deviceItems) {
                            setDraftFormErrors((prev) => ({ ...prev, deviceItems: null }));
                          }
                        }}
                        error={draftFormErrors.deviceItems}
                        required
                      />

                      {/* Readable Summary & Quick Sample Presets */}
                      <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                        <div className="text-[#25343A]/75 dark:text-[#A9BEC0]">
                          <span className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Structured Summary:
                          </span>{' '}
                          {draftDeviceItems.length > 0 ? (
                            <span className="font-mono">
                              {formatDeviceItemsSummary(draftDeviceItems)} ({totalDraftUnits} total unit
                              {totalDraftUnits === 1 ? '' : 's'})
                            </span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-300">
                              No devices added yet
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setDraftDeviceItems([
                                { name: 'Laptop', quantity: 2 },
                                { name: 'Adapter', quantity: 1 },
                                { name: 'Monitor', quantity: 1 },
                              ]);
                              setDraftFormErrors((prev) => ({ ...prev, deviceItems: null }));
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] hover:border-[#087F8C] cursor-pointer"
                          >
                            Reset Standard Sample
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDraftDeviceItems([]);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1B3037] text-[#25343A]/75 dark:text-[#A9BEC0] hover:border-red-400 cursor-pointer"
                          >
                            Clear Devices
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Pickup Address, Preferred Date, Weight & Category (Part 3.3) */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-6">
                        <label
                          htmlFor="draft-pickup-address"
                          className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                        >
                          Pickup Street Address <span className="text-[#087F8C] dark:text-[#54D6BE]">*</span>
                        </label>
                        <div className="relative">
                          <input
                            id="draft-pickup-address"
                            type="text"
                            value={draftPickupAddress}
                            onChange={(e) => {
                              setDraftPickupAddress(e.target.value);
                              if (draftFormErrors.pickupAddress) {
                                setDraftFormErrors((prev) => ({ ...prev, pickupAddress: null }));
                              }
                            }}
                            disabled={asking}
                            placeholder="Enter full street address, landmark, city & PIN (min 10 chars)"
                            className={`w-full px-3.5 py-2.5 text-sm rounded-lg border bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none ${
                              draftFormErrors.pickupAddress
                                ? 'border-red-600 dark:border-red-400'
                                : 'border-[#E2EAE9] dark:border-[#30464C] focus:border-[#087F8C] dark:focus:border-[#54D6BE]'
                            }`}
                          />
                        </div>
                        {draftFormErrors.pickupAddress && (
                          <p className="mt-1 text-xs text-red-700 dark:text-red-400 font-medium">
                            {draftFormErrors.pickupAddress}
                          </p>
                        )}
                      </div>

                      <div className="md:col-span-3">
                        <label
                          htmlFor="draft-preferred-date"
                          className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                        >
                          Preferred Pickup Date <span className="text-[#087F8C] dark:text-[#54D6BE]">*</span>
                        </label>
                        <input
                          id="draft-preferred-date"
                          type="date"
                          value={draftPreferredDate}
                          onChange={(e) => {
                            setDraftPreferredDate(e.target.value);
                            if (draftFormErrors.preferredPickupDate) {
                              setDraftFormErrors((prev) => ({
                                ...prev,
                                preferredPickupDate: null,
                              }));
                            }
                          }}
                          disabled={asking}
                          className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none ${
                            draftFormErrors.preferredPickupDate
                              ? 'border-red-600 dark:border-red-400'
                              : 'border-[#E2EAE9] dark:border-[#30464C] focus:border-[#087F8C] dark:focus:border-[#54D6BE]'
                          }`}
                        />
                        {draftFormErrors.preferredPickupDate && (
                          <p className="mt-1 text-xs text-red-700 dark:text-red-400 font-medium">
                            {draftFormErrors.preferredPickupDate}
                          </p>
                        )}
                      </div>

                      <div className="md:col-span-3">
                        <label
                          htmlFor="draft-estimated-weight"
                          className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                        >
                          Estimated Weight (kg) <span className="text-[#087F8C] dark:text-[#54D6BE]">*</span>
                        </label>
                        <input
                          id="draft-estimated-weight"
                          type="number"
                          step="0.1"
                          min="0"
                          max="5000"
                          value={draftEstimatedWeightKg}
                          onChange={(e) => {
                            setDraftEstimatedWeightKg(e.target.value);
                            if (draftFormErrors.estimatedWeightKg) {
                              setDraftFormErrors((prev) => ({
                                ...prev,
                                estimatedWeightKg: null,
                              }));
                            }
                          }}
                          disabled={asking}
                          placeholder="e.g. 4.5"
                          className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none ${
                            draftFormErrors.estimatedWeightKg
                              ? 'border-red-600 dark:border-red-400'
                              : 'border-[#E2EAE9] dark:border-[#30464C] focus:border-[#087F8C] dark:focus:border-[#54D6BE]'
                          }`}
                        />
                        {draftFormErrors.estimatedWeightKg && (
                          <p className="mt-1 text-xs text-red-700 dark:text-red-400 font-medium">
                            {draftFormErrors.estimatedWeightKg}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Service Area, Category & Optional GPS Coordinates (Part 3.4) */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
                      <div className="md:col-span-4">
                        <label
                          htmlFor="draft-category-select"
                          className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                        >
                          E-Waste Category
                        </label>
                        <select
                          id="draft-category-select"
                          value={draftCategoryName}
                          onChange={(e) => setDraftCategoryName(e.target.value)}
                          disabled={asking}
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C]"
                        >
                          {categories.length > 0 ? (
                            categories.map((c) => (
                              <option key={c.id || c.name} value={c.name}>
                                {c.name}
                              </option>
                            ))
                          ) : (
                            <>
                              <option value="IT & Telecom Equipment">IT &amp; Telecom Equipment</option>
                              <option value="Consumer Electronics">Consumer Electronics</option>
                              <option value="Large Household Appliances">Large Household Appliances</option>
                              <option value="Batteries & Accessories">Batteries &amp; Accessories</option>
                            </>
                          )}
                        </select>
                      </div>

                      <div className="md:col-span-4">
                        <label
                          htmlFor="draft-service-area"
                          className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                        >
                          Service Area (Dispatch Fallback)
                        </label>
                        <input
                          id="draft-service-area"
                          type="text"
                          value={draftServiceArea}
                          onChange={(e) => setDraftServiceArea(e.target.value)}
                          disabled={asking}
                          placeholder="e.g. LPU or Bengaluru South"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C]"
                        />
                      </div>

                      <div className="md:col-span-4">
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="draft-gps-lat"
                            className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3]"
                          >
                            Optional GPS Coordinates
                          </label>
                          <button
                            type="button"
                            onClick={handleUseCurrentGps}
                            disabled={locatingGps || asking}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#087F8C] dark:text-[#54D6BE] hover:underline cursor-pointer"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>{locatingGps ? 'Locating...' : 'Use Current GPS'}</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            id="draft-gps-lat"
                            type="text"
                            value={draftLatitude}
                            onChange={(e) => setDraftLatitude(e.target.value)}
                            disabled={asking}
                            placeholder="Lat (e.g. 12.9352)"
                            className="w-full px-2.5 py-2.5 text-xs font-mono tabular-nums rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3]"
                          />
                          <input
                            id="draft-gps-lng"
                            type="text"
                            value={draftLongitude}
                            onChange={(e) => setDraftLongitude(e.target.value)}
                            disabled={asking}
                            placeholder="Lng (e.g. 77.6245)"
                            className="w-full px-2.5 py-2.5 text-xs font-mono tabular-nums rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* GPS & Service Area Explanation Banner (Part 3.4) */}
                    <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] flex items-start gap-2.5 text-xs text-[#25343A]/85 dark:text-[#A9BEC0]">
                      <Info className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                          Geographic Dispatch &amp; Service-Area Fallback Policy
                        </p>
                        <p>
                          Stage 9 automatic dispatch uses GPS coordinates (Haversine distance within partner service radius) as primary matching and falls back to a valid{' '}
                          <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Service Area
                          </strong>{' '}
                          match when GPS coordinates are omitted. Omitting GPS coordinates never marks a pickup request INVALID when service-area fallback is supported.
                        </p>
                        {gpsNotice && (
                          <p className="text-[#087F8C] dark:text-[#54D6BE] font-medium pt-0.5">
                            {gpsNotice}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <span className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Advisory evaluation only — does not submit, approve, reject, or modify pickup records.
                  </span>
                  <Button type="submit" variant="primary" size="sm" disabled={asking}>
                    {asking ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Running Validation Agent...</span>
                      </>
                    ) : (
                      <>
                        <ClipboardCheck className="w-4 h-4" />
                        <span>
                          {validationMode === 'DRAFT_FORM'
                            ? 'Validate Pickup Draft'
                            : 'Validate Pickup Request'}
                        </span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {/* -----------------------------------------------------------------
              FOCUSED TOOL B: INTELLIGENT DISPATCH AGENT (ADMIN)
              ----------------------------------------------------------------- */}
          {activeToolAgent === 'dispatch-agent' && canUseDispatchRecommendation && (
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-[#E2EAE9] dark:border-[#30464C]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488] dark:text-[#54D6BE]">
                    <Truck className="w-4 h-4" />
                    <span>Operational · Phase 2 Intelligent Dispatch Agent</span>
                  </div>
                  <h2 className="text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
                    Admin Dispatch Recommendation &amp; Partner Fleet Analyzer
                  </h2>
                  <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                    Evaluates real collection partner availability, deterministic Haversine distance, service radius limits, and active workload capacity against Stage 9 rules.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md border border-[#087F8C]/30 dark:border-[#54D6BE]/30 bg-[#F1F8F7] dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#54D6BE] shrink-0">
                  AI Recommendation — Not an Actual Assignment
                </span>
              </div>

              <form onSubmit={handleRunDispatchTool} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="dispatch-pickup-selector"
                      className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                    >
                      Select Pickup Request to Analyze{' '}
                      {pickupsLoading ? '(Loading...)' : `(${availablePickups.length} loaded)`}
                    </label>
                    <select
                      id="dispatch-pickup-selector"
                      value={selectedDispatchPickupCode}
                      onChange={(e) => {
                        setSelectedDispatchPickupCode(e.target.value);
                        setDispatchRequestCode(e.target.value);
                      }}
                      disabled={asking}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C]"
                    >
                      <option value="">
                        Latest Active / Unrecycled Pickup Request (Auto-Select)
                      </option>
                      {availablePickups.map((p) => (
                        <option key={p.id || p.requestCode} value={p.requestCode}>
                          {p.requestCode} — {p.status} · Area: {p.serviceArea || 'Not Specified'} ·{' '}
                          {p.preferredPickupDate || 'Date N/A'} ·{' '}
                          {p.pickupAddress ? p.pickupAddress.slice(0, 32) : 'Address N/A'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="dispatch-request-code"
                      className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                    >
                      Or Enter Request Code Manually
                    </label>
                    <input
                      id="dispatch-request-code"
                      type="text"
                      value={dispatchRequestCode}
                      onChange={(e) => setDispatchRequestCode(e.target.value)}
                      disabled={asking}
                      placeholder="e.g. REQ-2026-0001 (or leave empty for latest)"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C]"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <span className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Stage 9 dispatch engine remains authoritative. No database assignment records are created or modified.
                  </span>
                  <Button type="submit" variant="primary" size="sm" disabled={asking}>
                    {asking ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Analyzing Partner Fleet...</span>
                      </>
                    ) : (
                      <>
                        <Truck className="w-4 h-4" />
                        <span>Analyze Dispatch</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 2: ASK AI CONVERSATION WORKSPACE
          ===================================================================== */}
      {activeWorkspaceTab === 'ask' && (
        <Card className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-[#E2EAE9] dark:border-[#30464C]">
            <div>
              <h2 className="text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
                Ask EcoTrack AI Orchestrator
              </h2>
              <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                Natural-language queries automatically route to the Validation Agent, Intelligent Dispatch Agent, or General Assistant based on your question and role ({userRole}).
              </p>
            </div>
          </div>

          {/* Suggested Questions */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Suggested Questions for {userRole}
            </p>
            <div className="flex flex-wrap gap-2">
              {suggestedQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking}
                  onClick={() => {
                    setPromptInput(q);
                    handleAskSubmit(null, q);
                  }}
                  className="text-left text-xs px-3 py-1.5 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] hover:border-[#087F8C] dark:hover:border-[#54D6BE] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Chat Form */}
          <form onSubmit={(e) => handleAskSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="ai-agent-selector"
                  className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                >
                  Target Operational Agent Routing
                </label>
                <select
                  id="ai-agent-selector"
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                  disabled={asking}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C]"
                >
                  <option value="">
                    Auto-Route via Central Orchestrator (Recommended)
                  </option>
                  {operationalAccessibleAgents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name} — Operational (Phase {agent.phase})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="ai-prompt-input"
                className="block text-xs font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
              >
                Your Question
              </label>
              <textarea
                id="ai-prompt-input"
                rows={3}
                maxLength={1500}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                disabled={asking}
                placeholder="Ask to validate a pickup request, check structured device lists, evaluate collection partner dispatch eligibility, or explain EcoTrack workflows..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] focus:outline-none focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
              />
              <div className="flex items-center justify-between text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] mt-1">
                <span>Read-only advisory responses · Authenticated role: {userRole}</span>
                <span className="font-mono tabular-nums">{promptInput.length}/1500</span>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={asking || promptInput.trim().length < 2}
              >
                {asking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating Advisory Response...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Send Question</span>
                  </>
                )}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* =====================================================================
          SHARED LIVE AI RESPONSE, VALIDATION ASSESSMENT & DISPATCH RECOMMENDATION
          (Displayed in 'tools' and 'ask' tabs whenever a turn has been executed)
          ===================================================================== */}
      {(activeWorkspaceTab === 'tools' || activeWorkspaceTab === 'ask') &&
        latestTurn &&
        latestTurn.result && (
          <div className="space-y-6">
            {/* ---------------------------------------------------------------
                PART 3.5: VALIDATION ASSESSMENT CARD REDESIGN
                --------------------------------------------------------------- */}
            {activeValidationReport && (
              <Card className="p-5 sm:p-6 space-y-5">
                {(() => {
                  const statusCfg = getValidationStatusConfig(
                    activeValidationReport.validationStatus
                  );
                  const StatusIcon = statusCfg.icon;
                  const evaluatedDevices =
                    activeValidationReport.evaluatedPickup?.normalizedDevices ||
                    activeValidationReport.evaluatedPickup?.devices ||
                    [];
                  const passedChecks = Array.isArray(activeValidationReport.passedChecks)
                    ? activeValidationReport.passedChecks
                    : [];
                  const warnings = Array.isArray(activeValidationReport.warnings)
                    ? activeValidationReport.warnings
                    : [];
                  const errors = Array.isArray(activeValidationReport.errors)
                    ? activeValidationReport.errors
                    : [];
                  const recommendedCorrections = Array.isArray(
                    activeValidationReport.recommendedCorrections
                  )
                    ? activeValidationReport.recommendedCorrections
                    : [];

                  return (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#E2EAE9] dark:border-[#30464C]">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#087F8C] dark:text-[#54D6BE]">
                            <ClipboardCheck className="w-4 h-4" />
                            <span>Validation Agent Structured Assessment</span>
                          </div>
                          <h3 className="text-base sm:text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
                            Target:{' '}
                            <span className="font-mono">
                              {activeValidationReport.evaluatedPickup?.requestCode ||
                                'Pickup Evaluation'}
                            </span>
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md border text-xs font-bold ${statusCfg.badgeClasses}`}
                          >
                            <StatusIcon className={`w-3.5 h-3.5 ${statusCfg.iconColor}`} />
                            <span>Status: {statusCfg.label}</span>
                          </span>
                          <span className="px-3 py-1 rounded-md border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#16262C] text-xs font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Advisory Only · Non-Binding
                          </span>
                        </div>
                      </div>

                      {/* Top Summary Metric Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="p-4 rounded-xl bg-[#F1F8F7]/60 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
                          <p className="text-xs font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                            Advisory Validation Score
                          </p>
                          <p className="text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] mt-1">
                            {activeValidationReport.validationScore !== null &&
                            activeValidationReport.validationScore !== undefined
                              ? `${activeValidationReport.validationScore} / 100`
                              : 'N/A'}
                          </p>
                          <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] mt-1">
                            Advisory AI score — not an official approval or rejection.
                          </p>
                        </div>

                        <div className="p-4 rounded-xl bg-[#F1F8F7]/60 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
                          <p className="text-xs font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                            Confidence Level
                          </p>
                          <p className="text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] mt-1">
                            {activeValidationReport.confidenceLevel || 'HIGH'}
                          </p>
                          <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] mt-1">
                            Record Type:{' '}
                            <span className="font-mono">
                              {activeValidationReport.evaluatedPickup?.recordType || 'STRUCTURED'}
                            </span>
                          </p>
                        </div>

                        <div className="p-4 rounded-xl bg-[#F1F8F7]/60 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C]">
                          <p className="text-xs font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                            Evaluated Device Totals
                          </p>
                          <p className="text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] mt-1">
                            {activeValidationReport.evaluatedPickup?.deviceCount ??
                              evaluatedDevices.length}{' '}
                            device(s) ·{' '}
                            {activeValidationReport.evaluatedPickup?.totalUnits ?? 0}x units
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-[#25343A]/70 dark:text-[#A9BEC0] mt-1">
                            Est. Weight:{' '}
                            {activeValidationReport.evaluatedPickup?.estimatedWeightKg !== null &&
                            activeValidationReport.evaluatedPickup?.estimatedWeightKg !== undefined
                              ? `${activeValidationReport.evaluatedPickup.estimatedWeightKg} kg`
                              : 'UNKNOWN'}{' '}
                            · Date:{' '}
                            {activeValidationReport.evaluatedPickup?.preferredPickupDate ||
                              'UNKNOWN'}
                          </p>
                        </div>
                      </div>

                      {/* Evaluated Devices Chips */}
                      <div className="p-4 rounded-xl bg-white dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Evaluated Electronic Devices
                          </p>
                          <span className="text-xs font-mono tabular-nums text-[#25343A]/70 dark:text-[#A9BEC0]">
                            Service Area:{' '}
                            {activeValidationReport.evaluatedPickup?.serviceArea || 'UNKNOWN'} ·
                            GPS:{' '}
                            {activeValidationReport.evaluatedPickup?.coordinatesPresent
                              ? 'Attached'
                              : 'Not Provided'}
                          </span>
                        </div>
                        {evaluatedDevices.length > 0 ? (
                          <DeviceTagList
                            deviceItems={evaluatedDevices}
                            itemsSummary={activeValidationReport.evaluatedPickup?.itemsSummary}
                          />
                        ) : (
                          <p className="text-xs text-red-700 dark:text-red-400">
                            No valid electronic devices were detected on this request.
                          </p>
                        )}
                      </div>

                      {/* Passed Checks (Green), Warnings (Amber), Errors (Red) */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        {/* Passed Checks (Green) */}
                        <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60 space-y-2">
                          <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Passed Checks ({passedChecks.length})</span>
                          </div>
                          {passedChecks.length > 0 ? (
                            <ul className="list-disc list-inside space-y-1.5 text-emerald-950/90 dark:text-emerald-100/90 leading-relaxed">
                              {passedChecks.map((chk, idx) => (
                                <li key={idx}>{chk}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-emerald-800/75 dark:text-emerald-300/75">
                              No checks passed yet.
                            </p>
                          )}
                        </div>

                        {/* Warnings (Amber) */}
                        <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 space-y-2">
                          <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>Warnings ({warnings.length})</span>
                          </div>
                          {warnings.length > 0 ? (
                            <ul className="list-disc list-inside space-y-1.5 text-amber-950/90 dark:text-amber-100/90 leading-relaxed">
                              {warnings.map((w, idx) => (
                                <li key={idx}>{w}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-amber-800/75 dark:text-amber-300/75">
                              No warnings detected.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Errors (Red) */}
                      {errors.length > 0 && (
                        <div className="p-4 rounded-xl bg-red-50/80 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 space-y-2 text-xs">
                          <div className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-300">
                            <XCircle className="w-4 h-4 shrink-0" />
                            <span>Validation Errors ({errors.length})</span>
                          </div>
                          <ul className="list-disc list-inside space-y-1.5 text-red-950/90 dark:text-red-100/90 leading-relaxed">
                            {errors.map((errItem, idx) => (
                              <li key={idx}>{errItem}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Recommended Corrections */}
                      {recommendedCorrections.length > 0 && (
                        <div className="p-4 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-2 text-xs">
                          <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Recommended Corrections ({recommendedCorrections.length})
                          </p>
                          <ul className="list-disc list-inside space-y-1.5 text-[#25343A]/90 dark:text-[#A9BEC0] leading-relaxed">
                            {recommendedCorrections.map((rec, idx) => (
                              <li key={idx}>{rec}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Missing / Unknown Information (Grey — Part 3.1 & 3.5 Fix) */}
                      <div className="p-3.5 rounded-xl bg-neutral-100/80 dark:bg-[#142227] border border-neutral-200 dark:border-[#2A3F45] text-xs space-y-1.5">
                        <p className="font-semibold text-neutral-700 dark:text-[#A9BEC0]">
                          Missing / Unknown Information
                        </p>
                        {normalizedMissingFields.length > 0 ? (
                          <div className="flex flex-wrap gap-2">
                            {normalizedMissingFields.map((fieldItem, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center px-2.5 py-1 rounded-md bg-white dark:bg-[#1B3037] border border-neutral-300 dark:border-[#30464C] font-mono text-[11px] text-neutral-700 dark:text-[#EAF3F3]"
                              >
                                {fieldItem}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-neutral-600 dark:text-[#A9BEC0]">
                            No missing or unknown fields detected.
                          </p>
                        )}
                      </div>
                    </>
                  );
                })()}
              </Card>
            )}

            {/* ---------------------------------------------------------------
                PART 4: DISPATCH AGENT UX REDESIGN
                --------------------------------------------------------------- */}
            {activeDispatchRecommendation && (
              <Card className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#E2EAE9] dark:border-[#30464C]">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#087F8C] dark:text-[#54D6BE]">
                      <Truck className="w-4 h-4" />
                      <span>Intelligent Dispatch Agent Evaluation</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
                      {activeDispatchRecommendation.advisoryBanner ||
                        'AI Recommendation — Not an Actual Assignment'}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-3 py-1 rounded-md border text-xs font-mono font-bold ${
                        activeDispatchRecommendation.eligibilityResult ===
                        'ELIGIBLE_PARTNER_FOUND'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                      }`}
                    >
                      {activeDispatchRecommendation.eligibilityResult}
                    </span>
                    <span className="px-2.5 py-1 rounded-md border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#16262C] text-xs font-mono text-[#123F46] dark:text-[#EAF3F3]">
                      Confidence: {activeDispatchRecommendation.confidenceLevel || 'HIGH'}
                    </span>
                  </div>
                </div>

                {/* Target Pickup Context Strip */}
                {activeDispatchRecommendation.targetPickup && (
                  <div className="p-3.5 rounded-xl bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        Target Pickup Request:{' '}
                        <span className="font-mono">
                          {activeDispatchRecommendation.targetPickup.requestCode}
                        </span>{' '}
                        <span className="text-[#25343A]/70 dark:text-[#A9BEC0] font-normal">
                          ({activeDispatchRecommendation.targetPickup.pickupAddress || 'Address N/A'})
                        </span>
                      </p>
                      <p className="text-[#25343A]/75 dark:text-[#A9BEC0] font-mono tabular-nums">
                        Service Area:{' '}
                        {activeDispatchRecommendation.targetPickup.serviceArea || 'Not Specified'} ·{' '}
                        Preferred Date:{' '}
                        {activeDispatchRecommendation.targetPickup.preferredPickupDate || 'Not Specified'} ·{' '}
                        GPS:{' '}
                        {activeDispatchRecommendation.targetPickup.pickupLatitude !== null &&
                        activeDispatchRecommendation.targetPickup.pickupLongitude !== null
                          ? `${activeDispatchRecommendation.targetPickup.pickupLatitude}, ${activeDispatchRecommendation.targetPickup.pickupLongitude}`
                          : 'Not Provided (UNKNOWN)'}
                      </p>
                    </div>
                    <div className="font-mono text-xs text-[#123F46] dark:text-[#EAF3F3] shrink-0">
                      Status: {activeDispatchRecommendation.targetPickup.status} · Assigned:{' '}
                      {activeDispatchRecommendation.targetPickup.existingAssignedPartnerName ||
                        'Unassigned'}
                    </div>
                  </div>
                )}

                {/* Visually Prominent Recommended Partner Card */}
                <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#16262C] border-2 border-[#087F8C] dark:border-[#54D6BE] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#087F8C] dark:text-[#54D6BE]">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Recommended Collection Partner (Advisory)</span>
                      </span>
                      <h4 className="text-lg font-bold text-[#123F46] dark:text-[#EAF3F3]">
                        {activeDispatchRecommendation.recommendedPartnerName ||
                          'No Eligible Collection Partner Found'}
                      </h4>
                      <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                        AI Recommendation — Not an Actual Assignment. Stage 9 dispatch engine remains authoritative.
                      </p>
                    </div>

                    {activeDispatchRecommendation.recommendedPartner && (
                      <div className="grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums shrink-0">
                        <div className="p-2.5 rounded-lg bg-[#F1F8F7] dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C]">
                          <p className="text-[10px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                            Est. Distance
                          </p>
                          <p className="font-bold text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                            {activeDispatchRecommendation.estimatedDistanceKm !== null &&
                            activeDispatchRecommendation.estimatedDistanceKm !== undefined
                              ? `${Number(activeDispatchRecommendation.estimatedDistanceKm).toFixed(2)} km`
                              : 'Area Match'}
                          </p>
                        </div>

                        <div className="p-2.5 rounded-lg bg-[#F1F8F7] dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C]">
                          <p className="text-[10px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                            Active Workload
                          </p>
                          <p className="font-bold text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                            {activeDispatchRecommendation.currentActiveWorkload} /{' '}
                            {activeDispatchRecommendation.maximumJobCapacity} jobs
                          </p>
                        </div>

                        <div className="p-2.5 rounded-lg bg-[#F1F8F7] dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C]">
                          <p className="text-[10px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                            Dispatch Score
                          </p>
                          <p className="font-bold text-[#087F8C] dark:text-[#54D6BE] mt-0.5">
                            {activeDispatchRecommendation.recommendedPartner.dispatchScore} / 100
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {Array.isArray(activeDispatchRecommendation.reasonsForRecommendation) &&
                    activeDispatchRecommendation.reasonsForRecommendation.length > 0 && (
                      <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-1.5 text-xs">
                        <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          Deterministic Recommendation Basis
                        </p>
                        <ul className="list-disc list-inside space-y-1 text-[#25343A]/90 dark:text-[#A9BEC0]">
                          {activeDispatchRecommendation.reasonsForRecommendation.map(
                            (reason, idx) => (
                              <li key={idx}>{reason}</li>
                            )
                          )}
                        </ul>
                      </div>
                    )}
                </div>

                {/* Alternative Eligible Partners Comparison Table / Cards */}
                {Array.isArray(activeDispatchRecommendation.alternativeEligiblePartners) &&
                  activeDispatchRecommendation.alternativeEligiblePartners.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#123F46] dark:text-[#EAF3F3]">
                        Alternative Eligible Partners (
                        {activeDispatchRecommendation.alternativeEligiblePartners.length})
                      </h4>
                      <div className="overflow-x-auto rounded-xl border border-[#E2EAE9] dark:border-[#30464C]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#F1F8F7] dark:bg-[#16262C] border-b border-[#E2EAE9] dark:border-[#30464C] text-[#123F46] dark:text-[#EAF3F3]">
                              <th className="py-2.5 px-3 font-semibold">Rank &amp; Partner</th>
                              <th className="py-2.5 px-3 font-semibold">Availability</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Distance / Match</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Workload</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Advisory Score</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C]">
                            {activeDispatchRecommendation.alternativeEligiblePartners.map(
                              (alt) => (
                                <tr
                                  key={alt.partnerId}
                                  className="hover:bg-[#F1F8F7]/40 dark:hover:bg-[#16262C]/50"
                                >
                                  <td className="py-2.5 px-3">
                                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                                      #{alt.rank} {alt.partnerName}
                                    </p>
                                    <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                                      {alt.serviceArea || 'Configured Area'} (Radius:{' '}
                                      {alt.serviceRadiusKm} km)
                                    </p>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono">
                                    <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                      {alt.availabilityStatus}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                                    {alt.estimatedDistanceKm !== null &&
                                    alt.estimatedDistanceKm !== undefined
                                      ? `${Number(alt.estimatedDistanceKm).toFixed(2)} km`
                                      : 'Service-Area Match'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                                    {alt.currentActiveWorkload} / {alt.maximumJobCapacity} jobs
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#087F8C] dark:text-[#54D6BE]">
                                    {alt.dispatchScore} / 100
                                  </td>
                                </tr>
                              )
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                {/* Ineligible Partners */}
                {Array.isArray(activeDispatchRecommendation.ineligiblePartners) &&
                  activeDispatchRecommendation.ineligiblePartners.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#123F46] dark:text-[#EAF3F3]">
                        Ineligible Partners (
                        {activeDispatchRecommendation.ineligiblePartners.length})
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {activeDispatchRecommendation.ineligiblePartners.map((inel) => (
                          <div
                            key={inel.partnerId}
                            className="p-3.5 rounded-xl bg-[#F1F8F7]/50 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                                {inel.partnerName}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0]">
                                {inel.availabilityStatus} ·{' '}
                                {inel.estimatedDistanceKm !== null &&
                                inel.estimatedDistanceKm !== undefined
                                  ? `${Number(inel.estimatedDistanceKm).toFixed(2)} km`
                                  : 'GPS Unavailable'}{' '}
                                · {inel.currentActiveWorkload}/{inel.maximumJobCapacity} jobs
                              </span>
                            </div>
                            <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300">
                              {(Array.isArray(inel.ineligibilityReasons)
                                ? inel.ineligibilityReasons
                                : Array.isArray(inel.reasons)
                                  ? inel.reasons
                                  : []
                              ).map((r, idx) => (
                                <li key={idx}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {/* Missing Location Information Notice */}
                {Array.isArray(activeDispatchRecommendation.missingData) &&
                  activeDispatchRecommendation.missingData.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 space-y-1 text-xs">
                      <p className="font-semibold text-amber-800 dark:text-amber-300">
                        Missing Location / Telemetry Information
                      </p>
                      <ul className="list-disc list-inside space-y-1 text-amber-950/90 dark:text-amber-100/90">
                        {activeDispatchRecommendation.missingData.map((m, idx) => (
                          <li key={idx}>{m}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </Card>
            )}

            {/* ---------------------------------------------------------------
                D3. LIVE LOGISTICS AGENT — JOURNEY TELEMETRY & DELAY EVALUATION CARD
                --------------------------------------------------------------- */}
            {activeLogisticsAnalysis && (
              <Card className="p-5 sm:p-6 space-y-5 border-2 border-[#087F8C]/25 dark:border-[#54D6BE]/25">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-[#087F8C]/10 dark:bg-[#54D6BE]/10 text-[#087F8C] dark:text-[#54D6BE]">
                      <Navigation className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                        Live Logistics Agent — Journey Telemetry & Risk Analysis
                      </h3>
                      <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                        {activeLogisticsAnalysis.requestCode
                          ? `Pickup ${activeLogisticsAnalysis.requestCode}`
                          : 'Autonomous Logistics Journey Evaluation'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        activeLogisticsAnalysis.riskLevel === 'HIGH'
                          ? 'danger'
                          : activeLogisticsAnalysis.riskLevel === 'MEDIUM'
                            ? 'warning'
                            : activeLogisticsAnalysis.riskLevel === 'LOW'
                              ? 'success'
                              : 'neutral'
                      }
                    >
                      Risk: {activeLogisticsAnalysis.riskLevel || 'UNKNOWN'}
                    </Badge>
                    <Badge
                      variant={
                        activeLogisticsAnalysis.humanInterventionRequired ? 'warning' : 'teal'
                      }
                    >
                      {activeLogisticsAnalysis.humanInterventionRequired
                        ? 'Human Action Recommended'
                        : 'On Track'}
                    </Badge>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#EEF3F2]/70 dark:bg-[#162327] border border-[#DCE5E4] dark:border-[#2B4046]">
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1">
                      Current Journey Stage
                    </p>
                    <p className="text-[#25343A] dark:text-[#C5D5D7] font-mono">
                      {activeLogisticsAnalysis.currentJourneyStatus || 'UNKNOWN'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#EEF3F2]/70 dark:bg-[#162327] border border-[#DCE5E4] dark:border-[#2B4046]">
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1">
                      Potential Issue / Alert
                    </p>
                    <p className="text-[#25343A] dark:text-[#C5D5D7]">
                      {activeLogisticsAnalysis.potentialIssue || 'None detected'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#EEF3F2]/70 dark:bg-[#162327] border border-[#DCE5E4] dark:border-[#2B4046]">
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1">
                      Recommended Action
                    </p>
                    <p className="text-[#25343A] dark:text-[#C5D5D7]">
                      {activeLogisticsAnalysis.recommendedAction || 'Monitor journey progression'}
                    </p>
                  </div>
                </div>

                {activeLogisticsAnalysis.locationTelemetry && (
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 border border-teal-200 dark:border-teal-800/50 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-teal-900 dark:text-teal-200">
                      GPS Telemetry State:{' '}
                      <span className="font-mono">
                        {activeLogisticsAnalysis.locationTelemetry.trackingState || 'UNAVAILABLE'}
                      </span>
                    </span>
                    {activeLogisticsAnalysis.locationTelemetry.routeEstimate && (
                      <span className="font-mono text-teal-800 dark:text-teal-300">
                        Distance:{' '}
                        {activeLogisticsAnalysis.locationTelemetry.routeEstimate.distanceKm} km · Est.
                        Window:{' '}
                        {
                          activeLogisticsAnalysis.locationTelemetry.routeEstimate
                            .estimatedMinutesMin
                        }
                        –
                        {
                          activeLogisticsAnalysis.locationTelemetry.routeEstimate
                            .estimatedMinutesMax
                        }{' '}
                        min
                      </span>
                    )}
                  </div>
                )}

                {Array.isArray(activeLogisticsAnalysis.observedEvents) &&
                  activeLogisticsAnalysis.observedEvents.length > 0 && (
                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        Observed Logistics Milestones
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeLogisticsAnalysis.observedEvents.map((ev, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-md bg-[#EEF3F2] dark:bg-[#162327] border border-[#DCE5E4] dark:border-[#2B4046] font-mono text-[11px] text-[#123F46] dark:text-[#EAF3F3]"
                          >
                            {typeof ev === 'string' ? ev : ev.eventType || ev.label || 'EVENT'}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
              </Card>
            )}

            {/* ---------------------------------------------------------------
                PHASE 3–5 STRUCTURED AGENT REPORT CARDS
                --------------------------------------------------------------- */}
            {activeVerificationReport && (
              <VerificationAgentReportCard report={activeVerificationReport} />
            )}
            {activeRecyclingReport && (
              <RecyclingAgentReportCard report={activeRecyclingReport} />
            )}
            {activeEprComplianceReport && (
              <EprComplianceAgentReportCard report={activeEprComplianceReport} />
            )}

            {/* ---------------------------------------------------------------
                E. CONVERSATION WORKSPACE — AI NARRATIVE RESPONSE CARD
                --------------------------------------------------------------- */}
            <Card className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
                  <span className="text-sm font-bold text-[#123F46] dark:text-[#EAF3F3]">
                    AI Advisory Narrative Explanation
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#25343A]/70 dark:text-[#A9BEC0] font-mono tabular-nums">
                  <span>
                    Agent: {latestTurn.result.routing?.executingAgent?.name || 'General Assistant'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Model: {latestTurn.result.model}</span>
                  <span aria-hidden="true">·</span>
                  <span>{latestTurn.result.latencyMs} ms</span>
                </div>
              </div>

              {latestTurn.result.routing?.requestedPlannedAgent && (
                <div className="p-3.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-100">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">
                    Planned Specialized Agent Roadmap Notice
                  </p>
                  <p className="mt-0.5">{latestTurn.result.routing.reason}</p>
                </div>
              )}

              <div className="space-y-1">
                <p className="text-xs font-medium text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Evaluated Prompt
                </p>
                <p className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  {latestTurn.prompt}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Response
                </p>
                <div className="text-sm text-[#25343A] dark:text-[#EAF3F3] whitespace-pre-line leading-relaxed">
                  {latestTurn.result.response?.answer}
                </div>
              </div>

              {Array.isArray(latestTurn.result.response?.keyPoints) &&
                latestTurn.result.response.keyPoints.length > 0 && (
                  <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-1.5">
                    <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Key Operational Takeaways
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-xs text-[#25343A]/85 dark:text-[#A9BEC0]">
                      {latestTurn.result.response.keyPoints.map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

              {Array.isArray(latestTurn.result.response?.suggestedFollowUps) &&
                latestTurn.result.response.suggestedFollowUps.length > 0 && (
                  <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-2">
                    <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Suggested Follow-Up Questions
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {latestTurn.result.response.suggestedFollowUps.map((fq, idx) => (
                        <button
                          key={idx}
                          type="button"
                          disabled={asking}
                          onClick={() => {
                            setActiveWorkspaceTab('ask');
                            setPromptInput(fq);
                            handleAskSubmit(null, fq);
                          }}
                          className="text-left text-xs px-3 py-1.5 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] hover:border-[#087F8C] dark:hover:border-[#54D6BE] transition-colors cursor-pointer"
                        >
                          {fq}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                <span>
                  {latestTurn.result.response?.disclaimer ||
                    'AI-generated advisory response. All operational actions require authenticated EcoTrack workflows.'}
                </span>
                <span className="font-mono tabular-nums">
                  {formatTimestamp(latestTurn.result.createdAt)}
                </span>
              </div>
            </Card>
          </div>
        )}

      {/* =====================================================================
          TAB 3: C. AGENT WORKSPACE (3 Operational Agents + 5 Planned Agents)
          ===================================================================== */}
      {activeWorkspaceTab === 'overview' && (
        <div className="space-y-6">
          {/* Section 1: Operational Agents (3) */}
          <div className="space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                  Operational AI Agents ({operationalCount})
                </h2>
                <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                  Active Phase 1 &amp; Phase 2 agents with live deterministic context providers and structured Gemini synthesis.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {allRegisteredAgents
                .filter((a) => a.operationalStatus === 'OPERATIONAL' && a.enabled)
                .map((agent) => {
                  const IconComp = AGENT_ICON_MAP[agent.id] || Bot;
                  const canAccess = Boolean(agent.accessibleToCurrentRole);

                  return (
                    <Card
                      key={agent.id}
                      className="p-5 flex flex-col justify-between space-y-4 border-[#087F8C]/40 dark:border-[#54D6BE]/40"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Operational · Phase {agent.phase}</span>
                          </span>
                          <span className="text-[11px] font-mono text-[#25343A]/65 dark:text-[#A9BEC0]">
                            {agent.category}
                          </span>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="p-2.5 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-[#087F8C] dark:text-[#54D6BE] shrink-0">
                            <IconComp className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                              {agent.name}
                            </h3>
                            <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] mt-1 leading-relaxed">
                              {agent.description}
                            </p>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-1.5">
                          <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Main Capabilities
                          </p>
                          <ul className="list-disc list-inside space-y-1 text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
                            {(agent.capabilities || []).map((cap, idx) => (
                              <li key={idx}>{cap}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[11px] font-mono text-[#25343A]/70 dark:text-[#A9BEC0]">
                          Roles: {(agent.allowedRoles || []).join(', ')}
                        </span>

                        {canAccess ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (agent.id === 'validation-agent' && canUseValidationAgent) {
                                setActiveToolAgent('validation-agent');
                                setActiveWorkspaceTab('tools');
                              } else if (
                                agent.id === 'dispatch-agent' &&
                                canUseDispatchRecommendation
                              ) {
                                setActiveToolAgent('dispatch-agent');
                                setActiveWorkspaceTab('tools');
                              } else {
                                setSelectedAgentId(agent.id);
                                setActiveWorkspaceTab('ask');
                              }
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:underline cursor-pointer"
                          >
                            <span>
                              {agent.id === 'validation-agent'
                                ? 'Open Validation Tool'
                                : agent.id === 'dispatch-agent'
                                  ? 'Open Dispatch Analyzer'
                                  : 'Open Assistant'}
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#25343A]/55 dark:text-[#A9BEC0]/65">
                            <Lock className="w-3 h-3" />
                            <span>Role Restricted</span>
                          </span>
                        )}
                      </div>
                    </Card>
                  );
                })}
            </div>
          </div>

          {/* Section 2: Planned Agents (5) — Visually Distinct & Non-Interactive */}
          <div className="space-y-3.5">
            <div>
              <h2 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                Planned Domain Agents ({plannedCount} — Roadmap Phases 3–7)
              </h2>
              <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                Registered in the EcoTrack AI Orchestrator catalog for future phases. These agents are not yet operational and cannot execute live tools.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {allRegisteredAgents
                .filter((a) => a.operationalStatus !== 'OPERATIONAL' || !a.enabled)
                .map((agent) => {
                  const IconComp = AGENT_ICON_MAP[agent.id] || Clock;

                  return (
                    <Card
                      key={agent.id}
                      className="p-5 flex flex-col justify-between space-y-4 bg-[#F1F8F7]/40 dark:bg-[#16262C]/60 border-dashed border-[#E2EAE9] dark:border-[#30464C]"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 text-xs font-medium text-amber-800 dark:text-amber-300">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Planned · Phase {agent.phase}</span>
                          </span>
                          <span className="text-[11px] font-mono text-[#25343A]/60 dark:text-[#A9BEC0]">
                            {agent.category}
                          </span>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="p-2.5 rounded-lg bg-white/80 dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] text-[#25343A]/60 dark:text-[#A9BEC0] shrink-0">
                            <IconComp className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                              {agent.name}
                            </h3>
                            <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0] mt-1 leading-relaxed">
                              {agent.description}
                            </p>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-1.5">
                          <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Planned Roadmap Capabilities
                          </p>
                          <ul className="list-disc list-inside space-y-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                            {(agent.capabilities || []).map((cap, idx) => (
                              <li key={idx}>{cap}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#25343A]/60 dark:text-[#A9BEC0]">
                        <span className="font-mono">
                          Target Roles: {(agent.allowedRoles || []).join(', ')}
                        </span>
                        <span className="font-mono font-medium text-amber-700 dark:text-amber-300">
                          Scheduled for Phase {agent.phase}
                        </span>
                      </div>
                    </Card>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: F. CONVERSATION HISTORY PANEL
          ===================================================================== */}
      {activeWorkspaceTab === 'history' && (
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-[#E2EAE9] dark:border-[#30464C]">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <div>
                <h2 className="text-base font-bold text-[#123F46] dark:text-[#EAF3F3]">
                  Your AI Conversation History
                </h2>
                <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                  Auditable log of your recent interactions with EcoTrack operational agents.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#25343A]/70 dark:text-[#A9BEC0]">
              Storage:{' '}
              {isPersistentStorage ? 'PostgreSQL Persistent' : 'Temporary Session Memory'} ·{' '}
              {historyData.items.length} record(s)
            </span>
          </div>

          {historyData.notice && (
            <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
              {historyData.notice}
            </div>
          )}

          {historyData.items.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <MessageSquare className="w-7 h-7 mx-auto text-[#087F8C]/60 dark:text-[#54D6BE]/60" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  No AI conversations recorded yet
                </p>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                  Run an operational agent tool or ask a question in the Ask AI tab to record your first interaction.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setActiveWorkspaceTab(hasOperationalTools ? 'tools' : 'ask')}
              >
                <span>Go to {hasOperationalTools ? 'Agent Tools' : 'Ask AI'}</span>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {historyData.items.map((item) => {
                const statusBadge = getExecutionStatusBadge(item?.executionStatus);
                const safeAgentName = item?.agentName || 'EcoTrack AI Assistant';
                const safePrompt = item?.prompt || '—';
                const safeModel = item?.model || currentModelName;
                const safeLatency =
                  item?.latencyMs !== null && item?.latencyMs !== undefined
                    ? `${item.latencyMs} ms`
                    : '—';

                return (
                  <div
                    key={item.id || `${safePrompt}-${item.createdAt}`}
                    className="p-4 rounded-xl border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/40 dark:bg-[#16262C] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#123F46] dark:text-[#EAF3F3]">
                          {safeAgentName}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${statusBadge.classes}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#25343A]/65 dark:text-[#A9BEC0]">
                        {formatTimestamp(item?.createdAt)}
                      </span>
                    </div>

                    <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Q: {safePrompt}
                    </p>

                    {item?.answer ? (
                      <p className="text-xs text-[#25343A]/85 dark:text-[#A9BEC0] line-clamp-3 whitespace-pre-line leading-relaxed">
                        {item.answer}
                      </p>
                    ) : (
                      <div className="space-y-1 text-xs text-amber-800 dark:text-amber-300">
                        <p className="font-medium">
                          No model answer generated (
                          {item?.errorDiagnostics?.category ||
                            item?.errorCode ||
                            statusBadge.label}
                          ).
                        </p>
                        {item?.errorDiagnostics?.sanitizedMessage && (
                          <p className="text-[11px] opacity-90">
                            Reason: {item.errorDiagnostics.sanitizedMessage}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                      <span className="font-mono tabular-nums">
                        Model: {safeModel} · Latency: {safeLatency}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPromptInput(safePrompt);
                          setActiveWorkspaceTab('ask');
                        }}
                        className="inline-flex items-center gap-1 text-[#087F8C] dark:text-[#54D6BE] hover:underline font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reuse Prompt</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
