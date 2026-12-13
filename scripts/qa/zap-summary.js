#!/usr/bin/env node
/**
 * QA Q8 gate for the OWASP ZAP reports in qa/zap/report (*.json, ZAP traditional-json format).
 * Fails on any High-risk alert that is not accepted in qa/zap/accepted.json; Medium, Low and
 * informational alerts are reported only (owner policy, as for Trivy). Writes summary.md there,
 * prints it, and appends it to the GitHub job summary.
 *
 *   node scripts/qa/zap-summary.js [report-dir]
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] ?? 'qa/zap/report';
const accepted = JSON.parse(fs.readFileSync('qa/zap/accepted.json', 'utf8')).accepted;
const RISK = { 0: 'Informational', 1: 'Low', 2: 'Medium', 3: 'High' };

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
if (files.length === 0) {
  console.error(`zap-summary: no ZAP reports in ${dir}`);
  process.exit(1);
}

const lines = ['## OWASP ZAP (QA Q8)', ''];
let blocking = 0;
for (const file of files.sort()) {
  const report = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const alerts = (report.site ?? []).flatMap((site) =>
    (site.alerts ?? []).map((a) => ({ ...a, site: site['@name'] })),
  );
  const counts = [3, 2, 1, 0].map((r) => alerts.filter((a) => Number(a.riskcode) === r).length);
  lines.push(
    `### ${file.replace(/\.json$/, '')}`,
    '',
    `High ${counts[0]} · Medium ${counts[1]} · Low ${counts[2]} · Informational ${counts[3]}`,
    '',
  );
  if (alerts.length) {
    lines.push('| Risk | Alert | Rule | Instances | Status |', '| --- | --- | --- | --- | --- |');
    for (const a of alerts.sort((x, y) => Number(y.riskcode) - Number(x.riskcode))) {
      const ok = accepted.find((x) => String(x.pluginid) === String(a.pluginid));
      const high = Number(a.riskcode) >= 3;
      if (high && !ok) blocking++;
      const status = high ? (ok ? `accepted: ${ok.reason}` : '**blocking**') : 'reported';
      lines.push(
        `| ${RISK[a.riskcode]} | ${a.name} | ${a.pluginid} | ${a.count ?? a.instances?.length ?? ''} | ${status} |`,
      );
    }
    lines.push('');
  }
}
lines.push(
  blocking
    ? `**${blocking} High-risk alert(s) block the build.** Fix them, or accept one in qa/zap/accepted.json with a reason.`
    : 'No blocking alerts (High-risk alerts block; the rest are reported).',
);

const text = lines.join('\n');
fs.writeFileSync(path.join(dir, 'summary.md'), `${text}\n`);
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
process.exit(blocking ? 1 : 0);
