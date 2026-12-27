/**
 * MUSIXQUARE FOUC guard cleanup (index.html)
 *
 * Adds `body.fouc-loaded` once the main stylesheet has parsed (detected
 * via the --bg CSS variable that style.css defines on :root). The stylesheet
 * has its own `body { opacity: 0 }` rule that gets overridden when the
 * class is added.
 *
 * Falls back to a 3s timeout in case the stylesheet never loads (offline /
 * network failure) so the page isn't permanently blank.
 *
 * The guard lives in style.css; this script only toggles the reveal class.
 * The app's CSP must still allow inline styles: the boot splash is drawn by a
 * style block in index.html, and the Help and Terms text styles its links with
 * style attributes.
 */

/**
 * The failure screen's title, hint and Retry label by html[lang], from the App
 * dictionaries at build time (scripts/classic-runtime-assets.ts). A room link
 * and `/` are served in English, and no dictionary may load when this shows.
 */
declare const __MXQR_START_FAILURE_COPY__: Readonly<
  Record<string, readonly [title: string, hint: string, retry: string]>
>;

(function installFoucCleanup() {
  let revealed = false;
  let timedOut = false;

  function translateStartFailure(): void {
    // bootstrap.js has already resolved the language into html[lang].
    const copy = __MXQR_START_FAILURE_COPY__[document.documentElement.lang];
    if (!copy) return;
    const title = document.getElementById('bootstrap-failure-title');
    const hint = document.querySelector('#bootstrap-failure p');
    const retry = document.getElementById('bootstrap-retry');
    if (title) title.textContent = copy[0];
    if (hint) hint.textContent = copy[1];
    if (retry) retry.textContent = copy[2];
  }

  function failOpenSetupBootGuard(): void {
    const root = document.documentElement;
    if (!root.classList.contains('setup-boot-block')) return;
    if (document.getElementById('setup-overlay')?.classList.contains('active')) return;
    root.classList.add('setup-boot-failed');
    root.classList.remove('setup-boot-block');
    translateStartFailure();
    // The parser may still be waiting for CSS before it reaches Retry.
    document.addEventListener('DOMContentLoaded', translateStartFailure);
    // A touch enters the button before pressing, just as a pen or mouse does.
    document.addEventListener('pointerover', (event) => {
      if (!(event.target instanceof Element) || event.target.id !== 'bootstrap-retry') return;
      if (root.hasAttribute('data-keyboard-navigation')) return;
      if (event.pointerType === 'touch') root.removeAttribute('data-hover-pointer');
      else if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
        root.setAttribute('data-hover-pointer', '');
      }
    });
  }

  // A start is slow while its files still arrive, and hung once none has for
  // BOOT_STALL_LIMIT_MS. BOOT_LIMIT_MS from the start of the page ends either.
  const BOOT_STALL_LIMIT_MS = 15_000;
  const BOOT_LIMIT_MS = 60_000;
  const RETRY_RELOAD_LIMIT_MS = 5_000;

  function bootWaitLeftMs(): number {
    try {
      let lastArrival = 0;
      for (const entry of performance.getEntriesByType('resource')) {
        if (!/\.(?:css|js)(?:\?|$)/u.test(entry.name)) continue;
        lastArrival = Math.max(lastArrival, (entry as PerformanceResourceTiming).responseEnd);
      }
      return Math.min(lastArrival + BOOT_STALL_LIMIT_MS, BOOT_LIMIT_MS) - performance.now();
    } catch {
      // Without resource timing nothing shows that the start still moves.
      return 0;
    }
  }

  function failOpenHungBoot(): void {
    const left = bootWaitLeftMs();
    if (left > 0 && document.documentElement.classList.contains('setup-boot-block')) {
      setTimeout(failOpenHungBoot, left);
      return;
    }
    failOpenSetupBootGuard();
  }

  // The asset server gives a 404 for an app file the file's own one-year
  // lifetime. A page opened while a deploy still spread would keep failing on
  // the browser's copy of that 404, so load such files again past it.
  async function reloadStoredMisses(): Promise<void> {
    const files = document.querySelectorAll('script[src*="/assets/"], link[href*="/assets/"]');
    await Promise.all(
      Array.from(files, async (file) => {
        const url = file.getAttribute('src') || file.getAttribute('href') || '';
        try {
          const stored = await fetch(url, { cache: 'only-if-cached', mode: 'same-origin' });
          if (stored.status === 404) await (await fetch(url, { cache: 'reload' })).arrayBuffer();
        } catch {
          // Not in the browser's cache, or the network is gone.
        }
      }),
    );
  }

  // Retry loads the page again, so it first clears what would fail it again.
  async function handleRetry(event: Event): Promise<void> {
    const form = event.target as HTMLFormElement;
    if (!form.querySelector('#bootstrap-retry')) return;
    event.preventDefault();
    await Promise.race([
      reloadStoredMisses(),
      new Promise((resolve) => setTimeout(resolve, RETRY_RELOAD_LIMIT_MS)),
    ]);
    form.submit();
  }

  function handleEarlyAppModuleError(event: Event): void {
    const target = event.target as {
      src?: unknown;
      href?: unknown;
      rel?: unknown;
      tagName?: unknown;
    } | null;
    const failedStylesheet =
      target?.tagName === 'LINK' &&
      target.rel === 'stylesheet' &&
      typeof target.href === 'string' &&
      target.href.includes('/assets/') &&
      document.documentElement.classList.contains('setup-boot-block');
    const failedEntryScript =
      target?.tagName === 'SCRIPT' &&
      typeof target.src === 'string' &&
      /\/(?:src\/app\.ts|assets\/main-[^/?]+\.js)(?:\?.*)?$/u.test(target.src);
    const filename = (event as ErrorEvent).filename;
    const failedEntryEvaluation =
      typeof filename === 'string' &&
      /\/(?:src\/app\.ts|assets\/main-[^/?]+\.js)(?:\?.*)?$/u.test(filename);
    if (failedEntryScript || failedEntryEvaluation) failOpenSetupBootGuard();
    if (failedEntryScript || failedStylesheet) reloadStoredMisses().catch(() => undefined);
  }

  function reveal(): boolean {
    if (!document.body) return false;
    // Re-assert the class even after the first reveal. WebKit can restore a
    // cached document after rebuilding its render tree; pageshow/foreground
    // recovery must not trust the module-local flag more than the live DOM.
    document.body.classList.add('fouc-loaded');
    if (revealed) return true;
    revealed = true;
    return true;
  }

  function revealOnForeground(): void {
    if (document.hidden !== true) reveal();
  }

  function check(): void {
    // The timeout is the intentional CSS-failure escape hatch. Once it has
    // revealed the page, let the already-queued frame finish without starting
    // a permanent getComputedStyle/requestAnimationFrame loop.
    if (revealed) return;
    if (timedOut || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()) {
      reveal();
    }
    if (!revealed) requestAnimationFrame(check);
  }

  // requestAnimationFrame and timers may stay suspended while an installed
  // iOS PWA is cold-restored in the background. Parser/lifecycle events give
  // the shell non-animation paths to become visible immediately.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', reveal, { once: true });
  } else {
    reveal();
  }
  document.addEventListener('visibilitychange', revealOnForeground);
  window.addEventListener('pageshow', reveal);
  window.addEventListener('error', handleEarlyAppModuleError, true);
  document.addEventListener('submit', (event) => {
    handleRetry(event).catch(() => undefined);
  });

  requestAnimationFrame(check);
  setTimeout(() => {
    timedOut = true;
    reveal();
  }, 3000);
  // A hung module graph or bootstrap promise cannot report its own failure.
  // After a deliberately generous bound, replace the blank boot guard with a
  // reloadable failure surface. Normal setup removes the guard long before it.
  setTimeout(failOpenHungBoot, BOOT_STALL_LIMIT_MS);
  // style.css reveals the same surface, and the boot splash leaves 5 s later,
  // on a delay of their own that cannot see the files arrive: 15 s for a page
  // without this script, this script's own last limit here.
  document.documentElement.style.setProperty(
    '--setup-boot-failure-delay',
    `${BOOT_LIMIT_MS / 1000}s`,
  );
})();
