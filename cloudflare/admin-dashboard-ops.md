# MUSIXQUARE Admin Dashboard Ops

The `/admin` dashboard is served by `musixquare-app` and reads aggregate room
metrics plus the operator-managed PRO room registry from a shared D1 database.
The signaling Worker writes minute-level counters for successful session
transitions and rejected signaling traffic. The Remote Share Worker writes the
three upload-assertion rollout counters to the same aggregate table. The App
Worker owns operator/admin registry mutations and the bounded operator audit;
the PRO Worker writes activation, suspension, decommission, and generation
history projections for its room lifecycle.

The checked-in database identity, schema and binding consumers were last
reconciled with the current Worker sources on 2026-08-17. The event inventory
is the 42 events in the table below (`ADMIN_METRIC_EVENTS` in the App Worker).
App 8.10.0 added `guest_auth_rate_limited`, which the Operations view shows as
"Password lockouts" in its Signals panel. App 9.0.5 adds the three
`guest_host_unavailable_*` state details and `standard_room_expired`; the
Operations view does not show these four, and its Signals panel keeps the "Host
missing" total. App 9.0.14 adds `app_update_required`, which the Operations
view does not show either. App 9.0.845 adds `status_probe_room_opened` and
`status_probe_guest_joined`, which signaling records for the status checks'
own test rooms in place of `room_opened` and `guest_joined` (see
[Status page](#status-page)); the Operations view does not show them, and they
never reach the lifetime totals or the public /about count. The `pro_*` events
and `guest_reconnect_state_invalid` are not shown either. Read them from the
`summary` object of the `/api/admin/metrics` JSON (`last24`, `previous24`,
`last7`, `hourly`, `daily`, `daily30`) or from `mxqr_metric_buckets` rows in
D1.
That source review is not proof of the live D1 table set; use the read-only drift
query below before production schema maintenance.

## Data Model

Soro article visibility uses `mxqr_soro_article_visibility` as a canonical
per-slug override of the existing `soro-hidden-slugs.json` KV snapshot. A
`hidden=0` row is a durable explicit unhide; never delete it merely because
the article is public, since the older KV snapshot may still hide that slug.
Different article updates are independent D1 upserts. Public blog/article
and legacy-link reads apply the same overrides as the admin list. Missing
schema or unavailable D1 returns 503 instead of publishing an incomplete
visibility view. Ordinary room startup and TURN do not read this table.

The public blog shows the stored copy of the Soro feed
(`soro-rss-latest-good.xml`), refreshed every six hours and by visits. A feed
with fewer articles than the stored copy may be a partial answer, so it is
first refused (`backupStatus: 'skip-smaller'`) and counted in
`soro-rss-latest-good.meta.json`. The third answer in a row that lacks the same
articles, counted at least three hours apart, replaces the copy: a deleted
article leaves the blog 6 to 18 hours after its deletion. A feed without any
article is never stored. Hide an article to take it down at once.

The normal `all` and `app` release targets apply and verify
`cloudflare/admin-metrics.soro-article-visibility.migration.sql` before the App
Worker deployment. The declarative baseline includes the same table for a
new database. No KV rewrite or bulk data migration is required. The App-only
`soro-article-visibility-contract-version.txt` marker applies the existing
schema compatibility recovery rule: on the first cutover, both normal and
independent recovery preserve the candidate App and report forward repair
when it is live or its version cannot be proved. An unchanged captured App
baseline can still be restored. Other Workers retain their normal recovery,
and later releases with the same marker can roll back to a compatible App.
This prevents older code from ignoring new hides during failed-smoke recovery.
Recovery verifies the marker from the release Git SHA and requires the complete
immutable Worker checkpoint; missing source/checkpoint evidence fails closed.
The marker is source metadata, not a Static Assets file in the dist manifest.
The pre-App migration stage also checks its checked-out and committed values.
Never silently fall back on a missing table or drop overrides during recovery.

Public owner-transfer PREPARE retains its durable intent before calling the
PRO Worker. New request IDs now require a matching unexpired `issued` ledger
row for the signed-in target, room incarnation and claim generation. The App
only parses a bounded, untrusted claim selector; signature verification and
authorization remain exclusively in the PRO Worker.

`mxqr_pro_room_owner_transfer_intent_admissions` permits at most 10 distinct
request IDs per issued claim, atomically in D1. This is a separate durable
allocation limit, not the existing PRO per-room/IP limit of 10 attempts/hour.
The same request ID consumes no additional admission, including retry after
an interrupted intent write. Existing exact saga retries preserve their prior
state rules even after issuance expiry; terminal expired/superseded/deleted
target sagas are not reopened. `RATE_LIMITED` (429) reports exhausted new-ID
capacity; an invalid or unissued selector returns `OWNER_TRANSFER_CLAIM_INVALID`
(401). A selector that names an open issuance exactly, but is sent by another
account than its target, returns `OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH` (409),
so the App can offer the account chooser instead of calling the link used. A new operator-issued claim provides a new allocation budget. Normal
same-operation retries keep their original request ID.

Malformed, invalid, rate-denied and other public PREPARE failures retain only
the first fixed `(room, generation, action, result)` audit row. The insert is
atomic and the result strings are server-defined. Successful operations,
commits and admin claim issuance retain their existing audit records. This
prevents invalid public traffic from replacing unbounded saga allocation with
unbounded failure-audit allocation.

The normal `all`/`app` workflow applies the existing saga prerequisite and
`cloudflare/admin-metrics.owner-transfer-intent-admission.migration.sql` before
App deployment. The additive table contains no bearer material. Keep it during
recovery: old code can ignore it, but rolling back the App reintroduces the
allocation weakness. The current App exposes a new claim only after recording
its issuance. A pre-rollout or directly issued internal claim without a ledger
and without an existing saga needs a replacement link; normal App links live
at most 10 minutes, while the lower-level claim format allows 15 minutes.

Ordinary room codes, peer IDs, IP addresses, raw Access identities, and user
agents are not stored. The PRO registry necessarily stores its explicitly
registered `0xxxxx` room codes, current immutable `room_generation`, and
operator labels. A six-digit room code is a reusable public address; the
authorization identity is `(room_code, room_generation)`. Existing rooms are
generation `0`. `mxqr_pro_room_generation_history` keeps one immutable
decommission-completion row per deleted incarnation so an administrator can
verify a completed deletion before manually advancing the public address.
`mxqr_pro_room_generation_allocations` is a separate immutable ledger for
every allocated incarnation, including the current active or in-progress one;
losing or corrupting a mutable registry pointer must never make generation `0`
available again.

An operator label is mutable display metadata, not part of room authority. Edit
it from the expanded room card only after the dashboard has loaded the current
immutable `room_generation`. The write compares both the room code and
generation, rejects provisioning or terminal incarnations, and records only the
pseudonymous actor, action/result, code, generation, and timestamp in the audit
table. Old and new label text are deliberately excluded from audit records.
Changing a label never changes ownership, activation, credentials, Durable
Object identity, or storage paths. Registering a number that already has a room
does not change its label either: the dashboard says so and keeps the typed
values.

The audit stores a session-scoped HMAC actor pseudonym, action/result, PRO room
code, immutable room generation, and timestamp only. It must never store a PIN,
activation or owner-recovery claim, bearer URL, admin cookie, account
identifier, or Access token.

Events:

| Event                                         | Meaning                                                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `room_opened`                                 | A host created a fresh room.                                                                                                          |
| `host_reconnected`                            | A host reclaimed or refreshed an existing room.                                                                                       |
| `guest_joined`                                | A guest successfully joined.                                                                                                          |
| `guest_host_unavailable`                      | A new guest connection was rejected at admission because no admitted host socket was available; this does not identify why.           |
| `guest_host_unavailable_reclaim_grace`        | The host-missing attempt arrived while the room retained its host secret and its host-reclaim deadline was still in the future.       |
| `guest_host_unavailable_host_auth_pending`    | No reclaim grace remained, but a live host socket was still within its authentication deadline; it need not be the room's owner.      |
| `guest_host_unavailable_no_active_host`       | Neither of the above states applied. An unused code, an expired room and other missing-host states are not distinguished.             |
| `standard_room_expired`                       | The existing host-reclaim deadline elapsed without a host and the room epoch reset completed. Counts epochs, not guests or people.    |
| `guest_auth_pending`                          | A password-protected guest reached the password prompt.                                                                               |
| `guest_auth_failed`                           | A guest submitted a missing or invalid room password.                                                                                 |
| `guest_auth_timeout`                          | A guest password prompt timed out.                                                                                                    |
| `guest_auth_rate_limited`                     | A guest was refused before the PIN check: its own address block hit 20 wrong PINs in 10 minutes.                                      |
| `guest_reconnect_denied`                      | A same-identity reconnect used the wrong or missing reconnect secret.                                                                 |
| `guest_reconnect_state_invalid`               | A guest entry was refused because the stored reconnect data of the room could not be read.                                            |
| `guest_room_full`                             | A new guest was rejected because the room reached its active-guest limit.                                                             |
| `guest_pending_capacity`                      | A connection was rejected because every bounded pending slot was already authenticating.                                              |
| `guest_identity_capacity`                     | A new identity was rejected because the reconnect-binding limit was reached.                                                          |
| `remote_share_upload_assertion_verified`      | A new Remote Share reservation was issued with a valid signaling-issued current-host assertion; exact v3 replay does not count again. |
| `remote_share_upload_assertion_rejected`      | A required or presented assertion was missing or invalid; writes are capped at 10 per IP-derived limiter key per normal rate window.  |
| `ws_message_oversized`                        | A WebSocket frame or validated signaling payload exceeded its size limit.                                                             |
| `ws_message_rate_limited`                     | A guest exceeded the per-connection signaling message rate.                                                                           |
| `app_update_required`                         | A host or guest entry was refused before admission because its App build was below the effective App build floor.                     |
| `status_probe_room_opened`                    | A status check opened its own test room on a claimed code. Admin-only: never in Rooms opened, the lifetime totals or /about.          |
| `status_probe_guest_joined`                   | The status check's test guest joined that test room. Admin-only: never in Guest joins or the lifetime totals.                         |
| `pro_member_joined`                           | A PRO room connection was admitted. Reconnecting or returning counts again, so this is not a number of people.                        |
| `pro_room_full`                               | Signaling refused a connection because the room had its maximum of connections. An entry the PRO room itself refuses is not here.     |
| `pro_room_state_unavailable`                  | A PRO connection was refused because the stored room state could not be read.                                                         |
| `pro_presence_state_unavailable`              | A PRO connection was refused because its presence could not be checked.                                                               |
| `pro_ticket_stale_presence`                   | A PRO connection ticket named a presence that is no longer current.                                                                   |
| `pro_ticket_stale_sequence`                   | A PRO connection ticket was older than the last one the same participant used.                                                        |
| `pro_ticket_replayed`                         | A PRO connection ticket was presented a second time.                                                                                  |
| `pro_ticket_state_unavailable`                | A PRO connection was refused because the used tickets could not be read or written.                                                   |
| `pro_realtime_authority_denied`               | The PRO room answered a permission check with a status other than 200, such as a 403 refusal.                                         |
| `pro_realtime_authority_failed`               | A permission check failed before its time limit, or its answer could not be read.                                                     |
| `pro_realtime_authority_invalid_response`     | The PRO room answered a permission check with 200, but the answer did not match the question.                                         |
| `pro_realtime_authority_timeout`              | A permission check got no answer within its time limit.                                                                               |
| `pro_realtime_authority_unavailable`          | Signaling had no way to ask the PRO room, for example without its binding.                                                            |
| `pro_realtime_oversized`                      | A PRO connection was closed because a frame exceeded its size limit.                                                                  |
| `pro_realtime_rate_limited`                   | A PRO connection was closed because it exceeded its message rate or had too many messages waiting.                                    |
| `pro_realtime_maintenance_closed`             | A PRO connection was closed for maintenance. The only counter that also counts while maintenance is on.                               |
| `pro_realtime_maintenance_closed_stale`       | The part of that total closed on the last known maintenance state after its newest refresh failed.                                    |
| `pro_realtime_maintenance_closed_unavailable` | The part of that total closed without a usable maintenance state.                                                                     |

Metric writes are deferred with the Worker execution context, so D1 latency is
not part of the room admission path. They are operational counters rather than
an authentication or billing source of truth.

`remote_share_upload_assertion_legacy` is retired. Since 2026-10-26 Remote
Share has no assertion-free reservation path and no longer writes it, and the
event is no longer in the current inventory, so the dashboard summary ignores
its older rows while the raw retention data remains available for audit.

`guest_reconnect_conflict` is retired as well. Its only case, a connected guest
without a stored reconnect secret, ended with the beta compatibility paths on
2026-08-02, so signaling no longer writes it and the dashboard summary ignores
its older rows.

Each new `guest_host_unavailable` increment and exactly one of its three state
details share one atomic D1 upsert. Reclaim grace takes precedence over pending
host authentication. These details describe the state at the rejected attempt,
not a confirmed network failure or an intentional room exit. They start only
with the deploying version; historical totals have no inferred breakdown.
Only the admission check counts. A guest that passed admission and is still
authenticating (its reconnect secret, and the room password when one is set) is
also rejected with `HOST_AWAY` if the host leaves before that finishes,
but that rejection adds to neither the total nor a detail.
The existing room lifecycle records `standard_room_expired` only after its
durable epoch reset succeeds, so another cleanup pass does not count it again.
The metric itself remains best effort and can be lost on a metrics write failure.
No room, peer, account, IP, PIN or secret is attached to any of these counters,
and the existing metric table, retention and background write path are reused.

The three Remote Share assertion counters are likewise aggregate-only. They
carry no room, peer, actor, request, token, body digest, object, capability, or
IP dimensions. Production permanently requires assertions; the owner-approved
cutover record and regression response are documented in
[`remote-share-ops.md`](remote-share-ops.md).

`room_opened` also advances the aggregate-only
`mxqr_lifetime_metric_totals` row. Unlike the minute buckets, this counter is
not subject to operational retention. Its trigger watches only the fresh
standard-room event, so PRO activity and `host_reconnected` never contribute.
The App Worker injects a cached daily snapshot into `/about` as the validated
`data-mxqr-rooms-opened` attribute on the document element; the browser makes
no additional metrics request.

The administrator's cumulative chart uses the same event definitions. The
additive `mxqr_lifetime_metric_days` table stores UTC-day aggregate increments
for `room_opened` and `guest_joined`, while `mxqr_lifetime_metric_totals` keeps
their monotonic totals. The initial backfill is complete from the first
analytics event on 2026-06-18 because the migration is applied before that
history leaves the 90-day bucket window. A “guest join” is a successful
Standard-room connection event, not a unique person; reconnecting or returning
can contribute another event. Neither table stores a room code, account,
visitor, request, or network identifier.

The account cards read the Auth D1 binding but expose aggregate counts only.
“Active accounts” excludes disabled deletion jobs, “Nickname complete” requires
both the completed-profile flag and a retained nickname, and “Inactive 30+
days” means no sign-in or authenticated session activity inside the window.
Hourly session touches monotonically advance the account's durable
`updated_at`, so later session-retention cleanup cannot make a recently active
account appear inactive.

## First-Frame-Only Host Authentication

As of 2026-07-22, standard-room hosts authenticate only by sending their random
ownership secret in the first WebSocket frame. The `?secret=` query no longer
grants host ownership, and signaling no longer emits `host_legacy_url_auth`.
The `host-auth` first frame, its timeout, and the rule that a candidate cannot
replace the live host before successful authentication remain permanent.

This removal used an explicit owner-approved **prelaunch exception** to the
previous 30-day rollout and seven-consecutive-zero-days gates. At the decision
time:

- production D1 contained two legacy-auth events dated 2026-07-18 through
  2026-07-19 and no newer legacy-auth event;
- the beta cohort was very small, had not been promoted publicly, and every
  known user was contactable and recoverable by refreshing to the current app;
- the owner accepted that a cached pre-first-frame client could require that
  recovery after the signaling cutover; and
- first-frame host creation and reconnect remained required live-smoke gates
  for the production deployment.

The historical D1 metric buckets are harmless operational history, not
credentials or authentication state. They require no deletion or migration.
Because `host_legacy_url_auth` is no longer in the current event inventory, the
dashboard summary ignores those rows while the raw retention data remains
available for audit.

## App Build Floor

App 9.0.14 adds an App build floor (forced update; resource record RO-50 in
`docs/design/resource-ownership-registry.md`). The global service-control
object holds the stored floor with its revision and history, plus a live-App
report that the App Worker's minute cron writes from its own
`/service-worker.js`. The Signaling and PRO Workers refuse new room entries
whose App build is below the effective floor, the lower of the stored floor
and a report at most five minutes old (0 otherwise). Open sessions continue.

The Maintenance view's "App build floor" panel shows the stored and enforced
floor, the revision and update time, the build this App serves, the reported
build with its age, and the change history with each reason. Its only control
lowers the floor, including to 0 (off), after one confirmation that names the
current and the new build; the server refuses a raise from the dashboard. Raises go through GitHub Actions (the release workflow or the floor
workflow, see the [hotfix procedure](../docs/hotfix-procedure.md#app-build-floor)),
which share the release concurrency group. The panel and its
`/api/admin/app-build-floor` route stay available during maintenance.

The public `GET /api/app-build-floor` answers the same state uncached for
scripts and audits; `GET /api/app-build-floor/effective` is the App's own read
at start and on return to the foreground, edge-cached for 30 seconds and never
above the build the answering App serves.

The App Worker reads the build it serves from its own `/service-worker.js` once
per isolate, and requests share a read that is still running. A request that
finds that read rejected because the request that started it ended (a page
that dropped its floor read, or a client that disconnected) logs the warning
`served_app_build_shared_read_rejected`, which carries only `event`, and reads
again itself.

## Status page

App 9.0.845 adds the public page `musixquare.com/status` (resource record RO-57
in `docs/design/resource-ownership-registry.md`; its timing values live in
`cloudflare/status-contract.ts`). It has four rows, each checked every 15
minutes:

- Website and app (`website`) and Device connections (`connection`): the
  GitHub Actions workflow `.github/workflows/status-monitor.yml` runs at :07,
  :22, :37 and :52 UTC. From App 9.0.846 the App Worker starts it at those
  minutes (see "Starting the browser checks" below); the workflow's own
  schedule at the same minutes only backs that up, and a person can still
  start it by hand. A fresh Chromium context opens the home page; then a host
  context makes a room, a guest context joins it, and each sends a chat
  message. The job reports both results to `POST /api/ops/status-report`.
- Creating and joining rooms (`rooms`) and PRO rooms (`pro`): the App Worker's
  third cron trigger, `0,15,30,45 * * * *`, runs a test host and a test guest
  through the internal signaling HTTP bridge, and reads, without changing
  anything, the bootstrap of the built-in PRO canary room `000000`.

Starting the browser checks: GitHub delivers this repository's schedule events
hours late (111 scheduled runs over 7 days came 8 to 10.5 hours late; before
2026-08-27 the lag was 29 to 46 minutes), while the App Worker's crons run on
time. So in each of the four minutes the App's minute cron (`* * * * *`) sends
one `POST` to
`https://api.github.com/repos/hiefny/MUSIXQUARE/actions/workflows/status-monitor.yml/dispatches`
with the body `{"ref":"main"}` and the Worker secret
`MXQR_STATUS_MONITOR_DISPATCH_TOKEN` (`cloudflare/status-dispatch.ts`; the
token is described in the
[configuration reference](../docs/configuration-reference.md#mxqr_status_monitor_dispatch_token)).
The run starts within seconds and its token carries the event
`workflow_dispatch`, which the two routes accept from `main`. The request is
bounded by 15 seconds (`STATUS_DISPATCH_TIMEOUT_MS`), follows no redirect and
is never repeated within a minute: the next check minute is the retry. It
also goes out during maintenance, because the job reads maintenance itself
and records maintenance marks. A late scheduled run is one more real check of
the slot it starts in, where the newest check wins, and the workflow's
concurrency group runs one monitor at a time, so late runs do no harm.

A dispatch that did not start a run logs one warning,
`{ diagnostic: 'status_dispatch', outcome, httpStatus }`, without the token,
a header or a body:

- `unconfigured`: the secret is not set or not one printable token. No request
  is sent, and each isolate logs this once.
- `unauthorized` (401): the token is wrong, expired or revoked.
- `forbidden` (403): the token lacks Actions: Read and write on this
  repository.
- `not_found` (404): the token has no access to `hiefny/MUSIXQUARE`, or the
  workflow file was renamed or removed.
- `unprocessable` (422): the workflow is disabled (in the GitHub UI, or by
  GitHub after 60 days without repository activity), it lost its
  `workflow_dispatch` trigger, or `main` is missing.
- `rate_limited` (429, or 403 with `x-ratelimit-remaining: 0` or a
  `retry-after` header): wait. Four requests an hour are far inside GitHub's
  limits, so look for another client of the same token.
- `failed`: a 5xx, no answer, or none within 15 seconds: trouble at GitHub or
  on the way there. The next check minute tries again.
- `unexpected`: any other answer, a redirect included; its `httpStatus` tells
  which.

Results go to `mxqr_status_checks` in this database, one row per component and
slot: `o` passed, `p` failed or `m` recorded during maintenance, with a short
reason code, the check time, the source (`cron` or `browser`) and, for a
browser report, its GitHub run id. A slot without a row reads as no check and
is never stored. When two checks report the same slot, the newest check time
wins. Every cron run deletes rows older than 48 hours. The table holds no room
code, account, IP or other user identifier.

`GET /api/status` builds the page's JSON from the last 48 hours of rows, the
maintenance state and the status note. It is edge-cached for 30 seconds when
the results, the maintenance state and the note were all read, and for 10
seconds (`STATUS_EDGE_CACHE_DEGRADED_TTL_S`) when one of those reads failed, so
a struggling database or note object is not asked again by every visitor. A
row shows Problem after two failed checks in a row (missed slots and
maintenance marks are skipped) and Not checked once its newest passed or failed
check is more than 30 minutes old. If the D1 read fails, or has not answered
within 5 seconds (`STATUS_API_READ_TIMEOUT_MS`), every row reads
`results_unavailable` and the answer is cached for those 10 seconds only: the
page says that status is unavailable and still shows the note. The maintenance
and note reads are bounded by the service-control read timeout, so
`/api/status` answers well before the page's own 15-second fetch timeout.

While maintenance is on, the checks open no room and record `m` for every row.
A control-plane outage is not maintenance: the checks run and record what
users see. After maintenance ends, rows read Not checked until their next real
check.

Test rooms stay out of the room count. Before its test host connects, a check
claims the room code on the signaling room object
(`POST /internal/status-probe/v1/claim`, which only the Durable Object binding
reaches; the browser job asks through `POST /api/ops/status-claim`). Signaling
then records `status_probe_room_opened` and `status_probe_guest_joined` instead
of `room_opened` and `guest_joined`. A claim is refused while the room is in
use: the cron then tries another code, and the browser job records no
`connection` result for that run.

`/status` and its page assets, `GET /api/status`, `POST /api/ops/status-report`
and `POST /api/ops/status-claim` are outside Access. The page, its assets,
`/api/status` and the report route keep answering during maintenance; the claim
route answers 503 then. The two `/api/ops/` routes take only a GitHub Actions
OIDC token for audience `https://musixquare.com/api/ops/status-report` or
`https://musixquare.com/api/ops/status-claim`, repository `hiefny/MUSIXQUARE`,
workflow `status-monitor.yml` on `refs/heads/main`, event `schedule` or
`workflow_dispatch`, a GitHub-hosted runner and no `environment` claim. Each
accepts 60 requests per 10 minutes. The workflow uses no GitHub environment
and no repository secret, and the two routes need no Worker secret; only the
App's dispatch uses one (above). The App keeps GitHub's key set
per isolate and downloads it at most once a minute. A download whose request
ended before it finished (a client that disconnected) is dropped by the next
request, which logs the warning `github_oidc_jwks_shared_fetch_rejected`
(carrying only `event`); until the next download is allowed, a token whose key
is not cached gets 503 `OIDC_JWKS_UNAVAILABLE`, which the monitor treats as
unavailable. The App build floor's ops route uses the same verifier.

The Maintenance view's "Status page note" panel publishes one message of up to
280 characters, written in English, with an optional expiry; Remove clears it.
The note is stored in its own service-control object,
`musixquare-global-status-note-v1`, separate from the in-room announcement.
Its route, `/api/admin/status-note`, inherits Access like the rest of
`/api/admin`, and the panel keeps working during maintenance.

Troubleshooting:

- `rooms` or `pro` reads Not checked: the App cron did not record a result.
  Check the App Worker's cron triggers and logs. App code older than 9.0.845
  ignores the status cron, so after an App rollback these rows stay Not
  checked.
- `website` or `connection` reads Not checked: no monitor run reported in the
  last 30 minutes. First read the App Worker's logs for `status_dispatch`
  warnings (above): the App starts the runs, and after an App rollback below
  9.0.846 only the GitHub schedule does, which can start a run hours late or
  drop it, and which GitHub disables after 60 days without repository
  activity. Then read the latest Status monitor run. A run succeeds after a
  delivered report (failed checks included), when production has no
  `/api/status` yet, and when the report still could not be delivered after
  its retries because of a 429, a 5xx or no answer: that run shows a warning,
  and `website` and `connection` age to Not checked. A run also succeeds with
  a warning, having opened nothing, when GitHub's OIDC token service gave no
  token at its start (a 429, a 5xx or no answer). A run fails when the report
  or claim route answers 401 or 403 (it refused the job's identity) or any
  other 4xx outside the route's contract (a contract mismatch), when the job
  has no OIDC permission or the token service refuses it with a 4xx, or when
  the script crashes. It also fails, once per outage, when `/api/status` gave
  no answer or a server error twice, 30 seconds apart ("Production is not
  answering"): then check the App Worker itself, since `/status` is down too.
  The later runs of the same outage succeed with a warning. The App Worker
  starts the runs, so this failure can come hours after the outage began.
- The run log shows `skipped (app_build_mismatch)` for `website` or
  `connection`: production served another App build than the monitor's
  checkout of main (the log names both builds), between merging an App train
  and releasing it, or after an App rollback. The checks follow main's App and
  may expect what the served build lacks, so a failed check is reported as
  skipped and its row reads Not checked until production serves main's build
  again. A passed check is still recorded.
- The claim answers 424 `STATUS_PROBE_UNSUPPORTED`, or the cron logs
  `status_probe_unsupported`: signaling runs a build without the claim route,
  for example after a signaling rollback. The checks then open no room, and
  `rooms` and `connection` read Not checked until signaling is current again.
- To stop the browser checks, disable `status-monitor.yml` in the GitHub UI.
  GitHub then runs no schedule and refuses the App's dispatches, each of which
  logs `unprocessable` (422), four an hour, until the workflow is enabled
  again. To stop those requests too, delete the Worker secret as the
  [hotfix procedure](../docs/hotfix-procedure.md#worker-secret-changes)
  describes; that has release consequences, so prefer disabling the workflow
  for a pause.

## Cloudflare Setup

The production D1 database is already created:

- Name: `musixquare-admin-metrics`
- Region: APAC
- Binding: `MUSIXQUARE_ADMIN_DB`
- Database ID: `d6cc9ceb-f0b6-40e4-99aa-8f28bec412ed`

If the database ever needs to be recreated:

```powershell
npm run wrangler -- d1 create musixquare-admin-metrics
```

Copy the returned `database_id`, then update the active `[[d1_databases]]`
blocks in all four files:

- `cloudflare/wrangler.app.toml`
- `cloudflare/wrangler.signaling.toml`
- `cloudflare/wrangler.pro-room.toml`
- `cloudflare/wrangler.remote-share.toml`

Apply or re-apply the schema:

```powershell
npm run wrangler -- d1 execute musixquare-admin-metrics --remote --file cloudflare/admin-metrics.schema.sql
```

The private-beta generation migration is complete and is not a routine or
replayable production path. Its checked-in SQL remains immutable audit history;
do not execute it against launch production. If the live database loses any
generation allocation, history, registry-pointer, or cutover object, restore a
matched D1 Time Travel/provider checkpoint and repair forward.

Launch production must retain `ever_enabled=1` and a valid immutable
`floor_release_sha` on the `mxqr_pro_room_generation_cutover` singleton. The
release workflow deliberately refuses a full rollout when that floor is missing
or is not an ancestor of the candidate. Do not recreate it by replaying the old
room ceremony, delete a tombstone, or decrement a generation to recover from an
operator error.

Set or rotate the admin secrets on the app Worker:

```powershell
npm run wrangler -- secret put MXQR_ADMIN_PASSWORD --config cloudflare/wrangler.app.toml
npm run wrangler -- secret put MXQR_ADMIN_SESSION_SECRET --config cloudflare/wrangler.app.toml
```

`MXQR_ADMIN_PASSWORD` must be a randomly generated value whose UTF-8 encoding is
between 16 and 256 bytes. A missing, shorter, or longer value leaves the admin
login fail-closed as `ADMIN_NOT_CONFIGURED`; do not use a human phrase merely to
satisfy the byte floor. `MXQR_ADMIN_SESSION_SECRET` must be a separate randomly
generated string of at least 32 characters. It signs the domain-separated,
exactly 12-hour HttpOnly admin session cookie.

A new `MXQR_ADMIN_PASSWORD` does not end admin sessions that were already
issued, and signing out only clears the cookie of that browser: a session stays
valid until its 12 hours are over. After a suspected leak, change
`MXQR_ADMIN_SESSION_SECRET` as well; that ends every admin session at once.
When a session ends by itself, an unsaved announcement or status page note
stays in that open page through the next login; Logout discards it.

Both values are consumed exactly as stored: leading and trailing whitespace is
part of the password or signing secret. When entering them through a shell or
secret prompt, avoid accidental spaces/newlines and never add quotes unless the
secret-management command explicitly documents that quoting syntax.

The domain-separated session format intentionally rejects cookies issued by
older App Worker revisions. After a release that changes this contract, verify
that the existing cookie is rejected and sign in again through Cloudflare
Access plus the MUSIXQUARE password.

After the schema and D1 bindings are committed, push the reviewed commit to
`main` and run the `Production Release` workflow with target `all`. The workflow
first proves the immutable `floor_release_sha` is an ancestor of the candidate,
then temporarily sets the cutover to `disabled`. It deploys PRO, remote-share,
signaling, both Developer API Workers, and App in dependency order, reuses the
validated Static Assets artifact, runs live smokes, and verifies final
deployment ownership.
Only after every gate succeeds does it restore `ready` with the exact reviewed
40-character release SHA. A failed release leaves the status disabled without
clearing `ever_enabled` or the permanent floor; a later successful full release
may restore readiness after repeating the same floor and ownership checks.
Do not hand-edit it merely to unblock an operator action. Do not deploy the
Wrangler configs directly or use the local `deploy:*` primitives for routine
releases; the exceptional operator path is documented in
`docs/hotfix-procedure.md`.

## Developer API key lifetimes

The Developer API form of an expanded PRO room issues a key for 30, 90 (the
default), 180 or 365 days, and the operator CLI below takes any whole number of
days from 1 to 365. The App accepts that range in every room.

From App 9.0.846 the form of room `000001`, the Developer API smoke room, also
offers **No expiry**, and the App accepts it in that room only. The release
workflow's `Smoke Developer API Worker` step (targets `all` and
`developer-api`) authenticates to `000001` with the `production` environment
secret `MXQR_DEVELOPER_API_SMOKE_KEY`. An ordinary key there runs out within a
year, and an `all` release would then fail at that smoke after five Workers
have deployed. The Developer API schema still requires an expiry later than the
creation time, and every key check refuses an expiry that has passed, so No
expiry is a 36,525-day (100-year) lifetime sent in the same `days` field. A key
issued in 2026 expires in 2126, and the key list shows No expiry instead of
that date. The App refuses No expiry in any other room, and any other lifetime
over 365 days, with `INVALID_REQUEST`; the CLI keeps its 1 to 365 day range. A
No expiry key is revoked like any other and counts toward the room's three
active keys.

After the App 9.0.846 release, the owner replaces the smoke key once:

1. In `/admin`, expand room `000001`. Name the key (for example
   `Release smoke`), choose **Playback, playlist & upload**, which holds every
   scope the smoke uses, and **No expiry**, then select **Issue API key**. If
   the room already has three active keys, revoke an unused one first. Copy the
   key: it is shown once.
2. In the repository settings, under Environments, `production`, replace the
   secret `MXQR_DEVELOPER_API_SMOKE_KEY` with that key. This changes no Worker
   and needs no release; do it between releases, and never put the key in a
   shell argument, a file or a log.
3. Revoke the previous smoke key in the same panel. The next `all` or
   `developer-api` release proves the new key; if its smoke answers HTTP 401,
   issue another No expiry key and replace the secret again.

## Developer API operator CLI

`npm run developer-api:key -- issue --room 000001 --label "Automation" --days 30`
uses the same App administrator issuance endpoint as the dashboard. Existing
`--room`, `--label`, `--days` and `--scopes` options remain available. Supply
`CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`, together with either
`MXQR_ADMIN_PASSWORD` or `MXQR_ADMIN_SESSION_COOKIE`, through the environment.
The session variable accepts the admin token or its `__Host-mxqr_admin=` cookie.
Do not put these secrets into command arguments or saved output.

Issuance no longer reads a local `MXQR_DEVELOPER_API_KEY_PEPPER` or inserts a
credential directly into D1. It captures the current room generation from the
admin key-list response and sends it with a new request ID. The App verifies the
canonical room owner authority epoch before issuing, so keys issued after an
ownership transition bind to the current owner. A generation/authority change
during issuance fails instead of issuing against a different room incarnation.

One lost network/timeout result is retried within the invocation with the same
request ID, generation and parameters. An HTTP error or invalid confirmation is
not automatically retried. The CLI verifies the no-store response, key identity,
generation, scope set and lifetime before printing the full key once. If both
transport attempts fail, inspect the Admin key list before starting a new issue
operation; an unobserved successful issuance may already occupy an active slot.

`list` and `revoke` retain their existing explicit Wrangler/D1 operator path and
do not require or reveal the key secret. `revoke` leaves the same `key.revoke`
audit row as the dashboard, with `operator:cli` as its actor. The shared CLI HTTP
adapter also serves the campaign CLI; its Access/admin authentication is
unchanged, with explicit no-store requests and bounded JSON response bytes and
read time.

## Manual Re-registration of a Decommissioned Code

There is no automatic room-code recycling. Before an administrator selects
**Register** for a previously deleted code:

1. Read the registry and require `status='decommissioned'` for its current
   generation. A `decommissioning` or unknown state is a hard stop.
2. Read the cutover singleton and require `status='ready'` with the exact SHA of
   the generation-aware production release. A missing/malformed row or a SHA
   mismatch is a hard stop.
3. Confirm the generation-history and allocation-ledger rows both exist for
   that exact pair and the history records the same completed deletion. Do not
   infer completion from elapsed wall-clock time.
4. Inspect the old generation's PRO/signaling/limiter state, Developer API keys
   and tombstone, and R2 prefix directly in the relevant Cloudflare provider
   views after the presigned-URL fence and one-hour continuous-empty window.
   Launch runtime exposes no combined deletion-evidence endpoint. The terminal
   registry status is necessary but not a substitute for provider evidence; if
   any store cannot be inspected, stop rather than deleting a tombstone to force
   registration.
5. Register through the Access-protected dashboard. The D1 transaction inserts
   the next immutable allocation and increments `room_generation` exactly once
   before provisioning the distinct Durable Object. Retry a failed
   provisioning row; do not submit another allocation.
6. Verify public bootstrap exposes only the new generation, an old browser
   session/claim/ticket/API key is rejected, and a new activation link works.

The registry capacity limit counts rows whose status is not
`decommissioned`; completed generations live in the separate history table and
do not consume one of the 1,000 active/in-progress slots. Registration uses a
single conditional D1 write so concurrent operators cannot both bypass the
limit or allocate two generations.

The dashboard remains at:

```text
https://musixquare.com/admin
```

## Notes

- Before the D1 binding is configured, `/admin` still loads but metrics return
  `ADMIN_DB_NOT_CONFIGURED` and PRO room management returns
  `PRO_ROOM_ADMIN_NOT_CONFIGURED`.
- Before the schema is applied, metrics return `ADMIN_METRICS_SCHEMA_MISSING`.
- The dashboard starts showing room/signaling data only after the signaling
  Worker has been redeployed with the D1 binding. Remote Share assertion
  counters additionally require that Worker's matching binding.
- The dashboard reads the most recent 30 days. The app Worker's six-hour
  scheduled task retains 90 days of aggregate history and removes older rows
  independently from the Soro refresh, so a D1 cleanup failure cannot block
  blog maintenance or user traffic.
- `mxqr_lifetime_metric_totals` and `mxqr_lifetime_metric_days` are outside that
  deletion path. Their room/guest aggregates are permanent and are seeded from
  retained buckets when the cumulative-analytics migration is first applied.
- The same scheduled event independently retains 365 days of PRO admin audit
  metadata. Audit cleanup failure does not cancel metrics cleanup or Soro
  refresh and never weakens claim issuance auditing.
- The Developer API Worker's six-hour scheduled task keeps its command audit
  (`mxqr_developer_api_audit`) for 90 days and the audit of issued, revoked and
  expired keys (`mxqr_developer_api_admin_audit`) for 365 days. It deletes up
  to 50 batches of 1,000 rows per table in one run and leaves the rest to the
  next. The rows of a permanently deleted room still go with the room.
- Historical event names that are no longer in the current event inventory are
  ignored by current dashboard summaries. Keep them only while their audit
  value is useful.

## D1 Drift and Retention Check

### Runtime schema-initialization measurement

The App Worker emits one sampled custom-log event each time an
`ensureAdminProRoomRegistry` check completes. The event name is
`admin_pro_room_registry_schema_ensure`; it contains only `outcome`,
`durationMs`, the total statement count, aggregate read/write/DDL/other counts
and, for an `error` outcome, an `errorClass`: a fixed class of the failure,
never its message. It contains no SQL text, room code, actor, account, request,
or binding identifier. Cloudflare's configured custom-log sampling applies to
this event.

The requests of one isolate and bound Admin D1 instance share a check that is
still running, so a successful check logs once for all of them. After a failed
check, the next request runs and logs a new one. A check whose request was
cancelled never completes and logs nothing, so its statements are in no event.
Since App 9.0.845, each request that finds another request's in-flight check
rejected (for example after that request was cancelled) drops it, logs the
warning `admin_pro_room_registry_shared_check_rejected`, and runs its own check
instead of failing with it. The warning contains only `event` and an
`errorClass`: `cross_request` when the Workers runtime rejected a check whose
request had ended, otherwise `other` (the failed check's own `error` event
carries its full class). One isolate can therefore log several schema-ensure
events and warnings; for the measurement below, aggregate `durationMs` and
`statementCount` over every schema-ensure event, not per isolate.

Review a continuous 14-day window before changing the initializer. Implement a
read-only readiness fast path only when at least one of these measured
conditions is true:

- initialization p95 exceeds 100 ms;
- initialization exceeds 10% of the affected admin/grant request latency; or
- initialization statements exceed 1% of the App Worker's observed D1
  operations.

The first optimization must be additive: a complete schema returns after one
read-only readiness probe, while an incomplete or ambiguous schema falls back
to the existing initializer. Do not remove ALTER/backfill/self-healing paths
until the release preflight independently verifies every required table,
column, index, and trigger in production.

Inspect table names and aggregate row ages without exposing user data:

```powershell
npm run wrangler -- d1 execute musixquare-admin-metrics --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name; SELECT MIN(bucket_minute) AS oldest_minute, MAX(bucket_minute) AS newest_minute, COUNT(*) AS rows FROM mxqr_metric_buckets;"
```

The declarative baseline currently defines these 23 application tables; `_cf_KV`
is managed by Cloudflare:

- metrics: `mxqr_metric_buckets`, `mxqr_lifetime_metric_totals`,
  `mxqr_lifetime_metric_days`;
- editorial visibility: `mxqr_soro_article_visibility`;
- status page: `mxqr_status_checks`;
- registry and generation: `mxqr_pro_room_registry`,
  `mxqr_pro_room_generation_history`,
  `mxqr_pro_room_generation_allocations`,
  `mxqr_pro_room_retirement_cursor`,
  `mxqr_pro_room_generation_cutover`, `mxqr_pro_room_admin_audit`;
- owner transfer: `mxqr_pro_room_owner_transfer_sagas`,
  `mxqr_pro_room_owner_transfer_issuances`,
  `mxqr_pro_room_owner_transfer_intent_admissions`;
- grants and entitlements: `mxqr_pro_grant_campaigns`,
  `mxqr_pro_grant_voucher_batches`, `mxqr_pro_grant_vouchers`,
  `mxqr_pro_grant_account_fences`, `mxqr_pro_grants`,
  `mxqr_pro_grant_allocations`, `mxqr_pro_account_entitlements`,
  `mxqr_pro_grant_redemptions`, and `mxqr_pro_grant_audit`.

`cloudflare/admin-metrics.schema.sql` is the canonical table/trigger/index
inventory. Applying it also removes the retired `mxqr_api_rate_limits` table,
which has no current Worker reader or writer. The current registry is capped by
application policy; generation history and the allocation ledger are immutable
and unbounded by that active-room cap; the cutover row is a singleton release
fence; and audit tables contain metadata, never credentials. For any other
unexpected table, first search the deployed Worker source, take a D1 export or
confirm Time Travel coverage, and record the maintenance decision.

The additive `admin-metrics.pro-room-retirement-cursor.migration.sql` migration
must precede the App Worker release that uses it. The release workflow applies
and verifies this contract for App/all releases. Its singleton stores only a
revision and the last attempted `(completed_at, room_code, room_generation)`
tuple. Every six-hour full repair attempts at most 5,000 distinct completed
incarnations, then advances with a revision compare-and-swap and wraps at the
end. Failed entitlement or account-edge batches are reported and retried on
later cycles without blocking other pages. The minute recent-completion sweep
is independent. This is progress, not an authorization or permanent completion
receipt: a later cycle also cleans reverse edges written by delayed requests.
Reapplying the migration preserves progress. During recovery, retain this
additive table and roll forward or restore the provider database; resetting the
cursor merely repeats idempotent cleanup, while older App code reintroduces the
latest-5,000-history starvation defect.

The additive `admin-metrics.status-checks.migration.sql` migration creates
`mxqr_status_checks` (see [Status page](#status-page)). The release workflow
applies and verifies it for App/all releases before any Worker deploys. It is
forward-only and has no rollback SQL: older App code ignores the table, so
recovery keeps it and rolls forward or restores the provider database. Its rows
are check results kept at most about 48 hours; losing them only shortens the
page's 24-hour record.

The runtime retention cutoff is 90 days. To audit what the next scheduled
cleanup would remove, preview the affected row count with:

```sql
SELECT COUNT(*)
FROM mxqr_metric_buckets
WHERE bucket_minute < CAST(strftime('%s', 'now', '-90 days') AS INTEGER) / 60;
```
