import { useCallback, useEffect, useState } from 'react';
import {
  PackageCheck,
  Recycle,
  PlusCircle,
  User,
  RefreshCw,
  Eye,
  Pencil,
  Loader2,
  FileCheck2,
  ShieldCheck,
  MapPin,
  RotateCcw,
  Bot,
  Sparkles,
} from 'lucide-react';
import WorkspaceShell from '../../components/layout/WorkspaceShell';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import InputField from '../../components/ui/InputField';
import DeviceTagList from '../../components/ui/DeviceTagList';
import AiAssistantPanel from '../../components/ui/AiAssistantPanel';
import { RecyclingAgentReportCard } from '../../components/ui/Phase3To6AgentReportCards';
import { analyzeRecyclingWithAi } from '../../services/aiService';
import {
  StatusNotice,
  LoadingState,
  EmptyState,
  PaginationControls,
  StatusIndicator,
  ModalFrame,
} from '../../components/ui/WorkspaceFeedback';
import { useAuth } from '../../hooks/useAuth';
import { formatApiErrorMessage } from '../../lib/apiClient';
import { fetchDefaultLocationSettings } from '../../services/authService';
import {
  getRecyclerFacilityProfile,
  updateRecyclerFacilityProfile,
  listIncomingDeliveries,
  verifyIncomingDelivery,
  listEligibleVerifiedCollections,
  listRecyclingBatches,
  getRecyclingBatchById,
  createRecyclingBatch,
  updateRecyclingBatch,
  listRecyclerRecoveryAuthorizations,
  getRecyclerRecoveryAuthorizationById,
  createReplacementBatchFromAuthorization,
} from '../../services/recyclerService';

const NAV_ITEMS = [
  { id: 'deliveries', label: 'Incoming Deliveries', icon: PackageCheck },
  { id: 'batches', label: 'Recycling Batches', icon: Recycle },
  { id: 'recovery', label: 'Authorized Reprocessing', icon: RotateCcw },
  { id: 'create-batch', label: 'Create Batch', icon: PlusCircle },
  { id: 'ai-assistant', label: 'AI Assistant', icon: Bot },
  { id: 'profile', label: 'Facility Profile', icon: User },
];

const DELIVERY_STATUS_FILTERS = [
  { id: '', label: 'All' },
  { id: 'IN_TRANSIT', label: 'In Transit' },
  { id: 'AWAITING_VERIFICATION', label: 'Awaiting Verification' },
  { id: 'VERIFIED', label: 'Verified' },
  { id: 'REJECTED', label: 'Rejected' },
];

const BATCH_STATUS_FILTERS = [
  { id: '', label: 'All' },
  { id: 'RECEIVED', label: 'Received' },
  { id: 'IN_PROGRESS', label: 'In Progress' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'VERIFIED', label: 'Verified' },
  { id: 'REJECTED', label: 'Rejected' },
];

const RECYCLER_NEXT_STATUSES = {
  RECEIVED: ['RECEIVED', 'IN_PROGRESS', 'COMPLETED'],
  IN_PROGRESS: ['IN_PROGRESS', 'COMPLETED'],
  COMPLETED: ['COMPLETED'],
};

export default function RecyclerDashboard() {
  const { user, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState('deliveries');
  const [feedback, setFeedback] = useState(null);

  // Incoming Deliveries state (Stage 9)
  const [deliveries, setDeliveries] = useState([]);
  const [deliveryPagination, setDeliveryPagination] = useState({
    page: 1,
    totalPages: 0,
    totalItems: 0,
  });
  const [deliveryPage, setDeliveryPage] = useState(1);
  const [deliveryStatus, setDeliveryStatus] = useState('');
  const [deliveriesLoading, setDeliveriesLoading] = useState(true);
  const [deliveriesError, setDeliveriesError] = useState(null);
  const [deliveryDetail, setDeliveryDetail] = useState(null);

  // Verify / Reject Delivery modal
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [verifyDecision, setVerifyDecision] = useState('VERIFIED');
  const [verifyWeight, setVerifyWeight] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyRejectReason, setVerifyRejectReason] = useState('');
  const [verifyError, setVerifyError] = useState(null);
  const [verifying, setVerifying] = useState(false);

  // Batches list state
  const [batches, setBatches] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 0, totalItems: 0 });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesError, setBatchesError] = useState(null);

  // Eligible verified collections state (for batch creation)
  const [eligibleCollections, setEligibleCollections] = useState([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleError, setEligibleError] = useState(null);
  const [selectedRecordIds, setSelectedRecordIds] = useState([]);

  // Create batch form
  const [createForm, setCreateForm] = useState({
    batchCode: '',
    processingMethod: '',
    recoveredWeightKg: '',
    residueWeightKg: '',
    notes: '',
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [draftAiAnalysis, setDraftAiAnalysis] = useState(null);
  const [draftAiLoading, setDraftAiLoading] = useState(false);
  const [draftAiError, setDraftAiError] = useState(null);

  // Batch detail modal
  const [detailModal, setDetailModal] = useState({
    open: false,
    loading: false,
    error: null,
    batch: null,
  });
  const [detailAiAnalysis, setDetailAiAnalysis] = useState(null);
  const [detailAiLoading, setDetailAiLoading] = useState(false);
  const [detailAiError, setDetailAiError] = useState(null);

  // Update batch modal
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({
    status: 'IN_PROGRESS',
    recoveredWeightKg: '',
    residueWeightKg: '',
    processingMethod: '',
    notes: '',
  });
  const [editError, setEditError] = useState(null);
  const [updating, setUpdating] = useState(false);

  // Admin-configurable suggested default demonstration city (never invents facility street address or GPS)
  const [defaultLocations, setDefaultLocations] = useState({
    defaultRecyclerCity: 'Jalandhar, Punjab, India',
  });

  // Facility & contact profile form
  const [facilityForm, setFacilityForm] = useState({
    fullName: '',
    phone: '',
    facilityName: '',
    facilityAddress: '',
    serviceArea: '',
    latitude: '',
    longitude: '',
  });
  const [facilityLoading, setFacilityLoading] = useState(false);
  const [savingFacility, setSavingFacility] = useState(false);
  const [locatingFacility, setLocatingFacility] = useState(false);
  const [facilityError, setFacilityError] = useState(null);

  // Authorized Reprocessing Recovery state
  const [recoveryAuths, setRecoveryAuths] = useState([]);
  const [recoveryPagination, setRecoveryPagination] = useState({
    page: 1,
    totalPages: 0,
    totalItems: 0,
  });
  const [recoveryPage, setRecoveryPage] = useState(1);
  const [recoveryStatusFilter, setRecoveryStatusFilter] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState(null);
  const [replacementModal, setReplacementModal] = useState({
    open: false,
    loading: false,
    authorization: null,
    error: null,
  });
  const [replacementForm, setReplacementForm] = useState({
    batchCode: '',
    processingMethod: '',
    recoveredWeightKg: '',
    residueWeightKg: '',
    notes: '',
  });
  const [replacementSubmitError, setReplacementSubmitError] = useState(null);
  const [creatingReplacement, setCreatingReplacement] = useState(false);

  const loadDeliveries = useCallback(
    async ({ signal } = {}) => {
      setDeliveriesLoading(true);
      setDeliveriesError(null);
      try {
        const res = await listIncomingDeliveries(
          { page: deliveryPage, limit: 10, status: deliveryStatus },
          { signal }
        );
        setDeliveries(res?.deliveries || []);
        if (res?.pagination) setDeliveryPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setDeliveriesError(
            formatApiErrorMessage(err, 'Failed to load incoming deliveries.')
          );
        }
      } finally {
        setDeliveriesLoading(false);
      }
    },
    [deliveryPage, deliveryStatus]
  );

  const loadBatches = useCallback(
    async ({ signal } = {}) => {
      setBatchesLoading(true);
      setBatchesError(null);
      try {
        const res = await listRecyclingBatches(
          { page, limit: 10, status: statusFilter, dateFrom, dateTo },
          { signal }
        );
        setBatches(res?.batches || []);
        if (res?.pagination) setPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setBatchesError(formatApiErrorMessage(err, 'Failed to load recycling batches.'));
        }
      } finally {
        setBatchesLoading(false);
      }
    },
    [page, statusFilter, dateFrom, dateTo]
  );

  const loadEligibleCollections = useCallback(async ({ signal } = {}) => {
    setEligibleLoading(true);
    setEligibleError(null);
    try {
      const res = await listEligibleVerifiedCollections({ page: 1, limit: 50 }, { signal });
      setEligibleCollections(res?.collections || []);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setEligibleError(
          formatApiErrorMessage(err, 'Failed to load eligible verified collection records.')
        );
      }
    } finally {
      setEligibleLoading(false);
    }
  }, []);

  const loadFacilityProfile = useCallback(async ({ signal } = {}) => {
    setFacilityLoading(true);
    setFacilityError(null);
    try {
      const res = await getRecyclerFacilityProfile({ signal });
      const p = res?.profile;
      if (p) {
        setFacilityForm({
          fullName: p.fullName || '',
          phone: p.phone || '',
          facilityName: p.facilityName || p.fullName || '',
          facilityAddress: p.facilityAddress || '',
          serviceArea: p.serviceArea || '',
          latitude: p.latitude !== null && p.latitude !== undefined ? String(p.latitude) : '',
          longitude: p.longitude !== null && p.longitude !== undefined ? String(p.longitude) : '',
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setFacilityError(
          formatApiErrorMessage(err, 'Unable to load recycling facility profile.')
        );
      }
    } finally {
      setFacilityLoading(false);
    }
  }, []);

  const loadRecoveryAuthorizations = useCallback(
    async ({ signal } = {}) => {
      setRecoveryLoading(true);
      setRecoveryError(null);
      try {
        const res = await listRecyclerRecoveryAuthorizations(
          { page: recoveryPage, limit: 20, status: recoveryStatusFilter },
          { signal }
        );
        setRecoveryAuths(res?.authorizations || []);
        if (res?.pagination) {
          setRecoveryPagination(res.pagination);
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setRecoveryError(
            formatApiErrorMessage(err, 'Unable to load authorized reprocessing records.')
          );
        }
      } finally {
        setRecoveryLoading(false);
      }
    },
    [recoveryPage, recoveryStatusFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchDefaultLocationSettings({ signal: controller.signal })
      .then((res) => {
        if (res?.defaultLocations) {
          setDefaultLocations((prev) => ({ ...prev, ...res.defaultLocations }));
        }
      })
      .catch(() => {
        // Non-fatal fallback
      });
    // Pre-hydrate summary counts on initial mount
    loadBatches({ signal: controller.signal });
    loadRecoveryAuthorizations({ signal: controller.signal });
    return () => controller.abort();
  }, [loadBatches, loadRecoveryAuthorizations]);

  useEffect(() => {
    const controller = new AbortController();
    if (activeTab === 'deliveries') {
      loadDeliveries({ signal: controller.signal });
    } else if (activeTab === 'batches') {
      loadBatches({ signal: controller.signal });
      loadRecoveryAuthorizations({ signal: controller.signal });
    } else if (activeTab === 'recovery') {
      loadRecoveryAuthorizations({ signal: controller.signal });
    } else if (activeTab === 'create-batch') {
      loadEligibleCollections({ signal: controller.signal });
    } else if (activeTab === 'profile') {
      loadFacilityProfile({ signal: controller.signal });
    }
    return () => controller.abort();
  }, [
    activeTab,
    loadDeliveries,
    loadBatches,
    loadRecoveryAuthorizations,
    loadEligibleCollections,
    loadFacilityProfile,
  ]);

  const openVerifyModal = (delivery) => {
    setVerifyTarget(delivery);
    setVerifyDecision('VERIFIED');
    setVerifyWeight(
      delivery.deliveredWeightKg !== null && delivery.deliveredWeightKg !== undefined
        ? String(delivery.deliveredWeightKg)
        : String(delivery.collectedWeightKg ?? '')
    );
    setVerifyNotes('');
    setVerifyRejectReason('');
    setVerifyError(null);
  };

  const handleVerifyDeliverySubmit = async (e) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setVerifyError(null);

    if (verifyDecision === 'VERIFIED') {
      const w = Number(verifyWeight);
      if (!Number.isFinite(w) || w <= 0 || w > 10000) {
        setVerifyError(
          'Independently measured received weight must be a positive number up to 10000 kg.'
        );
        return;
      }
    } else if (!verifyRejectReason || verifyRejectReason.trim().length < 5) {
      setVerifyError('Provide a rejection reason of at least 5 characters.');
      return;
    }

    setVerifying(true);
    setFeedback(null);
    try {
      const res = await verifyIncomingDelivery(verifyTarget.id, {
        decision: verifyDecision,
        receivedWeightKg: verifyDecision === 'VERIFIED' ? verifyWeight : undefined,
        receiptNotes: verifyNotes,
        rejectionReason: verifyDecision === 'REJECTED' ? verifyRejectReason : undefined,
      });
      setFeedback({
        variant: verifyDecision === 'VERIFIED' ? 'success' : 'info',
        title:
          verifyDecision === 'VERIFIED'
            ? 'Delivery Receipt Verified'
            : 'Delivery Handover Rejected',
        message:
          res?.message ||
          (verifyDecision === 'VERIFIED'
            ? `Receipt confirmed for ${verifyTarget.pickupRequestCode}.`
            : `Delivery ${verifyTarget.pickupRequestCode} rejected and returned to partner.`),
      });
      setVerifyTarget(null);
      await loadDeliveries();
    } catch (err) {
      setVerifyError(formatApiErrorMessage(err, 'Unable to submit delivery verification.'));
    } finally {
      setVerifying(false);
    }
  };

  const handleCaptureFacilityGps = () => {
    setFacilityError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFacilityError('Browser geolocation is unavailable. Enter coordinates manually.');
      return;
    }
    setLocatingFacility(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFacilityForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setLocatingFacility(false);
      },
      () => {
        setFacilityError('Location permission denied. Enter coordinates manually if desired.');
        setLocatingFacility(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleSaveFacilityProfile = async (e) => {
    e.preventDefault();
    setFacilityError(null);
    setFeedback(null);

    if (!facilityForm.fullName.trim() || facilityForm.fullName.trim().length < 2) {
      setFacilityError('Contact full name must be at least 2 characters.');
      return;
    }

    const hasLat = facilityForm.latitude.trim() !== '';
    const hasLng = facilityForm.longitude.trim() !== '';
    if (hasLat !== hasLng) {
      setFacilityError('Provide both latitude and longitude together, or leave both blank.');
      return;
    }

    setSavingFacility(true);
    try {
      const res = await updateRecyclerFacilityProfile({
        fullName: facilityForm.fullName.trim(),
        phone: facilityForm.phone.trim() || null,
        facilityName: facilityForm.facilityName,
        facilityAddress: facilityForm.facilityAddress,
        serviceArea: facilityForm.serviceArea,
        latitude: hasLat ? facilityForm.latitude : null,
        longitude: hasLng ? facilityForm.longitude : null,
      });
      await refreshUser?.();
      setFeedback({
        variant: 'success',
        title: 'Facility & Contact Profile Saved',
        message:
          res?.message ||
          'Recycling centre details, contact info, and routing coordinates updated.',
      });
    } catch (err) {
      setFacilityError(formatApiErrorMessage(err, 'Unable to update facility profile.'));
    } finally {
      setSavingFacility(false);
    }
  };

  const toggleRecordSelection = (recordId) => {
    setSelectedRecordIds((prev) =>
      prev.includes(recordId) ? prev.filter((id) => id !== recordId) : [...prev, recordId]
    );
  };

  const selectedTotalWeightKg = eligibleCollections
    .filter((c) => selectedRecordIds.includes(c.id))
    .reduce((sum, c) => sum + Number(c.actualWeightKg || 0), 0);

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    setCreateError(null);
    setFeedback(null);

    if (selectedRecordIds.length === 0) {
      setCreateError('Select at least one VERIFIED collection record to create a batch.');
      return;
    }

    setCreating(true);
    try {
      const res = await createRecyclingBatch({
        collectionRecordIds: selectedRecordIds,
        batchCode: createForm.batchCode,
        processingMethod: createForm.processingMethod,
        recoveredWeightKg: createForm.recoveredWeightKg,
        residueWeightKg: createForm.residueWeightKg,
        notes: createForm.notes,
      });
      setFeedback({
        variant: 'success',
        title: 'Recycling Batch Created',
        message: `Batch ${res?.batch?.batchCode || ''} created in RECEIVED status with ${Number(
          res?.batch?.totalInputWeightKg || 0
        ).toFixed(2)} kg verified input.`,
      });
      setSelectedRecordIds([]);
      setCreateForm({
        batchCode: '',
        processingMethod: '',
        recoveredWeightKg: '',
        residueWeightKg: '',
        notes: '',
      });
      setActiveTab('batches');
      setPage(1);
      await loadBatches();
    } catch (err) {
      setCreateError(formatApiErrorMessage(err, 'Unable to create recycling batch.'));
    } finally {
      setCreating(false);
    }
  };

  const handleAnalyzeDraftBatchWithAi = async () => {
    setDraftAiError(null);
    if (selectedRecordIds.length === 0) {
      setDraftAiError('Select at least one VERIFIED collection record to analyze mass balance.');
      return;
    }
    setDraftAiLoading(true);
    try {
      const res = await analyzeRecyclingWithAi({
        prompt:
          'Analyze mass balance, recovery percentage, residue ratio, and verification readiness for this draft recycling batch.',
        draftBatch: {
          batchCode: createForm.batchCode || 'DRAFT-BATCH',
          totalInputWeightKg: Number(selectedTotalWeightKg.toFixed(3)),
          recoveredWeightKg:
            createForm.recoveredWeightKg === '' ? 0 : Number(createForm.recoveredWeightKg),
          residueWeightKg:
            createForm.residueWeightKg === '' ? 0 : Number(createForm.residueWeightKg),
          processingMethod: createForm.processingMethod || '',
          status: 'COMPLETED',
          linkedCollectionCount: selectedRecordIds.length,
        },
      });
      setDraftAiAnalysis(
        res?.recyclingReport || res?.response?.recyclingReport || null
      );
    } catch (err) {
      setDraftAiError(formatApiErrorMessage(err, 'Unable to run Recycling Agent analysis.'));
    } finally {
      setDraftAiLoading(false);
    }
  };

  const handleAnalyzeSavedBatchWithAi = async (batch) => {
    if (!batch?.id) return;
    setDetailAiError(null);
    setDetailAiLoading(true);
    try {
      const res = await analyzeRecyclingWithAi({
        batchId: batch.id,
        batchCode: batch.batchCode,
        prompt: `Analyze mass balance, recovery yield, and verification readiness for batch ${batch.batchCode}.`,
      });
      setDetailAiAnalysis(
        res?.recyclingReport || res?.response?.recyclingReport || null
      );
    } catch (err) {
      setDetailAiError(formatApiErrorMessage(err, 'Unable to run Recycling Agent analysis.'));
    } finally {
      setDetailAiLoading(false);
    }
  };

  const handleViewBatch = async (batchId) => {
    setDetailAiAnalysis(null);
    setDetailAiError(null);
    setDetailModal({ open: true, loading: true, error: null, batch: null });
    try {
      const res = await getRecyclingBatchById(batchId);
      setDetailModal({ open: true, loading: false, error: null, batch: res?.batch });
    } catch (err) {
      setDetailModal({
        open: true,
        loading: false,
        error: formatApiErrorMessage(err, 'Failed to load batch details.'),
        batch: null,
      });
    }
  };

  const openEditModal = (batch) => {
    setEditTarget(batch);
    setEditForm({
      status: batch.status,
      recoveredWeightKg:
        batch.recoveredWeightKg > 0 ? String(batch.recoveredWeightKg) : '',
      residueWeightKg: String(batch.residueWeightKg ?? 0),
      processingMethod: batch.processingMethod || '',
      notes: batch.notes || '',
    });
    setEditError(null);
  };

  const handleUpdateBatch = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError(null);
    setUpdating(true);
    setFeedback(null);

    try {
      const res = await updateRecyclingBatch(editTarget.id, editForm);
      setFeedback({
        variant: 'success',
        title: 'Recycling Batch Updated',
        message: `Batch ${res?.batch?.batchCode || editTarget.batchCode} is now in ${
          res?.batch?.status
        } status.`,
      });
      setEditTarget(null);
      await loadBatches();
    } catch (err) {
      setEditError(formatApiErrorMessage(err, 'Failed to update recycling batch.'));
    } finally {
      setUpdating(false);
    }
  };

  const openCreateReplacementModal = async (auth) => {
    setReplacementSubmitError(null);
    setReplacementForm({
      batchCode: '',
      processingMethod: auth.originalBatch?.processingMethod || '',
      recoveredWeightKg: '',
      residueWeightKg: '',
      notes: '',
    });
    setReplacementModal({
      open: true,
      loading: true,
      authorization: auth,
      error: null,
    });
    try {
      const res = await getRecyclerRecoveryAuthorizationById(auth.id);
      const hydrated = res?.authorization || auth;
      setReplacementForm({
        batchCode: '',
        processingMethod: hydrated.originalBatch?.processingMethod || '',
        recoveredWeightKg: '',
        residueWeightKg: '',
        notes: '',
      });
      setReplacementModal({
        open: true,
        loading: false,
        authorization: hydrated,
        error: null,
      });
    } catch (err) {
      setReplacementModal({
        open: true,
        loading: false,
        authorization: auth,
        error: formatApiErrorMessage(err, 'Unable to load authorization details.'),
      });
    }
  };

  const handleCreateReplacementSubmit = async (e) => {
    e.preventDefault();
    const auth = replacementModal.authorization;
    if (!auth || creatingReplacement) return;
    setReplacementSubmitError(null);

    const inputWeightKg = Number(auth.originalBatch?.totalInputWeightKg ?? 0);
    const recoveredVal =
      replacementForm.recoveredWeightKg === '' ? 0 : Number(replacementForm.recoveredWeightKg);
    const residueVal =
      replacementForm.residueWeightKg === '' ? 0 : Number(replacementForm.residueWeightKg);

    if (!Number.isFinite(recoveredVal) || recoveredVal < 0) {
      setReplacementSubmitError('Recovered weight must be a non-negative number.');
      return;
    }
    if (!Number.isFinite(residueVal) || residueVal < 0) {
      setReplacementSubmitError('Residue weight must be a non-negative number.');
      return;
    }
    if (Math.round((recoveredVal + residueVal) * 1000) / 1000 > inputWeightKg) {
      setReplacementSubmitError(
        `Recovered + residue weight cannot exceed verified input weight (${inputWeightKg.toFixed(2)} kg).`
      );
      return;
    }

    setCreatingReplacement(true);
    setFeedback(null);
    try {
      const res = await createReplacementBatchFromAuthorization(auth.id, replacementForm);
      setFeedback({
        variant: 'success',
        title: 'Replacement Batch Created',
        message:
          res?.message ||
          `Replacement batch ${res?.batch?.batchCode} created in RECEIVED status.`,
      });
      setReplacementModal({
        open: false,
        loading: false,
        authorization: null,
        error: null,
      });
      await Promise.all([loadRecoveryAuthorizations(), loadBatches()]);
      setActiveTab('batches');
    } catch (err) {
      setReplacementSubmitError(
        formatApiErrorMessage(err, 'Failed to create replacement batch.')
      );
    } finally {
      setCreatingReplacement(false);
    }
  };

  const refreshActiveTab = () => {
    if (activeTab === 'deliveries') loadDeliveries();
    else if (activeTab === 'recovery') loadRecoveryAuthorizations();
    else if (activeTab === 'create-batch') loadEligibleCollections();
    else if (activeTab === 'profile') loadFacilityProfile();
    else {
      loadBatches();
      loadRecoveryAuthorizations();
    }
  };

  const unusedRecoveryCount = recoveryAuths.filter(
    (a) => a.status === 'AUTHORIZED' && !a.replacementBatch
  ).length;

  const previewDiscrepancy =
    verifyTarget &&
    verifyDecision === 'VERIFIED' &&
    verifyWeight !== '' &&
    Number.isFinite(Number(verifyWeight)) &&
    verifyTarget.deliveredWeightKg !== null
      ? Number((Number(verifyWeight) - Number(verifyTarget.deliveredWeightKg)).toFixed(3))
      : null;

  return (
    <WorkspaceShell
      portalName="Recycler Portal"
      navItems={NAV_ITEMS}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      headerActions={
        <Button
          variant="primary"
          size="sm"
          onClick={() => setActiveTab('create-batch')}
        >
          <PlusCircle className="w-4 h-4" />
          <span>New Batch</span>
        </Button>
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
            Recycling Facility Operations
          </h1>
          <p className="mt-0.5 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
            Verify incoming e-waste deliveries, manage processing batches, and report recovery yields.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={refreshActiveTab}
          disabled={batchesLoading || eligibleLoading || deliveriesLoading}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              batchesLoading || eligibleLoading || deliveriesLoading ? 'animate-spin' : ''
            }`}
          />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Compact 4-Card Operational KPI Summary Strip */}
      {(() => {
        const awaitingVerifyCount = deliveries.filter(
          (d) => d.deliveryStatus === 'AWAITING_VERIFICATION'
        ).length;
        const verifiedBatchesCount = batches.filter((b) => b.status === 'VERIFIED').length;
        const inputSum = batches.reduce((acc, b) => acc + Number(b.totalInputWeightKg || 0), 0);
        const recoveredSum = batches.reduce(
          (acc, b) => acc + Number(b.recoveredWeightKg || 0),
          0
        );
        const avgRecoveryPct =
          inputSum > 0 ? `${((recoveredSum / inputSum) * 100).toFixed(1)}%` : '—';

        return (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('deliveries')}
              className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'deliveries'
                  ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
                  : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
              }`}
            >
              <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                Incoming Deliveries
              </p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {deliveryPagination.totalItems || deliveries.length}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                {awaitingVerifyCount} awaiting verification
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('batches')}
              className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'batches'
                  ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
                  : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
              }`}
            >
              <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                Recycling Batches
              </p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {pagination.totalItems || batches.length}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                {verifiedBatchesCount} verified in view
              </p>
            </button>

            <div className="px-4 py-3 rounded-xl border bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]">
              <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                Avg Recovery Yield
              </p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                {avgRecoveryPct}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                {recoveredSum.toFixed(1)} kg / {inputSum.toFixed(1)} kg
              </p>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('recovery')}
              className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
                activeTab === 'recovery'
                  ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
                  : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
              }`}
            >
              <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
                Authorized Reprocessing
              </p>
              <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {unusedRecoveryCount}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                Pending replacement batch
              </p>
            </button>
          </div>
        );
      })()}

      {feedback && (
        <StatusNotice
          variant={feedback.variant}
          title={feedback.title}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* TAB 1: INCOMING PARTNER DELIVERIES (STAGE 9) */}
      {activeTab === 'deliveries' && (
        <>
          <StatusNotice
            variant="info"
            title="Independent Intake Verification"
            message="Weigh every incoming consignment independently before clicking Verify Receipt. Verifying delivery confirms physical receipt only and never auto-issues EPR credits."
          />

          {deliveriesError && (
            <StatusNotice
              variant="error"
              title="Unable to Load Incoming Deliveries"
              message={deliveriesError}
              onDismiss={() => setDeliveriesError(null)}
            />
          )}

          <Card padding="p-0" className="overflow-hidden">
            <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Incoming Partner Deliveries
                </h2>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                  Showing {deliveries.length} of {deliveryPagination.totalItems || 0} delivery
                  record(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F8F7] dark:bg-[#101B20] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg">
                {DELIVERY_STATUS_FILTERS.map((opt) => (
                  <button
                    key={opt.id || 'all'}
                    type="button"
                    onClick={() => {
                      setDeliveryStatus(opt.id);
                      setDeliveryPage(1);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      deliveryStatus === opt.id
                        ? 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] shadow-xs'
                        : 'text-[#25343A]/75 dark:text-[#A9BEC0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {deliveriesLoading ? (
              <LoadingState label="Loading incoming partner deliveries..." />
            ) : deliveries.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        <th className="py-3.5 px-6 whitespace-nowrap">Consignment</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Partner &amp; Ref</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Devices</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">
                          Collected / Delivered / Received
                        </th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Status</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                      {deliveries.map((d) => (
                        <tr
                          key={d.id}
                          className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70"
                        >
                          <td className="py-4 px-6 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3] whitespace-nowrap">
                            {d.pickupRequestCode}
                            <span className="block font-sans font-normal text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                              {d.category?.name}
                            </span>
                          </td>
                          <td className="py-4 px-6">
                            <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                              {d.partner?.fullName}
                            </p>
                            <p className="font-mono text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                              Ref: {d.acknowledgementRef || 'In transit'}
                            </p>
                          </td>
                          <td className="py-4 px-6 max-w-xs">
                            <DeviceTagList
                              deviceItems={
                                d.collectedDeviceItems?.length
                                  ? d.collectedDeviceItems
                                  : d.deviceItems
                              }
                              itemsSummary={d.itemsSummary}
                              compact
                            />
                          </td>
                          <td className="py-4 px-6 text-right font-mono whitespace-nowrap">
                            <span className="block text-[#25343A]/75 dark:text-[#A9BEC0]">
                              Col: {Number(d.collectedWeightKg).toFixed(2)} kg
                            </span>
                            {d.deliveredWeightKg !== null && (
                              <span className="block text-[#123F46] dark:text-[#EAF3F3]">
                                Del: {Number(d.deliveredWeightKg).toFixed(2)} kg
                              </span>
                            )}
                            {d.receivedWeightKg !== null && (
                              <span className="block font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                                Rec: {Number(d.receivedWeightKg).toFixed(2)} kg
                                {d.weightDiscrepancyKg !== null && d.weightDiscrepancyKg !== 0
                                  ? ` (${d.weightDiscrepancyKg > 0 ? '+' : ''}${Number(
                                      d.weightDiscrepancyKg
                                    ).toFixed(2)})`
                                  : ''}
                              </span>
                            )}
                          </td>
                          <td className="py-4 px-6 whitespace-nowrap">
                            <StatusIndicator status={d.deliveryStatus} />
                          </td>
                          <td className="py-4 px-6 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeliveryDetail(d)}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspect</span>
                              </Button>
                              {d.deliveryStatus === 'AWAITING_VERIFICATION' && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => openVerifyModal(d)}
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  <span>Verify Receipt</span>
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={deliveryPagination}
                  onPageChange={setDeliveryPage}
                  disabled={deliveriesLoading}
                />
              </>
            ) : (
              <EmptyState
                title="No incoming deliveries found"
                description="When collection partners transport collected e-waste to your facility, consignments will appear here for independent weight verification."
              />
            )}
          </Card>
        </>
      )}

      {/* TAB 2: RECYCLING BATCHES */}
      {activeTab === 'batches' && (
        <>
          {unusedRecoveryCount > 0 && (
            <StatusNotice
              variant="info"
              title="Authorized Reprocessing Available"
              message={`An administrator has authorized ${unusedRecoveryCount} rejected batch recovery request(s). Open the Authorized Reprocessing tab to create your linked replacement batch.`}
            />
          )}

          <StatusNotice
            variant="info"
            title="EPR Ledger Access Notice"
            message="Batch EPR issuance status is shown below for your batches. Detailed EPR ledger issuance and adjustments (/api/v1/epr/ledger) are restricted to platform administrators by backend RBAC."
          />

          {batchesError && (
            <StatusNotice
              variant="error"
              title="Unable to Load Batches"
              message={batchesError}
              onDismiss={() => setBatchesError(null)}
            />
          )}

          <Card padding="p-0" className="overflow-hidden">
            <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  My Recycling Batches
                </h2>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                  Showing {batches.length} of {pagination.totalItems || 0} batches
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter batches from date"
                  className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter batches to date"
                  className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
                />
                <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F8F7] dark:bg-[#101B20] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg">
                  {BATCH_STATUS_FILTERS.map((opt) => (
                    <button
                      key={opt.id || 'all'}
                      type="button"
                      onClick={() => {
                        setStatusFilter(opt.id);
                        setPage(1);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        statusFilter === opt.id
                          ? 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] shadow-xs'
                          : 'text-[#25343A]/75 dark:text-[#A9BEC0]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {batchesLoading ? (
              <LoadingState label="Loading recycling batches..." />
            ) : batches.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        <th className="py-3.5 px-6 whitespace-nowrap">Batch Code</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Input</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Recovered</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Residue</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Status &amp; EPR</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-sm">
                      {batches.map((b) => {
                        const isEditable =
                          Boolean(RECYCLER_NEXT_STATUSES[b.status]) &&
                          !b.hasEprCreditIssued;
                        return (
                          <tr
                            key={b.id}
                            className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70"
                          >
                            <td className="py-4 px-6 font-mono text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] whitespace-nowrap">
                              {b.batchCode}
                              <span className="block font-sans font-normal text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                                {b.itemCount ?? 0} linked record(s)
                              </span>
                              {b.replacesBatchCode && (
                                <span className="block font-sans font-medium text-[11px] text-[#087F8C] dark:text-[#54D6BE]">
                                  Replaces: {b.replacesBatchCode}
                                </span>
                              )}
                              {b.replacementBatch?.batchCode && (
                                <span className="block font-sans font-medium text-[11px] text-emerald-700 dark:text-emerald-400">
                                  Replacement: {b.replacementBatch.batchCode} ({b.replacementBatch.status})
                                </span>
                              )}
                            </td>
                            <td className="py-4 px-6 text-right font-mono text-xs whitespace-nowrap">
                              {Number(b.totalInputWeightKg).toFixed(2)} kg
                            </td>
                            <td className="py-4 px-6 text-right font-mono text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE] whitespace-nowrap">
                              {Number(b.recoveredWeightKg).toFixed(2)} kg
                            </td>
                            <td className="py-4 px-6 text-right font-mono text-xs whitespace-nowrap">
                              {Number(b.residueWeightKg).toFixed(2)} kg
                            </td>
                            <td className="py-4 px-6 whitespace-nowrap">
                              <StatusIndicator status={b.status} />
                              {b.hasEprCreditIssued && (
                                <span className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                                  <FileCheck2 className="w-3 h-3" />
                                  EPR Credit Issued (Locked)
                                </span>
                              )}
                            </td>
                            <td className="py-4 px-6 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleViewBatch(b.id)}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Details</span>
                                </Button>
                                {isEditable && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => openEditModal(b)}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>Update</span>
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={pagination}
                  onPageChange={setPage}
                  disabled={batchesLoading}
                />
              </>
            ) : (
              <EmptyState
                title="No recycling batches found"
                description="Create a recycling batch from administrator-verified collection records and verified deliveries to start processing."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setActiveTab('create-batch')}
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Create Recycling Batch</span>
                  </Button>
                }
              />
            )}
          </Card>
        </>
      )}

      {/* TAB 2B: AUTHORIZED REPROCESSING (ADMIN-AUTHORIZED BATCH RECOVERY) */}
      {activeTab === 'recovery' && (
        <>
          <StatusNotice
            variant="info"
            title="Admin-Authorized Batch Recovery"
            message="When an administrator authorizes reprocessing for an eligible rejected batch, you can create ONE linked replacement batch here. The original rejected batch remains preserved, and the replacement batch must complete RECEIVED → IN_PROGRESS → COMPLETED processing and independent Admin verification before EPR issuance."
          />

          {recoveryError && (
            <StatusNotice
              variant="error"
              title="Unable to Load Authorized Reprocessing"
              message={recoveryError}
              onDismiss={() => setRecoveryError(null)}
            />
          )}

          <Card padding="p-0" className="overflow-hidden">
            <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Authorized Reprocessing
                </h2>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                  Showing {recoveryAuths.length} of {recoveryPagination.totalItems || 0} authorization(s)
                </p>
              </div>
              <select
                value={recoveryStatusFilter}
                onChange={(e) => {
                  setRecoveryStatusFilter(e.target.value);
                  setRecoveryPage(1);
                }}
                aria-label="Filter recovery authorizations by status"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                <option value="">All Statuses</option>
                <option value="AUTHORIZED">Authorized (Unused)</option>
                <option value="USED">Used (Replacement Created)</option>
                <option value="REVOKED">Revoked</option>
                <option value="EXPIRED">Expired</option>
              </select>
            </div>

            {recoveryLoading ? (
              <LoadingState label="Loading authorized reprocessing records..." />
            ) : recoveryAuths.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        <th className="py-3.5 px-6 whitespace-nowrap">Original Batch</th>
                        <th className="py-3.5 px-6">Original Rejection Reason</th>
                        <th className="py-3.5 px-6">Recovery Authorization Reason</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Authorized By &amp; Date</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Input Weight</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Status</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                      {recoveryAuths.map((auth) => {
                        const canCreateReplacement =
                          auth.status === 'AUTHORIZED' && !auth.replacementBatch;
                        return (
                          <tr
                            key={auth.id}
                            className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70"
                          >
                            <td className="py-4 px-6 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3] whitespace-nowrap">
                              {auth.originalBatch?.batchCode}
                              {auth.replacementBatch && (
                                <span className="block font-sans font-medium text-[11px] text-emerald-700 dark:text-emerald-400">
                                  → {auth.replacementBatch.batchCode} ({auth.replacementBatch.status})
                                </span>
                              )}
                            </td>
                            <td className="py-4 px-6 max-w-[200px] text-[#25343A] dark:text-[#A9BEC0]">
                              {auth.originalBatch?.reviewReason || '—'}
                            </td>
                            <td className="py-4 px-6 max-w-[220px] text-[#123F46] dark:text-[#EAF3F3]">
                              {auth.recoveryReason}
                            </td>
                            <td className="py-4 px-6 whitespace-nowrap">
                              <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                                {auth.authorizedBy?.fullName || 'Administrator'}
                              </p>
                              <p className="font-mono text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                                {auth.authorizedAt
                                  ? new Date(auth.authorizedAt).toLocaleString()
                                  : '—'}
                              </p>
                            </td>
                            <td className="py-4 px-6 text-right font-mono font-semibold whitespace-nowrap">
                              {Number(auth.originalBatch?.totalInputWeightKg ?? 0).toFixed(2)} kg
                            </td>
                            <td className="py-4 px-6 whitespace-nowrap">
                              <StatusIndicator status={auth.status} />
                            </td>
                            <td className="py-4 px-6 text-right whitespace-nowrap">
                              {canCreateReplacement ? (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => openCreateReplacementModal(auth)}
                                >
                                  <PlusCircle className="w-3.5 h-3.5" />
                                  <span>Create Replacement Batch</span>
                                </Button>
                              ) : auth.replacementBatch ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleViewBatch(auth.replacementBatch.id)}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>View Replacement</span>
                                </Button>
                              ) : (
                                <span className="text-[11px] text-[#25343A]/60 dark:text-[#A9BEC0]">
                                  Unavailable
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={recoveryPagination}
                  onPageChange={setRecoveryPage}
                  disabled={recoveryLoading}
                />
              </>
            ) : (
              <EmptyState
                title="No authorized reprocessing requests"
                description="If an administrator authorizes recovery for one of your rejected batches, it will appear here so you can create a single linked replacement batch."
              />
            )}
          </Card>
        </>
      )}

      {/* TAB 3: CREATE RECYCLING BATCH */}
      {activeTab === 'create-batch' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                1. Select Eligible Verified Records
              </h2>
              <p className="mt-0.5 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                Only unallocated admin-verified collections with verified delivery receipts are eligible for recycling batches.
              </p>
            </div>

            {eligibleError && <StatusNotice variant="error" message={eligibleError} />}

            {eligibleLoading ? (
              <LoadingState label="Loading eligible verified collections..." />
            ) : eligibleCollections.length > 0 ? (
              <div className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg overflow-hidden">
                {eligibleCollections.map((c) => {
                  const checked = selectedRecordIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex items-start gap-3 p-3.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#F1F8F7] dark:bg-[#16262C]'
                          : 'hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRecordSelection(c.id)}
                        className="mt-0.5 accent-[#087F8C]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            {c.pickupRequestCode} · {c.category?.name}
                          </span>
                          <span className="font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                            {Number(c.actualWeightKg).toFixed(2)} kg
                          </span>
                        </div>
                        <div className="mt-1.5">
                          <DeviceTagList
                            deviceItems={c.deviceItems}
                            itemsSummary={c.itemsSummary}
                            compact
                          />
                        </div>
                        <p className="text-[11px] text-[#25343A]/60 dark:text-[#A9BEC0]/75 mt-0.5">
                          Partner: {c.partnerName || 'Unknown'} · Collected{' '}
                          {c.collectionDate
                            ? new Date(c.collectionDate).toLocaleDateString()
                            : '—'}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title="No eligible verified collection records"
                description="Consignments must have both admin-verified collection records and verified delivery receipt before entering a recycling batch."
              />
            )}
          </Card>

          <Card className="lg:col-span-5">
            <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              2. Batch Processing Details
            </h2>
            <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
              Selected records: <strong className="font-mono">{selectedRecordIds.length}</strong> · Verified Input Weight:{' '}
              <strong className="font-mono text-[#087F8C] dark:text-[#54D6BE]">
                {selectedTotalWeightKg.toFixed(2)} kg
              </strong>
            </p>

            <form onSubmit={handleCreateBatch} noValidate className="mt-5 space-y-4">
              {createError && <StatusNotice variant="error" message={createError} />}

              <InputField
                id="batch-code"
                label="Custom Batch Code (Optional)"
                placeholder="Leave blank to auto-generate (e.g., BATCH-2026-...)"
                value={createForm.batchCode}
                onChange={(val) => setCreateForm((prev) => ({ ...prev, batchCode: val }))}
              />

              <InputField
                id="batch-method"
                label="Processing Method (Optional)"
                placeholder="e.g., Mechanical dismantling & PCB separation"
                value={createForm.processingMethod}
                onChange={(val) =>
                  setCreateForm((prev) => ({ ...prev, processingMethod: val }))
                }
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <InputField
                  id="batch-recovered"
                  label="Initial Recovered (kg)"
                  type="number"
                  placeholder="Optional"
                  value={createForm.recoveredWeightKg}
                  onChange={(val) =>
                    setCreateForm((prev) => ({ ...prev, recoveredWeightKg: val }))
                  }
                />
                <InputField
                  id="batch-residue"
                  label="Initial Residue (kg)"
                  type="number"
                  placeholder="Optional"
                  value={createForm.residueWeightKg}
                  onChange={(val) =>
                    setCreateForm((prev) => ({ ...prev, residueWeightKg: val }))
                  }
                />
              </div>

              <div>
                <label
                  htmlFor="batch-notes"
                  className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                >
                  Batch Notes (Optional)
                </label>
                <textarea
                  id="batch-notes"
                  rows={3}
                  value={createForm.notes}
                  onChange={(e) =>
                    setCreateForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Intake inspection observations, hazard containment..."
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={handleAnalyzeDraftBatchWithAi}
                  disabled={draftAiLoading || selectedRecordIds.length === 0}
                >
                  {draftAiLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>Pre-Check Mass Balance with Recycling Agent</span>
                </Button>

                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  fullWidth
                  disabled={creating || selectedRecordIds.length === 0}
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Create Recycling Batch</span>
                </Button>
              </div>

              {draftAiError && <StatusNotice variant="error" message={draftAiError} />}
              {draftAiAnalysis && (
                <div className="pt-2">
                  <RecyclingAgentReportCard report={draftAiAnalysis} />
                </div>
              )}
            </form>
          </Card>
        </div>
      )}

      {/* TAB 4: FACILITY PROFILE & LOCATION */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Card padding="p-5" className="lg:col-span-7 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Editable Facility &amp; Contact Profile
              </h2>
              <p className="mt-0.5 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                Keep your recycling centre name, street address, city/service area, contact details, and optional real GPS coordinates up to date for collection partner routing.
              </p>
            </div>

            {facilityError && <StatusNotice variant="error" message={facilityError} />}

            {facilityLoading ? (
              <LoadingState label="Loading facility details..." />
            ) : (
              <form onSubmit={handleSaveFacilityProfile} noValidate className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <InputField
                    id="facility-contact-name"
                    label="Contact Full Name"
                    placeholder="Authorized facility manager"
                    value={facilityForm.fullName}
                    onChange={(val) =>
                      setFacilityForm((prev) => ({ ...prev, fullName: val }))
                    }
                    required
                  />
                  <InputField
                    id="facility-contact-phone"
                    label="Contact Phone"
                    placeholder="e.g., +91 98765 43210"
                    value={facilityForm.phone}
                    onChange={(val) =>
                      setFacilityForm((prev) => ({ ...prev, phone: val }))
                    }
                  />
                </div>

                <InputField
                  id="facility-name"
                  label="Facility Name"
                  placeholder="e.g., GreenCycle E-Waste Processing Unit"
                  value={facilityForm.facilityName}
                  onChange={(val) =>
                    setFacilityForm((prev) => ({ ...prev, facilityName: val }))
                  }
                  required
                />

                <InputField
                  id="facility-address"
                  label="Facility Street Address"
                  placeholder="Enter your actual plot / industrial area street address"
                  value={facilityForm.facilityAddress}
                  onChange={(val) =>
                    setFacilityForm((prev) => ({ ...prev, facilityAddress: val }))
                  }
                />

                <div className="space-y-1.5">
                  <InputField
                    id="facility-area"
                    label="City / Service Area"
                    placeholder="e.g., Jalandhar, Punjab, India"
                    value={facilityForm.serviceArea}
                    onChange={(val) =>
                      setFacilityForm((prev) => ({ ...prev, serviceArea: val }))
                    }
                  />
                  {!facilityForm.serviceArea.trim() && defaultLocations.defaultRecyclerCity && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F1F8F7] dark:bg-[#1B3037] border border-[#087F8C]/25 text-[11px]">
                      <span className="text-[#123F46] dark:text-[#EAF3F3]">
                        <span className="font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                          Suggested city (editable):
                        </span>{' '}
                        {defaultLocations.defaultRecyclerCity} — never invents street address or GPS
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setFacilityForm((prev) => ({
                            ...prev,
                            serviceArea: defaultLocations.defaultRecyclerCity,
                          }))
                        }
                        className="inline-flex items-center gap-1 font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:underline cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3 h-3" />
                        Use City Suggestion
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <InputField
                    id="facility-lat"
                    label="Latitude (Optional — Real GPS)"
                    placeholder="e.g., 31.326015"
                    value={facilityForm.latitude}
                    onChange={(val) =>
                      setFacilityForm((prev) => ({ ...prev, latitude: val }))
                    }
                  />
                  <InputField
                    id="facility-lng"
                    label="Longitude (Optional — Real GPS)"
                    placeholder="e.g., 75.576183"
                    value={facilityForm.longitude}
                    onChange={(val) =>
                      setFacilityForm((prev) => ({ ...prev, longitude: val }))
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleCaptureFacilityGps}
                      disabled={locatingFacility}
                    >
                      {locatingFacility ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5" />
                      )}
                      <span>Use Browser GPS</span>
                    </Button>
                    {(facilityForm.latitude || facilityForm.longitude) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setFacilityForm((prev) => ({
                            ...prev,
                            latitude: '',
                            longitude: '',
                          }))
                        }
                      >
                        Clear GPS
                      </Button>
                    )}
                  </div>
                  <Button type="submit" variant="primary" size="sm" disabled={savingFacility}>
                    {savingFacility && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Facility Profile</span>
                  </Button>
                </div>
              </form>
            )}
          </Card>

          <Card padding="p-5" className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Account Identity &amp; Compliance Boundaries
              </h2>
            </div>
            <dl className="grid grid-cols-1 gap-3 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] text-xs">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Registered Email</dt>
                <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {user?.email}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Role</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                    {user?.role || 'RECYCLER'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Account Status</dt>
                  <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                    Active Facility
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">User ID</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0] break-all">
                  {user?.id}
                </dd>
              </div>
            </dl>
            <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
              Role, email, and EPR ledger permissions are governed by backend RBAC. Recyclers independently verify delivery receipts and submit batch yields; EPR credit issuance and batch verification remain Admin-only.
            </p>
          </Card>
        </div>
      )}

      {/* TAB: ECOTRACK AI ASSISTANT */}
      {activeTab === 'ai-assistant' && (
        <AiAssistantPanel userRole={user?.role || 'RECYCLER'} />
      )}

      {/* Inspect Delivery Modal */}
      <ModalFrame
        open={Boolean(deliveryDetail)}
        title={
          deliveryDetail
            ? `Delivery ${deliveryDetail.pickupRequestCode}`
            : 'Delivery Details'
        }
        onClose={() => setDeliveryDetail(null)}
        maxWidth="max-w-2xl"
      >
        {deliveryDetail && (
          <div className="space-y-4 text-xs">
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Delivery Status</dt>
                <dd className="mt-1">
                  <StatusIndicator status={deliveryDetail.deliveryStatus} />
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Partner</dt>
                <dd className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {deliveryDetail.partner?.fullName}
                  {deliveryDetail.partner?.phone ? ` (${deliveryDetail.partner.phone})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Collected Weight</dt>
                <dd className="mt-1 font-mono">
                  {Number(deliveryDetail.collectedWeightKg).toFixed(2)} kg
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Partner Delivered Weight
                </dt>
                <dd className="mt-1 font-mono">
                  {deliveryDetail.deliveredWeightKg !== null
                    ? `${Number(deliveryDetail.deliveredWeightKg).toFixed(2)} kg`
                    : 'Not submitted yet'}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Recycler Received Weight
                </dt>
                <dd className="mt-1 font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                  {deliveryDetail.receivedWeightKg !== null
                    ? `${Number(deliveryDetail.receivedWeightKg).toFixed(2)} kg`
                    : 'Pending verification'}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Weight Discrepancy
                </dt>
                <dd className="mt-1 font-mono">
                  {deliveryDetail.weightDiscrepancyKg !== null
                    ? `${deliveryDetail.weightDiscrepancyKg > 0 ? '+' : ''}${Number(
                        deliveryDetail.weightDiscrepancyKg
                      ).toFixed(3)} kg`
                    : '—'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Handover Reference</dt>
                <dd className="mt-1 font-mono">
                  {deliveryDetail.acknowledgementRef || '—'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Delivery Notes</dt>
                <dd className="mt-1">{deliveryDetail.deliveryNotes || 'None'}</dd>
              </div>
              {deliveryDetail.receiptNotes && (
                <div className="col-span-2">
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Receipt Notes</dt>
                  <dd className="mt-1">{deliveryDetail.receiptNotes}</dd>
                </div>
              )}
              {deliveryDetail.rejectionReason && (
                <div className="col-span-2">
                  <dt className="text-red-700 dark:text-red-400">Rejection Reason</dt>
                  <dd className="mt-1 text-red-700 dark:text-red-400">
                    {deliveryDetail.rejectionReason}
                  </dd>
                </div>
              )}
            </dl>

            {deliveryDetail.proofPhotoData && (
              <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-2">
                  Partner Handover Proof Photo
                </p>
                <img
                  src={deliveryDetail.proofPhotoData}
                  alt="Delivery handover proof"
                  className="max-h-60 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] object-contain"
                />
              </div>
            )}
          </div>
        )}
      </ModalFrame>

      {/* Verify / Reject Delivery Receipt Modal */}
      <ModalFrame
        open={Boolean(verifyTarget)}
        title={`Verify Delivery — ${verifyTarget?.pickupRequestCode || ''}`}
        subtitle="Record independently measured weight at your receiving dock. Does NOT auto-issue EPR credits."
        onClose={() => setVerifyTarget(null)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleVerifyDeliverySubmit} noValidate className="space-y-4">
          {verifyError && <StatusNotice variant="error" message={verifyError} />}

          {verifyTarget && (
            <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-xs space-y-1">
              <p>
                <strong>Partner:</strong> {verifyTarget.partner?.fullName} ·{' '}
                <strong>Ref:</strong>{' '}
                <span className="font-mono">{verifyTarget.acknowledgementRef}</span>
              </p>
              <p>
                <strong>Collected Weight:</strong>{' '}
                <span className="font-mono">
                  {Number(verifyTarget.collectedWeightKg).toFixed(2)} kg
                </span>{' '}
                · <strong>Partner Delivered:</strong>{' '}
                <span className="font-mono">
                  {verifyTarget.deliveredWeightKg !== null
                    ? `${Number(verifyTarget.deliveredWeightKg).toFixed(2)} kg`
                    : '—'}
                </span>
              </p>
              {verifyTarget.proofPhotoData && (
                <img
                  src={verifyTarget.proofPhotoData}
                  alt="Delivery proof"
                  className="mt-2 max-h-40 rounded border border-[#E2EAE9] dark:border-[#30464C] object-contain"
                />
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="verify-decision"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              Intake Verification Decision
            </label>
            <select
              id="verify-decision"
              value={verifyDecision}
              onChange={(e) => setVerifyDecision(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            >
              <option value="VERIFIED">VERIFIED — Accept Delivery &amp; Record Weight</option>
              <option value="REJECTED">REJECTED — Flag Discrepancy / Return to Partner</option>
            </select>
          </div>

          {verifyDecision === 'VERIFIED' ? (
            <>
              <InputField
                id="verify-received-weight"
                label="Independently Measured Received Weight (kg)"
                type="number"
                placeholder="e.g., 6.15"
                value={verifyWeight}
                onChange={setVerifyWeight}
                helperText={
                  previewDiscrepancy !== null
                    ? `Discrepancy vs partner-reported weight: ${
                        previewDiscrepancy > 0 ? '+' : ''
                      }${previewDiscrepancy} kg`
                    : undefined
                }
                required
              />
              <InputField
                id="verify-receipt-notes"
                label="Receipt Inspection Notes (Optional)"
                placeholder="Condition of devices, moisture, missing components..."
                value={verifyNotes}
                onChange={setVerifyNotes}
              />
            </>
          ) : (
            <InputField
              id="verify-reject-reason"
              label="Rejection Reason (Required, min 5 chars)"
              placeholder="e.g., Seal broken and major weight shortage at receiving dock"
              value={verifyRejectReason}
              onChange={setVerifyRejectReason}
              required
            />
          )}

          <div className="pt-2 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setVerifyTarget(null)}
              disabled={verifying}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={verifying}>
              {verifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {verifyDecision === 'VERIFIED' ? 'Confirm Receipt' : 'Submit Rejection'}
              </span>
            </Button>
          </div>
        </form>
      </ModalFrame>

      {/* Batch Detail Modal */}
      <ModalFrame
        open={detailModal.open}
        title={
          detailModal.batch
            ? `Batch ${detailModal.batch.batchCode}`
            : 'Recycling Batch Details'
        }
        subtitle={detailModal.batch ? `Database ID: ${detailModal.batch.id}` : undefined}
        onClose={() =>
          setDetailModal({ open: false, loading: false, error: null, batch: null })
        }
        maxWidth="max-w-2xl"
      >
        {detailModal.loading ? (
          <LoadingState label="Loading batch details..." />
        ) : detailModal.error ? (
          <StatusNotice variant="error" message={detailModal.error} />
        ) : detailModal.batch ? (
          <div className="space-y-4 text-xs">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Status</dt>
                <dd className="mt-1">
                  <StatusIndicator status={detailModal.batch.status} />
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Input Weight</dt>
                <dd className="mt-1 font-mono font-semibold">
                  {Number(detailModal.batch.totalInputWeightKg).toFixed(2)} kg
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Recovered</dt>
                <dd className="mt-1 font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                  {Number(detailModal.batch.recoveredWeightKg).toFixed(2)} kg
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Residue</dt>
                <dd className="mt-1 font-mono">
                  {Number(detailModal.batch.residueWeightKg).toFixed(2)} kg
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
              <div>
                <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Processing Method:
                </span>{' '}
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                  {detailModal.batch.processingMethod || 'Not specified'}
                </strong>
              </div>
              <div>
                <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  EPR Credit Issued:
                </span>{' '}
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                  {detailModal.batch.hasEprCreditIssued
                    ? 'Yes (Issued by Admin)'
                    : 'Not yet issued'}
                </strong>
              </div>
            </div>

            {(detailModal.batch.verifiedBy ||
              detailModal.batch.verifiedAt ||
              detailModal.batch.reviewReason) && (
              <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Administrator Review Audit
                </p>
                {(detailModal.batch.verifiedByName || detailModal.batch.verifiedBy) && (
                  <p>
                    <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">Reviewed By:</span>{' '}
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                      {detailModal.batch.verifiedByName || detailModal.batch.verifiedBy}
                    </strong>
                  </p>
                )}
                {detailModal.batch.verifiedAt && (
                  <p>
                    <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">Reviewed At:</span>{' '}
                    <span className="font-mono">
                      {new Date(detailModal.batch.verifiedAt).toLocaleString()}
                    </span>
                  </p>
                )}
                {detailModal.batch.reviewReason && (
                  <p>
                    <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">Review Reason:</span>{' '}
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                      {detailModal.batch.reviewReason}
                    </strong>
                  </p>
                )}
              </div>
            )}

            {(detailModal.batch.replacesBatchId || detailModal.batch.replacementBatch) && (
              <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#087F8C]/35 dark:border-[#54D6BE]/35 space-y-1">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Batch Recovery Relationship
                </p>
                {detailModal.batch.replacesBatchId && (
                  <p>
                    <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                      Replaces Rejected Batch:
                    </span>{' '}
                    <strong className="font-mono text-[#123F46] dark:text-[#EAF3F3]">
                      {detailModal.batch.replacesBatchCode || detailModal.batch.replacesBatchId}
                    </strong>
                  </p>
                )}
                {detailModal.batch.recoveryAuthorizationId && (
                  <p>
                    <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                      Recovery Authorization ID:
                    </span>{' '}
                    <span className="font-mono">{detailModal.batch.recoveryAuthorizationId}</span>
                  </p>
                )}
                {detailModal.batch.replacementBatch && (
                  <p>
                    <span className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                      Linked Replacement Batch:
                    </span>{' '}
                    <strong className="font-mono text-[#123F46] dark:text-[#EAF3F3]">
                      {detailModal.batch.replacementBatch.batchCode}
                    </strong>{' '}
                    ({detailModal.batch.replacementBatch.status})
                  </p>
                )}
              </div>
            )}

            {Array.isArray(detailModal.batch.items) && detailModal.batch.items.length > 0 && (
              <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-2">
                  Linked Verified Collection Records ({detailModal.batch.items.length})
                </p>
                <div className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg">
                  {detailModal.batch.items.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          {item.collectionRecord?.pickupRequestCode} ·{' '}
                          {item.collectionRecord?.category?.name}
                        </p>
                        <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                          Verification: {item.collectionRecord?.verificationStatus}
                        </p>
                      </div>
                      <span className="font-mono font-semibold">
                        {Number(item.allocatedWeightKg).toFixed(2)} kg
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  AI Recycling Agent Mass-Balance Audit
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleAnalyzeSavedBatchWithAi(detailModal.batch)}
                  disabled={detailAiLoading}
                >
                  {detailAiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Analyze Batch with Recycling Agent</span>
                </Button>
              </div>
              {detailAiError && <StatusNotice variant="error" message={detailAiError} />}
              {detailAiAnalysis && (
                <RecyclingAgentReportCard report={detailAiAnalysis} />
              )}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Update Processing Modal */}
      <ModalFrame
        open={Boolean(editTarget)}
        title={`Update Batch ${editTarget?.batchCode || ''}`}
        subtitle="Update processing progress and recovery yields. Verification (VERIFIED/REJECTED) is restricted to administrators."
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleUpdateBatch} noValidate className="space-y-4">
          {editError && <StatusNotice variant="error" message={editError} />}

          <div>
            <label
              htmlFor="edit-batch-status"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              Processing Status
            </label>
            <select
              id="edit-batch-status"
              value={editForm.status}
              onChange={(e) => setEditForm((prev) => ({ ...prev, status: e.target.value }))}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            >
              {(RECYCLER_NEXT_STATUSES[editTarget?.status] || ['COMPLETED']).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="edit-recovered"
              label="Recovered Weight (kg)"
              type="number"
              value={editForm.recoveredWeightKg}
              onChange={(val) =>
                setEditForm((prev) => ({ ...prev, recoveredWeightKg: val }))
              }
              helperText={
                editTarget
                  ? `Max input: ${Number(editTarget.totalInputWeightKg).toFixed(2)} kg`
                  : undefined
              }
            />
            <InputField
              id="edit-residue"
              label="Residue Weight (kg)"
              type="number"
              value={editForm.residueWeightKg}
              onChange={(val) =>
                setEditForm((prev) => ({ ...prev, residueWeightKg: val }))
              }
            />
          </div>

          <InputField
            id="edit-method"
            label="Processing Method"
            value={editForm.processingMethod}
            onChange={(val) =>
              setEditForm((prev) => ({ ...prev, processingMethod: val }))
            }
          />

          <InputField
            id="edit-notes"
            label="Processing Notes"
            value={editForm.notes}
            onChange={(val) => setEditForm((prev) => ({ ...prev, notes: val }))}
          />

          <div className="pt-2 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditTarget(null)}
              disabled={updating}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={updating}>
              {updating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Processing Update</span>
            </Button>
          </div>
        </form>
      </ModalFrame>

      {/* Create Replacement Batch Modal (Authorized Reprocessing) */}
      <ModalFrame
        open={replacementModal.open}
        title={
          replacementModal.authorization
            ? `Create Replacement Batch for ${replacementModal.authorization.originalBatch?.batchCode}`
            : 'Create Replacement Batch'
        }
        subtitle="Replacement batches start in RECEIVED status, link to the preserved rejected batch without duplicating material allocations, and require normal Admin verification."
        onClose={() => {
          if (!creatingReplacement) {
            setReplacementModal({
              open: false,
              loading: false,
              authorization: null,
              error: null,
            });
          }
        }}
        maxWidth="max-w-lg"
      >
        {replacementModal.loading ? (
          <LoadingState label="Loading authorization details..." />
        ) : replacementModal.error ? (
          <StatusNotice variant="error" message={replacementModal.error} />
        ) : replacementModal.authorization ? (
          <form onSubmit={handleCreateReplacementSubmit} noValidate className="space-y-4 text-xs">
            {replacementSubmitError && (
              <StatusNotice variant="error" message={replacementSubmitError} />
            )}

            <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1">
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Original Rejected Batch:</strong>{' '}
                <span className="font-mono font-semibold">
                  {replacementModal.authorization.originalBatch?.batchCode}
                </span>
              </p>
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Verified Input Weight (Locked):</strong>{' '}
                <span className="font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                  {Number(
                    replacementModal.authorization.originalBatch?.totalInputWeightKg ?? 0
                  ).toFixed(2)}{' '}
                  kg
                </span>
              </p>
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Admin Recovery Reason:</strong>{' '}
                {replacementModal.authorization.recoveryReason}
              </p>
            </div>

            <InputField
              id="replacement-batch-code"
              label="Replacement Batch Code (Optional — auto-generated if empty)"
              placeholder="e.g., DIST1-R1"
              value={replacementForm.batchCode}
              onChange={(val) =>
                setReplacementForm((prev) => ({ ...prev, batchCode: val }))
              }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <InputField
                id="replacement-recovered-weight"
                label="Initial Recovered Weight (kg)"
                type="number"
                placeholder="0.00"
                value={replacementForm.recoveredWeightKg}
                onChange={(val) =>
                  setReplacementForm((prev) => ({ ...prev, recoveredWeightKg: val }))
                }
              />
              <InputField
                id="replacement-residue-weight"
                label="Initial Residue Weight (kg)"
                type="number"
                placeholder="0.00"
                value={replacementForm.residueWeightKg}
                onChange={(val) =>
                  setReplacementForm((prev) => ({ ...prev, residueWeightKg: val }))
                }
              />
            </div>

            <InputField
              id="replacement-method"
              label="Processing Method"
              placeholder="e.g., Manual dismantling and material sorting"
              value={replacementForm.processingMethod}
              onChange={(val) =>
                setReplacementForm((prev) => ({ ...prev, processingMethod: val }))
              }
            />

            <InputField
              id="replacement-notes"
              label="Reprocessing Notes (Optional)"
              placeholder="Any intake or reprocessing notes..."
              value={replacementForm.notes}
              onChange={(val) =>
                setReplacementForm((prev) => ({ ...prev, notes: val }))
              }
            />

            <div className="pt-2 flex justify-end gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setReplacementModal({
                    open: false,
                    loading: false,
                    authorization: null,
                    error: null,
                  })
                }
                disabled={creatingReplacement}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={creatingReplacement}>
                {creatingReplacement && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create Replacement Batch</span>
              </Button>
            </div>
          </form>
        ) : null}
      </ModalFrame>
    </WorkspaceShell>
  );
}
