#!/usr/bin/env node
/**
 * QA guard and test inventory (Q0).
 *
 * 1. Every unit/component test file of apps/api and apps/web must be listed in exactly one domain
 *    script (`test:<domain>`), and every listed file must exist. The domains come from the product
 *    catalog (`scripts/products.js`, plan M6f): one per product, plus `platform`; every domain needs
 *    its script in both workspaces and the root, and every product its web folder. The CI domain
 *    jobs run those lists, so a file missing from them would silently skip that signal.
 * 2. Prints an inventory of test files per layer, and appends it to the GitHub job summary in CI.
 *
 * Run: npm run qa:check-tests
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG, TEST_DOMAINS as DOMAINS } from '../products.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Recursively lists files under `dir` (relative to `base`) whose names match `pattern`. */
function listFiles(base, dir, pattern) {
  const start = path.join(base, dir);
  if (!fs.existsSync(start)) return [];
  const out = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('dist')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (pattern.test(entry.name))
        out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  };
  walk(start);
  return out.sort();
}

const scriptsOf = (dir) =>
  JSON.parse(fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8')).scripts;

function domainLists(workspace) {
  const pkg = { scripts: scriptsOf(workspace) };
  return Object.fromEntries(
    DOMAINS.map((domain) => {
      const script = pkg.scripts[`test:${domain}`] ?? '';
      return [domain, script.split(/\s+/).filter((token) => /\.test\.jsx?$/.test(token))];
    }),
  );
}

const TEST_FILE = /\.test\.jsx?$/;
const workspaces = [
  {
    name: 'apps/api',
    files: listFiles(path.join(root, 'apps/api'), 'tests', TEST_FILE).filter(
      (file) => !file.startsWith('tests/integration/'),
    ),
  },
  { name: 'apps/web', files: listFiles(path.join(root, 'apps/web'), 'src', TEST_FILE) },
];

const problems = [];
for (const dir of ['.', 'apps/api', 'apps/web']) {
  const scripts = scriptsOf(dir);
  for (const domain of DOMAINS) {
    if (!scripts[`test:${domain}`]) problems.push(`${dir}/package.json has no test:${domain}`);
  }
}
for (const { key } of CATALOG) {
  for (const file of ['manifest.js', 'routes.jsx']) {
    if (!fs.existsSync(path.join(root, 'apps/web/src/products', key, file))) {
      problems.push(`product ${key} has no apps/web/src/products/${key}/${file}`);
    }
  }
}
for (const { name, files } of workspaces) {
  const lists = domainLists(name);
  for (const file of files) {
    const owners = DOMAINS.filter((domain) => lists[domain].includes(file));
    if (owners.length === 0) problems.push(`${name}/${file} is in no domain test list`);
    if (owners.length > 1) problems.push(`${name}/${file} is in more than one list: ${owners}`);
  }
  for (const domain of DOMAINS) {
    for (const file of lists[domain]) {
      if (!files.includes(file)) problems.push(`${name} test:${domain} lists missing file ${file}`);
    }
  }
}

const inventory = [
  ['API unit', workspaces[0].files.length],
  ['Web unit/component', workspaces[1].files.length],
  [
    'API integration (real PostgreSQL)',
    listFiles(path.join(root, 'apps/api'), 'tests/integration', TEST_FILE).length,
  ],
  ['Browser E2E (Playwright)', listFiles(path.join(root, 'e2e'), 'tests', /\.spec\.js$/).length],
];

const summary = [
  '## Test inventory (files per layer)',
  '',
  '| Layer | Files |',
  '| --- | --- |',
  ...inventory.map(([layer, count]) => `| ${layer} | ${count} |`),
  '',
  problems.length === 0
    ? 'Every unit test file is in exactly one domain list.'
    : `**${problems.length} domain-list problem(s):**\n\n${problems.map((p) => `- ${p}`).join('\n')}`,
  '',
].join('\n');

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (problems.length > 0) process.exit(1);
