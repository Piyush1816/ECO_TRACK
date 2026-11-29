import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Truck,
  PackageCheck,
  History,
  ClipboardCheck,
  User,
  Search,
  RefreshCw,
  Eye,
  CheckCircle2,
  XCircle,
  Play,
  Scale,
  MapPin,
  Navigation,
  ExternalLink,
  Loader2,
  Upload,
  AlertTriangle,
  Power,
} from 'lucide-react';
import WorkspaceShell from '../../components/layout/WorkspaceShell';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import InputField from '../../components/ui/InputField';
import DeviceTagInput from '../../components/ui/DeviceTagInput';
import DeviceTagList from '../../components/ui/DeviceTagList';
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
import {
  getPartnerProfile,
  updatePartnerAvailability,
  updatePartnerLocation,
  listPartnerPickups,
  getPartnerPickupById,
  acceptPartnerPickup,
  rejectPartnerPickup,
  startPartnerPickup,
  submitPartnerCollection,
  startPartnerDelivery,
  submitPartnerDelivery,
  listPartnerCollections,
  getPartnerCollectionById,
} from '../../services/partnerService';

const NAV_ITEMS = [
  { id: 'new-assignments', label: 'New Assignments', icon: BellRing },
  { id: 'active-pickup', label: 'Active Pickup', icon: Truck },
  { id: 'recycler-delivery', label: 'Recycler Delivery', icon: PackageCheck },
  { id: 'history', label: 'Delivery History', icon: History },
  { id: 'collections', label: 'Collection Records', icon: ClipboardCheck },
  { id: 'profile', label: 'Profile & Location', icon: User },
];

const COLLECTION_STATUS_OPTIONS = [
  { id: '', label: 'All' },
  { id: 'PENDING', label: 'Pending Verification' },
  { id: 'VERIFIED', label: 'Verified' },
  { id: 'REJECTED', label: 'Rejected' },
];

const MAX_PHOTO_BYTES = 500 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function buildExternalMapsUrl({ latitude, longitude, address }) {
  if (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${latitude},${longitude}`
    )}`;
  }
  if (address && address.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      address.trim()
    )}`;
  }
  return null;
}

function readProofPhotoFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve(null);
      return;
    }
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      reject(new Error('Only JPEG, PNG, or WebP proof images are allowed.'));
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      reject(new Error('Proof image must be 500 KB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        fileName: file.name,
        mimeType: file.type,
        dataUrl: String(reader.result || ''),
      });
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

export default function PartnerDashboard() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('new-assignments');
  const [feedback, setFeedback] = useState(null);

  // Partner logistics profile (availability, service area, coordinates, workload)
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [togglingAvailability, setTogglingAvailability] = useState(false);

  // Location settings form
  const [locationForm, setLocationForm] = useState({
    serviceArea: '',
    serviceRadiusKm: '25',
    maxActiveJobs: '3',
    latitude: '',
    longitude: '',
  });
  const [savingLocation, setSavingLocation] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locationError, setLocationError] = useState(null);

  // Pickups list (fetched up to 50 and grouped cleanly across operational tabs)
  const [pickups, setPickups] = useState([]);
  const [pickupSearchInput, setPickupSearchInput] = useState('');
  const [pickupSearch, setPickupSearch] = useState('');
  const [pickupDate, setPickupDate] = useState('');
  const [pickupsLoading, setPickupsLoading] = useState(true);
  const [pickupsError, setPickupsError] = useState(null);

  // Collection History state
  const [collections, setCollections] = useState([]);
  const [collectionPagination, setCollectionPagination] = useState({
    page: 1,
    totalPages: 0,
    totalItems: 0,
  });
  const [collectionPage, setCollectionPage] = useState(1);
  const [collectionStatus, setCollectionStatus] = useState('');
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionsError, setCollectionsError] = useState(null);

  // Detail modal state (pickup or collection)
  const [detailModal, setDetailModal] = useState({
    open: false,
    type: null,
    loading: false,
    error: null,
    data: null,
  });

  // Accept & Reject modals
  const [acceptTarget, setAcceptTarget] = useState(null);
  const [accepting, setAccepting] = useState(false);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState(null);
  const [rejecting, setRejecting] = useState(false);

  // Quick transition action busy ID
  const [busyPickupId, setBusyPickupId] = useState(null);

  // Collect modal
  const [collectTarget, setCollectTarget] = useState(null);
  const [collectWeight, setCollectWeight] = useState('');
  const [collectNotes, setCollectNotes] = useState('');
  const [collectDevices, setCollectDevices] = useState([]);
  const [collectPhoto, setCollectPhoto] = useState(null);
  const [collectError, setCollectError] = useState(null);
  const [collecting, setCollecting] = useState(false);

  // Confirm Delivery modal
  const [deliverTarget, setDeliverTarget] = useState(null);
  const [deliverWeight, setDeliverWeight] = useState('');
  const [deliverRef, setDeliverRef] = useState('');
  const [deliverNotes, setDeliverNotes] = useState('');
  const [deliverPhoto, setDeliverPhoto] = useState(null);
  const [deliverError, setDeliverError] = useState(null);
  const [delivering, setDelivering] = useState(false);

  const loadPartnerProfile = useCallback(async ({ signal } = {}) => {
    setProfileLoading(true);
    try {
      const res = await getPartnerProfile({ signal });
      const p = res?.profile || null;
      setProfile(p);
      if (p) {
        setLocationForm({
          serviceArea: p.serviceArea || '',
          serviceRadiusKm: String(p.serviceRadiusKm ?? 25),
          maxActiveJobs: String(p.maxActiveJobs ?? 3),
          latitude: p.latitude !== null && p.latitude !== undefined ? String(p.latitude) : '',
          longitude: p.longitude !== null && p.longitude !== undefined ? String(p.longitude) : '',
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setFeedback({
          variant: 'error',
          title: 'Profile Sync Failed',
          message: formatApiErrorMessage(err, 'Unable to load partner logistics profile.'),
        });
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const loadAssignedPickups = useCallback(
    async ({ signal } = {}) => {
      setPickupsLoading(true);
      setPickupsError(null);
      try {
        const res = await listPartnerPickups(
          {
            page: 1,
            limit: 50,
            preferredPickupDate: pickupDate,
            search: pickupSearch,
          },
          { signal }
        );
        setPickups(res?.pickups || []);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setPickupsError(formatApiErrorMessage(err, 'Failed to load assigned pickups.'));
        }
      } finally {
        setPickupsLoading(false);
      }
    },
    [pickupDate, pickupSearch]
  );

  const loadCollections = useCallback(
    async ({ signal } = {}) => {
      setCollectionsLoading(true);
      setCollectionsError(null);
      try {
        const res = await listPartnerCollections(
          {
            page: collectionPage,
            limit: 10,
            verificationStatus: collectionStatus,
          },
          { signal }
        );
        setCollections(res?.collections || []);
        if (res?.pagination) setCollectionPagination(res.pagination);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setCollectionsError(
            formatApiErrorMessage(err, 'Failed to load collection history.')
          );
        }
      } finally {
        setCollectionsLoading(false);
      }
    },
    [collectionPage, collectionStatus]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadPartnerProfile({ signal: controller.signal });
    return () => controller.abort();
  }, [loadPartnerProfile]);

  useEffect(() => {
    const controller = new AbortController();
    if (activeTab === 'collections') {
      loadCollections({ signal: controller.signal });
    } else if (activeTab !== 'profile') {
      loadAssignedPickups({ signal: controller.signal });
    }
    return () => controller.abort();
  }, [activeTab, loadAssignedPickups, loadCollections]);

  // Group pickups by operational stage
  const groupedPickups = useMemo(() => {
    return {
      newAssignments: pickups.filter((p) => p.status === 'ASSIGNED'),
      activePickup: pickups.filter((p) =>
        ['ACCEPTED', 'PICKUP_IN_PROGRESS'].includes(p.status)
      ),
      recyclerDelivery: pickups.filter((p) =>
        ['COLLECTED', 'DELIVERY_IN_PROGRESS', 'AWAITING_RECYCLER_VERIFICATION'].includes(
          p.status
        )
      ),
      history: pickups.filter((p) =>
        ['DELIVERED', 'RECYCLED', 'CANCELLED'].includes(p.status)
      ),
    };
  }, [pickups]);

  const handleToggleAvailability = async () => {
    if (!profile) return;
    const nextStatus =
      profile.availabilityStatus === 'AVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE';
    setTogglingAvailability(true);
    setFeedback(null);
    try {
      const res = await updatePartnerAvailability(nextStatus);
      setProfile(res?.profile || { ...profile, availabilityStatus: nextStatus });
      setFeedback({
        variant: 'success',
        title: `Availability: ${nextStatus}`,
        message:
          nextStatus === 'AVAILABLE'
            ? 'You are now eligible to receive automatic e-waste pickup dispatches.'
            : 'You are now offline for new automatic dispatches. Existing active jobs remain assigned.',
      });
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Availability Update Failed',
        message: formatApiErrorMessage(err, 'Unable to update availability status.'),
      });
    } finally {
      setTogglingAvailability(false);
    }
  };

  const handleCaptureBrowserLocation = () => {
    setLocationError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError(
        'Browser geolocation is unavailable on this device. Enter coordinates manually or set a service area.'
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setLocatingGps(false);
      },
      () => {
        setLocationError(
          'Location permission was denied or timed out. You can still enter coordinates manually or rely on Service Area matching.'
        );
        setLocatingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleSaveLocation = async (e) => {
    e.preventDefault();
    setLocationError(null);
    setFeedback(null);

    const hasLat = locationForm.latitude.trim() !== '';
    const hasLng = locationForm.longitude.trim() !== '';
    if (hasLat !== hasLng) {
      setLocationError('Provide both latitude and longitude together, or leave both blank.');
      return;
    }

    setSavingLocation(true);
    try {
      const payload = {
        serviceArea: locationForm.serviceArea,
        serviceRadiusKm: locationForm.serviceRadiusKm,
        maxActiveJobs: locationForm.maxActiveJobs,
      };
      if (hasLat && hasLng) {
        payload.latitude = locationForm.latitude;
        payload.longitude = locationForm.longitude;
      } else {
        payload.latitude = null;
        payload.longitude = null;
      }

      const res = await updatePartnerLocation(payload);
      if (res?.profile) setProfile(res.profile);
      setFeedback({
        variant: 'success',
        title: 'Dispatch Location Saved',
        message:
          res?.message || 'Service area, radius, and coordinates updated in PostgreSQL.',
      });
    } catch (err) {
      setLocationError(formatApiErrorMessage(err, 'Unable to update location settings.'));
    } finally {
      setSavingLocation(false);
    }
  };

  const handleOpenPickupDetail = async (pickupId) => {
    setDetailModal({ open: true, type: 'pickup', loading: true, error: null, data: null });
    try {
      const res = await getPartnerPickupById(pickupId);
      setDetailModal({
        open: true,
        type: 'pickup',
        loading: false,
        error: null,
        data: res?.pickup,
      });
    } catch (err) {
      setDetailModal({
        open: true,
        type: 'pickup',
        loading: false,
        error: formatApiErrorMessage(err, 'Unable to load pickup details.'),
        data: null,
      });
    }
  };

  const handleOpenCollectionDetail = async (collectionId) => {
    setDetailModal({
      open: true,
      type: 'collection',
      loading: true,
      error: null,
      data: null,
    });
    try {
      const res = await getPartnerCollectionById(collectionId);
      setDetailModal({
        open: true,
        type: 'collection',
        loading: false,
        error: null,
        data: res?.collectionRecord,
      });
    } catch (err) {
      setDetailModal({
        open: true,
        type: 'collection',
        loading: false,
        error: formatApiErrorMessage(err, 'Unable to load collection record details.'),
        data: null,
      });
    }
  };

  const handleConfirmAccept = async () => {
    if (!acceptTarget) return;
    setAccepting(true);
    setFeedback(null);
    try {
      const res = await acceptPartnerPickup(acceptTarget.id);
      setFeedback({
        variant: 'success',
        title: 'Assignment Accepted',
        message: `You accepted pickup ${res?.pickup?.requestCode || acceptTarget.requestCode}. Proceed to Active Pickup to start travel and collect the e-waste.`,
      });
      setAcceptTarget(null);
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
      setActiveTab('active-pickup');
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Accept Assignment',
        message: formatApiErrorMessage(err, 'Failed to accept pickup assignment.'),
      });
    } finally {
      setAccepting(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    setRejectError(null);
    if (!rejectReason || rejectReason.trim().length < 5) {
      setRejectError('Please provide a clear rejection reason (at least 5 characters).');
      return;
    }
    setRejecting(true);
    setFeedback(null);
    try {
      const res = await rejectPartnerPickup(rejectTarget.id, { reason: rejectReason });
      setFeedback({
        variant: 'info',
        title: 'Assignment Rejected',
        message:
          res?.message ||
          `Pickup ${rejectTarget.requestCode} rejected and sent for automatic reassignment.`,
      });
      setRejectTarget(null);
      setRejectReason('');
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
    } catch (err) {
      setRejectError(formatApiErrorMessage(err, 'Failed to reject assignment.'));
    } finally {
      setRejecting(false);
    }
  };

  const handleStartPickup = async (pickup) => {
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      await startPartnerPickup(pickup.id);
      setFeedback({
        variant: 'success',
        title: 'Pickup Started',
        message: `Request ${pickup.requestCode} is now PICKUP_IN_PROGRESS. Citizen has been notified.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Start Pickup',
        message: formatApiErrorMessage(err, 'Failed to start pickup.'),
      });
    } finally {
      setBusyPickupId(null);
    }
  };

  const openCollectModal = (pickup) => {
    const hydrated = hydrateDevicesForEdit(pickup);
    setCollectTarget(pickup);
    setCollectWeight(String(pickup.estimatedWeightKg ?? ''));
    setCollectNotes('');
    setCollectDevices(hydrated.devices);
    setCollectPhoto(null);
    setCollectError(null);
  };

  const handleCollectSubmit = async (e) => {
    e.preventDefault();
    if (!collectTarget) return;
    setCollectError(null);
    const weightVal = Number(collectWeight);
    if (!Number.isFinite(weightVal) || weightVal <= 0 || weightVal > 10000) {
      setCollectError('Actual collected weight must be a positive number up to 10000 kg.');
      return;
    }

    setCollecting(true);
    setFeedback(null);
    try {
      const res = await submitPartnerCollection(collectTarget.id, {
        actualWeightKg: weightVal,
        notes: collectNotes,
        collectedDeviceItems: collectDevices.length > 0 ? collectDevices : undefined,
        proofPhoto: collectPhoto || undefined,
      });
      setFeedback({
        variant: 'success',
        title: 'Collection Recorded — Proceed to Recycler Delivery',
        message:
          res?.message ||
          `Collected ${weightVal} kg for ${collectTarget.requestCode}. Please deliver to the assigned recycling centre.`,
      });
      setCollectTarget(null);
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
      setActiveTab('recycler-delivery');
    } catch (err) {
      setCollectError(formatApiErrorMessage(err, 'Failed to submit collection record.'));
    } finally {
      setCollecting(false);
    }
  };

  const handleStartDelivery = async (pickup) => {
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      await startPartnerDelivery(pickup.id);
      setFeedback({
        variant: 'success',
        title: 'Delivery Started',
        message: `Consignment ${pickup.requestCode} is now in transit to the designated recycling centre.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Start Delivery',
        message: formatApiErrorMessage(err, 'Failed to start delivery.'),
      });
    } finally {
      setBusyPickupId(null);
    }
  };

  const openDeliverModal = (pickup) => {
    setDeliverTarget(pickup);
    setDeliverWeight(
      String(
        pickup.deliveryRecord?.deliveredWeightKg ??
          pickup.collectionRecord?.actualWeightKg ??
          pickup.estimatedWeightKg ??
          ''
      )
    );
    setDeliverRef(
      pickup.deliveryRecord?.acknowledgementRef || `HND-${pickup.requestCode}`
    );
    setDeliverNotes(pickup.deliveryRecord?.deliveryNotes || '');
    setDeliverPhoto(null);
    setDeliverError(null);
  };

  const handleDeliverSubmit = async (e) => {
    e.preventDefault();
    if (!deliverTarget) return;
    setDeliverError(null);
    const weightVal = Number(deliverWeight);
    if (!Number.isFinite(weightVal) || weightVal <= 0 || weightVal > 10000) {
      setDeliverError('Delivered weight must be a positive number up to 10000 kg.');
      return;
    }
    if (!deliverRef || deliverRef.trim().length < 3) {
      setDeliverError('Handover acknowledgement reference is required (min 3 characters).');
      return;
    }

    setDelivering(true);
    setFeedback(null);
    try {
      const res = await submitPartnerDelivery(deliverTarget.id, {
        deliveredWeightKg: weightVal,
        acknowledgementRef: deliverRef,
        deliveryNotes: deliverNotes,
        proofPhoto: deliverPhoto || undefined,
      });
      setFeedback({
        variant: 'success',
        title: 'Delivery Submitted for Recycler Verification',
        message:
          res?.message ||
          `Consignment ${deliverTarget.requestCode} handed over (${weightVal} kg). Waiting for recycler receipt confirmation.`,
      });
      setDeliverTarget(null);
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
    } catch (err) {
      setDeliverError(formatApiErrorMessage(err, 'Failed to confirm recycler delivery.'));
    } finally {
      setDelivering(false);
    }
  };

  const refreshCurrentView = () => {
    loadPartnerProfile();
    if (activeTab === 'collections') {
      loadCollections();
    } else if (activeTab !== 'profile') {
      loadAssignedPickups();
    }
  };

  const renderPickupCardList = (items, stage) => {
    if (pickupsLoading) {
      return <LoadingState label="Loading partner assignments..." />;
    }
    if (items.length === 0) {
      const emptyCopy = {
        new: {
          title: 'No pending dispatch offers',
          desc:
            profile?.availabilityStatus === 'AVAILABLE'
              ? 'You are AVAILABLE. New nearby e-waste pickup requests will appear here automatically.'
              : 'Switch your availability to AVAILABLE above to receive automatic pickup assignments.',
        },
        active: {
          title: 'No active pickups in progress',
          desc: 'Accept an assigned pickup request to begin travel and e-waste collection.',
        },
        delivery: {
          title: 'No consignments awaiting recycler delivery',
          desc: 'After recording collected weight at the citizen location, transport the consignment to the assigned recycling centre.',
        },
        history: {
          title: 'No completed deliveries yet',
          desc: 'Verified deliveries and recycled consignments will appear in your history.',
        },
      }[stage];
      return <EmptyState title={emptyCopy.title} description={emptyCopy.desc} />;
    }

    return (
      <div className="divide-y divide-[#E2EAE9] dark:divide-[#30464C]">
        {items.map((p) => {
          const citizenMapUrl = buildExternalMapsUrl({
            latitude: p.pickupLatitude,
            longitude: p.pickupLongitude,
            address: p.pickupAddress,
          });
          const recyclerMapUrl = p.assignedRecycler
            ? buildExternalMapsUrl({
                latitude: p.assignedRecycler.latitude,
                longitude: p.assignedRecycler.longitude,
                address:
                  p.assignedRecycler.facilityAddress || p.assignedRecycler.facilityName,
              })
            : null;
          const isBusy = busyPickupId === p.id;

          return (
            <div
              key={p.id}
              className="p-5 hover:bg-[#F1F8F7]/40 dark:hover:bg-[#16262C]/60 transition-colors space-y-3"
            >
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-[#123F46] dark:text-[#EAF3F3]">
                      {p.requestCode}
                    </span>
                    <StatusIndicator status={p.status} />
                    {p.assignmentDistanceKm !== null && (
                      <span className="inline-flex items-center gap-1 text-xs font-mono text-[#087F8C] dark:text-[#54D6BE]">
                        <MapPin className="w-3.5 h-3.5" />
                        {Number(p.assignmentDistanceKm).toFixed(1)} km away
                      </span>
                    )}
                    {p.status === 'ASSIGNED' && p.acceptanceExpiresAt && (
                      <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                        Respond by{' '}
                        {new Date(p.acceptanceExpiresAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#25343A] dark:text-[#EAF3F3]">
                    <span className="font-semibold">{p.citizen?.fullName || 'Citizen'}</span>
                    {p.citizen?.phone ? ` · ${p.citizen.phone}` : ''} · Preferred:{' '}
                    <span className="font-mono">{p.preferredPickupDate}</span>
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#25343A]/80 dark:text-[#A9BEC0]">
                    <span className="truncate max-w-xl">{p.pickupAddress}</span>
                    {p.serviceArea && (
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#F1F8F7] dark:bg-[#101B20] border border-[#E2EAE9] dark:border-[#30464C]">
                        {p.serviceArea}
                      </span>
                    )}
                    {citizenMapUrl && stage !== 'history' && (
                      <a
                        href={citizenMapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#087F8C] dark:text-[#54D6BE] hover:underline font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open Pickup Map</span>
                      </a>
                    )}
                  </div>

                  <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
                    <span className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                      {p.category?.name}
                    </span>
                    <span className="font-mono text-[#25343A]/75 dark:text-[#A9BEC0]">
                      Est. {Number(p.estimatedWeightKg).toFixed(2)} kg
                    </span>
                    {p.collectionRecord && (
                      <span className="font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                        Collected: {Number(p.collectionRecord.actualWeightKg).toFixed(2)} kg
                      </span>
                    )}
                    {p.deliveryRecord?.deliveredWeightKg !== null &&
                      p.deliveryRecord?.deliveredWeightKg !== undefined && (
                        <span className="font-mono text-[#123F46] dark:text-[#EAF3F3]">
                          Delivered: {Number(p.deliveryRecord.deliveredWeightKg).toFixed(2)} kg
                        </span>
                      )}
                    {p.deliveryRecord?.receivedWeightKg !== null &&
                      p.deliveryRecord?.receivedWeightKg !== undefined && (
                        <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                          Recycler Verified:{' '}
                          {Number(p.deliveryRecord.receivedWeightKg).toFixed(2)} kg
                        </span>
                      )}
                  </div>

                  <div className="pt-1">
                    <DeviceTagList
                      deviceItems={p.deviceItems}
                      itemsSummary={p.itemsSummary}
                      compact
                    />
                  </div>

                  {/* Designated Recycling Centre info for delivery & history stages */}
                  {(stage === 'delivery' || stage === 'history') && p.assignedRecycler && (
                    <div className="mt-2 p-3 rounded-lg bg-[#F1F8F7] dark:bg-[#101B20] border border-[#E2EAE9] dark:border-[#30464C] text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                          Destination Recycling Centre:{' '}
                          {p.assignedRecycler.facilityName || p.assignedRecycler.fullName}
                        </p>
                        <p className="text-[#25343A]/75 dark:text-[#A9BEC0] mt-0.5">
                          {p.assignedRecycler.facilityAddress ||
                            p.assignedRecycler.serviceArea ||
                            'Address registered with EcoTrack facility'}
                        </p>
                      </div>
                      {recyclerMapUrl && stage === 'delivery' && (
                        <a
                          href={recyclerMapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#087F8C] dark:text-[#54D6BE] hover:underline font-medium"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>Navigate to Recycler</span>
                        </a>
                      )}
                    </div>
                  )}

                  {stage === 'delivery' && !p.assignedRecycler && (
                    <div className="mt-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-300 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        No active recycling centre is configured yet. An administrator must activate a Recycler account before delivery can start.
                      </span>
                    </div>
                  )}

                  {p.deliveryRecord?.deliveryStatus === 'REJECTED' &&
                    p.deliveryRecord?.rejectionReason && (
                      <div className="mt-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-300">
                        <strong>Recycler Rejected Previous Handover:</strong>{' '}
                        {p.deliveryRecord.rejectionReason} — Resolve and re-submit delivery confirmation below.
                      </div>
                    )}
                </div>

                {/* Stage-specific Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleOpenPickupDetail(p.id)}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Details</span>
                  </Button>

                  {stage === 'new' && p.status === 'ASSIGNED' && (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setAcceptTarget(p)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                        onClick={() => {
                          setRejectTarget(p);
                          setRejectReason('');
                          setRejectError(null);
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </Button>
                    </>
                  )}

                  {stage === 'active' && p.status === 'ACCEPTED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => handleStartPickup(p)}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>Start Pickup</span>
                    </Button>
                  )}

                  {stage === 'active' &&
                    ['ACCEPTED', 'PICKUP_IN_PROGRESS'].includes(p.status) &&
                    !p.collectionRecord && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => openCollectModal(p)}
                      >
                        <Scale className="w-3.5 h-3.5" />
                        <span>Record Collection</span>
                      </Button>
                    )}

                  {stage === 'delivery' && p.status === 'COLLECTED' && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={isBusy || !p.assignedRecycler}
                      onClick={() => handleStartDelivery(p)}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Truck className="w-3.5 h-3.5" />
                      )}
                      <span>Start Delivery</span>
                    </Button>
                  )}

                  {stage === 'delivery' && p.status === 'DELIVERY_IN_PROGRESS' && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => openDeliverModal(p)}
                    >
                      <PackageCheck className="w-3.5 h-3.5" />
                      <span>Confirm Delivery</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <WorkspaceShell
      portalName="Collection Partner Portal"
      navItems={NAV_ITEMS}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      headerActions={
        <Button
          variant="secondary"
          size="sm"
          onClick={refreshCurrentView}
          disabled={pickupsLoading || collectionsLoading}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              pickupsLoading || collectionsLoading ? 'animate-spin' : ''
            }`}
          />
          <span>Refresh</span>
        </Button>
      }
    >
      {/* Header + Live Partner Dispatch Readiness Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
            Collection &amp; Delivery Logistics
          </h1>
          <p className="mt-1 text-sm text-[#25343A]/75 dark:text-[#A9BEC0]">
            Manage end-to-end e-waste transport: accept auto-dispatched citizen pickups, record collected weight, and deliver consignments to the designated recycling centre.
          </p>
        </div>

        <Card padding="px-4 py-3" className="flex flex-wrap items-center gap-4">
          <div className="text-xs">
            <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Dispatch Status</p>
            <div className="mt-1">
              {profileLoading ? (
                <span className="font-mono text-xs text-[#25343A]/60">Syncing...</span>
              ) : (
                <StatusIndicator status={profile?.availabilityStatus || 'UNAVAILABLE'} />
              )}
            </div>
          </div>

          <div className="h-8 w-px bg-[#E2EAE9] dark:bg-[#30464C]" />

          <div className="text-xs">
            <p className="text-[#25343A]/65 dark:text-[#A9BEC0]">Active Workload</p>
            <p className="mt-1 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              {profile ? `${profile.activeJobsCount} / ${profile.maxActiveJobs}` : '—'}
            </p>
          </div>

          <div className="h-8 w-px bg-[#E2EAE9] dark:bg-[#30464C]" />

          <Button
            variant={profile?.availabilityStatus === 'AVAILABLE' ? 'secondary' : 'primary'}
            size="sm"
            onClick={handleToggleAvailability}
            disabled={profileLoading || togglingAvailability}
          >
            {togglingAvailability ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Power className="w-3.5 h-3.5" />
            )}
            <span>
              {profile?.availabilityStatus === 'AVAILABLE' ? 'Go Unavailable' : 'Go Available'}
            </span>
          </Button>
        </Card>
      </div>

      {/* Stage Count Quick Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('new-assignments')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'new-assignments'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">New Assignments</p>
          <p className="mt-1.5 text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {groupedPickups.newAssignments.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('active-pickup')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'active-pickup'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Active Pickups</p>
          <p className="mt-1.5 text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {groupedPickups.activePickup.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recycler-delivery')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'recycler-delivery'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Recycler Delivery</p>
          <p className="mt-1.5 text-2xl font-bold font-mono text-[#087F8C] dark:text-[#54D6BE]">
            {groupedPickups.recyclerDelivery.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0]">Delivery History</p>
          <p className="mt-1.5 text-2xl font-bold font-mono text-[#123F46] dark:text-[#EAF3F3]">
            {groupedPickups.history.length}
          </p>
        </button>
      </div>

      {feedback && (
        <StatusNotice
          variant={feedback.variant}
          title={feedback.title}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {pickupsError && activeTab !== 'collections' && activeTab !== 'profile' && (
        <StatusNotice
          variant="error"
          title="Unable to Load Assigned Jobs"
          message={pickupsError}
          onDismiss={() => setPickupsError(null)}
        />
      )}

      {/* OPERATIONAL TABS: NEW ASSIGNMENTS / ACTIVE PICKUP / RECYCLER DELIVERY / HISTORY */}
      {['new-assignments', 'active-pickup', 'recycler-delivery', 'history'].includes(
        activeTab
      ) && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="p-5 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                {activeTab === 'new-assignments' && 'New Auto-Dispatched Assignments'}
                {activeTab === 'active-pickup' && 'Active Citizen Pickups'}
                {activeTab === 'recycler-delivery' &&
                  'Collected E-Waste — Transport to Recycling Centre'}
                {activeTab === 'history' && 'Completed & Closed Consignments'}
              </h2>
              <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                {activeTab === 'new-assignments' &&
                  'Accept promptly before the acceptance deadline, or reject with a reason so another partner is auto-assigned.'}
                {activeTab === 'active-pickup' &&
                  'Start travel to the citizen address and log actual collected weight upon handover.'}
                {activeTab === 'recycler-delivery' &&
                  'You handle both pickup and recycler handover for every consignment assigned to you.'}
                {activeTab === 'history' &&
                  'Verified deliveries, recycled consignments, and cancelled jobs.'}
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPickupSearch(pickupSearchInput.trim());
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative w-52">
                <Search className="w-4 h-4 text-[#25343A]/45 dark:text-[#A9BEC0]/70 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickupSearchInput}
                  onChange={(e) => setPickupSearchInput(e.target.value)}
                  placeholder="Search code, address..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
                />
              </div>
              <input
                type="date"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                aria-label="Filter by preferred pickup date"
                className="px-2.5 py-1.5 text-xs bg-[#F1F8F7] dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
              />
              <Button type="submit" variant="secondary" size="sm">
                Filter
              </Button>
            </form>
          </div>

          {activeTab === 'new-assignments' &&
            renderPickupCardList(groupedPickups.newAssignments, 'new')}
          {activeTab === 'active-pickup' &&
            renderPickupCardList(groupedPickups.activePickup, 'active')}
          {activeTab === 'recycler-delivery' &&
            renderPickupCardList(groupedPickups.recyclerDelivery, 'delivery')}
          {activeTab === 'history' &&
            renderPickupCardList(groupedPickups.history, 'history')}
        </Card>
      )}

      {/* TAB 5: COLLECTION RECORDS */}
      {activeTab === 'collections' && (
        <>
          {collectionsError && (
            <StatusNotice
              variant="error"
              title="Unable to Load Collection Records"
              message={collectionsError}
              onDismiss={() => setCollectionsError(null)}
            />
          )}

          <Card padding="p-0" className="overflow-hidden">
            <div className="p-6 border-b border-[#E2EAE9] dark:border-[#30464C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                  Submitted Collection Records
                </h2>
                <p className="text-xs text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
                  Records become read-only after submission and await administrator verification.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F8F7] dark:bg-[#101B20] border border-[#E2EAE9] dark:border-[#30464C] rounded-lg">
                {COLLECTION_STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.id || 'all'}
                    type="button"
                    onClick={() => {
                      setCollectionStatus(opt.id);
                      setCollectionPage(1);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      collectionStatus === opt.id
                        ? 'bg-white dark:bg-[#1B3037] text-[#123F46] dark:text-[#EAF3F3] shadow-xs'
                        : 'text-[#25343A]/75 dark:text-[#A9BEC0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {collectionsLoading ? (
              <LoadingState label="Loading your collection records..." />
            ) : collections.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2EAE9] dark:border-[#30464C] bg-[#F1F8F7]/60 dark:bg-[#16262C] text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                        <th className="py-3.5 px-6 whitespace-nowrap">Pickup Code</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Category &amp; Citizen</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Actual Weight</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Collected At</th>
                        <th className="py-3.5 px-6 whitespace-nowrap">Verification Status</th>
                        <th className="py-3.5 px-6 text-right whitespace-nowrap">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] dark:divide-[#30464C] text-sm">
                      {collections.map((c) => (
                        <tr
                          key={c.id}
                          className="hover:bg-[#F1F8F7]/50 dark:hover:bg-[#16262C]/70"
                        >
                          <td className="py-4 px-6 font-mono text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] whitespace-nowrap">
                            {c.pickupRequestCode}
                          </td>
                          <td className="py-4 px-6 text-xs">
                            <p className="font-medium text-[#123F46] dark:text-[#EAF3F3]">
                              {c.pickup?.category?.name || 'E-Waste'}
                            </p>
                            <p className="text-[#25343A]/70 dark:text-[#A9BEC0]">
                              {c.pickup?.citizen?.fullName || 'Citizen'}
                            </p>
                          </td>
                          <td className="py-4 px-6 text-right font-mono text-xs font-semibold text-[#123F46] dark:text-[#EAF3F3] whitespace-nowrap">
                            {Number(c.actualWeightKg).toFixed(2)} kg
                          </td>
                          <td className="py-4 px-6 font-mono text-xs text-[#25343A] dark:text-[#A9BEC0] whitespace-nowrap">
                            {c.collectionDate
                              ? new Date(c.collectionDate).toLocaleString()
                              : '—'}
                          </td>
                          <td className="py-4 px-6 whitespace-nowrap">
                            <StatusIndicator status={c.verificationStatus} />
                          </td>
                          <td className="py-4 px-6 text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenCollectionDetail(c.id)}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </Button>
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
              <EmptyState
                title="No collection records yet"
                description="Once you accept an assigned pickup and submit its actual weight, the record will appear here."
              />
            )}
          </Card>
        </>
      )}

      {/* TAB 6: PROFILE & DISPATCH LOCATION */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-5 space-y-4">
            <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
              Collection Partner Account
            </h2>
            <dl className="grid grid-cols-1 gap-3 pt-2 border-t border-[#E2EAE9] dark:border-[#30464C] text-sm">
              <div>
                <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Full Name</dt>
                <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {user?.fullName}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Email</dt>
                <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {user?.email}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Role</dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                  {user?.role}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#25343A]/65 dark:text-[#A9BEC0]">Phone</dt>
                <dd className="mt-0.5">{user?.phone || 'Not provided'}</dd>
              </div>
            </dl>
          </Card>

          <Card className="lg:col-span-7 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Dispatch Location &amp; Service Radius
              </h2>
              <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                EcoTrack automatic dispatch ranks available partners by Haversine distance from the citizen pickup and active job workload. Service Area acts as an explicit fallback when GPS coordinates are omitted.
              </p>
            </div>

            {locationError && <StatusNotice variant="error" message={locationError} />}

            <form onSubmit={handleSaveLocation} noValidate className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <InputField
                  id="partner-service-area"
                  label="Service Area / Zone"
                  placeholder="e.g., Sector 18, Noida"
                  value={locationForm.serviceArea}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, serviceArea: val }))
                  }
                />
                <InputField
                  id="partner-radius"
                  label="Service Radius (km)"
                  type="number"
                  value={locationForm.serviceRadiusKm}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, serviceRadiusKm: val }))
                  }
                />
                <InputField
                  id="partner-max-jobs"
                  label="Max Concurrent Jobs"
                  type="number"
                  value={locationForm.maxActiveJobs}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, maxActiveJobs: val }))
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  id="partner-lat"
                  label="Base Latitude (Optional)"
                  placeholder="e.g., 28.570633"
                  value={locationForm.latitude}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, latitude: val }))
                  }
                />
                <InputField
                  id="partner-lng"
                  label="Base Longitude (Optional)"
                  placeholder="e.g., 77.327215"
                  value={locationForm.longitude}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, longitude: val }))
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleCaptureBrowserLocation}
                    disabled={locatingGps}
                  >
                    {locatingGps ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MapPin className="w-3.5 h-3.5" />
                    )}
                    <span>Use Browser GPS</span>
                  </Button>
                  {(locationForm.latitude || locationForm.longitude) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setLocationForm((prev) => ({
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

                <Button type="submit" variant="primary" size="sm" disabled={savingLocation}>
                  {savingLocation && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Dispatch Settings</span>
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Details Modal */}
      <ModalFrame
        open={detailModal.open}
        title={
          detailModal.type === 'collection'
            ? 'Collection Record Details'
            : 'Assigned Pickup & Delivery Details'
        }
        onClose={() =>
          setDetailModal({ open: false, type: null, loading: false, error: null, data: null })
        }
        maxWidth="max-w-2xl"
      >
        {detailModal.loading ? (
          <LoadingState label="Loading details..." />
        ) : detailModal.error ? (
          <StatusNotice variant="error" message={detailModal.error} />
        ) : detailModal.data && detailModal.type === 'pickup' ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Request Code</dt>
              <dd className="mt-1 font-mono font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                {detailModal.data.requestCode}
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Status</dt>
              <dd className="mt-1">
                <StatusIndicator status={detailModal.data.status} />
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Citizen</dt>
              <dd className="mt-1 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                {detailModal.data.citizen?.fullName}
                {detailModal.data.citizen?.phone ? ` (${detailModal.data.citizen.phone})` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Preferred Date</dt>
              <dd className="mt-1 font-mono">{detailModal.data.preferredPickupDate}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Pickup Address</dt>
              <dd className="mt-1">{detailModal.data.pickupAddress}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                Device Details &amp; Quantity
              </dt>
              <dd className="mt-1.5">
                <DeviceTagList
                  deviceItems={detailModal.data.deviceItems}
                  itemsSummary={detailModal.data.itemsSummary}
                />
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Estimated Weight</dt>
              <dd className="mt-1 font-mono">
                {Number(detailModal.data.estimatedWeightKg).toFixed(2)} kg
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Assigned Recycler</dt>
              <dd className="mt-1">
                {detailModal.data.assignedRecycler
                  ? `${detailModal.data.assignedRecycler.facilityName} (${
                      detailModal.data.assignedRecycler.facilityAddress || 'Active facility'
                    })`
                  : 'Assigned upon collection'}
              </dd>
            </div>
            {detailModal.data.deliveryRecord && (
              <div className="sm:col-span-2 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Delivery Status</dt>
                  <dd className="mt-1">
                    <StatusIndicator status={detailModal.data.deliveryRecord.deliveryStatus} />
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Handover Ref</dt>
                  <dd className="mt-1 font-mono">
                    {detailModal.data.deliveryRecord.acknowledgementRef || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Delivered Weight</dt>
                  <dd className="mt-1 font-mono">
                    {detailModal.data.deliveryRecord.deliveredWeightKg !== null
                      ? `${Number(detailModal.data.deliveryRecord.deliveredWeightKg).toFixed(2)} kg`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Recycler Received Weight
                  </dt>
                  <dd className="mt-1 font-mono">
                    {detailModal.data.deliveryRecord.receivedWeightKg !== null
                      ? `${Number(detailModal.data.deliveryRecord.receivedWeightKg).toFixed(2)} kg`
                      : 'Awaiting verification'}
                  </dd>
                </div>
              </div>
            )}
          </dl>
        ) : detailModal.data && detailModal.type === 'collection' ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Collection ID</dt>
              <dd className="mt-1 font-mono break-all">{detailModal.data.id}</dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Verification Status</dt>
              <dd className="mt-1">
                <StatusIndicator status={detailModal.data.verificationStatus} />
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Pickup Request</dt>
              <dd className="mt-1 font-mono font-semibold">
                {detailModal.data.pickupRequestCode}
              </dd>
            </div>
            <div>
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Actual Weight</dt>
              <dd className="mt-1 font-mono font-semibold">
                {Number(detailModal.data.actualWeightKg).toFixed(2)} kg
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Devices Collected</dt>
              <dd className="mt-1.5">
                <DeviceTagList
                  deviceItems={
                    detailModal.data.collectedDeviceItems?.length
                      ? detailModal.data.collectedDeviceItems
                      : detailModal.data.pickup?.deviceItems
                  }
                  itemsSummary={detailModal.data.pickup?.itemsSummary}
                />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Collection Notes</dt>
              <dd className="mt-1">{detailModal.data.notes || 'None'}</dd>
            </div>
          </dl>
        ) : null}
      </ModalFrame>

      {/* Accept Assignment Confirmation */}
      <ConfirmDialog
        open={Boolean(acceptTarget)}
        title={`Accept Pickup ${acceptTarget?.requestCode || ''}?`}
        description="Confirm that you will collect this e-waste from the citizen and deliver it to the designated recycling centre."
        confirmLabel="Accept Assignment"
        loading={accepting}
        onConfirm={handleConfirmAccept}
        onCancel={() => setAcceptTarget(null)}
      />

      {/* Reject Assignment Dialog */}
      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title={`Reject Pickup ${rejectTarget?.requestCode || ''}?`}
        description="Rejected requests are immediately reassigned to the next eligible available partner and will not be re-offered to you."
        confirmLabel="Reject & Reassign"
        loading={rejecting}
        onConfirm={handleConfirmReject}
        onCancel={() => setRejectTarget(null)}
      >
        {rejectError && <StatusNotice variant="error" message={rejectError} />}
        <InputField
          id="partner-reject-reason"
          label="Rejection Reason (Required, min 5 chars)"
          placeholder="e.g., Vehicle capacity full for today's route"
          value={rejectReason}
          onChange={setRejectReason}
          required
        />
      </ConfirmDialog>

      {/* Record Collection Modal */}
      <ModalFrame
        open={Boolean(collectTarget)}
        title={`Record Collection — ${collectTarget?.requestCode || ''}`}
        subtitle="Logs actual collected weight, assigns a recycling centre, and moves consignment to Recycler Delivery."
        onClose={() => setCollectTarget(null)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCollectSubmit} noValidate className="space-y-4">
          {collectError && <StatusNotice variant="error" message={collectError} />}

          <InputField
            id="collect-actual-weight"
            label="Actual Collected Weight (kg)"
            type="number"
            placeholder="e.g., 6.25"
            value={collectWeight}
            onChange={setCollectWeight}
            helperText={
              collectTarget
                ? `Citizen estimated weight: ${Number(collectTarget.estimatedWeightKg).toFixed(2)} kg`
                : undefined
            }
            required
          />

          <DeviceTagInput
            key={`collect-devices-${collectTarget?.id || 'none'}`}
            id="collect-device-items"
            label="Verified Collected Devices (Optional adjustment)"
            devices={collectDevices}
            onChange={setCollectDevices}
          />

          <div>
            <label
              htmlFor="collect-notes"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              Handover / Weighing Notes (Optional)
            </label>
            <textarea
              id="collect-notes"
              rows={2}
              value={collectNotes}
              onChange={(e) => setCollectNotes(e.target.value)}
              placeholder="Scale reading notes, device condition, packaging details..."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            />
          </div>

          <div>
            <label
              htmlFor="collect-photo"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              Collection Proof Photo (Optional — JPEG/PNG/WebP, max 500 KB)
            </label>
            <label className="flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-dashed border-[#087F8C]/50 bg-[#F1F8F7]/60 dark:bg-[#16262C] cursor-pointer">
              <Upload className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <span className="truncate">
                {collectPhoto ? collectPhoto.fileName : 'Choose proof image...'}
              </span>
              <input
                id="collect-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={async (e) => {
                  setCollectError(null);
                  const file = e.target.files?.[0];
                  try {
                    const photo = await readProofPhotoFile(file);
                    setCollectPhoto(photo);
                  } catch (err) {
                    setCollectPhoto(null);
                    setCollectError(err.message);
                  }
                }}
              />
            </label>
          </div>

          <div className="pt-2 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCollectTarget(null)}
              disabled={collecting}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={collecting}>
              {collecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Submit Collection Record</span>
            </Button>
          </div>
        </form>
      </ModalFrame>

      {/* Confirm Delivery to Recycler Modal */}
      <ModalFrame
        open={Boolean(deliverTarget)}
        title={`Confirm Delivery — ${deliverTarget?.requestCode || ''}`}
        subtitle={`Handover to ${
          deliverTarget?.assignedRecycler?.facilityName || 'Designated Recycling Centre'
        }. Recycler must independently verify receipt weight.`}
        onClose={() => setDeliverTarget(null)}
      >
        <form onSubmit={handleDeliverSubmit} noValidate className="space-y-4">
          {deliverError && <StatusNotice variant="error" message={deliverError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField
              id="deliver-weight"
              label="Delivered Weight (kg)"
              type="number"
              placeholder="e.g., 6.20"
              value={deliverWeight}
              onChange={setDeliverWeight}
              helperText={
                deliverTarget?.collectionRecord
                  ? `Collected weight: ${Number(
                      deliverTarget.collectionRecord.actualWeightKg
                    ).toFixed(2)} kg`
                  : undefined
              }
              required
            />
            <InputField
              id="deliver-ref"
              label="Handover Acknowledgement Ref"
              placeholder="e.g., GATE-PASS-204"
              value={deliverRef}
              onChange={setDeliverRef}
              required
            />
          </div>

          <div>
            <label
              htmlFor="deliver-notes"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              Delivery Handover Notes (Optional)
            </label>
            <textarea
              id="deliver-notes"
              rows={2}
              value={deliverNotes}
              onChange={(e) => setDeliverNotes(e.target.value)}
              placeholder="Receiving bay details, seal number, or handover remarks..."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#16262C] text-[#25343A] dark:text-[#EAF3F3] rounded-lg border border-[#E2EAE9] dark:border-[#30464C]"
            />
          </div>

          <div>
            <label
              htmlFor="deliver-photo"
              className="block text-sm font-medium text-[#123F46] dark:text-[#EAF3F3] mb-1.5"
            >
              Delivery Proof Photo (Optional — JPEG/PNG/WebP, max 500 KB)
            </label>
            <label className="flex items-center gap-2 px-3 py-2 text-xs rounded-lg border border-dashed border-[#087F8C]/50 bg-[#F1F8F7]/60 dark:bg-[#16262C] cursor-pointer">
              <Upload className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <span className="truncate">
                {deliverPhoto ? deliverPhoto.fileName : 'Choose delivery proof image...'}
              </span>
              <input
                id="deliver-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={async (e) => {
                  setDeliverError(null);
                  const file = e.target.files?.[0];
                  try {
                    const photo = await readProofPhotoFile(file);
                    setDeliverPhoto(photo);
                  } catch (err) {
                    setDeliverPhoto(null);
                    setDeliverError(err.message);
                  }
                }}
              />
            </label>
          </div>

          <div className="pt-2 flex justify-end gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDeliverTarget(null)}
              disabled={delivering}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={delivering}>
              {delivering && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Confirm Recycler Handover</span>
            </Button>
          </div>
        </form>
      </ModalFrame>
    </WorkspaceShell>
  );
}
