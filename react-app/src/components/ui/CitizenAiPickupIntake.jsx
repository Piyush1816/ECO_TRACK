import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MapPin,
  RotateCcw,
  Truck,
  ArrowUpRight,
  ShieldCheck,
  Navigation,
} from 'lucide-react';
import Card from './Card';
import Button from './Button';
import DeviceTagList from './DeviceTagList';
import { StatusNotice } from './WorkspaceFeedback';
import { formatApiErrorMessage } from '../../lib/apiClient';
import {
  sendCitizenIntakeMessage,
  confirmCitizenIntakePickup,
} from '../../services/aiService';

const STARTER_PROMPTS = [
  'I want to recycle two laptops and one mobile phone.',
  'I have 1 desktop monitor and 2 keyboards to recycle.',
  'Schedule a pickup for 3 old routers and 2 power adapters.',
];

const EMPTY_DRAFT = Object.freeze({
  deviceItems: [],
  itemsSummary: null,
  categoryId: null,
  categoryCode: null,
  categoryName: null,
  pickupAddress: null,
  preferredPickupDate: null,
  estimatedWeightKg: null,
  serviceArea: null,
  pickupLatitude: null,
  pickupLongitude: null,
  notes: null,
});

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ai_intake_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `ai_intake_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function createInitialMessages() {
  return [
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Describe the e-waste you want to recycle (for example, "I want to recycle two laptops and one mobile phone"). I will collect the required pickup details, run EcoTrack validation, and ask for your confirmation before creating the pickup and running automatic partner dispatch.',
    },
  ];
}

export default function CitizenAiPickupIntake({
  categories = [],
  isAiConfigured = true,
  defaultCitizenPickupLocation = 'Lovely Professional University (LPU), Phagwara, Punjab, India',
  savedUserAddress = '',
  savedServiceArea = '',
  onPickupCreated = null,
  onViewPickupTracking = null,
  onHistoryRefresh = null,
}) {
  const [messages, setMessages] = useState(createInitialMessages);
  const [inputText, setInputText] = useState('');
  const [draftPickup, setDraftPickup] = useState({ ...EMPTY_DRAFT });
  const [intakeStage, setIntakeStage] = useState('COLLECTING_DETAILS');
  const [readyToConfirm, setReadyToConfirm] = useState(false);
  const [missingRequiredFields, setMissingRequiredFields] = useState([]);
  const [recommendedOptionalFields, setRecommendedOptionalFields] = useState([]);
  const [blockingWarnings, setBlockingWarnings] = useState([]);
  const [validationReport, setValidationReport] = useState(null);
  const [confirmationSummary, setConfirmationSummary] = useState(null);
  const [suggestedQuickReplies, setSuggestedQuickReplies] = useState([]);

  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [gpsStatus, setGpsStatus] = useState(null);
  const [capturingGps, setCapturingGps] = useState(false);

  // Stable idempotency key per draft version to prevent duplicate submissions on double-clicks/retries
  const [confirmationIdempotencyKey, setConfirmationIdempotencyKey] = useState(() =>
    generateIdempotencyKey()
  );

  // Real created pickup & Stage 9 dispatch outcome after explicit confirmation
  const [submissionResult, setSubmissionResult] = useState(null);

  const transcriptEndRef = useRef(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, sending, submissionResult]);

  const draftSignature = useMemo(() => JSON.stringify(draftPickup), [draftPickup]);

  // Rotate idempotency key only when the draft content meaningfully changes before submission
  const lastSignatureRef = useRef(draftSignature);
  useEffect(() => {
    if (draftSignature !== lastSignatureRef.current && !submissionResult) {
      lastSignatureRef.current = draftSignature;
      setConfirmationIdempotencyKey(generateIdempotencyKey());
    }
  }, [draftSignature, submissionResult]);

  const handleReset = () => {
    setMessages(createInitialMessages());
    setInputText('');
    setDraftPickup({ ...EMPTY_DRAFT });
    setIntakeStage('COLLECTING_DETAILS');
    setReadyToConfirm(false);
    setMissingRequiredFields([]);
    setRecommendedOptionalFields([]);
    setBlockingWarnings([]);
    setValidationReport(null);
    setConfirmationSummary(null);
    setSuggestedQuickReplies([]);
    setErrorMsg(null);
    setGpsStatus(null);
    setSubmissionResult(null);
    setConfirmationIdempotencyKey(generateIdempotencyKey());
  };

  const handleSendMessage = async (textOverride = null) => {
    const cleanText = (textOverride !== null ? textOverride : inputText).trim();
    if (!cleanText || sending || confirming || submissionResult) {
      return;
    }

    setErrorMsg(null);
    const userTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: cleanText,
    };

    const nextHistory = [...messages, userTurn]
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userTurn]);
    if (textOverride === null) {
      setInputText('');
    }
    setSending(true);

    try {
      const response = await sendCitizenIntakeMessage({
        message: cleanText,
        draftPickup,
        conversationHistory: nextHistory.slice(0, -1),
      });

      const assistantTurn = {
        id: response.id || `assistant-${Date.now()}`,
        role: 'assistant',
        content: response.assistantReply,
        stage: response.stage,
      };

      setMessages((prev) => [...prev, assistantTurn]);
      if (response.draftPickup) {
        setDraftPickup(response.draftPickup);
      }
      setIntakeStage(response.stage || 'COLLECTING_DETAILS');
      setReadyToConfirm(Boolean(response.readyToConfirm));
      setMissingRequiredFields(response.missingRequiredFields || []);
      setRecommendedOptionalFields(response.recommendedOptionalFields || []);
      setBlockingWarnings(response.blockingWarnings || []);
      setValidationReport(response.validationReport || null);
      setConfirmationSummary(response.confirmationSummary || null);
      setSuggestedQuickReplies(response.suggestedQuickReplies || []);

      if (typeof onHistoryRefresh === 'function') {
        onHistoryRefresh();
      }
    } catch (err) {
      const friendly = formatApiErrorMessage(
        err,
        'Unable to process your message right now. Please try again.'
      );
      setErrorMsg(friendly);
    } finally {
      setSending(false);
    }
  };

  const handleCaptureBrowserGps = () => {
    setGpsStatus(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus(
        'Browser geolocation is unavailable. Provide your Service Area (for example, "LPU") in chat for Stage 9 automatic dispatch.'
      );
      return;
    }
    setCapturingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setDraftPickup((prev) => ({
          ...prev,
          pickupLatitude: lat,
          pickupLongitude: lng,
        }));
        setGpsStatus(`GPS attached (${lat}, ${lng}).`);
        setCapturingGps(false);
      },
      () => {
        setGpsStatus(
          'Location permission declined or unavailable. You can still use a Service Area (e.g., "LPU") for automatic dispatch.'
        );
        setCapturingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleClearGps = () => {
    setDraftPickup((prev) => ({
      ...prev,
      pickupLatitude: null,
      pickupLongitude: null,
    }));
    setGpsStatus('GPS coordinates cleared.');
  };

  const handleConfirmPickup = async () => {
    if (confirming || !readyToConfirm || submissionResult) {
      return;
    }

    setErrorMsg(null);
    setConfirming(true);

    try {
      const result = await confirmCitizenIntakePickup({
        draftPickup,
        idempotencyKey: confirmationIdempotencyKey,
        confirmed: true,
      });

      setSubmissionResult(result);

      const partnerInfo =
        result?.dispatch?.assigned && result?.dispatch?.partner
          ? ` Assigned partner: ${result.dispatch.partner.fullName}${
              result.dispatch.partner.distanceKm !== null &&
              result.dispatch.partner.distanceKm !== undefined
                ? ` (${result.dispatch.partner.distanceKm} km away)`
                : ''
            }.`
          : '';

      setMessages((prev) => [
        ...prev,
        {
          id: result.auditId || `confirmed-${Date.now()}`,
          role: 'assistant',
          content: `${result.statusMessage}${
            result.pickup?.requestCode ? ` Request code: ${result.pickup.requestCode}.` : ''
          }${partnerInfo}`,
          stage: 'CONFIRMED',
        },
      ]);

      if (typeof onPickupCreated === 'function') {
        onPickupCreated(result);
      }
      if (typeof onHistoryRefresh === 'function') {
        onHistoryRefresh();
      }
    } catch (err) {
      setErrorMsg(
        formatApiErrorMessage(
          err,
          'Could not create pickup request. No request was submitted — please review details and try again.'
        )
      );
    } finally {
      setConfirming(false);
    }
  };

  const hasGps =
    draftPickup.pickupLatitude !== null &&
    draftPickup.pickupLatitude !== undefined &&
    draftPickup.pickupLongitude !== null &&
    draftPickup.pickupLongitude !== undefined;

  const selectedCategoryLabel = useMemo(() => {
    if (draftPickup.categoryName) return draftPickup.categoryName;
    if (draftPickup.categoryCode) {
      const matched = categories.find(
        (c) =>
          c.code &&
          c.code.toUpperCase() === String(draftPickup.categoryCode).toUpperCase()
      );
      if (matched) return matched.name;
      return draftPickup.categoryCode;
    }
    return null;
  }, [draftPickup.categoryName, draftPickup.categoryCode, categories]);

  const stageSummaryLabel = useMemo(() => {
    if (submissionResult) {
      return submissionResult.dispatch?.assigned
        ? 'Created & Partner Assigned'
        : 'Created (Unassigned Queue)';
    }
    if (intakeStage === 'READY_FOR_CONFIRMATION') return 'Ready for Confirmation';
    if (intakeStage === 'VALIDATION_FAILED') return 'Validation Issues Found';
    if (intakeStage === 'NEEDS_ATTENTION') return 'Needs Attention';
    return 'Collecting Pickup Details';
  }, [intakeStage, submissionResult]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* ===================================================================
          LEFT COLUMN: CONVERSATIONAL INTAKE CHAT
          =================================================================== */}
      <Card padding="p-0" className="xl:col-span-7 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              AI Conversational Pickup Intake
            </h2>
            <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
              Describe your e-waste in plain language · Validated automatically · Explicit confirmation required
            </p>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleReset}
            disabled={sending || confirming}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New Request</span>
          </Button>
        </div>

        {!isAiConfigured && (
          <div className="px-5 pt-4">
            <StatusNotice variant="warning" title="Gemini AI Key Not Configured">
              Set <code className="font-mono text-xs">GEMINI_API_KEY</code> on the server to enable conversational pickup intake. You can still submit pickups using the standard New Pickup Request tab.
            </StatusNotice>
          </div>
        )}

        {/* Chat Transcript */}
        <div className="p-5 space-y-4 min-h-[340px] max-h-[480px] overflow-y-auto bg-[#F8FBFA] dark:bg-[#132227]">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <div className="w-8 h-8 rounded-lg bg-[#087F8C]/10 dark:bg-[#19A7A0]/15 border border-[#087F8C]/20 dark:border-[#54D6BE]/25 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? 'bg-[#087F8C] dark:bg-[#19A7A0] text-white dark:text-[#0B171B] font-medium'
                      : 'bg-white dark:bg-[#1B3037] text-[#25343A] dark:text-[#EAF3F3] border border-[#E2EAE9] dark:border-[#30464C]'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex gap-3 justify-start">
              <div className="w-8 h-8 rounded-lg bg-[#087F8C]/10 dark:bg-[#19A7A0]/15 border border-[#087F8C]/20 dark:border-[#54D6BE]/25 flex items-center justify-center shrink-0">
                <Loader2 className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] animate-spin" />
              </div>
              <div className="rounded-xl px-4 py-3 text-xs text-[#25343A]/75 dark:text-[#A9BEC0] bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C]">
                Analyzing details and running EcoTrack validation...
              </div>
            </div>
          )}

          {confirming && (
            <div className="flex gap-3 justify-start">
              <div className="w-8 h-8 rounded-lg bg-[#087F8C]/10 dark:bg-[#19A7A0]/15 border border-[#087F8C]/20 dark:border-[#54D6BE]/25 flex items-center justify-center shrink-0">
                <Loader2 className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE] animate-spin" />
              </div>
              <div className="rounded-xl px-4 py-3 text-xs text-[#25343A]/75 dark:text-[#A9BEC0] bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C]">
                Creating pickup request in PostgreSQL and running Stage 9 automatic partner dispatch...
              </div>
            </div>
          )}

          <div ref={transcriptEndRef} />
        </div>

        {/* Starter / Quick-Reply Prompts + Optional Location Suggestion */}
        {!submissionResult && (
          <div className="px-4 py-3 border-t border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1B3037] space-y-2.5">
            <div>
              <p className="text-[11px] font-medium text-[#25343A]/65 dark:text-[#A9BEC0] mb-1.5">
                {messages.length <= 1 ? 'Example requests' : 'Suggested replies'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(messages.length <= 1
                  ? STARTER_PROMPTS
                  : suggestedQuickReplies.length > 0
                    ? suggestedQuickReplies
                    : []
                ).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending || confirming || !isAiConfigured}
                    onClick={() => handleSendMessage(prompt)}
                    className="text-left text-xs px-2.5 py-1.5 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7] dark:bg-[#16262C] text-[#123F46] dark:text-[#EAF3F3] hover:border-[#087F8C] dark:hover:border-[#54D6BE] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
                {messages.length > 1 && suggestedQuickReplies.length === 0 && (
                  <span className="text-xs text-[#25343A]/60 dark:text-[#A9BEC0]">
                    Type your next detail below (address, preferred date, estimated weight, or service area).
                  </span>
                )}
              </div>
            </div>

            {!draftPickup.pickupAddress && (savedUserAddress || defaultCitizenPickupLocation) && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2EAE9]/70 dark:border-[#30464C]/70 text-[11px]">
                <span className="inline-flex items-center gap-1 font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                  <MapPin className="w-3.5 h-3.5 text-[#087F8C] dark:text-[#54D6BE]" />
                  Quick location fill (editable before sending):
                </span>
                {savedUserAddress ? (
                  <button
                    type="button"
                    disabled={sending || confirming || !isAiConfigured}
                    onClick={() =>
                      setInputText(
                        `Pickup address: ${savedUserAddress}${savedServiceArea ? `. Service area: ${savedServiceArea}` : ''}`
                      )
                    }
                    className="px-2.5 py-1 rounded-md border border-[#087F8C]/35 bg-[#087F8C]/10 text-[#123F46] dark:text-[#54D6BE] hover:bg-[#087F8C]/15 transition-colors cursor-pointer"
                  >
                    Use Saved Address
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sending || confirming || !isAiConfigured}
                    onClick={() =>
                      setInputText(
                        `Pickup address: ${defaultCitizenPickupLocation}. Service area: LPU, Phagwara`
                      )
                    }
                    className="px-2.5 py-1 rounded-md border border-amber-400/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 transition-colors cursor-pointer"
                  >
                    Suggested Default: {defaultCitizenPickupLocation}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="px-5 pt-3 bg-white dark:bg-[#1B3037]">
            <StatusNotice
              variant="error"
              title="Intake Notice"
              onDismiss={() => setErrorMsg(null)}
            >
              {errorMsg}
            </StatusNotice>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="p-4 border-t border-[#E2EAE9] dark:border-[#30464C] bg-white dark:bg-[#1B3037] flex items-center gap-2.5"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={sending || confirming || Boolean(submissionResult) || !isAiConfigured}
            placeholder={
              submissionResult
                ? 'Pickup submitted. Click "New Request" to schedule another pickup.'
                : 'Tell EcoTrack what you want to recycle, your address, date, weight, or service area...'
            }
            aria-label="Citizen pickup intake message"
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-lg border border-[#E2EAE9] dark:border-[#30464C] bg-[#F8FBFA] dark:bg-[#132227] text-[#25343A] dark:text-[#EAF3F3] placeholder:text-[#25343A]/50 dark:placeholder:text-[#A9BEC0]/60 focus:outline-none focus:ring-2 focus:ring-[#087F8C] dark:focus:ring-[#54D6BE] disabled:opacity-60"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={
              sending ||
              confirming ||
              Boolean(submissionResult) ||
              !inputText.trim() ||
              !isAiConfigured
            }
            className="whitespace-nowrap shrink-0"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>Send</span>
          </Button>
        </form>
      </Card>

      {/* ===================================================================
          RIGHT COLUMN: COLLECTED DETAILS, VALIDATION, CONFIRMATION & DISPATCH
          =================================================================== */}
      <div className="xl:col-span-5 space-y-5">
        {/* Real Created Pickup & Stage 9 Dispatch Outcome */}
        {submissionResult && submissionResult.pickup && (
          <Card padding="p-5" className="space-y-4 border-[#087F8C] dark:border-[#19A7A0]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {submissionResult.dispatch?.assigned ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    {submissionResult.dispatch?.assigned
                      ? 'Pickup Created & Partner Assigned'
                      : 'Pickup Created — Awaiting Partner Assignment'}
                  </h3>
                  <p className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] mt-1">
                    {submissionResult.statusMessage}
                  </p>
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] text-xs">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Request Code</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                  {submissionResult.pickup.requestCode}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Live Status</dt>
                <dd className="mt-0.5 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  {submissionResult.pickup.status}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Estimated Weight</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#25343A] dark:text-[#EAF3F3]">
                  {submissionResult.pickup.estimatedWeightKg} kg
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Preferred Date</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#25343A] dark:text-[#EAF3F3]">
                  {submissionResult.pickup.preferredPickupDate}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Assigned Collection Partner</dt>
                <dd className="mt-0.5 text-[#123F46] dark:text-[#EAF3F3] font-medium">
                  {submissionResult.dispatch?.assigned && submissionResult.dispatch?.partner ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{submissionResult.dispatch.partner.fullName}</span>
                      <span aria-hidden="true" className="text-[#25343A]/40 dark:text-[#A9BEC0]/40">
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#25343A]/75 dark:text-[#A9BEC0]">
                        {submissionResult.dispatch.partner.distanceKm !== null &&
                        submissionResult.dispatch.partner.distanceKm !== undefined
                          ? `${submissionResult.dispatch.partner.distanceKm} km (Haversine)`
                          : submissionResult.pickup.serviceArea
                            ? `Service Area: ${submissionResult.pickup.serviceArea}`
                            : 'Matched automatically'}
                      </span>
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-300">
                      {submissionResult.dispatch?.explanation ||
                        'Not yet assigned (no eligible available partner matched right now)'}
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center gap-2.5">
              {typeof onViewPickupTracking === 'function' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onViewPickupTracking(submissionResult.pickup.id)}
                >
                  <span>View Pickup Tracking</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={handleReset}>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Schedule Another Pickup</span>
              </Button>
            </div>
          </Card>
        )}

        {/* Explicit Confirmation Card (only when validated and not yet created) */}
        {!submissionResult && readyToConfirm && confirmationSummary && (
          <Card padding="p-5" className="space-y-4 border-[#087F8C] dark:border-[#19A7A0]">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#087F8C] dark:text-[#54D6BE] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Review & Confirm Pickup Request
                </h3>
                <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                  Validation passed. Confirming will save your pickup request in PostgreSQL and automatically assign the nearest eligible collection partner.
                </p>
              </div>
            </div>

            <div className="text-xs text-[#25343A]/80 dark:text-[#A9BEC0] pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
              <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                Stage 9 Dispatch Readiness
              </p>
              <p className="mt-1">
                {hasGps
                  ? 'GPS coordinates attached — Stage 9 will match the nearest eligible partner by Haversine distance.'
                  : draftPickup.serviceArea && draftPickup.serviceArea.trim()
                    ? `Service area "${draftPickup.serviceArea.trim()}" set — Stage 9 will automatically match an available partner serving this area.`
                    : confirmationSummary.dispatchReadinessNote}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Button
                variant="primary"
                size="md"
                onClick={handleConfirmPickup}
                disabled={confirming || sending}
                className="flex-1 justify-center"
              >
                {confirming ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creating Pickup & Dispatching...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirm Pickup</span>
                  </>
                )}
              </Button>
            </div>
          </Card>
        )}

        {/* Live Collected Pickup Details Card */}
        <Card padding="p-5" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Collected Pickup Details
            </h3>
            <span className="text-xs font-medium text-[#087F8C] dark:text-[#54D6BE]">
              {stageSummaryLabel}
            </span>
          </div>

          <dl className="space-y-3 text-xs border-t border-[#E2EAE9] dark:border-[#30464C] pt-3">
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0] mb-1">
                Devices & Quantities
              </dt>
              <dd>
                {Array.isArray(draftPickup.deviceItems) && draftPickup.deviceItems.length > 0 ? (
                  <DeviceTagList
                    deviceItems={draftPickup.deviceItems}
                    itemsSummary={draftPickup.itemsSummary}
                  />
                ) : (
                  <span className="text-[#25343A]/50 dark:text-[#A9BEC0]/60">
                    Not yet provided
                  </span>
                )}
              </dd>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">E-Waste Category</dt>
                <dd className="mt-0.5 text-[#123F46] dark:text-[#EAF3F3] font-medium">
                  {selectedCategoryLabel || (
                    <span className="font-normal text-[#25343A]/50 dark:text-[#A9BEC0]/60">
                      Not yet selected
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Estimated Weight</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] font-medium">
                  {draftPickup.estimatedWeightKg !== null &&
                  draftPickup.estimatedWeightKg !== undefined ? (
                    `${draftPickup.estimatedWeightKg} kg`
                  ) : (
                    <span className="font-sans font-normal text-[#25343A]/50 dark:text-[#A9BEC0]/60">
                      Not yet provided
                    </span>
                  )}
                </dd>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Preferred Date</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] font-medium">
                  {draftPickup.preferredPickupDate || (
                    <span className="font-sans font-normal text-[#25343A]/50 dark:text-[#A9BEC0]/60">
                      Not yet provided
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Service Area</dt>
                <dd className="mt-0.5 text-[#123F46] dark:text-[#EAF3F3] font-medium">
                  {submissionResult ? (
                    draftPickup.serviceArea || (
                      <span className="font-normal text-[#25343A]/50 dark:text-[#A9BEC0]/60">
                        Not specified
                      </span>
                    )
                  ) : (
                    <input
                      type="text"
                      value={draftPickup.serviceArea || ''}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setDraftPickup((prev) => ({
                          ...prev,
                          serviceArea: nextVal.trim() === '' ? null : nextVal,
                        }));
                      }}
                      disabled={confirming || sending}
                      maxLength={120}
                      placeholder="e.g., LPU, Sector 18, Noida"
                      aria-label="Service Area for automatic dispatch"
                      className="w-full px-2 py-1 text-xs rounded-md border border-[#E2EAE9] dark:border-[#30464C] bg-[#F8FBFA] dark:bg-[#132227] text-[#123F46] dark:text-[#EAF3F3] placeholder:text-[#25343A]/45 dark:placeholder:text-[#A9BEC0]/55 focus:outline-none focus:ring-1 focus:ring-[#087F8C] dark:focus:ring-[#54D6BE] disabled:opacity-60"
                    />
                  )}
                </dd>
              </div>
            </div>

            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Pickup Address</dt>
              <dd className="mt-0.5 text-[#123F46] dark:text-[#EAF3F3] font-medium break-words">
                {draftPickup.pickupAddress || (
                  <span className="font-normal text-[#25343A]/50 dark:text-[#A9BEC0]/60">
                    Not yet provided
                  </span>
                )}
              </dd>
            </div>

            {draftPickup.notes && (
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Notes</dt>
                <dd className="mt-0.5 text-[#25343A] dark:text-[#EAF3F3] break-words">
                  {draftPickup.notes}
                </dd>
              </div>
            )}

            {/* Optional Browser GPS Attachment */}
            {!submissionResult && (
              <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[#25343A]/75 dark:text-[#A9BEC0]">
                    <span className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                      Optional GPS:
                    </span>{' '}
                    {hasGps ? (
                      <span className="font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                        {Number(draftPickup.pickupLatitude).toFixed(4)},{' '}
                        {Number(draftPickup.pickupLongitude).toFixed(4)}
                      </span>
                    ) : (
                      <span>Not attached (Service Area fallback supported)</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCaptureBrowserGps}
                      disabled={capturingGps || confirming}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#087F8C] dark:text-[#54D6BE] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {capturingGps ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Navigation className="w-3.5 h-3.5" />
                      )}
                      <span>{hasGps ? 'Update GPS' : 'Use Current Location'}</span>
                    </button>
                    {hasGps && (
                      <button
                        type="button"
                        onClick={handleClearGps}
                        disabled={confirming}
                        className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                {gpsStatus && (
                  <p className="mt-1.5 text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0] flex items-center gap-1.5">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>{gpsStatus}</span>
                  </p>
                )}
              </div>
            )}
          </dl>

          {/* Missing Required Fields or Validation Feedback */}
          {!submissionResult &&
            (missingRequiredFields.length > 0 ||
              blockingWarnings.length > 0 ||
              (validationReport?.errors?.length > 0 && intakeStage === 'VALIDATION_FAILED')) && (
              <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-2.5 text-xs">
                {missingRequiredFields.length > 0 && (
                  <div>
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1">
                      Still needed before confirmation:
                    </p>
                    <ul className="space-y-1 text-[#25343A]/80 dark:text-[#A9BEC0]">
                      {missingRequiredFields.map((item) => (
                        <li key={item.field} className="flex items-start gap-2">
                          <span aria-hidden="true" className="text-[#087F8C] dark:text-[#54D6BE]">
                            ·
                          </span>
                          <span>
                            <strong className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                              {item.label}
                            </strong>{' '}
                            — {item.hint}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {recommendedOptionalFields.length > 0 && missingRequiredFields.length === 0 && (
                  <p className="text-[#25343A]/75 dark:text-[#A9BEC0]">
                    Tip: Adding your Service Area (e.g., &quot;LPU&quot;) or GPS coordinates helps Stage 9 match an eligible partner automatically.
                  </p>
                )}

                {intakeStage === 'VALIDATION_FAILED' && validationReport?.errors?.length > 0 && (
                  <div className="space-y-1 text-red-700 dark:text-red-300">
                    <p className="font-semibold flex items-center gap-1.5">
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Validation errors to resolve:</span>
                    </p>
                    <ul className="space-y-1 pl-5 list-disc">
                      {validationReport.errors.map((errText, idx) => (
                        <li key={idx}>{errText}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {blockingWarnings.length > 0 && (
                  <div className="space-y-1 text-amber-700 dark:text-amber-300">
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>Warnings requiring attention:</span>
                    </p>
                    <ul className="space-y-1 pl-5 list-disc">
                      {blockingWarnings.map((warnText, idx) => (
                        <li key={idx}>{warnText}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
        </Card>
      </div>
    </div>
  );
}
