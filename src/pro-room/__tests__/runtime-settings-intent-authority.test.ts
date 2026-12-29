/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  setEQForTests as setEQ,
  setReverbParamForTests as setReverbParam,
  setSettingsSyncEnabled,
} from '../../audio/effects.ts';
import {
  createDefaultRoomEffectsState,
  type ProRoomSettingsSyncSnapshot,
} from '../../core/room-effects.ts';
import { bus } from '../../core/events.ts';
import { log } from '../../core/log.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import type { QueueItemId } from '../../types/index.ts';
import { ProRoomApiClient, ProRoomApiError, type ProRoomSignalingAccess } from '../api.ts';
import {
  capabilitiesForProRoomRole,
  PRO_ROOM_MAX_ASSET_BYTES,
  PRO_ROOM_QUOTA_BYTES,
  type ProRoomPermissionSet,
  type ProRoomSnapshot,
} from '../contracts.ts';
import { getRoomContext, setRoomContext } from '../../rooms/authority.ts';
import { requestProRoomLeave } from '../lifecycle-hook.ts';
import { joinProRoom } from '../runtime.ts';
import { idleProSystemAudio } from './__helpers__/pro-heartbeat.ts';
import { withoutInvalidationSpread } from './__helpers__/pro-invalidation-spread.ts';
import { proSnapshot } from './__helpers__/pro-snapshot.ts';

const ROOM = '000001';
const ITEM = '56000000-0000-4000-8000-000000000001' as QueueItemId;
const nativeCreateSession = ProRoomApiClient.prototype.createSession;
const nativeGetSettings = ProRoomApiClient.prototype.getSettingsSync;
const nativePutSettings = ProRoomApiClient.prototype.updateSettingsSync;
const nativeHeartbeat = ProRoomApiClient.prototype.heartbeat;
function snapshot(revision = 1, canMutateQueue = true): ProRoomSnapshot {
  const permissions: ProRoomPermissionSet = {
    'media.add': canMutateQueue,
    'playback.control': true,
    'members.kick': false,
    'chat.notice': false,
  };
  const capabilities = [...capabilitiesForProRoomRole('controller', permissions)];
  const member = {
    memberId: 'member_0000000002',
    memberDisplayNumber: 1,
    isAuthenticated: true,
    displayName: 'Controller',
    role: 'controller' as const,
  };
  return proSnapshot({
    roomCode: ROOM,
    status: 'active',
    runtime: 'awake',
    revision,
    playlistRevision: 1,
    effectsRevision: 0,
    queueModeRevision: 0,
    playlist: [
      { queueItemId: ITEM, name: 'Track', source: { kind: 'youtube', videoId: 'dQw4w9WgXcQ' } },
    ],
    currentQueueItemId: null,
    playback: {
      coordinatorEpoch: 1,
      revision: 0,
      state: 'idle',
      queueItemId: null,
      positionSeconds: 0,
      youtubeVideoId: null,
      youtubeSubIndex: null,
      updatedAtMs: 1,
    },
    presence: {
      coordinatorEpoch: 1,
      revision,
      participants: [
        {
          ...member,
          participantId: 'participant_00002',
          capabilities,
          devicePlatform: 'other',
          joinedAtMs: 1,
        },
      ],
    },
    quota: {
      limitBytes: PRO_ROOM_QUOTA_BYTES,
      perAssetLimitBytes: PRO_ROOM_MAX_ASSET_BYTES,
      usedBytes: 0,
      reservedBytes: 0,
    },
    viewer: {
      ...member,
      participantId: 'participant_00002',
      presenceIncarnationId: 'presence_0000000002',
      capabilities,
    },
    administrators: [
      {
        memberId: 'member_0000000001',
        memberDisplayNumber: 0,
        isAuthenticated: true,
        displayName: 'Owner',
        role: 'owner',
        onlineDeviceCount: 0,
        permissions: {
          'media.add': true,
          'playback.control': true,
          'members.kick': true,
          'chat.notice': true,
        },
        inheritedPermissions: ['media.add', 'playback.control', 'members.kick', 'chat.notice'],
      },
      { ...member, permissions, inheritedPermissions: [], onlineDeviceCount: 1 },
    ],
  });
}

type SocketEvent = { data?: unknown; reason: string };
class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.CONNECTING;
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Set<(event: SocketEvent) => void>>();
  constructor(
    readonly url: string,
    readonly protocols: string | string[],
  ) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.dispatch('open'));
  }
  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }
  removeEventListener(type: string, listener: (event: SocketEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    if (this.readyState !== FakeWebSocket.CLOSED) this.dispatch('close');
  }
  dispatch(type: string, data?: unknown): void {
    if (type === 'open') this.readyState = FakeWebSocket.OPEN;
    if (type === 'close') this.readyState = FakeWebSocket.CLOSED;
    for (const listener of this.listeners.get(type) ?? []) listener({ data, reason: '' });
  }
}

describe('PRO settings field intent across authority and HTTP responses', () => {
  let canonical: ProRoomSnapshot;
  let settings: ProRoomSettingsSyncSnapshot;
  type SettingsPut = Omit<Parameters<ProRoomApiClient['updateSettingsSync']>[0], 'code'>;
  let puts: SettingsPut[];
  let body: ReadableStreamDefaultController<Uint8Array>;
  let response: Response | undefined;
  let cancelled: boolean;
  let holdPut: boolean;
  let firstStatus: number;
  let conflictError: string;
  let sequence: number;
  let holdRead: boolean;
  let readStatus: number;
  let readBody: ReadableStreamDefaultController<Uint8Array> | undefined;
  let readCancelled: boolean;
  let failingPuts: number;
  /** Changed settings that the next heartbeat brings with its snapshot. */
  let arriving: Record<string, unknown>;
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(0);
  };
  beforeEach(async () => {
    localStorage.removeItem('musixquare-settings-sync');
    resetState();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
    (
      window as Window & { __MUSIXQUARE_TRANSPORT__?: Record<string, unknown> }
    ).__MUSIXQUARE_TRANSPORT__ = {
      provider: 'cloudflare',
      signalingUrl: 'wss://signal.example.test/api/rooms',
    };
    canonical = snapshot();
    settings = {
      schemaVersion: 1,
      view: 'settings-sync',
      roomCode: ROOM,
      revision: 0,
      updatedAtMs: 1,
      masterVolume: 1,
      effects: createDefaultRoomEffectsState(),
    };
    puts = [];
    cancelled = false;
    holdPut = true;
    firstStatus = 403;
    conflictError = 'SETTINGS_SYNC_REVISION_CONFLICT';
    sequence = 0;
    holdRead = false;
    readStatus = 200;
    readBody = undefined;
    readCancelled = false;
    failingPuts = 0;
    arriving = {};
    const client = new ProRoomApiClient({
      fetch: async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/sessions'))
          return Response.json({
            snapshot: canonical,
            session: { expiresAtMs: Date.now() + 60000 },
          });
        if (path.endsWith('/presence/heartbeat')) {
          return Response.json({
            snapshot: canonical,
            systemAudio: idleProSystemAudio(),
            ...arriving,
          });
        }
        expect(path.endsWith('/settings-sync')).toBe(true);
        if (init?.method === 'GET') {
          const payload = readStatus === 200 ? settings : { error: 'CAPABILITY_REQUIRED' };
          if (holdRead) {
            holdRead = false;
            return new Response(
              new ReadableStream<Uint8Array>({
                start(c) {
                  readBody = c;
                  c.enqueue(new TextEncoder().encode(JSON.stringify(payload).slice(0, -1)));
                },
                cancel() {
                  readCancelled = true;
                },
              }),
              { status: readStatus, headers: { 'content-type': 'application/json' } },
            );
          }
          return Response.json(payload, { status: readStatus });
        }
        const request = JSON.parse(String(init?.body)) as SettingsPut;
        puts.push(request);
        if (failingPuts > 0) {
          failingPuts -= 1;
          return Response.json({ error: 'TEMPORARILY_UNAVAILABLE' }, { status: 503 });
        }
        if (holdPut) {
          holdPut = false;
          const payload =
            firstStatus === 200
              ? {
                  ...settings,
                  revision: 1,
                  masterVolume: request.masterVolume,
                  effects: request.effects,
                }
              : {
                  error:
                    firstStatus === 403
                      ? 'CAPABILITY_REQUIRED'
                      : firstStatus === 409
                        ? conflictError
                        : 'TEMPORARILY_UNAVAILABLE',
                };
          if (!('error' in payload)) {
            settings = payload;
            canonical = { ...canonical, revision: canonical.revision + 1, effectsRevision: 1 };
          }
          response = new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                body = c;
                c.enqueue(new TextEncoder().encode(JSON.stringify(payload).slice(0, -1)));
              },
              cancel() {
                cancelled = true;
              },
            }),
            { status: firstStatus, headers: { 'content-type': 'application/json' } },
          );
          return response;
        }
        expect(canonical.viewer?.capabilities).toContain('effects.control');
        if (request.baseRevision !== settings.revision)
          return Response.json({ error: 'SETTINGS_SYNC_REVISION_CONFLICT' }, { status: 409 });
        settings = {
          ...settings,
          revision: settings.revision + 1,
          masterVolume: request.masterVolume,
          effects: request.effects,
        };
        canonical = {
          ...canonical,
          revision: canonical.revision + 1,
          effectsRevision: settings.revision,
        };
        return Response.json(settings);
      },
    });
    vi.spyOn(ProRoomApiClient.prototype, 'createSession').mockImplementation((i, s) =>
      nativeCreateSession.call(client, i, s),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'heartbeat').mockImplementation((c, s, k) =>
      nativeHeartbeat.call(client, c, s, k),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'getSettingsSync').mockImplementation((c, s) =>
      nativeGetSettings.call(client, c, s),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'updateSettingsSync').mockImplementation((i, s) =>
      nativePutSettings.call(client, i, s),
    );
    vi.spyOn(ProRoomApiClient.prototype, 'createSignalingTicket').mockImplementation(async () => ({
      ticket: `${'a'.repeat(32)}.${'B'.repeat(43)}` as ProRoomSignalingAccess['ticket'],
      expiresAtMs: Date.now() + 60000,
      role: 'member',
      coordinatorEpoch: 1,
      presenceIncarnationId: canonical.viewer!.presenceIncarnationId,
      ticketSequence: ++sequence,
      pendingPlaybackTransition: null,
    }));
    vi.spyOn(ProRoomApiClient.prototype, 'getQueueMode').mockResolvedValue({
      schemaVersion: 1,
      view: 'queue-mode',
      roomCode: ROOM,
      revision: 0,
      playlistRevision: 1,
      updatedAtMs: 1,
      repeatMode: 0,
      shuffleEnabled: false,
      shuffleOrder: [],
    });
    vi.spyOn(ProRoomApiClient.prototype, 'getSystemAudioState').mockResolvedValue({
      generation: 0,
      status: 'idle',
      ownerParticipantId: null,
      claimExpiresAt: null,
      liveExpiresAt: null,
      publication: null,
    });
    vi.spyOn(ProRoomApiClient.prototype, 'closePresenceOnUnload').mockResolvedValue(undefined);
    vi.spyOn(ProRoomApiClient.prototype, 'closeSessionFenced').mockResolvedValue(undefined);
    await joinProRoom({ code: ROOM, pin: '12345678' });
    await vi.waitFor(() => expect(ProRoomApiClient.prototype.getSettingsSync).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    setState('setup.sessionStarted', true);
    vi.useFakeTimers();
  });
  afterEach(async () => {
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    await settle();
    clearAllManagedTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as Window & { __MUSIXQUARE_TRANSPORT__?: Record<string, unknown> })
      .__MUSIXQUARE_TRANSPORT__;
    resetState();
  });
  function frame(event: unknown) {
    // The RO-29 invalidation spread is drawn at 0 while the frame is handled.
    withoutInvalidationSpread(() =>
      FakeWebSocket.instances.at(-1)!.dispatch(
        'message',
        JSON.stringify({
          type: 'pro-server-event',
          version: 1,
          roomCode: ROOM,
          coordinatorEpoch: 1,
          event,
        }),
      ),
    );
  }
  async function authority(allow: boolean) {
    const revision = canonical.revision + 1;
    const role = allow ? 'controller' : 'member';
    const capabilities = allow
      ? [...snapshot().viewer!.capabilities]
      : [...capabilitiesForProRoomRole(role)];
    canonical = {
      ...canonical,
      revision,
      viewer: { ...canonical.viewer!, role, capabilities },
      presence: {
        ...canonical.presence,
        revision,
        participants: canonical.presence.participants.map((p) => ({ ...p, role, capabilities })),
      },
      administrators: allow ? snapshot().administrators : snapshot().administrators!.slice(0, 1),
    };
    frame({ type: 'pro-presence-snapshot', presenceRevision: revision });
    await vi.waitFor(() =>
      expect(getState('room.context').capabilities.includes('effects.control')).toBe(allow),
    );
  }
  function finish() {
    if (!cancelled) {
      body.enqueue(new TextEncoder().encode('}'));
      body.close();
    }
  }
  async function editVolume() {
    setState('audio.masterVolume', 0.4);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(1);
    expect(response?.body?.locked).toBe(true);
  }

  describe('settings that come with the heartbeat', () => {
    /** Another device saved a volume and the repeat mode. */
    async function anotherDeviceSaves(masterVolume: number) {
      settings = { ...settings, revision: settings.revision + 1, masterVolume };
      canonical = {
        ...canonical,
        revision: canonical.revision + 1,
        effectsRevision: settings.revision,
        queueModeRevision: canonical.queueModeRevision + 1,
      };
      arriving = {
        settingsSync: settings,
        queueMode: {
          schemaVersion: 1,
          view: 'queue-mode',
          roomCode: ROOM,
          revision: canonical.queueModeRevision,
          playlistRevision: canonical.playlistRevision,
          updatedAtMs: 1,
          repeatMode: 1,
          shuffleEnabled: false,
          shuffleOrder: [],
        },
      };
      frame({ type: 'pro-room-invalidated', roomRevision: canonical.revision });
      await settle();
      await settle();
    }
    const reads = () => [
      vi.mocked(ProRoomApiClient.prototype.getSettingsSync).mock.calls.length,
      vi.mocked(ProRoomApiClient.prototype.getQueueMode).mock.calls.length,
    ];

    it('are applied without asking the room again', async () => {
      const before = reads();
      await anotherDeviceSaves(0.7);
      expect(getState('audio.masterVolume')).toBe(0.7);
      expect(getState('playlist.repeatMode')).toBe(1);
      expect(reads()).toEqual(before);
    });

    it('leave a change of this device that is not saved yet alone, and it is saved next', async () => {
      holdPut = false;
      setState('audio.reverbMix', 0.31);
      await anotherDeviceSaves(0.7);
      expect(getState('audio.masterVolume')).toBe(0.7);
      expect(getState('audio.reverbMix')).toBe(0.31);
      await vi.advanceTimersByTimeAsync(400);
      expect(puts).toHaveLength(1);
      expect(settings.masterVolume).toBe(0.7);
      expect(settings.effects.reverb.mixPercent).toBe(31);
    });

    it('do not undo a change of this device that the room saved after them', async () => {
      holdPut = false;
      setState('audio.masterVolume', 0.4);
      await vi.advanceTimersByTimeAsync(400);
      expect(settings.masterVolume).toBe(0.4);
      arriving = { settingsSync: { ...settings, masterVolume: 0.9 } };
      canonical = { ...canonical, revision: canonical.revision + 1 };
      frame({ type: 'pro-room-invalidated', roomRevision: canonical.revision });
      await settle();
      expect(getState('audio.masterVolume')).toBe(0.4);
    });
  });

  it.each([403, 409, 503])(
    'retired denied volume must not publish via fresh reverb after revoke/regrant (%i)',
    async (status) => {
      firstStatus = status;
      await editVolume();
      await authority(false);
      await authority(true);
      finish();
      await vi.advanceTimersByTimeAsync(1300);
      expect(puts).toHaveLength(1);
      expect(settings.masterVolume).toBe(1);
      setState('audio.reverbMix', 0.31);
      await vi.advanceTimersByTimeAsync(400);
      expect(puts).toHaveLength(2);
      expect(settings.effects.reverb.mixPercent).toBe(31);
      expect(settings.masterVolume).toBe(1);
    },
  );
  it('healthy pending volume remains part of a fresh reverb edit without revocation', async () => {
    firstStatus = 200;
    await editVolume();
    setState('audio.reverbMix', 0.31);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(settings.masterVolume).toBe(0.4);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });
  it('revoked controller cannot publish a fresh local state change while still revoked', async () => {
    await editVolume();
    await authority(false);
    finish();
    await vi.advanceTimersByTimeAsync(1300);
    setState('audio.reverbMix', 0.31);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(1);
    expect(settings.masterVolume).toBe(1);
    expect(settings.effects.reverb.mixPercent).toBe(0);
  });
  it('saves every shared setting once when it alone changes', async () => {
    holdPut = false;
    const expected = structuredClone(settings);
    const { effects } = expected;
    const { reverb } = effects;
    const edits: [() => void, () => void][] = [
      [() => setState('audio.masterVolume', 0.4), () => (expected.masterVolume = 0.4)],
      [() => setState('audio.reverbMix', 0.31), () => (reverb.mixPercent = 31)],
      [() => setState('audio.reverbDecay', 7), () => (reverb.decaySeconds = 7)],
      [() => setState('audio.reverbPreDelay', 0.05), () => (reverb.preDelaySeconds = 0.05)],
      [() => setState('audio.reverbLowCut', 12), () => (reverb.lowCutPercent = 12)],
      [() => setState('audio.reverbHighCut', 23), () => (reverb.highCutPercent = 23)],
      [
        () => setState('audio.eqValues', [1, 0, -2, 0, 3]),
        () => (effects.equalizer.bandsDb = [1, 0, -2, 0, 3]),
      ],
      [
        () => setState('audio.stereoWidth', 1.4),
        () => (effects.virtualSurround.widthPercent = 140),
      ],
      [() => setState('audio.virtualBass', 0.6), () => (effects.virtualBass.strengthPercent = 60)],
      [() => setState('audio.exciter', true), () => (effects.virtualTreble.enabled = true)],
    ];
    for (const [index, [edit, record]] of edits.entries()) {
      edit();
      record();
      await vi.advanceTimersByTimeAsync(400);
      expect(puts).toHaveLength(index + 1);
      expect(puts[index]).toMatchObject({
        baseRevision: index,
        masterVolume: expected.masterVolume,
        effects,
      });
      expect(settings.revision).toBe(index + 1);
    }
  });
  it('saves nothing that changes while this device keeps its own settings', async () => {
    holdPut = false;
    setSettingsSyncEnabled(false);
    setState('audio.reverbMix', 0.31);
    setState('audio.exciter', true);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(0);
  });
  it.each(['waits for its debounce', 'is on its way'])(
    'puts the volume of the room back when the right ends while the change %s',
    async (moment) => {
      if (moment === 'is on its way') await editVolume();
      else setState('audio.masterVolume', 0.4);
      setReverbParam('mix', 31);
      await authority(false);
      expect(getState('audio.masterVolume')).toBe(1);
      expect(getState('audio.reverbMix')).toBe(0);
      if (moment === 'is on its way') finish();
      await vi.advanceTimersByTimeAsync(1300);
      expect(getState('audio.masterVolume')).toBe(1);
      expect(settings.masterVolume).toBe(1);
    },
  );
  it('leaves a device that does not follow the room alone when the right ends', async () => {
    setState('audio.masterVolume', 0.4);
    setSettingsSyncEnabled(false);
    await authority(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(getState('audio.masterVolume')).toBe(0.4);
    expect(puts).toHaveLength(0);
  });

  describe('a change that the server refuses for good', () => {
    let toasts: string[];
    let unsubscribe: () => void;
    beforeEach(() => {
      toasts = [];
      unsubscribe = bus.on('ui:show-toast', (message) => toasts.push(message));
    });
    afterEach(() => unsubscribe());
    const refusalLogged = () =>
      expect(log.warn).toHaveBeenCalledWith(
        '[PRO] Room effects checkpoint failed',
        expect.any(ProRoomApiError),
      );

    it('says that a full room took no change, and puts the volume of the room back', async () => {
      vi.spyOn(log, 'warn');
      firstStatus = 409;
      conflictError = 'ROOM_STATE_CAPACITY_EXCEEDED';
      await editVolume();
      finish();
      await vi.advanceTimersByTimeAsync(1300);
      expect(getState('audio.masterVolume')).toBe(1);
      expect(toasts).toEqual([t('pro.room_state_limit')]);
      expect(puts).toHaveLength(1);
      refusalLogged();
    });
    it('puts the volume back when the read after a conflict is refused', async () => {
      vi.spyOn(log, 'warn');
      firstStatus = 409;
      await editVolume();
      readStatus = 403;
      finish();
      await vi.advanceTimersByTimeAsync(1300);
      expect(getState('audio.masterVolume')).toBe(1);
      refusalLogged();
    });
    it('leaves the notice and the sound to a newer change', async () => {
      vi.spyOn(log, 'warn');
      firstStatus = 409;
      conflictError = 'ROOM_STATE_CAPACITY_EXCEEDED';
      await editVolume();
      setReverbParam('mix', 31);
      finish();
      await settle();
      expect(getState('audio.reverbMix')).toBe(0.31);
      expect(toasts).toEqual([]);
      refusalLogged();
      await vi.advanceTimersByTimeAsync(400);
      expect(settings.effects.reverb.mixPercent).toBe(31);
      expect(getState('audio.masterVolume')).toBe(1);
    });
    it('keeps the sound of a device that stopped following the room meanwhile', async () => {
      await editVolume();
      setSettingsSyncEnabled(false);
      finish();
      await vi.advanceTimersByTimeAsync(1300);
      expect(getState('audio.masterVolume')).toBe(0.4);
      expect(toasts).toEqual([]);
    });
  });

  describe('while the account is being confirmed', () => {
    const confirmed = () => getRoomContext();
    const pending = () => setRoomContext({ ...confirmed(), capabilities: [] }, 'pending');

    it('keeps a change that is not saved yet, and saves it once the account is confirmed', async () => {
      holdPut = false;
      const context = confirmed();
      setState('audio.masterVolume', 0.4);
      pending();
      await vi.advanceTimersByTimeAsync(1300);
      expect(getState('audio.masterVolume')).toBe(0.4);
      expect(puts).toHaveLength(0);
      setRoomContext(context);
      await vi.advanceTimersByTimeAsync(400);
      expect(settings.masterVolume).toBe(0.4);
      expect(puts).toHaveLength(1);
    });
    it('keeps a change whose request is refused meanwhile', async () => {
      const context = confirmed();
      await editVolume();
      pending();
      finish();
      await settle();
      expect(getState('audio.masterVolume')).toBe(0.4);
      setRoomContext(context);
      await vi.advanceTimersByTimeAsync(400);
      expect(settings.masterVolume).toBe(0.4);
    });
    it('follows the room when the account turns out to have no right', async () => {
      const context = confirmed();
      setState('audio.masterVolume', 0.4);
      pending();
      setRoomContext({ ...context, capabilities: [] });
      expect(getState('audio.masterVolume')).toBe(1);
      await vi.advanceTimersByTimeAsync(400);
      expect(puts).toHaveLength(0);
    });
  });
  it('explicit settings OFF-to-ON intentionally publishes the retained full local state', async () => {
    await editVolume();
    await authority(false);
    await authority(true);
    finish();
    await vi.advanceTimersByTimeAsync(1300);
    setSettingsSyncEnabled(false);
    setState('audio.masterVolume', 0.4);
    setState('audio.reverbMix', 0.31);
    setSettingsSyncEnabled(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(settings.masterVolume).toBe(0.4);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });

  function remoteSettings(volume = 0.8): void {
    settings = { ...settings, revision: settings.revision + 1, masterVolume: volume };
    canonical = {
      ...canonical,
      revision: canonical.revision + 1,
      effectsRevision: settings.revision,
    };
  }
  function finishRead(): void {
    if (readBody && !readCancelled) {
      readBody.enqueue(new TextEncoder().encode('}'));
      readBody.close();
    }
  }
  function invalidateSettings(): void {
    frame({
      type: 'pro-room-invalidated',
      roomRevision: canonical.revision,
      effectsRevision: settings.revision,
    });
  }

  it.each([403, 409, 503])(
    'preserves a newer owner volume under fresh reverb after revocation while HTTP %i waits',
    async (status) => {
      firstStatus = status;
      await editVolume();
      await authority(false);
      remoteSettings();
      await authority(true);
      setReverbParam('mix', 31);
      finish();
      await vi.advanceTimersByTimeAsync(400);
      expect(puts).toHaveLength(2);
      expect(puts[1]).toMatchObject({
        baseRevision: 1,
        masterVolume: 0.8,
        effects: { reverb: { mixPercent: 31 } },
      });
      expect(getState('audio.masterVolume')).toBe(0.8);
    },
  );

  it('preserves only new intent when authority changes during the conflict reconciliation GET', async () => {
    firstStatus = 409;
    await editVolume();
    remoteSettings();
    holdRead = true;
    finish();
    await vi.waitFor(() => expect(readBody).toBeDefined());
    await authority(false);
    await authority(true);
    setReverbParam('mix', 31);
    finishRead();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(0.8);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });

  it('adopts remote canonical settings without retrying when no post-regrant gesture exists', async () => {
    await editVolume();
    await authority(false);
    remoteSettings();
    await authority(true);
    finish();
    await vi.advanceTimersByTimeAsync(1400);
    expect(puts).toHaveLength(1);
    expect(settings.masterVolume).toBe(0.8);
    expect(getState('audio.masterVolume')).toBe(0.8);
  });

  it('keeps a fresh volume gesture even when it returns to the retired value', async () => {
    await editVolume();
    await authority(false);
    remoteSettings();
    await authority(true);
    setState('audio.masterVolume', 0.6);
    setState('audio.masterVolume', 0.4);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(0.4);
  });

  it('does not republish a retired volume after a new gesture without an intervening canonical GET', async () => {
    await editVolume();
    await authority(false);
    await authority(true);
    finish();
    await vi.advanceTimersByTimeAsync(1400);
    setEQ(2, 4);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(1);
    expect(settings.effects.equalizer.bandsDb[2]).toBe(4);
  });

  it('retains a fresh reverb gesture when an older terminal denial retires only its volume field', async () => {
    await editVolume();
    setReverbParam('mix', 31);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(1);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });

  it('retires only the earlier volume when its pre-PUT canonical read is denied after a newer reverb gesture', async () => {
    holdPut = false;
    remoteSettings();
    readStatus = 403;
    invalidateSettings();
    await settle();
    expect(ProRoomApiClient.prototype.getSettingsSync).toHaveBeenCalledTimes(2);
    holdRead = true;
    setState('audio.masterVolume', 0.4);
    await vi.advanceTimersByTimeAsync(400);
    expect(readBody).toBeDefined();
    expect(puts).toHaveLength(0);
    setReverbParam('mix', 31);
    readStatus = 200;
    finishRead();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(1);
    expect(settings.masterVolume).toBe(0.8);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });

  it('keeps a current volume intent through a genuine conflict when authority never changes', async () => {
    firstStatus = 409;
    await editVolume();
    remoteSettings();
    settings.effects.reverb.mixPercent = 42;
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(0.4);
    expect(settings.effects.reverb.mixPercent).toBe(42);
  });

  it('keeps unrelated EQ bands independent across cancellation and a remote settings update', async () => {
    setEQ(0, 3);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(1);
    await authority(false);
    remoteSettings();
    settings.effects.equalizer.bandsDb[0] = -4;
    await authority(true);
    setEQ(1, 5);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(0.8);
    expect(settings.effects.equalizer.bandsDb).toEqual([-4, 5, 0, 0, 0]);
  });

  it('keeps different reverb fields independent after revocation', async () => {
    setReverbParam('mix', 30);
    await vi.advanceTimersByTimeAsync(400);
    await authority(false);
    remoteSettings();
    settings.effects.reverb.mixPercent = 50;
    await authority(true);
    setReverbParam('decay', 8);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.effects.reverb).toMatchObject({ mixPercent: 50, decaySeconds: 8 });
  });

  it('retires a debounced volume before its first request without erasing a later reverb gesture', async () => {
    holdPut = false;
    setState('audio.masterVolume', 0.4);
    await authority(false);
    remoteSettings();
    await authority(true);
    setReverbParam('mix', 31);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(1);
    expect(settings.masterVolume).toBe(0.8);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });

  it('does not treat canonical application as another local field gesture', async () => {
    holdPut = false;
    remoteSettings();
    settings.effects.reverb.mixPercent = 50;
    invalidateSettings();
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.8));
    remoteSettings(0.7);
    settings.effects.reverb.mixPercent = 60;
    invalidateSettings();
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.7));
    expect(puts).toHaveLength(0);
    setEQ(3, 4);
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(1);
    expect(settings.masterVolume).toBe(0.7);
    expect(settings.effects.reverb.mixPercent).toBe(60);
  });

  it('preserves explicit full-state takeover over an unseen remote revision', async () => {
    await editVolume();
    await authority(false);
    remoteSettings();
    await authority(true);
    setSettingsSyncEnabled(false);
    setState('audio.masterVolume', 0.4);
    setReverbParam('mix', 31);
    setSettingsSyncEnabled(true);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(0.4);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });

  it('backs a failing save off to a minute and retries it when shown or reconnected', async () => {
    holdPut = false;
    failingPuts = Number.POSITIVE_INFINITY;
    setState('audio.masterVolume', 0.4);
    // The edit's 350 ms debounce sends the first save.
    await vi.advanceTimersByTimeAsync(350);
    expect(puts).toHaveLength(1);
    // No attempt cap: a capped retry would strand this room-effects edit.
    for (const delay of [1_000, 3_000, 10_000, 30_000, 60_000, 60_000]) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      const before = puts.length;
      await vi.advanceTimersByTimeAsync(1);
      expect(puts).toHaveLength(before + 1);
    }

    let visibility: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    try {
      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(400);
      expect(puts).toHaveLength(8);
    } finally {
      delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState;
    }

    // A reconnected control channel retries the waiting save as well.
    failingPuts = 0;
    FakeWebSocket.instances.at(-1)!.dispatch('close');
    await vi.waitFor(() => expect(FakeWebSocket.instances.at(-1)!.readyState).toBe(1));
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(9);
    expect(settings.masterVolume).toBe(0.4);
  });

  it('isolates an old denied PUT from fresh edits after leaving and rejoining the same room', async () => {
    await editVolume();
    requestProRoomLeave();
    await vi.waitFor(() => expect(getState('room.context').kind).toBe('standard'));
    canonical = snapshot(10);
    canonical.viewer = { ...canonical.viewer!, presenceIncarnationId: 'presence_0000000003' };
    remoteSettings();
    await joinProRoom({ code: ROOM, pin: '12345678' });
    await vi.waitFor(() => expect(getState('audio.masterVolume')).toBe(0.8));
    setState('setup.sessionStarted', true);
    setReverbParam('mix', 31);
    finish();
    await vi.advanceTimersByTimeAsync(400);
    expect(puts).toHaveLength(2);
    expect(settings.masterVolume).toBe(0.8);
    expect(settings.effects.reverb.mixPercent).toBe(31);
  });
});
