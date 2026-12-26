/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SENDER_LABEL_LENGTH, MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { t } from '../../i18n/index.ts';
import type { ConnectedPeer, DataConnection } from '../../types/index.ts';
import {
  announceTracksAddedLocally,
  broadcastTracksAdded,
  localQueueActorName,
  queueActorNameForConnection,
} from '../queue-events.ts';

function connectedPeer(conn: DataConnection, label: string): ConnectedPeer {
  return {
    id: conn.peer,
    slot: 1,
    label,
    status: 'connected',
    conn,
    isOp: true,
    isDataTarget: true,
    joinOrder: 1,
    lastHeartbeat: 0,
    preloadedQueueItemIds: new Set(),
    connectionType: 'local',
  };
}

describe('queue-add system messages', () => {
  beforeEach(() => {
    resetState();
    bus.clear();
  });

  it('broadcasts one localized gray system row with a bounded actor and count', () => {
    const send = vi.fn();
    const conn = { peer: 'peer-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [connectedPeer(conn, 'Peer 1')]);
    const localMessages: string[] = [];
    bus.on('chat:system-message', (text) => localMessages.push(text));

    expect(broadcastTracksAdded('  Studio bot  ', 24)).toBe(true);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      type: MSG.CHAT_SYSTEM,
      text: t('chat.tracks_added', { name: 'Studio bot', count: 24 }),
      i18nKey: 'chat.tracks_added',
      i18nParams: { name: 'Studio bot', count: 24 },
    });
    expect(localMessages).toEqual([t('chat.tracks_added', { name: 'Studio bot', count: 24 })]);
  });

  it('derives actors only from local state or the exact authoritative connection', () => {
    const conn = { peer: 'peer-1', open: true } as DataConnection;
    const replaced = { peer: 'peer-1', open: true } as DataConnection;
    setState('network.myDeviceLabel', `  ${'H'.repeat(50)}  `);
    setState('network.connectedPeers', [connectedPeer(conn, 'Cafe admin')]);

    expect(localQueueActorName()).toBe('H'.repeat(MAX_SENDER_LABEL_LENGTH));
    expect(queueActorNameForConnection(conn)).toBe('Cafe admin');
    expect(queueActorNameForConnection(replaced)).toBeNull();
  });

  it('includes one bounded first title and distinguishes single from multi-add rows', () => {
    const messages: string[] = [];
    bus.on('chat:system-message', (text) => messages.push(text));

    expect(broadcastTracksAdded('BOT', 1, '  Gangnam Style  ')).toBe(true);
    expect(broadcastTracksAdded('BOT', 2, `First\u202e${'x'.repeat(150)}`)).toBe(true);

    expect(messages).toEqual([
      t('chat.track_added_named', { name: 'BOT', count: 1, title: 'Gangnam Style' }),
      t('chat.tracks_added_named', {
        name: 'BOT',
        count: 2,
        title: `First${'x'.repeat(114)}…`,
      }),
    ]);
  });

  it('keeps a title that just fits, and cuts a longer one between joined emoji', () => {
    const messages: string[] = [];
    bus.on('chat:system-message', (text) => messages.push(text));
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    const fits = 'x'.repeat(120);

    expect(broadcastTracksAdded('BOT', 1, fits)).toBe(true);
    expect(broadcastTracksAdded('BOT', 1, `${'x'.repeat(115)}${family}${family}`)).toBe(true);

    expect(messages).toEqual([
      t('chat.track_added_named', { name: 'BOT', count: 1, title: fits }),
      t('chat.track_added_named', { name: 'BOT', count: 1, title: `${'x'.repeat(115)}…` }),
    ]);
  });

  it.each([
    'https://www.youtube.com/watch?v=VIDEO_ID_01',
    'https://music.youtube.com/playlist?list=PL_example',
    'youtu.be/VIDEO_ID_01',
  ])('names no track while its title is still the address %s', (address) => {
    const messages: string[] = [];
    bus.on('chat:system-message', (text) => messages.push(text));

    expect(broadcastTracksAdded('BOT', 1, address)).toBe(true);
    expect(announceTracksAddedLocally('BOT', 1, address)).toBe(true);

    const row = t('chat.tracks_added', { name: 'BOT', count: 1 });
    expect(messages).toEqual([row, row]);
  });

  it('renders a server-fanned-out PRO addition locally without relaying it again', () => {
    const send = vi.fn();
    const conn = { peer: 'peer-1', open: true, send } as unknown as DataConnection;
    setState('network.connectedPeers', [connectedPeer(conn, 'Peer 1')]);
    const messages: string[] = [];
    bus.on('chat:system-message', (text) => messages.push(text));

    expect(announceTracksAddedLocally('Peer 2', 1, 'Local song')).toBe(true);

    expect(send).not.toHaveBeenCalled();
    expect(messages).toEqual([
      t('chat.track_added_named', { name: 'Peer 2', count: 1, title: 'Local song' }),
    ]);
  });

  it('names an uploaded PRO file as the playlist does and marks it for a counting row', () => {
    const emitted = vi.fn();
    bus.on('chat:system-message', emitted);

    expect(announceTracksAddedLocally('Peer 2', 1, 'Three.wav')).toBe(true);
    expect(announceTracksAddedLocally('Peer 2', 1, 'Version.2')).toBe(true);

    expect(emitted.mock.calls).toEqual([
      [
        t('chat.track_added_named', { name: 'Peer 2', count: 1, title: 'Three' }),
        { addition: { name: 'Peer 2', count: 1, title: 'Three' } },
      ],
      [t('chat.track_added_named', { name: 'Peer 2', count: 1, title: 'Version.2' }), undefined],
    ]);
  });

  it('rejects zero, fractional, and oversized counts without emitting', () => {
    const localMessages = vi.fn();
    bus.on('chat:system-message', localMessages);

    expect(broadcastTracksAdded('Bot', 0)).toBe(false);
    expect(broadcastTracksAdded('Bot', 1.5)).toBe(false);
    expect(broadcastTracksAdded('Bot', 1001)).toBe(false);
    expect(localMessages).not.toHaveBeenCalled();
  });
});
