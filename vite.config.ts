import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// PORT env lets several agents run their own dev server in parallel.
const port = Number(process.env.PORT) || 5173

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // PWA (service worker only in production builds). Owned by WP-E.
    // autoUpdate: a new deploy's service worker installs in the background and
    // takes over (skipWaiting + clientsClaim); the running page is not
    // reloaded, so a workout in progress is never interrupted. The new
    // version is used from the next app launch / reload.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'favicon-48x48.png', 'apple-touch-icon.png', 'icon.svg'],
      manifest: {
        id: '/',
        name: 'Workout',
        short_name: 'Workout',
        description: 'Design workouts on the computer, run them on the phone.',
        lang: 'en',
        theme_color: '#0b0d10',
        background_color: '#0b0d10',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        categories: ['health', 'fitness', 'sports'],
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        // Offline app shell: every built asset is precached; any navigation
        // (deep links like /workouts/123) falls back to the cached index.html.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/assets\//, /\.[a-z0-9]+$/i],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port, strictPort: true },
  preview: { port, strictPort: true },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // Default environment is node; component tests opt in with
    // `// @vitest-environment jsdom` at the top of the file.
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
  },
})
