import {
  appLanguageFromPathname,
  localizedAppEntryPath,
  localizedAppPath,
  type LanguageCode,
} from './locales.ts';

type LocalizedAppPathUpdate = 'unowned' | 'unchanged' | 'replaced' | 'navigating';

export function currentAppPathLanguage(): LanguageCode | null {
  try {
    return appLanguageFromPathname(window.location.pathname);
  } catch {
    return null;
  }
}

function updateKnownLocalizedAppUrlMetadata(code: LanguageCode): void {
  updateAppUrlMetadata(localizedAppPath(code));
}

/**
 * A PRO room keeps its own address while it is open, and phone browsers share
 * and bookmark the canonical link instead of the address bar.
 */
export function updateRoomUrlMetadata(roomCode: string): void {
  updateAppUrlMetadata(`/${roomCode}`);
}

function updateAppUrlMetadata(path: string): void {
  const url = `https://musixquare.com${path}`;
  document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.setAttribute('href', url);
  document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute('content', url);
}

const ROOT_APP_TITLE = 'MUSIXQUARE';
const ROOT_PREVIEW_IMAGE = 'https://musixquare.com/og-image.png';
const ROOT_PREVIEW_IMAGE_ALT = 'MUSIXQUARE: Play Together, Watch Together';

/**
 * Put the root page's share tags back after an invite address became `/`. The
 * invite document is the root document with only these tags rewritten
 * (rewriteInviteMeta in cloudflare/app-worker.ts), so nothing is downloaded.
 * The tab keeps its title unless it shows the invite's own.
 */
function restoreRootAppShareTags(): void {
  const set = (selector: string, content: string | undefined): void => {
    if (content) document.querySelector(selector)?.setAttribute('content', content);
  };
  const inviteTitle = document
    .querySelector<HTMLMetaElement>('meta[property="og:title"]')
    ?.content.trim();
  const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content;

  set('meta[property="og:title"]', ROOT_APP_TITLE);
  set('meta[name="twitter:title"]', ROOT_APP_TITLE);
  set('meta[property="og:description"]', description);
  set('meta[name="twitter:description"]', description);
  set('meta[property="og:image"]', ROOT_PREVIEW_IMAGE);
  set('meta[name="twitter:image"]', ROOT_PREVIEW_IMAGE);
  set('meta[property="og:image:alt"]', ROOT_PREVIEW_IMAGE_ALT);
  if (inviteTitle && document.title === inviteTitle) document.title = ROOT_APP_TITLE;
}

function requestFullDocumentNavigation(href: string): boolean {
  try {
    const navigationRequest = new CustomEvent<{ href: string }>('mxqr:locale-navigation-request', {
      cancelable: true,
      detail: { href },
    });
    if (!window.dispatchEvent(navigationRequest)) return true;
  } catch {
    /* CustomEvent may be unavailable in restricted or embedded contexts. */
  }

  try {
    window.location.assign(href);
    return true;
  } catch {
    return false;
  }
}

function isCanonicalRootAppPath(): boolean {
  try {
    return window.location.pathname === '/' || window.location.pathname === '/index.html';
  } catch {
    return false;
  }
}

/** Restore the shared root's own metadata in place. */
export function restoreRootAppHead(): void {
  if (!isCanonicalRootAppPath()) return;
  updateKnownLocalizedAppUrlMetadata('en');
  restoreRootAppShareTags();
}

export function currentAppPathMatchesLanguage(code: LanguageCode): boolean {
  const currentLanguage = currentAppPathLanguage();
  return currentLanguage === code || (code === 'en' && isCanonicalRootAppPath());
}

/**
 * The shared root keeps its URL and canonical while its UI follows the user's
 * language. Only explicit locale entries switch paths, without adding history
 * or discarding live app state. Room URLs and other paths remain unowned. A
 * real navigation remains the fail-safe for browsers whose History API is
 * unavailable, throws, or silently no-ops.
 */
export function updateLocalizedAppPath(resolved: LanguageCode): LocalizedAppPathUpdate {
  if (isCanonicalRootAppPath()) {
    updateKnownLocalizedAppUrlMetadata('en');
    return 'unchanged';
  }

  const currentLanguage = currentAppPathLanguage();
  if (currentLanguage === null) return 'unowned';

  const nextPath = localizedAppEntryPath(resolved);
  if (window.location.pathname === nextPath) return 'unchanged';

  const search = window.location.search;
  const hash = window.location.hash;
  const href = `${nextPath}${search}${hash}`;
  try {
    window.history.replaceState(window.history.state, '', href);
    if (
      window.location.pathname === nextPath &&
      window.location.search === search &&
      window.location.hash === hash
    ) {
      updateKnownLocalizedAppUrlMetadata(resolved);
      return 'replaced';
    }
  } catch {
    /* Fall through to a full document navigation. */
  }

  return requestFullDocumentNavigation(href) ? 'navigating' : 'unchanged';
}
