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
/** Ceiling on dark ambient scenes; the attack/release envelope prevents a step change. */
const MAX_LIFT = 0.38;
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
/**
 * WCAG 2.3.1 allows no more than three general flashes in any one second. On
 * every shipped clock background a change of up to 0.15 in brightness stays
 * under the general flash threshold (a 0.1 change in relative luminance over a
 * large enough area), so a flash here is a rise past that size and its fall.
 */
const FLASH_RISE = 0.15 / MAX_LIFT;
const FLASHES_PER_WINDOW = 3;
const FLASH_WINDOW_MS = 1000;
/** A smaller step back does not end a rise, so a brief dip cannot start a new one. */
const RISE_TURN = 0.005 / MAX_LIFT;
/** Below 0.1% brightness the frame is left unfiltered, as without music. */
const REST_LIFT = 0.001 / MAX_LIFT;

/**
 * Holds the eased lift to three flashes in any rolling second. A rise may pass
 * FLASH_RISE only if the third flash before it started rising a second or more
 * before it, and its fall then waits, if need be, until a second after that
 * flash's fall began. Any other rise stops at FLASH_RISE, still a visible
 * pulse, and falls back no further than it rose until the next rise, or for up
 * to a second.
 */
function createFlashGuard(): { limit(next: number, now: number): number; reset(): void } {
  // A rise runs from `trough`, the lowest lift since the lift last stepped
  // back by more than RISE_TURN, to `peak`. It is measured from `riseBase`,
  // the lowest lift since the last flash ended, so rises held back cannot
  // climb past the flash size in steps.
  let fresh = true;
  let trough = 0;
  let troughAt = 0;
  let peak = 0;
  let peakAt = 0;
  let riseBase = 0;
  let flashing = false;
  let holding = false;
  let heldAt = 0;
  // When each of the last three flashes began to rise and to fall; the
  // oldest is at `slot`, and the flash in progress is the slot before it.
  const rises = new Float64Array(FLASHES_PER_WINDOW).fill(-Infinity);
  const falls = new Float64Array(FLASHES_PER_WINDOW).fill(-Infinity);
  let slot = 0;
  const lastSlot = (): number => (slot + FLASHES_PER_WINDOW - 1) % FLASHES_PER_WINDOW;
  // Rises and falls a whole second apart, as at 180 BPM, can measure a hair short of it.
  const windowPassed = (from: number, to: number): boolean =>
    to - from + SAMPLE_CLOCK_TOLERANCE_MS >= FLASH_WINDOW_MS;

  return {
    limit(next, now) {
      // A start or a rest leaves the lift at zero, so the first rise starts here.
      if (fresh) {
        fresh = false;
        troughAt = now;
        peakAt = now;
      }
      if (flashing) {
        // The peak holds until this fall is a second after the third one before it.
        if (next < peak && !windowPassed(falls[lastSlot()], peakAt)) next = peak;
      } else if (next - riseBase > FLASH_RISE) {
        if (windowPassed(rises[slot], troughAt)) {
          rises[slot] = troughAt;
          slot = (slot + 1) % FLASHES_PER_WINDOW;
          flashing = true;
          holding = false;
        } else {
          next = riseBase + FLASH_RISE;
          holding = true;
          heldAt = now;
        }
      } else if (holding && next < riseBase) {
        // A rise held back falls no further than it rose, for up to a second.
        if (now - heldAt < FLASH_WINDOW_MS) next = riseBase;
        else holding = false;
      }
      if (next <= trough || peak - next > RISE_TURN) {
        // A new low or a step back ends the rise; the next one starts here.
        if (flashing) {
          falls[lastSlot()] = peakAt;
          riseBase = next;
          flashing = false;
        }
        trough = next;
        troughAt = now;
        peak = next;
        peakAt = now;
      } else if (next >= peak) {
        peak = next;
        peakAt = now;
      }
      riseBase = Math.min(riseBase, next);
      return next;
    },
    reset() {
      fresh = true;
      trough = 0;
      peak = 0;
      riseBase = 0;
      flashing = false;
      holding = false;
    },
  };
}

export function startScreensaverBassGlow(
  target: HTMLElement,
  motion: MediaQueryList | null | undefined,
): () => void {
  const scope = createBusScope();
  let disposed = false;
  let animationFrame = 0;
  const spectrum = createSpectrumReader(0.3);
  const flashes = createFlashGuard();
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
    flashes.reset();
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
    lift = flashes.limit(lift + (goal - lift) * (1 - Math.exp(-elapsed / tau)), now);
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
