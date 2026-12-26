/**
 * What the lone windows outside the app share: the sign-in window
 * (classic-runtime/account-complete.ts), the missing page and the page without
 * internet (classic-runtime/notice-page.ts). Each is one notice in the look of
 * the app's own dialog (public/notice-window.css), in the visitor's language
 * and with the app's faces.
 *
 * public/notice-window.css ships as written and the sign-in message waits for
 * it, as for its script, so the notes on both are here. The sheet repeats the
 * app's dialog (.dialog, .dialog-title, .dialog-message and .dialog-primary in
 * css/style.css), its colours in both themes and its high contrast;
 * src/ui/__tests__/notice-window.test.ts holds the copies together. The hover
 * gate of the pages outside the app comes with these scripts, so the button
 * answers a mouse, and a press on an iPhone, as the app's does.
 */

import './classic-runtime/hover-pointer.ts';

/** Every app language by code, with its html lang. */
export const NOTICE_HTML_LANGS: Readonly<Record<string, string>> = {
  en: 'en',
  ko: 'ko',
  ja: 'ja',
  'zh-hans': 'zh-Hans',
  'zh-hant': 'zh-Hant',
  es: 'es',
  'pt-br': 'pt-BR',
  fr: 'fr',
  de: 'de',
  nl: 'nl',
  it: 'it',
  pl: 'pl',
  ru: 'ru',
  tr: 'tr',
  id: 'id',
  vi: 'vi',
  th: 'th',
  hi: 'hi-IN',
  bn: 'bn-BD',
  ta: 'ta-IN',
  te: 'te-IN',
  ms: 'ms-MY',
  fil: 'fil-PH',
  ar: 'ar',
  ur: 'ur-PK',
  he: 'he-IL',
  uk: 'uk-UA',
  ro: 'ro-RO',
  cs: 'cs-CZ',
  el: 'el-GR',
  fa: 'fa-IR',
  mr: 'mr-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  pa: 'pa-IN',
  sv: 'sv-SE',
  da: 'da-DK',
  nb: 'nb-NO',
  fi: 'fi-FI',
  hu: 'hu-HU',
  bg: 'bg-BG',
};

function hasLanguage(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(NOTICE_HTML_LANGS, code);
}

function matchLanguage(value: unknown): string | null {
  const normalized = String(value || '')
    .trim()
    .replace(/_/g, '-')
    .toLowerCase();
  if (!normalized || normalized === 'system') return null;
  if (normalized === 'zh-hans' || normalized.startsWith('zh-hans-')) return 'zh-hans';
  if (normalized === 'zh-hant' || normalized.startsWith('zh-hant-')) return 'zh-hant';
  if (normalized.startsWith('zh')) {
    return /(?:tw|hk|mo|hant)/.test(normalized) ? 'zh-hant' : 'zh-hans';
  }
  if (normalized === 'pt' || normalized.startsWith('pt-')) return 'pt-br';
  if (normalized === 'in' || normalized.startsWith('in-')) return 'id';
  if (normalized === 'iw' || normalized.startsWith('iw-')) return 'he';
  if (normalized === 'no' || normalized.startsWith('no-')) return 'nb';
  if (normalized === 'tl' || normalized.startsWith('tl-')) return 'fil';
  const [primary] = normalized.split('-');
  return primary && hasLanguage(primary) ? primary : null;
}

/**
 * The language of the notice, put on the document with its direction: the one
 * the address names (/ko/…), the one the visitor chose in the app, or the
 * browser's.
 */
export function applyNoticeLanguage(): string {
  const [, addressed = ''] = window.location.pathname.toLowerCase().split('/');
  let savedLanguage: string | null = null;
  try {
    savedLanguage = localStorage.getItem('musixquare-lang');
  } catch {
    /* Language storage is optional in restricted browsing contexts. */
  }
  const systemLanguages = navigator.languages?.length
    ? navigator.languages
    : [navigator.language || ''];
  const code =
    (hasLanguage(addressed) ? addressed : matchLanguage(savedLanguage)) ||
    systemLanguages.map(matchLanguage).find(Boolean) ||
    'en';
  const root = document.documentElement;
  root.lang = NOTICE_HTML_LANGS[code] ?? 'en';
  root.dir = code === 'ar' || code === 'fa' || code === 'he' || code === 'ur' ? 'rtl' : 'ltr';
  return code;
}

type NoticeFaces = 'app' | 'device';

/**
 * The app's faces for the window: Inter, MUSIXQUARE Hangul and Noto through
 * the app's stacks, from the sheets every page outside the app links
 * (src/i18n/public-font-urls.ts). Each is added for print, and they turn to
 * every medium together once all have loaded: while a sheet for the screen
 * loads, WebKit holds the page's rendering (its frames, and so the text's
 * capped wait in the sheet), and the app's stacks applied before first.css
 * names their faces made Chromium hold its frames for about 60 ms (a slow
 * first load, where stacks.css comes first; a sheet that fails leaves the
 * others for print). rest.css declares the faces of the languages whose own
 * script first.css lacks (restFontSheetInHead in
 * src/i18n/public-font-contract.ts; src/ui/__tests__/account-complete.test.ts
 * holds this copy). No Han order script: only the Japanese and Chinese copies
 * hold Han or kana, and their html lang puts their own family first.
 *
 * The text waits invisible until the root carries data-mxqr-fonts: 'app' once
 * the sheets have loaded and the faces the next frame's layout asks for are
 * ready, 'device' at once if a sheet fails, or when the caller says so. The
 * sheet's root reads var(--font-sans) over the device's fonts, which draw
 * until these sheets load and wherever they cannot. The title, the message and
 * the button label wait in no colour, a 600 ms CSS animation, so the cap holds
 * without this script; the card and the button draw at once. The mark ends the
 * wait, and without it the text shows when the wait ends, in the device's
 * fonts until the faces arrive.
 */
export function loadNoticeFaces(code: string): (faces: NoticeFaces) => void {
  const ownFacesInRest = [
    'ja',
    'zh-hans',
    'zh-hant',
    'th',
    'hi',
    'bn',
    'ta',
    'te',
    'ar',
    'ur',
    'he',
    'fa',
    'mr',
    'gu',
    'kn',
    'ml',
    'pa',
  ];
  const fontSheets = ['/web-fonts/first.css', '/web-fonts/stacks.css'];
  if (ownFacesInRest.indexOf(code) !== -1) fontSheets.push('/web-fonts/rest.css');
  const root = document.documentElement;
  const markFonts = (faces: NoticeFaces) => {
    if (!root.hasAttribute('data-mxqr-fonts')) root.setAttribute('data-mxqr-fonts', faces);
  };
  const awaitFaces = () => {
    if (!('fonts' in document)) {
      markFonts('app');
      return;
    }
    // The next frame lays the text out with the app's stacks, which asks for
    // exactly the faces it draws with. WebKit starts those loads only after
    // that frame, so ready is read a frame later, and settles once they have
    // loaded or failed.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.fonts.ready.then(
          () => markFonts('app'),
          () => markFonts('device'),
        );
      }),
    );
  };
  const links: HTMLLinkElement[] = [];
  let pendingSheets = fontSheets.length;
  for (const href of fontSheets) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.media = 'print';
    link.addEventListener('load', () => {
      pendingSheets -= 1;
      if (pendingSheets > 0) return;
      for (const sheet of links) sheet.media = 'all';
      awaitFaces();
    });
    link.addEventListener('error', () => markFonts('device'));
    links.push(link);
    document.head.appendChild(link);
  }
  return markFonts;
}
