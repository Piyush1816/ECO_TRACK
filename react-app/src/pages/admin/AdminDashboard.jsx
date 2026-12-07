import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Truck,
  ClipboardList,
  Scale,
  Recycle,
  FileCheck2,
  Users,
  RefreshCw,
  Eye,
  UserCheck,
  ShieldCheck,
  Loader2,
  Search,
  Plus,
  RotateCcw,
  Clock,
  AlertTriangle,
  Bot,
  Radio,
  Play,
  Pause,
  FlaskConical,
  Sparkles,
  Settings2,
} from 'lucide-react';
import WorkspaceShell from '../../components/layout/WorkspaceShell';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import InputField from '../../components/ui/InputField';
import DeviceTagList from '../../components/ui/DeviceTagList';
import LogisticsTimeline from '../../components/ui/LogisticsTimeline';
import LogisticsSimulationPanel from '../../components/ui/LogisticsSimulationPanel';
import AiAssistantPanel from '../../components/ui/AiAssistantPanel';
import {
  VerificationAgentReportCard,
  RecyclingAgentReportCard,
  EprComplianceAgentReportCard,
} from '../../components/ui/Phase3To6AgentReportCards';
import {
  verifyCollectionWithAi,
  analyzeRecyclingWithAi,
  analyzeEprWithAi,
} from '../../services/aiService';
import {
  StatusNotice,
  LoadingState,
  EmptyState,
  PaginationControls,
  StatusIndicator,
  ModalFrame,
  ConfirmDialog,
} from '../../components/ui/WorkspaceFeedback';
import { useAuth } from '../../hooks/useAuth';
import { formatApiErrorMessage } from '../../lib/apiClient';
import {
  fetchAdminDashboardStats,
  fetchAdminLogisticsOverview,
  listAdminLogisticsPartners,
  getAdminPickupHistory,
  retryAdminPickupDispatch,
  processAdminDispatchTimeouts,
  updateAdminLogisticsAutomation,
  scanAdminActiveJourneys,
  resolveAdminPickupException,
  listAdminPickups,
  assignAdminPickup,
  listAdminCollections,
  getAdminCollectionById,
  reviewAdminCollection,
  listAdminBatches,
  getAdminBatchById,
  reviewAdminBatch,
  getAdminBatchRecoveryEligibility,
  authorizeAdminBatchReprocessing,
  listAdminRecoveryAuthorizations,
  getAdminRecoveryAuthorizationById,
  listAdminUsers,
  changeAdminUserRole,
  changeAdminUserStatus,
  listEprLedgerEntries,
  getEprLedgerEntryById,
  issueEprCredits,
  adjustEprLedgerEntry,
} from '../../services/adminService';
import {
  getInitialBatchReviewState,
  validateBatchReviewSubmission,
} from '../../utils/batchReviewGuard';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'logistics', label: 'Logistics Monitor', icon: Truck },
  { id: 'pickups', label: 'Pickup Assignment', icon: ClipboardList },
  { id: 'collections', label: 'Collections Review', icon: Scale },
  { id: 'batches', label: 'Recycling Review', icon: Recycle },
  { id: 'epr', label: 'EPR Ledger', icon: FileCheck2 },
  { id: 'users', label: 'Users & Roles', icon: Users },
  { id: 'ai-assistant', label: 'AI Assistant', icon: Bot },
];

const ROLES_LIST = ['CITIZEN', 'COLLECTION_PARTNER', 'RECYCLER', 'ADMIN'];

const ADMIN_PICKUP_STATUSES = [
  'PENDING',
  'UNASSIGNED',
  'REASSIGNMENT_REQUIRED',
  'ASSIGNED',
  'ACCEPTED',
  'PICKUP_IN_PROGRESS',
  'COLLECTED',
  'DELIVERY_IN_PROGRESS',
  'AWAITING_RECYCLER_VERIFICATION',
  'DELIVERED',
  'RECYCLED',
  'CANCELLED',
];

const MANUAL_ASSIGNABLE_STATUSES = new Set([
  'PENDING',
  'UNASSIGNED',
  'REASSIGNMENT_REQUIRED',
  'ASSIGNED',
  'ACCEPTED',
]);

const AUTO_RETRYABLE_STATUSES = new Set([
  'PENDING',
  'UNASSIGNED',
  'REASSIGNMENT_REQUIRED',
]);

export default function AdminDashboard() {
  const { user: currentAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [feedback, setFeedback] = useState(null);

  // 1. Live Dashboard Stats
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(null);

  // 1B. Stage 9 Logistics Monitoring & Partner Readiness
  const [logisticsOverview, setLogisticsOverview] = useState(null);
  const [logisticsPartners, setLogisticsPartners] = useState([]);
  const [logisticsLoading, setLogisticsLoading] = useState(false);
  const [logisticsError, setLogisticsError] = useState(null);
  const [processingTimeouts, setProcessingTimeouts] = useState(false);
  const [retryingPickupId, setRetryingPickupId] = useState(null);
  const [historyModal, setHistoryModal] = useState({
    open: false,
    loading: false,
    error: null,
    data: null,
  });

  // 2. Pickups & Partner Assignment
  const [pickups, setPickups] = useState([]);
  const [pickupPagination, setPickupPagination] = useState({ page: 1, totalPages: 0, totalItems: 0 });
  const [pickupPage, setPickupPage] = useState(1);
  const [pickupStatus, setPickupStatus] = useState('');
  const [pickupSearchInput, setPickupSearchInput] = useState('');
  const [pickupSearch, setPickupSearch] = useState('');
  const [pickupsLoading, setPickupsLoading] = useState(false);
  const [activePartners, setActivePartners] = useState([]);
  const [assignTarget, setAssignTarget] = useState(null);
  const [assignPartnerId, setAssignPartnerId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [assignError, setAssignError] = useState(null);
  const [assigning, setAssigning] = useState(false);

  // 3. Collections Review
  const [collections, setCollections] = useState([]);
  const [collectionPagination, setCollectionPagination] = useState({ page: 1, totalPages: 0, totalItems: 0 });
  const [collectionPage, setCollectionPage] = useState(1);
  const [collectionStatus, setCollectionStatus] = useState('');
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionDetail, setCollectionDetail] = useState({ open: false, loading: false, data: null, error: null });
  const [reviewCollectionTarget, setReviewCollectionTarget] = useState(null);
  const [reviewCollectionDecision, setReviewCollectionDecision] = useState('VERIFIED');
  const [reviewCollectionReason, setReviewCollectionReason] = useState('');
  const [reviewCollectionError, setReviewCollectionError] = useState(null);
  const [reviewingCollection, setReviewingCollection] = useState(false);

  // 4. Recycling Batches Review
  const [batches, setBatches] = useState([]);
  const [batchPagination, setBatchPagination] = useState({ page: 1, totalPages: 0, totalItems: 0 });
  const [batchPage, setBatchPage] = useState(1);
  const [batchStatus, setBatchStatus] = useState('');
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchDetail, setBatchDetail] = useState({ open: false, loading: false, data: null, error: null });
  const [reviewBatchTarget, setReviewBatchTarget] = useState(null);
  const [reviewBatchDecision, setReviewBatchDecision] = useState('');
  const [reviewBatchReason, setReviewBatchReason] = useState('');
  const [reviewBatchConfirmRejection, setReviewBatchConfirmRejection] = useState(false);
  const [reviewBatchError, setReviewBatchError] = useState(null);
  const [reviewingBatch, setReviewingBatch] = useState(false);

  // 4b. Admin-Authorized Recycling Batch Recovery
  const [recoveryAuths, setRecoveryAuths] = useState([]);
  const [recoveryAuthPagination, setRecoveryAuthPagination] = useState({
    page: 1,
    totalPages: 0,
    totalItems: 0,
  });
  const [recoveryAuthPage, setRecoveryAuthPage] = useState(1);
  const [recoveryAuthStatusFilter, setRecoveryAuthStatusFilter] = useState('');
  const [recoveryAuthsLoading, setRecoveryAuthsLoading] = useState(false);
  const [recoveryModal, setRecoveryModal] = useState({
    open: false,
    batch: null,
    loading: false,
    eligibility: null,
    error: null,
  });
  const [recoveryReason, setRecoveryReason] = useState('');
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(false);
  const [recoverySubmitError, setRecoverySubmitError] = useState(null);
  const [authorizingRecovery, setAuthorizingRecovery] = useState(false);
  const [recoveryAuthDetail, setRecoveryAuthDetail] = useState({
    open: false,
    loading: false,
    data: null,
    error: null,
  });

  // 5. EPR Ledger (Stage 6 Admin API)
  const [eprEntries, setEprEntries] = useState([]);
  const [eprPagination, setEprPagination] = useState({ page: 1, totalPages: 0, totalItems: 0 });
  const [eprPage, setEprPage] = useState(1);
  const [eprType, setEprType] = useState('');
  const [eprLoading, setEprLoading] = useState(false);
  const [eprDetail, setEprDetail] = useState({ open: false, loading: false, data: null, error: null });
  const [issueEprBatch, setIssueEprBatch] = useState(null);
  const [eprForm, setEprForm] = useState({
    creditAmount: '',
    creditUnit: 'EPR_CREDIT',
    conversionBasis: '',
    verifiedRecycledWeightKg: '',
    auditNotes: '',
  });
  const [eprFormError, setEprFormError] = useState(null);
  const [issuingEpr, setIssuingEpr] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    entryType: 'ADJUSTMENT',
    creditAmount: '',
    conversionBasis: '',
    reason: '',
  });
  const [adjustError, setAdjustError] = useState(null);
  const [adjusting, setAdjusting] = useState(false);

  // 6. Users & Role/Status Management
  const [users, setUsers] = useState([]);
  const [userPagination, setUserPagination] = useState({ page: 1, totalPages: 0, totalItems: 0 });
  const [userPage, setUserPage] = useState(1);
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userActiveFilter, setUserActiveFilter] = useState('');
  const [userSearchInput, setUserSearchInput] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [usersLoading, setUsersLoading] = useState(false);

  const [roleTarget, setRoleTarget] = useState(null);
  const [newRoleValue, setNewRoleValue] = useState('CITIZEN');
  const [roleReason, setRoleReason] = useState('');
  const [roleError, setRoleError] = useState(null);
  const [updatingRole, setUpdatingRole] = useState(false);

  const [statusTarget, setStatusTarget] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Loaders
  const loadStats = useCallback(async ({ signal } = {}) => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const res = await fetchAdminDashboardStats({ signal });
      setStats(res?.stats || null);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setStatsError(formatApiErrorMessage(err, 'Failed to load dashboard statistics.'));
      }
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadLogisticsMonitor = useCallback(async ({ signal } = {}) => {
    setLogisticsLoading(true);
    setLogisticsError(null);
    try {
      const [overviewRes, partnersRes] = await Promise.all([
        fetchAdminLogisticsOverview({ signal }),
        listAdminLogisticsPartners({ signal }),
      ]);
      setLogisticsOverview(overviewRes?.overview || null);
      setLogisticsPartners(partnersRes?.partners || []);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setLogisticsError(
          formatApiErrorMessage(err, 'Failed to load logistics monitoring data.')
        );
      }
    } finally {
      setLogisticsLoading(false);
    }
  }, []);

  const loadActivePartners = useCallback(async ({ signal } = {}) => {
    try {
      const res = await listAdminUsers(
        { page: 1, limit: 100, role: 'COLLECTION_PARTNER', isActive: 'true' },
        { signal }
      );
      setActivePartners(res?.users || []);
    } catch {
      // Non-fatal; partner list will show empty if unavailable
    }
  }, []);

  const loadPickups = useCallback(
    async ({ signal } = {}) => {
      setPickupsLoading(true);
      try {
        const res = await listAdminPickups(
          { page: pickupPage, limit: 10, status: pickupStatus, search: pickupSearch },
          { signal }
        );
        setPickups(res?.pickups || []);
        if (res?.pagination) setPickupPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setFeedback({
            variant: 'error',
            title: 'Failed to Load Pickups',
            message: formatApiErrorMessage(err),
          });
        }
      } finally {
        setPickupsLoading(false);
      }
    },
    [pickupPage, pickupStatus, pickupSearch]
  );

  const loadCollections = useCallback(
    async ({ signal } = {}) => {
      setCollectionsLoading(true);
      try {
        const res = await listAdminCollections(
          { page: collectionPage, limit: 10, verificationStatus: collectionStatus },
          { signal }
        );
        setCollections(res?.collections || []);
        if (res?.pagination) setCollectionPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setFeedback({
            variant: 'error',
            title: 'Failed to Load Collections',
            message: formatApiErrorMessage(err),
          });
        }
      } finally {
        setCollectionsLoading(false);
      }
    },
    [collectionPage, collectionStatus]
  );

  const loadBatches = useCallback(
    async ({ signal } = {}) => {
      setBatchesLoading(true);
      try {
        const res = await listAdminBatches(
          { page: batchPage, limit: 10, status: batchStatus },
          { signal }
        );
        setBatches(res?.batches || []);
        if (res?.pagination) setBatchPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setFeedback({
            variant: 'error',
            title: 'Failed to Load Recycling Batches',
            message: formatApiErrorMessage(err),
          });
        }
      } finally {
        setBatchesLoading(false);
      }
    },
    [batchPage, batchStatus]
  );

  const loadRecoveryAuthorizations = useCallback(
    async ({ signal } = {}) => {
      setRecoveryAuthsLoading(true);
      try {
        const res = await listAdminRecoveryAuthorizations(
          { page: recoveryAuthPage, limit: 10, status: recoveryAuthStatusFilter },
          { signal }
        );
        setRecoveryAuths(res?.authorizations || []);
        if (res?.pagination) setRecoveryAuthPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setFeedback({
            variant: 'error',
            title: 'Failed to Load Recovery Authorizations',
            message: formatApiErrorMessage(err),
          });
        }
      } finally {
        setRecoveryAuthsLoading(false);
      }
    },
    [recoveryAuthPage, recoveryAuthStatusFilter]
  );

  const loadEprLedger = useCallback(
    async ({ signal } = {}) => {
      setEprLoading(true);
      try {
        const res = await listEprLedgerEntries(
          { page: eprPage, limit: 10, entryType: eprType },
          { signal }
        );
        setEprEntries(res?.entries || []);
        if (res?.pagination) setEprPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setFeedback({
            variant: 'error',
            title: 'Failed to Load EPR Ledger',
            message: formatApiErrorMessage(err),
          });
        }
      } finally {
        setEprLoading(false);
      }
    },
    [eprPage, eprType]
  );

  const loadUsers = useCallback(
    async ({ signal } = {}) => {
      setUsersLoading(true);
      try {
        const res = await listAdminUsers(
          {
            page: userPage,
            limit: 10,
            role: userRoleFilter,
            isActive: userActiveFilter,
            search: userSearch,
          },
          { signal }
        );
        setUsers(res?.users || []);
        if (res?.pagination) setUserPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setFeedback({
            variant: 'error',
            title: 'Failed to Load Users',
            message: formatApiErrorMessage(err),
          });
        }
      } finally {
        setUsersLoading(false);
      }
    },
    [userPage, userRoleFilter, userActiveFilter, userSearch]
  );

  useEffect(() => {
    const controller = new AbortController();
    if (activeTab === 'overview') loadStats({ signal: controller.signal });
    if (activeTab === 'logistics') loadLogisticsMonitor({ signal: controller.signal });
    if (activeTab === 'pickups') {
      loadPickups({ signal: controller.signal });
      loadActivePartners({ signal: controller.signal });
    }
    if (activeTab === 'collections') loadCollections({ signal: controller.signal });
    if (activeTab === 'batches') {
      loadBatches({ signal: controller.signal });
      loadRecoveryAuthorizations({ signal: controller.signal });
    }
    if (activeTab === 'epr') loadEprLedger({ signal: controller.signal });
    if (activeTab === 'users') loadUsers({ signal: controller.signal });
    return () => controller.abort();
  }, [
    activeTab,
    loadStats,
    loadLogisticsMonitor,
    loadPickups,
    loadActivePartners,
    loadCollections,
    loadBatches,
    loadRecoveryAuthorizations,
    loadEprLedger,
    loadUsers,
  ]);

  const refreshActiveTab = () => {
    if (activeTab === 'overview') loadStats();
    if (activeTab === 'logistics') loadLogisticsMonitor();
    if (activeTab === 'pickups') {
      loadPickups();
      loadActivePartners();
    }
    if (activeTab === 'collections') loadCollections();
    if (activeTab === 'batches') {
      loadBatches();
      loadRecoveryAuthorizations();
    }
    if (activeTab === 'epr') loadEprLedger();
    if (activeTab === 'users') loadUsers();
  };

  const handleProcessExpiredTimeouts = async () => {
    setProcessingTimeouts(true);
    setFeedback(null);
    try {
      const res = await processAdminDispatchTimeouts();
      setFeedback({
        variant: 'info',
        title: 'Dispatch Timeout Sweep Complete',
        message:
          res?.message || `Processed ${res?.processedCount || 0} expired partner assignment(s).`,
      });
      await loadLogisticsMonitor();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Timeout Sweep Failed',
        message: formatApiErrorMessage(err, 'Failed to process expired partner offers.'),
      });
    } finally {
      setProcessingTimeouts(false);
    }
  };

  const handleRetryAutoDispatch = async (pickup) => {
    setRetryingPickupId(pickup.id);
    setFeedback(null);
    try {
      const res = await retryAdminPickupDispatch(pickup.id);
      setFeedback({
        variant: res?.dispatch?.assigned ? 'success' : 'info',
        title: res?.dispatch?.assigned
          ? 'Automatic Dispatch Succeeded'
          : 'No Eligible Partner Available',
        message:
          res?.message ||
          `Automatic dispatch retry completed for ${pickup.requestCode}.`,
      });
      await loadPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Auto-Dispatch Retry Failed',
        message: formatApiErrorMessage(err, 'Unable to retry automatic dispatch.'),
      });
    } finally {
      setRetryingPickupId(null);
    }
  };

  const handleOpenPickupHistory = async (pickupId) => {
    setHistoryModal({ open: true, loading: true, error: null, data: null });
    try {
      const res = await getAdminPickupHistory(pickupId);
      setHistoryModal({ open: true, loading: false, error: null, data: res });
    } catch (err) {
      setHistoryModal({
        open: true,
        loading: false,
        error: formatApiErrorMessage(err, 'Failed to load pickup logistics history.'),
        data: null,
      });
    }
  };

  // --- Action Handlers ---

  const handleAssignSubmit = async () => {
    if (!assignTarget) return;
    setAssignError(null);
    if (!assignPartnerId) {
      setAssignError('Please select an active Collection Partner.');
      return;
    }
    if (!assignReason || assignReason.trim().length < 5) {
      setAssignError('Assignment reason must be at least 5 characters.');
      return;
    }
    setAssigning(true);
    setFeedback(null);
    try {
      const res = await assignAdminPickup(assignTarget.id, {
        partnerId: assignPartnerId,
        reason: assignReason,
      });
      setFeedback({
        variant: 'success',
        title: 'Partner Assignment Saved',
        message: res?.message || 'Pickup partner assignment logged.',
      });
      setAssignTarget(null);
      setAssignReason('');
      await loadPickups();
    } catch (err) {
      setAssignError(formatApiErrorMessage(err, 'Failed to assign collection partner.'));
    } finally {
      setAssigning(false);
    }
  };

  const handleReviewCollectionSubmit = async () => {
    if (!reviewCollectionTarget) return;
    setReviewCollectionError(null);
    if (!reviewCollectionReason || reviewCollectionReason.trim().length < 5) {
      setReviewCollectionError('A review reason of at least 5 characters is required.');
      return;
    }
    setReviewingCollection(true);
    setFeedback(null);
    try {
      const res = await reviewAdminCollection(reviewCollectionTarget.id, {
        decision: reviewCollectionDecision,
        reason: reviewCollectionReason,
      });
      setFeedback({
        variant: 'success',
        title: 'Collection Record Reviewed',
        message: res?.message || `Collection marked ${reviewCollectionDecision}.`,
      });
      setReviewCollectionTarget(null);
      setReviewCollectionReason('');
      await loadCollections();
    } catch (err) {
      setReviewCollectionError(formatApiErrorMessage(err, 'Unable to review collection record.'));
    } finally {
      setReviewingCollection(false);
    }
  };

  const handleReviewBatchSubmit = async () => {
    if (!reviewBatchTarget || reviewingBatch) return;
    setReviewBatchError(null);

    const validation = validateBatchReviewSubmission({
      batch: reviewBatchTarget,
      decision: reviewBatchDecision,
      reason: reviewBatchReason,
      confirmRejection: reviewBatchConfirmRejection,
    });
    if (!validation.ok) {
      setReviewBatchError(validation.error);
      return;
    }

    setReviewingBatch(true);
    setFeedback(null);
    try {
      const res = await reviewAdminBatch(reviewBatchTarget.id, {
        decision: validation.decision,
        reason: validation.reason,
      });
      setFeedback({
        variant: 'success',
        title: 'Recycling Batch Reviewed',
        message: res?.message || `Batch marked ${validation.decision}.`,
      });
      setReviewBatchTarget(null);
      setReviewBatchDecision('');
      setReviewBatchReason('');
      setReviewBatchConfirmRejection(false);
      await loadBatches();
    } catch (err) {
      setReviewBatchError(formatApiErrorMessage(err, 'Unable to review recycling batch.'));
    } finally {
      setReviewingBatch(false);
    }
  };

  const openAuthorizeRecoveryModal = async (batch) => {
    setRecoveryReason('');
    setRecoveryConfirmed(false);
    setRecoverySubmitError(null);
    setRecoveryModal({
      open: true,
      batch,
      loading: true,
      eligibility: null,
      error: null,
    });

    try {
      const res = await getAdminBatchRecoveryEligibility(batch.id);
      setRecoveryModal({
        open: true,
        batch,
        loading: false,
        eligibility: res?.eligibility || null,
        error: null,
      });
    } catch (err) {
      setRecoveryModal({
        open: true,
        batch,
        loading: false,
        eligibility: null,
        error: formatApiErrorMessage(err, 'Unable to evaluate recovery eligibility.'),
      });
    }
  };

  const closeAuthorizeRecoveryModal = () => {
    if (authorizingRecovery) return;
    setRecoveryModal({
      open: false,
      batch: null,
      loading: false,
      eligibility: null,
      error: null,
    });
    setRecoveryReason('');
    setRecoveryConfirmed(false);
    setRecoverySubmitError(null);
  };

  const handleAuthorizeRecoverySubmit = async () => {
    if (!recoveryModal.batch || !recoveryModal.eligibility?.eligible || authorizingRecovery) {
      return;
    }
    setRecoverySubmitError(null);

    if (!recoveryReason || recoveryReason.trim().length < 5) {
      setRecoverySubmitError('A mandatory recovery reason of at least 5 characters is required.');
      return;
    }
    if (!recoveryConfirmed) {
      setRecoverySubmitError(
        'Please check the confirmation box acknowledging that the original rejected batch remains preserved.'
      );
      return;
    }

    setAuthorizingRecovery(true);
    setFeedback(null);
    try {
      const res = await authorizeAdminBatchReprocessing(recoveryModal.batch.id, {
        reason: recoveryReason,
      });
      setFeedback({
        variant: 'success',
        title: 'Reprocessing Recovery Authorized',
        message:
          res?.message ||
          `Recovery authorized for rejected batch ${recoveryModal.batch.batchCode}.`,
      });
      setRecoveryModal({
        open: false,
        batch: null,
        loading: false,
        eligibility: null,
        error: null,
      });
      setRecoveryReason('');
      setRecoveryConfirmed(false);
      await Promise.all([loadBatches(), loadRecoveryAuthorizations()]);
    } catch (err) {
      setRecoverySubmitError(
        formatApiErrorMessage(err, 'Unable to authorize reprocessing recovery.')
      );
    } finally {
      setAuthorizingRecovery(false);
    }
  };

  const handleIssueEprSubmit = async (e) => {
    e.preventDefault();
    if (!issueEprBatch) return;
    setEprFormError(null);
    const amountVal = Number(eprForm.creditAmount);
    if (!Number.isFinite(amountVal) || amountVal <= 0) {
      setEprFormError('creditAmount must be a positive number.');
      return;
    }
    if (!eprForm.conversionBasis || eprForm.conversionBasis.trim().length < 5) {
      setEprFormError('conversionBasis must clearly document how credits were calculated (min 5 chars).');
      return;
    }
    setIssuingEpr(true);
    setFeedback(null);
    try {
      const res = await issueEprCredits({
        recyclingBatchId: issueEprBatch.id,
        creditAmount: amountVal,
        creditUnit: eprForm.creditUnit,
        conversionBasis: eprForm.conversionBasis,
        verifiedRecycledWeightKg: eprForm.verifiedRecycledWeightKg,
        auditNotes: eprForm.auditNotes,
      });
      setFeedback({
        variant: 'success',
        title: 'EPR Credits Issued',
        message: `Immutable ledger entry ${res?.ledgerEntry?.transactionReference || ''} recorded.`,
      });
      setIssueEprBatch(null);
      setEprForm({
        creditAmount: '',
        creditUnit: 'EPR_CREDIT',
        conversionBasis: '',
        verifiedRecycledWeightKg: '',
        auditNotes: '',
      });
      await loadBatches();
      if (activeTab === 'epr') await loadEprLedger();
    } catch (err) {
      setEprFormError(formatApiErrorMessage(err, 'Failed to issue EPR credits.'));
    } finally {
      setIssuingEpr(false);
    }
  };

  const handleAdjustEprSubmit = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjustError(null);
    if (!adjustForm.reason || adjustForm.reason.trim().length < 5) {
      setAdjustError('Audit reason must be at least 5 characters.');
      return;
    }
    if (adjustForm.entryType === 'ADJUSTMENT' && (!adjustForm.creditAmount || Number(adjustForm.creditAmount) === 0)) {
      setAdjustError('Provide a non-zero creditAmount for ADJUSTMENT entries.');
      return;
    }
    setAdjusting(true);
    setFeedback(null);
    try {
      const res = await adjustEprLedgerEntry(adjustTarget.id, adjustForm);
      setFeedback({
        variant: 'success',
        title: `EPR ${adjustForm.entryType} Recorded`,
        message: res?.message || 'Linked audit entry appended.',
      });
      setAdjustTarget(null);
      setAdjustForm({ entryType: 'ADJUSTMENT', creditAmount: '', conversionBasis: '', reason: '' });
      await loadEprLedger();
    } catch (err) {
      setAdjustError(formatApiErrorMessage(err, 'Failed to record ledger adjustment.'));
    } finally {
      setAdjusting(false);
    }
  };

  const handleRoleChangeConfirm = async () => {
    if (!roleTarget) return;
    setRoleError(null);
    if (newRoleValue === roleTarget.role) {
      setRoleError(`Select a different role — this user is already ${roleTarget.role}.`);
      return;
    }
    if (!roleReason || roleReason.trim().length < 5) {
      setRoleError('A role change reason of at least 5 characters is required.');
      return;
    }
    setUpdatingRole(true);
    setFeedback(null);
    try {
      const res = await changeAdminUserRole(roleTarget.id, {
        role: newRoleValue,
        reason: roleReason,
      });
      setFeedback({
        variant: 'success',
        title: 'User Role Updated',
        message: res?.message || `Role updated to ${newRoleValue}.`,
      });
      setRoleTarget(null);
      setRoleReason('');
      await Promise.all([loadUsers(), loadStats()]);
    } catch (err) {
      setRoleError(formatApiErrorMessage(err, 'Failed to update user role.'));
    } finally {
      setUpdatingRole(false);
    }
  };

  const handleStatusChangeConfirm = async () => {
    if (!statusTarget) return;
    setStatusError(null);
    if (!statusReason || statusReason.trim().length < 5) {
      setStatusError('A status change reason of at least 5 characters is required.');
      return;
    }
    setUpdatingStatus(true);
    setFeedback(null);
    try {
      const nextIsActive = !statusTarget.isActive;
      const res = await changeAdminUserStatus(statusTarget.id, {
        isActive: nextIsActive,
        reason: statusReason,
      });
      setFeedback({
        variant: 'success',
        title: `Account ${nextIsActive ? 'Activated' : 'Deactivated'}`,
        message: res?.message || 'User account status updated and logged.',
      });
      setStatusTarget(null);
      setStatusReason('');
      await Promise.all([loadUsers(), loadStats()]);
    } catch (err) {
      setStatusError(formatApiErrorMessage(err, 'Failed to update account status.'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const [togglingAutomation, setTogglingAutomation] = useState(false);
  const [scanningJourneys, setScanningJourneys] = useState(false);
  const [showLogisticsSimulation, setShowLogisticsSimulation] = useState(false);
  const [showGovernanceSettings, setShowGovernanceSettings] = useState(false);
  const [governanceForm, setGovernanceForm] = useState({
    defaultServiceRadiusKm: '25',
    maxActiveJobsPerPartner: '5',
    acceptanceTimeoutMinutes: '30',
    journeyStartDelayMinutes: '30',
    pickupTransitDelayMinutes: '90',
    deliveryTransitDelayMinutes: '120',
    staleLocationThresholdMinutes: '15',
  });
  const [savingGovernance, setSavingGovernance] = useState(false);
  const [resolveExceptionTarget, setResolveExceptionTarget] = useState(null);
  const [resolveExceptionNotes, setResolveExceptionNotes] = useState('');
  const [resolvingException, setResolvingException] = useState(false);

  // AI Agent Audit states inside Admin inspection/review modals
  const [collectionAiReport, setCollectionAiReport] = useState(null);
  const [collectionAiLoading, setCollectionAiLoading] = useState(false);
  const [collectionAiError, setCollectionAiError] = useState(null);

  const [batchAiReport, setBatchAiReport] = useState(null);
  const [batchAiLoading, setBatchAiLoading] = useState(false);
  const [batchAiError, setBatchAiError] = useState(null);

  const [eprAiReport, setEprAiReport] = useState(null);
  const [eprAiLoading, setEprAiLoading] = useState(false);
  const [eprAiError, setEprAiError] = useState(null);

  useEffect(() => {
    const ds = logisticsOverview?.dispatchSettings;
    if (ds) {
      setGovernanceForm({
        defaultServiceRadiusKm: String(ds.defaultServiceRadiusKm ?? 25),
        maxActiveJobsPerPartner: String(ds.maxActiveJobsPerPartner ?? 5),
        acceptanceTimeoutMinutes: String(ds.acceptanceTimeoutMinutes ?? 30),
        journeyStartDelayMinutes: String(ds.journeyStartDelayMinutes ?? 30),
        pickupTransitDelayMinutes: String(ds.pickupTransitDelayMinutes ?? 90),
        deliveryTransitDelayMinutes: String(ds.deliveryTransitDelayMinutes ?? 120),
        staleLocationThresholdMinutes: String(ds.staleLocationThresholdMinutes ?? 15),
      });
    }
  }, [logisticsOverview]);

  const handleSaveGovernanceSettings = async (e) => {
    e.preventDefault();
    if (savingGovernance) return;
    setSavingGovernance(true);
    setFeedback(null);
    try {
      const res = await updateAdminLogisticsAutomation({
        defaultServiceRadiusKm: Number(governanceForm.defaultServiceRadiusKm),
        maxActiveJobsPerPartner: Number(governanceForm.maxActiveJobsPerPartner),
        acceptanceTimeoutMinutes: Number(governanceForm.acceptanceTimeoutMinutes),
        journeyStartDelayMinutes: Number(governanceForm.journeyStartDelayMinutes),
        pickupTransitDelayMinutes: Number(governanceForm.pickupTransitDelayMinutes),
        deliveryTransitDelayMinutes: Number(governanceForm.deliveryTransitDelayMinutes),
        staleLocationThresholdMinutes: Number(governanceForm.staleLocationThresholdMinutes),
      });
      setFeedback({
        variant: 'success',
        title: 'Automation Governance Updated',
        message: res?.message || 'Dispatch & Live Logistics SLA governance thresholds saved.',
      });
      await loadLogisticsMonitor();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Governance Update Failed',
        message: formatApiErrorMessage(err, 'Unable to save automation governance settings.'),
      });
    } finally {
      setSavingGovernance(false);
    }
  };

  const handleRunCollectionVerificationAi = async (record) => {
    if (!record?.id) return;
    setCollectionAiError(null);
    setCollectionAiLoading(true);
    try {
      const res = await verifyCollectionWithAi({
        collectionRecordId: record.id,
        pickupId: record.pickup?.id,
        requestCode: record.pickup?.requestCode,
        question: `Audit collection record ${record.id} (${record.pickup?.requestCode || ''}) for weight variance, photo proof presence, device items, and duplicate collection risks.`,
      });
      setCollectionAiReport(res?.data || null);
    } catch (err) {
      setCollectionAiError(formatApiErrorMessage(err, 'Unable to run Verification Agent analysis.'));
    } finally {
      setCollectionAiLoading(false);
    }
  };

  const handleRunBatchAi = async (batch) => {
    if (!batch?.id) return;
    setBatchAiError(null);
    setBatchAiLoading(true);
    try {
      const res = await analyzeRecyclingWithAi({
        batchId: batch.id,
        batchCode: batch.batchCode,
        question: `Analyze mass balance, recovery ratio, residue ratio, and verification readiness for batch ${batch.batchCode}.`,
      });
      setBatchAiReport(res?.data || null);
    } catch (err) {
      setBatchAiError(formatApiErrorMessage(err, 'Unable to run Recycling Agent analysis.'));
    } finally {
      setBatchAiLoading(false);
    }
  };

  const handleRunEprComplianceAi = async (batch) => {
    if (!batch?.id) return;
    setEprAiError(null);
    setEprAiLoading(true);
    try {
      const res = await analyzeEprWithAi({
        batchId: batch.id,
        batchCode: batch.batchCode,
        conversionFactorPerKg:
          eprForm.creditAmount && batch.recoveredWeightKg > 0
            ? Number((Number(eprForm.creditAmount) / Number(batch.recoveredWeightKg)).toFixed(4))
            : 1.0,
        conversionBasis:
          eprForm.conversionBasis ||
          'Configurable Administrator Preview (1.0 credit per verified recovered kg)',
        question: `Audit EPR credit issuance eligibility, verified weight basis, and double-issuance protection for batch ${batch.batchCode}.`,
      });
      setEprAiReport(res?.data || null);
    } catch (err) {
      setEprAiError(formatApiErrorMessage(err, 'Unable to run EPR Compliance Agent analysis.'));
    } finally {
      setEprAiLoading(false);
    }
  };

  const handleToggleLogisticsAutomation = async () => {
    if (!logisticsOverview || togglingAutomation) return;
    const currentPaused = Boolean(logisticsOverview.dispatchSettings?.automationPaused);
    setTogglingAutomation(true);
    setFeedback(null);
    try {
      const res = await updateAdminLogisticsAutomation({
        automationPaused: !currentPaused,
      });
      setFeedback({
        variant: 'info',
        title: res?.dispatchSettings?.automationPaused
          ? 'Dispatch Automation Paused'
          : 'Dispatch Automation Resumed',
        message: res?.message,
      });
      await loadLogisticsMonitor();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Automation Update Failed',
        message: formatApiErrorMessage(err, 'Failed to update automation setting.'),
      });
    } finally {
      setTogglingAutomation(false);
    }
  };

  const handleScanActiveJourneys = async () => {
    if (scanningJourneys) return;
    setScanningJourneys(true);
    setFeedback(null);
    try {
      const res = await scanAdminActiveJourneys();
      setFeedback({
        variant: 'info',
        title: 'Autonomous Journey Scan Complete',
        message: res?.message,
      });
      await loadLogisticsMonitor();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Journey Scan Failed',
        message: formatApiErrorMessage(err, 'Unable to run autonomous journey scan.'),
      });
    } finally {
      setScanningJourneys(false);
    }
  };

  const handleConfirmResolveException = async () => {
    if (!resolveExceptionTarget || resolvingException) return;
    if (!resolveExceptionNotes || resolveExceptionNotes.trim().length < 3) {
      setFeedback({
        variant: 'error',
        title: 'Resolution Notes Required',
        message: 'Provide at least 3 characters describing how the exception was resolved.',
      });
      return;
    }
    setResolvingException(true);
    setFeedback(null);
    try {
      const res = await resolveAdminPickupException(resolveExceptionTarget.id, {
        resolutionNotes: resolveExceptionNotes,
      });
      setFeedback({
        variant: 'success',
        title: 'Logistics Exception Resolved',
        message: res?.message,
      });
      setResolveExceptionTarget(null);
      setResolveExceptionNotes('');
      await loadLogisticsMonitor();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Resolve Exception',
        message: formatApiErrorMessage(err, 'Failed to resolve logistics exception.'),
      });
    } finally {
      setResolvingException(false);
    }
  };

  return (
    <WorkspaceShell
      portalName="Administrator Console"
      navItems={NAV_ITEMS}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      headerActions={
        <Button variant="secondary" size="sm" onClick={refreshActiveTab}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </Button>
      }
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
          EcoTrack Administration &amp; Verification
        </h1>
        <p className="mt-1 text-sm text-[#25343A]/75 dark:text-[#A9BEC0]">
          Monitor live PostgreSQL totals, dispatch collection partners, verify weights and batches, audit EPR credits, and manage user roles.
        </p>
      </div>

      {feedback && (
        <StatusNotice
          variant={feedback.variant}
          title={feedback.title}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* TAB 1: OVERVIEW (LIVE DATABASE STATISTICS) */}
      {activeTab === 'overview' && (
        <>
          {statsError && <StatusNotice variant="error" message={statsError} />}
          {statsLoading ? (
            <LoadingState label="Aggregating live PostgreSQL metrics..." />
          ) : stats ? (
            <div className="space-y-6">
              {/* Top 5 KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Total Users</p>
                  <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                    {stats.users.total}
                  </p>
                  <p className="mt-1 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                    {stats.users.active} active · {stats.users.inactive} inactive
                  </p>
                </Card>

                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Pickup Requests</p>
                  <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                    {stats.pickupRequests.total}
                  </p>
                  <p className="mt-1 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                    {stats.pickupRequests.pending} pending · {stats.pickupRequests.assigned} assigned
                  </p>
                </Card>

                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Collections Review</p>
                  <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                    {stats.collectionRecords.pendingVerification}
                  </p>
                  <p className="mt-1 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                    {stats.collectionRecords.verified} verified · {stats.collectionRecords.rejected} rejected
                  </p>
                </Card>

                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Recycling Batches</p>
                  <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                    {stats.recycling.totalBatches}
                  </p>
                  <p className="mt-1 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                    {stats.recycling.completed} awaiting verify · {stats.recycling.verified} verified
                  </p>
                </Card>

                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Net EPR Balance</p>
                  <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                    {Number(stats.epr.netCreditBalance).toFixed(2)}
                  </p>
                  <p className="mt-1 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Issued {stats.epr.totalCreditsIssued} · Rev {stats.epr.totalReversals}
                  </p>
                </Card>
              </div>

              {/* Detailed Breakdown Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card className="space-y-3">
                  <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Operational Pipeline Breakdown
                  </h2>
                  <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                    <div>Citizens: <strong className="font-mono">{stats.users.citizens}</strong></div>
                    <div>Collection Partners: <strong className="font-mono">{stats.users.collectionPartners}</strong></div>
                    <div>Recyclers: <strong className="font-mono">{stats.users.recyclers}</strong></div>
                    <div>Administrators: <strong className="font-mono">{stats.users.admins}</strong></div>
                    <div>Pickups Collected: <strong className="font-mono">{stats.pickupRequests.collected}</strong></div>
                    <div>Pickups Recycled: <strong className="font-mono">{stats.pickupRequests.recycled}</strong></div>
                    <div>Pickups Cancelled: <strong className="font-mono">{stats.pickupRequests.cancelled}</strong></div>
                    <div>Batches In Progress: <strong className="font-mono">{stats.recycling.inProgress}</strong></div>
                  </div>
                </Card>

                <Card className="space-y-3">
                  <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    EPR Ledger Accounting Summary
                  </h2>
                  <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                    <div>Credits Issued: <strong className="font-mono">{stats.epr.totalCreditsIssued}</strong> ({stats.epr.creditIssuedCount} entries)</div>
                    <div>Adjustments: <strong className="font-mono">{stats.epr.totalAdjustments}</strong> ({stats.epr.adjustmentCount} entries)</div>
                    <div>Reversals: <strong className="font-mono">{stats.epr.totalReversals}</strong> ({stats.epr.reversalCount} entries)</div>
                    <div>Net Credit Balance: <strong className="font-mono text-[#087F8C] dark:text-[#54D6BE]">{stats.epr.netCreditBalance}</strong></div>
                  </div>
                </Card>
              </div>
            </div>
          ) : (
            <EmptyState title="No statistics available" description="Connect to the running backend to view live PostgreSQL aggregates." />
          )}
        </>
      )}

      {/* TAB 1B: STAGE 9 & LIVE LOGISTICS MONITOR */}
      {activeTab === 'logistics' && (
        <div className="space-y-6">
          {logisticsError && <StatusNotice variant="error" message={logisticsError} />}

          {logisticsLoading ? (
            <LoadingState label="Loading live dispatch & delivery monitoring..." />
          ) : logisticsOverview ? (
            <>
              {/* Autonomous Journey Monitor & Dispatch Automation Control Bar */}
              <Card padding="p-4" className="border-[#087F8C]/35 bg-[#F5F9F8] dark:bg-[#172226]">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[#123F46] dark:text-[#EAF3F3]">
                        Autonomous Dispatch &amp; Live Journey Monitor
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          logisticsOverview.dispatchSettings?.automationPaused
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {logisticsOverview.dispatchSettings?.automationPaused
                          ? 'AUTOMATION PAUSED'
                          : 'AUTOMATION ACTIVE'}
                      </span>
                      <span className="text-[11px] font-mono text-[#25343A]/70 dark:text-[#A9BEC0]">
                        Stale GPS threshold:{' '}
                        {logisticsOverview.dispatchSettings?.staleLocationThresholdMinutes ?? 15}m
                      </span>
                    </div>
                    <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                      Monitor real-time citizen-to-recycler journeys, scan for SLA delays or stale partner GPS, pause/resume automatic dispatch, or resolve journey exceptions.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={scanningJourneys}
                      onClick={handleScanActiveJourneys}
                    >
                      {scanningJourneys ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Radio className="w-3.5 h-3.5" />
                      )}
                      <span>Run Autonomous Journey Scan</span>
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={togglingAutomation}
                      onClick={handleToggleLogisticsAutomation}
                    >
                      {togglingAutomation ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : logisticsOverview.dispatchSettings?.automationPaused ? (
                        <Play className="w-3.5 h-3.5" />
                      ) : (
                        <Pause className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {logisticsOverview.dispatchSettings?.automationPaused
                          ? 'Resume Automation'
                          : 'Pause Automation'}
                      </span>
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleProcessExpiredTimeouts}
                      disabled={processingTimeouts}
                    >
                      {processingTimeouts ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      <span>Process Expired Offers</span>
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowGovernanceSettings((s) => !s)}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>
                        {showGovernanceSettings ? 'Hide SLA Settings' : 'Governance & SLA'}
                      </span>
                    </Button>

                    <button
                      type="button"
                      onClick={() => setShowLogisticsSimulation((s) => !s)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-amber-400/80 dark:border-amber-600/70 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300 hover:bg-amber-100/80 transition-colors cursor-pointer"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>
                        {showLogisticsSimulation
                          ? 'Hide Academic Demo'
                          : 'Academic Simulation Demo'}
                      </span>
                    </button>
                  </div>
                </div>
              </Card>

              {showGovernanceSettings && (
                <Card className="space-y-4 border-[#087F8C]/35">
                  <div>
                    <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Autonomous Dispatch &amp; Live Logistics SLA Governance Thresholds
                    </h3>
                    <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                      Configure PostgreSQL-persisted radius, capacity, acceptance timeout, journey SLA thresholds, and GPS staleness rules used by the Dispatch Agent and Live Logistics Agent.
                    </p>
                  </div>
                  <form onSubmit={handleSaveGovernanceSettings} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <InputField
                        id="gov-radius"
                        label="Default Service Radius (km)"
                        type="number"
                        value={governanceForm.defaultServiceRadiusKm}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, defaultServiceRadiusKm: val }))
                        }
                      />
                      <InputField
                        id="gov-max-jobs"
                        label="Max Active Jobs / Partner"
                        type="number"
                        value={governanceForm.maxActiveJobsPerPartner}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, maxActiveJobsPerPartner: val }))
                        }
                      />
                      <InputField
                        id="gov-accept-timeout"
                        label="Offer Acceptance Timeout (min)"
                        type="number"
                        value={governanceForm.acceptanceTimeoutMinutes}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, acceptanceTimeoutMinutes: val }))
                        }
                      />
                      <InputField
                        id="gov-stale-gps"
                        label="Stale GPS Threshold (min)"
                        type="number"
                        value={governanceForm.staleLocationThresholdMinutes}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, staleLocationThresholdMinutes: val }))
                        }
                      />
                      <InputField
                        id="gov-start-delay"
                        label="Journey Start SLA (min)"
                        type="number"
                        value={governanceForm.journeyStartDelayMinutes}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, journeyStartDelayMinutes: val }))
                        }
                      />
                      <InputField
                        id="gov-pickup-delay"
                        label="Pickup Transit SLA (min)"
                        type="number"
                        value={governanceForm.pickupTransitDelayMinutes}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, pickupTransitDelayMinutes: val }))
                        }
                      />
                      <InputField
                        id="gov-delivery-delay"
                        label="Delivery Transit SLA (min)"
                        type="number"
                        value={governanceForm.deliveryTransitDelayMinutes}
                        onChange={(val) =>
                          setGovernanceForm((p) => ({ ...p, deliveryTransitDelayMinutes: val }))
                        }
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" variant="primary" size="sm" disabled={savingGovernance}>
                        {savingGovernance && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Save Governance Thresholds</span>
                      </Button>
                    </div>
                  </form>
                </Card>
              )}

              {showLogisticsSimulation && <LogisticsSimulationPanel />}

              {logisticsOverview.overdueAssignments > 0 && (
                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        {logisticsOverview.overdueAssignments} Overdue Partner Assignment(s) Detected
                      </p>
                      <p className="opacity-85 mt-0.5">
                        Partner acceptance deadline elapsed without response. Run the timeout sweep to automatically reassign to the next eligible partner.
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleProcessExpiredTimeouts}
                    disabled={processingTimeouts}
                  >
                    {processingTimeouts ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    <span>Process Expired Offers</span>
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                <Card>
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">Unassigned</p>
                  <p className="mt-1.5 text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
                    {logisticsOverview.unassignedRequests}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Reassignment Needed
                  </p>
                  <p className="mt-1.5 text-2xl font-bold font-mono text-amber-700 dark:text-amber-300">
                    {logisticsOverview.reassignmentRequired}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Pending Accept
                  </p>
                  <p className="mt-1.5 text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
                    {logisticsOverview.assignedPendingAcceptance}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Active Pickup
                  </p>
                  <p className="mt-1.5 text-2xl font-bold font-mono text-[#087F8C] dark:text-[#54D6BE]">
                    {logisticsOverview.acceptedPickups + logisticsOverview.pickupsInProgress}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Delivery In Progress
                  </p>
                  <p className="mt-1.5 text-2xl font-bold font-mono text-[#087F8C] dark:text-[#54D6BE]">
                    {logisticsOverview.collectedPendingDelivery +
                      logisticsOverview.deliveriesInProgress}
                  </p>
                </Card>
                <Card>
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Stalled / Exceptions
                  </p>
                  <p className="mt-1.5 text-2xl font-bold font-mono text-red-700 dark:text-red-400">
                    {logisticsOverview.interventionRequiredCount ?? 0}
                  </p>
                </Card>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Verified Deliveries / Recycled
                  </p>
                  <p className="mt-1.5 text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400">
                    {logisticsOverview.verifiedDeliveries} verified ·{' '}
                    {logisticsOverview.recycledRequests} recycled
                  </p>
                </Card>
                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Partner Fleet &amp; GPS Freshness
                  </p>
                  <p className="mt-1.5 text-xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
                    {logisticsOverview.partners.available} avail ·{' '}
                    {logisticsOverview.partners.locationSharingEnabled ?? 0} sharing GPS ·{' '}
                    {logisticsOverview.partners.staleLocation ?? 0} stale
                  </p>
                </Card>
                <Card>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Delivery Verification Records
                  </p>
                  <p className="mt-1.5 text-xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
                    {logisticsOverview.deliveries.verified} verified ·{' '}
                    {logisticsOverview.deliveries.rejected} rejected
                  </p>
                </Card>
              </div>

              {/* Active Journeys & Live Exception Monitor Table */}
              <Card padding="p-0" className="overflow-hidden">
                <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C]">
                  <h3 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Active Pickup &amp; Delivery Journeys (Live Logistics Agent Evaluation)
                  </h3>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                    Real-time milestone progression, partner GPS telemetry state, deterministic delay risk, and intervention controls.
                  </p>
                </div>
                {Array.isArray(logisticsOverview.activeJourneys) &&
                logisticsOverview.activeJourneys.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          <th className="py-3.5 px-6">Request &amp; Status</th>
                          <th className="py-3.5 px-6">Assigned Partner &amp; GPS</th>
                          <th className="py-3.5 px-6">Milestone Progress</th>
                          <th className="py-3.5 px-6">Risk &amp; Observed Condition</th>
                          <th className="py-3.5 px-6 text-right">Intervention</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                        {logisticsOverview.activeJourneys.map((journey) => (
                          <tr
                            key={journey.id}
                            className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70"
                          >
                            <td className="py-3.5 px-6 whitespace-nowrap">
                              <p className="font-mono font-bold text-[#123F46] dark:text-[#EAF3F3]">
                                {journey.requestCode}
                              </p>
                              <div className="mt-1">
                                <StatusIndicator status={journey.status} />
                              </div>
                            </td>
                            <td className="py-3.5 px-6">
                              <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                                {journey.assignedPartner?.fullName || 'Unassigned'}
                              </p>
                              <p className="text-[11px] font-mono text-[#25343A]/70 dark:text-[#A9BEC0]">
                                {journey.partnerLiveLocation?.trackingState || 'UNASSIGNED'}
                                {journey.partnerLiveLocation?.ageMinutes !== null &&
                                journey.partnerLiveLocation?.ageMinutes !== undefined
                                  ? ` (${journey.partnerLiveLocation.ageMinutes}m ago)`
                                  : ''}
                              </p>
                            </td>
                            <td className="py-3.5 px-6 font-mono">
                              <span className="font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                                {journey.completedMilestoneCount} / {journey.totalMilestoneCount}
                              </span>
                              <span className="block text-[11px] font-sans text-[#25343A]/70 dark:text-[#A9BEC0]">
                                {journey.serviceArea || journey.pickupAddress}
                              </span>
                            </td>
                            <td className="py-3.5 px-6 max-w-md">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase mr-2 ${
                                  journey.riskLevel === 'HIGH'
                                    ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                    : journey.riskLevel === 'MEDIUM'
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                }`}
                              >
                                {journey.riskLevel}
                              </span>
                              <span className="text-[#25343A]/85 dark:text-[#A9BEC0]">
                                {journey.potentialIssue}
                              </span>
                              {journey.exceptionResolvedAt && (
                                <span className="block mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                  Resolved: {journey.exceptionResolutionNotes}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-6 text-right whitespace-nowrap space-x-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenPickupHistory(journey.id)}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Timeline</span>
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setResolveExceptionTarget(journey);
                                  setResolveExceptionNotes(
                                    journey.exceptionResolutionNotes || ''
                                  );
                                }}
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Resolve Exception</span>
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState
                    title="No active journeys in progress"
                    description="All current pickup requests have completed recycling or been closed."
                  />
                )}
              </Card>

              {/* Partner Availability & Workload Table */}
              <Card padding="p-0" className="overflow-hidden">
                <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C]">
                  <h3 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Collection Partner Readiness, GPS Freshness &amp; Active Workload
                  </h3>
                  <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                    Real-time availability, service coverage, browser GPS sharing toggle, staleness, and concurrent job load.
                  </p>
                </div>
                {logisticsPartners.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          <th className="py-3.5 px-6">Partner</th>
                          <th className="py-3.5 px-6">Account &amp; Availability</th>
                          <th className="py-3.5 px-6">Service Area &amp; Radius</th>
                          <th className="py-3.5 px-6">Browser GPS &amp; Freshness</th>
                          <th className="py-3.5 px-6 text-right">Active / Cap</th>
                          <th className="py-3.5 px-6 text-right">Verified Deliveries</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                        {logisticsPartners.map((partner) => (
                          <tr
                            key={partner.id}
                            className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70"
                          >
                            <td className="py-3.5 px-6">
                              <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                                {partner.fullName}
                              </p>
                              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">
                                {partner.email}
                              </p>
                            </td>
                            <td className="py-3.5 px-6 whitespace-nowrap space-x-1.5">
                              <StatusIndicator
                                status={partner.isActive ? partner.availabilityStatus : 'INACTIVE'}
                              />
                            </td>
                            <td className="py-3.5 px-6">
                              <span>{partner.serviceArea || 'Not set'}</span>
                              <span className="block font-mono text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                                Radius: {partner.serviceRadiusKm} km
                              </span>
                            </td>
                            <td className="py-3.5 px-6 font-mono">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold ${
                                    partner.locationSharingEnabled
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {partner.locationSharingEnabled ? 'SHARING ON' : 'SHARING OFF'}
                                </span>
                                {partner.hasCoordinates && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold ${
                                      partner.isLocationStale
                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    }`}
                                  >
                                    {partner.isLocationStale
                                      ? `STALE (${partner.locationAgeMinutes ?? '?'}m)`
                                      : 'LIVE'}
                                  </span>
                                )}
                              </div>
                              {partner.hasCoordinates ? (
                                <span className="block mt-1 text-[#087F8C] dark:text-[#54D6BE]">
                                  {partner.latitude.toFixed(3)}, {partner.longitude.toFixed(3)}
                                </span>
                              ) : (
                                <span className="block mt-1 text-[#25343A]/55 dark:text-[#A9BEC0]/65">
                                  No GPS coordinates
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-6 text-right font-mono font-semibold">
                              {partner.activeJobsCount} / {partner.maxActiveJobs}
                            </td>
                            <td className="py-3.5 px-6 text-right font-mono">
                              {partner.completedDeliveries}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState
                    title="No collection partners registered"
                    description="Promote an active Citizen account to COLLECTION_PARTNER on the Users & Roles tab."
                  />
                )}
              </Card>

              <ConfirmDialog
                open={Boolean(resolveExceptionTarget)}
                title={`Resolve Logistics Exception — ${resolveExceptionTarget?.requestCode || ''}`}
                description="Record an auditable administrator resolution note on this pickup journey and notify the citizen and assigned partner."
                confirmLabel="Save Resolution"
                loading={resolvingException}
                onConfirm={handleConfirmResolveException}
                onCancel={() => {
                  setResolveExceptionTarget(null);
                  setResolveExceptionNotes('');
                }}
              >
                <InputField
                  id="resolve-exception-notes"
                  label="Administrator Resolution Notes"
                  placeholder="e.g., Confirmed partner is on-site; traffic delay cleared"
                  value={resolveExceptionNotes}
                  onChange={setResolveExceptionNotes}
                  required
                />
              </ConfirmDialog>
            </>
          ) : (
            <EmptyState
              title="Logistics monitor unavailable"
              description="Refresh to load live PostgreSQL logistics telemetry."
            />
          )}
        </div>
      )}

      {/* TAB 2: PICKUP ASSIGNMENT */}
      {activeTab === 'pickups' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Citizen Pickup Requests &amp; Partner Dispatch
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                Inspect automatic dispatch history, retry auto-dispatch on unassigned requests, or manually assign/reassign partners with an audit reason.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPickupPage(1);
                  setPickupSearch(pickupSearchInput.trim());
                }}
                className="flex items-center gap-2"
              >
                <div className="relative w-48">
                  <Search className="w-4 h-4 text-[#25343A]/45 dark:text-[#A9BEC0]/70 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={pickupSearchInput}
                    onChange={(e) => setPickupSearchInput(e.target.value)}
                    placeholder="Search code, citizen..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm">Search</Button>
              </form>
              <select
                value={pickupStatus}
                onChange={(e) => {
                  setPickupStatus(e.target.value);
                  setPickupPage(1);
                }}
                aria-label="Filter pickups by status"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                <option value="">All Statuses</option>
                {ADMIN_PICKUP_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
          </div>

          {pickupsLoading ? (
            <LoadingState label="Loading pickup requests..." />
          ) : pickups.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      <th className="py-3.5 px-6">Request</th>
                      <th className="py-3.5 px-6">Citizen</th>
                      <th className="py-3.5 px-6">Category &amp; Devices</th>
                      <th className="py-3.5 px-6">Assigned Partner</th>
                      <th className="py-3.5 px-6">Status</th>
                      <th className="py-3.5 px-6 text-right">Dispatch &amp; Audit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                    {pickups.map((p) => {
                      const canAssign =
                        MANUAL_ASSIGNABLE_STATUSES.has(p.status) && !p.collectionRecord;
                      const canRetry = AUTO_RETRYABLE_STATUSES.has(p.status);
                      return (
                        <tr key={p.id} className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70">
                          <td className="py-3.5 px-6 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3] whitespace-nowrap">
                            {p.requestCode}
                            <span className="block font-sans font-normal text-[#25343A]/65 dark:text-[#A9BEC0]">
                              {Number(p.estimatedWeightKg).toFixed(1)} kg
                            </span>
                          </td>
                          <td className="py-3.5 px-6">
                            <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">{p.citizen?.fullName}</p>
                            <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">{p.citizen?.email}</p>
                          </td>
                          <td className="py-3.5 px-6">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-medium text-[#123F46] dark:text-[#EAF3F3]">{p.category?.name}</span>
                              <span className="font-mono text-[#25343A]/70 dark:text-[#A9BEC0]">{p.preferredPickupDate}</span>
                            </div>
                            <div className="mt-1 max-w-sm">
                              <DeviceTagList
                                deviceItems={p.deviceItems}
                                itemsSummary={p.itemsSummary}
                                compact
                              />
                            </div>
                          </td>
                          <td className="py-3.5 px-6">
                            {p.assignedPartner?.fullName || 'Unassigned'}
                          </td>
                          <td className="py-3.5 px-6 whitespace-nowrap">
                            <StatusIndicator status={p.status} />
                          </td>
                          <td className="py-3.5 px-6 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenPickupHistory(p.id)}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>History</span>
                              </Button>
                              {canRetry && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  disabled={retryingPickupId === p.id}
                                  onClick={() => handleRetryAutoDispatch(p)}
                                >
                                  {retryingPickupId === p.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  )}
                                  <span>Auto-Dispatch</span>
                                </Button>
                              )}
                              {canAssign && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => {
                                    setAssignTarget(p);
                                    setAssignPartnerId(activePartners[0]?.id || '');
                                    setAssignReason('');
                                    setAssignError(null);
                                  }}
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>{p.assignedPartner ? 'Reassign' : 'Assign'}</span>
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
                pagination={pickupPagination}
                onPageChange={setPickupPage}
                disabled={pickupsLoading}
              />
            </>
          ) : (
            <EmptyState title="No pickup requests found" description="Citizen pickup requests will appear here." />
          )}
        </Card>
      )}

      {/* TAB 3: COLLECTIONS REVIEW */}
      {activeTab === 'collections' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Collection Record Verification
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                Verify or reject partner-submitted weights. Rejecting reverts the pickup back to ASSIGNED.
              </p>
            </div>
            <select
              value={collectionStatus}
              onChange={(e) => {
                setCollectionStatus(e.target.value);
                setCollectionPage(1);
              }}
              aria-label="Filter collections by verification status"
              className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="REJECTED">REJECTED</option>
            </select>
          </div>

          {collectionsLoading ? (
            <LoadingState label="Loading collection records..." />
          ) : collections.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      <th className="py-3.5 px-6">Pickup Code</th>
                      <th className="py-3.5 px-6">Partner</th>
                      <th className="py-3.5 px-6 text-right">Est. vs Actual</th>
                      <th className="py-3.5 px-6">Status</th>
                      <th className="py-3.5 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                    {collections.map((c) => (
                      <tr key={c.id} className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70">
                        <td className="py-3.5 px-6 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          {c.pickup?.requestCode}
                          <span className="block font-sans font-normal text-[#25343A]/65 dark:text-[#A9BEC0]">
                            {c.pickup?.category?.name}
                          </span>
                        </td>
                        <td className="py-3.5 px-6">
                          <p className="font-medium">{c.partner?.fullName}</p>
                          <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">{c.partner?.email}</p>
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono">
                          <span className="text-[#25343A]/70 dark:text-[#A9BEC0]">
                            Est. {Number(c.pickup?.estimatedWeightKg || 0).toFixed(2)} kg
                          </span>
                          <span className="block font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                            Act. {Number(c.actualWeightKg).toFixed(2)} kg
                          </span>
                        </td>
                        <td className="py-3.5 px-6 whitespace-nowrap">
                          <StatusIndicator status={c.verificationStatus} />
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                setCollectionDetail({ open: true, loading: true, data: null, error: null });
                                try {
                                  const res = await getAdminCollectionById(c.id);
                                  setCollectionDetail({ open: true, loading: false, data: res?.collectionRecord, error: null });
                                } catch (err) {
                                  setCollectionDetail({ open: true, loading: false, data: null, error: formatApiErrorMessage(err) });
                                }
                              }}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Details</span>
                            </Button>
                            {c.verificationStatus === 'PENDING' && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => {
                                  setReviewCollectionTarget(c);
                                  setReviewCollectionDecision('VERIFIED');
                                  setReviewCollectionReason('');
                                  setReviewCollectionError(null);
                                }}
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Review</span>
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
                pagination={collectionPagination}
                onPageChange={setCollectionPage}
                disabled={collectionsLoading}
              />
            </>
          ) : (
            <EmptyState title="No collection records found" description="Partner-submitted collection records will appear here for review." />
          )}
        </Card>
      )}

      {/* TAB 4: RECYCLING BATCHES REVIEW */}
      {activeTab === 'batches' && (
        <div className="space-y-6">
          <Card padding="p-0" className="overflow-hidden">
            <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Recycling Batch Verification
                </h2>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                  Verify COMPLETED recycling batches with valid recovery weights to unlock Stage 6 EPR credit issuance, or authorize auditable reprocessing recovery for eligible REJECTED batches.
                </p>
              </div>
              <select
                value={batchStatus}
                onChange={(e) => {
                  setBatchStatus(e.target.value);
                  setBatchPage(1);
                }}
                aria-label="Filter recycling batches by status"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                <option value="">All Statuses</option>
                <option value="RECEIVED">RECEIVED</option>
                <option value="IN_PROGRESS">IN_PROGRESS</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="VERIFIED">VERIFIED</option>
                <option value="REJECTED">REJECTED</option>
              </select>
            </div>

            {batchesLoading ? (
              <LoadingState label="Loading recycling batches..." />
            ) : batches.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        <th className="py-3.5 px-6">Batch Code</th>
                        <th className="py-3.5 px-6">Recycler</th>
                        <th className="py-3.5 px-6 text-right">In / Rec / Res (kg)</th>
                        <th className="py-3.5 px-6">Status</th>
                        <th className="py-3.5 px-6 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                      {batches.map((b) => {
                        const canReview = b.status !== 'VERIFIED' && b.status !== 'REJECTED';
                        const canIssueEpr = b.status === 'VERIFIED' && !b.hasEprCreditIssued;
                        const isRejected = b.status === 'REJECTED';
                        return (
                          <tr key={b.id} className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70">
                            <td className="py-3.5 px-6 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                              {b.batchCode}
                              <span className="block font-sans font-normal text-[#25343A]/65 dark:text-[#A9BEC0]">
                                {b.verifiedItemCount ?? 0}/{b.itemCount ?? 0} verified items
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
                              {!b.replacementBatch && b.recoveryAuthorization?.status === 'AUTHORIZED' && (
                                <span className="block font-sans font-medium text-[11px] text-[#087F8C] dark:text-[#54D6BE]">
                                  Recovery Authorized (Awaiting Recycler)
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-6">
                              <p className="font-medium">{b.recycler?.fullName}</p>
                              <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">{b.recycler?.email}</p>
                            </td>
                            <td className="py-3.5 px-6 text-right font-mono whitespace-nowrap">
                              {Number(b.totalInputWeightKg).toFixed(2)} / {Number(b.recoveredWeightKg).toFixed(2)} / {Number(b.residueWeightKg).toFixed(2)}
                            </td>
                            <td className="py-3.5 px-6 whitespace-nowrap">
                              <StatusIndicator status={b.status} />
                              {b.hasEprCreditIssued && (
                                <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                                  EPR Issued
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-6 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={async () => {
                                    setBatchDetail({ open: true, loading: true, data: null, error: null });
                                    try {
                                      const res = await getAdminBatchById(b.id);
                                      setBatchDetail({ open: true, loading: false, data: res?.batch, error: null });
                                    } catch (err) {
                                      setBatchDetail({ open: true, loading: false, data: null, error: formatApiErrorMessage(err) });
                                    }
                                  }}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Details</span>
                                </Button>
                                {canReview && (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                      const initial = getInitialBatchReviewState();
                                      setReviewBatchTarget(b);
                                      setReviewBatchDecision(initial.decision);
                                      setReviewBatchReason(initial.reason);
                                      setReviewBatchConfirmRejection(initial.confirmRejection);
                                      setReviewBatchError(initial.error);
                                    }}
                                  >
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>Review</span>
                                  </Button>
                                )}
                                {isRejected && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => openAuthorizeRecoveryModal(b)}
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>
                                      {b.replacementBatch || b.recoveryAuthorization
                                        ? 'Recovery Status'
                                        : 'Authorize Reprocessing'}
                                    </span>
                                  </Button>
                                )}
                                {canIssueEpr && (
                                  <Button
                                    variant="mint"
                                    size="sm"
                                    onClick={() => {
                                      setIssueEprBatch(b);
                                      setEprForm({
                                        creditAmount: '',
                                        creditUnit: 'EPR_CREDIT',
                                        conversionBasis: '',
                                        verifiedRecycledWeightKg: String(b.recoveredWeightKg ?? ''),
                                        auditNotes: '',
                                      });
                                      setEprFormError(null);
                                    }}
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Issue EPR</span>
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
                  pagination={batchPagination}
                  onPageChange={setBatchPage}
                  disabled={batchesLoading}
                />
              </>
            ) : (
              <EmptyState title="No recycling batches found" description="Batches created by certified recyclers will appear here." />
            )}
          </Card>

          {/* Recovery Authorization History */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Recovery Authorization History
                </h2>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                  Audit trail linking rejected batches, Admin reprocessing authorizations, and recycler replacement batches.
                </p>
              </div>
              <select
                value={recoveryAuthStatusFilter}
                onChange={(e) => {
                  setRecoveryAuthStatusFilter(e.target.value);
                  setRecoveryAuthPage(1);
                }}
                aria-label="Filter recovery authorizations by status"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                <option value="">All Statuses</option>
                <option value="AUTHORIZED">AUTHORIZED</option>
                <option value="USED">USED</option>
                <option value="REVOKED">REVOKED</option>
                <option value="EXPIRED">EXPIRED</option>
              </select>
            </div>

            {recoveryAuthsLoading ? (
              <LoadingState label="Loading recovery authorizations..." />
            ) : recoveryAuths.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        <th className="py-3.5 px-6">Original → Replacement</th>
                        <th className="py-3.5 px-6">Recycler</th>
                        <th className="py-3.5 px-6">Authorized By &amp; Date</th>
                        <th className="py-3.5 px-6">Recovery Reason</th>
                        <th className="py-3.5 px-6">Status</th>
                        <th className="py-3.5 px-6 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                      {recoveryAuths.map((auth) => (
                        <tr key={auth.id} className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70">
                          <td className="py-3.5 px-6 font-mono">
                            <span className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                              {auth.originalBatch?.batchCode}
                            </span>
                            <span className="block text-[11px] font-sans text-[#25343A]/70 dark:text-[#A9BEC0]">
                              {auth.replacementBatch
                                ? `→ ${auth.replacementBatch.batchCode} (${auth.replacementBatch.status})`
                                : '→ Awaiting replacement batch'}
                            </span>
                          </td>
                          <td className="py-3.5 px-6">
                            <p className="font-medium">{auth.recycler?.fullName}</p>
                            <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">{auth.recycler?.email}</p>
                          </td>
                          <td className="py-3.5 px-6 whitespace-nowrap">
                            <p className="font-medium">{auth.authorizedBy?.fullName}</p>
                            <p className="font-mono text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                              {auth.authorizedAt ? new Date(auth.authorizedAt).toLocaleString() : '—'}
                            </p>
                          </td>
                          <td className="py-3.5 px-6 max-w-xs">
                            <p className="line-clamp-2 text-[#25343A] dark:text-[#EAF3F3]">
                              {auth.recoveryReason}
                            </p>
                          </td>
                          <td className="py-3.5 px-6 whitespace-nowrap">
                            <StatusIndicator status={auth.status} />
                          </td>
                          <td className="py-3.5 px-6 text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                setRecoveryAuthDetail({
                                  open: true,
                                  loading: true,
                                  data: null,
                                  error: null,
                                });
                                try {
                                  const res = await getAdminRecoveryAuthorizationById(auth.id);
                                  setRecoveryAuthDetail({
                                    open: true,
                                    loading: false,
                                    data: res?.authorization || null,
                                    error: null,
                                  });
                                } catch (err) {
                                  setRecoveryAuthDetail({
                                    open: true,
                                    loading: false,
                                    data: null,
                                    error: formatApiErrorMessage(err),
                                  });
                                }
                              }}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Inspect</span>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={recoveryAuthPagination}
                  onPageChange={setRecoveryAuthPage}
                  disabled={recoveryAuthsLoading}
                />
              </>
            ) : (
              <EmptyState
                title="No recovery authorizations recorded"
                description="When an administrator authorizes reprocessing recovery for an eligible rejected batch, the complete audit trail will appear here."
              />
            )}
          </Card>
        </div>
      )}

      {/* TAB 5: EPR LEDGER (ADMIN) */}
      {activeTab === 'epr' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Append-Only EPR Credit Ledger
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                Immutable ledger entries from PostgreSQL. Issue credits from verified batches on the Recycling Review tab or append audited adjustments/reversals below.
              </p>
            </div>
            <select
              value={eprType}
              onChange={(e) => {
                setEprType(e.target.value);
                setEprPage(1);
              }}
              aria-label="Filter EPR entries by type"
              className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            >
              <option value="">All Entry Types</option>
              <option value="CREDIT_ISSUED">CREDIT_ISSUED</option>
              <option value="ADJUSTMENT">ADJUSTMENT</option>
              <option value="REVERSAL">REVERSAL</option>
            </select>
          </div>

          {eprLoading ? (
            <LoadingState label="Loading EPR ledger entries..." />
          ) : eprEntries.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      <th className="py-3.5 px-6">Transaction Ref</th>
                      <th className="py-3.5 px-6">Batch</th>
                      <th className="py-3.5 px-6">Type</th>
                      <th className="py-3.5 px-6 text-right">Weight (kg)</th>
                      <th className="py-3.5 px-6 text-right">Credits</th>
                      <th className="py-3.5 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                    {eprEntries.map((e) => (
                      <tr key={e.id} className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70">
                        <td className="py-3.5 px-6 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          {e.transactionReference}
                        </td>
                        <td className="py-3.5 px-6 font-mono">{e.batch?.batchCode || '—'}</td>
                        <td className="py-3.5 px-6 whitespace-nowrap">
                          <StatusIndicator status={e.entryType} />
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono">
                          {Number(e.verifiedRecycledWeightKg).toFixed(2)}
                        </td>
                        <td className="py-3.5 px-6 text-right font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                          {Number(e.creditAmount).toFixed(2)} {e.creditUnit}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                setEprDetail({ open: true, loading: true, data: null, error: null });
                                try {
                                  const res = await getEprLedgerEntryById(e.id);
                                  setEprDetail({ open: true, loading: false, data: res?.ledgerEntry, error: null });
                                } catch (err) {
                                  setEprDetail({ open: true, loading: false, data: null, error: formatApiErrorMessage(err) });
                                }
                              }}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Audit</span>
                            </Button>
                            {e.entryType !== 'REVERSAL' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setAdjustTarget(e);
                                  setAdjustForm({
                                    entryType: 'ADJUSTMENT',
                                    creditAmount: '',
                                    conversionBasis: '',
                                    reason: '',
                                  });
                                  setAdjustError(null);
                                }}
                              >
                                Adjust / Reverse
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
                pagination={eprPagination}
                onPageChange={setEprPage}
                disabled={eprLoading}
              />
            </>
          ) : (
            <EmptyState
              title="No EPR ledger entries recorded"
              description="Verify a completed recycling batch and issue EPR credits with an explicit conversion basis."
            />
          )}
        </Card>
      )}

      {/* TAB 6: USERS & ROLE / STATUS MANAGEMENT */}
      {activeTab === 'users' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                User Accounts &amp; Audited Role Assignment
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                Every role change writes to <code>role_audit_logs</code> and status changes write to <code>user_status_audit_logs</code>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setUserPage(1);
                  setUserSearch(userSearchInput.trim());
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={userSearchInput}
                  onChange={(e) => setUserSearchInput(e.target.value)}
                  placeholder="Search name or email..."
                  className="w-44 px-3 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
                />
                <Button type="submit" variant="secondary" size="sm">Search</Button>
              </form>
              <select
                value={userRoleFilter}
                onChange={(e) => {
                  setUserRoleFilter(e.target.value);
                  setUserPage(1);
                }}
                aria-label="Filter users by role"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                <option value="">All Roles</option>
                {ROLES_LIST.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <select
                value={userActiveFilter}
                onChange={(e) => {
                  setUserActiveFilter(e.target.value);
                  setUserPage(1);
                }}
                aria-label="Filter users by active status"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                <option value="">All Status</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </div>
          </div>

          {usersLoading ? (
            <LoadingState label="Loading platform users..." />
          ) : users.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      <th className="py-3.5 px-6">User</th>
                      <th className="py-3.5 px-6">Role</th>
                      <th className="py-3.5 px-6">Account Status</th>
                      <th className="py-3.5 px-6 text-right">Administration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-xs">
                    {users.map((u) => {
                      const isSelf = u.id === currentAdmin?.id;
                      return (
                        <tr key={u.id} className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70">
                          <td className="py-3.5 px-6">
                            <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                              {u.fullName} {isSelf ? '(You)' : ''}
                            </p>
                            <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">{u.email}</p>
                          </td>
                          <td className="py-3.5 px-6 font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                            {u.role}
                          </td>
                          <td className="py-3.5 px-6 whitespace-nowrap">
                            <StatusIndicator status={u.isActive ? 'ACTIVE' : 'INACTIVE'} />
                          </td>
                          <td className="py-3.5 px-6 text-right whitespace-nowrap">
                            {isSelf ? (
                              <span className="text-[11px] text-[#25343A]/55 dark:text-[#A9BEC0]/65">
                                Self-edit protected
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setRoleTarget(u);
                                    setNewRoleValue(u.role);
                                    setRoleReason('');
                                    setRoleError(null);
                                  }}
                                >
                                  Change Role
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setStatusTarget(u);
                                    setStatusReason('');
                                    setStatusError(null);
                                  }}
                                >
                                  {u.isActive ? 'Deactivate' : 'Activate'}
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationControls
                pagination={userPagination}
                onPageChange={setUserPage}
                disabled={usersLoading}
              />
            </>
          ) : (
            <EmptyState title="No users matched your filter" description="Adjust role, active status, or search criteria." />
          )}
        </Card>
      )}

      {/* TAB 7: ECOTRACK AI MULTI-AGENT ORCHESTRATOR */}
      {activeTab === 'ai-assistant' && (
        <AiAssistantPanel userRole={currentAdmin?.role || 'ADMIN'} />
      )}

      {/* --- MODALS & CONFIRMATION DIALOGS --- */}

      {/* Assign / Reassign Partner Dialog */}
      <ConfirmDialog
        open={Boolean(assignTarget)}
        title={`${assignTarget?.assignedPartner ? 'Reassign' : 'Assign'} Partner — ${assignTarget?.requestCode || ''}`}
        description="Assigning resets partner acceptance and writes an entry to pickup_assignment_logs."
        confirmLabel="Confirm Assignment"
        loading={assigning}
        onConfirm={handleAssignSubmit}
        onCancel={() => setAssignTarget(null)}
      >
        {assignError && <StatusNotice variant="error" message={assignError} />}
        {assignTarget && (
          <div className="p-3 rounded-lg bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-xs space-y-1.5">
            <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
              Devices to Collect ({assignTarget.category?.name})
            </p>
            <DeviceTagList
              deviceItems={assignTarget.deviceItems}
              itemsSummary={assignTarget.itemsSummary}
              compact
            />
          </div>
        )}
        <div>
          <label
            htmlFor="assign-partner-select"
            className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
          >
            Active Collection Partner
          </label>
          <select
            id="assign-partner-select"
            value={assignPartnerId}
            onChange={(e) => setAssignPartnerId(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
          >
            {activePartners.length === 0 ? (
              <option value="">No active COLLECTION_PARTNER accounts found</option>
            ) : (
              activePartners.map((partner) => (
                <option key={partner.id} value={partner.id}>
                  {partner.fullName} ({partner.email})
                </option>
              ))
            )}
          </select>
        </div>
        <InputField
          id="assign-reason"
          label="Assignment Reason (Required, min 5 chars)"
          placeholder="e.g., Nearest active partner covering sector 12"
          value={assignReason}
          onChange={setAssignReason}
          required
        />
      </ConfirmDialog>

      {/* Collection Detail Modal */}
      <ModalFrame
        open={collectionDetail.open}
        title="Collection Record Inspection"
        onClose={() => {
          setCollectionDetail({ open: false, loading: false, data: null, error: null });
          setCollectionAiReport(null);
          setCollectionAiError(null);
        }}
        maxWidth="max-w-2xl"
      >
        {collectionDetail.loading ? (
          <LoadingState label="Loading collection record..." />
        ) : collectionDetail.error ? (
          <StatusNotice variant="error" message={collectionDetail.error} />
        ) : collectionDetail.data ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Pickup Code</dt><dd className="mt-0.5 font-mono font-semibold">{collectionDetail.data.pickup?.requestCode}</dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Verification</dt><dd className="mt-0.5"><StatusIndicator status={collectionDetail.data.verificationStatus} /></dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Actual Weight</dt><dd className="mt-0.5 font-mono font-semibold">{Number(collectionDetail.data.actualWeightKg).toFixed(2)} kg</dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Partner</dt><dd className="mt-0.5">{collectionDetail.data.partner?.fullName}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Devices</dt>
                <dd className="mt-1">
                  <DeviceTagList
                    deviceItems={collectionDetail.data.pickup?.deviceItems}
                    itemsSummary={collectionDetail.data.pickup?.itemsSummary}
                  />
                </dd>
              </div>
              <div className="sm:col-span-2"><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Partner Notes</dt><dd className="mt-0.5">{collectionDetail.data.notes || 'None'}</dd></div>
              {collectionDetail.data.reviewReason && (
                <div className="sm:col-span-2"><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Review Reason</dt><dd className="mt-0.5">{collectionDetail.data.reviewReason}</dd></div>
              )}
            </dl>

            <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  AI Verification Agent Evidence &amp; Discrepancy Audit
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleRunCollectionVerificationAi(collectionDetail.data)}
                  disabled={collectionAiLoading}
                >
                  {collectionAiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Run Verification Agent Audit</span>
                </Button>
              </div>
              {collectionAiError && <StatusNotice variant="error" message={collectionAiError} />}
              {collectionAiReport && (
                <VerificationAgentReportCard
                  structured={collectionAiReport.structured}
                  verification={collectionAiReport.verification}
                />
              )}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Review Collection Confirmation */}
      <ConfirmDialog
        open={Boolean(reviewCollectionTarget)}
        title={`Review Collection — ${reviewCollectionTarget?.pickup?.requestCode || ''}`}
        description="Reviewed collection records cannot be silently overwritten. Rejecting reverts the pickup to ASSIGNED."
        confirmLabel="Submit Review"
        loading={reviewingCollection}
        onConfirm={handleReviewCollectionSubmit}
        onCancel={() => setReviewCollectionTarget(null)}
      >
        {reviewCollectionError && <StatusNotice variant="error" message={reviewCollectionError} />}
        <div>
          <label
            htmlFor="collection-decision"
            className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
          >
            Decision
          </label>
          <select
            id="collection-decision"
            value={reviewCollectionDecision}
            onChange={(e) => setReviewCollectionDecision(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
          >
            <option value="VERIFIED">VERIFIED</option>
            <option value="REJECTED">REJECTED</option>
          </select>
        </div>
        <InputField
          id="collection-review-reason"
          label="Review Reason (Required, min 5 chars)"
          placeholder="e.g., Scale receipt verified against pickup manifest"
          value={reviewCollectionReason}
          onChange={setReviewCollectionReason}
          required
        />
      </ConfirmDialog>

      {/* Batch Detail Modal */}
      <ModalFrame
        open={batchDetail.open}
        title={batchDetail.data ? `Batch ${batchDetail.data.batchCode}` : 'Recycling Batch Inspection'}
        onClose={() => {
          setBatchDetail({ open: false, loading: false, data: null, error: null });
          setBatchAiReport(null);
          setBatchAiError(null);
        }}
        maxWidth="max-w-2xl"
      >
        {batchDetail.loading ? (
          <LoadingState label="Loading batch..." />
        ) : batchDetail.error ? (
          <StatusNotice variant="error" message={batchDetail.error} />
        ) : batchDetail.data ? (
          <div className="space-y-3 text-xs">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Status</dt><dd className="mt-0.5"><StatusIndicator status={batchDetail.data.status} /></dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Input</dt><dd className="mt-0.5 font-mono">{Number(batchDetail.data.totalInputWeightKg).toFixed(2)} kg</dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Recovered</dt><dd className="mt-0.5 font-mono font-semibold">{Number(batchDetail.data.recoveredWeightKg).toFixed(2)} kg</dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Residue</dt><dd className="mt-0.5 font-mono">{Number(batchDetail.data.residueWeightKg).toFixed(2)} kg</dd></div>
            </dl>
            {(batchDetail.data.verifiedBy || batchDetail.data.verifiedAt || batchDetail.data.reviewReason) && (
              <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1.5">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Admin Review Audit Record
                </p>
                {batchDetail.data.verifiedBy && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">Reviewed By:</strong>{' '}
                    {batchDetail.data.verifiedBy.fullName || 'Administrator'}
                    {batchDetail.data.verifiedBy.email ? ` (${batchDetail.data.verifiedBy.email})` : ''}{' '}
                    <span className="font-mono text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                      [{batchDetail.data.verifiedBy.id}]
                    </span>
                  </p>
                )}
                {batchDetail.data.verifiedAt && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">Reviewed At:</strong>{' '}
                    <span className="font-mono">{new Date(batchDetail.data.verifiedAt).toLocaleString()}</span>
                  </p>
                )}
                {batchDetail.data.reviewReason && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">Review Reason:</strong>{' '}
                    {batchDetail.data.reviewReason}
                  </p>
                )}
              </div>
            )}
            {(batchDetail.data.processingMethod || batchDetail.data.notes) && (
              <div className="space-y-1">
                {batchDetail.data.processingMethod && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">Processing Method:</strong>{' '}
                    {batchDetail.data.processingMethod}
                  </p>
                )}
                {batchDetail.data.notes && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">Recycler Notes:</strong>{' '}
                    {batchDetail.data.notes}
                  </p>
                )}
              </div>
            )}
            {(batchDetail.data.replacesBatchId ||
              batchDetail.data.replacementBatch ||
              batchDetail.data.recoveryAuthorization) && (
              <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#087F8C]/30 dark:border-[#54D6BE]/30 space-y-1">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Batch Recovery Lineage
                </p>
                {batchDetail.data.replacesBatchId && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                      Replaces Rejected Batch:
                    </strong>{' '}
                    <span className="font-mono font-semibold">
                      {batchDetail.data.replacesBatchCode || batchDetail.data.replacesBatchId}
                    </span>{' '}
                    <span className="font-mono text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                      [{batchDetail.data.replacesBatchId}]
                    </span>
                  </p>
                )}
                {batchDetail.data.recoveryAuthorizationId && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                      Recovery Authorization ID:
                    </strong>{' '}
                    <span className="font-mono">{batchDetail.data.recoveryAuthorizationId}</span>
                  </p>
                )}
                {batchDetail.data.replacementBatch && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                      Replacement Batch:
                    </strong>{' '}
                    <span className="font-mono font-semibold">
                      {batchDetail.data.replacementBatch.batchCode}
                    </span>{' '}
                    ({batchDetail.data.replacementBatch.status})
                  </p>
                )}
                {!batchDetail.data.replacementBatch && batchDetail.data.recoveryAuthorization && (
                  <p>
                    <strong className="text-[#123F46] dark:text-[#EAF3F3]">
                      Active Recovery Authorization:
                    </strong>{' '}
                    {batchDetail.data.recoveryAuthorization.status} —{' '}
                    {batchDetail.data.recoveryAuthorization.recoveryReason}
                  </p>
                )}
              </div>
            )}
            {Array.isArray(batchDetail.data.items) && (
              <div className="border border-[#E2EAE9] dark:border-[#30464C] rounded-lg divide-y divide-[#E2EAE9] dark:divide-[#30464C]">
                {batchDetail.data.items.map((item) => (
                  <div key={item.id} className="p-2.5 flex justify-between">
                    <span className="font-mono">{item.collectionRecord?.pickupRequestCode} ({item.collectionRecord?.verificationStatus})</span>
                    <span className="font-mono font-semibold">{Number(item.allocatedWeightKg).toFixed(2)} kg</span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  AI Recycling Agent Mass-Balance &amp; Readiness Audit
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleRunBatchAi(batchDetail.data)}
                  disabled={batchAiLoading}
                >
                  {batchAiLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Run Recycling Agent Audit</span>
                </Button>
              </div>
              {batchAiError && <StatusNotice variant="error" message={batchAiError} />}
              {batchAiReport && (
                <RecyclingAgentReportCard
                  structured={batchAiReport.structured}
                  verification={batchAiReport.verification}
                />
              )}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Authorize Reprocessing Recovery Modal */}
      <ModalFrame
        open={recoveryModal.open}
        title={`Authorize Reprocessing — ${recoveryModal.batch?.batchCode || ''}`}
        subtitle="Inspect database eligibility and authorize controlled reprocessing recovery without modifying the original rejected batch."
        onClose={closeAuthorizeRecoveryModal}
        maxWidth="max-w-xl"
      >
        {recoveryModal.loading ? (
          <LoadingState label="Evaluating database recovery eligibility..." />
        ) : recoveryModal.error ? (
          <StatusNotice variant="error" message={recoveryModal.error} />
        ) : recoveryModal.eligibility ? (
          <div className="space-y-4 text-xs">
            {/* Eligibility Inspection Panel */}
            <div className="p-3.5 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Eligibility Inspection Panel
                </p>
                <span
                  className={`px-2 py-0.5 rounded font-semibold ${
                    recoveryModal.eligibility.eligible
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                  }`}
                >
                  {recoveryModal.eligibility.eligible ? 'ELIGIBLE FOR RECOVERY' : 'INELIGIBLE'}
                </span>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Original Batch</dt>
                  <dd className="font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    {recoveryModal.eligibility.originalBatch?.batchCode}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Recycler</dt>
                  <dd className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                    {recoveryModal.eligibility.originalBatch?.recycler?.fullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Verified Input</dt>
                  <dd className="font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                    {Number(recoveryModal.eligibility.originalBatch?.totalInputWeightKg ?? 0).toFixed(2)} kg
                  </dd>
                </div>
              </dl>

              <ul className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-1">
                {[
                  ['isRejected', 'Original batch status is REJECTED'],
                  ['hasNoEprIssuance', 'No EPR ledger entries issued for original batch'],
                  ['notAlreadyRecoveredOrAuthorized', 'No existing active or used recovery authorization'],
                  ['hasLinkedRecords', 'Valid linked collection records exist'],
                  ['allLinkedRecordsVerified', 'All linked collection & delivery records are VERIFIED'],
                  ['noConflictingAllocations', 'Collection records not allocated to another batch'],
                  ['noMaterialEprCredits', 'Material not already credited in EPR ledger'],
                  ['notAlreadyPhysicallyProcessed', 'Material not already marked physically processed / RECYCLED'],
                  ['recyclerAccountActive', 'Assigned recycler account is active'],
                ].map(([key, label]) => {
                  const passed = Boolean(recoveryModal.eligibility.checks?.[key]);
                  return (
                    <li key={key} className="flex items-center justify-between gap-2">
                      <span className="text-[#25343A] dark:text-[#A9BEC0]">{label}</span>
                      <span
                        className={`font-semibold ${
                          passed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {passed ? 'PASS' : 'FAIL'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>

            {!recoveryModal.eligibility.eligible ? (
              <div className="space-y-2.5">
                <StatusNotice
                  variant="error"
                  title="Reprocessing Recovery Blocked"
                  message={
                    recoveryModal.eligibility.reasons?.map((r) => r.message).join(' ') ||
                    'This batch does not satisfy database recovery eligibility requirements.'
                  }
                />
                {recoveryModal.eligibility.replacementBatch && (
                  <p className="text-[#25343A] dark:text-[#A9BEC0]">
                    Linked Replacement Batch:{' '}
                    <strong className="font-mono text-[#123F46] dark:text-[#EAF3F3]">
                      {recoveryModal.eligibility.replacementBatch.batchCode}
                    </strong>{' '}
                    ({recoveryModal.eligibility.replacementBatch.status})
                  </p>
                )}
                <div className="pt-1 flex justify-end">
                  <Button variant="secondary" size="sm" onClick={closeAuthorizeRecoveryModal}>
                    Close
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <StatusNotice
                  variant="info"
                  title="Original Rejected Batch Remains Preserved"
                  message={`Original batch ${recoveryModal.eligibility.originalBatch?.batchCode} will remain permanently REJECTED with its original review reason, reviewer, and timestamp untouched. Authorizing recovery allows ${recoveryModal.eligibility.originalBatch?.recycler?.fullName} to create ONE replacement batch that must still complete normal processing and independent Admin verification before EPR issuance.`}
                />

                {recoverySubmitError && (
                  <StatusNotice variant="error" message={recoverySubmitError} />
                )}

                <InputField
                  id="recovery-auth-reason"
                  label="Mandatory Recovery Authorization Reason (min 5 chars)"
                  placeholder="e.g., Batch DIST1 was rejected unintentionally prior to processing; authorizing single replacement batch."
                  value={recoveryReason}
                  onChange={setRecoveryReason}
                  required
                />

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#087F8C]/35 dark:border-[#54D6BE]/35 bg-[#F1F8F7] dark:bg-[#16262C] text-xs text-[#123F46] dark:text-[#EAF3F3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recoveryConfirmed}
                    onChange={(e) => setRecoveryConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-[#087F8C]"
                  />
                  <span>
                    I confirm that original rejected batch{' '}
                    <strong className="font-mono">
                      {recoveryModal.eligibility.originalBatch?.batchCode}
                    </strong>{' '}
                    will remain permanently REJECTED and its audit trail unchanged, and I authorize{' '}
                    <strong>{recoveryModal.eligibility.originalBatch?.recycler?.fullName}</strong>{' '}
                    to create one linked replacement batch for normal verification.
                  </span>
                </label>

                <div className="pt-1 flex justify-end gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={closeAuthorizeRecoveryModal}
                    disabled={authorizingRecovery}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleAuthorizeRecoverySubmit}
                    disabled={
                      authorizingRecovery ||
                      !recoveryConfirmed ||
                      recoveryReason.trim().length < 5
                    }
                  >
                    {authorizingRecovery && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirm Recovery Authorization</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </ModalFrame>

      {/* Recovery Authorization Detail Modal */}
      <ModalFrame
        open={recoveryAuthDetail.open}
        title={
          recoveryAuthDetail.data
            ? `Recovery Authorization — ${recoveryAuthDetail.data.originalBatch?.batchCode}`
            : 'Recovery Authorization Details'
        }
        subtitle={
          recoveryAuthDetail.data
            ? `Authorization ID: ${recoveryAuthDetail.data.id}`
            : undefined
        }
        onClose={() =>
          setRecoveryAuthDetail({ open: false, loading: false, data: null, error: null })
        }
        maxWidth="max-w-xl"
      >
        {recoveryAuthDetail.loading ? (
          <LoadingState label="Loading authorization details..." />
        ) : recoveryAuthDetail.error ? (
          <StatusNotice variant="error" message={recoveryAuthDetail.error} />
        ) : recoveryAuthDetail.data ? (
          <div className="space-y-3 text-xs">
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Authorization Status</dt>
                <dd className="mt-0.5">
                  <StatusIndicator status={recoveryAuthDetail.data.status} />
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Authorized At</dt>
                <dd className="mt-0.5 font-mono">
                  {new Date(recoveryAuthDetail.data.authorizedAt).toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Authorized By</dt>
                <dd className="mt-0.5 font-medium">
                  {recoveryAuthDetail.data.authorizedBy?.fullName} (
                  {recoveryAuthDetail.data.authorizedBy?.email})
                </dd>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Assigned Recycler</dt>
                <dd className="mt-0.5 font-medium">
                  {recoveryAuthDetail.data.recycler?.fullName} (
                  {recoveryAuthDetail.data.recycler?.email})
                </dd>
              </div>
            </dl>
            <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1">
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Original Rejected Batch:</strong>{' '}
                <span className="font-mono font-semibold">
                  {recoveryAuthDetail.data.originalBatch?.batchCode}
                </span>{' '}
                ({Number(recoveryAuthDetail.data.originalBatch?.totalInputWeightKg ?? 0).toFixed(2)} kg)
              </p>
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Original Rejection Reason:</strong>{' '}
                {recoveryAuthDetail.data.originalBatch?.reviewReason || '—'}
              </p>
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Recovery Reason:</strong>{' '}
                {recoveryAuthDetail.data.recoveryReason}
              </p>
              <p>
                <strong className="text-[#123F46] dark:text-[#EAF3F3]">Replacement Batch:</strong>{' '}
                {recoveryAuthDetail.data.replacementBatch ? (
                  <span className="font-mono font-semibold">
                    {recoveryAuthDetail.data.replacementBatch.batchCode} (
                    {recoveryAuthDetail.data.replacementBatch.status})
                  </span>
                ) : (
                  'Not created yet'
                )}
              </p>
            </div>
            {Array.isArray(recoveryAuthDetail.data.linkedItems) &&
              recoveryAuthDetail.data.linkedItems.length > 0 && (
                <div className="border border-[#E2EAE9] dark:border-[#30464C] rounded-lg divide-y divide-[#E2EAE9] dark:divide-[#30464C]">
                  {recoveryAuthDetail.data.linkedItems.map((item) => (
                    <div key={item.id} className="p-2.5 flex justify-between">
                      <span className="font-mono">
                        {item.collectionRecord?.pickupRequestCode} (
                        {item.collectionRecord?.verificationStatus})
                      </span>
                      <span className="font-mono font-semibold">
                        {Number(item.allocatedWeightKg).toFixed(2)} kg
                      </span>
                    </div>
                  ))}
                </div>
              )}
          </div>
        ) : null}
      </ModalFrame>

      {/* Review Batch Confirmation */}
      <ConfirmDialog
        open={Boolean(reviewBatchTarget)}
        title={`Review Batch ${reviewBatchTarget?.batchCode || ''}`}
        description="Select an explicit review decision. Only COMPLETED batches with all linked records VERIFIED and balanced output weights can be VERIFIED."
        confirmLabel={
          reviewBatchDecision === 'REJECTED'
            ? 'Confirm Permanent Rejection'
            : reviewBatchDecision === 'VERIFIED'
              ? 'Approve & Verify Batch'
              : 'Select a Decision'
        }
        confirmVariant={reviewBatchDecision === 'REJECTED' ? 'danger' : 'primary'}
        confirmDisabled={
          !reviewBatchDecision ||
          (reviewBatchDecision === 'REJECTED' &&
            (!reviewBatchConfirmRejection || reviewBatchReason.trim().length < 5))
        }
        loading={reviewingBatch}
        onConfirm={handleReviewBatchSubmit}
        onCancel={() => {
          setReviewBatchTarget(null);
          setReviewBatchDecision('');
          setReviewBatchReason('');
          setReviewBatchConfirmRejection(false);
          setReviewBatchError(null);
        }}
      >
        {reviewBatchError && <StatusNotice variant="error" message={reviewBatchError} />}
        {reviewBatchTarget && reviewBatchTarget.status !== 'COMPLETED' && (
          <StatusNotice
            variant="info"
            title={`Batch Currently ${reviewBatchTarget.status}`}
            message="This batch has not been marked COMPLETED by the recycler yet, so it cannot be verified yet. Close this dialog to wait for processing completion, or explicitly choose REJECTED only if the batch is invalid."
          />
        )}
        <div>
          <label
            htmlFor="batch-decision"
            className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
          >
            Decision
          </label>
          <select
            id="batch-decision"
            value={reviewBatchDecision}
            onChange={(e) => {
              setReviewBatchDecision(e.target.value);
              setReviewBatchConfirmRejection(false);
              setReviewBatchError(null);
            }}
            className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
          >
            <option value="">Select a review decision...</option>
            <option value="VERIFIED" disabled={reviewBatchTarget?.status !== 'COMPLETED'}>
              VERIFIED {reviewBatchTarget?.status !== 'COMPLETED' ? '(Requires COMPLETED status)' : '— Approve Batch'}
            </option>
            <option value="REJECTED">REJECTED — Permanently Reject Batch</option>
          </select>
        </div>
        {reviewBatchDecision === 'REJECTED' && (
          <StatusNotice
            variant="error"
            title="Permanent Rejection Warning"
            message="Rejecting a recycling batch is irreversible. Once marked REJECTED, the batch is permanently locked and cannot be verified or used for EPR credit issuance."
          />
        )}
        <InputField
          id="batch-review-reason"
          label={
            reviewBatchDecision === 'REJECTED'
              ? 'Rejection Reason (Required, min 5 chars)'
              : 'Verification Reason (Optional, min 5 chars if provided)'
          }
          placeholder={
            reviewBatchDecision === 'REJECTED'
              ? 'e.g., Weight discrepancy or incomplete processing documentation'
              : 'e.g., Mass balance and processing logs verified'
          }
          value={reviewBatchReason}
          onChange={setReviewBatchReason}
          required={reviewBatchDecision === 'REJECTED'}
        />
        {reviewBatchDecision === 'REJECTED' && (
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-900 dark:text-red-200 cursor-pointer">
            <input
              type="checkbox"
              checked={reviewBatchConfirmRejection}
              onChange={(e) => setReviewBatchConfirmRejection(e.target.checked)}
              className="mt-0.5 rounded border-red-400 text-red-700 focus:ring-red-600"
            />
            <span>
              I confirm that I want to permanently mark batch{' '}
              <strong className="font-mono">{reviewBatchTarget?.batchCode}</strong> as{' '}
              <strong>REJECTED</strong> with the reason entered above.
            </span>
          </label>
        )}
      </ConfirmDialog>

      {/* Issue EPR Credits Modal */}
      <ModalFrame
        open={Boolean(issueEprBatch)}
        title={`Issue EPR Credits — ${issueEprBatch?.batchCode || ''}`}
        subtitle="Provide explicit credit amount and conversion basis (no hardcoded conversion rates)."
        onClose={() => {
          setIssueEprBatch(null);
          setEprAiReport(null);
          setEprAiError(null);
        }}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleIssueEprSubmit} noValidate className="space-y-4">
          {eprFormError && <StatusNotice variant="error" message={eprFormError} />}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="epr-amount"
              label="Credit Amount"
              type="number"
              placeholder="e.g., 25.5"
              value={eprForm.creditAmount}
              onChange={(val) => setEprForm((p) => ({ ...p, creditAmount: val }))}
              required
            />
            <InputField
              id="epr-weight"
              label="Verified Recycled Weight (kg)"
              type="number"
              value={eprForm.verifiedRecycledWeightKg}
              onChange={(val) => setEprForm((p) => ({ ...p, verifiedRecycledWeightKg: val }))}
            />
          </div>
          <InputField
            id="epr-basis"
            label="Conversion Basis (Required)"
            placeholder="e.g., 2026 CPCB Category-I Schedule: 1.25 credits/kg recovered"
            value={eprForm.conversionBasis}
            onChange={(val) => setEprForm((p) => ({ ...p, conversionBasis: val }))}
            required
          />
          <InputField
            id="epr-notes"
            label="Audit Notes (Optional)"
            value={eprForm.auditNotes}
            onChange={(val) => setEprForm((p) => ({ ...p, auditNotes: val }))}
          />

          <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                AI EPR Compliance Agent Pre-Issuance Audit
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => handleRunEprComplianceAi(issueEprBatch)}
                disabled={eprAiLoading}
              >
                {eprAiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Run EPR Compliance Audit</span>
              </Button>
            </div>
            {eprAiError && <StatusNotice variant="error" message={eprAiError} />}
            {eprAiReport && (
              <EprComplianceAgentReportCard
                structured={eprAiReport.structured}
                verification={eprAiReport.verification}
              />
            )}
          </div>

          <div className="pt-2 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setIssueEprBatch(null);
                setEprAiReport(null);
                setEprAiError(null);
              }}
              disabled={issuingEpr}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={issuingEpr}>
              {issuingEpr && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Issue Immutable Entry</span>
            </Button>
          </div>
        </form>
      </ModalFrame>

      {/* EPR Detail Modal */}
      <ModalFrame
        open={eprDetail.open}
        title={eprDetail.data ? `Ledger Entry ${eprDetail.data.transactionReference}` : 'EPR Ledger Audit'}
        onClose={() => setEprDetail({ open: false, loading: false, data: null, error: null })}
      >
        {eprDetail.loading ? (
          <LoadingState label="Loading ledger audit record..." />
        ) : eprDetail.error ? (
          <StatusNotice variant="error" message={eprDetail.error} />
        ) : eprDetail.data ? (
          <div className="space-y-3 text-xs">
            <dl className="grid grid-cols-2 gap-3">
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Type</dt><dd className="mt-0.5"><StatusIndicator status={eprDetail.data.entryType} /></dd></div>
              <div><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Credits</dt><dd className="mt-0.5 font-mono font-semibold">{eprDetail.data.creditAmount} {eprDetail.data.creditUnit}</dd></div>
              <div className="col-span-2"><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Conversion Basis</dt><dd className="mt-0.5">{eprDetail.data.conversionBasis}</dd></div>
              <div className="col-span-2"><dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Audit Notes</dt><dd className="mt-0.5">{eprDetail.data.auditNotes || 'None'}</dd></div>
            </dl>
            {Array.isArray(eprDetail.data.linkedAdjustments) && eprDetail.data.linkedAdjustments.length > 0 && (
              <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                <p className="font-semibold mb-1.5">Linked Adjustments / Reversals</p>
                {eprDetail.data.linkedAdjustments.map((adj) => (
                  <div key={adj.id} className="p-2 rounded bg-[#F1F8F7] dark:bg-[#16262C] flex justify-between mb-1">
                    <span className="font-mono">{adj.transactionReference} ({adj.entryType})</span>
                    <span className="font-mono font-semibold">{adj.creditAmount}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </ModalFrame>

      {/* EPR Adjustment / Reversal Modal */}
      <ModalFrame
        open={Boolean(adjustTarget)}
        title={`Append Audit Entry — ${adjustTarget?.transactionReference || ''}`}
        subtitle="Original ledger entry remains immutable."
        onClose={() => setAdjustTarget(null)}
      >
        <form onSubmit={handleAdjustEprSubmit} noValidate className="space-y-4">
          {adjustError && <StatusNotice variant="error" message={adjustError} />}
          <div>
            <label htmlFor="adj-type" className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5">
              Entry Type
            </label>
            <select
              id="adj-type"
              value={adjustForm.entryType}
              onChange={(e) => setAdjustForm((p) => ({ ...p, entryType: e.target.value }))}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            >
              <option value="ADJUSTMENT">ADJUSTMENT</option>
              <option value="REVERSAL">REVERSAL</option>
            </select>
          </div>
          {adjustForm.entryType === 'ADJUSTMENT' && (
            <InputField
              id="adj-amount"
              label="Credit Delta (positive or negative)"
              type="number"
              placeholder="e.g., -2.5"
              value={adjustForm.creditAmount}
              onChange={(val) => setAdjustForm((p) => ({ ...p, creditAmount: val }))}
              required
            />
          )}
          <InputField
            id="adj-reason"
            label="Audit Reason (Required, min 5 chars)"
            placeholder="e.g., Audit recalibration after lab assay verification"
            value={adjustForm.reason}
            onChange={(val) => setAdjustForm((p) => ({ ...p, reason: val }))}
            required
          />
          <div className="pt-2 flex justify-end gap-2.5">
            <Button variant="secondary" size="sm" onClick={() => setAdjustTarget(null)} disabled={adjusting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={adjusting}>
              {adjusting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Append Entry</span>
            </Button>
          </div>
        </form>
      </ModalFrame>

      {/* Role Change Confirmation */}
      <ConfirmDialog
        open={Boolean(roleTarget)}
        title={`Change Role — ${roleTarget?.fullName || ''}`}
        description="Role transitions are recorded in role_audit_logs. The last active ADMIN cannot be demoted."
        confirmLabel="Confirm Role Change"
        loading={updatingRole}
        onConfirm={handleRoleChangeConfirm}
        onCancel={() => setRoleTarget(null)}
      >
        {roleError && <StatusNotice variant="error" message={roleError} />}
        <div>
          <label htmlFor="new-role-select" className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5">
            New Role
          </label>
          <select
            id="new-role-select"
            value={newRoleValue}
            onChange={(e) => setNewRoleValue(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
          >
            {ROLES_LIST.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          {newRoleValue === 'ADMIN' && roleTarget?.role !== 'ADMIN' && (
            <p className="mt-1.5 text-xs text-[#087F8C] dark:text-[#54D6BE]">
              Promoting this user to ADMIN grants full administrative access. They will sign in using their existing email and password.
            </p>
          )}
        </div>
        <InputField
          id="role-change-reason"
          label="Audit Reason (Required, min 5 chars)"
          placeholder="e.g., Approved authorized collection partner or co-administrator"
          value={roleReason}
          onChange={setRoleReason}
          required
        />
      </ConfirmDialog>

      {/* Account Status Confirmation */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={`${statusTarget?.isActive ? 'Deactivate' : 'Activate'} Account — ${statusTarget?.fullName || ''}?`}
        description={
          statusTarget?.isActive
            ? 'Deactivated accounts immediately lose access to all protected backend endpoints.'
            : 'Re-activating restores login and API access for this user.'
        }
        confirmLabel={statusTarget?.isActive ? 'Confirm Deactivation' : 'Confirm Activation'}
        loading={updatingStatus}
        onConfirm={handleStatusChangeConfirm}
        onCancel={() => setStatusTarget(null)}
      >
        {statusError && <StatusNotice variant="error" message={statusError} />}
        <InputField
          id="status-change-reason"
          label="Audit Reason (Required, min 5 chars)"
          placeholder="e.g., Partner permit suspended pending compliance review"
          value={statusReason}
          onChange={setStatusReason}
          required
        />
      </ConfirmDialog>

      {/* Stage 9 Pickup Logistics History & Proof Evidence Modal */}
      <ModalFrame
        open={historyModal.open}
        title={
          historyModal.data?.pickup
            ? `Logistics Audit — ${historyModal.data.pickup.requestCode}`
            : 'Pickup Logistics History'
        }
        subtitle="Full dispatch offers, partner rejections/timeouts, timeline events, and handover evidence."
        onClose={() =>
          setHistoryModal({ open: false, loading: false, error: null, data: null })
        }
        maxWidth="max-w-3xl"
      >
        {historyModal.loading ? (
          <LoadingState label="Loading logistics audit trail..." />
        ) : historyModal.error ? (
          <StatusNotice variant="error" message={historyModal.error} />
        ) : historyModal.data ? (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Current Status</p>
                <div className="mt-1">
                  <StatusIndicator status={historyModal.data.pickup.status} />
                </div>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Assigned Partner</p>
                <p className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {historyModal.data.pickup.assignedPartner?.fullName || 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Designated Recycler</p>
                <p className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {historyModal.data.pickup.assignedRecycler?.facilityName || 'Not assigned yet'}
                </p>
              </div>
            </div>

            {/* Dispatch Offers History */}
            <div>
              <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-2">
                Dispatch Offers ({historyModal.data.dispatchOffers?.length || 0})
              </h3>
              {historyModal.data.dispatchOffers?.length > 0 ? (
                <div className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg">
                  {historyModal.data.dispatchOffers.map((offer) => (
                    <div
                      key={offer.id}
                      className="p-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                          {offer.partnerName}{' '}
                          <span className="font-mono text-[11px] opacity-75">
                            ({offer.assignmentSource}
                            {offer.distanceKm !== null
                              ? ` · ${offer.distanceKm.toFixed(1)} km`
                              : ''}
                            )
                          </span>
                        </p>
                        {offer.rejectionReason && (
                          <p className="text-red-700 dark:text-red-400 mt-0.5">
                            Reason: {offer.rejectionReason}
                          </p>
                        )}
                      </div>
                      <StatusIndicator status={offer.offerStatus} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  No dispatch offers recorded yet.
                </p>
              )}
            </div>

            {/* Collection & Delivery Evidence */}
            {(historyModal.data.collectionEvidence || historyModal.data.deliveryEvidence) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                {historyModal.data.collectionEvidence && (
                  <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1.5">
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Collection Evidence
                    </p>
                    <p>
                      Actual Weight:{' '}
                      <strong className="font-mono">
                        {historyModal.data.collectionEvidence.actualWeightKg.toFixed(2)} kg
                      </strong>
                    </p>
                    <p>
                      Admin Status: {historyModal.data.collectionEvidence.verificationStatus}
                    </p>
                    {historyModal.data.collectionEvidence.proofPhotoData && (
                      <img
                        src={historyModal.data.collectionEvidence.proofPhotoData}
                        alt="Collection proof"
                        className="mt-2 max-h-36 rounded border border-[#E2EAE9] dark:border-[#30464C] object-contain"
                      />
                    )}
                  </div>
                )}

                {historyModal.data.deliveryEvidence && (
                  <div className="p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-1.5">
                    <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Delivery &amp; Recycler Verification Evidence
                    </p>
                    <p>Status: {historyModal.data.deliveryEvidence.deliveryStatus}</p>
                    <p className="font-mono">
                      Delivered:{' '}
                      {historyModal.data.deliveryEvidence.deliveredWeightKg !== null
                        ? `${historyModal.data.deliveryEvidence.deliveredWeightKg.toFixed(2)} kg`
                        : '—'}{' '}
                      · Received:{' '}
                      {historyModal.data.deliveryEvidence.receivedWeightKg !== null
                        ? `${historyModal.data.deliveryEvidence.receivedWeightKg.toFixed(2)} kg`
                        : '—'}
                    </p>
                    {historyModal.data.deliveryEvidence.weightDiscrepancyKg !== null && (
                      <p className="font-mono">
                        Discrepancy:{' '}
                        {historyModal.data.deliveryEvidence.weightDiscrepancyKg > 0 ? '+' : ''}
                        {historyModal.data.deliveryEvidence.weightDiscrepancyKg.toFixed(3)} kg
                      </p>
                    )}
                    {historyModal.data.deliveryEvidence.acknowledgementRef && (
                      <p className="font-mono">
                        Ref: {historyModal.data.deliveryEvidence.acknowledgementRef}
                      </p>
                    )}
                    {historyModal.data.deliveryEvidence.proofPhotoData && (
                      <img
                        src={historyModal.data.deliveryEvidence.proofPhotoData}
                        alt="Delivery proof"
                        className="mt-2 max-h-36 rounded border border-[#E2EAE9] dark:border-[#30464C] object-contain"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Full Timeline */}
            <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
              <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-3">
                Chronological Event Log
              </h3>
              <LogisticsTimeline
                pickup={historyModal.data.pickup}
                events={historyModal.data.events || []}
              />
            </div>
          </div>
        ) : null}
      </ModalFrame>
    </WorkspaceShell>
  );
}
