interface NetworkInformationLike {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

/**
 * Whether files nobody has asked for yet may be fetched: not on data saver, on
 * a 2G connection or offline. Browsers without the Network Information API
 * (Safari and Firefox) name neither of the first two.
 */
export function mayFetchAhead(): boolean {
  if (typeof navigator === 'undefined') return false;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return (
    connection?.saveData !== true &&
    connection?.effectiveType !== 'slow-2g' &&
    connection?.effectiveType !== '2g' &&
    navigator.onLine !== false
  );
}
