'use strict';

(() => {
  const accordions = Array.from(
    document.querySelectorAll<HTMLDetailsElement>('details.policy-accordion'),
  );
  if (accordions.length === 0) return;

  const decodedHash = (): string => {
    if (window.location.hash.length <= 1) return '';
    try {
      return decodeURIComponent(window.location.hash.slice(1));
    } catch (_error) {
      return window.location.hash.slice(1);
    }
  };

  const scrollToStart = (target: Element): void => {
    if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
  };

  const beforeNextPaint = (run: () => void): void => {
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run);
    else run();
  };

  const revealHashTarget = (): void => {
    const id = decodedHash();
    if (!id) return;

    const target = document.getElementById(id);
    if (!target) return;
    const accordion = target.matches('details.policy-accordion')
      ? target
      : target.closest('details.policy-accordion');
    if (!(accordion instanceof HTMLDetailsElement)) return;

    accordion.open = true;
    beforeNextPaint(() => scrollToStart(target));
  };

  // Phone browsers share and bookmark the canonical link, not the address.
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const syncCanonicalHash = (): void => {
    if (canonical) canonical.href = canonical.href.split('#')[0] + window.location.hash;
  };

  const openedForPrint = new Set<HTMLDetailsElement>();

  for (const accordion of accordions) {
    // An open section's title stays at the top of the window, so it can be
    // closed from deep inside the text. The title then rests far above, and
    // the window would show whatever follows the section.
    const summary = accordion.querySelector('summary');
    summary?.addEventListener('click', () => {
      beforeNextPaint(() => {
        if (!accordion.open && summary.getBoundingClientRect().top < 0) scrollToStart(accordion);
      });
    });

    accordion.addEventListener('toggle', () => {
      const id = accordion.id;
      if (!id || openedForPrint.has(accordion)) return;

      if (accordion.open) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}#${id}`,
        );
        syncCanonicalHash();
        return;
      }

      if (decodedHash() === id) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
        syncCanonicalHash();
      }
    });
  }

  // legal-pages.css prints the closed sections through ::details-content. A
  // browser without it gets them opened for the printout.
  if (!window.CSS?.supports?.('selector(::details-content)')) {
    window.addEventListener('beforeprint', () => {
      for (const accordion of accordions) {
        if (accordion.open) continue;
        openedForPrint.add(accordion);
        accordion.open = true;
      }
    });
    window.addEventListener('afterprint', () => {
      for (const accordion of openedForPrint) accordion.open = false;
      openedForPrint.clear();
    });
  }

  window.addEventListener('hashchange', revealHashTarget);
  revealHashTarget();
})();
