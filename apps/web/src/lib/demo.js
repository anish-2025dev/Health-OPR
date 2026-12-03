// DEMO2 ONLY: build-time switches for the client demo (public values, never secrets).
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';
export const DEMO_CODE = import.meta.env.VITE_DEMO_HOSPITAL_CODE || 'sunrise';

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
