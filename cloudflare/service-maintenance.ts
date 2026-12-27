// Resource owner: RO-58 (each isolate's view of the maintenance state; see
// docs/design/resource-ownership-registry.md).
import { parseAppBuild } from './app-build-floor-contract.ts';

export const SERVICE_CONTROL_OBJECT_NAME = 'musixquare-global-service-control-v1';
export const ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME = 'musixquare-global-admin-announcement-v1';
export const STATUS_NOTE_CONTROL_OBJECT_NAME = 'musixquare-global-status-note-v1';
export const SERVICE_CONTROL_STATUS_PATH = '/internal/service-maintenance/v1/status';
export const SERVICE_CONTROL_STATE_PATH = '/internal/service-maintenance/v1/state';
export const SERVICE_CONTROL_HISTORY_PATH = '/internal/service-maintenance/v1/history';
export const SERVICE_CONTROL_HISTORY_LIMIT = 64;
export const SERVICE_CONTROL_STATUS_VERSION_HEADER = 'X-Musixquare-Service-Control-Version';
export const SERVICE_CONTROL_STATUS_ENABLED_HEADER = 'X-Musixquare-Service-Control-Enabled';
export const SERVICE_CONTROL_STATUS_REVISION_HEADER = 'X-Musixquare-Service-Control-Revision';
export const SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER = 'X-Musixquare-Service-Control-Updated-At';
export const SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER =
  'X-Musixquare-Service-Control-Activated-At';
export const ADMIN_ANNOUNCEMENT_STATUS_PATH = '/internal/admin-announcement/v1/status';
export const ADMIN_ANNOUNCEMENT_STATE_PATH = '/internal/admin-announcement/v1/state';
export const ADMIN_ANNOUNCEMENT_MIGRATION_HEADER = 'X-Musixquare-Admin-Announcement-Migration';
export const ABUSE_RATE_CONSUME_PATH = '/internal/abuse-rate/v1/consume';
export const ABUSE_RATE_IDEMPOTENT_CONSUME_PATH = '/internal/abuse-rate/v2/consume';
export const ABUSE_RATE_PAIR_CONSUME_PATH = '/internal/abuse-rate/v3/consume-pair';
export const ABUSE_RATE_RESPONSE_PROTOCOL_HEADER = 'X-Musixquare-Abuse-Rate-Response';
export const ABUSE_RATE_RESPONSE_RESULT_HEADER = 'X-Musixquare-Abuse-Rate-Result';
export const ABUSE_RATE_RESPONSE_PROTOCOL = 'headers-v1';
// App build floor (forced update). Its own paths keep the maintenance
// revision, fences and history untouched; a Durable Object older than the
// floor answers 404 here, which every consumer reads as floor 0.
export const APP_BUILD_FLOOR_STATUS_PATH = '/internal/app-build-floor/v1/status';
export const APP_BUILD_FLOOR_HISTORY_PATH = '/internal/app-build-floor/v1/history';
export const APP_BUILD_FLOOR_STATE_PATH = '/internal/app-build-floor/v1/state';
export const APP_BUILD_FLOOR_LIVE_REPORT_PATH = '/internal/app-build-floor/v1/live-report';
export const APP_BUILD_FLOOR_STATUS_HEADERS = Object.freeze({
  version: 'X-Musixquare-App-Build-Floor-Version',
  minAppBuild: 'X-Musixquare-App-Build-Floor-Min-App-Build',
  effectiveMinAppBuild: 'X-Musixquare-App-Build-Floor-Effective-Min-App-Build',
  revision: 'X-Musixquare-App-Build-Floor-Revision',
  updatedAt: 'X-Musixquare-App-Build-Floor-Updated-At',
  liveAppBuild: 'X-Musixquare-App-Build-Floor-Live-App-Build',
  liveReportedAt: 'X-Musixquare-App-Build-Floor-Live-Reported-At',
  state: 'X-Musixquare-App-Build-Floor-State',
});

const SERVICE_CONTROL_CACHE_TTL_MS = 1_000;
const ADMIN_ANNOUNCEMENT_CACHE_TTL_MS = 30_000;
const ADMIN_ANNOUNCEMENT_FAILURE_CACHE_TTL_MS = 1_000;
const ADMIN_ANNOUNCEMENT_HISTORY_LIMIT = 100;
const ADMIN_ANNOUNCEMENT_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const ADMIN_ANNOUNCEMENT_SOURCE_EMPTY_SEPARATED = 0;
const ADMIN_ANNOUNCEMENT_SOURCE_LEGACY = 1;
const ADMIN_ANNOUNCEMENT_SOURCE_POSITIVE_SEPARATED = 2;
// 100 canonical history rows can legitimately contain 280 JSON-escaped
// message code units each. Keep this above that worst case while still
// bounding a corrupted internal response.
const SERVICE_CONTROL_RESPONSE_MAX_BYTES = 256 * 1024;
export const SERVICE_CONTROL_READ_TIMEOUT_MS = 2_000;
// The longest an isolate's shared status read can take: two bounded control
// calls (the versioned HEAD, then a GET to an older object) and a margin. A
// shared read older than this was kept by an owner that can no longer settle
// it, such as a Durable Object reset while its read was in flight.
export const SERVICE_CONTROL_SHARED_READ_MAX_MS = 2 * SERVICE_CONTROL_READ_TIMEOUT_MS + 1_000;
// The longest a local change can still be running: a maintenance change is one
// bounded control call, an announcement change is two reads and one write. A
// change older than this lost the request that ran it, so nothing can report
// its outcome any more.
export const SERVICE_CONTROL_MUTATION_MAX_MS = 3 * SERVICE_CONTROL_READ_TIMEOUT_MS + 1_000;
// How long an unknown maintenance change keeps the gate closed while the
// stored state shows no trace of it. The runtime ends a request's background
// work after 30 s, so a change that is absent from a read started later than
// this was never stored. One that is stored later still is an ordinary new
// revision, which the next read applies.
export const SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS = 45_000;
// This is an operator-UI grace window, not a hard propagation bound. The App
// refreshes maintenance state off the public request path, so a cold isolate
// can admit traffic before its first snapshot arrives. An R2 PUT authorized
// before maintenance begins also bypasses Workers and may finish afterward.
const SERVICE_CONTROL_EDGE_PROPAGATION_MS = 2_000;
const SERVICE_CONTROL_ORIGIN = 'https://service-control.internal';
export const ABUSE_RATE_OBJECT_NAME_PREFIX = 'musixquare-abuse-rate-v1:';
export const ABUSE_RATE_PAIR_OBJECT_NAME_PREFIX = 'musixquare-abuse-rate-pair-v1:';
const ABUSE_RATE_OPERATION_ID_RE = /^[A-Za-z0-9._:-]{8,64}$/;
const ABUSE_RATE_OPERATION_HISTORY_LIMIT = 1024;
const ABUSE_RATE_PAIR_PRIMARY_LIMIT = 1024;
const ABUSE_RATE_RESPONSE_RESULT_MAX_LENGTH = 2_048;
const SERVICE_MAINTENANCE_RETRY_AFTER_SECONDS = 60;

type UnknownRecord = Record<string, unknown>;
type ServiceControlBinding = object;

interface ServiceControlReader {
  read(): unknown;
  cancel(): unknown;
  releaseLock(): void;
}

interface ServiceControlReadableBody {
  getReader(): unknown;
  cancel(): unknown;
}

type CancelableServiceControlBody =
  ServiceControlReadableBody | ServiceControlReader | null | undefined;

interface ServiceControlHttpResponse {
  body: ServiceControlReadableBody | null;
  headers: { get(name: string): unknown };
  ok: boolean;
  status: number;
}

interface ServiceControlStub {
  fetch(request: Request): unknown;
}

interface ServiceControlResponse {
  kind: 'response';
  response: ServiceControlHttpResponse;
  payload: unknown;
}

/**
 * Why a control call gave no usable answer, from a fixed set and never error
 * text: the call's deadline passed, the binding threw or rejected, the object
 * answered with an unusable status, or its answer was malformed.
 */
export type ServiceMaintenanceReadFailure = 'timeout' | 'error' | 'status' | 'invalid';

interface ServiceControlUnavailable {
  kind: 'unavailable';
  reason: ServiceMaintenanceReadFailure;
}

type ServiceControlOutcome = ServiceControlResponse | ServiceControlUnavailable;
const SERVICE_CONTROL_STATUS_HEADERS_ABSENT = Symbol('service-control-status-headers-absent');

export interface ServiceMaintenanceState {
  enabled: boolean;
  revision: number;
  updatedAt: number | null;
  activatedAt: number | null;
  /** Operator-UI grace deadline; not a hard traffic or direct-storage drain bound. */
  settlesAt: number | null;
  controlUnavailable?: boolean;
}

export interface ServiceMaintenanceEnvironment {
  readonly MUSIXQUARE_SERVICE_CONTROL?: unknown;
}

export interface ServiceMaintenanceHistoryEntry {
  enabled: boolean;
  revision: number;
  updatedAt: number;
}

export type ServiceMaintenanceHistoryResult =
  | { status: 'ok'; history: ServiceMaintenanceHistoryEntry[]; truncated: boolean }
  | { status: 'unavailable' };

export interface AdminAnnouncementControlResult {
  status: 'ok' | 'conflict' | 'rejected' | 'unavailable' | 'unbound';
  payload: unknown;
  responseStatus?: number;
  /** Why the control object gave no usable answer, for a log line. */
  failure?: ServiceMaintenanceReadFailure;
}

export interface AbuseRateCounterResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export interface AbuseRateLimitInput {
  scope: string;
  identity: string;
  limit: number;
  windowMs: number;
  cost?: number;
  operationId?: string;
}

export type AbuseRateLimitResult =
  ({ status: 'ok' } & AbuseRateCounterResult) | { status: 'unavailable' | 'unbound' };

export interface AbuseRateLimitPairInput {
  scope: string;
  identity: string;
  limit: number;
  windowMs: number;
  cost?: number;
  /**
   * Already-pseudonymous identity, 1-64 URL-safe characters. Its cost must
   * not exceed the primary cost so persisted pair-state accounting remains
   * canonically bounded by the primary counter.
   */
  secondary?: null | { identity: string; limit: number; cost?: number };
}

export type AbuseRateLimitPairResult =
  | {
      status: 'ok';
      allowed: boolean;
      deniedBy: 'primary' | 'secondary' | null;
      retryAfterSeconds: number;
      primary: AbuseRateCounterResult;
      secondary: AbuseRateCounterResult | null;
    }
  | { status: 'unavailable' | 'unbound' };

export interface ServiceMaintenanceUpdateInput {
  enabled: boolean;
  expectedRevision: number;
  requestId: string;
}

export interface ServiceMaintenanceUpdateResult {
  status: 'ok' | 'conflict' | 'unavailable';
  state: ServiceMaintenanceState;
}

export interface AdminAnnouncementUpdateInput {
  message: string;
  enabled: boolean;
  expiresAt: string | null;
  expectedRevision: number;
  requestId: string;
  baseHistory?: Array<Record<string, unknown>>;
}

/** The status note never inherits history: it has no legacy copy to migrate. */
export type StatusNoteUpdateInput = Omit<AdminAnnouncementUpdateInput, 'baseHistory'>;

interface ServiceMaintenanceReadOptions {
  fresh?: boolean;
  // Only execution-context-owned I/O can be shared across Worker requests.
  // Reads without an owner retain completed-cache reuse but start independent
  // bounded I/O on a miss, so cancellation cannot strand later callers.
  context?: { waitUntil(promise: Promise<unknown>): void } | undefined;
}

export interface CachedServiceMaintenanceRead {
  state: ServiceMaintenanceState | null;
  refreshNeeded: boolean;
}

/**
 * Why a fail-static gate could not use a state: a failed read, a first read
 * that its owner could not keep (`cancelled`), or a local mutation whose
 * outcome is not known yet (`fenced`).
 */
export type ServiceMaintenanceGateFailure = ServiceMaintenanceReadFailure | 'cancelled' | 'fenced';

export interface FailStaticServiceMaintenanceRead {
  /** The state the gate applies; `enabled` refuses. */
  state: ServiceMaintenanceState;
  /**
   * `known`: this isolate's last known canonical state, which its newest read
   * answered or which a refresh is still checking. `stale`: the last known
   * canonical state, although the newest refresh failed. `unavailable`: no
   * state can be used, so `state` refuses.
   */
  basis: 'known' | 'stale' | 'unavailable';
  /** Why the newest refresh failed (`stale`), or why nothing could be used. */
  failure: ServiceMaintenanceGateFailure | null;
}

/**
 * One isolate's view of the App build floor. `live` is this read's answer;
 * `stale` keeps the last live answer after a failed read (floor 0 when this
 * isolate never read one); `unsupported` is an object without the floor
 * routes and `unbound` an environment without the binding, both floor 0.
 */
export interface AppBuildFloorRead {
  effectiveMinAppBuild: number;
  minAppBuild: number;
  revision: number;
  updatedAt: number | null;
  liveAppBuild: number | null;
  liveReportedAt: number | null;
  state: 'valid' | 'invalid' | null;
  source: 'live' | 'stale' | 'unsupported' | 'unbound';
}

export interface AppBuildFloorUpdateInput {
  minAppBuild: number;
  expectedRevision: number;
  requestId: string;
  reason: string;
  /** Required for a raise, which the object refuses above it; omit to lower. */
  liveAppBuild?: number | null;
}

export type AppBuildFloorUpdateResult =
  | { status: 'ok'; floor: AppBuildFloorRead; changed: boolean; replayed: boolean }
  | { status: 'conflict'; floor: AppBuildFloorRead; error: string }
  | { status: 'rejected'; error: string }
  | { status: 'unavailable' };

export interface AppBuildFloorHistoryEntry {
  minAppBuild: number;
  revision: number;
  updatedAt: number;
  reason: string | null;
  note: string | null;
}

export type AppBuildFloorHistoryResult =
  | { status: 'ok'; history: AppBuildFloorHistoryEntry[]; truncated: boolean }
  | { status: 'unavailable' };

interface ServiceMaintenanceResponseOptions {
  format?: 'auto' | 'html' | 'json';
  /** The language the address names. It comes before Accept-Language. */
  language?: string | undefined;
}

type ServiceMaintenanceGateOptions = ServiceMaintenanceReadOptions &
  ServiceMaintenanceResponseOptions;

interface ServiceStatusCache {
  value: ServiceMaintenanceState | null;
  expiresAt: number;
  refresh: Promise<ServiceMaintenanceState> | null;
  refreshVersion: number;
  /** When the shared `refresh` started; it is trusted for SERVICE_CONTROL_SHARED_READ_MAX_MS. */
  refreshStartedAt: number;
  readSequence: number;
  settledReadSequence: number;
  version: number;
  mutationGeneration: number;
  activeMutationGeneration: number | null;
  uncertainMutations: Map<number, ServiceStatusMutationFence>;
  canonicalRevision: number;
  canonicalValue: ServiceMaintenanceState | null;
  /** Why the newest settled read failed; null after a read that answered. */
  lastReadFailure: ServiceMaintenanceReadFailure | null;
}

interface ServiceStatusMutationFence {
  startedAt: number;
  expectedRevision: number;
  enabled: boolean;
  requestId: string;
}

type AdminAnnouncementSourcePriority = 0 | 1 | 2;
type AdminAnnouncementAction = 'published' | 'disabled' | 'cleared';

interface CanonicalAdminAnnouncementRecord {
  id: string;
  message: string;
  enabled: boolean;
  expiresAt: string | null;
  updatedAt: string;
  action?: AdminAnnouncementAction;
}

interface CanonicalAdminAnnouncementState {
  revision: number;
  announcement: CanonicalAdminAnnouncementRecord;
  history: CanonicalAdminAnnouncementRecord[];
  rawHistory: unknown[];
}

interface CanonicalAdminAnnouncementValue {
  status: 'ok';
  payload: unknown;
}

interface AdminAnnouncementCache {
  value: AdminAnnouncementControlResult | null;
  expiresAt: number;
  refresh: Promise<AdminAnnouncementControlResult> | null;
  refreshVersion: number;
  readSequence: number;
  settledReadSequence: number;
  version: number;
  mutationGeneration: number;
  activeMutationGeneration: number | null;
  activeMutationStartedAt: number;
  canonicalRevision: number;
  canonicalSourcePriority: number;
  canonicalValue: CanonicalAdminAnnouncementValue | null;
}

interface PreparedAdminAnnouncementMutation {
  result?: AdminAnnouncementControlResult;
  sourcePriority?: AdminAnnouncementSourcePriority;
  expectedRevision?: number | undefined;
  baseHistory?: unknown[] | undefined;
  migrating?: boolean | undefined;
}

interface AppBuildFloorCache {
  value: AppBuildFloorRead | null;
  expiresAt: number;
  refresh: Promise<AppBuildFloorRead> | null;
  readSequence: number;
  settledReadSequence: number;
  canonical: AppBuildFloorRead | null;
}

type AppBuildFloorOutcome =
  { kind: 'live'; value: AppBuildFloorRead } | { kind: 'unsupported' } | { kind: 'unavailable' };

let serviceStatusCacheByBinding = new WeakMap<ServiceControlBinding, ServiceStatusCache>();
let adminAnnouncementCacheByBinding = new WeakMap<ServiceControlBinding, AdminAnnouncementCache>();
let appBuildFloorCacheByBinding = new WeakMap<ServiceControlBinding, AppBuildFloorCache>();

function isUnknownRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function recordProperty(value: unknown, property: string): unknown {
  return isUnknownRecord(value) ? value[property] : undefined;
}

function isServiceControlStub(value: unknown): value is ServiceControlStub {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof Reflect.get(value, 'fetch') === 'function'
  );
}

function isServiceControlReadableBody(value: unknown): value is ServiceControlReadableBody {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof Reflect.get(value, 'getReader') === 'function' &&
    typeof Reflect.get(value, 'cancel') === 'function'
  );
}

function isServiceControlReader(value: unknown): value is ServiceControlReader {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof Reflect.get(value, 'read') === 'function' &&
    typeof Reflect.get(value, 'cancel') === 'function' &&
    typeof Reflect.get(value, 'releaseLock') === 'function'
  );
}

function isServiceControlHttpResponse(value: unknown): value is ServiceControlHttpResponse {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false;
  const headers = Reflect.get(value, 'headers');
  const body = Reflect.get(value, 'body');
  return (
    headers !== null &&
    (typeof headers === 'object' || typeof headers === 'function') &&
    typeof Reflect.get(headers, 'get') === 'function' &&
    (body === null || isServiceControlReadableBody(body)) &&
    typeof Reflect.get(value, 'ok') === 'boolean' &&
    isSafeInteger(Reflect.get(value, 'status'))
  );
}

const localizedDescriptions = Object.freeze({
  ar: 'نجري فحصًا للخدمة حاليًا. يُرجى المحاولة مرة أخرى بعد قليل.',
  bg: 'В момента проверяваме услугата. Опитай отново след малко.',
  bn: 'আমরা পরিষেবাটি পরীক্ষা করছি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
  cs: 'Právě kontrolujeme službu. Zkuste to prosím za chvíli znovu.',
  de: 'Wir überprüfen gerade den Dienst. Bitte versuche es gleich noch einmal.',
  da: 'Vi gennemfører et servicetjek. Prøv igen om et øjeblik.',
  el: 'Πραγματοποιούμε έλεγχο της υπηρεσίας. Δοκιμάστε ξανά σε λίγο.',
  en: 'We’re carrying out maintenance to keep the service safe. Please try again shortly.',
  es: 'Estamos realizando una revisión del servicio. Vuelve a intentarlo en breve.',
  fa: 'در حال بررسی سرویس هستیم. لطفاً تا لحظاتی دیگر دوباره تلاش کنید.',
  fi: 'Palvelua huolletaan parhaillaan. Yritä hetken kuluttua uudelleen.',
  fil: 'Sinusuri namin ang serbisyo. Pakisubukan ulit maya-maya.',
  fr: 'Nous effectuons une vérification du service. Réessayez dans quelques instants.',
  he: 'אנחנו מבצעים בדיקה של השירות. נסו שוב בעוד זמן קצר.',
  hi: 'हम सेवा की जाँच कर रहे हैं। कृपया थोड़ी देर बाद फिर से कोशिश करें।',
  hu: 'Éppen karbantartást végzünk. Próbáld újra hamarosan.',
  id: 'Kami sedang memeriksa layanan. Silakan coba lagi sebentar lagi.',
  it: 'Il servizio è in manutenzione. Riprova tra poco.',
  ja: 'サービスの点検を行っています。しばらくしてからもう一度お試しください。',
  ko: '안전한 서비스를 위해 점검을 진행 중이에요. 잠시 후 다시 시도해 주세요.',
  gu: 'અમે સેવાની તપાસ કરી રહ્યા છીએ. કૃપા કરીને થોડીવાર પછી ફરી પ્રયાસ કરો.',
  kn: 'ನಾವು ಸೇವೆಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತಿದ್ದೇವೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  ms: 'Kami sedang menjalankan pemeriksaan perkhidmatan. Sila cuba lagi sebentar nanti.',
  ml: 'സേവനം പരിശോധിച്ചുകൊണ്ടിരിക്കുകയാണ്. ദയവായി അൽപ്പസമയത്തിന് ശേഷം വീണ്ടും ശ്രമിക്കുക.',
  mr: 'आम्ही सेवेची तपासणी करत आहोत. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.',
  nb: 'Vi utfører vedlikehold på tjenesten. Prøv igjen om en liten stund.',
  nl: 'We controleren momenteel de service. Probeer het over een ogenblik opnieuw.',
  pl: 'Sprawdzamy działanie usługi. Spróbuj ponownie za chwilę.',
  pa: 'ਅਸੀਂ ਸੇਵਾ ਦੀ ਜਾਂਚ ਕਰ ਰਹੇ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਥੋੜ੍ਹੀ ਦੇਰ ਬਾਅਦ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
  'pt-br': 'Estamos fazendo uma manutenção no serviço. Tente novamente em instantes.',
  ru: 'Мы проводим проверку сервиса. Повторите попытку чуть позже.',
  ro: 'Verificăm serviciul în acest moment. Încearcă din nou în scurt timp.',
  ta: 'சேவையைச் சரிபார்த்து வருகிறோம். சிறிது நேரம் கழித்து மீண்டும் முயலவும்.',
  sv: 'Vi utför underhåll av tjänsten. Försök igen om en liten stund.',
  te: 'మేము సేవను తనిఖీ చేస్తున్నాము. దయచేసి కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
  th: 'อยู่ระหว่างการตรวจสอบระบบ ลองอีกครั้งในอีกสักครู่',
  tr: 'Hizmet bakımı yapıyoruz. Lütfen kısa süre sonra tekrar dene.',
  uk: 'Ми перевіряємо роботу сервісу. Спробуйте ще раз трохи згодом.',
  ur: 'ہم سروس کی جانچ کر رہے ہیں۔ براہِ کرم کچھ دیر بعد دوبارہ کوشش کریں۔',
  vi: 'Chúng tôi đang kiểm tra dịch vụ. Vui lòng thử lại sau giây lát.',
  'zh-hans': '服务正在维护中，请稍后重试。',
  'zh-hant': '我們正在進行服務維護，請稍後再試。',
});

type MaintenanceLanguage = keyof typeof localizedDescriptions;

const localizedTitles: Readonly<Record<MaintenanceLanguage, string>> = Object.freeze({
  ar: 'الخدمة قيد الصيانة',
  bg: 'Профилактика на услугата',
  bn: 'পরিষেবার রক্ষণাবেক্ষণ চলছে',
  cs: 'Probíhá údržba',
  de: 'Wartungsarbeiten',
  da: 'Vedligeholdelse i gang',
  el: 'Εργασίες συντήρησης',
  en: 'Service check in progress',
  es: 'Servicio en mantenimiento',
  fa: 'سرویس در حال تعمیر و نگهداری است',
  fi: 'Huolto käynnissä',
  fil: 'Nasa maintenance ang serbisyo',
  fr: 'Service en maintenance',
  he: 'השירות בתחזוקה',
  hi: 'सेवा का रखरखाव चल रहा है',
  hu: 'Karbantartás alatt',
  id: 'Sedang dalam pemeliharaan',
  it: 'Manutenzione in corso',
  ja: 'メンテナンス中です',
  ko: '서비스를 점검하고 있어요',
  gu: 'સેવાની જાળવણી ચાલી રહી છે',
  kn: 'ಸೇವೆಯ ನಿರ್ವಹಣೆ ನಡೆಯುತ್ತಿದೆ',
  ms: 'Sedang diselenggara',
  ml: 'അറ്റകുറ്റപ്പണി നടക്കുന്നു',
  mr: 'सेवेची देखभाल सुरू आहे',
  nb: 'Vedlikehold pågår',
  nl: 'Service in onderhoud',
  pl: 'Przerwa techniczna',
  pa: 'ਸੇਵਾ ਦੀ ਸਾਂਭ-ਸੰਭਾਲ ਚੱਲ ਰਹੀ ਹੈ',
  'pt-br': 'Serviço em manutenção',
  ru: 'Технические работы',
  ro: 'Lucrări de mentenanță',
  ta: 'சேவைப் பராமரிப்பு நடைபெறுகிறது',
  sv: 'Underhåll pågår',
  te: 'సేవా నిర్వహణ జరుగుతోంది',
  th: 'ปิดปรับปรุงชั่วคราว',
  tr: 'Bakım çalışması',
  uk: 'Технічні роботи',
  ur: 'سروس کی دیکھ بھال جاری ہے',
  vi: 'Dịch vụ đang bảo trì',
  'zh-hans': '正在进行维护',
  'zh-hant': '服務維護中',
});

/** The app's own word for it (common.retry in src/i18n). */
const localizedRetryLabels: Readonly<Record<MaintenanceLanguage, string>> = Object.freeze({
  ar: 'إعادة المحاولة',
  bg: 'Нов опит',
  bn: 'আবার চেষ্টা করুন',
  cs: 'Zkusit znovu',
  de: 'Wiederholen',
  da: 'Prøv igen',
  el: 'Επανάληψη',
  en: 'Retry',
  es: 'Reintentar',
  fa: 'تلاش دوباره',
  fi: 'Yritä taas',
  fil: 'Subukan muli',
  fr: 'Réessayer',
  he: 'ניסיון חוזר',
  hi: 'फिर कोशिश करें',
  hu: 'Újra',
  id: 'Coba lagi',
  it: 'Riprova',
  ja: '再試行',
  ko: '다시 시도',
  gu: 'ફરી પ્રયાસ કરો',
  kn: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
  ms: 'Cuba lagi',
  ml: 'വീണ്ടും ശ്രമിക്കുക',
  mr: 'पुन्हा प्रयत्न करा',
  nb: 'Prøv igjen',
  nl: 'Opnieuw',
  pl: 'Ponów próbę',
  pa: 'ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ',
  'pt-br': 'Tentar de novo',
  ru: 'Повторить',
  ro: 'Reîncearcă',
  ta: 'மீண்டும் முயல்க',
  sv: 'Försök igen',
  te: 'మళ్లీ ప్రయత్నించు',
  th: 'ลองอีกครั้ง',
  tr: 'Tekrar dene',
  uk: 'Повторити',
  ur: 'دوبارہ کوشش کریں',
  vi: 'Thử lại',
  'zh-hans': '重试',
  'zh-hant': '重試',
});

function isMaintenanceLanguage(value: string): value is MaintenanceLanguage {
  return Object.hasOwn(localizedDescriptions, value);
}

export function inactiveServiceMaintenanceState(): ServiceMaintenanceState {
  return {
    enabled: false,
    revision: 0,
    updatedAt: null,
    activatedAt: null,
    settlesAt: null,
    controlUnavailable: true,
  };
}

export function normalizeServiceMaintenanceState(value: unknown): ServiceMaintenanceState | null {
  if (!isUnknownRecord(value)) return null;
  if (typeof value.enabled !== 'boolean') return null;
  if (!isSafeInteger(value.revision) || value.revision < 0) return null;
  const updatedAt = value.updatedAt === null ? null : Number(value.updatedAt);
  const activatedAt = value.activatedAt === null ? null : Number(value.activatedAt);
  if (updatedAt !== null && (!Number.isSafeInteger(updatedAt) || updatedAt <= 0)) return null;
  if (activatedAt !== null && (!Number.isSafeInteger(activatedAt) || activatedAt <= 0)) return null;
  if (value.enabled && activatedAt === null) return null;
  return {
    enabled: value.enabled,
    revision: value.revision,
    updatedAt,
    activatedAt,
    settlesAt: updatedAt === null ? null : updatedAt + SERVICE_CONTROL_EDGE_PROPAGATION_MS,
  };
}

function serviceControlBinding(
  env: ServiceMaintenanceEnvironment | null | undefined,
): ServiceControlBinding | null {
  const binding = env?.MUSIXQUARE_SERVICE_CONTROL;
  return binding && (typeof binding === 'object' || typeof binding === 'function') ? binding : null;
}

function serviceControlStub(binding: ServiceControlBinding): unknown {
  const getByName = Reflect.get(binding, 'getByName');
  if (typeof getByName === 'function') {
    return Reflect.apply(getByName, binding, [SERVICE_CONTROL_OBJECT_NAME]);
  }
  const idFromName = Reflect.get(binding, 'idFromName');
  const get = Reflect.get(binding, 'get');
  if (typeof idFromName !== 'function' || typeof get !== 'function') return null;
  const id = Reflect.apply(idFromName, binding, [SERVICE_CONTROL_OBJECT_NAME]);
  return Reflect.apply(get, binding, [id]);
}

function namedServiceControlStub(binding: ServiceControlBinding, name: string): unknown {
  const getByName = Reflect.get(binding, 'getByName');
  if (typeof getByName === 'function') return Reflect.apply(getByName, binding, [name]);
  const idFromName = Reflect.get(binding, 'idFromName');
  const get = Reflect.get(binding, 'get');
  if (typeof idFromName !== 'function' || typeof get !== 'function') return null;
  const id = Reflect.apply(idFromName, binding, [name]);
  return Reflect.apply(get, binding, [id]);
}

function unavailableServiceMaintenanceState(): ServiceMaintenanceState {
  return {
    enabled: true,
    revision: 0,
    updatedAt: null,
    activatedAt: null,
    settlesAt: null,
    controlUnavailable: true,
  };
}

function serviceStatusCache(binding: ServiceControlBinding): ServiceStatusCache {
  let cache = serviceStatusCacheByBinding.get(binding);
  if (!cache) {
    cache = {
      value: null,
      expiresAt: 0,
      refresh: null,
      refreshVersion: -1,
      refreshStartedAt: 0,
      readSequence: 0,
      settledReadSequence: 0,
      version: 0,
      mutationGeneration: 0,
      activeMutationGeneration: null,
      uncertainMutations: new Map(),
      canonicalRevision: -1,
      canonicalValue: null,
      lastReadFailure: null,
    };
    serviceStatusCacheByBinding.set(binding, cache);
  }
  releaseAbandonedServiceStatusMutation(cache);
  return cache;
}

/**
 * A change whose request ended never reports its outcome. It stops blocking
 * reads here and stays uncertain, so a read settles it like any other change
 * without an answer.
 */
function releaseAbandonedServiceStatusMutation(cache: ServiceStatusCache): void {
  const generation = cache.activeMutationGeneration;
  if (generation === null) return;
  const startedAt = cache.uncertainMutations.get(generation)?.startedAt ?? 0;
  if (Date.now() - startedAt <= SERVICE_CONTROL_MUTATION_MAX_MS) return;
  cache.activeMutationGeneration = null;
  cache.version += 1;
}

function rememberCanonicalServiceStatus(
  cache: ServiceStatusCache,
  state: ServiceMaintenanceState | null,
): boolean {
  if (
    !state ||
    state.controlUnavailable === true ||
    !isSafeInteger(state.revision) ||
    state.revision < 0 ||
    state.revision <= cache.canonicalRevision
  ) {
    return false;
  }
  cache.canonicalRevision = state.revision;
  cache.canonicalValue = state;
  return true;
}

function beginServiceStatusMutation(
  binding: ServiceControlBinding,
  input: ServiceMaintenanceUpdateInput,
): number {
  const cache = serviceStatusCache(binding);
  const generation = cache.mutationGeneration + 1;
  cache.mutationGeneration = generation;
  cache.activeMutationGeneration = generation;
  cache.uncertainMutations.set(generation, {
    startedAt: Date.now(),
    expectedRevision: input.expectedRevision,
    enabled: input.enabled,
    requestId: input.requestId,
  });
  cache.version += 1;
  cache.value = unavailableServiceMaintenanceState();
  cache.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
  return generation;
}

function serviceStatusReconcilesMutation(
  state: ServiceMaintenanceState,
  mutation: ServiceStatusMutationFence,
  readStartedAt: number,
): boolean {
  if (state.controlUnavailable === true) return false;
  if (state.revision > mutation.expectedRevision) return true;
  if (readStartedAt - mutation.startedAt > SERVICE_CONTROL_MUTATION_UNKNOWN_MAX_MS) return true;
  return state.revision === mutation.expectedRevision && state.enabled === mutation.enabled;
}

function cancelServiceControlBody(reader: CancelableServiceControlBody): void {
  try {
    Promise.resolve(reader?.cancel()).catch(() => {});
  } catch {
    // Cancellation is best-effort and must never delay the fail-closed result.
  }
}

function deferServiceControlBodyCancellation(reader: CancelableServiceControlBody): void {
  if (!reader) return;
  setTimeout(() => cancelServiceControlBody(reader), 0);
}

type ServiceControlStatusHeaderResult =
  { kind: 'absent' } | { kind: 'invalid' } | { kind: 'state'; state: ServiceMaintenanceState };

type AbuseRateResponseHeaderResult =
  { kind: 'absent' } | { kind: 'invalid' } | { kind: 'payload'; payload: unknown };

function parseServiceControlNullableTimestamp(value: unknown): number | null | undefined {
  if (value === 'null') return null;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function serviceControlStatusFromHeaders(
  response: ServiceControlHttpResponse,
): ServiceControlStatusHeaderResult {
  let version: unknown;
  try {
    version = response.headers.get(SERVICE_CONTROL_STATUS_VERSION_HEADER);
  } catch {
    return { kind: 'invalid' };
  }
  if (version === null) return { kind: 'absent' };
  if (version !== '1') return { kind: 'invalid' };

  try {
    const enabledValue = response.headers.get(SERVICE_CONTROL_STATUS_ENABLED_HEADER);
    const revisionValue = response.headers.get(SERVICE_CONTROL_STATUS_REVISION_HEADER);
    const updatedAt = parseServiceControlNullableTimestamp(
      response.headers.get(SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER),
    );
    const activatedAt = parseServiceControlNullableTimestamp(
      response.headers.get(SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER),
    );
    if (
      (enabledValue !== '0' && enabledValue !== '1') ||
      typeof revisionValue !== 'string' ||
      !/^\d+$/.test(revisionValue) ||
      updatedAt === undefined ||
      activatedAt === undefined
    ) {
      return { kind: 'invalid' };
    }
    const revision = Number(revisionValue);
    if (!Number.isSafeInteger(revision)) return { kind: 'invalid' };
    const state = normalizeServiceMaintenanceState({
      enabled: enabledValue === '1',
      revision,
      updatedAt,
      activatedAt,
    });
    return state ? { kind: 'state', state } : { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}

function abuseRateResultFromHeaders(
  response: ServiceControlHttpResponse,
): AbuseRateResponseHeaderResult {
  try {
    const protocol = response.headers.get(ABUSE_RATE_RESPONSE_PROTOCOL_HEADER);
    if (protocol === null) return { kind: 'absent' };
    if (protocol !== ABUSE_RATE_RESPONSE_PROTOCOL) return { kind: 'invalid' };
    const encoded = response.headers.get(ABUSE_RATE_RESPONSE_RESULT_HEADER);
    if (
      typeof encoded !== 'string' ||
      encoded.length < 2 ||
      encoded.length > ABUSE_RATE_RESPONSE_RESULT_MAX_LENGTH ||
      !/^[\x20-\x7e]+$/.test(encoded)
    ) {
      return { kind: 'invalid' };
    }
    return { kind: 'payload', payload: JSON.parse(encoded) as unknown };
  } catch {
    return { kind: 'invalid' };
  }
}

async function readServiceControlJson(
  response: ServiceControlHttpResponse,
  registerReader: (reader: ServiceControlReader | null) => void,
): Promise<unknown> {
  const rawLength = response.headers.get('content-length');
  if (rawLength !== null && typeof rawLength !== 'string') {
    cancelServiceControlBody(response.body);
    return null;
  }
  const length = rawLength;
  if (
    length !== null &&
    (!/^\d+$/.test(length.trim()) || Number(length) > SERVICE_CONTROL_RESPONSE_MAX_BYTES)
  ) {
    cancelServiceControlBody(response.body);
    return null;
  }
  const reader = response.body?.getReader();
  if (!isServiceControlReader(reader)) return null;
  registerReader(reader);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const readResult = await reader.read();
      if (!isUnknownRecord(readResult) || typeof readResult.done !== 'boolean') {
        cancelServiceControlBody(reader);
        return null;
      }
      const { done, value } = readResult;
      if (done) break;
      if (
        !(value instanceof Uint8Array) ||
        value.byteLength > SERVICE_CONTROL_RESPONSE_MAX_BYTES - totalBytes
      ) {
        cancelServiceControlBody(reader);
        return null;
      }
      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } catch {
    cancelServiceControlBody(reader);
    return null;
  } finally {
    registerReader(null);
    try {
      reader.releaseLock();
    } catch {
      // A timed-out or failed body can already have released its lock.
    }
  }
  try {
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const payload: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes),
    );
    return payload;
  } catch {
    return null;
  }
}

async function fetchServiceControlResponse(
  stub: ServiceControlStub,
  request: Request,
  options: {
    readStatusHeaders?: boolean;
    returnWhenStatusHeadersAbsent?: boolean;
    readAbuseRateHeaders?: boolean;
    // The caller parses the response headers; like the maintenance status
    // read, the body is never opened or cancelled.
    headersOnly?: boolean;
  } = {},
): Promise<ServiceControlOutcome> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let activeReader: ServiceControlReader | null = null;
  let abuseLegacyBodyReadStarted = false;
  let timedOut = false;
  const responseOutcome: Promise<ServiceControlOutcome> = Promise.resolve()
    .then(() => stub.fetch(request))
    // Promise.race keeps handlers on the losing promise, but normalize both
    // branches explicitly so a binding that rejects after the timeout can
    // never surface as an unhandled rejection.
    .then(
      async (response): Promise<ServiceControlOutcome> => {
        if (!isServiceControlHttpResponse(response)) {
          return { kind: 'unavailable', reason: 'invalid' };
        }
        if (timedOut) {
          if (!options.readStatusHeaders && !options.readAbuseRateHeaders && !options.headersOnly) {
            cancelServiceControlBody(response.body);
          } else if (options.readAbuseRateHeaders) {
            const lateHeaderResult = abuseRateResultFromHeaders(response);
            if (lateHeaderResult.kind === 'absent') {
              deferServiceControlBodyCancellation(response.body);
            }
          }
          return { kind: 'unavailable', reason: 'timeout' };
        }
        if (options.headersOnly) return { kind: 'response', response, payload: null };
        if (options.readStatusHeaders) {
          const headerResult = serviceControlStatusFromHeaders(response);
          if (headerResult.kind === 'invalid') return { kind: 'unavailable', reason: 'invalid' };
          if (headerResult.kind === 'state') {
            return { kind: 'response', response, payload: headerResult.state };
          }
          if (options.returnWhenStatusHeadersAbsent) {
            return {
              kind: 'response',
              response,
              payload: SERVICE_CONTROL_STATUS_HEADERS_ABSENT,
            };
          }
        }
        if (options.readAbuseRateHeaders) {
          // Negotiated errors are status-only. Opening their body would
          // reintroduce the cross-Worker stream dependency this protocol
          // exists to remove.
          if (!response.ok) return { kind: 'response', response, payload: null };
          const headerResult = abuseRateResultFromHeaders(response);
          if (headerResult.kind === 'invalid') return { kind: 'unavailable', reason: 'invalid' };
          if (headerResult.kind === 'payload') {
            return { kind: 'response', response, payload: headerResult.payload };
          }
          // A missing protocol header means an older producer. Parse this same
          // response body once; never replay the mutating POST.
          abuseLegacyBodyReadStarted = true;
        }
        const payload = await readServiceControlJson(response, (reader) => {
          activeReader = reader;
        });
        return timedOut
          ? { kind: 'unavailable', reason: 'timeout' }
          : { kind: 'response', response, payload };
      },
      (): ServiceControlUnavailable => ({ kind: 'unavailable', reason: 'error' }),
    );
  const timeoutOutcome = new Promise<ServiceControlUnavailable>((resolve) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      resolve({ kind: 'unavailable', reason: 'timeout' });
      if (!options.readStatusHeaders && !options.readAbuseRateHeaders) {
        cancelServiceControlBody(activeReader);
      } else if (options.readAbuseRateHeaders && abuseLegacyBodyReadStarted) {
        // Resolve the caller first. A legacy stream cancel that wedges inside
        // the runtime must not hold the protected user request open.
        deferServiceControlBodyCancellation(activeReader);
      }
    }, SERVICE_CONTROL_READ_TIMEOUT_MS);
  });

  try {
    return await Promise.race([responseOutcome, timeoutOutcome]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

export async function consumeAbuseRateLimit(
  env: ServiceMaintenanceEnvironment,
  input: AbuseRateLimitInput,
): Promise<AbuseRateLimitResult> {
  const scope = typeof input?.scope === 'string' ? input.scope : '';
  const identity = typeof input?.identity === 'string' ? input.identity : '';
  const limit = input?.limit;
  const windowMs = input?.windowMs;
  const cost = input?.cost ?? 1;
  const operationId = input?.operationId === undefined ? null : input.operationId;
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(scope) ||
    !/^[A-Za-z0-9._:-]{1,256}$/.test(identity) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 1_000_000 ||
    !Number.isSafeInteger(windowMs) ||
    windowMs < 1_000 ||
    windowMs > 24 * 60 * 60 * 1_000 ||
    !Number.isSafeInteger(cost) ||
    cost < 1 ||
    cost > limit ||
    (operationId !== null &&
      (typeof operationId !== 'string' ||
        !ABUSE_RATE_OPERATION_ID_RE.test(operationId) ||
        limit > ABUSE_RATE_OPERATION_HISTORY_LIMIT))
  ) {
    return { status: 'unavailable' };
  }

  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unbound' };
  try {
    const objectName = `${ABUSE_RATE_OBJECT_NAME_PREFIX}${scope}:${identity}`;
    const stub = namedServiceControlStub(binding, objectName);
    if (!isServiceControlStub(stub)) return { status: 'unavailable' };
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(
        `${SERVICE_CONTROL_ORIGIN}${
          operationId === null ? ABUSE_RATE_CONSUME_PATH : ABUSE_RATE_IDEMPOTENT_CONSUME_PATH
        }`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
          },
          body: JSON.stringify({
            limit,
            windowMs,
            cost,
            ...(operationId === null ? {} : { operationId }),
          }),
        },
      ),
      { readAbuseRateHeaders: true },
    );
    if (outcome.kind !== 'response' || !outcome.response.ok) return { status: 'unavailable' };
    const value = outcome.payload;
    const keys = isUnknownRecord(value) ? Object.keys(value).sort() : [];
    if (
      !isUnknownRecord(value) ||
      keys.join(',') !== 'allowed,limit,remaining,resetAtMs,retryAfterSeconds' ||
      typeof value.allowed !== 'boolean' ||
      value.limit !== limit ||
      !isSafeInteger(value.remaining) ||
      value.remaining < 0 ||
      value.remaining > limit ||
      !isSafeInteger(value.resetAtMs) ||
      value.resetAtMs <= 0 ||
      !isSafeInteger(value.retryAfterSeconds) ||
      value.retryAfterSeconds < 0
    ) {
      return { status: 'unavailable' };
    }
    return {
      status: 'ok',
      allowed: value.allowed,
      limit,
      remaining: value.remaining,
      resetAtMs: value.resetAtMs,
      retryAfterSeconds: value.retryAfterSeconds,
    };
  } catch {
    return { status: 'unavailable' };
  }
}

function canonicalAbuseRateResult(
  value: unknown,
  limit: number,
  cost: number,
  windowMs: number,
): AbuseRateCounterResult | null {
  const keys = isUnknownRecord(value) ? Object.keys(value).sort() : [];
  if (
    !isUnknownRecord(value) ||
    keys.join(',') !== 'allowed,limit,remaining,resetAtMs,retryAfterSeconds' ||
    typeof value.allowed !== 'boolean' ||
    value.limit !== limit ||
    !isSafeInteger(value.remaining) ||
    value.remaining < 0 ||
    value.remaining > limit ||
    !isSafeInteger(value.resetAtMs) ||
    value.resetAtMs <= 0 ||
    value.resetAtMs % windowMs !== 0 ||
    !isSafeInteger(value.retryAfterSeconds) ||
    (value.allowed
      ? value.remaining > limit - cost || value.retryAfterSeconds !== 0
      : value.remaining >= cost ||
        value.retryAfterSeconds < 1 ||
        value.retryAfterSeconds > Math.ceil(windowMs / 1_000))
  ) {
    return null;
  }
  return {
    allowed: value.allowed,
    limit,
    remaining: value.remaining,
    resetAtMs: value.resetAtMs,
    retryAfterSeconds: value.retryAfterSeconds,
  };
}

export async function consumeAbuseRateLimitPair(
  env: ServiceMaintenanceEnvironment,
  input: AbuseRateLimitPairInput,
): Promise<AbuseRateLimitPairResult> {
  const scope = typeof input?.scope === 'string' ? input.scope : '';
  const identity = typeof input?.identity === 'string' ? input.identity : '';
  const limit = input?.limit;
  const windowMs = input?.windowMs;
  const cost = input?.cost ?? 1;
  const secondary = input?.secondary ?? null;
  const secondaryValid =
    secondary === null ||
    (secondary &&
      typeof secondary === 'object' &&
      !Array.isArray(secondary) &&
      /^[A-Za-z0-9._:-]{1,64}$/.test(secondary.identity) &&
      Number.isSafeInteger(secondary.limit) &&
      secondary.limit >= 1 &&
      secondary.limit <= ABUSE_RATE_PAIR_PRIMARY_LIMIT &&
      Number.isSafeInteger(secondary.cost ?? 1) &&
      (secondary.cost ?? 1) >= 1 &&
      (secondary.cost ?? 1) <= secondary.limit &&
      (secondary.cost ?? 1) <= cost);
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(scope) ||
    !/^[A-Za-z0-9._:-]{1,256}$/.test(identity) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > ABUSE_RATE_PAIR_PRIMARY_LIMIT ||
    !Number.isSafeInteger(windowMs) ||
    windowMs < 1_000 ||
    windowMs > 24 * 60 * 60 * 1_000 ||
    !Number.isSafeInteger(cost) ||
    cost < 1 ||
    cost > limit ||
    !secondaryValid
  ) {
    return { status: 'unavailable' };
  }

  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unbound' };
  try {
    const objectName = `${ABUSE_RATE_PAIR_OBJECT_NAME_PREFIX}${scope}:${identity}`;
    const stub = namedServiceControlStub(binding, objectName);
    if (!isServiceControlStub(stub)) return { status: 'unavailable' };
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(`${SERVICE_CONTROL_ORIGIN}${ABUSE_RATE_PAIR_CONSUME_PATH}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
        },
        body: JSON.stringify({
          limit,
          windowMs,
          cost,
          secondaryIdentity: secondary?.identity ?? null,
          secondaryLimit: secondary?.limit ?? null,
          secondaryCost: secondary ? (secondary.cost ?? 1) : null,
        }),
      }),
      { readAbuseRateHeaders: true },
    );
    if (outcome.kind !== 'response' || !outcome.response.ok) return { status: 'unavailable' };
    const value = outcome.payload;
    const keys = isUnknownRecord(value) ? Object.keys(value).sort() : [];
    const primary = canonicalAbuseRateResult(
      recordProperty(value, 'primary'),
      limit,
      cost,
      windowMs,
    );
    const secondaryPayload = recordProperty(value, 'secondary');
    const secondaryResult =
      secondary === null || secondaryPayload === null
        ? null
        : canonicalAbuseRateResult(
            secondaryPayload,
            secondary.limit,
            secondary.cost ?? 1,
            windowMs,
          );
    const expectedDeniedBy = !primary?.allowed
      ? 'primary'
      : secondaryResult && !secondaryResult.allowed
        ? 'secondary'
        : null;
    if (
      !isUnknownRecord(value) ||
      keys.join(',') !== 'allowed,deniedBy,primary,secondary' ||
      !primary ||
      (secondary === null
        ? value.secondary !== null
        : primary.allowed
          ? !secondaryResult
          : value.secondary !== null) ||
      (secondaryResult !== null && secondaryResult.resetAtMs !== primary.resetAtMs) ||
      typeof value.allowed !== 'boolean' ||
      value.allowed !== (primary.allowed && (secondaryResult?.allowed ?? true)) ||
      value.deniedBy !== expectedDeniedBy
    ) {
      return { status: 'unavailable' };
    }
    const deniedResult = expectedDeniedBy === 'primary' ? primary : secondaryResult;
    return {
      status: 'ok',
      allowed: value.allowed,
      deniedBy: expectedDeniedBy,
      retryAfterSeconds: value.allowed ? 0 : (deniedResult?.retryAfterSeconds ?? 0),
      primary,
      secondary: secondaryResult,
    };
  } catch {
    return { status: 'unavailable' };
  }
}

function offAppBuildFloor(source: AppBuildFloorRead['source']): AppBuildFloorRead {
  return {
    effectiveMinAppBuild: 0,
    minAppBuild: 0,
    revision: 0,
    updatedAt: null,
    liveAppBuild: null,
    liveReportedAt: null,
    state: null,
    source,
  };
}

function appBuildFloorFromHeaders(
  response: ServiceControlHttpResponse,
): { kind: 'absent' } | { kind: 'invalid' } | { kind: 'floor'; value: AppBuildFloorRead } {
  try {
    const header = (name: keyof typeof APP_BUILD_FLOOR_STATUS_HEADERS): unknown =>
      response.headers.get(APP_BUILD_FLOOR_STATUS_HEADERS[name]);
    const version = header('version');
    if (version === null) return { kind: 'absent' };
    const minAppBuild = parseAppBuild(header('minAppBuild'));
    const effectiveMinAppBuild = parseAppBuild(header('effectiveMinAppBuild'));
    const revisionText = header('revision');
    const revision =
      typeof revisionText === 'string' && /^\d+$/.test(revisionText) ? Number(revisionText) : NaN;
    const updatedAt = parseServiceControlNullableTimestamp(header('updatedAt'));
    const liveAppBuildText = header('liveAppBuild');
    const liveAppBuild =
      liveAppBuildText === 'null' ? null : (parseAppBuild(liveAppBuildText) ?? undefined);
    const liveReportedAt = parseServiceControlNullableTimestamp(header('liveReportedAt'));
    const state = header('state');
    if (
      version !== '1' ||
      minAppBuild === null ||
      effectiveMinAppBuild === null ||
      !Number.isSafeInteger(revision) ||
      updatedAt === undefined ||
      liveAppBuild === undefined ||
      liveReportedAt === undefined ||
      (state !== 'valid' && state !== 'invalid') ||
      (liveAppBuild === null) !== (liveReportedAt === null) ||
      // The object computes the effective floor: 0, or the lower of the
      // stored floor and the live report it still considers fresh.
      (effectiveMinAppBuild !== 0 &&
        (liveAppBuild === null || effectiveMinAppBuild !== Math.min(minAppBuild, liveAppBuild))) ||
      (state === 'invalid' || revision === 0
        ? minAppBuild !== 0 || updatedAt !== null
        : updatedAt === null)
    ) {
      return { kind: 'invalid' };
    }
    return {
      kind: 'floor',
      value: {
        effectiveMinAppBuild,
        minAppBuild,
        revision,
        updatedAt,
        liveAppBuild,
        liveReportedAt,
        state,
        source: 'live',
      },
    };
  } catch {
    return { kind: 'invalid' };
  }
}

async function fetchAppBuildFloor(binding: ServiceControlBinding): Promise<AppBuildFloorOutcome> {
  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) return { kind: 'unavailable' };
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(`${SERVICE_CONTROL_ORIGIN}${APP_BUILD_FLOOR_STATUS_PATH}`, { method: 'HEAD' }),
      { headersOnly: true },
    );
    if (outcome.kind !== 'response') return { kind: 'unavailable' };
    const parsed = appBuildFloorFromHeaders(outcome.response);
    if (parsed.kind === 'absent') {
      return [404, 405].includes(outcome.response.status)
        ? { kind: 'unsupported' }
        : { kind: 'unavailable' };
    }
    if (parsed.kind === 'invalid' || !outcome.response.ok) return { kind: 'unavailable' };
    return { kind: 'live', value: parsed.value };
  } catch {
    return { kind: 'unavailable' };
  }
}

function settleAppBuildFloorRead(
  cache: AppBuildFloorCache,
  outcome: AppBuildFloorOutcome,
): AppBuildFloorRead {
  if (outcome.kind === 'unsupported') {
    // An object without the floor routes (a PRO Worker rollback) has no
    // floor; a later failed read must not revive the one seen before it.
    cache.canonical = null;
    return offAppBuildFloor('unsupported');
  }
  if (outcome.kind === 'unavailable') {
    return cache.canonical ? { ...cache.canonical, source: 'stale' } : offAppBuildFloor('stale');
  }
  // Reads can finish out of order. A lower revision never replaces a higher
  // one; an equal revision does, because the effective floor follows the live
  // report without a revision change.
  if (cache.canonical && outcome.value.revision < cache.canonical.revision) return cache.canonical;
  cache.canonical = outcome.value;
  return outcome.value;
}

function appBuildFloorCache(binding: ServiceControlBinding): AppBuildFloorCache {
  let cache = appBuildFloorCacheByBinding.get(binding);
  if (!cache) {
    cache = {
      value: null,
      expiresAt: 0,
      refresh: null,
      readSequence: 0,
      settledReadSequence: 0,
      canonical: null,
    };
    appBuildFloorCacheByBinding.set(binding, cache);
  }
  return cache;
}

/**
 * A setter's or reporter's answer is this isolate's newest view of the floor:
 * the next read within the TTL uses it, and a read that started earlier and
 * finishes later cannot replace it.
 */
function rememberAppBuildFloorAnswer(
  binding: ServiceControlBinding,
  value: AppBuildFloorRead,
): void {
  const cache = appBuildFloorCache(binding);
  const result = settleAppBuildFloorRead(cache, { kind: 'live', value });
  cache.readSequence += 1;
  cache.settledReadSequence = cache.readSequence;
  cache.value = result;
  cache.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
}

/**
 * Reads the effective App build floor that the Signaling and PRO entry gates
 * enforce. It fails open: the floor is a compatibility gate, not a security
 * boundary, and a total control outage already closes the service through the
 * maintenance read that every gated path awaits first.
 */
export async function readAppBuildFloor(
  env: ServiceMaintenanceEnvironment,
  options: Pick<ServiceMaintenanceReadOptions, 'context'> = {},
): Promise<AppBuildFloorRead> {
  const binding = serviceControlBinding(env);
  if (!binding) return offAppBuildFloor('unbound');
  const owned = appBuildFloorCache(binding);
  if (owned.value && owned.expiresAt > Date.now()) return owned.value;
  if (owned.refresh) return owned.refresh;
  const readSequence = ++owned.readSequence;
  const refresh = fetchAppBuildFloor(binding)
    .then((outcome) => {
      const result = settleAppBuildFloorRead(owned, outcome);
      // An older unowned read that finishes late leaves the newer settled
      // value and its expiry in the cache.
      if (readSequence > owned.settledReadSequence) {
        owned.settledReadSequence = readSequence;
        owned.value = result;
        owned.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
      }
      return result;
    })
    .finally(() => {
      if (owned.refresh === refresh) owned.refresh = null;
    });
  // As for the maintenance read, only execution-context-owned I/O is shared
  // across requests, so a cancelled request cannot strand a later caller.
  if (options.context) {
    options.context.waitUntil(refresh);
    owned.refresh = refresh;
  }
  return refresh;
}

function appBuildFloorPostRequest(path: string, body: Record<string, unknown>): Request {
  return new Request(`${SERVICE_CONTROL_ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * Writes the stored floor (App Worker setters only). The object refuses a raise
 * that names no live App build or exceeds it, so a caller that omits
 * `liveAppBuild` can only lower the floor. No maintenance-style fence: a floor
 * change never closes the service.
 */
export async function updateAppBuildFloor(
  env: ServiceMaintenanceEnvironment,
  input: AppBuildFloorUpdateInput,
): Promise<AppBuildFloorUpdateResult> {
  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unavailable' };
  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) return { status: 'unavailable' };
    const outcome = await fetchServiceControlResponse(
      stub,
      appBuildFloorPostRequest(APP_BUILD_FLOOR_STATE_PATH, {
        minAppBuild: input.minAppBuild,
        expectedRevision: input.expectedRevision,
        requestId: input.requestId,
        reason: input.reason,
        ...(input.liveAppBuild === undefined || input.liveAppBuild === null
          ? {}
          : { liveAppBuild: input.liveAppBuild }),
      }),
    );
    if (outcome.kind !== 'response') return { status: 'unavailable' };
    const { response, payload } = outcome;
    const error = recordProperty(payload, 'error');
    const parsed = appBuildFloorFromHeaders(response);
    if (parsed.kind === 'floor' && (response.ok || response.status === 409)) {
      rememberAppBuildFloorAnswer(binding, parsed.value);
      if (response.ok) {
        return {
          status: 'ok',
          floor: parsed.value,
          changed: recordProperty(payload, 'changed') === true,
          replayed: recordProperty(payload, 'replayed') === true,
        };
      }
      return {
        status: 'conflict',
        floor: parsed.value,
        error: typeof error === 'string' ? error : 'APP_BUILD_FLOOR_CONFLICT',
      };
    }
    if (parsed.kind === 'absent' && [400, 413, 415].includes(response.status)) {
      return { status: 'rejected', error: typeof error === 'string' ? error : 'INVALID_REQUEST' };
    }
    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

/**
 * The App Worker's minute heartbeat: the build its own assets serve. It never
 * changes the stored floor, its revision or its history; it only bounds what
 * the gates enforce. Returns whether the object took it.
 */
export async function reportLiveAppBuild(
  env: ServiceMaintenanceEnvironment,
  appBuild: number,
): Promise<boolean> {
  const binding = serviceControlBinding(env);
  if (!binding) return false;
  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) return false;
    const outcome = await fetchServiceControlResponse(
      stub,
      appBuildFloorPostRequest(APP_BUILD_FLOOR_LIVE_REPORT_PATH, { appBuild }),
    );
    if (outcome.kind !== 'response' || !outcome.response.ok) return false;
    const parsed = appBuildFloorFromHeaders(outcome.response);
    if (parsed.kind !== 'floor') return false;
    rememberAppBuildFloorAnswer(binding, parsed.value);
    return true;
  } catch {
    return false;
  }
}

function appBuildFloorHistoryEntry(value: unknown): AppBuildFloorHistoryEntry | null {
  if (!isUnknownRecord(value)) return null;
  const minAppBuild =
    typeof value.minAppBuild === 'number' ? parseAppBuild(value.minAppBuild) : null;
  const { revision, updatedAt, reason, note } = value;
  if (
    minAppBuild === null ||
    !isSafeInteger(revision) ||
    revision < 1 ||
    !isSafeInteger(updatedAt) ||
    updatedAt <= 0 ||
    !Number.isFinite(new Date(updatedAt).getTime()) ||
    (reason !== null && typeof reason !== 'string') ||
    (note !== null && typeof note !== 'string')
  ) {
    return null;
  }
  return { minAppBuild, revision, updatedAt, reason, note };
}

/** The floor's change history, newest first, for the admin view. */
export async function readAppBuildFloorHistory(
  env: ServiceMaintenanceEnvironment,
): Promise<AppBuildFloorHistoryResult> {
  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unavailable' };
  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) return { status: 'unavailable' };
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(`${SERVICE_CONTROL_ORIGIN}${APP_BUILD_FLOOR_HISTORY_PATH}`),
    );
    if (outcome.kind !== 'response' || !outcome.response.ok) return { status: 'unavailable' };
    const payload = outcome.payload;
    if (
      !isUnknownRecord(payload) ||
      !Array.isArray(payload.history) ||
      payload.history.length > SERVICE_CONTROL_HISTORY_LIMIT ||
      typeof payload.truncated !== 'boolean'
    ) {
      return { status: 'unavailable' };
    }
    const history: AppBuildFloorHistoryEntry[] = [];
    for (const value of payload.history) {
      const entry = appBuildFloorHistoryEntry(value);
      const previous = history.at(-1);
      if (!entry || (previous && entry.revision >= previous.revision)) {
        return { status: 'unavailable' };
      }
      history.push(entry);
    }
    if (payload.truncated !== (history.length !== (history[0]?.revision ?? 0))) {
      return { status: 'unavailable' };
    }
    return { status: 'ok', history, truncated: payload.truncated };
  } catch {
    return { status: 'unavailable' };
  }
}

async function fetchServiceControlStatus(stub: ServiceControlStub): Promise<ServiceControlOutcome> {
  const headerOutcome = await fetchServiceControlResponse(
    stub,
    new Request(`${SERVICE_CONTROL_ORIGIN}${SERVICE_CONTROL_STATUS_PATH}`, { method: 'HEAD' }),
    { readStatusHeaders: true, returnWhenStatusHeadersAbsent: true },
  );
  if (
    headerOutcome.kind !== 'response' ||
    headerOutcome.payload !== SERVICE_CONTROL_STATUS_HEADERS_ABSENT
  ) {
    return headerOutcome;
  }
  if (![404, 405].includes(headerOutcome.response.status)) {
    return { kind: 'unavailable', reason: 'status' };
  }
  return fetchServiceControlResponse(
    stub,
    new Request(`${SERVICE_CONTROL_ORIGIN}${SERVICE_CONTROL_STATUS_PATH}`, { method: 'GET' }),
    { readStatusHeaders: true },
  );
}

interface ServiceMaintenanceFetch {
  state: ServiceMaintenanceState;
  /** Null when `state` is the object's answer. */
  failure: ServiceMaintenanceReadFailure | null;
}

function failedServiceMaintenanceFetch(
  failure: ServiceMaintenanceReadFailure,
): ServiceMaintenanceFetch {
  return { state: unavailableServiceMaintenanceState(), failure };
}

async function fetchServiceMaintenanceState(
  binding: ServiceControlBinding,
): Promise<ServiceMaintenanceFetch> {
  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) return failedServiceMaintenanceFetch('error');
    const outcome = await fetchServiceControlStatus(stub);
    if (outcome.kind !== 'response') return failedServiceMaintenanceFetch(outcome.reason);
    const { response } = outcome;
    if (!response.ok) return failedServiceMaintenanceFetch('status');
    const payload = outcome.payload;
    const normalized = normalizeServiceMaintenanceState(
      recordProperty(payload, 'serviceStatus') || payload,
    );
    return normalized
      ? { state: normalized, failure: null }
      : failedServiceMaintenanceFetch('invalid');
  } catch {
    return failedServiceMaintenanceFetch('error');
  }
}

export async function readServiceMaintenanceHistory(
  env: ServiceMaintenanceEnvironment,
): Promise<ServiceMaintenanceHistoryResult> {
  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unavailable' };
  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) return { status: 'unavailable' };
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(`${SERVICE_CONTROL_ORIGIN}${SERVICE_CONTROL_HISTORY_PATH}`),
    );
    if (outcome.kind !== 'response' || !outcome.response.ok) return { status: 'unavailable' };
    const payload = outcome.payload;
    if (
      !isUnknownRecord(payload) ||
      !Array.isArray(payload.history) ||
      payload.history.length > SERVICE_CONTROL_HISTORY_LIMIT ||
      typeof payload.truncated !== 'boolean'
    ) {
      return { status: 'unavailable' };
    }
    const history: ServiceMaintenanceHistoryEntry[] = [];
    for (const entry of payload.history) {
      if (
        !isUnknownRecord(entry) ||
        typeof entry.enabled !== 'boolean' ||
        !isSafeInteger(entry.revision) ||
        entry.revision < 1 ||
        !isSafeInteger(entry.updatedAt) ||
        entry.updatedAt <= 0 ||
        !Number.isFinite(new Date(entry.updatedAt).getTime()) ||
        (history.length > 0 && entry.revision >= history[history.length - 1]!.revision)
      ) {
        return { status: 'unavailable' };
      }
      history.push({
        enabled: entry.enabled,
        revision: entry.revision,
        updatedAt: entry.updatedAt,
      });
    }
    if (payload.truncated !== (history.length !== (history[0]?.revision ?? 0))) {
      return { status: 'unavailable' };
    }
    return { status: 'ok', history, truncated: payload.truncated };
  } catch {
    return { status: 'unavailable' };
  }
}

function dropSharedServiceStatusRead(
  cache: ServiceStatusCache,
  refresh: Promise<ServiceMaintenanceState>,
): void {
  if (cache.refresh === refresh) {
    cache.refresh = null;
    cache.refreshVersion = -1;
  }
}

/**
 * The isolate's shared read of the current version, or null. A shared read
 * that outlived SERVICE_CONTROL_SHARED_READ_MAX_MS can no longer settle: its
 * deadline never ran because its owner could not keep it (a room object's
 * waitUntil keeps nothing alive, so a reset in flight strands its read). It is
 * dropped here, so the next reader starts a new read instead of waiting on it
 * or skipping its refresh.
 */
function liveSharedServiceStatusRead(
  cache: ServiceStatusCache,
  now: number,
): Promise<ServiceMaintenanceState> | null {
  const refresh = cache.refresh;
  if (refresh === null || cache.refreshVersion !== cache.version) return null;
  if (now - cache.refreshStartedAt <= SERVICE_CONTROL_SHARED_READ_MAX_MS) return refresh;
  dropSharedServiceStatusRead(cache, refresh);
  return null;
}

/** A rejected shared read is dropped, so that no later reader is handed it. */
async function joinSharedServiceStatusRead(
  cache: ServiceStatusCache,
  refresh: Promise<ServiceMaintenanceState>,
): Promise<ServiceMaintenanceState> {
  try {
    return await refresh;
  } catch (error) {
    dropSharedServiceStatusRead(cache, refresh);
    throw error;
  }
}

/** The fresh answer, the live shared read to join, or a read this call starts. */
function serviceStatusRead(
  binding: ServiceControlBinding,
  cache: ServiceStatusCache,
  options: ServiceMaintenanceReadOptions,
): {
  read: ServiceMaintenanceState | Promise<ServiceMaintenanceState>;
  shared: Promise<ServiceMaintenanceState> | null;
} {
  const now = Date.now();
  // A local mutation may be enabling maintenance. Until its bounded outcome
  // is known, an older status response must not reopen the request gate.
  if (cache.activeMutationGeneration !== null) {
    return { read: cache.value || unavailableServiceMaintenanceState(), shared: null };
  }
  if (options.fresh !== true && cache.value && cache.expiresAt > now) {
    return { read: cache.value, shared: null };
  }
  const shared = liveSharedServiceStatusRead(cache, now);
  if (shared !== null) return { read: shared, shared };
  return { read: startServiceStatusRead(binding, cache, options), shared: null };
}

export async function readServiceMaintenance(
  env: ServiceMaintenanceEnvironment,
  options: ServiceMaintenanceReadOptions = {},
): Promise<ServiceMaintenanceState> {
  const binding = serviceControlBinding(env);
  // Unit tests, local development, and bootstrap deployments may intentionally
  // omit the binding. Every production Worker config binds the control object.
  if (!binding) return inactiveServiceMaintenanceState();

  const cache = serviceStatusCache(binding);
  const first = serviceStatusRead(binding, cache, options);
  if (first.shared === null) return first.read;
  try {
    return await joinSharedServiceStatusRead(cache, first.shared);
  } catch {
    // workerd rejects a shared read whose owner ended before it settled, such
    // as a room object reset while its read was in flight. Read once more for
    // this caller instead of throwing; a second rejection reaches the caller.
    const second = serviceStatusRead(binding, cache, options);
    return second.shared === null ? second.read : joinSharedServiceStatusRead(cache, second.shared);
  }
}

/** Why this isolate's newest settled maintenance read failed, or null. */
export function lastServiceMaintenanceReadFailure(
  env: ServiceMaintenanceEnvironment,
): ServiceMaintenanceReadFailure | null {
  const binding = serviceControlBinding(env);
  return binding ? (serviceStatusCacheByBinding.get(binding)?.lastReadFailure ?? null) : null;
}

function startServiceStatusRead(
  binding: ServiceControlBinding,
  cache: ServiceStatusCache,
  options: ServiceMaintenanceReadOptions,
): Promise<ServiceMaintenanceState> {
  const version = cache.version;
  const readSequence = ++cache.readSequence;
  const readStartedAt = Date.now();
  const refresh = fetchServiceMaintenanceState(binding)
    .then(({ state: value, failure }) => {
      const advanced = rememberCanonicalServiceStatus(cache, value);
      // A maintenance mutation is authoritative over any read that began on
      // the previous generation. Returning that old value could reopen the
      // gate after maintenance was enabled.
      if (cache.version !== version) {
        if (
          advanced &&
          cache.activeMutationGeneration === null &&
          cache.value?.controlUnavailable !== true
        ) {
          cache.value = cache.canonicalValue;
          cache.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
        }
        return cache.value || unavailableServiceMaintenanceState();
      }
      if (readSequence < cache.settledReadSequence) {
        // Unowned reads may finish out of order. Keep a newer outcome and
        // its expiry; an older failure must not close a recovered gate.
        // Still remember authoritative revision advances, without opening
        // an unavailable/uncertain gate from a superseded read.
        if (
          advanced &&
          cache.value?.controlUnavailable !== true &&
          cache.uncertainMutations.size === 0
        )
          cache.value = cache.canonicalValue;
        return cache.value && cache.expiresAt > Date.now()
          ? cache.value
          : unavailableServiceMaintenanceState();
      }
      cache.settledReadSequence = readSequence;
      cache.lastReadFailure = failure;
      const canonical = value.controlUnavailable === true ? null : cache.canonicalValue || value;
      if (canonical) {
        for (const [generation, mutation] of cache.uncertainMutations) {
          if (serviceStatusReconcilesMutation(canonical, mutation, readStartedAt)) {
            cache.uncertainMutations.delete(generation);
          }
        }
      }
      cache.value =
        value.controlUnavailable === true
          ? value
          : cache.uncertainMutations.size > 0
            ? unavailableServiceMaintenanceState()
            : canonical || value;
      cache.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
      return cache.value;
    })
    .finally(() => {
      dropSharedServiceStatusRead(cache, refresh);
    });
  if (options.context) {
    options.context.waitUntil(refresh);
    cache.refresh = refresh;
    cache.refreshVersion = version;
    cache.refreshStartedAt = readStartedAt;
  }
  return refresh;
}

/**
 * Returns only an already-observed canonical maintenance state. Public request
 * paths use this snapshot so a stalled cross-Worker control read can never
 * stall the user response that triggered its refresh.
 */
export function readCachedServiceMaintenance(
  env: ServiceMaintenanceEnvironment,
): CachedServiceMaintenanceRead {
  const binding = serviceControlBinding(env);
  if (!binding) {
    return { state: inactiveServiceMaintenanceState(), refreshNeeded: false };
  }

  const cache = serviceStatusCache(binding);
  if (cache.activeMutationGeneration !== null) {
    return {
      state: cache.value || unavailableServiceMaintenanceState(),
      refreshNeeded: false,
    };
  }
  const now = Date.now();
  const refreshNeeded = cache.expiresAt <= now && liveSharedServiceStatusRead(cache, now) === null;
  if (cache.uncertainMutations.size > 0) {
    return {
      state: cache.value || unavailableServiceMaintenanceState(),
      refreshNeeded,
    };
  }
  const state = cache.canonicalValue;
  return { state, refreshNeeded };
}

function lastKnownServiceMaintenance(
  cache: ServiceStatusCache,
): FailStaticServiceMaintenanceRead | null {
  // A local mutation may be enabling maintenance. Until a read settles its
  // outcome the gate stays closed, as it does for every other reader.
  if (cache.activeMutationGeneration !== null || cache.uncertainMutations.size > 0) {
    return { state: unavailableServiceMaintenanceState(), basis: 'unavailable', failure: 'fenced' };
  }
  const state = cache.canonicalValue;
  if (!state) return null;
  // Without a fence the cached value is the newest settled read's outcome.
  return cache.value?.controlUnavailable === true
    ? { state, basis: 'stale', failure: cache.lastReadFailure ?? 'error' }
    : { state, basis: 'known', failure: null };
}

function refreshServiceMaintenanceInBackground(
  env: ServiceMaintenanceEnvironment,
  cache: ServiceStatusCache,
  context: ServiceMaintenanceReadOptions['context'],
): void {
  const now = Date.now();
  if (
    cache.activeMutationGeneration !== null ||
    cache.expiresAt > now ||
    liveSharedServiceStatusRead(cache, now) !== null
  ) {
    return;
  }
  // Never awaited. With an owner the read is shared and outlives the request
  // that started it; the next request reads its outcome from the cache.
  void readServiceMaintenance(env, { context }).catch(() => undefined);
}

/**
 * The maintenance gate of in-session PRO traffic (heartbeats, entries, tickets,
 * realtime frames, socket upgrades and room broadcasts). An isolate that knows
 * a canonical state answers from it at once and refreshes it in the
 * background, so a slow or failing control read never refuses or delays a
 * request; a refresh that sees maintenance closes the gate for the requests
 * after it. It refuses only on a known state of maintenance, while a local
 * mutation is fenced, or in an isolate with no known state whose bounded first
 * read fails. Pass a `context` (a request's `ctx`, or a Durable Object's
 * `waitUntil`) so that concurrent refreshes of an isolate share one read.
 */
export async function readFailStaticServiceMaintenance(
  env: ServiceMaintenanceEnvironment,
  options: Pick<ServiceMaintenanceReadOptions, 'context'> = {},
): Promise<FailStaticServiceMaintenanceRead> {
  const binding = serviceControlBinding(env);
  if (!binding) return { state: inactiveServiceMaintenanceState(), basis: 'known', failure: null };
  const cache = serviceStatusCache(binding);
  const known = lastKnownServiceMaintenance(cache);
  if (known) {
    refreshServiceMaintenanceInBackground(env, cache, options.context);
    return known;
  }
  // No state in this isolate yet: only its first read, bounded by the control
  // deadline, can open the gate. The read rejects only when its owner could
  // not keep it; a rejected shared read is already dropped, so the next
  // request reads again.
  let failure: ServiceMaintenanceGateFailure | null = null;
  try {
    await readServiceMaintenance(env, { context: options.context });
  } catch {
    failure = 'cancelled';
  }
  return (
    lastKnownServiceMaintenance(cache) ?? {
      state: unavailableServiceMaintenanceState(),
      basis: 'unavailable',
      failure: failure ?? cache.lastReadFailure ?? 'error',
    }
  );
}

export async function gateFailStaticServiceMaintenance(
  request: Request,
  env: ServiceMaintenanceEnvironment,
  options: Pick<ServiceMaintenanceReadOptions, 'context'> & ServiceMaintenanceResponseOptions = {},
): Promise<Response | null> {
  const { state } = await readFailStaticServiceMaintenance(env, options);
  return state.enabled ? serviceMaintenanceResponse(request, state, options) : null;
}

/**
 * The newest settled answer of this isolate's view, without waiting for a read
 * or starting one: an expired answer still counts and a refresh in flight is
 * not waited for. An isolate that has not read yet, a failed read and a fenced
 * mutation all give the unavailable state, so the caller stays closed. Work in
 * a serialized queue re-checks with this after a blocking read outside the
 * queue admitted it, so a slow control read never holds the queue.
 */
export function readSettledServiceMaintenance(
  env: ServiceMaintenanceEnvironment,
): ServiceMaintenanceState {
  const binding = serviceControlBinding(env);
  if (!binding) return inactiveServiceMaintenanceState();
  const cache = serviceStatusCacheByBinding.get(binding);
  const fenced =
    cache !== undefined &&
    (cache.activeMutationGeneration !== null || cache.uncertainMutations.size > 0);
  return (!fenced && cache?.value) || unavailableServiceMaintenanceState();
}

/**
 * When the last maintenance ended, from the newest state this isolate knows;
 * null before the first one or without a state. One that is still on has not
 * ended before now. The time is the stored one, so every object counts from the
 * same moment.
 */
export function serviceMaintenanceEndedAtMs(env: ServiceMaintenanceEnvironment): number | null {
  const binding = serviceControlBinding(env);
  const state = binding ? serviceStatusCacheByBinding.get(binding)?.canonicalValue : null;
  if (!state) return null;
  return state.enabled ? Date.now() : state.updatedAt;
}

function updateCachedServiceStatus(
  binding: ServiceControlBinding,
  state: ServiceMaintenanceState,
  mutationGeneration: number,
): void {
  const cache = serviceStatusCache(binding);
  rememberCanonicalServiceStatus(cache, state);
  if (state.controlUnavailable !== true) {
    cache.uncertainMutations.delete(mutationGeneration);
  }
  // Responses can complete out of order even though the DO committed them in
  // order. A superseded local call cannot replace a newer local outcome, but
  // it can carry a still-newer canonical revision committed elsewhere.
  if (cache.activeMutationGeneration !== mutationGeneration) {
    if (
      cache.activeMutationGeneration === null &&
      cache.uncertainMutations.size === 0 &&
      cache.canonicalValue
    ) {
      cache.version += 1;
      cache.value = cache.canonicalValue;
      cache.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
    }
    return;
  }
  cache.activeMutationGeneration = null;
  cache.version += 1;
  cache.value =
    state.controlUnavailable === true || cache.uncertainMutations.size > 0
      ? unavailableServiceMaintenanceState()
      : cache.canonicalValue || state;
  cache.expiresAt = Date.now() + SERVICE_CONTROL_CACHE_TTL_MS;
}

export async function updateServiceMaintenance(
  env: ServiceMaintenanceEnvironment,
  input: ServiceMaintenanceUpdateInput,
): Promise<ServiceMaintenanceUpdateResult> {
  const binding = serviceControlBinding(env);
  if (!binding) {
    return { status: 'unavailable', state: inactiveServiceMaintenanceState() };
  }
  const mutationGeneration = beginServiceStatusMutation(binding, input);

  try {
    const stub = serviceControlStub(binding);
    if (!isServiceControlStub(stub)) {
      const state = unavailableServiceMaintenanceState();
      updateCachedServiceStatus(binding, state, mutationGeneration);
      return { status: 'unavailable', state };
    }
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(`${SERVICE_CONTROL_ORIGIN}${SERVICE_CONTROL_STATE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: input?.enabled,
          expectedRevision: input?.expectedRevision,
          requestId: input?.requestId,
        }),
      }),
    );
    if (outcome.kind !== 'response') {
      const state = unavailableServiceMaintenanceState();
      updateCachedServiceStatus(binding, state, mutationGeneration);
      return { status: 'unavailable', state };
    }
    const { response, payload } = outcome;
    const state = normalizeServiceMaintenanceState(
      recordProperty(payload, 'serviceStatus') || recordProperty(payload, 'state'),
    );
    if (response.ok && state) {
      updateCachedServiceStatus(binding, state, mutationGeneration);
      return { status: 'ok', state };
    }
    if (response.status === 409 && state) {
      updateCachedServiceStatus(binding, state, mutationGeneration);
      return { status: 'conflict', state };
    }
    const unavailable = unavailableServiceMaintenanceState();
    updateCachedServiceStatus(binding, unavailable, mutationGeneration);
    return { status: 'unavailable', state: unavailable };
  } catch {
    const state = unavailableServiceMaintenanceState();
    updateCachedServiceStatus(binding, state, mutationGeneration);
    return { status: 'unavailable', state };
  }
}

async function callAdminAnnouncementControl(
  env: ServiceMaintenanceEnvironment,
  path: string,
  init: RequestInit,
  objectName: string = ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME,
): Promise<AdminAnnouncementControlResult> {
  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unbound', payload: null };
  try {
    const stub = namedServiceControlStub(binding, objectName);
    if (!isServiceControlStub(stub)) {
      return { status: 'unavailable', payload: null };
    }
    const outcome = await fetchServiceControlResponse(
      stub,
      new Request(`${SERVICE_CONTROL_ORIGIN}${path}`, init),
    );
    if (outcome.kind !== 'response') {
      return { status: 'unavailable', payload: null, failure: outcome.reason };
    }
    const { response, payload } = outcome;
    const canonicalRevision = canonicalAdminAnnouncementRevision(payload);
    if (response.ok && canonicalRevision !== null) return { status: 'ok', payload };
    if (response.status === 409 && canonicalRevision !== null) {
      return { status: 'conflict', payload };
    }
    if (response.status === 409) return { status: 'unavailable', payload };
    if (response.status >= 400 && response.status < 500) {
      return { status: 'rejected', payload, responseStatus: response.status };
    }
    return { status: 'unavailable', payload };
  } catch {
    return { status: 'unavailable', payload: null };
  }
}

async function readAdminAnnouncementStore(
  env: ServiceMaintenanceEnvironment,
  objectName: string,
): Promise<AdminAnnouncementControlResult> {
  return callAdminAnnouncementControl(
    env,
    ADMIN_ANNOUNCEMENT_STATUS_PATH,
    { method: 'GET' },
    objectName,
  );
}

async function readSeparatedAdminAnnouncementControl(env: ServiceMaintenanceEnvironment): Promise<{
  result: AdminAnnouncementControlResult;
  sourcePriority: AdminAnnouncementSourcePriority;
}> {
  const separated = await readAdminAnnouncementStore(env, ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME);
  const separatedRevision = canonicalAdminAnnouncementRevision(separated.payload);
  const separatedSourcePriority =
    separatedRevision !== null && separatedRevision > 0
      ? ADMIN_ANNOUNCEMENT_SOURCE_POSITIVE_SEPARATED
      : ADMIN_ANNOUNCEMENT_SOURCE_EMPTY_SEPARATED;
  if (separated.status !== 'ok') {
    return { result: separated, sourcePriority: separatedSourcePriority };
  }
  if (separatedRevision !== 0) {
    return { result: separated, sourcePriority: separatedSourcePriority };
  }

  // Before the first mutation on the separated object, preserve the current
  // announcement that older releases stored beside maintenance. Once the new
  // object has any canonical revision it is permanently authoritative and no
  // longer depends on the legacy control object.
  const legacy = await readAdminAnnouncementStore(env, SERVICE_CONTROL_OBJECT_NAME);
  if (legacy.status !== 'ok') {
    return { result: legacy, sourcePriority: ADMIN_ANNOUNCEMENT_SOURCE_LEGACY };
  }
  const legacyRevision = canonicalAdminAnnouncementRevision(legacy.payload);
  return legacyRevision !== null && legacyRevision > 0
    ? { result: legacy, sourcePriority: ADMIN_ANNOUNCEMENT_SOURCE_LEGACY }
    : { result: separated, sourcePriority: ADMIN_ANNOUNCEMENT_SOURCE_EMPTY_SEPARATED };
}

async function prepareSeparatedAdminAnnouncementMutation(
  env: ServiceMaintenanceEnvironment,
  input: AdminAnnouncementUpdateInput,
  knownCanonical: { payload: unknown; sourcePriority: number } | null,
): Promise<PreparedAdminAnnouncementMutation> {
  if (
    knownCanonical &&
    knownCanonical.sourcePriority === ADMIN_ANNOUNCEMENT_SOURCE_POSITIVE_SEPARATED &&
    input?.expectedRevision === canonicalAdminAnnouncementRevision(knownCanonical.payload)
  ) {
    return {
      expectedRevision: input.expectedRevision,
      baseHistory: input?.baseHistory,
      migrating: false,
    };
  }
  const separated = await readAdminAnnouncementStore(env, ADMIN_ANNOUNCEMENT_CONTROL_OBJECT_NAME);
  const separatedRevision = canonicalAdminAnnouncementRevision(separated.payload);
  if (separated.status !== 'ok') {
    return {
      result: separated,
      sourcePriority:
        separatedRevision !== null && separatedRevision > 0
          ? ADMIN_ANNOUNCEMENT_SOURCE_POSITIVE_SEPARATED
          : ADMIN_ANNOUNCEMENT_SOURCE_EMPTY_SEPARATED,
    };
  }
  if (separatedRevision !== null && separatedRevision > 0) {
    return {
      expectedRevision: input?.expectedRevision,
      baseHistory: input?.baseHistory,
      migrating: false,
    };
  }

  const legacy = await readAdminAnnouncementStore(env, SERVICE_CONTROL_OBJECT_NAME);
  if (legacy.status !== 'ok') {
    return { result: legacy, sourcePriority: ADMIN_ANNOUNCEMENT_SOURCE_LEGACY };
  }
  const legacyState = canonicalAdminAnnouncementState(legacy.payload);
  const legacyRevision = legacyState?.revision ?? null;
  if (legacyState && legacyRevision !== null && legacyRevision > 0) {
    if (input?.expectedRevision !== legacyRevision) {
      return {
        result: { status: 'conflict', payload: legacy.payload },
        sourcePriority: ADMIN_ANNOUNCEMENT_SOURCE_LEGACY,
      };
    }
    return {
      expectedRevision: legacyRevision,
      baseHistory: legacyState.rawHistory,
      migrating: true,
    };
  }
  return {
    expectedRevision: input?.expectedRevision,
    baseHistory: input?.baseHistory,
    migrating: false,
  };
}

function adminAnnouncementCache(binding: ServiceControlBinding): AdminAnnouncementCache {
  let cache = adminAnnouncementCacheByBinding.get(binding);
  if (!cache) {
    cache = {
      value: null,
      expiresAt: 0,
      refresh: null,
      refreshVersion: -1,
      readSequence: 0,
      settledReadSequence: 0,
      version: 0,
      mutationGeneration: 0,
      activeMutationGeneration: null,
      activeMutationStartedAt: 0,
      canonicalRevision: -1,
      canonicalSourcePriority: -1,
      canonicalValue: null,
    };
    adminAnnouncementCacheByBinding.set(binding, cache);
  }
  if (
    cache.activeMutationGeneration !== null &&
    Date.now() - cache.activeMutationStartedAt > SERVICE_CONTROL_MUTATION_MAX_MS
  ) {
    // The change lost the request that ran it: the next read decides again.
    cache.activeMutationGeneration = null;
    cache.version += 1;
  }
  return cache;
}

function canonicalAdminAnnouncementRecord(
  value: unknown,
  { allowEmpty = false, history = false }: { allowEmpty?: boolean; history?: boolean } = {},
): CanonicalAdminAnnouncementRecord | null {
  if (!isUnknownRecord(value)) return null;
  if (
    typeof value.id !== 'string' ||
    typeof value.message !== 'string' ||
    typeof value.enabled !== 'boolean' ||
    typeof value.updatedAt !== 'string' ||
    value.message !== value.message.trim() ||
    value.message.length > 280
  ) {
    return null;
  }
  const id = value.id;
  if (!id) {
    if (
      !allowEmpty ||
      value.message ||
      value.enabled ||
      value.expiresAt !== null ||
      value.updatedAt
    ) {
      return null;
    }
  } else {
    const updatedAtMs = new Date(value.updatedAt).getTime();
    if (
      !ADMIN_ANNOUNCEMENT_ID_RE.test(id) ||
      Number.isNaN(updatedAtMs) ||
      new Date(updatedAtMs).toISOString() !== value.updatedAt
    ) {
      return null;
    }
  }
  if (value.enabled && !value.message) return null;
  if (value.expiresAt !== null) {
    if (typeof value.expiresAt !== 'string') return null;
    const expiresAtMs = new Date(value.expiresAt).getTime();
    if (Number.isNaN(expiresAtMs) || new Date(expiresAtMs).toISOString() !== value.expiresAt) {
      return null;
    }
  }
  const record = {
    id,
    message: value.message,
    enabled: value.enabled,
    expiresAt: value.expiresAt,
    updatedAt: value.updatedAt,
  };
  if (!history) return record;
  const action =
    record.enabled && record.message ? 'published' : record.message ? 'disabled' : 'cleared';
  return value.action === action ? { ...record, action } : null;
}

function canonicalAdminAnnouncementState(payload: unknown): CanonicalAdminAnnouncementState | null {
  const state = recordProperty(payload, 'announcementState');
  if (
    !isUnknownRecord(state) ||
    !isSafeInteger(state.revision) ||
    state.revision < 0 ||
    !Array.isArray(state.history) ||
    state.history.length > ADMIN_ANNOUNCEMENT_HISTORY_LIMIT
  ) {
    return null;
  }
  const announcement = canonicalAdminAnnouncementRecord(state.announcement, { allowEmpty: true });
  const history = state.history.map((entry) =>
    canonicalAdminAnnouncementRecord(entry, { history: true }),
  );
  if (
    !announcement ||
    !history.every((entry): entry is CanonicalAdminAnnouncementRecord => entry !== null)
  ) {
    return null;
  }
  if (state.revision === 0) {
    return !announcement.id && history.length === 0
      ? { revision: 0, announcement, history, rawHistory: state.history }
      : null;
  }
  const head = history[0];
  if (
    !announcement.id ||
    !head ||
    head.id !== announcement.id ||
    head.message !== announcement.message ||
    head.enabled !== announcement.enabled ||
    head.expiresAt !== announcement.expiresAt ||
    head.updatedAt !== announcement.updatedAt ||
    head.action !==
      (announcement.enabled && announcement.message
        ? 'published'
        : announcement.message
          ? 'disabled'
          : 'cleared')
  ) {
    return null;
  }
  return { revision: state.revision, announcement, history, rawHistory: state.history };
}

function canonicalAdminAnnouncementRevision(payload: unknown): number | null {
  return canonicalAdminAnnouncementState(payload)?.revision ?? null;
}

function rememberCanonicalAdminAnnouncement(
  cache: AdminAnnouncementCache,
  result: AdminAnnouncementControlResult,
  sourcePriority: number = ADMIN_ANNOUNCEMENT_SOURCE_LEGACY,
): boolean {
  if (result?.status !== 'ok' && result?.status !== 'conflict') return false;
  const revision = canonicalAdminAnnouncementRevision(result?.payload);
  if (
    !isSafeInteger(revision) ||
    revision < 0 ||
    sourcePriority < cache.canonicalSourcePriority ||
    (sourcePriority === cache.canonicalSourcePriority && revision <= cache.canonicalRevision)
  ) {
    return false;
  }
  cache.canonicalRevision = revision;
  cache.canonicalSourcePriority = sourcePriority;
  cache.canonicalValue = { status: 'ok', payload: result.payload };
  return true;
}

export async function readAdminAnnouncementControl(
  env: ServiceMaintenanceEnvironment,
  options: ServiceMaintenanceReadOptions = {},
): Promise<AdminAnnouncementControlResult> {
  const binding = serviceControlBinding(env);
  if (!binding) return { status: 'unbound', payload: null };
  const cache = adminAnnouncementCache(binding);
  if (cache.activeMutationGeneration !== null) {
    return cache.value || { status: 'unavailable', payload: null };
  }
  const now = Date.now();
  if (options.fresh !== true && cache.value && cache.expiresAt > now) return cache.value;
  if (!cache.refresh || cache.refreshVersion !== cache.version) {
    const version = cache.version;
    const readSequence = ++cache.readSequence;
    const refresh = readSeparatedAdminAnnouncementControl(env)
      .then(({ result, sourcePriority }): AdminAnnouncementControlResult => {
        const advanced = rememberCanonicalAdminAnnouncement(cache, result, sourcePriority);
        if (cache.version !== version) {
          if (advanced && cache.activeMutationGeneration === null && cache.value?.status === 'ok') {
            cache.value = cache.canonicalValue;
            cache.expiresAt = Date.now() + ADMIN_ANNOUNCEMENT_CACHE_TTL_MS;
          }
          return cache.value || { status: 'unavailable', payload: null };
        }
        if (readSequence < cache.settledReadSequence) {
          if (advanced && cache.value?.status === 'ok') cache.value = cache.canonicalValue;
          return cache.value && cache.expiresAt > Date.now()
            ? cache.value
            : { status: 'unavailable', payload: null };
        }
        cache.settledReadSequence = readSequence;
        cache.value = result.status === 'ok' ? cache.canonicalValue || result : result;
        cache.expiresAt =
          Date.now() +
          (result.status === 'ok'
            ? ADMIN_ANNOUNCEMENT_CACHE_TTL_MS
            : ADMIN_ANNOUNCEMENT_FAILURE_CACHE_TTL_MS);
        return cache.value;
      })
      .finally(() => {
        // A mutation can advance the cache generation and start a replacement
        // read before this older request settles. Only clear the refresh that
        // this promise installed.
        if (cache.refresh === refresh) {
          cache.refresh = null;
          cache.refreshVersion = -1;
        }
      });
    if (options.context) {
      options.context.waitUntil(refresh);
      cache.refresh = refresh;
      cache.refreshVersion = version;
    }
    return refresh;
  }
  return cache.refresh;
}

export async function updateAdminAnnouncementControl(
  env: ServiceMaintenanceEnvironment,
  input: AdminAnnouncementUpdateInput,
): Promise<AdminAnnouncementControlResult> {
  const binding = serviceControlBinding(env);
  let mutationGeneration = null;
  let knownCanonical = null;
  if (binding) {
    const cache = adminAnnouncementCache(binding);
    if (cache.canonicalValue?.payload) {
      knownCanonical = {
        payload: cache.canonicalValue.payload,
        sourcePriority: cache.canonicalSourcePriority,
      };
    }
    mutationGeneration = cache.mutationGeneration + 1;
    cache.mutationGeneration = mutationGeneration;
    cache.activeMutationGeneration = mutationGeneration;
    cache.activeMutationStartedAt = Date.now();
    cache.version += 1;
    cache.value = null;
    cache.expiresAt = 0;
  }
  const prepared = await prepareSeparatedAdminAnnouncementMutation(env, input, knownCanonical);
  const result = prepared.result
    ? prepared.result
    : await callAdminAnnouncementControl(env, ADMIN_ANNOUNCEMENT_STATE_PATH, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(prepared.migrating ? { [ADMIN_ANNOUNCEMENT_MIGRATION_HEADER]: '1' } : {}),
        },
        body: JSON.stringify({
          message: input?.message,
          enabled: input?.enabled,
          expiresAt: input?.expiresAt,
          expectedRevision: prepared.expectedRevision,
          requestId: input?.requestId,
          baseHistory: prepared.baseHistory,
        }),
      });
  if (binding) {
    const cache = adminAnnouncementCache(binding);
    const advanced = rememberCanonicalAdminAnnouncement(
      cache,
      result,
      prepared.result
        ? (prepared.sourcePriority ?? ADMIN_ANNOUNCEMENT_SOURCE_EMPTY_SEPARATED)
        : (canonicalAdminAnnouncementRevision(result.payload) ?? 0) > 0
          ? ADMIN_ANNOUNCEMENT_SOURCE_POSITIVE_SEPARATED
          : ADMIN_ANNOUNCEMENT_SOURCE_EMPTY_SEPARATED,
    );
    if (cache.activeMutationGeneration !== mutationGeneration) {
      if (advanced && cache.activeMutationGeneration === null && cache.value?.status === 'ok') {
        cache.version += 1;
        cache.value = cache.canonicalValue;
        cache.expiresAt = Date.now() + ADMIN_ANNOUNCEMENT_CACHE_TTL_MS;
      }
      return result;
    }
    cache.activeMutationGeneration = null;
    cache.version += 1;
    if (
      (result.status === 'ok' || result.status === 'conflict') &&
      result.payload &&
      typeof result.payload === 'object'
    ) {
      cache.value = cache.canonicalValue || { status: 'ok', payload: result.payload };
      cache.expiresAt = Date.now() + ADMIN_ANNOUNCEMENT_CACHE_TTL_MS;
    } else {
      // A timeout can be outcome-unknown. Force the next read onto the new
      // generation instead of serving a positive cache from before the POST.
      cache.value = null;
      cache.expiresAt = 0;
    }
  }
  return result;
}

// The public status note (/status) is a third named object with the in-room
// announcement's wire contract and storage keys. It is addressed only by its
// own name: no fallback to the main object or KV, so the in-room announcement
// can never appear on the status page, and no migration header. It keeps no
// isolate cache either; the /api/status edge cache bounds the public reads.
export async function readStatusNoteControl(
  env: ServiceMaintenanceEnvironment,
): Promise<AdminAnnouncementControlResult> {
  return readAdminAnnouncementStore(env, STATUS_NOTE_CONTROL_OBJECT_NAME);
}

export async function updateStatusNoteControl(
  env: ServiceMaintenanceEnvironment,
  input: StatusNoteUpdateInput,
): Promise<AdminAnnouncementControlResult> {
  return callAdminAnnouncementControl(
    env,
    ADMIN_ANNOUNCEMENT_STATE_PATH,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: input?.message,
        enabled: input?.enabled,
        expiresAt: input?.expiresAt,
        expectedRevision: input?.expectedRevision,
        requestId: input?.requestId,
        baseHistory: [],
      }),
    },
    STATUS_NOTE_CONTROL_OBJECT_NAME,
  );
}

function normalizedLanguageTag(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
}

function matchedMaintenanceLanguage(
  request: Request,
  addressLanguage?: string,
): MaintenanceLanguage {
  if (addressLanguage && isMaintenanceLanguage(addressLanguage)) return addressLanguage;
  const weighted = String(request.headers.get('Accept-Language') || '')
    .split(',')
    .map((part, index) => {
      const [rawTag, ...parameters] = part.trim().split(';');
      const qualityParameter = parameters.find((value) => /^\s*q=/i.test(value));
      const quality = qualityParameter ? Number(qualityParameter.split('=')[1]) : 1;
      return { tag: normalizedLanguageTag(rawTag), quality, index };
    })
    .filter((item) => item.tag && Number.isFinite(item.quality) && item.quality > 0)
    .sort((left, right) => right.quality - left.quality || left.index - right.index);

  for (const { tag } of weighted) {
    if (tag === '*') return 'en';
    if (tag === 'pt' || tag.startsWith('pt-')) return 'pt-br';
    if (tag === 'in' || tag.startsWith('in-')) return 'id';
    if (tag === 'iw' || tag.startsWith('iw-')) return 'he';
    if (tag === 'no' || tag.startsWith('no-')) return 'nb';
    if (tag === 'tl' || tag.startsWith('tl-')) return 'fil';
    if (tag === 'zh-hant' || tag.startsWith('zh-hant-') || /^(zh-(tw|hk|mo))(?:-|$)/.test(tag)) {
      return 'zh-hant';
    }
    if (tag === 'zh-hans' || tag.startsWith('zh-hans-') || /^(zh-(cn|sg))(?:-|$)/.test(tag)) {
      return 'zh-hans';
    }
    const primary = tag.split('-')[0];
    if (primary === 'zh') return 'zh-hans';
    if (primary && isMaintenanceLanguage(primary)) return primary;
  }
  return 'en';
}

function maintenanceHeaders(
  contentType: string,
  language: MaintenanceLanguage,
): Record<string, string> {
  return {
    'Cache-Control': 'no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Cloudflare-CDN-Cache-Control': 'no-store',
    'Content-Language': language,
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Content-Type': contentType,
    'Cross-Origin-Opener-Policy': 'same-origin',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'Retry-After': String(SERVICE_MAINTENANCE_RETRY_AFTER_SECONDS),
    Vary: 'Accept-Language',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow',
  };
}

/**
 * One notice in the look of the app's own dialog, like the other lone windows
 * outside the app. The page may load nothing while the service is checked, so
 * it carries the rules of public/notice-window.css itself, with the theme and
 * contrast of the device; src/ui/__tests__/notice-window.test.ts holds the
 * copy. Without scripts or forms, a link to the same address tries again.
 */
function maintenanceHtml(language: MaintenanceLanguage): string {
  const description = localizedDescriptions[language];
  const metadataDescription = description
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const direction =
    language === 'ar' || language === 'fa' || language === 'he' || language === 'ur'
      ? 'rtl'
      : 'ltr';
  return `<!doctype html>
<html lang="${language}" dir="${direction}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title lang="en">MUSIXQUARE: Service check</title>
  <meta name="description" content="${metadataDescription}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="MUSIXQUARE">
  <meta property="og:title" content="MUSIXQUARE: Service check">
  <meta property="og:description" content="${metadataDescription}">
  <meta property="og:image" content="https://musixquare.com/og-maintenance.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Maintenance · MUSIXQUARE">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="MUSIXQUARE: Service check">
  <meta name="twitter:description" content="${metadataDescription}">
  <meta name="twitter:image" content="https://musixquare.com/og-maintenance.png">
  <meta name="twitter:image:alt" content="Maintenance · MUSIXQUARE">
  <style>
    :root {
      --bg: #121212; --surface-1: #1a1a1a; --text-main: #eeeeee; --text-sub: #a1a1aa;
      --primary: #3b82f6; --primary-filled: #3b82f6; --primary-filled-hover: #458bff;
      color-scheme: dark;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text-main);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #fafafb; --surface-1: #ffffff; --text-main: #303540; --text-sub: #585f66;
        --primary-filled-hover: #3178eb;
        color-scheme: light;
      }
    }
    @media (prefers-contrast: more) {
      :root {
        --bg: #000000; --surface-1: #0a0a0a; --text-main: #ffffff; --text-sub: #f2f2f2;
        --primary: #8ab4ff; --primary-filled: #0047a8; --primary-filled-hover: #0e50b2;
      }
    }
    @media (prefers-contrast: more) and (prefers-color-scheme: light) {
      :root {
        --bg: #f2f2f2; --surface-1: #ffffff; --text-main: #000000; --text-sub: #111111;
        --primary: #0047a8; --primary-filled-hover: #003f99;
      }
    }
    body {
      min-height: 100vh;
      min-height: 100dvh;
      margin: 0;
      padding: 24px;
      box-sizing: border-box;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      place-items: center;
      background: var(--bg);
    }
    .notice {
      --dialog-squircle-corner: 34px;
      width: 100%;
      max-width: 380px;
      border-radius: 32px;
      background: var(--surface-1);
      clip-path: polygon(
        0 var(--dialog-squircle-corner), 0.2px 29px, 0.8px 24.5px, 1.8px 20.5px, 3.1px 17px,
        4.9px 14px, 7px 10.8px, 9.5px 8.5px, 12.4px 6.4px, 15.6px 4.6px, 19.2px 3px, 23px 1.7px,
        26.8px 0.8px, 30.5px 0.2px, var(--dialog-squircle-corner) 0,
        calc(100% - var(--dialog-squircle-corner)) 0, calc(100% - 30.5px) 0.2px,
        calc(100% - 26.8px) 0.8px, calc(100% - 23px) 1.7px, calc(100% - 19.2px) 3px,
        calc(100% - 15.6px) 4.6px, calc(100% - 12.4px) 6.4px, calc(100% - 9.5px) 8.5px,
        calc(100% - 7px) 10.8px, calc(100% - 4.9px) 14px, calc(100% - 3.1px) 17px,
        calc(100% - 1.8px) 20.5px, calc(100% - 0.8px) 24.5px, calc(100% - 0.2px) 29px,
        100% var(--dialog-squircle-corner), 100% calc(100% - var(--dialog-squircle-corner)),
        calc(100% - 0.2px) calc(100% - 29px), calc(100% - 0.8px) calc(100% - 24.5px),
        calc(100% - 1.8px) calc(100% - 20.5px), calc(100% - 3.1px) calc(100% - 17px),
        calc(100% - 4.9px) calc(100% - 14px), calc(100% - 7px) calc(100% - 10.8px),
        calc(100% - 9.5px) calc(100% - 8.5px), calc(100% - 12.4px) calc(100% - 6.4px),
        calc(100% - 15.6px) calc(100% - 4.6px), calc(100% - 19.2px) calc(100% - 3px),
        calc(100% - 23px) calc(100% - 1.7px), calc(100% - 26.8px) calc(100% - 0.8px),
        calc(100% - 30.5px) calc(100% - 0.2px), calc(100% - var(--dialog-squircle-corner)) 100%,
        var(--dialog-squircle-corner) 100%, 30.5px calc(100% - 0.2px), 26.8px calc(100% - 0.8px),
        23px calc(100% - 1.7px), 19.2px calc(100% - 3px), 15.6px calc(100% - 4.6px),
        12.4px calc(100% - 6.4px), 9.5px calc(100% - 8.5px), 7px calc(100% - 10.8px),
        4.9px calc(100% - 14px), 3.1px calc(100% - 17px), 1.8px calc(100% - 20.5px),
        0.8px calc(100% - 24.5px), 0.2px calc(100% - 29px),
        0 calc(100% - var(--dialog-squircle-corner))
      );
    }
    .notice-title, .notice-message {
      margin: 0;
      overflow-wrap: anywhere;
      word-break: keep-all;
    }
    .notice-title { padding: 30px 32px 8px; font-size: 20px; font-weight: 700; line-height: 1.3; }
    .notice-message {
      padding: 8px 32px 24px;
      color: var(--text-sub);
      font-size: 15px;
      font-weight: 400;
      line-height: 1.58;
      white-space: pre-line;
    }
    :root:lang(ja) .notice-title, :root:lang(ja) .notice-message,
    :root:lang(zh) .notice-title, :root:lang(zh) .notice-message {
      word-break: normal;
      line-break: strict;
    }
    :root:lang(ja) .notice-title, :root:lang(ja) .notice-message {
      word-break: auto-phrase;
      text-wrap: pretty;
    }
    .notice-actions { display: flex; margin: 0; padding: 0 32px 30px; }
    .notice-action {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 56px;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 28px;
      border: 0;
      border-radius: 999px;
      background: var(--primary-filled);
      color: #fff;
      font: inherit;
      font-size: 15px;
      font-weight: 600;
      line-height: 1.25;
      text-align: center;
      text-decoration: none;
      overflow-wrap: anywhere;
      word-break: keep-all;
      cursor: pointer;
      transition: background-color 0.18s ease, transform 0.2s;
      -webkit-tap-highlight-color: transparent;
    }
    .notice-action:active { background: var(--primary-filled-hover); transform: scale(0.98); }
    .notice-action:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }
    @media (max-width: 360px) { .notice-action { padding: 0 24px; } }
    @media (max-height: 480px) {
      .notice-title { padding-top: 22px; }
      .notice-message { padding-bottom: 16px; }
      .notice-actions { padding-bottom: 22px; }
      .notice-action { min-height: 48px; }
    }
    @media (prefers-reduced-motion: reduce) { .notice-action { transition: none; } }
    @media (forced-colors: active) {
      .notice { border: 1px solid CanvasText; clip-path: none; }
      .notice-action { border: 1px solid ButtonText; }
    }
  </style>
</head>
<body>
  <main class="notice">
    <h1 class="notice-title">${localizedTitles[language]}</h1>
    <p class="notice-message">${description}</p>
    <div class="notice-actions">
      <a class="notice-action" href="">${localizedRetryLabels[language]}</a>
    </div>
  </main>
</body>
</html>`;
}

export function serviceMaintenancePreviewResponse(request: Request): Response {
  const language = matchedMaintenanceLanguage(request);
  const headers = maintenanceHeaders('text/html; charset=utf-8', language);
  delete headers['Retry-After'];
  headers['X-MXQR-Maintenance-Preview'] = '1';
  return new Response(request.method === 'HEAD' ? null : maintenanceHtml(language), {
    status: 200,
    headers,
  });
}

export function serviceMaintenanceResponse(
  request: Request,
  state: Partial<ServiceMaintenanceState> = {},
  options: ServiceMaintenanceResponseOptions = {},
): Response {
  const language = matchedMaintenanceLanguage(request, options.language);
  const format = options.format || 'auto';
  const acceptsHtml = String(request.headers.get('Accept') || '')
    .toLowerCase()
    .includes('text/html');
  const useHtml = format === 'html' || (format === 'auto' && acceptsHtml);
  if (useHtml) {
    return new Response(request.method === 'HEAD' ? null : maintenanceHtml(language), {
      status: 503,
      headers: maintenanceHeaders('text/html; charset=utf-8', language),
    });
  }

  const error = state.controlUnavailable
    ? 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE'
    : 'SERVICE_MAINTENANCE';
  const body = JSON.stringify({
    error,
    maintenance: true,
    revision: Number.isSafeInteger(state.revision) ? state.revision : 0,
    activatedAt: Number.isSafeInteger(state.activatedAt) ? state.activatedAt : null,
    settlesAt: Number.isSafeInteger(state.settlesAt) ? state.settlesAt : null,
  });
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 503,
    headers: maintenanceHeaders('application/json; charset=utf-8', language),
  });
}

export async function gateServiceMaintenance(
  request: Request,
  env: ServiceMaintenanceEnvironment,
  options: ServiceMaintenanceGateOptions = {},
): Promise<Response | null> {
  const state = await readServiceMaintenance(env, options);
  return state.enabled ? serviceMaintenanceResponse(request, state, options) : null;
}

export function clearServiceMaintenanceCacheForTests() {
  serviceStatusCacheByBinding = new WeakMap<ServiceControlBinding, ServiceStatusCache>();
  adminAnnouncementCacheByBinding = new WeakMap<ServiceControlBinding, AdminAnnouncementCache>();
  appBuildFloorCacheByBinding = new WeakMap<ServiceControlBinding, AppBuildFloorCache>();
}
