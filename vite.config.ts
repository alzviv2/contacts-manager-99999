import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const pkg = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')
) as { version?: string };

const OFFICIAL_APP_URL = 'https://contacts-manager-70389.web.app';

function resolveBuildProductionUrl(): string {
  return OFFICIAL_APP_URL;
}

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version || '1.0.0'),
      __PRODUCTION_URL__: JSON.stringify(resolveBuildProductionUrl()),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['robots.txt'],
        manifest: {
          id: '/',
          name: 'دليل الدفعة 40 و41',
          short_name: 'دليل الدفعة 40 و41',
          description: 'دليل الدفعة 40 و41 — نظام إدارة جهات الاتصال لليمن مع المزامنة السحابية والعمل دون إنترنت.',
          theme_color: '#0F766E',
          background_color: '#F8FAFC',
          display: 'standalone',
          dir: 'rtl',
          lang: 'ar',
          start_url: '/',
          scope: '/',
          icons: [],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallbackDenylist: [/^\/api\//, /^\/__\//, /^\/__cookie_check/],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const distSnapshot = path.resolve(distDir, 'snapshot.json');
          const isWebBuild = process.env.VITE_BUILD_TARGET === 'web';
          if ((isWebBuild || process.env.VITE_INCLUDE_SNAPSHOT !== 'true') && fs.existsSync(distSnapshot)) {
            fs.rmSync(distSnapshot, {force: true});
          }
        },
      },
      {
        name: 'disable-hmr-ws-client',
        apply: 'serve',
        transform(code: string, id: string) {
          if (id.includes('/vite/dist/client/client.mjs') || id === '/@vite/client') {
            return {
              code: code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;'
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return;'
                ),
              map: null,
            };
          }
          return null;
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'firebase';
            }
            if (id.includes('node_modules/xlsx')) {
              return 'xlsx';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
      hmr: false,
      ws: false as const,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
    },
  };
});
