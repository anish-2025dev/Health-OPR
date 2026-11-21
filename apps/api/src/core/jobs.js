/**
 * Background jobs (S-8): a failing run is logged with the job name and the number of consecutive
 * failures (so repeated failures can be alerted on), and the job keeps running; recovery is logged too.
 * A job must never crash the API process.
 */
export function createJobRunner({ name, run, logger }) {
  let consecutiveFailures = 0;
  return async function tick() {
    try {
      await run();
      if (consecutiveFailures > 0) {
        logger.info({ job: name, afterFailures: consecutiveFailures }, 'background job recovered');
      }
      consecutiveFailures = 0;
    } catch (err) {
      consecutiveFailures += 1;
      logger.error({ err, job: name, consecutiveFailures }, 'background job failed');
    }
  };
}

/** Runs `run` every `intervalMs`. The timer does not keep the process alive at shutdown. */
export function startIntervalJob({ name, run, logger, intervalMs }) {
  const tick = createJobRunner({ name, run, logger });
  return setInterval(tick, intervalMs).unref();
}
