import React from 'react';
import { BadgeCheck } from 'lucide-react';

export default function VerifiedBadge({ verified, verifiedBy, verifiedAt }) {
  if (!verified) return null;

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
