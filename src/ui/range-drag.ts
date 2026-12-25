import { setManagedTimer } from '../core/timers.ts';

const cancelDragByRange = new WeakMap<HTMLInputElement, () => void>();

/** How far a finger travels sideways before its press becomes a drag. */
const TOUCH_DRAG_START_PX = 8;
/** How far a finger may drift and still tap; browsers start a scroll near this. */
const TOUCH_TAP_DRIFT_PX = 16;

/**
 * A finger on a horizontal slider may be starting a page scroll, so its press
 * moves nothing until it proves to be a tap or a sideways drag. The equalizer
 * bands run along the scroll direction and keep answering at once.
 */
export function awaitsDragDirection(range: HTMLInputElement, event: PointerEvent): boolean {
  return (
    (event.pointerType === 'touch' || event.pointerType === 'pen') &&
    !range.classList.contains('eq-slider')
  );
}

interface PressPoint {
  readonly x: number;
  readonly y: number;
}

function movedSideways(press: PressPoint, event: PointerEvent): boolean {
  const dx = Math.abs(event.clientX - press.x);
  return dx >= TOUCH_DRAG_START_PX && dx > Math.abs(event.clientY - press.y);
}

function isTap(press: PressPoint, event: PointerEvent): boolean {
  return Math.hypot(event.clientX - press.x, event.clientY - press.y) < TOUCH_TAP_DRIFT_PX;
}

/** Retire a gesture without committing it, even before another pointer event. */
export function cancelRangeDrag(range: HTMLInputElement): void {
  cancelDragByRange.get(range)?.();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getStepPrecision(stepText: string): number {
  if (!stepText || stepText === 'any' || !stepText.includes('.')) return 0;
  return stepText.split('.')[1]?.length ?? 0;
}

function getRangeBounds(range: HTMLInputElement): { min: number; max: number } {
  const parsedMin = Number(range.min);
  const parsedMax = Number(range.max);
  const min = Number.isFinite(parsedMin) ? parsedMin : 0;
  const max = Number.isFinite(parsedMax) ? parsedMax : 100;
  return max >= min ? { min, max } : { min: max, max: min };
}

export function syncRangeProgress(range: HTMLInputElement): void {
  const { min, max } = getRangeBounds(range);
  const value = Number(range.value);
  const progress =
    max > min && Number.isFinite(value) ? clamp(((value - min) / (max - min)) * 100, 0, 100) : 0;
  range.style.setProperty('--range-progress', `${progress}%`);
}

function syncAllRangeProgress(root: ParentNode = document): void {
  root
    .querySelectorAll<HTMLInputElement>('input[type="range"]')
    .forEach((range) => syncRangeProgress(range));
}

function getRangeRatio(range: HTMLInputElement, event: PointerEvent): number {
  const rect = range.getBoundingClientRect();
  if (range.classList.contains('eq-slider')) {
    return rect.height > 0 ? clamp((rect.bottom - event.clientY) / rect.height, 0, 1) : 0;
  }
  if (rect.width <= 0) return 0;

  const physicalRatio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  return getComputedStyle(range).direction === 'rtl' ? 1 - physicalRatio : physicalRatio;
}

function getValueFromPointer(range: HTMLInputElement, event: PointerEvent): string {
  const { min, max } = getRangeBounds(range);
  const step = range.step && range.step !== 'any' ? Number(range.step) : NaN;
  const ratio = getRangeRatio(range, event);
  let next = min + (max - min) * ratio;

  if (Number.isFinite(step) && step > 0) {
    next = min + Math.round((next - min) / step) * step;
    next = Number(next.toFixed(getStepPrecision(range.step)));
  }

  return String(clamp(next, min, max));
}

function applyRangeValue(range: HTMLInputElement, event: PointerEvent): void {
  const next = getValueFromPointer(range, event);
  if (range.value === next) return;

  range.value = next;
  syncRangeProgress(range);
  range.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * How far one arrow press moves a range whose own step is too fine for keys:
 * `data-keyboard-step`, in the range's units. Null leaves the arrows to `step`.
 */
export function getRangeKeyboardStep(range: HTMLInputElement): number | null {
  const step = Number(range.dataset.keyboardStep);
  return Number.isFinite(step) && step > 0 ? step : null;
}

export function moveRangeValue(range: HTMLInputElement, from: number, distance: number): void {
  const { min, max } = getRangeBounds(range);
  const next = (from + distance).toFixed(getStepPrecision(range.step));
  range.value = String(clamp(Number(next), min, max));
  syncRangeProgress(range);
}

function applyKeyboardStep(range: HTMLInputElement, event: KeyboardEvent, step: number): void {
  // A modified arrow is a browser shortcut (Back and Forward).
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  const increaseKey = getComputedStyle(range).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  if (!horizontal && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

  event.preventDefault();
  const increase = event.key === (horizontal ? increaseKey : 'ArrowUp');
  const previous = range.value;
  moveRangeValue(range, Number(previous), increase ? step : -step);
  if (range.value === previous) return;

  range.dispatchEvent(new Event('input', { bubbles: true }));
  range.dispatchEvent(new Event('change', { bubbles: true }));
}

function applyArrowKey(range: HTMLInputElement, event: KeyboardEvent): void {
  const keyboardStep = getRangeKeyboardStep(range);
  if (keyboardStep !== null) {
    applyKeyboardStep(range, event, keyboardStep);
    return;
  }
  if (getComputedStyle(range).direction !== 'rtl') return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

  // Chromium follows the range's RTL direction for horizontal arrows while
  // WebKit historically keeps ArrowRight=increase. Own the two horizontal
  // keys so keyboard, pointer geometry, and the painted track agree in every
  // engine: moving physically left increases; moving right decreases.
  const previous = range.value;
  try {
    if (event.key === 'ArrowLeft') range.stepUp();
    else range.stepDown();
  } catch {
    // `step="any"` cannot be advanced through stepUp/stepDown. Leave those
    // future callers to the engine by returning before preventDefault().
    return;
  }
  event.preventDefault();
  if (range.value === previous) return;

  syncRangeProgress(range);
  range.dispatchEvent(new Event('input', { bubbles: true }));
  range.dispatchEvent(new Event('change', { bubbles: true }));
}

export function installRangeDragGuard(root: ParentNode = document): void {
  const ranges = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="range"]'));
  requestAnimationFrame(() => syncAllRangeProgress(root));

  ranges.forEach((range) => {
    if (range.dataset.rangeDragGuard === '1') return;
    range.dataset.rangeDragGuard = '1';

    let activePointerId: number | null = null;
    // Set while a finger's press is still neither a tap nor a drag.
    let undecidedPress: PressPoint | null = null;
    // Engines run their own touch slider beside this guard: Chromium moves it
    // on touchstart and sends a change at touchend, even after a scroll. While
    // a press is undecided, and after a dropped one until the finger lifts,
    // those events are not the user's choice.
    let touchGesture = false;
    let droppedTouch = false;
    let valueBeforeEngine = range.value;
    const refuseEngineValue = (event: Event) => {
      if (!undecidedPress && !droppedTouch) return;
      event.stopImmediatePropagation();
      range.value = valueBeforeEngine;
      syncRangeProgress(range);
    };
    range.addEventListener('input', refuseEngineValue, { capture: true });
    range.addEventListener('change', refuseEngineValue, { capture: true });
    // The engine acts after these listeners, so they still see the old value.
    const beforeEngineTouch = (event: TouchEvent) => {
      valueBeforeEngine = range.value;
      if (!droppedTouch || event.targetTouches?.length) return;
      setManagedTimer(
        `range-dropped-touch:${range.id}`,
        () => {
          droppedTouch = false;
        },
        0,
      );
    };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
      range.addEventListener(type, beforeEngineTouch, { passive: true });
    }

    syncRangeProgress(range);
    range.addEventListener('input', () => syncRangeProgress(range));
    range.addEventListener('change', () => syncRangeProgress(range));
    range.addEventListener('keydown', (event) => {
      droppedTouch = false;
      applyArrowKey(range, event);
    });

    const startDrag = () => {
      undecidedPress = null;
      range.classList.add('is-dragging');
      // A press focuses the slider without a ring, and its arrows bring the
      // ring back: the input owner decides (src/ui/hover-pointer.ts).
      range.focus({ preventScroll: true });
    };

    const finishDrag = (event?: PointerEvent, commit = true) => {
      if (activePointerId === null) return;
      if (event && event.pointerId !== activePointerId) return;

      const pointerId = activePointerId;
      const press = undecidedPress;
      activePointerId = null;
      undecidedPress = null;
      if (press && commit) {
        // The browser took the press for its scroll, or the finger swiped off:
        // only a tap or a sideways flick picks the value under the finger.
        commit =
          !!event &&
          event.type !== 'pointercancel' &&
          !range.disabled &&
          (movedSideways(press, event) || isTap(press, event));
        if (commit && event) {
          startDrag();
          applyRangeValue(range, event);
        }
      }
      droppedTouch = !commit && touchGesture;
      range.classList.remove('is-dragging');
      try {
        if (range.hasPointerCapture(pointerId)) {
          range.releasePointerCapture(pointerId);
        }
      } catch {
        // Some mobile browsers release capture before pointerup reaches us.
      }

      if (commit && !range.disabled) range.dispatchEvent(new Event('change', { bubbles: true }));
    };
    cancelDragByRange.set(range, () => finishDrag(undefined, false));

    range.addEventListener('pointerdown', (event) => {
      if (range.disabled || event.button !== 0 || activePointerId !== null) return;

      activePointerId = event.pointerId;
      touchGesture = event.pointerType === 'touch';
      droppedTouch = false;
      valueBeforeEngine = range.value;
      if (awaitsDragDirection(range, event)) {
        undecidedPress = { x: event.clientX, y: event.clientY };
      } else startDrag();

      try {
        range.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is a reliability boost, not a hard dependency.
      }

      if (event.cancelable) event.preventDefault();
      if (!undecidedPress) applyRangeValue(range, event);
    });

    range.addEventListener('pointermove', (event) => {
      if (event.pointerId !== activePointerId) return;
      // Capture survives a remote authority change that disables the control.
      // Retire the old gesture without overwriting the newly synced value.
      if (range.disabled) {
        finishDrag(event, false);
        return;
      }
      if (undecidedPress) {
        if (!movedSideways(undecidedPress, event)) return;
        startDrag();
      }
      if (event.cancelable) event.preventDefault();
      applyRangeValue(range, event);
    });

    range.addEventListener('pointerup', finishDrag);
    range.addEventListener('pointercancel', finishDrag);
    range.addEventListener('lostpointercapture', finishDrag);
  });
}
