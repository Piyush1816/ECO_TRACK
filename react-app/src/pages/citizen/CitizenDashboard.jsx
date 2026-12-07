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
  Eye,
  Pencil,
  XCircle,
  RefreshCw,
  Loader2,
  MapPin,
  Bot,
  Truck,
  Sparkles,
  ShieldCheck,
  Navigation,
  Save,
  Info,
} from 'lucide-react';
import WorkspaceShell from '../../components/layout/WorkspaceShell';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import InputField from '../../components/ui/InputField';
import DeviceTagInput from '../../components/ui/DeviceTagInput';
import DeviceTagList from '../../components/ui/DeviceTagList';
import LogisticsTimeline from '../../components/ui/LogisticsTimeline';
import LiveJourneyTracker from '../../components/ui/LiveJourneyTracker';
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
  fetchDefaultLocationSettings,
  updateCurrentUserProfile,
} from '../../services/authService';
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

const DEFAULT_CITIZEN_LOCATION_FALLBACK =
  'Lovely Professional University (LPU), Phagwara, Punjab, India';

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

const ACTIVE_TRACKING_STATUSES = new Set([
  'PENDING',
  'UNASSIGNED',
  'REASSIGNMENT_REQUIRED',
  'ASSIGNED',
  'ACCEPTED',
  'PICKUP_IN_PROGRESS',
  'COLLECTED',
  'DELIVERY_IN_PROGRESS',
  'AWAITING_RECYCLER_VERIFICATION',
]);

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
  const { user, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [aiInitialTab, setAiInitialTab] = useState('intake');

  // Admin-configurable default demonstration locations
  const [defaultLocations, setDefaultLocations] = useState({
    citizenPickupLocation: DEFAULT_CITIZEN_LOCATION_FALLBACK,
    partnerServiceArea: DEFAULT_CITIZEN_LOCATION_FALLBACK,
    recyclerCity: 'Jalandhar, Punjab, India',
  });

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
    serviceArea: user?.serviceArea || '',
    pickupLatitude: user?.latitude !== null && user?.latitude !== undefined ? String(user.latitude) : '',
    pickupLongitude: user?.longitude !== null && user?.longitude !== undefined ? String(user.longitude) : '',
    notes: '',
  });
  const [addressConfirmed, setAddressConfirmed] = useState(false);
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
  const [journeySummary, setJourneySummary] = useState(null);

  // Edit pickup modal state (PATCH /api/v1/pickups/:id)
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

  // Cancel confirmation dialog state
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Editable Citizen Profile state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    defaultAddress: '',
    serviceArea: '',
    latitude: '',
    longitude: '',
  });
  const [profileErrors, setProfileErrors] = useState({});
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState(null);
  const [profileGpsLoading, setProfileGpsLoading] = useState(false);
  const [profileGpsNotice, setProfileGpsNotice] = useState(null);

  // Load categories & configurable default locations
  useEffect(() => {
    const controller = new AbortController();
    setCategoriesLoading(true);
    setCategoriesError(null);

    Promise.all([
      fetchEwasteCategories({ signal: controller.signal }),
      fetchDefaultLocationSettings({ signal: controller.signal }).catch(() => null),
    ])
      .then(([catRes, locRes]) => {
        const list = catRes?.categories || [];
        setCategories(list);
        if (list.length > 0) {
          setPickupForm((prev) =>
            prev.categoryId ? prev : { ...prev, categoryId: list[0].id }
          );
        }
        if (locRes?.defaultLocations) {
          setDefaultLocations((prev) => ({ ...prev, ...locRes.defaultLocations }));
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

  // Sync saved user address / service area / optional GPS (saved profile always takes precedence)
  useEffect(() => {
    if (!user) return;
    setPickupForm((prev) => ({
      ...prev,
      pickupAddress: prev.pickupAddress || user.defaultAddress || '',
      serviceArea: prev.serviceArea || user.serviceArea || '',
      pickupLatitude:
        prev.pickupLatitude ||
        (user.latitude !== null && user.latitude !== undefined ? String(user.latitude) : ''),
      pickupLongitude:
        prev.pickupLongitude ||
        (user.longitude !== null && user.longitude !== undefined ? String(user.longitude) : ''),
    }));
  }, [user]);

  const syncProfileFormFromUser = useCallback(() => {
    setProfileForm({
      fullName: user?.fullName || '',
      phone: user?.phone || '',
      defaultAddress: user?.defaultAddress || '',
      serviceArea: user?.serviceArea || '',
      latitude:
        user?.latitude !== null && user?.latitude !== undefined ? String(user.latitude) : '',
      longitude:
        user?.longitude !== null && user?.longitude !== undefined ? String(user.longitude) : '',
    });
    setProfileErrors({});
    setProfileGpsNotice(null);
  }, [user]);

  useEffect(() => {
    if (!editingProfile) {
      syncProfileFormFromUser();
    }
  }, [editingProfile, syncProfileFormFromUser]);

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
        setJourneySummary(res?.journeySummary || null);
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

  const latestActivePickup = useMemo(
    () => pickups.find((p) => ACTIVE_TRACKING_STATUSES.has(p.status)) || null,
    [pickups]
  );

  const selectedCategoryName = useMemo(() => {
    const found = categories.find((c) => c.id === pickupForm.categoryId);
    return found?.name || 'Not selected';
  }, [categories, pickupForm.categoryId]);

  const suggestedCitizenLocation =
    defaultLocations.citizenPickupLocation || DEFAULT_CITIZEN_LOCATION_FALLBACK;

  const isUsingSuggestedDefault =
    Boolean(pickupForm.pickupAddress) &&
    pickupForm.pickupAddress.trim() === suggestedCitizenLocation.trim() &&
    user?.defaultAddress?.trim() !== suggestedCitizenLocation.trim();

  const handleUseCurrentLocation = () => {
    setGpsMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsMessage(
        'Browser geolocation is unavailable. You can still submit using your address and service area.'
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
        setGpsMessage('Current browser GPS attached for nearest-partner dispatch.');
        setLocatingGps(false);
      },
      () => {
        setGpsMessage(
          'Location permission declined or unavailable. Submit using your address and service area.'
        );
        setLocatingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleCaptureProfileGps = () => {
    setProfileGpsNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setProfileGpsNotice('Browser geolocation is unavailable on this device.');
      return;
    }
    setProfileGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setProfileForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setProfileGpsNotice('Live browser coordinates captured. Click Save Changes to persist.');
        setProfileGpsLoading(false);
      },
      () => {
        setProfileGpsNotice('Browser GPS permission denied or unavailable.');
        setProfileGpsLoading(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const validateFormFields = (form, { requireConfirmation = false } = {}) => {
    const nextErrors = {};
    if (!form.categoryId) {
      nextErrors.categoryId = 'Please select an e-waste category.';
    }
    if (!Array.isArray(form.deviceItems) || form.deviceItems.length === 0) {
      nextErrors.deviceItems = 'Please add at least one electronic device with its quantity.';
    }
    const weightVal = Number(form.estimatedWeightKg);
    if (!Number.isFinite(weightVal) || weightVal <= 0 || weightVal > 10000) {
      nextErrors.estimatedWeightKg = 'Estimated weight must be between 0.01 and 10000 kg.';
    }
    if (!form.preferredPickupDate) {
      nextErrors.preferredPickupDate = 'Preferred pickup date is required.';
    }
    if (!form.pickupAddress || form.pickupAddress.trim().length < 5) {
      nextErrors.pickupAddress = 'Collection address must be at least 5 characters.';
    }
    if (requireConfirmation && !addressConfirmed) {
      nextErrors.confirmation =
        'Please confirm your pickup address and device details before submitting.';
    }
    return nextErrors;
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    const nextErrors = validateFormFields(pickupForm, { requireConfirmation: true });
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
      setAddressConfirmed(false);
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
    setJourneySummary(null);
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

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileFeedback(null);
    const errors = {};

    if (!profileForm.fullName || profileForm.fullName.trim().length < 2) {
      errors.fullName = 'Full name must be at least 2 characters.';
    }
    if (profileForm.phone && profileForm.phone.trim().length > 32) {
      errors.phone = 'Phone number must be at most 32 characters.';
    }
    const hasLat = profileForm.latitude.trim() !== '';
    const hasLng = profileForm.longitude.trim() !== '';
    if (hasLat !== hasLng) {
      errors.location = 'Provide both latitude and longitude together, or leave both blank.';
    } else if (hasLat && hasLng) {
      const latNum = Number(profileForm.latitude);
      const lngNum = Number(profileForm.longitude);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
        errors.location = 'Latitude must be between -90 and 90.';
      } else if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        errors.location = 'Longitude must be between -180 and 180.';
      }
    }

    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setProfileSaving(true);
    try {
      await updateCurrentUserProfile({
        fullName: profileForm.fullName,
        phone: profileForm.phone,
        defaultAddress: profileForm.defaultAddress,
        serviceArea: profileForm.serviceArea,
        latitude: hasLat ? profileForm.latitude : null,
        longitude: hasLng ? profileForm.longitude : null,
      });
      await refreshUser();
      setEditingProfile(false);
      setProfileFeedback({
        variant: 'success',
        title: 'Profile Updated',
        message: 'Your citizen profile and saved pickup preferences were saved to PostgreSQL.',
      });
    } catch (err) {
      if (err?.details && typeof err.details === 'object') {
        setProfileErrors(err.details);
      }
      setProfileFeedback({
        variant: 'error',
        title: 'Could Not Save Profile',
        message: formatApiErrorMessage(err, 'Failed to update profile.'),
      });
    } finally {
      setProfileSaving(false);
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
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setAiInitialTab('intake');
              setActiveTab('ai-assistant');
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">AI Pickup</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setActiveTab('request-pickup')}
          >
            <Plus className="w-4 h-4" />
            <span>Request Pickup</span>
          </Button>
        </div>
      }
    >
      {/* Compact Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
            Welcome, {user?.fullName || 'Citizen'}
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#25343A]/75 dark:text-[#A9BEC0]">
            Schedule e-waste pickups with automatic partner dispatch and live milestone tracking.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => loadPickups()}
            disabled={listLoading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${listLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          {activeTab !== 'ai-assistant' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAiInitialTab('ask');
                setActiveTab('ai-assistant');
              }}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Ask AI</span>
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

      {/* Compact Citizen Dashboard Overview */}
      {activeTab === 'dashboard' && (
        <>
          {/* 4 Compact KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card padding="p-4">
              <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                <span>Total Requests</span>
                <ClipboardList className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {metrics.totalRequests}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                All recorded pickups
              </p>
            </Card>

            <Card padding="p-4">
              <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                <span>Active Pickups</span>
                <Truck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {metrics.activeRequests}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                Assigned or in transit
              </p>
            </Card>

            <Card padding="p-4">
              <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                <span>Completed Pickups</span>
                <CheckCircle2 className="w-4 h-4 text-[#35B6A4] dark:text-[#54D6BE]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {metrics.completedRequests}
              </p>
              <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#25343A]/65 dark:text-[#A9BEC0]">
                {metrics.totalVerifiedWeight} kg verified
              </p>
            </Card>

            <Card padding="p-4">
              <div className="flex items-center justify-between text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                <span>Pending Requests</span>
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                {metrics.pendingRequests}
              </p>
              <p className="mt-0.5 text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                Awaiting acceptance or dispatch
              </p>
            </Card>
          </div>

          {/* Balanced 2-Column Active Tracking & Quick Actions Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Card padding="p-4" className="lg:col-span-7 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Navigation className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
                  <h2 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Active Pickup Tracking
                  </h2>
                </div>
                {latestActivePickup && <StatusIndicator status={latestActivePickup.status} />}
              </div>

              {latestActivePickup ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    <div>
                      <p className="text-[#25343A]/60 dark:text-[#A9BEC0]">Request Code</p>
                      <p className="font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                        {latestActivePickup.requestCode}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#25343A]/60 dark:text-[#A9BEC0]">Collection Partner</p>
                      <p className="font-medium text-[#123F46] dark:text-[#EAF3F3] mt-0.5 truncate">
                        {latestActivePickup.assignedPartner?.fullName || 'Matching partner...'}
                      </p>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <p className="text-[#25343A]/60 dark:text-[#A9BEC0]">Preferred Date</p>
                      <p className="font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                        {latestActivePickup.preferredPickupDate}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                    <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0] truncate max-w-md">
                      {latestActivePickup.pickupAddress}
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleViewDetails(latestActivePickup.id)}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Track Live Journey</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                  <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                    No active pickup in transit right now. Start a request via AI Intake or the pickup form.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActiveTab('request-pickup')}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Schedule Pickup</span>
                  </Button>
                </div>
              )}
            </Card>

            <Card padding="p-4" className="lg:col-span-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
                  <h2 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Quick Actions
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                  Describe your devices in plain language with AI Pickup Intake, or manage your saved pickup address.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setAiInitialTab('intake');
                    setActiveTab('ai-assistant');
                  }}
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>AI Pickup Intake</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveTab('request-pickup')}
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Manual Form</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveTab('profile')}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </Button>
              </div>
            </Card>
          </div>
        </>
      )}

      {/* Requests Table (Dashboard & My Requests) */}
      {(activeTab === 'dashboard' || activeTab === 'my-requests') && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                {activeTab === 'dashboard'
                  ? 'Recent Pickup Requests'
                  : 'All My Pickup Requests'}
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">
                Showing {pickups.length} of {pagination.totalItems} request
                {pagination.totalItems === 1 ? '' : 's'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-1.5">
                <div className="relative w-48 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[#25343A]/45 dark:text-[#A9BEC0]/70 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search code, item, address..."
                    aria-label="Search pickup requests"
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] placeholder:text-[#25343A]/45 dark:placeholder:text-[#A9BEC0]/60 rounded-lg border border-[#E2EAE9] dark:border-[#30464C] focus:outline-none focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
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
                      <th className="py-3 px-4 whitespace-nowrap">Request Code</th>
                      <th className="py-3 px-4 whitespace-nowrap">Category &amp; Items</th>
                      <th className="py-3 px-4 whitespace-nowrap">Partner &amp; Recycler</th>
                      <th className="py-3 px-4 whitespace-nowrap">Date</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Weight</th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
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
                          <td className="py-3 px-4 font-mono text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] tabular-nums whitespace-nowrap">
                            {req.requestCode}
                          </td>
                          <td className="py-3 px-4">
                            <p className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                              {req.category?.name || 'Uncategorized'}
                            </p>
                            <div className="mt-1 max-w-xs">
                              <DeviceTagList
                                deviceItems={req.deviceItems}
                                itemsSummary={req.itemsSummary}
                                compact
                              />
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-[#25343A] dark:text-[#EAF3F3]/90 whitespace-nowrap">
                            <p>{req.assignedPartner?.fullName || 'Awaiting partner'}</p>
                            {req.assignedRecycler && (
                              <p className="text-[11px] text-[#087F8C] dark:text-[#54D6BE] mt-0.5">
                                {req.assignedRecycler.facilityName}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-[#25343A] dark:text-[#A9BEC0] tabular-nums whitespace-nowrap">
                            {req.preferredPickupDate}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <span className="text-[#25343A] dark:text-[#A9BEC0]">
                              Est. {Number(req.estimatedWeightKg).toFixed(1)} kg
                            </span>
                            {req.collectionRecord && (
                              <span className="block text-[11px] font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                                Col. {Number(req.collectionRecord.actualWeightKg).toFixed(1)} kg
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusIndicator status={req.status} />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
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

      {/* Redesigned Compact 2-Column Request Pickup Form */}
      {activeTab === 'request-pickup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Card padding="p-5" className="lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
              <div>
                <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Schedule an E-Waste Pickup Request
                </h2>
                <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                  Nearest eligible partner is dispatched automatically upon confirmation.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAiInitialTab('intake');
                  setActiveTab('ai-assistant');
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Use AI Intake</span>
              </Button>
            </div>

            {categoriesError && (
              <div className="mt-3">
                <StatusNotice
                  variant="error"
                  title="Categories Unavailable"
                  message={categoriesError}
                />
              </div>
            )}

            <form onSubmit={handleCreateSubmit} noValidate className="mt-4 space-y-3.5">
              {/* Row 1: Category & Preferred Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="pickup-category"
                    className="block text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1"
                  >
                    E-Waste Category <span className="text-[#087F8C] dark:text-[#54D6BE]">*</span>
                  </label>
                  <select
                    id="pickup-category"
                    value={pickupForm.categoryId}
                    disabled={categoriesLoading || categories.length === 0}
                    onChange={(e) =>
                      setPickupForm((prev) => ({ ...prev, categoryId: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C] focus:outline-none focus:ring-2 focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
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

              {/* Row 2: Device Tags */}
              <DeviceTagInput
                key={`create-devices-${createFormKey}`}
                id="pickup-device-items"
                label="Devices & Quantities"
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

              {/* Row 3: Estimated Weight & Service Area */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                  id="pickup-service-area"
                  label="Service Area / Zone (Dispatch Match)"
                  placeholder="e.g., LPU, Phagwara"
                  value={pickupForm.serviceArea}
                  onChange={(val) =>
                    setPickupForm((prev) => ({ ...prev, serviceArea: val }))
                  }
                />
              </div>

              {/* Row 4: Collection Address + Editable Default Location Helper */}
              <div className="space-y-2">
                <InputField
                  id="pickup-address"
                  label="Collection Address"
                  placeholder="Building, street, landmark, city"
                  value={pickupForm.pickupAddress}
                  onChange={(val) => {
                    setPickupForm((prev) => ({ ...prev, pickupAddress: val }));
                    setAddressConfirmed(false);
                  }}
                  error={pickupErrors.pickupAddress}
                  required
                />

                {/* Transparent Default Location Suggestion (Never overwrites saved address silently, never fakes GPS) */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F1F8F7]/80 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] text-[11px]">
                  <div className="flex items-center gap-1.5 text-[#25343A]/80 dark:text-[#A9BEC0] min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-[#087F8C] dark:text-[#54D6BE] shrink-0" />
                    <span className="truncate">
                      {user?.defaultAddress
                        ? 'Saved address active.'
                        : `Suggested default (editable): ${suggestedCitizenLocation}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {user?.defaultAddress && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickupForm((prev) => ({
                            ...prev,
                            pickupAddress: user.defaultAddress,
                            serviceArea: user.serviceArea || prev.serviceArea,
                          }));
                          setAddressConfirmed(false);
                        }}
                        className="px-2 py-0.5 rounded font-medium text-[#087F8C] dark:text-[#54D6BE] hover:bg-[#087F8C]/10 cursor-pointer"
                      >
                        Use Saved Address
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPickupForm((prev) => ({
                          ...prev,
                          pickupAddress: suggestedCitizenLocation,
                          serviceArea: prev.serviceArea || 'LPU, Phagwara',
                        }));
                        setAddressConfirmed(false);
                      }}
                      className="px-2 py-0.5 rounded font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                    >
                      Fill Suggested Default
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 5: Optional Real Browser GPS + Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-5 p-3 rounded-lg bg-[#F8FBFA] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Optional GPS Pin
                    </span>
                    <div className="flex items-center gap-1">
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
                        <span>Attach GPS</span>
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
                          Clear
                        </Button>
                      )}
                    </div>
                  </div>
                  {pickupForm.pickupLatitude && pickupForm.pickupLongitude ? (
                    <p className="text-[11px] font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
                      {pickupForm.pickupLatitude}, {pickupForm.pickupLongitude}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0]">
                      GPS is never fabricated; area-based dispatch works without GPS.
                    </p>
                  )}
                  {gpsMessage && (
                    <p className="text-[11px] text-[#25343A]/80 dark:text-[#A9BEC0]">{gpsMessage}</p>
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label
                    htmlFor="pickup-notes"
                    className="block text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-1"
                  >
                    Access &amp; Handling Notes (Optional)
                  </label>
                  <textarea
                    id="pickup-notes"
                    rows={2}
                    value={pickupForm.notes}
                    onChange={(e) =>
                      setPickupForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    placeholder="Gate instructions, floor number, battery precautions..."
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C] focus:outline-none focus:ring-2 focus:border-[#087F8C] dark:focus:border-[#54D6BE]"
                  />
                </div>
              </div>

              {/* Explicit Confirmation Checkbox */}
              <div className="pt-1">
                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F1F8F7]/70 dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addressConfirmed}
                    onChange={(e) => {
                      setAddressConfirmed(e.target.checked);
                      if (e.target.checked && pickupErrors.confirmation) {
                        setPickupErrors((prev) => ({ ...prev, confirmation: undefined }));
                      }
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-[#087F8C] text-[#087F8C] focus:ring-[#087F8C]"
                  />
                  <span className="text-xs text-[#123F46] dark:text-[#EAF3F3]">
                    I confirm the collection address, devices, and pickup date above are accurate for automatic partner dispatch.
                  </span>
                </label>
                {pickupErrors.confirmation && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {pickupErrors.confirmation}
                  </p>
                )}
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-2.5">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={creating || categoriesLoading || categories.length === 0}
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{creating ? 'Submitting & Dispatching...' : 'Confirm & Submit Pickup'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setActiveTab('dashboard')}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Card>

          {/* Right Column: Live Compact Request Summary & Automatic Dispatch Guide */}
          <div className="lg:col-span-5 space-y-4">
            <Card padding="p-4" className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2EAE9] dark:border-[#30464C]">
                <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Compact Request Summary
                </h3>
                {isUsingSuggestedDefault && (
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Suggested Default Location
                  </span>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
                <div>
                  <dt className="text-[#25343A]/60 dark:text-[#A9BEC0]">Category</dt>
                  <dd className="font-medium text-[#123F46] dark:text-[#EAF3F3] mt-0.5 truncate">
                    {selectedCategoryName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/60 dark:text-[#A9BEC0]">Preferred Date</dt>
                  <dd className="font-mono tabular-nums font-medium text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                    {pickupForm.preferredPickupDate || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/60 dark:text-[#A9BEC0]">Estimated Weight</dt>
                  <dd className="font-mono tabular-nums font-medium text-[#123F46] dark:text-[#EAF3F3] mt-0.5">
                    {pickupForm.estimatedWeightKg ? `${pickupForm.estimatedWeightKg} kg` : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/60 dark:text-[#A9BEC0]">Service Area</dt>
                  <dd className="font-medium text-[#123F46] dark:text-[#EAF3F3] mt-0.5 truncate">
                    {pickupForm.serviceArea || 'Optional'}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[#25343A]/60 dark:text-[#A9BEC0]">Devices ({pickupForm.deviceItems.length})</dt>
                  <dd className="mt-1">
                    {pickupForm.deviceItems.length > 0 ? (
                      <DeviceTagList deviceItems={pickupForm.deviceItems} compact />
                    ) : (
                      <span className="text-[#25343A]/55 dark:text-[#A9BEC0]">No devices added yet</span>
                    )}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[#25343A]/60 dark:text-[#A9BEC0]">Collection Address</dt>
                  <dd className="text-[#123F46] dark:text-[#EAF3F3] mt-0.5 break-words">
                    {pickupForm.pickupAddress || 'Not entered yet'}
                  </dd>
                </div>
              </dl>
            </Card>

            <Card padding="p-4" className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                <Info className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
                <span>Automatic Dispatch &amp; Custody Rules</span>
              </div>
              <ul className="space-y-2 text-xs text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
                <li>
                  <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Auto-Dispatch:
                  </strong>{' '}
                  Nearest eligible partner is assigned immediately via GPS distance or Service Area match—no Admin approval required.
                </li>
                <li>
                  <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Single Custody:
                  </strong>{' '}
                  The same partner collects, weighs, and delivers your e-waste to an authorized recycling facility.
                </li>
                <li>
                  <strong className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                    Flexibility:
                  </strong>{' '}
                  Edit while unassigned, or cancel any time prior to on-site collection.
                </li>
              </ul>
            </Card>
          </div>
        </div>
      )}

      {/* Complete Editable Citizen Profile Tab */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Card padding="p-5" className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
              <div>
                <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Personal &amp; Pickup Preferences
                </h2>
                <p className="text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                  Saved address and service area automatically pre-fill future pickup requests.
                </p>
              </div>
              {!editingProfile && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    syncProfileFormFromUser();
                    setProfileFeedback(null);
                    setEditingProfile(true);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </Button>
              )}
            </div>

            {profileFeedback && (
              <StatusNotice
                variant={profileFeedback.variant}
                title={profileFeedback.title}
                message={profileFeedback.message}
                onDismiss={() => setProfileFeedback(null)}
              />
            )}

            {!editingProfile ? (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Full Name</dt>
                  <dd className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                    {user?.fullName || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Phone Number</dt>
                  <dd className="mt-1 text-[#25343A] dark:text-[#EAF3F3]">
                    {user?.phone || 'Not provided'}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Default Pickup Address
                  </dt>
                  <dd className="mt-1 text-[#25343A] dark:text-[#EAF3F3]">
                    {user?.defaultAddress || 'Not saved yet'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Default Service Area
                  </dt>
                  <dd className="mt-1 text-[#25343A] dark:text-[#EAF3F3]">
                    {user?.serviceArea || 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Saved GPS Coordinates
                  </dt>
                  <dd className="mt-1 font-mono text-xs tabular-nums text-[#25343A] dark:text-[#EAF3F3]">
                    {user?.latitude !== null &&
                    user?.latitude !== undefined &&
                    user?.longitude !== null &&
                    user?.longitude !== undefined
                      ? `${user.latitude}, ${user.longitude}`
                      : 'Not saved (optional)'}
                  </dd>
                </div>
              </dl>
            ) : (
              <form onSubmit={handleProfileSave} noValidate className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <InputField
                    id="profile-fullname"
                    label="Full Name"
                    value={profileForm.fullName}
                    onChange={(val) =>
                      setProfileForm((prev) => ({ ...prev, fullName: val }))
                    }
                    error={profileErrors.fullName}
                    required
                  />
                  <InputField
                    id="profile-phone"
                    label="Phone Number"
                    placeholder="+91 98765 43210"
                    value={profileForm.phone}
                    onChange={(val) =>
                      setProfileForm((prev) => ({ ...prev, phone: val }))
                    }
                    error={profileErrors.phone}
                  />
                </div>

                <div className="space-y-1.5">
                  <InputField
                    id="profile-address"
                    label="Default Pickup Address"
                    placeholder="Building, street, city, postal code"
                    value={profileForm.defaultAddress}
                    onChange={(val) =>
                      setProfileForm((prev) => ({ ...prev, defaultAddress: val }))
                    }
                    error={profileErrors.defaultAddress}
                  />
                  {!profileForm.defaultAddress && (
                    <button
                      type="button"
                      onClick={() =>
                        setProfileForm((prev) => ({
                          ...prev,
                          defaultAddress: suggestedCitizenLocation,
                          serviceArea: prev.serviceArea || 'LPU, Phagwara',
                        }))
                      }
                      className="text-[11px] font-medium text-[#087F8C] dark:text-[#54D6BE] hover:underline cursor-pointer"
                    >
                      Use suggested default: {suggestedCitizenLocation}
                    </button>
                  )}
                </div>

                <InputField
                  id="profile-service-area"
                  label="Default Service Area / Zone"
                  placeholder="e.g., LPU, Phagwara"
                  value={profileForm.serviceArea}
                  onChange={(val) =>
                    setProfileForm((prev) => ({ ...prev, serviceArea: val }))
                  }
                  error={profileErrors.serviceArea}
                />

                <div className="p-3 rounded-lg bg-[#F8FBFA] dark:bg-[#16262C] border border-[#E2EAE9] dark:border-[#30464C] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                      Optional Saved GPS Coordinates
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleCaptureProfileGps}
                        disabled={profileGpsLoading}
                      >
                        {profileGpsLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MapPin className="w-3.5 h-3.5" />
                        )}
                        <span>Capture Browser GPS</span>
                      </Button>
                      {(profileForm.latitude || profileForm.longitude) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setProfileForm((prev) => ({
                              ...prev,
                              latitude: '',
                              longitude: '',
                            }));
                            setProfileGpsNotice('Coordinates cleared. Save to apply.');
                          }}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <InputField
                      id="profile-lat"
                      label="Latitude"
                      placeholder="e.g., 31.255992"
                      value={profileForm.latitude}
                      onChange={(val) =>
                        setProfileForm((prev) => ({ ...prev, latitude: val }))
                      }
                    />
                    <InputField
                      id="profile-lng"
                      label="Longitude"
                      placeholder="e.g., 75.705143"
                      value={profileForm.longitude}
                      onChange={(val) =>
                        setProfileForm((prev) => ({ ...prev, longitude: val }))
                      }
                    />
                  </div>
                  {profileErrors.location && (
                    <p className="text-xs text-red-700 dark:text-red-400">
                      {profileErrors.location}
                    </p>
                  )}
                  {profileGpsNotice && (
                    <p className="text-[11px] text-[#25343A]/75 dark:text-[#A9BEC0]">
                      {profileGpsNotice}
                    </p>
                  )}
                </div>

                <div className="pt-1 flex items-center gap-2.5">
                  <Button type="submit" variant="primary" size="sm" disabled={profileSaving}>
                    {profileSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{profileSaving ? 'Saving...' : 'Save Changes'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={profileSaving}
                    onClick={() => {
                      syncProfileFormFromUser();
                      setEditingProfile(false);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {/* Read-Only Account Identity & Permissions */}
          <Card padding="p-5" className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-[#E2EAE9] dark:border-[#30464C]">
              <ShieldCheck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Read-Only Account Identity
              </h3>
            </div>
            <dl className="space-y-3 text-xs">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Email Address</dt>
                <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {user?.email || '—'}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Account Role</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                    {user?.role || 'CITIZEN'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Account Status</dt>
                  <dd className="mt-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    {user?.isActive === false ? 'Inactive' : 'Active'}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">User ID</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-[#25343A]/80 dark:text-[#A9BEC0] break-all">
                  {user?.id || '—'}
                </dd>
              </div>
              <div className="pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0] mb-1">Permissions</dt>
                <dd className="text-[#25343A]/80 dark:text-[#A9BEC0] leading-relaxed">
                  Create, edit (unassigned), cancel, and track your own e-waste pickups; schedule via Citizen AI Pickup Intake. Role changes require an Administrator.
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      )}

      {/* Simplified EcoTrack Citizen AI Assistant Tab */}
      {activeTab === 'ai-assistant' && (
        <AiAssistantPanel
          key={`citizen-ai-${aiInitialTab}`}
          userRole={user?.role || 'CITIZEN'}
          initialTab={aiInitialTab}
          defaultCitizenPickupLocation={suggestedCitizenLocation}
          savedUserAddress={user?.defaultAddress || ''}
          savedServiceArea={user?.serviceArea || ''}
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
        subtitle="Status refreshed via server polling every 30s (database-backed milestones)."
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
          <div className="space-y-4 text-xs">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Assigned Partner</p>
                <p className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.assignedPartner?.fullName || 'Not yet assigned'}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                  Designated Recycling Centre
                </p>
                <p className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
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
                <p className="mt-0.5 font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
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
                <p className="mt-0.5 text-[#25343A] dark:text-[#EAF3F3]">
                  {selectedPickup.pickupAddress}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Service Area / Zone</p>
                <p className="mt-0.5 font-mono text-[#123F46] dark:text-[#EAF3F3]">
                  {selectedPickup.serviceArea || 'Not Specified'}
                </p>
              </div>
              <div>
                <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">GPS Coordinates</p>
                <p className="mt-0.5 font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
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
              <p className="text-[#25343A]/65 dark:text-[#A9BEC0] mb-1">Declared Devices</p>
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
              <h3 className="text-sm font-semibold text-[#123F46] dark:text-[#EAF3F3] mb-2.5">
                Chronological 11-Milestone Logistics Timeline
              </h3>
              <LogisticsTimeline pickup={selectedPickup} events={timelineEvents} />
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Edit Pickup Modal */}
      <ModalFrame
        open={editModalOpen}
        title={editTarget ? `Edit ${editTarget.requestCode}` : 'Edit Pickup Request'}
        subtitle="Editable while unassigned (PENDING, UNASSIGNED, or REASSIGNMENT_REQUIRED)."
        onClose={() => setEditModalOpen(false)}
      >
        <form onSubmit={handleEditSubmit} noValidate className="space-y-3.5">
          <div>
            <label
              htmlFor="edit-category"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1"
            >
              E-Waste Category
            </label>
            <select
              id="edit-category"
              value={editForm.categoryId}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, categoryId: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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

          <div className="pt-2 flex justify-end gap-2">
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
