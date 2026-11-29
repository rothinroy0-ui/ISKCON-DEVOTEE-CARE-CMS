import React from 'react';
import { BadgeCheck, XCircle } from 'lucide-react';

export default function VerifiedBadge({
  verified,
  verifiedBy,
  verifiedAt,
  showUnverified = true,
}) {
  if (!verified) {
    if (!showUnverified) return null;
    return (
      <span
        title="Data not verified yet"
        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200"
      >
        <XCircle className="h-3 w-3" />
        Unverified
      </span>
    );
  }

  const parts = ['Data verified'];
  if (verifiedBy) parts.push(`by ${verifiedBy}`);
  if (verifiedAt) {
    const date = new Date(verifiedAt);
    if (!Number.isNaN(date.getTime())) {
      parts.push(`on ${date.toLocaleDateString()}`);
    }
  }

  return (
    <span
      title={parts.join(' ')}
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200"
    >
      <BadgeCheck className="h-3 w-3" />
      Verified
    </span>
  );
}
