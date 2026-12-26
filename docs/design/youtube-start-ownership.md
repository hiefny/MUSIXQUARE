# YouTube Start Ownership

- **Status:** Accepted
- **Decision date:** 2026-11-01
- **Amended:** 2026-11-01 (plan step C2-7, Phase 6 6B-2): every start-ownership reader asks the
  ledger; the composite `isYouTubeZeroStartSyncOwned` and the runtime bridge's two recovery hooks
  are gone, and the resource-ownership guard keeps the readers on the ledger; 2026-11-01 (plan
  step C2-6, Phase 6 6C-1): `iframe.ts`'s state router asks the start owners in one fixed order
  with a decision for every claim kind, and the Standard host's room time reads one merged pending
  start while the pending-start predicate stays the legacy hold's; 2026-11-02 (plan step C2-2,
  Phase 6 6C-2): the unMute guard that asks `isYouTubeStartHardMuteOwned` moves into the iframe
  audio owner (`src/youtube/iframe-audio.ts`), and the runtime bridge no longer carries the PRO
  pause gate; 2026-11-02 (plan step C2-9, Phase 6 6D-1): the guest local recovery is a class of
  its own (`src/youtube/zero-start-recovery.ts`), and `player.ts` still keeps its claim, timer and
  fence; 2026-11-02 (plan step C2-11, Phase 6 6D-2): the host legacy recovery is a stage beside it
  in the same file, and `player.ts` keeps its timer, fence and hand-off, and the replacement
  fallback that restarts it; 2026-11-02 (plan step C2-12, Phase 6 6D-3): the Standard host's local
  start wait is one primitive in `player.ts`, under the legacy rendezvous, whose claim still
  registers only its Stage-2 wait; 2026-11-02 (plan step C2-13, Phase 6 6D-4): the PRO arm's start
  kind is the shared PRO playback union, and the four PRO start tokens stay apart, named and
  pinned ([The PRO start tokens](#the-pro-start-tokens))
- **Applies to:** YouTube start ownership in Standard and PRO rooms: which start owner holds the
  shared iframe, the queries its readers ask, and which owner consumes an iframe state event
  (resource ownership registry
  [RO-02](resource-ownership-registry.md#ro-02-youtube-standard-shared-start); plan steps C2-5,
  Phase 6 6B-1, C2-7, 6B-2, C2-6, 6C-1, C2-2, 6C-2, C2-9, 6D-1, C2-11, 6D-2, C2-12, 6D-3, and
  C2-13, 6D-4)

## Decision

One start ledger composes the YouTube start owners for their readers. Each owner keeps its own
state, timers and lifecycle; the ledger keeps none:

| Module                                 | Sole responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/youtube/start-ownership.ts`       | the start ledger: the claim kinds, each kind's registered live queries, and the derived queries every reader asks                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/youtube/zero-start.ts`            | the zero-start run owner (`YouTubeZeroStartController`), its ownership facades (`isYouTubeZeroStartInFlight`, `isYouTubeZeroStartProtocolActive`) and its snapshot reads (`getYouTubeZeroStartSnapshot`, `getYouTubeZeroStartPendingCanonicalPosition`)                                                                                                                                                                                                                                                        |
| `src/youtube/player.ts`                | the start owners' composition point, which registers every claim and hands each recovery its starts with its fence, timer and claim flags (the host's also with its hand-off to the legacy rendezvous); the owner of the replacement fallback that restarts the host recovery, the legacy two-stage rendezvous with its local start wait on a Standard host (one primitive since 6D-3) and the PRO direct COMMIT's local wait                                                                                  |
| `src/youtube/zero-start-recovery.ts`   | the guest local recovery (`GuestZeroStartRecovery`, since 6D-1, registry RO-33): it takes over a start the run gives up on a Standard guest; and the host legacy recovery (`HostZeroStartRecovery`, since 6D-2, a stage under RO-02): it takes over a start the run gives up on a Standard host, or one the replacement fallback restarts, and hands it to the legacy rendezvous. Both work through the schedule, fence and claim setters `player.ts` hands them; neither sets a timer or reads a run snapshot |
| `src/youtube/iframe.ts`                | the PRO authority arm's instance (`YouTubeAuthorityArmController` from `src/youtube/authority-arm.ts`) and the iframe state router, which asks the start owners whether one consumes a state event ([The iframe state router](#the-iframe-state-router))                                                                                                                                                                                                                                                       |
| `src/youtube/player-runtime-bridge.ts` | the player's hooks for modules that cannot import `player.ts`: the pending auto-sync intent and the legacy rendezvous's Stage-2 query `isYouTubeAutoSyncPending` (since 6C-2 the iframe audio owner `src/youtube/iframe-audio.ts` holds the PRO pause gate); and `isYouTubePlaybackIntended`, whether the host's selected video plays or waits for its start                                                                                                                                                   |

The ledger answers from live queries only. A derived query calls the queries the owners
registered at the moment it is asked, so the answer is the owners' own state at that instant, and
no second copy of that state exists to go stale.

## Claims and live queries

`player.ts` registers each claim once, at module evaluation after every backing binding exists,
through `registerYouTubeStartClaim(kind, queries)`. The queries are positional (a property name
would ship in the eagerly loaded entry chunk):

| Kind                | Queries (position: what it answers)                                                                                                                                                                                                                                                                                                                                                  | Registered                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `standard-run`      | inFlight: `isYouTubeZeroStartInFlight()` (a run whose phase is neither `playing` nor `error`); protocolActive: `isYouTubeZeroStartProtocolActive()` (a run not in `error`, through the timeline calibration after the release); hardMuted: the run's phase is `muting`, `warming` or `settling` (read through `getYouTubeZeroStartSnapshot()`)                                       | yes                                                                                                                 |
| `standard-recovery` | active: the recovery owns the iframe's events; pending: active, or the guest recovery still holds the player state until its release is acknowledged (`player.ts`'s two recovery flags, which the guest local recovery's class sets through the setters `player.ts` hands it, and a host's legacy recovery stage sets the active one through its own, also after a peer replacement) | yes                                                                                                                 |
| `legacy-rendezvous` | stage2Pending: the legacy rendezvous's Stage-2 wait, `player.ts`'s own `'yt-auto-sync'` timer (the timer `isYouTubeAutoSyncPending` answers from)                                                                                                                                                                                                                                    | yes, since 6B-2 (the room-state hold reads it)                                                                      |
| `pro-arm`           | hardMuted: `proYouTubeAuthorityOwnsHardMute()`, the arm's `ownsHardMute()` (`muting`, `warming`, `settling`)                                                                                                                                                                                                                                                                         | yes                                                                                                                 |
| `pro-direct`        | waiting: the PRO direct COMMIT's local wait                                                                                                                                                                                                                                                                                                                                          | no: no derived query reads it, and no public owner covers that wait today (see [Not covered yet](#not-covered-yet)) |

## Derived queries

Each derived query decides every kind, with one of that kind's queries or never. It asks the kinds
in this order; the first claim that holds answers, and a kind decided never, or not registered,
reads nothing:

| Derived query                  | `standard-run` | `standard-recovery` | `legacy-rendezvous` | `pro-arm` | `pro-direct` | Readers                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | -------------- | ------------------- | ------------------- | --------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isYouTubeStartSyncOwned`      | protocolActive | pending             | never               | never     | never        | `src/youtube/sync.ts`: the host heartbeat hold, the guest state actions, transition and rendezvous checks, the manual-offset apply and edit, the Sync `not-ready` answer and an explicit command's cancel; `src/network/sync.ts`, `src/ui/player-controls.ts`, `src/ui/manual-sync-overlay-runtime.ts` (twice), `src/player/background-return-sync.ts`; `player.ts`: the seek's mid-sync check and the late-join bootstrap deferral |
| `isYouTubeStartHardMuteOwned`  | hardMuted      | active              | never               | hardMuted | never        | the iframe audio owner's start hold (`src/youtube/iframe-audio.ts` since 6C-2, asked there at the write): the unMute guard of a `youtube:set-volume` write and of the PRO pause-gate settlement                                                                                                                                                                                                                                     |
| `isYouTubeStartTimelineHeld`   | inFlight       | pending             | never               | never     | never        | `sync.ts`: the small-drift sample, the guest heartbeat and the auxiliary state that holds this speaker's iframe timeline; `player.ts`: whether the host's room plays, asked by a press and for a removed or unavailable video                                                                                                                                                                                                       |
| `isYouTubeStartArmBusy`        | inFlight       | never               | never               | never     | never        | `src/ui/seekbar.ts` (the seek gate) and `iframe.ts`'s UI loop                                                                                                                                                                                                                                                                                                                                                                       |
| `isYouTubeStartRecoveryActive` | never          | active              | never               | never     | never        | `iframe.ts`'s state router (the recovery owns the iframe's events)                                                                                                                                                                                                                                                                                                                                                                  |
| `isYouTubeStartRoomStateHeld`  | protocolActive | never               | stage2Pending       | never     | never        | `iframe.ts`'s auxiliary `YOUTUBE_STATE` hold on a host, and its UI loop's late live check                                                                                                                                                                                                                                                                                                                                           |

The order is the operand order of the composites these queries replace, so every reader calls the
same owner queries in the same order with the same short-circuit: `isYouTubeZeroStartSyncOwned`
asked the run's protocol and then the recovery's pending claim; `player.ts`'s unMute guard asked
the run's hard mute, the recovery's active claim and then the PRO arm; `sync.ts`'s timeline holds
asked the run in flight and then the recovery's pending hook; and `iframe.ts`'s auxiliary state
hold asked the run's protocol and then the legacy rendezvous's Stage-2 query. The arm and recovery
queries read one claim each, as the facade and the bridge hook they replace did.

Since 6B-2 (plan step C2-7) every reader asks one of these queries, 24 reader sites in eight
production modules (since 6C-2 the two unMute guards are one, which the iframe audio owner
`src/youtube/iframe-audio.ts` asks at the write: 23 sites in nine modules), beside other owners
where it needs them, and no statement outside the ledger asks two start claims, with two
exceptions that read a claim's own query:

- the legacy rendezvous's Stage-2 wait, which `sync.ts`'s heartbeat hold, `iframe.ts`'s
  sub-video advance check, `native-control-authority.ts` (`hasProtectedTransitionOwner`) and the
  Pause handler of `src/player/media-session.ts` (beside the bridge's `isYouTubeStartUnderWay`) ask
  through `player-runtime-bridge.ts`'s `isYouTubeAutoSyncPending`. `player.ts` answers it with the
  live query the `legacy-rendezvous` claim registers (`isYouTubeAutoSyncPendingOwned`), so a
  change to that claim moves these four readers too;
- the seek's mid-sync check in `player.ts` (`seekYouTubeFromApp`), which asks
  `isYouTubeStartSyncOwned` and the legacy claim's own `'yt-auto-sync'` timer in one statement,
  beside the host's local start, end hold and manual-offset transaction. It is the one statement
  outside the ledger that the resource-ownership guard allows to ask two start claims.

The composite `isYouTubeZeroStartSyncOwned` and the runtime bridge's two recovery hooks are gone.
Outside `zero-start.ts` only the run claim's registration in `player.ts` reads the run's
ownership facades (`isYouTubeZeroStartInFlight`, `isYouTubeZeroStartProtocolActive`); `player.ts`
also answers the bridge's hook with `isYouTubeZeroStartAwaitingCommit`, which owns nothing
([The loading mark](#the-loading-mark-of-a-silent-start)). `player.ts`
also reads the run's snapshot, eight reads: `getYouTubeZeroStartSnapshot()` for the run's
hard-mute phase (its claim's third query), the 9.0.8 host speaker reference in
`onPlaybackStarted` and its log line, the guest recovery's audible lead and run check (since 6D-1
the fence it hands the recovery's class, which reads no snapshot itself), and the
peer replacement fallback (twice), and `getYouTubeZeroStartPendingCanonicalPosition`, handed to
`local-offset.ts` as the scheduled-start timeline reader. No query asks the run's protocol or the
recovery's pending claim alone, because no reader needs one.

## The iframe state router

Since 6C-1 (plan step C2-6) `iframe.ts`'s state router (`routeYouTubeStartPlayerState`) asks the
start owners, in this order, whether one consumes a state event from the iframe. The first that
answers true consumes it, and the ordinary state path (the playback projection, UI, queue
progression, room broadcast and the native-control observation) does not run:

| Kind                | Decision                                                                                                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pro-arm`           | the arm's own handler (`handlePlayerStateChange` on `iframe.ts`'s instance): every state of its run before its release; the release PLAYING finishes the commit and continues                            |
| `standard-run`      | `handleYouTubeZeroStartPlayerState`: every state of the run before its release; in `starting` a BUFFERING or PAUSED continues, and the release PLAYING continues once                                    |
| `standard-recovery` | `isYouTubeStartRecoveryActive`: a recovery that owns the iframe's events                                                                                                                                 |
| `legacy-rendezvous` | `isStandardHostYouTubeLocalStartPending` (`local-offset.ts`): the legacy rendezvous's local start hold on a Standard host, which may keep the speaker paused while the room plays (not its Stage-2 wait) |
| `pro-direct`        | never: the PRO direct COMMIT's local wait consumes nothing                                                                                                                                               |

The order is the fixed order the dispatch had before 6C-1, with the same short-circuit, so every
owner sees the same events at the same instants. It differs from the ledger's `START_CLAIM_KINDS`
order, the derived queries' operand order, so the router keeps it as a type of its own: no kind
ships, and a claim kind added to the ledger without a decision in the router does not compile.
Each owner is asked through a closure when a state arrives, never read while `iframe.ts` loads.
Where an owner has a state handler (the PRO arm and the run), the router asks the handler itself,
never a ledger claim in its place: the PRO arm's handler cancels a run whose iframe was replaced,
and the run's handler moves its own phase, so both run whatever the claims answer. The recovery
and the legacy hold have no handler, so their decisions are their queries. The stale
reused-feedback check (`isStaleReusedPlayerFeedback`) runs once before the router: it settles a
pending reused iframe's feedback deadline even when an owner consumes the event, and the ordinary
path reads its answer after the router.

The Standard host's room time while one of its start owners holds the speaker comes from one
merged read in `local-offset.ts`, which only `toCanonicalYouTubeTime` asks, after the end hold:
the legacy rendezvous's local start wait (any answer, clamped, so one that is not finite reads
0), else the run's scheduled start (`getYouTubeZeroStartPendingCanonicalPosition`) when finite,
each reader once. Since 6D-3 (plan step C2-12) that local start wait is one primitive in
`player.ts` (`beginStandardHostLocalStart`, retired by `retireStandardHostLocalStart`): it takes
its start instant and held room time, installs its reader before it pauses the speaker, arms its
`'yt-host-local-start'` release once the speaker is positioned, and ends the reader just before
the release plays. It registers no claim query of its own (no derived query reads it); the router
asks the pending-start predicate. The pending-start predicate `isStandardHostYouTubeLocalStartPending` stays the
legacy hold's alone, by design. Its six readers are the router's legacy decision,
`native-control-authority.ts`'s protected-owner check, `player.ts`'s seek mid-sync check and the
host's play/pause toggle (`youtube:toggle-play`), `sync.ts`'s heartbeat state and the
manual-offset runtime. Merged with the run's hold, it would consume BUFFERING and PAUSED in the
run's `starting` phase, the native-control authority would read a real headset Pause during the
run's speaker hold as the App's own output, and the state the host reports to older builds
during that hold could change.

## The PRO start tokens

A PRO start keeps four tokens apart (since 6D-4, plan step C2-13). Each is moved by its own event
and compared only where that event must revoke something, so no event stands in for another:

| Token                                                  | Moved by                                                                                                  | Compared by                                                                                               |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| the preparation generation (`iframe.ts`)               | every prepare of an occurrence; every preparation cancel (a direct COMMIT's, a local pause's, teardown's) | the prepare loop and its arm result; a release's lead samples                                             |
| the COMMIT generation (`player.ts`)                    | every non-idle COMMIT that carries a queue item; teardown                                                 | a waiting COMMIT, prepared or direct; a release's lead samples                                            |
| the local-pause generation (`player.ts`)               | a participant-local PRO pause, and nothing else                                                           | a waiting COMMIT, which then reports itself handled without starting audio (an event record, not a fence) |
| the pause gate's token (`src/youtube/iframe-audio.ts`) | a pause proposal holds it; its own settlement releases it; teardown drops it                              | every App write of the iframe audio; the PRO prepare's desired mute                                       |

The arm keeps two of its own, its run's generation and its detached restore's. The ledger reads
none of these tokens and keeps no epoch over them: the `pro-arm` claim asks the arm's live
`ownsHardMute()`, `pro-direct` stays unregistered, and `iframe.ts`'s arm instance wires no
`onPhaseChange`. Merged with the preparation generation, the local-pause generation would read a
direct COMMIT's own preparation cancel as a local pause and leave that device silent. The arm's
start kind (`YouTubeAuthorityTimingMode`) is the shared PRO playback union by type-only import
(registry [RO-03](resource-ownership-registry.md#ro-03-youtube-arm-protocol-standard-and-pro-copies)).

## Rules

- **Live queries only.** The ledger keeps no answer, flag, phase or snapshot; it subscribes to
  nothing (no `onPhaseChange` or `onBusyChange`, no bus event), emits nothing and imports no
  runtime module. A cached or pushed answer would be a second machine on the owners' state
  (registry rules) and would go stale: the PRO arm's `cancel` drops its run before it calls
  `onPhaseChange('idle')`, and `iframe.ts`'s instance does not wire `onPhaseChange` at all. Read
  live, `ownsHardMute()` already answers false inside the synchronous pause of that cancel.
- **One registrant file.** Only `player.ts` registers claims, one registration per kind. A query
  imported from another module is registered behind a closure: the closure reads that module's
  live binding when called, so `player.ts` still loads where a suite mocks the owner module
  without that query. Registering reads no query; a later registration of a kind replaces it.
- **The owners keep their queries.** `zero-start.ts`'s facades stay the run's public queries and
  are the run claim's live queries (they cannot ask the ledger, whose answer they feed).
  `getYouTubeZeroStartSnapshot()` is unchanged, and the ledger cannot end, clear or replace a run.
- **Readiness events stay at their sources.** `youtube:zero-start-readiness-changed` keeps its 17
  emitters and their instants: the run's phase change synchronously, the recovery's flag change one
  microtask later, and the iframe and retained-controller sources. `youtube:sync-loading` keeps its
  emitters (and since 2026-12-26 the recovery's flag change emits its mark in that microtask). The ledger adds no emitter and no listener, and coalesces nothing.
- **A new start path adds a kind.** It needs the kind in `START_CLAIM_KINDS`, its claim type in
  `YouTubeStartClaims`, a decision (a read or `0`) in every derived query and a decision in
  `iframe.ts`'s state router (whether its owner consumes a state event, or `0`, at its place in
  the router's order); the two modules do not compile until all four exist. Its registration
  lands with the first production reader that reads it.
- **Readers ask the ledger, one start claim per statement.** A reader that needs another
  combination of claims gets a new derived query in the ledger rather than composing two at its
  call site. The resource-ownership guard (CHECK 12) counts, per function, the statements outside
  the ledger that ask two or more start claims (ledger queries, a claim's own public query such
  as `isYouTubeAutoSyncPending` or `proYouTubeAuthorityOwnsHardMute`, a query `player.ts`
  registers, or the `'yt-auto-sync'` timer), and only the seek's mid-sync check has an entry,
  pinned to its two claims (`isYouTubeStartSyncOwned` and the legacy claim). It
  does not see claims combined across statements, through a variable or a local helper: `sync.ts`'s
  small-drift sample asks the timeline hold beside `isCurrentStateAction` and
  `isGuestYouTubeTransitionPending`, which each ask `isYouTubeStartSyncOwned`.
- **The run's facades and snapshot stay with their owners.** No module but `zero-start.ts` and
  the run claim's registration in `player.ts` reads the run's ownership facades, and no module but
  `player.ts` reads the run's snapshot; CHECK 12 keeps both as exact per-file counts (3 and 8),
  so a reader that rebuilt an ownership answer from the snapshot elsewhere fails it.
- **The guard keeps the ledger pure.** CHECK 12 keeps the ledger free of runtime imports, timer
  and scheduling names, module-level state other than its claim kinds (a `const` list of string
  literals) and its claims (an empty `Map`), writes outside function-local bindings, changes to
  its claims outside `registerYouTubeStartClaim` and claim registrations of its own. It lets only
  `player.ts` register claims, each kind once and in a top-level statement, and requires that
  registration for every kind a derived query decides: the ledger fails open (a kind with no
  claim answers false), so a dropped registration would hide that owner from its readers. It
  reads each derived query's decisions from its one list, and fails one it cannot read. It also
  fails a start timer named outside `src/youtube/`.
- **The wire does not change.** No frame, field, value, timing or validator changes
  (`src/network/protocol.ts`), so builds at or above the floor exchange the same frames at the same
  instants.

## The loading mark of a silent start

`youtube:sync-loading` carries one mark per owner, and the play button and the video's shield show
one while any owner has it. Since the owner's decision of 2026-12-26 a Standard device keeps a mark
for as long as its own start is still coming:

- `zero-start` is the run's: while it is in flight and, on a guest whose prepare failed or whose
  wait for the COMMIT ran out, until the room answers (`awaitsCommit`). The COMMIT hands the mark
  to the recovery. An ABORT, a newer PREPARE, a lost host, this device's own pause and leaving
  YouTube retire the run and its mark, and a PLAYING from an ordinary room command ends it too. A
  host answers within its prepare budget (`STANDARD_ZERO_START_PREPARE_BUDGET_MS`), so the wait
  ends there at the latest, on one of the run's own timers.
- `start-recovery` is the recovery's, from `player.ts`'s claim flags: from the hand-over until the
  release is acknowledged (guest) or handed to the legacy rendezvous (host). A recovery that gives
  up ends it before its cleanup.

Such a waiting run owns nothing: its phase stays `error`, the facades and every derived query answer
as before, and ordinary synchronization goes on. Only `isYouTubeStartUnderWay`
(`src/youtube/player-runtime-bridge.ts`) asks it, through the hook `player.ts` answers with
`isYouTubeZeroStartAwaitingCommit`, so a press then means Pause, as while the run is in flight.

No mark covers the 1.5 s in which a host waits for a replaced guest connection before its recovery
starts (row H5), or a guest between the host's ABORT and its next command (row G9).

## Not covered yet

- The host legacy recovery answers through the recovery's active flag; since 6D-2 (plan step
  C2-11) it is a stage of its own beside the guest recovery, not a phase of the run, whose facades
  every reader of the run claim asks. The replacement fallback that restarts it stays in
  `player.ts`, with its own token. The three tokens (the two recoveries' generations and the
  replacement token) stay apart, and the ledger keeps no epoch for a claim transition to move.
  The PRO direct COMMIT's 2 s local wait has no
  public owner, so the `pro-direct` kind holds nothing (C2-13; 6D-4 left it unregistered, since
  no reader asks for it), and the state router decides it never. The PRO arm takes the App's
  desired audio and the pause gate from `src/youtube/iframe-audio.ts` at its prepare and every
  later change by push from `player.ts`; reading them there at its restores instead is not neutral
  (registry [RO-12](resource-ownership-registry.md#ro-12-youtube-iframe-audio-state)), so Phase 6
  keeps the pushes. The host's pending-start predicate (`isStandardHostYouTubeLocalStartPending`,
  `src/youtube/local-offset.ts`) sees only the legacy hold by design, not as a gap (see
  [The iframe state router](#the-iframe-state-router)). The local start wait primitive (since
  6D-3, plan step C2-12) is the Standard host's alone: the PRO direct COMMIT's wait is a promise
  its cancel must resolve, and neither it nor a guest recovery's release supplies a room-time
  reader today, so folding them in would change their room time and controls; the run and the
  PRO arm keep the delay inside their own releases.
- Gaps the start-ownership truth tables pin as today's behaviour (rows marked "Looks like a
  defect") stay as they are; the ledger changes no answer, so it neither opens nor closes them.
  These are the four the owner was asked about on 2026-11-01, as rewritten after the rows were
  rerun with the fake iframe notifying one task later and only on a change, as a real iframe does
  (the 'a' rows):
  - after the host legacy recovery times out, its fence ends with the iframe paused at 0:00 while
    `playback.activity` stays 'playing': the play button, the playlist icon and the tab title show
    the iframe paused, what follows the activity (the OS media controls among them) shows it
    playing, and no notice is shown (rows H4, H4a);
  - when a guest's next-track prepare fails over a playing track, the warm-up error pauses that
    track at once and the projection stays paused until the new track's release about 2.7 s later
    (rows G8pa, G8, G8p and G8a). Closed on the screen by the owner's decision of 2026-12-26: a
    loading mark now covers that time ([The loading mark](#the-loading-mark-of-a-silent-start));
    the projection itself is unchanged;
  - in a PRO room no public owner covers the direct COMMIT's 2 s local wait, and the Sync button
    and the manual-sync panel stay open while a track starts (rows P1 and P4);
  - a host pause broadcasts its formal PAUSED and then the iframe's own PAUSED, on the first pause
    after a load and on a pause after a stall; a pause after a resume sends one (rows H10, H10a
    and H10c).

  The legacy rendezvous's own PLAYING that leaves before Stage 1 arms its hold (rows H9, H3, H5
  and H6) is marked "Fake ordering": only the synchronous fake sends it, so it is not a gap.

- One more gap, found by the 6D recovery rows and recorded only (owner answer, 2026-11-02): in both
  zero-start recoveries the target check runs before the settled check with the same tolerance
  (`YOUTUBE_RECOVERY_SETTLE_EPSILON_SEC`, 0.35 s), so a target the run did not leave resident whose
  settle seek leaves it paused more than 0.35 s from the local zero is never sought again (a
  resident target is). The host legacy recovery waits out its 3 s bridge and times out (its
  `Legacy recovery timed out` log line), its verified cleanup leaving the iframe paused at 0:00
  with no notice, as after rows H4 and H4a. The
  guest local recovery waits out its window (7.7 s for a cohort-excluded guest whose load is
  issued, else 3 s) and gives up with its verified cleanup: the iframe stays paused at the local
  zero with the audio restored, with no notice and no log line. Rows, pinned as today's behaviour
  and not claimed right: `zero-start-recovery.test.ts` "waits out its bridge without seeking again
  when a settle lands a loaded target past the tolerance" (host) and "waits out the window of %s
  without seeking again when a settle lands a loaded target past the tolerance" (guest, two
  cases). Not seen on real YouTube.

- Two readers have no row that tells their query from a near-equivalent one. The calibration
  window rows (`start-ownership-reader-windows.test.ts`: a Standard guest's run is protocol-active
  but no longer in flight) pin the guest heartbeat and auxiliary-state holds, the state-action and
  manual-offset apply checks and the manual-sync panel's availability. The delayed rendezvous
  steps' check (`matchesRendezvousOccurrence` in `sync.ts`) has no calibration-window row (in that
  window its follow-up asks `isYouTubeStartSyncOwned` again through `guestRendezvousSync`, which
  also refuses to begin a rendezvous), but the guest backstop gate rows in
  `sync-integration.test.ts` fail when it asks `isYouTubeStartTimelineHeld` instead. The
  manual-sync panel's Sync press (`manual-sync-overlay-runtime.ts`, the `sync_not_ready` answer)
  passes every row when it asks `isYouTubeStartArmBusy` instead. The small-drift sample's timeline
  hold cannot be told apart either, because the same condition asks
  `isGuestYouTubeTransitionPending`, which asks `isYouTubeStartSyncOwned`. The recovery's
  release-acknowledgement window (pending, not active), where the `isYouTubeStartSyncOwned`
  readers also differ from `isYouTubeStartArmBusy`, has no reader rows of its own. In the same
  window the unMute guards' recovery decision (active, not pending: the recovery does not hold the
  hard mute while it waits for that acknowledgement) is pinned only by `start-ownership.test.ts`;
  no volume row sits in that window.

## Product invariants

- **Host speaker reference (9.0.8):** `onPlaybackStarted` in `player.ts` reads
  `getYouTubeZeroStartSnapshot()?.releaseLeadMs` and subtracts only the release lead from the
  host's offset ([host speaker reference](youtube-host-speaker-reference-2026-10-25.md)). The run,
  and so its snapshot, is alive at that callback exactly as before.
- **Sync right after a zero-start:** `isYouTubeStartSyncOwned` stays true until the timeline
  calibration ends, as `isYouTubeZeroStartSyncOwned` did, so the accepted readiness gap keeps its
  window ([known-accepted #14](../known-accepted.md#14-standard-room-youtube-zero-start-sync-readiness-gap)).
- **PRO start timing:** the ledger reads the PRO arm and never drives it; PREPARE, READY and
  COMMIT timing is unchanged. The state router asks the arm first, as the dispatch did.
- **Running broadcasts:** a live has no length: `readYouTubeLength` in `live-start.ts` answers 0
  for one, because the number the iframe gives stands still while the live plays past it, and
  only an ENDED iframe ends it. The device that starts it takes a position ten seconds (two
  parts of the stream) behind its newest part and the room follows that one position, as with
  any video; a seek to the right end of the bar goes back to the same place. A guest that does
  not hold the room's part yet, or a live that cannot be rewound, keeps its place instead of
  seeking again with every heartbeat. An iframe that rests, or plays an old part from its buffer,
  hears of no new part for a while, so the live's present moves on with the clock from the newest
  part it named. A seek to a present it has not heard of lands early but makes it hear, so a fresh
  start goes there too, never to 0:00, and stays unresolved until the iframe names that part. An
  administrator's right end asks for more than the present their own iframe knows, and the host
  limits it. In a PRO room, a start past everything broadcast so far moves to the live's present.
  A PRO room stores a position, so the present chosen while it rests is as far behind at the next
  PLAY as that rest lasted.
- No audio, UI or wire change.

## Module reason

`docs/design/source-complexity-ratchet.md` asks a new production module for a reason. The ledger
has two: it is a contract shared by multiple production consumers (the start-ownership readers,
24 sites in eight modules since 6B-2, 23 in nine since 6C-2), and it removes a circular
dependency through a narrow, explicit port. The owners compose in `player.ts`, which imports
`iframe.ts` and `sync.ts`, and `guard:import-graph` rejects every cycle, so those two readers
cannot import `player.ts`. The ledger is a leaf with no import that every reader can import and
`player.ts` registers into. It keeps no state and has no lifecycle of its own.

## Verification

- `src/youtube/__tests__/start-ownership.test.ts` drives the ledger through its production exports
  with recorded queries: what each claim position decides in each of the six derived queries, the
  read order and short-circuit under all 256 combinations of the eight queries, reads at the call
  (no registration, event or microtask between two reads), and registration replacement.
- Until 6B-2 removed the composite, a transitional test compared the first two derived queries
  with the composites they replaced at every sample point of real Standard guest and PRO
  participant runs; no sample disagreed.
- The start-ownership truth tables (`youtube-start-ownership-table.test.ts`, Standard, and
  `youtube-start-ownership-table-pro.test.ts`, PRO) and the start goldens
  (`standard-start-wire-golden.test.ts`, `pro-ready-timing-golden.test.ts`) pass unchanged. Since
  6B-2 the tables' sampler reads the ledger's queries, the queries the readers ask, except its
  unMuteHeld column: it keeps its own copy of the hard-mute phase list (only its recovery operand
  reads the ledger), so the volume rows still compare it with the real guard's effect. Only its
  column map changed, never an expected array.
- `start-ownership-reader-windows.test.ts` pins five readers in a Standard guest's calibration
  window (see [Not covered yet](#not-covered-yet)); swapping any of them to the other query fails
  its row, and the rows pass on the tree before 6B as well.
- `youtube-start-state-router.test.ts` records each start owner's answer where `iframe.ts` asks
  it, on the real wiring: a state that a PRO arm warm-up, a Standard host zero-start warm-up, an
  active guest recovery or the host's legacy local start hold consumes reaches no later owner and
  not the ordinary path; with no owner holding, every owner is asked once and the ordinary path
  runs once; and the stale reused-feedback check settles a pending reused iframe's deadline before
  the first owner is asked. `local-offset.test.ts` pins the merged pending-start read (the legacy
  answer first, each reader once, a non-finite zero-start answer falling through) and the
  predicate's legacy-only answer. The rows pass on the tree before 6C-1 as well. Asking the arm
  after the run, asking every owner, running the stale check after the router or dropping the
  legacy decision fails router rows, and a merged predicate fails the merged-read rows and the
  critique's pause-teardown rows (`standard-start-pause-teardown.test.ts`).
- Since 6D-3 the Standard host's local start wait is pinned by fake time and op logs, not by its
  timers' names: `src/youtube/__tests__/player.test.ts` "Standard host own output compensation"
  logs each iframe command with the hold, applied and automatic offsets at that command, the room
  frames and Stage 2 (the hold, its late releases, a newer timeline started inside its pause, seek
  or catch-up seek, and a pause, seek or manual edit that retires it), and
  `host-local-rendezvous.test.ts` drives the real wait into a manual edit through the retire port.
  Both pass on the tree before 6D-3 as well.
- Since 6D-4 `src/youtube/__tests__/pro-start-tokens.test.ts` pins the PRO start tokens on the
  real wiring: it lets a local pause, teardown, a newer prepare or the gate's settlement happen
  while a direct COMMIT waits, and reads the preparation generation, the gate and what the
  waiting COMMIT does (it plays, it is handled without playing, or it is refused). Merging the
  local-pause generation with the COMMIT generation or with the preparation generation, or
  leaving the COMMIT generation unmoved at teardown, fails its rows; they pass on the tree before
  6D-4 as well. `pro-room-playback-timing.test.ts` pins the arm's start kind to the shared union.
- Suites that never load `player.ts` (for example `src/player/__tests__/local-output-realign-cross-flow.test.ts`,
  the Phase 4 D4 harness) register no claim, so every derived query answers false there, as the
  zero-start facades did before 6B; their rows show the chains' behaviour, not the gates'
  composition, which `start-ownership.test.ts`, the truth tables and the reach rows in
  `src/ui/__tests__/player-controls.test.ts` and `src/network/__tests__/sync.test.ts` pin.
- A suite that imports `player.ts` inside its rows reads the ledger's claims only after an earlier
  row has loaded it (the ledger keeps them between rows), so its rows that never import it depend
  on test order. Such a suite loads `player.ts`, or registers stand-in claims, in its shared
  `beforeEach`, as `stale-async-guards.test.ts` and `sync-integration.test.ts` do since 6B, and
  `host-local-rendezvous.test.ts` since 6D-3.
- `guard:import-graph` (the ledger imports nothing), `guard:dead-exports` (no test-only export),
  `node scripts/check-resource-ownership.mts` (the ledger's header claims RO-02, once; since 6B-2
  CHECK 12's facade and snapshot-read counts, its per-statement start-claim count and its ledger
  rules, with their seeded violations in `src/core/__tests__/resource-ownership-guard.test.ts`)
  and the critical coverage profile (`vitest.critical.config.ts` enrols the ledger and
  `zero-start.ts`).
