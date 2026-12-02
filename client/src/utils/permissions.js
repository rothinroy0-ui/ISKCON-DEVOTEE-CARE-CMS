export const PERMISSION_OPTIONS = [
  // Dashboard
  { key: 'dashboard', group: 'Dashboard', label: 'Dashboard', desc: 'View main dashboard, applications & monthly parcels' },

  // My Seva
  { key: 'seva_view', group: 'My Seva', label: 'My Seva', desc: 'View and update sevas assigned to this user' },

  // Devotee Care
  { key: 'devotees', group: 'Devotee Care', label: 'Devotees (View)', desc: 'View devotees directory & export' },
  { key: 'devotees_edit', group: 'Devotee Care', label: 'Devotees (Add / Edit / Delete)', desc: 'Create, edit, delete & remove devotees' },
  { key: 'birthdays', group: 'Devotee Care', label: 'Birthdays', desc: 'View Birthdays tab & export Excel/PDF' },
  { key: 'anniversaries', group: 'Devotee Care', label: 'Anniversaries', desc: 'View Anniversaries tab & export Excel/PDF' },
  { key: 'removals', group: 'Devotee Care', label: 'Removal Record', desc: 'View & restore removed records' },
  { key: 'applications', group: 'Devotee Care', label: 'Applications', desc: 'Review, approve, reject & delete registrations' },

  // Parcel Care
  { key: 'parcels', group: 'Parcel Care', label: 'All Parcels', desc: 'View & manage All Parcels, edit, dispatch & reports' },
  { key: 'parcels_durgapur', group: 'Parcel Care', label: 'Durgapur Care', desc: 'Access Durgapur Care (Home Delivery) tab' },
  { key: 'parcels_courier', group: 'Parcel Care', label: 'Courier Care', desc: 'Access Courier Care (Courier) tab' },
  { key: 'parcels_seva', group: 'Parcel Care', label: 'Parcel Seva', desc: 'Access Parcel Seva tab' },

  // Calling Seva
  { key: 'devotee_calling', group: 'Calling Seva', label: 'Sambandha Seva (Address Verification)', desc: 'View and manage devotee calling records' },
  { key: 'parcel_calling', group: 'Calling Seva', label: 'Prasadam Prasthana Seva & Prasadam Prapti Seva', desc: 'View and manage Pre-Calling & Post-Calling records' },
  { key: 'calling_management', group: 'Calling Seva', label: 'Calling Admin (Assign & Remove)', desc: 'Assign callers and remove calling queue entries' },

  // Reports
  { key: 'reports', group: 'Reports', label: 'Reports Center', desc: 'Generate & export Birthday, Anniversary, Parcel, Calling & Devotee reports' },

  // Seva Care
  { key: 'seva_manage', group: 'Seva Care', label: 'Seva Care (Admin)', desc: 'Assign, reassign, cancel & report on sevas' },

  // Data Care
  { key: 'recycle_bin', group: 'Data Care', label: 'Recycle Bin', desc: 'Restore or permanently delete deleted devotees' },
  { key: 'bulk_fix', group: 'Data Care', label: 'Bulk Correction', desc: 'Access one-click bulk spelling correction tool' },
  { key: 'duplicate_finder', group: 'Data Care', label: 'Duplicate Finder', desc: 'Scan & merge duplicate devotee records' },
  { key: 'insights', group: 'Data Care', label: 'Insights', desc: 'View all-column database insights & drill-down' },
  { key: 'recent_activity', group: 'Data Care', label: 'Recent Activity', desc: 'View portal audit & activity history' },
  { key: 'marquee', group: 'Data Care', label: 'Marquee', desc: 'Configure scrolling announcement banner' },
  { key: 'devotee_greetings', group: 'Data Care', label: 'Messenger Tool', desc: 'Send birthday, anniversary & festival WhatsApp greetings' },

  // User Care
  { key: 'users', group: 'User Care', label: 'User Care', desc: 'Create, edit & manage portal users & permissions' },
];

export const DEFAULT_PERMISSIONS_BY_ROLE = {
  admin: PERMISSION_OPTIONS.map((p) => p.key),
  editor: [
    'dashboard',
    'reports',
    'seva_view',
    'devotees',
    'devotees_edit',
    'birthdays',
    'anniversaries',
    'removals',
    'parcels',
    'parcels_durgapur',
    'parcels_courier',
    'parcels_seva',
    'parcels_manage',
    'parcels_dispatch',
    'parcels_routes',
    'parcels_reports',
    'devotee_greetings',
    'devotee_calling',
    'parcel_calling',
    'recycle_bin',
    'duplicate_finder',
    'recent_activity',
    'marquee',
  ],
  staff: [
    'dashboard', 'devotees', 'birthdays', 'anniversaries', 'parcels', 'seva_view', 'devotee_calling', 'parcel_calling',
  ],
  data_operator: [
    'dashboard', 'devotees', 'parcels', 'seva_view', 'devotee_calling', 'parcel_calling',
  ],
  viewer: [
    'dashboard',
    'devotees',
    'birthdays',
    'anniversaries',
    'removals',
    'parcels',
    'devotee_greetings',
    'devotee_calling',
    'parcel_calling',
    'seva_view',
  ],
};

export function hasAnyParcelPermission(user) {
  return (
    hasPermission(user, 'parcels') ||
    hasPermission(user, 'parcels_durgapur') ||
    hasPermission(user, 'parcels_courier') ||
    hasPermission(user, 'parcels_seva')
  );
}

export function hasPermission(user, perm) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (perm === 'calling_access') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(perm);
  }
  const fallback = DEFAULT_PERMISSIONS_BY_ROLE[user.role] || [];
  return fallback.includes(perm);
}
