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
  ChevronDown,
  FolderKanban,
  Database,
  Megaphone,
  MessageSquareText,
  Truck,
  Sparkles,
  Phone,
  PhoneCall,
  CopyCheck,
  History,
  Volume2,
  VolumeX,
  Search,
  Menu,
  X,
  ChevronRight,
  Home,
  Clock,
  ListChecks,
} from 'lucide-react';
import { apiRequest } from '../api';
import { hasPermission } from '../utils/permissions';
import { playWelcomeAudio, stopWelcomeAudio } from '../utils/welcomeAudio';

function NavGroup({
  label,
  icon: GroupIcon,
  items,
  activePage,
  onNavigate,
  open,
  setOpen,
  groupRef,
}) {
  if (items.length === 0) return null;
  const activeItem = items.find((item) => item.id === activePage);

  return (
    <div className="relative" ref={groupRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition ${
          activeItem
            ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <GroupIcon
          className={`h-4 w-4 ${activeItem ? 'text-indigo-600' : 'text-slate-400'}`}
        />
        <span>
          {activeItem ? activeItem.label : label}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {items.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate(item.id);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                  active
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-indigo-600' : 'text-slate-400'}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Layout({
  user,
  activePage,
  onNavigate,
  onLogout,
  marquee,
  t,
  children,
}) {
  const [dirOpen, setDirOpen] = useState(false);
  const [parcelOpen, setParcelOpen] = useState(false);
  const [commOpen, setCommOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const sidebarOpen = hoverOpen || sidebarPinned;
  const [flyoutGroup, setFlyoutGroup] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalOpen, setGlobalOpen] = useState(false);
  const [devoteePool, setDevoteePool] = useState([]);
  const [poolLoaded, setPoolLoaded] = useState(false);
  const dirRef = useRef(null);
  const parcelRef = useRef(null);
  const commRef = useRef(null);
  const dataRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dirRef.current && !dirRef.current.contains(e.target)) {
        setDirOpen(false);
      }
      if (parcelRef.current && !parcelRef.current.contains(e.target)) {
        setParcelOpen(false);
      }
      if (commRef.current && !commRef.current.contains(e.target)) {
        setCommOpen(false);
      }
      if (dataRef.current && !dataRef.current.contains(e.target)) {
        setDataOpen(false);
      }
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

  const parcelItems = [
    { id: 'parcels', label: 'Parcel Care', icon: Package, perm: 'parcels' },
  ].filter((item) => hasPermission(user, item.perm));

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
    { id: 'calling-devotee', label: t.navDevoteeCalling || 'Devotee Calling', icon: Phone, perm: 'devotee_calling' },
    { id: 'calling-parcel', label: t.navParcelCalling || 'Parcel Calling', icon: PhoneCall, perm: 'parcel_calling' },
  ].filter((item) => hasPermission(user, item.perm));

  const standaloneItems = [
    { id: 'dashboard', label: t.navDashboard, icon: LayoutDashboard, perm: 'dashboard' },
    { id: 'users', label: t.navUsers, icon: ShieldCheck, perm: 'users' },
    { id: 'seva-management', label: t.navSevaManagement || 'Seva Care', icon: ClipboardList, perm: 'seva_manage' },
    { id: 'seva-requests', label: t.navSevaRequests || 'My Seva', icon: ListChecks, perm: 'seva_view' },
  ].filter((item) => hasPermission(user, item.perm));

  const standalone = (id) => standaloneItems.find((item) => item.id === id);

  const allAllowedItems = [
    ...standaloneItems,
    ...directoryItems,
    ...parcelItems,
    ...dataItems,
    ...callingItems,
  ];

  const breadcrumbSection = useMemo(() => {
    if (directoryItems.some((i) => i.id === activePage)) return 'Devotee Care';
    if (dataItems.some((i) => i.id === activePage)) return 'Data Management';
    return null;
  }, [activePage, directoryItems, dataItems]);

  const currentPageLabel =
    allAllowedItems.find((i) => i.id === activePage)?.label || '';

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

  const renderNavItem = (item) => {
    const Icon = item.icon;
    const active = activePage === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setDirOpen(false);
          setParcelOpen(false);
          setCommOpen(false);
          setDataOpen(false);
          onNavigate(item.id);
        }}
        className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition ${
          active
            ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <Icon className={`h-4 w-4 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
        <span>{item.label}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Collapsible icon sidebar (Supabase-style) */}
      <aside
        onMouseEnter={() => setHoverOpen(true)}
        onMouseLeave={() => {
          setHoverOpen(false);
          setFlyoutGroup(null);
        }}
        className={`fixed inset-y-0 left-0 z-50 hidden w-16 flex-col border-r border-slate-200 bg-white/95 backdrop-blur-md transition-all duration-200 md:flex ${
          sidebarOpen ? 'w-64 shadow-2xl' : 'w-16'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setSidebarPinned((v) => !v);
            onNavigate('dashboard');
          }}
          title={sidebarPinned ? 'Unpin sidebar' : 'Pin sidebar open'}
          className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 px-4 text-left"
        >
          <LayoutDashboard className="h-5 w-5 shrink-0 text-indigo-600" />
          <span
            className={`truncate text-sm font-bold text-slate-900 transition-opacity ${
              sidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {t.appName || 'ISKCON CMS'}
          </span>
        </button>

        {/* Global search */}
        <div className="relative px-2 py-2">
          {sidebarOpen ? (
            <div className="relative" ref={searchRef}>
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
                placeholder="Search devotees or tabs..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-1.5 pr-8 pl-9 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              {globalQuery && (
                <button
                  type="button"
                  onClick={() => setGlobalQuery('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {globalOpen && globalQuery.trim() && (
                <div className="absolute left-0 right-0 z-50 mt-1.5 max-h-80 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                  {globalResults.pages.length === 0 && globalResults.devotees.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-slate-500">No matching tabs or devotees found.</p>
                  ) : (
                    <>
                      {globalResults.pages.length > 0 && (
                        <div className="mb-1.5">
                          <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Pages</p>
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
                                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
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
                          <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Devotees</p>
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
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-800">
                                  {d.full_name}
                                  {d.initiated_name ? ` (${d.initiated_name})` : ''}
                                </div>
                                <div className="truncate text-[11px] text-slate-500">
                                  {d.devotee_id} · {d.contact_no || d.whatsapp_no || '—'}
                                </div>
                              </div>
                              <span className="shrink-0 text-[10px] font-semibold text-indigo-600">Open</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarPinned(true)}
              title="Search"
              className="group relative flex w-full items-center justify-center rounded-xl px-3 py-2.5 text-slate-600 transition hover:bg-slate-100"
            >
              <Search className="h-5 w-5 text-slate-400 group-hover:text-slate-700" />
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                Search
              </span>
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {standalone('dashboard') && (() => {
            const item = standalone('dashboard');
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFlyoutGroup(null);
                  onNavigate(item.id);
                }}
                title={sidebarOpen ? undefined : item.label}
                className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                } ${sidebarOpen ? 'gap-3' : 'justify-center'}`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-700'}`} />
                <span className={`truncate transition-all ${sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>{item.label}</span>
                {!sidebarOpen && (
                  <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })()}

          {[
            { key: 'directory', label: 'Devotee Care', icon: FolderKanban, items: directoryItems, open: dirOpen, setOpen: setDirOpen, ref: dirRef },
            { key: 'parcel', label: 'Parcel Care', icon: Package, items: parcelItems, open: parcelOpen, setOpen: setParcelOpen, ref: parcelRef },
            { key: 'calling', label: t.navCallingManagement || 'Calling Care', icon: PhoneCall, items: callingItems, open: commOpen, setOpen: setCommOpen, ref: commRef },
          ]
            .filter((g) => g.items.length > 0)
            .map((group) => {
              const GroupIcon = group.icon;
              const activeItem = group.items.find((i) => i.id === activePage);
              const isSingle = group.items.length === 1;
              const isFlyout = !isSingle && flyoutGroup === group.key && !sidebarOpen;
              return (
                <div key={group.key} className="relative" ref={group.ref}>
                  <button
                    type="button"
                    onClick={() => {
                      if (isSingle) {
                        setFlyoutGroup(null);
                        onNavigate(group.items[0].id);
                        return;
                      }
                      if (sidebarOpen) group.setOpen((prev) => !prev);
                      else setFlyoutGroup((prev) => (prev === group.key ? null : group.key));
                    }}
                    title={sidebarOpen ? undefined : group.label}
                    className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                      activeItem ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    } ${sidebarOpen ? 'gap-3' : 'justify-center'}`}
                  >
                    <GroupIcon className={`h-5 w-5 shrink-0 ${activeItem ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-700'}`} />
                    <span className={`flex-1 truncate text-left transition-all ${sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>
                      {sidebarOpen ? (activeItem ? activeItem.label : group.label) : ''}
                    </span>
                    {sidebarOpen && !isSingle && <ChevronDown className={`h-3.5 w-3.5 transition-transform ${group.open ? 'rotate-180' : ''}`} />}
                    {!sidebarOpen && (
                      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                        {group.label}
                      </span>
                    )}
                  </button>
                  {sidebarOpen && group.open && (
                    <div className="ml-2 mt-1 space-y-1 border-l border-slate-200 pl-2">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = activePage === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => { group.setOpen(false); onNavigate(item.id); }}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                          >
                            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {isFlyout && (
                    <div className="absolute left-full top-0 z-50 ml-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = activePage === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => { setFlyoutGroup(null); onNavigate(item.id); }}
                            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100'}`}
                          >
                            <Icon className={`h-4 w-4 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

          {standalone('seva-management') && (() => {
            const item = standalone('seva-management');
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setFlyoutGroup(null); onNavigate(item.id); }}
                title={sidebarOpen ? undefined : item.label}
                className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'} ${sidebarOpen ? 'gap-3' : 'justify-center'}`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-700'}`} />
                <span className={`truncate transition-all ${sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>{item.label}</span>
                {!sidebarOpen && (
                  <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })()}

          {standalone('seva-requests') && (() => {
            const item = standalone('seva-requests');
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setFlyoutGroup(null); onNavigate(item.id); }}
                title={sidebarOpen ? undefined : item.label}
                className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'} ${sidebarOpen ? 'gap-3' : 'justify-center'}`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-700'}`} />
                <span className={`truncate transition-all ${sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>{item.label}</span>
                {!sidebarOpen && (
                  <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })()}

          {[
            { key: 'data', label: 'Data Care', icon: Database, items: dataItems, open: dataOpen, setOpen: setDataOpen, ref: dataRef },
          ]
            .filter((g) => g.items.length > 0)
            .map((group) => {
              const GroupIcon = group.icon;
              const activeItem = group.items.find((i) => i.id === activePage);
              const isFlyout = flyoutGroup === group.key && !sidebarOpen;
              return (
                <div key={group.key} className="relative" ref={group.ref}>
                  <button
                    type="button"
                    onClick={() => {
                      if (sidebarOpen) group.setOpen((prev) => !prev);
                      else setFlyoutGroup((prev) => (prev === group.key ? null : group.key));
                    }}
                    title={sidebarOpen ? undefined : group.label}
                    className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                      activeItem ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    } ${sidebarOpen ? 'gap-3' : 'justify-center'}`}
                  >
                    <GroupIcon className={`h-5 w-5 shrink-0 ${activeItem ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-700'}`} />
                    <span className={`flex-1 truncate text-left transition-all ${sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>
                      {sidebarOpen ? (activeItem ? activeItem.label : group.label) : ''}
                    </span>
                    {sidebarOpen && <ChevronDown className={`h-3.5 w-3.5 transition-transform ${group.open ? 'rotate-180' : ''}`} />}
                    {!sidebarOpen && (
                      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                        {group.label}
                      </span>
                    )}
                  </button>
                  {sidebarOpen && group.open && (
                    <div className="ml-2 mt-1 space-y-1 border-l border-slate-200 pl-2">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = activePage === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => { group.setOpen(false); onNavigate(item.id); }}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
                          >
                            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {isFlyout && (
                    <div className="absolute left-full top-0 z-50 ml-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = activePage === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => { setFlyoutGroup(null); onNavigate(item.id); }}
                            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100'}`}
                          >
                            <Icon className={`h-4 w-4 ${active ? 'text-indigo-600' : 'text-slate-400'}`} />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

          {standalone('users') && (() => {
            const item = standalone('users');
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setFlyoutGroup(null); onNavigate(item.id); }}
                title={sidebarOpen ? undefined : item.label}
                className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'} ${sidebarOpen ? 'gap-3' : 'justify-center'}`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-700'}`} />
                <span className={`truncate transition-all ${sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>{item.label}</span>
                {!sidebarOpen && (
                  <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })()}
        </nav>

        {/* Logout at bottom */}
        <div className="border-t border-slate-200 p-2">
          <button
            type="button"
            onClick={onLogout}
            title={sidebarOpen ? undefined : t.logout}
            className={`group relative flex w-full items-center rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 ${
              sidebarOpen ? 'gap-3' : 'justify-center'
            }`}
          >
            <LogOut className="h-5 w-5 shrink-0 text-slate-400 group-hover:text-rose-600" />
            <span
              className={`truncate transition-all ${
                sidebarOpen ? 'opacity-100' : 'w-0 overflow-hidden opacity-0'
              }`}
            >
              {t.logout}
            </span>
            {!sidebarOpen && (
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                {t.logout}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="relative p-4 sm:p-8 md:ml-16">
        {/* Header: live date & time + logged-in user */}
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200/70 bg-gradient-to-r from-amber-50 via-orange-50/70 to-indigo-50 px-5 py-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                {now.toLocaleDateString('en-GB', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
              <p className="text-xs font-semibold text-slate-600">
                {now.toLocaleTimeString('en-GB', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: true,
                })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-4 py-2 shadow-sm">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Logged in
            </span>
            <span className="text-sm font-bold text-slate-800">{user?.name || 'Devotee'}</span>
            {(user?.username || user?.email) && (
              <span className="text-xs font-semibold text-slate-500">
                @{user?.username || user?.email}
              </span>
            )}
            {user?.role && (
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                {user.role}
              </span>
            )}
          </div>
        </header>
        {marquee?.enabled && marquee?.text?.trim() && (
          <div className="mb-4 overflow-hidden rounded-xl border border-amber-200/70 bg-gradient-to-r from-amber-50 via-rose-50 to-amber-50 px-4 py-1.5">
            <div className="marquee-content inline-block whitespace-nowrap text-xs font-semibold text-rose-800">
              {marquee.text}
            </div>
          </div>
        )}
        <div className="relative z-10 [&_.bg-white]:bg-white/85">
          {/* Breadcrumb Navigation */}
          <nav
            aria-label="Breadcrumb"
            className="mb-2 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500"
          >
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-slate-600 hover:bg-slate-200/60 hover:text-indigo-700"
            >
              <Home className="h-3.5 w-3.5" />
              <span>Home</span>
            </button>
            {activePage !== 'dashboard' && breadcrumbSection && (
              <>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-slate-500">{breadcrumbSection}</span>
              </>
            )}
            {activePage !== 'dashboard' && currentPageLabel && (
              <>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-semibold text-indigo-700">
                  {currentPageLabel}
                </span>
              </>
            )}
          </nav>

          <h2 className="mb-5 text-lg font-bold text-slate-900">
            {currentPageLabel}
          </h2>
          {children}
        </div>
      </main>
    </div>
  );
}
