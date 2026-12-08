import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Navigation,
  Sparkles,
  Play,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  MessageCircle,
  SkipForward,
  Plus,
  Upload,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  LocateFixed,
  RefreshCw,
  Route as RouteIcon,
  Package,
  Users,
  History,
  BarChart3,
  AlertTriangle,
  Award,
  Loader2,
  Pause,
  RotateCcw,
  ChevronRight,
  Crosshair,
  Download,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';
import { TEMPLE } from '../utils/geo';
import DeliveryMap from '../components/smartDelivery/DeliveryMap';
import DevoteeStopModal from '../components/smartDelivery/DevoteeStopModal';
import BulkAddModal from '../components/smartDelivery/BulkAddModal';
import SmartDeliveryDashboard from '../components/smartDelivery/SmartDeliveryDashboard';
import SmartTripsView from '../components/smartDelivery/SmartTripsView';

const LAST_SESSION_KEY = 'smart_delivery_active_session_id';

function formatKm(meters) {
  const m = Number(meters) || 0;
  return `${(m / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return '0 min';
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${h} hr ${rem} min` : `${h} hr`;
}

function formatEtaClock(seconds) {
  const s = Number(seconds) || 0;
  const target = new Date(Date.now() + s * 1000);
  return target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateTime(ts) {
  if (!ts) return '—';
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return String(ts);
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildNavUrl(stop, originPoint) {
  if (!stop) return '#';
  const hasCoords =
    Number.isFinite(Number(stop.latitude)) &&
    Number.isFinite(Number(stop.longitude)) &&
    !(Number(stop.latitude) === 0 && Number(stop.longitude) === 0);
  const dest = hasCoords
    ? `${stop.latitude},${stop.longitude}`
    : encodeURIComponent([stop.address, stop.city, 'India'].filter(Boolean).join(', '));
  let url = `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
  if (originPoint?.lat && originPoint?.lng) {
    url += `&origin=${originPoint.lat},${originPoint.lng}`;
  }
  return url;
}

function buildFullRouteMapsUrl(originPoint, stops) {
  const active = stops.filter(
    (s) =>
      (s.status === 'current' || s.status === 'pending') &&
      Number.isFinite(Number(s.latitude)) &&
      Number.isFinite(Number(s.longitude))
  );
  if (active.length === 0) return null;
  const capped = active.slice(0, 9);
  const origin = originPoint?.lat
    ? `${originPoint.lat},${originPoint.lng}`
    : `${TEMPLE.lat},${TEMPLE.lng}`;
  const last = capped[capped.length - 1];
  const destination = `${last.latitude},${last.longitude}`;
  const waypoints = capped
    .slice(0, -1)
    .map((s) => `${s.latitude},${s.longitude}`)
    .join('|');
  let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=driving`;
  if (waypoints) url += `&waypoints=${encodeURIComponent(waypoints)}`;
  return url;
}

function stopBadgeClass(status) {
  if (status === 'delivered') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'current') return 'bg-blue-50 text-blue-700 ring-blue-200';
  if (status === 'skipped') return 'bg-orange-50 text-orange-700 ring-orange-200';
  return 'bg-rose-50 text-rose-700 ring-rose-200';
}

function stopLabel(status) {
  if (status === 'delivered') return 'Delivered';
  if (status === 'current') return 'Current Destination';
  if (status === 'skipped') return 'Skipped';
  return 'Pending';
}

export default function SmartDelivery({ user, initialTab = 'queue', onTabChange }) {
  const toast = useToast();
  const confirm = useConfirm();

  // Sessions & active session state
  const [sessions, setSessions] = useState([]);
  const [activeData, setActiveData] = useState(null); // { session, stops, currentStop, history, stats }
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');

  // UI view state (synced with URL)
  const validTabs = ['queue', 'live', 'devotees', 'history', 'analytics', 'trips'];
  const [activeTab, setActiveTab] = useState(() =>
    validTabs.includes(initialTab) ? initialTab : 'queue'
  );
  const [selectedTripId, setSelectedTripId] = useState(() => {
    try {
      const tid = Number(new URLSearchParams(window.location.search).get('trip'));
      if (Number.isInteger(tid) && tid > 0) return tid;
      const saved = Number(localStorage.getItem('smart_delivery_selected_trip_id'));
      return Number.isInteger(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (selectedTripId) {
        localStorage.setItem('smart_delivery_selected_trip_id', String(selectedTripId));
      }
    } catch {
      // ignore storage errors
    }
  }, [selectedTripId]);
  const [historyFilter, setHistoryFilter] = useState(() => {
    try {
      const f = new URLSearchParams(window.location.search).get('filter');
      return ['all', 'delivered', 'pending', 'skipped'].includes(f) ? f : 'all';
    } catch {
      return 'all';
    }
  });
  const [devoteeSearch, setDevoteeSearch] = useState('');

  useEffect(() => {
    if (['queue', 'trips', 'live', 'devotees', 'history', 'analytics'].includes(initialTab)) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const buildUrlQuery = useCallback((sessionId, filterVal, tabVal, tripIdVal = null) => {
    const sp = new URLSearchParams();
    if (tabVal === 'trips' && tripIdVal) {
      sp.set('trip', String(tripIdVal));
    } else if (['live', 'devotees', 'history', 'analytics'].includes(tabVal) && sessionId) {
      sp.set('session', String(sessionId));
    }
    if (tabVal === 'history' && filterVal && filterVal !== 'all') {
      sp.set('filter', filterVal);
    }
    return sp;
  }, []);

  const selectTab = useCallback(
    (tabId, { tripId = selectedTripId } = {}) => {
      setActiveTab(tabId);
      onTabChange?.(tabId, buildUrlQuery(activeData?.session?.id, historyFilter, tabId, tripId));
    },
    [onTabChange, buildUrlQuery, activeData?.session?.id, historyFilter, selectedTripId]
  );

  const selectTripAndOpen = useCallback(
    (tripId) => {
      setSelectedTripId(tripId);
      setActiveTab('trips');
      onTabChange?.('trips', buildUrlQuery(activeData?.session?.id, historyFilter, 'trips', tripId));
    },
    [onTabChange, buildUrlQuery, activeData?.session?.id, historyFilter]
  );

  const selectHistoryFilter = useCallback(
    (filterVal) => {
      setHistoryFilter(filterVal);
      onTabChange?.(
        activeTab,
        buildUrlQuery(activeData?.session?.id, filterVal, activeTab),
        { replace: true }
      );
    },
    [onTabChange, buildUrlQuery, activeData?.session?.id, activeTab]
  );

  // Modals
  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [editingStop, setEditingStop] = useState(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [newSessionModal, setNewSessionModal] = useState(false);
  const [newSessionTitle, setNewSessionTitle] = useState('');

  // Confirmation dialogs (prevent accidental duplicate delivery / capture notes)
  const [confirmDeliverStop, setConfirmDeliverStop] = useState(null);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [confirmSkipStop, setConfirmSkipStop] = useState(null);
  const [skipReason, setSkipReason] = useState('');

  // Live GPS state
  const [gpsLocation, setGpsLocation] = useState(null);
  const [gpsStatus, setGpsStatus] = useState('idle'); // 'idle' | 'watching' | 'error' | 'simulated'
  const [gpsError, setGpsError] = useState('');
  const watchIdRef = useRef(null);

  const session = activeData?.session || null;
  const stops = activeData?.stops || [];
  const currentStop = activeData?.currentStop || null;
  const historyLogs = activeData?.history || [];
  const stats = activeData?.stats || {
    totalStops: 0,
    totalParcels: 0,
    deliveredCount: 0,
    deliveredParcels: 0,
    pendingCount: 0,
    pendingParcels: 0,
    skippedCount: 0,
    progressPercent: 0,
    coveredDistanceM: 0,
    remainingDistanceM: 0,
    remainingDurationS: 0,
    totalDistanceM: 0,
    onlySkippedRemaining: false,
  };

  const applySessionPayload = useCallback((payload) => {
    if (!payload?.session) return;
    setActiveData(payload);
    try {
      localStorage.setItem(LAST_SESSION_KEY, String(payload.session.id));
    } catch {
      // ignore storage errors
    }
    setSessions((prev) => {
      const idx = prev.findIndex((s) => s.id === payload.session.id);
      const summary = {
        ...payload.session,
        stop_count: payload.stats?.totalStops ?? payload.stops?.length ?? 0,
        delivered_count: payload.stats?.deliveredCount ?? 0,
        pending_count: payload.stats?.pendingCount ?? 0,
      };
      if (idx === -1) return [summary, ...prev];
      const next = [...prev];
      next[idx] = { ...next[idx], ...summary };
      return next;
    });
  }, []);

  const onTabChangeRef = useRef(onTabChange);
  const activeTabRef = useRef(activeTab);
  const historyFilterRef = useRef(historyFilter);
  const toastRef = useRef(toast);
  onTabChangeRef.current = onTabChange;
  activeTabRef.current = activeTab;
  historyFilterRef.current = historyFilter;
  toastRef.current = toast;

  const loadSessionById = useCallback(
    async (id, { syncUrl = false } = {}) => {
      if (!id) return;
      const payload = await apiRequest(`/api/smart-delivery/sessions/${id}`);
      applySessionPayload(payload);
      if (syncUrl) {
        const curTab = activeTabRef.current;
        onTabChangeRef.current?.(
          curTab,
          buildUrlQuery(id, historyFilterRef.current, curTab),
          { replace: true }
        );
      }
    },
    [applySessionPayload, buildUrlQuery]
  );

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/smart-delivery/sessions');
      const list = res.sessions || [];
      setSessions(list);

      const urlSessionId = Number(
        new URLSearchParams(window.location.search).get('session')
      );
      const savedId = Number(localStorage.getItem(LAST_SESSION_KEY));
      const preferred =
        list.find((s) => s.id === urlSessionId) ||
        list.find((s) => s.status === 'active') ||
        list.find((s) => s.id === savedId) ||
        list.find((s) => s.status === 'paused' || s.status === 'draft') ||
        list[0];

      if (preferred) {
        await loadSessionById(preferred.id, { syncUrl: Boolean(urlSessionId) });
      } else {
        setActiveData(null);
      }
    } catch (err) {
      toastRef.current?.error(err.message || 'Failed to load delivery sessions');
    } finally {
      setLoading(false);
    }
  }, [loadSessionById]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // GPS tracking setup
  const startGpsTracking = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('error');
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    setGpsStatus('watching');
    setGpsError('');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('watching');
        setGpsError('');
        setGpsLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          updatedAt: Date.now(),
        });
      },
      (err) => {
        setGpsStatus('error');
        if (err.code === 1) {
          setGpsError('GPS permission denied. Using temple/last-stop origin or Simulate GPS.');
        } else if (err.code === 2) {
          setGpsError('GPS signal unavailable right now. Using fallback location.');
        } else {
          setGpsError('GPS lookup timed out.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 12000 }
    );
  }, []);

  useEffect(() => {
    startGpsTracking();
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [startGpsTracking]);

  const effectiveOrigin = useMemo(() => {
    if (gpsLocation?.lat && gpsLocation?.lng) {
      return { lat: gpsLocation.lat, lng: gpsLocation.lng };
    }
    if (session?.current_lat && session?.current_lng) {
      return { lat: Number(session.current_lat), lng: Number(session.current_lng) };
    }
    return { lat: TEMPLE.lat, lng: TEMPLE.lng };
  }, [gpsLocation, session]);

  // Session actions
  const handleCreateSession = async ({ seedSample = false, title = '' } = {}) => {
    setBusyAction(seedSample ? 'demo' : 'create-session');
    try {
      const payload = await apiRequest('/api/smart-delivery/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title:
            title ||
            (seedSample
              ? `Sample 6-Devotee Route (${new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })})`
              : `Prasadam Delivery — ${new Date().toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                })}`),
          seedSample,
          start_lat: gpsLocation?.lat || TEMPLE.lat,
          start_lng: gpsLocation?.lng || TEMPLE.lng,
          start_label: gpsLocation ? 'Current GPS Start' : TEMPLE.label,
        }),
      });
      applySessionPayload(payload);
      setNewSessionModal(false);
      setNewSessionTitle('');
      setActiveTab('live');
      toast.success(
        seedSample
          ? 'Loaded 6 sample devotees! Click "Optimize Route" to calculate the shortest road sequence.'
          : 'Created new delivery session.'
      );
    } catch (err) {
      toast.error(err.message || 'Could not create session');
    } finally {
      setBusyAction('');
    }
  };

  const handleOptimizeRoute = async () => {
    if (!session) return;
    setBusyAction('optimize');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/optimize`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentLat: effectiveOrigin.lat,
            currentLng: effectiveOrigin.lng,
          }),
        }
      );
      applySessionPayload(payload);
      toast.success(
        `Route optimized (${payload.session.routing_provider.toUpperCase()} · ${formatKm(
          payload.stats.remainingDistanceM
        )})`
      );
    } catch (err) {
      toast.error(err.message || 'Route optimization failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleStartDelivery = async () => {
    if (!session) return;
    setBusyAction('start');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/start`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentLat: effectiveOrigin.lat,
            currentLng: effectiveOrigin.lng,
            optimizeFirst: true,
          }),
        }
      );
      applySessionPayload(payload);
      setActiveTab('live');
      toast.success(
        payload.currentStop
          ? `Delivery started! Next stop: ${payload.currentStop.devotee_name}`
          : 'Delivery session started.'
      );
    } catch (err) {
      toast.error(err.message || 'Failed to start delivery');
    } finally {
      setBusyAction('');
    }
  };

  const handleConfirmDeliver = async () => {
    if (!session || !confirmDeliverStop) return;
    setBusyAction('deliver');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/stops/${confirmDeliverStop.id}/deliver`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentLat:
              gpsStatus === 'watching' && gpsLocation?.lat
                ? gpsLocation.lat
                : confirmDeliverStop.latitude,
            currentLng:
              gpsStatus === 'watching' && gpsLocation?.lng
                ? gpsLocation.lng
                : confirmDeliverStop.longitude,
            delivery_notes: deliveryNotes.trim(),
          }),
        }
      );
      applySessionPayload(payload);
      const finishedName = confirmDeliverStop.devotee_name;
      setConfirmDeliverStop(null);
      setDeliveryNotes('');

      if (payload.session.status === 'completed') {
        toast.success(`All parcels delivered! Session completed.`);
      } else if (payload.currentStop) {
        toast.success(
          `Delivered to ${finishedName}! Route recalculated → Next: ${payload.currentStop.devotee_name}`
        );
      } else {
        toast.success(`Delivered to ${finishedName}!`);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to mark delivery');
    } finally {
      setBusyAction('');
    }
  };

  const handleConfirmSkip = async () => {
    if (!session || !confirmSkipStop) return;
    setBusyAction('skip');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/stops/${confirmSkipStop.id}/skip`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: skipReason.trim() || 'Temporarily postponed',
            currentLat: effectiveOrigin.lat,
            currentLng: effectiveOrigin.lng,
          }),
        }
      );
      applySessionPayload(payload);
      setConfirmSkipStop(null);
      setSkipReason('');
      toast.info(
        payload.currentStop
          ? `Stop postponed. Route updated → Next: ${payload.currentStop.devotee_name}`
          : 'Stop postponed.'
      );
    } catch (err) {
      toast.error(err.message || 'Failed to skip stop');
    } finally {
      setBusyAction('');
    }
  };

  const handleSelectCurrentStop = async (stop) => {
    if (!session || !stop) return;
    setBusyAction(`select-${stop.id}`);
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/stops/${stop.id}/select`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentLat: effectiveOrigin.lat,
            currentLng: effectiveOrigin.lng,
          }),
        }
      );
      applySessionPayload(payload);
      toast.success(`Destination switched to ${stop.devotee_name}`);
    } catch (err) {
      toast.error(err.message || 'Could not switch destination');
    } finally {
      setBusyAction('');
    }
  };

  const handleRecalculateFromGps = async () => {
    if (!session) return;
    setBusyAction('recalc');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/recalculate`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentLat: effectiveOrigin.lat,
            currentLng: effectiveOrigin.lng,
          }),
        }
      );
      applySessionPayload(payload);
      toast.success('Route recalculated from current location.');
    } catch (err) {
      toast.error(err.message || 'Recalculation failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleRequeueSkipped = async () => {
    if (!session) return;
    setBusyAction('requeue');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/requeue-skipped`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentLat: effectiveOrigin.lat,
            currentLng: effectiveOrigin.lng,
          }),
        }
      );
      applySessionPayload(payload);
      toast.success('Skipped stops re-queued and optimized!');
    } catch (err) {
      toast.error(err.message || 'Could not re-queue skipped stops');
    } finally {
      setBusyAction('');
    }
  };

  const handleDeleteSession = async () => {
    if (!session) return;
    const ok = await confirm({
      title: `Delete Delivery Session "${session.title}"?`,
      message:
        'Delete this Auto Trip session and its stops from Smart Delivery? Original Parcel Care and Devotee records remain untouched.',
      confirmText: 'Delete Session',
      variant: 'danger',
    });
    if (!ok) return;
    setBusyAction('delete-session');
    try {
      await apiRequest(`/api/smart-delivery/sessions/${session.id}`, {
        method: 'DELETE',
      });
      toast.info(`Deleted session "${session.title}".`);
      const remaining = sessions.filter((s) => s.id !== session.id);
      setSessions(remaining);
      if (remaining[0]) {
        await loadSessionById(remaining[0].id, { syncUrl: false });
      } else {
        setActiveData(null);
        try {
          localStorage.removeItem(LAST_SESSION_KEY);
        } catch {
          // ignore
        }
      }
    } catch (err) {
      toast.error(err.message || 'Failed to delete delivery session');
    } finally {
      setBusyAction('');
    }
  };

  const handleCompleteSession = async () => {
    if (!session) return;
    setBusyAction('complete');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/complete`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      applySessionPayload(payload);
      toast.success('Delivery session completed!');
    } catch (err) {
      toast.error(err.message || 'Failed to complete session');
    } finally {
      setBusyAction('');
    }
  };

  const handleTogglePause = async () => {
    if (!session) return;
    const nextStatus = session.status === 'paused' ? 'active' : 'paused';
    setBusyAction('pause');
    try {
      const payload = await apiRequest(`/api/smart-delivery/sessions/${session.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      applySessionPayload(payload);
      toast.info(nextStatus === 'paused' ? 'Session paused. Resume anytime!' : 'Session resumed!');
    } catch (err) {
      toast.error(err.message || 'Could not update session status');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveStop = async (stopData) => {
    if (!session) return;
    if (editingStop?.id) {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/stops/${editingStop.id}`,
        { method: 'PATCH', body: JSON.stringify(stopData) }
      );
      applySessionPayload(payload);
      toast.success('Devotee stop updated.');
    } else {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/stops`,
        { method: 'POST', body: JSON.stringify(stopData) }
      );
      applySessionPayload(payload);
      toast.success(`Added ${stopData.devotee_name} to route.`);
    }
  };

  const handleBulkAddStops = async (items) => {
    if (!session) return;
    const payload = await apiRequest(
      `/api/smart-delivery/sessions/${session.id}/stops/bulk`,
      { method: 'POST', body: JSON.stringify({ stops: items }) }
    );
    applySessionPayload(payload);
    toast.success(`Added ${payload.addedCount || items.length} devotee stop(s).`);
  };

  const handleDeleteStop = async (stop) => {
    if (!session) return;
    setBusyAction(`del-${stop.id}`);
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/stops/${stop.id}`,
        { method: 'DELETE' }
      );
      applySessionPayload(payload);
      toast.info(`Removed ${stop.devotee_name}.`);
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleMoveStop = async (stopId, direction) => {
    if (!session) return;
    const activeStops = stops.filter(
      (s) => s.status === 'current' || s.status === 'pending'
    );
    const idx = activeStops.findIndex((s) => s.id === stopId);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= activeStops.length) return;

    const reordered = [...activeStops];
    [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];
    setBusyAction('reorder');
    try {
      const payload = await apiRequest(
        `/api/smart-delivery/sessions/${session.id}/reorder`,
        {
          method: 'POST',
          body: JSON.stringify({ orderedStopIds: reordered.map((s) => s.id) }),
        }
      );
      applySessionPayload(payload);
    } catch (err) {
      toast.error(err.message || 'Reorder failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleExportCsv = () => {
    if (!stops.length) return;
    const header = [
      'Sequence',
      'Devotee Name',
      'Phone',
      'Address',
      'Parcel Details',
      'Parcels',
      'Status',
      'Leg Distance (m)',
      'ETA (s)',
      'Delivered At',
      'Notes',
    ];
    const rows = stops.map((s) => [
      s.sequence_order,
      `"${String(s.devotee_name || '').replace(/"/g, '""')}"`,
      `"${String(s.phone || '').replace(/"/g, '""')}"`,
      `"${String(s.address || '').replace(/"/g, '""')}"`,
      `"${String(s.parcel_details || '').replace(/"/g, '""')}"`,
      s.parcel_count || 1,
      s.status,
      s.distance_from_prev_m || 0,
      s.duration_from_prev_s || 0,
      s.delivered_at ? formatDateTime(s.delivered_at) : '',
      `"${String(s.delivery_notes || s.special_instructions || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session?.session_code || 'delivery-route'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeStopsList = useMemo(
    () => stops.filter((s) => s.status === 'current' || s.status === 'pending'),
    [stops]
  );
  const deliveredStopsList = useMemo(
    () => stops.filter((s) => s.status === 'delivered'),
    [stops]
  );
  const skippedStopsList = useMemo(
    () => stops.filter((s) => s.status === 'skipped'),
    [stops]
  );

  const filteredManagementStops = useMemo(() => {
    const q = devoteeSearch.trim().toLowerCase();
    if (!q) return stops;
    return stops.filter((s) =>
      [s.devotee_name, s.phone, s.address, s.parcel_details, s.special_instructions]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [stops, devoteeSearch]);

  const filteredHistoryStops = useMemo(() => {
    if (historyFilter === 'delivered') return deliveredStopsList;
    if (historyFilter === 'pending') return activeStopsList;
    if (historyFilter === 'skipped') return skippedStopsList;
    return stops;
  }, [historyFilter, stops, deliveredStopsList, activeStopsList, skippedStopsList]);

  const fullGoogleMapsUrl = useMemo(
    () => buildFullRouteMapsUrl(effectiveOrigin, stops),
    [effectiveOrigin, stops]
  );

  if (loading) {
    return (
      <div className="flex min-h-[55vh] flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        <p className="text-sm font-medium">Loading Devotee Care Smart Delivery...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 pb-12">
      {/* Top Header & Session Selector */}
      <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20">
              <RouteIcon className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                  Devotee Care — Smart Route &amp; Delivery
                </h1>
                {session && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ring-1 ${
                      session.status === 'active'
                        ? 'bg-blue-50 text-blue-700 ring-blue-200'
                        : session.status === 'completed'
                        ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                        : session.status === 'paused'
                        ? 'bg-amber-50 text-amber-700 ring-amber-200'
                        : 'bg-slate-100 text-slate-700 ring-slate-200'
                    }`}
                  >
                    {session.status}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Real road-route optimization, live GPS guidance, and automatic route recalculation after every parcel delivery.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sessions.length > 0 && (
              <select
                value={session?.id || ''}
                onChange={(e) => loadSessionById(Number(e.target.value), { syncUrl: true })}
                className="max-w-[230px] rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 focus:border-blue-500 focus:outline-none"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.delivered_count || 0}/{s.stop_count || 0})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setNewSessionModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              New Session
            </button>

            {session && (
              <button
                type="button"
                disabled={busyAction === 'delete-session'}
                onClick={handleDeleteSession}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
              >
                {busyAction === 'delete-session' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Delete Session
              </button>
            )}
          </div>
        </div>

        {/* GPS & Routing Provider Status Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${
                gpsStatus === 'watching'
                  ? 'bg-sky-50 text-sky-700 ring-sky-200'
                  : gpsStatus === 'simulated'
                  ? 'bg-violet-50 text-violet-700 ring-violet-200'
                  : 'bg-amber-50 text-amber-800 ring-amber-200'
              }`}
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {gpsStatus === 'watching' && gpsLocation
                ? `Live GPS: ${gpsLocation.lat.toFixed(4)}, ${gpsLocation.lng.toFixed(4)}`
                : gpsStatus === 'simulated' && gpsLocation
                ? `Simulated GPS: ${gpsLocation.lat.toFixed(4)}, ${gpsLocation.lng.toFixed(4)}`
                : gpsError || 'Origin: Temple Default'}
            </span>

            {session?.routing_provider && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                Road Engine:{' '}
                <strong className="uppercase">{session.routing_provider}</strong> ·{' '}
                {session.optimization_algorithm || 'TSP'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={startGpsTracking}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
            >
              <Crosshair className="h-3 w-3" />
              Refresh GPS
            </button>
            {session && activeStopsList.length > 0 && (
              <button
                type="button"
                disabled={busyAction === 'recalc'}
                onClick={handleRecalculateFromGps}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 ring-1 ring-blue-200 hover:bg-blue-100 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${busyAction === 'recalc' ? 'animate-spin' : ''}`}
                />
                Recalculate from Current Location
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Top-Level Smart Delivery Tabs (always visible) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200/80">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'queue', label: 'Transferred Devotees', icon: Package },
            { id: 'live', label: 'Auto Trip & Live Map', icon: Navigation },
            { id: 'devotees', label: `Devotee Management (${stops.length})`, icon: Users },
            { id: 'history', label: 'Delivery History', icon: History },
            { id: 'analytics', label: 'Route Breakdown', icon: BarChart3 },
            { id: 'trips', label: 'Scheduled Trips', icon: RouteIcon },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {session && ['live', 'devotees', 'history', 'analytics'].includes(activeTab) && (
          <div className="flex flex-wrap items-center gap-2">
            {(session.status === 'active' || session.status === 'paused') && (
              <button
                type="button"
                disabled={busyAction === 'pause'}
                onClick={handleTogglePause}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                {session.status === 'paused' ? (
                  <>
                    <Play className="h-3.5 w-3.5" /> Resume Delivery
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingStop(null);
                setStopModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 ring-1 ring-blue-200 hover:bg-blue-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Devotee
            </button>
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Bulk / CMS Import
            </button>
          </div>
        )}
      </div>

      {/* TAB A: TRANSFERRED DEVOTEES DASHBOARD (Default) */}
      {activeTab === 'queue' && (
        <SmartDeliveryDashboard
          onTripCreated={(payload) => {
            if (payload?.trip?.id) {
              setSelectedTripId(payload.trip.id);
            }
            if (payload?.sessionPayload?.session) {
              applySessionPayload(payload.sessionPayload);
              setActiveTab('live');
              onTabChangeRef.current?.(
                'live',
                buildUrlQuery(payload.sessionPayload.session.id, historyFilter, 'live')
              );
            } else if (payload?.trip?.id) {
              selectTripAndOpen(payload.trip.id);
            }
          }}
          onOpenTrip={(tripId) => selectTripAndOpen(tripId)}
        />
      )}

      {/* TAB B: AUTOMATED TRIPS & TRIP DETAILS SCREEN */}
      {activeTab === 'trips' && (
        <SmartTripsView
          selectedTripId={selectedTripId}
          onSelectTripId={(id) => {
            setSelectedTripId(id);
            onTabChange?.('trips', buildUrlQuery(activeData?.session?.id, historyFilter, 'trips', id), {
              replace: true,
            });
          }}
          onOpenAutoTrip={(sessionPayload) => {
            if (sessionPayload?.session) {
              applySessionPayload(sessionPayload);
              setActiveTab('live');
              onTabChangeRef.current?.(
                'live',
                buildUrlQuery(sessionPayload.session.id, historyFilter, 'live')
              );
            }
          }}
        />
      )}

      {/* LIVE DELIVERY RUNNER TABS */}
      {['live', 'devotees', 'history', 'analytics'].includes(activeTab) && (
        <>
          {/* Empty State if no live runner session exists yet */}
          {!session ? (
            <div className="rounded-3xl bg-white p-10 text-center shadow-sm ring-1 ring-slate-200/80">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-blue-50 text-blue-600">
                <RouteIcon className="h-8 w-8" />
              </div>
              <h2 className="mt-4 text-lg font-extrabold text-slate-900">
                Start Your First Live Delivery Runner
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-500">
                Add devotees with delivery addresses, optimize the shortest road path, and follow step-by-step live delivery navigation.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => selectTab('queue')}
                  className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md hover:bg-blue-700"
                >
                  <Package className="h-4 w-4" />
                  Select from Transferred Devotees
                </button>
                <button
                  type="button"
                  onClick={() => setNewSessionModal(true)}
                  className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-4 w-4" />
                  Create Empty Delivery Run
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Dashboard KPI Metrics + Visual Progress Bar */}
              <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80 sm:p-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                  <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/60">
                    <div className="text-[11px] font-semibold text-slate-500">Total Devotees</div>
                    <div className="mt-1 text-xl font-extrabold text-slate-900">
                      {stats.totalStops}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200/60">
                    <div className="text-[11px] font-semibold text-slate-500">Total Parcels</div>
                    <div className="mt-1 text-xl font-extrabold text-slate-900">
                      {stats.totalParcels}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-emerald-50/70 p-3 ring-1 ring-emerald-200/70">
                    <div className="text-[11px] font-semibold text-emerald-700">Delivered</div>
                    <div className="mt-1 text-xl font-extrabold text-emerald-800">
                      {stats.deliveredParcels}
                      <span className="ml-1 text-xs font-semibold text-emerald-600">
                        ({stats.deliveredCount} stops)
                      </span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-rose-50/70 p-3 ring-1 ring-rose-200/70">
                    <div className="text-[11px] font-semibold text-rose-700">Pending</div>
                    <div className="mt-1 text-xl font-extrabold text-rose-800">
                      {stats.pendingParcels}
                      {stats.skippedCount > 0 && (
                        <span className="ml-1 text-xs font-semibold text-orange-600">
                          +{stats.skippedCount} skip
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-indigo-50/70 p-3 ring-1 ring-indigo-200/70">
                    <div className="text-[11px] font-semibold text-indigo-700">Covered Distance</div>
                    <div className="mt-1 text-xl font-extrabold text-indigo-900">
                      {formatKm(stats.coveredDistanceM)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-blue-50/70 p-3 ring-1 ring-blue-200/70">
                    <div className="text-[11px] font-semibold text-blue-700">Remaining Dist.</div>
                    <div className="mt-1 text-xl font-extrabold text-blue-900">
                      {formatKm(stats.remainingDistanceM)}
                    </div>
                  </div>
                  <div className="col-span-2 rounded-2xl bg-sky-50/70 p-3 ring-1 ring-sky-200/70 sm:col-span-1">
                    <div className="text-[11px] font-semibold text-sky-700">Est. Remaining Time</div>
                    <div className="mt-1 text-xl font-extrabold text-sky-900">
                      {formatDuration(stats.remainingDurationS)}
                    </div>
                  </div>
                </div>

                {/* Visual Progress Bar */}
                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-700">
                      Overall Delivery Progress ({stats.deliveredCount} of {stats.totalStops} devotees)
                    </span>
                    <span className="text-blue-700">{stats.progressPercent}%</span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/60">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 via-indigo-500 to-emerald-500 transition-all duration-500"
                      style={{ width: `${stats.progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

          {/* TAB 1: LIVE DELIVERY & MAP */}
          {activeTab === 'live' && (
            <div className="space-y-5">
              {/* Pre-Delivery Action Bar */}
              {session.status === 'draft' && (
                <div className="flex flex-col justify-between gap-4 rounded-3xl border border-blue-200 bg-gradient-to-r from-blue-50 via-indigo-50/70 to-white p-5 shadow-sm sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Ready to Optimize &amp; Start Delivery ({stops.length} devotee
                      {stops.length === 1 ? '' : 's'})
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Click <strong>Optimize Route</strong> to compute the shortest road sequence, then click <strong>Start Delivery</strong> for step-by-step live guidance.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busyAction === 'optimize' || stops.length < 2}
                      onClick={handleOptimizeRoute}
                      className="inline-flex items-center gap-2 rounded-2xl border border-indigo-300 bg-white px-4 py-3 text-sm font-bold text-indigo-700 shadow-xs hover:bg-indigo-50 disabled:opacity-50"
                    >
                      {busyAction === 'optimize' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      Optimize Route
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === 'start' || stops.length === 0}
                      onClick={handleStartDelivery}
                      className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 text-sm font-extrabold text-white shadow-md shadow-blue-500/25 hover:opacity-95 disabled:opacity-50"
                    >
                      {busyAction === 'start' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                      Start Delivery
                    </button>
                  </div>
                </div>
              )}

              {/* STEP-BY-STEP LIVE DESTINATION CARD */}
              {(session.status === 'active' || session.status === 'paused') &&
                currentStop && (
                  <div className="overflow-hidden rounded-3xl border-2 border-blue-500 bg-white shadow-lg shadow-blue-500/10">
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-3 text-white">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs font-black text-blue-700">
                          #{currentStop.sequence_order}
                        </span>
                        <span className="text-xs font-extrabold uppercase tracking-wider">
                          Next Destination · Step {stats.deliveredCount + 1} of{' '}
                          {stats.totalStops}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs font-bold">
                        <span>{formatKm(currentStop.distance_from_prev_m)} away</span>
                        <span>·</span>
                        <span>
                          ETA {formatEtaClock(currentStop.duration_from_prev_s)} (
                          {formatDuration(currentStop.duration_from_prev_s)})
                        </span>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h2 className="text-xl font-black text-slate-900 sm:text-2xl">
                              {currentStop.devotee_name}
                            </h2>
                            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 ring-1 ring-blue-200">
                              {currentStop.parcel_count || 1} Parcel
                              {(currentStop.parcel_count || 1) > 1 ? 's' : ''}
                            </span>
                          </div>

                          <p className="flex items-start gap-2 text-sm text-slate-700">
                            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                            <span>{currentStop.address}</span>
                          </p>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <Package className="h-4 w-4 text-indigo-600" />
                              {currentStop.parcel_details}
                            </span>
                            {currentStop.phone && currentStop.phone !== 'N/A' && (
                              <a
                                href={`tel:${String(currentStop.phone).replace(/\D/g, '')}`}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                              >
                                <Phone className="h-3 w-3" />
                                {currentStop.phone}
                              </a>
                            )}
                            {currentStop.phone && currentStop.phone !== 'N/A' && (
                              <a
                                href={`https://wa.me/${String(currentStop.phone).replace(/\D/g, '')}?text=${encodeURIComponent(
                                  `Hare Krishna ${currentStop.devotee_name}! I am on the way to deliver your ${currentStop.parcel_details} from ISKCON Devotee Care.`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 font-bold text-green-700 ring-1 ring-green-200 hover:bg-green-100"
                              >
                                <MessageCircle className="h-3 w-3" />
                                WhatsApp
                              </a>
                            )}
                          </div>

                          {currentStop.special_instructions && (
                            <div className="mt-1 inline-flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                              <span>
                                <strong>Note:</strong> {currentStop.special_instructions}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Large Mobile-Friendly Action Buttons */}
                        <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col xl:flex-row">
                          <a
                            href={buildNavUrl(currentStop, effectiveOrigin)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-slate-800"
                          >
                            <Navigation className="h-4 w-4" />
                            Navigate
                          </a>

                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeliverStop(currentStop);
                              setDeliveryNotes('');
                            }}
                            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-3.5 text-sm font-extrabold text-white shadow-md shadow-emerald-500/25 hover:opacity-95"
                          >
                            <CheckCircle2 className="h-5 w-5" />
                            Mark as Delivered
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setConfirmSkipStop(currentStop);
                              setSkipReason('');
                            }}
                            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3.5 text-xs font-extrabold text-orange-800 hover:bg-orange-100"
                          >
                            <SkipForward className="h-4 w-4" />
                            Skip
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

              {/* Only Skipped Stops Remaining Prompt */}
              {session.status === 'active' &&
                !currentStop &&
                stats.onlySkippedRemaining && (
                  <div className="flex flex-col justify-between gap-4 rounded-3xl border border-orange-300 bg-orange-50 p-5 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="text-base font-extrabold text-orange-950">
                        All Pending Stops Completed — {stats.skippedCount} Skipped Stop(s) Remain
                      </h3>
                      <p className="mt-0.5 text-xs text-orange-800">
                        You can re-queue and optimize the skipped devotees now, or finish and close this delivery run.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyAction === 'requeue'}
                        onClick={handleRequeueSkipped}
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-orange-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-orange-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Re-queue Skipped Stops
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'complete'}
                        onClick={handleCompleteSession}
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete Delivery Run
                      </button>
                    </div>
                  </div>
                )}

              {/* FINAL DELIVERY COMPLETION SUMMARY */}
              {session.status === 'completed' && (
                <div className="rounded-3xl border border-emerald-300 bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-6 shadow-sm">
                  <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
                        <Award className="h-8 w-8" />
                      </div>
                      <div>
                        <h2 className="text-lg font-black text-emerald-950">
                          All Deliveries Completed! Hare Krishna!
                        </h2>
                        <p className="text-xs text-emerald-800">
                          Delivered <strong>{stats.deliveredParcels}</strong> parcel(s) across{' '}
                          <strong>{stats.deliveredCount}</strong> devotee(s) · Total distance covered:{' '}
                          <strong>{formatKm(stats.coveredDistanceM)}</strong>.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export Summary CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewSessionModal(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Start New Delivery Run
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Split Map + Optimized Sequence Panel */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Interactive Color-Coded Map */}
                <div className="space-y-3 lg:col-span-7">
                  <DeliveryMap
                    session={session}
                    stops={stops}
                    gpsLocation={gpsLocation}
                    routeGeometry={session.route_geometry || []}
                    onSelectStop={handleSelectCurrentStop}
                    onNavigateStop={(stop) =>
                      window.open(buildNavUrl(stop, effectiveOrigin), '_blank', 'noopener')
                    }
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-4 py-2.5 text-xs shadow-xs ring-1 ring-slate-200/80">
                    <span className="text-slate-500">
                      Need multi-stop turn-by-turn in Google Maps app?
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {fullGoogleMapsUrl && (
                        <a
                          href={fullGoogleMapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-bold text-blue-600 hover:underline"
                        >
                          <Navigation className="h-3.5 w-3.5" />
                          Open Remaining Route in Google Maps
                        </a>
                      )}
                      {currentStop && Number.isFinite(Number(currentStop.latitude)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setGpsStatus('simulated');
                            setGpsLocation({
                              lat: Number(currentStop.latitude),
                              lng: Number(currentStop.longitude),
                              updatedAt: Date.now(),
                            });
                            toast.info(`Simulated GPS moved to ${currentStop.devotee_name}`);
                          }}
                          className="rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 hover:bg-violet-100"
                          title="Simulate arriving at current destination for desktop testing"
                        >
                          Simulate GPS Here
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Delivery Sequence Queue */}
                <div className="space-y-3 lg:col-span-5">
                  <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900">
                          Optimized Delivery Sequence
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Auto-updates after every delivery. Use arrows to manually adjust order.
                        </p>
                      </div>
                      {activeStopsList.length > 1 && (
                        <button
                          type="button"
                          disabled={busyAction === 'optimize'}
                          onClick={handleOptimizeRoute}
                          className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100"
                        >
                          <Sparkles className="h-3 w-3" />
                          Re-Optimize
                        </button>
                      )}
                    </div>

                    {stops.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                        No devotees added yet. Click <strong>Add Devotee</strong> above.
                      </div>
                    ) : (
                      <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
                        {stops.map((stop) => {
                          const isCurrent = stop.status === 'current';
                          const isDelivered = stop.status === 'delivered';
                          const isSkipped = stop.status === 'skipped';
                          const activeIdx = activeStopsList.findIndex(
                            (x) => x.id === stop.id
                          );

                          return (
                            <div
                              key={stop.id}
                              className={`rounded-2xl border p-3 transition ${
                                isCurrent
                                  ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/30'
                                  : isDelivered
                                  ? 'border-emerald-200 bg-emerald-50/40 opacity-85'
                                  : isSkipped
                                  ? 'border-orange-200 bg-orange-50/50'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2.5">
                                  <span
                                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white ${
                                      isDelivered
                                        ? 'bg-emerald-600'
                                        : isCurrent
                                        ? 'bg-blue-600'
                                        : isSkipped
                                        ? 'bg-orange-600'
                                        : 'bg-red-600'
                                    }`}
                                  >
                                    {isDelivered ? '✓' : stop.sequence_order}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="truncate text-xs font-extrabold text-slate-900">
                                        {stop.devotee_name}
                                      </span>
                                      <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${stopBadgeClass(
                                          stop.status
                                        )}`}
                                      >
                                        {stopLabel(stop.status)}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 truncate text-[11px] text-slate-600">
                                      {stop.address}
                                    </p>
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-semibold text-slate-500">
                                      <span>{stop.parcel_details}</span>
                                      {stop.distance_from_prev_m > 0 && !isDelivered && (
                                        <span className="text-blue-700">
                                          · {formatKm(stop.distance_from_prev_m)} (
                                          {formatDuration(stop.duration_from_prev_s)})
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Manual Reorder & Quick Select */}
                                <div className="flex shrink-0 items-center gap-1">
                                  {!isDelivered && activeIdx !== -1 && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={activeIdx === 0 || busyAction === 'reorder'}
                                        onClick={() => handleMoveStop(stop.id, -1)}
                                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-25"
                                        title="Move Earlier"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          activeIdx === activeStopsList.length - 1 ||
                                          busyAction === 'reorder'
                                        }
                                        onClick={() => handleMoveStop(stop.id, 1)}
                                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-25"
                                        title="Move Later"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                    </>
                                  )}
                                  {!isDelivered &&
                                    !isCurrent &&
                                    session.status === 'active' && (
                                      <button
                                        type="button"
                                        onClick={() => handleSelectCurrentStop(stop)}
                                        className="rounded-lg bg-blue-100 px-2 py-1 text-[10px] font-bold text-blue-800 hover:bg-blue-200"
                                        title="Deliver to this devotee next"
                                      >
                                        Next
                                      </button>
                                    )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DEVOTEE MANAGEMENT */}
          {activeTab === 'devotees' && (
            <div className="space-y-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Devotee &amp; Parcel Stops ({stops.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Add, edit, delete, bulk import, or adjust exact map coordinates for each devotee.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={devoteeSearch}
                    onChange={(e) => setDevoteeSearch(e.target.value)}
                    placeholder="Filter devotees..."
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setBulkModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Bulk Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingStop(null);
                      setStopModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Devotee
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredManagementStops.map((stop) => (
                  <div
                    key={stop.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 p-4 hover:border-slate-300"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-400">
                              #{stop.sequence_order}
                            </span>
                            <h3 className="text-sm font-extrabold text-slate-900">
                              {stop.devotee_name}
                            </h3>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${stopBadgeClass(
                                stop.status
                              )}`}
                            >
                              {stopLabel(stop.status)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs font-semibold text-slate-600">
                            {stop.phone}
                          </div>
                        </div>

                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            Number.isFinite(Number(stop.latitude))
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {Number.isFinite(Number(stop.latitude))
                            ? 'Pinned'
                            : 'Needs Map Pin'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600">{stop.address}</p>
                      <div className="text-xs font-medium text-indigo-700">
                        {stop.parcel_details} · {stop.parcel_count || 1} parcel(s)
                      </div>
                      {stop.special_instructions && (
                        <div className="text-[11px] text-amber-800">
                          Instructions: {stop.special_instructions}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStop(stop);
                          setStopModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit / Map Pin
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === `del-${stop.id}`}
                        onClick={() => handleDeleteStop(stop)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: DELIVERY HISTORY */}
          {activeTab === 'history' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Delivery Status &amp; History
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'all', label: `All (${stops.length})` },
                      { id: 'delivered', label: `Completed (${deliveredStopsList.length})` },
                      { id: 'pending', label: `Pending (${activeStopsList.length})` },
                      { id: 'skipped', label: `Skipped (${skippedStopsList.length})` },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => selectHistoryFilter(f.id)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          historyFilter === f.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                        <th className="py-2.5 pr-3">Seq</th>
                        <th className="py-2.5 pr-3">Devotee</th>
                        <th className="py-2.5 pr-3">Delivery Address</th>
                        <th className="py-2.5 pr-3">Status</th>
                        <th className="py-2.5 pr-3">Date &amp; Time</th>
                        <th className="py-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHistoryStops.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-3 font-mono font-bold text-slate-600">
                            #{s.sequence_order}
                          </td>
                          <td className="py-3 pr-3">
                            <div className="font-bold text-slate-900">{s.devotee_name}</div>
                            <div className="text-[11px] text-slate-500">{s.parcel_details}</div>
                          </td>
                          <td className="max-w-[220px] py-3 pr-3 text-slate-600">
                            {s.address}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${stopBadgeClass(
                                s.status
                              )}`}
                            >
                              {stopLabel(s.status)}
                            </span>
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap text-slate-600">
                            {s.delivered_at
                              ? formatDateTime(s.delivered_at)
                              : s.skipped_at
                              ? formatDateTime(s.skipped_at)
                              : 'Pending'}
                          </td>
                          <td className="py-3 text-slate-500">
                            {s.delivery_notes || s.special_instructions || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80 lg:col-span-4">
                <h3 className="mb-3 text-sm font-extrabold text-slate-900">
                  Live Activity Log
                </h3>
                {historyLogs.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    Activity events appear as deliveries progress.
                  </p>
                ) : (
                  <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
                    {historyLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {log.devotee_name}
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600 ring-1 ring-slate-200">
                            {log.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">{log.address}</p>
                        {log.notes && (
                          <p className="mt-1 text-[11px] text-slate-700">{log.notes}</p>
                        )}
                        <div className="mt-1 text-[10px] text-slate-400">
                          {formatDateTime(log.event_at)} · {log.actor_name}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: ROUTE BREAKDOWN */}
          {activeTab === 'analytics' && (
            <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Leg-by-Leg Road Distance &amp; Time Breakdown
                  </h2>
                  <p className="text-xs text-slate-500">
                    Routing Engine: <strong className="uppercase">{session.routing_provider}</strong> · Algorithm:{' '}
                    <strong>{session.optimization_algorithm}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Route CSV
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 pr-3">Order</th>
                      <th className="py-2.5 pr-3">Devotee</th>
                      <th className="py-2.5 pr-3">Parcel</th>
                      <th className="py-2.5 pr-3">Leg Distance</th>
                      <th className="py-2.5 pr-3">Travel Time</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stops.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold">#{s.sequence_order}</td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">
                          {s.devotee_name}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {s.parcel_details} ({s.parcel_count || 1})
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-blue-700">
                          {formatKm(s.distance_from_prev_m)}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {formatDuration(s.duration_from_prev_s)}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${stopBadgeClass(
                              s.status
                            )}`}
                          >
                            {stopLabel(s.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
        </>
      )}

      {/* Confirm Delivery Modal (Prevents accidental duplicate confirmation) */}
      {confirmDeliverStop && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Confirm Parcel Delivery
                </h3>
                <p className="text-xs text-slate-500">
                  {confirmDeliverStop.devotee_name} · {confirmDeliverStop.parcel_details}
                </p>
              </div>
            </div>

            <div className="mt-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Delivery Notes (Optional)
                </span>
                <textarea
                  rows={2}
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="e.g. Handed over personally to devotee at main gate"
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </label>
              <p className="mt-2 text-[11px] text-slate-500">
                Confirming will mark this parcel delivered and automatically recalculate the shortest remaining route.
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeliverStop(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction === 'deliver'}
                onClick={handleConfirmDeliver}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busyAction === 'deliver' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm &amp; Next Stop
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Skip Modal */}
      {confirmSkipStop && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <h3 className="text-base font-extrabold text-slate-900">
              Skip {confirmSkipStop.devotee_name} Temporarily?
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              The marker will turn orange and the route will recalculate for the remaining devotees.
            </p>
            <input
              type="text"
              value={skipReason}
              onChange={(e) => setSkipReason(e.target.value)}
              placeholder="Reason (e.g. Devotee not at home, deliver later)"
              className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-orange-500 focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSkipStop(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction === 'skip'}
                onClick={handleConfirmSkip}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {busyAction === 'skip' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Skip &amp; Recalculate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Session Modal */}
      {newSessionModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateSession({ title: newSessionTitle.trim(), seedSample: false });
            }}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-200"
          >
            <h3 className="text-base font-extrabold text-slate-900">
              Create New Delivery Session
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Give this delivery trip a name (e.g. Sunday Prasadam Distribution).
            </p>
            <input
              type="text"
              value={newSessionTitle}
              onChange={(e) => setNewSessionTitle(e.target.value)}
              placeholder="e.g. Durgapur Morning Prasadam Route"
              className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewSessionModal(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction === 'create-session'}
                className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                Create Session
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Devotee Stop Modal */}
      <DevoteeStopModal
        open={stopModalOpen}
        initialStop={editingStop}
        onClose={() => {
          setStopModalOpen(false);
          setEditingStop(null);
        }}
        onSave={handleSaveStop}
      />

      {/* Bulk Add / Import Modal */}
      <BulkAddModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        onBulkAdd={handleBulkAddStops}
      />
    </div>
  );
}
