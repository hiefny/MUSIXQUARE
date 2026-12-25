(function applyInitialEventTheme() {
  try {
    const mode = localStorage.getItem('musixquare-theme') || 'system';
    const dark =
      mode === 'dark' ||
      (mode !== 'light' &&
        Boolean(window.matchMedia) &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    const theme = dark ? 'dark' : 'light';
    const themeColor = dark ? '#121212' : '#fafafb';

    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor);
  } catch (_error) {
    // The dark HTML default remains usable when storage or matchMedia is unavailable.
  }
})();

(function applyInitialEventContrast() {
  // The app's contrast choice (src/core/contrast.ts): more=forced on,
  // normal=forced off, and no attribute=the OS preference, read by event.css.
  try {
    const preference = localStorage.getItem('musixquare-contrast');
    if (preference === 'on') document.documentElement.setAttribute('data-contrast', 'more');
    else if (preference === 'off') document.documentElement.setAttribute('data-contrast', 'normal');
  } catch (_error) {
    // Without storage the OS preference decides.
  }
})();
