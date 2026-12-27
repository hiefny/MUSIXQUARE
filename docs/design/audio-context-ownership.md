# AudioContext Ownership

- **Status:** Accepted (Phase 7 7C, 2026-11-10). Proposed in Phase 7 T1 (2026-11-02) and amended
  with each Phase 7 increment that moved an owner or changed a rule below, and for App 9.0.850
  (Decision 10, owner decision 2026-12-01) and App 9.0.851 (Decision 10, owner request
  2026-12-02).
- **Applies to:** the app's one AudioContext: its native running or suspended state, its suspend
  leases, its `statechange` listeners and the one-shot foreground clock-health incident (resource
  ownership registry [RO-01](resource-ownership-registry.md#ro-01-audiocontext-running-state);
  structural plan C1, Phase 7 trains 7A, 7B and 7C).
- **Related:** [Resource ownership registry](resource-ownership-registry.md) (RO-01, RO-36, RO-44,
  RO-51), [Playback concurrency invariants](playback-concurrency-invariants.md),
  [Source complexity safety limits](source-complexity-ratchet.md), QA025 and QA026 in
  [QA domains](../qa-domains.md).

## Context

The app creates one AudioContext (`getAudioContext` in `src/audio/context.ts`). On iOS WebKit it
can report `running` while its clock is frozen, or stay suspended after a call, a lock or a route
change, and only a trusted user gesture may resume it. Two flows recover it, two machines until
Phase 7 7C-5 gave their attempts one type (`RecoveryAttempt`, told apart by its scope), both in
the one owner:

| Flow                    | File                                                              | Starts when                                                                           |
| ----------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Play-request restart    | `src/audio/context-recovery.ts` (`context.ts` until Phase 7 7C-4) | a PLAY after a return to the foreground finds the clock stalled                       |
| Playback-scope recovery | `src/audio/context-recovery.ts`                                   | an OS interruption or a stalled clock during playback (`statechange`, visibility, G7) |

Each kept its own suspend lease and its own `statechange` listeners until 7B-4 (Decision 3), and
its own gesture resume until 7B-5 (Decision 4). `src/app.ts` sequenced both in the recovery dialog ('Audio paused unexpectedly' with the 'Restore
audio' button in English) until 7C-2 (Decision 4), `src/player/media-session.ts` repeated the playback scope's gesture
sequence for a lock-screen PLAY until 7C-1 (Decision 4), and `src/audio/ui-sounds.ts` resumed the context on a trusted press before it
played a UI sound, without asking either machine, until 7B-3 (Decision 2.3). Phase 7 made
`context-recovery.ts` the one owner of the recovery protocol in three app updates: 7A (counters
and sound-neutral cleanup), 7B (the behaviour changes the owner approved on 2026-11-02, each
behind a failing test) and 7C (the move behind one owner, with one intended change, 7C-K8, the
fix of Known gap C1-I6 the owner chose on 2026-11-07). Since 7C the owner is the only module
that keeps an attempt's phase, times an attempt or suspends the context natively (Decisions 1
and 2); the recovery dialog in `app.ts` keeps its slot, its follow-up queue, the retry and its
own rejoin (Decision 4).

## Decision

1. **One owner.** `src/audio/context-recovery.ts` owns the recovery protocol: the suspend lease, the
   `statechange` dispatcher, the gesture resume and the clock verification. `src/audio/context.ts`
   keeps the singleton and three primitives: the gesture restart (`restartAudioContextFromGesture`,
   used by the owner since 7C-2), and for allowed requesters `ensureRunning` and the
   health probe's resume (`probeAudioContextHealth`). Since 7C-3 a local-file PLAY's foreground
   clock check is the owner's (`checkForegroundClockBeforeFileStart`); transport keeps the
   notice, its generation and its retry. Since 7C-4 the play-request restart, the suspend ledger,
   the `statechange` dispatcher and the recovery resume are the owner's too, moved unchanged from
   `context.ts`; the owner exports seven of the restart's entries for `app.ts`, `output-health.ts`
   and transport (three queries, and the claim, confirm, consume and the return's release that
   change its state) and, since 7C-5, one retire by token for an attempt of either scope
   (`retireAudioContextRecoveryAttempt`), and keeps its other steps module-private. Since 7C-5
   the two flows' attempts are one type with a scope (play request or playback scope), each scope
   keeping its own slot and its own generation, so retiring one never voids the other.
2. **Only the owner calls native `resume()` and `suspend()`**, with three exceptions:
   1. `ensureRunning` wakes a context that is not running (PLAY, file activation, the engine's
      initialization). When an attempt holds the context, the owner's re-suspend rule undoes that
      wake (kept as today's behaviour, owner answer of 2026-11-02). Since 7B-2 the play-request
      attempt waiting for its tap has the same rule as the playback scope's, so its tap resumes a
      parked context instead of being refused. The rule serves an attempt a recovery dialog has
      taken (`app.ts` takes it when it shows the request,
      `claimPlayRequestAttemptForDialog`); an attempt whose notice never became a
      dialog keeps no context, and the next PLAY's clock check retires it, as before 7B-2 (on a
      clock still frozen it starts over with a new attempt, which that PLAY announces, F-2501).
   2. `probeAudioContextHealth` with `attemptResume: true` has one caller,
      `src/audio/output-health.ts`, and runs only after both ownership checks in that file report
      no attempt.
   3. UI sounds ask the owner whether it holds the context for a tap, and wake it themselves only
      when it does not; while it does they make no sound either (7B-3: `ui-sounds.ts` asks
      `isAudioOutputRecoveryHolding` in `context-recovery.ts`, which asks the play-request owner's
      answer when called). Their two native resumes stay counted by the guard as requesters that
      ask first.
3. **One native suspend in flight per context.** One lease and one `statechange` dispatcher per
   context (7B-4). A reader that only updates the loading indicator
   (`src/ui/file-start-loading.ts`) stays outside the dispatcher and is not counted as an owner
   listener. Implemented in 7B-4, in `context.ts` until 7C-4 moved them into the owner: both owners
   ask one suspend ledger (`requestAudioContextSuspend`), whose lease watchdog and late-suspend
   fence time the suspend for both, so either owner's second suspend comes after the fence; a
   later request takes the lease, or the place behind the fence, over and the earlier attempt
   retires (owner answer Q6). What an attempt does when its suspend is lost stays its owner's. The
   one listener calls, in a fixed order whatever arrived first, the binding
   (`bindAudioContextStateDispatch`), the lease, the fence and the recovery resumes' promotion
   (either owner's since 7B-5); fixing the order is itself a behaviour change, recorded with 7B-4.
4. **A gesture resume is synchronous inside the activation callback.** Since App 9.0.863 a
   trusted Play on a paused iOS queue file reuses the dialog's media primer before transport
   starts. It requests one local clock check after the source starts, with no delay to PLAY.
   A visible picker return checks that same file and source through the return inspector, or
   leaves a pending interruption to the owner. Since App 9.0.864 a verified automatic recovery
   on a Standard host can replace the source while the picker is open. The check follows the
   exact committed replacement on the same playing file, so a subsequent clock stall is still
   detectable on return. A guest's restart after such a recovery is followed in the same way,
   and in a PRO room, which loads the file again, the check takes the source that this recovery
   started for the same track. A seek, pause or track change breaks that continuity.
   The existing resume deadline also allows the
   owner to request a tap for a queue file still blocked on a visible page. A late verified
   resume withdraws a stale dialog before a tap. No `await` precedes native
   `resume()` on a gesture path (the recovery dialog's button, a lock-screen PLAY, the start tap),
   so the call keeps the transient activation. A running-but-frozen context is suspended before
   the dialog shows, so the button never spends its activation awaiting `suspend()`. Since 7B-5 one
   recovery resume serves every attempt of both owners (`requestAudioContextResume`, in
   `context.ts` until 7C-4 moved it into the owner): it issues the native `resume()` synchronously,
   races it with the 750 ms deadline, and promotes the attempt when the context runs for it, the
   deadline passed or not, so an owner hears its own late resume as its own. The steps after the
   deadline, the playback scope's own clock check of a late resume (fix lane G7) and the rule for
   the attempt after a retired one stay each owner's. After its tap the recovery dialog waits on
   the play-request owner's answer (promoted, retired, cancelled or superseded), its AbortSignal,
   its currency and its 5 s limit, instead of a 50 ms poll (owner answer Q7). Since 7B-6 a
   lock-screen PLAY that clears a local pause, and whose resume brought the context running for an
   attempt that pause made stale, has the owner retire that attempt and arm the next PLAY's clock
   check in its place, and rejoins the room itself (owner answer Q12). Since 7C-1 the playback
   scope's gesture sequence is the owner's for both callers, in two steps, so the recovery
   dialog's 1 s wait races the resume alone: `beginPlaybackScopeRecoveryFromGesture`
   issues the resume synchronously and answers whether the context runs;
   `finishPlaybackScopeRecoveryFromGesture` lets go of a resume that did not reach running
   (the dialog waits for one still in flight up to its 5 s limit, and shows the same request
   again when the sound is still off; the owner then verifies a late running state itself, G7), observes, probes the exact attempt's
   clock with the caller's currency, and escalates or commits, or retires the stale attempt above.
   Media Session keeps its coalescing and its rejoin decision. Since 7C-2 the recovery dialog's
   tap is one owner call, `beginAudioOutputGestureRecovery`, made inside the activation after the
   dialog's iOS primer: it picks the play-request, playback-scope or ordinary branch and issues
   that resume before it returns. Its `finish`, once the dialog has closed, runs the dialog's 1 s
   wait (for the ordinary branch's own resume still in flight, up to 5 s more since App 9.0.42, so
   it checks the clock once that resume lands and the dialog realigns once with no new dialog), the
   wait for the play-request clock requirement (its AbortSignal and currency end it),
   the probe, the retirement and re-arm, the commit (the caller's confirm, RO-36, or the owner's)
   and the playback scope's second step, or prepares a play-request restart for a frozen clock. It
   reads the dialog's currency where the dialog did and none after a commit. Its ordinary branch
   carries no playback-scope attempt (since 7C-K8, it was Known gap C1-I6): a failed PLAY's
   retry cancels a pending one before the resume, and since App 9.0.42 (the owner's decision of
   2026-11-10) a restore cancels an attempt for other playback the same way instead of leaving
   it to the owner's identity check. A local file's clock-stall attempt whose own tap found the
   clock still frozen is parked once more for one more tap (App 9.0.42), then rejected as
   before. The dialog keeps its slot, its follow-up
   queue (the re-queue included), its claim, the retry and its own rejoin.
5. **Queries have no side effects.** A query answers from the owner's state and never changes it.
   Until 7C-1 `getPendingAudioContextClockHealthRequirement` in `context-recovery.ts` promoted a
   state-interruption attempt to clock verification when it was read. Since 7C-1 that promotion is
   the owner's own observation step in its gesture recovery (`observeRunningInterruption`, at the
   moment its callers read the query), and no exported query reads the requirement.
6. **Two questions, kept apart.**
   - **Holding** (narrow, asked by UI sounds before they wake the context): the owner is waiting
     for a tap. That is a suspend being prepared (`preparing-suspend`), a parked context waiting
     for the gesture of a dialog that has the attempt (`awaiting-gesture`; a play-request attempt
     whose notice never became a dialog holds nothing) or the gesture resume in flight
     (`gesture-resuming`), an
     unfinished lease or late-suspend fence, and only for a local file or a received system-audio
     share (the play-request attempt is always a file), an attempt the owner still holds and a current identity. An OS
     interruption waiting for its automatic resume (`awaiting-resume`) is not holding, and neither
     is a YouTube-mode attempt parked by a clock stall: no dialog asks for its tap, so holding it
     could silence UI sounds until the next lock-screen PLAY. Implemented in 7B-3 (an owner's
     suspend lease and late-suspend fence serve its attempt only while that attempt prepares the
     suspend, so the phases cover them) and pinned phase by phase by the holding table; the
     `/debug sync` counts ask the same answers.
   - **Ownership** (broad, asked by `output-health.ts` before its background check): any attempt
     exists, a play-request restart (`isPlayRequestRestartOwned`) or a playback-scope
     attempt (`getPendingPlaybackScopeAttemptForHealth`), after the owner gave up a restart
     parked with no dialog, which no tap can reach. The background check must not race
     an OS interruption that waits for no tap either, so it keeps the broad question.
7. **`output-health.ts` stays a reader outside the owner.** It reads `src/player/transport.ts`
   (`isFilePipelineBusyForPlay`, `isFileSourceNodeUsable`), and transport imports the engine,
   which binds the owner; inside the owner those reads would close an import cycle.
8. **Phase unions live in the owner module.** Since 7C-5 the C1 phase union is one type in
   `context-recovery.ts`, `RecoveryPhase`, which attempts of both scopes write through one funnel
   (`setAttemptPhase`). No guard checks shared phase unions or duplicated helper names: with one
   union left the check would guard one item, and a string-union comparison could flag unrelated
   clusters.
9. **Identity lists are documented, not merged.** `app.ts` aborts the recovery dialog on ten
   identity events (playback activity and mode, the current queue item, the current file, demo
   active and track, the buffer change, the room context, the session start, the system-audio
   reception), and `context-recovery.ts` retires a demo output's or a received share's attempt on
   eight of them (all but the queue item and the current file). Their scopes differ: the dialog follows the playing item, the demo
   attempt follows the demo.
10. **Background playback in rooms (PRO: App 9.0.850, owner decision 2026-12-01; Standard
    rooms: App 9.0.851, owner request 2026-12-02).** Two additions to the one owner, with no
    second machine, no timer and no native call:
    - A local-file PLAY's clock check cannot sample a hidden page. A server-committed PRO start
      goes on while the page is hidden when the context runs and its clock kept up with the wall
      clock since the hidden edge or the last hidden check over a window of at least
      `AUDIO_HIDDEN_START_MIN_WINDOW_MS` (1 s), within
      `BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS` plus
      `AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE` of that window, and keeps the incident for the
      visible return to sample. A check over a full window moves its point whatever it answers,
      so one loss of audio time stops only the start that saw it (and a start less than a full
      window after that refusal) and a phone in a pocket for hours keeps starting tracks; a
      shorter window moves nothing and a start after a refusal needs a full window, so a frozen
      clock never starts one. Since App 9.0.851 (owner answer 2026-12-02) the window also starts
      again at a hidden resume after a loss past that budget (a call, an alarm or a long route
      change took the context out of running, and it runs while the page is still hidden): the
      binding's statechange judgement hands each hidden `running` state to
      `restartHiddenStartWindowAfterLoss`, which shares the check's budget
      (`hiddenStartClockKeptUp`) and moves the window's point there as a refusal does, so the
      first start a full window after the resume goes on (a Standard host's next track, and a PRO
      commit without waiting for a reconcile) and a clock still frozen still stops; a loss within
      the budget moves nothing, and the visible return still measures the loss. A start it lets
      through also moves the point the visible return's continuity test measures from, to the
      output that start began. Transport's
      `applyProPlaybackFileCommit`, the one entry of every PRO PLAY, seek, reconcile, Sync and
      restart after a re-entry, passes `hiddenStart: 'continuous-clock'`, and since App 9.0.851
      so do a Standard room's starts: the host's `startHostFileAndBroadcastPlay` while it owns
      the canonical timeline, and a guest's PLAY (`handlePlayMsg`), its two decode completions
      and every SYNC_PONG start (`startFileSyncAttempt`). Every other answer stays: a frozen
      clock, a loss past that budget, an incident with no hidden sample and every PLAY without
      the policy (playback outside a room, the guided demo, an output refresh, a manual offset
      replay, a failed PLAY's retry) stop, and a suspended or interrupted context answers not
      running. A refused Standard host start is not retried; a guest's is tried again by a later
      ping reply.
    - The output keepalive: while the engine's binding has seated a context (after the start
      tap's audio activation) and a room session is active (a PRO room context, or a Standard
      room session through `isStandardRoomSessionActive` in `src/rooms/authority.ts`, observed
      with `subscribeRoomAuthorityLifecycle`, because a Standard room never writes the room
      context), one sine at `AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ` and
      `AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS` plays straight into that context's destination, so a
      room's output is never exact digital silence. It stops when the room is left, at pagehide
      (a pageshow or a visible return plays it again while the room lasts), when its binding is
      disposed and when its context closes, and follows the next binding to a new context. It
      never calls native `resume()` or `suspend()`, so Decision 2 is unchanged and a context
      parked for a recovery tap stays parked; UI sounds keep their own graph and their ask. It
      reads no `context.ts` export, so the mock trap below holds; since 9.0.851 it reads two
      `src/rooms/authority.ts` names, only inside the binding, and none of the five test files
      that factory-mock that module binds a context (a future one that does defines both).

## Rules for tests

- **The mock trap (vitest 5).** A factory mock throws when code reads a name the factory does not
  define; a read at module evaluation fails the import itself. So new constants, counters and
  predicates go in modules no test mocks (the timing leaf `src/audio/context-protocol.ts` since
  7A-2, or another new leaf), not in
  `context.ts` exports; `context-recovery.ts` and new modules read no `context.ts` export at module
  evaluation; and a change whose production path calls a new `context.ts` export updates, in the
  same change, every factory mock of `context.ts` on that path. Two files evaluated the real
  `context-recovery.ts` under a `context.ts` factory before 7B-3
  (`src/player/__tests__/media-session-pending-start.test.ts`,
  `src/player/__tests__/transport-ended-stop.test.ts`); they are the latch. Since 7B-3 every test
  file that loads UI sounds evaluates it too (22 more under a `context.ts` factory). Its holding
  query is answered inside the owner since 7C-4 (it read the play-request owner's holding answer
  from `context.ts` before, exported there as `isForegroundAudioContextRestartHolding`; the owner's
  private `playRequestHolding` now), only after the UI sound
  preference, which among those files only `src/audio/__tests__/ui-sounds.test.ts` turns on; that
  file sets the answer through a `context-recovery.ts` factory of `isAudioOutputRecoveryHolding`.
  Since 7B-4 the binding and the playback scope's suspend preparation call the ledger, and since
  7B-5 its resumes the recovery resume, all inside the owner since 7C-4; none of those files binds
  a context or arms a playback-scope attempt (each needs a binding). Since 7C-3 transport imports
  the owner for a local-file PLAY's clock check, so every test file that loads the real transport
  under a `context.ts` factory evaluates the real `context-recovery.ts` too. Since 7C-4 the
  foreground incident, the restart and their queries are the owner's own state, so no
  `context.ts` factory defines them any more (the owner answers that no incident is pending until
  a binding arms one), and the check reads the probe only after an incident. The owner reads
  `context.ts`'s `getExistingAudioContext`, `probeAudioContextHealth` and
  `restartAudioContextFromGesture`, never at module evaluation.
- **Public behaviour, no sub-step names.** The owner tables (`audio-output-recovery-boundary`,
  `audio-output-recovery-holding`, `audio-output-recovery-parity`, in `src/audio/__tests__/`)
  assert the fake's op log, bus events and the owners' normalized answers through one driver
  (`__helpers__/audio-output-owners.ts`), so 7C changes the driver, not the tables (since 7C-1 its
  playback-scope tap is the owner's first step, and its requirement reads exported answers only;
  since 7C-2 it builds the recovery dialog's selector for the owner's tap entry).
  Since 7C-4 the owner's sub-steps that no public route reproduces (the play-request restart's
  arm, prepare, prepare after a clock stall, gesture resume, clock requirement and its wait, and
  the retired-suspend cleanup) are module-private and reach tests through one test seam,
  `ownerSubStepsForTests` in `context-recovery.ts`, the very functions: the driver and the rows
  that call a sub-step themselves, Known gap rows included, read them through it, so the tables
  and those rows stay byte for byte while the names stop being exports. This is an
  implementation choice inside the plan (2026-11-08). The dead-export check counts a /ForTests$/
  name as a sanctioned seam, so its fully-dead, test-only and self-only counts keep their zero
  headroom; no other test-only export is added. No production file may name the seam
  (`src/audio/__tests__/audio-output-recovery-test-seam.test.ts`).
- **Known gaps.** A row labelled 'Known gap (C1-...)' pins today's behaviour. Only an increment the
  owner approved flips it, in its own failing-test-first commit.

## Guards

- `scripts/check-resource-ownership.mts` CHECK 6 counts native `resume()` and `suspend()` per file;
  beside it, since Phase 7 T1, an exact ratchet counts per file the callers of `ensureRunning`,
  `restartAudioContextFromGesture` and `probeAudioContextHealth`, `context.ts` included (it calls
  none of them, so a wrapper there cannot hide a new caller), and reports `initAudio` uses. From
  7B until 7C-4 it also counted the callers of the wrappers 7B-4 and 7B-5 route both owners'
  native calls through (`requestAudioContextResume`, `requestRetiredAudioContextSuspendCleanup`,
  `requestAudioContextSuspend`), their home's own calls included; 7C-4 made them module-private
  in the owner and dropped their entries, and moved CHECK 6's counts with their code
  (`context.ts` 6 -> 3, `context-recovery.ts` 1 -> 4). Each Phase 7 step lowers the counts it moves
  into the owner in the same change. The guard stays syntactic (RO-44).

## Limits of the evidence

- **The frozen clock cannot be produced on purpose.** The WebKit state this protocol guards
  against (running, clock frozen) cannot be created in Chromium, desktop Playwright WebKit or on a
  device. The proof path is the on-device counters 7A adds to `/debug sync` and its one-second
  samples (state and `currentTime`).
- **The fake is calibrated by comments only.** `FakeNativeAudioContext`
  (`src/audio/__tests__/__helpers__/fake-audio-context.ts`) models the orderings the owners' own
  comments record; no `/debug` or flight-recorder trace of those orderings exists yet. A
  `/debug sync` copy that shows a running state with a still clock is the first calibration
  record.
- **Browser evidence is Chromium only.** Local Playwright WebKit on Windows has no AudioContext
  (checked 2026-11-02), and the weekly WebKit lane does not play files.
- **Background playback is pinned on the fake only (Decision 10).** No device has run the hidden
  PRO start, the Standard rooms' hidden starts (App 9.0.851) or the output keepalive yet: Android
  Chrome and Samsung Internet with the screen off for an hour or more across track changes and a
  pause, iOS Safari and Home Screen mode while locked, a YouTube track in a PRO room on iOS
  (lock, unlock and the lock-screen controls) and a Bluetooth reconnect while the screen is off
  are the checks before relying on them. Standard rooms add locked iPhone and Android hosts and
  guests across track changes, a locked guest's lock-screen Pause then Play, a call during a
  track on a locked host and a desktop host in a background tab. The drift the hidden start's
  window allows for (`AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE`) is not measured on a device
  either, nor is the hidden `running` statechange at the end of a call that starts the window
  again (App 9.0.851).
- **`app.ts` has no unit seam.** It is import-terminal, so the recovery dialog's own half (its
  slot, follow-up queue, retry and rejoin) is pinned only in a real browser: the local Chromium lab
  (`e2e/audio-lab/output-recovery.lab.ts`, and `output-recovery-counts.lab.ts` for the
  `/debug sync` counts around each tap, run by hand with `playwright.audio-lab.config.ts`, never
  in CI) and the CI specs `e2e/background-resume.test.ts`, `e2e/demo-output-recovery.test.ts` and
  `e2e/back-navigation.test.ts` ('a required audio recovery dialog survives Back'). Since 7C-2 its
  tap's owner half has unit rows (`src/audio/__tests__/audio-output-recovery-dialog.test.ts`).

## Anchor tests

- Owner boundary: `src/audio/__tests__/audio-context-ownership.test.ts` (the C1 harness, App
  9.0.3) and the owner tables above.
- Recovery owner: `src/audio/__tests__/context-recovery.test.ts`; play-request restart:
  `src/audio/__tests__/context-health.test.ts`.
- Lock-screen PLAY: `src/player/__tests__/media-session.test.ts`,
  `src/player/__tests__/media-session-lock-screen-pause.test.ts`.
- Recovery dialog tap (7C-2): `src/audio/__tests__/audio-output-recovery-dialog.test.ts`.
- A restore's tap while a YouTube attempt waits (7C-K8):
  `src/audio/__tests__/audio-output-recovery-restore-tap.test.ts`.
- The owner's test seam (7C-4): `src/audio/__tests__/audio-output-recovery-test-seam.test.ts`.
- One attempt type for both scopes (7C-5):
  `src/audio/__tests__/audio-output-recovery-attempt-type.test.ts`.
- UI sounds ask first (7B-3): `src/audio/__tests__/ui-sounds.test.ts` (while an owner holds the
  context, no resume and no tone; otherwise a suspended context is resumed once and a running one
  plays the tone) and the holding table.
- Start tap (QA025): `src/ui/__tests__/setup-start.test.ts`,
  `src/ui/__tests__/setup-start-native-resume.test.ts`.
- Engine handoffs to YouTube audio: `src/audio/__tests__/engine-youtube-audio-handoff.test.ts`.
- Background playback in rooms (Decision 10): the hidden-page rows of
  `src/audio/__tests__/audio-output-recovery-file-start.test.ts` and
  `src/player/__tests__/output-recovery-transport-boundary.test.ts` (with its Standard host rows
  since App 9.0.851), and `src/audio/__tests__/audio-output-keepalive.test.ts`; since App 9.0.851
  also `src/player/__tests__/standard-background-playback.test.ts` and the caller rows in
  `src/network/__tests__/sync.test.ts`, `src/player/__tests__/playback-replay-resync.test.ts` and
  `src/player/__tests__/decode.test.ts`. The window that starts again after a call (App 9.0.851)
  has rows in the first two files and in `standard-background-playback.test.ts`.
