// DEMO2 ONLY: build-time switches for the client demo (public values, never secrets).
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';
export const DEMO_CODE = import.meta.env.VITE_DEMO_HOSPITAL_CODE || 'demo2';
