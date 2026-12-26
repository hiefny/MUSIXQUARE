/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { showLoader } from '../../ui/toast.ts';
import { stopAllMedia } from '../transport.ts';

const headerIsLoading = (): boolean =>
  document.getElementById('main-header')!.classList.contains('loading');

beforeEach(() => {
  resetState();
  bus.clear();
  document.body.innerHTML = '<div id="main-header"><div id="header-loading-text"></div></div>';
  showLoader(true, 'Preparing a.mp3');
  expect(headerIsLoading()).toBe(true);
});

afterEach(() => {
  showLoader(false);
  clearAllManagedTimers();
  document.body.innerHTML = '';
});

it('clears the header text of the load that a stop cancels', () => {
  stopAllMedia({ cancelInFlight: true });
  expect(headerIsLoading()).toBe(false);
});

it.each([{}, { silent: true }])('leaves the text of a load that goes on after stop %j', (stop) => {
  // A new track shows its text first and then stops the previous one.
  stopAllMedia(stop);
  expect(headerIsLoading()).toBe(true);
});
