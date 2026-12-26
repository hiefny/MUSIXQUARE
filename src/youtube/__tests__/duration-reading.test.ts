import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SOURCE = fileURLToPath(new URL('../../', import.meta.url));

/**
 * What the iframe answers for a running live stands still while the live plays
 * past it, so a position kept inside it stops, and an end judged by it comes
 * too early. `readYouTubeLength` (live-start.ts) answers 0 for a live.
 */
const DIRECT_READINGS = {
  // The one home of the rule.
  'youtube/live-start.ts': 3,
  // What the bar shows; every bound beside it goes through the home.
  'youtube/iframe.ts': 1,
  // Hands the iframe's own answers to the home, read once in a tick.
  'youtube/native-control-authority.ts': 1,
};

describe('the length of a YouTube video', () => {
  it('is read from the iframe in its few homes only; elsewhere use readYouTubeLength', () => {
    const readings: Record<string, number> = {};
    for (const entry of globSync('**/*.ts', { cwd: SOURCE })) {
      const file = entry.replaceAll('\\', '/');
      if (file.includes('__tests__/')) continue;
      const code = readFileSync(`${SOURCE}/${file}`, 'utf8').replace(/^\s*(?:\/\/|\*).*$/gm, '');
      const count = code.match(/\.getDuration\s*(?:\?\.)?\(/g)?.length ?? 0;
      if (count > 0) readings[file] = count;
    }
    expect(readings).toEqual(DIRECT_READINGS);
  });
});
