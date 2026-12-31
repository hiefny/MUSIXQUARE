# App and About entry URLs and language

The shared app entry `/` retains its URL when its UI language changes. The
visible UI and `html[lang]` follow the saved preference or browser language,
including on first load and installed PWA launches. Changing language in the
app does not reload the document or discard a live session.

When the app itself moves a visit in a localized address's language to `/` or a
room address (leaving a room, a reload), `sessionStorage` carries that language
to the next document once. The saved preference never changes by itself.

If a lazy locale module fails or stalls, the same attempt fetches a complete
dictionary and plural data from an immutable JSON asset belonging to that same
build. This avoids the browser's cached failed module import while preserving
the current room and the latest language choice. The recovery assets are fetched
only on that failure path. Until a dictionary arrives, the document keeps the
language it already shows (English at startup, which does not wait for a slow
one); a later selection, an online event or a return to the page tries again
without saving anything. Only the language window is ahead of it: from the press
on, its title, Done button and translation link are in the chosen language, and
they go back when it cannot be loaded. A failed optional
font stylesheet is retried using a fresh native link to its original build URL;
fallback fonts remain usable until the stylesheet actually loads.

The root's canonical URL and Open Graph URL remain `https://musixquare.com/`.
Its build-materialized English metadata and root WebSite schema describe the
shared app entry; do not copy a locale document's head onto the root merely
because the user's UI language changed. `/index.html` follows the same runtime
ownership rule and retains the root canonical.

Explicit language entries such as `/ko/` and `/ja/` still select their own
language on direct visits, ahead of saved/browser preferences. Their static
HTML and metadata remain localized. Choosing another language from an explicit
entry changes its URL and head in place. `/en/` is the explicit English entry
with canonical `/`. These entries and their hreflang/sitemap declarations are
retained; this change does not consolidate the language URLs.

Room and login-return routes take priority over ordinary language selection.
After a successful Standard-room invite join, cleaning a numeric room path
returns to `/` while preserving the visible UI language and restoring root
metadata. The tab keeps that room's code in `sessionStorage`, so a reload opens
the room's Start screen again; leaving, being removed or the room ending forgets
it. A PRO room keeps its numeric path while it is open, and a room entered
with a typed code gets that path after the join; its canonical and Open Graph
URLs name the room, and leaving returns to `/`.

Regression checks cover root startup and selection, URL query/hash/history
continuity, explicit locale ownership, metadata recovery, PWA language
selection, and account return paths. Google rendering should be checked after
deployment, but neither a passing live test nor this routing contract guarantees
indexing, ranking, or a particular crawler language.

## About entries

The shared `/about` entry follows the same app preference as `/`: a supported
`musixquare-lang` value wins, while `system`, a missing value, or an unsupported
value falls back to the browser language and then English. Loading the page does
not write stored preferences. The links of the Blog, History, and Design System
pages follow the same preference, and the footer language picker writes only
`musixquare-lang`.

The visible About copy and `html[lang]` adapt while the URL, canonical, Open
Graph URL, and English search metadata stay on `/about`. The static asset is
English; existing translated About assets, canonical URLs, hreflang entries,
and sitemap entries remain intact. `/en/about` is a real English entry served
from that same asset with canonical `/about`; it must not redirect to the
adaptive entry. Other explicit About language paths continue to own their
display language and metadata ahead of stored and browser preferences.

The About language picker keeps its existing full-page navigation and
transition. English selection links to `/en/about`, and legacy `?lang=en`
About links redirect there too. Alias normalization retains other query
parameters and fragments. App help links select the displayed language's
explicit About entry. About's shared entry opens the shared app `/`, while
explicit About entries open their matching app-language entry. Editorial tabs
carry the displayed language so a visit through History, Blog, or Design does
not discard an explicit English choice.

About's initial reveal and page transition animations are unchanged. Regression
coverage includes preference conflicts, browser fallback, explicit English
GET/HEAD and aliases, query migration, metadata, app links, and actual picker
navigation.
