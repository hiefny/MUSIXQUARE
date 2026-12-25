/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelRangeDrag, installRangeDragGuard } from '../range-drag.ts';

function dispatchPointer(
  range: HTMLInputElement,
  type: string,
  clientX: number,
  pointerId = 1,
  pointerType = 'mouse',
  clientY = 16,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries({
    pointerId,
    pointerType,
    isPrimary: pointerId === 1,
    button: 0,
    clientX,
    clientY,
  })) {
    Object.defineProperty(event, key, { configurable: true, value });
  }
  range.dispatchEvent(event);
}

function dispatchPointerDown(range: HTMLInputElement, clientX: number): void {
  dispatchPointer(range, 'pointerdown', clientX);
}

function renderRange(direction: 'ltr' | 'rtl'): HTMLInputElement {
  document.body.innerHTML = `
    <input type="range" min="0" max="100" step="1" value="50" style="direction: ${direction}" />
  `;
  const range = document.querySelector<HTMLInputElement>('input[type="range"]')!;
  vi.spyOn(range, 'getBoundingClientRect').mockReturnValue({
    x: 100,
    y: 0,
    left: 100,
    top: 0,
    right: 300,
    bottom: 32,
    width: 200,
    height: 32,
    toJSON: () => ({}),
  });
  return range;
}

describe('range drag direction', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
  });

  it('retires captured authority without committing and accepts a new gesture', () => {
    const range = renderRange('ltr');
    const change = vi.fn();
    range.addEventListener('change', change);
    range.setPointerCapture = vi.fn();
    range.hasPointerCapture = vi.fn(() => true);
    range.releasePointerCapture = vi.fn(() => {
      dispatchPointer(range, 'lostpointercapture', 140);
    });
    installRangeDragGuard();
    dispatchPointerDown(range, 140);

    cancelRangeDrag(range);
    range.disabled = true;
    range.value = '60';
    range.disabled = false;
    dispatchPointer(range, 'pointermove', 280);
    dispatchPointer(range, 'pointerup', 280);

    expect(range.releasePointerCapture).toHaveBeenCalledExactlyOnceWith(1);
    expect(range.classList.contains('is-dragging')).toBe(false);
    expect(range.value).toBe('60');
    expect(change).not.toHaveBeenCalled();
    dispatchPointerDown(range, 230);
    dispatchPointer(range, 'pointerup', 230);
    expect(range.value).toBe('65');
    expect(change).toHaveBeenCalledOnce();
  });

  it('maps the physical left edge to the minimum in LTR', () => {
    const range = renderRange('ltr');
    installRangeDragGuard();

    dispatchPointerDown(range, 120);

    expect(range.value).toBe('10');
    expect(range.style.getPropertyValue('--range-progress')).toBe('10%');

    dispatchPointer(range, 'pointerup', 120);
    dispatchPointerDown(range, 280);

    expect(range.value).toBe('90');
    expect(range.style.getPropertyValue('--range-progress')).toBe('90%');
  });

  it('maps the physical right edge to the minimum in RTL', () => {
    const range = renderRange('rtl');
    installRangeDragGuard();

    dispatchPointerDown(range, 120);

    expect(range.value).toBe('90');
    expect(range.style.getPropertyValue('--range-progress')).toBe('90%');

    dispatchPointer(range, 'pointerup', 120);
    dispatchPointerDown(range, 280);

    expect(range.value).toBe('10');
    expect(range.style.getPropertyValue('--range-progress')).toBe('10%');
  });

  it('keeps a second finger from replacing the same slider drag', () => {
    const range = renderRange('ltr');
    const input = vi.fn();
    const change = vi.fn();
    range.addEventListener('input', input);
    range.addEventListener('change', change);
    installRangeDragGuard();

    dispatchPointer(range, 'pointerdown', 140, 1, 'touch');
    dispatchPointer(range, 'pointerdown', 260, 2, 'touch');
    dispatchPointer(range, 'pointermove', 280, 2, 'touch');
    expect(range.value).toBe('50');
    expect(input).not.toHaveBeenCalled();

    dispatchPointer(range, 'pointermove', 180, 1, 'touch');
    expect(range.value).toBe('40');
    expect(range.classList.contains('is-dragging')).toBe(true);
    dispatchPointer(range, 'pointerup', 180, 1, 'touch');
    expect(range.classList.contains('is-dragging')).toBe(false);
    expect(change).toHaveBeenCalledTimes(1);

    dispatchPointer(range, 'pointermove', 240, 2, 'touch');
    dispatchPointer(range, 'pointerup', 240, 2, 'touch');
    expect(range.value).toBe('40');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('ignores another finger releasing its native implicit capture', () => {
    const range = renderRange('ltr');
    const change = vi.fn();
    range.addEventListener('change', change);
    installRangeDragGuard();

    dispatchPointer(range, 'pointerdown', 140, 1, 'touch');
    dispatchPointer(range, 'pointermove', 160, 1, 'touch');
    dispatchPointer(range, 'pointerdown', 260, 2, 'touch');
    dispatchPointer(range, 'pointerup', 260, 2, 'touch');
    dispatchPointer(range, 'lostpointercapture', 260, 2, 'touch');
    expect(range.classList.contains('is-dragging')).toBe(true);
    expect(change).not.toHaveBeenCalled();

    dispatchPointer(range, 'pointermove', 180, 1, 'touch');
    expect(range.value).toBe('40');
    dispatchPointer(range, 'pointerup', 180, 1, 'touch');
    dispatchPointer(range, 'lostpointercapture', 180, 1, 'touch');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['scrolls the page', 142, 60, 'pointercancel'],
    ['ends without a scroll', 142, 60, 'pointerup'],
  ])(
    'keeps the value when an upward swipe that starts on the slider %s',
    async (_name, x, y, terminalEvent) => {
      vi.useFakeTimers();
      try {
        const range = renderRange('ltr');
        const input = vi.fn();
        const change = vi.fn();
        range.addEventListener('input', input);
        range.addEventListener('change', change);
        installRangeDragGuard();

        dispatchPointer(range, 'pointerdown', 140, 1, 'touch', 100);
        range.dispatchEvent(new Event('touchstart'));
        // Chromium's own touch slider moves with the finger on touchstart.
        range.value = '20';
        range.dispatchEvent(new Event('input', { bubbles: true }));
        expect(range.value).toBe('50');
        dispatchPointer(range, 'pointermove', x, 1, 'touch', y);
        expect(range.classList.contains('is-dragging')).toBe(false);
        dispatchPointer(range, terminalEvent, x, 1, 'touch', y);
        // It also reports a change once the finger lifts, however late.
        range.dispatchEvent(new Event('touchend'));
        range.dispatchEvent(new Event('change', { bubbles: true }));

        expect(range.value).toBe('50');
        expect(input).not.toHaveBeenCalled();
        expect(change).not.toHaveBeenCalled();

        // A value set without a pointer, as assistive tools do, works again.
        await vi.runAllTimersAsync();
        range.value = '70';
        range.dispatchEvent(new Event('input', { bubbles: true }));
        range.dispatchEvent(new Event('change', { bubbles: true }));
        expect(range.value).toBe('70');
        expect(input).toHaveBeenCalledOnce();
        expect(change).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('sets the value of a finger tap that drifts a little', () => {
    const range = renderRange('ltr');
    const change = vi.fn();
    range.addEventListener('change', change);
    installRangeDragGuard();

    dispatchPointer(range, 'pointerdown', 140, 1, 'touch', 20);
    dispatchPointer(range, 'pointermove', 141, 1, 'touch', 14);
    dispatchPointer(range, 'pointerup', 141, 1, 'touch', 14);

    expect(range.value).toBe('21');
    expect(change).toHaveBeenCalledOnce();
    expect(range.classList.contains('is-dragging')).toBe(false);
  });

  it('starts a finger drag once it moves sideways and follows it from there', () => {
    const range = renderRange('ltr');
    installRangeDragGuard();

    dispatchPointer(range, 'pointerdown', 140, 1, 'touch', 20);
    dispatchPointer(range, 'pointermove', 144, 1, 'touch', 20);
    expect(range.value).toBe('50');
    dispatchPointer(range, 'pointermove', 160, 1, 'touch', 24);
    expect(range.value).toBe('30');
    expect(range.classList.contains('is-dragging')).toBe(true);
    // Once dragging, drifting off the rail keeps it.
    dispatchPointer(range, 'pointermove', 180, 1, 'touch', 120);
    expect(range.value).toBe('40');
    dispatchPointer(range, 'pointerup', 180, 1, 'touch', 120);
    expect(range.classList.contains('is-dragging')).toBe(false);
  });

  it('answers a finger on a vertical equalizer band at once', () => {
    const range = renderRange('ltr');
    range.classList.add('eq-slider');
    installRangeDragGuard();

    dispatchPointer(range, 'pointerdown', 200, 1, 'touch', 8);
    expect(range.value).toBe('75');
    expect(range.classList.contains('is-dragging')).toBe(true);
  });

  it.each(['pointercancel', 'lostpointercapture'])(
    'releases the owning drag on %s so the next gesture works',
    (type) => {
      const range = renderRange('ltr');
      const change = vi.fn();
      range.addEventListener('change', change);
      installRangeDragGuard();

      dispatchPointer(range, 'pointerdown', 140, 1, 'touch');
      dispatchPointer(range, 'pointermove', 160, 1, 'touch');
      dispatchPointer(range, type, 160, 1, 'touch');
      expect(range.classList.contains('is-dragging')).toBe(false);
      expect(change).toHaveBeenCalledTimes(1);
      dispatchPointer(range, 'pointerdown', 260, 2, 'touch');
      dispatchPointer(range, 'pointermove', 280, 2, 'touch');
      expect(range.value).toBe('90');
      expect(range.classList.contains('is-dragging')).toBe(true);
      dispatchPointer(range, 'pointerup', 280, 2, 'touch');
      expect(change).toHaveBeenCalledTimes(2);
    },
  );

  it('normalizes RTL horizontal arrow keys across browser engines', () => {
    const range = renderRange('rtl');
    const input = vi.fn();
    const change = vi.fn();
    range.addEventListener('input', input);
    range.addEventListener('change', change);
    installRangeDragGuard();

    const right = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    range.dispatchEvent(right);

    expect(right.defaultPrevented).toBe(true);
    expect(range.value).toBe('49');
    expect(range.style.getPropertyValue('--range-progress')).toBe('49%');

    const left = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      bubbles: true,
      cancelable: true,
    });
    range.dispatchEvent(left);

    expect(left.defaultPrevented).toBe(true);
    expect(range.value).toBe('50');
    expect(range.style.getPropertyValue('--range-progress')).toBe('50%');
    expect(input).toHaveBeenCalledTimes(2);
    expect(change).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['ltr', 'ArrowRight', '55'],
    ['ltr', 'ArrowDown', '45'],
    ['rtl', 'ArrowRight', '45'],
    ['rtl', 'ArrowUp', '55'],
  ] as const)('moves a range by its own key distance in %s with %s', (direction, key, value) => {
    const range = renderRange(direction);
    range.dataset.keyboardStep = '5';
    const change = vi.fn();
    range.addEventListener('change', change);
    installRangeDragGuard();
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    range.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(range.value).toBe(value);
    expect(parseFloat(range.style.getPropertyValue('--range-progress'))).toBeCloseTo(Number(value));
    expect(change).toHaveBeenCalledOnce();
  });

  it('leaves LTR arrow keys to the browser', () => {
    const range = renderRange('ltr');
    installRangeDragGuard();
    const right = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });

    range.dispatchEvent(right);

    expect(right.defaultPrevented).toBe(false);
    expect(range.value).toBe('50');
  });
});
