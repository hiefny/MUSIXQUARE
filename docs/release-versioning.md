# Release versioning

MUSIXQUARE uses several identifiers for different compatibility boundaries.
Only one tie joins them: from App 9.0.829 the product version's patch number is
the App build number (below). Every other identifier stays independent and must
not be made numerically equal to another.

## Product release

`package.json` is the single source of truth for the human-facing MUSIXQUARE
product version. Both `package-lock.json` locations mirror it, as do
`ADMIN_ASSET_VERSION` in `cloudflare/app-worker.ts` and `ADMIN_SCRIPT_VERSION`
in `browser/classic-runtime/admin.ts`. The `guard:release-identity` check fails
if any mirror drifts.

The product follows semantic versioning, with the patch number counting App
builds (owner decision 2026-11-17, from 9.0.829):

- patch: the App build number, which is the service-worker cache epoch
  (`9.0.829` is build 829, `v829`). It never resets: a minor or major release
  keeps counting it, so 9.1.840 follows 9.0.839. Before 9.0.829 the patch
  counted releases on its own (9.0.0 to 9.0.53);
- minor: the owner's call, for a release the owner judges a notable product
  step;
- major: an intentional product or compatibility milestone.

The `guard:release-identity` check also fails if the patch is not the cache
epoch.

The move from 7.x to 8.0 marks the persistent PRO-room, account identity, and
room-authority generation added after the 7.0 YouTube synchronization release.
Git commit SHA and Cloudflare Worker version IDs remain the exact identifiers
for a deployment; SemVer is the understandable product milestone, not a
replacement for those immutable IDs.

Advancing product SemVer updates the browser admin mirror, which is a PWA
runtime input, so the same release also needs a covering monotonic
`SERVICE_WORKER_CACHE_VERSION` advance, and the advanced epoch is the new
patch number. A pure Worker-only change leaves both identifiers untouched.

## Service-worker cache epoch

`SERVICE_WORKER_CACHE_VERSION` in `scripts/service-worker-asset.ts` is the
canonical monotonic cache epoch injected into the strict
`browser/service-worker.ts` source during dev and production builds. A value
such as `v829` means "the 829th app-shell cache boundary"; from 9.0.829 it is
also the product version's patch number. It changes only when the PWA
cache/update contract requires existing clients to migrate, and then the
product version changes with it. `guard:sw-cache-version` independently checks
its history and monotonicity. Update the `/bootstrap.js?cache=v<epoch>` script
URL in `index.html` in the same commit. `guard:release-identity` checks this
source URL before the build, and `guard:sw-app-shell` checks the emitted URL
against the installed app shell.

## App build number and floor

From App 9.0.14 the App reports a build number: the integer of the service-worker
cache epoch (`v787` is build 787). It is not a second version: from 9.0.829 it
is the product version's patch number. The browser reads
it from the compile-time define `__MXQR_BUILD_CACHE_VERSION__` that Vite derives
from `SERVICE_WORKER_CACHE_VERSION` (`APP_BUILD` in `src/core/app-build.ts`);
the App Worker reads its own deployed `/service-worker.js`; the release smokes
use the checked-out release identity (`scripts/live-smoke-app-build.mts`). No
copy of the number is typed anywhere else, and a build without the define
(unit tests) reports nothing, which counts as build 0.

The App build floor is runtime state, not a version identifier: the minimum
build that the Signaling and PRO Workers admit, held by the service-control
object (record RO-50 in the
[resource ownership registry](design/resource-ownership-registry.md)). Raising
it changes no version, artifact or cache epoch, and it never goes above the App
build that is live. Because epochs only grow on `main`
(`guard:sw-cache-version`), every later release's build is at or above the
floor. Consequences for a release:

- A release that must keep older builds out of rooms advances the cache epoch
  (it always does when PWA runtime inputs change) and raises the floor to its
  own build after it is committed (`raise_app_build_floor`). A release that
  keeps the build, such as a Worker-only release, cannot raise the floor beyond
  the live build. A release that stops sending something that admitted older
  builds still require, or starts sending a shape they cannot read, gets its
  floor beforehand instead: a standalone `set` to the oldest build that copes,
  and `raise_app_build_floor` false, because the raise comes only after the
  commit marker and only to the release's own build (old-version removal
  train 3, 9.0.22, sets 789 first).
- The floor is read at entry. It is not part of the wire contract, so it never
  becomes a frame or schema version. Rolling a Worker back leaves the stored
  value in place; after a PRO Worker rollback to a version without the floor
  routes, every reader sees floor 0 until the PRO Worker rolls forward.
- The operational steps (set, lower, the first floor, rollbacks) are in the
  [hotfix procedure](hotfix-procedure.md#app-build-floor), and the current value
  is in section 1 of the [release record](release-record.md).

## API, protocol, and storage schemas

OpenAPI `info.version`, HTTP API versions, frame versions, D1 schema
revisions, and R2 object versions belong to their own wire or storage contract.
They advance only when that contract changes. They never inherit the product
version or service-worker cache epoch.

The [control API](control-api.md) uses `CONTROL_API_VERSION` in
[`src/control/protocol.ts`](../src/control/protocol.ts). The browser, PRO
client and public Worker share this value. The Worker checks the private
response before returning public fields. A caller can use `getCapabilities`
to read the API version and available commands.

The public Developer API keeps room paths under `/rooms/{roomCode}`. The
[Developer catalog](../cloudflare/developer-api-catalog.ts) defines the
`Musixquare-Version` header. The Node client, PRO CLI, MCP server and release
checks pin the supported version. The default for requests without that header
is fixed at 2. A new major must preserve the previous behavior for these
callers during its support period. Unsupported values fail before dispatch.
The deployment diagnostic headers identify Worker builds independently.

Use the owning module when changing an internal format. Each side of the
exchange reads the same definition.

| Compatibility boundary | Definition |
| --- | --- |
| Public commands, room URL prefix and version header | [Developer catalog](../cloudflare/developer-api-catalog.ts) |
| Private service calls, projections and receipts | [Facade and room routes](../cloudflare/developer-api-internal.ts) |
| Installed PRO client sessions and snapshots | [Session contract](../cloudflare/pro-room-session-contract.ts) |
| Room record keys and schemas | [Room storage](../cloudflare/pro-room-storage.ts) |
| Room notifications and signaling | [Service routes](../cloudflare/room-service-routes.ts) and [signaling transport](../cloudflare/signaling-transport.ts) |
| Uploads, stored objects and peer descriptors | [Remote share contract](../cloudflare/remote-share-contract.ts) |
| Existing API keys | [Credential format](../cloudflare/developer-api-credential.ts) |
| Account events and saved login state | [Account sync](../src/account/account-sync-protocol.ts) and [browser storage](../src/account/account-storage.ts) |

The [compatibility tests](../src/core/__tests__/control-contracts.test.ts)
pin deployed addresses and schema numbers independently of their producers.
Classic scripts load without imports. The account pulse tests exercise those
scripts against the module contract.

Cloudflare Wrangler `compatibility_date` selects the runtime behavior for a Worker.

## Control tool package

The npm package of the terminal control tool has its own version. Its single
source of truth is [`scripts/mx/npm/manifest.json`](../scripts/mx/npm/manifest.json).
It starts at 0.1.0 and is never derived from the product version or the App
build number. The root `package.json` describes the private App product and
takes no part in a publish.

- Below 1.0, a patch is a fix and a minor is a new or changed command, option
  or output.
- Each package version speaks exactly one major of the control API
  (`CONTROL_API_VERSION`, now 2), and `--version` prints both numbers. A new
  control API major needs a new package version, at least a minor below 1.0.
- Raising the Node.js minimum (`engines` in the manifest) and changing the
  `playwright-core` version are visible to users. The build pins the exact
  `playwright-core` of `package-lock.json`, so a dependency update reaches users
  only with the next package version. When that version needs another Chromium
  build, each user has to run `install-browser` again. Say so in the change that
  raises the version.
- A stable version gets the npm tag `latest`, a prerelease such as `0.2.0-rc.1`
  gets `next`. A stable version must be higher than every published stable one.
- A published version number can never be used again.
- Publish only from a `main` commit whose own push CI succeeded and whose App and
  API are live in production. The workflow builds whatever `main` is when it
  starts. It stops when the main CI of that commit has not succeeded, but it does
  not check what production runs, so
  [check that commit](hotfix-procedure.md#check-the-commit-to-build) immediately
  before the `stage` run. For the first version, do it before the `check` run
  whose tarball the owner publishes by hand.

The pinned examples in the [package README](../scripts/mx/npm/README.md) name
the manifest version, and a unit test compares them. The package's `gitHead`
field records the source commit. The live version, its npm tag and its date are in
the [npm package section](release-record.md#터미널-도구-npm-패키지) of the release
record. The steps are in the
[npm package procedure](hotfix-procedure.md#npm-package).

## Document dates

Dates in ADRs, audits, policy pages, sitemap entries, and filenames record when
that document or page was decided, reviewed, or published. They remain ISO
dates where possible and are not product versions.

## Release artifact record

Production release manifests record both values:

```json
{
  "release": {
    "productVersion": "9.0.829",
    "serviceWorkerCacheEpoch": 829
  }
}
```

This is an illustrative shape, not a second source of current values. Read the
current canonical values with:

```bash
npm run version:status
```

The manifest also records the Git SHA, build tools, validation profile, and
content hashes. Cloudflare deployment records add each deployed Worker version
ID, completing the operational release identity. The `serviceWorkerCacheEpoch`
is also the App build number that the App build floor compares; the floor itself
is not in the manifest, because it is runtime state that can change between
releases.

The App public boundary smoke gives each anonymous session, capability, origin,
localized page and missing-page GET or HEAD request 10 seconds including the
body. On a timeout or recognized transient network failure it waits 2 seconds
and repeats just that request once with a fresh deadline. An unexpected HTTP
status or invalid headers fail even if the body also stalls. Content and access
checks never trigger retries. The build-floor probe keeps its own single repeat
for the paired build and floor read, including a 5xx or unreadable live build.

Transport failures and retry responses log the method, fixed path, attempt,
phase, elapsed milliseconds, HTTP status and validated Cloudflare Ray ID when
available. Error names and codes come from an allowlist. The log excludes raw
errors, cookies and response bodies.

The Standard HTTPS signaling smoke records each failed bridge open, send, poll,
or close with the client role, HTTP status, recognized machine error code,
elapsed milliseconds, and Cloudflare Ray ID; a failed send also names its client
sequence and recognized frame type. Unrecognized codes are reported as
`unknown`, a JSON body without one as `none`, and a request without a usable
JSON body as `timeout`, `network-error`, `body-error`, `oversized`, or
`non-json`. Response text, tokens, peer and room IDs, authentication payloads,
and PINs are never included. The Ray ID finds the App Worker's
`standard_signaling_bridge` diagnostic for the same 5xx response, and a passing
run records both bridge open times. These fields identify the failed boundary
but do not establish an upstream root cause. A 502 or 503 still fails the smoke
without retrying admission, a failed close is printed without failing it, and a
later successful run does not explain the earlier failure.

One response is the exception, in this smoke and in the signaling and Remote
Share smokes (`scripts/live-smoke-rate-limit-retry.mts`): an HTTP 503 whose JSON
`error` is exactly `RATE_LIMIT_UNAVAILABLE`, which the App and signaling Workers
return only when their rate-limit Durable Object does not answer within its 2 s
read timeout. Each smoke process retries that response once, 5 s later, after
printing the unchanged failure line and a `retried after RATE_LIMIT_UNAVAILABLE`
line. The HTTPS bridge repeats the identical open, send, or poll, because the App
answers that code before it reads the body or calls the bridge object. The
WebSocket smokes read the rejected upgrade's body and repeat their attempt through
their existing readiness or version-convergence loop. A second such response, any
other code, a code-less 503, or the code with another status fails exactly as
before, and a failed close never spends the retry.
