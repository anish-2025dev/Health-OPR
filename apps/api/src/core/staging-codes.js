/**
 * Sign-in codes shown on screen (staging only).
 *
 * When SMS_DEMO_CODES is on, sign-in and attendance codes for the fictional sample hospital's numbers
 * (DEMO_HOSPITAL_CODE; +91 90000 00xxx, see scripts/seed-sample.js) are returned in the API response
 * (`demoCode`) and shown on screen instead of being sent by SMS. Real numbers and every other
 * hospital always use real SMS. The deploy scripts refuse this setting in production. (The setting
 * and field names keep their original "demo" spelling so existing servers need no change.)
 */
export const SAMPLE_NUMBER = /^\+919000000\d{3}$/;
export const isSampleNumber = (phone) => typeof phone === 'string' && SAMPLE_NUMBER.test(phone);

export function stagingCodesEnabled(config) {
  return Boolean(config.SMS_DEMO_CODES && config.DEMO_HOSPITAL_CODE);
}

/** Employee codes: only for the demo hospital and a demo number. */
export function stagingCodeAllowed(config, organizationSlug, phone) {
  return (
    stagingCodesEnabled(config) &&
    organizationSlug === config.DEMO_HOSPITAL_CODE &&
    isSampleNumber(phone)
  );
}
