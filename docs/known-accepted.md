# Known And Accepted Risks

Originally opened on 2026-05-12 after the app-state decomposition and playback
ownership refactor; later entries carry their own acceptance dates. Paths and
the continued reachability of the listed tradeoffs were statically rechecked on
2026-08-30. Static review does not replace the real-browser checks called out
below.

This document prevents future audits from repeatedly reporting intentional tradeoffs. It is not a bug backlog. Anything here should still be revisited if MUSIXQUARE becomes a larger public multi-tenant service, adds discoverable public rooms, or introduces a new app bootstrap lifecycle.

## Current Accepted Items

### 1. YouTube IFrame API Global

Files such as `src/youtube/player.ts`, `src/youtube/iframe.ts`, and `src/youtube/handlers.ts` declare the browser-provided `YT` global using the local `YTNamespace` type.

This is accepted. The YouTube IFrame API is injected at runtime by YouTube, not imported as a normal npm module. The current code no longer relies on broad `as any` escapes for this path.

### 2. Best-Effort Cleanup Around Closed Media And Network Objects

WebRTC connections, PeerJS-compatible connections, media calls, and Web Audio nodes can throw during cleanup when they are already closed, partially initialized, or browser-disconnected.

This is accepted when the cleanup path is best-effort and the owning state is already being cleared through MUSIXQUARE state/event contracts. Do not convert these paths into hard failures unless there is a concrete recovery behavior.

### 3. Long-Lived SPA Resources

The app intentionally keeps some resources for the full page lifetime:

- singleton `AudioContext`
- app-level bus listeners registered during bootstrap
- the sync worker and in-process storage bridge
- service-worker registration update timer

This is accepted under the current contract: `app.ts` bootstraps once per page lifetime. If the app ever supports runtime re-bootstrap, micro-frontends, or hot-swapping the root app without a reload, this item must be reopened.

### 4. File Recovery Requests Are Not Operator-Only Commands

`REQUEST_CURRENT_FILE` and `REQUEST_DATA_RECOVERY` are data-plane recovery messages, not playback-control commands. A non-operator guest still needs to request the current file or missing chunks to become playable.

This is accepted only while host/session/current-track guards remain in place. Do not "fix" this by adding operator checks; that would break late join and recovery flows.

### 5. Partial Standard-Room P2P Schema Validation

Standard-room P2P and browser transport messages are not all validated through
a full schema library. Every declared message type is now inventory-guarded as
either a lightweight bounded validator or an explicit handler-authority
compatibility case. Sensitive handlers still treat session participants as
untrusted and apply connection/session/current-track checks.

This is accepted only for the current temporary, invite-code standard-room threat model. PRO persistence and Worker HTTP/WebSocket boundaries have separate runtime validators, bounds, and authority checks and are outside this standard-room P2P exception; this statement does not claim that every stored envelope uses exact-key validation. Reopen this item before exposing discoverable public standard rooms, feeding partially validated standard-room messages into persistence, or changing the standard-room trust boundary.

### 6. Browser-Only API Test Gaps

Some behavior cannot be proven by jsdom unit tests alone:

- Media Session lock-screen behavior
- service-worker cache/update behavior
- real YouTube iframe state ordering
- WebRTC DataChannel and MediaStream timing
- iOS/Safari background and audio policy behavior

This is accepted as a test-layer boundary. The right mitigation is targeted Playwright/manual device verification, not over-mocking browser APIs until tests stop resembling production.

### 7. `document.execCommand` Fallbacks

Some UI paths still use `document.execCommand(...)` as a compatibility fallback for text insertion/copy behavior.

This is accepted while modern alternatives are not equivalent across the supported mobile/browser surface. Reopen if a target browser removes the API or if a specific command path fails in production.

### 8. Fixed-Scale Mobile Application Surface

The main MUSIXQUARE SPA intentionally disables browser page zoom with both
viewport metadata and an iOS gesture-cancellation fallback. This is accepted
because the product is a dense, fixed-layout playback application whose seek,
volume, drag/reorder, swipe, drawer, safe-area, and embedded-media controls
share one viewport coordinate system. Browser zoom changes that system during
interaction instead of reflowing a document.

This exception applies only to the main app shell. Preserve the remaining
accessibility contracts and direct users who require whole-screen
magnification to OS display zoom or the OS magnifier. Do not reopen this as a
generic accessibility finding without the product/design and physical-device
conditions in `docs/mobile-app-zoom-policy.md`.

### 9. Localized YouTube Display Titles in PRO Rooms

Standard rooms use the host-resolved YouTube title as the room-wide display title.
PRO room participants may display the title returned by their own localized YouTube iframe. Differences in localized display titles between PRO participants are intentional and are not treated as playback divergence. Queue identity and playback timing remain server-authoritative. See [Queue Item Identity and Reorder](design/queue-item-identity-and-reorder.md).

### 10. Local Development Origins in Production CORS Allowlists

Accepted 2026-10-11 by the owner. The production `ALLOWED_ORIGINS` of the PRO
room and Remote Share Workers (`cloudflare/wrangler.pro-room.toml`,
`cloudflare/wrangler.remote-share.toml`) include `http://localhost` and
`http://127.0.0.1` on ports 3000, 5173, and 4173 so local development builds can
call the production services. The PRO room Worker answers allowed origins with
credentialed CORS. Only a page served from the visitor's own loopback address on
those ports can use this, and every request still passes the Worker's normal
session, PIN, and rate-limit checks. Revisit if a production Worker gains a
privileged browser API that should be reachable only from public origins.

### 11. Public PRO Room Seat Holding and Join Floods

Accepted 2026-10-11. A public PRO room (no entry PIN) admits anyone who has
the room code. The room Durable Object reserves one of its 100 presence places
for the owner, keeps session-create receipts in their own ledger with 16 slots
of owner headroom, keeps presence-close receipts in another ledger (one per
stored session), and soft-throttles successful non-owner joins to 200 per 10
minutes per client IPv4 address or IPv6 /64. These measures reserve
the owner's place and receipt slots, so the owner can get in and act unless the
room's byte budget is also exhausted (below); they do not keep strangers out.
What remains accepted:

- One network, such as a venue NAT or a single attacker, can hold all 99
  non-owner places by keeping its sessions alive with heartbeats. A lower
  per-address limit would break a legitimate 99-device same-NAT venue, so the
  throttle bounds churn and refill, not occupancy.
- Join traffic spread across many addresses or /64 prefixes is not limited by
  the throttle. It can fill the 99 places, or fill the 240 non-owner receipt
  slots so that new non-owner joins fail closed with
  `ROOM_STATE_CAPACITY_EXCEEDED` for up to the 10-minute receipt lifetime.
  Owner entry and owner playback, queue, and media control keep their reserved
  place and receipt slots throughout.
- Ordinary members write no receipts to the participant ledger that protects
  playback, queue, and media control; only the owner and delegated
  controllers share its 256 slots.
- The reservations count places and receipts, not bytes. Every ledger, and
  every session and presence record, shares the room's 1.2 MiB core budget
  with media metadata and the rest of the room. At the longest accepted keys,
  public traffic can occupy about 101 KiB of session-create receipts (240,
  each for 10 minutes), 52 KiB of presence-close receipts (one per stored
  session, each until that session closes again or is removed, at most 24
  hours), the session and presence records of a full room, and about 50 KiB
  of security rate-limit records. A full room of 128 sessions and 100
  presences takes about 94 KiB with anonymous members, or about 153 KiB with
  account-linked members and their account member records (the 100-member
  limit counts accounts, and one account can hold several sessions), kept
  while the sessions exist. The 512 rate-limit records come from
  owner-recovery and owner-transfer attempts, which write one before their
  claim is checked (about an hour, keyed by the exact client address), and
  from wrong PINs (10 minutes, keyed by the IPv4 address or IPv6 /64, at most
  20 wrong PINs each, as in a Standard room). That is roughly 300 KiB in all with
  anonymous members and 355 KiB with account-linked ones. In a room whose
  legitimate core is already within that distance of the budget, owner
  admission and owner writes, including media reservations, can fail closed
  with `ROOM_STATE_CAPACITY_EXCEEDED`. A present owner can release most of it
  by enabling or rotating the PIN with "Everyone rejoins", which does not
  clear the rate-limit records; an absent owner has to wait for receipts and
  records to expire and sessions to leave, and a sustained distributed flood
  can repeat this. No byte headroom is reserved for the owner.
- The remedy is the owner's: enter through the reserved place and enable or
  rotate the PIN, choosing "Everyone rejoins". That revokes every other
  session and presence, purges all session-create receipts, and resets the
  throttle; the revoked sessions' presence-close receipts go at the next
  prune. The default choice, "Keep everyone", is not a flood remedy: it keeps
  every present session, strangers included, and revokes only dormant ones.
  People it keeps stay signed in to the room on that device, without the PIN,
  until they leave, are removed, or have not used the room for 30 days.
- A kick deletes the member's sessions, so coming back needs a new, throttled
  join; there is no ban list. The kick (and an "Everyone rejoins" PIN
  change) also writes a removal notice, so the updated App tells that browser
  why and does not re-admit it silently. It shows the notice once per tab;
  after that, deliberately opening the room again is an ordinary join. Up to
  256 notices (about 36 KiB of the core) exist at a time, each for at most 7
  days. Only owner and administrator actions write them, never public
  traffic, and each is written while a larger session record is deleted.
  Cached Apps older than 8.9.0 do not read the notice: until they update, a
  kicked member sees the generic refresh and can rejoin a public room with one
  Start tap.
- The throttle counters live only in Durable Object memory and are kept per
  room. A restart forgets them, and different rooms behind the same carrier NAT
  do not share a budget.
- The security ledger is unchanged: PIN-failure, activation, and recovery
  limits still fail closed when that ledger is full. Public admission does not
  consult it. Its 512 records take about 50 KiB of the core, counted above.
- The reservation applies only when a session enters presence. If the owner's
  live session is demoted in place (for example by detaching its account),
  100 non-owner presences can remain, and the owner meets `ROOM_FULL` until
  somebody leaves. Signaling's
  100-socket cap has no owner preference, so the owner's control socket can be
  refused briefly until the next presence snapshot prunes a stale socket.

Reopen this item if public rooms become discoverable or listed, if abuse is
observed in production, or before relying on public admission for paid events.
The next mitigations would be a WAF rule for
`/api/pro-room/v1/rooms/*/sessions`, or sign-in or proof of work for public
admission.

### 12. Standard-Room Owner PINs, Kicks, and Guessing

Accepted 2026-10-11 with App 8.10.0. A Standard-room host now types the
8-digit room PIN instead of receiving a random one, and weak PINs such as
`00000000` are allowed in both room types by owner decision: a room PIN is a
soft access deterrent, not an account credential. The signaling Worker limits
wrong PINs per network only: 20 per 10 minutes per room and per client address
block (IPv4 address or IPv6 /64), counting failures only. It tracks at most 256
address blocks per room and never evicts a live bucket; a block it cannot track
is not limited at all, and there is no shared overflow bucket
([ops](../cloudflare/standard-room-pin-ops.md#owner-chosen-pins-kept-devices-and-the-wrong-pin-limit-app-8100)).
What remains accepted:

- **No ban list after an individual kick.** Kicking a Standard-room device
  closes its data channel and its unmodified App leaves, but the Worker keeps
  that guest's signaling socket admitted and the host accepts new offers
  without a deny list. A modified client can therefore come back without the
  PIN. It can also come back by reconnecting with its kept exemption ("그대로
  두기") until the next PIN change. The remedy is a PIN change with
  "모두 재입장", which closes every guest socket and clears the reconnect
  bindings and the kept set; a host-to-Worker revoke for one guest can come
  later.
- **Distributed guessing (accepted by the owner on 2026-10-11).** Each tracked
  network gets 20 wrong PINs per window. Once 256 networks hold a live bucket
  in a room, every further network is not limited and its failures are not
  recorded until a bucket expires, so someone who rotates through many
  addresses, which is easy with IPv6 (one routed /56 holds 256 /64s), can keep
  guessing without limit. With an owner-chosen PIN, and weak PINs allowed, this is
  weaker than the former random PIN. The owner chose this over the earlier
  fail-closed design, in which one shared bucket for every network past 256
  let about 276 wrong PINs from one /56 keep every new guest out of the room
  for 10 minutes at a time, renewable indefinitely: room PINs here are a soft
  access deterrent, and blocking real guests from an event is worse than a
  guessed PIN. Apart from the shared buckets below (one NAT, or the HTTP
  bridge), no guest is refused because of another network's failures, and a
  corrupt or oversized failure record, or a storage failure, refuses nobody.
  If a guesser gets in, the remedy is the host's: kick the device, or change
  the PIN with "모두 재입장".
- **Shared networks.** Everyone behind one NAT shares a bucket, so after many
  typos in a crowded venue new joiners there wait until the window ends (at
  most 10 minutes, unless someone on that network keeps entering wrong PINs).
  HTTP-bridge guests carry no client address and share one per-room bucket,
  which the owner kept. That lock is not limited to one window: anyone who
  knows the room code and can open HTTP-bridge sessions (any client with a
  Standard signaling capability, up to 8 opens a minute each) can lock it with
  20 wrong PINs and renew it every 10 minutes for as long as they continue.
  Meanwhile every fresh guest who reaches the room through the HTTPS bridge
  fallback (used when both WebSocket routes fail before admission) is refused
  even with the right PIN; WebSocket newcomers are not affected. This is the
  one newcomer lockout that someone outside the guests' own network can cause.
  For either shared bucket the host can turn protection off, kept devices
  bypass the lock, and devices already in the room keep their signaling
  recovery: a reconnect whose secret matches its live binding (admitted now,
  or within the 5-minute reconnect window) passes the lock and only has its
  PIN checked. A device whose signaling stayed down past that window, while
  its data channel lived, is treated as a new joiner; if its bucket is locked
  then, the App
  treats the refusal as a permanent auth error and that device loses signaling
  recovery (ICE restarts) for the rest of its connection, as with a stale PIN.
- **Older Worker.** Signaling is not rolled back below 9.0.14 while an App of
  9.0.14 or later is live, since an older Worker refuses every host that sends
  its build. A Worker older than 8.10.0 is reachable only in an emergency
  recovery that also rolls the App back below 9.0.14 and lowers the App build
  floor. That App sends the PIN alone: present guests are kept as before 8.10.0
  (and lose ICE-restart recovery after a later signaling reconnect), "모두 재입장"
  is only the host's kick, which a modified client can ignore, and the wrong-PIN
  limit is off. Since old-version removal train 2 (2026-10-26) the App always
  sends the membership choice without reading the Worker's marker
  ([ops](../cloudflare/standard-room-pin-ops.md#rollback),
  [report](design/old-version-removal-2a-app-2026-10-26.md)). Since train 3 the
  current Worker does not advertise that marker, so a 9.0.14 host, which still
  reads it, sends the PIN alone as above (with the wrong-PIN limit on); the
  enforced App build floor admits that host only while it is off or at most 787.

Reopen this item if Standard rooms become discoverable or listed, if kick
evasion is observed in production, or before relying on a Standard-room PIN for
anything more than keeping casual visitors out. If guessing attacks are
observed, consider adding a bot check (for example Cloudflare Turnstile) or
proof of work before guest PIN attempts. The main signal is a spike in
"Password failures" (`guest_auth_failed`) in the admin Signals panel or in the
Operations "Password issues" card, or abuse reports: every wrong PIN that
reaches the PIN check counts there, whether or not its network is tracked.
"Password lockouts" (`guest_auth_rate_limited`) is only a secondary signal,
because guessing from networks past the 256 tracked ones, or kept under 20
wrong PINs per tracked network, never produces a lockout.

### 14. Standard-Room YouTube Zero-Start Sync Readiness Gap

Accepted by the owner on 2026-10-12 and moved out of the release record on 2026-10-14.
Right after a Standard-room YouTube zero-start, ownership of the initial protocol is
released before the first ordinary playback snapshot arrives. Pressing Sync in that window
shows the "no host playback information" notice and does not retry automatically. This was
reproduced in real Chromium; eight follow-up presses after a natural heartbeat proceeded
normally, and it is not a C11 learning-gate rejection or a stalled heartbeat. The owner
chose not to add an automatic retry so playback is never shaken at an unwanted moment; the
notice-then-press-again policy stays. See
[the browser experiment](design/standard-clock-browser-simulation-2026-10-12.md).

### 16. Reverb Decay Values Saved Before The 10-Second Cap

Accepted on 2026-10-14 as a conditional watch rather than an open item. Every validator now
caps decay at 10 s. A value above 10 s saved through the Developer API before 8.7.0 (30 s
cap) and still present in PRO storage would make reload validation reset the whole effects
block to defaults. The owner confirmed the real API users and removed the legacy-value
migration (`d84323d3`); no ad-hoc correction or bulk data change is reintroduced. If a new
API-usage report surfaces such a stored value, record the impact and decision in the release
record.

### 17. Korean Copy Style Decisions

Accepted on 2026-10-14. From the 2026-10-09 style audit (`f05af624`) the owner changed only
two PRO notices and one YouTube error (shipped in 8.7.6) and kept "환영합니다", the external
pages, accessibility descriptions and the remaining candidates as written. Do not re-propose
them without a new owner request. The 2026-10-14 42-locale update kept Korean sentence breaks
that differ from English on purpose
([report §2](design/i18n-quality-update-2026-10-14.md)). History:
[archive](beta-release-readiness-archive-2026-10-10.md#누적-변경-이력).

### 19. Seek Slider Keeps Two Cooperating Layers

Accepted on 2026-10-23 (owner decision O7 of the Phase 2 structural plan). The seek slider has two
owners on purpose: `src/ui/range-drag.ts` owns pointer geometry and capture for every range input,
and `src/ui/seekbar.ts` owns seek intent (the draft, the cancel tombstone and availability). When
seeking becomes unavailable mid-drag, for example because the playback-control permission is
revoked, seekbar marks the gesture cancelled but range-drag keeps the captured pointer: every move
still writes a value and an input event, and seekbar rejects each one (`rejectSeekInteraction` in
its input and change handlers), repaints the authoritative position and shows the denial once. The
release's change is rejected too and consumes the tombstone. `cancelSeekGesture` deliberately does
not call `cancelRangeDrag`: that would suppress the release's change, leave the tombstone armed,
stop the repaints, and reject the next accessibility adjustment that arrives without a pointer or
keydown. `src/ui/__tests__/seekbar.test.ts` "rejects every value of a drag whose seek permission is
revoked mid-drag, then accepts a fresh accessibility seek" pins this; a mutation that calls
`cancelRangeDrag` there fails it. Revisit if range-drag gains a seek-specific path or a report shows
a seek, or repeated denials, after a revoke.

### 20. Chromium 79 TVs Show No Hover Effects

Accepted on 2026-10-27 by the owner (UI bundle train, released 2026-10-28 as 9.0.19 / v792). Every `:hover` rule
sits under the `:where(html[data-hover-pointer])` gate that `src/ui/hover-pointer.ts` owns, so the
laptop and studio postures of a convertible hover alike. Chromium 79, the engine of 2021 LG webOS
TVs with a pointer remote, cannot parse `:where()` and drops each gated rule whole, so those TVs
show no hover effects; in 9.0.18 their `@media (hover: hover)` rules applied. Press, state and
plain `:focus` rules sit outside the gate, and `guard:legacy-tv-build` fails a built rule that
lists `:where()` next to other selectors, so the gate does not drop them. Keyboard focus looks are
another matter: Chromium 79 predates `:focus-visible` (Chrome 86), so no `:focus-visible` style
applies on those TVs, with or without the gate, as before 9.0.19. Corrected on 2026-10-29: this
entry first said that every focus rule was kept there
([9.0.20 report](design/ui-followup-920-2026-10-29.md#v4-멤버-내보내기-아이콘의-키보드-포커스)).
Since the owner's request of 2026-11-18, every rule that draws for `:focus-visible` sits under a
second gate from the same owner, `:where(html:not([data-keyboard-navigation='off']))`, so a ring
shows for keyboard navigation only. Chromium 79 drops those rules as before. An engine that knows
`:focus-visible` but not `:where()` (Chromium 86 and 87, for example 2022 LG webOS TVs) drops them
too, and the browser's own ring cannot stand in for them everywhere: the play panel's Sync and
Play media buttons, the start screen's carousel arrows and the chat's YouTube buttons turn it off,
and the PIN dialog's choice radios are transparent. So `css/style.css` keeps the app's global ring
and the choice row's ring for those engines, ungated, under `@supports not selector(:where(*))`
right after each gated rule (`guard:legacy-tv-build` fails a build that loses them). There the
browser's own `:focus-visible` decides where the app's ring shows, as before the gate, and the
global ring's shape stands in for a control's own (an inset ring, a colour change). Plain
`:focus` rules (the skip link) stay outside both gates.
No control depends on hover alone.
Revisit if a TV report shows a control that only hover reveals or the gate starts to carry more
than hover styles. [Report](design/ui-bundle-2026-10-27.md#u3-호버-관문-하나-추천표-410)

### 21. The Help Tab Keeps The Owner's Texts

Accepted on 2026-12-29 by the owner (9.0.888 / v888). The owner wrote the texts of the help tab and fitted them to
their length in all 42 languages, so they are short on purpose. These are not defects: the limits of file size,
shared sound and time are not listed, the options and roles are described in a word or two, some names differ
slightly from their buttons, and Korean breaks its lines between syllables. Details belong in the FAQ and the other
documents.

Only a statement that is factually wrong is corrected, with the fewest words, after the owner has seen the sentence
([translation guide](i18n-translation-guide.md), rule 12). Spelling, spacing and grammar errors were corrected once in
eight languages without touching a sentence. No line, link or button is added to the help without asking.
`help-role-names.test.ts` holds the length, lines and links of the texts.

### 22. The App Keeps The Owner's Short Texts

Accepted on 2026-12-29 by the owner (9.0.889 / v889). The owner went through every text and mark that 9.0.881 to
9.0.887 had added or rewritten. These are not defects: a notice that says only what happened and not what to do next,
technical words such as `오디오 디코딩 실패!`, `피어 연결` or `싱크 오프셋`, English titles that capitalize every word,
`Could not` beside `Couldn't`, English command arguments (`[device]`) in the four right-to-left languages, a tab
whose title is longer than its button, texts that name the settings by that title where the button has another word
(nine languages; a wide desktop shows no tab bar), BOT answers without an example, no `+` on the YouTube card in the
chat, and no line about `+` and `-` in the manual sync window. The QR camera had no X either, until the owner gave it
one on 2026-12-30 ([9.0.891](design/app-9-0-891-windows-2026-12-30.md#방-참여하기-화면)).

An existing text changes only where it is factually wrong, with the fewest words and no longer than before, after the
owner has seen the sentence. A new line, button, notice or window is asked for before it is built
([translation guide](i18n-translation-guide.md), rule 13).

## Retired Risks

These older draft findings and subsequently resolved risks should no longer be
carried forward as accepted risks:

| Old item                                                                  | Current status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cleanupOPFSInWorker` listener leak                                       | Retired. Current storage is RAM-backed; `src/storage/storage.ts` explicitly avoids `navigator.storage.getDirectory()` writes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| PeerJS vendor/type escape warnings                                        | Retired. PeerJS is npm-backed and production `src` is pinned by `src/core/__tests__/type-escape-holdouts.test.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Broad `Peer: any` / `as any` holdouts                                     | Retired. Current YouTube globals use local typed declarations; broad type escapes are covered by tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Peer label/slot direct mutation as accepted reactive gap                  | Retired as a blanket item. Critical peer maps now use `setState` with copied `Map`/object values in active paths.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Tone.js cleanup/tree-shaking notes                                        | Retired. The audio layer now uses direct Web Audio helpers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| OPFS browser API coverage                                                 | Retired as written. The remaining browser-only test gaps are Media Session, service worker, YouTube iframe, WebRTC, and real mobile audio policy.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Blanket secondary-control accessibility gaps                              | Retired 2026-08-09. Concrete selection, carousel, dialog, chat-autocomplete, focus, and pointer contracts were audited and fixed; future exceptions must be documented individually.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| System-audio media close handlers keyed only by channel/peer ID           | Retired 2026-07-19. Host and guest handlers now require exact `MediaConnection` identity, and a silent same-channel replacement has its own identity-fenced watchdog.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `startSystemAudioCapture` mid-init failure leaves a silent-stop shadow    | Retired 2026-07-16. `initAudio()` now completes before the prior playback snapshot is stopped, and a missing widener calls `abortPreparedCapture()` to restore that snapshot. Direct regression tests cover both failure paths.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| System-audio entry does not cancel a debounce-parked file broadcast       | Retired 2026-08-30. After `stopAllMediaAsync` succeeds, `startSystemAudioCapture` now calls only `cancelPendingBroadcast()`. A failed teardown preserves the pending broadcast, while already in-flight outgoing transfers remained untouched. Since 2026-12-26 a committed Standard share also ends the unfinished sends of the current file and restarts them after the share (`holdCurrentFileTransfers`, RO-18). Regression tests pin these boundaries.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/debug memory` retained and rendered every sample forever                | Retired 2026-08-30. Cumulative history now compacts to a bounded min/max envelope while preserving the full time span, endpoints, extrema, exact sample count, and running maximum; polling is single-flight.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Loopback browser API clients implicitly retried production                | Retired 2026-08-30. Local PRO, TURN, and Realtime calls now fail closed on the same origin unless the explicit local-production fallback flag or a validated PRO endpoint override is configured.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Former #18: isolated Standard-room control route ends on a network change | Retired 2026-10-25 (accepted 2026-10-19; numbers are not reused, so #19 keeps its number). After a direct file to a same-network guest, controls move to a side RTCPeerConnection that had no ICE restart, so a Wi-Fi to LTE change closed the session with the Reconnect dialog (owner, production 8.11.23). App 8.11.25 added a capability-gated side ICE restart. Owner check on production 9.0.10 / v783: a Safari guest that had just received a direct file on the host's home Wi-Fi switched to LTE with no dialog, audio continued, and host pause and play applied at once; its console showed `Restarting isolated control ICE (1/2)`, then `Isolated control ICE recovered` 3.2 s later. Not checked: an Android phone, the host console, and two regression steps outside the closing condition, an IP change to another SSID on the same router (closed with that scope under owner decision P4-D15 A) and a remote LTE guest moving to Wi-Fi (recorded as already recovering); they stay steps of the Phase 4 device round. [Evidence](release-record-archive/closed-items.md), [independent verification](design/side-ice-restart-independent-verification-2026-10-20.md)                                                                                                                                                                                                                                                                                                                                         |
| Former #13: maintenance cutover without client-version admission          | Retired 2026-10-26 (accepted 2026-10-12 for the App 8.10.2 synchronization release; numbers are not reused, so #14 to #19 keep theirs). Maintenance plus a reload notice was an operational cutover without version-based admission, so old settings or sleeping tabs could rejoin. The owner decisions of 2026-10-25 (16:40 and 18:30 KST) made older App versions no longer a design constraint and chose a runtime App build floor. App 9.0.14 / v787 shipped it on 2026-10-26 (Release 40283632968, target `all`): the App reports its build in Standard `host-auth` and `guest-auth` and in a PRO request header, and the Signaling and PRO Workers refuse new entries and reconnects below the effective floor while open sessions continue. The first floor, 787, was set the same day by App Build Floor run 40284593490 (`stored 787, effective 787, revision 1`, after the status run 40284433812 and the OIDC check run 40284513979). The public status, the page read and the PRO bootstrap of a synthetic room (build 786 and no header refused with 426, build 787 admitted) were checked independently, and the Operations Drift Audit floor row passed (run 40285137773). With the floor on, the release smoke of 2026-10-27 (Release 40378059253) saw Signaling admit a 787 host and guest and refuse a host without a build. Not yet checked: real 9.0.13-or-older tabs being refused, an open owner check in the [release record archive](release-record-archive/checks-up-to-9-0-26.md). [Evidence](release-record-archive/closed-items.md), [train report](design/forced-update-9-0-14-2026-10-25.md), [operations](hotfix-procedure.md#app-build-floor) |
| Former #15: legacy-client transition limits after 8.9.0 and 8.10.0        | Retired 2026-10-26 (accepted 2026-10-14; numbers are not reused, so #16 to #19 keep theirs). Every limit needed a client or Worker that can no longer meet a current one. Apps older than 8.9.0 (no kick reason) and older than 8.10.0 (random host PINs, the generic kick and join errors, the old update dialog) are far below the App build floor 787 (on since 2026-10-26), which refuses their new entries and reconnects. A PRO Worker without the keep-present PIN choice predates 8.9.0, below the PRO entry-policy marker `pro-room-optional-entry-password-v1+pro-owner-transfer-pinless-v1` (9.0.4) that neither automatic nor manual recovery crosses. From old-version removal train 2 release A the App also no longer singles out a refused keep: any refusal shows the generic failure, with no "keep unavailable" notice and no plain-change retry. Password-lockout monitoring stays in the release record §3 periodic checks, and a signaling rollback below 8.10.0 stays under #12. [Report](design/old-version-removal-2a-app-2026-10-26.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Retired Observations

Rule (owner decision 2026-10-14): an observation with no planned investigation and no
recurrence report since its last sighting is retired here with its date and evidence. Retired
is not resolved. If it recurs, reopen it in the release record §2 with the new evidence.

| Observation                                                                                                                                                                                                        | Last seen  | Status                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A customer event's PRO room admission failures (2026-10-11): cause unconfirmed. Peer numbers are not concurrent counts, three local defects were fixed in 8.10.5, and no stack or headcount exists from the event. | 2026-10-11 | Retired 2026-10-14. Server diagnostics now distinguish failure reason, presence, numbering and the signaling roster but are not a retroactive ledger. [Deep audit](design/pro-event-admission-deep-audit-2026-10-13.md), [repair](design/pro-admission-repair-2026-10-13.md) |
| Slow or stalled production R2 transfers seen only on the owner's home Wi-Fi (LAX path) and reproduced with native XHR; hotspot and GitHub runners passed.                                                          | 2026-10-08 | Retired 2026-10-14. The owner closed the investigation on 2026-10-08. No speculative product change; the 120 s download check and 90 s stall policy are not relaxed. [Record](design/full-verification-8.7.2-2026-10-07.md#최종-코드-심층-검토-및-조사-종료--2026-10-08)     |
| Legacy service worker (R26): one case where the first Refresh approval did not update within 15 s.                                                                                                                 | 2026-10-07 | Retired 2026-10-14. On recurrence, log approval → `SKIP_WAITING` → waiting worker → `controllerchange` → new document outside the page, including on an old device. [Record](design/beta-30-round-repair-2026-10-07.md)                                                      |
| One "claim not held" notice in the first dev Chromium 12-case run of `c3a313c9`; absent in the following dev and production runs.                                                                                  | 2026-10-09 | Retired 2026-10-14. Not attributed to HMR or the environment. [Record](beta-release-readiness-archive-2026-10-10.md#1-현재-상태)                                                                                                                                             |
| Signaling Worker exceptions before 2026-10-08 (3 in 24 h, 10 in 7 d) with unknown cause and user impact.                                                                                                           | 2026-10-08 | Retired 2026-10-14. Diagnostic logging shipped in `99f9103c`; the runbook stays at [signaling exception investigation](../cloudflare/config-drift-ops.md#signaling-exception-investigation) for the next sighting.                                                           |
| seed 470021 re-entry left a guest PAUSED once in the first full Windows run of the CSS refactor; 20 isolated, 73 browser-reuse, 640 local and 640 remote cases passed.                                             | 2026-10-13 | Retired 2026-10-14. The owner recorded the history and approved the release on 2026-10-14; OS interference is unproven and the limited Media Session, activity and sync diagnostics remain for a recurrence. [Record](design/component-cascade-refactor-2026-10-13.md)       |

## Rule For Future Audits

When a new audit finding looks similar to one of these items, verify the current code path before dismissing it. Accepted means "intentional under today's contract," not "ignore forever."
