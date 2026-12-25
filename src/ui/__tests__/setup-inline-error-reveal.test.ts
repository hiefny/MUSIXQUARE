/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupSetGuestJoinError } from '../setup-shared.ts';

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe('setup error line on a short screen', () => {
  let area: HTMLElement;
  let error: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML =
      '<div id="setup-join-area" data-custom-scroll><p id="setup-guest-error" hidden></p></div>';
    area = document.getElementById('setup-join-area')!;
    error = document.getElementById('setup-guest-error')!;
    area.getBoundingClientRect = () => new DOMRect(0, 20, 320, 400);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('scrolls a covered reason into view above the actions', async () => {
    error.getBoundingClientRect = () => new DOMRect(0, 430, 320, 40);
    setupSetGuestJoinError('Room not found');
    await nextFrame();
    // 50px below the step's edge, and an 8px gap.
    expect(area.scrollTop).toBe(58);
  });

  it('moves nothing for a reason that already shows, or when the reason clears', async () => {
    error.getBoundingClientRect = () => new DOMRect(0, 300, 320, 40);
    setupSetGuestJoinError('Room not found');
    await nextFrame();
    expect(area.scrollTop).toBe(0);

    error.getBoundingClientRect = () => new DOMRect(0, 430, 320, 40);
    setupSetGuestJoinError(null);
    await nextFrame();
    expect(area.scrollTop).toBe(0);
  });
});
