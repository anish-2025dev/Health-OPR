#!/usr/bin/env node
/**
 * Summary of the Trivy image scan (QA Q3). CI scans every image of the production stack
 * (deploy/oracle) and writes one JSON report per image into a folder. This script prints, per image,
 * the findings by severity split into "fix available" and "no fix yet", lists every HIGH/CRITICAL
 * finding, and appends the result to the GitHub job summary in CI.
 *
 * Only fixable HIGH/CRITICAL findings in images built from this repository fail the build (the
 * `trivy image --exit-code 1` call in .github/workflows/ci.yml); everything here is the report the
 * owner reviews.
 *
 *   node scripts/qa/trivy-summary.js <folder with trivy-*.json>
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error('Usage: node scripts/qa/trivy-summary.js <folder with Trivy JSON reports>');
  process.exit(1);
}

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'];
const rows = [];
const serious = [];

for (const file of fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()) {
  const report = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const image = report.ArtifactName ?? file;
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, { fix: 0, nofix: 0 }]));
  for (const result of report.Results ?? []) {
    for (const v of result.Vulnerabilities ?? []) {
      const severity = SEVERITIES.includes(v.Severity) ? v.Severity : 'UNKNOWN';
      const fixable = Boolean(v.FixedVersion);
      counts[severity][fixable ? 'fix' : 'nofix'] += 1;
      if (severity === 'CRITICAL' || severity === 'HIGH') {
        serious.push({
          image,
          severity,
          id: v.VulnerabilityID,
          pkg: v.PkgName,
          installed: v.InstalledVersion,
          fixed: v.FixedVersion || 'no fix yet',
          where: v.PkgPath || result.Target,
        });
      }
    }
  }
  rows.push({ image, counts });
}

const cell = ({ fix, nofix }) => (fix || nofix ? `${fix} / ${nofix}` : '0');
const lines = [
  '## Trivy image scan',
  '',
  'Counts are **fix available / no fix yet**. Images built here fail the build on fixable HIGH or',
  'CRITICAL findings (except accepted entries in `.trivyignore.yaml`); PostgreSQL and Redis are',
  'report-only (only their maintainers can rebuild them; Dependabot proposes new tags).',
  '',
  `| Image | ${SEVERITIES.join(' | ')} |`,
  `| --- | ${SEVERITIES.map(() => '---').join(' | ')} |`,
  ...rows.map((r) => `| ${r.image} | ${SEVERITIES.map((s) => cell(r.counts[s])).join(' | ')} |`),
  '',
];
if (serious.length) {
  lines.push(
    `### HIGH and CRITICAL findings (${serious.length})`,
    '',
    '| Image | Severity | ID | Package | Installed | Fixed in | Where |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...serious.map(
      (f) =>
        `| ${f.image} | ${f.severity} | ${f.id} | ${f.pkg} | ${f.installed} | ${f.fixed} | ${f.where} |`,
    ),
    '',
  );
} else {
  lines.push('No HIGH or CRITICAL findings.', '');
}

const text = lines.join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
