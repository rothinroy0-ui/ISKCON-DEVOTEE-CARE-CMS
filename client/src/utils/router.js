import { hasPermission, hasAnyParcelPermission } from './permissions.js';

export const KNOWN_PAGES = new Set([
  'dashboard',
  'devotee-care',
  'devotees',
  'birthdays',
  'anniversaries',
  'removals',
  'applications',
  'parcels',
  'parcel-lots',
  'smart-delivery',
  'calling-care',
  'calling-devotee',
  'calling-parcel',
  'calling-parcel-pre',
  'calling-parcel-post',
  'data-care',
  'recycle-bin',
  'bulk-fix',
  'duplicate-finder',
  'insights',
  'recent-activity',
  'marquee',
  'devotee-greetings',
  'seva-requests',
  'seva-management',
  'reports',
  'users',
  'temple-devotees',
  'gita-daan',
  'public-gita-daan',
]);

const SMART_DELIVERY_TABS = new Set([
  'queue',
  'trips',
  'live',
  'devotees',
  'history',
  'analytics',
]);

const PATH_ALIASES = {
  '': 'dashboard',
  'my-seva': 'seva-requests',
  deliveries: 'smart-delivery',
  settings: 'marquee',
};

/**
 * Parse current browser pathname + query string into { page, subTab, searchParams }.
 */
export function parseLocationRoute(loc = window.location) {
  try {
    const rawPath = String(loc.pathname || '/')
      .replace(/^\/+|\/+$/g, '')
      .toLowerCase();
    const params = new URLSearchParams(loc.search || '');

    // Backwards compatibility for legacy ?page=... links
    const queryPage = params.get('page');
    if (!rawPath && queryPage) {
      const normalized = PATH_ALIASES[queryPage] || queryPage;
      if (KNOWN_PAGES.has(normalized)) {
        return { page: normalized, subTab: params.get('tab') || null, searchParams: params };
      }
    }

    if (
      rawPath === 'donate/gita-daan' ||
      rawPath === 'donate/gita-jayanti' ||
      rawPath === 'gita-daan-donate'
    ) {
      return { page: 'public-gita-daan', subTab: null, searchParams: params };
    }

    if (rawPath === 'delivery-history') {
      return { page: 'smart-delivery', subTab: 'history', searchParams: params };
    }

    if (
      rawPath === 'smart-delivery' ||
      rawPath === 'deliveries' ||
      rawPath.startsWith('smart-delivery/')
    ) {
      const seg = rawPath.split('/')[1] || 'queue';
      return {
        page: 'smart-delivery',
        subTab: SMART_DELIVERY_TABS.has(seg) ? seg : 'queue',
        searchParams: params,
      };
    }

    if (rawPath === 'parcels' || rawPath.startsWith('parcels/')) {
      return {
        page: 'parcels',
        subTab: null,
        searchParams: params,
      };
    }

    const mapped = PATH_ALIASES[rawPath] ?? rawPath;
    if (KNOWN_PAGES.has(mapped)) {
      return { page: mapped, subTab: null, searchParams: params };
    }

    return { page: 'dashboard', subTab: null, searchParams: params };
  } catch {
    return { page: 'dashboard', subTab: null, searchParams: new URLSearchParams() };
  }
}

/**
 * Build a clean canonical URL for a page + optional nested subTab & query params.
 */
export function buildRouteUrl(page, { subTab = null, query = null } = {}) {
  const normalizedPage = PATH_ALIASES[page] || page || 'dashboard';
  let path = normalizedPage === 'public-gita-daan' ? '/donate/gita-daan' : `/${normalizedPage}`;

  if (normalizedPage === 'smart-delivery' && subTab && subTab !== 'queue') {
    if (SMART_DELIVERY_TABS.has(subTab)) {
      path = `/smart-delivery/${subTab}`;
    }
  } else if (normalizedPage === 'parcels' && subTab) {
    path = `/parcels/${subTab}`;
  }

  if (query) {
    const sp = query instanceof URLSearchParams ? query : new URLSearchParams(query);
    const qs = sp.toString();
    if (qs) return `${path}?${qs}`;
  }
  return path;
}

/**
 * Check whether the authenticated user has access to a given page ID.
 */
export function canAccessPage(user, page) {
  if (!user) return false;
  switch (page) {
    case 'dashboard':
      return hasPermission(user, 'dashboard');
    case 'devotee-care':
      return ['devotees', 'birthdays', 'anniversaries', 'removals', 'applications'].some((p) =>
        hasPermission(user, p)
      );
    case 'devotees':
    case 'birthdays':
    case 'anniversaries':
    case 'removals':
    case 'applications':
      return hasPermission(user, page);
    case 'parcels':
      return hasAnyParcelPermission(user);
    case 'parcel-lots':
      return hasPermission(user, 'parcels_lots');
    case 'smart-delivery':
      return (
        hasPermission(user, 'smart_delivery') ||
        hasAnyParcelPermission(user) ||
        hasPermission(user, 'devotees') ||
        hasPermission(user, 'seva_view')
      );
    case 'calling-care':
      return ['devotee_calling', 'parcel_calling_pre', 'parcel_calling_post'].some((p) =>
        hasPermission(user, p)
      );
    case 'calling-devotee':
      return hasPermission(user, 'devotee_calling');
    case 'calling-parcel':
      return (
        hasPermission(user, 'parcel_calling_pre') ||
        hasPermission(user, 'parcel_calling_post')
      );
    case 'calling-parcel-pre':
      return hasPermission(user, 'parcel_calling_pre');
    case 'calling-parcel-post':
      return hasPermission(user, 'parcel_calling_post');
    case 'data-care':
      return [
        'recycle_bin',
        'bulk_fix',
        'duplicate_finder',
        'insights',
        'recent_activity',
        'marquee',
        'devotee_greetings',
      ].some((p) => hasPermission(user, p));
    case 'recycle-bin':
      return hasPermission(user, 'recycle_bin');
    case 'bulk-fix':
      return hasPermission(user, 'bulk_fix');
    case 'duplicate-finder':
      return hasPermission(user, 'duplicate_finder');
    case 'insights':
      return hasPermission(user, 'insights');
    case 'recent-activity':
      return hasPermission(user, 'recent_activity');
    case 'marquee':
      return hasPermission(user, 'marquee');
    case 'devotee-greetings':
      return hasPermission(user, 'devotee_greetings');
    case 'seva-requests':
      return hasPermission(user, 'seva_view');
    case 'seva-management':
      return hasPermission(user, 'seva_manage');
    case 'reports':
      return hasPermission(user, 'reports');
    case 'users':
      return hasPermission(user, 'users');
    case 'temple-devotees':
      return user?.role === 'admin';
    case 'gita-daan':
      return hasPermission(user, 'gita_daan');
    case 'public-gita-daan':
      return true;
    default:
      return false;
  }
}

export function getFirstAccessiblePage(user) {
  const candidates = [
    'dashboard',
    'smart-delivery',
    'devotees',
    'seva-requests',
    'parcels',
    'calling-care',
    'reports',
  ];
  return candidates.find((p) => canAccessPage(user, p)) || 'dashboard';
}
