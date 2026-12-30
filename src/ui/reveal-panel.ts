/**
 * MUSIXQUARE: Downward reveal (UI)
 *
 * One open-and-close motion for content that opens downward under its
 * trigger: the settings Advanced panels, a member's device list and a YouTube
 * playlist's track list (owner request, 2026-12-03). The panel is a grid
 * holding exactly one child, and css/style.css (.reveal-panel) slides its row
 * between 1fr and 0fr. Closed, the device and track lists also carry `inert`,
 * so their content leaves the tab order and the accessibility tree as soon as
 * closing starts; browsers without inert still hide it at the end of the
 * motion. The settings panels only share the class and the motion: settings.ts
 * opens and folds them, and their sliders are hidden at the end of the motion.
 */

const COLLAPSED_CLASS = 'collapsed';
const COLLAPSED_REVEAL_SELECTOR = `.reveal-panel.${COLLAPSED_CLASS}`;

/**
 * Wraps `content` in a reveal panel that starts in its end state, so a
 * rebuild never replays the motion.
 */
export function createRevealPanel(
  content: HTMLElement,
  open: boolean,
  className: string,
): HTMLDivElement {
  const panel = document.createElement('div');
  panel.className = `reveal-panel ${className}`;
  panel.appendChild(content);
  setRevealPanelOpen(panel, open);
  return panel;
}

/** Opens or closes a panel in place; on a live panel the change slides. */
export function setRevealPanelOpen(panel: HTMLElement, open: boolean): void {
  panel.classList.toggle(COLLAPSED_CLASS, !open);
  panel.toggleAttribute('inert', !open);
}

/**
 * Opens a panel that was just put into the page closed. Reading it first
 * commits the closed state to style, so the panel grows from nothing instead
 * of appearing at full height.
 */
export function openInsertedRevealPanel(panel: HTMLElement): void {
  void panel.offsetHeight;
  setRevealPanelOpen(panel, true);
}

/** Whether `element` sits inside a closed (or closing) reveal panel. */
export function isInsideCollapsedReveal(element: Element): boolean {
  return element.closest(COLLAPSED_REVEAL_SELECTOR) !== null;
}
