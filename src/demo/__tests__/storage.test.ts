/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  APP_USED_KEY,
  DEMO_PROMPT_SEEN_KEY,
  hasAppUseRecord,
  isDemoPromptDue,
  markAppUsed,
  markDemoPromptSeen,
} from '../storage.ts';

describe('demo first-run storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts with no app usage or prompt record', () => {
    expect(hasAppUseRecord()).toBe(false);
    expect(localStorage.getItem(DEMO_PROMPT_SEEN_KEY)).toBeNull();
  });

  it('stores app usage and prompt seen flags independently', () => {
    markAppUsed();
    expect(localStorage.getItem(APP_USED_KEY)).toBe('1');
    expect(hasAppUseRecord()).toBe(true);
    expect(localStorage.getItem(DEMO_PROMPT_SEEN_KEY)).toBeNull();

    markDemoPromptSeen();
    expect(localStorage.getItem(DEMO_PROMPT_SEEN_KEY)).toBe('1');
  });

  it('offers the demo once, before any app use and never on an invite link', () => {
    expect(isDemoPromptDue()).toBe(true);
    markAppUsed();
    expect(isDemoPromptDue()).toBe(false);
    // Start has just recorded app use; the answer from before it still counts.
    expect(isDemoPromptDue(false)).toBe(true);

    history.replaceState(null, '', '/123456');
    expect(isDemoPromptDue(false)).toBe(false);
    history.replaceState(null, '', '/');

    markDemoPromptSeen();
    expect(isDemoPromptDue(false)).toBe(false);
  });
});
