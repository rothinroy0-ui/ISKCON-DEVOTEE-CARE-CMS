export const PERMISSION_OPTIONS = [
  // Main
  { key: 'dashboard', group: 'Main', label: 'Dashboard', desc: 'View main dashboard, applications & monthly parcels' },
  { key: 'reports', group: 'Main', label: 'Reports Center', desc: 'Generate & export Birthday, Anniversary, Parcel, Calling & Devotee reports' },
  { key: 'seva_view', group: 'Main', label: 'My Assigned Seva', desc: 'View and update sevas assigned to this user' },

  // Devotee Care
  { key: 'devotees', group: 'Devotee Care', label: 'Devotees (View)', desc: 'View devotees directory & export' },
  { key: 'devotees_edit', group: 'Devotee Care', label: 'Devotees (Add / Edit / Delete)', desc: 'Create, edit, delete & remove devotees' },
  { key: 'birthdays', group: 'Devotee Care', label: 'Birthdays', desc: 'View Birthdays tab & export Excel/PDF' },
  { key: 'anniversaries', group: 'Devotee Care', label: 'Anniversaries', desc: 'View Anniversaries tab & export Excel/PDF' },
  { key: 'removals', group: 'Devotee Care', label: 'Removal Record', desc: 'View & restore removed records' },
  { key: 'applications', group: 'Devotee Care', label: 'Applications (Approve / Reject / Delete)', desc: 'Review, approve, reject & delete registrations' },

  // Parcels
  { key: 'parcels', group: 'Parcels', label: 'Parcels & Gifts (View)', desc: 'View Parcels tab, WhatsApp updates & status' },
  { key: 'parcels_manage', group: 'Parcels', label: 'Parcels — Edit & Manage', desc: 'Edit parcel details, address & delivery method' },
  { key: 'parcels_dispatch', group: 'Parcels', label: 'Parcels — Dispatch & Courier', desc: 'Update dispatch dates, AWB & courier status' },
  { key: 'parcels_routes', group: 'Parcels', label: 'Parcels — Delivery Route Map', desc: 'Access delivery route map & trip planning' },
  { key: 'parcels_reports', group: 'Parcels', label: 'Parcels — Export Reports', desc: 'Export parcel CSV & PDF reports' },
  { key: 'devotee_greetings', group: 'Parcels', label: 'Devotee Greetings / Messenger Tool', desc: 'Send birthday, anniversary & festival WhatsApp greetings' },

  // Calling Management
  { key: 'devotee_calling', group: 'Calling Management', label: 'Devotee Calling', desc: 'View and log devotee calling records' },
  { key: 'parcel_calling', group: 'Calling Management', label: 'Parcel Calling (Pre & Post)', desc: 'View and log parcel pre-calling & post-calling records' },
  { key: 'calling_management', group: 'Calling Management', label: 'Calling Admin (Assign & Remove)', desc: 'Assign callers and remove calling queue entries' },

  // Data Management
  { key: 'recycle_bin', group: 'Data Management', label: 'Recycle Bin', desc: 'Restore or permanently delete deleted devotees' },
  { key: 'bulk_fix', group: 'Data Management', label: 'Bulk Correction', desc: 'Access one-click bulk spelling correction tool' },
  { key: 'duplicate_finder', group: 'Data Management', label: 'Duplicate Devotee Finder', desc: 'Scan & merge duplicate devotee records' },
  { key: 'insights', group: 'Data Management', label: 'Insights', desc: 'View all-column database insights & drill-down' },
  { key: 'recent_activity', group: 'Data Management', label: 'Recent Activity Log', desc: 'View portal audit & activity history' },
  { key: 'marquee', group: 'Data Management', label: 'Marquee Settings', desc: 'Configure scrolling announcement banner' },

  // Administration
  { key: 'users', group: 'Administration', label: 'User Management', desc: 'Create, edit & manage portal users' },
  { key: 'seva_manage', group: 'Administration', label: 'Seva Management (Admin)', desc: 'Assign, reassign, cancel & report on sevas' },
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
