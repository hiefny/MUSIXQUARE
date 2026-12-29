# ADR and Runbook: Persistent PRO Rooms

- **Status:** Accepted operations baseline, amended by
  `pro-room-server-authority.md`
- **Decision date:** 2026-07-16
- **Last repository contract review:** 2026-10-10
- **Applies to:** the reserved `0xxxxx` namespace, the built-in `000000` launch
  canary, the PRO control plane, dedicated PRO signaling, and persistent PRO
  media

## Context

Normal MUSIXQUARE rooms are temporary sessions. A PRO room is a stable place
for a cafe, routine listener, or invited group: its URL and QR code do not
change, its authoritative playlist survives an empty room, and it resumes from
the last server-owned playback anchor.

PRO entitlement remains operator-controlled. It can be issued directly through
the Access-protected MUSIXQUARE admin screen or through a one-time voucher from
an operator-run campaign. Voucher redemption allocates a pre-registered PRO
room to a verified account; there is no paid plan, public checkout, or
subscription.

## Decision

The registry seeds one launch canary:

| Code     | Purpose                |
| -------- | ---------------------- |
| `000000` | Built-in launch canary |

Its natural invite URL is `https://musixquare.com/000000`. A six-digit
`roomCode` is a reusable public
address, not a secret, credential, or immutable room identity. Every
registration resolves that address to an immutable non-negative
`roomGeneration`. Existing rooms are generation `0`; a manually re-registered
code advances to a fresh generation and never revives the deleted incarnation.

| Component                                | Responsibility                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| App route                                | Detect a leading-zero PRO code, confirm activation account, collect an optional entry PIN, render playback |
| PRO Worker                               | Activation, auth, queue, canonical timeline, presence, quota, and signed R2                                |
| One Durable Object per room incarnation  | Sole serialized manager for one `(roomCode, roomGeneration)` and its state                                 |
| Signaling Worker PRO path                | Own hibernatable role-neutral sockets, clock/chat/event fan-out, and targeted system-audio SDP/ICE relay   |
| Private `musixquare-pro-media` R2 bucket | Persistent encoded source files; never a public bucket                                                     |
| Browser                                  | RAM-only transfer, decode, preload, and playback working set                                               |
| Admin D1 registry                        | Bounded operator index of registered codes, labels, and activation state                                   |
| App-to-PRO cross-script DO binding       | Provision a room and issue a claim without a public admin service endpoint                                 |
| App-to-PRO service binding               | Same-origin `/api/pro-room/*` browser facade over the public PRO router                                    |

The regular signaling path reserves the complete `0xxxxx` namespace before
Durable Object lookup. `000000` is seeded in the admin registry; an operator may
register another six-digit `0xxxxx` code. Registration writes
an idempotent provision bit into that room's Durable Object through a
cross-script binding. An unprovisioned room rejects bootstrap, activation, and
all authenticated APIs. No leading-zero code may ever fall through to a normal
first-come host room.

Browsers use the app Worker's same-origin `/api/pro-room/*` facade. The facade
strips only that prefix and calls the PRO Worker's public router through a
service binding, so origin checks, front-door provisioning checks, IP rate
limits, path limits, and Durable Object routing stay centralized in the PRO
Worker. The browser-facing `pro.musixquare.com` custom domain is retired; the
service binding is the only production ingress for this Worker. Health checks
use `/api/pro-room/health` on the app origin. Facade cookies use host-only
`__Secure-` names and a room-specific Path; the facade maps them to the
backend's `__Host-` names only for the bound request. This prevents admin and
unrelated-room cookies from crossing the service boundary or accumulating on
ordinary app requests.

The public PRO front door cold-loads a bounded map of `registered` D1 rows and
their current `room_generation`, including the launch canary, and replaces
that cache on a five-second refresh. Unknown-code probes are rejected before
Durable Object lookup, preventing namespace scans from creating one object per
guessed code. A bound registry fails closed when it cannot refresh; local test
environments without D1 retain only the launch-canary default at generation
`0`. Replacing rather than extending the cache is essential: a suspended or
permanently deleted code must disappear from the front door even when it is
`000000`. Only a request that carries a session cookie of that room hears more
than the private 404: a suspended row is forwarded to its room object, which
answers `423 ROOM_SUSPENDED`, and a code the list no longer has answers
`410 ROOM_CLOSED`. The App ends the session on either one, stops its media, and
says that the room is unavailable. `GET /bootstrap` keeps the 404, and a list
that could not be read answers 503, so a registry failure ends no session.

Every generation, including generation `0`, uses an explicit incarnation name:
`{roomCode}:generation:{roomGeneration}` for the PRO Durable Object and
`room:{roomCode}:generation:{roomGeneration}` for signaling. Its media prefix is
`pro-room-incarnations/{roomCode}/generation-{roomGeneration}/`. The registry
row is only the current public-address pointer; immutable
`mxqr_pro_room_generation_history` rows retain completed incarnation
tombstones. A stale object, alarm, repair sweep, or registry update must compare
both code and generation and is never allowed to mutate a later pointer.

Admin registration is an explicit two-phase reconciliation. A new code first
records generation `0` as `provisioning`. A decommissioned code may be advanced
only by an authenticated administrator, only after the current registry row is
`decommissioned`, and only when that exact generation has an immutable
completion-history row. There is no automatic re-registration. D1 advances the
generation and records `provisioning` atomically, the cross-script binding
idempotently persists that exact incarnation's provision bit, and only then may
D1 expose `registered`. A failed call leaves a retryable provisioning row
rather than a false success. Repeating the same registration self-heals that
same generation; it never allocates another one. Concurrent registrations are
serialized by D1 compare-and-swap predicates. The 1,000-row admission limit
counts only non-`decommissioned` registry rows, while immutable generation
history is stored separately and therefore cannot exhaust lifetime capacity.
An append-only allocation ledger records every `(roomCode, roomGeneration)`,
including active and in-progress incarnations. Registry pointers cannot be
deleted or renamed, and a missing pointer cannot silently recreate generation
`0` while either allocation or history evidence remains.
The singleton `mxqr_pro_room_generation_cutover` must be `ready` for the exact
deployed release SHA before a decommissioned code can advance. A full release
temporarily fences it as `disabled` until every generation-aware Worker, live
smoke, and ownership check succeeds. Missing, malformed, stale, or unavailable
cutover state fails closed. This global release marker proves protocol compatibility only;
it never replaces the per-incarnation deletion evidence, tombstones, zero-key
check, and empty-prefix verification required before re-registration.

Admin registration and direct admin activation-link issuance write a bounded
operator-audit event containing only a session-scoped pseudonymous actor,
action/result, room code, immutable room generation, and timestamp. PINs,
claims, and activation URLs are forbidden in both the registry and operator
audit table. If the direct issuance audit write fails, the admin endpoint
discards the just-issued URL and returns an error; retrying rotates
`activationClaimGeneration` again, so no unaudited admin link can later become
the current credential. Operator-run voucher issuance and redemption instead
use the retained grant ledger and append-only redemption audit. The subsequent
account-bound activation handoff does not claim a separate admin-issuance audit.

### Permanent room deletion

The admin dashboard exposes permanent deletion in a separate danger zone. It
requires the operator to enter the exact six-digit room code in a modal; the
server independently verifies that confirmation and a UUID request ID. This is
not an extension of suspend. Suspend preserves the playlist and media, while
permanent deletion is an irreversible, idempotent decommission protocol.

The app records the operator audit first, then asks the exact room incarnation's
Durable Object to durably enter `decommissioning`, and only after that
acknowledgement updates the D1 display registry with a code-and-generation
compare-and-swap. This DO-first order guarantees that a cross-script failure
cannot leave a closed-looking registry row without an alarm that owns the
cleanup. That transition immediately sets `provisioned=false` for the exact
generation, invalidates every browser session and owner credential, removes
PIN, playlist, playback, presence, effects, media ledgers, recovery nonces, and
Developer API commands, closes that generation's signaling sockets, and
deletes that generation's Developer API keys, API audit rows, and rate-limit
ledger. A permanent `(roomCode, roomGeneration)` tombstone in the Developer API
database blocks late key or audit inserts, and the generation-scoped limiter
retains its own authorization tombstone. Existing browser cookies may remain as
inert strings on offline devices, but their server-side credentials no longer
exist.

Persistent media is deleted by repeatedly listing and removing every R2 object
under the exact incarnation prefix:
`pro-room-incarnations/{roomCode}/generation-{roomGeneration}/`. Individual
asset ledgers are not trusted as a complete inventory. Reservations, object
keys, presigned PUTs, and required upload metadata all bind the same
generation. The service performs an immediate sweep, waits until every
previously issued presigned PUT or reservation has expired, and then requires
that prefix to remain continuously empty for one hour. It rechecks every
minute; any late object is deleted and restarts that quiet window. R2,
signaling, Developer API, or registry failures also restart the window and
leave the incarnation fail-closed in `decommissioning`. The admin endpoint
therefore returns `202` until this final safety window completes. A
decommissioned incarnation tombstone keeps a daily repair sweep afterward. A
late generation-`N` PUT can land only in generation `N`'s prefix, where that
sweep removes it; it cannot create or overwrite an object in generation
`N+1`.

Completion scrubs the registry label and records `decommissioned`. A minimal
PRO-state tombstone, signaling tombstone, Developer API tombstone, limiter
tombstone, and immutable D1 history row retain only the room code, generation,
decommission timing/idempotency metadata, and non-user empty schema defaults.
These tombstones permanently block only the deleted incarnation. The public
number may later be manually re-registered, but every old activation/recovery
claim, browser session, account assertion or reverse edge, WebSocket ticket,
Developer API key/command, upload reservation, presigned URL, R2 path, and
rate-limit principal remains bound to the old generation. A missing or
mismatched generation fails closed; room-code equality alone never grants
authority. Operator audit events remain under the existing 365-day retention
policy; all incarnation-scoped Developer API audit detail is removed with the
incarnation. While a room exists, its Developer API command audit is kept for 90
days and its key audit for 365 days.

Before release, verify that the admin, auth, and Developer API databases match
their canonical generation-aware schemas. For target `all`, deploy the PRO
Worker first, then remote-share, signaling, the Developer API facade/API, and
the App Worker last. The checked-in all-workers command satisfies those
dependency edges. The PRO Worker owns the shared service-control object as well
as cross-script bindings to signaling and the room-scoped Developer API limiter,
so its alarms and atomic admission decisions exist before any consumer. Deploying
the app first would expose a re-registration action whose cleanup and
generation-aware authorization dependencies are not ready.
The authorization boundary is irreversible: a concurrent administrator may
create a later generation whenever the release marker is `ready`. Never roll
any Worker below the matched generation-aware release; forward-fix or restore a
matched provider data/code checkpoint.

### Authorization model

- Public bootstrap returns `activation_required`, `pin_required`, `open`, or
  `suspended`, always with the room's `passwordRequired`. Since 2026-10-26 the
  PRO Worker no longer reads `X-MXQR-Pro-Entry-Policy: optional-v1`, and from
  9.0.25 the App sends neither it nor `X-MXQR-Pro-Playlist-Slots: v1`. The PRO
  CORS allow list names neither since the PRO-only release after 9.0.25, so a
  loopback page that still sends one fails its preflight; server-side tools
  that send the entry-policy header get the same answer as before.
  Bootstrap never issues or returns an activation claim.
- An owner activation claim is issued either from the Access-protected admin
  screen, from the generation-`0` emergency offline CLI, or as an account-bound
  setup handoff after a verified account redeems an operator-run voucher. It is
  scoped to one room, signed with `PRO_ROOM_ACTIVATION_SECRET`, and delivered
  only in the URL fragment `#pro-claim=...`. New links expire 24 hours after issuance.
  Issuance atomically advances a room-local `activationClaimGeneration`, so
  issuing again immediately invalidates every older unredeemed activation link.
  Activation consumes that claim counter by moving the room out of
  `unactivated` state. It is independent of immutable `roomGeneration`.
- A separate short-lived, one-time `#pro-recovery=...` claim restores ownership
  after browser data or the owner cookie is lost. It is issued only for an
  active room through an Access-protected, admin-session-authenticated endpoint.
  Redemption requires a current verified MUSIXQUARE account assertion; the
  bearer claim alone cannot create an anonymous owner. Recovery revokes the
  previous owner credential without changing the room's controller sessions or
  data.
- A separate short-lived, one-time `#pro-transfer=...` claim, bound to one
  target account, hands the room to that account. PREPARE suspends the room and
  revokes every session, delegated grant and the owner credential; the commit
  activates the new owner. From the Phase 2 app batch (owner decision
  2026-10-23) the link asks for no PIN, and the commit leaves the room without
  an entry password, the same state as the owner's "turn off" setting; the new
  owner can require one later in room settings. Since 2026-10-26 the PRO room
  refuses (400) the eight-digit `newPin` that Apps before 9.0.4 sent, before
  it changes anything, so the link never reveals whether a PIN is the previous
  owner's
  ([report](phase2-navigation-ui-shells-2026-10-23.md#pro-소유권-이전-시-입장-암호-끄기)).
- First activation refreshes the account session before registering the room. An
  anonymous user signs in through the isolated popup; an authenticated user
  explicitly confirms the displayed account or chooses another account. Popup
  completion returns to account confirmation rather than registering the room.
  A signed-in account without a nickname completes its existing profile flow
  before this confirmation, without another Google sign-in or an invented name.
  If the same session already has a nickname prompt open, the claim flow awaits
  that prompt's result; deferring it also stops activation.
  Since 2026-10-28 (owner decision) a signed-in user sees Cancel on the left
  of registration (English: `Cancel` / `Register`), with account switching
  (`Another account`) as a small text link under the pair; without an account
  the pair is `Cancel` / `Sign in`. Account confirmation
  submits activation without a PIN step; the new room starts without an entry
  password. An owner can require a manually chosen eight-digit password later
  in room settings.
  The client carries the confirmed opaque session scope in
  `X-MXQR-Account-Expected-Scope`; the App compares it with the actual HttpOnly
  account session before grant admission, reverse-link writes, or forwarding.
  This scope conveys intent, never authority. Missing or changed scopes return
  `ACCOUNT_SESSION_CHANGED` (409); the new UI reconfirms the account.
  Cached older clients without the scope must load the updated UI. Logout or
  account replacement also invalidates an open confirmation dialog locally.
  Existing claim account bindings and recovery/transfer rules still apply.
- Activation requires the claim and a verified, confirmed account. Its body is
  the claim and an optional owner name, and the room starts without an entry
  password. Since 2026-10-26 the temporary-PIN body of Apps before 8.8.0 (the
  historical derived bootstrap value and a new eight-digit PIN) is refused
  (400). The activation URL is the sensitive owner
  bearer until it expires or is superseded. The first synchronous same-origin
  bootstrap scrubs the fragment before any
  third-party analytics can run. It retains the value only in a non-enumerable,
  one-use in-memory closure; the eager app module consumes that closure before
  Cloudflare Analytics is loaded. Scrub or handoff failure is fail-closed.
  While that exact valid claim is still replay-safe, a document-scoped RAM-only
  reload guard may reconstruct one canonical claim fragment only inside an
  app-owned hard-reload callback; a failed navigation immediately scrubs it
  again. The guard never writes the claim to query parameters, Web Storage,
  cookies, DOM, or an enumerable global. Activation, recovery, and transfer
  mutation calls fence reloads until their outcome is known. Only a tagged lazy
  room-gate failure, which occurs before the mutation, re-enables restoration;
  success, a definitive refusal, or user exit discards the guard before any
  queued reload continues.
  A link opened in the address bar of a tab that already shows the room changes
  only the fragment, so the browser keeps the page. The App scrubs the address at
  once and reloads with the claim through the same guard, as if the link had been
  opened in a new tab; inside a room it asks before leaving.
- Room admission uses an explicit persisted `passwordRequired` flag. Missing
  flags on existing rooms default to `true`; a missing PIN never makes a room
  public. Owner-only `POST /pin` accepts `{pin: null}` to disable entry protection
  and `{pin: "12345678"}` to enable or change it. Disabling preserves current
  members and playback. Enabling or rotating with the `{pin}` body alone
  revokes every other session and advances the room incarnation ("Everyone
  rejoins"). The body may add `existingParticipants`:
  `revoke_all` is the same revocation, and `keep_present` ("Keep everyone",
  the App's default) keeps every session bound to a live presence entry and
  revokes all others: dormant devices of kept accounts, dormant controllers
  and anonymous administrators, the owner's dormant devices, and anyone who
  left. Keep leaves the authentication epoch, presence, coordinator fence,
  playback, and any pending transition unchanged, so no socket closes; it
  still purges session-create receipts and clears the admission throttle after
  its commit. Every response carries `passwordRequired`, and one with the
  field also echoes it. Kept people stay signed in on that device
  until they leave, are removed, or have not used the room for 30 days.
  A room session ends 30 days after its last use: entering the room starts the
  30 days again, and so does a heartbeat, about once a day. Both send the same
  token again as a separate renewed cookie, because the browser drops the
  sign-in cookie at the end it was issued with and a late renewal must not
  replace a newer sign-in. When 128 sessions are stored, the absent one unused
  for longest makes room, owner devices last.
  Protected-room owners can enter using their verified owner
  account without knowing the PIN; a signed-in ordinary member or delegated
  controller cannot bypass it. Public rooms still create authenticated,
  capacity-bounded member sessions and require live presence for media access.
  From App 8.10.0 both room types share the PIN dialog: step 1 takes the
  owner-chosen 8 digits, and step 2 ("현재 참여자를 어떻게 할까요?",
  "그대로 두기" by default or "모두 재입장") appears only when another device
  is in the room; alone, step 1's primary action reads 확인 and keep is sent.
  Every PRO Worker that recovery may restore (the entry-policy marker of 9.0.4
  and later) understands the choice, so a refused keep is an ordinary failure:
  the App shows the generic error and never resends it without the choice.
  Both room types show the PIN masked with a change button. Standard rooms
  keep the PIN in the host tab's memory only and the signaling Worker owns
  the kept set and wrong-PIN limit
  ([Standard-room owner PIN](standard-room-owner-pin-2026-10-11.md)).
- One of the 100 presence places is reserved for the owner: at most 99
  non-owner presences (members and delegated controllers alike) can be live.
  The rule applies wherever a session enters presence (create, cookie resume,
  replay, recovery, transfer), and session creation decides it before touching
  any receipt, account member, owner link, display number, or session record,
  so `ROOM_FULL` has no side effects. An absent owner can therefore find a
  place in a room that others have filled and enable or rotate the PIN with
  "Everyone rejoins", which revokes every other session, releases every
  session-create receipt, and resets the admission throttle ("Keep everyone"
  keeps whoever is present and is not that remedy). An owner's browser whose
  dormant session lost its account link resumes as a participant and is refused;
  the App then asks for an admission, which proves the account and takes the
  owner's place, unless nobody is signed in. The rule is checked only
  on entry: an owner whose live session was demoted in place (for example by
  an account detach) can still meet `ROOM_FULL` until somebody leaves
  ([accepted risk](../known-accepted.md#11-public-pro-room-seat-holding-and-join-floods)).
  The reservation covers places and receipt slots, not the shared core byte
  budget ([persistent state](#persistent-state-and-sleep)).
- Successful non-owner session creation is soft-throttled to 200 per 10
  minutes per room and per client IPv4 address or IPv6 /64 (`RATE_LIMITED`
  429 with `Retry-After`). The PRO front door derives the key with an HMAC and
  never forwards a caller-supplied value. Counters live only in Durable Object
  memory, reset on every authentication-epoch change, and fail open when their
  1,024-entry map is full. Proven owner admissions, replays, deterministic
  recovery, presence resume, and heartbeats are never throttled, and refusals
  are not counted. The throttle bounds churn; it cannot stop one network from
  holding 99 places with heartbeats ([accepted risk](../known-accepted.md)).
- A session the owner or an administrator removed on purpose answers its next
  request with `401 {"error":"SESSION_REQUIRED","reason":R}`: `REMOVED` after
  `/presence/kick` (every device of the member, dormant ones and ones whose
  account check lapsed or that signed out included) or a
  non-sibling `/presence/kick-device`, `DEVICE_REMOVED` when a verified
  sibling device of the same account disconnected it, and `PIN_ENABLED` or
  `PIN_CHANGED` after a PIN change revoked it (the owner's other devices
  included, since 2026-12-26; the App tells them that they return without the
  PIN). The code stays `SESSION_REQUIRED`, which every App treats as
  terminal; only the `!auth` branch of session authentication adds a reason,
  and leave, expiry, eviction, suspension, purge, recovery, and transfer
  never do (a suspended room answers a verified cookie with
  `423 ROOM_SUSPENDED`, except while a transfer is pending). The reason comes from `sessionRevocationNotices`, a bounded core
  ledger (256 entries, about 36 KiB) keyed by the verified cookie's hash and
  valid only for the authentication epoch and room generation that wrote it,
  while the room is active, for at most 7 days or the session's expiry, and
  never while a live session holds the hash. It is not one-shot. The App
  explains a removal once per tab and goes home instead of reloading the room
  URL, and explains a PIN change before its PIN prompt.
- Every snapshot answer, the ownership-transfer answer included, carries flat
  `snapshot.passwordRequired` and `playlistSlots`; since 2026-10-26 the PRO
  Worker no longer reads the browser's opt-in headers for them, and the App
  facade no longer passes them to the internal ownership-transfer commit. The
  facade also refuses (400) a transfer body with the `newPin` of Apps 9.0.0 to
  9.0.3 before it records an intent. An admission body may
  carry a PIN in a public room; its structurally valid eight-digit entry is
  ignored only when that room is explicitly public, and grants no additional
  authority. The App omits the PIN in public admissions. Every admission body
  carries the stable `requestId` for the exactly-once receipt and the
  same-origin session actor contract; the one-field `{pin}` body of earlier
  Apps, which had no receipt, is refused (400) since 2026-10-26, and the App
  facade gives it the same response deadline as every other admission.
- The owner credential manages PIN/recovery security and owner-visible room
  configuration. Access-protected operators manage suspension and permanent
  deletion. A separate member session controls live-room actions. Linking the
  verified owner account lets another physical session of that account recover
  owner authority, but a room code, PIN, or first-arrival position never creates
  ownership.
- An admitted ordinary PRO member has
  no playback or mutation capability. The owner always retains playback
  control. A delegated administrator receives playback, media management,
  member removal, and chat-announcement capabilities only through their
  respective explicit toggles; disabling the playback toggle removes
  `playback.control`. Media management is one coherent queue capability: it
  permits persistent-media addition and deletion, queue reorder and clear, and
  shuffle/repeat mutations. Room-wide settings synchronization uses
  `effects.control`, which every delegated administrator receives without a
  separate toggle. PIN/recovery and other room configuration remain owner-only. BOT commands
  are checked as the initiating room member and cannot bypass those capability
  boundaries. Developer API keys are instead independent room-authoritative
  principals within their issued scopes; integrations own requester identity
  and destructive-intent confirmation. An anonymous delegation is session-lived;
  a verified account delegation is persisted in the room until owner revocation
  or room deletion.
- Chat freeze is a moderation boundary rather than a fifth permission toggle.
  While frozen, ordinary members cannot post, but the owner and every current
  delegated `controller` session may still post regardless of which of the four
  granular toggles are enabled. This exception is intentionally enforced by
  the server-authoritative `chat.manage` check.
- Browser credentials are room-scoped, host-only, Secure, HttpOnly cookies, so
  multiple PRO rooms can stay signed in at the same time. Short-lived
  signaling tickets are bound to room, participant, presence incarnation,
  authoritative presence revision, room-control incarnation, and a per-session
  monotonic ticket sequence. They are consumed once, and the signaling Durable
  Object persists bounded participant and presence high-water marks so an older
  delayed ticket cannot replace a newer socket or re-enter after removal.
  Browsers offer the ticket in a non-selected WebSocket subprotocol token and
  the server selects only `mxqr.pro-signaling.v1`. The signaling edge and its
  Durable Object reject every URL search string and require exactly the stable
  marker followed by one `mxqr.ticket.*` token; there is no URL credential or
  refresh compatibility path.
  On 2026-08-15, the owner confirmed that the sole active PRO user was already
  on the current client and explicitly accepted immediate removal of the former
  URL-credential grace path. Cached clients using that retired transport are
  intentionally unsupported rather than kept alive by a delayed cutoff.
- Every successful browser entry owns a server-issued, RAM-only presence
  incarnation. Snapshot, heartbeat, signaling, PIN, playlist, playback, and
  media requests must present that tab-local participant/incarnation pair as
  well as the HttpOnly cookie. Explicit resume rotates the incarnation; a
  superseded tab receives `PRESENCE_SUPERSEDED` and tears down its local
  authority without learning or revoking the replacement tab's incarnation.
- Re-entering replaces only that participant's presence incarnation and
  signaling socket. It does not elect a manager, rebuild a browser star, or
  force unrelated participants to reconnect. Hard room security/lifecycle
  boundaries advance the room-control incarnation.

Optional Google account identity is additive to these room credentials. The
App Worker validates its host-only account session and may issue a short-lived,
room- and audience-bound assertion after stripping any browser-supplied
identity header. A PRO room exposes only a room-scoped member identifier and
nickname; the Google subject, email claim, global account ID, and account cookie
must never appear in public snapshots, signaling tickets, or peer messages.
Each physical device retains its own participant and presence incarnation. The
full identity/capability model is defined in the
[account authority ADR](account-identity-and-room-authority.md); production
provisioning is defined in the
[account authentication runbook](../account-auth-operations.md).

Account identity on a physical PRO session is a renewable server-owned lease,
not a property of the longer-lived room cookie. A fresh App assertion grants 120
seconds; an active client re-proves it every 60 seconds and also reconciles after
foreground/resume. Explicit logout detaches immediately. Logout-all, account
revocation on another device, or a tab that can no longer prove the App account
cannot extend the lease, so account-only authority disappears from that physical
session within 120 seconds even if it misses the cross-tab event. A transient
App/D1 failure may use only the lease's remaining grace and never extends it.

Lease expiry demotes only that physical session to an anonymous `Peer N` member;
it does not disconnect playback, erase the account's persistent room member,
delegated capabilities, owner association, or affect the account's other valid
devices. A later valid assertion reattaches the device. The renewal endpoint can
renew only the exact account already attached to that room session, changes no
public revision, and does not create a new account-to-room reverse-index edge.

Persistent account-linked authority has a complete deletion boundary. Before an
account assertion can reach a provisioned PRO room, the App service records a
bounded account-to-room reverse edge. Account deletion enumerates those edges
and idempotently purges the account member, delegated authority, owner
association, presence, and room sessions from awake or sleeping room objects.
Every purge installs an expiring room tombstone longer than the assertion window
so a late pre-deletion assertion cannot restore the record. The App account and
reverse index are removed only after every room confirms cleanup. A failure
before account disable/session revocation returns a retryable error. Once that
transaction commits, partial cleanup returns `202 { ok:true, pending:true }`;
the account stays disabled with its remaining reverse edges while background
cleanup retries. See the account authentication runbook for the full boundary. Media still
referenced by a collaborative playlist follows the room's normal R2 retention
rules rather than being deleted merely because one account is removed.

The two Durable Objects have deliberately different authority. The PRO room
object owns authenticated presence, the canonical queue/timeline, reducers,
transition cohorts, and READY state. The signaling room object owns browser
WebSockets and hibernatable socket attachments. A PRO mutation is accepted only
by the PRO object; it then asks signaling to deliver a bounded event to the
authoritative presence-incarnation target set. Chat and clock samples can
terminate at signaling because neither can replace canonical playback state.

### Live system-audio ownership

PRO system audio has one temporary **publisher**: the authenticated room owner
that currently holds the room's short-lived media lease and browser capture.
That source lease never grants playback authority or a manager role. The
Durable Object serializes acquisition so only one owner incarnation can prepare
or publish at a time. The private lease credential remains in the acquiring
browser and the Durable Object. Public room state contains only the exact owner,
generation, and one fenced publication descriptor. A 45-second preparing claim
bounds abandoned native-picker attempts; when a slow choice in the picker
outlasts it, the browser claims again before it stops the current media. An SFU
publication receives a fixed
two-hour deadline when it first commits and heartbeat cannot extend it. A
LAN-direct publication has no deadline (`liveExpiresAt` is null) and no fixed
duration cap, because Cloudflare carries no media packets. PRO Workers before
PRO snapshot schemaVersion 2 stored a numeric compatibility value there; the
PRO Worker reads it as null and stores that with the room's next request or
alarm. Its exact owner presence, four-device fence, and bounded client
authority-heartbeat watchdog still end orphaned or revoked shares.

A publication that goes live stops every device's media. A file stays stopped
after the share, so the first commit also stores the playing file as paused at
that moment, in the room revision only: the playback revision stays, because a
newer one would end the share on the publisher. The next Play then prepares
every device from there, and the file's natural end waits for it. A video keeps
its running timeline, which every device rejoins after the share.

The preferred PRO media path uses the protocol-v2 LAN-direct descriptor under
the `single-stereo-v3` matched-release contract. System audio is limited to four
active devices total, so the publisher opens at most three
`RTCPeerConnection({ iceServers: [], bundlePolicy: "max-bundle" })` routes and sends only targeted
offer/answer/ICE frames over the authenticated PRO WebSocket. Each route takes
one signaling round trip: one offer with the probe data channel and an audio
section whose sender stays empty, an answer within two seconds, then both ends'
proofs within two more seconds, the receiver's reported on the probe channel;
the capture track attaches only after both, and the receiver plays it only
after the publisher reports that on the same channel. A route passes only when browser
statistics on each end identify exactly one
unambiguous selected, succeeded `host`-to-`host` pair reached through a valid
UUID-shaped remote `.local` mDNS candidate. Candidate-bearing SDP is rejected;
the bounded trickle channel accepts only component-1 UDP host candidates with
that remote mDNS shape. Numeric remote candidates are never relayed or added,
even if they appear to share an RFC1918 `/24` or IPv6 private `/64`. Browsers
without usable mDNS host candidates therefore select SFU. Chromium may redact
the selected candidate address from statistics; that case passes only when the
selected remote foundation and port exactly match a strict mDNS candidate that
`addIceCandidate()` already accepted for the same live route and negotiation.
An end that meets the other end's connectivity check before it has resolved
that end's mDNS name (iOS Safari, the ICE-controlled answerer) holds a native
host-to-prflx snapshot even after the browser refined the same connection to
the added host candidate. That snapshot is pending, never proof: it passes only
when the one transport-selected statistics pair is that refined host-to-host
connection (`src/network/ice-selected-pair.ts`, shared with the Standard room)
and meets the same foundation-and-port ledger and address rule. The match is
indirect: the snapshot and ICE transport must stay unchanged across the read,
ports and protocol must match, and addresses, the ICE username fragment and the
local foundation are compared only where both sides expose them; the redacted
prflx address never is. The snapshot's visible addresses must already meet the
host rule (a public prflx or local address is refused at once), and the pair
pends while the statistics still list a prflx connection from the same local
candidate on the snapshot's port. The selected pair must have succeeded; the
PRO rule also accepts one marked in-progress after a check response (libwebrtc
marks the selected connection so for one round trip around each consent check,
which a live reproof can meet). An unrefined prflx never passes and ends at
the existing proof windows. Each end logs one info pair-check line when its
proof ends (outcome, rule, candidate types, address kinds, candidate counts
and when the first remote candidate was added, never an address, port or full
id).
If every target passes,
the canonical descriptor is
`{ publicationId, transport: "lan-direct", protocolVersion: 2 }`:
the original stereo track's RTP packets then remain browser-to-browser and Cloudflare carries
**zero media packets** for that publication. Cloudflare is still the authority
and signaling plane; its PRO Durable Object owns the
lease/generation/publication state and its signaling Durable Object relays
fenced SDP/ICE to exactly one authenticated target socket. Since App 9.0.28
such a share also usually asks for one Cloudflare Realtime publisher session
that never carries media and closes it (the held SFU fallback below; owner
decision 2026-10-31). That request spends one admission of the Worker's
per-capability new-session limit (four per 60 seconds), which the same
browser's other SFU publishes, promotions and subscriber retries share. When
the LAN-direct proof lands while the session or track request is still in
flight, the client never holds what it asked for, and that session or pushed
track is left to Realtime to reap.

Direct delivery is an all-participants invariant, not a per-listener
optimization. Each target is locally fenced by the pair
`(participantId, joinedAtMs)`. The server makes `joinedAtMs` increase
monotonically on explicit same-participant tab takeover, including two
takeovers in one clock millisecond; a changed value supersedes the old peer
connection, so proof from the replaced tab cannot satisfy the new target. The
signaling server independently fences the private presence incarnation and
current target socket.

The publisher starts its Cloudflare Realtime SFU publish at the same moment
as the LAN-direct attempt, with the sender holding no track (the held fallback,
App 9.0.28; `holdMedia` in `src/network/pro-system-audio-sfu.ts`). If any
initial target fails, it attaches the original stereo track to that already
negotiated publication and commits it with the already allocated
`publicationId`, so the SFU path no longer waits for a whole publish after the
LAN-direct decision. If every target passes, it closes the held publication
before the `lan-direct` commit: its session id never reaches the Durable
Object, the room state or any listener, and its sender never carried audio.
The publisher reports the publication (its `Published generation` line) only
after the room committed it. The held publish has no timer, retry or timing
value of its own. If it is already lost when the LAN-direct attempt fails (a
request failed, for example a transient Worker 502 or the new-session limit's
429, or its connection failed while held), the publisher does what 9.0.27 did
at that moment: one ordinary SFU publish, which reports itself before its
commit as before, then the commit (release owner decision 2026-10-31 under the
owner's delegation; the owner can reverse it). Such a share asks for a second
Realtime session, and a refusal of that publish fails the share as 9.0.27's
failed publish did. A held publish still in flight or held at that moment is
the one SFU attempt after the LAN-direct failure, so, as in 9.0.27, at most one
SFU publish follows that failure. A share without other devices prepares
none. A room snapshot
that arrives while the share is being prepared leaves its negotiation running
on both ends; the publisher only drops the targets that left. If a participant
arrives after the attempt started, before or after the direct commit, while the
room remains within the four-device system-audio limit,
the publisher must prove another mDNS-local route to that exact target
incarnation once the share is live. A timeout, an incompatible or late old client, a non-host
(other than a host-to-prflx pair the statistics refine as above) or
non-UDP candidate pair, numeric/global/hidden/malformed or asymmetric address
evidence, missing or ambiguous ICE statistics, a replaced target incarnation,
or a live direct-route failure promotes the entire publication to SFU under
that same `publicationId`. Joining a fifth active device revokes the share
instead of attempting another route.

The Durable Object accepts only the exact same-publication `lan-direct` to SFU
mutation; SFU to direct, a different live publication ID, and mixed direct/SFU
delivery fail closed. The authenticated client reducer accepts that equal-rank
replacement only for the same `publicationId`; every other same-generation
mutation remains a state conflict. The client takes this state only from the
authenticated resource (its GET, a presence heartbeat carrying the same read,
and the lease operations' responses); Phase 5 train 5B removed the unused
peer fan-out entry point. As soon as canonical live
state is SFU, `system-audio.signal` authority is denied in both directions, so
stale direct offer/answer/candidate/close frames cannot continue under the
shared ID. Promotion is therefore one-way for the publication lifetime.
The promotion atomically installs the SFU deadline, server time plus two hours,
on the publication that had none while direct. A lost-response retry observes
the same SFU publication without extending that deadline.

Host candidates have a deliberate privacy boundary. The authenticated signaling
relay carries only a small bounded set of component-1 UDP host candidates, and
the receiving browser adds only a valid UUID-shaped remote `.local` name. It
never adds a caller-selected numeric remote destination, so even a numerically
private address or apparently matching subnet cannot be used as locality proof.
Candidate-bearing SDP, a global or numeric peer, address hiding without the
strict UUID shape and ledger match, or a malformed hostname selects SFU. Guest-Wi-Fi client
isolation, VPN policy, an mDNS-incompatible browser, or an
enterprise firewall may
likewise prevent direct reachability. The product does not request TURN
credentials to force that path and instead promotes the whole publication to
SFU. Publisher exit, tab-incarnation replacement, SFU lease expiry, bounded
direct authority-heartbeat loss, or a fifth
active device atomically fences the old generation and ends the share.

The cost boundary is four active devices total. Acquisition is refused above
that count, and joining a fifth device ends an already-running share while the
room, playlist, chat, and ordinary playback remain active. System audio is
ephemeral: it is never persisted as a sleeping-room playback source and never
changes the PRO room's durable media quota.

When the room itself ends a live share for the device limit or the two-hour
limit, its system-audio and presence heartbeat replies name that reason in the
`X-MXQR-System-Audio-End` response header for as long as the idle generation it
left is current. The sharer's App then shows the same limit text as a Standard
host. The reason is held in memory only: after an eviction, or with an older
service, the App shows its general end text. A share that ends with the sharer's
lapsed presence, or with the LAN-direct authority-heartbeat loss, is told on
that device as ended by the lost connection; for a lapsed presence only after
the in-room re-entry has brought the room back. The sharer's App writes one
start line and one end line per share into the room chat, whoever ends the
share; a publisher recovery continues the share and writes neither. A lapsed
presence writes its end line after the re-entry. Leaving the room stays silent.
Five minutes before a running two-hour limit ends the share, by the room
server's clock, the App tells the sharer once, as it tells a Standard host.

### Persistent state and sleep

The Durable Object persists the canonical playlist, current queue occurrence,
playback anchor (including the exact YouTube playlist sub-item), revision
numbers, bounded sessions, room-control incarnation, media ledger, and compact
idempotency records. The signaling Durable Object keeps the chat rules the owner
set (freeze, slow mode, word filter) and the muted people in the same way: they
hold while the room is empty, through "Everyone rejoins" and through an operator
suspension, and end when the room loses its owner (transfer or deleted account)
or is deleted. The owner is never muted, also not on a device that was muted
before the owner signed in on it. Persistence schema v2 keeps the non-playlist core under a
conservative 1.2 MiB value budget and stores each canonical playlist row under
its own key. The public playlist has a separate 3 MiB serialized budget beneath
the browser and Developer API 4 MiB response boundary. A v2 core record contains
only stable row order, so a large YouTube queue cannot prevent an R2 reservation
or completion record from being committed.

Browser/participant receipts and Developer API mutation receipts use separate
256-entry ledgers. Saturation never evicts an unexpired receipt. A new mutation
instead fails closed with `ROOM_STATE_CAPACITY_EXCEEDED` before its state can
commit. A Developer API mutation receipt (an issued key's or BOT's internal
one) is retained for the full 24-hour window, so duplicate retries of already
accepted add, clear, media, and queue-mode operations remain replayable. This
deliberately favors exactly-once behavior over accepting more than 256 distinct
Developer API mutations inside one live window. When the room loses its owner
(transfer or deleted account), the commit that raises the Developer authority
epoch empties this ledger: a late retry with an earlier key fails that epoch
check, so its receipt has no reader left.

Developer API playback, effect and playlist-selection commands have a third
ledger of 384 ten-minute receipts that all keys and BOT share. Each sender has
18 places of its own, for up to four senders, and the other 312 are shared. One
key at its full rate always fits, and keys that fill the shared part are
refused with `COMMAND_CAPACITY_EXCEEDED` while a quiet key and BOT go on.

A browser receipt lives only as long as the App can send its request again with
the same key (owner decision 2026-10-27, resource ownership RO-53, timing in
`cloudflare/pro-room-receipt-timing.ts`): two minutes for playlist edits,
playlist switch and transfer, reservations, deletes and BOT runs; the same for
playback unless a longer configured presence window needs more, because a
frozen page can send the second attempt until its presence lapses; and for
upload completion until a playlist names the asset, at most until orphan
cleanup collects the unnamed asset (15 minutes in production). Receipts an
earlier Worker kept for 24 hours are cut to these windows at the next prune.
Past its window a resent request meets the revision, asset-state or presence
fence instead of a replay, so it is never applied twice. The browser ledger
stays at 256 entries because a 9.0.17 Worker refuses to load a room whose
ledger holds more; 256 now bounds receipts per window, not per day.
[Receipt retention report](pro-receipt-retention-2026-10-27.md).
Presence-close receipts follow different rules (below): they have their own
ledger, a session keeps only its latest one and loses it when the session goes,
and a close never fails closed on a full ledger; it commits without a receipt.

Session-create (admission) receipts have a third 256-entry ledger, kept for
ten minutes each. Non-owner admissions fail closed at 240 entries; the last 16
slots are reserved for proven owner admissions. Unauthenticated join traffic
therefore cannot saturate the participant ledger that protects playback,
queue, and media mutations, and cannot take the owner's receipt slots.
The shared-ledger receipts that a Worker before 8.9.0 (deployed 2026-10-11)
wrote had all expired by 2026-10-12; since 2026-10-26 they are no longer read,
and the ordinary prune releases any still stored. Enabling or rotating a PIN purges every
session-create receipt. After "Everyone rejoins" each one names a revoked
session except the owner's, whose retry converges through deterministic
recovery; after "Keep everyone" a kept session's retry converges the same way,
because the session still exists at the unchanged authentication epoch. A revoked
client's replay of its admission therefore reaches the PIN check: after a PIN
is first enabled it carries no PIN and gets `PIN_REQUIRED`; after a rotation it
carries the old PIN and gets `PIN_INVALID`, which records one PIN-failure hit.

Presence-close receipts have a fourth ledger. The App sends
`POST /presence/close` once per leave: as a keepalive on a non-persisted
`pagehide`, and at the start of an explicit leave. It never retries the
request and ignores a 409 on both paths. Apart from its admission receipt,
which has its own ledger and throttle, presence close is the only receipt an
ordinary member writes, and presence resume is not throttled, so these
receipts stay out of the participant ledger that protects owner playback,
queue, and media control. A close keeps only its session's latest receipt: an
earlier close named an incarnation that has already ended, so its late retry
gets `PRESENCE_IDENTITY_MISMATCH` 409 without a state change. Prune, which runs
before every close, releases a receipt after 24 hours or once its session no
longer exists. The ledger therefore holds at most one receipt per stored
session (128) and always has room; if it were somehow full, the close would
commit without a receipt rather than fail. The receipts that a Worker before
8.9.0 wrote to the participant ledger lived 24 hours and had all expired by
2026-10-12; the ordinary prune releases any still stored. Losing one only
turns its retry into the same state-free 409.

These reservations count places and receipts, not bytes. Every ledger, and
every session and presence record, shares the 1.2 MiB core budget with media
metadata and the rest of the room. Measured at the longest accepted keys,
public traffic can occupy about:

- 101 KiB of session-create receipts (240 non-owner receipts), each for ten
  minutes;
- 52 KiB of presence-close receipts (one per stored session, 128), each until
  its session closes again or is removed, and at most 24 hours;
- the session and presence records of a full room (128 sessions, 100
  presences): about 94 KiB for anonymous members, or about 153 KiB with
  account-linked members. That is 68 KiB of sessions, 52 KiB of presence, and
  34 KiB of account member records. The 100-member limit counts accounts, not
  sessions; one account can hold several sessions, so an account-linked room
  still reaches 128. A session stays until it leaves, is removed, or is
  evicted for a newer one; a presence until its heartbeats stop;
- 50 KiB of security rate-limit records (the 512-entry ledger). Owner-recovery
  and owner-transfer attempts record a hit before their claim is checked, each
  for about an hour, and a wrong PIN records one for 10 minutes, so
  unauthenticated requests fill it. The key of the first two is the exact
  client address, not a /64, so one IPv6 prefix can fill it and refill it each
  hour. Wrong PINs count per IPv4 address or IPv6 /64, 20 in 10 minutes, as in
  a Standard room.

Removal notices (`sessionRevocationNotices`, 256 entries, about 36 KiB at most)
share the same budget, but public traffic cannot write them: only a kick or a
PIN change does, and each notice is written while a larger session record
(about 530 bytes) is deleted. A full ledger first evicts notices that are no
longer valid, then the one that expires first, so a removal never fails on it.

That is roughly 300 KiB in all with anonymous members, and 355 KiB with
account-linked members. In a room whose legitimate core is already within that
distance of the budget, owner admission and owner writes can fail closed with
`ROOM_STATE_CAPACITY_EXCEEDED`. A present owner can release most of it by
enabling or rotating the PIN with "Everyone rejoins", which revokes every
other session and presence and purges the admission receipts (the close
receipts follow at the next prune); the rate-limit records are not cleared
and expire within the hour. An absent owner has to wait for receipts and
records to expire and sessions to leave.

The v2 core and per-item playlist records are the only authoritative storage
layout. A missing v2 core represents a fresh room incarnation; the Worker does
not import a single-record predecessor or maintain a rollback shadow.

The first pure heartbeat after a quiet period persists the authoritative v2
core inline. If a second heartbeat arrives inside the following one-second
window, dense renewals are coalesced into one trailing core write. A solitary
participant therefore keeps the previous durability and cost behavior without
opening a timer, while a burst of participants avoids rewriting the same large
core for every request. Any join, leave, expiry, control-incarnation, authorization,
Developer API command, playback, queue, quota, or other full mutation remains
an immediate transaction and absorbs pending heartbeat durability. The prior
persisted liveness timestamp also forces an inline write near the 45-second
expiry boundary. Reusing an already-earlier Durable Object alarm avoids another
alarm write without delaying expiry.

Rollback must use a Worker that understands the v2 core and per-item playlist
layout. A pre-v2 Worker is never a routine code-only rollback target.

Heartbeat clients send the public room revisions they last applied. An
unchanged room returns only those revisions and `notModified`. When something
else changed but `playlistRevision` still matches, and the client sent
`X-MXQR-Pro-Known-Playlist: 1`, the room returns `snapshotWithoutPlaylist` and
the client completes it with the playlist it has. A client that sent
`X-MXQR-Pro-Changed-Settings: 1` also gets the sound settings (`settingsSync`)
and the repeat and shuffle modes (`queueMode`) that changed after the revision it
named, so it need not read those resources. Every other mismatch returns a
complete snapshot for recovery. A heartbeat without known revisions
also returns a complete snapshot so a newly opened or state-lost client can
recover, and a client whose playlist does not fit a reply leaves the header out
of its next heartbeat. The former elected-browser coordinator protocol is unsupported.

Browser queue mutations use the compact snapshot endpoint. It sends stable row
order only when order changes and upserts only rows whose metadata/source
changed. Playback-anchor and metadata-only changes omit order entirely. There is
no full-snapshot mutation endpoint or mutation fallback. Public Developer API
routes use the same canonical v2 queue projection.

The browser runs its own queue edits one at a time, in the order they were asked
for. A file's bytes go up outside that lane: only appending the finished file
takes a turn in it, so removing, reordering, copying and link additions do not
wait for an upload. Uploads run one after another in a lane of their own, and a
playlist switch waits there for the file going up, because the server adds a
file only to the active playlist. The deletions of removed files take single
turns between later edits, and an upload starts after the removals asked for
before it. Incoming canonical snapshots use an independent serialized
validation/projection lane, so long uploads, object cleanup, CAS requests and
first-append playback recovery cannot delay the 15-second presence heartbeat.
Only projection and its sink share that lane; network work never holds it. A
valid delayed mutation response that advanced its CAS base may return an
already accepted newer snapshot without projecting the older state. Equal
revision conflicts remain errors, and ambiguous upload recovery still checks
the exact queue-item and asset identity before treating the append as committed.
The upload queue owns a RAM-only continuation for each file. Once PUT succeeds,
an explicit retry reuses its asset and exact completion idempotency key/body;
after completion it retries only canonical insertion. Cancellation, dismissal,
leaving the room, a lost right and a successor account discard that
continuation. Two moments only hold it: an account that is still being
confirmed, and an expired presence that re-enters the room. The queue then
goes on for the same member and participant in the same room, starting the
interrupted file again, and an open failure dialog keeps its Retry. An upload
that fails after the room has not answered for two heartbeat intervals asks it
once before the failure counts, because on a phone that was locked the upload
hears of the expired presence before the first heartbeat does. A changed
nickname under the same App session does not close the authority at all, so
running uploads, queued edits and YouTube lookups continue. Ambiguous
completion or insertion never triggers immediate asset deletion; the existing
server orphan collector remains the cleanup authority. Empty and oversized
files are refused as they are chosen: a dialog names them with their reason at
once, and the other chosen files enter the queue. The queue checks the size
again before a file's turn.
A continuation stays pinned to the playlist that was active when its upload
started, so a playlist switch before insertion is also terminal: the dialog asks
for the file again instead of offering a retry that cannot succeed. Because that
ends the task, the playlist state manager deletes the asset the task already
reserved or completed and clears the continuation, so selecting the file again
does not count it twice against the room quota; the server refuses to delete an
asset that any playlist names.

A full room or playlist keeps the retry, because another administrator can
delete tracks while the dialog stays open. A playlist takes 1,000 tracks and
3 MiB of JSON, counted for the playlist the upload started in. Room storage
(1 GiB) and the room's 1,024 files count over all its playlists, and only file
tracks take part. When a track is removed in the App, the App then deletes the
file, and its storage is free at once. The file of a track that the BOT or a
Developer API client removes, and one whose delete request did not get through,
stays until the garbage collection below, about 15 minutes later, and a retry
before that still finds the storage full. A deleted file also gives up its
place among the 1,024, unless it was uploaded within about the last hour: then
the place stays taken until its upload URL can write nothing any more.
Storage and the file count are checked at the reservation, so a retry that
still finds the room full fails before the file goes up. A playlist that is
found full after the upload releases the asset as above, and its retry uploads
the file again. That retry first refreshes the snapshot and fails before the
upload while the playlist holds 1,000 tracks or, after the server refused its
size, until it is smaller and has room for the row. If the deletion of the
asset is not confirmed, the continuation carries it as unreleased and the retry
deletes it before it reserves again. `ROOM_STATE_CAPACITY_EXCEEDED` keeps the
retry too, with its continuation. A missing permission offers no retry.

A Retry that the room can no longer take is answered as well: when the right to
upload or the person went away behind the open dialog, the dialog comes back
without Retry and says so. Closing the dialog releases the files, and leaving
the room closes it. The dialog names each reason once with its files below it,
one name on each line, also when it is only one file.

While at least one authoritative presence remains, natural completion no longer
depends on an awake playback controller. The room alarm uses identity-fenced
file timing metadata or authenticated YouTube metadata, and runs the same
server transition reducer as an authorized ended observation. Explicit pause,
seek, target replacement, PREPARE, and system audio supersede the old deadline.
Live or unknown-duration media are not assigned a guessed deadline. See the
[natural-completion contract](pro-room-server-authority.md#8-ended-and-unavailable-arbitration)
and [verification record](pro-autonomous-playback-2026-10-12.md).

File lengths are retained on private immutable-asset metadata, independently of
queue occurrences. New registrations overlap bounded local inspection with the
upload and enqueue server inspection when metadata is absent. Existing rooms
upgrade their verified cache lazily; later server inspection or an authorized
browser's successful preparation backfills missing lengths. Reupload and queue
reset are unnecessary. Ordinary participants do not gain duration-report or
playback authority. Unsupported/ambiguous files remain unknown until a trusted
preparation supplies their length. See the
[registration/backfill record](pro-file-duration-registration-2026-10-12.md).

When the final participant leaves, the room becomes `sleeping` and freezes the
playing position at server time. A start still being prepared then becomes the
state that the room sleeps on. If playback had been active, the first
returning participant causes the PRO object to create a wake PREPARE from that
position. The bounded cohort comes from authoritative active presence, not
from signaling-socket enumeration. All-ready commits immediately; otherwise a
persisted one-shot alarm decides the three-second deadline. There is no client
deadline nudge. A controlling device that played on through a network loss of
the whole room, and is the first back, continues the room where it plays
([bounds](pro-room-server-authority.md#9-presence-sleep-and-wake)).

A participant joining after PREPARE cannot delay its cohort. It receives the
pending transition with its signaling ticket when applicable, or
catches up from the canonical snapshot. Catch-up prepares the exact R2 or
YouTube identity locally, then projects the non-ticking server anchor using the
best current signaling-clock estimate (with a receive-relative fallback while
calibration converges); it does not restart the room-wide transition.

On a confirmed non-bfcache `pagehide`, the browser sends one small credentialed
`text/plain` keepalive mutation that removes that exact participant incarnation
from presence. Its body names only that incarnation and a receipt key: since
9.0.22 the App sends no playback observation. The PRO Worker has taken the
observation (`baseRevision`, `currentQueueItemId`, `playback`) as optional since
2026-10-26; when an older App still sends it, it is checked, and it never
replaces the server's canonical anchor. The request deliberately keeps the
room-scoped cookie session alive so reopening the fixed link can resume without
an avoidable PIN prompt. An explicit in-product leave remains a different
action: it releases presence and revokes the exact current server session.

Explicit leave invalidates the local PRO authority, playlist hooks, transport,
and asynchronous-operation lease before its first await. The old room's atomic
presence close and server-session revocation then finish from captured room
context. The fenced revocation deliberately returns no cookie
tombstone: its response may arrive after another tab has installed a newer
same-name cookie, while the old browser token is harmless once its exact
server-side record is gone. A slow cleanup therefore cannot intercept an
ordinary room or another PRO room opened immediately afterward.

Every browser is an observation source, never the playback clock. An ENDED or
unavailable report captures its exact accepted playback revision before client
command serialization and is not rebased. The server rejects a mismatched room
incarnation, presence incarnation, queue occurrence, media kind, YouTube
sub-item, or playback revision. ENDED additionally requires committed playing
state. Finite media must put both the observed cursor and the server-projected
cursor within the bounded end tolerance; unknown-duration YouTube media must
have played for the minimum residency and remain close to the server timeline.
The first valid report advances through the same queue/repeat/shuffle reducer
used by UI, BOT, and Developer API commands.

YouTube entries persist their canonical IDs. File entries persist an opaque PRO
asset identity and metadata; an internal R2 object key or signed URL must never
enter the playlist snapshot.

An append into an idle room where no track is selected (an empty playlist, one
that played to its end, or one that was just switched to) commits the playlist
row without smuggling a playback mutation through the queue endpoint. If the
accepted snapshot is still empty-selection/idle at the exact observed playback
revision, no other start is being prepared and no system audio is shared, the
app follows with one fenced server `select` command. That command creates
the normal PREPARE barrier and the server emits the authoritative playback
state; no browser performs a room-wide relay. A concurrent selection or newer
playback revision prevents this convenience action from rebasing over the
winner, and a system audio share that is being prepared or is live prevents it
from ending the share: the row then waits for Play. If the follow-up selection fails, the already-canonical row (and its R2
reference) remains in the queue rather than becoming an upload orphan.

A playlist-only YouTube URL in a PRO room is resolved through the guarded App
Worker manifest endpoint before it is persisted. The immutable ordered video ID
manifest lets UI, BOT, Developer API, ENDED, next, and previous all use the same
server reducer without borrowing the hidden YouTube iframe or interrupting the
currently playing item. The Developer API can add a playlist row without that
manifest. The reducer treats such a row as its one known video: ENDED, next and
previous go on to the neighbouring row. Ordinary rooms retain their existing
lazy indexing path.

### Storage and quota invariants

- One room has a hard **1 GiB** quota.
- One file has a hard **200 MiB** limit.
- The per-file limit is an intentional browser playback bound, not another
  storage entitlement. PRO retains its established server-authoritative
  playback path and does not inherit ordinary-room transfer experiments without
  a separate review.
- The **200 MiB** limit remains in force because playback can still download an
  encoded object and decode a full `AudioBuffer`; do not raise it until device
  and soak evidence justify doing so.
- Every reservation maintains `usedBytes + reservedBytes <= 1 GiB` inside the
  serialized room object. It lasts `RESERVATION_TTL_SECONDS` (15 minutes), or as
  long as the file needs at 0.5 Mbps when that is longer: 56 minutes for 200 MiB.
  The signed PUT URL still ends after 10 minutes; an upload that started before
  goes on.
- Every generation uses
  `pro-room-incarnations/{roomCode}/generation-{roomGeneration}/`. Never place
  objects outside that exact incarnation prefix or move them between
  generations.
- The server chooses every object key. The client receives only short-lived
  presigned PUT/GET URLs for the private bucket. Upload URLs target disposable
  staging keys. Browser completion uses a server-authenticated R2 CopyObject
  request to a separate final key, conditional on the staging ETag durably
  pinned in `completionSourceEtag` before copying, instead of streaming the full
  file through the Worker. Final HEAD validation
  remains mandatory. When the copy leaves no verified final object (any non-200
  status, network error, timeout, unreadable result, HEAD, ETag or metadata
  mismatch, or missing credentials), completion falls back to the 9.0.16 binding
  copy, which does stream the full file through the Worker, with the same pinned
  source ETag, final key, metadata and HEAD checks; it writes nothing when a
  binding read shows the staging source changed. The fallback has no deadline
  of its own, so after a copy that ran to its 8-second deadline only 2 seconds
  of the facade budget remain. Each attempt is counted in the bounded
  `media_copy` or `media_copy_fallback` diagnostics, and the fallback is the
  second writer on the final key
  ([RO-52](resource-ownership-registry.md#ro-52-pro-browser-completion-final-object),
  [report](pro-upload-reliability-2026-10-27.md#복사-안전장치-바인딩-대체-경로와-복사-진단)).
  The upload URL never authorizes writes to the ready key,
  even after deletion. The existing tombstone owner also retains `finalObjectKey`
  to collect a late copy after deletion; final metadata records the pinned
  source ETag. Existing staging expiry and final-object recovery remain in force.
  The room checks these keys every ten minutes (after an R2 failure, one minute
  later) until they have been absent for an hour, deletes a late object, and
  starts the hour again.
  Copy and completion-facade deadlines come from `pro-room-media-timing.ts`.
  Developer API completion retains its existing
  stream-copy path with the same completion budget, and a retry reuses a
  finished copy of the current staging upload.
- Upload completion becomes `ready` only after R2 HEAD matches the reserved
  byte count, media type, room, generation, asset ID, version, and optional
  client-supplied SHA-256 metadata. The current R2 promotion path does not
  independently hash the uploaded body; byte-for-byte content verification is
  a future hardening item, not a property operators should assume today.
- A completed asset that is not appended to the playlist receives a 15-minute
  garbage-collection deadline. Any playlist reference clears it. Alarm cleanup
  rechecks all references and deletes R2 first; used quota is released only
  after deletion succeeds. An R2 failure postpones cleanup without weakening
  the quota ledger. One pass deletes at most four files and leaves the rest to
  an alarm that follows at once, so playback commands and heartbeats run in
  between when a large part of a playlist was removed.
- PRO media uses its own bucket. Do not apply the temporary remote-share
  bucket's short lifecycle rule to it.

### Browser storage remains RAM-only

Persistent R2 is server-side source storage, not a browser-local playback
cache. PRO room playback follows the accepted
[browser media storage policy](browser-media-storage-policy.md): media payloads,
preloads, decoded PCM, and partially received files remain RAM-only. Do not add
OPFS or IndexedDB media bodies as part of PRO rollout. Any OPFS experiment must
pass that ADR's separate device, soak, reclamation, and rollback gates.

Any future PRO bounded path must own a manager separate from the standard-room
playback controller. PREPARE may resolve and prime an inaudible candidate,
while only a matching server COMMIT may publish playback ownership or make it
audible. Pause, resume, seek, stop, natural end, room epoch, and playback
revision remain server-authoritative. A stale candidate, signed URL, range
response, or incarnation must never acquire a newer room's playback authority.

## Initial Cloudflare Provisioning

Perform this section once, from an authenticated operator workstation. These
commands mutate Cloudflare and are intentionally not part of automated tests.

1. Apply the shared admin D1 schema before any Worker can expose registration:

   ```powershell
   npm run wrangler -- d1 execute musixquare-admin-metrics --remote --file cloudflare/admin-metrics.schema.sql
   ```

2. Create the dedicated private bucket if it does not already exist:

   ```powershell
   npm run wrangler -- r2 bucket create musixquare-pro-media --config cloudflare/wrangler.pro-room.toml
   ```

3. Apply the checked-in browser CORS rule:

   ```powershell
   npm run wrangler -- r2 bucket cors set musixquare-pro-media --file cloudflare/r2-cors.pro-media.json --config cloudflare/wrangler.pro-room.toml
   ```

4. Confirm the bucket has no lifecycle rule copied from
   `musixquare-remote-share`.

5. Provision the Durable Object class/migrations and service-binding backend by
   deploying the PRO Worker only after all secrets below are present. The PRO
   Worker has no browser-facing custom domain; production browser ingress stays
   on the App Worker facade.

6. Confirm the App Worker has the cross-script Durable Object binding
   `PRO_ROOM_ADMIN_ROOMS` targeting class `MusixquareProRoom` in script
   `musixquare-pro-room`. It is the only admin-to-PRO path; do not add a public
   internal endpoint or shared bearer secret.

## Secrets

Secret values must come from the approved password/secret manager. Never put a
value in source, a committed `.env`, a shell argument, a URL query, an issue, or
a deployment message.

| Binding                                  | Scope and rotation consequence                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `PRO_ROOM_ACTIVATION_SECRET`             | PRO Worker plus the offline issuer. Rotation invalidates unredeemed claims.                   |
| `PRO_ROOM_PIN_PEPPER`                    | PRO Worker only. Rotation invalidates existing PIN hashes without migration.                  |
| `PRO_ROOM_SESSION_SECRET`                | PRO Worker only. Rotation signs out member and owner browser credentials.                     |
| `PRO_ROOM_RATE_LIMIT_SECRET`             | PRO Worker only. Rotation resets pseudonymous rate-limit buckets.                             |
| `PRO_SIGNALING_SECRET`                   | Same value in PRO and signaling Workers; rotate/deploy both together.                         |
| `MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET` | Same independent value in App and PRO Workers; signs short-lived PRO room/account assertions. |
| `R2_ACCOUNT_ID`                          | Public account identifier used by the presigner and exact client host allowlist.              |
| `R2_ACCESS_KEY_ID`                       | R2 S3 credential restricted to the dedicated PRO media bucket.                                |
| `R2_SECRET_ACCESS_KEY`                   | Paired R2 S3 secret; rotation interrupts new presigned URLs until redeployed.                 |

The first six HMAC/signing/pepper values in this table must each be random and
at least 32 characters. Keep the two explicitly named cross-Worker pairs
identical only on their named Workers, and expose the activation secret to the
offline issuer exactly as the table states; all other purposes remain
independent. Provider-issued R2 identifiers and credentials retain their
provider-defined formats.

Set Worker secrets through Wrangler's interactive prompt, for example:

```powershell
npm run wrangler -- secret put PRO_ROOM_ACTIVATION_SECRET --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put PRO_ROOM_PIN_PEPPER --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put PRO_ROOM_SESSION_SECRET --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put PRO_ROOM_RATE_LIMIT_SECRET --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put PRO_SIGNALING_SECRET --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put R2_ACCOUNT_ID --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put R2_ACCESS_KEY_ID --config cloudflare/wrangler.pro-room.toml
npm run wrangler -- secret put R2_SECRET_ACCESS_KEY --config cloudflare/wrangler.pro-room.toml
```

Set the identical `PRO_SIGNALING_SECRET` on the signaling Worker as a separate
interactive operation. Do not rotate that shared value one Worker at a time
while rooms are active.

## Pre-deployment Checks

Run all checks before the first external mutation:

```powershell
corepack npm ci
npm run check:workers
npm exec vitest run -- src/pro-room/__tests__
npm run build:checked
```

Also verify:

- the admin D1 registry seeds `000000`, and registration accepts
  only a textual room code matching `^0\d{5}$`;
- the admin, auth, and Developer API databases match their tracked canonical
  schemas, and every room-related row carries an explicit generation;
- every current or historical incarnation has an immutable allocation-ledger
  row, and attempts to delete/rename a registry pointer, mutate allocation
  evidence, or recreate generation `0` behind missing evidence fail closed;
- re-registration rejects `registered`, `provisioning`, `suspended`, and
  `decommissioning` rows, and permits only a manually selected
  `decommissioned` generation with immutable completion history;
- old-generation sessions, claims, WebSocket tickets, Developer API keys,
  account assertions, upload reservations, presigned PUTs, and limiter
  principals are rejected against a newly registered generation;
- a late PUT to an old generation lands only in its exact incarnation prefix,
  is removed by its daily repair sweep, and cannot be observed by the new
  generation;
- signaling reserves all `0xxxxx` codes from ordinary rooms and accepts the PRO
  path only with a valid PRO Worker-issued signed ticket offered after the
  stable `mxqr.pro-signaling.v1` WebSocket subprotocol marker;
- `cloudflare/pro-system-audio-contract-version.txt` contains exactly
  `single-stereo-v3+heartbeat-state-v1`, and the PRO, signaling, and app runtime inventories all
  include that marker;
- the `system-audio-signal` channel relays only exact, generation/publication/
  negotiation-fenced offer, answer, candidate, or close payloads to one current
  non-self target socket; stale or missing incarnations fail closed;
- live `system-audio-signal` authority exists only while the canonical
  publication is `lan-direct`; after same-ID SFU promotion, both signal
  directions fail closed;
- the R2 bucket name is `musixquare-pro-media` in Wrangler, CORS, and the
  presigner configuration;
- production CORS includes `https://musixquare.com` and
  `https://www.musixquare.com`; and
- the account Privacy Policy, Terms, FAQ, Google consent-screen links, and
  deletion-boundary copy match the deployed account behavior;
- account deletion exercises the reverse-index purge, sleeping-room retry, and
  stale-assertion tombstone described above;
- the retired PRO account projection flags are absent; and
- no test/debug bypass or secret value appears in the production diff.

## Deployment Order

Production databases must match the tracked canonical schemas before dependent
Workers deploy. Completed launch migrations and rollback SQL remain immutable
audit history and must not be replayed as routine upgrades. The release workflow
explicitly applies and verifies approved additive migrations, including article
visibility, room-retirement progress, and owner-transfer intent admission,
before the App deployment. Use the current workflow and D1 migration manifest
for the exact files and recovery contract; do not run every historical migration.

Every full release proves that the immutable `floor_release_sha` commit is
available and is an ancestor of the candidate commit. It then fences room-code
reuse by changing the cutover marker from `ready` to `disabled`, deploys the
matched dependency set, runs the final health, smoke, and ownership checks, and
restores `ready` with the exact new release SHA. A failed release leaves the
marker disabled without erasing the floor and requires forward repair whenever
a generation-sensitive rollback cannot be proven safe.

Use this Worker dependency order so the public app never advertises a
dependency that is absent:

1. PRO Worker and Durable Object/R2 bindings, including the shared
   service-control owner and authority endpoint used by signaling.
2. Remote-share Worker, after its atomic service-control owner is available.
3. Signaling Worker, reserving `0xxxxx` before the App can advertise PRO.
4. Developer API facade and public API Workers.
5. App Worker, same-origin PRO service binding, admin control plane, and static
   build last.

The browser synchronizes master volume and all five effect groups through
`/settings-sync`, whose writes require `effects.control`. The effects-only
`/effects` endpoint of earlier Apps is gone since 2026-10-26 (404). Public
Developer API `GET /rooms/{roomCode}/effects` includes `virtualTreble` in
`data`. As with other room requests, `Musixquare-Version: 2` is optional and
omission selects version 2. There is no separate effects version to select.
The [V2 control guide](../control-api.md) covers the public routes, existing
room keys and command receipts. The private facade keeps its independent
contract. Effects live in the canonical v2 room core.
Keep the App/static and PRO Worker on a matched version that implements these
contracts.

Production releases use the repository's `Production Release` GitHub workflow
for the exact reviewed `main` commit. Select `all` for a cross-Worker contract
change or `pro-room` for an isolated PRO-only change, and retain the
recorded deployment IDs. Every target reuses the successful exact-SHA CI
candidate. The full CI/test suite and production build run once per commit and
are not repeated during release; the
workflow does recheck manifest/hash integrity, time-sensitive production
security rules, and Worker bundles. It owns the dependency order above,
immutable app artifact, live smokes, and conflict-aware rollback.

The current service-control marker is
`admin-announcement-v2+abuse-rate-v2+session-idempotency-v1+maintenance-status-headers-v1+abuse-rate-response-headers-v1`. Announcement v2
separates notices into a dedicated named Durable Object owned by PRO. An empty
dedicated object temporarily reads the legacy announcement, and its first
accepted mutation inherits the legacy revision and history; after that, the
dedicated object is authoritative. Any marker change requires target `all`, and
the PRO owner must deploy before its consumers. Remote-share's old KV allocation
counter is retired and must not be restored as a fallback for a missing
service-control binding.

Maintenance reads use versioned null-body status headers, and negotiated abuse
rate responses return their bounded result in headers without replaying the
mutating request. The App keeps maintenance refreshes off the public request
path: a cold isolate may admit traffic before its first canonical snapshot, so
the dashboard switch is not a strict global freeze.

The current PRO system-audio contract marker is `single-stereo-v3+heartbeat-state-v1`. Its
`heartbeat-state-v1` part (9.0.0) carries the exact system-audio state on both
PRO heartbeat reply envelopes and removes the client's periodic safety GET;
clients before 9.0.0 reject the extra reply key and Workers before 9.0.0 omit
it. That cutover, like the single-original-track, direct-descriptor and
unmetered-direct cutovers, is a
matched `all` release because the PRO authority, signaling relay, and app/client
must agree on direct-expiry semantics and one-way promotion.
Release recovery compares the marker between the immutable candidate and the
captured production checkpoint. Once any marker-changing candidate component
is live, an older or unverifiable baseline cannot be restored piecemeal: the
workflow withholds rollback of PRO, signaling, and app and requires forward
repair. A baseline that is proven still live before any cutover component
landed remains rollback-compatible.

The local `deploy:*` scripts are non-deploying guards that always stop. The
separate `emergency:deploy:*` scripts are emergency/operator primitives only;
they require the target-and-commit confirmation described in
`docs/hotfix-procedure.md`, generate immutable Git provenance for every Worker
deployment internally, and are not a routine validation or release path.

After deployment but before activation:

```powershell
curl.exe https://musixquare.com/api/pro-room/health
curl.exe https://musixquare.com/api/pro-room/v1/rooms/000000/bootstrap
```

The health response must identify `musixquare-pro-room`. A never-activated room
must return `activation_required` without any claim, PIN, object key, or signed
URL.

Before the first room-code reuse, verify a completed, non-production canary
incarnation through the whole protocol: deletion remains immediately
inaccessible, the 10-to-15-minute media-URL expiry fence and one-hour
continuous empty-prefix window complete, every old credential fails, a manual
admin registration advances the generation exactly once, and only new
credentials and the new R2 prefix work. First confirm the cutover row is
`ready` for the exact deployed commit. Do not use a production customer room as
this first proof.

## Activation Claim

The normal operator flow is the Access-protected admin screen. Register the
textual six-digit code, then issue its activation link. The claim is returned
only in a `Cache-Control: no-store` response, is never written to D1 or a log,
expires 24 hours after issuance, and becomes stale immediately if an operator
issues another link. Copy it directly to the intended owner. An activation that
stopped halfway can leave the room reserved for the account that tried it, even
after that account was deleted; issuing another link gives that reservation up,
so any eligible account can use the new link. A room won with a voucher stays
reserved for its account.

Once the owner backfill is recorded as complete, issuing an activation or
transfer link checks only the owner record of that room. The admin room list
repairs a missing owner record of any other room.

The offline issuer is an emergency generation-`0` tool for a registered
`0xxxxx` room before the admin has issued a link for that incarnation. It
creates `activationClaimGeneration=0` and does not allocate or advance immutable
`roomGeneration`; therefore it cannot activate a re-registered incarnation.
Once the admin screen issues or reissues a link, the room advances its
authoritative activation-claim counter and any offline activation link is
intentionally rejected. Use the admin screen for normal activation, every
retry, and every room generation greater than zero. The CLI reads the signing secret only from
`PRO_ROOM_ACTIVATION_SECRET`, writes only a URL fragment to stdout, and gives
that fragment a 24-hour lifetime. Previously issued links retain their signed
expiry; issue a replacement link to receive the longer lifetime. Activation
does not impose a 24-hour expiry on the room itself. Owner recovery and
ownership-transfer links retain their separate short lifetimes.

PowerShell example that avoids placing the secret in command history or argv:

```powershell
$secure = Read-Host "PRO room activation secret" -AsSecureString
$env:PRO_ROOM_ACTIVATION_SECRET = [System.Net.NetworkCredential]::new('', $secure).Password
try {
  npm run pro-room:issue-claim -- 000000
} finally {
  Remove-Item Env:PRO_ROOM_ACTIVATION_SECRET
}
```

POSIX shell equivalent:

```sh
read -rsp 'PRO room activation secret: ' PRO_ROOM_ACTIVATION_SECRET && printf '\n'
export PRO_ROOM_ACTIVATION_SECRET
npm run pro-room:issue-claim -- 000000
unset PRO_ROOM_ACTIVATION_SECRET
```

Append the printed fragment to the matching room URL:

```text
https://musixquare.com/000000#pro-claim=<opaque-claim>
```

The claim itself is sensitive. Deliver it out of band to the intended owner;
do not paste it into a query string, analytics tool, chat transcript, issue, or
support log. Confirm that opening the URL removes the fragment immediately.
The owner confirms the signed-in account to activate an initially public room.
An entry password can be enabled later in settings; PRO owners choose it
manually rather than receiving a generated password. Complete a health/bootstrap smoke for
that exact room before sharing its invite.

## Owner Recovery After Browser Data Loss

Use recovery only when the owner cookie is unavailable. Knowing the PIN alone
cannot grant owner-only room configuration rights.

First sign in to MUSIXQUARE with the account that should own the room. Then open
`/admin`, expand the active PRO room, and select **Issue owner recovery link**.
Open the issued link in that same signed-in browser. The App Worker requires
both the outer Cloudflare Access policy and its inner admin session, writes an
`owner_recovery_claim.issue` audit result, and
returns the credential with `Cache-Control: no-store`. Before showing the link,
it strictly validates the HTTPS origin, room path, fragment shape, expiry, and
the service response. The response may expose `ownerAccountLinked` as a boolean
operator hint; it never exposes an account identifier. If the audit write cannot
be confirmed, the App Worker withholds the link.

The link panel is intentionally sensitive and in-memory only. Copy the link to
the intended owner, then dismiss the panel. Issuing another link is allowed,
but each recovered nonce can be redeemed only once. Redemption by a different
signed-in account fails with `OWNER_ACCOUNT_LINK_CONFLICT` before the existing
owner credential is revoked. A browser without a verified account fails with
`ACCOUNT_SESSION_REQUIRED`; account-link and bounded-member-capacity failures
also leave the recovery nonce unconsumed, so the same link may be retried after
the account condition is corrected. When the account is not the one a link was
issued for, the App keeps the link on its screen and offers the Google account
chooser, for recovery, transfer and activation links alike.

If the admin dashboard path is unavailable and the operator securely has
`PRO_ROOM_ACTIVATION_SECRET`, generate the same room-scoped recovery fragment
from the operator workstation as an emergency fallback:

```powershell
$secure = Read-Host "PRO room activation secret" -AsSecureString
$env:PRO_ROOM_ACTIVATION_SECRET = [System.Net.NetworkCredential]::new('', $secure).Password
try {
  npm run pro-room:issue-claim -- --recovery 000000
} finally {
  Remove-Item Env:PRO_ROOM_ACTIVATION_SECRET
}
```

Append the single printed line to the matching room URL:

```text
https://musixquare.com/000000#pro-recovery=<opaque-claim>
```

The default recovery lifetime is ten minutes and the Worker rejects any claim
longer than fifteen minutes. It is one-time, room-bound, and must be handled as
a secret. The app scrubs it before making a network request. After recovery,
confirm the owner pencil control is visible, change the PIN if compromise is
suspected, and verify the old recovery link cannot be used again.

## Rollback

Rollback must preserve data and keep PRO codes unavailable to the ordinary
host-claim path.

The immutable generation floor requires a matched generation-aware App, PRO,
signaling, Developer API facade, and Developer API Workers plus the canonical
D1 schemas. A generation-blind Worker
can confuse a reusable public address with immutable authority and is therefore
never a valid rollback target.
Leave entry fail-closed and forward-fix, or restore a matched provider
data/code checkpoint. Never delete a generation-history row or tombstone,
decrement `room_generation`, move objects between incarnation prefixes, or
authorize a request from `roomCode` alone.

After the coordinator-free cutover, “last known-good” means a matched
server-authority App, PRO, signaling, and Developer API checkpoint. Once the
service-control announcement floor has landed, App and PRO must also remain at
or above that marker. Other Workers follow the workflow's runtime-compatibility
and provenance checks; remote-share may be restored independently when those
checks prove it safe. Never roll a live room back to an elected-browser
coordinator or a pre-v2 storage Worker. If no compatible checkpoint is
available, keep PRO entry in maintenance and forward-fix or restore the whole
matched data/code checkpoint.

Account-aware rollback must also retain the auth D1 binding, canonical schema,
account-to-room reverse index, room tombstones, and all room/R2 data. Removing
an OAuth/session secret may make account routes report `configured:false`
without deleting data. Do not rotate the subject pepper or reintroduce projection
flags as a routine rollback; use PRO maintenance and forward repair when the
least-privilege contract cannot be preserved.

The `admin-announcement-v2+abuse-rate-v2+session-idempotency-v1+maintenance-status-headers-v1+abuse-rate-response-headers-v1`
service-control marker is an additional forward-only floor once its App/PRO pair
has deployed or the dedicated announcement object has canonical state. Never
restore App or PRO below that marker: pre-v2 code can address the legacy
co-located announcement store instead of the dedicated instance. Use target
`all` to repair forward when the release workflow reports that compatibility
floor; do not improvise a partial rollback for that pair.

`single-stereo-v3+heartbeat-state-v1` is the current PRO system-audio rollback floor across
the App, PRO, and signaling Workers. After any component of the marker-changing
release has become live, do not restore one of those three to an earlier
system-audio contract: pre-v3 clients publish or expect two channel tracks and
old authorities accept the incompatible descriptor, while pre-9.0.0 clients
reject heartbeat replies that carry the system-audio state and pre-9.0.0 PRO
Workers omit it. Let the recovery workflow
preserve all three and repair forward. Only an exact checkpoint proving that no
cutover component became live may roll back below the marker. The earlier
direct-descriptor, unmetered-direct, and same-ID promotion floors remain
subsumed by v3.

The PRO Worker of 2026-10-26 stopped serving the request shapes of Apps below
the 787 build floor. Restoring the PRO Worker it replaced needs no new floor
only while every App sends the entry-policy and playlist-slots opt-in headers
and the presence close's `baseRevision`, `currentQueueItemId` and `playback`,
as 9.0.14 to 9.0.21 do (9.0.22 stops sending the three close fields and 9.0.25
the two headers): that build answers them the same way, its load
normalization re-adds `developerControlVersion` to participants and developer
commands, the stored `coordinatorParticipantId` is the null it always wrote,
and playback receipts keep their `kind` marker, so it does not shorten them.
From 9.0.22 the App sends the presence close without those three fields, and
the replaced Worker refuses that body (400 `INVALID_REQUEST`). Once 9.0.22 or
a later App has been live, do not restore the PRO Worker below the 2026-10-26
Worker by hand, even after an App rollback: a tab opened on 9.0.22 or later
keeps sending the shorter close until it reloads. Under the replaced Worker a
participant who closes such a tab stays listed until presence expires (45
seconds), a reload or an applied update meets the "A previous connection
remains" handoff dialog instead of a silent resume, and a room whose last
participant left that way freezes and sleeps only after that expiry. Explicit
leave still ends through the fenced session close. Automated recovery stays
above this line, because every PRO Worker in a later recovery checkpoint is
the 2026-10-26 Worker or newer; `docs/hotfix-procedure.md` carries the same
rule.
The App Worker of the same release no longer passes the opt-in headers to the
internal ownership-transfer commit. Under the replaced PRO Worker that commit
answers without `passwordRequired` and `playlistSlots`; the App parser up to
9.0.24 takes both as optional, the room's entry password stays off as
committed, and the new owner's settings may show it as on until a later
snapshot revision carries the field. Restore the App Worker with the PRO
Worker, or repair forward. From 9.0.25 the App requires both and refuses the
schemaVersion 1 snapshots that Worker sends, but that Worker is already behind
the 9.0.22 line above.

The PRO Worker that first sends PRO snapshot schemaVersion 2 also writes the
start kind `timingMode` into the pending transition and the playback outbox
records it stores, and stores a live LAN-direct share's `liveExpiresAt` as
null. The 9.0.22 PRO Worker (9.0.22 / v795, merge `71f5b96c`, PRO Worker
version `6abc7131`) reads all three, so it is that release's recovery
target and, once that Worker has been live, the floor for any manual PRO
rollback: an earlier PRO Worker drops such a pending transition without a
CANCEL (that start never happens and a loading indicator can stay until the
next playback command), drops the whole outbox when one record does not match,
and ends such a share at the next system-audio generation. Builds below 795
(9.0.22) refuse every schemaVersion 2 snapshot, so the App build floor reaches
795 before that release ships; `docs/hotfix-procedure.md` carries the order for
taking the App below that build afterwards.

From 9.0.25 the App reads only PRO snapshot schemaVersion 2, takes the start
kind only from `timingMode`, and refuses a live LAN-direct share with a numeric
`liveExpiresAt` together with the heartbeat reply that carries it. Once 9.0.25
has been live, the floor for a manual PRO rollback rises to the PRO Worker that
first sends schemaVersion 2, even after an App rollback, because an open 9.0.25
tab stays until it reloads: under an earlier PRO Worker it refuses every
snapshot, drops the heartbeat replies of a room with a live LAN-direct share,
and starts every COMMIT that names no start kind as a scheduled control. If
that PRO Worker must still go, roll the App back first to the version in the
9.0.25 release's recovery checkpoint (an App of 9.0.22 or later, which reads
both schemas), then the PRO Worker to the 9.0.22 one. An App rollback below
9.0.22 after 9.0.25 starts with that same App step; `docs/hotfix-procedure.md`
carries the merged order and the repair after it, which keeps sending
schemaVersion 2 and raises the floor to 795 again right after it. Every later
PRO Worker keeps the load-time conversion of a stored numeric LAN-direct
`liveExpiresAt` to null: a room not loaded since still stores the number.

The PRO-only release after 9.0.25 stops reading the 2999 ms zero-start deadline
of a pending transition that a PRO Worker before schemaVersion 2 stored without
`timingMode` (such a transition still loads and commits as a scheduled control
with the 700 ms lead) and drops the two retired opt-in header names from its
CORS allow list. It writes the same records as the PRO Worker that first sends
schemaVersion 2, which reads them, still reads that deadline, and allows both
names, so that Worker stays the recovery target and the floor for a manual PRO
rollback. The release adds no new boundary.

1. Stop the rollout and record the Worker versions and observed symptom. Do not
   delete the R2 bucket, Durable Object binding, class migration, or room data.
2. Let the release workflow perform conflict-aware recovery. When every
   compatibility floor permits rollback, its reverse dependency order is App,
   Developer API, Developer API facade, signaling, remote-share, then PRO.
3. Keep a signaling version that reserves the full `0xxxxx` namespace. Never
   restore an older version that exposes a future PRO code as an ordinary room.
4. Re-run health/bootstrap checks and open the seeded invite route (`/000000`)
   without an activation claim. Existing PRO data should remain dormant and recoverable.

Never roll back to a PRO Worker that predates dynamic provisioning. Keep every
`0xxxxx` code reserved, retain the D1 registry, Durable Objects, and R2 data, and
forward-repair the matched Worker set.

For a signaling-ticket incident, coordinate the PRO and signaling rollback so
both verify the same `PRO_SIGNALING_SECRET`. For a secret incident, restore or
rotate through the secret manager; PIN-pepper rotation needs a data migration
and session-secret rotation intentionally signs everyone out.

If only the client is faulty, leave the PRO backend and reserved signaling
codes deployed and roll back the app alone. This is safer than reopening the
codes or deleting persistent media. Once the PRO Worker that first sends PRO
snapshot schemaVersion 2 has been live, this holds only for an App target of
9.0.22 (build 795) or later; for an earlier target, first roll the PRO Worker
back to the 9.0.22 PRO Worker (once 9.0.25 has been live, after the App step
above) and then follow the order in `docs/hotfix-procedure.md`.
