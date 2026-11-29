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
  { key: 'devotee_calling', group: 'Parcels', label: 'Devotee Calling', desc: 'Call parcel devotees & log Completed/Pending outcomes' },

  // Data Management
  { key: 'recycle_bin', group: 'Data Management', label: 'Recycle Bin', desc: 'Restore or permanently delete deleted devotees' },
  { key: 'bulk_fix', group: 'Data Management', label: 'Bulk Correction', desc: 'Access one-click bulk spelling correction tool' },
  { key: 'duplicate_finder', group: 'Data Management', label: 'Duplicate Devotee Finder', desc: 'Scan & merge duplicate devotee records' },
  { key: 'insights', group: 'Data Management', label: 'Insights', desc: 'View all-column database insights & drill-down' },
  { key: 'recent_activity', group: 'Data Management', label: 'Recent Activity Log', desc: 'View portal audit & activity history' },
  { key: 'marquee', group: 'Data Management', label: 'Marquee Settings', desc: 'Configure scrolling announcement banner' },

  // Finance & Inventory
  { key: 'finance', group: 'Finance', label: 'Fund Management', desc: 'View finance dashboard, funds, expenses & accounts' },
  { key: 'finance_approve', group: 'Finance', label: 'Finance Approvals', desc: 'Approve or reject fund receipts and expenses' },
  { key: 'finance_close', group: 'Finance', label: 'Monthly Closing', desc: 'Close/reopen months and authorize adjustments' },
  { key: 'finance_reports', group: 'Finance', label: 'Financial Reports', desc: 'View and export monthly financial reports' },
  { key: 'finance_inventory', group: 'Finance', label: 'Inventory Management', desc: 'Record stock purchases, usage and adjustments' },
  { key: 'reports', group: 'Finance', label: 'Reports & Analytics', desc: 'View and export central reports' },

  // Administration
  { key: 'users', group: 'Administration', label: 'User Management', desc: 'Create, edit & manage portal users' },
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
    'recycle_bin',
    'duplicate_finder',
    'recent_activity',
    'marquee',
    'reports',
  ],
  staff: [
    'dashboard', 'devotees', 'birthdays', 'anniversaries', 'parcels',
    'finance', 'finance_inventory', 'finance_reports', 'reports',
  ],
  data_operator: [
    'dashboard', 'devotees', 'parcels', 'finance_inventory',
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
  ],
};

export function hasPermission(user, perm) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(perm);
  }
  const fallback = DEFAULT_PERMISSIONS_BY_ROLE[user.role] || [];
  return fallback.includes(perm);
}
