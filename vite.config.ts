import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        selfDestroying: true,
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'privacy.html',
          'terms.html',
        ],
        manifest: {
          id: '/',
          name: 'SINJAI BENDERANG — PLN ULP Sinjai',
          short_name: 'SINJAI BENDERANG',
          description:
            'Aplikasi terpadu manajemen logistik material gudang, realisasi Yantek, HVB, serta mutasi & sisip trafo PLN UP3 Bulukumba ULP Sinjai.',
          theme_color: '#0b4f6c',
          background_color: '#083d54',
          display: 'standalone',
          orientation: 'portrait-primary',
          scope: '/',
          start_url: '/',
          categories: ['productivity', 'business', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      {
        name: 'inject-google-site-verification',
        transformIndexHtml(html: string) {
          const tags: Array<{
            tag: string;
            attrs?: Record<string, string>;
            children?: string;
            injectTo: 'head';
          }> = [];
          const token = String(process.env.VITE_GOOGLE_SITE_VERIFICATION || '').trim();
          if (token && !html.includes(`content="${token}"`)) {
            tags.push({
              tag: 'meta',
              attrs: {
                name: 'google-site-verification',
                content: token,
              },
              injectTo: 'head',
            });
          }
          const mapsKey = String(
            process.env.VITE_GOOGLE_MAPS_API_KEY ||
              process.env.GOOGLE_MAPS_API_KEY ||
              ''
          ).trim();
          if (mapsKey && !html.includes('__SINJAI_RUNTIME_CONFIG__')) {
            const safeJson = JSON.stringify({ googleMapsApiKey: mapsKey }).replace(
              /</g,
              '\\u003c'
            );
            tags.push({
              tag: 'script',
              children: `window.__SINJAI_RUNTIME_CONFIG__=${safeJson};`,
              injectTo: 'head',
            });
          }
          return tags;
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const baseDir = import.meta.dirname || process.cwd();
          const distDir = path.resolve(baseDir, 'dist');
          const srcAssets = path.resolve(baseDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname || process.cwd(), '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
