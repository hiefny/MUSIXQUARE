/** The engine for long files does not open this format, whichever bytes arrive. */
export class LargeAudioFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LargeAudioFormatError';
  }
}

export function isLargeAudioFormatError(error: unknown): boolean {
  return error instanceof LargeAudioFormatError;
}
