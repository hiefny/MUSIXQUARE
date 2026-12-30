# ADR: Coordinator-free server authority for PRO rooms

- **Status:** Accepted and implemented as the current production contract
- **Decision date:** 2026-07-20
- **Last repository contract review:** 2026-10-29 (PRO snapshot schemaVersion 2)
- **Applies to:** persistent PRO rooms in the reserved `0xxxxx` namespace
- **Does not apply to:** ordinary temporary rooms
- **Compatibility:** the PRO cutover does not support the former
  browser-coordinator protocol. Ordinary rooms keep their existing protocol.

## Context

A PRO room is persistent: its URL, playlist, R2 media, playback position, and
sleep/wake behavior survive the departure of every browser. The superseded
implementation nevertheless elected one browser as a coordinator and projected
that browser into the ordinary-room `host` role. That browser became the live
playback clock, command executor, Developer API executor, message fan-out
point, and recovery checkpoint writer.

This contradicts the persistent-room product model. A backgrounded, suspended,
reloaded, or disconnected coordinator can temporarily remain authoritative,
publish a stale media clock, or force every other browser to rebuild its
topology. Coordinator election also exposes an implementation detail as a
user-visible role. Removing that browser role is independent of product access
control: the room server can remain the sole playback authority while granting
different command capabilities to owner, delegated controller, and ordinary
member sessions.

PRO already has one serialized Durable Object per room, authenticated
participant sessions, persistent queue state, direct R2 downloads, and a
server-side clock. The room server is therefore the natural single authority.

## Decision

### 1. Authority boundary

PRO rooms have **no browser coordinator and no browser host**. The
`MusixquareProRoom` Durable Object is the only manager of:

- canonical playback state and ordering;
- playback command authorization and idempotency;
- transition creation and supersession;
- the PREPARE/READY/COMMIT/CANCEL barrier;
- automatic advance arbitration;
- persistent sleep and wake state; and
- authoritative PRO presence and the source events consumed by live-room
  fan-out.

No participant becomes a stronger playback clock or receives command precedence
by acting as a browser host. Product authorization is nevertheless
capability-based: the owner always retains playback control, an explicitly
delegated controller receives it only while its playback permission is enabled,
and an ordinary member has no playback capability. Access-protected operators
retain suspension and permanent-deletion lifecycle authority. A temporary
system-audio publisher lease identifies the media source only and never creates
a room manager or playback capability.

The server manages state; browsers still download, decode, render, apply audio
effects, and schedule output locally. This decision does not stream decoded
audio through the Durable Object. Queue identity, ordering, and playback timing
remain server-authoritative, while localized YouTube display titles may vary
per participant without divergence; see
[Queue Item Identity and Reorder](queue-item-identity-and-reorder.md).

### 2. Ordinary rooms remain host-authoritative P2P rooms

Ordinary rooms keep their temporary host/guest contract and current P2P data
path. Their host remains the playback authority, and the room ends when that
host ends it. Signaling continues to provide admission and SDP/ICE without
becoming a persistent playback dependency.

The two room types may share frame types, revision checks, clock sampling, and
the local media executor, but they must not share an authority implementation:

| Room type | Authority           | Control transport                              | Persistence                  |
| --------- | ------------------- | ---------------------------------------------- | ---------------------------- |
| Ordinary  | browser host        | existing P2P host/guest transport              | none                         |
| PRO       | room Durable Object | authenticated hibernatable signaling WebSocket | canonical queue and timeline |

This preserves ordinary-room privacy and availability: an established P2P room
does not begin sending its playback history to the server and does not lose all
controls merely because the PRO control service is unavailable.

### 3. PRO control transport

Each participant opens one authenticated, room-scoped event WebSocket and uses
the cookie-authenticated room API for idempotent mutations. The physical
WebSocket and its hibernatable attachments belong to the signaling Durable
Object. The PRO room Durable Object does not keep browser sockets: it owns the
canonical state and reducer, then calls the signaling object to fan out a
bounded server event. The WebSocket upgrade uses a short-lived, one-use ticket
bound to the current participant, server-issued presence incarnation, presence
revision, control incarnation, and monotonically increasing per-session ticket
sequence. An entry that asks with the `X-MXQR-Pro-Entry-Ticket` header gets its
ticket in the answer to the entry itself; a reconnect, and an App or a room
without the header, uses `POST /signaling-tickets`. New clients offer that bearer as the second
`Sec-WebSocket-Protocol` token after the stable `mxqr.pro-signaling.v1` marker;
the server selects and returns only the stable marker. This keeps the bearer
out of the request URL and prevents it from being echoed in the upgrade
response. Both the public edge and signaling Durable Object reject any URL
search string and accept no alternate credential transport. Its socket
attachment, rather than a client-supplied identity field, authenticates every
later realtime frame.

Playback commands use HTTP because their typed response, idempotency receipt,
and conflict snapshot are part of the mutation contract. READY reports also use
HTTP, but are authenticated and fenced by transition, cohort, session, and
revision state; they return a typed response without a separate
`Idempotency-Key` receipt or command-style conflict snapshot.
Canonical PREPARE/COMMIT/CANCEL events and presence invalidation originate in
the PRO room Durable Object and are delivered by the signaling Durable Object.
Chat fan-out and clock sampling terminate directly at the signaling object, but
cannot mutate the canonical queue or playback anchor. This is one logical
control plane, not a browser-to-browser authority path.

Queue-addition system rows originate from the room server event and are
rendered once by each participant; browsers do not relay that event back into
the room. The few remaining client-originated system rows use an exact
signaling allowlist with fixed localization keys and schemas, so arbitrary
participant text cannot impersonate a system message.

The PRO control channel is independent from ordinary-room signaling and from
media delivery. SDP/ICE or Cloudflare Realtime negotiation may use a separate
transport, but those transports cannot originate playback authority events.
No PRO playback event is trusted because it arrived through a peer connection.

#### System-audio LAN-direct control/media split

For a PRO system-audio publication, the server-authoritative control boundary
continues even when media is local. System audio admits at most four active
devices, so the owner allocates one `publicationId` and attempts at most three
host-candidate-only `RTCPeerConnection` routes. Offer, answer, candidate, and
close frames use the targeted `system-audio-signal` WebSocket channel; the
signaling object never broadcasts them. Before a frame is relayed, it asks the
PRO object to validate the exact sender and target presence incarnations,
current system-audio generation, publication and negotiation fences, and
direction. Publisher-direction frames must come from the exact lease owner;
subscriber-direction frames must target that owner. Self, missing, replaced,
stale, or unauthorized targets are dropped.

A direct route is committed only after each target has exactly one unambiguous
selected, succeeded `host`-to-`host` pair reached through a strict UUID-shaped
remote `.local` mDNS candidate, on both ends. A native host-to-prflx snapshot (an
end that met the other's check before resolving its mDNS name, as iOS Safari
does) counts only once the one transport-selected statistics pair shows that same
connection refined to such a host candidate; until then it is pending, and an
unrefined prflx never proves. That match is indirect: the native prflx address is
redacted, so the remote side rests on port, protocol and, where both sides expose
them, the ICE username fragment and local foundation. The visible-address check on
the snapshot, the refusal while the statistics still list a prflx connection from
the same local candidate on that port, and the mDNS ledger carry the proof.
Accepted residual risk (inherited by the refined path): JavaScript never sees the
address an mDNS name resolves to, so where statistics hide addresses the proof rests
on the ledger's strict mDNS candidate alone. A hostile or misconfigured mDNS
responder on the listener's LAN (unauthenticated mDNS), or a dual-homed peer whose
responder answers with a global address, could make a ledger-matched host pair cross
the internet. This needs a party on the LAN and is not remotely forceable; numeric
local addresses that statistics expose must still be private or link-local, and the
same-subnet-when-hidden rule is not extended to any other path. Each route negotiates in one signaling round
trip (since 2026-10-30; before, a data-channel-only probe and then a media re-offer): the
single offer carries the probe data channel and one audio m-section whose sender holds no
track, the receiver answers, proves its own selected pair and says so on the probe channel,
and the publisher attaches the original stereo audio track (`replaceTrack`, no renegotiation)
only after its own proof and the receiver's, then says so on the same channel; the receiver
hands its track to playback only after that word. No audio leaves before both proofs. The answer
must arrive within 2 s of the offer and both proofs within 2 s of the answer (owner decision
2026-11-17, up from 1 s), so one route takes at most 4 s. The offer and
answer keep the relay's `phase: "media"` frame shape; a receiver ignores the retired probe
offer, so an older and a newer client never build a route and use the SFU. Candidate-bearing
SDP is rejected. The bounded
trickle path accepts only component-1 UDP host candidates with that remote mDNS
shape; numeric remote candidates are never relayed or added, even when they
appear to share an RFC1918 or IPv6 private subnet. Browsers without usable mDNS,
global or otherwise hidden addresses, malformed hostnames, missing candidate-pair
data, and ambiguous pair selection do not prove locality. A privacy-redacted
candidate address is accepted only when its selected remote foundation and port
match a strict mDNS candidate successfully added for that exact route and
negotiation. The resulting v2 descriptor contains only
`{ publicationId, transport: "lan-direct", protocolVersion: 2 }`. Cloudflare
still carries authority mutations and targeted SDP/ICE, but it carries no RTP
media and no TURN relay for that publication. “Cloudflare media 0” therefore
does not mean “Cloudflare traffic 0.”

The route is room-wide. There are at most three receiver targets. Each is keyed
by `(participantId, joinedAtMs)`, where the public `joinedAtMs` monotonically
advances on explicit tab takeover. Reusing a participant ID therefore cannot
reuse the old tab's direct proof; the old PC is superseded, while signaling also
checks the private presence incarnation and current socket.

If any initial target cannot prove direct connectivity, the owner publishes
through Cloudflare Realtime SFU using the same `publicationId`. If a live direct
publication later gains a participant that does not answer the v1 offer
(including a late old client), or any live direct route fails, the owner
promotes that exact publication to SFU. The PRO reducer
permits only same-ID direct-to-SFU replacement; it never permits SFU-to-direct
demotion, a second live ID, or a direct/SFU split. The authenticated client
reducer likewise accepts an equal-rank direct-to-SFU replacement only for the
same `publicationId`; all other equal-generation replacements remain conflicts,
and the client takes this state only from the authenticated resource (Phase 5
train 5B removed the unused peer fan-out entry point). Once canonical live
state is SFU, the internal authority
check rejects `system-audio.signal` in both directions even if a stale frame
reuses that generation and publication ID. This one-way rule keeps every
listener on one canonical media contract. A fifth active device revokes system
audio rather than extending the route set, while the rest of the PRO room stays
available.

Host ICE candidates can disclose a browser-generated mDNS name to the
authenticated peer and the Cloudflare signaling relay. Only a valid UUID-shaped
remote `.local` name is admitted; numeric remote candidates are rejected rather
than used to probe a caller-selected private destination. Other hidden or malformed
names, guest-Wi-Fi client isolation, VPN policy, mDNS-incompatible browsers,
non-UDP, non-host, or global candidate
selection, unavailable or ambiguous candidate-pair statistics, and negotiation
timeout all fail closed into the single SFU route. The client never adds TURN to
make a route appear LAN-local.

The minimal frame families are:

| Transport              | Operation                       | Purpose                                                          |
| ---------------------- | ------------------------------- | ---------------------------------------------------------------- |
| room API               | snapshot / heartbeat            | deliver canonical state after connect, gap, or recovery          |
| WebSocket              | clock request / response        | estimate server-clock offset and RTT                             |
| room API               | playback command                | idempotent play, pause, seek, select, next, or previous intent   |
| room API response      | command result                  | accepted revision or typed conflict for the caller               |
| WebSocket server event | playback PREPARE                | identify an exact target and bounded readiness decision          |
| room API               | playback READY                  | prove that this presence incarnation armed that exact transition |
| WebSocket server event | playback COMMIT                 | publish the sole audible start/paused anchor                     |
| WebSocket server event | playback CANCEL                 | cancel a superseded or invalid transition                        |
| room API               | ended / unavailable observation | submit an authorized, revision-fenced media observation          |
| snapshot + local prep  | late-join catch-up              | project the current anchor without restarting the room           |
| targeted WebSocket     | system-audio offer/answer/ICE   | negotiate one authority-checked LAN route without relaying media |

WebSocket frames use a versioned exact-key schema. HTTP bodies use their
route-specific exact-key and schema contract; not every HTTP body carries a
protocol-version field. Payload sizes, numeric ranges, target kinds, and string
formats are validated before state access. Unknown or stale inputs are rejected
without mutating the room.

### 4. Canonical timeline and fences

The Durable Object stores a non-ticking anchor rather than writing once per
second. The first schema named its fields as below, and PRO snapshot
schemaVersion 2 keeps those names, the transitional `presence.coordinatorEpoch`
included (§13). The pending transition is stored state and never part of a
snapshot:

```text
presence.coordinatorEpoch       room/control incarnation fence
playback.revision               canonical playback revision
playlistRevision                canonical queue revision
runtime                         awake | sleeping
playback.state                  idle | paused | playing
playback.queueItemId            queue occurrence or null
playback.youtubeVideoId/index   immutable YouTube identity when applicable
playback.positionSeconds        position at the anchor
playback.updatedAtMs            anchor server time
pendingPlaybackTransition       null | persisted PREPARE/cohort/READY descriptor and start kind
```

For a playing state, canonical position at server time `t` is:

```text
playback.positionSeconds + (t - playback.updatedAtMs) / 1000
```

Paused and sleeping states do not advance. The server rewrites the anchor only
on a meaningful mutation, sleep boundary, or accepted recovery action. Browser
observations may be telemetry, but they cannot overwrite the anchor.

Participant-originated canonical control mutations are authenticated to the
current member and presence incarnation. Endpoint-specific requirements also
include a cryptographically random idempotency key and the applicable base
revision: playback commands use `playback.revision`, queue snapshots use the
room CAS revision, and effects or queue-mode writes use their own revision
contract. Presence heartbeats, Developer API operations, and alarm-driven state
maintenance have separate authentication and fencing contracts; they do not all
carry that participant tuple. The server serializes each mutation, stores a
bounded idempotency receipt where the endpoint requires one, and returns either
the accepted state or a typed revision conflict. Reusing a supported key can
therefore recover a lost response without repeating a seek, skip, or queue
transition.

The following fences are independent and all must match where applicable:

- `coordinatorEpoch` (control incarnation): advances at empty-room sleep/wake
  and hard security/lifecycle boundaries; explicit tab takeover rotates only
  that participant's presence incarnation; it is never an elected-participant
  epoch;
- `presenceIncarnationId`: fences an older tab using the same cookie session;
- `playbackRevision`: orders every canonical playback mutation;
- room and playlist revisions: serialize queue mutations and projections;
- server-issued `transitionId` plus `basePlaybackRevision`: identify one
  readiness barrier; and
- immutable target identity: `queueItemId` plus the canonical R2 asset or
  YouTube video/sub-index identity derived by the server.

An ordinary participant joining or leaving an already-awake, non-empty room
does not advance the control incarnation. The empty-room sleep boundary and
first-member wake do. There is no election epoch because there is no elected
authority.

### 5. Server clock synchronization

Audible scheduling uses the server clock, not another browser's clock. The
client sends a clock request ID and `clientSentAtMs` (t0) over its signaling
socket; signaling answers with a version 2 `pro-clock` reply that echoes them
with `serverReceivedAtMs` (t1, the frame's arrival, stamped before anything
awaits) and `serverSentAtMs` (t2, stamped at the send), both integer
milliseconds. With its own receive time t3 the browser computes the RFC 5905
offset ((t1 - t0) + (t2 - t3)) / 2 and delay (t3 - t0) - (t2 - t1). It refuses
a sample whose wall-clock round trip differs from the monotonic one by more
than 50 ms, whose server stamps run backwards, or whose server hold exceeds the
round trip, checked in that order. It keeps the lowest-delay sample in the
current sampling window, samples at 0/120/300/700/1,500 ms after connect,
refreshes the window every 30 seconds, and maps PREPARE deadlines and COMMIT
timestamps through that offset. A sample is READY-fresh for five seconds.

Each candidate keeps its send and its receipt on both device clocks (t0 and t3
on `Date.now()`, and `performance.now()` at each). Every reply that matches a
pending request, refused or not, is a new reading of both clocks: before the
reply itself is judged, each candidate whose wall time moved more than 50 ms
against its monotonic time since its own receipt (a step, or a pause only one
clock counted), or since its own send, is dropped. The move since the send adds
the move inside the candidate's own ping, which the per-ping check lets through
with half of it in the offset. Measuring each candidate from both keeps moves
of 50 ms or less, inside its ping or after it, from adding up unnoticed: they
leave a kept candidate's offset off by at most 50 ms (half the move inside its
ping plus the move since its receipt), beyond the uncertainty of its delay. A
refused reply that spans a step still drops the samples from before it. An open
READY round whose best sample is dropped starts its tally again. Each detection
is recorded once (`clock-discontinuity`), against the newest sample dropped,
with its move from that sample's receipt or, when only the move from its send
is past 50 ms, from its send (`measuredFrom`). The check runs only at such a
reading and at a READY decision, never when a candidate is read: after a device
sleep that paused the monotonic clock it would drop valid candidates at every
read. So after a step that only a refused reply shows, the pool can stay empty
until the next accepted sample (a scheduled connection or 30-second refresh
request, or a fresh READY round). An issued lease, the READY decision included,
stays as it is: for its five seconds on the wall clock a READY decision is
what `captureClockSnapshot` and every acquisition, passive or fresh, return,
across such a step too. Past them, while the pool is empty, a passive
acquisition fails closed instead of playing off by the step.

Fresh calibration sends requests at 0/80/180 ms. Two usable responses finish the
round early with the lowest-delay estimate; otherwise 220 ms ends sample
selection only if a usable response has arrived (a refused sample is not one).
Either decision waits instead while the round's best delay is more than 20 ms
above the lowest delay among the connection's other samples of the last 60
seconds and a request the round has already sent is unanswered and could still
come back faster than that best: a reply held on one side (a busy main thread, a
dozing radio, a queue) moves its offset by half the hold. The wait sends
nothing. It ends with a decision on the round's lowest-delay sample at the first
usable reply that brings the best within those 20 ms, once no request still out
could come back faster (each is answered, refused or expired, or past its send
plus the best's delay, a horizon that moves as the best improves), or at a
caller's budget. A wait never carries the decision past a server deadline that
deciding at once would meet for one of its callers, judged on the best's own
offset, which the decision uses. Such a caller's last meetable moment is 20 ms
before the server reaches its deadline on the latest offset the best allows,
which leaves room for the decision timer to fire late. That latest offset is
the best's offset plus half its delay's excess over that lowest delay, the most
a hold on its receipt can have lowered it, so a reply within 20 ms of that
lowest delay that comes back before then still meets the deadline. The
wait's timer is armed at the earlier of the horizon and the earliest such
moment, and a due decision at or past one decides on the best at once, so the
deadline holds while that timer fires no more than 20 ms late. A caller already
past its deadline neither holds nor cuts the wait. Each due decision computes
these moments again on the best it has, and a caller that joins a waiting round
is checked when it joins. The other sample is only a reference for the delay the
route allows, never the round's result: with none, the round decides as
before; a uniformly slow route, whose samples are as slow, decides on its first
usable reply past the window as before; and a round whose replies are all slow
decides on its best.
Before a decision uses the round's best, the best is compared with
one reading of both clocks. A decision on a reply (the second usable response, a
usable one past the window or during a wait, or a refused or expired reply that
reaches a round past its window or waiting) uses that reply's receipt, which the
check above has just compared every sample with; the window, a wait's timer, a
caller that joins a waiting round and a caller's budget take a fresh reading,
because a slow route may not have shown a step yet. A best that moved is
dropped as above and the round keeps waiting. With no usable response yet, the
round remains pending until its first one or the callers' individual bounded
budgets while a request is still out.
Past its window with no usable response and no request left to answer, it closes
as cancelled at once: its callers get no clock, and the next fresh caller starts
its own burst. A caller's budget never waits: a sole caller decides on the best
it has, or gets no clock without one, and a shorter budget among several is
handed the round's current best while the round goes on. Expired/aborted callers
cannot cancel a surviving caller's wait, and each success still checks that
caller's server deadline. Disconnecting or closing the last wait discards the
round's outstanding requests, so late replies cannot revive it.

The App opens a PREPARE's READY round when it accepts the PREPARE, beside the
media preparation, as the visible-return reconciliation calibrates before it
decodes. It joins a round still open for the work the PREPARE replaces (a
PREPARE delivered with no CANCEL first, or a reconciliation) before that work's
wait ends, reports READY once both the media and the round are done, keeps that
decision for its COMMIT, and ends the wait at once when its media cannot play.
A browser may prepare media without a fresh sample. Since 9.0.851, with that
round opened at acceptance, it reports READY only with the decision the round
selected (READY-fresh when selected), which the transition keeps through its
media preparation and its COMMIT, and only while that decision meets the PREPARE
deadline; otherwise it reports failed and later uses exact-checkpoint catch-up.
READY v1 reports only `ready | failed`, not an asserted uncertainty value.
Existing platform-specific YouTube output-delay compensation remains local
execution data and must not change the canonical room timeline.

### 6. PREPARE → READY → COMMIT

Commands that can begin or relocate audible playback—select, play/resume,
playing seek, next/previous, automatic advance, and wake—use one server-owned
transition:

1. The server aborts any older transition, resolves the target from the
   canonical queue, increments `playbackRevision`, persists a PREPARE descriptor
   with its start kind, and broadcasts `playback.prepare` naming that kind.
2. The candidate set is the bounded authoritative active-presence set at
   PREPARE, represented by server-issued presence-incarnation IDs. It is not
   derived by asking the PRO object to enumerate signaling sockets. A presence
   that joins later cannot delay that transition; a departing presence is
   removed from the cohort.
3. Each browser loads or resolves the exact server-fixed source and seeks
   silently while it calibrates its clock, then sends one `playback.ready`
   result. The server fences it to the authenticated presence incarnation,
   transition ID, and base playback revision; the local preparation token
   carries the target identity.
4. When every candidate is ready, every candidate has returned a terminal
   `ready | failed` report, or the bounded decision deadline arrives, the
   server fixes the canonical target and chooses a future `executeAtMs` using
   the fixed 700 ms COMMIT lead. A reported failure cannot later become ready,
   so waiting until the deadline after every candidate has already reported
   adds latency without changing the accepted cohort.
5. The server persists the playing anchor and broadcasts one
   `playback.commit` that names the same start kind. Only that frame may make
   a prepared client audible.
6. A candidate that did not become ready is excluded; the room starts without
   it, and it later follows the catch-up path.

Pause is a server-ordered sound-off commit and does not wait for readiness.
Seeking while paused updates a paused anchor without making sound. A later play
still uses the barrier. A seek of a playing YouTube video to two or more
seconds past its server-known length is that video's natural end: the room goes
on by the same repeat, playlist, and last-track rules.

A command that arrives while a start is being prepared acts on that start.
Play joins it. A seek within the media being prepared, also after a pause,
prepares it again at the new position; when that media is not the committed one,
the App names the transition it saw in `pendingTransitionId`, and a name that is
no longer pending is refused as a revision conflict. A seek without the name
moves the committed media. Pause cancels the start: it keeps the position of a
move within the committed media, keeps the row that a room goes on with after a
removal selected, and leaves a room idle that had not started yet. Developer API
commands name nothing and always act on the pending start, in the order the room
receives them; an earlier API command whose start is kept ends as `applied`.

Next and Previous step on from the start that the App names in
`pendingTransitionId`, so the room moves by as many tracks as one person
pressed. A press that names nothing was made without seeing a pending start and
steps on from the committed track: two people pressing Next at the same moment
share one step.

The cohort is the room's active presence, so it can name a member who is still
entering. Its signaling ticket was signed before the PREPARE; signaling then
sends the PREPARE once when that member's socket opens, and the App keeps the
playback frames of a channel that opened before its room is ready.

A newly accepted command atomically supersedes an in-flight transition. The
server publishes `playback.cancel` for the old `transitionId`; late READY,
COMMIT, timer, report, and media callbacks for it are harmless because their
fences no longer match.

The readiness deadline is three seconds after PREPARE (the existing
user-facing budget), and a transition COMMIT executes 700 ms after the server
decision. Both values live in the PRO playback timing home
`cloudflare/pro-room-playback-timing.ts` (`PRO_ROOM_PLAYBACK_TRANSITION_DEADLINE_MS`
and `PRO_ROOM_PLAYBACK_COMMIT_LEAD_MS`, resource ownership RO-03). A direct
COMMIT, which has no transition (for example pause, stop, a paused seek, or a
start while no realtime presence remains), uses the same lead; a queue edit or
playlist switch that clears playback commits its idle anchor at once.

Removing the playing row, or moving it to another playlist, commits that idle
anchor and then prepares the next row on the new playback revision, so the room
is silent only while its devices prepare. The next row is the one a Standard
room picks: the first remaining row after it, else the nearest earlier one;
with shuffle, the shuffled order, which wraps only under repeat-all and
otherwise ends playback. A track that was already chosen and is still in the
playlist is prepared again instead. A paused room only selects the next row,
paused at its start. Nothing starts by itself while system audio is shared.
Clearing the queue or a Developer API key's own rows, and switching playlists,
still stop playback.

Normal all-ready transitions commit immediately. The PRO room Durable Object
persists the readiness deadline and installs a one-shot alarm; there is no client deadline-nudge
endpoint and no recurring server timer. If persistence completes after the
nominal deadline, alarm scheduling uses a next-tick deadline so PREPARE cannot
remain stranded.

Every PREPARE and every transition COMMIT names the transition's start kind in
the optional top-level field `timingMode`, typed by the start-kind union
`ProRoomPlaybackTimingMode` of the same timing home. The server classifies once,
when it opens the transition: `zero-start` for a start from silence (play from
idle, select, next, previous, and the automatic advance after ENDED or an
unavailable item) and `scheduled-control` for resume from pause, a playing
seek, and the wake transition. The stored transition keeps its kind, so a
coalesced ENDED report, the PREPARE in a command answer or a signaling ticket,
and the COMMIT always agree. A direct COMMIT names no kind and reads as
`scheduled-control`, as does an unknown value. The App grants learned startup
lead only to a zero-start transition it prepared: the COMMIT that matches that
PREPARE starts with the kind the COMMIT names, and a heartbeat snapshot or
reconciliation that lands the prepared checkpoint before that COMMIT starts
with the kind the PREPARE named. Catch-up and participant-local paths stay
`scheduled-control`, so the field describes the server's transition, not the
path a client took. The PRO Worker names the kind since PRO snapshot
schemaVersion 2. Earlier PRO Workers encoded zero-start as a 2999 ms deadline
and a 699 ms COMMIT lead. The App stopped reading that encoding when it stopped
reading snapshot schemaVersion 1: a transition COMMIT without the field is
`scheduled-control` at any lead. The PRO Worker stopped reading the deadline in
the PRO-only release after that: a stored transition without the field, which
only a Worker before schemaVersion 2 wrote, still loads and commits with the
700 ms lead, and its PREPARE and COMMIT name `scheduled-control`, as the App
reads a COMMIT without the field. A stored transition whose field names an unknown
kind is refused on load (the Worker drops it without a CANCEL); reading an
unknown value as `scheduled-control` is the App's rule for the wire. Phase 6
of the structure improvement plan builds on this contract unchanged: the kind
on every PREPARE and transition COMMIT, the classification, the time basis,
the three-second barrier, the 700 ms lead, the event envelope, and the
signaling event budget.

### 7. Late join and recovery

A late participant receives the canonical snapshot, opens the signaling
channel, and starts a clock-sample burst. It downloads the same R2 object or
resolves the same YouTube identity, then prepares a local catch-up fenced to
the current control incarnation, playback revision, and target. This is not a
new server transition and does not add the participant to an already-frozen
PREPARE cohort.

- For paused playback, it seeks to the canonical paused position and remains
  paused.
- For playing playback, the browser projects the non-ticking server anchor to
  its best current server-time estimate after local preparation, then joins at
  that projected position. A fresh clock sample is required to report on-time
  READY, but snapshot catch-up can use the receive-time fallback while
  calibration converges. A COMMIT received without a matching prepared run uses
  the same revision-and-target-exact catch-up path.
- If the room revision changes during preparation, catch-up is cancelled and
  restarted from the newer snapshot.

A browser can also diverge locally without a new server revision: mobile
WebKit may pause its iframe while the document is hidden even though the
canonical server timeline remains `playing`. Foreground recovery, an
`unchanged` local Play result, and the PRO Sync control therefore use a narrow
participant-local reconciliation path. It fetches a fresh snapshot and
re-applies only the exact current room/epoch/revision/queue/media identity to
that browser. It neither creates a room command nor relaxes the monotonic
COMMIT fence, and it is rejected while a newer PREPARE or COMMIT is active.

Late join never opens a new room-wide barrier and never rewinds participants
that are already playing.

### 8. ENDED and unavailable arbitration

Browsers report observations; they do not directly advance the room. Because an
accepted `ended` or `unavailable` report still mutates the canonical queue, the
server accepts either report only from the owner or a delegated administrator
whose `playback.control` permission is currently enabled. An ordinary member's
report is rejected before duration, revision, or media evidence is considered;
in particular, an unknown duration can never turn a member observation into
authority. The one exception is an `unavailable` report about a file: every
participant may say that its own device cannot open it, and that alone never
moves the room. Every authorized report uses a unique idempotency key and includes
the exact locally accepted playback revision, queue/media identity, observed
position, and finite duration when the browser exposes one. The observation
revision is captured before entering the client command queue and is never
rebased onto a later canonical revision. A device that could not start the media
of a commit reports `unavailable` for the revision of that commit. It holds what
it learned while the room was still preparing that media, or was paused.

- An `ended` report is accepted only for the currently committed playing
  target. For finite media, both the observed cursor and server-projected anchor
  must be within `min(2 s, max(250 ms, duration * 1%))` of the declared end. For
  live/unknown-duration YouTube media, the revision must have played for at
  least 750 ms and the observed cursor must be within 10 seconds of the server
  projection. This narrow fallback avoids rejecting every legitimate
  live-stream end without accepting an immediate spurious event. The first
  accepted report performs one compare-and-swap advance; duplicates become
  stale after the revision changes.
- An `unavailable` report speaks for one device. The server keeps the reports of
  the committed revision in memory and passes a YouTube video over once every
  participant with `playback.control` has reported it, and a file once every
  participant has and one of them has `playback.control`. Until then it answers
  `unchanged`, and the other devices play on. Exact revision, queue occurrence,
  media kind, and YouTube sub-item identity are checked before the one server
  reducer can advance.
- An `unavailable` report keeps a paused room paused: the next item waits at its
  start, unless a start with sound was already being prepared.
- Reports from a prior item, prior transition, replaced tab, prior control
  epoch, or already-advanced revision cannot affect playback.
- While a transition is pending, a report about the outgoing track may only join
  it: an `ended` report, or a YouTube playlist's own step into its next video
  (`next` with `automatic: true`), whose result differs from the pending target is
  stale, so it cannot replace what a person just chose. An `unavailable` report
  is stale in the same way unless the pending target is the media it names.

Natural completion also has a server-owned path. While at least one participant
remains, owner departure or browser suspension does not pause the playlist.
The Durable Object resolves finite media duration from immutable R2 object
bytes or the App Worker's signed, private YouTube metadata service. A
playback-authorized browser may additionally attest its decoded **file** length
in the exact PREPARE READY response or a separate, active-session asset-duration
report after a slow preparation or late join. Ordinary listeners and iframe
durations cannot set the server's ending boundary. File evidence is private
metadata bound to the immutable asset version, byte length and room generation;
the bounded queue-occurrence cache is reconstructed from it when needed.
YouTube evidence remains bound to the video/subindex and expires as before.

Every completed upload, browser or Developer API, queues one bounded server
inspection of the stored object. The App sends no length with a completion. The
server still accepts one, as part of the completion receipt, but it is never
timing evidence.
Server lengths are stored with the reader version that measured them. Lengths
from an older reader (8.9.5-8.10.0) and earlier client-supplied upload lengths
count as absent: the playing file is measured again on its next playback, not
in a deployment-wide sweep. Existing rooms otherwise learn lengths during
playback inspection or authorized preparation, without reupload or playlist
reset. Decoded controller evidence takes precedence over server evidence,
except that a controller length more than 10% shorter than a server
measurement of the same asset version is ignored, or replaced when the
measurement arrives later; the measurement stays as a floor beneath accepted
controller values. A decode reported before any current measurement queues one
bounded server read; a decode stored by 8.10.0 without one gets that read when
its file next plays or is prepared. A failed or timed-out object read is not an
answer: it is not recorded as an unknown length, so the next decode report
reads again, and a playing file's failed read is retried like a failed
metadata lookup, after 5 s, 30 s and then every 5 minutes. That includes the
read behind an 8.10.0 decode, and one the queue refused near state capacity;
the alarm wakes an otherwise idle room for it. MP3 frame-count headers
inconsistent with the audio span (after recognized ID3v1, APEv2, Lyrics3v2 and
appended ID3v2.4 tags) and fragmented MP4 timelines remain unknown rather than
too short. A CBR 'Info' count must itself span the audio to within one frame,
at the exact average length of the first audio frame after the Info frame
(FFmpeg writes a low-bitrate stream's Info frame at a higher bitrate). A VBR
count needs a stream byte count within the 1/16 concatenation tolerance, and
behind a leading ID3 tag larger than that tolerance, or without a byte count,
it is replaced by the bounded frame scan. Known limit: a VBR count still
accepts an appended part smaller than that tolerance. Neither a metadata
timeout nor an unsupported format rejects an otherwise successful upload.
Optional metadata is omitted near room-state capacity rather than making an
existing room unloadable; a refused metadata answer still records its retry
backoff, and withdraws an earlier "not found" answer as an applied one would.

The next Durable Object alarm includes the canonical anchor's ending time.
After pruning expired presence, the alarm advances through the same reducer,
PREPARE/COMMIT, and durable broadcast outbox as authorized browser observations.
Pending manual transitions, explicit pause, an empty room, and system audio
suppress this timer. Server-parsed lengths have two seconds of conservative
grace for container padding and YouTube duration rounding; controller-attested
decoded file lengths do not need that grace. Browser ENDED can still settle
the boundary sooner. A new seek/selection/repeat revision cannot inherit an old
ending action, and the last participant's departure retains the existing
sleep/freeze behavior.

Live or unknown YouTube lengths, a single missing-video answer, API failures,
and files exceeding bounded metadata inspection do not become permission to
skip. They retain the authorized observation path and metadata retries that
back off to fifteen minutes (from one minute for live or unavailable answers;
failed lookups first retry after 5 and 30 seconds). Explicit server-verified
non-embeddability, terminal upload failure, or two YouTube "not found" answers
(an empty result: deleted, or private to the key) from separate lookups at
least a minute apart are automatic unavailability verdicts; a live stream never
is. Repeated unavailable targets, reported or verified, are bounded so an entirely unplayable repeat
queue becomes idle instead of cycling forever.
A YouTube playlist row without a traversal manifest counts as its one known
video. Its end goes on to the next row, or ends the playback when nothing
follows. No ordinary
participant gains manual playback control. See the
[implementation and verification record](pro-autonomous-playback-2026-10-12.md).
File registration and legacy backfill are covered in the
[duration persistence record](pro-file-duration-registration-2026-10-12.md).

Queue traversal, shuffle, repeat-one, repeat-all, and YouTube playlist
sub-index selection are server reducer operations. UI controls, ENDED reports,
BOT requests, and Developer API requests all invoke that same reducer. With
repeat-one, a pressed Next that finds no next track starts the current media
again; an automatic step or an unavailable video ends there. Previous
starts the current track again once it has played for more than three seconds, as
in a Standard room. A YouTube video without a known length, such as a live, goes
to the previous track at any time. When Previous leads to a video that turns out
to be unavailable, the reducer goes on backwards, and back to the media where
Previous was pressed when nothing before it plays. `previousWalk` stores that
start with the playback revision it belongs to, so any later change of playback
ends it. While
shuffle is on, the videos inside a playlist row also follow a shuffled order
that starts at the selected video. The room stores a seed, the row, and that
start in `playlistVideoShuffle` instead of the order itself, outside the
exact-key `queueMode` object and outside every public answer. Previous goes back
into a playlist row at its last video, so the room also keeps the start of the
playlist row that playback left last. A pending
transition has its own start there until COMMIT. A command that acts on the
pending start stays in its order, and a report or an unnamed press that joins it
leaves that order alone. A video chosen by hand always starts a new order, also
when it is the one being prepared. The App's own selection of the same video at
a later position, which moves the start of a live to the point on air, stays in
the order of that start. The room refuses it with `409
PLAYBACK_OBSERVATION_STALE` when something else is already being prepared,
because that choice is newer.

A YouTube playlist starts at the video that its link names. When Next or a
natural end has led past the end of the playlist under repeat-all, the room
stores the playlist rows of that moment in `laterRoundRows` and enters them at
their first video from then on. A track that someone chooses, the end of the
playlist, and a switch to another playlist remove the field.

### 9. Presence, sleep, and wake

Presence remains a server-owned membership concept and contains no coordinator
identity. PRO snapshot schemaVersion 2 also drops the
`coordinatorParticipantId: null` compatibility field that the first schema
kept; the stored room state still holds that key as null. When the final
participant disappears, the Durable Object:

1. adopts the target of an unfinished transition, because nobody is left to
   prepare it (2026-12-26);
2. otherwise projects the current playing anchor to the server removal time;
3. records whether the room should resume playing;
4. changes the runtime to `sleeping`; and
5. persists once.

No departing browser supplies an authoritative final playback checkpoint, and a
returning one only within the bounds below. An explicit HTTP presence close
provides the best boundary. A dropped WebSocket does not itself rewrite
canonical presence; heartbeat expiry remains the fail-safe for an abruptly
vanished device.

The first returning participant wakes membership but does not unilaterally
start audio. If the frozen playback state is `playing`, the server creates a
wake PREPARE whose initial cohort contains that returning presence. It commits
when the cohort is all ready or when the bounded deadline alarm fires.
Additional participants do not enlarge that cohort and use the pending
transition or late catch-up path.

One entry goes on without that PREPARE (2026-12-26). When every device of a room
loses its network, the room falls asleep under listeners whose loaded media
plays on. A device that enters again after its presence lapsed names what it
still plays in the `X-MXQR-Pro-Playing-Checkpoint` header: queue item, playback
revision, room epoch and position. The room goes on from there when it is
exactly as that sleep left it (the same playing item, one freeze and one epoch
later, so nobody else entered) and the session has `playback.control`. The
position is kept between the frozen one and the one an awake room would have
now, and one that is at most two seconds behind the latter counts as that one,
because the request took time to arrive. Any other entry, and one without the
header, wakes the room from the frozen position as above.

### 10. Hibernation and cost boundary

Hibernation has two separate ownership boundaries:

- the signaling Durable Object owns the hibernatable browser sockets and
  bounded authenticated attachments (room, participant, presence incarnation,
  control incarnation, ticket sequence, and rate-limit state); and
- the PRO room Durable Object owns the persisted canonical room state,
  transition descriptor, cohort, and READY map, but no browser sockets.

The signaling object validates its persisted authoritative presence high-water
mark when a socket is admitted or rehydrated. The PRO object reconstructs an
active transition from storage, not from signaling attachments.

Authoritative playback delivery is also durable. The PRO object persists a
bounded, revision-fenced PREPARE/CANCEL/COMMIT outbox in the same transaction
as the canonical state change. Signaling delivery is at-least-once; successful
fan-out removes the record, while timeout, partial fan-out, or service failure
is retried by alarm until a newer canonical revision supersedes it. Client
revision and transition fences make duplicate delivery harmless.

Signaling delivery has three classes and one outbox owner in the PRO object
(registry RO-07). A `presence` snapshot goes out in the background with three
immediate tries, then a durable marker the alarm retries; only it may advance
the signaling epoch fence. `playback` PREPARE/CANCEL/COMMIT records enter the
durable outbox before persist and leave after it: every persist that does not
opt out flushes the head, and the request that persisted waits for it. A
`transient` refresh hint is sent once with no record (RO-46), awaited after
persist at twelve sites and in the background elsewhere. The alarm sends a due
presence marker before the playback head; flushes triggered by an earlier
persist in the same alarm (prune, heartbeat durability) can send the head
first. An epoch change empties the outbox in its own persist, and the alarm
wakes at the earlier of the marker and the outbox head.

The canonical timeline advances mathematically from its stored timestamp; it
does not require heartbeat writes, a ticking interval, or continuous Durable
Object execution. Alarms are one-shot and used only for existing expiry/GC
work and an active transition deadline. A transition definition is durable;
READY is idempotent and may be resent after recovery.

Presence liveness currently uses the bounded HTTP heartbeat/expiry lease. That
lease may wake the PRO object for membership durability, but playback
correctness does not depend on a browser checkpoint or on a periodically awake
coordinator.

### 11. Failure semantics

- **Control socket lost before COMMIT:** the browser cancels the prepared run
  and remains silent.
- **Control socket lost after COMMIT:** already committed playback may continue
  from the last canonical anchor. The client enters recovery, reconnects the
  realtime channel, and applies a heartbeat snapshot rather than promoting
  itself to authority.
- **Control socket dead without a close event:** two scheduled clock requests in
  a row with no frame from the server count as a lost socket, and the same
  recovery follows. A clock timer that ran late on a frozen page does not count.
- **Reconnect or revision gap:** fetch/apply a complete snapshot, discard all
  stale callbacks, then use late catch-up. Events are never applied across a
  revision gap by guesswork.
- **Command response lost:** a caller may retry the same idempotency key; the
  server replays the bounded receipt where that endpoint supports receipts.
- **PRO Durable Object isolate restart:** reload the persisted anchor,
  transition, cohort, and READY map. Existing signaling sockets remain owned by
  the signaling object; a reconnecting participant receives the pending
  PREPARE in its ticket response, while the persisted one-shot alarm still
  decides the transition deadline.
- **Signaling Durable Object isolate restart:** rehydrate sockets from their
  attachments, validate them against the persisted room/control and presence
  high-water fences, and close stale incarnations. Canonical playback remains
  in the PRO object.
- **Playback fan-out unavailable:** retain the persisted playback outbox and
  retry it in revision order. A failed PREPARE may be superseded by its COMMIT;
  an undelivered COMMIT is retained ahead of a later PREPARE so reconnecting
  clients never observe the newer transition without its canonical base.
- **Presence fan-out unavailable:** after the bounded immediate attempts, the
  PRO object persists the newest presence revision and retries it from its
  alarm with bounded exponential backoff. A newer full presence snapshot
  supersedes an older failed delivery, and a successful delivery clears the
  durable marker. Revoked sockets therefore do not depend on unrelated future
  room traffic to receive the new high-water fence.
- **Deadline alarm delayed:** synchronization remains correct because the
  server chooses a new future COMMIT time after waking; only the wait becomes
  longer. A delayed alarm never authorizes a past start.
- **R2 or YouTube unavailable:** keep the canonical transition fenced and apply
  the server's unavailable policy. A client never silently chooses another
  track.
- **PRO control service unavailable:** ordinary rooms are unaffected. PRO
  clients may finish the current committed segment locally, but no new state
  mutation is accepted until server authority returns.
- **PRO LAN-direct target unavailable or incompatible:** the owner closes the
  direct fan-out and promotes the exact `publicationId` once to SFU. A receiver
  cannot elect itself, select a private fallback, or keep a mixed direct route.

### 12. Implementation boundary

The design's conceptual transport, authenticated-event-source, timeline, and
local-executor responsibilities map to the current modules as follows; the
capitalized concept names in the original plan were not shipped as source
symbols:

- `ProRoomApiClient` in `src/pro-room/api.ts` owns authenticated HTTP snapshot,
  control, READY/report, presence, and lifecycle requests;
- `ServerProRoomNetworkBridge implements ProRoomTransportBridge` in
  `src/pro-room/network-bridge.ts` and `session-controller.ts` connects the
  authenticated server-event transport to the shared room shell;
- `src/pro-room/runtime.ts` consumes server-authenticated identity,
  capabilities, snapshots, and revision fences; and
- `ProRoomPlaybackController` in `src/pro-room/playback-controller.ts` applies
  PREPARE, COMMIT, CANCEL, and snapshot catch-up to the local playback engines.
- `src/network/pro-system-audio-direct.ts` owns host-candidate-only peer
  negotiation and strict mDNS-local candidate-pair proof;
  `src/pro-room/system-audio-service.ts` owns the at-most-three-target decision,
  `(participantId, joinedAtMs)` fence, and same-publication SFU promotion.

The ordinary-room adapter remains the existing P2P host implementation. The
PRO adapter is the authenticated server channel. The coordinator election,
browser command executor, peer-star relay, and `connectProRoomTransport()`
authority path have been removed from the PRO runtime. Shared queue, chat,
effects, system-audio, file/R2, and YouTube modules now receive server-owned
PRO state through their dedicated adapters. Ordinary-room PeerJS behavior is
unchanged.

### 13. Transitional compatibility names

The first implementation checkpoint deliberately retained two internal names
without retaining their former authority semantics:

- persisted and wire-level `coordinatorEpoch` is the room/control incarnation
  fence; no participant ID is paired with it and no browser can advance it;
- local `network.appRole = 'host'` with `hostConn = null` is a compatibility
  mode for the shared media/UI shell; it creates no peer topology and grants no
  server capability.

PRO snapshot schemaVersion 2 removed the snapshot's constant fields of the
browser-coordinator era (`presence.coordinatorParticipantId`,
`viewer.coordinatorEligible`, `memberIdentityVersion`, and `authorityVersion`,
which also left the administrator directory answer) and kept both names
(owner decision 2026-10-28). `coordinatorEpoch` is a live fence that the PRO
Worker, the Signaling Worker (realtime tickets and the PRO server-event
envelope), and the App all carry, so renaming it would change both Worker
contracts and the App in one `all` release and gain no behaviour. Client-only
coordinator names that never reach the wire stay for the same reason. A rename
remains possible in a later schema version. Until then, new code must derive
PRO permissions from `room.context.capabilities` and must never infer PRO
authority from `appRole`, `hostConn`, or the legacy field name.

## Historical rollout plan and completed cutover boundary

The coordinator-free cutover is complete. There is no supported mixed old/new
PRO protocol. The following checklist preserves the rollout plan and required
cutover boundary; it is not evidence that every proposed checkpoint or typed
maintenance response was executed verbatim:

1. Back up/export PRO Durable Object and registry state and record the current
   Worker version IDs.
2. Enable a PRO maintenance gate that freezes each current anchor and rejects
   new old-protocol entry with a typed `PRO_PROTOCOL_UPGRADE_REQUIRED` result.
3. Deploy signaling changes that remove browser-coordinator authority, add the
   hibernatable capability-aware socket path, and retain media/decommission
   dependencies required by the new server path.
4. Deploy the PRO Worker schema, canonical reducer, timeline, and transition
   alarms.
5. Deploy the app Worker facade changes needed to pass the same-origin
   WebSocket upgrade.
6. Deploy the client and service-worker version that contains only the
   server-authority PRO adapter. Cached old clients remain rejected rather than
   joining a split control plane.
7. Run the control, sleep/wake, late-join, YouTube zero-start, R2 file,
   Developer API, BOT, ENDED, unavailable, and physical iOS/Android smoke
   matrix. Reopen PRO entry only after version IDs and live results are saved.
   The proposed post-observation rename of `coordinatorEpoch` and the local-host
   compatibility symbols was deliberately not part of that cutover, and PRO
   snapshot schemaVersion 2 kept them too (§13); the compatibility names retain
   the non-authoritative meanings defined above. Signaling tickets remain part of
   the server channel, while the former browser-coordinator election,
   command-dispatch/ACK storage, and peer-star branches remain removed.

A rollback cannot re-enable an old browser coordinator against server-authority
state. Recovery must restore a matched Worker/client/data checkpoint or
forward-fix the current protocol.

The checked-in PRO system-audio contract marker is
`single-stereo-v3+heartbeat-state-v1`; its `heartbeat-state-v1` part (9.0.0) moves the
system-audio state onto the PRO heartbeat replies. Each cutover requires one
full PRO/signaling/app release. If any component of that marker-changing candidate became live,
recovery treats the v3 system-audio contract as a forward floor:
it preserves all three components and repairs forward instead of restoring an
older app that can stop direct at its compatibility timestamp or an older PRO
Worker that still expires direct. Only an immutable checkpoint proving that no
cutover component landed may restore the pre-v3 set. The earlier protocol-v1
direct cutover and same-ID promotion invariants remain subsumed by this floor.

## Rejected alternatives

### Keep coordinator election and improve failover

Rejected. Faster election reduces an outage window but does not remove the
wrong authority boundary, stale browser clocks, host-role projection, or
topology rebuilds caused by a manager tab.

### Make every room server-authoritative

Rejected. Ordinary rooms are intentionally ephemeral and host-owned. Applying
the PRO manager to them would add server cost, playback metadata exposure, and
a new outage dependency without providing persistent-room benefits.

### Store only periodic browser checkpoints

Rejected. A checkpoint is an observation taken after local execution. It
cannot serialize concurrent commands, fence ENDED, or provide a shared future
COMMIT time, and it becomes stale when the writer is backgrounded.

## Documentation alignment

The persistent-room operations document, heartbeat ADR/benchmark, and
historical full-project audit now distinguish the server-owned PRO control
plane from ordinary-room host behavior. In particular, a system-audio publisher
lease is not room authority, presence topology is not an election, and
hibernatable sockets belong to signaling rather than to the canonical-state
object.

The ordinary-room host descriptions in `README.md`,
`docs/design/playback-state-machine.md`, and
`docs/project-analysis/2026-05-24/*` are **not** conflicts when they describe
ordinary rooms. They should be labelled as ordinary-room/P2P behavior wherever
the scope could otherwise be mistaken for PRO.

## Acceptance criteria

- No PRO snapshot, ticket, UI state, or protocol event exposes a non-null
  coordinator participant or depends on one. PRO snapshot schemaVersion 2 has
  no `coordinatorParticipantId` (the first schema exposed it only as null);
  both keep the transitional `coordinatorEpoch` control-incarnation name.
- No browser-originated timestamp or playback checkpoint can replace the
  canonical server anchor.
- Concurrent UI, BOT, Developer API, ENDED, and unavailable actions converge
  through one reducer and one monotonic revision order.
- A stale tab, old transition, old item, or duplicate command cannot mutate
  current playback.
- A late participant catches up without restarting or rewinding the room.
- Empty-room sleep and first-participant wake work without electing a browser.
- The PRO state object can remain inactive while playback is logically running,
  and the signaling object can hibernate with browser WebSockets attached.
- An all-LAN PRO system-audio publication sends no media through Cloudflare,
  while the PRO object and authenticated WebSocket remain authoritative.
- One failed or incompatible direct target promotes the same publication once
  to SFU; no active publication mixes direct and SFU listeners or demotes back.
- System audio has one publisher and at most three receivers; a fifth active
  device revokes the share, and direct signaling is denied after canonical SFU
  promotion.
- Ordinary rooms retain their host-P2P behavior and continue operating during
  a PRO control-plane outage.
