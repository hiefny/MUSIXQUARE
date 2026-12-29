import { globSync, readFileSync } from 'node:fs';
import { matchesGlob, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

import { selectLatestSuccessfulRun } from '../../../scripts/release-evidence.mts';
import { SIGNATURES_SCRIPT } from '../../../scripts/verify-registry-signatures.mts';
import criticalCoverageConfig from '../../../vitest.critical.config.ts';
import toolingCoverageConfig from '../../../vitest.tooling.config.ts';
import workerCoverageConfig from '../../../vitest.workers.config.ts';

const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
  devDependencies: Record<string, string>;
  engines: Record<string, string>;
  packageManager: string;
  scripts: Record<string, string>;
};
const toolingTsconfig = JSON.parse(readFileSync(resolve('tsconfig.tooling.json'), 'utf8')) as {
  include?: string[];
};
const ciWorkflow = readFileSync(resolve('.github/workflows/ci.yml'), 'utf8');
const e2eWorkflow = readFileSync(resolve('.github/workflows/e2e.yml'), 'utf8');

describe('CI quality and supply-chain gates', () => {
  it('keeps production candidates restricted to main', () => {
    expect(ciWorkflow).toMatch(/push:\s+branches: \[main\]/u);
    expect(ciWorkflow).toMatch(/pull_request:\s+branches: \[main\]/u);

    for (const name of [
      'Record immutable main-CI production candidate',
      'Upload immutable main-CI production candidate',
    ]) {
      const step = ciWorkflow.split('      - name: ').find((source) => source.startsWith(name));
      expect(step).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
    }
    const releaseWorkflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    expect(releaseWorkflow).toMatch(
      /validate:\s+name: Validate release candidate\s+if: github\.ref == 'refs\/heads\/main'/u,
    );

    const sha = 'a'.repeat(40);
    expect(
      selectLatestSuccessfulRun(
        {
          workflow_runs: [
            {
              id: 1,
              run_attempt: 1,
              head_sha: sha,
              head_branch: 'feature/example',
              event: 'push',
              status: 'completed',
              conclusion: 'success',
            },
          ],
        },
        { sha, event: 'push' },
      ),
    ).toBeNull();
  });

  it('runs browser smoke against the exact production candidate, apart from the deep E2E rebuild', () => {
    expect(packageJson.scripts['test:e2e:candidate']).toContain(
      '--config=playwright.candidate.config.ts',
    );
    expect(packageJson.scripts['pretest:e2e:candidate']).toBeUndefined();
    expect(packageJson.scripts.prepreview).toBeUndefined();
    expect(ciWorkflow).toContain('name: Upload production bundle for browser verification');
    expect(ciWorkflow).toContain('name: Download exact production candidate');
    expect(ciWorkflow).toContain('run: npm run test:e2e:candidate');
    const candidateJobStart = ciWorkflow.indexOf('\n  candidate:');
    const smokeJobStart = ciWorkflow.indexOf('\n  candidate-browser:');
    const criticalJobStart = ciWorkflow.indexOf('\n  browser-gate:');
    expect(candidateJobStart).toBeGreaterThan(-1);
    expect(smokeJobStart).toBeGreaterThan(candidateJobStart);
    expect(criticalJobStart).toBeGreaterThan(smokeJobStart);
    const candidateJob = ciWorkflow.slice(candidateJobStart, smokeJobStart);
    const smokeJob = ciWorkflow.slice(smokeJobStart, criticalJobStart);
    const criticalJob = ciWorkflow.slice(criticalJobStart);
    const artifactName = 'browser-production-candidate-${{ github.sha }}-${{ github.run_id }}';
    expect(candidateJob).toContain(`name: ${artifactName}`);
    expect(candidateJob).toContain('path: dist/');
    expect(candidateJob).toContain('include-hidden-files: true');
    expect(candidateJob).toMatch(
      /name: browser-production-candidate-\$\{\{ github\.sha \}\}-\$\{\{ github\.run_id \}\}\s*[\s\S]*?retention-days: 30\s*[\s\S]*?overwrite: true/,
    );
    expect(candidateJob).not.toContain(
      'browser-production-candidate-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(candidateJob).toMatch(
      /name: production-candidate-\$\{\{ github\.sha \}\}-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}[\s\S]*?retention-days: 30/u,
    );
    expect(smokeJob).toContain(`name: ${artifactName}`);
    expect(smokeJob).toContain('path: dist');
    expect(smokeJob).toContain('\n    needs: candidate\n');
    // Without its own condition a job is skipped whenever an earlier job of its
    // chain was skipped, as `changes` is on main.
    expect(smokeJob).toContain(
      "\n    if: ${{ !cancelled() && needs.candidate.result == 'success' }}\n",
    );
    expect(smokeJob).toMatch(
      /timeout-minutes: 43[\s\S]*?name: Run production candidate browser and Service Worker smoke\s*[\s\S]*?timeout-minutes: 6\s*[\s\S]*?run: npm run test:e2e:candidate/,
    );
    // The critical suite rebuilds dist, so it must never share a job with the
    // candidate; it also has no reason to wait for it.
    expect(smokeJob).not.toContain('test:e2e:critical');
    expect(criticalJob).not.toContain('test:e2e:candidate');
    expect(criticalJob).not.toContain('browser-production-candidate-');
    expect(criticalJob).toContain('\n    needs: changes\n');
    expect(criticalJob).toMatch(
      /timeout-minutes: 46[\s\S]*?name: Run critical browser paths\s*[\s\S]*?timeout-minutes: 12\s*[\s\S]*?run: npm run test:e2e:critical/,
    );

    const e2eTsconfig = readFileSync(resolve('tsconfig.e2e.json'), 'utf8');
    expect(e2eTsconfig).toContain('"playwright*.config.ts"');
  });

  it('leaves out jobs only for a documents-only pull request, never on main', () => {
    const jobs = new Map(
      ciWorkflow
        .slice(ciWorkflow.indexOf('\njobs:\n'))
        .split(/\n {2}(?=[a-z][a-z0-9-]*:\n)/u)
        .slice(1)
        .map((source) => [source.slice(0, source.indexOf(':')), source]),
    );
    const condition =
      "\n    if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}\n";
    expect(
      [...jobs].filter(([, job]) => job.includes('docs_only !=')).map(([name]) => name),
    ).toEqual(['control-package', 'release-tooling-coverage', 'candidate', 'browser-gate']);
    for (const name of [
      'control-package',
      'release-tooling-coverage',
      'candidate',
      'browser-gate',
    ]) {
      expect(jobs.get(name), name).toContain('\n    needs: changes\n');
      expect(jobs.get(name), name).toContain(condition);
    }
    // Every other job runs in any case.
    expect([...jobs].filter(([, job]) => /^ {4}if:/mu.test(job)).map(([name]) => name)).toEqual([
      'changes',
      'static',
      'control-package',
      'release-tooling-coverage',
      'candidate',
      'candidate-browser',
      'browser-gate',
    ]);
    // On main the job is skipped, its output is empty, and nothing is left out.
    const changes = jobs.get('changes');
    expect(changes).toContain("\n    if: github.event_name == 'pull_request'\n");
    expect(changes).toContain('\n          fetch-depth: 2\n');
    expect(changes).toContain('PULL_REQUEST_HEAD_SHA: ${{ github.event.pull_request.head.sha }}');
    expect(changes).toContain('run: node scripts/detect-docs-only-change.mts');
    // The guard that reads docs/ also runs outside build:checked, and a check
    // that a path filter never starts would block the merge.
    expect(jobs.get('static-types')).toContain('run: npm run guard:brand-capitalization');
    expect(ciWorkflow).not.toMatch(/^\s+paths(?:-ignore)?:/mu);
  });

  it('keeps a real WebKit Service Worker lifecycle lane enabled', () => {
    expect(packageJson.scripts['pretest:e2e:webkit-service-worker']).toBe('npm run build');
    expect(packageJson.scripts['test:e2e:webkit-service-worker']).toContain(
      '--config=playwright.webkit-service-worker.config.ts',
    );
    expect(e2eWorkflow).toContain('name: Production WebKit Service Worker lifecycle smoke');
    expect(e2eWorkflow).toContain('run: npm run test:e2e:webkit-service-worker');
  });

  it('fails both application and tooling lint on the first warning', () => {
    expect(packageJson.scripts['lint:app']).toBe('eslint src/ --max-warnings=0');
    expect(packageJson.scripts['lint:tooling']).toBe(
      'eslint --config eslint.tooling.config.ts .workshop browser cloudflare scripts e2e "*.config.ts" "eslint*.config.ts" --ignore-pattern "cloudflare/types/**" --max-warnings=0',
    );
  });

  it('lints application tests through their dedicated TypeScript profile', () => {
    const appLintConfig = readFileSync(resolve('eslint.config.ts'), 'utf8');
    expect(appLintConfig).toContain("files: ['src/**/__tests__/**/*.{cts,mts,ts,tsx}']");
    expect(appLintConfig).toContain("project: './tsconfig.test.json'");
    expect(appLintConfig).not.toContain("'src/**/__tests__/'");
  });

  it('loads both strict TypeScript ESLint configs through the pinned Node contract', () => {
    expect(packageJson.engines.node).toBe('24.22.3');
    expect(readFileSync(resolve('.node-version'), 'utf8').trim()).toBe(packageJson.engines.node);
    expect(packageJson.packageManager).toBe('npm@12.2.3');
    expect(packageJson.devDependencies.eslint).toBe('^10.15.0');
    expect(packageJson.devDependencies.jiti).toBe('2.7.0');
    expect(toolingTsconfig.include).toEqual(
      expect.arrayContaining([
        '.workshop/promo/render.ts',
        'eslint.config.ts',
        'eslint.tooling.config.ts',
      ]),
    );
    expect(toolingTsconfig.include).not.toContain('.workshop/landing/main.ts');
    expect(packageJson.scripts['typecheck:workshop-landing']).toBe(
      'tsc -p tsconfig.workshop-landing.json',
    );
    expect(packageJson.scripts.typecheck).toContain('npm run typecheck:workshop-landing');
    expect(packageJson.scripts['format:tooling']).toContain('".workshop/**/*.{ts,tsx}"');
    expect(packageJson.scripts['format:check:tooling']).toContain('".workshop/**/*.{ts,tsx}"');
    expect(packageJson.scripts['format:tooling']).toContain('"*.{mts,ts,json}"');
    expect(packageJson.scripts['format:check:tooling']).toContain('"*.{mts,ts,json}"');
    expect(packageJson.scripts['format:app']).toBe('prettier --write "src/**/*.{cts,mts,ts,tsx}"');
    expect(packageJson.scripts['format:check:app']).toBe(
      'prettier --check "src/**/*.{cts,mts,ts,tsx}"',
    );
    expect(packageJson.scripts['format:tooling']).not.toContain('js,mjs');
    expect(packageJson.scripts['format:check:tooling']).not.toContain('js,mjs');
  });

  it('keeps the permanent zero-JavaScript guards in checked builds and typechecks', () => {
    expect(packageJson.scripts['guard:authored-js-inventory']).toBe(
      'node scripts/check-authored-js-inventory.mts',
    );
    expect(packageJson.scripts['guard:authored-inline-js']).toBe(
      'node scripts/check-authored-inline-js-inventory.mts',
    );
    expect(packageJson.scripts['guard:typescript-diagnostics']).toBeUndefined();
    expect(packageJson.scripts['guard:declaration-ownership']).toBe(
      'node scripts/check-typescript-declaration-ownership.mts',
    );
    expect(packageJson.scripts['guard:typescript-project-coverage']).toBe(
      'node scripts/check-typescript-project-coverage.mts',
    );
    expect(packageJson.scripts['guard:script-module-exports']).toBeUndefined();
    for (const scriptName of ['build:checked', 'typecheck']) {
      const command = packageJson.scripts[scriptName];
      expect(command).toContain('npm run guard:authored-js-inventory');
      expect(command).toContain('npm run guard:authored-inline-js');
      expect(command).not.toContain('guard:typescript-diagnostics');
      expect(command).toContain('npm run guard:declaration-ownership');
      expect(command).toContain('npm run guard:typescript-project-coverage');
    }
  });

  it('guards and typechecks TS-backed classic browser runtime assets', () => {
    expect(packageJson.scripts['guard:classic-runtime']).toBe(
      'node scripts/check-classic-runtime-assets.mts',
    );
    expect(packageJson.scripts['typecheck:browser-classic']).toBe(
      'tsc -p tsconfig.browser-classic.json',
    );
    for (const scriptName of ['build:checked', 'typecheck']) {
      expect(packageJson.scripts[scriptName]).toContain('npm run guard:classic-runtime');
    }
    expect(packageJson.scripts.typecheck).toContain('npm run typecheck:browser-classic');
    expect(packageJson.scripts['check:public-runtime']).toBeUndefined();
    expect(ciWorkflow).not.toContain('check:public-runtime');
  });

  it('guards and typechecks the TS-backed stable service-worker asset', () => {
    expect(packageJson.scripts['guard:service-worker']).toBe(
      'node scripts/check-service-worker-asset.mts',
    );
    expect(packageJson.scripts['guard:service-worker-build']).toBe(
      'node scripts/check-service-worker-asset.mts --dist',
    );
    expect(packageJson.scripts['typecheck:service-worker']).toBe(
      'tsc -p tsconfig.service-worker.json',
    );
    expect(packageJson.scripts['build:checked']).toContain('npm run guard:service-worker');
    expect(packageJson.scripts['build:checked']).toContain('npm run guard:service-worker-build');
    expect(packageJson.scripts.typecheck).toContain('npm run guard:service-worker');
    expect(packageJson.scripts.typecheck).toContain('npm run typecheck:service-worker');
  });

  it('verifies registry signatures independently of the vulnerability audit', () => {
    expect(packageJson.scripts['security:signatures']).toBe('npm audit signatures');
    // Owner decision 2026-11-18: CI blocks on high advisories in what the App
    // ships, and leaves the build and test tools (devDependencies) to the
    // Dependabot alerts. The script itself stays the full audit for local runs.
    expect(packageJson.scripts['security:audit']).toBe('npm audit --audit-level=high');
    expect(ciWorkflow).toContain('run: npm run security:audit -- --omit=dev');

    // CI runs the same package.json script through the wrapper that retries
    // only network and registry-server faults and the registry's non-JSON
    // attestation answer, right after the audit and in the same job.
    expect(SIGNATURES_SCRIPT).toBe('security:signatures');
    const step = ciWorkflow
      .split('      - name: ')
      .find((source) => source.startsWith('Verify dependency registry signatures'));
    expect(step).toContain('run: node scripts/verify-registry-signatures.mts');
    expect(ciWorkflow).not.toContain('run: npm run security:signatures');
    const jobStart = ciWorkflow.indexOf('\n  static-types:');
    const auditIndex = ciWorkflow.indexOf('run: npm run security:audit -- --omit=dev');
    const signaturesIndex = ciWorkflow.indexOf('run: node scripts/verify-registry-signatures.mts');
    expect(jobStart).toBeGreaterThan(-1);
    expect(auditIndex).toBeGreaterThan(jobStart);
    expect(signaturesIndex).toBeGreaterThan(auditIndex);
    expect(signaturesIndex).toBeLessThan(ciWorkflow.indexOf('\n  static-style:'));
  });

  it('keeps production Worker runtime modules inside a dedicated coverage ratchet', () => {
    expect(packageJson.scripts['test:coverage:workers']).toBe(
      'vitest run --coverage --config vitest.workers.config.ts',
    );
    expect(ciWorkflow).toContain('name: Worker runtime coverage');
    expect(ciWorkflow).toContain('run: npm run test:coverage:workers');

    const workerCoverage = readFileSync(resolve('vitest.workers.config.ts'), 'utf8');
    expect(workerCoverage).toContain("include: ['cloudflare/**/*.ts']");
    expect(workerCoverage).not.toContain('{js,ts}');
    expect(workerCoverage).toContain(
      "exclude: ['cloudflare/**/*.d.ts', 'cloudflare/**/*.contract.ts']",
    );
    expect(workerCoverage).toContain("'cloudflare/app-worker.ts'");
    expect(workerCoverage).toContain("'cloudflare/pro-room-worker.ts'");
    expect(workerCoverage).toContain("'cloudflare/signaling-worker.ts'");
    expect(workerCoverage).toContain(
      "'src/core/__tests__/cloudflare-signaling-http-bridge.test.ts'",
    );
  });

  it('runs every suite that directly references Worker runtime code inside the Worker coverage ratchet', () => {
    const include = workerCoverageConfig.test?.include ?? [];
    expect(include.length).toBeGreaterThan(0);
    // fs.globSync returns backslash paths on Windows; the include globs use '/'.
    const testFiles = globSync('src/**/__tests__/**/*.test.ts')
      .map((file) => file.split(sep).join('/'))
      .filter((file) => !file.includes('/fixtures/'))
      .sort();
    // Any relative cloudflare/*.ts literal in the suite itself counts: static
    // imports, import() calls, variable import paths and vi.mock targets all
    // load Worker code. Type-only imports are erased, and SQL schema or
    // repo-relative source reads never execute it.
    //
    // Deliberate blind spot: suites that reach Worker code only through another
    // module are not detected and do not belong in this profile. Today those are
    // the in-process CLI suites (scripts/developer-api-key.mts and
    // scripts/issue-pro-room-activation-claim.mts) and the app suites that load
    // cloudflare/display-name-policy.ts through src/account/nickname.ts or
    // src/pro-room/api.ts. The Worker modules they touch keep focused suites here.
    const workerRuntimePath = /['"](?:\.\.\/)+cloudflare\/[\w.-]+\.ts['"]/u;
    const typeOnlyImport = /^\s*import\s+type\s[^;]+;/gmu;
    const workerSuites = testFiles.filter((file) =>
      workerRuntimePath.test(readFileSync(file, 'utf8').replace(typeOnlyImport, '')),
    );
    expect(workerSuites.length).toBeGreaterThan(0);

    const isListed = (file: string) => include.some((pattern) => matchesGlob(file, pattern));
    expect(workerSuites.filter((file) => !isListed(file))).toEqual([]);
    // A brace list matches when any one alternative does, so expand every
    // alternative first: a renamed or deleted suite must not hide in a list.
    const expandBraces = (pattern: string): string[] => {
      const group = /\{([^{}]*)\}/u.exec(pattern);
      if (!group) return [pattern];
      const before = pattern.slice(0, group.index);
      const after = pattern.slice(group.index + group[0].length);
      return group[1]!
        .split(',')
        .flatMap((alternative) => expandBraces(`${before}${alternative}${after}`));
    };
    expect(expandBraces('a/{b,c}/{d,e}.ts')).toEqual([
      'a/b/d.ts',
      'a/b/e.ts',
      'a/c/d.ts',
      'a/c/e.ts',
    ]);
    expect(
      include
        .flatMap(expandBraces)
        .filter((pattern) => !testFiles.some((file) => matchesGlob(file, pattern))),
    ).toEqual([]);
  });

  it('keeps extracted PRO playback authority inside the critical coverage ratchet', () => {
    const coverage = criticalCoverageConfig.test?.coverage as {
      include?: string[];
      thresholds?: Record<
        string,
        number | { statements: number; branches: number; functions: number; lines: number }
      >;
    };

    expect(coverage.include).toContain('src/pro-room/playback-controller.ts');
    expect(coverage.include).toContain('src/pro-room/persisted-resource-lane.ts');
    // Code extracted from runtime.ts stays inside the pre-extraction
    // logical-unit floor and also keeps its own independent floor.
    expect(
      coverage.thresholds?.[
        'src/pro-room/{runtime,playback-controller,persisted-resource-lane}.ts'
      ],
    ).toEqual({
      statements: 66,
      branches: 58,
      functions: 69,
      lines: 70,
    });
    expect(coverage.thresholds?.['src/pro-room/playback-controller.ts']).toEqual({
      statements: 80,
      branches: 72,
      functions: 87,
      lines: 85,
    });
    expect(coverage.thresholds?.['src/pro-room/persisted-resource-lane.ts']).toEqual({
      statements: 99,
      branches: 99,
      functions: 99,
      lines: 99,
    });
  });

  it('keeps high-risk release tooling inside an independent read-only coverage ratchet', () => {
    expect(packageJson.scripts['test:coverage:tooling']).toBe(
      'vitest run --coverage --config vitest.tooling.config.ts',
    );
    const jobStart = ciWorkflow.indexOf('\n  release-tooling-coverage:');
    const jobEnd = ciWorkflow.indexOf('\n  candidate:', jobStart);
    expect(jobStart).toBeGreaterThan(-1);
    expect(jobEnd).toBeGreaterThan(jobStart);
    const job = ciWorkflow.slice(jobStart, jobEnd);
    expect(job).toContain('name: Release tooling coverage');
    expect(job).toContain('fetch-depth: 0');
    expect(job).toContain('run: npm run test:coverage:tooling');
    expect(job).toContain('\n    needs: changes\n');
    expect(job).not.toContain('environment:');
    expect(job).not.toContain('secrets.');

    expect(toolingCoverageConfig.test?.include).toEqual([
      'src/core/__tests__/app-build-floor-script.test.ts',
      'src/core/__tests__/apply-translation-suggestions.test.ts',
      'src/core/__tests__/d1-migration-contract.test.ts',
      'src/core/__tests__/durable-object-migration-contract.test.ts',
      'src/core/__tests__/emergency-deploy-guard.test.ts',
      'src/core/__tests__/emergency-deploy-orchestrator.test.ts',
      'src/core/__tests__/ops-drift-audit.test.ts',
      'src/core/__tests__/release-deployment-state.test.ts',
      'src/core/__tests__/release-evidence.test.ts',
      'src/core/__tests__/release-identity.test.ts',
      'src/core/__tests__/release-manifest.test.ts',
      'src/core/__tests__/release-r2-policy-state.test.ts',
      'src/core/__tests__/release-signaling-domain-state.test.ts',
      'src/core/__tests__/release-worker-floor-state.test.ts',
    ]);
    const coverage = toolingCoverageConfig.test?.coverage as {
      include?: string[];
      thresholds?: Record<
        string,
        number | { statements: number; branches: number; functions: number; lines: number }
      >;
    };
    const coveredScripts = [
      'scripts/app-build-floor.mts',
      'scripts/apply-translation-suggestions.mts',
      'scripts/audit-ops-drift.mts',
      'scripts/check-d1-migration-contract.mts',
      'scripts/check-durable-object-migration-contract.mts',
      'scripts/emergency-deploy.mts',
      'scripts/guard-emergency-deploy.mts',
      'scripts/lib/bounded-response.mts',
      'scripts/lib/json.mts',
      'scripts/lib/release-targets.mts',
      'scripts/lib/toml-text.mts',
      'scripts/release-deployment-state.mts',
      'scripts/release-evidence.mts',
      'scripts/release-identity.mts',
      'scripts/release-manifest.mts',
      'scripts/release-r2-policy-state.mts',
      'scripts/release-signaling-domain-state.mts',
      'scripts/release-worker-floor-state.mts',
    ];
    expect(coverage.include).toEqual(coveredScripts);
    expect(coverage.thresholds).toEqual({
      statements: 74,
      branches: 68,
      functions: 85,
      lines: 75,
      'scripts/app-build-floor.mts': {
        statements: 85,
        branches: 80,
        functions: 76,
        lines: 88,
      },
      'scripts/audit-ops-drift.mts': {
        statements: 72,
        branches: 71,
        functions: 82,
        lines: 73,
      },
      'scripts/check-d1-migration-contract.mts': {
        statements: 79,
        branches: 74,
        functions: 95,
        lines: 80,
      },
      'scripts/check-durable-object-migration-contract.mts': {
        statements: 80,
        branches: 77,
        functions: 95,
        lines: 82,
      },
      'scripts/emergency-deploy.mts': {
        statements: 81,
        branches: 82,
        functions: 82,
        lines: 81,
      },
      'scripts/guard-emergency-deploy.mts': {
        statements: 70,
        branches: 57,
        functions: 65,
        lines: 72,
      },
      'scripts/lib/bounded-response.mts': {
        statements: 87,
        branches: 77,
        functions: 80,
        lines: 91,
      },
      'scripts/release-deployment-state.mts': {
        statements: 70,
        branches: 60,
        functions: 83,
        lines: 71,
      },
      'scripts/release-evidence.mts': {
        statements: 78,
        branches: 62,
        functions: 84,
        lines: 78,
      },
      'scripts/release-identity.mts': {
        statements: 77,
        branches: 78,
        functions: 74,
        lines: 80,
      },
      'scripts/release-manifest.mts': {
        statements: 69,
        branches: 68,
        functions: 79,
        lines: 70,
      },
      'scripts/release-r2-policy-state.mts': {
        statements: 74,
        branches: 61,
        functions: 87,
        lines: 75,
      },
      'scripts/release-signaling-domain-state.mts': {
        statements: 73,
        branches: 72,
        functions: 76,
        lines: 77,
      },
      'scripts/release-worker-floor-state.mts': {
        statements: 81,
        branches: 74,
        functions: 83,
        lines: 81,
      },
    });
  });

  it('typechecks every Vitest configuration used by the quality gates', () => {
    expect(toolingTsconfig.include).toEqual(
      expect.arrayContaining([
        'vitest.config.ts',
        'vitest.critical.config.ts',
        'vitest.tooling.config.ts',
        'vitest.workers.config.ts',
      ]),
    );
  });

  it('does not relabel the installed Wrangler version with a CI constant', () => {
    const releaseManifest = readFileSync(resolve('scripts/release-manifest.mts'), 'utf8');
    const releaseWorkflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    expect(ciWorkflow).not.toContain('WRANGLER_VERSION:');
    expect(releaseManifest).toContain('wrangler: installedWranglerVersion()');
    expect(releaseManifest).not.toContain('DEFAULT_WRANGLER_VERSION');
    expect(releaseWorkflow).toContain(
      'wrangler_version="$(node scripts/print-wrangler-version.mts)"',
    );
    expect(releaseWorkflow).not.toContain('node -p');
  });
});
