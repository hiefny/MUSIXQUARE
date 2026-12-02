/**
 * MUSIXQUARE — AudioContext Recovery Timing (RO-01)
 *
 * The timing home of the shared AudioContext's output recovery: both owners,
 * the play-request restart (in context.ts until Phase 7 7C-4) and the
 * playback scope in context-recovery.ts (since 7C-2 also the recovery
 * dialog's waits after its tap, which app.ts imported before), import their
 * waits from here, with the prepared-state predicate the two owners share.
 * Since App 9.0.850 it also holds the hidden clock's continuity tolerance
 * (from output-health.ts), the window and rate allowance of a hidden room
 * start's clock check (PRO since 9.0.850, Standard since 9.0.851), and the
 * room output keepalive's level and frequency. Equal values with different
 * jobs keep separate names.
 *
 * A leaf on purpose. Tests replace context.ts with factories that lack these
 * names, so they cannot live there; and audio/constants.ts sits in another
 * eager chunk than context.ts, so importing it there would move every audio
 * constant across the chunks.
 */

/** ensureRunning() and a probe that may resume: how long a native resume() is awaited. */
export const AUDIO_RESUME_DEADLINE_MS = 500;
/** One clock sample of the health probe (it takes two at most). */
export const AUDIO_CLOCK_SAMPLE_MS = 180;
/** Seconds the native clock must advance within one sample to count as running. */
export const AUDIO_CLOCK_MIN_ADVANCE_SECONDS = 0.01;
/** Both owners: how long a caller waits for a native suspend to park the context. */
export const AUDIO_SUSPEND_PREPARE_DEADLINE_MS = 500;
/** How long after that wait a late suspend's statechange still counts. */
export const AUDIO_LATE_SUSPEND_FENCE_MS = 250;
/** Both owners' suspend lease watchdog: the preparation wait plus the late fence. */
export const AUDIO_SUSPEND_WATCHDOG_MS =
  AUDIO_SUSPEND_PREPARE_DEADLINE_MS + AUDIO_LATE_SUSPEND_FENCE_MS;
/** Native suspends one recovery attempt may start before it gives up. */
export const AUDIO_SUSPEND_MAX_ATTEMPTS = 2;
/**
 * Both owners: how long a recovery resume (the gesture's, and the playback
 * scope's automatic one) is awaited before its caller reads not running.
 */
export const AUDIO_RECOVERY_RESUME_DEADLINE_MS = 750;
/** How long undoing a retired suspend is awaited before the binding adopts the parked context. */
export const AUDIO_RETIRED_SUSPEND_CLEANUP_DEADLINE_MS = 500;
/** The recovery dialog after its tap: the wait for the gesture resume before it reads the state. */
export const AUDIO_RECOVERY_GESTURE_WAIT_MS = 1_000;
/**
 * The recovery dialog after its tap: the limit of its wait for the restart's
 * clock requirement, which the owner's promise ends sooner (Phase 7 7B-5),
 * and since App 9.0.42 of its ordinary branch's wait for its own resume
 * still in flight after the 1 s wait, which that resume ends sooner.
 */
export const AUDIO_RECOVERY_CLOCK_REQUIREMENT_WAIT_MS = 5_000;

/**
 * How far the audio clock may fall behind the wall clock while the page is
 * hidden and still count as having kept running: the background output
 * inspection's rejoin test on the visible return (output-health.ts), from the
 * hidden edge or the last hidden start the check below let through, and
 * since App 9.0.850 a room start while the page is hidden
 * (checkForegroundClockBeforeFileStart), over its window.
 */
export const BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS = 0.25;

/**
 * A hidden room start's clock check (App 9.0.850) measures a recent window,
 * not the whole time the screen was off: from the hidden edge, from the last
 * check whose window was at least this long, whatever that check answered,
 * or since App 9.0.851 from the last hidden resume that ended a loss past the
 * check's budget (a call or an alarm ending). A shorter window leaves the
 * point where it was, so a chain of quick starts on a frozen clock cannot
 * slide it forward, and a start after a refusal or such a resume needs a
 * window this long, over which a frozen clock falls a whole second behind.
 * One loss of audio time (a step of the wall clock, a long route change, a
 * call) then stops only the start that saw it and any start less than this
 * after that refusal or that resume. The next start a PRO reconcile or a
 * Standard guest's later ping reply makes goes on; a Standard host's
 * next-track start is one attempt, so after a refusal its room waits for the
 * host's PLAY, while one this long after such a resume goes on.
 */
export const AUDIO_HIDDEN_START_MIN_WINDOW_MS = 1_000;

/**
 * How much more than the continuity tolerance the audio clock may fall behind
 * per second of a hidden room start's window (App 9.0.850): 1 ms a second.
 * Crystal drift between the audio output and the system clock (about 1e-4 at
 * most), a time daemon slewing the wall clock (5e-4 at most) and scattered
 * render underruns add up over a long track or pause; at a tenth of a percent
 * they cannot stop the first start after an hour, while a clock frozen since
 * the window began falls behind a thousand times faster than that.
 */
export const AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE = 1e-3;

/**
 * The room output keepalive (PRO rooms since App 9.0.850, owner decision
 * 2026-12-01; Standard room sessions since App 9.0.851, owner request
 * 2026-12-02): a sine straight into the destination while a room session is
 * active, so the room's output is never exact digital silence between tracks
 * or during a pause. Some output paths treat exact zero samples as silence
 * and stop or idle the real output after a while (for example a Web Audio
 * sink that switches to a fake device), which can also let the platform treat
 * the page as no longer playing.
 *
 * 20 Hz: the threshold of hearing there is about 78.5 dB SPL (ISO 226), and
 * phone speakers and most Bluetooth speakers reproduce little or nothing that
 * low. In-ear earphones do, but even if a full-scale 20 Hz sine reached a
 * pessimistic 130 dB SPL at maximum volume with a bass boost, -80 dBFS is
 * 50 dB SPL, about 28 dB under that threshold. A sine has no DC offset and
 * starts at zero, so it adds no click; a stop at any phase leaves a step of
 * at most its own peak. At a 16-bit output stage that peak is about three
 * steps, so it stays non-zero there too.
 */
export const AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ = 20;
/** The keepalive's peak against full scale: a gain of 1e-4 on its sine. */
export const AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS = -80;

/**
 * Both owners' prepared state: the context is parked (suspended, or WebKit's
 * interrupted), so a trusted gesture may resume it.
 */
export function isAudioContextPrepared(context: AudioContext): boolean {
  const state = String(context.state);
  return state === 'suspended' || state === 'interrupted';
}
