import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { apiRequest, getToken, invalidateApiCache, setToken } from './api';
import { translations } from './i18n';
import Layout from './components/Layout';
import PageSkeleton from './components/PageSkeleton';
import { ToastProvider } from './components/Toast';
import { ImagePreviewProvider } from './components/ImagePreviewModal';
import { ConfirmProvider } from './components/ConfirmModal';
import { hasPermission, hasAnyParcelPermission } from './utils/permissions';
import {
  parseLocationRoute,
  buildRouteUrl,
  canAccessPage,
  getFirstAccessiblePage,
} from './utils/router';
import Login from './pages/Login';
import SectionHub from './pages/SectionHub';
import {
  Users as UsersIcon,
  Cake,
  Heart,
  ArchiveX,
  ClipboardCheck,
  Phone,
  PhoneCall,
  Recycle,
  Wand2,
  CopyCheck,
  BarChart3,
  History,
  Megaphone,
  MessageSquareText,
} from 'lucide-react';

function isChunkLoadError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk')
  );
}

async function hardReloadApp() {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
      for (const r of regs) {
        if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore cache cleanup failures
  }
  window.location.reload();
}

function lazyWithRetry(importer) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (isChunkLoadError(err)) {
        try {
          const lastAt = Number(sessionStorage.getItem('cms_chunk_reload_at') || 0);
          if (Date.now() - lastAt > 15000) {
            sessionStorage.setItem('cms_chunk_reload_at', String(Date.now()));
            await hardReloadApp();
            return new Promise(() => {});
          }
        } catch {
          // ignore storage errors
        }
      }
      throw err;
    }
  });
}

const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'));
const Devotees = lazyWithRetry(() => import('./pages/Devotees'));
const Birthdays = lazyWithRetry(() => import('./pages/Birthdays'));
const Anniversaries = lazyWithRetry(() => import('./pages/Anniversaries'));
const Parcels = lazyWithRetry(() => import('./pages/Parcels'));
const ParcelLots = lazyWithRetry(() => import('./pages/ParcelLots'));
const DevoteeGreetings = lazyWithRetry(() => import('./pages/DevoteeGreetings'));
const DevoteeCalling = lazyWithRetry(() => import('./pages/DevoteeCalling'));
const Removals = lazyWithRetry(() => import('./pages/Removals'));
const Applications = lazyWithRetry(() => import('./pages/Applications'));
const MarqueeSettings = lazyWithRetry(() => import('./pages/MarqueeSettings'));
const RecycleBin = lazyWithRetry(() => import('./pages/RecycleBin'));
const BulkCorrection = lazyWithRetry(() => import('./pages/BulkCorrection'));
const DuplicateFinder = lazyWithRetry(() => import('./pages/DuplicateFinder'));
const Insights = lazyWithRetry(() => import('./pages/Insights'));
const RecentActivity = lazyWithRetry(() => import('./pages/RecentActivity'));
const Users = lazyWithRetry(() => import('./pages/Users'));
const SevaManagement = lazyWithRetry(() => import('./pages/SevaManagement'));
const SevaMy = lazyWithRetry(() => import('./pages/SevaMy'));
const CallingDevotee = lazyWithRetry(() => import('./pages/CallingDevotee'));
const CallingParcel = lazyWithRetry(() => import('./pages/CallingParcel'));
const Reports = lazyWithRetry(() => import('./pages/Reports'));
const TempleDevotees = lazyWithRetry(() => import('./pages/TempleDevotees'));
const SmartDelivery = lazyWithRetry(() => import('./pages/SmartDelivery'));
const GitaDaan = lazyWithRetry(() => import('./pages/GitaDaan'));
const PublicGitaDaan = lazyWithRetry(() => import('./pages/PublicGitaDaan'));

const PROFILE_CACHE_KEY = 'cms_portal_profile_v2';

function readCachedProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.user ? parsed.user : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(user) {
  try {
    if (user) {
      localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ user, at: Date.now() }));
    } else {
      localStorage.removeItem(PROFILE_CACHE_KEY);
    }
  } catch {
    // ignore storage errors (private mode / quota)
  }
}

function clearSupabaseAuthStorage() {
  try {
    localStorage.removeItem('iskcon_devotee_care_auth');
    localStorage.removeItem('cms_portal_user');
  } catch {
    // ignore storage errors
  }
}

class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto my-12 max-w-md rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center shadow-sm">
          <h3 className="text-base font-bold text-rose-900">
            Unable to load this page
          </h3>
          <p className="mt-1.5 text-xs text-rose-700">
            {this.state.error?.message || 'A new version may have been deployed.'}
          </p>
          <button
            type="button"
            onClick={() => hardReloadApp()}
            className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [route, setRoute] = useState(() => parseLocationRoute(window.location));
  const activePage = route.page;
  const [marquee, setMarquee] = useState({
    enabled: true,
    text: 'Hare Krishna! Welcome to ISKCON Durgapur (RADHAPUR Devotee Care) — Devotee Management System Portal.',
    behavior: 'scroll',
    speed: 'normal',
  });

  const t = translations.en;

  const navigate = useCallback(
    (page, { subTab = null, query = null, replace = false } = {}) => {
      const targetUrl = buildRouteUrl(page, { subTab, query });
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (targetUrl !== currentUrl) {
        if (replace) {
          window.history.replaceState({ page, subTab }, '', targetUrl);
        } else {
          window.history.pushState({ page, subTab }, '', targetUrl);
        }
      }
      setRoute(parseLocationRoute({ pathname: targetUrl.split('?')[0], search: targetUrl.includes('?') ? `?${targetUrl.split('?')[1]}` : '' }));
    },
    []
  );

  const handleSmartDeliveryTabChange = useCallback(
    (subTab, query, { replace = false } = {}) =>
      navigate('smart-delivery', { subTab, query, replace }),
    [navigate]
  );

  // Sync with browser Back / Forward buttons
  useEffect(() => {
    const onPopState = () => {
      setRoute(parseLocationRoute(window.location));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Normalize root / or legacy ?page= URLs cleanly on initial load without dropping deep links
  useEffect(() => {
    const parsed = parseLocationRoute(window.location);
    const sp = new URLSearchParams(window.location.search);
    const hasLegacyQuery = sp.has('page');
    if (window.location.pathname === '/' || hasLegacyQuery) {
      sp.delete('page');
      sp.delete('tab');
      const canonical = buildRouteUrl(parsed.page, {
        subTab: parsed.subTab,
        query: sp.toString() ? sp : null,
      });
      if (`${window.location.pathname}${window.location.search}` !== canonical) {
        window.history.replaceState({ page: parsed.page, subTab: parsed.subTab }, '', canonical);
      }
    }
  }, []);

  useEffect(() => {
    clearSupabaseAuthStorage();
    const handleUnauthorized = () => {
      setToken('');
      setUser(null);
    };
    window.addEventListener('cms:unauthorized', handleUnauthorized);

    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return () => window.removeEventListener('cms:unauthorized', handleUnauthorized);
    }

    // Optimistic restore: paint the shell from the last known profile, then let
    // /api/auth/me confirm it. The server still enforces the token and RLS on
    // every request, so this only speeds up the first paint — it never grants
    // access that the API would not also grant.
    const cachedProfile = readCachedProfile();
    if (cachedProfile) {
      setUser(cachedProfile);
      setCheckingAuth(false);
    }

    apiRequest('/api/auth/me')
      .then((res) => {
        if (res?.user) {
          setUser(res.user);
          writeCachedProfile(res.user);
        }
      })
      .catch((err) => {
        if (err?.status === 401 || err?.status === 403) {
          setToken('');
          writeCachedProfile(null);
          setUser(null);
        }
        // Network / server errors keep the cached profile so the app still works
        // offline; the next API call will fail closed if the token is invalid.
      })
      .finally(() => setCheckingAuth(false));

    return () => window.removeEventListener('cms:unauthorized', handleUnauthorized);
  }, []);

  // Redirect away only if the authenticated user lacks permission for the current URL
  useEffect(() => {
    if (!user) return;
    if (!canAccessPage(user, route.page)) {
      const fallback = getFirstAccessiblePage(user);
      navigate(fallback, { replace: true });
    }
  }, [user, route.page, navigate]);

  useEffect(() => {
    if (!user) return;
    apiRequest('/api/settings/marquee')
      .then((res) => {
        if (res?.marquee) setMarquee(res.marquee);
      })
      .catch(() => {});
  }, [user?.id]);

  const handleUpdateUser = useCallback((nextUser) => {
    setUser(nextUser);
    writeCachedProfile(nextUser);
  }, []);

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setToken('');
    writeCachedProfile(null);
    invalidateApiCache();
    setUser(null);
    navigate('dashboard', { replace: true });
  };

  if (activePage === 'public-gita-daan') {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <PublicGitaDaan
          isLoggedIn={Boolean(user)}
          onBackToPortal={() => navigate(user ? 'gita-daan' : 'dashboard')}
        />
      </Suspense>
    );
  }

  if (checkingAuth) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-cream-100 px-6 text-center">
        <img
          src="/logo.png"
          alt="ISKCON Devotee Care"
          width="64"
          height="64"
          className="h-16 w-16 rounded-2xl object-contain shadow-sm ring-1 ring-saffron-200"
        />
        <div>
          <p className="text-sm font-bold text-saffron-700">ISKCON Devotee Care</p>
          <p className="mt-1 text-xs text-slate-500">Loading Devotee Care…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <ToastProvider>
        <Login onLogin={(nextUser) => { setUser(nextUser); writeCachedProfile(nextUser); }} />
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <ConfirmProvider>
        <ImagePreviewProvider>
          <Layout
          user={user}
          onUpdateUser={handleUpdateUser}
          activePage={activePage}
          onNavigate={navigate}
          onLogout={handleLogout}
          marquee={marquee}
          t={t}
        >
          <PageErrorBoundary key={activePage}>
            <Suspense fallback={<PageSkeleton />}>
              {activePage === 'dashboard' && hasPermission(user, 'dashboard') && (
                <Dashboard user={user} t={t} onNavigate={navigate} />
              )}
              {['devotee-care', 'devotees', 'birthdays', 'anniversaries', 'removals', 'applications'].includes(activePage) && (
                <SectionHub
                  user={user}
                  initialTab={activePage === 'devotee-care' ? undefined : activePage}
                  onTabChange={(tabId) => navigate(tabId)}
                  items={[
                    { id: 'devotees', label: t.navDevotees || 'Devotees', icon: UsersIcon, perm: 'devotees', color: 'indigo' },
                    { id: 'birthdays', label: t.navBirthdays || 'Birthdays', icon: Cake, perm: 'birthdays', color: 'amber' },
                    { id: 'anniversaries', label: t.navAnniversaries || 'Anniversaries', icon: Heart, perm: 'anniversaries', color: 'rose' },
                    { id: 'removals', label: t.navRemovals || 'Removal History', icon: ArchiveX, perm: 'removals', color: 'orange' },
                    { id: 'applications', label: t.navApplications || 'Applications', icon: ClipboardCheck, perm: 'applications', color: 'emerald' },
                  ]}
                  renderTab={(tab) => {
                    if (tab === 'devotees') return <Devotees user={user} t={t} />;
                    if (tab === 'birthdays') return <Birthdays user={user} t={t} />;
                    if (tab === 'anniversaries') return <Anniversaries user={user} t={t} />;
                    if (tab === 'removals') return <Removals user={user} />;
                    if (tab === 'applications') return <Applications user={user} t={t} />;
                    return null;
                  }}
                />
              )}
              {activePage === 'parcels' && hasAnyParcelPermission(user) && (
                <Parcels
                  user={user}
                  initialSubTab={route.subTab}
                  onSubTabChange={(subTab, query) =>
                    navigate('parcels', { subTab, query, replace: false })
                  }
                />
              )}
              {activePage === 'parcel-lots' && hasPermission(user, 'parcels_lots') && (
                <ParcelLots user={user} />
              )}
              {activePage === 'smart-delivery' &&
                (hasPermission(user, 'smart_delivery') ||
                  hasAnyParcelPermission(user) ||
                  hasPermission(user, 'devotees') ||
                  hasPermission(user, 'seva_view')) && (
                  <SmartDelivery
                    user={user}
                    initialTab={route.subTab || 'queue'}
                    onTabChange={handleSmartDeliveryTabChange}
                  />
                )}
              {['calling-care', 'calling-devotee', 'calling-parcel', 'calling-parcel-pre', 'calling-parcel-post'].includes(activePage) && (
                <SectionHub
                  user={user}
                  title="Calling Seva"
                  initialTab={
                    activePage === 'calling-care'
                      ? undefined
                      : activePage === 'calling-parcel'
                      ? 'calling-parcel-pre'
                      : activePage
                  }
                  onTabChange={(tabId) => navigate(tabId)}
                  items={[
                    {
                      id: 'calling-devotee',
                      label: 'Address Correction Seva',
                      subtitle: 'Sambandha Seva · Address Verification',
                      quote: 'Every connection begins with care.',
                      icon: Phone,
                      perm: 'devotee_calling',
                      color: 'sky',
                    },
                    {
                      id: 'calling-parcel-pre',
                      label: 'Prasadam Prasthana Seva',
                      subtitle: 'Dispatch Confirmation',
                      quote: "Sharing Krishna's Mercy.",
                      icon: PhoneCall,
                      perm: 'parcel_calling_pre',
                      color: 'amber',
                    },
                    {
                      id: 'calling-parcel-post',
                      label: 'Prasadam Prapti Seva',
                      subtitle: 'Delivery Confirmation',
                      quote: 'Confirming the Joy of Service.',
                      icon: PhoneCall,
                      perm: 'parcel_calling_post',
                      color: 'emerald',
                    },
                  ]}
                  renderTab={(tab) => {
                    if (tab === 'calling-devotee') return <CallingDevotee user={user} t={t} />;
                    if (tab === 'calling-parcel-pre') return <CallingParcel user={user} t={t} fixedTab="Pre-Calling" />;
                    if (tab === 'calling-parcel-post') return <CallingParcel user={user} t={t} fixedTab="Post-Calling" />;
                    return null;
                  }}
                />
              )}
              {['data-care', 'recycle-bin', 'bulk-fix', 'duplicate-finder', 'insights', 'recent-activity', 'marquee', 'devotee-greetings'].includes(activePage) && (
                <SectionHub
                  user={user}
                  initialTab={activePage === 'data-care' ? undefined : activePage}
                  onTabChange={(tabId) => navigate(tabId)}
                  items={[
                    { id: 'recycle-bin', label: t.navRecycleBin || 'Recycle Bin', icon: Recycle, perm: 'recycle_bin', color: 'rose' },
                    { id: 'bulk-fix', label: t.navBulkFix || 'Bulk Correction', icon: Wand2, perm: 'bulk_fix', color: 'amber' },
                    { id: 'duplicate-finder', label: t.navDuplicateFinder || 'Duplicate Finder', icon: CopyCheck, perm: 'duplicate_finder', color: 'indigo' },
                    { id: 'insights', label: t.navInsights || 'Insights', icon: BarChart3, perm: 'insights', color: 'teal' },
                    { id: 'recent-activity', label: t.navRecentActivity || 'Recent Activity', icon: History, perm: 'recent_activity', color: 'sky' },
                    { id: 'marquee', label: t.navMarquee || 'Marquee Settings', icon: Megaphone, perm: 'marquee', color: 'purple' },
                    { id: 'devotee-greetings', label: t.navMessengerTool || 'Messenger Tool', icon: MessageSquareText, perm: 'devotee_greetings', color: 'emerald' },
                  ]}
                  renderTab={(tab) => {
                    if (tab === 'recycle-bin') return <RecycleBin user={user} />;
                    if (tab === 'bulk-fix') return <BulkCorrection />;
                    if (tab === 'duplicate-finder') return <DuplicateFinder user={user} />;
                    if (tab === 'insights') return <Insights user={user} t={t} />;
                    if (tab === 'recent-activity') return <RecentActivity user={user} />;
                    if (tab === 'marquee') return <MarqueeSettings marquee={marquee} onMarqueeUpdated={setMarquee} />;
                    if (tab === 'devotee-greetings') return <DevoteeGreetings user={user} />;
                    return null;
                  }}
                />
              )}
              {activePage === 'devotee-calling' &&
                hasPermission(user, 'devotee_calling') && (
                  <DevoteeCalling user={user} />
                )}
              {activePage === 'users' && hasPermission(user, 'users') && (
                <Users currentUser={user} t={t} />
              )}
              {activePage === 'seva-management' &&
                hasPermission(user, 'seva_manage') && (
                  <SevaManagement user={user} t={t} />
                )}
              {activePage === 'seva-requests' &&
                hasPermission(user, 'seva_view') && (
                  <SevaMy user={user} t={t} />
                )}
              {activePage === 'reports' &&
                hasPermission(user, 'reports') && (
                  <Reports user={user} t={t} />
                )}
              {activePage === 'temple-devotees' && user?.role === 'admin' && (
                <TempleDevotees user={user} />
              )}
              {activePage === 'gita-daan' && hasPermission(user, 'gita_daan') && (
                <GitaDaan user={user} />
              )}
            </Suspense>
          </PageErrorBoundary>
        </Layout>
      </ImagePreviewProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
