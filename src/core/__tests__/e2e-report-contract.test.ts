import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  AUXILIARY_BROWSER_ASSETS,
  compileAuxiliaryBrowserAsset,
} from '../../../scripts/auxiliary-browser-assets.ts';
import productionLiveConfig from '../../../playwright.production-live.config.ts';
import {
  installedPlaywrightVersion,
  PINNED_PLAYWRIGHT_IMAGE,
  playwrightImageHelp,
  playwrightImageLine,
} from './helpers/playwright-image.ts';

function expectTimeoutBudget(
  job: string,
  expectedJobCap: number,
  expectedSteps: ReadonlyArray<readonly [name: string, timeoutMinutes: number]>,
): void {
  const jobCap = job.match(/^ {4}timeout-minutes: (\d+)$/mu);
  expect(jobCap).not.toBeNull();
  expect(Number(jobCap?.[1])).toBe(expectedJobCap);

  const stepDeclarations = [...job.matchAll(/^ {6}-[ \t]*(.*)$/gmu)].map((match) => match[1]);
  const allStepNames = [...job.matchAll(/^ {6}- name: (.+)$/gmu)].map((match) => match[1]);
  const boundedSteps = [
    ...job.matchAll(/^ {6}- name: (.+)\r?\n {8}timeout-minutes: (\d+)$/gmu),
  ].map((match) => [match[1], Number(match[2])] as const);

  expect(stepDeclarations).toEqual(expectedSteps.map(([name]) => `name: ${name}`));
  expect(allStepNames).toEqual(expectedSteps.map(([name]) => name));
  expect(boundedSteps).toEqual(expectedSteps);

  const totalStepBudget = boundedSteps.reduce((total, [, timeout]) => total + timeout, 0);
  expect(expectedJobCap - totalStepBudget).toBeGreaterThanOrEqual(5);
}

describe('local E2E report contract', () => {
  it('clears stale output before opening the viewer and preserves the test exit code', () => {
    const batch = readFileSync(resolve('e2e/run-tests.bat'), 'utf8');
    const clearJson = batch.indexOf('del /q "e2e-report.json"');
    const clearScript = batch.indexOf('del /q "e2e\\e2e-report-data.js"');
    const materialize = batch.indexOf('node scripts\\materialize-auxiliary-browser-assets.mts');
    const materializeFailure = batch.indexOf('if errorlevel 1 exit /b %ERRORLEVEL%');
    const openViewer = batch.indexOf('start "" "%~dp0report-viewer.html"');

    expect(clearJson).toBeGreaterThan(-1);
    expect(clearScript).toBeGreaterThan(-1);
    expect(openViewer).toBeGreaterThan(clearJson);
    expect(openViewer).toBeGreaterThan(clearScript);
    expect(materialize).toBeGreaterThan(clearScript);
    expect(materializeFailure).toBeGreaterThan(materialize);
    expect(openViewer).toBeGreaterThan(materializeFailure);
    expect(batch).toContain('set "TEST_EXIT_CODE=%ERRORLEVEL%"');
    expect(batch).toContain('exit /b %TEST_EXIT_CODE%');
  });

  it('treats interrupted and suite-level failures as failures', async () => {
    const html = readFileSync(resolve('e2e/report-viewer.html'), 'utf8');
    const asset = AUXILIARY_BROWSER_ASSETS.find(
      (candidate) => candidate.outputPath === 'e2e/report-viewer.js',
    );
    if (!asset) throw new Error('Missing report viewer asset.');
    const script = (await compileAuxiliaryBrowserAsset(resolve('.'), asset)).code;

    expect(html).toContain('<script src="./report-viewer.js"></script>');
    expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>\s*\S/iu);
    expect(script).toMatch(/status === ["']interrupted["']/u);
    expect(script).toMatch(/finalStatus === ["']passed["']/u);
    expect(script).toMatch(/["']RUN FAILED["']/u);
    expect(() => new Function(script)).not.toThrow();
  });

  it('keeps device-specific WebKit tests out of desktop Chromium and preserves timeout artifacts', () => {
    const playwrightConfig = readFileSync(resolve('playwright.config.ts'), 'utf8');
    const workflow = readFileSync(resolve('.github/workflows/e2e.yml'), 'utf8');
    const ciWorkflow = readFileSync(resolve('.github/workflows/ci.yml'), 'utf8');

    expect(playwrightConfig).toContain("'webkit-mobile-smoke.test.ts'");
    expect(playwrightConfig).toContain("'production-candidate-smoke.test.ts'");
    expect(workflow).toContain('if: failure() || cancelled()');

    const webkitStart = workflow.indexOf('\n  webkit-mobile:');
    const productionLargeRoomStart = workflow.indexOf('\n  production-large-room:');
    expect(productionLargeRoomStart).toBeGreaterThan(webkitStart);

    const fullE2eJob = workflow.slice(workflow.indexOf('\n  e2e:'), webkitStart);
    const webkitJob = workflow.slice(webkitStart, productionLargeRoomStart);
    const productionLargeRoomJob = workflow.slice(productionLargeRoomStart);
    const candidateBrowserJob = ciWorkflow.slice(
      ciWorkflow.indexOf('\n  candidate-browser:'),
      ciWorkflow.indexOf('\n  browser-gate:'),
    );
    const browserGateJob = ciWorkflow.slice(ciWorkflow.indexOf('\n  browser-gate:'));

    expectTimeoutBudget(fullE2eJob, 220, [
      ['Checkout', 3],
      ['Setup Node.js', 3],
      ['Install dependencies with pinned npm', 10],
      ['Build E2E bundle', 10],
      ['Install Playwright Browsers', 15],
      ['Full E2E tests', 165],
      ['Upload failure artifacts', 5],
    ]);
    expectTimeoutBudget(webkitJob, 80, [
      ['Checkout', 3],
      ['Setup Node.js', 3],
      ['Install dependencies with pinned npm', 8],
      ['Build E2E bundle', 10],
      ['Install WebKit', 15],
      ['Targeted iPhone WebKit smoke', 20],
      ['Production WebKit Service Worker lifecycle smoke', 10],
      ['Upload WebKit failure artifacts', 5],
    ]);
    expectTimeoutBudget(productionLargeRoomJob, 42, [
      ['Checkout', 3],
      ['Setup Node.js', 3],
      ['Install dependencies with pinned npm', 8],
      ['Install Chromium', 7],
      ['Run production 9-local-guest R2 smoke', 11],
      ['Upload production-live failure artifacts', 4],
    ]);
    expectTimeoutBudget(candidateBrowserJob, 43, [
      ['Checkout exact candidate', 3],
      ['Setup Node.js', 3],
      ['Install dependencies with pinned npm', 8],
      ['Install Chromium', 7],
      ['Download exact production candidate', 3],
      ['Run production candidate browser and Service Worker smoke', 6],
      ['Upload candidate browser failure artifacts', 5],
    ]);
    expectTimeoutBudget(browserGateJob, 46, [
      ['Checkout', 3],
      ['Setup Node.js', 3],
      ['Install dependencies with pinned npm', 8],
      ['Install Chromium', 7],
      ['Run critical browser paths', 12],
      ['Upload critical browser failure artifacts', 5],
    ]);
  });

  it('fails the weekly run when the production large-room smoke fails twice', () => {
    const workflow = readFileSync(resolve('.github/workflows/e2e.yml'), 'utf8');
    const smokeMinutes = Number(
      /- name: Run production 9-local-guest R2 smoke\r?\n {8}timeout-minutes: (\d+)/u.exec(
        workflow,
      )?.[1],
    );
    const { retries, timeout } = productionLiveConfig;

    expect(workflow).not.toContain('continue-on-error');
    expect(retries).toBe(1);
    expect(smokeMinutes * 60_000).toBeGreaterThan((timeout ?? Infinity) * ((retries ?? 0) + 1));
  });

  it('runs every browser job in the Playwright image for the locked version, without apt', () => {
    expect(PINNED_PLAYWRIGHT_IMAGE.version, playwrightImageHelp()).toBe(
      installedPlaywrightVersion(),
    );

    const jobsOf = (path: string): Map<string, string> => {
      const source = readFileSync(resolve(path), 'utf8');
      const workflow = source.slice(source.indexOf('\njobs:\n'));
      const starts = [...workflow.matchAll(/^ {2}([a-z][a-z0-9-]*):$/gmu)];
      return new Map(
        starts.map((match, index) => [
          match[1],
          workflow.slice(match.index, starts[index + 1]?.index ?? workflow.length),
        ]),
      );
    };
    const browserJobs = ['ci.yml', 'e2e.yml', 'status-monitor.yml']
      .flatMap((file) =>
        [...jobsOf(`.github/workflows/${file}`)].map(([name, job]) => [`${file} ${name}`, job]),
      )
      .filter(([, job]) => job.includes('npx playwright install'));

    expect(browserJobs.map(([name]) => name)).toEqual([
      'ci.yml candidate-browser',
      'ci.yml browser-gate',
      'e2e.yml e2e',
      'e2e.yml webkit-mobile',
      'e2e.yml production-large-room',
      'status-monitor.yml probe',
    ]);
    for (const [name, job] of browserJobs) {
      // Bump the image tag and digest in the same change that bumps @playwright/test.
      const images = job.match(/^ +image: .*$/gmu);
      expect(images, `${name}: ${playwrightImageHelp()}`).toEqual([playwrightImageLine()]);
      expect(job, name).toMatch(/^ {6}options: --user 1001 --ipc=host$/mu);
      expect(job, name).toMatch(/^ {6}TZ: Etc\/UTC$/mu);
      expect(job, name).toMatch(/^ {8}run: npx playwright install (chromium|webkit)$/mu);
      expect(job, name).not.toContain('--with-deps');
    }
  });
});
