import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  attemptedStates,
  captureDeploymentCheckpoint,
  changedAppRuntimeDependencies,
  changedRuntimePaths,
  EMERGENCY_EXTERNAL_STATE_PATHS,
  contractCutoverRequiresForwardRepair,
  npmInvocation,
  preflight,
  productionVersion,
  queryCurrent,
  recheckPartialReleaseCompatibility,
  recordCurrentDeployment,
  recordCurrentForMode,
  releaseGitSha,
  releaseTargetWorkers,
  runtimePathsForWorker,
  retrySync,
  runRollbackWithRetry,
  rollback,
  rollbackDisposition,
  rollbackDependencyBlock,
  rollbackDeploymentMessage,
  rollbackSkipTargets,
  verifyPartialReleaseCompatibility,
  verifyEmergencyCodeOnly,
  verifyCurrentRelease,
  verifyRecoveryBoundary,
  verifyProductionVersion,
} from '../../../scripts/release-deployment-state.mts';
import { emergencyDeploymentPlan } from '../../../scripts/emergency-deploy.mts';
import { releaseRecoverySkipTargets } from '../../../scripts/release-recovery-plan.mts';

const SCRIPT_PATH = resolve('scripts/release-deployment-state.mts');
const CANONICAL_RELEASE_MESSAGE = `git:${'a'.repeat(40)}`;
const temporaryDirectories: string[] = [];
const jqExecutable = process.env.MXQR_TEST_JQ_PATH || 'jq';
const jqAvailable = spawnSync(jqExecutable, ['--version'], { encoding: 'utf8' }).status === 0;

function createDirectory(): string {
  const directory = mkdtempSync(resolve(tmpdir(), 'mxqr-release-deployment-'));
  temporaryDirectories.push(directory);
  return directory;
}

function deployment(versionId: string, message = CANONICAL_RELEASE_MESSAGE, createdOn?: string) {
  return {
    id: `deployment-${versionId}`,
    annotations: { 'workers/message': message },
    versions: [{ version_id: versionId, percentage: 100 }],
    ...(createdOn ? { created_on: createdOn } : {}),
  };
}

const BASELINE_RELEASE_MESSAGE = `git:${'b'.repeat(40)}`;
// Creation times in the order a release meets them: an earlier deployment, the
// captured baseline, this release's own deployment, and one made after it.
const OLDER_CREATED_ON = '2026-11-18T18:20:27.936540Z';
const BASELINE_CREATED_ON = '2026-11-19T09:00:00.000000Z';
const RELEASE_CREATED_ON = '2026-11-20T00:42:06.247097Z';
const NEWER_CREATED_ON = '2026-11-20T00:43:00.000000Z';

function deploymentRead(payload: ReturnType<typeof deployment>) {
  return {
    deployment: payload,
    deploymentId: payload.id,
    versionId: payload.versions[0]!.version_id,
    message: payload.annotations['workers/message'],
    createdOn: payload.created_on ?? null,
  };
}

// Answers each production read with the next payload and keeps repeating the
// last one, the way a lagging Cloudflare deployments list keeps answering.
function sequencedDeploymentQuery(payloads: ReadonlyArray<ReturnType<typeof deployment>>) {
  const reads: string[] = [];
  const query = (target: string) => {
    const payload = payloads[Math.min(reads.length, payloads.length - 1)]!;
    reads.push(`${target}:${payload.id}`);
    return deploymentRead(payload);
  };
  return { query, reads };
}

function recordingRetry(maxAttempts: number) {
  const delays: number[] = [];
  return {
    delays,
    retry: {
      maxAttempts,
      baseDelayMs: 5,
      maxDelayMs: 10,
      sleep: (delayMs: number) => delays.push(delayMs),
      onRetry: () => undefined,
    },
  };
}

function runScript(
  args: string[],
  environment: Record<string, string> = {},
): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...environment },
  });
}

// Prepares and marks an attempted release whose captured baseline carries an
// earlier release's message and creation time, as a production baseline does.
function prepareAttemptedRelease(target: string, baselineCreatedOn = BASELINE_CREATED_ON): string {
  const directory = createDirectory();
  writeFileSync(
    resolve(directory, `${target}-before.json`),
    JSON.stringify(deployment('before', BASELINE_RELEASE_MESSAGE, baselineCreatedOn)),
  );
  const prepared = runScript(['prepare', target, directory], {
    RELEASE_MESSAGE: CANONICAL_RELEASE_MESSAGE,
  });
  expect(prepared.status, String(prepared.stderr)).toBe(0);
  expect(runScript(['attempt', target, directory]).status).toBe(0);
  return directory;
}

// Writes the state a recorded, release-owned deployment leaves for final
// verification: its captured baseline and the deployment it recorded.
function writeRecordedState(directory: string, target: string, versionId: string): void {
  writeFileSync(
    resolve(directory, `${target}-state.json`),
    JSON.stringify({
      schemaVersion: 1,
      target,
      config: `cloudflare/wrangler.${target}.toml`,
      attempted: true,
      ownedByRelease: true,
      beforeDeploymentId: `deployment-${target}-before`,
      beforeVersionId: `${target}-before`,
      beforeCreatedOn: BASELINE_CREATED_ON,
      releaseMessage: CANONICAL_RELEASE_MESSAGE,
      afterDeploymentId: `deployment-${versionId}`,
      afterVersionId: versionId,
      afterCreatedOn: RELEASE_CREATED_ON,
    }),
  );
}

function readFinalVerification(directory: string): {
  status: string;
  results: Array<Record<string, unknown>>;
} {
  return JSON.parse(readFileSync(resolve(directory, 'final-verification-report.json'), 'utf8')) as {
    status: string;
    results: Array<Record<string, unknown>>;
  };
}

function readState(directory: string, target: string): Record<string, unknown> {
  return JSON.parse(readFileSync(resolve(directory, `${target}-state.json`), 'utf8')) as Record<
    string,
    unknown
  >;
}

function workflowStepSource(workflow: string, name: string): string {
  const marker = `      - name: ${name}`;
  const start = workflow.indexOf(marker);
  if (start < 0) throw new Error(`Workflow step is missing: ${name}`);
  const next = workflow.indexOf('\n      - name:', start + marker.length);
  return workflow.slice(start, next < 0 ? workflow.length : next);
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

describe('release deployment rollback state', () => {
  it.skipIf(!jqAvailable && !process.env.CI)(
    'classifies the exact coherent commit marker only from a complete GitHub inventory',
    () => {
      const workflow = readFileSync(resolve('.github/workflows/release-recovery.yml'), 'utf8');
      const step = workflowStepSource(workflow, 'Classify coherent-production marker');
      expect(step).toContain('artifacts?per_page=100&name=${artifact_name}');
      expect(step).toContain(")\" || artifact_state='indeterminate'");
      const classifier = step.match(
        /jq -er --arg name "\$artifact_name"\s+\\\s+'([\s\S]*?)'\s+\\/u,
      )?.[1];
      expect(classifier).toBeDefined();
      const name = `production-commit-${'a'.repeat(40)}-123-2`;
      const exact = { name, expired: false };
      for (const [payload, expected] of [
        [{ total_count: 0, artifacts: [] }, 'absent'],
        [{ total_count: 1, artifacts: [exact] }, 'committed'],
        [{ total_count: 2, artifacts: [exact, exact] }, 'indeterminate'],
        [
          {
            total_count: 101,
            artifacts: Array.from({ length: 100 }, (_, index) => ({
              name: `prior-attempt-${index}`,
              expired: false,
            })),
          },
          'indeterminate',
        ],
        [{ total_count: 1, artifacts: [] }, 'indeterminate'],
        [{ total_count: 0, artifacts: [exact] }, 'indeterminate'],
        [{ total_count: '0', artifacts: [] }, 'indeterminate'],
        [{ total_count: -1, artifacts: [] }, 'indeterminate'],
        [{ total_count: 0.5, artifacts: [] }, 'indeterminate'],
        [{ artifacts: [] }, 'indeterminate'],
        [{ total_count: 0, artifacts: null }, 'indeterminate'],
        [{ total_count: 1, artifacts: [{ ...exact, name: 'another-attempt' }] }, 'indeterminate'],
        [{ total_count: 1, artifacts: [{ ...exact, expired: true }] }, 'indeterminate'],
        [{ total_count: 1, artifacts: [null] }, 'indeterminate'],
        [null, 'indeterminate'],
      ] as const) {
        const result = spawnSync(jqExecutable, ['-er', '--arg', 'name', name, classifier!], {
          input: JSON.stringify(payload),
          encoding: 'utf8',
          timeout: 10_000,
        });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout.trim()).toBe(expected);
      }
      const malformed = spawnSync(jqExecutable, ['-er', '--arg', 'name', name, classifier!], {
        input: '{broken-json',
        encoding: 'utf8',
        timeout: 10_000,
      });
      expect(malformed.status).not.toBe(0);
    },
  );

  it('rechecks unselected Workers before the selected Worker preflight and every deploy', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const workflowLines = workflow.split(/\r?\n/u);
    for (const target of [
      'remote-share',
      'signaling',
      'pro-room',
      'developer-api-facade',
      'developer-api',
      'app',
    ]) {
      if (target === 'signaling') {
        const preflight = workflowStepSource(
          workflow,
          'Preflight signaling Worker and Custom Domain mutation',
        );
        expect(preflight).toContain(
          'release-deployment-state.mts compatibility-recheck "$RELEASE_TARGET" "$GITHUB_SHA"',
        );
        expect(preflight).toContain('preflight signaling release-artifacts/recovery-checkpoint');
        expect(preflight).toContain('release-signaling-domain-state.mts \\');
        expect(preflight).toContain(
          'preflight "$RELEASE_TARGET" release-artifacts/recovery-checkpoint',
        );
        expect(preflight).toContain('release-deployment-state.mts attempt signaling');
        continue;
      }
      expect(workflow).toMatch(
        new RegExp(
          `if \\[\\[ "\\$RELEASE_TARGET" != 'all' \\]\\]; then` +
            `\\s+node scripts/release-deployment-state\\.mts compatibility-recheck ` +
            `"\\$RELEASE_TARGET" "\\$GITHUB_SHA"\\s+fi` +
            `\\s+node scripts/release-deployment-state\\.mts[^\\r\\n]*` +
            `\\s+preflight ${target} release-artifacts/recovery-checkpoint` +
            `\\s+node scripts/release-deployment-state\\.mts attempt ${target}` +
            `\\s+set \\+e\\s+npm run --silent wrangler -- deploy`,
        ),
      );
      const preflightLine = workflowLines.findIndex(
        (line) => line.trim() === `preflight ${target} release-artifacts/recovery-checkpoint`,
      );
      expect(preflightLine, `${target} preflight command`).toBeGreaterThan(0);
      // Bash needs exactly one trailing backslash to continue the command.
      // Two backslashes pass a literal "\\" mode and terminate the line.
      expect(workflowLines[preflightLine - 1]?.trim()).toBe(
        'node scripts/release-deployment-state.mts \\',
      );
    }
  });

  it('keeps Cloudflare deployment ownership messages canonical and below truncation', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    expect(workflow).toMatch(/^\s+RELEASE_MESSAGE: git:\$\{\{ github\.sha \}\}\s*$/mu);
    expect(workflow).toMatch(
      /^\s+RELEASE_ROLLBACK_MESSAGE: rollback:\$\{\{ github\.run_id \}\}:\$\{\{ github\.run_attempt \}\}\s*$/mu,
    );
    expect(CANONICAL_RELEASE_MESSAGE.length).toBe(44);
  });

  it('requires persisted mutation authorization for every failed-release recovery path', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    for (const name of [
      'Disable PRO room generation cutover before failed-release rollback',
      'Restore release-owned Workers after a failed release',
      'Reconcile R2 policy with the exact recovered Worker boundary',
    ]) {
      expect(workflowStepSource(workflow, name)).toContain(
        "steps.mutation_authorization.outputs.authorized == 'true'",
      );
    }

    const independentRecoveryJob = workflow.slice(workflow.indexOf('\n  recovery:'));
    // A lost runner reports no outputs at all, so its recovery starts as well.
    expect(independentRecoveryJob).toContain(
      "(needs.deploy.outputs.mutation_authorized == 'true' ||\n       needs.deploy.outputs.reported_status == '')",
    );
    expect(independentRecoveryJob).toContain(
      "mutation_authorized: ${{ needs.deploy.outputs.mutation_authorized || 'unknown' }}",
    );
    expect(workflow).toContain('reported_status: ${{ job.status }}');

    const recoveryWorkflow = readFileSync(
      resolve('.github/workflows/release-recovery.yml'),
      'utf8',
    );
    for (const name of [
      'Reassert disabled PRO generation fence',
      'Restore release-owned Workers or record a forward-repair boundary',
      'Reconcile persisted R2 policy with recovered Workers',
    ]) {
      expect(workflowStepSource(recoveryWorkflow, name)).toContain(
        "steps.mutation_authorization.outputs.authorized == 'true'",
      );
    }
    for (const name of [
      'Checkout exact failed release',
      'Download immutable pre-mutation recovery checkpoint',
    ]) {
      expect(workflowStepSource(recoveryWorkflow, name)).toContain(
        "if: steps.mutation_authorization.outputs.authorized == 'true'",
      );
    }
    expect(recoveryWorkflow.match(/inputs\.mutation_authorized/gu)).toHaveLength(1);
  });

  it('judges a lost deploy runner by the same strict inventory as the commit marker', () => {
    const workflow = readFileSync(resolve('.github/workflows/release-recovery.yml'), 'utf8');
    const classifier = (name: string) =>
      workflowStepSource(workflow, name).match(
        /jq -er --arg name "\$artifact_name"\s+\\\s+'([\s\S]*?)'\s+\\/u,
      )?.[1];
    const marker = classifier('Classify coherent-production marker');
    expect(marker).toBeDefined();
    expect(classifier('Classify production mutation authorization')).toBe(
      marker!.replace('then "absent"', 'then "false"').replace('then "committed"', 'then "true"'),
    );
  });

  it.skipIf(!jqAvailable && !process.env.CI)(
    'starts recovery after a lost runner only when its checkpoint was persisted',
    () => {
      const workflow = readFileSync(resolve('.github/workflows/release-recovery.yml'), 'utf8');
      const step = workflowStepSource(workflow, 'Classify production mutation authorization');
      const script = step
        .slice(step.indexOf('        run: |\n') + '        run: |\n'.length)
        .split('\n')
        .filter((line) => line === '' || line.startsWith(' '.repeat(10)))
        .join('\n');
      const name = `production-recovery-checkpoint-${'a'.repeat(40)}-123-2`;
      const persisted = JSON.stringify({ total_count: 1, artifacts: [{ name, expired: false }] });
      const none = JSON.stringify({ total_count: 0, artifacts: [] });
      for (const [reported, inventory, apiStatus, expected] of [
        ['true', none, '1', 'true'],
        ['unknown', persisted, '0', 'true'],
        ['unknown', none, '0', 'false'],
        ['unknown', none, '1', 'indeterminate'],
        ['unknown', '{broken-json', '0', 'indeterminate'],
      ] as const) {
        const output = resolve(createDirectory(), 'output').replaceAll('\\', '/');
        const stubs =
          'gh() { printf "%s" "$GH_ANSWER"; return "$GH_STATUS"; }\njq() { command "$JQ" "$@"; }\n';
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', stubs + script], {
          encoding: 'utf8',
          timeout: 10_000,
          env: {
            ...process.env,
            GH_ANSWER: inventory,
            GH_STATUS: apiStatus,
            GITHUB_OUTPUT: output,
            GITHUB_REPOSITORY: 'owner/repository',
            GITHUB_RUN_ATTEMPT: '2',
            GITHUB_RUN_ID: '123',
            GITHUB_SHA: 'a'.repeat(40),
            JQ: jqExecutable,
            MUTATION_AUTHORIZED: reported,
          },
        });
        expect(result.status, result.stderr).toBe(0);
        expect(readFileSync(output, 'utf8').trim()).toBe(`authorized=${expected}`);
      }
    },
  );

  it('keeps the cross-Worker release chain in dependency order', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const remoteShare = workflow.indexOf('Deploy and record remote-share Worker');
    const proRoom = workflow.indexOf('Deploy and record PRO room Worker');
    const signaling = workflow.indexOf('Deploy and record signaling Worker');
    const facade = workflow.indexOf('Deploy and record Developer API facade Worker');
    const developerApi = workflow.indexOf('Deploy and record Developer API Worker');
    const app = workflow.indexOf('Deploy and record app Worker with immutable dist');

    expect(remoteShare).toBeGreaterThan(-1);
    expect(proRoom).toBeGreaterThan(-1);
    expect(remoteShare).toBeGreaterThan(proRoom);
    expect(signaling).toBeGreaterThan(remoteShare);
    expect(facade).toBeGreaterThan(signaling);
    expect(developerApi).toBeGreaterThan(facade);
    expect(app).toBeGreaterThan(developerApi);
    expect(workflow).toContain('- developer-api');
    expect(workflow).toContain("MXQR_DEVELOPER_API_SMOKE_ROOM: '000001'");
    expect(workflow).toContain(
      'MXQR_DEVELOPER_API_SMOKE_KEY: ${{ secrets.MXQR_DEVELOPER_API_SMOKE_KEY }}',
    );
    expect(workflow).toContain(
      'MXQR_EXPECTED_DEVELOPER_API_FACADE_VERSION: ${{ steps.developer_api_facade_deployment.outputs.version_id }}',
    );
    expect(workflow).toContain('id: developer_api_facade_deployment');
    expect(workflow).toContain('release-deployment-state.mts version developer-api-facade');

    const deployAll = emergencyDeploymentPlan('all-workers', '1'.repeat(40)).flat().join(' ');
    const remoteConfig = deployAll.indexOf('cloudflare/wrangler.remote-share.toml');
    const proConfig = deployAll.indexOf('cloudflare/wrangler.pro-room.toml');
    const signalingConfig = deployAll.indexOf('cloudflare/wrangler.signaling.toml');
    const facadeConfig = deployAll.indexOf('cloudflare/wrangler.developer-api-facade.toml');
    const apiConfig = deployAll.indexOf('cloudflare/wrangler.developer-api.toml');
    const appConfig = deployAll.indexOf('cloudflare/wrangler.app.toml');

    expect(proConfig).toBeGreaterThan(-1);
    expect(remoteConfig).toBeGreaterThan(proConfig);
    expect(signalingConfig).toBeGreaterThan(remoteConfig);
    expect(facadeConfig).toBeGreaterThan(signalingConfig);
    expect(apiConfig).toBeGreaterThan(facadeConfig);
    expect(appConfig).toBeGreaterThan(apiConfig);
  });

  it('maps logical release targets to the exact Worker set they publish', () => {
    expect([...releaseTargetWorkers('app')]).toEqual(['app']);
    expect([...releaseTargetWorkers('developer-api')]).toEqual([
      'developer-api-facade',
      'developer-api',
    ]);
    expect([...releaseTargetWorkers('all')]).toEqual([
      'pro-room',
      'remote-share',
      'signaling',
      'developer-api-facade',
      'developer-api',
      'app',
    ]);
    expect(() => releaseTargetWorkers('unknown')).toThrow('Unknown release target');
  });

  it('maps every transitive local Worker import into the compatibility contract', () => {
    const entries: Record<string, string> = {
      'remote-share': 'cloudflare/remote-share-worker.ts',
      signaling: 'cloudflare/signaling-worker.ts',
      'pro-room': 'cloudflare/pro-room-worker.ts',
      'developer-api-facade': 'cloudflare/developer-api-facade-worker.ts',
      'developer-api': 'cloudflare/developer-api-worker.ts',
      app: 'cloudflare/app-worker.ts',
    };
    const collect = (entry: string, found = new Set<string>()): Set<string> => {
      const normalized = entry.replaceAll('\\', '/');
      if (found.has(normalized)) return found;
      found.add(normalized);
      const source = readFileSync(resolve(normalized), 'utf8');
      const imports = source.matchAll(/(?:from\s+|import\s*\()\s*['"](\.[^'"]+)['"]/gu);
      for (const match of imports) {
        const imported = relative(
          process.cwd(),
          resolve(dirname(resolve(normalized)), match[1]),
        ).replaceAll('\\', '/');
        collect(imported, found);
      }
      return found;
    };

    for (const [worker, entry] of Object.entries(entries)) {
      const mapped = runtimePathsForWorker(worker);
      for (const imported of collect(entry)) {
        const covered = mapped.some(
          (path) =>
            !path.startsWith(':(') && (path === imported || imported.startsWith(`${path}/`)),
        );
        expect(covered, `${worker}: ${imported}`).toBe(true);
      }
    }
  });

  it('maps the App build floor wire leaf into every Worker that reads the service-control floor', () => {
    // service-maintenance.ts imports the wire leaf, and every Worker bundles
    // service-maintenance.ts, so a partial release must carry the leaf with it.
    for (const worker of [
      'remote-share',
      'signaling',
      'pro-room',
      'developer-api-facade',
      'developer-api',
      'app',
    ]) {
      expect(runtimePathsForWorker(worker), worker).toContain(
        'cloudflare/app-build-floor-contract.ts',
      );
    }
  });

  it('maps the GitHub Actions OIDC verifier into the App Worker contract only', () => {
    // The App Worker alone serves the floor ops endpoint that verifies it.
    expect(runtimePathsForWorker('app')).toContain('cloudflare/github-actions-oidc.ts');
    for (const worker of [
      'remote-share',
      'signaling',
      'pro-room',
      'developer-api-facade',
      'developer-api',
    ]) {
      expect(runtimePathsForWorker(worker), worker).not.toContain(
        'cloudflare/github-actions-oidc.ts',
      );
    }
  });

  it('keeps the App build the PRO Worker requires and its floor check outside every Worker contract', () => {
    // The release workflow holds the value and the floor tool checks it, so a
    // pull request that writes or clears the value changes no runtime path and
    // keeps its release target (a contract marker file would force `all`).
    for (const worker of [...releaseTargetWorkers('all')]) {
      const mapped = runtimePathsForWorker(worker);
      for (const file of ['.github/workflows/release.yml', 'scripts/app-build-floor.mts']) {
        expect(
          mapped.some((path) => file === path || file.startsWith(`${path}/`)),
          `${worker}: ${file}`,
        ).toBe(false);
      }
    }
  });

  it('maps Worker-side modules bundled into the browser App into the App contract', () => {
    // The App bundle also ships cloudflare/ modules that browser code imports
    // (for example the PRO upload probe's media duration readers). A change to
    // only such a module must still count as an App runtime change.
    const appPaths = runtimePathsForWorker('app');
    const importPattern = /(?:from\s+|import\s*\()\s*['"](\.[^'"]+)['"]/gu;
    const cloudflareImports = (file: string): string[] =>
      [...readFileSync(resolve(file), 'utf8').matchAll(importPattern)]
        .map((match) =>
          relative(process.cwd(), resolve(dirname(resolve(file)), match[1]!)).replaceAll('\\', '/'),
        )
        .filter((imported) => imported.startsWith('cloudflare/'));
    const browserSources = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' })
      .split(/\r?\n/u)
      .filter(
        (path) =>
          /\.(?:ts|tsx|mts)$/u.test(path) &&
          !path.includes('/__tests__/') &&
          !/\.test\.(?:ts|tsx|mts)$/u.test(path),
      );
    const bundled = new Set<string>();
    const pending = browserSources.flatMap(cloudflareImports);
    while (pending.length) {
      const file = pending.pop()!;
      if (bundled.has(file)) continue;
      bundled.add(file);
      pending.push(...cloudflareImports(file));
    }

    expect(bundled).toContain('cloudflare/pro-room-media-duration.ts');
    expect(bundled).toContain('cloudflare/pro-room-mp4-duration.ts');
    for (const file of bundled) expect(appPaths, file).toContain(file);
  });

  it('treats the shared service-maintenance gate as one cross-Worker release contract', () => {
    const sharedGate = 'cloudflare/service-maintenance.ts';

    expect(runtimePathsForWorker('app')).toContain(sharedGate);
    expect(runtimePathsForWorker('signaling')).toContain(sharedGate);
    expect(runtimePathsForWorker('pro-room')).toContain(sharedGate);
    expect(runtimePathsForWorker('remote-share')).toContain(sharedGate);
    expect(runtimePathsForWorker('developer-api-facade')).toContain(sharedGate);
    expect(runtimePathsForWorker('developer-api')).toContain(sharedGate);
  });

  it('tracks the Remote Share host assertion primitive with both importing Workers', () => {
    const assertionPrimitive = 'cloudflare/remote-share-upload-assertion.ts';
    expect(runtimePathsForWorker('remote-share')).toContain(assertionPrimitive);
    expect(runtimePathsForWorker('signaling')).toContain(assertionPrimitive);
  });

  it('tracks R2 policies with every app/Worker consumer', () => {
    for (const policy of [
      'cloudflare/r2-cors.remote-share.json',
      'cloudflare/r2-lifecycle.remote-share.json',
    ]) {
      expect(runtimePathsForWorker('remote-share')).toContain(policy);
      expect(runtimePathsForWorker('app')).toContain(policy);
    }

    const proMediaCors = 'cloudflare/r2-cors.pro-media.json';
    expect(runtimePathsForWorker('pro-room')).toContain(proMediaCors);
    expect(runtimePathsForWorker('app')).toContain(proMediaCors);

    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const stepStart = workflow.indexOf('- name: Apply PRO media R2 CORS policy');
    const stepEnd = workflow.indexOf('\n      - name:', stepStart + 1);
    const step = workflow.slice(stepStart, stepEnd);
    expect(step).toContain("if: inputs.target == 'all' || inputs.target == 'pro-room'");
    expect(step).not.toContain("inputs.target == 'app'");
  });

  it('derives each Worker D1 dependency set from the immutable manifest', () => {
    const proPaths = runtimePathsForWorker('pro-room');
    expect(proPaths).toContain('cloudflare/admin-metrics.pro-room-generation.migration.sql');
    expect(proPaths).toContain('cloudflare/auth.pro-room-generation.migration.sql');
    expect(proPaths).toContain('cloudflare/developer-api-room-generation.migration.sql');
    expect(proPaths).not.toContain('cloudflare/d1-migrations.manifest.json');
    expect(proPaths).not.toContain('cloudflare/auth.account-stats.migration.sql');

    const developerPaths = runtimePathsForWorker('developer-api');
    expect(developerPaths).toContain('cloudflare/developer-api.launch-cleanup.migration.sql');
    expect(developerPaths).toContain('cloudflare/developer-api.effects-scopes.rollback.sql');

    const appPaths = runtimePathsForWorker('app');
    expect(appPaths).toContain('cloudflare/auth.launch-cleanup.migration.sql');
    expect(appPaths).toContain('cloudflare/developer-api.launch-cleanup.migration.sql');
  });

  it('extracts only an exact release Git SHA from deployment messages', () => {
    const sha = 'a'.repeat(40);
    expect(releaseGitSha(`git:${sha} run:123 target:all`)).toBe(sha);
    expect(releaseGitSha(`prefix git:${sha.toUpperCase()} suffix`)).toBe(sha);
    expect(releaseGitSha(`git:${'a'.repeat(39)} run:123`)).toBeNull();
    expect(releaseGitSha(`git:${sha}trailing`)).toBeNull();
    expect(releaseGitSha(null)).toBeNull();
  });

  it('preserves the restored release provenance in rollback deployment messages', () => {
    const restoredSha = 'a'.repeat(40);
    expect(
      rollbackDeploymentMessage(
        { beforeMessage: `git:${restoredSha} run:10 target:all` },
        `rollback:${'b'.repeat(40)} run:11`,
      ),
    ).toBe(`git:${restoredSha}`);
    expect(
      rollbackDeploymentMessage({ beforeMessage: 'legacy manual deploy' }, 'rollback:unknown'),
    ).toBe('rollback:unknown');
  });

  it('checks an ancestor diff through argument-safe Git calls', () => {
    const calls: string[][] = [];
    const changed = changedRuntimePaths('a'.repeat(40), 'b'.repeat(40), ['src', 'public'], {
      runner: (args: string[]) => {
        calls.push(args);
        return args[0] === 'diff' ? 'src/app.ts\nbrowser/service-worker.ts\nsrc/app.ts\n' : '';
      },
    });
    expect(changed).toEqual(['browser/service-worker.ts', 'src/app.ts']);
    expect(calls).toEqual([
      ['merge-base', '--is-ancestor', 'a'.repeat(40), 'b'.repeat(40)],
      [
        'diff',
        '--name-only',
        '--diff-filter=ACDMRTUXB',
        `${'a'.repeat(40)}..${'b'.repeat(40)}`,
        '--',
        'src',
        'public',
      ],
    ]);
  });

  it('keeps test-only app files outside the partial-release runtime diff', () => {
    const calls: string[][] = [];
    changedRuntimePaths(
      'a'.repeat(40),
      'b'.repeat(40),
      [
        'src',
        ':(exclude)src/**/__tests__/**',
        ':(exclude)src/**/*.test.ts',
        ':(exclude)src/**/*.test.tsx',
      ],
      {
        runner: (args: string[]) => {
          calls.push(args);
          return '';
        },
      },
    );
    const diffCall = calls.find(([command]) => command === 'diff');
    expect(diffCall).toContain(':(exclude)src/**/__tests__/**');
    expect(diffCall).toContain(':(exclude)src/**/*.test.ts');
    expect(diffCall).toContain(':(exclude)src/**/*.test.tsx');
  });

  it('counts every browser runtime path but no repository tooling as an App change', () => {
    const repository = createDirectory();
    const git = (args: string[]): string =>
      execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
    const tooling = [
      'tsconfig.auxiliary-browser.json',
      'tsconfig.auxiliary-browser-remote.json',
      '.workshop/promo/render.ts',
    ];
    const runtime = [
      'browser/classic-runtime/wordmark-anim.ts',
      'browser/service-worker.ts',
      'browser/auxiliary-runtime/screensaver.ts',
      'browser/auxiliary-runtime/promo/entry.ts',
      'browser/auxiliary-runtime/promo-next/entry.ts',
      'browser/auxiliary-runtime/promo-next.ts',
    ];
    git(['init', '--quiet']);
    git(['config', 'user.email', 'release-test@musixquare.invalid']);
    git(['config', 'user.name', 'MUSIXQUARE Release Test']);
    for (const file of [...tooling, ...runtime]) {
      mkdirSync(dirname(resolve(repository, file)), { recursive: true });
      writeFileSync(resolve(repository, file), 'baseline\n');
    }
    git(['add', '.']);
    git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'baseline']);
    const baseline = git(['rev-parse', 'HEAD']);
    for (const file of tooling) writeFileSync(resolve(repository, file), 'changed tooling\n');
    git(['add', '.']);
    git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'change tooling']);
    expect(
      changedRuntimePaths(baseline, git(['rev-parse', 'HEAD']), runtimePathsForWorker('app'), {
        runner: git,
      }),
    ).toEqual([]);

    for (const file of runtime) writeFileSync(resolve(repository, file), 'changed runtime\n');
    git(['add', '.']);
    git(['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'change actual runtime']);
    expect(
      changedRuntimePaths(baseline, git(['rev-parse', 'HEAD']), runtimePathsForWorker('app'), {
        runner: git,
      }),
    ).toEqual([...runtime].sort());
  });

  it('treats the remote-share contract marker as runtime for both sides', () => {
    const marker = 'cloudflare/remote-share-contract-version.txt';
    expect(runtimePathsForWorker('remote-share')).toContain(marker);
    expect(runtimePathsForWorker('app')).toContain(marker);
  });

  it('keeps Soro visibility on an App-only forward-repair boundary in both recovery paths', () => {
    const marker = 'cloudflare/soro-article-visibility-contract-version.txt';
    expect(readFileSync(resolve(marker), 'utf8')).toBe('soro-article-visibility-d1-v1\n');
    expect(EMERGENCY_EXTERNAL_STATE_PATHS).toContain(marker);
    expect(runtimePathsForWorker('app')).toContain(marker);
    for (const target of [
      'pro-room',
      'signaling',
      'remote-share',
      'developer-api',
      'developer-api-facade',
    ]) {
      expect(runtimePathsForWorker(target)).not.toContain(marker);
    }
    for (const file of [
      '.github/workflows/release.yml',
      '.github/workflows/release-recovery.yml',
    ]) {
      const workflow = readFileSync(resolve(file), 'utf8');
      expect(workflow).toContain(
        'soro-article-visibility-forward-floor "$GITHUB_SHA" release-artifacts/recovery-checkpoint',
      );
      expect(workflow).toContain(
        'MXQR_SORO_ARTICLE_VISIBILITY_FORWARD_FLOOR="$soro_article_visibility_forward_floor"',
      );
    }
    const migrationStep = workflowStepSource(
      readFileSync(resolve('.github/workflows/release.yml'), 'utf8'),
      'Apply and verify Soro article visibility D1 contract',
    );
    expect(migrationStep).toContain(`git show "$GITHUB_SHA:${marker}"`);
    expect(migrationStep).toContain(`cat ${marker}`);

    const checkpoint = createDirectory();
    for (const markerContent of [null, '', 'wrong-contract\n']) {
      expect(
        contractCutoverRequiresForwardRepair('d'.repeat(40), marker, ['app'], checkpoint, {
          requiredMarkerContent: 'soro-article-visibility-d1-v1\n',
          runner: () => {
            if (markerContent === null) throw new Error('release source marker missing');
            return markerContent;
          },
        }),
      ).toBe(true);
    }
    expect(
      contractCutoverRequiresForwardRepair('d'.repeat(40), marker, ['app'], checkpoint, {
        requiredMarkerContent: 'soro-article-visibility-d1-v1\n',
        requireCheckpointInventory: true,
        runner: () => 'soro-article-visibility-d1-v1\n',
      }),
    ).toBe(true);
  });

  it('refuses a partial release for every contract marker that the release commit changes', () => {
    const step = workflowStepSource(
      readFileSync(resolve('.github/workflows/release.yml'), 'utf8'),
      'Require a full release for cross-Worker contract cutovers',
    );
    const script = step
      .slice(step.indexOf('        run: |\n') + '        run: |\n'.length)
      .split('\n')
      .filter((line) => line === '' || line.startsWith(' '.repeat(10)))
      .join('\n');
    const markers = [
      ['remote-share', 'A remote-share public contract cutover'],
      ['service-control', 'A service-control contract cutover'],
      ['pro-system-audio', 'A PRO system-audio contract cutover'],
      ['pro-room-entry-policy', 'A PRO entry-policy contract cutover'],
      ['standard-room-pin-storage', 'A Standard room PIN contract cutover'],
    ].map(([name, message]) => [`cloudflare/${name}-contract-version.txt`, message!] as const);
    expect(
      [...script.matchAll(/require_full_release '([^']+)'/gu)].map((match) => match[1]),
    ).toEqual(markers.map(([marker]) => marker));
    // Every marker ships in at least two Workers, so a partial release always
    // leaves one of them for the live compatibility check as well.
    for (const [marker] of markers) {
      const workers = ['pro-room', 'remote-share', 'signaling', 'app'].filter((worker) =>
        runtimePathsForWorker(worker).includes(marker),
      );
      expect(workers.length, marker).toBeGreaterThan(1);
    }

    // git answers for the changed markers only; an unreadable parent stops too.
    const stubs =
      'git() {\n' +
      '  if [[ "$1" == rev-parse ]]; then printf "%s" parent; return "$PARENT_STATUS"; fi\n' +
      '  [[ "$*" == "diff --quiet parent $GITHUB_SHA -- "* ]] || return 129\n' +
      '  case " $CHANGED " in *" ${@: -1} "*) return 1 ;; esac\n' +
      '}\n';
    const run = (target: string, changed: string[], parentStatus = '0') =>
      spawnSync(
        'bash',
        ['-e', '-o', 'pipefail', '-c', stubs + script.replaceAll('${{ inputs.target }}', target)],
        {
          encoding: 'utf8',
          timeout: 10_000,
          env: {
            ...process.env,
            CHANGED: changed.join(' '),
            GITHUB_SHA: 'a'.repeat(40),
            PARENT_STATUS: parentStatus,
          },
        },
      );
    const all = markers.map(([marker]) => marker);
    expect(run('app', []).status).toBe(0);
    expect(run('all', all).status).toBe(0);
    expect(run('app', [], '128').status).not.toBe(0);
    for (const [marker, message] of markers) {
      const refused = run('signaling', [marker]);
      expect(refused.status, marker).toBe(1);
      expect(refused.stdout.trim().split('\n'), marker).toEqual([
        expect.stringContaining(`::error::${message} requires target 'all'`),
      ]);
    }
    expect(run('app', all).stdout.match(/::error::/gu)).toHaveLength(markers.length);
  });

  it('requires a full release when the app-to-service-control contract changes', () => {
    const marker = 'cloudflare/service-control-contract-version.txt';
    expect(runtimePathsForWorker('pro-room')).toContain(marker);
    expect(runtimePathsForWorker('app')).toContain(marker);

    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const step = workflowStepSource(
      workflow,
      'Require a full release for cross-Worker contract cutovers',
    );
    expect(step).toContain(`require_full_release '${marker}'`);
    expect(step).toContain("inputs.target }}\" != 'all'");

    const rollbackStepStart = workflow.indexOf(
      '- name: Restore release-owned Workers after a failed release',
    );
    const rollbackStepEnd = workflow.indexOf('\n      - name:', rollbackStepStart + 1);
    const rollbackStep = workflow.slice(rollbackStepStart, rollbackStepEnd);
    expect(readFileSync(SCRIPT_PATH, 'utf8')).toContain(
      'cloudflare/service-control-contract-version.txt',
    );
    expect(rollbackStep).toContain('service-control-forward-floor "$GITHUB_SHA"');
    expect(rollbackStep).not.toContain('git diff --quiet "${GITHUB_SHA}^"');
    expect(rollbackStep).toContain('node scripts/release-recovery-plan.mts');
    expect(readFileSync(resolve('scripts/release-recovery-plan.mts'), 'utf8')).toContain(
      "skip.add('pro-room')",
    );
  });

  it('requires a full release for the current PRO system-audio direct-delivery contract', () => {
    const marker = 'cloudflare/pro-system-audio-contract-version.txt';
    expect(readFileSync(resolve(marker), 'utf8')).toBe('single-stereo-v3+heartbeat-state-v1\n');
    expect(EMERGENCY_EXTERNAL_STATE_PATHS).toContain(marker);
    for (const target of ['pro-room', 'signaling', 'app']) {
      expect(runtimePathsForWorker(target)).toContain(marker);
    }

    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const cutoverStep = workflowStepSource(
      workflow,
      'Require a full release for cross-Worker contract cutovers',
    );
    expect(cutoverStep).toContain(`require_full_release '${marker}'`);
    expect(cutoverStep).toContain("inputs.target }}\" != 'all'");
    expect(cutoverStep).toContain('the PRO, signaling, and app Workers deploy together');

    for (const recoveryWorkflowPath of [
      '.github/workflows/release.yml',
      '.github/workflows/release-recovery.yml',
    ]) {
      const recoveryWorkflow = readFileSync(resolve(recoveryWorkflowPath), 'utf8');
      expect(recoveryWorkflow).toContain('pro-system-audio-forward-floor "$GITHUB_SHA"');
      expect(recoveryWorkflow).toContain(
        'MXQR_PRO_SYSTEM_AUDIO_FORWARD_FLOOR="$pro_system_audio_forward_floor"',
      );
    }

    const missingCheckpoint = createDirectory();
    const failClosedCli = runScript([
      'pro-system-audio-forward-floor',
      'd'.repeat(40),
      missingCheckpoint,
    ]);
    expect(failClosedCli.status, String(failClosedCli.stderr)).toBe(0);
    expect(failClosedCli.stdout).toBe('true');
  });

  it('keeps Standard room PIN storage on a signaling forward-repair floor', () => {
    const marker = 'cloudflare/standard-room-pin-storage-contract-version.txt';
    expect(readFileSync(resolve(marker), 'utf8')).toBe('standard-room-pin-v2\n');
    expect(EMERGENCY_EXTERNAL_STATE_PATHS).toContain(marker);
    expect(runtimePathsForWorker('signaling')).toContain(marker);
    expect(runtimePathsForWorker('app')).toContain(marker);

    const releaseWorkflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const cutoverStep = workflowStepSource(
      releaseWorkflow,
      'Require a full release for cross-Worker contract cutovers',
    );
    expect(cutoverStep).toContain(`require_full_release '${marker}'`);
    expect(cutoverStep).toContain("inputs.target }}\" != 'all'");
    expect(cutoverStep).toContain('signaling and the app deploy together');

    for (const recoveryWorkflowPath of [
      '.github/workflows/release.yml',
      '.github/workflows/release-recovery.yml',
    ]) {
      const recoveryWorkflow = readFileSync(resolve(recoveryWorkflowPath), 'utf8');
      expect(recoveryWorkflow).toContain('standard-room-pin-forward-floor "$GITHUB_SHA"');
      expect(recoveryWorkflow).toContain(
        'MXQR_STANDARD_ROOM_PIN_FORWARD_FLOOR="$standard_room_pin_forward_floor"',
      );
    }

    const missingCheckpoint = createDirectory();
    const failClosedCli = runScript([
      'standard-room-pin-forward-floor',
      'd'.repeat(40),
      missingCheckpoint,
    ]);
    expect(failClosedCli.status, String(failClosedCli.stderr)).toBe(0);
    expect(failClosedCli.stdout).toBe('true');
  });

  it('keeps optional PRO entry passwords on a PRO/App forward-repair boundary', () => {
    const marker = 'cloudflare/pro-room-entry-policy-contract-version.txt';
    const markerContent = 'pro-room-optional-entry-password-v1+pro-owner-transfer-pinless-v1\n';
    expect(readFileSync(resolve(marker), 'utf8')).toBe(markerContent);
    expect(EMERGENCY_EXTERNAL_STATE_PATHS).toContain(marker);
    for (const target of ['pro-room', 'app']) {
      expect(runtimePathsForWorker(target)).toContain(marker);
    }
    for (const target of ['signaling', 'remote-share', 'developer-api', 'developer-api-facade']) {
      expect(runtimePathsForWorker(target)).not.toContain(marker);
    }
    const cutoverStep = workflowStepSource(
      readFileSync(resolve('.github/workflows/release.yml'), 'utf8'),
      'Require a full release for cross-Worker contract cutovers',
    );
    expect(cutoverStep).toContain(`require_full_release '${marker}'`);
    expect(cutoverStep).toContain("inputs.target }}\" != 'all'");
    expect(cutoverStep).toContain('the PRO and app Workers deploy together');
    for (const file of [
      '.github/workflows/release.yml',
      '.github/workflows/release-recovery.yml',
    ]) {
      const workflow = readFileSync(resolve(file), 'utf8');
      expect(workflow).toContain(
        'pro-room-entry-policy-forward-floor "$GITHUB_SHA" release-artifacts/recovery-checkpoint',
      );
      expect(workflow).toContain(
        'MXQR_PRO_ROOM_ENTRY_POLICY_FORWARD_FLOOR="$pro_room_entry_policy_forward_floor"',
      );
    }
    const checkpoint = createDirectory();
    for (const content of [null, '', 'wrong-contract\n']) {
      expect(
        contractCutoverRequiresForwardRepair(
          'd'.repeat(40),
          marker,
          ['pro-room', 'app'],
          checkpoint,
          {
            requiredMarkerContent: markerContent,
            runner: () => {
              if (content === null) throw new Error('release marker unavailable');
              return content;
            },
          },
        ),
      ).toBe(true);
    }
    const failClosedCli = runScript([
      'pro-room-entry-policy-forward-floor',
      'd'.repeat(40),
      checkpoint,
    ]);
    expect(failClosedCli.status, String(failClosedCli.stderr)).toBe(0);
    expect(failClosedCli.stdout).toBe('true');
  });

  it('keeps pinless PRO owner-transfer records from an automatic rollback below their contract', () => {
    // From pro-owner-transfer-pinless-v1 the PRO room writes pending
    // owner-transfer records without a PIN. A PRO Worker from before that
    // contract drops such a record as invalid, leaving a transfer in flight
    // suspended in ownership_transfer_pending with no retry or cron to finish
    // it, and an App facade from before it rejects the pinless transfer body.
    const marker = 'cloudflare/pro-room-entry-policy-contract-version.txt';
    const transferContract = readFileSync(resolve(marker), 'utf8');
    expect(transferContract).toBe(
      'pro-room-optional-entry-password-v1+pro-owner-transfer-pinless-v1\n',
    );

    const repository = createDirectory();
    const git = (args: string[], options: { capture?: boolean } = {}): string =>
      execFileSync('git', ['-C', repository, ...args], {
        encoding: 'utf8',
        stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'pipe',
      });
    const commit = (message: string): string => {
      git(['add', '.']);
      git(['commit', '--quiet', '-m', message]);
      return git(['rev-parse', 'HEAD'], { capture: true }).trim();
    };
    git(['init', '--quiet']);
    git(['config', 'user.email', 'release-test@musixquare.invalid']);
    git(['config', 'user.name', 'MUSIXQUARE Release Test']);
    mkdirSync(resolve(repository, 'cloudflare'), { recursive: true });
    // Today's production baseline knows optional entry passwords but still
    // requires a PIN on every pending owner-transfer record.
    writeFileSync(resolve(repository, marker), 'pro-room-optional-entry-password-v1\n');
    const pinBaselineSha = commit('optional PRO entry passwords');
    writeFileSync(resolve(repository, marker), transferContract);
    const transferSha = commit('pinless PRO owner-transfer records');
    writeFileSync(resolve(repository, 'README.md'), 'release notes\n');
    const releaseSha = commit('document the release');

    const workers = [
      'pro-room',
      'remote-share',
      'signaling',
      'developer-api-facade',
      'developer-api',
      'app',
    ] as const;
    const checkpoint = createDirectory();
    writeFileSync(
      resolve(checkpoint, 'recovery-checkpoint.json'),
      JSON.stringify({
        schemaVersion: 1,
        releaseTarget: 'all',
        status: 'captured',
        workers: workers.map((target) => ({ target })),
      }),
    );
    const captureBaseline = (baselineSha: string): void => {
      for (const target of workers) {
        writeFileSync(
          resolve(checkpoint, `${target}-state.json`),
          JSON.stringify({
            schemaVersion: 1,
            target,
            config: `cloudflare/wrangler.${target}.toml`,
            attempted: true,
            beforeDeploymentId: `${target}-baseline-deployment`,
            beforeVersionId: `${target}-baseline-version`,
            beforeMessage: `git:${baselineSha}`,
            releaseMessage: `git:${releaseSha}`,
          }),
        );
      }
    };
    const liveWorkers =
      (candidates: ReadonlySet<string>, baselineSha: string) => (target: string) => {
        const candidate = candidates.has(target);
        return {
          deploymentId: `${target}-${candidate ? 'candidate' : 'baseline'}-deployment`,
          versionId: `${target}-${candidate ? 'candidate' : 'baseline'}-version`,
          message: `git:${candidate ? releaseSha : baselineSha}`,
        };
      };
    const entryPolicyFloor = (
      queryCurrent: (target: string) => {
        deploymentId: string;
        versionId: string;
        message: string;
      },
    ): boolean =>
      contractCutoverRequiresForwardRepair(releaseSha, marker, ['pro-room', 'app'], checkpoint, {
        requireCheckpointInventory: true,
        requiredMarkerContent: transferContract,
        runner: git,
        queryCurrent,
      });
    const recoveryPlan = (floor: boolean): Set<string> =>
      new Set(
        releaseRecoverySkipTargets({
          RELEASE_TARGET: 'all',
          MXQR_R2_POLICY_OUTCOME: 'success',
          MXQR_R2_FORWARD_TARGETS: '',
          MXQR_GENERATION_FENCE_OUTCOME: 'success',
          MXQR_WORKER_FLOOR_OUTCOME: 'success',
          MXQR_WORKER_FLOOR_TARGETS: '',
          MXQR_SIGNALING_DOMAIN_RECOVERY_OUTCOME: 'success',
          MXQR_APPLY_DEVELOPER_API_D1: 'false',
          MXQR_SERVICE_CONTROL_FORWARD_FLOOR: 'false',
          MXQR_REMOTE_SHARE_FORWARD_FLOOR: 'false',
          MXQR_PRO_SYSTEM_AUDIO_FORWARD_FLOOR: 'false',
          MXQR_PRO_ROOM_ENTRY_POLICY_FORWARD_FLOOR: String(floor),
          MXQR_STANDARD_ROOM_PIN_FORWARD_FLOOR: 'false',
          MXQR_SORO_ARTICLE_VISIBILITY_FORWARD_FLOOR: 'false',
        }),
      );
    const runner = vi.fn();
    const restoreBaseline = vi.fn(() => {
      throw new Error('automatic recovery must not restore this Worker');
    });

    // An `all` release deploys PRO first. It failed after the PRO candidate
    // went live and before App: recovery keeps the PRO/App pair for forward
    // repair instead of restoring the PIN-requiring PRO baseline.
    captureBaseline(pinBaselineSha);
    const proCandidateLive = liveWorkers(new Set(['pro-room']), pinBaselineSha);
    expect(entryPolicyFloor(proCandidateLive)).toBe(true);
    const retained = recoveryPlan(true);
    expect([...retained].sort()).toEqual(['app', 'pro-room']);
    expect(
      rollback(checkpoint, {
        skipTargets: retained,
        queryCurrent: proCandidateLive,
        runner,
        runRollbackWithRetry: restoreBaseline,
      }),
    ).toMatchObject({
      status: 'forward-repair-required',
      results: [
        { target: 'app', status: 'already-restored' },
        { target: 'developer-api', status: 'already-restored' },
        { target: 'developer-api-facade', status: 'already-restored' },
        { target: 'signaling', status: 'already-restored' },
        { target: 'remote-share', status: 'already-restored' },
        { target: 'pro-room', status: 'skipped-compatibility-floor' },
      ],
    });
    expect(verifyRecoveryBoundary(checkpoint, { queryCurrent: proCandidateLive })).toMatchObject({
      status: 'verified',
      results: expect.arrayContaining([
        expect.objectContaining({ target: 'pro-room', status: 'verified-forward-boundary' }),
        expect.objectContaining({ target: 'app', status: 'verified-baseline' }),
      ]),
    });
    // An unreadable live identity cannot prove the candidate stayed offline.
    expect(
      entryPolicyFloor(() => {
        throw new Error('Cloudflare identity unavailable');
      }),
    ).toBe(true);

    // The same release failing before its PRO candidate went live keeps the
    // ordinary recovery: no floor, and every captured baseline is proven.
    const nothingLive = liveWorkers(new Set(), pinBaselineSha);
    expect(entryPolicyFloor(nothingLive)).toBe(false);
    const ordinary = recoveryPlan(false);
    expect(ordinary.size).toBe(0);
    const ordinaryReport = rollback(checkpoint, {
      skipTargets: ordinary,
      queryCurrent: nothingLive,
      runner,
      runRollbackWithRetry: restoreBaseline,
    });
    expect(ordinaryReport.status).toBe('succeeded');
    expect(ordinaryReport.results.map((result) => result.status)).toEqual(
      workers.map(() => 'already-restored'),
    );

    // A later release whose baseline already carries the contract may still
    // restore a live PRO candidate normally.
    captureBaseline(transferSha);
    const laterCandidateLive = liveWorkers(new Set(['pro-room']), transferSha);
    expect(entryPolicyFloor(laterCandidateLive)).toBe(false);
    const restoreCompatibleBaseline = vi.fn(() => ({
      status: 'command-issued',
      current: laterCandidateLive('pro-room'),
      commandIssued: true,
    }));
    const laterReport = rollback(checkpoint, {
      skipTargets: recoveryPlan(false),
      queryCurrent: laterCandidateLive,
      runner,
      runRollbackWithRetry: restoreCompatibleBaseline,
      verifyProductionVersion: (target, _config, expectedVersionId) => ({
        deploymentId: `${target}-baseline-deployment`,
        versionId: expectedVersionId,
        message: `git:${transferSha}`,
      }),
    });
    expect(laterReport.status).toBe('succeeded');
    expect(laterReport.results).toContainEqual(
      expect.objectContaining({
        target: 'pro-room',
        status: 'restored',
        restoredVersionId: 'pro-room-baseline-version',
      }),
    );
    expect(restoreCompatibleBaseline).toHaveBeenCalledTimes(1);
    expect(restoreBaseline).not.toHaveBeenCalled();
    expect(runner).not.toHaveBeenCalled();

    // Both recovery workflows call this CLI mode. It accepts the checked-in
    // contract and fails closed for a release without the transfer token.
    const workflowFloor = (headSha: string) =>
      spawnSync(
        process.execPath,
        [SCRIPT_PATH, 'pro-room-entry-policy-forward-floor', headSha, checkpoint],
        { cwd: repository, encoding: 'utf8' },
      );
    const compatibleCli = workflowFloor(releaseSha);
    expect(compatibleCli.status, compatibleCli.stderr).toBe(0);
    expect(compatibleCli.stdout).toBe('false');
    const pinContractCli = workflowFloor(pinBaselineSha);
    expect(pinContractCli.status, pinContractCli.stderr).toBe(0);
    expect(pinContractCli.stdout).toBe('true');
  });

  it.each([
    ['service-control', 'cloudflare/service-control-contract-version.txt', ['pro-room', 'app']],
    [
      'PRO entry password',
      'cloudflare/pro-room-entry-policy-contract-version.txt',
      ['pro-room', 'app'],
    ],
    ['Soro article visibility', 'cloudflare/soro-article-visibility-contract-version.txt', ['app']],
    [
      'PRO system-audio',
      'cloudflare/pro-system-audio-contract-version.txt',
      ['pro-room', 'signaling', 'app'],
    ],
    [
      'Standard room PIN storage',
      'cloudflare/standard-room-pin-storage-contract-version.txt',
      ['signaling'],
    ],
  ] as const)(
    'keeps a multi-commit first %s cutover on the forward-repair floor',
    (_label, markerPath, targets) => {
      const repository = createDirectory();
      const deploymentDirectory = resolve(repository, 'deployments');
      mkdirSync(deploymentDirectory, { recursive: true });
      const git = (args: string[], options: { capture?: boolean } = {}): string =>
        execFileSync('git', ['-C', repository, ...args], {
          encoding: 'utf8',
          stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'pipe',
        });
      git(['init', '--quiet']);
      git(['config', 'user.email', 'release-test@musixquare.invalid']);
      git(['config', 'user.name', 'MUSIXQUARE Release Test']);
      mkdirSync(resolve(repository, 'cloudflare'), { recursive: true });
      writeFileSync(resolve(repository, 'README.md'), 'before cutover\n');
      git(['add', '.']);
      git(['commit', '--quiet', '-m', 'pre-cutover']);
      const preCutoverSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();

      writeFileSync(resolve(repository, markerPath), 'cutover-v1\n');
      git(['add', '.']);
      git(['commit', '--quiet', '-m', 'add contract cutover']);
      const cutoverSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
      writeFileSync(resolve(repository, 'README.md'), 'after cutover docs\n');
      git(['add', '.']);
      git(['commit', '--quiet', '-m', 'document cutover']);
      const releaseSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();

      const firstTarget = targets[0];
      const statePath = resolve(deploymentDirectory, `${firstTarget}-state.json`);
      writeFileSync(
        statePath,
        JSON.stringify({
          schemaVersion: 1,
          target: firstTarget,
          config: `cloudflare/wrangler.${firstTarget}.toml`,
          attempted: true,
          beforeVersionId: `${firstTarget}-before`,
          beforeMessage: `git:${preCutoverSha}`,
          releaseMessage: `git:${releaseSha}`,
        }),
      );
      const changed = (baseSha: string, headSha: string, paths: string[]) =>
        changedRuntimePaths(baseSha, headSha, paths, { runner: git });
      expect(
        contractCutoverRequiresForwardRepair(
          releaseSha,
          markerPath,
          [...targets],
          deploymentDirectory,
          {
            changedRuntimePaths: changed,
            queryCurrent: () => ({
              deploymentId: `${firstTarget}-candidate-deployment`,
              versionId: `${firstTarget}-candidate-version`,
              message: `git:${releaseSha}`,
            }),
          },
        ),
      ).toBe(true);

      writeFileSync(
        statePath,
        JSON.stringify({
          schemaVersion: 1,
          target: firstTarget,
          config: `cloudflare/wrangler.${firstTarget}.toml`,
          attempted: true,
          beforeVersionId: `${firstTarget}-before`,
          beforeMessage: `git:${cutoverSha}`,
          releaseMessage: `git:${releaseSha}`,
        }),
      );
      expect(
        contractCutoverRequiresForwardRepair(
          releaseSha,
          markerPath,
          [...targets],
          deploymentDirectory,
          { changedRuntimePaths: changed },
        ),
      ).toBe(false);
    },
  );

  it.each([
    ['service-control', 'cloudflare/service-control-contract-version.txt', ['pro-room', 'app']],
    [
      'PRO entry password',
      'cloudflare/pro-room-entry-policy-contract-version.txt',
      ['pro-room', 'app'],
    ],
    ['remote-share', 'cloudflare/remote-share-contract-version.txt', ['remote-share', 'app']],
    ['Soro article visibility', 'cloudflare/soro-article-visibility-contract-version.txt', ['app']],
    [
      'PRO system-audio',
      'cloudflare/pro-system-audio-contract-version.txt',
      ['pro-room', 'signaling', 'app'],
    ],
    [
      'Standard room PIN storage',
      'cloudflare/standard-room-pin-storage-contract-version.txt',
      ['signaling'],
    ],
  ] as const)(
    'does not invent a %s candidate boundary before the first Worker deploy',
    (_label, markerPath, targets) => {
      const checkpoint = createDirectory();
      const beforeSha = 'b'.repeat(40);
      const releaseSha = 'c'.repeat(40);
      for (const target of targets) {
        writeFileSync(
          resolve(checkpoint, `${target}-state.json`),
          JSON.stringify({
            schemaVersion: 1,
            target,
            config: `cloudflare/wrangler.${target}.toml`,
            attempted: true,
            beforeVersionId: `${target}-before`,
            beforeMessage: `git:${beforeSha}`,
            releaseMessage: `git:${releaseSha}`,
          }),
        );
      }
      const changedRuntimePaths = () => [markerPath];
      const baselineQuery = (target: string) => ({
        deploymentId: `${target}-before-deployment`,
        versionId: `${target}-before`,
        message: `git:${beforeSha}`,
      });

      expect(
        contractCutoverRequiresForwardRepair(releaseSha, markerPath, [...targets], checkpoint, {
          changedRuntimePaths,
          queryCurrent: baselineQuery,
        }),
      ).toBe(false);

      expect(
        contractCutoverRequiresForwardRepair(releaseSha, markerPath, [...targets], checkpoint, {
          changedRuntimePaths,
          queryCurrent: (target: string) =>
            target === targets[0]
              ? {
                  deploymentId: `${target}-candidate-deployment`,
                  versionId: `${target}-candidate-version`,
                  message: `git:${releaseSha}`,
                }
              : baselineQuery(target),
        }),
      ).toBe(true);

      expect(
        contractCutoverRequiresForwardRepair(releaseSha, markerPath, [...targets], checkpoint, {
          changedRuntimePaths,
          queryCurrent: () => {
            throw new Error('Cloudflare identity unavailable');
          },
        }),
      ).toBe(true);

      expect(
        contractCutoverRequiresForwardRepair(releaseSha, markerPath, [...targets], checkpoint, {
          changedRuntimePaths,
          queryCurrent: baselineQuery,
          requireCheckpointInventory: true,
        }),
      ).toBe(true);

      const truncatedCheckpoint = createDirectory();
      writeFileSync(
        resolve(truncatedCheckpoint, 'recovery-checkpoint.json'),
        JSON.stringify({
          schemaVersion: 1,
          releaseTarget: 'all',
          status: 'captured',
          workers: [
            'pro-room',
            'remote-share',
            'signaling',
            'developer-api-facade',
            'developer-api',
            'app',
          ].map((target) => ({ target })),
        }),
      );
      const retainedTarget = targets[1];
      writeFileSync(
        resolve(truncatedCheckpoint, `${retainedTarget}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target: retainedTarget,
          config: `cloudflare/wrangler.${retainedTarget}.toml`,
          attempted: true,
          beforeVersionId: `${retainedTarget}-before`,
          beforeMessage: `git:${beforeSha}`,
          releaseMessage: `git:${releaseSha}`,
        }),
      );
      expect(
        contractCutoverRequiresForwardRepair(
          releaseSha,
          markerPath,
          [...targets],
          truncatedCheckpoint,
          { changedRuntimePaths, queryCurrent: baselineQuery },
        ),
      ).toBe(true);
    },
  );

  it('treats deleted runtime files as compatibility-relevant changes', () => {
    const repository = createDirectory();
    const git = (args: string[], options: { capture?: boolean } = {}): string =>
      execFileSync('git', ['-C', repository, ...args], {
        encoding: 'utf8',
        stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'pipe',
      });
    git(['init', '--quiet']);
    git(['config', 'user.email', 'release-test@musixquare.invalid']);
    git(['config', 'user.name', 'MUSIXQUARE Release Test']);
    mkdirSync(resolve(repository, 'src'), { recursive: true });
    writeFileSync(resolve(repository, 'src', 'deleted-runtime.ts'), 'export const live = true;\n');
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'base']);
    const baseSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
    rmSync(resolve(repository, 'src', 'deleted-runtime.ts'));
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'delete runtime']);
    const headSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();

    expect(changedRuntimePaths(baseSha, headSha, ['src'], { runner: git })).toEqual([
      'src/deleted-runtime.ts',
    ]);
  });

  it('keeps test and release-tool dependency changes outside the app runtime diff', () => {
    const repository = createDirectory();
    const git = (args: string[], options: { capture?: boolean } = {}): string =>
      execFileSync('git', ['-C', repository, ...args], {
        encoding: 'utf8',
        stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'pipe',
      });
    git(['init', '--quiet']);
    git(['config', 'user.email', 'release-test@musixquare.invalid']);
    git(['config', 'user.name', 'MUSIXQUARE Release Test']);
    mkdirSync(resolve(repository, 'src', '__tests__'), { recursive: true });
    writeFileSync(resolve(repository, 'src', 'app.ts'), 'export const value = 1;\n');
    writeFileSync(resolve(repository, 'src', '__tests__', 'app.test.ts'), 'test("one");\n');
    writeFileSync(resolve(repository, 'package.json'), '{"private":true}\n');
    writeFileSync(resolve(repository, 'package-lock.json'), '{"lockfileVersion":3}\n');
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'base']);
    const baseSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();

    writeFileSync(resolve(repository, 'src', '__tests__', 'app.test.ts'), 'test("two");\n');
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'test only']);
    const testOnlySha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
    const queryCurrent = (target: string) => ({
      deploymentId: `deployment-${target}`,
      versionId: `version-${target}`,
      message: `git:${baseSha} run:1 target:all`,
    });
    const diffWithRepository = (from: string, to: string, paths: string[]) =>
      changedRuntimePaths(from, to, paths, { runner: git });

    expect(
      verifyPartialReleaseCompatibility('signaling', testOnlySha, repository, {
        queryCurrent,
        changedRuntimePaths: diffWithRepository,
        gitRunner: git,
      }).status,
    ).toBe('compatible');

    writeFileSync(
      resolve(repository, 'package-lock.json'),
      '{"lockfileVersion":3,"changed":true}\n',
    );
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'dependency change']);
    const dependencySha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
    expect(
      verifyPartialReleaseCompatibility('signaling', dependencySha, repository, {
        queryCurrent,
        changedRuntimePaths: diffWithRepository,
        gitRunner: git,
      }).status,
    ).toBe('compatible');
  }, 30_000);

  it('allows an app-only release when every unselected Worker is source-equivalent', () => {
    const directory = createDirectory();
    const deployedSha = 'a'.repeat(40);
    const headSha = 'b'.repeat(40);
    const queried: string[] = [];
    const diffed: string[] = [];
    const report = verifyPartialReleaseCompatibility('app', headSha, directory, {
      queryCurrent: (target: string) => {
        queried.push(target);
        return {
          deploymentId: `deployment-${target}`,
          versionId: `version-${target}`,
          message: `git:${deployedSha} run:1 target:all`,
        };
      },
      changedRuntimePaths: (
        _base: string,
        _head: string,
        _paths: string[],
        context: { target: string },
      ) => {
        diffed.push(context.target);
        return [];
      },
    });

    expect(report.status).toBe('compatible');
    expect(queried).not.toContain('app');
    expect(diffed).toEqual(queried);
    expect(report.results).toHaveLength(5);
  });

  it('rechecks every captured unselected deployment identity before a partial deploy', () => {
    const directory = createDirectory();
    const deployedSha = 'a'.repeat(40);
    const headSha = 'b'.repeat(40);
    const currentFor = (target: string) => ({
      deploymentId: `deployment-${target}`,
      versionId: `version-${target}`,
      message: `git:${deployedSha}`,
    });
    const captured = verifyPartialReleaseCompatibility('app', headSha, directory, {
      queryCurrent: currentFor,
      changedRuntimePaths: () => [],
    });
    expect(captured.results).toContainEqual(
      expect.objectContaining({
        target: 'pro-room',
        deployedDeploymentId: 'deployment-pro-room',
        deployedVersionId: 'version-pro-room',
      }),
    );

    const queried: string[] = [];
    const recheck = recheckPartialReleaseCompatibility('app', headSha, directory, {
      queryCurrent: (target: string) => {
        queried.push(target);
        return currentFor(target);
      },
    });
    expect(recheck.status).toBe('compatible');
    expect(queried).toHaveLength(5);
    expect(queried).not.toContain('app');
    expect(recheck.results).toContainEqual(
      expect.objectContaining({
        target: 'pro-room',
        expectedDeploymentId: 'deployment-pro-room',
        currentDeploymentId: 'deployment-pro-room',
        status: 'compatible',
      }),
    );
  });

  it('fails closed when an unselected Worker drifts after compatibility capture', () => {
    const directory = createDirectory();
    const deployedSha = 'a'.repeat(40);
    const headSha = 'b'.repeat(40);
    const currentFor = (target: string) => ({
      deploymentId: `deployment-${target}`,
      versionId: `version-${target}`,
      message: `git:${deployedSha}`,
    });
    verifyPartialReleaseCompatibility('app', headSha, directory, {
      queryCurrent: currentFor,
      changedRuntimePaths: () => [],
    });

    expect(() =>
      recheckPartialReleaseCompatibility('app', headSha, directory, {
        queryCurrent: (target: string) =>
          target === 'signaling'
            ? { ...currentFor(target), deploymentId: 'deployment-signaling-external' }
            : currentFor(target),
      }),
    ).toThrow('signaling production changed after partial-release compatibility was captured');

    const report = JSON.parse(
      readFileSync(resolve(directory, 'partial-release-compatibility-recheck.json'), 'utf8'),
    ) as { status: string; results: Array<{ target: string; status: string }> };
    expect(report.status).toBe('failed');
    expect(report.results).toContainEqual(
      expect.objectContaining({ target: 'signaling', status: 'failed' }),
    );
  });

  it('keeps full releases independent of a partial compatibility snapshot', () => {
    const directory = createDirectory();
    const recheck = recheckPartialReleaseCompatibility('all', 'not-needed', directory, {
      queryCurrent: () => {
        throw new Error('must not query');
      },
    });
    expect(recheck.status).toBe('not-required');
    expect(recheck.results).toEqual([]);
  });

  it('keeps app-owned account migration metadata from forcing a PRO deployment', () => {
    const directory = createDirectory();
    const deployedSha = 'a'.repeat(40);
    const changed = new Set([
      'cloudflare/d1-migrations.manifest.json',
      'cloudflare/auth.schema.sql',
      'cloudflare/auth.account-stats.migration.sql',
    ]);
    const report = verifyPartialReleaseCompatibility('app', 'b'.repeat(40), directory, {
      queryCurrent: (target: string) => ({
        deploymentId: `deployment-${target}`,
        versionId: `version-${target}`,
        message: `git:${deployedSha} run:1 target:all`,
      }),
      changedRuntimePaths: (_base: string, _head: string, paths: string[]) =>
        paths.filter((path) => changed.has(path)),
    });

    expect(report.status).toBe('compatible');
    expect(report.results).toContainEqual(
      expect.objectContaining({ target: 'pro-room', status: 'compatible' }),
    );
  });

  it('still blocks an app-only release when the auth PRO generation contract changed', () => {
    const directory = createDirectory();
    const deployedSha = 'a'.repeat(40);
    expect(() =>
      verifyPartialReleaseCompatibility('app', 'b'.repeat(40), directory, {
        queryCurrent: (target: string) => ({
          deploymentId: `deployment-${target}`,
          versionId: `version-${target}`,
          message: `git:${deployedSha} run:1 target:all`,
        }),
        changedRuntimePaths: (_base: string, _head: string, paths: string[]) =>
          paths.filter((path) => path === 'cloudflare/auth.pro-room-generation.migration.sql'),
      }),
    ).toThrow('pro-room has undeployed production-source changes');

    const report = JSON.parse(
      readFileSync(resolve(directory, 'partial-release-compatibility.json'), 'utf8'),
    ) as {
      results: Array<{ target: string; status: string }>;
    };
    expect(report.results).toContainEqual(
      expect.objectContaining({ target: 'pro-room', status: 'incompatible' }),
    );
  });

  it.each(['cloudflare/pro-room-grants.ts', 'cloudflare/admin-metrics.pro-grants.migration.sql'])(
    'tracks %s as a shared PRO room runtime dependency',
    (changedPath) => {
      const directory = createDirectory();
      const deployedSha = 'a'.repeat(40);
      expect(() =>
        verifyPartialReleaseCompatibility('app', 'b'.repeat(40), directory, {
          queryCurrent: (target: string) => ({
            deploymentId: `deployment-${target}`,
            versionId: `version-${target}`,
            message: `git:${deployedSha} run:1 target:all`,
          }),
          changedRuntimePaths: (_base: string, _head: string, paths: string[]) =>
            paths.filter((path) => path === changedPath),
        }),
      ).toThrow('pro-room has undeployed production-source changes');
    },
  );

  it('blocks a partial release when another Worker has undeployed runtime changes', () => {
    const directory = createDirectory();
    const deployedSha = 'a'.repeat(40);
    const headSha = 'b'.repeat(40);
    expect(() =>
      verifyPartialReleaseCompatibility('app', headSha, directory, {
        queryCurrent: (target: string) => ({
          deploymentId: `deployment-${target}`,
          versionId: `version-${target}`,
          message: `git:${deployedSha} run:1 target:all`,
        }),
        changedRuntimePaths: (
          _base: string,
          _head: string,
          _paths: string[],
          context: { target: string },
        ) => (context.target === 'signaling' ? ['cloudflare/signaling-worker.ts'] : []),
      }),
    ).toThrow('signaling has undeployed production-source changes');

    const report = JSON.parse(
      readFileSync(resolve(directory, 'partial-release-compatibility.json'), 'utf8'),
    ) as { status: string; results: Array<{ target: string; status: string }> };
    expect(report.status).toBe('failed');
    expect(report.results).toContainEqual(
      expect.objectContaining({ target: 'signaling', status: 'incompatible' }),
    );
  });

  it('tracks app runtime sources without treating repository tooling as a Worker contract', () => {
    const directory = createDirectory();
    const report = verifyPartialReleaseCompatibility('signaling', 'b'.repeat(40), directory, {
      queryCurrent: (target: string) => ({
        deploymentId: `deployment-${target}`,
        versionId: `version-${target}`,
        message: `git:${'a'.repeat(40)} run:1 target:all`,
      }),
      changedRuntimePaths: (
        _base: string,
        _head: string,
        paths: string[],
        context: { target: string; kind?: string },
      ) => {
        if (context.target !== 'app') return [];
        if (context.kind === 'dependency-manifest') return [];
        expect(paths).toContain('src');
        expect(paths).toContain('browser');
        expect(paths).toContain('css');
        expect(paths).toContain('.workshop/privacy');
        expect(paths).toContain('.workshop/translate');
        expect(paths).toContain('.workshop/sitemap');
        expect(paths).toContain('.workshop/status');
        expect(paths).toContain('cloudflare/app-static-assets/_headers');
        expect(paths).toContain('scripts/classic-runtime-assets.ts');
        expect(paths).toContain('scripts/browser-target.ts');
        expect(paths).toContain('scripts/locale-recovery-assets.ts');
        expect(paths).toContain('scripts/button-colors.mts');
        expect(paths).toContain('scripts/translation-catalog.ts');
        expect(paths).toContain('scripts/translation-catalog-assets.ts');
        expect(paths).toContain('scripts/auxiliary-browser-assets.ts');
        expect(paths).toContain('scripts/service-worker-asset.ts');
        expect(paths).toContain('scripts/public-font-sheets.mts');
        expect(paths).toContain('scripts/materialize-app-static-headers.mts');
        expect(paths).toContain('tsconfig.browser-classic.json');
        expect(paths).not.toContain('tsconfig.auxiliary-browser.json');
        expect(paths).not.toContain('tsconfig.auxiliary-browser-remote.json');
        expect(paths).toContain('tsconfig.workshop-landing.json');
        expect(paths).toContain('tsconfig.service-worker.json');
        expect(paths).not.toContain('package.json');
        expect(paths).not.toContain('package-lock.json');
        return [];
      },
    });
    expect(report.status).toBe('compatible');
  });

  it('blocks an unselected app when its production dependency resolution changed', () => {
    const repository = createDirectory();
    const git = (args: string[], options: { capture?: boolean } = {}): string =>
      execFileSync('git', ['-C', repository, ...args], {
        encoding: 'utf8',
        stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'pipe',
      });
    const packageState = (version: string) => ({
      packageJson: JSON.stringify({ dependencies: { peerjs: '^1.0.0' } }),
      packageLock: JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { dependencies: { peerjs: '^1.0.0' } },
          'node_modules/peerjs': {
            version,
            resolved: `https://registry.example/peerjs-${version}.tgz`,
            integrity: `sha512-${version}`,
          },
          'node_modules/test-only': { version: '1.0.0', dev: true },
        },
      }),
    });
    git(['init', '--quiet']);
    git(['config', 'user.email', 'release-test@musixquare.invalid']);
    git(['config', 'user.name', 'MUSIXQUARE Release Test']);
    const before = packageState('1.0.0');
    writeFileSync(resolve(repository, 'package.json'), before.packageJson);
    writeFileSync(resolve(repository, 'package-lock.json'), before.packageLock);
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'base']);
    const baseSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
    const after = packageState('1.1.0');
    writeFileSync(resolve(repository, 'package-lock.json'), after.packageLock);
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'runtime dependency update']);
    const headSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
    const queryCurrent = (target: string) => ({
      deploymentId: `deployment-${target}`,
      versionId: `version-${target}`,
      message: `git:${baseSha}`,
    });
    const diffWithRepository = (from: string, to: string, paths: string[]) =>
      changedRuntimePaths(from, to, paths, { runner: git });

    expect(changedAppRuntimeDependencies(baseSha, headSha, { runner: git })).toEqual([
      'package.json#dependencies',
      'package-lock.json#production-resolution',
    ]);
    expect(() =>
      verifyPartialReleaseCompatibility('signaling', headSha, repository, {
        queryCurrent,
        changedRuntimePaths: diffWithRepository,
        gitRunner: git,
      }),
    ).toThrow('app has undeployed production-source changes');
  });

  // About 70 git processes: 24 to 41 s on a loaded Windows machine, past the
  // 30 s it had, so it gets more room.
  it('blocks an unselected app when a localized build input changes', () => {
    const repository = createDirectory();
    const git = (args: string[], options: { capture?: boolean } = {}): string =>
      execFileSync('git', ['-C', repository, ...args], {
        encoding: 'utf8',
        stdio: options.capture ? ['ignore', 'pipe', 'inherit'] : 'pipe',
      });
    const helpers = [
      'scripts/materialize-localized-html.mts',
      '.workshop/translate/catalog-client.ts',
      '.workshop/sitemap/main.ts',
      'scripts/translation-catalog.ts',
      'scripts/translation-catalog-assets.ts',
      'scripts/localized-html-lib.mts',
      'scripts/locale-seo-metadata.mts',
      'scripts/service-worker-app-shell-guard-lib.mts',
      'fonts/noto/noto-sans-devanagari/devanagari.woff2',
      'fonts/inter/inter-latin.woff2',
      'fonts/app/noto-sans-kr/kr.119.woff2',
    ];
    git(['init', '--quiet']);
    git(['config', 'user.email', 'release-test@musixquare.invalid']);
    git(['config', 'user.name', 'MUSIXQUARE Release Test']);
    mkdirSync(resolve(repository, 'scripts'), { recursive: true });
    for (const helper of helpers) {
      mkdirSync(resolve(repository, helper, '..'), { recursive: true });
      writeFileSync(resolve(repository, helper), 'export const value = 1;\n');
    }
    writeFileSync(resolve(repository, 'package.json'), '{"private":true}\n');
    writeFileSync(resolve(repository, 'package-lock.json'), '{"lockfileVersion":3}\n');
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'build helpers baseline']);
    const baseSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
    for (const changedHelper of helpers) {
      for (const helper of helpers) {
        writeFileSync(
          resolve(repository, helper),
          `export const value = ${helper === changedHelper ? 2 : 1};\n`,
        );
      }
      git(['add', '.']);
      git(['commit', '--quiet', '-m', 'build helper change']);
      const headSha = git(['rev-parse', 'HEAD'], { capture: true }).trim();
      expect(() =>
        verifyPartialReleaseCompatibility('signaling', headSha, repository, {
          queryCurrent: (target: string) => ({
            deploymentId: `deployment-${target}`,
            versionId: `version-${target}`,
            message: `git:${baseSha}`,
          }),
          changedRuntimePaths: (from, to, paths) =>
            changedRuntimePaths(from, to, paths, { runner: git }),
          gitRunner: git,
        }),
      ).toThrow('app has undeployed production-source changes');
      const report = JSON.parse(
        readFileSync(resolve(repository, 'partial-release-compatibility.json'), 'utf8'),
      ) as { results: Array<{ target: string; changedPaths: string[] }> };
      expect(report.results.find((result) => result.target === 'app')?.changedPaths).toEqual([
        changedHelper,
      ]);
    }
  }, 90_000);

  it('invokes npm through its JavaScript CLI on Windows', () => {
    expect(
      npmInvocation('win32', {
        nodeExecutable: 'C:/Node/node.exe',
        environment: {},
        fileExists: (path: string) => path.replaceAll('\\', '/').endsWith('/npm-cli.js'),
      }),
    ).toEqual({
      executable: 'C:/Node/node.exe',
      prefixArgs: ['C:\\Node\\node_modules\\npm\\bin\\npm-cli.js'],
    });
    expect(npmInvocation('linux')).toEqual({ executable: 'npm', prefixArgs: [] });
  });

  it('treats both Developer API Workers as selected and fails closed without release provenance', () => {
    const directory = createDirectory();
    const queried: string[] = [];
    expect(() =>
      verifyPartialReleaseCompatibility('developer-api', 'b'.repeat(40), directory, {
        queryCurrent: (target: string) => {
          queried.push(target);
          return {
            deploymentId: `deployment-${target}`,
            versionId: `version-${target}`,
            message: target === 'remote-share' ? 'manual release' : `git:${'a'.repeat(40)}`,
          };
        },
        changedRuntimePaths: () => [],
      }),
    ).toThrow('does not record a git:<40-char-sha>');
    expect(queried).not.toContain('developer-api-facade');
    expect(queried).not.toContain('developer-api');
  });

  it('does not query production compatibility state for a full release', () => {
    const directory = createDirectory();
    const report = verifyPartialReleaseCompatibility('all', 'not-needed', directory, {
      queryCurrent: () => {
        throw new Error('must not query');
      },
    });
    expect(report.status).toBe('not-required');
    expect(report.results).toEqual([]);
  });

  it('requires exactly one 100% production version', () => {
    expect(productionVersion(deployment('before'), 'fixture')).toBe('before');
    expect(() =>
      productionVersion(
        {
          versions: [
            { version_id: 'old', percentage: 50 },
            { version_id: 'new', percentage: 50 },
          ],
        },
        'fixture',
      ),
    ).toThrow('exactly one 100% production version');
  });

  it('records before, attempted, and after versions for a deploy', () => {
    const directory = createDirectory();
    writeFileSync(
      resolve(directory, 'signaling-before.json'),
      JSON.stringify(deployment('before')),
    );

    const prepare = runScript(['prepare', 'signaling', directory], {
      RELEASE_MESSAGE: CANONICAL_RELEASE_MESSAGE,
    });
    expect(prepare.status, String(prepare.stderr)).toBe(0);
    expect(readFileSync(resolve(directory, 'signaling-state.json'), 'utf8')).toBe(
      `${JSON.stringify(
        {
          schemaVersion: 1,
          target: 'signaling',
          config: 'cloudflare/wrangler.signaling.toml',
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
          beforeDeploymentId: 'deployment-before',
          beforeVersionId: 'before',
          beforeMessage: CANONICAL_RELEASE_MESSAGE,
          beforeCreatedOn: null,
          attempted: false,
          afterDeploymentId: null,
          afterVersionId: null,
          changed: false,
        },
        null,
        2,
      )}\n`,
    );
    expect(runScript(['attempt', 'signaling', directory]).status).toBe(0);
    recordCurrentDeployment('signaling', directory, {
      queryCurrent: () => deploymentRead(deployment('after')),
    });

    const state = JSON.parse(
      readFileSync(resolve(directory, 'signaling-state.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(state).toMatchObject({
      target: 'signaling',
      beforeVersionId: 'before',
      afterVersionId: 'after',
      attempted: true,
      changed: true,
      ownedByRelease: true,
    });
    expect(runScript(['version', 'signaling', directory]).stdout).toBe('after');
  });

  it('stops before deploy when production changed after preparation', () => {
    for (const [label, current] of [
      [
        'deployment',
        { deploymentId: 'deployment-external', versionId: 'before', message: 'external' },
      ],
      [
        'version',
        { deploymentId: 'deployment-before', versionId: 'external', message: 'external' },
      ],
    ] as const) {
      const directory = createDirectory();
      writeFileSync(
        resolve(directory, 'signaling-before.json'),
        JSON.stringify(deployment('before')),
      );
      expect(
        runScript(['prepare', 'signaling', directory], {
          RELEASE_MESSAGE: CANONICAL_RELEASE_MESSAGE,
        }).status,
      ).toBe(0);

      expect(() =>
        preflight('signaling', directory, {
          queryCurrent: () => current,
        }),
      ).toThrow('production changed after release preparation');
      const state = JSON.parse(
        readFileSync(resolve(directory, 'signaling-state.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(state.attempted, label).toBe(false);
      expect(state.preflightCheckedAt, label).toBeUndefined();
    }
  });

  it('records a successful preflight only when deployment and version still match', () => {
    const directory = createDirectory();
    writeFileSync(resolve(directory, 'app-before.json'), JSON.stringify(deployment('before')));
    expect(
      runScript(['prepare', 'app', directory], { RELEASE_MESSAGE: CANONICAL_RELEASE_MESSAGE })
        .status,
    ).toBe(0);

    preflight('app', directory, {
      queryCurrent: () => ({
        deploymentId: 'deployment-before',
        versionId: 'before',
        message: 'release-message',
      }),
    });

    const state = JSON.parse(readFileSync(resolve(directory, 'app-state.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(state).toMatchObject({
      attempted: false,
      preflightDeploymentId: 'deployment-before',
      preflightVersionId: 'before',
    });
    expect(state.preflightCheckedAt).toEqual(expect.any(String));
  });

  it('captures every selected Worker baseline before any production mutation', () => {
    const directory = createDirectory();
    const queried: string[] = [];
    const report = captureDeploymentCheckpoint(
      'developer-api',
      CANONICAL_RELEASE_MESSAGE,
      directory,
      {
        queryCurrent: (target: string) => {
          queried.push(target);
          return {
            deployment: deployment(`${target}-before`),
            deploymentId: `deployment-${target}-before`,
            versionId: `${target}-before`,
            message: `git:${'b'.repeat(40)}`,
          };
        },
      },
    );

    expect(queried).toEqual(['developer-api-facade', 'developer-api']);
    expect(report).toMatchObject({ releaseTarget: 'developer-api', status: 'captured' });
    for (const target of queried) {
      expect(
        JSON.parse(readFileSync(resolve(directory, `${target}-state.json`), 'utf8')),
      ).toMatchObject({
        target,
        attempted: true,
        beforeVersionId: `${target}-before`,
        releaseMessage: CANONICAL_RELEASE_MESSAGE,
      });
    }
  });

  it('fails emergency code-only deployment on tracked external-state drift', () => {
    const directory = createDirectory();
    writeFileSync(
      resolve(directory, 'app-state.json'),
      JSON.stringify({
        schemaVersion: 1,
        target: 'app',
        config: 'cloudflare/wrangler.app.toml',
        attempted: true,
        beforeVersionId: 'before',
        beforeMessage: `git:${'b'.repeat(40)}`,
        releaseMessage: `git:${'c'.repeat(40)}`,
      }),
    );
    const changed = vi.fn(() => ['cloudflare/r2-cors.remote-share.json']);

    expect(() =>
      verifyEmergencyCodeOnly('c'.repeat(40), directory, { changedRuntimePaths: changed }),
    ).toThrow('Emergency deployment is code-only');
    expect(changed).toHaveBeenCalledWith(
      'b'.repeat(40),
      'c'.repeat(40),
      EMERGENCY_EXTERNAL_STATE_PATHS,
      expect.any(Object),
    );
    expect(
      JSON.parse(readFileSync(resolve(directory, 'emergency-code-only.json'), 'utf8')),
    ).toMatchObject({ status: 'failed' });
  });

  it('rejects a noncanonical ownership message before any deploy attempt', () => {
    const directory = createDirectory();
    writeFileSync(resolve(directory, 'app-before.json'), JSON.stringify(deployment('before')));

    for (const message of [
      `${CANONICAL_RELEASE_MESSAGE} run:123`,
      `git:${'A'.repeat(40)}`,
      'release-message',
    ]) {
      const result = runScript(['prepare', 'app', directory], { RELEASE_MESSAGE: message });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('must be exactly git:<40-char-lowercase-sha>');
    }
  });

  it('retries transient current-deployment queries with bounded backoff', () => {
    const directory = createDirectory();
    const delays: number[] = [];
    let attempts = 0;
    const current = queryCurrent('remote-share', 'wrangler.toml', resolve(directory, 'now.json'), {
      runner: () => {
        attempts += 1;
        if (attempts < 3) throw new Error('temporary Cloudflare 503');
        return JSON.stringify(deployment('current'));
      },
      retry: {
        maxAttempts: 3,
        baseDelayMs: 10,
        maxDelayMs: 20,
        sleep: (delayMs: number) => delays.push(delayMs),
        onRetry: () => undefined,
      },
    });

    expect(current.versionId).toBe('current');
    expect(attempts).toBe(3);
    expect(delays).toEqual([10, 20]);
  });

  it('creates the deployment artifact directory for standalone compatibility queries', () => {
    const directory = resolve(createDirectory(), 'not-created-yet', 'nested');
    const outputPath = resolve(directory, 'current.json');
    const current = queryCurrent('app', 'wrangler.toml', outputPath, {
      runner: () => JSON.stringify(deployment('current')),
      retry: { maxAttempts: 1 },
    });

    expect(current.versionId).toBe('current');
    expect(JSON.parse(readFileSync(outputPath, 'utf8'))).toEqual(deployment('current'));
  });

  it('stops retrying after the configured attempt budget', () => {
    const delays: number[] = [];
    let attempts = 0;

    expect(() =>
      retrySync(
        'always failing operation',
        () => {
          attempts += 1;
          throw new Error('still unavailable');
        },
        {
          maxAttempts: 3,
          baseDelayMs: 10,
          maxDelayMs: 15,
          sleep: (delayMs: number) => delays.push(delayMs),
          onRetry: () => undefined,
        },
      ),
    ).toThrow('still unavailable');
    expect(attempts).toBe(3);
    expect(delays).toEqual([10, 15]);
  });

  it('issues rollback only after two exact identity reads under the release writer lease', () => {
    const directory = createDirectory();
    let queries = 0;
    const runner = vi.fn();
    const state = {
      target: 'app',
      beforeVersionId: 'before',
      afterVersionId: 'after',
      afterDeploymentId: 'deployment-after',
      releaseMessage: CANONICAL_RELEASE_MESSAGE,
      ownedByRelease: true,
      config: 'wrangler.toml',
    };

    const result = runRollbackWithRetry(state, 'rollback-message', {
      outputPath: resolve(directory, 'rollback-current.json'),
      queryCurrent: () => {
        queries += 1;
        return {
          versionId: 'after',
          deploymentId: 'deployment-after',
          message: CANONICAL_RELEASE_MESSAGE,
        };
      },
      runner,
      retry: {
        maxAttempts: 3,
        baseDelayMs: 5,
        maxDelayMs: 10,
        sleep: () => undefined,
        onRetry: () => undefined,
      },
    });

    expect(result.status).toBe('command-issued');
    expect(queries).toBe(2);
    expect(result.commandIssued).toBe(true);
    expect(runner).toHaveBeenCalledWith([
      'rollback',
      'before',
      '--config',
      'wrangler.toml',
      '--message',
      'rollback-message',
      '--yes',
    ]);
  });

  it('does not issue another rollback when an external deploy appears between attempts', () => {
    const directory = createDirectory();
    let queries = 0;
    const runner = vi.fn();
    const state = {
      target: 'signaling',
      beforeVersionId: 'before',
      afterVersionId: 'after',
      afterDeploymentId: 'deployment-after',
      releaseMessage: CANONICAL_RELEASE_MESSAGE,
      ownedByRelease: true,
      config: 'wrangler.toml',
    };

    const result = runRollbackWithRetry(state, 'rollback-message', {
      outputPath: resolve(directory, 'rollback-current.json'),
      queryCurrent: () => {
        queries += 1;
        return {
          versionId: queries === 1 ? 'after' : 'external',
          deploymentId: queries === 1 ? 'deployment-after' : 'deployment-external',
          message: queries === 1 ? CANONICAL_RELEASE_MESSAGE : 'manual-deploy',
        };
      },
      runner,
      retry: {
        maxAttempts: 3,
        baseDelayMs: 5,
        maxDelayMs: 10,
        sleep: () => undefined,
        onRetry: () => undefined,
      },
    });

    expect(result.status).toBe('conflict');
    expect(queries).toBe(2);
    expect(result.commandIssued).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it('does not issue rollback when the first ownership read already sees external drift', () => {
    const directory = createDirectory();
    const runner = vi.fn();
    const state = {
      target: 'app',
      beforeVersionId: 'before',
      afterVersionId: 'after',
      afterDeploymentId: 'deployment-after',
      releaseMessage: CANONICAL_RELEASE_MESSAGE,
      ownedByRelease: true,
      config: 'wrangler.toml',
    };

    const result = runRollbackWithRetry(state, 'rollback-message', {
      outputPath: resolve(directory, 'rollback-current.json'),
      queryCurrent: () => ({
        versionId: 'external',
        deploymentId: 'deployment-external',
        message: 'manual-deploy',
      }),
      runner,
      retry: {
        maxAttempts: 1,
        baseDelayMs: 5,
        maxDelayMs: 10,
        sleep: () => undefined,
        onRetry: () => undefined,
      },
    });

    expect(result.status).toBe('conflict');
    expect(result.commandIssued).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it('tolerates delayed rollback visibility', () => {
    const directory = createDirectory();

    const verifyDelays: number[] = [];
    let verifyAttempts = 0;
    const restored = verifyProductionVersion(
      'app',
      'wrangler.toml',
      'before',
      resolve(directory, 'rollback.json'),
      {
        runner: () => {
          verifyAttempts += 1;
          return JSON.stringify(deployment(verifyAttempts < 3 ? 'after' : 'before'));
        },
        retry: {
          maxAttempts: 3,
          baseDelayMs: 5,
          maxDelayMs: 10,
          sleep: (delayMs: number) => verifyDelays.push(delayMs),
          onRetry: () => undefined,
        },
      },
    );
    expect(restored.versionId).toBe('before');
    expect(verifyAttempts).toBe(3);
    expect(verifyDelays).toEqual([5, 10]);
  });

  it('rejects a missing deployment change and an externally owned version', () => {
    for (const [suffix, after] of [
      ['unchanged', deployment('before')],
      ['external', deployment('after', 'another-release')],
    ] as const) {
      const directory = createDirectory();
      writeFileSync(resolve(directory, 'app-before.json'), JSON.stringify(deployment('before')));
      expect(
        runScript(['prepare', 'app', directory], { RELEASE_MESSAGE: CANONICAL_RELEASE_MESSAGE })
          .status,
      ).toBe(0);
      expect(runScript(['attempt', 'app', directory]).status).toBe(0);

      expect(
        () =>
          recordCurrentDeployment('app', directory, {
            queryCurrent: () => deploymentRead(after),
            waitForVisibility: false,
          }),
        suffix,
      ).toThrow(
        suffix === 'unchanged'
          ? 'app deploy did not create a new 100% production version.'
          : 'app production deployment is not owned by this release.',
      );
      const state = JSON.parse(
        readFileSync(resolve(directory, 'app-state.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(state).toMatchObject(
        suffix === 'unchanged'
          ? { changed: false, ownedByRelease: true }
          : { changed: true, ownedByRelease: false },
      );
    }
  });

  it('keeps reading after a deploy until this release owns the new 100% version', () => {
    const directory = prepareAttemptedRelease('app');
    const stale = deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON);
    const owned = deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON);
    const { query, reads } = sequencedDeploymentQuery([stale, stale, owned]);
    const { delays, retry } = recordingRetry(4);

    const state = recordCurrentDeployment('app', directory, {
      queryCurrent: query,
      visibilityRetry: retry,
    });

    expect(reads).toEqual([
      'app:deployment-before',
      'app:deployment-before',
      'app:deployment-after',
    ]);
    expect(delays).toEqual([5, 10]);
    expect(state).toMatchObject({
      beforeVersionId: 'before',
      beforeCreatedOn: BASELINE_CREATED_ON,
      afterDeploymentId: 'deployment-after',
      afterVersionId: 'after',
      afterMessage: CANONICAL_RELEASE_MESSAGE,
      afterCreatedOn: RELEASE_CREATED_ON,
      changed: true,
      ownedByRelease: true,
      visibilityReads: 3,
    });
    const staleIdentity = {
      deploymentId: 'deployment-before',
      versionId: 'before',
      message: BASELINE_RELEASE_MESSAGE,
      createdOn: BASELINE_CREATED_ON,
    };
    expect(readState(directory, 'app')).toMatchObject({
      afterVersionId: 'after',
      staleReads: [staleIdentity, staleIdentity],
    });
    expect(JSON.parse(readFileSync(resolve(directory, 'app.json'), 'utf8'))).toEqual(owned);
  });

  it('keeps reading past a stale deployment older than the captured baseline', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('older', `git:${'c'.repeat(40)}`, OLDER_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(3);

    const state = recordCurrentDeployment('app', directory, {
      queryCurrent: query,
      visibilityRetry: retry,
    });

    expect(reads).toEqual(['app:deployment-older', 'app:deployment-after']);
    expect(delays).toEqual([5]);
    expect(state).toMatchObject({ afterVersionId: 'after', changed: true, ownedByRelease: true });
  });

  it('fails at once on a newer deployment this release does not own, as the single read did', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('external', 'manual-deploy', NEWER_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(4);

    expect(() =>
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toThrow('app production deployment is not owned by this release.');
    expect(reads).toEqual(['app:deployment-external']);
    expect(delays).toEqual([]);
    expect(readState(directory, 'app')).toMatchObject({
      afterVersionId: 'external',
      changed: true,
      ownedByRelease: false,
      visibilityReads: 1,
      staleReads: [],
    });
  });

  it('treats only the captured baseline as stale when a creation time is unreadable', () => {
    for (const [label, baselineCreatedOn, foreignCreatedOn] of [
      ['answer without a creation time', BASELINE_CREATED_ON, undefined],
      ['baseline without a creation time', '', OLDER_CREATED_ON],
    ] as const) {
      const directory = prepareAttemptedRelease('app', baselineCreatedOn);
      const { query, reads } = sequencedDeploymentQuery([
        deployment('external', 'manual-deploy', foreignCreatedOn),
        deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
      ]);
      const { delays, retry } = recordingRetry(4);

      expect(
        () =>
          recordCurrentDeployment('app', directory, {
            queryCurrent: query,
            visibilityRetry: retry,
          }),
        label,
      ).toThrow('app production deployment is not owned by this release.');
      expect(reads, label).toHaveLength(1);
      expect(delays, label).toEqual([]);
    }
  });

  it('records the last stale read, never as its own, and names the lag once the budget runs out', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(3);

    expect(() =>
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toThrow('app deployments list still answered deployment deployment-before / version before');
    expect(() =>
      recordCurrentDeployment('app', prepareAttemptedRelease('app'), {
        queryCurrent: sequencedDeploymentQuery([
          deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
        ]).query,
        visibilityRetry: recordingRetry(2).retry,
      }),
    ).toThrow("after 2 reads; this release's new 100% production version never became visible.");
    expect(reads).toHaveLength(3);
    expect(delays).toEqual([5, 10]);
    const state = readState(directory, 'app');
    expect(state).toMatchObject({
      afterDeploymentId: 'deployment-before',
      afterVersionId: 'before',
      changed: false,
      ownedByRelease: false,
      visibilityReads: 3,
    });
    expect(state.staleReads).toHaveLength(3);
  });

  it('fails naming the lag when only older stale answers come through the budget', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('external', 'manual-deploy', OLDER_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(2);

    expect(() =>
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toThrow('app deployments list still answered deployment deployment-external');
    expect(reads).toHaveLength(2);
    expect(delays).toEqual([5]);
    expect(readState(directory, 'app')).toMatchObject({
      afterVersionId: 'external',
      changed: true,
      ownedByRelease: false,
    });
  });

  it('keeps reading past an earlier deployment of the same commit made before the baseline', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('earlier-same-commit', CANONICAL_RELEASE_MESSAGE, OLDER_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(3);

    expect(
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toMatchObject({ afterVersionId: 'after', ownedByRelease: true });
    expect(reads).toEqual(['app:deployment-earlier-same-commit', 'app:deployment-after']);
    expect(delays).toEqual([5]);
  });

  it('never takes a persisting earlier deployment of the same commit as its own', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('earlier-same-commit', CANONICAL_RELEASE_MESSAGE, OLDER_CREATED_ON),
    ]);
    const { retry } = recordingRetry(2);

    expect(() =>
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toThrow('never became visible');
    expect(reads).toHaveLength(2);
    expect(readState(directory, 'app')).toMatchObject({
      afterVersionId: 'earlier-same-commit',
      ownedByRelease: false,
    });
  });

  it('treats an answer created at the same time as the captured baseline as stale', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('same-time', 'manual-deploy', BASELINE_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { retry } = recordingRetry(3);

    expect(
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toMatchObject({ afterVersionId: 'after', ownedByRelease: true });
    expect(reads).toHaveLength(2);
  });

  it('leaves no app.json when the first read fails', () => {
    const directory = prepareAttemptedRelease('app');

    expect(() =>
      recordCurrentDeployment('app', directory, {
        queryOptions: {
          runner: () => {
            throw new Error('Cloudflare API 503');
          },
          retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1, sleep: () => undefined },
        },
        visibilityRetry: recordingRetry(3).retry,
      }),
    ).toThrow('Cloudflare API 503');
    expect(existsSync(resolve(directory, 'app.json'))).toBe(false);
    expect(readState(directory, 'app')).toMatchObject({ visibilityReads: 0, staleReads: [] });
  });

  it('judges ownership by message, so a stale baseline lets an earlier deployment of the same commit pass', () => {
    // The captured baseline is an older deployment while production already
    // runs an earlier deployment of this same commit; both the single read and
    // the wait take that deployment as this release's own.
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('earlier-same-commit', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(4);

    expect(
      recordCurrentDeployment('app', directory, { queryCurrent: query, visibilityRetry: retry }),
    ).toMatchObject({ afterVersionId: 'earlier-same-commit', ownedByRelease: true });
    expect(reads).toHaveLength(1);
    expect(delays).toEqual([]);
  });

  it('does not stretch a failing deployment read across the visibility budget', () => {
    const directory = prepareAttemptedRelease('app');
    let calls = 0;
    const { delays, retry } = recordingRetry(4);

    expect(() =>
      recordCurrentDeployment('app', directory, {
        queryCurrent: () => {
          calls += 1;
          throw new Error('Cloudflare API 503');
        },
        visibilityRetry: retry,
      }),
    ).toThrow('Cloudflare API 503');
    expect(calls).toBe(1);
    expect(delays).toEqual([]);
    expect(readState(directory, 'app')).toMatchObject({ afterVersionId: null, changed: false });
  });

  it('waits through the real deployment query and keeps its read retry inside each read', () => {
    const directory = prepareAttemptedRelease('app');
    const stale = JSON.stringify(
      deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
    );
    const owned = deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON);
    const answers = [stale, stale, JSON.stringify(owned)];
    let calls = 0;
    const { delays, retry } = recordingRetry(4);

    const state = recordCurrentDeployment('app', directory, {
      queryOptions: {
        runner: () => answers[Math.min(calls++, answers.length - 1)],
        retry: { maxAttempts: 4, baseDelayMs: 1, maxDelayMs: 2, sleep: () => undefined },
      },
      visibilityRetry: retry,
    });

    expect(calls).toBe(3);
    expect(delays).toEqual([5, 10]);
    expect(state).toMatchObject({
      afterVersionId: 'after',
      afterCreatedOn: RELEASE_CREATED_ON,
      ownedByRelease: true,
    });
    expect(readFileSync(resolve(directory, 'app.json'), 'utf8')).toBe(
      `${JSON.stringify(owned, null, 2)}\n`,
    );
  });

  it('rethrows a read that keeps failing after a stale answer without spending the visibility budget', () => {
    const directory = prepareAttemptedRelease('app');
    const stale = deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON);
    let calls = 0;
    const queryDelays: number[] = [];
    const { delays, retry } = recordingRetry(6);

    expect(() =>
      recordCurrentDeployment('app', directory, {
        queryOptions: {
          runner: () => {
            calls += 1;
            if (calls === 1) return JSON.stringify(stale);
            throw new Error('Cloudflare API 503');
          },
          retry: {
            maxAttempts: 4,
            baseDelayMs: 1,
            maxDelayMs: 2,
            sleep: (delayMs: number) => queryDelays.push(delayMs),
            onRetry: () => undefined,
          },
        },
        visibilityRetry: retry,
      }),
    ).toThrow('Cloudflare API 503');
    expect(calls).toBe(5);
    expect(queryDelays).toEqual([1, 2, 2]);
    expect(delays).toEqual([5]);
    expect(JSON.parse(readFileSync(resolve(directory, 'app.json'), 'utf8'))).toEqual(stale);
    const state = readState(directory, 'app');
    expect(state).toMatchObject({ afterVersionId: null, changed: false, visibilityReads: 1 });
    expect(state.staleReads).toHaveLength(1);
  });

  it('waits at most 59.5 s of backoff over 18 reads by default after a deploy', () => {
    const directory = prepareAttemptedRelease('app');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
    ]);
    const delays: number[] = [];

    expect(() =>
      recordCurrentDeployment('app', directory, {
        queryCurrent: query,
        visibilityRetry: {
          sleep: (delayMs: number) => delays.push(delayMs),
          onRetry: () => undefined,
        },
      }),
    ).toThrow('after 18 reads');
    expect(reads).toHaveLength(18);
    expect(delays).toEqual([500, 1_000, 2_000, ...Array.from({ length: 14 }, () => 4_000)]);
    expect(delays.reduce((total, delayMs) => total + delayMs, 0)).toBe(59_500);
  });

  it('names each stale answer in the job log instead of reporting a failure', () => {
    const directory = prepareAttemptedRelease('app');
    const { query } = sequencedDeploymentQuery([
      deployment('before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      recordCurrentDeployment('app', directory, {
        queryCurrent: query,
        visibilityRetry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 10, sleep: () => undefined },
      });
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0]?.[0]);
      expect(line).toContain('app new deployment visibility: production still shows deployment');
      expect(line).toContain('deployment-before / version before');
      expect(line).toContain(BASELINE_CREATED_ON);
      expect(line).toContain('reading again in 5 ms');
      expect(line).not.toContain('failed on attempt');
    } finally {
      warn.mockRestore();
    }
  });

  it('reads once without waiting when the deploy command itself failed', () => {
    const stale = deployment('before', BASELINE_RELEASE_MESSAGE);

    const once = prepareAttemptedRelease('app');
    const onceQuery = sequencedDeploymentQuery([stale, deployment('after')]);
    const onceRetry = recordingRetry(4);
    expect(() =>
      recordCurrentForMode('app', 'once', once, {
        queryCurrent: onceQuery.query,
        visibilityRetry: onceRetry.retry,
      }),
    ).toThrow('app deploy did not create a new 100% production version.');
    expect(onceQuery.reads).toHaveLength(1);
    expect(onceRetry.delays).toEqual([]);

    const wait = prepareAttemptedRelease('app');
    const waitQuery = sequencedDeploymentQuery([stale, deployment('after')]);
    const waitRetry = recordingRetry(4);
    expect(
      recordCurrentForMode('app', 'wait', wait, {
        queryCurrent: waitQuery.query,
        visibilityRetry: waitRetry.retry,
      }),
    ).toMatchObject({ afterVersionId: 'after', ownedByRelease: true });
    expect(waitQuery.reads).toHaveLength(2);
    expect(waitRetry.delays).toEqual([5]);

    const query = vi.fn();
    expect(() =>
      recordCurrentForMode('app', 'sometimes', createDirectory(), { queryCurrent: query }),
    ).toThrow('record-current needs "wait" or "once"');
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects an unknown record-current target or wait mode before any production read', () => {
    const directory = createDirectory();
    const unknownTarget = runScript(['record-current', 'unknown-worker', 'wait', directory]);
    expect(unknownTarget.status).not.toBe(0);
    expect(String(unknownTarget.stderr)).toContain('Unknown release target: unknown-worker');

    const unknownMode = runScript(['record-current', 'app', 'sometimes', directory]);
    expect(unknownMode.status).not.toBe(0);
    expect(String(unknownMode.stderr)).toContain('record-current needs "wait" or "once"');
  });

  it('rethrows at once when the retry predicate rejects the error', () => {
    const delays: number[] = [];
    let attempts = 0;

    expect(() =>
      retrySync(
        'selective operation',
        () => {
          attempts += 1;
          throw new Error('not retryable');
        },
        {
          maxAttempts: 5,
          baseDelayMs: 5,
          maxDelayMs: 10,
          sleep: (delayMs: number) => delays.push(delayMs),
          onRetry: () => undefined,
          shouldRetry: (error: unknown) => error instanceof Error && error.message === 'retryable',
        },
      ),
    ).toThrow('not retryable');
    expect(attempts).toBe(1);
    expect(delays).toEqual([]);
  });

  it('rolls back only a version owned by the failed release', () => {
    const state = {
      beforeVersionId: 'before',
      afterVersionId: 'after',
      afterDeploymentId: 'deployment-after',
      releaseMessage: CANONICAL_RELEASE_MESSAGE,
      ownedByRelease: true,
    };
    expect(rollbackDisposition(state, { versionId: 'before', message: null })).toBe(
      'already-restored',
    );
    expect(
      rollbackDisposition(state, {
        versionId: 'after',
        deploymentId: 'deployment-after',
        message: 'anything',
      }),
    ).toBe('rollback');
    expect(
      rollbackDisposition(state, {
        versionId: 'after',
        deploymentId: 'deployment-external',
        message: 'another-release',
      }),
    ).toBe('conflict');
    expect(
      rollbackDisposition(
        { ...state, afterVersionId: null },
        { versionId: 'unrecorded-after', message: CANONICAL_RELEASE_MESSAGE },
      ),
    ).toBe('rollback');
    expect(rollbackDisposition(state, { versionId: 'newer', message: 'another-release' })).toBe(
      'conflict',
    );
    expect(
      rollbackDisposition(
        { beforeVersionId: 'before', releaseMessage: null },
        { versionId: 'candidate', message: null },
      ),
    ).toBe('conflict');
    expect(
      rollbackDisposition(
        { beforeVersionId: 'before', releaseMessage: 'git:not-a-sha' },
        { versionId: 'before', message: 'git:not-a-sha' },
      ),
    ).toBe('conflict');
  });

  // The rollback reads the checkpoint, which was written before the first
  // deploy; what the deploy steps recorded lies in a directory of its own.
  function prepareRollback(targets: readonly string[], recorded: readonly string[] = targets) {
    const checkpoint = createDirectory();
    const recordDirectory = createDirectory();
    for (const target of targets) {
      writeRecordedState(recordDirectory, target, `${target}-after`);
      writeFileSync(
        resolve(checkpoint, `${target}-state.json`),
        JSON.stringify({
          ...readState(recordDirectory, target),
          beforeMessage: BASELINE_RELEASE_MESSAGE,
          ownedByRelease: undefined,
          afterDeploymentId: null,
          afterVersionId: null,
          afterCreatedOn: undefined,
        }),
      );
      if (!recorded.includes(target)) rmSync(resolve(recordDirectory, `${target}-state.json`));
    }
    return { checkpoint, recordDirectory };
  }
  const rollbackAnswers = (target: string) => ({
    baseline: deployment(`${target}-before`, BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
    candidate: deployment(`${target}-after`, CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    restored: {
      ...deployment(`${target}-before`, `rollback ${BASELINE_RELEASE_MESSAGE}`, NEWER_CREATED_ON),
      id: `deployment-${target}-restored`,
    },
  });

  it('rolls back a recorded deployment that the lagging list hides behind the baseline', () => {
    const { checkpoint, recordDirectory } = prepareRollback(['app']);
    const { baseline, candidate } = rollbackAnswers('app');
    // The list alternates: the old answer also comes between the two reads
    // that must agree before the rollback command.
    const { query, reads } = sequencedDeploymentQuery([
      baseline,
      baseline,
      candidate,
      baseline,
      candidate,
    ]);
    const { delays, retry } = recordingRetry(4);
    const runner = vi.fn();

    const report = rollback(checkpoint, {
      recordDirectory,
      queryCurrent: query,
      visibilityRetry: retry,
      runner,
      verifyProductionVersion: () => deploymentRead(baseline),
    });

    expect(report).toMatchObject({
      status: 'succeeded',
      results: [{ target: 'app', status: 'restored', restoredVersionId: 'app-before' }],
    });
    expect(runner).toHaveBeenCalledTimes(1);
    expect(reads).toHaveLength(5);
    expect(delays).toEqual([5, 10, 5]);
  });

  it('reads the baseline again after this rollback itself saw the new version', () => {
    const { checkpoint, recordDirectory } = prepareRollback(['app'], []);
    const { baseline, candidate } = rollbackAnswers('app');
    const { query } = sequencedDeploymentQuery([candidate, baseline, candidate]);
    const { delays, retry } = recordingRetry(4);
    const runner = vi.fn();

    expect(
      rollback(checkpoint, {
        recordDirectory,
        queryCurrent: query,
        visibilityRetry: retry,
        runner,
        verifyProductionVersion: () => deploymentRead(baseline),
      }).results,
    ).toMatchObject([{ status: 'restored' }]);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([5]);
  });

  it('takes the baseline at once when nothing was recorded, or when it was restored since', () => {
    for (const [recorded, answer] of [
      [[], 'baseline'],
      [['app'], 'restored'],
    ] as const) {
      const { checkpoint, recordDirectory } = prepareRollback(['app'], recorded);
      const { query, reads } = sequencedDeploymentQuery([rollbackAnswers('app')[answer]]);
      const { delays, retry } = recordingRetry(4);

      expect(
        rollback(checkpoint, {
          recordDirectory,
          queryCurrent: query,
          visibilityRetry: retry,
          runner: vi.fn(),
        }).results,
      ).toMatchObject([{ status: 'already-restored' }]);
      expect(reads, answer).toHaveLength(1);
      expect(delays, answer).toEqual([]);
    }
  });

  it('knows a finished deploy whose version its own step never saw', () => {
    // The deploy command succeeded, but the step's reads showed only the
    // baseline until they ran out or failed. Recovery runs right after it.
    const { baseline, candidate } = rollbackAnswers('app');
    const older = deployment('app-older', BASELINE_RELEASE_MESSAGE, OLDER_CREATED_ON);
    const readsRanOut = sequencedDeploymentQuery([baseline]).query;
    const readsFailed = (() => {
      let reads = 0;
      return () => {
        reads += 1;
        if (reads > 1) throw new Error('Cloudflare API 503');
        return deploymentRead(baseline);
      };
    })();
    for (const [stepReads, stepError, shown, status, commands] of [
      [readsRanOut, 'never became visible', candidate, 'restored', 1],
      [readsRanOut, 'never became visible', baseline, 'failed', 0],
      [readsFailed, 'Cloudflare API 503', candidate, 'restored', 1],
    ] as const) {
      const { checkpoint, recordDirectory } = prepareRollback(['app']);
      // Until its reads, the step knows no more than the checkpoint does.
      writeFileSync(
        resolve(recordDirectory, 'app-state.json'),
        readFileSync(resolve(checkpoint, 'app-state.json')),
      );
      expect(() =>
        recordCurrentDeployment('app', recordDirectory, {
          queryCurrent: stepReads,
          visibilityRetry: recordingRetry(3).retry,
        }),
      ).toThrow(stepError);
      const runner = vi.fn();

      expect(
        rollback(checkpoint, {
          recordDirectory,
          // A lagging list may also answer what was live before the baseline.
          queryCurrent: sequencedDeploymentQuery([baseline, older, shown]).query,
          visibilityRetry: recordingRetry(4).retry,
          runner,
          verifyProductionVersion: () => deploymentRead(baseline),
        }).results,
        stepError,
      ).toMatchObject([{ target: 'app', status }]);
      expect(runner, stepError).toHaveBeenCalledTimes(commands);
    }
  });

  it('does not wait for a deploy command that failed', () => {
    const { checkpoint, recordDirectory } = prepareRollback(['app']);
    const { baseline } = rollbackAnswers('app');
    writeFileSync(
      resolve(recordDirectory, 'app-state.json'),
      readFileSync(resolve(checkpoint, 'app-state.json')),
    );
    expect(() =>
      recordCurrentDeployment('app', recordDirectory, {
        queryCurrent: sequencedDeploymentQuery([baseline]).query,
        waitForVisibility: false,
      }),
    ).toThrow('did not create a new 100% production version');
    const { query, reads } = sequencedDeploymentQuery([baseline]);

    expect(
      rollback(checkpoint, {
        recordDirectory,
        queryCurrent: query,
        visibilityRetry: recordingRetry(4).retry,
        runner: vi.fn(),
      }).results,
    ).toMatchObject([{ status: 'already-restored' }]);
    expect(reads).toHaveLength(1);
  });

  it('never calls a Worker restored when the list hides its recorded deployment to the end', () => {
    const { checkpoint, recordDirectory } = prepareRollback(['app', 'pro-room', 'remote-share']);
    const reads: string[] = [];
    const delays: number[] = [];
    const runner = vi.fn();

    const report = rollback(checkpoint, {
      recordDirectory,
      queryCurrent: (target: string) => {
        reads.push(target);
        return deploymentRead(rollbackAnswers(target).baseline);
      },
      // The real budget, so that its length is what production waits.
      visibilityRetry: { sleep: (delayMs) => delays.push(delayMs), onRetry: () => undefined },
      runner,
    });

    expect(report.status).toBe('partial-failure');
    for (const result of report.results) {
      expect(result.status, result.target).toBe('failed');
      expect(result.error).toContain('whether that version is live is unknown');
    }
    expect(runner).not.toHaveBeenCalled();
    // One budget for all three Workers: the later ones are read once.
    expect(delays.reduce((total, delayMs) => total + delayMs, 0)).toBe(59_500);
    expect(reads.filter((target) => target === 'app')).toHaveLength(18);
    expect(reads.filter((target) => target !== 'app')).toHaveLength(2);
  });

  it('keeps the compatibility floor of a recorded deployment that the list still hides', () => {
    const { checkpoint, recordDirectory } = prepareRollback(['app']);
    const requiresForwardRepair = (
      answer: keyof ReturnType<typeof rollbackAnswers>,
      records?: string,
    ): boolean =>
      contractCutoverRequiresForwardRepair(
        CANONICAL_RELEASE_MESSAGE.slice('git:'.length),
        'cloudflare/service-control-contract-version.txt',
        ['app'],
        checkpoint,
        {
          recordDirectory: records,
          changedRuntimePaths: () => ['cloudflare/service-control-contract-version.txt'],
          queryCurrent: () => deploymentRead(rollbackAnswers('app')[answer]),
        },
      );

    expect(requiresForwardRepair('baseline', recordDirectory)).toBe(true);
    expect(requiresForwardRepair('candidate', recordDirectory)).toBe(true);
    expect(requiresForwardRepair('restored', recordDirectory)).toBe(false);
    expect(requiresForwardRepair('baseline')).toBe(false);

    // So does a deploy that succeeded and that its own step never saw.
    writeFileSync(
      resolve(recordDirectory, 'app-state.json'),
      JSON.stringify({
        ...readState(checkpoint, 'app'),
        deployCommandSucceeded: true,
      }),
    );
    expect(requiresForwardRepair('baseline', recordDirectory)).toBe(true);
    expect(requiresForwardRepair('restored', recordDirectory)).toBe(false);
  });

  it('hands both automatic recoveries what the deploy steps recorded', () => {
    const release = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const recovery = readFileSync(resolve('.github/workflows/release-recovery.yml'), 'utf8');
    expect(
      workflowStepSource(release, 'Restore release-owned Workers after a failed release'),
    ).toContain('MXQR_DEPLOYMENT_RECORDS: release-artifacts/deployments\n');
    expect(
      workflowStepSource(
        recovery,
        'Restore release-owned Workers or record a forward-repair boundary',
      ),
    ).toContain('MXQR_DEPLOYMENT_RECORDS: release-artifacts/failed-deploy/deployments\n');
    // The upload keeps both folders below release-artifacts/, their common root.
    const upload = workflowStepSource(release, 'Upload deployment records');
    const download = workflowStepSource(
      recovery,
      'Download the deployment records of the failed deploy job',
    );
    expect(upload).toContain('if: always()');
    expect(upload).toContain(
      '            release-artifacts/deployments/\n            release-artifacts/recovery-checkpoint/\n',
    );
    expect(download).toContain('continue-on-error: true');
    expect(download).toContain('path: release-artifacts/failed-deploy\n');
    const artifactName = /name: (production-deployments-\S.*)\n/u;
    expect(artifactName.exec(download)?.[1]).toBe(artifactName.exec(upload)?.[1]);
    expect(recovery.indexOf('Checkout exact failed release')).toBeLessThan(
      recovery.indexOf('Download the deployment records of the failed deploy job'),
    );
  });

  it('orders attempted deployments in reverse release order', () => {
    const directory = createDirectory();
    for (const target of [
      'remote-share',
      'signaling',
      'pro-room',
      'developer-api-facade',
      'developer-api',
      'app',
    ]) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          beforeVersionId: `${target}-before`,
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
        }),
      );
    }

    expect(attemptedStates(directory).map((state: { target: string }) => state.target)).toEqual([
      'app',
      'developer-api',
      'developer-api-facade',
      'signaling',
      'remote-share',
      'pro-room',
    ]);
  });

  it('restores signaling only after the App baseline is known to be restored', () => {
    const states = [{ target: 'app' }, { target: 'signaling' }];

    expect(rollbackDependencyBlock('signaling', states, [])).toEqual({
      dependency: 'app',
      dependencyStatus: 'not-processed',
    });
    expect(
      rollbackDependencyBlock('signaling', states, [{ target: 'app', status: 'conflict' }]),
    ).toEqual({ dependency: 'app', dependencyStatus: 'conflict' });
    expect(
      rollbackDependencyBlock('signaling', states, [{ target: 'app', status: 'failed' }]),
    ).toEqual({ dependency: 'app', dependencyStatus: 'failed' });
    expect(
      rollbackDependencyBlock('signaling', states, [
        { target: 'app', status: 'skipped-compatibility-floor' },
      ]),
    ).toEqual({ dependency: 'app', dependencyStatus: 'skipped-compatibility-floor' });
    expect(
      rollbackDependencyBlock('signaling', states, [{ target: 'app', status: 'already-restored' }]),
    ).toBeNull();
    expect(
      rollbackDependencyBlock('signaling', states, [{ target: 'app', status: 'restored' }]),
    ).toBeNull();
    expect(rollbackDependencyBlock('signaling', [{ target: 'signaling' }], [])).toBeNull();
  });

  it('restores remote-share only after the App baseline is known to be restored', () => {
    const states = [{ target: 'app' }, { target: 'remote-share' }];

    expect(rollbackDependencyBlock('remote-share', states, [])).toEqual({
      dependency: 'app',
      dependencyStatus: 'not-processed',
    });
    for (const status of [
      'conflict',
      'failed',
      'skipped-compatibility-floor',
      'skipped-dependent-worker-not-restored',
    ]) {
      expect(rollbackDependencyBlock('remote-share', states, [{ target: 'app', status }])).toEqual({
        dependency: 'app',
        dependencyStatus: status,
      });
    }
    expect(
      rollbackDependencyBlock('remote-share', states, [
        { target: 'app', status: 'already-restored' },
      ]),
    ).toBeNull();
    expect(
      rollbackDependencyBlock('remote-share', states, [{ target: 'app', status: 'restored' }]),
    ).toBeNull();
    expect(rollbackDependencyBlock('remote-share', [{ target: 'remote-share' }], [])).toBeNull();
  });

  it('restores the Developer API pair only after an App of the same release is restored', () => {
    for (const target of ['developer-api', 'developer-api-facade'] as const) {
      const states = [{ target: 'app' }, { target }];
      expect(rollbackDependencyBlock(target, states, [])).toEqual({
        dependency: 'app',
        dependencyStatus: 'not-processed',
      });
      for (const status of ['conflict', 'failed', 'skipped-compatibility-floor']) {
        expect(rollbackDependencyBlock(target, states, [{ target: 'app', status }])).toEqual({
          dependency: 'app',
          dependencyStatus: status,
        });
      }
      for (const status of ['already-restored', 'restored']) {
        expect(rollbackDependencyBlock(target, states, [{ target: 'app', status }])).toBeNull();
      }
      // A release of the API pair alone never moved the App.
      expect(
        rollbackDependencyBlock(
          target,
          [{ target: 'developer-api' }, { target: 'developer-api-facade' }],
          [],
        ),
      ).toBeNull();
    }
  });

  it('keeps the deployed Developer API pair with an App that a floor retains', () => {
    const directory = createDirectory();
    for (const target of ['app', 'developer-api', 'developer-api-facade'] as const) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          beforeVersionId: `${target}-baseline-version`,
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
        }),
      );
    }
    const queryCurrent = (target: string) => ({
      deploymentId: `${target}-candidate-deployment`,
      versionId: `${target}-candidate-version`,
      message: CANONICAL_RELEASE_MESSAGE,
    });
    const runner = vi.fn();

    expect(
      rollback(directory, { skipTargets: new Set(['app']), queryCurrent, runner }),
    ).toMatchObject({
      status: 'forward-repair-required',
      results: [
        { target: 'app', status: 'skipped-compatibility-floor' },
        { target: 'developer-api', status: 'skipped-dependent-worker-not-restored' },
        { target: 'developer-api-facade', status: 'skipped-dependent-worker-not-restored' },
      ],
    });
    expect(runner).not.toHaveBeenCalled();
    expect(verifyRecoveryBoundary(directory, { queryCurrent })).toMatchObject({
      status: 'verified',
    });
  });

  it('withholds legacy PRO when signaling was not safely restored first', () => {
    const states = [{ target: 'signaling' }, { target: 'pro-room' }];

    expect(rollbackDependencyBlock('pro-room', states, [])).toEqual({
      dependency: 'signaling',
      dependencyStatus: 'not-processed',
    });
    expect(
      rollbackDependencyBlock('pro-room', states, [
        { target: 'signaling', status: 'skipped-dependent-worker-not-restored' },
      ]),
    ).toEqual({
      dependency: 'signaling',
      dependencyStatus: 'skipped-dependent-worker-not-restored',
    });
    expect(
      rollbackDependencyBlock('pro-room', states, [{ target: 'signaling', status: 'conflict' }]),
    ).toEqual({ dependency: 'signaling', dependencyStatus: 'conflict' });
    expect(
      rollbackDependencyBlock('pro-room', states, [{ target: 'signaling', status: 'restored' }]),
    ).toBeNull();
    expect(rollbackDependencyBlock('pro-room', [{ target: 'pro-room' }], [])).toBeNull();
  });

  it('verifies every attempted Worker still matches the release after live smoke', () => {
    const directory = createDirectory();
    for (const [target, versionId] of [
      ['remote-share', 'share-after'],
      ['app', 'app-after'],
    ] as const) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          ownedByRelease: true,
          beforeVersionId: `${target}-before`,
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
          afterDeploymentId: `deployment-${versionId}`,
          afterVersionId: versionId,
        }),
      );
    }

    const report = verifyCurrentRelease(directory, {
      queryCurrent: (target: string) => {
        const versionId = target === 'app' ? 'app-after' : 'share-after';
        return {
          deploymentId: `deployment-${versionId}`,
          versionId,
          message: CANONICAL_RELEASE_MESSAGE,
        };
      },
    });

    expect(report.status).toBe('verified');
    expect(report.results).toEqual([
      expect.objectContaining({ target: 'remote-share', status: 'verified' }),
      expect.objectContaining({ target: 'app', status: 'verified' }),
    ]);
  });

  it('fails final verification at once when a newer deployment replaced the recorded release', () => {
    for (const [label, foreignCreatedOn] of [
      ['newer creation time', NEWER_CREATED_ON],
      ['unreadable creation time', undefined],
    ] as const) {
      const directory = createDirectory();
      writeRecordedState(directory, 'app', 'after');
      const { query, reads } = sequencedDeploymentQuery([
        deployment('external', 'manual-deploy', foreignCreatedOn),
        deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
      ]);
      const { delays, retry } = recordingRetry(4);

      expect(
        () => verifyCurrentRelease(directory, { queryCurrent: query, visibilityRetry: retry }),
        label,
      ).toThrow('another deployment may have replaced this release');
      expect(reads, label).toEqual(['app:deployment-external']);
      expect(delays, label).toEqual([]);

      const report = readFinalVerification(directory);
      expect(report.status, label).toBe('failed');
      expect(report.results, label).toEqual([
        expect.objectContaining({
          target: 'app',
          status: 'conflict',
          currentDeploymentId: 'deployment-external',
          currentMessage: 'manual-deploy',
          visibilityReads: 1,
        }),
      ]);
    }
  });

  it('waits for the recorded deployment to become visible before final verification fails', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'app', 'after');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(3);

    const report = verifyCurrentRelease(directory, { queryCurrent: query, visibilityRetry: retry });

    expect(report.status).toBe('verified');
    expect(reads).toEqual(['app:deployment-app-before', 'app:deployment-after']);
    expect(delays).toEqual([5]);
    expect(report.results).toEqual([
      expect.objectContaining({
        target: 'app',
        status: 'verified',
        currentDeploymentId: 'deployment-after',
        visibilityReads: 2,
        staleReads: [
          {
            deploymentId: 'deployment-app-before',
            versionId: 'app-before',
            message: BASELINE_RELEASE_MESSAGE,
            createdOn: BASELINE_CREATED_ON,
          },
        ],
      }),
    ]);
  });

  it('waits past an older deployment that its creation time shows to be stale', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'app', 'after');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('older', `git:${'c'.repeat(40)}`, OLDER_CREATED_ON),
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    const { delays, retry } = recordingRetry(3);

    expect(
      verifyCurrentRelease(directory, { queryCurrent: query, visibilityRetry: retry }).status,
    ).toBe('verified');
    expect(reads).toHaveLength(2);
    expect(delays).toEqual([5]);
  });

  it('bounds final verification by the recorded deployment, not by the baseline', () => {
    for (const [label, createdOn] of [
      ['made between the baseline and the recorded deployment', '2026-11-19T12:00:00.000000Z'],
      ['made at the same time as the recorded deployment', RELEASE_CREATED_ON],
    ] as const) {
      const directory = createDirectory();
      writeRecordedState(directory, 'app', 'after');
      const { query, reads } = sequencedDeploymentQuery([
        deployment('between', 'manual-deploy', createdOn),
        deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
      ]);
      const { retry } = recordingRetry(3);

      expect(
        verifyCurrentRelease(directory, { queryCurrent: query, visibilityRetry: retry }).status,
        label,
      ).toBe('verified');
      expect(reads, label).toHaveLength(2);
    }
  });

  it('fails only its Worker when a final verification read fails after a stale answer', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'app', 'after');
    let calls = 0;
    const { retry } = recordingRetry(4);

    expect(() =>
      verifyCurrentRelease(directory, {
        queryOptions: {
          runner: () => {
            calls += 1;
            if (calls === 1) {
              return JSON.stringify(
                deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
              );
            }
            throw new Error('Cloudflare API 503');
          },
          retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 1, sleep: () => undefined },
        },
        visibilityRetry: retry,
      }),
    ).toThrow('Final production deployment verification failed');
    expect(calls).toBe(3);
    const [result] = readFinalVerification(directory).results;
    expect(result).toMatchObject({
      target: 'app',
      status: 'failed',
      error: 'Cloudflare API 503',
      visibilityReads: 1,
    });
    expect(result?.staleReads).toHaveLength(1);
  });

  it('gives final verification the same default visibility budget as the recorder', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'app', 'after');
    const { query, reads } = sequencedDeploymentQuery([
      deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
    ]);
    const delays: number[] = [];

    expect(() =>
      verifyCurrentRelease(directory, {
        queryCurrent: query,
        visibilityRetry: {
          sleep: (delayMs: number) => delays.push(delayMs),
          onRetry: () => undefined,
        },
      }),
    ).toThrow('another deployment may have replaced this release');
    expect(reads).toHaveLength(18);
    expect(delays.reduce((total, delayMs) => total + delayMs, 0)).toBe(59_500);
    expect(readFinalVerification(directory).results).toEqual([
      expect.objectContaining({
        target: 'app',
        status: 'conflict',
        visibilityReads: 18,
        error:
          'The deployments list still answered an earlier deployment after 18 reads; the recorded deployment never became visible.',
      }),
    ]);
  });

  it('shares one visibility budget across every recorded Worker and always writes its report', () => {
    const settles = createDirectory();
    writeRecordedState(settles, 'remote-share', 'share-after');
    writeRecordedState(settles, 'app', 'app-after');
    const answers: Record<string, ReturnType<typeof deployment>[]> = {
      'remote-share': [
        deployment('remote-share-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
        deployment('remote-share-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
        deployment('share-after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
      ],
      app: [
        deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
        deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
        deployment('app-after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
      ],
    };
    const reads: Record<string, number> = { 'remote-share': 0, app: 0 };
    const { delays, retry } = recordingRetry(4);

    const report = verifyCurrentRelease(settles, {
      queryCurrent: (target: string) => {
        const list = answers[target]!;
        return deploymentRead(list[Math.min(reads[target]!++, list.length - 1)]!);
      },
      visibilityRetry: retry,
    });

    expect(report.status).toBe('verified');
    expect(reads).toEqual({ 'remote-share': 3, app: 3 });
    expect(delays).toEqual([5, 10]);
    expect(report.results).toEqual([
      expect.objectContaining({ target: 'remote-share', status: 'verified', visibilityReads: 3 }),
      expect.objectContaining({ target: 'app', status: 'verified', visibilityReads: 3 }),
    ]);

    const stays = createDirectory();
    writeRecordedState(stays, 'remote-share', 'share-after');
    writeRecordedState(stays, 'app', 'app-after');
    const staleReads: Record<string, number> = { 'remote-share': 0, app: 0 };
    const sleeps: number[] = [];
    expect(() =>
      verifyCurrentRelease(stays, {
        queryCurrent: (target: string) => {
          staleReads[target]! += 1;
          return deploymentRead(
            deployment(`${target}-before`, BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
          );
        },
        visibilityRetry: {
          sleep: (delayMs: number) => sleeps.push(delayMs),
          onRetry: () => undefined,
        },
      }),
    ).toThrow('another deployment may have replaced this release');
    expect(staleReads).toEqual({ 'remote-share': 18, app: 18 });
    expect(sleeps.reduce((total, delayMs) => total + delayMs, 0)).toBe(59_500);
    expect(readFinalVerification(stays).results).toEqual([
      expect.objectContaining({ target: 'remote-share', status: 'conflict', visibilityReads: 18 }),
      expect.objectContaining({ target: 'app', status: 'conflict', visibilityReads: 18 }),
    ]);
  });

  it('keeps checking the other Workers when one final verification read fails', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'remote-share', 'share-after');
    writeRecordedState(directory, 'app', 'app-after');
    const { query: appQuery, reads: appReads } = sequencedDeploymentQuery([
      deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON),
      deployment('app-after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    ]);
    let shareReads = 0;
    const { delays, retry } = recordingRetry(3);

    expect(() =>
      verifyCurrentRelease(directory, {
        queryCurrent: (target: string) => {
          if (target === 'app') return appQuery(target);
          shareReads += 1;
          throw new Error('Cloudflare API 503');
        },
        visibilityRetry: retry,
      }),
    ).toThrow('Final production deployment verification failed');
    expect(shareReads).toBe(1);
    expect(appReads).toHaveLength(2);
    expect(delays).toEqual([5]);
    expect(readFinalVerification(directory).results).toEqual([
      expect.objectContaining({
        target: 'remote-share',
        status: 'failed',
        error: 'Cloudflare API 503',
        visibilityReads: 0,
      }),
      expect.objectContaining({ target: 'app', status: 'verified', visibilityReads: 2 }),
    ]);
  });

  it('does not stretch a failing final verification read across the visibility budget', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'app', 'after');
    let reads = 0;
    const { delays, retry } = recordingRetry(4);

    expect(() =>
      verifyCurrentRelease(directory, {
        queryCurrent: () => {
          reads += 1;
          throw new Error('Cloudflare API 503');
        },
        visibilityRetry: retry,
      }),
    ).toThrow('Final production deployment verification failed');
    expect(reads).toBe(1);
    expect(delays).toEqual([]);
    expect(readFinalVerification(directory).results).toEqual([
      expect.objectContaining({ target: 'app', status: 'failed', error: 'Cloudflare API 503' }),
    ]);
  });

  it('waits for final ownership through the real deployment query', () => {
    const directory = createDirectory();
    writeRecordedState(directory, 'app', 'after');
    const answers = [
      JSON.stringify(deployment('app-before', BASELINE_RELEASE_MESSAGE, BASELINE_CREATED_ON)),
      JSON.stringify(deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON)),
    ];
    let calls = 0;
    const { delays, retry } = recordingRetry(3);

    const report = verifyCurrentRelease(directory, {
      queryOptions: {
        runner: () => answers[Math.min(calls++, answers.length - 1)],
        retry: { maxAttempts: 4, baseDelayMs: 1, maxDelayMs: 2, sleep: () => undefined },
      },
      visibilityRetry: retry,
    });

    expect(report.status).toBe('verified');
    expect(calls).toBe(2);
    expect(delays).toEqual([5]);
    expect(JSON.parse(readFileSync(resolve(directory, 'app-final-current.json'), 'utf8'))).toEqual(
      deployment('after', CANONICAL_RELEASE_MESSAGE, RELEASE_CREATED_ON),
    );
  });

  it('keeps the Worker deployment token out of setup and smoke steps', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const recoveryPlan = readFileSync(resolve('scripts/release-recovery-plan.mts'), 'utf8');
    const deployStart = workflow.indexOf('  deploy:');
    const deploySteps = workflow.indexOf('    steps:', deployStart);
    expect(workflow.slice(deployStart, deploySteps)).not.toContain(
      'CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}',
    );

    for (const stepName of [
      'Verify Cloudflare credentials',
      'Record current remote-share deployment',
      'Deploy and record remote-share Worker',
      'Record current signaling deployment',
      'Preflight signaling Worker and Custom Domain mutation',
      'Mark signaling Custom Domain deployment started',
      'Deploy and record signaling Worker',
      'Record current PRO room deployment',
      'Deploy and record PRO room Worker',
      'Record current Developer API facade deployment',
      'Deploy and record Developer API facade Worker',
      'Record current Developer API deployment',
      'Deploy and record Developer API Worker',
      'Record current app deployment',
      'Deploy and record app Worker with immutable dist',
      'Verify release still owns current production deployments',
    ]) {
      const stepStart = workflow.indexOf(`- name: ${stepName}`);
      const nextStep = workflow.indexOf('\n      - name:', stepStart + 1);
      const step = workflow.slice(stepStart, nextStep < 0 ? workflow.length : nextStep);
      expect(stepStart, stepName).toBeGreaterThan(-1);
      expect(step, stepName).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    }

    const liveSmokeSteps = workflow
      .split(/(?=^ {6}- name: )/gmu)
      .filter((step) => step.includes('npm run smoke:live:'));
    expect(liveSmokeSteps).toHaveLength(10);
    for (const step of liveSmokeSteps) {
      expect(step).not.toMatch(/CLOUDFLARE_(?:D1_)?API_TOKEN/u);
    }

    const lastSmoke = workflow.indexOf('Smoke Standard HTTPS signaling fallback');
    const finalVerification = workflow.indexOf(
      'Verify release still owns current production deployments',
    );
    const generationFence = workflow.indexOf(
      'Disable PRO room generation cutover before failed-release rollback',
    );
    const workerFloorAssessment = workflow.indexOf(
      'Assess captured Worker compatibility floors before failed-release rollback',
    );
    const signalingDomainRecovery = workflow.indexOf(
      'Restore signaling Custom Domain baseline before Worker rollback',
    );
    const workerRollback = workflow.indexOf('Restore release-owned Workers after a failed release');
    expect(finalVerification).toBeGreaterThan(lastSmoke);
    expect(generationFence).toBeGreaterThan(finalVerification);
    expect(workerFloorAssessment).toBeGreaterThan(generationFence);
    expect(signalingDomainRecovery).toBeGreaterThan(workerFloorAssessment);
    expect(workerRollback).toBeGreaterThan(signalingDomainRecovery);
    expect(workflow).toContain("steps.final_verification.outcome || 'not-run'");

    const generationFenceStep = workflow.slice(generationFence, signalingDomainRecovery);
    const signalingDomainStep = workflow.slice(signalingDomainRecovery, workerRollback);
    const workerStepEnd = workflow.indexOf('\n      - name:', workerRollback + 1);
    const workerStep = workflow.slice(workerRollback, workerStepEnd);
    expect(generationFenceStep).toContain(
      'CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_D1_API_TOKEN }}',
    );
    expect(generationFenceStep).not.toContain('secrets.CLOUDFLARE_API_TOKEN');
    expect(generationFenceStep).toContain('system:entitlement-backfill');
    expect(generationFenceStep).toContain('entitlement.backfill');
    expect(generationFenceStep).toContain('release-worker-floor-state.mts');
    expect(generationFenceStep).toContain('entitlement_floor');
    expect(signalingDomainStep).toContain(
      'CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}',
    );
    expect(signalingDomainStep).not.toContain('secrets.CLOUDFLARE_D1_API_TOKEN');
    expect(workerStep).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(workerStep).not.toContain('secrets.CLOUDFLARE_D1_API_TOKEN');
    expect(workerStep).toContain('inputs.apply_developer_api_d1');
    expect(workerStep).toContain('steps.worker_floor_assessment.outputs.forward_targets');
    expect(workerStep).toContain('node scripts/release-recovery-plan.mts');
    expect(workerStep).toContain('MXQR_R2_FORWARD_TARGETS=');
    expect(workerStep).toContain('MXQR_GENERATION_FENCE_OUTCOME=');
    expect(workerStep).toContain('MXQR_WORKER_FLOOR_TARGETS=');
    expect(recoveryPlan).toContain("skip.add('developer-api-facade')");
    expect(recoveryPlan).toContain("skip.add('pro-room')");
    expect(recoveryPlan).toContain("skip.add('remote-share')");
    const skippedTargetsOutput = workerStep.indexOf(
      'echo "skipped_targets=${rollback_skip_targets}" >> "$GITHUB_OUTPUT"',
    );
    const rollbackCommand = workerStep.indexOf('rollback release-artifacts/recovery-checkpoint');
    expect(skippedTargetsOutput).toBeGreaterThan(-1);
    expect(rollbackCommand).toBeGreaterThan(skippedTargetsOutput);
  });

  it('applies the admin suspension-reason migration idempotently before the matched rollout', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf('Apply and verify PRO suspension-reason D1 contract');
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);
    const proDeploy = workflow.indexOf('Deploy and record PRO room Worker');
    const appDeploy = workflow.indexOf('Deploy and record app Worker with immutable dist');

    expect(migrationStep).toBeGreaterThan(-1);
    expect(migrationStep).toBeLessThan(proDeploy);
    expect(migrationStep).toBeLessThan(appDeploy);
    expect(step).toContain("if: inputs.target == 'all'");
    expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_D1_API_TOKEN }}');
    expect(step).toContain("pragma_table_info('mxqr_pro_room_registry')");
    expect(step).toContain('admin-metrics.suspension-reason.migration.sql');
    // Production has had the column since the beta migration: a database without
    // it stops the release instead of replaying the one-time ALTER.
    expect(step).toContain('if [[ "$column_count" == \'1\' ]]');
    expect(step).not.toContain("== '0'");
    expect(step).toContain('Unexpected suspension_reason column count');
    expect(step).not.toContain('--file cloudflare/admin-metrics.suspension-reason.migration.sql');
    expect(step).toContain('DROP TRIGGER IF EXISTS mxqr_pro_room_registry_suspension_reason');
    expect(step).toContain('null_guard_count');
    expect(step).toContain('invalid_suspended_count');
    expect(step).toContain('invalid_active_count');
    expect(step).toContain('capture-wrangler-d1-json.mts');
  });

  it('applies and verifies the lifetime room-count contract before app-serving rollouts', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf('Apply and verify lifetime room-count D1 contract');
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);

    expect(migrationStep).toBeGreaterThan(-1);
    expect(migrationStep).toBeGreaterThan(
      workflow.indexOf('Fence room-code reuse during dependency rollout'),
    );
    expect(migrationStep).toBeLessThan(workflow.indexOf('Deploy and record signaling Worker'));
    expect(migrationStep).toBeLessThan(
      workflow.indexOf('Deploy and record app Worker with immutable dist'),
    );
    expect(step).toContain("if: inputs.target == 'all' || inputs.target == 'app'");
    expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_D1_API_TOKEN }}');
    expect(step).not.toContain('secrets.CLOUDFLARE_API_TOKEN');
    expect(step).toContain('admin-metrics.lifetime-room-count.migration.sql');
    expect(step).toContain('mxqr_lifetime_metric_totals');
    expect(step).toContain('mxqr_lifetime_room_opened_insert');
    expect(step).toContain('mxqr_lifetime_room_opened_increment');
    expect(step).toContain('insert_guard_count');
    expect(step).toContain('increment_guard_count');
    expect(step).toContain('rooms_opened');
    expect(step).toContain('retained_rooms_opened');
    expect(step).toContain('capture-wrangler-d1-json.mts');
  });

  it('backfills and verifies cumulative room and guest analytics before the app rollout', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf('Apply and verify cumulative analytics D1 contract');
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);

    expect(migrationStep).toBeGreaterThan(-1);
    expect(migrationStep).toBeGreaterThan(
      workflow.indexOf('Apply and verify lifetime room-count D1 contract'),
    );
    expect(migrationStep).toBeLessThan(
      workflow.indexOf('Deploy and record app Worker with immutable dist'),
    );
    expect(step).toContain("if: inputs.target == 'all' || inputs.target == 'app'");
    expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_D1_API_TOKEN }}');
    expect(step).not.toContain('secrets.CLOUDFLARE_API_TOKEN');
    expect(step).toContain('admin-metrics.lifetime-analytics.migration.sql');
    expect(step).toContain('mxqr_lifetime_metric_days');
    expect(step).toContain('mxqr_lifetime_guest_joined_insert');
    expect(step).toContain('mxqr_lifetime_metric_day_increment');
    expect(step).toContain('guest_insert_guard_count');
    expect(step).toContain('guest_increment_guard_count');
    expect(step).toContain('day_insert_guard_count');
    expect(step).toContain('day_increment_guard_count');
    expect(step).toContain('new.count > 0');
    expect(step).toContain('new.count > old.count');
    expect(step).toContain('new.count - old.count');
    expect(step).toContain('retained_guest_joins');
    expect(step).toContain('daily_guest_joins');
    expect(step).toContain('invalid_day_count');
    expect(step).toContain('capture-wrangler-d1-json.mts');
  });

  it.each([
    ['Soro article visibility', 'soro-article-visibility', 'mxqr_soro_article_visibility'],
    ['PRO retirement cursor', 'pro-room-retirement-cursor', 'mxqr_pro_room_retirement_cursor'],
    [
      'owner-transfer intent admission',
      'owner-transfer-intent-admission',
      'mxqr_pro_room_owner_transfer_intent_admissions',
    ],
    ['status checks', 'status-checks', 'mxqr_status_checks'],
  ])('installs the %s D1 contract before every app rollout', (name, migration, table) => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf(`Apply and verify ${name} D1 contract`);
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);
    expect(migrationStep).toBeGreaterThan(-1);
    expect(migrationStep).toBeLessThan(
      workflow.indexOf('Deploy and record app Worker with immutable dist'),
    );
    expect(step).toContain("if: inputs.target == 'all' || inputs.target == 'app'");
    expect(step).toContain(`--file cloudflare/admin-metrics.${migration}.migration.sql`);
    expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_D1_API_TOKEN }}');
    expect(step).toContain(table);
    expect(step).toContain('capture-wrangler-d1-json.mts');
    expect(step).toContain('exit 1');
  });

  it('verifies the actual retirement cursor schema and retained progress before rollout', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const start = workflow.indexOf('Apply and verify PRO retirement cursor D1 contract');
    const step = workflow.slice(start, workflow.indexOf('\n      - name:', start + 1));
    const verificationSql = step.match(/verify_sql=\$\(cat <<'SQL'\n([\s\S]+?)\n\s+SQL\n/)?.[1];
    expect(verificationSql).toBeTruthy();
    const db = new DatabaseSync(':memory:');
    const migration = readFileSync(
      resolve('cloudflare/admin-metrics.pro-room-retirement-cursor.migration.sql'),
      'utf8',
    );
    try {
      db.exec(migration);
      const expected = {
        table_count: 1,
        column_count: 5,
        required_column_count: 5,
        row_count: 1,
        valid_row_count: 1,
      };
      expect(db.prepare(verificationSql!).get()).toEqual(expected);
      db.exec(
        "UPDATE mxqr_pro_room_retirement_cursor SET revision = 4, completed_at = 1234, room_code = '012345', room_generation = 6",
      );
      db.exec(migration);
      expect(db.prepare('SELECT revision FROM mxqr_pro_room_retirement_cursor').get()).toEqual({
        revision: 4,
      });
      expect(db.prepare(verificationSql!).get()).toEqual(expected);
      db.exec('PRAGMA ignore_check_constraints = ON');
      db.exec('UPDATE mxqr_pro_room_retirement_cursor SET room_generation = NULL');
      expect(db.prepare(verificationSql!).get()).toEqual({ ...expected, valid_row_count: 0 });
      db.exec('DELETE FROM mxqr_pro_room_retirement_cursor');
      expect(db.prepare(verificationSql!).get()).toEqual({
        ...expected,
        row_count: 0,
        valid_row_count: 0,
      });
    } finally {
      db.close();
    }
  });

  it('installs and verifies the secret-free generic PRO grant ledger before app rollouts', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf('Apply and verify generic PRO grant D1 contract');
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);

    expect(migrationStep).toBeGreaterThan(-1);
    expect(migrationStep).toBeLessThan(
      workflow.indexOf('Deploy and record app Worker with immutable dist'),
    );
    expect(step).toContain(
      "if: inputs.target == 'all' || inputs.target == 'app' || inputs.target == 'pro-room'",
    );
    expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_D1_API_TOKEN }}');
    expect(step).toContain('admin-metrics.pro-grants.migration.sql');
    expect(step).toContain('mxqr_pro_grant_campaigns');
    expect(step).toContain('mxqr_pro_grant_vouchers');
    expect(step).toContain('mxqr_pro_grant_account_fences');
    expect(step).toContain('mxqr_pro_grants');
    expect(step).toContain('mxqr_pro_grant_allocations');
    expect(step).toContain('mxqr_pro_grant_audit');
    expect(step).toContain('mxqr_pro_account_entitlements');
    expect(step).toContain('forbidden_secret_column_count');
    expect(step).toContain('idx_mxqr_pro_grants_one_current_pro_per_account');
    expect(step).toContain('mxqr_pro_grant_voucher_registry_guard');
    expect(step).toContain('idx_mxqr_pro_account_entitlements_one_current_account');
    expect(step).toContain('idx_mxqr_pro_account_entitlements_one_reserved_room');
    expect(step).toContain('mxqr_pro_account_entitlements_material_immutable');
    expect(step).toContain('entitlement_account_index_count');
    expect(step).toContain('entitlement_room_index_count');
    expect(step).toContain('account_fence_table_count');
    expect(step).toContain('(.table_count | tonumber) == 9');
    expect(step).toContain('(.index_count | tonumber) == 11');
    expect(step).toContain('(.trigger_count | tonumber) == 14');
    expect(step).toContain('capture-wrangler-d1-json.mts');
  });

  it('installs the secret-free owner-transfer journal before the matched Worker rollout', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf('Apply and verify owner-transfer saga D1 contract');
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);
    expect(migrationStep).toBeGreaterThan(-1);
    expect(migrationStep).toBeLessThan(workflow.indexOf('Deploy and record PRO room Worker'));
    expect(migrationStep).toBeLessThan(
      workflow.indexOf('Deploy and record app Worker with immutable dist'),
    );
    expect(step).toContain('admin-metrics.owner-transfer-saga.migration.sql');
    expect(step).toContain('mxqr_pro_room_owner_transfer_sagas');
    expect(step).toContain('mxqr_pro_room_owner_transfer_issuances');
    expect(step).toContain('trg_mxqr_pro_room_owner_transfer_issuance_expiry_audit');
    expect(step).toContain('trg_mxqr_pro_room_owner_transfer_saga_expiry_audit');
    expect(step).toContain('trigger_count');
    expect(step).toContain('secret_column_count');
    expect(step).toContain("if: inputs.target == 'all' || inputs.target == 'app'\n");
    // One run of the journal SQL serves the admission table, which references it.
    expect(
      workflow.match(/--file cloudflare\/admin-metrics\.owner-transfer-saga\.migration\.sql/gu),
    ).toHaveLength(1);
    expect(migrationStep).toBeLessThan(
      workflow.indexOf('Apply and verify owner-transfer intent admission D1 contract'),
    );
  });

  it('migrates and verifies the Developer authority fence before every authority-aware deploy', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf(
      'Apply and verify Developer API authority-fence D1 contract',
    );
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);
    expect(migrationStep).toBeGreaterThan(-1);
    for (const deploy of [
      'Deploy and record PRO room Worker',
      'Deploy and record Developer API facade Worker',
      'Deploy and record Developer API Worker',
      'Deploy and record app Worker with immutable dist',
    ]) {
      expect(migrationStep).toBeLessThan(workflow.indexOf(deploy));
    }
    expect(step).toContain('developer-api.authority-fence.migration.sql');
    expect(step).toContain('mxqr_developer_api_room_authority_fences');
    expect(step).toContain('trg_mxqr_developer_api_keys_authority_fenced_insert');
    expect(step).toContain('trg_mxqr_developer_api_keys_authority_fenced_update');
    expect(step).toContain('authority-fence-repair.sql');
    expect(step).toContain('invalid_fence_count');
    expect(step).toContain('apply_developer_api_d1');
  });

  it('migrates and verifies Developer authority epoch before PRO, facade, API and App deploys', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const migrationStep = workflow.indexOf(
      'Apply and verify Developer API authority-epoch D1 contract',
    );
    const nextStep = workflow.indexOf('\n      - name:', migrationStep + 1);
    const step = workflow.slice(migrationStep, nextStep);
    expect(migrationStep).toBeGreaterThan(-1);
    for (const deploy of [
      'Deploy and record PRO room Worker',
      'Deploy and record Developer API facade Worker',
      'Deploy and record Developer API Worker',
      'Deploy and record app Worker with immutable dist',
    ]) {
      expect(migrationStep).toBeLessThan(workflow.indexOf(deploy));
    }
    expect(step).toContain('developer-api.authority-epoch.migration.sql');
    expect(step).toContain("pragma_table_info('mxqr_developer_api_keys')");
    expect(step).toContain('authority_epoch');
    expect(step).toContain('trg_mxqr_developer_api_keys_authority_epoch_immutable');
    expect(step).toContain('invalid_epoch_count');
    expect(step).toContain('apply_developer_api_d1');
  });

  it('runs documented storage and playback static invariants once in main CI', () => {
    const ciWorkflow = readFileSync(resolve('.github/workflows/ci.yml'), 'utf8');
    const releaseWorkflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    expect(ciWorkflow).toContain('npm run guard:chunk-pump');
    expect(ciWorkflow).toContain('npm run guard:lifecycle-writes');
    expect(ciWorkflow).toContain('npm run guard:transport-health');
    expect(ciWorkflow).toContain('run: npm run format:check');
    expect(releaseWorkflow).not.toContain('npm run guard:chunk-pump');
    expect(releaseWorkflow).not.toContain('npm run guard:lifecycle-writes');
    expect(releaseWorkflow).not.toContain('npm run guard:transport-health');
    expect(releaseWorkflow).not.toContain('run: npm run format:check');
  });

  it('uses CI critical browser coverage while keeping the production release browser-free', () => {
    const ciWorkflow = readFileSync(resolve('.github/workflows/ci.yml'), 'utf8');
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const coverage = ciWorkflow.indexOf('run: npm run test:coverage:critical');
    const compatibility = workflow.indexOf('Verify partial release dependency compatibility');
    const generationFloor = workflow.indexOf(
      'Read PRO room generation cutover before dependency rollout',
    );
    const firstDeploy = workflow.indexOf('Deploy and record remote-share Worker');
    expect(coverage).toBeGreaterThan(-1);
    expect(ciWorkflow).toContain('run: npm run test:e2e:critical');
    expect(compatibility).toBeGreaterThan(-1);
    expect(compatibility).toBeLessThan(generationFloor);
    expect(compatibility).toBeLessThan(firstDeploy);
    expect(workflow).not.toContain('playwright install');
    expect(workflow).not.toContain('test:e2e');
    expect(workflow).not.toContain('smoke:live:app-session');
    expect(workflow).toContain('run: npm run smoke:live:app-generation');
    const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts['pretest:e2e:critical']).toBe('npm run build:e2e');
    expect(packageJson.scripts['test:e2e:critical']).toBe(
      'playwright test e2e/critical-browser.test.ts e2e/release-smoke.test.ts e2e/remote-upload-browser.test.ts e2e/pro-upload-recovery.test.ts e2e/background-resume.test.ts e2e/adaptive-actions.test.ts e2e/screensaver.test.ts e2e/back-navigation.test.ts --project=chromium --reporter=line',
    );
    expect(packageJson.scripts['smoke:live:app-generation']).toBe(
      'node scripts/live-app-generation-smoke.mts',
    );
    const appGenerationSmoke = readFileSync(
      resolve('scripts/live-app-generation-smoke.mts'),
      'utf8',
    );
    expect(appGenerationSmoke).not.toMatch(/playwright|chromium/iu);
    const smokeSourceFile = ts.createSourceFile(
      'live-app-generation-smoke.mts',
      appGenerationSmoke,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    const runtimeImports: string[] = [];
    let hasDynamicImport = false;
    const visitImport = (node: ts.Node): void => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        runtimeImports.push(node.moduleSpecifier.text);
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        hasDynamicImport = true;
      }
      ts.forEachChild(node, visitImport);
    };
    visitImport(smokeSourceFile);
    expect(hasDynamicImport).toBe(false);
    expect(runtimeImports.sort()).toEqual([
      'jsdom',
      'node:crypto',
      'node:fs/promises',
      'node:path',
      'node:url',
      'typescript',
    ]);
    expect(packageJson.scripts['smoke:live']).not.toContain('app-session');
    expect(packageJson.scripts['smoke:live']).not.toContain('test:e2e');
    const nextStep = workflow.indexOf('\n      - name:', compatibility + 1);
    const step = workflow.slice(compatibility, nextStep);
    expect(step).toContain("if: inputs.target != 'all'");
    expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
    expect(step).toContain(
      'node scripts/release-deployment-state.mts compatibility "$RELEASE_TARGET" "${{ github.sha }}"',
    );
  });

  it('rechecks captured unselected deployments immediately before every selected Worker attempt', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const deployments = [
      ['Deploy and record PRO room Worker', 'pro-room'],
      ['Deploy and record remote-share Worker', 'remote-share'],
      ['Deploy and record signaling Worker', 'signaling'],
      ['Deploy and record Developer API facade Worker', 'developer-api-facade'],
      ['Deploy and record Developer API Worker', 'developer-api'],
      ['Deploy and record app Worker with immutable dist', 'app'],
    ] as const;
    const recheckCommand =
      'node scripts/release-deployment-state.mts compatibility-recheck "$RELEASE_TARGET" "$GITHUB_SHA"';

    for (const [stepName, target] of deployments) {
      if (target === 'signaling') {
        const preflightStart = workflow.indexOf(
          '- name: Preflight signaling Worker and Custom Domain mutation',
        );
        const startEvidence = workflow.indexOf(
          '- name: Persist signaling Custom Domain deployment-start evidence',
        );
        const deployStart = workflow.indexOf(`- name: ${stepName}`);
        const preflightStep = workflowStepSource(
          workflow,
          'Preflight signaling Worker and Custom Domain mutation',
        );
        expect(preflightStep).toContain(`if [[ "$RELEASE_TARGET" != 'all' ]]`);
        expect(preflightStep).toContain(recheckCommand);
        expect(preflightStep).toContain(`preflight ${target}`);
        expect(preflightStep).toContain(`attempt ${target}`);
        expect(preflightStart).toBeLessThan(startEvidence);
        expect(startEvidence).toBeLessThan(deployStart);
        continue;
      }
      const start = workflow.indexOf(`- name: ${stepName}`);
      const end = workflow.indexOf('\n      - name:', start + 1);
      const step = workflow.slice(start, end);
      const preflight = step.indexOf(`preflight ${target}`);
      const recheck = step.indexOf(recheckCommand);
      const attempt = step.indexOf(`attempt ${target}`);
      const deploy = step.indexOf('wrangler -- deploy');
      expect(start, stepName).toBeGreaterThan(-1);
      expect(step, stepName).toContain(`if [[ "$RELEASE_TARGET" != 'all' ]]`);
      expect(preflight, stepName).toBeGreaterThan(-1);
      expect(recheck, stepName).toBeGreaterThan(-1);
      expect(preflight, stepName).toBeGreaterThan(recheck);
      expect(attempt, stepName).toBeGreaterThan(preflight);
      expect(deploy, stepName).toBeGreaterThan(attempt);
    }
    expect(workflow.match(/compatibility-recheck "\$RELEASE_TARGET" "\$GITHUB_SHA"/g)).toHaveLength(
      deployments.length,
    );
  });

  it('waits for every deployed Worker to become visible before recording it', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const deployments = [
      ['Deploy and record PRO room Worker', 'pro-room'],
      ['Deploy and record remote-share Worker', 'remote-share'],
      ['Deploy and record signaling Worker', 'signaling'],
      ['Deploy and record Developer API facade Worker', 'developer-api-facade'],
      ['Deploy and record Developer API Worker', 'developer-api'],
      ['Deploy and record app Worker with immutable dist', 'app'],
    ] as const;

    for (const [stepName, target] of deployments) {
      const step = workflowStepSource(workflow, stepName);
      const deploy = step.indexOf('npm run --silent wrangler -- deploy');
      const deployExit = step.indexOf('deploy_exit=$?', deploy);
      const waitByDefault = step.search(/^ {10}record_wait=wait$/mu);
      const onceAfterFailedDeploy = step.indexOf(
        'if (( deploy_exit != 0 )); then record_wait=once; fi',
      );
      const record = step.indexOf(
        `node scripts/release-deployment-state.mts record-current ${target} "$record_wait"`,
      );
      const deployFirst = step.indexOf('if (( deploy_exit != 0 )); then exit "$deploy_exit"; fi');
      expect(deploy, stepName).toBeGreaterThan(-1);
      expect(deployExit, stepName).toBeGreaterThan(deploy);
      expect(waitByDefault, stepName).toBeGreaterThan(deployExit);
      expect(onceAfterFailedDeploy, stepName).toBeGreaterThan(waitByDefault);
      expect(record, stepName).toBeGreaterThan(onceAfterFailedDeploy);
      expect(deployFirst, stepName).toBeGreaterThan(record);
      expect(step, stepName).toContain('record_exit=$?');
      expect(step, stepName).not.toContain('deployments status');
      expect(step, stepName).not.toContain(`release-artifacts/deployments/${target}.json`);
      expect(step, stepName).not.toMatch(
        new RegExp(`release-deployment-state\\.mts record ${target}\\s*$`, 'mu'),
      );
    }
    expect(workflow.match(/ record-current [a-z-]+ "\$record_wait"/gu)).toHaveLength(
      deployments.length,
    );
    expect(workflow.match(/^ {10}record_wait=wait$/gmu)).toHaveLength(deployments.length);
    // The signaling domain record names the same deployment, so it waits as well,
    // but only when the recorder has already seen it.
    const signaling = workflowStepSource(workflow, 'Deploy and record signaling Worker');
    expect(signaling).toContain('domain_record_wait="$record_wait"');
    expect(signaling).toContain('if (( record_exit != 0 )); then domain_record_wait=once; fi');
    expect(signaling).toMatch(
      /record-attempt "\$RELEASE_TARGET" release-artifacts\/recovery-checkpoint \\\n\s+"\$domain_record_wait"/u,
    );
    expect(
      workflowStepSource(workflow, 'Verify release still owns current production deployments'),
    ).toContain('run: node scripts/release-deployment-state.mts verify-current');
  });

  it('reuses the successful exact-SHA main CI artifact for every release target', () => {
    const ciWorkflow = readFileSync(resolve('.github/workflows/ci.yml'), 'utf8');
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const evidenceTool = readFileSync(resolve('scripts/release-evidence.mts'), 'utf8');
    const ciBuild = ciWorkflow.indexOf('Build and verify production bundle');
    const ciArtifact = ciWorkflow.indexOf('Upload immutable main-CI production candidate');
    expect(ciArtifact).toBeGreaterThan(ciBuild);
    expect(ciWorkflow).toContain('RELEASE_VALIDATION_PROFILE: main-ci');
    expect(ciWorkflow).toContain('RELEASE_TARGET: all');
    expect(ciWorkflow).toContain(
      'production-candidate-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(ciWorkflow).toMatch(
      /name: production-candidate-\$\{\{ github\.sha \}\}-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}[\s\S]*?retention-days: 30/u,
    );

    expect(workflow).toContain('actions: read');
    expect(workflow).toContain('Select exact-SHA validated candidate');
    expect(workflow).toContain('node scripts/release-evidence.mts wait-candidate');
    expect(evidenceTool).toContain("workflow: 'ci.yml'");
    expect(evidenceTool).toContain("event: 'push'");
    expect(evidenceTool).toContain("prefix: 'production-candidate-'");
    expect(evidenceTool).toContain('head_sha: sha');
    expect(evidenceTool).toContain("run.conclusion === 'success'");
    expect(evidenceTool).toContain(
      '`/repos/${repository}/actions/runs/${runId}/artifacts?${query}`',
    );
    expect(evidenceTool).toContain('await allRunArtifacts(repository, run.id, token)');
    expect(evidenceTool).toContain('const suffix = artifact.name.slice(prefix.length)');
    expect(evidenceTool).toContain('/^[1-9][0-9]*$/u.test(suffix)');
    expect(evidenceTool).toContain('runAttempt > expected.runAttempt');
    expect(evidenceTool).toContain('run_attempt: artifact.runAttempt');
    expect(workflow).toContain('RELEASE_SOURCE_RUN_ID');
    expect(workflow).toContain('RELEASE_SOURCE_RUN_ATTEMPT');
    expect(workflow).toContain('run-id: ${{ needs.validate.outputs.candidate_run_id }}');
    const candidateVerification = workflow.indexOf('Verify candidate hashes and commit');
    const timeSensitiveGuard = workflow.indexOf(
      'Revalidate time-sensitive production security guards',
    );
    const bundleRevalidation = workflow.indexOf(
      'Revalidate every production Worker bundle without deploying',
    );
    expect(timeSensitiveGuard).toBeGreaterThan(candidateVerification);
    expect(bundleRevalidation).toBeGreaterThan(timeSensitiveGuard);
    expect(workflow.slice(timeSensitiveGuard, bundleRevalidation)).toContain(
      'npm run guard:prod-security',
    );

    const validateStart = workflow.indexOf('  validate:');
    const deployStart = workflow.indexOf('  deploy:');
    const validateJob = workflow.slice(validateStart, deployStart);
    for (const stepName of [
      'Setup Node.js',
      'Install dependencies',
      'Typecheck',
      'Lint',
      'Formatting',
      'Worker syntax check',
      'Playback and storage static invariants',
      'Unit tests',
      'Critical runtime coverage',
      'Install Playwright browser',
      'Release-candidate core smoke',
      'Build and verify production bundle',
      'Record immutable release manifest',
      'Upload immutable production candidate',
    ]) {
      expect(validateJob, stepName).not.toContain(`- name: ${stepName}`);
    }
    expect(validateJob).not.toContain('RELEASE_TARGET_INPUT');
    expect(validateJob).not.toContain('if [[ "$RELEASE_TARGET_INPUT" != "app" ]]');

    const compatibility = workflow.indexOf('Verify partial release dependency compatibility');
    const appDeploy = workflow.indexOf('Deploy and record app Worker with immutable dist');
    expect(compatibility).toBeGreaterThan(-1);
    expect(compatibility).toBeLessThan(appDeploy);
    expect(workflow).not.toContain('Verify current signaling contract before app-only release');
    const initialFence = workflow.indexOf('Verify release commit is still current main');
    expect(initialFence).toBeGreaterThan(-1);
    expect(initialFence).toBeLessThan(workflow.indexOf('Setup Node.js'));
    expect(workflow.match(/git fetch --no-tags origin main/g)).toHaveLength(1);
    expect(workflow).toContain('the immutable candidate is pinned');
    expect(workflow).not.toContain('main advanced to $current_main before the app deployment');

    const appPlan = emergencyDeploymentPlan('app', '1'.repeat(40));
    expect(appPlan[0]).toEqual(['run', '--silent', 'smoke:live:signaling']);
    expect(appPlan[1]).toEqual(['run', '--silent', 'build:checked']);
  });

  it('rechecks anonymous account and PRO public boundaries after an app-only deployment', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const appDeploy = workflow.indexOf('Deploy and record app Worker with immutable dist');
    const authSmoke = workflow.indexOf('Smoke anonymous app account boundary');
    const proSmoke = workflow.indexOf('Smoke current PRO public boundary after app deployment');
    const finalVerification = workflow.indexOf(
      'Verify release still owns current production deployments',
    );
    expect(authSmoke).toBeGreaterThan(appDeploy);
    expect(proSmoke).toBeGreaterThan(authSmoke);
    expect(finalVerification).toBeGreaterThan(proSmoke);

    const authStepEnd = workflow.indexOf('\n      - name:', authSmoke + 1);
    const authStep = workflow.slice(authSmoke, authStepEnd);
    expect(authStep).toContain("if: inputs.target == 'all' || inputs.target == 'app'");
    expect(authStep).toContain('run: npm run smoke:live:app-public-boundary -- --released');

    const proStepEnd = workflow.indexOf('\n      - name:', proSmoke + 1);
    const proStep = workflow.slice(proSmoke, proStepEnd);
    expect(proStep).toContain("if: inputs.target == 'all' || inputs.target == 'app'");
    expect(proStep).toContain('run: npm run smoke:live:pro-room');
  });

  it('blocks ordinary local deploy scripts and gates every emergency route', () => {
    const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const targets = [
      'remote-share',
      'pro-room',
      'developer-api-facade',
      'developer-api',
      'developer-api-stack',
      'signaling',
      'app',
      'all-workers',
    ];
    for (const target of targets) {
      expect(packageJson.scripts[`deploy:${target}`]).toBe(
        `node scripts/guard-emergency-deploy.mts reject ${target}`,
      );
      expect(packageJson.scripts[`emergency:deploy:${target}`]).toBe(
        `node scripts/emergency-deploy.mts ${target}`,
      );
    }
  });

  it('bounds production live-smoke requests and step runtimes before rollback', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const deployStart = workflow.indexOf('\n  deploy:');
    const deploySteps = workflow.indexOf('\n    steps:', deployStart);
    expect(deployStart).toBeGreaterThan(-1);
    expect(deploySteps).toBeGreaterThan(deployStart);
    expect(workflow.slice(deployStart, deploySteps)).toContain('timeout-minutes: 240');

    const secretPreflight = workflow.indexOf(
      '- name: Verify release-critical Worker secret inventory',
    );
    const mutationAuthorization = workflow.indexOf(
      '- name: Authorize production mutations from persisted checkpoint',
    );
    expect(secretPreflight).toBeGreaterThan(deploySteps);
    expect(secretPreflight).toBeLessThan(mutationAuthorization);
    const secretPreflightEnd = workflow.indexOf('\n      - name:', secretPreflight + 1);
    const secretStep = workflow.slice(secretPreflight, secretPreflightEnd);
    expect(secretStep).toContain('MXQR_REMOTE_SHARE_UPLOAD_ASSERTION_SECRET');
    expect(secretStep).toContain('MXQR_STANDARD_ROOM_PIN_PEPPER');
    expect(secretStep).toContain('cloudflare/wrangler.remote-share.toml');
    expect(secretStep).toContain('cloudflare/wrangler.signaling.toml');
    expect(secretStep).toContain("'any(.[]; .name == $name)'");

    for (const stepName of [
      'Smoke PRO media R2 CORS boundary',
      'Smoke remote-share Worker',
      'Smoke signaling Worker',
      'Smoke Remote Share host assertion path',
      'Smoke Developer API Worker',
      'Smoke app generation endpoint',
      'Smoke anonymous app account boundary',
      'Smoke Standard HTTPS signaling fallback',
    ]) {
      const stepStart = workflow.indexOf(`- name: ${stepName}`);
      const nextStep = workflow.indexOf('\n      - name:', stepStart + 1);
      const step = workflow.slice(stepStart, nextStep < 0 ? workflow.length : nextStep);
      expect(stepStart, stepName).toBeGreaterThan(-1);
      expect(step, stepName).toContain(
        stepName === 'Smoke PRO media R2 CORS boundary'
          ? 'timeout-minutes: 10'
          : stepName === 'Smoke Developer API Worker'
            ? 'timeout-minutes: 10'
            : 'timeout-minutes: 5',
      );
    }

    const assertionSmokeStart = workflow.indexOf('- name: Smoke Remote Share host assertion path');
    const assertionSmokeEnd = workflow.indexOf('\n      - name:', assertionSmokeStart + 1);
    const assertionSmoke = workflow.slice(assertionSmokeStart, assertionSmokeEnd);
    expect(assertionSmoke).toContain("inputs.target == 'all' || inputs.target == 'signaling'");
    expect(assertionSmoke).toContain('run: npm run smoke:live:remote-share\n');
    expect(assertionSmoke).toContain(
      'MXQR_EXPECTED_REMOTE_SHARE_VERSION: ${{ steps.remote_share_deployment.outputs.version_id }}',
    );
    expect(assertionSmoke).toContain(
      'MXQR_EXPECTED_SIGNALING_VERSION: ${{ steps.signaling_deployment.outputs.version_id }}',
    );

    const remoteDeployStart = workflow.indexOf('- name: Deploy and record remote-share Worker');
    const remoteDeployEnd = workflow.indexOf('\n      - name:', remoteDeployStart + 1);
    const remoteDeploy = workflow.slice(remoteDeployStart, remoteDeployEnd);
    expect(remoteDeploy).toContain('id: remote_share_deployment');
    expect(remoteDeploy).toContain(
      'version_id="$(node scripts/release-deployment-state.mts version remote-share)"',
    );

    const remoteSmokeStart = workflow.indexOf('- name: Smoke remote-share Worker');
    const remoteSmokeEnd = workflow.indexOf('\n      - name:', remoteSmokeStart + 1);
    const remoteSmoke = workflow.slice(remoteSmokeStart, remoteSmokeEnd);
    expect(remoteSmoke).toContain(
      'MXQR_EXPECTED_REMOTE_SHARE_VERSION: ${{ steps.remote_share_deployment.outputs.version_id }}',
    );

    const httpSignalingSmokeStart = workflow.indexOf(
      '- name: Smoke Standard HTTPS signaling fallback',
    );
    const httpSignalingSmokeEnd = workflow.indexOf('\n      - name:', httpSignalingSmokeStart + 1);
    const httpSignalingSmoke = workflow.slice(httpSignalingSmokeStart, httpSignalingSmokeEnd);
    expect(httpSignalingSmoke).toContain(
      "if: inputs.target == 'all' || inputs.target == 'app' || inputs.target == 'signaling'",
    );
    expect(httpSignalingSmoke).not.toContain('continue-on-error:');
    expect(httpSignalingSmoke).toContain('run: npm run smoke:live:standard-http-signaling');
    expect(httpSignalingSmoke).toContain(
      'MXQR_EXPECTED_SIGNALING_VERSION: ${{ steps.signaling_deployment.outputs.version_id }}',
    );

    const proRoomSmokeStepNames = [
      'Smoke PRO room Worker',
      'Smoke current PRO public boundary after app deployment',
    ];
    expect(workflow.match(/run: npm run smoke:live:pro-room/gu)).toHaveLength(
      proRoomSmokeStepNames.length,
    );
    for (const stepName of proRoomSmokeStepNames) {
      const stepStart = workflow.indexOf(`- name: ${stepName}`);
      const nextStep = workflow.indexOf('\n      - name:', stepStart + 1);
      const step = workflow.slice(stepStart, nextStep < 0 ? workflow.length : nextStep);
      expect(stepStart, stepName).toBeGreaterThan(-1);
      expect(step, stepName).toContain('timeout-minutes: 8');
      expect(step, stepName).toContain('run: npm run smoke:live:pro-room');
    }

    for (const stepName of [
      'Read PRO room generation cutover before dependency rollout',
      'Fence room-code reuse during dependency rollout',
      'Deploy and record remote-share Worker',
      'Deploy and record PRO room Worker',
      'Deploy and record signaling Worker',
      'Deploy and record Developer API Worker',
      'Deploy and record app Worker with immutable dist',
      'Restore release-owned Workers after a failed release',
    ]) {
      const stepStart = workflow.indexOf(`- name: ${stepName}`);
      const nextStep = workflow.indexOf('\n      - name:', stepStart + 1);
      const step = workflow.slice(stepStart, nextStep < 0 ? workflow.length : nextStep);
      expect(stepStart, stepName).toBeGreaterThan(-1);
      expect(step, stepName).toMatch(/timeout-minutes: (?:10|15|20)/u);
    }

    const npmInvocation = readFileSync(resolve('scripts/npm-invocation.mts'), 'utf8');
    expect(npmInvocation).toContain('timeout: options.timeout ?? 10 * 60 * 1000');

    for (const scriptPath of [
      'scripts/live-developer-api-smoke.mts',
      'scripts/live-remote-share-smoke.ts',
    ]) {
      const source = readFileSync(resolve(scriptPath), 'utf8');
      expect(source, scriptPath).toContain('const REQUEST_TIMEOUT_MS = 30_000;');
      expect(source, scriptPath).toContain('AbortSignal.timeout(REQUEST_TIMEOUT_MS)');
      expect(source.match(/\bfetch\(/g), scriptPath).toHaveLength(1);
      expect(source.match(/\bfetchWithTimeout\(/g)?.length, scriptPath).toBeGreaterThan(1);
    }

    const proRoomSmokePath = 'scripts/live-pro-room-smoke.mts';
    const proRoomSmoke = readFileSync(resolve(proRoomSmokePath), 'utf8');
    expect(proRoomSmoke).toContain('export const PRO_ROOM_HEALTH_REQUEST_TIMEOUT_MS = 10_000;');
    expect(proRoomSmoke).toContain('AbortSignal.timeout(PRO_ROOM_HEALTH_REQUEST_TIMEOUT_MS)');
    expect(proRoomSmoke.match(/\bfetch\(/g), proRoomSmokePath).toHaveLength(1);
    expect(proRoomSmoke.match(/\bfetchWithTimeout\(/g)?.length, proRoomSmokePath).toBeGreaterThan(
      1,
    );
  });

  it('persists a pre-mutation checkpoint and reserves an independent recovery job', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    const recoveryWorkflow = readFileSync(
      resolve('.github/workflows/release-recovery.yml'),
      'utf8',
    );
    const capture = workflow.indexOf('Capture immutable Worker and R2 recovery checkpoint');
    const persist = workflow.indexOf('Persist pre-mutation recovery checkpoint');
    const authorize = workflow.indexOf('Authorize production mutations from persisted checkpoint');
    const firstD1Mutation = workflow.indexOf('Fence room-code reuse during dependency rollout');
    const firstR2Mutation = workflow.indexOf('Apply remote-share R2 CORS policy');
    const firstWorkerMutation = workflow.indexOf('Deploy and record PRO room Worker');
    const finalVerification = workflow.indexOf(
      'Verify release still owns current production deployments',
    );
    const readiness = workflow.indexOf('Restore PRO room generation readiness');
    const productionCommit = workflow.indexOf('Mark coherent production candidate committed');
    const sameJobRecovery = workflow.indexOf(
      'Assess R2 recovery constraints before Worker rollback',
    );
    const sameJobWorkerRollback = workflow.indexOf(
      'Restore release-owned Workers after a failed release',
    );
    const sameJobR2Reconciliation = workflow.indexOf(
      'Reconcile R2 policy with the exact recovered Worker boundary',
    );
    const sameJobPairedVerification = workflow.indexOf(
      'Freshly verify the paired R2 and Worker recovery boundary',
    );
    const recoveryJob = workflow.indexOf('\n  recovery:');

    expect(capture).toBeGreaterThan(-1);
    expect(persist).toBeGreaterThan(capture);
    expect(authorize).toBeGreaterThan(persist);
    for (const mutation of [firstD1Mutation, firstR2Mutation, firstWorkerMutation]) {
      expect(mutation).toBeGreaterThan(authorize);
    }
    expect(workflow.slice(capture, persist)).toContain('checkpoint "$RELEASE_TARGET"');
    expect(workflow.slice(capture, persist)).toContain('snapshot "$RELEASE_TARGET"');
    for (const [preflight, mutation] of [
      ['preflight remote-share-cors', 'r2 bucket cors set musixquare-remote-share'],
      ['preflight remote-share-lifecycle', 'r2 bucket lifecycle set musixquare-remote-share'],
      ['preflight pro-media-cors', 'r2 bucket cors set musixquare-pro-media'],
    ]) {
      expect(workflow.indexOf(preflight)).toBeGreaterThan(persist);
      expect(workflow.indexOf(preflight)).toBeLessThan(workflow.indexOf(mutation));
    }
    expect(productionCommit).toBeGreaterThan(finalVerification);
    expect(productionCommit).toBeGreaterThan(readiness);
    expect(productionCommit).toBeLessThan(sameJobRecovery);
    expect(workflow.slice(productionCommit, sameJobRecovery)).toContain(
      'echo \'committed=true\' >> "$GITHUB_OUTPUT"',
    );
    for (const stepName of [
      'Assess R2 recovery constraints before Worker rollback',
      'Disable PRO room generation cutover before failed-release rollback',
      'Assess captured Worker compatibility floors before failed-release rollback',
      'Restore release-owned Workers after a failed release',
    ]) {
      const start = workflow.indexOf(`- name: ${stepName}`);
      const end = workflow.indexOf('\n      - name:', start + 1);
      expect(workflow.slice(start, end)).toContain(
        "steps.production_commit.outputs.committed != 'true'",
      );
    }
    expect(sameJobR2Reconciliation).toBeGreaterThan(sameJobWorkerRollback);
    expect(sameJobPairedVerification).toBeGreaterThan(sameJobR2Reconciliation);
    expect(workflow.slice(sameJobR2Reconciliation, sameJobPairedVerification)).toContain(
      'release-artifacts/recovery-checkpoint',
    );
    expect(workflow.slice(sameJobR2Reconciliation, sameJobPairedVerification)).not.toContain(
      'release-artifacts/deployments',
    );
    expect(workflow.slice(sameJobPairedVerification, recoveryJob)).toContain(
      'verify-paired-recovery',
    );
    const finalFailure = workflow.indexOf('Fail release when automatic recovery is incomplete');
    const finalFailureEnd = workflow.indexOf('\n  recovery:', finalFailure);
    const finalFailureStep = workflow.slice(finalFailure, finalFailureEnd);
    expect(finalFailureStep).toContain("steps.r2_policy_reconciliation.outcome == 'failure'");
    expect(finalFailureStep).toContain("steps.paired_recovery_verification.outcome == 'failure'");
    expect(recoveryJob).toBeGreaterThan(firstWorkerMutation);
    const recoveryCaller = workflow.slice(recoveryJob);
    const recovery = recoveryWorkflow;
    expect(recoveryCaller).toContain('needs: [validate, deploy]');
    expect(recoveryCaller).toContain("needs.deploy.outputs.production_committed != 'true'");
    expect(recoveryCaller).toContain('uses: ./.github/workflows/release-recovery.yml');
    expect(recoveryCaller).toContain('secrets: inherit');
    expect(recovery).not.toContain('needs: [validate, deploy]');
    expect(recovery).not.toContain('needs.validate');
    expect(recovery).not.toContain('needs.deploy');
    expect(recovery).toContain('timeout-minutes: 90');
    expect(recovery).toContain('Recover persisted coherent-production marker');
    expect(recovery).toContain('Retry coherent-production marker download');
    expect(recovery).toContain('Classify coherent-production marker');
    expect(recovery).toContain("production_commit_state.outputs.state == 'committed'");
    expect(recovery).toContain("production_commit_state.outputs.state == 'indeterminate'");
    expect(recovery).toContain('/actions/runs/${GITHUB_RUN_ID}/artifacts?per_page=100');
    expect(recovery).toContain('Download immutable pre-mutation recovery checkpoint');
    expect(recovery).toContain('Retry immutable recovery checkpoint download');
    expect(recovery.match(/- name: Checkout exact failed release/gu)).toHaveLength(1);
    expect(recovery.indexOf('Checkout exact failed release')).toBeLessThan(
      recovery.indexOf('Download immutable pre-mutation recovery checkpoint'),
    );
    expect(recovery).toContain("checkpoint_root='release-artifacts/recovery-checkpoint'");
    expect(recovery).toContain('"${checkpoint_root}/r2-policy-checkpoint.json"');
    expect(recovery).toContain('"${checkpoint_root}/worker-floor-checkpoint.json"');
    expect(recovery).toContain(
      "expected_workers='app,developer-api,developer-api-facade,pro-room,remote-share,signaling'",
    );
    expect(recovery).toContain('.releaseMessage == $release_message');
    expect(recovery).toContain('.target == $worker');
    expect(recovery).toContain('.config == $config');
    expect(recovery).toContain('.releaseMessage == $release_message');
    expect(recovery).toContain('error("missing Worker baseline identity")');
    expect(recovery).toContain('.beforeVersionId == $checkpoint_version');
    expect(recovery).toContain(
      'The downloaded immutable checkpoint is absent, nested at an unexpected path, or structurally incomplete.',
    );
    expect(recovery).toContain('MUTATION_AUTHORIZED: ${{ inputs.mutation_authorized }}');
    expect(recovery).toContain("recovery_checkpoint_ready.outputs.available == 'true'");
    expect(recovery).toContain('assess release-artifacts/recovery-checkpoint');
    expect(recovery).toContain('rollback release-artifacts/recovery-checkpoint');
    expect(recovery).toContain('Reconcile persisted R2 policy with recovered Workers');
    expect(recovery).toContain('Verify final paired R2 and Worker recovery boundary');
    expect(recovery).toContain('verify-paired-recovery');
    expect(recovery).toContain('service_control_forward_floor="$(');
    expect(recovery).toContain('remote_share_forward_floor="$(');
    expect(recovery).toContain('pro_system_audio_forward_floor="$(');
    expect(recovery).not.toContain(
      'if [[ "$(node scripts/release-deployment-state.mts service-control-forward-floor',
    );
    expect(recovery).not.toContain(
      'if [[ "$(node scripts/release-deployment-state.mts remote-share-forward-floor',
    );
    expect(recovery).not.toContain(
      'if [[ "$(node scripts/release-deployment-state.mts pro-system-audio-forward-floor',
    );
    expect(
      recovery.indexOf('Reconcile persisted R2 policy with recovered Workers'),
    ).toBeGreaterThan(
      recovery.indexOf('Restore release-owned Workers or record a forward-repair boundary'),
    );
  });

  it('renders independent recovery Markdown without Bash command substitution', () => {
    const workflow = readFileSync(resolve('.github/workflows/release-recovery.yml'), 'utf8');
    const recoverySummaryStart = workflow.indexOf('- name: Failed-release recovery summary');
    const recoverySummary = workflow.slice(recoverySummaryStart);
    const markdownLines = recoverySummary
      .split(/\r?\n/u)
      .filter((line) => line.includes('`${{ steps.fallback_'));

    expect(recoverySummaryStart).toBeGreaterThan(-1);
    expect(markdownLines).toHaveLength(9);
    for (const line of markdownLines) {
      expect(line).toMatch(/^\s+printf '%s\\n' '- .*`' >> "\$GITHUB_STEP_SUMMARY"$/u);
      expect(line).not.toMatch(/^\s+echo\s+"[^"\n]*`\$\{\{/u);
    }
  });

  it('freshly proves either the restored baseline or an exact retained release candidate', () => {
    const directory = createDirectory();
    for (const [target, beforeVersionId, releaseMessage] of [
      ['app', 'app-before', CANONICAL_RELEASE_MESSAGE],
      ['signaling', 'signaling-before', CANONICAL_RELEASE_MESSAGE],
    ]) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          beforeVersionId,
          releaseMessage,
        }),
      );
    }
    writeFileSync(
      resolve(directory, 'rollback-report.json'),
      JSON.stringify({
        schemaVersion: 1,
        status: 'partial-failure',
        results: [
          { target: 'app', status: 'skipped-compatibility-floor' },
          { target: 'signaling', status: 'skipped-dependent-worker-not-restored' },
        ],
      }),
    );

    expect(
      verifyRecoveryBoundary(directory, {
        queryCurrent: (target: string) => ({
          deploymentId: `${target}-candidate-deployment`,
          versionId: `${target}-candidate-version`,
          message: CANONICAL_RELEASE_MESSAGE,
        }),
      }),
    ).toMatchObject({
      status: 'verified',
      results: [
        { target: 'app', status: 'verified-forward-boundary' },
        { target: 'signaling', status: 'verified-forward-boundary' },
      ],
    });
  });

  it('reproduces a partial rollout without mistaking untouched baselines for retained candidates', () => {
    const directory = createDirectory();
    const targets = [
      'pro-room',
      'remote-share',
      'signaling',
      'developer-api-facade',
      'developer-api',
      'app',
    ] as const;
    const candidateTargets = new Set(['pro-room', 'remote-share']);
    for (const target of targets) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          beforeDeploymentId: `${target}-baseline-deployment`,
          beforeVersionId: `${target}-baseline-version`,
          beforeMessage: `git:${'b'.repeat(40)}`,
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
          ...(candidateTargets.has(target)
            ? {
                afterDeploymentId: `${target}-candidate-deployment`,
                afterVersionId: `${target}-candidate-version`,
                ownedByRelease: true,
              }
            : { afterDeploymentId: null, afterVersionId: null }),
        }),
      );
    }
    const queryCurrent = (target: string) => {
      const candidate = candidateTargets.has(target);
      return {
        deploymentId: `${target}-${candidate ? 'candidate' : 'baseline'}-deployment`,
        versionId: `${target}-${candidate ? 'candidate' : 'baseline'}-version`,
        message: candidate ? CANONICAL_RELEASE_MESSAGE : `git:${'b'.repeat(40)}`,
      };
    };
    const runner = vi.fn();

    const report = rollback(directory, {
      // This is the production failure shape: permanent contract floors retain
      // the deployed PRO/remote candidates and also name the not-yet-attempted
      // App. The App and signaling must still classify from their live baseline.
      skipTargets: new Set(['app', 'pro-room', 'remote-share']),
      queryCurrent,
      runner,
    });

    expect(report).toMatchObject({
      status: 'forward-repair-required',
      results: [
        { target: 'app', status: 'already-restored' },
        { target: 'developer-api', status: 'already-restored' },
        { target: 'developer-api-facade', status: 'already-restored' },
        { target: 'signaling', status: 'already-restored' },
        { target: 'remote-share', status: 'skipped-compatibility-floor' },
        { target: 'pro-room', status: 'skipped-compatibility-floor' },
      ],
    });
    expect(runner).not.toHaveBeenCalled();
    expect(verifyRecoveryBoundary(directory, { queryCurrent })).toMatchObject({
      status: 'verified',
      results: [
        { target: 'app', status: 'verified-baseline' },
        { target: 'developer-api', status: 'verified-baseline' },
        { target: 'developer-api-facade', status: 'verified-baseline' },
        { target: 'signaling', status: 'verified-baseline' },
        { target: 'remote-share', status: 'verified-forward-boundary' },
        { target: 'pro-room', status: 'verified-forward-boundary' },
      ],
    });
  });

  it('fails closed when a baseline signaling Worker is paired with a retained candidate App', () => {
    const directory = createDirectory();
    for (const target of ['app', 'signaling'] as const) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          beforeVersionId: `${target}-baseline-version`,
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
        }),
      );
    }
    const runner = vi.fn();

    const report = rollback(directory, {
      skipTargets: new Set(['app']),
      queryCurrent: (target: string) => ({
        deploymentId: `${target}-${target === 'app' ? 'candidate' : 'baseline'}-deployment`,
        versionId: `${target}-${target === 'app' ? 'candidate' : 'baseline'}-version`,
        message: target === 'app' ? CANONICAL_RELEASE_MESSAGE : `git:${'b'.repeat(40)}`,
      }),
      runner,
    });

    expect(report).toMatchObject({
      status: 'partial-failure',
      results: [
        { target: 'app', status: 'skipped-compatibility-floor' },
        {
          target: 'signaling',
          status: 'incompatible-baseline-dependent-worker',
          error: expect.stringContaining('cross-Worker protocol boundary'),
        },
      ],
    });
    expect(runner).not.toHaveBeenCalled();
  });

  it('fails closed when a baseline Remote Share Worker is paired with a retained candidate App', () => {
    const directory = createDirectory();
    for (const target of ['app', 'remote-share'] as const) {
      writeFileSync(
        resolve(directory, `${target}-state.json`),
        JSON.stringify({
          schemaVersion: 1,
          target,
          config: `cloudflare/wrangler.${target}.toml`,
          attempted: true,
          beforeVersionId: `${target}-baseline-version`,
          releaseMessage: CANONICAL_RELEASE_MESSAGE,
        }),
      );
    }
    const runner = vi.fn();

    const report = rollback(directory, {
      skipTargets: new Set(['app']),
      queryCurrent: (target: string) => ({
        deploymentId: `${target}-${target === 'app' ? 'candidate' : 'baseline'}-deployment`,
        versionId: `${target}-${target === 'app' ? 'candidate' : 'baseline'}-version`,
        message: target === 'app' ? CANONICAL_RELEASE_MESSAGE : `git:${'b'.repeat(40)}`,
      }),
      runner,
    });

    expect(report).toMatchObject({
      status: 'partial-failure',
      results: [
        { target: 'app', status: 'skipped-compatibility-floor' },
        {
          target: 'remote-share',
          status: 'incompatible-baseline-dependent-worker',
          error: expect.stringContaining('cross-Worker protocol boundary'),
        },
      ],
    });
    expect(runner).not.toHaveBeenCalled();
  });

  it('fails recovery verification on a mixed or unowned live Worker boundary', () => {
    const directory = createDirectory();
    writeFileSync(
      resolve(directory, 'app-state.json'),
      JSON.stringify({
        schemaVersion: 1,
        target: 'app',
        config: 'cloudflare/wrangler.app.toml',
        attempted: true,
        beforeVersionId: 'app-before',
        releaseMessage: CANONICAL_RELEASE_MESSAGE,
      }),
    );
    writeFileSync(
      resolve(directory, 'rollback-report.json'),
      JSON.stringify({
        schemaVersion: 1,
        status: 'succeeded',
        results: [{ target: 'app', status: 'restored' }],
      }),
    );

    expect(() =>
      verifyRecoveryBoundary(directory, {
        queryCurrent: () => ({
          deploymentId: 'unknown-deployment',
          versionId: 'unknown-version',
          message: `git:${'b'.repeat(40)}`,
        }),
      }),
    ).toThrow('production is not a proven baseline or forward-repair candidate');
    expect(
      JSON.parse(readFileSync(resolve(directory, 'recovery-final-verification.json'), 'utf8')),
    ).toMatchObject({ status: 'failed', results: [{ target: 'app', status: 'conflict' }] });
  });

  it('fails closed on unknown rollback skip targets', () => {
    expect([...rollbackSkipTargets('developer-api, app')]).toEqual(['developer-api', 'app']);
    expect(() => rollbackSkipTargets('unknown-worker')).toThrow(
      'Unknown release target: unknown-worker',
    );
  });

  it('records an exact compatibility-floored candidate as a coherent forward boundary', () => {
    const directory = createDirectory();
    writeFileSync(
      resolve(directory, 'developer-api-state.json'),
      JSON.stringify({
        schemaVersion: 1,
        target: 'developer-api',
        config: 'cloudflare/wrangler.developer-api.toml',
        attempted: true,
        beforeVersionId: 'previous-before',
        afterVersionId: 'current-after',
        releaseMessage: CANONICAL_RELEASE_MESSAGE,
        ownedByRelease: true,
      }),
    );

    const report = rollback(directory, {
      skipTargets: new Set(['developer-api']),
      queryCurrent: () => ({
        deploymentId: 'candidate-deployment',
        versionId: 'current-after',
        message: CANONICAL_RELEASE_MESSAGE,
      }),
    });

    expect(report.status).toBe('forward-repair-required');
    expect(report.results).toEqual([
      expect.objectContaining({
        target: 'developer-api',
        status: 'skipped-compatibility-floor',
        error: expect.stringContaining('exact release candidate'),
      }),
    ]);
  });
});
