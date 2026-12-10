import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  define: {
    // Render Vercel Speed Insights only on a real Vercel deployment so local
    // builds never request the /_vercel script.
    __IS_VERCEL__: JSON.stringify(Boolean(process.env.VERCEL)),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['logo.png', 'watermark.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'ISKCON Radhapur (Durgapur) Devotee Care',
        short_name: 'Devotee Care',
        description:
          'Devotee care, parcel seva and calling seva management for ISKCON Radhapur (Durgapur).',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#F97316',
        background_color: '#FFF8EC',
        categories: ['productivity', 'lifestyle'],
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precache the hashed build output (cache-first) and the app shell.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        // Heavy, feature-only libraries (PDF/Excel export, map) are cached on
        // first use instead of bloating the initial offline install.
        globIgnores: [
          '**/xlsx-*.js',
          '**/jspdf*.js',
          '**/html2canvas*.js',
          '**/leaflet-*.js',
          '**/leaflet-*.css',
          '**/index.es-*.js',
          '**/purify.es-*.js',
        ],
        navigateFallback: '/index.html',
        // Never serve the SPA shell for API calls.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Hashed build assets are immutable — cache-first on demand.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'app-assets',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            // Private/auth/devotee data must always come from the network and
            // is never written to a cache.
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': `http://localhost:${process.env.PORT || 4000}`,
    },
  },
});
