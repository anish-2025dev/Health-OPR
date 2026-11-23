/**
 * Background jobs (S-8): a failing run is logged with the job name and the number of consecutive
 * failures, and the job keeps running; recovery is logged too. A job must never crash the API process.
 *
 * Alerting: after JOB_ALERT_AFTER consecutive failures (and every JOB_ALERT_AFTER failures after that)
 * the runner logs at `fatal` level with `alert: 'background_job_failing'`. Point the log platform's
 * alert rule at that field (see docs/operations/runbook.md). /health/ready also reports
 * `backgroundJobs: 'failing'` (without failing readiness: the API itself still serves requests).
 */
export const JOB_ALERT_AFTER = 3;

const states = new Map();

/** Summary for the readiness endpoint: 'ok', or 'failing' when any job is at the alert threshold. */
export function backgroundJobsHealth() {
  for (const s of states.values()) {
    if (s.consecutiveFailures >= JOB_ALERT_AFTER) return 'failing';
  }
  return 'ok';
}

/** Tests only. */
export const resetJobStates = () => {
  states.clear();
  pauses = 0;
};

// While the database is being rebuilt (the demo2 nightly reset drops and re-creates every table),
// jobs skip their ticks instead of failing against missing tables. A counter, so overlapping pauses
// only resume once every caller has resumed.
let pauses = 0;

/** Pauses every background job; returns a function that resumes them (safe to call twice). */
export function pauseBackgroundJobs() {
  pauses += 1;
  let resumed = false;
  return () => {
    if (resumed) return;
    resumed = true;
    pauses -= 1;
  };
}

export const backgroundJobsPaused = () => pauses > 0;

export function createJobRunner({ name, run, logger }) {
  const state = { consecutiveFailures: 0 };
  states.set(name, state);
  return async function tick() {
    if (pauses > 0) return; // database being rebuilt: skip this tick, not a failure
    try {
      await run();
      if (state.consecutiveFailures > 0) {
        logger.info(
          { job: name, afterFailures: state.consecutiveFailures },
          'background job recovered',
        );
      }
      state.consecutiveFailures = 0;
    } catch (err) {
      state.consecutiveFailures += 1;
      const consecutiveFailures = state.consecutiveFailures;
      logger.error({ err, job: name, consecutiveFailures }, 'background job failed');
      if (consecutiveFailures % JOB_ALERT_AFTER === 0) {
        (logger.fatal ?? logger.error)(
          { alert: 'background_job_failing', job: name, consecutiveFailures },
          'ALERT: background job keeps failing',
        );
      }
    }
  };
}

/** Runs `run` every `intervalMs`. The timer does not keep the process alive at shutdown. */
export function startIntervalJob({ name, run, logger, intervalMs }) {
  const tick = createJobRunner({ name, run, logger });
  return setInterval(tick, intervalMs).unref();
}
