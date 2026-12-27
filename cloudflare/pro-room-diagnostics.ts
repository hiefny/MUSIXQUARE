/**
 * Best-effort, credential-free PRO diagnostics. Counters live only in memory:
 * eviction/cancellation can lose an unflushed window, and Logs retention and
 * platform sampling still apply. No storage, network, timers, or heartbeat logs.
 */
import type { FailStaticServiceMaintenanceRead } from './service-maintenance.ts';

const WINDOW_MS = 60_000;
const REPEATED_DETAILS_PER_WINDOW = 4;
const MAX_COUNT = 2_147_483_647;

// Both counter keys and first-failure slots come exclusively from this table.
// Adding arbitrary request strings here would remove the cardinality bound.
const EVENT_REASONS = {
  presence_join: [],
  presence_reenter: [],
  presence_replay: [],
  presence_takeover: [],
  presence_close: [],
  presence_leave: [],
  presence_expire: [],
  presence_kick: [],
  presence_pin_revoked: [],
  room_sleep: [],
  room_wake: [],
  room_full: [
    'total_presence',
    'non_owner_presence',
    'identity_unavailable',
    'signaling_connections',
  ],
  rate_limited: [
    'pin',
    'admission',
    'owner_recovery',
    'owner_transfer',
    'control',
    'bot',
    'ledger_capacity',
  ],
  // A full receipt ledger is named by its ledger. `playlist_budget` is a
  // playlist's own length or bytes, which only removing tracks frees.
  state_capacity: [
    'core',
    'session_receipt',
    'presence_close_receipt',
    'browser_receipt',
    'developer_receipt',
    'playlist_budget',
    'member_limit',
  ],
  presence_active_elsewhere: [],
  presence_identity_mismatch: [],
  // This means a server-observed numeric projection violation. It does not
  // claim that the browser received or rejected the response.
  snapshot_contract_invalid: ['peer_ordinal', 'member_display_number'],
  registry_failure: ['lookup', 'refresh', 'timeout'],
  // A fail-static maintenance gate refused without a usable state: a cold
  // isolate's first read failed (timeout, error, status or invalid answer,
  // or a shared read its owner could not keep), or a local mutation is fenced.
  maintenance_unavailable: ['timeout', 'error', 'status', 'invalid', 'cancelled', 'fenced'],
  // A gate admitted a request from the last known state although its newest
  // refresh failed, where the fail-closed rule it replaced refused or waited.
  maintenance_stale: ['timeout', 'error', 'status', 'invalid'],
  // A gate refused because the last known state says maintenance, although
  // its newest refresh failed: maintenance may have been switched off since.
  maintenance_stale_refused: ['timeout', 'error', 'status', 'invalid'],
  upstream_timeout: ['response', 'body'],
  upstream_failure: ['fetch', 'response', 'body'],
  // One record per browser completion copy attempt, because the presigned R2
  // CopyObject has no production history before 9.0.17. A plain success
  // logs only its first detail per window (see MEDIA_COPY_SAMPLES).
  media_copy: [
    'ok',
    'unconfigured',
    'network',
    'timeout',
    'body',
    'status_4xx',
    'status_5xx',
    'status_other',
    'precondition',
    'parse',
    'head',
    'etag_mismatch',
    'metadata_mismatch',
  ],
  media_copy_fallback: ['ok', 'source_missing', 'source_mismatch', 'storage', 'verify'],
  // The step a stored upload stopped at: reading it, copying it, deleting it
  // (asset deletion retries included) or committing its completion. The
  // browser copy itself has the two outcome events above.
  media_storage: ['check', 'copy', 'delete', 'commit'],
  // The step a permanent room deletion could not finish; the room retries it.
  // Maintenance, the upload-link wait and the empty window are not failures.
  decommission_failure: [
    'signaling',
    'media',
    'developer_data',
    'developer_limiter',
    'registry',
    'account_link',
  ],
} as const;

export type ProRoomDiagnosticEvent = keyof typeof EVENT_REASONS;
export type ProRoomDiagnosticReason = (typeof EVENT_REASONS)[ProRoomDiagnosticEvent][number];
export type ProRoomDiagnosticEventReason<Event extends ProRoomDiagnosticEvent> =
  (typeof EVENT_REASONS)[Event][number];
export type ProRoomDiagnosticScope = 'room' | 'front' | 'app' | 'signaling' | 'signaling_edge';

const FAILURES = new Set<ProRoomDiagnosticEvent>([
  'room_full',
  'rate_limited',
  'state_capacity',
  'presence_active_elsewhere',
  'presence_identity_mismatch',
  'snapshot_contract_invalid',
  'registry_failure',
  'maintenance_unavailable',
  'maintenance_stale_refused',
  'upstream_timeout',
  'upstream_failure',
  'media_storage',
  'decommission_failure',
]);
// Room-scoped outcome records that share the failures' per-window detail budget,
// plain successes excepted, and alone carry the bounded timing and size fields.
const MEDIA_COPY_EVENTS = new Set<ProRoomDiagnosticEvent>(['media_copy', 'media_copy_fallback']);
// A plain copy success is a timing sample, not a failure: its first detail per
// window is logged, and repeats are summary counts that neither take the
// repeated-detail budget nor count as suppressed. Copy failures and fallbacks
// keep that budget in a room with many successful uploads.
const MEDIA_COPY_SAMPLES = new Set<string>(['media_copy:ok']);
// Served requests counted the same way, per reason: a control outage serves
// every request from the stale state and must not spend the failures' budget.
// The isolate reporters accept these beside failures.
const SAMPLE_EVENTS = new Set<ProRoomDiagnosticEvent>(['maintenance_stale']);
// The 1 GiB room quota bounds a single file well below the largest bucket.
const MAX_SIZE_BUCKET_MIB = 4_096;
const MAX_ELAPSED_MS = 3_600_000;
const OPERATIONS = [
  'sessions',
  'presence_enter',
  'presence_close',
  'session_close',
  'heartbeat',
  'bootstrap',
  'registry_refresh',
  'registry_lookup',
  'maintenance_gate',
  'system_audio',
  'account_lease',
  'snapshot',
  'media_reserve',
  'media_complete',
  'media_delete',
  'media_cleanup',
  'alarm',
  // BOT stages and Developer API routes share the Developer receipt ledger;
  // these two tell their refusals apart.
  'bot',
  'developer',
  'other',
] as const;

export interface ProRoomDiagnosticContext {
  readonly scope: ProRoomDiagnosticScope;
  readonly roomCode?: unknown;
  readonly roomGeneration?: unknown;
  readonly versionId?: unknown;
}

export interface ProRoomDiagnosticDetail {
  readonly operation?: (typeof OPERATIONS)[number];
  readonly reason?: ProRoomDiagnosticReason;
  readonly livePresence?: unknown;
  readonly residentPresence?: unknown;
  readonly nonOwnerPresence?: unknown;
  readonly storedSessions?: unknown;
  readonly maxPeerOrdinal?: unknown;
  readonly sessionReceipts?: unknown;
  readonly affectedCount?: unknown;
  readonly socketCount?: unknown;
  readonly authorityTargetCount?: unknown;
  readonly authorityPresenceRevision?: unknown;
  readonly ticketPresenceRevision?: unknown;
  readonly status?: unknown;
  readonly retryAfterSeconds?: unknown;
  /** Media copy events only: whole milliseconds the attempt took. */
  readonly elapsedMs?: unknown;
  /** Media copy events only: the file size rounded up to a power-of-two MiB. */
  readonly sizeBucketMiB?: unknown;
}

const METRICS = [
  'livePresence',
  'residentPresence',
  'nonOwnerPresence',
  'storedSessions',
  'maxPeerOrdinal',
  'sessionReceipts',
  'affectedCount',
  'socketCount',
  'authorityTargetCount',
  'authorityPresenceRevision',
  'ticketPresenceRevision',
] as const;
type Metrics = Partial<Record<(typeof METRICS)[number], number | null>>;

function property(value: unknown, key: string): unknown {
  try {
    return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  } catch {
    return undefined;
  }
}

function boundedInteger(value: unknown, maximum = MAX_COUNT): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum
    ? value
    : null;
}

function contextFields(context: unknown) {
  const scope = property(context, 'scope');
  const code = property(context, 'roomCode');
  const version = property(context, 'versionId');
  return {
    scope:
      scope === 'room' ||
      scope === 'front' ||
      scope === 'app' ||
      scope === 'signaling' ||
      scope === 'signaling_edge'
        ? scope
        : 'unknown',
    roomCode: typeof code === 'string' && /^\d{6}$/.test(code) ? code : null,
    roomGeneration: boundedInteger(property(context, 'roomGeneration'), Number.MAX_SAFE_INTEGER),
    versionId:
      typeof version === 'string' &&
      /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(version)
        ? version
        : null,
  };
}

function metricFields(detail: unknown): Metrics {
  const result: Metrics = {};
  for (const key of METRICS) {
    const value = property(detail, key);
    // Missing is different from supplied-but-invalid. Never coerce objects,
    // numeric strings, NaN, or negative counts into plausible measurements.
    if (value !== undefined) {
      result[key] = boundedInteger(
        value,
        key === 'authorityPresenceRevision' || key === 'ticketPresenceRevision'
          ? Number.MAX_SAFE_INTEGER
          : MAX_COUNT,
      );
    }
  }
  return result;
}

// A bucket, never an exact byte count: only powers of two from 1 MiB pass.
function sizeBucketMiB(value: unknown): number | null {
  const bucket = boundedInteger(value, MAX_SIZE_BUCKET_MIB);
  return bucket !== null && bucket > 0 && (bucket & (bucket - 1)) === 0 ? bucket : null;
}

function emit(record: Record<string, unknown>): void {
  try {
    console.log({ diagnostic: 'pro_room', schema: 1, ...record });
  } catch {
    // Logging must never change admission, cleanup, or the original failure.
  }
}

/** Create one instance per room object; do not reuse it across room identities. */
export class ProRoomDiagnostics {
  private summaryStartMs: number | null = null;
  private lastSummaryMs: number | null = null;
  private detailStartMs: number | null = null;
  private counts: Record<string, number> = {};
  private affectedCounts: Record<string, number> = {};
  private readonly seenFailures = new Set<string>();
  private repeatedDetails = 0;
  private suppressedDetails = 0;
  private peakPresence: number | null = null;
  private latest: Metrics = {};

  constructor(private readonly getContext: () => ProRoomDiagnosticContext) {}

  record(
    event: ProRoomDiagnosticEvent,
    detail: ProRoomDiagnosticDetail = {},
    eventContext?: ProRoomDiagnosticContext,
  ): void {
    try {
      if (typeof event !== 'string' || !Object.hasOwn(EVENT_REASONS, event)) return;
      const nowMs = Date.now();
      this.flushIfDue();
      this.summaryStartMs ??= nowMs;
      if (this.detailStartMs === null || nowMs - this.detailStartMs >= WINDOW_MS) {
        this.detailStartMs = nowMs;
        this.seenFailures.clear();
        this.repeatedDetails = 0;
      }
      const rawReason = property(detail, 'reason');
      const allowedReasons: readonly string[] = EVENT_REASONS[event];
      const reason =
        typeof rawReason === 'string' && allowedReasons.includes(rawReason) ? rawReason : null;
      const key = reason === null ? event : `${event}:${reason}`;
      this.counts[key] = Math.min(MAX_COUNT, (this.counts[key] ?? 0) + 1);
      const metrics = metricFields(detail);
      if (typeof metrics.affectedCount === 'number') {
        this.affectedCounts[key] = Math.min(
          MAX_COUNT,
          (this.affectedCounts[key] ?? 0) + metrics.affectedCount,
        );
      }
      this.latest = { ...this.latest, ...metrics };
      if (typeof metrics.livePresence === 'number') {
        this.peakPresence = Math.max(this.peakPresence ?? 0, metrics.livePresence);
      }
      const mediaCopy = MEDIA_COPY_EVENTS.has(event);
      const sample = SAMPLE_EVENTS.has(event);
      if (!FAILURES.has(event) && !mediaCopy && !sample) return;
      const first = !this.seenFailures.has(key);
      if (!first && (sample || MEDIA_COPY_SAMPLES.has(key))) return;
      if (!first && this.repeatedDetails >= REPEATED_DETAILS_PER_WINDOW) {
        this.suppressedDetails = Math.min(MAX_COUNT, this.suppressedDetails + 1);
        return;
      }
      this.seenFailures.add(key);
      if (!first) this.repeatedDetails += 1;
      const operation = property(detail, 'operation');
      const status = boundedInteger(property(detail, 'status'), 599);
      emit({
        kind: 'event',
        ...contextFields(eventContext ?? this.getContext()),
        observedAtMs: nowMs,
        event,
        reason,
        operation:
          typeof operation === 'string' && (OPERATIONS as readonly string[]).includes(operation)
            ? operation
            : null,
        ...metrics,
        status: status !== null && status >= 100 ? status : null,
        retryAfterSeconds: boundedInteger(property(detail, 'retryAfterSeconds'), 86_400),
        ...(mediaCopy
          ? {
              elapsedMs: boundedInteger(property(detail, 'elapsedMs'), MAX_ELAPSED_MS),
              sizeBucketMiB: sizeBucketMiB(property(detail, 'sizeBucketMiB')),
            }
          : {}),
      });
    } catch {
      // Providers/getters may fail during partial initialization or cleanup.
    }
  }

  /** Call from existing traffic/alarms. Quiet rooms create no diagnostic timer. */
  flushIfDue(): void {
    try {
      if (this.summaryStartMs !== null && Date.now() - this.summaryStartMs >= WINDOW_MS) {
        this.flush('interval');
      }
    } catch {
      // A diagnostic flush is never a reason to fail a request or alarm.
    }
  }

  /** Early final-state flushes share the one-summary-per-minute budget. */
  flush(trigger: 'sleep' | 'close' | 'interval'): void {
    try {
      if (trigger !== 'sleep' && trigger !== 'close' && trigger !== 'interval') return;
      const nowMs = Date.now();
      if (
        this.summaryStartMs === null ||
        Object.keys(this.counts).length === 0 ||
        (this.lastSummaryMs !== null && nowMs - this.lastSummaryMs < WINDOW_MS)
      ) {
        return;
      }
      emit({
        kind: 'summary',
        ...contextFields(this.getContext()),
        windowStartMs: this.summaryStartMs,
        windowEndMs: nowMs,
        trigger,
        counts: this.counts,
        ...(Object.keys(this.affectedCounts).length > 0
          ? { affectedCounts: this.affectedCounts }
          : {}),
        suppressedDetails: this.suppressedDetails,
        peakPresence: this.peakPresence,
        latest: this.latest,
      });
      this.lastSummaryMs = nowMs;
      this.summaryStartMs = null;
      this.counts = {};
      this.affectedCounts = {};
      this.suppressedDetails = 0;
      this.peakPresence = null;
      this.latest = {};
      // Do not reset detail slots here: repeated close/sleep churn must not
      // bypass the detail budget by triggering early summary flushes.
    } catch {
      // No caller depends on diagnostic delivery.
    }
  }
}

// Exactly three isolate reporters, one per stateless handler that reports (the
// PRO front, the App's PRO facade and the signaling edge), never a map keyed by
// room, URL, or user. Detailed failures retain room context; isolate summaries
// intentionally combine rooms and use null room fields. They are not
// room-specific failure totals.
let frontVersionId: unknown;
let appVersionId: unknown;
let signalingEdgeVersionId: unknown;
const frontDiagnostics = new ProRoomDiagnostics(() => ({
  scope: 'front',
  versionId: frontVersionId,
}));
const appDiagnostics = new ProRoomDiagnostics(() => ({ scope: 'app', versionId: appVersionId }));
const signalingEdgeDiagnostics = new ProRoomDiagnostics(() => ({
  scope: 'signaling_edge',
  versionId: signalingEdgeVersionId,
}));

/**
 * The one diagnostic a fail-static maintenance gate leaves, if any: a refusal
 * without a usable state, a refusal on a stale maintenance state (the newest
 * refresh failed, so maintenance may have been switched off since), or a
 * request served from the last known state because the newest refresh failed.
 * Maintenance the newest read answered is the operator's intent and stays
 * silent.
 */
export function maintenanceGateDiagnostic(
  read: Pick<FailStaticServiceMaintenanceRead, 'basis' | 'failure'> & {
    readonly state: { readonly enabled: boolean };
  },
  status?: number,
): {
  event: 'maintenance_unavailable' | 'maintenance_stale_refused' | 'maintenance_stale';
  detail: ProRoomDiagnosticDetail;
} | null {
  const reason = read.failure ?? undefined;
  const reasonDetail = reason === undefined ? {} : { reason };
  if (read.basis === 'unavailable' || (read.basis === 'stale' && read.state.enabled)) {
    return {
      event: read.basis === 'unavailable' ? 'maintenance_unavailable' : 'maintenance_stale_refused',
      detail: {
        operation: 'maintenance_gate',
        ...reasonDetail,
        ...(status === undefined ? {} : { status }),
      },
    };
  }
  if (read.basis === 'stale') {
    return {
      event: 'maintenance_stale',
      detail: { operation: 'maintenance_gate', ...reasonDetail },
    };
  }
  return null;
}

export function reportProRoomFrontDiagnostic(
  context: ProRoomDiagnosticContext,
  event: ProRoomDiagnosticEvent,
  detail: ProRoomDiagnosticDetail = {},
): void {
  try {
    if (!FAILURES.has(event) && !SAMPLE_EVENTS.has(event)) return;
    const scope = property(context, 'scope');
    if (scope === 'front') {
      frontVersionId = contextFields(context).versionId;
      frontDiagnostics.record(event, detail, context);
    } else if (scope === 'app') {
      appVersionId = contextFields(context).versionId;
      appDiagnostics.record(event, detail, context);
    } else if (scope === 'signaling_edge') {
      signalingEdgeVersionId = contextFields(context).versionId;
      signalingEdgeDiagnostics.record(event, detail, context);
    }
  } catch {
    // Preserve the facade's response even if observability is unavailable.
  }
}
