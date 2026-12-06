import { AppError } from '../core/errors.js';

/**
 * DEMO2 ONLY (never port to main): protects the shared sign-ins of the public demo.
 *
 * Every visitor uses the same demo logins, so one visitor must not be able to change a password, lock
 * an account with wrong passwords, change roles, or suspend the demo hospital for everyone else.
 * Active only when DEMO_RESET_DAILY is on (the demo deployment). Hospitals that visitors create in the
 * platform console are not protected and stay fully editable.
 *
 * Protected:
 * - every staff user of the demo hospital (organization code === DEMO_HOSPITAL_CODE);
 * - platform admins whose email ends with `@<DEMO_HOSPITAL_CODE>.test` (the seeded console login);
 * - platform changes that target the demo hospital itself.
 */
export const DEMO_PROTECTED_MESSAGE =
  'This shared sign-in cannot be changed. Create your own hospital in the platform console to try this.';

const active = (config) => Boolean(config?.DEMO_RESET_DAILY && config?.DEMO_HOSPITAL_CODE);

/** True when the organization code (slug) is the shared demo hospital's. */
export function isProtectedOrganization(config, slug) {
  return active(config) && typeof slug === 'string' && slug === config.DEMO_HOSPITAL_CODE;
}

/** True when a platform admin's email is the seeded shared console login. */
export function isProtectedPlatformEmail(config, email) {
  return (
    active(config) &&
    typeof email === 'string' &&
    email.trim().toLowerCase().endsWith(`@${config.DEMO_HOSPITAL_CODE}.test`)
  );
}

export function demoProtected() {
  return new AppError(403, 'DEMO_PROTECTED', DEMO_PROTECTED_MESSAGE);
}

/** Throws 403 DEMO_PROTECTED when the condition holds. */
export function refuseIfProtected(condition) {
  if (condition) throw demoProtected();
}
