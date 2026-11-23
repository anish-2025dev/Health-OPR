/**
 * Shared helpers for component tests that render whole screens (QA Q2).
 *
 * Screens are rendered through the real router, auth providers and API clients; only `fetch` is
 * replaced. Responses come from fixtures recorded against the real API with fictional E2E data
 * (src/test/fixtures, see src/test/recorder), plus per-test overrides for the calls under test.
 */
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { AuthProvider } from '@/features/auth/auth-context';
import { tokenStore } from '@/lib/api-client';
import { App } from '@/app/App';
import { PatientApp } from '@/patient/PatientApp';

export const json = (status, body) => ({
  ok: status >= 200 && status < 400,
  status,
  statusText: status < 400 ? 'OK' : 'Error',
  headers: new Headers({ 'content-type': 'application/json' }),
  json: async () => body,
  text: async () => JSON.stringify(body),
  blob: async () => new Blob([JSON.stringify(body)]),
});

/** An API error envelope, as rendered by the API's error middleware. */
export const apiError = (status, code, message, details) =>
  json(status, { error: { code, message, ...(details ? { details } : {}) } });

const REFRESH = new Set([
  'POST /auth/refresh',
  'POST /patient-auth/refresh',
  'POST /platform/auth/refresh',
]);

/** `METHOD /path` without the /api/v1 prefix or query string. */
export function routeKey(url, method = 'GET') {
  const path = String(url)
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/^\/api\/v1/, '')
    .split('?')[0];
  return `${method.toUpperCase()} ${path}`;
}

/**
 * Replaces fetch. `routes` maps `METHOD /path` to a response body (200) or a function returning a
 * response (`json()`/`apiError()`), receiving `{ url, body }`. Unknown GETs return `{ data: [] }`;
 * unknown writes return 200 `{}`. Returns the list of calls made (key, url, parsed body).
 */
export function mockApi(routes = {}) {
  const calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const key = routeKey(url, init.method ?? 'GET');
    // Signed in by default; a test can override a refresh route to start signed out.
    if (REFRESH.has(key) && routes[key] === undefined)
      return json(200, { accessToken: 'test-token', expiresIn: 900 });
    let body;
    try {
      body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    } catch {
      body = init.body;
    }
    calls.push({ key, url: String(url), body, headers: init.headers });
    const route = routes[key];
    if (typeof route === 'function') return route({ url: String(url), body });
    if (route !== undefined) return json(200, route);
    return json(200, key.startsWith('GET ') ? { data: [] } : {});
  });
  return calls;
}

/** The calls to one route, newest last. */
export const callsTo = (calls, key) => calls.filter((c) => c.key === key);

/** Loads a recorded fixture: `{ recordedAt, me, routes }`. */
export async function fixture(name) {
  return (await import(`./fixtures/${name}.json`)).default;
}

/**
 * Freezes `Date` (not timers) at the recording time, so recorded "today" and "tomorrow" stay valid.
 * Call `vi.useRealTimers()` in afterEach (the shared setup does).
 */
export function freezeClock(isoTime) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(isoTime));
}

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** Renders the staff app (also /platform) at `path`. */
export function renderStaff(path) {
  tokenStore.clear();
  return render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Renders the patient website at `path`. */
export function renderPatient(path = '/') {
  return render(
    <QueryClientProvider client={client()}>
      <MemoryRouter initialEntries={[path]}>
        <PatientApp />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
