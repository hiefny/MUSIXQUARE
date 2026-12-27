import { createLazyFeatureLoadError } from '../../core/lazy-feature-failure.ts';

/** A decoder could not be acquired or started; this says nothing about the file. */
class AudioDecoderStartupError extends Error {
  constructor(cause: unknown) {
    super('Audio decoder startup failed');
    this.name = 'AudioDecoderStartupError';
    // Chromium 79 ignores ErrorOptions, and the cause tells a missing app file
    // from a worker that did not start.
    Object.defineProperty(this, 'cause', { configurable: true, value: cause });
  }
}

/** Mark only module acquisition / worker bootstrap, never media decoding. */
export async function withAudioDecoderStartup<T>(start: () => Promise<T>): Promise<T> {
  try {
    return await start();
  } catch (error) {
    if (isAudioDecoderStartupError(error)) throw error;
    throw new AudioDecoderStartupError(error);
  }
}

/** Load a decoder module. Only a refresh brings back a file that an update removed. */
export function loadAudioDecoderModule<T>(load: () => Promise<T>): Promise<T> {
  return withAudioDecoderStartup(async () => {
    try {
      return await load();
    } catch (error) {
      throw createLazyFeatureLoadError('large-audio', error);
    }
  });
}

export function isAudioDecoderStartupError(error: unknown): boolean {
  const seen = new Set<unknown>();
  while (error instanceof Error && !seen.has(error)) {
    if (error instanceof AudioDecoderStartupError) return true;
    seen.add(error);
    error = error.cause;
  }
  return false;
}
