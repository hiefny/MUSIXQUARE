/** The addresses a srcset or imagesrcset attribute offers, without their descriptors. */
export function srcsetUrls(value: string): string[] {
  return value
    .split(',')
    .map((candidate) => candidate.trim().split(/\s+/u, 1)[0])
    .filter((candidate): candidate is string => Boolean(candidate));
}
