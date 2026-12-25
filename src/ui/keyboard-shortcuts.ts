import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { isAnyOverlayShown } from './dom.ts';
import { isPointerFocused, isTextEntry } from './hover-pointer.ts';

const CONTROL =
  'button, a, [role="button"], input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]';

function controlOf(event: KeyboardEvent): Element | null {
  return event.target instanceof Element ? event.target.closest(CONTROL) : null;
}

function isSpace(event: KeyboardEvent): boolean {
  return event.key === ' ' || event.code === 'Space';
}

/**
 * Space plays or pauses, once per press. A field that takes text or opens a
 * list keeps it, and so does a control the person reached without a pointer,
 * by keyboard or a screen reader. A control that only a pointer press left
 * focused does not: the person who clicked Next and then presses Space wants
 * to pause, not to skip again. A slider has no use for Space.
 */
export function initKeyboardShortcuts(): void {
  // Space went to the shortcut and is still down.
  let spaceTaken = false;

  const takeSpace = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;

    // Don't intercept modifier key combos (Ctrl+S, Cmd+P, etc.)
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    // Modal/fullscreen surfaces own keyboard interaction. Global playback
    // shortcuts must not fire through a dialog whose focused control happens
    // not to be an input (for example a confirmation button).
    if (isAnyOverlayShown()) return;

    const active = document.activeElement;
    if (active && (isTextEntry(active) || active instanceof HTMLSelectElement)) return;

    // Don't hijack Space on interactive controls (important for a11y)
    const control = controlOf(event);
    const slider = control instanceof HTMLInputElement && control.type === 'range';
    if (control && !slider && !isPointerFocused(control)) return;

    // Every keydown of a held Space, or the page scrolls.
    event.preventDefault();
    if (event.repeat) return;
    spaceTaken = true;
    bus.emit('player:toggle-play', event.isTrusted);
  };

  // Capture: a custom control answers Space in its own keydown, so after a
  // pointer press the shortcut takes the key first. The event travels on for
  // the listeners that resume sound from a key press.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!isSpace(event)) return;
      if (event.repeat && spaceTaken) {
        event.preventDefault();
        return;
      }
      spaceTaken = false;
      // Not only a control: a chat bubble takes focus and copies on Space.
      const focused = event.target === document.body ? null : event.target;
      const target = controlOf(event) ?? focused;
      if (target instanceof Element && isPointerFocused(target)) takeSpace(event);
    },
    { capture: true },
  );
  // Bubble: otherwise the focused control's own handler goes first.
  window.addEventListener('keydown', (event) => {
    if (isSpace(event)) takeSpace(event);
  });
  // Some engines press a focused button when Space is released, whatever
  // happened to its keydown.
  window.addEventListener(
    'keyup',
    (event) => {
      if (!isSpace(event) || !spaceTaken) return;
      spaceTaken = false;
      event.preventDefault();
    },
    { capture: true },
  );

  log.info('[App] Keyboard shortcuts registered');
}
