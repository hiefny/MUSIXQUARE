/**
 * The YouTube start ledger: which start owner holds the shared iframe now.
 *
 * Resource owner: RO-02
 *
 * Each start owner keeps its own state and registers live queries over it,
 * one claim per kind (registerYouTubeStartClaim, from player.ts, the start
 * owners' composition point). A derived query calls those queries when it is
 * asked and keeps nothing: no answer, flag, phase or snapshot, no
 * subscription and no event. The owner's state therefore has one machine,
 * its owner, and the ledger is the one place that composes the owners for
 * their readers (docs/design/youtube-start-ownership.md).
 *
 * The claim kinds, in the order every derived query asks them:
 * - 'standard-run': the zero-start run (zero-start.ts): in flight, protocol
 *   active, and hard-muted (muting, warming or settling);
 * - 'standard-recovery': the recovery that takes over a start the run gave up
 *   (player.ts's two flags): the guest local recovery or, on a host, the
 *   legacy recovery (both zero-start-recovery.ts), also after a peer
 *   replacement. Active while it owns the iframe's events;
 *   pending while active or, for the guest recovery, until its release is
 *   acknowledged;
 * - 'legacy-rendezvous': the legacy two-stage rendezvous's Stage-2 wait
 *   (player.ts's 'yt-auto-sync' timer). Its local start wait on a Standard
 *   host (one primitive in player.ts since Phase 6 6D-3,
 *   beginStandardHostLocalStart) registers no query: no derived query reads
 *   it, and iframe.ts's state router asks local-offset.ts's pending-start
 *   predicate instead;
 * - 'pro-arm': the coordinator-free PRO arm (authority-arm.ts, through its
 *   iframe.ts instance): hard-muted;
 * - 'pro-direct': the PRO direct COMMIT's local wait (player.ts).
 * A kind that no derived query reads yet registers nothing. Each derived
 * query decides every kind, with one of its queries or never (0): adding a
 * kind without its claim type, or without a decision in every derived query
 * and in iframe.ts's state router, does not compile. Every start-ownership
 * reader asks a derived query, except the legacy rendezvous's Stage-2 wait:
 * sync.ts's heartbeat hold, iframe.ts's sub-video advance check,
 * native-control-authority.ts and media-session.ts's Pause handler ask it
 * through player-runtime-bridge.ts's isYouTubeAutoSyncPending, the live query
 * the 'legacy-rendezvous' claim registers, so a change to that claim moves
 * them too. Outside this module a statement asks at most one start claim (the
 * resource-ownership guard's CHECK 12 counts the exceptions).
 */

/** A start owner's answer, read when a derived query is asked. */
type LiveQuery = () => boolean;

const START_CLAIM_KINDS = [
  'standard-run',
  'standard-recovery',
  'legacy-rendezvous',
  'pro-arm',
  'pro-direct',
] as const;

/**
 * A start claim kind. iframe.ts's state router decides each one, so a kind
 * added here does not compile until the router decides it too.
 */
export type YouTubeStartClaimKind = (typeof START_CLAIM_KINDS)[number];

/**
 * Each kind's live queries, by position: a property name would ship in the
 * eagerly loaded entry chunk.
 */
interface YouTubeStartClaims {
  'standard-run': readonly [inFlight: LiveQuery, protocolActive: LiveQuery, hardMuted: LiveQuery];
  'standard-recovery': readonly [active: LiveQuery, pending: LiveQuery];
  'legacy-rendezvous': readonly [stage2Pending: LiveQuery];
  'pro-arm': readonly [hardMuted: LiveQuery];
  'pro-direct': readonly [waiting: LiveQuery];
}

/**
 * A derived query's decisions: for each kind, in START_CLAIM_KINDS order, the
 * read of that kind's claim that decides it, or 0 for never.
 */
type Decisions<Kinds extends readonly YouTubeStartClaimKind[]> = {
  readonly [I in keyof Kinds]: Kinds[I] extends YouTubeStartClaimKind
    ? ((claim: YouTubeStartClaims[Kinds[I]]) => boolean) | 0
    : never;
};

type Decision = Decisions<typeof START_CLAIM_KINDS>;

const claims = new Map<YouTubeStartClaimKind, readonly LiveQuery[]>();

/**
 * Register a start owner's live queries for its kind; a later registration of
 * the same kind replaces it. Registering reads no query.
 */
export function registerYouTubeStartClaim<Kind extends YouTubeStartClaimKind>(
  kind: Kind,
  queries: YouTubeStartClaims[Kind],
): void {
  claims.set(kind, queries);
}

/**
 * Ask the kinds in order; the first claim that holds answers. A kind decided
 * never (0), or not registered, reads nothing.
 */
function holds(decision: Decision): boolean {
  return START_CLAIM_KINDS.some((kind, index) => {
    const decide = decision[index];
    const claim = claims.get(kind);
    return decide && claim && decide(claim as never);
  });
}

/**
 * Whether a start owner holds this speaker's start, so ordinary
 * synchronization must leave the iframe alone: the zero-start protocol is
 * active (through the timeline calibration after the release), or a recovery
 * still holds its claim (a failed prepare leaves the protocol in 'error', but
 * its bounded recovery can still own a muted, delayed release).
 * Decides the run by protocolActive and the recovery by pending; never the
 * legacy rendezvous, the PRO arm or the PRO direct wait.
 */
export function isYouTubeStartSyncOwned(): boolean {
  return holds([([, protocolActive]) => protocolActive(), ([, pending]) => pending(), 0, 0, 0]);
}

/**
 * Whether a start owner deliberately holds the iframe's hard mute, so an
 * ordinary volume or pause-gate change must not unmute it: a zero-start run
 * in muting, warming or settling, an active recovery, or the PRO arm.
 * Decides the run by hardMuted, the recovery by active and the PRO arm by
 * hardMuted; never the legacy rendezvous or the PRO direct wait.
 */
export function isYouTubeStartHardMuteOwned(): boolean {
  return holds([
    ([, , hardMuted]) => hardMuted(),
    ([active]) => active(),
    0,
    ([hardMuted]) => hardMuted(),
    0,
  ]);
}

/**
 * Whether a start owner holds this speaker's iframe timeline, so an ordinary
 * heartbeat, auxiliary room state or small-drift sample must not move it: the
 * zero-start run is in flight, or a recovery still holds its claim.
 * Decides the run by inFlight and the recovery by pending; never the legacy
 * rendezvous, the PRO arm or the PRO direct wait.
 */
export function isYouTubeStartTimelineHeld(): boolean {
  return holds([([inFlight]) => inFlight(), ([, pending]) => pending(), 0, 0, 0]);
}

/**
 * Whether the zero-start run's arm holds the iframe (preparing, armed,
 * scheduled or starting), so the seek bar and the UI loop leave it alone. The
 * release PLAYING ends it while the protocol stays active for the timeline
 * calibration.
 * Decides the run by inFlight; never the other kinds.
 */
export function isYouTubeStartArmBusy(): boolean {
  return holds([([inFlight]) => inFlight(), 0, 0, 0, 0]);
}

/**
 * Whether a recovery owns the iframe's state events now, so the ordinary
 * dispatch must not project them.
 * Decides the recovery by active; never the other kinds.
 */
export function isYouTubeStartRecoveryActive(): boolean {
  return holds([0, ([active]) => active(), 0, 0, 0]);
}

/**
 * Whether a start owner holds the room's playback state, so a host does not
 * broadcast an auxiliary YOUTUBE_STATE for a transient iframe state: the
 * zero-start protocol is active, or the legacy rendezvous waits for Stage 2.
 * Decides the run by protocolActive and the legacy rendezvous by
 * stage2Pending; never the recovery, the PRO arm or the PRO direct wait.
 */
export function isYouTubeStartRoomStateHeld(): boolean {
  return holds([
    ([, protocolActive]) => protocolActive(),
    0,
    ([stage2Pending]) => stage2Pending(),
    0,
    0,
  ]);
}
