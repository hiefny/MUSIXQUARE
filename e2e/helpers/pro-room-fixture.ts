import type { Page, Route } from '@playwright/test';
import { E2E_APP_ORIGIN } from '../config.ts';
export const PRO_ROOM_CODE = '000001';
export const OWNER_RECOVERY_CLAIM = `${'a'.repeat(32)}.${'b'.repeat(43)}`;
export const PARTICIPANT_ID = 'participant_00001';
export const PRESENCE_INCARNATION_ID = 'presence_0000000001';
export const MEMBER_ID = 'member_0000000001';
export const PRO_SIGNALING_ORIGIN = E2E_APP_ORIGIN.replace(/^http/u, 'ws');

/**
 * The `playlistSlots` summary a PRO Worker sends with every snapshot when
 * `playlist` is the active playlist, the first of three. `bytes` adds up the
 * file sizes and is null without files.
 */
function playlistSlotsOf(playlist: readonly unknown[]): Record<string, unknown> {
  let bytes: number | null = null;
  for (const item of playlist as ReadonlyArray<{
    source?: { kind?: string; byteLength?: number };
  }>) {
    if (item.source?.kind === 'pro-r2') bytes = (bytes ?? 0) + Number(item.source.byteLength);
  }
  return {
    activeSlot: 0,
    slots: [
      { count: playlist.length, bytes },
      { count: 0, bytes: null },
      { count: 0, bytes: null },
    ],
  };
}

/**
 * Replaces the active playlist of a snapshot fixture and recounts its
 * `playlistSlots`. The App refuses a snapshot whose active playlist count
 * differs from its playlist, so every change of a fixture's playlist goes
 * through here.
 */
export function setProPlaylist(snapshot: Record<string, unknown>, playlist: unknown[]): void {
  snapshot.playlist = playlist;
  snapshot.playlistSlots = playlistSlotsOf(playlist);
}

export function ownerSnapshot(): Record<string, unknown> {
  const capabilities = [
    'queue.mutate',
    'playback.control',
    'effects.control',
    'asset.upload',
    'members.manage',
    'room.configure',
  ];
  const permissions = {
    'media.add': true,
    'playback.control': true,
    'members.kick': true,
    'chat.notice': true,
  };
  // PRO snapshot schemaVersion 2, the only wire the App reads: no
  // coordinator-era keys, and the entry policy and playlist summaries on
  // every snapshot.
  const snapshot: Record<string, unknown> = {
    schemaVersion: 2,
    roomCode: PRO_ROOM_CODE,
    status: 'active',
    passwordRequired: true,
    runtime: 'awake',
    revision: 4,
    playlistRevision: 0,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [],
    currentQueueItemId: null,
    playback: {
      coordinatorEpoch: 2,
      revision: 0,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: Date.now(),
    },
    presence: {
      coordinatorEpoch: 2,
      revision: 3,
      participants: [
        {
          participantId: PARTICIPANT_ID,
          memberId: MEMBER_ID,
          memberDisplayNumber: 0,
          isAuthenticated: true,
          displayName: 'Recovered owner',
          devicePlatform: 'other',
          role: 'owner',
          capabilities,
          joinedAtMs: Date.now(),
        },
      ],
    },
    quota: {
      limitBytes: 1024 * 1024 * 1024,
      perAssetLimitBytes: 200 * 1024 * 1024,
      usedBytes: 0,
      reservedBytes: 0,
    },
    viewer: {
      memberId: MEMBER_ID,
      memberDisplayNumber: 0,
      isAuthenticated: true,
      participantId: PARTICIPANT_ID,
      presenceIncarnationId: PRESENCE_INCARNATION_ID,
      displayName: 'Recovered owner',
      role: 'owner',
      capabilities,
    },
    administrators: [
      {
        memberId: MEMBER_ID,
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Recovered owner',
        role: 'owner',
        permissions,
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
        onlineDeviceCount: 1,
      },
    ],
  };
  setProPlaylist(snapshot, []);
  return snapshot;
}

/** A presence heartbeat reply, which carries the room's system-audio state. */
export function heartbeatReply(snapshot: object): Record<string, unknown> {
  return {
    snapshot,
    systemAudio: {
      generation: 0,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    },
  };
}

/**
 * Answers the App's clock request the way the PRO Worker does: a version 2
 * reply with the server's integer wall time at the request's arrival and at the
 * reply's send. The App ignores any other version, and its server clock then
 * stays uncalibrated. A test whose server time differs from the device's passes
 * the server's clock.
 */
export function answerProClock(
  socket: { send(message: string): void },
  frame: Record<string, unknown>,
  serverNowMs: () => number = Date.now,
): void {
  if (frame.type !== 'pro-realtime' || frame.channel !== 'clock') return;
  const serverReceivedAtMs = serverNowMs();
  const { requestId, clientSentAtMs } = frame.payload as Record<string, unknown>;
  socket.send(
    JSON.stringify({
      type: 'pro-clock',
      version: 2,
      requestId,
      clientSentAtMs,
      serverReceivedAtMs,
      serverSentAtMs: serverNowMs(),
    }),
  );
}

export function proCorsHeaders(page: Page): Record<string, string> {
  return {
    'access-control-allow-origin': new URL(page.url()).origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-allow-headers':
      'content-type,idempotency-key,x-mxqr-pro-participant-id,x-mxqr-pro-presence-incarnation',
    'content-type': 'application/json; charset=utf-8',
  };
}

export async function fulfillProJson(
  page: Page,
  route: Route,
  body: unknown,
  status = 200,
): Promise<void> {
  await route.fulfill({
    status,
    headers: proCorsHeaders(page),
    body: JSON.stringify(body),
  });
}
