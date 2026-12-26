import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(`.github/workflows/${name}`, 'utf8').replace(/\r\n/gu, '\n');
// npm's trusted publisher names this file, so a rename here has to fail first.
const workflow = read('npm-publish.yml');
const ci = read('ci.yml');

function job(source: string, name: string): string {
  const start = source.indexOf(`\n  ${name}:\n`);
  expect(start, name).toBeGreaterThan(-1);
  const next = source.slice(start + 1).search(/\n {2}[a-z][a-z0-9-]*:\n/u);
  return next < 0 ? source.slice(start) : source.slice(start, start + 1 + next);
}

describe('npm publish workflow', () => {
  it('starts by hand, in check mode, and runs every job from main only', () => {
    expect(workflow).toMatch(/\non:\n {2}workflow_dispatch:\n/u);
    expect(workflow).not.toMatch(
      /\n {2}(?:push|pull_request|pull_request_target|schedule|workflow_call|workflow_run|release):/u,
    );
    expect(workflow).toContain('\n        default: check\n');
    for (const name of ['package', 'compatibility'])
      expect(job(workflow, name)).toContain("\n    if: github.ref == 'refs/heads/main'\n");
    expect(job(workflow, 'stage')).toContain(
      "\n    if: github.ref == 'refs/heads/main' && inputs.mode == 'stage'\n",
    );
  });

  it('gives the OIDC token and the npm environment to the staging job alone', () => {
    expect(workflow).toContain('\npermissions:\n  contents: read\n\n');
    // Any other write permission, in either YAML form, would show up in this list.
    const writes = workflow.match(/^.*:\s*["']?write\b.*$/gmu) ?? [];
    expect(writes.map((line) => line.trim())).toEqual(['id-token: write']);
    expect(workflow.match(/environment:/gu)).toHaveLength(1);
    const stage = job(workflow, 'stage');
    expect(stage).toContain('\n    environment:\n      name: npm\n');
    expect(stage).toContain('\n      id-token: write\n');
    expect(stage).toContain('\n    needs: [package, compatibility]\n');
    // Nothing that runs third-party code shares a job with the publishing right.
    expect(stage).not.toMatch(/npm (?:ci|install|run|pack)\b/u);
    expect(stage).not.toMatch(/\bnode scripts\//u);
    expect(stage).toContain('SHA512: ${{ needs.package.outputs.sha512 }}');
    expect(stage.indexOf('sha512sum --check --strict')).toBeGreaterThan(-1);
    expect(stage.indexOf('sha512sum --check --strict')).toBeLessThan(
      stage.indexOf('npm stage publish'),
    );
    expect(workflow).not.toContain('secrets.');
  });

  it('stops first when the main CI of the commit has not succeeded, in both modes', () => {
    const steps = job(workflow, 'package').split('\n      - name: ');
    const names = steps.slice(1).map((step) => step.slice(0, step.indexOf('\n')));
    expect(names.slice(0, 4)).toEqual([
      'Checkout main',
      'Setup Node.js',
      'Require the main CI of this commit',
      'Install dependencies with pinned npm',
    ]);
    const guard = steps[3] ?? '';
    expect(guard).toContain('run: node scripts/release-evidence.mts require-main-ci\n');
    expect(guard).not.toMatch(/\n\s+(?:if|continue-on-error):/u);
    // The token that reads the runs reaches this step alone.
    expect(workflow.match(/github\.token/gu)).toHaveLength(1);
    expect(guard).toContain('GH_TOKEN: ${{ github.token }}');
    expect(workflow.match(/actions: read/gu)).toHaveLength(1);
    expect(job(workflow, 'package')).toContain('\n      actions: read\n      contents: read\n');
  });

  it('leaves no repository token behind any checkout', () => {
    const checkouts = workflow
      .split(/\n {6}- /u)
      .filter((step) => step.includes('uses: actions/checkout@'));
    expect(checkouts.length).toBeGreaterThan(0);
    expect(checkouts).toHaveLength(workflow.split('actions/checkout@').length - 1);
    for (const step of checkouts)
      expect(step).toMatch(/\n {8}with:\n(?: {10}.*\n)*? {10}persist-credentials: false\n/u);
  });

  it('tests the exact tarball on every supported Node before staging', () => {
    const tarball = '--tarball=release-artifacts/npm/tarball/package.tgz';
    expect(job(workflow, 'package')).toContain(
      `\n        run: node scripts/smoke-mx-package.mts ${tarball}\n`,
    );
    const compatibility = job(workflow, 'compatibility');
    expect(compatibility).toContain('\n    needs: package\n');
    expect(compatibility).toContain("\n        node: ['22', '24', '26']\n");
    expect(compatibility).toContain(
      `\n        run: node scripts/smoke-mx-package.mts ${tarball} --registry\n`,
    );
  });

  it('only stages, with an explicit tag and provenance', () => {
    expect(job(workflow, 'package')).toContain(
      "\n        if: inputs.mode == 'stage'\n        run: node scripts/check-mx-package-version.mts\n",
    );
    expect(job(workflow, 'stage')).toContain('\n          test -n "$DIST_TAG"\n');
    expect(workflow).toContain('corepack npm stage publish ');
    expect(workflow).not.toMatch(/npm publish \.|npm publish --|npm dist-tag|npm stage approve/u);
    expect(workflow).toContain('--tag "$DIST_TAG" --access public --provenance --ignore-scripts');
  });

  it('has its own queue, the pinned actions of CI and no dependency cache', () => {
    expect(workflow).toContain(
      '\nconcurrency:\n  group: musixquare-npm-publish\n  cancel-in-progress: false\n',
    );
    const pins = new Set(ci.match(/uses: \S+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/gmu));
    const used = workflow.match(/uses: .+$/gmu) ?? [];
    expect(used.length).toBeGreaterThan(0);
    for (const line of used) expect(pins).toContain(line);
    expect(workflow).not.toContain('cache: npm');
    expect(workflow.match(/package-manager-cache: false/gu)).toHaveLength(3);
    expect(workflow.match(/node-version-file: \.node-version/gu)).toHaveLength(2);
    for (const [, script] of workflow.matchAll(/node (scripts\/[\w-]+\.mts)/gu))
      expect(existsSync(script ?? '')).toBe(true);
  });

  it('builds and runs the package in CI without the registry', () => {
    const lane = job(ci, 'control-package');
    expect(lane).toContain('run: node scripts/build-mx-package.mts\n');
    expect(lane).toMatch(/run: node scripts\/smoke-mx-package\.mts\n/u);
    expect(lane).not.toMatch(/continue-on-error|secrets\.|playwright install/u);
  });
});
