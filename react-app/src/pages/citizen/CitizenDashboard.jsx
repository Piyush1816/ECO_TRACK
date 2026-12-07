import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  PlusCircle,
  ClipboardList,
  User,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Scale,
  Eye,
  Pencil,
  XCircle,
  RefreshCw,
  Loader2,
  MapPin,
  Bot,
} from 'lucide-react';
import WorkspaceShell from '../../components/layout/WorkspaceShell';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import InputField from '../../components/ui/InputField';
import DeviceTagInput from '../../components/ui/DeviceTagInput';
import DeviceTagList from '../../components/ui/DeviceTagList';
import LogisticsTimeline from '../../components/ui/LogisticsTimeline';
import AiAssistantPanel from '../../components/ui/AiAssistantPanel';
import { hydrateDevicesForEdit } from '../../utils/deviceItems';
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
import { fetchEwasteCategories } from '../../services/categoryService';
import {
  listMyPickups,
  createPickupRequest,
  getMyPickupTimeline,
  updateMyPickup,
  cancelMyPickup,
  calculateCitizenMetrics,
} from '../../services/pickupService';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'request-pickup', label: 'Request Pickup', icon: PlusCircle },
  { id: 'my-requests', label: 'My Requests', icon: ClipboardList },
  { id: 'ai-assistant', label: 'AI Assistant', icon: Bot },
  { id: 'profile', label: 'Profile', icon: User },
];

const PICKUP_STATUS_FILTERS = [
  { id: '', label: 'All Statuses' },
  { id: 'PENDING', label: 'Pending' },
  { id: 'UNASSIGNED', label: 'Unassigned (Queued)' },
  { id: 'REASSIGNMENT_REQUIRED', label: 'Reassignment Needed' },
  { id: 'ASSIGNED', label: 'Partner Assigned' },
  { id: 'ACCEPTED', label: 'Partner Accepted' },
  { id: 'PICKUP_IN_PROGRESS', label: 'Pickup In Progress' },
  { id: 'COLLECTED', label: 'Collected' },
  { id: 'DELIVERY_IN_PROGRESS', label: 'Delivery In Progress' },
  { id: 'AWAITING_RECYCLER_VERIFICATION', label: 'Awaiting Recycler Verification' },
  { id: 'DELIVERED', label: 'Delivered & Verified' },
  { id: 'RECYCLED', label: 'Recycled' },
  { id: 'CANCELLED', label: 'Cancelled' },
];

const EDITABLE_STATUSES = new Set(['PENDING', 'UNASSIGNED', 'REASSIGNMENT_REQUIRED']);
const CANCELLABLE_STATUSES = new Set([
  'PENDING',
  'UNASSIGNED',
  'REASSIGNMENT_REQUIRED',
  'ASSIGNED',
  'ACCEPTED',
  'PICKUP_IN_PROGRESS',
]);

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function CitizenDashboard() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');

  // Categories fetched live from GET /api/v1/categories
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(null);

  // Pickups fetched live from GET /api/v1/pickups/my
  const [pickups, setPickups] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    totalItems: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [statusFilter, setStatusFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  // Create Pickup Form state
  const [pickupForm, setPickupForm] = useState({
    categoryId: '',
    deviceItems: [],
    estimatedWeightKg: '',
    preferredPickupDate: getTodayIsoDate(),
    pickupAddress: user?.defaultAddress || '',
    serviceArea: '',
    pickupLatitude: '',
    pickupLongitude: '',
    notes: '',
  });
  const [pickupErrors, setPickupErrors] = useState({});
  const [creating, setCreating] = useState(false);
  const [createFormKey, setCreateFormKey] = useState(0);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsMessage, setGpsMessage] = useState(null);

  // Tracking & Details modal state (GET /api/v1/pickups/:id/timeline)
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailPickupId, setDetailPickupId] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [selectedPickup, setSelectedPickup] = useState(null);
  const [timelineEvents, setTimelineEvents] = useState([]);

  // Edit modal state (PATCH /api/v1/pickups/:id)
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editLegacySummary, setEditLegacySummary] = useState('');
  const [editForm, setEditForm] = useState({
    categoryId: '',
    deviceItems: [],
    estimatedWeightKg: '',
    preferredPickupDate: '',
    pickupAddress: '',
    serviceArea: '',
    notes: '',
  });
  const [editErrors, setEditErrors] = useState({});
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Cancel confirmation dialog state (PATCH /api/v1/pickups/:id/cancel)
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Load categories from backend
  useEffect(() => {
    const controller = new AbortController();
    setCategoriesLoading(true);
    setCategoriesError(null);

    fetchEwasteCategories({ signal: controller.signal })
      .then((res) => {
        const list = res?.categories || [];
        setCategories(list);
        if (list.length > 0) {
          setPickupForm((prev) =>
            prev.categoryId ? prev : { ...prev, categoryId: list[0].id }
          );
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setCategoriesError(
            formatApiErrorMessage(err, 'Failed to load e-waste categories.')
          );
        }
      })
      .finally(() => setCategoriesLoading(false));

    return () => controller.abort();
  }, []);

  // Keep default address synced when user profile loads
  useEffect(() => {
    if (user?.defaultAddress) {
      setPickupForm((prev) =>
        prev.pickupAddress ? prev : { ...prev, pickupAddress: user.defaultAddress }
      );
    }
  }, [user?.defaultAddress]);

  const loadPickups = useCallback(
    async ({ signal } = {}) => {
      setListLoading(true);
      setListError(null);
      try {
        const res = await listMyPickups(
          {
            page,
            limit: 10,
            status: statusFilter,
            search: appliedSearch,
          },
          { signal }
        );
        setPickups(res?.pickups || []);
        if (res?.pagination) {
          setPagination(res.pagination);
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setListError(
            formatApiErrorMessage(err, 'Failed to load your pickup requests.')
          );
        }
      } finally {
        setListLoading(false);
      }
    },
    [page, statusFilter, appliedSearch]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPickups({ signal: controller.signal });
    return () => controller.abort();
  }, [loadPickups]);

  const fetchPickupTracking = useCallback(
    async (pickupId, { silent = false, signal } = {}) => {
      if (!pickupId) return;
      if (!silent) {
        setDetailLoading(true);
        setDetailError(null);
      }
      try {
        const res = await getMyPickupTimeline(pickupId, { signal });
        setSelectedPickup(res?.pickup || null);
        setTimelineEvents(res?.events || []);
      } catch (err) {
        if (err?.name !== 'AbortError' && !silent) {
          setDetailError(
            formatApiErrorMessage(err, 'Unable to load pickup tracking timeline.')
          );
        }
      } finally {
        if (!silent) setDetailLoading(false);
      }
    },
    []
  );

  // Periodic polling (every 30s) while tracking modal is open
  useEffect(() => {
    if (!detailModalOpen || !detailPickupId) return;
    const timer = setInterval(() => {
      fetchPickupTracking(detailPickupId, { silent: true });
    }, 30000);
    return () => clearInterval(timer);
  }, [detailModalOpen, detailPickupId, fetchPickupTracking]);

  const metrics = useMemo(
    () => calculateCitizenMetrics(pickups, pagination.totalItems),
    [pickups, pagination.totalItems]
  );

  const handleUseCurrentLocation = () => {
    setGpsMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsMessage(
        'Browser geolocation is unavailable. You can still submit using your address and optional service area.'
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickupForm((prev) => ({
          ...prev,
          pickupLatitude: pos.coords.latitude.toFixed(6),
          pickupLongitude: pos.coords.longitude.toFixed(6),
        }));
        setGpsMessage('Current GPS coordinates attached for nearest-partner dispatch.');
        setLocatingGps(false);
      },
      () => {
        setGpsMessage(
          'Location permission denied or unavailable. Your request can still be submitted without GPS coordinates.'
        );
        setLocatingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const validateFormFields = (form) => {
    const nextErrors = {};
    if (!form.categoryId) {
      nextErrors.categoryId = 'Please select an e-waste category.';
    }
    if (!Array.isArray(form.deviceItems) || form.deviceItems.length === 0) {
      nextErrors.deviceItems =
        'Please add at least one electronic device with its quantity before submitting.';
    }
    const weightVal = Number(form.estimatedWeightKg);
    if (!Number.isFinite(weightVal) || weightVal <= 0 || weightVal > 10000) {
      nextErrors.estimatedWeightKg =
        'Estimated weight must be a positive number up to 10000 kg.';
    }
    if (!form.preferredPickupDate) {
      nextErrors.preferredPickupDate = 'Preferred pickup date is required.';
    }
    if (!form.pickupAddress || form.pickupAddress.trim().length < 5) {
      nextErrors.pickupAddress =
        'Collection address must be at least 5 characters.';
    }
    return nextErrors;
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    const nextErrors = validateFormFields(pickupForm);
    setPickupErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setCreating(true);
    try {
      const res = await createPickupRequest(pickupForm);
      const created = res?.pickup;
      const dispatched = res?.dispatch?.assigned;
      setFeedback({
        variant: 'success',
        title: dispatched
          ? 'Pickup Submitted & Partner Auto-Assigned'
          : 'Pickup Request Submitted',
        message:
          res?.message ||
          `Request ${created?.requestCode || ''} was saved with status ${
            created?.status || 'UNASSIGNED'
          }.`,
      });
      setPickupForm((prev) => ({
        ...prev,
        deviceItems: [],
        estimatedWeightKg: '',
        notes: '',
      }));
      setGpsMessage(null);
      setCreateFormKey((k) => k + 1);
      setPage(1);
      await loadPickups();
      setActiveTab('my-requests');
    } catch (err) {
      if (err?.details && typeof err.details === 'object' && !Array.isArray(err.details)) {
        setPickupErrors(err.details);
      }
      setFeedback({
        variant: 'error',
        title: 'Could Not Submit Pickup Request',
        message: formatApiErrorMessage(err, 'Failed to create pickup request.'),
      });
    } finally {
      setCreating(false);
    }
  };

  const handleViewDetails = async (pickupId) => {
    setDetailPickupId(pickupId);
    setDetailModalOpen(true);
    setSelectedPickup(null);
    setTimelineEvents([]);
    await fetchPickupTracking(pickupId);
  };

  const openEditModal = (pickup) => {
    const hydrated = hydrateDevicesForEdit(pickup);
    setEditTarget(pickup);
    setEditLegacySummary(hydrated.isLegacyConverted ? hydrated.originalSummary : '');
    setEditForm({
      categoryId: pickup.category?.id || '',
      deviceItems: hydrated.devices,
      estimatedWeightKg: String(pickup.estimatedWeightKg ?? ''),
      preferredPickupDate: pickup.preferredPickupDate || '',
      pickupAddress: pickup.pickupAddress || '',
      serviceArea: pickup.serviceArea || '',
      notes: pickup.notes || '',
    });
    setEditErrors({});
    setEditModalOpen(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    const nextErrors = validateFormFields(editForm);
    setEditErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setEditSubmitting(true);
    setFeedback(null);
    try {
      const res = await updateMyPickup(editTarget.id, editForm);
      setEditModalOpen(false);
      setEditTarget(null);
      setFeedback({
        variant: 'success',
        title: 'Pickup Request Updated',
        message: `Request ${res?.pickup?.requestCode || editTarget.requestCode} was updated.`,
      });
      await loadPickups();
    } catch (err) {
      if (err?.details && typeof err.details === 'object' && !Array.isArray(err.details)) {
        setEditErrors(err.details);
      }
      setFeedback({
        variant: 'error',
        title: 'Update Failed',
        message: formatApiErrorMessage(err, 'Unable to update pickup request.'),
      });
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelSubmitting(true);
    setFeedback(null);
    try {
      const res = await cancelMyPickup(cancelTarget.id, cancelReason);
      setFeedback({
        variant: 'success',
        title: 'Pickup Request Cancelled',
        message: `Request ${res?.pickup?.requestCode || cancelTarget.requestCode} has been marked CANCELLED.`,
      });
      setCancelTarget(null);
      setCancelReason('');
      await loadPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Cancellation Failed',
        message: formatApiErrorMessage(err, 'Unable to cancel pickup request.'),
      });
    } finally {
      setCancelSubmitting(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  return (
    <WorkspaceShell
      portalName="Citizen Portal"
      navItems={NAV_ITEMS}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      headerActions={
        <Button
          variant="primary"
          size="sm"
          onClick={() => setActiveTab('request-pickup')}
        >
          <Plus className="w-4 h-4" />
          <span>Request Pickup</span>
        </Button>
      }
    >
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
            Welcome, {user?.fullName || 'Citizen'}
          </h1>
          <p className="mt-1 text-sm text-[#25343A]/75 dark:text-[#A9BEC0]">
            Schedule e-waste pickups with automatic partner dispatch and track every milestone through recycling verification.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => loadPickups()}
            disabled={listLoading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${listLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          {activeTab !== 'request-pickup' && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setActiveTab('request-pickup')}
            >
              <Plus className="w-4 h-4" />
              <span>Request Pickup</span>
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <StatusNotice
          variant={feedback.variant}
          title={feedback.title}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {listError && (
        <StatusNotice
          variant="error"
          title="Unable to Load Pickup Requests"
          message={listError}
          onDismiss={() => setListError(null)}
        />
      )}

      {/* 4 Summary Metric Cards on Dashboard Tab */}
      {activeTab === 'dashboard' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <Card>
            <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              <span>Total Requests</span>
              <ClipboardList className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
            </div>
            <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {metrics.totalRequests}
            </p>
            <p className="mt-2 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
              Recorded in PostgreSQL
            </p>
          </Card>

          <Card>
            <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              <span>Delivered / Recycled (Page)</span>
              <CheckCircle2 className="w-4 h-4 text-[#35B6A4] dark:text-[#54D6BE]" />
            </div>
            <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {metrics.completedRequests}
            </p>
            <p className="mt-2 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
              Verified at recycling centres
            </p>
          </Card>

          <Card>
            <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              <span>Active Logistics (Page)</span>
              <Clock className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
            </div>
            <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {metrics.activeRequests}
            </p>
            <p className="mt-2 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
              Queued, assigned, or in transit
            </p>
          </Card>

          <Card>
            <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
              <span>Verified Weight (Page)</span>
              <Scale className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
            </div>
            <p className="mt-3 text-3xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {metrics.totalVerifiedWeight}{' '}
              <span className="text-lg font-normal">kg</span>
            </p>
            <p className="mt-2 text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
              Admin-verified collection weight
            </p>
          </Card>
        </div>
      )}

      {/* Requests Table (Dashboard & My Requests) */}
      {(activeTab === 'dashboard' || activeTab === 'my-requests') && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                {activeTab === 'dashboard'
                  ? 'Recent Pickup Requests'
                  : 'All My Pickup Requests'}
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                Showing {pickups.length} of {pagination.totalItems} request
                {pagination.totalItems === 1 ? '' : 's'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-2">
                <div className="relative w-52">
                  <Search className="w-4 h-4 text-[#25343A]/45 dark:text-[#A9BEC0]/70 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search code, item, address..."
                    aria-label="Search pickup requests"
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] placeholder:text-[#25343A]/45 dark:placeholder:text-[#A9BEC0]/60 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] focus:outline-none focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
                  />
                </div>
                <Button type="submit" variant="secondary" size="sm">
                  Search
                </Button>
              </form>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter requests by status"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              >
                {PICKUP_STATUS_FILTERS.map((item) => (
                  <option key={item.id || 'all'} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {listLoading ? (
            <LoadingState label="Loading your pickup requests..." />
          ) : pickups.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      <th className="py-3.5 px-6 whitespace-nowrap">Request Code</th>
                      <th className="py-3.5 px-6 whitespace-nowrap">Category &amp; Items</th>
                      <th className="py-3.5 px-6 whitespace-nowrap">Partner &amp; Recycler</th>
                      <th className="py-3.5 px-6 whitespace-nowrap">Preferred Date</th>
                      <th className="py-3.5 px-6 text-right whitespace-nowrap">Weight</th>
                      <th className="py-3.5 px-6 whitespace-nowrap">Status</th>
                      <th className="py-3.5 px-6 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-sm">
                    {pickups.map((req) => {
                      const canEdit = EDITABLE_STATUSES.has(req.status);
                      const canCancel =
                        CANCELLABLE_STATUSES.has(req.status) && !req.collectionRecord;
                      return (
                        <tr
                          key={req.id}
                          className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70 transition-colors"
                        >
                          <td className="py-4 px-6 font-mono text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] tabular-nums whitespace-nowrap">
                            {req.requestCode}
                          </td>
                          <td className="py-4 px-6">
                            <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                              {req.category?.name || 'Uncategorized'}
                            </p>
                            <div className="mt-1 max-w-sm">
                              <DeviceTagList
                                deviceItems={req.deviceItems}
                                itemsSummary={req.itemsSummary}
                                compact
                              />
                            </div>
                          </td>
                          <td className="py-4 px-6 text-xs text-[#25343A] dark:text-[#EAF3F3]/90 whitespace-nowrap">
                            <p>{req.assignedPartner?.fullName || 'Awaiting partner'}</p>
                            {req.assignedRecycler && (
                              <p className="text-[11px] text-[#087F8C] dark:text-[#54D6BE] mt-0.5">
                                {req.assignedRecycler.facilityName}
                              </p>
                            )}
                          </td>
                          <td className="py-4 px-6 font-mono text-xs text-[#25343A] dark:text-[#A9BEC0] tabular-nums whitespace-nowrap">
                            {req.preferredPickupDate}
                          </td>
                          <td className="py-4 px-6 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <span className="text-[#25343A] dark:text-[#A9BEC0]">
                              Est. {Number(req.estimatedWeightKg).toFixed(1)} kg
                            </span>
                            {req.collectionRecord && (
                              <span className="block text-[11px] font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                                Col. {Number(req.collectionRecord.actualWeightKg).toFixed(1)} kg
                              </span>
                            )}
                          </td>
                          <td className="py-4 px-6 whitespace-nowrap">
                            <StatusIndicator status={req.status} />
                          </td>
                          <td className="py-4 px-6 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleViewDetails(req.id)}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Track</span>
                              </Button>
                              {canEdit && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openEditModal(req)}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </Button>
                              )}
                              {canCancel && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                                  onClick={() => {
                                    setCancelTarget(req);
                                    setCancelReason('');
                                  }}
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Cancel</span>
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
                disabled={listLoading}
              />
            </>
          ) : (
            <EmptyState
              title="No pickup requests found"
              description={
                statusFilter || appliedSearch
                  ? 'No requests matched your active filter or search term.'
                  : 'You have not submitted any e-waste pickup requests yet.'
              }
              action={
                statusFilter || appliedSearch ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setStatusFilter('');
                      setSearchInput('');
                      setAppliedSearch('');
                      setPage(1);
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setActiveTab('request-pickup')}
                  >
                    <Plus className="w-4 h-4" />
                    <span>Schedule First Pickup</span>
                  </Button>
                )
              }
            />
          )}
        </Card>
      )}

      {/* Request Pickup Form */}
      {activeTab === 'request-pickup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7">
            <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Schedule an E-Waste Pickup Request
            </h2>
            <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
              EcoTrack automatically dispatches the nearest available collection partner to pick up and transport your e-waste to an authorized recycling centre.
            </p>

            {categoriesError && (
              <div className="mt-4">
                <StatusNotice
                  variant="error"
                  title="Categories Unavailable"
                  message={categoriesError}
                />
              </div>
            )}

            <form onSubmit={handleCreateSubmit} noValidate className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="pickup-category"
                  className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                >
                  E-Waste Category
                  <span className="text-[#087F8C] dark:text-[#54D6BE] ml-0.5">*</span>
                </label>
                <select
                  id="pickup-category"
                  value={pickupForm.categoryId}
                  disabled={categoriesLoading || categories.length === 0}
                  onChange={(e) =>
                    setPickupForm((prev) => ({
                      ...prev,
                      categoryId: e.target.value,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C] focus:outline-none focus:ring-2 focus:border-[#087F8C] dark:focus:border-[#54D6BE] focus:ring-[#087F8C]/20 dark:focus:ring-[#54D6BE]/25 disabled:opacity-60"
                >
                  {categoriesLoading ? (
                    <option value="">Loading categories...</option>
                  ) : categories.length === 0 ? (
                    <option value="">No active categories found</option>
                  ) : (
                    categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))
                  )}
                </select>
                {(pickupErrors.categoryId || pickupErrors.category) && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {pickupErrors.categoryId || pickupErrors.category}
                  </p>
                )}
              </div>

              <DeviceTagInput
                key={`create-devices-${createFormKey}`}
                id="pickup-device-items"
                label="Device Details & Quantity"
                devices={pickupForm.deviceItems}
                onChange={(nextDevices) => {
                  setPickupForm((prev) => ({ ...prev, deviceItems: nextDevices }));
                  if (pickupErrors.deviceItems || pickupErrors.itemsSummary) {
                    setPickupErrors((prev) => ({
                      ...prev,
                      deviceItems: undefined,
                      itemsSummary: undefined,
                    }));
                  }
                }}
                error={pickupErrors.deviceItems || pickupErrors.itemsSummary}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  id="pickup-weight"
                  label="Estimated Weight (kg)"
                  type="number"
                  placeholder="e.g., 5.5"
                  value={pickupForm.estimatedWeightKg}
                  onChange={(val) =>
                    setPickupForm((prev) => ({ ...prev, estimatedWeightKg: val }))
                  }
                  error={pickupErrors.estimatedWeightKg}
                  required
                />

                <InputField
                  id="pickup-date"
                  label="Preferred Pickup Date"
                  type="date"
                  value={pickupForm.preferredPickupDate}
                  onChange={(val) =>
                    setPickupForm((prev) => ({ ...prev, preferredPickupDate: val }))
                  }
                  error={pickupErrors.preferredPickupDate}
                  required
                />
              </div>

              <InputField
                id="pickup-address"
                label="Collection Address"
                placeholder="Enter building, street, and sector"
                value={pickupForm.pickupAddress}
                onChange={(val) =>
                  setPickupForm((prev) => ({ ...prev, pickupAddress: val }))
                }
                error={pickupErrors.pickupAddress}
                required
              />

              {/* Optional Dispatch Location Helpers (Service Area + Browser GPS) */}
              <div className="p-3.5 rounded-lg bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Automatic Dispatch Location (Service Area &amp; Optional GPS)
                    </p>
                    <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                      Enter a Service Area (e.g., <span className="font-mono font-semibold">LPU</span>) so Stage 9 automatic dispatch and the Dispatch Agent can match collection partners even when GPS coordinates are omitted.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleUseCurrentLocation}
                      disabled={locatingGps}
                    >
                      {locatingGps ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5" />
                      )}
                      <span>Use Current Location</span>
                    </Button>
                    {pickupForm.pickupLatitude && pickupForm.pickupLongitude && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPickupForm((prev) => ({
                            ...prev,
                            pickupLatitude: '',
                            pickupLongitude: '',
                          }));
                          setGpsMessage(null);
                        }}
                      >
                        Clear GPS
                      </Button>
                    )}
                  </div>
                </div>

                <InputField
                  id="pickup-service-area"
                  label="Service Area / Zone (Recommended for Area-Based Dispatch)"
                  placeholder="e.g., LPU or Sector 18, Noida"
                  value={pickupForm.serviceArea}
                  onChange={(val) =>
                    setPickupForm((prev) => ({ ...prev, serviceArea: val }))
                  }
                />

                {pickupForm.pickupLatitude && pickupForm.pickupLongitude && (
                  <p className="text-[11px] font-mono text-[#087F8C] dark:text-[#54D6BE]">
                    Attached coordinates: {pickupForm.pickupLatitude}, {pickupForm.pickupLongitude}
                  </p>
                )}

                {gpsMessage && (
                  <p className="text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0]">
                    {gpsMessage}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="pickup-notes"
                  className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
                >
                  Additional Notes (Optional)
                </label>
                <textarea
                  id="pickup-notes"
                  rows={3}
                  value={pickupForm.notes}
                  onChange={(e) =>
                    setPickupForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder="Gate access instructions, floor number, battery precautions..."
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C] focus:outline-none focus:ring-2 focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={creating || categoriesLoading || categories.length === 0}
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{creating ? 'Submitting & Dispatching...' : 'Submit Pickup Request'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setActiveTab('dashboard')}
                >
                  Back to Overview
                </Button>
              </div>
            </form>
          </Card>

          <Card className="lg:col-span-5 space-y-4">
            <h3 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              How EcoTrack Logistics Works
            </h3>
            <ul className="space-y-3 text-xs text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
              <li>
                <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  01. Automatic Partner Dispatch:
                </strong>{' '}
                Your request is automatically matched to the nearest available collection partner based on location (or matching Service Area fallback) and active workload.
              </li>
              <li>
                <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  02. End-to-End Custody:
                </strong>{' '}
                The same collection partner collects your e-waste, weighs it, and transports it directly to an authorized recycling centre.
              </li>
              <li>
                <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  03. Editing &amp; Cancellation Rules:
                </strong>{' '}
                Requests can be edited while unassigned and cancelled any time before e-waste collection is recorded.
              </li>
            </ul>
          </Card>
        </div>
      )}

      {/* Profile Tab */}
      {activeTab === 'profile' && (
        <Card className="max-w-2xl space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Citizen Account Profile
            </h2>
            <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
              Loaded directly from PostgreSQL via <code>GET /api/v1/auth/me</code>.
            </p>
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] text-sm">
            <div>
              <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Full Name</dt>
              <dd className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                {user?.fullName || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Email Address</dt>
              <dd className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                {user?.email || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Account Role</dt>
              <dd className="mt-1 font-mono text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                {user?.role || 'CITIZEN'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Phone</dt>
              <dd className="mt-1 text-[#25343A] dark:text-[#EAF3F3]">
                {user?.phone || 'Not provided'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                Default Pickup Address
              </dt>
              <dd className="mt-1 text-[#25343A] dark:text-[#EAF3F3]">
                {user?.defaultAddress || 'Not provided'}
              </dd>
            </div>
          </dl>
        </Card>
      )}

      {/* EcoTrack AI Assistant Tab */}
      {activeTab === 'ai-assistant' && (
        <AiAssistantPanel
          userRole={user?.role || 'CITIZEN'}
          onPickupCreated={() => {
            setPage(1);
            loadPickups();
          }}
          onViewPickupTracking={(pickupId) => {
            if (pickupId) {
              handleViewDetails(pickupId);
            }
          }}
        />
      )}

      {/* Tracking & Details Modal */}
      <ModalFrame
        open={detailModalOpen}
        title={
          selectedPickup
            ? `Track Request ${selectedPickup.requestCode}`
            : 'Pickup Logistics Tracking'
        }
        subtitle="Status refreshed via server polling every 30s (database-backed milestones, no simulated GPS)."
        onClose={() => {
          setDetailModalOpen(false);
          setDetailPickupId(null);
        }}
        maxWidth="max-w-2xl"
      >
        {detailLoading ? (
          <LoadingState label="Loading logistics timeline..." />
        ) : detailError ? (
          <StatusNotice variant="error" message={detailError} />
        ) : selectedPickup ? (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
              <div className="flex items-center gap-2">
                <StatusIndicator status={selectedPickup.status} />
                <span className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.category?.name}
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fetchPickupTracking(selectedPickup.id)}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Status</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Assigned Partner</p>
                <p className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.assignedPartner?.fullName || 'Not yet assigned'}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Designated Recycling Centre
                </p>
                <p className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.assignedRecycler
                    ? selectedPickup.assignedRecycler.facilityName
                    : 'Assigned upon e-waste collection'}
                </p>
                {selectedPickup.assignedRecycler?.facilityAddress && (
                  <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0]">
                    {selectedPickup.assignedRecycler.facilityAddress}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Weight Progression</p>
                <p className="mt-1 font-mono text-[#123F46] dark:text-[#EAF3F3]">
                  Est. {Number(selectedPickup.estimatedWeightKg).toFixed(2)} kg
                  {selectedPickup.collectionRecord
                    ? ` → Collected ${Number(
                        selectedPickup.collectionRecord.actualWeightKg
                      ).toFixed(2)} kg`
                    : ''}
                  {selectedPickup.deliveryRecord?.receivedWeightKg !== null &&
                  selectedPickup.deliveryRecord?.receivedWeightKg !== undefined
                    ? ` → Recycler Verified ${Number(
                        selectedPickup.deliveryRecord.receivedWeightKg
                      ).toFixed(2)} kg`
                    : ''}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Pickup Address</p>
                <p className="mt-1 text-[#25343A] dark:text-[#EAF3F3]">
                  {selectedPickup.pickupAddress}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Service Area / Zone</p>
                <p className="mt-1 font-mono text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.serviceArea || 'Not Specified'}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">GPS Coordinates</p>
                <p className="mt-1 font-mono text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.pickupLatitude !== null &&
                  selectedPickup.pickupLatitude !== undefined &&
                  selectedPickup.pickupLongitude !== null &&
                  selectedPickup.pickupLongitude !== undefined
                    ? `${selectedPickup.pickupLatitude}, ${selectedPickup.pickupLongitude}`
                    : 'Not Provided'}
                </p>
              </div>
            </div>

            <div>
              <p className="text-[#25343A]/65 dark:text-[#A9BEC0] mb-1.5">
                Declared Devices
              </p>
              <DeviceTagList
                deviceItems={selectedPickup.deviceItems}
                itemsSummary={selectedPickup.itemsSummary}
                compact
              />
            </div>

            <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
              <LiveJourneyTracker
                pickup={selectedPickup}
                journeySummary={journeySummary}
              />
            </div>

            <div className="pt-3 border-t border-[#E2EAE9] dark:border-[#30464C]">
              <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-3">
                Chronological 11-Milestone Logistics Timeline
              </h3>
              <LogisticsTimeline pickup={selectedPickup} events={timelineEvents} />
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Edit Modal */}
      <ModalFrame
        open={editModalOpen}
        title={editTarget ? `Edit ${editTarget.requestCode}` : 'Edit Pickup Request'}
        subtitle="Editable while unassigned (PENDING, UNASSIGNED, or REASSIGNMENT_REQUIRED)."
        onClose={() => setEditModalOpen(false)}
      >
        <form onSubmit={handleEditSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="edit-category"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              E-Waste Category
            </label>
            <select
              id="edit-category"
              value={editForm.categoryId}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, categoryId: e.target.value }))
              }
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <DeviceTagInput
            key={`edit-devices-${editTarget?.id || 'none'}`}
            id="edit-device-items"
            label="Device Details & Quantity"
            devices={editForm.deviceItems}
            onChange={(nextDevices) => {
              setEditForm((prev) => ({ ...prev, deviceItems: nextDevices }));
              if (editErrors.deviceItems || editErrors.itemsSummary) {
                setEditErrors((prev) => ({
                  ...prev,
                  deviceItems: undefined,
                  itemsSummary: undefined,
                }));
              }
            }}
            error={editErrors.deviceItems || editErrors.itemsSummary}
            legacyOriginalSummary={editLegacySummary}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="edit-weight"
              label="Estimated Weight (kg)"
              type="number"
              value={editForm.estimatedWeightKg}
              onChange={(val) =>
                setEditForm((prev) => ({ ...prev, estimatedWeightKg: val }))
              }
              error={editErrors.estimatedWeightKg}
              required
            />
            <InputField
              id="edit-date"
              label="Preferred Pickup Date"
              type="date"
              value={editForm.preferredPickupDate}
              onChange={(val) =>
                setEditForm((prev) => ({ ...prev, preferredPickupDate: val }))
              }
              error={editErrors.preferredPickupDate}
              required
            />
          </div>

          <InputField
            id="edit-address"
            label="Collection Address"
            value={editForm.pickupAddress}
            onChange={(val) => setEditForm((prev) => ({ ...prev, pickupAddress: val }))}
            error={editErrors.pickupAddress}
            required
          />

          <InputField
            id="edit-service-area"
            label="Service Area (Optional)"
            value={editForm.serviceArea}
            onChange={(val) => setEditForm((prev) => ({ ...prev, serviceArea: val }))}
          />

          <InputField
            id="edit-notes"
            label="Notes (Optional)"
            value={editForm.notes}
            onChange={(val) => setEditForm((prev) => ({ ...prev, notes: val }))}
            error={editErrors.notes}
          />

          <div className="pt-2 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditModalOpen(false)}
              disabled={editSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={editSubmitting}>
              {editSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Changes</span>
            </Button>
          </div>
        </form>
      </ModalFrame>

      {/* Cancel Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel Request ${cancelTarget?.requestCode || ''}?`}
        description="This marks the pickup request as CANCELLED without deleting its record. Active partner offers will be closed."
        confirmLabel="Confirm Cancellation"
        loading={cancelSubmitting}
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      >
        <InputField
          id="cancel-reason"
          label="Cancellation Reason (Optional)"
          placeholder="e.g., Rescheduling for next week"
          value={cancelReason}
          onChange={setCancelReason}
        />
      </ConfirmDialog>
    </WorkspaceShell>
  );
}
