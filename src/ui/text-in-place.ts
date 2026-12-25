/**
 * Show `value` as the text of `element` without removing a node.
 *
 * Chromium ends the open typing step of the focused text field whenever a node
 * is removed anywhere in the document. Text that changes while the person types
 * (a counter, a status line, the playback time) must keep its text node, or
 * Ctrl+Z takes back a single letter at a time.
 */
export function setTextInPlace(element: Element, value: string): void {
  const text = element.firstChild;
  if (text && text.nodeType === text.TEXT_NODE && !text.nextSibling) {
    if ((text as Text).data !== value) (text as Text).data = value;
  } else if (element.textContent !== value) {
    element.textContent = value;
  }
}
