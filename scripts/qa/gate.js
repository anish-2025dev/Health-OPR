#!/usr/bin/env node
/**
 * QA Q9: the "QA gate" job in ci.yml. Reads the results of every job it waits for (NEEDS, the
 * `needs` context as JSON), writes one summary table for the run (job summary), and fails if any job
 * failed or was cancelled. On a pull request every job must succeed (a skipped job there would be a
 * mistake in a condition, so it fails too); on pushes skipped jobs pass, because the QA jobs and,
 * after a merge into `qa`, the CI jobs do not run there.
 */
import fs from 'node:fs';

const needs = JSON.parse(process.env.NEEDS ?? '{}');
const ICON = { success: '✅', skipped: '⏭️', failure: '❌', cancelled: '🚫' };
const rows = Object.entries(needs).map(([job, { result }]) => ({ job, result }));
const pullRequest = process.env.EVENT === 'pull_request';
const allowed = pullRequest ? ['success'] : ['success', 'skipped'];
const bad = rows.filter((r) => !allowed.includes(r.result));

const lines = [
  '## QA gate',
  '',
  `Event: ${process.env.EVENT ?? 'unknown'}. ${pullRequest ? 'Every job must succeed.' : 'Every job must pass; skipped jobs are allowed on pushes.'}`,
  '',
  '| Job | Result |',
  '| --- | --- |',
  ...rows.map((r) => `| ${r.job} | ${ICON[r.result] ?? '❔'} ${r.result} |`),
  '',
  bad.length
    ? `**Blocked:** ${bad.map((r) => `${r.job} (${r.result})`).join(', ')}. Each job's own summary and report files say why.`
    : '**Passed.** Detailed reports (coverage, SonarQube, Trivy, Newman, ZAP, E2E) are in each job summary and in the run artifacts.',
];
const text = lines.join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
if (rows.length === 0) {
  console.error('qa-gate: no job results (NEEDS is empty)');
  process.exit(1);
}
process.exit(bad.length ? 1 : 0);
