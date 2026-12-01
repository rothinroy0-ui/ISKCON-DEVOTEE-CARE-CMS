export const PERMISSION_OPTIONS = [
  // Main
  { key: 'dashboard', group: 'Main', label: 'Dashboard', desc: 'View main dashboard, applications & monthly parcels' },

  // Devotee Care
  { key: 'devotees', group: 'Devotee Care', label: 'Devotees (View)', desc: 'View devotees directory & export' },
  { key: 'devotees_edit', group: 'Devotee Care', label: 'Devotees (Add / Edit / Delete)', desc: 'Create, edit, delete & remove devotees' },
  { key: 'birthdays', group: 'Devotee Care', label: 'Birthdays', desc: 'View Birthdays tab & export Excel/PDF' },
  { key: 'anniversaries', group: 'Devotee Care', label: 'Anniversaries', desc: 'View Anniversaries tab & export Excel/PDF' },
  { key: 'removals', group: 'Devotee Care', label: 'Removal Record', desc: 'View & restore removed records' },
  { key: 'applications', group: 'Devotee Care', label: 'Applications (Approve / Reject / Delete)', desc: 'Review, approve, reject & delete registrations' },

  // Parcels
  { key: 'parcels', group: 'Parcels', label: 'Parcels & Gifts', desc: 'View Parcels tab, WhatsApp updates, map & status' },
  { key: 'devotee_greetings', group: 'Parcels', label: 'Devotee Greetings', desc: 'Send birthday & anniversary WhatsApp greetings' },

  // Data Management
  { key: 'recycle_bin', group: 'Data Management', label: 'Recycle Bin', desc: 'Restore or permanently delete deleted devotees' },
  { key: 'bulk_fix', group: 'Data Management', label: 'Bulk Correction', desc: 'Access one-click bulk spelling correction tool' },
  { key: 'duplicate_finder', group: 'Data Management', label: 'Duplicate Devotee Finder', desc: 'Scan & merge duplicate devotee records' },
  { key: 'insights', group: 'Data Management', label: 'Insights', desc: 'View all-column database insights & drill-down' },
  { key: 'recent_activity', group: 'Data Management', label: 'Recent Activity Log', desc: 'View portal audit & activity history' },
  { key: 'marquee', group: 'Data Management', label: 'Marquee Settings', desc: 'Configure scrolling announcement banner' },

  // Calling Management
  { key: 'devotee_calling', group: 'Calling Management', label: 'Devotee Calling', desc: 'View and log devotee calling records' },
  { key: 'parcel_calling', group: 'Calling Management', label: 'Parcel Calling', desc: 'View and log parcel pre/post calling records' },
  { key: 'calling_management', group: 'Administration', label: 'Calling Management (Admin)', desc: 'Assign callers and manage calling records' },
  { key: 'users', group: 'Administration', label: 'User Management', desc: 'Create, edit & manage portal users' },
  { key: 'seva_manage', group: 'Administration', label: 'Seva Management (Admin)', desc: 'Assign, reassign, cancel & report on sevas' },
  { key: 'seva_view', group: 'Main', label: 'My Assigned Seva', desc: 'View and update sevas assigned to this user' },
];
export const DEFAULT_PERMISSIONS_BY_ROLE = {
  admin: PERMISSION_OPTIONS.map((p) => p.key),
  editor: [
    'dashboard',
    'devotees',
    'devotees_edit',
    'birthdays',
    'anniversaries',
    'removals',
    'parcels',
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
  // Every authenticated user must be able to see their own Seva Request tab,
  // even when their stored permissions array was saved before this module existed.
  if (perm === 'seva_view') return true;
  if (perm === 'calling_access') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(perm);
  }
  const fallback = DEFAULT_PERMISSIONS_BY_ROLE[user.role] || [];
  return fallback.includes(perm);
}
