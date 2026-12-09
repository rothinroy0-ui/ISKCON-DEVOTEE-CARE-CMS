import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { X, ExternalLink } from 'lucide-react';

const ImagePreviewContext = createContext(null);

function getHighResUrl(url) {
  if (!url) return '';
  // Avatars are served by our own proxy; ask it for the large rendition.
  if (url.includes('/api/media/avatar/')) {
    return url.includes('?') ? `${url}&sz=w1000` : `${url}?sz=w1000`;
  }
  if (url.includes('drive.google.com/thumbnail') && url.includes('sz=w200')) {
    return url.replace('sz=w200', 'sz=w1000');
  }
  return url;
}

export function ImagePreviewProvider({ children }) {
  const [preview, setPreview] = useState(null);
  const [hiResUrl, setHiResUrl] = useState('');

  const openImage = useCallback((url, title = '', subtitle = '') => {
    if (!url) return;
    // Show the already-cached thumbnail instantly; the sharper version is
    // loaded in the background and swapped in when ready.
    setPreview({ url, title, subtitle });
    setHiResUrl('');
  }, []);

  const closeImage = useCallback(() => {
    setPreview(null);
    setHiResUrl('');
  }, []);

  useEffect(() => {
    if (!preview) return undefined;
    const target = getHighResUrl(preview.url);
    if (!target || target === preview.url) {
      setHiResUrl(target);
      return undefined;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setHiResUrl(target);
    };
    img.src = target;
    return () => {
      cancelled = true;
    };
  }, [preview]);

  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeImage();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preview, closeImage]);

  return (
    <ImagePreviewContext.Provider value={{ openImage, closeImage }}>
      {children}
      {preview && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/75 p-4 backdrop-blur-sm"
          onClick={closeImage}
        >
          <div
            className="relative w-full max-w-xs overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900">
                  {preview.title || 'Devotee Photo'}
                </h3>
                {preview.subtitle && (
                  <p className="truncate font-mono text-xs text-slate-500">
                    {preview.subtitle}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1">
                <a
                  href={hiResUrl || preview.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Open in new tab"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={closeImage}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close image window"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-center bg-gradient-to-b from-slate-50 to-white px-6 py-7">
              <div className="h-44 w-44 overflow-hidden rounded-full bg-white p-1 shadow-lg ring-4 ring-indigo-100">
                <img
                  src={hiResUrl || preview.url}
                  alt={preview.title || 'Devotee Photo'}
                  loading="eager"
                  decoding="async"
                  onError={(e) => {
                    if (hiResUrl && e.currentTarget.src !== preview.url) {
                      e.currentTarget.src = preview.url;
                    }
                  }}
                  className="h-full w-full rounded-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </ImagePreviewContext.Provider>
  );
}

export function useImagePreview() {
  const ctx = useContext(ImagePreviewContext);
  if (!ctx) {
    return {
      openImage: () => {},
      closeImage: () => {},
    };
  }
  return ctx;
}
