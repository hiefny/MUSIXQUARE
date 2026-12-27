/**
 * What a Worker log says about a failure: a fixed class, never the message.
 * D1, storage and upstream text can echo SQL, bound values, object keys or a
 * response body.
 */

const ERROR_NAME_RE = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
// A code that a Worker threw itself, such as PRO_ACCOUNT_LINK_CHANGED.
const OWN_ERROR_CODE_RE = /^(?=.{1,80}$)[A-Z]+(?:_[A-Z]+)+(?:_HTTP_\d{3})?$/;
const R2_ERROR_RE = /^[a-zA-Z]+: .*\((\d{5})\)$/;
const KV_ERROR_RE = /^KV [A-Z]+ failed: (\d{3})\b/;

type D1ErrorClass = 'cross_request' | 'd1_network' | 'd1_overloaded' | 'd1_other' | 'other';

function errorProperty(error: unknown, key: 'message' | 'name'): string {
  if (typeof error !== 'object' || error === null) {
    return key === 'message' && typeof error === 'string' ? error : '';
  }
  const value: unknown = Reflect.get(error, key);
  return typeof value === 'string' ? value : '';
}

/** The class of an error that a D1 call rejected with. */
export function d1ErrorClass(error: unknown): D1ErrorClass {
  const message = errorProperty(error, 'message');
  // workerd's rejection of a promise awaited in another request after the
  // request that created it ended (handle_cross_request_promise_resolution).
  if (message.includes('can never settle')) return 'cross_request';
  if (message.includes('Network connection lost')) return 'd1_network';
  if (message.includes('overloaded')) return 'd1_overloaded';
  if (message.startsWith('D1_ERROR')) return 'd1_other';
  return 'other';
}

/** The class of any error, for a log line that names the failed step itself. */
export function logErrorClass(error: unknown): string {
  const message = errorProperty(error, 'message');
  const d1Class = d1ErrorClass(error);
  if (d1Class === 'cross_request') return d1Class;
  if (message.startsWith('D1_ERROR')) {
    if (d1Class !== 'd1_other') return d1Class;
    if (/no such (?:table|column)/.test(message)) return 'd1_schema';
    if (message.includes('constraint failed')) return 'd1_constraint';
    if (/time(?:d )?out/.test(message)) return 'd1_timeout';
    return d1Class;
  }
  if (message.includes('Network connection lost')) return 'network_lost';
  if (message.includes('overloaded')) return 'overloaded';
  if (OWN_ERROR_CODE_RE.test(message)) return message;
  const r2Code = R2_ERROR_RE.exec(message)?.[1];
  if (r2Code) return `r2_${r2Code}`;
  const kvStatus = KV_ERROR_RE.exec(message)?.[1];
  if (kvStatus) return `kv_${kvStatus}`;
  const name = errorProperty(error, 'name');
  return ERROR_NAME_RE.test(name) ? name : 'other';
}

// The reasons that Google names for a refused YouTube or Gemini request.
const GOOGLE_API_REASONS = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'keyInvalid',
  'keyExpired',
  'accessNotConfigured',
  'ipRefererBlocked',
  'forbidden',
  'badRequest',
  'backendError',
  'internalError',
  'playlistNotFound',
  'playlistItemsNotAccessible',
  'API_KEY_INVALID',
  'API_KEY_SERVICE_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'RATE_LIMIT_EXCEEDED',
  'SERVICE_DISABLED',
  'BILLING_DISABLED',
  'CONSUMER_SUSPENDED',
  'CONSUMER_INVALID',
  'INVALID_ARGUMENT',
  'FAILED_PRECONDITION',
  'UNAUTHENTICATED',
  'PERMISSION_DENIED',
  'NOT_FOUND',
  'RESOURCE_EXHAUSTED',
  'INTERNAL',
  'UNAVAILABLE',
  'DEADLINE_EXCEEDED',
]);

function objectProperty(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

const GENERIC_GOOGLE_API_REASONS = new Set(['badRequest', 'forbidden']);

/**
 * The most exact known reason in a Google API error body. A bad key reads
 * badRequest or INVALID_ARGUMENT there, and API_KEY_INVALID in the details.
 */
export function googleApiErrorReason(payload: unknown): string {
  const error = objectProperty(payload, 'error');
  const details = objectProperty(error, 'details');
  const errors = objectProperty(error, 'errors');
  const reasons = [
    objectProperty(Array.isArray(errors) ? errors[0] : null, 'reason'),
    ...(Array.isArray(details) ? details.map((detail) => objectProperty(detail, 'reason')) : []),
    objectProperty(error, 'status'),
  ].filter(
    (reason): reason is string => typeof reason === 'string' && GOOGLE_API_REASONS.has(reason),
  );
  return (
    reasons.find((reason) => !GENERIC_GOOGLE_API_REASONS.has(reason)) ?? reasons[0] ?? 'unknown'
  );
}

const WARNING_REPEAT_MS = 60_000;
const WARNING_KEYS_MAX = 256;
const lastWarnedAt = new Map<string, number>();

/**
 * One warning per isolate and minute for the same message and fields, so an
 * outage that fails every request does not flood the log. Fields hold fixed
 * names, HTTP statuses and error classes only.
 */
export function warnOncePerMinute(
  message: string,
  fields: Readonly<Record<string, string | number | boolean | null>> = {},
): void {
  const key = `${message} ${JSON.stringify(fields)}`;
  const nowMs = Date.now();
  const lastMs = lastWarnedAt.get(key);
  if (lastMs !== undefined && nowMs >= lastMs && nowMs - lastMs < WARNING_REPEAT_MS) return;
  if (lastWarnedAt.size >= WARNING_KEYS_MAX) lastWarnedAt.clear();
  lastWarnedAt.set(key, nowMs);
  console.warn(message, fields);
}

export function resetWorkerLogForTests(): void {
  lastWarnedAt.clear();
}
