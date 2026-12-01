import React from 'react';
import { Bell, Check, CheckCheck, ChevronRight, Inbox, X } from 'lucide-react';

function formatNotificationTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function SevaNotificationPanel({
  notifications = [],
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenAssignment,
}) {
  const list = Array.isArray(notifications) ? notifications : [];
  const unreadCount = list.filter((n) => !n.is_read).length;

  return (
    <div
      className="fixed inset-0 z-[110]"
      role="dialog"
      aria-modal="true"
      aria-label="Seva notifications"
    >
      {/* Click-away layer */}
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} />

      <div className="absolute right-2 top-16 w-[calc(100%-1rem)] max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 sm:right-4 sm:w-[22rem]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Seva Notifications</h3>
              <p className="text-[11px] text-slate-500">
                {unreadCount > 0
                  ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`
                  : 'You are all caught up'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Notification list */}
        <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
          {list.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <div className="rounded-xl bg-slate-100 p-3 text-slate-400">
                <Inbox className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-slate-700">No notifications yet</p>
              <p className="text-xs text-slate-500">
                Seva updates will appear here as they happen.
              </p>
            </div>
          ) : (
            list.map((n) => (
              <div
                key={n.id}
                className={`px-4 py-3 transition ${
                  n.is_read ? 'bg-white' : 'bg-indigo-50/50'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      n.is_read ? 'bg-slate-300' : 'bg-indigo-500'
                    }`}
                    title={n.is_read ? 'Read' : 'Unread'}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold leading-snug text-slate-900">
                        {n.notification_title || 'Seva update'}
                      </p>
                      <span className="shrink-0 whitespace-nowrap text-[10px] text-slate-400">
                        {formatNotificationTime(n.created_at)}
                      </span>
                    </div>

                    {n.seva_code && (
                      <p className="mt-0.5 font-mono text-[10px] font-semibold text-indigo-600">
                        {n.seva_code}
                        {n.seva_title ? ` · ${n.seva_title}` : ''}
                      </p>
                    )}

                    {n.notification_message && (
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">
                        {n.notification_message}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead?.(n)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-50"
                        >
                          <Check className="h-3 w-3" />
                          Mark as read
                        </button>
                      )}
                      {n.assignment_id && (
                        <button
                          type="button"
                          onClick={() => onOpenAssignment?.(n)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700"
                        >
                          Open Seva
                          <ChevronRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={() => onMarkAllRead?.()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all as read
          </button>
        </div>
      </div>
    </div>
  );
}
