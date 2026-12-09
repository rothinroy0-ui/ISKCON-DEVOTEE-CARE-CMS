import React from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Small banner that appears only when a new service-worker version is waiting.
 * Offline readiness is silent: caching happens in the background, so we don't
 * cover dashboard content (or compete for Largest Contentful Paint) with a
 * purely informational card.
 */
export default function PWAReloadPrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    // Register after the window `load` event so the initial precache install
    // never competes with the first paint / KPI fetch for slow-mobile bandwidth.
    immediate: false,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Check for a new deployment periodically while the tab stays open.
      const timer = setInterval(() => {
        registration.update().catch(() => {});
      }, 60 * 60 * 1000);
      if (typeof window !== 'undefined') {
        window.addEventListener('beforeunload', () => clearInterval(timer), { once: true });
      }
    },
  });

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-24 z-[90] mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-4 shadow-2xl ring-1 ring-amber-100 sm:bottom-6"
      style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
    >
      <p className="text-sm font-bold text-slate-900">A new version is available</p>
      <p className="mt-1 text-xs text-slate-600">
        Reload to get the latest features and fixes.
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          Later
        </button>
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-orange-700"
        >
          Update now
        </button>
      </div>
    </div>
  );
}
