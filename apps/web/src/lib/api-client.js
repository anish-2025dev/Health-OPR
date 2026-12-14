// Same-origin by default: Vite proxies /api in development and Caddy forwards /api to the API in production,
// so the HttpOnly refresh cookie is first-party.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const CSRF_HEADERS = { 'X-Requested-With': 'healthos-web' };

export class ApiError extends Error {
  constructor(status, code, message, requestId, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

// The access token lives only in memory (never localStorage). A page reload restores it via the
// HttpOnly refresh cookie.
let accessToken = null;
let onAuthLost = () => {};

export const tokenStore = {
  get: () => accessToken,
  set: (token) => {
    accessToken = token;
  },
  clear: () => {
    accessToken = null;
  },
};

export function setAuthLostHandler(fn) {
  onAuthLost = fn;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let refreshing = null;

// A server restarting or briefly unreachable (network error, 502/503/504), or a demo refresh in
// progress (503), is temporary: it must never sign the user out. Only a real rejection (401/403/400) does.
const TEMPORARY = new Set([502, 503, 504]);
const WAIT_MS = [2000, 3000, 5000, 8000, 10_000, 15_000, 20_000, 20_000, 20_000];

/** Status events for the whole app: 'refreshing' while the demo data reloads, 'ready' after. */
const statusListeners = new Set();
export function onServiceStatus(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}
const emitStatus = (status) => statusListeners.forEach((fn) => fn(status));

/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshAccessToken() {
  refreshing ??= (async () => {
    let raceRetries = 0;
    for (let attempt = 0; attempt <= WAIT_MS.length; attempt++) {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', ...CSRF_HEADERS },
      }).catch(() => null);
      if (res?.ok) {
        accessToken = (await res.json()).accessToken;
        emitStatus('ready');
        return true;
      }
      const body = await res?.json().catch(() => null);
      if (body?.error?.code === 'REFRESH_RACE' && raceRetries++ < 2) {
        await sleep(300);
        continue;
      }
      if ((!res || TEMPORARY.has(res.status)) && attempt < WAIT_MS.length) {
        if (body?.error?.code === 'DEMO_REFRESHING') emitStatus('refreshing');
        await sleep(WAIT_MS[attempt]);
        continue;
      }
      break;
    }
    accessToken = null;
    return false;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Downloads a file (e.g. CSV export) with the access token and saves it in the browser. */
export async function apiDownload(path, filename, { retry = true } = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: {
      ...CSRF_HEADERS,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
  });
  if (res.status === 401 && retry && (await refreshAccessToken())) {
    return apiDownload(path, filename, { retry: false });
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => null))?.error ?? {};
    throw new ApiError(
      res.status,
      err.code ?? 'HTTP_ERROR',
      err.message ?? 'Download failed',
      err.requestId,
    );
  }
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Uploads one file as the raw request body (claim evidence). Returns the JSON response. */
export async function apiUpload(path, file, fileName, { retry = true } = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...CSRF_HEADERS,
      'Content-Type': 'application/octet-stream',
      // Header values must be plain ASCII; the server cleans the name again.
      'X-File-Name':
        String(fileName)
          .replace(/[^\x20-\x7E]/g, '')
          .slice(0, 120) || 'document',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: file,
  });
  if (res.status === 401 && retry && (await refreshAccessToken())) {
    return apiUpload(path, file, fileName, { retry: false });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error ?? {};
    throw new ApiError(
      res.status,
      err.code ?? 'HTTP_ERROR',
      err.message ?? 'Upload failed',
      err.requestId,
    );
  }
  return json;
}

/**
 * While the demo data is being reloaded (503 DEMO_REFRESHING), reads wait and try again for up to
 * about 4 minutes instead of failing on every panel; the app shows one "refreshing" notice.
 * Changes (POST/PUT/PATCH/DELETE) are never repeated automatically.
 */
async function fetchWithWait(path, method, signal, init) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API_BASE_URL}${path}`, { method, signal, ...init() });
    if (res.status !== 503 || method !== 'GET' || attempt >= 16) {
      if (res.ok && attempt > 0) emitStatus('ready');
      return res;
    }
    const code = await res
      .clone()
      .json()
      .then((b) => b?.error?.code)
      .catch(() => null);
    if (code !== 'DEMO_REFRESHING') return res;
    emitStatus('refreshing');
    await sleep(15_000);
  }
}

/**
 * Fetch wrapper for the Suntek API. Adds the access token, retries once after refreshing on 401,
 * and turns the backend error envelope { error: { code, message, requestId } } into an ApiError.
 */
export async function apiFetch(path, options = {}) {
  const { method = 'GET', body, signal, headers, auth = true, retry = true } = options;
  const res = await fetchWithWait(path, method, signal, () => ({
    method,
    signal,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...CSRF_HEADERS,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  }));

  if (res.status === 401 && auth && retry) {
    if (await refreshAccessToken()) return apiFetch(path, { ...options, retry: false });
    onAuthLost();
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  // Readiness returns 503 with a normal body when a dependency is down.
  if (!res.ok && !(res.status === 503 && data?.status)) {
    const err = data?.error ?? {};
    // "Request validation failed" alone does not say what to fix: show the first field's message.
    const fieldMessage = err.code === 'VALIDATION_ERROR' ? err.details?.[0]?.message : null;
    throw new ApiError(
      res.status,
      err.code ?? 'HTTP_ERROR',
      fieldMessage ?? err.message ?? res.statusText,
      err.requestId,
      err.details,
    );
  }
  return data;
}
