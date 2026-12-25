/**
 * E2E: Audio Effects Tests
 *
 * Tests audio effect controls and guest settings authority:
 * - EQ bands and presets
 * - Reverb controls and presets
 * - Stereo width toggle
 * - Virtual bass toggle
 * - Volume slider
 * - Subwoofer cutoff
 */
import { test, expect, type Page } from '@playwright/test';
import {
  createHostGuestContexts,
  cleanupContexts,
  type HostGuestPair,
} from './helpers/context-factory.ts';
import { connectHostAndGuest } from './helpers/setup-flow.ts';
import {
  clickAndWaitActive,
  navigateToSubtab,
  navigateToTab,
  readState,
  waitForState,
} from './helpers/wait.ts';

let pair: HostGuestPair;

async function openAudioSettings(page: Page): Promise<void> {
  await navigateToTab(page, 'settings');
  const audioTab = page.locator('.subtab-pill[data-subtab="audio"]');
  await expect(audioTab).toBeVisible();
  await navigateToSubtab(page, 'audio');
}

async function selectSubwooferRole(page: Page): Promise<void> {
  await openAudioSettings(page);
  const subwoofer = page.locator('#grid-standard .ch-opt[data-ch="2"]');
  await expect(subwoofer).toBeVisible();
  await clickAndWaitActive(page, '#grid-standard .ch-opt[data-ch="2"]');
  await waitForState(page, 'audio.channelMode', 2);
  await expect(page.locator('#woofer-cutoff-control')).not.toHaveClass(/collapsed/);
}

test.describe('Audio Effects', () => {
  test.beforeEach(async ({ browser }) => {
    pair = await createHostGuestContexts(browser);
  });

  test.afterEach(async () => {
    await cleanupContexts(pair);
  });

  // ── EQ Tests ────────────────────────────────────────────────

  test('keeps accepted reverb values, labels, and reset coherent on host and guest', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await openAudioSettings(pair.hostPage);
    await openAudioSettings(pair.guestPage);

    const edit = async (id: string, value: number) => {
      // This checks UI projection, not transport saturation: each committed
      // setting currently sends a canonical snapshot plus 14 legacy frames.
      // Keep commits below the receiver's existing 20-frames/second budget.
      await pair.hostPage.waitForTimeout(1_000);
      await pair.hostPage.locator(`#${id}`).evaluate((element: HTMLInputElement, next) => {
        element.value = String(next);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    };
    const expectReverb = async (decay: number, predelay: number) => {
      for (const page of [pair.hostPage, pair.guestPage]) {
        await expect.poll(() => readState(page, 'audio.reverbDecay')).toBe(decay);
        await expect.poll(() => readState(page, 'audio.reverbPreDelay')).toBe(predelay);
        await expect(page.locator('#reverb-decay-slider')).toHaveValue(String(decay));
        await expect(page.locator('#reverb-predelay-slider')).toHaveValue(String(predelay));
        await expect(page.locator('#val-rvb-decay')).toHaveText(`${decay.toFixed(1)}s`);
        await expect(page.locator('#val-rvb-predelay')).toHaveText(`${predelay}s`);
      }
    };

    await pair.hostPage.locator('[data-rvb-type="advanced"]').click();
    // The engine, room wire, API, and UI share the same 10-second decay ceiling.
    // Exercise the actual native range inputs so a smaller HTML max cannot hide
    // behind state-only tests or a jsdom fixture with copied attributes.
    await edit('reverb-slider', 25);
    for (const [decay, predelay] of [
      [0.1, 0.8],
      [10, 1],
      [8, 0.3],
    ] as const) {
      await edit('reverb-decay-slider', decay);
      await edit('reverb-predelay-slider', predelay);
      await expectReverb(decay, predelay);
    }

    // A zero mix preserves the detailed parameters; the guest's Off chip must
    // not project preset defaults over the accepted canonical values.
    await edit('reverb-slider', 0);
    await expect.poll(() => readState(pair.guestPage, 'audio.reverbMix')).toBe(0);
    await expect(pair.guestPage.locator('[data-rvb-type="off"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectReverb(8, 0.3);
    await navigateToTab(pair.guestPage, 'playlist');
    await openAudioSettings(pair.guestPage);
    await expectReverb(8, 0.3);

    // Explicit user intent still resets both the audio and its controls.
    await pair.hostPage.locator('[data-rvb-type="off"]').click();
    await expectReverb(5, 0.1);
  });

  test('EQ sliders exist and are adjustable', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    for (let i = 0; i < 5; i++) {
      await expect(pair.hostPage.locator(`#eq-slider-${i}`)).toBeAttached();
    }

    // Dispatch through the DOM because responsive layout may hide the slider.
    const eqSlider0 = pair.hostPage.locator('#eq-slider-0');
    await eqSlider0.evaluate((el: HTMLInputElement) => {
      el.value = '6';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await waitForState(pair.hostPage, 'audio.eqValues', [6, 0, 0, 0, 0]);

    const eqValues = (await readState(pair.hostPage, 'audio.eqValues')) as number[];
    expect(eqValues[0]).toBe(6);
  });

  test('EQ preset "bright" applies correct values', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const brightBtn = pair.hostPage.locator('#grid-eq .ch-opt[data-eq-type="bright"]');
    await expect(brightBtn).toBeVisible();
    await brightBtn.click();

    await waitForState(pair.hostPage, 'audio.eqValues', [0, -2, 0, 4, 6]);
    const eqValues = (await readState(pair.hostPage, 'audio.eqValues')) as number[];
    expect(eqValues).toEqual([0, -2, 0, 4, 6]);
  });

  test('EQ preset "warm" applies correct values', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const warmBtn = pair.hostPage.locator('#grid-eq .ch-opt[data-eq-type="warm"]');
    await expect(warmBtn).toBeVisible();
    await warmBtn.click();

    await waitForState(pair.hostPage, 'audio.eqValues', [5, 3, 0, -2, -3]);
    const eqValues = (await readState(pair.hostPage, 'audio.eqValues')) as number[];
    expect(eqValues).toEqual([5, 3, 0, -2, -3]);
  });

  test('EQ preset "off" resets all bands to 0', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const brightBtn = pair.hostPage.locator('#grid-eq .ch-opt[data-eq-type="bright"]');
    await expect(brightBtn).toBeVisible();
    await brightBtn.click();
    await waitForState(pair.hostPage, 'audio.eqValues', [0, -2, 0, 4, 6]);

    const offBtn = pair.hostPage.locator('#grid-eq .ch-opt[data-eq-type="off"]');
    await expect(offBtn).toBeVisible();
    await offBtn.click();

    await waitForState(pair.hostPage, 'audio.eqValues', [0, 0, 0, 0, 0]);
    const eqValues = (await readState(pair.hostPage, 'audio.eqValues')) as number[];
    expect(eqValues).toEqual([0, 0, 0, 0, 0]);
  });

  test('EQ value display updates with slider', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    // Sliders are rendered only in advanced mode.
    const advBtn = pair.hostPage.locator('#grid-eq .ch-opt[data-eq-type="advanced"]');
    await expect(advBtn).toBeVisible();
    await clickAndWaitActive(pair.hostPage, '#grid-eq .ch-opt[data-eq-type="advanced"]');

    const eqSlider2 = pair.hostPage.locator('#eq-slider-2');
    await expect(eqSlider2).toBeVisible();
    await eqSlider2.fill('-8');
    await eqSlider2.dispatchEvent('input');

    await pair.hostPage.waitForFunction(
      () => document.getElementById('eq-val-2')?.textContent?.includes('-8') ?? false,
    );

    const valText = await pair.hostPage.locator('#eq-val-2').textContent();
    expect(valText).toContain('-8');
  });

  // ── Reverb Tests ──────────────────────────────────────────────

  test('reverb mix slider changes state', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    // The mix slider is rendered only in advanced mode.
    const advBtn = pair.hostPage.locator('#grid-reverb .ch-opt[data-rvb-type="advanced"]');
    await expect(advBtn).toBeVisible();
    await clickAndWaitActive(pair.hostPage, '#grid-reverb .ch-opt[data-rvb-type="advanced"]');

    const reverbSlider = pair.hostPage.locator('#reverb-slider');
    await expect(reverbSlider).toBeVisible();
    await reverbSlider.fill('50');
    await reverbSlider.dispatchEvent('change');

    await waitForState(pair.hostPage, 'audio.reverbMix', 0.5);
    const reverbMix = (await readState(pair.hostPage, 'audio.reverbMix')) as number;
    expect(reverbMix).toBeCloseTo(0.5, 1);
  });

  test('reverb preset "studio" applies settings', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const studioBtn = pair.hostPage.locator('#grid-reverb .ch-opt[data-rvb-type="studio"]');
    await expect(studioBtn).toBeVisible();
    await studioBtn.click();

    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (get('audio.reverbMix') as number) > 0;
      },
      undefined,
      { timeout: 5_000 },
    );

    const reverbMix = (await readState(pair.hostPage, 'audio.reverbMix')) as number;
    expect(reverbMix).toBeGreaterThan(0);
  });

  test('reverb preset "off" resets mix to 0', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const studioBtn = pair.hostPage.locator('#grid-reverb .ch-opt[data-rvb-type="studio"]');
    await expect(studioBtn).toBeVisible();
    await studioBtn.click();
    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (get('audio.reverbMix') as number) > 0;
      },
      undefined,
      { timeout: 5_000 },
    );

    const offBtn = pair.hostPage.locator('#grid-reverb .ch-opt[data-rvb-type="off"]');
    await expect(offBtn).toBeVisible();
    await offBtn.click();

    await waitForState(pair.hostPage, 'audio.reverbMix', 0);
    const reverbMix = (await readState(pair.hostPage, 'audio.reverbMix')) as number;
    expect(reverbMix).toBe(0);
  });

  test('reverb decay slider adjusts decay time', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const advBtn = pair.hostPage.locator('#grid-reverb .ch-opt[data-rvb-type="advanced"]');
    await expect(advBtn).toBeVisible();
    await clickAndWaitActive(pair.hostPage, '#grid-reverb .ch-opt[data-rvb-type="advanced"]');

    const decaySlider = pair.hostPage.locator('#reverb-decay-slider');
    await expect(decaySlider).toBeVisible();
    await expect(decaySlider).toHaveAttribute('max', '10.0');
    const maxDecay = Number(await decaySlider.getAttribute('max'));
    await decaySlider.fill(String(maxDecay));
    await decaySlider.dispatchEvent('change');

    await waitForState(pair.hostPage, 'audio.reverbDecay', maxDecay);
    const decay = (await readState(pair.hostPage, 'audio.reverbDecay')) as number;
    expect(decay).toBe(maxDecay);
  });

  // ── Stereo Width Tests ──────────────────────────────────────

  test('stereo width toggle changes state', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const initialWidth = (await readState(pair.hostPage, 'audio.stereoWidth')) as number;

    const onBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="surround"]',
    );
    await expect(onBtn).toBeVisible();
    await onBtn.click();

    await pair.hostPage.waitForFunction(
      (initial) => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (get('audio.stereoWidth') as number) !== initial;
      },
      initialWidth,
      { timeout: 5_000 },
    );

    const newWidth = (await readState(pair.hostPage, 'audio.stereoWidth')) as number;
    expect(newWidth).not.toBe(initialWidth);
    expect(newWidth).toBeGreaterThan(1);
  });

  test('stereo width off resets to 1.0', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const onBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="surround"]',
    );
    await expect(onBtn).toBeVisible();
    await onBtn.click();
    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (get('audio.stereoWidth') as number) > 1;
      },
      undefined,
      { timeout: 5_000 },
    );

    const offBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="off"]',
    );
    await expect(offBtn).toBeVisible();
    await offBtn.click();

    await waitForState(pair.hostPage, 'audio.stereoWidth', 1);
    const width = (await readState(pair.hostPage, 'audio.stereoWidth')) as number;
    expect(width).toBe(1);
  });

  // ── Virtual Bass Tests ──────────────────────────────────────

  test('virtual bass toggle enables enhancement', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const onBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="bass"]',
    );
    await expect(onBtn).toBeVisible();
    await onBtn.click();

    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (get('audio.virtualBass') as number) > 0;
      },
      undefined,
      { timeout: 5_000 },
    );

    const vbass = (await readState(pair.hostPage, 'audio.virtualBass')) as number;
    expect(vbass).toBeGreaterThan(0);
  });

  test('virtual effects toggle independently and the off action resets all effects', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    await openAudioSettings(pair.hostPage);

    const onBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="bass"]',
    );
    await expect(onBtn).toBeVisible();
    await onBtn.click();
    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (get('audio.virtualBass') as number) > 0;
      },
      undefined,
      { timeout: 5_000 },
    );

    const trebleBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="treble"]',
    );
    const surroundBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="surround"]',
    );
    const offBtn = pair.hostPage.locator(
      '#grid-virtual-effects .ch-opt[data-virtual-effect="off"]',
    );

    await trebleBtn.click();
    await surroundBtn.click();
    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return Boolean(get('audio.exciter')) && (get('audio.stereoWidth') as number) > 1;
      },
      undefined,
      { timeout: 5_000 },
    );

    await expect(onBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(trebleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(surroundBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(offBtn).toHaveAttribute('aria-pressed', 'false');

    await onBtn.click();
    await waitForState(pair.hostPage, 'audio.virtualBass', 0);
    await expect(onBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(trebleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(surroundBtn).toHaveAttribute('aria-pressed', 'true');

    await offBtn.click();
    await pair.hostPage.waitForFunction(
      () => {
        const get = (window as unknown as Record<string, unknown>).__MUSIXQUARE_GET_STATE__ as
          ((p: string) => unknown) | undefined;
        if (!get) return false;
        return (
          (get('audio.virtualBass') as number) === 0 &&
          !get('audio.exciter') &&
          (get('audio.stereoWidth') as number) === 1
        );
      },
      undefined,
      { timeout: 5_000 },
    );
    await expect(onBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(trebleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(surroundBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(offBtn).toHaveAttribute('aria-pressed', 'true');
  });

  // ── Volume Tests ──────────────────────────────────────────────

  test('locked guest volume explains pointer and keyboard attempts and unlocks with settings sync off', async () => {
    await pair.guestPage.addInitScript(() => localStorage.setItem('musixquare-lang', 'en'));
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await waitForState(pair.guestPage, 'audio.settingsSyncEnabled', true);
    await waitForState(pair.guestPage, 'audio.masterVolume', 1);

    const volumeGroup = pair.guestPage.locator('#volume-control-group');
    const volumeSlider = pair.guestPage.locator('#volume-slider');
    const muteButton = pair.guestPage.locator('#vol-icon-btn');
    const toast = pair.guestPage.locator('#toast');
    const denial = 'Settings sync is on\nFor this device only, turn it off in Settings';
    // The hint and description name the lock in one phrase; the tap keeps the toast.
    const lockReason = 'Turn off settings sync to change only this device';
    await expect(volumeGroup).toBeVisible();
    await expect(volumeGroup).toHaveAttribute('tabindex', '0');
    // The group keeps its name; the lock reason is its hint and description.
    await expect(volumeGroup).toHaveAccessibleName('Volume');
    await expect(volumeGroup).toHaveAccessibleDescription(lockReason);
    await expect(volumeGroup).toHaveAttribute('aria-disabled', 'true');
    await expect(volumeSlider).toBeDisabled();
    await expect(muteButton).toBeDisabled();
    // It looks as unavailable as the seek bar without media; the group keeps
    // full strength for its focus ring and shows why a press does nothing.
    const seekSlider = pair.guestPage.locator('#seek-slider');
    await expect(seekSlider).toHaveAttribute('aria-disabled', 'true');
    await expect(seekSlider).toHaveCSS('opacity', '0.38');
    await expect(volumeSlider).toHaveCSS('opacity', '0.38');
    await expect(muteButton).toHaveCSS('opacity', '0.38');
    await expect(volumeGroup).toHaveCSS('opacity', '1');
    await expect(volumeGroup).toHaveCSS('cursor', 'not-allowed');

    async function expectLockedFeedback(attempt: () => Promise<void>): Promise<void> {
      // A new visible toast must follow each attempt, not survive from the last one.
      await expect(toast).not.toHaveClass(/\bshow\b/);
      await attempt();
      await expect(toast).toHaveClass(/\bshow\b/);
      await expect(pair.guestPage.locator('#toast-msg')).toHaveText(denial, { useInnerText: true });
      expect(await readState(pair.guestPage, 'audio.masterVolume')).toBe(1);
      await expect(volumeSlider).toHaveValue('100');
    }

    for (const control of [volumeSlider, muteButton]) {
      await expectLockedFeedback(async () => {
        const bounds = await control.boundingBox();
        if (!bounds) throw new Error('The locked volume control must have a pointer target');
        // Native disabled controls cannot use locator.click(). Hit their real
        // coordinates so the browser must route through the wrapper's CSS.
        await pair.guestPage.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      });
    }

    await volumeGroup.focus();
    await pair.guestPage.keyboard.press('Shift+Tab');
    await expect(volumeGroup).not.toBeFocused();
    await pair.guestPage.keyboard.press('Tab');
    await expect(volumeGroup).toBeFocused();
    await expectLockedFeedback(() => pair.guestPage.keyboard.press('Enter'));

    await navigateToTab(pair.guestPage, 'settings');
    await navigateToSubtab(pair.guestPage, 'general');
    await pair.guestPage.locator('#grid-settings-sync [data-settings-sync="off"]').click();
    await waitForState(pair.guestPage, 'audio.settingsSyncEnabled', false);
    await navigateToTab(pair.guestPage, 'play');
    await expect(volumeGroup).not.toHaveAttribute('tabindex', '0');
    await expect(volumeGroup).not.toHaveAttribute('title');
    await expect(volumeSlider).toBeEnabled();
    await expect(muteButton).toBeEnabled();
    await expect(volumeSlider).toHaveCSS('opacity', '1');
    await expect(muteButton).toHaveCSS('opacity', '1');
    await expect(volumeGroup).not.toHaveCSS('cursor', 'not-allowed');

    const bounds = await volumeSlider.boundingBox();
    if (!bounds) throw new Error('The unlocked volume slider must have a pointer target');
    await volumeSlider.click({ position: { x: bounds.width / 2, y: bounds.height / 2 } });
    await expect.poll(() => readState(pair.guestPage, 'audio.masterVolume')).toBeCloseTo(0.5, 1);
    await muteButton.click();
    await waitForState(pair.guestPage, 'audio.masterVolume', 0);
    expect(await readState(pair.hostPage, 'audio.masterVolume')).toBe(1);
    await expect(pair.guestPage.locator('#toast-msg')).not.toHaveText(denial, {
      useInnerText: true,
    });
  });

  test('volume slider changes master volume', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    const volumeSlider = pair.hostPage.locator('#volume-slider');
    await expect(volumeSlider).toBeVisible();
    await volumeSlider.fill('50');
    await volumeSlider.dispatchEvent('input');

    await waitForState(pair.hostPage, 'audio.masterVolume', 0.5);
    const volume = (await readState(pair.hostPage, 'audio.masterVolume')) as number;
    expect(volume).toBeCloseTo(0.5, 1);
  });

  test('volume slider at 0 mutes', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    const volumeSlider = pair.hostPage.locator('#volume-slider');
    await expect(volumeSlider).toBeVisible();
    await volumeSlider.fill('0');
    await volumeSlider.dispatchEvent('input');

    await waitForState(pair.hostPage, 'audio.masterVolume', 0);
    const volume = (await readState(pair.hostPage, 'audio.masterVolume')) as number;
    expect(volume).toBe(0);
  });

  test('volume slider at 100 is full volume', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);

    const volumeSlider = pair.hostPage.locator('#volume-slider');
    await expect(volumeSlider).toBeVisible();
    await volumeSlider.fill('100');
    await volumeSlider.dispatchEvent('input');

    await waitForState(pair.hostPage, 'audio.masterVolume', 1);
    const volume = (await readState(pair.hostPage, 'audio.masterVolume')) as number;
    expect(volume).toBe(1);
  });

  // ── Subwoofer Cutoff Tests ──────────────────────────────────

  test('subwoofer cutoff slider visible in sub mode', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await selectSubwooferRole(pair.hostPage);

    const cutoffSlider = pair.hostPage.locator('#cutoff-slider');
    await expect(cutoffSlider).toBeVisible();
  });

  test('subwoofer cutoff changes subFreq state', async () => {
    await connectHostAndGuest(pair.hostPage, pair.guestPage);
    await selectSubwooferRole(pair.hostPage);

    const cutoffSlider = pair.hostPage.locator('#cutoff-slider');
    await expect(cutoffSlider).toBeVisible();
    await cutoffSlider.fill('200');
    await cutoffSlider.dispatchEvent('change');

    await waitForState(pair.hostPage, 'audio.subFreq', 200);
    const subFreq = (await readState(pair.hostPage, 'audio.subFreq')) as number;
    expect(subFreq).toBe(200);
  });
});
