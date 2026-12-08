/**
 * Where the fictional sample hospital (scripts/seed-sample.js) may be created (owner decision D5,
 * 2026-12-07): development and test freely; staging only with --allow-deployed; production never.
 * The sample adds made-up patients, bills, stock and other hospitals, which must never sit next to
 * a real hospital's records.
 */
export function sampleSeedRefusal(appEnv, allowDeployed) {
  if (appEnv === 'development' || appEnv === 'test') return null;
  if (appEnv === 'staging') {
    return allowDeployed
      ? null
      : 'APP_ENV is staging. To create the fictional sample hospital here, run again with --allow-deployed.';
  }
  return `APP_ENV is ${appEnv}. The fictional sample hospital is never created in production.`;
}
