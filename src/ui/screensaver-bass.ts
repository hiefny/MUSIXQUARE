/**
 * Smooth bass-reactive brightness for the open screensaver.
 *
 * The host owns the audio graph, so it reads the visualizer's analyser here and
 * brightens the screensaver frame with a CSS filter. Nothing crosses the frame
 * boundary: the clock document keeps rendering as before, and the filter is
 * removed whenever there is nothing to react to. YouTube plays in a
 * cross-origin frame the analyser cannot hear, so it never reacts.
 */
import { averageBassLevel, bassBinCount } from '../audio/bass-level.ts';
import { createSpectrumReader } from '../audio/visualizer-analysis.ts';
import { getAnalyser } from '../audio/engine.ts';
import { createBusScope } from '../core/events.ts';
import { isPlaybackModeYouTube, isPlaybackPlaying } from '../player/ownership.ts';

/** Analyser reads per second; the lift itself is eased every frame. */
const SAMPLE_INTERVAL_MS = 1000 / 30;
const SAMPLE_CLOCK_TOLERANCE_MS = 1;
/**
 * Full-scale lift: the glow draws at most brightness(1.16), 9.0.850's peak.
 * WCAG 2.3.1 counts a general flash only where relative luminance changes by
 * 0.1 or more, and a brightness lift of 0.17 or less changes no pixel of a
 * shipped clock background by that much. Every swing of the glow stays within
 * this lift, so none is a flash at any rate and nothing needs to count them.
 * A brighter clock background needs that check again. The attack/release
 * envelope prevents a step change.
 */
const MAX_LIFT = 0.16;
/** Ignore near-silent bands before measuring sustained presence and beat punch. */
const NOISE_FLOOR_LEVEL = 0.08;
/** Convex sustained curve keeps quiet beds low while letting loud drops reach full lift. */
const SUSTAINED_EXPONENT = 2.8;
/** Adaptive floor tracks the song's bass bed slowly upward and drops faster into breaks. */
const BASELINE_RISE_MS = 650;
const BASELINE_FALL_MS = 220;
/** Amplifies bass surges above the moving bed so compressed tracks still breathe per beat. */
const TRANSIENT_GAIN = 4.2;
const ATTACK_MS = 45;
const RELEASE_MS = 220;
/** Below 0.1% brightness the frame is left unfiltered, as without music. */
const REST_LIFT = 0.001 / MAX_LIFT;

export function startScreensaverBassGlow(
  target: HTMLElement,
  motion: MediaQueryList | null | undefined,
): () => void {
  const scope = createBusScope();
  let disposed = false;
  let animationFrame = 0;
  const spectrum = createSpectrumReader(0.3);
  let goal = 0;
  let lift = 0;
  let baseline = 0;
  let nextSample = -Infinity;
  let lastSample: number | null = null;
  let lastFrame: number | null = null;
  let applied = '';

  const canReact = (): boolean =>
    !motion?.matches &&
    !document.hidden &&
    isPlaybackPlaying() &&
    !isPlaybackModeYouTube() &&
    getAnalyser() !== null;

  const write = (value: string): void => {
    if (value === applied) return;
    applied = value;
    target.style.filter = value;
  };

  const sample = (now: number): void => {
    const analyser = getAnalyser();
    if (!analyser) {
      goal = 0;
      baseline = 0;
      lastSample = null;
      return;
    }
    const data = spectrum.read(analyser, now);
    const level =
      averageBassLevel(data, bassBinCount(analyser.context.sampleRate, analyser.fftSize)) / 255;
    const normalized = Math.max(
      0,
      Math.min(1, (level - NOISE_FLOOR_LEVEL) / (1 - NOISE_FLOOR_LEVEL)),
    );
    // Track the song's sustained bass bed separately from fast beat surges:
    // a concave curve like sqrt lifts the quiet floor between beats and flattens
    // real music into a nearly static offset, whereas contrasting surges above a
    // moving bed preserves visible pulse on dense tracks and lower volumes alike.
    const transient = Math.max(0, normalized - baseline);
    const sampleElapsed =
      lastSample === null ? SAMPLE_INTERVAL_MS : Math.min(250, Math.max(0, now - lastSample));
    lastSample = now;
    const baselineTau = normalized > baseline ? BASELINE_RISE_MS : BASELINE_FALL_MS;
    baseline += (normalized - baseline) * (1 - Math.exp(-sampleElapsed / baselineTau));
    const sustained = Math.pow(normalized, SUSTAINED_EXPONENT);
    goal = Math.min(1, sustained + transient * TRANSIENT_GAIN);
  };

  const rest = (): void => {
    goal = 0;
    lift = 0;
    baseline = 0;
    nextSample = -Infinity;
    lastSample = null;
    lastFrame = null;
    spectrum.reset();
    write('');
  };

  const frame = (now: number): void => {
    animationFrame = 0;
    if (disposed) return;
    // Reduced motion turns the reaction off at once rather than easing out.
    if (motion?.matches) {
      rest();
      return;
    }
    const reacting = canReact();
    if (!reacting) {
      goal = 0;
      baseline = 0;
      lastSample = null;
    } else if (now + SAMPLE_CLOCK_TOLERANCE_MS >= nextSample) {
      // Keep the original phase: scheduling from a slightly late rAF would
      // repeatedly skip a frame and turn the intended 30Hz sampling into 20Hz.
      nextSample = Number.isFinite(nextSample)
        ? nextSample +
          Math.max(1, Math.floor((now - nextSample) / SAMPLE_INTERVAL_MS) + 1) * SAMPLE_INTERVAL_MS
        : now + SAMPLE_INTERVAL_MS;
      sample(now);
    }
    const elapsed = lastFrame === null ? 16 : Math.min(100, now - lastFrame);
    lastFrame = now;
    // Fast attack follows a kick; the slower release keeps the lift from flickering.
    const tau = goal > lift ? ATTACK_MS : RELEASE_MS;
    lift += (goal - lift) * (1 - Math.exp(-elapsed / tau));
    if (!reacting && lift < REST_LIFT) {
      rest();
      return;
    }
    write(lift < REST_LIFT ? '' : `brightness(${(1 + MAX_LIFT * lift).toFixed(3)})`);
    animationFrame = requestAnimationFrame(frame);
  };

  const wake = (): void => {
    if (disposed) return;
    if (motion?.matches || document.hidden) {
      if (animationFrame !== 0) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      rest();
      return;
    }
    if (animationFrame !== 0) return;
    if (!canReact() && lift === 0) return;
    animationFrame = requestAnimationFrame(frame);
  };

  scope.on('state:playback.activity', wake);
  scope.on('state:playback.mode', wake);
  scope.on('audio:ready', wake);
  motion?.addEventListener('change', wake);
  document.addEventListener('visibilitychange', wake);
  wake();

  return () => {
    if (disposed) return;
    disposed = true;
    if (animationFrame !== 0) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    scope.dispose();
    motion?.removeEventListener('change', wake);
    document.removeEventListener('visibilitychange', wake);
    write('');
  };
}
