// One status model shared by Local Home Delivery and Parcel Seva.
//
// Stored workflow values are historical and inconsistent ('Registered',
// 'Ready for Delivery', 'Volunteer Assigned', 'Out for Delivery', ...).
// The UI always reasons about these six labels so the two sections never grow
// separate status vocabularies.
export const PARCEL_DISPLAY_STATUSES = [
  'Pending',
  'Pre-Calling Pending',
  'Dispatched',
  'Delivered',
  'Rejected',
  'Failed',
];

// 'Pre-Calling Pending' is derived from the calling module, so it is shown in
// the status column but never written back as a stored workflow value.
export const PARCEL_SETTABLE_STATUSES = [
  'Pending',
  'Dispatched',
  'Delivered',
  'Rejected',
  'Failed',
];

const DISPATCHED_RAW = new Set([
  'dispatched',
  'in transit',
  'out for delivery',
  'handed over',
]);

const REJECTED_RAW = new Set([
  'rejected',
  'returned',
  'return',
  'returned or failed',
]);

export function parcelStageFlags(parcel) {
  const status = String(parcel?.workflow_status || '').trim().toLowerCase();
  const delivered =
    status === 'delivered' ||
    String(parcel?.gift_status || '').trim().toLowerCase() === 'delivered';
  const failed = status === 'failed';
  const rejected = REJECTED_RAW.has(status);
  const dispatched = DISPATCHED_RAW.has(status);
  const terminal = delivered || failed || rejected;
  const preCallPending =
    !terminal &&
    !dispatched &&
    Boolean(parcel?.pre_call_status) &&
    !parcel?.pre_call_completed;
  const pending = !terminal && !dispatched && !preCallPending;
  const assigned = Boolean(
    parcel?.assigned_volunteer_id ||
      String(parcel?.assigned_volunteer_name || '').trim()
  );

  return {
    delivered,
    failed,
    rejected,
    dispatched,
    terminal,
    preCallPending,
    pending,
    assigned,
  };
}

export function parcelDisplayStatus(parcel) {
  const flags = parcelStageFlags(parcel);
  if (flags.delivered) return 'Delivered';
  if (flags.failed) return 'Failed';
  if (flags.rejected) return 'Rejected';
  if (flags.dispatched) return 'Dispatched';
  if (flags.preCallPending) return 'Pre-Calling Pending';
  return 'Pending';
}

export function parcelStatusForStorage(label, method) {
  if (label === 'Pending' || label === 'Pre-Calling Pending') {
    return method === 'delhivery' ? 'Ready for Dispatch' : 'Ready for Delivery';
  }
  if (label === 'Rejected') return 'Rejected';
  return label;
}
