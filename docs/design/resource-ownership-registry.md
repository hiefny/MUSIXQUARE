# Resource Ownership Registry

| Field              | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status             | Maintained contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Applies to         | Every shared runtime resource in `src/`, `browser/` and `cloudflare/` that more than one recovery, retry, timeout, watchdog or lifecycle flow can drive                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Last source review | 2026-12-02 (RO-01 extended and RO-06 and RO-10 re-checked against the App 9.0.851 / v851 train's code, branched from `main` `4150c9d8`: the Standard room's starts that pass the hidden-start policy, the hidden-start window that starts again at a hidden resume after a loss past its budget, the room output keepalive in a Standard room session, and the hidden-start anchors); 2026-12-01 (RO-58 added against the App 9.0.850 / v850 train's code, branched from `main` `1e5bbabb`: the maintenance state's isolate view, its blocking, cached and fail-static readers, the mutation fence and the PRO gates' diagnostics); 2026-12-01 (RO-29 extended against the App 9.0.850 train's code, branched from `main` `1e5bbabb`: the heartbeat failure margin and request deadline, the presence loop kept after a spent control-channel recovery with its slow rebuild, and the spread of invalidation heartbeats; the PRO Start-screen entry retry checked as a side flow); 2026-12-01 (RO-01 extended against the App 9.0.850 train's code, branched from `main` `1e5bbabb`: a server-committed PRO start while the page is hidden, the PRO room output keepalive, and the continuity tolerance's move into the timing home); 2026-11-27 (RO-57 extended against the App 9.0.846 / v846 train's code, branched from `main` `27a25dee`: the App minute cron's start of the browser job, the workflow schedule as its fallback, and the dispatch bound's home); 2026-11-26 (RO-57 added against the App 9.0.845 / v845 train's code, branched from `main` `b92c1083`: the public status check ledger, its two writers and its reader, and the status probe claim on the signaling room object); 2026-11-21 (RO-56 added and RO-27's custom scrollbar flows re-checked against `main` `884015a0`, App 9.0.833, with the hold of a pressed custom scrollbar on its scroller); 2026-11-18 (RO-21 re-checked and extended against `main` `eae02e897`, App 9.0.830: the hold for this device's own PRO share, its requesters and anchor tests); 2026-11-11 (the names RO-01, RO-10 and RO-36 cite re-checked against the App 9.0.44 / v819 train's code after the audio recovery owner's rename, branched from `main` `c4a3d6f0`: every cited identifier exists, no owner or flow changed); 2026-11-10 (RO-01, RO-36 and RO-44 re-verified and RO-37 closed against the Phase 7 7C train's code, App 9.0.41 / v814, branched from `main` `f11a5cba`); whole registry 2026-10-22 (`main` `c08b6c39`, App 9.0.1) |
| Executable sources | The `resource-ownership` ID block below, the anchor tests named in each record, and the [resource-ownership guard](#resource-ownership-guard) (`scripts/check-resource-ownership.mts`, run in CI)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Related documents  | [Realtime runtime ownership](realtime-runtime-ownership.md), [Playback concurrency invariants](playback-concurrency-invariants.md), [Source complexity safety limits](source-complexity-ratchet.md), [Known and accepted risks](../known-accepted.md), [Competing recovery flows, 9.0.1](ownership-gap-fixes-2026-10-22.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

This registry names one owner for each shared runtime resource and records where that is not
yet true. A 2026-10-22 survey of `1bd9cd6f` found 9 resources where the same protocol is
implemented twice or more (STRONG), 19 where independent machines with different purposes keep
their own lifecycle state on one resource (MODERATE) and 11 single owners with a side flow
(WEAK). App 9.0.1 fixed the four gaps that reading confirmed (G1 to G4). Every record below was
re-checked against `c08b6c39`.

Records cite files and symbols, not line numbers. The registry is an index: domain documents stay
authoritative for their own rules. [Realtime runtime ownership](realtime-runtime-ownership.md)
owns the split between `sync.ts`, `room-control.ts` and `heartbeat-monitor.ts`;
[Playback concurrency invariants](playback-concurrency-invariants.md) owns the file pipeline's
load epoch, play lock and `pendingPlayTime` policy. Records link to them instead of restating them.

## Principles

1. **One owner per resource.** One module holds the resource's pending, phase or generation state,
   its timers and its lifecycle operations. Every other module is a requester (calls the owner's
   API) or a reader (side-effect-free queries).
2. **One deadline owner per attempt.** When a retry ladder and a watchdog act on the same slot, one
   of them owns the attempt's deadline: either the longest retry delay stays below the watchdog, or
   the watchdog is off for that attempt. G1 (9.0.1) broke this rule.
3. **User pause or stop beats automatic recovery.** Every automatic recovery, retry or re-align
   chain retires on an explicit user pause or stop. G2 (9.0.1) broke this rule.
4. **Timing values and phase unions have one named home.** Import them from the home the record
   names and derive a mirrored value from the named constant; never retype them. Where a runtime
   cannot import (another document or bundle), pin the copy with a parity test named in the
   record.
5. **Different contracts stay separate.** Equal values or similar steps are not copies when the
   contract differs: a failed-PLAY retry publishes a room PLAY, an output rejoin never does; the
   30 s heartbeat recovering-transport grace is not the 30 s side-route cap.
6. **Read the record before splitting out a machine.** Whether a new module is justified is decided
   by [Source complexity safety limits](source-complexity-ratchet.md), not here. When the module
   would hold state or lifecycle operations for a resource that has a record here, read that
   record first: it names the owner to extend, and adding a second machine is a record change
   (see [How to change this registry](#how-to-change-this-registry)).

## Terms

- **Owner, requester, reader:** as in principle 1. A **target single owner** is where the
  consolidating phase moves ownership; `owner-in-place` records already have it.
- **Lifecycle operations:** the calls that change the resource (start, stop, resume, close,
  write, retry). The resource-ownership guard counts only some callers today: page-lock claims,
  `SKIP_WAITING` sends, AudioContext `resume()`/`suspend()` and, since Phase 7 T1, the callers
  of `ensureRunning`, `restartAudioContextFromGesture` and `probeAudioContextHealth`, armed
  `beginTrustedSystemAudioReception` starts, the Worker broadcast endpoint, the duration
  reader in `cloudflare/`, the Developer API authority fence writers, the header loader's
  default-holder writers and the YouTube iframe's `mute()`, `unMute()` and `setVolume()`
  writers. See [what it does not check yet](#resource-ownership-guard).
- **Deadline owner:** the module allowed to time out an attempt on the resource.
- **Timing-constant home:** the module and constant names that hold the resource's timing values.
- **Anchor tests:** the tests that pin the four cancellation cases: supersession (a newer attempt
  or identity wins), user pause/stop (explicit user intent beats automation), teardown (session
  end, room switch, destroy; for Workers, decommission or isolate restart) and visibility (hidden
  page, background return). `missing` means no such test exists yet; `n/a` means the case cannot
  occur for that resource.
- **Status:** `duplicated` (two or more independent machines still hold state or lifecycle
  operations on the resource; a phase consolidates it, or an owner decision has to come first, as
  for RO-26's fullscreen request chains), `owner-in-place` (one owner exists; the record tells new work which owner to
  extend) or `accepted-exception` (a deliberate duplicate, drop or deferral, with its evidence and
  what would reopen it). Exception records name a parent record and inherit its other fields. A
  primary record can itself be `accepted-exception` by design (RO-11): it keeps the full record
  fields and names no parent.

## Consolidation phases

The 2026-10-22 structural plan, kept in the owner's working notes, consolidates the records in
phases. Each phase starts only on its own owner decision; on 2026-10-22 the owner approved Phase 0
and the fix lane. Plan step identifiers (for example C1-I1) appear in parentheses for traceability;
each record also states the step in words.

| Phase    | Scope                                                                                                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fix lane | G5 PRO LAN-direct listener silent after its 30 s watchdog; G6 PRO SFU retry re-running the reception start; G7 gesture resume slower than 750 ms left awaiting clock verification. Each is its own train with a failing test first |
| 0        | 0a this registry; 0b the resource-ownership guard; 0c tests-only harnesses on unchanged code; 0d shared constants (one app train, then one PRO room release)                                                                       |
| 1        | Server owners in the PRO room Durable Object and App Worker (runs only between app trains)                                                                                                                                         |
| 2        | Navigation, page lock and UI shells (fullscreen, playlist, account)                                                                                                                                                                |
| 3        | Service-worker update machine                                                                                                                                                                                                      |
| 4        | Standard transport liveness, bulk lanes and local output rejoin                                                                                                                                                                    |
| 5        | System-audio receive slot                                                                                                                                                                                                          |
| 6        | YouTube start, arm protocol and iframe audio                                                                                                                                                                                       |
| 7        | AudioContext output recovery                                                                                                                                                                                                       |

**Release batching (owner decision, 2026-10-23).** Phase 1 changes only the Workers, so it releases per step and users see no app update dialog. In Phases 2 to 7, small app increments merge to main but ship as at most one app update per phase, and never more than 7 days after the first merged increment, so users see about 6 to 8 updates instead of about 20. Phase 3 needs one extra ordinary release to prove the new update path. Holding everything until Phase 7 was rejected: one large release is hard to attribute and roll back, it blocks hotfixes, and it delays device checks. A change to both the PRO room and App Workers ships with target `all`, because the partial-release gate blocks either Worker alone while the other has undeployed source (seen on 2026-10-23 with the Phase 0d server constants). Each batch gets one report and its device checks. Phase 4 is the one exception (owner decision P4-D3 A, 2026-10-24): it ships two app updates, train 4A (behaviour-neutral restructuring) and train 4B (risky or behaviour-changing increments). Owner decision 2026-10-25 (about 01:50 KST) replaces the timing parts: every train deploys as soon as its automated gates pass (local checks, review, PR CI, the automatic code review, exact-main CI, release smokes), with no 7-day spacing and no wait for device rounds, so 4B no longer waits 7 days after 4A or for 4A's device round. Device evidence no longer gates code; each train report states what was not device-checked. The same decision moves C5-6, C5-7 and C5-8 into their own train after 4B, so Phase 4 ships three app updates: train 4C carries C5-6, C5-7, C5-8 and the connection part of C5-10, and C5-9 first stayed out of Phase 4 ([Phase 4 train 4C report](phase4-4c-link-liveness-2026-10-25.md#오너-결정)). After known-accepted #18 retired, owner decision 2026-10-25 (about 16:30 KST) adds a fourth app update, train 4D: C5-9 (the side route's outage deadline moves into the link-liveness owner, RO-15) and its ratchet, with a forward revert to the 9.0.10 side-route behaviour if the owner's later device check fails ([Phase 4 train 4D report](phase4-4d-side-route-owner-2026-10-25.md#오너-결정)). Phase 5 also ships two app updates (owner decision P5-D3 A, 2026-10-25): train 5A moves the system-audio receive slot without changing behaviour (C4-1 to C4-8 and C4-12, with C4-6 and C4-7 inside it because every today-behaviour and gap test of the four receive-slot contract suites stays green), and train 5B carries the behaviour changes the owner picks, each with its failing test first ([Phase 5 train 5A report](phase5-5a-receive-slot-2026-10-25.md#오너-결정)). Phase 6 ships four app updates (owner decision Q1, 2026-10-30): trains 6A to 6D, each after its tests-only and guard-only steps; train 6A (behaviour-neutral: start-timer owner queries, one start-timing home, one verified iframe audio restore) is the first, as App 9.0.30 / v803 after the separate app font update 9.0.29, and a forward revert or a forward fix adds an update outside the four ([Phase 6 train 6A report](phase6-6a-start-constants-owner-queries-2026-10-31.md#오너-결정-2026-10-30-모두-권장)). Phase 7 ships three app updates (owner decision Q2, 2026-11-02): trains 7A (the on-device audio recovery counts in `/debug sync` and behaviour-neutral recovery cleanup), 7B (the sound recovery changes the owner answered, each with its failing test first) and 7C (one recovery owner, behaviour-neutral apart from its one intended change, 7C-K8, which fixes Known gap C1-I6 by the owner's decision of 2026-11-07), each after its tests-only and guard-only steps; a forward revert or a forward fix adds an update outside the three ([Phase 7 train 7A report](phase7-7a-audio-recovery-counters-2026-11-03.md#오너-결정-2026-11-02-밤과-11-03-아침-모두-권장)).

## Index

| ID    | Resource                                              | Area           | Status             | Consolidation                  |
| ----- | ----------------------------------------------------- | -------------- | ------------------ | ------------------------------ |
| RO-01 | AudioContext running state                            | Audio          | owner-in-place     | Done (0d, 7; fix lane G7)      |
| RO-02 | YouTube Standard shared start                         | YouTube        | duplicated         | 0d, 6 done; rest: decision     |
| RO-03 | YouTube arm protocol, Standard and PRO copies         | YouTube        | duplicated         | 0d, 6 done; rest: decision     |
| RO-04 | System-audio receive slot                             | System audio   | duplicated         | Fix lane G5, G6; 0d, 5A, 5B    |
| RO-05 | Guest YouTube re-align retry chains                   | Output rejoin  | duplicated         | 4 (C3-I1); exception RO-48     |
| RO-06 | Host shared start, playlist queue and guided demo     | Output rejoin  | duplicated         | 4 (C3-I1); exception RO-49     |
| RO-07 | PRO signaling broadcast delivery                      | Workers        | owner-in-place     | Done (0d, 1)                   |
| RO-08 | PRO asset duration read                               | Workers        | owner-in-place     | Done (0d, 1)                   |
| RO-09 | Owner-transfer saga row                               | Workers        | owner-in-place     | None                           |
| RO-10 | Local-file source node restart                        | Output rejoin  | owner-in-place     | Done (4, C13 docs)             |
| RO-11 | Deferred-start mailbox `playback.pendingPlayTime`     | Playback       | accepted-exception | None (by design)               |
| RO-12 | YouTube iframe audio state                            | YouTube        | duplicated         | 6 done; pushes: 7              |
| RO-13 | YouTube manual-offset transaction                     | YouTube        | owner-in-place     | None                           |
| RO-14 | YouTube iframe instance lifecycle                     | YouTube        | owner-in-place     | None                           |
| RO-15 | Standard logical data connection liveness             | Transport      | owner-in-place     | Done (4, C5-1 and C5-6 to 10)  |
| RO-16 | Data-PC SDP lane                                      | Transport      | owner-in-place     | Done (4, C5-6)                 |
| RO-17 | Host per-guest connection close                       | Transport      | duplicated         | 4 (C5-1 and C5-8 done)         |
| RO-18 | Host-to-guest bulk lanes                              | Transfer       | duplicated         | 4 (C5-3, C5-11 reduced, C5-12) |
| RO-19 | Guest fetch of the current track                      | Transfer       | owner-in-place     | Done (4, C5-3)                 |
| RO-20 | PRO system-audio lease and publication                | System audio   | owner-in-place     | None                           |
| RO-21 | PRO checkpoint re-apply after a disruption            | PRO room       | owner-in-place     | Done (5B, C4-13)               |
| RO-22 | Waiting service worker activation                     | Page lifecycle | duplicated         | 0d, 3                          |
| RO-23 | App-owned page navigation                             | Page lifecycle | duplicated         | 0d, 2                          |
| RO-24 | `inert` page lock                                     | Page lifecycle | owner-in-place     | Done (2, C6-11)                |
| RO-25 | Developer API authority fence row                     | Workers        | owner-in-place     | None (D5 open)                 |
| RO-26 | Top-document fullscreen state                         | UI             | duplicated         | 2 done; requests: decision     |
| RO-27 | Playlist rows and scroll position                     | UI             | owner-in-place     | Done (2)                       |
| RO-28 | Account session reads and refresh pulses              | Account        | owner-in-place     | Done (2)                       |
| RO-29 | PRO presence heartbeat timer slot                     | PRO room       | owner-in-place     | Done (4, C5-2)                 |
| RO-30 | Back-button history entries                           | Page lifecycle | owner-in-place     | Done (2, C6-12)                |
| RO-31 | Presence delivery does not re-arm the playback outbox | Workers        | accepted-exception | Revisit on EPOCH_STALE logs    |
| RO-32 | Two R2 duration readers                               | Workers        | accepted-exception | Revisit on a coupling defect   |
| RO-33 | Guest YouTube recovery stays its own owner            | YouTube        | accepted-exception | Revisit with device evidence   |
| RO-34 | PRO YouTube arm adapter stays eager                   | YouTube        | accepted-exception | Revisit with an iOS proof      |
| RO-36 | Failed-PLAY confirm closure stays on the bus          | Audio          | accepted-exception | Revisit on a token query       |
| RO-39 | Two Cloudflare Realtime control clients               | System audio   | accepted-exception | Revisit after a build check    |
| RO-42 | PRO-only capture policy stays with the capture        | System audio   | accepted-exception | Both load with the room        |
| RO-43 | Update prompt stays eager                             | Page lifecycle | accepted-exception | None (C6-15 rejected)          |
| RO-44 | AudioContext native-call guard is syntactic           | Audio          | accepted-exception | Revisit on an aliased context  |
| RO-45 | No guard for new module-level lifecycle slots         | All            | accepted-exception | After the first guard round    |
| RO-46 | Invalidation events are sent once                     | Workers        | accepted-exception | Owner decision                 |
| RO-47 | Header loader `_default` holder                       | UI             | owner-in-place     | Done (2)                       |
| RO-48 | Guest YouTube re-align lanes stay two                 | Output rejoin  | accepted-exception | Revisit with device evidence   |
| RO-49 | Queue and demo start anchors stay two                 | Output rejoin  | accepted-exception | Revisit on an anchor defect    |
| RO-50 | App build floor                                       | Workers        | owner-in-place     | None                           |
| RO-51 | Return-from-background dialog                         | Page lifecycle | duplicated         | One slot on a 4th requester    |
| RO-52 | PRO browser completion final object                   | Workers        | owner-in-place     | Revisit on copy diagnostics    |
| RO-53 | PRO browser receipt ledger                            | Workers        | owner-in-place     | None                           |
| RO-54 | Sign-in completion window text wait                   | UI             | accepted-exception | None (by design)               |
| RO-55 | Boot splash wordmark and loader                       | UI             | accepted-exception | None (by design)               |
| RO-56 | Custom-scroll container user scrolling                | UI             | accepted-exception | None (by design)               |
| RO-57 | Public status check ledger                            | Workers        | owner-in-place     | None                           |
| RO-58 | Service maintenance state, isolate view               | Workers        | owner-in-place     | None                           |
| RO-59 | App font sheets and the start screen's faces          | UI             | accepted-exception | None (by design)               |

## Machine-readable ID list

The fenced block tagged `resource-ownership` below is the machine-readable copy of the index. The
registry has exactly one such block. It holds one line per record, `RO-NN status`, in ascending
ID order with no repeats; `status` is one word: `duplicated`, `owner-in-place` or
`accepted-exception`. The resource-ownership guard reads the block and fails unless:

- the block lists the same IDs, in the same order, as the `### RO-NN` record headings;
- each record has a `- **Status:**` field inside its own section (from its heading to the next
  record heading or `##` heading), and that field's first word, with backticks and surrounding
  punctuation stripped, equals the block status;
- the index has a row for every block ID, with a Status cell equal to the block status, and no row
  for an ID the block lacks;
- every record ID the guard's own manifests name has a block line.

```resource-ownership
RO-01 owner-in-place
RO-02 duplicated
RO-03 duplicated
RO-04 duplicated
RO-05 duplicated
RO-06 duplicated
RO-07 owner-in-place
RO-08 owner-in-place
RO-09 owner-in-place
RO-10 owner-in-place
RO-11 accepted-exception
RO-12 duplicated
RO-13 owner-in-place
RO-14 owner-in-place
RO-15 owner-in-place
RO-16 owner-in-place
RO-17 duplicated
RO-18 duplicated
RO-19 owner-in-place
RO-20 owner-in-place
RO-21 owner-in-place
RO-22 duplicated
RO-23 duplicated
RO-24 owner-in-place
RO-25 owner-in-place
RO-26 duplicated
RO-27 owner-in-place
RO-28 owner-in-place
RO-29 owner-in-place
RO-30 owner-in-place
RO-31 accepted-exception
RO-32 accepted-exception
RO-33 accepted-exception
RO-34 accepted-exception
RO-36 accepted-exception
RO-39 accepted-exception
RO-42 accepted-exception
RO-43 accepted-exception
RO-44 accepted-exception
RO-45 accepted-exception
RO-46 accepted-exception
RO-47 owner-in-place
RO-48 accepted-exception
RO-49 accepted-exception
RO-50 owner-in-place
RO-51 duplicated
RO-52 owner-in-place
RO-53 owner-in-place
RO-54 accepted-exception
RO-55 accepted-exception
RO-56 accepted-exception
RO-57 owner-in-place
RO-58 owner-in-place
RO-59 accepted-exception
```

## Resource records

### RO-01 AudioContext running state

- **Resource:** the singleton AudioContext's native running or suspended state, its suspend
  leases, its `statechange` listeners and the one-shot foreground clock-health incident; since
  App 9.0.850 also the room output keepalive on the bound context's destination (PRO room
  sessions since App 9.0.850, Standard room sessions since App 9.0.851).
- **Current owners/flows:** two flows in `src/audio/context-recovery.ts`: the play-request
  foreground restart (`preparePlayRequestRestart*`,
  `resumePreparedPlayRequestRestartFromGesture`; in `src/audio/context.ts`, under earlier names, until
  Phase 7 7C-4) and playback-scope interruption recovery (`bindAudioContextInterruptionRecovery`,
  since Phase 7 7C-1 the gesture recovery's two steps `beginPlaybackScopeRecoveryFromGesture`
  and `finishPlaybackScopeRecoveryFromGesture`). Since 7C-5 their attempts are one type,
  `RecoveryAttempt`, told apart by its scope (play request or playback scope), each scope with its
  own slot and its own generation: one phase union (`RecoveryPhase`), one rule for whether the
  owner still holds an attempt (`ownsAttempt`) and one retire by token
  (`retireAudioContextRecoveryAttempt`; a play-request attempt's retire still restores a context it
  left parked, a playback-scope attempt's leaves it as it is). Since 7C-4 `context.ts` keeps the
  singleton (`getAudioContext`, `getExistingAudioContext`), `getCurrentTime`, `ensureRunning`, the
  health probe and the gesture restart; the owner exports seven of the restart's entries for
  `app.ts`, `output-health.ts` and `transport.ts`: three queries
  (`getPendingForegroundAudioContextClockHealthCheck`, `isPlayRequestRestartOwned`,
  `whenPlayRequestAttemptReprepared`) and four steps that change its state
  (`claimPlayRequestAttemptForDialog`, `confirmPlayRequestAttemptHealth`,
  `consumeForegroundAudioContextClockHealthCheck`, and the return's
  `releaseUnclaimedPlayRequestRestart`); since 7C-5 the retire by token above, which
  `app.ts` uses for a play-request attempt and `output-health.ts` for a playback-scope one; and it
  keeps its other steps module-private. Since Phase 7 7B-4 both park the context through one
  suspend ledger (`requestAudioContextSuspend`, in `context.ts` until 7C-4: one lease and one
  late-suspend fence per context, so one native suspend in flight; a later request takes the
  lease, or the place behind the fence, over and the earlier attempt retires, owner answer Q6),
  and every `statechange` reaches them through one listener per context, the ledger's dispatcher,
  in a fixed order: the binding (`bindAudioContextStateDispatch`), the lease, the late fence, the
  recovery resumes' promotion (either owner's since 7B-5). The loading indicator's reader in
  `src/ui/file-start-loading.ts` stays outside it.
  Each owner still decides what its attempt does when its suspend is lost (the play-request attempt
  retires; the playback scope's also arms the next PLAY's clock check, as every file attempt does
  that a pause or a track change retires before its clock was proved,
  `retireUnprovedPlaybackScopeAttempt`), and a parked state inside
  the fence that no attempt waits for goes to the binding, which takes a YouTube room's as the
  interruption it would be outside the fence; since 7C-4 it leaves a local file's, or one with
  nothing playing, to the ledger, which undoes it (the binding made that same call before). Since
  Phase 7 7B-2 the binding also hands each
  `running` statechange to the play-request owner, which parks its attempt waiting for a tap again
  with the same attempt (`reparkPlayRequestAttemptAfterResume`), as the playback scope
  re-suspends its own; a dialog tap that meets that re-park keeps the attempt
  (`whenPlayRequestAttemptReprepared`), and the dialog shows the same request again.
  That re-park, and the holding below, serve only an attempt a recovery dialog has taken: `app.ts`
  takes it when it shows the attempt's request (`claimPlayRequestAttemptForDialog`), and opens no
  dialog for a request whose attempt ended while it waited behind another dialog.
  An attempt whose one notice never became a dialog (a hidden page, a replaced PLAY, a pending
  forced update) is neither parked again nor holding, and the next PLAY's clock check retires it,
  as before 7B-2 (under a file that plays there is no next PLAY: the visible return's inspection
  gives the parked attempt up first, `releaseUnclaimedPlayRequestRestart`, and then runs as with
  no restart, so the output realigns or its dialog opens): on a clock that runs it consumes the incident, and on a clock still frozen it
  replaces the woken attempt with a new one for the same incident, which that PLAY announces
  (F-2501; the check answered with no preparation there before, so that PLAY and every PLAY
  after it stopped with no notice).
  Since Phase 7 7B-5 both resume an attempt through one recovery resume
  (`requestAudioContextResume`, in `context.ts` until 7C-4): one native `resume()` inside the
  caller's activation, raced with
  its 750 ms deadline, and one promotion when the context runs for it, from the native promise or
  the dispatcher's last part, the deadline passed or not, so an owner hears its own late resume as
  its own (the playback scope took a running event that came first for an outside resume and
  suspended again before). Each owner keeps its step rules: after the deadline, on a late running
  state (only the playback scope checks the clock itself, fix lane G7) and for the attempt after a
  retired one. After its tap the recovery dialog waits on the play-request owner's answer
  (`whenPlayRequestClockRequirement`: promoted, retired, cancelled or
  superseded) raced with its AbortSignal, its currency on each visibility change and its 5 s
  limit, instead of polling every 50 ms (owner answer Q7).
  Since Phase 7 7C-1 the playback scope's gesture sequence is the owner's, in two steps: the first
  resumes the attempt synchronously inside the activation and answers whether the context runs;
  the second lets go of a resume that did not reach running (a late running state is the owner's
  to verify, fix lane G7), observes a running state-interruption attempt itself (the requirement
  query that did so when read is gone, [ownership record](audio-context-ownership.md) Decision 5),
  probes this attempt's clock with its caller's currency, and escalates a frozen clock or commits
  (the attempt's one `audio-context-recovered` rejoin). Since App 9.0.42 (the owner's decision of
  2026-11-10) a local file's clock-stall attempt whose own tap found the clock still frozen is
  parked once more and notified, so its dialog asks for one more tap; the next frozen tap is
  rejected as before. `src/player/media-session.ts` calls both
  and keeps its coalescing and its own rejoin decision. Since 7C-2 the recovery dialog's tap is
  the owner's too (before, `src/app.ts` sequenced the play-request restart and the ordinary
  branch, and called the first step in its tap and the second after its 1 s race): `app.ts` makes
  one call inside the button's activation, after its iOS primer,
  `beginAudioOutputGestureRecovery`, which picks the branch synchronously (the play-request
  restart the dialog serves; for a restore, a pending file attempt of the playback scope, and
  none yet that accepts the gesture starts nothing; else the ordinary branch, which restarts the
  context itself) and issues that resume before it returns. Its `finish`, once the dialog has
  closed, waits 1 s for that resume (the ordinary branch, while its own resume is still in flight,
  up to 5 s more since App 9.0.42), waits for the play-request clock requirement (5 s at most;
  the dialog's AbortSignal and currency end it), probes the clock, retires the play-request
  attempt and arms the next PLAY's clock check, commits through the caller's confirm (RO-36) or
  the owner's own, runs the playback scope's second step, or prepares a play-request restart for
  a frozen clock, which `app.ts` queues. When the dialog no longer acts and the page is hidden
  as that preparation answers, the branch gives the restart up as the play-request branch gives
  its attempt up, so the return is not deferred to a restart no dialog shows (F-2502). The
  suspension it leaves goes to the return's inspection, or, where its statechange comes after
  the suspend promise (the order Chromium ran in the browser lab), to the playback scope as an
  interruption of the playing file, or is undone by the retired-suspend cleanup when it lands on
  a visible page; a PLAY whose clock check is sampling that incident at the give-up stops with
  no notice, as a check does that a hidden moment interrupts. An ending of the dialog on a
  visible page leaves the restart to the PLAY or the dialog that follows.
  The ordinary branch carries no playback-scope attempt
  (Phase 7 7C-K8; it was Known gap C1-I6): it cancels a pending one before the resume (one still
  parking the context too, whose late suspend the ledger undoes), a failed PLAY's retry so the exact failed PLAY owns the gesture, and since
  App 9.0.42 (the owner's decision of 2026-11-10) a restore too, which takes the branch only
  while no file attempt is pending, so an attempt for other playback can neither park the
  context again under the dialog's clock check nor wait on, and the restore realigns. `app.ts` keeps the primer, the slot
  flag, the follow-up queue, the claim, the dialog itself, RO-51, the retry and its own
  `audio-recovery-gesture` rejoin.
  The open dialog stays one dialog until its tap: a newer request for the same output takes its
  place inside it (`serveWithOpenAudioRecoveryDialog` in `app.ts`), which a Standard guest needs
  because each ping reply starts the file again and fails while the browser refuses the audio.
  The tap serves the newest request that is still current, a failed start before a restore;
  when none is, or the request is a guest's start of a file that already plays, it restores the
  output and starts nothing by itself (`resolveAudioRecoveryTap`). The dialog is withdrawn when
  its output is gone, paused or replaced, and when the sound is back: the owner's
  `audio-context-recovered` rejoin, or a newer start that played (`ui:loop-start`), with its
  request no longer current, the context running and no attempt of either scope left. A hidden
  page alone never withdraws it. A tap whose resume is refused, or gives no answer within the
  dialog's 5 s limit, answers `not-running` from the ordinary and the playback-scope branch, and
  the dialog shows the same request again, once per tap; a playback-scope resume that lands
  within that limit is verified by the owner with no new dialog. The play-request branch still
  retires its attempt at the limit. The owner may ask once more after each visible return for an
  interruption whose automatic resume stays refused (`blockedResumeReported`), and a clock-stall
  attempt whose parking landed on a hidden page keeps its one notice for that return
  (`emitPreparedRecovery`).
  A system-audio share this device receives plays through the same context, so the playback scope
  serves it as it serves a queue file, under the mode `system-audio` (its own share plays outside
  this context and has no attempt): a resume while hidden, the report of a refused one at the
  resume's deadline, the clock check, the recovery dialog and its tap, and the holding. It differs
  in three ways. The return inspection in `output-health.ts` reads a file's source, so for a share
  the binding looks itself on each visible return (`recoverReceivedShare` for a parked context,
  `checkReceivedShareClock` for a running one, one no-resume probe). A reception that starts on a
  parked context is an interruption, and its end retires the attempt. The recovered rejoin only
  withdraws the dialog: live audio has no room position, so `src/player/local-output-rejoin.ts`
  ignores that mode.
  Since Phase 7 7C-3 a local-file PLAY's foreground clock check is the owner's too:
  `src/player/transport.ts` asks `checkForegroundClockBeforeFileStart` with its currency (the
  recovery intent, the play invocation and the output; the incident's own is read first), which
  answers null at once when no incident is pending (the PLAY awaits nothing), else samples the
  one incident a return armed: it consumes it on a healthy clock, has the play-request restart
  park the context for a frozen one and answers with that preparation, and keeps it on an
  inconclusive sample. Transport keeps the notice, its generation and retry, and the one intent
  read after the preparation.
  The return's inspection (`output-health.ts`) samples the same incident and consumes it only on
  a healthy clock, marked as proved, which also answers a PLAY still sampling it (a track or a
  seek that starts right after the return); an inspection that proved nothing, because the track
  changed or paused under it, leaves the incident to that PLAY or the next one.
  Since App 9.0.850 (owner decision 2026-12-01) that check has a rule for a hidden page, which
  its probe cannot sample: a server-committed PRO start goes on when the context runs and its
  clock kept up with the wall clock over a recent window (`admitHiddenFileStart`), within
  `BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS` plus
  `AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE` of the window, and keeps the incident for the visible
  return. The window runs since the hidden edge or the last hidden check over a window of at least
  `AUDIO_HIDDEN_START_MIN_WINDOW_MS` (1 s), which moves the incident's hidden start sample to its
  own reading whatever it answered, so one loss of audio time (a call, a step of the wall clock, a
  long route change) stops only the start that saw it and any start less than a full window after
  that refusal (the controller's catch-up), and the next start a reconcile later goes
  on (measured from the hidden edge for the whole screen-off time, such losses added up and
  stopped every later start until the screen came on; App 9.0.850 review). A shorter window
  leaves the sample where it was, so a chain of quick starts on a frozen clock cannot slide it
  forward, and after a refusal the next start needs a full window, over which a frozen clock
  falls a whole window behind. A start it lets through also moves the incident's hidden sample,
  which the visible return's continuity test reads (`getHiddenContinuityGapSeconds`), so that
  test measures the output the start began; a refusal leaves it. A frozen clock, a loss past
  that budget, an incident with no hidden sample and every other PLAY stop as before, and a
  suspended or interrupted context still answers not running. Every server-committed
  PRO start reaches the file through transport's `applyProPlaybackFileCommit` (a PLAY or a seek,
  the restart after a re-entry, a reconcile on a heartbeat, a Sync), which passes
  `hiddenStart: 'continuous-clock'` (`FileStartHiddenPolicy`) through `play()`.

  Since App 9.0.851 (owner request 2026-12-02, background playback in Standard rooms) a Standard
  room's starts pass it too:
  - the host's start-and-publish primitive `startHostFileAndBroadcastPlay` in
    `src/player/transport.ts` while it owns the canonical timeline (RO-06: its natural advance,
    repeat-one, a seek, a toggle, a skip and the lock-screen controls; guests' file commands stay
    refused before dispatch while the host is hidden, `refuseWhileHostHidden`);
  - the guest's authoritative PLAY (`handlePlayMsg` in `src/player/playback.ts`);
  - its two decode completions (`src/player/decode.ts`, RO-11's consumers);
  - every SYNC_PONG start (`startFileSyncAttempt` in `src/network/sync.ts`: the bootstrap, the
    initial re-lock, hard and soft resyncs, and so the realignment a lock-screen PLAY asks for).

  Playback outside a room, the guided demo's own starts in `src/demo/mode.ts` (the demo host's
  starts and a demo guest's DEMO_PLAY), the host's output-only refresh, the manual offset replays
  and a failed PLAY's retry pass none and stop while hidden, as before. A demo guest's ping
  replies go through `startFileSyncAttempt` as a Standard guest's do, so since App 9.0.851 a
  hidden demo guest whose DEMO_PLAY start stopped still starts its host's demo track from the
  next reply on a clock that kept running; the demo host's own next track still stops.

  A refused Standard guest start is tried again by a later ping reply (the bootstrap, or a
  correction once the room runs ahead), with no new flow. A refused Standard host start is not
  retried, so its room waits at that track until the host plays again, the lock-screen PLAY
  included.

  A Standard guest without playback control that pauses from the lock screen or a hardware media
  button (a Media Session Pause) pauses only its own phone (`setLocalFilePaused`). That local
  pause holds, as on a visible page, until its own Play, the host's next PLAY or next PAUSE for
  the current item, or a reconnect clears it (`handlePlayMsg` and `handlePauseMsg` in
  `src/player/playback.ts`, `resetSyncClockRuntime` in `src/network/sync.ts`). Since App 9.0.851
  the start that follows also goes while the page is hidden on a clock that kept running: a
  locked phone that paused plays again from the host's next PLAY (a seek, the next track) or,
  after a reconnect, from the next ping reply, without being unlocked.

  Since App 9.0.851 (owner answer 2026-12-02) the window also starts again at a hidden resume
  after a loss past that budget (a call, an alarm or a long route change took the context out of
  running, and the OS, the owner's own resume of a playing file or a PLAY's wake brought it back
  while the page stayed hidden): the binding's statechange judgement hands each hidden `running`
  state to `restartHiddenStartWindowAfterLoss`, which measures with the check's own budget
  (`hiddenStartClockKeptUp`) and moves the incident's hidden start sample to that moment, not
  kept up, as a refusal does. The first start a full window after the resume then goes on: a
  Standard host's next track, which nothing retries (its room fell silent at the next track
  before), and in a PRO room the next commit, which waited for a reconcile before. A clock still
  frozen after the resume falls a whole window behind by then and stops; a loss within the budget
  leaves the sample, so a brief suspension delays no start; the hidden sample stays, so the
  visible return still measures the loss. A resume that dispatches no `statechange` moves
  nothing, and the refusal rule covers it as before.

  Since App 9.0.850 the owner also keeps a room's output from going fully silent (the output
  keepalive, `syncOutputKeepalive` in `context-recovery.ts`): while a binding has seated its
  context (`bindAudioContextInterruptionRecovery`, which the engine calls once the start tap's
  audio activation has resumed the context, the first user-gesture audio start) and a room
  session is active, one sine at `AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ` through one gain at
  `AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS` plays straight into that context's destination, past the
  effects, the analyser and every tap. The room context is the PRO session's projection: the
  PRO runtime (`src/pro-room/runtime.ts`) writes a PRO room through `setRoomContext` from its
  entry, keeps it through an in-room re-entry and resets it through `resetRoomContext` when the
  session ends (its `cleared` observer: a leave, a terminal end, a re-entry that fails), and the
  session leave in `src/network/peer.ts` resets it too. Since App 9.0.851 a Standard room session
  counts too (`isStandardRoomSessionActive` in `src/rooms/authority.ts`: the host's started
  session with a Standard room code, or the guest side from its join until it leaves, host
  reconnects included). A Standard room never writes the room context, which keeps its idle
  projection, so the binding observes both through `subscribeRoomAuthorityLifecycle` (the room
  context, `network.appRole`, `network.hostConn`, `network.sessionCode`, `setup.sessionStarted`)
  in place of the room context alone. It stops when the room session ends, at pagehide (and
  plays again at a pageshow or a visible return while the room lasts: a stalled iOS navigation
  can bring the same document back with only a visible `visibilitychange`, as
  `src/core/session-reset.ts` handles), when its binding is disposed and when its context
  closes; the next binding seats it on a new context. It never
  resumes or suspends the context: a context parked for a recovery tap stays parked, its nodes
  play again whenever their context runs, and UI sounds keep their own graph and their own ask
  before they wake the context. It never runs outside a room session: playback with no room, a
  host before its Start, a guest before its join finishes and a PRO room's leftover projection
  after its context reset do not count.
  Since Phase 7 7B-6, when a PLAY clears a local pause and the attempt it resumed was for the
  output that pause stopped (which can never prove its clock), the owner retires that attempt and
  arms the next PLAY's clock check unless one is pending for the context (since 7C-1 in the second
  step), and the PLAY rejoins the room itself (owner answer Q12).
  `src/audio/ui-sounds.ts` asks first whether an owner holds the context for a tap
  (`isAudioOutputRecoveryHolding` in `context-recovery.ts`, which asks the play-request owner's
  `playRequestHolding` when called; Phase 7 7B-3) and, while one does, makes
  no sound and wakes nothing; otherwise it resumes the context, only while it is not running, on
  a trusted pointerdown or Enter or Space keydown and before it plays a UI sound. An owner holds
  it for an attempt it still holds, for a local file and a current identity, that is parking the
  context for its dialog's tap, parked for the tap of a dialog that has it, or resuming from that
  tap; never for an OS interruption waiting for its automatic resume or a YouTube attempt (the
  [ownership record](audio-context-ownership.md), Decision 6). Since Phase 7 7A-1 every phase
  write goes through a funnel (one per flow until 7C-5 and one since, `setAttemptPhase` in
  `context-recovery.ts`), and `src/audio/output-recovery-counters.ts` observes the resource for
  `/debug sync`: an observer, not an owner. The owners (since Phase 7 7C-2 also for the recovery
  dialog's own resume and its two waits), the recovery dialog in `app.ts` and UI sounds report
  events to it (each
  native resume by its source, native suspends, every deadline race with whether its timer won,
  clock verification waits entered and left, refused taps, dialog requests, recovered rejoins); it
  keeps monotonic counts and no copy of owner state, and it calls the read-only queries the owners
  register (the ledger's live suspend lease on a context, one at most since 7B-4; an attempt
  waiting for a tap: since 7B-3 each owner's holding answer, so a UI sound resume while waiting
  stays 0) at the moment it counts.
  `context-recovery.ts` carries the `Resource owner: RO-01` header.

- **Target single owner:** reached in Phase 7 7C. `src/audio/context-recovery.ts` is the only
  owner of the recovery protocol (the suspend lease, the `statechange` dispatcher, the gesture
  resume and the clock check), and only the owner suspends natively. `src/audio/context.ts` holds
  the singleton and three primitives: the gesture restart the owner uses
  (`restartAudioContextFromGesture`), and for allowed requesters `ensureRunning` and the probe's
  resume (`probeAudioContextHealth`). UI sounds ask, then wake. The rules are accepted in
  [AudioContext ownership](audio-context-ownership.md).
- **Allowed requesters:** `ensureRunning` callers (transport, decode, engine) wake a context that
  is not running without asking; when an attempt holds it, that owner's re-suspend rule parks it
  again (the play-request attempt's since Phase 7 7B-2; kept by owner answer Q10).
  `probeAudioContextHealth` (defined in `context.ts`; called from `output-health.ts` and
  `context-recovery.ts`, there three times from Phase 7 7C-2 until 7C-5, after 7C-1 took the
  lock-screen PLAY's check from `media-session.ts` and 7C-2 the recovery dialog's from `app.ts`,
  and once since 7C-5, the owner's one probe site, its automatic and second-step checks included;
  since 7C-3 the dialog's no-resume probe also serves a local-file PLAY's foreground clock check,
  which `src/player/transport.ts` asks the owner for and no longer probes itself) resumes only for
  its one `attemptResume: true` caller, the return check in `output-health.ts`, after both of
  that file's ownership checks report no attempt. From App 9.0.863, `app.ts` also asks for that
  check after file selection or cancellation on the same playing file and source. From App
  9.0.864 a pending picker check follows a committed Standard host source replacement from
  verified context recovery (RO-10) while the previous source and file identity still match. It
  also follows a guest's replacement, and in a PRO room the new source of the same track in the
  same room.
  A background
  return takes priority. A pending interruption stays with `recheckInterruptedFileOutput` in
  `context-recovery.ts`. The same owner's automatic resume deadline now also covers a blocked
  queue file. A trusted Play on a paused iOS queue file uses the same media primer as the dialog
  and requests one check of the started source, without another native resume from the UI.
  The dialog and media session call the owner's gesture functions. UI sounds ask the owner
  first and wake the context only while no
  owner holds it for a tap (Phase 7 7B-3).
- **Lifecycle operations:** native `resume()` (in `context.ts` for `ensureRunning`, the probe
  and the gesture restart; in `context-recovery.ts` the automatic resume with nothing playing and,
  since Phase 7 7C-4, the recovery resume for every attempt of either owner and the
  retired-suspend cleanup's, in `context.ts` from 7B-5 until then; and in `ui-sounds.ts`) and
  `suspend()` (since Phase 7 7B-4 only the ledger's, in `context-recovery.ts` since 7C-4),
  suspend lease create, settle and abandon, the late-suspend fence, clock-health arm and consume,
  confirm, retire and cancel; since App 9.0.850 a hidden start check's moves of the incident's two
  hidden samples (since App 9.0.851 also a hidden resume's move of its hidden start sample after a
  loss past the budget), and the output keepalive's start (an `OscillatorNode`
  and a `GainNode` created, connected straight to the destination and started) and stop (the
  oscillator stopped and both disconnected), with no native `resume()` or `suspend()` of its own.
- **Deadline owner:** `src/audio/context-recovery.ts`, for every attempt. Each scope times its
  own suspend preparation (500 ms). Since Phase 7 7B-4 the suspend ledger times the suspend
  itself for both, its lease watchdog (750 ms) and the late fence after it (250 ms): either
  scope's second suspend comes after the fence, about 1,000 ms after the first, and two lost
  suspends end the attempt at about 1,750 ms (the playback scope's came at 750 ms and ended at
  1,500 ms before). Since 7B-5 the one recovery resume times every attempt's resume (750 ms: the
  gesture's, and the playback scope's automatic one). Fix lane G7: once that deadline has
  returned the gesture caller, the playback scope verifies a late `running` itself (its
  promotion of the late resume, since 7B-5 however the running state arrives), and its visible
  edge verifies an attempt of either cause still awaiting clock verification
  (`continueRecoveryInForeground`). Both use the owner's existing automatic probe, with no new
  timer. Since 7C-2 the owner also times the recovery dialog's 1 s wait for its tap's flight and
  its wait of at most 5 s for the clock requirement, which `app.ts` timed before; since 7B-5
  that wait ends on the owner's answer, not on a 50 ms poll. The App 9.0.850 and 9.0.851
  additions add no timer: a hidden room start's check answers at once, a hidden resume starts its
  window again inside the binding's statechange judgement, and the keepalive runs until a change
  stops it.
- **Timing-constant home:** the leaf `src/audio/context-protocol.ts` since Phase 7 7A-2 (C1-I1),
  one named export per value: `AUDIO_RESUME_DEADLINE_MS` (`ensureRunning` and a probe that may
  resume), the probe's `AUDIO_CLOCK_SAMPLE_MS` and `AUDIO_CLOCK_MIN_ADVANCE_SECONDS`, both
  owners' `AUDIO_SUSPEND_PREPARE_DEADLINE_MS`, the suspend ledger's `AUDIO_LATE_SUSPEND_FENCE_MS`,
  `AUDIO_SUSPEND_WATCHDOG_MS` and `AUDIO_SUSPEND_MAX_ATTEMPTS` (the second suspend at about
  1,000 ms and the give-up at about 1,750 ms are their sums, not values of their own),
  `AUDIO_RECOVERY_RESUME_DEADLINE_MS` (the gesture's resume, and the playback scope's automatic
  one), `AUDIO_RETIRED_SUSPEND_CLEANUP_DEADLINE_MS`, and the recovery dialog's waits after its
  tap (`AUDIO_RECOVERY_GESTURE_WAIT_MS`, `AUDIO_RECOVERY_CLOCK_REQUIREMENT_WAIT_MS`), which the
  owner times since Phase 7 7C-2 and `app.ts` before (the 50 ms poll's value left with the poll in
  Phase 7 7B-5). The three 500 ms values keep their own names. Since App 9.0.850 it also holds
  `BACKGROUND_FILE_OUTPUT_CONTINUITY_TOLERANCE_SECONDS` (0.25 s, moved from
  `src/audio/output-health.ts`, which imports it for its rejoin test on the visible return, as
  the owner does for a hidden room start and, since App 9.0.851, a hidden resume), the hidden
  start check's `AUDIO_HIDDEN_START_MIN_WINDOW_MS` (1 s: the shortest window that moves its point,
  and the window a start needs after a refusal or, since App 9.0.851, after a hidden resume that
  ended a loss past the budget) and `AUDIO_HIDDEN_START_CLOCK_RATE_ALLOWANCE` (1e-3 of
  the window on top of the tolerance, for crystal drift, a time daemon's slew and scattered
  render underruns over a long track or pause), and the output keepalive's
  `AUDIO_OUTPUT_KEEPALIVE_FREQUENCY_HZ` (20 Hz) and `AUDIO_OUTPUT_KEEPALIVE_LEVEL_DBFS` (-80 dBFS,
  a gain of 1e-4 the owner derives), with the reasoning for both beside them: inaudible at
  maximum volume on phone speakers, earphones and Bluetooth speakers (about 28 dB under the
  threshold of hearing at 20 Hz even at a pessimistic 130 dB SPL for full scale in the ear), no
  DC offset, and never exact zero, a 16-bit stage included. The
  leaf also holds the one prepared-state predicate both owners read, `isAudioContextPrepared`. It
  is not `src/audio/constants.ts` because that file sits in another eager chunk than `context.ts`
  (importing it there moved every audio constant across the chunks), and none of it may move into
  `context.ts`, which test files replace with factories.
- **Anchor tests:**
  - Supersession: `src/audio/__tests__/context-recovery.test.ts` "does not transfer a gesture
    recovery after the playback identity changes"; `src/audio/__tests__/context-health.test.ts`
    "keeps a retired late gesture resume inert against a successor restart".
  - User pause/stop: `context-recovery.test.ts` "drops a pending rejoin when the room pauses
    during interruption"; `src/audio/__tests__/audio-context-ownership.test.ts` "a user pause
    before a late resume settles retires the attempt" (G7);
    `src/player/__tests__/media-session-lock-screen-pause.test.ts` (a lock-screen PAUSE, then
    PLAY, with an interruption pending; Phase 7 7B-6).
  - Teardown: `context-recovery.test.ts` "does not transfer a late gesture recovery after its exact
    binding is disposed".
  - Visibility: `context-recovery.test.ts` "never calls native resume while hidden without active
    playback"; `audio-context-ownership.test.ts` "a late resume … that settles while hidden is
    verified on the visible edge" (G7).
  - Both scopes and UI sounds together (Phase 7 T0): `audio-output-recovery-boundary.test.ts`,
    `audio-output-recovery-holding.test.ts` and `audio-output-recovery-parity.test.ts` in
    `src/audio/__tests__/`, over the owners with no module mocks.
  - The recovery dialog's tap through the owner (Phase 7 7C-2):
    `src/audio/__tests__/audio-output-recovery-dialog.test.ts` (each branch's native resume
    inside the call, where the dialog's currency is read, the waits, the retirement and re-arm,
    the one commit, the answer for a tap whose resume is refused or never lands, and the
    `/debug sync` counts of each tap).
  - What a visible return owes a playing file whose dialog never opened or stayed unanswered:
    `src/audio/__tests__/audio-output-recovery-return.test.ts`, which also has the rows of a
    received system-audio share (hidden resume, refused resume, frozen clock, a start on a parked
    context, the share's end, this device's own share).
  - A restore's tap while a YouTube attempt waits after the room switched to a file (Phase 7
    7C-K8): `src/audio/__tests__/audio-output-recovery-restore-tap.test.ts` (the tap retires no
    attempt, the owner's identity check retires it once the context runs, and the tap's
    `/debug sync` counts, in three orders of its resume's `statechange`).
  - A local-file PLAY's foreground clock check (Phase 7 7C-3):
    `src/audio/__tests__/audio-output-recovery-file-start.test.ts` (the owner's answer for each
    probe reason, the incident it consumes or keeps, the currency it reads, and that its probe,
    which the dialog's check after its tap shares, resumes nothing) and, over the
    real transport, `src/player/__tests__/output-recovery-play-counts.test.ts` (the `/debug sync`
    counts, notices and native calls of each path) beside
    `output-recovery-transport-boundary.test.ts`.
  - A start while the page is hidden (App 9.0.850): the describe 'a local-file start while the
    page is hidden' in `audio-output-recovery-file-start.test.ts` (a server-committed PRO start
    proceeds on a running clock that kept up since the hidden edge and keeps the incident, which
    the visible return then samples; it stops on a frozen clock, just past the tolerance, with no
    hidden sample and when its caller went stale; a later start measures from the start the check
    let through; a PLAY with no hidden policy stops; a suspended or interrupted context answers not
    running),
    the describe after it, "a hidden start's clock check over a recent window" (every track of an
    hour in a pocket with a loss under the tolerance each; a step of the wall clock and a lost
    stretch of audio time that stop only the start that saw them, with the visible return's
    measure kept from the last start let through; a full window after a refusal; a clock frozen
    after a start, and a chain of quick starts on it, that never start again; three hours on a
    clock 100 ppm slow with a fifty-minute pause, measured on the return from the last start; the
    rate allowance's bound over an hour), and over the real transport the describe 'a local-file
    start while the page is hidden' in
    `src/player/__tests__/output-recovery-transport-boundary.test.ts` (a PRO COMMIT starts its
    source while hidden with no notice and no native call; two hidden COMMITs, each after a loss
    under the tolerance, both start and the visible return asks no rejoin; a PLAY with no hidden
    policy and a PRO COMMIT on a frozen clock stop). Visibility is the case itself.
    Since App 9.0.851:
    - over the real transport, the Standard host's start (`startHostFileAndBroadcastPlay`) starts
      and publishes PLAY once on a running clock;
    - it stops and publishes nothing on a frozen one, and goes a full window after the clock runs
      again;
    - two such starts, each after a loss under the tolerance, both go, and the return asks no
      rejoin;
    - the primitive outside a room session still stops: with no room role, as a host before its
      Start tap and in a PRO room's leftover projection (its policy follows owning the canonical
      timeline, not the host role);
    - the callers' policy rows in `src/network/__tests__/sync.test.ts`,
      `src/player/__tests__/playback-replay-resync.test.ts` and
      `src/player/__tests__/decode.test.ts`;
    - `src/player/__tests__/standard-background-playback.test.ts`: a hidden host's natural advance
      starts the next track and publishes it, a frozen clock leaves it prepared, and a locked
      guest's realignment starts while locked;
    - the window that starts again at a hidden resume after a loss past the budget (owner answer
      2026-12-02): in the describe "a hidden start's clock check over a recent window", after a
      call the context resumed from a room start a full window later goes on and one a
      millisecond sooner stops, the owner's own hidden resume of a playing file included; a
      context the OS resumes on a clock still frozen never admits one; a suspension within the
      budget leaves the window and one just past it starts it again; over the real transport a
      PRO COMMIT and a Standard host's start a full window after such a call start their source,
      the host's publishing PLAY once, with no notice and no native call; and in
      `standard-background-playback.test.ts` a hidden host whose track a call interrupts still
      advances to the next track at the natural end and publishes it.
  - The room output keepalive (PRO App 9.0.850, Standard App 9.0.851):
    `src/audio/__tests__/audio-output-keepalive.test.ts`. Supersession: the next binding's new
    context takes it and the old one is left at once. Teardown: the room left, pagehide (pageshow
    plays it again while the room lasts, and so does a visible return with no pageshow, the next
    PRO room joined after it included), the binding disposed, the context closed. Visibility: it
    plays on while the page is hidden and through a suspend and resume of its own context, and
    never wakes a context parked for a recovery tap. Visibility (Standard): it plays on while
    hidden, between tracks and while paused. User pause or stop: none, by design (a paused room
    keeps it). It starts only once the binding exists in a room session: a PRO room; a Standard
    host from its started session with a room code; a Standard guest from its join, keeping one
    keepalive through a host reconnect. It never starts outside a room session. It goes straight
    into the destination, plays its level and frequency, and leaves UI sounds alone.
  - The two attempt scopes on one context (Phase 7 7C-5):
    `src/audio/__tests__/audio-output-recovery-attempt-type.test.ts` (retiring either scope's
    attempt leaves the other current; each scope's phase changes counted once; a clock-stall
    attempt whose clock stays frozen after its tap; a late suspend with no binding seated).
  - The owner's one test seam (Phase 7 7C-4): the restart's sub-steps that no public route
    reproduces (arm, prepare, prepare after a clock stall, the gesture resume, the clock
    requirement and its wait) and the retired-suspend cleanup are module-private, and the owner
    tables' one driver (`src/audio/__tests__/__helpers__/audio-output-owners.ts`) and the rows that
    call a sub-step themselves, Known gap rows included, read them through
    `ownerSubStepsForTests` in `context-recovery.ts`, so those rows stay byte for byte while the
    names stop being exports. An implementation choice inside the plan (2026-11-08): the
    dead-export check counts a /ForTests$/ name as a sanctioned seam, so its fully-dead, test-only
    and self-only counts keep zero headroom. No production file may name the seam
    (`src/audio/__tests__/audio-output-recovery-test-seam.test.ts`).
  - Missing: no unit test loads `app.ts`; the recovery dialog's own half (its slot, follow-up
    queue, retry and rejoin) is pinned only in a browser, by the local Chromium lab
    `e2e/audio-lab/output-recovery.lab.ts`, with the counts around each tap in
    `e2e/audio-lab/output-recovery-counts.lab.ts` (never in CI), and by the CI specs
    `e2e/back-navigation.test.ts` ('a required audio recovery dialog survives Back'),
    `e2e/background-resume.test.ts` and `e2e/demo-output-recovery.test.ts` (one dialog through a
    guest's ping replies, its withdrawal when a reply brings the sound back, a room change while
    hidden, a refused tap, and a received system-audio share).
- **Status:** `owner-in-place` since Phase 7 7C-7 (2026-11-10), which records the end state of
  the third train: `src/audio/context-recovery.ts` is the one owner of the recovery protocol and
  no independent second machine is left. A context has one suspend lease and one late fence
  (`suspendLeases`, `requestAudioContextSuspend`) and one `statechange` dispatcher
  (`stateDispatchers`; one listener per context in `audio-context-ownership.test.ts` and
  `audio-output-recovery-boundary.test.ts`); the attempts have one type and one phase union
  (`RecoveryAttempt`, `RecoveryPhase`, written through `setAttemptPhase`), one gesture resume
  (the recovery resume, `requestAudioContextResume`), one clock-requirement query
  (`getPlayRequestClockRequirement`; the playback scope's query
  that promoted when read went in 7C-1) and one prepared-state predicate
  (`isAudioContextPrepared` in `context-protocol.ts`). The changes that removed the last
  independent machine, with their tests: 7C-5 gave both flows one attempt type (the seven rows
  of `src/audio/__tests__/audio-output-recovery-attempt-type.test.ts`), and 7C-K8 left the
  ordinary dialog branch carrying no attempt (the row of `audio-output-recovery-dialog.test.ts`
  'a restore while a YouTube attempt waits after the room switched to a file: the ordinary
  branch carries no attempt, and its clock check answers recovered (Phase 7 7C-K8)', and the
  rows of `src/audio/__tests__/audio-output-recovery-restore-tap.test.ts`).
  Phase 7 (one lease, one `statechange` dispatcher, owner gesture
  functions, UI sounds yield); its first train took over the app part of Phase 0d, the shared
  recovery timing and the prepared-state predicate (C1-I1, 7A-2), and it counts the recovery on
  the device for `/debug sync` (7A-1). Its second train changes the behaviour the owner approved
  ([Phase 7 train 7B report](phase7-7b-audio-recovery-behaviour-2026-11-05.md)): the play-request
  attempt parks again after an outside resume since 7B-2, UI sounds yield since 7B-3, one suspend
  lease and one `statechange` dispatcher per context since 7B-4, and one recovery resume for both
  owners with the dialog's wait on the owner since 7B-5, kept in `context.ts` until 7C-4 moved
  them into the owner; one lock-screen PLAY after a local pause rejoins since 7B-6. Fix lane G7.
  Its third train moves the protocol behind the owner with no change users see or hear apart from
  7C-K8: since 7C-1 the playback scope's gesture recovery for the dialog and Media Session; since
  7C-2 the recovery dialog's tap, its three branches and its two waits; since 7C-3 a local-file
  PLAY's foreground clock check; since 7C-4 the play-request restart, the suspend ledger, the
  dispatcher and the recovery resume, moved byte for byte from `context.ts`; since 7C-5 the two
  flows' attempts are one type with one phase union and funnel, one rule for whether the owner
  holds an attempt and one retire by token, each scope keeping its own slot and generation; and
  7C-K8, its one intended change (the owner's decision of 2026-11-07), lets a restore's ordinary
  branch carry no attempt (it was Known gap C1-I6).
  App 9.0.850 (owner decision 2026-12-01, complete background playback in PRO rooms) extends the
  one owner and adds no second machine: the hidden-start rule is a branch of the owner's clock
  check (its recent window moves only the incident's own samples, with no timer), and the output
  keepalive is a part of the owner's binding with no timer, no attempt and no native call; the
  guard's counts are unchanged.
  App 9.0.851 (owner request 2026-12-02, background playback in Standard rooms) extends the same
  owner: more callers pass the existing hidden-start policy, the hidden start's window starts
  again at a hidden resume after a loss past its budget (owner answer 2026-12-02; a branch of the
  binding's statechange judgement that moves only the incident's own sample), and the keepalive's
  room test reads one more lifecycle query through the existing seam. No second machine, timer,
  attempt, native call or timing value is added, and the guard's counts are unchanged.
  Exceptions RO-36, RO-44; RO-37 was deleted with 7C-7 (Phase 7 train 7C): since 7C-2 a failed
  PLAY's retry cancels a pending attempt inside the owner and carries none, by the owner's carry
  type until 7C-K8 left the ordinary branch carrying no attempt. The guard counts the native calls per file
  (CHECK 6; since 7B-4 `context-recovery.ts` calls no native suspend, and since 7B-5 one native
  resume, its automatic resume with nothing playing; since 7C-4 `context.ts` 3 and
  `context-recovery.ts` 4, a rise on the owner's side, as the ledger's suspend, the recovery
  resume and the cleanup's resume moved there with their code) and, since Phase 7 T1, the callers of
  `ensureRunning`, `restartAudioContextFromGesture` and `probeAudioContextHealth` per file beside
  it (since 7C-1 the probe's in `media-session.ts` none, and since 7C-2 in `app.ts` none and in
  `context-recovery.ts` 3: the lock-screen PLAY's and the dialog's checks moved into the owner, a
  rise on the owner's side; since 7C-3 in `transport.ts` none and 4 in all, the owner's still 3:
  the PLAY's check uses the dialog's no-resume probe; since 7C-5 the owner's 1 and 2 in all: its
  automatic and second-step checks use that probe too; since 7C-2 the gesture restart's one caller
  is the owner's dialog branch, `context-recovery.ts` 1 and `app.ts` none); from 7B until 7C-4
  also those of the recovery resume, the retired-suspend cleanup and the suspend ledger then in
  `context.ts`, through which `context-recovery.ts` made its resumes and its suspend. 7C-4 made
  those three module-private in the owner, where no production file can call them, and dropped their
  entries. So a new requester of a resume or a suspend needs an entry and this record's update.

### RO-02 YouTube Standard shared start

- **Resource:** the single YT.Player (held in `src/youtube/_state.ts`) during a Standard-room
  shared start: mute, load, pause, seek, unmute, play.
- **Current owners/flows:** the zero-start controller `YouTubeZeroStartController`
  (`src/youtube/zero-start.ts`, phase union `YouTubeZeroStartPhase`); the guest local recovery
  (since Phase 6 6D-1 the class `GuestZeroStartRecovery` in `src/youtube/zero-start-recovery.ts`,
  [RO-33](#ro-33-guest-youtube-recovery-stays-its-own-owner), which `player.ts`'s
  `onFallbackRequired` hands each start, with its fence, the run's audible lead, the desired audio
  and the target resolvers; `player.ts` keeps its managed timer and its claim flags, and the
  class sets no timer and reads no run snapshot); the host legacy recovery (since Phase 6 6D-2
  the stage `HostZeroStartRecovery` beside it in the same file, which `player.ts`'s
  `onHostFallbackRequired` and its replacement fallback hand each start; `player.ts` keeps its
  managed timer, its fence, its audio capture and its hand-off to the legacy rendezvous, and the
  stage sets no timer and reads no run snapshot); the legacy rendezvous `scheduleYtAutoSync`
  (`player.ts`). Their tokens stay three named ones, never merged: each recovery class's own
  generation and the replacement fallback's token in `player.ts`; the ledger keeps no epoch
  (live queries only, since 6B), so no claim transition moves one. They retire each other
  directly, and `iframe.ts` asks them in a fixed order
  whether one consumes an iframe player state: the PRO arm, the run, the recovery, then the legacy
  rendezvous's local start hold on a Standard host. Since Phase 6 6C-1 (C2-6) that order is the
  state router (`routeYouTubeStartPlayerState`): one decision per start claim kind, in the same
  order and with the same short-circuit, after the stale reused-feedback check, and a claim kind
  without a decision there does not compile. `local-offset.ts`'s `toCanonicalYouTubeTime` reads the
  Standard host's held room time through one merged pending-start read (the legacy local start,
  then the run's scheduled start), which nothing else reads, while the pending-start predicate
  `isStandardHostYouTubeLocalStartPending` and its six readers (the router, the native-control
  protected owners, the seek's mid-sync check, the host's play/pause toggle, `sync.ts`'s host
  heartbeat state and the manual-offset runtime) stay the legacy hold's alone. Since Phase 6
  6D-3 (C2-12) that legacy hold, the Standard host's local start wait (a local target before 0:00
  holds the speaker paused there while the room time runs), is one primitive in `player.ts`:
  `beginStandardHostLocalStart` takes the start instant and the held room time, installs the
  reader `local-offset.ts` answers from before the pause, and returns the step that arms the
  `'yt-host-local-start'` release; `retireStandardHostLocalStart` retires that timer and the
  reader, and the legacy rendezvous's own retire (`retireYouTubeAutoSync`) calls it beside its
  Stage-2 wait. The legacy claim still registers the Stage-2 wait alone, because no derived query
  reads the local start. Standard host only: the PRO direct COMMIT's wait (a promise its cancel
  resolves), the guest recovery's release and the run's and the PRO arm's release delays keep
  their own waits.
  Since Phase 6 6B-1 (C2-5) the start ledger `src/youtube/start-ownership.ts`
  (`Resource owner: RO-02`, [design](youtube-start-ownership.md)) composes them for readers:
  `player.ts` registers each owner's live queries as a claim (`registerYouTubeStartClaim`: the
  run's in-flight, protocol and hard-mute queries; the recovery's active and pending flags, which
  the guest fallback and the host legacy recovery share; since 6B-2 the legacy rendezvous's Stage-2
  wait, from `player.ts`'s own `'yt-auto-sync'` timer; the PRO arm's
  `proYouTubeAuthorityOwnsHardMute`), and the derived queries call them when asked. The ledger
  keeps no answer, subscribes to nothing and emits nothing, so it is not a second machine on this
  resource; the PRO arm's `onPhaseChange` stays unwired in `iframe.ts`. Since Phase 6 6B-2 (C2-7)
  every start-ownership reader asks the ledger, and the composite `isYouTubeZeroStartSyncOwned`
  and the runtime bridge's two recovery hooks are gone. A guest whose prepare failed shows the
  loading mark until the room's COMMIT, an ABORT or the end of the prepare budget: the run keeps
  that wait (`awaitsCommit`, on its own timers), and `player.ts` answers the bridge's hook for it
  with a third facade, `isYouTubeZeroStartAwaitingCommit` (CHECK 12 counts 3 facade uses). It holds
  no iframe, so it is no claim and no second machine ([design](youtube-start-ownership.md#the-loading-mark-of-a-silent-start)).
  The PRO direct commit
  (`applyProPlaybackYouTubeCommit`) and the replacement fallback also start this player; PRO arming
  is RO-03.
- **Target single owner:** one start ledger over the zero-start owner
  (`src/youtube/start-ownership.ts`, in place since 6B-1 over live queries only, and asked by every
  reader since 6B-2); the host legacy recovery and the replacement fallback become owner stages
  (since 6D-2 the host legacy recovery is a stage in `zero-start-recovery.ts`, never a phase of the
  run, whose facades would then change for every ledger reader; the replacement fallback that
  starts it stays in `player.ts` with its record, its token, its timer and its two snapshot
  reads); the guest recovery stays its own owner class holding its claim (RO-33).
- **Allowed requesters:** the load entry (`tryBeginYouTubeZeroStart`); since Phase 6 6B-2 every
  start-ownership reader, through one ledger query per condition: `isYouTubeStartSyncOwned` in
  `src/youtube/sync.ts` (the host heartbeat hold, the guest state actions, transition and
  rendezvous checks, the manual-offset apply and edit, the Sync `not-ready` answer and an explicit
  command's cancel), `src/network/sync.ts`, `src/ui/manual-sync-overlay-runtime.ts`,
  `src/ui/player-controls.ts`, `src/player/background-return-sync.ts` and `player.ts` (the seek's
  mid-sync check, the late-join bootstrap deferral); `isYouTubeStartTimelineHeld` in `sync.ts`
  (the small-drift sample, the guest heartbeat and the auxiliary state) and in `player.ts` (whether
  the host's room plays, asked by a press and for a removed or unavailable video);
  `isYouTubeStartArmBusy`
  in `src/ui/seekbar.ts` and `iframe.ts`'s UI loop; `isYouTubeStartRecoveryActive` in `iframe.ts`'s
  state router; `isYouTubeStartRoomStateHeld` in `iframe.ts`'s auxiliary `YOUTUBE_STATE` hold
  and its UI loop's late live check;
  and `isYouTubeStartHardMuteOwned` in the unMute guard of a `youtube:set-volume` write and of the
  PRO pause-gate settlement, which since Phase 6 6C-2 is the iframe audio owner's start hold
  (`src/youtube/iframe-audio.ts`, RO-12), asked there at the write. Since
  Phase 6 6A-1 other modules ask the start-timer owners rather than read the timers by name:
  `sync.ts`'s heartbeat hold, `src/youtube/native-control-authority.ts`
  (`hasProtectedTransitionOwner`) and the Pause handler of `src/player/media-session.ts` ask
  `isYouTubeAutoSyncPending` (`src/youtube/player-runtime-bridge.ts`, which since 6C-2 no longer
  carries the PRO pause gate), which `player.ts` answers
  from its own `'yt-auto-sync'` timer, the timer the ledger's legacy claim reads for `iframe.ts`'s
  auxiliary `YOUTUBE_STATE` hold since 6B-2; `hasProtectedTransitionOwner` also asks the query
  `sync.ts` registers (`registerYouTubeNativeControlSyncOwnerQuery`), which `sync.ts` answers from
  its own state-action and rendezvous-stage timers. A Standard host's own pause inside the video is
  the one state change that Stage 2's wait lets through: it pauses the room, which retires the wait.
  It passes only once the app's last seek has settled, and only where the video has played to, for a
  seek inside the video pauses it by itself (`src/youtube/native-control-origin.ts` answers both).
  Each owner reads its own timers today, so a
  later timer merge changes only the owner's answer. The end of a system-audio share
  (`src/audio/system-capture.ts`) and the end of the demo (`src/demo/mode.ts`) both ask `player.ts`
  to put the room's video back at its position through `youtube:restore-room-playback`, the demo
  always paused; a removal in a paused room (`src/player/playlist.ts`), and an unavailable video
  that was not playing, ask the same for the next row, paused at its start; none of them commands
  the player itself.
  - **The ledger, the run's facades and the run's snapshot** (CHECK 12 since 6B-2): outside
    `zero-start.ts` only `player.ts` references the run's facades (its claim's registration
    `isYouTubeZeroStartInFlight` and `isYouTubeZeroStartProtocolActive`, and the bridge's hook
    `isYouTubeZeroStartAwaitingCommit`: 3, an exact per-file count), and only `player.ts` reads the run's snapshot
    (`getYouTubeZeroStartSnapshot` and `getYouTubeZeroStartPendingCanonicalPosition`: 8, an exact
    per-file count: the run's hard-mute phase for its claim, the 9.0.8 host speaker reference in
    `onPlaybackStarted` and its log line, the guest recovery's audible lead and run check (since
    6D-1 the fence `player.ts` hands the recovery's class, `isCurrent`), the
    peer replacement fallback twice, and the scheduled-start timeline reader handed to
    `local-offset.ts`). A statement outside the ledger that asks two or more start claims (ledger
    queries, a claim's own public query such as `isYouTubeAutoSyncPending` or
    `proYouTubeAuthorityOwnsHardMute`, a query `player.ts` registers, or the `'yt-auto-sync'`
    timer) is counted per function: only the seek's mid-sync check in `player.ts`
    (`seekYouTubeFromApp`), which also asks the legacy claim's `'yt-auto-sync'` timer, has an
    entry (1), pinned to those two claims. Another facade or snapshot reference, an
    `isYouTubeZeroStart*` export elsewhere, a re-exported snapshot read, such a statement anywhere
    else or with other claims, a ledger export passed on, an impure ledger, a claim registered
    outside `player.ts` or a top-level statement, twice or with a computed kind, and a kind that a
    derived query decides but `player.ts` never registers (the ledger answers false for a kind
    with no claim) fail the guard. A new start path adds a claim kind and the derived queries that
    decide it in the ledger, not a composite at its reader.
  - **Start timers and their setter files** (the guard's CHECK 12 map, `START_TIMER_SETTERS`):
    `'yt-auto-sync'`, `'yt-host-local-start'`, `'yt-zero-start-external-fallback'`,
    `'yt-zero-start-host-fallback'` and `'yt-zero-start-replacement-fallback'`, set in
    `player.ts`; `'yt-clock-action'`, `'yt-seek-play'`, `'yt-rendezvous-buffer'`,
    `'yt-rendezvous-play'`, `'yt-rendezvous-calibrate'` and `'yt-rendezvous-follow-up'`, set in
    `sync.ts`; and the PRO coordinator nudge `'yt-pro-coordinator-local-nudge'`
    (`PRO_COORDINATOR_YOUTUBE_NUDGE_TIMER` in `local-offset.ts`), set by the RO-13 manual-offset
    gate and runtime (`standard-host-manual-offset-gate.ts`,
    `standard-host-manual-offset-runtime.ts`). CHECK 12 checks the setter files: another
    `src/youtube/` file that sets a start timer fails, because `setManagedTimer()` clears a
    running timer of that name first and so becomes a second machine on the start, and so does a
    listed file that stops setting one. Since 6B-2 a `src/` file outside `src/youtube/` that names
    a start timer in a timer call (read, clear or set) fails too; none does. A change that sets a
    new start timer, renames or removes one, or moves its setter updates this list and the guard
    in the same change.
  - **Reads and clears from other files** (CHECK 12, per file in `src/youtube/`): on 2026-10-31
    (`main` `23f29283`, App 9.0.27) 14 reads and 10 clears, counted once per call; counted once
    per start-timer name, as since Phase 6 6A, that tree had 20 reads (the seven-name list in
    `hasProtectedTransitionOwner` counts 7). Phase 6 6A-1 replaced the
    `'yt-auto-sync'` reads in `sync.ts` and `iframe.ts` and the six names other than the nudge in
    `hasProtectedTransitionOwner`'s list with the owner queries above. That leaves 11 reads, all
    of the nudge, whose name reads stay (RO-13 is owner-in-place). Phase 6 6A-2 dropped the
    `'yt-clock-action'` clear in `iframe.ts`'s `resetResidentYouTubeSync`, which
    `resetYouTubeSyncState` repeats through the owner's `cancelClockAction`. That leaves 9
    clears: `resetResidentYouTubeSync`'s `'yt-seek-play'` clear, which `resetYouTubeSyncState`
    also repeats (the YouTube-to-YouTube reuse regression test in
    `src/youtube/__tests__/stale-async-guards.test.ts` mocks `sync.ts` and pins this clear), and
    its `'yt-auto-sync'` clear without `player.ts`'s retire (two); `player.ts`'s
    `'yt-clock-action'` and `'yt-seek-play'` clears in three places (six); and `sync.ts`'s nudge
    clear right after the owner's reset port (one). `leaveSession`'s nameless
    `clearAllManagedTimers` in `src/network/peer.ts` clears them all and is not counted. Every
    timer call in `src/youtube/` must resolve its name, the timer functions keep their names
    there, and a call counts once per start timer it can take (guard item 12), so a timer-name
    query cannot leave the count by taking a `string` name or an alias, and a start timer added
    to a list of names raises it. Each counted call names one start timer today, so the counts
    are the same per call and per name.
- **Lifecycle operations:** `loadVideoById` or `cueVideoById`, `pauseVideo`, `seekTo`, `mute` and
  `unMute`, `playVideo`, release acknowledgement, ABORT.
- **Deadline owner:** the controller (the prepare budget, 10 s, and the release acknowledgement,
  1.8 s); the guest recovery and, since 6D-2, the host recovery (both `zero-start-recovery.ts`,
  each on the managed timer `player.ts` hands it) time themselves: the 8 × 120 ms audio restore of their
  cleanups is `restoreYouTubeAudioVerified`'s bound (`iframe-audio.ts`, RO-12), timed on their own
  managed timers; the 1.8 s release acknowledgement comes from the timing home, and the 7.7 s that
  a cohort-excluded guest adopts is the prepare budget minus the guest decision. Since Phase 6
  6D-1, when the guest recovery moved out of `player.ts`, the 0.35 s settle, the 3 s bridge and
  the 50 ms polls of both recoveries come from the timing home too (owner answer, 2026-10-30).
- **Timing-constant home:** `src/youtube/constants.ts` since Phase 6 6A-3 (C2-1), one named
  export per value (not an object, whose property names would stay in the eager bundle): the
  Standard barrier `STANDARD_ZERO_START_GUEST_TOTAL_WAIT_MS`,
  `STANDARD_ZERO_START_GUEST_DECISION_MS`, `STANDARD_ZERO_START_COMMIT_LEAD_MS`,
  `STANDARD_ZERO_START_PREPARE_BUDGET_MS` and `STANDARD_ZERO_START_LATE_FALLBACK_LEAD_MS` (the
  guest wait, guest decision, start lead after the COMMIT, prepare budget and late-fallback
  lead), the arm values (`YOUTUBE_ARM_*` and `YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS`, RO-03),
  `YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_SEC` (the arm's 40 ms catch-up tolerance in seconds, read
  by `zero-start.ts` and `player.ts`) and the fresh-start threshold `YOUTUBE_FRESH_START_MAX_SEC`
  (`handlers.ts`, `player.ts`, `native-control-authority.ts`), named apart from the settle
  epsilon of the same value; since Phase 6 6D-1 the two recoveries' poll, settle tolerance and
  bridge, `YOUTUBE_RECOVERY_POLL_MS` (50 ms, also the third audio cadence's poll, RO-12),
  `YOUTUBE_RECOVERY_SETTLE_EPSILON_SEC` (0.35 s) and `YOUTUBE_RECOVERY_BRIDGE_MS` (3 s), named
  apart from the arm's values, read by `zero-start-recovery.ts` (and by `player.ts` until 6D-2
  moved the host recovery beside the guest's; they keep this home and its parity row). The
  timeline and lead calibration values stay in `zero-start.ts` (`YOUTUBE_ZERO_START_TIMING`), their
  one user. The wire is frozen, so the receiver keeps its own copies of the sender's bounds in
  `src/network/protocol.ts`: the PREPARE window (10 s, the prepare budget), the ±600 ms ARMED
  leads, and the position, `preparedMs` and `warmLatencyMs`, volume, loaded-fraction and cohort
  bounds. Their parity tests are `src/youtube/__tests__/start-timing-parity.test.ts`, which drives
  the real controller to each sender edge and checks that the receiver takes it and drops one
  step past it, and the receiver's own edges in `src/network/__tests__/protocol.test.ts` "YouTube
  zero-start protocol validation".
- **Anchor tests:**
  - Supersession: `src/youtube/__tests__/zero-start.test.ts` "unmutes on release when Sequence 2
    supersedes Sequence 1 while warming under hard mute".
  - User pause/stop: `src/youtube/__tests__/zero-start-heartbeat-ownership.test.ts` "retains
    external fallback on feedback but retires it for an explicit pause".
  - Teardown: `zero-start.test.ts` "transfers hard-mute ownership during teardown without a
    detached unmute".
  - Visibility: `src/youtube/__tests__/youtube-owner-visibility.test.ts` "RO-02: a Standard
    zero-start hidden mid-warm-up runs exactly as the visible one" (no visibility branch today).
  - Ledger: `src/youtube/__tests__/start-ownership.test.ts` (each claim position's decision in
    the six derived queries, the read order and short-circuit, reads at the call), the
    start-ownership truth tables
    `src/youtube/__tests__/youtube-start-ownership-table.test.ts` (Standard) and
    `youtube-start-ownership-table-pro.test.ts` (PRO participant): every reachable state against
    each query and composite, with their wire effects, and
    `src/youtube/__tests__/start-ownership-reader-windows.test.ts`: five readers in a Standard
    guest's timeline calibration, where `isYouTubeStartSyncOwned` holds while
    `isYouTubeStartTimelineHeld` and `isYouTubeStartArmBusy` do not.
  - State router (since 6C-1): `src/youtube/__tests__/youtube-start-state-router.test.ts` (which
    start owner consumes an iframe state, in which order, and the stale reused-feedback check
    before them), the pending-start rows of `src/youtube/__tests__/local-offset.test.ts` and the
    pause-teardown rows of `src/youtube/__tests__/standard-start-pause-teardown.test.ts` (a
    BUFFERING or the iframe's own PAUSE in the run's `starting` phase still reaches the ordinary
    path).
  - Guest recovery (since 6D-1): `src/youtube/__tests__/zero-start-recovery-golden.test.ts` (one
    App guest on the real wiring: the recovery's iframe commands, timer sets and clears, claims,
    readiness events, autoplay intents and log lines through its windows, tolerances, faults and
    fences, the run's facades reading false while it holds its claim) and
    `zero-start-recovery.test.ts` (the class with fakes, with its own token: a callback that
    escaped a clear, an abandon or an acknowledged release does nothing). The fence's
    run-identity and video checks are pinned together (G9 "the run is reset": a reset clears
    both). Each half alone is redundant today: a reset fails either half, and every new guest run
    clears the recovery first (`handlePrepare` → `onPrepareSelection` → `clear(true)`) before the
    run changes, so dropping either half alone fails no test.
  - Host legacy recovery (since 6D-2): the same golden's host rows (one App host on the real
    wiring, with the legacy Stage-2 timer and the room state frames: a prepare failure, a COMMIT
    it cannot send, a replaced guest connection and its reconnect, a bridge that times out with
    the eight verified cleanups, a rebuilt iframe, a resident reposition, a seek, a local pause
    or another queue item ending it, a newer PREPARE and a teardown transfer), the stage's rows
    in `zero-start-recovery.test.ts`, and the iframe commands `sync-integration.test.ts` asserts
    beside its 14 `'yt-zero-start-host-fallback'` and 2 `'yt-zero-start-replacement-fallback'`
    timer-name pins. Its own token: a verified-cleanup retry that escaped `cancel()` does nothing.
  - Standard host local start wait (since 6D-3): `src/youtube/__tests__/player.test.ts`
    "Standard host own output compensation" (the real wait on the real managed timers and fake
    time, read from an op log of the iframe commands with the hold, applied and automatic
    offsets at each, the room frames and Stage 2: the hold, its 40 and 41 ms late releases, a
    newer timeline started inside its pause, seek or catch-up seek, a late release whose YouTube
    session moved on (stopped by the release's first fence), a pause, seek or manual edit that
    retires it, the last with its release timer cleared) and `host-local-rendezvous.test.ts`
    "hands a negative-start wait to a new manual offset … without changing room time" (the
    manual-offset runtime retiring the real wait through the retire port). They replaced the
    rows that found its timers by name.
- **Status:** `duplicated`. Phase 6 (start ledger, routed state events, shared arm steps, recovery
  as owner stages); its first train took over the app part of Phase 0d, the shared start timing
  (C2-1, 6A-3). Since 6D-1 (C2-9) the guest recovery is a class of its own (RO-33), and since 6D-2
  (C2-11) the host legacy recovery a stage beside it, each with its own token and timer: still
  machines beside the run and the legacy rendezvous. Since 6D-3 (C2-12) the Standard host's local
  start wait is one primitive of the legacy rendezvous, Standard host only. Phase 6's code ends
  with 6D, and its record step (6D-5) keeps this record `duplicated`: the run (`zero-start.ts`),
  the two recoveries (`zero-start-recovery.ts`) and the legacy rendezvous and the replacement
  fallback (`player.ts`) still each keep their own phase or token and timer on this player and
  retire each other directly, while the ledger only composes their live queries. The recovery
  golden pins them apart: its G12 rows read the run's facades false while a recovery holds its
  claim, and its host rows show the stage handing the start to the legacy rendezvous, whose own
  Stage 1 and Stage 2 follow. The record becomes `owner-in-place` only in a change that leaves
  one owner holding the start, the guest recovery kept apart by RO-33, citing that change's
  tests; the consolidation phases above name no later phase for it. The no-auto-retry Sync
  notice right after a zero-start stays ([known-accepted #14](../known-accepted.md)).

### RO-03 YouTube arm protocol, Standard and PRO copies

- **Resource:** the arm protocol on the same YT.Player: hard-mute wait, warm play, pause and seek,
  settle, audio restore, release.
- **Current owners/flows:** `YouTubeZeroStartController` (`src/youtube/zero-start.ts`) and the PRO
  copy `YouTubeAuthorityArmController` (`src/youtube/authority-arm.ts`, phase union
  `YouTubeAuthorityArmPhase`, instance `proAuthorityArm` in `src/youtube/iframe.ts`, driven by the
  `iframe.ts` prepare seam `prepareYouTubeAuthorityOccurrence` with its
  `proAuthorityPreparationGeneration` fence). Both read one set of arm and settle values since
  Phase 6 6A-3 (hard-mute poll, warm play, pause-seek gap, settle poll, epsilon and rhythm, audio
  restore, release acknowledgement and catch-up tolerance; since 6C-4 and 6C-5 through
  `arm-steps.ts`, the only reader of the hard-mute, warm and settle values), and most phase names
  are identical;
  their prepare budgets differ (10 s Standard, 2.3 s barriered PRO). `zero-start.ts` has no
  room-kind gate of its own: a PRO member drops a Standard PREPARE only
  because it has no Standard host link (pinned in `youtube-start-owner-boundary.test.ts`).
  `stopYouTubeMode` cancels both.

  Since Phase 6 6C-4 (C2-8a) both run the shared arm steps in `src/youtube/arm-steps.ts`
  (`Resource owner: RO-03`): the hard-mute wait `waitForYouTubeHardMute` (one mute, then polls on
  the controller's own timer, each after the controller's fence, a mute again on each
  unconfirmed poll but the last, which ends the wait with the controller's timeout, and at most
  twelve polls, the confirming poll running the controller's warm)
  and the warm PLAYING's acceptance `acceptYouTubeWarmPlaying` (the settle 260 ms later, and the
  warm latency, never below 0). Since 6C-5 (C2-8b) they also run its settle
  `settleYouTubeAtTarget` after their pause of the warm iframe: a seek to the target 80 ms later,
  then a poll every 80 ms, each after the controller's fence, until two polls in a row find the
  controller's video paused or cued within 0.12 s of the target. A poll that does not pauses a
  playing iframe, and on every sixth poll (settled ones count) it pauses and seeks again. Their
  player types build on its `YouTubeArmPlayer`
  (`YouTubeAuthorityArmPlayer` is that type, `YouTubeZeroStartPlayer` adds two methods); the two
  player adapters (`getZeroStartPlayer` in `player.ts`, `getYouTubeAuthorityArmPlayer` in
  `iframe.ts`) and the platform checks stay apart. Each controller stays the shell of its own
  protocol: its clock (`Date.now()` for zero-start, `performance.now()` for the PRO arm), its
  scheduler with its fences and cancel, its failure reasons, its warm (the warm pair through
  `writeYouTubeAudio`, then zero-start plays a resident iframe where it is or loads the target,
  and the PRO arm pauses, seeks to its target and plays), which PLAYING it accepts (zero-start
  refuses one reported before its own warm command and bounds the warm with its 10 s watchdog;
  the PRO arm accepts any PLAYING of its video while it warms), the policy of its settle, the
  audio restore and the release (only zero-start unmutes at the release). The settle's policy:
  zero-start re-resolves its target for every seek and poll, reads the position before the
  video (its prepare-timeout reports the last poll's state, position and target), seeks again
  one pause-seek gap after the pause behind its fence (a seek that throws there is dropped), polls on
  when a seek throws, fails before each seek and poll on another iframe (`player-replaced`, and
  `player-unavailable` for none before a poll) and gives up on the first poll more than 10 s
  after its PREPARE; the PRO arm keeps one target, reads the position only for a paused or
  cued iframe of its video, seeks again at once, fails when its first seek throws, is
  superseded for another iframe before each poll but not before its first seek, and gives up
  at its prepare deadline. The same 6C-4 step removed the PRO arm's unused load warm: it arms
  only an iframe that already holds the occurrence's video, the only kind `iframe.ts` asks for.

  The PRO arm's scheduler is `hiddenPageTimeouts` (`src/network/sync-worker.ts`, wired in
  `iframe.ts`): the whole room waits for this device's READY, and a silent hidden page's own
  timers wake once a second or less. The timers, fences and deadlines stay the arm's; on a hidden
  page the sync worker only wakes the same step in time. Zero-start keeps the native timers.

  Since Phase 6 6D-4 (C2-13) the PRO arm's start kind is the PRO playback union itself:
  `YouTubeAuthorityTimingMode` (`authority-arm.ts`) is a type-only alias of
  `ProPlaybackTimingMode` (`src/pro-room/playback-authority-hooks.ts`), the timing home's
  `ProRoomPlaybackTimingMode`, and `player.ts`'s start observations use the same type, so the
  App's YouTube code keeps no copy of the union. Four PRO start tokens stay apart, each moved by
  its own event and compared only where that event must revoke something: the preparation
  generation (`iframe.ts`: every prepare of an occurrence and every preparation cancel move it;
  the prepare loop, its arm result and a release's lead samples compare it), the COMMIT
  generation (`player.ts`: every non-idle COMMIT that carries a queue item, and teardown, move
  it; a waiting COMMIT and a release's lead samples compare it), the local-pause
  generation (`player.ts`: only a participant-local PRO pause moves it; it fences nothing, and a
  waiting COMMIT that finds it moved reports itself handled without starting audio) and the
  pause gate's token (`iframe-audio.ts`, RO-12). The arm keeps two of its own, its run's
  generation and its detached restore's. None is merged, and the start ledger keeps no epoch
  over them: its `pro-arm` claim asks the arm's live `ownsHardMute()`, `pro-direct` stays
  unregistered because no reader asks for the direct COMMIT's wait, and `iframe.ts`'s instance
  wires no `onPhaseChange`. Merged with the preparation generation, the local-pause generation
  would read a direct COMMIT's own preparation cancel as a local pause, and that device would
  stay silent. The arm takes the App's desired audio from `iframe-audio.ts` at its prepare and
  every later change by push (RO-12).

- **Target single owner:** shared arm steps used by both protocol shells; `authority-arm.ts` stays
  the PRO protocol facade with its own tokens.
- **Allowed requesters:** Standard: the zero-start wiring in `player.ts`. PRO: PREPARE through
  `prepareYouTubeAuthorityOccurrence` (`iframe.ts`, called from `src/player/playlist.ts`) and
  COMMIT through `commitYouTubeAuthorityOccurrence` (`iframe.ts`, called from
  `applyProPlaybackYouTubeCommit` in `player.ts`). Desired-audio pushes are RO-12 requesters.
- **Lifecycle operations:** as RO-02, plus detached audio restore and the re-seek on every sixth
  settle poll.
- **Deadline owner:** each controller. The PRO prepare deadline is set by the `iframe.ts` prepare
  seam, which passes its remaining budget to `proAuthorityArm.prepare`; `authority-arm.ts` falls
  back to the barriered budget only when no budget is passed. A server PREPARE gets the barriered
  2.3 s, which leaves room inside the server's 3 s transition barrier; restores, catch-ups and
  participant-local rejoins get the unbarriered 10 s. The seam counts that budget from its own
  prepare call: the YouTube endpoint reads only whether the PREPARE carried a budget
  (`prepareBudgetMs`), not its value. Since Phase 6 6D-6 the COMMIT catch-up after this device's
  own PREPARE missed READY (`missedReady`) may keep that PREPARE's load while no player is ready
  yet (`playlist.ts`); that load keeps its own 15 s deadline (`SCRIPT_LOAD_TIMEOUT_MS`, the
  `iframe.ts` loader, RO-14), which can come before the catch-up's 10 s. The catch-up also passes
  the start it plans (`missedReadyJoinAtMs`), and the seam's prepare loop takes it as one more
  deadline (`keptLoadDeadlineAtMs`): if the kept load has still not finished its handshake then,
  the seam ends with `timeout` and `playlist.ts` prepares once more without `missedReady`, loading
  the occurrence again through the loader as before 6D-6, with a new unbarriered 10 s. No timer
  is added.
- **Timing-constant home:** `src/youtube/constants.ts` since Phase 6 6A-3 (C2-1): the arm and settle
  values, one named export each: `YOUTUBE_ARM_HARD_MUTE_POLL_MS`,
  `YOUTUBE_ARM_HARD_MUTE_MAX_ATTEMPTS`, `YOUTUBE_ARM_WARM_PLAY_MS`,
  `YOUTUBE_ARM_PAUSE_SEEK_GAP_MS`, `YOUTUBE_ARM_SETTLE_POLL_MS`,
  `YOUTUBE_ARM_SETTLE_EPSILON_SEC`, `YOUTUBE_ARM_SETTLE_STABLE_SAMPLES`,
  `YOUTUBE_ARM_SETTLE_RESEEK_EVERY`, `YOUTUBE_ARM_AUDIO_RESTORE_POLL_MS` and
  `YOUTUBE_ARM_AUDIO_RESTORE_MAX_ATTEMPTS` (also the RO-12 audio-restore cadence),
  `YOUTUBE_ARM_RELEASE_ACK_TIMEOUT_MS` and `YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS`; and the PRO
  prepare budgets `PRO_YOUTUBE_BARRIERED_PREPARE_TIMEOUT_MS` (2.3 s) and
  `PRO_YOUTUBE_UNBARRIERED_PREPARE_TIMEOUT_MS` (10 s, the same value as the Standard prepare
  budget). `zero-start.ts`, `authority-arm.ts`, `arm-steps.ts` (since 6C-4 the only reader of
  the hard-mute poll, its attempts and the warm play; since 6C-5 also of the settle poll, its
  epsilon, stable samples and re-seek rhythm, and a reader of the pause-seek gap, which
  zero-start's late fallback still reads too),
  `player.ts`, `iframe-audio.ts`, `iframe.ts` and `playlist.ts` import them, and
  `playback-controller.ts` imports the arm's catch-up tolerance for a late COMMIT instead of
  keeping its own 40 ms copy. The barriered 2.3 s and the Standard guest decision of the same
  value stay two values, linked by comment only.

  The PRO playback transition those budgets serve has its own home since Phase 5.5,
  `cloudflare/pro-room-playback-timing.ts`. The PRO Worker imports the barrier
  `PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS` (3 s) and the COMMIT lead
  `PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS` (700 ms); the App imports only the start-kind union
  `ProRoomPlaybackTimingMode` (its `ProPlaybackTimingMode`, a type-only import, which since
  Phase 6 6D-4 also types the PRO arm's start kind and `player.ts`'s start observations). The
  file is on both the pro-room and the app runtime
  paths, so a release that changes it targets `all`. Kept out of it on purpose:
  - the zero-start encoding of PRO Workers before PRO snapshot schemaVersion 2, one below each
    value: a 2999 ms stored deadline and a 699 ms COMMIT lead. The Worker and the App dropped it
    in different releases: the Worker stopped writing it when it started to send schemaVersion 2,
    the App stopped reading the 699 ms lead when it stopped accepting schemaVersion 1, and the
    PRO-only release after that stopped reading the 2999 ms deadline (a stored transition that
    names no kind loads and commits as `scheduled-control`, `cloudflare/pro-room-worker.ts`).
    A shared export would have gone dead in between, which `guard:dead-exports` refuses, and
    would have turned those PRO-only and App-only releases into `all`. The home's header comment
    still says each side keeps the encoding in its own file; it is corrected by the next release
    that targets `all` anyway, because changing that file alone would make a PRO-only or
    App-only release `all`;
  - the App's own budgets in `playback-controller.ts` that only share a value: the clock wait of
    a COMMIT that arrives without a current server clock (`PLAYBACK_COMMIT_CLOCK_WAIT_MS`,
    700 ms), the lead of a participant-local reconciliation
    (`PLAYBACK_RECONCILIATION_RENDEZVOUS_LEAD_MS`, 700 ms) and the late YouTube rejoin threshold
    and minimum lead (`LATE_YOUTUBE_COMMIT_THRESHOLD_MS` 1.5 s, `LATE_YOUTUBE_COMMIT_LEAD_MS`
    3 s). Each measures the device's own remaining time (`executeAtMs` against the server clock
    once the wait ends; measured iframe preparation for a rejoin), so none becomes wrong when the
    Worker's lead or barrier changes. `node scripts/check-resource-ownership.mts --report` lists
    the three that share a value with the home as report-only pairs: the two 700 ms budgets with
    the COMMIT lead and the 3 s minimum lead with the barrier. The 1.5 s threshold shares no value
    with the home and is not listed.

  The ordering test of the barriered 2.3 s against the 3 s barrier is in
  `src/pro-room/__tests__/pro-room-playback-timing.test.ts` since Phase 6 6A-3: "keeps the App's
  2.3 s barriered YouTube prepare budget inside the 3 s barrier" and "leaves 700 ms between that
  budget and the barrier: the room for a READY, not the COMMIT lead". The 700 ms is the room for
  the READY upload, and for a READY clock round still deciding, before the deadline (since 9.0.851
  the App opens that round when it accepts the PREPARE, beside the media preparation); the COMMIT
  lead only has the same value.

- **Anchor tests:**
  - Timing home: `src/pro-room/__tests__/pro-room-playback-timing.test.ts` (the barrier and the
    lead and no other value, one start-kind union in the Worker and the App, the PRO arm's start
    kind among them since Phase 6 6D-4). Its row "keeps the
    copy App suites read, which load no Worker code, equal to the home" is the parity test of
    `src/pro-room/__tests__/__helpers__/pro-room-playback-timing-copy.ts`, name for name and
    value for value. A suite that loads `cloudflare/` code belongs to the Worker coverage profile
    (`src/core/__tests__/ci-quality-gates.test.ts`), so every App suite whose PREPARE or COMMIT
    uses the barrier or the lead reads them from the copy and derives the numbers that follow
    from them instead of retyping them: a PREPARE's deadline, an `executeAtMs` or a schedule
    delay, a wait to or past the deadline or the start, and the 699 ms zero-start lead of PRO
    Workers before schemaVersion 2 as one below the lead. A suite that uses one of the App's own
    budgets above (the 700 ms COMMIT clock wait, the 700 ms reconciliation lead, the 3 s late-join
    lead) does not read the Worker copy for it, because it is not the Worker's value. The late
    YouTube join pins of 2026-10-30 (`playback-late-cohort-join.test.ts`,
    `pro-late-prepare-reload.test.ts` and the "PRO late cohort join (pinned 2026-10-30)" blocks of
    `authority-arm.test.ts` and `pro-manual-zero-start.test.ts`) also read the App's own late-join
    lead from `src/pro-room/__tests__/__helpers__/pro-late-youtube-join-timing.ts`, a copy of a
    module constant its home does not export (a test-only export is not allowed). A value leaves
    the copy once its home exports it: the arm's 40 ms catch-up tolerance and 1.8 s release
    acknowledgement left it in Phase 6 6A-3, and those suites read
    `YOUTUBE_RELEASE_CATCH_UP_TOLERANCE_MS` and `YOUTUBE_ARM_RELEASE_ACK_TIMEOUT_MS` instead.
    These rows run the real homes:
    - `playback-controller.ts` `LATE_YOUTUBE_COMMIT_LEAD_MS`, the copy's one value:
      `playback-late-cohort-join.test.ts` "(c) joins a failed-READY device 3 s after COMMIT on
      the server clock, mid-track, as a scheduled control".
    - The arm's catch-up tolerance as the controller's late-release tolerance: the same file's
      "(d) releases a device ready %i ms after executeAt from its transition without a catch-up"
      and "(d) re-arms a device ready 41 ms after executeAt for a mid-track join 3 s later".
    - The same tolerance in the arm: `authority-arm.test.ts` "(d) releases a commit $lateMs ms
      past its prepared 0:00 target with $seeks seek".
    - The arm's release acknowledgement: `authority-arm.test.ts` "(b) pauses an unacknowledged
      release after exactly 1.8 s without re-muting it".
  - Not tied yet (follow-up): older App suites still retype App budgets of this record, against
    principle 4. The 3 s late-join lead, which the late-join copy holds: `network-bridge.test.ts`
    (four schedule delays) and `playback-system-audio-join.test.ts` (two waits). The arm's 1.8 s
    release timeout, which has its home now: `authority-arm.test.ts` "retries captured audio
    restoration after a release acknowledgement timeout". The two 700 ms budgets, which have
    neither an export nor a copy: `playback-clock-safety.test.ts` (two clock waits),
    `playback-authority-hooks.test.ts` and `runtime-server-playback.test.ts` (rendezvous leads).
    The 2.3 s prepare budget, which has its home since Phase 6 6A-3 but which YouTube suites still
    retype (`authority-arm.test.ts` among them), as they retype the Standard barrier values.
  - Supersession: `src/youtube/__tests__/authority-arm.test.ts` "supersedes a prepared occurrence
    when the iframe instance is replaced".
  - User pause/stop: `authority-arm.test.ts` "cancels a long negative-offset wait before a pause or
    room teardown can be undone".
  - Teardown: `authority-arm.test.ts` "revokes detached audio retries on an external teardown".
  - Tokens: `src/youtube/__tests__/pro-arm-cancel-tokens.test.ts` (a direct play COMMIT after a
    prepare cancel is applied, not consumed; `cancelAll` keeps only the first, synchronous
    attempt of the detached restore; a lead sample is dropped once the preparation generation
    moved) and, since Phase 6 6D-4, `pro-start-tokens.test.ts`, which lets one event happen
    while a direct COMMIT waits and pins the tokens it moves: a local pause, teardown (also when
    the same iframe and queue item are current again before the wait resumes), a newer prepare
    and the gate's settlement each move only their own.
  - Visibility: `src/youtube/__tests__/youtube-owner-visibility.test.ts` "RO-03: a PRO release
    whose lead samples fall while hidden records them as hidden and learns nothing".
  - Parity (since Phase 6 6C-4): `src/youtube/__tests__/arm-steps-golden.test.ts` runs both
    controllers on the same scripted iframe and pins each one's commands, reported states,
    phases, debug lines, errors, throws that leave a timer and outcome on one timeline
    (resident, cold and ended iframes, hard-mute and command faults, a video change while
    muting, a warm that never plays, a PLAYING before the warm command, no iframe or a replaced
    one while muting, and an iframe replaced while warming; since 6C-5 the settle: seeks that
    land late or never, a video change and a PLAYING while settling, no iframe or a replaced one
    at each of the settle's waits, a pause, seeks and position reads that throw, and a
    zero-start poll exactly 10 s after its PREPARE), and
    `src/youtube/__tests__/arm-steps.test.ts` pins the shared steps on their own. The room
    switches are traced in `src/youtube/__tests__/youtube-room-switch-trace.test.ts` (T1-T5):
    there is no direct Standard to PRO path (each switch passes leaveSession first), and clearing
    the PRO session is the only room-context change without stop-mode (T4).
- **Status:** `duplicated`. Phase 6 (shared arm steps, PRO arm through the owner's audio state with
  distinct tokens); its first train took over the app part of Phase 0d, the shared constants
  (C2-1, 6A-3). The hard-mute wait and the warm PLAYING's acceptance are shared since 6C-4
  (C2-8a), and the settle since 6C-5 (C2-8b), each with the controller's own policy; the audio
  restore and the release are still each controller's. Since 6D-4 (C2-13) the PRO arm's tokens
  are named apart and pinned, and its start kind is the shared union; it reads the owner's
  desired audio and gate at its prepare and takes later changes by push, which Phase 6 keeps
  (RO-12). Phase 6's code ends with 6D, and its record step (6D-5) keeps this record
  `duplicated`: each controller still runs its own audio restore loop around the one verified
  restore and its own release (`youtube-audio-restore-cadence.test.ts` pins each loop), and the
  PRO arm still takes the desired audio by push. It becomes `owner-in-place` in the change that
  moves the last of these into the shared steps or the iframe audio owner, citing that change's
  tests. Exception RO-34.

### RO-04 System-audio receive slot

- **Resource:** the device-wide receive slot: `systemAudio.isReceiving`, the listener's own
  pause `systemAudio.isLocallyPaused`, the `'system-audio'`
  playback owner claim and its placeholder meta, the restore meta, the source node on
  `widener.input`, the decoder primer and the receive deadline.
- **Current owners/flows:** the receive slot `src/network/system-audio-receive-slot.ts` (Phase 5
  C4-2) owns the trusted reception: the reception generation that fences the routes'
  trust-boundary waits (`awaitTrustedSystemAudioReceptionBoundary`), the start
  (`beginTrustedSystemAudioReception`, which runs `stopAllMedia`, takes the restore meta and
  claims the `'system-audio'` placeholder), the 30 s receive watchdog, the delivery-handoff
  interrupt and the end of reception (`endTrustedSystemAudioReception`, which restores the title
  only while the slot still holds the placeholder or the `'system-audio'` owner; since 5B-G4 not
  over the sharer's own claim, and since 5B-G5 an end nested in a start before its claim keeps
  that start's restore point, below). A route joins
  every end through one port (`registerSystemAudioReceiveRoute`), which the end calls after
  taking the restore point and clearing the watchdog and before it drops the receiving flag; the
  Standard direct call is the only route with an end port. Since C4-6 the same port also carries
  a route's reaction to the receive deadline (`onDeadline`, below). Since C4-3 the slot also
  holds what a route attaches, per route: its decoder primer (`primeSystemAudioDecoder`, one per
  stream key), its source (`attachSystemAudioSource`: replace the route's previous source on
  `widener.input` and, on a reception's first attach, clear the watchdog, set the receiving flag,
  claim the `'system-audio'` owner and start the visualizer) and their release
  (`detachSystemAudioRoute`); `getSystemAudioReceiveRouteSnapshot` answers whether a route
  attached a source or holds a primer. The Standard direct call attaches through it and keeps
  its call identity, its early prime, the unmute wait, the trust-boundary wait, the playout
  hint and its own `await initAudio()` with the call re-check (the attach is synchronous, so no
  await separates that re-check from the graph); its end port detaches the route. Each route
  names which attach starts the reception: the direct call's first while the slot is not
  receiving (`'first-for-slot'`), the Standard SFU's first since its route was last detached
  (`'first-for-route'`), so each SFU subscription starts the reception and its two-hour limit
  again even while a re-publication keeps the receiving flag set. Since C4-4 the Standard SFU
  guest (`src/network/system-audio-sfu.ts`) attaches through the same slot attach: it keeps its
  Realtime subscription, the subscriber-PC identity, the trust-boundary wait, the playout hint,
  its own `await initAudio()` with the PC re-check, the two-hour receive limit per subscription
  (armed from the attach that starts the reception) and the frozen share route; it primes its
  track and reports a context that is not running once the slot confirms the graph, and its
  `cleanupGuestSfu` detaches the route and ends the reception only when its subscription
  attached (`getSystemAudioReceiveRouteSnapshot`). The SFU does not join the end port: an end
  leaves its transport, source and primer to that cleanup, as before. Since 5B-G3 (owner
  decision P5-D5 A, gap 1) a failed subscription with no successor (its subscribe with no
  pending READY, or its subscriber PC's `'failed'` state) goes through one helper
  (`failGuestSfuSubscription`): when it attached nothing while the slot is receiving, it
  continued a reception a re-publication left playing (the re-publication's
  `cleanupGuestSfu(false)` keeps the receiving flag), so it hands that reception off (the
  placeholder and restore point stay, receiving drops, the slot deadline is armed from the
  failure, and a READY within it still attaches; otherwise the deadline's `receive_failed` and
  the previous title follow). Before, the guest stayed playing in silence with no deadline and
  no notice until STOP. Any other failure cleans up as before: an attached subscription ends
  the reception and shows `receive_failed` unless another owner already plays (gap 8), and a
  failed first subscription leaves the start's deadline to end it (gap 13). The handoff was chosen over an immediate end with `receive_failed`: it is the
  existing Standard SFU semantic for a failed subscription that continues a reception (the
  handoff to a pending READY), it matches gap 13 (left as is), a later READY within the 30 s
  still attaches, and it adds no timer, notice or frame. The Standard routes exclude each other
  (a direct call retires the SFU route before it attaches, and a direct-failure READY ends the
  direct reception before it subscribes), so a receiving flag there is the SFU's own. Since C4-5 the PRO
  coordinator (`src/pro-room/system-audio-service.ts`) is a slot input too, as one route
  (`'pro-coordinator'`) for both of its transports, because it held one source and one primer
  whichever transport (PRO SFU or LAN-direct, `src/network/pro-system-audio-direct.ts`)
  delivered the track. `attachCoordinatorTrack` keeps the trust-boundary wait, its own
  `await initAudio()` and the publication, descriptor and owner re-checks, then attaches through
  the slot attach with `'every-attach'` (every coordinator track starts the reception again,
  as before), priming its track once the slot confirms the graph and clearing its direct receive
  deadline once the source is connected; it logs no connected line. The SFU `'subscribed'` state
  resumes the route (`resumeSystemAudioRoute`: the reception start again only while the route
  still has a source). Since 5B-G1 (owner decision P5-D5 A, gaps 2 and 3) the attach and the
  resume are fenced in the slot: a route attaches or resumes only while the slot's receive
  placeholder is the current meta (a STOP, a force-stop, a deadline expiry and a share end
  restore the previous title, and a successor owner sets its own meta). The fence reads only the
  placeholder, not the slot's phase, and comes before the graph: a refused attach returns
  `'not-receiving'` (the attach's result is
  `'attached' | 'not-receiving' | 'graph-unavailable'`, where it returned a boolean), writes
  nothing and drops the route's source
  and primer, and a refused resume claims nothing and drops them too. No route ends the reception,
  throws or notifies on a refusal: the Standard direct call stays open and current and drops its
  replacement deadline (a guest close would make the host hand the guest to the SFU with STOP,
  START and READY, whose START stops a successor; STOP or the end closes it), the Standard SFU
  closes its subscription as for the trust boundary's refusal (the share route stays frozen),
  and the PRO coordinator closes a refused SFU track's subscription for that publication
  (since 5B-G2, below) and keeps a LAN-direct route open. Accepted with the fence (the 5B-G1
  plan's risk, confirmed in review): a meta-null writer can remove the placeholder while a
  Standard guest still receives (the current-item removal in `player/playlist.ts`: removed,
  emptied or rebased). If a replacement direct call's attach is then refused, the slot drops the
  previous call's source but leaves `systemAudio.isReceiving` set and the guest drops the
  replacement deadline, so the share reads as playing, silent and with no deadline, until the
  host's STOP. The host's own removal stops its capture first (a removal plays a successor or
  empties the queue, and a START needs queue authority), so that window is about one round trip.
  `'graph-unavailable'` keeps each route's throw and policy. The disconnect grace, a retry and a receiver fallback (and
  since 5B-G6 the SFU subscriber's budget expiry, below) interrupt the slot with
  `deadline: 'route'` (`interruptTrustedSystemAudioReception`: the
  receiving flag drops
  and no watchdog is armed, because the coordinator owns its deadlines); the retry, the
  fallback and the budget expiry detach the route first, the disconnect grace keeps the source.
  The coordinator's
  cleanups detach the route, and its direct receive deadline asks the slot whether the route
  attached a source. It keeps the subscription key, the same-publication retry that skips the
  start (G6), the direct receive deadline with its five releases (since 5B-G2 the route end
  below clears it too, repeating the force-stop listener's release; an SFU key never has it
  armed) and the order in which a LAN-direct start arms it after the start, and registers no
  end port: an end leaves its source, primer and subscription to the coordinator's own
  cleanups. Since 5B-G2 (owner decision P5-D5
  A, gaps 4 and 5) one of those cleanups ends the route when the reception of an unchanged
  publication ends: the coordinator's `system-audio:force-stop` listener (while it holds a
  remote publication's key) and a refused SFU track of the live publication (the trust
  boundary's refusal or the attach fence, while the subscriber still delivers it) clear the
  pending retry, the disconnect grace and the direct receive deadline, detach the route, drop
  the subscribe in flight, stop the SFU subscriber and mark the publication ended
  (`coordinatorEndedKey`). The SFU branch of the reconcile then subscribes and begins nothing
  for that publication (a heartbeat, a room-context re-emission or a retry), the reconcile and
  retry catches treat the subscribe that stop aborted as no failure (no warn, notice or retry),
  and every key change clears the mark (`cleanupCoordinatorGraph`), so a new publication is
  never blocked. A force-stop nested in the coordinator's own start (its `stopAllMedia` while
  local capture runs) leaves that start alone: a depth counter in a `try`/`finally` around each
  of the two direct starts tells it apart, and the listener then only clears the direct receive
  deadline, as before. The LAN-direct receiver route stays open after a force-stop or a refused
  direct track, by choice: a silent local close would make the publisher fail the whole share
  over to the SFU, a `'stopped'` close would invite a re-offer on the next publisher reconcile,
  and the open route carries no Cloudflare traffic; a re-offered track meets the attach fence.
  On a force-stop the route's source and primer drop all the same, and the route stays open
  until the publication changes or ends or the room resets. Two cases stay as they were before
  5B-G2, accepted with that choice and outside gaps 4 and 5: a receiver fallback of that open
  route after a force-stop still shows `connection_unstable` once (its handler does not read the
  ended mark), and a refused resume (a `'subscribed'` after another owner replaced the
  placeholder of an attached SFU reception) drops the source and primer but leaves the SFU
  subscription open until the publication changes, since of the refusals only a refused attach
  and the boundary's refusal end the route. Since C4-6 (owner decision P5-D7 A) the two bus
  pairs the routes shared are slot inputs, and every start and interrupt names its deadline
  kind (`ReceiveDeadline`, replacing
  the `receiveWatchdog` boolean): `'slot'` arms the slot's 30 s deadline (the host START and the
  Standard SFU after a direct-route failure), `'route'` arms none (the PRO coordinator's two
  starts and three interrupts; four since 5B-G6, which added the SFU budget expiry). A Standard SFU delivery handoff (a failed subscription handing
  over to a pending READY, since 5B-G3 a failed re-subscription that attached nothing while the
  slot is receiving, or a direct call replacing the SFU) calls
  `handOffTrustedSystemAudioReception`, which interrupts under the slot deadline while the
  placeholder is up; the SFU keeps the guest-role check (`isGuestSfuReceiver`) the guest's
  `system-audio:delivery-handoff` listener made. The slot deadline and the direct call's
  replacement deadline each log their line and call `expireTrustedSystemAudioReception`: every
  registered route's `onDeadline` runs first, then the end of reception, then
  `receive_failed`, the order the `system-audio:receive-timeout` emit, the end and the toast
  had. A reaction that throws is logged at error level and the expiry goes on, as the bus
  contained a throwing listener. The Standard SFU registers an `onDeadline` (from
  `registerSystemAudioSfuListeners`, where its bus listener was; since C4-7 the same port also
  carries its `retire`, below) and no `endReception`: as a guest it drops its subscription
  (`cleanupGuestSfu()`); the fan-out still reaches no other route. Both bus events are gone from the event map. The timer
  names (`sys-audio-guest-*`) are unchanged. Since C4-7 the PRO coordinator imports neither
  Standard adapter (`system-audio-guest.ts`, `system-audio-sfu.ts`): it starts, waits on and
  ends a reception through the slot, its end behind the `!latestView.isLocalOwner` guard in
  `cleanupCoordinatorGraph` (the `'system-audio'` owner is also a local share's claim; since
  5B-G4 widened by the slot's query, below), which `resetProSystemAudioService` still runs
  before it forgets the local owner; it reads the
  receive deadline from its home (`DIRECT_RECEIVE_DEADLINE_MS`); and it retires the Standard SFU
  route through the slot's adopt (`adoptSystemAudioReceiveRoute('pro-coordinator')`, where it
  called the SFU adapter's cleanup: the room turning PRO and a retry's cleanup; 5B-OV1 removed
  the one at the top of every live reconcile, a coordinator-era remnant with nothing to retire:
  a PRO room starts no Standard SFU subscription, since `network.hostConn` stays null there and
  the Standard SFU adapter refuses a READY). The adopt runs every other registered route's
  `retire` and changes nothing in the slot itself; the Standard SFU registers one (its
  subscription through `cleanupGuestSfu(false)` and its frozen share route, no reception end),
  and no other route has one. Since C4-8 no route reaches the slot through another: `src/network/system-audio-guest.ts`
  no longer re-exports the slot's start, trust-boundary wait and end (the last as
  `cleanupGuestSystemAudio`), the Standard SFU imports them from the slot, and the guest keeps
  the host START/STOP trust gate. Since 5B-G4 (owner decision P5-D5 A, gap 6) the slot tells its
  own claim from the sharer's: the `'system-audio'` owner is also this device's own share, which
  `src/audio/system-capture.ts` claims with sharing meta (`systemAudioMode: 'sharing'`). The end
  still consumes the restore point, answers the waiters, clears the deadline, runs the route
  ports and drops the receiving flag, but writes the title, releases the owner and sets idle only
  while the placeholder is current or the `'system-audio'` owner's meta is not the sharer's; the
  sharer's claim is left to the capture module (the narrowest rule: any other state keeps its
  handling). The start never takes the sharer's meta as its restore point, whether the share is
  still claimed or its transition teardown left that title idle (`system-capture.ts` sets idle
  and keeps the meta), because restoring it after the received share would show "System Audio
  Sharing" while idle. A read-only query, `hasTrustedSystemAudioReception()` (a start claiming or
  holding its restore point, the placeholder current, or the receiving flag set), lets the PRO
  coordinator end the slot over this device's own publication only while the slot still holds a
  reception: its cleanup's guard keeps `playback.mode === 'system-audio'` and now reads
  `!latestView.isLocalOwner || hasTrustedSystemAudioReception()`, so the guard is unchanged for
  a listener's view. That is the S11 case, a sharing claim made while this device still received:
  before, the local-owner guard skipped the whole end and left the receiving flag set with no
  source and the restore point held for a later end to replay over the sharing meta. The end's
  rule itself applies to every caller, a listener's view included: a sharer's SFU publisher
  recovery releases the lease and acquires it again while capture keeps sharing, the release's
  idle view is not the local owner's, so the cleanup runs the end over the capture's claim, and
  capture is not told during that expected lease transition nor claims again after the
  re-commit. Before 5B-G4 that end released the claim and left playback idle with no title for
  the rest of the share; since 5B-G4 the sharer keeps its sharing title (pinned after the 5B-G4
  review, anchor tests below). The guard
  stays rather than going: every reconcile of the own publication (each 15 s heartbeat) runs
  that cleanup, and an unguarded end would bump the generation, cancel every waiter, run the
  route ports and stamp the `/debug sa` cleanup time on every heartbeat of a sharer. A stale held
  restore point on a sharer (a reception interrupted, then the sharing claim) is consumed with no
  title write at the next end, and a later start overwrites it. Since 5B-G5 (owner decision P5-D5
  A, gap 7) an end nested in a start before its placeholder claim (the start's `stopAllMedia`
  emits `system-audio:force-stop` while local capture runs, and the guest's listener ends the
  reception) ends what preceded that start, not the start: the slot stays `'claiming'` with the
  start's generation and restore point, so the start commits into `'held'`, its STOP or share end
  restores what it took, and a boundary wait opened after that end joins the start. The nested
  end still answers the open waiters (false, as before), clears the deadline, runs the route
  ports and drops the receiving flag, and writes no title, releases nothing and sets nothing
  idle, because the start claims the slot right after. Before, it consumed the start's restore
  point and moved the generation on, so the start's own end left no title and a wait opened
  after it joined a generation no start commits. Only an end before the claim is nested in this
  sense: one that lands once the placeholder is up (from a listener of the claim; none is known)
  ends that start as any end does. 5B-G4 comes first on purpose: a start over the sharer's title
  takes no restore point, so on a PRO device that was sharing (the only production path, which
  needs a second desktop sharer) the share end still leaves no title rather than "System Audio
  Sharing". The LAN-direct order part of gap 7 is kept: the coordinator arms its direct receive
  deadline after the start returns, so the nested force-stop cannot clear it, and the 5B-G2 depth
  counter keeps that force-stop from ending the new subscription. Since 5B-G6 (owner decision
  P5-D5 A, gaps 11 and 12) the coordinator hears two route closures. A LAN-direct publisher's
  `'stopped'` close (sent only from its explicit stop, before it releases the share) closes the
  current receiver route, live or not, and the transport now calls a new callback,
  `onLiveRouteStopped` (`ProSystemAudioDirectTransportCallbacks`, after `acceptClose` closed the
  route); the coordinator checks the live direct publication (generation, publication id, remote
  owner and its own key), clears the direct receive deadline, detaches its route and ends the
  reception while the slot still holds one (`hasTrustedSystemAudioReception()`; the end leaves a
  successor alone), with no notice. It keeps the publication key, so a heartbeat of the
  unchanged live state begins nothing again (the direct branch begins only on a key change, and
  no ended mark is needed), and the post-share restore still follows the server's idle state,
  because the view drives it; PRO room playback stays blocked while the view is live, so the
  early end starts nothing early. An end rather than an interrupt: an interrupt keeps the placeholder with receiving off, which shows the play button's loading
  spinner and reports the Media Session as paused on every LAN-direct listener until the idle
  state, a new visible state on the most common stop path; the end shows what the idle state
  shows, only earlier. `'superseded'` and a non-live `'fallback'` close the route only, as before.
  The PRO SFU subscriber's own budget expiry (its `'stopped'` event marked `expired` for
  the live remote publication) clears the disconnect grace, detaches the route and interrupts with
  `deadline: 'route'`, with no notice, keeping the placeholder and the key; the idle state then
  ends the reception, or, when it is late, the next heartbeat's refused subscribe (one
  `connection_unstable` and the no-network backoff,
  `system-audio-subscriber-watchdog.test.ts` "PRO SFU subscription that rejects synchronously",
  unchanged) comes first. Every PRO SFU descriptor carries the share's live budget
  (`liveExpiresAt`: two hours, or a promotion's fresh budget), the instant the server's alarm ends
  the share and the publisher's capture stops; the listener's timer needs no network hop, so it
  usually fires first at the normal end of every PRO SFU share that reaches its two-hour limit,
  promoted or not (and long before a late idle state). `src/pro-room/server-deadline.ts` measures
  this budget, the publisher's and the capture's by the PRO room server's clock, so the clock of
  a device cannot end a share early or refuse one; while that clock is unknown the listener
  connects and the server ends the share. Each SFU listener therefore shows the pending state (the play button's loading spinner,
  the play icon off, the Media Session reporting paused) from its budget until the idle state,
  usually about a second, where before 5B-G6 it showed the share playing in silence. An interrupt
  rather than an end there: the stop is the listener's own timer reading the budget, not a
  publisher or server signal, so the view still holds the share live; and an end would need the
  5B-G2 ended mark for an unchanged expired live state, so that a late heartbeat would not show
  `connection_unstable` over an idle slot, which would change that pinned retry path. P5-D5 A
  left end or interrupt to the plan, so an end with the ended mark stays a later option with no
  frame change; the device sheet has no two-hour share. The coordinator's own subscriber stops
  are not marked `expired`, so the handler ignores them; each does its slot work itself. The
  maintained contract
  is [System-audio receive ownership](system-audio-receive-ownership.md).
- **Target single owner:** the receive-slot module `src/network/system-audio-receive-slot.ts`
  (owner decision P5-D4 A, 2026-10-25; created in Phase 5 C4-2, deferred-only). Route adapters
  register and call begin, attach, interrupt, resume, detach, adopt and end; the later Phase 5
  increments move the attaches and the route cleanups into it (the bus pairs moved in C4-6, the
  PRO coordinator's retire of the Standard SFU route became the adopt in C4-7, and C4-8 removed
  the guest's compatibility aliases of the slot's names).
- **Allowed requesters:** the route adapters through the slot: the Standard direct call
  (`system-audio-guest.ts`), the Standard SFU guest (`system-audio-sfu.ts`) and the PRO
  coordinator (`src/pro-room/system-audio-service.ts`), which the PRO SFU and LAN-direct
  transports feed; those transports never call the slot. `src/audio/system-capture.ts` claims the `'system-audio'` playback owner for
  this device's own share (the sharer's claim, not a reception; the guard's CHECK 9 counts it
  apart, and since 5B-G4 the slot's end and start tell it apart by its sharing meta) and
  otherwise only emits `system-audio:*` events, as the Standard host does.
- **Lifecycle operations:** begin reception, attach, set receiving, claim the playback owner, arm
  or clear the receive deadline, interrupt, resume, detach, adopt, expire, cleanup with meta
  restore. Since 5B-G1 the attach and the resume pass the slot's fence first (the receive
  placeholder is the current meta) and a refused one detaches the route. Since 5B-G2 the PRO
  coordinator ends its route (and marks the publication ended) on a force-stop outside its own
  start and on a refused SFU track. Since 5B-G3 a failed Standard SFU re-subscription that
  attached nothing while the slot is receiving hands the reception off under the slot deadline.
  Since 5B-G4 the end leaves the sharer's claim (a `'system-audio'` owner with sharing meta)
  alone, the start takes no restore point over the sharer's title, and the PRO coordinator asks
  `hasTrustedSystemAudioReception()` before it ends the slot over its own publication. Since
  5B-G5 an end nested in a start before its placeholder claim keeps that start's claim,
  generation and restore point. Since 5B-G6 the PRO coordinator ends the reception on a
  LAN-direct publisher's `'stopped'` close and interrupts it on its SFU subscriber's budget
  expiry. A listener's own Pause (Media Session or the app's Play button, through
  `setSystemAudioLocallyPaused`) disables the received tracks and nothing else: every attach and
  resume applies it again, and a start and an end clear it.
- **Deadline owner:** per route today, named at each start and interrupt since C4-6
  (`ReceiveDeadline`). Standard P2P: the 30 s receive watchdog, the receive slot's since C4-2
  (timer `sys-audio-guest-receive-watchdog`, the guest receive watchdog in the guard's
  findings; `deadline: 'slot'`), and the direct call's own replacement watchdog; both expire the
  reception through `expireTrustedSystemAudioReception`. PRO SFU: the subscription retry
  backoff (2.5 s doubling to 30 s); since 9.0.1 it begins without the slot deadline (G1;
  `deadline: 'route'` since C4-6, `receiveWatchdog: false` before). PRO LAN-direct: since 9.0.2
  it also begins with `deadline: 'route'`, and the service's direct receive deadline
  (`DIRECT_RECEIVE_DEADLINE_TIMER`, 30 s from `SYSTEM_AUDIO_RECEIVE_TIMEOUT_MS`) only
  reports the failure once and keeps the listener in reception for a late track (G5).
  Standard SFU guests react to the slot's expiry through their `onDeadline` port (the
  `system-audio:receive-timeout` bus listener until C4-6).
  Target: one receive deadline per attempt in the slot.
- **Route parity (owner decision P5-D10 A, recorded in 5B-G1):** Phase 5 changes no parity
  between the routes; the differences below are kept on purpose. 5B-G2 and 5B-G6 completed the
  last two rows in their own changes. Since 5B-G6 the PRO SFU subscriber's own budget expiry
  interrupts the reception with no notice (gap 12), usually just before the server's idle state at
  every PRO SFU share's two-hour end, so PRO SFU listeners show the pending state briefly there.

  | Aspect                                              | Standard direct                       | Standard SFU                            | PRO SFU                                                                                | PRO LAN-direct                                              |
  | --------------------------------------------------- | ------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
  | Playout hint 0.5 s                                  | yes                                   | yes                                     | yes                                                                                    | none                                                        |
  | Initial unmute wait (2 s)                           | yes                                   | no                                      | no                                                                                     | no                                                          |
  | Decoder primer                                      | on arrival, before the trust boundary | once the slot confirms the graph        | once the slot confirms the graph                                                       | once the slot confirms the graph                            |
  | Which attach starts the reception                   | `first-for-slot`                      | `first-for-route`                       | `every-attach`                                                                         | `every-attach`                                              |
  | Deadline                                            | slot 30 s                             | slot 30 s                               | route: backoff 2.5 to 30 s                                                             | route: direct deadline 30 s                                 |
  | Deadline notice                                     | `receive_failed`, end                 | `receive_failed`, end                   | `connection_unstable` once per generation, placeholder kept                            | `connection_unstable` once per generation, placeholder kept |
  | Live route failure                                  | silent end, SFU handoff (gap 8)       | `receive_failed`, end (gap 8)           | `connection_unstable`, retry                                                           | `connection_unstable`, fallback                             |
  | Failed first subscription                           | n/a                                   | silent until the slot deadline (gap 13) | `connection_unstable`, retry                                                           | fallback, `connection_unstable`                             |
  | Error while pending                                 | silent end (gap 14)                   | n/a                                     | n/a                                                                                    | n/a                                                         |
  | Refused attach (slot ended or another owner, 5B-G1) | call kept open, route media dropped   | subscription closed, route frozen       | subscription stopped, publication marked ended (5B-G2); a refused resume keeps it open | route media dropped, route kept open                        |
  | Publisher's explicit stop                           | STOP frame: end                       | STOP frame: end                         | server idle state: end                                                                 | `'stopped'` close: end (5B-G6), then the server idle state  |

  Gaps are those of [Today's gaps](system-audio-receive-ownership.md#todays-gaps).

- **Timing-constant home:** the deferred-only `src/network/system-audio-media.ts` (Phase 5 5A,
  C4-1). It holds the receivers' playout-delay hint (`SYSTEM_AUDIO_PLAYOUT_DELAY_S`, 0.5 s, set
  through `applySystemAudioPlayoutDelay` on the Standard direct, Standard SFU and PRO SFU
  receivers; the PRO LAN-direct receiver sets none), the senders' 256 kbps stereo bitrate and
  music constraints (`tuneSystemAudioMusicSender` for the Standard direct call and both SFU
  publishers; `tuneSystemAudioLanDirectSender`, bitrate only, for PRO LAN-direct, which also sets
  back a sender that lists no encoding) and the Cloudflare Realtime STUN entry, 15 s request
  deadline and 1 MiB response cap both SFU transports share. Since C4-2 it also holds the
  receive deadline `SYSTEM_AUDIO_RECEIVE_TIMEOUT_MS` (30 s), which the slot's watchdog and its
  trust-boundary wait (`TRUSTED_BOUNDARY_WAIT_MS`), the direct call's replacement watchdog and
  the service's direct receive deadline (`DIRECT_RECEIVE_DEADLINE_MS`, imported from here since
  C4-7, through the guest alias before) read. No eager module
  may import it or the slot (`vite.config.ts` `DEFERRED_ENTRY_MODULES`). `RECOVERY_DELAY_MS` and
  `SUBSCRIBER_RETRY_MAX_DELAY_MS` stay in the service: they time the PRO coordinator's own
  deadlines (`deadline: 'route'`) and the service's lease and publisher retries (RO-20), not the
  slot's, and no receive-slot increment moved them.
- **Anchor tests:**
  - Supersession: `src/network/__tests__/system-audio-guest.test.ts` "does not let a stale async
    stream failure tear down its replacement connection"; for the slot's generation, "gives a wait
    opened while a start commits that start, and refuses a start nested in it".
  - User pause/stop: `system-audio-guest.test.ts` "cancels a muted-track wait on force-stop and
    fences its late unmute from a successor"; for a listener's own Pause,
    `src/network/__tests__/system-audio-receive-slot-lifecycle-contract.test.ts` "silences this
    device, also over a replacement call, until the listener plays again" and "ends with the
    share, so the next share is heard, and never starts without one".
  - Teardown: `system-audio-guest.test.ts` "restores previous meta when an active adapter-level
    receive cleanup runs" and, for the slot's end through a registered route, "closes the direct
    call, its source, primer and replacement watchdog on another route's cleanup".
  - Visibility: `src/pro-room/__tests__/system-audio-receive-slot-pro-contract.test.ts`
    "visibility: a hidden page keeps the retry running and attaches in the background".
  - The slot's trusted reception (C4-2) is pinned through the names the routes call by the
    `system-audio-guest.test.ts` group "trusted reception: generation, waiters, restore point and
    watchdog", written before the move and unchanged by it.
  - The direct call's attach through the slot (C4-3) is pinned, before the move, by the
    `system-audio-guest.test.ts` group "direct call attach" (the stream object itself on the
    widener input, attach failures on the call's `/debug` channel) and by
    `src/network/__tests__/system-audio-receive-evidence-logs.test.ts` "logs the primer once per
    stream key, at the stream, never again at the attach" and "reports the P2P primer apart from
    its source, and neither once the current call closes".
  - The Standard SFU's attach through the slot (C4-4) is pinned, before the move, by the
    `src/network/__tests__/system-audio-sfu.test.ts` group "guest SFU attach: graph, primer and
    reception start per subscription" (the track in a stream of its own, the primer, one
    reception start per subscription and again on a re-publication with its own limit, the
    cleanup ending the reception only after an attach, the context warning only once the graph
    is confirmed) and by the evidence suite's "logs connected and a primer again for a
    re-publication's track, once per subscription"; the two-hour limit per subscription and the
    SFU `/debug` keys by the lifecycle contract suite.
  - The PRO coordinator's receive inputs through the slot (C4-5) are pinned, before the move, by
    the `src/pro-room/__tests__/system-audio-receive-slot-pro-contract.test.ts` group
    "coordinator receive inputs (attach, resume, interrupt)" (a `'subscribed'` inside the
    disconnect grace, a disconnect held past it with no deadline armed, a `'subscribed'` after a
    retry detached the source, and every coordinator attach starting the reception again) with
    that suite's SFU, LAN-direct, retry, fallback and promotion rows and the pro-transport
    contract suite, which run the service with real state.
  - The bus pairs as slot inputs (C4-6) are pinned, before the move, by the Standard and
    lifecycle contract suites, which since then read a handoff as the slot deadline re-armed from
    it (the `/debug` guest keys) and a receive timeout as the deadline's warn line, and by the
    Standard suite's "the slot deadline lets the SFU adapter drop its subscription before the
    reception ends, and shows receive_failed after the title is back"; after it by the
    `system-audio-guest.test.ts` deadline-reaction and handoff rows and the
    `system-audio-sfu.test.ts` group "guest SFU receive slot inputs" (the guest-role check on
    both inputs, the SFU's deadline-only port).
  - The PRO coordinator's adopt (C4-7) is pinned, before the move, by the PRO contract suite's
    two S7 rows (a Standard-to-PRO switch retires an attached or a still-connecting Standard SFU
    subscription and thaws its share route with no activity change, notice or force-stop, and
    leaves the placeholder and the Standard start's slot deadline as they were), its S11 rows
    and the `system-audio-service.test.ts` rows "retires the Standard SFU guest route at the top
    of every live reconcile, whoever publishes, and never on idle" (since 5B-OV1 "retires the
    Standard SFU guest route on no live reconcile, whoever publishes, and never on idle") and
    "skips the receive end in the coordinator cleanup while this device publishes, the reset
    included" (the local-owner guard and the reset order; since 5B-G4 "ends the reception in the
    coordinator cleanup while this device publishes only when the slot still holds one ...");
    after it by the
    `system-audio-sfu.test.ts` row "is retired by the PRO coordinator's adopt" (the SFU's retire
    through the real slot adopt).
  - The removal of the guest's compatibility aliases (C4-8) is pinned, before it, by the suites
    that called the slot through them, which import the slot's own names since then with their
    assertions unchanged (`system-audio-guest.test.ts`,
    `src/player/__tests__/file-prepare-pause.test.ts`,
    `src/storage/__tests__/recovery-owner-transition.test.ts` and
    `src/youtube/__tests__/load-lifecycle.test.ts`; `system-audio-sfu.test.ts` moved its stubs
    with the SFU's imports), and by the resource-ownership guard test "allows no route adapter a
    direct write".
  - The attach fence (5B-G1) is pinned by rows that failed before it: the
    `system-audio-guest.test.ts` group "attach fence: the slot ended or another owner plays
    (5B-G1)" (an attach after an end or a successor returns `'not-receiving'` before the graph,
    writes nothing and drops the route's source and primer; a resume after either claims nothing
    and drops them; a refused replacement direct call stays open with no replacement deadline
    until STOP), the Standard suite's "S9, fixed in 5B-G1" and "S9 (SFU), fixed in 5B-G1", the
    PRO suite's "S8b, fixed in 5B-G1", the "successor during initAudio" pair and "5B-G1: a
    'subscribed' for the live publication after a successor replaced the placeholder ...", and
    the transport suite's two "S8b ($route), fixed in 5B-G1" rows. The host guard row
    `system-audio-host.test.ts` "keeps an opened direct call with no close or error for 60 s with
    no SFU handoff" (passes before and after) shows, with the Standard S9 row's open call, that a
    refused direct attach causes no host handoff. `system-audio-sfu.test.ts` reads the
    placeholder as committed (its start is a stub), and `system-audio-service.test.ts`'s stubbed
    start commits it and its stubbed end retires it.
  - The PRO coordinator's force-stop and successor teardown (5B-G2) is pinned by rows that
    failed before it: the PRO suite's pair "5B-G2 ($route): force-stop ends the PRO reception
    without a restore, and the coordinator source and primer with it ..." (SFU: the subscription
    closes; LAN-direct: an attached direct source and primer drop while the route stays open
    until the room reset; on both a heartbeat of the same publication subscribes, attaches and
    begins nothing; the LAN-direct row also fails if the force-stop teardown skips a LAN-direct
    publication), "G6 and 5B-G2: a force-stop during a retry backoff ..." (the pending retry
    never subscribes), "5B-G2: a force-stop while a retry's
    subscribe is in flight ..." (no warn from the retry's catch), "trusted boundary, 5B-G2: ..."
    (the boundary's refusal closes the subscription) and the "S9 (SFU), fixed in 5B-G1" row (the
    fence's refusal closes it); the transport suite's "S8b (SFU), fixed in 5B-G1" row (one
    `tracks-close`, no new session) and the pair "5B-G2 (SFU): $cause between the exposed track
    and the completed subscription ..." (a force-stop or a successor while `renegotiate` is in
    flight: no notice, one `tracks-close`, no new Realtime session within 60 s, the reconcile
    catch's fence). Guards that pass before and after: the PRO "begin re-entrancy" row (the new
    subscription stays open after the nested force-stop, which the depth counter protects),
    "5B-G2 guard: after a force-stop ended a publication, the next publication begins and
    attaches again" and the transport "begin re-entrancy (LAN-direct)" row; the LAN-direct rows
    of the S8b and S9 pairs keep the route open, and the transport row "expected today: a direct
    track delivered after a force-stop ..." keeps it open until the share end closes it. The two
    accepted cases above are pinned with today's outcome: the PRO row "accepted with the open
    LAN-direct route (RO-04): a receiver fallback ..." (one `connection_unstable`, nothing else
    changes; it fails before 5B-G2 only at its precondition, the dropped source) and the end of
    the PRO row "5B-G1: a 'subscribed' for the live publication after a successor replaced the
    placeholder ..." (the subscription stays open through a heartbeat, with one subscribe and one
    start, until the share end closes it; unchanged from before 5B-G2).
  - The Standard SFU re-publication handoff (5B-G3) is pinned by rows that failed before it:
    the Standard suite's "re-publication, fixed in 5B-G3: a failed re-subscription while
    receiving hands the reception off to the slot deadline ..." (the subscribe fails with no
    pending READY: pending under the placeholder with the slot deadline armed at the failure,
    then one `receive_failed` and the previous title 30 s later) and its pair "5B-G3: an ICE
    failure of the re-subscription $when hands the reception off the same way" (the subscriber
    PC fails before the offer exposes its track, or while the exposed track waits in
    `initAudio()`). Guards that pass before and after: "5B-G3 guard: a READY inside the deadline
    a failed re-subscription leaves subscribes and attaches with no notice", and the rows that
    keep the helper's two conditions, the Standard "a live subscriber connection failure ..."
    (an attached subscription ends with `receive_failed`, gap 8), the lifecycle "expected today:
    a failed first SFU subscription ..." (gap 13) and the Standard "S3: a handoff re-arms the 30 s slot
    deadline from the handoff, not from START" (each fails when its condition is dropped).
  - The sharer's own claim (5B-G4) is pinned by rows that failed before it: the PRO suite's
    "S11, fixed in 5B-G4: a sharing claim made while still receiving ends the reception under
    the claim ..." (receiving drops with the claim intact, through the reset and a force-stop),
    "begin re-entrancy: ..." (activities `['pending']`, no idle flash) and "5B-G4: a remote share
    that begins over an idle stale sharing title ... leaves no title when it ends"; the
    `system-audio-service.test.ts` pair "ends the reception in the coordinator cleanup while this
    device publishes only when the slot still holds one ..." (the query mocked false: no end, as
    before; true: one end on a heartbeat bind and one on the reset); and the
    `system-audio-guest.test.ts` rows "leaves a 'system-audio' claim with sharing meta alone at
    the end, and still ends the reception (5B-G4)" and "takes no restore point when a start begins
    over $over (5B-G4)" (an active sharing claim, an idle stale sharing title). New with the
    query: `system-audio-guest.test.ts` "answers whether the slot holds a reception ..." (each of
    its four conditions alone). Guards that pass before and after: the PRO "5B-G4 guard: a remote
    share that begins while this device's sharing claim is active ..." (fails if the start takes
    the sharer's meta once the end leaves the claim alone), "5B-G4 guard: a sharer's heartbeat
    reconciles end nothing in the slot ..." (the `/debug` cleanup time stays; fails without the
    service guard), the S11 row "a listener that becomes the publisher keeps its sharing claim
    ..." and the guest unit "5B-G4 guard: still restores a receiving 'system-audio' owner whose
    meta a meta-null writer cleared" (fails if the rule narrows to the placeholder only). Added
    after the 5B-G4 review, for a path the change already covered: the PRO "5B-G4: a sharer whose
    view passes through idle while its capture still runs (publisher recovery's release and
    re-acquire) keeps its sharing claim" (fails on the parent of 5B-G4: playback idle with no
    title after the release's idle view) and the service suite's "publisher recovery reaches the
    slot end through the release's idle view while this device's capture keeps sharing" (passes
    before and after: the real recovery runs the end between the release and the re-acquire,
    and capture is not told).
  - The nested end's restore point (5B-G5) is pinned by rows that failed before it: the
    `system-audio-guest.test.ts` rows "keeps the start's restore point through a cleanup nested
    in the start, which still answers an earlier wait false (5B-G5)" (was "lets a cleanup nested
    in the start empty the restore point while the start still commits": STOP now restores the
    title from before the start) and "answers a wait opened after a cleanup nested in the start
    with that start (5B-G5)". Guards that pass before and after: the guest unit "5B-G5 guard: an
    end inside the start once its placeholder is up ends that start" (fails if every end inside
    a claiming start counts as nested), the PRO "begin re-entrancy" row (its result is unchanged:
    since 5B-G4 its start takes no restore point over the sharer's title) and the transport
    "begin re-entrancy (LAN-direct)" row (the direct deadline armed after the start). Since
    5B-G5 the guest unit query row "answers whether the slot holds a reception ..." sets its
    placeholder-only step directly.
  - The route closures the slot hears (5B-G6) are pinned by rows that failed before it: the
    transport suite's "gap 11, fixed in 5B-G6: a publisher close 'stopped' ends the LAN-direct
    reception at once with the previous title ..." (was "expected today: a publisher close
    'stopped' closes the LAN route without telling the slot ...": idle with the previous title at
    the close, no notice or close back in 60 s, two heartbeats begin nothing, the share end asks
    for the post-share restore once), "5B-G6: a publisher close 'stopped' before any track ends
    the pending reception at once ..." (no notice at 30 s; until the 5B-G6 review its title also
    claimed the direct receive deadline's clear, which it cannot see) and the first half of
    "two-hour budget re-publication case, gap 12 fixed in 5B-G6 ..." (at the promotion budget: one
    `tracks-close`, receiving off, pending, no source or primer, no notice; the heartbeat half
    unchanged). Added in the 5B-G6 review, both failing without the change: the transport row
    "5B-G6: a plain share's two-hour end (no promotion) reaches the subscriber's own budget expiry
    first ..." (at the share's budget: one `tracks-close`, the `'system-audio'` mode kept with
    activity pending, no source, primer or notice; the idle state then gives the previous title
    and one restore; on the parent the slot stayed playing until the idle state) and the service
    unit row "clears the direct receive deadline on the live publisher's 'stopped' close and ends
    the reception only while the slot holds one (5B-G6)" (another publication or owner changes
    nothing; fails without the deadline clear or with an unguarded end). Not pinned, harmless:
    the SFU stop handler's ended-mark check (after a 5B-G2 route end the subscriber is already
    stopped and a second interrupt is a no-op). Guards that pass before and after: the
    transport rows "5B-G6 guard: a publisher close 'superseded' closes the LAN route without
    telling the slot ..." (fails if the transport reports every close) and "5B-G6 guard: the
    subscriber stop the coordinator's own cleanups run emits 'stopped' with the live, unexpired
    descriptor, which changes nothing in the slot" (fails without the expiry condition). New
    with the callback:
    `src/network/__tests__/pro-system-audio-direct.test.ts` "reports only a publisher's 'stopped'
    close of the current receiver route, once and with no close back (5B-G6)" and the PRO suite's
    "5B-G6: a publisher's 'stopped' close ends the reception with the previous title and no
    notice; after a successor replaced the pending placeholder it leaves the successor alone"
    (through the fake transport's `publisherStopped`).
  - The removal of the coordinator's adopt at the top of every live reconcile (5B-OV1, neutral;
    old-version survey, OV-A03 note) is pinned, before and after, by the PRO suite's "5B-OV1
    guard: a Standard READY delivered in a PRO room starts no Standard subscription" (the frame
    reaches the Standard SFU adapter, which refuses it with no host connection; it fails once a
    host connection is set), its two S7 rows (the room turning PRO still retires an attached or
    a still-connecting Standard subscription) and the transport rows "expected today ($route):
    heartbeats and a room-context re-emission while receiving reuse the live route ...". The
    service unit row "retires the Standard SFU guest route on no live reconcile, whoever
    publishes, and never on idle" fails on the parent, where four live reconciles adopted. The
    two remaining adopt sites are pinned by the S7 rows (the room turning PRO, on the real bus;
    the service unit suite clears the bus after each test, so its listeners hear only its first
    test) and the service unit row "retires a failed playing SFU subscription inside the
    placeholder until the retry track attaches" (a retry's cleanup).
  - The removal of the host side of the Standard SFU capability negotiation and of the READY
    `'all'` fence (5B-OV2, old-version; survey OV-B05, OV-B06) changes only the sender of the
    slot's Standard inputs. A host on this build treats every LAN guest as SFU-capable (a LAN
    guest past the eight direct slots, a late LAN guest of an all-SFU share and a failed LAN
    direct call go to the SFU with `'all'`; no peer is `'unsupported'`), ignores the guests' SFU
    capability marker (no handler is registered; Phase 5.5 train 3, OV-F06, later stopped the
    guest sender and removed the kind, its validator and payload type, so the marker a 9.0.16 to
    9.0.21 guest still sends meets no validator or handler) and sends a failed-direct
    remote peer READY
    `{ audience: 'remote', handoffFromDirect: true }` where it sent `'all'`. The Standard suite's
    "OV-B06 acceptance (route direct): ..." and its pair "OV-B06 acceptance (route unselected,
    guest classified $type): ..." pass before and after: the unchanged 9.0.12/9.0.13 guest code
    takes that READY from the `'direct'` route (end, reset, a start with the same surface) and,
    after the host's STOP and START, from `'unselected'` (the marker passes the LAN check even
    for a guest classified local), freezes `'sfu-remote'` with `guestRejectLateDirectRoute`,
    subscribes and refuses a late direct call. The host-side rows that failed before it are in
    `system-audio-delivery.test.ts`, `system-audio-host.test.ts` (a ninth LAN guest starts on
    the SFU with no STOP; a failed LAN direct call gets STOP, START and the SFU handoff),
    `system-audio-sfu.test.ts` (the READY audience, the late LAN retry from the peer event alone)
    and `system-audio-start.test.ts` (the SFU module's late-LAN START sender went with the
    capability handler; five START senders remain). Since train 3, `system-audio-start.test.ts`
    "drops the raw SFU capability marker 9.0.16 to 9.0.21 guests still send, ..." passes before
    and after: through the protocol router and the guest's exact live connection, the marker
    changes no frame, call, publication or route.
  - The START `surface` and SFU_READY `audience` requirement (5B-OV3, old-version; survey
    OV-A08) changes only which frames reach the slot's Standard inputs: a START needs a bounded
    `surface` string (an unknown one still reads as DISPLAY) and a READY an `audience`, as every
    9.0.12 and 9.0.13 sender includes; a READY with the old `tracks` list stays refused, and the
    SFU adapter copies the audience instead of defaulting it. Pinned by
    `src/network/__tests__/protocol.test.ts` "rejects a START without a surface (5B-OV3)" and
    "rejects a READY without an audience (5B-OV3)" (both fail on the parent) and "accepts an
    unknown short surface and reads it as display; refuses an unbounded or non-string one"
    (passes before and after). The removal of the dead channel argument of
    `system-audio:incoming-call` (5B-OV3, neutral; SA-9) keeps the direct call's log lines, timer
    names (`sys-audio-guest-replacement-watchdog-STEREO`, `sys-audio-guest-trust-gate-STEREO-<n>`)
    and `/debug sa` channel record, pinned by the receive evidence-log suites and
    `system-audio-guest.test.ts`.
  - Cross-owner: `src/pro-room/__tests__/system-audio-subscriber-watchdog.test.ts` runs the real
    guest module and slot with the service (G1), with a spy retire registered for the Standard
    SFU route since C4-7. `system-audio-service.test.ts` hand-mocks state, so it cannot see the
    routes' interplay; it stubs the slot's start, trust boundary and end (the guest aliases
    before C4-7) and registers a spy retire for the Standard SFU route with the real slot (it
    mocked the SFU module's cleanup before C4-7). Since C4-5 it runs the real slot attach with
    the receiving flag and owner claim stubbed, and its assertions on those writes moved to the
    real-state PRO contract suites. `system-audio-sfu.test.ts` stubs the same three slot inputs
    the Standard SFU calls (the guest aliases before C4-8) and runs the rest of the slot.
  - Guard: the resource-ownership guard fails when the PRO SFU reception start arms the guest
    watchdog while `SUBSCRIBER_RETRY_MAX_DELAY_MS` is not below `SYSTEM_AUDIO_RECEIVE_TIMEOUT_MS`
    (read from `src/network/system-audio-media.ts` since C4-2), and when an armed
    `beginTrustedSystemAudioReception` start (any use without the literal
    `{ deadline: 'route' }` since C4-6) appears in a new function. The
    start returns early while the placeholder is active, so an armed start on the retry path
    would re-arm the watchdog before the SFU start runs. Since 5B-G2 the coordinator's two
    starts sit in a `try`/`finally` depth wrapper; the check still finds the SFU start as a
    direct call before the subscribe in the same function (one SFU reception start). Since Phase 5 prep (T5) it also counts the
    slot's direct writers per file, exactly: `setSystemAudioReceiving` value uses (3: the slot),
    `claimPlaybackOwner` uses that can claim `'system-audio'` (3: the slot 2 and the sharer's own
    claim in `system-capture.ts`), `widener.input` uses (3: the file playback route's 2 in
    `engine.ts` and the slot's 1) and raw `'systemAudio.isReceiving'` writes outside
    `src/player/ownership.ts` (1: the `leaveSession` batch reset in `peer.ts`). C4-2 moved two of
    the guest's receiving flag writes (the end of reception and the delivery-handoff interrupt)
    and its placeholder claim into the slot (guest 3 to 1 and 2 to 1; totals unchanged), C4-3 the
    direct call's attach, its last receiving flag write, owner claim and `widener.input` source
    (guest 1 to 0 on each; totals unchanged), C4-4 the Standard SFU's, which attaches through the
    same slot attach (Standard SFU 1 to 0 on each; totals 9 to 8, 6 to 5 and 5 to 4), and C4-5
    the PRO coordinator's, whose attach, resume and interrupts reuse the slot's attach, reception
    start and interrupt (service 5 to 0, 2 to 0 and 1 to 0; totals 8 to 3, 5 to 3 and 4 to 3).
    C4-6 and C4-7 changed no count, and since C4-8 the counts are final: the slot is the only
    receive writer, and no route adapter has an entry, so a route that writes the slot itself is
    an unsanctioned writer, not a raised count (guard test "allows no route adapter a direct
    write"). Since Phase 5 C4-1 it also keeps the media tuning in its home:
    in `src/network/system-audio-*.ts` and `src/network/pro-system-audio-*.ts`, only
    `system-audio-media.ts` writes `playoutDelayHint` or `maxBitrate` or names
    `stun.cloudflare.com` (3 sites), and a route adapter that re-types one of its timing
    constants is a copied-timing finding. Since C4-7 the import-graph guard
    (`scripts/check-import-graph.mts`, RULE D) fails any `src/pro-room/**` production import of
    `src/network/system-audio-guest.ts` or `src/network/system-audio-sfu.ts` (tests excluded),
    and a boundary whose target module no longer exists.
- **Status:** `duplicated`. Fix lane G5 (a PRO LAN-direct listener whose track arrived after the
  30 s watchdog stayed silent) is fixed in 9.0.2. G6 (each PRO SFU retry re-runs the reception
  start, including `stopAllMedia` and the host-started notice) is fixed in 9.0.3; its
  release-record item stays open for the device check.
  Phase 5 (slot); its first increment, C4-1, moved the media constants (planned for Phase 0d),
  C4-2 created the slot module with the trusted reception, C4-3 moved the Standard direct
  call's attach and primer into it, C4-4 the Standard SFU guest's, C4-5 the PRO
  coordinator's attach, resume, interrupts and detach, C4-6 the two bus pairs (the delivery
  handoff and the receive deadline's expiry) with an explicit deadline kind, C4-7 the PRO
  coordinator's adopt (the service imports no Standard receive adapter), and C4-8 removed the
  guest's compatibility aliases and made the slot's writer counts final. These moves form train
  5A and change no behaviour ([Phase 5 train 5A report](phase5-5a-receive-slot-2026-10-25.md));
  the record stays `duplicated` after it. The PRO coordinator still owns its own deadlines
  (`deadline: 'route'`: the re-subscribe backoff, the 2.5 s disconnect grace and the direct
  receive deadline) and cleanups (no end port), and the gaps the contract suites pin as today's
  behaviour ([Today's gaps](system-audio-receive-ownership.md#todays-gaps): the attach fence,
  an end that covers every route, route closes the slot does not hear, the re-entrant restore
  point) are behaviour changes for train 5B (owner decision P5-D5 A), each with its failing test
  first. Train 5B (9.0.16 / v789, released 2026-10-27): 5B-G1 added the attach fence (gaps 2 and 3), 5B-G2
  the PRO coordinator's force-stop and successor teardown (gaps 4 and 5), 5B-G3 the
  Standard SFU re-publication handoff (gap 1), 5B-G4 the sharer's own claim (gap 6), 5B-G5
  the nested end's restore point (gap 7) and 5B-G6 the route closures the slot hears (gaps 11
  and 12), and 5B-OV1 to 5B-OV3 removed old-version and dead paths around the slot (OV-A04, the
  coordinator's adopt on every live reconcile, OV-B05, OV-B06, OV-A08 and SA-9) with no owner
  change ([Phase 5 train 5B report](phase5-5b-receive-slot-behaviour-2026-10-26.md)); the record
  stays `duplicated`. Exception RO-39.

### RO-05 Guest YouTube re-align retry chains

- **Resource:** a Standard guest's iframe re-alignment through `guestRendezvousSync`
  (`src/youtube/sync.ts`: pause, seek, `playVideo`).
- **Current owners/flows:** the rejoin router (`src/player/local-output-rejoin.ts`, timer
  `local-output-rejoin-retry`; mainly lock-screen or OS PLAY) and the background-return chain
  (`src/player/background-return-sync.ts`, `rendezvousChain`, timer
  `background-return-sync-rendezvous-retry`). A PLAY that ends a local pause before the first host
  snapshot of a start waits in the router for the host's next frame. The local pause stays set until
  then, and the wait ends without an attempt when something else has ended the pause. Both chains
  space their retries with one schedule,
  `[250, 750, 1_500, 3_000, 5_000]`, each cancels only itself, and their only shared guard is the
  rendezvous busy and cooldown result. Since 9.0.1 both end on `youtube:set-local-paused` (G2).
  Since Phase 4 4B (P4-D7 B) the router also ends on `youtube:pro-listener-visible-pause`: a PRO
  listener's visible iframe PAUSE records the local pause without `youtube:set-local-paused`
  (whose PRO handler drops autoplay intent), and its PRO reconciliation retries would otherwise
  release it. A hidden stop of the iframe ends nothing, so a lock-screen PLAY retry outlives a
  browser stop while locked. Since the iOS return fix (2026-11-03), on iPhone and iPad only
  (`IS_IOS`; no other browser stops a hidden iframe), the native-control route
  (`src/youtube/native-control-authority.ts`) takes a Standard guest's unowned PAUSE for the
  browser's stop when it processes it while hidden, or within `BACKGROUND_STOP_RETURN_GRACE_MS`
  after the page shows again and before the participant moves focus into the iframe. Such a stop
  publishes no intent and ends nothing; once visible the route puts the local pause bit back down
  (so the heartbeat's play correction covers a second stop that a return rendezvous swallows) and
  hands the stop to the return chain (`runBackgroundStopSync`, one per return). The chain starts the
  guest rendezvous chain only for a return the background resume guard did not recover; a
  recovered return already runs its own. The hidden period is measured once, by the guard
  (`getLastObservedBackgroundReturn` in `src/core/background-resume-guard.ts`); the route keeps
  only per-return flags, which the next hidden event resets. The same route takes such a PAUSE for
  the browser's from a participant with playback control, whose observation would otherwise pause
  the whole room: a Standard operator and a PRO controller on iPhone, iPad and Android
  (`IS_ANDROID`; Chromium stops a hidden iframe and can play it again on the return). A Standard
  operator's stop goes to the return chain; a PRO room re-applies its checkpoint on every return,
  where the route only puts the local pause bit back down, and a stop processed after the return
  asks for that once more through `playback:local-output-rejoin`. A controller's native PLAY just
  after an Android return with such a stop rejoins locally. A PLAY while hidden still reaches the
  room and makes the next PAUSE the participant's own. A Standard host's iframe is the room's
  timeline, so its unowned PAUSE stays a room pause, and so does every other unowned PAUSE.
  Single-shot callers: `src/youtube/iframe.ts`, `src/ui/manual-sync-overlay-runtime.ts` and the
  host- or user-commanded attempts inside `youtube/sync.ts`. Since 9.0.885 a heartbeat that finds
  a guest over the coarse threshold behind also asks for one there (`realign: 'catch-up'`) when
  that guest's iframe loads slowly, instead of the plain seek that would only start the loading
  over. How far ahead of the room any attempt sends the iframe follows how long it took to load,
  which `src/youtube/guest-load-time.ts` measures; it sets no timer and starts nothing by itself.
  Both users of the lazy return chain load it through
  `src/player/background-return-sync-loader.ts`. A load that failed (a page without its installed
  copy, on a network that is not back yet) is tried again on the same schedule and on the browser's
  `online` event. The late Sync does not run after a newer return, a change of room or connection,
  or a local pause since the return.
- **Target single owner:** `local-output-rejoin.ts` as the re-align owner for participant-local
  automatic and OS-triggered attempts; `youtube/sync.ts` keeps the rendezvous primitive and
  host- or user-commanded attempts.
- **Allowed requesters:** OS and lock-screen PLAY (rejoin events), the background return
  (`app.ts` through `runBackgroundReturnSync`), a Standard guest's browser stop (iPhone and iPad,
  and an operator on Android) in a return the guard did not recover (the native-control route
  through `runBackgroundStopSync`), a PRO controller's browser stop after the return,
  the Sync button, the heartbeat of a Standard guest that loads slowly.
- **Lifecycle operations:** start a chain, retry on `busy`, wait for a host snapshot, retire on a
  new return (or a bounce's browser stop), a local pause or an identity change.
- **Deadline owner:** each chain's retry timer; the rendezvous cooldown in `youtube/sync.ts`.
- **Timing-constant home:** `LOCAL_OUTPUT_REALIGN_RETRY_MS` in `src/youtube/constants.ts`, which
  both chains import (Phase 4 4A, C3-I1); the rendezvous busy retry `MANUAL_RENDEZVOUS_RETRY_MS`
  and cooldown `RENDEZVOUS_COOLDOWN_MS` live beside it, as do the margin `RENDEZVOUS_MARGIN_SEC`
  and its limit for a slow guest, `SLOW_LOAD_MARGIN_MAX_SEC`. The schedule sits in that startup leaf
  rather than in either lazy chain module: a lazy leaf of its own became an extra chunk whose
  preload entries grew the eager graph. The browser-stop grace `BACKGROUND_STOP_RETURN_GRACE_MS`
  (1 s, since 2026-11-03) lives beside it and only the native-control route reads it. The 1 s is an
  assumption about when WebKit delivers the stop's PAUSED, pending device evidence (the device check
  is in [the iOS return train report](ios-youtube-return-train-2026-11-03.md)). Neither the route
  nor the return chain times the hidden period: both read the guard's classification of the last
  return, `getLastObservedBackgroundReturn()`, whose threshold `DEFAULT_RECOVER_THRESHOLD_MS` in
  `src/core/background-resume-guard.ts` is the guard's own (RO-51).
- **Anchor tests:**
  - Supersession: `src/player/__tests__/background-return-sync.test.ts` "replaces the previous
    return retry chain instead of stacking a second one"; `local-output-rejoin.test.ts` "drops a
    scheduled busy retry after the queue occurrence changes".
  - User pause/stop: `background-return-sync.test.ts` "lets a local YouTube pause during the retry
    wait end the chain" (a computer or Android phone), "on an iPhone, lets a local YouTube pause
    after the browser-stop grace end the chain" and "on an iPhone, keeps the retry chain through the
    browser stop whose PAUSE is processed just after the return"; `native-control-authority.test.ts`
    "on an iPhone, takes a PAUSE processed $processed for the browser stop: $browserStop" (the grace
    boundary), "on a computer or Android phone, keeps a PAUSE processed $processed the participant
    pause" and "on an iPhone, takes a PAUSE after a tap into the iframe for the participant pause,
    inside the grace"; `local-output-rejoin.test.ts` "cancels a busy YouTube retry on explicit
    PAUSE and permits the next PLAY" and "ends a reserved PRO YouTube retry on a PRO listener
    visible PAUSE and permits the next PLAY"; `native-control-authority.test.ts` "records a
    $visibility $room listener iframe PAUSE as a local pause, published as intent: $published"
    (only the visible PRO row emits the router's end event), and for a controller "keeps the stop of
    a hidden $device iframe local in a $room room" and "pauses the room with the PAUSE that follows
    a PLAY made while hidden".
  - Teardown: `local-output-rejoin.test.ts` "does not let a stale busy result schedule work into a
    restarted session"; `native-control-authority.test.ts` "on an iPhone, hands a hidden stop to
    the next return when the page hides again before the chain loads" and "on an iPhone, lets a
    pause intent before the chain loads cancel the hand-off".
  - Visibility: `background-return-sync.test.ts` "ignores a sub-second visibility bounce that is
    not a background return", "on an iPhone, aligns a sub-second bounce in which the browser stopped
    the hidden iframe, its PAUSE processed %s" and "on a computer or Android phone, keeps an iframe
    PAUSE just after a sub-second bounce the participant pause"; `background-resume-guard.test.ts`
    "reports a $hiddenMs ms return with the same classification recover() follows: $recovers" (the
    one measurement).
  - Both chains against the real `youtube/sync.ts` (Phase 4 4A, tests only):
    `src/player/__tests__/local-output-realign-cross-flow.test.ts`, "one media-key PLAY before the
    first host heartbeat of a new start", the P4-D7 cases (the P4-D7 B
    fix, a locked browser-stop row and a Standard-guest row), the P4-D8 cases and "iOS: return at
    the moment WebKit stops the hidden iframe" (2026-11-03: ten stop rows, one return chain at the
    guard threshold, two quick trips home, and "a pause the participant taps after the return" on a
    computer and on an iPhone). `e2e/youtube-background-stop-return.test.ts` runs the stop rows and
    the two trips in Chromium with an iPhone user agent, and two tap rows with a desktop guest. The
    two unit suites above still mock it.
  - Slow guest: `src/youtube/__tests__/guest-slow-network.test.ts`, on a scripted iframe that has to
    load every place it does not hold, as the real player does on a network of 400 kbit/s.
- **Status:** `duplicated`. One schedule since Phase 4 4A (C3-I1); both chains already end on the
  same local pause (G2). Owner decision P4-D7 B (2026-10-25, train 4B): a PRO listener's visible
  iframe PAUSE also ends the router's retries; browser stops while hidden still do not. Owner
  decision P4-D8 A (2026-10-24): the lanes are not coalesced (C3-I3 and C3-I4 are not done), and
  the double alignment after a quick unlock and the return chain's give-up while the host is
  buffering stay as the cross-flow harness pins them. The owner is asked again only if device
  evidence shows either one disturbing playback. iOS return fix (2026-11-03, device report): an
  iPhone Standard guest reopened at the moment WebKit stops its hidden iframe stayed paused until
  a tap. On iPhone and iPad the browser stop now ends no chain, the local pause bit is down after
  the return, and a sub-second bounce aligns after it; other platforms are unchanged. Owner
  decision (2026-11-04, the question in the iOS return train report): keep it as it is, so on iPhone
  and iPad an iframe PAUSE the guest makes within the 1 s grace without focus moving into the
  iframe is aligned over, as one made while a return rendezvous owns the iframe (about 2.3 s)
  already was. The fix ships in the App 9.0.37 train
  ([train report](app-9-0-37-train-2026-11-04.md)). Exception RO-48.

### RO-06 Host shared start, playlist queue and guided demo

- **Resource:** the host's pending shared-start deadline for the local-file source node and the
  start-and-publish-once step.
- **Current owners/flows:** the queue anchor (`armStandardHostCanonicalTimeline`,
  `getStandardHostPendingFileStartAt`, published by `startHostFileAndBroadcastPlay` in
  `src/player/transport.ts`) and the demo anchor (`setDemoHostStartAt`,
  `getPendingDemoHostStartAt` in `src/demo/host-start-anchor.ts`, a leaf the startup graph can
  read without the lazy demo timing module; `startDemoPlayback` in `src/demo/mode.ts`). The modes
  are mutually exclusive and other modules branch on `demo.active`;
  `armStandardHostCanonicalTimeline` declines demo output (`demo.active` with no resident file;
  demo tracks publish none) since train 4B (P4-D9), so demo playback never arms the queue anchor
  or its canonical timeline. A queue file started while the demo flag is still set (a track added
  to an empty playlist while the demo loads; an operator guest's track request is refused before
  dispatch, `refuseDuringHostDemo`) owns a resident and keeps the queue anchor and its PLAY, as
  before.
  The queue anchor validates its output identity; the demo anchor only checks that it lies in the
  future, and only demo code clears it.
- **Target single owner:** `transport.ts`: one pending shared-start anchor for both kinds,
  validated by output identity and revoked by transport pause and stop, and one
  start-and-publish-once primitive.
- **Allowed requesters:** queue PLAY and demo start; readers `src/network/sync.ts` (late-join
  bootstrap), `demo/mode.ts`, `src/player/playback.ts`.
- **Lifecycle operations:** arm the anchor, start the source (since App 9.0.851 with RO-01's
  hidden-start policy while the primitive owns the canonical timeline, so a Standard host with its
  screen off starts the next track on a clock that kept running), publish once only after that
  start commits (so a refused hidden start publishes nothing and the room waits), clear on pause,
  stop or exit.
- **Deadline owner:** the anchor timestamp in each module.
- **Timing-constant home:** `src/player/file-play-timing.ts`: the 200 ms shared start lead
  `LOCAL_FILE_START_LEAD_MS` (`DEMO_PLAY_START_LEAD_MS` in the lazy `src/demo/playback-timing.ts`
  aliases it), the 2 s `HOST_TIMELINE_TRUST_WINDOW_MS` (the file check is two-sided, the demo
  projection bounds only deadlines ahead) and the guests' 250 ms post-start sync ping
  `GUEST_START_SYNC_PING_DELAY_MS` (timers `playback-preload-host-sync`,
  `playback-finalize-host-sync`, `demo-play-host-sync`), all since Phase 4 4A (C3-I1). The
  old-version removal train dropped the 200 ms PLAY wire lead `LEGACY_FILE_SCHEDULE_AHEAD_MS`
  (survey OV-B01): PLAY carries only `hostStartAt`, and a guest starts a PLAY without it at
  receipt. Guests require DEMO_PLAY's `hostStartAt` and gate the host timeline on clock
  calibration alone (OV-B02 stage 1). Old-version removal train 2 (OV-F05, App build floor 787)
  dropped DEMO_PLAY's `hostPlayAt`, the start plus the separate 350 ms
  `DEMO_PLAY_SCHEDULE_AHEAD_MS` that only guests of 9.0.12 and older read: DEMO_PLAY and the
  late-join demo bootstrap carry only `hostStartAt`, and neither the DEMO_PLAY nor the PLAY
  validator reads a `hostPlayAt` a 9.0.14 host still adds.
- **Anchor tests:**
  - Supersession: `src/demo/__tests__/mode.test.ts` "does not restore stale media over a local file
    load started during exit".
  - User pause/stop: queue side `src/player/__tests__/concurrency-invariants.test.ts` "cancels a
    pending shared host start without advancing the paused position"; demo side missing (transport
    pause and stop do not clear the demo anchor).
  - Teardown: `src/demo/__tests__/mode-recovery.test.ts` "does not retry an aborted guest fetch
    after exit".
  - Visibility: demo side `src/demo/__tests__/shared-start-anchor.test.ts` "the demo host reports
    its own position after a hidden stall" and "a background-resume rebuild restarts the demo at
    its own position"; queue side, same file, "keeps the queue canonical timeline governing the
    host position across a hidden stall", whose rebuild still moves the host forward (train 4B,
    P4-D9); queue side while the page is hidden (App 9.0.851): the Standard host rows of
    `src/player/__tests__/output-recovery-transport-boundary.test.ts` and
    `src/player/__tests__/standard-background-playback.test.ts`.
  - Both anchors together (Phase 4 4A, tests only; flipped to the fix in train 4B):
    `src/demo/__tests__/shared-start-anchor.test.ts` (P4-D9).
- **Status:** `duplicated` (mutually exclusive modes). One lead since Phase 4 4A (C3-I1). The
  anchor investigation (owner decision P4-D9 A, tests only) found that when a queue item was
  selected before demo entry, demo playback armed that item's queue anchor and its canonical
  timeline governed the demo host's reported position (4.8 s against 2.8 s audible after a
  hidden audio-clock stall in the harness). The owner chose the narrow fix on 2026-10-25 (train
  4B): demo playback never arms that anchor, so the demo host reports its own position, while
  DEMO_PLAY, SYNC_PONG and the late-join demo bootstrap still carry the same demo start and queue
  playback after the demo is unchanged. One anchor (C3-I8) and one start-and-publish-once
  primitive (C3-I7) stay deferred. See [Standard file common start](standard-file-common-start.md)
  for the separate demo path. Exception RO-49.

### RO-07 PRO signaling broadcast delivery

- **Resource:** the room incarnation's signaling endpoint `/internal/realtime/v1/broadcast` and the
  coordinator-epoch fence it advances in `cloudflare/signaling-worker.ts`.
- **Current owners/flows:** one signaling-outbox section of the PRO room Durable Object in
  `cloudflare/pro-room-worker.ts` (Phase 1, C7-3 and C7-4). `scheduleServerEvent` routes every
  server event by `signalingDeliveryClass` (`presence`, `playback` or `transient`). The owner's
  single parts:
  - one request builder, `postSignalingBroadcast`: one endpoint, header set, body and deadline,
    with the lane's acceptance rule passed in (`http-ok-json`: any HTTP 200 with a non-null JSON
    body; `full-fanout`: an HTTP 200 of exactly `{broadcast: true, eligible, sent}` with `sent`
    equal to `eligible`);
  - one due time, `signalingOutboxDueAtMs`: the earlier of the presence marker and the outbox
    head (never a record behind the head), the one candidate `scheduleAlarm` takes;
  - one alarm drain, `drainSignalingOutbox`: a due presence marker first, then the playback head;
  - one epoch hook, `onCoordinatorEpochAdvanced`: `bumpRoomEpoch` calls it after
    `cancelPendingPlayback`, and it empties the outbox in the epoch change's own persist.
    Signaling lets only a presence snapshot advance the epoch and answers any other event for a
    newer epoch with 409 `PRO_ROOM_EPOCH_STALE`. The outbox retries that refusal; the no-retry
    lane drops it, together with any added-tracks notice the event carries (RO-46);
  - one load normalizer, `normalizeLoadedSignalingOutbox`: both stored record shapes are frozen
    and anything else is dropped, including a playback record of another epoch. It runs after
    `normalizeLoadedPlaybackAuthority`, which can advance a legacy room's epoch on load. Since
    Phase 5.5 old-version removal train 3 (9.0.22) the shapes take one optional key, the start
    kind `timingMode` (`'zero-start'` or `'scheduled-control'`) of a PREPARE or COMMIT event: the
    loader keeps it and the write path (`enqueuePlaybackBroadcast`, whose new records pass the
    same check) queues it. Since PRO snapshot schemaVersion 2 the Worker writes it on every
    PREPARE and transition COMMIT (a direct COMMIT names no kind), so the 9.0.22 PRO Worker, the
    rollback target of that change, loads and delivers every record it writes. Any other value
    fails the check like any other malformed record.

  The lanes keep their contracts and execution modes:
  - presence (`pendingPresenceBroadcast`, `deliverPresenceBroadcast`, `settlePresenceBroadcast`,
    `retryPendingPresenceBroadcast`): `waitUntil`, three immediate tries, then the durable marker
    the alarm retries (`settlePresenceBroadcast` installs it after a failure and clears it after a
    delivery that covers it); without a signaling binding one send and no marker. Sent through
    `broadcastServerEvent` (`http-ok-json`);
  - the playback outbox (`pendingPlaybackBroadcasts`, `enqueuePlaybackBroadcast`,
    `dispatchPlaybackBroadcast`, `flushPendingPlaybackBroadcasts`, at most two records): queued
    before persist, sent after it (`full-fanout`). Every persist that does not pass
    `flushPlaybackOutbox: false` flushes the head and the request that persisted waits for it:
    command and request persists, prune (also in the alarm), heartbeat-durability flushes, and the
    presence marker's write, clear and retry. So the alarm sends presence before playback only
    when nothing else persists first;
  - a no-retry lane for `pro-room-invalidated` and `system-audio-invalidated` events: one
    `broadcastServerEvent` call and no record. `scheduleServerEvent` sends it through `waitUntil`
    for `scheduleDeveloperInvalidationHint`, `handleInternalDeveloperQueueModeUpdate` and
    `reconcileSystemAudio`; eleven call sites await `broadcastServerEvent` directly after persist,
    in `handleInternalDeveloperCommandCreate`, `handleUpdateSettingsSync`, `handleUpdateQueueMode`,
    `handleAcquireSystemAudio`, `handleCommitSystemAudio`, `handleReleaseSystemAudio`,
    `commitParticipantSnapshot` (from `handleCompactSnapshotMutation`), `handlePlaylistSwitch` and
    `handlePlaylistTransfer`.

  The signaling side keeps one PREPARE in memory for the targets that had no open socket
  (`proUnreachedPrepare` in `cloudflare/signaling-worker.ts`) and sends it once when such a
  member's socket opens. The next PREPARE replaces it, a CANCEL or COMMIT clears it, and its own
  deadline ends it: no timer, no storage and no retry, so the outbox stays the only one that
  retries.

- **Target single owner:** reached by C7-4 (the section above). The no-retry lane stays best
  effort: its senders use the same request builder, keep their current execution mode and get no
  outbox record. Making it durable is a behaviour change and needs an owner decision.
- **Allowed requesters:** the presence and playback reducers enqueue; the invalidation senders
  listed above send once through the request builder; `scheduleServerEvent` stays the router;
  `scheduleAlarm` asks the outbox for one due time and `alarm` runs its drain. Worker caller
  allowlist for `/internal/realtime/v1/broadcast`: `postSignalingBroadcast` in
  `pro-room-worker.ts` only (the route itself is `handleFetch` in `signaling-worker.ts`).
  The caller check counts one shared path definition in `cloudflare/room-service-routes.ts`
  and one use of `SIGNALING_BROADCAST_PATH` at each end. The shared definition replaces
  the two copies of the URL and adds no caller or lifecycle.
- **Lifecycle operations:** enqueue, dispatch, back off, drop on an epoch change, persist the
  retry marker, normalize on load; send once (no-retry lane).
- **Deadline owner:** each lane's backoff; the no-retry lane has none. `scheduleAlarm` stays the
  single alarm owner and takes one candidate from the outbox. The request builder uses
  `SIGNALING_BROADCAST_TIMEOUT_MS` (900 ms) for every lane, so each awaited send (an invalidation,
  or the playback head a persist flushes) can add up to 900 ms to its HTTP response.
- **Timing-constant home:** `cloudflare/pro-room-worker.ts`: `SIGNALING_BROADCAST_TIMEOUT_MS`,
  `SIGNALING_BROADCAST_RETRY_BASE_MS`, `SIGNALING_BROADCAST_RETRY_MAX_MS`,
  `SIGNALING_BROADCAST_RETRY_MAX_ATTEMPTS` (900 ms, 1 s, 60 s, 16) and one delay function,
  `signalingBroadcastRetryDelayMs`. The presence marker passes its stored attempts, the playback
  outbox its attempts minus one; the load normalizer uses the shared attempt cap. One set since
  Phase 0d (C7-1); a lane that needs its own timing gets its own constants there.
- **Anchor tests:**
  - Supersession: `src/pro-room/__tests__/pro-room-signaling-delivery.test.ts` "drops a queued
    playback record when a PIN rotation advances the epoch" and "drops a queued playback record
    of an older epoch when the room sleeps" (both check every stored core write).
  - User pause/stop: n/a (server).
  - Teardown: `src/pro-room/__tests__/pro-room-worker.test.ts` "durably retries a presence snapshot
    after transient signaling failures and isolate restart"; "keeps a failed playback dispatch
    durable and clears it after a restarted alarm retry".
  - Visibility: n/a.
  - Mixed versions: `pro-room-signaling-delivery.test.ts` "durable record shapes (rollback
    contract)", against the frozen records in
    `src/pro-room/__tests__/__helpers__/pro-room-outbox-records-51ab2be3.ts` (both directions,
    and the 16-attempt cap on load). The start kind, against the frozen records of
    `src/pro-room/__tests__/__helpers__/pro-room-playback-records-v2.ts`: the Worker writes them
    byte for byte, and "keeps and delivers in order a transition COMMIT and a PREPARE that name
    timingMode across a cold restart" and "keeps %s transition stored as the frozen v2 record
    across a cold restart and commits it" (a zero-start select and a wake) pass on the tests-first
    parent and with `cloudflare/pro-room-worker.ts` swapped to the 9.0.22 PRO Worker (9.0.22 /
    v795, `71f5b96c`), the rollback target. The write path: `pro-room-worker.test.ts` "lets the
    outbox write path queue a PREPARE and a transition COMMIT that name either timingMode", and
    the real signaling Worker in `pro-room-signaling-contract-workerd`.
- **Status:** `owner-in-place`. Phase 0d named the constants once (C7-1). Phase 1 C7-3 merged the
  two request builders ([report](pro-room-signaling-transport-2026-10-23.md)); C7-4 gave the
  outbox one due time, one alarm drain, one epoch hook and one load normalizer, with no behaviour
  change ([report](pro-room-outbox-duration-owners-2026-10-23.md)). The trigger modes, due time,
  caps and epoch hook are pinned in `pro-room-signaling-delivery.test.ts`; the request against the
  real signaling Worker in `pro-room-signaling-contract-workerd`. Durable record shapes are frozen
  apart from the optional `timingMode` key, read since Phase 5.5 train 3 (9.0.22) and written
  since PRO snapshot schemaVersion 2.
  Exceptions RO-31, RO-46.

### RO-08 PRO asset duration read

- **Resource:** the R2 duration read of one PRO asset (`readProRoomFileDuration` in
  `cloudflare/pro-room-media-duration.ts`) and its stored `'server'` duration evidence.
- **Current owners/flows:** one duration-reads section of the PRO room Durable Object in
  `cloudflare/pro-room-worker.ts` (Phase 1, C7-6) over two readers (RO-32): the registration
  probe (`pendingAssetDurationProbes`, `enqueueAssetDurationProbe`, `startAssetDurationProbe`,
  `deferAssetDurationRead`) and the playback probe (`playbackDurationProbe`,
  `startPlaybackDurationProbe`, `reconcilePlaybackDurationProbe`). The owner's single parts:
  - two slot predicates, kept apart because they answer different questions:
    `fileDurationReadInFlight` (a registration read, or a playback lookup whose slot records
    `mediaKind: 'file'`; a YouTube lookup leaves the R2 slot free) and
    `fileDurationQueuedForRegistration` (the asset waits in the registration queue, read or not,
    and the playback probe yields to it). `playbackDurationProbeBlocked` combines them with the
    playback slot; `startAssetDurationProbe` waits only while a file read is in flight;
  - one plain start, `startDurationWork` (playback probe, then registration), called after every
    persist and by the alarm;
  - one alarm candidate, `durationWorkAlarmAtMs`: a YouTube length's expiry, the playback
    probe's retry (no earlier than `PLAYBACK_DURATION_PROBE_WATCHDOG_MS`, 10 s, while it is
    blocked), a playing file's unanswered decode read, and a queued registration read (next tick,
    or the watchdog while any lookup, a YouTube one included, is in flight).

  Each completion keeps its own guarded restart, word for word: the registration completion
  restarts both probes only `if (finished)`, the playback completion restarts the playback probe
  only for a different probe key (then the registration probe). A completion that stores nothing
  (service maintenance, a changed room generation) therefore never starts its own read again; the
  next read waits for the alarm, a persist or the probe's retry time. Merging these restarts into
  `startDurationWork` would bring back the alarm hot loop fixed once before
  ([registration](pro-file-duration-registration-2026-10-12.md)).

- **Target single owner:** reached by C7-6 (the section above). Two readers remain (RO-32).
- **Allowed requesters:** registration completion, playback reconcile, persist and the alarm
  (through `startDurationWork`). Worker caller allowlist for `readProRoomFileDuration`, scoped
  to `cloudflare/`: the two probes. `src/pro-room/upload-duration.ts` runs the same parser on the
  uploader's local file before upload; that is not an R2 read and is outside this resource.
- **Lifecycle operations:** enqueue, read outside the lane, revalidate inside it, roll back on
  capacity, persist, retry.
- **Deadline owner:** each probe's retry ladder; the alarm's registration watchdog
  (`durationWorkAlarmAtMs`).
- **Timing-constant home:** `cloudflare/pro-room-worker.ts`: `FILE_DURATION_READ_RETRY_MS`
  (5 s, 30 s, then `PLAYBACK_DURATION_FILE_RETRY_MS`, 5 min) with
  `fileDurationReadRetryDelayMs`, used by `deferAssetDurationRead` and the playback probe's
  failed file read (Phase 0d, C7-2). The YouTube lookup's quick retries are a separate
  provider-quota policy, `PLAYBACK_DURATION_YOUTUBE_QUICK_RETRY_MS` (5 s, 30 s), before its
  backoff to `PLAYBACK_DURATION_YOUTUBE_RETRY_MAX_MS`.
- **Anchor tests:**
  - Supersession: `pro-room-worker.test.ts` "reuses private asset duration after queue
    replacement, cache eviction and cold restart".
  - User pause/stop: n/a.
  - Teardown: `pro-room-worker.test.ts` "resumes persisted registration probes after cold restart
    and does not retry unsupported files in the background".
  - Visibility: n/a.
  - Cross-owner: `pro-room-worker.test.ts` "uses the registration watchdog instead of hot-looping
    an overdue playback probe"; `src/pro-room/__tests__/pro-room-duration-reads.test.ts` "leaves a
    queued desired file to the registration reader once nothing is in flight" (queued predicate)
    and "lets a YouTube lookup in flight leave the R2 slot free, yet holds the queued read alarm at
    the watchdog" (in-flight predicate and alarm).
  - Continuation guards: `pro-room-duration-reads.test.ts` "refused completions do not restart a
    read" (maintenance) and `natural-completion-integration.test.ts` "PRO duration completions
    that store nothing do not restart their read" (a changed generation, evidence that does not
    fit).
- **Status:** `owner-in-place`. Phase 0d named the ladder once (C7-2); Phase 1 C7-6 gave the two
  readers one predicate pair, one plain start and one alarm candidate, with no behaviour change
  ([report](pro-room-outbox-duration-owners-2026-10-23.md)). Exception RO-32.

### RO-09 Owner-transfer saga row

- **Resource:** one `mxqr_pro_room_owner_transfer_sagas` row and the effects it drives (Durable
  Object commit, registry, old-owner edge, entitlement, fence clear, audit).
- **Current owners/flows:** one post-commit executor, `finishCommittedOwnerTransfer` in
  `cloudflare/app-worker.ts` (Phase 1, C7-9), with two entry adapters that each bring the row to
  `committed` and then call it. The transfer request `handleProRoomOwnershipTransferSaga` commits
  through the Durable Object's `/commit` with the claim's proof and maps the executor's outcome
  (`OwnerTransferTailOutcome`, a step and how it stopped: `threw`, `refused` or `not_found`)
  through one table, `OWNER_TRANSFER_REQUEST_TAIL_ANSWERS`, to the audit row and HTTP answer it
  gave before C7-9, then attaches the committed Set-Cookie. The minute cron
  `reconcileOneOwnerTransferSaga` adopts, expires or supersedes the row (an uncommitted transfer
  past its link's expiry ends before the reservation is asked for, so also when the target's
  account is gone), commits an adopted transfer through `commitAdoptedOwnerTransferSaga` (the
  Durable Object's `/reconcile`), and returns the executor's `ok`;
  `listIncompleteOwnerTransferSagas` has no age or lease filter and the rotation
  compare-and-swap is unchanged. The entries coordinate through the ranked D1
  compare-and-swap (`OWNER_TRANSFER_SAGA_STATE_RANK`); every executor step is idempotent, so the
  request, the cron and an executor of an older Worker version can overlap on one row and
  converge. The executor's one order (owner decision D3, below): target recheck, registry
  projection and `registry_active`, old-owner edge and `old_owner_edge_retired`, final target
  recheck, canonical room check, entitlement finalize, `verified`, Developer API fence clear,
  success audit, `complete`. A target deleted at either recheck, or a room the account-deletion
  job already suspended (the cron, without a second purge), ends in
  `terminateOwnerTransferForDeletedTarget`: purge (or not), finalize, audit, `target_deleted`.
  `auditOwnerTransferCommitOnce` writes that closing row (`success` or the deleted-target result)
  before the terminal advance and at most once per result for the transfer: one
  `INSERT ... SELECT ... WHERE NOT EXISTS` bounded by the saga's intent time, through
  `appendSystemAdminProRoomAudit`'s `onceSinceMs` (no schema change). Rows that record a stop
  (`reconcile_required`, `entitlement_reconcile_required`) stay one per stop.
  `ownerTransferEntitlementInput` builds the entitlement identity every App Worker reserve,
  finalize and abort passes (the cron adds its sweep time, the request none; the PRO room's
  PREPARE builds its own reservation).
- **Target single owner:** reached in Phase 1 C7-9: one post-commit executor with the request
  and the cron as entry adapters. Owner decision (2026-10-23, D3): both entries use that
  executor's single order. The entitlement is finalized before `verified`, so `verified` means
  the room is active and the entitlement has moved; the cron's earlier verified-then-finalize
  order is retired. The audit row is written before any terminal advance (`complete` or
  `target_deleted`), at least once, with a transfer-scoped deduplication instead of the earlier
  possible loss after a terminal advance. Before `committed` each entry keeps its own route to the
  Durable Object commit, as the target design sets: only the request holds the commit proof, and
  the cron finishes a transfer whose request stopped. A room keeps the record of its last
  transfer until the next PREPARE, so the cron ends an intent as superseded only for a record
  prepared after it; an older record leaves the intent open until it expires. An abort returns the
  previous owner's entitlement only while the room still has an owner. After PREPARE it has none, so
  that entitlement is orphaned, and the room can go to any account, the previous owner's included.
- **Allowed requesters:** the transfer request and the minute cron, as entry adapters.
- **Lifecycle operations:** link, fence, Durable Object commit or reconcile, committed, then the
  executor (registry, old-owner edge, finalize, verified, fence clear, audit, complete);
  terminate for a deleted target (`terminateOwnerTransferForDeletedTarget`).
- **Deadline owner:** none per attempt; the cron adopts any incomplete saga every minute. No
  adoption lease: owner decision D4 (C7-10) was not approved, and the transfer-scoped audit
  deduplication removed the duplicate success rows a lease was meant to stop.
- **Timing-constant home:** n/a (no timing). Phase union: `cloudflare/app-worker.ts` names the
  states once, `OWNER_TRANSFER_SAGA_STATES` with `OWNER_TRANSFER_SAGA_NONTERMINAL_STATES` (the
  states the cron adopts), the derived terminal list, the derived
  `OWNER_TRANSFER_SAGA_ABANDONED_STATES` (the terminal states other than `complete`, used by
  `recordOwnerTransferIntent` and `advanceOwnerTransferSagaState`) and
  `OWNER_TRANSFER_SAGA_STATE_RANK`, and builds every SQL state list from them through
  `sqlStateList` (Phase 0d, C7-2). Three SQL copies of the full list stay as written: the state
  CHECK in `admin-metrics.owner-transfer-saga.migration.sql`, in `admin-metrics.schema.sql` and
  in the runtime DDL of `ensureAdminProRoomRegistry`.
  `src/core/__tests__/owner-transfer-saga-states.test.ts` keeps all three equal to the
  TypeScript list and runs the generated cron listing, rotation and decommission
  terminalization SQL in node:sqlite, including a saga another executor ends during the sweep.
  The states an unfilled row may hold (`intent`, `expired`, `superseded`) stay written out in
  `normalizeOwnerTransferSagaRow`, as in the table's row CHECK they mirror.
- **Anchor tests:**
  - Supersession: `src/core/__tests__/app-worker-cors.test.ts` "adopts a prepared DO transfer after
    the D1 saga fill fails and reconciles without persisting secrets";
    `owner-transfer-saga-convergence-sqlite.test.ts` "request outcome table" (a row another
    executor ended answers 503 without an audit) and "the cron keeps an intent whose room still
    holds the record of" an earlier completed or an expired transfer.
  - User pause/stop: n/a.
  - Teardown: `app-worker-cors.test.ts` "naturally expires unopened claims and pending sagas
    exactly once during cron reconciliation".
  - Visibility: n/a.
  - Deleted target: `owner-transfer-saga-convergence-sqlite.test.ts` "owner-transfer saga: target
    deleted mid-transfer" and "deleted-target exits" (each site's order, failure exits and the
    one audit row); "entitlement identity" (the bound values of finalize and abort).
  - One executor: the same file's "request outcome table" (every request stop as its audit row,
    HTTP answer and saga state), "cron tail crash matrix" (each step failing, then convergence)
    and "request and cron on one row" (one success row for an overlap, a replayed request and a
    cron retry; two transfers of one incarnation keep one row each).
  - Mixed versions: `owner-transfer-saga-mixed-version-sqlite.test.ts` (an App Worker built from
    an earlier commit and the current one on one row. The Phase 0d and Phase 1 builds run only
    their cron against the current request or cron: their requests carry the `newPin` that the
    PRO room refuses since 2026-10-26, so they no longer reach a commit. The 9.0.14 build
    `dd9c9d4d`, which shares rows with the current one while release W of old-version removal
    train 2 deploys or recovers, runs request against cron in both directions, with one success
    row for an overlap).
- **Status:** `owner-in-place`. Phase 0d named the state lists once (C7-2). Phase 1 C7-8 named the
  entitlement identity and the deleted-target terminator once with no behaviour change
  ([report](app-worker-saga-fence-2026-10-23.md)), and C7-9 replaced the request's and the
  cron's post-commit tails with the one executor in the D3 order
  ([report](app-worker-saga-executor-2026-10-23.md)). Two limits stay: while an App Worker older
  than C7-9 still runs, its plain inserts can add a second row; and the deduplication is bounded
  by time because the audit table has no transfer column, so a tail of an earlier transfer stuck
  past the Durable Object's 10-minute completed-transfer replay window and resuming in the
  milliseconds between a new transfer's intent and its PREPARE could suppress the new transfer's
  row of the same result.

### RO-10 Local-file source node restart

- **Resource:** the source node `_playerNode` (`src/player/_state.ts`), started only by `play()`
  in `src/player/transport.ts`.
- **Current owners/flows:** failed-PLAY recovery (`failedPlayRecoveryGeneration` and the retry
  closure with `recoveryClaimed` and `playRequestAttemptConfirmed` in `transport.ts`, run by the
  recovery dialog in `app.ts`) and the rejoin router (`local-output-rejoin.ts`: host refresh then
  `play(outputOnly)`, guest `sync:force-resync`). The router also releases and restores the local
  pause flag that `media-session.ts` and `playback.ts` write. `app.ts` maps the source to an
  intent and branches between retry and rejoin. From App 9.0.864 the host refresh forwards
  its reason. Only a successful `audio-context-recovered` or `output-behind-room` replacement
  reports the old and new sources to the existing picker check in `app.ts` (RO-01). This starts
  no extra playback. A guest's `sync:force-resync` carries the same reason until its start commits.
  A PRO reconciliation loads the file again, so the router itself reports the source that a
  successful `audio-context-recovered` pass started, with no old source, and `app.ts` keeps only
  the track of its picker check while that load runs. The `output-behind-room` request comes from the Standard host's position read
  in `transport.ts` (`observeStandardHostOutputLag`): on a visible page whose audio clock ran
  normally for one window while the output stayed more than the rebase tolerance behind the
  room, it asks the router for one refresh. It has no timer and no retry: a rebuilt source arms a
  new anchor, and an output that is still behind waits for another whole window.
- **Target single owner:** unchanged. `play()` and the play lock stay the only starter; the
  `failedPlayRecoveryGeneration` fence arbitrates. Which `play()` calls move the fence, and which
  return early and leave a pending dialog retry valid, is invariant C13 in
  [Playback concurrency invariants](playback-concurrency-invariants.md#3-cross-mechanism-interaction-contracts);
  read the fence rule there, not here. Naming the failed-PLAY lease stays optional.
- **Allowed requesters:** the recovery dialog (`app.ts`), the rejoin router, the media session, the
  Standard host's lag check in `transport.ts` (through the router only).
- **Lifecycle operations:** `play()`, `play({ outputOnly })`, stop, generation bump.
- **Deadline owner:** the recovery dialog (it waits for a user gesture); the router's success
  cooldown.
- **Timing-constant home:** `SUCCESS_COOLDOWN_MS` (`local-output-rejoin.ts`);
  `STANDARD_HOST_OUTPUT_LAG_CONFIRM_MS` and `STANDARD_HOST_OUTPUT_LAG_CLOCK_TOLERANCE_SEC`
  (`transport.ts`).
- **Anchor tests:**
  - Supersession: `src/player/__tests__/concurrency-invariants.test.ts` "does not surface recovery
    UI from a superseded resume failure".
  - User pause/stop: `concurrency-invariants.test.ts` "invalidates a failed PLAY recovery token on
    a newer PAUSE intent".
  - Teardown: missing.
  - Visibility: `src/player/__tests__/output-recovery-transport-boundary.test.ts`, describe 'a
    local-file start while the page is hidden, over the real transport' (a PRO COMMIT and, since
    App 9.0.851, a Standard host's start go on a running clock; a PLAY with no hidden policy and a
    frozen clock stop with no notice); `transport-manual-start.test.ts`, describe 'Standard host
    output behind the room' (one rebuild after a visible stall, none while the clock stands still,
    after a wall-clock change, in a paused room or while hidden).
  - Picker check: `local-output-rejoin.test.ts` "reports the PRO source that a
    audio-context-recovered reconciliation (result true) started", `transport-manual-start.test.ts`
    "reports the source that a guest start after a verified audio recovery replaced, once", and the
    local lab `e2e/audio-lab/file-picker-recovery.lab.ts` for the Standard host and a PRO member.
  - Cross-owner: `concurrency-invariants.test.ts` pin (k) "retires the outstanding retry when the
    router refresh reaches the claim point first" and "lets the exact retry that holds the lock
    keep its start and continuation".
- **Status:** `owner-in-place`. The fence is written down as invariant C13 since Phase 4 4A
  (C3-I9 docs). The roadmap reduced C3-I9 to these docs, so Phase 4 does not rename the lease. See
  [Playback concurrency invariants](playback-concurrency-invariants.md). Exception RO-36.

### RO-11 Deferred-start mailbox `playback.pendingPlayTime`

- **Resource:** the scalar mailbox `playback.pendingPlayTime` with its set-at timestamps, with
  accessors `getPendingPlayTime` and `setPendingPlayTime` (`src/player/_state.ts`).
- **Current owners/flows:** the play-lock queue in `transport.ts` (the busy path writes only the
  scalar; the lock's take clears it only when it owns a typed intent) and the decode-completion
  consumers in `src/player/decode.ts`. The per-path policy is
  [Playback concurrency invariants §4](playback-concurrency-invariants.md#4-pendingplaytime-preserveclear-policy-asymmetric-by-design)
  (its table and **Writers** paragraph). Writers through the accessors: `transport.ts`,
  `decode.ts`, `playback.ts`, `device-track-failure.ts`, `src/storage/transfer-receive.ts`,
  `src/share/remote-share.ts`. Teardown writer: `leaveSession` in `src/network/peer.ts` writes the
  three fields directly in its session-reset `setState` batch. Reader only: `guest-file-pause.ts`.
  §4's writer list lags the code. The 2026-10-22 re-check of every `setPendingPlayTime` call and
  direct `playback.pendingPlayTime` write in `src/` found these writers §4 does not list: the
  terminal clear in `markDeviceTrackUnavailable`; the `leaveSession` reset; the RAM-admission
  rejection clear in `tryAdmitMainReceive` (`transfer-receive.ts`); the clear in
  `selectUnavailableFile` (`playback.ts`), reached from `handlePlayMsg` for a locally unsupported
  track and from the `player:unavailable-file-selected` event; and the lock-queue clear
  `clearPendingPlayIntent` reached from stale-lock recovery (`recoverStalePlayLock`) and from
  `invalidatePendingFilePlayIntent` (`pause`, `seekTo`, `skipTime`, `applyProPlaybackFileCommit`
  and `handleRequestSeek` in `playback.ts`). §4 also names `tryFetchDemoForRemote`, which no
  longer exists, and `capturePendingPlaySnapshot`/`restorePendingPlaySnapshot`, now
  `capturePendingFileIntent`/`restorePendingFileIntent` with four restore sites: the three §4
  names plus the route-pending file prepare. This record does not edit §4; its table still sets
  the policy for each path it lists.
- **Target single owner:** unchanged. The asymmetric preserve and clear policy is deliberate (§4).
- **Allowed requesters:** the writers above, through the accessors. The `leaveSession` reset is
  the one allowed direct write: it sets the same cleared values as `setPendingPlayTime(undefined)`
  in the batch that resets the rest of the session state. Readers use `getPendingPlayTime`.
- **Lifecycle operations:** set, preserve, clear, consume.
- **Deadline owner:** none; consumers age the value from its set-at timestamps.
- **Timing-constant home:** n/a.
- **Anchor tests:**
  - Supersession: `concurrency-invariants.test.ts` "a superseded activation's decode failure leaves
    flag + mailbox to the superseder".
  - User pause/stop: missing as a dedicated test; the §4 table states the policy.
  - Teardown: `concurrency-invariants.test.ts` "unlocks, clears pendingPlayTime, stops the node,
    bumps the token, idles, and the wedged play aborts".
  - Visibility: n/a.
- **Status:** `accepted-exception`. Two holders by design; no consolidation.

### RO-12 YouTube iframe audio state

- **Resource:** the iframe's `mute`, `unMute` and `setVolume` state.
- **Current owners/flows:** since Phase 6 6C-2 (C2-2) `src/youtube/iframe-audio.ts` is the write
  owner of the App's own audio and of the holds that keep it closed. The `youtube:set-volume`
  handler, the PRO pause gate's settlement and the PRO direct commit (`player.ts`) write through
  its `applyYouTubeAudio`, each in the order it had before: the volume write calls `setVolume`,
  then asks parking, then mutes or unmutes; the settlement asks parking first and gives a parked
  iframe no `setVolume`; the direct commit asks neither parking nor a start owner. The gate's
  opening mutes at once through `enforceYouTubePauseGate`. The desired audio is not stored, and
  one mute rule holds for every site since Phase 6 6C-3: muted when the master volume rounds to
  0 %. The `youtube:set-volume` write applies it to the rounded percent `engine.ts` sends; the
  gate's settlement, the direct commit and `player.ts`'s two recovery intents read the master
  volume through `readYouTubeAppAudio`; and the App's writes read the gate's token, which the
  module holds (`holdYouTubePauseGate`, `releaseYouTubePauseGate` for the matching settlement
  only, `clearYouTubePauseGate` in `stopYouTubeMode`, and `isYouTubePauseGateHeld`, which the PRO
  prepare in `iframe.ts` asks; the runtime bridge no longer carries the gate). Each hold kind is
  enforced in its own way: the gate mutes at once, whatever else holds, and turns every App
  write's unmute into a mute; parking (RO-14) gets the
  retained player controller's verified hard mute in place of the mute or unmute (after the
  volume write's `setVolume`; the direct commit does not ask it); a start owner's hard mute (the
  zero-start run, a recovery (the guest local recovery, or a host's legacy recovery) or the PRO
  arm), which the module asks the start ledger's `isYouTubeStartHardMuteOwned` for at the write,
  holds only the unmute, because that owner restores the latest desired audio itself. `player.ts`
  registers parking once, as two closures (`registerYouTubeAudioHolds`), as it loads; until then
  parking holds nothing, and the ledger answers false until `player.ts` registers the start
  claims. The guard's CHECK 12 keeps that registration to one top-level statement of `player.ts`
  and fails it anywhere else, twice, missing or handed on, and fails any other write to the
  owner's two parking slots or a slot handed out (`AUDIO HOLD REGISTRATION`). It also keeps the
  gate's three setters to `player.ts` (the two pause-gate handlers and `stopYouTubeMode`) and the
  token's writes to those setters (`PAUSE GATE WRITERS`).
  The RO-02 and RO-03 machines keep their own releases and restores (active and
  detached, which since Phase 6 6A-4 (C2-3) run through the one verified restore in the same
  module, each with its own fences,
  check, outcome and timer); since 6C-4 (C2-8a) their hard mute is the shared hard-mute wait in
  `src/youtube/arm-steps.ts` (RO-03) and their warm pair writes through `writeYouTubeAudio`.
  `player.ts` still pushes the desired audio into them. The PRO arm takes it from this module
  once, at its prepare (`iframe.ts`'s prepare seam reads `readYouTubeAppAudio()`, muted also
  while `isYouTubePauseGateHeld()`), and every later change by push: the `youtube:set-volume`
  write, the gate's hold and the gate's settlement. Phase 6 keeps those pushes (6D-4, C2-13). An
  arm that read this module at its restores instead would, until 6C-3, have applied one mute rule
  where it kept the prepare's 'non-positive' answer until a push brought the 'rounded' one; since
  6C-3 the prepare and every push answer under the same rule, but such an arm would still follow
  a master-volume write that sends no `youtube:set-volume` (the early-boot and test fallback in
  `src/audio/effects.ts`) and drop the pushes `youtube-iframe-audio-order.test.ts` pins, so it
  is not neutral. It can read this module in Phase 7 with the `youtube:set-volume` contract, with
  that fixture amended in the same change. The
  retained-player hard-mute proof (`src/youtube/retained-player-controller.ts`) and the
  gesture-bound prime unmute in `iframe.ts` keep their own writes, and `src/audio/engine.ts` keeps
  its own pause-gate token for the WebAudio output (Phase 7).
  One mute rule since Phase 6 6C-3 (the owner's choice of 2026-10-30, and their yes to its
  before/after table on 2026-11-02): `readYouTubeAppAudio` mutes when the master volume rounds
  to 0 %, for every reader: the volume write, the gate's settlement, the direct commit, the two
  recovery intents in `player.ts`, the Standard zero-start run's desired audio (which its
  restores, its release, its cancel restore and both recoveries' intents take when the run
  captured it: the guest local recovery and a host's legacy recovery after its own run fails) and
  the PRO prepare. Until 6C-3 the last two read a second, 'non-positive' rule that muted only at
  0 or below, so for 0 < master volume < 0.005 they unmuted at volume 0 where the others muted.
  Each machine's read is only what it captures as it starts: `player.ts` pushes a newer answer
  into a running machine on every `youtube:set-volume` event (into both machines and the
  recovery intents), into the PRO arm on the pause gate's settlement, and into a zero-start run
  that takes over a guest's local fallback (the transferred intent) as the run turns busy, and a
  pushed answer replaces the captured one (`zero-start.ts` `updateDesiredAudioState`,
  `authority-arm.ts`). A remote host PREPARE that a guest receives during its local recovery
  after an ABORT (the remote host's own run still inside its timeline window) is no hand-over:
  the ABORT ends the recovery and the new run captures its own answer.
- **Target single owner:** one iframe-audio module (`src/youtube/iframe-audio.ts`, which holds the
  verified restore since Phase 6 6A-4 and the App's writes, the pause gate's iframe token and the
  holds since 6C-2) that the start machines also read the desired audio and the gate from, instead
  of being pushed them; the retained player and prime only register a parking hold or keep their
  gesture-bound write.
- **Allowed requesters:** master volume through `youtube:set-volume`, which only `engine.ts`'s
  `audio:set-volume` and `audio:apply-youtube-volume` listeners send, once each with
  `Math.round(v * 100)`, and the PRO pause-gate events (`pro-playback:ui-control-pending` and
  `-settled`), whose handlers in `player.ts` push desired audio into the start machines through
  `updateYouTubeZeroStartDesiredAudioState` and `updateProYouTubeAuthorityDesiredAudioState` and
  write through the owner; the PRO direct commit; the start machines; `player.ts`, which
  registers the parking hold once.
- **Lifecycle operations:** `mute`, `unMute`, `setVolume`, verified restore. Since Phase 6 6A-4
  (C2-3) the verified restore is `restoreYouTubeAudioVerified` in `src/youtube/iframe-audio.ts`,
  with the two cadences kept apart (owner answer, 2026-10-30): write, wait, then verify for
  zero-start's active and detached restores and the PRO arm's active restore; write and verify,
  then wait, for the PRO arm's detached restore and the two recovery cleanups (both in
  `src/youtube/zero-start-recovery.ts`: the guest local recovery's since Phase 6 6D-1, the host
  legacy recovery's since 6D-2), which reissue the pause and the seek with every attempt. Each
  caller passes its fences, its check (zero-start alone counts a NaN volume read as restored),
  what follows a restore or the last attempt, and its own timer, so the cleanups'
  `'yt-zero-start-host-fallback'` and `'yt-zero-start-external-fallback'` timers and their clears
  stay in `player.ts` (each recovery class gets `player.ts`'s schedule and clear). The two recoveries' restores before a
  release are the third cadence, which keeps its own rhythm (owner answer, 2026-10-30): write and
  check at once, then poll again every `YOUTUBE_RECOVERY_POLL_MS` (50 ms; the guest's until a
  release audio deadline of its own, a value only `zero-start-recovery.ts` uses), writing and
  checking through the module's `writeYouTubeAudio` and
  `isYouTubeAudioRestored`; it is not folded into the verified restore, because every poll also
  re-runs the recovery's identity and settle checks.
  `src/youtube/__tests__/iframe-audio.test.ts` pins the restore and
  `youtube-audio-restore-cadence.test.ts` each caller's rhythm. The guard's CHECK 11 counts
  direct `mute()`, `unMute()` and `setVolume()` calls per file: on 2026-10-31
  (`main` `23f29283`, App 9.0.27) 44, in `zero-start.ts` (12), `authority-arm.ts` (10),
  `player.ts` (17), `iframe.ts` (3) and `retained-player-controller.ts` (2); since 6A-4 32, in
  `zero-start.ts` (6), `authority-arm.ts` (4), `player.ts` (14), `iframe-audio.ts` (3),
  `iframe.ts` (3) and `retained-player-controller.ts` (2); since 6C-2 26, with `player.ts` (4)
  and `iframe-audio.ts` (7); since 6C-4 20, with `arm-steps.ts` (2), `zero-start.ts` (2) and no
  write left in `authority-arm.ts`; since 6D-1 still 20, with `player.ts` (2) and
  `zero-start-recovery.ts` (2), where the guest recovery's two mutes moved; since 6D-2 still 20,
  with `player.ts` (1, the mute before `stopYouTubeMode` destroys the player) and
  `zero-start-recovery.ts` (3), where the host recovery's mute moved. A write through a
  helper counts only inside the helper, so the baseline reasons name the helpers:
  `writeYouTubeAudio` in `iframe-audio.ts`, through which the six verified restores, the
  recoveries' restores before a release, the guest recovery's release write, both recoveries'
  unverified cleanups of a replaced or cancelled iframe (each recovery's `cleanupExactPlayer`,
  both in `zero-start-recovery.ts` since 6D-2) and both arms' warm pairs write; `applyYouTubeAudio` and
  `enforceYouTubePauseGate` in the same module, through which the volume write, the gate's two
  handlers and the direct commit write; `waitForYouTubeHardMute` in `arm-steps.ts`, through which
  the zero-start run and the PRO arm hard-mute the iframe; and
  `ensureRetainedYouTubePlayerHardMuted` in `iframe.ts`, which reaches the
  retained-player controller's `issueHardMute`. Guard item 11 names the call forms CHECK 11 does
  not see (destructured, `.call()` and `.bind()` methods, and computed keys other than literals
  and `const`s). The iOS prime `unMute()` in `primeYouTubePlayer` stays where it
  is: it has to run inside the user gesture's call stack.
- **Deadline owner:** each writer's own retry (for example the zero-start release unmute retry).
  A verified restore ends after at most 8 attempts 120 ms apart, a bound
  `restoreYouTubeAudioVerified` keeps, timed by each caller's own scheduler: zero-start's and the
  PRO arm's run timers and detached-restore slots, and the two `player.ts` managed timers (each
  recovery's through the schedule `player.ts` hands its class, the host's since 6D-2).
- **Timing-constant home:** the audio-restore 120 ms and 8 attempts are
  `YOUTUBE_ARM_AUDIO_RESTORE_POLL_MS` and `YOUTUBE_ARM_AUDIO_RESTORE_MAX_ATTEMPTS` in
  `src/youtube/constants.ts` since Phase 6 6A-3 (C2-1); since 6A-4 only `iframe-audio.ts` reads
  them. The third cadence's 50 ms poll is `YOUTUBE_RECOVERY_POLL_MS` in the same home since
  6D-1 (RO-02).
- **Anchor tests:**
  - Supersession: `zero-start.test.ts` "does not restore audio or report ARMED for an iframe
    replaced during audio settlement".
  - User pause/stop: `src/youtube/__tests__/player.test.ts` "keeps a participant-local PRO pause
    gate closed across volume changes" and "adopts a pause gate that arrives during an in-flight
    preparation".
  - Teardown: `src/youtube/__tests__/stale-async-guards.test.ts` "revokes a pending PRO pause gate
    before a late settlement can unmute parking".
  - Visibility: `src/youtube/__tests__/youtube-owner-visibility.test.ts` "RO-12: a
    youtube:set-volume write and a PRO pause-gate settlement write the same audio while %s"
    (no visibility branch today).
  - Write order and holds (since 6C-2): `src/youtube/__tests__/youtube-iframe-audio-order.test.ts`
    (each App write's commands, pushes and hold questions in order, the one mute rule at master
    volumes 0, 0.004 and 0.005 (two rules until 6C-3), a remote host PREPARE during a guest's
    local recovery with and without an ABORT before it, and one `youtube:set-volume` per
    `engine.ts` volume event, written once) and `iframe-audio-owner.test.ts` (the owner's own
    pieces).
- **Status:** `duplicated`. Phase 6 (single iframe-audio owner, one verified restore; the ratchet
  on direct audio writes is CHECK 11, added before the first Phase 6 train). The one verified
  restore exists since 6A-4, and the App's own writes, the pause gate's iframe token and the holds
  (plan step C2-2) since 6C-2. The start machines' hard mute is one shared wait since 6C-4
  (`arm-steps.ts`, RO-03); they still take the desired audio by push, which Phase 6 keeps because
  6D-4 (C2-13) found reading it from `iframe-audio.ts` at the PRO arm's restores not neutral (see
  above), under the one mute rule since 6C-3. Phase 6's code
  ends with 6D, and its record step (6D-5) keeps this record `duplicated` for those pushes, which
  `youtube-iframe-audio-order.test.ts` pins one by one. It becomes `owner-in-place` in the change
  that has the start machines read the desired audio and the gate from this module instead,
  citing that change's tests: in Phase 7 with the `youtube:set-volume` contract, with that
  fixture amended in the same change.

### RO-13 YouTube manual-offset transaction

- **Resource:** a Standard host's or PRO participant's local manual-offset edit applied to the
  iframe.
- **Current owners/flows:** `src/youtube/standard-host-manual-offset-gate.ts` with the lazy
  `standard-host-manual-offset-runtime.ts` (sub-plan in `standard-host-rendezvous.ts`). Other
  machines check the fail-closed query `isStandardHostManualOffsetTransactionPending`
  (`player.ts`, `sync.ts`, `iframe.ts`, `handlers.ts`, `native-control-authority.ts`,
  `src/player/playlist.ts`); deferred actions wait on settlement listeners, among them the
  playback commands pressed or requested during the edit, which run in order afterwards unless the
  video changed, the newest Play or Pause only (`deferPastStandardHostManualOffset`); a Pause does
  not wait, because a stalled iframe cannot settle an edit: it ends the edit, keeps the setting and
  runs after the commands kept before it; the transaction retires
  the end hold, and the Standard host's local start wait through the runtime bridge's retire port
  (`cancelPendingYouTubeStartFromSync`, which `player.ts` answers with `cancelYtAutoSync`; since
  Phase 6 6D-3 that wait is one primitive of the legacy rendezvous, RO-02); the PRO orchestrator
  resets it before every prepare and commit.
- **Target single owner:** unchanged; Phase 6 talks to it only through the existing retire port.
- **Allowed requesters:** the manual-sync input; readers through the pending query.
- **Lifecycle operations:** begin, apply, settle, end for a Pause and reset
  (`deferPastStandardHostManualOffset`, `resetStandardHostManualOffsetTransaction`).
- **Deadline owner:** the manual-offset runtime.
- **Timing-constant home:** the runtime module.
- **Anchor tests:**
  - Supersession: `src/youtube/__tests__/standard-host-manual-offset-gate.test.ts` "keeps deferred
    work behind a rapid follow-up transaction"; `manual-offset-apply.test.ts` "retires an older
    apply while a newer nudge is still being debounced".
  - User pause/stop: `src/youtube/__tests__/host-local-rendezvous.test.ts` "keeps paused-origin
    input paused and performs no scheduled resume"; `standard-host-manual-offset-gate.test.ts` "runs
    kept playback commands in press order unless the video changed (%s)" and "ends the edit for a
    Pause, after the commands kept before it but not an older Play".
  - Teardown: `standard-host-manual-offset-gate.test.ts` "discards deferred work on a hard media
    transition".
  - Visibility: `src/youtube/__tests__/youtube-owner-visibility.test.ts` "RO-13: a Standard host
    manual-offset transaction issues the same commands while %s" (no visibility branch today).
- **Status:** `owner-in-place`. See
  [Standard host YouTube manual sync](standard-host-youtube-manual-sync.md).

### RO-14 YouTube iframe instance lifecycle

- **Resource:** the iframe instance: create, precreate, iOS prime, park, destroy.
- **Current owners/flows:** the loader and iOS prime flow in `src/youtube/iframe.ts`
  (`precreateYouTubePlayer`, `createYouTubePlayer`, `primeBounceAttempt`);
  `RetainedYouTubePlayerController` (`retained-player-controller.ts`), wired through ports that
  `iframe.ts` defines and also writing the prime flags; `stopYouTubeMode` (`player.ts`), which
  parks or destroys.
- **Target single owner:** unchanged: `iframe.ts` owns the instance and delegates parking to the
  retained-player controller through its ports. Phase 6 only registers a parking audio hold: since
  6C-2 `player.ts` registers it with the iframe audio owner (`registerYouTubeAudioHolds` in
  `src/youtube/iframe-audio.ts`, RO-12), which asks `isRetainedYouTubePlayerParked` in a
  `youtube:set-volume` write after its `setVolume`, and before the PRO pause gate's settlement
  writes anything, and then has the controller's verified hard mute
  (`ensureRetainedYouTubePlayerHardMuted`) applied instead of that write's mute or unmute (the
  settlement also skips its `setVolume`); the gate's opening and the PRO direct commit do not ask
  it. The controller's own writes, phases and deadlines are unchanged.
- **Allowed requesters:** `stopYouTubeMode` (park or destroy request); the guest heartbeat
  hand-off (`prepareSyncHandoff`).
- **Lifecycle operations:** create, precreate, prime bounce, park, destroy.
- **Deadline owner:** the retained-player controller (it destroys an iframe whose mute it cannot
  prove).
- **Timing-constant home:** `iframe.ts` and `retained-player-controller.ts`.
- **Anchor tests:**
  - Supersession: `src/youtube/__tests__/retained-player-controller.test.ts` "fences a superseded
    target generation and accepts the latest release boundary".
  - User pause/stop: `stale-async-guards.test.ts` "carries explicit Stop ownership across its
    IDLE-before-stop-mode ordering".
  - Teardown: `retained-player-controller.test.ts` "destroys an offscreen owner when physical mute
    cannot be proven".
  - Visibility: `src/youtube/__tests__/youtube-owner-visibility.test.ts` "RO-14: stopYouTubeMode
    parks a primed iframe the same way while %s" (no visibility branch today).
- **Status:** `owner-in-place`. Exception RO-34.

### RO-15 Standard logical data connection liveness

- **Resource:** one admitted `CloudflareDataConnection` (original data PC, isolated control side
  PC, data and control channels); every machine ends it through the link-liveness owner's
  `close(cause)`, whose close port is the connection's private `terminate()` (since C5-10).
- **Current owners/flows:** `LinkLiveness` in `src/network/transport/link-liveness.ts` owns the
  original PC's outage since Phase 4 C5-6 (its interruption, disconnected grace, published
  recovery deadline, restartability binding and one-restart gate) and the guest background-resume
  probe since C5-7 (`recoverAfterBackground`, reached from `app.ts` through
  `recoverPeerAfterBackground` in `src/network/peer.ts`; it deliberately closes after a long
  hidden period unless both PCs are connected and the exact challenge reply arrives).
  `CloudflareDataConnection` in `src/network/transport/cloudflare-signaling.ts` creates it, feeds
  it the original PC's state changes and every received frame, reads both PCs and their channels
  for it through one snapshot port, sends its challenge, and delegates `iceRestartBinding`,
  `iceRecoveryDeadline`, `beginIceRestart`, `finishIceRestart`, `recoverAfterBackground`,
  `reconcileBackgroundResumeRecovery` and the stop in `terminate()` to it. Since C5-8 the
  connection also exposes the owner as its read-only `linkLiveness` view
  (`TransportLinkLivenessView` in `src/network/transport/types.ts`: the original route's phase
  and the published deadline), which `src/network/transport-health.ts` reads (RO-17, RO-18).
  Since C5-10 the owner also holds the close: every close of the link (its own causes, the
  channels' close events, the bulk credit sender's control-send failure, the side route's
  `fail(reason)`, and `close(reason)` from the provider and the application) enters
  `LinkLiveness.close(cause)`, which keeps the link's first cause and calls the connection's
  private `terminate()` through its close port; `terminate()` writes the one cause line and
  disposes the PC and channels.
  Since C5-9 the owner also keeps the side (isolated control) PC's outage deadline.
  `ControlIsolation` (`src/network/transport/control-isolation.ts`) reports each side PC state
  to it as its `SideOutageOwner` (`sideChanged` with whether the route restarts its ICE,
  `sideGraceRunning`, `sideMaySignal` before restart signaling, `sideClosed`) and keeps the
  restart protocol: attempts, the 15 s peer-request and 30 s offer windows, epochs, candidates,
  fence and READY. The owner calls back `outageStarted`, `outageEnded` and `outageExpired`, and
  on each original transition that is not holding back a side outage (the original route is up,
  or no restartable side outage is held) the connection's `sideMayRestart` port calls
  `mayRestart`; a transition that leaves the original down while such an outage is held only
  marks it deferred, as control isolation's `originalChanged` returned early before C5-9.
- **Target single owner:** the link-liveness owner `src/network/transport/link-liveness.ts`
  (the original route since C5-6, the resume probe since C5-7, the side route's outage deadline
  since C5-9) holding the per-route outage deadlines, the resume probe and one close with a
  cause; the two modules keep their SDP and in-band restart executors.
- **Allowed requesters:** transport consumers through `close(reason)`, which enters the owner's
  close (C5-10); transport health reads the owner's `linkLiveness` view for the bulk lanes, the
  preload pause and the heartbeat lease (RO-17, RO-18; Phase 4 C5-8).
- **Lifecycle operations:** start and cancel grace, ICE restart, background probe, close with a
  cause (through `terminate()`).
- **Deadline owner:** the original PC's 15 s grace; the side route's 15 s per outage, deferred
  while the original is down, re-armed to 15 s after it recovers and capped at 30 s from the
  outage's start, and its non-renewing 15 s grace before READY (in `link-liveness.ts` since
  C5-9, on the monotonic clock); the probe's short close (its 3 s
  challenge window and its 1 s look at a disconnected route, both in `link-liveness.ts` since
  C5-7). No deadline covers a peer's bulk-credit or control-isolation hello (accepted limit,
  old-version removal train 2, survey OV-F01, App build floor 787): bulk on the link waits for
  both with no fallback timer, so without the isolation hello no bulk byte leaves and without the
  credit hello only the first 128 KiB window does. Every end at the floor sends both once its
  admission settles (`startBulkFlowControl`), on the ordered, reliable original control channel,
  so a hello goes missing only when that channel fails, which closes the link through its close
  event, or from a peer below the floor, reachable only while the effective floor reads 0. The
  wait has no timer, line or close of its own; replacing the connection ends it
  ([report](old-version-removal-2a-app-2026-10-26.md#남긴-것과-후속)).
- **Timing-constant home:** `RTC_INTERRUPTION_GRACE_MS` in `src/core/constants.ts` (Phase 4,
  C5-1): the original PC's grace and the connection's background-resume threshold
  (`link-liveness.ts`), the provider's background-resume threshold and the restart answer wait
  (`cloudflare-signaling.ts`), the side PC's outage window, its cap of two graces and its grace
  before READY (`link-liveness.ts`, since C5-9) and the heartbeat monitor's lease cap (RO-17).
  `control-isolation.ts` keeps `RESTART_WINDOW_MS` (15 s) and `RESTART_CAP_MS` (30 s) as its own
  literals: since C5-9 they bound only the peer restart requests and offers, which the two ends
  enforce on each other, so a change to the grace must not move them (`control-isolation.test.ts`
  "keeps the 15 s peer-request window and the 30 s offer window as literals"). The old-version
  removal train revisited this (survey TR-15) and kept both literals: older builds are no longer a
  design constraint, but consecutive builds still meet in a room while the update dialog lets a
  tab wait, and the two windows are a wire contract between them (an answerer closes on the 17th
  offer inside its own 30 s, so an offerer with a shorter window would trip it). Changing one is a
  wire change: the receiver first, then a client floor, then the sender. Before C5-9 the side
  outage window and cap were those two literals; since C5-9
  they follow the grace (one grace and two graces, the same values today), so a change to
  `RTC_INTERRUPTION_GRACE_MS` also moves the local side outage window and cap while the peer
  windows stay. This coupling is an implementation choice the owner delegated in train 4D and has
  not yet confirmed ([report](phase4-4d-side-route-owner-2026-10-25.md#오너-결정)).
- **Anchor tests:**
  - Supersession: `src/network/transport/__tests__/cloudflare-signaling.test.ts` "rolls an
    unanswered restart back if the old path recovers before its answer".
  - User pause/stop: `cloudflare-signaling.test.ts` "suppresses synchronous channel errors caused
    by an intentional close".
  - Teardown: `cloudflare-signaling.test.ts` "closes and disposes every RTC resource exactly once
    after disconnected grace expires".
  - Visibility: `cloudflare-signaling.test.ts` "does not grant a fresh full grace when a
    long-hidden disconnected RTC resumes".
  - Mixed versions: since the old-version removal train (survey OV-B07, TR-03 stage 1) every
    isolated-control peer is restart-capable, and the frozen C9 fixture (the 8.11.23 runtime) and
    its rows are deleted under the owner's old-version policy of 2026-10-25. Since train 2
    (survey OV-F03, App build floor 787) no end sends the `restart-capable` frame and the kind is
    no longer parsed: `control-isolation.test.ts` "sends no restart advertisement: its request and
    then its fence open the negotiation" pins the sender, "consumes a 9.0.14 end's restart
    advertisement at every phase without effect" and "restarts a %s side PC in place beside a
    9.0.14 peer's advertisement" pin the copy a 9.0.14 end still sends, and "ends the route at its
    own 15 s deadline when a %s side PC gets no restart answer" (the accepted degradation with an
    8.11.23 peer) pins the unanswered restart. `side-route-outage-integration.test.ts` "the
    restart-capable advertisement" and "a peer whose restart answer never arrives" pin both
    through two real connections with the device lines. A Wi-Fi to LTE switch with both PCs is
    device-only. On the original route, since train 2 (survey OV-F04 stage 1, App build
    floor 787) every Standard connection takes its restartability binding from the initial negotiation
    whether or not the first offer or answer carries `iceRestartVersion` (ends from 8.6.39 to
    9.0.21 send it; since train 3, stage 2 with App build floor 789, a Standard client sends it on
    neither the first offer nor any answer, and the restart offer keeps requiring it):
    `cloudflare-signaling.test.ts` "restarts a guest whose first answer carried no
    iceRestartVersion", "answers an exact restart in place for a guest whose first offer
    carried no iceRestartVersion" (both of its answers carry none) and "sends a Standard guest
    first data offer without iceRestartVersion", and `room-expiry-liveness.test.ts` "restarts a
    guest whose host answered without the ICE restart marker". The resume challenge carries only
    its ping id (survey OV-A12): `link-liveness-characterization.test.ts` "sends one
    control-lane challenge and closes exactly 3 s later without its pong".
  - Characterization before the owner moves (tests only, #478):
    `src/network/transport/__tests__/link-liveness-characterization.test.ts` (grace, restart gate,
    effect order, background-resume probe outcomes) and `room-expiry-liveness.test.ts` (the #471
    expiry rows); at the browser level the C5-0 lab `e2e/lab/route-outage.lab.ts` on the
    Cloudflare transport (not in CI).
  - The owner (C5-6): `src/network/transport/__tests__/link-liveness.test.ts` (every port call in
    order, a state callback that re-enters the restart gate or closes the connection, the pre-open
    grace, the non-renewing deadline across restarts, the host connection without a state
    callback), in the critical coverage profile with `link-liveness.ts` at full coverage. Since
    C5-7 the same suite pins the resume probe across both routes with each close's cause: a side
    PC that reads failed or closed, an active side channel that is not open, the 1 s look's three
    conditions, the side-route challenge and its exact pong, and a probe close inside an original
    transition before the state callback; the owner's own cases pin every probe outcome, the timer
    keys and the stop. The 4C review added "the connection's managed timer keys" (the grace key
    `cloudflare-data-disconnected-grace-N`, numbered per connection, and its two probe suffixes),
    the grace armed and published before the side route hears a disconnected (on the owner and
    through a connection), and a second resume that starts a probe that saw no disconnected while
    a running 1 s look keeps its first deadline.
  - The view (C5-8): `link-liveness.test.ts` "the original route as transport health reads it"
    (the phases through a restart that reads connecting, a side-only outage that neither blocks
    bulk nor counts as an interruption) and "reads its phase from the original route alone";
    `src/network/__tests__/transport-health.test.ts` "with the link-liveness owner view" and the
    owner-view golden table `src/storage/__tests__/__fixtures__/bulk-writable-owner-view-truth-table.txt`.
  - The close (C5-10): `link-liveness.test.ts` "one close per link, whoever reports it" (green on
    the code before the move: the first cause is the only line, later reporters add nothing, and
    a close re-entered while the connection disposes still emits `close` before the second
    channel and the PC close) and "the one close input (C5-10)"; the static lock in
    `src/core/__tests__/transport-health-guard.test.ts` "transport-health guard: the link-liveness
    owner (C5-10)" (16 retired names since the 4C review added the connection's former first-cause
    field `closeCause`, 24 since train 4D added the side route's eight former deadline names) and
    "transport-health guard: the side outage deadline (C5-9)" (each of the eight names fails in
    `control-isolation.ts` as a member, a call or a string key, `originalChanged` fails in the
    connection, the owner may keep them, and test files stay out of scope; the guard itself flags
    them in any production file under `src/` but `link-liveness.ts`).
  - The side route's outage (C5-9): `src/network/transport/__tests__/side-route-outage-integration.test.ts`
    (two real connections, each with its real owner and side route, written and green on the
    9.0.10 code before the move, train 4D D0: the side's own 15 s, the original down before or
    after it, the re-arm 15 s after the original recovers and the 30 s cap also while the
    original is down again, a restart in flight across a recovery, the grace before READY with
    its fall back and its take-over at READY, the restart budget and the offer bound, the three
    device lines by level and end, the close causes, the monotonic clock and, since the old-version
    removal train, "the restart-capable advertisement" (since train 2 none is sent and a 9.0.14
    end's copy changes nothing) and "a peer whose restart answer never arrives", which replaced
    the frozen C9 peer)
    and `link-liveness-side-outage.test.ts` (the owner's side outage on its own: every call on the
    side route and line in order, the original route's readings, the side PC's close and stop),
    both in the critical coverage profile. `control-isolation.test.ts` and
    `control-isolation-evidence-logs.test.ts` keep their assertions and drive a real owner
    through `__tests__/fixtures/side-outage-owner.ts`.
- **Status:** `owner-in-place` since C5-9 (train 4D), which moved the last second machine, the
  side route's outage deadline, into the owner; see the end of this field. Grace constant shared
  in Phase 4 (C5-1). Close causes in Phase 4
  (C5-5): every `terminate()` site names its cause, callers name theirs through `close(reason)`,
  and the connection keeps the first one and logs one info line per close
  (`[Transport] Logical connection closed (<cause>) for <peerId>`); no timer or state moved.
  Train 4B (owner decisions 2026-10-25) adds three causes that no longer read `intentional`:
  `transport-error` (the host's per-connection error handler, a host that cannot answer a current
  guest offer, the guest join's pre-open error handler), `join-bootstrap-failed` (a join
  handshake that fails on either side) and `pro-epoch-advanced` (the PRO epoch batch close,
  reachable only on the legacy close name while the client and Worker epoch close names differ).
  A cause noted by the provider's own emit-then-close (`closeAfterError`) now wins over the
  listener's reason, so a room admission expiry still reads `admission-expired`. A Standard-room
  guest also keeps its page's last close cause and time across its disconnect reload (P4-D5 B,
  `src/network/last-link-close.ts`, sessionStorage key `mxqr-prev-close` beside the next-document
  markers in `src/core/navigation-contract.ts`), and the next page in the tab that logs info lines
  logs it once; no timer, deadline or close order changed. Only the Standard guest's disconnect
  dialog and removal reload keep it; a PRO room connection's close is noted in memory too, but no
  PRO path keeps it. The link-liveness owner (C5-6) and the
  background-resume check (C5-7) were held until the #18 and preload-resume device items in the
  release record closed or were waived (owner decisions P4-D6 A and P4-D13 A, 2026-10-24); since
  the owner decision of 2026-10-25 (about 01:50 KST) device evidence no longer gates code, and
  both proceed after train 4B as their own train (4C). C5-6 moved the original route's
  interruption, grace, published deadline, restartability binding and restart gate into
  `LinkLiveness` without a behaviour change: the same managed timer key
  (`cloudflare-data-disconnected-grace-N`), the wall-clock published deadline, the non-renewing
  grace, the effect order on every transition (cancel grace, reopen the gate, the resume probe's
  reaction, the state callback, the side route's notification, `ice-recovered`; on disconnected
  the probe and the callback run before the grace is armed and a close inside the callback arms
  nothing), the host connection's grace without a state callback and the #471 expiry rules.
  C5-7 moved the guest background-resume probe into the same owner without a behaviour change:
  its armed challenge (ping id and whether a route read disconnected), the same two managed timer
  keys (`cloudflare-data-disconnected-grace-N-background-resume-liveness` and
  `-background-resume-disconnected`), the 3 s window and the 1 s look, the reads of both PCs and
  their channels (the side PC's state and an active side channel included), every outcome and
  close cause (`resume-stale`, `resume-disconnected`, `resume-probe-unanswered`), the exact
  SYNC_PONG on either lane, and its place in the effect order (on connected after the grace and
  the gate, before the state callback; on disconnected before the state callback). The provider's
  and the peer's background-resume calls and `TransportBackgroundRecoveryStatus` are unchanged.
  C5-8 (behaviour-risk) made transport health read the owner instead of re-deriving the original
  route from the PC's `connectionState`: every `CloudflareDataConnection` (Standard and PRO rooms
  alike; a PeerJS connection has none) exposes the owner as `linkLiveness`, whose
  phase is `opening` until the link opens, `recovering` while the owner holds an interruption
  (disconnected, or a restartable failed, until a `connected` event) and the route does not read
  `connected` (the condition under which its grace closes), `closed` once stopped, and `live`
  otherwise; the side route never makes it `recovering`. The heartbeat lease reads the owner's
  published deadline (the value `iceRecoveryDeadline` already delegated). The raw
  `iceConnectionState` rows stay in the predicates, which the owner does not observe, and no log
  compares them with the owner (Phase 4 owner default, 2026-10-24). The intended change is the restart
  window: a route that reads `connecting` or `new` while the owner still holds its interruption no
  longer counts as bulk-writable and pauses a preload lane, which resumes on the owner's
  `connected` (`ice-recovered`) rather than on an earlier selected-pair report. The owner, its
  timers, deadlines, effect order and close causes are unchanged. A connection without an owner
  (PeerJS) is read as before. The side route stayed in control isolation then, and every close
  still goes through the connection's `terminate()`. C5-10 (the connection part; C5-9 was not in
  train 4C, so control isolation kept its own deadline, `originalReady` and `originalChanged`)
  routed every close through the owner without a behaviour change: the owner's `close(cause)`
  keeps the first cause and passes every close, the ones the connection's disposal re-enters included, to the
  connection's private `terminate()`, so the cause line, the next-page note, the place of the
  `close` event during disposal and the dispose order are unchanged. It removed the connection's
  first-cause field and its grace key field (the key text is unchanged). The transport-health
  guard now locks the owner: the names of the machines it replaced appear only in
  `link-liveness.ts`, production code constructs it only in the connection, `terminate()` stays
  private and is referenced only inside the owner's close port, and the owner calls that port
  only from `close(cause)`. The side route's outage was then the one second machine left on the
  resource (exception RO-35, deleted by C5-9). After known-accepted #18 retired on 2026-10-25
  (the owner's Wi-Fi to LTE device check on production 9.0.10 with a Safari guest; an Android
  phone, another SSID, a remote LTE guest moving to Wi-Fi and the host console were not checked;
  [release record](../release-record.md#최근-해결-근거)), the owner decided the same day
  (about 16:30 KST) to do C5-9 as train 4D, with a forward revert to the 9.0.10 side-route
  behaviour if the later device check fails. C5-9 moved the side PC's outage into `LinkLiveness`
  without a behaviour change: 15 s per outage of a restartable route, deferred while the original
  route is down (its PC not connected or its control channel not open, sampled where control
  isolation sampled it), re-armed to 15 s after the original recovers and capped at 30 s from the
  outage's start, a connected side PC at the deadline ending the outage quietly; the non-renewing
  15 s grace of a route that cannot restart (before READY, or, until the old-version removal
  train, with a peer without restart), which the
  original never defers and whose end fails the route's setup (decline and fall back, or end the
  link with `side-failed:route`), taken over at READY by a restart outage that starts then; the
  monotonic clock and a timer of its own (not a managed one) that the side PC's close and stop
  clear. The recovered and did-not-recover lines moved with it, byte-identical at the same level
  and on the same end; the restart line, the attempts, the windows, every frame, epoch,
  candidate, fence and READY rule and the close causes stay in control isolation, and no wire
  frame changed. Control isolation lost its outage deadline, timer and original-down flag, its
  disconnect grace timer, `beginInterruption`, `armDeadline`, `restartExpired`,
  `endInterruption`, `originalChanged` and its `originalReady` option. The transport-health
  guard's retired names now include these eight (`beginInterruption`, `armDeadline`,
  `restartExpired`, `endInterruption`, `originalReady`, `originalChanged`, `originalDown`,
  `disconnectedTimer`; train 4D, the control-isolation part of C5-10), so none of them can come back in a
  production file but `link-liveness.ts`, where only the owner's `originalDown` flag lives on;
  the frozen C9 fixture kept its old grace timer as a test file, outside the guard. The
  old-version removal train (survey OV-B07, TR-03 stage 1) then made every isolated-control peer
  restart-capable: control isolation no longer waits for the peer's `restart-capable` frame,
  which it still sent before its request and fence until train 2 (survey OV-F03, App build
  floor 787) stopped sending it and stopped parsing the kind, so a route that cannot restart is one
  before READY only. Control isolation's 10 s negotiation bound, armed before the side PC exists, ends
  such a route (decline and fall back, or `side-failed:route` once fenced) before the owner's
  15 s grace can run out, or READY takes the grace over; the owner keeps that grace and the
  take-over unchanged, and the grace's own end stays pinned on the owner alone
  (`link-liveness-side-outage.test.ts`). With an 8.11.23 peer, which neither advertises nor
  answers a restart, a side outage now ends the link at its own 15 s deadline with
  `side-failed:expired` after the did-not-recover warning, instead of at once (failed) or after
  the grace (disconnected) with `side-failed:route`; the owner's policy of 2026-10-25 accepts
  this. The frozen C9 fixture and its rows are deleted, and the device lines, the owner, the
  windows and the wire are unchanged. See
  [Control isolation side ICE restart](control-isolation-side-ice-restart-2026-10-19.md), the
  [Phase 4 train 4A report](phase4-4a-transport-rejoin-2026-10-24.md), the
  [Phase 4 train 4B report](phase4-4b-behaviour-2026-10-25.md), the
  [Phase 4 train 4C report](phase4-4c-link-liveness-2026-10-25.md) and the
  [Phase 4 train 4D report](phase4-4d-side-route-owner-2026-10-25.md).

### RO-16 Data-PC SDP lane

- **Resource:** the signaling state of the shared data PC, which Standard P2P system-audio media
  calls also negotiate on.
- **Current owners/flows:** ICE restart and media negotiation (`MediaNegotiationOwner`) in
  `cloudflare-signaling.ts` share one serialized lane (`runSerializedMediaNegotiation`) and one
  per-peer `iceNegotiations` slot. A restart refuses while a media owner is unsettled; a media
  offer rolls back a restart, and a settled negotiation re-queues it.
- **Target single owner:** unchanged; the lane already is the owner. Phase 4 (C5-6) moved only
  the restart gate behind the link-liveness owner.
- **Allowed requesters:** `call()` and incoming media offers (system audio); the restart path.
- **Lifecycle operations:** set and roll back local and remote descriptions, restart offer and
  answer.
- **Deadline owner:** the restart attempt's answer wait, inside which the guest repeats the same
  unanswered offer every `ICE_RESTART_OFFER_REPEAT_MS` (3 s; it is no second attempt and moves no
  deadline, and a host that already answered it sends the same answer again); media negotiation
  rolls back on a crossing offer. A restart answer the host abandons is rolled back in the lane.
- **Timing-constant home:** `cloudflare-signaling.ts`.
- **Anchor tests:**
  - Supersession: `cloudflare-signaling.test.ts` "rolls back a crossing guest restart, rejects its
    late answer, then restarts after media".
  - User pause/stop: `cloudflare-signaling.test.ts` "does not run a queued media offer after the
    exact call closes synchronously".
  - Teardown: `cloudflare-signaling.test.ts` "retires the exact shared data connection when owned
    rollback fails".
  - Visibility: n/a.
- **Status:** `owner-in-place`. The restart gate (`beginIceRestart`, `finishIceRestart`) is the
  link-liveness owner's since Phase 4 C5-6 (train 4C; see RO-15); the lane, its restart executors,
  their checks and their order are unchanged. Since Phase 4 4A (C5-5) an unprovable restart rollback and the
  media rollback retirement close with the cause `rollback-unproven`. Phase 5 starts from a fresh
  baseline because system audio shares this lane.

### RO-17 Host per-guest connection close

- **Resource:** each guest's connection on the host.
- **Current owners/flows:** the heartbeat monitor (`src/network/heartbeat-monitor.ts`) detaches
  and closes stale peers. It classifies transport grace and honours the transport's recovery
  lease through the pure read path `src/network/transport-health.ts` (`heartbeatStaleThreshold`,
  `honoursRecoveryLease`): on a Cloudflare connection (every `CloudflareDataConnection`, PRO
  included) the link-liveness owner's published deadline (`linkLiveness.recoveryDeadline`, C5-8),
  otherwise (PeerJS) `conn.iceRecoveryDeadline`; the
  transport grace and the link-liveness owner's close (RO-15) close independently.
  Detach is fenced by connection identity (`detachHostPeerConnection` in
  `src/network/host-peer-departure.ts`).
- **Target single owner:** the heartbeat monitor keeps the heartbeat leases and stale fencing that
  [Realtime runtime ownership](realtime-runtime-ownership.md) assigns to it, but reads transport
  recovery only through one transport-health view.
- **Allowed requesters:** host session teardown; readers of the peer list.
- **Lifecycle operations:** record heartbeat, detach, close, publish disconnect.
- **Deadline owner:** the monitor's stale thresholds (8 s closed, 30 s recovering, 90 s connected)
  and the transport's recovery deadline.
- **Timing-constant home:** the stale thresholds `HEARTBEAT_STALE_THRESHOLD` (8 s),
  `HEARTBEAT_RECOVERING_TRANSPORT_GRACE` (30 s, a different contract that shares 30 s) and
  `HEARTBEAT_LIVE_TRANSPORT_GRACE` (90 s) in `src/network/transport-health.ts` (Phase 4, C5-4);
  the check cadence `HEARTBEAT_CHECK_INTERVAL` (5 s) stays in `heartbeat-monitor.ts`. The lease
  cap in `transport-health.ts` imports the transport grace `RTC_INTERRUPTION_GRACE_MS` from
  `src/core/constants.ts` (Phase 4, C5-1).
- **Anchor tests:**
  - Supersession: `src/network/__tests__/heartbeat-monitor.test.ts` "records heartbeat only for the
    exact connected connection".
  - User pause/stop: n/a.
  - Teardown: `heartbeat-monitor.test.ts` "detaches every stale peer before close, tolerates close
    errors, then emits and broadcasts".
  - Visibility: missing.
  - Cross-owner: `heartbeat-monitor.test.ts` "honors only an exact bounded ICE recovery lease
    before cleaning a failed PC"; with a real `CloudflareDataConnection` (C5-8) "honors the real
    lease of a Standard-room connection through a restart until its grace closes it".
- **Status:** `duplicated`. Transport grace imported in Phase 4 (C5-1). One transport-health read
  path in Phase 4 (C5-4): the monitor reads no raw RTC state except its stale-peer warning
  (`npm run guard:transport-health`, `scripts/check-transport-health.mts`, in CI; see
  [Realtime runtime ownership](realtime-runtime-ownership.md)). Its stale close names the cause
  `heartbeat-stale` (C5-5), which since C5-10 enters the link-liveness owner's close like every
  other close. The transport's own grace (the link-liveness owner since C5-6) and its close
  (RO-15) still close the connection independently of the monitor, so on the host an
  original route that fails without a restart binding ends as `original-terminal` before the
  monitor's threshold. Since C5-8 the read path takes the recovery lease from that owner's
  `linkLiveness` view (the value `iceRecoveryDeadline` delegates, so the lease is unchanged); the
  stale thresholds still read the peer connection's `connectionState`.

### RO-18 Host-to-guest bulk lanes

- **Resource:** one connection's data channel and its bulk credit, shared by the main file lane
  and the preload lanes.
- **Current owners/flows:** the main lane registry in `src/storage/transfer-send.ts`
  (`_activeUnicasts`, `_peerTransferOwners`, `_preparingUnicasts`, `_missedFileTransfers`; on an
  ICE interruption it excludes the peer, remembers the first chunk it did not get and continues
  there on `network:peer-ice-recovered`) and the preload registry in
  `src/storage/preload.ts` (`_activePreloadUnicasts`, `_preloadPeerOwners`,
  `_suspendedPreloadLanes`, `_missedPreloads`; it suspends and resumes from chunk 0 on
  `network:peer-ice-recovered`).
  A broadcast of either lane that begins while an established direct receiver is interrupted or
  not classified again yet leaves it out and remembers the tuple. It starts for that receiver on
  the next `orchestrator:peer-evaluated`, after the host has published the new route, because a
  guest without an admitted session drops a main header while its own route is unknown. A guest
  that still holds the complete file of a new session (its finished preload, or the current file
  from before YouTube) answers FILE_PREPARE with `PRELOAD_ACK` for that session, and the main lane
  registers it as a completed owner (`completeHeldFileTransfer`), so the room broadcast and a
  bootstrap leave it out. Both resumes
  join a lane that serves or served the same tuple (`resumeMissedFileTransfer`,
  `startMissedPreloads`, called by `resumeBulkLanes` and `startMissedBulkLanes`), and the guest's
  own recovery request still replaces them.
  Both lanes read writability and the preload lanes read an interruption through
  `transport-health.ts`, which on a Cloudflare connection (every `CloudflareDataConnection`, PRO
  included, though PRO persistent media does not use these lanes) takes the original route from the
  link-liveness owner's phase (Phase 4 C5-8, RO-15): a lane stays paused while the owner holds the
  interruption, also while the restarted route reads `connecting`, and a side-only outage neither
  blocks bulk nor pauses preload. The preload lane asks `hasPendingCurrentFileTransfer`. A peer disconnect or replacement releases
  both lanes in one call (`releaseBulkLanes` in `preload.ts`, registered by `initPreload`: the main
  lane first, then the preload lanes), and `isMainLanePreparingOrActive` in `transfer-send.ts`
  answers whether the main lane is preparing or streaming one exact (connection, queue item,
  session) tuple (Phase 4 reduced C5-11).
  When the upload of the current file has failed for good (a final refusal, or a passing fault
  after its repeats and after the host closed or lost the retry question),
  `src/share/local-direct-fallback.ts` requests the main lane for the participants of the host's
  own network. It starts at most eight streams at a time, counted with `isMainLanePreparingOrActive`
  over every direct guest of the session, and checks for a free one every 500 ms. It owns only the
  order of the line, not the lanes. The line ends with the track, the room, an external playback
  owner or an upload that works.
  One stream per tuple after ICE recovery (Phase 4 C5-12, owner decision P4-D10 A, 2026-10-25;
  host rule simplified by C5-12 Inc 3, old-version removal train 2): the explicit main-lane
  recovery wins. When the main lane is preparing or streaming the exact tuple,
  `resumeSuspendedPreloadLane` does not restart a preload paused by the interruption on
  `network:peer-ice-recovered`, and a restart already running (`unicastPreload` with `restart`)
  stops at its next check once the main lane takes the tuple; `canContinue` asks the suspend check
  first, so a second interruption still pauses it. The rule reads no route: the host re-detects
  the recovered route only after announcing the recovery (`host.ts` resets the peer to `unknown`),
  and the yield does not wait for that publication. A guest awaiting the preload takes the main
  `FILE_START` while its own route is `local` (`shouldAcceptLocalDirectFileStart` in
  `transfer-receive.ts`), and on any route when the header names a session the host admitted to it
  directly on that connection (`isGuestDirectFileDelivery`; the preload's own `PRELOAD_START`
  recorded it; C5-12 Inc 1, 9.0.14). The main lane the preload yields to always carries the
  preload's own session, whatever started it (the guest's stall request, a request without a
  session, or the current-file bootstrap once the route turns local), so the guest takes its
  header even when the bulk channel overtakes the host's route publication on the control route.
  A header for another session is still dropped unless the route is `local`, and an R2 delivery is
  refused first. A guest below 9.0.14 took the header only on narrower conditions, so from 9.0.9
  to 9.0.14 the host let a restart yield only after it had published `local` for that connection
  with no recovery announcement since (`RestartedPreloadLane`); Inc 3 removed that permission
  once the App build floor (787, RO-50) kept those guests out. The yield follows the deferred-abort
  rule: one `PRELOAD_ABORT` for the tuple, sent after recovery and never followed by a host
  preload resend, and one info line,
  `[Preload] Yielding preload for <peer> to its file transfer after its connection recovered`; a
  lane that yields at recovery logs no `Resuming` line. Until 9.0.8 both lanes always streamed the
  whole file for the same tuple after recovery (survey F4). A late-join unicast and the room's
  preload broadcast yield in the same way at their next check, without a recovery: a guest whose
  current file was still arriving when the host selected the next track can ask for that track
  before its waiting preload's `PRELOAD_START` arrives.
  A preload broadcast that has become the current file goes on for its slower receivers beside
  the broadcast of the next track, and each receiver gets the current one first
  (`canPreloadSend`), so a slow receiver delays no other. `_backgroundTransfers` holds both; the
  host cancels one as soon as it has left that track. An R2 upload of the next track delays no
  bulk lane, and it starts after the R2 upload of the current file. That upload ends the unfinished
  R2 uploads of tracks that the host has left (`endUploadsOfLeftTracks` in
  `src/share/remote-share.ts`), so they take no uplink from it. It ends the upload of a file only
  once until one has finished, so files whose upload takes longer than a track plays still arrive.
  A passing fault repeats the upload of the next track with the pauses of the current one
  (`uploadRemoteFileWithRetries`), without a notice, while that track stays next and a guest needs
  it. When the host selects the track during such a pause, the next try starts at once.
  A Standard system audio share holds the current file back, because its guests discard every
  byte of it: once the share is live the host ends the unfinished main lanes
  (`holdCurrentFileTransfers`), remembers those receivers and any newcomer
  (`rememberMissedCurrentFile`), and sends them the whole file when the playback mode leaves the
  share (`startHeldFileTransfers`). The preload lanes go on. A share that does not start changes
  nothing. The demo ends the share and then every main lane, also one that still waits for its
  transport guard (`cancelOutgoingFileTransfers`). At the host's PAUSE after a share or the demo a
  guest without the file asks for it (`showHostPausedFile` in `src/player/playback.ts`): after the
  demo only that request brings it, and after a share it replaces the lane that the host has just
  started, normally before its first chunk.
  Known limits (C5-12 review, 2026-10-25, and C5-12 Inc 3):
  - One stream per tuple is not absolute. Both lanes still carry the whole file when the main lane
    reaches `FILE_END` before the restart's next check (a completed owner is a fence, not a
    stream), or when the restart reaches `PRELOAD_END` before the guest's request arrives. Each
    matches 9.0.8; none is a regression. The guest then plays the main lane while the restart also
    reaches its END (it keeps a second resident copy only when the main header came first).
  - The abort travels on a control route and the restart header on the bulk channel, so the abort
    can overtake it (the C5-0 lab's usual order). The guest then admits the restart as an
    explicit retry of the session the abort skipped and holds an orphan partial preload (an
    assembling RAM lease, `preload.activeTarget` on the current track, `preload.ready` cleared)
    until its progress watchdog releases it (two progress deadlines, about 30 s), and its loader
    watchdog logs the existing WARN `[Preload] Watchdog: forcing preload loader reset after 30s`
    30 s after that header. Playback takes the main lane. "Never followed by a host preload
    resend" describes the host's wire order, not what the guest processes. A later guest-side
    change could ignore a restart START for a session already aborted on the control route.
  - Only a guest below the App build floor (787) can drop the main header after a yield; it then
    waits in AWAITING_PRELOAD with no stream until the next track or a user action. The floor
    filters new entries and reconnects, so such a guest reaches a host on this rule only while the
    effective floor reads 0 (a live-App report older than `APP_BUILD_FLOOR_REPORT_STALE_MS`, or a
    failed read in a reader with no earlier value; RO-50). The owner's policy accepts it
    (2026-10-25: older App versions are not a design constraint).
- **Target single owner:** one bulk-lane registry (planned `src/storage/bulk-lanes.ts`); per-lane
  policies, pumps and wire frames unchanged.
- **Allowed requesters:** file send, preload scheduling, the guest's recovery request, the direct
  delivery after a failed upload.
- **Lifecycle operations:** register, suspend, resume (or, while the main lane prepares or
  streams the same tuple, yield to it instead of resuming or at the restart's next check, C5-12),
  cancel, release on disconnect or replacement (one call for both lanes).
- **Deadline owner:** each lane's backpressure timeout.
- **Timing-constant home:** `src/storage/transfer-backpressure.ts` (Phase 4, C5-3):
  `BULK_LOCAL_BUFFER_LIMIT_BYTES` (64 KiB of local queue, every lane) and
  `BULK_UNICAST_STALL_TIMEOUT_MS` (30 s, the main-file and preload unicasts and the main-file
  broadcast). The main-file broadcast gave a receiver up after 5 s until its receivers streamed
  independently; an outage of a few seconds that ICE never reported then cost the guest its 12 s
  chunk watchdog and the 2 s backoff. The preload broadcast keeps its own constant with the same
  30 s in `preload.ts`.
- **Anchor tests:**
  - Supersession: `src/storage/__tests__/preload-lane-ownership.test.ts` "forgets a paused lane
    whose connection was replaced"; both lanes in one release:
    `src/storage/__tests__/bulk-lane-release.test.ts` "%s ends the main lane and the preload lane
    parked behind it".
  - User pause/stop: missing.
  - After an interruption: `src/storage/__tests__/preload-lane-ownership.test.ts` "continues a
    broadcast from the first chunk the interrupted receiver did not get", "sends a track selected
    while the receiver was %s once its route is known again", "leaves an interrupted receiver to
    its own file request when that one came first", "keeps a receiver whose link stands still for
    ten seconds in the broadcast" and "preloads the next track that started while the receiver was
    away (selected since: %s)".
  - Teardown: `src/storage/__tests__/preload-capacity-lifecycle.test.ts` "cancels a parked sender
    without flushing stale bytes into a replacement unicast or ACK".
  - Visibility: n/a (host lanes do not depend on visibility).
  - One stream per tuple after ICE recovery (C5-12):
    `src/storage/__tests__/ice-recovery-bulk-lanes.test.ts`, whose host publishes no re-detected
    route; host: "the restarted preload yields to the main lane once the request lands after
    recovery" and "the paused preload yields at recovery without a restart when the main lane
    already holds the tuple"; guest: "plays the surviving main lane with no second resident copy
    when its route is $guestRoute at the main FILE_START (request $arrival)" (`local`, `unknown`
    and `remote`), "takes the main lane it asked for when the header overtakes the local route
    publication", "takes a main FILE_START for the preload it awaits before its request while its
    route is %s" and "drops a main FILE_START for another session while its route is %s" (both
    `unknown` and `remote`; C5-12 Inc 1) and "a PRELOAD_ABORT that overtakes the bulk frames
    leaves the main lane intact" (the orphan prefix above); and at the wire the C5-0 lab
    `e2e/lab/route-outage.lab.ts` "host traffic for a track advanced during the outage, observed
    at the wire (F4)" (17 s outage; not in CI).
  - A slow receiver and the next track: `src/storage/__tests__/preload.test.ts` "preloads the
    track after next to finished peers while a slow one still receives the current", "ends the
    slow lane of a track that the host has already left" and "does not hold direct peers back
    for an upload to remote ones".
  - A system audio share: `preload-lane-ownership.test.ts` "ends an unfinished %s and sends the
    whole file after the share", "sends a file that was still parked when the share started",
    "starts at the first chunk again when the link was away before the share", "sends a
    newcomer of the share the file afterwards, unless another track came", "sends the file once to
    a device that also asks for it when the share ends" and "sends no held file when the demo takes
    over from the share"; guest:
    `src/storage/__tests__/sender-receive-route-order.test.ts` "completes the file sent again
    after a system audio share that began after %i chunks".
  - One stream per tuple without an ICE recovery: `preload-lane-ownership.test.ts` "lets a file
    request for the selected track take over its running preload %s" (broadcast and unicast).
  - The owner's view (C5-8): `preload-lane-ownership.test.ts` "keeps an owner-view lane paused
    while its restart reads connecting, then restarts it on connected (C5-8)", "pauses an
    owner-view unicast whose interrupted route already reads connecting (C5-8)" and "pauses an
    owner-view broadcast lane when $name (C5-8)", beside the raw (PeerJS) path "restarts a
    raw-state lane at a recovery report once its PC reads connecting (the PeerJS path)";
    `src/storage/__tests__/preload.test.ts` "keeps a lane paused while its link owner holds the
    interruption through connecting (C5-8)"; `src/storage/__tests__/chunk-pump.test.ts` "matches
    the owner-view golden table whatever the PC connectionState reads"; and the C5-12 host rows
    through a real owner in `ice-recovery-bulk-lanes.test.ts`: "the restarted preload waits for
    its owner to hear connected, then yields to the main lane once the request lands after
    recovery" and "the paused preload waits for its owner to hear connected, then yields without
    a restart when the main lane already holds the tuple".
- **Status:** `duplicated`. Lane constants shared in Phase 4 (C5-3); one release call and the
  tuple query added in Phase 4 (reduced C5-11); the main lane wins the tuple after recovery
  (C5-12, P4-D10 A), from 9.0.14 a guest takes the main header for the preload's own admitted
  direct session on any route (C5-12 Inc 1), and old-version removal train 2 dropped the host's
  route permission once the App build floor kept older guests out (C5-12 Inc 3). Writability and
  the preload pause read the link-liveness owner on every Cloudflare connection (C5-8,
  behaviour-risk: the restart window that reads `connecting` now excludes the peer from a new
  bulk stream and pauses a preload lane until the owner's `connected`). The single bulk-lane
  registry stays a target; the lanes keep their own maps, policies and pumps. See
  [Preload resume after ICE recovery](preload-resume-after-ice-recovery-2026-10-20.md), the
  [Phase 4 train 4B report](phase4-4b-behaviour-2026-10-25.md), the
  [Phase 4 train 4C report](phase4-4c-link-liveness-2026-10-25.md) (C5-8) and the
  [old-version removal train 2 report](old-version-removal-2a-app-2026-10-26.md) (C5-12 Inc 3).

### RO-19 Guest fetch of the current track

- **Resource:** a guest's file request for the current queue item and its preload receive session.
- **Current owners/flows:** one replaceable request slot (`beginFileRequest`,
  `isCurrentFileRequestOwner` in `src/network/file-request-authority.ts`) and five independent
  waits: the chunk watchdog feeding the recovery backoff (`src/storage/transfer-receive.ts`,
  `src/storage/recovery.ts`), the FILE_PREPARE wait in `transfer-receive.ts`, the preload admission watchdog (`preload.ts`, `src/storage/preload-watchdog.ts`), the PLAY_PRELOADED
  waiter (`preload-blob-watchdog` in `src/player/playback.ts`; a PLAY_PRELOADED that precedes its
  own PRELOAD_START asks for the file after a short random delay, first waiting for the route of
  its own link while that is unknown, and the START, whenever it comes, moves the guest into this
  waiter unless a main transfer has begun) and the R2 wait (`remote-share-wait-timeout` in
  `src/share/remote-share.ts`). The host repeats FILE_PREPARE with `uploading` while its R2 upload
  moves forward, at most once a minute (`REMOTE_WAIT_RENEW_MS`), and once for each new upload to
  the guests that were told the last one failed: at its start, or when its bytes move after a
  refusal that was no passing fault. Each of these repeats arms the R2 wait again, also after it
  ended. The plain repeat right after a selection does not bring back a wait that failed. A guest
  in the line for direct delivery after a failed upload (RO-18) gets the same repeats at the same
  pace, and a FILE_PREPARE without `delivery` ends its R2 wait when its turn comes.
- **Target single owner:** unchanged; `file-request-authority.ts` stays the request-slot owner.
  The deadlines move into one typed table; no watchdog merge.
- **Allowed requesters:** the five waits above, through the request slot.
- **Lifecycle operations:** begin, send, match the wait response, complete, reset. RO-18 reads
  nothing from the slot: the 9.0.9 pending-recovery query (`isPendingRecoveryRequestFor`, Codex
  P2 on #487) was removed with C5-12 Inc 1 (9.0.14), whose guest rule reads the admitted direct
  delivery instead.
- **Deadline owner:** each wait; `playback.lifecycle` gates them.
- **Timing-constant home:** `src/core/constants.ts` (Phase 4, C5-3).
  `receiveDeadlineMs(kind, connectionType)` reads a typed table for the waits in
  `transfer-receive.ts`: the chunk watchdog (12 s local, 60 s remote) and FILE_PREPARE
  (15 s / 60 s).
  `PRELOAD_RECEIVE_DEADLINE_MS` holds the preload admission (30 s) and progress (15 s) windows
  (`preload.ts`, `preload-watchdog.ts`) and the preload loader watchdog (30 s after PRELOAD_START,
  15 s after progress). Another selected track ends that watchdog and its header text together
  (`endPreloadReceiveLoader` in `preload-watchdog.ts`). `GUEST_FILE_ROUTE_WAIT_TIMEOUT_MS` (11 s) bounds the route check of PLAY and
  PLAY_PRELOADED. The PLAY_PRELOADED waiter (`playback.ts`) and the R2 wait
  (`REMOTE_WAIT_MS` in `remote-share.ts`) keep their own single-use values. Managed timer keys
  are unchanged.
- **Anchor tests:**
  - Supersession: `src/network/__tests__/file-request-authority.test.ts` "prevents a stale owner
    or completion from clearing its successor".
  - User pause/stop: `src/storage/__tests__/recovery-owner-transition.test.ts` "retires pending
    recovery after authenticated PAUSE and system-audio START".
  - Teardown: `file-request-authority.test.ts` "releases a current owner when its connection
    closes before send".
  - Visibility: missing.
- **Status:** `owner-in-place`. Deadline table done in Phase 4 (C5-3).

### RO-20 PRO system-audio lease and publication

- **Resource:** this participant's PRO system-audio lease credential and the publication of the
  captured track (the SFU publisher, including the share's held SFU fallback, and the LAN-direct
  publisher session).
- **Current owners/flows:** split by design. `src/audio/system-capture.ts` owns the native capture
  and the pre-share snapshot and acquires through `beginProLeaseAttempt`, rolling back through the
  attempt's `releaseIfCurrent`. The room keeps the claim for 45 seconds from the press, which a slow
  choice in the share window can outlast, so before it stops the previous media the capture has the
  attempt confirm it (`confirmClaim`): one that ran out, or is older than
  `LEASE_CLAIM_RENEW_AGE_MS`, is taken anew once, and one the room does not give again ends the
  start with that media still playing. `src/pro-room/system-audio-service.ts` owns the lease and the
  publication: publish (`publishLocalProSystemAudio`; since 9.0.28 a share with LAN-direct targets
  starts its SFU attempt beside the LAN-direct attempt with the sender holding no track,
  `startHeldSfuPublication` with `holdMedia` on the same singleton publisher, owner decision
  2026-10-31; a LAN-direct failure releases the hold, `releaseProSystemAudioSfuPublisherHold`
  attaching the track, commits that descriptor, and only after a live SFU commit of that session
  reports it published, `reportProSystemAudioSfuPublisherCommitted`, so for the held fallback the
  `published` event and the `[ProSysAudioSFU] Published generation N` line name only a committed
  publication (the ordinary publish after a lost fallback, like a promotion, still reports itself
  just before its commit); a proven
  LAN-direct stops it unused before the `lan-direct` commit. Cost, owner-accepted: a LAN-direct
  share usually asks for one Realtime publisher session that never carries media and spends one
  admission of the Worker's per-capability new-session limit
  (`REALTIME_NEW_SESSION_PER_CAPABILITY_LIMIT`, 4 per 60 s in `cloudflare/app-worker.ts`), which
  this browser's other publishes, promotions and subscriber retries share; a session or pushed
  track the client never held (the proof landed while `new-session` or `tracks-new` was in flight)
  is left to Realtime to reap. While held, before its release, it reports `failed` and `stopped`
  without a descriptor, so `failedSfuPublisherSessionId` never names a held session; once released
  it reports like any publish between its publish and its commit, so the commit's recheck still
  recovers a connection lost in that window. At the LAN-direct failure a held fallback still in
  flight or still held is the share's one SFU attempt after that failure (its later failure fails
  the share). One already lost by then (its request failed or was refused, or its connection
  failed while held, read through `isProSystemAudioSfuPublisherHoldReady`, the release's own entry
  check) leaves the share where 9.0.27 was at that moment: one ordinary publish on the same
  singleton, then the commit (release owner decision 2026-10-31 under the owner's delegation,
  reversible by the owner), so, as in 9.0.27, at most one SFU publish follows the LAN-direct
  failure; a teardown or successor that aborts it ends the flight as superseded. A LAN-direct pass
  makes no ordinary publish, and one whose post-commit activation or reconcile fails starts a fresh
  promotion publish after stopping the prepared fallback), publisher
  recovery
  (`recoverLocalPublisher`, `cancelPublisherRecovery`), direct-to-SFU promotion
  (`promoteLocalDirectPublicationToSfu`, `reconcileAmbiguousDirectPromotion`), the lease heartbeat
  and the release retry. `src/pro-room/system-audio-controller.ts` holds the credential;
  `src/pro-room/system-audio-bridge.ts` documents the scoped attempt handle. `expectedLeaseTransitions`
  suppresses lease-lost during the service's own release and re-acquire. The publication's
  teardown is three named operations in the service, `clearLocalPublicationTimers` (the lease
  heartbeat, release retry, publisher retry and direct promotion retry timers),
  `retireLocalMedia` (the SFU publisher, the LAN-direct routes and the promotion state) and
  `resetPublicationHealth` (the heartbeat-failure toast latch, the LAN-direct authority-loss
  window and the doubt whether this account may still share). Every teardown entry point composes them in its own order: the explicit stop, the
  controller's lease loss, a new presence incarnation, the service reset, a terminated publisher
  recovery, a failed publish and leaving the PRO room context. A partial teardown names what it
  keeps for a later full one (`retireLocalMedia`'s `kept` argument). Phase 5 C4-12 replaced the
  hand-copied blocks (exception RO-40, deleted by C4-12) without changing what a site tears
  down or keeps. The held SFU fallback is that singleton publisher, so every entry point stops it
  through `retireLocalMedia` as before (leaving the PRO room context keeps it, as it keeps the
  publisher, so the flight then releases and commits it as the sequential publish did); a stale
  flight neither releases nor stops a successor's (the flight ownership check, and the release
  refuses any publication but the current prepared, unreleased hold).
- **Target single owner:** unchanged split.
- **Allowed requesters:** the capture session through the bridge; the
  `pro-system-audio:lease-lost` event back to capture.
- **Lifecycle operations:** acquire, release, publish, recover, promote, heartbeat.
- **Deadline owner:** the service (`LEASE_HEARTBEAT_MS` 15 s, `DIRECT_AUTHORITY_LOSS_GRACE_MS`,
  release retry). A lease heartbeat the room refuses because this account may no longer share (the
  owner signed out) is asked again once after `RECOVERY_DELAY_MS`, since an account check looks the
  same for about a second, and a second refusal ends the share as `owner-lost`; a snapshot that
  already shows the missing right brings that first heartbeat forward to the same delay. A failed
  promotion to the SFU is tried again after `RECOVERY_DELAY_MS`, doubled after every further failure
  of that publication up to `SUBSCRIBER_RETRY_MAX_DELAY_MS`, as a listener's re-subscribe is; while
  that retry waits, heartbeats and room changes start none, and a reconnected control channel
  restarts both from their first delay (`resetProSystemAudioRetries`). Each LAN-direct route's negotiation is the transport's own single attempt
  (`negotiatePublisherRoute` in `src/network/pro-system-audio-direct.ts`, one signaling round trip
  since the one-offer protocol, 2026-10-30): the answer within `DIRECT_NEGOTIATION_TIMEOUT_MS`
  (2 s) of the offer, then both ends' pair proofs within `DIRECT_PAIR_PROOF_TIMEOUT_MS` (2 s), so
  one route takes at most 4 s and a route that never answers still fails at 2 s. The receiver's own
  proof window is the same 2 s constant as the answer, and the publisher's window after the answer
  now has the same length, in a separate constant linked to it by a comment (owner decision
  2026-11-17, up from 1 s: a same-Wi-Fi iPhone listener's proof reached the sharer 932 ms after the
  answer; accepted cost, a share whose listener route answers but never proves its pair, as when
  it never connects, reaches the held SFU fallback up to 1 s later). A host-to-prflx pair waiting
  for its statistics to show the
  refined host candidate (an iOS Safari listener, 2026-10-30) waits inside these windows: the pair
  reading adds no timer, retry or poll of its own. A route whose own end finishes ICE gathering
  having sent no LAN candidate fails at that event, not at a timer (`no-lan-candidate`, owner
  answer 2026-10-31: the other end can then never prove the pair; a listener still answering fails
  right after its answer so its close goes out). The service awaits the attempt with no timer of
  its own. The held SFU fallback (9.0.28) runs under the transport's existing per-request
  `SFU_CONTROL_REQUEST_TIMEOUT_MS` (home `src/network/system-audio-media.ts`) and the TURN
  preflight's, with no timer, retry or timing value of its own, and the service awaits it only
  after a LAN-direct failure; the ordinary publish after a held fallback already lost (9.0.28
  release owner decision) is 9.0.27's, under the same deadlines, and is not retried.
- **Timing-constant home:** `system-audio-service.ts`; the LAN-direct negotiation constants above
  stay in `src/network/pro-system-audio-direct.ts`. Its private pair-proof poll
  `DIRECT_PAIR_POLL_MS` (25 ms) has one test copy,
  `src/network/__tests__/__helpers__/direct-pair-poll.ts`, which the LAN-direct and PRO
  receive-slot transport suites read; `src/network/__tests__/direct-pair-poll-parity.test.ts`
  pins it to the source value. Its private pair-proof window `DIRECT_PAIR_PROOF_TIMEOUT_MS` has
  one test copy, `src/network/__tests__/__helpers__/direct-pair-proof-window.ts`, which the
  LAN-direct suite reads; `src/network/__tests__/direct-pair-proof-window-parity.test.ts` pins it
  to the source value.
- **Anchor tests:**
  - Supersession: `src/pro-room/__tests__/system-audio-service.test.ts` "does not let a stale
    publisher recovery close the new incarnation publisher".
  - User pause/stop: `system-audio-service.test.ts` "fences a recovery acquire exactly once when
    the user stops while it is pending".
  - Lost right to share: `system-audio-service.test.ts` "when this account may no longer share".
  - Teardown: `system-audio-service.test.ts` "does not revive retained direct routes or retry an
    SFU promotion after session reset"; `src/pro-room/__tests__/system-audio-publication-teardown.test.ts`
    pins each teardown entry point's remaining timers, SFU publisher stops, LAN-direct resets and
    lease-lost reasons, after the share and (9.0.28) inside the LAN-direct window with the held
    SFU fallback started, three times: the LAN-direct attempt still pending, already failed with the
    held publish still pending, and already failed after the held publish was lost with the
    ordinary publish pending. Its transport fake, like the real transport, reports the held
    fallback lost after any publisher stop, so in the first window only the flight ownership check
    right after the LAN-direct attempt keeps a stale flight from the ordinary publish (9.0.28 review
    round 4); `system-audio-pro-publish-evidence.test.ts` pins the same window on the real
    transport for the explicit stop, a new presence incarnation and the service reset (one
    `new-session`, one closed connection, no commit).
  - Held SFU fallback (9.0.28): `system-audio-service.test.ts` "PRO system-audio held SFU
    fallback beside the LAN-direct attempt" (it starts beside the attempt, commits at the LAN-direct
    failure when prepared; when it failed or lost its connection in the window, one ordinary publish
    and its commit, that publish failing too fails the share with no third attempt, and a stop or
    new presence while it is pending supersedes the flight; one still in flight at the LAN-direct
    failure stays the one attempt; a lost one is ignored on a LAN-direct pass; a synchronous refusal
    becomes data, a refused commit reports nothing, and a stop, a teardown during the release or a
    stale flight commits nothing), "a proven LAN-direct stops the held
    publisher before committing the 9.0.26 lan-direct shape and never releases it" and "releases
    exactly once when explicit stop aborts a pending publish";
    `src/network/__tests__/pro-system-audio-sfu.test.ts` "PRO system-audio SFU held fallback"
    (including the release's post-attach supersession and descriptor checks, its catch's
    supersession check when the attach rejects after a stop or a successor, the commit report and
    the hold-ready query); `src/pro-room/__tests__/system-audio-pro-publish-evidence.test.ts` (the
    held lines under `[PRO SystemAudio]`, the published line only after the commit, no
    `[ProSysAudioSFU]` line on a LAN-direct pass, one `new-session` per share, and after a lost
    held fallback its failed line, then the ordinary publish's published line before its commit).
  - Visibility: missing.
- **Status:** `owner-in-place`. Exceptions RO-39, RO-42.

### RO-21 PRO checkpoint re-apply after a disruption

- **Resource:** the local media endpoint as driven by `playbackController.reconcile`
  (`src/pro-room/playback-controller.ts`), whose prepare step pauses the YouTube iframe until
  release.
- **Current owners/flows:** `src/pro-room/runtime.ts` is the background-return repair authority
  since Phase 5 train 5B (plan step C4-13, owner decision P5-D11 B). Its foreground recovery
  (`recoverVisibleProRoomPlayback`, triggered by `visibilitychange` and the background-return
  Sync) and the restore callback it gives `system-audio-service.ts` both record a repaired return
  in `visibilityReturnReconciledGeneration`. The post-share restore in the service
  (`restorePlaybackAfterRelease`, `resumePlaybackAfterShare`, held while the page is hidden) only
  decides when to restore and runs through that callback. A share that ends during its publisher
  recovery (RO-20: the recovery fails, or a Stop) is a share that was live too: its restore waits
  for the idle view that settles the recovery's lease. The callback marks the return it began
  in when its reconcile applied, its liveness is still current, the page is shown and no hide
  came since it began (the generation it captured is still `visibilityReturnGeneration`). A
  foreground pass reconciles as its own owner (the pass object), whose liveness goes stale once
  its return is marked: the scheduler drops it while it is still queued, or it stops at its next
  boundary. In the F3 order the drain starts it just before the restore callback resumes, so it
  runs its forced heartbeat and resolves false before its clock wait and prepare. A pass whose
  return is marked settles instead of scheduling a retry. Because the pass has its own owner, a
  manual Sync pressed during it queues behind it instead of joining (before, it joined only a pass
  already widened to every medium).
  **Hold for this device's own share (2026-11-18, the swallowed PRO share).** A press of System
  Audio reads the load epoch in its own turn, and the capture its share window returns is dropped
  when a newer load epoch has started by then, except one that a Standard room's queue started by
  itself (`runAutomaticLoad`: the track ended or could not be played). A re-apply preparing at the
  press (the post-share restore since `3dd9086c`, the foreground repair, a background-return or manual Sync) went stale on
  the press and cancelled its preparation later, or its retry prepared again, and either starts a
  new load epoch (the endpoint cancel, or `playTrack`); while the share was live the same passes
  prepared the checkpoint, and `playTrack`'s stop of every medium force-stopped the share. The
  runtime now holds every pass from the press until the start settles and while the share it
  started is live (`holdsCheckpointReapply`: the capture's own start slot and stream, read through
  `src/audio/system-audio-policy.ts`, no state of its own): their liveness is false, so a running
  pass ends at its next boundary without preparing, a queued one is dropped, and the foreground
  repair settles instead of scheduling a retry (when the hold refuses it before its pass, or the
  scheduler drops it from its queue, it runs the ordinary heartbeat if the loop is not armed, since
  the visibility handler left the loop to the pass's forced heartbeat). The controller starts no
  recovery of the applied checkpoint after a cancelled PREPARE while the hold is on (its
  `holdsCheckpointReapply` port, read in `recoverCancelledAppliedPlaybackCheckpoint`): a
  heartbeat's, or a follower's after the press cancelled the one in flight, would prepare again.
  The recovery stays owed, and once the hold ends a re-apply pass or the next heartbeat starts it.
  Nor does it start a catch-up of a revision this device already knew at the press (the same
  port, read through `holdsCatchUpForLocalShare` in `acceptPlaybackCommit` against the revision
  the press recorded): a heartbeat's, a follower's after the press cancelled one, or a COMMIT frame
  that crossed the snapshot. A newer revision still applies and discards the capture.
  The press is a requester: `startSystemAudioCapture` in a PRO room calls
  `holdProPlaybackRepairForLocalShare` (`system-audio-bridge.ts`, through the service) after its
  refusals and before its lease attempt and its load-epoch read. That operation
  (`holdCheckpointReapplyForLocalShare`) clears the foreground retry timer, takes over the
  service's current post-share restore (`handOverProSystemAudioPlaybackRestore`, which also drops
  the listener record so the next idle view does not restore it again), cancels the
  participant-local re-apply preparation in flight (`cancelParticipantLocalProPlaybackPreparation`
  in `playback-authority-hooks.ts`: one `prepareCurrentProPlaybackRendezvousAuthority` made, or
  the recovery of the applied checkpoint after a cancelled PREPARE, which stays owed; never a
  server PREPARE), and asks the controller to record the newest revision this device knows and
  cancel the preparation of a catch-up that a reconciliation pass owns, still preparing or
  waiting for its release (`holdCatchUpForLocalShare`, the S3 sibling found on 2026-11-18). Every
  caller of reconcile is an RO-21 pass, so the controller marks the owners a pass lends
  (`reconciliationCommitOwners`: its liveness and its forced heartbeat's snapshot restore). Such a
  pass's forced heartbeat can find a COMMIT this device missed (for example while its control
  channel was down); the hold turns that catch-up's liveness false, and it would cancel its own
  preparation after the read (`eae02e897`, without the hold, let it go on and the share started).
  The press takes it over, owed for every medium. Each of these cancels starts the endpoint's new
  load epoch before the read. A catch-up the room heartbeat or a COMMIT frame started goes on as
  before: the hold does not make it stale, its preparation normally started its load epoch before
  the press, and its commit starts none.
  What the press stopped, and what the hold refuses while the start is pending, is owed
  (merged options and the canonical revision). A share that goes live in the room after the press
  replaces that playback: this device's own, after the capture's STOP of every medium, or another
  device's, whose reception stops every medium here. On `eae02e897` the catch-up or recovery the
  press now takes over had applied before that stop, and after the share every device keeps a file
  stopped and re-arms a video. So when the room's share view turns live while the hold is on or a
  re-apply waits (`pro-system-audio:state-changed`), and on `started: true`, the runtime
  (`replaceCheckpointReapplyWithShare`) has the controller settle the checkpoint known at the press
  as that stop left it (`settleCheckpointReplacedByShare`, through the hooks'
  `recordProPlaybackCheckpointReplacedByShare`): a catch-up of it that the press took over or the
  hold refused counts as committed without the endpoint and reaches the sync flight recorder
  (`sync:diagnostic-pro-checkpoint`) as its apply would, a server transition to it is over, and the
  recovery of the applied checkpoint after a cancelled PREPARE is spent. A catch-up of a missed
  revision that goes through the recovery a cancelled newer PREPARE at its base owes settles the
  same, as that recovery would (it spends the recovery and keeps the PREPARE as the newest authority
  seen). What is owed narrows to what the share's end does (`youtubeOnly`, `preparePaused`, a
  foreground repair's scope to YouTube). Without it the share's end left the catch-up to the next
  presence heartbeat, which played a file on this device alone (found by review on 2026-11-18; the
  catch-up through that recovery, and the recorder kept on the older revision, on 2026-11-19).
  The start's `system-audio:start-settled` spends what is owed: `started: true` drops it (its end
  restores through the post-share restore as before), and `started: false` re-applies it once
  (`reapplyCheckpointAfterLocalShareStart`) while the room's share view is idle (initialized, no
  share preparing or live, no lease request of this device pending): in a microtask after the
  settling stop's own teardown when it already is, or else when the view next turns idle
  (`pro-system-audio:state-changed`). That wait covers a press that lost the lease race to another
  device of the owner whose share then ends without going live, and a Stop while the share still
  prepared, which settles the start a round trip before the room answers its release. A re-apply
  waiting for the idle view yields to the service's post-share restore of that view
  (`isProSystemAudioPlaybackRestoreCurrent`): a Stop after the room committed this device's share
  live, before the start settled, schedules that restore, which re-arms the checkpoint once
  (before, both re-armed it). A moved revision (a newer playback choice owns the endpoint), another
  device's share going live (the service's listener restore re-applies after it) and leaving the
  room drop it; the next press takes it over, and a re-apply that a share in the room interrupts
  waits for the next idle view again. Applied while the return is shown it marks the return as the
  restore callback does; not applied, a foreground repair it stood in for resumes its own retry
  ladder. While a live share holds, a refused pass owes nothing. A newer playback choice after the
  press (a server PREPARE/COMMIT, a track picked, a playlist advance, the demo), Stop or
  force-stop, a room change, coordinator or capability loss, a refused or lost lease and an ended
  track still discard the capture; Standard rooms call nothing new.
  **Drift of a running file (2026-12-26).** A stalled output or a slightly different audio clock
  leaves a file on one device behind or ahead of the room, and no pass above comes for that. The
  presence heartbeat's snapshot restore, which until then left an applied revision alone, now
  compares the file with the checkpoint (`realignDriftedFile` in `playback-controller.ts`, the
  position from the endpoint's `readRunningPosition`). A drift above 50 ms and above twice the
  clock's error bound is confirmed against a new clock round, and then the exact checkpoint is
  applied again without a rendezvous, by this device alone. It starts nothing for a video, near the
  end of the file, while a pass above is in flight, while the hold is on, while a command of this
  device waits, or while the file does not run freely here (a pause on this device, a start still
  being made, audio output that does not run). It is no pass itself and marks no return.
- **Target single owner:** reached (`runtime.ts`); the service keeps the decision of when to
  restore.
- **Allowed requesters:** the runtime's visibility handler, the background-return Sync, the
  post-share restore through the runtime's restore callback, manual Sync and the local-output
  rejoin through `requestActiveProRoomPlaybackReconciliation` (every manual Sync shares one owner,
  as with the controller's default before), the press of this device's own PRO share through
  `holdProPlaybackRepairForLocalShare` (2026-11-18), the end of its start after the start's own STOP
  of the previous media, a Stop included and a force-stop not, through
  `oweProPlaybackAfterFailedShareStart` (every medium; what a share's end does when the room had the
  share live), and the re-apply after a start that did not go live.
- **Lifecycle operations:** reconcile with `rendezvous`, `youtubeOnly` and `preparePaused`; hold
  (liveness false, no new recovery of the applied checkpoint and no new catch-up of a revision
  known at the press) while this device's own share starts or is live; the press's synchronous
  cancel of the re-apply preparation in flight (a rendezvous, the applied checkpoint's recovery,
  or a reconciliation pass's catch-up) and hand-over of the post-share restore; the settlement of
  the checkpoint known at the press when a share in the room replaces the playback (no endpoint
  call); the one re-apply after a start that did not go live, once the room's share view is idle,
  unless the service's post-share restore takes that view.
- **Deadline owner:** each ladder; the scheduler serializes them, and a marked return retires the
  foreground ladder. The hold adds no timer: it stops the foreground ladder, its wait for the idle
  share view follows the service's state events, and its re-apply is one pass, after which only a
  stopped foreground repair resumes its own ladder.
- **Timing-constant home:** `VISIBILITY_PLAYBACK_RECOVERY_RETRY_MS` (`runtime.ts`) and
  `PLAYBACK_RESTORE_DELAYS_MS` (`system-audio-service.ts`), both capped at 15 s, unchanged by
  C4-13. The drift check shares the Standard guest's drift, cooldown and end values
  (`src/player/file-play-timing.ts`). A checkpoint that changed only its number (an in-room
  re-entry or a new room epoch) leaves a file alone that runs within
  `FILE_RESIDENT_TOLERANCE_SEC` (150 ms, same file) of it, and the drift check owns the rest.
- **Not deduplicated (residual, no record):** the opposite order. When the restore's own pass fails
  (for example its fresh clock sample after the page is shown) and the foreground repair queued
  behind it then applies, the restore's retry (250 ms) still arms the same revision again: the
  service decides when to restore and the restore does not read the mark. Pinned as today's
  behaviour by `runtime-system-audio-join.test.ts` "5B-C4-13 residual, expected today: …"; not
  heard on a device. Revisit if Phase 5 device step 5P-5 still reports a second stop after 5B.
  The hold's re-apply after a start that did not go live is one pass: when it fails and no
  foreground repair was stopped, nothing retries it until the next transition, return or Sync (a
  file shows its title, paused where it stopped, so Play and Sync bring it back); a release whose
  request fails holds the re-apply until the room's
  share view turns idle (the lease's expiry); and a foreground repair or Sync that applies the
  checkpoint while the re-apply waits for the idle view does not spend it, so the checkpoint is
  re-applied once more then. The settlement when a share replaces the playback leaves a catch-up
  still in flight at that moment (for example one waiting for its release instant when the room
  commits the share live) as it is; if it then settles unapplied, the share's end leaves its
  revision to the next heartbeat as before. A revision this device first learns after the press
  is not settled, so after the share the next heartbeat still plays a file on this device alone,
  as on `eae02e897`. Not heard on a device. The S3 sibling found on 2026-11-18 (a
  reconciliation pass's catch-up of a COMMIT this device missed, still preparing at the press,
  going stale on the hold and dropping the capture) is closed by the press's catch-up cancel
  above. Left as before the hold, also not heard on a device: a catch-up the room heartbeat or a
  COMMIT frame started before the press that prepares only after it (queued behind another
  COMMIT, or preparing again inside its own flight after a failed preparation or release) still
  starts a load epoch after the read and drops the capture, as on `eae02e897`; and a catch-up the
  hold refuses with nothing owed (a press during a heartbeat's clock wait, or after such a
  catch-up failed) waits for the next heartbeat, return or Sync once the hold ends, unless a share
  in the room went live meanwhile, which settles it as replaced.
- **Anchor tests:**
  - Supersession: `src/pro-room/__tests__/runtime-server-playback.test.ts` "joins an in-flight
    YouTube visibility pass instead of starting a second rendezvous";
    `src/pro-room/__tests__/runtime-local-share-hold.test.ts` (real capture start, bridge,
    service, runtime and controller; an endpoint fake that starts a load epoch where `playTrack`
    and the PRO endpoint cancel do) "R1: the post-share restore of a paused (and playing) YouTube
    checkpoint, still preparing at the press, neither swallows the share nor prepares again", "B:
    a press during the foreground repair preparation in a playing room cancels it in the press
    turn, and no retry prepares it again", "I3: the recovery that the post-share restore (a hide
    and show, a manual Sync) started is cancelled in the press turn and does not prepare again",
    "I3: a room heartbeat that joins it before the press (comes while the share window is open)
    starts no recovery until the start settles", "S3: the catch-up of a missed newer COMMIT that a
    hide and show (a manual Sync) started, still preparing (waiting for its release) at the press,
    is cancelled in the press turn and the share starts", "S3: a room heartbeat that joins it
    before the press (comes while the share window is open) starts no catch-up until the start
    settles", "S3: a COMMIT frame of the caught-up revision that arrives before (after) the press
    starts no catch-up of it, and the share starts", "S3: a COMMIT frame of the caught-up revision
    that arrived before the press is applied once when the share window is cancelled", the guard
    "S3: a room heartbeat's own catch-up, still preparing at the press, goes on and the share
    starts", "re-applies nothing after a newer server choice made after the press,
    which still discards the capture" and "S3: a COMMIT of a newer revision that arrives after the
    press still discards the capture, and nothing re-applies";
    `src/pro-room/__tests__/playback-authority-hooks.test.ts` "the participant-local preparation
    cancel" (nothing in flight, a server PREPARE and a COMMIT catch-up's recovery left alone, a
    rendezvous taken while it prepares or waits for its release, the applied checkpoint's recovery
    taken and still owed); `src/audio/__tests__/system-capture-stop.test.ts` "the press and the PRO
    checkpoint re-apply hold" (in the press turn, before the lease attempt and the load-epoch read;
    nothing for a Standard press or a refused PRO press).
  - Drift of a running file: `src/pro-room/__tests__/playback-file-drift.test.ts` (corrected once
    in either direction, the cooldown, an unconfirmed drift, and everything it leaves alone);
    `src/player/__tests__/transport-manual-start.test.ts` "the running position of a PRO file".
  - User pause/stop: `system-audio-service.test.ts` "does not revive an old explicit stop after a
    newer share generation is observed". A start that ends after its own STOP:
    `system-capture-stop.test.ts` "a PRO start that stopped a playing file" and
    `runtime-local-share-hold.test.ts` "brings this device back to the playing file (youtube) its
    own STOP ended when the publication fails (a Stop while it publishes) …".
  - Teardown: `runtime-local-share-hold.test.ts` "teardown: a room left while the start is pending
    re-applies nothing when it settles".
  - Visibility: `runtime-server-playback.test.ts` "does not re-apply a YouTube checkpoint the
    visibility pass already re-applied"; `system-audio-service.test.ts` "holds restoration retries
    while hidden and resumes them when shown, without a cap"; `runtime-local-share-hold.test.ts`
    "A: a press after a hide and show, before the foreground repair prepares, …", "A: a manual
    Sync …" and "A: a background-return Sync of a playing file …", "C: with a shared tab, the
    foreground repair queued behind the post-share restore prepares nothing after the press and
    keeps the presence heartbeat", the three "D: … prepares nothing, keeps the share and keeps the
    presence heartbeat" rows, "restores the checkpoint once when the share ends: the hold ends with
    the share", and the four re-apply rows after a cancelled share window (the paused checkpoint
    the press replaced; the playing checkpoint a stopped foreground repair was for; the recovered
    checkpoint of a cancelled PREPARE; the newer checkpoint a cancelled catch-up was for), each
    once.
  - Browser: `e2e/system-audio-controls.test.ts` "a PRO share pressed again while the paused video
    it replaced comes back" (the share before it ended from the browser bar, or from Stop
    Sharing).
  - Cross-owner: `src/pro-room/__tests__/runtime-system-audio-join.test.ts` "F3, fixed in
    5B-C4-13: a share that ends while hidden, with a failed first restore, re-arms the YouTube
    renderer once when shown" (the C4-0 F3 baseline of #454, flipped) and "5B-C4-13: a post-share
    restore still running when the page is shown, which applies after the show, reconciles that
    return"; guards in the same file: a restore that applies while the page is hidden leaves the
    repair to the show, a restore that began before a hide and show does not reconcile the newer
    return, a later hide and show repairs again, and a file item, whose restore completes without
    applying, is still repaired by the background-return Sync. The service's share view:
    `runtime-local-share-hold.test.ts` "I1: after a lost lease race, re-applies the playing
    checkpoint the press stopped once the other share ends without going live", "I1: after a lost
    lease race, a share that goes live leaves the re-apply to its end, once" (the listener restore)
    and "I1: Stop while the share still prepares, after the press took over the paused (playing)
    post-share restore, re-applies it once the room answers the release", "I2-2: Stop after the
    room committed the share live, before the start settled, after the press took over the paused
    (playing) post-share restore, re-applies it once" and the guard "a publication that fails after
    the room committed the share live, after the press took over the playing post-share restore,
    re-arms the video once".
  - Share replacement (the share's end, as on `eae02e897`): `runtime-local-share-hold.test.ts`
    "I2-1: a share that goes live over the catch-up of a missed playing file that a hide and show
    (a manual Sync) started leaves the file stopped when it ends", "I2-1: a share that goes live
    over the recovery of the applied playing file that a manual Sync (the post-share restore)
    started leaves the file stopped when it ends", "I2-1: Stop after the room committed the share
    live over the catch-up of a missed playing file, before the start settled, leaves the file
    stopped", "I2-1: after a lost lease race over the catch-up of a missed playing file, a share
    the other device takes live leaves the file stopped when it ends" (and "… takes live and ends
    while the share window is open leaves the file stopped"), "I2-1: a publication that fails after
    the room committed the share live over the catch-up of a missed playing file leaves the file
    stopped", "I3-1: a share that goes live over the catch-up of a missed playing file that a hide
    and show (a manual Sync) started through the recovery a cancelled newer PREPARE owes leaves the
    file stopped when it ends", "I3-2: a share that goes live over the catch-up of a missed playing
    video gives the sync report that revision as the room checkpoint", and the guards "I2-1: a
    share that goes live over the catch-up of a missed playing video re-arms the video once when it
    ends", "I3-1: a share that goes live over the catch-up of a missed playing video through the
    recovery a cancelled newer PREPARE owes re-arms the video once when it ends" and "S3: a share
    that goes live over a catch-up that joined a server PREPARE this device prepares re-arms the
    video once when it ends"; `playback-authority-hooks.test.ts` "the checkpoint a share replaced"
    (the catch-up the press cancelled is recorded as committed without the endpoint and re-armed
    from, the recovery owed after a cancelled PREPARE is spent, the catch-up the press cancelled of
    a missed revision whose recovery a cancelled newer PREPARE at its base owes is recorded as that
    recovery would, and nothing is recorded while a preparation owns the endpoint, for an older
    revision or once a newer authority was seen whose cancel owes a later revision's recovery).
- **Status:** `owner-in-place`. Exception RO-41 was deleted with C4-13 (Phase 5 train 5B).

### RO-22 Waiting service worker activation

- **Resource:** `registration.waiting`, its activation (`SKIP_WAITING`, then `controllerchange`)
  and the navigation that follows.
- **Current owners/flows:** the update machine in `src/sw-register.ts`. Since Phase 3 C6-9 it
  keeps one typed `activationState` (`passive`, `prompting`, `awaiting-local-controller`, or
  `reload-scheduled` holding a local identity token for the reload it asked the navigation owner
  for, since the owner returns no handle, so only that reload's own recovery releases it; the
  module reload latch `_swReloading` is gone) and sends `SKIP_WAITING` through one sink,
  `activateWaitingWorker` (Apply, Apply to a replacement, the quiet cooldown and same-generation
  promotions, since C6-10 the logo port, and since App 9.0.854 the quiet promotion of the build
  the page already runs; Apply and the logo port write the next-document markers, and the quiet
  promotions write none). A prompt that still answers while that reload is
  pending (a lost lease, a failed dialog) leaves its phase inside the `reload-scheduled` state,
  which keeps the pre-C6-9 outcomes: a newly waiting worker is still taken up, and the page
  returns to that phase if the reload recovers. The recovery checks the reload's identity; with
  the navigation owner settling each attempt once (RO-23) a stale recovery cannot reach it today,
  so that check is defensive and pinned directly. Since Phase 3 C6-10 (owner decisions P3-8 A to
  P3-12 A, 2026-10-24):
  - An Apply shows the reset screen at once (`applyWaitingWorker`): the machine goes to
    `reload-scheduled` with the send, and the reload waits for the controller change in the
    navigation owner's prepare step, so a worker the old one holds back (a font still downloading
    on a slow network) no longer leaves the page looking as if nothing was pressed. At the end of
    `NAVIGATION_PREPARE_TIMEOUT_MS` it leaves without the change and unconfirmed, and the next
    document absorbs the late activation. If that navigation does not commit, the page is passive
    again and a later activation asks a room once more. `awaiting-local-controller` remains for an
    Apply answered while another navigation holds the page.
  - The logo reset asks the machine through a port instead of promoting on its own. The lazy
    `src/core/sw-hard-reset.ts` (the logo's prepare step, `src/ui/player-controls.ts`) dispatches
    `HARD_RESET_CLAIM_EVENT` on the page's service-worker container and the machine answers
    synchronously: `promoted` (it applies the waiting update without asking, Later lasting for
    that page only, through its sink, records the request like an Apply and withdraws a prompt
    shown or queued), `apply-in-flight` (an Apply already sent `SKIP_WAITING`: the hard reset waits
    for that activation until the prepare window closes and sends nothing), `none` (no waiting
    worker, or the page's loads are not quiet: the logo goes home at once and the next page
    offers the update) or `unavailable` (no machine yet: before the window load event or after a
    failed registration, on a quiet page). The request carries whether the page's loads are
    quiet: the hard reset measures it with a copy of the machine's quiet window, leaving out its
    own chunk, whose load for the tap does not count as the page loading (found by the 2026-10-24
    real-browser check: without it the logo never promoted); the machine decides with that
    reading. The measurement moved into the lazy chunk in Phase 3 R2 to keep the eager bundle
    under the 5% reserve line; a request without the reading counts as a page still loading.
    The hard reset then waits for the new controller and
    leaves "Update applied" for the next document only when it saw one (P3-11 A). The port is an
    event rather than an import: a static import of `sw-register.ts` from the logo or the lazy
    chunk reorders the eager bundle (+0.7 KB gzip measured either way).
  - The hard reset's own promotion stays in `sw-hard-reset.ts` (`promoteWithoutTheUpdateMachine`,
    P3-12 A): permanently the only path without a machine, and TEMPORARILY also after the
    machine's own promotion timed out; that use goes in a later Phase 3 release after two clean
    production update cycles.
  - A controller change that arrives while a navigation holds the page (the logo's own
    activation, or any other navigation) is decided only if that navigation releases the page in
    this document: no update dialog under the reset screen and no second reload request; a room
    is asked once, a page outside a room makes its aligned reload, and an Apply in flight makes
    its reload then (P3-8 A). The machine reads `isSessionResetPending` and subscribes to
    `onNavigationPendingChange` of the navigation owner (RO-23) for this, and writes the
    controller-confirmed markers when it puts the decision off, as the aligned reload did when it
    queued.
  - The quiet promotions (cooldown, same generation, and since App 9.0.854 the build the page
    already runs) send once the page's loads are quiet, as the startup prompt does (P3-9 A).
  - A new document absorbs a late activation when the next-document markers still hold a request
    from an earlier document of this tab that it did not see land (Apply or the logo; no age
    limit) and the activated generation equals the build's `__MXQR_BUILD_CACHE_VERSION__`: no
    reload, no dialog, no toast, a prompt for it withdrawn (P3-10 A, reproduced first by the C6-9
    stalled-Apply case). A document running older code (a cache fallback) still reloads, and a
    document with no such request treats the activation as before. Since App 9.0.854 the same
    absorb also takes this document's own quiet promotion of its build (below), and it writes the
    controller-confirmed markers only while this tab holds a request it has not seen land.

  Since forced update Inc 5 (train 9.0.14):
  - A refusal below the App build floor (RO-50) is a requester. The PRO entry
    (`src/pro-room/setup-flow.ts`) and, from Inc 6, the Standard signaling transport ask through
    the forced-update port in `src/core/app-build.ts` (`requestForcedAppUpdate`,
    `isForcedAppUpdatePending`, `subscribeForcedAppUpdatePresentation`; the transport uses
    `requestForcedAppUpdateFor`, which keeps a true answer with the refusal's error, and setup's
    error handlers ask `isHandledByForcedAppUpdate` before any generic text); only
    `sw-register.ts` installs its handler, so no caller imports the machine. The latch (the
    highest floor learned, the first room code named, whether a refused session was in a room
    (a host with an open room, a guest whose room channel opened), and what is on screen:
    nothing, the forced dialog, or its update reload) lives in `registerServiceWorker` scope.
    The handler is installed before the support checks, so a page with no machine (no
    service-worker support, an insecure context, before the window load event, a failed
    registration) still shows the forced dialog without a worker and reloads on Apply; the machine
    takes over the steps that depend on it after registration and keeps the latch (with nothing
    waiting it then runs one update check).
  - The forced entry: a floor this build meets, or the loop guard, answers false, and the caller
    shows its ordinary error. Otherwise it latches and answers true; runs `reg.update()` once each
    time the latched floor rises (not while a worker installs or waits, an update reload is on its
    way, or another tab's newer worker already controls the page; the hourly check lease is
    neither claimed nor written); shows nothing while an update reload is on its way (a reload
    that recovers presents it again, and a tap is still needed); waits while a navigation holds
    the page (P3-8 A applied to it: presented once if the page is released in this document,
    never if the navigation commits; the answer is true while nothing is pending yet, so a
    refused caller hides its generic text by the answer it got, not by the pending query: the
    Standard refusal's error carries it to setup through `requestForcedAppUpdateFor`); and
    otherwise takes the screen. Taking the screen
    withdraws the machine's dialogs with Later, `openPrompt` and the activated-elsewhere offer's
    own slot `openActivatedOffer` (the logo and the P3-10 absorb still withdraw only
    `openPrompt`), tells the port's presentation subscribers (RO-51), and shows the update dialog
    without Later and with `closeOnBack: false`, so Back keeps it (the 8.11.9 Back rule does not
    apply). A refusal of an entry that was never admitted gets the apply message.
  - With a controller and a waiting worker the forced dialog runs inside `handleWaitingWorker`
    past the handled-worker and phase checks, the quiet promotions, Later, the startup wait and
    the prompt lease, and its Apply takes the existing Apply and replacement branches. The forced
    dialog without a worker hands a worker that installed while it was up to that same Apply
    branch at the tap, makes the aligned reload when another tab's newer worker already controls
    the page, and otherwise records the request, calls `reg.update()` and reloads before any
    controller change (navigation is network-first, so the reload loads the newest App). Apply
    returns to the latched room code's `/CODE` when a refusal named one, else by today's rule.
    Every ordinary offer returns silently after each of its waits once the forced entry latched,
    without touching the phase, the dismissed sets or the presentation-failure record. A dialog
    fallback clears what is on screen; the next request presents again. The activated-elsewhere
    offer opens nothing while the latch is set.
  - The loop guard is the next-document key `FORCED_UPDATE_APPLY_KEY` (`"<build>:<floor>"`,
    written on Apply before any activation or reload): a request is declined when the stored
    build equals this build and the stored floor is not lower, so a tab gets one forced Apply per
    build and floor; the stored floor never moves down. It guards the documents after a forced
    Apply, not the one that made it: once a document has put the forced dialog on screen, or has
    a latch under an update reload, a further request there answers true (its floor still
    latches), including during and after that document's own Apply.
  - A new document also promotes quietly, through `activateWhenQuiet`, a waiting worker of the
    generation it would absorb (P3-10 A extended from a late activation to a late install): the
    generation this tab asked for and already runs is not offered again after the 30 s cooldown.
    A document without its own request still asks, unless (since App 9.0.854) the worker is of
    the build it runs and sees no other window of the origin (below).
  - The absorb's fallback within the cooldown: a document opened by a reload within 30 s of such
    a request, with no controller-confirmed marker and no waiting worker handled by itself,
    finishes the update with the aligned reload and no dialog when a generation it does not
    absorb takes control (another tab applied a newer release, say). Its writers today are an
    Apply whose page the user reloaded before the controller change and the forced Apply without
    a waiting worker, which reloads a Standard host in place; without the fallback that host,
    back in its room, would be asked once more with the activated-elsewhere dialog. Until
    old-version removal train 2 (A-6, wording only) the code described it as the v267 transition.

  Since forced update Inc 7 (train 9.0.14, owner decision 2026-10-25 ~22:00: check the minimum
  build at start and on every return from the background):
  - The start and resume floor check is a second requester inside the machine
    (`sw-register.ts`, armed in `registerServiceWorker` scope before the support checks, so a
    page with no machine checks too). It reads `APP_BUILD_FLOOR_CLIENT_PATH` (the App Worker's
    effective floor, RO-50) at the window load moment the machine already registers at (one
    `atLoadMoment` for both) and on `visibilitychange` to visible, `pageshow` with `persisted`
    and `online`; nothing else triggers it (no timer: the hourly `sw-update-check` is not a
    trigger, owner question Q-B default No). It skips a page with no build (`APP_BUILD` 0), a
    hidden or offline page, a latch already on screen or under an update reload, an update
    reload on its way (`reload-scheduled`, `awaiting-local-controller`) and a page a navigation
    holds (the next document checks at its start). Its gate
    (`createAppBuildFloorCheckGate` in `sw-update-coordination.ts`) allows at most two read
    starts and one in flight per `APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS` window; a read a server
    answered (any status or body) or that hit its deadline is spent and ends the window, one the
    page abandoned (the `visibilitychange` to hidden aborts the read in flight) or that got no
    response is released and lets the next trigger read once more in that window. Below the
    floor it calls the forced entry with `{ admitted: true, returnCode: null }` (today's message
    and return rules wherever the page is) at once on a return and, at start, after the startup
    prompt's quiet wait (P3-9 A); the entry owns the loop guard, the latch, `reg.update()`, the
    navigation wait and the dialog. It holds no dialog, prompt, phase, reload or timer state; a
    failed or offline read shows nothing and is never retried by itself.

  Since App 9.0.852 (owner decision 2026-12-02: a page that stayed on screen after the floor rose
  offered the new worker with the ordinary dialog with Later, because it read the floor only at
  load and on returns):
  - The update offer is a third trigger of the same check (`floorForUpdateOffer` in
    `sw-register.ts`), not a second reader. In `handleWaitingWorker`'s ordinary path, after the
    quiet promotions, the Later and presentation-failure checks and the startup quiet wait, and
    before the prompt lease, it waits for the read in flight (no second read), else asks the
    check for a read under the check's own conditions and gate (the same claim and settle, the
    same abort on hide and the same `APP_BUILD_FLOOR_READ_TIMEOUT_MS` deadline, so still at most
    two starts and one spent read a window, no timer and no retry), else goes by the last floor
    a read gave in this page. The check keeps that floor as soon as a read lands, before its
    start wait, so a worker offered in that window (the startup race) goes by it. Below the
    floor the offer calls the forced entry with `{ admitted: true, returnCode: null }`; when that
    latches, the offer ends and the forced entry presents the worker through
    `forcedMachine.present`, so the dialog with Later is never shown first. A failed or
    timed-out read, a floor this build meets and a loop-guard refusal leave the ordinary offer
    as it was, at most one read deadline later. After waiting for a read the offer re-checks the
    latch, the controller, the worker and the prompt phase, as after its other waits. The latch
    and phase checks overlap on purpose: a forced entry that latches while this worker waits
    presents it through this machine, which sets the phase to `prompting`, so either check ends
    the stale offer; the latch check alone covers a latch whose presentation failed (the phase
    back to passive), and the offer checks the latch once more after it takes the lease. The only
    state added is the read's answer (shared by the offers that wait for it) and the last floor.
  - A page that is hidden or offline when its offer reaches the floor step starts no read for
    it, as on the check's other triggers (a hidden page's read can be suspended with it, and an
    offline page gets no answer), and since the owner's second decision of 2026-12-02 (about
    22:1x KST, given to B) the offer waits for the return: `floorForUpdateOffer` gives such a
    page no floor, so the offer (`settledFloor`) shows no dialog and takes no prompt lease while
    away, and on the next return trigger goes by the floor that return gives (the return's read,
    or the last floor when the gate refuses that read), with the offer's usual re-checks (the
    latch, the controller, the worker, the prompt phase, a replacement). Below the floor the
    forced dialog is then the first and only one; at or above it, or with no floor known, the
    ordinary dialog, and only then the prompt lease. This replaces the earlier choice (review of
    1694a2ea, R1) to offer such a page by the last floor while away, which showed the dialog
    with Later at the return until the return read replaced it. The cost the owner accepted: a
    tab that is hidden when the worker installs offers it only after it comes back, also at or
    above the floor, and a visible tab that wants the lease meanwhile gets it first.
  - A read the offer already waits for does not let the ordinary dialog through while the page
    is away when it settles, whatever it answered: one the page abandons on hide, or loses
    offline, gives no floor, and one that still answers after the page went offline only sets
    the last floor (since the review of cf372ecf; before, that floor let the dialog with Later
    and the lease through while offline). The offer waits the same way for the next return
    trigger, and then goes by the return's read, or by that floor when the gate refuses the
    return read. The three return triggers (`checkOnReturn`) read first and then let such offers
    go on: no listener, timer or read is added, and an offer resumed while the page is still
    away waits for the next one.
  - Not held back (older than App 9.0.852, left as it was in the review of cf372ecf): a page
    that is on screen at the floor step and leaves during the prompt election that follows (one
    Web Locks round trip, or the 50 ms election wait without them) still takes the lease and
    gets its dialog while away, as before. The hold applies to a page away at the floor step or
    when the read it waits for settles, and since App 9.0.854 to a page away when the quiet
    promotion of its own build declines (below).
  - The activated-elsewhere offer (`offerActivatedUpdate`, a room or the demo while another tab
    applies the worker) waits the same way for a read already in flight, and on a page away
    (hidden or offline) for its return (the return's read, else the last floor), and below the
    floor asks the forced entry instead of showing its dialog with Later. It starts no read: on
    a visible, online page with none in flight it shows its dialog as before (T17; whether it
    should read is an open owner question).
  - Not covered (open, for the owner): a page on screen that found the worker, and read the old
    floor, before a release raised the floor (Production Release raises it after the App deploy
    and its checks) shows the ordinary dialog correctly and never reads again until a return,
    a reload or a refusal.

  Since App 9.0.854 (owner decision 2026-12-03: an iPhone that last ran the app while 9.0.850 was
  live opened it with 9.0.853 live. The 9.0.850 worker serves the app document network-first within
  its 3 s deadline, so the page ran 9.0.853 under it, and the 9.0.853 worker installed and waited.
  The offer compared that worker with the active worker's generation, not with the page's own
  build, and showed the dialog with Later although activating it changed nothing for the page):
  - A third quiet promotion: the build the page already runs. In `handleWaitingWorker`'s ordinary
    offer, after the floor step and before the prompt lease (so after the quiet promotions, Later,
    the presentation-failure check, the startup quiet wait and the floor read, all unchanged), a
    waiting worker whose generation equals the page's `__MXQR_BUILD_CACHE_VERSION__` is taken
    without the dialog while it sees no other window of the origin. The machine asks the worker
    once at that point and, when it sees none, waits in `activateWhenQuiet` for quiet loads (P3-9
    A), asks again, and sends through the sink only while the worker still sees none and nothing
    else has decided: no forced latch, the same controller, `activationState` passive (no reload
    scheduled), no navigation holding the page (`isSessionResetPending`, RO-23) and the worker
    still this offer's. It sets `absorbGeneration` to the page's build right before the send, so
    the controller change goes through the P3-10 A absorb: no reload, no dialog, no toast, any
    prompt still open withdrawn, and the page aligned with its controller, which lets the old
    caches retire. The send records no request, and that absorb writes no marker: either write
    would start the 30 s cooldown (a recorded request also the late-install promotion of the next
    document), and both promote a worker without the window question.
  - The window question: `countOtherWindows` on the generation resolver
    (`sw-update-coordination.ts`) sends `MXQR_SW_WINDOWS_REQUEST` with a request id, as the
    generation question does, and waits for `MXQR_SW_WINDOWS_RESPONSE` within the same
    `WORKER_GENERATION_TIMEOUT_MS`; it is never cached, and an answer settles only a question of
    its own type. The worker (`browser/service-worker.ts`) answers with the number of window
    clients of `clients.matchAll({ type: 'window', includeUncontrolled: true })` other than the
    asking page (a waiting worker controls no client, so uncontrolled ones must be listed), or null
    when it has no window list, the list fails, or the asking page is not in it; it does not
    answer a source that is not a client or a request id that is not a string of at most 128
    characters. Every same-origin window counts: other app tabs, public pages, the sign-in popup
    and same-origin frames such as the screensaver iframe, controlled or not, also those running
    the same build. The generation question and its answer are unchanged.
  - Anything else leaves the offer as it was: another window, a null answer, no answer by the
    deadline (the dialog then comes at most that much later) or a condition that changed. The
    offer re-checks the latch, the controller, the worker and the phase, as after its other
    waits, then takes the prompt lease and shows the dialog with Later; a window that opens during
    the quiet wait is counted by the second question and gets that dialog then. A page that is
    away (hidden or offline) at that point, because it left during the questions or the quiet
    wait, is held back as at the floor step (since the review of 71a56891, which found it took
    the lease and showed the dialog while away): it waits in `settledFloor` for the next return
    trigger, with no dialog and no prompt lease until then, and goes by the floor that return
    gives (the return's read, or the last floor when the gate refuses that read) after the same
    re-checks. Below that floor the forced dialog is the first and only one; at or above it, or
    with no floor known, the dialog with Later, and only then the lease. It asks no third
    question. A page that runs other code than the waiting worker, older (a cache fallback, the
    navigation deadline, offline) or newer (a worker left waiting by an earlier release), or has
    no known build never asks. Below the floor the floor step's forced entry takes the worker
    first, and a page away at the floor step is asked only after its return (9.0.852).
  - Accepted: a window that becomes a client after the second answer (a navigation still in
    flight, or one opened while the activation waits) is taken over as by an Apply in another
    tab, as before. A document that replaces this one before the activation lands handles that
    activation as another tab's (the aligned reload outside a room, the activated-elsewhere dialog
    in a room), because nothing was recorded. The logo before the send takes the worker as before;
    after it, the logo sends once more and waits for the same activation, which this page absorbs
    and confirms for the logo. Like the other quiet promotions it applies no new code to the page,
    so the 2026-10-17 rule ([Update dialog everywhere](update-dialog-everywhere-2026-10-17.md))
    still covers every update that does.

  `guard:navigation-sinks` counts the one literal in the sink and the one in the hard reset's own
  promotion, the three calls of the sink (Apply and Apply to a replacement in `applyWaitingWorker`,
  the quiet promotions in `activateWhenQuiet`, the logo port in `claimForHardReset`), and keeps
  `_swReloading` and `_swReloadAttempt` retired. Since App 9.0.854 the own-build promotion
  sends through `activateWhenQuiet` too, so the counts did not change. The cross-tab prompt
  lease stays in `src/sw-update-coordination.ts` and `src/sw-prompt-lock.ts`.

- **Target single owner:** the `sw-register.ts` update machine with one activation sink; the hard
  reset is a client of its port and keeps its own promotion only where there is no machine (and,
  until two clean production update cycles, after a machine timeout).
- **Allowed requesters:** the update dialog (Apply, Later), the logo hard reset through the port,
  other tabs through the prompt lease, and refusals below the App build floor through the
  forced-update port in `src/core/app-build.ts` (the PRO entry from forced update Inc 5, the
  Standard signaling transport from Inc 6), the machine's own start and resume floor check
  (Inc 7; since App 9.0.852 also run by its update offer), and since App 9.0.854 the machine's own
  quiet promotion of the build the page already runs, on the waiting worker's answer that it sees
  no other window.
- **Lifecycle operations:** `SKIP_WAITING`, `reg.update()` (also once each time the forced
  latch's floor rises), the reload, completion markers, the forced update's loop-guard key, and
  the start and resume check's floor read (started through its gate by its triggers and, since
  App 9.0.852, the update offer; aborted on hide); since App 9.0.854 also the window question to
  a waiting worker (at most two per offer, no retry).
- **Deadline owner:** the update machine (with the Chromium rule that `SKIP_WAITING` waits until
  page loads settle: the startup prompt, the quiet promotions and the logo port all follow it)
  and, for the logo reset, the navigation owner's prepare window. Since Phase 2 C6-8 the logo
  reset runs the chunk load and the activation wait as the navigation owner's prepare step,
  bounded by `NAVIGATION_PREPARE_TIMEOUT_MS` (2.5 s, which `navigation-contract.test.ts` keeps at
  least 1 s above the hard reset's 1.5 s `ACTIVATION_TIMEOUT_MS`), and navigates home after it
  either way; the 5 s commit timeout starts only at that navigation (owner decision 2,
  2026-10-23). Since C6-10 the prepare signal reaches the port's wait and the hard reset's own
  promotion: after it aborts nothing is promoted or awaited, and an Apply in flight is waited for
  until it aborts. The start and resume floor read has one deadline,
  `APP_BUILD_FLOOR_READ_TIMEOUT_MS`, and no retry: a failed read waits for the next trigger (in
  the next window when it was spent). Since App 9.0.852 the update offer waits for a read no
  longer than that deadline, which it does not copy: it waits for the read itself. Since App
  9.0.854 the window question waits at most the generation question's
  `WORKER_GENERATION_TIMEOUT_MS`, in the same resolver and with no timer of its own, and the
  own-build send waits for quiet loads like the other quiet promotions.
- **Timing-constant home:** `src/core/navigation-contract.ts` (the next-document markers
  `SW_UPDATE_KEY`, `SW_CONTROLLER_CONFIRMED_KEY`, `UPDATE_COMPLETION_KEY` and, since forced
  update Inc 5, `FORCED_UPDATE_APPLY_KEY`; the lazy
  `sw-update-completion.ts` keeps a copy of the last, pinned by
  `src/core/__tests__/sw-update-completion.test.ts`), `sw-update-coordination.ts`
  (`UPDATE_CHECK_INTERVAL_MS` and the page-side message types, since App 9.0.854 also
  `MXQR_SW_WINDOWS_REQUEST` and `MXQR_SW_WINDOWS_RESPONSE`, pinned against the worker's copies
  by `src/core/__tests__/sw-message-contract.test.ts` (the window pair by row M1); the private
  `WORKER_GENERATION_TIMEOUT_MS`, the deadline of the generation question and, since App 9.0.854,
  of the window question; since forced update Inc 7 also the start
  and resume check's `APP_BUILD_FLOOR_CHECK_MIN_INTERVAL_MS` and
  `APP_BUILD_FLOOR_READ_TIMEOUT_MS`, which `sw-register.ts` passes to the gate and the read), `sw-hard-reset.ts`
  (`ACTIVATION_TIMEOUT_MS`, lazy) and `sw-register.ts` (prompt and quiet-load timings, and
  `HARD_RESET_CLAIM_EVENT`; the lazy `sw-hard-reset.ts` keeps a copy, and `sw-register.test.ts`
  and `sw-hard-reset.test.ts` pin both to `src/core/__tests__/__helpers__/hard-reset-port.ts`).
  Since Phase 3 R2 the lazy `sw-hard-reset.ts` also keeps a copy of `STARTUP_PROMPT_QUIET_MS`
  for the claim's quiet reading: `sw-hard-reset.test.ts` "keeps the update machine's quiet
  window" pins both sources to the same helper, its quiet-reading rows pin the copy's behaviour,
  and `scripts/check-resource-ownership.mts` lists the pair as a triaged copy.
  Named in Phase 2 (C6-1).
- **Anchor tests:**
  - Supersession: `src/core/__tests__/sw-register.test.ts` "drops a stale waiting-worker
    continuation when a newer install replaces it".
  - User pause/stop: `sw-register.test.ts` "does not re-prompt a generation put off with Later in
    the same page".
  - Teardown: `src/core/__tests__/sw-hard-reset.test.ts` "fails open after a bounded wait when
    activation stalls", and its prepare-abort cases.
  - Visibility: `src/core/__tests__/sw-update-transitions.integration.test.ts` rows X3b (the
    document is made visible again after the update reload's pagehide) and X5 (a back-forward
    cache return of a pending update reload).
  - Every `SKIP_WAITING` send and the listed exits from `reload-scheduled`, with the navigations,
    dialogs and next-document markers each produces: the transition table in
    `sw-update-transitions.integration.test.ts` (on the real navigation owner). A fallback
    reload held behind the PRO claim fence and a throwing `/CODE` href sink have no row; they
    reach the machine through the same owner queue and recovery callback as rows X10a/X10b and
    X2 (by reading). The machine's
    state is private, so a row checks its resulting state only through a later step: rows X12b
    to X19 send the next event while the reload is still latched, X20 to X22 answer a prompt
    after the reload recovered under it, and S1b and S2b end with a probe. C6-9 kept every row's
    effects of main 08003954's `sw-register.ts`; a mutation check of C6-9's state (21 mutants,
    20 killed) left only the startup gate's read, which no reachable order can tell apart. Each
    row is labelled with what C6-9 and C6-10 kept or flipped; the C6-10 rows S5a to S5j cover
    the logo port (promotion, an Apply in flight, a prompt withdrawn, a page still loading, no
    machine, a navigation that does not commit) and S1c, X12 to X13b and X22 the quiet
    promotions. The R2 review added S5k (a quiet promotion leaves a worker the logo claimed
    alone), the scope of the P3-10 absorb (a document already on the new code with no request
    of its own still reloads or asks when another tab activates that generation) and the
    absorbing document's cache-status reply.
  - The port's answers: `sw-register.test.ts` "the logo hard reset port (C6-10)"; the hard
    reset's side: `sw-hard-reset.test.ts`.
  - The reload identity check: `sw-register.test.ts` "does not let a stale recovery release a
    successor reload attempt" hands the machine a stale recovery directly.
  - A stalled Apply: the transition test file's "Apply while the old worker still finishes a
    download" (its screen at once, the bounded wait, the way back) and "a stalled Apply and the
    document after it" cases, the latter first with the logo reset, recorded by C6-9 (three `SKIP_WAITING` sends and a second navigation) and
    flipped by C6-10 (one send, the late activation absorbed by a document that runs that
    generation's code; a cache-fallback document still reloads). Forced update Inc 5 flipped its
    "after the cooldown" case: the new document promotes the waiting worker quietly instead of
    asking again (the late-install rule).
  - The forced entry (forced update Inc 5): the transition test file's "forced update on the real
    navigation owner (train 9.0.14)" rows F1 to F27 (with F5b, F24, F24b and F24c): supersession
    (F4 and F4b, an ordinary prompt or offer mid-await yields; F24, the activated offer
    withdrawn; F21, a worker installed under the dialog without one), user pause/stop (F12, a
    generation put off with Later is forced anyway; F18, a fallback), teardown (F22 and F22b, a
    navigation holding the page; F8 and F17, an update reload in flight and its recovery; F8c
    and F17b, this document's own forced Apply in flight and recovered) and the loop guard (F5,
    F5b); `sw-register.test.ts` "the forced update without an update
    machine (train 9.0.14)" (F9); `src/core/__tests__/app-build.test.ts` (the build and the
    port); the PRO entry rows of `src/pro-room/__tests__/setup-flow.test.ts`, and in a real
    browser (local, not in CI) `e2e/pro-entry-app-update.test.ts` (a refused PRO invite and claim
    link: no Later, Escape and Back keep it, one Apply, then the loop guard).
  - The absorb's fallback within the cooldown: `sw-register.test.ts` "finishes an update reload
    that left before its controller change without asking again" and "does not treat a
    controller-confirmed reload as an unfinished update reload"; the transition test file's F2d
    (a host reloaded in place by a forced Apply without a worker gets the aligned reload, not the
    dialog, for another generation; added by old-version removal train 2 A-6, failing when the
    branch is disabled).
  - The start and resume floor check (forced update Inc 7): the read and the gate in
    `src/core/__tests__/sw-update-coordination.test.ts` (rows R1 to R5, G1 to G3);
    `sw-register.test.ts` "the start and resume floor check (forced update Inc 7)" (rows C1 to
    C18); the transition test file's "the start and resume floor check against the navigation
    owner (Inc 7)" and the RO-51 rows I5 to I7. Supersession: C8 and C17 (an ordinary prompt or
    the activated-elsewhere offer withdrawn), C9 and I3 (a forced dialog already open, an update
    reload on its way: a return reads nothing, a read that lands after it does nothing), C14 (a
    refusal during the start wait: one dialog). User pause/stop: C10 (the loop guard keeps a
    read silent). Teardown: I1 (a back-forward cache return in a room, visible first: one read
    starts before RO-23's bounded reload and its result waits under it), I2 and I4 (a read that
    lands while a navigation holds the page waits for it: nothing if it commits, the forced
    dialog once if it releases the page). Visibility: C2, C3, C4, C15 and C16 (hidden pages do
    not read, a return reads once per window, a hide abandons the read in flight). C18 pins the
    test default: a loaded, visible document with a build reads once at load and gets 0 (both
    harnesses install that answer, because the unit network guard rejects any other fetch). In
    the production candidate browser suite (CI), `e2e/forced-update-resume.test.ts`: a return
    reads once per window and shows the forced dialog below the floor (Escape and Back keep it),
    and a forced Apply on a controlled page reloads once into a guarded document.
  - A waiting worker in a real browser, also in that suite: `e2e/waiting-update.test.ts` (the
    dialog, Later, the dialog again after a reload, and Apply; the quiet promotion of the
    page's own build while it is the only window; one dialog with a second window open, again
    after the asking page is reloaded).
  - The update offer's floor read (App 9.0.852): the transition test file's "the floor read when
    the page finds a new version (App 9.0.852)" rows T1 to T17, and `sw-register.test.ts` C19
    and C20 (the forced dialog's options, and no dialog with Later asked for, on a page visible
    at the install or hidden then; C20 also no prompt lease written). Supersession: T4 (a read
    in flight is waited for, with no second read), T5 and T13 (the gate refuses after a spent
    read and the last floor decides: the start read's 786 during its start wait, an offer
    read's 785 within its minute, the load read's 785 on a return within its minute, and the
    load read's 786 on a return inside its start wait, which gives the forced dialog first,
    also for the activated-elsewhere offer in a room) and T6 (the startup race, with the start
    read landed or still in flight). User pause/stop: T7 (the loop guard leaves the ordinary
    dialog). Teardown: T3 (a failed read gives the ordinary dialog at once, one with no answer
    at its deadline) and T14 (a page that never returns: no dialog and no lease). Visibility:
    T9 and C20 (a page hidden or offline when the worker installs: no read, no dialog and no
    lease while away; the return read gives the forced dialog only), T12 (the same at or above
    the floor: the ordinary dialog after the return read) and T10 (a read the offer waits for,
    abandoned on hide or lost offline: nothing while away, the return read decides; or one that
    still answers 0 after the page went offline: nothing while offline, then the gate-refused
    return goes by that 0). The prompt lease: T2 (held while the ordinary dialog is open), T8 (a
    tab without it shows nothing at or above the floor, and the forced dialog below it), T12
    (written only after the return), T15 (a visible tab takes it while this tab is hidden: this
    tab writes none and shows nothing, also after its return) and the two T4 rows on a newer
    worker and a refusal during the read (the stale offer takes no lease). The offer waits for
    its own read: T1 with a read that lands 400 ms later. The activated-elsewhere offer: T11 (it
    waits for the read in flight, also through a hide, or a read that answers while offline),
    T16 (hidden or offline in a room when another tab applies: nothing while away, the return
    read decides forced or ordinary) and T17 (visible and online with no read in flight: no
    read, the ordinary dialog). T1 to T8 and C19 failed on main 49e8ad8b (App 9.0.851); T10 and
    T11 failed on 1694a2ea; T9 (rewritten: it had pinned the dialog with Later while away), T12
    to T16 and C20 failed on 5fa82c08; the T10 row whose read answers while offline failed on
    cf372ecf. The review of cf372ecf added the offline T11 and T16 rows, the T13 rows at 786,
    T17 and C20's lease check, which passed on it and fail under code mutations that the
    earlier rows let through (an away check for hidden pages only, ignoring the last floor on a
    return, dropping the activated offer's forced branch, a read started by that offer, an offer
    that ignores the return read).
  - The build the page already runs (App 9.0.854): the transition test file's "the build this
    page already runs (App 9.0.854, owner decision 2026-12-03)" rows Q1 to Q15d and the flipped
    F2c; `sw-register.test.ts` "a waiting worker of the build this page already runs (App
    9.0.854)" rows U1 to U4 (U1 also under that file's check that no toast or chat notice is
    sent); the worker's answer in `src/core/__tests__/service-worker-cache.test.ts` W1 to W4; the
    resolver in `sw-update-coordination.test.ts` K1 to K4; the message types in
    `sw-message-contract.test.ts` M1. Supersession: Q3b (a window that opens during the quiet
    wait), Q9 and Q9b (the logo before and after the send), Q11 (a forced latch during the wait),
    Q13 (a newer worker during the wait). User pause/stop: Q7 and Q7b (Later holds in its page;
    the next open, alone, takes it). Teardown: Q12 (a navigation holding the page: no send) and
    Q14 (a reload before the activation lands, the accepted limit). Visibility: Q10 (hidden when
    it installs: nothing until the return read), Q15 to Q15c (hidden or offline during the
    questions or the quiet wait when that path declines: no dialog and no lease while away; the
    return gives the dialog with Later by the last floor, or, with a return read above the
    build, the forced dialog and no lease written at all) and Q15d (alone while hidden: still
    the quiet send). On main 5d4b92f1 (App 9.0.853) F2c, Q1, Q2, Q3b, Q7b, Q8 (no answer), Q9,
    Q9b, Q10, Q11, Q13, Q14, U1, W1 to W3, K1 to K4 and M1 failed on behaviour or the missing
    protocol; Q3, Q7, Q8 (null), Q12 and U2 failed only because the page asked nothing (their
    effects match it); Q4, Q5, Q6, Q6b, Q6c, U3 and W4 pass before and after. Q15, Q15b and Q15c
    failed on 71a56891; Q15d, the Q4 row with newer code, U4 and the W1 to W3 checks that an
    answer activates and claims nothing passed on it. Code mutations these rows catch: no second
    question (Q3b), no first question (Q3, Q8, Q11), no navigation check (Q12), markers written
    by the quiet absorb (F2c, Q1, Q2, Q10), the step before the floor step (Q6b, Q6c, Q10) or
    before Later (Q7), the own-build check widened to a page at or above the waiting build (the
    newer-code Q4 row, U4), a worker that activates or claims on a 0 answer (W2), no away hold
    on the decline (Q15 to Q15c), the hold without its re-checks and forced entry (Q15c's lease
    record) and an away page declining the quiet path itself (Q15, Q15d). Dropping only the
    latch and controller re-check after the return is not caught, nor only the forced request:
    the worker and phase checks end the offer in the first case, and in the second the return
    read's own forced request latches first and the latch check ends it.
- **Status:** `duplicated` until the temporary timeout fallback goes. Phase 0d, Phase 3 (one
  activation owner, done in C6-9; the hard reset asks it, done in C6-10; the timeout fallback is
  removed in a later Phase 3 release after two clean production update cycles, which leaves the
  no-machine promotion as a recorded exception). See
  [Update dialog everywhere](update-dialog-everywhere-2026-10-17.md). Exception RO-43.

### RO-23 App-owned page navigation

- **Resource:** the page's own `location.reload`, `location.replace` and `location.href` writes.
- **Current owners/flows:** the session reset in `src/core/session-reset.ts` (first request wins,
  overlay, 5 s commit timeout; since Phase 2 C6-4 one `PageNavigationState` whose every exit goes
  through one exactly-once `settle()` with a typed outcome, `onSettled`, with `onRecovered` as its
  alias; since C6-5 also the one reload queue behind `scheduleDocumentReload`; since C6-6 the one
  page-transition dispatch, `initPageNavigation`, whose capture-phase pagehide, pageshow and
  visibility listeners run before the Back guard's resume whatever the init order, and which owns
  the single bounded reload of a document the back-forward cache returns, after calling
  `revealLiveShell` from `src/core/page-lifecycle.ts`; since C6-7 an unload-exemption claim held
  from the action's start until settle, from `claimUnloadExemption` in `page-lifecycle.ts`, which
  replaced the shared intentional-navigation flag: each writer, the owner and the same-tab Google
  login in `src/ui/account.ts` with its 10-minute bound, releases only its own claim, so a
  recovered reset no longer ends a pending login's exemption and a reload waiting behind the PRO
  claim fence no longer suppresses the leave prompt, owner decision 3, 2026-10-23). Its busy rule (owner decision 1, 2026-10-23): a reload asked
  for while another navigation holds the page, behind another reload, or behind a reload whose
  sink throws waits and runs if that navigation settles in this document, never after it
  commits; a waiting reload with the same message joins the one already waiting; a direct reset
  asked for while the page is held is refused (first wins); a back-forward cache return that makes
  its own bounded reload decides so before it settles anything, drops every reload still waiting,
  answers each dropped caller's `onRecovered` once (in a finally, the drop log and each callback
  isolated) once that reload holds the page or waits first in the queue behind a deferred PRO
  claim fence (a reload the visible return already started, or one a settled callback asks
  for, is not dropped and can run ahead of it; the page still reloads once when the first
  commits), and leaves the page's one reload to that bounded reload (owner decision 13,
  2026-10-23); a return that reloads nothing (outside a room with nothing pending, or a second
  return of the same document) drops nothing and settles only the attempt it returned with
  (`left`), so a reload waiting there, or one the visible return already started from the queue,
  runs once on every event order. `src/core/document-reload.ts` keeps
  only the PRO claim fence (claim phases, the claim the in-flight reload carries, a narrow port
  `isReloadFenced` / `beginFencedReload` / `setReloadFenceOpenHandler`; since C6-13 tests reset
  the owner and the fence with one `__resetPageNavigationForTests`). The update machine in
  `sw-register.ts` keeps its reload inside its own activation state since Phase 3 C6-9 (RO-22;
  the stacked `_swReloading` latch is gone) and, since C6-10, reads `isSessionResetPending` and
  subscribes to `onNavigationPendingChange` to put a controller change's decision off while a
  navigation holds the page (a reader, not a requester); `src/core/reload-recovery-latch.ts` keeps
  only its prompt single-flight, its repeated-recovery guard deleted in C6-13 because the owner
  reports a recovery at most once per attempt;
  `src/core/page-lifecycle.ts` keeps only `beforeunload`, the pagehide `leaveSession` and
  `revealLiveShell`. Since Phase 7 7A-1 the dispatch's pagehide listener also calls the one
  optional `onPageHide` callback `app.ts` passes to `initPageNavigation`, which keeps this page's
  audio recovery counts for the next page in the tab (`src/audio/output-recovery-counters.ts`, one
  `sessionStorage` key; it never navigates and adds no listener). The navigation intents in
  `src/core/navigation.ts` (Phase 2, C6-3) run on the reset: `navigateHome` (replace, or push for
  the setup-guest Back buttons) serves `src/pro-room/setup-flow.ts`, `src/ui/connect.ts` and
  `src/ui/setup-guest.ts`; `returnToRoomStart` (the /CODE return, which checks the room code once
  at its sink and optionally writes the reconnect marker) serves `sw-register.ts`,
  `src/ui/setup.ts`, `src/ui/connect.ts` and the lost-session dialog's Restart for a guest in
  `src/network/peer.ts` (2026-10-28), whose Restart for anyone else and Go back are its two
  `scheduleDocumentReload` requests. The same module keeps the Standard room a guest joined
  (`JOINED_ROOM_KEY`) for the Start screen a reload opens; both home intents forget it, and so do
  `leaveSession` on a confirmed leave and the setup and lost-session exits that reload.
  Connect requests a fresh admission only after
  the user chooses to rejoin an expired Standard room; observing expiry never navigates.
  `scheduleSessionReset` is still called directly from `app.ts` (the confirmed Back leave),
  `src/ui/player-controls.ts` (the logo reset) and `src/pro-room/runtime.ts` (terminal PRO
  recovery). Since C6-8 a request is a plain action or `{ prepare?(signal), navigate, isCurrent? }`:
  the owner runs the optional prepare step after the paint, bounded by
  `NAVIGATION_PREPARE_TIMEOUT_MS`, then the final navigation call, and starts the 5 s commit
  timeout only there (owner decision 2); the prepare signal aborts when that window closes or the
  attempt settles, and `isCurrent()` false at navigate settles the attempt as recovered. The logo
  reset's update hand-off is its prepare step; `runtime.ts` passes `isCurrent` instead of
  restoring the reset inside its action, and its last raw `location.replace` became
  `navigateToAppHome`. `restoreSessionReset` is no longer exported. Since App 9.0.48 the overlay
  (the page's own markup, furnished once) is the boot splash's wordmark and loader with its
  message for screen readers only (RO-55): it writes the next document's
  `BOOT_SPLASH_CONTINUITY_KEY` when it shows (that document's `bootstrap.js` reads it) and removes
  it when its own document stays, and it leaves rendering once its fade-out ends, on that
  transition's own `finished` (`retireOverlayAfterFade`, no timer or listener). Since App 9.0.49
  the owner starts the action only once the overlay's own fade-in has run, so the next page
  continues a whole screen (a fast reload had left at about 13% of the overlay's opacity): two
  frames after the show it reads what is left of that transition by the transition's own clock
  (`fadeInLeftMs`; it starts on the first frame the page renders, which WebKit measured about
  175 ms past the show) and sets one timer for it in place of the native fallback, which waits
  `RESET_PAINT_FALLBACK_MS` beyond the fade-in's length only when no frame comes. Since App
  9.0.832 a page that renders shows that whole fade-in even when its frames come late: before a
  first frame, a visible page waits for one up to `RESET_FIRST_FRAME_LIMIT_MS` (0.8 s, owner
  decision 2026-11-20) after the show, and only a page that cannot render frames (hidden, or no
  `requestAnimationFrame`) keeps the fallback from the show; the first frame moves the fallback
  to count from itself, and that fallback, like the second frame, reads what is left of the
  fade-in by its own clock, the later reading replacing the wait the earlier one set.
- **Target single owner:** one navigation owner in `src/core/session-reset.ts` with one state
  type, one queue and exactly-once settlement; `document-reload.ts` keeps only the PRO claim fence.
- **Allowed requesters:** the callers above, through the owner. `app.ts` wires the owner's
  back-forward cache recovery once (`initPageNavigation`: the role, the reload message, the log
  and, since Phase 7 7A-1, the `onPageHide` callback).
  `src/pro-room/claim-link-in-open-page.ts` asks for one reload when a PRO claim link is opened
  in the address bar of a page that already shows that room (only the fragment differs, so the
  browser keeps the document): it scrubs the address, asks first in a room, and hands the claim to
  the PRO claim fence, which carries it through the reload.
- **Lifecycle operations:** schedule a reset or reload, navigate, recover, restore.
- **Deadline owner:** `session-reset.ts`: the overlay's fade-in and `RESET_PAINT_FALLBACK_MS`
  beyond it for the paint (from the show without frames, from the first frame once one comes),
  `RESET_FIRST_FRAME_LIMIT_MS` for a visible page's first frame,
  `NAVIGATION_PREPARE_TIMEOUT_MS` (2.5 s) for a prepare step, then
  `NAVIGATION_COMMIT_TIMEOUT_MS` (5 s) from the final navigation call: `LEAVE_FALLBACK_MS`, the
  service worker's 3 s network wait for a page (`NAVIGATION_NETWORK_TIMEOUT_MS`) and 1 s to spare,
  pinned in `navigation-contract.test.ts` (2 s until a slow network showed the old page again).
- **Timing-constant home:** `src/core/navigation-contract.ts` (`NAVIGATION_COMMIT_TIMEOUT_MS`,
  `NAVIGATION_PREPARE_TIMEOUT_MS`, `RESET_PAINT_FALLBACK_MS`, `RESET_FIRST_FRAME_LIMIT_MS` and
  the next-document `sessionStorage` keys), a dependency-free module
  because `src/core/navigation.ts` imports the owner. The ordering it relies on is pinned in
  `src/core/__tests__/navigation-contract.test.ts` (Phase 2, C6-1). The fade-in's length lives
  in the overlay's `transition` in `style.css`; the owner reads it from the computed style
  (`resetFadeInMs`) and keeps no copy, and `navigation-contract.test.ts` reads it there to keep the
  no-frame wait (`RESET_PAINT_FALLBACK_MS` beyond it) under `RESET_FIRST_FRAME_LIMIT_MS`, and that
  limit under `LEAVE_FALLBACK_MS`.
- **Anchor tests:**
  - Supersession: `src/core/__tests__/session-reset.test.ts` "uses a native timeout fallback and
    accepts only the first reset request"; `src/core/__tests__/document-reload.test.ts` "does not
    let a stale guard release its successor".
  - Paint: `session-reset.test.ts` "starts the action only once the screen's fade-in has run, so
    the next page continues a whole screen", "waits out the fade-in in the timeout fallback
    too, and runs the action once", "times that wait by the fade-in's own clock, which a busy
    page starts only at its first frame", "starts the action at once when the fade-in has
    already run by the second frame", "waits for a first frame that comes after the fallback on
    a visible page, then for the whole fade-in", "finds the fade-in's end by its own clock when
    the second frame comes after the fallback", "leaves a visible page that renders no frame at
    the first-frame limit", "leaves a hidden page, which renders no frame, at the fallback",
    "counts the fallback from the first frame when no second frame follows it", "waits out a
    fade-in that started after the first frame when that frame's fallback fires first", "waits
    out the fade-in that a first frame just before the first-frame limit starts" and "waits from
    the second frame's reading when the fade-in started after the first frame's fallback read
    it"; `navigation-contract.test.ts` "waits longer for a visible page's first frame, still well
    inside the commit window"; `e2e/boot-splash.test.ts` "shows the splash's wordmark and
    loader without text, and the page it opens continues them" (once the page drew a frame after
    the show, it leaves no earlier than the fade-in's end by that transition's own clock, its
    start plus its length, and a leave after a frame but before the fade-in started fails; a
    page that drew no frame leaves no earlier than `RESET_FIRST_FRAME_LIMIT_MS` after the reset's
    stamp; and the fade-in as the engine runs it is 0.2 s of opacity to 1). The row prints a
    leave without a frame, and a leave before the fade-in's end, which fails, in its output.
  - User pause/stop: n/a.
  - Teardown: `session-reset.test.ts` "recovers a no-op navigation and accepts a later reset
    request".
  - Visibility: `session-reset.test.ts` "cancels a pre-action reset when the returned page only
    becomes visible"; "restores a committed reset when iOS only foregrounds the old document".
  - Busy rule: `src/core/__tests__/page-navigation-owner.integration.test.ts` "(a) ... waits
    behind the reset and runs once that reset recovers", "releases the failed reload and runs the
    reload queued behind it" and "lets a waiting request join one with the same message"; at a
    back-forward cache return, "(c) ... drops a reload still queued behind a committed reset" and
    "drops every reload still queued at a pageshow-first return", and where the return reloads
    nothing, "a pageshow-first return outside a room with a reload held by a deferred PRO claim
    fence", "runs a reload queued behind the bounded reload once on a second ... return" and
    "runs a reload queued behind the bounded reload once on a second visible-first return".
  - Unload-exemption claims: `page-navigation-owner.integration.test.ts` "(e) ... keeps an
    exemption another writer holds when an unrelated reset recovers" and "(d) ... asks to confirm
    an unload while the reload waits behind the fence"; `src/ui/__tests__/account.test.ts` "keeps
    a slow same-tab OAuth navigation recoverable beyond two seconds".
  - Prepare/navigate split: `session-reset.test.ts` "prepare/navigate requests (C6-8)" and
    `page-navigation-owner.integration.test.ts` "(f) ... navigates home at the prepare deadline
    when the chunk lands later, which then posts no SKIP_WAITING".
  - One page-transition dispatch: `page-navigation-owner.integration.test.ts` "with the
    guard-first init order, re-arms the Back guard in a room only on the second pageshow-only
    return" and `src/core/__tests__/page-lifecycle.test.ts` "page navigation owner — back-forward
    cache return (initPageNavigation)".
  - Sinks and requesters: `src/core/__tests__/navigation-sinks-guard.test.ts` (C6-14).
- **Status:** `duplicated`. Phase 0d (names), Phase 2 (unload-exemption claims, C6-7; the
  navigation owner and Back fallback in a train of its own; page transitions in one dispatch,
  C6-6). Since C6-14 `npm run guard:navigation-sinks` (`scripts/check-navigation-sinks.mts`, in
  CI) pins every `location` sink, `SKIP_WAITING` send and history traversal to its function, lists
  the requesters of `scheduleSessionReset` / `scheduleDocumentReload` and the
  `claimUnloadExemption` callers per file, allow-lists the locale navigation in
  `src/i18n/localized-app-document.ts` with its reason (owner decision 7, 2026-10-23), and keeps
  the retired names gone; `app.ts`'s Back home port moved to `navigateToAppHome`. The second
  machine left is the `sw-register.ts` reload latch (Phase 3). See
  [Page navigation ownership](page-navigation-ownership.md).

### RO-24 `inert` page lock

- **Resource:** `inert` (and the paired `aria-hidden`) on the body's direct children, and which
  surface is on top.
- **Current owners/flows:** since 9.0.1 one ledger, `setElementInertForOwner` in
  `src/core/inert-ownership.ts`, used by the modal stack (`src/ui/dom.ts`), mobile chat
  (`src/ui/chat.ts`) and the session reset (inert only). The modal stack no longer locks the reset
  overlay, so the reset surface stays on top of every window and a dialog that opens while a
  navigation is pending sits underneath, inert, with focus left on the surface (owner decision 4,
  2026-10-23, pinned in Phase 2 C6-11). Since C6-11 the reset also stays above a fullscreen
  player: while `fullscreenSurfaceHost()` in `src/ui/dom.ts` (the element in the browser's
  fullscreen top layer, the same container the modal portal uses) exists, the reset moves its
  overlay inside it and claims inert on every element beside the overlay's path instead of on the
  body children, follows fullscreen changes through `onFullscreenSurfaceHostChange`, and moves the
  overlay back when it settles; it never requests or exits fullscreen. The app shell wires both
  through `setSessionResetWindowLayer`. Element-local writers (`src/player/video.ts`, `src/ui/playlist-removal.ts`,
  `src/ui/setup-shared.ts` and others) lock their own subtrees and are out of scope. Since App
  9.0.852 `src/ui/reveal-panel.ts` is one of them: a closed downward reveal (a device or playlist
  track list) makes only its own content inert. `src/ui/tabs.ts` (`syncPlayPanelReach`, owner key
  `hidden-tab`, inert only) claims through the ledger for the Play panel, which YouTube mode keeps
  rendered behind another tab: the windows above may claim the same panel or its ancestors.
- **Target single owner:** unchanged.
- **Allowed requesters:** surfaces that cover the page, and the tab switch for the covered Play
  panel, each with its own owner key.
- **Lifecycle operations:** claim, release.
- **Deadline owner:** none; the reset's release handler re-derives the modal stack.
- **Timing-constant home:** n/a.
- **Anchor tests:**
  - Supersession: `src/core/__tests__/inert-ownership.test.ts` "holds inert until the last owner
    releases and restores the saved state".
  - User pause/stop: n/a.
  - Teardown: `session-reset.test.ts` "leaves the shell interactive after a dialog opened during an
    abandoned reset closes".
  - Visibility: `session-reset.test.ts` "restores a committed reset when Safari returns the old
    document via pageshow".
  - Top surface: `src/core/__tests__/page-navigation-owner.integration.test.ts` "(g) ... keeps the
    reset surface exposed and focused" and "keeps the reset surface on top of a fullscreen player,
    with the window underneath and inert".
- **Status:** `owner-in-place`. See [Competing recovery flows, 9.0.1](ownership-gap-fixes-2026-10-22.md).

### RO-25 Developer API authority fence row

- **Resource:** one `mxqr_developer_api_room_authority_fences` row per room incarnation.
- **Current owners/flows:** `revokeDeveloperApiKeysForAuthorityChange` in
  `cloudflare/app-worker.ts` is the one activator. Each caller passes a typed `AuthorityFenceWrite`
  (Phase 1, C7-11) whose `source` fixes the fence reason and the key-revocation audit identity: the
  transfer request and the transfer cron (RO-09) and the legacy duplicate-owner detach write
  `ownership_transfer_pending` with `expected: 'any'` (no compare-and-swap), and the
  account-deletion purge (`purgeProRoomAccountAuthority`) writes `owner_account_deleted` with a
  compare-and-swap on the digest it captured (or `null` for no row). The emitted SQL and bindings
  did not change (`?6 = 0` for `'any'`). `clearDeveloperApiAuthorityFence` clears by digest for
  the transfer only. The PRO room Durable Object decommission (`deleteDeveloperRoomData` in
  `cloudflare/pro-room-worker.ts`) deletes the row with the incarnation's keys and audit rows. The
  PRO room's `projectionAcked` gate arbitrates between deletion and transfer.
- **Target single owner:** the two fence functions with the typed fence-write policy, which is in
  place; the resource-ownership guard (CHECK 7) allows writes only in them and the decommission
  delete. Whether transfers also compare-and-swap is an open owner decision (D5 of the server-owner
  design); transfers keep writing without one until it is made.
- **Allowed requesters:** the transfer saga, legacy detach, the deletion purge, the decommission
  job.
- **Lifecycle operations:** activate, clear, delete.
- **Deadline owner:** the deletion job's minute-cron retry; none for the transfer writes.
- **Timing-constant home:** n/a. The fence-digest pattern is `FENCE_DIGEST_RE`
  (`/^[A-Za-z0-9_-]{43}$/`) in `app-worker.ts`, used by the account-deletion purge
  (`purgeProRoomAccountAuthority`), `revokeDeveloperApiKeysForAuthorityChange`,
  `clearDeveloperApiAuthorityFence` and the saga row parse (`normalizeOwnerTransferSagaRow`)
  (Phase 0d, C7-2). The D1 CHECK constraints spell the same shape in SQL;
  `owner-transfer-saga-states.test.ts` checks that every tracked SQL definition spells the same
  CHECK and that the pattern accepts exactly the digests the fence and saga rows store.
- **Anchor tests:**
  - Supersession: `app-worker-cors.test.ts` "acks each exact owner-removal projection and never
    replays a stale deletion over a new owner".
  - User pause/stop: n/a.
  - Teardown: missing (the decommission delete).
  - Visibility: n/a.
  - Legacy detach path: `app-worker-cors.test.ts` "detaches only the exact duplicate legacy owner
    and safely reconciles a signaling failure".
  - Every writer: `src/core/__tests__/developer-api-authority-fence-sqlite.test.ts` "Developer API
    authority fence writers (RO-25)" pins the SQL text and every bound value of each writer through
    its real caller (the purge with a compare-and-swap on `null` or the captured digest, the
    transfer request, the cron adoption and the legacy detach without one, and the transfer's
    clear). `owner-transfer-saga-convergence-sqlite.test.ts` "fence-write policy by caller" pins
    what the policies do when they meet.
- **Status:** `owner-in-place`. Phase 0d named the digest pattern once (C7-2). Phase 1 C7-11 typed
  the fence writes (`AuthorityFenceWrite`) and made the writer list exact in the resource-ownership
  guard (CHECK 7, seeded in `resource-ownership-guard.test.ts`), with no behaviour change; the
  "every writer" pins above passed before and after it
  ([report](app-worker-saga-fence-2026-10-23.md)). New work writes the fence only through the
  activator or the clearer. The compare-and-swap policy of transfer writes is the open owner
  decision above, not a second machine. See
  [Account authentication operations](../account-auth-operations.md) for every writer and the
  precedence (deletion suspends, a transfer reactivates).

### RO-26 Top-document fullscreen state

- **Resource:** `document.fullscreenElement` (and prefixed variants), with its request and exit.
- **Current owners/flows:** `exitFullscreenFor` in `src/core/fullscreen.ts` (moved from `src/ui/`
  in Phase 2, C8-I2) is the one bounded exit (C8-I8): it owns the change, error and pagehide
  listeners, promise and void-return handling, the native 1.5 s bound, observer isolation and
  error matching (only an error of the exit method's own type at the document or the exiting
  element settles it). It holds the one exit in flight for the document (C8-I9): an exit by
  either owner for the element already being exited joins it instead of issuing a second native
  exit, and an exit for another element settles the earlier attempt first. Only this module
  calls a native exit method (guard: "fullscreen exit"), and both owners leave through the door
  they entered: the standard exit while the standard element is set, otherwise the prefixed
  exit first (owner decision O3, 2026-10-23, C8-I13; the YouTube exit used to try the standard
  exit first). Its callers: the screensaver entry (`src/ui/screensaver-entry.ts`: entry lock,
  request generation and bound) and the YouTube exit (`src/player/video.ts`: ownership
  heuristic, fake-fullscreen teardown). Two request chains stay with their callers: the
  screensaver's (standard, then WebKit) and the YouTube toggle's in `src/ui/player-controls.ts`
  (standard then fake fullscreen, or WebKit with a 100 ms check then fake). While a
  screensaver-owned exit is in flight the toggle is `aria-disabled` (dimmed) and ignores taps,
  and it comes back when the exit settles, at most 1.5 s later (owner decision O2, C8-I13,
  through `getFullscreenExitOwner` and `onFullscreenExitChange`). `getFullscreenElement` is the
  one prefixed-element reader for all of them (C8-I5).
- **Target single owner:** `src/core/fullscreen.ts`: done for exits. Whether the two request
  chains should become one is a separate owner decision; until then callers keep their request
  policy.
- **Allowed requesters:** the screensaver, the YouTube toggle and mode exit, Back.
- **Lifecycle operations:** request, exit, settle.
- **Deadline owner:** `exitFullscreenFor` for every exit and the screensaver entry for its
  request, each a 1.5 s settlement, always on a native timer: leaving a room
  clears every managed timer (`leaveSession` in `src/network/peer.ts`), which stranded a silent
  WebKit screensaver request until Phase 2 (C8-I6, `screensaver.test.ts` "bounds a silent WebKit
  request on a native timer that leaving a room cannot clear").
- **Timing-constant home:** `FULLSCREEN_SETTLEMENT_MS` in `src/core/fullscreen.ts` (Phase 2,
  C8-I2), with the change and error event names and the WebKit document and target types;
  `src/core/__tests__/fullscreen.test.ts` pins both exit bounds to it.
- **Anchor tests:**
  - Supersession: `src/player/__tests__/video.test.ts` "does not exit an unrelated fullscreen
    element when YouTube mode ends".
  - User pause/stop: `src/ui/__tests__/screensaver.test.ts` "requests fullscreen immediately and
    exits only the state it acquired".
  - Teardown: `video.test.ts` "exits native fullscreen before parking the YouTube wrapper".
  - Visibility: `src/ui/__tests__/screensaver-entry-back.test.ts` "releases the pending surface on
    pagehide and ignores late completion".
  - Both callers: `src/core/__tests__/fullscreen.test.ts` "bounded fullscreen exit" runs the
    promise, change event, legacy WebKit event, pagehide, failed exit and error-matching cases for
    the screensaver and the YouTube player alike, and "one in-flight fullscreen exit shared by
    both owners" pins the join, including across a hidden page.
  - Hand-off: `src/ui/__tests__/fullscreen-handoff.test.ts` (the screensaver closes on a YouTube
    takeover before `fullscreenchange`): "is unavailable until the screensaver exit settles, then
    enters again", "comes back at the 1.5 s bound when the screensaver exit never reports" and "a
    YouTube mode exit during the screensaver exit joins it".
  - Exit rule: `fullscreen.test.ts` "the YouTube player exits through the same door".
- **Status:** `duplicated` for the request chains only (owner decision). Phase 2 finished the
  exit side: shared helper and constants (C8-I2), one prefixed reader (C8-I5), one bounded exit
  (C8-I8), one in-flight exit slot (C8-I9, which retired exception RO-38) and one exit rule with
  the toggle unavailable during a screensaver exit (C8-I13). See
  [Screensaver integration](screensaver-integration-2026-10-16.md).

### RO-27 Playlist rows and scroll position

- **Resource:** the `#playlist-ui` row DOM and the `.tab-body` scroll position.
- **Current owners/flows:** reorder (`src/ui/playlist-reorder.ts`: drag, keyboard, settling, FLIP,
  edge auto-scroll); removal (`src/ui/playlist-removal.ts` with
  `src/ui/playlist-selection-morph.ts`: selection, exit layer, glide, and the room the selection
  bar takes under the last track: a smooth scroll that brings the lowest selected track in sight
  out from under the arriving bar, held until a press that made the selection lets go, and one
  out of the room as the bar goes, which the bar's hide waits for; the removal starts either
  again after a render until the user takes the list body over, and swallows the click that the
  release of a press that started the mode may send onto the bar or the body); the selection-gesture
  auto-scroll (`src/ui/playlist-selection-gestures.ts`); follow and current-jump; the custom
  scrollbar drag and the jump from a press on the bar's empty part, which hold the scroller still
  from the press until it ends (RO-56), and the wheel its shown bar hands to the scroller while no
  press holds it (`src/ui/custom-scrollbar.ts`); the render's scroll restore, which puts the
  first track in sight back where it was (`src/ui/playlist-scroll-anchor.ts`) and stands back
  while a follow scroll runs. A render keeps the rows of an open track list and tells the reorder
  first (`beforeRender`): a touch probe ends with its row, a mouse or pen hold goes on by its
  row's ID. The three lazy controllers share `src/ui/playlist-motion.ts` (lazy; listed with the
  build's deferred modules) for the edge auto-scroll, the row easing and the reduced-motion check. `src/ui/playlist-view.ts`
  holds the interaction gate: `playlistInteraction()` derives one state from both controllers (the
  reorder is idle, in a gesture or settling a drop, and separately the selection is on or off,
  because an edit-mode long press drags while the selection stays), `interactionPolicy()` answers
  render deferral, follow blocking (while tracks are picked, and while the selection bar and its
  room leave, until the removal's `onSelectionEnd`), handle use and what a long press does, and
  `cancelQueueInteractions()` ends both and forgets a press that still waits for its controller's
  file.
- **Target single owner:** one interaction gate in `playlist-view.ts` with the shared lazy motion
  module `src/ui/playlist-motion.ts`; controllers keep their gesture-private state.
- **Allowed requesters:** the controllers above, through the gate; room, authority, session and
  playback-mode events cancel through `cancelQueueInteractions()` (since owner decision O5,
  2026-10-23, a switch to system audio ends a drag or drop settle as well as the selection).
  Single-controller exits stay with their controller: a tab change ends the selection, starting a
  selection ends a reorder hold, the move dialog ends the selection.
- **Lifecycle operations:** move rows, animate, scroll, defer or force a render, cancel.
- **Deadline owner:** each controller's settle and glide timing.
- **Timing-constant home:** `src/ui/playlist-motion.ts`: the edge auto-scroll zone, arming and
  speed (`edgeAutoScrollVelocity`), the move tolerance `PLAYLIST_MOVE_TOLERANCE_PX`, the row
  easing `PLAYLIST_ROW_EASING` (reorder FLIP and the deletion survivors' glide) and
  `prefersReducedMotion`. Triaged as separate contracts and named apart: the click suppression
  after a drop or hold (`CLICK_SUPPRESSION_MS`, 500 ms, `playlist-reorder.ts`) and after a range
  drag (`RANGE_DRAG_CLICK_SUPPRESSION_MS`, 400 ms, `playlist-selection-gestures.ts`); the survivors'
  glide (`GLIDE_MS`, 300 ms, `playlist-removal.ts`) and the selection pills' morph (`MORPH_MS`,
  320 ms, `playlist-selection-morph.ts`); the longest the removal keeps its own scroll into or out
  of the bar's room going across renders, and the faded bar waits for the scroll out
  (`ROOM_SCROLL_LIMIT_MS`, 600 ms from that scroll's start, `playlist-removal.ts`; the scroll itself
  is the browser's smooth scroll); the header crossfade's curve stays in
  `playlist-removal.ts`.
- **Anchor tests:**
  - Shared motion: `src/ui/__tests__/playlist-motion.test.ts` "takes the same steps toward each
    edge of the pane visible above the bottom nav" (reorder drag and check-column drag).
  - Supersession: `src/ui/__tests__/playlist-view.test.ts` "keeps an active PRO reorder mounted
    through revision-only context pulses" and "defers renders while an edit-mode drag runs
    instead of dropping it"; `src/ui/__tests__/playlist-removal.test.ts` "closes the room after a
    deletion as its survivors close up, through a render" and "picks its scroll up after a render,
    until the user takes the list over".
  - User pause/stop: `src/ui/__tests__/playlist-reorder.test.ts` "cancels an active drag on Escape
    without changing order"; `playlist-removal.test.ts` "makes room for a selection made under a
    held press only after it lets go", "keeps the rows still through the context menu event a long
    press sends on Android", "leaves the rows to a press the browser takes for scrolling", "never
    lets the release of the press that started the mode act on the bar" and "lets the room go at its
    limit when the list never leaves it".
  - The bar's room: `e2e/playlist-edit-mode.test.ts` "selecting the last track brings it up above
    the bar, and Cancel closes the room without a jump" and "Delete at the end of the room closes
    it as the survivors close up, without a jump" on a phone, and "on the scaled dashboard the last
    track rises above the bar and Cancel closes the room without a jump" at 1.2;
    `playlist-removal.test.ts` "takes the same room on the wide desktop that renders the body 1.5
    times larger", "keeps the room through a selection made while the bar leaves" and "tells its
    owner the selection ended only once the leaving bar and its room are gone";
    `playlist-view.test.ts` "stays blocked while the selection bar and its room leave and resumes
    once they are gone" (follow).
  - Teardown: `playlist-view.test.ts` "cancels a PRO deletion task on authority loss or
    room-incarnation replacement" and "cancels the drag and the selection together on ...".
  - Render: `playlist-view.test.ts` "stays where it is when tracks above it are removed or
    added", "keeps the rows of an open track list through a full render" and "goes on with a mouse
    hold when the list renders under it"; `playlist-selection-gestures.test.ts` "hears the rest of
    a two-finger pan on rows a render took out of the page".
  - Visibility: `playlist-reorder.test.ts` "preserves focus after hidden retires keyboard
    reorder" and "drops nothing once a resize takes the list off the screen, and keeps a drag it
    leaves shown", and `playlist-removal.test.ts` "does not resume playlist follow when the view
    hides before the release microtask".
  - System audio (O5): `playlist-view.test.ts` "cancels the drag and the selection together on a
    switch to system audio" and "cancels a handle drag outside edit mode on a switch to system
    audio".
  - Gate decisions: `playlist-view.test.ts` "stays blocked while tracks are picked and resumes its
    pending request once after" and "stays blocked through a reorder and its drop settle and
    resumes once after" (follow), "cancels a handle drag outside edit mode when the playlist
    changes under it" and "cancels an edit-mode long-press drag when the playlist changes under
    it" (a drag cannot trust changed rows; a settle keeps them), "keeps the number column for
    picking in edit mode: its handle starts no drag" and "picks a row from a title tap in edit mode
    instead of playing it".
  - Delete during a drop settle (owner decision O4, 2026-10-23: the settle finishes at once, then
    the deletion renders): `playlist-view.test.ts` "finishes a drop settle at once when Delete is
    tapped during it" for the Standard host, a Standard guest with ADMIN and a PRO media manager,
    and `e2e/playlist-edit-mode.test.ts` "Delete tapped while a dropped row settles deletes at
    once" (local only). The removal controller asks first through `onBeforeDelete`; a drag still
    in its gesture is left alone ("leaves a running drag alone when Delete is tapped and renders
    the deletion after its drop").
- **Status:** `owner-in-place`. Phase 2 moved the shared motion into `playlist-motion.ts` (C8-I3),
  gave the view one interaction gate (C8-I7) and applied owner decisions O4 (C8-I11) and O5, with
  the tests above. Known residual: a Standard guest with ADMIN who taps Delete before the host has
  answered its reorder request sees the order from before the drop until the host's snapshot
  arrives; before O4 the same happened only when the host answered after the ~474 ms settle.

### RO-28 Account session reads and refresh pulses

- **Resource:** the account session snapshot read from the cookie into `state.ts`, and the
  cross-tab refresh pulses (BroadcastChannel `mxqr-account-v1`, storage key
  `mxqr-account-refresh`).
- **Current owners/flows:** `src/account/session.ts` (generations, in-flight reads, recovery,
  login-result promises; sole snapshot writer; since C8-I10 the tab's single pulse receiver for
  window messages, storage events and BroadcastChannel, on one channel that also sends its
  mutation pulses, reading them through the one parser in `src/account/account-sync-protocol.ts`,
  C8-I4). `src/ui/account.ts` is a requester: its popup attempt and 250 ms close monitor ask the
  owner to read or reconcile, and it subscribes to login results (`subscribeAccountAuthResults`),
  which the receiver hands over before it reconciles. The UI filters them by its `accountClient`
  and keeps a once-per-result set that guards only its own toasts and popup settling. Other
  documents carry their own copies, pinned by the contract tests (owner decision O6): the producer
  in `browser/classic-runtime/account-complete.ts` and the third receiver in
  `browser/classic-runtime/events/event.ts`, which reads its campaign session once per pulse copy
  (no nonce dedupe; a known gap the tests pin) and sends the mutation pulse after its own nickname
  save. A shared promise per login nonce and a generation
  fence make the reads converge. Every pulse has carried an id since 8.3.30, so since the
  old-version removal train (survey OV-B08) all three receivers ignore a message without an id of
  8 to 160 characters, including the opaque token and the key removal of older tabs.
- **Target single owner:** reached in Phase 2: `src/account/session.ts` is the single pulse
  receiver (C8-I10) with the wire-contract module `src/account/account-sync-protocol.ts` (C8-I1)
  pinned against the classic runtimes by a contract test.
- **Allowed requesters:** the account UI (login-result subscription, popup attempt, opening the
  account window) and the popup monitor; focus, visibility and online triggers inside the owner. A
  request of this tab that the server answers as signed out (a room assertion, a PRO lease renewal,
  an account call) reports it through `noteAccountSessionRefused()`, and a room that names this
  member differently asks `recheckAccountSession()`; neither changes the snapshot itself. The
  owner's next read decides, and it alone emits `account:session-ended`.
- **Lifecycle operations:** read, refresh, recheck, reconcile a login, sign out, delete.
- **Deadline owner:** the session owner's recovery tail; the popup monitors.
- **Timing-constant home:** the wire contract `src/account/account-sync-protocol.ts`
  (`accountSync.channel`, `accountSync.storageKey`, the 8 to 160 character pulse token bounds and
  the mutation pulse) for the app (Phase 2, C8-I1). The completion page and the events page cannot
  import it and keep their own literals (owner decision O6, 2026-10-23), pinned by
  `src/account/__tests__/account-pulse-contract.test.ts` (the events page's copy of the id bounds
  by its BroadcastChannel acceptance rows, since OV-B08). `ACCOUNT_LOGIN_POPUP_POLL_MS`
  (`account.ts`) and a 250 ms copy in `event.ts` are separate popup monitors in separate documents.
- **Anchor tests:**
  - Supersession: `src/account/__tests__/session.test.ts` "reconciles the exact popup session and
    fences an older account read".
  - User pause/stop: `session.test.ts` "does not let later external refresh pulses starve an
    explicit Retry".
  - Teardown: `session.test.ts` "keeps the aggregate-write fence outside the public account
    profile and clears it on logout".
  - Visibility: `session.test.ts` "defers background recovery until the page becomes visible".
  - Cross-document: `src/account/__tests__/account-pulse-cross-document.test.ts` runs the app tab and the
    events document together over a same-origin BroadcastChannel fake, and
    `account-pulse-contract.test.ts` freezes the pulse wire format, channel names and storage keys
    (Phase 0c C8 harness); `account-sync-protocol.test.ts` pins the parser over both former
    validators.
  - Single receiver: `src/ui/__tests__/account-pulse-receivers.test.ts` (one channel and one
    listener per transport for the session and the UI together, the I10 cases (a) to (e), the
    popup-only context and the backgrounded-opener resume orders) and `session.test.ts` "the
    single account pulse receiver".
- **Status:** `owner-in-place`. Phase 2 removed the last independent machine in the app (C8-I1
  wire contract, C8-I4 one parser, C8-I10 single receiver, with the anchor tests above). New pulse
  handling extends `session.ts` or subscribes to it; the classic runtimes stay pinned copies.

### RO-29 PRO presence heartbeat timer slot

- **Resource:** the PRO runtime's `HEARTBEAT_TIMER` slot (`'pro-room-heartbeat'`) in
  `src/pro-room/runtime.ts`, and since the App 9.0.850 train (owner decision 2026-12-01) the two
  timers that feed it: the wait of the heartbeat that answers a realtime invalidation
  (`INVALIDATION_HEARTBEAT_TIMER`, `'pro-room-invalidation-heartbeat'`) and the slow
  control-channel rebuild after a spent recovery budget (`CONTROL_CHANNEL_REBUILD_TIMER`,
  `'pro-room-control-channel-rebuild'`).
- **Current owners/flows:** all in `runtime.ts`; `src/pro-room/heartbeat-single-flight.ts`
  single-flights the presence request itself.
  - The ordinary presence loop: when `runHeartbeat` settles, `scheduleHeartbeatLoop` arms the slot
    `HEARTBEAT_INTERVAL_MS` later, or, after one or two failed heartbeat requests in a row
    (`heartbeatFailureStreak`, counted once per request inside the single flight, so callers that
    joined one request count it once), after a random wait in the first or the second
    `HEARTBEAT_FAILURE_RETRY_WINDOWS_MS` window. A third failure in a row returns the loop to the
    interval and a success resets the count. Only a presence request that got no answer counts as
    failed: one that has its answer (`onAnswered`, passed through
    `ProRoomSessionController.heartbeat` before the snapshot commits) resets the count even when a
    channel rebuild after it fails, because the room renewed the presence. A terminal answer
    (`isTerminalSessionError`) keeps its handling (`recoverTerminalSession`) and arms no retry.
    Every heartbeat request carries its own `HEARTBEAT_REQUEST_TIMEOUT_MS` deadline.
  - A channel that stopped answering (2026-12-26, `src/pro-room/network-bridge.ts`): a socket can die
    with no close event, so when `CLOCK_UNANSWERED_LIMIT` (2) scheduled clock requests in a row got
    no frame from the server, the bridge gives the open socket up and reports it exactly as a close,
    about 60 to 90 s after the last frame. It sends nothing of its own (the request stays one every
    `CLOCK_REFRESH_MS`) and holds no recovery: what follows is the control-channel recovery below. A
    refresh more than `CLOCK_REFRESH_LATE_MS` late ran on a page that was frozen or asleep and
    judges none of the requests before it.
  - A failed upload: when the room has not answered for more than two intervals
    (`presenceAnsweredAtMs`; a locked phone stood still), the upload asks for one forced
    heartbeat before its failure counts. An expired presence then takes the existing re-entry,
    which holds the queue and goes on with its files. No timer and no second recovery.
  - The network's return: after a failed presence request, a window `online` event
    (`bindNetworkRefresh`) or a channel that the exhausted phase's rebuild opened sends one
    heartbeat at once (`renewPresenceAfterNetworkReturn`, through the single flight, so it joins a
    running request), except while a recovery holds the slot. The loop then starts over from it.
    It adds a request only after a failure.
  - Control-channel recovery (`runControlChannelRecovery`, phase `recovering`) holds the slot for
    its bounded attempts: the loop's re-arm and the visibility handler leave the slot alone while
    it runs, and it arms the loop itself when it succeeds. Each wait of
    `CONTROL_CHANNEL_RECOVERY_RETRY_MS` grows by a random 0 to
    `CONTROL_CHANNEL_RECOVERY_JITTER_RATIO`. When the budget is spent (phase `exhausted`) it still
    publishes exhaustion, then returns the slot to the ordinary loop and arms the rebuild timer
    instead of clearing the slot. The phase's first heartbeat waits a draw from the first
    `HEARTBEAT_FAILURE_RETRY_WINDOWS_MS` window, not the interval, when the failure count is above
    zero (the recovery's last presence request had no answer): the last accepted heartbeat can
    then be over 30 s old, and a network that returns without `online` must renew it before the
    45 s lapse. With a count of zero (only the channel failed) it waits the interval. The loop and
    its failure margin go on from that heartbeat, so a network that stays down gets this one early
    request and no more. While exhausted every heartbeat passes
    `rebuildControlChannel: false` through `ProRoomSessionController.heartbeat` into `#accept`, so
    it commits and applies its snapshot without a ticket, and the channel is rebuilt as its own
    step (`rebuildExhaustedControlChannel` through `refreshSignalingCredential`: one ticket and one
    socket for the accepted snapshot, no presence request) every
    `CONTROL_CHANNEL_REBUILD_INTERVAL_MS` with the same jitter, at once on window `online`
    (`bindNetworkRefresh`) and on a visible return. The exhaustion holds the transport recovery's
    one-shot (`markProRoomTransportExhausted` in `src/pro-room/transport-recovery.ts`), so the
    close of a failed rebuild's socket starts no new budget. A failed rebuild only waits for the
    next attempt and never closes the session: the session, its presence and its accepted snapshot
    stay. A channel that opens ends the phase and restores the accepted snapshot's playback once
    (`restoreAcceptedPlayback`, 2026-12-26: a heartbeat answered before it had no clock to start a
    running track with), and the explicit Reconnect
    (`restartProRoomTransportRecovery`) starts a full budget again and stops the rebuild timer.
  - Service maintenance: `runHeartbeat` and the wait between two re-entries publish whether the
    latest presence request was refused with `SERVICE_MAINTENANCE`
    (`network.proRoomMaintenance`, written only by `publishProRoomMaintenance` in
    `src/pro-room/transport-recovery.ts`). The first answer, a recovered channel and the end of the
    session take it back; a state that could not be read is not maintenance. It arms no timer. The
    header loader of `src/ui/connect.ts` shows it in place of the reconnecting text, and the window
    after a failed Reconnect names it instead of this device's connection.
  - A lapsed presence in a room (owner decision 2026-12-01): a terminal answer to a heartbeat or to
    a rebuild's ticket goes to `recoverTerminalSession`, in the exhausted phase too and also while
    the page is hidden. PRESENCE_EXPIRED there runs the in-room re-entry
    (`ProRoomSessionController.reenterAfterDetachedPresence`), which is an entry through `#open`.
    Once its presence entry committed, a ticket or socket that fails without a terminal answer only
    lost the channel (`keepsEntryAfterChannelFailure`, the runtime's `isTerminalSessionError`): the
    new presence and its snapshot stay, with no local clear, no fenced close and no reload, the
    bridge holds the room without a socket (`holdRoomWithoutChannel`), and the restarted room goes
    on in the exhausted phase (`continueWithoutControlChannel`: the heartbeat-only loop, the slow
    rebuild, the exhausted signaling state and the held one-shot). The fenced close exists so a
    presence cannot outlive its tab and block the next Start as active elsewhere; this runtime
    keeps heartbeating the kept presence. A terminal answer after the commit, or an abort, keeps
    the entry's handling: the fenced close where an entry committed, then the reload, or the
    notice that another tab took over. An account detach that the room answers with no snapshot
    (its presence is gone) is the same lapse and takes the same path (2026-12-26); the restarted
    lifecycle then reconciles the account again.
  - An entry of that re-entry that gets no answer, or one that says nothing about the session (no
    network, 408, 429, 5xx), is tried again with the room still open (2026-12-26,
    `waitForReentryRetry`, called back by the session controller as `retryEntry`). The wait holds
    the heartbeat slot, which the stopped loop left empty, for
    `CONTROL_CHANNEL_RECOVERY_RETRY_MS` with the recovery's jitter, whose last value then repeats
    (or for the answer's Retry-After, at most `CONTROL_CHANNEL_REBUILD_INTERVAL_MS`). It shows the
    reconnecting state, and the exhausted one after the budget; Reconnect, `online` and a visible
    return end the wait at once. Leaving the room aborts it. Every other answer (the session ended,
    the room is full or suspended, the App is too old, another tab has the room) ends the room as
    before; for a too old App the forced update window says why instead of a plain reload. All tries of one re-entry carry one `Idempotency-Key`, from which the PRO room Worker
    makes the presence incarnation, so a try whose answer was lost is not refused as active
    elsewhere.
  - The visibility handler clears and re-arms the slot (through the foreground repair's forced
    heartbeat, or the ordinary heartbeat when RO-21's hold stops that repair before its heartbeat
    ran, or when that repair waits behind a pass that still runs, such as a Sync whose file
    downloads: 2026-12-26), except while a recovery holds it; a visible return while exhausted also
    rebuilds at once.
  - A realtime invalidation (`pro-room-invalidated`, `pro-presence-snapshot`) no longer forces its
    heartbeat at once: `scheduleInvalidationHeartbeat` waits a random 0 to
    `INVALIDATION_HEARTBEAT_MAX_DELAY_MS`, a wait already running keeps its time, and a heartbeat
    request that starts first answers it (the single flight's operation clears the timer). The
    forced heartbeat's re-arm carries the offset into the loop, so the room's phones no longer
    heartbeat in step after each broadcast. Requests stay at one per broadcast or fewer, and a
    broadcast that races a running request still gets a fresh one after it.
- **Target single owner:** unchanged (`runtime.ts`).
- **Allowed requesters:** none outside `runtime.ts`. The session controller and the API client only
  carry the per-call options (`rebuildControlChannel`, `onAnswered`, the re-entry's
  `keepsEntryAfterChannelFailure`, `idempotencyKey` and `retryEntry`, and `timeoutMs` in place of
  `DEFAULT_CONTROL_REQUEST_TIMEOUT_MS` from `src/core/request-lifetime.ts`); the bridge's
  `holdRoomWithoutChannel` and the transport recovery's `markProRoomTransportExhausted` only set
  state that the runtime asks for.
- **Lifecycle operations:** set and clear the three timers, run a heartbeat, retry a failed
  heartbeat, renew the presence when the network answers again, delay an invalidation's heartbeat,
  begin, complete and exhaust control-channel recovery, rebuild the channel after exhaustion,
  continue without a channel after a kept re-entry, publish signaling exhaustion and recovery.
- **Deadline owner:** `runtime.ts`: each heartbeat request's `HEARTBEAT_REQUEST_TIMEOUT_MS`
  (longer than the App's 5 s wait for the PRO room Worker, shorter than the generic 15 s lifetime;
  passed down per call), the failure windows (each armed after the failed request settled, as is
  the exhausted phase's first heartbeat, so no retry overlaps a request's deadline), the recovery
  budget `SIGNALING_RECOVERY_MAX_ATTEMPTS`, and after it the rebuild timer. `stopLifecycle` and
  `startLifecycle` clear the three timers and reset the failure count and the recovery phase.
- **Timing-constant home:** `HEARTBEAT_INTERVAL_MS` (15 s), `HEARTBEAT_REQUEST_TIMEOUT_MS` (8 s),
  `HEARTBEAT_FAILURE_RETRY_WINDOWS_MS` (2 to 4 s, then 5 to 8 s; the first window also times the
  exhausted phase's first heartbeat after a failed presence request),
  `INVALIDATION_HEARTBEAT_MAX_DELAY_MS` (3 s), `CONTROL_CHANNEL_RECOVERY_RETRY_MS`,
  `CONTROL_CHANNEL_RECOVERY_JITTER_RATIO` (15 percent) and `CONTROL_CHANNEL_REBUILD_INTERVAL_MS`
  (60 s), all in `runtime.ts`, and the clock's `CLOCK_REFRESH_MS`, `CLOCK_UNANSWERED_LIMIT` and
  `CLOCK_REFRESH_LATE_MS` in `network-bridge.ts`. The same
  `[1_000, 2_000, 4_000, 8_000, 15_000]` is the Standard
  signaling reconnect schedule `SIGNALING_RECOVERY_BACKOFF_MS` in `src/network/signaling-health.ts`
  (Phase 4, C5-2; `src/network/peer.ts` reads it and `SIGNALING_RECOVERY_MAX_ATTEMPTS` is its
  length). Phase 4 kept the PRO copy separate and left the PRO runtime alone (owner decision,
  2026-10-24). The owner decision of 2026-12-01 (App 9.0.850 train) supersedes the second part for
  the flows above; it keeps the 15 s interval, the 45 s presence lapse of the PRO room Worker and
  the separate PRO copy, and adds requests only after a failure.
- **Anchor tests:**
  - Supersession: `src/pro-room/__tests__/heartbeat-single-flight.test.ts` "guarantees a fresh
    reconciliation after an epoch event races an old heartbeat";
    `src/pro-room/__tests__/runtime-heartbeat-resilience.test.ts` "still forces a fresh heartbeat
    after one that was already running" and "schedules no retry of a failure that belongs to a
    room this tab already left".
  - A channel that stopped answering: `src/pro-room/__tests__/network-bridge.test.ts` "gives up an
    open socket whose last two scheduled clock requests got no answer", "keeps an open socket while
    a … still arrives" and "does not judge a socket on a clock timer that ran late after the page was
    frozen".
  - User pause/stop: n/a. The explicit Reconnect: `runtime-heartbeat-resilience.test.ts` "restarts
    the full recovery budget on Reconnect and stops the slow rebuild".
  - Teardown: `heartbeat-single-flight.test.ts` "does not let a reset flight enqueue work into the
    next room lifecycle"; `runtime-heartbeat-resilience.test.ts` "stops the slow rebuild and the
    loop when the room is left", "drops the early first heartbeat of a spent budget when the room
    is left" and "drops a waiting invalidation heartbeat when the room is left".
  - Visibility: `src/pro-room/__tests__/runtime-local-share-hold.test.ts` row "C: … keeps the
    presence heartbeat" and the two hide-and-show "D: … keeps the presence heartbeat" rows (the slot
    armed again after RO-21's hold stops the foreground repair, 2026-11-18);
    `runtime-heartbeat-resilience.test.ts` "clears and re-arms the ordinary loop on a visible
    return", "keeps the presence on a visible return while a Sync still prepares its file", "keeps
    the slot a running recovery holds across a visible return" and "rebuilds the
    channel every 60 s, on online and on a visible return, until it is back".
  - The failure count and the network's return: `runtime-heartbeat-resilience.test.ts` "gives the
    first failure after the budget is spent its quick retries", "brings the first heartbeat after
    a spent budget forward only after a failed presence request" (none of the recovery's five
    presence requests answered, or the last two not: the first window; all five answered: the
    interval), "adds one early heartbeat after a spent budget, then keeps 15 s while the network
    stays down", "renews at once on online after a failed heartbeat instead of waiting for its
    retry", "sends no heartbeat on online while the last presence request had its answer", "renews
    a presence whose heartbeats failed as soon as the network returns, before it lapses" (a 16 s
    radio gap after a socket loss, against the room's 45 s lapse), "renews a presence whose
    recovery heartbeats failed when the network is back with no online event, before it lapses"
    (a budget spent at T+31 s after the last accepted heartbeat at T, the network back with no
    `online`, the presence renewed at T+34 s), "renews once a rebuilt channel shows the network
    is back while the last heartbeat failed" and "starts the track the room moved to as soon as the
    rebuilt channel is open"; `session-controller.test.ts` "tells the caller when
    the presence request has its answer, before a failed channel rebuild".
  - The session is never closed by a rebuild: `runtime-heartbeat-resilience.test.ts` "never closes
    or revokes the session when a background rebuild fails" and
    `src/pro-room/__tests__/session-controller.test.ts` "never closes or revokes the session when a
    channel rebuild fails after entry".
  - A lapsed presence's re-entry, hidden and visible: `runtime-heartbeat-resilience.test.ts` "keeps
    the new presence when a loop heartbeat hears the lapse and the socket then fails" and "keeps the
    new presence when the 60 s rebuild hears the lapse and the ticket then fails" (a hidden and a
    visible page row each: no fenced close, no reload, the heartbeat-only loop and the slow
    rebuild), "rebuilds the channel of the kept presence on the slow timer", "re-enters in place
    while hidden when the ticket and the socket work" and "keeps the entry handling when the ticket
    answers that the session ended"; `session-controller.test.ts` "PRO room re-entry after a lapsed
    presence" (a kept entry after a failed ticket or socket, and the entry's handling for a
    terminal answer, a caller that does not keep it, an abort and an entry that did not commit);
    `runtime-heartbeat-resilience.test.ts` "an in-room re-entry whose entry gets no answer" (the
    schedule, Reconnect, `online`, a visible return, the answers that end the room, and leaving);
    `src/pro-room/__tests__/runtime-account-lease.test.ts` "a committed detach whose presence is
    gone" (a logout and an account switch, the answers that end the room, and leaving);
    `src/pro-room/__tests__/pro-room-worker.test.ts` "gives a repeated entry the presence its lost
    answer made, and nobody else";
    `src/pro-room/__tests__/network-bridge.test.ts` "holds an accepted room with no socket until a
    ticket opens one (RO-29 kept re-entry)".
- **Status:** `owner-in-place`. Copy triage (Phase 0d): the Standard copy moved to its home in
  Phase 4 (C5-2); the PRO copy stays separate and the guard keeps the pair listed.

### RO-30 Back-button history entries

- **Resource:** this page's guard entries in browser history.
- **Current owners/flows:** the guard controller `src/core/back-button-guard.ts` (epoch, frame,
  leaving, suspended) and its helper `src/core/back-button-history.ts` (leave attempt with a 1 s
  fallback), wired in `app.ts`; each has a popstate listener. The controller is the owner per
  [Back closes the top window](back-closes-top-window-2026-10-17.md).
- **Target single owner:** unchanged (`back-button-guard.ts`).
- **Allowed requesters:** windows registered for Back, and an exit that leaves the room through
  the controller's `requestLeave()`, which opens the same leave confirmation an unused Back opens
  (2026-10-28: `app.ts` routes `ui:request-leave-session` there, sent by the demo tour of a guest
  who cannot end it on its visible exit, Finish tour, Escape and Back); the hard navigation home
  belongs to RO-23.
- **Lifecycle operations:** push or replace a guard, `history.back()`, leave attempt, suspend and
  resume.
- **Deadline owner:** `LEAVE_FALLBACK_MS` (1 s), which fires before the session reset's 5 s commit
  timeout (`src/core/__tests__/navigation-contract.test.ts`).
- **Timing-constant home:** `src/core/navigation-contract.ts` (Phase 2, C6-1).
- **Anchor tests:**
  - Supersession: `src/core/__tests__/back-button-guard.test.ts` "a newly starting surface cancels
    old frames and waits for the newer close".
  - User pause/stop: `back-button-guard.test.ts` "Back on the confirmation means Stay and the next
    Back can ask again".
  - Teardown: `back-button-guard.test.ts` "does not compete with an update or terminal reset".
  - Visibility: `back-button-guard.test.ts` "cancels a hidden document and resumes only while still
    needing a guard".
  - Re-arm after a recovered navigation: `page-navigation-owner.integration.test.ts` "(h) ... is
    absorbed, and the guard re-arms when the deadline recovers" and `back-button-guard.test.ts`
    "re-arms one guard when a navigation absorbed a Back and then settles".
  - Leave request: `back-button-guard.test.ts` "opens the unused-Back leave confirmation for an
    exit that leaves the room" and `page-navigation-owner.integration.test.ts` "(i) a leave
    request from an exit that leaves the room".
- **Status:** `owner-in-place`. Phase 2 C6-12 (owner decision 5, 2026-10-23, which reverses part
  of the 2026-10-17 Back decision): the guard subscribes `handleStateChange` to the navigation
  owner's `onNavigationPendingChange`, sent at the end of settle after the queue and the attempt's
  callbacks, so it re-arms once a navigation that absorbed a Back settles in this document; a
  confirmed leave keeps its own recovery wiring.

## Accepted exceptions

Each record below keeps a duplicate, drops a planned step or defers one, with its evidence. Where
behaviour risk remains it says whether a [known-accepted](../known-accepted.md) entry exists; a new
entry needs the owner's acceptance and is not implied by this registry.

### RO-31 Presence delivery does not re-arm the playback outbox

- **Parent:** RO-07. Plan step C7-5 dropped.
- **Exception:** a delivered presence snapshot does not make a backing-off playback head due at
  once.
- **Evidence:** a PREPARE cannot wait out a long backoff: the transition barrier
  `PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS` (3 s, `cloudflare/pro-room-playback-timing.ts`, RO-03)
  commits the transition and the COMMIT replaces the head with a record due immediately. One
  ordering miss retries after 1 s; a lag near 60 s needs about six consecutive failures (a
  signaling outage). Clients also get canonical state from the 15 s heartbeat snapshot. The
  transport returns a boolean, so a re-arm could not tell an epoch conflict from partial fan-out.
- **Behaviour risk:** delayed playback delivery only during a signaling outage; no known-accepted
  entry.
- **Revisit when:** production logs show playback retries rejected as epoch-stale.
- **Status:** `accepted-exception`.

### RO-32 Two R2 duration readers

- **Parent:** RO-08. Plan step C7-7 not scheduled.
- **Exception:** the registration and playback probes both keep reading R2; the Phase 1 owner
  (C7-6) shares only the slot predicates (in flight, queued), the plain start and the alarm
  candidate, and each probe keeps its own guarded completion restart.
- **Evidence:** one reader would have to carry over the first-failure diagnostic, the
  memory-held backoff after a refused write and the 5 min retry for a null file answer; the
  mutual-exclusion checks already prevent two concurrent reads of one object.
- **Behaviour risk:** none user-visible.
- **Revisit when:** another coupling defect between the probes appears.
- **Status:** `accepted-exception`.

### RO-33 Guest YouTube recovery stays its own owner

- **Parent:** RO-02. Plan step C2-10 dropped.
- **Exception:** the guest local recovery does not become a stage of the zero-start run.
- **Evidence:** recovery is not the arm sequence: it accepts PLAYING, BUFFERING or a paused or cued
  state within 0.35 s, re-seeks on every failed poll, restores audio by command, verify and poll,
  and unmutes before `playVideo`. Folding it in would change `isInFlight` and `isProtocolActive`,
  which gate heartbeats and readiness. Since Phase 6 6D-1 (C2-9) it is its own class,
  `GuestZeroStartRecovery` in `src/youtube/zero-start-recovery.ts` (no `Resource owner:` header:
  this record is an exception, and the ledger claims RO-02). `player.ts` hands it each start
  (`onFallbackRequired`) with its fence and keeps its managed timer, its two claim flags and the
  run's snapshot reads; `src/youtube/__tests__/zero-start-recovery-golden.test.ts` shows the run's
  facades read false throughout while the recovery holds its claim. Since 6D-2 the host legacy
  recovery (`HostZeroStartRecovery`, RO-02) is a stage beside it in the same file, with a token
  of its own; this exception stays the guest recovery's.
- **Behaviour risk:** none beyond today's hand-off, whose Sync readiness gap is
  [known-accepted #14](../known-accepted.md).
- **Revisit when:** the change is relabelled as intended and has device evidence.
- **Status:** `accepted-exception`.

### RO-34 PRO YouTube arm adapter stays eager

- **Parent:** RO-03 and RO-14. The lazy-adapter option of plan step C2-13 rejected.
- **Exception:** the PRO authority adapter in `iframe.ts` and `player.ts` stays in the initial
  bundle.
- **Evidence:** the iOS tap gate in `iframe.ts` sets the gesture unlock proof synchronously; a
  chunk loaded later would lose a tap made before it loads, and the next PREPARE would report
  audio locked again.
- **Behaviour risk:** none (bundle size only).
- **Revisit when:** a design keeps the gesture proof eager and an iPhone test of the first PREPARE
  after a cold room entry passes.
- **Status:** `accepted-exception`.

### RO-36 Failed-PLAY confirm closure stays on the bus

- **Parent:** RO-01 and RO-10. Plan step C1-I8 dropped.
- **Exception:** transport keeps passing `confirmPlayRequestAttempt` to `app.ts` in the failed-PLAY
  event.
- **Evidence:** the commit happens in `app.ts`, and after it the attempt is no longer current; a
  replacement would need a defined channel back to transport before `app.ts` checks currency,
  and the generic branch has no transport caller. The closure is correct and tested. Re-checked
  on 2026-11-10 against the Phase 7 7C code, with the condition below unchanged: since 7C-2 the
  owner's play-request branch makes that commit by calling the closure `app.ts` passes it (the
  dialog's `confirm`), and no query reads a committed play-request attempt by token.
- **Behaviour risk:** none.
- **Revisit when:** a change makes a committed attempt queryable by token. Phase 7 7B-2's re-notify
  does not: after a re-park the dialog shows the same request again with the same closures, and the
  owner's re-park query answers only for an attempt still being parked, not a committed one. Nor
  does 7B-5's answer for the dialog's wait (`whenPlayRequestClockRequirement`):
  it is keyed by the token but settles at the promotion or when the attempt ends, and it reads a
  committed attempt as gone. Nor does the dialog's claim of the attempt it shows
  (`claimPlayRequestAttemptForDialog`, a 7B fix): keyed by the token, it marks only the
  current attempt and answers false for a committed one.
- **Status:** `accepted-exception`.

### RO-39 Two Cloudflare Realtime control clients

- **Parent:** RO-04 and RO-20. Plan step C4-11 deferred.
- **Exception:** the Realtime control calls (request, response check, track close) stay copied in
  `src/network/system-audio-sfu.ts` and `src/network/pro-system-audio-sfu.ts`. Their shared
  values (the STUN entry, the request deadline and the response cap) come from
  `src/network/system-audio-media.ts` since Phase 5 C4-1.
- **Evidence:** the copies sit in different lazy chunks, and a shared module could become a new
  shared chunk on cellular joins; the name builders and error-text fallbacks differ, and the
  Standard SFU branches on error text.
- **Behaviour risk:** none (no shared state).
- **Revisit when:** a scratch build shows the chunk impact, or a defect appears in one copy.
  Phase 5 does not schedule C4-11 or a Realtime production smoke (owner decision P5-D12 A,
  2026-10-25).
- **Status:** `accepted-exception`.

### RO-42 PRO-only capture policy stays with the capture

- **Parent:** RO-20. Plan step C4-14 deferred.
- **Exception:** PRO lease toasts, the share-limit timer sync and lease-failure refresh stay in
  `src/audio/system-capture.ts`. Since 9.0.887 the whole module loads with the room features
  (`src/network/room-session-feature-runtime.ts`), before a room has a connection.
- **Evidence:** `getDisplayMedia` and `beginProLeaseAttempt` must stay in one user-gesture turn, so
  nothing that a press needs may load at the press.
- **Behaviour risk:** none.
- **Revisit when:** a Standard room can no longer spare what the PRO part adds to its load.
- **Status:** `accepted-exception`.

### RO-43 Update prompt stays eager

- **Parent:** RO-22. Plan step C6-15 (load the update dialog lazily) is rejected, not deferred
  (owner decision 2026-10-24).
- **Exception:** the waiting-worker prompt in `sw-register.ts` stays in the initial bundle. This
  is the settled decision, not a placeholder for a later move.
- **Evidence:** the owner rejected C6-15 on 2026-10-24 for two reasons. A lazily loaded dialog
  shows late, after the user is already in a room. A chunk that fails to load would need a
  different fallback dialog, which conflicts with the 2026-10-17
  [same dialog everywhere](update-dialog-everywhere-2026-10-17.md) rule. Loading it after a
  controller change would also risk the old-chunk criterion of the PWA update QA domain. The
  eager saving was never measured and is not a lever for the Phase 3 bundle budget.
- **Behaviour risk:** none.
- **Revisit when:** only if the owner reverses the 2026-10-24 decision.
- **Status:** `accepted-exception`.

### RO-44 AudioContext native-call guard is syntactic

- **Parent:** RO-01. The type-checker form of the native-call guard was deferred to Phase 7; Phase 7
  T1 (2026-11-02) re-checked it and kept the syntactic form, with the caller ratchet beside it.
- **Exception:** the Phase 0b guard counts `resume()` and `suspend()` calls syntactically per file;
  it does not resolve the receiver type.
- **Evidence:** a syntactic count plus a caller ratchet is cheaper and covers today's code. CHECK 6
  counts every zero-argument `resume()` and `suspend()` member call whatever its receiver is
  called, except a receiver named `controller` (the Back guard controller's `suspend()` and
  `resume()` in `app.ts`), and since Phase 7 T1 the ratchet beside it pins, per file, the callers
  of the `src/audio/context.ts` functions that call native `resume()` or `suspend()` for their
  caller (`ensureRunning`, `restartAudioContextFromGesture`, `probeAudioContextHealth`, and from
  the 7B code until 7C-4 the recovery resume, the retired-suspend cleanup and the suspend ledger,
  through which 7B-4 and 7B-5 route both owners' native calls; since 7C-1 the lock-screen PLAY's
  probe counts in `context-recovery.ts` and no longer in `media-session.ts`, and since 7C-2 the
  recovery dialog's probe and gesture restart count there and no longer in `app.ts`: probe 3,
  restart 1; since 7C-3 a local-file PLAY's probe counts no longer in `transport.ts`, its check
  using the owner's no-resume probe: probe 4 in all; since 7C-5 the owner's automatic and
  second-step checks use that probe as well: probe 2 in all, the owner's 1). Since 7C-4 those
  three wrappers are module-private in `context-recovery.ts` and uncounted, and CHECK 6 counts
  `context.ts` 3
  (`ensureRunning`, the probe, the gesture restart) and `context-recovery.ts` 4 (the ledger's
  suspend, the recovery resume, the retired-suspend cleanup's resume and the automatic resume
  with nothing playing): the native calls moved with their code, a rise on the owner's side, 9 in
  all as before. On `cd8eaf47`
  (App 9.0.34), again on `34dbe592` (App 9.0.36) on 2026-11-04, on the Phase 7 7B code on
  2026-11-05, on the 7C-1 and 7C-2 code on 2026-11-07, on the 7C-3 and 7C-4 code on
  2026-11-08 and on the 7C-5 and 7C-K8 code on 2026-11-10, the app creates its one AudioContext
  in one place (`getAudioContext` in
  `src/audio/context.ts`), has no `OfflineAudioContext`, never calls `close()` on it and never
  takes its `resume` or `suspend` as a reference (`.bind`, `.call`, destructuring). The recovery
  attempts' fields named `resume` and `suspend` (since 7B-5 and 7B-4) hold a resume flight and a
  suspend request, not the context's methods. A type-resolved form would build a TypeScript
  program in the CI guard step to find receivers that do not exist.
- **Behaviour risk:** an AudioContext held under the name `controller`, or whose `resume` or
  `suspend` is called through a reference, would escape the count.
- **Revisit when:** a second construction site or an `OfflineAudioContext` appears, another receiver
  name has to be excluded, or code calls an AudioContext method through a reference; then the
  guard resolves receivers by type.
- **Status:** `accepted-exception`.

### RO-45 No guard for new module-level lifecycle slots

- **Parent:** all records. The module-slot guard is deferred.
- **Exception:** nothing flags a new module-level `let` slot with a lifecycle-style name.
- **Evidence:** a probe on 2026-10-22 found 307 such slots in 94 files, too noisy for a first
  guard.
- **Behaviour risk:** a new independent machine can start without a record; the AGENTS.md rule is
  the only stop.
- **Revisit when:** after the first guard round, as a file-level manifest.
- **Status:** `accepted-exception`.

### RO-46 Invalidation events are sent once

- **Parent:** RO-07.
- **Exception:** `pro-room-invalidated` and `system-audio-invalidated` events get one send and no
  outbox record. A failed send is dropped, including the 409 `PRO_ROOM_EPOCH_STALE` refusal of a
  send that reaches signaling before the presence snapshot of a new epoch. A
  `pro-room-invalidated` event can also carry the one-shot added-tracks notice (`addition`, a
  `pro-queue-addition` frame). `scheduleDeveloperInvalidationHint` attaches it for developer API
  and bot additions and, from `commitParticipantSnapshot`, for every participant playlist
  addition, and sends it through `scheduleServerEvent` to `broadcastServerEvent` with no retry.
  The client announces it only from a realtime frame (`acceptProRoomRealtimeFrame` to
  `acceptQueueAddition`, then `flushAcceptedQueueAdditions` to `announceTracksAddedLocally` in
  `src/pro-room/runtime.ts`), and no heartbeat replays it. A failed or epoch-stale send therefore
  drops the notice; it is not delayed.
- **Evidence:** the events are refresh hints, not state. `acceptProRoomRealtimeFrame` in
  `src/pro-room/runtime.ts` answers them with a heartbeat (since the App 9.0.850 train after a
  random 0 to 3 s wait, RO-29) or a system-audio read, and every 15 s
  presence heartbeat reconciles the playlist, effects, queue mode, playback and system audio (the
  comment on `refreshSystemAudioState` names it the backstop for a lost invalidation).
  `src/pro-room/__tests__/runtime-account-lease.test.ts` "applies a share end from the next
  heartbeat when its invalidation is lost" pins that backstop. After an epoch bump, signaling also
  closes the old-epoch sockets. The added-tracks notice has no backstop, and `runtime.ts` already
  prefers omitting a stale notice to showing it late: `flushAcceptedQueueAdditions` skips a notice
  older than one already announced.
- **Behaviour risk:** after a failed send, other participants see the change up to one heartbeat
  (15 s) late and never see its added-tracks notice; no known-accepted entry; the owner may
  confirm one.
- **Revisit when:** the owner wants these changes delivered faster than one heartbeat after a
  failed send, or wants the added-tracks notice to survive one.
- **Status:** `accepted-exception`.

## Records added after the survey

### RO-47 Header loader `_default` holder

- **Resource:** the header loader's `_default` holder in `src/ui/toast.ts`: the holder that
  `showLoader(show, text)` and `updateLoader(percent)` write when they pass no holder ID.
- **Current owners/flows:** `src/ui/toast.ts` owns the holder map, picks the foreground holder
  (priority first, then the newest) and runs the 400 ms `loader-reset`. The `_default` holder
  belongs to the foreground media load: at most one load of the current track or demo runs at a
  time, serialized by the playback mode and the load epoch and session
  ([Playback concurrency invariants](playback-concurrency-invariants.md) M1, M2). Its writers are
  the file prepare and decode (`src/player/decode.ts`, hides gated by the load session), the guest
  wait, request and receive of the current track's file (`src/player/playback.ts`,
  `src/storage/transfer-receive.ts`, `src/storage/preload.ts`), the foreground remote-share wait
  and download (`src/share/remote-share.ts`), the end of a guided demo track load
  (`src/demo/mode.ts`; the download itself shows in the tour, which hides the app header), and
  clears when a load is superseded or ends: a YouTube takeover (`src/youtube/iframe.ts`), a stop
  that cancels the load (`src/player/transport.ts`, since App 9.0.884), a stuck transfer reset
  (`src/storage/storage.ts`, `src/storage/recovery.ts`) and a failed guest join
  (`src/ui/setup.ts`).
- **Target single owner:** unchanged. The writers share the key on purpose and carry no token: a
  newer load or a mode switch must clear whatever the older load left on the header, and a
  per-flow token would make every superseding path learn every other flow's token. One stuck text
  is known: a playlist switch, or the removal of the only track, while the host was still decoding
  left "Preparing" on the header, because a cancelled load hides only while it is the newest one.
  Since App 9.0.884 the stop that cancels the load clears it.
- **Allowed requesters:** the files above, pinned per file by the resource-ownership guard (CHECK
  8). Anything that can overlap the foreground load shows its own named holder: PRO transfers
  and a PRO room entry's wait for the server (`src/pro-room/runtime.ts`, `src/player/transport.ts`;
  since App 9.0.852 the entry's holder closes once the track download's holder is up), the rest of
  the shortest time of a slow decode's notice (`src/player/decode.ts`: the load itself has ended by
  then; another decode, another track or a failure ends it at once), a
  background preload receive (`src/storage/preload.ts`; the receive a PLAY waits for writes
  `_default`), remote uploads (`src/share/remote-share.ts`), YouTube info fetches
  (`src/youtube/player.ts`, `src/youtube/standard-playlist.ts`), the route check
  (`src/player/playback.ts`), the wait for the guided demo's code (`src/demo/loader.ts`) and the
  Standard operator uplink (`src/ui/toast.ts`). A no-ID hide
  never removes a named holder. The host-wait holder of `src/ui/keep-open-notice.ts`, the only
  priority holder, ended in App 9.0.852: guests now get chat rows about the host instead (owner
  decision 2026-12-02).
- **Lifecycle operations:** show with text, update progress, hide. From App 9.0.863,
  `playback.ts` and `preload.ts` each publish the file transfer's text and numeric value
  in one `showLoader` call instead of two writes. That removes one CHECK 8 call in each file.
  The receive starts at 0 and the same holder supplies the visible percent, fill and accessible value.
  The remote-share downloads and uploads (`remote-share.ts`, one CHECK 8 call fewer) and a PRO
  room's download, which has its own holder, publish theirs the same way. A PRO upload shows its
  file count instead of the percent.
- **Deadline owner:** none; each load's own deadlines end it, and the reset only repaints.
- **Timing-constant home:** `src/ui/toast.ts` (`loader-reset`, 400 ms).
- **Anchor tests:**
  - Supersession: `src/ui/__tests__/toast.test.ts` "lets a newer no-ID show take over the
    foreground load's text" and "keeps default progress behind an explicitly named foreground
    holder".
  - User pause/stop: `src/player/__tests__/transport-controls.test.ts` "clears the header text of
    the load that a stop cancels".
  - Teardown: `toast.test.ts` "lets a no-ID hide end only the default holder, never a named one".
  - Visibility: n/a (the header progress snaps while the page is hidden).
- **Status:** `owner-in-place`. Phase 2 named the owner and the writers instead of adding tokens.

### RO-48 Guest YouTube re-align lanes stay two

- **Parent:** RO-05. Plan steps C3-I3 and C3-I4 not done, and the narrow coalescing changes
  (P4-D8 B and C) not scheduled (owner decision P4-D8 A, 2026-10-24).
- **Exception:** the rejoin router (`src/player/local-output-rejoin.ts`) and the background-return
  chain (`src/player/background-return-sync.ts`) stay two re-align machines on one rendezvous.
  They share only the retry spacing `LOCAL_OUTPUT_REALIGN_RETRY_MS` (Phase 4 4A, C3-I1), the
  rendezvous busy and cooldown result and the end on `youtube:set-local-paused` (G2); each cancels
  only itself.
- **Evidence:** I3 and I4 change no behaviour. I4 would move two lanes whose policies differ on
  almost every field (pause handling, visibility, host connection, retirement, snapshot handling,
  wait mechanism, cooldown, replacement) into one module while keeping them concurrent, and would
  make the return chain depend on `initLocalOutputRejoin()`, which
  `src/network/room-session-feature-runtime.ts` runs as an optional enhancement; today the return
  chain needs no initialization. The cross-flow harness
  (`src/player/__tests__/local-output-realign-cross-flow.test.ts`, Phase 4 4A, tests only) runs
  both chains on the real `youtube/sync.ts` and pins the two seams the lanes leave. An unlock
  between about 1.3 and 3 s after a lock-screen PLAY adds a second pause, seek and play 3,010 ms
  after the first alignment (P4-D8 (a)). A return while the host is buffering, cued or on another
  video gives up after 1,250 ms and nothing retries (P4-D8 (b)); the host's own PLAYING state
  frame then re-aligns the guest, and without that frame only the heartbeat correction remains.
- **Behaviour risk:** a second short re-align after a quick unlock, and an offset left after a
  give-up until the host's next state frame or the heartbeat correction. Harness evidence only,
  not seen on a device; no known-accepted entry.
- **Revisit when:** a device check of a lock-screen PLAY with a quick unlock, or of a return while
  the host buffers, or the harness shows either seam disturbing playback; the owner is then asked
  about the narrow changes for train 4B.
- **Status:** `accepted-exception`.

### RO-49 Queue and demo start anchors stay two

- **Parent:** RO-06. Plan steps C3-I8 (one pending shared-start anchor) and C3-I7 (one
  start-and-publish-once primitive) deferred (owner decision P4-D9 A, 2026-10-24; the narrow fix
  of 2026-10-25 does not schedule them).
- **Exception:** the queue anchor in `src/player/transport.ts` and the demo anchor in
  `src/demo/host-start-anchor.ts` stay two records with different validation; only the 200 ms
  lead `LOCAL_FILE_START_LEAD_MS` is shared (Phase 4 4A, C3-I1).
- **Evidence:** the shared-start harness (`src/demo/__tests__/shared-start-anchor.test.ts`, Phase
  4 4A, flipped to the fix in train 4B) shows DEMO_PLAY, SYNC_PONG, the late-join demo bootstrap
  and `getPendingDemoHostStartAt()` carrying one demo start, and the queue anchor never armed
  while the demo runs, selected queue item or not, so only one record exists in each mode. Its
  queue rows show a queue start after the demo still arms the queue anchor, publishes it in PLAY
  and the PONG, and keeps the canonical timeline across a hidden stall. One anchor is not a plain
  move: the queue anchor is a canonical wall-clock timeline, not only a pending deadline, so
  recording the demo the same way either gives the demo that timeline or adds a second record
  behind one getter, and revoking it in `stopPlayerNode` would change queue-anchor behaviour on
  many paths. Six demo test files mock `player/transport.ts` wholesale, so a shared primitive would
  make them fail on a missing export or pass against a mock.
- **Behaviour risk:** the overlap this record named (the demo host's position governed by a
  selected queue item's timeline, 4.8 s against 2.8 s audible after a hidden stall in the
  harness) is fixed in train 4B (owner decision 2026-10-25). That timeline also drove the host's
  background-resume rebuild (`playback:refresh-current-position`), which moved a selected-queue
  demo host's output forward to the room position (4.8 s). Since the fix the demo host rebuilds
  at its own position (2.8 s) and its PONG reports that position, also while it answers hidden
  (0 s), as it already did without a selected queue item; a guest whose position is more than
  2 s from the host's (`FILE_HARD_RESYNC_DRIFT_SEC` in `src/network/sync.ts`) hard-resyncs back
  to it, so the guests, not the host, absorb the stall (guest side from code reading). Left as
  well: the demo anchor is not revoked by transport pause and stop, only by demo code; and a
  queue file started while the demo flag is still set keeps the queue anchor and publishes its
  PLAY, while the late-join PONG still advertises the demo track and the demo start (unchanged,
  pinned by the harness). No known-accepted entry.
- **Revisit when:** another demo or queue anchor problem is confirmed as a defect; the owner wants
  the room to keep its position through a demo host's background stall, which needs a
  demo-owned canonical timeline (C3-I8), not a narrower fix; or the owner schedules one anchor
  (C3-I8, with C3-I7), which needs its own owner decision.
- **Status:** `accepted-exception`.

### RO-50 App build floor

- **Resource:** the App build floor in the main global service-control object
  (`MusixquareServiceControl`, `cloudflare/service-control-object.ts`): the stored `minAppBuild`
  with its revision, request journal and history, the live-App report `{appBuild, reportedAt}`,
  and the effective floor the entry gates enforce (`effectiveAppBuildFloor` in
  `cloudflare/app-build-floor-contract.ts`: the lower of the stored floor and a report at most
  `APP_BUILD_FLOOR_REPORT_STALE_MS` old, otherwise 0). Forced update, train 9.0.14.
- **Current owners/flows:** the object is the single owner. One mutation queue serializes both
  writers; it checks the expected revision, replays by request id, refuses a raise that names no
  live App build or exceeds it, and writes a raise's live build as a fresh report. Two machines
  write it, both in `cloudflare/app-worker.ts` through `cloudflare/service-maintenance.ts`:
  - the setters, through `updateAppBuildFloor`: the GitHub Actions ops route
    (`APP_BUILD_FLOOR_OPS_PATH`, verified by `cloudflare/github-actions-oidc.ts` against pinned
    repository, ref, environment, event, runner and workflow claims; `set` names the build the
    App serves, `lower` names none) and the admin view `/api/admin/app-build-floor`, which is
    lower-only because it never names a live build;
  - the minute cron report (`reportServedAppBuild`, then `reportLiveAppBuild`), which runs before
    the maintenance return of `scheduled()` and writes only the report, never the stored floor,
    its revision or its history. The build is read from the App's own `/service-worker.js`
    asset, so no copy of the cache epoch lives in the Worker.

  Readers: the Signaling pending-auth check and the PRO front door through `readAppBuildFloor`
  (one isolate cache, fail-open), the public status (`APP_BUILD_FLOOR_PUBLIC_STATUS_PATH`) and the
  page's client read (`APP_BUILD_FLOOR_CLIENT_PATH`). The client read publishes 0 unless the floor
  was read live, keeps a live value in the colo's edge cache, and clamps the answer to the build
  its own assets serve on every request. That served build (`readServedAppBuild`, which the
  status cron of RO-57 also reads) is kept per isolate and assets binding once read; callers
  share a read that is still running, and one that finds it rejected because the request that
  started it ended drops it and reads again. The edge cache is a reader's cache with one lifetime,
  not a writer. A setter's or reporter's answer refreshes its own isolate's cached view. Since
  forced update Inc 7 the client read's one product caller is the page's start and resume check
  (RO-22; since App 9.0.852 the update offer also runs it, through the same gate), at most two
  reads per page per minute.

- **Target single owner:** reached. A new writer goes through `updateAppBuildFloor` or
  `reportLiveAppBuild`; nothing else posts to the object's floor paths.
- **Allowed requesters:** writes from `handleAppBuildFloorOps` and `handleAdminAppBuildFloor`
  (setters) and `reportServedAppBuild` (report) in `cloudflare/app-worker.ts`, and later the C5-0
  lab's generated local control route; reads through `readAppBuildFloor` in
  `cloudflare/signaling-worker.ts`, `cloudflare/pro-room-worker.ts` and `cloudflare/app-worker.ts`,
  and `readAppBuildFloorHistory` in the admin view.
- **Lifecycle operations:** set (a raise up to the live build, or a lower), lower, replay,
  conflict, repair an unreadable stored record, report the live build, read the effective floor.
- **Deadline owner:** none of its own. Each object call is bounded by
  `SERVICE_CONTROL_READ_TIMEOUT_MS`. A report older than `APP_BUILD_FLOOR_REPORT_STALE_MS` turns
  enforcement off, so a broken cron or an App older than 9.0.14 never leaves the floor on.
- **Timing-constant home:** `cloudflare/app-build-floor-contract.ts`:
  `APP_BUILD_FLOOR_REPORT_STALE_MS` (5 min) and `APP_BUILD_FLOOR_EDGE_CACHE_TTL_S` (30 s). The
  isolate cache uses `SERVICE_CONTROL_CACHE_TTL_MS` in `cloudflare/service-maintenance.ts`. The
  key-set refresh spacing `GITHUB_OIDC_JWKS_REFRESH_MIN_INTERVAL_MS` (60 s) belongs to the
  verifier in `cloudflare/github-actions-oidc.ts`, not to the floor.
- **Anchor tests:**
  - Supersession: `src/pro-room/__tests__/service-control.test.ts` "replays, refuses reuse,
    supersedes, conflicts and keeps a no-op revision" and "bounds the effective floor by a fresh
    report that never changes the stored floor or history";
    `src/core/__tests__/app-build-floor-app-worker.test.ts` "bounds an older stored floor by the
    build it reports and never writes the floor" and "refreshes the isolate floor after its own
    lower, so the gates follow without a read".
  - User pause/stop: n/a (server).
  - Teardown: `app-build-floor-app-worker.test.ts` "publishes 0 while the floor is off or once the
    live report is stale" and "publishes 0 for an object without the floor routes, no binding or
    a failed read"; `src/core/__tests__/service-maintenance.test.ts` "keeps the last canonical
    floor as stale when a later read fails, and 0 before any";
    `src/core/__tests__/served-app-build-request-lifetime.test.ts` "lets the status cron that
    comes next, and every later caller, read again after the first read is cancelled" and
    "recovers a caller that was awaiting the shared read when its creator was cancelled".
  - Visibility: n/a.
  - Setters: `src/core/__tests__/app-build-floor-ops.test.ts` (the abuse limit before any token
    parse or key fetch, each pinned claim, `set` above the live build refused, `lower` refusing a
    raise) and the admin rows of `app-build-floor-app-worker.test.ts`. The verifier's key-set
    download, which a cancelled request must not strand for the isolate:
    `src/core/__tests__/github-actions-oidc-request-lifetime.test.ts` "answers 503, not a thrown
    error, after a forged report is cancelled mid-download in a cold isolate".
- **Status:** `owner-in-place`. Added with forced update Inc 3 (train 9.0.14), when the cron
  report became a second machine on the floor beside the setters.

### RO-51 Return-from-background dialog

- **Resource:** the dialog slot of a return from the background: one dialog per return (owner
  decision 2026-10-17, [Resume dialog dedup](resume-dialog-dedup-2026-10-17.md)).
- **Current owners/flows:** a precedence, with no single slot holder. Highest first: the forced
  update dialog (RO-22, forced update train 9.0.14), the audio recovery dialog (`src/app.ts`),
  the long-background warning (`src/ui/long-background-warning.ts`). A higher dialog withdraws
  the lower ones that are open or queued through their `AbortSignal` (a queued one is skipped
  when the dialog queue reaches it) and keeps new ones from opening while it is pending. The
  warning yields to audio recovery (`yieldToAudioRecovery`, `hasAudioRecoveryPrompt`) and to the
  forced update (`yieldToForcedUpdate`, `isForcedUpdatePending`). `app.ts` subscribes to the
  forced dialog's presentation (`subscribeForcedAppUpdatePresentation`): it withdraws the warning
  and the audio recovery dialog (a pending follow-up is cleared, the active one aborted through
  the existing supersession path), and `runAudioRecoveryRequest` returns at once while
  `isForcedAppUpdatePending()`, follow-ups and failed-PLAY requests included. The AudioContext
  stays as the return left it (RO-01 unchanged): the forced dialog has no Later and its Apply
  leaves the page.
- **Target single owner:** a return-dialog slot in `long-background-warning.ts`, if a fourth
  requester appears.
- **Allowed requesters:** the background resume guard's `warn`
  (`src/core/background-resume-guard.ts`), every audio recovery request
  (`runAudioRecoveryRequest` in `src/app.ts`), and the update machine's forced entry through the
  port in `src/core/app-build.ts`.
- **Lifecycle operations:** show, withdraw (abort), skip while a higher dialog is pending. The
  warning is also skipped on the device that is sharing system audio, whose page is hidden
  while the share works.
- **Deadline owner:** none; each dialog waits for the user. The guard's thresholds stay its own.
- **Not covered:** dialogs that need the user's answer and are not part of a return (one the user
  opened, the host-unresponsive dialog in `src/network/host-presence.ts`) are not withdrawn; the
  forced dialog follows the tap that closes them.
- **Timing-constant home:** none of its own; the guard's `DEFAULT_RECOVER_THRESHOLD_MS` (1 s) and
  `DEFAULT_WARN_THRESHOLD_MS` (60 s) in `src/core/background-resume-guard.ts`. The guard also
  publishes its classification of the last return (`getLastObservedBackgroundReturn`), the one
  hidden-period measurement the RO-05 browser-stop path reads (2026-11-03).
- **Anchor tests:** on the real guard and warning, wired as `app.ts` wires them, in
  `src/core/__tests__/sw-update-transitions.integration.test.ts` "return-time dialogs (RO-51)":
  - Supersession: F25 (a forced request withdraws the warning on screen; the guard's flight ends)
    and `src/ui/__tests__/long-background-warning.test.ts` (an open and a queued warning
    withdrawn by `yieldToForcedUpdate`; no warning while the forced update is pending).
  - User pause/stop: n/a (nothing recovers by itself; Apply is the user's act).
  - Teardown: F27 (a forced request held by a navigation withdraws nothing until it presents;
    no presentation is announced for a loop-guard refusal or a reload already in flight).
  - Visibility: F26 (a 61 s return while the forced dialog is pending recovers and never asks for
    the warning), and since forced update Inc 7 the start and resume check's real returns, both
    orders: I5 (recovery first, the warning on screen, then the read lands below the floor: the
    warning is withdrawn), I6 (the read first: the warning is never asked for) and I7 (a second
    return while the forced dialog is open: no read and no warning).
  - The `app.ts` wiring (the subscription and the early return of `runAudioRecoveryRequest`) is
    checked by reading, as 8.11.7's was: `app.ts` is the bootstrap module and is not imported in
    tests.
- **Status:** `duplicated` (three dialog holders, each with its own abort, coordinated by
  precedence and one pending query). Added with forced update Inc 5 (train 9.0.14), when the
  forced dialog became the third requester on the slot; it replaces the side-flow entry.

### RO-52 PRO browser completion final object

- **Resource:** the final R2 object of one reserved PRO asset during browser completion
  (`handleCompleteMedia` in `cloudflare/pro-room-worker.ts`): the object at `asset.objectKey`,
  promoted from the staging upload whose ETag is durably pinned in
  `RoomAsset.completionSourceEtag` before any write, with that pin in its
  `mxqr-copy-source-etag` metadata. PRO upload reliability train (9.0.17,
  [report](pro-upload-reliability-2026-10-27.md)).
- **Current owners/flows:** the completion handler is the single owner; the room's mutation
  serialization runs one completion at a time. Two writers act on the key inside it, one after
  the other:
  - the presigned R2 CopyObject (`copyReservedMediaObject`), conditional on the pinned ETag and
    bounded by `fetchWithDeadline`. A copy abandoned at its deadline can still commit at R2;
  - the binding promotion (`promoteStagedMediaThroughBinding`), the get/put path every browser
    completion used through 9.0.16. It runs only when the copy left no verified final object:
    any non-200 status (412 included), a network error, the deadline, an unparseable or
    oversized result, a failed post-copy HEAD, an ETag or metadata mismatch, or missing S3
    credentials. It reads the staging object once and writes only when that read's ETag equals
    the pin, so a replacement upload is never promoted.

  Both write the same key with the same pinned metadata, and the final HEAD checks that
  metadata, not which writer won, so a late copy that commits after the fallback leaves an
  equivalent object. A late object after the asset is deleted, as a reservation or as a ready
  asset the fallback completed, is collected by the existing staging tombstone
  (`StagingTombstone.finalObjectKey`, the room alarm). Deletion leaves that tombstone while the
  asset still holds its staging key: a ready asset drops the key only after the staging object
  has been absent for the hour-long quiet window, which starts at least 60 s after completion,
  while the copy's presigned URL expires after 8 s. A copy still committing after that hour is
  outside this record. Each attempt records one bounded `media_copy` and, when it runs, one
  `media_copy_fallback` diagnostic; a plain `media_copy` success logs only its first detail per
  window and never takes the repeated-detail budget that failures and fallbacks share. Developer
  API completion (`handleInternalDeveloperMediaUploadComplete`) keeps its own stream copy for the
  assets it reserves; it is a separate route on separate assets. It records the ETag it copied in
  the same `mxqr-copy-source-etag` metadata, and a retry reuses a final object whose ETag is that
  of the staging upload.

- **Target single owner:** reached (the handler). Retiring the fallback removes the second writer;
  that is an owner decision once production `media_copy` records show the copy is reliable.
- **Allowed requesters:** the browser completion route, through the upload queue's per-file
  continuation in `src/pro-room/upload-queue.ts`, which owns user retries. Nothing schedules a
  completion retry on the server. How long a same-key completion retry still replays is the
  completion receipt's lifetime in the browser receipt ledger (RO-53): until a playlist names the
  asset, at most until orphan cleanup collects it.
- **Lifecycle operations:** pin the source, copy, verify by HEAD, fall back, verify again, commit,
  keep the pin for a same-key retry, collect a late object.
- **Deadline owner:** `fetchWithDeadline` for the copy; the App facade for the whole request. The
  fallback has no deadline of its own, as completion had none through 9.0.16. After a timed-out
  copy the request has already spent the 8 s copy deadline inside the room's mutation queue, so
  the facade times out whenever the fallback takes more than the remaining 2 s, where the 9.0.16
  binding stream had the whole 5 s control budget. When the fallback outlasts the facade, the
  same-key retry replays the stored answer or re-verifies the final object. In an
  `all` release the PRO Worker deploys before the App Worker, so for that window the old facade's
  5 s control budget fronts the new copy; a slow completion then times out at the facade as it
  did on 9.0.16, and the retry recovers it the same way. For a Developer API completion the
  Developer API facade is the deadline owner with the same completion budget, and the public
  Developer API Worker waits 2 s longer than its facade; both keep 5 s for every other room call.
- **Timing-constant home:** `cloudflare/pro-room-media-timing.ts`:
  `PRO_ROOM_MEDIA_COPY_TIMEOUT_MS` (8 s) and `PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS` (derived, 10 s),
  which the App facade and the Developer API facade import, and
  `DEVELOPER_API_MEDIA_COMPLETE_TIMEOUT_MS` (derived, 12 s), which the public Developer API Worker
  imports.
- **Anchor tests:** in `src/pro-room/__tests__/pro-room-worker.test.ts`, "persistent PRO room
  private media accounting":
  - Supersession: "fails a definite source change without a fallback write, then reports
    UPLOAD_MISMATCH" and "refuses changed staging bytes after an ambiguous copy, including a cold
    restart" (replacement bytes never win, through either writer).
  - User pause/stop: n/a (server; the upload queue owns user cancellation).
  - Teardown: "reclaims a final object recreated by a timed-out copy after reservation deletion",
    "reclaims a final object a timed-out copy commits after its fallback-completed asset is
    deleted" and "recovers the final object after the CopyObject response is lost without another
    copy".
  - Visibility: n/a.
  - Fallback: "completes through the binding fallback after %s from the copy", "completes through
    the binding fallback when the copy has %s at its deadline", "keeps the pinned reservation
    retryable when the fallback finds %s"; diagnostics bounds in
    `src/pro-room/__tests__/pro-room-diagnostics.test.ts` "emits media copy outcomes, the first
    success included, with only bounded timing and size buckets" and "keeps the repeated detail
    budget for copy failures and fallbacks in a room full of successes".
  - Facade budget: `src/core/__tests__/pro-room-proxy-diagnostics.test.ts` "keeps only media
    completion alive beyond the control deadline without success diagnostics"; for the Developer
    API `src/developer-api/__tests__/developer-api-facade-worker.test.ts` "waits for the storage
    copy of an upload completion and for nothing else" and `developer-api-worker.test.ts`
    "outlasts its facade only while an upload is completed: %s".
- **Status:** `owner-in-place`. Added with the PRO upload reliability train (9.0.17), when the
  binding fallback became a second writer beside the presigned copy.

### RO-53 PRO browser receipt ledger

- **Resource:** the browser receipt ledger of the PRO room Durable Object
  (`activeRoom.idempotency` in `cloudflare/pro-room-worker.ts`), at most `IDEMPOTENCY_MAX_ITEMS`
  (256) receipts shared by every participant. It holds every scope that `idempotencyLedger` does
  not send elsewhere (`session-create:*`, `*:presence-close` and `developer:*` have their own
  ledgers): `participant:<id>:snapshot`, `:playlist-switch`, `:playlist-transfer`, `:reserve`,
  `:complete`, `:delete` and `:playback-authority`, and `bot-context:<tokenHash>` and
  `bot-execute:<tokenHash>`. A receipt makes a request sent again with the same idempotency key
  replay its first answer. A full ledger refuses a new mutation with
  `ROOM_STATE_CAPACITY_EXCEEDED` and never evicts a live receipt. Receipt retention train (owner
  decision 2026-10-27, [report](pro-receipt-retention-2026-10-27.md)) and receipt follow-up
  train A (owner decision 2026-10-28, [report](pro-receipt-followup-a-2026-10-28.md)).
- **Current owners/flows:** the ledger methods of `MusixquareProRoom` are the single owner:
  `idempotencyLedger`, `reserveIdempotencySlot`, `storeIdempotency`, `storeSnapshotIdempotency`,
  `replayIdempotency`, `idempotencyRecord`, `idempotencyExpiresAt`, since the retention train
  `browserReceiptLifetimeMs`, `receiptExpiresAtMs`, `capBrowserReceiptLifetime` and
  `releaseSettledCompletionReceipts`, and since train A `releaseIdempotencyRecord` and
  `releaseSettledReserveReceipts`. `prune` (before every room request and on every alarm)
  expires receipts and cuts longer ones, and `scheduleAlarm` wakes the room at the earliest
  expiry. Two other lifecycle machines act on receipts:
  - the asset deletion marker owns the `asset-delete-pending` receipt of an explicit delete
    (`beginAssetDeletion`, `continueAssetDeletion`, load repair in
    `normalizeLoadedAssetDeletions`). Its expiry is the marker, not wall time, and the cut leaves
    it alone. The commit that finishes the delete (asset row, quota, staging tombstone and
    revision together) asks the owner to release that receipt (`releaseIdempotencyRecord`) and
    stores no final receipt, so a finished delete holds no slot;
  - the asset GC reconciliation (`reconcileAssetGarbageCollection`, on every committed playlist
    change, every upload completion and every prune) asks the owner to release the completion
    receipts whose asset a playlist names or that is no longer a ready asset
    (`releaseSettledCompletionReceipts`), and the reserve receipts whose asset is gone, no
    longer `reserved` or being deleted (`releaseSettledReserveReceipts`). Both matches read the
    stored answer, so no field is added, and a receipt whose answer names no asset waits for its
    expiry. A completion releases its own reserve receipt inside its commit, before it stores
    the completion receipt.

  The reserve receipt of a Developer upload is in the Developer ledger. The two commits that
  remove such a reservation before its completion (a mismatched upload in
  `handleInternalDeveloperMediaUploadComplete`, the expiry in `continueAssetDeletion`) ask
  `releaseDeveloperReserveReceipt` to release it, so its key reserves again. A completed upload
  keeps it, because the program can still send that reservation again.

  A receipt lives only as long as the App can send its request again with the same key, in active
  page time:
  - single-request scopes (playlist edits, playlist switch and transfer, reserve, BOT context and
    execute, BOT destructive terminal receipts): `PRO_ROOM_REQUEST_RECEIPT_TTL_MS`, at least
    twice the longest single-request window. Every browser control request is sent once under
    the 15 s `DEFAULT_CONTROL_REQUEST_TIMEOUT_MS`; the playlist manager, reserve and delete make a
    fresh key for every attempt; a BOT execute must reach the room inside the 45 s context lease,
    and the requester relays its result inside its own 15 s deadline. Reserve keeps the earlier
    of its reservation expiry and the window, and is released as soon as its asset leaves
    `reserved`;
  - playback (`proRoomPlaybackReceiptTtlMs`): the App's second attempt reuses the key and starts
    from a timer, so a frozen page can send it until its device's presence lapses
    (`requireSession` with active presence). The receipt keeps the window, or twice one presence
    window plus one attempt when that is longer (45 s presence in production, so the window);
  - upload completion (`proRoomCompletionReceiptTtlMs`): the batch failure dialog's Retry
    (`src/pro-room/upload-queue.ts`, RO-52) reuses the completion key while the upload's RAM-only
    continuation lives. The receipt lives until a playlist names the asset or the asset is gone,
    and at most `completedAtMs` plus the orphan GC grace, so it never ends before the unnamed
    asset it describes;
  - explicit delete: no receipt once it commits. While its R2 objects are deleted, the marker's
    pending receipt fences a same-key resend; the commit that finishes the delete releases it.
    The App sends every delete with a fresh key and only logs a failure. The release of a failed
    upload's reservation is sent again, with a new key, before that file is reserved again
    (`src/pro-room/playlist-state-manager.ts`, `src/pro-room/media-transfer.ts`).

  A receipt an earlier Worker wrote (24 hours, or again after a rollback to one) is cut to its
  scope's lifetime from now at the first prune and persisted; that prune also releases a reserve
  receipt it wrote once the asset has left `reserved`, and a final delete receipt it wrote
  expires like any other. Past its window, and for a delete once it commits or a reserve once its
  asset leaves `reserved`, a same-key resend gets the fence answer and is never applied twice:
  `REVISION_CONFLICT` (compare-and-set base revision), `PLAYBACK_REVISION_CONFLICT`,
  `ASSET_NOT_FOUND`, `PRESENCE_EXPIRED`, or a second reservation that expires unused for reserve.
  Without the receipt, the same key with a different body is no longer `IDEMPOTENCY_CONFLICT`
  either: a delete acts on the asset it names and a reserve makes a new reservation, each under
  its own checks. The App sends neither, since it makes a fresh key for every delete and reserve
  attempt. Playback relies on presence as well as on its revision: a command that went to
  `preparing` and was then cancelled (queue item removed, superseded) does not bump the playback
  revision, so the presence lapse stops a late second attempt. That bounds the attempt to one
  presence window plus one attempt after the receipt was written, inside the presence-derived
  receipt lifetime. A late BOT run with the same `requestId` starts anew: its additions replay
  through BOT's 24-hour Developer mutation receipt, removals and clears answer
  `BOT_ACTION_FAILED`, queue mode is fenced by its Developer mutation receipt and base revision,
  and playback commands (play after add included) replay only while their 10-minute Developer
  command receipt lives. Nothing in the App or the App Worker sends a `requestId` twice. A client
  that resends one on purpose gets nothing a fresh `requestId` would not: the same authority
  checks and the same BOT limits (three runs a minute per member, 100 an hour per room). So BOT
  playback keeps its 10-minute Developer command receipt and BOT's Developer mutation receipts
  keep 24 hours (owner decision 2026-10-28): a longer fence on playback would guard only against
  a resend nobody makes, and it would spend the Developer mutation ledger that BOT additions and
  the public API share. The windows cover resends in active page time; the fences, with presence
  for playback, are what make a later resend safe. Session-create receipts can outlive a reload
  (`sessionStorage`), but they are in their own ledger.

- **Target single owner:** reached (the ledger methods). The cap stays 256: a 9.0.17 or 9.0.18
  Worker refuses to load a room whose ledger holds more (`assertBoundedRoomState`), so a raise
  needs two releases (load first, write second) or a separate ledger field.
- **Allowed requesters:** the Worker handlers `handleCompactSnapshotMutation` with
  `commitParticipantSnapshot`, `handlePlaylistSwitch`, `handlePlaylistTransfer`,
  `handleCreateReservation`, `handleCompleteMedia`, `handleDeleteMedia` with
  `continueAssetDeletion`, `handlePlaybackCommand`, `handleInternalBotContext` and
  `handleInternalBotExecute` with the BOT terminal receipts of
  `handleInternalDeveloperQueueMutation` and `removeInactivePlaylistItems`; the `bot.result` relay
  check in `handleInternalAuthorityCheck` reads. Client senders: `src/pro-room/playlist-state-manager.ts`,
  `src/pro-room/media-transfer.ts` with `src/pro-room/upload-queue.ts`,
  `src/pro-room/playback-controller.ts`, and the chat `/bot` path through `cloudflare/pro-bot.ts`.
- **Lifecycle operations:** reserve a slot, store, replay, expire, cut to the scope's lifetime,
  release a settled completion or reserve receipt, release the receipt of a finished delete,
  fence a pending delete (the marker).
- **Deadline owner:** none; receipts are fences, not attempts. Each request's deadline stays with
  its sender (the App's 15 s control deadline, the playback controller's attempt timeout, the App's
  40 s wait for a BOT answer, the BOT pipeline and lease).
- **Timing-constant home:** `cloudflare/pro-room-receipt-timing.ts`:
  `PRO_ROOM_REQUEST_RECEIPT_TTL_MS` (2 min), `PRO_ROOM_BOT_REQUEST_LEASE_MS` (45 s, moved from the
  Worker), `PRO_ROOM_BOT_PIPELINE_TIMEOUT_MS` (35 s, the App Worker's BOT run),
  `PRO_ROOM_BOT_CLIENT_TIMEOUT_MS` (40 s, the App's wait for its answer), `PRO_ROOM_PLAYBACK_COMMAND_REQUEST_TIMEOUT_MS` (6 s) and
  `PRO_ROOM_PLAYBACK_COMMAND_ATTEMPTS` (2), both moved from `src/pro-room/playback-controller.ts`,
  which imports them, and the derived `proRoomPlaybackReceiptTtlMs` and
  `proRoomCompletionReceiptTtlMs`. The presence window, orphan GC grace and reservation lifetime
  stay the Worker's configured `PRESENCE_TTL_SECONDS`, `ASSET_GC_GRACE_SECONDS` and
  `RESERVATION_TTL_SECONDS` (`cloudflare/wrangler.pro-room.toml`), which the Worker lengthens for a
  file that needs longer at 0.5 Mbps (`uploadReservationTtlMs`, up to 60 min). Other ledgers keep their own
  values: Developer mutation and presence-close `IDEMPOTENCY_TTL_MS` (24 h), session-create and
  Developer command receipts 10 min.
- **Anchor tests:**
  - Ordering: `src/pro-room/__tests__/pro-room-receipt-timing.test.ts` (the window is at least
    twice the longest single-request window; playback covers twice one presence window plus one
    attempt over the whole presence clamp and the wrangler value; completion covers the GC grace;
    its copies of the Worker's accepted ranges for the presence window, GC grace and reservation
    lifetime are pinned against the Worker's own reading of them).
  - Supersession: in `src/pro-room/__tests__/pro-room-worker.test.ts`, "PRO browser receipt
    retention": "replays a same-key edit inside its window and fences it once the receipt is
    gone", "never copies a track twice when a copy is sent again after its window" and "keeps BOT
    Developer receipts for 24 hours so a late run of the same request adds nothing twice".
  - User pause/stop: n/a (server).
  - Teardown: "replays an unnamed completion until orphan cleanup collects its asset, then answers
    ASSET_NOT_FOUND", "releases a completion receipt as soon as a playlist names its asset",
    "replays a reservation while it is reserved and releases its receipt once the asset leaves
    reserved", "leaves no receipt once a delete commits, so a same-key resend answers
    ASSET_NOT_FOUND", "cuts receipts an earlier Worker kept for 24 hours to their window and
    persists the cut", "alarms and durably prunes idle idempotency and rate-limit ledgers at their
    deadlines" and, for the marker's receipt, "keeps a pending delete receipt fenced past its old
    TTL and rejects same-key reuse" and "finishes a pending delete on a full ledger and gives its
    slot back (%s)".
  - Visibility: "fences a playback command a frozen page sends again after its window".
  - Capacity and rollback shape: "lets a full ledger accept edits again one window later instead
    of one day", "takes far more than 256 edits from a busy room without filling the ledger",
    "deletes 300 files inside one window without filling the ledger", "uploads 200 small files
    inside one window without filling the ledger" and "keeps each browser receipt only as long as
    its request can be sent again".
  - Sender premises: `src/pro-room/__tests__/playlist-state-manager.test.ts` "refreshes and
    rebases once on a CAS conflict with a fresh key for the changed body",
    `src/pro-room/__tests__/media-transfer.test.ts` "retries only completion with the same
    body/key and reuses its ready result for append retries" and
    `src/pro-room/__tests__/runtime-server-playback.test.ts` "replays one lost playback response
    with the same idempotency key".
- **Status:** `owner-in-place`. Added with the receipt retention train, when the cut of longer
  receipts and the completion release became machines beside the ledger's own expiry. Train A
  extended the same owner (the reserve release, and the release of a finished delete's receipt in
  place of a final receipt) and added no machine.

### RO-54 Sign-in completion window text wait

- **Resource:** the text of the windows that stand alone, the sign-in completion window
  (`public/account-complete.html`), the missing page (`public/404.html`) and the service worker's
  offline page: their title, message and button label, which wait in no colour until the app's
  faces are ready, and the success window's self-close 250 ms after its completion message
  ([public-page font train report](public-page-fonts-2026-11-02.md) §13).
- **Current owners/flows:** two machines, kept on purpose:
  - the sheet `public/notice-window.css`: the 600 ms CSS animation `notice-text-wait`, which ends
    by itself (so the text shows without the script) and at once when the root carries
    `data-mxqr-fonts`;
  - the script: `loadNoticeFaces` of `browser/notice-window.ts`, bundled into
    `account-complete.js` and `notice-page.js`, sets that mark (`app` once the shared font sheets
    have loaded and `document.fonts` is ready, `device` at once if a sheet fails), and in the
    success window the close flow of `browser/classic-runtime/account-complete.ts` closes the
    window 250 ms after the message and sets `device` 200 ms after it, with whatever has loaded.
    The first mark wins.
- **Target single owner:** none, by design. The sheet's wait has to hold without the script. The
  success window's end of the wait has to run on its close's clock, because a CSS animation's
  clock starts at the first frame that draws it, not at the message: a 200 ms sheet wait under a
  success-only root mark, tried first in that train, left the text undrawn at the close in the
  WebKit e2e lane (the animation finished 200 ms after it began, and its colour held about 100 ms
  longer) and in Chromium when the first frame came 131 ms after the message. An earlier end, at
  100 ms while a shared sheet was still loading, was dropped in review: the app tab has often
  cached the faces while the sheets are not, so it drew a device face that the app's faces then
  replaced before the close.
- **Allowed requesters:** the sheets' `load` and `error` events and `document.fonts.ready`, through
  the script's one mark writer (`markFonts`).
- **Lifecycle operations:** mark the root (ends the wait); close the window (the success timer or
  the close button).
- **Deadline owner:** the sheet (600 ms) for every other window and wherever the script does not
  run; the success window's close flow (200 ms, then the 250 ms close) for that window.
- **Timing-constant home:** the sheet's `notice-text-wait 600ms`, and the 200 and 250 ms
  literals of the script, which imports only `browser/notice-window.ts`. `src/ui/__tests__/account-complete.test.ts` pins
  them: "keeps its text invisible until the faces are ready, 600ms at most", and "uses one refresh
  nonce across every successful popup completion channel" for the success window's two timeouts
  and its 200 ms end at least 50 ms before the close.
- **Anchor tests:**
  - Supersession (the first mark wins): `account-complete.test.ts` "shows its text at once in the
    device's fonts when a sheet cannot load", "shows the success copy before it closes itself when
    its sheets are late", "waits for the faces until 200 ms after the success message once its
    sheets are in" and "draws the success copy with the app faces when they are ready in time" (the
    faces' mark beats the end).
  - User pause/stop: n/a (the close button ends the window).
  - Teardown: n/a (the window closes).
  - Visibility: n/a (a hidden window draws nothing).
  - With the real sheet: `e2e/account-complete-fonts.test.ts` "shows its success copy before it
    closes itself when its shared sheets are slow", "... when its faces are slow" and "draws its
    success copy once, with the app faces, before it closes itself" (default suite and WebKit
    lane).
- **Status:** `accepted-exception`. Added with the success-window fix of that train, when the
  success close flow became a second machine on the text's wait beside the sheet.

### RO-55 Boot splash wordmark and loader

- **Resource:** the boot splash in `index.html` (`.boot-splash`): the drawing of its wordmark, its
  phase (`data-phase`: none, `loader` or `settled`), its loader, its fade over the app and its exit
  from rendering (`hidden`), and the reset screen's continuity stamp (`sessionStorage`
  `mxqr-boot-continuity`), which hands the reset screen's wordmark and loader to the next page
  ([App 9.0.48 train report](app-9-0-48-train-2026-11-15.md)), with the box that screen centres
  them in (`mxqr-boot-continuity-box`, the window's width and the screen's height), which keeps
  their place on a first screen iOS gives short by the home indicator strip
  ([App 9.0.51 train report](app-9-0-51-train-2026-11-16.md)), and, in the installed iOS app,
  the first open's marks: `data-boot-installed`, the splash's kept height
  `--boot-splash-height` and the hold `data-boot-hold` that keeps the splash over the app while
  iOS gives that first screen short ([App 9.0.53 train report](app-9-0-53-train-2026-11-16.md)),
  and the page's background under the splash there (the root's and body's background colours,
  which iOS paints the strip under that short first screen with, body's over the root's), held on
  the strip's colour while `data-boot-hold` lasts and raised with the splash (owner report
  2026-11-17: the app's background showed at the strip near the end of a refresh's boot; inferred
  cause: the app stylesheet had given html and body `--bg` under the still-held splash).
- **Current owners/flows:** two machines on the drawing and the phase, kept on purpose, two
  start-up steps that show and settle the splash after a reset, and the viewport owner that ends
  the installed app's hold:
  - the sheet `<style data-boot-splash>` in `index.html`: the mark's fade-in 0.3 s after the
    splash first styles, and without this release's runtime the whole wordmark at 1.8 s, the rise
    at 3.2 s and the loader's fade-in at 3.8 s; the 0.3 s fade over the app once
    `setup-boot-block` leaves the root or `boot-splash-released` or `setup-boot-failed` arrives;
    the freeze of everything inside at that release when this release's runtime never ran; the
    last-resort fade 5 s after `--setup-boot-failure-delay` (15 s without `fouc-cleanup.js`, which
    fails a boot open itself 15 s after its last file arrived and raises the variable to its 60 s
    last limit); and, for a settled splash, the final place and the whole wordmark at once. Every no-runtime rule keys on
    `data-boot-splash-runtime`, which only this release's runtime sets: on an update's first load
    an older release's service worker can still serve its own cached `wordmark-anim.js` (it sets
    `data-wordmark-runtime-ready` and waits for a start event nothing sends now), and that page
    keeps the fallbacks. The wordmark's and the loader's sizes are fixed lengths: WebKit renders
    nothing until a page holds over 32x32 px of fixed-size SVG or 200 text characters, and the
    splash has no text (an auto-width wordmark kept a slow first visit blank in WebKit). In the
    installed iOS app it also owns the root's background: `boot-splash-root-hold`, a 0 s forwards
    fill of `--boot-splash-strip` (the splash's installed colour, condition for condition), for
    exactly as long as `data-boot-hold` lasts, from the first frame and before any stylesheet;
    then `boot-splash-root-rise`, from that colour with no fill, keyed as the splash's rise (once
    nothing holds it, or boot fails), so, once the app stylesheet has applied, the page's
    background matches the splash on every frame and the stylesheet's own `var(--bg)` is back,
    following theme and contrast changes, once it ends. Both are animations because an animation
    outranks every normal declaration, and the
    build lowers `css/style.css`'s html background into selectors no plain rule here outranks.
    `css/style.css`'s `html[data-boot-installed] body { background-color: inherit }` in
    `@layer states` (which the lowering weighs above body's base and desktop backgrounds) lets
    body follow it: a static follower, not a machine;
  - the runtime `browser/classic-runtime/wordmark-anim.ts` (`wordmark-anim.js`, async, after the
    two start-up scripts): it reads the sheet's own clock (the mark's fade-in start, on the
    document timeline; navigation timing without the Web Animations API), draws the wordmark from
    0.3 s on it, sets `data-phase` once (`loader` when the drawing ends, at the fallback's own times
    when it arrives late, as the mark shows under reduced motion; `settled` behind a fallback that
    already rose), completes the wordmark of a splash already settled, stops the drawing where it
    is when the splash is released, and sets `hidden` once the splash's `boot-splash-out` or
    `boot-splash-fail-open` animation ends;
  - the head preflight `<script data-boot-preflight>` in `index.html` (App 9.0.49), the page's one
    inline script, allowed by its sha256 in the app documents' CSP (`src/core/boot-preflight.ts`,
    read by `cloudflare/app-worker.ts`) and pinned by that hash in `guard:authored-inline-js`; the
    localized build (`scripts/materialize-localized-html.mts`) refuses to write an app shell whose
    copy hashes otherwise, since its indentation stripping once changed those bytes.
    `bootstrap.js` runs from the top of `<body>`, after the splash, so the first paint came before
    it: a refresh showed one frame in the device's theme and one without the wordmark. Before that
    paint the preflight applies the stored theme to the root (the theme step of `bootstrap.js`
    applies the same one again) and, after a reset under 15 s ago, marks the root
    `data-boot-continued` and sets the loader's two phase variables from the wall clock; the sheet
    shows a marked splash in its settled place, loader running, from the first frame. From App
    9.0.51 it also reads the reset screen's box and, while this first screen is as wide and within
    64 px of its height (the installed iOS app's largest safe-area difference,
    `IOS_STANDALONE_SAFE_AREA_DELTA_MAX` in `src/core/platform.ts`, whose copy `boot-splash.test.ts`
    pins), sets `--boot-splash-height` (named `--boot-continued-height` until App 9.0.53), by
    which the sheet sizes a marked splash from the top, never shorter than its screen nor more
    than that window taller, and not where `css/desktop.css` scales body (from 2560 x 1280). From
    App 9.0.53, in the installed iOS app (`navigator.standalone` with an iPhone, iPad or iPod user
    agent or a touch screen, as `IS_IOS`: Safari 17 also reports standalone in a macOS Dock web
    app, where no strip shows), it marks the root `data-boot-installed`, which starts the splash
    on the strip's colour (#000000 dark, #ffffff light) and raises its background to the app's in
    0.3 s (`boot-splash-rise`) once nothing holds it, whether or not setup has released the splash
    yet (from the first frame when the preflight sets no hold), keeping that rise through the fade
    over the app, and keys the sheet's root hold and rise above, which keep the page's background
    with the splash;
    without a kept box it sets `--boot-splash-height` to the screen's height while this first
    screen is as wide as the screen and up to that 64 px shorter (that app's first open gets the
    same short first screen); and while the kept height is taller than this first screen it marks
    the root `data-boot-hold`, which keeps the sheet's release, fade and freeze rules from firing
    (a boot failure still releases) and keeps the runtime drawing. It never removes the stamp or
    the box, never ends the hold and never sets `data-phase`;
  - the viewport owner `src/core/platform.ts`, which reads and sets the installed app's heights,
    ends the hold (`endBootSplashHold`): in its installed-iOS height update once the first screen has
    grown to the kept height (`endBootSplashHoldOnceGrown`), at the latest with the boot window's
    end (`endBootingPhase`, the existing `boot-end` timer), and at once outside the installed iOS
    app. It owns that screen's height, so no other flow removes the attribute;
  - the start-up step `browser/classic-runtime/bootstrap.ts` (its fifth preflight, in order before
    the runtime and the app module): it removes the reset screen's box unread, and reads and
    removes the reset's stamp once (0 to 15 s old)
    and then sets `data-phase="settled"`, also on a root the head preflight marked (the stamp may
    be gone by then), and starts the splash's loader on the wall clock's phase (a negative delay)
    only when the preflight did not already phase it. The async runtime could not do this first in
    every engine (WebKit ran it after the app had taken the screen), and the runtime's tag comes
    after the start-up scripts, so it never starts a drawing on a page this step settles.
  - The reset screen of RO-23 (`src/core/session-reset.ts`) copies the splash's wordmark and
    loader into its own overlay (the page's static markup or one it builds), runs that loader on
    the wall clock's phase, writes the stamp in `showResetOverlay` and the box there and again just
    before `navigate()` (`rememberResetScreenBox`, only while the screen sits in the page's body and
    nothing is fullscreen, read through `getFullscreenElement` of RO-26; a fullscreen move forgets
    it, since a navigation ends element and document fullscreen alike), removes both in
    `releaseResetSurface` when its document stays, and leaves rendering once its own fade-out ends
    (`retireOverlayAfterFade`, on that transition's `finished`, no timer or listener).
- **Target single owner:** none, by design. The sheet has to show, raise and release the splash
  without the runtime, which loads async and may never arrive or arrive from an older release; the
  runtime has to time the drawing, which the sheet cannot, and is the only flow that can take the
  hidden splash out of rendering; the start-up step is the only flow sure to run before the app.
- **Allowed requesters:** setup's boot guard classes on the root (`setup-boot-block`,
  `boot-splash-released`, `setup-boot-failed`) release the splash; the reset screen writes and
  removes the stamp and the box.
- **Lifecycle operations:** mark the root continued and keep the reset screen's height (head
  preflight, before the first paint); in the installed iOS app, mark it installed, keep the
  screen's height and hold the splash over the app (head preflight), hold the page's background
  on the splash's colour while that hold lasts and raise it with the splash (sheet), and end the
  hold (`src/core/platform.ts`); set the phase (start-up step after a reset, else the
  runtime, once); stop or finish the drawing (runtime); fade (sheet); `hidden` after the fade
  (runtime); write and remove the stamp and the box (reset screen); read them (head preflight);
  read and remove the stamp, remove the box (start-up step).
- **Deadline owner:** the sheet for its fallback times and the last-resort fade; the runtime for
  the drawing's start on the sheet's clock, for the loader's rise 0.3 s after the drawing's end
  from its real start when no frame reports that end (a hidden tab), and for `hidden`
  `SPLASH_FADE + 100` ms after a runtime that arrives once the splash was already released;
  `src/core/platform.ts` for the hold's end (the root's background hold ends with it), at the
  latest its boot window's end.
- **Timing-constant home:** the sheet's animation times. The runtime's `SPLASH_MARK_DELAY` (300),
  `SPLASH_INK_FALLBACK` (1800), `SPLASH_RISE_FALLBACK` (3200) and `SPLASH_FADE` (300) copy them,
  because a classic runtime cannot import the page's sheet; the start-up step's `continuityKey`
  copies `BOOT_SPLASH_CONTINUITY_KEY` in `src/core/navigation-contract.ts`, the home of the
  next-document keys (RO-23), and its 15 s window is its own. The head preflight runs before any
  module and copies the stored theme's key from the theme step of `bootstrap.js`, the stamp's key,
  that 15 s window and the sheet's loader periods (1.568 s turn; 5.332 s arc layer, whose two
  wedges swing four times in it, so one phase serves the layer and both; the arc's variable keeps
  the name `--boot-splash-dash-delay` of the dash its turning parts replaced in App 9.0.50). The
  same two periods are exported by `src/ui/material-elastic-spinner.ts`
  (`MATERIAL_ELASTIC_TURN_PERIOD_MS`, `MATERIAL_ELASTIC_ARC_PERIOD_MS`), whose upload-row phase
  in `src/ui/playlist-view.ts` imports them; `material-elastic-spinner.test.ts` "keeps the
  periods the app phases its loaders by equal to the sheets" pins them to the app sheet.
  `src/core/__tests__/boot-splash.test.ts` "keeps the timings the runtime copies equal to the
  splash sheet" pins the four times and the key copy, and "keeps the copies it carries equal to
  their homes" pins the preflight's, among them both copies of the 64 px window and the hold's
  attribute in `platform.ts` and the runtime; `navigation-contract.test.ts` pins the key string.
  The root's background rise retypes the splash rise's 0.3 s ease-out in the same sheet, and
  `boot-splash.test.ts` "holds an installed app's page background on the strip's colour while the
  splash holds, and raises it with the splash" pins it to both of the splash's installed rise
  rules (and the root's four strip colours to the splash's and the refresh screen's).
  The header status's line motion (App 9.0.855, owner decisions 2026-12-06) fades a new second
  line in over the loader's fade, so `src/ui/toast.ts` copies that time, because a module cannot
  import the page's sheet: `STATUS_LINE_FADE_MS` (350) and `STATUS_LINE_FADE_EASING` (`ease-out`)
  from `boot-splash-spinner-in`. The loader's 0.6 s wait is not copied: the second line fades in
  from the start, so a count that moves between the lines never waits hidden. Its move no longer
  copies the splash's rise (App 9.0.856, owner decision 2026-12-06: the rise held the line still
  for 0.4 s after the text changed): `STATUS_LINE_MOVE_MS` (1000) and `STATUS_LINE_MOVE_EASING`
  (`cubic-bezier(0.08, 0.82, 0.17, 1)`) copy the status box's own entrance, the transform
  transition of `.header-loading-text` in `css/style.css`. `src/ui/__tests__/toast.test.ts`
  "matches the status box's entrance and the loader fade length" pins the move to that rule and
  the fade to the runtime phase's spinner rule. It only borrows the times: it is not a machine
  on the splash or on the status box.
- **Anchor tests:**
  - Supersession (the first release wins; a stamp counts once; this release's runtime only):
    `src/core/__tests__/wordmark-reveal-runtime.test.ts` "stops the drawing where it is when %s
    mid-draw, then leaves rendering after the fade", "leaves a splash the app already took as it
    stands, and still retires it", "leaves the final place bootstrap.js settled after an app reset,
    and never draws" and "marks itself apart from an older release runtime, so the sheet keeps its
    fallbacks for that one"; `boot-splash.test.ts` "settles the splash after a reset under 15 s
    ago, once, its loader on the wall clock's phase", "lets the splash draw after a stamp %s,
    and removes it", "settles a splash the head preflight already marked as continued, even once
    the stamp is gone, and leaves its loader phase alone", "marks a splash an app reset under 15 s
    ago continues, its loader on the wall clock's phase, and leaves the stamp to bootstrap.js" and
    "leaves the splash to draw after a stamp %s"; `src/core/__tests__/session-reset.test.ts`
    "stamps the next page as a
    continuation and clears the stamp when this page stays" and "keeps the stamp for the page a
    committed navigation opens, until this page returns". The box (App 9.0.51): `boot-splash.test.ts`
    "hands the sheet the reset screen's height for a first screen %s at the same width, and leaves
    its box to bootstrap.js", "lets a continued splash fill its own first screen after %s", "reads
    no box without a fresh stamp" and "removes the reset screen's box with %s (the head preflight
    already read it)"; `session-reset.test.ts` "the reset screen's box" (travels with the stamp,
    none from a fullscreen host, taken again just before the page leaves).
  - The installed app's first open (App 9.0.53): `boot-splash.test.ts` "gives an installed app's
    first screen the screen's height: %s", "lets the splash fill its own first screen %s", "leaves
    a macOS Dock web app to its own first screen: %s", "keeps the reset screen's height over the
    screen's in an installed app, and falls back to the screen's without a box" and "starts an
    installed app's splash on the strip's colour, and its refresh screen ends on it";
    `src/core/__tests__/platform.test.ts` "ends the boot splash's hold once the first screen has
    grown to its kept height", "ends the boot splash's hold at the boot end when the first screen
    never grows, on its existing timers" and "ends the boot splash's hold at once outside the
    installed iOS app"; `wordmark-reveal-runtime.test.ts` "keeps drawing while a short first
    screen holds the splash over the app, and stops where it is once the hold ends" and "never
    holds a splash boot failure releases"; `e2e/boot-splash.test.ts` "installed iOS app" (keeps
    the splash over the app while the first screen is short and fades it only once the hold ends;
    ends the hold with the boot window when the first screen never grows).
  - The installed app's page background (owner report 2026-11-17): `boot-splash.test.ts` "holds
    an installed app's page background on the strip's colour while the splash holds, and raises
    it with the splash"; `src/core/__tests__/legacy-tv-compatibility.test.ts` "lets the installed
    app's body take the root's background over every body background the build lowers, and leaves
    the root's animation to the splash sheet"; `e2e/boot-splash.test.ts` "installed iOS app"
    "keeps the page's background on the splash's colour while it holds, and raises it with the
    splash: %s" (first opens whose screen grows and never grows, and session refreshes in an app
    theme opposite to the device's, every frame from the splash's first to its last) and "boot
    splash" "keeps the page and the splash on the app's background outside the installed iOS app"
    (default suite and WebKit lane).
  - User pause/stop: n/a (the splash has no control); reduced motion: "settles safely on %s
    motion interruption" and "lets the loader join when %s before the drawing starts".
  - Teardown: "retires the splash after its last-resort fade"; `session-reset.test.ts` "takes the
    screen out of rendering once its own fade-out has ended, and back for the next show";
    `e2e/boot-splash.test.ts` "hands over to setup and leaves no animation running in the hidden
    splash" and "hands over %s too, frozen where it was" (no runtime, and an older release's
    runtime).
  - Visibility: "catches up after background suspension instead of stretching the animation",
    "lets the loader join just after the drawing when no frame reports its end" and "times the
    loader's late join from the real start, so a delayed start never rises mid-draw".
  - Clock: "counts from the splash's own CSS clock when it can read it".
  - With the real page: `e2e/boot-splash.test.ts` "renders frames while the start-up scripts are
    still loading" (WebKit's fixed-size SVG rule) and "session reset screen" (the page's own
    overlay, the stamp and the settled next page; since App 9.0.49 "a page a reset opens shows the
    stored theme and the settled splash from its first frame"), and `e2e/wordmark-reveal.test.ts`,
    default suite and WebKit lane.
- **Status:** `accepted-exception`. Added with the App 9.0.48 train, when the drawing runtime
  became a second machine on the splash beside its sheet. The App 9.0.49 train added the head
  preflight ahead of the start-up step, which still owns the stamp and the phase. The App 9.0.53
  train added the installed app's hold, which the head preflight marks and `platform.ts` alone
  ends. The fix for the owner's 2026-11-17 report put the installed app's page background under
  that same hold in the sheet (its hold and rise), with no new owner and no new timer.

### RO-56 Custom-scroll container user scrolling

- **Resource:** whether a `[data-custom-scroll]` container takes user scrolling: a touch pan and
  its fling or deceleration, the wheel and touchpad momentum, and keys. Its scroll position stays
  with its own records (RO-27 for the playlist body).
- **Current owners/flows:** two machines, kept apart on purpose:
  - the Android range lock `installAndroidRangeScrollFix` (`src/ui/player-controls.ts`): a count
    per `.tab-content`, inline `overflow-y: hidden` while a range input in it is touched, and the
    saved inline value back once the last touched range has no touch left or the controls' scope
    aborts;
  - the custom scrollbar's hold (`src/ui/custom-scrollbar.ts`, `setScrollHeld`). The bar sits
    outside its scroller, so a press on it cannot stop a glide the browser is still running on the
    list. From a press on the bar until that press ends, the container carries
    `data-custom-scroll-held` (`CUSTOM_SCROLL_HELD_ATTRIBUTE`), which the `@layer safety` rule in
    `css/style.css` turns into `overflow: hidden !important`; script still scrolls it, and the bar
    hands no wheel to a scroller it holds. The thumb's drag (mouse or finger), a mouse press on the
    empty part of the bar (which still jumps the list) and each finger on that part keep their own
    claims. Each ends on its mouseup, its finger's touchend or touchcancel, a touchcancel without
    touches, window blur, a later touchstart that no longer lists its finger or adds a contact
    under its identifier, or destroy, with no timer. The bar's layout counts its own held
    container as scrollable, so a relayout during a press keeps the bar and the drag, and letting
    go lays the bar out once more.
  - They write different channels, the inline value and the attribute, so a pane is not
    user-scrollable while either holds and neither release can undo the other.
- **Target single owner:** unchanged. If a third holder appears: one claim ledger with owner keys,
  as in RO-24.
- **Allowed requesters:** none beyond the two.
- **Lifecycle operations:** hold, release.
- **Deadline owner:** none (no timer).
- **Timing-constant home:** n/a.
- **Anchor tests:**
  - Supersession: `src/ui/__tests__/player-controls.test.ts` "keeps a pane unscrollable while
    either the range lock or the thumb holds it, in both orders", which runs the real sibling as
    [Before adding a flow](#before-adding-a-flow) step 7 requires; between the bar's own claims,
    `src/ui/__tests__/custom-scrollbar.test.ts` "holds while the thumb drag or a press on the empty
    part of the bar lasts, whichever ends first".
  - User pause/stop: n/a. The hold is the user's own press and ends with its release
    (`custom-scrollbar.test.ts` "holds its scroller still from a %s press on the thumb until the
    drag ends by %s", "holds its scroller still from a mouse press on the empty part of the bar
    until that press ends by %s" and "holds its scroller still from a finger on the empty part of
    the bar until that touch ends by %s").
  - Teardown: the destroy cases of those three rows.
  - Visibility: their blur cases, and for a touchend a blocker swallowed, "lets a held touch drag
    go when a later touch no longer lists its finger or adds a contact under its identifier, and
    keeps it while it does" and "keeps a finger hold on the bar through another finger, and lets
    go when its own finger lifts or is lost, even under a reused identifier".
  - The bar's layout: "keeps a held bar and its drag through every relayout while its scroller
    computes to overflow hidden", "keeps the bar through a relayout while a mouse press or a finger
    on its empty part holds its scroller" and "lays the bar out once its hold ends, so a scroller
    another holder keeps unscrollable loses its bar".
  - The wheel: "hands no wheel to a scroller its pressed bar holds, and hands the wheel over again
    once the press ends".
  - The rule: "turns the hold into overflow hidden in the safety layer, which no inline overflow
    outranks".
  - With the real stylesheet: `e2e/custom-scrollbar-timeline.test.ts` "custom scrollbar hold while
    the bar is pressed" and the three hold rows of "custom scrollbar under a finger". In Chromium a
    wheel stream the engine keeps delivering stands in for touchpad momentum, to the list or, for a
    flick that began over the bar, to the bar. Both lanes read the computed overflow while a mouse
    or a finger holds the thumb or the bar, and keep the bar through the layout that a press on its
    empty part starts after the list has rested under the pointer.
- **Status:** `accepted-exception`, by design: a primary record like RO-11, RO-54 and RO-55, with
  no parent. Added with the hold, when it became a second machine beside the Android range lock on
  the `.tab-content` panes that carry `data-custom-scroll` (the scroller in compact landscape and
  in the desktop Play tab).
- **Revisit when:** a third machine needs to stop user scrolling, either machine moves onto the
  other's channel, or any code writes an inline `!important` overflow on a custom-scroll container,
  which would outrank the hold.

### RO-57 Public status check ledger

- **Resource:** the status check ledger, the `mxqr_status_checks` table in the admin metrics D1
  database (`cloudflare/admin-metrics.status-checks.migration.sql`, also at the end of the schema
  baseline): one row per status row (`website`, `rooms`, `connection`, `pro`) and 15-minute
  slot, with the result (`o` passed, `p` failed, `m` during maintenance; a slot without a row
  reads `n` and is never stored), its reason, `checked_at`, the source (`cron` or `browser`) and
  the GitHub run id; and the public `/api/status` answer derived from it, which the `/status`
  page (`browser/classic-runtime/status-page.ts`) polls. Public status page, App 9.0.845.
- **Current owners/flows:** `recordStatusChecks` and `pruneStatusChecks` in
  `cloudflare/status-store.ts` are the single writer. The upsert keeps the newer `checked_at` of
  two results for one slot inside the statement, so a late cron run, a browser report and a run
  delivered again converge in any order, and every row is checked against
  `cloudflare/status-contract.ts` before it is bound and again when it is read back. Two
  machines write through it, each its own rows (`STATUS_COMPONENT_SCHEDULE`) in its own slots
  (`statusSlotAt`):
  - the App cron: `scheduled()` in `cloudflare/app-worker.ts` awaits `runStatusServerChecks`
    (`cloudflare/status-checks.ts`) on exactly `STATUS_SERVER_CRON`, after the maintenance read
    and before the maintenance return, with the helpers `statusServerCheckDeps` passes in. It
    checks `rooms` with two internal signaling bridge sessions through the release smoke's
    sequence, on a room code it claimed first, and `pro` with a read-only bootstrap of the
    built-in canary room through the PRO front door. It records each row as soon as its check
    finishes, then prunes rows older than `STATUS_RESULT_RETENTION_MS`. While maintenance is on
    (enabled, and the control plane answered) it records both rows as `m` in one write, prunes,
    and claims, opens and reads nothing; a control-plane outage runs the checks. Without the
    admin database it does nothing;
  - the browser monitor's report: `.github/workflows/status-monitor.yml` runs
    `scripts/status-browser-monitor.ts`, and the script posts its `website` and `connection`
    results to `handleStatusReport` (`cloudflare/status-ops.ts`, on `STATUS_REPORT_PATH`) with a
    GitHub Actions OIDC token that `STATUS_REPORT_POLICY` pins to that workflow on main, without
    an environment claim. The route records in the browser slot the run started in, with
    `checked_at` from the App Worker's clock, records both rows as `m` while maintenance is
    active, and records no row for a skipped check. The App binds it to `recordStatusReport`,
    which rejects without the ledger, so the route answers 503. The job has one starter and one
    fallback (App 9.0.846). The starter is the App's minute cron: in a minute of
    `STATUS_BROWSER_CHECK_MINUTES` (`isStatusDispatchMinute` on the event's `scheduledTime`;
    a null cron or a missing time never starts it), `scheduled()` in
    `cloudflare/app-worker.ts` hands `dispatchStatusMonitor` (`cloudflare/status-dispatch.ts`,
    bound in `statusDispatchDeps`) to `ctx.waitUntil`, before the maintenance read and its
    return, since the job records maintenance marks itself. It sends one GitHub
    `workflow_dispatch` request for `STATUS_MONITOR_WORKFLOW_FILE` on `STATUS_MONITOR_BRANCH`
    with the Worker secret `MXQR_STATUS_MONITOR_DISPATCH_TOKEN`, follows no redirect, never
    retries within a cron run and never rejects; without the token it sends nothing and warns
    once per isolate (keyed by the env, like `servedAppBuildByAssets`). The fallback is the
    workflow's own schedule, `STATUS_BROWSER_CRON`, whose events GitHub delivers hours late for
    this repository or drops. A late scheduled run is one more real check of the slot it
    starts in, where the newest `checked_at` wins, and the workflow's own concurrency group
    (nothing cancelled in progress) runs one monitor at a time.

  The reader is `handleStatusApi` (`cloudflare/status-api.ts`). It reads the retained rows
  through `readStatusChecks`, the maintenance state itself (the route is on the maintenance
  bypass, which skips the gate's refresh) and the status note, and builds the answer with
  `buildStatusPayload` (`cloudflare/status-payload.ts`), which decides from its `nowMs` which
  slots show, when a row has a problem and when it reads Not checked; no writer stores `n` marks
  or failure counts. The colo edge cache keeps an answer for `STATUS_EDGE_CACHE_TTL_S` when all
  three reads succeeded, and for `STATUS_EDGE_CACHE_DEGRADED_TTL_S` otherwise, never over a body
  already cached; it is a reader's cache, not a writer. The note has its own single
  writer (`handleAdminStatusNote` through `updateStatusNoteControl`, on its own named
  service-control object, `STATUS_NOTE_CONTROL_OBJECT_NAME`, with its expiry checked when read)
  and needs no record.

  The rooms checks open real Standard rooms. The signaling room object (`MusixquareRoom` in
  `cloudflare/signaling-worker.ts`) is the single owner of the status probe claim and flag that
  keep those rooms out of the public room count. `handleInternalStatusProbeClaim`, on the
  binding-only route `STATUS_PROBE_CLAIM_INTERNAL_PATH`, stores a claim inside the Standard
  admission queue and only for an idle room: it first ends an epoch whose reclaim grace has
  passed, then refuses a room with a secret (live or in its reclaim grace), with a live or
  pending host, or in quarantine. `consumeStatusProbeClaim`, which `completeHostAccept` calls for
  a new room, turns a valid claim into the epoch's probe flag and drops an expired or malformed
  one; `completeGuestAccept` reads the flag, and `clearRoomMeta` deletes it with the epoch. A
  probe room records `status_probe_room_opened` and `status_probe_guest_joined` instead of the
  counted `room_opened` and `guest_joined`, and no `standard_room_expired`. The claim and the
  flag have their own storage keys, so `RoomMeta` keeps its exact keys; an older signaling Worker
  ignores those keys and answers the claim with 404, and then no check opens a room. Requesters
  go through `claimStatusProbeRoom` (`cloudflare/status-probe-claim.ts`), which the App binds in
  `claimStatusProbe` for the cron and for the monitor's claim route `handleStatusClaim`
  (`STATUS_CLAIM_PATH`, behind the maintenance gate). The monitor's `ClaimGate`
  (`scripts/lib/status-browser-monitor-lib.mts`) holds every host transport of its test room
  until that route granted the code.

- **Target single owner:** reached. A new writer goes through `recordStatusChecks`, and retention
  through `pruneStatusChecks`; nothing else writes the table. A new claim goes through
  `claimStatusProbeRoom`.
- **Allowed requesters:** writes from `runStatusServerChecks` (bound in `statusServerCheckDeps`)
  and `handleStatusReport` (bound to `recordStatusReport`), both in `cloudflare/app-worker.ts`;
  the prune only from the cron; reads through `handleStatusApi` (bound in `statusApiDeps`).
  Readers of the answer: the `/status` page and the monitor's preflight
  (`classifyStatusPreflight`): without an answer of schema `STATUS_SCHEMA_VERSION` the monitor
  opens no browser, and during maintenance it only reports maintenance. No answer or a server
  error is read once more after `STATUS_MONITOR_SECOND_LOOK_DELAY_MS`
  (`readSettledStatusPreflight`); if it stays, the page itself is down, and the run fails unless
  the last run that checked had already found the same (`outageAlreadyReported`, which reads the
  workflow's own earlier runs and stores nothing). Beside that read the
  preflight reads the App build production serves; while it differs from the checkout's
  (`compareServedAppBuild`), the monitor reports a failed check as skipped
  (`resultForServedBuild`), since its checks follow main's App. Claims from the cron's rooms
  check and from `handleStatusClaim`. Starts of the browser job: `dispatchStatusMonitor` from
  the minute cron only (bound in `statusDispatchDeps`), the workflow's schedule as the
  fallback, and a manual dispatch.
- **Lifecycle operations:** record a result in its slot (the newer `checked_at` wins), mark
  maintenance, prune at 48 hours, read the retained window, derive each row's state when read;
  claim a code, consume a claim into the epoch's flag, drop an expired or malformed claim, clear
  the flag with the epoch.
- **Deadline owner:** none of its own: a row turns stale when it is read. `runStatusServerChecks`
  owns one deadline per cron run, `STATUS_ROOMS_CHECK_DEADLINE_MS` from its start, which every
  awaited step races; a check it cuts records no row. The App hands each bridge close of the
  status cron to `ctx.waitUntil`, so a close the deadline no longer awaits still reaches the
  bridge, whose lease is the backstop. The dispatch that starts the browser job owns one
  bound, `STATUS_DISPATCH_TIMEOUT_MS` from the request, aborts the request at it and clears its
  timer on every path; the next browser check minute is its only retry. The browser job is
  bounded by its `timeout-minutes`
  (`STATUS_BROWSER_JOB_TIMEOUT_MINUTES`) and each claim by `STATUS_BROWSER_CLAIM_TIMEOUT_MS`; the
  report route refuses a run that started more than `STATUS_REPORT_MAX_AGE_MS` before its clock
  or more than `STATUS_REPORT_MAX_FUTURE_SKEW_MS` after it. The reader, `handleStatusApi`, owns
  the deadline of its ledger read: it races `readStatusChecks` against
  `STATUS_API_READ_TIMEOUT_MS`, clears that timer on every path and drops a read that ends
  later; a read still running at the bound counts as failed (every row `results_unavailable`).
  Its maintenance and note reads are service-control calls, each bounded by
  `SERVICE_CONTROL_READ_TIMEOUT_MS` in `cloudflare/service-maintenance.ts` (the maintenance read
  makes at most two), so the answer comes before the page's own fetch timeout
  (`STATUS_FETCH_TIMEOUT_MS` in `status-page.ts`) ends. The report route's write has no bound of
  its own beyond D1's, and an answer built around a failed read is cached only for
  `STATUS_EDGE_CACHE_DEGRADED_TTL_S`. The probe claim and flag have no timer or alarm: their
  expiry is checked when they are read.
- **Timing-constant home:** `cloudflare/status-contract.ts`: the schedule
  (`STATUS_CHECK_INTERVAL_MINUTES`, `STATUS_SERVER_CHECK_MINUTES`, `STATUS_BROWSER_CHECK_MINUTES`,
  `STATUS_SERVER_CRON`, `STATUS_BROWSER_CRON` and `statusSlotAt`), the result policy
  (`STATUS_PROBLEM_AFTER_FAILURES`, `STATUS_STALE_AFTER_MINUTES`, `STATUS_RECENT_SLOTS`),
  `STATUS_RESULT_RETENTION_MS`, `STATUS_EDGE_CACHE_TTL_S`, `STATUS_EDGE_CACHE_DEGRADED_TTL_S`, the
  reader's ledger read bound `STATUS_API_READ_TIMEOUT_MS` (5 s), the report window, the
  budgets of the server checks and the browser job, the dispatch bound
  `STATUS_DISPATCH_TIMEOUT_MS` (15 s, above GitHub's own 10-second processing limit), and the
  dispatched workflow's file and branch (`STATUS_MONITOR_WORKFLOW_FILE`,
  `STATUS_MONITOR_BRANCH`, from which `STATUS_MONITOR_WORKFLOW_REF` is built). Beside the code
  they bound: the bridge call
  bounds `STANDARD_SIGNALING_BRIDGE_CALL_TIMEOUT_MS` (5 s) and
  `STANDARD_SIGNALING_BRIDGE_POLL_TIMEOUT_MS` (18 s) in `cloudflare/app-worker.ts`, shared with
  the public bridge route; the claim and flag lifetimes `STATUS_PROBE_CLAIM_TTL_MS` (120 s) and
  `STATUS_PROBE_ROOM_TTL_MS` (30 min) in `cloudflare/signaling-worker.ts`; the monitor's own
  `STATUS_MONITOR_REQUEST_TIMEOUT_MS`, `STATUS_MONITOR_SECOND_LOOK_DELAY_MS`,
  `STATUS_MONITOR_REPORT_RETRY_DELAY_MS`,
  `STATUS_MONITOR_CONNECTION_BUDGET_MS`, `STATUS_MONITOR_DIALOG_WAIT_MS`, the chat step's
  `STATUS_MONITOR_CHAT_SEND_ATTEMPTS` and `STATUS_MONITOR_CHAT_RESEND_AFTER_MS`, and
  `STATUS_MONITOR_TOKEN_REFRESH_MARGIN_MS` in `scripts/lib/status-browser-monitor-lib.mts`; the
  bound of every service-control call, `SERVICE_CONTROL_READ_TIMEOUT_MS` (2 s), in
  `cloudflare/service-maintenance.ts`; the page's own refresh and fetch timeout
  (`STATUS_FETCH_TIMEOUT_MS`, 15 s) in `status-page.ts`. Copies that cannot import the
  contract are pinned by `src/core/__tests__/status-policy-parity.test.ts`: "keeps the App cron
  trigger and the monitor workflow on the contract schedule" (the cron in
  `cloudflare/wrangler.app.toml`, the workflow cron and job timeout), "starts the browser job
  from the App minute cron at the browser minutes, on a workflow GitHub can dispatch" (the
  dispatch minutes against `STATUS_BROWSER_CHECK_MINUTES`, the one dispatch call on the
  minute cron, the workflow file, its `workflow_dispatch` trigger without inputs, its branch,
  and the repository in `STATUS_MONITOR_WORKFLOW_REF` against
  `MUSIXQUARE_GITHUB_REPOSITORY`), "keeps the page runtime and
  the dev server fixture route on the contract and the API" (the page's path, schema, slot
  count, rows, states and marks, against what `buildStatusPayload` sends), "keeps the page copy
  and the share card on the contract policy" (`.workshop/status/status.html` and the
  `og-status.png` tagline), "keeps every page fixture on the contract policy and the API shape"
  (`e2e/fixtures/status/`, with the API's UTC times in `toISOString` form) and "keeps
  signaling's claim route and status probe events on the contract and the admin metrics". The
  same suite pins the monitor's report and claim bodies to `cloudflare/status-ops.ts` ("keeps the
  browser monitor's report and claim bodies on the ops routes' wire contract"), the order
  between the contract's budgets and the bridge, claim and flag bounds ("fits the rooms check
  inside the bridge bounds and the probe claim and flag lifetimes"), and the reader's bounds
  below the page's fetch timeout ("bounds every read behind /api/status below the page's fetch
  timeout": `STATUS_API_READ_TIMEOUT_MS` and two `SERVICE_CONTROL_READ_TIMEOUT_MS` calls).
  `src/core/__tests__/status-browser-monitor.test.ts` pins the chat step's values ("fits every
  send and its wait in one step, apart by more than the App double-send guard"): the attempts
  times the resend wait within `STATUS_BROWSER_STEP_TIMEOUT_MS`, the resend wait above the
  double-send guard of `sendChatMessage` (`src/ui/chat.ts`), and the attempts within the host's
  `CHAT_RATE_BURST` (`src/chat/protocol.ts`).
- **Anchor tests:**
  - Supersession: `src/core/__tests__/status-store-sqlite.test.ts` "keeps the newest checked_at
    for a slot in every arrival order".
  - User pause/stop: n/a (server). Maintenance is the operator's pause:
    `src/core/__tests__/status-checks.test.ts` "marks both rows maintenance and claims, opens and
    reads nothing while maintenance is %s", `src/core/__tests__/status-worker-routes.test.ts`
    "records maintenance marks and claims, opens and reads nothing while maintenance is on" and
    `src/core/__tests__/status-ops.test.ts` "records maintenance marks for both rows while
    maintenance is %s". The browser job's start does not pause with maintenance, so that job
    records the marks: `status-worker-routes.test.ts` "dispatches whether or not maintenance is
    on (maintenance %s); the other minute jobs stop at its return".
  - Start of the browser job (App minute cron, schedule as fallback):
    `src/core/__tests__/status-dispatch.test.ts` "asks GitHub once to start status-monitor.yml on
    main, with exactly this request", "classifies HTTP %i %j as %s, warns once and sends
    nothing more", "gives up at STATUS_DISPATCH_TIMEOUT_MS, aborts the request and clears its
    timer", "drops an answer that arrives after the bound unread" and "sends no request and
    arms no timer with %s"; `status-worker-routes.test.ts` "asks GitHub once at :%s on the
    minute cron to start the monitor, deferred", "never dispatches on %s", "sends nothing
    without the token and warns about it once per isolate" and "lets scheduled() return while
    GitHub hangs, then ends the request at its bound".
  - Teardown: `src/core/__tests__/status-payload.test.ts` "turns a row stale once its newest
    passed or failed check is older than 30 minutes"; `status-checks.test.ts` "settles by the
    deadline when every dependency hangs, and an interrupted check records no row";
    `src/core/__tests__/status-api.test.ts` "answers results_unavailable at the bound when the
    ledger read hangs, and caches it only briefly" and "drops a ledger read that %s after the
    bound";
    `status-store-sqlite.test.ts` "prunes rows before the boundary and keeps the boundary slot";
    for the flag, `src/network/transport/__tests__/cloudflare-signaling-worker.test.ts` "skips
    the expiry of a status probe room at its %s and counts the next real room".
  - Visibility: n/a for the server; the page's aging in `src/core/__tests__/status-page.test.ts`
    "ages an open page toward not checked and never back to normal".
  - Interleaving, with the real sibling: `status-worker-routes.test.ts` "interleaves cron results
    and browser reports, keeping the newest result of each slot" (the real cron and report route
    on one ledger, with a write held on each side).
  - Outage of the page itself: `src/core/__tests__/status-browser-monitor.test.ts` "looks a second
    time after a pause before production counts as unreachable" and "ends %s with exit code %i".
  - Never counted: `cloudflare-signaling-worker.test.ts` "records a pre-claimed room and its guest
    as status probe events, never as counted ones" and "refuses a status probe claim while a
    host is pending, live or in its reclaim grace";
    `src/core/__tests__/lifetime-room-metrics-sqlite.test.ts` "keeps status probe rooms and
    guests out of the lifetime totals and daily increments";
    `src/core/__tests__/status-browser-monitor.test.ts` "holds a host socket, with no server
    connection, until the claim answers".
- **Status:** `owner-in-place`. Added with App 9.0.845 / v845, when the browser monitor's report
  route became a second writer on the ledger beside the App cron. With App 9.0.846 / v846 the
  App's minute cron became the browser job's starter and the workflow's schedule its fallback;
  the ledger's writers and its single owner did not change.

### RO-58 Service maintenance state, isolate view

- **Resource:** the global maintenance state in the main service-control object
  (`MusixquareServiceControl`, `cloudflare/service-control-object.ts`: enabled, revision, request
  journal and history), and each isolate's view of it: the `ServiceStatusCache` per control
  binding in `cloudflare/service-maintenance.ts`, which holds the last canonical state
  (`canonicalValue`, whose revision never goes back), the newest settled read's answer, its expiry
  and why it failed (`value`, `expiresAt`, `lastReadFailure`), the shared read in flight and when
  it started (`refresh`, `refreshVersion`, `refreshStartedAt`) and the mutation fences
  (`activeMutationGeneration`, `uncertainMutations`). Fail-static PRO gates, App 9.0.850 / v850
  train.
- **Current owners/flows:** the object owns the stored state, and its one writer is
  `updateServiceMaintenance` from the App's admin routes. `cloudflare/service-maintenance.ts` is
  the single owner of the isolate view: nothing else caches the state, times a read or holds a
  refresh. Inside it:
  - the read, `readServiceMaintenance`: answers from the cache while it is fresh, otherwise joins
    the isolate's shared read or starts one bounded read, shared through `refresh` when the caller
    names an owner (`context`). A shared read is trusted only for
    `SERVICE_CONTROL_SHARED_READ_MAX_MS`: an older one was kept by an owner that can no longer
    settle it, and is dropped so that the next reader starts a new read. A shared read that workerd
    rejects because its owner ended is dropped too, and the reader reads once more instead of
    throwing. A failed read is cached as the unavailable state for the same window, with its reason
    (`timeout`, `error`, `status`, `invalid`);
  - the settled look, `readSettledServiceMaintenance`: the newest settled answer however old,
    without waiting for a read or starting one; no answer yet, a failed read and a fence all read
    as closed;
  - the mutation fence: while a local `updateServiceMaintenance` is in flight, or its outcome is
    unknown, every gate of the isolate stays closed, until a read past the revision it expected
    reconciles it. The App's admin route hands the change to `ctx.waitUntil`, so it finishes when
    the admin page closes. A change that still runs after `SERVICE_CONTROL_MUTATION_MAX_MS` lost its
    request and becomes one with an unknown outcome, so that reads start again. An unknown outcome
    is given up as never stored once a read that started more than
    `SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS` after the change still finds the stored state
    unchanged. The in-room announcement's cache in the same module drops its own fence after
    `SERVICE_CONTROL_MUTATION_MAX_MS` too.

  Three gates read the view, each with its own rule:
  - blocking and fail-closed, `readServiceMaintenance` and `gateServiceMaintenance`: the Standard
    signaling paths (the edge, the room object's fetch gate, frames and alarms), the remote-share
    and Developer API Workers, the PRO room object's background work and its alarm, and signaling's
    `recordMetric`. The PRO room object's background work waits for this read only outside its
    mutation queue; inside the queue it re-checks with the settled look, so a slow control read
    never holds the heartbeats queued behind it (the heartbeat durability flush, the alarm
    maintenance retry, `settlePresenceBroadcast`, and the asset and playback duration probes). A
    re-check that reads closed skips the work and leaves it dirty for its existing retry;
  - the App's public gate, `readCachedServiceMaintenance` in `cloudflare/app-worker.ts`: answers
    from the last canonical state, starts a refresh owned by `ctx.waitUntil` and detached from the
    request, and admits in a cold isolate;
  - fail-static, for in-session PRO traffic (owner decision 2026-12-01: when the state cannot be
    read in time, serve from the last known one), `readFailStaticServiceMaintenance` and
    `gateFailStaticServiceMaintenance`. With a last known canonical state it never waits and never
    refuses because a refresh failed: it answers from that state at once and, once the cache has
    expired, starts the shared refresh without waiting for it, so the requests after a refresh that
    sees maintenance are refused. It refuses only when that state says maintenance, while a
    mutation is fenced, or in an isolate with no known state whose bounded first read fails
    (`cancelled` when that read is rejected because its owner could not keep it; the next request
    reads again). Its callers are the PRO front door (`default.fetch` in
    `cloudflare/pro-room-worker.ts`, owned by `ctx`), the PRO room object's `fetch` (owned by its
    `maintenanceReadOwner`), and in `cloudflare/signaling-worker.ts` the PRO realtime frames and
    the room object's fetch gate for PRO socket upgrades and room broadcasts (both through
    `readProSessionMaintenance`, owned by the object's `maintenanceReadOwner`) and the edge gate for
    PRO socket upgrades (`gateProEdgeMaintenance`, owned by `ctx`). The edge's outer gate is
    Standard-only; the PRO gate is the first step of its PRO branch, before the ticket and the rate
    decision, so the Standard hot path still reaches one Service-Control call
    (`scripts/check-standard-room-hot-path.mts`).

  The PRO room object also reads when the last maintenance ended (`serviceMaintenanceEndedAtMs`, the
  stored time in the last canonical state). It takes no heartbeat during maintenance, so a presence
  and an account identity lease are counted again from that end (`silenceEndsAtMs` in
  `cloudflare/pro-room-worker.ts`). The App's gate and the two fail-static gates behind it can each
  refuse one more heartbeat after the end, when no other request refreshes them, so a presence gets
  its lifetime and three heartbeat intervals (`MAINTENANCE_END_REFUSED_HEARTBEATS_MS`). A device
  that really left stays in the room that long after the end, 90 s in production.

  Diagnostics: `maintenanceGateDiagnostic` in `cloudflare/pro-room-diagnostics.ts` turns a
  fail-static read into `maintenance_unavailable` (a refusal without a usable state, with its
  reason), `maintenance_stale_refused` (a refusal on a last known maintenance state whose newest
  refresh failed, so maintenance may have been switched off since; a failure with its reason) or
  `maintenance_stale` (a request admitted from the last known state after a failed refresh, which
  the earlier fail-closed rule refused or held; counted per reason without spending the failures'
  detail budget). Maintenance that the newest read answered stays silent. The PRO front and the
  signaling edge report through their isolate reporters (scopes `front` and `signaling_edge`), the
  room objects through their own. Signaling counts every PRO socket its gate closes as
  `pro_realtime_maintenance_closed`, with the detail `pro_realtime_maintenance_closed_unavailable`
  when no state could be used and `pro_realtime_maintenance_closed_stale` when the state was
  stale; `recordMetric` writes that one event while maintenance reads as enabled, when it skips
  every other. The edge writes no metric: `recordMetric` would add a blocking read and a D1 write
  to every refusal.

- **Target single owner:** reached. A new gate uses one of the three reads, and work inside a
  serialized queue re-checks with the settled look; nothing else keeps a maintenance cache, a
  refresh or a timer.
- **Allowed requesters:** the readers above; writes only through `updateServiceMaintenance`.
- **Lifecycle operations:** read (blocking, cached or fail-static), re-check from the newest
  settled answer, refresh in the background, share a read in flight, drop a shared read that
  outlived its span or that workerd rejected, cache a failed read for one window, fence and
  reconcile a mutation.
- **Deadline owner:** `fetchServiceControlResponse` bounds every control call by
  `SERVICE_CONTROL_READ_TIMEOUT_MS`; a status read makes at most two calls (the versioned `HEAD`,
  then a `GET` to an older object). `SERVICE_CONTROL_SHARED_READ_MAX_MS` bounds how long an
  isolate trusts its shared read: those two calls and a 1 s margin. A Durable Object owner
  (`maintenanceReadOwner`, whose `waitUntil` keeps nothing alive) does not keep a read alive across
  an object reset, and a reset in flight leaves a read whose own deadline never runs; past the
  bound the next reader drops it and starts a new one. This adds no steady requests: an extra read
  follows only an abandoned one. The cached and fail-static gates own no deadline: the cached gate
  never waits, and the fail-static gate waits only for a cold isolate's first read.
- **Timing-constant home:** `cloudflare/service-maintenance.ts`: `SERVICE_CONTROL_CACHE_TTL_MS`
  (1 s, how long an answer or a failed read is reused), `SERVICE_CONTROL_READ_TIMEOUT_MS` (2 s per
  call), `SERVICE_CONTROL_SHARED_READ_MAX_MS` (5 s, derived from the call timeout),
  `SERVICE_CONTROL_MUTATION_MAX_MS` (7 s, derived from the call timeout),
  `SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS` (45 s, past the 30 s the runtime gives a request's
  background work) and `SERVICE_CONTROL_EDGE_PROPAGATION_MS` (2 s, the operator view's grace, not
  a propagation bound). Callers import none of them; tests import the call timeout, the shared
  read's bound and the two of the fence.
- **Anchor tests:**
  - Supersession: `src/core/__tests__/service-maintenance.test.ts` "never lets an older status
    read reopen maintenance after a mutation", "keeps public cached reads closed when a status read
    overtakes an ambiguous mutation", "never reopens while a local maintenance mutation is in
    flight or uncertain", "reads the stored state again after a maintenance change lost its
    request", "follows an unchanged stored state once an unknown change can no longer arrive" and
    "applies a refresh that sees maintenance switched on to the next request".
  - User pause/stop: n/a (server). Maintenance is the operator's pause: "keeps refusing without
    waiting while the last known state says maintenance";
    `src/pro-room/__tests__/pro-room-do-diagnostics.test.ts` "serves front heartbeats from the
    last known state while a refresh fails, and refuses once a refresh sees maintenance", "serves
    an in-session room heartbeat from the last known state after a failed refresh" and "names a
    front refusal that rests on an old maintenance state after a failed refresh";
    `src/network/transport/__tests__/cloudflare-signaling-worker.test.ts` "answers PRO frames from
    the last known maintenance state while a refresh fails, and closes once a refresh sees
    maintenance".
  - Teardown (a cold isolate after a deploy or an eviction, or an owner reset mid-read): "refuses a
    cold isolate whose bounded first read fails (%s) and names why", "refuses a cold isolate whose
    first read its owner could not keep, then answers from that read", "drops a shared refresh its
    owner can no longer settle once it outlives its longest span", "lets a blocking reader read
    again instead of joining a shared refresh past its span" and "lets the App's cached gate ask for
    a new refresh once a shared one outlives its span"; `pro-room-do-diagnostics.test.ts` "names
    why a cold front refused, and keeps refusing only for the failure cache";
    `src/core/__tests__/worker-shared-read-lifetime.test.ts` (workerd) "recovers %s reads after
    cancellation with ownership=%s", "drops a refresh whose room object was reset in flight once it
    outlives its span, so another room closes on maintenance" and "lets a blocking reader in
    another room read again instead of throwing on a refresh its owner abandoned".
  - Visibility: n/a.
  - One read per isolate: "shares one refresh among concurrent requests of an isolate", and the
    room object's stale burst in "serves an in-session room heartbeat from the last known state
    after a failed refresh". In workerd, with the real PRO front behind an App-like proxy:
    `worker-shared-read-lifetime.test.ts` "serves the PRO front from the last known maintenance
    state while its owned refresh stalls" (the refresh its request's `waitUntil` keeps outlives
    the response, times out on its own, and a later one that sees maintenance closes the gate).
  - No wait inside a queue: "answers the newest settled read without waiting for or starting a
    read"; `pro-room-do-diagnostics.test.ts` "lets a queued heartbeat pass a flush whose
    maintenance re-check would wait for a stalled read" and "keeps a queued flush closed when a
    refresh that sees maintenance lands before its turn".
  - Scope, with the real sibling gates: `cloudflare-signaling-worker.test.ts` "admits PRO socket
    upgrades and room broadcasts from the last known state, while Standard admission still fails
    closed", "admits a PRO socket upgrade at the edge from the last known state" and "names why a
    cold edge refused a PRO socket upgrade, and writes no metric";
    `src/core/__tests__/standard-room-hot-path-policy.test.ts` "rejects a fail-static maintenance
    read on the standard WebSocket path"; the closes it counts: "counts a PRO socket the
    maintenance gate closes for %s, while maintenance reads as enabled" and "counts a PRO socket
    closed on an old maintenance state after a failed refresh apart, and names why".
- **Status:** `owner-in-place`. Added with the App 9.0.850 / v850 train, when the fail-static PRO
  gates, with their own refresh in the background, became the third reading machine on the view
  beside the blocking read and the App's cached gate. In the same train the shared read got its
  bound, the PRO room's in-queue re-checks stopped waiting for a read, and the edge's PRO gate moved
  into its PRO branch with its own reporter.

### RO-59 App font sheets and the start screen's faces

- **Resource:** the app's font sheets (`src/i18n/app-font-contract.ts`), each declared by one link,
  and the faces the start screen's text is drawn with.
- **Current owners/flows:** two, kept on purpose:
  - the font owner `src/i18n/locale-fonts.ts`, with one loader per sheet
    (`src/i18n/retryable-stylesheet.ts`): it declares every sheet, bounds, retries and abandons
    each attempt, and declares a sheet again when a face failed;
  - the page's first script (`browser/classic-runtime/bootstrap.ts`, block 6): on a page the
    service worker controls it links the sheets the last visit's start screen was drawn with and
    loads the faces its text used, before the app module arrives. The owner leaves it that list
    (`src/i18n/first-screen-fonts.ts`, `localStorage['musixquare-first-screen-fonts']`), which
    counts for one app build, page language and set of browser languages and is written once for
    each.
- **Target single owner:** `locale-fonts.ts`. The first script is its early hand: it adds a link and
  asks once. It has no timer, retry or state, and removes a link whose request fails. The worker's
  cache need not hold the sheets (a first visit's load before it takes control), so a link can be
  slow or stall. It is a print sheet until it has loaded: WebKit runs no later script of the page
  while a sheet that applies is pending, and the owner, whose deadline bounds the link, would never
  arrive.
- **Allowed requesters:** the owner's phases, retries and explicit requests, as its header lists
  them; the first script once per page.
- **Lifecycle operations:** a loader's first attempt follows a link it finds in the page instead of
  importing the sheet, because Vite's preloader takes any link it finds for a loaded one. When that
  link fails, the same attempt imports the sheet. `abandon()` removes the followed link, and the
  next attempt imports. `redeclare()` clones it like any other.
- **Deadline owner:** the font owner. An early link counts against the deadline of the loader's
  first attempt from the moment the loader follows it.
- **Timing-constant home:** `src/i18n/font-loading-policy.ts`. The first script has none.
- **Anchor tests:**
  - Hand-over: `retryable-stylesheet.test.ts` "follows a link the first script added instead of
    importing the sheet", "imports the sheet in the same attempt when the first script's link
    fails", "abandons a stalled link of the first script, and its late failure starts nothing".
  - No held-back page: `first-screen-fonts-bootstrap.test.ts` "holds nothing back while a sheet is on
    its way, and applies it once it is there"; in the browsers, `e2e/font-second-visit.test.ts`
    "starts the app while the early sheets stall".
  - The list: `first-screen-fonts-bootstrap.test.ts` runs the shipped script on a list the app's own
    code wrote, which pins the script's copy of the key and of what the list counts for;
    `first-screen-fonts.test.ts` "stays as it is for its build and languages, whatever a later visit
    shows"; `locale-fonts.test.ts` "waits for the faces that only the layout after the last sheet
    asks for", "leaves the start screen's sheets and faces for the next visit once it
    ends and they have loaded" and "leaves nothing when it ends only after the idle prefetch has
    begun".
  - User pause/stop, teardown and visibility: n/a for the first script; the owner's are in
    `locale-fonts.test.ts`.
  - With the real sheets: `e2e/font-second-visit.test.ts` (default suite and WebKit lane).
- **Status:** `accepted-exception`, by design. Added with the first script's block: the owner arrives
  after the start screen has drawn, so without it the text showed in device fonts and moved twice on
  every visit.

## Checked side flows without a record

The survey also checked these and found one owner with a side flow (WEAK) or a single owner. They
get a record only if a change adds a second machine:

- Signaling socket reconnect (`src/network/peer.ts` outer loop, pre-admission retry in
  `cloudflare-signaling.ts`), partitioned by admission. The provider owns the current
  guest admission's explicit `ROOM_EXPIRED` reason; the existing outer loop reads
  that eligibility and cancels its retry on the provider notification. This is
  not another retry machine. After its five attempts the same loop, in the same
  timer slot, goes on with one quiet attempt every 30 to 60 s for a Standard host
  and for a guest with an open host connection
  ([contract](signaling-liveness.md#decision)). RTC liveness remains with RO-15, and explicit new
  admission uses the existing page-navigation owner (Phase 3 batch, 2026-10-24;
  [contract](signaling-liveness.md#explicit-standard-room-expiry)). A refusal below
  the App build floor (`app-update-required`, forced update, train 9.0.14) is a
  permanent guest admission refusal: the provider marks the admission `authFailed`
  as for `guest-reconnect-denied`, live channel or not, the same outer loop reads it
  and reopens nothing, and the forced update dialog (RO-22) takes over.
- Transport RTC configuration (TURN): three writers, last write wins; the pre-admission retry
  passes no expiry (self-healing).
- Seek slider drag (`src/ui/range-drag.ts` and `src/ui/seekbar.ts`): two cooperating layers,
  accepted by owner decision O7 ([known-accepted #19](../known-accepted.md)). `cancelSeekGesture`
  does not call `cancelRangeDrag` on purpose; `seekbar.test.ts` "rejects every value of a drag
  whose seek permission is revoked mid-drag, then accepts a fresh accessibility seek" shows no
  seek, one denial and the authoritative position after every move, so the fix-lane candidate is
  closed.
- Guest join attempt (`src/network/guest.ts`): one owner. Back on the setup screens cancels it
  through `cancelPendingSessionSetup` (`src/network/peer.ts`), which calls
  `invalidateGuestJoinAttempt`; a PRO entry ends with the page navigation its Back makes.
- PRO Durable Object alarm (`scheduleAlarm`) and the signaling Durable Object alarms: single owners
  with side hints.
- Page view transitions (`animateTransition()` in `src/ui/dom.ts`, checked 2026-11-28 for PR #650):
  one owner runs one native transition at a time and holds its batch, its running update, its
  release frame (one frame after `finished`, at once on a hidden page) and its deadline
  (`VIEW_TRANSITION_DEADLINE_MS`). The only requester of its waiting work (`afterViewTransitions`)
  is the host QR loading spinner's reveal in `src/ui/setup-host-invite.ts`, which keeps only the
  cancel handle. The fade-out pause helper (`pauseSetupQrSpinnerAfterHide`, shared by the host and
  guest QR spinners) lives in `src/ui/setup-qr-spinner.ts`. `setHostInviteLoading` (host, along
  with the reveal) and `setGuestQrScanBusy` (guest) each cancel their own spinner's pending pause.
  `src/ui/setup-qr-spinner.ts` also reads the view-transition mark (`in-view-transition`) to pause
  the guest spinner at once inside a transition, and `src/ui/custom-scrollbar.ts` only reads
  `isInsideViewTransitionUpdate`. The RO-30 Back guard waits for closing windows to settle before
  it re-arms (`whenBackSurfaceSettled`), and a window that closes during a transition settles with
  that transition, so the deadline also bounds that wait. Anchor tests: `tab-transitions.test.ts`
  (one transition at a time, the deadline, a closing window settled at the deadline, a hidden
  page), `setup-host-invite.test.ts` and `setup-host-recovery.test.ts` (the spinner waits for the
  step's transition on the Host tap and on Retry). A second module with pending or timer state on
  these transitions or their waiting work needs a record.
- PRO entry operations on the Start screen (`runEntryOperation` in `src/pro-room/setup-flow.ts`,
  checked 2026-12-01 for the App 9.0.850 train): one owner holds each operation's 20 s deadline
  (`PRO_ROOM_ENTRY_OPERATION_TIMEOUT_MS`) and, since that train (owner decision 2026-12-01), the
  bootstrap read's automatic retry of a transient failure (no answer, 502 `PRO_ROOM_API_UNAVAILABLE`,
  503 `SERVICE_MAINTENANCE_STATUS_UNAVAILABLE`, `ACCOUNT_AUTHORITY_UNAVAILABLE` or
  `PRO_ROOM_REGISTRY_UNAVAILABLE`): at most twice,
  each after a random 1 to 3 s, inside that deadline, and only while a whole read still fits in what
  is left of it (`PRO_ROOM_READ_RETRY_MIN_ATTEMPT_MS`, one request answered within the App's wait for
  the PRO room Worker, `PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS`, home `cloudflare/app-worker.ts`, which
  the App bundle cannot import; the copy in `setup-flow.ts` is pinned by the `setup-flow.test.ts` row
  "keeps its copy of the App wait for the PRO room Worker equal to the App Worker value"). A cookie
  resume and an admission are not retried: each is a whole entry (the entry request and, when its
  answer brought none, the ticket request, each answered within the App's wait, then the signaling socket's open, which the bridge allows up
  to its `SOCKET_OPEN_TIMEOUT_MS` of 15 s), 25 s in the worst case and more than the deadline, and a
  retry that the deadline cut after its presence entry committed would send the fenced close and
  revoke the cookie session. An admission answered 409 `SESSION_REPLAY_UNAVAILABLE` (its request ID
  names a session the room has closed) is not a retry either: the entry goes on once as a new admission
  with its own request ID and deadline. A one-time claim keeps its own retry dialog, and the 750 ms
  grace retry of an answer that the presence is active elsewhere stays as it was. Anchor tests:
  `setup-flow.test.ts` "PRO entry retries after a transient failure" (the read retry rows, "lets a
  bootstrap read retry only while one request still fits", and the rows that leave a cookie resume
  and an admission to the existing error without a retry) and "PRO entry retry through the session
  controller" (one entry attempt, no fenced close). The in-room re-entry after an expired presence
  (`recoverTerminalSession` in `src/pro-room/runtime.ts`, RO-29) runs in a room, never beside a Start
  screen entry of the same tab. A second machine on an entry operation needs a record.
- PRO next-track download after a network loss (`src/pro-room/runtime.ts`, checked 2026-12-26):
  `schedulePreload` (`src/storage/preload.ts`) stays the one owner of what is downloaded ahead and
  when. A next-track download that failed is owed to the network's next return
  (`retryPreloadAfterNetworkReturn`: the control channel opened, window `online`, or a heartbeat
  answered after a failed one, all RO-29), which asks that owner for one new pass; a return that
  came before the download gave up counts too. It has no timer and no request of its own, and one
  return starts at most one download. Anchor tests: `runtime-preload.test.ts` "a next-track download
  that the network ended".
- PRO playback clock recovery (`src/pro-room/playback-controller.ts`, checked 2026-12-03 on `main`
  `b7a04911`): the controller is the one owner of what follows a missed playback clock wait, and
  `cancelClockRequests` ends both of its steps (a newer revision, a control-channel recovery, a
  room change or a stop). A COMMIT whose wait (`PLAYBACK_COMMIT_CLOCK_WAIT_MS`) missed gets one
  forced heartbeat 250 ms later per revision (`retryClockRecovery`). A running snapshot restore
  whose own wait (`PLAYBACK_RECONCILIATION_CLOCK_WAIT_MS`) missed, for a checkpoint this device has
  not started, is owed to the first clock sample the connection already scheduled
  (`restoreAtFirstClockSample`, found after App 9.0.852: before, the device waited for the next
  presence heartbeat, up to 15 s). That is one passive acquisition at a time, with no request of its
  own, for at most `PRO_ROOM_CLOCK_WAIT_MAX_MS` (home `src/pro-room/network-bridge.ts`, the cap of
  every clock wait); at the sample it restores the canonical snapshot as the next heartbeat would.
  Without a channel both waits end at once, so the runtime restores the accepted snapshot when a
  rebuilt channel opens after a spent recovery budget (RO-29), and that restore waits here. The presence heartbeat (RO-29) stays the long-term path. Anchor tests: `network-bridge.test.ts`
  "a running restore that missed its clock wait" (the first sample restores with no heartbeat or
  clock request of its own; the room's checkpoint at that sample; a newer live COMMIT plays
  instead; nothing after a stop or a room change; nothing past the longest wait; a COMMIT's miss
  through its recovery heartbeat), `playback-snapshot-share-ownership.test.ts` "does not restore at
  the first clock sample once a share went live while the missed restore waited for it" and
  `runtime-entry-readiness.test.ts` "starts the track download at the first clock sample after the
  entry and first heartbeat restores missed the clock, with no heartbeat of its own". A second
  machine on a missed playback clock wait needs a record.

## Before adding a flow

For a new recovery, retry, timeout, watchdog or lifecycle flow:

1. Find the resource's record. Call or extend its owner; hold no pending, generation or timer
   state outside it. If no record fits, add one in the same change when your flow becomes the
   second machine on that resource, including a resource listed under
   [Checked side flows without a record](#checked-side-flows-without-a-record). A flow that is its
   resource's only owner needs no record.
2. Give each attempt one deadline. If a retry ladder's longest delay exceeds a watchdog on the same
   slot, decide which owns the deadline and write it in the record.
3. Check the flow against every other machine in the record: an explicit user pause or stop, a
   hidden page, teardown and room-kind switches, the sibling chain's timers, re-entry while an
   attempt is pending.
4. When restoring audio, mute or play, read the same desired-state function as the sibling path,
   and check the Standard and PRO copies.
5. Order catch branches abort, cancel, known, unknown.
6. Import timing from the record's home and derive mirrored values from the named constant; never
   retype them. Where a runtime cannot import, pin the copy with a parity test named in the
   record.
7. Add a failing interleaving test that runs the real sibling instead of mocking it.

## Resource-ownership guard

`scripts/check-resource-ownership.mts` runs in CI as `node scripts/check-resource-ownership.mts`
over production code in `src/` and `cloudflare/`. It walks the TypeScript syntax tree, so comments
and unrelated strings never count, and every baseline is an exact count or list with a reason:

1. **Registry parity:** the ID block against the record headings, each record's **Status** field,
   the index rows and the record IDs the guard names, as listed under
   [Machine-readable ID list](#machine-readable-id-list); and the `Resource owner:` headers.
2. **Guarded page state, per file:** `inert` writes, page-lock claims and walks over the body's
   children (RO-24), aria-hidden writes in page-lock files, Fullscreen request methods and
   Fullscreen exit methods, the latter only in `src/core/fullscreen.ts` (RO-26), history entry
   writes (RO-30), navigation through `location` (RO-23) and `SKIP_WAITING` sends (RO-22).
3. **Worker callers, per function:** the `/internal/realtime/v1/broadcast` endpoint anywhere in
   production code (RO-07) and `readProRoomFileDuration` in `cloudflare/` (RO-08; the app's
   local-file parse in `src/pro-room/upload-duration.ts` is outside that resource).
4. **One deadline owner per PRO SFU attempt** (RO-04, principle 2): the subscriber retry maximum
   stays below the guest receive watchdog (the receive slot's since Phase 5 C4-2; its
   `SYSTEM_AUDIO_RECEIVE_TIMEOUT_MS` is read from `src/network/system-audio-media.ts`), or the PRO
   SFU reception start passes `deadline: 'route'` (`receiveWatchdog: false` before Phase 5 C4-6).
   Armed `beginTrustedSystemAudioReception` starts (any use without the literal
   `{ deadline: 'route' }`) are an exact list per function.
5. **Copied timing constants** inside the files a record names as its timing home (principle 4):
   same-named constants, identical numeric tuples and shared timing objects form a triaged list.
   A home that holds one named export per value (`src/youtube/constants.ts` for RO-02, RO-03 and
   RO-12 since Phase 6 6A, `src/audio/context-protocol.ts` for RO-01 since Phase 7 7A-2) takes
   part in the same-name check with every numeric constant, whatever its suffix, and its values
   count together as one timing object, so a re-typed object elsewhere in the contract that
   shares five or more of them is a copy too. That YouTube start contract covers `constants.ts`,
   `iframe-audio.ts`, `arm-steps.ts` (since Phase 6 6C-4, with no timing of its own),
   `zero-start-recovery.ts` (since 6D-1, likewise, both recoveries since 6D-2), `zero-start.ts`,
   `authority-arm.ts`, `player.ts` and `iframe.ts` in `src/youtube/`; the AudioContext one covers
   `context-protocol.ts`, `context.ts` and `context-recovery.ts` in `src/audio/`, and
   `src/app.ts` (the recovery dialog's waits moved into the owner in Phase 7 7C-2; `app.ts` stays
   listed, so a copy of one declared there is still caught). Constants that share only a value
   are report-only, because round values such as
   1 s, 15 s and 30 s recur across different contracts; `--report` lists them.
6. **AudioContext native calls, per file:** `resume()` and `suspend()` (RO-01, RO-44): since
   Phase 7 7C-4 `src/audio/context.ts` 3, `src/audio/context-recovery.ts` 4 (the ledger's suspend,
   the recovery resume and the retired-suspend cleanup's resume moved there with their code) and
   `src/audio/ui-sounds.ts` 2. Beside it,
   since Phase 7 T1, **indirect AudioContext resume callers, per file** (RO-01): uses
   of the functions of `src/audio/context.ts` that call native `resume()` for
   whoever calls them, in every file, that home included (a wrapper exported there would hide its
   callers): `ensureRunning`, `restartAudioContextFromGesture` and `probeAudioContextHealth` (which
   resumes when its caller passes `attemptResume: true`, a required choice since Phase 7 7A-4),
   none of which the home calls, and from Phase 7 7B until 7C-4 the three that 7B-4 and 7B-5
   route both owners' native calls through: the recovery resume `requestAudioContextResume`, the
   retired-suspend cleanup `requestRetiredAudioContextSuspendCleanup` (resume callers) and the
   suspend ledger's `requestAudioContextSuspend` (suspend callers). The match is by name: a call, a
   namespace member, the function passed on or placed in an object, a string key
   (`context['ensureRunning']`) and a rename (an import or export specifier, a destructuring),
   whose own calls then go uncounted, and a local function with one of these names counts too.
   Exact on 2026-11-02 (main `cd8eaf47`) and again on 2026-11-04 (main `34dbe592`, App 9.0.36):
   `ensureRunning` 4
   (`src/audio/engine.ts` 2, `src/player/decode.ts` 1, `src/player/transport.ts` 1),
   `restartAudioContextFromGesture` 2 (`src/app.ts`, `src/audio/context-recovery.ts`) and
   `probeAudioContextHealth` 5 (`src/app.ts`, `src/audio/context-recovery.ts`,
   `src/audio/output-health.ts`, `src/player/media-session.ts`, `src/player/transport.ts`). Since
   Phase 7 7B-5 `restartAudioContextFromGesture` is 1 (`src/app.ts`): the playback-scope owner's
   gesture resume goes through the one recovery resume in `src/audio/context.ts`, which calls
   native `resume()` itself (CHECK 6). On the 7B code (2026-11-05) the three wrappers have
   `requestAudioContextResume` 2 (`src/audio/context.ts`, the play-request gesture resume;
   `src/audio/context-recovery.ts`, the playback scope's gesture and automatic resumes),
   `requestRetiredAudioContextSuspendCleanup` 4 (`context.ts` 3, `context-recovery.ts` 1, the
   binding's late suspend) and `requestAudioContextSuspend` 4 (`context.ts` 3,
   `context-recovery.ts` 1, the playback scope's preparation). Since 7C-4 (2026-11-08) they are
   module-private in `src/audio/context-recovery.ts`, where no other production file can call them, so their
   entries and the guard's suspend-caller report are gone.
   Phase 7 moves the dialog, Media Session and transport callers into the owner and lowers these
   counts in each step's change; a count that rises in `context-recovery.ts` updates RO-01 and
   RO-44 in the same change. Since 7C-1 (2026-11-07) `probeAudioContextHealth` is still 5, with
   `src/audio/context-recovery.ts` 2 and `src/player/media-session.ts` none: the lock-screen
   PLAY's clock check runs in the owner's gesture recovery. Since 7C-2 (2026-11-07)
   `restartAudioContextFromGesture` is still 1, in `src/audio/context-recovery.ts` and none in
   `src/app.ts`, and `probeAudioContextHealth` still 5, with `context-recovery.ts` 3 and `app.ts`
   none: the recovery dialog's tap runs in the owner. Since 7C-3 (2026-11-08)
   `probeAudioContextHealth` is 4, with `src/player/transport.ts` none and `context-recovery.ts`
   still 3: a local-file PLAY's foreground clock check runs in the owner through the probe the
   dialog's check uses. Since 7C-5 (2026-11-08) `probeAudioContextHealth` is 2, with
   `context-recovery.ts` 1: the owner's automatic clock check and its second step use that same
   no-resume probe. `initAudio`, which reaches `ensureRunning` through the engine, is reported only (12
   uses on both dates: 11 calls, mostly the system-audio routes and the file paths, and the
   development debug object), because a ratchet there would rub every system-audio change.
   `--report` lists every counted use and every `initAudio` use with its function.
7. **Developer API authority fence writers, per function** (RO-25): a string or template literal
   that inserts into, replaces into, updates or deletes from
   `mxqr_developer_api_room_authority_fences`, or names it in any other way (a bare table name can
   become the target of template-built SQL such as the decommission's `DELETE FROM ${table}`), is
   allowed only in `revokeDeveloperApiKeysForAuthorityChange`, `clearDeveloperApiAuthorityFence`
   and the PRO room's `deleteDeveloperRoomData` loop list. Reads (FROM or JOIN) and qualified
   columns do not count; the match ignores case, and a literal holding the name's tail
   (`authority_fences`) outside a full name counts too.
8. **Header loader default holder writers, per file** (RO-47): `showLoader()` and `updateLoader()`
   calls in `src/` whose holder ID is missing or can be undefined write the `_default` holder of
   `src/ui/toast.ts`, which belongs to the foreground media load. An ID can be undefined when it is
   `undefined` or `void`, a conditional or `??` / `||` with such a branch, or a name that one of its
   declarations in the same file can leave undefined (an optional parameter, a `let` with no value,
   or any of these as its value); names match across the file, not by scope. Shows, hides and
   progress ticks all count; calls with a named holder do not.
9. **System-audio receive slot writers, per file** (RO-04, Phase 5 prep): in `src/`,
   `setSystemAudioReceiving` value uses (calls or the setter passed on); `claimPlaybackOwner`
   value uses unless the call's first argument is a string literal other than `'system-audio'`
   (a computed owner or a passed-on claim counts); reads of `.input` on a receiver named
   `widener`; and raw `'systemAudio.isReceiving'` writes (a `setState()` call or an object-literal
   key such as a `batchSetState` reset) outside `src/player/ownership.ts`, the setter's home. The
   widener match is by name, so a widener held under another name is not seen, and neither is a
   call through a renamed import of the setter or the claim
   (`import { setSystemAudioReceiving as … }`). The counts are
   final since Phase 5 C4-8: only the receive slot writes, beside the sharer's own claim, the file
   playback route's widener input and the `leaveSession` reset; no route adapter has an entry.
10. **System-audio media tuning home, per file** (RO-04, Phase 5 C4-1): in the system-audio route
    files (`src/network/system-audio-*.ts` and `src/network/pro-system-audio-*.ts`), writes of
    `playoutDelayHint` or `maxBitrate` (an assignment or an object-literal key) and string
    literals naming `stun.cloudflare.com` stay in `src/network/system-audio-media.ts`. The eager
    STUN entries in `src/network/peer.ts` and `src/network/standard-room-prerequisites.ts` are
    out of scope, because importing the deferred home there would pull it into the first load.
11. **YouTube iframe audio writes, per file** (RO-12, Phase 6 T1): in `src/`, `mute()`,
    `unMute()` and `setVolume()` calls on a receiver, the iframe API's methods (a bare `mute()`
    is a local function and does not count; an optional call such as `player.unMute?.()` does,
    and so does a computed key that is a string literal, a conditional of them or a `const`
    holding one, such as `player[muted ? 'mute' : 'unMute']()`, once per call). The match is by
    name, so a write through a helper counts once, inside the helper; each allowlist reason names
    the helpers whose callers write without a count of their own (see RO-12). CHECK 11 does not
    see other computed keys (one read from a parameter, for example), destructured methods
    (`const { mute } = player`) or methods called through `.call()` or `.bind()`; none exists
    in `src/` today. Phase 6 lowers the counts as one iframe-audio owner takes the writes; the
    iOS prime `unMute()`, which must stay inside the gesture call stack, and the retained
    player's hard-mute proof stay. Since Phase 6 6A-4 the verified restores write through
    `writeYouTubeAudio` in `src/youtube/iframe-audio.ts` (32 calls, from 44), since 6C-2 the
    App's own writes (the volume write, the PRO pause gate and the PRO direct commit) through its
    `applyYouTubeAudio` and `enforceYouTubePauseGate` (26 calls), and since 6C-4 the hard mute of
    the zero-start run and the PRO arm through `waitForYouTubeHardMute` in
    `src/youtube/arm-steps.ts` and their warm pairs through `writeYouTubeAudio` (20 calls). Since
    6D-1 the guest recovery's two mutes count in its own file, `src/youtube/zero-start-recovery.ts`,
    and since 6D-2 the host legacy recovery's mute there too (still 20 calls: `player.ts` 1,
    `zero-start-recovery.ts` 3). `--report` lists every counted call with its function.
12. **Cross-file YouTube start-timer reads and clears, per file** (RO-02, Phase 6 T1): in
    `src/youtube/`, `getManagedTimer()` and `clearManagedTimer()` calls on a start timer (the
    list in RO-02) that the same file does not set with `setManagedTimer()`. A call counts once
    per start timer it can take (since Phase 6 6A; once per call before), so a name list handed
    to an array method (`names.some((name) => getManagedTimer(name) !== null)`,
    `names.some(getManagedTimer)`) counts each of its names. Names resolve from the syntax tree
    alone:
    - a string literal, and both sides of a conditional, `??` or `||`;
    - a `const` initialised with one: in the file (matched by name, not by scope, and only when
      every binding of that name in the file resolves), imported by name, re-exported (an
      export list or `export *`) or read through a namespace import (`offsets.NAME`); a for-of
      `const` takes the names of the list it loops over;
    - a callback's first parameter when the callback goes to a method of a name list, and
      otherwise a parameter annotated with a string literal or a union of them
      (`setStateActionTimer` in `sync.ts` sets both state-action timers that way); a type alias
      in the annotation does not resolve;
    - name lists: array literals (with spreads), `Object.freeze()`, `Array.from()`,
      `new Set()`, `filter()`, `slice()`, `concat()` and the other subset methods of a list, and
      `const`s holding one.

    A template or `+` concatenation whose static text cannot spell a start timer, such as the
    per-peer `` `yt-late-join-rendezvous-${peerId}` ``, names no start timer. Fails closed, with no
    allowance: a `getManagedTimer()`, `clearManagedTimer()` or `setManagedTimer()` call in
    `src/youtube/` whose name does not resolve (`UNRESOLVED TIMER NAME`, for example a
    parameter typed `string`, a `let` or a template that can spell a start timer); another name
    for those functions, that is a renamed import or export, a destructuring rename, or any
    value use other than a query or clear handed to a name list's method
    (`TIMER FUNCTION ALIAS`); and a start timer set by a `src/youtube/` file other than its
    listed setters, or no longer set by one of them (`START TIMER SET`). On 2026-10-31 none of
    these fires: all 210 timer calls in `src/youtube/` resolve (209 after Phase 6 6A-1, 207
    after 6A-2, 205 after 6A-4, 192 after 6D-1 and 187 after 6D-2, whose recoveries each wait
    through one schedule and one clear `player.ts` hands them; the five templates name per-peer
    timers) and
    nothing renames or passes on the timer functions.
    `--report` lists every counted call with its names and function.

    Since Phase 6 6B-2 every start-ownership reader asks the start ledger
    (`src/youtube/start-ownership.ts`), and CHECK 12 keeps it so (RO-02):
    - **Start-owner facade uses, per file:** in `src/`, references to the zero-start run's
      ownership facades (the `isYouTubeZeroStart*` exports of `src/youtube/zero-start.ts`)
      outside that file: calls, values, namespace members and re-exports, each once. Exact: only
      the run claim's registration in `src/youtube/player.ts` (2 on 2026-11-01). `--report`
      lists each use with its function.
    - **Start-run snapshot reads, per file:** in `src/`, references to the run's snapshot reads
      (`getYouTubeZeroStartSnapshot` and `getYouTubeZeroStartPendingCanonicalPosition`, exported
      by `zero-start.ts` beside its facades) outside that file, counted as the facade uses are.
      Exact: only `src/youtube/player.ts`, the start owners' composition point (8 on
      2026-11-01). `--report` lists each read with its function.
    - **Ledger composites, per `file :: function`:** statements outside the ledger that ask two
      or more start claims: calls of the `isYouTubeStart*` exports imported from the ledger's
      exact path (by name or through a namespace), of a claim's own public query
      (`isYouTubeAutoSyncPending` from `src/youtube/player-runtime-bridge.ts` and
      `proYouTubeAuthorityOwnsHardMute` from `src/youtube/iframe.ts`, in their home or
      imported), of a function `player.ts` registers as a claim query, and `getManagedTimer()`
      reads of `'yt-auto-sync'`, the legacy rendezvous's timer. The statement is the nearest
      enclosing one, so a `||`, `&&` or `??` chain, a comparison such as `=== true`, a
      `Boolean()` wrapper, an array of answers and both branches of a `?:` count together, an
      expression-bodied arrow counts with its statement, and a registration's arguments count as
      none. Exact: the seek's mid-sync check, `src/youtube/player.ts :: seekYouTubeFromApp`
      (1, its `isYouTubeStartSyncOwned` and `'yt-auto-sync'` read). Each entry also lists the
      claims its statements ask, a ledger query by its name and a claim query or timer read by
      its claim's kind (`isYouTubeStartSyncOwned` and `legacy-rendezvous` here, through the
      timer or either of the legacy claim's queries), so an allowed statement cannot take
      another claim. `--report` lists each.
    - **Fail closed, with no allowance:** an exported `isYouTubeZeroStart*` binding or a facade
      re-export outside `zero-start.ts`, the zero-start namespace used as a value or the module
      imported dynamically (`START OWNER FACADE`); a re-exported snapshot read
      (`START RUN SNAPSHOT`); such a statement in a function without an entry, or one in a
      function with an entry that asks other claims than the entry lists (`LEDGER COMPOSITE`);
      a ledger export re-exported, passed on as a value or imported
      dynamically (`LEDGER ALIAS`); in the ledger, a runtime import, a timer or scheduling name
      (the managed timer functions, `setTimeout`, `setInterval`, `queueMicrotask`,
      `requestAnimationFrame`, `addEventListener`, `Promise` and the like), a module-level
      binding other than `START_CLAIM_KINDS` (a `const` list of string literals) and `claims` (an
      empty `Map`), a module-level class, enum or namespace, a write (an assignment, `++`, `--`
      or `delete`) outside a function-local binding, `claims` changed (`set`, `delete`, `clear`)
      outside `registerYouTubeStartClaim` or passed on as a value, or a claim registration of its
      own (`LEDGER PURITY`); `registerYouTubeStartClaim` called outside `src/youtube/player.ts`,
      outside a top-level statement, with a computed kind, for a kind already registered, or
      passed on, a kind that a derived query decides with no such registration in `player.ts`
      (the ledger answers false for a kind with no claim, so its readers would never see that
      owner; on 2026-11-01 `standard-run`, `standard-recovery`, `legacy-rendezvous` and
      `pro-arm`), and a derived query (an exported `isYouTubeStart*` binding of the ledger) that
      does not return one call on one list of decisions, one per claim kind, so its decided
      kinds cannot be read (`START CLAIM REGISTRATION`); in `src/` outside `src/youtube/`, a
      `getManagedTimer()`, `clearManagedTimer()` or `setManagedTimer()` call whose name resolves
      to a start timer (`START TIMER OUTSIDE src/youtube`; there a name that does not resolve is
      not seen); and, since Phase 6 6C, the iframe audio owner's parking hold
      (`registerYouTubeAudioHolds` in `src/youtube/iframe-audio.ts`, RO-12), which a later call
      replaces and which holds nothing before the first, called anywhere but one top-level
      statement of `src/youtube/player.ts` (the owner included), called there again or not at
      all, or handed on: re-exported, used as a value, the owner's namespace used as a value, or
      the owner imported dynamically, and in the owner a write to the parking slots (`isParked`,
      `enforceParking`) other than the two assignments in `registerYouTubeAudioHolds` (whoever
      calls the writing function), or a slot used as a value or exported
      (`AUDIO HOLD REGISTRATION`); and the owner's PRO pause gate: `holdYouTubePauseGate`,
      `releaseYouTubePauseGate` or `clearYouTubePauseGate` called outside `src/youtube/player.ts`
      (the owner included), re-exported, used as a value or called through the owner's
      namespace there, or the gate token written outside those three (`PAUSE GATE WRITERS`). On
      2026-11-02 none of these fires.

The requesters of `scheduleSessionReset` and `scheduleDocumentReload`, and each page navigation
sink by function, are checked by `scripts/check-navigation-sinks.mts` (RO-23, Phase 2 C6-14).

Not checked yet: callers of the other records' lifecycle operations (YouTube player commands
other than the iframe audio writes of CHECK 11, `claimPlaybackOwner` with a literal owner other
than `'system-audio'`), receivers resolved by type (RO-44), module-level lifecycle slots
(RO-45), timer names outside CHECK 12's start-timer set (for example the two `'ended-advance-*'`
timers that `src/player/ended-advance.ts` arms, reads and clears), timer names outside
`src/youtube/` that do not resolve, a helper outside `src/youtube/` that takes a timer name and
calls the timer functions for a `src/youtube/` caller, the nameless `clearAllManagedTimers` in `leaveSession`,
start claims combined across statements (through a variable, or a local helper that asks a
ledger or claim query, as `sync.ts`'s small-drift sample asks the timeline hold beside
`isCurrentStateAction` and `isGuestYouTubeTransitionPending`) or through a claim query called on
its owner's instance (the PRO arm's `ownsHardMute()` inside `iframe.ts`), what each counted
snapshot read in `player.ts` derives, shared phase unions, duplicated helper names, "mirrors" copy-marker
comments, registered timings retyped as literals in requester files, and header loader holder
IDs read from a property, a call or another module (RO-47). Until then, review those by hand
against each record.

## How to change this registry

- **Same change.** A change that adds a machine to a registered resource, makes a flow the second
  machine on an unregistered resource (see [Before adding a flow](#before-adding-a-flow)), moves an
  owner, consolidates a duplicate or changes a timing home updates the record, the index and the
  `resource-ownership` block in the same pull request.
- **Stable IDs.** IDs are never renumbered or reused. A new record takes the next free number. When
  a resource disappears, delete its record and its block line and leave the number unused.
- **Status changes.** `duplicated` becomes `owner-in-place` only in the change that removes the last
  independent machine, citing that change's tests. When an exception's "Revisit when" condition
  is met, the change that meets it either deletes the exception record (its number stays unused)
  and updates the parent record, or re-evidences it with new evidence and a new "Revisit when".
- **Guard baselines.** The resource-ownership guard's counts are exact: it fails when a count rises
  and also when it falls, until the baseline matches. A baseline changes only in the pull request
  that changes the counted code, with the reason written next to the entry and in that pull
  request. Lowering one is routine, in the change that removes the debt. Raising one, or adding an
  entry, also needs the record update that explains the new machine or owner. Never change a
  baseline in a separate baseline-only change.
- **Owner headers.** Owner files carry a `Resource owner: RO-NN` header comment, added with each
  area's first runtime change; the guard checks that every header names a record here that is not
  an exception, and that no ID is claimed by two files.
- **Accepted behaviour risk.** An exception that leaves user-visible risk links its
  [known-accepted](../known-accepted.md) entry once the owner accepts it.
- **Source review.** When a record is re-verified against the code, update `Last source review`.
