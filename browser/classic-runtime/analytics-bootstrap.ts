/**
 * Production-only Cloudflare Web Analytics loader for standalone public pages.
 * It counts a visit only on musixquare.com and its subdomains, and only when
 * the address has no query, fragment or room code and the page before it had
 * no query or room code. The app itself loads no analytics.
 */
(function installStandaloneAnalytics() {
  const ANALYTICS_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';
  const ANALYTICS_TOKEN = '80608f4cdc3849d589d14bdcf48f19f9';

  try {
    const hostname = String(window.location.hostname || '')
      .trim()
      .toLowerCase();
    const isProductionHost = hostname === 'musixquare.com' || hostname.endsWith('.musixquare.com');
    const pathname = String(window.location.pathname || '');
    const search = String(window.location.search || '');
    const hash = String(window.location.hash || '');
    if (!isProductionHost || search !== '' || hash !== '' || /^\/\d{6}\/?$/u.test(pathname)) {
      return;
    }

    const referrer = String(document.referrer || '');
    if (referrer) {
      const referrerUrl = new URL(referrer);
      if (referrerUrl.search !== '' || /^\/\d{6}\/?$/u.test(referrerUrl.pathname)) return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = ANALYTICS_SRC;
    // Cloudflare serves this unversioned URL as a mutable asset. Pinning its
    // bytes with SRI makes analytics fail whenever Cloudflare updates it.
    script.setAttribute('data-cf-beacon', JSON.stringify({ token: ANALYTICS_TOKEN, spa: false }));
    document.head.appendChild(script);
  } catch {
    // Missing or constrained browser APIs fail closed without analytics.
  }
})();
