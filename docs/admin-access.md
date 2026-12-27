# Cloudflare Access For Admin

This runbook defines the intended Cloudflare Access boundary for the
MUSIXQUARE administrator UI and API. Access is an outer identity gate; the
existing MUSIXQUARE administrator password and session cookie remain enabled
as a second, independent authentication layer.

The internal password is considered configured only when its UTF-8 encoding is
16 through 256 bytes, and its session-signing secret must be an independent
random value of at least 32 characters. The App Worker signs a domain-separated
session payload with exactly `v`, `iat`, `exp`, and a 16-byte nonce; the expiry
must remain exactly 12 hours after issuance. Any malformed configuration or
session contract fails closed and requires a new sign-in.

## Application

Create one self-hosted Access application named `MUSIXQUARE Admin` with a
12-hour application session. Protect exactly these paths on both hostnames:

| Host                 | Parent paths           |
| -------------------- | ---------------------- |
| `musixquare.com`     | `/admin`, `/api/admin` |
| `www.musixquare.com` | `/admin`, `/api/admin` |

Access path inheritance protects each parent path and all descendants, so
separate `/*` destinations are unnecessary.

Do not replace these path entries with a site-wide wildcard. In particular,
the public app shell, static assets, blog, the public status page `/status` and
its `/api/status`, `/api/announcement/current`, `/api/security-config`,
`/api/capability-*`, media-service APIs, signaling, the remote-share `/session`
endpoint, and the status monitor's GitHub Actions routes
`/api/ops/status-report` and `/api/ops/status-claim` must remain outside this
Access application. A scheduled GitHub job cannot pass Access; those two
routes accept only a GitHub Actions OIDC token pinned to `status-monitor.yml`
on `main` instead. The status page note's admin route, `/api/admin/status-note`,
sits under `/api/admin` and inherits Access like the rest of the admin API. The
public `admin.js` and `admin.css` assets do not contain credentials and do not
need a separate Access path; the protected page and API are the security
boundary.

Keep the Access `Cookie Path` attribute disabled so one host-scoped
`CF_Authorization` cookie is sent to both `/admin` and `/api/admin`. Enable the
`HttpOnly` cookie attribute, and leave `SameSite` at the Cloudflare default.

## Policy

Create one `Allow` policy with both of the following conditions:

- Include: email equals the administrator address recorded in the private
  operations record (`<ADMIN_EMAIL>` in examples).
- Require: login method is `One-time PIN`.

Both conditions are required. A policy that only requires `One-time PIN` would
allow any email address that can complete an OTP challenge. Do not remove or
bypass the app's existing password login after Access is enabled.

The inner login reads `MXQR_ADMIN_PASSWORD` and
`MXQR_ADMIN_SESSION_SECRET` exactly as stored. Leading or trailing whitespace
is part of either secret; when rotating them, use a secret-entry method that
does not silently add a newline or trim/quote the value. Changing only the
password leaves sessions that were already issued valid for up to 12 hours;
changing `MXQR_ADMIN_SESSION_SECRET` ends every admin session at once.

## Activation Safety

Cloudflare may require activating a Zero Trust plan before an Access
application can be created. Even a free plan may present terms authorizing
charges for usage beyond the free allowance. Do not accept billing terms,
activate the plan, or authorize a saved payment method without explicit owner
approval.

Record the Access application ID and the activation date in the private
operations record after activation. Do not commit account tokens, OTPs,
passwords, or payment details to this repository.

## Verification

Verify in a private browser session before considering the change complete:

1. `/admin` and `/api/admin/session` are blocked or redirected to Cloudflare
   Access while signed out.
2. Signing in as the recorded administrator address with One-time PIN reaches the existing
   MUSIXQUARE password screen, rather than an authenticated admin dashboard.
3. Before entering the MUSIXQUARE password, protected admin data such as
   `/api/admin/metrics` still returns the app's unauthorized response.
4. After entering the MUSIXQUARE password, the dashboard and its admin APIs
   work normally.
5. `/`, `/blog`, `/status`, `/api/status`, `/api/announcement/current`,
   capability/session creation, signaling, and remote sharing remain usable
   without an Access login.
6. Repeat the administrator and public-route checks on both the apex and
   `www` hostnames.

Keep the existing internal password login test in the release smoke checks;
Access success alone is not sufficient authentication.

## Rollback

If Access blocks legitimate administration or affects public traffic, delete
the `MUSIXQUARE Admin` Access application. This removes the outer gate and
immediately restores the existing password-only administrator flow; no Worker
rollback is required. Then verify `/admin`, `/api/admin/session`, and the public
routes above again.

Deleting the Access application does not remove the internal MUSIXQUARE
password or its session handling. Do not weaken that second layer as part of
an Access rollback.
