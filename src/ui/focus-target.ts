/**
 * A focus target available now, by these checks only: the element is
 * connected; neither it nor an ancestor has the hidden, aria-hidden="true" or
 * inert attribute; it is not :disabled or aria-disabled="true"; and its own
 * computed display is not none and its computed visibility is not hidden or
 * collapse. Ancestors' computed display is not read, so a control inside a
 * container that only a CSS rule hides still passes.
 */
export function isAvailableFocusTarget(element: HTMLElement | null): element is HTMLElement {
  return canTakeFocus(element) && !element.matches('[aria-disabled="true"]');
}

/**
 * The same checks without aria-disabled: such a control still takes the
 * keyboard, and its press says why it is off.
 */
export function canTakeFocus(element: HTMLElement | null): element is HTMLElement {
  if (
    !element?.isConnected ||
    element.matches(':disabled') ||
    element.closest('[hidden], [aria-hidden="true"], [inert]')
  )
    return false;
  const style = getComputedStyle(element);
  return (
    style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse'
  );
}

/**
 * Whether the page has nowhere to continue the keyboard from: focus is on the
 * body, or still on a control that was hidden, disabled or covered since (a
 * button of the dialog that just closed, for one).
 */
export function isFocusLost(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return true;
  return !isAvailableFocusTarget(active);
}
