// DEMO2 ONLY: build-time switches for the client demo (public values, never secrets).
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';
// The hospital code changed from demo2 to sunrise on 2026-12-03; an old value still set on the
// Render service is read as the new code (the API does the same, see config/env.js).
const configuredCode = (import.meta.env.VITE_DEMO_HOSPITAL_CODE || '').trim().toLowerCase();
export const DEMO_CODE = !configuredCode || configuredCode === 'demo2' ? 'sunrise' : configuredCode;

/**
 * Address of the patient website. The single-service demo serves it from this same site under
 * VITE_PATIENT_PATH (e.g. /patient), so no address has to be configured; otherwise
 * VITE_PATIENT_SITE_URL, then `fallback`.
 */
export function patientSiteUrl(fallback) {
  const explicit = import.meta.env.VITE_PATIENT_SITE_URL;
  const path = import.meta.env.VITE_PATIENT_PATH;
  const base = explicit || (path ? `${window.location.origin}${path}` : fallback);
  return base.replace(/\/$/, '');
}
