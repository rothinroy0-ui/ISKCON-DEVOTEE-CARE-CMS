import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Cake,
  Heart,
  Package,
  ArchiveX,
  ClipboardCheck,
  ClipboardList,
  Recycle,
  Wand2,
  BarChart3,
  ShieldCheck,
  LogOut,
  FolderKanban,
  Database,
  Megaphone,
  MessageSquareText,
  Sparkles,
  Phone,
  PhoneCall,
  CopyCheck,
  History,
  Volume2,
  VolumeX,
  Search,
  X,
  ChevronRight,
  Home,
  ListChecks,
  Landmark,
  Layers,
  User as UserIcon,
  Navigation,
} from 'lucide-react';
import { apiRequest } from '../api';
import { hasPermission, hasAnyParcelPermission } from '../utils/permissions';
import { playWelcomeAudio, stopWelcomeAudio } from '../utils/welcomeAudio';
import { useToast } from './Toast';

export default function Layout({
  user,
  onUpdateUser,
  activePage,
  onNavigate,
  onLogout,
  marquee,
  t,
  children,
}) {
  const toast = useToast();
  const isAdmin = user?.role === 'admin';
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: '', email: '', phone: '' });
  const [profileSaving, setProfileSaving] = useState(false);

  const openProfile = () => {
    setProfileForm({
      name: user?.name || '',
      email: user?.email || '',
      phone: user?.phone || '',
    });
    setProfileOpen(true);
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;
    setProfileSaving(true);
    try {
      const res = await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(profileForm),
      });
      if (res?.user && onUpdateUser) onUpdateUser(res.user);
      toast.success('Profile & Mobile number updated!');
      setProfileOpen(false);
    } catch (err) {
      toast.error(err.message || 'Failed to update profile');
    } finally {
      setProfileSaving(false);
    }
  };
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalOpen, setGlobalOpen] = useState(false);
  const [devoteePool, setDevoteePool] = useState([]);
  const [poolLoaded, setPoolLoaded] = useState(false);
  const searchRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setGlobalOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const ensureDevoteePool = () => {
    if (poolLoaded || !hasPermission(user, 'devotees')) return;
    setPoolLoaded(true);
    apiRequest('/api/devotees', { cache: true })
      .then((res) => setDevoteePool(res.devotees || []))
      .catch(() => {});
  };

  const handleToggleWelcomeAudio = () => {
    if (audioPlaying) {
      stopWelcomeAudio();
      setAudioPlaying(false);
      return;
    }
    playWelcomeAudio(user?.name, {
      onStart: () => setAudioPlaying(true),
      onEnd: () => setAudioPlaying(false),
    });
  };

  const directoryItems = [
    { id: 'devotees', label: t.navDevotees, icon: Users, perm: 'devotees' },
    { id: 'birthdays', label: t.navBirthdays, icon: Cake, perm: 'birthdays' },
    { id: 'anniversaries', label: t.navAnniversaries, icon: Heart, perm: 'anniversaries' },
    { id: 'removals', label: t.navRemovals, icon: ArchiveX, perm: 'removals' },
    { id: 'applications', label: t.navApplications, icon: ClipboardCheck, perm: 'applications' },
  ].filter((item) => hasPermission(user, item.perm));

  const parcelItems = hasAnyParcelPermission(user)
    ? [
        { id: 'parcels', label: 'Parcel Care', icon: Package, perm: 'parcels' },
        ...(hasPermission(user, 'parcels_lots')
          ? [{ id: 'parcel-lots', label: 'Lot Management', icon: Layers, perm: 'parcels_lots' }]
          : []),
      ]
    : [];

  const dataItems = [
    { id: 'recycle-bin', label: t.navRecycleBin, icon: Recycle, perm: 'recycle_bin' },
    { id: 'bulk-fix', label: t.navBulkFix, icon: Wand2, perm: 'bulk_fix' },
    { id: 'duplicate-finder', label: t.navDuplicateFinder || 'Duplicate Devotee Finder', icon: CopyCheck, perm: 'duplicate_finder' },
    { id: 'insights', label: t.navInsights, icon: BarChart3, perm: 'insights' },
    { id: 'recent-activity', label: t.navRecentActivity || 'Recent Activity Log', icon: History, perm: 'recent_activity' },
    { id: 'marquee', label: t.navMarquee, icon: Megaphone, perm: 'marquee' },
    { id: 'devotee-greetings', label: t.navMessengerTool || 'Messenger Tool', icon: MessageSquareText, perm: 'devotee_greetings' },
  ].filter((item) => hasPermission(user, item.perm));

  const callingItems = [
    { id: 'calling-care', label: 'Calling Seva', icon: PhoneCall, perm: 'calling_access' },
    { id: 'calling-devotee', label: 'Sambandha Seva', icon: Phone, perm: 'devotee_calling' },
    { id: 'calling-parcel', label: 'Parcel Seva', icon: PhoneCall, perm: 'parcel_calling' },
    { id: 'calling-parcel-pre', label: 'Prasadam Prasthana Seva', icon: PhoneCall, perm: 'parcel_calling_pre' },
    { id: 'calling-parcel-post', label: 'Prasadam Prapti Seva', icon: PhoneCall, perm: 'parcel_calling_post' },
  ].filter((item) => hasPermission(user, item.perm));

  const canTempleDevotees = user?.role === 'admin';

  const standaloneItems = [
    { id: 'dashboard', label: t.navDashboard || 'Dashboard', icon: LayoutDashboard, perm: 'dashboard' },
    { id: 'smart-delivery', label: 'Smart Delivery', icon: Navigation, perm: 'smart_delivery' },
    { id: 'seva-requests', label: t.navSevaRequests || 'My Seva', icon: ListChecks, perm: 'seva_view' },
    { id: 'reports', label: t.navReports || 'Reports', icon: BarChart3, perm: 'reports' },
    { id: 'seva-management', label: t.navSevaManagement || 'Seva Care', icon: ClipboardList, perm: 'seva_manage' },
    { id: 'users', label: 'User Care', icon: ShieldCheck, perm: 'users' },
    ...(canTempleDevotees
      ? [{ id: 'temple-devotees', label: 'Temple Devotees', icon: Landmark, perm: 'temple_devotees' }]
      : []),
  ].filter((item) => item.id === 'temple-devotees' || hasPermission(user, item.perm));

  const allAllowedItems = [
    ...standaloneItems,
    ...directoryItems,
    ...parcelItems,
    ...dataItems,
    ...callingItems,
  ];

  const topMenuButtons = [
    hasPermission(user, 'dashboard') && {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      matchIds: ['dashboard'],
      activeCls: 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white shadow-sm ring-indigo-600',
      idleCls: 'bg-indigo-50/90 text-indigo-700 ring-indigo-200 hover:bg-indigo-100',
    },
    hasPermission(user, 'seva_view') && {
      id: 'seva-requests',
      label: 'My Seva',
      icon: ListChecks,
      matchIds: ['seva-requests'],
      activeCls: 'bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm ring-violet-600',
      idleCls: 'bg-violet-50/90 text-violet-700 ring-violet-200 hover:bg-violet-100',
    },
    directoryItems.length > 0 && {
      id: 'devotee-care',
      label: 'Devotee Care',
      icon: FolderKanban,
      matchIds: ['devotee-care', ...directoryItems.map((i) => i.id)],
      activeCls: 'bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-sm ring-rose-600',
      idleCls: 'bg-rose-50/90 text-rose-700 ring-rose-200 hover:bg-rose-100',
    },
    parcelItems.length > 0 && {
      id: 'parcels',
      label: 'Parcel Care',
      icon: Package,
      matchIds: ['parcels'],
      activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm ring-emerald-600',
      idleCls: 'bg-emerald-50/90 text-emerald-700 ring-emerald-200 hover:bg-emerald-100',
    },
    (hasPermission(user, 'smart_delivery') ||
      hasAnyParcelPermission(user) ||
      hasPermission(user, 'devotees') ||
      hasPermission(user, 'seva_view')) && {
      id: 'smart-delivery',
      label: 'Smart Delivery',
      icon: Navigation,
      matchIds: ['smart-delivery'],
      activeCls: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm ring-blue-600',
      idleCls: 'bg-blue-50/90 text-blue-700 ring-blue-200 hover:bg-blue-100',
    },
    callingItems.length > 0 && {
      id: 'calling-care',
      label: 'Calling Seva',
      icon: PhoneCall,
      matchIds: ['calling-care', 'calling-parcel-pre', 'calling-parcel-post', ...callingItems.map((i) => i.id)],
      activeCls: 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-sm ring-sky-600',
      idleCls: 'bg-sky-50/90 text-sky-700 ring-sky-200 hover:bg-sky-100',
    },
    hasPermission(user, 'reports') && {
      id: 'reports',
      label: 'Reports',
      icon: BarChart3,
      matchIds: ['reports'],
      activeCls: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm ring-amber-500',
      idleCls: 'bg-amber-50/90 text-amber-800 ring-amber-200 hover:bg-amber-100',
    },
    hasPermission(user, 'seva_manage') && {
      id: 'seva-management',
      label: 'Seva Care',
      icon: ClipboardList,
      matchIds: ['seva-management'],
      activeCls: 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-sm ring-purple-600',
      idleCls: 'bg-purple-50/90 text-purple-700 ring-purple-200 hover:bg-purple-100',
    },
    dataItems.length > 0 && {
      id: 'data-care',
      label: 'Data Care',
      icon: Database,
      matchIds: ['data-care', ...dataItems.map((i) => i.id)],
      activeCls: 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-sm ring-teal-600',
      idleCls: 'bg-teal-50/90 text-teal-700 ring-teal-200 hover:bg-teal-100',
    },
    hasPermission(user, 'users') && {
      id: 'users',
      label: 'User Care',
      icon: ShieldCheck,
      matchIds: ['users'],
      activeCls: 'bg-gradient-to-r from-fuchsia-600 to-pink-600 text-white shadow-sm ring-fuchsia-600',
      idleCls: 'bg-fuchsia-50/90 text-fuchsia-700 ring-fuchsia-200 hover:bg-fuchsia-100',
    },
    canTempleDevotees && {
      id: 'temple-devotees',
      label: 'Temple Devotees',
      icon: Landmark,
      matchIds: ['temple-devotees'],
      activeCls: 'bg-gradient-to-r from-amber-600 to-rose-600 text-white shadow-sm ring-amber-600',
      idleCls: 'bg-amber-50/90 text-amber-800 ring-amber-200 hover:bg-amber-100',
    },
  ].filter(Boolean);

  const breadcrumbSection = useMemo(() => {
    if (directoryItems.some((i) => i.id === activePage)) return 'Devotee Care';
    if (dataItems.some((i) => i.id === activePage)) return 'Data Care';
    if (
      callingItems.some((i) => i.id === activePage) ||
      activePage === 'calling-parcel-pre' ||
      activePage === 'calling-parcel-post'
    ) {
      return 'Calling Seva';
    }
    return null;
  }, [activePage, directoryItems, dataItems, callingItems]);

  const currentPageLabel =
    allAllowedItems.find((i) => i.id === activePage)?.label ||
    (activePage === 'devotee-care'
      ? 'Devotee Care'
      : activePage === 'calling-care'
      ? 'Calling Seva'
      : activePage === 'data-care'
      ? 'Data Care'
      : '');

  const globalResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return { pages: [], devotees: [] };
    const pages = allAllowedItems
      .filter((item) => item.label.toLowerCase().includes(q))
      .slice(0, 5);
    const devotees = devoteePool
      .filter((d) =>
        [
          d.full_name,
          d.initiated_name,
          d.devotee_id,
          d.contact_no,
          d.whatsapp_no,
          d.town_city,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 6);
    return { pages, devotees };
  }, [globalQuery, allAllowedItems, devoteePool]);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar: Welcome, Audio, Search, User Info */}
      <div className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur-md">
        <div className="border-b border-amber-200/70 bg-gradient-to-r from-amber-50 via-orange-50/70 to-indigo-50 px-3 py-2 sm:px-6">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-amber-900">
                Hare Krishna, {user?.name || 'Devotee'}!
              </span>
              <span className="hidden text-amber-700 sm:inline">
                ISKCON Radhapur Devotee Care
              </span>
              <button
                type="button"
                onClick={handleToggleWelcomeAudio}
                title={audioPlaying ? 'Stop Hare Krishna audio' : 'Play Hare Krishna welcome audio'}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 transition ${
                  audioPlaying
                    ? 'bg-amber-600 text-white ring-amber-600'
                    : 'bg-white text-amber-800 ring-amber-300 hover:bg-amber-100'
                }`}
              >
                {audioPlaying ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                <span>{audioPlaying ? 'Stop' : 'Audio'}</span>
              </button>
            </div>

            <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
              {/* Global Search */}
              <div className="relative w-44 sm:w-64" ref={searchRef}>
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={globalQuery}
                  onFocus={() => {
                    ensureDevoteePool();
                    setGlobalOpen(true);
                  }}
                  onChange={(e) => {
                    ensureDevoteePool();
                    setGlobalQuery(e.target.value);
                    setGlobalOpen(true);
                  }}
                  placeholder="Search..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-7 pl-8 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
                {globalQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                {globalOpen && globalQuery.trim() && (
                  <div className="absolute right-0 z-50 mt-1.5 max-h-80 w-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                    {globalResults.pages.length === 0 && globalResults.devotees.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-slate-500">
                        No matching tabs or devotees found.
                      </p>
                    ) : (
                      <>
                        {globalResults.pages.length > 0 && (
                          <div className="mb-1.5">
                            <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Pages
                            </p>
                            {globalResults.pages.map((p) => {
                              const Icon = p.icon;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    setGlobalOpen(false);
                                    setGlobalQuery('');
                                    onNavigate(p.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                                >
                                  <Icon className="h-3.5 w-3.5 text-indigo-500" />
                                  <span>{p.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {globalResults.devotees.length > 0 && (
                          <div>
                            <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Devotees
                            </p>
                            {globalResults.devotees.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => {
                                  setGlobalOpen(false);
                                  setGlobalQuery('');
                                  onNavigate('devotees');
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-slate-50"
                              >
                                <span className="truncate font-semibold text-slate-800">
                                  {d.full_name}
                                  {d.initiated_name ? ` (${d.initiated_name})` : ''}
                                </span>
                                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                                  {d.contact_no || d.devotee_id}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={openProfile}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-indigo-300 hover:bg-indigo-50/60"
                title={isAdmin ? 'Edit Profile & Mobile Number' : 'View Profile (Read-Only)'}
              >
                <UserIcon className="h-3.5 w-3.5 text-indigo-600" />
                <span className="max-w-[110px] truncate">{user?.name}</span>
                {user?.phone ? (
                  <span className="hidden rounded-full bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 sm:inline">
                    {user.phone}
                  </span>
                ) : isAdmin ? (
                  <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                    + Mobile
                  </span>
                ) : null}
              </button>

              {user?.role && (
                <span className="hidden rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold uppercase text-indigo-700 ring-1 ring-indigo-200 sm:inline-flex">
                  {user.role}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Colorful Top Navigation Menu Bar (Mobile + Desktop friendly, no hover needed) */}
        <nav
          aria-label="Main Navigation"
          className="mx-auto flex max-w-[1600px] items-center gap-2 overflow-x-auto px-3 py-2.5 sm:flex-wrap sm:px-6"
        >
          {topMenuButtons.map((btn) => {
            const Icon = btn.icon;
            const active = btn.matchIds.includes(activePage);
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => onNavigate(btn.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold ring-1 transition active:scale-95 ${
                  active ? btn.activeCls : btn.idleCls
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{btn.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onLogout}
            className="ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-600 hover:text-white active:scale-95"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Logout</span>
          </button>
        </nav>
      </div>

      {/* Main Content */}
      <main className="relative mx-auto max-w-[1600px] px-4 py-5 sm:px-6">
        {marquee?.enabled && marquee?.text?.trim() && (
          <div className="mb-4 overflow-hidden rounded-xl border border-amber-200/70 bg-gradient-to-r from-amber-50 via-rose-50 to-amber-50 px-4 py-1.5">
            <div className="marquee-content inline-block whitespace-nowrap text-xs font-semibold text-rose-800">
              {marquee.text}
            </div>
          </div>
        )}

        <div className="relative z-10 [&_.bg-white]:bg-white/90">
          {/* Breadcrumb */}
          {activePage !== 'dashboard' && (
            <nav
              aria-label="Breadcrumb"
              className="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500"
            >
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-slate-600 hover:bg-slate-200/60 hover:text-indigo-700"
              >
                <Home className="h-3.5 w-3.5" />
                <span>Home</span>
              </button>
              {breadcrumbSection && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  <span className="text-slate-500">{breadcrumbSection}</span>
                </>
              )}
              {currentPageLabel && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  <span className="font-semibold text-indigo-700">
                    {currentPageLabel}
                  </span>
                </>
              )}
            </nav>
          )}

          {children}
        </div>
      </main>

      {profileOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">My Profile</h3>
                  {!isAdmin && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600 ring-1 ring-slate-200">
                      Read-Only
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  @{user?.username} ·{' '}
                  {isAdmin
                    ? 'Update your mobile number for WhatsApp Seva alerts'
                    : 'View your profile information'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProfileOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!isAdmin && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs font-medium text-amber-900">
                Profile editing is restricted to Admin only. Contact an Administrator if any detail needs correction.
              </div>
            )}

            <form onSubmit={saveProfile} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  required={isAdmin}
                  readOnly={!isAdmin}
                  disabled={!isAdmin}
                  type="text"
                  value={profileForm.name}
                  onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                  className={`w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none ${
                    isAdmin
                      ? 'focus:border-indigo-500'
                      : 'cursor-not-allowed bg-slate-50 text-slate-600'
                  }`}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mobile / WhatsApp Number
                  </label>
                  <input
                    type="tel"
                    readOnly={!isAdmin}
                    disabled={!isAdmin}
                    placeholder={isAdmin ? 'e.g. 9876543210' : '—'}
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                    className={`w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none ${
                      isAdmin
                        ? 'focus:border-indigo-500'
                        : 'cursor-not-allowed bg-slate-50 text-slate-600'
                    }`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                  <input
                    type="email"
                    readOnly={!isAdmin}
                    disabled={!isAdmin}
                    placeholder={isAdmin ? '' : '—'}
                    value={profileForm.email}
                    onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))}
                    className={`w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none ${
                      isAdmin
                        ? 'focus:border-indigo-500'
                        : 'cursor-not-allowed bg-slate-50 text-slate-600'
                    }`}
                  />
                </div>
              </div>

              {user?.devoteeProfile && (
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Devotee Directory Profile
                    </span>
                    {user.devoteeProfile.devotee_id && (
                      <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                        {user.devoteeProfile.devotee_id}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-0.5 block text-[11px] font-semibold text-slate-600">
                        Date of Birth
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={user.devoteeProfile.dob || '—'}
                        className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[11px] font-semibold text-slate-600">
                        Anniversary Date
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={user.devoteeProfile.anniversary_date || '—'}
                        className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[11px] font-semibold text-slate-600">
                        City
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={user.devoteeProfile.town_city || '—'}
                        className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[11px] font-semibold text-slate-600">
                        Initiated Name
                      </label>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={user.devoteeProfile.initiated_name || '—'}
                        className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[11px] font-semibold text-slate-600">
                      Complete Address
                    </label>
                    <input
                      type="text"
                      readOnly
                      disabled
                      value={user.devoteeProfile.full_address || '—'}
                      className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProfileOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {isAdmin ? 'Cancel' : 'Close'}
                </button>
                {isAdmin && (
                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {profileSaving ? 'Saving...' : 'Save Profile'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
