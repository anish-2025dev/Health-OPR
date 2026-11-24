#!/usr/bin/env node
/**
 * Summary of the temporary in-CI SonarQube analysis (QA Q3; scripts/qa/sonar.sh local). Reads the
 * API answers saved in a folder (quality-gate.json, measures.json, issues.json with one page per line,
 * hotspots.json), writes summary.md there, prints it, and appends it to the GitHub job summary.
 *
 *   node scripts/qa/sonar-summary.js sonar-report
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

const gate = read('quality-gate.json').projectStatus ?? {};
const measures = Object.fromEntries(
  (read('measures.json').component?.measures ?? []).map((m) => [m.metric, m.value]),
);
const issues = fs
  .readFileSync(path.join(dir, 'issues.json'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .flatMap((line) => JSON.parse(line).issues ?? []);
const hotspots = read('hotspots.json').hotspots ?? [];

const RATING = { '1.0': 'A', '2.0': 'B', '3.0': 'C', '4.0': 'D', '5.0': 'E' };
const count = (list, key) =>
  list.reduce((acc, item) => ({ ...acc, [item[key]]: (acc[item[key]] ?? 0) + 1 }), {});
const byType = count(issues, 'type');
const bySeverity = count(issues, 'severity');

const worst = issues
  .filter((i) => ['BLOCKER', 'CRITICAL'].includes(i.severity) || i.type === 'VULNERABILITY')
  .slice(0, 50);

const lines = [
  '## SonarQube (temporary server in CI)',
  '',
  'Runs until the `SONAR_TOKEN` secret is set; then the same analysis goes to SonarQube Cloud.',
  'Report only: the quality gate is shown, not enforced.',
  '',
  `**Quality gate:** ${gate.status ?? 'unknown'}`,
  '',
  '| Lines of code | Bugs | Vulnerabilities | Security hotspots | Code smells | Coverage | Duplication |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  `| ${measures.ncloc ?? '?'} | ${measures.bugs ?? '?'} (${RATING[measures.reliability_rating] ?? '?'}) | ${measures.vulnerabilities ?? '?'} (${RATING[measures.security_rating] ?? '?'}) | ${hotspots.length} | ${measures.code_smells ?? '?'} (${RATING[measures.sqale_rating] ?? '?'}) | ${measures.coverage ?? '?'}% | ${measures.duplicated_lines_density ?? '?'}% |`,
  '',
  `Open issues: ${issues.length} — by type ${JSON.stringify(byType)}, by severity ${JSON.stringify(bySeverity)}.`,
  '',
];
if (worst.length) {
  lines.push(
    '### Blocker, critical and vulnerability issues',
    '',
    '| Severity | Type | Rule | File | Line | Message |',
    '| --- | --- | --- | --- | --- | --- |',
    ...worst.map(
      (i) =>
        `| ${i.severity} | ${i.type} | ${i.rule} | ${i.component.split(':').slice(1).join(':')} | ${i.line ?? ''} | ${String(i.message).replaceAll('|', '\\|')} |`,
    ),
    '',
  );
}
if (hotspots.length) {
  lines.push(
    '### Security hotspots (to review)',
    '',
    '| Category | File | Line | Message |',
    '| --- | --- | --- | --- |',
    ...hotspots
      .slice(0, 50)
      .map(
        (h) =>
          `| ${h.securityCategory} | ${h.component.split(':').slice(1).join(':')} | ${h.line ?? ''} | ${String(h.message).replaceAll('|', '\\|')} |`,
      ),
    '',
  );
}

const text = lines.join('\n');
fs.writeFileSync(path.join(dir, 'summary.md'), `${text}\n`);
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
