/** @vitest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG } from '../../core/constants.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { bus } from '../../core/events.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { t } from '../../i18n/index.ts';
import { HOST_SILENCE_MS } from '../../network/host-presence.ts';
import { handleData, registerHandler, resetInboundRateLimit } from '../../network/protocol.ts';
import type { ConnectedPeer, DataConnection, RoomSettingsSyncState } from '../../types/index.ts';
import { showToast } from '../../ui/toast.ts';
import {
  captureRoomSettingsSyncState,
  commitRoomEffectsPatch,
  initEffectsHandlers,
  publishLocalSettingsAuthorityForTests as publishLocalSettingsAuthority,
  resetSettingsSyncAuthorityForTests,
  setEQPreset,
  setSettingsSyncEnabled,
} from '../effects.ts';

vi.mock('../../ui/toast.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui/toast.ts')>()),
  showToast: vi.fn(),
}));

function connection(peer: string) {
  resetInboundRateLimit(peer);
  const send = vi.fn();
  const conn = { peer, open: true, send } as unknown as DataConnection;
  return { conn, send };
}

function connectedPeer(conn: DataConnection, administrator = false): ConnectedPeer {
  return {
    id: conn.peer,
    label: conn.peer,
    slot: 0,
    conn,
    isOp: administrator,
    roomCapabilities: administrator ? ['effects.control'] : [],
    preloadedQueueItemIds: new Set(),
    status: 'connected',
    isDataTarget: true,
    joinOrder: 0,
    connectionType: 'unknown',
    lastHeartbeat: 0,
  };
}

function configureRoom(host?: DataConnection, administrator = false): void {
  setState('network.appRole', host ? 'guest' : 'host');
  setState('network.myId', host ? 'local-guest' : 'local-host');
  setState('network.hostConn', host ?? null);
  setState('network.isOperator', administrator);
  setState('network.standardRoomCapabilities', administrator ? ['effects.control'] : []);
  setState('room.context', {
    ...getState('room.context'),
    kind: 'standard',
    roomId: '123456',
    role: host ? 'member' : 'coordinator',
    epoch: 3,
  });
  setState('setup.sessionStarted', true);
}

function settings(masterVolume = 1): RoomSettingsSyncState {
  return { ...captureRoomSettingsSyncState(), masterVolume };
}

function snapshot(sequence: number, value = settings(), bootstrap = false) {
  return {
    type: MSG.SETTINGS_SYNC_SNAPSHOT,
    version: 1,
    epoch: 3,
    sequence,
    settings: value,
    ...(bootstrap ? { _bootstrap: true as const } : {}),
  };
}

async function establishFollower(administrator = false) {
  const host = connection('host');
  configureRoom(host.conn, administrator);
  await handleData(snapshot(0, settings(), true), host.conn);
  return host;
}

function expectOneChangeToast(): void {
  expect(showToast).toHaveBeenCalledExactlyOnceWith(t('toast.host_changed_setting'));
}

beforeAll(() => {
  initEffectsHandlers();
});

beforeEach(() => {
  vi.useFakeTimers();
  clearAllManagedTimers();
  localStorage.clear();
  resetState();
  resetSettingsSyncAuthorityForTests();
  vi.mocked(showToast).mockClear();
});

afterEach(() => {
  clearAllManagedTimers();
  vi.useRealTimers();
});

describe('EQ preset synchronization through the inbound protocol budget', () => {
  const warm = [5, 3, 0, -2, -3];
  const bright = [0, -2, 0, 4, 6];

  it('delivers complete presets with bootstrap and concurrent controls', async () => {
    const recipient = connection('recipient');
    configureRoom();
    setState('network.connectedPeers', [connectedPeer(recipient.conn)]);
    bus.emit('effects:resync-peer', recipient.conn);
    const bootstrap = recipient.send.mock.calls.map(([frame]) => frame);
    expect(bootstrap).toEqual([snapshot(0, settings(), true)]);
    recipient.send.mockClear();

    const batches = [warm, bright].map((bands) => {
      expect(setEQPreset(bands)).toBe(true);
      const frames = recipient.send.mock.calls.map(([frame]) => frame);
      recipient.send.mockClear();
      expect(frames).toEqual([expect.objectContaining({ type: MSG.SETTINGS_SYNC_SNAPSHOT })]);
      return frames;
    });

    // Switch to a fresh follower, preserving actual coordinator emission
    // order. Fake time stays fixed: neither bootstrap nor competing control
    // traffic gets a token refill or a rate-limit exemption.
    resetState();
    resetSettingsSyncAuthorityForTests();
    const host = connection('budget-host');
    configureRoom(host.conn);
    const shuffle = vi.fn();
    registerHandler(MSG.SHUFFLE_MODE, shuffle);
    const deliver = async (frames: Record<string, unknown>[]) => {
      for (const frame of frames) await handleData(frame, host.conn);
    };
    await deliver(bootstrap);
    for (const [index, frames] of batches.entries()) {
      for (let control = 0; control < 5; control++) {
        await handleData({ type: MSG.SHUFFLE_MODE, value: control % 2 === 0 }, host.conn);
      }
      await deliver(frames);
      expect(getState('audio.eqValues')).toEqual(index % 2 === 0 ? warm : bright);
    }
    await handleData({ type: MSG.SHUFFLE_MODE, value: false }, host.conn);
    expect(shuffle).toHaveBeenCalledTimes(11);
  });

  it('publishes one complete administrator preset, with no intermediate band states', () => {
    const host = connection('administrator-host');
    configureRoom(host.conn, true);
    const changes = vi.fn();
    bus.on('state:audio.eqValues', changes);

    expect(setEQPreset(warm)).toBe(true);
    expect(changes).toHaveBeenCalledExactlyOnceWith(warm, 'audio.eqValues');
    expect(host.send).toHaveBeenCalledExactlyOnceWith({
      type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT,
      version: 1,
      settings: settings(),
    });
    expect(getState('audio.eqValues')).toEqual(warm);
  });

  it('sends late joins, replacement channels and explicit resyncs one complete snapshot', () => {
    const established = connection('established-atomic');
    configureRoom();
    setState('network.connectedPeers', [connectedPeer(established.conn)]);
    bus.emit('effects:resync-peer', established.conn);
    expect(established.send).toHaveBeenCalledExactlyOnceWith(snapshot(0, settings(), true));
    setEQPreset(warm);
    established.send.mockClear();

    const late = connection('late-atomic');
    setState('network.connectedPeers', [connectedPeer(established.conn), connectedPeer(late.conn)]);
    setEQPreset(bright);
    expect(late.send).toHaveBeenCalledExactlyOnceWith(snapshot(2));
    expect(established.send).toHaveBeenCalledExactlyOnceWith(snapshot(2));

    // Same peer ID, different channel: no old delivery baseline may carry over.
    const replacement = connection('late-atomic');
    setState('network.connectedPeers', [connectedPeer(replacement.conn)]);
    setEQPreset(warm);
    expect(replacement.send).toHaveBeenCalledExactlyOnceWith(snapshot(3));
    replacement.send.mockClear();
    bus.emit('effects:resync-peer', replacement.conn);
    expect(replacement.send).toHaveBeenCalledExactlyOnceWith(snapshot(3, settings(), true));
    replacement.send.mockClear();
    setState('room.context', { ...getState('room.context'), epoch: 4 });
    setEQPreset(bright);
    expect(replacement.send).toHaveBeenCalledExactlyOnceWith({ ...snapshot(1), epoch: 4 });
  });

  it('rejects unauthorized or malformed presets before any partial mutation', () => {
    const host = connection('member-host');
    configureRoom(host.conn);
    const changes = vi.fn();
    bus.on('state:audio.eqValues', changes);

    expect(setEQPreset(warm)).toBe(false);
    setSettingsSyncEnabled(false);
    expect(setEQPreset([1, 2, 3, 4, Number.NaN])).toBe(false);
    expect(setEQPreset([1, 2, 3, 4])).toBe(false);
    expect(changes).not.toHaveBeenCalled();
    expect(getState('audio.eqValues')).toEqual([0, 0, 0, 0, 0]);
    expect(host.send).not.toHaveBeenCalled();

    expect(setEQPreset(warm)).toBe(true);
    expect(getState('audio.eqValues')).toEqual(warm);
    expect(host.send).not.toHaveBeenCalled();
  });

  it('exposes one complete PRO mutation for its checkpoint without standard-room messages', () => {
    const host = connection('pro-transport');
    configureRoom(host.conn);
    setState('room.context', {
      ...getState('room.context'),
      kind: 'pro',
      capabilities: ['effects.control'],
    });
    const changes = vi.fn();
    bus.on('state:audio.eqValues', changes);

    expect(setEQPreset(bright)).toBe(true);
    expect(changes).toHaveBeenCalledExactlyOnceWith(bright, 'audio.eqValues');
    expect(host.send).not.toHaveBeenCalled();
  });
});

describe('Standard room settings change notifications', () => {
  it('notifies a follower after a host volume change actually applies', async () => {
    const host = await establishFollower();
    await handleData(snapshot(1, settings(0.4)), host.conn);

    expect(getState('audio.masterVolume')).toBe(0.4);
    expect(showToast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(301);
    expectOneChangeToast();
  });

  it('notifies for remote effects changes when volume stays the same', async () => {
    const host = await establishFollower();
    const value = settings();
    value.effects.equalizer.bandsDb = [0, -2, 0, 4, 6];
    value.effects.virtualBass.strengthPercent = 60;
    await handleData(snapshot(1, value), host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(captureRoomSettingsSyncState()).toEqual(value);
    expectOneChangeToast();
  });

  it('keeps a host local action quiet and broadcasts a live snapshot to followers', async () => {
    const follower = connection('follower');
    configureRoom();
    setState('network.connectedPeers', [connectedPeer(follower.conn)]);
    setState('audio.masterVolume', 0.4);

    expect(publishLocalSettingsAuthority()).toBe(true);
    const atomic = follower.send.mock.calls
      .map(([frame]) => frame)
      .filter((frame) => frame.type === MSG.SETTINGS_SYNC_SNAPSHOT);
    expect(atomic).toHaveLength(1);
    expect(atomic[0]).toMatchObject({ settings: { masterVolume: 0.4 } });
    expect(atomic[0]._bootstrap).toBeUndefined();
    await vi.advanceTimersByTimeAsync(301);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('notifies the host and separates an administrator echo from other recipients', async () => {
    const actor = connection('administrator');
    const other = connection('other-administrator');
    configureRoom();
    setState('network.connectedPeers', [
      connectedPeer(actor.conn, true),
      connectedPeer(other.conn, true),
    ]);
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [actor.conn.peer, actor.conn],
        [other.conn.peer, other.conn],
      ]),
    );
    await handleData(
      { type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT, version: 1, settings: settings(0.4) },
      actor.conn,
    );
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.4);
    expectOneChangeToast();
    const actorFrames = actor.send.mock.calls.map(([frame]) => frame);
    const otherFrames = other.send.mock.calls.map(([frame]) => frame);
    expect(otherFrames).toEqual([snapshot(1, settings(0.4))]);
    expect(actorFrames).toEqual([snapshot(1, settings(0.4), true)]);
  });

  it('keeps an earlier self echo quiet, and off the newer local edit of the administrator', async () => {
    const host = await establishFollower(true);
    setState('network.hostTakesSettingsEdits', true);
    setState('audio.masterVolume', 0.4);
    expect(publishLocalSettingsAuthority()).toBe(true);
    setState('audio.masterVolume', 0.5);
    expect(publishLocalSettingsAuthority()).toBe(true);
    const [first, second] = host.send.mock.calls.map(([frame]) => frame.editId as number);
    await handleData({ ...snapshot(1, settings(0.4), true), editId: first }, host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.5);
    expect(showToast).not.toHaveBeenCalled();
    await handleData({ ...snapshot(2, settings(0.5), true), editId: second }, host.conn);
    await vi.advanceTimersByTimeAsync(301);
    expect(getState('audio.masterVolume')).toBe(0.5);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('still notifies an administrator about a different administrator change after its own echo', async () => {
    const host = await establishFollower(true);
    setState('audio.masterVolume', 0.4);
    await handleData(snapshot(1, settings(0.4), true), host.conn);
    await handleData(snapshot(2, settings(0.7)), host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.7);
    expectOneChangeToast();
  });

  it.each([true, false])(
    'keeps the first received baseline quiet (_bootstrap=%s)',
    async (bootstrap) => {
      const host = connection('fresh-host');
      configureRoom(host.conn);
      await handleData(snapshot(4, settings(0.4), bootstrap), host.conn);
      await vi.advanceTimersByTimeAsync(301);

      expect(getState('audio.masterVolume')).toBe(0.4);
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  it('keeps no-op, stale, equal-sequence and conflicting snapshots quiet', async () => {
    const host = await establishFollower();
    const unchanged = settings();
    await handleData(snapshot(1, unchanged), host.conn);
    await handleData(snapshot(1, unchanged), host.conn);
    await handleData(snapshot(0, settings(0.3)), host.conn);
    await handleData(snapshot(1, settings(0.2)), host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not repeat a toast for an equal-sequence replay even if local audio diverged', async () => {
    const host = await establishFollower();
    const frame = snapshot(1, settings(0.4));
    await handleData(frame, host.conn);
    await vi.advanceTimersByTimeAsync(301);
    expectOneChangeToast();
    vi.mocked(showToast).mockClear();
    setState('audio.masterVolume', 0.5);
    await handleData(frame, host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.4);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not apply or notify while OFF, and quietly restores the opt-in baseline', async () => {
    const host = await establishFollower();
    setSettingsSyncEnabled(false);
    await handleData(snapshot(1, settings(0.4)), host.conn);
    expect(getState('audio.masterVolume')).toBe(1);
    await vi.advanceTimersByTimeAsync(301);
    expect(showToast).not.toHaveBeenCalled();

    setSettingsSyncEnabled(true);
    await handleData(snapshot(1, settings(0.4), true), host.conn);
    await vi.advanceTimersByTimeAsync(301);
    expect(getState('audio.masterVolume')).toBe(0.4);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('keeps an OFF coordinator quiet while it forwards an administrator change', async () => {
    const actor = connection('administrator');
    configureRoom();
    setState('network.connectedPeers', [connectedPeer(actor.conn, true)]);
    setState('network.activeHostConnByPeerId', new Map([[actor.conn.peer, actor.conn]]));
    setSettingsSyncEnabled(false);
    await handleData(
      { type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT, version: 1, settings: settings(0.4) },
      actor.conn,
    );
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(1);
    expect(actor.send).toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('debounces a burst of actual remote changes into one notification', async () => {
    const host = await establishFollower();
    await handleData(snapshot(1, settings(0.4)), host.conn);
    await vi.advanceTimersByTimeAsync(200);
    await handleData(snapshot(2, settings(0.5)), host.conn);
    await vi.advanceTimersByTimeAsync(200);
    expect(showToast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(101);
    expectOneChangeToast();
  });

  it('cancels a pending notification across OFF then ON', async () => {
    const host = await establishFollower();
    await handleData(snapshot(1, settings(0.4)), host.conn);
    await vi.advanceTimersByTimeAsync(100);
    setSettingsSyncEnabled(false);
    setSettingsSyncEnabled(true);
    await handleData(snapshot(1, settings(0.4), true), host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(showToast).not.toHaveBeenCalled();
  });

  it('cancels a pending notification when leaving and rejoining the same room', async () => {
    const host = await establishFollower();
    await handleData(snapshot(1, settings(0.4)), host.conn);
    await vi.advanceTimersByTimeAsync(100);
    setState('setup.sessionStarted', false);
    setState('setup.sessionStarted', true);
    await handleData(snapshot(0, settings(0.6), true), host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.6);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('cancels a pending notification across a host connection replacement', async () => {
    const host = await establishFollower();
    await handleData(snapshot(1, settings(0.4)), host.conn);
    await vi.advanceTimersByTimeAsync(100);
    setState('network.hostConn', null);
    const replacement = connection('host');
    setState('network.hostConn', replacement.conn);
    await handleData(snapshot(2, settings(0.6), true), replacement.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.6);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('cancels a pending notification when the room changes without an intermediate teardown', async () => {
    const host = await establishFollower();
    await handleData(snapshot(1, settings(0.4)), host.conn);
    await vi.advanceTimersByTimeAsync(100);
    setState('room.context', { ...getState('room.context'), roomId: '654321' });
    await handleData(snapshot(0, settings(0.6), true), host.conn);
    await vi.advanceTimersByTimeAsync(301);

    expect(getState('audio.masterVolume')).toBe(0.6);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('settings that several people change in a Standard room at once', () => {
  const warm: RoomSettingsSyncState['effects']['equalizer']['bandsDb'] = [5, 3, 0, -2, -3];
  const eqFields = [0, 1, 2, 3, 4].map((band) => `equalizer.${band}`);

  function withWarm(value: RoomSettingsSyncState): RoomSettingsSyncState {
    return { ...value, effects: { ...value.effects, equalizer: { bandsDb: warm } } };
  }

  async function establishAdministrator() {
    const host = await establishFollower(true);
    setState('network.hostTakesSettingsEdits', true);
    const edits = () => host.send.mock.calls.map(([frame]) => frame);
    const change = (masterVolume: number) => {
      setState('audio.masterVolume', masterVolume);
      expect(publishLocalSettingsAuthority()).toBe(true);
    };
    return { host, edits, change };
  }

  function establishHost() {
    const administrator = connection('administrator');
    const guest = connection('guest');
    configureRoom();
    setState('network.connectedPeers', [
      connectedPeer(administrator.conn, true),
      connectedPeer(guest.conn),
    ]);
    setState(
      'network.activeHostConnByPeerId',
      new Map([
        [administrator.conn.peer, administrator.conn],
        [guest.conn.peer, guest.conn],
      ]),
    );
    return { administrator, guest };
  }

  it('sends only what the administrator changed, each change with its own id', async () => {
    const { edits, change } = await establishAdministrator();
    change(0.9);
    expect(setEQPreset(warm)).toBe(true);
    const [volume, equalizer] = edits();
    expect(volume).toMatchObject({ fields: ['masterVolume'], settings: { masterVolume: 0.9 } });
    expect(equalizer.fields).toEqual(eqFields);
    expect(equalizer.editId).toBeGreaterThan(volume.editId);
  });

  it('takes a change of another setting while an own change is unanswered', async () => {
    const { host, edits, change } = await establishAdministrator();
    change(0.9);
    change(0.8);
    // Both reached the host before the own changes: its volume is an old one.
    await handleData(snapshot(1, withWarm(settings(0.3))), host.conn);
    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(0.8)));

    await handleData(
      { ...snapshot(2, withWarm(settings(0.9)), true), editId: edits()[0].editId },
      host.conn,
    );
    expect(getState('audio.masterVolume')).toBe(0.8);
    await handleData(
      { ...snapshot(3, withWarm(settings(0.8)), true), editId: edits()[1].editId },
      host.conn,
    );
    await handleData(snapshot(4, withWarm(settings(0.2))), host.conn);
    expect(getState('audio.masterVolume')).toBe(0.2);
  });

  it('keeps a value that still moves and sends it when it is let go', async () => {
    const { host, edits } = await establishAdministrator();
    setState('audio.masterVolume', 0.28);
    await handleData(snapshot(1, withWarm(settings(1))), host.conn);
    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(0.28)));
    await handleData(snapshot(2, withWarm(settings(1))), host.conn);
    expect(getState('audio.masterVolume')).toBe(0.28);

    expect(publishLocalSettingsAuthority()).toBe(true);
    expect(edits()[0]).toMatchObject({
      fields: ['masterVolume'],
      settings: withWarm(settings(0.28)),
    });
  });

  it('follows the room after a new connection, also in a value that was never sent', async () => {
    await establishAdministrator();
    setState('audio.masterVolume', 0.4);

    const next = connection('host');
    setState('network.hostConn', next.conn);
    await handleData(snapshot(1, withWarm(settings(1)), true), next.conn);
    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(1)));
  });

  it('returns to the settings of the room when the host never answers a change', async () => {
    const { host, change } = await establishAdministrator();
    change(0.4);
    await handleData(snapshot(1, withWarm(settings(1))), host.conn);
    await vi.advanceTimersByTimeAsync(HOST_SILENCE_MS);
    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(1)));
  });

  it('follows the room at once after the permission was taken away or sync turned off and on', async () => {
    const { host, edits, change } = await establishAdministrator();
    change(0.4);
    setSettingsSyncEnabled(false);
    setState('audio.masterVolume', 0.1);
    setSettingsSyncEnabled(true);
    // The opt-in takes over every setting, not only those that differ.
    expect(edits()[1].fields).toHaveLength(14);

    setState('network.isOperator', false);
    setState('network.standardRoomCapabilities', []);
    bus.emit('settings-sync:authority-revoked');
    await handleData(snapshot(1, withWarm(settings(1)), true), host.conn);
    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(1)));
  });

  it('sends the whole state without an id to a host that does not take single changes', async () => {
    const { edits, change } = await establishAdministrator();
    setState('network.hostTakesSettingsEdits', false);
    change(0.4);
    expect(edits()).toEqual([
      { type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT, version: 1, settings: settings(0.4) },
    ]);
  });

  it('keeps both when the host and an administrator change different settings together', async () => {
    const { administrator, guest } = establishHost();
    expect(setEQPreset(warm)).toBe(true);
    guest.send.mockClear();
    administrator.send.mockClear();
    // Sent before the administrator heard of the equalizer.
    const flat = { ...settings(0.4), effects: createDefaultRoomEffectsState() };
    await handleData(
      {
        type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT,
        version: 1,
        settings: flat,
        editId: 7,
        fields: ['masterVolume'],
      },
      administrator.conn,
    );

    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(0.4)));
    expect(guest.send).toHaveBeenCalledExactlyOnceWith(snapshot(2, withWarm(settings(0.4))));
    expect(administrator.send).toHaveBeenCalledExactlyOnceWith({
      ...snapshot(2, withWarm(settings(0.4)), true),
      editId: 7,
    });
  });

  const chooseReverb = (type: string) => bus.emit('audio:reverb-type-change', type);
  const chooseEq = (bandsDb: readonly number[]) => expect(setEQPreset(bandsDb)).toBe(true);

  it.each([
    {
      name: 'Warm, then Bright',
      before: () => {},
      byHost: () => chooseEq(warm),
      byAdministrator: () => chooseEq([0, -2, 0, 4, 6]),
    },
    {
      name: 'Warm, then equalizer Off after one moved band',
      before: () => bus.emit('audio:set-eq', 0, 5, false),
      byHost: () => chooseEq(warm),
      byAdministrator: () => bus.emit('audio:reset-eq'),
    },
    {
      name: 'Warm, then Bright by a browser command',
      before: () => {},
      byHost: () => chooseEq(warm),
      byAdministrator: () =>
        expect(commitRoomEffectsPatch({ equalizer: { bandsDb: [0, -2, 0, 4, 6] } })).toBe(true),
    },
    {
      name: 'Studio, then Arena',
      before: () => {},
      byHost: () => chooseReverb('studio'),
      byAdministrator: () => chooseReverb('arena'),
    },
    {
      name: 'Arena, then reverb Off after one moved slider',
      before: () => bus.emit('audio:update-effect', 'reverb', 'mix', 30, false),
      byHost: () => chooseReverb('arena'),
      byAdministrator: () => chooseReverb('off'),
    },
  ])('ends in the last of two choices made together: $name', async (choice) => {
    choice.before();
    const { edits } = await establishAdministrator();
    choice.byAdministrator();
    const [frame] = edits();
    const chosen = captureRoomSettingsSyncState();

    resetState();
    resetSettingsSyncAuthorityForTests();
    choice.before();
    const { administrator, guest } = establishHost();
    choice.byHost();
    await handleData(frame, administrator.conn);
    expect(captureRoomSettingsSyncState()).toEqual(chosen);
    expect(guest.send).toHaveBeenLastCalledWith(snapshot(2, chosen));
  });

  it('keeps both when the host and an administrator move different sliders of one effect', async () => {
    const { edits } = await establishAdministrator();
    bus.emit('audio:set-eq', 4, 6, false);
    bus.emit('audio:update-effect', 'reverb', 'decay', 3, false);
    const frames = edits();
    expect(frames.map((frame) => frame.fields)).toEqual([['equalizer.4'], ['reverb.decaySeconds']]);

    resetState();
    resetSettingsSyncAuthorityForTests();
    const { administrator } = establishHost();
    bus.emit('audio:set-eq', 0, 5, false);
    bus.emit('audio:update-effect', 'reverb', 'mix', 30, false);
    for (const frame of frames) await handleData(frame, administrator.conn);
    expect(captureRoomSettingsSyncState().effects).toMatchObject({
      equalizer: { bandsDb: [5, 0, 0, 0, 6] },
      reverb: { mixPercent: 30, decaySeconds: 3 },
    });
  });

  it.each([{ fields: [1] }, { fields: 'masterVolume' }, { editId: 0 }, { extra: true }])(
    'refuses a malformed change %o',
    async (malformed) => {
      const { administrator, guest } = establishHost();
      await handleData(
        {
          type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT,
          version: 1,
          settings: settings(0.4),
          editId: 1,
          ...malformed,
        },
        administrator.conn,
      );
      expect(getState('audio.masterVolume')).toBe(1);
      expect(guest.send).not.toHaveBeenCalled();
    },
  );

  it('keeps the volume that the host still moves, also against a whole state', async () => {
    const { administrator, guest } = establishHost();
    setState('audio.masterVolume', 0.28);
    await handleData(
      {
        type: MSG.PUBLISH_SETTINGS_SYNC_SNAPSHOT,
        version: 1,
        settings: withWarm(settings(1)),
      },
      administrator.conn,
    );
    expect(captureRoomSettingsSyncState()).toEqual(withWarm(settings(0.28)));
    expect(guest.send).toHaveBeenLastCalledWith(snapshot(1, withWarm(settings(1))));

    expect(publishLocalSettingsAuthority()).toBe(true);
    expect(guest.send).toHaveBeenLastCalledWith(snapshot(2, withWarm(settings(0.28))));
  });
});
