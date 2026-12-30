# ADR: Defer Session-Only Feature Graphs with Guaranteed Headroom

- **Status:** Accepted
- **Decision date:** 2026-08-15
- **Applies to:** the Vite application entry graph, room-session readiness,
  the service-worker app shell, and initial-transfer budgets

## Context

### 2026-12-26: the start screen's fonts on a later visit

On a page the service worker controls, the first script
(`browser/classic-runtime/bootstrap.ts`, block 6) links the font sheets the
last visit's start screen was drawn with and loads the faces its text used,
before the application module arrives. It reads a list the font owner left in
localStorage (`src/i18n/first-screen-fonts.ts`), so a first visit still
requests no font before window load, and the initial HTML names no font sheet.
The service worker answers these requests from its cache when it has them. The
measured initial graph and every limit stay as they are. Both owners are
recorded as RO-59 in the
[resource ownership registry](resource-ownership-registry.md).

### 2026-10-31: the app font switch and eager font bytes

The app now draws with self-hosted Inter and Noto. Its 16 font sheets load
lazily from `src/i18n/locale-fonts.ts` after the language applies and after
window load, never from the initial HTML, CSS or JavaScript graph, and no font
is preloaded; the Pretendard runtime and the bootstrap font scheduler are gone.
The measurement now also counts the font files an eager stylesheet declares in
`@font-face` (and adds them to the totals), and a remote, inline or missing one
fails closed, so the strict zero-byte eager font budget also holds if a font
sheet ever moves into the initial graph. Today's build has no such sheet, so no
number changes and every limit and the 5% reserve stay as they are. The font
owner chunk itself (`src/i18n/locale-fonts.ts`, about 14 KB) is a reviewed
deferred app-shell root, so the service worker installs it with the app shell
and a first launch offline after an update can still retry its fonts; its
sheets are dynamic imports and stay out of the install manifest. See the
[font switch report](app-font-inter-noto-2026-10-31.md).

### 2026-10-22: conditional spectrum rendering

The active spectrum renderer (`src/ui/visualizer-spectrum.ts`) is loaded when
the spectrum presentation is selected, including the persisted preference and
guided demo. Default circular startup does not request it. The static grid,
resting line, mode controls and accessibility stay eager. A first uncached
spectrum selection can wait on this small chunk before its live curve appears;
later selections reuse the evaluated module. Loading completion rechecks the
current playback source, visibility and mode, and cannot revive a cancelled
render loop. When the load fails, the app shows the circle and the demo keeps
the resting line. The person's next pick of the spectrum loads it again, and a
pick that fails uses the existing explicit reload recovery.

The renderer is a reviewed deferred app-shell root, preserving both the static
graph exclusion and the installed service worker's offline closure. This is
conditional evaluation and critical-path reduction, not a claim that total
first-install wire bytes decrease. Architectural budgets and the 5% reserve
remain unchanged. See the [implementation and validation report](visualizer-response-optimization-2026-10-22.md).

The checked production build remained below its architectural transfer limits,
but several metrics had effectively no maintenance reserve. In particular, the
entry raw size was within roughly 1 KiB of its ceiling. A passing build could
therefore regress through an otherwise routine fix while still appearing
healthy.

After the deferred boundaries below landed, the eager total raw graph still sat
only 5.27% below its architectural limit. That left roughly 4.6 KB before the
mandatory 5% maintenance ceiling, so the historical limits no longer provided
a useful operating envelope even though the conditional loading boundaries were
working as designed.

The eager graph also contained standard-room and PRO system-audio listener
implementations before a user had selected or entered any room. Those modules
are not needed to render setup, restore local settings, recover the service
worker, or present the first usable application state. They are needed before
the first signaling transport or PRO presence can deliver a system-audio
frame, so a fire-and-forget import would not be a safe boundary.

At the time of the original decision, demo mode was not a safe conditional
boundary. Its protocol handlers had to exist before an incoming demo frame and
its first-run prompt observed bootstrap state. An unconditional `await import()`
would only hide readiness work from the HTML graph measurement. The current
lightweight demo bridge and its awaited runtime boundary are described in the
2026-10-12 addendum below.

## Decision

Add genuinely conditional session boundaries. The room-session boundary
contains:

- standard host system-audio routing;
- standard guest system-audio reception;
- the standard-room SFU route;
- the PRO system-audio service; and
- local-output rejoin, which is meaningful only for an entered room.

Media Session controls use a separate shared optional loader. Room entry starts
it from the listener runtime, while guided-demo entry starts it directly because
demo playback creates no signaling transport. Late initialization seeds the OS
metadata and playback state from canonical app state, so neither route loses a
track update during the import race. Failure remains an isolated enhancement
failure and never blocks playback. A failed load is tried again when playback
starts, the track changes or the network returns.

The Connect boundary contains the panel, which loads after a host/guest
role is selected or when the Connect tab is explicitly opened.

`room-session-feature-loader.ts` owns a shared import promise. Standard-room
transport creation awaits that promise before creating a signaling peer. Every
PRO room open path (resume, join, activate, owner recovery, and owner transfer)
awaits the same promise before calling its controller. Each caller races the
shared import against its own AbortSignal, so cancelling setup settles that
caller immediately without cancelling a load another room entry can reuse.
This makes role-driven concurrency and direct/autojoin calls converge on one
initialization and fails closed if the reviewed listener graph cannot load. No
protocol frame can race ahead of listener registration. Protocol-critical
listeners fail closed; optional Media Session and local-output enhancements
fail independently. A terminal ESM load/evaluation failure is retained for the
document and shown as an explicit reload action rather than a same-specifier
retry that browsers may not re-evaluate. The PRO runtime import uses the same
terminal document-scoped policy, so one-time claim flows cannot mistake an ESM
failure for a replayable network operation. Connect replays the canonical
device-list and PRO administrator snapshots after registering its listeners so
an update cannot be lost during import.

The deferred roots remain part of the deterministic offline contract. The Vite
service-worker manifest includes the Connect, room-session, and Media Session
roots plus their static JS/CSS closure, even though they are absent from the
HTML-declared eager graph. A newly installed or updated worker therefore caches
the exact hashed chunks required to initialize these reviewed deferred
boundaries after an offline shell launch. This shifts parse/evaluation work out
of the HTML critical path; the service-worker install still downloads the
deferred closure in the background and is not claimed as a reduction in total
first-install wire bytes.

The build enforces both sides of the decision:

- Connect, room-session, and Media Session implementation modules must not
  re-enter the static closure of `src/app.ts`; and
- every positive initial-transfer budget must retain at least 5% headroom.
  Zero-byte budgets, such as eager fonts, remain strict zero-byte contracts.

Raise every positive architectural limit by exactly 10% from its previous
value. Keep the 5% reserve unchanged, so the enforceable maintenance ceiling
remains 95% of each revised limit. This is a one-time re-baseline backed by the
measurements below, not permission to make session-only features eager or to
silently raise the limits again.

Vite's `chunkSizeWarningLimit` is derived from the same entry-script raw-byte
architectural limit, converted to Vite's decimal kB unit. The post-build guard
remains stricter because it enforces the 5% reserve and also measures gzip and
the complete HTML-declared eager graph. Because Vite applies that setting to
every chunk, a build plugin separately fails any non-main JavaScript chunk over
the original 500 kB raw boundary. Raising the main-entry envelope therefore
does not make lazy or secondary page chunks invisible.

## Measurement

On the checked production build used for this decision, the generated main
entry moved from 1,334.19 kB raw / 390.13 kB gzip to 1,243.94 kB raw /
362.85 kB gzip. The deterministic guard measured:

| Metric                | Actual bytes | Previous limit | Revised limit | 95% ceiling | Revised headroom |
| --------------------- | -----------: | -------------: | ------------: | ----------: | ---------------: |
| Entry script raw      |    1,243,939 |      1,335,000 |     1,468,500 |   1,395,075 |           15.29% |
| Entry script gzip     |      362,851 |        400,000 |       440,000 |     418,000 |           17.53% |
| Eager JavaScript gzip |      367,136 |        400,000 |       440,000 |     418,000 |           16.56% |
| Eager total raw       |    1,610,438 |      1,700,000 |     1,870,000 |   1,776,500 |           13.88% |
| Eager total gzip      |      429,901 |        460,000 |       506,000 |     480,700 |           15.04% |
| Eager fonts           |            0 |              0 |             0 |           0 |       fixed zero |

### 2026-08-27 Chromium 79 compatibility addendum

The 2026-08-15 one-time re-baseline above remains the rule for ordinary
feature work. This addendum explicitly supersedes only its numeric ceilings to
restore the supported-browser floor on 2021 LG webOS televisions. It is not a
silent feature-budget increase: no session-only boundary became eager.

The compatibility build lowers the application JavaScript from ES2022 to the
Chromium 79 syntax floor and expands cascade layers and `:is()` selectors into
equivalent legacy selectors before asset hashing. Those transformations trade
raw parse bytes for compatibility and account for the measured increase. The
same post-build guard still reserves 5% of every positive limit, the secondary
chunk ceiling remains unchanged, and eager fonts remain a strict zero-byte
contract.

The final checked production build for this addendum measured:

| Metric                | Actual bytes | Prior limit | Compatibility limit | 95% ceiling | Headroom |
| --------------------- | -----------: | ----------: | ------------------: | ----------: | -------: |
| Entry script raw      |    1,446,225 |   1,468,500 |           1,525,000 |   1,448,750 |    5.17% |
| Entry script gzip     |      418,616 |     440,000 |             442,000 |     419,900 |    5.29% |
| Eager JavaScript gzip |      424,235 |     440,000 |             448,000 |     425,600 |    5.30% |
| Eager total raw       |    1,858,184 |   1,870,000 |           1,965,000 |   1,866,750 |    5.44% |
| Eager total gzip      |      491,802 |     506,000 |             520,000 |     494,000 |    5.42% |
| Eager fonts           |            0 |           0 |                   0 |           0 |    fixed |

Future compatibility or feature changes must update this decision again with
fresh measurements; the new ceilings are not spendable targets.

### 2026-09-06 readability and maintenance addendum

The audited 8.4.63 candidate (`7cb2577d`) measured 493,942 B eager gzip:
only 58 B below the enforced 494,000 B ceiling. Entry-script gzip had 1,221 B
available. Preserving that envelope encouraged repeated source rewrites for
very small gzip differences, including duplicating a named refresh callback
and making touch/abort cleanup less explicit. A passing build no longer left
useful working room for ordinary maintenance.

This reviewed re-baseline raises each positive architectural limit by exactly
10% from the Chromium 79 addendum. It supersedes those numeric limits while
retaining the 5% protected reserve, the zero-byte eager-font contract, the
500,000 B secondary JavaScript chunk limit, and all eager/deferred readiness
and offline-installation boundaries. It is a capacity decision, not a target
to add 10% more JavaScript or permission for automatic future increases.

The 8.4.64 checked build restores the shared player-text callback, gives
Android range cancellation an explicit release operation, and clarifies why
YouTube seek reschedules the pending rendezvous. It retains useful semantic
deduplication and generated production minification. Product/version mirrors
and the service-worker epoch advance together to 8.4.64 / v552.

| Metric                | 8.4.63 actual B | 8.4.64 actual B | Revised limit B | 95% ceiling B | Working room B |
| --------------------- | --------------: | --------------: | --------------: | ------------: | -------------: |
| Entry script raw      |       1,436,383 |       1,436,380 |       1,677,500 |     1,593,625 |        157,245 |
| Entry script gzip     |         418,679 |         418,721 |         486,200 |       461,890 |         43,169 |
| Eager JavaScript gzip |         423,698 |         423,740 |         492,800 |       468,160 |         44,420 |
| Eager total raw       |       1,819,457 |       1,819,454 |       2,161,500 |     2,053,425 |        233,971 |
| Eager total gzip      |         493,942 |         493,984 |         572,000 |       543,400 |         49,416 |
| Eager fonts           |               0 |               0 |               0 |             0 |        fixed 0 |

Working room is the distance to the enforced 95% ceiling. It is separate from
the protected 5% reserve: eager gzip now has 49,416 B working room plus
28,600 B protected reserve. The actual eager transfer change is only +42 B
gzip and -3 B raw; increasing a guard does not itself increase transfer cost.
Both figures come from the current deterministic gzip9 HTML-graph measurement,
not all service-worker installation traffic or field network usage.

A local cold-start comparison used Chromium 147.0.7727.15, 4x CDP CPU slowdown,
150 ms network latency, 1.6 Mbit/s download and 0.75 Mbit/s upload, gzip static
responses, and a 390x844 viewport. Five fresh browser contexts per build were
run in alternating order with browser cache disabled. API calls returned the
same local 503 in both variants, external requests were blocked, and service
workers were allowed. Bootstrap reached all 52 steps with zero failures,
fallbacks, or page errors in all ten observations.

| Median observation     |     8.4.63 |     8.4.64 | Difference |
| ---------------------- | ---------: | ---------: | ---------: |
| Bootstrap ready        | 3,175.7 ms | 3,180.5 ms |    +4.8 ms |
| First contentful paint |   3,428 ms |   3,432 ms |      +4 ms |

These observations show a small difference within the ranges of these runs;
they are not a statistical performance guarantee. This simulation is not a
physical low-end TV measurement, a room-entry benchmark, or an adopted field
SLO. In particular, it does not establish that spending the entire new
envelope would preserve current performance. Raw observations and settings are
recorded in `docs/performance/readability-budget-2026-09-06.json`.

For future changes, keep readable names, explanatory comments, and explicit
cancellation/ownership paths. Share a behavior when it expresses the same
contract, not merely when a particular source spelling compresses better.
Before changing capacity again, record the affected source boundary, before/
after raw and gzip output, representative startup or room-entry observations,
and required cold-cache/offline regression evidence in a new dated decision.
Review all affected metrics together; increasing total gzip alone can leave
the entry or raw-byte guards as the next bottleneck. Do not lower the reserve,
hide eager work behind unconditional imports, or silently revise limits to
make a failing build pass. Source line limits remain a separate policy in
`source-complexity-ratchet.md`.

### 2026-10-12 diagnostics and PRO realtime boundary addendum

Source `89db0184` moves the sync flight recorder out of app bootstrap and into
the existing room/demo readiness boundaries. This is conditional work: merely
opening setup does not start an import. `prepareSyncFlightRecorder()` shares
one initialization promise between both entry routes:

- `prepareRoomSessionFeatures()` awaits the recorder alongside the room
  listener runtime before a Standard transport or PRO presence can open.
- The lightweight demo loader awaits the recorder alongside `demo/mode.ts`
  before initializing that runtime and replaying the first deferred entry or
  playback message. Its existing mailbox, connection identity, EXIT, and
  supersession checks still decide whether that work is current.

Cancellation settles the individual room caller without cancelling shared
initialization needed by another caller. Recorder import or initialization
failure remains an optional diagnostics failure: it is logged, does not prevent
entry, and is retained for the document instead of repeatedly importing on
later frames. Protocol-critical room listener failures still require reload.
The recorder's sampling, clock observations, compensation values, retention,
and privacy rules are unchanged. With successful initialization, the first
room/playback events reach its listeners before entry readiness is released.

The eager bootstrap ledger therefore has 52 steps: 50 synchronous wiring
initializers, I18n, and SyncWorker. SyncFlightRecorder is the one removed eager
initializer. A cached-navigation fallback adds its own ledger entry for 53
total. Browser helpers retain exact counts, zero failures, and the isolated
fallback requirement; they do not accept arbitrary ready step counts. The
historical measurements above retain the counts observed at those revisions.

The remaining eager PRO dependency came from three chat callers importing
`sendProRoomRealtime` from the module that also implements the complete PRO
socket and clock. `pro-room/realtime-sender.ts` now provides the small synchronous
send port. Before the deferred bridge registers it, sending returns `false`,
the same result as the previously eager but disconnected bridge. The bridge
binds its singleton immediately after construction, before connection callbacks
can publish readiness. The awaited room feature/recorder graph and PRO runtime
load it before PRO entry can complete.

The port delegates to the current singleton's existing `send` method. It does
not open a socket, queue a payload, retry a submission, or turn a synchronous
result into a promise. A replaced or closed socket is still handled by the
bridge's existing lifecycle and send guards. Chat retains its existing failed
submission UX; authorization and wire messages are unchanged.

The flight recorder is a reviewed deferred app-shell root. Vite includes its
static dependency closure, including the PRO bridge, in the deterministic
service-worker installation manifest. Both the recorder and the PRO bridge
are forbidden from re-entering the eager app graph. Offline installation still
downloads these chunks; this change reduces initial document transfer and
evaluation work, not total installation bytes. No chunk grouping, artificial
unconditional import, source obfuscation, or budget increase was used.

The local production-mode build for this source measured:

| Metric                | Actual bytes | Unchanged 95% ceiling | Working room bytes |
| --------------------- | -----------: | --------------------: | -----------------: |
| Eager JavaScript gzip |      464,825 |               468,160 |              3,335 |
| Eager total gzip      |      537,909 |               543,400 |              5,491 |

The architectural limits and protected 5% reserve remain those in the
2026-09-06 addendum. These are local build measurements, not an exact-main CI
release candidate or a field latency guarantee. Focused boundary tests cover
first-frame ordering, cancellation, deferred demo replacement, optional
recorder failures, offline manifest membership, synchronous send rejection,
the first PRO connected callback, socket replacement, and late close events.

Reverting these source boundaries would restore eager dependencies and must
also reconsider their graph guards and measured transfer budget; removing a
guard alone is not a valid repair. A deployment rollback to an earlier runtime
must follow the [production recovery procedure](../hotfix-procedure.md) and its
active compatibility floor. This addendum does not authorize deployment or
relax release-candidate requirements.

### 2026-10-14 sender actions and aggregate maintenance capacity

The sender motion controller is registered at the awaited room boundary through
an abort-scoped UI binding port. Setup does not start its import. Its CSS remains
in `css/app.css`: the legacy cascade-layer transform must see the complete
ordered stylesheet. A tested split into independently transformed feature CSS
gave different specificity ranges and hid the Stop label in the built app even
though authored-CSS probes passed. Keep the complete-cascade regression and
real built-app visibility/color tests; do not use CSS splitting to hide bytes
from the eager budget.

The current UI changes require 544,507 B eager gzip, 1,107 B above the previous
maintenance ceiling. Restore working room by raising the three aggregate
architectural limits by 5%; keep both entry limits, zero eager fonts, the
secondary 500 kB chunk ceiling, and the mandatory 5% reserve unchanged. This is
a reviewed capacity decision, not an exemption from conditional loading.

| Metric                | Current B | Prior limit B | Revised limit B | Revised 95% ceiling B |
| --------------------- | --------: | ------------: | --------------: | --------------------: |
| Entry script raw      |   427,322 |     1,677,500 |       1,677,500 |             1,593,625 |
| Entry script gzip     |   126,320 |       486,200 |         486,200 |               461,890 |
| Eager JavaScript gzip |   468,087 |       492,800 |         517,440 |               491,568 |
| Eager total raw       | 2,042,992 |     2,161,500 |       2,269,575 |          2,156,096.25 |
| Eager total gzip      |   544,507 |       572,000 |         600,600 |               570,570 |
| Eager fonts           |         0 |             0 |               0 |                     0 |

The final source measurement, controlled startup observations, cold-cache and
offline evidence are recorded in the
[implementation report](system-audio-sharing-actions-2026-10-14.md). These
measurements are not permission to make room-only work eager or a promise of
physical low-end-device performance.

### 2026-10-21 playlist reorder boundary addendum

The 8.11.33 playlist edit-mode changes measured 491,761 B eager JavaScript gzip
in a local production build, 193 B above the unchanged 491,568 B maintenance
ceiling. Instead of raising capacity, the playlist reorder controller
(`src/ui/playlist-reorder.ts`) became a reviewed deferred app-shell root.
Reordering starts only from a held press, the reorder handle, or the keyboard,
never in the first frame, so `playlist-view.ts` imports the controller after the
list mounts and drops a stale load when the view is initialized again. Until it
arrives, rows behave as plain rows: a tap still plays and the select control
still selects. Only the type import stays static. The root is in
`REVIEWED_DEFERRED_APP_SHELL_ROOTS`, so the service-worker install manifest
caches its chunk for a cold offline launch, and the graph guard keeps it out of
the static closure of `src/app.ts`.

| Metric                |     Before B |   After B | Unchanged 95% ceiling B |
| --------------------- | -----------: | --------: | ----------------------: |
| Eager JavaScript gzip |      491,761 |   486,992 |                 491,568 |
| Eager total gzip      | not recorded |   564,416 |                 570,570 |
| Eager total raw       | not recorded | 2,108,323 |            2,156,096.25 |
| Entry script gzip     | not recorded |   126,767 |                 461,890 |

The deferred chunk is 19,233 B raw / 6,248 B gzip. Architectural limits, the 5%
reserve, entry limits, and zero eager fonts are unchanged. These are local
build measurements, not an exact-main CI release candidate. Implementation and
test evidence are in the
[8.11.33 report](short-desktop-title-and-delete-mode-stability-2026-10-21.md).

### 2026-10-22 playlist selection boundary addendum

After 8.11.41 the eager JavaScript gzip was 491,523 B, 45 B under the unchanged
491,568 B maintenance ceiling, which left no room for the 9.0.0 idle-work fixes.
Instead of raising capacity, the playlist selection and deletion controller
(`src/ui/playlist-removal.ts`) became a reviewed deferred app-shell root, the
same boundary as the reorder controller. Selection starts only from a tap on a
row's minus or a held press, never in the first frame, so `playlist-view.ts`
imports the controller after the list mounts and drops a stale load when the
view is initialized again. A minus tapped before the chunk arrives is replayed
once it does, so the control never goes dead. After a failed load any press on
the list loads this controller or the reorder one again, and a pick or a handle
press that still finds none asks for a refresh. Only the type import stays static,
and the root is in `REVIEWED_DEFERRED_APP_SHELL_ROOTS` for the offline install
manifest and the static-graph guard.

| Metric                |  Before B |   After B | Unchanged 95% ceiling B |
| --------------------- | --------: | --------: | ----------------------: |
| Eager JavaScript gzip |   491,523 |   488,240 |                 491,568 |
| Eager total gzip      |   570,030 |   566,782 |                 570,570 |
| Eager total raw       | 2,132,463 | 2,119,554 |            2,156,096.25 |
| Entry script gzip     |   129,438 |   125,450 |                 461,890 |

The deferred chunk is 14,569 B raw / 5,201 B gzip. Architectural limits, the 5%
reserve, entry limits, and zero eager fonts are unchanged. These are local
build measurements taken before the rest of the 9.0.0 batch; the final release
numbers are in the [9.0.0 report](idle-compute-optimization-2026-10-22.md).

### 2026-10-24 Phase 4 train 4A startup leaves addendum

Merging the two Phase 4 lanes measured 491,726 B eager JavaScript gzip, 158 B
above the unchanged 491,568 B maintenance ceiling. The demo host-start anchor
had already moved into the leaf `src/demo/host-start-anchor.ts`, which took
`src/demo/playback-timing.ts` out of the entry chunk (-171 B); the shared
constants and the close-cause line then added bytes. Instead of raising
capacity, three more places where startup code used one name of a module that
only lazy code otherwise needs were split the same way. Each name moved
verbatim into a small startup leaf, and the rest of the module left the static
closure of `src/app.ts` for an existing lazy chunk:

- `ProRoomApiError` and its session-end reason type went to
  `src/pro-room/api-error.ts`. `src/pro-room/api.ts` and `queue-mode.ts` joined
  the PRO runtime chunk, which PRO entry already awaits before any API call, and
  `snapshot.ts` joined the shared `system-audio-service` chunk.
- The active PRO upload queue port went to `src/pro-room/active-upload-queue.ts`.
  `src/pro-room/upload-queue.ts` joined the PRO runtime chunk, the only place a
  queue is created.
- `forceStereoSdp` and `sdpPrefersOpusStereo` went from `src/network/peer.ts` to
  `src/network/opus-stereo-sdp.ts`, inside the existing `system-audio-sfu`
  chunk.

There is no new dynamic import, no new chunk and no new reviewed deferred
app-shell root. The emitted chunk list (112) and the service worker's app-shell
manifest (106 assets) are unchanged, so a cold offline launch still has every
file it needs. Two static edges between chunks changed: `system-audio-service`
no longer imports the entry chunk, and `system-audio-host` imports
`system-audio-sfu`, which both of its loaders already import first. The four
modules that left the static graph are added to `DEFERRED_ENTRY_MODULES` in
`vite.config.ts`, so the graph guard fails the build if a later static import
pulls one back.

| Metric                | Before B (`fa256db2`) | Merged lanes B | After B (`b8bc42c4`) | Unchanged 95% ceiling B |
| --------------------- | --------------------: | -------------: | -------------------: | ----------------------: |
| Eager JavaScript gzip |               491,481 |        491,726 |              477,138 |                 491,568 |
| Eager total gzip      |               570,109 |        570,349 |              555,760 |                 570,570 |
| Eager total raw       |             2,130,277 |      2,130,974 |            2,073,212 |            2,156,096.25 |
| Entry script gzip     |               126,122 |        125,755 |              111,597 |                 461,890 |
| Entry script raw      |               423,152 |        422,013 |              365,196 |               1,593,625 |

The bytes moved; they did not disappear. From the merged lanes to `b8bc42c4`
the PRO runtime chunk grew by 10,182 B gzip, `system-audio-service` by
3,684 B and `system-audio-sfu` by 448 B. JavaScript fetched per path (gzip sum
of the eager files plus the static closure of the chunks that path awaits, with
an empty cache):

| Path                                                 | Merged lanes B | After B | Change B |
| ---------------------------------------------------- | -------------: | ------: | -------: |
| First screen (eager JavaScript)                      |        491,726 | 477,138 |  -14,588 |
| Standard room entry (room features, flight recorder) |        538,075 | 527,638 |  -10,437 |
| PRO room entry (also the PRO runtime)                |        577,547 | 577,292 |     -255 |
| Guided demo (demo runtime, flight recorder)          |        512,089 | 497,512 |  -14,577 |

Architectural limits, the 5% reserve, entry limits, and zero eager fonts are
unchanged. These are local build measurements before the 9.0.7 / v778 version
bump, not an exact-main CI release candidate. Increments, neutrality evidence
and limits are in the
[Phase 4 train 4A report](phase4-4a-transport-rejoin-2026-10-24.md).

### 2026-10-26 old-version removal train 1 entry-chunk addendum

The old-version removal train removed the per-effect settings messages, so
`src/player/playlist.ts` no longer imports `src/audio/effects.ts`, which
`src/app.ts` still imports statically. Rolldown then folded nine eager chunks
into the entry chunk: `playlist`, `preload`, `sync`, `system-capture`,
`native-control-authority`, `play-latency`, `player-runtime-bridge`,
`pro-start-observations` and `rolldown-runtime`; the train adds and deletes no
product file. The HTML-declared eager JavaScript files went
from 28 to 19, the emitted JavaScript chunks from 112 to 103, and the service
worker's app-shell manifest from 106 assets (51 injected entry assets) to 97
(42). The 84 deferred chunks keep the same names, the graph guard
(`DEFERRED_ENTRY_MODULES` in `vite.config.ts`) still passes, and
`guard:sw-app-shell` still verifies a cold offline launch.

| Metric                | Before B (`244aca48`) | After B | Unchanged 95% ceiling B |
| --------------------- | --------------------: | ------: | ----------------------: |
| Eager JavaScript gzip |               478,186 | 464,581 |                 491,568 |
| Entry script gzip     |               111,431 | 251,945 |                 461,890 |
| Entry script raw      |               364,761 | 856,823 |               1,593,625 |

The entry script grew because it now carries those chunks; the eager total fell
with the removed code. The entry-script budget, which still has room, is the
only limit on the entry chunk alone. No limit, reserve or reviewed deferred
root changed. These are local build measurements before the train's version
bump, not an exact-main CI release candidate. Increments and limits are in the
[old-version removal train 1 report](old-version-removal-1-2026-10-25.md).

### 2026-12-16 maintenance review across all localized entries

The root page on App 9.0.864 used 566,393 B gzip. The same build's Greek
entry used 570,579 B, 9 B over the 570,570 B maintenance ceiling. Malayalam
had the largest raw graph with only 5,157 B left before its ceiling. The
shared JavaScript had 10,112 B left. The owner chose to increase working
room while keeping startup and room entry unchanged.

Apply the October 14 adjustment once to the three aggregates (5%, rounded
to the nearest byte). Keep the 5% reserve on every positive limit, the two
entry limits, zero eager fonts and the secondary chunk check. The enforced
ceiling rounds down to whole bytes.

| Metric | Largest 9.0.864 page (B) | Previous limit (B) | Revised limit (B) | Enforced ceiling (B) |
| --- | ---: | ---: | ---: | ---: |
| Eager JavaScript gzip | 481,456 | 517,440 | 543,312 | 516,146 |
| Eager total raw | 2,150,939 | 2,269,575 | 2,383,054 | 2,263,901 |
| Eager total gzip | 570,579 | 600,600 | 630,630 | 599,098 |

`guard:initial-transfer-budget` checks each page generated from
`LANGUAGE_OPTIONS`, including the English root. It resolves relative
references from each page, reuses compressed asset sizes by file and
reports the peak page for each metric independently. A missing page,
unmeasurable asset or budget violation fails the build with its route.
The [9.0.865 report](app-9-0-865-train-2026-12-16.md) records the new build.
This review leaves the deferred graph and service worker install set intact.

### 2026-12-26 room signaling boundary addendum

App 9.0.881 / v881 left 3,403 B of eager total gzip below the enforced ceiling, on the Greek page.
The largest module of the static graph, `src/network/transport/cloudflare-signaling.ts`, and the
transport modules only it uses serve a page once it opens or joins a room. They left the entry
graph:

- `src/network/room-session-feature-runtime.ts` imports the module. Every room entry already awaits
  that runtime before it creates a transport, so the press waits for one load, as before, and a
  failed download still ends in the same reload action.
- `src/network/transport/index.ts` asks for it with a dynamic import, which by then finds it loaded.
- The module is added to `DEFERRED_ENTRY_MODULES`, so a later static import that pulls it back fails
  the build. As part of the room-session root's static closure its chunk is in the service worker's
  app shell, so a cold offline launch still has it.

| Metric                | Before (`a7871669b`) |     After | Unchanged 95% ceiling |
| --------------------- | -------------------: | --------: | --------------------: |
| Eager JavaScript gzip |              503,049 |   470,755 |               516,146 |
| Eager total gzip      |              595,695 |   563,463 |               599,098 |
| Eager total raw       |            2,221,495 | 2,082,335 |             2,263,901 |

The bytes moved. JavaScript fetched up to a Standard room's connection (gzip, empty cache) went from
552,653 to 555,192 B. On a first visit at 1.6 Mbit/s, 150 ms round trips and a quarter of the CPU
speed (Chromium, middle of three runs) the start screen showed after 7.8 s instead of 8.3 s, and the
connection started 2.9 s instead of 3.2 s after an immediate press, 1.3 s in both builds after a
press 3 s later. Limits and the 5% reserve are unchanged.

### 2026-12-26 background-return and playlist window addendum

Two more reviewed roots join the app shell that the service worker installs: the Sync step of a
return from the background (`src/player/background-return-sync.ts`) and the playlist switcher with
the track move window (`src/ui/playlist-slots-dialog.ts`). Both were fetched at their first use, so
they failed without a network and, once a newer version was out, in every tab that kept running the
older one. They stay outside the initial graph. Their two chunks add 8,992 B raw to an installation
or update. The screensaver and the diagnostics console stay on demand.

A page without an installed copy fetches the playlist windows once the room announces its playlists,
so the first press rarely waits. A press that does wait shows the header's loader after 300 ms, and
the window stays closed when the person went to another tab, window or text field meanwhile, or ended
the selection (`src/ui/on-demand-wait.ts`). The screensaver waits by the same rule for tabs and
windows.

### 2026-12-27 room-only parts addendum

The fixes of App 9.0.887 brought the largest page (Greek) 10,562 B over the enforced ceiling. Three
parts that do nothing before a room exists left the entry graph:

- the listening counters (`src/account/activity-stats.ts`). They count only in a room and keep
  nothing between visits. The account window asks for what is still unsent through
  `src/account/activity-stats-port.ts`, which has nothing to send before the first room.
- the file uplink of a Standard room's administrator (`src/network/operator-file-uplink.ts`). The
  playlist and the remote share reach it through `src/network/operator-file-uplink-port.ts`.
- the system audio capture (`src/audio/system-capture.ts`). Decoding asks
  `src/audio/system-audio-policy.ts` whether a share runs, as the rest of the player already did.

`src/network/room-session-feature-runtime.ts` starts all three. Every room entry awaits it before it
creates a transport, so the uplink's message handlers are bound before the first frame, the share
button finds the capture loaded in the same user gesture, and a refresh in a room is still counted
as the same session: its reconnect mark stays until the join succeeds. The counters start among the
optional parts, so an exception there cannot keep a room from opening. `DEFERRED_ENTRY_MODULES` lists
the three modules, and their code is in the service worker's app shell with the room-session root.

| Metric                | Before (`9eb46dd65`) |     After | Unchanged 95% ceiling |
| --------------------- | -------------------: | --------: | --------------------: |
| Eager JavaScript gzip |              510,590 |   496,457 |               516,146 |
| Eager total gzip      |              609,660 |   595,549 |               599,098 |
| Eager total raw       |            2,238,019 | 2,192,437 |             2,263,901 |

The bytes moved: a room entry now fetches them with the room features. Limits and the 5% reserve are
unchanged. These are local build measurements before the train's version bump.

## Consequences

Setup, the lightweight demo protocol bridge, visualizer, file-drop, and
accessibility bindings remain eager. Reviewed implementation boundaries include
Connect, room-session features, the demo runtime, optional Media Session and
flight recording, and the existing deferred recovery/UI helpers. Standard and
PRO entry points explicitly own network-listener and recorder readiness; demo
entry owns runtime and recorder readiness. The synchronous PRO chat send port
does not pull socket/clock implementation into setup or retain work for later.

The service worker downloads the reviewed deferred chunks during app-shell
installation. They do not block the document's eager transfer graph, but they
do consume cache storage. This is intentional: predictable offline recovery is
more important than omitting room-critical code from the installed generation.

Future changes may shrink these boundaries, but cannot spend the maintenance
reserve, make room entry race listener registration, remove the reviewed chunks
from the offline app shell, or pull them back into the initial static graph
without changing this decision and its guards.

## Reconsideration Criteria

Revisit the boundary when representative startup or room-entry measurements
show that one of the following is true:

- loading the room-session chunk materially delays room entry on a supported
  device/network despite the existing loading UI;
- service-worker installation reliability or cache pressure is harmed by the
  reviewed deferred closure;
- protocol architecture provides a smaller synchronous registration facade
  that can safely queue every affected frame; or
- the product adopts a different offline or startup SLO.

Any replacement must include before/after raw and gzip measurements, standard
and PRO race tests, cold-cache and offline update verification, and a rollback
plan.
