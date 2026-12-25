/**
 * Browser chrome color integration.
 *
 * Mobile browsers use `theme-color` for the address/status/navigation bar.
 * Keep it in sync with the visible app surface instead of leaving it stuck
 * on whichever color was set during boot.
 */

type ResolvedTheme = 'dark' | 'light';

/** The header's colour while the stylesheet cannot be read. */
const FALLBACK_COLORS: Record<ResolvedTheme, string> = {
  dark: '#1a1a1a',
  light: '#ffffff',
};

function normalizeTheme(theme?: string | null): ResolvedTheme {
  return theme === 'light' ? 'light' : 'dark';
}

function getCurrentTheme(): ResolvedTheme {
  return normalizeTheme(document.documentElement.getAttribute('data-theme'));
}

/**
 * The header's own colour, which more contrast darkens. Forced colours give
 * the token a system colour name, which browser chrome may not read.
 */
function getHeaderColor(theme: ResolvedTheme): string {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue('--surface-1').trim();
    return value.startsWith('#') ? value : FALLBACK_COLORS[theme];
  } catch {
    return FALLBACK_COLORS[theme];
  }
}

function setThemeColorMeta(color: string): void {
  let metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
    metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  }
  metas.forEach((meta) => {
    meta.setAttribute('content', color);
  });
}

function setColorSchemeMeta(theme: ResolvedTheme): void {
  document.documentElement.style.colorScheme = theme;
  document.querySelectorAll<HTMLMetaElement>('meta[name="color-scheme"]').forEach((meta) => {
    meta.setAttribute('content', theme);
  });
}

export function syncAppThemeChrome(theme: string | null = getCurrentTheme()): void {
  const resolved = normalizeTheme(theme);
  setColorSchemeMeta(resolved);
  setThemeColorMeta(getHeaderColor(resolved));
}
