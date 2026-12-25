/**
 * Whether the person can hover right now, on the pages outside the app
 * (/hover-pointer.js).
 *
 * The answer is `<html data-hover-pointer>`, and every `:hover` rule of these
 * pages sits under `:where(html[data-hover-pointer])`, as in the app: a
 * tapped control must not keep a hover look on a phone, and a convertible in
 * tablet posture, whose `(any-hover: hover)` is false, must keep hover for
 * its pen or mouse. Press and focus looks stay outside the gate.
 *
 * It also lets a press show on an iPhone: Safari there matches :active only on
 * a page that listens for touchstart.
 *
 * A classic script cannot import the app module, so this is a copy of the
 * hover part of src/ui/hover-pointer.ts:
 * src/ui/__tests__/public-hover-pointer.test.ts holds it to initHoverPointer.
 */

(function followHoverPointer() {
  const root = document.documentElement;
  function setHoverPointer(on: boolean): void {
    if (on !== root.hasAttribute('data-hover-pointer')) {
      root.toggleAttribute('data-hover-pointer', on);
    }
  }

  let query: MediaQueryList | undefined;
  try {
    query = window.matchMedia('(any-hover: hover)');
  } catch {
    /* matchMedia is absent only in old or synthetic DOMs */
  }
  if (query) {
    setHoverPointer(query.matches);
    const follow = (event: MediaQueryListEvent): void => setHoverPointer(event.matches);
    if (typeof query.addEventListener === 'function') query.addEventListener('change', follow);
    else query.addListener(follow);
  }

  const markHoverInput = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' || event.pointerType === 'pen') setHoverPointer(true);
  };
  document.addEventListener('pointermove', markHoverInput, { passive: true });
  document.addEventListener('pointerover', markHoverInput, { passive: true, capture: true });
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') setHoverPointer(false);
    },
    { passive: true, capture: true },
  );
  document.addEventListener('touchstart', () => {}, { passive: true });
})();
