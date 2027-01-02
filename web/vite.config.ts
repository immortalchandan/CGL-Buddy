import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';
import path from 'path';

function getBuildMeta(): { sha: string; builtAt: string } {
  let sha = '';
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    sha = '';
  }
  const builtAt = new Date().toISOString();
  return { sha: sha || String(Date.now()).slice(-7), builtAt };
}

const BUILD_META = getBuildMeta();

function cglVersionJsonPlugin(): Plugin {
  return {
    name: 'cgl-version-json',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(BUILD_META),
      });
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_BUILD_SHA__: JSON.stringify(BUILD_META.sha),
    __APP_BUILD_TIME__: JSON.stringify(BUILD_META.builtAt),
  },
  plugins: [
    react(),
    tailwindcss(),
    cglVersionJsonPlugin(),
    VitePWA({
      registerType: 'prompt',
      manifest: false,
      workbox: {
        importScripts: ['./push-sw.js'],
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        globIgnores: [
          '**/jspdf.es.min-*.js',
          '**/html2canvas.esm-*.js',
          '**/index.es-*.js',
          '**/purify.es-*.js',
          'complete-maths-revision.html',
          'algebra-revision.html',
        ],
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: [/algebra-revision\.html/i, /complete-maths-revision\.html/i],
        runtimeCaching: [
          {
            urlPattern: /\/mocks\/.*\.json(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'cgl-buddy-mocks-v13',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /\/data\/gs_news\.json(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'cgl-buddy-news-v3',
              networkTimeoutSeconds: 3,
              expiration: {
                maxEntries: 5,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
            },
          },
          {
            urlPattern: /\/data\/pyq_2025_26_imgs\/.*\.webp(?:\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'cgl-buddy-pyq-imgs-v1',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /\/data\/.*\.json(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'cgl-buddy-static-v6',
              networkTimeoutSeconds: 3,
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /(?:complete-maths-revision|algebra-revision)\.html(?:\?.*)?$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'cgl-buddy-guides-v1',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /\/assets\/(?:jspdf|html2canvas|purify|index\.es).*\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'cgl-buddy-pdf-vendor-v1',
              expiration: {
                maxEntries: 12,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\//i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        experimentalMinChunkSize: 8000,
        manualChunks(id) {
          if (id.includes('/src/lib/whiteboardSync') || id.includes('/src/components/WhiteboardCanvas')) {
            return 'whiteboard-core';
          }
          if (!id.includes('node_modules')) return undefined;
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/') ||
            id.includes('/node_modules/react-router')
          ) {
            return 'vendor';
          }
          if (id.includes('/node_modules/@supabase/')) return 'supabase';
          if (id.includes('/node_modules/@tanstack/react-query') || id.includes('/node_modules/zustand/')) {
            return 'data';
          }
          if (id.includes('/node_modules/lucide-react/')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
