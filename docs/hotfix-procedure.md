# Production Hotfix And Rollback Procedure

Reviewed against `browser/service-worker.ts`, `scripts/service-worker-asset.ts`,
`src/sw-register.ts`, the six production Worker Wrangler configs, the
production release workflow, and the live-smoke scripts on 2026-08-30. Read the
current `SERVICE_WORKER_CACHE_VERSION` from the compiler manifest rather than
copying a number from this procedure.

This document is the canonical production hotfix note. Untracked workshop
drafts are not release instructions.

Before preparing a production release, first read the maintained
[release record](release-record.md). Reconcile its current state and open items
against the final diff, then follow this procedure. After the release, update
the record and append the run to the [release history](release-history.md). The
record does not authorize a deployment.

## Normal Hotfix

Use this path for ordinary production bugs that do not require immediate client replacement.

```bash
git switch main
git pull --ff-only origin main
git switch -c agent/describe-the-fix

# make the fix

# For public/PWA runtime inputs or product copy, bump SERVICE_WORKER_CACHE_VERSION
# and set the product patch to that new epoch (the next number in §1 of the
# release record) in the same commit, with both package-lock entries and both
# admin mirrors. Match the bootstrap.js cache query in index.html to that epoch.
# A Worker-only change bumps neither. See "Client Update Behavior"
# below.

npm run typecheck
npm run lint
npm run format:check
npm test
# typecheck already covers Worker types and declaration ownership.
node --check cloudflare/app-worker.ts
npm run guard:developer-api-boundaries
npm run guard:d1-migrations
npm run guard:ops-drift-contract

git add <files>
git commit -m "fix(domain): describe the fix"

# Build once against committed HEAD so the cache-history guard checks the fix.
npm run build:checked

git push -u origin agent/describe-the-fix

# Open a pull request into main, wait for CI, and merge the reviewed PR.
```

Merging the pull request into `main` does not deploy production. CI runs static
checks, tests, and the production build in parallel. A successful `main` CI run
records one immutable production candidate for that exact commit. Run the
`Production Release` workflow from the Actions tab and select only the Worker
scope changed by the hotfix. Every target reuses that exact-SHA CI candidate
without rerunning the full CI/test suite. The immutable App artifact is reused
without rebuilding; Worker sources are revalidated and bundled from the pinned
checkout. The release still rechecks the manifest and hashes, time-sensitive
production-security rules, and Worker bundles before running live smokes with
an immutable recovery checkpoint and fail-closed forward-repair reporting.

Within each CI run, the full unit suite executes once across two shards with
coverage enabled. `Broad unit coverage` requires both shard reports and merges
them without rerunning tests, applying the original whole-suite thresholds.
Critical runtime, Worker, and release-tooling coverage retain their independent
scopes and thresholds. Type/source checks run alongside lint/formatting; the
`Static checks` result requires both lanes to succeed. Worker policy checks reuse
the type validation already included in `npm run typecheck`.
The full tooling lint runs in the lint lane; unit tests verify its resolved
configuration and zero-warning command instead of scanning the repository again.

PR and `main` CI remain separate: a PR merge candidate and the final `main`
commit have different identities, even when their file trees match. Production
Release still requires the successful exact-commit `main` candidate. Do not
replace this evidence with a PR result or skip a failed/missing coverage shard.
Shard artifacts are scoped to the commit and run, so rerunning failed jobs can
reuse a successful sibling from that same run.

Repository publication has two distinct paths:

- Changes limited to repository documentation (`README.md`, `CONTRIBUTING.md`,
  `docs/**`, or `cloudflare/*ops.md`), `.env.example`, GitHub workflows, and
  test/guard contracts that feed neither an App nor Worker bundle are published
  by merging to GitHub. Do not run a Cloudflare Production Release for them.
- Changes under `public/**` or the production
  `.workshop/{landing,privacy,terms,faq,developers,translate,sitemap,status}/**` trees are hosted App
  inputs. Advance the required product/cache identifiers, merge the change,
  wait for the exact merge-SHA `main` push CI candidate to succeed, then run
  `Production Release` with target `app` and Developer API D1 application
  disabled. The App target still applies and verifies its ordinary idempotent
  admin-D1 baselines and the additive translation-community tables in auth D1;
  it is not a generic no-op documentation deploy. Translation records are retained
  when rolling back to an older App; do not drop their tables during recovery.

The repository does not provide an isolated full-stack preview environment: a
static or tunneled frontend URL cannot open Standard or PRO rooms without the
corresponding signaling, service bindings, Durable Objects, and storage
services. Release authorization therefore relies on the immutable exact-SHA CI
candidate, production security and bundle checks, the pre-mutation checkpoint,
and target-specific live smoke tests. Do not treat a frontend-only preview as a
valid room test.

Leave `Apply the current Developer API D1 baseline` disabled for an ordinary
Worker release. Enable it only when the approved commit intentionally changes
the Developer API database contract and carries the required manifest entry
and recovery decision. The release workflow no longer runs completed beta
migrations or launch-cleanup commands.

The reusable PRO-room generation floor is already permanent. Every full-stack
`all` release reads its immutable `floor_release_sha`, proves that commit is an
ancestor of the candidate, and writes the room-code reuse marker to `disabled`
before any dependency changes. After every Worker, live smoke, and final
deployment-ownership check succeeds, the workflow restores `ready` for the
exact release SHA. There is no first-room enable input or deletion-evidence
ceremony to replay.

The checked-in effects-scope forward/rollback SQL pair is immutable migration
history, not an active release runner. Any future scope-constraint change must
be a new reviewed migration that explicitly preserves
`(room_code, room_generation)`, key tombstones, and their triggers. Never run
the historical table rebuild as launch-era recovery.

Once the reuse cutover has ever been marked `ready`, a later generation may be
created concurrently at any moment and automatic rollback to any
generation-blind Worker is prohibited. The generation columns, history, and
tombstones are permanent authorization fences and have no down migration. On
failure, keep PRO entry fail-closed and forward-fix, or restore a matched
provider data/code checkpoint. Do not delete a tombstone or immutable
allocation/history row, decrement a generation, or authorize by room code alone
to make an older Worker run.
If a full release fails, recovery first returns the global cutover marker to
`disabled`; it preserves `ever_enabled` and the first
`floor_release_sha`. If that fence cannot be proven, it withholds rollback of
every generation-sensitive Worker. Otherwise, the pre-mutation checkpoint binds
each selected Worker's Cloudflare deployment/version and `beforeMessage` Git SHA
to the captured floor. An already-established floor does not by itself block a
routine rollback: a baseline proven to descend from `floor_release_sha` may be
restored. A baseline that predates the floor, has unknown/divergent provenance,
or was captured before this release established the exact candidate floor is
retained on that candidate for forward repair. The entitlement floor follows a
stricter first-cutover boundary: a checkpoint that was already complete permits
an App/PRO baseline only when its exact Git provenance also descends from the
entitlement-support release `a79d1624d2314942072622cc875da7c7332a9530`. A
checkpoint captured as incomplete, an older entitlement-blind baseline, or
unknown/divergent provenance keeps the affected App/PRO Worker on the exact
candidate even if the first recovery read is still false. The candidate App can
complete that durable backfill between a read and rollback, and there is no
distributed writer fence for that interval; the first entitlement cutover
therefore prevents a mixed contract before it preserves availability. If the
candidate was never deployed, automatic recovery stays red for forward repair
instead of guessing that the older baseline is safe. Recovery freshly rereads
cutover status, release authority, and both floors after the paired Worker/R2
verification, and fails if that evidence changed or a candidate-required Worker
is not still on that release. A later
successful full release can restore a marker left disabled by a failed release,
but only after the same floor, smoke, and deployment-ownership checks pass.

The Developer API facade/backend pair has a separate permanent authority
compatibility boundary. Its captured baseline must descend from
`4d2a4ff7898d40956fc110ad998433aa41ceb0e2`, the first release that propagates
and enforces the durable per-room authority epoch and fence. An older,
unknown, or divergent Developer API baseline stays on the exact candidate
during both same-job and independent recovery. The facade and backend are one
atomic compatibility pair: if either member fails that proof, recovery retains
both candidates. This prevents an
authority-aware retained PRO Worker from being paired with a Developer API
stack that omits the epoch and would reject valid active keys as stale.

Optional PRO entry passwords add a PRO/App recovery floor recorded in
`cloudflare/pro-room-entry-policy-contract-version.txt`. The first release must
deploy both Workers (`all`). Once the candidate PRO or App version has replaced
its captured baseline, recovery must not reinstall a baseline that predates the
optional-entry contract: public-room state may already have been written. An
older PRO Worker could reject those rooms or preserve a false policy flag while
changing their PIN. The release and independent recovery paths retain the
compatible candidate for forward repair. Untouched pre-deployment baselines
remain safe; subsequent rollback to a proven contract-aware baseline remains
available. Never repair admission by deleting the policy flag or inventing a
PIN. See [the contract and verification record](design/pro-optional-entry-password-2026-10-10.md).
The marker is now
`pro-room-optional-entry-password-v1+pro-owner-transfer-pinless-v1`: from that
release a pending owner transfer is stored without a PIN. An older PRO Worker
drops such a record as invalid, so a transfer in flight would leave its room
suspended in `ownership_transfer_pending` with no retry or cron to finish it,
and an older PRO Worker or App facade rejects the pinless transfer body. The
same PRO/App floor therefore applies again: once that candidate may be live,
neither automatic nor manual recovery restores either Worker below the marker;
repair forward with an `all` release. Any change to this marker requires
target `all`. See [the transfer change](design/phase2-navigation-ui-shells-2026-10-23.md#호환성과-배포-순서).

From 9.0.22 (old-version removal train 3) the App's PRO presence close
(`POST /presence/close`, sent on a confirmed `pagehide` and at the start of an
explicit leave) carries only its receipt key and the captured participant and
presence incarnation, without `baseRevision`, `currentQueueItemId` and
`playback`. The PRO Worker of old-version removal train 2 (`a3893f04`, deployed
2026-10-27 KST, version `319f6e8f`) and every later one take those fields as
optional. An older PRO Worker, including the 9.0.14 (`dd9c9d4d`) version in
that release's recovery checkpoint, refuses the shorter body with 400
`INVALID_REQUEST`. Once 9.0.22 or a later App has been live, never restore the
PRO Worker below that train 2 Worker by hand, even after rolling the App back:
a tab opened on 9.0.22 or later keeps sending the shorter close until it
reloads. Under such a Worker a participant who closes such a tab stays listed
until presence expires (45 seconds), a reload or an applied update shows the
"A previous connection remains" handoff dialog instead of resuming silently,
and a room whose last participant left that way freezes its playback and
sleeps only once that presence expires. An explicit leave still ends through
the fenced session close. Automated recovery stays above this line: it
restores only the failing release's recovery checkpoint, and every PRO Worker
captured in a checkpoint since train 2 is that Worker or a later one. No
contract marker changes for this boundary; a marker would stop only the
automated recovery of the release that changed it. Once the PRO Worker that
first sends PRO snapshot schemaVersion 2 has been live, the floor for a manual
PRO rollback rises to the 9.0.22 PRO Worker (9.0.22 / v795, merge `71f5b96c`,
PRO Worker version `6abc7131`), and once 9.0.25 (the App that no longer reads
schemaVersion 1) has been live, to that first schemaVersion 2 PRO Worker
(merge `0e5a9b87`, PRO Worker version `ef882f7c`; see
[App Build Floor](#app-build-floor)).

The complete serial Playwright suite is intentionally not a production deploy
gate. The `Full E2E` workflow runs it together with the targeted iPhone WebKit
smoke every Tuesday at 03:17 KST and remains manually dispatchable when a change
warrants the extra coverage before the next scheduled run. A focused
deterministic Chromium subset is blocking in exact-SHA CI, so an approved
release cannot select a candidate until the critical owner-recovery,
OAuth-return, host/guest, background-resume, and signed-upload browser paths
pass. The `Full E2E` workflow also runs a large-room file smoke against
production. It gates no release, but when its one retry fails too the run ends
as failed.

The workflow rebuilds once, records every `dist` file hash together with the
commit and tool versions, and deploys that same artifact. Its canonical
Cloudflare deployment message is exactly `git:<40-character SHA>`; the Actions
run and attempt remain in the retained deployment artifacts and release summary.

Validation also runs the chunk-pump and playback-lifecycle static ratchets named
in their design contracts. They are release gates rather than optional local
checks, so a refactor cannot bypass the shared transfer pump or introduce an
unreviewed playback-state writer while ordinary unit tests still pass.

Immediately before each Worker deploy, the workflow verifies that both the
production deployment ID and its 100% version still match the state captured
during preparation. If a manual or external deploy changed either value, the
release stops before overwriting it. Before the first D1, R2, or Worker
mutation, the workflow captures every selected Worker's exact deployment ID,
100% version, and message together with the affected live R2 policies, then
uploads that checkpoint. The production environment concurrency lease makes
the approved GitHub release workflow the only writer while a run is active;
dashboard, local, and other out-of-band deploys are prohibited during that
window. If a later deploy or smoke fails, recovery reads the current deployment
ID, 100% version, and message twice. Cloudflare does not expose an atomic
conditional rollback operation, so the second exact ownership read is the
last precondition before Wrangler rollback and an exact version read-back. Any
observed external deployment is reported as a conflict and left untouched. For
R2, the same single-writer lease applies: recovery restores the captured baseline
only when two fresh reads still match the exact candidate policy, then requires
an exact baseline read-back; any different live policy is left untouched and
becomes a forward-repair floor. The checkpoint, ownership reads, R2 recovery
report, and final report remain attached to the run.

After every selected live smoke succeeds, the workflow queries all Workers
attempted by the run one final time. Their deployment ID, 100% version, and
release message must still match the recorded release. This closes the window
where a local or external deployment could replace an earlier Worker after its
individual smoke; a mismatch fails the release and recovery will not overwrite
the newer deployment.

Standalone live-smoke steps have a five-minute hard ceiling, except for the
PRO-room probe, which has eight minutes for edge propagation. The Developer API
smoke, the PRO media CORS apply/read-back step, and its adjacent public smoke
each have ten minutes. Developer API and remote-share HTTP requests abort after
30 seconds; PRO-room,
app-generation, app-public, and signaling protocol requests use their own
shorter limits. These limits are intentionally far above the tiny synthetic
payloads' normal latency, but prevent a half-open response from indefinitely
delaying failure detection.
The complete deploy job has a four-hour ceiling. A separate 90-minute
`always()` recovery job consumes the persisted pre-mutation checkpoint, so a
deploy-job timeout cannot remove the paired R2/Worker ownership assessment and
forward-repair artifact. It also starts when the deploy runner was lost before
it could report the job's outputs. The checkpoint is uploaded before the first
mutation, so the recovery job then reads the run's artifact inventory: with a
checkpoint it recovers from it, without one it changes nothing, and an
unreadable inventory stops it for operator review.
These durations are workflow execution ceilings, not uptime objectives, RTO, or
RPO. The repository does not currently define formal uptime/latency SLOs, an
on-call paging integration, or a recurring data-restore drill. The recovery
checkpoint records Worker deployment identity and Git provenance, the signaling
Custom Domain state, relevant R2 CORS/lifecycle policies, and compatibility
floors. It is not a backup of D1 rows, Durable Object state, or R2 objects; a
data incident requires a separately reviewed provider restore or roll-forward
decision.

After final Worker ownership and, for `all`, generation readiness are verified,
the deploy job records a coherent-production output and artifact marker. A
later artifact-upload or summary failure must not undo that healthy production
commit. The independent job retries both marker and checkpoint downloads; it
also checks the run-scoped artifact inventory. An indeterminate marker or an
unavailable checkpoint after mutation authorization leaves production
untouched and fails for operator review instead of guessing the release phase.
After recovery decisions finish, a non-optional final gate freshly reads every
checkpointed R2 policy and Worker again. Each Worker must be either the exact
captured baseline requested by a successful rollback or the exact failed-release
candidate deliberately retained by a recorded compatibility/dependency floor;
mixed or unowned identities fail the recovery job. Every checkpointed R2 policy
must then freshly match the exact boundary required by those recovered Workers:
the captured baseline when its selected consumers were restored, or the exact
candidate when any selected consumer was deliberately retained on the failed
release. Any other live policy is external drift and remains a red manual
forward-repair boundary. A late policy or Worker change therefore cannot turn
an earlier successful read-back into a green recovery report.
The separate Worker boundary contract keeps bounded JSON request bodies on
10-second read deadlines and newly hardened downstream service/provider reads
on route-specific 5-15-second budgets. The existing playlist-manifest path keeps
its named 45-second ceiling, and the PRO BOT path remains inside one 35-second
total envelope. See the maintained first-48-hours checklist for the exact
affected services; do not remove those limits to make a hotfix smoke pass.

The release workflow does not attempt an automatic down migration after the
Developer API baseline is applied. A failed schema-bearing release keeps the
Developer API facade/backend pair on the forward-compatible release floor and
requires a reviewed roll-forward or provider restore. The historical paired
effects-scope SQL remains recorded in the D1 manifest only as immutable audit
history; it is not invoked by current recovery automation.

The app and signaling rollback floor includes first-frame standard-room host
authentication and the exact PRO WebSocket subprotocol ticket negotiation.
Rollback restores the App first and restores signaling only after that App
baseline is verified. If a durable or R2 compatibility floor keeps the current
App, recovery also keeps the current signaling Worker; otherwise a retained
subprotocol-only client could be paired with an older incompatible Worker.
Signaling still delegates PRO chat and authority decisions to the PRO room
Worker. If signaling cannot be verified as restored, recovery keeps the current
PRO Worker instead of creating a known broken new-signaling/old-PRO pairing.
When the release also deployed the App and that App cannot be verified as
restored, recovery keeps the Developer API facade/backend pair as well, because
the App serves the API guide and OpenAPI document that describe the pair.
That dependency fence is reported as a partial failure for operator review.

The same dependency is fenced in the forward direction. Before any approved
partial release, the workflow reads every unselected Worker's live deployment
message, requires an exact `git:<40-character SHA>` provenance token, proves
that commit is an ancestor of the candidate, and checks that Worker's mapped
runtime inputs for undeployed changes. The app mapping covers client source,
CSS, public and workshop pages, static-header generation, and production npm
dependency resolutions. Worker mappings include their transitive local helper
modules, generation migration contracts, and deployment configuration. A
deleted runtime file is a change too.
If the proof is unavailable or a counterpart changed, use target `all` rather
than guessing that the contracts remain compatible.

An app-only production release reuses an exact-SHA CI candidate that has passed
the focused Chromium gate, proves partial dependency compatibility before
deployment, and keeps the production deploy job itself browser-free by running
generation/initial-asset-graph and anonymous-session-boundary HTTP smokes after
deployment. The full Playwright suite remains auxiliary.
The emergency-only `emergency:deploy:app` command additionally runs the
standalone live signaling smoke. A signaling protocol change must be deployed
and smoked first (normally with release target `all`); the preflight fails
closed while production still serves an incompatible signaling contract.

Recovery preserves the previous deployment's original Git SHA in the checkpoint
when that provenance exists. A legacy or manual deployment without Git
provenance remains deliberately unverifiable; use target `all` for the next
approved forward-repair release to establish a fresh common baseline.

The combined `admin-announcement-v2+abuse-rate-v2+session-idempotency-v1+maintenance-status-headers-v1+abuse-rate-response-headers-v1`
service-control marker requires an `all` rollout in this order: PRO,
remote-share, signaling, Developer API facade/API, then App. Announcement v2
adds a dedicated named announcement Durable Object owned by the PRO Worker, so
that owner must be deployed before any consumer can address the new instance.
While the dedicated object is empty, the App preserves the legacy announcement;
the first accepted mutation carries its revision and history into the new object.
After that object has a canonical revision, it is the sole announcement source.

Maintenance status uses a null-body `HEAD` response with versioned headers, and
abuse-rate consumers opt into a null-body result-header response on the same
single mutating `POST`. Legacy producers remain readable from that same
response; consumers must never replay a consume request as protocol fallback.
The App never synchronously waits for maintenance control on a public request:
it serves from its last canonical isolate snapshot and refreshes in the
background. A cold App isolate can therefore admit traffic before its first
snapshot. Treat the dashboard switch as an availability-oriented suppression
control, not a strict global traffic or storage freeze; use a pre-Worker edge or
deployment control plus the documented storage protections when a hard freeze
is required.

This cutover is a permanent forward-only data floor once the v2 App/PRO pair has
deployed or the dedicated announcement object has recorded revision 1 or later.
Do not manually restore or intentionally deploy an App or PRO Worker from before
that marker: pre-v2 code addresses the legacy co-located announcement store and
can diverge from or revive a stale notice while the dedicated object retains a
different canonical revision. Recovery marks that downgrade as a forward-only
floor. Keep both Workers at or above the marker and use an `all` target
roll-forward/forward-repair release.

Soro article visibility has an App-only data floor marked by
`cloudflare/soro-article-visibility-contract-version.txt`. The `app` and `all`
release targets apply and verify its D1 table before deploying App. On the
first marker cutover, a live candidate or an unprovable current version prevents
App rollback in both recovery jobs; an unchanged captured baseline remains
eligible. Later releases with the same marker may restore a compatible App
baseline. Recovery requires the committed marker and complete immutable
checkpoint evidence. Never restore older code that ignores the canonical D1
visibility overrides, delete explicit `hidden=0` rows, or fall back to stale KV
visibility during recovery. Use an App forward fix or an explicitly reviewed
matched data/code restore; see [Admin Dashboard Ops](../cloudflare/admin-dashboard-ops.md).

If the recovery report records a conflict or unreadable floor, inspect the live version before taking manual
action and prefer a new exact-SHA `all` release. Deployment records and the
Actions summary are written even when the in-job recovery path fails; the
independent job retains the pre-mutation checkpoint and its own report.

Cloudflare's separate Git-triggered app deployment must remain disabled while
the GitHub release workflow is authoritative. The source audit cannot prove
that dashboard-only state, so verify it manually; keeping both paths enabled
creates an unapproved duplicate deployment.

### Local emergency deployment

The ordinary local `deploy:*` scripts are deliberately non-deploying traps: they
always stop and direct the operator back to the approved GitHub workflow. For a
local emergency app-only deployment, first land the committed fix on
`origin/main`, then check out that exact commit on a clean `main` worktree. Bind
the exact target and current commit into the one-shot
confirmation before using the cross-platform Node deployment orchestrator,
which also verifies signaling and rebuilds `dist`:

```bash
export MXQR_EMERGENCY_DEPLOY_CONFIRM="MUSIXQUARE_EMERGENCY_DEPLOY:app:$(git rev-parse HEAD)"
npm run emergency:deploy:app
unset MXQR_EMERGENCY_DEPLOY_CONFIRM
npm run smoke:live:app-generation
npm run smoke:live:app-public-boundary
```

PowerShell uses the same exact confirmation:

```powershell
$sha = (git rev-parse HEAD).Trim()
$env:MXQR_EMERGENCY_DEPLOY_CONFIRM = "MUSIXQUARE_EMERGENCY_DEPLOY:app:$sha"
npm run emergency:deploy:app
Remove-Item Env:MXQR_EMERGENCY_DEPLOY_CONFIRM
npm run smoke:live:app-generation
npm run smoke:live:app-public-boundary
```

For another Worker, replace `app` in both the confirmation and npm script with
one of `remote-share`, `pro-room`, `signaling`, `developer-api-stack`, or
`all-workers`. The Developer API facade and backend are one deployment contract;
their standalone emergency aliases deliberately stop and direct the operator to
`developer-api-stack`. A confirmation for a
different target or an older commit is rejected, as is any dirty worktree. The
guard also rejects detached/non-`main` checkouts and any HEAD that differs from
the live `origin/main` reported by `git ls-remote`, so a stale local tracking ref
cannot authorize an old release and every emergency deployment remains
traceable to GitHub. A network or remote-authentication failure fails closed. The
environment variable is authorization for exactly that command invocation; do
not put it in a profile, `.env` file, CI secret, or shell startup script.
The orchestrator derives the exact `git:<full-HEAD-SHA>` deployment annotation itself
and passes that immutable message to every Wrangler Worker deployment,
including both Developer API Workers and every Worker in `all-workers`.
Operator-supplied trailing arguments are rejected rather than forwarded to
Wrangler, so do not add `-- --message` or any other command-line option.
Before any partial emergency deployment, the same live deployment provenance
and unselected-Worker source compatibility gate used by the approved workflow
runs locally. The orchestrator also captures each selected Worker's exact live
identity and repeats both the unselected compatibility check and selected
preflight immediately before every deploy command. Emergency deployment is
recorded after each command and all selected Workers must still match those
exact deployment identities in one final verification. Emergency deployment is
strictly code-only: if the live Worker SHA-to-candidate diff contains a tracked
D1 migration/schema, R2 CORS/lifecycle policy, contract marker, or Wrangler
configuration change, it stops and requires the approved Production Release
workflow. `developer-api-stack` and `all-workers` therefore do not apply D1
schema changes. If another Worker changed in the pushed commit, use
`all-workers` only when the code-only fence still passes; otherwise use the
approved `all` release.

These emergency-deployment checks are intentionally browser-free; the focused
Chromium gate belongs to exact-SHA CI. After the deploy is live, verify the
production URL. The full Playwright E2E suite remains auxiliary.
Confirm the active version with
`npm run wrangler -- deployments status --config cloudflare/wrangler.app.toml --json`.
Cloudflare's deployments list can keep answering an earlier deployment after a
deploy returns. In Production Release 38426762796 the first read, about 5 s
after the new deployment was created, answered the previous one; in Production
Release 44647634158 the answers alternated between the previous and the new
deployment for about a minute. The release and emergency tools wait within a
fixed budget until their own deployment is visible. The automatic rollback of a
failed release does the same for each Worker that the deploy steps recorded as
deployed, or deployed without ever seeing the new version in the list: it reads
again for up to about a minute, shared by all Workers, while the list still
answers the older deployment. If the list never catches up, that Worker is
reported as `failed`, not as `already-restored`, so read its live version by
hand. A manual read tells an old
answer by comparing its 100% version with the `Current Version ID` that
`wrangler deploy` printed. Where no such ID was printed (a secret change, or a
read before deploying), read several times over a few minutes and order the
answers by `created_on`: a lagging list can only answer a deployment that
already existed, so the answer with the newest `created_on`, newer than the
change you made, is the current one.

As manually recorded on 2026-08-17, the `production` environment uses an
account-owned Cloudflare Worker deployment token with a recorded 2027-07-16
expiry. Every Production Release reads the date from Cloudflare after the login
check, and from 30 days before it shows a warning on the run's page. The warning
stops nothing; rotate before expiry. Update the environment secret named
`CLOUDFLARE_API_TOKEN`; never copy a local Wrangler OAuth credential into
GitHub. Keep D1 writes on a separate account token in
`CLOUDFLARE_D1_API_TOKEN`, restricted to this account with the `D1:Edit`
permission. The Worker token is injected only into steps that call Cloudflare
management APIs for credential verification, checkpoint/status reads, R2 policy
mutation/read-back, Worker deployment, final verification, or recovery;
dependency installation, artifact verification, and public live-smoke code
never receive it. The release workflow probes
the D1 token before any Worker deploy when a D1 change is requested, so a
missing or under-scoped credential stops without rolling production forward and
back. Keep base-schema changes additive and backward-compatible because Worker
rollback does not reverse a successfully committed D1 schema import; tracked
destructive changes need their own reviewed manifest entry and explicit recovery
decision. Add rollback SQL only when the change is honestly reversible;
otherwise declare the migration forward-only with its matched Worker floor,
roll-forward, or provider-restore runbook.

### Worker scope and order

The release workflow deploys only the selected scope. The `developer-api` scope
deploys its private facade before its public Worker. For a backward-compatible
change that touches every Worker, `all` uses this order so the existing browser
remains usable while backends roll forward:

1. `cloudflare/wrangler.pro-room.toml`, then its version-aware health smoke;
2. `cloudflare/wrangler.remote-share.toml`, then its live smoke;
3. `cloudflare/wrangler.signaling.toml`, then its live smoke;
4. `cloudflare/wrangler.developer-api-facade.toml` (private service binding only);
5. `cloudflare/wrangler.developer-api.toml`, then its authenticated live smoke
   against the fixed `000001` smoke room;
6. `cloudflare/wrangler.app.toml` with the verified artifact, then browser-free
   generation/initial-asset-graph and anonymous-session-boundary smokes.

The production environment secret `MXQR_DEVELOPER_API_SMOKE_KEY` must contain a
valid key limited to room `000001`; it is used only by the release smoke and is
never embedded in the immutable app artifact. Production mode is enabled for
registered PRO rooms, but every credential remains bound to exactly one room
and is issued or revoked from the Access-protected admin surface. Keeping the
release smoke fixed to `000001` makes the deployment check reproducible; it does
not limit API availability to that room.

An expired or revoked smoke key fails an `all` release at that smoke, after
the first five Workers have deployed. Admin keys last 1 to 365 days, so from
App 9.0.846 the admin surface also issues a No expiry key (a 36,525-day key,
since a key always keeps an expiry) in room `000001` and in no other room.
After that release, issue one and replace this secret as
[admin dashboard operations](../cloudflare/admin-dashboard-ops.md#developer-api-key-lifetimes)
describes. Replacing a GitHub environment secret changes no Worker, so unlike
a [Worker secret change](#worker-secret-changes) it needs no release; change it
between releases.

Before the first App Worker deployment that includes dashboard key issuance,
run `npm run developer-api:admin-secret:sync` from the secured operator machine.
It copies the existing Developer API pepper to the App Worker through stdin and
never prints or stores the value in a tracked file. Worker secrets persist across
later deployments, so this is a one-time setup unless the pepper is rotated.

The App build floor relies on this order. From App 9.0.14 the App sends `appBuild` in
`host-auth`, which an older Signaling Worker's exact-key validator refuses, so the Signaling
Worker that accepts it must be live first; `all` deploys it before the App, and a partial
release that leaves an older Signaling Worker behind fails its compatibility gate. A release
raise of the floor runs only after the App smokes and the commit marker
([App Build Floor](#app-build-floor)).

That Worker-first order applies only to backward-compatible protocol changes.
For an intentional hard cut such as the `queueItemId` remote-share migration,
follow the coordinated deployment contract in
[`design/queue-item-identity-and-reorder.md`](design/queue-item-identity-and-reorder.md); a mixed
old/new app and Worker pair is unsupported and must not be rolled out as an ordinary hotfix.

The PRO room persistence-v2 contract is a coordinated hard cut. Deploy the PRO
Worker before the app and deploy the Developer API facade/public Worker before
the app whenever their queue-response contract is part of the release. Current
clients mutate playlists only through the compact endpoint; there is no legacy
full-snapshot mutation route. Cached pre-cut clients are unsupported and must
reload. Do not roll the PRO Worker back to a pre-v2 version: use a v2-aware
forward fix or an explicit operator data-restore procedure instead.

The PRO clock reply version 2 (App 9.0.851 / v851) is a coordinated hard cut
between Signaling and the App, in both directions. The 9.0.851 Signaling Worker
answers a PRO clock request only with a version 2 `pro-clock` reply (integer
`serverReceivedAtMs` and `serverSentAtMs`), which Apps up to 9.0.850 drop, and
the 9.0.851 App accepts only version 2, which earlier Signaling Workers never
send. A page with no usable reply has no PRO clock: it reports failed for every
PRO start and stays silent, and while it stays in a room's cohort that room's
starts wait for the 3 s transition deadline. Ship it with target `all`, which
deploys Signaling before the App (an emergency `all-workers` deployment keeps
that order; no narrower target holds both Workers, and the partial-release gate
refuses `app` or `signaling` while the other has undeployed changes). From that
Signaling step every page below 9.0.851 has no PRO clock until it reloads onto
9.0.851. The App build floor cannot bridge the cut, because it never goes above
the live App; the owner's floor decision for this release and its cost are in
the [train report](design/app-9-0-851-train-2026-12-01.md#5-배포-범위와-호환성).
That Signaling Worker is live: the `all` release of merge `49e8ad8b` (#659),
Production Release 46846309818, deployed Signaling version `8a03d9a3` on
2026-12-02 at 18:01 KST and raised the App build floor to 851 (revision 4) at
18:03 KST in the same run (see that report's section 5). Never roll either side
back across 9.0.851 alone: an App-only
rollback leaves every page opened after it without a PRO clock, and a
Signaling-only rollback every 9.0.851 page. Roll both back, the App first and
then Signaling, which is the order the automated recovery already uses (it
restores Signaling only after the App's restore is verified; see the app and
signaling rollback floor under [Normal Hotfix](#normal-hotfix)), and expect
open 9.0.851 tabs to need a reload. With the floor at 851, the App step below
9.0.851 always has a `lower` to its target build before it. This pairing takes
precedence over every
other rollback order in this document, those under
[App Build Floor](#app-build-floor) included: in each of them, Signaling's step
to the version in the 9.0.851 release's recovery checkpoint comes right after
the first step that takes the App below 9.0.851, before any later step, so such
an App step is never a whole rollback on its own. If an automated recovery
restores the App and then fails to restore Signaling, restore Signaling by CLI
at once to the version in that release's recovery checkpoint, or repair
forward with target `all`. A code revert of 9.0.851 is the same cut back to
version 1: it ships only with target `all`, and open 9.0.851 tabs have no PRO
clock from its Signaling step until they reload.

Before an emergency local deploy, save the version reported by
`npm run wrangler -- deployments status --config <config> --json`. Confirm that the
saved version is compatible with every migration already applied before using
it as the immediate rollback target. Within a few minutes of another deploy this
read can answer an earlier deployment; read it as
[Local emergency deployment](#local-emergency-deployment) describes.

The public status checks (from App 9.0.845; see
[admin dashboard operations](../cloudflare/admin-dashboard-ops.md#status-page))
keep running during a Production Release: no release step pauses the App
Worker's quarter-hour cron, its minute cron's start of the `status-monitor.yml`
workflow (from App 9.0.846) or that workflow's fallback schedule, so a release
that restarts the signaling room objects or swaps the App can leave one failed
cell on `/status`. A row shows Problem only after two failed checks in a row.
A CLI rollback of the App Worker leaves its `0,15,30,45 * * * *` cron trigger
registered; App code older than 9.0.845 ignores that trigger, and the rooms and
PRO rows read Not checked until the App is current again. App code older than
9.0.846 does not start the browser checks, so after such a rollback only
GitHub's schedule does, often hours late, and the website and connection rows
mostly read Not checked. After a signaling rollback below 9.0.845 the room
object answers the status probe claim with 404, so no check opens a room and
the rooms and connection rows read Not checked.

To stop the browser checks, disable `status-monitor.yml` in the GitHub UI.
GitHub then runs no schedule and refuses the App's dispatches with 422, which
the App logs as a `status_dispatch` warning with outcome `unprocessable`, four
an hour, until the workflow is enabled again. That is the pause switch. To end
the App's requests as well, delete the App secret:
`npm run wrangler -- secret delete MXQR_STATUS_MONITOR_DISPATCH_TOKEN --config cloudflare/wrangler.app.toml`.
That is a [Worker secret change](#worker-secret-changes), and the Operations
Drift Audit reports the name missing until `cloudflare/ops-drift.contract.json`
and `cloudflare/config-drift-ops.md` drop it. If the token leaked, revoke it on
GitHub first: each dispatch then logs `unauthorized` (401), and the schedule
still runs the checks, late. The `mxqr_status_checks` table in the admin
metrics D1 is forward-only: a Worker rollback leaves it in place, unused, and
it has no rollback SQL.

### Worker secret changes

`npm run wrangler -- secret put <NAME> --config <config>`, `secret delete` and
the dashboard's Variables and Secrets change a production Worker at once:
Cloudflare makes a new version with the changed secret and deploys it at 100%,
and that deployment carries no `git:<40-character SHA>` message (Wrangler
lists it as a Secret Change; the 2026-10-20 `YOUTUBE_API_KEY` row of the
[release history](release-history.md) is one). Cloudflare refuses `secret put`
while the Worker's newest version is not the deployed one (a gradual
deployment). Until an approved release deploys that Worker again, its live
deployment has no verifiable Git provenance:

- a partial release that leaves the Worker unselected stops at the
  compatibility gate (`production deployment does not record a
  git:<40-char-sha> release message`), so release that Worker or `all`;
- a [local emergency deployment](#local-emergency-deployment) of it stops
  (`live deployment has no verifiable Git provenance`);
- the next release that includes it captures the secret change as an
  unverified baseline, so if that release fails, automatic recovery keeps the
  candidate (forward repair) instead of rolling the Worker back.

Secrets persist across later deployments. So change a secret shortly before
the approved release that includes the Worker, and never while a release runs:
its checkpoint and ownership reads would meet a deployment they did not make.
Before dispatching, read
`npm run wrangler -- deployments status --config <config> --json` until two
reads a minute apart answer the version of the secret change (the list can lag,
as [Local emergency deployment](#local-emergency-deployment) describes). The
release then restores the `git:` message, and the change gets its own row in
the release history. A new secret name enters
`cloudflare/ops-drift.contract.json` and the inventory in
`cloudflare/config-drift-ops.md` in the change that first reads it: the
Operations Drift Audit fails while the live names and the contract differ, so
set the secret between that change's merge and its release. A change that stops
reading a secret, a revert of the change that added it included, leaves the
secret set, so once it drops the name from those two files the audit reports the
name as unexpected. Delete the secret between that change's merge and its
release, or let a revert keep the name in both files and in
`src/core/__tests__/ops-drift-audit.test.ts` and drop it later in this way. Once
`MXQR_STATUS_MONITOR_DISPATCH_TOKEN` is deleted for good, also revoke the token
on GitHub. Never put a secret value in a shell argument, a file, an issue or a
log; the interactive prompt reads it without echo.

## Client Update Behavior

MUSIXQUARE is a PWA with a service worker, so "deployed" and "every open client is already running it" are different things.

Current behavior:

From App 9.0.829 the product version's patch number is the service-worker cache
epoch, the App build number (owner decision 2026-11-17, see
[release versioning](release-versioning.md)). A hotfix that changes shipped App
behavior or public product copy advances `SERVICE_WORKER_CACHE_VERSION` and sets
the patch to the new epoch in the same commit; a Worker-only hotfix changes
neither. `guard:release-identity` fails when the two differ. The Git SHA and
Cloudflare Worker version IDs identify the exact deployed build.

| Client state                                | Expected behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New visitor or fresh navigation             | Navigation is network-first, so the user should receive the latest deployed app shell immediately unless offline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Existing open tab, any screen               | `src/sw-register.ts` performs an immediate update check after registration and then checks every 60 minutes. Owner decision 2026-10-17 ([report](design/update-dialog-everywhere-2026-10-17.md)) replaces the 2026-10-11 in-room notice ([report](design/in-room-update-prompt-2026-10-11.md)) and the 8.11.6 apply on reopen ([report](design/update-apply-on-reopen-2026-10-16.md)): a waiting worker always gets the same update dialog (적용하기 / 나중에), on the setup screens, in standard and PRO rooms, and in the demo. One found while the page is open is offered at once. One already waiting when a document opens is offered once the page's loads have been quiet for 1 second (at most 6), because Chromium can hold a `SKIP_WAITING` sent during those loads for about a minute. The message says what applying costs: outside a room "새 버전이 준비되었어요. 적용하면 페이지를 새로고침해요."; for a standard-room host, including the code screen before Start, "... 적용하려면 방을 다시 열어야 해요."; for anyone else whose session started or who has a room context (a guest, every PRO participant, a PRO room during presence re-entry) "... 적용하려면 방에 다시 입장해야 해요.". No chat notice or toast announces an update, and nothing is sent to peers. |
| Page already runs the waiting build         | Navigation is network-first, so a page can load the newest App under the previous worker while that build's worker waits; activating it changes nothing for the page. Owner decision 2026-12-03 (App 9.0.854): where the dialog would appear, the page asks that worker how many other windows of the origin are open (other tabs, popups and same-origin frames, controlled or not). With none, it waits until its loads are quiet, asks again and sends `SKIP_WAITING`; the controller change is absorbed with no reload, no dialog, no toast and no `sessionStorage` marker. With another window, a worker that cannot tell or does not answer, older code than the worker, or a page below the App build floor (the forced dialog comes first), it gets the dialogs in the rows above and below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Existing open tab in a room or the demo     | Gets the same dialog with the room's message; it is no longer deferred, and 나중에 keeps the room or demo as it is. A tab counts as in a room while `network.appRole !== 'idle'`, `setup.sessionStarted` is set, or a room context is set, so the create and join screens, an invite page waiting for Start, and a PRO room during presence re-entry (after a phone lock longer than the 45-second presence TTL, or an account detach) count too; this decides the other-tab row below. Owner-approved exception (2026-10-11): when a room-time lazy feature fails to load (Connect, announcements, the room session, PRO setup, the screensaver or `/debug`), the lazy-feature recovery dialog in `src/app.ts` opens. Since 2026-10-28 it offers 닫기 / 새로고침 (닫기 keeps the room and leaves only that feature unopened), and it uses its own copy (`dialog.feature_refresh_title` / `dialog.feature_refresh_msg`: "새로고침이 필요해요" / "MUSIXQUARE가 업데이트되었어요. 정상적으로 사용하려면 새로고침이 필요해요."), not the update dialog's. Since 9.0.835, a feature that failed while the browser reported no network gets the network copy as its body instead (`dialog.feature_refresh_offline_msg`: "네트워크 연결에 문제가 있어요. 인터넷 연결을 확인해 주세요."), with the same title and actions; that record is the one of the moment the feature failed, so it holds after the network returns until the page reloads. In a room the body ends with what the refresh costs: "새로고침하면 방을 다시 열어야 해요." for a standard-room host whose room has its code, "새로고침하면 방에 다시 입장해야 해요." for anyone else.                                                                                                                                                                                                                                                              |
| Tab leaves a room or the demo               | Nothing was deferred, so nothing is offered on leaving. Most leave paths navigate to `/`, and the new document asks again for a generation that is still waiting. A document that returns to setup in place keeps a generation put off with 나중에 put off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| User accepts update dialog                  | The page sends `SKIP_WAITING`, records a 30-second cooldown in `sessionStorage`, marks the navigation intentional, and shows the reset screen at once. It reloads when the new worker takes control, or after `NAVIGATION_PREPARE_TIMEOUT_MS` (2.5 s) without it, because Chromium holds that change back while the old worker finishes its downloads. The next document absorbs the late activation when it runs that build; when the network was so slow that it got the installed older page, it reloads once more, or asks again in a room or the demo. A page outside a room and a standard-room host reload in place (an invite link keeps its `/CODE` URL; a host's room ends with the page). Anyone else whose session started or who has a room context goes to that room's `/CODE` invite page with `mxqr_reconnect_target` set, as the reconnect flow does, and taps Start to enter again: a reload cannot enter by itself, because the browser needs that tap before it plays sound. Without a valid six-digit room code the page reloads in place.                                                                                                                                                                                                                           |
| Other same-origin tabs when one tab accepts | `controllerchange` fires in every controlled tab. Idle tabs (outside any room as defined above, and not in the demo or its exit curtain) auto-reload. Tabs in a room or the demo never auto-reload: they show the same update dialog once per generation (not for a generation put off with 나중에 in that document), and 적용하기 reloads them as above. The worker keeps retired-version caches until every live tab confirms that its page loaded under the active controller, so a tab that keeps its room can still import its old hashed lazy chunks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Update found during cooldown                | Within 30 seconds of an update reload, a newly found waiting worker is activated silently to avoid a reload-dialog loop. An idle tab then reloads once; a tab in a room or the demo gets the update dialog after `controllerchange` instead of a reload.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| User dismisses update dialog                | 나중에, or Back on the dialog, puts that generation off for the current document only. The app does not activate it, the same document does not ask again for it, a newer generation is asked about at once, and nothing is stored: the next document (a reload or reopen) shows the same dialog while the worker still waits. A 24-hour dismissal stored by versions up to 8.11.10 is dropped when read. Only a dialog that failed to open still cools that generation down for 5 minutes across tabs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| PWA/background tab                          | Delivery depends on when the browser wakes the page and allows the update check. Treat this as browser-controlled.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Stable same-origin static revalidation has a five-second deadline covering
both response headers and body. A cached response is still returned immediately;
timed-out work is aborted and cannot replace the cache with a late response.
This prevents that background fetch from indefinitely holding an approved
update after the bounded worker is active. Deploying the fix cannot cancel
requests already owned by an older worker: a stuck first upgrade may still
require the request to settle or all app tabs to close before reopening.

Bumping `SERVICE_WORKER_CACHE_VERSION` in `scripts/service-worker-asset.ts`
creates fresh active app-shell caches and is the current lightweight way to
make existing clients notice an app-shell migration. The build injects that
epoch into the stable `/service-worker.js` output. Prior generations are
retired only after the page/worker readiness handshake confirms that no live
tab still needs them (or when activation sees no live window clients). It still
does not create a guaranteed instant reload for every active/background client.

`npm run guard:sw-cache-version` enforces this migration boundary for committed
PWA runtime changes. Include the bump, with the product patch set to the new
epoch and its mirrors, in the feature commit when practical. A
separate bump commit is also valid if it lands before push and the final
committed `HEAD` passes `npm run build:checked`; the guard passes once the latest
bump covers the resulting app tree. Repository-only documents such as `README.md`,
`CONTRIBUTING.md`, `docs/**`, and `cloudflare/*ops.md`, plus Worker-only and
test-only changes that do not advance product SemVer or its browser admin
mirror, do not require a bump. A Worker module that browser code imports, such
as `cloudflare/app-build-floor-contract.ts` or
`cloudflare/pro-room-receipt-timing.ts`, is compiled into the App bundle and
does require one; the guard derives these files from the value-import graph of
`src/`, `browser/`, `index.html`, and the public `.workshop` pages at both ends
of the checked range. The `vite.config.ts` helpers that change the emitted App,
`scripts/browser-target.ts`, `scripts/locale-recovery-assets.ts`,
`scripts/button-colors.mts`, and `scripts/auxiliary-browser-assets.ts` (it
emits the screensaver page), also require one. Files under `public/**` and the
production `.workshop/{landing,privacy,terms,faq,developers,translate,sitemap,status}/**` trees are App
artifact inputs and do require a covering bump. Merging a `main` that already
carries a newer epoch is not a bump: runtime changes of the branch still need
their own after that merge. The guard reads committed
first-parent `HEAD`, not the working tree, so run `npm run build:checked` after
the final bump commit and before pushing. A build performed before that commit
does not replace this check; the normal procedure builds once after committing.
The check
intentionally fails on a shallow clone because it cannot prove where the latest
bump occurred, so the CI candidate build and release deployment checkout must
retain full git history (`fetch-depth: 0`).

## Emergency Hotfix

Use this when stale clients are likely to keep hitting a severe bug.

1. Make the minimal code fix.
2. Bump `SERVICE_WORKER_CACHE_VERSION` in `scripts/service-worker-asset.ts`.
3. Set the product patch to that new epoch (the next number in §1 of the
   [release record](release-record.md)) with every required mirror, as defined
   by [release versioning](release-versioning.md).
4. Run the repository's non-E2E verification baseline:

   ```bash
   npm run typecheck
   npm run lint
   npm run format:check
   npm test
   npm run check:workers
   npm run build:checked
   ```

5. Commit on a hotfix branch, merge a reviewed pull request into `main`, and
   wait for its exact-SHA CI candidate. If the incident cannot wait for that
   path, use the separately guarded
   [local emergency deployment](#local-emergency-deployment) rather than
   silently bypassing review.
6. Run the `Production Release` workflow for the affected scope.
7. After Cloudflare deploys, verify:
   - fresh production load
   - an already-open production tab
   - service-worker update dialog or cooldown behavior
   - the specific broken scenario

Do not add a forced reload mechanism casually. There is no current production broadcast infrastructure for forced reloads, and forcibly reloading active audio/session clients can be worse than letting the service-worker update flow handle it. To keep builds that are too old out of rooms, use the [App build floor](#app-build-floor), which refuses their new entries instead of reloading anyone.

## App Build Floor

The App build floor (forced update, App 9.0.14; record RO-50 in the
[resource ownership registry](design/resource-ownership-registry.md), evidence in the
[train report](design/forced-update-9-0-14-2026-10-25.md)) refuses new room entries
from App builds below a minimum: the Signaling Worker refuses a `host-auth` or `guest-auth` whose
`appBuild` is lower (a missing one counts as 0), and the PRO front door refuses bootstrap,
sessions and presence entry. Open sessions are never closed. The build number is the
service-worker cache epoch (`v787` is build 787; see
[release versioning](release-versioning.md#app-build-number-and-floor)). The control object
enforces the lower of the stored floor and the live App build that the App Worker reports every
minute, and nothing once that report is five minutes old, so the enforced floor never stays above
the App that is live. Refused 9.0.14+ pages, and 9.0.14+ pages that read a higher floor at start
or on return to the foreground, show the update dialog without Later; older builds show their
generic error and recover when reopened.

Change it only through GitHub Actions. No secret or owner credential is involved: the App
Worker's ops route accepts only a GitHub OIDC token of this workflow or the Production Release
on `main`, named by the token's `workflow_ref`. Both jobs run their own steps; a token minted
inside a reusable workflow (such as the release's recovery job) is refused. Whoever may dispatch
workflows on this repository (in the GitHub UI or with `gh`) can read, set and lower it; nobody
enters a password or token.

```bash
gh workflow run app-build-floor.yml --ref main -f action=status
gh workflow run app-build-floor.yml --ref main -f action=check
gh workflow run app-build-floor.yml --ref main -f action=set -f min_app_build=<build> -f reason="<why>"
gh workflow run app-build-floor.yml --ref main -f action=lower -f min_app_build=<build> -f reason="<why>"
```

- `set` never goes above the live App build, and `lower` to 0 turns the floor off. Each change
  is verified end to end (the status, the PRO and Signaling refusal of build N-1, an App cron
  report newer than the change, and the page's client read within the edge-cache lifetime plus
  30 seconds) and ends with one summary line for section 1 of the
  [release record](release-record.md). A `lower` is fail-safe for its verification, so a missing
  cron report after it only leaves a warning; a `set` or raise without one fails. It is not safe
  for PRO rooms in every state: once the PRO Worker that first sends PRO snapshot schemaVersion 2
  is live, a `lower` below 795 on its own admits builds that refuse every schemaVersion 2 answer,
  so it runs only as step (3) of that Worker's bullet below, after the PRO step. The admin
  dashboard can only lower the floor. The Signaling check proves only the refusal of build N-1,
  not the admission of build N; the PRO check proves both.
- The workflow shares the Production Release concurrency group. Never dispatch it while a release
  is running or queued: GitHub keeps one pending run per group, and a newly queued run cancels
  the pending one. Take the run ID from
  `gh run list --workflow app-build-floor.yml --branch main --event workflow_dispatch --limit 1 --json databaseId,createdAt,status`
  only when its `createdAt` is later than the dispatch. Afterwards read
  `gh run view <run-id> --json conclusion`; `cancelled` means the run was replaced and nothing ran.
  A workflow `lower` therefore cannot run while a Production Release holds the group (its deploy
  job may take up to 240 minutes). If GitHub Actions is unavailable, or a Production Release is
  running or queued, the owner lowers the floor in the admin dashboard (Maintenance, App build
  floor panel, lower only). Below 795 such a lower carries the PRO caveat at the end of the next
  bullet.
- A `set` changes the floor first and verifies it afterwards, so a run that does not end in
  success can leave the new floor stored and enforced. Read
  `curl -s https://musixquare.com/api/app-build-floor`. If the stored floor is the target and the
  failure was transient (a rate limit, a late cron report, a cached client read), dispatch the
  same `set` again; with the floor already stored it only verifies. If the PRO front door refused
  the target build or Signaling misbehaved (for example the Signaling smoke below refused a host),
  `lower` at once and investigate: to 0 for the first floor, and for any later raise to the
  previous verified floor, not to 0. That is the value stored before the raise as its last
  successful run proved it, normally a same-value `set` just before the raise. A `lower` proves
  only what holds at the effective floor N of that moment, which may be below its target: the PRO
  front door refuses build N-1 and admits build N, and Signaling refuses build N-1 (at 0, only a
  PRO admission). It never proves that Signaling admits a host. So once it succeeds, run the
  Signaling smoke of the first floor again: both rooms must admit their host and guest, and
  `legacyCompatibility.refusedBelowAppBuildFloor` must equal the lowered floor (retry once after
  a transient 502 or 503). Lower to 0 only when a host is still refused or that `lower` run fails.
  If the hosts are admitted but that value is not the lowered floor (for example
  `admittedWithoutAppBuild`), do not lower to 0: read the status again (the effective floor and
  the App report's `reportedAt`) and run the smoke again. That answer comes from a window in which
  the effective floor is 0 (an App report more than five minutes old, or a failed floor read in a
  new isolate). If the App report has stopped, fix that first and keep the lowered floor: lowering
  to 0 would leave the cause in place and the floor off after the reports return. Once the PRO
  Worker that first sends PRO snapshot schemaVersion 2 is live, any `lower` below 795 (0
  included) also admits builds that refuse every schemaVersion 2 answer, so their PRO rooms
  break: do step (1) of that Worker's bullet below first, or record the owner's choice to accept
  that.
- A release that needs a floor sets the Production Release input `raise_app_build_floor` (target
  `app` or `all`). The raise runs only after the commit marker, and only to this release's build
  when that build is the live App. If it fails, the release stays committed and is not rolled
  back; rerun `set` with the standalone workflow. Later raises need no separate owner approval
  (owner decision 2026-10-25): the release that needs one sets the input. That raise does not fit
  a release that stops sending a field or marker that older builds the current floor admits still
  require, or starts sending a shape they cannot read: it comes only after the release's App
  deploy, App smokes and commit marker, and only to the release's own build, which is higher than
  needed and shows the update dialog without Later to every build in between. Raise the floor for
  such a release beforehand with a standalone `set` to the oldest build that copes, then run the
  Signaling admission smoke of the first floor below: both rooms must admit their host and guest,
  and `legacyCompatibility.refusedBelowAppBuildFloor` must equal the new floor (`appBuild.build`
  is the live build and may be higher). If that `set` or the smoke fails, the `set` bullet above
  applies, not the first floor's `lower` to 0: after a transient failure dispatch the same `set`
  again; otherwise `lower` to the last verified floor (the value the same-value `set` just before
  proved) and run the smoke again, and lower to 0 only if a host is still refused or that `lower`
  run fails. Dispatch the release with `raise_app_build_floor` false
  (old-version removal train 3, 9.0.22, sets 789 first).
- A Production Release with target `pro-room` or `all` checks the floor before it changes
  anything: its step "Check the App build floor the PRO Worker requires" runs after the
  partial-release dependency compatibility check and before the recovery checkpoint, so a stop
  changes nothing and starts no recovery. The step checks the floor once, at that moment; nothing
  later in the release checks it again. `MXQR_PRO_ROOM_REQUIRED_APP_BUILD` on that step names
  the App build that the PRO Worker on `main` requires of every client. The value lives in
  `.github/workflows/release.yml`, outside every runtime path list, so writing or clearing it never
  changes a release target; while it is empty the step only logs that nothing is required.
  Otherwise the release continues only when the public status shows both the stored and the
  effective floor at that build or above. The step reads an unreadable status again for 30
  seconds. It waits only while the stored floor reaches the value but the effective floor is 0
  (no App report for five minutes): then it waits up to 3 minutes for a new App report, and a
  status still unreadable or an effective floor still 0 then stops the release. After such a
  stop, dispatch again once the status shows a fresh `reportedAt` from the next App report
  (every minute). If the stopped App report or the unreadable status needs a repair that ships
  with target `pro-room` or `all`, that repair pull request clears the
  value (a lower value cannot pass while the effective floor is 0); once the status shows both
  floors at the required build again, a small tooling pull request writes it back while the PRO
  Worker still requires it. An `app` release does not run the step. A stored or a non-zero
  effective floor below the value does not pass by waiting: do not clear the value then unless
  the same pull request also ends the requirement; otherwise the PRO Worker ships with a
  requirement that the floor does not enforce. A local emergency deployment of `pro-room` or
  `all-workers` (`scripts/emergency-deploy.mts`) does not run this check. While the value in
  `release.yml` is set, read the public App build floor status first
  (`curl -s https://musixquare.com/api/app-build-floor`) and go ahead only when both
  `minAppBuild` and `effectiveMinAppBuild` reach the value. The change that started sending PRO
  snapshot schemaVersion 2 wrote 795, and 9.0.25, the App that stops reading schemaVersion 1,
  cleared it again: from then on a repair after an App rollback below 795 ships schemaVersion 2
  as is and raises the floor right after it (see the 9.0.25 bullet below), so the check would
  only stop that repair.
- First floor (owner decision 2026-10-25): the App 9.0.14 release ships with the floor at 0 and
  `raise_app_build_floor` false. Once its smokes and public assets are verified, run `status`
  (the live App build is the released one and the App report is fresh), then `check` (the OIDC
  path end to end, no change), then `set` with the released build and a reason. Read each run's
  conclusion before the next dispatch. Right after the `set` succeeds, prove that Signaling admits
  the released build: from a checkout of the released main SHA, run `npm run smoke:live:signaling`
  without `MXQR_EXPECTED_SIGNALING_VERSION` (no credentials). It must end with `ok` true,
  `appBuild.build` equal to the floor, both rooms admitting their host and guest, and
  `legacyCompatibility.refusedBelowAppBuildFloor` equal to the floor. Like the
  release smoke it opens two smoke rooms in production. If a host is refused, run `lower` to 0 at
  once; retry once after a transient 502 or 503.
- Recording: the summary line of a `set`, `lower` or release raise goes into the "최소 앱 빌드"
  (minimum App build) row of section 1 of the release record. A release copies it while
  overwriting section 1; a standalone change between releases updates that row in a small record
  pull request and adds no release-history row (it is not a deployment). The first floor's record
  (the release's deployment record pull request if it is still open, otherwise a small record
  pull request) also removes the release record's first-floor open item in section 2, citing the
  `set` run ID, and moves known-accepted #13 to Retired Risks with that evidence. It still adds no
  release-history row.
- Automated failed-release recovery needs no floor step. Raises happen only after a commit marker
  or through the standalone workflow, both in the release concurrency group, and the dashboard
  only lowers, so the automation alone never leaves the stored floor above the App build of a
  recovery checkpoint. The stored floor exceeds a checkpoint App only after a person rolled the
  App back below it by CLI or in the dashboard without `lower`. Even then the enforced floor is
  clamped to the reported live build within one minute (or turns off within five minutes for an
  App older than 9.0.14, which never reports), and the drift audit flags the stored value.
- Before a CLI rollback of the App to a build under the stored floor, run `lower` to that build
  first (0 for a build older than 9.0.14, which has no floor routes and never reports) and wait
  for that run to succeed; the CLI rollback block under [Rollback](#rollback) carries the line.
  No script enforces it. Otherwise new entries of that build are refused until the next App
  report: up to one minute, or up to five minutes for a build older than 9.0.14. A Cloudflare
  dashboard rollback cannot be guarded; the report clamps the enforced floor the same way, and
  `lower` or a roll forward lifts the stored value while an App of 9.0.14 or later is live.
- A local emergency `app` or `all-workers` deployment reads the public status first and stops
  when the local build is below the stored floor, naming the `lower` command. When the status
  cannot be read it warns and continues.
- Never roll the Signaling Worker back below 9.0.14 while an App of 9.0.14 or later is live: an
  older Signaling Worker refuses every `host-auth` that carries `appBuild`. Roll the App back
  first, as automated recovery already does. If the 9.0.14 release itself fails after its App
  deploy, automated recovery rolls the App back to 9.0.13 and then Signaling below 9.0.14. A
  9.0.14 tab opened in that window cannot create a Standard room or reconnect as host
  (`HOST_AUTH_FIRST_FRAME_INVALID`) until it applies the update dialog back to the restored App
  (v786). Guests are not affected: the older guest validator ignores the extra key.
- Once a Signaling Worker that no longer advertises the peer-open markers is live (9.0.22,
  old-version removal train 3), an emergency recovery that takes the App below 9.0.15 rolls
  Signaling back first, in this order only: (1) Signaling to the version in that release's
  recovery checkpoint (9.0.14 or later, which still advertises them), (2) `lower` to the target
  build (787 for 9.0.14, 0 for an older App), (3) the App. Rolling Signaling back first loses
  nothing: an App of 9.0.15 or later reads none of the markers, and every Signaling Worker of
  9.0.14 or later accepts a first offer and answer without `iceRestartVersion`. Rolling the App
  back first lets a 9.0.14 tab opened in between meet the newer Signaling Worker: its Remote
  Share uploads fail with `REMOTE_SHARE_UPLOAD_ASSERTION_UNAVAILABLE`, and its host liveness
  probe and PIN membership choice are off. The App-first rule above applies only when Signaling
  itself goes below 9.0.14. Once the PRO Worker that first sends PRO snapshot schemaVersion 2
  is live, the PRO step of the next bullet comes before step (1). The 9.0.845 Signaling Worker
  (`e3f167c8`) does not advertise the markers either, so step (1) still goes to the 9.0.22
  release's checkpoint version (`d212819f`), not to the 9.0.845 release's checkpoint (`36579bdf`,
  the 9.0.22 Signaling Worker, which does not advertise them). The 9.0.850 Signaling Worker
  (`3df766b9`, the `all` release of merge `3682d6d7` (#657)) does not advertise them either, and
  its release's checkpoint is the 9.0.845 Signaling Worker (`e3f167c8`), so step (1) still goes
  to `d212819f`. The 9.0.851 Signaling Worker (`8a03d9a3`, the `all` release of merge `49e8ad8b`
  (#659)) changes only the PRO clock reply and does not advertise the markers either; its
  release's checkpoint is the 9.0.850 Signaling Worker (`3df766b9`), so step (1) still goes to
  `d212819f`, and the 9.0.851 pairing ([Worker scope and order](#worker-scope-and-order)) puts its
  own Signaling step right after the step that takes the App below 9.0.851.
- Once the PRO Worker that first sends PRO snapshot schemaVersion 2 is live (the `pro-room`
  release of merge `0e5a9b87` (#528), Production Release 40901986997, which deployed PRO Worker
  version `ef882f7c` on 2026-10-30 at 00:30 KST after the floor reached 795; it stayed live
  until the PRO-only cleanup release after 9.0.25 replaced it, see the end of this bullet), an
  App rollback below 9.0.22 (build 795), the first
  build that reads that schema, runs only in this order: (1) the PRO Worker to the version in
  that release's recovery checkpoint (the 9.0.22 PRO Worker: 9.0.22 / v795, merge `71f5b96c`,
  PRO Worker version `6abc7131`), (2) when the App goes below 9.0.15,
  step (1) of the Signaling bullet above, (3) `lower` to the target build, (4) the App. Rolling
  the App back first breaks the PRO rooms of every page opened from then on: the enforced floor
  is the lower of the stored floor and the live App's report, so such a page is admitted and
  then refuses every schemaVersion 2 snapshot. The 9.0.22 PRO Worker sends schemaVersion 1
  again, names no start kind and answers a live LAN-direct share with a numeric
  `liveExpiresAt`, so an App below 795 also reads a share started under the newer Worker.
  While that newer Worker is live, never lower the floor below 795 except as step (3), after
  step (1): a `lower` on its own admits builds that refuse every schemaVersion 2 answer. An App
  report older than five minutes or a failed floor read in a new isolate has the same effect on
  PRO rooms as a `lower` to 0, because the effective floor is then 0 (accepted policy; see where
  the floor cannot filter in the
  [train report](design/phase5-5-r2-v2-send-2026-10-29.md#바닥-795와-이-릴리스가-기대는-것)).
  The fix is to restore the App report, not to lower the floor.
  Never restore the PRO Worker below the 9.0.22 PRO Worker by hand: the newer Worker stores the
  start kind `timingMode` in its pending transition and playback outbox records and a live
  LAN-direct `liveExpiresAt` as null, and an earlier Worker drops such a pending transition
  without a CANCEL (that start never happens and a loading indicator can stay until the next
  playback command), drops the whole outbox and ends such a share at the next system-audio
  generation. The automated recovery of that release returns to the 9.0.22 PRO Worker, which
  loads all of them; but its PRO room smoke reads none of the new shapes, so a defect in them
  passes the commit marker and needs step (1) by hand. Such a rollback has no Git provenance,
  so the next repair release uses target `all` (see the provenance paragraph under
  [Normal Hotfix](#normal-hotfix)), and that `all` gets no automated recovery for PRO,
  Signaling or the App: the missing provenance makes its forward-repair check true, so if it
  fails those three stay on the candidate and are repaired forward. Prepare the manual rollback
  before dispatching it. While `main` does not yet carry 9.0.25's change (the App that stops
  reading schemaVersion 1), after steps (1) to (4) the stored floor is below the 795
  that `MXQR_PRO_ROOM_REQUIRED_APP_BUILD` names, so that repair stops at its floor check. By
  default its pull request reverts the change that started sending schemaVersion 2 and clears
  the value in the same change (a low floor and schemaVersion 1 belong together); afterwards
  raise the floor to 795 again (a same-value `set`, `set` 795, `status` and the Signaling
  admission smoke) before schemaVersion 2 ships again. Otherwise the repair pull request lowers
  the value to the stored floor of that moment; the repair then sends schemaVersion 2 again,
  pages below 795 opened in between see `INVALID_RESPONSE` in PRO rooms, and right after the
  repair the floor goes back to 795 and the value is written back. While the stored floor stays
  below 795 after such a rollback and the App on `main` still reads schemaVersion 1, never
  clear the value alone: the repair would then send schemaVersion 2 under a floor that admits
  builds that cannot read it (the general rule for a stored floor below the value, above). The
  other clears stay as they are: the exit for a stopped App report or an unreadable status
  above, and the release that stops the App accepting schemaVersion 1 (9.0.25). Once 9.0.25 is
  live, do not follow this bullet's order literally: the merged order of the next bullet
  replaces it. Now that the 9.0.851 Signaling Worker is live, that merged order also has the
  9.0.851 Signaling step right after its step (1) (see the end of the next bullet). The
  repair is keyed on `main`, not on what is live: once 9.0.25's change is
  merged, the repair is the one in the next bullet even if 9.0.25 did not stay live (a failed
  `app` run's automated recovery returns the App to its checkpoint, but `main` keeps an App that
  reads only schemaVersion 2 and an empty value, so the check stops nothing and this bullet's
  default pull request would ship that App with a PRO Worker that sends schemaVersion 1).
  The first schemaVersion 2 PRO Worker stayed live until the PRO-only cleanup release after
  9.0.25 (the `pro-room` release of merge `683074bc` (#537), Production Release 41044220520,
  which deployed PRO Worker version `e7657f88` on 2026-10-30 at 19:56 KST) replaced it. The
  PRO-only cleanup Worker (`e7657f88`) no longer reads the 2999 ms zero-start deadline of a
  transition stored before schemaVersion 2 and its CORS allow list no longer names the two retired
  opt-in headers, but it still sends schemaVersion 2 and writes the same records byte for byte. So
  what this bullet and the next say while the first schemaVersion 2 PRO Worker is live holds while
  the PRO-only cleanup Worker (`e7657f88`) is live, the first schemaVersion 2 PRO Worker
  (`ef882f7c`) is the cleanup release's recovery checkpoint and stays the floor for a manual PRO
  rollback, and the PRO steps of both orders still go to the 9.0.22 PRO Worker.
  The PRO-only cleanup Worker stayed live until 9.0.845 (the `all` release of merge `8bf07f29`
  (#646), Production Release 45865175393, which deployed PRO Worker version `6ec2b944` on 2026-11-27
  at 02:11 KST) replaced it. Its changed PRO paths are only the service-control object (a status page
  note role for a third named object), the shared maintenance module and the admin metrics D1
  baseline; its room code is the cleanup Worker's, so it still sends schemaVersion 2 and writes the
  same records. What this bullet and the next say while the cleanup Worker is live therefore holds
  while the 9.0.845 PRO Worker is live, the cleanup Worker (`e7657f88`) is the 9.0.845 release's PRO
  recovery checkpoint, `ef882f7c` stays the floor for a manual PRO rollback, and the PRO steps of
  both orders still go to the 9.0.22 PRO Worker.
  The 9.0.845 PRO Worker stayed live until 9.0.850 (the `all` release of merge `3682d6d7` (#657),
  Production Release 46556005830, which deployed PRO Worker version `8eca2c6c` on 2026-12-01 at
  10:48 KST) replaced it. Its changed PRO paths are only the maintenance gate (in-session PRO
  traffic is served from the isolate's last known maintenance state when the shared read fails or
  is late), the clock reply's arrival and send stamps and more diagnostic reasons; its room code
  does not change, so it still sends schemaVersion 2 and writes the same records. What this bullet
  and the next say while the 9.0.845 PRO Worker is live therefore holds while the 9.0.850 PRO
  Worker is live, the 9.0.845 PRO Worker (`6ec2b944`) is the 9.0.850 release's PRO recovery
  checkpoint, `ef882f7c` stays the floor for a manual PRO rollback, and the PRO steps of both
  orders still go to the 9.0.22 PRO Worker.
  The 9.0.850 PRO Worker stayed live until 9.0.851 (the `all` release of merge `49e8ad8b` (#659),
  Production Release 46846309818, which deployed PRO Worker version `83ed4157` on 2026-12-02 at
  18:00 KST) replaced it with the same runtime code (9.0.851 changed no PRO Worker path). What
  this bullet and the next say while the 9.0.850 PRO Worker is live therefore holds while the
  9.0.851 PRO Worker is live, the 9.0.850 PRO Worker (`8eca2c6c`) is the 9.0.851 release's PRO
  recovery checkpoint, `ef882f7c` stays the floor for a manual PRO rollback, and the PRO steps
  of both orders still go to the 9.0.22 PRO Worker.
- Once 9.0.25 (build 798), the App that no longer reads PRO snapshot schemaVersion 1, is live
  (the `app` release of merge `b8ae59e7` (#532), Production Release 40964572017, which deployed
  App version `b4e8fc56` on 2026-10-30 at 07:18 KST after the PRO Worker of the previous bullet;
  9.0.26 replaced it, see the end of this bullet), never roll the PRO Worker back below the PRO
  Worker that first sends schemaVersion 2 (version `ef882f7c`) by hand. This holds after an App
  rollback too: a 9.0.25 tab stays open until it reloads. Under an earlier PRO Worker such a tab
  refuses every snapshot answer with `INVALID_RESPONSE`, refuses a live LAN-direct share's numeric
  `liveExpiresAt` and with it the room's whole heartbeat reply, and starts every COMMIT that
  names no start kind as a scheduled control (playback does not stop). If the PRO Worker must go
  back anyway, run only this order: (1) the App to the version in the 9.0.25 release's recovery
  checkpoint (the App live just before it, 9.0.22 or later, which reads both schemas; no
  `lower` while the floor was 795, and a `lower` to its build first since 9.0.851 raised the
  floor to 851), (2) the PRO Worker to the 9.0.22 PRO Worker (`6abc7131`;
  never below it, as the previous bullet says). Open 9.0.25 tabs then break in PRO rooms until
  they reload. An App rollback below 9.0.22 (build 795) after 9.0.25 runs only in this merged
  order: (1) the App to that checkpoint version, (2) the PRO Worker to the 9.0.22 PRO Worker,
  (3) when the App goes below 9.0.15, step (1) of the Signaling bullet above, (4) `lower` to the
  target build, (5) the App to the target build. After step (1) the state is the one before
  9.0.25, so steps (2) to (5) are the previous bullet's order; when the target is the checkpoint
  App, step (1) is the whole rollback. Rolling the PRO Worker back first sends schemaVersion 1
  while 9.0.25 is live, so open 9.0.25 tabs and newly opened pages all see `INVALID_RESPONSE` in
  PRO rooms; rolling the App below 795 first breaks newly opened pages as the previous bullet
  says. Step (2) has no Git provenance, so the next repair release uses target `all`, again
  without automated recovery for PRO, Signaling or the App. That repair keeps sending
  schemaVersion 2: the App on `main` reads only schemaVersion 2, so reverting the change that
  sends it would break every PRO room. A repair that goes back to sending schemaVersion 1 also
  reverts 9.0.25's App change. Right after the repair, raise the floor to 795 again (a
  same-value `set` at the stored floor of that moment, `set` 795, `status` and the Signaling
  admission smoke); `set` cannot go above the live App, so this cannot happen before the repair,
  and pages below 795 opened in between see `INVALID_RESPONSE` in PRO rooms. Since 9.0.851
  raised the floor to 851, once the repair is live raise it back to 851 as well (`set` 851,
  `status` and the Signaling admission smoke): pages below 9.0.851 have no PRO clock under the
  repair's Signaling Worker (see [Worker scope and order](#worker-scope-and-order)).
  `MXQR_PRO_ROOM_REQUIRED_APP_BUILD` is empty from 9.0.25 on, so the floor check does not stop
  that repair. The PRO Worker's load-time conversion of a stored numeric LAN-direct
  `liveExpiresAt` to null stays in every later PRO Worker: a room not loaded since keeps the
  number, and a 9.0.25 tab would drop that room's heartbeat replies. 9.0.25 stayed live until
  9.0.26 (build 799, the `app` release of merge `cbbc56d9` (#534), Production Release
  41001009672, which deployed App version `b8dc4281` on 2026-10-30 at 13:08 KST) replaced it.
  9.0.26 does not read schemaVersion 1 either, so what this bullet says of 9.0.25 and its tabs
  holds for 9.0.26 and its tabs, and step (1) of both orders still goes to the 9.0.25 release's
  checkpoint App (9.0.24, `dd820d37`), not to the 9.0.26 release's checkpoint App (9.0.25,
  `b4e8fc56`, which reads only schemaVersion 2). 9.0.26 stayed live until 9.0.27 (build 800, the
  `app` release of merge `23f29283` (#536), Production Release 41115623163, which deployed App
  version `e3457d38` on 2026-10-31 at 04:31 KST) replaced it. 9.0.27 does not read schemaVersion 1
  either, so the same holds for 9.0.27 and its tabs, and step (1) of both orders does not go to
  the 9.0.27 release's checkpoint App (9.0.26, `b8dc4281`, which reads only schemaVersion 2).
  9.0.27 stayed live until 9.0.28 (build 801, the `app` release of merge `aa7baad5` (#545),
  Production Release 41160043955, which deployed App version `89ad188d` on 2026-10-31 at 11:29
  KST) replaced it. 9.0.28 does not read schemaVersion 1 either, so the same holds for 9.0.28 and
  its tabs, and step (1) of both orders does not go to the 9.0.28 release's checkpoint App
  (9.0.27, `e3457d38`, which reads only schemaVersion 2). 9.0.28 stayed live until 9.0.29 (build
  802, the `app` release of merge `c4667abc` (#548), Production Release 41210993444, which
  deployed App version `f9c684cb` on 2026-10-31 at 23:39 KST) replaced it. 9.0.29 does not read
  schemaVersion 1 either, so the same holds for 9.0.29 and its tabs, and step (1) of both orders
  does not go to the 9.0.29 release's checkpoint App (9.0.28, `89ad188d`, which reads only
  schemaVersion 2). 9.0.29 stayed live until 9.0.30 (build 803, the `app` release of merge
  `3c098e9d` (#550), Production Release 41237978646, which deployed App version `50e0527d` on
  2026-11-01 at 05:17 KST) replaced it. 9.0.30 does not read schemaVersion 1 either, so the same
  holds for 9.0.30 and its tabs, and step (1) of both orders does not go to the 9.0.30 release's
  checkpoint App (9.0.29, `f9c684cb`, which reads only schemaVersion 2). 9.0.30 stayed live until
  9.0.31 (build 804, the `app` release of merge `ba28943e` (#555), Production Release
  41315218029, which deployed App version `dff554a2` on 2026-11-01 at 23:17 KST) replaced it.
  9.0.31 does not read schemaVersion 1 either, so the same holds for 9.0.31 and its tabs, and step
  (1) of both orders does not go to the 9.0.31 release's checkpoint App (9.0.30, `50e0527d`, which
  reads only schemaVersion 2). 9.0.31 stayed live until 9.0.32 (build 805, the `app` release of
  merge `3ea689b9` (#557), Production Release 41347347201, which deployed App version `e19b7085`
  on 2026-11-02 at 05:34 KST) replaced it. 9.0.32 does not read schemaVersion 1 either, so the
  same holds for 9.0.32 and its tabs, and step (1) of both orders does not go to the 9.0.32
  release's checkpoint App (9.0.31, `dff554a2`, which reads only schemaVersion 2). 9.0.32 stayed
  live until 9.0.33 (build 806, the `app` release of merge `4faf38d9` (#560), Production Release
  41386906358, which deployed App version `047e6f68` on 2026-11-02 at 13:12 KST) replaced it.
  9.0.33 does not read schemaVersion 1 either, so the same holds for 9.0.33 and its tabs, and step
  (1) of both orders does not go to the 9.0.33 release's checkpoint App (9.0.32, `e19b7085`, which
  reads only schemaVersion 2). 9.0.33 stayed live until 9.0.34 (build 807, the `app` release of
  merge `cd8eaf47` (#563), Production Release 41443521522, which deployed App version `b5278b0b`
  on 2026-11-02 at 21:20 KST) replaced it. 9.0.34 does not read schemaVersion 1 either, so the
  same holds for 9.0.34 and its tabs, and step (1) of both orders does not go to the 9.0.34
  release's checkpoint App (9.0.33, `047e6f68`, which reads only schemaVersion 2). 9.0.34 stayed
  live until 9.0.35 (build 808, the `app` release of merge `cfa81bdc` (#565), Production Release
  41597588008, which deployed App version `6bba4c8e` on 2026-11-03 at 16:40 KST) replaced it.
  9.0.35 does not read schemaVersion 1 either, so the same holds for 9.0.35 and its tabs, and step
  (1) of both orders does not go to the 9.0.35 release's checkpoint App (9.0.34, `b5278b0b`, which
  reads only schemaVersion 2). 9.0.35 stayed live until 9.0.36 (build 809, the `app` release of
  merge `6f9cf6f8` (#567), Production Release 41643392133, which deployed App version `385d84fe`
  on 2026-11-03 at 22:22 KST) replaced it. 9.0.36 does not read schemaVersion 1 either, so the
  same holds for 9.0.36 and its tabs, and step (1) of both orders does not go to the 9.0.36
  release's checkpoint App (9.0.35, `6bba4c8e`, which reads only schemaVersion 2). 9.0.36 stayed
  live until 9.0.37 (build 810, the `app` release of merge `d1665230` (#570), Production Release
  41775435927, which deployed App version `80534771` on 2026-11-04 at 13:51 KST) replaced it.
  9.0.37 does not read schemaVersion 1 either, so the same holds for 9.0.37 and its tabs, and step
  (1) of both orders does not go to the 9.0.37 release's checkpoint App (9.0.36, `385d84fe`, which
  reads only schemaVersion 2). 9.0.37 stayed live until 9.0.38 (build 811, the `app` release of
  merge `9e62c26c` (#572), Production Release 41913839299, which deployed App version `984397d9`
  on 2026-11-05 at 06:14 KST) replaced it. 9.0.38 does not read schemaVersion 1 either, so the
  same holds for 9.0.38 and its tabs, and step (1) of both orders does not go to the 9.0.38
  release's checkpoint App (9.0.37, `80534771`, which reads only schemaVersion 2). 9.0.38 stayed live
  until 9.0.39 (build 812, the `app` release of merge `5b3cfcb0` (#574), Production Release
  42026274351, which deployed App version `4cf5e560` on 2026-11-05 at 21:22 KST) replaced it.
  9.0.39 does not read schemaVersion 1 either, so the same holds for 9.0.39 and its tabs, and step
  (1) of both orders does not go to the 9.0.39 release's checkpoint App (9.0.38, `984397d9`, which
  reads only schemaVersion 2). 9.0.39 stayed live until 9.0.40 (build 813, the `app` release of
  merge `b44cbbfb` (#576), Production Release 42170829938, which deployed App version `e61f7de9` on
  2026-11-06 at 14:53 KST) replaced it. 9.0.40 does not read schemaVersion 1 either, so the same
  holds for 9.0.40 and its tabs, and step (1) of both orders does not go to the 9.0.40 release's
  checkpoint App (9.0.39, `4cf5e560`, which reads only schemaVersion 2). 9.0.40 stayed live until
  9.0.41 (build 814, the `app` release of merge `91f6bb0c` (#579), Production Release 42852117870,
  which deployed App version `a89ade21` on 2026-11-11 at 01:14 KST) replaced it. 9.0.41 does not
  read schemaVersion 1 either, so the same holds for 9.0.41 and its tabs, and step (1) of both
  orders does not go to the 9.0.41 release's checkpoint App (9.0.40, `e61f7de9`, which reads only
  schemaVersion 2). 9.0.41 stayed live until 9.0.42 (build 815, the `app` release of merge
  `808d0d9d` (#581), Production Release 42948976516, which deployed App version `45dade96` on
  2026-11-11 at 11:55 KST) replaced it. 9.0.42 does not read schemaVersion 1 either, so the same
  holds for 9.0.42 and its tabs, and step (1) of both orders does not go to the 9.0.42 release's
  checkpoint App (9.0.41, `a89ade21`, which reads only schemaVersion 2). 9.0.42 stayed live until
  9.0.43 (build 818, the `app` release of merge `3b8ec6e3` (#583), Production Release 42971061565,
  which deployed App version `ce3d671f` on 2026-11-11 at 15:16 KST) replaced it. 9.0.43 does not
  read schemaVersion 1 either, so the same holds for 9.0.43 and its tabs, and step (1) of both
  orders does not go to the 9.0.43 release's checkpoint App (9.0.42, `45dade96`, which reads only
  schemaVersion 2). 9.0.43 stayed live until 9.0.44 (build 819, the `app` release of merge
  `3dd9d05d` (#586), Production Release 43007375910, which deployed App version
  `2af24151` on 2026-11-11 at 19:55 KST) replaced it. 9.0.44 does not read schemaVersion 1
  either, so the same holds for 9.0.44 and its tabs, and step (1) of both orders does not go to the
  9.0.44 release's checkpoint App (9.0.43, `ce3d671f`, which reads only schemaVersion 2). 9.0.44
  stayed live until 9.0.45 (build 820, the `app` release of merge `c4675c51` (#588), Production
  Release 43128370307, which deployed App version `1d5b0a8b` on 2026-11-12 at 09:38 KST)
  replaced it. 9.0.45 does not read schemaVersion 1 either, so the same holds for 9.0.45 and its
  tabs, and step (1) of both orders does not go to the 9.0.45 release's checkpoint App (9.0.44,
  `2af24151`, which reads only schemaVersion 2). 9.0.45 stayed live until 9.0.46 (build 821, the
  `app` release of merge `74d46d9e` (#590), Production Release 43162776905, which deployed App
  version `1f40c6de` on 2026-11-12 at 14:40 KST) replaced it. 9.0.46 does not read schemaVersion 1
  either, so the same holds for 9.0.46 and its tabs, and step (1) of both orders does not go to
  the 9.0.46 release's checkpoint App (9.0.45, `1d5b0a8b`, which reads only schemaVersion 2).
  9.0.46 stayed live until 9.0.47 (build 822, the `app` release of merge `4abbf312` (#592),
  Production Release 43554252266, which deployed App version `7e7ef536` on 2026-11-14 at 13:00 KST)
  replaced it. 9.0.47 does not read schemaVersion 1 either, so the same holds for 9.0.47 and its
  tabs, and step (1) of both orders does not go to the 9.0.47 release's checkpoint App (9.0.46,
  `1f40c6de`, which reads only schemaVersion 2).
  9.0.47 stayed live until 9.0.48 (build 823, the `app` release of merge `3b75753e` (#594),
  Production Release 43665977505, which deployed App version `2725ae79` on 2026-11-15 at 11:05 KST)
  replaced it. 9.0.48 does not read schemaVersion 1 either, so the same holds for 9.0.48 and its
  tabs, and step (1) of both orders does not go to the 9.0.48 release's checkpoint App (9.0.47,
  `7e7ef536`, which reads only schemaVersion 2).
  9.0.48 stayed live until 9.0.49 (build 824, the `app` release of merge `1b1b672e` (#597),
  Production Release 43691535297, which deployed App version `defaf685` on 2026-11-15 at 16:50 KST)
  replaced it. 9.0.49 does not read schemaVersion 1 either, so the same holds for 9.0.49 and its
  tabs, and step (1) of both orders does not go to the 9.0.49 release's checkpoint App (9.0.48,
  `2725ae79`, which reads only schemaVersion 2).
  9.0.49 stayed live until 9.0.50 (build 825, the `app` release of merge `cbce861f` (#599),
  Production Release 43732082611, which deployed App version `947a0403` on 2026-11-16 at 00:52 KST)
  replaced it. 9.0.50 does not read schemaVersion 1 either, so the same holds for 9.0.50 and its
  tabs, and step (1) of both orders does not go to the 9.0.50 release's checkpoint App (9.0.49,
  `defaf685`, which reads only schemaVersion 2).
  9.0.50 stayed live until 9.0.51 (build 826, the `app` release of merge `f0369f67` (#601),
  Production Release 43804988699, which deployed App version `2e265903` on 2026-11-16 at 13:37 KST)
  replaced it. 9.0.51 does not read schemaVersion 1 either, so the same holds for 9.0.51 and its
  tabs, and step (1) of both orders does not go to the 9.0.51 release's checkpoint App (9.0.50,
  `947a0403`, which reads only schemaVersion 2).
  9.0.51 stayed live until 9.0.52 (build 827, the `app` release of merge `d363de7e` (#603),
  Production Release 43856001203, which deployed App version `2d9bd678` on 2026-11-16 at 20:16 KST)
  replaced it. 9.0.52 does not read schemaVersion 1 either, so the same holds for 9.0.52 and its
  tabs, and step (1) of both orders does not go to the 9.0.52 release's checkpoint App (9.0.51,
  `2e265903`, which reads only schemaVersion 2).
  9.0.52 stayed live until 9.0.53 (build 828, the `app` release of merge `9fb7c8a8` (#605),
  Production Release 43914550117, which deployed App version `b7d3fede` on 2026-11-17 at 02:08 KST)
  replaced it. 9.0.53 does not read schemaVersion 1 either, so the same holds for 9.0.53 and its
  tabs, and step (1) of both orders does not go to the 9.0.53 release's checkpoint App (9.0.52,
  `2d9bd678`, which reads only schemaVersion 2).
  9.0.53 stayed live until 9.0.829 (build 829, the `app` release of merge `1cd64575` (#607),
  Production Release 44017206355, which deployed App version `79634692` on 2026-11-17 at 13:29 KST)
  replaced it. 9.0.829 does not read schemaVersion 1 either, so the same holds for 9.0.829 and its
  tabs, and step (1) of both orders does not go to the 9.0.829 release's checkpoint App (9.0.53,
  `b7d3fede`, which reads only schemaVersion 2).
  9.0.829 stayed live until 9.0.831 (build 831, the `app` release of merge `0889df09` (#614), on
  top of 9.0.830's merge `eae02e89` (#613), which the owner held before its release, so 9.0.830
  never went live; Production Release 44368245447, which deployed App version `046b29c6` on
  2026-11-19 at 03:20 KST) replaced it. 9.0.831 does not read schemaVersion 1 either, so the same
  holds for 9.0.831 and its tabs, and step (1) of both orders does not go to the 9.0.831
  release's checkpoint App (9.0.829, `79634692`, which reads only schemaVersion 2).
  9.0.831 stayed live until 9.0.832 (build 832, the `app` release of merge `8fc3c7b7` (#618),
  Production Release 44647634158, which deployed App version `5d23f1ca` on 2026-11-20 at 09:42 KST
  although the run itself failed; Production Release 44671941713 released the same commit again as
  App version `d8f27952` at 13:06 KST) replaced it. 9.0.832 does not read schemaVersion 1 either,
  so the same holds for 9.0.832 and its tabs, and step (1) of both orders does not go to the first
  9.0.832 run's checkpoint App (9.0.831, `046b29c6`, which reads only schemaVersion 2).
  9.0.832 stayed live until 9.0.833 (build 833, the `app` release of merge `884015a0` (#621),
  Production Release 44780691557, which deployed App version `fedf9e18` on 2026-11-21 at 02:12 KST,
  its deploy job done at 02:13 KST) replaced it. 9.0.833 does not read schemaVersion 1 either, so
  the same holds for 9.0.833 and its tabs, and step (1) of both orders does not go to the 9.0.833
  release's checkpoint App (9.0.832, `d8f27952`, which reads only schemaVersion 2).
  9.0.833 stayed live until 9.0.834 (build 834, the `app` release of merge `79342cca` (#623),
  Production Release 44874793217, which deployed App version `60f18e96` on 2026-11-21 at 15:19 KST)
  replaced it. 9.0.834 does not read schemaVersion 1 either, so the same holds for 9.0.834 and its
  tabs, and step (1) of both orders does not go to the 9.0.834 release's checkpoint App (9.0.833,
  `fedf9e18`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.834 stayed live until 9.0.835 (build 835, the `app` release of merge `fbb96244` (#625),
  Production Release 44906980656, which deployed App version `3d0ce939` on 2026-11-21 at 22:06 KST)
  replaced it. 9.0.835 does not read schemaVersion 1 either, so the same holds for 9.0.835 and its
  tabs, and step (1) of both orders does not go to the 9.0.835 release's checkpoint App (9.0.834,
  `60f18e96`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.835 stayed live until 9.0.836 (build 836, the `app` release of merge `973c628d` (#628),
  Production Release 45090296610, which deployed App version `ef59bf3c` on 2026-11-23 at 09:44 KST)
  replaced it. 9.0.836 does not read schemaVersion 1 either, so the same holds for 9.0.836 and its
  tabs, and step (1) of both orders does not go to the 9.0.836 release's checkpoint App (9.0.835,
  `3d0ce939`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.836 stayed live until 9.0.837 (build 837, the `app` release of merge `dc14f512` (#630),
  Production Release 45132548035, which deployed App version `69ab8956` on 2026-11-23 at 16:40 KST)
  replaced it. 9.0.837 does not read schemaVersion 1 either, so the same holds for 9.0.837 and its
  tabs, and step (1) of both orders does not go to the 9.0.837 release's checkpoint App (9.0.836,
  `ef59bf3c`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.837 stayed live until 9.0.838 (build 838, the `app` release of merge `5f42e38e` (#632),
  Production Release 45208875211, which deployed App version `4a7d219a` on 2026-11-24 at 00:48 KST)
  replaced it. 9.0.838 does not read schemaVersion 1 either, so the same holds for 9.0.838 and its
  tabs, and step (1) of both orders does not go to the 9.0.838 release's checkpoint App (9.0.837,
  `69ab8956`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.838 stayed live until 9.0.839 (build 839, the `app` release of merge `97eb9857` (#634),
  Production Release 45309563620, which deployed App version `f6fcc094` on 2026-11-24 at 11:06 KST)
  replaced it. 9.0.839 does not read schemaVersion 1 either, so the same holds for 9.0.839 and its
  tabs, and step (1) of both orders does not go to the 9.0.839 release's checkpoint App (9.0.838,
  `4a7d219a`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.839 stayed live until 9.0.840 (build 840, the `app` release of merge `09071135` (#636),
  Production Release 45363941537, which deployed App version `3cbb451e` on 2026-11-24 at 18:21 KST)
  replaced it. 9.0.840 does not read schemaVersion 1 either, so the same holds for 9.0.840 and its
  tabs, and step (1) of both orders does not go to the 9.0.840 release's checkpoint App (9.0.839,
  `f6fcc094`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.840 stayed live until 9.0.841 (build 841, the `app` release of merge `d40e8c8a` (#638),
  Production Release 45520219367, which deployed App version `e1d00867` on 2026-11-25 at 09:45 KST)
  replaced it. 9.0.841 does not read schemaVersion 1 either, so the same holds for 9.0.841 and its
  tabs, and step (1) of both orders does not go to the 9.0.841 release's checkpoint App (9.0.840,
  `3cbb451e`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.841 stayed live until 9.0.842 (build 842, the `app` release of merge `4de95529` (#640),
  Production Release 45616984444, which deployed App version `e9533066` on 2026-11-25 at 21:48 KST)
  replaced it. 9.0.842 does not read schemaVersion 1 either, so the same holds for 9.0.842 and its
  tabs, and step (1) of both orders does not go to the 9.0.842 release's checkpoint App (9.0.841,
  `e1d00867`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.842 stayed live until 9.0.843 (build 843, the `app` release of `0ab75760` over PR #642 squash
  `15c37220`·`f4ad6c9d`, Production Release 45658210554, which deployed App version `a538064a` on
  2026-11-26 at 01:52 KST) replaced it. 9.0.843 does not read schemaVersion 1 either, so the same
  holds for 9.0.843 and its tabs, and step (1) of both orders does not go to the 9.0.843 release's
  checkpoint App (9.0.842, `e9533066`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.843 stayed live until 9.0.844 (build 844, the `app` release of merge `92d87503` (#644),
  Production Release 45676025961, which deployed App version `29659e35` on 2026-11-26 at 03:33 KST)
  replaced it. 9.0.844 does not read schemaVersion 1 either, so the same holds for 9.0.844 and its
  tabs, and step (1) of both orders does not go to the 9.0.844 release's checkpoint App (9.0.843,
  `a538064a`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.844 stayed live until 9.0.845 (build 845, the `all` release of merge `8bf07f29` (#646),
  Production Release 45865175393, which deployed App version `87e87f8c` on 2026-11-27 at 02:13 KST)
  replaced it. 9.0.845 does not read schemaVersion 1 either, so the same holds for 9.0.845 and its
  tabs, and step (1) of both orders does not go to the 9.0.845 release's checkpoint App (9.0.844,
  `29659e35`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.845 stayed live until 9.0.846 (build 846, the `app` release of merge `1f955f9c` (#648),
  Production Release 45964254315, which deployed App version `e8449371` on 2026-11-27 at 17:17 KST)
  replaced it; a dashboard secret change had redeployed the 9.0.845 code without a `git:` message as
  App version `b1e9a743` at about 17:03 KST. 9.0.846 does not read schemaVersion 1 either, so the
  same holds for 9.0.846 and its tabs, and step (1) of both orders does not go to the 9.0.846
  release's checkpoint App (9.0.845, `b1e9a743`, as inferred from the release log; it reads only
  schemaVersion 2).
  9.0.846 stayed live until 9.0.847 (build 847, the `app` release of merge `7a6d0cb9` (#650),
  Production Release 46148258737, which deployed App version `5bccc9fc` on 2026-11-28 at 22:12 KST)
  replaced it. 9.0.847 does not read schemaVersion 1 either, so the same holds for 9.0.847 and its
  tabs, and step (1) of both orders does not go to the 9.0.847 release's checkpoint App (9.0.846,
  `e8449371`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.847 stayed live until 9.0.848 (build 848, the `app` release of merge `eaaeba72` (#653),
  Production Release 46382972786, which deployed App version `aacd0b81` on 2026-11-30 at 17:37 KST)
  replaced it. 9.0.848 does not read schemaVersion 1 either, so the same holds for 9.0.848 and its
  tabs, and step (1) of both orders does not go to the 9.0.848 release's checkpoint App (9.0.847,
  `5bccc9fc`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.848 stayed live until 9.0.849 (build 849, the `app` release of merge `319f9d2d` (#655),
  Production Release 46436088690, which deployed App version `f36c1085` on 2026-11-30 at 23:12 KST)
  replaced it. 9.0.849 does not read schemaVersion 1 either, so the same holds for 9.0.849 and its
  tabs, and step (1) of both orders does not go to the 9.0.849 release's checkpoint App (9.0.848,
  `aacd0b81`, as inferred from the release log; it reads only schemaVersion 2).
  9.0.849 stayed live until 9.0.850 (build 850, the `all` release of merge `3682d6d7` (#657),
  Production Release 46556005830, which deployed App version `c74418c0` on 2026-12-01 at 10:50 KST
  with the other five Workers) replaced it. 9.0.850 does not read schemaVersion 1 either, so the
  same holds for 9.0.850 and its tabs, and step (1) of both orders does not go to the 9.0.850
  release's checkpoint App (9.0.849, `f36c1085`, as inferred from the release log; it reads only
  schemaVersion 2).
  9.0.850 stayed live until 9.0.851 (build 851, the `all` release of merge `49e8ad8b` (#659),
  Production Release 46846309818, which deployed App version `b564f6d7` on 2026-12-02 at 18:02 KST
  with the other five Workers) replaced it. 9.0.851 does not read schemaVersion 1 either, so the
  same holds for 9.0.851 and its tabs, and step (1) of both orders does not go to the 9.0.851
  release's checkpoint App (9.0.850, `c74418c0`, as inferred from the release log; it reads only
  schemaVersion 2). The stored floor is 851 since that release, so step (1) (the App to 9.0.24,
  build 797) needs a `lower` to 797 before it.
  9.0.851 stayed live until 9.0.852 (build 852, the `app` release of merge `0574f335` (#663),
  Production Release 46959551887, which deployed App version `14a2e592` on 2026-12-03 at 05:08 KST)
  replaced it. 9.0.852 does not read schemaVersion 1 either, so the same holds for 9.0.852 and its
  tabs, and step (1) of both orders does not go to the 9.0.852 release's checkpoint App (9.0.851,
  `b564f6d7`, as inferred from the release log; it reads only schemaVersion 2).
  Now that the 9.0.851 Signaling Worker (PRO clock reply version 2; see
  [Worker scope and order](#worker-scope-and-order)) is live (since 2026-12-02), the App and Signaling cross 9.0.851
  only together, so both orders of this bullet gain a Signaling step: right after step (1), which
  takes the App below 9.0.851, Signaling goes to the version in the 9.0.851 release's recovery
  checkpoint, before step (2) and any later step. Step (1) alone is then no longer a whole
  rollback, even when the target is the checkpoint App, and open 9.0.851 tabs need a reload. The
  merged order's step (3), the Signaling step below 9.0.15, keeps its place.
- The service-control object that holds the floor (`MusixquareServiceControl`) lives in the PRO
  Worker script; every other Worker binds it with `script_name = "musixquare-pro-room"`. Rolling
  the PRO Worker back below 9.0.14 therefore turns the floor off for every Worker, Signaling
  included: the older object answers 404 on the floor paths, which every reader takes as floor 0.
  The floor workflow and the admin panel cannot read or change the floor until the PRO Worker
  rolls forward, and the stored value comes back then.
- A raise does not close open sessions, but every Signaling Worker deployment restarts its Durable
  Objects and reconnects every Standard socket (Cloudflare-documented behaviour, not verified in
  this project), so the next release that deploys signaling after a raise turns below-floor rooms
  into refused reconnects at once (P2P keeps playing, the host can no longer admit anyone). The
  release that raises is not affected, because signaling deploys before the raise.
- The daily Operations Drift Audit fails when the stored floor is above the live App build that
  the App reports, or when a floor is on without a fresh App report. A 404 from a live App whose
  build is below the checked-out build (between merging the forced update train and releasing it,
  or after rolling the App back below it) is reported as manual-only, not as an error: that App
  never reports, so no floor is enforced.

## npm package

The terminal control tool is published to npm on its own path. A merge or a
`Production Release` never publishes it, and publishing it deploys nothing to
Cloudflare. The version rules are in
[release versioning](release-versioning.md#control-tool-package).
[`npm-publish.yml`](../.github/workflows/npm-publish.yml) runs by hand on `main`
only, in its own concurrency group. Mode `check` builds and tests the tarball.
Mode `stage` does the same and then uploads that tarball to npm's staging area.
Nothing becomes public until the owner approves it on npm with two-factor
authentication (2FA).

Only the owner can approve or reject a staged version, move a tag, deprecate,
unpublish, or change the trusted publisher and the package settings. These steps
need the owner's npm login and cannot run in the workflow. The owner runs
`npm login` just before the first `npm` command that needs it and `npm logout`
right after the last one, also when a step failed. Nobody else logs in, and no npm
token is created or stored. The workflow never logs in: npm trusts it through its
GitHub identity (OIDC). The `npm stage` commands need npm 11.15.0 or later.

### Check the commit to build

The workflow builds whatever `main` is when it starts, which can be newer than the
last release or the last merge of the package. That commit must meet both
conditions:

- Its own `main` push CI succeeded. Both modes check this first and stop when it
  failed or has not finished. The conclusion below only saves a run that would stop.
- Production runs its App and API. Nothing that feeds the App or a Worker changed
  after the live release. The workflow does not check this.

Check them immediately before the run whose tarball will be published:

```bash
git fetch origin main
sha="$(git rev-parse origin/main)"
gh run list --workflow ci.yml --branch main --event push --commit "$sha" --json conclusion,headSha,url
live="$(gh run list --workflow release.yml --status success --limit 1 --json headSha --jq '.[0].headSha')"
echo "main $sha, live $live"
git diff --no-renames --name-only "$live" "$sha" -- . ':(exclude)docs' ':(exclude).github' \
  ':(exclude)scripts/mx' ':(exclude)scripts/mx.mts' ':(exclude,glob)**/__tests__/**'
```

The CI conclusion must be `success`. `live` stands for the App and all Workers,
because a partial release proves that the Workers it leaves out have no undeployed
change (see [Normal Hotfix](#normal-hotfix)). It is wrong after a CLI rollback, an
emergency deployment, or a later failed release whose Workers were not all
restored, so §1 of the [release record](release-record.md) must name the same
commit and show that its production checks passed. Also read the `Automatic
rollback` result of any failed release that is newer than `live`.

Every path that the last command prints must be one that feeds neither the App nor
a Worker, such as a guard. If any other path is listed, run the `Production
Release` first and check again.

List the runs of the workflow just before you start it, and again after:

```bash
gh run list --workflow npm-publish.yml --limit 3 --json databaseId,createdAt,event,status,headSha,url
```

The run you started is the one whose `databaseId` is missing from the first list,
and its `createdAt` (UTC) is the time you started it. If it is not there yet, list
again. A matching `headSha` alone does not identify it, because an earlier run, such
as the `check` run before `stage`, can have the same commit. Take the summary and the
artifact from the `url` of your run only.

Then compare the `headSha` of that run with `$sha`. If they differ, `main` moved in
between. Cancel the run, reject the version if it is already staged, and check the
new commit.

### Publish a version

1. Set the new version in `scripts/mx/npm/manifest.json` and in every pinned
   example of the [package README](../scripts/mx/npm/README.md). After the first
   publish the [control API guide](control-api.md) and the
   [root README](../README.md) carry
   [pinned examples](#sentences-to-add-after-the-first-publish) too, so change them
   as well. Merge the pull request and wait for its main CI, which includes the
   `Control tool package` job.
2. Keep one staged version at a time. npm fixes the tag when a version is staged,
   so approving an older one later would move `latest` back. The owner runs
   `npm login`, looks for a waiting version with `npm stage list musixquare` and
   rejects it with `npm stage reject <id>`. The login stays until step 6.
3. Run the workflow in `check`:

   ```bash
   gh workflow run npm-publish.yml --ref main -f mode=check
   ```

4. When it has passed, [check the commit to build](#check-the-commit-to-build) and
   then immediately run `stage`:

   ```bash
   gh workflow run npm-publish.yml --ref main -f mode=stage
   ```

   `stage` stops when the version is already published, or is a stable version
   that is not higher than every published stable one. It cannot see a version
   that is still staged, and it does not check the live release.
   `ENEEDAUTH` in the staging job means that the trusted publisher settings do
   not match or have expired.
5. The owner compares the staged file with the tested one. The run summary shows
   the SHA-512 of `package.tgz`:

   ```bash
   npm stage list musixquare
   npm stage download <id>
   sha512sum <file>
   ```

   In PowerShell use `(Get-FileHash <file> -Algorithm SHA512).Hash`. Letter case
   does not matter. npm itself shows the same value in base64. If the values
   differ, reject the version.
6. The owner approves it with `npm stage approve <id>` or under Staged Packages on
   npmjs.com, and then runs `npm logout`. If the publish stops at an earlier step,
   the owner logs out there.
7. Verify from an empty folder outside a checkout:

   ```bash
   npx -y musixquare@<version> --version
   npm view musixquare dist-tags
   ```

   npm's malware scan often takes about 5 minutes and sometimes 15 or more, and
   caches can answer "no matching version" for about 5 minutes. Wait before
   treating either as a failure.
8. Write the live version, its npm tag and the date in the
   [npm package section](release-record.md#터미널-도구-npm-패키지) of the release
   record. That section is outside §1, so a deployment does not overwrite it. The
   [release history](release-history.md) gets no row.

### First version

npm accepts a trusted publisher only for a package that exists. The workflow
therefore cannot publish the first version, and the owner publishes it by hand from
the owner's own computer and npm account. This section is written for the stable 0.1.0,
with the next version, 0.1.1, going through the workflow. The owner chose this on
2026-12-23, as the [release record](release-record.md#터미널-도구-npm-패키지) notes.

Until the first publish the name is not reserved: show no command with it in the
root README or the [control API guide](control-api.md), and check that
`npm view musixquare` still answers 404 before merging the package and again before
publishing.

The [package README](../scripts/mx/npm/README.md) names the package before it
exists, so it starts with a notice between two `repository-only` comments. The
build leaves that block out, and the page on npm never shows it.

1. In the GitHub repository settings create the environment `npm`, limited to the
   branch `main`, without secrets and without an administrator bypass.
2. [Check the commit to build](#check-the-commit-to-build), then immediately run
   the workflow in `check`. When it has passed, download the artifact of that run
   and compare the SHA-512 of `package.tgz` with the run summary:

   ```bash
   gh run download <databaseId> --name "npm-package-$sha-<databaseId>" --dir <new folder>
   sha512sum <new folder>/package.tgz
   ```

   Never publish a local build: its `gitHead` can name a commit that does not
   contain the built files.

   Then try that exact file against the deployed app. In another empty folder
   outside a checkout install it:

   ```bash
   npm install <path to package.tgz>
   ```

   Continue only if that succeeded. Without the installed file `npx` asks the
   registry for the name, which is not registered yet. In the same folder run:

   ```bash
   npx musixquare install-browser --headed
   npx musixquare browser --headed
   ```

   Type the commands of the first example in the
   [package README](../scripts/mx/npm/README.md) with the address of a real video,
   and check that you hear it. If anything fails, do not publish. If a release or a
   rollback happens before step 3, repeat this step.
3. The owner opens a terminal in the folder with that file, runs `npm login`,
   publishes and confirms with 2FA:

   ```bash
   npm publish ./package.tgz --access public
   ```

   If npm answers 403 because the name is too similar to another one, stop. This
   version carries no provenance.

   For a prerelease such as `0.1.0-rc.1`, first merge that version as in step 1 of
   [Publish a version](#publish-a-version) and repeat step 2 for that commit. npm
   refuses a prerelease without a tag:

   ```bash
   npm publish ./package.tgz --access public --tag next
   ```

   The next version is then 0.1.0 through the workflow.
4. The owner runs `npm logout` at once, also when the publish failed and the work
   stops here. It ends the login on that computer, which could otherwise publish
   again without the workflow.
5. Verify and record the version as in steps 7 and 8 of
   [Publish a version](#publish-a-version).
6. Merge the change that follows the first publish. It sets the next version,
   removes the `repository-only` block from the package README, the "Not
   published yet" note and the words "아직 공개하지 않았다." from the
   [documentation index](README.md), and adds the
   [two sentences below](#sentences-to-add-after-the-first-publish). They name the
   next version, so do steps 6 to 8 in one sitting.
7. In the package settings on npmjs.com add the trusted publisher: GitHub Actions,
   organization or user `hiefny`, repository `MUSIXQUARE`, workflow
   `npm-publish.yml`, environment `npm`, staging only. npm does not check these
   values when it saves them, and an unused setting expires after two days.
8. Stage and approve the next version the same day, from step 2 of
   [Publish a version](#publish-a-version). The owner logs in again for it and
   logs out after the approval, as that section says.
9. On npmjs.com the owner sets publishing access to require 2FA and disallow tokens.

The workflow file name and the environment name are part of that setting.
Renaming either one stops publishing until the owner creates the setting again.

### Sentences to add after the first publish

Until the first version is public these stand only here. The change in step 6 adds
them with the version it sets, written here for 0.1.1.

As the first paragraph under "Run without a browser window" in the
[control API guide](control-api.md):

> Outside a checkout, run `npx musixquare@0.1.1 install-browser` once and then `npx musixquare@0.1.1 browser --headless`. The commands and options are the same as below, with `npx musixquare@0.1.1` in place of `node scripts/mx.mts`.

At the end of "Control from the console, terminal or an AI client" in the
[root README](../README.md):

> Outside a checkout, `npx musixquare@0.1.1 browser` starts the same tool from [npm](https://www.npmjs.com/package/musixquare).

The same change adds both files to the list in the test "names the package version
in every pinned example" (`src/core/__tests__/mx-package.test.ts`). A later version
then cannot miss one of them.

### Withdraw a bad version

The owner runs `npm login` first and `npm logout` after step 2, and works in this
order. The tag comes first, because npm refuses to deprecate a version while it is
being scanned.

1. Move the tag back: `npm dist-tag add musixquare@<good> latest`. If there is no
   good version, as after a bad first one, skip this step. `latest` then stays on
   the bad version until step 3, because npm does not allow removing that tag.
2. Mark the version: `npm deprecate musixquare@<bad> "<reason>, use <good>"`.
   Without a good version, write `"<reason>, do not use"`. `npx` still runs the
   version and only shows this message.
3. Publish a higher version with the fix. Without a good version do it as soon as
   possible, and make it a stable one: a prerelease gets the tag `next` and leaves
   `latest` on the bad version. If the trusted publisher is not set up yet, do steps
   6 and 7 of [First version](#first-version) first. Then change the message of
   step 2 to name the fixed version, with a login and a logout of its own.
4. Update the [npm package section](release-record.md#터미널-도구-npm-패키지) of the
   release record.

Someone who pinned the bad version stays on it and sees only the deprecation
message. Unpublishing is not the normal way. npm allows it within 72 hours if
nothing depends on the package, and the version number stays used.

The tool speaks one control API major. Before a rollback returns the public API to
a major that the published version does not speak, move `latest` to a version that
speaks it, or deprecate the published versions if there is none.

## Rollback

If a deployment is bad:

1. Inspect the failed release's recovery checkpoint and current live deployment.
   Do not use an old version when a D1, Durable Object, service-control, or R2
   forward floor is active. Cloudflare Worker rollback has no atomic ownership
   precondition, so coordinate a manual change and recheck that no newer deploy
   appeared before applying it. The App build floor is not such a forward floor:
   an App below it may be restored after its `lower` (see
   [App Build Floor](#app-build-floor)). If the rollback changes the control API
   major, handle the [npm package](#withdraw-a-bad-version) first.
2. In git, prepare a revert without committing it immediately:

   ```bash
   git switch main
   git pull --ff-only origin main
   git switch -c agent/restore-known-good-behavior
   git revert --no-commit <bad-commit-sha>

   # If the bad release advanced product SemVer or the PWA cache epoch, keep
   # moving forward: a new epoch greater than the bad release, the patch set to
   # it, and every required mirror. Never restore an older one.

   npm run typecheck
   npm run lint
   npm run format:check
   npm test
   node --check cloudflare/app-worker.ts
   npm run guard:developer-api-boundaries
   npm run guard:d1-migrations
   npm run guard:ops-drift-contract

   git add <revert-and-forward-version-files>
   git commit -m "revert: restore the last known-good behavior"

   # Build once against committed history, including monotonic cache/version guards.
   npm run build:checked
   git push -u origin agent/restore-known-good-behavior

   # Open a pull request into main, wait for CI, and merge the reviewed rollback.
   ```

   When the reverted commit advanced product SemVer, touched PWA inputs or
   advanced `SERVICE_WORKER_CACHE_VERSION`, set a new cache epoch greater than
   the bad release, set the `package.json` patch to that epoch, and update
   `package-lock.json`, `ADMIN_ASSET_VERSION` and `ADMIN_SCRIPT_VERSION`, all in
   the single rollback commit.

   When the reverted commit added a Worker secret name, such as
   `MXQR_STATUS_MONITOR_DISPATCH_TOKEN` in App 9.0.846, plan that secret as
   [Worker secret changes](#worker-secret-changes) describes before releasing
   the revert: Worker secrets persist across the revert release.

3. Run the `Production Release` workflow for the reverted scope, then rerun its
   live smoke; merging the revert into `main` alone does not update Cloudflare.

Avoid `git reset --hard` plus force push on `main` unless there is no reasonable alternative.

For an explicitly reviewed CLI rollback with no active forward floor, first read
§4 of the [release record](release-record.md#4-복구-시-주의). It names the Workers
that go back together and their order for the version that is live now, and where
it differs from the orders in this document, follow the record. Then deploy the
saved known-good version of each of those Workers at 100%.

App 9.0.877 moved the public Developer API to V2. A rollback that takes the App
below 9.0.877 also takes the Developer API and its facade to their versions in
the 9.0.877 release's recovery checkpoint: the App first, then the Developer API,
then the facade. No one of the three crosses 9.0.877 alone, because the App serves
the documents and the OpenAPI file of that API. The
[recovery section of that release](design/app-9-0-872-train-2026-12-21.md#복구)
has the checks to run afterwards.

Now that the 9.0.851 Signaling Worker (PRO clock
reply version 2; see [Worker scope and order](#worker-scope-and-order)) is live (since 2026-12-02),
the App and Signaling cross 9.0.851 only together, and this pairing takes
precedence over the older rollback orders in this document, the orders below
and those under [App Build Floor](#app-build-floor) included: the step that
takes the App below 9.0.851 comes first (with its `lower` before it when it
needs one), Signaling's step to the version in the 9.0.851 release's recovery
checkpoint comes next, before any later step, Signaling never goes below 9.0.851
while the App is on 9.0.851 or later, and open 9.0.851 tabs need a reload
afterwards. When the App goes below the stored App build floor, run its `lower`
first and wait for that run to succeed (see
[App Build Floor](#app-build-floor)). After 9.0.22, an App rollback below 9.0.15
rolls Signaling back to its checkpoint version first, then runs the `lower`, then
rolls the App back. Once the PRO Worker that first sends PRO snapshot
schemaVersion 2 is live, an App rollback below 9.0.22 (build 795) rolls the PRO
Worker back to the 9.0.22 PRO Worker (version `6abc7131`, deployed from
`71f5b96c`) before all of these, and once 9.0.25 is live, the App first goes to
the version in the 9.0.25 release's recovery checkpoint, before that PRO step:

```bash
# Only when the App goes below the stored App build floor (0 for an App older than 9.0.14):
gh workflow run app-build-floor.yml --ref main -f action=lower -f min_app_build=<target-app-build> -f reason="Rollback: <reason>"
gh run watch <lower-run-id> --exit-status

npm run wrangler -- versions deploy <known-good-version-id>@100% --config <worker-config> --yes --message "git:<40-character SHA of the commit that deployed this version>"
```

The message must be exactly that, because the release tools read the commit of a
live Worker from it. Copy the `beforeMessage` of that Worker from the recovery
checkpoint that holds this version. Do not use the checkpoint's `releaseMessage`:
it names the release that replaced this version. An entry of the release record that still says
`Rollback: <reason>` means this message too. If `beforeMessage` holds no commit,
the version came from a [secret change](#worker-secret-changes) or another change
outside a release. Name the commit of the code it runs only when you can prove it.

Without a commit in the message, a partial release that leaves that Worker
unselected stops, a failed release does not restore it, and after a rollback of
the Developer API even an `all` release stops at `Verify Developer API schema
release intent`. The error there asks for the Developer API D1 input. Do not turn
that input on only to get past it. Write the reason for the rollback in the
release record and its history row, not in the message.

Cloudflare migration history is append-only. In particular, the removed
remote-share Durable Object must not be "restored" by selecting a version from
before its deletion migration; use a known-good post-deletion version.

## External Dependency Incidents

Treat these separately from app hotfixes unless the app has a confirmed code-level workaround.

| Dependency                                         | User symptom                                                              | Current response                                                                                                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PeerJS-compatible signaling / Cloudflare signaling | New sessions or remote peers fail to connect.                             | Check the configured transport and service status. Prefer rollback or a small isolated compatibility patch over broad session rewrites; public production hosts do not automatically fall back to PeerJS. |
| TURN credential endpoint / Cloudflare Worker       | Remote peers may fall back to STUN-only and fail across restrictive NATs. | Confirm `/api/get-turn-config` response and Cloudflare status. Do not cache TURN credentials.                                                                                                             |
| YouTube IFrame API                                 | YouTube mode fails while file playback still works.                       | Confirm iframe/API availability. File mode remains the fallback user path.                                                                                                                                |
| Browser audio/WebRTC policy changes                | iOS/Safari/Chrome-specific playback or connection drift.                  | Reproduce on the affected real device/browser. Unit tests cannot prove this class of issue.                                                                                                               |

## Post-Hotfix Checklist

- Confirm production behavior on a fresh load and an already-open client.
- Confirm the active Cloudflare version for every deployed Worker.
- Run the live smoke that covers every deployed Worker.
- Record the root cause and the exact user symptom.
- Add or update a regression test when the issue is representable in unit/jsdom tests.
- Add a manual verification note when the issue is browser/device-specific, as
  an open item under 실기기 확인 in [release-record.md](release-record.md) §2.
- Overwrite [release-record.md](release-record.md) §1 and its review line, and
  append one row to [release-history.md](release-history.md). This also applies
  to a local emergency deployment or a CLI rollback. Include the App build floor
  summary line (a release raise, or `status` after a rollback) in §1.
- If the fix changes a cross-domain contract, update the relevant file under `docs/`.
