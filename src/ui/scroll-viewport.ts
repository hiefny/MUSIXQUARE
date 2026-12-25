import { getBodyRenderedScale } from '../core/platform.ts';

interface EffectiveScrollViewport {
  renderedScale: number;
  rawTop: number;
  top: number;
  bottom: number;
  heightCss: number;
  centerOffsetCss: number;
}

function resolvedScrollInset(value: string, maximum: number): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(maximum, parsed);
}

/**
 * Resolve the part of a scrollport intended to remain visually unobstructed.
 *
 * Layout metrics such as clientHeight and scrollTop use pre-transform CSS
 * pixels, while DOMRects use rendered viewport pixels. scroll-padding marks
 * mobile navigation/safe-area clearance and therefore belongs to the effective
 * viewport for centering and visibility checks, not just native snap behavior.
 */
export function getEffectiveScrollViewport(scrollContainer: HTMLElement): EffectiveScrollViewport {
  const renderedScale = getBodyRenderedScale();
  const containerRect = scrollContainer.getBoundingClientRect();
  const rawTop = containerRect.top + scrollContainer.clientTop * renderedScale;
  const style = window.getComputedStyle(scrollContainer);
  const topInsetCss = resolvedScrollInset(style.scrollPaddingTop, scrollContainer.clientHeight);
  const bottomInsetCss = resolvedScrollInset(
    style.scrollPaddingBottom,
    Math.max(0, scrollContainer.clientHeight - topInsetCss),
  );
  const heightCss = Math.max(0, scrollContainer.clientHeight - topInsetCss - bottomInsetCss);
  const top = rawTop + topInsetCss * renderedScale;
  const bottom = top + heightCss * renderedScale;

  return {
    renderedScale,
    rawTop,
    top,
    bottom,
    heightCss,
    centerOffsetCss: topInsetCss + heightCss / 2,
  };
}

/** The pane's visible bounds, above a bottom navigation that overlaps it. */
export function visibleScrollBounds(scrollContainer: HTMLElement): {
  top: number;
  bottom: number;
} {
  const rect = scrollContainer.getBoundingClientRect();
  let bottom = rect.bottom;
  const bottomNav = document.querySelector<HTMLElement>('.bottom-nav');
  if (bottomNav) {
    const style = window.getComputedStyle(bottomNav);
    const navRect = bottomNav.getBoundingClientRect();
    const overlapsHorizontally = navRect.right > rect.left && navRect.left < rect.right;
    const overlapsVertically = navRect.bottom > rect.top && navRect.top < rect.bottom;
    if (
      style.display !== 'none' &&
      navRect.height > 0 &&
      overlapsHorizontally &&
      overlapsVertically
    ) {
      bottom = Math.min(bottom, navRect.top);
    }
  }
  return { top: rect.top, bottom };
}

/**
 * Scroll the scrollers that hold `element`, up to and including `root`, by the
 * least that shows it whole; one taller than its scroller shows its start.
 * Unlike scrollIntoView, nothing outside `root` moves.
 */
export function revealWithin(element: HTMLElement, root: HTMLElement): void {
  for (let node = element; node !== root;) {
    // A bar pinned to the edge of its scroller is in view wherever it scrolls.
    if (window.getComputedStyle(node).position === 'sticky') return;
    const scroller = node.parentElement;
    if (!scroller) return;
    if (/auto|scroll/u.test(window.getComputedStyle(scroller).overflowY)) {
      const { top, bottom, renderedScale } = getEffectiveScrollViewport(scroller);
      const rect = element.getBoundingClientRect();
      const above = rect.top - top;
      const below = rect.bottom - bottom;
      if (above < 0) scroller.scrollTop += above / renderedScale;
      else if (below > 0) scroller.scrollTop += Math.min(above, below) / renderedScale;
    }
    node = scroller;
  }
}
