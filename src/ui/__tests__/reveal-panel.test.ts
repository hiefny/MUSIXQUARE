/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createRevealPanel,
  isInsideCollapsedReveal,
  openInsertedRevealPanel,
  setRevealPanelOpen,
} from '../reveal-panel.ts';

function list(): HTMLUListElement {
  const ul = document.createElement('ul');
  ul.id = 'reveal-test-list';
  ul.innerHTML = '<li><button type="button">Row</button></li>';
  return ul;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('the shared downward reveal (the settings Advanced motion)', () => {
  it('wraps exactly one child and starts in the state it is given', () => {
    const openContent = list();
    const open = createRevealPanel(openContent, true, 'device-sublist-reveal');
    expect(open.tagName).toBe('DIV');
    expect([...open.classList]).toEqual(['reveal-panel', 'device-sublist-reveal']);
    expect(open.children).toHaveLength(1);
    expect(open.firstElementChild).toBe(openContent);
    expect(open.hasAttribute('inert')).toBe(false);

    const closed = createRevealPanel(list(), false, 'sub-playlist-reveal');
    expect([...closed.classList]).toEqual(['reveal-panel', 'sub-playlist-reveal', 'collapsed']);
    expect(closed.children).toHaveLength(1);
    expect(closed.hasAttribute('inert')).toBe(true);
  });

  it('closes and opens the same element, its content leaving the tab order at once', () => {
    const content = list();
    const panel = createRevealPanel(content, true, 'device-sublist-reveal');
    document.body.appendChild(panel);

    setRevealPanelOpen(panel, false);
    expect(document.querySelector('.reveal-panel')).toBe(panel);
    expect(panel.firstElementChild).toBe(content);
    expect(panel.classList.contains('collapsed')).toBe(true);
    expect(panel.hasAttribute('inert')).toBe(true);
    // The list itself keeps its semantics: no hidden attribute anywhere.
    expect(content.hasAttribute('hidden')).toBe(false);

    setRevealPanelOpen(panel, true);
    expect(document.querySelector('.reveal-panel')).toBe(panel);
    expect(panel.classList.contains('collapsed')).toBe(false);
    expect(panel.hasAttribute('inert')).toBe(false);
  });

  it('commits the closed state to style before opening a panel inserted closed', () => {
    const panel = createRevealPanel(list(), false, 'sub-playlist-reveal');
    document.body.appendChild(panel);
    const closedAtRead: boolean[] = [];
    Object.defineProperty(panel, 'offsetHeight', {
      configurable: true,
      get: () => {
        closedAtRead.push(panel.classList.contains('collapsed'));
        return 0;
      },
    });

    openInsertedRevealPanel(panel);

    expect(closedAtRead).toEqual([true]);
    expect(panel.classList.contains('collapsed')).toBe(false);
    expect(panel.hasAttribute('inert')).toBe(false);
  });

  it('tells whether an element sits inside a closed reveal', () => {
    const content = list();
    const row = content.querySelector('li')!;
    const panel = createRevealPanel(content, true, 'sub-playlist-reveal');
    document.body.appendChild(panel);
    const outside = document.createElement('p');
    document.body.appendChild(outside);

    expect(isInsideCollapsedReveal(row)).toBe(false);
    setRevealPanelOpen(panel, false);
    expect(isInsideCollapsedReveal(row)).toBe(true);
    expect(isInsideCollapsedReveal(panel)).toBe(true);
    expect(isInsideCollapsedReveal(outside)).toBe(false);
  });
});
