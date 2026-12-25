/**
 * MUSIXQUARE — early HTML bootstrap (index.html, top of body)
 *
 * Synchronous setup that must run before the app stylesheet applies and the
 * app surface first paints (only the boot splash paints earlier):
 *   0. PRO owner claims: scrub fragment credentials and reject/scrub query
 *      lookalikes before any third-party script, then hand valid fragment
 *      claims to the app through one in-memory closure.
 *   1. Android: strip viewport-fit=cover so the system nav bar doesn't
 *      clip bottom content on some Android tablets / WebViews.
 *   2. Language preflight: resolve localStorage + system language and set
 *      html[lang] before CSS so locale font stacks match the first frame.
 *   3. Theme preflight: resolve dark/light from localStorage + system
 *      preference, apply data-theme + theme-color so the app's first paint
 *      matches the resolved theme. Avoids a flash of light → dark on PWA boot.
 *      The boot splash paints before this runs, so index.html's <head>
 *      preflight applies the same data-theme first (src/core/boot-preflight.ts).
 *   4. Contrast preflight: restore the local authored-contrast override.
 *      Automatic mode intentionally leaves no attribute so CSS can follow
 *      the live OS `prefers-contrast` query from the first paint.
 *   5. Boot splash continuity: after an app reset, show the splash's
 *      wordmark and loader where the reset screen showed them (the <head>
 *      preflight already shows them there from the first frame; this settles
 *      the splash for the runtime and removes the stamp).
 *   6. First-screen fonts: declare the font sheets the last visit's start
 *      screen used and load its faces, so its text is there in its own fonts
 *      from the start.
 *
 * Loaded as the first script, at the top of <body> right after the boot
 * splash (which paints from the document alone) and before the app
 * stylesheet and module graph. The FOUC guard lives in style.css and
 * fouc-cleanup.js reveals the body after that stylesheet has parsed. Keeping this bootstrap external lets the production
 * CSP omit `script-src 'unsafe-inline'`.
 */

(function installLegacyBrowserCompatibility() {
  // webOS TV 6.x ships Chromium 79. Its module loader is usable once the app
  // bundle is downlevelled, but ParentNode.replaceChildren arrived later. The
  // onboarding renderer calls it during every cold start, so install the
  // standards-shaped primitive before the stylesheet or module graph loads.
  function installReplaceChildren(prototype: object | undefined) {
    if (!prototype || 'replaceChildren' in prototype) return;
    try {
      Object.defineProperty(prototype, 'replaceChildren', {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function (this: ParentNode, ...nodes: Array<Node | string>) {
          const fragment = document.createDocumentFragment();
          for (let index = 0; index < nodes.length; index += 1) {
            const node = nodes[index];
            fragment.appendChild(typeof node === 'string' ? document.createTextNode(node) : node!);
          }
          while (this.firstChild) this.removeChild(this.firstChild);
          this.appendChild(fragment);
        },
      });
    } catch {
      // A constrained host object must not prevent the remaining first-paint
      // bootstrap or the app's explicit failure surface from running.
    }
  }

  installReplaceChildren(window.Element?.prototype);
  installReplaceChildren(window.Document?.prototype);
  installReplaceChildren(window.DocumentFragment?.prototype);

  // AbortSignal-owned DOM listeners arrived in Chromium 88. The application
  // uses that ownership model pervasively to retire setup, chat, and player
  // handlers; Chromium 79 otherwise accepts but ignores the signal member and
  // silently accumulates duplicate listeners after every navigation cycle.
  const eventTargetPrototype = window.EventTarget?.prototype;
  const abortControllerConstructor = window.AbortController;
  if (eventTargetPrototype && abortControllerConstructor) {
    const nativeAddEventListener = eventTargetPrototype.addEventListener;
    const nativeRemoveEventListener = eventTargetPrototype.removeEventListener;
    let signalOptionWorks = false;
    try {
      const probeTarget = document.createDocumentFragment();
      const probeController = new abortControllerConstructor();
      let probeCalled = false;
      const probeListener = function () {
        probeCalled = true;
      };
      nativeAddEventListener.call(probeTarget, 'mxqr-signal-probe', probeListener, {
        signal: probeController.signal,
      });
      probeController.abort();
      probeTarget.dispatchEvent(new Event('mxqr-signal-probe'));
      signalOptionWorks = !probeCalled;
      nativeRemoveEventListener.call(probeTarget, 'mxqr-signal-probe', probeListener);
    } catch {
      signalOptionWorks = false;
    }

    if (!signalOptionWorks) {
      try {
        Object.defineProperty(eventTargetPrototype, 'addEventListener', {
          configurable: true,
          enumerable: false,
          writable: true,
          value: function (
            this: EventTarget,
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | AddEventListenerOptions,
          ) {
            const signal =
              options && typeof options === 'object' ? (options.signal ?? undefined) : undefined;
            if (signal?.aborted) return;
            nativeAddEventListener.call(this, type, listener, options);
            if (!signal || !listener) return;

            const removeOnAbort = () => {
              nativeRemoveEventListener.call(this, type, listener, options);
              nativeRemoveEventListener.call(signal, 'abort', removeOnAbort);
            };
            nativeAddEventListener.call(signal, 'abort', removeOnAbort);
          },
        });
      } catch {
        // Continue to the existing app failure and diagnostics surfaces if a
        // vendor shell exposes a non-configurable EventTarget prototype.
      }
    }
  }

  // Chromium 79 predates abort reasons and throwIfAborted(). Route changes,
  // bounded HTTP signaling, and media transfers use the exact reason as a
  // semantic fence, so retain it on native signals rather than collapsing
  // every cancellation into an indistinguishable AbortError.
  const abortSignalPrototype = window.AbortSignal?.prototype;
  const abortControllerPrototype = window.AbortController?.prototype;
  if (abortSignalPrototype && abortControllerPrototype && !('reason' in abortSignalPrototype)) {
    const abortReasons = new WeakMap<AbortSignal, unknown>();
    const nativeAbort = abortControllerPrototype.abort;
    try {
      Object.defineProperty(abortSignalPrototype, 'reason', {
        configurable: true,
        enumerable: false,
        get: function (this: AbortSignal) {
          return abortReasons.get(this);
        },
      });
      Object.defineProperty(abortControllerPrototype, 'abort', {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function (this: AbortController, reason?: unknown) {
          if (!this.signal.aborted) {
            abortReasons.set(
              this.signal,
              reason === undefined
                ? new DOMException('This operation was aborted', 'AbortError')
                : reason,
            );
          }
          nativeAbort.call(this);
        },
      });
    } catch {
      // Keep the native cancellation primitive available even if a vendor
      // shell exposes non-configurable AbortController prototypes.
    }
  }
  if (abortSignalPrototype && !('throwIfAborted' in abortSignalPrototype)) {
    try {
      Object.defineProperty(abortSignalPrototype, 'throwIfAborted', {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function (this: AbortSignal) {
          if (this.aborted) throw this.reason;
        },
      });
    } catch {
      // SessionScope retains explicit signal.aborted checks at its boundaries.
    }
  }

  // Crypto.randomUUID arrived after Chromium 79. A few optional PRO paths use
  // it directly, so preserve secure IDs with getRandomValues instead of a
  // timestamp or Math.random fallback.
  const cryptoProvider = window.crypto;
  if (
    cryptoProvider &&
    typeof cryptoProvider.randomUUID !== 'function' &&
    typeof cryptoProvider.getRandomValues === 'function'
  ) {
    try {
      Object.defineProperty(cryptoProvider, 'randomUUID', {
        configurable: true,
        enumerable: false,
        writable: true,
        value: function (): `${string}-${string}-${string}-${string}-${string}` {
          const bytes = cryptoProvider.getRandomValues(new Uint8Array(16));
          bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
          bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
          let hex = '';
          for (let index = 0; index < bytes.length; index += 1) {
            hex += (bytes[index] ?? 0).toString(16).padStart(2, '0');
          }
          return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
        },
      });
    } catch {
      // Optional PRO paths retain their existing explicit failure semantics.
    }
  }
})();

(function () {
  type ClaimPurpose = 'activation' | 'recovery' | 'transfer';

  const HANDOFF_KEY = '__mxqrTakeProRoomFragmentClaims';
  const ACTIVATION_KEY = 'pro-claim';
  const RECOVERY_KEY = 'pro-recovery';
  const TRANSFER_KEY = 'pro-transfer';

  let rawHash = window.location.hash || '';
  let fragment = rawHash.charAt(0) === '#' ? rawHash.slice(1) : rawHash;
  let rawSearch = window.location.search || '';
  let query = rawSearch.charAt(0) === '?' ? rawSearch.slice(1) : rawSearch;
  let fragmentParams: URLSearchParams | null;
  let queryParams: URLSearchParams | null;

  try {
    fragmentParams = new URLSearchParams(fragment);
    queryParams = new URLSearchParams(query);
  } catch {
    // URLSearchParams is universal in supported browsers. If parsing is
    // unavailable, do not guess whether an encoded query/hash key is a
    // credential or expose an unsafe handoff.
    return;
  }

  function claimPurpose(key: unknown): ClaimPurpose | '' {
    const normalized = String(key || '').toLowerCase();
    if (/^(?:claim(?:[-_]?token)?|pro[-_]?claim)$/.test(normalized)) return 'activation';
    if (/^pro[-_]?recovery$/.test(normalized)) return 'recovery';
    if (/^pro[-_]?transfer$/.test(normalized)) return 'transfer';
    return '';
  }

  const fragmentCounts: Record<ClaimPurpose, number> = {
    activation: 0,
    recovery: 0,
    transfer: 0,
  };
  const activationClaims: string[] = [];
  const recoveryClaims: string[] = [];
  const transferClaims: string[] = [];
  fragmentParams.forEach(function (value, key) {
    const purpose = claimPurpose(key);
    if (!purpose) return;
    fragmentCounts[purpose] += 1;
    // Only the canonical, case-sensitive fragment names are accepted. A
    // lookalike is still scrubbed and surfaced as a damaged link marker.
    if (key === ACTIVATION_KEY) activationClaims.push(value);
    if (key === RECOVERY_KEY) recoveryClaims.push(value);
    if (key === TRANSFER_KEY) transferClaims.push(value);
  });

  const queryCounts: Record<ClaimPurpose, number> = {
    activation: 0,
    recovery: 0,
    transfer: 0,
  };
  const queryClaimKeys: string[] = [];
  queryParams.forEach(function (_value, key) {
    const purpose = claimPurpose(key);
    if (!purpose) return;
    queryCounts[purpose] += 1;
    queryClaimKeys.push(key);
  });
  for (let queryKeyIndex = 0; queryKeyIndex < queryClaimKeys.length; queryKeyIndex += 1) {
    const queryClaimKey = queryClaimKeys[queryKeyIndex];
    if (queryClaimKey) queryParams.delete(queryClaimKey);
  }

  const hasFragmentCredential =
    fragmentCounts.activation > 0 || fragmentCounts.recovery > 0 || fragmentCounts.transfer > 0;
  const hasQueryCredential =
    queryCounts.activation > 0 || queryCounts.recovery > 0 || queryCounts.transfer > 0;
  const hasCredential = hasFragmentCredential || hasQueryCredential;

  if (!hasCredential) {
    return;
  }

  // Query credentials are never accepted, even if their token shape is valid.
  // Remove their keys while retaining unrelated query parameters. Fragment
  // credentials retain the existing stronger rule of removing the whole
  // fragment. If History API replacement fails, do not install a handoff while
  // any sensitive URL material remains visible.
  const cleanQuery = queryParams.toString();
  let cleanUrl = window.location.pathname + (cleanQuery ? '?' + cleanQuery : '');
  if (!hasFragmentCredential) cleanUrl += rawHash;
  try {
    window.history.replaceState(window.history.state, '', cleanUrl);
  } catch {
    return;
  }
  if (hasFragmentCredential && window.location.hash) return;

  // Confirm that History API replacement actually removed every query claim
  // key. Constrained shells can expose a no-op implementation without
  // throwing; the credential handoff must remain disabled in that case.
  if (hasQueryCredential) {
    try {
      const remainingQuery = new URLSearchParams((window.location.search || '').replace(/^\?/, ''));
      let queryStillSensitive = false;
      remainingQuery.forEach(function (_value, key) {
        if (claimPurpose(key)) queryStillSensitive = true;
      });
      if (queryStillSensitive) return;
    } catch {
      return;
    }
  }

  // The presence of any query credential invalidates the complete credential
  // set. Retain purpose booleans only, so setup renders the terminal damaged
  // link UX without ever accepting or preserving a query token value.
  let activationClaim =
    !hasQueryCredential && fragmentCounts.activation === 1 && activationClaims.length === 1
      ? (activationClaims[0] ?? null)
      : null;
  let activationPresent = fragmentCounts.activation > 0 || queryCounts.activation > 0;
  let recoveryClaim =
    !hasQueryCredential && fragmentCounts.recovery === 1 && recoveryClaims.length === 1
      ? (recoveryClaims[0] ?? null)
      : null;
  let recoveryPresent = fragmentCounts.recovery > 0 || queryCounts.recovery > 0;
  let transferClaim =
    !hasQueryCredential && fragmentCounts.transfer === 1 && transferClaims.length === 1
      ? (transferClaims[0] ?? null)
      : null;
  let transferPresent = fragmentCounts.transfer > 0 || queryCounts.transfer > 0;
  let consumed = false;

  // Discard the parsed URL containers immediately. From this point until the
  // app consumes the bridge, only the at-most-one accepted value per purpose
  // remains in the private closure.
  activationClaims.length = 0;
  recoveryClaims.length = 0;
  transferClaims.length = 0;
  fragmentParams = null;
  queryParams = null;
  queryClaimKeys.length = 0;
  fragment = '';
  rawHash = '';
  query = '';
  rawSearch = '';

  function clearClaimMemory() {
    activationClaim = null;
    activationPresent = false;
    recoveryClaim = null;
    recoveryPresent = false;
    transferClaim = null;
    transferPresent = false;
  }

  // No credential is stored in DOM, Web Storage, cookies, a query parameter,
  // or an enumerable global. The closure is consumed at module evaluation.
  try {
    Object.defineProperty(window, HANDOFF_KEY, {
      configurable: false,
      enumerable: false,
      writable: false,
      value: function () {
        if (consumed) return null;
        consumed = true;

        const handoff = Object.freeze({
          activationClaim: activationClaim,
          activationPresent: activationPresent,
          recoveryClaim: recoveryClaim,
          recoveryPresent: recoveryPresent,
          transferClaim: transferClaim,
          transferPresent: transferPresent,
        });
        clearClaimMemory();
        return handoff;
      },
    });
  } catch {
    // A conflicting/tampered bridge must not gain access to the credential.
    // Continue first-paint bootstrap without exposing the credential.
    clearClaimMemory();
  }
})();

(function () {
  // A cached navigation is intentionally paintable, but it is not proof that
  // account/room APIs are reachable. Probe the controlling worker before the
  // module graph boots so app readiness can distinguish this degraded launch
  // from an online response. The worker persists the result by client ID, so
  // its later registration probe receives the same answer after suspension.
  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.addEventListener('message', function (event) {
    const data = event && event.data;
    if (
      !data ||
      data.type !== 'MXQR_CACHE_STATUS_REQUEST' ||
      typeof data.navigationFallback !== 'boolean'
    ) {
      return;
    }
    const source = data.navigationFallback ? 'cache-fallback' : 'network';
    document.documentElement.setAttribute('data-mxqr-navigation-source', source);
    window.dispatchEvent(new CustomEvent('mxqr:navigation-source', { detail: { source: source } }));
  });

  const controller = navigator.serviceWorker.controller;
  if (controller) controller.postMessage({ type: 'MXQR_CACHE_STATUS_PROBE' });
})();

(function () {
  // 1. Android viewport-fit fix
  if (/Android/i.test(navigator.userAgent)) {
    const m = document.querySelector('meta[name="viewport"]');
    if (m) {
      let c = m.getAttribute('content') || '';
      // Accept both comma-delimited and standalone viewport-fit formatting.
      c = c.replace(/(?:,?\s*)viewport-fit=cover/g, '');
      // Normalize separators left by the removal.
      c = c.replace(/,\s*,/g, ',').replace(/,\s*$/g, '').trim();
      m.setAttribute('content', c);
    }
  }
})();

(function () {
  // 2. Language preflight
  try {
    const htmlLangByCode = {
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

    const directionByCode: Partial<Record<AppLanguageCode, 'rtl'>> = {
      ar: 'rtl',
      fa: 'rtl',
      he: 'rtl',
      ur: 'rtl',
    };

    type AppLanguageCode = keyof typeof htmlLangByCode;

    function isAppLanguageCode(value: string): value is AppLanguageCode {
      return Object.prototype.hasOwnProperty.call(htmlLangByCode, value);
    }

    function matchLanguage(value: unknown): AppLanguageCode | null {
      const normalized = String(value || '')
        .trim()
        .replace(/_/g, '-')
        .toLowerCase();
      if (!normalized) return null;

      if (normalized === 'zh-hans' || normalized.indexOf('zh-hans-') === 0) return 'zh-hans';
      if (normalized === 'zh-hant' || normalized.indexOf('zh-hant-') === 0) return 'zh-hant';
      if (normalized.indexOf('zh') === 0) {
        if (
          normalized.indexOf('tw') !== -1 ||
          normalized.indexOf('hk') !== -1 ||
          normalized.indexOf('mo') !== -1 ||
          normalized.indexOf('hant') !== -1
        ) {
          return 'zh-hant';
        }
        return 'zh-hans';
      }

      if (normalized === 'pt-br' || normalized.indexOf('pt-br-') === 0) return 'pt-br';
      if (normalized === 'pt' || normalized.indexOf('pt-') === 0) return 'pt-br';
      if (normalized === 'in' || normalized.indexOf('in-') === 0) return 'id';
      if (normalized === 'iw' || normalized.indexOf('iw-') === 0) return 'he';
      if (normalized === 'no' || normalized.indexOf('no-') === 0) return 'nb';
      if (normalized === 'tl' || normalized.indexOf('tl-') === 0) return 'fil';

      const primary = normalized.split('-')[0];
      return primary && isAppLanguageCode(primary) ? primary : null;
    }

    function browserLanguageCandidates(): unknown[] {
      try {
        const languages = navigator.languages;
        if (languages && languages.length) return Array.from(languages);
      } catch {
        /* fall through to the independent navigator.language surface */
      }
      try {
        const language = navigator.language;
        return language ? [language] : [];
      } catch {
        return [];
      }
    }

    function appPathLanguage(): AppLanguageCode | null {
      try {
        const pathname = String(location.pathname || '/').toLowerCase();
        const match = /^\/([^/]+)\/?(?:index\.html)?$/.exec(pathname);
        const candidate = match && match[1];
        return candidate && isAppLanguageCode(candidate) ? candidate : null;
      } catch {
        return null;
      }
    }

    // Storage can be denied independently of navigator/DOM access (private
    // browsing, embedded contexts, or hardened browser policies). Treat that
    // as an unsaved `system` preference instead of abandoning locale
    // resolution and the manifest observer altogether.
    let savedLang = 'system';
    try {
      savedLang = localStorage.getItem('musixquare-lang') || 'system';
    } catch {
      /* continue with the browser language */
    }
    let resolvedLang = appPathLanguage();
    // A visit in an address's language that the app itself moved here keeps it
    // once; the app reads and removes the mark (src/i18n/visit-language.ts).
    if (!resolvedLang) {
      try {
        resolvedLang = matchLanguage(sessionStorage.getItem('mxqr-visit-language'));
      } catch {
        /* continue with the saved language */
      }
    }
    if (!resolvedLang) resolvedLang = savedLang === 'system' ? null : matchLanguage(savedLang);

    if (!resolvedLang) {
      const languages = browserLanguageCandidates();
      for (let i = 0; i < languages.length; i += 1) {
        resolvedLang = matchLanguage(languages[i]);
        if (resolvedLang) break;
      }
    }

    function syncManifest(code: AppLanguageCode): void {
      const manifest = document.querySelector('link#app-manifest[rel~="manifest"]');
      if (!manifest) return;
      const href = `/manifests/${code}.webmanifest`;
      if (manifest.getAttribute('href') !== href) manifest.setAttribute('href', href);
    }

    // The app asks for a language's dictionary only after all its own code has
    // arrived and run. The build lists those hashed files in this tag
    // (localeModulePreloads in vite.config.ts), so the one this visit needs
    // starts now. A failed preload leaves the app's import and its recovery
    // (src/i18n/index.ts) as they are.
    function preloadDictionary(code: AppLanguageCode): void {
      const list = document.querySelector('meta[name="mxqr-locale-modules"]');
      const prefix = `${code}=`;
      ((list && list.getAttribute('content')) || '').split(' ').forEach(function (entry) {
        if (entry.indexOf(prefix) !== 0) return;
        const preload = document.createElement('link');
        preload.setAttribute('rel', 'preload');
        preload.setAttribute('as', 'script');
        preload.setAttribute('crossorigin', '');
        preload.setAttribute('href', entry.slice(prefix.length));
        document.head.appendChild(preload);
      });
    }

    const initialLanguage = resolvedLang || 'en';
    document.documentElement.setAttribute('lang', htmlLangByCode[initialLanguage] || 'en');
    document.documentElement.setAttribute('dir', directionByCode[initialLanguage] || 'ltr');
    // The parser has already created the href-less manifest link immediately
    // before this script. Assigning its href only after locale resolution
    // avoids an eager fetch of the wrong language's install metadata.
    syncManifest(initialLanguage);
    preloadDictionary(initialLanguage);

    // Language changes after startup update html[lang]. Keep the install
    // metadata aligned as well, without coupling the classic bootstrap to the
    // app module graph or its event bus.
    if (typeof MutationObserver === 'function') {
      const manifestObserver = new MutationObserver(function () {
        syncManifest(matchLanguage(document.documentElement.getAttribute('lang')) || 'en');
      });
      manifestObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['lang'],
      });
    }
  } catch {
    // Unexpected DOM/runtime failures must not leave the href-less link
    // unusable. Expected storage and navigator getter failures are isolated
    // above so they still reach normal html/manifest synchronization.
    try {
      const manifest = document.querySelector('link#app-manifest[rel~="manifest"]');
      if (manifest && !manifest.getAttribute('href')) {
        manifest.setAttribute('href', '/manifests/en.webmanifest');
      }
    } catch {
      /* keep the HTML default when even DOM access is unavailable */
    }
  }
})();

(function () {
  // 3. Theme preflight
  try {
    const mode = localStorage.getItem('musixquare-theme') || 'system';
    const resolved =
      mode === 'dark'
        ? 'dark'
        : mode === 'light'
          ? 'light'
          : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';

    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved;

    // Match browser chrome to the first painted theme.
    const themeColor = resolved === 'dark' ? '#1a1a1a' : '#ffffff';
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
      meta.setAttribute('content', themeColor);
    });

    document.querySelectorAll('meta[name="color-scheme"]').forEach(function (meta) {
      meta.setAttribute('content', resolved);
    });
  } catch {
    /* localStorage / matchMedia denied — fall back to whatever default the HTML/CSS picks */
  }
})();

(function () {
  // 4. Per-device contrast preflight. Keep this contract aligned with
  // src/core/contrast.ts: more=forced on, normal=forced off, and an absent
  // attribute=automatic OS preference. Genuine forced-colors mode is owned
  // exclusively by the browser and is never disabled here.
  const storageKey = 'musixquare-contrast';
  let preference: 'auto' | 'on' | 'off' = 'auto';
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored === 'on' || stored === 'off') preference = stored;
  } catch {
    /* Storage-blocked contexts retain the safe automatic default. */
  }

  try {
    if (preference === 'on') {
      document.documentElement.setAttribute('data-contrast', 'more');
    } else if (preference === 'off') {
      document.documentElement.setAttribute('data-contrast', 'normal');
    } else {
      document.documentElement.removeAttribute('data-contrast');
    }
  } catch {
    /* Keep the HTML/CSS automatic default when the DOM is unavailable. */
  }
})();

(function () {
  // 5. Boot splash continuity (index.html, registry RO-55). An app reset
  // stamped this tab just before it navigated here (src/core/session-reset.ts;
  // the key is BOOT_SPLASH_CONTINUITY_KEY in src/core/navigation-contract.ts,
  // and boot-splash.test.ts pins this copy). Its screen showed the splash's
  // wordmark and loader in their final place, so the splash shows them there
  // from its first frame, the loader on the same wall-clock phase, instead of
  // drawing the wordmark again. This runs in order before the app module,
  // which the async wordmark-anim.js cannot promise (WebKit ran it after the
  // app had taken the screen); that runtime only reads the phase set here.
  // A stamp counts once, and only while 0 to 15 s old. The <head> preflight
  // (index.html, src/core/boot-preflight.ts) reads the same stamp before the
  // splash first paints and marks the root data-boot-continued, so the splash
  // already shows the final place; this block follows that mark (the two reads
  // can straddle the 15 s edge) and owns removing the stamp. The reset also left
  // the box its screen centred them in (BOOT_SPLASH_CONTINUITY_BOX_KEY), which
  // only the preflight reads, to keep that height on a shorter first screen; this
  // block removes it with the stamp.
  const continuityKey = 'mxqr-boot-continuity';
  const continuityBoxKey = 'mxqr-boot-continuity-box';
  const continuityWindowMs = 15_000;
  let marked = false;
  try {
    marked = document.documentElement.hasAttribute('data-boot-continued');
  } catch {
    /* A document without the DOM API: only a fresh stamp can continue. */
  }
  let fresh = false;
  try {
    const stamp = Number(sessionStorage.getItem(continuityKey));
    sessionStorage.removeItem(continuityKey);
    sessionStorage.removeItem(continuityBoxKey);
    const age = Date.now() - stamp;
    fresh = stamp > 0 && Number.isFinite(age) && age >= 0 && age < continuityWindowMs;
  } catch {
    /* Storage-blocked contexts: only the preflight's mark can continue. */
  }
  if (!marked && !fresh) return;
  try {
    const splash = document.querySelector<HTMLElement>('.boot-splash');
    if (!splash || splash.dataset.phase) return;
    splash.dataset.phase = 'settled';
    // The preflight already started the loader on the wall clock's phase from
    // the splash's first frame (CSS variables): a delay set now would add the
    // time since then.
    if (marked) return;
    // The loader's animations start with the splash's first frame: a negative
    // delay starts each moving part on the wall clock's phase, as the reset
    // screen's were.
    const now = Date.now();
    splash
      .querySelectorAll<HTMLElement | SVGElement>('.boot-splash-spinner *')
      .forEach(function (element) {
        const period = Number.parseFloat(getComputedStyle(element).animationDuration) * 1000;
        if (Number.isFinite(period) && period > 0) {
          element.style.animationDelay = `${-(now % period)}ms`;
        }
      });
  } catch {
    /* A document without the splash's styles: leave the splash as it is. */
  }
})();

(function () {
  // 6. First-screen fonts. The app's font owner left a list of the sheets the
  // last visit's start screen was drawn with and of the faces its text used
  // (src/i18n/first-screen-fonts.ts; first-screen-fonts-bootstrap.test.ts pins
  // this copy of the key and the context; registry RO-59). Declare and load
  // them now: the owner waits for the app module, and by then the start screen
  // has been drawn in device fonts, so its text moved when the sheets came and
  // again when the files did. Only a page the service worker controls does
  // this, and only while the list is of this build and these languages. That
  // worker need not hold the files: a first visit's fonts load before it takes
  // control, so they can still come from the network, slowly or never. The
  // owner follows the links added here and bounds them. A link whose request
  // fails goes away, so the owner asks for the sheet itself: nothing here waits
  // or tries again.
  const recordKey = 'musixquare-first-screen-fonts';

  // A face loads here just as text would load it. A preload link for its file
  // did not serve the face in WebKit, which fetched the file twice.
  function loadFaces(family: unknown, places: unknown): void {
    if (!Array.isArray(places)) return;
    const faces = Array.from(document.fonts).filter(function (face) {
      return face.family.replace(/["']/g, '') === family;
    });
    places.forEach(function (place: number) {
      const face = faces[place];
      if (face) {
        face.load().catch(function () {
          /* The owner recovers faces that failed (recoverFailedFaces). */
        });
      }
    });
  }

  try {
    if (!navigator.serviceWorker || !navigator.serviceWorker.controller) return;
    const script = document.currentScript as HTMLScriptElement | null;
    const record = JSON.parse(localStorage.getItem(recordKey) || 'null');
    if (!script || !record) return;
    const build = new URL(script.src).searchParams.get('cache');
    const context = [build, document.documentElement.lang, String(navigator.languages)].join('|');
    if (!build || record.context !== context) return;
    record.sheets.forEach(function (sheet: { path: string; family: unknown; faces: unknown }) {
      // Nothing but a built sheet of this site.
      if (!/^\/assets\/[\w.-]+\.css$/.test(sheet.path)) return;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.crossOrigin = '';
      link.href = sheet.path;
      // WebKit runs no later script of the page while a sheet that applies is
      // pending, so a slow one would hold back the app and the owner that bounds
      // it. A print sheet holds back nothing; it applies once it is here. (WebKit
      // may then report the load again, with new faces: hence no `once`.)
      link.media = 'print';
      link.addEventListener('load', function () {
        link.media = 'all';
        loadFaces(sheet.family, sheet.faces);
      });
      link.addEventListener('error', function () {
        link.remove();
      });
      document.head.appendChild(link);
    });
  } catch {
    /* Without a usable list the app declares its fonts itself, as on a first visit. */
  }
})();
