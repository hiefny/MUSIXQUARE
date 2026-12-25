/**
 * Behaviour the About page (.workshop/landing/main.ts) shares with the blog,
 * history and design system pages (classic-runtime/editorial-pages.ts):
 * sections that appear on scroll, the header's progress bar, the pause before
 * another page opens, smooth in-page links and hairline widths.
 */

const EDITORIAL_LOAD_DELAY_MS = 300;

let updateHeaderProgress: (() => void) | null = null;
let pendingEditorialNavigation = false;

/** Redraws the progress bar after a scroll position set by a script. */
export function refreshScrollProgress(): void {
  updateHeaderProgress?.();
}

function isInViewport(element: Element): boolean {
  const rectangle = element.getBoundingClientRect();
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  return rectangle.top < viewportHeight - 80 && rectangle.bottom > 0;
}

export function initReveal(): void {
  const targets = document.querySelectorAll<HTMLElement>('[data-animate]');
  if (!targets.length) return;

  if (!('IntersectionObserver' in window)) {
    targets.forEach(function (el) {
      el.classList.add('is-visible');
    });
    return;
  }

  const initiallyVisible: HTMLElement[] = [];
  targets.forEach((element) => {
    if (isInViewport(element)) initiallyVisible.push(element);
  });

  if (initiallyVisible.length) {
    window.setTimeout(() => {
      initiallyVisible.forEach((element) => {
        element.classList.add('is-visible');
      });
    }, 20);
  }

  // Reveal a section once any part of it passes the 80px bottom margin, the
  // same test as isInViewport. A share-of-the-section threshold never fires
  // for a section taller than the margin-trimmed viewport times ten: the
  // Design System's Components section on a 375 x 812 phone peaks at 6.9%.
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0, rootMargin: '0px 0px -80px 0px' },
  );

  targets.forEach((element) => {
    if (!initiallyVisible.includes(element)) observer.observe(element);
  });
}

export function initScrollProgress(): void {
  const bar = document.querySelector<HTMLElement>('.lp-header-progress');
  if (!bar) return;
  const progressBar = bar;
  const header = document.querySelector('.lp-header');
  const doc = document.documentElement;
  let raf = 0;

  function update(): void {
    raf = 0;
    if (header && header.classList.contains('is-loading')) return;
    const max = doc.scrollHeight - doc.clientHeight;
    const pct = max > 0 ? (doc.scrollTop / max) * 100 : 0;
    progressBar.style.width = pct + '%';
  }

  function schedule(): void {
    if (raf) return;
    raf = window.requestAnimationFrame(update);
  }

  updateHeaderProgress = update;
  update();
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
}

function setHeaderLoading(loading: boolean): void {
  const header = document.querySelector('.lp-header');
  const bar = document.querySelector<HTMLElement>('.lp-header-progress');
  if (!header) return;

  if (loading) {
    header.classList.add('is-loading');
    if (bar) bar.style.width = '100%';
    return;
  }

  header.classList.remove('is-loading');
  window.requestAnimationFrame(function () {
    updateHeaderProgress?.();
  });
}

export function initEditorialPageLoader(): void {
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    pendingEditorialNavigation = false;
    setHeaderLoading(false);
  });
  window.setTimeout(function () {
    setHeaderLoading(false);
  }, EDITORIAL_LOAD_DELAY_MS);

  document.querySelectorAll<HTMLAnchorElement>('.editorial-site-tab[href]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const href = link.getAttribute('href');
      if (!href) return;

      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;

      event.preventDefault();
      if (pendingEditorialNavigation) return;

      pendingEditorialNavigation = true;
      setHeaderLoading(true);
      window.setTimeout(() => {
        window.location.assign(url.href);
      }, EDITORIAL_LOAD_DELAY_MS);
    });
  });
}

export function initHairlineScale(): void {
  function update(): void {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    document.documentElement.style.setProperty('--hairline-scale', String(Math.min(1, 1 / dpr)));
  }

  update();
  window.addEventListener('resize', update, { passive: true });
}

export function initSmoothAnchor(): void {
  document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const id = (link.getAttribute('href') || '').slice(1);
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;
      event.preventDefault();
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth';
      if (id === 'top') {
        window.scrollTo({ top: 0, behavior });
        return;
      }
      target.scrollIntoView({ behavior, block: 'start' });
    });
  });
}
