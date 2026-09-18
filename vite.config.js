import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Port 8080 matches the "Authorized JavaScript origin" on the Google OAuth client.
  server: { port: 8080, strictPort: true },
  preview: { port: 8080, strictPort: true },
  // Hashed bundles go to dist/build/ so they never collide with public/assets/.
  build: { target: 'es2020', assetsDir: 'build' },
  plugins: [
    VitePWA({
      strategies: 'injectManifest',   // we keep our own service worker (src/sw.js)
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: false,          // main.js calls registerSW() itself
      devOptions: { enabled: true, type: 'module' },
      manifest: {
        name: 'Sincerely Yours',
        short_name: 'Sincerely',
        description: 'A simple, private space to write your thoughts.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#fff0d0',
        theme_color: '#fff0d0',
        icons: [
          { src: '/assets/app-icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/assets/app-icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/assets/app-icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
      },
    }),
  ],
});
