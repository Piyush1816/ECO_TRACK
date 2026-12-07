import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Bot,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import WorkspaceShell from '../../components/layout/WorkspaceShell';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import InputField from '../../components/ui/InputField';
import DeviceTagInput from '../../components/ui/DeviceTagInput';
import DeviceTagList from '../../components/ui/DeviceTagList';
import AiAssistantPanel from '../../components/ui/AiAssistantPanel';
import { hydrateDevicesForEdit } from '../../utils/deviceItems';
import {
  groupPartnerPickups,
  isPickupAccepted,
  removePartnerPickup,
  upsertPartnerPickup,
} from '../../utils/partnerWorkflow';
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
import { fetchDefaultLocationSettings } from '../../services/authService';
import {
  getPartnerProfile,
  updatePartnerAvailability,
  updatePartnerProfile,
  updatePartnerLocationSharing,
  sendPartnerLocationPing,
  listPartnerPickups,
  getPartnerPickupById,
  acceptPartnerPickup,
  rejectPartnerPickup,
  startPartnerPickup,
  markPartnerArrivedAtPickup,
  startPartnerCollectionAtPickup,
  submitPartnerCollection,
  startPartnerDelivery,
  markPartnerArrivedAtRecycler,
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
  { id: 'ai-assistant', label: 'AI Assistant', icon: Bot },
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
  const { user, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState('new-assignments');
  const [feedback, setFeedback] = useState(null);

  // Partner logistics profile (availability, service area, coordinates, workload)
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [togglingAvailability, setTogglingAvailability] = useState(false);

  // Admin-configurable suggested default demonstration locations
  const [defaultLocations, setDefaultLocations] = useState({
    defaultPartnerServiceArea: 'Lovely Professional University (LPU), Phagwara, Punjab, India',
  });

  // Editable Partner Profile & Dispatch Location form (excludes Admin-controlled maxActiveJobs / isActive)
  const [locationForm, setLocationForm] = useState({
    fullName: '',
    phone: '',
    defaultAddress: '',
    serviceArea: '',
    serviceRadiusKm: '25',
    latitude: '',
    longitude: '',
  });
  const [savingLocation, setSavingLocation] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locationError, setLocationError] = useState(null);

  // Pickups list (fetched up to 50 and grouped cleanly across operational tabs)
  const [pickups, setPickups] = useState([]);
  const [serverStageCounts, setServerStageCounts] = useState(null);
  const [pickupSearchInput, setPickupSearchInput] = useState('');
  const [pickupSearch, setPickupSearch] = useState('');
  const [pickupDate, setPickupDate] = useState('');
  const [pickupsLoading, setPickupsLoading] = useState(true);
  const [pickupsError, setPickupsError] = useState(null);
  const pickupRequestSeqRef = useRef(0);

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
          fullName: p.fullName || '',
          phone: p.phone || '',
          defaultAddress: p.defaultAddress || '',
          serviceArea: p.serviceArea || '',
          serviceRadiusKm: String(p.serviceRadiusKm ?? 25),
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
      const requestSeq = ++pickupRequestSeqRef.current;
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
        if (requestSeq !== pickupRequestSeqRef.current) {
          return null;
        }
        const nextPickups = res?.pickups || [];
        setPickups(nextPickups);
        setServerStageCounts(res?.stageCounts || null);
        return { pickups: nextPickups, stageCounts: res?.stageCounts || null };
      } catch (err) {
        if (err?.name !== 'AbortError' && requestSeq === pickupRequestSeqRef.current) {
          setPickupsError(formatApiErrorMessage(err, 'Failed to load assigned pickups.'));
        }
        return null;
      } finally {
        if (requestSeq === pickupRequestSeqRef.current) {
          setPickupsLoading(false);
        }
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
    fetchDefaultLocationSettings({ signal: controller.signal })
      .then((res) => {
        if (res?.defaultLocations) {
          setDefaultLocations((prev) => ({ ...prev, ...res.defaultLocations }));
        }
      })
      .catch(() => {
        // Non-fatal fallback
      });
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

  // Group pickups by canonical operational stage (matches backend status definitions)
  const groupedPickups = useMemo(() => groupPartnerPickups(pickups), [pickups]);

  const hasPickupFilter = Boolean(pickupSearch || pickupDate);
  const stageCounts = useMemo(() => {
    if (!hasPickupFilter && serverStageCounts) {
      return {
        newAssignments: Number(serverStageCounts.newAssignments ?? 0),
        activePickup: Number(serverStageCounts.activePickup ?? 0),
        recyclerDelivery: Number(serverStageCounts.recyclerDelivery ?? 0),
        history: Number(serverStageCounts.history ?? 0),
      };
    }
    return {
      newAssignments: groupedPickups.newAssignments.length,
      activePickup: groupedPickups.activePickup.length,
      recyclerDelivery: groupedPickups.recyclerDelivery.length,
      history: groupedPickups.history.length,
    };
  }, [hasPickupFilter, serverStageCounts, groupedPickups]);

  const handleToggleAvailability = async () => {
    if (!profile) return;
    const nextStatus =
      profile.availabilityStatus === 'AVAILABLE' ? 'UNAVAILABLE' : 'AVAILABLE';
    setTogglingAvailability(true);
    setFeedback(null);
    try {
      const res = await updatePartnerAvailability(nextStatus);
      setProfile(res?.profile || { ...profile, availabilityStatus: nextStatus });
      if (nextStatus === 'AVAILABLE') {
        loadAssignedPickups();
      }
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

    if (!locationForm.fullName.trim() || locationForm.fullName.trim().length < 2) {
      setLocationError('Full name must be at least 2 characters.');
      return;
    }

    const hasLat = locationForm.latitude.trim() !== '';
    const hasLng = locationForm.longitude.trim() !== '';
    if (hasLat !== hasLng) {
      setLocationError('Provide both latitude and longitude together, or leave both blank.');
      return;
    }

    setSavingLocation(true);
    try {
      const payload = {
        fullName: locationForm.fullName.trim(),
        phone: locationForm.phone.trim() || null,
        defaultAddress: locationForm.defaultAddress.trim() || null,
        serviceArea: locationForm.serviceArea.trim() || null,
        serviceRadiusKm: locationForm.serviceRadiusKm,
        latitude: hasLat ? locationForm.latitude : null,
        longitude: hasLng ? locationForm.longitude : null,
      };

      const res = await updatePartnerProfile(payload);
      if (res?.profile) {
        setProfile(res.profile);
        setLocationForm({
          fullName: res.profile.fullName || '',
          phone: res.profile.phone || '',
          defaultAddress: res.profile.defaultAddress || '',
          serviceArea: res.profile.serviceArea || '',
          serviceRadiusKm: String(res.profile.serviceRadiusKm ?? 25),
          latitude:
            res.profile.latitude !== null && res.profile.latitude !== undefined
              ? String(res.profile.latitude)
              : '',
          longitude:
            res.profile.longitude !== null && res.profile.longitude !== undefined
              ? String(res.profile.longitude)
              : '',
        });
        await refreshUser?.();
        if (res.profile.availabilityStatus === 'AVAILABLE') {
          loadAssignedPickups();
        }
      }
      setFeedback({
        variant: 'success',
        title: 'Partner Profile Saved',
        message:
          res?.message ||
          'Partner contact details, service area, and coordinates saved. Availability status was unchanged.',
      });
    } catch (err) {
      setLocationError(formatApiErrorMessage(err, 'Unable to update partner profile.'));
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
    if (!acceptTarget || accepting) return;
    const targetPickup = acceptTarget;
    setAccepting(true);
    setBusyPickupId(targetPickup.id);
    setFeedback(null);
    try {
      const res = await acceptPartnerPickup(targetPickup.id);
      const updatedPickup = res?.pickup || null;
      if (updatedPickup) {
        setPickups((prev) => upsertPartnerPickup(prev, updatedPickup));
        setServerStageCounts(null);
      }
      setAcceptTarget(null);
      setActiveTab('active-pickup');
      setFeedback({
        variant: 'success',
        title: 'Assignment Accepted',
        message: `You accepted pickup ${updatedPickup?.requestCode || targetPickup.requestCode}. Proceed to Active Pickup to start travel and collect the e-waste.`,
      });
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
    } catch (err) {
      const isConflictOrMissing = err?.status === 409 || err?.status === 404;
      if (isConflictOrMissing) {
        setAcceptTarget(null);
        const [refreshed] = await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
        const refreshedPickup = refreshed?.pickups?.find((item) => item.id === targetPickup.id);
        const alreadyAccepted =
          err?.details?.code === 'ALREADY_ACCEPTED' ||
          /already been accepted/i.test(err?.message || '') ||
          isPickupAccepted(refreshedPickup);

        if (alreadyAccepted) {
          setActiveTab('active-pickup');
          setFeedback({
            variant: 'info',
            title: 'Assignment Already Accepted',
            message: `Pickup ${targetPickup.requestCode} was already accepted and has been synced to Active Pickups.`,
          });
        } else {
          setFeedback({
            variant: 'error',
            title: 'Assignment State Updated',
            message: formatApiErrorMessage(
              err,
              'This assignment is no longer available to accept. Your list has been refreshed.'
            ),
          });
        }
      } else {
        setFeedback({
          variant: 'error',
          title: 'Unable to Accept Assignment',
          message: formatApiErrorMessage(err, 'Failed to accept pickup assignment.'),
        });
      }
    } finally {
      setAccepting(false);
      setBusyPickupId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget || rejecting) return;
    const targetPickup = rejectTarget;
    setRejectError(null);
    if (!rejectReason || rejectReason.trim().length < 5) {
      setRejectError('Please provide a clear rejection reason (at least 5 characters).');
      return;
    }
    setRejecting(true);
    setBusyPickupId(targetPickup.id);
    setFeedback(null);
    try {
      const res = await rejectPartnerPickup(targetPickup.id, { reason: rejectReason });
      setPickups((prev) => removePartnerPickup(prev, targetPickup.id));
      setServerStageCounts(null);
      setFeedback({
        variant: 'info',
        title: 'Assignment Rejected',
        message:
          res?.message ||
          `Pickup ${targetPickup.requestCode} rejected and sent for automatic reassignment.`,
      });
      setRejectTarget(null);
      setRejectReason('');
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
    } catch (err) {
      if (err?.status === 409 || err?.status === 404) {
        setRejectTarget(null);
        setRejectReason('');
        await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
        setFeedback({
          variant: 'error',
          title: 'Assignment State Updated',
          message: formatApiErrorMessage(
            err,
            'This assignment could not be rejected because its status changed. Your list has been refreshed.'
          ),
        });
      } else {
        setRejectError(formatApiErrorMessage(err, 'Failed to reject assignment.'));
      }
    } finally {
      setRejecting(false);
      setBusyPickupId(null);
    }
  };

  const handleStartPickup = async (pickup) => {
    if (busyPickupId) return;
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      const res = await startPartnerPickup(pickup.id);
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
        setServerStageCounts(null);
      }
      setFeedback({
        variant: 'success',
        title: 'Pickup Started',
        message: `Request ${pickup.requestCode} is now PICKUP_IN_PROGRESS. Citizen has been notified.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      if (err?.status === 409 || err?.status === 404) {
        await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
      }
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
    if (!collectTarget || collecting) return;
    const targetPickup = collectTarget;
    setCollectError(null);
    const weightVal = Number(collectWeight);
    if (!Number.isFinite(weightVal) || weightVal <= 0 || weightVal > 10000) {
      setCollectError('Actual collected weight must be a positive number up to 10000 kg.');
      return;
    }

    setCollecting(true);
    setFeedback(null);
    try {
      const res = await submitPartnerCollection(targetPickup.id, {
        actualWeightKg: weightVal,
        notes: collectNotes,
        collectedDeviceItems: collectDevices.length > 0 ? collectDevices : undefined,
        proofPhoto: collectPhoto || undefined,
      });
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
        setServerStageCounts(null);
      }
      setCollectTarget(null);
      setActiveTab('recycler-delivery');
      setFeedback({
        variant: 'success',
        title: 'Collection Recorded — Proceed to Recycler Delivery',
        message:
          res?.message ||
          `Collected ${weightVal} kg for ${targetPickup.requestCode}. Please deliver to the assigned recycling centre.`,
      });
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
    } catch (err) {
      if (err?.status === 409 || err?.status === 404) {
        await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
      }
      setCollectError(formatApiErrorMessage(err, 'Failed to submit collection record.'));
    } finally {
      setCollecting(false);
    }
  };

  const handleStartDelivery = async (pickup) => {
    if (busyPickupId) return;
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      const res = await startPartnerDelivery(pickup.id);
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
        setServerStageCounts(null);
      }
      setFeedback({
        variant: 'success',
        title: 'Delivery Started',
        message: `Consignment ${pickup.requestCode} is now in transit to the designated recycling centre.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      if (err?.status === 409 || err?.status === 404) {
        await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
      }
      setFeedback({
        variant: 'error',
        title: 'Unable to Start Delivery',
        message: formatApiErrorMessage(err, 'Failed to start delivery.'),
      });
    } finally {
      setBusyPickupId(null);
    }
  };

  const [togglingLocationSharing, setTogglingLocationSharing] = useState(false);
  const [pingingLocation, setPingingLocation] = useState(false);
  const [gpsStatusNote, setGpsStatusNote] = useState(null);

  const handleSendLiveGpsPing = useCallback(
    ({ silent = false } = {}) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        if (!silent) {
          setGpsStatusNote(
            'Browser geolocation is unavailable on this device. Journey tracking relies on manual milestone updates.'
          );
        }
        return;
      }

      if (!silent) setPingingLocation(true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            const res = await sendPartnerLocationPing({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyM: pos.coords.accuracy,
            });
            if (res?.profile) {
              setProfile(res.profile);
            }
            setGpsStatusNote(
              `Live browser GPS ping synced at ${new Date().toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })} (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`
            );
          } catch (err) {
            if (!silent) {
              setGpsStatusNote(
                formatApiErrorMessage(err, 'Unable to record live GPS ping.')
              );
            }
          } finally {
            if (!silent) setPingingLocation(false);
          }
        },
        () => {
          if (!silent) {
            setGpsStatusNote(
              'Browser GPS permission was denied or timed out. Tracking continues honestly using verified manual milestone buttons.'
            );
            setPingingLocation(false);
          }
        },
        { enableHighAccuracy: false, timeout: 8000 }
      );
    },
    []
  );

  useEffect(() => {
    if (!profile?.locationSharingEnabled) return undefined;
    const timer = setInterval(() => {
      handleSendLiveGpsPing({ silent: true });
    }, 45000);
    return () => clearInterval(timer);
  }, [profile?.locationSharingEnabled, handleSendLiveGpsPing]);

  const handleToggleLocationSharing = async () => {
    if (!profile || togglingLocationSharing) return;
    const nextEnabled = !profile.locationSharingEnabled;
    setTogglingLocationSharing(true);
    setFeedback(null);
    try {
      const res = await updatePartnerLocationSharing(nextEnabled);
      if (res?.profile) {
        setProfile(res.profile);
      } else {
        setProfile((prev) =>
          prev ? { ...prev, locationSharingEnabled: nextEnabled } : prev
        );
      }
      if (nextEnabled) {
        handleSendLiveGpsPing({ silent: false });
      } else {
        setGpsStatusNote(
          'Live browser GPS location sharing is disabled. Citizens see manual milestone progress only.'
        );
      }
      setFeedback({
        variant: 'success',
        title: nextEnabled
          ? 'Live Browser GPS Sharing Enabled'
          : 'Live Browser GPS Sharing Disabled',
        message: res?.message,
      });
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Location Sharing Update Failed',
        message: formatApiErrorMessage(
          err,
          'Unable to toggle live browser location sharing.'
        ),
      });
    } finally {
      setTogglingLocationSharing(false);
    }
  };

  const handleMarkArrivedAtPickup = async (pickup) => {
    if (busyPickupId) return;
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      const res = await markPartnerArrivedAtPickup(pickup.id);
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
      }
      setFeedback({
        variant: 'success',
        title: 'Arrived at Pickup Location',
        message:
          res?.message ||
          `Arrival recorded for ${pickup.requestCode}. Proceed to inspect and weigh the e-waste.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Record Arrival',
        message: formatApiErrorMessage(err, 'Failed to record arrival at pickup.'),
      });
    } finally {
      setBusyPickupId(null);
    }
  };

  const handleStartCollectionAtPickup = async (pickup) => {
    if (busyPickupId) return;
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      const res = await startPartnerCollectionAtPickup(pickup.id);
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
      }
      setFeedback({
        variant: 'success',
        title: 'On-Site Collection & Weighing Started',
        message:
          res?.message ||
          `Collection inspection started for ${pickup.requestCode}. Click "Record Collection" once weighed.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Start Collection Milestone',
        message: formatApiErrorMessage(err, 'Failed to record collection start.'),
      });
    } finally {
      setBusyPickupId(null);
    }
  };

  const handleMarkArrivedAtRecycler = async (pickup) => {
    if (busyPickupId) return;
    setBusyPickupId(pickup.id);
    setFeedback(null);
    try {
      const res = await markPartnerArrivedAtRecycler(pickup.id);
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
      }
      setFeedback({
        variant: 'success',
        title: 'Arrived at Designated Recycling Centre',
        message:
          res?.message ||
          `Arrival at recycling centre recorded for ${pickup.requestCode}. Click "Confirm Delivery" to submit handover weight.`,
      });
      await loadAssignedPickups();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Record Recycler Arrival',
        message: formatApiErrorMessage(
          err,
          'Failed to record arrival at recycling centre.'
        ),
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
    if (!deliverTarget || delivering) return;
    const targetPickup = deliverTarget;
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
      const res = await submitPartnerDelivery(targetPickup.id, {
        deliveredWeightKg: weightVal,
        acknowledgementRef: deliverRef,
        deliveryNotes: deliverNotes,
        proofPhoto: deliverPhoto || undefined,
      });
      if (res?.pickup) {
        setPickups((prev) => upsertPartnerPickup(prev, res.pickup));
        setServerStageCounts(null);
      }
      setDeliverTarget(null);
      setFeedback({
        variant: 'success',
        title: 'Delivery Submitted for Recycler Verification',
        message:
          res?.message ||
          `Consignment ${targetPickup.requestCode} handed over (${weightVal} kg). Waiting for recycler receipt confirmation.`,
      });
      await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
    } catch (err) {
      if (err?.status === 409 || err?.status === 404) {
        await Promise.all([loadAssignedPickups(), loadPartnerProfile()]);
      }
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
                    {p.arrivedAtPickupAt && p.status === 'PICKUP_IN_PROGRESS' && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {p.collectionStartedAt
                          ? 'On-Site Weighing Started'
                          : 'Arrived at Pickup Site'}
                      </span>
                    )}
                    {p.arrivedAtRecyclerAt && p.status === 'DELIVERY_IN_PROGRESS' && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Arrived at Recycling Centre
                      </span>
                    )}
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

                  {stage === 'new' && p.status === 'ASSIGNED' && !isPickupAccepted(p) && (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isBusy || accepting || rejecting}
                        onClick={() => setAcceptTarget(p)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy || accepting || rejecting}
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

                  {stage === 'active' &&
                    (p.status === 'ACCEPTED' ||
                      (p.status === 'ASSIGNED' && isPickupAccepted(p))) && (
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
                    p.status === 'PICKUP_IN_PROGRESS' &&
                    !p.arrivedAtPickupAt &&
                    !p.collectionRecord && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleMarkArrivedAtPickup(p)}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Mark Arrived at Pickup</span>
                      </Button>
                    )}

                  {stage === 'active' &&
                    p.status === 'PICKUP_IN_PROGRESS' &&
                    p.arrivedAtPickupAt &&
                    !p.collectionStartedAt &&
                    !p.collectionRecord && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleStartCollectionAtPickup(p)}
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Start Collection</span>
                      </Button>
                    )}

                  {stage === 'active' &&
                    (['ACCEPTED', 'PICKUP_IN_PROGRESS'].includes(p.status) ||
                      (p.status === 'ASSIGNED' && isPickupAccepted(p))) &&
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

                  {stage === 'delivery' &&
                    p.status === 'DELIVERY_IN_PROGRESS' &&
                    !p.arrivedAtRecyclerAt && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleMarkArrivedAtRecycler(p)}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Mark Arrived at Recycler</span>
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
      {/* Compact Header + Live Readiness & GPS Control Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#123F46] dark:text-[#EAF3F3]">
            Collection &amp; Delivery Operations
          </h1>
          <p className="mt-0.5 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
            Accept auto-dispatched pickups, weigh collected e-waste, and confirm recycler handovers.
          </p>
        </div>

        <Card padding="px-3.5 py-2.5" className="flex flex-wrap items-center gap-3">
          <div className="text-xs">
            <span className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] block">Dispatch</span>
            {profileLoading ? (
              <span className="font-mono text-xs text-[#25343A]/60">Syncing...</span>
            ) : (
              <StatusIndicator status={profile?.availabilityStatus || 'UNAVAILABLE'} />
            )}
          </div>

          <div className="h-7 w-px bg-[#E2EAE9] dark:bg-[#30464C]" />

          <div className="text-xs">
            <span className="text-[11px] text-[#25343A]/65 dark:text-[#A9BEC0] block">Workload</span>
            <span className="font-mono font-semibold tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
              {profile ? `${profile.activeJobsCount} / ${profile.maxActiveJobs}` : '—'}
            </span>
          </div>

          <div className="h-7 w-px bg-[#E2EAE9] dark:bg-[#30464C]" />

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

      {/* Compact Live Browser GPS Consent Bar */}
      <Card padding="px-4 py-3" className="border-[#087F8C]/25 bg-[#F5F9F8] dark:bg-[#172226]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                <Radio
                  className={`w-3.5 h-3.5 ${
                    profile?.locationSharingEnabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[#25343A]/45 dark:text-[#A9BEC0]/60'
                  }`}
                />
                Browser GPS Sharing:
              </span>
              <span
                className={`font-semibold ${
                  profile?.locationSharingEnabled
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-[#25343A]/65 dark:text-[#A9BEC0]'
                }`}
              >
                {profile?.locationSharingEnabled ? 'Enabled' : 'Off'}
              </span>
              {profile?.lastLocationUpdatedAt && (
                <>
                  <span className="text-[#25343A]/35 dark:text-[#A9BEC0]/40">·</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#25343A]/70 dark:text-[#A9BEC0]">
                    Last ping{' '}
                    {new Date(profile.lastLocationUpdatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </>
              )}
              {gpsStatusNote && (
                <>
                  <span className="text-[#25343A]/35 dark:text-[#A9BEC0]/40">·</span>
                  <span className="text-[11px] font-mono text-[#087F8C] dark:text-[#54D6BE]">
                    {gpsStatusNote}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] mt-0.5">
              Opt-in browser GPS shares live progress for active journeys only. Collection and recycler delivery always require explicit confirmation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant={profile?.locationSharingEnabled ? 'secondary' : 'primary'}
              size="sm"
              disabled={profileLoading || togglingLocationSharing}
              onClick={handleToggleLocationSharing}
            >
              {togglingLocationSharing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radio className="w-3.5 h-3.5" />
              )}
              <span>
                {profile?.locationSharingEnabled ? 'Disable GPS Sharing' : 'Enable GPS Sharing'}
              </span>
            </Button>

            {profile?.locationSharingEnabled && (
              <Button
                variant="secondary"
                size="sm"
                disabled={pingingLocation}
                onClick={() => handleSendLiveGpsPing({ silent: false })}
              >
                {pingingLocation ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MapPin className="w-3.5 h-3.5" />
                )}
                <span>Send Ping</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Compact Stage Count KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setActiveTab('new-assignments')}
          className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'new-assignments'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
            Pending Acceptance
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
            {stageCounts.newAssignments}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('active-pickup')}
          className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'active-pickup'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
            Active Pickups
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
            {stageCounts.activePickup}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recycler-delivery')}
          className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'recycler-delivery'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
            Recycler Delivery
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#087F8C] dark:text-[#54D6BE]">
            {stageCounts.recyclerDelivery}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`text-left px-4 py-3 rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'bg-[#F1F8F7] dark:bg-[#1B3037] border-[#087F8C] dark:border-[#54D6BE]'
              : 'bg-white dark:bg-[#16262C] border-[#E2EAE9] dark:border-[#30464C]'
          }`}
        >
          <p className="text-[11px] font-medium text-[#25343A]/70 dark:text-[#A9BEC0]">
            Completed History
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
            {stageCounts.history}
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Card padding="p-5" className="lg:col-span-7 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Editable Partner Profile &amp; Service Area
              </h2>
              <p className="mt-0.5 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                Update your contact details, service area, dispatch radius, and optional real GPS coordinates. Saving your profile never auto-marks you Available.
              </p>
            </div>

            {locationError && <StatusNotice variant="error" message={locationError} />}

            <form onSubmit={handleSaveLocation} noValidate className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <InputField
                  id="partner-full-name"
                  label="Full Name"
                  placeholder="Your full name"
                  value={locationForm.fullName}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, fullName: val }))
                  }
                  required
                />
                <InputField
                  id="partner-phone"
                  label="Phone Number"
                  placeholder="e.g., +91 98765 43210"
                  value={locationForm.phone}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, phone: val }))
                  }
                />
              </div>

              <InputField
                id="partner-base-address"
                label="Base Location / Address (Optional)"
                placeholder="Depot or starting street address"
                value={locationForm.defaultAddress}
                onChange={(val) =>
                  setLocationForm((prev) => ({ ...prev, defaultAddress: val }))
                }
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2 space-y-1.5">
                  <InputField
                    id="partner-service-area"
                    label="Service Area / Zone"
                    placeholder="e.g., Lovely Professional University (LPU), Phagwara, Punjab, India"
                    value={locationForm.serviceArea}
                    onChange={(val) =>
                      setLocationForm((prev) => ({ ...prev, serviceArea: val }))
                    }
                  />
                  {!locationForm.serviceArea.trim() && defaultLocations.defaultPartnerServiceArea && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F1F8F7] dark:bg-[#1B3037] border border-[#087F8C]/25 text-[11px]">
                      <span className="text-[#123F46] dark:text-[#EAF3F3]">
                        <span className="font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                          Suggested default (editable):
                        </span>{' '}
                        {defaultLocations.defaultPartnerServiceArea}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setLocationForm((prev) => ({
                            ...prev,
                            serviceArea: defaultLocations.defaultPartnerServiceArea,
                          }))
                        }
                        className="inline-flex items-center gap-1 font-semibold text-[#087F8C] dark:text-[#54D6BE] hover:underline cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3 h-3" />
                        Use Suggestion
                      </button>
                    </div>
                  )}
                </div>

                <InputField
                  id="partner-radius"
                  label="Service Radius (km)"
                  type="number"
                  value={locationForm.serviceRadiusKm}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, serviceRadiusKm: val }))
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <InputField
                  id="partner-lat"
                  label="Base Latitude (Optional — Real GPS)"
                  placeholder="e.g., 31.253600"
                  value={locationForm.latitude}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, latitude: val }))
                  }
                />
                <InputField
                  id="partner-lng"
                  label="Base Longitude (Optional — Real GPS)"
                  placeholder="e.g., 75.703700"
                  value={locationForm.longitude}
                  onChange={(val) =>
                    setLocationForm((prev) => ({ ...prev, longitude: val }))
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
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
                  <span>Save Partner Profile</span>
                </Button>
              </div>
            </form>
          </Card>

          <Card padding="p-5" className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#087F8C] dark:text-[#54D6BE]" />
              <h2 className="text-base font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Account Identity &amp; Admin-Controlled Limits
              </h2>
            </div>
            <dl className="grid grid-cols-1 gap-3 pt-3 border-t border-[#E2EAE9] dark:border-[#30464C] text-xs">
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Registered Email</dt>
                <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                  {profile?.email || user?.email}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Role</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#087F8C] dark:text-[#54D6BE]">
                    {user?.role || 'COLLECTION_PARTNER'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Account Eligibility
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#123F46] dark:text-[#EAF3F3]">
                    {profile?.isActive === false ? 'Inactive (Admin-set)' : 'Active (Admin-set)'}
                  </dd>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">
                    Max Active Jobs (Admin)
                  </dt>
                  <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                    {profile?.maxActiveJobs ?? '—'} concurrent
                  </dd>
                </div>
                <div>
                  <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Current Workload</dt>
                  <dd className="mt-0.5 font-mono font-semibold tabular-nums text-[#123F46] dark:text-[#EAF3F3]">
                    {profile ? `${profile.activeJobsCount} / ${profile.maxActiveJobs}` : '—'}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[#25343A]/65 dark:text-[#A9BEC0]">Dispatch Availability</dt>
                <dd className="mt-1">
                  <StatusIndicator status={profile?.availabilityStatus || 'UNAVAILABLE'} />
                </dd>
              </div>
            </dl>
            <p className="text-[11px] text-[#25343A]/70 dark:text-[#A9BEC0] pt-2 border-t border-[#E2EAE9] dark:border-[#30464C]">
              Role, email, account eligibility, and maximum concurrent job cap are governed by platform administrators and cannot be self-modified.
            </p>
          </Card>
        </div>
      )}

      {/* TAB 7: ECOTRACK AI ASSISTANT */}
      {activeTab === 'ai-assistant' && (
        <AiAssistantPanel userRole={user?.role || 'COLLECTION_PARTNER'} />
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
