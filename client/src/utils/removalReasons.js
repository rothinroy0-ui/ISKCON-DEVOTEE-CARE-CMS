// Shared removal-reason vocabulary for Devotee Care.
// Keep the values in sync with REMOVAL_REASON_LABELS on the server.
export const REMOVAL_REASONS = [
  {
    value: 'married_consolidation',
    label: 'Married – Anniversary Consolidation',
    shortLabel: 'Married Consolidation',
    description:
      'Link two devotees as a married couple and send one shared anniversary parcel.',
    anniversaryOnly: true,
  },
  {
    value: 'duplicate',
    label: 'Duplicate Member',
    shortLabel: 'Duplicate',
    description: 'Merge this duplicate record into the correct existing member.',
  },
  {
    value: 'info_updated',
    label: 'Member Information Updated',
    shortLabel: 'Info Updated',
    description:
      'Keep the corrected profile active and archive this outdated list entry.',
  },
  {
    value: 'not_applicable',
    label: 'No Longer Applicable',
    shortLabel: 'Not Applicable',
    description:
      'Remove this member from the active list while keeping their profile and history.',
  },
  {
    value: 'requested',
    label: 'Member Requested Removal',
    shortLabel: 'Requested',
    description:
      'Stop future birthday/anniversary scheduling for this member as requested.',
  },
  {
    value: 'other',
    label: 'Other',
    shortLabel: 'Other',
    description: 'Record a custom reason and any notes for future reference.',
  },
];

export const REMOVAL_REASON_LABELS = Object.fromEntries(
  REMOVAL_REASONS.map((reason) => [reason.value, reason.label])
);

export const REMOVAL_STATUS_META = {
  Active: {
    label: 'Active',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  Removed: {
    label: 'Removed',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  Merged: {
    label: 'Merged',
    className: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  },
  Archived: {
    label: 'Archived',
    className: 'bg-slate-100 text-slate-600 ring-slate-200',
  },
};

export function getRemovalReason(value) {
  return REMOVAL_REASONS.find((reason) => reason.value === value) || null;
}

export function removalReasonLabel(code, fallback = '') {
  return REMOVAL_REASON_LABELS[code] || String(fallback || '').trim() || '—';
}

export function removalStatusMeta(status) {
  return REMOVAL_STATUS_META[status] || REMOVAL_STATUS_META.Removed;
}
