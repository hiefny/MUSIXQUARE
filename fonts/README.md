# Fonts

The app draws its text with **Inter**, **MUSIXQUARE Hangul** and **Noto**, all
self-hosted. The owner chose Inter and Noto on 2026-10-31 so that the Korean
and the English UI draw the same content (track titles, chat, names, search
results) with the same faces, the same widths and the same pixels; only the
app's own translated strings differ. On 2026-11-02 the owner chose
Pretendard's Hangul again, for its Hangul spacing: MUSIXQUARE Hangul is the
app's own subsets of `fonts/PretendardVariable.woff2`, Hangul only, in every
stack of every UI. The train reports are
[docs/design/app-font-inter-noto-2026-10-31.md](../docs/design/app-font-inter-noto-2026-10-31.md)
and
[docs/design/app-hangul-pretendard-2026-11-02.md](../docs/design/app-hangul-pretendard-2026-11-02.md).

Since the public-page font train (owner decision 2026-11-02 evening) every
page outside the app draws with the same faces and stacks (see
[Pages outside the app](#pages-outside-the-app)).
`fonts/PretendardVariable.woff2` stays in the repository as the recorded
source of the Hangul faces and the coverage reference: without it
`guard:font-assets` and both font generators fail. No page loads the whole
file any more and it is not deployed: the app and the public pages serve only
the Hangul subsets under their own name. The pre-rendered share images use
their own subset of `fonts/Pretendard-Bold.ttf`.

On 2026-11-17 the owner chose Inter's base forms for Latin and symbols and
its tabular forms for digits, and on 2026-11-18 which symbols: Inter draws
every symbol it has that the app could show, where Noto Sans KR or JP, or a
device font, drew ※ → ≤ ≈ ★ ✓ beside Inter's ± × ÷ ↑ ↓. Google serves Inter
only as seven subsets, which lack those symbols, so `fonts/inter-full.ttf`,
the full Inter of the same build from google/fonts, stays in the repository
as the recorded source of Inter's symbol faces (see
[Inter symbol faces](#inter-symbol-faces)). Nothing serves the whole file and
it is not deployed.

## Faces

| Family                                  | Files the app serves (inputs)                                                                                           | Draws                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Inter 4.001 (Google Fonts v20)          | `fonts/app/inter/`, 7 subsets (`fonts/inter/`), and `fonts/app/inter-symbols/`, 7 symbol faces (`fonts/inter-full.ttf`) | Latin, digits, Cyrillic, Greek, the marks in its own cmap and its symbols (※ → ≤ ★ ✓)      |
| MUSIXQUARE Hangul (Pretendard 1.309)    | `fonts/app/hangul/`, 87 subsets (`fonts/PretendardVariable.woff2`)                                                      | Hangul: the syllables, the modern compatibility jamo, ㈜ and the halfwidth jamo            |
| Noto Sans KR 2.004 (Google Fonts v40)   | `fonts/app/noto-sans-kr/`, 52 shards (`fonts/noto/noto-sans-kr/`)                                                       | the 98 Hangul Pretendard lacks, Hanja, CJK punctuation and symbols Inter lacks (♪ ∴ ◎ ⑩ ♠) |
| Noto Sans JP, SC, TC (Google Fonts)     | `fonts/app/noto-sans-{jp,sc,tc}/`, 120, 94 and 98 shards (`fonts/noto/noto-sans-{jp,sc,tc}/`)                           | kana (only JP), Han and CJK marks in the Han order of the UI                               |
| Noto Sans Thai, Arabic, Hebrew, 8 Indic | `fonts/noto/noto-sans-*/`                                                                                               | their own script                                                                           |

The Inter and CJK files the app serves are copies with the app's line box
baked in (see [Baked line box](#baked-line-box)), and Inter's symbol faces are
cut with the same box (see [Inter symbol faces](#inter-symbol-faces)); the
Hangul faces hold that box as Pretendard does (see
[Hangul faces](#hangul-faces)). The files in parentheses hold their inputs;
`fonts/noto/noto-sans-{jp,sc,tc}/` are Google's numbered shards.

- Inter's input is the seven variable subsets (`opsz` 14-32, `wght` 100-900)
  exactly as Google serves them. Its Latin subset keeps the contextual
  alternates (`calt`), so `->` draws as an arrow, `3x4` as `3×4` and a colon
  between digits sits raised, as Pretendard drew them.
- Noto Sans KR's input is Google's 120 numbered shards under Google's file
  names, re-encoded without the Korean `locl` lookup. Google's shards register
  `locl` for Korean in every script, so with `lang="ko"` a few marks (for
  example `‼` next to Hangul) take a Korean form that no other UI shows.
  Without it the Korean and English UIs shape every character alike. The
  copies keep the cmap, every outline and every other layout feature; only
  the Korean forms that `locl` produced, and lookups that touched nothing
  else, are gone. Shard #118 also loses its GDEF table, which held only an
  item variation store that the removed lookups alone used. Their bytes
  therefore differ from Google's while the names stay, and each copy keeps
  Google's copyright (name ID 0, with the Reserved Font Name) and license URL
  (name ID 14), since the files are served under `/assets/` with no license
  file beside them. The SIL OFL 1.1 allows this: the font's Reserved Font Name
  is "Source", not "Noto". The baked copies of every Inter and CJK face keep
  the name table unchanged as well.
- The four unnumbered Noto Sans KR shards (Latin, Cyrillic, Vietnamese) are
  not shipped: Inter draws those ranges. Of the 120 numbered ones the app
  serves 52: 67 held only Hangul that Pretendard draws, and #113 only ▲ and ▶,
  which Inter's shapes face draws. The 52 still contain Hangul glyphs, which
  their sheet no longer declares.
  Likewise Google's JP, SC and TC sheets list unnumbered Latin, Latin
  Extended, Cyrillic and Vietnamese faces and the Thai sheet two Latin faces;
  the generator reads none of them, so those 14 files are not in the
  repository (`scripts/lib/font-retirement.mts`).

## Hangul faces

`scripts/fonts/build-hangul-faces.mts` (`npm run generate:hangul-faces`)
cuts the Hangul faces from `fonts/PretendardVariable.woff2`: Pretendard
Variable 1.309 (its name ID 5) by Kil Hyung-jin, 2,057,688 B, sha256
`9599f12fd42fc0bce1cd50b47a0c022e108d7aa64dd0d1bb0ed44f3282d900b4`, in the
repository since 2026-02-23 (the deployed public copy of the same bytes was
retired by the public-page font train).

- Partition: one face per Noto Sans KR v40 numbered shard that declares
  Hangul the file draws (#2-#65, #94, #95, #100-#119), with that shard's
  number and only that Hangul, so Google's frequency grouping and numbering
  carry over; face 0 holds the halfwidth jamo, which no shard declares. 87
  faces, 11,277 code points, 2,506,376 B. Hangul is found by block or by
  Unicode Script, as the sheet generator cuts it. The file has no archaic
  compatibility jamo (U+3165-318C, U+318E) and no parenthesized or circled
  Hangul but ㈜ (U+3200-321B, U+3260-327B, U+327E); Noto Sans KR keeps those
  98 characters. Nor does it have the conjoining jamo (U+1100-11FF) or Jamo
  Extended-A and -B, and no app face declares those (Google's Noto Sans KR
  ranges never did), so a device font draws them, as in 9.0.32. The page
  language picks that font, so decomposed (NFD) Hangul, which chat keeps as
  sent, can look different in the Korean and English UIs; track titles are
  normalized to NFC.
- Each face is subset with the harfbuzz subsetter (subset-font on harfbuzzjs)
  and keeps the whole `wght` axis (45-930), so every outline and advance is
  Pretendard's at every weight; the generator compares every code point at
  the default instance and at 400, 500, 600 and 700. No layout feature
  reaches Hangul, so the faces carry none (no `locl` either: the Korean and
  English UIs shape Hangul alike).
- Line box: the file's own, 1950 / 494 / 0 of 2048 units in `hhea` and the
  OS/2 typo metrics with `USE_TYPO_METRICS` (win 1950 / 494). That is
  `HANGUL_LINE_BOX` in `src/i18n/font-metrics.ts`, the box every other app
  face is sized to, so the faces need no bake. Their sheet states the same
  box as descriptors (`HANGUL_FACE_METRICS`: `size-adjust` 100%,
  `ascent-override` 95.21%, `descent-override` 24.12%, `line-gap-override`
  0%). A browser that applies the overrides takes the Inter and Noto boxes
  from them as they are, but would take a face without them from its table
  metrics rounded to whole pixels: in current WebKit a 15 px Hangul line was
  18.33 px instead of 18. Safari on the owner's iPhone, which ignores the
  overrides, reads the same box from the file.
- Name: Pretendard is a Reserved Font Name, and the SIL OFL 1.1 (condition 3)
  forbids it as the primary name of a Modified Version, which a subset is.
  Every kept name record says MUSIXQUARE Hangul (PostScript
  MUSIXQUAREHangul) instead; the copyright (name ID 0, English and Korean),
  the license description (13) and the license URL (14) are the source's
  records unchanged. `scripts/fonts/sfnt-names.mts` rewrites the name table,
  since the subsetter cannot.
- `fonts/hangul-faces.json` records the source, the tool versions
  (subset-font 2.9.0, harfbuzzjs 1.6.4, fontverter 2.1.0, wawoff2 2.0.1) and
  each face's code points and digest. Without `--record`, a face subset again
  from its recorded source and code points must give its recorded bytes,
  also after a tool update; otherwise the run writes nothing and stops. A
  source file that differs from the record (its digest, version or axis) is
  refused the same way, so replacing `fonts/PretendardVariable.woff2` cannot
  cut every face again, and move every face URL, unnoticed. `--record`
  accepts new bytes or a new source after review, and `--check` subsets every
  face again in memory (about 20 s).

## Inter symbol faces

`scripts/fonts/build-inter-symbol-faces.mts`
(`npm run generate:inter-symbol-faces`) cuts Inter's symbol faces from
`fonts/inter-full.ttf`: google/fonts' `ofl/inter/Inter[opsz,wght].ttf`,
Inter 4.001 (`Version 4.001;git-66647c0bb`, the build Google cut the seven
subsets from), 876,576 B, sha256
`29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031`, Git blob
`047c92f6e2212473dc436020afed689527076d44` (`interFull` in
`fonts/font-sources.json`). The file keeps a name without `[ ]` and a comma,
which shells expand.

- Selection: every code point the full Inter maps and no Google subset maps
  (280 of 1,227), but private use (Inter's 745 alternates, such as G.1),
  combining marks (123: a mark joins only a base of its own font, and the
  Google subsets draw the letters, so the device font keeps drawing them) and
  emoji presentation (⬜). By owner decision (2026-11-18) the enclosed
  alphanumerics (① to ⑨, Ⓐ to Ⓩ, ➀ to ➈ and the squared letters) stay with
  the families that draw them, so a series never switches family midway
  (Inter lacks ⑩, ⓐ and ➉), and ↩ ↪ ⏏ ❤ (U+21A9, U+21AA, U+23CF, U+2764)
  stay with the device font that draws them today, which a phone may show as
  color emoji. The full Inter lacks ♪, ∼ and ≒, which stay where they were.
- Faces, by block, in the sheet after Google's seven: spaces (15 code points:
  the spaces and the dashes ‐ ‑ ‒ ―), punctuation (49: ※ ‼ ⁉ ‣ ‡ ‰ ‥ and
  more), arrows (34: → ← ↔ ⇒ ⟶), math (19: ≤ ≥ ≈ ≠ √ ∞ ∑), letterlike (55: ℃
  Ⅰ to ⅿ ฿ and more), fractions (59: ⅓ ⁴ ₂ and the other super- and
  subscripts) and shapes (49: ■ ● ▲ ▶ ★ ☆ ♡ ✓ ✗ ⌘ and more), 67,472 B in all.
  A page downloads a face only when it shows one of its code points: the
  player's "≈320 kbps · MP3" and "≤256 kbps · DISPLAY" fetch the math face
  (7,116 B) where they fetched a Noto Sans KR or JP shard of 11.8 to 25.3 KB,
  and the French start screen's narrow no-break space the spaces face
  (1,592 B), where a device font drew it. Chromium also fetches the spaces
  face for text with `hyphens: auto` in a language it hyphenates, such as the
  English start screen's buttons (`.adaptive-action-group`): it looks up the
  hyphen ‐ (U+2010), which only that face has. It still draws the
  hyphen-minus of Inter's latin face at a break, as before (measured: the
  same pixels as with `hyphenate-character: "-"`). The Korean start screen
  hyphenates nothing.
- Each face is a harfbuzz subset (subset-font on harfbuzzjs) of the full Inter
  with its code points only, the whole `opsz` and `wght` axes, the layout
  features and name records Google's subsets keep (so no `case`, `ss` or `cv`
  forms: Inter's base forms; `tnum` stays) and no glyph names. It is encoded
  as WOFF2 and decoded again, the Inter box of `src/i18n/font-metrics.ts`
  (2006 / 508 / 0 of 2048 with `USE_TYPO_METRICS`, win 2269 / 660 kept) is
  baked into that layout as into Google's Inter faces, and the result is
  encoded. Each face's `unicode-range` is its cmap, with the descriptors of
  the other Inter faces.
- Before anything is written the run checks that the full Inter is the build
  of the subsets (the same name ID 5, and every code point a subset maps with
  the same outline and advance at the default instance and every corner of
  `opsz` 14 and 32 with `wght` 100, 400, 700 and 900), and for every face
  that its glyf table holds bytes (OTS, in Chromium and Firefox, refuses a
  face whose glyf table has none, which a face of spaces alone would be),
  that every code point keeps the full Inter's outline and advance at those
  instances, that the WOFF2 round trip and the bake change nothing but the
  box, and the cmap, axes, features, name records and checksums.
- `fonts/inter-symbol-faces.json` records the source, the tool versions, the
  rule and what each exclusion leaves out, the features, the name IDs, the
  box and each face's code points and digest. As for the Hangul faces, a
  face cut again must give its recorded bytes, also after a tool update, and
  a full Inter that differs from the record is refused; `--record` accepts
  new bytes or a new source after review, and `--check` cuts every face again
  in memory (about 2 s).
- The CJK cut takes these code points out of the four CJK families: Noto Sans
  KR gives up 86 and drops shard #113 (▲ ▶), Noto Sans SC gives up 76 and
  drops #91 (‐ ‑ ‒ ― ‖ ‡ ‥ ‰ ‵ ‼ ⁉ ⁴), JP gives up 90 and TC 78. The script
  faces keep what their own ranges declare, so the Arabic and Hebrew UIs,
  whose script face comes first, still draw ‐ (and in Arabic ‑ and ⁏) with it.

## Sheets

The app's 17 font sheets are listed in `src/i18n/app-font-contract.ts`:

- `css/fonts/app/` holds the seven sheets `scripts/fonts/build-font-sheets.mts`
  generates: `font-inter.css` (14 faces: Google's 7 and the 7 symbol faces),
  `font-hangul.css` (87), `font-noto-kr.css` (52), `font-noto-jp.css` (120),
  `font-noto-sc.css` (94), `font-noto-tc.css` (98) and `font-noto-thai.css`
  (1). Do not edit them by hand.
- The ten single-script sheets (Arabic, Hebrew and the eight Indic scripts)
  are Google's sheets in `css/fonts/`.

The generator starts from `fonts/font-sources.json` and Google's sheets in
`css/fonts/` (left unchanged as its inputs) and edits the ranges so every
script has exactly one family:

- Inter draws what its cmap covers inside its Google ranges, and its symbol
  faces declare exactly their cmaps. Those code points are cut from the four
  CJK families by Inter's cmap, never by its declared ranges, so a mark no
  Inter face has (the soft hyphen U+00AD) stays in the CJK families instead
  of falling to a device font.
- MUSIXQUARE Hangul declares exactly each face's cmap. The Hangul it draws
  is removed from all four CJK families, the Hangul only Noto Sans KR draws
  from JP, SC and TC, and the kana Noto Sans JP draws from KR, SC and TC,
  each found by block or by Unicode Script (parenthesized and circled Hangul
  such as ㈜ and ㉠, circled and square katakana such as ㋖ and ㌔ sit
  outside the blocks). A character its owners lack stays where it is drawn.
- Invisible marks (U+200B-200F, U+202F, U+2060-2064, U+FEFF) belong to no CJK
  family. In the shared stack Inter draws U+200B, U+202F (its spaces face)
  and U+FEFF, Noto Sans Thai U+200C and U+200D (a script-first UI's own face
  draws them there), Noto Sans Arabic U+200E and Noto Sans Hebrew U+200F; the
  device font draws U+2060-2064.
- Each CJK face declares only the characters its own file draws, so an emoji
  or a stray mark never makes the browser download a shard that cannot draw
  it. Faces left empty are dropped.
- Every Inter, Hangul and CJK face carries the size and line-box descriptors
  of `src/i18n/font-metrics.ts` (CSS cannot import, so a parity test pins each
  face to that one home): CJK `size-adjust` 94% with `ascent-override`
  101.29%, `descent-override` 25.66% and `line-gap-override` 0%; Inter 97.2%,
  97.96%, 24.82% and 0%; MUSIXQUARE Hangul 100%, 95.21%, 24.12% and 0%. The
  overrides are Pretendard's ascent and descent divided by the size, so line
  boxes stay where Pretendard put them. Each Inter and CJK face points at its
  baked copy in `fonts/app/`, which holds the same box in its own tables, and
  Inter's symbol faces hold it from their own generator; the Hangul faces are
  Pretendard's size and box already.

Generated sheets carry a `font-` prefix so their emitted names never collide
with Google's `noto-*.css` sheets, which the build and the retryable
stylesheet loader match by name. Keep that prefix for any new app sheet.

## Baked line box

Safari applies `size-adjust` but not `ascent-override`, `descent-override` or
`line-gap-override`, so a `line-height: normal` line there takes its box from
each file's own vertical metrics. With Google's files a 15 px Hangul line was
about 20 px high instead of 18 px, and with several playlists the Playlist
title sat higher than the other tab titles. The owner chose on 2026-11-01 to
bake the box into the files rather than patch `line-height` in CSS
([report](../docs/design/app-font-baked-metrics-2026-11-01.md)):

- `scripts/fonts/build-app-faces.mts` (`npm run generate:app-faces`) copies
  every Inter and CJK face the app sheets keep into `fonts/app/<family>/`,
  under its input's file name, with the box of `src/i18n/font-metrics.ts` in
  `hhea` and the OS/2 typo metrics and `USE_TYPO_METRICS` set: 2006 / 508 / 0
  of 2048 units for Inter, 1013 / 257 / 0 of 1000 for the CJK families. Those
  are the nearest units to the descriptors, which a browser scales by
  `size-adjust` just as it scales the file's own metrics. Inter's symbol
  faces have no input file: their generator bakes the same Inter box into
  its cut of the full Inter (see [Inter symbol faces](#inter-symbol-faces)).
- Nothing else changes: outlines, advances, cmap, layout tables, `BASE`,
  `vhea` and `vmtx` stay, and so do the win metrics (Inter 2269 / 660, CJK
  1160 / 288), so a renderer that clips glyphs to them (GDI) clips nothing
  new. With `USE_TYPO_METRICS` set, no current browser takes line spacing from
  them.
- The sheets keep the four descriptors, so Chromium draws exactly what it drew
  with the input files (measured on Windows). Firefox applies the same
  descriptors, so no change is expected there, but it was not measured: the
  bake changes the face metrics Firefox reads (`hhea`, typo and, for CJK,
  `USE_TYPO_METRICS`), and whether the overrides mask every value it derives
  from them has not been checked. Whether the three overrides stay is an
  owner question in the report.
- Whole units cannot equal two-decimal percentages: the baked box is within
  0.0004 em of the descriptors, not equal to them. A line drawn from the files
  (Safari) can therefore be 1 px taller or shorter than one drawn from the
  descriptors (Chromium, Firefox) at sizes next to a pixel rounding boundary:
  a CJK line at 14.5 px, and the fluid `clamp()` sizes of the setup overlay
  and the desktop demo at some window widths and heights (the report lists
  them). A WebKit that applies the overrides, as Playwright's does, applies
  them without rounding the ascent and descent, so its baselines then fall
  between pixels.
- Safari 15 and 16 (the oldest Safari the app's CSS targets) ignore
  `size-adjust` too and draw the baked units unscaled. Because the bake
  divides by `size-adjust`, CJK and Latin move in opposite directions there
  against the shipped box of (1950 + 494) / 2048 = 1.193 em. CJK lines come
  nearer but not equal: 1.448 em before, 1.27 em now (13, 15 and 28 px lines
  at 16, 19 and 35 px, against 15, 18 and 34). Latin lines get taller: Google's
  Inter box was 1984 / 494 (1.210 em) and the baked one is 2006 / 508
  (1.228 em), so with the ascent and descent rounded separately a Latin-only
  line is 1 px taller at 28 and 2 px taller at 6 of the 81 half-pixel sizes
  from 8 to 48 px, none shorter (for example 17 px 20 to 21, 20 px 24 to 25,
  24 px 29 to 30, 34.5 px 41 to 43), and unchanged at 13, 15, 16 and 28 px.
  The files stay as they are, since Safari 17 and later need the bake.
- `fonts/app-faces.json` records each copy: the digests of its input and of
  itself, the box, the win metrics it keeps and the wawoff2 version. Without
  `--record`, a face baked again from its recorded input and box must give its
  recorded bytes, also after a wawoff2 update (an update that gives the same
  bytes only replaces the recorded version); otherwise the run writes nothing
  and stops. `--record` accepts new bytes after review, and `--check` bakes
  every face again in memory (about 100 s).

## Stacks

`css/style.css` defines the stacks on `:root`:

- `--font-sans-ui` is Inter, then MUSIXQUARE Hangul (`--font-hangul`), then
  the four CJK families in the Han order, then the script families, then the
  system fonts. Every stack, the Japanese and Chinese ones too, puts
  MUSIXQUARE Hangul right after Inter. The Korean, English and
  every other UI without its own Han order or script face read it as
  `--font-sans`, so the Korean and English stacks are one variable.
- Han order: the Japanese, Simplified Chinese and Traditional Chinese UIs put
  their own family first (`--font-sans-ja`, `--font-sans-cjk-sc`,
  `--font-sans-cjk-tc`). Every other UI uses one order chosen once per page
  from `navigator.languages` (`src/i18n/startup-han-order.ts`: the first of
  ko, ja, zh-Hans or zh-CN, zh-Hant or zh-TW or zh-HK; Korean when none is
  found). The app sets `html[data-mxqr-han-order]` for the Japanese and
  Chinese orders and nothing for Korean.
- The Indic, Arabic and Hebrew UIs put their own script face first, then the
  shared stack; their ranges hold no Latin, so Latin is still Inter.
- Text the app detects as Japanese, Simplified or Traditional Chinese
  (`src/ui/user-text-font.ts`, from the text alone) takes that language's
  order through `.user-text-font-ja`, `-zh-hans` or `-zh-hant`, in every UI.
  Han without a language marker follows the UI's order.
- The language picker draws each native name with its language's stack, so
  the names look the same in every UI.

## Loading

`src/i18n/locale-fonts.ts` is the only code that loads the app's font sheets
and asks the browser for their faces; its timing values live in
`src/i18n/font-loading-policy.ts`. Nothing font-related is in the initial
HTML, CSS or JavaScript graph and no font is preloaded, so the first paint
never waits for a font (the initial transfer budget holds eager font bytes at
0). Declaring a sheet downloads nothing; the browser fetches a shard when
text needs one of its characters.

- Phase A, when a language applies: Inter, the UI's own script sheet,
  MUSIXQUARE Hangul for every UI that is not Japanese or Chinese, the first
  family of its Han order, then Noto Sans KR for every UI that is not
  Japanese or Chinese. The Korean and English UIs declare the same sheets,
  in the same order and at the same moments, under every Han order.
- Phase B, after window load and the first idle slice: every other sheet, so
  every family is declared in every UI. It ignores data saver.
- The Han turn, in both phases, the retries and the language picker: each of
  the four CJK families draws Han, and the browser draws a character with the
  first family in the stack whose declared faces have it. So a Han family
  other than the UI's first one (Noto Sans JP in Japanese, SC or TC in
  Chinese, the Han order's first family in every other UI) waits while an
  attempt of that family's sheet is in flight. When its first attempt fails
  or is abandoned at its deadline, the owner tries it again at once instead
  of after the 10 s timer retry, and the other families wait for that
  attempt too; once it fails as well they are declared. Text marked
  `.user-text-font-ja`, `-zh-hans` or `-zh-hant` on the page when the turn
  is checked puts its own family right after the UI's first, and the
  remaining families wait for it the same way, so a Traditional Chinese
  title in the Korean UI draws with Noto Sans TC rather than whichever of JP
  and SC applied first. Families that text on the page names first are
  declared together: Simplified and Traditional Chinese lines shown at once,
  or the language picker's three Han names, can still draw one with
  another's family until its own applies. Phase B and the retries ask for
  the turn's families before the others. In phase A this puts Noto Sans KR
  after the first family under a Japanese or Chinese Han order. In App
  9.0.829 a first visit could declare a later family first when window load
  came before the font owner: the Japanese start screen then fetched 30 Noto
  Sans KR shards (1.19 MB) before its Noto Sans JP ones.
- Phase C, 10 s after phase B starts: the Korean, Japanese and Chinese UIs
  load the most frequent shards of the family that draws their own words
  (MUSIXQUARE Hangul #119-#100, 360,288 B, for Korean)
  (`src/i18n/font-prefetch-samples.ts`, generated) in idle batches of three,
  at most 20 faces and 400,000 B per page load, skipping shards already
  loaded. A batch runs only once the family's sheet is declared, and counts
  against the budget only when it drew a face. Faces are read only inside idle
  slices, each shard's face found by its recorded place in the sheet. It is
  skipped on data saver, 2G or offline and pauses while the page is hidden.
- A sheet attempt that neither loads nor fails within 8 s (doubled for each
  later attempt of the sheet, up to 64 s) is abandoned. A failed sheet is
  retried by a timer three times, 10 s apart in a visible idle slice and never
  while offline, and at once on `online`, when the page becomes visible and
  when it returns from the back-forward cache, each of which grants the three
  timer retries again. A face whose download failed stays in `error` for the
  life of the document, so the same events (and a failed prefetch batch)
  declare its sheet again, at most three times per sheet per page.

The service worker does not precache fonts; the hashed sheets and shards go
through its ordinary cache-first asset path. It does install the font owner
chunk itself with the app shell, and `src/i18n/index.ts` imports the owner
again on `online` and when the page becomes visible if its import failed, so
a first launch offline after an update recovers its fonts. The old
`musixquare-optional-vN` caches that held Pretendard are retired on update.

## Pages outside the app

Every page outside the app (About and its 42 copies, privacy, terms, FAQ,
developers, translate, the sitemap, the blog and its articles, history, the
design system, events and admin) draws with
the app's faces and stacks and loads no font from script (owner decision
2026-11-02 evening). The build concatenates the app's processed sheets into
two stable sheets (`scripts/public-font-sheets.mts`, registered in
`vite.config.ts`; the groups are `src/i18n/public-font-contract.ts`):
`/web-fonts/first.css` holds Inter, MUSIXQUARE Hangul and Noto Sans KR, what
phase A declares for the Korean and English UIs, and `/web-fonts/rest.css`
the other 14 sheets. Their font URLs are the app's own hashed files, so a
page and the app share the HTTP cache. `public/web-fonts/stacks.css` mirrors
the app's stacks, its Han order rules included, and `/han-order.js`
(`browser/classic-runtime/han-order.ts`) marks the app's Han order on the
root from the browser's languages, as the app does.

Each page loads `/han-order.js` as a blocking script in its head, links
`first.css` and `stacks.css` in its head before its own stylesheets, and
links `rest.css` after its last script, so it declares every family and
downloads only the files for the characters on screen. The About copies
whose language needs a face outside `first.css` on the first paint
(Japanese, Chinese, Thai, Arabic, Persian, Urdu, Hebrew and the Indic
languages) link `rest.css` in the head. The PRO sign-in page under
`/events/` links no `rest.css`, so its deferred scripts wait for no sheet
beyond the first two. Page CSS declares no face and sets no stack; text reads
`var(--font-sans, …system fonts)`, language names read the stack the app's
picker gives their language, and only device monospace for code and
Google's sign-in button name a family (`scripts/lib/public-font-pages.mts`).
The App Worker links the same URLs (`src/i18n/public-font-urls.ts`) on the
admin page and the blog article it renders, serves `/web-fonts/` with the
public-page cache policy, and admits the three sheets and `/han-order.js`
while the site is under maintenance. The service worker installs no font
sheet. The maintenance page the Workers render keeps the device's fonts. The
windows that stand alone in the look of the app's dialog, the sign-in
completion page `account-complete.html`, the missing page `404.html` and the
service worker's offline page, link none of the shared sheets, so that
nothing holds back the deferred script that tells the app sign-in finished:
once that message is out, the script adds `first.css` and `stacks.css` (and
`rest.css` where its language needs it), each for print until all have
loaded, when they turn to every medium together (one that fails leaves the
others for print), and the text waits invisible for its faces, 600 ms at most
(`public/notice-window.css`, `browser/notice-window.ts`). The success window,
which closes itself 250 ms after its message, ends that wait 200 ms after it.

The train retired what only the public pages used
(`scripts/lib/font-retirement.mts`): the deployed Pretendard copy
`public/designsystem/fonts/`, `css/pretendard.css`,
`public/designsystem/src_ref/`, About's and the sitemap's font loaders, and
Google's Noto Sans Cyrillic and Greek sheets with their files (Inter draws
both scripts everywhere).

## Provenance and regeneration

- `fonts/font-sources.json` is the provenance record. For each file it keeps
  the Google URL, Google's `unicode-range`, and the sha256 and size of both the
  downloaded (`source`) and the committed (`shipped`) bytes, plus the versions
  of the tools that made the Noto Sans KR copies (subset-font 2.9.0 on
  harfbuzzjs 1.6.3, fontverter 2.0.0, wawoff2 2.0.1, all GSUB and GPOS
  features except `locl`, every glyph kept, name IDs 13 and 14 kept). The
  builder checks each copy's cmap, outlines and metrics at wght 400 and 700,
  its shaping with and without Korean at the default instance and at wght 400
  and 700, and its copyright and license names, before it writes the copy.
- `fonts/app-faces.json` is the record of the baked app faces (see
  [Baked line box](#baked-line-box)), written by `npm run generate:app-faces`.
- `fonts/font-sources.json` also records the full Inter (`interFull`): the
  download URL (google/fonts on `main`), the upstream path, the Git blob id
  that pins the bytes behind that URL, and the sha256 and size of the
  committed file, which is the download unchanged.
- `fonts/hangul-faces.json` is the record of the Hangul faces (see
  [Hangul faces](#hangul-faces)), written by `npm run generate:hangul-faces`.
- `fonts/inter-symbol-faces.json` is the record of Inter's symbol faces (see
  [Inter symbol faces](#inter-symbol-faces)), written by
  `npm run generate:inter-symbol-faces`.
- `npm run generate:font-sheets` first subsets the Hangul faces, cuts Inter's
  symbol faces and bakes the app faces that are new or changed, then writes
  `css/fonts/app/` and `src/i18n/font-prefetch-samples.ts`
  (`-- --check` compares the sheets and checks the Hangul, symbol and baked
  faces against their records without cutting or baking them again;
  `npm run generate:app-faces -- --check` bakes them again).
- `npm run generate:noto-kr -- --check` verifies the shipped Noto Sans KR
  files against the record and that no `locl` lookup is left.
- To refresh from Google, download the CSS and the files into a new empty
  folder and run `node scripts/fonts/record-font-sources.mts` (its header lists
  the arguments), then `npm run generate:noto-kr -- --source <folder> --record`
  and `npm run generate:font-sheets`. Without `--record`, the Noto Sans KR
  build must reproduce the recorded shipped bytes exactly. New Inter subsets
  must be the build of the recorded full Inter, or the recorder stops: pass
  the full Inter of their build with `--inter-full <file>` (or record it alone
  with `node scripts/fonts/record-font-sources.mts --inter-full <file>`), then
  `npm run generate:inter-symbol-faces -- --record` before
  `npm run generate:font-sheets`.

## Verification

- `npm run guard:font-assets` checks the source: the Inter and Noto Sans KR
  inputs against `fonts/font-sources.json`, the full Inter against its record
  there (its bytes, Git blob, version and axes) and against the subsets (the
  same build: name ID 5, outlines and advances), Inter's symbol faces against
  `fonts/inter-symbol-faces.json` (the source, the selection and partition
  recomputed from the cmaps, the files, the box, a glyf table with bytes,
  the axes, features and names), the baked app faces against
  `fonts/app-faces.json` (the box in `hhea` and the OS/2 typo metrics with
  `USE_TYPO_METRICS`, the input's win metrics, valid checksums and no other
  change from the input), the Hangul faces against `fonts/hangul-faces.json`
  (the source's digest, the partition, Hangul only, the source's box and
  `wght` axis, no layout feature, their own name), the generated sheets
  against their generator, every face self-hosted with the descriptors of its
  family, every text stack (the Korean and English ones identical under every
  Han order), no app rule that applies in only one of the Korean and English
  UIs whatever it sets (but the recorded rules for translated UI copy), no
  rule that turns Inter's contextual alternates off, no `@font-face` in
  `css/app.css` or its imports, Inter then MUSIXQUARE Hangul ahead of the
  CJK families in every stack, one family per script (by block and by
  Unicode Script), and coverage: every non-PUA character Pretendard drew,
  every character of the catalogs and `index.html`, the KS X 1001 repertoire
  and the text symbols of the punctuation, letterlike, arrow, math, technical,
  geometric, symbol, dingbat and CJK punctuation blocks has a self-hosted face
  in every stack, except the recorded
  `scripts/fonts/uncovered-code-points.txt`, which must name exactly the gaps.
  It also checks that nothing in the app names or preloads Pretendard (the
  Hangul faces are named MUSIXQUARE Hangul), the pages outside the app (their
  font links, page CSS and inline styles, and that `stacks.css` and each page
  resolve `--font-sans` like the app), and that what the public-page font
  train retired stays retired: nothing a page, the app or a Worker ships
  loads or names Pretendard as a font but the recorded places (text that
  credits it may stay), and the deleted files stay deleted
  (`scripts/lib/font-retirement.mts`).
- `npm run guard:font-build` adds the build: no font in the initial graph of
  the app document or its localized copies, each app sheet its own lazy CSS
  asset with root-relative WOFF2 files, the built Inter and CJK faces equal
  to their baked copies, the symbol faces to `fonts/app/inter-symbols/` and
  the Hangul faces to `fonts/app/hangul/`, no font in the service worker's install manifests
  (which do install the font owner chunk), `/web-fonts/` built from the app
  sheets, every built public page's font links, and nothing retired in the
  build.
- Unit tests: `src/i18n/__tests__/font-*.test.ts` (`font-baked-metrics`
  reads the tables of every app face itself; `font-stack-identity` requires
  Inter for ≤ ≈ → ★ ※ ✓ and the other symbols in every UI, and leaves the
  owner's exclusions off Inter), `hangul-faces.test.ts`,
  `inter-symbol-faces.test.ts`,
  `sfnt-names.test.ts`, `app-face-metrics.test.ts`,
  `locale-fonts.test.ts`, `public-font-*.test.ts`, `public-han-order.test.ts`,
  `src/core/__tests__/app-font-guard.test.ts` and `font-retirement.test.ts`.
- `e2e/font-line-boxes.test.ts` (local, on the e2e build) serves the Inter,
  Hangul and CJK sheets without the three overrides, as Safari on the owner's
  iPhone reads them, and requires the line boxes of Latin, Hangul, mixed,
  kana, Han and symbol lines at 13, 14.5, 15 and 28 px and the four tab titles to stay
  where the shipped sheets put them, but the recorded 1 px of the kana and Han
  lines at 14.5 px (18 against 17). It also opens the shipped sheets in
  Playwright's WebKit, which applies the overrides, and requires Hangul and
  mixed lines with the height and baseline of Latin ones, within 1/64 px, at
  those sizes and every half pixel from 8 to 48 px. It opens the Korean UI
  only; the reports' measurements and the 42-language sweep cover the other
  UIs.
- `e2e/font-baked-pixels.test.ts` (local, on the e2e build) answers every
  request for a baked face with its input file in a second context, and for
  a symbol face with the face holding the full Inter's own box, and requires
  the start screen, the four tab screens and the chat in the Korean and
  English UIs, and desktop Home and Playlist, to be the same PNG as with the
  baked faces.
- `e2e/font-identity.test.ts` (local, on the e2e build) draws the same chat
  and track titles in a fresh Korean and a fresh English UI and compares the
  faces of every character, the widths and the pixels, and checks what each
  UI fetches. A line with the player's "≤256 kbps · DISPLAY" and symbols of
  every symbol face must draw from Inter alone, and no face may end in error.
  Its line of symbols no self-hosted face draws (☺ ℹ ∼ ◈) is recorded for both
  UIs and kept out of the comparison until a face draws them.
- `e2e/font-han-turn.test.ts` (local, on the e2e build, Chromium) holds the
  font owner until window load and the UI's first Han sheet until phase B
  has run and every other requested sheet has drawn, and requires that the
  Japanese, Simplified and Traditional Chinese start screens, and Han in the
  English UI under a Japanese Han order, ask for no shard of another Han
  family and draw their Han with their own. Two Japanese rows fail that
  sheet's first request, at once or while the other families wait for it,
  and hold the owner's second attempt instead. Two rows lay a marked
  Traditional Chinese line over the Korean and Japanese start screens and
  hold Noto Sans TC: only it and the UI's first family may draw the line.
  It gives each CJK name a face that never loads, so an installed Noto Sans
  KR, SC or TC (a Windows 11 PC can have them) cannot draw the Han
  meanwhile.

## Licensing and fallback behavior

- A missing font does not prevent the app shell from loading, but affected
  text falls back to a system font until the font arrives. A character no
  self-hosted face draws (the recorded gaps: some IPA letters, combining
  marks, and letterlike, math, technical, symbol and dingbat characters such
  as ☺ ℹ ∼ ≒ ◈ and ↩ ↪ ⏏ ❤) always uses a system font, which the
  browser picks by the page language, so it can differ between the Korean and
  English UIs.
- Inter is licensed under the **SIL Open Font License 1.1** (see
  `INTER_LICENSE.txt`), which names no Reserved Font Name, so the symbol
  faces cut from `fonts/inter-full.ttf` keep the name Inter.
- Noto fonts are licensed under the **SIL Open Font License 1.1** (see the
  Noto license files in this directory).
- Pretendard, the source of MUSIXQUARE Hangul (in the app and on the public
  pages) and of the share images, is licensed under the **SIL Open Font
  License 1.1** with the Reserved Font Name Pretendard (see
  `PRETENDARD_LICENSE.txt`). The Hangul faces are Modified Versions under
  their own name and keep the copyright and license records.
  `fonts/PretendardVariable.woff2` is the canonical source copy and stays as
  the source of the Hangul faces; no page loads it and it is not deployed.
  The share images are rendered offline from `fonts/Pretendard-Bold.ttf`
  through its subset `public/fonts/og-pretendard-bold.ttf`.
