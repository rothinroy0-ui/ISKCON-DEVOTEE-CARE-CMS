export const PERMISSION_OPTIONS = [
  // Dashboard
  { key: 'dashboard', group: 'Dashboard', label: 'Dashboard', desc: 'View main dashboard, applications & monthly parcels' },

  // My Seva
  { key: 'seva_view', group: 'My Seva', label: 'My Seva', desc: 'View and update sevas assigned to this user' },

  // Devotee Care
  { key: 'devotees', group: 'Devotee Care', label: 'Devotees (View)', desc: 'View devotees directory & export' },
  { key: 'devotees_edit', group: 'Devotee Care', label: 'Devotees (Add / Edit / Delete — Admin Only)', desc: 'Admin-only: Create, edit, delete & remove devotees' },
  { key: 'birthdays', group: 'Devotee Care', label: 'Birthdays', desc: 'View Birthdays tab & export Excel/PDF' },
  { key: 'anniversaries', group: 'Devotee Care', label: 'Anniversaries', desc: 'View Anniversaries tab & export Excel/PDF' },
  { key: 'removals', group: 'Devotee Care', label: 'Removal History', desc: 'View & restore removed records, reasons and married-couple links' },
  { key: 'applications', group: 'Devotee Care', label: 'Applications', desc: 'Review, approve, reject & delete registrations' },

  // Parcel Care
  { key: 'parcels', group: 'Parcel Care', label: 'All Parcels', desc: 'View & manage All Parcels, edit, dispatch & reports' },
  { key: 'parcels_durgapur', group: 'Parcel Care', label: 'Durgapur Care', desc: 'Access Durgapur Care (Home Delivery) tab' },
  { key: 'parcels_courier', group: 'Parcel Care', label: 'Courier Care', desc: 'Access Courier Care (Courier) tab' },
  { key: 'parcels_lots', group: 'Parcel Care', label: 'Parcel Lot Management', desc: 'Create lots, add parcels and record dispatch rounds' },
  { key: 'smart_delivery', group: 'Parcel Care', label: 'Smart Route Delivery', desc: 'Optimize delivery routes and run live step-by-step parcel delivery' },

  // Calling Seva
  { key: 'devotee_calling', group: 'Calling Seva', label: 'Address Correction Seva (Sambandha)', desc: 'Verify and correct addresses, log calls, and manage devotee calling records' },
  { key: 'parcel_calling_pre', group: 'Calling Seva', label: 'Prasadam Prasthana Seva (Pre-Calling)', desc: 'View and manage Pre-Calling records' },
  { key: 'parcel_calling_post', group: 'Calling Seva', label: 'Prasadam Prapti Seva (Post-Calling)', desc: 'View and manage Post-Calling records' },
  { key: 'calling_management', group: 'Calling Seva', label: 'Calling Admin (Assign & Remove)', desc: 'Assign callers and remove calling queue entries' },

  // Reports
  { key: 'reports', group: 'Reports', label: 'Reports Center', desc: 'Generate & export Birthday, Anniversary, Parcel, Calling, Devotee & ID Card Issue reports' },

  // Seva Care
  { key: 'seva_manage', group: 'Seva Care', label: 'Seva Care (Admin)', desc: 'Assign, reassign, cancel & report on sevas' },

  // Data Care
  { key: 'recycle_bin', group: 'Data Care', label: 'Recycle Bin', desc: 'Restore or permanently delete deleted devotees' },
  { key: 'bulk_fix', group: 'Data Care', label: 'Bulk Correction (Admin Only)', desc: 'Admin-only: Access one-click bulk spelling correction tool' },
  { key: 'duplicate_finder', group: 'Data Care', label: 'Duplicate Finder', desc: 'Scan & merge duplicate devotee records' },
  { key: 'insights', group: 'Data Care', label: 'Insights', desc: 'View all-column database insights & drill-down' },
  { key: 'recent_activity', group: 'Data Care', label: 'Recent Activity', desc: 'View portal audit & activity history' },
  { key: 'marquee', group: 'Data Care', label: 'Marquee', desc: 'Configure scrolling announcement banner' },
  { key: 'devotee_greetings', group: 'Data Care', label: 'Messenger Tool', desc: 'Send birthday, anniversary & festival WhatsApp greetings' },

  // User Care
  { key: 'users', group: 'User Care', label: 'User Care', desc: 'Create, edit & manage portal users & permissions' },

  // Gita Daan
  { key: 'gita_daan', group: 'Gita Daan', label: 'Gita Daan (Collect & View)', desc: 'Collect Gita Daan donations, view ledger & generate receipts' },
  { key: 'gita_daan_manage', group: 'Gita Daan', label: 'Gita Daan Admin (Prices & UPI)', desc: 'Edit Gita editions, prices, Temple UPI ID & delete records' },
];

export const DEFAULT_PERMISSIONS_BY_ROLE = {
  admin: PERMISSION_OPTIONS.map((p) => p.key),
  editor: ['dashboard', 'seva_view', 'devotees', 'smart_delivery'],
  staff: ['dashboard', 'seva_view', 'devotees', 'smart_delivery'],
  data_operator: ['dashboard', 'seva_view', 'devotees'],
  viewer: ['dashboard', 'seva_view', 'devotees'],
};

export function hasAnyParcelPermission(user) {
  return (
    hasPermission(user, 'parcels') ||
    hasPermission(user, 'parcels_durgapur') ||
    hasPermission(user, 'parcels_courier') ||
    hasPermission(user, 'parcels_lots')
  );
}

export function hasAnyCallingPermission(user) {
  return (
    hasPermission(user, 'devotee_calling') ||
    hasPermission(user, 'parcel_calling_pre') ||
    hasPermission(user, 'parcel_calling_post') ||
    hasPermission(user, 'calling_management')
  );
}

export function hasPermission(user, perm) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (perm === 'calling_access') return true;

  const granted = Array.isArray(user.permissions)
    ? user.permissions
    : DEFAULT_PERMISSIONS_BY_ROLE[user.role] || [];

  if (perm === 'parcel_calling') {
    return (
      granted.includes('parcel_calling_pre') ||
      granted.includes('parcel_calling_post')
    );
  }

  return granted.includes(perm);
}
