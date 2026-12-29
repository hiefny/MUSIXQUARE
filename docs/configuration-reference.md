# Configuration Reference

| Field              | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status             | Maintained reference                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Applies to         | Vite local development, public browser build inputs, Playwright E2E, and source-only operations audit                                                                                                                                                                                                                                                                                                                                                                     |
| Last source review | 2026-08-30                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Executable sources | [`vite.config.ts`](../vite.config.ts), [transport config](../src/network/transport/config.ts), [API fallback](../src/network/api-endpoints.ts), [TURN prerequisites](../src/network/standard-room-prerequisites.ts), [PRO endpoint](../src/pro-room/api.ts), [logging](../src/core/log.ts), [E2E config](../e2e/config.ts), [production hook guard](../scripts/assert-production-build-clean.mts), and [`ops-drift.contract.json`](../cloudflare/ops-drift.contract.json) |
| Related documents  | [Local Worker integration](local-worker-integration.md), [contributor guide](../CONTRIBUTING.md)                                                                                                                                                                                                                                                                                                                                                                          |

## Security model

The namespace identifies ownership; it does not make a value secret.

- `VITE_*` values are embedded in browser code and are public. Never put a key,
  bearer, pepper, signing secret, private service token, or credential-bearing
  URL in them.
- `MUSIXQUARE_DEV_*` and Vite server controls affect the local Node/Vite
  process. They are not Cloudflare Worker configuration.
- Wrangler `[vars]` are checked-in non-secret Worker inputs. Worker secrets are
  server-only and belong only on the consuming Worker.
- Test and operator variables must not be copied into `.env.example` merely for
  discoverability.
- Worker runtime secret-name expectations are authoritative in
  [`cloudflare/ops-drift.contract.json`](../cloudflare/ops-drift.contract.json).
  Release-smoke, provider API, and operator credentials remain owned by their
  workflows and runbooks. This reference intentionally duplicates no inventory
  or value.

## Local Vite dev/preview controls

| Variable                                 | Accepted value / default                                  | Effect                                                                                                                                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MUSIXQUARE_DEV_PROXY_PRODUCTION_API`    | Exact `true` after trim/case normalization; default false | Enables dev-server forwarding only for the five routes listed below. Preview never forwards them and returns `503`.                                                                                                     |
| `MXQR_DEV_STATUS_FIXTURES`               | Exact `true` after trim (case-sensitive); default false   | Dev server only: answers `/api/status` from `e2e/fixtures/status/<name>.json`, where `<name>` is the `?fixture=` value of the `/status` page that asked. Preview returns `503`; production builds never serve fixtures. |
| `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` | Exact trusted hostname                                    | Lets Vite accept a one-off trusted tunnel hostname without disabling DNS-rebinding protection globally. Do not use a wildcard.                                                                                          |

The opt-in proxy route set is:

- `/api/security-config`
- `/api/capability-challenge`
- `/api/capability-token`
- `/api/youtube-search`
- `/api/youtube-playlist-manifest`

With the flag disabled, other unconfigured relative `/api/*` requests receive
`503 LOCAL_API_NOT_CONFIGURED`. Preview applies the same fail-closed responses
regardless of the dev-only proxy flag. Both responses are non-cacheable and
take precedence over the SPA fallback.

`MXQR_DEV_STATUS_FIXTURES` (from App 9.0.845) previews the states of the
`/status` page on the dev server. The page script is the production one and
never picks a state: the dev server reads the `fixture` query from the asking
page's `Referer`, so open `/status?fixture=<name>` with one of `ok`, `problem`,
`server-problem`, `maintenance`, `maintenance-row`, `stale`, `some-stale`,
`short-record` or `unavailable-notice`. Without a known name the request falls
through to the same `503 LOCAL_API_NOT_CONFIGURED`.

## Public browser build and routing inputs

| Variable                                              | Values / validation                                                                                              | Fallback and ownership                                                                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_MUSIXQUARE_TRANSPORT`                           | `auto`, `peerjs`, or `cloudflare`; other values normalize to `auto`                                              | Localhost chooses PeerJS when no signaling URL is configured. Public hosts always choose Cloudflare.                                                                     |
| `VITE_MUSIXQUARE_SIGNALING_URL`                       | Non-empty primary base; configure an absolute credential/query/hash-free `ws:`, `wss:`, `http:`, or `https:` URL | The primary value is not prevalidated like the fallback. Socket construction converts HTTP schemes to WebSocket schemes; public hosts use the canonical URL when absent. |
| `VITE_MUSIXQUARE_SIGNALING_FALLBACK_URL`              | Same protocol and path as the primary URL, but a genuinely different origin                                      | Invalid or same-origin values are ignored. It is the bounded iOS route-handoff escape path, not a general retry alias.                                                   |
| `VITE_MUSIXQUARE_ALLOW_LOCAL_PRODUCTION_API_FALLBACK` | Exact `true` after trim/case normalization; default false                                                        | Lets a non-E2E loopback app origin retry canonical production for PRO, TURN, and Realtime. Public production/staging fallback is unchanged.                              |
| `VITE_PRO_ROOM_ENDPOINT`                              | Canonical production facade, root of an HTTPS `*.musixquare.com` service, or loopback origin                     | A valid override is explicit. Without one, loopback uses same-origin `/api/pro-room`; public origins fall back to the production facade.                                 |
| `VITE_MUSIXQUARE_LOG_LEVEL`                           | `DEBUG`, `INFO`, `WARN`, `ERROR`, or `SILENT` (case-insensitive)                                                 | Resolution order is build input, query parameter, local storage, then default. Production defaults to WARN; localhost development defaults to DEBUG.                     |

Runtime-injected `window.__MUSIXQUARE_TRANSPORT__` and
`window.__MUSIXQUARE_PEER_SERVER__` settings can override browser transport
configuration. They are public runtime state and follow the same no-secret
rule.

## Local isolation matrix

| Path or flow                          | Default local behavior                                              | Isolation action                                                                                |
| ------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Ordinary UI, playback, and state work | No Cloudflare credential is required                                | Avoid entering protected network flows                                                          |
| Five Vite production-proxy routes     | Local `503`; dev can explicitly proxy, preview cannot               | Keep the flag false and mock the route if needed                                                |
| Other relative `/api/*` routes        | Local `503 LOCAL_API_NOT_CONFIGURED`                                | Add a local mock/Worker rather than relying on SPA fallback                                     |
| Standard-room signaling               | Loopback selects PeerJS                                             | Setup intent may request TURN, but its unconfigured same-origin API boundary returns `503`      |
| TURN and Realtime/SFU API             | Loopback tries only the relative route, which returns local `503`   | Mock the route, provide a complete local boundary, or explicitly enable the production fallback |
| PRO facade                            | Missing or invalid override resolves to same-origin `/api/pro-room` | Set a validated loopback endpoint backed by the required local services, or mock the flow       |
| E2E browser clients                   | E2E ignores the implicit fallback flag for PRO, TURN, and Realtime  | Keep E2E mocks/servers local; only a validated explicit PRO endpoint override takes precedence  |

The Vite proxy flag controls only its five named routes. The browser fallback
flag independently permits loopback PRO, TURN, and Realtime clients to retry
the canonical production origin; it does not install a Vite proxy. A validated
external `VITE_PRO_ROOM_ENDPOINT` is also explicit and bypasses the default
loopback same-origin route. Treat either choice as production-affecting and
remove it after the integration run. Public production and staging origins
retain their canonical fallback without this local-only opt-in.

All `VITE_*` values are compiled into the browser bundle. Restart the dev
server after changing one, and rebuild before testing a preview bundle.

## Test-only inputs

| Variable                       | Contract                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_MUSIXQUARE_TEST_HOOKS=1` | Exposes browser state/playback test hooks. Do not use for production builds; `guard:prod-hooks` requires those markers absent from `dist`. |
| `MXQR_E2E_APP_PORT`            | Playwright app/preview port; integer 1-65535, default 4183.                                                                                |
| `MXQR_E2E_PEER_PORT`           | Playwright PeerJS server port; integer 1-65535, default 9010.                                                                              |

These variables belong in a test command or CI job, not committed `.env` files.

## Operator and CI inputs

`MXQR_OPS_DRIFT_REPORT` changes the output path of the source/live drift audit
report. Cloudflare API tokens, GitHub tokens, release-smoke expectations, and
deployment credentials belong in protected GitHub environments or the
operator's ephemeral process environment. Use the owning workflow and runbook;
do not aggregate them into `.env.local` or document their values.

### App build floor (from App 9.0.14)

The minimum App build that the Signaling and PRO Workers admit is runtime state
in the service-control object, not a build input, a Wrangler `[vars]` entry or a
secret. It defaults to 0 (off), which is also what local Workers, the C5-0 lab
and `vite` development use. It changes only through these workflow inputs; the
procedure is in the [hotfix procedure](hotfix-procedure.md#app-build-floor).

| Input                                                           | Contract                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `App Build Floor` workflow: `action`, `min_app_build`, `reason` | `status`, `check`, `set` or `lower` on `main` in the production environment. `min_app_build` is a cache-epoch build (`lower` to 0 turns the floor off); `reason` is kept in the floor history. The inputs reach `scripts/app-build-floor.mts` only through the environment. |
| `Production Release` input `raise_app_build_floor`              | Boolean, default false, target `app` or `all` only. After the commit marker it raises the floor to the released build when that build is the live App.                                                                                                                      |
| `MXQR_APP_BUILD_FLOOR_REASON`                                   | Set by the workflow from its `reason` input and read by the floor script. Not an operator setting.                                                                                                                                                                          |

The setter authenticates with the GitHub OIDC token that the job's
`id-token: write` permission lets the runner request
(`ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, provided by
GitHub and never printed). The App Worker identifies the calling workflow by the
token's `workflow_ref` (`app-build-floor.yml` or `release.yml` on `main`); both
jobs run their own steps, and a token whose `job_workflow_ref` names another
workflow (a job that runs a reusable workflow) is refused. No repository
secret, Worker secret or binding was added, so
`cloudflare/ops-drift.contract.json` is unchanged. The App's build number is not
configurable: it comes from `SERVICE_WORKER_CACHE_VERSION` at build time
([release versioning](release-versioning.md#app-build-number-and-floor)),
and the `X-MXQR-App-Build` request header that carries it is public.

### Status monitor (from App 9.0.845)

The public `musixquare.com/status` page shows four rows, each checked every 15
minutes. Their timing values live in `cloudflare/status-contract.ts`, and the
runbook is [admin dashboard operations](../cloudflare/admin-dashboard-ops.md#status-page).
Apart from the dispatch token below, none of these inputs is an operator
setting.

- The rooms and PRO rows come from the App Worker's third cron trigger,
  `0,15,30,45 * * * *` in `cloudflare/wrangler.app.toml`. It takes no input.
- The website and connection rows come from the `Status monitor` workflow,
  `.github/workflows/status-monitor.yml`. From App 9.0.846 the App Worker's
  minute cron (`* * * * *`) starts it with a `workflow_dispatch` on `main` at
  :07, :22, :37 and :52 UTC (`cloudflare/status-dispatch.ts`), because GitHub
  delivers this repository's scheduled runs hours late. Its schedule
  `7,22,37,52 * * * *` (UTC) only backs that up, and it can still be started
  by hand. It runs from `main` only, in its own concurrency group without
  cancelling a run in progress. Its job runs
  `scripts/status-browser-monitor.ts` in the
  `mcr.microsoft.com/playwright:v1.65.1-noble` container with
  `timeout-minutes: 10` and has no inputs. GitHub can start a scheduled run
  hours late or drop it.
- Identity: the job names no GitHub environment, so production environment
  secrets stay out of its reach, and it has `id-token: write`. The script
  requests one GitHub OIDC token per route audience,
  `https://musixquare.com/api/ops/status-claim` and
  `https://musixquare.com/api/ops/status-report`, through
  `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN` (provided
  by GitHub), and masks each token before it writes anything else. The App
  Worker accepts a token only for repository `hiefny/MUSIXQUARE`, ref
  `refs/heads/main`, event `schedule` or `workflow_dispatch`, a GitHub-hosted
  runner, `workflow_ref`
  `hiefny/MUSIXQUARE/.github/workflows/status-monitor.yml@refs/heads/main` and
  no `environment` claim; a token minted inside a reusable workflow is refused.
- Routes: a run first reads `GET /api/status` and opens no browser unless it
  answers 200 with `schemaVersion` 1, which production does from App 9.0.845.
  When that read gets no answer, a 429 or a server error, the run reads it once
  more after 30 seconds. Planned maintenance and a Cloudflare challenge page do
  not count as such an error.
  `POST /api/ops/status-claim` claims the test room's code before the test
  host connects, and `POST /api/ops/status-report` records the website and
  connection results. Each of the two ops routes accepts 60 requests per 10
  minutes and a bearer token of at most 8 KiB, and neither answers CORS. During
  maintenance the report route records maintenance and the claim route
  answers 503.
- `GITHUB_TOKEN` (provided by GitHub, with the job's existing permissions):
  used only when both reads failed, to read the last five completed runs of
  this workflow and learn whether an earlier run already failed for the same
  outage. Those runs are public, so the job needs no `actions: read`.
- Exit code: 1 for the first run that finds production without an answer, and 0
  with a warning for the later runs of that outage, until a run got an answer
  again. Otherwise 0 when the report was delivered (failed checks included), when
  production has no status API yet, when the report still got a 429, a 5xx or
  no answer after its retries, and when GitHub's token service gave no token
  for now at the start of the run (a 429, a 5xx or no answer); the last two
  end with a warning, and the two rows age to Not checked. 1 when the claim or
  report route answered 401 or 403 or anything else outside its contract, when
  the job has no OIDC permission or the token service refused it with a 4xx,
  or when the script crashed. A failed run, and the mail GitHub sends for it,
  therefore means one of two things, and the run's error names which: production
  did not answer at all, so `/status` was down too, or the monitor itself is
  broken. Every other outage shows only on `/status`. Because the App Worker
  starts these runs, a full outage may be noticed only by the late scheduled
  run, hours after it began.

The status page added no repository secret, GitHub environment, binding or
Wrangler `[vars]` entry. From App 9.0.846 the App Worker holds one Worker
secret for it, below, which `cloudflare/ops-drift.contract.json` lists. To
stop the browser checks, disable the workflow in the GitHub UI
([hotfix procedure](hotfix-procedure.md#worker-scope-and-order)).

#### `MXQR_STATUS_MONITOR_DISPATCH_TOKEN`

The App Worker secret with which the minute cron asks GitHub to start the
`Status monitor` workflow:
`POST /repos/hiefny/MUSIXQUARE/actions/workflows/status-monitor.yml/dispatches`
with `{"ref":"main"}`, at most once per check minute and never retried within
it. The workflow's job never sees the token.

- Token: the narrowest one that can start a run, since GitHub cannot limit a
  token to one workflow. A fine-grained personal access token of the
  repository owner with Repository access "Only select repositories" set to
  `hiefny/MUSIXQUARE`, and one repository permission, Actions: Read and write
  (GitHub adds Metadata: Read-only by itself). No other repository or account
  permission.
- Expiry: a custom expiration date at most one year ahead, kept in the owner's
  private notes, not in this repository. Replace the token before that date:
  an expired token makes every dispatch log `unauthorized` (401), and the
  website and connection rows fall back to the late schedule.
- How it is set: from a checkout of this repository, with Wrangler logged in to
  the production account, run
  `npm run wrangler -- secret put MXQR_STATUS_MONITOR_DISPATCH_TOKEN --config cloudflare/wrangler.app.toml`
  and paste the token at the prompt, which does not echo it, or add it as a
  Secret in the `musixquare-app` Worker's Variables and Secrets in the
  Cloudflare dashboard. Never pass it as an argument or keep it in a file.
  Setting, replacing or deleting it deploys a new App version without a `git:`
  message: follow
  [Worker secret changes](hotfix-procedure.md#worker-secret-changes) for the
  order with releases.
- Without it the App sends no request and logs one `status_dispatch` warning
  with outcome `unconfigured` per isolate; the schedule still runs.
  `cloudflare/ops-drift.contract.json` lists the name, so the Operations Drift
  Audit fails while it is missing. The other outcomes are in the
  [runbook](../cloudflare/admin-dashboard-ops.md#status-page).
- Keep it only in this Worker secret. Actions write lets the token start any
  workflow of this repository that has `workflow_dispatch` with any inputs,
  `Production Release` and `App Build Floor` included, cancel, re-run or delete
  runs and their logs, and disable or enable workflows. Never store it as a
  GitHub Actions secret or variable or in a GitHub environment, a `.env` file, a
  shell profile, an issue or a chat. If it may have leaked, revoke it on GitHub
  first, then set a new one.

## Safe `.env.example` policy

The committed example contains only safe, off-by-default local Vite flags and
commented browser routing examples. Add a variable there only if it is non-secret,
useful to ordinary local development, and its fallback cannot be mistaken for
full production isolation. Keep test ports, operator output paths, Worker
secrets, provider credentials, and live identifiers out.
