import type {
  proSessionSchema,
  SystemAudioEndReason,
} from '../../cloudflare/pro-room-session-contract.ts';
import type { ProRoomSettingsSyncSnapshot } from '../core/room-effects.ts';
import type { DevicePlatform, PlaylistSlotsSummary, QueueItemId } from '../types/index.ts';
import type { ProRoomQueueModeSnapshot } from './queue-mode.ts';

export const PRO_ROOM_QUOTA_BYTES = 1024 * 1024 * 1024;
export { ROOM_FILE_MAX_BYTES as PRO_ROOM_MAX_ASSET_BYTES } from '../../cloudflare/room-limits.ts';
export const PRO_ROOM_MAX_PLAYLIST_ITEMS = 1000;
/** What one playlist may take as JSON in the room's storage. */
export const PRO_ROOM_MAX_PLAYLIST_BYTES = 3 * 1024 * 1024;
export const PRO_ROOM_MAX_YOUTUBE_MANIFEST_ITEMS = 5000;
/** At most 100 equal connected participants. */
export const PRO_ROOM_MAX_PRESENCE_ITEMS = 100;
// Persistent account grants and live anonymous grants have independent server
// budgets of 100. The owner is separate only in legacy anonymous-owner rooms.
export const PRO_ROOM_MAX_ADMINISTRATOR_ITEMS = 201;

export type ProRoomStatus = 'unactivated' | 'active' | 'suspended';
export type ProRoomRuntimeStatus = 'awake' | 'sleeping';
export type ProRoomRole = 'owner' | 'controller' | 'member';

export type ProRoomPermission = 'media.add' | 'playback.control' | 'members.kick' | 'chat.notice';

export type ProRoomPermissionSet = Record<ProRoomPermission, boolean>;

export type ProRoomCapability =
  | 'queue.mutate'
  | 'playback.control'
  | 'effects.control'
  | 'asset.upload'
  | 'members.manage'
  | 'room.configure';

const MEMBER_CAPABILITIES = [] as const satisfies readonly ProRoomCapability[];

const OWNER_CAPABILITIES = [
  'queue.mutate',
  'playback.control',
  'effects.control',
  'asset.upload',
  'members.manage',
  'room.configure',
] as const satisfies readonly ProRoomCapability[];

export function capabilitiesForProRoomRole(
  role: ProRoomRole,
  permissions: Readonly<ProRoomPermissionSet> | null = null,
): readonly ProRoomCapability[] {
  if (role === 'owner') return OWNER_CAPABILITIES;
  if (role === 'member') return MEMBER_CAPABILITIES;
  if (!permissions) return ['effects.control'];
  return [
    // Every controller is a settings authority. This is intentionally not a
    // fifth administrator permission toggle.
    'effects.control',
    // `media.add` is retained as the v1 permission key, but represents the
    // complete media-management surface: add/upload, remove, and reorder.
    ...(permissions['media.add'] ? (['queue.mutate'] as const) : []),
    ...(permissions['playback.control'] ? (['playback.control'] as const) : []),
    ...(permissions['media.add'] ? (['asset.upload'] as const) : []),
    ...(permissions['members.kick'] ? (['members.manage'] as const) : []),
  ];
}

function proRoomRoleCan(
  role: ProRoomRole,
  capability: ProRoomCapability,
  permissions: Readonly<ProRoomPermissionSet> | null = null,
): boolean {
  return capabilitiesForProRoomRole(role, permissions).includes(capability);
}

export { proRoomRoleCan as proRoomRoleCanForTests };

interface ProRoomPlaylistItemBase {
  queueItemId: QueueItemId;
  name: string;
  title?: string;
  artist?: string;
  thumbnail?: string;
}

/** A canonical YouTube source persisted by the PRO room service. */
export interface ProRoomYouTubeSource {
  kind: 'youtube';
  videoId: string;
  playlistId?: string;
  /**
   * Canonical, room-owned order for a persisted YouTube playlist. Older
   * snapshots may omit it. `videoId` identifies this row's entry point and
   * must occur in this natural playlist order.
   */
  videoIds?: string[];
}

/**
 * A private R2 object reference. `assetId` and `version` form a stable cache
 * identity. An R2 key or signed URL must never enter the persistent playlist.
 */
export interface ProRoomR2Source {
  kind: 'pro-r2';
  assetId: string;
  version: number;
  byteLength: number;
  mime: string;
  sha256?: string;
}

export type ProRoomMediaSource = ProRoomYouTubeSource | ProRoomR2Source;

export interface ProRoomPlaylistWireItem extends ProRoomPlaylistItemBase {
  source: ProRoomMediaSource;
}

type ProRoomPlaybackState = 'idle' | 'playing' | 'paused';

export interface ProRoomPlaybackCheckpoint {
  coordinatorEpoch: number;
  revision: number;
  state: ProRoomPlaybackState;
  queueItemId: QueueItemId | null;
  positionSeconds: number;
  /** Exact video currently playing inside a persisted YouTube playlist item. */
  youtubeVideoId: string | null;
  /** Zero-based sub-item index paired with `youtubeVideoId`. */
  youtubeSubIndex: number | null;
  updatedAtMs: number;
}

export interface ProRoomPresenceParticipant {
  participantId: string;
  /** Room-scoped person identity. */
  memberId: string;
  /** Stable room-member number; several devices may share it. */
  memberDisplayNumber: number;
  isAuthenticated: boolean;
  displayName: string;
  /** Coarse active-device OS category; no raw UA or hardware model. */
  devicePlatform: DevicePlatform;
  role: ProRoomRole;
  /** Effective server authority. */
  capabilities: ProRoomCapability[];
  joinedAtMs: number;
}

export interface ProRoomAdministrator {
  memberId: string;
  memberDisplayNumber: number;
  isAuthenticated: boolean;
  displayName: string;
  role: 'owner' | 'controller';
  permissions: ProRoomPermissionSet;
  /** Baseline permissions that cannot be disabled by delegation. */
  inheritedPermissions: ProRoomPermission[];
  onlineDeviceCount: number;
}

export interface ProRoomPresenceSnapshot {
  coordinatorEpoch: number;
  revision: number;
  participants: ProRoomPresenceParticipant[];
}

export interface ProRoomQuotaSnapshot {
  limitBytes: number;
  perAssetLimitBytes: number;
  usedBytes: number;
  reservedBytes: number;
}

export interface ProRoomViewerSnapshot {
  memberId: string;
  memberDisplayNumber: number;
  isAuthenticated: boolean;
  participantId: string;
  /** Server-issued nonce identifying this tab/resume presence incarnation. */
  presenceIncarnationId: string;
  displayName: string;
  role: ProRoomRole;
  capabilities: ProRoomCapability[];
}

export type ProRoomSystemAudioStatus = 'idle' | 'preparing' | 'live';

/** Public Cloudflare Realtime coordinates. Ownership credentials never enter this value. */
interface ProRoomSystemAudioSfuPublication {
  publicationId: string;
  sessionId: string;
  track: ProRoomSystemAudioPublicationTrack;
}

/**
 * A room-authoritative LAN-only publication. The authenticated PRO WebSocket
 * carries SDP/ICE, while audio packets stay on host ICE candidates between
 * the participating browsers. A failed or incompatible route is promoted to
 * the legacy SFU publication shape above.
 */
interface ProRoomSystemAudioDirectPublication {
  publicationId: string;
  transport: 'lan-direct';
  protocolVersion: 2;
}

export type ProRoomSystemAudioPublication =
  ProRoomSystemAudioSfuPublication | ProRoomSystemAudioDirectPublication;

export function isProRoomSystemAudioSfuPublication(
  publication: ProRoomSystemAudioPublication,
): publication is ProRoomSystemAudioSfuPublication {
  return 'sessionId' in publication;
}

export function isProRoomSystemAudioDirectPublication(
  publication: ProRoomSystemAudioPublication,
): publication is ProRoomSystemAudioDirectPublication {
  return 'transport' in publication && publication.transport === 'lan-direct';
}

export interface ProRoomSystemAudioPublicationTrack {
  trackName: string;
  mid?: string;
}

interface ProRoomSystemAudioStateBase {
  /** Monotonic fencing generation advanced whenever ownership is revoked or replaced. */
  generation: number;
  status: ProRoomSystemAudioStatus;
  ownerParticipantId: string | null;
  claimExpiresAt: number | null;
  /**
   * Fixed SFU media deadline, a positive timestamp on every SFU live state. A
   * live LAN-direct publication has none and is null here, as PRO snapshot
   * schemaVersion 2 sends it: owner presence and device-count authority end
   * the direct route. The parser refuses the numeric compatibility value of
   * earlier PRO Workers.
   */
  liveExpiresAt: number | null;
  publication: ProRoomSystemAudioPublication | null;
}

interface ProRoomSystemAudioIdleState extends ProRoomSystemAudioStateBase {
  status: 'idle';
  ownerParticipantId: null;
  claimExpiresAt: null;
  liveExpiresAt: null;
  publication: null;
  /** Why the room itself ended the share before this state, when it says so. */
  endReason?: SystemAudioEndReason;
}

interface ProRoomSystemAudioPreparingState extends ProRoomSystemAudioStateBase {
  status: 'preparing';
  ownerParticipantId: string;
  claimExpiresAt: number;
  liveExpiresAt: null;
  publication: null;
}

interface ProRoomSystemAudioLiveState extends ProRoomSystemAudioStateBase {
  status: 'live';
  ownerParticipantId: string;
  claimExpiresAt: null;
  /** A number for an SFU publication, null for a LAN-direct one. */
  liveExpiresAt: number | null;
  publication: ProRoomSystemAudioPublication;
}

/**
 * Authoritative PRO live-share ownership returned by the dedicated
 * `/system-audio` resource and, since 9.0.0, by every presence heartbeat. It
 * stays outside the snapshot, whose exact key sets other replies still share.
 */
export type ProRoomSystemAudioState =
  ProRoomSystemAudioIdleState | ProRoomSystemAudioPreparingState | ProRoomSystemAudioLiveState;

/**
 * Authoritative, fully validated room state returned after
 * activation/authentication: PRO snapshot schemaVersion 2, the wire's own
 * shape and key order.
 */
export interface ProRoomSnapshot {
  schemaVersion: typeof proSessionSchema.snapshot;
  roomCode: string;
  status: ProRoomStatus;
  /** Whether entering the room asks a non-owner for the room PIN. */
  passwordRequired: boolean;
  runtime: ProRoomRuntimeStatus;
  revision: number;
  playlistRevision: number;
  effectsRevision: number;
  queueModeRevision: number;
  playlist: ProRoomPlaylistWireItem[];
  currentQueueItemId: QueueItemId | null;
  playback: ProRoomPlaybackCheckpoint;
  presence: ProRoomPresenceSnapshot;
  quota: ProRoomQuotaSnapshot;
  viewer: ProRoomViewerSnapshot | null;
  administrators: ProRoomAdministrator[];
  /** Every playlist of the room; `playlist` above is the active one. */
  playlistSlots: PlaylistSlotsSummary;
}

/**
 * One presence heartbeat reply. A compact "not modified" reply resolves to
 * the caller's installed snapshot, and a reply without the playlist keeps the
 * caller's, which is still the room's. Every form carries the same system-audio
 * payload as GET `/system-audio`, so the 15-second heartbeat replaces a
 * separate periodic read as the backstop for a lost invalidation. A changed
 * room also sends the settings that changed since the caller's snapshot, at the
 * revisions of the new one.
 */
export interface ProRoomHeartbeat {
  snapshot: ProRoomSnapshot;
  systemAudio: ProRoomSystemAudioState;
  settingsSync?: ProRoomSettingsSyncSnapshot;
  queueMode?: ProRoomQueueModeSnapshot;
}
