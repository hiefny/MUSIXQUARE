/**
 * Leaves the next visit a list of the font sheets this visit's start screen
 * was drawn with and of the faces its text used, so the page's first script
 * (browser/classic-runtime/bootstrap.ts, block 6) can declare those sheets and
 * load those faces before the app module arrives.
 *
 * The browser asks for a font file only once its sheet has applied and text
 * needs it. On every visit the start screen therefore showed in device fonts,
 * then the whole page was laid out again when the sheets arrived and once more
 * when the files did: its text moved twice and a first tap waited for both
 * layouts, even with every file already in the service worker's cache.
 *
 * The list is a hint. It counts only for the same app build, UI language and
 * browser languages (the three decide which sheets phase A declares), names
 * nothing but this origin's built sheets, and a browser without one starts as
 * before. It is written once for each such context: the first script loads
 * every listed face again, so a list rewritten on each visit could only grow.
 * src/i18n/locale-fonts.ts writes it and stays the owner of every sheet: its
 * loaders follow the links the first script added and import a sheet whose early
 * request failed. Registry RO-59.
 */

/** The localStorage key. bootstrap.ts keeps a copy; first-screen-fonts-bootstrap.test.ts pins it. */
export const FIRST_SCREEN_FONTS_KEY = 'musixquare-first-screen-fonts';

/**
 * At most this many faces are listed, one font file each, so a visit that went
 * on to a screen with much more text cannot slow the next start. The Japanese
 * start screen, the largest, uses 23.
 */
export const FIRST_SCREEN_FACES_MAX = 40;

interface FirstScreenFontSheet {
  /** The style sheet's path. */
  readonly path: string;
  /** The one family it declares. */
  readonly family: string;
  /** The faces the text used, by their place in the sheet. */
  readonly faces: readonly number[];
}

export interface FirstScreenFonts {
  /** App build, page language and browser languages (firstScreenFontsContext). */
  readonly context: string;
  /** In the order they were asked for. */
  readonly sheets: readonly FirstScreenFontSheet[];
}

/** A declared sheet, its family and the family's faces in document order. */
export interface DeclaredFontSheet {
  readonly link: HTMLLinkElement | null;
  readonly family: string;
  readonly faces: readonly FontFace[];
}

/**
 * What a list counts for. The build is the cache number of the first script's
 * address, which each release raises. bootstrap.ts joins the same three values.
 */
function firstScreenFontsContext(): string | null {
  const script = document.querySelector<HTMLScriptElement>('script[src*="/bootstrap.js?cache="]');
  if (!script) return null;
  const build = new URL(script.src).searchParams.get('cache');
  return build && [build, document.documentElement.lang, String(navigator.languages)].join('|');
}

/** Remember the declared sheets and the faces that were asked for, once per context. */
export function rememberFirstScreenFonts(declared: readonly DeclaredFontSheet[]): void {
  try {
    const context = firstScreenFontsContext();
    if (!context) return;
    // This context has its list. (Compared as text, so an unreadable one is replaced.)
    const start = JSON.stringify({ context }).slice(0, -1);
    if (localStorage.getItem(FIRST_SCREEN_FONTS_KEY)?.startsWith(`${start},`)) return;
    let left = FIRST_SCREEN_FACES_MAX;
    const sheets: FirstScreenFontSheet[] = [];
    for (const { link, family, faces } of declared) {
      // A development build declares its sheets in style elements.
      if (!link) continue;
      const used = faces
        .map((face, place) => (face.status === 'loaded' || face.status === 'loading' ? place : -1))
        .filter((place) => place >= 0)
        .slice(0, left);
      left -= used.length;
      sheets.push({ path: new URL(link.href).pathname, family, faces: used });
    }
    // Nothing has drawn yet: keep what an earlier visit left.
    if (left === FIRST_SCREEN_FACES_MAX) return;
    localStorage.setItem(
      FIRST_SCREEN_FONTS_KEY,
      JSON.stringify({ context, sheets } satisfies FirstScreenFonts),
    );
  } catch {
    // Storage is out of reach: the next visit starts as a first one.
  }
}
