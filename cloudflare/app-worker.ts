// MUSIXQUARE-authored file: AGPLv3 section 7 terms are in ADDITIONAL_TERMS.md; trademark use is addressed separately in TRADEMARKS.md.
// Resource owner: RO-09, RO-25 (owner-transfer saga row and Developer API
// authority fence row; see docs/design/resource-ownership-registry.md).
import { PRO_CLAIM_MARKER } from './pro-room-crypto.ts';
import {
  DEVELOPER_KEY_DIGEST_VERSION,
  developerKeyDigestInput,
} from './developer-api-credential.ts';
import { CAPABILITY_PROOF_PREFIX } from './app-capability-contract.ts';
import { STANDARD_SIGNALING_BRIDGE_PREFIX } from './signaling-transport.ts';
import {
  roomServiceRoutes,
  bridgePaths,
  STANDARD_HTTP_BRIDGE_HEADER_VALUE,
  STANDARD_HTTP_BRIDGE_OBJECT_PREFIX,
} from './room-service-routes.ts';
import {
  PRO_ROOM_FACADE_PREFIX,
  PRO_ENTRY_POLICY_HEADERS,
  proRoomPath,
  matchProRoomFacade,
} from './pro-room-session-contract.ts';
import { handleProBotRequest } from './pro-bot.ts';
import {
  d1ErrorClass,
  googleApiErrorReason,
  logErrorClass,
  warnOncePerMinute,
} from './worker-log.ts';
import { reportProRoomFrontDiagnostic } from './pro-room-diagnostics.ts';
import { PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS } from './pro-room-media-timing.ts';
import { parseAnnouncementExpiry } from './announcement-expiry.ts';
import {
  handleProYouTubeDurationRequest,
  PRO_YOUTUBE_DURATION_PATH,
} from './pro-youtube-duration.ts';
import {
  handleTranslationCommunityRequest,
  handleAdminTranslationCommunityRequest,
} from './translation-community.ts';
import {
  accountSignInProblemPage,
  cleanupDeletedAccountSessions,
  cleanupPendingAccountDeletions,
  cleanupExpiredAccountSessions,
  handleAccountAuthRequest,
  isAccountAuthConfigured,
  isAccountSignInPagePath,
  recordAccountProRoomLink,
  retireAccountProRoomLinkForAccount,
  retireAccountProRoomLinkBatch,
  retireAccountProRoomLinks,
  resolveAccountSession,
} from './account-auth.ts';
import {
  ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
  ACCOUNT_ASSERTION_HEADER,
  createAccountAssertion,
} from './account-assertion.ts';
import {
  INITIAL_PRO_ROOM_GENERATION,
  MAX_PRO_ROOM_GENERATION,
  isProRoomGeneration,
  proRoomGenerationHeaderValue,
  proRoomObjectName,
} from './pro-room-generation.ts';
import {
  issueProRoomOwnerTransferRevocationReceipt,
  PRO_ROOM_ACTIVATION_CLAIM_MAX_LIFETIME_MS,
} from './pro-room-claims.ts';
import { isValidPeerId } from './signaling-protocol.ts';
import { clientAddressPrefix } from './standard-room-pin-membership.ts';
import {
  consumeAbuseRateLimit,
  consumeAbuseRateLimitPair,
  readAdminAnnouncementControl,
  readAppBuildFloor,
  readAppBuildFloorHistory,
  readCachedServiceMaintenance,
  readServiceMaintenance,
  readServiceMaintenanceHistory,
  lastServiceMaintenanceReadFailure,
  readStatusNoteControl,
  reportLiveAppBuild,
  serviceMaintenancePreviewResponse,
  serviceMaintenanceResponse,
  ServiceMaintenanceState,
  updateAdminAnnouncementControl,
  updateAppBuildFloor,
  updateServiceMaintenance,
  updateStatusNoteControl,
  type AdminAnnouncementControlResult,
  type AppBuildFloorRead,
  type AppBuildFloorUpdateResult,
} from './service-maintenance.ts';
import {
  APP_BUILD_FLOOR_CLIENT_PATH,
  APP_BUILD_FLOOR_EDGE_CACHE_TTL_S,
  APP_BUILD_FLOOR_OPS_AUDIENCE,
  APP_BUILD_FLOOR_OPS_PATH,
  APP_BUILD_FLOOR_PUBLIC_STATUS_PATH,
  APP_BUILD_HEADER,
  parseAppBuild,
} from './app-build-floor-contract.ts';
import {
  GITHUB_ACTIONS_OIDC_TOKEN_MAX_BYTES,
  verifyGitHubActionsOidcToken,
  type GitHubActionsOidcPolicy,
} from './github-actions-oidc.ts';
import {
  STATUS_CLAIM_PATH,
  STATUS_PRO_PROBE_ROOM_CODE,
  STATUS_PUBLIC_PATH,
  STATUS_REPORT_PATH,
  STATUS_SERVER_CRON,
  type StatusCheckRow,
  type StatusProbeClaimOutcome,
} from './status-contract.ts';
import { pruneStatusChecks, recordStatusChecks } from './status-store.ts';
import { handleStatusApi, type StatusApiDependencies, type StatusNoteRead } from './status-api.ts';
import { handleStatusClaim, handleStatusReport, type StatusOpsDeps } from './status-ops.ts';
import {
  runStatusServerChecks,
  type StatusProBootstrapAnswer,
  type StatusServerCheckDeps,
} from './status-checks.ts';
import { claimStatusProbeRoom, STATUS_PROBE_CLAIM_REPLY_MAX_BYTES } from './status-probe-claim.ts';
import {
  dispatchStatusMonitor,
  isStatusDispatchMinute,
  type StatusDispatchDeps,
} from './status-dispatch.ts';
import { canonicalStatusNoteMessage, STATUS_NOTE_MESSAGE_MAX_LENGTH } from './status-note-text.ts';
import { accountNicknameKey, normalizeAccountNickname } from './account-nickname.ts';
import {
  LANGUAGE_OPTIONS,
  localizedAboutPath,
  localizedAboutEntryPath,
  localizedAppEntryPath,
  type LanguageCode,
} from '../src/i18n/locales.ts';
import {
  PUBLIC_FONT_SHEET_URLS,
  PUBLIC_HAN_ORDER_SCRIPT_URL,
} from '../src/i18n/public-font-urls.ts';
import { BOOT_PREFLIGHT_SCRIPT_SHA256 } from '../src/core/boot-preflight.ts';
import { decodeHtmlEntityText } from '../src/core/html-entity-text.ts';
import {
  abortProRoomOwnershipTransferEntitlement,
  authorizeProGrantActivation,
  canAccountReceiveProRoomEntitlement,
  finalizeProGrantActivation,
  finalizeProRoomOwnershipTransferEntitlement,
  handleProGrantAdminRequest,
  handleProGrantPublicRequest,
  hasReservedProGrantAllocation,
  isProRoomOwnerEntitlementBackfillComplete,
  markProRoomOwnerEntitlementBackfillComplete,
  canOrphanProRoomOwnerEntitlement,
  orphanProRoomOwnerEntitlement,
  orphanAccountProGrants,
  reconcileProGrantLifecycle,
  reserveProRoomOwnershipTransferEntitlement,
  revokeProRoomEntitlement,
  upsertProRoomOwnerEntitlement,
} from './pro-room-grants.ts';

interface AppExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface AppKvNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface AppR2HttpMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface AppR2Object {
  readonly customMetadata?: Record<string, string>;
  readonly httpMetadata?: AppR2HttpMetadata;
  readonly httpEtag?: string;
}

interface AppR2ObjectBody extends AppR2Object {
  readonly body: ReadableStream<Uint8Array>;
}

interface AppR2Bucket {
  head(key: string): Promise<AppR2Object | null>;
  get(key: string): Promise<AppR2ObjectBody | null>;
  put(
    key: string,
    value: Uint8Array,
    options?: {
      httpMetadata?: AppR2HttpMetadata;
      customMetadata?: Record<string, string>;
      onlyIf?: { etagDoesNotMatch: string };
    },
  ): Promise<unknown>;
}

interface AppAssetFetcher {
  fetch(...args: Parameters<typeof fetch>): ReturnType<typeof fetch>;
}

interface AppD1ResultMeta {
  changes?: number | null;
  [key: string]: unknown;
}

interface AppD1Result<T = Record<string, unknown>> {
  results: T[];
  success?: boolean;
  meta?: AppD1ResultMeta;
  error?: string;
}

interface AppD1PreparedStatement {
  bind(...values: unknown[]): AppD1PreparedStatement;
  first<T = Record<string, unknown>>(columnName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<AppD1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<AppD1Result<T>>;
  raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]>;
}

interface AppD1Database {
  prepare(query: string): AppD1PreparedStatement;
  batch<T = Record<string, unknown>>(
    statements: AppD1PreparedStatement[],
  ): Promise<AppD1Result<T>[]>;
}

type D1Database = AppD1Database;
type D1PreparedStatement = AppD1PreparedStatement;
type D1Result<T = Record<string, unknown>> = AppD1Result<T>;

interface AppDurableObjectId {
  equals?(other: AppDurableObjectId): boolean;
}

interface AppDurableObjectStub {
  fetch(...args: Parameters<typeof fetch>): ReturnType<typeof fetch>;
}

interface AppDurableObjectNamespace {
  idFromName(name: string): AppDurableObjectId;
  get(id: AppDurableObjectId): AppDurableObjectStub;
}

interface AppServiceFetcher {
  fetch(...args: Parameters<typeof fetch>): ReturnType<typeof fetch>;
}

interface AppRateLimitBinding {
  limit(input: { key: string }): Promise<{ success: boolean }>;
}

export interface AppConfiguredBindings {
  SORO_RSS_BACKUP: AppKvNamespace;
  SORO_IMAGE_BUCKET: AppR2Bucket;
  MUSIXQUARE_ADMIN_DB: D1Database;
  DEVELOPER_API_DB: D1Database;
  MUSIXQUARE_AUTH_DB: D1Database;
  MXQR_CAPABILITY_POW_ROOM_PRESSURE: AppRateLimitBinding;
  MXQR_CAPABILITY_POW_GENERAL_PRESSURE: AppRateLimitBinding;
  ASSETS: AppAssetFetcher;
  YOUTUBE_SEARCH_MAX_RESULTS: string;
  YOUTUBE_SAFE_SEARCH: string;
  GEMINI_BOT_MODEL: string;
  CLOUDFLARE_TURN_TTL: string;
  MXQR_TURNSTILE_DISABLED: string;
  MXQR_CAPABILITY_POW_ADAPTIVE_ENABLED: string;
  MXQR_CAPABILITY_POW_ADAPTIVE_MAX_DIFFICULTY: string;
  PRO_ROOM_ADMIN_ROOMS: AppDurableObjectNamespace;
  MUSIXQUARE_SERVICE_CONTROL: AppDurableObjectNamespace;
  PRO_SIGNALING_ROOMS: AppDurableObjectNamespace;
  PRO_ROOM_PUBLIC_API: AppServiceFetcher;
}

interface AppEnv extends Partial<AppConfiguredBindings> {
  ADMIN_METRICS_DB?: D1Database;
  MUSIXQUARE_ADMIN_CONFIG?: AppKvNamespace;
  ADMIN_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
  ALLOW_UNGUARDED_PAID_APIS?: string;
  CAPABILITY_HMAC_SECRET?: string;
  CAPABILITY_POW_DIFFICULTY?: string;
  CAPABILITY_POW_TTL?: string;
  CAPABILITY_SECRET?: string;
  CAPABILITY_TTL?: string;
  CF_TURN_API_TOKEN?: string;
  CF_TURN_KEY_ID?: string;
  CF_TURN_TTL?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_CALLS_API_TOKEN?: string;
  CLOUDFLARE_CALLS_APP_ID?: string;
  CLOUDFLARE_CALLS_APP_SECRET?: string;
  CLOUDFLARE_REALTIME_API_TOKEN?: string;
  CLOUDFLARE_REALTIME_APP_ID?: string;
  CLOUDFLARE_REALTIME_APP_SECRET?: string;
  CLOUDFLARE_SFU_API_TOKEN?: string;
  CLOUDFLARE_SFU_APP_ID?: string;
  CLOUDFLARE_SFU_APP_SECRET?: string;
  CLOUDFLARE_TURNSTILE_SECRET_KEY?: string;
  CLOUDFLARE_TURNSTILE_SITE_KEY?: string;
  CLOUDFLARE_TURN_API_TOKEN?: string;
  CLOUDFLARE_TURN_KEY_ID?: string;
  CORS_ALLOWED_ORIGINS?: string;
  DISABLE_TURNSTILE?: string;
  MXQR_ADMIN_PASSWORD?: string;
  MXQR_ADMIN_SESSION_SECRET?: string;
  MXQR_ALLOW_UNGUARDED_PAID_APIS?: string;
  MXQR_CAPABILITY_POW_DIFFICULTY?: string;
  MXQR_CAPABILITY_POW_TTL?: string;
  MXQR_CAPABILITY_SECRET?: string;
  MXQR_CAPABILITY_TTL?: string;
  MXQR_DEVELOPER_API_KEY_PEPPER?: string;
  MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET?: string;
  /** Fine-grained GitHub token with Actions write on this repository only (status-dispatch.ts). */
  MXQR_STATUS_MONITOR_DISPATCH_TOKEN?: string;
  MXQR_TURNSTILE_ALLOWED_HOSTNAMES?: string;
  SORO_RSS_URL?: string;
  TRUSTED_CORS_ORIGINS?: string;
  TURNSTILE_ALLOWED_HOSTNAMES?: string;
  TURNSTILE_DISABLED?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  YOUTUBE_API_KEY?: string;
  YOUTUBE_DATA_API_KEY?: string;
  YOUTUBE_REGION_CODE?: string;
  YOUTUBE_RELEVANCE_LANGUAGE?: string;
}
type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isAppEnv(value: unknown): value is AppEnv {
  return isJsonObject(value);
}

function isAppD1Database(value: unknown): value is AppD1Database {
  return isJsonObject(value) && typeof value.prepare === 'function';
}

type BodyReadError = 'invalid' | 'too-large' | 'timeout' | 'aborted';
type BodyReadResult =
  { body: Uint8Array | null; error?: undefined } | { error: BodyReadError; body?: undefined };
type JsonBodyReadResult =
  { value: unknown; error?: undefined } | { error: BodyReadError; value?: undefined };

const YOUTUBE_SEARCH_API = 'https://www.googleapis.com/youtube/v3/search';
/** How long one search answers for everyone, as long as a page keeps its own copy. */
const YOUTUBE_SEARCH_CACHE_TTL_SECONDS = 600;
const YOUTUBE_PLAYLIST_ITEMS_API = 'https://www.googleapis.com/youtube/v3/playlistItems';
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS = 5_000;
const YOUTUBE_PLAYLIST_MANIFEST_PAGE_SIZE = 50;
// The longest title the room messages carry (src/network/protocol.ts).
const YOUTUBE_PLAYLIST_TITLE_MAX_LENGTH = 200;
const YOUTUBE_PLAYLIST_MANIFEST_TIMEOUT_MS = 45_000;
const UPSTREAM_JSON_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
const UPSTREAM_JSON_TIMEOUT_MS = 10_000;
const TURNSTILE_RESPONSE_MAX_BYTES = 64 * 1024;
const REALTIME_API_BASE = 'https://rtc.live.cloudflare.com/v1';
const DEFAULT_MAX_RESULTS = 10;
const MAX_RESULTS_LIMIT = 12;
const QUERY_MAX_LENGTH = 120;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const CLOUDFLARE_TURN_TTL_DEFAULT = 48 * MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
const CLOUDFLARE_TURN_TTL_MIN = 60;
const CLOUDFLARE_TURN_TTL_MAX = CLOUDFLARE_TURN_TTL_DEFAULT;
const CAPABILITY_POW_DIFFICULTY_DEFAULT = 12;
const CAPABILITY_TOKEN_TTL_DEFAULT = 10 * SECONDS_PER_MINUTE;
const CAPABILITY_TOKEN_TTL_MIN = 3 * SECONDS_PER_MINUTE;
const CAPABILITY_TOKEN_TTL_MAX = 30 * SECONDS_PER_MINUTE;
const CAPABILITY_SCOPES = new Set([
  'turn',
  'realtime',
  'youtube-search',
  'remote-share',
  'standard-signaling',
]);
const CAPABILITY_TOKEN_MAX_LENGTH = 512;
const CAPABILITY_TOKEN_PAYLOAD_RE = /^[A-Za-z0-9_-]+$/;
const CAPABILITY_TOKEN_SIGNATURE_RE = /^[A-Za-z0-9_-]{43}$/;
const CAPABILITY_POW_DIFFICULTY_MIN = 8;
const CAPABILITY_POW_DIFFICULTY_MAX = 24;
const CAPABILITY_POW_TTL_DEFAULT = 2 * SECONDS_PER_MINUTE;
const CAPABILITY_POW_TTL_MIN = 30;
const CAPABILITY_POW_TTL_MAX = 5 * SECONDS_PER_MINUTE;
const CAPABILITY_POW_ADAPTIVE_MAX_DELTA_DEFAULT = 4;
const CAPABILITY_POW_ROOM_PRESSURE_BINDING = 'MXQR_CAPABILITY_POW_ROOM_PRESSURE';
const CAPABILITY_POW_GENERAL_PRESSURE_BINDING = 'MXQR_CAPABILITY_POW_GENERAL_PRESSURE';
const CAPABILITY_JSON_BODY_MAX_BYTES = 8 * 1024;
const ADMIN_JSON_BODY_MAX_BYTES = 8 * 1024;
const REALTIME_JSON_BODY_MAX_BYTES = 128 * 1024;
const PUBLIC_JSON_BODY_TIMEOUT_MS = 10_000;
const HMAC_SECRET_MIN_LENGTH = 32;
// One venue can legitimately place 100 browsers behind one public IP. Keep
// paid-resource room bursts separate from the default API limits and retain a
// per-capability/session limiter below so one browser cannot consume the burst.
const ROOM_BURST_CAPABILITY_LIMIT = 300;
const GENERAL_CAPABILITY_LIMIT = 30;
const ROOM_BURST_TURN_LIMIT = 150;
const ROOM_BURST_REALTIME_NEW_SESSION_LIMIT = 250;
const ROOM_BURST_REALTIME_MUTATION_LIMIT = 650;
const REALTIME_NEW_SESSION_PER_CAPABILITY_LIMIT = 4;
const REALTIME_MUTATION_PER_CAPABILITY_LIMIT = 12;
const REALTIME_MUTATION_PER_SESSION_LIMIT = 8;
// Private Relay/NAT egress is shared, so this is intentionally above the
// direct WebSocket ceiling. Keep it far below the service-control pair maximum
// to bound per-window secondary state and fallback Durable Object creation.
const STANDARD_SIGNALING_BRIDGE_OPEN_BURST_LIMIT = 300;
const STANDARD_SIGNALING_BRIDGE_OPEN_PER_CAPABILITY_LIMIT = 8;
const STANDARD_SIGNALING_BRIDGE_SESSION_REQUEST_LIMIT = 240;
const STANDARD_SIGNALING_BRIDGE_SESSION_TTL_SECONDS = 12 * MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
const STANDARD_SIGNALING_BRIDGE_TOKEN_MAX_LENGTH = 1_024;
const STANDARD_SIGNALING_BRIDGE_BODY_MAX_BYTES = 96 * 1024;
// Bounds of one internal bridge call: open, send and close, and a poll, which
// the bridge object may hold for its waitMs. The public bridge route and the
// status cron's rooms check both pass these, so they have one home.
const STANDARD_SIGNALING_BRIDGE_CALL_TIMEOUT_MS = 5_000;
const STANDARD_SIGNALING_BRIDGE_POLL_TIMEOUT_MS = 18_000;
const STANDARD_SIGNALING_BRIDGE_SESSION_ID_RE = /^[A-Za-z0-9_-]{32}$/;
const STANDARD_SIGNALING_BRIDGE_GENERATION_RE = /^[A-Za-z0-9_-]{22}$/;
const STANDARD_SIGNALING_ROOM_ID_RE = /^[1-9]\d{5}$/;
// Realtime session ownership is a separate, least-privilege capability. The
// general `realtime` capability only permits creating an SFU session; it must
// never be enough to mutate an arbitrary session ID learned from a peer.
const REALTIME_SESSION_CAPABILITY_TTL = 24 * MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
const REALTIME_SESSION_ID_MAX_LENGTH = 256;
const REALTIME_SESSION_CAPABILITY_MAX_LENGTH = 2048;
const TURNSTILE_VERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SORO_RSS_DEFAULT_URL = 'https://app.trysoro.com/api/rss/a07c133f-e3b9-401e-a076-ee36124598a7';
const SORO_RSS_BACKUP_KEY = 'soro-rss-latest-good.xml';
const SORO_RSS_BACKUP_META_KEY = 'soro-rss-latest-good.meta.json';
const SORO_HIDDEN_SLUGS_KEY = 'soro-hidden-slugs.json';
const ADMIN_ANNOUNCEMENT_KEY = 'admin-announcement.json';
const ADMIN_ANNOUNCEMENT_HISTORY_KEY = 'admin-announcement-history.json';
const ADMIN_ANNOUNCEMENT_HISTORY_LIMIT = 100;
const ADMIN_ANNOUNCEMENT_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const ADMIN_MAINTENANCE_PREVIEW_PATH = '/admin/maintenance-preview';
const ADMIN_STATUS_NOTE_PATH = '/api/admin/status-note';
const ADMIN_ASSET_VERSION = '9.0.887';
const SORO_RSS_MAX_BYTES = 20 * 1024 * 1024;
const SORO_RSS_FETCH_TIMEOUT_MS = 2500;
const SORO_BACKGROUND_REFRESH_MIN_INTERVAL_MS = 5 * 60 * 1000;
// A live feed with fewer articles than the stored one is either a partial
// answer or a deletion. It counts as a deletion once this many answers in a
// row, at least this far apart, lack the same articles.
const SORO_SMALLER_FEED_CONFIRMATIONS = 3;
const SORO_SMALLER_FEED_CONFIRM_INTERVAL_MS = 3 * 60 * 60 * 1000;
// An unknown address asks the feed again only this long after the last answer.
// A new article is reachable by its address at the latest after this time.
const SORO_MISS_REFRESH_MIN_INTERVAL_MS = 60 * 1000;
// Workers KV may itself answer with a copy up to a minute old, so a visitor's
// page may use the copy this Worker read within the last minute.
const SORO_BACKUP_REUSE_MS = 60 * 1000;
const SORO_BLOG_HTML_HEADERS = Object.freeze({
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  Expires: '0',
  Pragma: 'no-cache',
});
const APP_SHELL_FRESH_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store, max-age=0, must-revalidate',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  Pragma: 'no-cache',
});
const CUSTOM_NOT_FOUND_HEADERS = Object.freeze({
  ...APP_SHELL_FRESH_CACHE_HEADERS,
  'X-Robots-Tag': 'noindex, nofollow',
});
const APP_LANGUAGE_CODES = new Set<string>(LANGUAGE_OPTIONS.map(({ code }) => code));
const LEGACY_APP_LANGUAGE_ALIASES: Readonly<Record<string, LanguageCode>> = {
  in: 'id',
  iw: 'he',
  no: 'nb',
  tl: 'fil',
};
const EVENT_CAMPAIGN_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const EVENT_PAGE_ASSET_PATH = '/events/index.html';
// Listed in public/robots.txt.
const SORO_BLOG_SITEMAP_PATH = '/blog/sitemap.xml';
const SORO_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const SORO_IMAGE_FETCH_TIMEOUT_MS = 5000;
const SORO_IMAGE_ROUTE_PREFIX = '/soro-images/';
const SORO_IMAGE_R2_PREFIX = 'featured/';
const SORO_IMAGE_CACHE = 'public, max-age=31536000, immutable';
// The fixed Soro feed serves featured images from this exact Supabase project.
// Keep the first-party Soro app origin for legacy images, but do not broaden
// either entry to a parent-domain wildcard: feed enclosure URLs are untrusted.
const SORO_IMAGE_ALLOWED_HOSTS = new Set(['afocirmbqdxnkyescnev.supabase.co', 'app.trysoro.com']);
const ADMIN_SESSION_COOKIE = '__Host-mxqr_admin';
const ADMIN_SESSION_TTL_SECONDS = 12 * 60 * 60;
const ADMIN_PASSWORD_MIN_BYTES = 16;
const ADMIN_PASSWORD_MAX_BYTES = 256;
const ADMIN_SESSION_NONCE_RE = /^[A-Za-z0-9_-]{22}$/;
const PRO_SESSION_ACTOR_PURPOSE = 'pro-room-session-actor:v2';
const ADMIN_SESSION_SIGNATURE_DOMAIN = 'mxqr-admin-session:v1\0';
const ACCOUNT_EXPECTED_SCOPE_HEADER = 'X-MXQR-Account-Expected-Scope';
const ACCOUNT_STATS_SCOPE_RE = /^[A-Za-z0-9_-]{43}$/;
const ADMIN_PRO_ROOM_PATH_RE = /^\/api\/admin\/pro-rooms(?:\/(0\d{5})\/activation-claim)?$/;
const ADMIN_PRO_ROOM_OWNER_RECOVERY_PATH_RE =
  /^\/api\/admin\/pro-rooms\/(0\d{5})\/owner-recovery-claim$/;
const ADMIN_PRO_ROOM_OWNER_TRANSFER_PATH_RE =
  /^\/api\/admin\/pro-rooms\/(0\d{5})\/owner-transfer-claim$/;
const ADMIN_PRO_ROOM_LEGACY_OWNER_DETACH_PATH_RE =
  /^\/api\/admin\/pro-rooms\/(0\d{5})\/legacy-owner-detach$/;
const ADMIN_PRO_ROOM_STATE_PATH_RE = /^\/api\/admin\/pro-rooms\/(0\d{5})\/state$/;
const ADMIN_PRO_ROOM_LABEL_PATH_RE = /^\/api\/admin\/pro-rooms\/(0\d{5})\/label$/;
const ADMIN_PRO_ROOM_DELETE_PATH_RE = /^\/api\/admin\/pro-rooms\/(0\d{5})$/;
const ADMIN_DEVELOPER_API_KEY_PATH_RE =
  /^\/api\/admin\/pro-rooms\/(0\d{5})\/api-keys(?:\/([A-Za-z0-9_-]{16}))?$/;
const ADMIN_PRO_ROOM_CODE_RE = /^0\d{5}$/;
const ADMIN_PRO_ROOM_REGISTRY_TABLE = 'mxqr_pro_room_registry';
const ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE = 'mxqr_pro_room_generation_history';
const ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE = 'mxqr_pro_room_generation_allocations';
const ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE = 'mxqr_pro_room_generation_cutover';
const ADMIN_PRO_ROOM_AUDIT_TABLE = 'mxqr_pro_room_admin_audit';
const ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION = 'legacy_duplicate_owner.detach.intent';
const ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION =
  'legacy_duplicate_owner.detach.intent.bootstrap';
const ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION =
  'legacy_duplicate_owner.detach.intent.supersede';
const ADMIN_LEGACY_OWNER_DETACH_COMPLETE_ACTION = 'legacy_duplicate_owner.detach';
const ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE = 'mxqr_pro_room_owner_transfer_sagas';
const ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE = 'mxqr_pro_room_owner_transfer_issuances';
const ADMIN_PRO_ROOM_GENERATION_CONTRACT_VERSION = 1;
const RELEASE_SHA_RE = /^[0-9a-f]{40}$/;
const ADMIN_PRO_ROOM_REGISTRY_LIMIT = 1000;
const ADMIN_PRO_ROOM_LABEL_MAX_LENGTH = 64;
const ADMIN_PRO_ROOM_OWNER_RECOVERY_CLAIM_MAX_TTL_MS = 10 * 60 * 1000;
const ADMIN_PRO_ROOM_OWNER_TRANSFER_CLAIM_MAX_TTL_MS = 10 * 60 * 1000;
const ADMIN_PRO_ROOM_OWNER_TRANSFER_INTENT_TTL_MS = 15 * 60 * 1000;
const ADMIN_PRO_ROOM_OWNER_TRANSFER_INTENTS_PER_CLAIM = 10;
const PRO_ROOM_OWNER_TRANSFER_RECEIPT_TTL_MS = 15 * 60 * 1000;
const ACCOUNT_ID_RE = /^acct_[A-Za-z0-9_-]{22}$/;
const OWNER_TRANSFER_ID_RE = /^transfer_[A-Za-z0-9_-]{22}$/;
const OWNER_TRANSFER_REQUEST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const OWNER_TRANSFER_COMMIT_PROOF_RE = /^[A-Za-z0-9._-]{32,2048}$/;
const OWNER_AUTHORITY_REMOVAL_ID_RE = /^removal_[A-Za-z0-9_-]{22}$/;
// A Developer API authority fence digest (registry RO-25), as the fence row,
// the owner-transfer saga row and every fence write check it. The D1 CHECK
// constraints spell the same shape as length 43 over [A-Za-z0-9_-].
const FENCE_DIGEST_RE = /^[A-Za-z0-9_-]{43}$/;
const ADMIN_PRO_ROOM_ACTIVATION_RECONCILE_MIN_AGE_MS = 60 * 1000;
const ADMIN_PRO_ROOM_ACTIVATION_RECONCILE_BATCH_SIZE = 25;
const ADMIN_PRO_ROOM_OWNER_STATE_BATCH_SIZE = 25;
const developerAdminPurpose = {
  issueId: 'mxqr-developer-api-admin-issue-id:v2',
  issueSecret: 'mxqr-developer-api-admin-issue-secret:v2',
  fence: 'developer-api-authority-fence:v1',
} as const;
const ADMIN_DEVELOPER_API_KEY_ID_RE = /^[A-Za-z0-9_-]{16}$/;
const ADMIN_DEVELOPER_API_KEY_SECRET_RE = /^[A-Za-z0-9_-]{43}$/;
const ADMIN_DEVELOPER_API_KEY_DEFAULT_DAYS = 90;
const ADMIN_DEVELOPER_API_KEY_MAX_DAYS = 365;
// The Developer API smoke room: the release workflow's 'Smoke Developer API
// Worker' step authenticates to it with the stored production secret
// MXQR_DEVELOPER_API_SMOKE_KEY (MXQR_DEVELOPER_API_SMOKE_ROOM in
// .github/workflows/release.yml, and the default room of
// scripts/live-developer-api-smoke.mts). It is the one room whose key may be
// issued with No expiry, so that secret never runs out.
// developer-api-smoke-room-key.test.ts pins those copies and the admin
// client's (browser/classic-runtime/admin.ts) to this value.
const ADMIN_DEVELOPER_API_SMOKE_ROOM_CODE = '000001';
// No expiry, in days. A key keeps an expiry: the Developer API schema requires
// expires_at later than created_at, and every reader refuses a key whose
// expiry has passed. So No expiry is 100 years of 365.25 days. A key issued in
// 2026 expires in 2126, and created_at plus 3,155,760,000,000 ms stays far
// below Number.MAX_SAFE_INTEGER. Accepted only for the smoke room.
const ADMIN_DEVELOPER_API_KEY_NO_EXPIRY_DAYS = 36_525;
const ADMIN_DEVELOPER_API_DAY_MS = 86_400_000;
const ADMIN_DEVELOPER_API_KEY_MAX_ACTIVE = 3;
const ADMIN_DEVELOPER_API_KEY_LIST_LIMIT = 200;
const ADMIN_DEVELOPER_API_REQUEST_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ADMIN_DEVELOPER_API_KEY_SCOPES = Object.freeze({
  'room:read': 1,
  'playback:read': 2,
  'playback:control': 4,
  'queue:read': 8,
  'queue:write': 16,
  'media:upload': 32,
  'effects:read': 64,
  'effects:control': 128,
});
const ADMIN_DEVELOPER_API_KEY_ALL_SCOPE_BITS = Object.values(ADMIN_DEVELOPER_API_KEY_SCOPES).reduce(
  (mask, bit) => mask | bit,
  0,
);
const PRO_ROOM_FACADE_HEALTH_PATH = `${PRO_ROOM_FACADE_PREFIX}/health`;
const PRO_ROOM_UPSTREAM_ORIGIN = 'https://pro-room.internal';
const PRO_ROOM_SESSION_ACTOR_HEADER = 'X-MXQR-Pro-Session-Actor';
const PRO_ROOM_SESSION_CREATE_REQUEST_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._~-]{14,126})[A-Za-z0-9]$/;
// Buffer every public PRO mutation at the stateless facade before invoking
// the room Durable Object. Otherwise a client that opens a chunked request and
// never finishes it can leave the downstream body parser waiting while it owns
// the room's serialized mutation queue.
const PRO_ROOM_FACADE_BODY_MAX_BYTES = 4 * 1024 * 1024;
const PRO_ROOM_FACADE_BODY_TIMEOUT_MS = 10_000;
const PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS = 5_000;
const PRO_ROOM_SERVICE_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;
const PRO_ROOM_SERVICE_CONTROL_RESPONSE_MAX_BYTES = 64 * 1024;
const INITIAL_ADMIN_PRO_ROOMS = Object.freeze([
  Object.freeze({ roomCode: '000000', label: 'MUSIXQUARE Developer' }),
]);
const ADMIN_METRICS_TABLE = 'mxqr_metric_buckets';
const LIFETIME_METRICS_TABLE = 'mxqr_lifetime_metric_totals';
const LIFETIME_METRIC_DAYS_TABLE = 'mxqr_lifetime_metric_days';
const ADMIN_METRICS_RETENTION_DAYS = 90;
const ADMIN_PRO_ROOM_AUDIT_RETENTION_DAYS = 365;
const MINUTES_PER_DAY = 24 * 60;
const ADMIN_METRIC_EVENTS = [
  { key: 'room_opened', label: 'Rooms opened' },
  { key: 'guest_joined', label: 'Guest joins' },
  { key: 'host_reconnected', label: 'Host reconnects' },
  { key: 'guest_host_unavailable', label: 'Guest host-missing errors' },
  {
    key: 'guest_host_unavailable_reclaim_grace',
    label: 'Guest host missing during reclaim grace',
  },
  {
    key: 'guest_host_unavailable_host_auth_pending',
    label: 'Guest host missing with host authentication pending',
  },
  {
    key: 'guest_host_unavailable_no_active_host',
    label: 'Guest host missing without active host or pending authentication',
  },
  { key: 'standard_room_expired', label: 'Standard room epochs expired' },
  { key: 'guest_auth_pending', label: 'Password prompts' },
  { key: 'guest_auth_failed', label: 'Password failures' },
  { key: 'guest_auth_timeout', label: 'Password timeouts' },
  { key: 'guest_auth_rate_limited', label: 'Password lockouts' },
  { key: 'guest_reconnect_denied', label: 'Guest reconnect denials' },
  { key: 'guest_reconnect_state_invalid', label: 'Guest entries with unreadable reconnect data' },
  { key: 'guest_room_full', label: 'Room-full rejections' },
  { key: 'guest_pending_capacity', label: 'Pending guest handshake rejections' },
  { key: 'guest_identity_capacity', label: 'Guest identity limit rejections' },
  {
    key: 'remote_share_upload_assertion_verified',
    label: 'New sessions with verified host assertions',
  },
  {
    key: 'remote_share_upload_assertion_rejected',
    label: 'Bounded rejected assertion signals',
  },
  { key: 'ws_message_oversized', label: 'Oversized signaling messages' },
  { key: 'ws_message_rate_limited', label: 'Rate-limited signaling messages' },
  // The Signaling Worker refused a host or guest entry below the App build floor.
  { key: 'app_update_required', label: 'App update required refusals' },
  // Rooms the /status checks open after claiming the code (resource record
  // RO-57). Signaling records these instead of room_opened and guest_joined,
  // so they never reach the lifetime totals or the /about room count.
  { key: 'status_probe_room_opened', label: 'Status check rooms (not counted)' },
  { key: 'status_probe_guest_joined', label: 'Status check guest joins (not counted)' },
  { key: 'pro_member_joined', label: 'PRO room connections' },
  { key: 'pro_room_full', label: 'PRO room-full rejections' },
  { key: 'pro_room_state_unavailable', label: 'PRO rejections without room state' },
  { key: 'pro_presence_state_unavailable', label: 'PRO rejections without presence state' },
  { key: 'pro_ticket_stale_presence', label: 'PRO tickets of an earlier presence' },
  { key: 'pro_ticket_stale_sequence', label: 'PRO tickets older than the last one used' },
  { key: 'pro_ticket_replayed', label: 'PRO tickets used twice' },
  { key: 'pro_ticket_state_unavailable', label: 'PRO rejections without ticket state' },
  { key: 'pro_realtime_authority_denied', label: 'PRO permission checks refused' },
  { key: 'pro_realtime_authority_failed', label: 'PRO permission checks failed' },
  { key: 'pro_realtime_authority_invalid_response', label: 'PRO permission checks unreadable' },
  { key: 'pro_realtime_authority_timeout', label: 'PRO permission checks timed out' },
  { key: 'pro_realtime_authority_unavailable', label: 'PRO permission checks not possible' },
  { key: 'pro_realtime_oversized', label: 'Oversized PRO realtime messages' },
  { key: 'pro_realtime_rate_limited', label: 'Rate-limited PRO realtime messages' },
  { key: 'pro_realtime_maintenance_closed', label: 'PRO connections closed for maintenance' },
  {
    key: 'pro_realtime_maintenance_closed_stale',
    label: 'PRO connections closed on a stale maintenance state',
  },
  {
    key: 'pro_realtime_maintenance_closed_unavailable',
    label: 'PRO connections closed without a maintenance state',
  },
];
// App build floor (forced update; resource record RO-50). The client read is
// edge-cached under this synthetic key; the setters and the cron report write
// the global service-control object, which owns the floor.
const APP_BUILD_FLOOR_ADMIN_PATH = '/api/admin/app-build-floor';
const APP_BUILD_FLOOR_EDGE_CACHE_KEY_PATH = '/.well-known/mxqr-cache/app-build-floor/v1';
const APP_SERVICE_WORKER_ASSET_PATH = '/service-worker.js';
const APP_SERVICE_WORKER_ASSET_MAX_BYTES = 1024 * 1024;
// The build writes exactly one canonical line (scripts/service-worker-asset.ts).
const APP_SERVICE_WORKER_CACHE_VERSION_RE = /\bconst\s+CACHE_VERSION\s*=\s*['"]v(\d+)['"]\s*;/g;
const APP_BUILD_FLOOR_ADMIN_REASON = 'Lowered from the admin dashboard';
// A release raise and a standalone run make a few calls each; this only bounds
// forged-token traffic before any token parse or key fetch.
const APP_BUILD_FLOOR_OPS_RATE_LIMIT = 20;
const APP_BUILD_FLOOR_OPS_RATE_WINDOW_SECONDS = 600;
const APP_BUILD_FLOOR_OPS_POLICY: GitHubActionsOidcPolicy = Object.freeze({
  audience: APP_BUILD_FLOOR_OPS_AUDIENCE,
  repository: 'hiefny/MUSIXQUARE',
  repositoryId: '1141408724',
  repositoryOwnerId: '257024056',
  ref: 'refs/heads/main',
  environment: 'production',
  eventName: 'workflow_dispatch',
  runnerEnvironment: 'github-hosted',
  // The release deploy job and the floor job run their own steps, so their
  // tokens name these in workflow_ref; a token minted inside a reusable
  // workflow is refused.
  workflowRefs: Object.freeze([
    'hiefny/MUSIXQUARE/.github/workflows/release.yml@refs/heads/main',
    'hiefny/MUSIXQUARE/.github/workflows/app-build-floor.yml@refs/heads/main',
  ]),
});

let soroBackgroundRefreshPromise: Promise<void> | null = null;
let soroBackgroundRefreshStartedAt = 0;
const soroRememberedBackups = new WeakMap<AppKvNamespace, SoroFeedData & { readAt: number }>();
let soroLastLiveAnswer: { at: number; articles: Pick<SoroArticle, 'slug' | 'image'>[] } | null =
  null;

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://www.youtube.com https://s.ytimg.com https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://img.youtube.com https://i.ytimg.com https://app.trysoro.com https://afocirmbqdxnkyescnev.supabase.co; media-src 'self' blob: https://demo.musixquare.com; connect-src 'self' blob: https://www.youtube.com https://musixquare.com https://demo.musixquare.com https://share.musixquare.com https://signal.musixquare.com https://signal-alt.musixquare.com wss://signal.musixquare.com wss://signal-alt.musixquare.com https://01353882e4eea3a5acaa0c45e8336af4.r2.cloudflarestorage.com https://challenges.cloudflare.com https://cloudflareinsights.com; frame-src https://www.youtube.com https://challenges.cloudflare.com; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

// App documents (the page file, its locale copies and invite pages) also run
// index.html's boot preflight, the one inline script, allowed by its hash only.
const APP_DOCUMENT_SECURITY_HEADERS = {
  'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy']
    .replace('frame-src ', "frame-src 'self' ")
    .replace("script-src 'self' ", `script-src 'self' 'sha256-${BOOT_PREFLIGHT_SCRIPT_SHA256}' `),
};

const SCREENSAVER_SECURITY_HEADERS = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), display-capture=(), geolocation=(), payment=()',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-src 'none'; worker-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
};

const LOADING_PREVIEW_SECURITY_HEADERS = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), display-capture=(), geolocation=(), payment=()',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'none'; worker-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function json(body: unknown, status = 200, headers: HeadersInit = {}) {
  return withSecurityHeaders(
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
        ...headers,
      },
    }),
  );
}

function proRoomCookieNames(roomCode: string) {
  return {
    upstreamSession: `__Host-mxqr_pro_session_${roomCode}`,
    upstreamRenewedSession: `__Host-mxqr_pro_session_renewed_${roomCode}`,
    upstreamOwner: `__Host-mxqr_pro_owner_${roomCode}`,
    facadeSession: `__Secure-mxqr_pro_session_${roomCode}`,
    facadeRenewedSession: `__Secure-mxqr_pro_session_renewed_${roomCode}`,
    facadeOwner: `__Secure-mxqr_pro_owner_${roomCode}`,
  };
}

function proRoomFacadeCookiePath(roomCode: string) {
  return PRO_ROOM_FACADE_PREFIX + proRoomPath(roomCode);
}

function forwardedProRoomCookies(rawCookie: string | null, roomCode: string) {
  if (!rawCookie) return '';
  const names = proRoomCookieNames(roomCode);
  const forwarded = [];
  for (const part of rawCookie.split(';')) {
    const cookie = part.trim();
    const separator = cookie.indexOf('=');
    if (separator <= 0) continue;
    const name = cookie.slice(0, separator);
    const value = cookie.slice(separator + 1);
    if (name === names.facadeSession) {
      forwarded.push(`${names.upstreamSession}=${value}`);
    } else if (name === names.facadeRenewedSession) {
      forwarded.push(`${names.upstreamRenewedSession}=${value}`);
    } else if (name === names.facadeOwner) {
      forwarded.push(`${names.upstreamOwner}=${value}`);
    }
  }
  return forwarded.join('; ');
}

function parseProRoomSessionCreateBody(
  bodyBytes: Uint8Array | null | undefined,
): JsonObject | null {
  if (!(bodyBytes instanceof Uint8Array)) return null;
  try {
    const body: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bodyBytes),
    );
    return isJsonObject(body) ? body : null;
  } catch {
    return null;
  }
}

async function proRoomSessionActorHint(env: AppEnv, roomCode: string, body: JsonObject | null) {
  if (
    !body ||
    Object.keys(body).some((key) => key !== 'pin' && key !== 'requestId') ||
    ('pin' in body && typeof body.pin !== 'string') ||
    typeof body.requestId !== 'string' ||
    !PRO_ROOM_SESSION_CREATE_REQUEST_ID_RE.test(body.requestId)
  ) {
    return '';
  }
  const assertionSecret = String(env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET || '');
  const secret =
    assertionSecret.length >= HMAC_SECRET_MIN_LENGTH ? assertionSecret : getCapabilitySecret(env);
  if (!secret) return '';
  // requestId is the sole browser value guaranteed not to change across an
  // outcome-unknown retry: the first committed response may create a session
  // cookie before its body reaches the client. Scope the opaque actor to this
  // room/DO so that adding that cookie cannot fork one logical admission.
  // PIN remains outside this identity and inside the PRO receipt fingerprint,
  // preserving same-requestId/different-PIN conflict detection.
  return hmacSha256(secret, `${PRO_SESSION_ACTOR_PURPOSE}\u0000${roomCode}\u0000${body.requestId}`);
}

function splitSetCookieHeader(headers: {
  get(name: string): string | null;
  getAll?(name: string): string[];
  getSetCookie?(): string[];
}): string[] {
  if (typeof headers.getAll === 'function') return headers.getAll('Set-Cookie');
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const combined = headers.get('Set-Cookie');
  return combined ? combined.split(/,(?=\s*__Host-mxqr_pro_(?:session|owner)_)/) : [];
}

function facadeProRoomSetCookie(value: string, roomCode: string) {
  const names = proRoomCookieNames(roomCode);
  let rewritten = value;
  if (rewritten.startsWith(`${names.upstreamSession}=`)) {
    rewritten = `${names.facadeSession}=${rewritten.slice(names.upstreamSession.length + 1)}`;
  } else if (rewritten.startsWith(`${names.upstreamRenewedSession}=`)) {
    rewritten = `${names.facadeRenewedSession}=${rewritten.slice(names.upstreamRenewedSession.length + 1)}`;
  } else if (rewritten.startsWith(`${names.upstreamOwner}=`)) {
    rewritten = `${names.facadeOwner}=${rewritten.slice(names.upstreamOwner.length + 1)}`;
  } else {
    return null;
  }
  return rewritten.replace(/;\s*Path=\/(?=;|$)/i, `; Path=${proRoomFacadeCookiePath(roomCode)}`);
}

function withFacadeProRoomCookies(response: Response, roomCode: string) {
  const headers = new Headers(response.headers);
  // This is an App↔PRO Worker bookkeeping signal, never public API surface.
  headers.delete('x-mxqr-account-linked');
  const setCookies = splitSetCookieHeader(response.headers);
  headers.delete('Set-Cookie');
  for (const value of setCookies) {
    const rewritten = facadeProRoomSetCookie(value.trim(), roomCode);
    if (rewritten) headers.append('Set-Cookie', rewritten);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function preflightRegisteredProBotRoom(env: AppEnv, roomCode: string) {
  const db = getAdminDb(env);
  if (!db?.prepare) return 'BOT_UNAVAILABLE';
  try {
    const statement = db
      .prepare(
        `SELECT status, room_generation FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHERE room_code = ?1 LIMIT 1`,
      )
      .bind(roomCode);
    const row =
      typeof statement.first === 'function'
        ? await statement.first()
        : (await statement.all())?.results?.[0] || null;
    if (row?.status !== 'registered') return 'BOT_ROOM_ONLY';
    const roomGeneration = Number(row.room_generation);
    return isProRoomGeneration(roomGeneration) ? { roomGeneration } : 'BOT_UNAVAILABLE';
  } catch (error) {
    warnOncePerMinute('[BOT] Room registry read failed', { errorClass: logErrorClass(error) });
    return 'BOT_UNAVAILABLE';
  }
}

async function preflightRegisteredProRoomAccountLink(env: AppEnv, roomCode: string) {
  const db = getAdminDb(env);
  if (!db?.prepare) return null;
  const statement = db
    .prepare(
      `SELECT status, room_generation FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
       WHERE room_code = ?1 LIMIT 1`,
    )
    .bind(roomCode);
  const row =
    typeof statement.first === 'function'
      ? await statement.first<{ status: string; room_generation: number | string }>()
      : (await statement.all<{ status: string; room_generation: number | string }>()).results[0] ||
        null;
  // `registered` includes an unactivated room: activation is precisely where
  // its first owner/account cleanup edge can be created. Provisioning,
  // suspended and permanently decommissioned rooms must never grow the
  // account reverse index.
  if (row?.status !== 'registered') return null;
  const roomGeneration = Number(row.room_generation);
  return isProRoomGeneration(roomGeneration) ? { roomGeneration } : null;
}

async function preflightOwnershipTransferAccountLink(env: AppEnv, roomCode: string) {
  const db = getAdminDb(env);
  if (!db?.prepare) return null;
  const statement = db
    .prepare(
      `SELECT status, suspension_reason, room_generation
         FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
        WHERE room_code = ?1 LIMIT 1`,
    )
    .bind(roomCode);
  const row =
    typeof statement.first === 'function'
      ? await statement.first<{
          status: string;
          suspension_reason: string | null;
          room_generation: number | string;
        }>()
      : (
          await statement.all<{
            status: string;
            suspension_reason: string | null;
            room_generation: number | string;
          }>()
        ).results[0] || null;
  // Suspending the room ended every link issued before, so a retry cannot help.
  if (row?.status === 'suspended' && row.suspension_reason === 'operator_suspended') {
    return 'ROOM_SUSPENDED';
  }
  const allowed =
    row?.status === 'registered' ||
    (row?.status === 'suspended' &&
      typeof row.suspension_reason === 'string' &&
      ['owner_account_deleted', 'ownership_transfer_pending'].includes(row.suspension_reason));
  if (!allowed) return null;
  const roomGeneration = Number(row.room_generation);
  return isProRoomGeneration(roomGeneration) ? { roomGeneration } : null;
}

async function repairUnforwardedAccountProRoomLink(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
) {
  try {
    const db = getAdminDb(env);
    if (!db?.prepare) return false;
    const statement = db
      .prepare(
        `SELECT room_code, room_generation
           FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
          WHERE room_code = ?1 AND room_generation = ?2 AND status = 'decommissioned'
         UNION
         SELECT room_code, room_generation
           FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
          WHERE room_code = ?1 AND room_generation = ?2 AND status = 'decommissioned'
         LIMIT 1`,
      )
      .bind(roomCode, roomGeneration);
    const completed =
      typeof statement.first === 'function'
        ? await statement.first()
        : (await statement.all()).results[0] || null;
    if (completed?.room_code !== roomCode || Number(completed.room_generation) !== roomGeneration) {
      return false;
    }
    // Only completed decommission is monotonic evidence that this exact
    // incarnation can no longer retain authority. Suspension, in-progress
    // deletion, a missing pointer, and a read failure must preserve every
    // account's conservative cleanup edge, including earlier successful links.
    await retireAccountProRoomLinks(env, roomCode, roomGeneration);
    return true;
  } catch {
    // A registry outage is not proof that an edge is orphaned. Leave the
    // conservative edge for the scheduled decommission repair sweep.
    return false;
  }
}

async function handleProRoomFacade(request: Request, env: AppEnv, url: URL) {
  const isHealth = url.pathname === PRO_ROOM_FACADE_HEALTH_PATH;
  const route = matchProRoomFacade(url.pathname);
  if (!isHealth && !route) {
    return json({ error: 'PRO_ROOM_ROUTE_NOT_FOUND' }, 404, { 'Cache-Control': 'no-store' });
  }

  if (route) {
    const { upstreamPath, roomCode } = route;
    if (upstreamPath === proRoomPath(roomCode) + '/bot/commands') {
      return handleProBotRequest(request, env, {
        roomCode,
        forwardedCookies: forwardedProRoomCookies(request.headers.get('Cookie'), roomCode),
        preflightRoom: () => preflightRegisteredProBotRoom(env, roomCode),
      });
    }
  }

  if (isHealth) {
    if (url.search) {
      return json({ error: 'INVALID_REQUEST' }, 400, { 'Cache-Control': 'no-store' });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ error: 'METHOD_NOT_ALLOWED' }, 405, {
        Allow: 'GET, HEAD',
        'Cache-Control': 'no-store',
      });
    }
    const proRoomPublicApi = env.PRO_ROOM_PUBLIC_API;
    if (!proRoomPublicApi || typeof proRoomPublicApi.fetch !== 'function') {
      return json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 503, { 'Cache-Control': 'no-store' });
    }
    const headers = new Headers({ Accept: 'application/json' });
    let upstream;
    try {
      upstream = await fetchServiceBindingResponse(
        (boundedRequest) => proRoomPublicApi.fetch(boundedRequest),
        new Request(new URL('/health', PRO_ROOM_UPSTREAM_ORIGIN), {
          method: 'GET',
          headers,
          redirect: 'manual',
        }),
        PRO_ROOM_SERVICE_CONTROL_RESPONSE_MAX_BYTES,
      );
    } catch {
      return json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 502, { 'Cache-Control': 'no-store' });
    }
    if (!upstream || !isValidUtf8(upstream.bytes)) {
      return json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 502, { 'Cache-Control': 'no-store' });
    }
    const response = upstream.response;
    return withSecurityHeaders(
      new Response(
        request.method === 'HEAD' ||
          [101, 204, 205, 304].includes(response.status) ||
          upstream.bytes.byteLength === 0
          ? null
          : upstream.bytes,
        {
          status: response.status,
          statusText: response.statusText,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store, max-age=0',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        },
      ),
    );
  }

  if (!route) {
    return json({ error: 'PRO_ROOM_ROUTE_NOT_FOUND' }, 404, { 'Cache-Control': 'no-store' });
  }

  const proRoomPublicApi = env.PRO_ROOM_PUBLIC_API;
  if (!proRoomPublicApi || typeof proRoomPublicApi.fetch !== 'function') {
    return json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 503, { 'Cache-Control': 'no-store' });
  }

  let bufferedMutationBody: Uint8Array | null = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const buffered = await readBodyBytesLimited(
      request,
      PRO_ROOM_FACADE_BODY_MAX_BYTES,
      PRO_ROOM_FACADE_BODY_TIMEOUT_MS,
    );
    if (buffered.error === 'too-large') {
      return json({ error: 'PRO_ROOM_REQUEST_BODY_TOO_LARGE' }, 413, {
        'Cache-Control': 'no-store',
      });
    }
    if (buffered.error === 'timeout' || buffered.error === 'aborted') {
      return json({ error: 'PRO_ROOM_REQUEST_BODY_TIMEOUT' }, 408, {
        'Cache-Control': 'no-store',
      });
    }
    if (buffered.error) {
      return json({ error: 'INVALID_REQUEST' }, 400, { 'Cache-Control': 'no-store' });
    }
    bufferedMutationBody = buffered.body;
  }

  const { upstreamPath, roomCode } = route;
  const roomBase = proRoomPath(roomCode);
  const sessionCreatePath = request.method === 'POST' && upstreamPath === `${roomBase}/sessions`;
  const sessionCreateBody = sessionCreatePath
    ? parseProRoomSessionCreateBody(bufferedMutationBody)
    : null;
  const headers = new Headers(request.headers);
  // Preserve a browser-supplied Origin so the PRO Worker remains the single
  // CSRF/CORS authority. Same-origin GET/HEAD requests commonly omit it, so
  // synthesize only for those safe methods. A mutation without Origin must
  // still fail closed in the PRO Worker.
  if (!headers.has('Origin') && (request.method === 'GET' || request.method === 'HEAD')) {
    headers.set('Origin', url.origin);
  }
  headers.delete('X-MXQR-Pro-Room-Code');
  headers.delete('X-MXQR-Pro-Room-Generation');
  headers.delete('X-MXQR-Pro-IP-Hash');
  // This header is service-internal. Always discard a browser value, then
  // derive the stable request-scoped actor before replacing any Cookie header.
  headers.delete(PRO_ROOM_SESSION_ACTOR_HEADER);
  if (sessionCreatePath) {
    const actorHint = await proRoomSessionActorHint(env, roomCode, sessionCreateBody);
    if (actorHint) headers.set(PRO_ROOM_SESSION_ACTOR_HEADER, actorHint);
  }
  // A browser can name this header but can never supply its value. Account
  // identity is resolved from the App Worker's host-only session cookie and
  // replaced with a short-lived room/audience-bound service assertion.
  headers.delete(ACCOUNT_ASSERTION_HEADER);
  // This browser precondition is checked only by the App facade; it never
  // grants downstream account authority or accompanies the service assertion.
  headers.delete(ACCOUNT_EXPECTED_SCOPE_HEADER);
  const accountRequiredAssertionPaths = new Set([
    `${roomBase}/activation`,
    `${roomBase}/owner-recovery`,
    `${roomBase}/owner-transfer`,
  ]);
  const accountLinkAssertionPaths = new Set([
    ...accountRequiredAssertionPaths,
    `${roomBase}/sessions`,
    `${roomBase}/sessions/current/account`,
  ]);
  const accountLeaseAssertionPath = `${roomBase}/sessions/current/account/lease`;
  const accountRequired = accountRequiredAssertionPaths.has(upstreamPath);
  const activationPath = upstreamPath === `${roomBase}/activation`;
  const ownershipTransferPath = upstreamPath === `${roomBase}/owner-transfer`;
  let accountAssertionContext: { accountId: string; roomGeneration: number } | null = null;
  if (accountLinkAssertionPaths.has(upstreamPath) || upstreamPath === accountLeaseAssertionPath) {
    let recordedRoomGeneration = null;
    const assertionSecret = String(env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET || '');
    if (
      accountRequired &&
      (!isAccountAuthConfigured(env) || assertionSecret.length < 32 || !getAdminDb(env)?.prepare)
    ) {
      return json({ error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE' }, 503);
    }
    try {
      const account = await resolveAccountSession(request, env, {
        includeStatsScope: activationPath,
      });
      if (accountRequired && (!account?.profileComplete || !account.nickname)) {
        return json({ error: 'ACCOUNT_SESSION_REQUIRED' }, 401);
      }
      if (activationPath) {
        const expectedScope = request.headers.get(ACCOUNT_EXPECTED_SCOPE_HEADER);
        if (
          !expectedScope ||
          !ACCOUNT_STATS_SCOPE_RE.test(expectedScope) ||
          !account?.statsScope ||
          !constantTimeEqual(expectedScope, account.statsScope)
        ) {
          // Check the confirmation before grant admission, the account reverse
          // index, or the first room mutation. A cookie replaced in another tab
          // must return to account confirmation, including cached old clients.
          return json({ error: 'ACCOUNT_SESSION_CHANGED' }, 409);
        }
      }
      if (account?.profileComplete && account.nickname && assertionSecret.length >= 32) {
        // A lease renewal skips the reverse-index write because the exact
        // physical session is already linked downstream, but it still resolves
        // the current immutable room generation so a recycled public code can
        // never turn an old account assertion into authority in its successor.
        const roomLink = ownershipTransferPath
          ? await preflightOwnershipTransferAccountLink(env, roomCode)
          : await preflightRegisteredProRoomAccountLink(env, roomCode);
        if (roomLink === 'ROOM_SUSPENDED') return json({ error: roomLink }, 423);
        if (roomLink) {
          if (activationPath) {
            const grantAuthorized = await authorizeProGrantActivation(env, {
              accountId: account.accountId,
              roomCode,
              roomGeneration: roomLink.roomGeneration,
            });
            if (!grantAuthorized) {
              return json({ error: 'ACCOUNT_PRO_ROOM_LIMIT_REACHED' }, 409);
            }
          }
          const assertion = await createAccountAssertion(
            {
              accountId: account.accountId,
              nickname: account.nickname,
              roomCode,
              roomGeneration: roomLink.roomGeneration,
              audience: ACCOUNT_ASSERTION_AUDIENCE_PRO_ROOM,
            },
            assertionSecret,
          );
          if (!assertion) throw new Error('PRO_ACCOUNT_ASSERTION_UNAVAILABLE');
          if (assertion && upstreamPath !== accountLeaseAssertionPath) {
            const confirmedRoomLink = ownershipTransferPath
              ? await preflightOwnershipTransferAccountLink(env, roomCode)
              : await preflightRegisteredProRoomAccountLink(env, roomCode);
            if (
              confirmedRoomLink === 'ROOM_SUSPENDED' ||
              confirmedRoomLink?.roomGeneration !== roomLink.roomGeneration
            ) {
              throw new Error('PRO_ACCOUNT_LINK_CHANGED');
            }
            if (!ownershipTransferPath) {
              // Ordinary activation/session routes can persist account
              // authority in their first downstream call, so record the
              // conservative cleanup edge before forwarding. Owner transfer
              // is different: PREPARE verifies a bearer claim but grants no
              // active target authority, so its edge is deferred until a
              // successful validated PREPARE to prevent invalid claims from
              // exhausting an account's 1,000-edge budget.
              const linked = await recordAccountProRoomLink(
                env,
                account.accountId,
                roomCode,
                Date.now(),
                roomLink.roomGeneration,
              );
              if (!linked) throw new Error('PRO_ACCOUNT_LINK_UNAVAILABLE');
              recordedRoomGeneration = roomLink.roomGeneration;
              const confirmedAfterWrite = await preflightRegisteredProRoomAccountLink(
                env,
                roomCode,
              );
              if (confirmedAfterWrite?.roomGeneration !== roomLink.roomGeneration) {
                throw new Error('PRO_ACCOUNT_LINK_CHANGED');
              }
            }
          }
          headers.set(ACCOUNT_ASSERTION_HEADER, assertion);
          accountAssertionContext = {
            accountId: account.accountId,
            roomGeneration: roomLink.roomGeneration,
          };
        } else if (accountRequired) {
          return json({ error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE' }, 503);
        }
      }
    } catch (error) {
      console.warn('[AccountAuth] PRO assertion unavailable', {
        accountRequired,
        errorClass: logErrorClass(error),
      });
      if (isProRoomGeneration(recordedRoomGeneration)) {
        await repairUnforwardedAccountProRoomLink(env, roomCode, recordedRoomGeneration);
      }
      // A lease renewal forwarded without its assertion reads as a sign-out in
      // the room. A failed read is not one: say so, and the App keeps the rest
      // of its lease and asks again.
      if (accountRequired || upstreamPath === accountLeaseAssertionPath) {
        return json({ error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE' }, 503);
      }
      // PIN sessions keep optional account linking. An identity-store outage
      // must not turn an otherwise valid PIN into a playback outage.
    }
    if (accountRequired && !accountAssertionContext) {
      return json({ error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE' }, 503);
    }
  }
  const cookies = forwardedProRoomCookies(headers.get('Cookie'), roomCode);
  if (cookies) headers.set('Cookie', cookies);
  else headers.delete('Cookie');

  if (ownershipTransferPath) {
    if (!accountAssertionContext) {
      return json({ error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE' }, 503);
    }
    return handleProRoomOwnershipTransferSaga({
      request,
      env,
      roomCode,
      roomGeneration: accountAssertionContext.roomGeneration,
      targetAccountId: accountAssertionContext.accountId,
      headers,
      body: bufferedMutationBody,
    });
  }

  const upstreamUrl = new URL(upstreamPath, PRO_ROOM_UPSTREAM_ORIGIN);
  upstreamUrl.search = url.search;
  const upstreamInit: RequestInit = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (bufferedMutationBody !== null) {
      upstreamInit.body = new Uint8Array(bufferedMutationBody).buffer;
    }
  }
  const diagnosticOperation = upstreamPath.endsWith('/sessions')
    ? 'sessions'
    : upstreamPath.endsWith('/heartbeat')
      ? 'heartbeat'
      : upstreamPath.endsWith('/presence/enter')
        ? 'presence_enter'
        : upstreamPath.endsWith('/presence/close')
          ? 'presence_close'
          : upstreamPath === roomBase + '/media/reservations'
            ? 'media_reserve'
            : /^\/media\/[A-Za-z0-9_-]{16,128}\/complete$/.test(upstreamPath.slice(roomBase.length))
              ? 'media_complete'
              : 'other';
  const reportUpstreamFailure = (
    reason: 'response_timeout' | 'body_timeout' | 'fetch' | 'body' | 'response',
  ) => {
    const timeout = reason === 'response_timeout' || reason === 'body_timeout';
    reportProRoomFrontDiagnostic(
      { scope: 'app', roomCode },
      timeout ? 'upstream_timeout' : 'upstream_failure',
      {
        operation: diagnosticOperation,
        reason:
          reason === 'response_timeout' ? 'response' : reason === 'body_timeout' ? 'body' : reason,
        status: 502,
      },
    );
  };
  let upstream;
  try {
    upstream = await fetchServiceBindingResponse(
      (boundedRequest) => proRoomPublicApi.fetch(boundedRequest),
      new Request(upstreamUrl, upstreamInit),
      PRO_ROOM_SERVICE_RESPONSE_MAX_BYTES,
      request.method === 'POST' && diagnosticOperation === 'media_complete'
        ? PRO_ROOM_MEDIA_COMPLETE_TIMEOUT_MS
        : PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS,
      reportUpstreamFailure,
    );
  } catch {
    reportUpstreamFailure('fetch');
    return json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 502, { 'Cache-Control': 'no-store' });
  }
  if (!upstream || !isValidUtf8(upstream.bytes)) {
    if (upstream) reportUpstreamFailure('body');
    return json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 502, { 'Cache-Control': 'no-store' });
  }
  const response = bufferedServiceResponse(
    upstream.response,
    upstream.bytes,
    request.method === 'HEAD',
  );
  if (response.ok && activationPath && accountAssertionContext) {
    await finalizeProGrantActivation(env, {
      accountId: accountAssertionContext.accountId,
      roomCode,
      roomGeneration: accountAssertionContext.roomGeneration,
    }).catch(() => false);
  }
  return withFacadeProRoomCookies(response, roomCode);
}

function cancelBodyReader(reader: ReadableStreamDefaultReader<Uint8Array>, reason: unknown) {
  try {
    Promise.resolve(reader?.cancel(reason)).catch(() => {});
  } catch {
    // Cancellation is best-effort and must never delay the bounded response.
  }
}

type BodyReadStopOutcome = { kind: 'timeout' | 'aborted' };
type BodyReadOutcome =
  | { kind: 'read'; value: ReadableStreamReadResult<Uint8Array> }
  | { kind: 'invalid' }
  | BodyReadStopOutcome;

async function readBodyBytesLimited(
  request: Request,
  maxBytes: number,
  timeoutMs: number,
): Promise<BodyReadResult> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null) {
    const normalized = contentLength.trim();
    if (!/^\d+$/.test(normalized)) return { error: 'invalid' };
    if (Number(normalized) > maxBytes) return { error: 'too-large' };
  }
  if (!request.body) return { body: null };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let stop: (outcome: BodyReadStopOutcome) => void = () => undefined;
  const stopped = new Promise<BodyReadStopOutcome>((resolve) => {
    stop = resolve;
  });
  const timeout = setTimeout(() => {
    stop({ kind: 'timeout' });
    cancelBodyReader(reader, 'REQUEST_BODY_TIMEOUT');
  }, timeoutMs);
  const abort = () => {
    stop({ kind: 'aborted' });
    cancelBodyReader(reader, request.signal.reason);
  };
  if (request.signal.aborted) abort();
  else request.signal.addEventListener('abort', abort, { once: true });

  try {
    while (true) {
      const outcome: BodyReadOutcome = await Promise.race([
        reader.read().then(
          (value): BodyReadOutcome => ({ kind: 'read', value }),
          (): BodyReadOutcome => ({ kind: 'invalid' }),
        ),
        stopped,
      ]);
      if (outcome.kind !== 'read') return { error: outcome.kind };
      if (outcome.value.done) break;
      const bytes = outcome.value.value;
      if (!(bytes instanceof Uint8Array)) return { error: 'invalid' };
      totalBytes += bytes.byteLength;
      if (totalBytes > maxBytes) {
        cancelBodyReader(reader, 'REQUEST_BODY_TOO_LARGE');
        return { error: 'too-large' };
      }
      chunks.push(bytes);
    }
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener('abort', abort);
    // A deliberately stalled stream may still own an unsettled read when the
    // deadline wins. Cancellation is best-effort for custom/host streams, and
    // releaseLock() is allowed to throw while that read remains pending. The
    // facade response must still deterministically be the bounded 408.
    try {
      reader.releaseLock();
    } catch {
      /* pending non-cooperative stream read */
    }
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body };
}

async function readJsonBodyLimited(
  request: Request,
  maxBytes: number,
): Promise<JsonBodyReadResult> {
  const result = await readBodyBytesLimited(request, maxBytes, PUBLIC_JSON_BODY_TIMEOUT_MS);
  if (result.error) return result;
  const bodyBytes = result.body;
  if (!(bodyBytes instanceof Uint8Array) || bodyBytes.byteLength === 0) {
    return { error: 'invalid' };
  }
  try {
    const value: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bodyBytes),
    );
    return { value };
  } catch {
    return { error: 'invalid' };
  }
}

function jsonBodyError(result: JsonBodyReadResult, headers: HeadersInit = {}) {
  if (result.error === 'too-large') {
    return json({ error: 'Request body too large' }, 413, headers);
  }
  if (result.error === 'timeout') {
    return json({ error: 'Request body timed out' }, 408, headers);
  }
  return json({ error: 'Invalid JSON body' }, 400, headers);
}

function withSecurityHeaders(
  response: Response,
  extraHeaders: Headers | Record<string, string | null> = {},
) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  // Object.entries(new Headers()) is empty in the original JavaScript runtime.
  // Keep that behavior for callers that redundantly pass the response Headers.
  const extraEntries = extraHeaders instanceof Headers ? [] : Object.entries(extraHeaders);
  for (const [name, value] of extraEntries) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  const contentType = headers.get('Content-Type') || '';
  if (/^text\/html(?:\s*;|$)/i.test(contentType) && !/;\s*charset=/i.test(contentType)) {
    headers.set('Content-Type', `${contentType.trim().replace(/;\s*$/, '')}; charset=utf-8`);
  }
  headers.delete('Content-Length');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function normalizeCorsOrigin(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.origin;
  } catch {
    return '';
  }
}

function configuredTrustedOrigins(env: AppEnv) {
  const raw = env.TRUSTED_CORS_ORIGINS || env.CORS_ALLOWED_ORIGINS || '';
  if (typeof raw !== 'string' || !raw.trim()) return new Set();
  return new Set(
    raw
      .split(/[\s,]+/)
      .map(normalizeCorsOrigin)
      .filter(Boolean),
  );
}

function isConfiguredTrustedOrigin(origin: string, env: AppEnv) {
  const normalizedOrigin = normalizeCorsOrigin(origin);
  if (!normalizedOrigin) return false;
  return configuredTrustedOrigins(env).has(normalizedOrigin);
}

function trustedCors(
  request: Request,
  methods: string,
  env: AppEnv,
  options: { allowInferred?: boolean } = {},
): { isTrusted: boolean; sameOriginInferred: boolean; headers: Record<string, string> } {
  const origin = request.headers.get('Origin') || '';
  const host = request.headers.get('Host') || '';
  const fetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  const trustedPatterns = [
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
    /^https:\/\/musixquare\.com$/i,
    /^https:\/\/[^/]*\.musixquare\.com$/i,
  ];

  const sameOrigin = Boolean(
    origin && (origin === `https://${host}` || origin === `http://${host}`),
  );
  const browserSameOrigin = fetchSite === 'same-origin';
  const sameOriginInferred =
    !origin &&
    !fetchSite &&
    (host === 'musixquare.com' || host.endsWith('.musixquare.com') || host.startsWith('localhost'));
  // Host-only inference is not authentication. Capability endpoints accept it
  // only as a WebView routing/CORS signal; Turnstile or the signed proof-of-work
  // challenge remains mandatory for minting a token.
  const isTrusted =
    sameOrigin ||
    browserSameOrigin ||
    (options.allowInferred && sameOriginInferred) ||
    trustedPatterns.some((pattern) => pattern.test(origin)) ||
    isConfiguredTrustedOrigin(origin, env);
  const allowOrigin = isTrusted ? origin : '';
  const headers: Record<string, string> = allowOrigin
    ? {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': methods,
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-MXQR-Capability',
        Vary: 'Origin',
      }
    : {};

  return {
    isTrusted: Boolean(isTrusted),
    sameOriginInferred,
    headers,
  };
}

function getClientIp(request: Request) {
  return (
    request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown'
  );
}

// Best-effort per-IP limiter for local/authentication endpoints. Paid
// Cloudflare and YouTube resources use the atomic service-control limiter
// below; this Cache API path is not a hard quota.
async function checkRateLimit(
  request: Request,
  endpoint: string,
  limit: number = 60,
  windowSec: number = 60,
  identityOverride = '',
) {
  // Graceful bypass if the runtime doesn't expose Cache API (e.g. jsdom unit
  // tests that invoke the worker directly). Production Cloudflare workers
  // always have `caches.default`.
  const cache = getAppDefaultCache();
  if (!cache) return true;

  const identity = identityOverride || getClientIp(request);
  const window = Math.floor(Date.now() / (windowSec * 1000));
  // Use a synthetic cache URL so the key is opaque to upstream caches.
  const cacheKey = new Request(
    `https://ratelimit.internal/${encodeURIComponent(endpoint)}/${encodeURIComponent(identity)}/${window}`,
    { method: 'GET' },
  );
  let count = 0;
  try {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const txt = await cached.text();
      const n = Number.parseInt(txt, 10);
      if (Number.isFinite(n) && n >= 0) count = n;
    }
  } catch {
    /* cache miss treated as 0 */
  }

  if (count >= limit) return false;

  const nextCount = count + 1;
  try {
    await cache.put(
      cacheKey,
      new Response(String(nextCount), {
        headers: { 'Cache-Control': `public, max-age=${windowSec * 2}` },
      }),
    );
  } catch {
    /* best-effort */
  }
  return true;
}

async function checkPaidRateLimit(
  request: Request,
  env: AppEnv,
  endpoint: string,
  limit: number = 60,
  windowSec: number = 60,
  identityOverride = '',
  options: { identityIsPseudonymous?: boolean } = {},
) {
  // Direct unit/local runtimes intentionally omit every production binding.
  // Production Workers expose Cache API, so a missing atomic binding there is
  // fail-closed instead of silently falling back to the stale Cache counter.
  if (!env?.MUSIXQUARE_SERVICE_CONTROL) {
    if (!getAppDefaultCache()) {
      return {
        status: 'ok',
        allowed: await checkRateLimit(request, endpoint, limit, windowSec, identityOverride),
        retryAfterSeconds: 0,
      };
    }
    return { status: 'unavailable' };
  }

  const identity = identityOverride || getClientIp(request);
  const secret = getCapabilitySecret(env);
  const digest = options.identityIsPseudonymous
    ? identity
    : secret
      ? await hmacSha256(secret, `paid-rate:${identity}`)
      : bytesToBase64Url(await sha256Bytes(`paid-rate:${identity}`));
  return consumeAbuseRateLimit(env, {
    scope: `app-${endpoint}`,
    identity: digest,
    limit,
    windowMs: windowSec * 1_000,
  });
}

async function checkPaidRateLimitPair(
  request: Request,
  env: AppEnv,
  endpoint: string,
  limit: number,
  windowSec: number,
  secondary: { identity: string; limit: number; cost?: number } | null,
  identity = getClientIp(request),
) {
  // Local/unit runtimes intentionally omit the production binding. Preserve
  // the same primary-before-secondary semantics there with the Cache helper;
  // production always uses one strongly ordered Durable Object request.
  if (!env?.MUSIXQUARE_SERVICE_CONTROL) {
    if (getAppDefaultCache()) return { status: 'unavailable' };
    const primaryAllowed = await checkRateLimit(request, endpoint, limit, windowSec, identity);
    if (!primaryAllowed) {
      return { status: 'ok', allowed: false, deniedBy: 'primary', retryAfterSeconds: 0 };
    }
    if (!secondary) {
      return { status: 'ok', allowed: true, deniedBy: null, retryAfterSeconds: 0 };
    }
    const secondaryAllowed = await checkRateLimit(
      request,
      `${endpoint}-capability`,
      secondary.limit,
      windowSec,
      secondary.identity,
    );
    return {
      status: 'ok',
      allowed: secondaryAllowed,
      deniedBy: secondaryAllowed ? null : 'secondary',
      retryAfterSeconds: 0,
    };
  }

  const secret = getCapabilitySecret(env);
  const digest = secret
    ? await hmacSha256(secret, `paid-rate:${identity}`)
    : bytesToBase64Url(await sha256Bytes(`paid-rate:${identity}`));
  return consumeAbuseRateLimitPair(env, {
    scope: `app-${endpoint}`,
    identity: digest,
    limit,
    windowMs: windowSec * 1_000,
    secondary,
  });
}

function rateLimitResponse(headers: HeadersInit = {}, retryAfterSeconds: number = 60) {
  const responseHeaders: Record<string, string> = {};
  new Headers(headers).forEach((value, name) => {
    responseHeaders[name] = value;
  });
  responseHeaders['Retry-After'] = String(Math.max(1, retryAfterSeconds));
  return json({ error: 'Too Many Requests' }, 429, responseHeaders);
}

function rateLimitUnavailableResponse(headers: HeadersInit = {}) {
  // Every paid route stops here together while the limiter does not answer.
  warnOncePerMinute('[Rate limit] limiter unavailable');
  return json({ error: 'RATE_LIMIT_UNAVAILABLE' }, 503, headers);
}

function getTurnstileSiteKey(env: AppEnv) {
  return env.TURNSTILE_SITE_KEY || env.CLOUDFLARE_TURNSTILE_SITE_KEY || '';
}

function getTurnstileSecret(env: AppEnv) {
  return env.TURNSTILE_SECRET_KEY || env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '';
}

function isTurnstileDisabled(env: AppEnv) {
  const raw = String(
    env.MXQR_TURNSTILE_DISABLED ?? env.TURNSTILE_DISABLED ?? env.DISABLE_TURNSTILE ?? 'false',
  )
    .trim()
    .toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function isTurnstileConfigured(env: AppEnv) {
  if (isTurnstileDisabled(env)) return false;
  return !!(getTurnstileSiteKey(env) && getTurnstileSecret(env));
}

function normalizeHostname(value: string) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const trimmed = value.trim().toLowerCase();
  try {
    const parsed = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`);
    return parsed.hostname.replace(/^\*\./, '');
  } catch {
    return trimmed.replace(/^\*\./, '').replace(/[^a-z0-9.-]/g, '');
  }
}

function configuredTurnstileHostnames(env: AppEnv) {
  const raw = env.MXQR_TURNSTILE_ALLOWED_HOSTNAMES || env.TURNSTILE_ALLOWED_HOSTNAMES || '';
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(/[\s,]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function hostnameMatchesRule(hostname: string, rule: string) {
  const normalizedHostname = normalizeHostname(hostname);
  const normalizedRule = normalizeHostname(rule);
  if (!normalizedHostname || !normalizedRule) return false;
  if (normalizedHostname === normalizedRule) return true;
  return rule.trim().startsWith('*.') && normalizedHostname.endsWith(`.${normalizedRule}`);
}

function isAllowedTurnstileHostname(hostname: string, env: AppEnv) {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;

  const configured = configuredTurnstileHostnames(env);
  if (configured.length > 0) {
    return configured.some((rule) => hostnameMatchesRule(normalized, rule));
  }

  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === 'musixquare.com' ||
    normalized === 'www.musixquare.com' ||
    normalized.endsWith('.musixquare.com')
  );
}

function allowUnguardedPaidApis(env: AppEnv) {
  const raw = String(env.MXQR_ALLOW_UNGUARDED_PAID_APIS ?? env.ALLOW_UNGUARDED_PAID_APIS ?? 'false')
    .trim()
    .toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function boundedCapabilityInteger(
  raw: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const parsed = Number.parseInt(raw || '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function isTruthyConfigValue(value: string) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function getCapabilitySecret(env: AppEnv) {
  const secret = String(
    env.MXQR_CAPABILITY_SECRET || env.CAPABILITY_HMAC_SECRET || env.CAPABILITY_SECRET || '',
  );
  return secret.length >= HMAC_SECRET_MIN_LENGTH ? secret : '';
}

function hasInvalidCapabilitySecret(env: AppEnv) {
  const secret = String(
    env.MXQR_CAPABILITY_SECRET || env.CAPABILITY_HMAC_SECRET || env.CAPABILITY_SECRET || '',
  );
  return secret.length > 0 && secret.length < HMAC_SECRET_MIN_LENGTH;
}

function isCapabilityAuthEnabled(env: AppEnv) {
  return !!getCapabilitySecret(env);
}

function parseCapabilityTtl(env: AppEnv) {
  return boundedCapabilityInteger(
    env.MXQR_CAPABILITY_TTL || env.CAPABILITY_TTL,
    CAPABILITY_TOKEN_TTL_DEFAULT,
    CAPABILITY_TOKEN_TTL_MIN,
    CAPABILITY_TOKEN_TTL_MAX,
  );
}

function parseCapabilityPowDifficulty(env: AppEnv, fallback = CAPABILITY_POW_DIFFICULTY_DEFAULT) {
  return boundedCapabilityInteger(
    env.MXQR_CAPABILITY_POW_DIFFICULTY || env.CAPABILITY_POW_DIFFICULTY,
    fallback,
    CAPABILITY_POW_DIFFICULTY_MIN,
    CAPABILITY_POW_DIFFICULTY_MAX,
  );
}

function parseCapabilityPowTtl(env: AppEnv) {
  return boundedCapabilityInteger(
    env.MXQR_CAPABILITY_POW_TTL || env.CAPABILITY_POW_TTL,
    CAPABILITY_POW_TTL_DEFAULT,
    CAPABILITY_POW_TTL_MIN,
    CAPABILITY_POW_TTL_MAX,
  );
}

function isCapabilityPowAdaptiveEnabled(env: AppEnv) {
  return isTruthyConfigValue(env.MXQR_CAPABILITY_POW_ADAPTIVE_ENABLED || '');
}

function parseCapabilityPowMaxDifficulty(env: AppEnv, baselineDifficulty: number) {
  if (!isCapabilityPowAdaptiveEnabled(env)) return baselineDifficulty;
  const fallback = Math.min(
    CAPABILITY_POW_DIFFICULTY_MAX,
    baselineDifficulty + CAPABILITY_POW_ADAPTIVE_MAX_DELTA_DEFAULT,
  );
  return boundedCapabilityInteger(
    env.MXQR_CAPABILITY_POW_ADAPTIVE_MAX_DIFFICULTY,
    fallback,
    baselineDifficulty,
    CAPABILITY_POW_DIFFICULTY_MAX,
  );
}

function parseRequestedScopes(value: unknown) {
  if (!Array.isArray(value)) return [];
  const scopes: string[] = [];
  for (const scope of value) {
    if (typeof scope === 'string' && CAPABILITY_SCOPES.has(scope) && !scopes.includes(scope)) {
      scopes.push(scope);
    }
  }
  return scopes.sort();
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function stringToBase64Url(value: string) {
  return bytesToBase64Url(new TextEncoder().encode(value));
}

function base64UrlToString(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
}

function constantTimeEqual(a: string, b: string) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function hmacSha256(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(signature));
}

async function sha256Bytes(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

function randomNonce(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

function hasLeadingZeroBits(bytes: Uint8Array, difficulty: number) {
  let remaining = difficulty;
  for (const byte of bytes) {
    if (remaining <= 0) return true;
    const bits = Math.min(8, remaining);
    if ((byte & (0xff << (8 - bits))) !== 0) return false;
    remaining -= bits;
  }
  return remaining <= 0;
}

async function capabilityIpHash(secret: string, request: Request) {
  return hmacSha256(secret, `ip:${getClientIp(request)}`);
}

/**
 * Consume one location-local Cloudflare Rate Limiting binding event. The room
 * and general bindings have independent namespaces and fixed 150/60s and
 * 15/60s limits in wrangler.app.toml. Cloudflare updates these eventually
 * consistent counters asynchronously in the serving location, so awaiting
 * limit() does not wait on a network request. The signal is friction only: a
 * missing/malformed/throwing binding falls back to the reviewed baseline while
 * paid endpoints retain their independent fail-closed atomic cost caps.
 */
async function consumeCapabilityPowPressure(
  request: Request,
  env: AppEnv,
  { roomBurst = false, baselineDifficulty = CAPABILITY_POW_DIFFICULTY_DEFAULT } = {},
) {
  const runtimeEnv = env || {};
  const maximumDifficulty = parseCapabilityPowMaxDifficulty(runtimeEnv, baselineDifficulty);
  if (!isCapabilityPowAdaptiveEnabled(runtimeEnv) || maximumDifficulty <= baselineDifficulty) {
    return {
      status: 'disabled',
      exceeded: false,
      difficulty: baselineDifficulty,
    };
  }
  const bindingName = roomBurst
    ? CAPABILITY_POW_ROOM_PRESSURE_BINDING
    : CAPABILITY_POW_GENERAL_PRESSURE_BINDING;
  const binding = runtimeEnv[bindingName];
  const secret = getCapabilitySecret(runtimeEnv);
  if (!secret || !binding || typeof binding.limit !== 'function') {
    return {
      status: 'fallback',
      exceeded: false,
      difficulty: baselineDifficulty,
    };
  }
  try {
    const result = await binding.limit({ key: await capabilityIpHash(secret, request) });
    if (!result || typeof result.success !== 'boolean') {
      return {
        status: 'fallback',
        exceeded: false,
        difficulty: baselineDifficulty,
      };
    }
    return {
      status: 'ok',
      exceeded: !result.success,
      difficulty: result.success ? baselineDifficulty : maximumDifficulty,
    };
  } catch {
    return {
      status: 'fallback',
      exceeded: false,
      difficulty: baselineDifficulty,
    };
  }
}

/**
 * The admission counter and pressure binding for one scope set. What a device
 * needs to enter a room gets the room-sized allowance. A device on the Standard
 * signaling fallback also mints the ordinary room bundle, so its two mints
 * count on separate keys and neither halves the other's allowance.
 */
function capabilityAdmission(scopes: readonly string[]) {
  if (scopes.includes('realtime') || scopes.includes('turn')) {
    return { keySuffix: '-room', limit: ROOM_BURST_CAPABILITY_LIMIT, roomBurst: true };
  }
  if (scopes.includes('standard-signaling')) {
    return { keySuffix: '-signaling', limit: ROOM_BURST_CAPABILITY_LIMIT, roomBurst: true };
  }
  return { keySuffix: '', limit: GENERAL_CAPABILITY_LIMIT, roomBurst: false };
}

async function createCapabilityPowChallenge(
  scopes: string[],
  request: Request,
  env: AppEnv,
  difficulty: number = parseCapabilityPowDifficulty(env),
) {
  const secret = getCapabilitySecret(env);
  const now = Math.floor(Date.now() / 1000);
  const baselineDifficulty = parseCapabilityPowDifficulty(env);
  const maximumDifficulty = parseCapabilityPowMaxDifficulty(env, baselineDifficulty);
  const resolvedDifficulty =
    Number.isSafeInteger(difficulty) &&
    difficulty >= baselineDifficulty &&
    difficulty <= maximumDifficulty
      ? difficulty
      : baselineDifficulty;
  const payload = {
    v: 1,
    scopes,
    iat: now,
    exp: now + parseCapabilityPowTtl(env),
    ip: await capabilityIpHash(secret, request),
    difficulty: resolvedDifficulty,
    capabilityTtl: parseCapabilityTtl(env),
    nonce: randomNonce(),
  };
  const payloadPart = stringToBase64Url(JSON.stringify(payload));
  const signature = await hmacSha256(secret, `capability-pow:${payloadPart}`);
  return {
    challenge: `${payloadPart}.${signature}`,
    difficulty: payload.difficulty,
    expiresAt: payload.exp,
    algorithm: 'sha256-leading-zero-bits',
  };
}

async function verifyCapabilityPowProof(
  proof: unknown,
  scopes: string[],
  request: Request,
  env: AppEnv,
  baselineDifficulty = parseCapabilityPowDifficulty(env),
) {
  if (!isJsonObject(proof)) return null;
  const challenge = typeof proof.challenge === 'string' ? proof.challenge : '';
  const solution = typeof proof.solution === 'string' ? proof.solution : '';
  if (!challenge || !/^\d{1,20}$/.test(solution)) return null;

  const parts = challenge.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const secret = getCapabilitySecret(env);
  const expectedSignature = await hmacSha256(secret, `capability-pow:${parts[0]}`);
  if (!constantTimeEqual(expectedSignature, parts[1])) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(base64UrlToString(parts[0]));
  } catch {
    return null;
  }

  if (!isJsonObject(payload)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (payload?.v !== 1) return null;
  if (!Array.isArray(payload.scopes) || JSON.stringify(payload.scopes) !== JSON.stringify(scopes)) {
    return null;
  }
  if (typeof payload.iat !== 'number' || payload.iat > now + 60) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= now) return null;
  if (payload.exp - payload.iat !== parseCapabilityPowTtl(env)) return null;
  const maximumDifficulty = parseCapabilityPowMaxDifficulty(env, baselineDifficulty);
  if (
    typeof payload.difficulty !== 'number' ||
    !Number.isSafeInteger(payload.difficulty) ||
    payload.difficulty < baselineDifficulty ||
    payload.difficulty > maximumDifficulty
  ) {
    return null;
  }
  if (payload.capabilityTtl !== parseCapabilityTtl(env)) return null;
  if (typeof payload.nonce !== 'string' || !payload.nonce) return null;

  const expectedIp = await capabilityIpHash(secret, request);
  if (!constantTimeEqual(String(payload.ip || ''), expectedIp)) return null;

  const digest = await sha256Bytes(`${CAPABILITY_PROOF_PREFIX}${challenge}:${solution}`);
  if (!hasLeadingZeroBits(digest, payload.difficulty)) return null;
  return payload;
}

function readCapabilityToken(request: Request) {
  const headerToken = request.headers.get('X-MXQR-Capability') || '';
  if (headerToken) return headerToken.trim();
  const authorization = request.headers.get('Authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? '';
}

async function createCapabilityToken(
  scopes: string[],
  request: Request,
  env: AppEnv,
  method: string,
  anchor: { iat: number; jti?: string } | null = null,
) {
  const secret = getCapabilitySecret(env);
  const ttl = parseCapabilityTtl(env);
  const now = Math.floor(Date.now() / 1000);
  // Tokens are base64url-encoded, not encrypted. Do not embed the minting
  // method because it would disclose the active verification path.
  void method;
  const payload = {
    v: 1,
    scopes,
    iat: anchor?.iat ?? now,
    exp: (anchor?.iat ?? now) + ttl,
    ip: await capabilityIpHash(secret, request),
    ...(anchor?.jti ? { jti: anchor.jti } : {}),
  };
  const payloadPart = stringToBase64Url(JSON.stringify(payload));
  const signature = await hmacSha256(secret, payloadPart);
  return {
    token: `${payloadPart}.${signature}`,
    expiresAt: payload.exp,
    scopes,
  };
}

async function verifyCapabilityToken(
  token: string,
  request: Request,
  env: AppEnv,
  requiredScope: string,
) {
  const secret = getCapabilitySecret(env);
  if (
    !secret ||
    typeof token !== 'string' ||
    !token ||
    token.length > CAPABILITY_TOKEN_MAX_LENGTH
  ) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  if (
    !CAPABILITY_TOKEN_PAYLOAD_RE.test(parts[0]) ||
    !CAPABILITY_TOKEN_SIGNATURE_RE.test(parts[1])
  ) {
    return false;
  }

  const expectedSignature = await hmacSha256(secret, parts[0]);
  if (!constantTimeEqual(expectedSignature, parts[1])) return false;

  let payload: unknown;
  try {
    payload = JSON.parse(base64UrlToString(parts[0]));
  } catch {
    return false;
  }

  if (!isJsonObject(payload)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (payload?.v !== 1) return false;
  if (!Array.isArray(payload.scopes) || !payload.scopes.includes(requiredScope)) return false;
  if (typeof payload.iat !== 'number' || payload.iat > now + 60) return false;
  if (typeof payload.exp !== 'number' || payload.exp <= now) return false;

  const expectedIp = await capabilityIpHash(secret, request);
  return constantTimeEqual(String(payload.ip || ''), expectedIp);
}

function isValidRealtimeSessionId(value: unknown) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= REALTIME_SESSION_ID_MAX_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

async function createRealtimeSessionCapability(
  sessionId: string,
  appId: string,
  appSecret: string,
) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    sid: sessionId,
    app: appId,
    iat: now,
    exp: now + REALTIME_SESSION_CAPABILITY_TTL,
    nonce: randomNonce(),
  };
  const payloadPart = stringToBase64Url(JSON.stringify(payload));
  const signature = await hmacSha256(appSecret, `realtime-session:${payloadPart}`);
  return `${payloadPart}.${signature}`;
}

async function verifyRealtimeSessionCapability(
  token: string,
  sessionId: string,
  appId: string,
  appSecret: string,
) {
  if (
    typeof token !== 'string' ||
    !token ||
    token.length > REALTIME_SESSION_CAPABILITY_MAX_LENGTH
  ) {
    return false;
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const expectedSignature = await hmacSha256(appSecret, `realtime-session:${parts[0]}`);
  if (!constantTimeEqual(expectedSignature, parts[1])) return false;

  let payload;
  try {
    payload = JSON.parse(base64UrlToString(parts[0]));
  } catch {
    return false;
  }

  const now = Math.floor(Date.now() / 1000);
  return (
    payload?.v === 1 &&
    constantTimeEqual(String(payload.sid || ''), sessionId) &&
    constantTimeEqual(String(payload.app || ''), appId) &&
    typeof payload.iat === 'number' &&
    payload.iat <= now + 60 &&
    typeof payload.exp === 'number' &&
    payload.exp > now &&
    payload.exp - payload.iat === REALTIME_SESSION_CAPABILITY_TTL &&
    typeof payload.nonce === 'string' &&
    payload.nonce.length > 0
  );
}

interface StandardSignalingBridgeCapability {
  readonly sessionId: string;
  readonly generation: string;
  readonly roomId: string;
  readonly role: 'host' | 'guest';
  readonly peerId: string;
  readonly expiresAt: number;
}

async function createStandardSignalingBridgeCapability(
  input: Omit<StandardSignalingBridgeCapability, 'expiresAt'>,
  env: AppEnv,
): Promise<{ token: string; expiresAt: number }> {
  const secret = getCapabilitySecret(env);
  if (!secret) throw new Error('STANDARD_SIGNALING_BRIDGE_SECRET_UNAVAILABLE');
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + STANDARD_SIGNALING_BRIDGE_SESSION_TTL_SECONDS;
  const payload = {
    v: 1,
    kind: 'standard-http-bridge',
    sid: input.sessionId,
    gen: input.generation,
    room: input.roomId,
    role: input.role,
    peer: input.peerId,
    iat: issuedAt,
    exp: expiresAt,
  };
  const payloadPart = stringToBase64Url(JSON.stringify(payload));
  const signature = await hmacSha256(secret, `standard-http-bridge:${payloadPart}`);
  return { token: `${payloadPart}.${signature}`, expiresAt };
}

async function verifyStandardSignalingBridgeCapability(
  token: string,
  env: AppEnv,
): Promise<StandardSignalingBridgeCapability | null> {
  const secret = getCapabilitySecret(env);
  if (
    !secret ||
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > STANDARD_SIGNALING_BRIDGE_TOKEN_MAX_LENGTH
  ) {
    return null;
  }
  const parts = token.split('.');
  if (
    parts.length !== 2 ||
    !parts[0] ||
    !parts[1] ||
    !CAPABILITY_TOKEN_PAYLOAD_RE.test(parts[0]) ||
    !CAPABILITY_TOKEN_SIGNATURE_RE.test(parts[1])
  ) {
    return null;
  }
  const expectedSignature = await hmacSha256(secret, `standard-http-bridge:${parts[0]}`);
  if (!constantTimeEqual(expectedSignature, parts[1])) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(base64UrlToString(parts[0]));
  } catch {
    return null;
  }
  if (!isJsonObject(payload)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (
    payload.v !== 1 ||
    payload.kind !== 'standard-http-bridge' ||
    typeof payload.sid !== 'string' ||
    !STANDARD_SIGNALING_BRIDGE_SESSION_ID_RE.test(payload.sid) ||
    typeof payload.gen !== 'string' ||
    !STANDARD_SIGNALING_BRIDGE_GENERATION_RE.test(payload.gen) ||
    typeof payload.room !== 'string' ||
    !STANDARD_SIGNALING_ROOM_ID_RE.test(payload.room) ||
    (payload.role !== 'host' && payload.role !== 'guest') ||
    !isValidPeerId(payload.peer) ||
    typeof payload.iat !== 'number' ||
    !Number.isSafeInteger(payload.iat) ||
    payload.iat > now + 60 ||
    typeof payload.exp !== 'number' ||
    !Number.isSafeInteger(payload.exp) ||
    payload.exp <= now ||
    payload.exp - payload.iat !== STANDARD_SIGNALING_BRIDGE_SESSION_TTL_SECONDS
  ) {
    return null;
  }
  return {
    sessionId: payload.sid,
    generation: payload.gen,
    roomId: payload.room,
    role: payload.role,
    peerId: payload.peer,
    expiresAt: payload.exp,
  };
}

function readBearerToken(request: Request): string {
  const value = request.headers.get('Authorization') || '';
  const match = value.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  return match?.[1] ?? '';
}

function getAdminPassword(env: AppEnv) {
  // Secrets are opaque bytes-as-text. Leading/trailing whitespace is part of
  // the configured credential and must never be normalized into a different
  // password accepted by the login endpoint.
  return String(env.MXQR_ADMIN_PASSWORD || env.ADMIN_PASSWORD || '');
}

function getAdminSessionSecret(env: AppEnv) {
  return String(env.MXQR_ADMIN_SESSION_SECRET || env.ADMIN_SESSION_SECRET || '');
}

// Password guesses count per address block: a client can move freely inside
// its IPv6 /64, and each new address would start another ten attempts.
async function adminLoginRateIdentity(request: Request, env: AppEnv) {
  return hmacSha256(
    getAdminSessionSecret(env),
    `admin-login-rate:${clientAddressPrefix(getClientIp(request))}`,
  );
}

function validAdminPassword(password: string) {
  if (typeof password !== 'string' || password.length === 0) return false;
  const byteLength = new TextEncoder().encode(password).byteLength;
  return byteLength >= ADMIN_PASSWORD_MIN_BYTES && byteLength <= ADMIN_PASSWORD_MAX_BYTES;
}

function isAdminConfigured(env: AppEnv) {
  return (
    validAdminPassword(getAdminPassword(env)) &&
    getAdminSessionSecret(env).length >= HMAC_SECRET_MIN_LENGTH
  );
}

function getAdminDb(env: AppEnv) {
  return env.MUSIXQUARE_ADMIN_DB || env.ADMIN_METRICS_DB || null;
}

async function verifyAdminPassword(password: string, env: AppEnv) {
  if (!validAdminPassword(password)) return false;
  const storedPassword = getAdminPassword(env);
  return validAdminPassword(storedPassword) && constantTimeEqual(password, storedPassword);
}

function readCookies(request: Request) {
  const header = request.headers.get('Cookie') || '';
  const cookies = new Map();
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) cookies.set(name, value);
  }
  return cookies;
}

function adminCookieHeader(token: string, request: Request, maxAge = ADMIN_SESSION_TTL_SECONDS) {
  void request;
  return `${ADMIN_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAge}`;
}

function clearAdminCookieHeader(request: Request) {
  return adminCookieHeader('', request, 0);
}

async function createAdminSessionToken(env: AppEnv) {
  const now = Math.floor(Date.now() / 1000);
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  const payload = {
    v: 1,
    iat: now,
    exp: now + ADMIN_SESSION_TTL_SECONDS,
    nonce: bytesToBase64Url(random),
  };
  const payloadPart = stringToBase64Url(JSON.stringify(payload));
  const signature = await hmacSha256(
    getAdminSessionSecret(env),
    `${ADMIN_SESSION_SIGNATURE_DOMAIN}${payloadPart}`,
  );
  return `${payloadPart}.${signature}`;
}

async function verifyAdminSession(request: Request, env: AppEnv) {
  if (!isAdminConfigured(env)) return false;
  const token = readCookies(request).get(ADMIN_SESSION_COOKIE) || '';
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const expectedSignature = await hmacSha256(
    getAdminSessionSecret(env),
    `${ADMIN_SESSION_SIGNATURE_DOMAIN}${parts[0]}`,
  );
  if (!constantTimeEqual(expectedSignature, parts[1])) return false;

  let payload;
  try {
    payload = JSON.parse(base64UrlToString(parts[0]));
  } catch {
    return false;
  }

  if (!isJsonObject(payload)) return false;
  const now = Math.floor(Date.now() / 1000);
  const keys = Object.keys(payload);
  return (
    keys.length === 4 &&
    keys.includes('v') &&
    keys.includes('iat') &&
    keys.includes('exp') &&
    keys.includes('nonce') &&
    payload.v === 1 &&
    typeof payload.iat === 'number' &&
    Number.isSafeInteger(payload.iat) &&
    typeof payload.exp === 'number' &&
    Number.isSafeInteger(payload.exp) &&
    payload.iat <= now + 60 &&
    payload.exp > now &&
    payload.exp - payload.iat === ADMIN_SESSION_TTL_SECONDS &&
    typeof payload.nonce === 'string' &&
    ADMIN_SESSION_NONCE_RE.test(payload.nonce)
  );
}

function adminApiMethodAllowed(request: Request, methods: string[]) {
  if (methods.includes(request.method)) {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const contentType = String(request.headers.get('Content-Type') || '').toLowerCase();
      if (!/^application\/json(?:\s*;|$)/.test(contentType)) {
        return json({ error: 'ADMIN_JSON_REQUIRED' }, 415);
      }
      const requestOrigin = new URL(request.url).origin;
      const origin = request.headers.get('Origin') || '';
      const fetchSite = String(request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
      const sameOrigin = origin === requestOrigin || (!origin && fetchSite === 'same-origin');
      if (!sameOrigin || request.headers.get('X-MXQR-Admin-CSRF') !== '1') {
        return json({ error: 'ADMIN_CSRF_REJECTED' }, 403);
      }
    }
    return null;
  }
  return json({ error: 'METHOD_NOT_ALLOWED' }, 405, {
    Allow: methods.join(', '),
  });
}

async function handleAdminLogin(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['POST', 'OPTIONS']);
  if (methodError) return methodError;
  if (request.method === 'OPTIONS') return withSecurityHeaders(new Response(null, { status: 204 }));
  if (!isAdminConfigured(env)) return json({ error: 'ADMIN_NOT_CONFIGURED' }, 503);
  const rate = await checkPaidRateLimit(
    request,
    env,
    'admin-login',
    10,
    60,
    await adminLoginRateIdentity(request, env),
    { identityIsPseudonymous: true },
  );
  if (rate.status !== 'ok') return rateLimitUnavailableResponse({});
  if (!rate.allowed) return rateLimitResponse({}, rate.retryAfterSeconds);

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  const password = isJsonObject(body) && typeof body.password === 'string' ? body.password : '';
  if (!(await verifyAdminPassword(password, env))) {
    return json({ error: 'INVALID_PASSWORD' }, 401);
  }

  const token = await createAdminSessionToken(env);
  return json(
    {
      ok: true,
      expiresIn: ADMIN_SESSION_TTL_SECONDS,
    },
    200,
    {
      'Set-Cookie': adminCookieHeader(token, request),
    },
  );
}

async function handleAdminLogout(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  void env;
  return json({ ok: true }, 200, {
    'Set-Cookie': clearAdminCookieHeader(request),
  });
}

async function handleAdminSession(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  const authenticated = await verifyAdminSession(request, env);
  return json({
    authenticated,
    configured: isAdminConfigured(env),
    databaseConfigured: !!getAdminDb(env),
  });
}

const adminProRoomRegistryReadyByDb = new WeakMap<D1Database, Promise<boolean>>();

type AdminRegistryStatementKind = 'read' | 'write' | 'ddl' | 'other';

interface AdminRegistryObservation {
  statementCount: number;
  statementKinds: Record<AdminRegistryStatementKind, number>;
}

function adminRegistryStatementKind(sql: string): AdminRegistryStatementKind {
  const operation = String(sql || '')
    .trimStart()
    .split(/\s+/u, 1)[0]
    ?.toUpperCase();
  if (operation === 'SELECT' || operation === 'PRAGMA') return 'read';
  if (operation === 'CREATE' || operation === 'ALTER' || operation === 'DROP') return 'ddl';
  if (operation === 'INSERT' || operation === 'UPDATE' || operation === 'DELETE') return 'write';
  return 'other';
}

function observeAdminRegistryDb(db: D1Database, observation: AdminRegistryObservation) {
  const recordStatement = (kind: AdminRegistryStatementKind) => {
    observation.statementCount += 1;
    observation.statementKinds[kind] += 1;
  };
  const observeStatement = (
    statement: D1PreparedStatement,
    kind: AdminRegistryStatementKind,
  ): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property, receiver) {
        const method = Reflect.get(target, property, receiver);
        if (property === 'bind') {
          return typeof method === 'function'
            ? (...values: unknown[]) =>
                observeStatement(Reflect.apply(method, target, values), kind)
            : method;
        }
        if (
          (property === 'run' ||
            property === 'all' ||
            property === 'first' ||
            property === 'raw') &&
          typeof method === 'function'
        ) {
          return (...args: unknown[]) => {
            recordStatement(kind);
            return Reflect.apply(method, target, args);
          };
        }
        return method;
      },
    });
  return {
    prepare(sql: string) {
      return observeStatement(db.prepare(sql), adminRegistryStatementKind(sql));
    },
  };
}

function getProRoomAdminNamespace(env: AppEnv) {
  const namespace = env.PRO_ROOM_ADMIN_ROOMS;
  return namespace &&
    typeof namespace.idFromName === 'function' &&
    typeof namespace.get === 'function'
    ? namespace
    : null;
}

async function ensureAdminProRoomRegistry(db: D1Database) {
  if (!db?.prepare) return false;
  const existing = adminProRoomRegistryReadyByDb.get(db);
  if (existing) {
    // The cached check belongs to the request that started it. workerd never
    // settles it in another request once that request has ended, for example
    // when an admin client aborts its list read: every waiting request is
    // rejected instead. Await it only here; on any rejection, drop it if it is
    // still the cached one and run this request's own check below.
    try {
      return await existing;
    } catch (error) {
      if (adminProRoomRegistryReadyByDb.get(db) === existing) {
        adminProRoomRegistryReadyByDb.delete(db);
      }
      console.warn('[PRO registry] shared schema check rejected', {
        event: 'admin_pro_room_registry_shared_check_rejected',
        errorClass: d1ErrorClass(error) === 'cross_request' ? 'cross_request' : 'other',
      });
    }
  }
  const sourceDb = db;
  const startedAtMs = Date.now();
  const observation = {
    statementCount: 0,
    statementKinds: { read: 0, write: 0, ddl: 0, other: 0 },
  };
  const observeCompletion = (
    outcome: 'ready' | 'error',
    errorClass?: ReturnType<typeof d1ErrorClass>,
  ) => {
    console.info('[PRO registry] schema ensure', {
      event: 'admin_pro_room_registry_schema_ensure',
      outcome,
      durationMs: Math.max(0, Date.now() - startedAtMs),
      statementCount: observation.statementCount,
      statementKinds: observation.statementKinds,
      ...(errorClass ? { errorClass } : {}),
    });
  };
  const initialize = (async () => {
    const db = observeAdminRegistryDb(sourceDb, observation);
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_REGISTRY_TABLE} (
          room_code TEXT PRIMARY KEY NOT NULL,
          label TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'registered',
          suspension_reason TEXT,
          activation_state TEXT NOT NULL DEFAULT 'unactivated',
          room_generation INTEGER NOT NULL DEFAULT 0 CHECK (room_generation >= 0),
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
      )
      .run();
    const registryColumnStatement = db.prepare(
      `PRAGMA table_info(${ADMIN_PRO_ROOM_REGISTRY_TABLE})`,
    );
    const registryColumns =
      typeof registryColumnStatement.all === 'function'
        ? await registryColumnStatement.all<{ name: unknown }>()
        : { results: [] as { name: unknown }[] };
    if (
      !(registryColumns?.results || []).some(
        (column: { name: unknown }) => String(column?.name || '') === 'room_generation',
      )
    ) {
      try {
        await db
          .prepare(
            `ALTER TABLE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
             ADD COLUMN room_generation INTEGER NOT NULL DEFAULT 0
               CHECK (room_generation >= 0)`,
          )
          .run();
      } catch (error) {
        // Two freshly deployed isolates can observe the old schema before
        // either migration commits. The second ALTER is safe only when the
        // exact additive column already won that race.
        const message = error instanceof Error ? error.message : String(error);
        if (!/duplicate column name:\s*room_generation/i.test(message)) {
          throw error;
        }
      }
    }
    if (
      !(registryColumns?.results || []).some(
        (column: { name: unknown }) => String(column?.name || '') === 'suspension_reason',
      )
    ) {
      try {
        await db
          .prepare(
            `ALTER TABLE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
             ADD COLUMN suspension_reason TEXT`,
          )
          .run();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/duplicate column name:\s*suspension_reason/i.test(message)) {
          throw error;
        }
      }
    }
    // Every pre-reason suspended row was created by the operator endpoint.
    // Backfill before installing the strict transition triggers below.
    await db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         SET suspension_reason = 'operator_suspended'
         WHERE status = 'suspended' AND suspension_reason IS NULL`,
      )
      .run();
    await db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         SET suspension_reason = NULL
         WHERE status <> 'suspended' AND suspension_reason IS NOT NULL`,
      )
      .run();
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE} (
          room_code TEXT NOT NULL,
          room_generation INTEGER NOT NULL CHECK (room_generation >= 0),
          status TEXT NOT NULL CHECK (status = 'decommissioned'),
          decommissioned_at INTEGER NOT NULL,
          request_id TEXT,
          PRIMARY KEY (room_code, room_generation)
        )`,
      )
      .run();
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE} (
          room_code TEXT NOT NULL,
          room_generation INTEGER NOT NULL CHECK (room_generation >= 0),
          allocated_at INTEGER NOT NULL CHECK (allocated_at >= 0),
          PRIMARY KEY (room_code, room_generation)
        )`,
      )
      .run();
    await db
      .prepare(
        `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
          (room_code, room_generation, allocated_at)
         SELECT room_code, room_generation, created_at
         FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}`,
      )
      .run();
    await db
      .prepare(
        `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
          (room_code, room_generation, allocated_at)
         SELECT room_code, room_generation, decommissioned_at
         FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_allocations_no_update
         BEFORE UPDATE ON ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation allocation is immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_allocations_no_delete
         BEFORE DELETE ON ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation allocation is immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_history_no_update
         BEFORE UPDATE ON ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation history is immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_history_requires_allocation
         BEFORE INSERT ON ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
         WHEN NOT EXISTS (
           SELECT 1
           FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
           WHERE room_code = NEW.room_code
             AND room_generation = NEW.room_generation
         )
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation allocation is missing');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_no_delete
         BEFORE DELETE ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         BEGIN
           SELECT RAISE(ABORT, 'PRO room registry pointers are immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_room_code_immutable
         BEFORE UPDATE OF room_code ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN NEW.room_code <> OLD.room_code
         BEGIN
           SELECT RAISE(ABORT, 'PRO room registry code is immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_status_insert_guard
         BEFORE INSERT ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN NEW.status NOT IN (
           'registered',
           'provisioning',
           'suspended',
           'decommissioning',
           'decommissioned'
         )
         BEGIN
           SELECT RAISE(ABORT, 'Invalid PRO room registry status');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_status_transition_guard
         BEFORE UPDATE OF status, room_generation ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN NEW.status NOT IN (
             'registered',
             'provisioning',
             'suspended',
             'decommissioning',
             'decommissioned'
           )
           OR (
             NEW.room_generation = OLD.room_generation
             AND (
               (
                 OLD.status = 'decommissioning'
                 AND NEW.status NOT IN ('decommissioning', 'decommissioned')
               )
               OR (
                 OLD.status = 'decommissioned'
                 AND NEW.status <> 'decommissioned'
               )
             )
           )
           OR (
             NEW.room_generation = OLD.room_generation
             AND OLD.status <> 'decommissioned'
             AND NEW.status = 'decommissioned'
             AND (
               NOT EXISTS (
                 SELECT 1
                 FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
                 WHERE room_code = NEW.room_code
                   AND room_generation = NEW.room_generation
               )
               OR NOT EXISTS (
                 SELECT 1
                 FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
                 WHERE room_code = NEW.room_code
                   AND room_generation = NEW.room_generation
                   AND status = 'decommissioned'
               )
             )
           )
         BEGIN
           SELECT RAISE(
             ABORT,
             'Invalid PRO room registry status or terminal evidence transition'
           );
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_suspension_reason_insert_guard
         BEFORE INSERT ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN (
           NEW.status = 'suspended'
           AND (
             NEW.suspension_reason IS NULL
             OR NEW.suspension_reason NOT IN (
               'operator_suspended',
               'owner_account_deleted',
               'ownership_transfer_pending'
             )
           )
         ) OR (NEW.status <> 'suspended' AND NEW.suspension_reason IS NOT NULL)
         BEGIN
           SELECT RAISE(ABORT, 'Invalid PRO room suspension reason');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_suspension_reason_update_guard
         BEFORE UPDATE OF status, suspension_reason ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN (
           NEW.status = 'suspended'
           AND (
             NEW.suspension_reason IS NULL
             OR NEW.suspension_reason NOT IN (
               'operator_suspended',
               'owner_account_deleted',
               'ownership_transfer_pending'
             )
           )
         ) OR (NEW.status <> 'suspended' AND NEW.suspension_reason IS NOT NULL)
         BEGIN
           SELECT RAISE(ABORT, 'Invalid PRO room suspension reason');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_initial_generation_guard
         BEFORE INSERT ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN NOT EXISTS (
             SELECT 1
             FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
             WHERE room_code = NEW.room_code
           )
           AND (
             NEW.room_generation <> ${INITIAL_PRO_ROOM_GENERATION}
             OR EXISTS (
               SELECT 1
               FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
               WHERE room_code = NEW.room_code
             )
             OR EXISTS (
               SELECT 1
               FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
               WHERE room_code = NEW.room_code
             )
           )
         BEGIN
           SELECT RAISE(ABORT, 'PRO room registry repair required');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_allocate_initial_generation
         AFTER INSERT ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         BEGIN
           INSERT INTO ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
             (room_code, room_generation, allocated_at)
           VALUES (NEW.room_code, NEW.room_generation, NEW.created_at);
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE} (
          contract_version INTEGER PRIMARY KEY CHECK (contract_version = 1),
          status TEXT NOT NULL CHECK (status IN ('disabled', 'ready')),
          release_sha TEXT,
          ever_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ever_enabled IN (0, 1)),
          floor_release_sha TEXT,
          updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
          CHECK (
            (status = 'disabled' AND release_sha IS NULL)
            OR (
              status = 'ready'
              AND ever_enabled = 1
              AND length(release_sha) = 40
              AND release_sha NOT GLOB '*[^0-9a-f]*'
            )
          ),
          CHECK (
            (ever_enabled = 0 AND floor_release_sha IS NULL)
            OR (
              ever_enabled = 1
              AND length(floor_release_sha) = 40
              AND floor_release_sha NOT GLOB '*[^0-9a-f]*'
            )
          )
        )`,
      )
      .run();
    await db
      .prepare(
        `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE}
          (
            contract_version,
            status,
            release_sha,
            ever_enabled,
            floor_release_sha,
            updated_at
          )
         VALUES (
           ${ADMIN_PRO_ROOM_GENERATION_CONTRACT_VERSION},
           'disabled',
           NULL,
           0,
           NULL,
           0
         )`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_cutover_floor_immutable
         BEFORE UPDATE OF status, release_sha, ever_enabled, floor_release_sha
         ON ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE}
         WHEN (
             OLD.ever_enabled = 1
             AND (
               NEW.ever_enabled <> 1
               OR NEW.floor_release_sha IS NOT OLD.floor_release_sha
             )
           )
           OR (
             OLD.ever_enabled = 0
             AND NEW.ever_enabled = 1
             AND (
               NEW.status <> 'ready'
               OR NEW.release_sha IS NULL
               OR NEW.floor_release_sha IS NOT NEW.release_sha
               OR length(NEW.release_sha) <> 40
               OR NEW.release_sha GLOB '*[^0-9a-f]*'
             )
           )
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation rollback floor is immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_cutover_no_delete
         BEFORE DELETE ON ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE}
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation cutover is permanent');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_registry_allocate_next_generation
         BEFORE UPDATE OF room_generation ON ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         WHEN NEW.room_generation <> OLD.room_generation
         BEGIN
           SELECT CASE
             WHEN OLD.status <> 'decommissioned'
               OR NEW.status <> 'provisioning'
               OR NEW.room_generation <> OLD.room_generation + 1
               OR NEW.room_generation > ${MAX_PRO_ROOM_GENERATION}
             THEN RAISE(ABORT, 'Invalid PRO room generation transition')
           END;
           SELECT CASE
             WHEN NOT EXISTS (
               SELECT 1
               FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
               WHERE room_code = OLD.room_code
                 AND room_generation = OLD.room_generation
             )
             THEN RAISE(ABORT, 'PRO room current generation allocation is missing')
           END;
           SELECT CASE
             WHEN NOT EXISTS (
               SELECT 1
               FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
               WHERE room_code = OLD.room_code
                 AND room_generation = OLD.room_generation
                 AND status = 'decommissioned'
             )
             THEN RAISE(ABORT, 'PRO room generation history is missing')
           END;
           SELECT CASE
             WHEN NOT EXISTS (
               SELECT 1
               FROM ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE}
               WHERE contract_version = ${ADMIN_PRO_ROOM_GENERATION_CONTRACT_VERSION}
                 AND status = 'ready'
                 AND ever_enabled = 1
                 AND length(release_sha) = 40
                 AND release_sha NOT GLOB '*[^0-9a-f]*'
                 AND length(floor_release_sha) = 40
                 AND floor_release_sha NOT GLOB '*[^0-9a-f]*'
             )
             THEN RAISE(ABORT, 'PRO room generation cutover is not ready')
           END;
           INSERT INTO ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
             (room_code, room_generation, allocated_at)
           VALUES (NEW.room_code, NEW.room_generation, NEW.created_at);
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS mxqr_pro_room_generation_history_no_delete
         BEFORE DELETE ON ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
         BEGIN
           SELECT RAISE(ABORT, 'PRO room generation history is immutable');
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_AUDIT_TABLE} (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor_id TEXT NOT NULL,
          action TEXT NOT NULL,
          result TEXT NOT NULL,
          room_code TEXT NOT NULL,
          room_generation INTEGER NOT NULL DEFAULT 0 CHECK (room_generation >= 0),
          created_at INTEGER NOT NULL
        )`,
      )
      .run();
    const auditColumnStatement = db.prepare(`PRAGMA table_info(${ADMIN_PRO_ROOM_AUDIT_TABLE})`);
    const auditColumns =
      typeof auditColumnStatement.all === 'function'
        ? await auditColumnStatement.all<{ name: unknown }>()
        : { results: [] as { name: unknown }[] };
    if (
      !(auditColumns?.results || []).some(
        (column: { name: unknown }) => String(column?.name || '') === 'room_generation',
      )
    ) {
      try {
        await db
          .prepare(
            `ALTER TABLE ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             ADD COLUMN room_generation INTEGER NOT NULL DEFAULT 0
               CHECK (room_generation >= 0)`,
          )
          .run();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/duplicate column name:\s*room_generation/i.test(message)) {
          throw error;
        }
      }
    }
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_mxqr_pro_room_admin_audit_incarnation_created
         ON ${ADMIN_PRO_ROOM_AUDIT_TABLE}(room_code, room_generation, created_at)`,
      )
      .run();
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE} (
          room_code TEXT NOT NULL
            CHECK (length(room_code) = 6 AND room_code GLOB '0[0-9][0-9][0-9][0-9][0-9]'),
          room_generation INTEGER NOT NULL CHECK (room_generation >= 0),
          claim_generation INTEGER CHECK (claim_generation IS NULL OR claim_generation >= 0),
          transfer_id TEXT CHECK (
            transfer_id IS NULL OR (
            length(transfer_id) = 31
            AND substr(transfer_id, 1, 9) = 'transfer_'
            AND transfer_id NOT GLOB '*[^A-Za-z0-9_-]*'
            )
          ),
          request_id TEXT NOT NULL CHECK (
            length(request_id) BETWEEN 16 AND 64
            AND request_id NOT GLOB '*[^A-Za-z0-9_-]*'
          ),
          target_account_id TEXT NOT NULL CHECK (
            length(target_account_id) = 27
            AND substr(target_account_id, 1, 5) = 'acct_'
            AND target_account_id NOT GLOB '*[^A-Za-z0-9_-]*'
          ),
          previous_owner_account_id TEXT CHECK (
            previous_owner_account_id IS NULL
            OR (
              length(previous_owner_account_id) = 27
              AND substr(previous_owner_account_id, 1, 5) = 'acct_'
              AND previous_owner_account_id NOT GLOB '*[^A-Za-z0-9_-]*'
              AND previous_owner_account_id <> target_account_id
            )
          ),
          fence_digest TEXT CHECK (
            fence_digest IS NULL OR (
            length(fence_digest) = 43
            AND fence_digest NOT GLOB '*[^A-Za-z0-9_-]*'
            )
          ),
          state TEXT NOT NULL CHECK (state IN (
            'intent', 'prepared', 'committed', 'registry_active',
            'old_owner_edge_retired', 'verified', 'complete',
            'target_deleted', 'expired', 'superseded'
          )),
          intent_at INTEGER NOT NULL CHECK (intent_at >= 0),
          prepared_at INTEGER CHECK (prepared_at IS NULL OR prepared_at >= 0),
          expires_at INTEGER NOT NULL CHECK (
            expires_at > 0 AND (prepared_at IS NULL OR expires_at > prepared_at)
          ),
          updated_at INTEGER NOT NULL CHECK (updated_at >= intent_at),
          CHECK (
            (transfer_id IS NULL AND claim_generation IS NULL
             AND previous_owner_account_id IS NULL
             AND fence_digest IS NULL AND prepared_at IS NULL
             AND state IN ('intent', 'expired', 'superseded'))
            OR
            (transfer_id IS NOT NULL AND claim_generation IS NOT NULL
             AND fence_digest IS NOT NULL AND prepared_at IS NOT NULL
             AND state <> 'intent')
          ),
          PRIMARY KEY (room_code, room_generation, request_id)
        )`,
      )
      .run();
    await db
      .prepare(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_mxqr_pro_room_owner_transfer_sagas_txn
         ON ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
           (room_code, room_generation, transfer_id)
         WHERE transfer_id IS NOT NULL`,
      )
      .run();
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_mxqr_pro_room_owner_transfer_sagas_state_updated
         ON ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
           (state, updated_at, room_code, room_generation)`,
      )
      .run();
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE} (
          room_code TEXT NOT NULL
            CHECK (length(room_code) = 6 AND room_code GLOB '0[0-9][0-9][0-9][0-9][0-9]'),
          room_generation INTEGER NOT NULL CHECK (room_generation >= 0),
          claim_generation INTEGER NOT NULL CHECK (claim_generation >= 0),
          target_account_id TEXT NOT NULL CHECK (
            length(target_account_id) = 27
            AND substr(target_account_id, 1, 5) = 'acct_'
            AND target_account_id NOT GLOB '*[^A-Za-z0-9_-]*'
          ),
          transfer_id TEXT CHECK (
            transfer_id IS NULL
            OR (
              length(transfer_id) = 31
              AND substr(transfer_id, 1, 9) = 'transfer_'
              AND transfer_id NOT GLOB '*[^A-Za-z0-9_-]*'
            )
          ),
          request_id TEXT CHECK (
            request_id IS NULL
            OR (
              length(request_id) BETWEEN 16 AND 64
              AND request_id NOT GLOB '*[^A-Za-z0-9_-]*'
            )
          ),
          state TEXT NOT NULL CHECK (state IN ('issued', 'prepared', 'expired', 'superseded')),
          issued_at INTEGER NOT NULL CHECK (issued_at >= 0),
          expires_at INTEGER NOT NULL CHECK (expires_at > issued_at),
          updated_at INTEGER NOT NULL CHECK (updated_at >= issued_at),
          CHECK ((transfer_id IS NULL) = (request_id IS NULL)),
          CHECK (state <> 'prepared' OR transfer_id IS NOT NULL),
          PRIMARY KEY (room_code, room_generation, claim_generation)
        )`,
      )
      .run();
    await db
      .prepare(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_mxqr_pro_room_owner_transfer_issuances_txn
         ON ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
           (room_code, room_generation, transfer_id, request_id)
         WHERE transfer_id IS NOT NULL`,
      )
      .run();
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_mxqr_pro_room_owner_transfer_issuances_state_expiry
         ON ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
           (state, expires_at, room_code, room_generation)`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS trg_mxqr_pro_room_owner_transfer_issuance_expiry_audit
         AFTER UPDATE OF state ON ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
         WHEN OLD.state = 'issued' AND NEW.state = 'expired'
         BEGIN
           INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             (actor_id, action, result, room_code, room_generation, created_at)
           VALUES
             ('system:owner-transfer', 'owner_transfer_claim.expire', 'expired',
              NEW.room_code, NEW.room_generation, NEW.updated_at);
         END`,
      )
      .run();
    await db
      .prepare(
        `CREATE TRIGGER IF NOT EXISTS trg_mxqr_pro_room_owner_transfer_saga_expiry_audit
         AFTER UPDATE OF state ON ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
         WHEN OLD.state IN ('intent', 'prepared') AND NEW.state = 'expired'
         BEGIN
           INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             (actor_id, action, result, room_code, room_generation, created_at)
           VALUES
             ('system:owner-transfer', 'owner_transfer.prepare', 'expired',
              NEW.room_code, NEW.room_generation, NEW.updated_at);
         END`,
      )
      .run();
    const nowMs = Date.now();
    for (const room of INITIAL_ADMIN_PRO_ROOMS) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
            (room_code, label, status, activation_state, room_generation, created_at, updated_at)
           VALUES (?1, ?2, 'registered', 'unactivated', ${INITIAL_PRO_ROOM_GENERATION}, ?3, ?3)`,
        )
        .bind(room.roomCode, room.label, nowMs)
        .run();
    }
    return true;
  })().then(
    (value) => {
      observeCompletion('ready');
      return value;
    },
    (error) => {
      observeCompletion('error', d1ErrorClass(error));
      throw error;
    },
  );
  adminProRoomRegistryReadyByDb.set(db, initialize);
  try {
    return await initialize;
  } catch (error) {
    if (adminProRoomRegistryReadyByDb.get(db) === initialize) {
      adminProRoomRegistryReadyByDb.delete(db);
    }
    throw error;
  }
}

export async function ensureAdminProRoomRegistryForTests(db: unknown) {
  if (!isAppD1Database(db)) throw new TypeError('Admin registry database unavailable');
  return ensureAdminProRoomRegistry(db);
}

interface AdminProRoomRecord {
  roomCode: string;
  roomGeneration: number;
  label: string;
  status: string;
  suspensionReason: string | null;
  activationState: 'active' | 'unactivated';
  createdAt: number;
  updatedAt: number;
}

type AdminProRoomWithOwnerState = AdminProRoomRecord & {
  ownerAccountLinked?: boolean | null;
  ownerTransferPrepared?: boolean | null;
  ownerHasAnotherRoom?: boolean;
};

function normalizeAdminProRoomRow(row: Record<string, unknown> | null): AdminProRoomRecord | null {
  if (!row || typeof row.room_code !== 'string' || !ADMIN_PRO_ROOM_CODE_RE.test(row.room_code)) {
    return null;
  }
  const label = String(row.label || '').trim();
  const roomGeneration = Number(row.room_generation);
  const status = String(row.status || '');
  const suspensionReason = typeof row.suspension_reason === 'string' ? row.suspension_reason : null;
  if (!label || label.length > ADMIN_PRO_ROOM_LABEL_MAX_LENGTH) return null;
  if (!isProRoomGeneration(roomGeneration)) return null;
  if (
    !['registered', 'provisioning', 'suspended', 'decommissioning', 'decommissioned'].includes(
      status,
    )
  ) {
    return null;
  }
  if (
    (status === 'suspended' &&
      (suspensionReason === null ||
        !['operator_suspended', 'owner_account_deleted', 'ownership_transfer_pending'].includes(
          suspensionReason,
        ))) ||
    (status !== 'suspended' && suspensionReason !== null)
  ) {
    return null;
  }
  return {
    roomCode: row.room_code,
    roomGeneration,
    label,
    status,
    suspensionReason,
    // Display-only index. Every privileged decision is re-authorized against
    // the cross-script Durable Object, which owns the canonical room status.
    activationState: row.activation_state === 'active' ? 'active' : 'unactivated',
    createdAt: Number.isSafeInteger(Number(row.created_at)) ? Number(row.created_at) : 0,
    updatedAt: Number.isSafeInteger(Number(row.updated_at)) ? Number(row.updated_at) : 0,
  };
}

function normalizeAdminProRoomLabel(value: unknown) {
  const label = typeof value === 'string' ? value.trim() : '';
  return label &&
    label.length <= ADMIN_PRO_ROOM_LABEL_MAX_LENGTH &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(label)
    ? label
    : null;
}

async function readAdminProRoom(db: D1Database | null, roomCode: string) {
  if (!db?.prepare) return null;
  await ensureAdminProRoomRegistry(db);
  const statement = db
    .prepare(
      `SELECT room_code, label, status, suspension_reason, activation_state, created_at, updated_at
              , room_generation
       FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
       WHERE room_code = ?1 LIMIT 1`,
    )
    .bind(roomCode);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return normalizeAdminProRoomRow(row);
}

async function isAdminProRoomGenerationReuseReady(db: D1Database) {
  if (!db?.prepare) return false;
  try {
    const statement = db
      .prepare(
        `SELECT status, release_sha, ever_enabled, floor_release_sha
         FROM ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE}
         WHERE contract_version = ?1
         LIMIT 1`,
      )
      .bind(ADMIN_PRO_ROOM_GENERATION_CONTRACT_VERSION);
    const row =
      typeof statement.first === 'function'
        ? await statement.first()
        : (await statement.all())?.results?.[0] || null;
    return (
      row?.status === 'ready' &&
      Number(row.ever_enabled) === 1 &&
      RELEASE_SHA_RE.test(String(row.release_sha || '')) &&
      RELEASE_SHA_RE.test(String(row.floor_release_sha || ''))
    );
  } catch {
    // This row is written only after all three D1 migrations and every
    // generation-aware dependency Worker have been verified. Missing schema,
    // an unavailable database, or malformed evidence must never permit reuse.
    return false;
  }
}

async function readAdminProRoomAllocationEvidence(
  db: D1Database,
  roomCode: string,
  roomGeneration: number | null = null,
) {
  if (!db?.prepare || !ADMIN_PRO_ROOM_CODE_RE.test(roomCode || '')) {
    throw new Error('INVALID_PRO_ROOM_ALLOCATION_LOOKUP');
  }
  const generationPredicate = roomGeneration === null ? '' : ' AND room_generation = ?2';
  const statement = db
    .prepare(
      `SELECT
         EXISTS (
           SELECT 1
           FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
           WHERE room_code = ?1${generationPredicate}
         ) AS has_allocation,
         EXISTS (
           SELECT 1
           FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
           WHERE room_code = ?1${generationPredicate}
         ) AS has_history`,
    )
    .bind(...(roomGeneration === null ? [roomCode] : [roomCode, roomGeneration]));
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return {
    hasAllocation: Number(row?.has_allocation) === 1,
    hasHistory: Number(row?.has_history) === 1,
  };
}

async function listAdminProRooms(db: D1Database): Promise<AdminProRoomRecord[]> {
  await ensureAdminProRoomRegistry(db);
  const result = await db
    .prepare(
      `SELECT room_code, label, status, suspension_reason, activation_state, created_at, updated_at
              , room_generation
       FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
       ORDER BY CASE WHEN status = 'decommissioned' THEN 1 ELSE 0 END ASC,
                room_code ASC
       LIMIT ?1`,
    )
    .bind(ADMIN_PRO_ROOM_REGISTRY_LIMIT)
    .all<Record<string, unknown>>();
  return (result?.results || [])
    .map(normalizeAdminProRoomRow)
    .filter((room): room is AdminProRoomRecord => room !== null);
}

async function attachCanonicalAdminProRoomOwnerState(env: AppEnv, rooms: AdminProRoomRecord[]) {
  const needsOwnerState = (room: AdminProRoomRecord) =>
    room?.activationState === 'active' &&
    (room.status === 'registered' || room.status === 'suspended');
  const enriched: AdminProRoomWithOwnerState[] = rooms.map((room) =>
    needsOwnerState(room)
      ? { ...room, ownerAccountLinked: null, ownerTransferPrepared: null }
      : room,
  );
  const activeIndexes = enriched
    .map((room, index) => (needsOwnerState(room) ? index : -1))
    .filter((index) => index >= 0);
  const ownerAccountIds = new Map<number, string>();
  // The rooms that the legacy owner detach accepts as the one to keep.
  const retainableIndexes = new Map<string, number[]>();

  for (
    let offset = 0;
    offset < activeIndexes.length;
    offset += ADMIN_PRO_ROOM_OWNER_STATE_BATCH_SIZE
  ) {
    const batch = activeIndexes.slice(offset, offset + ADMIN_PRO_ROOM_OWNER_STATE_BATCH_SIZE);
    await Promise.all(
      batch.map(async (index) => {
        const room = enriched[index];
        if (!room) return;
        const result = await callProRoomAdminObject(
          env,
          room.roomCode,
          room.roomGeneration,
          '/internal/admin/status',
          'GET',
        );
        const payload = result.payload;
        if (
          result.response?.ok !== true ||
          !isProRoomAdminStatusPayload(payload, room.roomCode, room.roomGeneration) ||
          payload.provisioned !== true ||
          typeof payload.ownerAccountLinked !== 'boolean'
        ) {
          return;
        }
        if (
          (payload.status === 'active' || payload.status === 'suspended') &&
          typeof payload.ownerAccountId === 'string' &&
          ACCOUNT_ID_RE.test(payload.ownerAccountId)
        ) {
          ownerAccountIds.set(index, payload.ownerAccountId);
          if (
            room.status === 'registered' &&
            legacyOwnerDetachRetainedOwnerMatches(payload, room, payload.ownerAccountId)
          ) {
            retainableIndexes.set(payload.ownerAccountId, [
              ...(retainableIndexes.get(payload.ownerAccountId) ?? []),
              index,
            ]);
          }
          const backfilled = await upsertProRoomOwnerEntitlement(env, {
            accountId: payload.ownerAccountId,
            roomCode: room.roomCode,
            roomGeneration: room.roomGeneration,
            status: payload.status,
            sourceRef: `legacy-backfill:${room.roomCode}:${room.roomGeneration}`,
            nowMs: Date.now(),
          }).catch(() => false);
          if (!backfilled) {
            console.warn('[PRO entitlement] canonical owner backfill unavailable', {
              roomCode: room.roomCode,
              roomGeneration: room.roomGeneration,
            });
          }
        }
        if (payload.status === 'active' && payload.suspensionReason == null) {
          enriched[index] = {
            ...room,
            ownerAccountLinked: payload.ownerAccountLinked,
            ownerTransferPrepared: payload.ownerTransferReconciliation != null,
          };
          return;
        }
        if (
          payload.status === 'suspended' &&
          typeof payload.suspensionReason === 'string' &&
          ['operator_suspended', 'owner_account_deleted', 'ownership_transfer_pending'].includes(
            payload.suspensionReason,
          )
        ) {
          enriched[index] = {
            ...room,
            status: 'suspended',
            suspensionReason: payload.suspensionReason,
            activationState: 'active',
            ownerAccountLinked: payload.ownerAccountLinked,
            ownerTransferPrepared: payload.ownerTransferReconciliation != null,
          };
          // The canonical status response can itself discover a deleted owner
          // and durably suspend the room. Preserve that state in this response
          // even if the best-effort D1 projection repair is temporarily down.
          await markAdminProRoomOperationalState(
            env,
            room.roomCode,
            room.roomGeneration,
            'suspended',
            payload.suspensionReason,
          ).catch(() => {});
        }
      }),
    );
  }
  for (const [index, ownerAccountId] of ownerAccountIds) {
    const room = enriched[index];
    if (!room) continue;
    enriched[index] = {
      ...room,
      ownerHasAnotherRoom: (retainableIndexes.get(ownerAccountId) ?? []).some(
        (other) => other !== index,
      ),
    };
  }
  return enriched;
}

/** Asks one room for its owner and repairs that owner's entitlement record. */
async function verifyCanonicalRoomOwnerEntitlement(env: AppEnv, room: AdminProRoomRecord) {
  const status = await callProRoomAdminObject(
    env,
    room.roomCode,
    room.roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  const payload = status.payload;
  if (
    status.response?.ok !== true ||
    !isProRoomAdminStatusPayload(payload, room.roomCode, room.roomGeneration) ||
    payload.provisioned !== true ||
    (payload.status !== 'active' && payload.status !== 'suspended') ||
    typeof payload.ownerAccountLinked !== 'boolean'
  ) {
    return false;
  }
  if (!payload.ownerAccountLinked) return true;
  if (typeof payload.ownerAccountId !== 'string' || !ACCOUNT_ID_RE.test(payload.ownerAccountId)) {
    return false;
  }
  return upsertProRoomOwnerEntitlement(env, {
    accountId: payload.ownerAccountId,
    roomCode: room.roomCode,
    roomGeneration: room.roomGeneration,
    status: payload.status,
    sourceRef: `legacy-backfill:${room.roomCode}:${room.roomGeneration}`,
    nowMs: Date.now(),
  });
}

/**
 * With `linkRoomCode`, the check before a link of that room: once the backfill
 * is recorded as finished, only that room is asked, so another room that does
 * not answer cannot hold up the link. The admin room list repairs the rest.
 */
async function verifyCanonicalOwnerEntitlementBackfill(
  env: AppEnv,
  db: D1Database | null,
  linkRoomCode: string | null = null,
) {
  if (!db?.prepare || !getProRoomAdminNamespace(env)) return false;
  const linkRoomOnly =
    linkRoomCode !== null && (await isProRoomOwnerEntitlementBackfillComplete(env));
  let rooms;
  try {
    rooms = linkRoomOnly ? [await readAdminProRoom(db, linkRoomCode)] : await listAdminProRooms(db);
  } catch {
    return false;
  }
  const candidates = rooms.filter(
    (room): room is AdminProRoomRecord =>
      room?.activationState === 'active' &&
      (room.status === 'registered' || room.status === 'suspended'),
  );
  for (
    let offset = 0;
    offset < candidates.length;
    offset += ADMIN_PRO_ROOM_OWNER_STATE_BATCH_SIZE
  ) {
    const batch = candidates.slice(offset, offset + ADMIN_PRO_ROOM_OWNER_STATE_BATCH_SIZE);
    const results = await Promise.all(
      batch.map((room) => verifyCanonicalRoomOwnerEntitlement(env, room)),
    );
    if (results.some((result) => result !== true)) return false;
  }
  return linkRoomOnly || markProRoomOwnerEntitlementBackfillComplete(env, Date.now());
}

async function registerAdminProRoom(
  db: D1Database,
  roomCode: string,
  label: unknown,
  nowMs: number = Date.now(),
) {
  await ensureAdminProRoomRegistry(db);
  const before = await readAdminProRoom(db, roomCode);
  let created = false;
  let reused = false;
  let generationExhausted = false;
  let generationCutoverNotReady = false;
  let repairRequired = false;

  if (!before) {
    const inserted = await db
      .prepare(
        `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
          (room_code, label, status, activation_state, room_generation, created_at, updated_at)
         SELECT ?1, ?2, 'provisioning', 'unactivated',
                ${INITIAL_PRO_ROOM_GENERATION}, ?3, ?3
         WHERE (
           SELECT COUNT(*)
           FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
           WHERE status <> 'decommissioned'
         ) < ?4
           AND NOT EXISTS (
             SELECT 1
             FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE}
             WHERE room_code = ?1
           )
           AND NOT EXISTS (
             SELECT 1
             FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
             WHERE room_code = ?1
           )`,
      )
      .bind(roomCode, label, nowMs, ADMIN_PRO_ROOM_REGISTRY_LIMIT)
      .run();
    created = Number(inserted?.meta?.changes || 0) === 1;
  } else if (before.status === 'decommissioned') {
    if (!(await isAdminProRoomGenerationReuseReady(db))) {
      generationCutoverNotReady = true;
    } else if (before.roomGeneration >= MAX_PRO_ROOM_GENERATION) {
      generationExhausted = true;
    } else {
      // Older deployments only kept the terminal row in the registry. Copy
      // that already-completed incarnation into the immutable history before
      // replacing the public room-code pointer. Newer room workers insert the
      // same row (including request_id) when their deletion saga completes.
      await db
        .prepare(
          `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
            (room_code, room_generation, status, decommissioned_at, request_id)
           SELECT room_code, room_generation, 'decommissioned', updated_at, NULL
           FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
           WHERE room_code = ?1
             AND room_generation = ?2
             AND status = 'decommissioned'`,
        )
        .bind(roomCode, before.roomGeneration)
        .run();
      const replaced = await db
        .prepare(
          `UPDATE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
           SET label = ?2,
               status = 'provisioning',
               suspension_reason = NULL,
               activation_state = 'unactivated',
               room_generation = room_generation + 1,
               created_at = ?3,
               updated_at = ?3
           WHERE room_code = ?1
             AND room_generation = ?4
             AND status = 'decommissioned'
             AND room_generation < ?5
             AND (
               SELECT COUNT(*)
               FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
               WHERE status <> 'decommissioned'
             ) < ?6
             AND EXISTS (
                SELECT 1
                FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE} AS history
                WHERE history.room_code = ?1
                  AND history.room_generation = ?4
                  AND history.status = 'decommissioned'
              )
              AND EXISTS (
                SELECT 1
                FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE} AS current_allocation
                WHERE current_allocation.room_code = ?1
                  AND current_allocation.room_generation = ?4
              )
              AND NOT EXISTS (
                SELECT 1
                FROM ${ADMIN_PRO_ROOM_GENERATION_ALLOCATION_TABLE} AS next_allocation
                WHERE next_allocation.room_code = ?1
                  AND next_allocation.room_generation = ?4 + 1
              )
              AND EXISTS (
                SELECT 1
                FROM ${ADMIN_PRO_ROOM_GENERATION_CUTOVER_TABLE} AS cutover
                WHERE cutover.contract_version = ${ADMIN_PRO_ROOM_GENERATION_CONTRACT_VERSION}
                  AND cutover.status = 'ready'
                  AND cutover.ever_enabled = 1
                  AND length(cutover.release_sha) = 40
                  AND cutover.release_sha NOT GLOB '*[^0-9a-f]*'
                  AND length(cutover.floor_release_sha) = 40
                  AND cutover.floor_release_sha NOT GLOB '*[^0-9a-f]*'
              )`,
        )
        .bind(
          roomCode,
          label,
          nowMs,
          before.roomGeneration,
          MAX_PRO_ROOM_GENERATION,
          ADMIN_PRO_ROOM_REGISTRY_LIMIT,
        )
        .run();
      reused = Number(replaced?.meta?.changes || 0) === 1;
      if (!reused && !(await isAdminProRoomGenerationReuseReady(db))) {
        generationCutoverNotReady = true;
      }
      created = reused;
    }
  }
  const room = await readAdminProRoom(db, roomCode);
  if (!room) {
    const evidence = await readAdminProRoomAllocationEvidence(db, roomCode);
    repairRequired = evidence.hasAllocation || evidence.hasHistory;
  } else if (
    before?.status === 'decommissioned' &&
    !reused &&
    !generationCutoverNotReady &&
    !generationExhausted &&
    room.roomGeneration === before.roomGeneration
  ) {
    const currentEvidence = await readAdminProRoomAllocationEvidence(
      db,
      roomCode,
      before.roomGeneration,
    );
    const nextEvidence = await readAdminProRoomAllocationEvidence(
      db,
      roomCode,
      before.roomGeneration + 1,
    );
    repairRequired =
      !currentEvidence.hasAllocation ||
      !currentEvidence.hasHistory ||
      nextEvidence.hasAllocation ||
      nextEvidence.hasHistory;
  }
  return {
    created,
    reused,
    generationExhausted,
    generationCutoverNotReady,
    repairRequired,
    capacityExceeded:
      (!room && !repairRequired) ||
      (before?.status === 'decommissioned' &&
        !reused &&
        !generationCutoverNotReady &&
        !generationExhausted &&
        !repairRequired &&
        room?.status === 'decommissioned' &&
        room?.roomGeneration === before.roomGeneration),
    room,
  };
}

async function markAdminProRoomOperationalState(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  status: string,
  suspensionReason: string | null = status === 'suspended' ? 'operator_suspended' : null,
) {
  // A binding response may arrive after a later canonical mutation. Project
  // inside that same DO lane so no old App continuation can overwrite it.
  const result = await callProRoomAdminObject(
    env,
    roomCode,
    roomGeneration,
    '/internal/admin/status/project',
    'POST',
    { status, suspensionReason },
  );
  const payload = result.payload;
  if (result.response?.status === 409) return false;
  if (!(
    result.response?.ok === true &&
    proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) &&
    payload.ok === true &&
    payload.projected === true &&
    payload.status === status &&
    payload.suspensionReason === suspensionReason
  ))
    throw new Error('PRO room canonical registry projection unavailable');
  return true;
}

async function reconcileAdminProRoomStatus(
  env: AppEnv,
  db: D1Database,
  roomOrCode: string | { roomCode: string; roomGeneration: number; status: string },
) {
  const room = typeof roomOrCode === 'string' ? await readAdminProRoom(db, roomOrCode) : roomOrCode;
  if (!room) return null;
  const { roomCode, roomGeneration } = room;
  const statusResult = await callProRoomAdminObject(
    env,
    roomCode,
    roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  const payload = statusResult.payload;
  if (
    !statusResult.response?.ok ||
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    payload.provisioned !== true ||
    typeof payload.status !== 'string' ||
    !['unactivated', 'active', 'suspended'].includes(payload.status)
  ) {
    return null;
  }
  const suspensionReason =
    payload.status === 'suspended' &&
    typeof payload.suspensionReason === 'string' &&
    payload.suspensionReason !== null &&
    ['operator_suspended', 'owner_account_deleted', 'ownership_transfer_pending'].includes(
      payload.suspensionReason,
    )
      ? payload.suspensionReason
      : null;
  if (
    (payload.status === 'suspended' && !suspensionReason) ||
    (payload.status !== 'suspended' && payload.suspensionReason != null)
  ) {
    return null;
  }
  return (await markAdminProRoomOperationalState(
    env,
    roomCode,
    roomGeneration,
    payload.status,
    suspensionReason,
  ))
    ? payload.status
    : null;
}

async function reconcileStaleAdminProRoomActivations(
  env: AppEnv,
  db: D1Database,
  rooms: Array<{
    roomCode: string;
    roomGeneration: number;
    status: string;
    activationState: string;
    updatedAt: number;
  }>,
  nowMs: number = Date.now(),
) {
  if (!getProRoomAdminNamespace(env)) return false;
  const candidates = rooms
    .filter(
      (room) =>
        room?.status === 'registered' &&
        room.activationState === 'unactivated' &&
        Number.isSafeInteger(room.updatedAt) &&
        room.updatedAt > 0 &&
        room.updatedAt <= nowMs - ADMIN_PRO_ROOM_ACTIVATION_RECONCILE_MIN_AGE_MS,
    )
    .sort(
      (left, right) =>
        left.updatedAt - right.updatedAt ||
        String(left.roomCode).localeCompare(String(right.roomCode)),
    )
    .slice(0, ADMIN_PRO_ROOM_ACTIVATION_RECONCILE_BATCH_SIZE);
  if (candidates.length === 0) return false;
  const results = await Promise.allSettled(
    candidates.map((room) => reconcileAdminProRoomStatus(env, db, room)),
  );
  return results.some(
    (result) =>
      result.status === 'fulfilled' && (result.value === 'active' || result.value === 'suspended'),
  );
}

export async function reconcileStaleAdminProRoomActivationsForTests(
  env: unknown,
  db: unknown,
  rooms: unknown,
  nowMs: number = Date.now(),
) {
  if (!isAppEnv(env) || !isAppD1Database(db) || !Array.isArray(rooms)) {
    throw new TypeError('PRO room activation reconciliation input unavailable');
  }
  const candidates = rooms.filter(
    (
      room,
    ): room is {
      roomCode: string;
      roomGeneration: number;
      status: string;
      activationState: string;
      updatedAt: number;
    } =>
      isJsonObject(room) &&
      typeof room.roomCode === 'string' &&
      typeof room.roomGeneration === 'number' &&
      typeof room.status === 'string' &&
      typeof room.activationState === 'string' &&
      typeof room.updatedAt === 'number',
  );
  return reconcileStaleAdminProRoomActivations(env, db, candidates, nowMs);
}

async function adminProRoomAuditActor(request: Request, env: AppEnv) {
  const sessionToken = readCookies(request).get(ADMIN_SESSION_COOKIE) || '';
  const accessIdentity =
    request.headers.get('cf-access-authenticated-user-email') ||
    request.headers.get('cf-access-jwt-assertion') ||
    '';
  return `admin_${(
    await hmacSha256(
      getAdminSessionSecret(env),
      `pro-room-audit\u0000${sessionToken}\u0000${accessIdentity}`,
    )
  ).slice(0, 32)}`;
}

async function appendAdminProRoomAudit(
  db: D1Database,
  request: Request,
  env: AppEnv,
  action: unknown,
  result: unknown,
  roomCode: string,
  roomGeneration: number,
) {
  if (!isProRoomGeneration(roomGeneration)) {
    throw new Error('Invalid PRO room generation for admin audit');
  }
  await ensureAdminProRoomRegistry(db);
  const actorId = await adminProRoomAuditActor(request, env);
  await db
    .prepare(
      `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        (actor_id, action, result, room_code, room_generation, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(actorId, action, result, roomCode, roomGeneration, Date.now())
    .run();
}

async function writeAdminProRoomAuditOrFail(
  db: D1Database,
  request: Request,
  env: AppEnv,
  action: string,
  result: string,
  roomCode: string,
  roomGeneration: number,
) {
  try {
    await appendAdminProRoomAudit(db, request, env, action, result, roomCode, roomGeneration);
    return null;
  } catch {
    return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
  }
}

function legacyOwnerDetachIntentResult(
  retainedRoomCode: string,
  retainedRoomGeneration: number,
  expectedOwnerAuthorityEpoch: number,
) {
  if (
    !ADMIN_PRO_ROOM_CODE_RE.test(retainedRoomCode || '') ||
    !isProRoomGeneration(retainedRoomGeneration) ||
    !Number.isSafeInteger(expectedOwnerAuthorityEpoch) ||
    expectedOwnerAuthorityEpoch < 0
  ) {
    throw new Error('Invalid legacy-owner detach intent');
  }
  return `authority:${expectedOwnerAuthorityEpoch}:retained:${retainedRoomCode}:${retainedRoomGeneration}`;
}

function parseLegacyOwnerDetachIntentResult(value: unknown) {
  const match = String(value || '').match(/^authority:(\d+):retained:(0\d{5}):(\d+)$/);
  if (!match) return null;
  const expectedOwnerAuthorityEpoch = Number(match[1]);
  const retainedRoomGeneration = Number(match[3]);
  const retainedRoomCode = match[2];
  if (
    !retainedRoomCode ||
    !Number.isSafeInteger(expectedOwnerAuthorityEpoch) ||
    expectedOwnerAuthorityEpoch < 0 ||
    !isProRoomGeneration(retainedRoomGeneration)
  ) {
    return null;
  }
  return {
    retainedRoomCode,
    retainedRoomGeneration,
    expectedOwnerAuthorityEpoch,
  };
}

function legacyOwnerDetachIntentBootstrapResult(
  retainedRoomCode: string,
  retainedRoomGeneration: number,
  expectedOwnerAuthorityEpoch: number,
) {
  if (
    !ADMIN_PRO_ROOM_CODE_RE.test(retainedRoomCode || '') ||
    !isProRoomGeneration(retainedRoomGeneration) ||
    !Number.isSafeInteger(expectedOwnerAuthorityEpoch) ||
    expectedOwnerAuthorityEpoch < 0
  ) {
    throw new Error('Invalid legacy-owner detach upgrade bootstrap intent');
  }
  return `authority:${expectedOwnerAuthorityEpoch}:upgrade-bootstrap:retained:${retainedRoomCode}:${retainedRoomGeneration}`;
}

function parseLegacyOwnerDetachIntentBootstrapResult(value: unknown) {
  const match = String(value || '').match(
    /^authority:(\d+):upgrade-bootstrap:retained:(0\d{5}):(\d+)$/,
  );
  if (!match) return null;
  const expectedOwnerAuthorityEpoch = Number(match[1]);
  const retainedRoomGeneration = Number(match[3]);
  const retainedRoomCode = match[2];
  if (
    !retainedRoomCode ||
    !Number.isSafeInteger(expectedOwnerAuthorityEpoch) ||
    expectedOwnerAuthorityEpoch < 0 ||
    !isProRoomGeneration(retainedRoomGeneration)
  ) {
    return null;
  }
  return {
    retainedRoomCode,
    retainedRoomGeneration,
    expectedOwnerAuthorityEpoch,
  };
}

interface LegacyOwnerDetachIntent {
  retainedRoomCode: string;
  retainedRoomGeneration: number;
  expectedOwnerAuthorityEpoch: number;
  auditId: number;
  auditAction: string;
  auditResult: string;
}

function legacyOwnerDetachIntentSupersedeResult(
  previousIntent: LegacyOwnerDetachIntent,
  retainedRoomCode: string,
  roomGeneration: number,
) {
  if (
    !Number.isSafeInteger(previousIntent?.auditId) ||
    previousIntent.auditId < 1 ||
    !ADMIN_PRO_ROOM_CODE_RE.test(previousIntent?.retainedRoomCode || '') ||
    !isProRoomGeneration(previousIntent?.retainedRoomGeneration) ||
    !Number.isSafeInteger(previousIntent?.expectedOwnerAuthorityEpoch) ||
    previousIntent.expectedOwnerAuthorityEpoch < 0 ||
    !ADMIN_PRO_ROOM_CODE_RE.test(retainedRoomCode || '') ||
    !isProRoomGeneration(roomGeneration)
  ) {
    throw new Error('Invalid legacy-owner detach intent supersede transition');
  }
  return `authority:${previousIntent.expectedOwnerAuthorityEpoch}:supersede:${previousIntent.auditId}:from:${previousIntent.retainedRoomCode}:${previousIntent.retainedRoomGeneration}:to:${retainedRoomCode}:${roomGeneration}`;
}

function parseLegacyOwnerDetachIntentSupersedeResult(value: unknown) {
  const match = String(value || '').match(
    /^authority:(\d+):supersede:(\d+):from:(0\d{5}):(\d+):to:(0\d{5}):(\d+)$/,
  );
  if (!match) return null;
  const expectedOwnerAuthorityEpoch = Number(match[1]);
  const previousIntentAuditId = Number(match[2]);
  const previousRetainedRoomGeneration = Number(match[4]);
  const retainedRoomGeneration = Number(match[6]);
  const previousRetainedRoomCode = match[3];
  const retainedRoomCode = match[5];
  if (
    !previousRetainedRoomCode ||
    !retainedRoomCode ||
    !Number.isSafeInteger(expectedOwnerAuthorityEpoch) ||
    expectedOwnerAuthorityEpoch < 0 ||
    !Number.isSafeInteger(previousIntentAuditId) ||
    previousIntentAuditId < 1 ||
    !isProRoomGeneration(previousRetainedRoomGeneration) ||
    !isProRoomGeneration(retainedRoomGeneration)
  ) {
    return null;
  }
  return {
    expectedOwnerAuthorityEpoch,
    previousIntentAuditId,
    previousRetainedRoomCode,
    previousRetainedRoomGeneration,
    retainedRoomCode,
    retainedRoomGeneration,
  };
}

async function readLegacyOwnerDetachIntent(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  expectedOwnerAuthorityEpoch: number,
) {
  await ensureAdminProRoomRegistry(db);
  if (!Number.isSafeInteger(expectedOwnerAuthorityEpoch) || expectedOwnerAuthorityEpoch < 0) {
    throw new Error('Invalid legacy-owner detach authority epoch');
  }
  const statement = db
    .prepare(
      `SELECT id, action, result FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        WHERE room_code = ?1 AND room_generation = ?2
          AND ((action = ?3 AND result LIKE ?6)
            OR (action = ?4 AND result LIKE ?7)
            OR (action = ?5 AND result LIKE ?8))
        ORDER BY id ASC`,
    )
    .bind(
      roomCode,
      roomGeneration,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
      `authority:${expectedOwnerAuthorityEpoch}:retained:%`,
      `authority:${expectedOwnerAuthorityEpoch}:upgrade-bootstrap:retained:%`,
      `authority:${expectedOwnerAuthorityEpoch}:supersede:%`,
    );
  let rows: { id: unknown; action: unknown; result: unknown }[];
  if (typeof statement.all === 'function') {
    rows = (await statement.all<{ id: unknown; action: unknown; result: unknown }>()).results || [];
  } else {
    const row = await statement.first<{ id: unknown; action: unknown; result: unknown }>();
    rows = row ? [row] : [];
  }
  let effectiveIntent: LegacyOwnerDetachIntent | null = null;
  for (const row of rows) {
    const auditId = Number(row?.id);
    if (
      !Number.isSafeInteger(auditId) ||
      auditId < 1 ||
      typeof row.action !== 'string' ||
      typeof row.result !== 'string'
    ) {
      throw new Error('Malformed legacy-owner detach intent audit id');
    }
    if (
      row.action === ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION ||
      row.action === ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION
    ) {
      const intent =
        row.action === ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION
          ? parseLegacyOwnerDetachIntentResult(row.result)
          : parseLegacyOwnerDetachIntentBootstrapResult(row.result);
      if (
        !intent ||
        intent.expectedOwnerAuthorityEpoch !== expectedOwnerAuthorityEpoch ||
        effectiveIntent
      ) {
        throw new Error('Malformed legacy-owner detach intent chain');
      }
      effectiveIntent = {
        ...intent,
        auditId,
        auditAction: row.action,
        auditResult: row.result,
      };
      continue;
    }
    const transition = parseLegacyOwnerDetachIntentSupersedeResult(row.result);
    if (
      !transition ||
      transition.expectedOwnerAuthorityEpoch !== expectedOwnerAuthorityEpoch ||
      !effectiveIntent ||
      transition.previousIntentAuditId !== effectiveIntent.auditId ||
      transition.previousRetainedRoomCode !== effectiveIntent.retainedRoomCode ||
      transition.previousRetainedRoomGeneration !== effectiveIntent.retainedRoomGeneration
    ) {
      throw new Error('Malformed legacy-owner detach intent supersede chain');
    }
    effectiveIntent = {
      retainedRoomCode: transition.retainedRoomCode,
      retainedRoomGeneration: transition.retainedRoomGeneration,
      expectedOwnerAuthorityEpoch,
      auditId,
      auditAction: row.action,
      auditResult: row.result,
    };
  }
  return effectiveIntent;
}

async function ensureLegacyOwnerDetachIntent(
  db: D1Database,
  request: Request,
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  retainedRoomCode: string,
  retainedRoomGeneration: number,
  expectedOwnerAuthorityEpoch: number,
) {
  await ensureAdminProRoomRegistry(db);
  const actorId = await adminProRoomAuditActor(request, env);
  const result = legacyOwnerDetachIntentResult(
    retainedRoomCode,
    retainedRoomGeneration,
    expectedOwnerAuthorityEpoch,
  );
  const operationPattern = `authority:${expectedOwnerAuthorityEpoch}:%`;
  await db
    .prepare(
      `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        (actor_id, action, result, room_code, room_generation, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE NOT EXISTS (
          SELECT 1 FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
           WHERE action IN (?2, ?8, ?9) AND room_code = ?4 AND room_generation = ?5
             AND result LIKE ?7
        )`,
    )
    .bind(
      actorId,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
      result,
      roomCode,
      roomGeneration,
      Date.now(),
      operationPattern,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
    )
    .run();
  return readLegacyOwnerDetachIntent(db, roomCode, roomGeneration, expectedOwnerAuthorityEpoch);
}

async function bootstrapLegacyOwnerDetachIntent(
  db: D1Database,
  request: Request,
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  retainedRoomCode: string,
  retainedRoomGeneration: number,
  expectedOwnerAuthorityEpoch: number,
) {
  await ensureAdminProRoomRegistry(db);
  const actorId = await adminProRoomAuditActor(request, env);
  const result = legacyOwnerDetachIntentBootstrapResult(
    retainedRoomCode,
    retainedRoomGeneration,
    expectedOwnerAuthorityEpoch,
  );
  const operationPattern = `authority:${expectedOwnerAuthorityEpoch}:%`;
  await db
    .prepare(
      `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        (actor_id, action, result, room_code, room_generation, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE NOT EXISTS (
          SELECT 1 FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
           WHERE action IN (?7, ?2, ?8) AND room_code = ?4 AND room_generation = ?5
             AND result LIKE ?9
        )`,
    )
    .bind(
      actorId,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
      result,
      roomCode,
      roomGeneration,
      Date.now(),
      ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
      operationPattern,
    )
    .run();
  return readLegacyOwnerDetachIntent(db, roomCode, roomGeneration, expectedOwnerAuthorityEpoch);
}

async function supersedeLegacyOwnerDetachIntent(
  db: D1Database,
  request: Request,
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  previousIntent: LegacyOwnerDetachIntent,
  retainedRoomCode: string,
  retainedRoomGeneration: number,
) {
  await ensureAdminProRoomRegistry(db);
  const actorId = await adminProRoomAuditActor(request, env);
  const result = legacyOwnerDetachIntentSupersedeResult(
    previousIntent,
    retainedRoomCode,
    retainedRoomGeneration,
  );
  const operationPattern = `authority:${previousIntent.expectedOwnerAuthorityEpoch}:%`;
  await db
    .prepare(
      `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        (actor_id, action, result, room_code, room_generation, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE ?7 = (
          SELECT id FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
           WHERE room_code = ?4 AND room_generation = ?5
             AND action IN (?8, ?2, ?10) AND result LIKE ?9
           ORDER BY id DESC
           LIMIT 1
        )`,
    )
    .bind(
      actorId,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
      result,
      roomCode,
      roomGeneration,
      Date.now(),
      previousIntent.auditId,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
      operationPattern,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
    )
    .run();
  return readLegacyOwnerDetachIntent(
    db,
    roomCode,
    roomGeneration,
    previousIntent.expectedOwnerAuthorityEpoch,
  );
}

async function completeLegacyOwnerDetachAudit(
  db: D1Database,
  request: Request,
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  intent: LegacyOwnerDetachIntent,
  result: string,
) {
  await ensureAdminProRoomRegistry(db);
  const actorId = await adminProRoomAuditActor(request, env);
  const intentResult = intent?.auditResult;
  if (
    !Number.isSafeInteger(intent?.auditId) ||
    intent.auditId < 1 ||
    ![
      ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
    ].includes(intent?.auditAction) ||
    typeof intentResult !== 'string'
  ) {
    throw new Error('Invalid legacy-owner detach completion intent');
  }
  const completionResult = `${intentResult}:${result}`;
  // An exact prefix, not LIKE: D1 refuses a pattern over 50 bytes, and the
  // intent text alone can be longer than that.
  const completionPrefix = `${intentResult}:`;
  await db
    .prepare(
      `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        (actor_id, action, result, room_code, room_generation, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE EXISTS (
          SELECT 1 FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
           WHERE action = ?7 AND result = ?8 AND id = ?10
             AND room_code = ?4 AND room_generation = ?5
        )
          AND ?10 = (
            SELECT id FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             WHERE room_code = ?4 AND room_generation = ?5
               AND action IN (?11, ?12, ?13) AND result LIKE ?14
             ORDER BY id DESC
             LIMIT 1
          )
          AND NOT EXISTS (
            SELECT 1 FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             WHERE action = ?2 AND room_code = ?4 AND room_generation = ?5
               AND substr(result, 1, length(?9)) = ?9
          )`,
    )
    .bind(
      actorId,
      ADMIN_LEGACY_OWNER_DETACH_COMPLETE_ACTION,
      completionResult,
      roomCode,
      roomGeneration,
      Date.now(),
      intent.auditAction,
      intentResult,
      completionPrefix,
      intent.auditId,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
      ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
      `authority:${intent.expectedOwnerAuthorityEpoch}:%`,
    )
    .run();
  const statement = db
    .prepare(
      `SELECT 1 AS completed FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
        WHERE action = ?1 AND room_code = ?2 AND room_generation = ?3
          AND substr(result, 1, length(?4)) = ?4
        LIMIT 1`,
    )
    .bind(ADMIN_LEGACY_OWNER_DETACH_COMPLETE_ACTION, roomCode, roomGeneration, completionPrefix);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  if (Number(row?.completed) !== 1) {
    throw new Error('Legacy-owner detach completion audit unavailable');
  }
}

/**
 * How often a system PRO room audit row may repeat. `once`: one row per
 * actor, action, result and room incarnation, ever. `onceSinceMs`: one such
 * row at or after that time, so an outcome repeats across separate
 * operations on the incarnation (one owner transfer each) but never within
 * one. The audit table has no operation column, so a time bound scopes it.
 */
type SystemAdminProRoomAuditRepeat = { readonly once?: boolean; readonly onceSinceMs?: number };

async function appendSystemAdminProRoomAudit(
  db: D1Database,
  actorId: string,
  action: unknown,
  result: unknown,
  roomCode: string,
  roomGeneration: number,
  { once = false, onceSinceMs }: SystemAdminProRoomAuditRepeat = {},
) {
  if (
    !/^system:[a-z0-9-]{1,64}$/.test(actorId || '') ||
    !isProRoomGeneration(roomGeneration) ||
    (onceSinceMs !== undefined && (!Number.isSafeInteger(onceSinceMs) || onceSinceMs < 0))
  ) {
    throw new Error('Invalid system PRO room audit identity');
  }
  await ensureAdminProRoomRegistry(db);
  if (onceSinceMs !== undefined) {
    // One statement, so two executors racing on one operation write one row.
    // created_at never precedes the bound, so a later check always sees this
    // row even when this Worker's clock trails the one that set the bound.
    await db
      .prepare(
        `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
          (actor_id, action, result, room_code, room_generation, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
          WHERE NOT EXISTS (
            SELECT 1 FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             WHERE actor_id = ?1 AND action = ?2 AND result = ?3
               AND room_code = ?4 AND room_generation = ?5
               AND created_at >= ?7
          )`,
      )
      .bind(
        actorId,
        action,
        result,
        roomCode,
        roomGeneration,
        Math.max(Date.now(), onceSinceMs),
        onceSinceMs,
      )
      .run();
    return;
  }
  const createdAt = Date.now();
  const statement = once
    ? db.prepare(
        `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
          (actor_id, action, result, room_code, room_generation, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
          WHERE NOT EXISTS (
            SELECT 1 FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
             WHERE actor_id = ?1 AND action = ?2 AND result = ?3
               AND room_code = ?4 AND room_generation = ?5
          )`,
      )
    : db.prepare(
        `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
          (actor_id, action, result, room_code, room_generation, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      );
  await statement.bind(actorId, action, result, roomCode, roomGeneration, createdAt).run();
}

async function callProRoomAdminObject(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  pathname: string,
  method: string = 'POST',
  body: JsonObject | undefined = undefined,
  maxResponseBytes: number = PRO_ROOM_SERVICE_CONTROL_RESPONSE_MAX_BYTES,
): Promise<{ response: Response | null; payload: unknown }> {
  const namespace = getProRoomAdminNamespace(env);
  if (!namespace || !isProRoomGeneration(roomGeneration)) {
    return { response: null, payload: null };
  }
  const stub = namespace.get(namespace.idFromName(proRoomObjectName(roomCode, roomGeneration)));
  const wireBody = body ? { ...body, roomGeneration } : body;
  let result: Awaited<ReturnType<typeof fetchServiceBindingResponse>> | null;
  try {
    result = await fetchServiceBindingResponse(
      (boundedRequest) => stub.fetch(boundedRequest),
      new Request(`https://pro-room.internal${pathname}`, {
        method,
        headers: {
          'x-mxqr-pro-room-code': roomCode,
          'x-mxqr-pro-room-generation': proRoomGenerationHeaderValue(roomGeneration),
          ...(wireBody === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(wireBody === undefined ? {} : { body: JSON.stringify(wireBody) }),
      }),
      maxResponseBytes,
    );
  } catch {
    return { response: null, payload: null };
  }
  if (!result) return { response: null, payload: null };
  return { response: result.response, payload: parseServiceJsonBytes(result.bytes) };
}

async function inspectProGrantRoom(env: AppEnv, roomCode: string, roomGeneration: number) {
  if (!ADMIN_PRO_ROOM_CODE_RE.test(roomCode || '') || !isProRoomGeneration(roomGeneration)) {
    return null;
  }
  const room = await readAdminProRoom(getAdminDb(env), roomCode).catch(() => null);
  if (
    !room ||
    room.roomGeneration !== roomGeneration ||
    ['decommissioning', 'decommissioned'].includes(room.status)
  ) {
    return null;
  }
  const canonical = await callProRoomAdminObject(
    env,
    roomCode,
    roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  return canonical.response?.ok &&
    proRoomAdminResponseIdentityMatches(canonical.payload, roomCode, roomGeneration)
    ? canonical.payload
    : null;
}

async function preflightProGrantVoucherRoom(env: AppEnv, roomCode: string) {
  const room = await readAdminProRoom(getAdminDb(env), roomCode).catch(() => null);
  if (
    !room ||
    room.status !== 'registered' ||
    room.activationState !== 'unactivated' ||
    !isProRoomGeneration(room.roomGeneration)
  ) {
    return null;
  }
  const canonical = await inspectProGrantRoom(env, roomCode, room.roomGeneration);
  return canonical?.status === 'unactivated'
    ? {
        roomCode,
        roomGeneration: room.roomGeneration,
        status: room.status,
        activationState: room.activationState,
      }
    : null;
}

async function issueProGrantActivationHandoff(env: AppEnv, input: unknown) {
  if (
    !isJsonObject(input) ||
    typeof input.roomCode !== 'string' ||
    typeof input.roomGeneration !== 'number' ||
    typeof input.accountId !== 'string'
  ) {
    return null;
  }
  const room = await readAdminProRoom(getAdminDb(env), input.roomCode).catch(() => null);
  if (
    !room ||
    room.status !== 'registered' ||
    room.activationState !== 'unactivated' ||
    room.roomGeneration !== input.roomGeneration ||
    !ACCOUNT_ID_RE.test(input.accountId)
  ) {
    return null;
  }
  const issued = await callProRoomAdminObject(
    env,
    input.roomCode,
    input.roomGeneration,
    '/internal/admin/activation-claim',
    'POST',
    { targetAccountId: input.accountId },
  );
  return issued.response?.ok &&
    isValidAdminActivationLink(issued.payload, input.roomCode, input.roomGeneration)
    ? issued.payload
    : null;
}

async function isActiveProGrantAccount(env: AppEnv, accountId: string) {
  if (!ACCOUNT_ID_RE.test(accountId || '') || !env.MUSIXQUARE_AUTH_DB?.prepare) {
    throw new Error('ACCOUNT_STORE_UNAVAILABLE');
  }
  const statement = env.MUSIXQUARE_AUTH_DB.prepare(
    `SELECT 1 AS active FROM mxqr_accounts account
      WHERE account.account_id = ?1 AND account.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM mxqr_account_deletions deletion
           WHERE deletion.account_id = account.account_id
        )
      LIMIT 1`,
  ).bind(accountId);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return Number(row?.active) === 1;
}

function proGrantDependencies(env: AppEnv) {
  return {
    resolveAccountSession,
    inspectRoom: (roomCode: string, roomGeneration: number) =>
      inspectProGrantRoom(env, roomCode, roomGeneration),
    preflightVoucherRoom: (roomCode: string) => preflightProGrantVoucherRoom(env, roomCode),
    issueActivationHandoff: (input: unknown) => issueProGrantActivationHandoff(env, input),
    isAccountActive: (accountId: string) => isActiveProGrantAccount(env, accountId),
    verifyOwnerEntitlementBackfill: () =>
      verifyCanonicalOwnerEntitlementBackfill(env, getAdminDb(env)),
  };
}

function proRoomAdminResponseIdentityMatches(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
): payload is JsonObject & { roomCode: string; roomGeneration: number } {
  if (!isJsonObject(payload) || !isProRoomGeneration(roomGeneration)) {
    return false;
  }
  return payload.roomCode === roomCode && payload.roomGeneration === roomGeneration;
}

interface ProRoomAdminStatusPayload extends JsonObject {
  roomCode: string;
  roomGeneration: number;
  provisioned: boolean;
  status: string;
}

function isProRoomAdminStatusPayload(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
): payload is ProRoomAdminStatusPayload {
  return (
    proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) &&
    typeof payload.provisioned === 'boolean' &&
    typeof payload.status === 'string'
  );
}

interface OwnerAuthorityRemoval {
  accountId: string;
  removalId: string;
  ownerAuthorityEpoch: number;
  fencedCoordinatorEpoch: number;
  projectionAcked: boolean;
}

function normalizeOwnerAuthorityRemoval(value: unknown): OwnerAuthorityRemoval | null {
  if (
    !isJsonObject(value) ||
    typeof value.accountId !== 'string' ||
    !ACCOUNT_ID_RE.test(value.accountId) ||
    typeof value.removalId !== 'string' ||
    !OWNER_AUTHORITY_REMOVAL_ID_RE.test(value.removalId) ||
    typeof value.ownerAuthorityEpoch !== 'number' ||
    !Number.isSafeInteger(value.ownerAuthorityEpoch) ||
    value.ownerAuthorityEpoch < 1 ||
    typeof value.fencedCoordinatorEpoch !== 'number' ||
    !Number.isSafeInteger(value.fencedCoordinatorEpoch) ||
    value.fencedCoordinatorEpoch < 1 ||
    typeof value.projectionAcked !== 'boolean'
  ) {
    return null;
  }
  return {
    accountId: value.accountId,
    removalId: value.removalId,
    ownerAuthorityEpoch: value.ownerAuthorityEpoch,
    fencedCoordinatorEpoch: value.fencedCoordinatorEpoch,
    projectionAcked: value.projectionAcked,
  };
}

async function fenceProRoomSignalingForOwnerAccountDeletion(
  {
    roomCode,
    roomGeneration,
    removalId,
    removedOwnerAuthorityEpoch,
    fencedCoordinatorEpoch,
  }: {
    roomCode: string;
    roomGeneration: number;
    removalId: string;
    removedOwnerAuthorityEpoch: number;
    fencedCoordinatorEpoch: number;
  },
  env: AppEnv,
) {
  const namespace = env?.PRO_SIGNALING_ROOMS;
  if (
    !namespace ||
    typeof namespace.idFromName !== 'function' ||
    typeof namespace.get !== 'function' ||
    !isProRoomGeneration(roomGeneration) ||
    !OWNER_AUTHORITY_REMOVAL_ID_RE.test(removalId || '') ||
    !Number.isSafeInteger(removedOwnerAuthorityEpoch) ||
    removedOwnerAuthorityEpoch < 0 ||
    !Number.isSafeInteger(fencedCoordinatorEpoch) ||
    fencedCoordinatorEpoch < 1
  ) {
    return false;
  }
  let result;
  try {
    const stub = namespace.get(namespace.idFromName(proRoomObjectName(roomCode, roomGeneration)));
    result = await fetchServiceBindingResponse(
      (boundedRequest) => stub.fetch(boundedRequest),
      new Request('https://signaling.internal' + roomServiceRoutes.ownerAccountDeleted, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mxqr-pro-room-code': roomCode,
          'x-mxqr-pro-room-generation': proRoomGenerationHeaderValue(roomGeneration),
        },
        body: JSON.stringify({
          roomCode,
          roomGeneration,
          removalId,
          removedOwnerAuthorityEpoch,
          fencedCoordinatorEpoch,
        }),
      }),
      PRO_ROOM_SERVICE_CONTROL_RESPONSE_MAX_BYTES,
    );
  } catch {
    return false;
  }
  if (!result) return false;
  const response = result.response;
  if (!response.ok) return false;
  const payload = parseServiceJsonBytes(result.bytes);
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    payload.ok !== true ||
    payload.status !== 'suspended' ||
    payload.reason !== 'owner_account_deleted' ||
    typeof payload.changed !== 'boolean' ||
    payload.removalId !== removalId ||
    payload.removedOwnerAuthorityEpoch !== removedOwnerAuthorityEpoch ||
    payload.fencedCoordinatorEpoch !== fencedCoordinatorEpoch ||
    typeof payload.effectiveCoordinatorEpoch !== 'number' ||
    !Number.isSafeInteger(payload.effectiveCoordinatorEpoch)
  ) {
    return false;
  }
  const effectiveCoordinatorEpoch = payload.effectiveCoordinatorEpoch;
  if (payload.fenceStatus === 'installed') {
    return effectiveCoordinatorEpoch === fencedCoordinatorEpoch;
  }
  if (payload.fenceStatus === 'stale') {
    return payload.changed === false && effectiveCoordinatorEpoch > fencedCoordinatorEpoch;
  }
  return false;
}

interface ProRoomAuthorityPurgePayload extends JsonObject {
  roomCode: string;
  roomGeneration: number;
  ok: true;
  ownerAuthorityRemoved: boolean;
  removalId: string | null;
  removedOwnerAuthorityEpoch: number | null;
  fencedCoordinatorEpoch: number | null;
  projectionAcked: boolean;
  removedSessions: number;
  status: 'unactivated' | 'active' | 'suspended';
  suspensionReason?: string | null;
}

function isProRoomAuthorityPurgePayload(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
): payload is ProRoomAuthorityPurgePayload {
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    payload.ok !== true ||
    typeof payload.ownerAuthorityRemoved !== 'boolean' ||
    (payload.removalId !== null &&
      (typeof payload.removalId !== 'string' ||
        !OWNER_AUTHORITY_REMOVAL_ID_RE.test(payload.removalId))) ||
    (payload.removedOwnerAuthorityEpoch !== null &&
      (typeof payload.removedOwnerAuthorityEpoch !== 'number' ||
        !Number.isSafeInteger(payload.removedOwnerAuthorityEpoch) ||
        payload.removedOwnerAuthorityEpoch < 0)) ||
    (payload.fencedCoordinatorEpoch !== null &&
      (typeof payload.fencedCoordinatorEpoch !== 'number' ||
        !Number.isSafeInteger(payload.fencedCoordinatorEpoch) ||
        payload.fencedCoordinatorEpoch < 1)) ||
    typeof payload.projectionAcked !== 'boolean' ||
    typeof payload.removedSessions !== 'number' ||
    !Number.isSafeInteger(payload.removedSessions) ||
    payload.removedSessions < 0 ||
    (payload.status !== 'unactivated' &&
      payload.status !== 'active' &&
      payload.status !== 'suspended') ||
    (payload.status === 'suspended'
      ? typeof payload.suspensionReason !== 'string' ||
        !['operator_suspended', 'owner_account_deleted', 'ownership_transfer_pending'].includes(
          payload.suspensionReason,
        )
      : payload.suspensionReason != null)
  ) {
    return false;
  }
  return true;
}

/** Every stop of the purge below reads the same to its caller; the log says which one. */
function accountAuthorityPurgeStopped(
  step: string,
  cause: { status?: number | null; errorClass?: string } = {},
): false {
  warnOncePerMinute('[PRO account authority] purge stopped', { step, ...cause });
  return false;
}

async function purgeProRoomAccountAuthority(
  {
    accountId,
    roomCode,
    roomGeneration,
  }: {
    accountId: string;
    roomCode: string;
    roomGeneration: number;
  },
  env: AppEnv,
) {
  if (!isProRoomGeneration(roomGeneration)) return false;
  // Capture before asking the canonical room to remove authority. A duplicate
  // cleanup may finish that removal and transfer the room while this request
  // is awaiting D1; its newer fence must not be overwritten by this old writer.
  const developerDb = getDeveloperApiAdminDb(env);
  if (!developerDb?.prepare) return accountAuthorityPurgeStopped('developer_db_missing');
  let expectedFenceDigest: string | null;
  try {
    const existingFence = await developerDb
      .prepare(
        `SELECT fence_digest FROM mxqr_developer_api_room_authority_fences
          WHERE room_code = ?1 AND room_generation = ?2 LIMIT 1`,
      )
      .bind(roomCode, roomGeneration)
      .first<{ fence_digest: unknown }>();
    if (
      existingFence &&
      (typeof existingFence.fence_digest !== 'string' ||
        !FENCE_DIGEST_RE.test(existingFence.fence_digest))
    ) {
      return accountAuthorityPurgeStopped('developer_fence_invalid');
    }
    expectedFenceDigest = existingFence ? (existingFence.fence_digest as string) : null;
  } catch (error) {
    return accountAuthorityPurgeStopped('developer_fence_read', {
      errorClass: logErrorClass(error),
    });
  }
  // The PRO Durable Object is the only authority that may decide whether this
  // account is still the owner. Purge there first, in the same serialized
  // mutation that revokes owner authority and leaves projectionAcked=false.
  // This removes the classify -> transfer -> fence TOCTOU window: a transfer
  // cannot commit between the decision and the purge, and cannot reactivate
  // the room until the exact removal projection is acknowledged below.
  const result = await callProRoomAdminObject(
    env,
    roomCode,
    roomGeneration,
    '/internal/admin/account-authority/purge',
    'POST',
    { accountId },
  );
  const payload = result.payload;
  if (
    result.response?.ok !== true ||
    !isProRoomAuthorityPurgePayload(payload, roomCode, roomGeneration)
  ) {
    return accountAuthorityPurgeStopped('room_purge', { status: result.response?.status ?? null });
  }
  if (!payload.ownerAuthorityRemoved) {
    return (
      (payload.removalId === null &&
        payload.removedOwnerAuthorityEpoch === null &&
        payload.fencedCoordinatorEpoch === null &&
        payload.projectionAcked === true) ||
      accountAuthorityPurgeStopped('room_purge_result')
    );
  }
  if (
    payload.status !== 'suspended' ||
    payload.suspensionReason !== 'owner_account_deleted' ||
    typeof payload.removalId !== 'string' ||
    !OWNER_AUTHORITY_REMOVAL_ID_RE.test(payload.removalId) ||
    typeof payload.removedOwnerAuthorityEpoch !== 'number' ||
    !Number.isSafeInteger(payload.removedOwnerAuthorityEpoch) ||
    typeof payload.fencedCoordinatorEpoch !== 'number' ||
    !Number.isSafeInteger(payload.fencedCoordinatorEpoch) ||
    payload.fencedCoordinatorEpoch < 1
  ) {
    return accountAuthorityPurgeStopped('room_purge_result');
  }
  // Only an exact owner-removal result may fence signaling. Participant
  // deletion and a stale retry after a completed transfer remain no-ops. If
  // signaling is temporarily unavailable, the unacknowledged durable removal
  // keeps the room suspended and blocks transfer until the minute retry
  // installs this fence and completes the projection.
  const removalId = payload.removalId;
  const removedOwnerAuthorityEpoch = payload.removedOwnerAuthorityEpoch;
  const fencedCoordinatorEpoch = payload.fencedCoordinatorEpoch;
  if (
    !(await fenceProRoomSignalingForOwnerAccountDeletion(
      {
        roomCode,
        roomGeneration,
        removalId,
        removedOwnerAuthorityEpoch,
        fencedCoordinatorEpoch,
      },
      env,
    ))
  ) {
    return accountAuthorityPurgeStopped('signaling_fence');
  }

  const adminDb = getAdminDb(env);
  if (!adminDb?.prepare) return accountAuthorityPurgeStopped('registry_missing');
  let room;
  try {
    room = await readAdminProRoom(adminDb, roomCode);
  } catch (error) {
    return accountAuthorityPurgeStopped('registry_read', { errorClass: logErrorClass(error) });
  }
  if (
    !room ||
    room.roomGeneration !== roomGeneration ||
    ['decommissioning', 'decommissioned'].includes(room.status)
  ) {
    return accountAuthorityPurgeStopped('registry_room');
  }

  try {
    const fenceDigest = await developerApiAuthorityFenceDigest(
      env,
      'owner-account-deleted',
      `${roomCode}\u0000${roomGeneration}\u0000${accountId}\u0000${removalId}\u0000${removedOwnerAuthorityEpoch}\u0000${fencedCoordinatorEpoch}`,
    );
    await revokeDeveloperApiKeysForAuthorityChange(env, roomCode, roomGeneration, {
      source: 'account-delete',
      reason: 'owner_account_deleted',
      fenceDigest,
      expected: expectedFenceDigest,
    });
    // The exact ACK serializes the registry projection with the next transfer
    // inside the canonical DO. Writing it here after a read would leave another
    // cross-database window even though the Developer fence above is protected.
    const acknowledged = await callProRoomAdminObject(
      env,
      roomCode,
      roomGeneration,
      '/internal/admin/account-authority/purge/ack',
      'POST',
      { accountId, removalId, removedOwnerAuthorityEpoch, fencedCoordinatorEpoch },
    );
    const ackPayload = acknowledged.payload;
    return (
      (acknowledged.response?.ok === true &&
        proRoomAdminResponseIdentityMatches(ackPayload, roomCode, roomGeneration) &&
        ackPayload.ok === true &&
        ackPayload.status === 'suspended' &&
        ackPayload.suspensionReason === 'owner_account_deleted' &&
        ackPayload.ownerAuthorityRemoved === true &&
        ackPayload.removalId === removalId &&
        ackPayload.removedOwnerAuthorityEpoch === removedOwnerAuthorityEpoch &&
        ackPayload.fencedCoordinatorEpoch === fencedCoordinatorEpoch &&
        ackPayload.projectionAcked === true &&
        typeof ackPayload.changed === 'boolean') ||
      accountAuthorityPurgeStopped('room_purge_ack', {
        status: acknowledged.response?.status ?? null,
      })
    );
  } catch (error) {
    // Account deletion remains fenced and is retried by the minute cleanup
    // job. The DO is already suspended, so failure cannot restore authority.
    return accountAuthorityPurgeStopped('developer_fence_write', {
      errorClass: logErrorClass(error),
    });
  }
}

export async function purgeProRoomAccountAuthorityForTests(
  input: { accountId: string; roomCode: string; roomGeneration: number },
  env: unknown,
) {
  if (!isAppEnv(env)) throw new TypeError('App Worker environment unavailable');
  return purgeProRoomAccountAuthority(input, env);
}

function proRoomObjectError(result: { response: Response | null; payload: unknown }) {
  if (!result.response) return json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502);
  if (!result.payload || typeof result.payload !== 'object' || Array.isArray(result.payload)) {
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }
  return json(result.payload, result.response.status);
}

async function markAdminProRoomDecommissioning(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  nowMs: number = Date.now(),
) {
  await ensureAdminProRoomRegistry(db);
  const result = await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
       SET status = 'decommissioning', suspension_reason = NULL,
           activation_state = 'unactivated', updated_at = ?3
       WHERE room_code = ?1
         AND room_generation = ?2
         AND status NOT IN ('decommissioning', 'decommissioned')`,
    )
    .bind(roomCode, roomGeneration, nowMs)
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

async function markAdminProRoomDecommissioned(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  requestId: string,
  nowMs: number = Date.now(),
) {
  await ensureAdminProRoomRegistry(db);
  await db
    .prepare(
      `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
        (room_code, room_generation, status, decommissioned_at, request_id)
       VALUES (?1, ?2, 'decommissioned', ?4, ?3)`,
    )
    .bind(roomCode, roomGeneration, requestId || null, nowMs)
    .run();
  const result = await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
       SET label = 'Decommissioned PRO room', status = 'decommissioned',
           suspension_reason = NULL, activation_state = 'unactivated', updated_at = ?3
       WHERE room_code = ?1 AND room_generation = ?2`,
    )
    .bind(roomCode, roomGeneration, nowMs)
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

async function retireDecommissionedAccountProRoomEdges(
  env: AppEnv,
  { sinceMs = null }: { sinceMs?: number | null } = {},
) {
  const adminDb = getAdminDb(env);
  if (!adminDb?.prepare || !env.MUSIXQUARE_AUTH_DB?.prepare) {
    return { configured: false, retired: false };
  }
  const normalizedSince =
    typeof sinceMs === 'number' && Number.isSafeInteger(sinceMs) && sinceMs > 0 ? sinceMs : null;
  let cursor: {
    revision: number;
    completedAt: number | null;
    roomCode: string | null;
    roomGeneration: number | null;
  } | null = null;
  if (normalizedSince === null) {
    const cursorStatement = adminDb.prepare(
      `SELECT revision, completed_at, room_code, room_generation
         FROM mxqr_pro_room_retirement_cursor WHERE singleton = 1`,
    );
    const row =
      typeof cursorStatement.first === 'function'
        ? await cursorStatement.first()
        : (await cursorStatement.all()).results[0];
    const reset =
      row?.completed_at === null && row.room_code === null && row.room_generation === null;
    if (
      !row ||
      !Number.isSafeInteger(row.revision) ||
      Number(row.revision) < 0 ||
      Number(row.revision) >= Number.MAX_SAFE_INTEGER ||
      (!reset &&
        (!Number.isSafeInteger(row.completed_at) ||
          Number(row.completed_at) < 0 ||
          typeof row.room_code !== 'string' ||
          !/^0\d{5}$/.test(row.room_code) ||
          !isProRoomGeneration(row.room_generation)))
    ) {
      console.warn('[PRO retirement] full repair cursor is unavailable');
      return { configured: true, retired: false, entitlementsRevoked: false };
    }
    cursor = {
      revision: Number(row.revision),
      completedAt: reset ? null : Number(row.completed_at),
      roomCode: reset ? null : String(row.room_code),
      roomGeneration: reset ? null : Number(row.room_generation),
    };
  }
  const statement = adminDb.prepare(
    `SELECT room_code, room_generation, completed_at
         FROM (
           SELECT room_code, room_generation, MAX(completed_at) AS completed_at
             FROM (
               SELECT room_code, room_generation, decommissioned_at AS completed_at
                 FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
                WHERE status = 'decommissioned'
               UNION ALL
               SELECT room_code, room_generation, updated_at AS completed_at
                 FROM ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
                WHERE status = 'decommissioned'
             )
            GROUP BY room_code, room_generation
         )
        ${
          normalizedSince !== null
            ? 'WHERE completed_at >= ?1'
            : cursor?.completedAt !== null
              ? 'WHERE (completed_at, room_code, room_generation) > (?1, ?2, ?3)'
              : ''
        }
        ORDER BY completed_at ${normalizedSince !== null ? 'DESC' : 'ASC'}, room_code ASC, room_generation ASC
        LIMIT 5000`,
  );
  const bound =
    normalizedSince !== null
      ? statement.bind(normalizedSince)
      : cursor && cursor.completedAt !== null
        ? statement.bind(cursor.completedAt, cursor.roomCode, cursor.roomGeneration)
        : statement;
  const result = await bound.all();
  const incarnations = (result?.results || [])
    .map((row) => ({
      roomCode: typeof row?.room_code === 'string' ? row.room_code : '',
      roomGeneration: Number(row?.room_generation),
    }))
    .filter(
      ({ roomCode, roomGeneration }) =>
        /^0\d{5}$/.test(roomCode) && isProRoomGeneration(roomGeneration),
    );
  let entitlementsRevoked = true;
  for (let offset = 0; offset < incarnations.length; offset += 20) {
    const chunk = incarnations.slice(offset, offset + 20);
    const revoked = await Promise.all(
      chunk.map(({ roomCode, roomGeneration }) =>
        revokeProRoomEntitlement(env, { roomCode, roomGeneration }).catch(() => false),
      ),
    );
    if (revoked.some((value) => value !== true)) entitlementsRevoked = false;
  }
  if (!entitlementsRevoked) {
    console.warn('[PRO entitlement] decommission reconciliation remains pending');
  }
  const retired = { configured: true, retired: incarnations.length > 0 };
  for (let offset = 0; offset < incarnations.length; offset += 40) {
    try {
      const chunk = await retireAccountProRoomLinkBatch(
        env,
        incarnations.slice(offset, offset + 40),
      );
      if (!chunk.configured || !chunk.retired) retired.retired = false;
    } catch {
      // Preserve the shared helper's throwing contract for direct callers;
      // this cyclic sweep alone must continue after a failed chunk.
      retired.retired = false;
    }
  }
  if (!retired.retired && incarnations.length > 0) {
    console.warn('[PRO account edge] decommission reconciliation remains pending');
  }
  if (cursor) {
    // Advance after attempting every bounded chunk, even when a storage
    // boundary failed. Wrapping revisits failed and late-written edges;
    // keeping a failed page forever would starve every later incarnation.
    const last = (result?.results || []).length === 5000 ? result.results.at(-1) : null;
    try {
      await adminDb
        .prepare(
          `UPDATE mxqr_pro_room_retirement_cursor
            SET completed_at = ?1, room_code = ?2, room_generation = ?3, revision = revision + 1
          WHERE singleton = 1 AND revision = ?4`,
        )
        .bind(
          last?.completed_at ?? null,
          last?.room_code ?? null,
          last?.room_generation ?? null,
          cursor.revision,
        )
        .run();
    } catch {
      console.warn('[PRO retirement] full repair cursor advancement failed');
      return { configured: true, retired: false, entitlementsRevoked };
    }
  }
  return { ...retired, entitlementsRevoked };
}

export async function retireDecommissionedAccountProRoomEdgesForTests(
  env: unknown,
  options: { sinceMs?: number | null } = {},
) {
  if (!isAppEnv(env)) throw new TypeError('App Worker environment unavailable');
  return retireDecommissionedAccountProRoomEdges(env, options);
}

interface AdminActivationLink extends JsonObject {
  activationUrl: string;
  expiresAt: number;
}

function isValidAdminActivationLink(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
): payload is AdminActivationLink & { roomCode: string; roomGeneration: number } {
  const nowMs = Date.now();
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    typeof payload.activationUrl !== 'string' ||
    typeof payload.expiresAt !== 'number' ||
    !Number.isSafeInteger(payload.expiresAt) ||
    payload.expiresAt <= nowMs ||
    payload.expiresAt > nowMs + PRO_ROOM_ACTIVATION_CLAIM_MAX_LIFETIME_MS + 5_000
  ) {
    return false;
  }
  try {
    const url = new URL(payload.activationUrl);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'musixquare.com' &&
      url.port === '' &&
      url.pathname === `/${roomCode}` &&
      url.search === '' &&
      url.hash.startsWith('#pro-claim=') &&
      url.hash.length > '#pro-claim='.length
    );
  } catch {
    return false;
  }
}

interface AdminOwnerRecoveryLink extends JsonObject {
  recoveryUrl: string;
  ownerAccountLinked: true;
  expiresAt: number;
}

function isProClaimFragment(hash: string, purpose: 'recovery' | 'transfer'): boolean {
  const prefix = `#pro-${purpose}=${PRO_CLAIM_MARKER}.`;
  return (
    hash.startsWith(prefix) && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(hash.slice(prefix.length))
  );
}

function isValidAdminOwnerRecoveryLink(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
): payload is AdminOwnerRecoveryLink & { roomCode: string; roomGeneration: number } {
  const nowMs = Date.now();
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    typeof payload.recoveryUrl !== 'string' ||
    payload.ownerAccountLinked !== true ||
    typeof payload.expiresAt !== 'number' ||
    !Number.isSafeInteger(payload.expiresAt) ||
    payload.expiresAt <= nowMs ||
    payload.expiresAt > nowMs + ADMIN_PRO_ROOM_OWNER_RECOVERY_CLAIM_MAX_TTL_MS + 5_000
  ) {
    return false;
  }
  try {
    const url = new URL(payload.recoveryUrl);
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.hostname === 'musixquare.com' &&
      url.port === '' &&
      url.pathname === `/${roomCode}` &&
      url.search === '' &&
      isProClaimFragment(url.hash, 'recovery')
    );
  } catch {
    return false;
  }
}

function isValidAdminOwnerTransferLink(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
  targetAccountId: string,
): payload is JsonObject & {
  roomCode: string;
  roomGeneration: number;
  targetAccountId: string;
  claimGeneration: number;
  transferUrl: string;
  expiresAt: number;
} {
  const nowMs = Date.now();
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    payload.targetAccountId !== targetAccountId ||
    typeof payload.claimGeneration !== 'number' ||
    !Number.isSafeInteger(payload.claimGeneration) ||
    payload.claimGeneration < 0 ||
    typeof payload.transferUrl !== 'string' ||
    typeof payload.expiresAt !== 'number' ||
    !Number.isSafeInteger(payload.expiresAt) ||
    payload.expiresAt <= nowMs ||
    payload.expiresAt > nowMs + ADMIN_PRO_ROOM_OWNER_TRANSFER_CLAIM_MAX_TTL_MS + 5_000
  ) {
    return false;
  }
  try {
    const url = new URL(payload.transferUrl);
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.hostname === 'musixquare.com' &&
      url.port === '' &&
      url.pathname === `/${roomCode}` &&
      url.search === '' &&
      isProClaimFragment(url.hash, 'transfer')
    );
  } catch {
    return false;
  }
}

async function readActiveOwnerTransferTarget(env: AppEnv, targetAccountId: string) {
  if (!ACCOUNT_ID_RE.test(targetAccountId || '')) return null;
  const db = env.MUSIXQUARE_AUTH_DB;
  if (!db?.prepare) throw new Error('Account store unavailable');
  const statement = db
    .prepare(
      `SELECT account.account_id, account.nickname
         FROM mxqr_accounts AS account
        WHERE account.account_id = ?1
          AND account.status = 'active'
          AND account.profile_complete = 1
          AND account.nickname IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM mxqr_account_deletions AS deletion
             WHERE deletion.account_id = account.account_id
          )
        LIMIT 1`,
    )
    .bind(targetAccountId);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  if (
    row?.account_id !== targetAccountId ||
    typeof row.nickname !== 'string' ||
    !row.nickname.trim()
  ) {
    return null;
  }
  return { accountId: targetAccountId, nickname: row.nickname.trim() };
}

async function resolveActiveOwnerTransferTarget(env: AppEnv, targetReference: unknown) {
  if (typeof targetReference === 'string' && ACCOUNT_ID_RE.test(targetReference)) {
    return readActiveOwnerTransferTarget(env, targetReference);
  }
  if (typeof targetReference !== 'string' || targetReference !== targetReference.trim()) {
    return null;
  }
  const normalizedNickname = normalizeAccountNickname(targetReference);
  const nicknameKey = normalizedNickname ? accountNicknameKey(normalizedNickname) : null;
  if (!normalizedNickname || !nicknameKey) return null;
  const db = env.MUSIXQUARE_AUTH_DB;
  if (!db?.prepare) throw new Error('Account store unavailable');
  // The exact stored name goes first: a key saved before the comparison left
  // out selectors can still have its earlier form, and then the current key
  // finds nobody or another account whose name only looks the same.
  const statement = db
    .prepare(
      `SELECT account.account_id, account.nickname
         FROM mxqr_accounts AS account
        WHERE account.account_id = (
            SELECT named.account_id FROM mxqr_accounts AS named
             WHERE named.nickname = ?2 OR named.nickname_key = ?1
             ORDER BY named.nickname = ?2 DESC
             LIMIT 1
          )
          AND account.status = 'active'
          AND account.profile_complete = 1
          AND account.nickname IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM mxqr_account_deletions AS deletion
             WHERE deletion.account_id = account.account_id
          )
        LIMIT 1`,
    )
    .bind(nicknameKey, normalizedNickname);
  const row =
    typeof statement.first === 'function'
      ? await statement.first<{
          account_id: unknown;
          nickname: unknown;
        }>()
      : (
          await statement.all<{
            account_id: unknown;
            nickname: unknown;
          }>()
        ).results[0] || null;
  const storedNickname = normalizeAccountNickname(row?.nickname);
  if (
    typeof row?.account_id !== 'string' ||
    !ACCOUNT_ID_RE.test(row.account_id) ||
    !storedNickname ||
    accountNicknameKey(storedNickname) !== nicknameKey
  ) {
    return null;
  }
  return { accountId: row.account_id, nickname: storedNickname };
}

function getDeveloperApiAdminDb(env: AppEnv): D1Database | undefined {
  return env.DEVELOPER_API_DB;
}

function developerApiAdminPepper(env: AppEnv) {
  const pepper = String(env.MXQR_DEVELOPER_API_KEY_PEPPER || '');
  return pepper.length >= 32 ? pepper : '';
}

function developerApiScopeNames(scopeMask: unknown) {
  if (
    typeof scopeMask !== 'number' ||
    !Number.isSafeInteger(scopeMask) ||
    scopeMask <= 0 ||
    scopeMask > ADMIN_DEVELOPER_API_KEY_ALL_SCOPE_BITS ||
    (scopeMask & ~ADMIN_DEVELOPER_API_KEY_ALL_SCOPE_BITS) !== 0
  ) {
    return null;
  }
  return Object.entries(ADMIN_DEVELOPER_API_KEY_SCOPES)
    .filter(([, bit]) => (scopeMask & bit) !== 0)
    .map(([scope]) => scope);
}

function developerApiKeyStatus(
  row: { status: 'active' | 'revoked'; expires_at: number; revoked_at: number | null },
  nowMs: number,
) {
  if (row.status === 'active') return row.expires_at <= nowMs ? 'expired' : 'active';
  return row.revoked_at === row.expires_at ? 'expired' : 'revoked';
}

interface AdminDeveloperApiKeyRecord {
  keyId: string;
  roomGeneration: number;
  label: string;
  scopes: string[];
  status: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  revokedAt: number | null;
  lastUsedAt: number | null;
}

function normalizeAdminDeveloperApiKeyRow(
  row: Record<string, unknown>,
  nowMs: number = Date.now(),
  expectedRoomGeneration: number | null = null,
): AdminDeveloperApiKeyRecord | null {
  const scopes = developerApiScopeNames(row?.scope_mask);
  const label = typeof row?.label === 'string' ? row.label : '';
  const roomGeneration = Number(row?.room_generation);
  const authorityEpoch = Number(row?.authority_epoch);
  const keyId = typeof row.key_id === 'string' ? row.key_id : '';
  const roomCode = typeof row.room_code === 'string' ? row.room_code : '';
  const status = row.status;
  const createdAt = row.created_at;
  const updatedAt = row.updated_at;
  const expiresAt = row.expires_at;
  const revokedAt = row.revoked_at;
  const lastUsedAt = row.last_used_hour;
  if (
    !ADMIN_DEVELOPER_API_KEY_ID_RE.test(keyId) ||
    !ADMIN_PRO_ROOM_CODE_RE.test(roomCode) ||
    !isProRoomGeneration(roomGeneration) ||
    !Number.isSafeInteger(authorityEpoch) ||
    authorityEpoch < 0 ||
    (expectedRoomGeneration !== null && roomGeneration !== expectedRoomGeneration) ||
    !label ||
    label.length > 64 ||
    !scopes ||
    (status !== 'active' && status !== 'revoked') ||
    typeof createdAt !== 'number' ||
    !Number.isSafeInteger(createdAt) ||
    createdAt < 0 ||
    typeof updatedAt !== 'number' ||
    !Number.isSafeInteger(updatedAt) ||
    updatedAt < createdAt ||
    typeof expiresAt !== 'number' ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= createdAt ||
    (status === 'active' && revokedAt !== null) ||
    (status === 'revoked' &&
      (typeof revokedAt !== 'number' ||
        !Number.isSafeInteger(revokedAt) ||
        revokedAt < createdAt)) ||
    (lastUsedAt !== null &&
      (typeof lastUsedAt !== 'number' || !Number.isSafeInteger(lastUsedAt) || lastUsedAt < 0))
  ) {
    return null;
  }
  const normalizedRevokedAt = typeof revokedAt === 'number' ? revokedAt : null;
  const normalizedLastUsedAt = typeof lastUsedAt === 'number' ? lastUsedAt : null;
  return {
    keyId,
    roomGeneration,
    label,
    scopes,
    status: developerApiKeyStatus(
      { status, expires_at: expiresAt, revoked_at: normalizedRevokedAt },
      nowMs,
    ),
    createdAt,
    updatedAt,
    expiresAt,
    revokedAt: normalizedRevokedAt,
    lastUsedAt: normalizedLastUsedAt,
  };
}

async function cleanupExpiredAdminDeveloperApiKeys(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  nowMs: number,
) {
  await db
    .prepare(
      `UPDATE mxqr_developer_api_keys
       SET status = 'revoked',
           revoked_at = expires_at,
           updated_at = CASE
             WHEN updated_at > expires_at THEN updated_at
             ELSE expires_at
           END
       WHERE room_code = ?1 AND room_generation = ?2
         AND status = 'active' AND expires_at <= ?3`,
    )
    .bind(roomCode, roomGeneration, nowMs)
    .run();
}

async function listAdminDeveloperApiKeys(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  nowMs: number,
) {
  const result = await db
    .prepare(
      `SELECT key_id, room_code, room_generation, authority_epoch, label, scope_mask, status,
              created_at, updated_at,
              expires_at, revoked_at, last_used_hour
       FROM mxqr_developer_api_keys
       WHERE room_code = ?1 AND room_generation = ?2
       ORDER BY created_at DESC
       LIMIT ?3`,
    )
    .bind(roomCode, roomGeneration, ADMIN_DEVELOPER_API_KEY_LIST_LIMIT)
    .all<Record<string, unknown>>();
  return (result?.results || [])
    .map((row) => normalizeAdminDeveloperApiKeyRow(row, nowMs, roomGeneration))
    .filter((key): key is AdminDeveloperApiKeyRecord => key !== null);
}

function adminDeveloperApiKeyListPayload(
  roomCode: string,
  roomGeneration: number,
  keys: AdminDeveloperApiKeyRecord[],
) {
  return {
    roomCode,
    roomGeneration,
    maxActiveKeys: ADMIN_DEVELOPER_API_KEY_MAX_ACTIVE,
    keys,
  };
}

type AdminDeveloperApiScopeName = keyof typeof ADMIN_DEVELOPER_API_KEY_SCOPES;

interface AdminDeveloperApiKeyIssue {
  label: string;
  days: number;
  scopes: AdminDeveloperApiScopeName[];
  requestId: string;
  roomGeneration: number;
  scopeMask: number;
}

function isAdminDeveloperApiScopeName(value: unknown): value is AdminDeveloperApiScopeName {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(ADMIN_DEVELOPER_API_KEY_SCOPES, value)
  );
}

// A whole number of days from 1 to 365 in every room, and No expiry in the
// Developer API smoke room only. The exact-key body keeps its one optional
// days field: a No expiry request sends ADMIN_DEVELOPER_API_KEY_NO_EXPIRY_DAYS
// there, so the requestId replay check compares the lifetime as before.
function isAdminDeveloperApiKeyLifetime(roomCode: string, days: unknown): days is number {
  return (
    typeof days === 'number' &&
    Number.isSafeInteger(days) &&
    ((days >= 1 && days <= ADMIN_DEVELOPER_API_KEY_MAX_DAYS) ||
      (roomCode === ADMIN_DEVELOPER_API_SMOKE_ROOM_CODE &&
        days === ADMIN_DEVELOPER_API_KEY_NO_EXPIRY_DAYS))
  );
}

function parseAdminDeveloperApiKeyIssueBody(
  body: unknown,
  roomCode: string,
): AdminDeveloperApiKeyIssue | null {
  if (!isJsonObject(body)) return null;
  const keys = Object.keys(body);
  if (
    !keys.includes('label') ||
    !keys.includes('scopes') ||
    !keys.includes('requestId') ||
    !keys.includes('roomGeneration') ||
    keys.some(
      (key: string) => !['label', 'days', 'scopes', 'requestId', 'roomGeneration'].includes(key),
    )
  ) {
    return null;
  }
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const days = body.days === undefined ? ADMIN_DEVELOPER_API_KEY_DEFAULT_DAYS : body.days;
  const rawScopes = body.scopes;
  const requestId = typeof body.requestId === 'string' ? body.requestId.toLowerCase() : '';
  if (
    !label ||
    label.length > 64 ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(label) ||
    !isAdminDeveloperApiKeyLifetime(roomCode, days) ||
    !Array.isArray(rawScopes) ||
    rawScopes.length < 1 ||
    rawScopes.length > Object.keys(ADMIN_DEVELOPER_API_KEY_SCOPES).length ||
    new Set(rawScopes).size !== rawScopes.length ||
    !rawScopes.every(isAdminDeveloperApiScopeName) ||
    !ADMIN_DEVELOPER_API_REQUEST_ID_RE.test(requestId) ||
    typeof body.roomGeneration !== 'number' ||
    !isProRoomGeneration(body.roomGeneration)
  ) {
    return null;
  }
  const scopes = rawScopes;
  return {
    label,
    days,
    scopes,
    requestId,
    roomGeneration: body.roomGeneration,
    scopeMask: scopes.reduce((mask, scope) => mask | ADMIN_DEVELOPER_API_KEY_SCOPES[scope], 0),
  };
}

async function deriveAdminDeveloperApiKeyMaterial(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  requestId: string,
) {
  const pepper = developerApiAdminPepper(env);
  const generationDomain = `${roomCode}\u0000${roomGeneration}`;
  const keyIdMaterial = await hmacSha256(
    pepper,
    `${developerAdminPurpose.issueId}\u0000${generationDomain}\u0000${requestId}`,
  );
  const secret = await hmacSha256(
    pepper,
    `${developerAdminPurpose.issueSecret}\u0000${generationDomain}\u0000${requestId}`,
  );
  return { keyId: keyIdMaterial.slice(0, 16), secret };
}

async function readAdminDeveloperApiKey(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  keyId: unknown,
) {
  const statement = db
    .prepare(
      `SELECT key_id, room_code, room_generation, authority_epoch, label, secret_digest,
              digest_version, scope_mask, status,
              created_at, updated_at, expires_at, revoked_at, last_used_hour
       FROM mxqr_developer_api_keys
       WHERE room_code = ?1 AND room_generation = ?2 AND key_id = ?3
       LIMIT 1`,
    )
    .bind(roomCode, roomGeneration, keyId);
  return typeof statement.first === 'function'
    ? await statement.first()
    : (await statement.all())?.results?.[0] || null;
}

function recoverAdminDeveloperApiKeyReplay(
  row: Record<string, unknown>,
  issue: AdminDeveloperApiKeyIssue,
  digest: string,
  nowMs: number,
  roomGeneration: number,
) {
  const key = normalizeAdminDeveloperApiKeyRow(row, nowMs, roomGeneration);
  const createdAt = typeof row.created_at === 'number' ? row.created_at : Number.NaN;
  const expiresAt = typeof row.expires_at === 'number' ? row.expires_at : Number.NaN;
  if (
    !key ||
    key.status !== 'active' ||
    !constantTimeEqual(String(row?.secret_digest || ''), digest) ||
    row?.digest_version !== DEVELOPER_KEY_DIGEST_VERSION ||
    row?.label !== issue.label ||
    row?.scope_mask !== issue.scopeMask ||
    expiresAt - createdAt !== issue.days * ADMIN_DEVELOPER_API_DAY_MS
  ) {
    return null;
  }
  return key;
}

type ProRoomDeveloperAuthority =
  | { state: 'active' | 'inactive'; epoch: number }
  | { state: 'invalid' | 'unavailable'; epoch: null };

async function readActiveProRoomDeveloperAuthority(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
): Promise<ProRoomDeveloperAuthority> {
  const status = await callProRoomAdminObject(
    env,
    roomCode,
    roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  if (!status.response) return { state: 'unavailable', epoch: null };
  const payload = status.payload;
  if (
    !status.response.ok ||
    !isProRoomAdminStatusPayload(payload, roomCode, roomGeneration) ||
    payload.provisioned !== true ||
    (payload.status !== 'unactivated' &&
      payload.status !== 'active' &&
      payload.status !== 'suspended') ||
    typeof payload.developerAuthorityEpoch !== 'number' ||
    !Number.isSafeInteger(payload.developerAuthorityEpoch) ||
    payload.developerAuthorityEpoch < 0 ||
    (payload.status === 'suspended'
      ? typeof payload.suspensionReason !== 'string' ||
        !['operator_suspended', 'owner_account_deleted', 'ownership_transfer_pending'].includes(
          payload.suspensionReason,
        )
      : payload.suspensionReason !== null)
  ) {
    return { state: 'invalid', epoch: null };
  }
  return payload.status === 'active'
    ? { state: 'active', epoch: payload.developerAuthorityEpoch }
    : { state: 'inactive', epoch: payload.developerAuthorityEpoch };
}

async function developerApiAuthorityFenceIsActive(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
) {
  const statement = db
    .prepare(
      `SELECT status
         FROM mxqr_developer_api_room_authority_fences
        WHERE room_code = ?1 AND room_generation = ?2
        LIMIT 1`,
    )
    .bind(roomCode, roomGeneration);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return row?.status === 'active';
}

async function removeDeveloperApiKeyAfterAuthorityChange(
  db: D1Database,
  {
    actorId,
    keyId,
    roomCode,
    roomGeneration,
    authorityEpoch,
    digest,
    result,
  }: {
    actorId: string;
    keyId: string;
    roomCode: string;
    roomGeneration: number;
    authorityEpoch: unknown;
    digest: string;
    result: string;
  },
) {
  const nowMs = Date.now();
  const removal = db
    .prepare(
      `DELETE FROM mxqr_developer_api_keys
        WHERE key_id = ?1 AND room_code = ?2 AND room_generation = ?3
          AND secret_digest = ?4 AND authority_epoch = ?5`,
    )
    .bind(keyId, roomCode, roomGeneration, digest, authorityEpoch);
  const audit = developerApiAdminAuditStatement(
    db,
    actorId,
    'key.issue',
    result,
    keyId,
    roomCode,
    roomGeneration,
    nowMs,
  );
  await runDeveloperApiAdminMutation(db, removal, audit, async () => {});
}

async function verifyAdminDeveloperApiKeyAuthority(
  env: AppEnv,
  db: D1Database,
  row: Record<string, unknown>,
  roomCode: string,
  roomGeneration: number,
) {
  const canonical = await readActiveProRoomDeveloperAuthority(env, roomCode, roomGeneration).catch(
    () => ({ state: 'unavailable', epoch: null }),
  );
  if (canonical.state === 'unavailable' || canonical.state === 'invalid') {
    return 'unavailable';
  }
  if (canonical.state !== 'active') return 'inactive';
  if (
    typeof row.authority_epoch !== 'number' ||
    !Number.isSafeInteger(row?.authority_epoch) ||
    row.authority_epoch < 0 ||
    row.authority_epoch !== canonical.epoch
  ) {
    return 'changed';
  }
  try {
    return (await developerApiAuthorityFenceIsActive(db, roomCode, roomGeneration))
      ? 'changed'
      : 'valid';
  } catch {
    return 'unavailable';
  }
}

async function adminDeveloperApiAuditActor(request: Request, env: AppEnv) {
  const sessionToken = readCookies(request).get(ADMIN_SESSION_COOKIE) || '';
  const accessIdentity =
    request.headers.get('cf-access-authenticated-user-email') ||
    request.headers.get('cf-access-jwt-assertion') ||
    '';
  return `admin_${(
    await hmacSha256(
      getAdminSessionSecret(env),
      `developer-api-admin-audit\u0000${sessionToken}\u0000${accessIdentity}`,
    )
  ).slice(0, 32)}`;
}

function developerApiAdminAuditStatement(
  db: D1Database,
  actorId: string,
  action: unknown,
  result: unknown,
  keyId: unknown,
  roomCode: string,
  roomGeneration: number,
  nowMs: number,
  { ignoreDuplicate = false } = {},
) {
  return db
    .prepare(
      `INSERT${ignoreDuplicate ? ' OR IGNORE' : ''} INTO mxqr_developer_api_admin_audit
        (actor_id, action, result, key_id, room_code, room_generation, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(actorId, action, result, keyId, roomCode, roomGeneration, nowMs);
}

function d1MutationChanged(result: D1Result<unknown> | undefined) {
  return Number(result?.meta?.changes || 0) === 1;
}

function developerApiAdminErrorChainIncludes(error: unknown, needle: string) {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const message =
      current instanceof Error
        ? current.message
        : isJsonObject(current) && typeof current.message === 'string'
          ? current.message
          : String(current);
    if (message.toLowerCase().includes(needle)) return true;
    current = current instanceof Error || isJsonObject(current) ? current.cause : undefined;
  }
  return false;
}

function isDeveloperApiActiveKeyLimitError(error: unknown) {
  return developerApiAdminErrorChainIncludes(error, 'developer_api_active_key_limit');
}

function isDeveloperApiAuditError(error: unknown) {
  return (
    (isJsonObject(error) && error.developerApiAuditFailure === true) ||
    developerApiAdminErrorChainIncludes(error, 'admin audit') ||
    developerApiAdminErrorChainIncludes(error, 'admin_audit') ||
    developerApiAdminErrorChainIncludes(error, 'audit unavailable')
  );
}

async function runDeveloperApiAdminMutation(
  db: D1Database,
  mutation: D1PreparedStatement,
  audit: D1PreparedStatement,
  cleanupOnAuditFailure: () => Promise<unknown>,
) {
  if (typeof db.batch === 'function') {
    const results = await db.batch([mutation, audit]);
    if (!Array.isArray(results) || results.length !== 2 || !d1MutationChanged(results[0])) {
      throw new Error('Developer API key mutation was not confirmed');
    }
    if (!d1MutationChanged(results[1])) {
      throw new Error('Developer API admin audit was not confirmed');
    }
    return;
  }

  const mutationResult = await mutation.run();
  if (!d1MutationChanged(mutationResult)) {
    throw new Error('Developer API key mutation was not confirmed');
  }
  try {
    const auditResult = await audit.run();
    if (!d1MutationChanged(auditResult)) {
      throw new Error('Developer API admin audit was not confirmed');
    }
  } catch (error) {
    await cleanupOnAuditFailure?.().catch(() => {});
    const wrapped = Object.assign(new Error('Developer API admin audit unavailable'), {
      cause: error,
      developerApiAuditFailure: true,
    });
    throw wrapped;
  }
}

/**
 * One write to the Developer API authority fence row of a room incarnation
 * (registry RO-25). `source` names the writer; it fixes the fence reason and
 * the key-revocation audit identity (`AUTHORITY_FENCE_WRITERS`).
 * - `account-delete`: compare-and-swap on the digest the purge read before
 *   asking the Durable Object (null when no row existed), so a stale purge
 *   cannot overwrite a newer transfer's fence.
 * - `owner-transfer` and `legacy-owner-detach`: no compare-and-swap
 *   (`expected: 'any'`). Whether transfers should compare and swap too is an
 *   open owner decision (D5); account-auth-operations.md lists every writer
 *   and the precedence (deletion suspends, a transfer reactivates).
 */
type AuthorityFenceWrite =
  | {
      readonly source: 'account-delete';
      readonly reason: 'owner_account_deleted';
      readonly fenceDigest: string;
      readonly expected: string | null;
    }
  | {
      readonly source: 'owner-transfer' | 'legacy-owner-detach';
      readonly reason: 'ownership_transfer_pending';
      readonly fenceDigest: string;
      readonly expected: 'any';
    };

/** Audit identity of each fence writer's key revocations. */
const AUTHORITY_FENCE_WRITERS = Object.freeze({
  'account-delete': { actorId: 'system:account-delete', auditResult: 'owner_account_deleted' },
  'owner-transfer': { actorId: 'system:owner-transfer', auditResult: 'ownership_transfer' },
  'legacy-owner-detach': {
    actorId: 'system:legacy-owner-detach',
    auditResult: 'legacy_duplicate_owner_detach',
  },
} satisfies Record<AuthorityFenceWrite['source'], { actorId: string; auditResult: string }>);

/**
 * The one activator of the Developer API authority fence (registry RO-25):
 * activates the fence for the incarnation, revokes its active keys and audits
 * each revocation, in one batch. `clearDeveloperApiAuthorityFence` is the one
 * clearer; the PRO room decommission deletes the row with the incarnation.
 */
async function revokeDeveloperApiKeysForAuthorityChange(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  write: AuthorityFenceWrite,
) {
  const db = getDeveloperApiAdminDb(env);
  if (!db?.prepare || typeof db.batch !== 'function') {
    throw new Error('DEVELOPER_API_ADMIN_DB_MISSING');
  }
  const { fenceDigest, reason: suspensionReason } = write;
  const writer = Object.hasOwn(AUTHORITY_FENCE_WRITERS, write.source)
    ? AUTHORITY_FENCE_WRITERS[write.source]
    : null;
  if (
    !writer ||
    !['owner_account_deleted', 'ownership_transfer_pending'].includes(suspensionReason) ||
    !FENCE_DIGEST_RE.test(fenceDigest)
  ) {
    throw new Error('INVALID_DEVELOPER_API_AUTHORITY_FENCE');
  }
  const { actorId, auditResult: result } = writer;
  const compareAndSwap = write.expected !== 'any';
  const revokedAtMs = Date.now();
  const statements = [
    db
      .prepare(
        `INSERT INTO mxqr_developer_api_room_authority_fences
          (room_code, room_generation, status, reason, fence_digest, fenced_at, updated_at)
         VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?5)
         ON CONFLICT(room_code, room_generation) DO UPDATE SET
           status = CASE
             WHEN mxqr_developer_api_room_authority_fences.fence_digest = excluded.fence_digest
              AND mxqr_developer_api_room_authority_fences.status = 'cleared'
             THEN 'cleared'
             ELSE 'active'
           END,
           reason = CASE
             WHEN mxqr_developer_api_room_authority_fences.fence_digest = excluded.fence_digest
              AND mxqr_developer_api_room_authority_fences.status = 'cleared'
             THEN mxqr_developer_api_room_authority_fences.reason
             ELSE excluded.reason
           END,
           fence_digest = excluded.fence_digest,
           fenced_at = CASE
             WHEN mxqr_developer_api_room_authority_fences.fence_digest = excluded.fence_digest
             THEN mxqr_developer_api_room_authority_fences.fenced_at
             ELSE excluded.fenced_at
           END,
           updated_at = MAX(mxqr_developer_api_room_authority_fences.updated_at, excluded.updated_at)
         WHERE ?6 = 0
            OR mxqr_developer_api_room_authority_fences.fence_digest = ?7
            OR mxqr_developer_api_room_authority_fences.fence_digest = excluded.fence_digest`,
      )
      .bind(
        roomCode,
        roomGeneration,
        suspensionReason,
        fenceDigest,
        revokedAtMs,
        compareAndSwap ? 1 : 0,
        compareAndSwap ? write.expected : null,
      ),
    db
      .prepare(
        `UPDATE mxqr_developer_api_keys
            SET status = 'revoked', revoked_at = ?3, updated_at = ?3
          WHERE room_code = ?1 AND room_generation = ?2 AND status = 'active'
            AND EXISTS (
              SELECT 1 FROM mxqr_developer_api_room_authority_fences AS fence
               WHERE fence.room_code = ?1 AND fence.room_generation = ?2
                 AND fence.status = 'active' AND fence.fence_digest = ?4
            )`,
      )
      .bind(roomCode, roomGeneration, revokedAtMs, fenceDigest),
    db
      .prepare(
        `INSERT OR IGNORE INTO mxqr_developer_api_admin_audit
          (actor_id, action, result, key_id, room_code, room_generation, created_at)
         SELECT ?1, 'key.revoke', ?2, key.key_id, key.room_code,
                key.room_generation, ?5
           FROM mxqr_developer_api_keys AS key
          WHERE key.room_code = ?3 AND key.room_generation = ?4
            AND key.status = 'revoked' AND key.revoked_at = ?5`,
      )
      .bind(actorId, result, roomCode, roomGeneration, revokedAtMs),
  ];
  const results = await db.batch(statements);
  if (!Array.isArray(results) || results.length !== statements.length) {
    throw new Error('DEVELOPER_API_AUTHORITY_REVOCATION_NOT_CONFIRMED');
  }

  const fenceStatement = db
    .prepare(
      `SELECT status, reason, fence_digest, fenced_at, updated_at
         FROM mxqr_developer_api_room_authority_fences
        WHERE room_code = ?1 AND room_generation = ?2
        LIMIT 1`,
    )
    .bind(roomCode, roomGeneration);
  const fence =
    typeof fenceStatement.first === 'function'
      ? await fenceStatement.first<{ fence_digest: unknown; status: unknown }>()
      : (await fenceStatement.all<{ fence_digest: unknown; status: unknown }>()).results[0] || null;
  if (
    !fence ||
    fence.fence_digest !== fenceDigest ||
    typeof fence.status !== 'string' ||
    !['active', 'cleared'].includes(fence.status)
  ) {
    throw new Error('DEVELOPER_API_AUTHORITY_FENCE_NOT_CONFIRMED');
  }
  const remaining = await db
    .prepare(
      `SELECT key_id FROM mxqr_developer_api_keys
        WHERE room_code = ?1 AND room_generation = ?2 AND status = 'active'
          AND EXISTS (
            SELECT 1 FROM mxqr_developer_api_room_authority_fences AS fence
             WHERE fence.room_code = ?1 AND fence.room_generation = ?2
               AND fence.status = 'active' AND fence.fence_digest = ?3
          )
        LIMIT 1`,
    )
    .bind(roomCode, roomGeneration, fenceDigest)
    .all();
  if ((remaining?.results || []).length > 0) {
    throw new Error('DEVELOPER_API_AUTHORITY_REVOCATION_INCOMPLETE');
  }
  return {
    revokedAtMs,
    revokedKeyCount: Number(results[1]?.meta?.changes || 0),
    fenceDigest,
    fenceStatus: fence.status,
  };
}

async function developerApiAuthorityFenceDigest(env: AppEnv, purpose: string, material: string) {
  const secret = String(env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET || '');
  if (secret.length < 32) throw new Error('PRO_ACCOUNT_ASSERTION_SECRET_MISSING');
  return hmacSha256(secret, `${developerAdminPurpose.fence}\u0000${purpose}\u0000${material}`);
}

/**
 * The one clearer of the Developer API authority fence (registry RO-25): the
 * owner-transfer saga clears only its own digest, so a deletion fence written
 * over it stays active.
 */
async function clearDeveloperApiAuthorityFence(
  env: AppEnv,
  roomCode: string,
  roomGeneration: number,
  fenceDigest: unknown,
) {
  const db = getDeveloperApiAdminDb(env);
  if (!db?.prepare || typeof fenceDigest !== 'string' || !FENCE_DIGEST_RE.test(fenceDigest)) {
    return false;
  }
  await db
    .prepare(
      `UPDATE mxqr_developer_api_room_authority_fences
          SET status = 'cleared', updated_at = ?4
        WHERE room_code = ?1 AND room_generation = ?2
          AND fence_digest = ?3 AND status = 'active'`,
    )
    .bind(roomCode, roomGeneration, fenceDigest, Date.now())
    .run();
  const statement = db
    .prepare(
      `SELECT status, fence_digest
         FROM mxqr_developer_api_room_authority_fences
        WHERE room_code = ?1 AND room_generation = ?2
        LIMIT 1`,
    )
    .bind(roomCode, roomGeneration);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return row?.status === 'cleared' && row?.fence_digest === fenceDigest;
}

export function isFenceDigestForTests(value: unknown) {
  return typeof value === 'string' && FENCE_DIGEST_RE.test(value);
}

/**
 * The transfer link's body: exactly `{claimToken, requestId}`. The `newPin`
 * that Apps 9.0.0 to 9.0.3 also sent (before the 2026-10-23 owner decision
 * that a transfer turns the entry password off) is refused here, before an
 * intent is recorded; those Apps are below the 787 build floor.
 */
function ownerTransferRequestIdFromBodyBytes(bytes: Uint8Array | null) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return null;
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return null;
  }
  if (
    !isJsonObject(body) ||
    Object.keys(body).length !== 2 ||
    !Object.hasOwn(body, 'claimToken') ||
    !Object.hasOwn(body, 'requestId') ||
    typeof body.claimToken !== 'string' ||
    body.claimToken.length < 32 ||
    body.claimToken.length > 4096 ||
    typeof body.requestId !== 'string' ||
    !/^[A-Za-z0-9_-]{16,64}$/.test(body.requestId)
  ) {
    return null;
  }
  return body.requestId;
}

interface OwnerTransferClaimSelector {
  roomCode: string;
  roomGeneration: number;
  targetAccountId: string;
  claimGeneration: number;
  expiresAtMs: number;
}

function ownerTransferClaimSelector(bytes: Uint8Array | null): OwnerTransferClaimSelector | null {
  try {
    if (!ownerTransferRequestIdFromBodyBytes(bytes) || !bytes) return null;
    const body: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes),
    );
    if (!isJsonObject(body) || typeof body.claimToken !== 'string') return null;
    const parts = body.claimToken.split('.');
    if (
      parts.length !== 3 ||
      parts[0] !== PRO_CLAIM_MARKER ||
      !parts[1] ||
      !/^[A-Za-z0-9_-]+$/.test(parts[1]) ||
      !/^[A-Za-z0-9_-]{43}$/.test(parts[2] || '')
    )
      return null;
    const text = base64UrlToString(parts[1]);
    if (stringToBase64Url(text) !== parts[1]) return null;
    const payload: unknown = JSON.parse(text);
    const keys = [
      'v',
      'purpose',
      'roomCode',
      'roomGeneration',
      'targetAccountId',
      'claimGeneration',
      'ownerAuthorityEpoch',
      'iat',
      'exp',
      'nonce',
    ];
    if (
      !isJsonObject(payload) ||
      Object.keys(payload).length !== keys.length ||
      keys.some((key) => !Object.hasOwn(payload, key)) ||
      payload.v !== 1 ||
      payload.purpose !== 'pro-room-owner-transfer' ||
      typeof payload.roomCode !== 'string' ||
      !ADMIN_PRO_ROOM_CODE_RE.test(payload.roomCode) ||
      !isProRoomGeneration(payload.roomGeneration) ||
      typeof payload.targetAccountId !== 'string' ||
      !ACCOUNT_ID_RE.test(payload.targetAccountId) ||
      typeof payload.claimGeneration !== 'number' ||
      !Number.isSafeInteger(payload.claimGeneration) ||
      payload.claimGeneration < 0 ||
      typeof payload.ownerAuthorityEpoch !== 'number' ||
      !Number.isSafeInteger(payload.ownerAuthorityEpoch) ||
      payload.ownerAuthorityEpoch < 0 ||
      typeof payload.iat !== 'number' ||
      !Number.isSafeInteger(payload.iat) ||
      payload.iat < 0 ||
      payload.iat > Date.now() + 60_000 ||
      typeof payload.exp !== 'number' ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat > ADMIN_PRO_ROOM_OWNER_TRANSFER_INTENT_TTL_MS ||
      typeof payload.nonce !== 'string' ||
      !/^[A-Za-z0-9_-]{16,128}$/.test(payload.nonce)
    )
      return null;
    // This is an untrusted D1 selector, never claim authentication. The PRO
    // Worker alone verifies the signature and can authorize PREPARE.
    return {
      roomCode: payload.roomCode,
      roomGeneration: payload.roomGeneration,
      targetAccountId: payload.targetAccountId,
      claimGeneration: payload.claimGeneration,
      expiresAtMs: payload.exp,
    };
  } catch {
    return null;
  }
}

class OwnerTransferIntentAdmissionError extends Error {
  constructor(
    readonly code:
      'OWNER_TRANSFER_CLAIM_INVALID' | 'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH' | 'RATE_LIMITED',
  ) {
    super(code);
  }
}

interface OwnerTransferPreparePayload extends JsonObject {
  roomCode: string;
  roomGeneration: number;
  previousOwnerAccountId: string | null;
  status: 'active' | 'suspended';
  suspensionReason: string | null;
  replayed: boolean;
  preparedAtMs: number;
  expiresAtMs: number;
  claimGeneration: number | null;
  committedAtMs: number | null;
  replayUntilMs: number;
  ok: true;
  transferId: string;
  commitProof: string;
  targetAccountId: string;
}

function validOwnerTransferPreparePayload(
  payload: unknown,
  roomCode: string,
  roomGeneration: number,
  targetAccountId: string,
): payload is OwnerTransferPreparePayload {
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, roomGeneration) ||
    payload.ok !== true ||
    typeof payload.status !== 'string' ||
    (payload.suspensionReason !== null && typeof payload.suspensionReason !== 'string') ||
    typeof payload.replayed !== 'boolean' ||
    typeof payload.preparedAtMs !== 'number' ||
    typeof payload.expiresAtMs !== 'number' ||
    (payload.claimGeneration !== null && typeof payload.claimGeneration !== 'number') ||
    (payload.committedAtMs !== null && typeof payload.committedAtMs !== 'number') ||
    typeof payload.replayUntilMs !== 'number' ||
    typeof payload.transferId !== 'string' ||
    typeof payload.commitProof !== 'string' ||
    typeof payload.targetAccountId !== 'string' ||
    (payload.previousOwnerAccountId !== null && typeof payload.previousOwnerAccountId !== 'string')
  ) {
    return false;
  }
  const nowMs = Date.now();
  const previousOwnerAccountId = payload.previousOwnerAccountId;
  const pending =
    payload?.status === 'suspended' && payload.suspensionReason === 'ownership_transfer_pending';
  const completedReplay =
    payload?.status === 'active' && payload.suspensionReason === null && payload.replayed === true;
  const validCommonTiming =
    Number.isSafeInteger(payload.preparedAtMs) &&
    payload.preparedAtMs > 0 &&
    payload.preparedAtMs <= nowMs + 5_000 &&
    Number.isSafeInteger(payload.expiresAtMs) &&
    payload.expiresAtMs > payload.preparedAtMs &&
    payload.expiresAtMs <=
      payload.preparedAtMs + ADMIN_PRO_ROOM_OWNER_TRANSFER_CLAIM_MAX_TTL_MS + 5_000;
  const validPendingTiming =
    pending &&
    typeof payload.claimGeneration === 'number' &&
    Number.isSafeInteger(payload.claimGeneration) &&
    payload.claimGeneration >= 0 &&
    payload.committedAtMs === null &&
    Number.isSafeInteger(payload.replayUntilMs) &&
    payload.replayUntilMs === payload.expiresAtMs &&
    payload.expiresAtMs > nowMs;
  const validCompletedReplayTiming =
    completedReplay &&
    payload.claimGeneration === null &&
    typeof payload.committedAtMs === 'number' &&
    Number.isSafeInteger(payload.committedAtMs) &&
    payload.committedAtMs >= payload.preparedAtMs &&
    payload.committedAtMs <= nowMs + 5_000 &&
    Number.isSafeInteger(payload.replayUntilMs) &&
    payload.replayUntilMs > nowMs &&
    payload.replayUntilMs > payload.committedAtMs &&
    payload.replayUntilMs <= payload.committedAtMs + PRO_ROOM_OWNER_TRANSFER_RECEIPT_TTL_MS + 5_000;
  return (
    (pending || completedReplay) &&
    OWNER_TRANSFER_ID_RE.test(payload.transferId) &&
    OWNER_TRANSFER_COMMIT_PROOF_RE.test(payload.commitProof) &&
    payload.targetAccountId === targetAccountId &&
    (previousOwnerAccountId === null ||
      (ACCOUNT_ID_RE.test(previousOwnerAccountId) && previousOwnerAccountId !== targetAccountId)) &&
    typeof payload.replayed === 'boolean' &&
    validCommonTiming &&
    (validPendingTiming || validCompletedReplayTiming)
  );
}

interface OwnerTransferCommitPayload extends JsonObject {
  ok: true;
  status: 'active';
  suspensionReason: null;
  transferId: string;
  replayed: boolean;
  snapshot: JsonObject & { roomCode: string };
  session: JsonObject & { expiresAtMs: number };
}

function validOwnerTransferCommitPayload(
  payload: unknown,
  prepared: OwnerTransferPreparePayload,
): payload is OwnerTransferCommitPayload {
  if (
    !proRoomAdminResponseIdentityMatches(payload, prepared.roomCode, prepared.roomGeneration) ||
    !isJsonObject(payload.snapshot) ||
    !isJsonObject(payload.session)
  ) {
    return false;
  }
  return (
    payload.ok === true &&
    payload.status === 'active' &&
    payload.suspensionReason === null &&
    payload.transferId === prepared.transferId &&
    typeof payload.replayed === 'boolean' &&
    payload.snapshot.roomCode === prepared.roomCode &&
    typeof payload.session.expiresAtMs === 'number' &&
    Number.isSafeInteger(payload.session.expiresAtMs) &&
    payload.session.expiresAtMs > Date.now()
  );
}

function validOwnerTransferReconcilePayload(payload: unknown, saga: OwnerTransferSaga) {
  if (!proRoomAdminResponseIdentityMatches(payload, saga.roomCode, saga.roomGeneration)) {
    return false;
  }
  return (
    payload.ok === true &&
    payload.status === 'active' &&
    payload.suspensionReason === null &&
    payload.transferId === saga.transferId &&
    payload.requestId === saga.requestId &&
    payload.targetAccountId === saga.targetAccountId &&
    payload.previousOwnerAccountId === saga.previousOwnerAccountId &&
    typeof payload.replayed === 'boolean' &&
    !Object.hasOwn(payload, 'snapshot') &&
    !Object.hasOwn(payload, 'session')
  );
}

async function createOwnerTransferRevocationReceipt(
  env: AppEnv,
  prepared: { roomCode: string; roomGeneration: number; transferId: string },
  targetAccountId: string,
  requestId: string,
  revokedAtMs: number,
) {
  const secret = String(env.MXQR_PRO_ROOM_ACCOUNT_ASSERTION_SECRET || '');
  if (secret.length < 32) throw new Error('PRO_ACCOUNT_ASSERTION_SECRET_MISSING');
  return issueProRoomOwnerTransferRevocationReceipt(
    {
      roomCode: prepared.roomCode,
      roomGeneration: prepared.roomGeneration,
      transferId: prepared.transferId,
      targetAccountId,
      requestId,
    },
    secret,
    {
      revokedAtMs,
      expiresAtMs: revokedAtMs + PRO_ROOM_OWNER_TRANSFER_RECEIPT_TTL_MS,
    },
  );
}

function ownerTransferPrepareAuditResult(response: Response, payload: unknown) {
  const code = isJsonObject(payload) && typeof payload.error === 'string' ? payload.error : '';
  if (code === 'OWNER_TRANSFER_CLAIM_EXPIRED') return 'expired';
  if (code === 'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH') return 'denied_target_mismatch';
  if (code === 'OWNER_TRANSFER_CLAIM_STALE') return 'denied_stale';
  if (code === 'OWNER_TRANSFER_CLAIM_USED') return 'denied_replay';
  if (code === 'OWNER_TRANSFER_CLAIM_INVALID') return 'denied_invalid';
  if (response && response.status >= 400 && response.status < 500) return 'denied';
  return response ? 'service_rejected' : 'service_unavailable';
}

async function auditSystemOwnerTransfer(
  env: AppEnv,
  action: string,
  result: string,
  roomCode: string,
  roomGeneration: number,
  repeat: SystemAdminProRoomAuditRepeat = {},
) {
  const db = getAdminDb(env);
  if (!db?.prepare) throw new Error('PRO room registry unavailable');
  await appendSystemAdminProRoomAudit(
    db,
    'system:owner-transfer',
    action,
    result,
    roomCode,
    roomGeneration,
    repeat,
  );
}

// Owner-transfer saga states (registry RO-09), in the order of the state CHECK
// in admin-metrics.owner-transfer-saga.migration.sql, admin-metrics.schema.sql
// and ensureAdminProRoomRegistry. Those SQL lists stay as written;
// owner-transfer-saga-states.test.ts keeps all three equal to this list.
const OWNER_TRANSFER_SAGA_STATES = Object.freeze([
  'intent',
  'prepared',
  'committed',
  'registry_active',
  'old_owner_edge_retired',
  'verified',
  'complete',
  'target_deleted',
  'expired',
  'superseded',
] as const);

type OwnerTransferSagaState = (typeof OWNER_TRANSFER_SAGA_STATES)[number];

// The states the minute cron still adopts; the others are terminal.
const OWNER_TRANSFER_SAGA_NONTERMINAL_STATES = Object.freeze([
  'intent',
  'prepared',
  'committed',
  'registry_active',
  'old_owner_edge_retired',
  'verified',
] as const satisfies readonly OwnerTransferSagaState[]);

const OWNER_TRANSFER_SAGA_TERMINAL_STATES = Object.freeze(
  OWNER_TRANSFER_SAGA_STATES.filter(
    (state) => !OWNER_TRANSFER_SAGA_NONTERMINAL_STATES.some((nonterminal) => nonterminal === state),
  ),
);

// The terminal states in which the transfer did not complete.
const OWNER_TRANSFER_SAGA_ABANDONED_STATES: readonly OwnerTransferSagaState[] = Object.freeze(
  OWNER_TRANSFER_SAGA_TERMINAL_STATES.filter((state) => state !== 'complete'),
);

// The filled states, prepared to complete, ranked for the forward-only
// compare-and-swap in advanceOwnerTransferSagaState.
const OWNER_TRANSFER_SAGA_STATE_RANK = Object.freeze({
  prepared: 0,
  committed: 1,
  registry_active: 2,
  old_owner_edge_retired: 3,
  verified: 4,
  complete: 5,
} satisfies Partial<Record<OwnerTransferSagaState, number>>);

/** A SQL `IN (...)` body for constant state names, such as `'intent', 'prepared'`. */
function sqlStateList(states: readonly string[]) {
  return states
    .map((state) => {
      if (!/^[a-z_]+$/.test(state)) throw new Error('Invalid SQL state name');
      return `'${state}'`;
    })
    .join(', ');
}

export function ownerTransferSagaStatesForTests() {
  return {
    states: [...OWNER_TRANSFER_SAGA_STATES],
    nonterminal: [...OWNER_TRANSFER_SAGA_NONTERMINAL_STATES],
    terminal: [...OWNER_TRANSFER_SAGA_TERMINAL_STATES],
    abandoned: [...OWNER_TRANSFER_SAGA_ABANDONED_STATES],
    ranked: Object.keys(OWNER_TRANSFER_SAGA_STATE_RANK),
  };
}

interface OwnerTransferSaga {
  roomCode: string;
  roomGeneration: number;
  claimGeneration: number | null;
  transferId: string | null;
  requestId: string;
  targetAccountId: string;
  previousOwnerAccountId: string | null;
  fenceDigest: string | null;
  state: OwnerTransferSagaState;
  intentAtMs: number;
  preparedAtMs: number | null;
  expiresAtMs: number;
  updatedAtMs: number;
}

function isOwnerTransferSagaState(value: unknown): value is OwnerTransferSagaState {
  return typeof value === 'string' && OWNER_TRANSFER_SAGA_STATES.some((state) => state === value);
}

function normalizeOwnerTransferSagaRow(
  row: Record<string, unknown> | null,
): OwnerTransferSaga | null {
  if (!row) return null;
  const roomGeneration = Number(row?.room_generation);
  const claimGeneration = row?.claim_generation === null ? null : Number(row?.claim_generation);
  const preparedAtMs = row?.prepared_at === null ? null : Number(row?.prepared_at);
  const intentAtMs = Number(row?.intent_at);
  const expiresAtMs = Number(row?.expires_at);
  const updatedAtMs = Number(row?.updated_at);
  const roomCode = typeof row.room_code === 'string' ? row.room_code : '';
  const requestId = typeof row.request_id === 'string' ? row.request_id : '';
  const targetAccountId = typeof row.target_account_id === 'string' ? row.target_account_id : '';
  const previousOwnerAccountId =
    typeof row.previous_owner_account_id === 'string' ? row.previous_owner_account_id : null;
  const transferId = typeof row.transfer_id === 'string' ? row.transfer_id : null;
  const fenceDigest = typeof row.fence_digest === 'string' ? row.fence_digest : null;
  const state = row.state;
  const unfilled = transferId === null;
  const terminalUnfilled =
    unfilled &&
    claimGeneration === null &&
    previousOwnerAccountId === null &&
    fenceDigest === null &&
    preparedAtMs === null &&
    (state === 'intent' || state === 'expired' || state === 'superseded');
  const filled =
    !unfilled &&
    typeof claimGeneration === 'number' &&
    Number.isSafeInteger(claimGeneration) &&
    claimGeneration >= 0 &&
    OWNER_TRANSFER_ID_RE.test(transferId || '') &&
    FENCE_DIGEST_RE.test(fenceDigest || '') &&
    typeof preparedAtMs === 'number' &&
    Number.isSafeInteger(preparedAtMs) &&
    preparedAtMs >= 0 &&
    expiresAtMs > preparedAtMs;
  if (
    !ADMIN_PRO_ROOM_CODE_RE.test(roomCode) ||
    !isProRoomGeneration(roomGeneration) ||
    !OWNER_TRANSFER_REQUEST_ID_RE.test(requestId) ||
    !ACCOUNT_ID_RE.test(targetAccountId) ||
    (previousOwnerAccountId !== null &&
      (!ACCOUNT_ID_RE.test(previousOwnerAccountId || '') ||
        previousOwnerAccountId === targetAccountId)) ||
    !isOwnerTransferSagaState(state) ||
    (!terminalUnfilled && !filled) ||
    !Number.isSafeInteger(intentAtMs) ||
    intentAtMs < 0 ||
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs <= 0 ||
    !Number.isSafeInteger(updatedAtMs) ||
    updatedAtMs < intentAtMs
  ) {
    return null;
  }
  return {
    roomCode,
    roomGeneration,
    claimGeneration,
    transferId,
    requestId,
    targetAccountId,
    previousOwnerAccountId,
    fenceDigest,
    state,
    intentAtMs,
    preparedAtMs,
    expiresAtMs,
    updatedAtMs,
  };
}

async function readOwnerTransferSaga(
  db: D1Database,
  roomCode: string,
  roomGeneration: number,
  requestId: string,
  transferId: string | null = null,
) {
  await ensureAdminProRoomRegistry(db);
  const statement = transferId
    ? db
        .prepare(
          `SELECT room_code, room_generation, claim_generation, transfer_id, request_id,
                  target_account_id, previous_owner_account_id, fence_digest, state,
                  intent_at, prepared_at, expires_at, updated_at
             FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
            WHERE room_code = ?1 AND room_generation = ?2
              AND request_id = ?3 AND transfer_id = ?4
            LIMIT 1`,
        )
        .bind(roomCode, roomGeneration, requestId, transferId)
    : db
        .prepare(
          `SELECT room_code, room_generation, claim_generation, transfer_id, request_id,
                  target_account_id, previous_owner_account_id, fence_digest, state,
                  intent_at, prepared_at, expires_at, updated_at
             FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
            WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3
            LIMIT 1`,
        )
        .bind(roomCode, roomGeneration, requestId);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return normalizeOwnerTransferSagaRow(row);
}

async function recordOwnerTransferIntent(
  db: D1Database,
  {
    roomCode,
    roomGeneration,
    requestId,
    targetAccountId,
    selector,
  }: {
    roomCode: string;
    roomGeneration: number;
    requestId: string;
    targetAccountId: string;
    selector: OwnerTransferClaimSelector | null;
  },
  nowMs: number = Date.now(),
) {
  await ensureAdminProRoomRegistry(db);
  if (
    !ADMIN_PRO_ROOM_CODE_RE.test(roomCode || '') ||
    !isProRoomGeneration(roomGeneration) ||
    !OWNER_TRANSFER_REQUEST_ID_RE.test(requestId || '') ||
    !ACCOUNT_ID_RE.test(targetAccountId || '') ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0
  ) {
    return null;
  }
  const existing = await readOwnerTransferSaga(db, roomCode, roomGeneration, requestId);
  if (existing) {
    return existing.roomCode === roomCode &&
      existing.roomGeneration === roomGeneration &&
      existing.requestId === requestId &&
      existing.targetAccountId === targetAccountId &&
      !OWNER_TRANSFER_SAGA_ABANDONED_STATES.includes(existing.state)
      ? existing
      : null;
  }
  if (!selector || selector.roomCode !== roomCode || selector.roomGeneration !== roomGeneration) {
    throw new OwnerTransferIntentAdmissionError('OWNER_TRANSFER_CLAIM_INVALID');
  }
  const isIssuedTo = async (accountId: string) =>
    Boolean(
      await db
        .prepare(
          `SELECT 1 AS issued FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
        WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?3
          AND target_account_id = ?4 AND state = 'issued' AND expires_at = ?5 AND expires_at > ?6`,
        )
        .bind(
          roomCode,
          roomGeneration,
          selector.claimGeneration,
          accountId,
          selector.expiresAtMs,
          nowMs,
        )
        .first(),
    );
  if (selector.targetAccountId !== targetAccountId) {
    // Only a selector that names an open issuance exactly, target account
    // included, learns that another account is meant. A guess stays invalid.
    throw new OwnerTransferIntentAdmissionError(
      (await isIssuedTo(selector.targetAccountId))
        ? 'OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH'
        : 'OWNER_TRANSFER_CLAIM_INVALID',
    );
  }
  // Allocate before PREPARE so a lost response remains recoverable. A single
  // SQLite statement enforces the issuance-bound durable allocation ceiling;
  // an already admitted request can finish its interrupted intent write.
  await db
    .prepare(
      `INSERT OR IGNORE INTO mxqr_pro_room_owner_transfer_intent_admissions
       (room_code, room_generation, request_id, claim_generation, target_account_id, admitted_at)
     SELECT ?1, ?2, ?3, ?7, ?4, ?5
      WHERE EXISTS (
        SELECT 1 FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
         WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?7
           AND target_account_id = ?4 AND state = 'issued' AND expires_at = ?8 AND expires_at > ?5
      ) AND (
        SELECT COUNT(*) FROM mxqr_pro_room_owner_transfer_intent_admissions
         WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?7
      ) < ?6`,
    )
    .bind(
      roomCode,
      roomGeneration,
      requestId,
      targetAccountId,
      nowMs,
      ADMIN_PRO_ROOM_OWNER_TRANSFER_INTENTS_PER_CLAIM,
      selector.claimGeneration,
      selector.expiresAtMs,
    )
    .run();
  const admission = await db
    .prepare(
      `SELECT claim_generation FROM mxqr_pro_room_owner_transfer_intent_admissions
      WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3 AND target_account_id = ?4`,
    )
    .bind(roomCode, roomGeneration, requestId, targetAccountId)
    .first();
  if (Number(admission?.claim_generation) !== selector.claimGeneration || !admission) {
    throw new OwnerTransferIntentAdmissionError(
      (await isIssuedTo(targetAccountId)) ? 'RATE_LIMITED' : 'OWNER_TRANSFER_CLAIM_INVALID',
    );
  }
  const expiresAtMs = nowMs + ADMIN_PRO_ROOM_OWNER_TRANSFER_INTENT_TTL_MS;
  await db
    .prepare(
      `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
        (room_code, room_generation, claim_generation, transfer_id, request_id,
         target_account_id, previous_owner_account_id, fence_digest, state,
         intent_at, prepared_at, expires_at, updated_at)
       SELECT ?1, ?2, NULL, NULL, ?3, ?4, NULL, NULL, 'intent', ?5, NULL, ?6, ?5
        WHERE EXISTS (
          SELECT 1 FROM mxqr_pro_room_owner_transfer_intent_admissions
           WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3 AND target_account_id = ?4
        )`,
    )
    .bind(roomCode, roomGeneration, requestId, targetAccountId, nowMs, expiresAtMs)
    .run();
  const intent = await readOwnerTransferSaga(db, roomCode, roomGeneration, requestId);
  return intent &&
    intent.roomCode === roomCode &&
    intent.roomGeneration === roomGeneration &&
    intent.requestId === requestId &&
    intent.targetAccountId === targetAccountId &&
    !OWNER_TRANSFER_SAGA_ABANDONED_STATES.includes(intent.state)
    ? intent
    : null;
}

export async function recordOwnerTransferIntentForTests(
  db: unknown,
  input: { roomCode: string; roomGeneration: number; targetAccountId: string; body: Uint8Array },
  nowMs = Date.now(),
) {
  if (!isAppD1Database(db)) throw new TypeError('Owner transfer database unavailable');
  const requestId = ownerTransferRequestIdFromBodyBytes(input.body);
  if (!requestId) throw new TypeError('Invalid owner transfer request');
  return recordOwnerTransferIntent(
    db,
    {
      roomCode: input.roomCode,
      roomGeneration: input.roomGeneration,
      targetAccountId: input.targetAccountId,
      requestId,
      selector: ownerTransferClaimSelector(input.body),
    },
    nowMs,
  );
}

async function recordOwnerTransferIssuance(
  db: D1Database,
  {
    roomCode,
    roomGeneration,
    claimGeneration,
    targetAccountId,
    expiresAtMs,
  }: {
    roomCode: string;
    roomGeneration: number;
    claimGeneration: number;
    targetAccountId: string;
    expiresAtMs: number;
  },
  nowMs: number = Date.now(),
) {
  await ensureAdminProRoomRegistry(db);
  if (
    !Number.isSafeInteger(claimGeneration) ||
    claimGeneration < 0 ||
    !ACCOUNT_ID_RE.test(targetAccountId || '') ||
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs <= nowMs
  ) {
    return false;
  }
  // PRO issues claim generations in order, but separate App requests can
  // finish their ledger writes in reverse order. An older response must never
  // supersede the newer claim or recreate itself as the current issuance.
  await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
          SET state = 'superseded', updated_at = MAX(updated_at, ?4)
        WHERE room_code = ?1 AND room_generation = ?2
          AND claim_generation < ?3 AND state = 'issued'`,
    )
    .bind(roomCode, roomGeneration, claimGeneration, nowMs)
    .run();
  await db
    .prepare(
      `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
        (room_code, room_generation, claim_generation, target_account_id,
         transfer_id, request_id, state, issued_at, expires_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, NULL, NULL, 'issued', ?5, ?6, ?5
        WHERE NOT EXISTS (
          SELECT 1 FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
           WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation > ?3
        )`,
    )
    .bind(roomCode, roomGeneration, claimGeneration, targetAccountId, nowMs, expiresAtMs)
    .run();
  const statement = db
    .prepare(
      `SELECT target_account_id, state, expires_at
         FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
        WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?3
        LIMIT 1`,
    )
    .bind(roomCode, roomGeneration, claimGeneration);
  const row =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return (
    row?.target_account_id === targetAccountId &&
    row?.state === 'issued' &&
    Number(row?.expires_at) === expiresAtMs
  );
}

async function recordPreparedOwnerTransferSaga(
  db: D1Database,
  {
    roomCode,
    roomGeneration,
    claimGeneration,
    transferId,
    requestId,
    targetAccountId,
    previousOwnerAccountId,
    fenceDigest,
    preparedAtMs,
    expiresAtMs,
  }: {
    roomCode: string;
    roomGeneration: number;
    claimGeneration: number | null;
    transferId: string;
    requestId: string;
    targetAccountId: string;
    previousOwnerAccountId: string | null;
    fenceDigest: string;
    preparedAtMs: number;
    expiresAtMs: number;
  },
  nowMs: number = Date.now(),
) {
  await ensureAdminProRoomRegistry(db);
  const existing = await readOwnerTransferSaga(db, roomCode, roomGeneration, requestId);
  if (!existing || existing.targetAccountId !== targetAccountId) return null;
  if (claimGeneration === null) {
    return existing.transferId === transferId &&
      existing.previousOwnerAccountId === previousOwnerAccountId &&
      existing.fenceDigest === fenceDigest &&
      existing.preparedAtMs === preparedAtMs &&
      existing.expiresAtMs === expiresAtMs
      ? existing
      : null;
  }
  await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
          SET claim_generation = ?4, transfer_id = ?5,
              previous_owner_account_id = ?7, fence_digest = ?8,
              state = CASE WHEN state = 'intent' THEN 'prepared' ELSE state END,
              prepared_at = ?9, expires_at = ?10,
              updated_at = ?11
        WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3
          AND target_account_id = ?6
          AND (
            (state = 'intent' AND claim_generation IS NULL AND transfer_id IS NULL
              AND fence_digest IS NULL AND prepared_at IS NULL)
            OR
            (claim_generation = ?4 AND transfer_id = ?5
              AND previous_owner_account_id IS ?7 AND fence_digest = ?8
              AND prepared_at = ?9 AND expires_at = ?10
              AND state IN (${sqlStateList(Object.keys(OWNER_TRANSFER_SAGA_STATE_RANK))}))
          )`,
    )
    .bind(
      roomCode,
      roomGeneration,
      requestId,
      claimGeneration,
      transferId,
      targetAccountId,
      previousOwnerAccountId,
      fenceDigest,
      preparedAtMs,
      expiresAtMs,
      Math.max(nowMs, existing.intentAtMs, preparedAtMs),
    )
    .run();
  // Rollout-safe inference: claims exposed by a previous matched App Worker
  // can still be correlated without storing the bearer or nonce.
  await db
    .prepare(
      `INSERT OR IGNORE INTO ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
        (room_code, room_generation, claim_generation, target_account_id,
         transfer_id, request_id, state, issued_at, expires_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'prepared', ?7, ?8, ?9)`,
    )
    .bind(
      roomCode,
      roomGeneration,
      claimGeneration,
      targetAccountId,
      transferId,
      requestId,
      preparedAtMs,
      expiresAtMs,
      Math.max(nowMs, preparedAtMs),
    )
    .run();
  await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
          SET transfer_id = ?5, request_id = ?6, state = 'prepared', updated_at = ?9
        WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?3
          AND target_account_id = ?4 AND expires_at = ?8
          AND state IN ('issued', 'prepared')
          AND (transfer_id IS NULL OR (transfer_id = ?5 AND request_id = ?6))`,
    )
    .bind(
      roomCode,
      roomGeneration,
      claimGeneration,
      targetAccountId,
      transferId,
      requestId,
      preparedAtMs,
      expiresAtMs,
      Math.max(nowMs, preparedAtMs),
    )
    .run();
  const saga = await readOwnerTransferSaga(db, roomCode, roomGeneration, requestId, transferId);
  return saga?.claimGeneration === claimGeneration &&
    saga.targetAccountId === targetAccountId &&
    saga.previousOwnerAccountId === previousOwnerAccountId &&
    saga.fenceDigest === fenceDigest
    ? saga
    : null;
}

type RankedOwnerTransferSagaState = keyof typeof OWNER_TRANSFER_SAGA_STATE_RANK;

function isRankedOwnerTransferSagaState(
  state: OwnerTransferSagaState,
): state is RankedOwnerTransferSagaState {
  return Object.hasOwn(OWNER_TRANSFER_SAGA_STATE_RANK, state);
}

async function advanceOwnerTransferSagaState(
  db: D1Database,
  saga: OwnerTransferSaga,
  nextState: OwnerTransferSagaState,
  nowMs: number = Date.now(),
) {
  if (
    !isRankedOwnerTransferSagaState(nextState) &&
    !OWNER_TRANSFER_SAGA_ABANDONED_STATES.includes(nextState)
  ) {
    return false;
  }
  if (saga.state === 'intent') {
    if (nextState !== 'expired' && nextState !== 'superseded') return false;
    await db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
            SET state = ?4, updated_at = ?5
          WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3
            AND state = 'intent' AND transfer_id IS NULL`,
      )
      .bind(
        saga.roomCode,
        saga.roomGeneration,
        saga.requestId,
        nextState,
        Math.max(nowMs, saga.intentAtMs),
      )
      .run();
    const current = await readOwnerTransferSaga(
      db,
      saga.roomCode,
      saga.roomGeneration,
      saga.requestId,
    );
    return current?.state === nextState;
  }
  const nextRank = isRankedOwnerTransferSagaState(nextState)
    ? OWNER_TRANSFER_SAGA_STATE_RANK[nextState]
    : undefined;
  const allowedStates = sqlStateList(
    typeof nextRank === 'number'
      ? Object.entries(OWNER_TRANSFER_SAGA_STATE_RANK)
          .filter(([, rank]) => rank <= nextRank)
          .map(([state]) => state)
      : Object.keys(OWNER_TRANSFER_SAGA_STATE_RANK),
  );
  await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
          SET state = ?5, updated_at = ?6
        WHERE room_code = ?1 AND room_generation = ?2
          AND transfer_id = ?3 AND request_id = ?4
          AND state IN (${allowedStates})`,
    )
    .bind(
      saga.roomCode,
      saga.roomGeneration,
      saga.transferId,
      saga.requestId,
      nextState,
      Math.max(nowMs, saga.preparedAtMs ?? saga.intentAtMs),
    )
    .run();
  const current = await readOwnerTransferSaga(
    db,
    saga.roomCode,
    saga.roomGeneration,
    saga.requestId,
    saga.transferId,
  );
  if (!current) return false;
  if (current.state === nextState) return true;
  const currentRank = isRankedOwnerTransferSagaState(current.state)
    ? OWNER_TRANSFER_SAGA_STATE_RANK[current.state]
    : undefined;
  return typeof currentRank === 'number' && typeof nextRank === 'number' && currentRank >= nextRank;
}

/**
 * The owner-transfer entitlement identity (pro-room-grants.ts) of one saga:
 * its target account, room incarnation and request id. The cron passes its
 * sweep time; the request passes none, so the entitlement module stamps its
 * own clock (registry RO-09).
 */
function ownerTransferEntitlementInput(
  saga: Pick<OwnerTransferSaga, 'targetAccountId' | 'roomCode' | 'roomGeneration' | 'requestId'>,
  nowMs?: number,
) {
  return {
    targetAccountId: saga.targetAccountId,
    roomCode: saga.roomCode,
    roomGeneration: saga.roomGeneration,
    requestId: saga.requestId,
    ...(nowMs === undefined ? {} : { nowMs }),
  };
}

/**
 * Where the post-commit executor stopped (registry RO-09), as a step and how
 * it stopped there:
 * - `threw`: the dependency was unavailable;
 * - `refused`: it answered no: a compare-and-swap miss after another executor
 *   ended the row, a 409 from the Durable Object, a canonical room state that
 *   is not active, a fence another writer relabelled, a purge or entitlement
 *   write that did not complete;
 * - `not_found`: the final registry read found no row or another incarnation.
 * Each step lists only the ways it can stop, so the request's answer table
 * (OWNER_TRANSFER_REQUEST_TAIL_ANSWERS) is total.
 */
type OwnerTransferTailFailure =
  | { readonly step: 'target_after_commit' | 'target_final_recheck'; readonly kind: 'threw' }
  | {
      readonly step:
        | 'registry_projection'
        | 'registry_active'
        | 'old_owner_edge'
        | 'old_owner_edge_retired'
        | 'verified'
        | 'fence_clear'
        | 'complete'
        | 'target_deleted';
      readonly kind: 'threw' | 'refused';
    }
  | { readonly step: 'canonical_room'; readonly kind: 'threw' | 'refused' | 'not_found' }
  | {
      readonly step: 'entitlement_finalize' | 'target_purge' | 'target_entitlement_finalize';
      readonly kind: 'refused';
    }
  | { readonly step: 'commit_audit' | 'target_deleted_audit'; readonly kind: 'threw' };

/** The executor's result: the terminal state it reached, or where it stopped. */
type OwnerTransferTailOutcome =
  | { readonly ok: true; readonly state: 'complete' | 'target_deleted' }
  | ({ readonly ok: false } & OwnerTransferTailFailure);

/**
 * The executor's two entry adapters. The cron passes its sweep time; the
 * request passes none, so each write stamps its own clock, as before C7-9.
 */
type OwnerTransferTailEntry =
  { readonly entry: 'request' } | { readonly entry: 'cron'; readonly nowMs: number };

/**
 * The commit audit result for a target deleted after the commit, per entry
 * and per point of discovery. The request names the point; the cron names
 * its sweep at both.
 */
const OWNER_TRANSFER_DELETED_TARGET_AUDIT = Object.freeze({
  request: Object.freeze({
    afterCommit: 'target_deleted_after_commit',
    finalRecheck: 'target_deleted_during_finalize',
  }),
  cron: Object.freeze({
    afterCommit: 'target_deleted_during_reconcile',
    finalRecheck: 'target_deleted_during_reconcile',
  }),
} satisfies Record<OwnerTransferTailEntry['entry'], Record<string, string>>);

/**
 * Writes the commit audit row that closes a transfer (`success` or a deleted
 * target), before the terminal advance and at most once per result for this
 * transfer (owner decision D3, 2026-10-23). A crash after the insert leaves
 * the row nonterminal, so the next executor writes it again unless it is
 * already there: at least once, and exactly once when the inserts succeed.
 * The audit table has no transfer column, so the saga's intent time scopes
 * the check: the request and the cron finishing the same transfer, or a
 * replayed request, find the first row. An earlier transfer of the same
 * incarnation wrote its rows before this one's intent, because a new claim
 * waits until the DO's completed-transfer replay window (10 minutes) is over
 * and the DO then refuses the earlier transfer's tail; the one gap is a tail
 * of the earlier transfer still writing in the milliseconds between this
 * intent and its PREPARE, after being stuck for longer than that window.
 */
async function auditOwnerTransferCommitOnce(env: AppEnv, saga: OwnerTransferSaga, result: string) {
  await auditSystemOwnerTransfer(
    env,
    'owner_transfer.commit',
    result,
    saga.roomCode,
    saga.roomGeneration,
    { onceSinceMs: saga.intentAtMs },
  );
}

/** One ranked post-commit advance: null when it holds, else how it stopped. */
async function advanceOwnerTransferTail(
  db: D1Database,
  saga: OwnerTransferSaga,
  state: 'registry_active' | 'old_owner_edge_retired' | 'verified' | 'complete' | 'target_deleted',
  nowMs: number | undefined,
): Promise<OwnerTransferTailFailure | null> {
  try {
    return (await advanceOwnerTransferSagaState(db, saga, state, nowMs))
      ? null
      : { step: state, kind: 'refused' };
  } catch {
    return { step: state, kind: 'threw' };
  }
}

/**
 * Ends a committed owner transfer whose target account is being deleted
 * (registry RO-09): purge the target's new owner authority (unless the
 * deletion job already did), finalize the reserved entitlement, audit
 * `auditResult` once for this transfer, then advance to 'target_deleted'
 * (owner decision D3: the audit comes before any terminal advance). Used by
 * the post-commit executor at both target checks and by the cron when the
 * room is already suspended for the deletion.
 */
async function terminateOwnerTransferForDeletedTarget(
  env: AppEnv,
  db: D1Database,
  saga: OwnerTransferSaga,
  {
    purge,
    auditResult,
    nowMs,
  }: {
    readonly purge: boolean;
    readonly auditResult: string;
    /** The cron's sweep time; the request uses each write's own clock. */
    readonly nowMs?: number | undefined;
  },
): Promise<OwnerTransferTailOutcome> {
  if (
    purge &&
    !(await purgeProRoomAccountAuthority(
      {
        accountId: saga.targetAccountId,
        roomCode: saga.roomCode,
        roomGeneration: saga.roomGeneration,
      },
      env,
    ).catch(() => false))
  ) {
    return { ok: false, step: 'target_purge', kind: 'refused' };
  }
  if (
    !(await finalizeProRoomOwnershipTransferEntitlement(
      env,
      ownerTransferEntitlementInput(saga, nowMs),
    ).catch(() => false))
  ) {
    return { ok: false, step: 'target_entitlement_finalize', kind: 'refused' };
  }
  try {
    await auditOwnerTransferCommitOnce(env, saga, auditResult);
  } catch {
    return { ok: false, step: 'target_deleted_audit', kind: 'threw' };
  }
  const failure = await advanceOwnerTransferTail(db, saga, 'target_deleted', nowMs);
  return failure ? { ok: false, ...failure } : { ok: true, state: 'target_deleted' };
}

/**
 * The single post-commit executor of the owner-transfer saga (registry RO-09,
 * plan step C7-9). Both entries call it once the Durable Object has committed
 * the transfer and the row is 'committed': the transfer request
 * (handleProRoomOwnershipTransferSaga, which maps the outcome to its answer)
 * and the minute cron (reconcileOneOwnerTransferSaga). Its one step order:
 * target recheck, registry projection and 'registry_active', old-owner edge
 * and 'old_owner_edge_retired', final target recheck, canonical room check,
 * then owner decision D3 (2026-10-23): finalize the entitlement, 'verified',
 * clear the Developer API fence, audit success, 'complete'. A deleted target
 * at either recheck ends in terminateOwnerTransferForDeletedTarget. Every
 * step is idempotent and every advance a ranked compare-and-swap, so the
 * request, the cron and an executor of an older version can overlap on one
 * row and converge. It never throws: a stop is an outcome.
 */
async function finishCommittedOwnerTransfer(
  env: AppEnv,
  db: D1Database,
  saga: OwnerTransferSaga,
  options: OwnerTransferTailEntry,
): Promise<OwnerTransferTailOutcome> {
  const nowMs = options.entry === 'cron' ? options.nowMs : undefined;
  const deletedTargetAudit = OWNER_TRANSFER_DELETED_TARGET_AUDIT[options.entry];
  const stopped = (failure: OwnerTransferTailFailure): OwnerTransferTailOutcome => ({
    ok: false,
    ...failure,
  });

  // The target can start deletion while the commit crosses the Worker
  // boundary: project the incarnation back to owner-deleted suspension before
  // any active registry write can make it look usable.
  let target;
  try {
    target = await readActiveOwnerTransferTarget(env, saga.targetAccountId);
  } catch {
    return stopped({ step: 'target_after_commit', kind: 'threw' });
  }
  if (!target) {
    return terminateOwnerTransferForDeletedTarget(env, db, saga, {
      purge: true,
      auditResult: deletedTargetAudit.afterCommit,
      nowMs,
    });
  }

  try {
    if (
      !(await markAdminProRoomOperationalState(
        env,
        saga.roomCode,
        saga.roomGeneration,
        'active',
        null,
      ))
    ) {
      return stopped({ step: 'registry_projection', kind: 'refused' });
    }
  } catch {
    return stopped({ step: 'registry_projection', kind: 'threw' });
  }
  let failure = await advanceOwnerTransferTail(db, saga, 'registry_active', nowMs);
  if (failure) return stopped(failure);

  if (saga.previousOwnerAccountId) {
    try {
      if (
        !(await retireAccountProRoomLinkForAccount(
          env,
          saga.previousOwnerAccountId,
          saga.roomCode,
          saga.roomGeneration,
        ))
      ) {
        return stopped({ step: 'old_owner_edge', kind: 'refused' });
      }
    } catch {
      return stopped({ step: 'old_owner_edge', kind: 'threw' });
    }
  }
  failure = await advanceOwnerTransferTail(db, saga, 'old_owner_edge_retired', nowMs);
  if (failure) return stopped(failure);

  // The last point at which the saga may project the room as active: recheck
  // both account authority and the canonical DO after that write. A deletion
  // purge that won before the write is repaired here; one that begins later
  // has no subsequent transfer write that can overwrite it.
  try {
    target = await readActiveOwnerTransferTarget(env, saga.targetAccountId);
  } catch {
    return stopped({ step: 'target_final_recheck', kind: 'threw' });
  }
  if (!target) {
    return terminateOwnerTransferForDeletedTarget(env, db, saga, {
      purge: true,
      auditResult: deletedTargetAudit.finalRecheck,
      nowMs,
    });
  }
  let room;
  let canonicalStatus;
  try {
    room = await readAdminProRoom(db, saga.roomCode);
    if (!room || room.roomGeneration !== saga.roomGeneration) {
      return stopped({ step: 'canonical_room', kind: 'not_found' });
    }
    canonicalStatus = await reconcileAdminProRoomStatus(env, db, room);
    room = await readAdminProRoom(db, saga.roomCode);
  } catch {
    return stopped({ step: 'canonical_room', kind: 'threw' });
  }
  if (
    canonicalStatus !== 'active' ||
    !room ||
    room.roomGeneration !== saga.roomGeneration ||
    room.status !== 'registered' ||
    room.suspensionReason !== null ||
    room.activationState !== 'active'
  ) {
    return stopped({ step: 'canonical_room', kind: 'refused' });
  }

  // Owner decision D3: 'verified' means the room is active and the
  // entitlement has moved, so the finalize comes first.
  if (
    !(await finalizeProRoomOwnershipTransferEntitlement(
      env,
      ownerTransferEntitlementInput(saga, nowMs),
    ).catch(() => false))
  ) {
    return stopped({ step: 'entitlement_finalize', kind: 'refused' });
  }
  failure = await advanceOwnerTransferTail(db, saga, 'verified', nowMs);
  if (failure) return stopped(failure);
  try {
    if (
      !(await clearDeveloperApiAuthorityFence(
        env,
        saga.roomCode,
        saga.roomGeneration,
        saga.fenceDigest,
      ))
    ) {
      return stopped({ step: 'fence_clear', kind: 'refused' });
    }
  } catch {
    return stopped({ step: 'fence_clear', kind: 'threw' });
  }
  try {
    await auditOwnerTransferCommitOnce(env, saga, 'success');
  } catch {
    return stopped({ step: 'commit_audit', kind: 'threw' });
  }
  failure = await advanceOwnerTransferTail(db, saga, 'complete', nowMs);
  return failure ? stopped(failure) : { ok: true, state: 'complete' };
}

interface OwnerTransferReconciliationMeta extends JsonObject {
  phase: 'pending' | 'completed';
  transferId: string;
  requestId: string;
  targetAccountId: string;
  previousOwnerAccountId: string | null;
  preparedAtMs: number;
  expiresAtMs: number;
  claimGeneration: number | null;
  committedAtMs: number | null;
  replayUntilMs: number;
}

function isOwnerTransferReconciliationMeta(meta: unknown): meta is OwnerTransferReconciliationMeta {
  return (
    isJsonObject(meta) &&
    (meta.phase === 'pending' || meta.phase === 'completed') &&
    typeof meta.transferId === 'string' &&
    typeof meta.requestId === 'string' &&
    typeof meta.targetAccountId === 'string' &&
    (meta.previousOwnerAccountId === null || typeof meta.previousOwnerAccountId === 'string') &&
    typeof meta.preparedAtMs === 'number' &&
    typeof meta.expiresAtMs === 'number' &&
    (meta.claimGeneration === null || typeof meta.claimGeneration === 'number') &&
    (meta.committedAtMs === null || typeof meta.committedAtMs === 'number') &&
    typeof meta.replayUntilMs === 'number'
  );
}

function ownerTransferReconciliationMatchesSaga(
  meta: unknown,
  saga: OwnerTransferSaga,
): meta is OwnerTransferReconciliationMeta {
  if (!isOwnerTransferReconciliationMeta(meta) || typeof saga.preparedAtMs !== 'number') {
    return false;
  }
  const completed = meta.phase === 'completed';
  const pending = meta.phase === 'pending';
  return (
    (completed || pending) &&
    meta.transferId === saga.transferId &&
    meta.requestId === saga.requestId &&
    meta.targetAccountId === saga.targetAccountId &&
    meta.previousOwnerAccountId === saga.previousOwnerAccountId &&
    Number(meta.preparedAtMs) === saga.preparedAtMs &&
    Number(meta.expiresAtMs) === saga.expiresAtMs &&
    (completed
      ? meta.claimGeneration === null &&
        typeof meta.committedAtMs === 'number' &&
        Number.isSafeInteger(meta.committedAtMs) &&
        meta.committedAtMs >= saga.preparedAtMs &&
        Number.isSafeInteger(meta.replayUntilMs) &&
        meta.replayUntilMs > meta.committedAtMs
      : meta.claimGeneration === saga.claimGeneration &&
        meta.committedAtMs === null &&
        Number(meta.replayUntilMs) === saga.expiresAtMs)
  );
}

function ownerTransferReconciliationMatchesIntent(
  meta: unknown,
  intent: OwnerTransferSaga,
): meta is OwnerTransferReconciliationMeta {
  return (
    intent.state === 'intent' &&
    isOwnerTransferReconciliationMeta(meta) &&
    meta.phase === 'pending' &&
    OWNER_TRANSFER_ID_RE.test(meta.transferId) &&
    meta.requestId === intent.requestId &&
    meta.targetAccountId === intent.targetAccountId &&
    typeof meta.claimGeneration === 'number' &&
    Number.isSafeInteger(meta.claimGeneration) &&
    meta.claimGeneration >= 0 &&
    (meta.previousOwnerAccountId === null ||
      (ACCOUNT_ID_RE.test(meta.previousOwnerAccountId) &&
        meta.previousOwnerAccountId !== intent.targetAccountId)) &&
    Number.isSafeInteger(meta.preparedAtMs) &&
    meta.preparedAtMs >= 0 &&
    Number.isSafeInteger(meta.expiresAtMs) &&
    meta.expiresAtMs > meta.preparedAtMs &&
    meta.committedAtMs === null &&
    meta.replayUntilMs === meta.expiresAtMs
  );
}

/**
 * The room keeps the record of its last transfer until the next PREPARE. One
 * from before this intent says nothing about it: its own PREPARE may be on the
 * way, and ending the intent now would leave that transfer without an executor.
 */
function ownerTransferReconciliationPredatesIntent(meta: unknown, intent: OwnerTransferSaga) {
  return isOwnerTransferReconciliationMeta(meta) && meta.preparedAtMs < intent.intentAtMs;
}

async function adoptOwnerTransferIntent(
  env: AppEnv,
  db: D1Database,
  intent: OwnerTransferSaga,
  meta: unknown,
  nowMs: number = Date.now(),
) {
  if (!ownerTransferReconciliationMatchesIntent(meta, intent)) return null;
  const fenceDigest = await developerApiAuthorityFenceDigest(
    env,
    'ownership-transfer',
    `${intent.roomCode}\u0000${intent.roomGeneration}\u0000${meta.transferId}\u0000${intent.targetAccountId}\u0000${intent.requestId}`,
  );
  return recordPreparedOwnerTransferSaga(
    db,
    {
      roomCode: intent.roomCode,
      roomGeneration: intent.roomGeneration,
      claimGeneration: meta.claimGeneration,
      transferId: meta.transferId,
      requestId: intent.requestId,
      targetAccountId: intent.targetAccountId,
      previousOwnerAccountId: meta.previousOwnerAccountId,
      fenceDigest,
      preparedAtMs: meta.preparedAtMs,
      expiresAtMs: meta.expiresAtMs,
    },
    nowMs,
  );
}

async function markOwnerTransferIssuanceState(
  db: D1Database,
  saga: OwnerTransferSaga,
  state: 'expired' | 'superseded',
  nowMs: number = Date.now(),
) {
  const result = await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
          SET state = ?4, updated_at = ?5
        WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?3
          AND state IN ('issued', 'prepared')`,
    )
    .bind(
      saga.roomCode,
      saga.roomGeneration,
      saga.claimGeneration,
      state,
      Math.max(nowMs, saga.preparedAtMs ?? saga.intentAtMs),
    )
    .run();
  return Number(result?.meta?.changes || 0) <= 1;
}

function decommissionedOwnerTransferTombstoneMatches(payload: unknown, saga: OwnerTransferSaga) {
  return (
    proRoomAdminResponseIdentityMatches(payload, saga.roomCode, saga.roomGeneration) &&
    payload.provisioned === false &&
    (payload.status === 'decommissioning' || payload.status === 'decommissioned') &&
    payload.suspensionReason === null &&
    payload.ownerAccountLinked === false &&
    payload.ownerAccountId === null &&
    payload.ownerTransferReconciliation === null
  );
}

async function terminalizeDecommissionedOwnerTransferSagaRecords(
  db: D1Database,
  saga: OwnerTransferSaga,
  nowMs: number = Date.now(),
) {
  if (!db?.prepare || !db?.batch) return false;
  const updatedAtMs = Math.max(nowMs, saga.intentAtMs, saga.preparedAtMs ?? 0);
  await db.batch([
    db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
            SET state = 'superseded', updated_at = MAX(updated_at, ?3)
          WHERE room_code = ?1 AND room_generation = ?2
            AND state IN ('issued', 'prepared')`,
      )
      .bind(saga.roomCode, saga.roomGeneration, updatedAtMs),
    db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
            SET state = 'superseded', updated_at = MAX(updated_at, ?6)
          WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3
            AND target_account_id = ?4 AND transfer_id IS ?5
            AND state IN (${sqlStateList(OWNER_TRANSFER_SAGA_NONTERMINAL_STATES)})`,
      )
      .bind(
        saga.roomCode,
        saga.roomGeneration,
        saga.requestId,
        saga.targetAccountId,
        saga.transferId,
        updatedAtMs,
      ),
  ]);
  const current = await readOwnerTransferSaga(
    db,
    saga.roomCode,
    saga.roomGeneration,
    saga.requestId,
    saga.transferId,
  );
  if (current?.state !== 'superseded') return false;
  const statement = db
    .prepare(
      `SELECT 1 AS pending
         FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
        WHERE room_code = ?1 AND room_generation = ?2
          AND state IN ('issued', 'prepared')
        LIMIT 1`,
    )
    .bind(saga.roomCode, saga.roomGeneration);
  const pending =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  return !pending;
}

async function hasExactOwnerTransferDecommissionEvidence(db: D1Database, saga: OwnerTransferSaga) {
  const room = await readAdminProRoom(db, saga.roomCode);
  if (room?.roomGeneration === saga.roomGeneration) {
    return (
      ['decommissioning', 'decommissioned'].includes(room.status) &&
      room.suspensionReason === null &&
      room.activationState === 'unactivated'
    );
  }
  if (room && room.roomGeneration < saga.roomGeneration) return false;
  const statement = db
    .prepare(
      `SELECT room_code, room_generation, status, decommissioned_at
         FROM ${ADMIN_PRO_ROOM_GENERATION_HISTORY_TABLE}
        WHERE room_code = ?1 AND room_generation = ?2
          AND status = 'decommissioned'
        LIMIT 1`,
    )
    .bind(saga.roomCode, saga.roomGeneration);
  const history =
    typeof statement.first === 'function'
      ? await statement.first()
      : (await statement.all())?.results?.[0] || null;
  const decommissionedAtMs = Number(history?.decommissioned_at);
  return (
    history?.room_code === saga.roomCode &&
    Number(history?.room_generation) === saga.roomGeneration &&
    history?.status === 'decommissioned' &&
    Number.isSafeInteger(decommissionedAtMs) &&
    decommissionedAtMs >= 0
  );
}

async function reconcileDecommissionedOwnerTransferSaga(
  env: AppEnv,
  db: D1Database,
  saga: OwnerTransferSaga,
  payload: unknown,
  nowMs: number,
) {
  if (!decommissionedOwnerTransferTombstoneMatches(payload, saga)) return false;
  try {
    if (!(await hasExactOwnerTransferDecommissionEvidence(db, saga))) return false;
  } catch {
    return false;
  }

  // An uncommitted transfer may still have a source/target reservation. Undo
  // it when possible, then use the exact-incarnation revoke as the canonical
  // cleanup barrier for committed, uncommitted, and source-less transfers.
  await abortProRoomOwnershipTransferEntitlement(
    env,
    ownerTransferEntitlementInput(saga, nowMs),
  ).catch(() => false);
  if (
    !(await revokeProRoomEntitlement(env, {
      roomCode: saga.roomCode,
      roomGeneration: saga.roomGeneration,
      nowMs,
    }).catch(() => false))
  ) {
    return false;
  }
  try {
    return await terminalizeDecommissionedOwnerTransferSagaRecords(db, saga, nowMs);
  } catch {
    return false;
  }
}

async function expireOwnerTransferIssuances(
  env: AppEnv,
  db: D1Database,
  nowMs: number = Date.now(),
) {
  void env;
  await ensureAdminProRoomRegistry(db);
  const result = await db
    .prepare(
      `SELECT room_code, room_generation, claim_generation
         FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
        WHERE state = 'issued' AND expires_at <= ?1
        ORDER BY expires_at ASC, room_code ASC, room_generation ASC
        LIMIT 50`,
    )
    .bind(nowMs)
    .all<Record<string, unknown>>();
  let expired = 0;
  for (const row of result?.results || []) {
    const roomCode = typeof row?.room_code === 'string' ? row.room_code : '';
    const roomGeneration = Number(row?.room_generation);
    const claimGeneration = Number(row?.claim_generation);
    if (
      !ADMIN_PRO_ROOM_CODE_RE.test(roomCode) ||
      !isProRoomGeneration(roomGeneration) ||
      !Number.isSafeInteger(claimGeneration) ||
      claimGeneration < 0
    ) {
      continue;
    }
    const updated = await db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_ISSUANCE_TABLE}
            SET state = 'expired', updated_at = ?4
          WHERE room_code = ?1 AND room_generation = ?2 AND claim_generation = ?3
            AND state = 'issued' AND expires_at <= ?4`,
      )
      .bind(roomCode, roomGeneration, claimGeneration, nowMs)
      .run();
    if (Number(updated?.meta?.changes || 0) !== 1) continue;
    expired += 1;
  }
  return expired;
}

async function listIncompleteOwnerTransferSagas(db: D1Database) {
  await ensureAdminProRoomRegistry(db);
  const result = await db
    .prepare(
      `SELECT room_code, room_generation, claim_generation, transfer_id, request_id,
              target_account_id, previous_owner_account_id, fence_digest, state,
              intent_at, prepared_at, expires_at, updated_at
         FROM ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
        WHERE state NOT IN (${sqlStateList(OWNER_TRANSFER_SAGA_TERMINAL_STATES)})
          AND state IN (${sqlStateList(OWNER_TRANSFER_SAGA_NONTERMINAL_STATES)})
          AND typeof(room_generation) = 'integer'
          AND room_generation BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER}
          AND (claim_generation IS NULL OR (
                typeof(claim_generation) = 'integer'
                AND claim_generation BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER}
              ))
          AND typeof(intent_at) = 'integer'
          AND intent_at BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER}
          AND (prepared_at IS NULL OR (
                typeof(prepared_at) = 'integer'
                AND prepared_at BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER}
              ))
          AND typeof(expires_at) = 'integer'
          AND expires_at BETWEEN 1 AND ${Number.MAX_SAFE_INTEGER}
          AND (prepared_at IS NULL OR expires_at > prepared_at)
          AND typeof(updated_at) = 'integer'
          AND updated_at BETWEEN intent_at AND ${Number.MAX_SAFE_INTEGER}
          AND length(room_code) = 6
          AND room_code GLOB '0[0-9][0-9][0-9][0-9][0-9]'
          AND length(request_id) BETWEEN 16 AND 64
          AND request_id NOT GLOB '*[^A-Za-z0-9_-]*'
          AND length(target_account_id) = 27
          AND substr(target_account_id, 1, 5) = 'acct_'
          AND target_account_id NOT GLOB '*[^A-Za-z0-9_-]*'
          AND (previous_owner_account_id IS NULL OR (
                length(previous_owner_account_id) = 27
                AND substr(previous_owner_account_id, 1, 5) = 'acct_'
                AND previous_owner_account_id NOT GLOB '*[^A-Za-z0-9_-]*'
                AND previous_owner_account_id <> target_account_id
              ))
          AND (
                (transfer_id IS NULL
                  AND claim_generation IS NULL
                  AND previous_owner_account_id IS NULL
                  AND fence_digest IS NULL
                  AND prepared_at IS NULL
                  AND state = 'intent')
                OR
                (transfer_id IS NOT NULL
                  AND length(transfer_id) = 31
                  AND substr(transfer_id, 1, 9) = 'transfer_'
                  AND transfer_id NOT GLOB '*[^A-Za-z0-9_-]*'
                  AND claim_generation IS NOT NULL
                  AND fence_digest IS NOT NULL
                  AND length(fence_digest) = 43
                  AND fence_digest NOT GLOB '*[^A-Za-z0-9_-]*'
                  AND prepared_at IS NOT NULL
                  AND state <> 'intent')
              )
        ORDER BY updated_at ASC, room_code ASC, room_generation ASC
        LIMIT 50`,
    )
    .all<Record<string, unknown>>();
  return (result?.results || [])
    .map(normalizeOwnerTransferSagaRow)
    .filter((saga): saga is OwnerTransferSaga => saga !== null);
}

async function rotateIncompleteOwnerTransferSaga(
  db: D1Database,
  saga: OwnerTransferSaga,
  nowMs: number = Date.now(),
) {
  const nextUpdatedAt = Math.max(nowMs, saga.updatedAtMs + 1);
  if (!Number.isSafeInteger(nextUpdatedAt)) return false;
  const result = await db
    .prepare(
      `UPDATE ${ADMIN_PRO_ROOM_OWNER_TRANSFER_SAGA_TABLE}
          SET updated_at = ?8
        WHERE room_code = ?1 AND room_generation = ?2 AND request_id = ?3
          AND target_account_id = ?4 AND transfer_id IS ?5
          AND state = ?6 AND updated_at = ?7
          AND state NOT IN (${sqlStateList(OWNER_TRANSFER_SAGA_TERMINAL_STATES)})`,
    )
    .bind(
      saga.roomCode,
      saga.roomGeneration,
      saga.requestId,
      saga.targetAccountId,
      saga.transferId,
      saga.state,
      saga.updatedAtMs,
      nextUpdatedAt,
    )
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

async function commitAdoptedOwnerTransferSaga(
  env: AppEnv,
  saga: OwnerTransferSaga,
  nowMs: number = Date.now(),
) {
  if (!saga.fenceDigest || !saga.transferId) return false;
  let target;
  try {
    target = await readActiveOwnerTransferTarget(env, saga.targetAccountId);
  } catch {
    return false;
  }
  if (!target) return false;
  try {
    if (
      !(await recordAccountProRoomLink(
        env,
        saga.targetAccountId,
        saga.roomCode,
        nowMs,
        saga.roomGeneration,
      ))
    ) {
      return false;
    }
  } catch {
    return false;
  }

  let revocation;
  try {
    revocation = await revokeDeveloperApiKeysForAuthorityChange(
      env,
      saga.roomCode,
      saga.roomGeneration,
      {
        source: 'owner-transfer',
        reason: 'ownership_transfer_pending',
        fenceDigest: saga.fenceDigest,
        expected: 'any',
      },
    );
  } catch {
    return false;
  }
  let revocationReceipt;
  try {
    revocationReceipt = await createOwnerTransferRevocationReceipt(
      env,
      {
        roomCode: saga.roomCode,
        roomGeneration: saga.roomGeneration,
        transferId: saga.transferId,
      },
      saga.targetAccountId,
      saga.requestId,
      revocation.revokedAtMs,
    );
  } catch {
    return false;
  }
  const committed = await callProRoomAdminObject(
    env,
    saga.roomCode,
    saga.roomGeneration,
    '/internal/admin/owner-transfer/reconcile',
    'POST',
    {
      transferId: saga.transferId,
      targetAccountId: saga.targetAccountId,
      requestId: saga.requestId,
      revocationReceipt,
    },
  );
  return (
    committed.response?.ok === true && validOwnerTransferReconcilePayload(committed.payload, saga)
  );
}

async function reconcileOneOwnerTransferSaga(
  env: AppEnv,
  db: D1Database,
  saga: OwnerTransferSaga,
  nowMs: number = Date.now(),
) {
  const status = await callProRoomAdminObject(
    env,
    saga.roomCode,
    saga.roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  if (
    !status.response?.ok ||
    !proRoomAdminResponseIdentityMatches(status.payload, saga.roomCode, saga.roomGeneration)
  ) {
    return false;
  }
  if (status.payload?.provisioned === false) {
    return reconcileDecommissionedOwnerTransferSaga(env, db, saga, status.payload, nowMs);
  }
  if (status.payload?.provisioned !== true) return false;
  // Before PREPARE the previous owner still has the room; after it nobody has.
  const roomHasNoOwner = status.payload.ownerAccountLinked === false;
  const abortPendingEntitlement = () =>
    abortProRoomOwnershipTransferEntitlement(env, ownerTransferEntitlementInput(saga, nowMs), {
      roomHasNoOwner,
    }).catch(() => false);
  let meta = status.payload.ownerTransferReconciliation;
  if (saga.state === 'intent') {
    if (ownerTransferReconciliationMatchesIntent(meta, saga)) {
      try {
        const adopted = await adoptOwnerTransferIntent(env, db, saga, meta, nowMs);
        if (!adopted) return false;
        saga = adopted;
      } catch {
        return false;
      }
    } else if (
      meta &&
      typeof meta === 'object' &&
      !ownerTransferReconciliationPredatesIntent(meta, saga)
    ) {
      if (!(await abortPendingEntitlement())) return false;
      return advanceOwnerTransferSagaState(db, saga, 'superseded', nowMs);
    } else if (saga.expiresAtMs <= nowMs) {
      if (!(await abortPendingEntitlement())) return false;
      return advanceOwnerTransferSagaState(db, saga, 'expired', nowMs);
    } else {
      return false;
    }
  }
  if (!ownerTransferReconciliationMatchesSaga(meta, saga)) {
    const committedOrLater =
      isRankedOwnerTransferSagaState(saga.state) &&
      OWNER_TRANSFER_SAGA_STATE_RANK[saga.state] >= OWNER_TRANSFER_SAGA_STATE_RANK.committed;
    if (
      committedOrLater &&
      status.payload.status === 'suspended' &&
      status.payload.suspensionReason === 'owner_account_deleted'
    ) {
      let target;
      try {
        target = await readActiveOwnerTransferTarget(env, saga.targetAccountId);
      } catch {
        return false;
      }
      if (!target) {
        // The room is already suspended for the target's deletion: terminate
        // without another purge.
        return (
          await terminateOwnerTransferForDeletedTarget(env, db, saga, {
            purge: false,
            auditResult: OWNER_TRANSFER_DELETED_TARGET_AUDIT.cron.afterCommit,
            nowMs,
          })
        ).ok;
      }
    }
    if (meta && typeof meta === 'object') {
      await markOwnerTransferIssuanceState(db, saga, 'superseded', nowMs);
      if (!committedOrLater && !(await abortPendingEntitlement())) return false;
      return advanceOwnerTransferSagaState(db, saga, 'superseded', nowMs);
    }
    if (saga.expiresAtMs <= nowMs) {
      await markOwnerTransferIssuanceState(db, saga, 'expired', nowMs);
      if (!committedOrLater && !(await abortPendingEntitlement())) return false;
      const advanced = await advanceOwnerTransferSagaState(db, saga, 'expired', nowMs);
      return advanced;
    }
    return false;
  }
  // Expiry comes before the reservation: a target that deleted the account
  // cannot hold one any more, and the room must still be released.
  if (meta.phase === 'pending' && saga.expiresAtMs <= nowMs) {
    await markOwnerTransferIssuanceState(db, saga, 'expired', nowMs);
    if (!(await abortPendingEntitlement())) return false;
    return advanceOwnerTransferSagaState(db, saga, 'expired', nowMs);
  }
  if (
    !(await reserveProRoomOwnershipTransferEntitlement(
      env,
      ownerTransferEntitlementInput(saga, nowMs),
    ).catch(() => false))
  ) {
    return false;
  }
  if (meta.phase === 'pending') {
    if (!(await commitAdoptedOwnerTransferSaga(env, saga, nowMs))) return false;
    if (!(await advanceOwnerTransferSagaState(db, saga, 'committed', nowMs))) return false;
    const refreshed = await callProRoomAdminObject(
      env,
      saga.roomCode,
      saga.roomGeneration,
      '/internal/admin/status',
      'GET',
    );
    if (
      !refreshed.response?.ok ||
      !proRoomAdminResponseIdentityMatches(refreshed.payload, saga.roomCode, saga.roomGeneration)
    ) {
      return false;
    }
    meta = refreshed.payload.ownerTransferReconciliation;
    if (
      !ownerTransferReconciliationMatchesSaga(meta, {
        ...saga,
        state: 'committed',
      }) ||
      meta.phase !== 'completed'
    ) {
      return false;
    }
  }

  if (!(await advanceOwnerTransferSagaState(db, saga, 'committed', nowMs))) return false;
  // The committed transfer's tail is the single post-commit executor
  // (registry RO-09); the transfer request runs the same one.
  return (await finishCommittedOwnerTransfer(env, db, saga, { entry: 'cron', nowMs })).ok;
}

async function reconcileOwnerTransferSagas(
  env: AppEnv,
  db: D1Database,
  nowMs: number = Date.now(),
) {
  await expireOwnerTransferIssuances(env, db, nowMs);
  const sagas = await listIncompleteOwnerTransferSagas(db);
  const results = await Promise.allSettled(
    sagas.map(async (saga) => {
      let changed = false;
      try {
        changed = await reconcileOneOwnerTransferSaga(env, db, saga, nowMs);
        return changed;
      } finally {
        // A permanently mismatched or temporarily unavailable dependency must
        // not monopolize the oldest LIMIT window forever. Rotate only the exact
        // nonterminal row selected by this sweep; any concurrent progress,
        // terminalization, or replacement makes the CAS a harmless no-op.
        if (!changed) {
          await rotateIncompleteOwnerTransferSaga(db, saga, nowMs).catch(() => false);
        }
      }
    }),
  );
  return results.filter((result) => result.status === 'fulfilled' && result.value === true).length;
}

export async function reconcileOwnerTransferSagasForTests(
  env: unknown,
  db: unknown,
  nowMs: number = Date.now(),
) {
  if (!isAppEnv(env) || !isAppD1Database(db)) {
    throw new TypeError('Owner transfer reconciliation input unavailable');
  }
  return reconcileOwnerTransferSagas(env, db, nowMs);
}

/** The transfer request's answer to one post-commit stop (registry RO-09). */
interface OwnerTransferTailAnswer {
  /** The commit audit row the request writes for this stop, if any. */
  readonly audit: 'reconcile_required' | 'entitlement_reconcile_required' | null;
  /**
   * Whether the answer stands on that row: if its insert fails, the request
   * answers 503 PRO_ROOM_AUDIT_UNAVAILABLE instead (the deleted-target steps).
   * Elsewhere a failed insert is ignored.
   */
  readonly auditRequired: boolean;
  readonly status: 409 | 503;
  readonly error: string;
}

type OwnerTransferTailAnswers = {
  readonly [F in OwnerTransferTailFailure as F['step']]: {
    readonly [K in F['kind']]: OwnerTransferTailAnswer;
  };
};

function ownerTransferTailAnswerOf(
  audit: OwnerTransferTailAnswer['audit'],
  status: OwnerTransferTailAnswer['status'],
  error: string,
  auditRequired = false,
): OwnerTransferTailAnswer {
  return Object.freeze({ audit, auditRequired, status, error });
}

/**
 * Every post-commit stop of finishCommittedOwnerTransfer, mapped to the audit
 * row and HTTP answer the request gave before the executor existed (plan step
 * C7-9 kept them). The executor writes the closing audit rows itself; these
 * are the rows that record a stop.
 */
const OWNER_TRANSFER_REQUEST_TAIL_ANSWERS = (() => {
  const reconcile = ownerTransferTailAnswerOf(
    'reconcile_required',
    503,
    'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED',
  );
  const reconcileNoAudit = ownerTransferTailAnswerOf(
    null,
    503,
    'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED',
  );
  const registryUnavailable = ownerTransferTailAnswerOf(
    'reconcile_required',
    503,
    'PRO_ROOM_REGISTRY_UNAVAILABLE',
  );
  const registryUnavailableNoAudit = ownerTransferTailAnswerOf(
    null,
    503,
    'PRO_ROOM_REGISTRY_UNAVAILABLE',
  );
  const accountStoreUnavailable = ownerTransferTailAnswerOf(
    'reconcile_required',
    503,
    'ACCOUNT_STORE_UNAVAILABLE',
  );
  const developerApiUnavailable = ownerTransferTailAnswerOf(
    'reconcile_required',
    503,
    'DEVELOPER_API_ADMIN_UNAVAILABLE',
  );
  const auditUnavailable = ownerTransferTailAnswerOf(null, 503, 'PRO_ROOM_AUDIT_UNAVAILABLE');
  const deletedTargetIncomplete = ownerTransferTailAnswerOf(
    'reconcile_required',
    503,
    'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED',
    true,
  );
  return Object.freeze({
    target_after_commit: { threw: accountStoreUnavailable },
    registry_projection: {
      refused: ownerTransferTailAnswerOf(null, 409, 'PRO_ROOM_STATE_CONFLICT'),
      threw: registryUnavailable,
    },
    registry_active: { refused: reconcileNoAudit, threw: registryUnavailable },
    old_owner_edge: { refused: accountStoreUnavailable, threw: accountStoreUnavailable },
    old_owner_edge_retired: { refused: reconcileNoAudit, threw: registryUnavailableNoAudit },
    target_final_recheck: { threw: accountStoreUnavailable },
    canonical_room: {
      not_found: ownerTransferTailAnswerOf(null, 409, 'PRO_ROOM_GENERATION_MISMATCH'),
      threw: registryUnavailable,
      refused: reconcile,
    },
    entitlement_finalize: {
      refused: ownerTransferTailAnswerOf(
        'entitlement_reconcile_required',
        503,
        'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED',
      ),
    },
    verified: { refused: reconcileNoAudit, threw: registryUnavailableNoAudit },
    fence_clear: { refused: developerApiUnavailable, threw: developerApiUnavailable },
    commit_audit: { threw: auditUnavailable },
    complete: { refused: reconcileNoAudit, threw: registryUnavailableNoAudit },
    target_purge: { refused: deletedTargetIncomplete },
    target_entitlement_finalize: { refused: deletedTargetIncomplete },
    target_deleted_audit: { threw: auditUnavailable },
    target_deleted: { refused: deletedTargetIncomplete, threw: deletedTargetIncomplete },
  } satisfies OwnerTransferTailAnswers);
})();

/** Writes the stop's audit row, if any, and answers the transfer request. */
async function ownerTransferTailAnswer(
  env: AppEnv,
  saga: OwnerTransferSaga,
  failure: OwnerTransferTailFailure,
) {
  const answers: Readonly<
    Partial<Record<OwnerTransferTailFailure['kind'], OwnerTransferTailAnswer>>
  > = OWNER_TRANSFER_REQUEST_TAIL_ANSWERS[failure.step];
  // The table is total over the failure union; the fallback only guards a
  // future step added without an answer.
  const answer =
    answers[failure.kind] ?? OWNER_TRANSFER_REQUEST_TAIL_ANSWERS.canonical_room.refused;
  if (answer.audit) {
    try {
      await auditSystemOwnerTransfer(
        env,
        'owner_transfer.commit',
        answer.audit,
        saga.roomCode,
        saga.roomGeneration,
      );
    } catch {
      if (answer.auditRequired) return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
  }
  return json({ error: answer.error }, answer.status);
}

async function handleProRoomOwnershipTransferSaga({
  request,
  env,
  roomCode,
  roomGeneration,
  targetAccountId,
  headers,
  body,
}: {
  request: Request;
  env: AppEnv;
  roomCode: string;
  roomGeneration: number;
  targetAccountId: string;
  headers: Headers;
  body: Uint8Array | null;
}) {
  const proRoomPublicApi = env.PRO_ROOM_PUBLIC_API;
  const failAudit = async (result: string) => {
    try {
      await auditSystemOwnerTransfer(
        env,
        'owner_transfer.prepare',
        result,
        roomCode,
        roomGeneration,
        { once: true },
      );
      return null;
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
  };

  if (request.method !== 'POST' || new URL(request.url).search) {
    const auditError = await failAudit('denied_invalid_request');
    return (
      auditError ||
      json(
        { error: request.method === 'POST' ? 'INVALID_REQUEST' : 'METHOD_NOT_ALLOWED' },
        request.method === 'POST' ? 400 : 405,
        request.method === 'POST' ? {} : { Allow: 'POST' },
      )
    );
  }
  const requestId = ownerTransferRequestIdFromBodyBytes(body);
  if (!requestId) {
    const auditError = await failAudit('denied_invalid_request');
    return auditError || json({ error: 'INVALID_REQUEST' }, 400);
  }

  const adminDb = getAdminDb(env);
  if (!adminDb?.prepare) {
    const auditError = await failAudit('intent_unavailable');
    return auditError || json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  let transferSaga;
  try {
    transferSaga = await recordOwnerTransferIntent(adminDb, {
      roomCode,
      roomGeneration,
      requestId,
      targetAccountId,
      selector: ownerTransferClaimSelector(body),
    });
  } catch (error) {
    if (error instanceof OwnerTransferIntentAdmissionError) {
      const [auditResult, status] = {
        RATE_LIMITED: ['intent_capacity', 429] as const,
        OWNER_TRANSFER_TARGET_ACCOUNT_MISMATCH: ['denied_target_mismatch', 409] as const,
        OWNER_TRANSFER_CLAIM_INVALID: ['denied_invalid', 401] as const,
      }[error.code];
      const auditError = await failAudit(auditResult);
      return auditError || json({ error: error.code }, status);
    }
    const auditError = await failAudit('intent_unavailable');
    return auditError || json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!transferSaga) {
    const auditError = await failAudit('intent_conflict');
    return auditError || json({ error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED' }, 503);
  }

  const prepareUrl = new URL(
    proRoomPath(roomCode) + '/owner-transfer/prepare',
    PRO_ROOM_UPSTREAM_ORIGIN,
  );
  let prepareResult;
  try {
    if (!proRoomPublicApi) throw new Error('PRO_ROOM_API_UNAVAILABLE');
    prepareResult = await fetchServiceBindingResponse(
      (boundedRequest) => proRoomPublicApi.fetch(boundedRequest),
      new Request(prepareUrl, {
        method: 'POST',
        headers,
        redirect: 'manual',
        body: body === null ? null : new Uint8Array(body).buffer,
      }),
      PRO_ROOM_SERVICE_CONTROL_RESPONSE_MAX_BYTES,
    );
  } catch {
    const auditError = await failAudit('service_unavailable');
    return auditError || json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 502);
  }
  if (!prepareResult) {
    const auditError = await failAudit('service_unavailable');
    return auditError || json({ error: 'PRO_ROOM_API_UNAVAILABLE' }, 502);
  }
  const prepareResponse = bufferedServiceResponse(prepareResult.response, prepareResult.bytes);
  const preparePayload = parseServiceJsonBytes(prepareResult.bytes);
  if (!prepareResponse.ok) {
    const auditError = await failAudit(
      ownerTransferPrepareAuditResult(prepareResponse, preparePayload),
    );
    return auditError || withFacadeProRoomCookies(prepareResponse, roomCode);
  }
  if (
    !validOwnerTransferPreparePayload(preparePayload, roomCode, roomGeneration, targetAccountId)
  ) {
    const auditError = await failAudit('invalid_service_response');
    return auditError || json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }
  if (
    !(await reserveProRoomOwnershipTransferEntitlement(
      env,
      ownerTransferEntitlementInput(transferSaga),
    ).catch(() => false))
  ) {
    const auditError = await failAudit('target_entitlement_conflict');
    return auditError || json({ error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED' }, 503);
  }
  let fenceDigest;
  try {
    fenceDigest = await developerApiAuthorityFenceDigest(
      env,
      'ownership-transfer',
      `${roomCode}\u0000${roomGeneration}\u0000${preparePayload.transferId}\u0000${targetAccountId}\u0000${requestId}`,
    );
    transferSaga = await recordPreparedOwnerTransferSaga(adminDb, {
      roomCode,
      roomGeneration,
      claimGeneration: preparePayload.claimGeneration,
      transferId: preparePayload.transferId,
      requestId,
      targetAccountId,
      previousOwnerAccountId: preparePayload.previousOwnerAccountId,
      fenceDigest,
      preparedAtMs: preparePayload.preparedAtMs,
      expiresAtMs: preparePayload.expiresAtMs,
    });
  } catch {
    const auditError = await failAudit('reconcile_required');
    return auditError || json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!transferSaga) {
    const auditError = await failAudit('reconcile_required');
    return auditError || json({ error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED' }, 503);
  }
  try {
    const linked = await recordAccountProRoomLink(
      env,
      targetAccountId,
      roomCode,
      Date.now(),
      roomGeneration,
    );
    if (!linked) {
      const auditError = await failAudit('target_link_unavailable');
      return auditError || json({ error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE' }, 409);
    }
  } catch {
    const auditError = await failAudit('target_link_unavailable');
    return auditError || json({ error: 'ACCOUNT_STORE_UNAVAILABLE' }, 503);
  }
  try {
    await auditSystemOwnerTransfer(
      env,
      'owner_transfer.prepare',
      'success',
      roomCode,
      roomGeneration,
    );
  } catch {
    return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
  }

  let room;
  let canonicalStatus;
  try {
    room = await readAdminProRoom(adminDb, roomCode);
    if (!room || room.roomGeneration !== roomGeneration) {
      return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
    }
    canonicalStatus = await reconcileAdminProRoomStatus(env, adminDb, room);
    room = await readAdminProRoom(adminDb, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  const expectedSuspended = preparePayload.status === 'suspended';
  if (
    !room ||
    room.roomGeneration !== roomGeneration ||
    (expectedSuspended &&
      (canonicalStatus !== 'suspended' ||
        room.status !== 'suspended' ||
        room.suspensionReason !== 'ownership_transfer_pending')) ||
    (!expectedSuspended &&
      (canonicalStatus !== 'active' ||
        room.status !== 'registered' ||
        room.suspensionReason !== null))
  ) {
    return json({ error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED' }, 503);
  }

  // Close the target-account deletion race after the DO has fenced old
  // authority but before App D1 authorizes the commit.
  let currentTarget;
  try {
    currentTarget = await readActiveOwnerTransferTarget(env, targetAccountId);
  } catch {
    return json({ error: 'ACCOUNT_STORE_UNAVAILABLE' }, 503);
  }
  if (!currentTarget) {
    // PREPARE already took the room from its previous owner.
    await abortProRoomOwnershipTransferEntitlement(
      env,
      ownerTransferEntitlementInput(transferSaga),
      { roomHasNoOwner: true },
    ).catch(() => false);
    try {
      await auditSystemOwnerTransfer(
        env,
        'owner_transfer.commit',
        'denied_target_unavailable',
        roomCode,
        roomGeneration,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    return json({ error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE' }, 409);
  }

  let revocation;
  try {
    revocation = await revokeDeveloperApiKeysForAuthorityChange(env, roomCode, roomGeneration, {
      source: 'owner-transfer',
      reason: 'ownership_transfer_pending',
      fenceDigest,
      expected: 'any',
    });
  } catch {
    try {
      await auditSystemOwnerTransfer(
        env,
        'owner_transfer.commit',
        'revocation_unavailable',
        roomCode,
        roomGeneration,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    return json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, 503);
  }

  let revocationReceipt;
  try {
    revocationReceipt = await createOwnerTransferRevocationReceipt(
      env,
      preparePayload,
      targetAccountId,
      requestId,
      revocation.revokedAtMs,
    );
  } catch {
    return json({ error: 'PRO_ROOM_ACCOUNT_ASSERTION_UNAVAILABLE' }, 503);
  }
  // The commit's snapshot is this link's answer. Like every PRO snapshot, it
  // carries `passwordRequired` (false since the 2026-10-23 owner decision) and
  // `playlistSlots` without any opt-in header, so the new owner's settings
  // show the real state. It holds the whole playlist, so this one answer gets
  // the size limit of the public PRO routes.
  const committed = await callProRoomAdminObject(
    env,
    roomCode,
    roomGeneration,
    '/internal/admin/owner-transfer/commit',
    'POST',
    {
      transferId: preparePayload.transferId,
      commitProof: preparePayload.commitProof,
      targetAccountId,
      requestId,
      revocationReceipt,
    },
    PRO_ROOM_SERVICE_RESPONSE_MAX_BYTES,
  );
  if (!committed.response?.ok) {
    try {
      await auditSystemOwnerTransfer(
        env,
        'owner_transfer.commit',
        committed.response ? 'denied' : 'service_unavailable',
        roomCode,
        roomGeneration,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    return proRoomObjectError(committed);
  }
  if (!validOwnerTransferCommitPayload(committed.payload, preparePayload)) {
    try {
      await auditSystemOwnerTransfer(
        env,
        'owner_transfer.commit',
        'invalid_service_response',
        roomCode,
        roomGeneration,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }
  try {
    if (!(await advanceOwnerTransferSagaState(adminDb, transferSaga, 'committed'))) {
      return json({ error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED' }, 503);
    }
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }

  // The post-commit tail is the single executor the minute cron runs too
  // (registry RO-09). Its outcome maps to this route's answers through one
  // table. Do not release the deterministic owner/session cookies until every
  // D1 projection, cleanup edge, authority fence and final audit confirms the
  // completed ownership boundary.
  const outcome = await finishCommittedOwnerTransfer(env, adminDb, transferSaga, {
    entry: 'request',
  });
  if (!outcome.ok) return ownerTransferTailAnswer(env, transferSaga, outcome);
  if (outcome.state === 'target_deleted') {
    return json({ error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE' }, 409);
  }

  const publicResponse = json({ snapshot: committed.payload.snapshot });
  const publicHeaders = new Headers(publicResponse.headers);
  for (const cookie of splitSetCookieHeader(committed.response.headers)) {
    publicHeaders.append('Set-Cookie', cookie);
  }
  return withFacadeProRoomCookies(
    new Response(publicResponse.body, { status: 200, headers: publicHeaders }),
    roomCode,
  );
}

async function handleAdminDeveloperApiKeys(request: Request, env: AppEnv, pathname: string) {
  const route = pathname.match(ADMIN_DEVELOPER_API_KEY_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const keyId = route[2] || '';
  const methodError = adminApiMethodAllowed(request, keyId ? ['DELETE'] : ['GET', 'HEAD', 'POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const adminDb = getAdminDb(env);
  const developerDb = getDeveloperApiAdminDb(env);
  if (!adminDb?.prepare || !developerDb) {
    return json({ error: 'DEVELOPER_API_ADMIN_NOT_CONFIGURED' }, 503);
  }

  let room;
  try {
    room = await readAdminProRoom(adminDb, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  if (room.status === 'decommissioning' || room.status === 'decommissioned') {
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }

  const nowMs = Date.now();
  // HEAD is a non-mutating availability probe, as for the room list.
  if (request.method !== 'HEAD') {
    try {
      await cleanupExpiredAdminDeveloperApiKeys(developerDb, roomCode, room.roomGeneration, nowMs);
    } catch {
      return json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, 503);
    }
  }

  if (!keyId && (request.method === 'GET' || request.method === 'HEAD')) {
    try {
      const keys = await listAdminDeveloperApiKeys(
        developerDb,
        roomCode,
        room.roomGeneration,
        nowMs,
      );
      if (request.method === 'HEAD') {
        return withSecurityHeaders(new Response(null, { status: 200 }), {
          'Cache-Control': 'no-store, max-age=0',
        });
      }
      return json(adminDeveloperApiKeyListPayload(roomCode, room.roomGeneration, keys));
    } catch {
      return json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, 503);
    }
  }

  if (!keyId) {
    if (!developerApiAdminPepper(env)) {
      return json({ error: 'DEVELOPER_API_ADMIN_NOT_CONFIGURED' }, 503);
    }
    const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
    if (parsedBody.error) return jsonBodyError(parsedBody);
    const issue = parseAdminDeveloperApiKeyIssueBody(parsedBody.value, roomCode);
    if (!issue) return json({ error: 'INVALID_REQUEST' }, 400);
    if (issue.roomGeneration !== room.roomGeneration) {
      return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
    }

    const { keyId: newKeyId, secret } = await deriveAdminDeveloperApiKeyMaterial(
      env,
      roomCode,
      room.roomGeneration,
      issue.requestId,
    );
    if (
      !ADMIN_DEVELOPER_API_KEY_ID_RE.test(newKeyId) ||
      !ADMIN_DEVELOPER_API_KEY_SECRET_RE.test(secret)
    ) {
      return json({ error: 'DEVELOPER_API_KEY_GENERATION_FAILED' }, 503);
    }
    const digest = await hmacSha256(
      developerApiAdminPepper(env),
      developerKeyDigestInput(newKeyId, secret),
    );
    const actorId = await adminDeveloperApiAuditActor(request, env);
    let replayed;
    try {
      replayed = await readAdminDeveloperApiKey(
        developerDb,
        roomCode,
        room.roomGeneration,
        newKeyId,
      );
    } catch {
      return json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, 503);
    }
    if (replayed) {
      const replayedKey = recoverAdminDeveloperApiKeyReplay(
        replayed,
        issue,
        digest,
        nowMs,
        room.roomGeneration,
      );
      if (!replayedKey) {
        return json({ error: 'DEVELOPER_API_IDEMPOTENCY_CONFLICT' }, 409);
      }
      const replayAuthority = await verifyAdminDeveloperApiKeyAuthority(
        env,
        developerDb,
        replayed,
        roomCode,
        room.roomGeneration,
      );
      if (replayAuthority !== 'valid') {
        if (replayAuthority === 'changed') {
          try {
            await removeDeveloperApiKeyAfterAuthorityChange(developerDb, {
              actorId,
              keyId: newKeyId,
              roomCode,
              roomGeneration: room.roomGeneration,
              authorityEpoch: replayed.authority_epoch,
              digest,
              result: 'authority_changed',
            });
          } catch {
            return json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, 503);
          }
        }
        return replayAuthority === 'unavailable'
          ? json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502)
          : json(
              {
                error:
                  replayAuthority === 'inactive'
                    ? 'PRO_ROOM_NOT_READY'
                    : 'DEVELOPER_API_AUTHORITY_CHANGED',
              },
              409,
            );
      }
      return json({
        roomCode,
        roomGeneration: room.roomGeneration,
        apiKey: `mxqr_live_${newKeyId}.${secret}`,
        key: replayedKey,
      });
    }

    const canonicalStatus = await reconcileAdminProRoomStatus(env, adminDb, room).catch(() => null);
    if (!canonicalStatus) {
      return json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502);
    }
    if (canonicalStatus !== 'active') {
      return json(
        {
          error: canonicalStatus === 'suspended' ? 'PRO_ROOM_SUSPENDED' : 'PRO_ROOM_NOT_READY',
        },
        409,
      );
    }

    const canonicalAuthority = await readActiveProRoomDeveloperAuthority(
      env,
      roomCode,
      room.roomGeneration,
    ).catch(() => ({ state: 'unavailable', epoch: null }));
    if (canonicalAuthority.state === 'unavailable' || canonicalAuthority.state === 'invalid') {
      return json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502);
    }
    if (canonicalAuthority.state !== 'active') {
      return json({ error: 'PRO_ROOM_NOT_READY' }, 409);
    }
    const authorityEpoch = canonicalAuthority.epoch;

    const expiresAt = nowMs + issue.days * ADMIN_DEVELOPER_API_DAY_MS;
    const mutation = developerDb
      .prepare(
        `INSERT INTO mxqr_developer_api_keys
          (key_id, room_code, room_generation, authority_epoch, label, secret_digest,
           digest_version, scope_mask, status, created_at, updated_at,
           expires_at, revoked_at, last_used_hour)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ${DEVELOPER_KEY_DIGEST_VERSION}, ?7, 'active', ?8, ?8, ?9, NULL, NULL
          WHERE NOT EXISTS (
            SELECT 1 FROM mxqr_developer_api_room_authority_fences AS fence
             WHERE fence.room_code = ?2 AND fence.room_generation = ?3
               AND fence.status = 'active'
          )`,
      )
      .bind(
        newKeyId,
        roomCode,
        room.roomGeneration,
        authorityEpoch,
        issue.label,
        digest,
        issue.scopeMask,
        nowMs,
        expiresAt,
      );
    const audit = developerDb
      .prepare(
        `INSERT INTO mxqr_developer_api_admin_audit
          (actor_id, action, result, key_id, room_code, room_generation, created_at)
         SELECT ?1, 'key.issue', 'issued', key.key_id, key.room_code,
                key.room_generation, ?7
           FROM mxqr_developer_api_keys AS key
          WHERE key.key_id = ?2 AND key.room_code = ?3 AND key.room_generation = ?4
            AND key.secret_digest = ?5 AND key.status = 'active'
            AND key.created_at = ?6 AND key.authority_epoch = ?8`,
      )
      .bind(actorId, newKeyId, roomCode, room.roomGeneration, digest, nowMs, nowMs, authorityEpoch);
    try {
      await runDeveloperApiAdminMutation(developerDb, mutation, audit, async () => {
        await developerDb
          .prepare(
            `DELETE FROM mxqr_developer_api_keys
             WHERE key_id = ?1 AND room_code = ?2 AND room_generation = ?3
               AND secret_digest = ?4`,
          )
          .bind(newKeyId, roomCode, room.roomGeneration, digest)
          .run();
      });

      const postIssueAuthority = await verifyAdminDeveloperApiKeyAuthority(
        env,
        developerDb,
        { authority_epoch: authorityEpoch },
        roomCode,
        room.roomGeneration,
      );
      if (postIssueAuthority !== 'valid') {
        await removeDeveloperApiKeyAfterAuthorityChange(developerDb, {
          actorId,
          keyId: newKeyId,
          roomCode,
          roomGeneration: room.roomGeneration,
          authorityEpoch,
          digest,
          result:
            postIssueAuthority === 'unavailable'
              ? 'authority_recheck_unavailable'
              : 'authority_changed',
        });
        return postIssueAuthority === 'unavailable'
          ? json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502)
          : json({ error: 'DEVELOPER_API_AUTHORITY_CHANGED' }, 409);
      }
    } catch (error) {
      try {
        const concurrent = await readAdminDeveloperApiKey(
          developerDb,
          roomCode,
          room.roomGeneration,
          newKeyId,
        );
        if (concurrent) {
          const concurrentKey = recoverAdminDeveloperApiKeyReplay(
            concurrent,
            issue,
            digest,
            Date.now(),
            room.roomGeneration,
          );
          if (!concurrentKey) {
            return json({ error: 'DEVELOPER_API_IDEMPOTENCY_CONFLICT' }, 409);
          }
          const concurrentAuthority = await verifyAdminDeveloperApiKeyAuthority(
            env,
            developerDb,
            concurrent,
            roomCode,
            room.roomGeneration,
          );
          if (concurrentAuthority !== 'valid') {
            if (concurrentAuthority === 'changed') {
              await removeDeveloperApiKeyAfterAuthorityChange(developerDb, {
                actorId,
                keyId: newKeyId,
                roomCode,
                roomGeneration: room.roomGeneration,
                authorityEpoch: concurrent.authority_epoch,
                digest,
                result: 'authority_changed',
              });
            }
            return concurrentAuthority === 'unavailable'
              ? json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502)
              : json(
                  {
                    error:
                      concurrentAuthority === 'inactive'
                        ? 'PRO_ROOM_NOT_READY'
                        : 'DEVELOPER_API_AUTHORITY_CHANGED',
                  },
                  409,
                );
          }
          return json({
            roomCode,
            roomGeneration: room.roomGeneration,
            apiKey: `mxqr_live_${newKeyId}.${secret}`,
            key: concurrentKey,
          });
        }
      } catch {
        // Fall through to the original mutation failure classification.
      }
      if (isDeveloperApiActiveKeyLimitError(error)) {
        return json({ error: 'DEVELOPER_API_ACTIVE_KEY_LIMIT' }, 409);
      }
      try {
        const fenceStatement = developerDb
          .prepare(
            `SELECT status
               FROM mxqr_developer_api_room_authority_fences
              WHERE room_code = ?1 AND room_generation = ?2
              LIMIT 1`,
          )
          .bind(roomCode, room.roomGeneration);
        const fence =
          typeof fenceStatement.first === 'function'
            ? await fenceStatement.first()
            : (await fenceStatement.all())?.results?.[0] || null;
        if (fence?.status === 'active') {
          return json({ error: 'DEVELOPER_API_AUTHORITY_FENCED' }, 409);
        }
      } catch {
        // Preserve the original fail-closed availability classification.
      }
      return json(
        {
          error: isDeveloperApiAuditError(error)
            ? 'DEVELOPER_API_AUDIT_UNAVAILABLE'
            : 'DEVELOPER_API_ADMIN_UNAVAILABLE',
        },
        503,
      );
    }

    const key = normalizeAdminDeveloperApiKeyRow(
      {
        key_id: newKeyId,
        room_code: roomCode,
        room_generation: room.roomGeneration,
        authority_epoch: authorityEpoch,
        label: issue.label,
        scope_mask: issue.scopeMask,
        status: 'active',
        created_at: nowMs,
        updated_at: nowMs,
        expires_at: expiresAt,
        revoked_at: null,
        last_used_hour: null,
      },
      nowMs,
      room.roomGeneration,
    );
    return json(
      {
        roomCode,
        roomGeneration: room.roomGeneration,
        apiKey: `mxqr_live_${newKeyId}.${secret}`,
        key,
      },
      201,
    );
  }

  const parsedDeleteBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedDeleteBody.error) return jsonBodyError(parsedDeleteBody);
  if (
    !isJsonObject(parsedDeleteBody.value) ||
    Object.keys(parsedDeleteBody.value).length !== 1 ||
    !isProRoomGeneration(parsedDeleteBody.value.roomGeneration)
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  if (parsedDeleteBody.value.roomGeneration !== room.roomGeneration) {
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }

  let existing;
  try {
    existing = await readAdminDeveloperApiKey(developerDb, roomCode, room.roomGeneration, keyId);
  } catch {
    return json({ error: 'DEVELOPER_API_ADMIN_UNAVAILABLE' }, 503);
  }
  if (!existing) return json({ error: 'DEVELOPER_API_KEY_NOT_FOUND' }, 404);
  if (existing.status !== 'active' || Number(existing.expires_at) <= nowMs) {
    return json({
      ok: true,
      roomCode,
      roomGeneration: room.roomGeneration,
      keyId,
    });
  }

  const mutation = developerDb
    .prepare(
      `UPDATE mxqr_developer_api_keys
       SET status = 'revoked', revoked_at = ?4, updated_at = ?4
       WHERE room_code = ?1 AND room_generation = ?2 AND key_id = ?3
         AND status = 'active' AND expires_at > ?4`,
    )
    .bind(roomCode, room.roomGeneration, keyId, nowMs);
  const actorId = await adminDeveloperApiAuditActor(request, env);
  const audit = developerApiAdminAuditStatement(
    developerDb,
    actorId,
    'key.revoke',
    'revoked',
    keyId,
    roomCode,
    room.roomGeneration,
    nowMs,
    { ignoreDuplicate: true },
  );
  try {
    await runDeveloperApiAdminMutation(developerDb, mutation, audit, async () => {
      await developerDb
        .prepare(
          `UPDATE mxqr_developer_api_keys
           SET status = 'active', revoked_at = NULL, updated_at = ?4
           WHERE room_code = ?1 AND room_generation = ?2 AND key_id = ?3
             AND status = 'revoked' AND revoked_at = ?4`,
        )
        .bind(roomCode, room.roomGeneration, keyId, nowMs)
        .run();
    });
  } catch (error) {
    try {
      const current = await readAdminDeveloperApiKey(
        developerDb,
        roomCode,
        room.roomGeneration,
        keyId,
      );
      if (current && (current.status !== 'active' || Number(current.expires_at) <= nowMs)) {
        return json({
          ok: true,
          roomCode,
          roomGeneration: room.roomGeneration,
          keyId,
        });
      }
    } catch {
      // Preserve the original failure below when reconciliation is unavailable.
    }
    return json(
      {
        error: isDeveloperApiAuditError(error)
          ? 'DEVELOPER_API_AUDIT_UNAVAILABLE'
          : 'DEVELOPER_API_ADMIN_UNAVAILABLE',
      },
      503,
    );
  }
  return json({
    ok: true,
    roomCode,
    roomGeneration: room.roomGeneration,
    keyId,
  });
}

async function handleAdminProRooms(request: Request, env: AppEnv, pathname: string) {
  const route = pathname.match(ADMIN_PRO_ROOM_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const activationClaimRoomCode = route[1] || '';
  const allowedMethods = activationClaimRoomCode ? ['POST'] : ['GET', 'HEAD', 'POST'];
  const methodError = adminApiMethodAllowed(request, allowedMethods);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || !getProRoomAdminNamespace(env)) {
    return json({ error: 'PRO_ROOM_ADMIN_NOT_CONFIGURED' }, 503);
  }

  if (!activationClaimRoomCode && (request.method === 'GET' || request.method === 'HEAD')) {
    try {
      if (request.method === 'GET') {
        await reconcileOwnerTransferSagas(env, db).catch((error) => {
          console.warn(
            '[PRO owner transfer] admin-list reconciliation failed',
            logErrorClass(error),
          );
        });
      }
      let rooms = await listAdminProRooms(db);
      // HEAD is a non-mutating availability probe. Only an operator's full
      // list read may repair the D1 projection from canonical room state.
      if (
        request.method === 'GET' &&
        (await reconcileStaleAdminProRoomActivations(env, db, rooms))
      ) {
        rooms = await listAdminProRooms(db);
      }
      if (request.method === 'HEAD') {
        return withSecurityHeaders(new Response(null, { status: 200 }), {
          'Cache-Control': 'no-store, max-age=0',
        });
      }
      rooms = await attachCanonicalAdminProRoomOwnerState(env, rooms);
      return json({ generatedAt: new Date().toISOString(), rooms });
    } catch {
      return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
    }
  }

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;

  if (
    activationClaimRoomCode &&
    !(await verifyCanonicalOwnerEntitlementBackfill(env, db, activationClaimRoomCode))
  ) {
    return json({ error: 'PRO_GRANT_OWNER_BACKFILL_REQUIRED' }, 503);
  }

  if (!activationClaimRoomCode) {
    const keys = isJsonObject(body) ? Object.keys(body) : [];
    if (
      !isJsonObject(body) ||
      !keys.includes('roomCode') ||
      keys.some((key: string) => key !== 'roomCode' && key !== 'label')
    ) {
      return json({ error: 'INVALID_REQUEST' }, 400);
    }
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode : '';
    const rawLabel = body.label === undefined ? `PRO Room ${roomCode}` : body.label;
    const label = normalizeAdminProRoomLabel(rawLabel);
    if (!ADMIN_PRO_ROOM_CODE_RE.test(roomCode) || !label) {
      return json({ error: 'INVALID_PRO_ROOM' }, 400);
    }

    try {
      const registered = await registerAdminProRoom(db, roomCode, label);
      if (registered.generationCutoverNotReady) {
        const auditError = await writeAdminProRoomAuditOrFail(
          db,
          request,
          env,
          'room.register',
          'generation_cutover_not_ready',
          roomCode,
          registered.room?.roomGeneration ?? INITIAL_PRO_ROOM_GENERATION,
        );
        if (auditError) return auditError;
        return json({ error: 'PRO_ROOM_GENERATION_CUTOVER_NOT_READY' }, 503);
      }
      if (registered.repairRequired) {
        const auditError = await writeAdminProRoomAuditOrFail(
          db,
          request,
          env,
          'room.register',
          'registry_repair_required',
          roomCode,
          registered.room?.roomGeneration ?? INITIAL_PRO_ROOM_GENERATION,
        );
        if (auditError) return auditError;
        return json({ error: 'PRO_ROOM_REGISTRY_REPAIR_REQUIRED' }, 409);
      }
      if (registered.capacityExceeded) {
        const auditError = await writeAdminProRoomAuditOrFail(
          db,
          request,
          env,
          'room.register',
          'registry_capacity_reached',
          roomCode,
          registered.room?.roomGeneration ?? INITIAL_PRO_ROOM_GENERATION,
        );
        if (auditError) return auditError;
        return json({ error: 'PRO_ROOM_REGISTRY_CAPACITY_REACHED' }, 409);
      }
      if (registered.generationExhausted) {
        return json({ error: 'PRO_ROOM_GENERATION_EXHAUSTED' }, 409);
      }
      if (registered.room?.status === 'decommissioning') {
        return json({ error: 'PRO_ROOM_DECOMMISSION_IN_PROGRESS' }, 409);
      }
      if (!registered.room || registered.room.status === 'decommissioned') {
        return json({ error: 'PRO_ROOM_REGISTRATION_CONFLICT' }, 409);
      }
      const previousStatus = registered.room?.status || 'provisioning';
      const roomGeneration = registered.room.roomGeneration;
      const provisioned = await callProRoomAdminObject(
        env,
        roomCode,
        roomGeneration,
        '/internal/admin/provision',
      );
      const provisionPayload = provisioned.payload;
      if (
        !provisioned.response?.ok ||
        !proRoomAdminResponseIdentityMatches(provisionPayload, roomCode, roomGeneration) ||
        provisionPayload.ok !== true ||
        typeof provisionPayload.status !== 'string' ||
        !['unactivated', 'active', 'suspended'].includes(provisionPayload.status) ||
        (provisionPayload.status === 'suspended' &&
          (typeof provisionPayload.suspensionReason !== 'string' ||
            !['operator_suspended', 'owner_account_deleted', 'ownership_transfer_pending'].includes(
              provisionPayload.suspensionReason,
            )))
      ) {
        const auditError = await writeAdminProRoomAuditOrFail(
          db,
          request,
          env,
          'room.register',
          'provision_failed',
          roomCode,
          roomGeneration,
        );
        if (auditError) return auditError;
        return provisioned.response?.ok
          ? json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502)
          : proRoomObjectError(provisioned);
      }
      if (
        !(await markAdminProRoomOperationalState(
          env,
          roomCode,
          roomGeneration,
          provisionPayload.status,
          provisionPayload.status === 'suspended' &&
            typeof provisionPayload.suspensionReason === 'string'
            ? provisionPayload.suspensionReason
            : null,
        ))
      )
        return json({ error: 'PRO_ROOM_REGISTRATION_CONFLICT' }, 409);
      const room = (await readAdminProRoom(db, roomCode)) || registered.room;
      if (
        room.roomGeneration !== roomGeneration ||
        room.status === 'decommissioning' ||
        room.status === 'decommissioned'
      ) {
        return json({ error: 'PRO_ROOM_REGISTRATION_CONFLICT' }, 409);
      }
      const auditError = await writeAdminProRoomAuditOrFail(
        db,
        request,
        env,
        'room.register',
        registered.created
          ? registered.reused
            ? 'recreated'
            : 'created'
          : previousStatus === 'provisioning'
            ? 'provisioning_recovered'
            : 'already_registered',
        roomCode,
        roomGeneration,
      );
      if (auditError) return auditError;
      // The status of the row tells a new or recovered room apart. D1 also
      // counts the rows its triggers write, so `created` can miss a new one.
      const alreadyRegistered = previousStatus !== 'provisioning';
      return json({ room, alreadyRegistered }, registered.created ? 201 : 200);
    } catch {
      return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
    }
  }

  if (
    !isJsonObject(body) ||
    Object.keys(body).length !== 1 ||
    !isProRoomGeneration(body.roomGeneration)
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'invalid_request',
      activationClaimRoomCode,
      isJsonObject(body) && isProRoomGeneration(body.roomGeneration)
        ? body.roomGeneration
        : INITIAL_PRO_ROOM_GENERATION,
    );
    if (auditError) return auditError;
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  let room;
  try {
    room = await readAdminProRoom(db, activationClaimRoomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'room_not_found',
      activationClaimRoomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  }
  if (room.roomGeneration !== body.roomGeneration) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'generation_mismatch',
      activationClaimRoomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (room.status === 'decommissioning' || room.status === 'decommissioned') {
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }
  if (room.status === 'provisioning') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'provisioning_incomplete',
      activationClaimRoomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_PROVISIONING_INCOMPLETE' }, 409);
  }
  if (room.status !== 'registered') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'room_suspended',
      activationClaimRoomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_SUSPENDED' }, 409);
  }
  let grantAllocationReserved;
  try {
    grantAllocationReserved = await hasReservedProGrantAllocation(
      env,
      activationClaimRoomCode,
      room.roomGeneration,
    );
  } catch {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'registry_unavailable',
      activationClaimRoomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (grantAllocationReserved) {
    return json({ error: 'PRO_GRANT_ALLOCATION_RESERVED' }, 409);
  }

  const issued = await callProRoomAdminObject(
    env,
    activationClaimRoomCode,
    room.roomGeneration,
    '/internal/admin/activation-claim',
  );
  if (!issued.response?.ok) {
    await reconcileAdminProRoomStatus(env, db, room).catch(() => {});
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      issued.response ? 'service_rejected' : 'service_unavailable',
      activationClaimRoomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return proRoomObjectError(issued);
  }
  if (!isValidAdminActivationLink(issued.payload, activationClaimRoomCode, room.roomGeneration)) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'activation_claim.issue',
      'invalid_service_response',
      activationClaimRoomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }
  const auditError = await writeAdminProRoomAuditOrFail(
    db,
    request,
    env,
    'activation_claim.issue',
    'issued',
    activationClaimRoomCode,
    room.roomGeneration,
  );
  // The DO has already rotated and persisted the claim generation. If D1
  // auditing fails, discard this credential; the next retry rotates again so
  // no unaudited link can subsequently be used.
  if (auditError) return auditError;
  return json({
    ...issued.payload,
    roomCode: activationClaimRoomCode,
    roomGeneration: room.roomGeneration,
  });
}

async function handleAdminProRoomOwnerRecoveryClaim(
  request: Request,
  env: AppEnv,
  pathname: string,
) {
  const route = pathname.match(ADMIN_PRO_ROOM_OWNER_RECOVERY_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || !getProRoomAdminNamespace(env)) {
    return json({ error: 'PRO_ROOM_ADMIN_NOT_CONFIGURED' }, 503);
  }

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  if (
    !isJsonObject(body) ||
    Object.keys(body).length !== 1 ||
    !isProRoomGeneration(body.roomGeneration)
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      'invalid_request',
      roomCode,
      isJsonObject(body) && isProRoomGeneration(body.roomGeneration)
        ? body.roomGeneration
        : INITIAL_PRO_ROOM_GENERATION,
    );
    if (auditError) return auditError;
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  let room;
  try {
    room = await readAdminProRoom(db, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      'room_not_found',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  }
  if (room.roomGeneration !== body.roomGeneration) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      'generation_mismatch',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (room.status === 'decommissioning' || room.status === 'decommissioned') {
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }
  if (
    room.status === 'registered' &&
    room.activationState !== 'active' &&
    (await reconcileAdminProRoomStatus(env, db, room).catch(() => null)) === 'active'
  ) {
    room = (await readAdminProRoom(db, roomCode).catch(() => null)) || room;
  }
  if (room.status !== 'registered' || room.activationState !== 'active') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      room.status === 'suspended' ? 'room_suspended' : 'room_not_active',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_OWNER_RECOVERY_UNAVAILABLE' }, 409);
  }

  const issued = await callProRoomAdminObject(
    env,
    roomCode,
    room.roomGeneration,
    '/internal/admin/owner-recovery-claim',
  );
  if (!issued.response?.ok) {
    await reconcileAdminProRoomStatus(env, db, room).catch(() => {});
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      issued.response ? 'service_rejected' : 'service_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return proRoomObjectError(issued);
  }
  if (!isValidAdminOwnerRecoveryLink(issued.payload, roomCode, room.roomGeneration)) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      'invalid_service_response',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }
  const currentRoom = await readAdminProRoom(db, roomCode).catch(() => null);
  if (
    !currentRoom ||
    currentRoom.roomGeneration !== room.roomGeneration ||
    currentRoom.status !== 'registered' ||
    currentRoom.activationState !== 'active'
  ) {
    const staleAuditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_recovery_claim.issue',
      'registry_changed',
      roomCode,
      room.roomGeneration,
    );
    if (staleAuditError) return staleAuditError;
    return json({ error: 'PRO_ROOM_OWNER_RECOVERY_UNAVAILABLE' }, 409);
  }
  const auditError = await writeAdminProRoomAuditOrFail(
    db,
    request,
    env,
    'owner_recovery_claim.issue',
    'issued',
    roomCode,
    room.roomGeneration,
  );
  // Recovery URLs are bearer credentials. If the audit write cannot be
  // confirmed, discard the response and never expose the URL to the browser.
  if (auditError) return auditError;
  return json({
    roomCode,
    roomGeneration: room.roomGeneration,
    recoveryUrl: issued.payload.recoveryUrl,
    expiresAt: issued.payload.expiresAt,
    ownerAccountLinked: issued.payload.ownerAccountLinked,
  });
}

async function handleAdminProRoomOwnerTransferClaim(
  request: Request,
  env: AppEnv,
  pathname: string,
) {
  const route = pathname.match(ADMIN_PRO_ROOM_OWNER_TRANSFER_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || !getProRoomAdminNamespace(env) || !env.MUSIXQUARE_AUTH_DB?.prepare) {
    return json({ error: 'PRO_ROOM_OWNER_TRANSFER_NOT_CONFIGURED' }, 503);
  }
  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'invalid_json',
      roomCode,
      INITIAL_PRO_ROOM_GENERATION,
    );
    if (auditError) return auditError;
    return jsonBodyError(parsedBody);
  }
  const body = parsedBody.value;
  const auditGeneration =
    isJsonObject(body) && isProRoomGeneration(body.roomGeneration)
      ? body.roomGeneration
      : INITIAL_PRO_ROOM_GENERATION;
  if (
    !isJsonObject(body) ||
    Object.keys(body).length !== 2 ||
    !Object.hasOwn(body, 'roomGeneration') ||
    !Object.hasOwn(body, 'targetAccount') ||
    !isProRoomGeneration(body.roomGeneration) ||
    typeof body.targetAccount !== 'string' ||
    body.targetAccount !== body.targetAccount.trim() ||
    body.targetAccount.length < 1 ||
    body.targetAccount.length > 128
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'invalid_request',
      roomCode,
      auditGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  if (!(await verifyCanonicalOwnerEntitlementBackfill(env, db, roomCode))) {
    return json({ error: 'PRO_GRANT_OWNER_BACKFILL_REQUIRED' }, 503);
  }

  let room;
  try {
    room = await readAdminProRoom(db, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'room_not_found',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  }
  if (room.roomGeneration !== body.roomGeneration) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'generation_mismatch',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (room.status === 'decommissioning' || room.status === 'decommissioned') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'permanently_decommissioned',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }
  if (
    ((room.status === 'registered' && room.activationState !== 'active') ||
      room.status === 'suspended') &&
    (await reconcileAdminProRoomStatus(env, db, room).catch(() => null))
  ) {
    room = (await readAdminProRoom(db, roomCode).catch(() => null)) || room;
  }
  const transferIssuable =
    room.activationState === 'active' &&
    (room.status === 'registered' ||
      (room.status === 'suspended' &&
        room.suspensionReason !== null &&
        ['owner_account_deleted', 'ownership_transfer_pending'].includes(room.suspensionReason)));
  if (!transferIssuable) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      room.status === 'suspended' && room.suspensionReason === 'operator_suspended'
        ? 'operator_suspended'
        : 'room_not_active',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json(
      {
        error: 'PRO_ROOM_OWNER_TRANSFER_UNAVAILABLE',
      },
      409,
    );
  }
  let target;
  try {
    target = await resolveActiveOwnerTransferTarget(env, body.targetAccount);
  } catch {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'target_store_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'ACCOUNT_STORE_UNAVAILABLE' }, 503);
  }
  if (!target) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'target_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'OWNER_TRANSFER_TARGET_UNAVAILABLE' }, 409);
  }

  // The Admin-D1 entitlement ledger is the sole one-current-PRO policy
  // authority. Auth-D1 room links are conservative account-deletion cleanup
  // edges and include ordinary signed-in guests, so they must never be used
  // as evidence that the account owns a PRO room.
  let targetGrantAuthorized;
  try {
    targetGrantAuthorized = await canAccountReceiveProRoomEntitlement(env, {
      accountId: target.accountId,
    });
  } catch {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'registry_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!targetGrantAuthorized) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'target_pro_room_limit_reached',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'ACCOUNT_PRO_ROOM_LIMIT_REACHED' }, 409);
  }

  const issued = await callProRoomAdminObject(
    env,
    roomCode,
    room.roomGeneration,
    '/internal/admin/owner-transfer-claim',
    'POST',
    { targetAccountId: target.accountId },
  );
  if (!issued.response?.ok) {
    await reconcileAdminProRoomStatus(env, db, room).catch(() => {});
    const reconciliationRequired =
      issued.response?.status === 409 &&
      isJsonObject(issued.payload) &&
      issued.payload.error === 'OWNER_TRANSFER_RECONCILIATION_REQUIRED';
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      reconciliationRequired
        ? 'reconcile_required'
        : issued.response
          ? 'service_rejected'
          : 'service_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    if (reconciliationRequired) {
      return json({ error: 'PRO_ROOM_OWNER_TRANSFER_RECONCILIATION_REQUIRED' }, 409);
    }
    return proRoomObjectError(issued);
  }
  if (
    !isValidAdminOwnerTransferLink(issued.payload, roomCode, room.roomGeneration, target.accountId)
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'invalid_service_response',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }

  let currentRoom;
  try {
    currentRoom = await readAdminProRoom(db, roomCode);
  } catch {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'registry_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  let currentTarget;
  try {
    currentTarget = await readActiveOwnerTransferTarget(env, target.accountId);
  } catch {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'target_store_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'ACCOUNT_STORE_UNAVAILABLE' }, 503);
  }
  if (
    !currentRoom ||
    currentRoom.roomGeneration !== room.roomGeneration ||
    currentRoom.activationState !== 'active' ||
    !(
      currentRoom.status === 'registered' ||
      (currentRoom.status === 'suspended' &&
        currentRoom.suspensionReason !== null &&
        ['owner_account_deleted', 'ownership_transfer_pending'].includes(
          currentRoom.suspensionReason,
        ))
    ) ||
    !currentTarget
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'state_changed',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_OWNER_TRANSFER_UNAVAILABLE' }, 409);
  }

  try {
    if (
      !(await recordOwnerTransferIssuance(db, {
        roomCode,
        roomGeneration: room.roomGeneration,
        claimGeneration: issued.payload.claimGeneration,
        targetAccountId: target.accountId,
        expiresAtMs: issued.payload.expiresAt,
      }))
    ) {
      const auditError = await writeAdminProRoomAuditOrFail(
        db,
        request,
        env,
        'owner_transfer_claim.issue',
        'issuance_ledger_conflict',
        roomCode,
        room.roomGeneration,
      );
      if (auditError) return auditError;
      return json({ error: 'PRO_ROOM_TRANSFER_RECONCILIATION_REQUIRED' }, 503);
    }
  } catch {
    // The URL remains only in this function's memory and is deliberately not
    // exposed when its non-secret expiry ledger cannot be confirmed.
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'owner_transfer_claim.issue',
      'issuance_ledger_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }

  const auditError = await writeAdminProRoomAuditOrFail(
    db,
    request,
    env,
    'owner_transfer_claim.issue',
    'issued',
    roomCode,
    room.roomGeneration,
  );
  // The URL is a one-time bearer credential. Never expose it unless the
  // operator action was durably audited; the next issue rotates the claim.
  if (auditError) return auditError;
  return json({
    roomCode,
    roomGeneration: room.roomGeneration,
    targetAccountId: target.accountId,
    targetNickname: target.nickname,
    claimGeneration: issued.payload.claimGeneration,
    transferUrl: issued.payload.transferUrl,
    expiresAt: issued.payload.expiresAt,
  });
}

function legacyOwnerDetachRetainedOwnerMatches(
  payload: unknown,
  retainedRoom: AdminProRoomRecord,
  ownerAccountId: string,
) {
  if (!isProRoomAdminStatusPayload(payload, retainedRoom.roomCode, retainedRoom.roomGeneration)) {
    return false;
  }
  return (
    payload.provisioned === true &&
    payload.status === 'active' &&
    payload.suspensionReason == null &&
    payload.ownerAccountLinked === true &&
    payload.ownerAccountId === ownerAccountId &&
    typeof payload.ownerAuthorityEpoch === 'number' &&
    Number.isSafeInteger(payload.ownerAuthorityEpoch) &&
    payload.ownerAuthorityEpoch >= 0 &&
    payload.ownerAuthorityRemoval === null &&
    payload.ownerTransferReconciliation === null
  );
}

async function inspectLegacyOwnerDetachIntentRetainedState(
  db: D1Database,
  env: AppEnv,
  intent: LegacyOwnerDetachIntent,
  previousOwnerAccountId: string,
) {
  let retainedRoom;
  try {
    retainedRoom = await readAdminProRoom(db, intent.retainedRoomCode);
  } catch {
    return 'unavailable';
  }
  if (
    !retainedRoom ||
    retainedRoom.roomGeneration !== intent.retainedRoomGeneration ||
    retainedRoom.activationState !== 'active' ||
    retainedRoom.status !== 'registered'
  ) {
    return 'stale';
  }
  const retainedStatus = await callProRoomAdminObject(
    env,
    retainedRoom.roomCode,
    retainedRoom.roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  if (
    retainedStatus.response?.ok !== true ||
    !proRoomAdminResponseIdentityMatches(
      retainedStatus.payload,
      retainedRoom.roomCode,
      retainedRoom.roomGeneration,
    )
  ) {
    return 'unavailable';
  }
  return legacyOwnerDetachRetainedOwnerMatches(
    retainedStatus.payload,
    retainedRoom,
    previousOwnerAccountId,
  )
    ? 'current'
    : 'stale';
}

async function handleAdminProRoomLegacyOwnerDetach(
  request: Request,
  env: AppEnv,
  pathname: string,
) {
  const route = pathname.match(ADMIN_PRO_ROOM_LEGACY_OWNER_DETACH_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || !getProRoomAdminNamespace(env)) {
    return json({ error: 'PRO_ROOM_ADMIN_NOT_CONFIGURED' }, 503);
  }

  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  if (!isJsonObject(parsedBody.value)) return json({ error: 'INVALID_REQUEST' }, 400);
  const body = parsedBody.value;
  const keys = Object.keys(body);
  if (
    keys.length !== 3 ||
    !keys.includes('roomGeneration') ||
    !keys.includes('retainRoomCode') ||
    !keys.includes('confirmRoomCode') ||
    !isProRoomGeneration(body.roomGeneration) ||
    typeof body.retainRoomCode !== 'string' ||
    !ADMIN_PRO_ROOM_CODE_RE.test(body.retainRoomCode) ||
    body.retainRoomCode === roomCode ||
    body.confirmRoomCode !== roomCode
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  let room;
  let retainedRoom;
  try {
    [room, retainedRoom] = await Promise.all([
      readAdminProRoom(db, roomCode),
      readAdminProRoom(db, body.retainRoomCode),
    ]);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  if (room.roomGeneration !== body.roomGeneration) {
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (room.activationState !== 'active' || !['registered', 'suspended'].includes(room.status)) {
    return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_UNAVAILABLE' }, 409);
  }

  const targetStatus = await callProRoomAdminObject(
    env,
    roomCode,
    room.roomGeneration,
    '/internal/admin/status',
    'GET',
  );
  const target = targetStatus.payload;
  if (
    targetStatus.response?.ok !== true ||
    !isProRoomAdminStatusPayload(target, roomCode, room.roomGeneration) ||
    target.provisioned !== true
  ) {
    return json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502);
  }

  const targetRemoval = normalizeOwnerAuthorityRemoval(target.ownerAuthorityRemoval);
  const targetOwnerAuthorityEpoch =
    typeof target.ownerAuthorityEpoch === 'number' &&
    Number.isSafeInteger(target.ownerAuthorityEpoch) &&
    target.ownerAuthorityEpoch >= 0
      ? target.ownerAuthorityEpoch
      : null;
  const firstDetach =
    (target.status === 'active' ||
      (target.status === 'suspended' && target.suspensionReason === 'operator_suspended')) &&
    target.ownerAccountLinked === true &&
    typeof target.ownerAccountId === 'string' &&
    ACCOUNT_ID_RE.test(target.ownerAccountId) &&
    targetOwnerAuthorityEpoch !== null &&
    target.ownerAuthorityRemoval === null &&
    target.ownerTransferReconciliation === null;
  const detachedReplay =
    target.status === 'suspended' &&
    target.suspensionReason === 'ownership_transfer_pending' &&
    target.ownerAccountLinked === false &&
    target.ownerAccountId === null &&
    targetRemoval !== null &&
    target.ownerAuthorityEpoch === targetRemoval.ownerAuthorityEpoch &&
    target.ownerTransferReconciliation === null;
  if (!firstDetach && !detachedReplay) {
    return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_UNAVAILABLE' }, 409);
  }

  let previousOwnerAccountId: string;
  let expectedOwnerAuthorityEpoch: number;
  if (
    firstDetach &&
    typeof target.ownerAccountId === 'string' &&
    targetOwnerAuthorityEpoch !== null
  ) {
    previousOwnerAccountId = target.ownerAccountId;
    expectedOwnerAuthorityEpoch = targetOwnerAuthorityEpoch;
  } else if (detachedReplay && targetRemoval) {
    previousOwnerAccountId = targetRemoval.accountId;
    expectedOwnerAuthorityEpoch = targetRemoval.ownerAuthorityEpoch - 1;
  } else {
    return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_UNAVAILABLE' }, 409);
  }
  let detachIntent;
  try {
    detachIntent = await readLegacyOwnerDetachIntent(
      db,
      roomCode,
      room.roomGeneration,
      expectedOwnerAuthorityEpoch,
    );
  } catch {
    return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
  }
  if (detachedReplay && detachIntent && detachIntent.retainedRoomCode !== body.retainRoomCode) {
    return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH' }, 409);
  }
  // An intent proves the retained-owner precondition only after the target DO
  // has actually crossed into detachedReplay. If the detach call failed before
  // applying, target remains firstDetach and the retained owner may have moved;
  // revalidate before removing what could now be the account's last owner.
  const shouldBootstrapIntent = detachedReplay && !detachIntent;
  let shouldSupersedeIntent = false;
  if (firstDetach || shouldBootstrapIntent) {
    if (!retainedRoom) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
    if (retainedRoom.activationState !== 'active' || retainedRoom.status !== 'registered') {
      return json({ error: 'PRO_ROOM_LEGACY_DUPLICATE_OWNER_NOT_CONFIRMED' }, 409);
    }
    const retainedStatus = await callProRoomAdminObject(
      env,
      retainedRoom.roomCode,
      retainedRoom.roomGeneration,
      '/internal/admin/status',
      'GET',
    );
    const retained = retainedStatus.payload;
    if (
      retainedStatus.response?.ok !== true ||
      !legacyOwnerDetachRetainedOwnerMatches(retained, retainedRoom, previousOwnerAccountId)
    ) {
      return json({ error: 'PRO_ROOM_LEGACY_DUPLICATE_OWNER_NOT_CONFIRMED' }, 409);
    }
    shouldSupersedeIntent =
      firstDetach &&
      !!detachIntent &&
      (detachIntent.retainedRoomCode !== retainedRoom.roomCode ||
        detachIntent.retainedRoomGeneration !== retainedRoom.roomGeneration);
    if (shouldSupersedeIntent) {
      if (!detachIntent) {
        return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH' }, 409);
      }
      const previousIntentState = await inspectLegacyOwnerDetachIntentRetainedState(
        db,
        env,
        detachIntent,
        previousOwnerAccountId,
      );
      if (previousIntentState === 'unavailable') {
        return json({ error: 'PRO_ROOM_ADMIN_UNAVAILABLE' }, 502);
      }
      if (previousIntentState !== 'stale') {
        return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH' }, 409);
      }
    }
  }

  const entitlementInput = {
    accountId: previousOwnerAccountId,
    roomCode,
    roomGeneration: room.roomGeneration,
    nowMs: Date.now(),
  };
  if (!(await canOrphanProRoomOwnerEntitlement(env, entitlementInput))) {
    return detachedReplay
      ? json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503)
      : json({ error: 'PRO_ROOM_OWNER_ENTITLEMENT_CONFLICT' }, 409);
  }

  if (shouldBootstrapIntent) {
    if (!retainedRoom || !targetRemoval) {
      return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
    }
    // Upgrade-only liveness repair: an older release could cross the target DO
    // authority boundary before it durably wrote an epoch-scoped intent. The
    // target is already ownerless, so bootstrap cannot remove more authority;
    // nevertheless re-confirm the exact removal immediately before recording
    // the append-only recovery root.
    const targetRecheck = await callProRoomAdminObject(
      env,
      roomCode,
      room.roomGeneration,
      '/internal/admin/status',
      'GET',
    );
    const recheckedTarget = targetRecheck.payload;
    const recheckedRemoval = normalizeOwnerAuthorityRemoval(
      isJsonObject(recheckedTarget) ? recheckedTarget.ownerAuthorityRemoval : null,
    );
    const recheckedDetachedReplay =
      targetRecheck.response?.ok === true &&
      proRoomAdminResponseIdentityMatches(recheckedTarget, roomCode, room.roomGeneration) &&
      recheckedTarget.provisioned === true &&
      recheckedTarget.status === 'suspended' &&
      recheckedTarget.suspensionReason === 'ownership_transfer_pending' &&
      recheckedTarget.ownerAccountLinked === false &&
      recheckedTarget.ownerAccountId === null &&
      recheckedRemoval !== null &&
      recheckedTarget.ownerAuthorityEpoch === recheckedRemoval.ownerAuthorityEpoch &&
      recheckedRemoval.accountId === targetRemoval.accountId &&
      recheckedRemoval.removalId === targetRemoval.removalId &&
      recheckedRemoval.ownerAuthorityEpoch === targetRemoval.ownerAuthorityEpoch &&
      recheckedRemoval.fencedCoordinatorEpoch === targetRemoval.fencedCoordinatorEpoch &&
      recheckedTarget.ownerTransferReconciliation === null;
    if (!recheckedDetachedReplay) {
      return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
    }
    try {
      detachIntent = await bootstrapLegacyOwnerDetachIntent(
        db,
        request,
        env,
        roomCode,
        room.roomGeneration,
        retainedRoom.roomCode,
        retainedRoom.roomGeneration,
        expectedOwnerAuthorityEpoch,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    if (
      !detachIntent ||
      detachIntent.auditAction !== ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION ||
      detachIntent.retainedRoomCode !== retainedRoom.roomCode ||
      detachIntent.retainedRoomGeneration !== retainedRoom.roomGeneration
    ) {
      // A competing recovery root is authoritative. Existing normal epoch
      // intents are never converted or superseded from detachedReplay.
      return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH' }, 409);
    }
  } else if (!detachIntent) {
    if (!retainedRoom) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
    try {
      detachIntent = await ensureLegacyOwnerDetachIntent(
        db,
        request,
        env,
        roomCode,
        room.roomGeneration,
        retainedRoom.roomCode,
        retainedRoom.roomGeneration,
        expectedOwnerAuthorityEpoch,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    if (
      !detachIntent ||
      detachIntent.retainedRoomCode !== retainedRoom.roomCode ||
      detachIntent.retainedRoomGeneration !== retainedRoom.roomGeneration
    ) {
      return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH' }, 409);
    }
  } else if (shouldSupersedeIntent) {
    if (!retainedRoom) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
    // Re-read the target immediately before the durable transition. A target
    // already observed in detachedReplay may use only its existing exact
    // intent; it must never acquire a post-detach supersede transition.
    const targetRecheck = await callProRoomAdminObject(
      env,
      roomCode,
      room.roomGeneration,
      '/internal/admin/status',
      'GET',
    );
    const recheckedTarget = targetRecheck.payload;
    const recheckedFirstDetach =
      targetRecheck.response?.ok === true &&
      proRoomAdminResponseIdentityMatches(recheckedTarget, roomCode, room.roomGeneration) &&
      recheckedTarget.provisioned === true &&
      (recheckedTarget.status === 'active' ||
        (recheckedTarget.status === 'suspended' &&
          recheckedTarget.suspensionReason === 'operator_suspended')) &&
      recheckedTarget.ownerAccountLinked === true &&
      recheckedTarget.ownerAccountId === previousOwnerAccountId &&
      recheckedTarget.ownerAuthorityEpoch === expectedOwnerAuthorityEpoch &&
      recheckedTarget.ownerAuthorityRemoval === null &&
      recheckedTarget.ownerTransferReconciliation === null;
    if (!recheckedFirstDetach) {
      return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
    }
    try {
      detachIntent = await supersedeLegacyOwnerDetachIntent(
        db,
        request,
        env,
        roomCode,
        room.roomGeneration,
        detachIntent,
        retainedRoom.roomCode,
        retainedRoom.roomGeneration,
      );
    } catch {
      return json({ error: 'PRO_ROOM_AUDIT_UNAVAILABLE' }, 503);
    }
    if (
      !detachIntent ||
      detachIntent.retainedRoomCode !== retainedRoom.roomCode ||
      detachIntent.retainedRoomGeneration !== retainedRoom.roomGeneration
    ) {
      // Another validated recovery won the audit-id CAS. The caller must retry
      // with that effective retained room; never append a competing branch.
      return json({ error: 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH' }, 409);
    }
  }

  const detached = await callProRoomAdminObject(
    env,
    roomCode,
    room.roomGeneration,
    '/internal/admin/owner-authority/detach',
    'POST',
    { accountId: previousOwnerAccountId, expectedOwnerAuthorityEpoch },
  );
  const result = detached.payload;
  if (!detached.response || detached.response.status >= 500) {
    return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
  }
  if (!detached.response.ok) return proRoomObjectError(detached);
  if (
    !proRoomAdminResponseIdentityMatches(result, roomCode, room.roomGeneration) ||
    result.ok !== true ||
    result.status !== 'suspended' ||
    result.suspensionReason !== 'ownership_transfer_pending' ||
    result.previousOwnerAccountId !== previousOwnerAccountId ||
    result.expectedOwnerAuthorityEpoch !== expectedOwnerAuthorityEpoch ||
    result.ownerAuthorityRemoved !== true ||
    typeof result.removalId !== 'string' ||
    !OWNER_AUTHORITY_REMOVAL_ID_RE.test(result.removalId) ||
    typeof result.removedOwnerAuthorityEpoch !== 'number' ||
    result.removedOwnerAuthorityEpoch !== expectedOwnerAuthorityEpoch + 1 ||
    result.ownerAuthorityEpoch !== result.removedOwnerAuthorityEpoch ||
    typeof result.fencedCoordinatorEpoch !== 'number' ||
    !Number.isSafeInteger(result.fencedCoordinatorEpoch) ||
    result.fencedCoordinatorEpoch < 1 ||
    typeof result.projectionAcked !== 'boolean' ||
    typeof result.changed !== 'boolean'
  ) {
    return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
  }

  const removal = {
    roomCode,
    roomGeneration: room.roomGeneration,
    removalId: result.removalId,
    removedOwnerAuthorityEpoch: result.removedOwnerAuthorityEpoch,
    fencedCoordinatorEpoch: result.fencedCoordinatorEpoch,
  };
  try {
    // This endpoint is legacy-named for account deletion, but its contract is
    // an exact removal-id/authority-epoch fence and is safe for this operator
    // authority removal as well.
    if (!(await fenceProRoomSignalingForOwnerAccountDeletion(removal, env))) {
      throw new Error('PRO signaling owner-authority fence unavailable');
    }
    const fenceDigest = await developerApiAuthorityFenceDigest(
      env,
      'legacy-owner-detach',
      `${roomCode}\u0000${room.roomGeneration}\u0000${previousOwnerAccountId}\u0000${result.removalId}\u0000${result.removedOwnerAuthorityEpoch}\u0000${result.fencedCoordinatorEpoch}`,
    );
    await revokeDeveloperApiKeysForAuthorityChange(env, roomCode, room.roomGeneration, {
      source: 'legacy-owner-detach',
      reason: 'ownership_transfer_pending',
      fenceDigest,
      expected: 'any',
    });
    if (!(await orphanProRoomOwnerEntitlement(env, entitlementInput))) {
      throw new Error('PRO owner entitlement orphaning unavailable');
    }
    if (
      !(await markAdminProRoomOperationalState(
        env,
        roomCode,
        room.roomGeneration,
        'suspended',
        'ownership_transfer_pending',
      ))
    ) {
      throw new Error('PRO room ownerless projection unavailable');
    }
    if (
      !(await retireAccountProRoomLinkForAccount(
        env,
        previousOwnerAccountId,
        roomCode,
        room.roomGeneration,
      ))
    ) {
      throw new Error('PRO account reverse edge retirement unavailable');
    }
  } catch {
    return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
  }

  try {
    await completeLegacyOwnerDetachAudit(
      db,
      request,
      env,
      roomCode,
      room.roomGeneration,
      detachIntent,
      result.changed ? 'changed' : 'reconciled',
    );
  } catch {
    // Do not open the target for a new owner until the completed projection is
    // durably audited. The epoch intent is retained without an age limit, so
    // an ack failure can always reconcile after the retained room moves.
    return json({ error: 'PRO_ROOM_OWNER_DETACH_AUDIT_PENDING' }, 503);
  }

  const acknowledged = await callProRoomAdminObject(
    env,
    roomCode,
    room.roomGeneration,
    '/internal/admin/owner-authority/detach/ack',
    'POST',
    {
      accountId: previousOwnerAccountId,
      expectedOwnerAuthorityEpoch,
      removalId: result.removalId,
      removedOwnerAuthorityEpoch: result.removedOwnerAuthorityEpoch,
      fencedCoordinatorEpoch: result.fencedCoordinatorEpoch,
    },
  );
  const ack = acknowledged.payload;
  if (
    acknowledged.response?.ok !== true ||
    !proRoomAdminResponseIdentityMatches(ack, roomCode, room.roomGeneration) ||
    ack.ok !== true ||
    ack.status !== 'suspended' ||
    ack.suspensionReason !== 'ownership_transfer_pending' ||
    ack.previousOwnerAccountId !== previousOwnerAccountId ||
    ack.expectedOwnerAuthorityEpoch !== expectedOwnerAuthorityEpoch ||
    ack.ownerAuthorityRemoved !== true ||
    ack.removalId !== result.removalId ||
    ack.removedOwnerAuthorityEpoch !== result.removedOwnerAuthorityEpoch ||
    ack.fencedCoordinatorEpoch !== result.fencedCoordinatorEpoch ||
    ack.projectionAcked !== true
  ) {
    return json({ error: 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED' }, 503);
  }

  return json({
    ok: true,
    roomCode,
    roomGeneration: room.roomGeneration,
    status: 'suspended',
    suspensionReason: 'ownership_transfer_pending',
    ownerAccountLinked: false,
    retainedRoomCode: detachIntent.retainedRoomCode,
    changed: result.changed,
  });
}

async function handleAdminProRoomState(request: Request, env: AppEnv, pathname: string) {
  const route = pathname.match(ADMIN_PRO_ROOM_STATE_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || !getProRoomAdminNamespace(env)) {
    return json({ error: 'PRO_ROOM_ADMIN_NOT_CONFIGURED' }, 503);
  }

  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  if (!isJsonObject(parsedBody.value)) return json({ error: 'INVALID_REQUEST' }, 400);
  const body = parsedBody.value;
  const keys = Object.keys(body);
  const targetStatus = body?.status;
  if (
    keys.length !== 2 ||
    !keys.includes('roomGeneration') ||
    !keys.includes('status') ||
    !isProRoomGeneration(body.roomGeneration) ||
    (targetStatus !== 'active' && targetStatus !== 'suspended')
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  let room;
  try {
    room = await readAdminProRoom(db, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      targetStatus === 'suspended' ? 'room.suspend' : 'room.resume',
      'room_not_found',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  }
  if (room.roomGeneration !== body.roomGeneration) {
    const action = targetStatus === 'suspended' ? 'room.suspend' : 'room.resume';
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      action,
      'generation_mismatch',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (room.status === 'decommissioning' || room.status === 'decommissioned') {
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }
  if (room.status === 'provisioning') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      targetStatus === 'suspended' ? 'room.suspend' : 'room.resume',
      'provisioning_incomplete',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_PROVISIONING_INCOMPLETE' }, 409);
  }
  if (
    targetStatus === 'active' &&
    room.status === 'suspended' &&
    room.suspensionReason !== 'operator_suspended'
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.resume',
      'ownership_recovery_required',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_OWNERSHIP_RECOVERY_REQUIRED' }, 409);
  }

  const action = targetStatus === 'suspended' ? 'room.suspend' : 'room.resume';
  const internalPath =
    targetStatus === 'suspended' ? '/internal/admin/suspend' : '/internal/admin/resume';
  const changed = await callProRoomAdminObject(env, roomCode, room.roomGeneration, internalPath);
  const payload = changed.payload;
  if (!changed.response?.ok) {
    await reconcileAdminProRoomStatus(env, db, room).catch(() => {});
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      action,
      changed.response ? 'service_rejected' : 'service_unavailable',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return proRoomObjectError(changed);
  }
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, room.roomGeneration) ||
    payload.ok !== true ||
    payload.status !== targetStatus ||
    (targetStatus === 'suspended' && payload.suspensionReason !== 'operator_suspended') ||
    (targetStatus === 'active' && payload.suspensionReason != null) ||
    typeof payload.changed !== 'boolean'
  ) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      action,
      'invalid_service_response',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }

  try {
    const updated = await markAdminProRoomOperationalState(
      env,
      roomCode,
      room.roomGeneration,
      targetStatus,
      targetStatus === 'suspended' ? 'operator_suspended' : null,
    );
    if (!updated) return json({ error: 'PRO_ROOM_STATE_CONFLICT' }, 409);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  const auditError = await writeAdminProRoomAuditOrFail(
    db,
    request,
    env,
    action,
    payload.changed ? 'changed' : 'already_applied',
    roomCode,
    room.roomGeneration,
  );
  if (auditError) return auditError;
  return json({
    ok: true,
    roomCode,
    roomGeneration: room.roomGeneration,
    status: targetStatus,
    suspensionReason: targetStatus === 'suspended' ? 'operator_suspended' : null,
    changed: payload.changed,
  });
}

async function handleAdminProRoomLabel(request: Request, env: AppEnv, pathname: string) {
  const route = pathname.match(ADMIN_PRO_ROOM_LABEL_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || typeof db.batch !== 'function') {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }

  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  const label = normalizeAdminProRoomLabel(isJsonObject(body) ? body.label : undefined);
  if (
    !isJsonObject(body) ||
    Object.keys(body).length !== 2 ||
    !Object.prototype.hasOwnProperty.call(body, 'roomGeneration') ||
    !Object.prototype.hasOwnProperty.call(body, 'label') ||
    !isProRoomGeneration(body.roomGeneration) ||
    !label
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  let room;
  try {
    room = await readAdminProRoom(db, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  if (room.roomGeneration !== body.roomGeneration) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.label.update',
      'generation_mismatch',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (room.status === 'decommissioning' || room.status === 'decommissioned') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.label.update',
      'room_closed',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }
  if (room.status === 'provisioning') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.label.update',
      'provisioning_incomplete',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_PROVISIONING_INCOMPLETE' }, 409);
  }
  if (room.label === label) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.label.update',
      'already_applied',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
    return json({
      ok: true,
      roomCode,
      roomGeneration: room.roomGeneration,
      label,
      changed: false,
    });
  }

  const nowMs = Date.now();
  let actorId;
  try {
    actorId = await adminProRoomAuditActor(request, env);
    const audit = db
      .prepare(
        `INSERT INTO ${ADMIN_PRO_ROOM_AUDIT_TABLE}
          (actor_id, action, result, room_code, room_generation, created_at)
         VALUES (?1, 'room.label.update', 'authorized', ?2, ?3, ?4)`,
      )
      .bind(actorId, roomCode, room.roomGeneration, nowMs);
    const mutation = db
      .prepare(
        `UPDATE ${ADMIN_PRO_ROOM_REGISTRY_TABLE}
         SET label = ?4, updated_at = ?5
         WHERE room_code = ?1
           AND room_generation = ?2
           AND label = ?3
           AND status IN ('registered', 'suspended')`,
      )
      .bind(roomCode, room.roomGeneration, room.label, label, nowMs);
    const results = await db.batch([audit, mutation]);
    if (!Array.isArray(results) || !d1MutationChanged(results[0])) {
      throw new Error('PRO room label audit was not confirmed');
    }
    if (d1MutationChanged(results[1])) {
      return json({
        ok: true,
        roomCode,
        roomGeneration: room.roomGeneration,
        label,
        changed: true,
      });
    }
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }

  let current;
  try {
    current = await readAdminProRoom(db, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!current) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  if (current.roomGeneration !== room.roomGeneration) {
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }
  if (current.status === 'decommissioning' || current.status === 'decommissioned') {
    return json({ error: 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED' }, 410);
  }
  if (current.status === 'provisioning') {
    return json({ error: 'PRO_ROOM_PROVISIONING_INCOMPLETE' }, 409);
  }
  if (current.label === label) {
    return json({
      ok: true,
      roomCode,
      roomGeneration: current.roomGeneration,
      label,
      changed: false,
    });
  }
  return json({ error: 'PRO_ROOM_LABEL_CONFLICT' }, 409);
}

async function handleAdminProRoomDelete(request: Request, env: AppEnv, pathname: string) {
  const route = pathname.match(ADMIN_PRO_ROOM_DELETE_PATH_RE);
  if (!route) return json({ error: 'NOT_FOUND' }, 404);
  const methodError = adminApiMethodAllowed(request, ['DELETE']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const db = getAdminDb(env);
  if (!db?.prepare || !getProRoomAdminNamespace(env)) {
    return json({ error: 'PRO_ROOM_DECOMMISSION_NOT_CONFIGURED' }, 503);
  }

  const roomCode = route[1];
  if (!roomCode) return json({ error: 'NOT_FOUND' }, 404);
  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  if (
    !isJsonObject(body) ||
    Object.keys(body).length !== 3 ||
    body.confirmRoomCode !== roomCode ||
    !isProRoomGeneration(body.roomGeneration) ||
    typeof body.requestId !== 'string' ||
    !ADMIN_DEVELOPER_API_REQUEST_ID_RE.test(body.requestId)
  ) {
    return json({ error: 'PRO_ROOM_DELETE_CONFIRMATION_MISMATCH' }, 400);
  }

  let room;
  try {
    room = await readAdminProRoom(db, roomCode);
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  if (!room) return json({ error: 'PRO_ROOM_NOT_FOUND' }, 404);
  if (room.roomGeneration !== body.roomGeneration) {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.delete',
      'generation_mismatch',
      roomCode,
      body.roomGeneration,
    );
    if (auditError) return auditError;
    return json({ error: 'PRO_ROOM_GENERATION_MISMATCH' }, 409);
  }

  if (room.status !== 'decommissioning' && room.status !== 'decommissioned') {
    const auditError = await writeAdminProRoomAuditOrFail(
      db,
      request,
      env,
      'room.delete',
      'authorized',
      roomCode,
      room.roomGeneration,
    );
    if (auditError) return auditError;
  }
  const decommissioned = await callProRoomAdminObject(
    env,
    roomCode,
    room.roomGeneration,
    '/internal/admin/decommission',
    'POST',
    { roomCode, roomGeneration: room.roomGeneration, requestId: body.requestId },
  );
  const payload = decommissioned.payload;
  if (!decommissioned.response?.ok) return proRoomObjectError(decommissioned);
  if (
    !proRoomAdminResponseIdentityMatches(payload, roomCode, room.roomGeneration) ||
    payload.ok !== true ||
    typeof payload.status !== 'string' ||
    !['decommissioning', 'decommissioned'].includes(payload.status)
  ) {
    return json({ error: 'PRO_ROOM_ADMIN_INVALID_RESPONSE' }, 502);
  }

  try {
    if (payload.status === 'decommissioned') {
      await markAdminProRoomDecommissioned(db, roomCode, room.roomGeneration, body.requestId);
      if (
        !(await revokeProRoomEntitlement(env, {
          roomCode,
          roomGeneration: room.roomGeneration,
        }))
      ) {
        throw new Error('PRO_ROOM_ENTITLEMENT_RECONCILIATION_REQUIRED');
      }
      // A completed incarnation has no persistent account authority left to
      // revoke. Retire only this exact generation's reverse edges so terminal
      // history cannot consume account deletion capacity forever. A later room
      // reusing the public code remains isolated in its own generation rows.
      await retireAccountProRoomLinks(env, roomCode, room.roomGeneration);
    } else {
      // The room Durable Object owns the retry alarm. Move the display index
      // only after that durable saga exists; otherwise a lost cross-script
      // call could leave an inert D1 fence with no worker scheduled to purge.
      await markAdminProRoomDecommissioning(db, roomCode, room.roomGeneration);
    }
  } catch {
    return json({ error: 'PRO_ROOM_REGISTRY_UNAVAILABLE' }, 503);
  }
  return json(
    {
      ok: true,
      roomCode,
      roomGeneration: room.roomGeneration,
      status: payload.status,
      purgeAfterMs: Number.isSafeInteger(payload.purgeAfterMs) ? payload.purgeAfterMs : null,
      completedAtMs: Number.isSafeInteger(payload.completedAtMs) ? payload.completedAtMs : null,
    },
    payload.status === 'decommissioned' ? 200 : 202,
  );
}

function emptyAdminCounters(): Record<string, number> {
  return Object.fromEntries(ADMIN_METRIC_EVENTS.map((event) => [event.key, 0]));
}

function addMetricCount(target: Record<string, number>, event: string, count: number) {
  if (!Object.prototype.hasOwnProperty.call(target, event)) return;
  target[event] = (target[event] || 0) + count;
}

function buildAdminMetricBuckets(rows: Record<string, unknown>[], nowMs: number) {
  const last24 = emptyAdminCounters();
  const previous24 = emptyAdminCounters();
  const last7 = emptyAdminCounters();
  const hourStartMs = Math.floor(nowMs / 3600000) * 3600000;
  const dayStartMs = Math.floor(nowMs / 86400000) * 86400000;
  const hourly = [];
  const daily = [];
  const daily30 = [];

  for (let i = 23; i >= 0; i -= 1) {
    const startMs = hourStartMs - i * 3600000;
    hourly.push({
      start: new Date(startMs).toISOString(),
      events: emptyAdminCounters(),
    });
  }

  for (let i = 6; i >= 0; i -= 1) {
    const startMs = dayStartMs - i * 86400000;
    daily.push({
      start: new Date(startMs).toISOString(),
      events: emptyAdminCounters(),
    });
  }

  for (let i = 29; i >= 0; i -= 1) {
    const startMs = dayStartMs - i * 86400000;
    daily30.push({
      start: new Date(startMs).toISOString(),
      events: emptyAdminCounters(),
    });
  }

  const last24Start = nowMs - 24 * 3600000;
  const previous24Start = nowMs - 48 * 3600000;
  const last7Start = nowMs - 7 * 86400000;

  for (const row of rows) {
    const event = String(row.event || '');
    const count = Number(row.count || 0);
    const bucketMs = Number(row.bucket_minute || 0) * 60000;
    if (!event || !Number.isFinite(count) || !Number.isFinite(bucketMs)) continue;
    if (bucketMs >= last7Start && bucketMs <= nowMs) addMetricCount(last7, event, count);
    if (bucketMs >= last24Start && bucketMs <= nowMs) addMetricCount(last24, event, count);
    else if (bucketMs >= previous24Start && bucketMs < last24Start) {
      addMetricCount(previous24, event, count);
    }
  }

  for (const row of rows) {
    const event = String(row.event || '');
    const count = Number(row.count || 0);
    const bucketMs = Number(row.bucket_minute || 0) * 60000;
    if (!event || !Number.isFinite(count) || !Number.isFinite(bucketMs)) continue;

    for (const bucket of hourly) {
      const startMs = Date.parse(bucket.start);
      if (bucketMs >= startMs && bucketMs < startMs + 3600000) {
        addMetricCount(bucket.events, event, count);
        break;
      }
    }

    for (const bucket of daily) {
      const startMs = Date.parse(bucket.start);
      if (bucketMs >= startMs && bucketMs < startMs + 86400000) {
        addMetricCount(bucket.events, event, count);
        break;
      }
    }

    for (const bucket of daily30) {
      const startMs = Date.parse(bucket.start);
      if (bucketMs >= startMs && bucketMs < startMs + 86400000) {
        addMetricCount(bucket.events, event, count);
        break;
      }
    }
  }

  return { last24, previous24, last7, hourly, daily, daily30 };
}

/** The change in percent; null when there was nothing before to compare with. */
function metricDelta(current: number, previous: number) {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

async function cleanupExpiredAdminMetrics(env: AppEnv, nowMs: number = Date.now()) {
  const db = getAdminDb(env);
  if (!db?.prepare) return 'unconfigured';

  const cutoffMinute = Math.floor(nowMs / 60000) - ADMIN_METRICS_RETENTION_DAYS * MINUTES_PER_DAY;
  try {
    await db
      .prepare(`DELETE FROM ${ADMIN_METRICS_TABLE} WHERE bucket_minute < ?1`)
      .bind(cutoffMinute)
      .run();
    return 'cleaned';
  } catch (error) {
    // Retention is maintenance, not a prerequisite for serving the dashboard
    // or refreshing Soro. Keep the scheduled task best-effort and observable.
    console.warn('[AdminMetrics] retention cleanup failed:', logErrorClass(error));
    return 'failed';
  }
}

interface AdminLifetimeMetricPoint {
  start: string;
  roomsOpened: number;
  guestJoins: number;
}

interface AdminLifetimeMetrics {
  startedAt: string | null;
  totals: {
    roomsOpened: number;
    guestJoins: number;
  };
  points: AdminLifetimeMetricPoint[];
}

async function readAdminLifetimeMetrics(
  db: D1Database,
  nowMs: number,
): Promise<AdminLifetimeMetrics | null> {
  let result;
  try {
    result = await db
      .prepare(
        `SELECT 'total' AS row_kind, NULL AS day_epoch, event, count
           FROM ${LIFETIME_METRICS_TABLE}
          WHERE event IN ('room_opened', 'guest_joined')
          UNION ALL
         SELECT 'day' AS row_kind, day_epoch, event, count
           FROM ${LIFETIME_METRIC_DAYS_TABLE}
          WHERE event IN ('room_opened', 'guest_joined')
          ORDER BY row_kind DESC, day_epoch ASC, event ASC`,
      )
      .all<Record<string, unknown>>();
  } catch {
    // Analytics remains available during a forward migration retry. The UI
    // renders an explicit unavailable state instead of taking down the current
    // 24-hour/30-day dashboard.
    return null;
  }

  const totals = { room_opened: 0, guest_joined: 0 };
  const increments = new Map<number, { room_opened: number; guest_joined: number }>();
  const today = Math.floor(nowMs / 86_400_000);
  for (const row of result?.results || []) {
    const event = row?.event;
    const count = Number(row?.count);
    if (
      (event !== 'room_opened' && event !== 'guest_joined') ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      continue;
    }
    if (row.row_kind === 'total') {
      totals[event] = Math.max(totals[event], count);
      continue;
    }
    const dayEpoch = Number(row?.day_epoch);
    if (!Number.isSafeInteger(dayEpoch) || dayEpoch < 0 || dayEpoch > today) continue;
    const current = increments.get(dayEpoch) || { room_opened: 0, guest_joined: 0 };
    current[event] += count;
    increments.set(dayEpoch, current);
  }

  const days = [...increments.keys()].sort((left, right) => left - right);
  const retained = [...increments.values()].reduce(
    (sum, day) => ({
      room_opened: sum.room_opened + day.room_opened,
      guest_joined: sum.guest_joined + day.guest_joined,
    }),
    { room_opened: 0, guest_joined: 0 },
  );
  totals.room_opened = Math.max(totals.room_opened, retained.room_opened);
  totals.guest_joined = Math.max(totals.guest_joined, retained.guest_joined);
  let roomsOpened = totals.room_opened - retained.room_opened;
  let guestJoins = totals.guest_joined - retained.guest_joined;
  const firstDay = days[0] ?? today;
  const points: AdminLifetimeMetricPoint[] = [];
  for (let dayEpoch = firstDay; dayEpoch <= today; dayEpoch += 1) {
    const day = increments.get(dayEpoch) || { room_opened: 0, guest_joined: 0 };
    roomsOpened += day.room_opened;
    guestJoins += day.guest_joined;
    points.push({
      start: new Date(dayEpoch * 86_400_000).toISOString(),
      roomsOpened,
      guestJoins,
    });
  }
  return {
    // Without any counted day the only point is today, not a first event.
    startedAt: (days.length > 0 && points[0]?.start) || null,
    totals: {
      roomsOpened: totals.room_opened,
      guestJoins: totals.guest_joined,
    },
    points,
  };
}

async function readAdminAccountSummary(env: AppEnv, nowMs: number) {
  const db = env.MUSIXQUARE_AUTH_DB;
  if (!db?.prepare) return null;
  const inactiveBeforeMs = nowMs - 30 * 86_400_000;
  try {
    const statement = db
      .prepare(
        `WITH account_activity AS (
           SELECT account.account_id,
                  account.profile_complete,
                  account.nickname,
                  MAX(account.updated_at, COALESCE(MAX(session.last_seen_at), 0)) AS last_active_at
             FROM mxqr_accounts AS account
             LEFT JOIN mxqr_account_sessions AS session
               ON session.account_id = account.account_id
            WHERE account.status = 'active'
            GROUP BY account.account_id, account.profile_complete,
                     account.nickname, account.updated_at
         )
         SELECT COUNT(*) AS total_accounts,
                COALESCE(SUM(CASE
                  WHEN profile_complete = 1 AND nickname IS NOT NULL THEN 1 ELSE 0
                END), 0) AS nickname_complete_accounts,
                COALESCE(SUM(CASE WHEN last_active_at <= ?1 THEN 1 ELSE 0 END), 0)
                  AS inactive_accounts
           FROM account_activity`,
      )
      .bind(inactiveBeforeMs);
    const row =
      typeof statement.first === 'function'
        ? await statement.first<Record<string, unknown>>()
        : (await statement.all<Record<string, unknown>>())?.results?.[0] || null;
    const totalAccounts = Number(row?.total_accounts);
    const nicknameCompleteAccounts = Number(row?.nickname_complete_accounts);
    const inactiveAccounts = Number(row?.inactive_accounts);
    if (
      ![totalAccounts, nicknameCompleteAccounts, inactiveAccounts].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      ) ||
      nicknameCompleteAccounts > totalAccounts ||
      inactiveAccounts > totalAccounts
    ) {
      return null;
    }
    return { totalAccounts, nicknameCompleteAccounts, inactiveAccounts, inactiveDays: 30 };
  } catch {
    return null;
  }
}

async function cleanupExpiredProRoomAdminAudit(env: AppEnv, nowMs: number = Date.now()) {
  const db = getAdminDb(env);
  if (!db?.prepare) return 'unconfigured';
  const cutoffMs = nowMs - ADMIN_PRO_ROOM_AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  try {
    // Epoch-scoped detach intents, upgrade bootstrap roots and their
    // append-only supersede chain are sparse durable saga records, not
    // ordinary audit history. Preserve them indefinitely even after a
    // completion row: an acknowledgement can fail after completion, and
    // repair must still resolve the exact effective retained-room proof.
    await db
      .prepare(
        `DELETE FROM ${ADMIN_PRO_ROOM_AUDIT_TABLE}
          WHERE created_at < ?1
            AND NOT (
              (action = ?2 AND result LIKE ?5)
              OR (action = ?3 AND result LIKE ?6)
              OR (action = ?4 AND result LIKE ?7)
            )`,
      )
      .bind(
        cutoffMs,
        ADMIN_LEGACY_OWNER_DETACH_INTENT_ACTION,
        ADMIN_LEGACY_OWNER_DETACH_INTENT_BOOTSTRAP_ACTION,
        ADMIN_LEGACY_OWNER_DETACH_INTENT_SUPERSEDE_ACTION,
        'authority:%:retained:%',
        'authority:%:upgrade-bootstrap:retained:%',
        'authority:%:supersede:%',
      )
      .run();
    return 'cleaned';
  } catch (error) {
    console.warn('[PRO Admin Audit] retention cleanup failed:', logErrorClass(error));
    return 'failed';
  }
}

export async function cleanupExpiredProRoomAdminAuditForTests(
  env: unknown,
  nowMs: number = Date.now(),
) {
  if (!isAppEnv(env)) throw new TypeError('App Worker environment unavailable');
  return cleanupExpiredProRoomAdminAudit(env, nowMs);
}

async function readAdminMetrics(env: AppEnv) {
  const db = getAdminDb(env);
  if (!db?.prepare) return { error: 'ADMIN_DB_NOT_CONFIGURED', status: 503 };

  const nowMs = Date.now();
  const nowMinute = Math.floor(nowMs / 60000);
  const sinceMinute = nowMinute - 30 * 24 * 60;
  let result;
  try {
    result = await db
      .prepare(
        `SELECT bucket_minute, event, count
         FROM ${ADMIN_METRICS_TABLE}
         WHERE bucket_minute >= ?1
         ORDER BY bucket_minute ASC`,
      )
      .bind(sinceMinute)
      .all();
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error || '');
    if (/no such table/i.test(message)) {
      return { error: 'ADMIN_METRICS_SCHEMA_MISSING', status: 503 };
    }
    return { error: 'ADMIN_METRICS_QUERY_FAILED', status: 500 };
  }

  const rows = Array.isArray(result?.results) ? result.results : [];
  const buckets = buildAdminMetricBuckets(rows, nowMs);
  const [accounts, lifetime] = await Promise.all([
    readAdminAccountSummary(env, nowMs),
    readAdminLifetimeMetrics(db, nowMs),
  ]);
  const roomCount = buckets.last24.room_opened || 0;
  const guestCount = buckets.last24.guest_joined || 0;
  const guestsPerRoom = roomCount ? Number((guestCount / roomCount).toFixed(2)) : 0;
  const previousGuestsPerRoom = buckets.previous24.room_opened
    ? Number(((buckets.previous24.guest_joined || 0) / buckets.previous24.room_opened).toFixed(2))
    : 0;
  const authFailures =
    (buckets.last24.guest_auth_failed || 0) + (buckets.last24.guest_auth_timeout || 0);
  const previousAuthFailures =
    (buckets.previous24.guest_auth_failed || 0) + (buckets.previous24.guest_auth_timeout || 0);

  return {
    generatedAt: new Date(nowMs).toISOString(),
    events: ADMIN_METRIC_EVENTS,
    cards: [
      {
        key: 'room_opened',
        label: 'Rooms opened',
        value: roomCount,
        previous: buckets.previous24.room_opened || 0,
        delta: metricDelta(roomCount, buckets.previous24.room_opened || 0),
      },
      {
        key: 'guest_joined',
        label: 'Guest joins',
        value: guestCount,
        previous: buckets.previous24.guest_joined || 0,
        delta: metricDelta(guestCount, buckets.previous24.guest_joined || 0),
      },
      {
        key: 'guest_per_room',
        label: 'Guests per room',
        value: guestsPerRoom,
        previous: previousGuestsPerRoom,
        delta: metricDelta(guestsPerRoom, previousGuestsPerRoom),
      },
      {
        key: 'auth_issues',
        label: 'Password issues',
        value: authFailures,
        previous: previousAuthFailures,
        delta: metricDelta(authFailures, previousAuthFailures),
      },
    ],
    accounts,
    lifetime,
    summary: buckets,
  };
}

async function handleAdminMetrics(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);
  const metrics = await readAdminMetrics(env);
  if (metrics.error) return json({ error: metrics.error }, metrics.status || 500);
  return json(metrics);
}

function buildAdminArticleRows(feeds: SoroFeeds, hiddenSlugs: Set<string>) {
  const bySlug = new Map();
  const addArticle = (article: SoroArticle, source: string) => {
    if (!article?.slug || !isValidSoroSlug(article.slug)) return;
    const existing = bySlug.get(article.slug);
    if (!existing || source === 'live') {
      bySlug.set(article.slug, {
        title: article.title || article.slug,
        slug: article.slug,
        pubDate: article.pubDate || '',
        description: article.description || '',
        image: article.image || '',
        href: soroArticlePath(article.slug),
        source: existing && existing.source !== source ? 'live+backup' : source,
        hidden: hiddenSlugs.has(article.slug),
      });
    }
  };

  for (const article of feeds.backup.articles) addArticle(article, 'backup');
  for (const article of feeds.live.articles) addArticle(article, 'live');

  return sortedSoroArticles([...bySlug.values()]);
}

async function handleAdminArticles(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);
  const [feeds, hiddenSlugs] = await Promise.all([loadSoroFeeds(env), readSoroHiddenSlugs(env)]);
  const articles = buildAdminArticleRows(feeds, hiddenSlugs);
  return json({
    generatedAt: new Date().toISOString(),
    source: feeds.source,
    backupStatus: feeds.backupStatus || 'unknown',
    hiddenCount: articles.filter((article) => article.hidden).length,
    articles,
  });
}

async function handleAdminArticleVisibility(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  if (!isJsonObject(body)) return json({ error: 'INVALID_SLUG' }, 400);
  const slug = String(body.slug || '').trim();
  if (!isValidSoroSlug(slug)) return json({ error: 'INVALID_SLUG' }, 400);

  const isHidden = body.hidden !== false;
  const status = await writeSoroArticleVisibility(env, slug, isHidden);
  if (status === 'unbound') return json({ error: 'SORO_BACKUP_NOT_CONFIGURED' }, 503);
  return json({
    ok: true,
    slug,
    hidden: isHidden,
  });
}

function getAdminConfigStore(env: AppEnv) {
  return env.MUSIXQUARE_ADMIN_CONFIG || env.SORO_RSS_BACKUP || null;
}

interface AnnouncementRecord extends JsonObject {
  id: string;
  message: string;
  enabled: boolean;
  expiresAt: string | null;
  updatedAt: string;
}

type AnnouncementHistoryAction = 'published' | 'disabled' | 'cleared';

interface AnnouncementHistoryEntry extends AnnouncementRecord {
  action: AnnouncementHistoryAction;
}

function normalizeAnnouncementRecord(value: unknown): AnnouncementRecord {
  const source = isJsonObject(value) ? value : {};
  const message = String(source.message || '')
    .trim()
    .slice(0, 280);
  const id = typeof source.id === 'string' && source.id.trim() ? source.id.trim() : '';
  const updatedAtMs =
    typeof source.updatedAt === 'string' || typeof source.updatedAt === 'number'
      ? new Date(source.updatedAt).getTime()
      : Number.NaN;
  const updatedAt = id && !Number.isNaN(updatedAtMs) ? new Date(updatedAtMs).toISOString() : '';
  const expiresAt =
    typeof source.expiresAt === 'string' && !Number.isNaN(new Date(source.expiresAt).getTime())
      ? new Date(source.expiresAt).toISOString()
      : null;
  return {
    id,
    message,
    enabled: Boolean(source.enabled) && Boolean(message),
    expiresAt,
    updatedAt,
  };
}

function getAnnouncementHistoryAction(announcement: AnnouncementRecord): AnnouncementHistoryAction {
  if (announcement.enabled && announcement.message) return 'published';
  if (announcement.message) return 'disabled';
  return 'cleared';
}

function normalizeAnnouncementHistoryEntry(value: unknown): AnnouncementHistoryEntry {
  const announcement = normalizeAnnouncementRecord(value);
  const source = isJsonObject(value) ? value : {};
  const action: AnnouncementHistoryAction =
    source.action === 'published' || source.action === 'disabled' || source.action === 'cleared'
      ? source.action
      : getAnnouncementHistoryAction(announcement);
  return {
    ...announcement,
    action,
  };
}

function canonicalAnnouncementWireRecordMatches(value: unknown, announcement: AnnouncementRecord) {
  return (
    isJsonObject(value) &&
    value.id === announcement.id &&
    value.message === announcement.message &&
    value.enabled === announcement.enabled &&
    value.expiresAt === announcement.expiresAt &&
    value.updatedAt === announcement.updatedAt
  );
}

async function readAdminAnnouncementHistory(env: AppEnv) {
  const store = getAdminConfigStore(env);
  if (!store) return { status: 'unbound', history: [] };
  const text = await store.get(ADMIN_ANNOUNCEMENT_HISTORY_KEY);
  if (!text) return { status: 'missing', history: [] };
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return { status: 'invalid', history: [] };
    return {
      status: 'ok',
      history: parsed
        .map(normalizeAnnouncementHistoryEntry)
        .slice(0, ADMIN_ANNOUNCEMENT_HISTORY_LIMIT),
    };
  } catch {
    return { status: 'invalid', history: [] };
  }
}

function isAnnouncementActive(announcement: AnnouncementRecord, now = Date.now()) {
  if (!announcement.enabled || !announcement.message) return false;
  if (!announcement.expiresAt) return true;
  return new Date(announcement.expiresAt).getTime() > now;
}

function isServiceMaintenanceAdminBypass(request: Request, url: URL) {
  const pathname = url.pathname;
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    (pathname === '/admin' ||
      pathname === '/admin/' ||
      pathname === '/admin.js' ||
      pathname === '/clearable-editors.js' ||
      pathname === '/admin.css' ||
      pathname === '/og-admin.png' ||
      pathname === '/og-maintenance.png' ||
      pathname === '/designsystem/assets/favicon.svg' ||
      pathname === '/designsystem/assets/logo-wordmark.svg' ||
      pathname === PUBLIC_FONT_SHEET_URLS.first ||
      pathname === PUBLIC_FONT_SHEET_URLS.stacks ||
      pathname === PUBLIC_FONT_SHEET_URLS.rest ||
      pathname === PUBLIC_HAN_ORDER_SCRIPT_URL ||
      pathname === '/hover-pointer.js' ||
      // The public status page shows maintenance itself, so the page and its
      // stable assets stay up (its hashed stylesheet never reaches the Worker).
      pathname === '/status' ||
      pathname === '/status/' ||
      pathname === '/status.html' ||
      pathname === '/status-page.js' ||
      pathname === '/legal-pages.css' ||
      pathname === '/analytics-bootstrap.js' ||
      pathname === '/og-status.png')
  ) {
    return true;
  }
  if (
    pathname === '/api/admin/login' ||
    pathname === '/api/admin/logout' ||
    pathname === '/api/admin/session' ||
    pathname === '/api/admin/service-status' ||
    pathname === '/api/admin/service-status/history' ||
    pathname === ADMIN_MAINTENANCE_PREVIEW_PATH ||
    // The App build floor stays readable and lowerable during maintenance.
    // The client read is not here: under maintenance it gets the JSON
    // maintenance answer, which the page treats as a failed read.
    pathname === APP_BUILD_FLOOR_PUBLIC_STATUS_PATH ||
    pathname === APP_BUILD_FLOOR_ADMIN_PATH ||
    pathname === APP_BUILD_FLOOR_OPS_PATH ||
    // The status API and the browser monitor's report record and show
    // maintenance; they read the state themselves, since a bypassed route gets
    // no background refresh. The status note stays editable. The monitor's
    // claim route is not here: during maintenance no check opens a room.
    pathname === STATUS_PUBLIC_PATH ||
    pathname === STATUS_REPORT_PATH ||
    pathname === ADMIN_STATUS_NOTE_PATH
  ) {
    return true;
  }
  return false;
}

async function handleAdminMaintenancePreview(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);
  return withSecurityHeaders(serviceMaintenancePreviewResponse(request));
}

function serviceStatusAdminPayload(state: ServiceMaintenanceState) {
  const timestamp = (value: unknown) => {
    if (typeof value === 'string' && !Number.isNaN(new Date(value).getTime())) {
      return new Date(value).toISOString();
    }
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
      return new Date(value).toISOString();
    }
    return null;
  };
  return {
    enabled: state.enabled === true,
    revision: Number.isSafeInteger(state.revision) && state.revision >= 0 ? state.revision : 0,
    updatedAt: timestamp(state.updatedAt),
    activatedAt: timestamp(state.activatedAt),
    settlesAt: timestamp(state.settlesAt),
  };
}

async function handleAdminServiceStatusHistory(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);
  const result = await readServiceMaintenanceHistory(env);
  if (result.status !== 'ok') {
    return json({ error: 'SERVICE_CONTROL_HISTORY_UNAVAILABLE' }, 503);
  }
  const response = json({
    generatedAt: new Date().toISOString(),
    history: result.history.map((entry) => ({
      enabled: entry.enabled,
      revision: entry.revision,
      updatedAt: new Date(entry.updatedAt).toISOString(),
    })),
    truncated: result.truncated,
  });
  return request.method === 'HEAD'
    ? new Response(null, { status: response.status, headers: response.headers })
    : response;
}

async function handleAdminServiceStatus(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD', 'POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  if (request.method === 'GET' || request.method === 'HEAD') {
    const state = await readServiceMaintenance(env, { fresh: true, context });
    if (state.controlUnavailable) {
      return json({ error: 'SERVICE_CONTROL_UNAVAILABLE' }, 503);
    }
    return json({
      generatedAt: new Date().toISOString(),
      serviceStatus: serviceStatusAdminPayload(state),
    });
  }

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  const keys = isJsonObject(body) ? Object.keys(body) : [];
  if (
    !isJsonObject(body) ||
    keys.length !== 3 ||
    !keys.includes('enabled') ||
    !keys.includes('expectedRevision') ||
    !keys.includes('requestId') ||
    typeof body.enabled !== 'boolean' ||
    typeof body.expectedRevision !== 'number' ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 0 ||
    typeof body.requestId !== 'string' ||
    !ADMIN_DEVELOPER_API_REQUEST_ID_RE.test(body.requestId)
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  const update = updateServiceMaintenance(env, {
    enabled: body.enabled,
    expectedRevision: body.expectedRevision,
    requestId: body.requestId,
  });
  // Closing the admin page cancels its request. The change still has to finish
  // and settle this isolate's view of the maintenance state.
  context?.waitUntil(update);
  const result = await update;
  if (result.status === 'unavailable') {
    return json({ error: 'SERVICE_CONTROL_UNAVAILABLE' }, 503);
  }
  if (result.status === 'conflict') {
    return json(
      {
        error: 'SERVICE_STATUS_CONFLICT',
        generatedAt: new Date().toISOString(),
        serviceStatus: serviceStatusAdminPayload(result.state),
      },
      409,
    );
  }
  return json({
    ok: true,
    generatedAt: new Date().toISOString(),
    serviceStatus: serviceStatusAdminPayload(result.state),
  });
}

async function readAdminAnnouncement(env: AppEnv) {
  const store = getAdminConfigStore(env);
  if (!store) return { status: 'unbound', announcement: normalizeAnnouncementRecord({}) };
  const text = await store.get(ADMIN_ANNOUNCEMENT_KEY);
  if (!text) return { status: 'missing', announcement: normalizeAnnouncementRecord({}) };
  try {
    return {
      status: 'ok',
      announcement: normalizeAnnouncementRecord(JSON.parse(text)),
    };
  } catch {
    return { status: 'invalid', announcement: normalizeAnnouncementRecord({}) };
  }
}

function normalizeAnnouncementControlState(payload: unknown) {
  const source = isJsonObject(payload) ? payload.announcementState : null;
  if (
    !isJsonObject(source) ||
    typeof source.revision !== 'number' ||
    !Number.isSafeInteger(source.revision) ||
    source.revision < 0 ||
    !Array.isArray(source.history) ||
    source.history.length > ADMIN_ANNOUNCEMENT_HISTORY_LIMIT
  ) {
    return null;
  }
  const rawHistory = source.history;
  const announcement = normalizeAnnouncementRecord(source.announcement);
  const history = rawHistory.map(normalizeAnnouncementHistoryEntry);
  if (!canonicalAnnouncementWireRecordMatches(source.announcement, announcement)) return null;
  const invalidHistory = history.some((entry, index) => {
    const candidate = rawHistory[index];
    return (
      !ADMIN_ANNOUNCEMENT_ID_RE.test(entry.id) ||
      !entry.updatedAt ||
      !canonicalAnnouncementWireRecordMatches(candidate, entry) ||
      !isJsonObject(candidate) ||
      candidate.action !== getAnnouncementHistoryAction(entry)
    );
  });
  if (invalidHistory) return null;
  if (source.revision === 0) {
    if (
      announcement.id ||
      announcement.message ||
      announcement.updatedAt ||
      !isJsonObject(source.announcement) ||
      source.announcement.expiresAt !== null ||
      history.length > 0
    ) {
      return null;
    }
  } else {
    const latest = history[0];
    if (
      !announcement.id ||
      !announcement.updatedAt ||
      !latest ||
      latest.id !== announcement.id ||
      latest.message !== announcement.message ||
      latest.enabled !== announcement.enabled ||
      latest.expiresAt !== announcement.expiresAt ||
      latest.updatedAt !== announcement.updatedAt ||
      latest.action !== getAnnouncementHistoryAction(announcement)
    ) {
      return null;
    }
  }
  return { revision: source.revision, announcement, history };
}

async function readLegacyAdminAnnouncementState(env: AppEnv) {
  const [{ status, announcement }, historyResult] = await Promise.all([
    readAdminAnnouncement(env),
    readAdminAnnouncementHistory(env),
  ]);
  return {
    status,
    revision: 0,
    announcement,
    history: historyResult.history,
  };
}

function legacyAnnouncementBaseHistory(state: {
  revision?: unknown;
  announcement: unknown;
  history: unknown;
}) {
  const validEntry = (entry: unknown): entry is JsonObject & { id: string; updatedAt: string } =>
    isJsonObject(entry) &&
    typeof entry.id === 'string' &&
    ADMIN_ANNOUNCEMENT_ID_RE.test(entry.id) &&
    typeof entry.updatedAt === 'string' &&
    !Number.isNaN(new Date(entry.updatedAt).getTime());
  const history = Array.isArray(state?.history)
    ? state.history.filter(validEntry).map((entry) =>
        normalizeAnnouncementHistoryEntry({
          action:
            entry.enabled && entry.message ? 'published' : entry.message ? 'disabled' : 'cleared',
          id: entry.id,
          message: typeof entry.message === 'string' ? entry.message : '',
          enabled: entry.enabled === true,
          expiresAt: typeof entry.expiresAt === 'string' ? entry.expiresAt : null,
          updatedAt: entry.updatedAt,
        }),
      )
    : [];
  const announcement = normalizeAnnouncementRecord(
    isJsonObject(state.announcement) ? state.announcement : {},
  );
  if (!validEntry(announcement)) return history;
  const currentEntry = normalizeAnnouncementHistoryEntry({
    ...announcement,
    action: getAnnouncementHistoryAction(announcement),
  });
  const seen = new Set<unknown>([currentEntry.id]);
  const withoutCurrent = history.filter((entry: { id: unknown }) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
  return [currentEntry, ...withoutCurrent].slice(0, ADMIN_ANNOUNCEMENT_HISTORY_LIMIT);
}

function adminAnnouncementPayload(state: {
  revision: unknown;
  announcement: unknown;
  history: unknown;
}) {
  const announcement = normalizeAnnouncementRecord(
    isJsonObject(state.announcement) ? state.announcement : {},
  );
  return {
    generatedAt: new Date().toISOString(),
    revision: state.revision,
    announcement,
    active: isAnnouncementActive({
      ...announcement,
      expiresAt: announcement.expiresAt ?? '',
    }),
    history: state.history,
  };
}

async function readCanonicalAdminAnnouncementState(
  env: AppEnv,
  {
    allowLegacyFallback = true,
    fresh = false,
    context,
  }: {
    allowLegacyFallback?: boolean;
    fresh?: boolean;
    context?: AppExecutionContext | undefined;
  } = {},
) {
  const controlled = await readAdminAnnouncementControl(env, { fresh, context });
  if (controlled.status === 'ok') {
    const state = normalizeAnnouncementControlState(controlled.payload);
    if (!state) return { status: 'unavailable', state: null };
    if (state.revision > 0) return { status: 'ok', state };
    const legacy = await readLegacyAdminAnnouncementState(env);
    if (legacy.status === 'invalid') return { status: 'unavailable', state: null };
    return legacy.status === 'unbound'
      ? { status: 'ok', state }
      : { status: 'legacy', state: legacy };
  }
  if (controlled.status !== 'unbound' || !allowLegacyFallback) {
    return { status: 'unavailable', state: null };
  }
  const legacy = await readLegacyAdminAnnouncementState(env);
  if (legacy.status === 'invalid') return { status: 'unavailable', state: null };
  return legacy.status === 'unbound'
    ? { status: 'unavailable', state: null }
    : { status: 'legacy', state: legacy };
}

/**
 * When the text now shown was posted. Every save has a new updatedAt, so a
 * changed expiry alone must not look like a new posting: the history (newest
 * first) is followed back while the same text stayed up.
 */
function announcementPostedAt(announcement: AnnouncementRecord, history: unknown): string {
  let posted = announcement;
  for (const value of Array.isArray(history) ? history : []) {
    const entry = normalizeAnnouncementRecord(value);
    // A live notice saved again with the same text keeps its id.
    if (entry.id === posted.id) {
      posted = entry;
      continue;
    }
    if (
      !entry.enabled ||
      entry.message !== announcement.message ||
      !entry.updatedAt ||
      (entry.expiresAt !== null && entry.expiresAt <= posted.updatedAt)
    ) {
      break;
    }
    posted = entry;
  }
  return posted.updatedAt;
}

function announcementPublicPayload(value: unknown, history: unknown) {
  const announcement = normalizeAnnouncementRecord(isJsonObject(value) ? value : {});
  if (
    !isAnnouncementActive({
      ...announcement,
      expiresAt: announcement.expiresAt ?? '',
    })
  ) {
    return { enabled: false };
  }
  return {
    enabled: true,
    id: announcement.id,
    message: announcement.message,
    postedAt: announcementPostedAt(announcement, history),
    expiresAt: announcement.expiresAt,
  };
}

async function handleAdminAnnouncement(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD', 'POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  if (request.method === 'GET' || request.method === 'HEAD') {
    const current = await readCanonicalAdminAnnouncementState(env, { fresh: true, context });
    if (!current.state) {
      return json(
        {
          error:
            current.status === 'unavailable'
              ? 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE'
              : 'ADMIN_CONFIG_NOT_CONFIGURED',
        },
        503,
      );
    }
    return json(adminAnnouncementPayload(current.state));
  }

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  if (!isJsonObject(parsedBody.value)) return json({ error: 'INVALID_REQUEST' }, 400);
  const body = parsedBody.value;
  const keys = Object.keys(body);
  // Every admin page since 8.3.20 sends its revision fence and replay key. The
  // three-field body of older tabs (message, enabled, expiresAt) is refused.
  if (
    keys.length !== 5 ||
    !keys.includes('message') ||
    !keys.includes('enabled') ||
    !keys.includes('expiresAt') ||
    !keys.includes('expectedRevision') ||
    !keys.includes('requestId') ||
    typeof body.message !== 'string' ||
    typeof body.enabled !== 'boolean' ||
    typeof body.expectedRevision !== 'number' ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 0 ||
    typeof body.requestId !== 'string' ||
    !ADMIN_DEVELOPER_API_REQUEST_ID_RE.test(body.requestId)
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  // Truncation can expose whitespace inside the original message; send the
  // DO's canonical value so that an exact retry replays.
  const message = String(body?.message || '')
    .trim()
    .slice(0, 280)
    .trim();
  const enabled = Boolean(body?.enabled) && Boolean(message);
  const canonicalExpiresAt = parseAnnouncementExpiry(body.expiresAt);
  if (canonicalExpiresAt === undefined) {
    return json({ error: 'INVALID_EXPIRES_AT' }, 400);
  }
  const current = await readCanonicalAdminAnnouncementState(env, {
    allowLegacyFallback: false,
    fresh: true,
    context,
  });
  if (!current.state) {
    return json({ error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' }, 503);
  }
  const update = updateAdminAnnouncementControl(env, {
    message,
    enabled,
    expiresAt: canonicalExpiresAt,
    expectedRevision: body.expectedRevision,
    requestId: body.requestId,
    baseHistory: current.status === 'legacy' ? legacyAnnouncementBaseHistory(current.state) : [],
  });
  // As in handleAdminServiceStatus: finish even when the admin page closes.
  context?.waitUntil(update);
  const updated = await update;
  const state = normalizeAnnouncementControlState(updated.payload);
  if (updated.status === 'conflict' && state) {
    return json(
      {
        error: 'ADMIN_ANNOUNCEMENT_CONFLICT',
        ...adminAnnouncementPayload(state),
      },
      409,
    );
  }
  const rejection = announcementControlRejection(updated);
  if (rejection) return rejection;
  if (updated.status !== 'ok' || !state) {
    return json({ error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' }, 503);
  }
  return json({ ok: true, ...adminAnnouncementPayload(state) });
}

// Refusals of the announcement wire contract an admin editor shows as they are.
const ANNOUNCEMENT_CONTROL_REJECTED_STATUS: Readonly<Record<string, number>> = Object.freeze({
  EXPIRES_AT_IN_PAST: 400,
  INVALID_REQUEST: 400,
  INVALID_JSON: 400,
  REQUEST_TOO_LARGE: 413,
  JSON_REQUIRED: 415,
});

function announcementControlRejection(updated: AdminAnnouncementControlResult): Response | null {
  if (updated.status !== 'rejected') return null;
  const error = String(isJsonObject(updated.payload) ? updated.payload.error || '' : '');
  return Object.hasOwn(ANNOUNCEMENT_CONTROL_REJECTED_STATUS, error)
    ? json({ error }, ANNOUNCEMENT_CONTROL_REJECTED_STATUS[error])
    : null;
}

async function handlePublicAnnouncement(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  const current = await readCanonicalAdminAnnouncementState(env, { context });
  if (!current.state) {
    return json({ error: 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE' }, 503);
  }
  return json(
    {
      ...announcementPublicPayload(current.state.announcement, current.state.history),
      // Separate isolates can retain older snapshots for the cache TTL. The
      // public counter lets clients reject a stale withdrawal or replacement.
      revision: current.state.revision,
    },
    200,
    { 'Cache-Control': 'public, max-age=30' },
  );
}

// ── Status page note (musixquare.com/status) ────────────────────────────────
// A third named service-control object with the in-room announcement's wire
// contract (revision fence, request-id replay, history), addressed only by its
// own name, so neither text can ever show in place of the other. The admin
// Maintenance view edits it, also during maintenance, and /api/status shows the
// active note. One plain-text line: cloudflare/status-note-text.ts.

async function readStatusNoteState(env: AppEnv) {
  const current = await readStatusNoteControl(env);
  return current.status === 'ok' ? normalizeAnnouncementControlState(current.payload) : null;
}

function adminStatusNotePayload(
  state: NonNullable<ReturnType<typeof normalizeAnnouncementControlState>>,
) {
  return {
    generatedAt: new Date().toISOString(),
    revision: state.revision,
    note: state.announcement,
    active: isAnnouncementActive(state.announcement),
    history: state.history,
  };
}

async function handleAdminStatusNote(request: Request, env: AppEnv) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD', 'POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  if (request.method === 'GET' || request.method === 'HEAD') {
    const state = await readStatusNoteState(env);
    if (!state) return json({ error: 'STATUS_NOTE_CONTROL_UNAVAILABLE' }, 503);
    return withoutBodyForHead(request, json(adminStatusNotePayload(state)));
  }

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  if (!isJsonObject(parsedBody.value)) return json({ error: 'INVALID_REQUEST' }, 400);
  const body = parsedBody.value;
  const keys = Object.keys(body);
  // Publish and Remove send the same four fields; an empty message removes.
  if (
    keys.length !== 4 ||
    !keys.includes('message') ||
    !keys.includes('expiresAt') ||
    !keys.includes('expectedRevision') ||
    !keys.includes('requestId') ||
    typeof body.message !== 'string' ||
    typeof body.expectedRevision !== 'number' ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 0 ||
    typeof body.requestId !== 'string' ||
    !ADMIN_DEVELOPER_API_REQUEST_ID_RE.test(body.requestId)
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  // The canonical text is what the object stores, so an exact retry replays.
  const text = canonicalStatusNoteMessage(body.message);
  if (!text.ok) return json({ error: text.error }, 400);
  const canonicalExpiresAt = parseAnnouncementExpiry(body.expiresAt);
  if (canonicalExpiresAt === undefined) return json({ error: 'INVALID_EXPIRES_AT' }, 400);
  const enabled = text.message !== '';
  const updated = await updateStatusNoteControl(env, {
    message: text.message,
    enabled,
    expiresAt: enabled ? canonicalExpiresAt : null,
    expectedRevision: body.expectedRevision,
    requestId: body.requestId,
  });
  const state = normalizeAnnouncementControlState(updated.payload);
  if (updated.status === 'conflict' && state) {
    return json({ error: 'STATUS_NOTE_CONFLICT', ...adminStatusNotePayload(state) }, 409);
  }
  const rejection = announcementControlRejection(updated);
  if (rejection) return rejection;
  if (updated.status !== 'ok' || !state) {
    return json({ error: 'STATUS_NOTE_CONTROL_UNAVAILABLE' }, 503);
  }
  return json({ ok: true, ...adminStatusNotePayload(state) });
}

/**
 * The /api/status note: the active note, none, or a failed read. Nothing is
 * cached here; /api/status edge-caches the whole answer, for a short time only
 * after a failed read.
 */
async function readPublicStatusNote(env: AppEnv): Promise<StatusNoteRead> {
  const current = await readStatusNoteControl(env);
  const state = current.status === 'ok' ? normalizeAnnouncementControlState(current.payload) : null;
  if (!state) {
    return {
      status: 'unavailable',
      reason: current.failure ?? (current.status === 'ok' ? 'invalid' : current.status),
    };
  }
  const note = state.announcement;
  if (!isAnnouncementActive(note)) return { status: 'ok', note: null };
  // A live note saved again with the same text keeps its id, so it was posted
  // at the oldest save with that id. The history is newest first.
  const firstSave = state.history.filter((entry) => entry.id === note.id).at(-1);
  return {
    status: 'ok',
    note: {
      id: note.id,
      message: note.message,
      postedAt: firstSave?.updatedAt ?? note.updatedAt,
      expiresAt: note.expiresAt,
    },
  };
}

// ── App build floor (forced update; resource record RO-50) ──────────────────
// The global service-control object owns the stored floor, its journal and the
// live-App report. This Worker is its only writer: the minute cron reports the
// build its own assets serve, the admin view lowers, and GitHub Actions sets
// through the ops route. The gates (Signaling, PRO) and the client read below
// only read it.

const servedAppBuildByAssets = new WeakMap<object, number>();
const servedAppBuildReads = new WeakMap<object, Promise<number | null>>();

async function fetchServedAppBuild(assets: AppAssetFetcher): Promise<number | null> {
  try {
    const response = await assets.fetch(
      new Request(`https://musixquare.com${APP_SERVICE_WORKER_ASSET_PATH}`, { method: 'GET' }),
    );
    if (!response.ok) {
      cancelResponseBody(response, 'APP_BUILD_UNREADABLE');
      return null;
    }
    const bytes = await readResponseBodyLimited(
      response,
      APP_SERVICE_WORKER_ASSET_MAX_BYTES,
      new AbortController().signal,
    );
    const matches = [
      ...new TextDecoder().decode(bytes).matchAll(APP_SERVICE_WORKER_CACHE_VERSION_RE),
    ];
    const build = matches.length === 1 ? parseAppBuild(matches[0]?.[1]) : null;
    return build !== null && build > 0 ? build : null;
  } catch {
    return null;
  }
}

/**
 * The App build this Worker version serves: the cache epoch of its own deployed
 * service worker, so no copy of the epoch lives here. An isolate runs one
 * Worker version, whose assets never change, so the first successful read is
 * kept per assets binding; an unreadable asset is read again next time.
 *
 * Callers share a read that is still running, but that read belongs to the
 * request that started it. Once that request has ended (a page drops its floor
 * read when it is hidden, and any client can disconnect), workerd never
 * settles the read in another request and rejects every request awaiting it
 * instead (handle_cross_request_promise_resolution). So the shared read is
 * awaited only here: on any rejection it is dropped if it is still the shared
 * one, and this request reads again. fetchServedAppBuild never rejects on its
 * own, so the only rejection is that one.
 */
async function readServedAppBuild(env: AppEnv): Promise<number | null> {
  const assets = env.ASSETS;
  if (!assets || typeof assets.fetch !== 'function') return null;
  const known = servedAppBuildByAssets.get(assets);
  if (known !== undefined) return known;
  const shared = servedAppBuildReads.get(assets);
  if (shared) {
    try {
      return await shared;
    } catch {
      if (servedAppBuildReads.get(assets) === shared) servedAppBuildReads.delete(assets);
      // A fixed event only: never the error text.
      console.warn('[App build floor] shared served build read rejected', {
        event: 'served_app_build_shared_read_rejected',
      });
      const recovered = servedAppBuildByAssets.get(assets);
      if (recovered !== undefined) return recovered;
    }
  }
  const pending = fetchServedAppBuild(assets).then((build) => {
    if (build !== null) servedAppBuildByAssets.set(assets, build);
    return build;
  });
  servedAppBuildReads.set(assets, pending);
  try {
    return await pending;
  } finally {
    if (servedAppBuildReads.get(assets) === pending) servedAppBuildReads.delete(assets);
  }
}

export async function readServedAppBuildForTests(env: unknown) {
  if (!isAppEnv(env)) throw new TypeError('App Worker environment unavailable');
  return readServedAppBuild(env);
}

/** The minute cron's live-App report. It never writes the stored floor. */
async function reportServedAppBuild(env: AppEnv): Promise<void> {
  const build = await readServedAppBuild(env);
  if (build === null) return;
  if (!(await reportLiveAppBuild(env, build))) {
    console.warn('[App build floor] live App build report failed');
  }
}

function appBuildFloorStatusPayload(floor: AppBuildFloorRead, liveAppBuild: number | null) {
  return {
    minAppBuild: floor.minAppBuild,
    effectiveMinAppBuild: floor.effectiveMinAppBuild,
    revision: floor.revision,
    updatedAt: floor.updatedAt,
    liveAppBuild,
    reportedLiveAppBuild: floor.liveAppBuild,
    reportedAt: floor.liveReportedAt,
    state: floor.state,
    generatedAt: Date.now(),
  };
}

function withoutBodyForHead(request: Request, response: Response) {
  return request.method === 'HEAD'
    ? new Response(null, { status: response.status, headers: response.headers })
    : response;
}

/** Public, uncached status for the floor script, the drift audit and the emergency guard. */
async function handleAppBuildFloorStatus(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD']);
  if (methodError) return methodError;
  const [floor, liveAppBuild] = await Promise.all([
    readAppBuildFloor(env, { context }),
    readServedAppBuild(env),
  ]);
  if (floor.source !== 'live') return json({ error: 'APP_BUILD_FLOOR_UNAVAILABLE' }, 503);
  return withoutBodyForHead(request, json(appBuildFloorStatusPayload(floor, liveAppBuild)));
}

async function readEdgeCachedAppBuildFloor(cache: AppDefaultCache, key: Request) {
  try {
    const cached = await cache.match(key);
    if (!cached) return null;
    const payload: unknown = await cached.json();
    const value = isJsonObject(payload) ? payload.effectiveMinAppBuild : undefined;
    return typeof value === 'number' ? parseAppBuild(value) : null;
  } catch {
    // A corrupt or unreadable entry falls through to the control object.
    return null;
  }
}

/**
 * The page's floor read at start and on every return to the foreground. Every
 * page gets the same answer, so it is edge-cached; only a floor read live is
 * cached, so a recovered control object is seen at the next request. The
 * clamp runs after the cache, on every request: an App never tells a page to
 * update past the build it serves itself, also right after a rollback.
 */
async function handleAppBuildFloorClientRead(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  const methodError = adminApiMethodAllowed(request, ['GET']);
  if (methodError) return methodError;
  const cache = getAppDefaultCache();
  const cacheKey = new Request(new URL(APP_BUILD_FLOOR_EDGE_CACHE_KEY_PATH, request.url), {
    method: 'GET',
  });
  let floor = cache ? await readEdgeCachedAppBuildFloor(cache, cacheKey) : null;
  if (floor === null) {
    const read = await readAppBuildFloor(env, { context });
    floor = read.source === 'live' ? read.effectiveMinAppBuild : 0;
    if (cache && read.source === 'live') {
      const cacheWrite = cache
        .put(
          cacheKey,
          new Response(JSON.stringify({ effectiveMinAppBuild: floor }), {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': `public, max-age=${APP_BUILD_FLOOR_EDGE_CACHE_TTL_S}`,
            },
          }),
        )
        .catch(() => undefined);
      if (typeof context?.waitUntil === 'function') context.waitUntil(cacheWrite);
      else await cacheWrite;
    }
  }
  const servedBuild = await readServedAppBuild(env);
  return json(
    { effectiveMinAppBuild: servedBuild === null ? 0 : Math.min(floor, servedBuild) },
    200,
    {
      'Cache-Control': 'no-store',
    },
  );
}

async function appBuildFloorUpdateResponse(
  env: AppEnv,
  result: AppBuildFloorUpdateResult,
  extra: Record<string, unknown> = {},
) {
  if (result.status === 'unavailable') {
    return json({ error: 'APP_BUILD_FLOOR_UNAVAILABLE' }, 503);
  }
  if (result.status === 'rejected') return json({ error: 'INVALID_REQUEST' }, 400);
  const appBuildFloor = appBuildFloorStatusPayload(result.floor, await readServedAppBuild(env));
  if (result.status === 'conflict') {
    // Without a live build the object refuses every raise; for the admin view
    // and the ops `lower` action that is their lower-only rule.
    const error =
      result.error === 'APP_BUILD_FLOOR_LIVE_BUILD_REQUIRED'
        ? 'APP_BUILD_FLOOR_LOWER_ONLY'
        : result.error;
    return json({ error, appBuildFloor }, 409);
  }
  return json({
    ok: true,
    ...extra,
    changed: result.changed,
    replayed: result.replayed,
    appBuildFloor,
  });
}

/**
 * Admin view and emergency switch. POST is lower-only: it never names the live
 * build, so the control object refuses any raise. Raises go only through
 * GitHub Actions, which shares the release concurrency group.
 */
async function handleAdminAppBuildFloor(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  const methodError = adminApiMethodAllowed(request, ['GET', 'HEAD', 'POST']);
  if (methodError) return methodError;
  if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);

  if (request.method !== 'POST') {
    const [floor, liveAppBuild, history] = await Promise.all([
      readAppBuildFloor(env, { context }),
      readServedAppBuild(env),
      readAppBuildFloorHistory(env),
    ]);
    if (floor.source !== 'live') return json({ error: 'APP_BUILD_FLOOR_UNAVAILABLE' }, 503);
    return withoutBodyForHead(
      request,
      json({
        generatedAt: new Date().toISOString(),
        appBuildFloor: appBuildFloorStatusPayload(floor, liveAppBuild),
        floorHistory:
          history.status === 'ok'
            ? history.history.map((entry) => ({
                ...entry,
                updatedAt: new Date(entry.updatedAt).toISOString(),
              }))
            : null,
        floorHistoryTruncated: history.status === 'ok' ? history.truncated : null,
      }),
    );
  }

  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const body = parsedBody.value;
  const minAppBuild =
    isJsonObject(body) && typeof body.minAppBuild === 'number'
      ? parseAppBuild(body.minAppBuild)
      : null;
  if (
    !isJsonObject(body) ||
    !hasExactObjectKeys(body, ['minAppBuild', 'expectedRevision', 'requestId']) ||
    minAppBuild === null ||
    typeof body.expectedRevision !== 'number' ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 0 ||
    typeof body.requestId !== 'string' ||
    !ADMIN_DEVELOPER_API_REQUEST_ID_RE.test(body.requestId)
  ) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  const result = await updateAppBuildFloor(env, {
    minAppBuild,
    expectedRevision: body.expectedRevision,
    requestId: body.requestId,
    reason: APP_BUILD_FLOOR_ADMIN_REASON,
  });
  return appBuildFloorUpdateResponse(env, result);
}

type AppBuildFloorOpsCommand =
  | { action: 'check' }
  | {
      action: 'set' | 'lower';
      minAppBuild: number;
      expectedRevision: number;
      requestId: string;
      reason: string;
    };

function parseAppBuildFloorOpsCommand(value: unknown): AppBuildFloorOpsCommand | null {
  if (!isJsonObject(value)) return null;
  if (value.action === 'check') {
    const optional = ['requestId', 'reason'];
    return Object.keys(value).every(
      (key) => key === 'action' || (optional.includes(key) && typeof value[key] === 'string'),
    )
      ? { action: 'check' }
      : null;
  }
  const minAppBuild =
    typeof value.minAppBuild === 'number' ? parseAppBuild(value.minAppBuild) : null;
  if (
    (value.action !== 'set' && value.action !== 'lower') ||
    !hasExactObjectKeys(value, [
      'action',
      'minAppBuild',
      'expectedRevision',
      'requestId',
      'reason',
    ]) ||
    minAppBuild === null ||
    typeof value.expectedRevision !== 'number' ||
    !Number.isSafeInteger(value.expectedRevision) ||
    value.expectedRevision < 0 ||
    // The control object owns the request-id and reason formats.
    typeof value.requestId !== 'string' ||
    typeof value.reason !== 'string'
  ) {
    return null;
  }
  return {
    action: value.action,
    minAppBuild,
    expectedRevision: value.expectedRevision,
    requestId: value.requestId,
    reason: value.reason,
  };
}

/**
 * GitHub Actions floor setter. Order of work: the abuse limit, then the bearer
 * token (at most 8 KiB) and its GitHub OIDC verification, then the body.
 * `check` authenticates and reads; `set` passes the build this Worker serves,
 * so the control object refuses a raise above it; `lower` passes none, so it
 * can only lower and works while the live build is unreadable.
 */
async function handleAppBuildFloorOps(
  request: Request,
  env: AppEnv,
  context?: AppExecutionContext,
) {
  if (request.method !== 'POST') {
    return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
  }
  const rate = await checkPaidRateLimit(
    request,
    env,
    'ops-app-build-floor',
    APP_BUILD_FLOOR_OPS_RATE_LIMIT,
    APP_BUILD_FLOOR_OPS_RATE_WINDOW_SECONDS,
  );
  if (rate.status !== 'ok') return rateLimitUnavailableResponse();
  if (!rate.allowed) return rateLimitResponse({}, rate.retryAfterSeconds);

  const bearer = /^Bearer ([^\s]+)$/u.exec(request.headers.get('Authorization') || '');
  const token = bearer?.[1] ?? '';
  if (!token || token.length > GITHUB_ACTIONS_OIDC_TOKEN_MAX_BYTES) {
    return json({ error: 'OIDC_TOKEN_INVALID' }, 401);
  }
  const verified = await verifyGitHubActionsOidcToken(token, APP_BUILD_FLOOR_OPS_POLICY);
  if (!verified.ok) return json({ error: verified.error }, verified.status);

  const contentType = String(request.headers.get('Content-Type') || '').toLowerCase();
  if (!/^application\/json(?:\s*;|$)/.test(contentType)) {
    return json({ error: 'JSON_REQUIRED' }, 415);
  }
  const parsedBody = await readJsonBodyLimited(request, ADMIN_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody);
  const command = parseAppBuildFloorOpsCommand(parsedBody.value);
  if (!command) return json({ error: 'INVALID_REQUEST' }, 400);
  const workflow = verified.workflowRef;

  if (command.action === 'check') {
    const [floor, liveAppBuild] = await Promise.all([
      readAppBuildFloor(env, { context }),
      readServedAppBuild(env),
    ]);
    if (floor.source !== 'live') return json({ error: 'APP_BUILD_FLOOR_UNAVAILABLE' }, 503);
    return json({
      ok: true,
      action: 'check',
      workflow,
      appBuildFloor: appBuildFloorStatusPayload(floor, liveAppBuild),
    });
  }
  let liveAppBuild: number | null = null;
  if (command.action === 'set') {
    liveAppBuild = await readServedAppBuild(env);
    if (liveAppBuild === null) {
      return json({ error: 'APP_BUILD_FLOOR_LIVE_BUILD_UNAVAILABLE' }, 503);
    }
  }
  const result = await updateAppBuildFloor(env, {
    minAppBuild: command.minAppBuild,
    expectedRevision: command.expectedRevision,
    requestId: command.requestId,
    reason: command.reason,
    liveAppBuild,
  });
  return appBuildFloorUpdateResponse(env, result, { action: command.action, workflow });
}

function isLifetimeRoomCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

interface AppDefaultCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function isAppDefaultCache(value: unknown): value is AppDefaultCache {
  return (
    isJsonObject(value) && typeof value.match === 'function' && typeof value.put === 'function'
  );
}

function getAppDefaultCache() {
  const cacheStorage: unknown = typeof caches === 'undefined' ? null : caches;
  if (!isJsonObject(cacheStorage) || !isAppDefaultCache(cacheStorage.default)) return null;
  return cacheStorage.default;
}

function lifetimeRoomCountCacheKey(request: Request, nowMs: number = Date.now()) {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  return new Request(new URL(`/.well-known/mxqr-cache/about-room-count/${day}`, request.url), {
    method: 'GET',
  });
}

async function readLifetimeRoomCountSnapshot(
  request: Request,
  env: AppEnv,
  ctx: AppExecutionContext | undefined,
) {
  const cache = getAppDefaultCache();
  const cacheKey = lifetimeRoomCountCacheKey(request);
  if (cache?.match) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const payload: unknown = await cached.json();
        const cachedCount = isJsonObject(payload) ? payload.roomsOpened : undefined;
        if (isLifetimeRoomCount(cachedCount)) return cachedCount;
      }
    } catch {
      // Cache corruption or an unavailable cache must not prevent the static
      // About document from rendering. Fall through to the canonical D1 row.
    }
  }

  const db = getAdminDb(env);
  if (!db?.prepare) return null;

  try {
    const statement = db
      .prepare(`SELECT count FROM ${LIFETIME_METRICS_TABLE} WHERE event = ?1 LIMIT 1`)
      .bind('room_opened');
    const row = typeof statement.first === 'function' ? await statement.first() : null;
    const roomsOpened = Number(isJsonObject(row) ? row.count : undefined);
    if (!isLifetimeRoomCount(roomsOpened)) return null;

    if (cache?.put) {
      const cacheWrite = cache.put(
        cacheKey,
        new Response(JSON.stringify({ roomsOpened }), {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=86400',
          },
        }),
      );
      if (typeof ctx?.waitUntil === 'function') {
        ctx.waitUntil(cacheWrite);
      } else {
        await cacheWrite;
      }
    }
    return roomsOpened;
  } catch {
    return null;
  }
}

function renderAdminPage(request: Request, env: AppEnv) {
  const origin = new URL(request.url).origin;
  const body =
    request.method === 'HEAD'
      ? null
      : `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>MUSIXQUARE Admin</title>
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="MUSIXQUARE">
  <meta property="og:title" content="MUSIXQUARE Admin">
  <meta property="og:description" content="MUSIXQUARE administration.">
  <meta property="og:url" content="${esc(origin)}/admin">
  <meta property="og:image" content="${esc(origin)}/og-admin.png">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="MUSIXQUARE Admin">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="MUSIXQUARE Admin">
  <meta name="twitter:description" content="MUSIXQUARE administration.">
  <meta name="twitter:image" content="${esc(origin)}/og-admin.png">
  <meta name="twitter:image:alt" content="MUSIXQUARE Admin">
  <link rel="icon" href="/designsystem/assets/favicon.svg?v=64780e6fec2e">
  <script src="${PUBLIC_HAN_ORDER_SCRIPT_URL}"></script>
  <link rel="stylesheet" href="${PUBLIC_FONT_SHEET_URLS.first}">
  <link rel="stylesheet" href="${PUBLIC_FONT_SHEET_URLS.stacks}">
  <link rel="stylesheet" href="/admin.css?v=${ADMIN_ASSET_VERSION}">
  <script defer src="/hover-pointer.js"></script>
  <script src="/clearable-editors.js?v=${ADMIN_ASSET_VERSION}" defer></script>
  <script src="/admin.js?v=${ADMIN_ASSET_VERSION}" defer></script>
</head>
<body>
  <main class="admin-shell" data-admin-configured="${isAdminConfigured(env) ? 'true' : 'false'}" data-admin-asset-version="${ADMIN_ASSET_VERSION}">
    <section class="login-panel" data-login-panel>
      <span class="admin-wordmark" aria-label="MUSIXQUARE"></span>
      <h1>Admin Dashboard</h1>
      <form data-login-form>
        <div class="login-row">
          <input id="admin-password" class="login-password" name="password" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" required>
          <button class="login-submit" type="submit" aria-label="Log in">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.59 5.58L12 20l8-8-8-8z"></path>
            </svg>
          </button>
        </div>
        <p class="status" role="status" data-login-status></p>
        <button class="login-logout-retry" type="button" data-logout-retry hidden>Log out again</button>
      </form>
    </section>

    <section class="dashboard" data-dashboard hidden>
      <header class="dashboard-header">
        <div>
          <span class="admin-wordmark admin-wordmark-small" aria-label="MUSIXQUARE"></span>
          <h1 data-dashboard-title>Analytics</h1>
          <p data-updated-at>Loading metrics...</p>
        </div>
        <div class="header-actions">
          <button type="button" data-refresh>Refresh</button>
          <button type="button" data-logout>Logout</button>
        </div>
      </header>
      <nav class="admin-tabs" aria-label="Admin sections">
        <button class="is-active" type="button" aria-pressed="true" data-admin-tab="operations">Analytics</button>
        <button type="button" data-admin-tab="pro-rooms">PRO Rooms</button>
        <button type="button" data-admin-tab="articles">Articles</button>
        <button type="button" data-admin-tab="translations">Translations</button>
        <button type="button" data-admin-tab="announcements">Announcements</button>
        <button class="service-status-trigger is-loading" type="button" aria-pressed="false" data-admin-tab="maintenance" data-service-status-trigger>
          <span class="service-status-dot" aria-hidden="true" data-service-status-dot></span>
          <span data-service-status-label>Maintenance</span>
        </button>
      </nav>
      <section class="admin-view" data-admin-view="maintenance" hidden>
        <div class="maintenance-overview">
          <section class="panel service-status-panel" aria-labelledby="service-status-title" data-state="unknown" data-service-status-panel>
            <div class="service-status-heading">
              <span class="service-status-panel-dot" aria-hidden="true"></span>
              <h2 id="service-status-title" data-service-status-state>Checking status</h2>
              <p data-service-status-updated></p>
            </div>
            <p data-service-status-description>Reading the current public service state.</p>
            <div class="service-status-actions">
              <button type="button" aria-controls="service-status-confirmation" aria-expanded="false" data-service-status-change disabled>Enter maintenance mode</button>
            </div>
            <div id="service-status-confirmation" class="service-status-confirmation" aria-labelledby="service-status-confirmation-title" data-service-status-confirmation hidden>
              <p id="service-status-confirmation-title" data-service-status-confirmation-copy></p>
              <div class="service-status-actions">
                <button type="button" data-service-status-cancel>Cancel</button>
                <button type="button" data-service-status-confirm disabled>Confirm</button>
              </div>
            </div>
            <p role="alert" data-service-status-error hidden></p>
            <details class="service-status-details">
              <summary>How maintenance works</summary>
              <p class="service-status-warning">
                Maintenance mode asks public App, API, realtime, and scheduled work to stop. The status page keeps recording maintenance while maintenance mode is on. The App refreshes this state in the background so a broken control binding cannot stall users; a cold edge isolate can briefly admit traffic before its first refresh. Direct R2 uploads authorized before activation can also finish. Use a pre-Worker edge/deployment control plus a storage drain or credential rotation for a strict traffic or write freeze. This dashboard remains available so you can safely end maintenance.
              </p>
            </details>
          </section>
          <section class="panel service-status-preview-panel" aria-labelledby="maintenance-preview-title">
            <div class="panel-head">
              <h2 id="maintenance-preview-title">Visitor page</h2>
              <button type="button" data-service-status-preview>Preview page</button>
            </div>
            <div class="service-status-preview">
              <span>MAINTENANCE</span>
              <strong>Service check in progress</strong>
              <p>Shown in the visitor’s system language.</p>
            </div>
          </section>
        </div>
        <section class="panel status-note-panel" aria-labelledby="status-note-title" data-status-note-panel>
          <div class="panel-head">
            <h2 id="status-note-title">Status page note</h2>
          </div>
          <p class="status-note-summary">Shown on musixquare.com/status. Write it in English. It is separate from the in-room announcement.</p>
          <form class="announcement-form" data-status-note-form>
            <label class="announcement-field">
              <span>Message</span>
              <textarea name="message" rows="3" maxlength="${STATUS_NOTE_MESSAGE_MAX_LENGTH}" placeholder="Write a short note in English" data-status-note-message></textarea>
            </label>
            <label class="announcement-field announcement-expires">
              <span>Expires (optional)</span>
              <input type="text" name="expiresAt" autocomplete="off" placeholder="YYYY-MM-DD HH:MM" data-status-note-expires>
            </label>
            <div class="announcement-actions">
              <button type="submit" data-status-note-publish>Publish</button>
              <button type="button" data-status-note-clear>Remove</button>
            </div>
            <p class="announcement-status" role="status" data-status-note-status></p>
            <p role="alert" data-status-note-error hidden></p>
          </form>
          <article class="announcement-preview" data-status-note-preview hidden></article>
          <section class="announcement-history" aria-label="Status page note history">
            <div class="announcement-history-head">
              <span>History</span>
              <small data-status-note-history-status></small>
            </div>
            <div class="announcement-history-list" data-status-note-history-list></div>
          </section>
        </section>
        <section class="panel service-history-panel" aria-labelledby="maintenance-history-title">
          <div class="panel-head">
            <h2 id="maintenance-history-title">Maintenance history</h2>
            <button type="button" data-service-history-refresh>Refresh</button>
          </div>
          <p role="status" data-service-history-status></p>
          <ol class="service-history-list" data-service-history-list></ol>
        </section>
        <section class="panel app-build-floor-panel" aria-labelledby="app-build-floor-title" data-state="unknown" data-app-build-floor-panel>
          <div class="panel-head">
            <h2 id="app-build-floor-title">App build floor</h2>
            <button type="button" data-app-build-floor-refresh>Refresh</button>
          </div>
          <p class="app-build-floor-state" data-app-build-floor-state>Checking the floor</p>
          <p class="app-build-floor-summary" data-app-build-floor-summary>New room entries from App builds below the enforced floor are refused and asked to update; open sessions continue. The enforced floor never exceeds the App build that is live. The release workflow raises it; here you can only lower it, and 0 turns it off.</p>
          <dl class="app-build-floor-facts" data-app-build-floor-facts></dl>
          <form class="app-build-floor-form" data-app-build-floor-form>
            <label class="pro-room-field">
              <span>Lower to build</span>
              <input type="number" inputmode="numeric" min="0" step="1" autocomplete="off" data-app-build-floor-input>
            </label>
            <div class="service-status-actions">
              <button type="submit" data-app-build-floor-lower disabled>Lower</button>
            </div>
          </form>
          <p role="alert" data-app-build-floor-error hidden></p>
          <p role="status" data-app-build-floor-history-status></p>
          <ol class="service-history-list" data-app-build-floor-history-list></ol>
        </section>
      </section>
      <section class="admin-view is-active" data-admin-view="operations">
        <section class="panel account-overview-panel" aria-labelledby="admin-account-overview-title">
          <div class="panel-head account-overview-head">
            <div>
              <h2 id="admin-account-overview-title">Accounts</h2>
              <p>Current active accounts and 30-day activity status.</p>
            </div>
          </div>
          <div class="account-metric-grid" data-account-metrics></div>
        </section>
        <section class="metric-grid" data-metric-cards></section>
        <section class="panel">
          <div class="panel-head lifetime-panel-head">
            <div>
              <h2>Last 24 hours</h2>
              <p>The number on the right is rooms opened plus guest joins.</p>
            </div>
            <div class="lifetime-legend" aria-label="Chart legend">
              <span class="is-rooms">Rooms opened</span>
              <span class="is-guests">Guest joins</span>
            </div>
          </div>
          <div class="chart" data-hourly-chart></div>
        </section>
        <section class="panel">
          <div class="panel-head lifetime-panel-head">
            <div>
              <h2>Seven day trend</h2>
              <p>Days start at 00:00 UTC (09:00 in Korea)</p>
            </div>
          </div>
          <div class="trend-list" data-daily-list></div>
        </section>
        <section class="panel">
          <div class="panel-head lifetime-panel-head">
            <div>
              <h2>Thirty day trend</h2>
              <p>Days start at 00:00 UTC (09:00 in Korea)</p>
              <p data-monthly-day>Point at or tap a column to see its day.</p>
            </div>
            <div class="lifetime-legend" aria-label="Chart legend">
              <span class="is-rooms">Rooms opened</span>
              <span class="is-guests">Guest joins</span>
            </div>
          </div>
          <div class="spectrum-chart" data-monthly-chart></div>
        </section>
        <section class="panel compact">
          <div class="panel-head lifetime-panel-head">
            <div>
              <h2>Signals</h2>
              <p>Last 24 hours</p>
            </div>
          </div>
          <div class="signal-grid" data-signal-grid></div>
        </section>
        <section class="panel lifetime-panel" aria-labelledby="admin-lifetime-title">
          <div class="panel-head lifetime-panel-head">
            <div>
              <h2 id="admin-lifetime-title">Cumulative usage</h2>
              <p data-lifetime-since>Measured from the first analytics event.</p>
            </div>
            <div class="lifetime-legend" aria-label="Chart legend">
              <span class="is-rooms">Rooms opened</span>
              <span class="is-guests">Guest joins</span>
            </div>
          </div>
          <div class="lifetime-metric-grid" data-lifetime-metrics></div>
          <div class="lifetime-chart" data-lifetime-chart></div>
        </section>
      </section>
      <section class="admin-view" data-admin-view="pro-rooms" hidden>
        <section class="pro-room-management">
          <section class="panel pro-room-register-panel">
            <div class="panel-head">
              <div>
                <h2>Register a PRO room</h2>
                <p>Register an available room number. Reusing a deleted number creates a new, isolated room.</p>
              </div>
              <span>1 GB per room</span>
            </div>
            <form class="pro-room-form" data-pro-room-form>
              <label class="pro-room-field pro-room-code-field">
                <span>Room number</span>
                <input name="roomCode" type="text" inputmode="numeric" autocomplete="off" maxlength="6" pattern="0[0-9]{5}" placeholder="000002" aria-describedby="pro-room-code-help" data-pro-room-code required>
                <small id="pro-room-code-help">Six digits beginning with 0</small>
              </label>
              <label class="pro-room-field">
                <span>Purpose / label</span>
                <input name="label" type="text" autocomplete="off" maxlength="64" placeholder="Friends listening room" data-pro-room-label>
                <small>Optional · visible only to administrators</small>
              </label>
              <button class="pro-room-register" type="submit" data-pro-room-register>Register</button>
            </form>
            <p class="pro-room-status" role="status" aria-live="polite" data-pro-room-status></p>
          </section>

          <section class="pro-room-claim panel" aria-live="polite" data-pro-room-claim hidden>
            <div class="pro-room-claim-copy">
              <strong data-pro-room-claim-title>Owner activation link</strong>
              <span data-pro-room-claim-expiry></span>
            </div>
            <div class="pro-room-claim-row">
              <input type="text" readonly aria-label="Owner activation link" data-pro-room-claim-url>
              <button type="button" data-pro-room-claim-copy>Copy link</button>
              <button class="is-secondary" type="button" aria-label="Dismiss link" data-pro-room-claim-dismiss>Dismiss</button>
            </div>
            <p>This one-time ownership credential exists only in this page's memory. Copy it privately; dismissing or leaving this page clears it.</p>
          </section>

          <section class="pro-room-list-section">
            <div class="pro-room-list-head">
              <div>
                <h2>Registered rooms</h2>
                <p>Expand a room to manage access, lifecycle, and API keys.</p>
                <p role="status" aria-live="polite" data-pro-room-list-status>Loading PRO rooms...</p>
              </div>
              <label class="pro-room-search-field">
                <span>Search rooms</span>
                <input id="pro-room-search" type="search" autocomplete="off" maxlength="64" placeholder="Room code or label" aria-controls="pro-room-list" data-pro-room-search>
              </label>
            </div>
            <div class="pro-room-list" id="pro-room-list" data-pro-room-list></div>
          </section>
        </section>
      </section>
      <section class="admin-view" data-admin-view="translations" hidden>
        <section class="panel translation-review-panel">
          <div class="panel-head translation-review-head">
            <h2>Translation suggestions</h2>
            <div class="translation-review-filters">
              <label>Status <select data-translation-status-filter>
                <option value="pending">Pending</option><option value="approved">Approved</option>
                <option value="rejected">Rejected</option><option value="all">All</option>
              </select></label>
              <label>Language <select data-translation-locale-filter>
                <option value="">All languages</option>${LANGUAGE_OPTIONS.map(
                  ({ code, nativeName, englishName }) =>
                    `<option value="${esc(code)}">${esc(code)} · ${esc(nativeName)}${code === 'en' ? '' : ` · ${esc(englishName)}`}</option>`,
                ).join('')}
              </select></label>
              <button type="button" data-translation-filter>Filter</button>
              <button type="button" data-translation-export>Export approved</button>
            </div>
          </div>
          <p class="translation-review-description">Recommendations set the review order. Approved wording enters a release after repository review.</p>
          <p role="status" data-translation-status></p>
          <div class="translation-review-list" data-translation-list></div>
          <button type="button" data-translation-more hidden>Load more</button>
          <details data-translation-export-copy hidden>
            <summary>Approved JSON</summary>
            <textarea rows="8" readonly aria-label="Approved translation JSON" data-translation-export-json></textarea>
          </details>
        </section>
      </section>
      <section class="admin-view" data-admin-view="articles" hidden>
        <section class="article-management">
          <p class="article-status" role="status" data-article-status>Loading articles...</p>
          <div class="article-list" data-article-list></div>
        </section>
      </section>
      <section class="admin-view" data-admin-view="announcements" hidden>
        <section class="announcement-management">
          <form class="announcement-form" data-announcement-form>
            <div class="announcement-topline">
              <label class="announcement-switch">
                <input type="checkbox" name="enabled" data-announcement-enabled>
                <span class="announcement-switch-track" aria-hidden="true"></span>
                <span>Active</span>
              </label>
            </div>
            <label class="announcement-field">
              <span>Message</span>
              <textarea name="message" rows="4" maxlength="280" placeholder="Write an announcement" data-announcement-message></textarea>
            </label>
            <label class="announcement-field announcement-expires">
              <span>Expires (optional)</span>
              <input type="text" name="expiresAt" autocomplete="off" placeholder="YYYY-MM-DD HH:MM" data-announcement-expires>
            </label>
            <div class="announcement-actions">
              <button type="submit" data-announcement-save>Save</button>
              <button type="button" data-announcement-clear>Clear</button>
            </div>
            <p class="announcement-status" role="status" data-announcement-status>Loading announcement...</p>
          </form>
          <article class="announcement-preview" data-announcement-preview hidden></article>
          <section class="announcement-history" aria-label="Announcement history">
            <div class="announcement-history-head">
              <span>History</span>
              <small data-announcement-history-status></small>
            </div>
            <div class="announcement-history-list" data-announcement-history-list></div>
          </section>
        </section>
      </section>
    </section>
  </main>
  <link rel="stylesheet" href="${PUBLIC_FONT_SHEET_URLS.rest}">
</body>
</html>`;

  return withSecurityHeaders(
    new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        ...APP_SHELL_FRESH_CACHE_HEADERS,
      },
    }),
    {
      'X-Robots-Tag': 'noindex, nofollow',
    },
  );
}

async function verifyTurnstileToken(turnstileToken: string, request: Request, env: AppEnv) {
  if (!isTurnstileConfigured(env) || typeof turnstileToken !== 'string' || !turnstileToken) {
    return false;
  }
  const secret = getTurnstileSecret(env);
  if (typeof secret !== 'string' || !secret) return false;

  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', turnstileToken);
  const ip = getClientIp(request);
  if (ip !== 'unknown') body.set('remoteip', ip);

  try {
    const { payload } = await fetchJsonWithTimeout(
      TURNSTILE_VERIFY_ENDPOINT,
      { method: 'POST', body },
      UPSTREAM_JSON_TIMEOUT_MS,
      TURNSTILE_RESPONSE_MAX_BYTES,
    );
    if (!isJsonObject(payload)) return false;
    return (
      !!payload.success &&
      payload.action === 'mxqr-capability' &&
      typeof payload.hostname === 'string' &&
      isAllowedTurnstileHostname(payload.hostname, env)
    );
  } catch {
    return false;
  }
}

interface SensitiveRequestTrust {
  isTrusted: boolean;
  sameOriginInferred?: boolean;
  headers: HeadersInit;
}

interface SensitiveRequestOptions {
  authenticatedRateLimit?: number;
  combinePerCapabilityRateLimit?: boolean;
  // Count one IPv6 /64 as one address. Only for limits sized for a whole venue.
  limitByAddressBlock?: boolean;
  perCapabilityLimit?: number;
}

async function guardSensitiveRequest(
  request: Request,
  env: AppEnv,
  trust: SensitiveRequestTrust,
  capabilityScope: string,
  rateLimitKey: string,
  rateLimit: number = 60,
  options: SensitiveRequestOptions = {},
) {
  const clientIp = getClientIp(request);
  const addressIdentity =
    options.limitByAddressBlock === true ? clientAddressPrefix(clientIp) : clientIp;
  if (hasInvalidCapabilitySecret(env)) {
    return json({ error: 'CAPABILITY_SECRET_INVALID' }, 503, trust.headers);
  }
  if (!isCapabilityAuthEnabled(env)) {
    if (!trust.isTrusted) return json({ error: 'Forbidden' }, 403, trust.headers);
    if (!allowUnguardedPaidApis(env)) {
      return json({ error: 'CAPABILITY_NOT_CONFIGURED' }, 503, trust.headers);
    }
    const rate = await checkPaidRateLimit(
      request,
      env,
      rateLimitKey,
      rateLimit,
      60,
      addressIdentity,
    );
    if (rate.status !== 'ok') return rateLimitUnavailableResponse(trust.headers);
    if (!rate.allowed) return rateLimitResponse(trust.headers, rate.retryAfterSeconds);
    return null;
  }

  const authenticatedRateLimit =
    typeof options.authenticatedRateLimit === 'number' &&
    Number.isSafeInteger(options.authenticatedRateLimit)
      ? options.authenticatedRateLimit
      : rateLimit;
  const perCapabilityLimit =
    typeof options.perCapabilityLimit === 'number' &&
    Number.isSafeInteger(options.perCapabilityLimit) &&
    options.perCapabilityLimit > 0
      ? options.perCapabilityLimit
      : null;
  if (options.combinePerCapabilityRateLimit === true && perCapabilityLimit !== null) {
    const token = readCapabilityToken(request);
    const capabilityVerified = await verifyCapabilityToken(token, request, env, capabilityScope);
    // Invalid/stale bearer traffic is not a paid-resource admission and must
    // not consume a shared Private Relay/NAT primary bucket. The capability
    // challenge/token endpoints retain their own abuse controls.
    if (!capabilityVerified) {
      return json({ error: 'CAPABILITY_REQUIRED' }, 401, trust.headers);
    }
    const tokenIdentity = (await hmacSha256(getCapabilitySecret(env), `rate:${token}`)).slice(
      0,
      32,
    );
    const rate = await checkPaidRateLimitPair(
      request,
      env,
      rateLimitKey,
      authenticatedRateLimit,
      60,
      { identity: tokenIdentity, limit: perCapabilityLimit, cost: 1 },
      addressIdentity,
    );
    if (rate.status !== 'ok') return rateLimitUnavailableResponse(trust.headers);
    if (!rate.allowed) return rateLimitResponse(trust.headers, rate.retryAfterSeconds);
    return null;
  }

  const rate = await checkPaidRateLimit(
    request,
    env,
    rateLimitKey,
    authenticatedRateLimit,
    60,
    addressIdentity,
  );
  if (rate.status !== 'ok') return rateLimitUnavailableResponse(trust.headers);
  if (!rate.allowed) return rateLimitResponse(trust.headers, rate.retryAfterSeconds);

  const token = readCapabilityToken(request);
  if (!(await verifyCapabilityToken(token, request, env, capabilityScope))) {
    return json({ error: 'CAPABILITY_REQUIRED' }, 401, trust.headers);
  }

  if (perCapabilityLimit !== null) {
    const tokenIdentity = (await hmacSha256(getCapabilitySecret(env), `rate:${token}`)).slice(
      0,
      32,
    );
    const capabilityRate = await checkPaidRateLimit(
      request,
      env,
      `${rateLimitKey}-capability`,
      perCapabilityLimit,
      60,
      tokenIdentity,
    );
    if (capabilityRate.status !== 'ok') return rateLimitUnavailableResponse(trust.headers);
    if (!capabilityRate.allowed) {
      return rateLimitResponse(trust.headers, capabilityRate.retryAfterSeconds);
    }
  }
  return null;
}

/** Answers a CORS preflight or a wrong method; null lets the handler go on. */
function corsMethodResponse(request: Request, method: 'GET' | 'POST', headers: HeadersInit) {
  if (request.method === 'OPTIONS')
    return withSecurityHeaders(new Response(null, { status: 204, headers }));
  if (request.method !== method) return json({ error: 'Method not allowed' }, 405, headers);
  return null;
}

async function handleSecurityConfig(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'GET, OPTIONS', env, { allowInferred: true });
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'GET', headers);
  if (methodResponse) return methodResponse;
  if (!trust.isTrusted) return json({ error: 'Forbidden' }, 403, headers);
  if (hasInvalidCapabilitySecret(env)) {
    return json({ error: 'CAPABILITY_SECRET_INVALID' }, 503, headers);
  }

  const turnstileConfigured = isTurnstileConfigured(env);
  const capabilityRequired = isCapabilityAuthEnabled(env);
  const proofOfWorkRequired = capabilityRequired && !turnstileConfigured;
  const proofOfWorkDifficulty = proofOfWorkRequired ? parseCapabilityPowDifficulty(env) : 0;

  return json(
    {
      capabilityRequired,
      turnstileSiteKey: turnstileConfigured ? getTurnstileSiteKey(env) : '',
      turnstileRequired: capabilityRequired && turnstileConfigured,
      proofOfWorkRequired,
      proofOfWorkDifficulty,
      proofOfWorkAdaptive: proofOfWorkRequired && isCapabilityPowAdaptiveEnabled(env),
      proofOfWorkMaxDifficulty: proofOfWorkRequired
        ? parseCapabilityPowMaxDifficulty(env, proofOfWorkDifficulty)
        : 0,
      proofOfWorkTtl: proofOfWorkRequired ? parseCapabilityPowTtl(env) : 0,
      ttl: parseCapabilityTtl(env),
    },
    200,
    headers,
  );
}

async function handleCapabilityChallenge(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'POST, OPTIONS', env, { allowInferred: true });
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'POST', headers);
  if (methodResponse) return methodResponse;
  if (hasInvalidCapabilitySecret(env)) {
    return json({ error: 'CAPABILITY_SECRET_INVALID' }, 503, headers);
  }
  if (!isCapabilityAuthEnabled(env)) {
    return json({ capabilityRequired: false }, 200, headers);
  }
  if (!trust.isTrusted) return json({ error: 'Forbidden' }, 403, headers);
  if (isTurnstileConfigured(env)) return json({ error: 'TURNSTILE_REQUIRED' }, 409, headers);

  const parsedBody = await readJsonBodyLimited(request, CAPABILITY_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody, headers);
  const body = isJsonObject(parsedBody.value) ? parsedBody.value : null;
  const scopes = parseRequestedScopes(body?.scopes);
  if (scopes.length === 0) return json({ error: 'Invalid scopes' }, 400, headers);
  const { keySuffix, limit, roomBurst } = capabilityAdmission(scopes);
  if (!(await checkRateLimit(request, `capability-challenge${keySuffix}`, limit, 60))) {
    return rateLimitResponse(headers);
  }
  const baselineDifficulty = parseCapabilityPowDifficulty(env);
  const pressure = await consumeCapabilityPowPressure(request, env, {
    roomBurst,
    baselineDifficulty,
  });
  return json(
    await createCapabilityPowChallenge(scopes, request, env, pressure.difficulty),
    200,
    headers,
  );
}

async function handleCapabilityToken(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'POST, OPTIONS', env, { allowInferred: true });
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'POST', headers);
  if (methodResponse) return methodResponse;
  if (hasInvalidCapabilitySecret(env)) {
    return json({ error: 'CAPABILITY_SECRET_INVALID' }, 503, headers);
  }
  if (!isCapabilityAuthEnabled(env)) {
    return json({ capabilityRequired: false }, 200, headers);
  }
  if (!trust.isTrusted) return json({ error: 'Forbidden' }, 403, headers);

  const parsedBody = await readJsonBodyLimited(request, CAPABILITY_JSON_BODY_MAX_BYTES);
  if (parsedBody.error) return jsonBodyError(parsedBody, headers);
  const body = isJsonObject(parsedBody.value) ? parsedBody.value : null;
  const scopes = parseRequestedScopes(body?.scopes);
  if (scopes.length === 0) return json({ error: 'Invalid scopes' }, 400, headers);
  const { keySuffix, limit, roomBurst } = capabilityAdmission(scopes);
  if (!(await checkRateLimit(request, `capability-token${keySuffix}`, limit, 60))) {
    return rateLimitResponse(headers);
  }

  if (isTurnstileConfigured(env) && typeof body?.turnstileToken === 'string') {
    if (!(await verifyTurnstileToken(body.turnstileToken, request, env))) {
      return json({ error: 'TURNSTILE_FAILED' }, 403, headers);
    }
    return json(await createCapabilityToken(scopes, request, env, 'turnstile'), 200, headers);
  }
  if (!isTurnstileConfigured(env)) {
    const baselineDifficulty = parseCapabilityPowDifficulty(env);
    const challenge = await verifyCapabilityPowProof(
      body?.proofOfWork,
      scopes,
      request,
      env,
      baselineDifficulty,
    );
    if (!challenge) {
      if (body?.proofOfWork && typeof body.proofOfWork === 'object') {
        await consumeCapabilityPowPressure(request, env, {
          roomBurst,
          baselineDifficulty,
        });
      }
      return json({ error: 'PROOF_OF_WORK_FAILED' }, 403, headers);
    }
    if (typeof challenge.iat !== 'number' || typeof challenge.nonce !== 'string') {
      return json({ error: 'PROOF_OF_WORK_FAILED' }, 403, headers);
    }
    // Reusing the same proof returns the same token and cannot extend expiry.
    return json(
      await createCapabilityToken(scopes, request, env, 'proof-of-work', {
        iat: challenge.iat,
        jti: challenge.nonce,
      }),
      200,
      headers,
    );
  }
  return json({ error: 'TURNSTILE_REQUIRED' }, 403, headers);
}

function clampMaxResults(raw: string | null, env: AppEnv) {
  const configuredMaxResults = env.YOUTUBE_SEARCH_MAX_RESULTS;
  const envDefault = Number.parseInt(
    typeof configuredMaxResults === 'string' ? configuredMaxResults : '',
    10,
  );
  const fallback = Number.isFinite(envDefault) ? envDefault : DEFAULT_MAX_RESULTS;
  const parsed = Number.parseInt(raw || String(fallback), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_RESULTS;
  return Math.min(MAX_RESULTS_LIMIT, Math.max(1, parsed));
}

function getBestThumbnail(thumbnails: unknown) {
  if (!isJsonObject(thumbnails)) return '';
  for (const key of ['high', 'medium', 'default', 'standard', 'maxres']) {
    const candidate = thumbnails[key];
    if (isJsonObject(candidate) && typeof candidate.url === 'string') return candidate.url;
  }
  return '';
}

function normalizeExternalText(value: unknown) {
  return typeof value === 'string' ? decodeHtmlEntityText(value).trim() : '';
}

interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  publishedAt: string;
  url: string;
}

function normalizeResults(items: unknown): YouTubeSearchResult[] {
  if (!Array.isArray(items)) return [];
  const results: YouTubeSearchResult[] = [];
  for (const item of items) {
    if (!isJsonObject(item)) continue;
    const id = isJsonObject(item.id) ? item.id : null;
    const snippet = isJsonObject(item.snippet) ? item.snippet : null;
    const videoId = id?.videoId;
    if (typeof videoId !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
    results.push({
      videoId,
      title: normalizeExternalText(snippet?.title),
      channelTitle: normalizeExternalText(snippet?.channelTitle),
      thumbnailUrl: getBestThumbnail(snippet?.thumbnails),
      publishedAt: typeof snippet?.publishedAt === 'string' ? snippet.publishedAt : '',
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });
  }
  return results;
}

function normalizePlaylistManifestItem(item: unknown) {
  if (!isJsonObject(item)) return null;
  const contentDetails = isJsonObject(item.contentDetails) ? item.contentDetails : null;
  const snippet = isJsonObject(item.snippet) ? item.snippet : null;
  const resourceId = isJsonObject(snippet?.resourceId) ? snippet.resourceId : null;
  const status = isJsonObject(item.status) ? item.status : null;
  const videoId = contentDetails?.videoId || resourceId?.videoId;
  if (typeof videoId !== 'string' || !YOUTUBE_VIDEO_ID_RE.test(videoId)) return null;

  const privacyStatus = status?.privacyStatus;
  if (privacyStatus === 'private') return null;

  const title = normalizeExternalText(snippet?.title).slice(0, YOUTUBE_PLAYLIST_TITLE_MAX_LENGTH);
  if (!title || title === 'Deleted video' || title === 'Private video') return null;
  return { videoId, title };
}

function parsePlaylistManifestPage(payload: unknown) {
  if (!isJsonObject(payload)) return null;
  if (!Array.isArray(payload.items)) return null;
  const pageInfo = isJsonObject(payload.pageInfo) ? payload.pageInfo : null;
  const totalResults = pageInfo?.totalResults;
  if (typeof totalResults !== 'number' || !Number.isSafeInteger(totalResults) || totalResults < 0) {
    return null;
  }
  const nextPageToken = payload.nextPageToken;
  if (nextPageToken !== undefined && (typeof nextPageToken !== 'string' || !nextPageToken)) {
    return null;
  }
  return {
    items: payload.items,
    totalResults,
    nextPageToken: nextPageToken || null,
  };
}

function normalizeUpstreamError(payload: unknown) {
  const error = isJsonObject(payload) && isJsonObject(payload.error) ? payload.error : null;
  const errors = Array.isArray(error?.errors) ? error.errors : [];
  const firstError = isJsonObject(errors[0]) ? errors[0] : null;
  return {
    reason:
      (typeof firstError?.reason === 'string' && firstError.reason) ||
      (typeof error?.status === 'string' && error.status) ||
      'unknown',
    message:
      (typeof firstError?.message === 'string' && firstError.message) ||
      (typeof error?.message === 'string' && error.message) ||
      '',
  };
}

function getClientStatusForUpstreamError(status: number, reason: string) {
  const quotaReasons = new Set([
    'quotaExceeded',
    'dailyLimitExceeded',
    'rateLimitExceeded',
    'userRateLimitExceeded',
  ]);
  if (quotaReasons.has(reason)) return 429;
  if (status === 400 || status === 401 || status === 403) return 403;
  return 502;
}

/**
 * Everyone shares the one key and its daily allowance, and only this line tells
 * the operator that YouTube refuses them. A playlist that is private or gone is
 * the request's own fault and stays out.
 */
function reportYoutubeRefusal(operation: 'search' | 'playlist', status: number, payload: unknown) {
  const reason = googleApiErrorReason(payload);
  if (status === 404 || reason === 'playlistItemsNotAccessible') return;
  warnOncePerMinute('[YouTube] Data API refused a request', { operation, status, reason });
}

function reportYoutubeFailure(operation: 'search' | 'playlist', failure: UpstreamFailure) {
  warnOncePerMinute('[YouTube] Data API request failed', { operation, ...failure });
}

async function handleYoutubeSearch(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'GET, OPTIONS', env);
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'GET', headers);
  if (methodResponse) return methodResponse;
  const guard = await guardSensitiveRequest(request, env, trust, 'youtube-search', 'yt-search', 30);
  if (guard) return guard;

  const apiKey = env.YOUTUBE_API_KEY || env.YOUTUBE_DATA_API_KEY || '';
  if (!apiKey) {
    reportYoutubeFailure('search', { reason: 'not_configured' });
    return json({ error: 'YOUTUBE_SEARCH_UNAVAILABLE' }, 503, headers);
  }

  const url = new URL(request.url);
  const query = String(url.searchParams.get('q') || '')
    .trim()
    .slice(0, QUERY_MAX_LENGTH);
  if (!query) return json({ error: 'Missing query' }, 400, headers);

  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    safeSearch: typeof env.YOUTUBE_SAFE_SEARCH === 'string' ? env.YOUTUBE_SAFE_SEARCH : 'moderate',
    maxResults: String(clampMaxResults(url.searchParams.get('maxResults'), env)),
    q: query,
    fields:
      'items(id/videoId,snippet/title,snippet/channelTitle,snippet/publishedAt,snippet/thumbnails)',
  });
  const regionCode = env.YOUTUBE_REGION_CODE || '';
  if (/^[A-Za-z]{2}$/.test(regionCode)) {
    params.set('regionCode', regionCode.toUpperCase());
  }
  const relevanceLanguage = env.YOUTUBE_RELEVANCE_LANGUAGE || '';
  if (/^[A-Za-z]{2,3}(-[A-Za-z]{2,4})?$/.test(relevanceLanguage)) {
    params.set('relevanceLanguage', relevanceLanguage);
  }

  // The daily allowance is shared by every room, so the same search is asked of
  // YouTube once per window. The key holds every setting that shapes the answer.
  const cache = getAppDefaultCache();
  const cacheParams = new URLSearchParams(params);
  cacheParams.set('q', query.replace(/\s+/g, ' ').toLowerCase());
  const cacheKey = new Request(`https://youtube-search.internal/?${cacheParams.toString()}`);
  const cached: unknown = await cache
    ?.match(cacheKey)
    .then((hit) => hit?.json())
    .catch(() => null);
  if (Array.isArray(cached)) return json({ query, results: cached }, 200, headers);

  try {
    const { response, payload } = await fetchJsonWithTimeout(
      `${YOUTUBE_SEARCH_API}?${params.toString()}`,
      { headers: { 'x-goog-api-key': apiKey } },
    );
    if (!response.ok) {
      const upstreamError = normalizeUpstreamError(payload);
      reportYoutubeRefusal('search', response.status, payload);
      return json(
        {
          error: 'YOUTUBE_SEARCH_FAILED',
          upstreamStatus: response.status,
          reason: upstreamError.reason,
          message: upstreamError.message,
        },
        getClientStatusForUpstreamError(response.status, upstreamError.reason),
        headers,
      );
    }
    const results = normalizeResults(isJsonObject(payload) ? payload.items : undefined);
    await cache
      ?.put(
        cacheKey,
        Response.json(results, {
          headers: { 'Cache-Control': `public, max-age=${YOUTUBE_SEARCH_CACHE_TTL_SECONDS}` },
        }),
      )
      .catch(() => undefined);
    return json({ query, results }, 200, headers);
  } catch (error) {
    reportYoutubeFailure('search', upstreamFailure(error));
    return json(
      {
        error: 'YOUTUBE_SEARCH_PROXY_FAILED',
        message: error instanceof Error ? error.message : String(error),
      },
      502,
      headers,
    );
  }
}

async function handleYoutubePlaylistManifest(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'GET, OPTIONS', env);
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'GET', headers);
  if (methodResponse) return methodResponse;
  const guard = await guardSensitiveRequest(
    request,
    env,
    trust,
    'youtube-search',
    'yt-playlist-manifest',
    10,
  );
  if (guard) return guard;

  const apiKey = env.YOUTUBE_API_KEY || env.YOUTUBE_DATA_API_KEY || '';
  if (!apiKey) {
    reportYoutubeFailure('playlist', { reason: 'not_configured' });
    return json({ error: 'YOUTUBE_PLAYLIST_RESOLUTION_UNAVAILABLE' }, 503, headers);
  }

  const url = new URL(request.url);
  const keys = [...url.searchParams.keys()];
  const playlistIds = url.searchParams.getAll('playlistId');
  const playlistIdCandidate = playlistIds[0];
  // An app that was open before titles were sent refuses an answer with a
  // field it does not know, so only an app that asks gets them.
  const wantsTitles = url.searchParams.get('titles') === '1';
  if (
    keys.length !== (wantsTitles ? 2 : 1) ||
    playlistIds.length !== 1 ||
    typeof playlistIdCandidate !== 'string' ||
    !YOUTUBE_PLAYLIST_ID_RE.test(playlistIdCandidate)
  ) {
    return json({ error: 'INVALID_YOUTUBE_PLAYLIST_ID' }, 400, headers);
  }
  const playlistId = playlistIdCandidate;
  const params = new URLSearchParams({
    part: 'snippet,contentDetails,status',
    playlistId,
    maxResults: String(YOUTUBE_PLAYLIST_MANIFEST_PAGE_SIZE),
    fields:
      'nextPageToken,pageInfo/totalResults,items(contentDetails/videoId,snippet/resourceId/videoId,snippet/title,status/privacyStatus)',
  });
  const deadline = Date.now() + YOUTUBE_PLAYLIST_MANIFEST_TIMEOUT_MS;
  const seenPageTokens = new Set<string>();
  const videoIds: string[] = [];
  const titles: string[] = [];
  let expectedTotal: number | null = null;
  let receivedItems = 0;
  let pageToken: string | null = null;

  try {
    while (true) {
      if (pageToken) params.set('pageToken', pageToken);
      else params.delete('pageToken');

      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        return json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_INCOMPLETE' }, 502, headers);
      }
      const { response, payload } = await fetchJsonWithTimeout(
        `${YOUTUBE_PLAYLIST_ITEMS_API}?${params.toString()}`,
        { headers: { 'x-goog-api-key': apiKey } },
        Math.min(8_000, remainingMs),
      );
      if (!response.ok) {
        const upstreamError = normalizeUpstreamError(payload);
        reportYoutubeRefusal('playlist', response.status, payload);
        return json(
          {
            error: 'YOUTUBE_PLAYLIST_RESOLUTION_FAILED',
            upstreamStatus: response.status,
            reason: upstreamError.reason,
          },
          getClientStatusForUpstreamError(response.status, upstreamError.reason),
          headers,
        );
      }

      const page = parsePlaylistManifestPage(payload);
      if (!page || (expectedTotal !== null && page.totalResults !== expectedTotal)) {
        return json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_INCOMPLETE' }, 502, headers);
      }
      expectedTotal ??= page.totalResults;
      if (expectedTotal > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS) {
        return json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_TOO_LARGE' }, 413, headers);
      }

      receivedItems += page.items.length;
      if (receivedItems > YOUTUBE_PLAYLIST_MANIFEST_MAX_ITEMS) {
        return json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_TOO_LARGE' }, 413, headers);
      }
      for (const item of page.items) {
        const playable = normalizePlaylistManifestItem(item);
        if (!playable) continue;
        videoIds.push(playable.videoId);
        titles.push(playable.title);
      }

      if (!page.nextPageToken) {
        if (receivedItems !== expectedTotal) {
          return json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_INCOMPLETE' }, 502, headers);
        }
        break;
      }
      if (
        page.items.length === 0 ||
        receivedItems >= expectedTotal ||
        seenPageTokens.has(page.nextPageToken)
      ) {
        return json({ error: 'YOUTUBE_PLAYLIST_MANIFEST_INCOMPLETE' }, 502, headers);
      }
      seenPageTokens.add(page.nextPageToken);
      pageToken = page.nextPageToken;
    }

    const firstVideoId = videoIds[0];
    const firstTitle = titles[0];
    if (!firstVideoId || !firstTitle) {
      return json({ error: 'YOUTUBE_PLAYLIST_HAS_NO_PLAYABLE_ENTRY' }, 404, headers);
    }
    return json(
      {
        playlistId,
        videoId: firstVideoId,
        videoIds,
        title: firstTitle,
        ...(wantsTitles ? { titles } : {}),
      },
      200,
      headers,
    );
  } catch (error) {
    reportYoutubeFailure('playlist', upstreamFailure(error));
    return json({ error: 'YOUTUBE_PLAYLIST_RESOLUTION_PROXY_FAILED' }, 502, headers);
  }
}

function parseTurnTtl(env: AppEnv) {
  const configuredTtl =
    typeof env.CLOUDFLARE_TURN_TTL === 'string'
      ? env.CLOUDFLARE_TURN_TTL
      : typeof env.CF_TURN_TTL === 'string'
        ? env.CF_TURN_TTL
        : '';
  const parsed = Number.parseInt(configuredTtl, 10);
  if (!Number.isFinite(parsed)) return CLOUDFLARE_TURN_TTL_DEFAULT;
  return Math.min(CLOUDFLARE_TURN_TTL_MAX, Math.max(CLOUDFLARE_TURN_TTL_MIN, parsed));
}

function normalizeUrls(value: unknown): string[] {
  const urls = Array.isArray(value) ? value : [value];
  return urls.filter((url): url is string => {
    if (typeof url !== 'string') return false;
    if (!/^(stun|turn|turns):/i.test(url)) return false;
    return !/^turns?:turn\.cloudflare\.com:53(?:[/?]|$)/i.test(url);
  });
}

interface NormalizedIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
  credentialType?: 'password' | 'oauth';
}

function normalizeIceServers(value: unknown): NormalizedIceServer[] {
  if (!Array.isArray(value)) return [];
  const result: NormalizedIceServer[] = [];
  for (const item of value) {
    if (!isJsonObject(item)) continue;
    const urls = normalizeUrls(item.urls);
    if (urls.length === 0) continue;
    const hasTurn = urls.some((url) => /^turns?:/i.test(url));
    if (hasTurn && (!item.username || !item.credential)) continue;
    const firstUrl = urls[0];
    if (!firstUrl) continue;
    const server: NormalizedIceServer = { urls: urls.length === 1 ? firstUrl : urls };
    if (typeof item.username === 'string' && item.username) server.username = item.username;
    if (typeof item.credential === 'string' && item.credential) {
      server.credential = item.credential;
    }
    if (item.credentialType === 'password' || item.credentialType === 'oauth') {
      server.credentialType = item.credentialType;
    }
    result.push(server);
  }
  return result;
}

async function getCloudflareIceServers(env: AppEnv) {
  const keyId = env.CLOUDFLARE_TURN_KEY_ID || env.CF_TURN_KEY_ID || '';
  const apiToken =
    env.CLOUDFLARE_TURN_API_TOKEN || env.CF_TURN_API_TOKEN || env.CLOUDFLARE_API_TOKEN || '';
  if (!keyId || !apiToken) return null;

  const endpoint = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(
    keyId,
  )}/credentials/generate-ice-servers`;
  const { response, payload } = await fetchJsonWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ttl: parseTurnTtl(env) }),
  });
  if (!response.ok) throw new Error(`CLOUDFLARE_TURN_HTTP_${response.status}`);

  const iceServers = normalizeIceServers(isJsonObject(payload) ? payload.iceServers : undefined);
  const hasTurn = iceServers.some((server) =>
    normalizeUrls(server.urls).some((url) => /^turns?:/i.test(url)),
  );
  if (!hasTurn) throw new Error('CLOUDFLARE_TURN_SERVERS_MISSING');
  return { provider: 'cloudflare', ttl: parseTurnTtl(env), iceServers };
}

async function handleTurnConfig(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'GET, OPTIONS', env);
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'GET', headers);
  if (methodResponse) return methodResponse;
  const guard = await guardSensitiveRequest(request, env, trust, 'turn', 'turn-config', 60, {
    authenticatedRateLimit: ROOM_BURST_TURN_LIMIT,
    // A route hand-off may leave one paid request committed after its browser
    // consumer was cancelled. Keep a bounded recovery allowance without
    // turning the shared Private Relay egress IP into the per-user authority.
    perCapabilityLimit: 8,
    combinePerCapabilityRateLimit: true,
    limitByAddressBlock: true,
  });
  if (guard) return guard;

  try {
    const cloudflareConfig = await getCloudflareIceServers(env);
    if (cloudflareConfig) return json(cloudflareConfig, 200, headers);
    warnOncePerMinute('[TURN] Cloudflare config failed', { reason: 'not_configured' });
  } catch (error) {
    warnOncePerMinute('[TURN] Cloudflare config failed', upstreamFailure(error));
  }
  return json({ error: 'TURN_CONFIG_UNAVAILABLE' }, 503, headers);
}

function hasExactObjectKeys(value: JsonObject, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const normalizedExpected = [...expected].sort();
  return (
    actual.length === normalizedExpected.length &&
    actual.every((key, index) => key === normalizedExpected[index])
  );
}

function standardSignalingBridgeNamespace(env: AppEnv): AppDurableObjectNamespace | null {
  const namespace = env?.PRO_SIGNALING_ROOMS;
  return namespace &&
    typeof namespace.idFromName === 'function' &&
    typeof namespace.get === 'function'
    ? namespace
    : null;
}

function standardSignalingBridgeStub(
  namespace: AppDurableObjectNamespace,
  sessionId: string,
): AppDurableObjectStub {
  return namespace.get(namespace.idFromName(`${STANDARD_HTTP_BRIDGE_OBJECT_PREFIX}${sessionId}`));
}

function standardSignalingBridgeHeaders(corsHeaders: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-store, max-age=0, must-revalidate',
    'Content-Type': 'application/json; charset=utf-8',
  };
  new Headers(corsHeaders).forEach((value, name) => {
    headers[name] = value;
  });
  return headers;
}

type StandardSignalingBridgeOperation = 'open' | 'send' | 'poll' | 'close';
// Without a usable response: the service-binding reasons (and `unknown`, which
// fetchServiceBindingResponse never leaves unreported). With one: the rest.
type StandardSignalingBridgeFailureReason =
  ServiceBindingFailureReason | 'unknown' | 'invalid_utf8' | 'content_type' | 'upstream_status';

interface StandardSignalingBridgeCall {
  readonly operation: StandardSignalingBridgeOperation;
  readonly upstream: { response: Response; bytes: Uint8Array } | null;
  readonly failure: { reason: ServiceBindingFailureReason; error: unknown } | null;
  readonly elapsedMs: number;
  readonly timeoutMs: number;
}

async function callStandardSignalingBridge(
  stub: AppDurableObjectStub,
  operation: StandardSignalingBridgeOperation,
  body: JsonObject,
  timeoutMs: number,
): Promise<StandardSignalingBridgeCall> {
  let failure: StandardSignalingBridgeCall['failure'] = null;
  const startedAt = Date.now();
  const upstream = await fetchServiceBindingResponse(
    (request) => stub.fetch(request),
    new Request('https://signaling.internal' + bridgePaths[operation], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MXQR-Standard-HTTP-Bridge': STANDARD_HTTP_BRIDGE_HEADER_VALUE,
      },
      body: JSON.stringify(body),
    }),
    STANDARD_SIGNALING_BRIDGE_BODY_MAX_BYTES,
    timeoutMs,
    (reason, error) => {
      failure ??= { reason, error };
    },
  );
  return {
    operation,
    upstream,
    failure,
    elapsedMs: Math.max(0, Date.now() - startedAt),
    timeoutMs,
  };
}

// 5xx codes of the signaling bridge object. A diagnostic copies only these
// exact values, so upstream response text can never become log text.
const STANDARD_SIGNALING_BRIDGE_UPSTREAM_ERROR_CODES = new Set([
  'STANDARD_HTTP_BRIDGE_UNAVAILABLE',
  'STANDARD_HTTP_BRIDGE_UPSTREAM_UNAVAILABLE',
  'STANDARD_HTTP_BRIDGE_UPSTREAM_REJECTED',
  'STANDARD_HTTP_BRIDGE_SEND_FAILED',
]);
const STANDARD_SIGNALING_BRIDGE_ERROR_TYPES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'DOMException',
  'AbortError',
  'TimeoutError',
  'ResponseBodyTooLargeError',
]);

function standardSignalingBridgeProperty(value: unknown, key: string): unknown {
  try {
    return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  } catch {
    return undefined;
  }
}

function standardSignalingBridgeMediaType(response: Response): string {
  const value = response.headers.get('Content-Type');
  if (value === null) return 'none';
  const mediaType = (value.split(';', 1)[0] || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(mediaType)
    ? mediaType
    : 'invalid';
}

/**
 * One credential-free record per failed bridge response. Room and peer IDs,
 * session data, tokens, IPs, URLs and upstream or exception text stay out: only
 * fixed categories, allowlisted codes, durations and the request's Ray ID.
 */
function reportStandardSignalingBridgeFailure(
  request: Request,
  call: StandardSignalingBridgeCall,
  reason: StandardSignalingBridgeFailureReason,
  status: number,
): void {
  try {
    const response = call.upstream?.response ?? null;
    let upstreamError: string | null = null;
    if (call.upstream && reason === 'upstream_status') {
      const payload = parseServiceJsonBytes(call.upstream.bytes);
      const code = isJsonObject(payload) ? payload.error : undefined;
      upstreamError =
        typeof code === 'string' && STANDARD_SIGNALING_BRIDGE_UPSTREAM_ERROR_CODES.has(code)
          ? code
          : 'unknown';
    }
    const error = call.failure?.error;
    const errorName = standardSignalingBridgeProperty(error, 'name');
    const rayId = request.headers.get('CF-Ray') || '';
    console.error({
      diagnostic: 'standard_signaling_bridge',
      schema: 1,
      operation: call.operation,
      reason,
      status,
      upstreamStatus: response?.status ?? null,
      upstreamContentType: response ? standardSignalingBridgeMediaType(response) : null,
      upstreamError,
      errorType:
        error === undefined
          ? null
          : typeof errorName === 'string' && STANDARD_SIGNALING_BRIDGE_ERROR_TYPES.has(errorName)
            ? errorName
            : 'unknown',
      retryable: standardSignalingBridgeProperty(error, 'retryable') === true,
      overloaded: standardSignalingBridgeProperty(error, 'overloaded') === true,
      remote: standardSignalingBridgeProperty(error, 'remote') === true,
      elapsedMs: call.elapsedMs,
      timeoutMs: call.timeoutMs,
      rayId: /^[0-9a-f]{16}(?:-[A-Z]{3,4})?$/.test(rayId) ? rayId : null,
    });
  } catch {
    // Diagnostics must never replace the bounded bridge response.
  }
}

function standardSignalingBridgeUpstreamResponse(
  request: Request,
  call: StandardSignalingBridgeCall,
  corsHeaders: HeadersInit,
): Response {
  const headers = standardSignalingBridgeHeaders(corsHeaders);
  const upstream = call.upstream;
  if (!upstream || !isValidUtf8(upstream.bytes)) {
    reportStandardSignalingBridgeFailure(
      request,
      call,
      upstream ? 'invalid_utf8' : (call.failure?.reason ?? 'unknown'),
      502,
    );
    return json({ error: 'STANDARD_SIGNALING_BRIDGE_UNAVAILABLE' }, 502, headers);
  }
  const contentType = upstream.response.headers.get('Content-Type') || '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    reportStandardSignalingBridgeFailure(request, call, 'content_type', 502);
    return json({ error: 'STANDARD_SIGNALING_BRIDGE_INVALID_RESPONSE' }, 502, headers);
  }
  // The bridge object's own 5xx JSON (for example a refused room socket) is
  // passed through unchanged; record which one the client received.
  if (upstream.response.status >= 500) {
    reportStandardSignalingBridgeFailure(
      request,
      call,
      'upstream_status',
      upstream.response.status,
    );
  }
  return withSecurityHeaders(
    new Response(upstream.bytes.byteLength > 0 ? new Uint8Array(upstream.bytes).buffer : null, {
      status: upstream.response.status,
      headers,
    }),
  );
}

async function handleStandardSignalingBridge(request: Request, env: AppEnv, url: URL) {
  const trust = trustedCors(request, 'POST, OPTIONS', env);
  const headers = standardSignalingBridgeHeaders(trust.headers);
  if (request.method === 'OPTIONS') {
    return withSecurityHeaders(new Response(null, { status: 204, headers: trust.headers }));
  }
  if (request.method !== 'POST' || url.search || url.hash) {
    return json({ error: 'Method not allowed' }, 405, headers);
  }
  if (!trust.isTrusted) return json({ error: 'Forbidden' }, 403, headers);
  if (hasInvalidCapabilitySecret(env) || !isCapabilityAuthEnabled(env)) {
    return json({ error: 'CAPABILITY_NOT_CONFIGURED' }, 503, headers);
  }
  const namespace = standardSignalingBridgeNamespace(env);
  if (!namespace) {
    return json({ error: 'STANDARD_SIGNALING_BRIDGE_UNAVAILABLE' }, 503, headers);
  }

  if (url.pathname === `${STANDARD_SIGNALING_BRIDGE_PREFIX}/open`) {
    const parsed = await readJsonBodyLimited(request, STANDARD_SIGNALING_BRIDGE_BODY_MAX_BYTES);
    if (!('value' in parsed)) return jsonBodyError(parsed, headers);
    const body = parsed.value;
    if (
      !isJsonObject(body) ||
      !hasExactObjectKeys(body, ['roomId', 'role', 'peerId']) ||
      typeof body.roomId !== 'string' ||
      !STANDARD_SIGNALING_ROOM_ID_RE.test(body.roomId) ||
      (body.role !== 'host' && body.role !== 'guest') ||
      !isValidPeerId(body.peerId)
    ) {
      return json({ error: 'INVALID_STANDARD_SIGNALING_BRIDGE_REQUEST' }, 400, headers);
    }
    const guard = await guardSensitiveRequest(
      request,
      env,
      trust,
      'standard-signaling',
      'standard-http-bridge-open',
      STANDARD_SIGNALING_BRIDGE_OPEN_BURST_LIMIT,
      {
        authenticatedRateLimit: STANDARD_SIGNALING_BRIDGE_OPEN_BURST_LIMIT,
        perCapabilityLimit: STANDARD_SIGNALING_BRIDGE_OPEN_PER_CAPABILITY_LIMIT,
        combinePerCapabilityRateLimit: true,
      },
    );
    if (guard) return guard;

    const sessionId = randomNonce(24);
    const generation = randomNonce(16);
    const capability = await createStandardSignalingBridgeCapability(
      {
        sessionId,
        generation,
        roomId: body.roomId,
        role: body.role,
        peerId: body.peerId,
      },
      env,
    );
    const call = await callStandardSignalingBridge(
      standardSignalingBridgeStub(namespace, sessionId),
      'open',
      {
        v: 1,
        sessionId,
        generation,
        roomId: body.roomId,
        role: body.role,
        peerId: body.peerId,
      },
      STANDARD_SIGNALING_BRIDGE_CALL_TIMEOUT_MS,
    );
    const payload = call.upstream ? parseServiceJsonBytes(call.upstream.bytes) : null;
    if (!call.upstream?.response.ok || !isJsonObject(payload) || payload.ok !== true) {
      return standardSignalingBridgeUpstreamResponse(request, call, trust.headers);
    }
    return json({ sessionToken: capability.token }, 200, headers);
  }

  const operation =
    url.pathname === `${STANDARD_SIGNALING_BRIDGE_PREFIX}/send`
      ? 'send'
      : url.pathname === `${STANDARD_SIGNALING_BRIDGE_PREFIX}/poll`
        ? 'poll'
        : url.pathname === `${STANDARD_SIGNALING_BRIDGE_PREFIX}/close`
          ? 'close'
          : null;
  if (!operation) return json({ error: 'NOT_FOUND' }, 404, headers);

  const token = readBearerToken(request);
  const capability = await verifyStandardSignalingBridgeCapability(token, env);
  if (!capability) {
    return json({ error: 'STANDARD_SIGNALING_BRIDGE_SESSION_REQUIRED' }, 401, headers);
  }
  const rateIdentity = (
    await hmacSha256(getCapabilitySecret(env), `standard-http-bridge-rate:${token}`)
  ).slice(0, 43);
  const rate = await checkPaidRateLimit(
    request,
    env,
    'standard-http-bridge-session',
    STANDARD_SIGNALING_BRIDGE_SESSION_REQUEST_LIMIT,
    60,
    rateIdentity,
    { identityIsPseudonymous: true },
  );
  if (rate.status !== 'ok') return rateLimitUnavailableResponse(headers);
  if (!rate.allowed) return rateLimitResponse(headers, rate.retryAfterSeconds);

  let clientBody: unknown = null;
  if (operation === 'send' || operation === 'poll') {
    const parsed = await readJsonBodyLimited(request, STANDARD_SIGNALING_BRIDGE_BODY_MAX_BYTES);
    if (!('value' in parsed)) return jsonBodyError(parsed, headers);
    clientBody = parsed.value;
  }
  const call = await callStandardSignalingBridge(
    standardSignalingBridgeStub(namespace, capability.sessionId),
    operation,
    {
      v: 1,
      sessionId: capability.sessionId,
      generation: capability.generation,
      roomId: capability.roomId,
      role: capability.role,
      peerId: capability.peerId,
      ...(operation === 'send' || operation === 'poll' ? { request: clientBody } : {}),
    },
    operation === 'poll'
      ? STANDARD_SIGNALING_BRIDGE_POLL_TIMEOUT_MS
      : STANDARD_SIGNALING_BRIDGE_CALL_TIMEOUT_MS,
  );
  return standardSignalingBridgeUpstreamResponse(request, call, trust.headers);
}

// ── Public status page (musixquare.com/status; resource record RO-57) ───────
// The status modules are pure and get this Worker's private helpers here, as
// scheduled() passes them to its other jobs. The ledger's only writer is
// cloudflare/status-store.ts; its two entry points are the status cron (rooms
// and pro rows) and the browser monitor's OIDC report (website and connection
// rows). Paths, schedules and timing come from cloudflare/status-contract.ts.

function statusApiDeps(env: AppEnv, ctx: AppExecutionContext | undefined): StatusApiDependencies {
  return {
    json,
    withoutBodyForHead,
    methodAllowed: adminApiMethodAllowed,
    adminDb: () => getAdminDb(env),
    // The route is on the maintenance bypass, which skips the gate's refresh.
    readMaintenance: async () => {
      const state = await readServiceMaintenance(env, { context: ctx });
      return state.controlUnavailable === true
        ? { ...state, failure: lastServiceMaintenanceReadFailure(env) }
        : state;
    },
    readStatusNote: () => readPublicStatusNote(env),
    edgeCache: getAppDefaultCache,
    waitUntil: ctx ? (promise) => ctx.waitUntil(promise) : undefined,
  };
}

function statusOpsDeps(env: AppEnv): StatusOpsDeps {
  return {
    json,
    checkPaidRateLimit: (request, endpoint, limit, windowSec) =>
      checkPaidRateLimit(request, env, endpoint, limit, windowSec),
    rateLimitResponse: (retryAfterSeconds) => rateLimitResponse({}, retryAfterSeconds),
    rateLimitUnavailableResponse: () => rateLimitUnavailableResponse(),
    readJsonBodyLimited,
    jsonBodyError: (result) => jsonBodyError(result),
    nowMs: () => Date.now(),
  };
}

/** A report write; it rejects without the ledger, so the route answers 503. */
async function recordStatusReport(env: AppEnv, rows: readonly StatusCheckRow[]) {
  const db = getAdminDb(env);
  if (!db) throw new Error('Status check ledger unavailable');
  await recordStatusChecks(db, rows);
}

/** The binding-only claim on the code's signaling room object (never counted). */
function claimStatusProbe(env: AppEnv, roomId: string): Promise<StatusProbeClaimOutcome> {
  return claimStatusProbeRoom({
    namespace: standardSignalingBridgeNamespace(env),
    roomId,
    fetchBounded: (stub, request) =>
      fetchServiceBindingResponse(
        (input) => stub.fetch(input),
        request,
        STATUS_PROBE_CLAIM_REPLY_MAX_BYTES,
      ),
  });
}

/** A random Standard room code (100000 to 999999) for one rooms check. */
function randomStatusProbeRoomId(): string {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  // The modulo bias over 900,000 codes is negligible for a probe code.
  return String(100_000 + ((values[0] ?? 0) % 900_000));
}

/**
 * The pro check: a read-only bootstrap of the built-in canary room through the
 * PRO front door, as the App build it serves (a PRO entry below the floor
 * answers 426). It creates no session, presence or room.
 */
async function fetchStatusProBootstrap(
  env: AppEnv,
  appBuild: number,
): Promise<StatusProBootstrapAnswer | null> {
  const proRoomPublicApi = env.PRO_ROOM_PUBLIC_API;
  if (!proRoomPublicApi || typeof proRoomPublicApi.fetch !== 'function') return null;
  const upstream = await fetchServiceBindingResponse(
    (input) => proRoomPublicApi.fetch(input),
    new Request(
      new URL(proRoomPath(STATUS_PRO_PROBE_ROOM_CODE) + '/bootstrap', PRO_ROOM_UPSTREAM_ORIGIN),
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Origin: 'https://musixquare.com',
          [APP_BUILD_HEADER]: String(appBuild),
          ...PRO_ENTRY_POLICY_HEADERS,
        },
        redirect: 'manual',
      },
    ),
    PRO_ROOM_SERVICE_CONTROL_RESPONSE_MAX_BYTES,
  );
  return upstream ? { status: upstream.response.status, bytes: upstream.bytes } : null;
}

function statusServerCheckDeps(
  env: AppEnv,
  ctx: AppExecutionContext,
  maintenance: ServiceMaintenanceState,
  scheduledTime: unknown,
): StatusServerCheckDeps<AppDurableObjectNamespace, AppDurableObjectStub> {
  const adminDb = getAdminDb(env);
  const namespace = standardSignalingBridgeNamespace(env);
  return {
    nowMs: () => Date.now(),
    scheduledTimeMs: typeof scheduledTime === 'number' ? scheduledTime : Date.now(),
    maintenance,
    record: adminDb ? (rows) => recordStatusChecks(adminDb, rows) : null,
    prune: adminDb ? (beforeMs) => pruneStatusChecks(adminDb, beforeMs) : null,
    readServedAppBuild: () => readServedAppBuild(env),
    claim: (roomId) => claimStatusProbe(env, roomId),
    bridge: namespace
      ? {
          namespace,
          stub: standardSignalingBridgeStub,
          call: (stub, operation, body, timeoutMs) => {
            const call = callStandardSignalingBridge(stub, operation, body, timeoutMs);
            // A close the run's deadline no longer awaits still reaches the
            // bridge after scheduled() returns.
            if (operation === 'close') ctx.waitUntil(call);
            return call;
          },
          callTimeoutMs: STANDARD_SIGNALING_BRIDGE_CALL_TIMEOUT_MS,
          pollTimeoutMs: STANDARD_SIGNALING_BRIDGE_POLL_TIMEOUT_MS,
        }
      : null,
    randomNonce,
    randomRoomId: randomStatusProbeRoomId,
    fetchProBootstrap: (appBuild) => fetchStatusProBootstrap(env, appBuild),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    // Fixed event names and reason codes only: never a room code or a body.
    warn: (event, fields) => console.warn({ diagnostic: 'status_checks', event, ...fields }),
  };
}

/**
 * Envs whose missing dispatch token was already reported. A Worker's env
 * lives as long as its isolate, so this bounds that setup warning to one per
 * isolate without a timer, as servedAppBuildByAssets keys its memo by binding.
 */
const statusDispatchUnconfiguredReported = new WeakSet<object>();

/**
 * The browser checks' starter (cloudflare/status-dispatch.ts): GitHub's
 * workflow dispatch with the MXQR_STATUS_MONITOR_DISPATCH_TOKEN secret.
 */
function statusDispatchDeps(env: AppEnv): StatusDispatchDeps<ReturnType<typeof setTimeout>> {
  return {
    token: env.MXQR_STATUS_MONITOR_DISPATCH_TOKEN,
    fetch: (url, init) => fetch(url, init),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (timer) => clearTimeout(timer),
    warn: (fields) => {
      if (fields.outcome === 'unconfigured') {
        if (statusDispatchUnconfiguredReported.has(env)) return;
        statusDispatchUnconfiguredReported.add(env);
      }
      // The outcome and GitHub's HTTP status only: never the token or a body.
      console.warn({ diagnostic: 'status_dispatch', ...fields });
    },
  };
}

function getRealtimeEnv(env: AppEnv) {
  return {
    appId: String(
      env.CLOUDFLARE_REALTIME_APP_ID ||
        env.CLOUDFLARE_CALLS_APP_ID ||
        env.CLOUDFLARE_SFU_APP_ID ||
        '',
    ).trim(),
    appSecret: String(
      env.CLOUDFLARE_REALTIME_APP_SECRET ||
        env.CLOUDFLARE_REALTIME_API_TOKEN ||
        env.CLOUDFLARE_CALLS_APP_SECRET ||
        env.CLOUDFLARE_CALLS_API_TOKEN ||
        env.CLOUDFLARE_SFU_APP_SECRET ||
        env.CLOUDFLARE_SFU_API_TOKEN ||
        '',
    ).trim(),
  };
}

function buildRealtimeRequest(
  action: unknown,
  appId: string,
  sessionId: string,
  correlationId: string,
) {
  const encodedAppId = encodeURIComponent(appId);
  const encodedSessionId = sessionId ? encodeURIComponent(sessionId) : '';
  const query =
    typeof correlationId === 'string' && correlationId
      ? `?correlationId=${encodeURIComponent(correlationId.slice(0, 128))}`
      : '';
  switch (action) {
    case 'new-session':
      return {
        method: 'POST',
        url: `${REALTIME_API_BASE}/apps/${encodedAppId}/sessions/new${query}`,
      };
    case 'tracks-new':
      return {
        method: 'POST',
        url: `${REALTIME_API_BASE}/apps/${encodedAppId}/sessions/${encodedSessionId}/tracks/new`,
      };
    case 'renegotiate':
      return {
        method: 'PUT',
        url: `${REALTIME_API_BASE}/apps/${encodedAppId}/sessions/${encodedSessionId}/renegotiate`,
      };
    case 'tracks-close':
      return {
        method: 'PUT',
        url: `${REALTIME_API_BASE}/apps/${encodedAppId}/sessions/${encodedSessionId}/tracks/close`,
      };
    default:
      return null;
  }
}

function shouldSendPayloadBody(action: string, payload: JsonObject) {
  if (action !== 'new-session') return true;
  return Object.keys(payload).length > 0;
}

async function handleRealtime(request: Request, env: AppEnv) {
  const trust = trustedCors(request, 'POST, OPTIONS', env);
  const { headers } = trust;
  const methodResponse = corsMethodResponse(request, 'POST', headers);
  if (methodResponse) return methodResponse;

  const parsedBody = await readJsonBodyLimited(request, REALTIME_JSON_BODY_MAX_BYTES);
  if (!('value' in parsedBody)) return jsonBodyError(parsedBody, headers);
  const body = parsedBody.value;
  if (!isJsonObject(body)) {
    return json({ error: 'Invalid JSON body' }, 400, headers);
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  const isNewSession = action === 'new-session';
  const guard = await guardSensitiveRequest(
    request,
    env,
    trust,
    'realtime',
    isNewSession ? 'realtime-new-session' : 'realtime-mutation',
    30,
    {
      authenticatedRateLimit: isNewSession
        ? ROOM_BURST_REALTIME_NEW_SESSION_LIMIT
        : ROOM_BURST_REALTIME_MUTATION_LIMIT,
      perCapabilityLimit: isNewSession
        ? REALTIME_NEW_SESSION_PER_CAPABILITY_LIMIT
        : REALTIME_MUTATION_PER_CAPABILITY_LIMIT,
      limitByAddressBlock: true,
    },
  );
  if (guard) return guard;

  const { appId, appSecret } = getRealtimeEnv(env);
  if (!appId || appSecret.length < HMAC_SECRET_MIN_LENGTH) {
    warnOncePerMinute('[Realtime] Cloudflare relay failed', { reason: 'not_configured' });
    return json({ error: 'REALTIME_SFU_UNAVAILABLE' }, 503, headers);
  }

  const correlationId = typeof body.correlationId === 'string' ? body.correlationId : '';
  const realtimeRequest = buildRealtimeRequest(action, appId, sessionId, correlationId);
  if (!realtimeRequest) return json({ error: 'Unsupported action' }, 400, headers);
  if (action !== 'new-session') {
    if (!isValidRealtimeSessionId(sessionId)) {
      return json({ error: 'Invalid sessionId' }, 400, headers);
    }
    const sessionOwnerToken =
      typeof body.sessionOwnerToken === 'string' ? body.sessionOwnerToken : '';
    const ownsSession = await verifyRealtimeSessionCapability(
      sessionOwnerToken,
      sessionId,
      appId,
      appSecret,
    );
    if (!ownsSession) {
      return json({ error: 'REALTIME_SESSION_CAPABILITY_REQUIRED' }, 403, headers);
    }
    const sessionRateIdentity = (await hmacSha256(appSecret, `rate:${sessionOwnerToken}`)).slice(
      0,
      32,
    );
    const sessionRate = await checkPaidRateLimit(
      request,
      env,
      'realtime-session-mutation',
      REALTIME_MUTATION_PER_SESSION_LIMIT,
      60,
      sessionRateIdentity,
    );
    if (sessionRate.status !== 'ok') return rateLimitUnavailableResponse(headers);
    if (!sessionRate.allowed) return rateLimitResponse(headers, sessionRate.retryAfterSeconds);
  }

  try {
    const payload = isJsonObject(body.payload) ? body.payload : {};
    const requestBody = shouldSendPayloadBody(action, payload)
      ? JSON.stringify(payload)
      : undefined;
    const requestOptions: RequestInit = {
      method: realtimeRequest.method,
      headers: {
        Authorization: `Bearer ${appSecret}`,
        'Content-Type': 'application/json',
      },
    };
    if (requestBody !== undefined) requestOptions.body = requestBody;
    const { response: cfResponse, bytes } = await fetchAndConsumeWithTimeout(
      realtimeRequest.url,
      requestOptions,
      UPSTREAM_JSON_TIMEOUT_MS,
      async (response, signal) => ({
        response,
        bytes: await readResponseBodyLimited(response, UPSTREAM_JSON_RESPONSE_MAX_BYTES, signal),
      }),
    );
    if (!cfResponse.ok) {
      warnOncePerMinute('[Realtime] Cloudflare relay refused a request', {
        action,
        status: cfResponse.status,
      });
    }
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
    let responseBody: unknown;
    try {
      responseBody = text ? JSON.parse(text) : {};
    } catch {
      responseBody = { raw: text };
    }
    if (action === 'new-session' && cfResponse.ok && isJsonObject(responseBody)) {
      const responseSessionId = responseBody.sessionId;
      if (typeof responseSessionId !== 'string' || !isValidRealtimeSessionId(responseSessionId)) {
        return json(responseBody, cfResponse.status, headers);
      }
      responseBody.sessionOwnerToken = await createRealtimeSessionCapability(
        responseSessionId,
        appId,
        appSecret,
      );
    }
    return json(responseBody, cfResponse.status, headers);
  } catch (error) {
    warnOncePerMinute('[Realtime] Cloudflare relay failed', {
      action,
      reason: logErrorClass(error),
    });
    return json(
      {
        error: 'CLOUDFLARE_REALTIME_PROXY_FAILED',
        message: error instanceof Error ? error.message : String(error),
      },
      502,
      headers,
    );
  }
}

function esc(value: string) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeJsonForHtmlScript(value: {
  '@context': string;
  '@type': string;
  headline: unknown;
  description: unknown;
  datePublished: string | undefined;
  image: unknown;
  url: string;
  mainEntityOfPage: string;
  publisher: { '@type': string; name: string; url: string };
}) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function replaceMetaProperty(html: string, property: string, content: string) {
  return html.replace(
    new RegExp(`<meta\\b(?=[^>]*\\bproperty=["']${property}["'])[^>]*>`, 'i'),
    `<meta property="${property}" content="${esc(content)}" />`,
  );
}

function replaceMetaName(html: string, name: string, content: string) {
  return html.replace(
    new RegExp(`<meta\\b(?=[^>]*\\bname=["']${name}["'])[^>]*>`, 'i'),
    `<meta name="${name}" content="${esc(content)}" />`,
  );
}

function replaceCanonicalLink(html: string, href: string) {
  return html.replace(
    /<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i,
    `<link rel="canonical" href="${esc(href)}" />`,
  );
}

function rewriteInviteMeta(html: string, code: string, origin: string) {
  const imageUrl = `${origin}/og-invite.png`;
  const pageUrl = `${origin}/${code}`;
  const title = `Session ${code} · MUSIXQUARE`;
  const description = `Join a MUSIXQUARE session with code ${code}.`;
  const alt = `MUSIXQUARE · Session ${code}`;

  let rewritten = html;
  // Phone browsers share and bookmark the canonical link, not the address.
  rewritten = replaceCanonicalLink(rewritten, pageUrl);
  rewritten = replaceMetaProperty(rewritten, 'og:url', pageUrl);
  rewritten = replaceMetaProperty(rewritten, 'og:title', title);
  rewritten = replaceMetaProperty(rewritten, 'og:description', description);
  rewritten = replaceMetaProperty(rewritten, 'og:image', imageUrl);
  rewritten = replaceMetaProperty(rewritten, 'og:image:alt', alt);
  rewritten = replaceMetaName(rewritten, 'twitter:title', title);
  rewritten = replaceMetaName(rewritten, 'twitter:description', description);
  rewritten = replaceMetaName(rewritten, 'twitter:image', imageUrl);
  return rewritten;
}

function readCdata(value: unknown) {
  const match = String(value ?? '')
    .trim()
    .match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  return match?.[1];
}

function stripCdata(value: unknown) {
  return readCdata(value) ?? String(value ?? '').trim();
}

/** A numeric character reference, or its own text when it names no character. */
function numericReferenceText(match: string, code: string, radix: 10 | 16) {
  const point = Number.parseInt(code, radix);
  return point <= 0x10ffff ? String.fromCodePoint(point) : match;
}

function decodeXmlText(value: string | undefined) {
  return stripCdata(value)
    .replace(/&(?:#\d+|#x[0-9a-f]+);/gi, (reference) => decodeHtmlEntityText(reference))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeRegExp(value: string) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readRssTagSource(xml: string | undefined, tagName: string) {
  const tag = escapeRegExp(tagName);
  const match = String(xml).match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match?.[1] ?? '';
}

function readRssTag(xml: string | undefined, tagName: string) {
  return decodeXmlText(readRssTagSource(xml, tagName));
}

/**
 * The article HTML of a feed item. CDATA already holds the HTML itself, where
 * "&lt;" is a character the author wrote: decoding it would turn that text
 * into a tag. Only a body whose own markup is escaped still needs decoding.
 */
function readRssHtml(xml: string | undefined, tagName: string) {
  const source = readRssTagSource(xml, tagName);
  const html = readCdata(source);
  return html === undefined || /^\s*&lt;/.test(html) ? decodeXmlText(source) : html;
}

function readRssAttr(xml: string | undefined, tagPattern: string, attrName: string) {
  const tagMatch = String(xml).match(new RegExp(`<${tagPattern}\\b[^>]*>`, 'i'));
  if (!tagMatch) return '';
  const attr = escapeRegExp(attrName);
  const attrMatch = tagMatch[0].match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
  return attrMatch ? decodeXmlText(attrMatch[1]) : '';
}

function isValidSoroSlug(slug: string) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 120;
}

function extractSlugFromUrl(link: string | URL) {
  try {
    const url = new URL(link);
    const post = url.searchParams.get('post') || '';
    if (isValidSoroSlug(post)) return post;
    const parts = url.pathname.split('/').filter(Boolean);
    const slug = parts[parts.length - 1] || '';
    return isValidSoroSlug(slug) ? slug : '';
  } catch {
    return '';
  }
}

function soroArticlePath(slug: string) {
  return `/blog/${slug}`;
}

function sanitizeUrl(value: string | URL) {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch {
    /* invalid URL */
  }
  return '';
}

class ResponseBodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Response body exceeds ${maxBytes} bytes`);
    this.name = 'ResponseBodyTooLargeError';
  }
}

function responseContentLength(response: Response) {
  const value = response.headers.get('content-length');
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  const bytes = Number(value);
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}

type CancelableResponseBody =
  Response | ReadableStream<Uint8Array> | ReadableStreamDefaultReader<Uint8Array>;

function cancelResponseBody(responseOrBody: CancelableResponseBody | null, reason: unknown) {
  const body = responseOrBody instanceof Response ? responseOrBody.body : responseOrBody;
  if (!body) return;
  try {
    Promise.resolve(body.cancel(reason)).catch(() => {});
  } catch {
    // Cancellation is best-effort and must never delay the bounded response.
  }
}

async function readResponseBodyLimited(response: Response, maxBytes: number, signal: AbortSignal) {
  const declaredBytes = responseContentLength(response);
  if (declaredBytes !== null && declaredBytes > maxBytes) {
    cancelResponseBody(response, 'RESPONSE_BODY_TOO_LARGE');
    throw new ResponseBodyTooLargeError(maxBytes);
  }
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let stop!: (outcome: { kind: 'aborted' }) => void;
  const stopped = new Promise<{ kind: 'aborted' }>((resolve) => {
    stop = resolve;
  });
  const abortReason = () =>
    signal.reason instanceof Error ? signal.reason : new Error('Response body read aborted');
  const handleAbort = () => {
    stop({ kind: 'aborted' });
    cancelResponseBody(reader, abortReason());
  };
  if (signal.aborted) handleAbort();
  else signal.addEventListener('abort', handleAbort, { once: true });

  try {
    while (true) {
      if (signal.aborted) throw abortReason();
      const outcome = await Promise.race([
        reader.read().then(
          (value) => ({ kind: 'read' as const, value }),
          () => ({ kind: 'invalid' as const }),
        ),
        stopped,
      ]);
      if (outcome.kind === 'aborted') throw abortReason();
      if (outcome.kind !== 'read') throw new Error('Response body read failed');
      const { done, value } = outcome.value;
      if (signal.aborted) throw abortReason();
      if (done) break;
      if (!value) continue;
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      totalBytes += bytes.byteLength;
      if (totalBytes > maxBytes) {
        cancelResponseBody(reader, 'RESPONSE_BODY_TOO_LARGE');
        throw new ResponseBodyTooLargeError(maxBytes);
      }
      chunks.push(bytes);
    }
  } finally {
    signal.removeEventListener('abort', handleAbort);
    try {
      reader.releaseLock();
    } catch {
      // A non-cooperative stream may still own the timed-out read.
    }
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function fetchAndConsumeWithTimeout<T>(
  resource: string | URL | Request,
  options: RequestInit | undefined,
  timeoutMs: number,
  consume: (response: Response, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeoutError = new Error('Upstream response timed out');
  timeoutError.name = 'TimeoutError';
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  let activeResponse: Response | null = null;
  const operation = Promise.resolve()
    .then(() => fetch(resource, { ...options, signal: controller.signal }))
    .then(async (response) => {
      activeResponse = response;
      if (timedOut) {
        cancelResponseBody(response, timeoutError);
        throw timeoutError;
      }
      try {
        return await consume(response, controller.signal);
      } finally {
        if (!timedOut) activeResponse = null;
      }
    });
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort(timeoutError);
      cancelResponseBody(activeResponse, timeoutError);
      reject(timeoutError);
    }, timeoutMs);
  });
  try {
    // Abort is cooperative. The race is the actual wall-clock bound for a
    // fetch implementation that ignores AbortSignal while resolving headers
    // or for a consumer that stalls after headers. Promise.race also observes
    // any late rejection, while the operation branch cancels a late body.
    return await Promise.race([operation, timeout]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

type ServiceBindingFailureReason = 'response_timeout' | 'body_timeout' | 'fetch' | 'body';

async function fetchServiceBindingResponse(
  fetcher: typeof fetch,
  request: Request,
  maxBytes: number,
  timeoutMs: number = PRO_ROOM_SERVICE_RESPONSE_TIMEOUT_MS,
  // `error` is the rejection behind `fetch` or `body`. It is for summarized
  // diagnostics only and is never part of the bounded response.
  onFailure?: (reason: ServiceBindingFailureReason, error?: unknown) => void,
) {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  let readingBody = false;
  const reportFailure = (reason: ServiceBindingFailureReason, error?: unknown) => {
    try {
      onFailure?.(reason, error);
    } catch {
      /* Diagnostics cannot change the bounded response. */
    }
  };
  const operation = Promise.resolve()
    .then(() => fetcher(new Request(request, { signal: controller.signal })))
    .then(async (response) => {
      if (timedOut) {
        cancelResponseBody(response, 'SERVICE_RESPONSE_TIMEOUT');
        return null;
      }
      readingBody = true;
      const bytes = await readResponseBodyLimited(response, maxBytes, controller.signal);
      return timedOut ? null : { response, bytes };
    })
    // A service binding may reject only after the timeout race has completed.
    // Normalize that late settlement so cleanup never becomes an unhandled task.
    .catch((error: unknown) => {
      if (!timedOut) reportFailure(readingBody ? 'body' : 'fetch', error);
      return null;
    });
  const timeout = new Promise<null>((resolve) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      reportFailure(readingBody ? 'body_timeout' : 'response_timeout');
      controller.abort(new Error('SERVICE_RESPONSE_TIMEOUT'));
      resolve(null);
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

function parseServiceJsonBytes(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return null;
  try {
    const parsed: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes),
    );
    return parsed;
  } catch {
    return null;
  }
}

function isValidUtf8(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return true;
  try {
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function bufferedServiceResponse(response: Response, bytes: Uint8Array, omitBody = false) {
  const statusDisallowsBody = [101, 204, 205, 304].includes(response.status);
  const body =
    omitBody || statusDisallowsBody || bytes.byteLength === 0 ? null : new Uint8Array(bytes).buffer;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function fetchJsonWithTimeout(
  resource: string,
  options: RequestInit = {},
  timeoutMs: number = UPSTREAM_JSON_TIMEOUT_MS,
  maxBytes: number = UPSTREAM_JSON_RESPONSE_MAX_BYTES,
): Promise<{ response: Response; payload: unknown }> {
  return fetchAndConsumeWithTimeout(resource, options, timeoutMs, async (response, signal) => {
    try {
      const bytes = await readResponseBodyLimited(response, maxBytes, signal);
      if (bytes.byteLength === 0) return { response, payload: {} };
      const payload: unknown = JSON.parse(
        new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes),
      );
      return { response, payload };
    } catch (error) {
      // A gateway in front of a service that is down answers with an HTML page.
      if (error instanceof Error) Object.assign(error, { upstreamStatus: response.status });
      throw error;
    }
  });
}

type UpstreamFailure = { status?: number; reason: string };

/** The log fields of a failed fetchJsonWithTimeout, with the status of an unreadable answer. */
function upstreamFailure(error: unknown): UpstreamFailure {
  const reason = logErrorClass(error);
  return error instanceof Error &&
    'upstreamStatus' in error &&
    typeof error.upstreamStatus === 'number'
    ? { status: error.upstreamStatus, reason }
    : { reason };
}

export async function readResponseBodyLimitedForTests(response: Response, maxBytes: number) {
  return readResponseBodyLimited(response, maxBytes, new AbortController().signal);
}

function sanitizeSoroImageSource(value: string | URL) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return '';
    if (url.username || url.password || url.port) return '';
    if (!SORO_IMAGE_ALLOWED_HOSTS.has(url.hostname)) return '';
    url.hash = '';
    return url.href;
  } catch {
    return '';
  }
}

interface SoroArticle {
  title: string;
  slug: string;
  link: string;
  description: string;
  pubDate: string;
  guid: string;
  content: string;
  image: string;
  localImagePath?: string;
}

interface SoroImageMirrorOptions {
  fetchMissing?: boolean;
}

interface SoroFeedLoadOptions {
  /** 'new' leaves out the pictures the stored feed already lists. */
  mirrorImages?: 'all' | 'new';
}

type SoroImageFetchResult =
  | { status: 'fetch-error' | 'invalid-type' | 'too-large' }
  | { status: 'ok'; contentType: string; bytes: Uint8Array };

function contentTypeToSoroImageExt(contentType: string) {
  const rawType = String(contentType || '').split(';')[0] || '';
  const type = rawType.trim().toLowerCase();
  switch (type) {
    case 'image/avif':
      return 'avif';
    case 'image/gif':
      return 'gif';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return '';
  }
}

function imageExtFromUrl(value: string | URL) {
  try {
    const pathname = new URL(value).pathname.toLowerCase();
    const match = pathname.match(/\.([a-z0-9]+)$/);
    const ext = match?.[1] ?? '';
    if (['avif', 'gif', 'jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      return ext === 'jpeg' ? 'jpg' : ext;
    }
  } catch {
    /* invalid URL */
  }
  return '';
}

function isAllowedSoroImageContentType(contentType: string) {
  return Boolean(contentTypeToSoroImageExt(contentType));
}

function legacySoroImageKey(
  article: Pick<SoroArticle, 'slug' | 'image'>,
  contentType: string = '',
) {
  if (!article.slug || !isValidSoroSlug(article.slug)) return '';
  const source = sanitizeSoroImageSource(article.image);
  if (!source) return '';
  const ext = imageExtFromUrl(source) || contentTypeToSoroImageExt(contentType) || 'webp';
  return `${SORO_IMAGE_R2_PREFIX}${article.slug}.${ext}`;
}

async function soroImageKey(
  article: Pick<SoroArticle, 'slug' | 'image'>,
  contentType: string = '',
) {
  const legacyKey = legacySoroImageKey(article, contentType);
  if (!legacyKey) return '';
  // The provider source URL identifies the featured-image version. Keep each
  // version in its own R2 object so replacing an article image never overwrites
  // bytes behind an already-published immutable browser URL.
  const version = bytesToBase64Url(await sha256Bytes(sanitizeSoroImageSource(article.image)));
  return legacyKey.replace(/\.([a-z]+)$/, `.${version}.$1`);
}

function soroImagePublicPath(key: string) {
  return `${SORO_IMAGE_ROUTE_PREFIX}${key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')}`;
}

function soroImageKeyFromPathname(pathname: string) {
  if (!pathname.startsWith(SORO_IMAGE_ROUTE_PREFIX)) return '';
  try {
    const key = decodeURIComponent(pathname.slice(SORO_IMAGE_ROUTE_PREFIX.length));
    if (!key.startsWith(SORO_IMAGE_R2_PREFIX)) return '';
    if (key.includes('..') || key.includes('\\')) return '';
    if (
      !/^featured\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[A-Za-z0-9_-]{43})?\.(?:avif|gif|jpg|png|webp)$/.test(
        key,
      )
    ) {
      return '';
    }
    return key;
  } catch {
    return '';
  }
}

async function ensureSoroImageMirror(
  env: AppEnv,
  article: SoroArticle,
  options: SoroImageMirrorOptions = {},
) {
  if (!article.image) return 'none';
  const sourceUrl = sanitizeSoroImageSource(article.image);
  if (!sourceUrl) return 'invalid-source';
  if (!env.SORO_IMAGE_BUCKET) return 'unbound';

  const key = await soroImageKey(article);
  if (!key) return 'invalid-key';
  const localPath = soroImagePublicPath(key);

  let existing: AppR2Object | null = null;
  try {
    existing = await env.SORO_IMAGE_BUCKET.head(key);
  } catch {
    existing = null;
  }

  // The key names this exact source image, so a stored object is never stale.
  if (existing) {
    article.localImagePath = localPath;
    return 'cached';
  }
  if (!options.fetchMissing) return 'source';

  try {
    const fetched = await fetchAndConsumeWithTimeout(
      sourceUrl,
      {
        // Workers reject the "error" redirect mode. A manual 3xx is not ok and is
        // refused below, so a redirect is still never followed.
        redirect: 'manual',
        headers: {
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.8,*/*;q=0.1',
        },
      },
      SORO_IMAGE_FETCH_TIMEOUT_MS,
      async (response, signal): Promise<SoroImageFetchResult> => {
        if (!response.ok) {
          cancelResponseBody(response, 'SORO_IMAGE_HTTP_ERROR');
          return { status: 'fetch-error' };
        }

        const contentType = response.headers.get('content-type') || '';
        if (!isAllowedSoroImageContentType(contentType)) {
          cancelResponseBody(response, 'SORO_IMAGE_INVALID_TYPE');
          return { status: 'invalid-type' };
        }

        try {
          return {
            status: 'ok',
            contentType,
            bytes: await readResponseBodyLimited(response, SORO_IMAGE_MAX_BYTES, signal),
          };
        } catch (error) {
          if (error instanceof ResponseBodyTooLargeError) return { status: 'too-large' };
          throw error;
        }
      },
    );
    if (fetched.status !== 'ok') return fetched.status;

    const mirroredContentType = fetched.contentType.split(';')[0] || '';
    await env.SORO_IMAGE_BUCKET.put(key, fetched.bytes, {
      // Even if HEAD failed or two mirrors raced, a published version keeps
      // the first stored bytes. A source replacement gets a different key.
      onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: {
        contentType: mirroredContentType.trim().toLowerCase(),
        cacheControl: SORO_IMAGE_CACHE,
      },
      customMetadata: {
        sourceUrl,
        slug: article.slug,
        mirroredAt: new Date().toISOString(),
      },
    });
    article.localImagePath = localPath;
    return 'written';
  } catch {
    return 'error';
  }
}

async function mirrorSoroImages(
  env: AppEnv,
  articles: SoroArticle[],
  options: SoroImageMirrorOptions = {},
) {
  if (!env.SORO_IMAGE_BUCKET) return 'unbound';
  const counts: Record<string, number> = {};
  for (const article of articles) {
    const status = await ensureSoroImageMirror(env, article, options);
    counts[status] = (counts[status] || 0) + 1;
  }
  return Object.entries(counts)
    .map(([status, count]) => `${status}:${count}`)
    .join(',');
}

function sortedSoroArticles<T extends { pubDate: unknown }>(articles: T[]): T[] {
  return [...articles].sort((a, b) => {
    const bTime = Date.parse(typeof b.pubDate === 'string' ? b.pubDate : '') || 0;
    const aTime = Date.parse(typeof a.pubDate === 'string' ? a.pubDate : '') || 0;
    return bTime - aTime;
  });
}

function soroArticleDisplayDate(pubDate: unknown) {
  const date = new Date(typeof pubDate === 'string' || typeof pubDate === 'number' ? pubDate : '');
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function soroArticleIsoDate(pubDate: unknown) {
  const date = new Date(typeof pubDate === 'string' || typeof pubDate === 'number' ? pubDate : '');
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function soroArticleExcerpt(article: Pick<SoroArticle, 'description' | 'content'>) {
  return (
    article.description ||
    decodeHtmlEntityText(String(article.content || '').replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180)
  );
}

function soroArticleImageUrl(
  article: Pick<SoroArticle, 'image' | 'localImagePath'>,
  origin: string,
  source: string,
) {
  if (article.localImagePath) return new URL(article.localImagePath, origin).href;
  if (source !== 'backup' && article.image) return article.image;
  return `${origin}/og-blog.png`;
}

async function mapSoroListImagePaths(articles: SoroArticle[]) {
  const counts: Record<string, number> = {};
  for (const article of articles) {
    const status = await mapSoroArticleImagePath(article);
    counts[status] = (counts[status] || 0) + 1;
  }

  return Object.entries(counts)
    .map(([status, count]) => `${status}:${count}`)
    .join(',');
}

async function mapSoroArticleImagePath(article: SoroArticle) {
  if (!article.image) return 'none';
  const key = await soroImageKey(article);
  if (!key) return 'invalid';
  article.localImagePath = soroImagePublicPath(key);
  return 'mapped';
}

function renderSoroBlogListHtml(articles: SoroArticle[], origin: string, source: string) {
  if (!articles.length) {
    return `<div class="soro-blog"><div class="soro-blog-content"><p class="soro-blog-card-excerpt">No articles are available yet.</p></div></div>`;
  }

  const cards = articles
    .map((article) => {
      const href = soroArticlePath(article.slug);
      const image = soroArticleImageUrl(article, origin, source);
      const displayDate = soroArticleDisplayDate(article.pubDate);
      const isoDate = soroArticleIsoDate(article.pubDate);
      const dateHtml = displayDate
        ? `<time class="soro-blog-card-date" datetime="${esc(isoDate)}">${esc(displayDate)}</time>`
        : '';
      return `<a class="soro-blog-card" href="${esc(href)}">
        <img class="soro-blog-card-image" src="${esc(image)}" alt="" loading="lazy" decoding="async">
        <div class="soro-blog-card-content">
          <h3 class="soro-blog-card-title">${esc(article.title)}</h3>
          <p class="soro-blog-card-excerpt">${esc(soroArticleExcerpt(article))}</p>
          ${dateHtml}
        </div>
      </a>`;
    })
    .join('');

  return `<div class="soro-blog"><div class="soro-blog-content"><div class="soro-blog-list">${cards}</div></div></div>`;
}

function firstImageFromHtml(html: string) {
  const match = String(html).match(/<img\b[^>]*\bsrc=(["'])(.*?)\1/i);
  const source = match?.[2];
  return source ? sanitizeUrl(decodeXmlText(source)) : '';
}

const SORO_ARTICLE_ALLOWED_TAGS = new Set([
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'dd',
  'del',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);
const SORO_ARTICLE_VOID_TAGS = new Set(['br', 'hr', 'img']);
const SORO_ARTICLE_MAX_NESTING = 128;
const SORO_ARTICLE_MAX_ATTRIBUTES = 64;
const SORO_ARTICLE_DROP_CONTENT_TAGS = new Set([
  'applet',
  'button',
  'canvas',
  'form',
  'iframe',
  'math',
  'noembed',
  'noframes',
  'noscript',
  'object',
  'script',
  'select',
  'style',
  'svg',
  'template',
  'textarea',
  'title',
  'xmp',
]);
const SORO_ARTICLE_DROP_TAGS = new Set(['base', 'embed', 'input', 'link', 'meta']);
const SORO_ARTICLE_GLOBAL_ATTRIBUTES = new Set(['class', 'dir', 'lang', 'title']);
const SORO_ARTICLE_TAG_ATTRIBUTES: Readonly<Record<string, ReadonlySet<string>>> = {
  a: new Set(['href', 'target']),
  img: new Set(['alt', 'decoding', 'height', 'loading', 'src', 'width']),
  li: new Set(['value']),
  ol: new Set(['reversed', 'start', 'type']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
};

function decodeSoroHtmlAttribute(value: string) {
  return String(value ?? '')
    .replace(/&#(\d+);?/g, (match, code: string) => numericReferenceText(match, code, 10))
    .replace(/&#x([0-9a-f]+);?/gi, (match, code: string) => numericReferenceText(match, code, 16))
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function sanitizeSoroArticleUrl(value: unknown, kind: string) {
  const raw = String(value ?? '');
  if (raw.length > 4096) return '';
  const decoded = decodeSoroHtmlAttribute(raw).trim();
  if (!decoded || decoded.length > 4096) return '';
  // Unknown entities can be interpreted differently by an HTML parser. Drop
  // the URL instead of trying to maintain a partial HTML entity table here.
  if (/&(?:#x?[0-9a-f]+|[a-z][a-z0-9]+);/i.test(decoded)) return '';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(decoded)) return '';

  try {
    const url = new URL(decoded, 'https://musixquare.com/');
    if (url.protocol === 'http:' || url.protocol === 'https:') return decoded;
    if (kind === 'href' && (url.protocol === 'mailto:' || url.protocol === 'tel:')) {
      return decoded;
    }
  } catch {
    /* invalid URL */
  }
  return kind === 'href' && decoded.startsWith('#') ? decoded : '';
}

function findSoroHtmlTagEnd(html: string, start: number) {
  let quote = '';
  for (let index = start; index < html.length; index += 1) {
    const char = html[index];
    if (quote) {
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return index;
    }
  }
  return -1;
}

interface SoroHtmlAttribute {
  name: string;
  value: string;
}

function parseSoroHtmlAttributes(source: string): SoroHtmlAttribute[] {
  const attributes: SoroHtmlAttribute[] = [];
  let index = 0;
  while (index < source.length && attributes.length < SORO_ARTICLE_MAX_ATTRIBUTES) {
    while (/\s/.test(source[index] || '')) index += 1;
    if (index >= source.length || source[index] === '/') break;

    const nameMatch = source.slice(index).match(/^([a-z_:][a-z0-9:._-]*)/i);
    if (!nameMatch) {
      index += 1;
      continue;
    }
    const matchedName = nameMatch[1];
    if (!matchedName) {
      index += nameMatch[0].length;
      continue;
    }
    const name = matchedName.toLowerCase();
    index += nameMatch[0].length;
    while (/\s/.test(source[index] || '')) index += 1;

    let value = '';
    if (source[index] === '=') {
      index += 1;
      while (/\s/.test(source[index] || '')) index += 1;
      const quote = source[index];
      if (quote === '"' || quote === "'") {
        index += 1;
        const end = source.indexOf(quote, index);
        value = end < 0 ? source.slice(index) : source.slice(index, end);
        index = end < 0 ? source.length : end + 1;
      } else {
        const valueMatch = source.slice(index).match(/^[^\s>]+/);
        value = valueMatch?.[0] || '';
        index += value.length;
      }
    }
    attributes.push({ name, value });
  }
  return attributes;
}

function sanitizeSoroArticleClass(value: unknown) {
  return decodeSoroHtmlAttribute(String(value ?? '').slice(0, 2048))
    .split(/\s+/)
    .filter((token: string) => /^[-_a-z0-9]{1,64}$/i.test(token))
    .slice(0, 16)
    .join(' ');
}

function sanitizeSoroArticleAttribute(tagName: string, attribute: SoroHtmlAttribute) {
  const { name, value } = attribute;
  const tagAttributes = SORO_ARTICLE_TAG_ATTRIBUTES[tagName];
  if (!SORO_ARTICLE_GLOBAL_ATTRIBUTES.has(name) && !tagAttributes?.has(name)) return '';
  if (value.length > 4096) return '';

  if (name === 'class') {
    const safeClass = sanitizeSoroArticleClass(value);
    return safeClass ? ` class="${esc(safeClass)}"` : '';
  }
  if (name === 'dir') {
    const safeDir = decodeSoroHtmlAttribute(value).toLowerCase();
    return ['auto', 'ltr', 'rtl'].includes(safeDir) ? ` dir="${safeDir}"` : '';
  }
  if (name === 'lang') {
    const safeLang = decodeSoroHtmlAttribute(value);
    return /^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/i.test(safeLang) ? ` lang="${safeLang}"` : '';
  }
  if (name === 'href' || name === 'src') {
    const safeUrl = sanitizeSoroArticleUrl(value, name);
    return safeUrl ? ` ${name}="${esc(safeUrl)}"` : '';
  }
  if (name === 'target') {
    const target = decodeSoroHtmlAttribute(value).toLowerCase();
    return target === '_blank' || target === '_self' ? ` target="${target}"` : '';
  }
  if (name === 'loading') {
    const loading = decodeSoroHtmlAttribute(value).toLowerCase();
    return loading === 'lazy' || loading === 'eager' ? ` loading="${loading}"` : '';
  }
  if (name === 'decoding') {
    const decoding = decodeSoroHtmlAttribute(value).toLowerCase();
    return ['async', 'auto', 'sync'].includes(decoding) ? ` decoding="${decoding}"` : '';
  }
  if (['height', 'width', 'colspan', 'rowspan', 'start', 'value'].includes(name)) {
    const number = decodeSoroHtmlAttribute(value);
    return /^-?\d{1,6}$/.test(number) ? ` ${name}="${number}"` : '';
  }
  if (name === 'scope') {
    const scope = decodeSoroHtmlAttribute(value).toLowerCase();
    return ['col', 'colgroup', 'row', 'rowgroup'].includes(scope) ? ` scope="${scope}"` : '';
  }
  if (name === 'type' && tagName === 'ol') {
    const type = decodeSoroHtmlAttribute(value);
    return ['1', 'a', 'A', 'i', 'I'].includes(type) ? ` type="${type}"` : '';
  }
  if (name === 'reversed') return ' reversed';

  const safeText = decodeSoroHtmlAttribute(value.slice(0, 2048));
  return safeText ? ` ${name}="${esc(safeText)}"` : '';
}

function sanitizeSoroArticleHtml(html: string) {
  const input = String(html ?? '');
  const output: string[] = [];
  const openTags: string[] = [];
  let index = 0;

  while (index < input.length) {
    const tagStart = input.indexOf('<', index);
    if (tagStart < 0) {
      output.push(input.slice(index));
      break;
    }
    output.push(input.slice(index, tagStart));

    if (input.startsWith('<!--', tagStart)) {
      const commentEnd = input.indexOf('-->', tagStart + 4);
      index = commentEnd < 0 ? input.length : commentEnd + 3;
      continue;
    }

    const tagEnd = findSoroHtmlTagEnd(input, tagStart + 1);
    if (tagEnd < 0) {
      const fallbackEnd = input.indexOf('>', tagStart + 1);
      if (fallbackEnd >= 0 && /^<\s*\/?[a-z]/i.test(input.slice(tagStart, fallbackEnd + 1))) {
        // A quote that never closes makes the token ambiguous. Discard that
        // token through its next delimiter rather than letting attribute-like
        // text or a browser repair heuristic reinterpret it.
        index = fallbackEnd + 1;
        continue;
      }
      output.push('&lt;');
      index = tagStart + 1;
      continue;
    }

    const rawTag = input.slice(tagStart + 1, tagEnd);
    const closingMatch = rawTag.match(/^\s*\/\s*([a-z0-9:-]+)/i);
    if (closingMatch) {
      const matchedTagName = closingMatch[1];
      if (!matchedTagName) {
        index = tagEnd + 1;
        continue;
      }
      const tagName = matchedTagName.toLowerCase();
      const openIndex = openTags.lastIndexOf(tagName);
      if (SORO_ARTICLE_ALLOWED_TAGS.has(tagName) && openIndex >= 0) {
        while (openTags.length > openIndex) output.push(`</${openTags.pop()}>`);
      }
      index = tagEnd + 1;
      continue;
    }

    const openingMatch = rawTag.match(/^\s*([a-z0-9:-]+)/i);
    if (!openingMatch) {
      index = tagEnd + 1;
      continue;
    }
    const matchedTagName = openingMatch[1];
    if (!matchedTagName) {
      index = tagEnd + 1;
      continue;
    }
    const tagName = matchedTagName.toLowerCase();
    if (SORO_ARTICLE_DROP_CONTENT_TAGS.has(tagName)) {
      const closePattern = new RegExp(`<\\s*\\/\\s*${escapeRegExp(tagName)}\\b[^>]*>`, 'gi');
      closePattern.lastIndex = tagEnd + 1;
      const closeMatch = closePattern.exec(input);
      index = closeMatch ? closePattern.lastIndex : input.length;
      continue;
    }
    if (SORO_ARTICLE_DROP_TAGS.has(tagName)) {
      index = tagEnd + 1;
      continue;
    }
    if (!SORO_ARTICLE_ALLOWED_TAGS.has(tagName)) {
      index = tagEnd + 1;
      continue;
    }

    const attributesSource = rawTag.slice(openingMatch[0].length);
    const seenAttributes = new Set<string>();
    let safeAttributes = '';
    let targetBlank = false;
    for (const attribute of parseSoroHtmlAttributes(attributesSource)) {
      if (seenAttributes.has(attribute.name)) continue;
      seenAttributes.add(attribute.name);
      const safeAttribute = sanitizeSoroArticleAttribute(tagName, attribute);
      if (!safeAttribute) continue;
      safeAttributes += safeAttribute;
      if (attribute.name === 'target' && safeAttribute.includes('_blank')) targetBlank = true;
    }
    if (tagName === 'a' && targetBlank) safeAttributes += ' rel="noopener noreferrer"';

    const isVoid = SORO_ARTICLE_VOID_TAGS.has(tagName);
    if (!isVoid && openTags.length >= SORO_ARTICLE_MAX_NESTING) {
      index = tagEnd + 1;
      continue;
    }
    output.push(`<${tagName}${safeAttributes}>`);
    if (!isVoid) openTags.push(tagName);
    index = tagEnd + 1;
  }

  while (openTags.length) output.push(`</${openTags.pop()}>`);
  return output.join('');
}

export function sanitizeSoroArticleHtmlForTests(html: string) {
  return sanitizeSoroArticleHtml(html);
}

function replaceHtmlTag(html: string, pattern: RegExp, replacement: string) {
  return pattern.test(html) ? html.replace(pattern, () => replacement) : html;
}

function parseSoroRss(xml: string): SoroArticle[] {
  const items = [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  return items
    .map((match) => {
      const item = match[1];
      const title = readRssTag(item, 'title');
      const link = readRssTag(item, 'link');
      const slug = extractSlugFromUrl(link);
      const description = readRssTag(item, 'description');
      const pubDate = readRssTag(item, 'pubDate');
      const guid = readRssTag(item, 'guid');
      const content = readRssHtml(item, 'content:encoded');
      const mediaImage =
        sanitizeUrl(readRssAttr(item, 'media:(?:content|thumbnail)', 'url')) ||
        sanitizeUrl(readRssAttr(item, 'enclosure', 'url'));
      const image = mediaImage || firstImageFromHtml(content);
      return {
        title,
        slug,
        link,
        description,
        pubDate,
        guid,
        content,
        image,
      };
    })
    .filter((article) => article.title && article.slug && article.content);
}

function isLikelyValidSoroFeed(xml: unknown, articles: unknown) {
  return (
    typeof xml === 'string' &&
    xml.length > 0 &&
    xml.length <= SORO_RSS_MAX_BYTES &&
    /<rss\b/i.test(xml) &&
    Array.isArray(articles) &&
    articles.length > 0
  );
}

function rememberSoroBackup(store: AppKvNamespace, { text, articles }: SoroFeedData) {
  soroRememberedBackups.set(store, {
    readAt: Date.now(),
    text,
    // Callers write image paths into their articles, so they get copies.
    articles: articles.map((article) => ({ ...article })),
  });
}

async function readSoroBackup(env: AppEnv): Promise<SoroFeedData> {
  const store = env.SORO_RSS_BACKUP;
  if (!store) return { text: '', articles: [] };
  const text = (await store.get(SORO_RSS_BACKUP_KEY)) || '';
  const remembered = soroRememberedBackups.get(store);
  const articles = remembered?.text === text ? remembered.articles : parseSoroRss(text);
  rememberSoroBackup(store, { text, articles });
  return { text, articles: articles.map((article) => ({ ...article })) };
}

/** The stored feed for a visitor's page, read again at most once a minute. */
async function readSoroBackupForPublic(env: AppEnv): Promise<SoroFeedData> {
  const remembered = env.SORO_RSS_BACKUP && soroRememberedBackups.get(env.SORO_RSS_BACKUP);
  if (!remembered?.text || Date.now() - remembered.readAt >= SORO_BACKUP_REUSE_MS) {
    return readSoroBackup(env);
  }
  return {
    text: remembered.text,
    articles: remembered.articles.map((article) => ({ ...article })),
  };
}

class SoroVisibilityUnavailableError extends Error {}

async function withSoroVisibilityFailureResponse(task: Promise<Response>) {
  try {
    return await task;
  } catch (error) {
    if (!(error instanceof SoroVisibilityUnavailableError)) throw error;
    return json({ error: 'SORO_VISIBILITY_UNAVAILABLE' }, 503);
  }
}

async function readSoroHiddenSlugs(env: AppEnv) {
  if (!env.SORO_RSS_BACKUP) return new Set<string>();
  const text = (await env.SORO_RSS_BACKUP.get(SORO_HIDDEN_SLUGS_KEY)) || '[]';
  let hiddenSlugs = new Set<string>();
  try {
    const slugs: unknown = JSON.parse(text);
    if (Array.isArray(slugs)) {
      hiddenSlugs = new Set(
        slugs.filter((slug): slug is string => typeof slug === 'string' && isValidSoroSlug(slug)),
      );
    }
  } catch {
    // Preserve the legacy malformed-KV behavior. Canonical overrides below
    // still apply and are never replaced by this fallback.
  }
  try {
    const db = getAdminDb(env);
    if (!db?.prepare) throw new Error('Visibility database unavailable');
    const rows = await db.prepare('SELECT slug, hidden FROM mxqr_soro_article_visibility').all();
    if (!Array.isArray(rows.results)) throw new Error('Visibility rows unavailable');
    for (const row of rows.results) {
      if (
        typeof row.slug !== 'string' ||
        !isValidSoroSlug(row.slug) ||
        (row.hidden !== 0 && row.hidden !== 1)
      ) {
        throw new Error('Invalid visibility row');
      }
      if (Number(row.hidden) === 1) hiddenSlugs.add(row.slug);
      else hiddenSlugs.delete(row.slug);
    }
    return hiddenSlugs;
  } catch {
    // A missing migration or unavailable D1 cannot silently expose content
    // hidden by an override that is absent from the legacy KV snapshot.
    throw new SoroVisibilityUnavailableError();
  }
}

async function writeSoroArticleVisibility(env: AppEnv, slug: string, hidden: boolean) {
  if (!env.SORO_RSS_BACKUP) return 'unbound';
  try {
    const db = getAdminDb(env);
    if (!db?.prepare) throw new Error('Visibility database unavailable');
    await db
      .prepare(
        `INSERT INTO mxqr_soro_article_visibility (slug, hidden, updated_at)
       VALUES (?1, ?2, ?3)
       ON CONFLICT(slug) DO UPDATE SET hidden = excluded.hidden, updated_at = excluded.updated_at`,
      )
      .bind(slug, hidden ? 1 : 0, Date.now())
      .run();
    return 'written';
  } catch {
    throw new SoroVisibilityUnavailableError();
  }
}

function filterVisibleSoroArticles(articles: SoroArticle[], hiddenSlugs: Set<string>) {
  if (!hiddenSlugs.size) return articles;
  return articles.filter((article) => !hiddenSlugs.has(article.slug));
}

async function readSoroBackupMetadata(store: AppKvNamespace): Promise<JsonObject> {
  const text = (await store.get(SORO_RSS_BACKUP_META_KEY)) || '{}';
  try {
    const metadata: unknown = JSON.parse(text);
    return isJsonObject(metadata) ? metadata : {};
  } catch {
    return {};
  }
}

/** Counts an answer that lacks stored articles; true once enough of them agree. */
async function confirmSmallerSoroFeed(
  store: AppKvNamespace,
  articles: SoroArticle[],
  previousArticles: SoroArticle[],
) {
  const liveSlugs = new Set(articles.map((article) => article.slug));
  const missing = previousArticles
    .map((article) => article.slug)
    .filter((slug) => !liveSlugs.has(slug))
    .sort()
    .join(' ');
  const metadata = await readSoroBackupMetadata(store);
  const stored = metadata.smallerFeed;
  const last = isJsonObject(stored) && stored.missing === missing ? stored : null;
  const now = Date.now();
  if (last && now - Number(last.countedAt) < SORO_SMALLER_FEED_CONFIRM_INTERVAL_MS) return false;
  const count = (Number(last?.count) || 0) + 1;
  if (count >= SORO_SMALLER_FEED_CONFIRMATIONS) return true;
  try {
    await store.put(
      SORO_RSS_BACKUP_META_KEY,
      JSON.stringify({ ...metadata, smallerFeed: { missing, count, countedAt: now } }),
    );
  } catch (error) {
    // The next answer counts instead; the live answer itself stays usable.
    console.warn('[SoroBlog] smaller feed not counted:', logErrorClass(error));
  }
  return false;
}

async function forgetSmallerSoroFeed(store: AppKvNamespace) {
  const { smallerFeed, ...metadata } = await readSoroBackupMetadata(store);
  if (smallerFeed === undefined) return;
  await store.put(SORO_RSS_BACKUP_META_KEY, JSON.stringify(metadata));
}

async function writeSoroBackup(
  env: AppEnv,
  text: string,
  articles: SoroArticle[],
  previousText: string,
  previousArticles: SoroArticle[],
) {
  if (!env.SORO_RSS_BACKUP) return 'unbound';
  if (text === previousText) {
    await forgetSmallerSoroFeed(env.SORO_RSS_BACKUP);
    return 'unchanged';
  }
  if (
    articles.length < previousArticles.length &&
    !(await confirmSmallerSoroFeed(env.SORO_RSS_BACKUP, articles, previousArticles))
  ) {
    return 'skip-smaller';
  }

  // Written anew, so the count of smaller answers starts over.
  const metadata = {
    updatedAt: new Date().toISOString(),
    itemCount: articles.length,
    bytes: text.length,
  };
  const write = Promise.all([
    env.SORO_RSS_BACKUP.put(SORO_RSS_BACKUP_KEY, text),
    env.SORO_RSS_BACKUP.put(SORO_RSS_BACKUP_META_KEY, JSON.stringify(metadata)),
  ]);
  await write;
  rememberSoroBackup(env.SORO_RSS_BACKUP, { text, articles });
  return 'written';
}

async function fetchLiveSoroRss(env: AppEnv) {
  const rssUrl = String(env.SORO_RSS_URL || SORO_RSS_DEFAULT_URL).trim();
  return fetchAndConsumeWithTimeout(
    rssUrl,
    {
      headers: {
        Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1',
      },
    },
    SORO_RSS_FETCH_TIMEOUT_MS,
    async (response, signal) => {
      if (!response.ok) {
        cancelResponseBody(response, 'SORO_RSS_HTTP_ERROR');
        throw new Error(`SORO_RSS_HTTP_${response.status}`);
      }
      let bytes: Uint8Array;
      try {
        bytes = await readResponseBodyLimited(response, SORO_RSS_MAX_BYTES, signal);
      } catch (error) {
        if (error instanceof ResponseBodyTooLargeError) throw new Error('SORO_RSS_TOO_LARGE');
        throw error;
      }
      const text = new TextDecoder().decode(bytes);
      const articles = parseSoroRss(text);
      if (!isLikelyValidSoroFeed(text, articles)) throw new Error('SORO_RSS_INVALID');
      return { text, articles };
    },
  );
}

interface SoroFeedData {
  text: string;
  articles: SoroArticle[];
}

interface SoroFeeds {
  live: SoroFeedData;
  backup: SoroFeedData;
  source: 'live' | 'backup';
  backupStatus: string;
  imageStatus?: string;
}

function noteSoroLiveAnswer(articles: Pick<SoroArticle, 'slug' | 'image'>[]) {
  soroLastLiveAnswer = {
    at: Date.now(),
    articles: articles.map(({ slug, image }) => ({ slug, image })),
  };
}

/**
 * Whether a live request can still find what the stored feed lacks: not when
 * the feed answered a moment ago without it. A failed request counts too.
 */
async function canLiveSoroFeedHold(
  matches: (article: Pick<SoroArticle, 'slug' | 'image'>) => boolean | Promise<boolean>,
) {
  const last = soroLastLiveAnswer;
  if (!last || Date.now() - last.at >= SORO_MISS_REFRESH_MIN_INTERVAL_MS) return true;
  for (const article of last.articles) {
    if (await matches(article)) return true;
  }
  return false;
}

async function loadSoroFeeds(env: AppEnv, options: SoroFeedLoadOptions = {}): Promise<SoroFeeds> {
  const backup = await readSoroBackup(env);
  try {
    const live = await fetchLiveSoroRss(env);
    noteSoroLiveAnswer(live.articles);
    const backupStatus = await writeSoroBackup(
      env,
      live.text,
      live.articles,
      backup.text,
      backup.articles,
    );
    const storedImages = new Map(backup.articles.map(({ slug, image }) => [slug, image]));
    const imageStatus = options.mirrorImages
      ? await mirrorSoroImages(
          env,
          options.mirrorImages === 'all'
            ? live.articles
            : live.articles.filter(({ slug, image }) => storedImages.get(slug) !== image),
          { fetchMissing: true },
        )
      : 'skipped';
    return {
      live,
      backup: backupStatus === 'written' ? live : backup,
      source: 'live',
      backupStatus,
      imageStatus,
    };
  } catch (error) {
    noteSoroLiveAnswer(soroLastLiveAnswer?.articles ?? []);
    console.warn('[SoroBlog] live RSS unavailable:', logErrorClass(error));
    const imageStatus =
      options.mirrorImages === 'all'
        ? await mirrorSoroImages(env, backup.articles, { fetchMissing: false })
        : 'skipped';
    return {
      live: { text: '', articles: [] as SoroArticle[] },
      backup,
      source: 'backup',
      backupStatus: 'live-error',
      imageStatus,
    };
  }
}

function queueSoroBackgroundRefresh(env: AppEnv, ctx: AppExecutionContext | undefined) {
  if (!ctx || !env.SORO_RSS_BACKUP) return;
  const now = Date.now();
  if (
    soroBackgroundRefreshPromise &&
    now - soroBackgroundRefreshStartedAt < SORO_BACKGROUND_REFRESH_MIN_INTERVAL_MS
  ) {
    ctx.waitUntil(soroBackgroundRefreshPromise);
    return;
  }
  if (now - soroBackgroundRefreshStartedAt < SORO_BACKGROUND_REFRESH_MIN_INTERVAL_MS) return;

  soroBackgroundRefreshStartedAt = now;
  // The scheduled refresh checks every picture again, and a missing one is
  // also mirrored when somebody opens it.
  const refresh = loadSoroFeeds(env, { mirrorImages: 'new' }).then(
    () => undefined,
    (error: unknown) => {
      console.warn('[SoroBlog] background refresh unavailable:', logErrorClass(error));
    },
  );
  const tracked = refresh.finally(() => {
    if (soroBackgroundRefreshPromise === tracked) soroBackgroundRefreshPromise = null;
  });
  soroBackgroundRefreshPromise = tracked;
  ctx.waitUntil(tracked);
}

async function loadSoroFeedsForPublic(
  env: AppEnv,
  ctx: AppExecutionContext | undefined,
): Promise<SoroFeeds> {
  const backup = await readSoroBackupForPublic(env);
  if (backup.articles.length > 0) {
    queueSoroBackgroundRefresh(env, ctx);
    return {
      live: { text: '', articles: [] as SoroArticle[] },
      backup,
      source: 'backup',
      backupStatus: 'cached',
    };
  }

  return loadSoroFeeds(env);
}

function findSoroArticle(feeds: SoroFeeds, slug: string) {
  const liveArticle = feeds.live.articles.find((article) => article.slug === slug);
  if (liveArticle) return { article: liveArticle, source: 'live' };
  const backupArticle = feeds.backup.articles.find((article) => article.slug === slug);
  if (backupArticle) return { article: backupArticle, source: 'backup' };
  return { article: null, source: '' };
}

function isPotentialSoroArticlePath(pathname: string) {
  const match = pathname.match(/^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
  if (!match) return '';
  const slug = match[1];
  // Every other public name is redirected or served before this check.
  const reserved = new Set(['index', 'robots']);
  return slug && !reserved.has(slug) ? slug : '';
}

function isPotentialSoroBlogArticlePath(pathname: string) {
  const match = pathname.match(/^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
  return match?.[1] ?? '';
}

function renderSoroArticleBodyHtml(
  article: Pick<SoroArticle, 'title' | 'pubDate'>,
  image: string,
  published: string,
  blogUrl: string,
  safeContent: string,
) {
  return `<div class="soro-blog">
    <article class="soro-blog-article">
      <div class="soro-blog-header">
        <a class="soro-blog-back" href="${esc(blogUrl)}"><span class="soro-blog-back-arrow" aria-hidden="true">&larr;</span> <span class="soro-blog-back-label">All articles</span></a>
      </div>
      <header>
        <h1 class="soro-blog-article-title">${esc(article.title)}</h1>
        ${published ? `<time class="soro-blog-article-date" datetime="${esc(published)}">${esc(soroArticleDisplayDate(article.pubDate))}</time>` : ''}
      </header>
      <img class="soro-blog-article-image" src="${esc(image)}" alt="">
      <div class="soro-blog-article-content">${safeContent}</div>
    </article>
  </div>`;
}

/** What both article pages show and tell search engines and link previews. */
function soroArticlePageParts(article: SoroArticle, requestUrl: string | URL, source: string) {
  const url = new URL(requestUrl);
  const pageUrl = `${url.origin}${soroArticlePath(article.slug)}`;
  const blogUrl = `${url.origin}/blog`;
  const title = `${article.title} · MUSIXQUARE`;
  const description = article.description || 'MUSIXQUARE blog article.';
  const image = soroArticleImageUrl(article, url.origin, source);
  const socialImage = `${url.origin}/og-blog.png`;
  const published = soroArticleIsoDate(article.pubDate);
  const safeContent = sanitizeSoroArticleHtml(article.content);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: article.title,
    description,
    datePublished: published || undefined,
    image,
    url: pageUrl,
    mainEntityOfPage: pageUrl,
    publisher: {
      '@type': 'Organization',
      name: 'MUSIXQUARE',
      url: url.origin,
    },
  };
  return {
    pageUrl,
    blogUrl,
    title,
    description,
    image,
    socialImage,
    published,
    safeContent,
    jsonLd,
  };
}

function renderSoroArticleInBlogShell(
  templateHtml: string,
  article: SoroArticle,
  requestUrl: string | URL,
  source: string,
) {
  const {
    pageUrl,
    blogUrl,
    title,
    description,
    image,
    socialImage,
    published,
    safeContent,
    jsonLd,
  } = soroArticlePageParts(article, requestUrl, source);
  const articleHtml = renderSoroArticleBodyHtml(article, image, published, blogUrl, safeContent);

  let html = templateHtml
    // The page starts at the article; the list's own introduction and heading stay out.
    .replace(/<section class="hero blog-hero\b[\s\S]*?<\/section>\s*/, '')
    .replace(/<div class="section-head">\s*<h2>Latest articles<\/h2>\s*<\/div>\s*/, '')
    .replace('<div id="soro-blog"></div>', () => `<div id="soro-blog">${articleHtml}</div>`)
    .replace(
      /<body\b([^>]*)>/i,
      (_match: string, attributes: string) =>
        `<body${attributes} data-soro-source="${esc(source)}" data-soro-view="article">`,
    );

  html = replaceHtmlTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  html = replaceHtmlTag(
    html,
    /<link rel="canonical" href="[^"]*">/i,
    `<link rel="canonical" href="${esc(pageUrl)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta name="description" content="[^"]*">/i,
    `<meta name="description" content="${esc(description)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta property="og:title" content="[^"]*">/i,
    `<meta property="og:title" content="${esc(article.title)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta property="og:description" content="[^"]*">/i,
    `<meta property="og:description" content="${esc(description)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta property="og:type" content="[^"]*">/i,
    '<meta property="og:type" content="article">',
  );
  html = replaceHtmlTag(
    html,
    /<meta property="og:url" content="[^"]*">/i,
    `<meta property="og:url" content="${esc(pageUrl)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta property="og:image" content="[^"]*">/i,
    `<meta property="og:image" content="${esc(socialImage)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta property="og:image:alt" content="[^"]*">/i,
    '<meta property="og:image:alt" content="MUSIXQUARE Blog">',
  );
  html = replaceHtmlTag(
    html,
    /<meta name="twitter:title" content="[^"]*">/i,
    `<meta name="twitter:title" content="${esc(article.title)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta name="twitter:description" content="[^"]*">/i,
    `<meta name="twitter:description" content="${esc(description)}">`,
  );
  html = replaceHtmlTag(
    html,
    /<meta name="twitter:image" content="[^"]*">/i,
    `<meta name="twitter:image" content="${esc(socialImage)}">`,
  );
  const imageAltPattern = /<meta\b(?=[^>]*\bname=["']twitter:image:alt["'])[^>]*>/i;
  const imageAltTag = '<meta name="twitter:image:alt" content="MUSIXQUARE Blog">';
  html = imageAltPattern.test(html)
    ? replaceHtmlTag(html, imageAltPattern, imageAltTag)
    : html.replace('</head>', `  ${imageAltTag}\n</head>`);
  return html.replace(
    '</head>',
    () =>
      `  <script type="application/ld+json">${serializeJsonForHtmlScript(jsonLd)}</script>\n</head>`,
  );
}

function renderSoroArticleHtml(
  article: SoroArticle,
  requestUrl: string | URL,
  source: string,
  templateHtml = '',
) {
  if (templateHtml) return renderSoroArticleInBlogShell(templateHtml, article, requestUrl, source);

  const {
    pageUrl,
    blogUrl,
    title,
    description,
    image,
    socialImage,
    published,
    safeContent,
    jsonLd,
  } = soroArticlePageParts(article, requestUrl, source);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="dark">
  <meta name="theme-color" content="#1a1a1a">
  <title>${esc(title)}</title>
  <link rel="canonical" href="${esc(pageUrl)}">
  <link rel="alternate" type="application/rss+xml" title="MUSIXQUARE Blog RSS" href="${esc(String(SORO_RSS_DEFAULT_URL))}">
  <meta name="description" content="${esc(description)}">
  <meta property="og:title" content="${esc(article.title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="MUSIXQUARE">
  <meta property="og:locale" content="en_US">
  <meta property="og:url" content="${esc(pageUrl)}">
  <meta property="og:image" content="${esc(socialImage)}">
  <meta property="og:image:alt" content="MUSIXQUARE Blog">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(article.title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(socialImage)}">
  <meta name="twitter:image:alt" content="MUSIXQUARE Blog">
  <link rel="icon" href="/designsystem/assets/favicon.svg?v=64780e6fec2e">
  <script src="${PUBLIC_HAN_ORDER_SCRIPT_URL}"></script>
  <link rel="stylesheet" href="${PUBLIC_FONT_SHEET_URLS.first}">
  <link rel="stylesheet" href="${PUBLIC_FONT_SHEET_URLS.stacks}">
  <link rel="stylesheet" href="/designsystem/colors_and_type.css">
  <link rel="stylesheet" href="/editorial-base.css">
  <script defer src="/hover-pointer.js"></script>
  <style>
    .soro-article-page { max-width: 880px; padding-top: 168px; }
    .soro-article-back { display: inline-flex; gap: 8px; margin-bottom: 34px; color: #c6cbd6; font-size: 14px; font-weight: 700; text-decoration: none; }
    .soro-article-back-label { text-decoration: underline; text-underline-offset: 4px; }
    .soro-article-title { margin: 0 0 14px; color: var(--text-main); font-size: clamp(38px, 6vw, 72px); line-height: 1.02; letter-spacing: 0; }
    .soro-article-meta { margin: 0 0 32px; color: #9aa3b2; font-size: 14px; font-weight: 700; }
    .soro-article-image { width: 100%; margin: 0 0 38px; display: block; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; background: var(--surface-2); }
    .soro-article-content { color: #d7dbe4; font-size: 18px; line-height: 1.78; overflow-wrap: break-word; }
    .soro-article-content p { margin: 0 0 18px; color: #d7dbe4; }
    .soro-article-content h2, .soro-article-content h3 { color: var(--text-main); letter-spacing: 0; }
    .soro-article-content h2 { margin: 44px 0 16px; font-size: 31px; line-height: 1.18; }
    .soro-article-content h3 { margin: 32px 0 14px; font-size: 23px; line-height: 1.25; }
    .soro-article-content ul, .soro-article-content ol { margin: 0 0 18px; padding-left: 24px; }
    .soro-article-content li { margin-bottom: 8px; }
    .soro-article-content a { color: #86b7ff; text-decoration: underline; text-underline-offset: 3px; }
    .soro-article-content figure { margin: 24px 0; }
    .soro-article-content img { max-width: 100%; height: auto; border-radius: 8px; }
    .soro-article-content pre, .soro-article-content code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .soro-article-content code { padding: 2px 6px; border-radius: 6px; font-size: 0.9em; }
    .soro-article-content pre { max-width: 100%; margin: 24px 0; padding: 16px 18px; overflow-x: auto; border-radius: 8px; background: var(--surface-2); color: var(--text-main); font-size: 0.85em; line-height: 1.6; }
    .soro-article-content pre code { padding: 0; background: none; font-size: inherit; }
    .soro-article-content table { display: block; width: max-content; max-width: 100%; margin: 24px 0; overflow-x: auto; border-collapse: collapse; font-size: 0.9em; line-height: 1.5; }
    .soro-article-content th, .soro-article-content td { padding: 8px 14px; border: 1px solid var(--surface-3); text-align: start; vertical-align: top; }
    .soro-article-content th { background: var(--surface-2); color: var(--text-main); }
    @media (max-width: 720px) {
      .soro-article-page { padding-top: 118px; }
      .soro-article-content { font-size: 16px; }
      .soro-article-content h2 { font-size: 26px; }
    }
  </style>
  <script type="application/ld+json">${serializeJsonForHtmlScript(jsonLd)}</script>
</head>
<body class="editorial-page editorial-blog" data-soro-source="${esc(source)}" data-soro-view="article">
<header class="lp-header">
  <div class="lp-header-progress" aria-hidden="true"></div>
  <a class="lp-logo" href="https://musixquare.com" aria-label="MUSIXQUARE home">
    <span class="editorial-wordmark" aria-hidden="true"></span>
  </a>
  <a class="lp-try" href="https://musixquare.com" aria-label="Try MUSIXQUARE now">
    <span>Try it now</span>
  </a>
</header>
<nav class="editorial-site-tabs" aria-label="MUSIXQUARE editorial pages">
  <div class="editorial-site-tabs__inner">
    <a class="editorial-site-tab" href="/about">About</a>
    <a class="editorial-site-tab is-active" href="/blog" aria-current="page">Blog</a>
    <a class="editorial-site-tab" href="/history">History</a>
    <a class="editorial-site-tab" href="/designsystem">Design</a>
  </div>
</nav>
<main class="page soro-article-page">
  <article>
    <a class="soro-article-back" href="${esc(blogUrl)}"><span class="soro-article-back-arrow" aria-hidden="true">&larr;</span> <span class="soro-article-back-label">All articles</span></a>
    <header>
      <h1 class="soro-article-title">${esc(article.title)}</h1>
      ${published ? `<time class="soro-article-meta" datetime="${esc(published)}">${esc(soroArticleDisplayDate(article.pubDate))}</time>` : ''}
    </header>
    <img class="soro-article-image" src="${esc(image)}" alt="">
    <div class="soro-article-content">${safeContent}</div>
  </article>
</main>
<footer>
  <span>
    © 2026 MUSIXQUARE
    <span aria-hidden="true">·</span>
    <a href="mailto:contact@musixquare.com">contact@musixquare.com</a>
  </span>
  <span>
    <a href="/sitemap">Sitemap</a>
    <a href="/status">Status</a>
    <a href="/translate">Translate</a>
    <a href="https://github.com/hiefny/MUSIXQUARE" target="_blank" rel="noopener noreferrer">GitHub</a>
    <a href="https://discord.gg/PmmFhGTBsX" target="_blank" rel="noopener noreferrer">Discord</a>
  </span>
</footer>
<link rel="stylesheet" href="${PUBLIC_FONT_SHEET_URLS.rest}">
</body>
</html>`;
}

async function serveSoroArticlePage(
  request: Request,
  env: AppEnv,
  slug: string,
  ctx: AppExecutionContext | undefined,
) {
  const [initialFeeds, hiddenSlugs] = await Promise.all([
    loadSoroFeedsForPublic(env, ctx),
    readSoroHiddenSlugs(env),
  ]);
  let feeds = initialFeeds;
  if (hiddenSlugs.has(slug)) return null;
  let { article, source } = findSoroArticle(feeds, slug);
  if (!article && feeds.source === 'backup') {
    // The stored copy may have gained the article since this Worker read it.
    feeds = { ...feeds, backup: await readSoroBackup(env) };
    ({ article, source } = findSoroArticle(feeds, slug));
  }
  if (
    !article &&
    feeds.source === 'backup' &&
    (await canLiveSoroFeedHold((candidate) => candidate.slug === slug))
  ) {
    feeds = await loadSoroFeeds(env);
    ({ article, source } = findSoroArticle(feeds, slug));
  }
  if (!article) return null;
  const imageStatus = await mapSoroArticleImagePath(article);

  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    ...SORO_BLOG_HTML_HEADERS,
    'X-Soro-Article-Source': source,
    'X-Soro-Backup-Status': feeds.backupStatus || 'unknown',
    'X-Soro-Image-Status': imageStatus,
  };
  if (request.method === 'HEAD') {
    return withSecurityHeaders(new Response(null, { status: 200, headers }), headers);
  }

  const shellResponse = await fetchTransformedHtmlAsset(env, request, '/blog/index.html');
  const shellContentType = shellResponse.headers.get('content-type') || '';
  const shellHtml = shellContentType.includes('text/html') ? await shellResponse.text() : '';
  const html = renderSoroArticleHtml(article, request.url, source, shellHtml);
  return withSecurityHeaders(
    new Response(html, {
      status: 200,
      headers,
    }),
    headers,
  );
}

async function hasSoroArticlePublic(
  env: AppEnv,
  ctx: AppExecutionContext | undefined,
  slug: string,
) {
  const [feeds, hiddenSlugs] = await Promise.all([
    loadSoroFeedsForPublic(env, ctx),
    readSoroHiddenSlugs(env),
  ]);
  if (hiddenSlugs.has(slug)) return false;
  const { article } = findSoroArticle(feeds, slug);
  return Boolean(article);
}

async function findSoroImageArticleForKey(env: AppEnv, key: string) {
  const matches = async (article: Pick<SoroArticle, 'slug' | 'image'>) =>
    legacySoroImageKey(article) === key || (await soroImageKey(article)) === key;
  const findArticle = async (articles: SoroArticle[]) => {
    for (const article of articles) {
      if (await matches(article)) return article;
    }
    return null;
  };
  const backup = await readSoroBackup(env);
  let article = await findArticle(backup.articles);
  if (article) return article;
  if (!(await canLiveSoroFeedHold(matches))) return null;

  try {
    const feeds = await loadSoroFeeds(env);
    article = await findArticle([...feeds.live.articles, ...feeds.backup.articles]);
    return article || null;
  } catch {
    return null;
  }
}

/** The articles a visitor may see, newest first. */
function listSoroArticlesForPublic(feeds: SoroFeeds, hiddenSlugs: Set<string>) {
  return sortedSoroArticles(
    filterVisibleSoroArticles(
      feeds.source === 'live' ? feeds.live.articles : feeds.backup.articles,
      hiddenSlugs,
    ),
  );
}

/** The addresses of the articles for search engines, next to the static sitemap. */
async function serveSoroBlogSitemap(
  request: Request,
  env: AppEnv,
  ctx: AppExecutionContext | undefined,
) {
  const [feeds, hiddenSlugs] = await Promise.all([
    loadSoroFeedsForPublic(env, ctx),
    readSoroHiddenSlugs(env),
  ]);
  const origin = new URL(request.url).origin;
  const slugs = new Set(listSoroArticlesForPublic(feeds, hiddenSlugs).map(({ slug }) => slug));
  const entries = [...slugs].map(
    (slug) => `  <url>\n    <loc>${esc(origin + soroArticlePath(slug))}</loc>\n  </url>\n`,
  );
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('')}</urlset>
`;
  return withSecurityHeaders(new Response(request.method === 'HEAD' ? null : xml), {
    'Content-Type': 'application/xml; charset=utf-8',
    ...APP_SHELL_FRESH_CACHE_HEADERS,
  });
}

async function serveSoroBlogIndex(
  request: Request,
  env: AppEnv,
  ctx: AppExecutionContext | undefined,
) {
  const response = await fetchTransformedHtmlAsset(env, request, '/blog/index.html');
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return withSecurityHeaders(response);

  const [feeds, hiddenSlugs] = await Promise.all([
    loadSoroFeedsForPublic(env, ctx),
    readSoroHiddenSlugs(env),
  ]);
  const source = feeds.source === 'live' ? 'live' : 'backup';
  const articles = listSoroArticlesForPublic(feeds, hiddenSlugs);
  const imageStatus = await mapSoroListImagePaths(articles);
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    ...SORO_BLOG_HTML_HEADERS,
    'X-Soro-Index-Source': source,
    'X-Soro-Backup-Status': feeds.backupStatus || 'unknown',
    'X-Soro-Image-Status': imageStatus || 'none',
  };

  if (request.method === 'HEAD') {
    return withSecurityHeaders(
      new Response(null, {
        status: response.status,
        headers: dynamicHtmlHeaders(response.headers),
      }),
      headers,
    );
  }

  const origin = new URL(request.url).origin;
  const blogHtml = renderSoroBlogListHtml(articles, origin, source);
  const shellHtml = await response.text();
  const html = shellHtml.replace(
    '<div id="soro-blog"></div>',
    () => `<div id="soro-blog">${blogHtml}</div>`,
  );

  return withSecurityHeaders(
    new Response(html, { status: response.status, headers: dynamicHtmlHeaders(response.headers) }),
    headers,
  );
}

async function serveSoroImage(request: Request, env: AppEnv, key: string) {
  if (!env.SORO_IMAGE_BUCKET) {
    return withSecurityHeaders(new Response('Not found', { status: 404 }));
  }

  const bucket = env.SORO_IMAGE_BUCKET;
  let article: SoroArticle | null = null;
  let mirrorStatus = '';
  // An R2 outage must reach the source fallback below instead of failing the
  // request, so a read error counts as a missing object.
  const readObject = async (objectKey: string) => {
    try {
      return await bucket.get(objectKey);
    } catch {
      mirrorStatus = 'read-error';
      return null;
    }
  };
  let object = await readObject(key);
  if (!object && request.method !== 'HEAD') {
    article = await findSoroImageArticleForKey(env, key);
    if (article) {
      mirrorStatus = await ensureSoroImageMirror(env, article, { fetchMissing: true });
      const currentKey = await soroImageKey(article);
      if (currentKey !== key) {
        return withSecurityHeaders(
          Response.redirect(new URL(soroImagePublicPath(currentKey), request.url).href, 302),
          {
            'Cache-Control': 'no-store',
          },
        );
      }
      object = await readObject(currentKey);
    }
  }
  if (!object) {
    // A failed mirror must not break the article image. The allowlisted
    // provider URL is already permitted by the page CSP, so send the browser
    // there and keep the mirror status visible for diagnosis.
    const source = article ? sanitizeSoroImageSource(article.image) : '';
    if (source) {
      return withSecurityHeaders(Response.redirect(source, 302), {
        'Cache-Control': 'no-store',
        'X-Soro-Image-Mirror': mirrorStatus || 'missing',
      });
    }
    return withSecurityHeaders(new Response('Not found', { status: 404 }));
  }

  const headers: Record<string, string> = {
    'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
    // Existing unversioned links remain usable, but are mutable legacy
    // representations and must no longer advertise an immutable lifetime.
    'Cache-Control': /\.[A-Za-z0-9_-]{43}\.[a-z]+$/.test(key)
      ? SORO_IMAGE_CACHE
      : 'public, max-age=0, must-revalidate',
  };
  if (object.httpEtag) headers.ETag = object.httpEtag;

  if (request.method === 'HEAD') {
    return withSecurityHeaders(new Response(null, { status: 200, headers }), headers);
  }

  return withSecurityHeaders(new Response(object.body, { status: 200, headers }), headers);
}

async function fetchAsset(env: AppEnv, request: Request, pathname: string | null = null) {
  const assets = env.ASSETS;
  if (!assets) throw new Error('ASSETS binding unavailable');
  const assetUrl = new URL(request.url);
  if (pathname) assetUrl.pathname = pathname;
  assetUrl.search = pathname ? '' : assetUrl.search;
  return assets.fetch(new Request(assetUrl, request));
}

function withoutValidatorsAndRange(request: Request) {
  const headers = new Headers(request.headers);
  for (const name of ['If-None-Match', 'If-Modified-Since', 'If-Range', 'Range']) {
    headers.delete(name);
  }
  return new Request(request, { headers });
}

async function fetchTransformedHtmlAsset(env: AppEnv, request: Request, pathname: string) {
  // Validators and ranges describe the public representation, not the static
  // shell that is about to be rewritten. Always obtain the complete shell.
  return fetchAsset(env, withoutValidatorsAndRange(request), pathname);
}

function injectAboutRoomCount(html: string, roomsOpened: unknown) {
  const value = isLifetimeRoomCount(roomsOpened) ? String(roomsOpened) : '';
  return html.replace(/<html\b([^>]*)>/i, (_match, attributes) => {
    const withoutExistingValue = String(attributes).replace(
      /\sdata-mxqr-rooms-opened=(?:"[^"]*"|'[^']*')/gi,
      '',
    );
    return `<html${withoutExistingValue} data-mxqr-rooms-opened="${value}">`;
  });
}

function dynamicHtmlHeaders(sourceHeaders: HeadersInit | undefined) {
  const headers = new Headers(sourceHeaders);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('ETag');
  headers.delete('Last-Modified');
  headers.delete('Content-Range');
  headers.delete('Accept-Ranges');
  return headers;
}

async function serveAboutPage(
  request: Request,
  env: AppEnv,
  ctx: AppExecutionContext | undefined,
  assetPathname = '/about.html',
) {
  // `/about` is a dynamic representation even though its shell comes from the
  // asset binding. Ignore validators/ranges that target the unmodified asset,
  // otherwise a static 304 or partial body could bypass the daily snapshot.
  const response = await fetchTransformedHtmlAsset(env, request, assetPathname);
  const contentType = response.headers.get('content-type') || '';
  const pageHeaders = cacheHeadersForPath(new URL(request.url).pathname, assetPathname);
  if (!contentType.includes('text/html')) {
    return withSecurityHeaders(response, pageHeaders);
  }
  if (request.method === 'HEAD') {
    return withSecurityHeaders(
      new Response(null, {
        status: response.status,
        headers: dynamicHtmlHeaders(response.headers),
      }),
      pageHeaders,
    );
  }

  const roomsOpened = await readLifetimeRoomCountSnapshot(request, env, ctx);
  const html = injectAboutRoomCount(await response.text(), roomsOpened);
  const headers = dynamicHtmlHeaders(response.headers);
  return withSecurityHeaders(new Response(html, { status: response.status, headers }), pageHeaders);
}

async function serveInvitePage(request: Request, env: AppEnv, code: string) {
  const response = await fetchTransformedHtmlAsset(env, request, '/index.html');
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) return withSecurityHeaders(response);
  const inviteHeaders = {
    ...APP_DOCUMENT_SECURITY_HEADERS,
    'Content-Type': 'text/html; charset=utf-8',
    ...APP_SHELL_FRESH_CACHE_HEADERS,
    // Invite URLs can expose a live or persistent room code when shared in a
    // crawlable context. Keep rich Open Graph previews, but do not let search
    // engines turn private entry points into search results.
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Invite-Rewrite': code,
  };
  if (request.method === 'HEAD') {
    return withSecurityHeaders(
      new Response(null, {
        status: response.status,
        headers: dynamicHtmlHeaders(response.headers),
      }),
      inviteHeaders,
    );
  }
  const html = rewriteInviteMeta(await response.text(), code, new URL(request.url).origin);
  return withSecurityHeaders(
    new Response(html, { status: response.status, headers: dynamicHtmlHeaders(response.headers) }),
    inviteHeaders,
  );
}

interface LocalizedStaticRoute {
  assetPathname: string;
  canonicalPathname: string;
  kind: 'app' | 'about';
  language: string;
}

function localizedStaticRoute(pathname: string): LocalizedStaticRoute | null {
  const path = String(pathname || '').toLowerCase();
  const aboutMatch = /^\/([^/]+)\/about(?:\.html)?\/*$/.exec(path);
  if (aboutMatch) {
    const language = aboutMatch[1] || '';
    if (!APP_LANGUAGE_CODES.has(language)) return null;
    return {
      language,
      kind: 'about',
      // Normalize the public entry without discarding its explicit English intent.
      // The shared English asset keeps `/about` as its search canonical.
      canonicalPathname: `/${language}/about`,
      assetPathname: language === 'en' ? '/about.html' : `/${language}/about.html`,
    };
  }

  const appMatch = /^\/([^/]+)(?:\/index\.html)?\/*$/.exec(path);
  if (!appMatch) return null;
  const language = appMatch[1] || '';
  if (!APP_LANGUAGE_CODES.has(language)) return null;
  return {
    language,
    kind: 'app',
    // English keeps `/` as its search canonical, but `/en/` is a real,
    // user-facing language intent. Normalizing the alias here lets the app
    // force English without changing the saved language used by `/` and PWA
    // launches.
    canonicalPathname: `/${language}/`,
    assetPathname: language === 'en' ? '/index.html' : `/${language}/index.html`,
  };
}

function legacyAppLanguageAlias(value: string): LanguageCode | null {
  if (!Object.hasOwn(LEGACY_APP_LANGUAGE_ALIASES, value)) return null;
  const language = LEGACY_APP_LANGUAGE_ALIASES[value];
  return typeof language === 'string' && APP_LANGUAGE_CODES.has(language) ? language : null;
}

function normalizeLegacyAboutLanguage(value: unknown): LanguageCode | null {
  const normalized = String(value ?? '')
    .trim()
    .replace(/_/gu, '-')
    .toLowerCase();
  if (APP_LANGUAGE_CODES.has(normalized)) return normalized as LanguageCode;
  return legacyAppLanguageAlias(normalized);
}

function legacyLocalePathRedirect(pathname: string): string | null {
  const aboutMatch = /^\/([^/]+)\/about(?:\.html)?\/*$/iu.exec(pathname);
  if (aboutMatch) {
    const rawLanguage = String(aboutMatch[1] || '').toLowerCase();
    const language = legacyAppLanguageAlias(rawLanguage);
    if (language && language !== rawLanguage) return localizedAboutPath(language);
    return null;
  }

  const appMatch = /^\/([^/]+)(?:\/index\.html)?\/*$/iu.exec(pathname);
  if (!appMatch) return null;
  const rawLanguage = String(appMatch[1] || '').toLowerCase();
  const language = legacyAppLanguageAlias(rawLanguage);
  return language && language !== rawLanguage ? localizedAppEntryPath(language) : null;
}

function legacyAboutLanguageRedirect(url: URL): URL | null {
  const language = normalizeLegacyAboutLanguage(url.searchParams.get('lang'));
  if (!language) return null;
  const pathname = url.pathname.toLowerCase();
  if (!/^\/(?:about(?:\.html)?|landing)\/*$/.test(pathname)) {
    return null;
  }

  const target = new URL(url.href);
  target.pathname = localizedAboutEntryPath(language);
  target.search = '';
  for (const [key, value] of url.searchParams) {
    if (key.toLowerCase() !== 'lang') target.searchParams.append(key, value);
  }
  return target;
}

/**
 * The public pages: the one address of each and the file it serves. Every
 * other spelling of an address (capitals, a trailing slash, the file name)
 * redirects to it.
 */
const PUBLIC_PAGE_ASSETS: ReadonlyMap<string, string> = new Map([
  ['/about', '/about.html'],
  ['/blog', '/blog/index.html'],
  ['/privacy', '/privacy.html'],
  ['/terms', '/terms.html'],
  ['/faq', '/faq.html'],
  ['/developers', '/developers.html'],
  ['/translate', '/translate.html'],
  ['/sitemap', '/sitemap.html'],
  ['/status', '/status.html'],
  ['/history', '/history/index.html'],
  ['/designsystem', '/designsystem/index.html'],
  ['/designsystem/loading', '/designsystem/loading.html'],
]);

function publicPagePath(pathname: string): string | null {
  const path = pathname
    .toLowerCase()
    .replace(/\/+$/, '')
    .replace(/(?:\/index)?\.html$/, '');
  return PUBLIC_PAGE_ASSETS.has(path) ? path : null;
}

function redirectTarget(pathname: string) {
  const lower = pathname.toLowerCase();
  const legacyLocaleRedirect = legacyLocalePathRedirect(pathname);
  if (legacyLocaleRedirect) return legacyLocaleRedirect;
  const localizedRoute = localizedStaticRoute(pathname);
  if (localizedRoute && pathname !== localizedRoute.canonicalPathname) {
    return localizedRoute.canonicalPathname;
  }
  const pagePath = publicPagePath(pathname);
  if (pagePath) return pathname === pagePath ? null : pagePath;
  if (['/landing', '/landing/'].includes(lower)) return '/about';
  if (['/changelog', '/changelog/', '/roadmap', '/roadmap/'].includes(lower)) return '/history';
  const eventSlug = eventCampaignSlugFromPath(lower);
  if (eventSlug) {
    const canonicalEventPath = eventPublicPathFromSlug(eventSlug);
    if (pathname !== lower || lower.replace(/\/$/, '') !== canonicalEventPath.replace(/\/$/, '')) {
      return canonicalEventPath;
    }
  }
  return null;
}

function eventPublicPathFromSlug(slug: string) {
  const edition = /^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d+)$/.exec(slug);
  const namespace = edition?.[1];
  const number = edition?.[2];
  return namespace && number ? `/events/${namespace}/${number}/` : `/events/${slug}/`;
}

function eventCampaignSlugFromPath(pathname: string) {
  const path = String(pathname || '').replace(/\/$/, '');
  const direct = /^\/events\/([^/]+)$/.exec(path);
  const directSlug = direct?.[1];
  if (directSlug && EVENT_CAMPAIGN_SLUG_RE.test(directSlug)) return directSlug;

  // Preserve the initially published /events/asamo/0 shape while allowing the
  // control plane to use the canonical campaign slug `asamo-0`. New campaigns
  // can use /events/<slug>; this compatibility form deliberately accepts only
  // a validated namespace + numeric-edition path so arbitrary nested static paths
  // can never be interpreted as campaign identifiers.
  const legacy = /^\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(\d+)$/.exec(path);
  if (!legacy) return null;
  const legacyNamespace = legacy[1];
  const legacyEdition = legacy[2];
  if (!legacyNamespace || !legacyEdition) return null;
  const slug = `${legacyNamespace}-${legacyEdition}`;
  return EVENT_CAMPAIGN_SLUG_RE.test(slug) ? slug : null;
}

function routeStaticPath(pathname: string) {
  const path = pathname.toLowerCase();
  const localizedRoute = localizedStaticRoute(pathname);
  if (localizedRoute) return localizedRoute.assetPathname;
  const pageAsset = PUBLIC_PAGE_ASSETS.get(publicPagePath(path) ?? '');
  if (pageAsset) return pageAsset;
  if (eventCampaignSlugFromPath(path)) return EVENT_PAGE_ASSET_PATH;
  return null;
}

const PUBLIC_PAGE_CACHE_CONTROL =
  'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800';

function cacheHeadersForPath(pathname: string, assetPathname = pathname): Record<string, string> {
  if (assetPathname === '/translation-catalogs.json') {
    return { 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' };
  }
  if (pathname.toLowerCase().startsWith('/events/')) {
    return {
      ...APP_SHELL_FRESH_CACHE_HEADERS,
      'X-Robots-Tag': 'noindex, nofollow',
    };
  }
  if (
    assetPathname === '/admin.js' ||
    assetPathname === '/admin.css' ||
    assetPathname === '/clearable-editors.js'
  ) {
    return APP_SHELL_FRESH_CACHE_HEADERS;
  }
  if (assetPathname === '/service-worker.js') return { 'Cache-Control': 'no-cache' };
  // The public pages' font sheets and their blocking Han order script
  // (src/i18n/public-font-urls.ts): stable names whose content follows the
  // hashed app sheets and the app's Han order, so they live exactly as long
  // as a public page and are never immutable.
  if (assetPathname.startsWith('/web-fonts/') || assetPathname === PUBLIC_HAN_ORDER_SCRIPT_URL) {
    return { 'Cache-Control': PUBLIC_PAGE_CACHE_CONTROL };
  }
  if (/^\/og-.+\.png$/.test(assetPathname)) {
    return { 'Cache-Control': 'public, max-age=86400, s-maxage=604800' };
  }
  if (
    assetPathname.startsWith('/assets/') ||
    assetPathname.startsWith('/fonts/') ||
    assetPathname.startsWith('/landing/') ||
    assetPathname.startsWith('/designsystem/assets/')
  ) {
    return { 'Cache-Control': 'public, max-age=31536000, immutable' };
  }
  if (localizedStaticRoute(pathname)?.kind === 'about' || publicPagePath(pathname)) {
    return { 'Cache-Control': PUBLIC_PAGE_CACHE_CONTROL };
  }
  return {};
}

/**
 * The path's cache headers are the file's. A server still on the other release
 * answers 404 for a new file while a deploy spreads, and with the file's
 * one-year lifetime a browser would never ask for it again. `no-cache`, not
 * `no-store`: the service worker drops its own copy of a URL on `no-store`.
 */
function assetCacheHeaders(response: Response, pathname: string, assetPathname: string) {
  const headers = cacheHeadersForPath(pathname, assetPathname);
  return response.status >= 400 && headers['Cache-Control']?.startsWith('public')
    ? { ...headers, 'Cache-Control': 'no-cache' }
    : headers;
}

function isLocalHttpHost(hostname: string) {
  const normalized = String(hostname)
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/:\d+$/, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function isLocalHttpRequest(request: Request, url: URL) {
  return (
    isLocalHttpHost(url.hostname) ||
    isLocalHttpHost(url.host) ||
    isLocalHttpHost(request.headers.get('host') || '')
  );
}

async function customNotFoundResponse(
  request: Request,
  env: AppEnv,
  assetResponse: Response,
): Promise<Response | null> {
  if (
    assetResponse.status !== 404 ||
    (request.method !== 'GET' && request.method !== 'HEAD') ||
    !String(request.headers.get('Accept') || '')
      .toLowerCase()
      .includes('text/html')
  ) {
    return null;
  }
  const fetchDestination = String(request.headers.get('Sec-Fetch-Dest') || '').toLowerCase();
  // Service-worker fetch(request, { signal }) forwards a navigation as
  // destination "empty" while preserving its HTML Accept header. Explicit
  // non-document destinations must still keep their original asset response.
  if (
    fetchDestination &&
    fetchDestination !== 'empty' &&
    fetchDestination !== 'document' &&
    fetchDestination !== 'iframe'
  ) {
    return null;
  }

  // The original validator or range belongs to the missing URL, not to the
  // branded error document that supplies its body.
  const pageRequest = withoutValidatorsAndRange(request);

  let page: Response;
  try {
    page = await fetchAsset(env, pageRequest, '/404.html');
  } catch {
    return null;
  }
  if (
    page.status !== 200 ||
    !String(page.headers.get('Content-Type') || '')
      .toLowerCase()
      .includes('text/html')
  ) {
    return null;
  }

  return new Response(request.method === 'HEAD' ? null : page.body, {
    status: 404,
    statusText: 'Not Found',
    headers: page.headers,
  });
}

async function serveStatic(request: Request, env: AppEnv, ctx: AppExecutionContext | undefined) {
  const url = new URL(request.url);
  const legacyLanguageRedirect = legacyAboutLanguageRedirect(url);
  if (legacyLanguageRedirect) return Response.redirect(legacyLanguageRedirect.href, 301);
  const localizedRoute = localizedStaticRoute(url.pathname);
  const assetPathname = routeStaticPath(url.pathname);
  const redirect = redirectTarget(url.pathname);
  if (redirect) {
    const target = new URL(redirect, url);
    // An event alias leads to a bare campaign address; every page keeps its query.
    if (!redirect.startsWith('/events/')) {
      target.search = url.search;
      target.hash = url.hash;
    }
    return Response.redirect(target.href, 301);
  }

  if (
    url.pathname.toLowerCase() === '/404.html' &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    const page = await fetchAsset(env, request, '/404.html');
    if (
      page.status === 200 &&
      String(page.headers.get('Content-Type') || '')
        .toLowerCase()
        .includes('text/html')
    ) {
      return withSecurityHeaders(
        new Response(request.method === 'HEAD' ? null : page.body, {
          status: 404,
          statusText: 'Not Found',
          headers: page.headers,
        }),
        CUSTOM_NOT_FOUND_HEADERS,
      );
    }
    return withSecurityHeaders(page, CUSTOM_NOT_FOUND_HEADERS);
  }

  if (url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
    return withSecurityHeaders(await fetchAsset(env, request, '/index.html'), {
      ...APP_SHELL_FRESH_CACHE_HEADERS,
      ...APP_DOCUMENT_SECURITY_HEADERS,
    });
  }

  if (url.pathname === '/index.html' && (request.method === 'GET' || request.method === 'HEAD')) {
    return withSecurityHeaders(await fetchAsset(env, request, '/index.html'), {
      ...APP_SHELL_FRESH_CACHE_HEADERS,
      ...APP_DOCUMENT_SECURITY_HEADERS,
    });
  }

  if (
    url.pathname === '/screensaver.html' &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    return withSecurityHeaders(await fetchAsset(env, request, '/screensaver.html'), {
      ...SCREENSAVER_SECURITY_HEADERS,
    });
  }

  if (
    url.pathname === '/designsystem/loading' &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    return withSecurityHeaders(await fetchAsset(env, request, '/designsystem/loading.html'), {
      ...LOADING_PREVIEW_SECURITY_HEADERS,
    });
  }

  // Locale entry points are finite, generated assets rather than SPA fallbacks.
  // Resolve them before the Soro article checks so a supported language code can
  // never be mistaken for a legacy root-level article slug.
  if (localizedRoute && (request.method === 'GET' || request.method === 'HEAD')) {
    if (localizedRoute.kind === 'about') {
      return serveAboutPage(request, env, ctx, localizedRoute.assetPathname);
    }
    const response = await fetchAsset(env, request, localizedRoute.assetPathname);
    if (request.method === 'HEAD') {
      return withSecurityHeaders(
        new Response(null, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        }),
        { ...APP_SHELL_FRESH_CACHE_HEADERS, ...APP_DOCUMENT_SECURITY_HEADERS },
      );
    }
    return withSecurityHeaders(response, {
      ...APP_SHELL_FRESH_CACHE_HEADERS,
      ...APP_DOCUMENT_SECURITY_HEADERS,
    });
  }

  const inviteMatch = url.pathname.match(/^\/(\d{6})$/);
  if (inviteMatch && (request.method === 'GET' || request.method === 'HEAD')) {
    const inviteCode = inviteMatch[1];
    if (inviteCode) return serveInvitePage(request, env, inviteCode);
  }

  if (/^\/og\/invite\/\d{6}\.png$/.test(url.pathname)) {
    const response = await fetchAsset(env, request, '/og-invite.png');
    return withSecurityHeaders(response, {
      'Cache-Control': 'public, max-age=86400, s-maxage=604800',
      'X-OG-Source': 'static',
    });
  }

  if (request.method === 'GET' || request.method === 'HEAD') {
    const lowercasePathname = url.pathname.toLowerCase();
    const isRetiredUiKitPath =
      lowercasePathname === '/ui_kits' ||
      lowercasePathname.startsWith('/ui_kits/') ||
      lowercasePathname === '/designsystem/ui_kits' ||
      lowercasePathname.startsWith('/designsystem/ui_kits/');
    if (isRetiredUiKitPath) {
      return withSecurityHeaders(
        new Response(request.method === 'HEAD' ? null : 'Gone', {
          status: 410,
          headers: {
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        }),
      );
    }

    if (url.pathname === '/blog' || url.pathname === '/blog/') {
      const post = url.searchParams.get('post') || '';
      if (isValidSoroSlug(post)) {
        const hiddenSlugs = await readSoroHiddenSlugs(env);
        if (!hiddenSlugs.has(post)) {
          url.searchParams.delete('post');
          url.pathname = soroArticlePath(post);
          return Response.redirect(url.href, 301);
        }
      }
      return serveSoroBlogIndex(request, env, ctx);
    }

    if (url.pathname === SORO_BLOG_SITEMAP_PATH) return serveSoroBlogSitemap(request, env, ctx);

    const soroBlogSlug = isPotentialSoroBlogArticlePath(url.pathname);
    if (soroBlogSlug) {
      const canonicalPath = soroArticlePath(soroBlogSlug);
      if (url.pathname !== canonicalPath) {
        url.pathname = canonicalPath;
        return Response.redirect(url.href, 301);
      }
      const articleResponse = await serveSoroArticlePage(request, env, soroBlogSlug, ctx);
      if (articleResponse) return articleResponse;
      const missingArticle = new Response('Not found', { status: 404 });
      const customNotFound = await customNotFoundResponse(request, env, missingArticle);
      return customNotFound
        ? withSecurityHeaders(customNotFound, CUSTOM_NOT_FOUND_HEADERS)
        : withSecurityHeaders(missingArticle);
    }

    const soroImageKey = soroImageKeyFromPathname(url.pathname);
    if (soroImageKey) return serveSoroImage(request, env, soroImageKey);

    // Canonical static documents take precedence over the legacy root-level
    // Soro slug fallback. Otherwise paths such as /developers perform a live
    // RSS request merely to prove that they are not article slugs.
    if (assetPathname) {
      if (assetPathname === '/about.html') return serveAboutPage(request, env, ctx);
      const response = await fetchAsset(env, request, assetPathname);
      return withSecurityHeaders(
        response,
        assetCacheHeaders(response, url.pathname, assetPathname),
      );
    }

    const soroSlug = isPotentialSoroArticlePath(url.pathname);
    if (soroSlug) {
      if (await hasSoroArticlePublic(env, ctx, soroSlug)) {
        url.pathname = soroArticlePath(soroSlug);
        return Response.redirect(url.href, 301);
      }
    }
  }

  const response = assetPathname
    ? await fetchAsset(env, request, assetPathname)
    : await fetchAsset(env, request);

  const customNotFound = await customNotFoundResponse(request, env, response);
  if (customNotFound) return withSecurityHeaders(customNotFound, CUSTOM_NOT_FOUND_HEADERS);

  return withSecurityHeaders(
    response,
    assetCacheHeaders(response, url.pathname, assetPathname || url.pathname),
  );
}

function accountDeletionDependencies(env: AppEnv) {
  return {
    purgeProRoomAccountAuthority: (input: Parameters<typeof purgeProRoomAccountAuthority>[0]) =>
      purgeProRoomAccountAuthority(input, env),
    orphanAccountProGrants: (accountId: string) => orphanAccountProGrants(env, accountId),
  };
}

/**
 * Continues the queued account deletions and logs how much is left, as counts
 * only. A job that fails is retried about ten minutes later, so one stuck
 * account does not log every minute.
 */
async function continueAccountDeletions(env: AppEnv, options: { accountId?: string } = {}) {
  try {
    const { purgedEdges, failedEdges, pendingAccounts, overdueAccounts } =
      await cleanupPendingAccountDeletions(env, accountDeletionDependencies(env), options);
    if (failedEdges > 0 || pendingAccounts > 0) {
      console.warn('[Account deletion] jobs remain unfinished', {
        pendingAccounts,
        overdueAccounts,
        failedEdges,
        purgedEdges,
      });
    }
  } catch (error) {
    console.warn('[Account deletion] cleanup failed', logErrorClass(error));
  }
}

export default {
  async scheduled(
    event: { cron?: unknown; scheduledTime?: unknown },
    env: unknown,
    ctx: AppExecutionContext,
  ) {
    if (!isAppEnv(env)) throw new TypeError('App Worker environment unavailable');
    const cron = typeof event?.cron === 'string' ? event.cron : null;
    // The live-App report runs before the maintenance return: the effective
    // App build floor must follow whatever App is live, maintenance or not.
    if ((cron === null || cron === '* * * * *') && env.ASSETS && env.MUSIXQUARE_SERVICE_CONTROL) {
      ctx.waitUntil(reportServedAppBuild(env));
    }
    // The browser checks' starter (RO-57): at a browser check minute the
    // minute cron asks GitHub to start the status monitor workflow, whose own
    // schedule only backs this up. It too runs before the maintenance read and
    // its return: the browser job reads maintenance itself and records
    // maintenance marks, so its rows stay honest. Deferred like the minute
    // cron's other jobs, so none of them waits on GitHub; the dispatch is
    // bounded by STATUS_DISPATCH_TIMEOUT_MS and never rejects. A null cron or
    // an event without a numeric scheduledTime never dispatches.
    if (cron === '* * * * *' && isStatusDispatchMinute(event?.scheduledTime)) {
      ctx.waitUntil(dispatchStatusMonitor(statusDispatchDeps(env)));
    }
    // Digests of deleted account sessions go within their ten minutes, during
    // maintenance too: the privacy page states no exception.
    if ((cron === null || cron === '* * * * *') && env.MUSIXQUARE_AUTH_DB) {
      ctx.waitUntil(cleanupDeletedAccountSessions(env));
    }
    const serviceStatus = await readServiceMaintenance(env, { context: ctx });
    // The /status server checks also run before the maintenance return: during
    // maintenance they record maintenance marks and open nothing. The run is
    // awaited, not deferred: a Cron Trigger invocation may run for 15 minutes
    // of wall time, and the run settles within its own deadline.
    if (cron === STATUS_SERVER_CRON) {
      await runStatusServerChecks(
        statusServerCheckDeps(env, ctx, serviceStatus, event?.scheduledTime),
      );
      return;
    }
    if (serviceStatus.enabled) return;

    if (cron === null || cron === '0 */6 * * *') {
      ctx.waitUntil(loadSoroFeeds(env, { mirrorImages: 'all' }));
      ctx.waitUntil(cleanupExpiredAdminMetrics(env));
      ctx.waitUntil(cleanupExpiredProRoomAdminAudit(env));
      if (env.MUSIXQUARE_AUTH_DB) ctx.waitUntil(cleanupExpiredAccountSessions(env));
      if (env.MUSIXQUARE_AUTH_DB && getAdminDb(env)) {
        // Repair sweep: the room Durable Object can finish decommissioning
        // through its own alarm without another admin DELETE request.
        ctx.waitUntil(retireDecommissionedAccountProRoomEdges(env));
      }
      const adminDb = getAdminDb(env);
      if (adminDb && getProRoomAdminNamespace(env)) {
        // Repair the display/index mirror after a successful canonical room
        // activation whose best-effort D1 write was interrupted. Exact
        // generation and terminal-state predicates remain enforced by the
        // reconciliation update.
        ctx.waitUntil(
          (async () => {
            try {
              const rooms = await listAdminProRooms(adminDb);
              await reconcileStaleAdminProRoomActivations(env, adminDb, rooms);
            } catch (error) {
              console.warn(
                '[PRO registry] activation-state reconciliation failed',
                logErrorClass(error),
              );
            }
          })(),
        );
      }
    }
    if (env.MUSIXQUARE_AUTH_DB && (cron === null || cron === '* * * * *')) {
      ctx.waitUntil(continueAccountDeletions(env));
      if (getAdminDb(env)) {
        ctx.waitUntil(
          retireDecommissionedAccountProRoomEdges(env, {
            sinceMs: Date.now() - 15 * 60 * 1000,
          }),
        );
      }
    }
    const reconciliationDb = getAdminDb(env);
    if (
      (cron === null || cron === '* * * * *') &&
      reconciliationDb &&
      getProRoomAdminNamespace(env)
    ) {
      ctx.waitUntil(
        (async () => {
          try {
            await reconcileOwnerTransferSagas(env, reconciliationDb);
          } catch (error) {
            console.warn(
              '[PRO owner transfer] scheduled reconciliation failed',
              logErrorClass(error),
            );
          }
        })(),
      );
      ctx.waitUntil(
        reconcileProGrantLifecycle(env, proGrantDependencies(env)).catch((error) => {
          console.warn('[PRO grants] scheduled reconciliation failed', logErrorClass(error));
        }),
      );
    }
  },

  async fetch(request: Request, env: unknown, ctx?: AppExecutionContext) {
    if (!isAppEnv(env)) throw new TypeError('App Worker environment unavailable');
    const url = new URL(request.url);
    const mustUpgradeProtocol = url.protocol === 'http:' && !isLocalHttpRequest(request, url);
    const mustUseCanonicalHost = url.hostname === 'www.musixquare.com';
    const trailingInviteMatch =
      request.method === 'GET' || request.method === 'HEAD'
        ? url.pathname.match(/^\/(\d{6})\/$/)
        : null;
    if (mustUpgradeProtocol || mustUseCanonicalHost || trailingInviteMatch) {
      if (mustUpgradeProtocol) url.protocol = 'https:';
      if (mustUseCanonicalHost) url.hostname = 'musixquare.com';
      if (trailingInviteMatch) url.pathname = `/${trailingInviteMatch[1]}`;
      return withSecurityHeaders(Response.redirect(url.href, 308));
    }

    if (!isServiceMaintenanceAdminBypass(request, url)) {
      const maintenance = readCachedServiceMaintenance(env);
      if (maintenance.refreshNeeded) {
        // Deliberately detach the control-plane refresh from the public fetch
        // promise. A wedged cross-Worker binding must never hold user traffic
        // open while the last canonical state remains usable.
        const refresh = new Promise<void>((resolve) => setTimeout(resolve, 0))
          .then(() => readServiceMaintenance(env, { context: ctx }))
          .then(() => undefined)
          .catch(() => undefined);
        if (ctx) ctx.waitUntil(refresh);
      }
      if (maintenance.state?.enabled) {
        return withSecurityHeaders(
          serviceMaintenanceResponse(request, maintenance.state, {
            format:
              url.pathname.startsWith('/api/') && !isAccountSignInPagePath(url.pathname)
                ? 'json'
                : 'html',
            language: localizedStaticRoute(legacyLocalePathRedirect(url.pathname) ?? url.pathname)
              ?.language,
          }),
        );
      }
    }

    if (url.pathname === PRO_YOUTUBE_DURATION_PATH) {
      return withSecurityHeaders(await handleProYouTubeDurationRequest(request, env));
    }

    if (url.pathname.startsWith('/api/auth/')) {
      let rateKey = 'account-auth-mutation';
      let rateLimit = 120;
      let rateWindowSeconds = 60;
      if (url.pathname === '/api/auth/google/start') {
        rateKey = 'account-auth-start';
        // Match the advertised 100-device venue ceiling while retaining a
        // bounded per-IP OAuth initiation budget.
        rateLimit = 120;
        rateWindowSeconds = 10 * 60;
      } else if (url.pathname === '/api/auth/google/callback') {
        rateKey = 'account-auth-callback';
        rateLimit = 120;
        rateWindowSeconds = 10 * 60;
      } else if (url.pathname === '/api/auth/session') {
        // A 100-device venue can legitimately restore many tabs together.
        // This generous ceiling only bounds obviously automated D1 probing.
        rateKey = 'account-auth-session';
        rateLimit = 600;
      } else if (url.pathname === '/api/auth/stats') {
        // Aggregate-only reporting is optional and may flush concurrently for
        // many signed-in listeners behind one venue NAT. Isolate it so a
        // reporting burst cannot consume profile/logout mutation capacity.
        rateKey = 'account-auth-stats';
        rateLimit = 300;
      } else if (url.pathname === '/api/auth/room-assertion') {
        // A full 100-device room refreshes 60-second assertions every 30s:
        // roughly 200 requests/minute behind one venue NAT. Keep this separate
        // from low-frequency profile/logout mutations so a healthy room cannot
        // rate-limit its own identity leases and enter a retry storm.
        rateKey = 'account-auth-room-assertion';
        rateLimit = 600;
      }
      if (!(await checkRateLimit(request, rateKey, rateLimit, rateWindowSeconds))) {
        if (isAccountSignInPagePath(url.pathname)) {
          return withSecurityHeaders(
            accountSignInProblemPage('error', 429, { 'Retry-After': String(rateWindowSeconds) }),
          );
        }
        return json({ error: 'AUTH_RATE_LIMITED' }, 429, {
          'Retry-After': String(rateWindowSeconds),
        });
      }
      const authResponse = await handleAccountAuthRequest(request, env, url, {
        ...accountDeletionDependencies(env),
        ...(ctx
          ? {
              deferAccountSessionTouch: (task: Promise<unknown>) => ctx.waitUntil(task),
              deferAccountDeletion: (accountId: string) =>
                ctx.waitUntil(continueAccountDeletions(env, { accountId })),
            }
          : {}),
      });
      return withSecurityHeaders(authResponse || json({ error: 'NOT_FOUND' }, 404));
    }

    if (url.pathname.startsWith('/api/translations/')) {
      const reading = ['GET', 'HEAD'].includes(request.method);
      if (
        !(await checkRateLimit(
          request,
          reading ? 'translation-read' : 'translation-write',
          reading ? 180 : 40,
          60,
        ))
      ) {
        return withSecurityHeaders(json({ error: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' }));
      }
      const response = await handleTranslationCommunityRequest(request, env, url);
      return withSecurityHeaders(response || json({ error: 'NOT_FOUND' }, 404));
    }

    if (
      url.pathname === '/api/admin/translations' ||
      url.pathname.startsWith('/api/admin/translations/')
    ) {
      const methods = url.pathname.endsWith('/review') ? ['POST'] : ['GET', 'HEAD'];
      const methodError = adminApiMethodAllowed(request, methods);
      if (methodError) return withSecurityHeaders(methodError);
      if (!(await verifyAdminSession(request, env)))
        return withSecurityHeaders(json({ error: 'UNAUTHORIZED' }, 401));
      const response = await handleAdminTranslationCommunityRequest(request, env, url);
      return withSecurityHeaders(response || json({ error: 'NOT_FOUND' }, 404));
    }

    if (url.pathname.startsWith('/api/pro-grants/')) {
      const mutation = request.method === 'POST';
      if (
        !(await checkRateLimit(
          request,
          mutation ? 'pro-grant-redeem' : 'pro-grant-session',
          mutation ? 20 : 120,
          60,
        ))
      ) {
        return json({ error: 'PRO_GRANT_RATE_LIMITED' }, 429, { 'Retry-After': '60' });
      }
      const response = await handleProGrantPublicRequest(
        request,
        env,
        url,
        proGrantDependencies(env),
      );
      return withSecurityHeaders(response || json({ error: 'NOT_FOUND' }, 404));
    }

    if (url.pathname.startsWith('/api/admin/pro-grants/')) {
      const allowedMethods = ['GET', 'HEAD'].includes(request.method) ? ['GET', 'HEAD'] : ['POST'];
      const methodError = adminApiMethodAllowed(request, allowedMethods);
      if (methodError) return methodError;
      if (!(await verifyAdminSession(request, env))) return json({ error: 'UNAUTHORIZED' }, 401);
      const response = await handleProGrantAdminRequest(
        request,
        env,
        url,
        proGrantDependencies(env),
      );
      return withSecurityHeaders(response || json({ error: 'NOT_FOUND' }, 404));
    }

    if (url.pathname.startsWith(`${PRO_ROOM_FACADE_PREFIX}/`)) {
      return handleProRoomFacade(request, env, url);
    }

    if (url.pathname.startsWith(`${STANDARD_SIGNALING_BRIDGE_PREFIX}/`)) {
      return handleStandardSignalingBridge(request, env, url);
    }

    if (
      (url.pathname === '/admin' || url.pathname === '/admin/') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      return renderAdminPage(request, env);
    }

    if (ADMIN_PRO_ROOM_PATH_RE.test(url.pathname)) {
      return handleAdminProRooms(request, env, url.pathname);
    }

    if (ADMIN_PRO_ROOM_OWNER_RECOVERY_PATH_RE.test(url.pathname)) {
      return handleAdminProRoomOwnerRecoveryClaim(request, env, url.pathname);
    }

    if (ADMIN_PRO_ROOM_OWNER_TRANSFER_PATH_RE.test(url.pathname)) {
      return handleAdminProRoomOwnerTransferClaim(request, env, url.pathname);
    }

    if (ADMIN_PRO_ROOM_LEGACY_OWNER_DETACH_PATH_RE.test(url.pathname)) {
      return handleAdminProRoomLegacyOwnerDetach(request, env, url.pathname);
    }

    if (ADMIN_PRO_ROOM_STATE_PATH_RE.test(url.pathname)) {
      return handleAdminProRoomState(request, env, url.pathname);
    }

    if (ADMIN_PRO_ROOM_LABEL_PATH_RE.test(url.pathname)) {
      return handleAdminProRoomLabel(request, env, url.pathname);
    }

    if (ADMIN_PRO_ROOM_DELETE_PATH_RE.test(url.pathname)) {
      return handleAdminProRoomDelete(request, env, url.pathname);
    }

    if (ADMIN_DEVELOPER_API_KEY_PATH_RE.test(url.pathname)) {
      return handleAdminDeveloperApiKeys(request, env, url.pathname);
    }

    switch (url.pathname) {
      case '/api/security-config':
        return handleSecurityConfig(request, env);
      case '/api/capability-challenge':
        return handleCapabilityChallenge(request, env);
      case '/api/capability-token':
        return handleCapabilityToken(request, env);
      case '/api/youtube-search':
        return handleYoutubeSearch(request, env);
      case '/api/youtube-playlist-manifest':
        return handleYoutubePlaylistManifest(request, env);
      case '/api/get-turn-config':
        return handleTurnConfig(request, env);
      case '/api/cloudflare-realtime':
        return handleRealtime(request, env);
      case '/api/announcement/current':
        return handlePublicAnnouncement(request, env, ctx);
      case STATUS_PUBLIC_PATH:
        return handleStatusApi(request, statusApiDeps(env, ctx));
      case APP_BUILD_FLOOR_CLIENT_PATH:
        return handleAppBuildFloorClientRead(request, env, ctx);
      case APP_BUILD_FLOOR_PUBLIC_STATUS_PATH:
        return handleAppBuildFloorStatus(request, env, ctx);
      case APP_BUILD_FLOOR_ADMIN_PATH:
        return handleAdminAppBuildFloor(request, env, ctx);
      case APP_BUILD_FLOOR_OPS_PATH:
        return handleAppBuildFloorOps(request, env, ctx);
      case STATUS_REPORT_PATH:
        return handleStatusReport(request, {
          ...statusOpsDeps(env),
          readMaintenance: () => readServiceMaintenance(env, { context: ctx }),
          record: (rows) => recordStatusReport(env, rows),
        });
      case STATUS_CLAIM_PATH:
        return handleStatusClaim(request, {
          ...statusOpsDeps(env),
          claim: (roomId) => claimStatusProbe(env, roomId),
        });
      case '/api/admin/login':
        return handleAdminLogin(request, env);
      case '/api/admin/logout':
        return handleAdminLogout(request, env);
      case '/api/admin/session':
        return handleAdminSession(request, env);
      case ADMIN_MAINTENANCE_PREVIEW_PATH:
        return handleAdminMaintenancePreview(request, env);
      case '/api/admin/service-status':
        return handleAdminServiceStatus(request, env, ctx);
      case '/api/admin/service-status/history':
        return handleAdminServiceStatusHistory(request, env);
      case '/api/admin/metrics':
        return handleAdminMetrics(request, env);
      case '/api/admin/articles':
        return withSoroVisibilityFailureResponse(handleAdminArticles(request, env));
      case '/api/admin/articles/visibility':
        return withSoroVisibilityFailureResponse(handleAdminArticleVisibility(request, env));
      case '/api/admin/announcement':
        return handleAdminAnnouncement(request, env, ctx);
      case ADMIN_STATUS_NOTE_PATH:
        return handleAdminStatusNote(request, env);
      default:
        return withSoroVisibilityFailureResponse(serveStatic(request, env, ctx));
    }
  },
};
