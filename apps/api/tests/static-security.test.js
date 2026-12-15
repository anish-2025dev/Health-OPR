import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Static checks of the QA Q3 security tooling (docs/qa/README.md): Dependabot, Trivy, Semgrep rules,
// SonarQube, and the container hardening the scans required. CI runs the tools themselves.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// The lines of one job in a workflow file (from `  name:` to the next job).
function job(workflow, name) {
  const lines = read(workflow).split('\n');
  const start = lines.indexOf(`  ${name}:`);
  expect(start, `job ${name} in ${workflow}`).toBeGreaterThan(-1);
  const end = lines.findIndex((l, i) => i > start && /^ {2}[a-z][\w-]*:$/.test(l));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

describe('Dependabot', () => {
  const config = read('.github/dependabot.yml');
  const blocks = config.split(/\n(?= {2}- package-ecosystem:)/).slice(1);

  it('updates npm, GitHub Actions, Docker images and Compose images every week', () => {
    const ecosystems = blocks.map((b) => b.match(/package-ecosystem: (\S+)/)[1]);
    expect(ecosystems.sort()).toEqual(['docker', 'docker-compose', 'github-actions', 'npm']);
    for (const block of blocks) expect(block).toMatch(/interval: weekly/);
  });

  it('opens version-update pull requests against qa, never main', () => {
    for (const block of blocks) expect(block).toMatch(/target-branch: qa\n/);
    expect(config).not.toMatch(/target-branch: main/);
  });
});

// Owner decision 2026-12-15: CI runs on the owner's own self-hosted runner when CI_RUNNER is set.
describe('self-hosted CI runner', () => {
  const RUNNER =
    "runs-on: ${{ github.actor != 'dependabot[bot]' && vars.CI_RUNNER || 'ubuntu-latest' }}";

  it('every CI and QA job follows CI_RUNNER, and Dependabot always stays on GitHub machines', () => {
    for (const file of ['.github/workflows/ci.yml', '.github/workflows/qa.yml']) {
      const runsOn = read(file).match(/^ {4}runs-on: .*$/gm);
      expect(runsOn.length, file).toBeGreaterThan(0);
      for (const line of runsOn) expect(line.trim(), file).toBe(RUNNER);
    }
  });

  it('the cleanup hook only removes Compose stacks started from the runner work folder', () => {
    const hook = read('scripts/ci/runner-job-hook.sh');
    expect(hook).toMatch(/com\.docker\.compose\.project\.working_dir/);
    expect(hook).toContain('[[ "$dir/" == "$work/"* ]]');
    expect(hook).not.toMatch(/docker (system|volume|container) prune/);
  });
});

describe('Trivy', () => {
  const wrapper = read('scripts/qa/trivy.sh');
  const workflows = fs
    .readdirSync(path.join(root, '.github/workflows'))
    .map((f) => read(`.github/workflows/${f}`));

  it('runs from the official image pinned by digest, never the hijacked GitHub Actions', () => {
    expect(wrapper).toMatch(/TRIVY_IMAGE="aquasec\/trivy:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}"/);
    expect(wrapper).not.toMatch(/aquasec\/trivy:0\.69\.4/); // the malicious release (March 2026)
    for (const text of workflows) {
      expect(text).not.toMatch(/aquasecurity\/(trivy-action|setup-trivy)/);
    }
  });

  it('blocks CI on HIGH/CRITICAL dependency and configuration findings', () => {
    const pkg = JSON.parse(read('package.json')).scripts;
    for (const script of ['qa:trivy-deps', 'qa:trivy-config']) {
      expect(pkg[script]).toMatch(/--severity HIGH,CRITICAL/);
      expect(pkg[script]).toMatch(/--exit-code 1/);
    }
    expect(pkg['qa:trivy-deps']).toMatch(/--include-dev-deps/);
    expect(pkg['qa:trivy-config']).toMatch(/--config-check \.trivy\/checks/);
    const security = job('.github/workflows/ci.yml', 'security');
    expect(security).toMatch(/npm run qa:trivy-deps/);
    expect(security).toMatch(/npm run qa:trivy-config/);
    expect(security).toMatch(/\.trivy\/tests\/unsafe-compose/);
  });

  it('image scan: fixable HIGH/CRITICAL fail only for images built here; the rest is reported', () => {
    const deployKit = job('.github/workflows/ci.yml', 'deploy-kit');
    expect(deployKit).toMatch(/healthos-\*\)/);
    expect(deployKit).toMatch(
      /--severity HIGH,CRITICAL --ignore-unfixed[\s\\]*--ignorefile \.trivyignore\.yaml --exit-code 1/,
    );
    expect(deployKit).toMatch(/node scripts\/qa\/trivy-summary\.js trivy-images/);
    expect(deployKit).toMatch(/name: trivy-images/);
  });

  it('every accepted finding has a reason and an expiry date', () => {
    const ignore = read('.trivyignore.yaml');
    const entries = ignore.split(/\n(?= {2}- id:)/).slice(1);
    for (const entry of entries) {
      expect(entry).toMatch(/statement: /);
      expect(entry).toMatch(/expired_at: \d{4}-\d{2}-\d{2}/);
    }
  });
});

describe('containers and Compose files', () => {
  it('every image built here runs as a non-root user', () => {
    expect(read('apps/api/Dockerfile')).toMatch(/\nUSER node\n/);
    expect(read('apps/web/Dockerfile')).toMatch(/\nUSER 101\n/);
    const web = read('deploy/oracle/web.Dockerfile');
    expect(web).toMatch(/adduser [^\n]*-u 10001/);
    expect(web.trim().split('\n').at(-1)).toBe('USER caddy');
  });

  it('deploy scripts hand the Caddy volumes to that user before every start', () => {
    expect(read('deploy/oracle/scripts/lib.sh')).toMatch(
      /web_volumes_owner\(\) \{\n {2}compose run --rm --no-deps --user 0 --entrypoint chown web -R 10001:10001 \/data \/config/,
    );
    for (const script of ['update.sh', 'rollback.sh']) {
      expect(read(`deploy/oracle/scripts/${script}`)).toMatch(
        /\nweb_volumes_owner\nif compose up -d/,
      );
    }
  });

  it('the development database and Redis listen on 127.0.0.1 only', () => {
    const compose = read('docker-compose.yml');
    const ports = [...compose.matchAll(/^ {6}- '([^']+)'$/gm)].map((m) => m[1]);
    expect(ports.length).toBeGreaterThan(0);
    for (const port of ports) expect(port).toMatch(/^127\.0\.0\.1:/);
  });
});

describe('Semgrep project rules', () => {
  const rules = read('.semgrep/healthos.yml');
  const examples = read('.semgrep/healthos.js');
  const ids = [...rules.matchAll(/^ {2}- id: (\S+)$/gm)].map((m) => m[1]);
  const q3 = ids.slice(ids.indexOf('validate-request-body-with-zod'));

  it('has the rules that replace CodeQL', () => {
    expect(q3).toEqual(
      expect.arrayContaining([
        'validate-request-body-with-zod',
        'no-request-object-into-database',
        'jwt-verify-must-pin-algorithms',
        'cookie-flags-never-weakened',
        'secret-compare-must-be-constant-time',
        'no-weak-hash',
        'no-child-process-in-api',
        'no-open-redirect',
        'no-secret-in-vite-env',
        'no-statutory-literals-in-payroll',
      ]),
    );
  });

  it('every Q3 rule has a reported example and a passing example, tested in CI', () => {
    for (const id of q3) {
      expect(examples, id).toMatch(new RegExp(`// ruleid: ${id}\\n`));
      expect(examples, id).toMatch(new RegExp(`// ok: ${id}\\n`));
    }
    expect(job('.github/workflows/ci.yml', 'security')).toMatch(/npm run qa:semgrep-test/);
  });
});

describe('SonarQube', () => {
  const properties = read('sonar-project.properties');
  const script = read('scripts/qa/sonar.sh');

  it('leaves tests and test fixtures out of the analysis', () => {
    const exclusions = properties.match(/sonar\.exclusions=([\s\S]*?)\n\n/)[1];
    for (const pattern of [
      '**/*.test.js',
      '**/*.test.jsx',
      'apps/web/src/test/**',
      '**/fixtures/**',
    ]) {
      expect(exclusions).toContain(pattern);
    }
    expect(properties).not.toMatch(/^sonar\.tests=/m);
    expect(properties).not.toMatch(/apps\/api\/tests|(^|,)e2e/m);
  });

  it('uses SonarQube Cloud with SONAR_TOKEN and a temporary in-CI server without it', () => {
    const sonar = job('.github/workflows/qa.yml', 'sonar');
    expect(sonar).toMatch(/SONAR_TOKEN: \$\{\{ secrets\.SONAR_TOKEN \}\}/);
    expect(sonar).toMatch(/if: env\.SONAR_TOKEN != ''\n {8}run: scripts\/qa\/sonar\.sh cloud/);
    expect(sonar).toMatch(/if: env\.SONAR_TOKEN == ''\n {8}run: scripts\/qa\/sonar\.sh local/);
    expect(script).toMatch(/sonarcloud\.io/);
  });

  it('pins the scanner and server images by digest; the temporary server listens on localhost', () => {
    expect(script).toMatch(
      /SCANNER_IMAGE="sonarsource\/sonar-scanner-cli:[\w.]+@sha256:[0-9a-f]{64}"/,
    );
    expect(script).toMatch(/SONARQUBE_IMAGE="sonarqube:[\w.-]+-community@sha256:[0-9a-f]{64}"/);
    expect(script).toMatch(/-p 127\.0\.0\.1:9000:9000/);
    // The token is passed by name (-e SONAR_TOKEN), never as a value on a command line.
    expect(script).toMatch(/docker run [^\n]*-e SONAR_TOKEN -v/);
    expect(script).not.toMatch(/-e SONAR_TOKEN=/);
  });
});
