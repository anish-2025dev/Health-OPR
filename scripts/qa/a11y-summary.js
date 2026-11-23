#!/usr/bin/env node
/**
 * Accessibility summary of the E2E run (Q1). Every journey runs axe (WCAG 2.1 A/AA) on the pages it
 * visits; critical violations fail the journey, the rest are recorded as test annotations. This script
 * reads e2e/report/results.json, prints one table of rules by impact and the pages they were seen on,
 * and appends it to the GitHub job summary in CI.
 *
 * Run after `npm run e2e`: npm run qa:a11y-summary
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = path.join(root, 'e2e/report/results.json');
if (!fs.existsSync(file)) {
  console.error('No E2E results found. Run `npm run e2e` first.');
  process.exit(1);
}

const rules = new Map(); // "impact|rule" -> { impact, rule, help, pages:Set, nodes }
const walk = (suite) => {
  for (const spec of suite.specs ?? [])
    for (const t of spec.tests ?? [])
      for (const a of t.annotations ?? []) {
        const impact = a.type.match(/^a11y-(\w+)$/)?.[1];
        if (!impact) continue;
        const [, page, rule, nodes, help] = a.description.match(/^(.*?): (\S+) \((\d+)\) (.*)$/);
        const key = `${impact}|${rule}`;
        const entry = rules.get(key) ?? { impact, rule, help, pages: new Set(), nodes: 0 };
        entry.pages.add(page);
        entry.nodes += Number(nodes);
        rules.set(key, entry);
      }
  for (const child of suite.suites ?? []) walk(child);
};
for (const suite of JSON.parse(fs.readFileSync(file, 'utf8')).suites) walk(suite);

const ORDER = ['critical', 'serious', 'moderate', 'minor'];
const rows = [...rules.values()].sort(
  (a, b) => ORDER.indexOf(a.impact) - ORDER.indexOf(b.impact) || b.pages.size - a.pages.size,
);
const lines = [
  '## Accessibility (axe, WCAG 2.1 A/AA) on the E2E journeys',
  '',
  rows.length === 0
    ? 'No violations found.'
    : 'Critical violations fail the journey; the others are listed here to fix over time.',
  '',
];
if (rows.length > 0) {
  lines.push(
    '| Impact | Rule | Elements | Pages | What to fix |',
    '| --- | --- | --- | --- | --- |',
  );
  for (const r of rows)
    lines.push(
      `| ${r.impact} | \`${r.rule}\` | ${r.nodes} | ${[...r.pages].sort().join(', ')} | ${r.help} |`,
    );
}
const summary = `${lines.join('\n')}\n`;
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
