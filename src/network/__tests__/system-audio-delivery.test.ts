import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectedPeer } from '../../types/index.ts';
import {
  beginSystemAudioShareDelivery,
  claimGuestDirectSystemAudioRoute,
  endSystemAudioShareDelivery,
  freezeGuestSystemAudioSfuRoute,
  getFrozenSystemAudioSfuAudience,
  getSystemAudioShareDeliverySnapshot,
  promoteSystemAudioPeerDeliveryToSfu,
  resetGuestSystemAudioShareRoute,
  resolveSystemAudioPeerDelivery,
} from '../system-audio-delivery.ts';

function peer(
  id: string,
  connectionType: ConnectedPeer['connectionType'] = 'local',
  open = true,
): ConnectedPeer {
  return {
    id,
    label: id,
    status: 'connected',
    connectionType,
    joinOrder: Number(id.replace(/\D/g, '')) || 1,
    conn: { open, peer: id },
  } as ConnectedPeer;
}

afterEach(() => {
  endSystemAudioShareDelivery();
  resetGuestSystemAudioShareRoute();
});

describe('system-audio delivery policy', () => {
  it.each(['local', 'remote', 'unknown'] as const)(
    'calls a %s guest directly, at the start of a share and later',
    (connectionType) => {
      const first = peer('first-1', connectionType);
      const late = peer('late-2', connectionType);
      beginSystemAudioShareDelivery([first]);

      expect(resolveSystemAudioPeerDelivery(first)).toBe('direct');
      expect(resolveSystemAudioPeerDelivery(late)).toBe('direct');
      expect(getSystemAudioShareDeliverySnapshot()).toMatchObject({
        directPeerIds: [first.id, late.id],
        sfuPeerIds: [],
      });
    },
  );

  it('gives a peer with a closed connection no route', () => {
    const stale = peer('stale-1', 'local', false);
    const live = peer('live-2');
    beginSystemAudioShareDelivery([stale, live]);

    expect(resolveSystemAudioPeerDelivery(stale)).toBe('pending');
    expect(getSystemAudioShareDeliverySnapshot().directPeerIds).toEqual([live.id]);
  });

  it('keeps a live direct route frozen when ICE relabels that peer as remote', () => {
    const local = peer('moving-1');
    beginSystemAudioShareDelivery([local]);
    expect(resolveSystemAudioPeerDelivery(local)).toBe('direct');

    const remote = { ...local, connectionType: 'remote' as const };
    expect(resolveSystemAudioPeerDelivery(remote)).toBe('direct');
    expect(getSystemAudioShareDeliverySnapshot().directPeerIds).toContain(local.id);
    expect(getSystemAudioShareDeliverySnapshot().sfuPeerIds).not.toContain(local.id);
  });

  it('promotes a failed warm remote direct route to the SFU without duplicate delivery', () => {
    const remote = peer('failed-direct-remote', 'remote');
    beginSystemAudioShareDelivery([remote]);
    expect(resolveSystemAudioPeerDelivery(remote)).toBe('direct');

    expect(promoteSystemAudioPeerDeliveryToSfu(remote)).toBe(true);
    expect(resolveSystemAudioPeerDelivery(remote)).toBe('sfu');
    expect(getFrozenSystemAudioSfuAudience(remote.id)).toBe('remote');
    expect(getSystemAudioShareDeliverySnapshot()).toMatchObject({
      directPeerIds: [],
      sfuPeerIds: [remote.id],
    });
  });

  it('promotes a failed warm LAN direct route to the SFU with the all audience (5B-OV2)', () => {
    const local = peer('failed-direct-local');
    beginSystemAudioShareDelivery([local]);
    expect(resolveSystemAudioPeerDelivery(local)).toBe('direct');

    expect(promoteSystemAudioPeerDeliveryToSfu(local)).toBe(true);
    expect(resolveSystemAudioPeerDelivery(local)).toBe('sfu');
    expect(getFrozenSystemAudioSfuAudience(local.id)).toBe('all');
    expect(getSystemAudioShareDeliverySnapshot()).toMatchObject({
      directPeerIds: [],
      sfuPeerIds: [local.id],
    });
  });

  it('rejects a late direct call after explicit failure handoff while preserving ordinary fallback', () => {
    expect(freezeGuestSystemAudioSfuRoute('remote', true)).toBe(true);
    expect(claimGuestDirectSystemAudioRoute()).toBe(false);

    resetGuestSystemAudioShareRoute();
    expect(freezeGuestSystemAudioSfuRoute('remote')).toBe(true);
    expect(claimGuestDirectSystemAudioRoute()).toBe(true);
  });

  it('keeps a live SFU route frozen when ICE relabels that peer as local', () => {
    const remote = peer('moving-sfu-1', 'remote');
    beginSystemAudioShareDelivery([remote]);
    expect(promoteSystemAudioPeerDeliveryToSfu(remote)).toBe(true);
    expect(resolveSystemAudioPeerDelivery(remote)).toBe('sfu');
    expect(getFrozenSystemAudioSfuAudience(remote.id)).toBe('remote');

    const local = { ...remote, connectionType: 'local' as const };
    expect(resolveSystemAudioPeerDelivery(local)).toBe('sfu');
    expect(getFrozenSystemAudioSfuAudience(local.id)).toBe('remote');
    expect(getSystemAudioShareDeliverySnapshot().sfuPeerIds).toContain(remote.id);
    expect(getSystemAudioShareDeliverySnapshot().directPeerIds).not.toContain(remote.id);
  });

  it('keeps an all-audience SFU route frozen when ICE relabels that peer as remote', () => {
    const local = peer('audience-1');
    beginSystemAudioShareDelivery([local]);
    expect(promoteSystemAudioPeerDeliveryToSfu(local)).toBe(true);
    expect(getFrozenSystemAudioSfuAudience(local.id)).toBe('all');

    const relabeled = { ...local, connectionType: 'remote' as const };
    expect(resolveSystemAudioPeerDelivery(relabeled)).toBe('sfu');
    expect(getFrozenSystemAudioSfuAudience(relabeled.id)).toBe('all');
  });
});
