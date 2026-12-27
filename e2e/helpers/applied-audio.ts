/**
 * Reads what the app's audio graph really applies, so a test can tell a
 * setting that reached the sound from one that only reached the store.
 *
 * An init script records the native nodes and their connections. The app
 * builds one graph (src/audio/engine.ts): the tone merger feeds the low pass,
 * the five EQ bands, the reverb and the master gain, which alone feeds both an
 * analyser and the speakers.
 */
import { expect, type Page } from '@playwright/test';
import { navigateToSubtab, navigateToTab } from './wait.ts';

interface AppliedAudio {
  /** Master gain, 0 to 1. */
  volume: number;
  /** The five EQ bands in dB. */
  eq: number[];
  /** Gain of the reverb's wet path: sin(mix * 90 degrees). */
  reverb: number;
  /** The source channels (0 left, 1 right) that each speaker plays. */
  speakers: ReadonlyArray<readonly number[]>;
  /** Whether the woofer's low pass is in effect. */
  lowPass: boolean;
}

interface Edge {
  from: AudioNode;
  to: AudioNode | AudioParam;
  output: number;
  input: number;
}

type ProbeWindow = Window & { __audioEdges: Edge[] };

/** Install before the page opens the app. */
export async function recordAudioGraph(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const edges: Edge[] = [];
    (window as unknown as ProbeWindow).__audioEdges = edges;
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    const disconnect = AudioNode.prototype.disconnect as (...args: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const result = connect.apply(this, args);
      const [to, output = 0, input = 0] = args as [AudioNode, number?, number?];
      edges.push({ from: this, to, output, input });
      return result;
    } as typeof AudioNode.prototype.connect;
    AudioNode.prototype.disconnect = function (this: AudioNode, ...args: unknown[]) {
      disconnect.apply(this, args);
      const target = args[0] instanceof AudioNode ? args[0] : null;
      for (let index = edges.length - 1; index >= 0; index -= 1) {
        const edge = edges[index]!;
        if (edge.from === this && (target === null || edge.to === target)) edges.splice(index, 1);
      }
    } as typeof AudioNode.prototype.disconnect;
  });
}

/** The values the native nodes have now, or null before the graph exists. */
export async function readAppliedAudio(page: Page): Promise<AppliedAudio | null> {
  return page.evaluate(() => {
    const edges = (window as unknown as ProbeWindow).__audioEdges;
    const next = (node: AudioNode) => edges.filter((edge) => edge.from === node);
    const master = edges.find(
      ({ from, to }) =>
        from instanceof GainNode &&
        to instanceof AnalyserNode &&
        next(from).some((edge) => edge.to instanceof AudioDestinationNode),
    )?.from as GainNode | undefined;
    const tone = edges.find(
      ({ from, to }) => from instanceof ChannelMergerNode && to instanceof BiquadFilterNode,
    );
    if (!master || !tone) return null;

    const lowPass = tone.to as BiquadFilterNode;
    const eq: number[] = [];
    let node: AudioNode = lowPass;
    for (;;) {
      const band = next(node).find(
        ({ to }) => to instanceof BiquadFilterNode && to.type === 'peaking',
      )?.to as BiquadFilterNode | undefined;
      if (!band) break;
      eq.push(band.gain.value);
      node = band;
    }

    let wet = edges.find(({ from }) => from instanceof ConvolverNode)?.from;
    while (wet && !(wet instanceof GainNode)) wet = next(wet)[0]?.to as AudioNode | undefined;

    // Both channels reach both speakers, each behind its own gain. A path that
    // the speaker role keeps closed is not heard.
    const speakers = [0, 1].map((speaker) =>
      edges
        .filter(({ to, input }) => to === tone.from && input === speaker)
        .filter(({ from }) => (from as GainNode).gain.value > 0.001)
        .map((gain) => edges.find(({ to }) => to === gain.from)?.output ?? -1)
        .sort(),
    );
    return {
      volume: master.gain.value,
      eq,
      reverb: wet?.gain.value ?? 0,
      speakers,
      lowPass: lowPass.frequency.value < 1_000,
    };
  });
}

/** Wait until the sound itself has the expected values. */
export async function expectAppliedAudio(
  page: Page,
  expected: Partial<AppliedAudio>,
): Promise<void> {
  const rounded = (value: number) => Math.round(value * 1_000) / 1_000 + 0;
  await expect
    .poll(async () => {
      const applied = await readAppliedAudio(page);
      return (
        applied && {
          ...applied,
          volume: rounded(applied.volume),
          eq: applied.eq.map(rounded),
          reverb: rounded(applied.reverb),
        }
      );
    })
    .toMatchObject(expected);
}

/** Open Settings > Audio with every slider of the reverb and the EQ on screen. */
export async function openAudioSliders(page: Page): Promise<void> {
  await navigateToTab(page, 'settings');
  await navigateToSubtab(page, 'audio');
  await page.locator('#grid-reverb [data-rvb-type="advanced"]').click();
  await page.locator('#grid-eq [data-eq-type="advanced"]').click();
}

/** Move a slider that is on screen and let it go at `value`. */
export async function moveSlider(page: Page, selector: string, value: number): Promise<void> {
  const slider = page.locator(selector);
  await expect(slider).toBeVisible();
  await slider.fill(String(value));
}

/**
 * Drag sliders faster than a person could: every step fires `input` on each
 * named slider at once, and the last one also lets them go.
 */
export async function flingSliders(
  page: Page,
  steps: ReadonlyArray<Readonly<Record<string, number>>>,
): Promise<void> {
  await page.evaluate((moves) => {
    for (const [index, step] of moves.entries()) {
      for (const [id, value] of Object.entries(step)) {
        const slider = document.getElementById(id) as HTMLInputElement;
        slider.value = String(value);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        if (index === moves.length - 1) {
          slider.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }
  }, steps);
}

/** The five EQ sliders of one flingSliders step. */
export function eqStep(bands: readonly number[]): Record<string, number> {
  return Object.fromEntries(bands.map((value, band) => [`eq-slider-${band}`, value]));
}

/** Choose this device's speaker role in the open audio settings. */
export async function chooseChannel(page: Page, mode: number): Promise<void> {
  await page.locator(`#grid-standard .ch-opt[data-ch="${mode}"]`).click();
}
