# Account authentication provisioning

The optional account service is implemented in `cloudflare/account-auth.ts`,
but it deliberately stays disabled until its dedicated D1 database and all
server-only secrets are provisioned. When any requirement is missing,
`GET /api/auth/session` returns:

```json
{ "configured": false, "authenticated": false, "account": null, "statsScope": null }
```

All other `/api/auth/*` routes fail closed with HTTP 503. Ordinary and PRO room
entry, playback, and anonymous chat do not depend on this service. The identity,
grouping, and capability contract is defined in the
[account authority ADR](design/account-identity-and-room-authority.md).

## Production configuration

Account identity and least-privilege PRO authority are current-contract
invariants. They no longer have rollout flags. Anonymous users remain supported
and receive session-scoped room membership. The production configuration keeps
the dedicated account database bound:

```text
MUSIXQUARE_AUTH_DB: musixquare-auth
```

Read current release identity with `npm run version:status`. Treat the deployed
App, signaling, and PRO Workers plus the current client as one matched rollback
unit. Once account data exists, never roll back to a pre-account schema or
authorization model.

## 1. Create the dedicated D1 database

Create a new production D1 database. Do not reuse the admin metrics, Developer
API, or PRO room data stores. Apply `cloudflare/auth.schema.sql`, then add the
real binding to `cloudflare/wrangler.app.toml`:

```toml
[[d1_databases]]
binding = "MUSIXQUARE_AUTH_DB"
database_name = "<the-created-database-name>"
database_id = "<the-real-database-id>"
```

No placeholder binding is committed because Wrangler would treat it as a
deployable production configuration. D1 contains random account IDs,
HMAC-pseudonymized Google subjects, account nicknames, three account-scoped
lifetime aggregate counters, digests of random session tokens, and the
account-owned translation contributions described below. The counters
record only sessions joined, listening seconds, and tracks played; they contain
no room code, media identity, title, event timestamp, or per-play history.
Google email, OAuth tokens, and raw browser session tokens are not stored.

New nickname writes accept at most 12 Unicode code points and reject every
Unicode whitespace character; the app and the event page drop spaces around the
name before they send it. A separate `nickname_key` is derived with NFKC,
fixed-locale lowercase, and NFC normalization, without variation selectors, emoji
tags, and joiners, so names that look the same share one key. Keys saved before
that rule are brought to it at the next nickname write; two accounts that already
look the same both keep their names. Its partial unique index is the
race-safe source of truth for global nickname ownership; the display nickname
keeps the user's submitted casing. Nicknames are display identities only and
must never replace `accountId` or a room member pseudonym as an authorization
key.

The tracked schema includes `nickname_key` and its partial unique index. Verify
that every named profile has a key and no key is duplicated before deployment.
There is currently no account-moderation flag or admin nickname directory;
adding either is a separate privacy and audit design.

Reusable PRO room codes use the generation-aware reverse index
`mxqr_account_pro_room_generations` exclusively. A fresh database receives that
table from `cloudflare/auth.schema.sql`. Verify its composite
`(account_id, room_code, room_generation)` primary key and account index before
enabling account-aware PRO traffic. Do not introduce a room-code-only reverse
index: every write, deletion lookup, and cleanup must identify one exact room
incarnation.

The baseline schema also contains the one-to-one account statistics table. Do
not expose `/api/auth/stats` when that table or its constraints do not match
`cloudflare/auth.schema.sql`. Historical migration SQL remains immutable audit
evidence; it is not part of a fresh launch deployment.

### Translation community tables

`/translate` stores submitted translation text, its exact English/Korean/target
baseline, the contributor's reason, server timestamps, review revisions and
votes in this existing database. No new database binding or secret is needed.
The three additive tables are `mxqr_translation_suggestions`,
`mxqr_translation_votes` and `mxqr_translation_reviews`.

Public lists show pending/approved suggestions and the account's current
nickname, or `Contributor` when no nickname is set. They never return the
internal account ID, email, session digest or vote-owner list. A rejected
suggestion is listed only for its signed-in author, marked Declined. Rejected and
withdrawn suggestions remain available to administrators until account deletion.
The reason field accepts up to 4,000 characters; translation fields retain the
shared 32,768-character limit. Account mutations require the existing session
cookie, exact expected account scope, same-origin request and account CSRF
header. Submission and vote/withdrawal admission use the existing atomic
service-control rate limiter and fail closed when it is unavailable. One account
may have 200 suggestions waiting for review; a further one is refused with
`SUGGESTION_LIMIT` until some are reviewed. A withdrawn suggestion still counts
for 24 hours after it was sent. The limit is part of the insert itself, so
parallel requests cannot pass it, and a retry of an accepted request still
returns its receipt.

The editor persists each draft revision before submitting. Retrying the same
saved revision under the same account, including after a reload or in another
tab, derives the same request ID. The existing `(account_id, request_id)` unique
key returns the original receipt if the response or local draft cleanup failed.
Edits, explicit source re-review, or a separately composed proposal receive a
new revision; identical wording alone is not a global duplicate constraint.
Unavailable, full or conflicted local storage blocks submission and retains the
visible wording for copying. Existing version-1 drafts remain readable; their
timestamp identifies the revision until edited. This adds no D1 migration,
binding, secret or extra server retention. The policy applies to the upgraded
editor; an older cached or rolled-back editor retains its former retry behavior.
See [client identity](../.workshop/translate/submission-request.ts) and
[Worker/SQLite regression](../src/core/__tests__/translation-community.test.ts).

For an existing database, Production Release applies
`cloudflare/auth.translation-community.migration.sql` before the new App Worker
and reads back its required columns, unique approval index, vote triggers and
cascade foreign keys. A fresh database receives the same objects from the
baseline. Both paths are idempotent and recorded as
`auth-translation-community-v1` in the D1 migration manifest. Recovery preserves
the additive tables: older compatible App code ignores them. Roll forward or
restore the provider database when schema/data recovery is required; do not
drop contributions as a routine Worker rollback.

One account has at most one vote on each suggestion. A suggestion whose baseline
no longer matches the deployed catalog, an applied one included, takes no new
vote: the request is refused with `SUGGESTION_CLOSED`. Its votes stay, and an
account can take its own back. Ordered by recommendations, the public list puts
such suggestions after those that can still be approved. Counter triggers also
remove its votes from other contributors' totals on account deletion. Foreign
keys cascade account deletion to the account's suggestions and votes, and then
to each deleted suggestion's review history. A deletion-in-progress fence blocks
new contributions; public lists exclude authors behind that fence.

Administrators use the existing protected `/api/admin/*` session and CSRF
contract. Their queue is ordered by recommendations, with newest first for ties.
Review uses the displayed revision. Approving an alternative atomically returns
the previous approval for that locale/key to pending, increments its revision
and records the supersession. Votes do not grant approval or publish copy.

Approval export contains only approvals whose exact baseline still matches the
deployed catalog. Already-applied text is omitted; any other stale approval
rejects the entire export with `STALE_APPROVED_SUGGESTIONS` so it must be reviewed
again. Removing a key from the catalog makes every suggestion for it stale,
approvals already applied included, so reject them after the release that
removes the key or the next export fails. The reviewed export is applied to
repository sources, checked in CI and released through the normal pipeline.
No API rewrites running translations.
An author may withdraw an approval before its text is applied. Removing an
account or suggestion does not revert translations already accepted into source
history; changing published wording requires a separate reviewed release.

## 2. Configure Google OpenID Connect

Create a Google OAuth 2.0 **Web application** client and register this exact
production redirect URI:

```text
https://musixquare.com/api/auth/google/callback
```

The Worker requests only `openid email`. It validates the authorization-code
PKCE verifier, encrypted state, nonce, Google JWKS signature, issuer, audience,
expiry, verified email claim, and subject before creating a session. Callback
parameters that the Worker does not use, such as the `hd` domain that Google
adds for a Workspace account, are ignored.

Configure the Google OAuth consent-screen branding with the production home
page and the public `https://musixquare.com/privacy` and
`https://musixquare.com/terms` links. The email claim is checked only to require
a Google-verified account; it is not stored or used as the account key. The
verified Google subject is HMAC-pseudonymized before it reaches D1.

## 3. Add Worker secrets

Set the OAuth/session values as App Worker secrets; never put them in `[vars]`
or Git:

```text
GOOGLE_OAUTH_CLIENT_ID
GOOGLE_OAUTH_CLIENT_SECRET
MXQR_AUTH_SESSION_PEPPER
MXQR_AUTH_SUBJECT_PEPPER
MXQR_OAUTH_STATE_SECRET
```

All three MUSIXQUARE secrets must be independent high-entropy values of at
least 32 characters. `MXQR_AUTH_SESSION_PEPPER` protects stored session-token
digests, so rotating it signs every browser out. `MXQR_AUTH_SUBJECT_PEPPER`
protects the stable Google-subject pseudonym and must not be rotated without a
purpose-built account migration or an intentional account reset. Keeping the
two purposes separate lets an incident-response session rotation avoid
orphaning existing accounts.

Account-aware standard rooms additionally require one shared, independent
secret on **both** the App Worker and Signaling Worker:

```text
MXQR_STANDARD_ROOM_ACCOUNT_ASSERTION_SECRET
```

Use the same high-entropy value (at least 32 characters) on both services. It
signs 60-second, audience-, room-, peer-, and role-bound assertions. The
Signaling Worker derives a room-generation pseudonym from the assertion and
never publishes the account identifier. If the secret is absent or mismatched,
login still works but standard-room participants intentionally remain
anonymous. Keep this secret independent from the corresponding PRO-room
assertion secret so a compromise in either service cannot mint identities for
the other trust boundary.

Standard-room admission gives the optional assertion request a two-second
budget so login cannot hold room entry open. After the Signaling Worker attaches
identity, each physical socket renews its independent 60-second fail-closed
lease every 30 seconds. Background renewal may use the account client's full
15-second request budget and retries transient failure after five seconds. A
same-account sibling update does not renew or postpone another socket's timer.
An authoritative anonymous response, explicit logout, or deletion proof still
clears the affected identity immediately; continued App/D1 failure cannot
extend the lease beyond Worker expiry.

Account-aware PRO rooms require a different shared secret on **only** the App
Worker and PRO Worker:

```text
MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET
```

Never reuse the ordinary-room value. PRO assertions are likewise short-lived
and bound to their public room code, immutable `roomGeneration`, and assertion
audience. The generation is required even when its value is `0`. The trusted
App facade injects the assertion into the exact room-incarnation request; the
PRO Worker rejects a missing or mismatched generation before binding the
verified account to the participant represented by that room-session cookie.
The PRO Durable Object also retains a short
account-deletion tombstone so an assertion minted immediately before deletion
cannot arrive late and recreate the purged member or authority record.

`MXQR_AUTH_REDIRECT_URI` is optional and defaults to the production URI above.
It exists for exact localhost/staging OAuth clients only; it must still end in
`/api/auth/google/callback` and must never contain a query or fragment.

## 4. Data lifecycle and account deletion

The OAuth flow cookie and consumed-state digest expire after about ten minutes.
Login opens in a popup in every context, an installed app included. Only when the
popup cannot open and no room is active does the account dialog continue in the
same tab; in a room it reports the failure and leaves the room as it is. That
same-context login keeps the exact return route in
`sessionStorage` for that same ten-minute window. Because an installed PWA may
be closed while Google owns its navigation context and later relaunch at the
manifest `/` start URL, the app also keeps one `localStorage` recovery hint
containing only `/0xxxxx`, a random attempt correlation ID, and its creation
time. That durable hint restores a path only: it is never account, room, or
same-tab takeover proof, and it contains no OAuth token, PRO PIN, claim, or
session secret. Setup consumes it once; explicit session leave, abandoned
anchor navigation, corruption, and expiry remove it. Only the live
`sessionStorage` marker that captured an already-active PRO presence may use
the existing same-context reclaim path. Since an active room no longer starts a
same-context login, new markers do not carry that permission. A pre-entry route
hint or relaunched PWA still receives the normal active-tab confirmation.

Each account session has a fixed maximum lifetime of 30 days from creation, and
one account retains at most 128 browser sessions; issuing another session
removes the least recently used excess sessions. Sign-out removes the current
session, sign-out-all removes every session for the account, and account
deletion removes the active account row and all of its account-session rows.

New logins issue a distinct `__Host-mxqr_account_...` cookie for each session.
Its signed creation time selects the newest scoped cookie regardless of header
order, even after that session's database row is revoked. A revoked newest
session returns anonymous instead of falling back to an older login. Existing
`__Host-mxqr_account` cookies remain valid; reads never automatically upgrade
them. The opaque session token and `statsScope` contracts are unchanged.

Cookie cleanup targets only names carried by the request, and login replaces
the predecessor sessions carried by its callback. Session cookies use an
absolute `Expires` at the original 30-day deadline; deletion proof keeps the
same cookie name and token with a ten-minute absolute expiry. Reads do not
refresh these deadlines, and delayed responses cannot extend them. More than
16 account-cookie entries or a Cookie header larger than 16 KiB fails closed.
An independently initiated OAuth callback may still complete after sign-out;
sign-out does not globally cancel pending login attempts.

This cookie transition needs no schema migration, new secret, forced sign-out,
or waiting period. Publishing it requires an App Worker release; unreleased branch commits
alone do not change production behavior.

An optional one-to-one statistics row keeps only the three nonnegative lifetime
aggregates described above. Missing rows read as zero. Statistics writes accept
bounded positive deltas from an authenticated same-origin client. Each
authenticated session response also carries a short opaque `statsScope`, and
the client echoes it in `X-MXQR-Account-Stats-Scope` on statistics GET and PATCH requests. The
value is a purpose-separated HMAC fence for that exact session—not an account
identifier or authorization credential—and is never stored in the statistics
table. A stale scope returns `409 ACCOUNT_STATS_SCOPE_MISMATCH` before reading
or writing counters, so activity and reads queued before a browser switches
accounts cannot be attributed to the new cookie session. GET requests without
the header remain compatible with older clients; PATCH still requires it.
The client counts listening time and tracks while this device plays, also while
its page is hidden. A hidden interval counts only when the device's own output
clock (the AudioContext, or the YouTube player's position) ran through it, so
time in which a phone stopped the sound or froze the page is left out. YouTube
reports its position late, so up to three seconds without a new position still
count.
Statistics are deliberately unsuitable for ranking, rewards, billing, or
authorization because they are user-facing approximate counters rather than
an event ledger.

Nickname PATCH and account DELETE additionally require
`X-MXQR-Account-Expected-Scope`, carrying the same opaque session scope captured
when the user began that confirmation. Missing, malformed or mismatched values
return `409 ACCOUNT_SESSION_CHANGED` before profile, deletion-fence or session
touch writes. Authentication and the same-origin CSRF requirement still apply;
the scope is only a target-session precondition. Normal session reads/touches
keep it stable. A new OAuth login changes it, even for the same account, and
requires the user to review the action again. This also covers a cookie change
that reaches the server before the client receives a sibling-tab notification.

The App Worker and current account client ship this required condition together.
Cached older clients must refresh before nickname changes or account deletion;
missing scopes are not accepted as a legacy bypass. These same-origin relative
API calls need no new cross-origin CORS permission. Login, reading the session,
statistics, and normal room startup retain their existing contracts.

Immediately before deletion, the same D1 transaction copies at most 128 session
digests into `mxqr_account_deleted_sessions` for at most ten minutes. Those rows
can mint only a separate Standard-room deletion assertion: they cannot
authenticate an account or mint an attachment assertion. This lets the deleting
browser and other signed-in devices revoke a remembered ordinary-room grant
without reusing live account authority. Sign-out and sign-out-all never create these
tombstones. The minute cron removes them in the last minute before they expire,
during service maintenance too. The six-hour cleanup removes expired flow and
session rows.

D1 Time Travel may retain provider-managed point-in-time recovery data for the
applicable Cloudflare backup window after a row is deleted. Public copy must
describe deletion from the active database and must not promise immediate
erasure from every recovery copy.

Before a signed-in account assertion can reach a PRO room, the App Worker writes
a conservative account-to-room-incarnation edge in
`mxqr_account_pro_room_generations`. Account deletion enumerates the distinct
`(roomCode, roomGeneration)` edges and wakes only that
exact Durable Object to remove the account member, delegated authority, owner
association, presence, and active room sessions. An old account edge can never
purge a later owner who received the same public code. Cleanup of an already
decommissioned incarnation is idempotent success; it must not be redirected to
the current generation.

Once a room incarnation has completed its full decommission protocol and the
admin registry records `decommissioned`, the App Worker removes only that exact
generation's account reverse edges. This happens immediately when an admin
request observes completion, through a recent-completion sweep on the minute
trigger when the room's own alarm completes without another admin request, and
through the six-hour full repair sweep over immutable generation history. Each
full sweep attempts at most 5,000 distinct incarnations in stable completion-time,
room-code and generation order. The admin D1 singleton
`mxqr_pro_room_retirement_cursor` advances with a revision compare-and-swap and
wraps at the end of history, so older failed cleanup and late reverse-edge writes
are revisited. A failed central entitlement or 40-incarnation Auth batch is logged
and reported as incomplete, while later batches/pages are still attempted. The
minute sweep continues to prioritize completions within the last 15 minutes and
does not move the full-sweep cursor. Apply the additive retirement-cursor migration
before deploying an App Worker that uses it. The
room's durable generation tombstone remains the authorization fence. Terminal
room history therefore cannot consume an account's live cleanup budget or
inflate a future account deletion forever.

After deletion preflight succeeds, the request atomically disables the account,
copies at most 128 session digests into the ten-minute deletion-only tombstone
table, and revokes all live sessions. It then attempts every linked room
incarnation, bounded by the 1,000-edge write limit, inline in batches. If every
purge and finalization step succeeds, the account row is removed and the request
returns `200 { ok:true }`.

A cleanup failure before the disable/session-revocation transaction returns
`503 ACCOUNT_DELETE_CLEANUP_UNAVAILABLE`, leaves the account active, and can be
retried by the user. A failure after that transaction returns
`202 { ok:true, pending:true }`; the account remains disabled and cannot log in,
attach, or create new authority while an immediate continuation and the
one-minute cron retry the exact remaining edges. An attempt that leaves work
behind logs `[Account deletion] jobs remain unfinished` with counts only:
`overdueAccounts` is the number of accounts that were disabled a day ago or
longer and are still queued. `[PRO account authority] purge stopped` names the
step at which a room purge stopped. A D1 error during these steps
does not prove which side of the transaction the account is on, so the request
reads the account back: it withdraws its `mxqr_account_deletions` job in one
statement only while the account is still active, and answers `202` when the
account is already disabled or gone. If D1 stays unreachable, the job remains
and the cron settles it after ten minutes by the same rule: it finishes a
disabled account and only withdraws the job of an active one, whose user was
told that the deletion failed. Each confirmed, idempotent room
purge deletes only its matching reverse edge. The account row is removed after
no edge remains. The aggregate statistics row follows the same boundary: it may
remain while a disabled account's durable PRO cleanup is pending, but it cannot
be read or updated after sessions are revoked and is removed by the final
account-row cascade. Statistics are never copied into the ten-minute
deletion-only session tombstone.

The reverse index is atomically capped at 1,000 distinct incarnations per
account; an existing edge may still refresh at that limit, but a new
account-to-incarnation edge is rejected. This bounds both inline and background
cleanup work.

A PRO room cookie, which lasts until 30 days after the last use of the room,
does not carry account authority for its full life.
Each physical room session instead holds a 120-second account-identity lease,
re-proved through the App Worker every 60 seconds. Renewal can extend only an
already-linked session for the same verified account and does not rewrite the
D1 account-to-room edge or advance a public room revision. The client also
reconciles on foreground/resume. When the lease expires, that one device is
downgraded to an anonymous `Peer N` without disconnecting it, changing playback,
or revoking the persistent account member, owner link, delegated grant, or other
verified devices. A signed-in tab can attach again after background expiry.
Logout detaches the current tab immediately; logout-all makes other tabs lose
account-derived authority within the bounded 120-second window even if they
receive no cross-tab event. A transient App/D1 failure cannot extend the lease
and therefore receives only the lease's remaining time as grace.

Each successful or idempotent purge writes a bounded, expiring tombstone in the
room before returning. New account assertions are rejected while that tombstone
is live. Its lifetime is deliberately longer than the assertion acceptance
window, closing the race where an already-minted request reaches a sleeping
room after the deletion purge.

Only after every linked room confirms cleanup does the App Worker remove the
disabled account and reverse-index rows. A later Google login
creates a new random account ID, so a stale room record cannot restore the old
grant. Account deletion does not delete media already shared into a
collaborative PRO playlist: that media remains governed by the room's playlist
references and retention policy. Ordinary-room account identity is held only by
the live room generation and its short signed lease, never by the account D1
reverse index. An ordinary-room delete frame is accepted only with the distinct
deletion-audience assertion bound to that room, physical peer, and role; neither
a current attachment nor a normal account assertion is deletion authority.

Deleting a PRO owner's account suspends the room and revokes its sessions,
delegated authority, PIN, and owner-recovery credential. The deleted owner's
credential cannot recover the room; an operator must complete an ownership
transfer to activate it for a new owner. From the Phase 2 app batch the
transfer link asks the new owner for no PIN and the room starts without an
entry password, which the new owner can turn on in room settings; one dialog
after the transfer says so
([report](design/phase2-navigation-ui-shells-2026-10-23.md#pro-소유권-이전-시-입장-암호-끄기)). Account deletion does not decommission
the room or delete its retained playlist data. Use the PRO room decommission
action when the room itself and its retained playlist data should be destroyed.

The Developer API authority fence follows the same rule: deletion suspends, a
transfer reactivates. It is one row per room incarnation in
`mxqr_developer_api_room_authority_fences` (Developer API D1). While the row is
`active`, the incarnation's keys are revoked and the D1 triggers refuse a new or
reactivated key. Only three functions write the row, and the resource-ownership
guard (registry RO-25) keeps that list exact:

- `revokeDeveloperApiKeysForAuthorityChange` (App Worker) is the one activator.
  Each caller passes a typed `AuthorityFenceWrite`:
  - the account-deletion purge (`purgeProRoomAccountAuthority`): reason
    `owner_account_deleted`, with a compare-and-swap on the digest it read before
    asking the room's Durable Object to purge (or on "no row"), so a stale purge
    cannot overwrite a newer transfer's fence and retries instead;
  - the ownership transfer, from the transfer request and from the minute cron
    when it adopts a prepared transfer: reason `ownership_transfer_pending`,
    without a compare-and-swap;
  - the admin legacy duplicate-owner detach: reason `ownership_transfer_pending`,
    without a compare-and-swap.
- `clearDeveloperApiAuthorityFence` (App Worker) is the one clearer. The
  transfer clears only its own digest after the room is verified active for the
  new owner, so a deletion fence written over it stays active.
- The PRO room decommission (`deleteDeveloperRoomData`) deletes the row with the
  incarnation's keys and audit rows, after writing the generation tombstone.

The room's Durable Object decides which writer may go first: an owner-deletion
purge cancels a pending or completed transfer record, and a new transfer claim
or PREPARE is refused until that removal's exact registry projection is
acknowledged. A transfer that later hands the ownerless room to a new owner
overwrites the deletion fence and then clears its own digest, which reopens key
issuance for the new owner. Whether transfer writes should also compare and swap
is an open owner decision (D5 of the server-owner design); until it is made they
write without one.

Revoking MUSIXQUARE in Google Security Settings stops future Google
authorization but does not delete the MUSIXQUARE account or immediately revoke
an already-issued MUSIXQUARE session. Users must use the MUSIXQUARE account
menu for account deletion.

## 5. Production verification and rollback

Before every account release, run the focused Worker tests and production
guards:

```text
npm test -- src/core/__tests__/account-auth.test.ts
npm run check:workers
npm run build:checked
```

Use the checked-in schema and configuration as the launch baseline:

1. Confirm the D1 schema exactly matches `cloudflare/auth.schema.sql` and the
   App binding is present.
2. Confirm the exact Google callback and consent-screen links.
3. Confirm App OAuth/session secrets, the shared App+signaling standard-room
   assertion secret, and the separate shared App+PRO assertion secret.
4. Confirm the retired PRO account projection flags are absent.
5. Deploy PRO first, signaling second, and App/static last for a cross-service
   account contract change.

For a reusable-code release, verify the canonical generation-aware auth schema
before the Worker release and use the broader dependency order in the PRO
operations ADR: PRO, remote-share, signaling, Developer API facade/API, then
App/static. Keep manual re-registration unused until every generation-aware
smoke passes. Once the
reuse cutover is marked `ready`, a concurrent administrator may create a later
generation at any moment, so the matched generation-aware Worker set and D1
schemas are a permanent rollback floor even before a generation-`1` row is
observed. The cutover row retains this fact in `ever_enabled` and the original
`floor_release_sha` even while a later release temporarily fences the current
status as `disabled`. A generation-blind App could purge or assert against the
wrong owner, so recovery must forward-fix or restore a matched provider
checkpoint rather than dropping the composite reverse index.

Verify that the session endpoint now reports `configured:true`, complete one
login and nickname update, then test logout, logout-all, 120-second PRO lease
expiry/reattach, account deletion, and scheduled expiry cleanup. Exercise one
account on several devices, persistent PRO delegation/offline revoke, ordinary
room-lifetime grants, account-wide kick, and every capability allow/deny path.
Account cookies are host-only, Secure, HttpOnly, SameSite=Lax opaque values. The
App Worker's PRO facade does not forward them as PRO cookies.

Before making login visible, also verify that the published Privacy Policy,
Terms, FAQ, and all locale dictionaries describe login as optional, distinguish
ordinary-room and PRO-room authority lifetimes, and explain that account
permissions are purged while already-shared room media follows the room
retention policy. Test deletion across both awake and sleeping PRO rooms,
including partial failure/retry and a late assertion rejected by the room
tombstone.

To disable login during an incident, remove or rotate the affected OAuth/session
secret and deploy a matched account-aware Worker set. Never roll below the
generation-aware account schema after members, grants, reverse edges, or
deletion tombstones have been written. Keep
`MUSIXQUARE_AUTH_DB` bound and retain its schema so scheduled expiry and account
cleanup continue. Removing one OAuth/session secret makes account routes report
`configured:false` without deleting room data. Do not delete D1, remove reverse
indexes/tombstones, rotate the subject pepper, or delete PRO Durable Object/R2
data as part of an application rollback.

Do not use projection `0` as a routine rollback: it expands PIN-admitted PRO
authority. Put PRO entry into maintenance and forward-fix when the current
least-privilege contract cannot be preserved safely.
