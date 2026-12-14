/**
 * A playing host previews audio in the native file chooser. Chromium supplies
 * the real picker request and Web Audio graph. We model the interruption and
 * the chooser's cancel event without sending the page to the background.
 */
import { expect, test, type Page } from '@playwright/test';
import { AUDIO_CLOCK_SAMPLE_MS } from '../../src/audio/context-protocol.ts';
import { DEFAULT_RECOVER_THRESHOLD_MS } from '../../src/core/background-resume-guard.ts';
import { uploadFixture } from '../helpers/file-upload.ts';
import { readState, waitForPlaybackProjection, waitForPlaylistCount } from '../helpers/wait.ts';
import {
  countOps,
  disconnectPlayingSource,
  freeze,
  holdResume,
  openPlaying,
  readLab,
  releaseGates,
  setPageVisibility,
  suspendFromPageScript,
  unfreeze,
} from './output-probe.ts';

test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

const DIALOG = '#dialog-overlay.show';
const RESTORE = '#btn-dialog-ok';
// Give the two-sample clock check time to finish even on a negative assertion.
const OBSERVE_MS = 4 * AUDIO_CLOCK_SAMPLE_MS;

async function openPicker(page: Page, tracks: 1 | 2 = 1): Promise<number> {
  await openPlaying(page, { tracks });
  await page.locator('.nav-item[data-tab="playlist"]').click();
  await page.locator('#btn-add-media').click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#btn-local-file').click();
  expect((await chooser).isMultiple()).toBe(true);
  expect(await page.evaluate(() => document.visibilityState)).toBe('visible');
  return (await readLab(page)).starts;
}

async function cancelPicker(page: Page): Promise<void> {
  await page.locator('#file-input').dispatchEvent('cancel', { bubbles: true });
}

async function rejoinWhilePickerOpen(page: Page, starts: number): Promise<void> {
  // Quick Look interrupts playback, then the automatic resume replaces the
  // source for the same track before the chooser has closed.
  await suspendFromPageScript(page);
  await expect.poll(async () => (await readLab(page)).starts).toBe(starts + 1);
  const lab = await readLab(page);
  expect(lab.rejoins).toEqual(['audio-context-recovered']);
  expect(lab.needed).toEqual([]);
  expect(lab.dialogShows).toBe(0);
  expect(lab.state).toBe('running');
}

async function expectOneRestore(
  page: Page,
  starts: number,
  notice: string,
  tapped: boolean,
  priorRejoins = 0,
) {
  await expect(page.locator(DIALOG)).toHaveCount(0);
  await expect.poll(async () => (await readLab(page)).starts).toBe(starts + 1);
  await page.waitForTimeout(OBSERVE_MS);
  const lab = await readLab(page);
  expect(lab.needed).toEqual([notice]);
  expect(lab.dialogShows).toBe(1);
  expect(countOps(lab.ops, 'resume@click:')).toBe(tapped ? 1 : 0);
  expect(lab.rejoins).toEqual(
    Array.from({ length: priorRejoins + 1 }, () => 'audio-context-recovered'),
  );
  expect(lab.starts).toBe(starts + 1);
  expect(lab.activity).toEqual([]);
  expect(lab.state).toBe('running');
}

for (const action of ['cancel', 'change']) {
  for (const rejoined of [false, true]) {
    const after = rejoined ? ' after an automatic rejoin' : '';
    test(`a frozen clock on picker ${action}${after} offers one tap and restores the playing track`, async ({
      page,
    }) => {
      const starts = await openPicker(page);
      const playing = await readState(page, 'playlist.currentQueueItemId');
      if (rejoined) await rejoinWhilePickerOpen(page, starts);
      const priorRejoins = rejoined ? 1 : 0;
      const beforeFreeze = starts + priorRejoins;
      await freeze(page);
      if (action === 'cancel') await cancelPicker(page);
      else {
        await uploadFixture(page, 'test02');
        await waitForPlaylistCount(page, 2);
      }
      await expect(page.locator(DIALOG)).toBeVisible();
      await expect(page.locator(RESTORE)).toHaveText('Restore audio');
      const beforeTap = await readLab(page);
      expect(beforeTap.state).toBe('suspended');
      expect(beforeTap.starts).toBe(beforeFreeze);
      expect(beforeTap.dialogShows).toBe(1);
      expect(beforeTap.activity).toEqual([]);
      await unfreeze(page);
      await page.locator(RESTORE).click();
      await expectOneRestore(
        page,
        beforeFreeze,
        'background-resume:clock-stalled',
        true,
        priorRejoins,
      );
      expect(await readState(page, 'playlist.currentQueueItemId')).toBe(playing);
    });
  }
}

for (const paused of [false, true]) {
  test(`picker cancel after an automatic rejoin respects ${paused ? 'Pause' : 'healthy playback'}`, async ({
    page,
  }) => {
    const starts = await openPicker(page);
    await rejoinWhilePickerOpen(page, starts);
    if (paused) {
      await sendTransportCommand(page, 'player:toggle-play');
      await waitForPlaybackProjection(page, 'PAUSED');
      await freeze(page);
    }
    await cancelPicker(page);
    await page.waitForTimeout(OBSERVE_MS);
    const lab = await readLab(page);
    expect(lab.needed).toEqual([]);
    expect(lab.dialogShows).toBe(0);
    expect(lab.rejoins).toEqual(['audio-context-recovered']);
    expect(lab.starts).toBe(starts + 1);
    expect(lab.activity).toEqual(paused ? ['paused'] : []);
    expect(lab.state).toBe('running');
  });
}

test('picker cancellation while hidden leaves the return to the background guard', async ({
  page,
}) => {
  const starts = await openPicker(page);
  await setPageVisibility(page, 'hidden');
  await freeze(page);
  await cancelPicker(page);
  await page.waitForTimeout(DEFAULT_RECOVER_THRESHOLD_MS + AUDIO_CLOCK_SAMPLE_MS);
  expect((await readLab(page)).needed).toEqual([]);
  await setPageVisibility(page, 'visible');
  await expect(page.locator(DIALOG)).toBeVisible();
  await unfreeze(page);
  await page.locator(RESTORE).click();
  await expectOneRestore(page, starts, 'background-resume:clock-stalled', true);
});

test('a healthy picker return preserves the original source', async ({ page }) => {
  const starts = await openPicker(page);
  await cancelPicker(page);
  await page.waitForTimeout(OBSERVE_MS);
  const lab = await readLab(page);
  expect(lab.needed).toEqual([]);
  expect(lab.dialogShows).toBe(0);
  expect(lab.rejoins).toEqual([]);
  expect(lab.starts).toBe(starts);
  expect(countOps(lab.ops, ' suspend:')).toBe(0);
});

for (const recovery of ['tap', 'late resume']) {
  test(`blocked automatic resume during selection recovers once by ${recovery}`, async ({
    page,
  }) => {
    const starts = await openPicker(page);
    await holdResume(page, ['statechange', 'task']);
    await suspendFromPageScript(page);
    await expect.poll(async () => (await readLab(page)).resumeHeld).toBe(1);
    // A timeout may precede the picker return. Both signals belong to one interruption.
    if (recovery === 'tap') await expect(page.locator(DIALOG)).toBeVisible();
    await cancelPicker(page);
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(page.locator(RESTORE)).toHaveText('Restore audio');
    if (recovery === 'tap') await page.locator(RESTORE).click();
    await releaseGates(page);
    await expectOneRestore(
      page,
      starts,
      'background-resume:context-not-running',
      recovery === 'tap',
    );
  });
}

async function sendTransportCommand(page: Page, action: string): Promise<void> {
  await page.evaluate((event) => {
    const bus = (window as unknown as Record<string, unknown>).__MUSIXQUARE_BUS__ as {
      emit: (event: string) => void;
    };
    bus.emit(event);
  }, action);
}

test('a later recovery cannot adopt an unrelated same-track replacement', async ({ page }) => {
  const starts = await openPicker(page);
  await sendTransportCommand(page, 'playback:refresh-current-position');
  await expect.poll(async () => (await readLab(page)).starts).toBe(starts + 1);
  await rejoinWhilePickerOpen(page, starts + 1);
  await freeze(page);
  await cancelPicker(page);
  await page.waitForTimeout(OBSERVE_MS);
  const lab = await readLab(page);
  expect(lab.needed).toEqual([]);
  expect(lab.dialogShows).toBe(0);
  expect(lab.starts).toBe(starts + 2);
  expect(lab.state).toBe('running');
});

for (const action of ['player:toggle-play', 'playlist:next-track']) {
  test(`a picker return after ${action} cannot restore the old output`, async ({ page }) => {
    const starts = await openPicker(page, 2);
    // A transport command from outside the picker supersedes its track.
    await sendTransportCommand(page, action);
    const paused = action === 'player:toggle-play';
    if (paused) await waitForPlaybackProjection(page, 'PAUSED');
    else await expect.poll(async () => (await readLab(page)).starts).toBe(starts + 1);
    await freeze(page);
    await cancelPicker(page);
    await page.waitForTimeout(OBSERVE_MS);
    const lab = await readLab(page);
    expect(lab.needed).toEqual([]);
    expect(lab.dialogShows).toBe(0);
    expect(lab.rejoins).toEqual([]);
    expect(lab.starts).toBe(paused ? starts : starts + 1);
    expect(lab.state).toBe('running');
  });
}

test.describe('the existing Play button on iPad', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
  });

  test('Pause stays paused and Play primes and replaces a disconnected source once', async ({
    page,
  }) => {
    const starts = await openPicker(page);
    await disconnectPlayingSource(page);
    await cancelPicker(page);
    await page.locator('#btn-close-media-popup').click();
    await page.locator('.nav-item[data-tab="play"]').click();
    await page.waitForTimeout(OBSERVE_MS);
    expect((await readLab(page)).starts).toBe(starts);
    await page.evaluate(() => {
      const primer = document.querySelector<HTMLAudioElement>('#silent-trigger')!;
      const play = primer.play.bind(primer);
      primer.play = () => {
        primer.dataset.plays = String(Number(primer.dataset.plays ?? 0) + 1);
        primer.dataset.origin = window.event?.type;
        return play();
      };
    });
    await page.locator('#play-btn').click();
    await waitForPlaybackProjection(page, 'PAUSED');
    await page.waitForTimeout(OBSERVE_MS);
    expect(await page.locator('#silent-trigger').getAttribute('data-plays')).toBeNull();
    await page.locator('#play-btn').click();
    await waitForPlaybackProjection(page, 'PLAYING_AUDIO');
    await page.waitForTimeout(OBSERVE_MS);
    await expect(page.locator('#silent-trigger')).toHaveAttribute('data-plays', '1');
    await expect(page.locator('#silent-trigger')).toHaveAttribute('data-origin', 'click');
    const lab = await readLab(page);
    expect(lab.starts).toBe(starts + 1);
    expect(lab.dialogShows).toBe(0);
    expect(lab.rejoins).toEqual([]);
    expect(lab.activity).toEqual(['paused', 'playing']);
    expect(lab.state).toBe('running');
  });

  test('Play detects a frozen clock even without picker or visibility events', async ({ page }) => {
    await openPlaying(page);
    await page.locator('#play-btn').click();
    await waitForPlaybackProjection(page, 'PAUSED');
    await freeze(page);
    await page.locator('#play-btn').click();
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(page.locator(RESTORE)).toHaveText('Restore audio');
    await unfreeze(page);
    await page.locator(RESTORE).click();
    await expect
      .poll(async () => (await readLab(page)).rejoins)
      .toEqual(['audio-context-recovered']);
    const lab = await readLab(page);
    expect(lab.needed).toEqual(['background-resume:clock-stalled']);
    expect(lab.dialogShows).toBe(1);
  });
});
