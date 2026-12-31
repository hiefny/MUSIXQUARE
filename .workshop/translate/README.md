# Translation workspace

The public `/translate` editor uses the document style shared by FAQ, Privacy,
Terms, and Developers. It provides direct phrase editing, without a separate
recruitment landing page. Its interface is English.

## Run and publish

Use `npm run dev` and open `/translate` for the static editor. Vite does not run
the account or community Worker APIs. The isolated editor is also available:

```powershell
node node_modules/vite/bin/vite.js --config .workshop/translate/dev/preview.config.ts
```

The isolated server uses `http://127.0.0.1:4317/translate`, adds noindex headers,
and does not connect production APIs. Public `/translate` has an English
self-canonical URL; there are no 42 localized page copies.

The normal checked build produces `dist/translate.html`, its script and styles,
`/translation-catalogs.json`, and content-hashed locale JSON assets. The App Worker
serves the public route and normalizes slash/HTML aliases. Publish through the
ordinary exact-commit App release workflow in `docs/hotfix-procedure.md`.

## Language and address

The page opens on `?locale=<code>` when it names a supported language. Otherwise
it opens on the browser language, matched exactly as the App matches it
(`src/i18n/language-match.ts`, shared by both), and on English when none is
supported. `?phrase=<surface>:<key>` selects that phrase when the catalog holds
it, also after Retry when the first catalog load failed, and the list opens on the
page that shows it, scrolled to its row; otherwise the first phrase (`about:hero.h1`) is selected.
Query values are only compared with known language codes and catalog ids; they
are never rendered.

When the visitor changes the language or the phrase, `history.replaceState`
keeps `locale` and `phrase` in the address (other parameters stay), also after
Back or Forward over the page's own fragment links. Both sign-in
links return to the shown language and phrase. The phrase is dropped if the
return would pass the Worker's 1,024-byte `returnTo` bound. The App language
dialog's Help translate link opens the page in the language marked in the
dialog, a pressed one from the press on: it is the plain `/translate` when the
page would pick the same language from the browser, and
`/translate?locale=<marked language>` otherwise.

After Google sign-in the Worker returns with `accountAuth=success|cancelled|error`.
The page removes the marker with `replaceState`, keeping `locale`, `phrase` and
the fragment. A cancelled or failed sign-in shows "Sign-in was cancelled." or
"Couldn’t sign in. Try again." in the submit status; success shows nothing new.

## Visit statistics

Like the other standalone pages, the page loads the guarded
`/analytics-bootstrap.js` before its own script. The loader counts only
production, queryless, fragment-free arrivals without a query in the referrer,
so `/translate` (also the App language dialog link when the App language matches
the browser) is counted. Not counted: the dialog link with `?locale` (the App
language differs from the browser), a sign-in return, and a page opened from
`/translate` after the address gained a query.

## Editing and storage

- All 42 languages, including English and Korean, accept wording suggestions.
  English is shown as the source for every language. Korean references remain in
  stored proposals for maintainer review and baseline validation.
- Actual App/About strings, the same keys in every locale. The generator
  validates source key sets dynamically. It leaves out a string
  whose separate count wording covers every whole number, because the App never
  shows it (all count messages in Russian and Polish), and names the other
  strings with separate count wording, which the editor notes.
- Search, page filtering (All by default), reference comparison, optional explanation,
  and character count.
- Automatic local drafts, restored drafts, My drafts only filtering, and Clear draft
  in the editor. Clear draft turns into Undo until that phrase gets new text.
  There is no separate draft list or browser export step.
- A draft whose phrase left the App stays in My drafts only, marked "No longer
  used". It can be read, copied, and cleared, but not submitted.
- Exact placeholder counts and existing markup/attribute protection.
- Explicit re-review of changed references and fresh catalog checks before submission.

Translations use textContent/value; imported HTML is never rendered.

Drafts use localStorage key `musixquare.translate.drafts.v1`, specific to the
browser and origin. Local preview drafts are not copied to production. Clearing
browser data removes them. Limits are 1,000 drafts and 1 MiB storage. Existing
drafts retain their versioned storage format when the interface changes.

When another tab changes stored drafts, automatic saving pauses in this tab.
In-memory edits remain available to copy before reloading the latest saved state.
Storage failures are shown explicitly. This overwrite guard is not a multi-user
collaboration system.

Catalog reads omit credentials, bypass caches, and have a bounded deadline. The
build parses literal TypeScript dictionaries without executing app/About scripts.
Restart a development preview after editing translation sources.

## Public suggestions and review

Anyone can browse language-scoped suggestions and sort by recommendations or
newest. Existing MUSIXQUARE Google accounts can submit a suggestion, recommend it
once, remove that recommendation, or withdraw their own unapplied suggestion.
Unsubmitted drafts remain local. Submissions preserve the exact English, Korean,
and current translation references and cannot be edited after publication.

The App Worker owns `/api/translations/suggestions`. It checks the deployed
catalog, wording constraints, account session scope, same-origin CSRF headers,
account-based rate limits, and the 200 suggestions one account may have waiting
for review. Public responses expose display names and total
recommendations, never account IDs, emails, or voter identities. A suggestion
marked Outdated or Applied takes no new recommendation, keeps those it has, and
comes after the others under Most recommended. Lists are
paginated and `no-store`; rejected/withdrawn proposals are not publicly listed.
A signed-in author still sees their own rejected suggestions, marked Declined.

The protected `/admin` Translations tab provides recommendation-ordered review,
revision-checked approval/rejection, and approved JSON export. One proposal per
language and phrase can be approved at a time. Votes prioritize review; they do not change
shipped wording automatically. An approved export fails if any unapplied approval
has stale references; already applied approvals are omitted.

Apply a reviewed export from the repository root:

```text
npm run translation:apply -- path/to/MUSIXQUARE-approved-translations.json
npm run translation:apply -- path/to/MUSIXQUARE-approved-translations.json --write
```

The first command validates and previews. The second edits only the matching
translation string literals after checking every baseline and proposal. Review
the diff, run the normal checks, and publish through the App release workflow.
Only approved admin exports can be applied with this tool; legacy browser draft
exports are not approved bundles. Separate plural forms, account messages, and
other page families remain outside the App/About catalog.

The additive D1 tables and account-deletion behavior are documented in
`docs/account-auth-operations.md`. App releases apply and verify the migration
before deploying the Worker. Existing account/OAuth and admin protections are
reused; no separate translation login or database is required.

## Sources and checks

- `translate.html` / `translate.css`: document layout and editor controls.
- `main.ts`: selection, references, editing, and local draft persistence.
- `address.ts`: opening language and phrase, address query, and sign-in return.
- `drafts.ts` / `storage-session.ts`: validation and storage boundaries.
- `catalog-client.ts`: static manifest and locale reads.
- `community.ts` / `community-client.ts`: public contributions and account UI.
- `src/i18n/language-match.ts`: language matching shared with the App.
- `src/i18n/translation-community.ts`: shared DTOs and wording checks.
- `cloudflare/translation-community.ts`: public and protected review APIs.
- `scripts/apply-translation-suggestions.mts`: reviewed source-file application.
- `scripts/translation-catalog.ts`: literal source extraction.
- `scripts/translation-catalog-assets.ts`: build/dev asset generation.
- `dev/`: isolated local preview.

Existing workshop/tooling TypeScript and ESLint projects include these files.
Vitest covers drafts, storage conflicts, catalog packaging, navigation, the
opening language and phrase, the address and sign-in return, sign-in results,
Worker routes, account/CSRF checks, recommendation and approval concurrency,
deletion cascades, literal application, and service-worker behavior.
