import { describe, expect, it } from 'vitest';
import { isLazyFeatureLoadError } from '../../../core/lazy-feature-failure.ts';
import {
  isAudioDecoderStartupError,
  loadAudioDecoderModule,
  withAudioDecoderStartup,
} from '../startup-error.ts';

describe('decoder startup failure classification', () => {
  it('preserves an acquisition failure as the cause and permits the next attempt', async () => {
    const interrupted = new TypeError('download interrupted');
    const first = await withAudioDecoderStartup(async () => {
      throw interrupted;
    }).catch((error: unknown) => error);
    expect(first).toBeInstanceOf(Error);
    expect(isAudioDecoderStartupError(first)).toBe(true);
    expect((first as Error).cause).toBe(interrupted);
    expect(isAudioDecoderStartupError(new Error('media failed', { cause: first }))).toBe(true);
    await expect(withAudioDecoderStartup(async () => 42)).resolves.toBe(42);
    await expect(
      withAudioDecoderStartup(async () => {
        throw first;
      }),
    ).rejects.toBe(first);
  });

  it('tells a missing decoder file from a worker that did not start', async () => {
    const missing = await withAudioDecoderStartup(() =>
      loadAudioDecoderModule(async () => {
        throw new TypeError('Failed to fetch dynamically imported module');
      }),
    ).catch((error: unknown) => error);
    expect(isAudioDecoderStartupError(missing)).toBe(true);
    expect(isLazyFeatureLoadError(missing)).toBe(true);
    const blocked = await withAudioDecoderStartup(async () => {
      throw new Error('Incremental audio decoder worker failed');
    }).catch((error: unknown) => error);
    expect(isAudioDecoderStartupError(blocked)).toBe(true);
    expect(isLazyFeatureLoadError(blocked)).toBe(false);
  });

  it('does not classify decode failures, text lookalikes or cyclic causes as startup', () => {
    expect(isAudioDecoderStartupError(new Error('unsupported codec'))).toBe(false);
    expect(isAudioDecoderStartupError(new Error('Audio decoder startup failed'))).toBe(false);
    expect(isAudioDecoderStartupError({ name: 'AudioDecoderStartupError' })).toBe(false);
    const cyclic = new Error('corrupt frame');
    cyclic.cause = cyclic;
    expect(isAudioDecoderStartupError(cyclic)).toBe(false);
  });
});
