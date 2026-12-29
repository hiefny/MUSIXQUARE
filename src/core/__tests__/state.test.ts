import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getState, setState, batchSetState, resetState, snapshot } from '../state.ts';
import { bus } from '../events.ts';

beforeEach(() => {
  resetState();
  bus.clear();
});

describe('State Store', () => {
  describe('getState / setState', () => {
    it('reads initial default values', () => {
      expect(getState('setup.sessionStarted')).toBe(false);
      expect(getState('audio.masterVolume')).toBe(1.0);
      expect(getState('playlist.currentQueueItemId')).toBeNull();
      expect(getState('playlist.revision')).toBe(0);
    });

    it('sets and reads a top-level value', () => {
      setState('setup.sessionStarted', true);
      expect(getState('setup.sessionStarted')).toBe(true);
    });

    it('sets and reads nested values', () => {
      setState('audio.masterVolume', 0.5);
      expect(getState('audio.masterVolume')).toBe(0.5);
    });

    it('sets deeply nested values', () => {
      setState('player.startedAt', 12345);
      expect(getState('player.startedAt')).toBe(12345);
    });

    it('returns undefined for nonexistent paths', () => {
      expect(getState('nonexistent.deep.path' as never)).toBeUndefined();
    });

    it('emits state:<path> on change', () => {
      const fn = vi.fn();
      bus.on('state:audio.masterVolume', fn);
      setState('audio.masterVolume', 0.7);
      expect(fn).toHaveBeenCalledWith(0.7, 'audio.masterVolume');
    });

    it('does not emit when value is unchanged', () => {
      const fn = vi.fn();
      bus.on('state:setup.sessionStarted', fn);
      setState('setup.sessionStarted', false);
      expect(fn).not.toHaveBeenCalled();
    });
  });

  describe('batchSetState', () => {
    it('applies multiple updates atomically', () => {
      batchSetState({
        'audio.masterVolume': 0.3,
        'player.startedAt': 999,
      });
      expect(getState('audio.masterVolume')).toBe(0.3);
      expect(getState('player.startedAt')).toBe(999);
    });

    it('emits events only after batch completes', () => {
      const calls: string[] = [];
      bus.on('state:audio.masterVolume', () => calls.push('vol'));
      bus.on('state:player.startedAt', () => calls.push('start'));

      batchSetState({
        'audio.masterVolume': 0.2,
        'player.startedAt': 500,
      });

      expect(calls).toEqual(['vol', 'start']);
    });

    it('shows a listener every new value, and the value a listener set since', () => {
      const seen: unknown[] = [];
      bus.on('state:audio.masterVolume', () => {
        seen.push(getState('player.startedAt'));
        setState('player.startedAt', 700);
      });
      bus.on('state:player.startedAt', (value) => seen.push(value));

      batchSetState({ 'audio.masterVolume': 0.2, 'player.startedAt': 500 });

      expect(seen).toEqual([500, 700, 700]);
    });

    it('sends no event for a value that stays the same', () => {
      const fn = vi.fn();
      bus.on('state:player.startedAt', fn);
      batchSetState({ 'player.startedAt': 1 });
      batchSetState({ 'player.startedAt': 1 });
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  describe('snapshot', () => {
    it('returns current state tree', () => {
      const snap = snapshot();
      expect(snap.setup.sessionStarted).toBe(false);
      expect(snap.audio.masterVolume).toBe(1.0);
    });
  });

  describe('resetState', () => {
    it('restores all defaults', () => {
      setState('setup.sessionStarted', true);
      setState('audio.masterVolume', 0.1);
      resetState();
      expect(getState('setup.sessionStarted')).toBe(false);
      expect(getState('audio.masterVolume')).toBe(1.0);
    });
  });
});
