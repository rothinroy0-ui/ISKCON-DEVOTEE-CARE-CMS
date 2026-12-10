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
  Menu as MenuIcon,
  BookOpen,
} from 'lucide-react';
import { apiRequest } from '../api';
import { hasPermission, hasAnyParcelPermission } from '../utils/permissions';
import {
  playWelcomeAudio,
  stopWelcomeAudio,
  getEnglishVoices,
  getStoredVoiceId,
  setStoredVoiceId,
  pickVoice,
  voiceId,
} from '../utils/welcomeAudio';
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
  const [voices, setVoices] = useState([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState('');
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalOpen, setGlobalOpen] = useState(false);
  const [globalDevotees, setGlobalDevotees] = useState([]);
  const [searchingDevotees, setSearchingDevotees] = useState(false);
  const searchRef = useRef(null);
  const searchReqRef = useRef(0);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setGlobalOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced server-side devotee search. Previously the header pulled the
  // full ~800-row directory (~1.3 MB) on first focus, which was very heavy on
  // mobile. Now only the top 8 matches for the typed query are requested.
  useEffect(() => {
    const q = globalQuery.trim();
    if (!hasPermission(user, 'devotees') || q.length < 2) {
      setGlobalDevotees([]);
      setSearchingDevotees(false);
      return undefined;
    }
    setSearchingDevotees(true);
    const reqId = searchReqRef.current + 1;
    searchReqRef.current = reqId;
    const timer = setTimeout(() => {
      apiRequest(`/api/devotees?search=${encodeURIComponent(q)}&limit=8`, { cache: true })
        .then((res) => {
          if (searchReqRef.current === reqId) setGlobalDevotees(res.devotees || []);
        })
        .catch(() => {
          if (searchReqRef.current === reqId) setGlobalDevotees([]);
        })
        .finally(() => {
          if (searchReqRef.current === reqId) setSearchingDevotees(false);
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [globalQuery, user]);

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

  // Speech voices load asynchronously on Chrome; keep the picker in sync and
  // auto-select the device's warmest English voice until the user chooses one.
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;

    const sync = () => {
      const list = getEnglishVoices();
      setVoices(list);
      const stored = getStoredVoiceId();
      if (stored && list.some((voice) => voice.id === stored)) {
        setSelectedVoiceId(stored);
        return;
      }
      const best = pickVoice();
      setSelectedVoiceId(best ? voiceId(best) : '');
    };

    sync();
    const synth = window.speechSynthesis;
    synth.addEventListener?.('voiceschanged', sync);
    const retry = setTimeout(sync, 700);

    return () => {
      clearTimeout(retry);
      synth.removeEventListener?.('voiceschanged', sync);
    };
  }, []);

  const handleVoiceChange = (id) => {
    setSelectedVoiceId(id);
    setStoredVoiceId(id);
    if (audioPlaying) {
      stopWelcomeAudio();
      setAudioPlaying(false);
    }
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
    { id: 'calling-devotee', label: 'Address Correction Seva', icon: Phone, perm: 'devotee_calling' },
    { id: 'calling-parcel', label: 'Parcel Seva', icon: PhoneCall, perm: 'parcel_calling' },
    { id: 'calling-parcel-pre', label: 'Prasadam Prasthana Seva', icon: PhoneCall, perm: 'parcel_calling_pre' },
    { id: 'calling-parcel-post', label: 'Prasadam Prapti Seva', icon: PhoneCall, perm: 'parcel_calling_post' },
  ].filter((item) => hasPermission(user, item.perm));

  const canTempleDevotees = user?.role === 'admin';

  const standaloneItems = [
    { id: 'dashboard', label: t.navDashboard || 'Dashboard', icon: LayoutDashboard, perm: 'dashboard' },
    { id: 'smart-delivery', label: 'Smart Delivery', icon: Navigation, perm: 'smart_delivery' },
    { id: 'seva-requests', label: t.navSevaRequests || 'My Seva', icon: ListChecks, perm: 'seva_view' },
    { id: 'gita-daan', label: 'Gita Daan', icon: BookOpen, perm: 'gita_daan' },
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
    hasPermission(user, 'gita_daan') && {
      id: 'gita-daan',
      label: 'Gita Daan',
      icon: BookOpen,
      matchIds: ['gita-daan'],
      activeCls: 'bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-sm ring-orange-600',
      idleCls: 'bg-orange-50/90 text-orange-800 ring-orange-200 hover:bg-orange-100',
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

  // Primary quick-access destinations for the mobile bottom navigation.
  const bottomNavItems = [
    hasPermission(user, 'dashboard') && {
      id: 'dashboard',
      label: 'Home',
      icon: LayoutDashboard,
      matchIds: ['dashboard'],
    },
    hasPermission(user, 'devotees') && {
      id: 'devotees',
      label: 'Devotees',
      icon: Users,
      matchIds: ['devotee-care', 'devotees'],
    },
    hasAnyParcelPermission(user) && {
      id: 'parcels',
      label: 'Parcels',
      icon: Package,
      matchIds: ['parcels', 'parcel-lots'],
    },
    (hasPermission(user, 'calling_access') ||
      hasPermission(user, 'devotee_calling') ||
      hasPermission(user, 'parcel_calling')) && {
      id: 'calling-care',
      label: 'Calling',
      icon: PhoneCall,
      matchIds: [
        'calling-care',
        'calling-devotee',
        'calling-parcel',
        'calling-parcel-pre',
        'calling-parcel-post',
        'devotee-calling',
      ],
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
    const devotees = globalDevotees.slice(0, 6);
    return { pages, devotees };
  }, [globalQuery, allAllowedItems, globalDevotees]);

  return (
    <div className="min-h-screen overflow-x-hidden bg-cream-100">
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
              <label
                title="Choose the welcome voice for this device"
                className="inline-flex max-w-[150px] items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-50"
              >
                <span className="hidden shrink-0 sm:inline">Voice</span>
                <select
                  value={selectedVoiceId}
                  onChange={(e) => handleVoiceChange(e.target.value)}
                  className="min-w-0 max-w-[112px] cursor-pointer truncate bg-transparent text-[11px] font-semibold text-amber-900 focus:outline-none sm:max-w-[128px]"
                >
                  {voices.length === 0 && <option value="">Default voice</option>}
                  {voices.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {voice.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
              {/* Global Search */}
              <div className="relative w-44 sm:w-64" ref={searchRef}>
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={globalQuery}
                  onFocus={() => setGlobalOpen(true)}
                  onChange={(e) => {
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
                    {searchingDevotees &&
                    globalResults.pages.length === 0 &&
                    globalResults.devotees.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-slate-500">
                        Searching devotees…
                      </p>
                    ) : globalResults.pages.length === 0 && globalResults.devotees.length === 0 ? (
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

        {/* Colorful top navigation bar. Hidden on phones/tablets because the
            bottom navigation + "More" sheet already cover every section; this
            keeps the mobile header compact and free of sideways scrolling. */}
        <nav
          aria-label="Main Navigation"
          className="mx-auto hidden max-w-[1600px] items-center gap-2 px-3 py-2.5 sm:px-6 lg:flex lg:flex-wrap"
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
      <main className="relative mx-auto max-w-[1600px] px-3 pt-2.5 pb-32 sm:px-6 sm:pt-3.5 sm:pb-32 lg:pb-5">
        {marquee?.enabled && marquee?.text?.trim() && (
          <div className="mb-2.5 overflow-hidden rounded-xl border border-amber-200/70 bg-gradient-to-r from-amber-50 via-rose-50 to-amber-50 px-4 py-1.5">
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

      {/* Mobile bottom navigation (quick access) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-amber-200/80 bg-white/95 shadow-[0_-4px_20px_rgba(15,23,42,0.08)] backdrop-blur-md lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto flex w-full max-w-2xl items-stretch justify-around px-1 py-2">
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            const active = item.matchIds.includes(activePage);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[86px] flex-1 touch-manipulation flex-col items-center justify-center gap-1.5 rounded-2xl px-0.5 py-2 text-[11px] font-bold transition active:scale-95 ${
                  active ? 'text-orange-600' : 'text-slate-600'
                }`}
              >
                <span
                  className={`inline-flex h-14 w-14 items-center justify-center rounded-full transition ${
                    active ? 'bg-orange-100 text-orange-600' : 'text-slate-600'
                  }`}
                >
                  <Icon className="h-8 w-8" strokeWidth={active ? 2.4 : 2} />
                </span>
                <span className="whitespace-nowrap leading-none">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex min-h-[86px] flex-1 touch-manipulation flex-col items-center justify-center gap-1.5 rounded-2xl px-0.5 py-2 text-[11px] font-bold text-slate-600 transition active:scale-95"
          >
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-full text-slate-600">
              <MenuIcon className="h-8 w-8" />
            </span>
            <span className="whitespace-nowrap leading-none">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" sheet with every section */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileMenuOpen(false)}
            className="absolute inset-0 h-full w-full bg-slate-900/50"
          />
          <div
            className="absolute inset-x-0 bottom-0 max-h-[82vh] overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange-600">
                  All Sections
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  Hare Krishna, {user?.name || 'Devotee'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-full bg-slate-100 p-2 text-slate-500"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {topMenuButtons.map((btn) => {
                const Icon = btn.icon;
                const active = btn.matchIds.includes(activePage);
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate(btn.id);
                    }}
                    className={`flex min-h-[52px] items-center gap-2 rounded-2xl px-3 py-2.5 text-left text-xs font-bold ring-1 transition active:scale-[0.98] ${
                      active ? btn.activeCls : btn.idleCls
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{btn.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onLogout();
              }}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 ring-1 ring-rose-200 active:scale-[0.99]"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      )}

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
