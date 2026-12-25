/**
 * MUSIXQUARE — Scroll edge fades
 *
 * Marks which ends of a list have more to scroll to, for the fades that
 * css/style.css draws from `can-scroll-up` and `can-scroll-down`.
 */

export function updateScrollEdges(list: HTMLElement): void {
  const maxScrollTop = Math.max(0, list.scrollHeight - list.clientHeight);
  const hasOverflow = maxScrollTop > 2;
  list.classList.toggle('can-scroll-up', hasOverflow && list.scrollTop > 2);
  list.classList.toggle('can-scroll-down', hasOverflow && list.scrollTop < maxScrollTop - 2);
}

/** Keep the marks right while the list scrolls or changes size. Returns the cleanup. */
export function trackScrollEdges(list: HTMLElement): () => void {
  const update = () => updateScrollEdges(list);
  list.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
  resizeObserver?.observe(list);
  return () => {
    list.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    resizeObserver?.disconnect();
  };
}
