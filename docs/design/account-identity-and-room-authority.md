# ADR: Optional accounts, room identities, and delegated authority

- **Status:** Accepted and implemented as the current production contract
- **Decision date:** 2026-07-20
- **Applies to:** optional Google accounts, ordinary rooms, and persistent PRO rooms
- **Compatibility goal:** anonymous entry and chat continue to work when account services are unavailable

## Context

MUSIXQUARE historically treats one transport connection as one person. An
ordinary room identifies a browser with a PeerJS `peerId`; a PRO room identifies
one tab with a `participantId` and a presence incarnation. Labels, join numbers,
administrator grants, kicks, and chat grouping consequently belong to a single
device.

Optional accounts add a different concept: one person may have several active
devices, keep one nickname across rooms, own a PRO room, and retain a delegated
PRO grant while offline. Replacing a transport ID with an account ID is unsafe:
both signaling implementations deliberately allow only one live connection per
transport ID, so the person's devices would evict one another. Account identity
must therefore be an additional layer rather than a new spelling of `peerId`.

Accounts are not an admission requirement. Anonymous listeners must retain the
existing `Peer N` experience, including room entry and chat, even during an
identity-service outage.

## Decision

### 1. Four separate identity layers

```text
global accountId (optional, server-private)
  -> roomMemberId (room-scoped public pseudonym)
    -> participantId / peerId (one device or tab)
      -> presenceIncarnationId (one reconnect/takeover fence)
```

- A Google account maps to one random internal `accountId`. Google `sub`, email,
  and tokens are never exposed to a room.
- Each room maps an authenticated account to one stable, opaque
  `roomMemberId`. Anonymous users receive an ephemeral room member.
- Every device keeps a distinct transport identity and presence incarnation.
  Media transfer, signaling, READY cohorts, deduplication, and reconnect fences
  remain device-scoped.
- UI identity, account-wide kick, delegated authority, and chat grouping use the
  room member. The transport IDs remain available internally for delivery.

The room assigns the member the physical admission number of that account's
first device. Every later device still consumes its own physical slot, while the
UI groups them under the first number. Thus three devices for Minsu followed by
two for Jisu and one anonymous device render as `#1 Minsu (3)`, `#4 Jisu (2)`,
and `#6 Peer 6`. The number remains stable while that presence epoch is active.
In a Standard room the host's device assigns the numbers, because only it sees
every connection: signaling suggests a number for an account but does not know
the anonymous devices. A number belongs to one person at a time. A person who
signs in or out keeps it, unless another live device carries on under it, and
the host's own account is always `#0`.

In both room types the number of a person whose last device left stays theirs for
about ten minutes, so that the chat does not show the next person under the name
and number of the one who just went. The same account, and an anonymous device
that comes back with the same identity, get the number back, also when a first
try to come back fails. A page that reloads in a Standard room gets a new
connection identity. Its tab keeps a random visit key for the latest room
(`mxqr-room-visit` in session storage) and sends it to the host with the join,
so that a tab without an account gets its number back too. The key says nothing
else: only the host reads it, an administrator right or a mute of the device
before the reload does not come back with it, and a copied tab that joins beside
the first one gets a number of its own. Holding a number never keeps anybody
out: when every other number is in use, the one held longest is given away, and
numbers stay within the room's device limit.
After a PRO room becomes completely empty, the next presence epoch starts its
physical ordering at `#1` again; persistent account authority does not reserve a
visible number. The physical room limit remains a device limit rather than an
account limit.

Standard rooms retain a bounded history of up to 100 account display labels.
When that history or the 99 guest labels are exhausted, only a departed
member's label may be reclaimed. Live same-account devices keep their shared
number. Reclaiming a label never deletes the host's account authority: a
returning account derives the same opaque member ID from the unchanged room
secret, even if its visible number changes. Historical visitors must not
silently consume future authenticated admission capacity.

### 2. Optional Google login

The App Worker is the only public account identity provider. It uses the Google
OpenID Connect authorization-code flow with PKCE, `state`, and `nonce`. Every
context, an installed app included, opens the flow in a small same-origin
completion popup so logging in does not tear down an active room. When the popup
cannot open, the account dialog falls back to a same-tab return only while no
room is active; in a room it stays where it is and reports that the sign-in
failed. The PRO room entry and owner setup use the popup alone. Both paths return
only to allowlisted local routes.

- The requested Google scope is limited to `openid email`.
- A verified Google `sub` is HMAC-pseudonymized before storage. Email is used
  only to validate the Google assertion and is not retained.
- The browser receives a host-only, Secure, HttpOnly, SameSite=Lax opaque session
  cookie. D1 stores only a digest of the random token.
- Each browser device has a separate login session, while all sessions point to
  the same account.
- Login failure never blocks anonymous room entry or playback.
- Login begins at the canonical apex origin. OAuth return paths must be local
  paths and are allowlisted against open redirects.

The first successful login prompts for a MUSIXQUARE nickname, but the user may
defer it and remain authenticated with an incomplete profile. Once set, the
nickname is stored on the account and projected into every room through signed
account assertions.

New and changed account nicknames are limited to 12 Unicode code points. The
database and assertion readers retain a 20-code-point compatibility ceiling so
nicknames saved before this policy change continue to sign in, join rooms, and
render without a forced rename. A grandfathered nickname is checked against the
12-code-point limit only when its owner actively submits a nickname update; an
unchanged session read is never treated as a new write.

New and changed nicknames cannot contain Unicode whitespace and are globally
unique by a server-owned comparison key (`NFKC -> fixed-locale lowercase ->
NFC`, without variation selectors, emoji tags, and joiners). The original NFC display form and casing are retained. A partial unique
D1 index, rather than an availability check in the browser, serializes competing
claims. Deleting an account releases its nickname. The product does not expose a
public nickname directory or availability endpoint, and neither a nickname nor
its comparison key is authority evidence.

Nickname moderation is intentionally narrower than chat moderation. New and
changed account nicknames reject only standalone whole-word matches generated
from the English `EN.words` source, including that source's variations.
Korean-source terms and their romanized variants are not evaluated for account
nicknames, and substrings inside otherwise valid words remain allowed. Chat
messages continue to use the separate, broader Korean-substring and English-word
policy. Client and server must consume the same generated `accountEnglish`
pattern; account writes must not reuse the broader chat pattern.

Length alone is not a moderation violation. The service therefore does not
force a warning modal on grandfathered accounts and does not expose an account
nickname directory in the admin dashboard. If operator-requested renames are
introduced later, they require a purpose-built moderation state, a narrowly
scoped account lookup/audit trail, and a corresponding privacy-policy update;
the current schema has no such flag.

### 3. Account data boundary

Account records and sessions use a dedicated `MUSIXQUARE_AUTH_DB`, separate from
operator metrics and room-registry data. The canonical tables contain:

```text
accounts: random account ID, pseudonymous Google subject digest, nickname,
          profile state, status, timestamps
sessions: session-token digest, account ID, issued/seen/expiry timestamps
deleted sessions: session-token digest, deleted account ID, deletion/expiry timestamps
```

The App Worker authenticates the account session and, where a room service needs
identity, issues a short-lived room/audience-bound assertion. Downstream Workers
must reject browser-supplied identity headers unless the App Worker has stripped
and replaced them. No browser-provided account ID is an authorization input.
For at most ten minutes after account deletion, a bounded deleted-session digest
can mint only a room/peer/role-bound deletion-audience assertion. Its signature
purpose is separate from attachment assertions, and signaling accepts account
identity deletion only through that verifier. Logout and logout-all do not
create this deletion handoff state.

### 4. Login UI

The existing header role badge becomes the account entry point:

- anonymous: `LOGIN`;
- authenticated with a completed profile: the account nickname, ellipsized
  within the available header;
- authenticated with nickname setup deferred: `HOST` for a standard-room host,
  otherwise `PEER` (including PRO rooms);
- connection health remains represented by the existing color/status treatment,
  not by replacing the account label.

The login dialog uses the established MUSIXQUARE dialog design and links to the
real privacy and terms pages. Anonymous nickname-change actions open the login
dialog. Authenticated nickname changes update the account and then project the
new name to active rooms.

### 5. Authority storage lifetime

The same capability model is used by both room types, but its canonical storage
lifetime differs.

| Identity / room                    | Authority storage                      | Removal                                          |
| ---------------------------------- | -------------------------------------- | ------------------------------------------------ |
| anonymous, ordinary                | host RAM and presence lease            | last device/presence leaves                      |
| account, ordinary                  | host RAM keyed by verified room member | room closes or account deletion is proven        |
| anonymous, PRO                     | room presence/session lease            | last device/presence expires                     |
| account, PRO member                | physical lease plus live member record | final room session or account deletion           |
| account, PRO owner/delegated admin | persistent room Durable Object record  | owner revoke, account deletion, or room deletion |

A transient WebSocket close is not a presence end. Anonymous grants survive the
existing reconnect grace and disappear only when the authoritative presence
lease expires or is explicitly closed.

A PRO room refuses every request while service maintenance is on, so that time is
not silence of a device. The presence lease and the PRO identity lease below are
counted again from the end of the maintenance. The presence lease then also has
room for the heartbeats that the gates can still refuse right after it.

A device that loses an anonymous grant, also by signing in, tells its user that
the administrator rights ended. The end of an account identity (sign-out or an
expired check) stays silent, because a renewed identity restores the rights. The
Standard host and the PRO owner see a notice when a sign-in ended an anonymous
grant, because they can give the account the rights again. In a PRO room the App
compares its own confirmed identity in the room snapshots for this, and for the
grants and revocations of the owner. The media picker and the YouTube window
close together with the notice that the rights ended, and with a reason when an
edit took only the media permission. They stay open while the link is away or an
account is being checked.

A Standard host decides from its own copy of the identities. The Signaling
Worker sends it each change once, and sends the current identity of every
connected guest again when the host connects. A guest whose sign-in state is
not known yet is left out, so that a returning administrator keeps its rights.

An authenticated physical standard-room socket has a separate 60-second,
server-owned identity lease. Optional account I/O may delay initial guest
admission by at most two seconds; admission then continues anonymously if no
assertion is ready. Once attached, the client starts renewal every 30 seconds
and gives that background request up to 15 seconds, with a five-second retry
after transient failure. A same-account sibling projection updates product
identity but never extends this socket's lease or postpones its own renewal.
Explicit logout and proven deletion still clear or delete identity immediately,
and a prolonged App/D1 outage cannot extend authority past the Worker's
60-second expiry. This separates join latency from renewal tolerance without
turning a transient slow response into a periodic capability revoke/grant.

Identity-bearing Standard-room admission and later refresh, clear, and delete
frames share one per-room receive-order fence before asynchronous verification.
The Worker re-reads the live socket attachment at the serialized commit point,
so a later logout or deletion cannot be overwritten by an older verification
that finishes late. Ordinary playback and signaling frames do not enter this
identity fence and must remain latency-independent from account renewal.

Persistent PRO membership is distinct from a device's current proof of that
membership. Each authenticated physical PRO session receives a 120-second
server-owned identity lease and renews it every 60 seconds with a fresh,
room-bound App assertion; the client also reconciles after foreground/resume.
Renewal is valid only for the same account already attached to that exact room
session; it cannot create a member or reverse-index edge or advance a public room
revision. Explicit logout detaches immediately. Expiry anonymizes only that
physical session to a new `Peer N` while preserving transport, playback, the
persistent member, owner link, delegated capabilities, and other verified
devices. This bounds logout-all and remote revocation even when a tab misses
browser coordination, while a brief App/D1 outage receives only the unexpired
remainder as grace. A later valid assertion may reattach the device.

PRO ownership is never claimed merely by being the first logged-in visitor. An
existing owner credential or a recovery claim must explicitly link the initial
owner account. Recovery always requires a current verified account assertion;
the claim alone can never create an anonymous owner session. A missing, invalid,
conflicting, or capacity-blocked account leaves the claim unconsumed and the
existing owner unchanged. After that link, another device with the same verified
account can recover owner authority. A PRO room PIN is optional and remains an
admission secret of its own: only the verified account of the current owner
enters a protected room without it (since 2026-10-10, see
[PRO optional entry password](pro-optional-entry-password-2026-10-10.md)). A
signed-in member or delegated administrator still needs the PIN.

### 6. Capabilities and product baselines

Blocked-action feedback distinguishes pending proof from confirmed denial.
PRO account attachment, detachment and presence recovery project pending with
no usable capabilities until the existing reconciliation owner settles; a
definitive lease revocation remains denied. Standard account assertion work
also stays pending until its verified signaling identity matches a fresh host
roster for this connection, sent after the ordered grant/revoke projection.
An earlier roster cannot settle a later check. Confirmed anonymous identity and
explicit revocation do not inherit an indefinite checking message. This feedback
uses the existing identity owners and adds neither a retry timer nor a grant.
Standard guests continue to honor the host's current grants, including an
explicit anonymous grant while the optional account service is unavailable;
the pending check changes feedback only for a capability not currently granted.
While the account state is unavailable, or while the assertion request keeps
failing with a network or 5xx error, the check stays pending even after the
host confirms the connection: this browser cannot yet prove whether it is an
anonymous guest or a granted account, so a guest without a grant keeps the
checking message instead of the permission-required one. This is intended. It
changes no gating, and the existing assertion retry settles the check once the
service answers.
Blocked-action toasts and persistent button descriptions read the same status.

Capabilities are checked by the canonical authority for every browser/BOT
action. Hiding a button is not authorization. A Developer API credential is a
separate server-to-server principal: within its explicitly issued scopes it is
room-authoritative and does not inherit the permissions of a browser member.
Integrations must authenticate the human requester and confirm destructive
intent themselves, as specified by the public Developer API contract.

Developer API writes also require a fresh individual credential lookup at the
PRO room's serialized mutation boundary, after body parsing and asynchronous
preparation. The key must remain active, unexpired, and scoped to the current
room incarnation and authority epoch. Revocation/expiry while a request is
waiting therefore prevents its next state change; unavailable credential D1
fails closed. Media completion checks again before copying and before publishing
the ready asset and queue item. This is final-check admission, not a distributed
rollback: a change already authorized and in progress, including an accepted
playback transition, may finish. An unpublished copied media object remains
under its existing reservation and normal expiry cleanup. The in-process BOT
path keeps its separate member-authority checks and cannot select this exception
through public JSON. See [the dated repair evidence](beta-30-round-repair-2026-10-09.md).

The internal model separates at least:

```text
media.add           (stable wire key; user-facing "media management")
playback.control
members.kick
chat.notice
effects.control      (all room administrators; no separate permission toggle)
room.configure       (owner-only room lifecycle)
```

The canonical `media.add` key backs the user-facing `미디어 관리` toggle and
grants local/YouTube addition, file upload,
deleting or clearing items, reordering, and repeat/shuffle queue policy. Live
system-audio publishing remains an owner/physical ordinary-host operation.
Changing room-wide effects requires `effects.control`, which every delegated
room administrator/controller receives without a separate toggle. BOT commands
inherit the caller: they must pass the same media-management permission for
generated queue mutations and repeat/shuffle changes, and `effects.control` for
virtual treble.

Ordinary guests retain their current no-control baseline. A second verified
device of the physical ordinary-room host's account shares the owner's
host-routed product controls (media/file add, queue editing, playback, effects,
queue mode, member removal, and chat-room controls). It remains a guest
transport: the room PIN, administrator grant editor, system-audio publisher,
coordinator eligibility, host-only inbound trust, and teardown stay bound to
the physical host browser. Logging out or losing the verified room identity on
that second device removes the projection immediately; visually confusable
nicknames are never authority evidence. An ordinary PRO member receives no
playback capability. The owner always retains
`playback.control`; a delegated PRO administrator receives it only when the
owner explicitly enables the playback toggle, and revoking that toggle removes
the capability. Other delegated capabilities remain independently selected by
the owner.

An account-wide kick removes every active device for the target room member and
invalidates stale room tickets. An administrator may not kick the owner or
another administrator unless an explicit future policy says otherwise.

### 7. Administrator and device views

The UI renders two projections from server/host-owned room member data:

1. `관리자 N명` above the device list. The owner/host is always first with a
   yellow crown and is included in `N`, so an owner-only room displays one
   administrator rather than zero. Delegated administrators use gray crowns.
   Authenticated PRO administrators remain visible while offline; anonymous
   administrators do not.
2. `연결된 기기 N대`, grouped by room member. The row contains the stable member
   number, nickname, optional device count, current-identity highlight, grant
   action for eligible non-admins, and account-wide kick. Revoke and capability
   settings live only in the administrator section.

Granting moves authority management to the administrator section; it does not
add a second revoke button to the connected row.

### 8. Chat identity

Display text is not an identity key. Chat frames carry a stable message ID and
a room member pseudonym in addition to their device transport source.

- Messages sent from several devices of one account group as one person.
- Account and room-member IDs, never display text, determine grouping; legacy or
  externally introduced duplicate labels cannot merge identities.
- Join is emitted when a room member's first device enters; leave is emitted
  when the last device leaves.
- Message deduplication remains message/device aware so simultaneous messages
  from two devices cannot collide.

### 9. Ordinary and PRO authority remain different

This ADR does not make ordinary rooms server-controlled. An ordinary browser
host remains the playback coordinator, canonical writer, credential owner, and
room-lifetime authority. Other verified devices of that host account can issue
bounded product requests through it, but never receive coordinator transport or
host-only inbound trust. Its verified member/grant directory lives only for
that room. The signaling service may authenticate and attest account
membership, but it does not become the playback manager.

PRO remains coordinator-free and server-authoritative. Its Durable Object owns
persistent member grants and capability enforcement; signaling continues to own
physical sockets and delivery.

## Release invariants

PRO snapshots, signaling tickets, and account assertions use their current
strict schemas. Production does not retain a pre-account or dual-schema rollback
path. Every release and rollback must preserve the migrated auth D1 schema,
`MUSIXQUARE_AUTH_DB` bindings, account-to-room reverse index, deletion
tombstones, and PRO data required for complete cleanup.

The Privacy Policy, Terms, FAQ, login dialog, and every maintained locale must
describe optional login and bounded account data. Account deletion enumerates
the account-to-PRO-room reverse index, purges awake and sleeping room objects,
retries partial failure, and installs a stale-assertion tombstone before removing
the active account. Already-shared collaborative media continues under the
room's normal retention policy.

An account-service failure falls back to anonymous identity. It must not
terminate an established ordinary room or make a PRO room inaccessible to a
valid PIN holder. While a PRO room object cannot read its owner's account row
(a failed read, or one of 2 seconds), requests without owner authority go on:
entry, heartbeats, reads, signaling tickets, and the controls an administrator
was given. Requests of the owner, ownership links, the Developer API, BOT, and
the signaling Worker's authority check answer 503
`ACCOUNT_AUTHORITY_UNAVAILABLE` until the row can be read again. A confirmed
deletion suspends the room as before. A rollback uses a release that understands the current
forward-only schemas; deleting D1 or rotating the subject pepper is not an
application rollback.

## Required verification

- OAuth state/nonce/PKCE/signature/audience/issuer/expiry and replay tests.
- Session rotation, CSRF, logout, logout-all, account deletion, and nickname
  normalization tests.
- Account deletion cleanup/tombstone tests across multiple awake and sleeping
  PRO rooms, including partial failure, retry, and stale-write rejection.
- One account on three devices without socket takeover; one join and one final
  leave event; stable display number and device count.
- Anonymous and authenticated authority lifetimes for both room types.
- PRO identity-lease renewal, cross-account rejection, background reattachment,
  and per-device anonymous downgrade without playback or presence loss.
- Offline PRO administrator revoke and owner-account bootstrap/recovery.
- Account-wide kick, stale-ticket rejection, and owner/admin target protection.
- Per-capability allow/deny tests for UI, BOT, Developer API, upload, queue,
  playback, effects, kick, announcement, and system audio.
- Chat grouping/deduplication for one account across devices, plus defensive
  handling of duplicate display labels introduced by legacy or corrupted data.
- Current strict account, member, and authority projection contracts.

## Rejected alternatives

### Require login before joining

Rejected. It adds a high-friction admission barrier and turns an identity
outage into a playback outage without being necessary for anonymous listening.

### Reuse Google email as the participant ID

Rejected. Email is personal data, can change, would leak to peers, and would
make every device compete for one transport identity.

### Persist every ordinary-room grant in D1

Rejected. Ordinary rooms are intentionally ephemeral. Their authenticated
grants survive reconnect only while the host-owned room exists and disappear
with that room.

### Keep all PRO participants as full administrators

Rejected for the account-aware product. Ordinary PRO members are listeners by
default. Playback, persistent media, BOT, kick, and announcement authority must
be explicitly delegated and revocable by the room owner; the owner always
retains playback control.
