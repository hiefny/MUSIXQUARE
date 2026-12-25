const UNIT_LOCALES: Record<string, string> = {
  'pt-br': 'pt-BR',
  'zh-hans': 'zh-Hans',
  'zh-hant': 'zh-Hant',
};

/**
 * Intl writes a unit in its dictionary form. In these languages the sentence
 * around it needs another case ("через 21 секунду"), and Arabic drops the
 * number from "one minute", so they take the short unit, which has no ending.
 */
const SHORT_UNIT_LOCALES = new Set(['ar', 'cs', 'kn', 'pl', 'ru', 'uk']);

function formatUnit(value: number, unit: 'hour' | 'minute' | 'second', locale: string): string {
  const resolvedLocale = UNIT_LOCALES[locale.toLowerCase()] ?? locale;
  try {
    return new Intl.NumberFormat(resolvedLocale, {
      style: 'unit',
      unit,
      unitDisplay: SHORT_UNIT_LOCALES.has(locale.toLowerCase()) ? 'short' : 'long',
      useGrouping: false,
      // The digits the app writes everywhere else, also in Persian, Bengali and Marathi.
      numberingSystem: 'latn',
    }).format(value);
  } catch {
    const suffix = unit === 'hour' ? 'h' : unit === 'minute' ? 'm' : 's';
    return `${value}${suffix}`;
  }
}

/** Format a bounded Retry-After value without exposing raw multi-thousand seconds. */
export function formatBotRetryDuration(totalSeconds: number, locale: string): string {
  const seconds = Math.max(1, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  const parts: string[] = [];

  if (hours > 0) parts.push(formatUnit(hours, 'hour', locale));
  if (hours > 0 || minutes > 0) parts.push(formatUnit(minutes, 'minute', locale));
  parts.push(formatUnit(remainingSeconds, 'second', locale));
  return parts.join(' ');
}
