import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { CATALOG, WEB_SURFACES } from '../../scripts/products.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The web product list (plan M6f), generated from the product catalog: `virtual:web-products`
 * exports each product's manifest (`MANIFESTS`), and `virtual:web-routes` its page lists
 * (`ROUTES`, by key). A product's own build gets only that product, so it bundles no other
 * product's pages; every other surface (and the tests) gets every product.
 */
function webProducts(surface) {
  const products = CATALOG.some((p) => p.mode === surface)
    ? CATALOG.filter((p) => p.mode === surface)
    : CATALOG;
  const file = (key, name) => JSON.stringify(path.resolve(here, 'src/products', key, name));
  const modules = {
    'virtual:web-products': [
      ...products.map((p, i) => `import m${i} from ${file(p.key, 'manifest.js')};`),
      `export const MANIFESTS = [${products.map((_, i) => `m${i}`).join(', ')}];`,
      `export const CATALOG = ${JSON.stringify(products)};`,
    ],
    'virtual:web-routes': [
      ...products.map((p, i) => `import * as r${i} from ${file(p.key, 'routes.jsx')};`),
      `export const ROUTES = { ${products.map((p, i) => `${p.key}: r${i}`).join(', ')} };`,
    ],
  };
  return {
    name: 'web-products',
    resolveId: (id) => (modules[id] ? `\0${id}` : null),
    load: (id) =>
      id.startsWith('\0') && modules[id.slice(1)] ? modules[id.slice(1)].join('\n') : null,
  };
}

export default defineConfig(({ mode }) => {
  // A build mode that names a surface (a product's mode, `patient`, `platform`) builds it;
  // anything else builds the combined staff app.
  const surface = process.env.VITE_APP_SURFACE || (WEB_SURFACES.includes(mode) ? mode : 'staff');
  process.env.VITE_APP_SURFACE = surface;

  return {
    // Demo only: the single-service demo serves the patient site under /patient/ (VITE_BASE_PATH).
    base: process.env.VITE_BASE_PATH || '/',
    plugins: [react(), tailwindcss(), webProducts(surface)],
    define: {
      'import.meta.env.VITE_APP_SURFACE': JSON.stringify(surface),
    },
    // Read VITE_* variables from the repository-root .env so there is one env file to manage.
    envDir: path.resolve(here, '../..'),
    resolve: {
      alias: { '@': path.resolve(here, 'src') },
    },
    server: {
      // Port allocation by surface:
      // mgt: 5173, ops: 5175, patient: 5174, platform: 5176
      port:
        surface === 'patient'
          ? 5174
          : surface === 'ops'
            ? 5175
            : surface === 'platform'
              ? 5176
              : 5173,
      host: true,
      strictPort: true,
      // Same-origin API in development (mirrors Caddy's /api proxy in production), so auth cookies are first-party.
      proxy: {
        '/api': {
          target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000',
          changeOrigin: false,
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.js'],
      css: false,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{js,jsx}'],
        exclude: ['src/**/*.test.{js,jsx}', 'src/test/**'],
        reporter: ['text-summary', 'json-summary', 'html', 'lcov'],
        reportsDirectory: 'coverage',
        // Floors a little below the measured level so coverage cannot quietly drop. QA Q2
        // (2026-11-23) raised it from about 40% to 80.8% lines with screen tests replaying responses
        // recorded from the real API (src/test/harness.jsx, src/test/recorder). Raise as tests grow.
        thresholds: { lines: 78, statements: 76, functions: 70, branches: 66 },
      },
    },
  };
});
