import { bus } from '../core/events.ts';
import { t } from '../i18n/index.ts';
import type { ConnectedPeer } from '../types/index.ts';

type SystemAudioPeerDelivery = 'direct' | 'sfu' | 'pending';
type GuestSystemAudioShareRoute = 'unselected' | 'sfu-remote' | 'sfu-all' | 'direct';

let shareActive = false;
const directPeerIds = new Set<string>();
const sfuPeerIds = new Set<string>();
const sfuAudienceByPeerId = new Map<string, 'remote' | 'all'>();
const fallbackDirectPeerIds = new Set<string>();
let unreachedListenerNotified = false;
let guestShareRoute: GuestSystemAudioShareRoute = 'unselected';
let guestRejectLateDirectRoute = false;

export function getGuestSystemAudioShareRoute(): GuestSystemAudioShareRoute {
  return guestShareRoute;
}

export function freezeGuestSystemAudioSfuRoute(
  audience: 'remote' | 'all',
  rejectLateDirectRoute = false,
): boolean {
  const requested: GuestSystemAudioShareRoute = audience === 'all' ? 'sfu-all' : 'sfu-remote';
  if (guestShareRoute === 'unselected') guestShareRoute = requested;
  const accepted = guestShareRoute === requested;
  if (accepted && rejectLateDirectRoute) guestRejectLateDirectRoute = true;
  return accepted;
}

/** False means an all-audience SFU route already won and direct must be closed. */
export function claimGuestDirectSystemAudioRoute(): boolean {
  if (guestShareRoute === 'sfu-all' || guestRejectLateDirectRoute) return false;
  guestShareRoute = 'direct';
  return true;
}

export function resetGuestSystemAudioShareRoute(): void {
  guestShareRoute = 'unselected';
  guestRejectLateDirectRoute = false;
}

function isConnected(peer: ConnectedPeer): boolean {
  return peer.status === 'connected' && !!peer.id && peer.conn?.open === true;
}

/**
 * Freeze the route at share start. Every connected peer already owns a live
 * RTCPeerConnection (including TURN when needed), so its audio track goes
 * there instead of over a second five-request SFU control plane. The SFU is
 * the route of a peer whose direct call failed.
 */
export function beginSystemAudioShareDelivery(peers: readonly ConnectedPeer[]): void {
  if (shareActive) return;

  shareActive = true;
  directPeerIds.clear();
  sfuPeerIds.clear();
  sfuAudienceByPeerId.clear();
  fallbackDirectPeerIds.clear();
  unreachedListenerNotified = false;

  for (const peer of peers) {
    if (isConnected(peer)) directPeerIds.add(peer.id);
  }
}

/** Resolve exactly once per participant for the active share. */
export function resolveSystemAudioPeerDelivery(
  peer: ConnectedPeer | undefined,
): SystemAudioPeerDelivery {
  if (!peer || !isConnected(peer)) return 'pending';
  if (!shareActive) return 'pending';
  if (fallbackDirectPeerIds.has(peer.id)) {
    // An SFU failure may freeze this participant onto a direct call. That
    // override must win over the earlier SFU assignment so retry publication
    // and final STOP filtering see the same route as the host media-call layer.
    return 'direct';
  }
  if (directPeerIds.has(peer.id)) {
    // Delivery is frozen for the active share. ICE labels can be corrected
    // later, but changing transport under a live audio graph risks duplicate
    // P2P+SFU playback and violates the stable-route contract.
    return 'direct';
  }
  if (sfuPeerIds.has(peer.id)) {
    // Same freeze in the opposite direction. A peer that already consumed an
    // SFU publication must not be switched to a live P2P graph mid-share.
    return 'sfu';
  }

  directPeerIds.add(peer.id);
  return 'direct';
}

/** Audience is part of the frozen share route, never a live ICE-label lookup. */
export function getFrozenSystemAudioSfuAudience(peerId: string): 'remote' | 'all' | null {
  return sfuAudienceByPeerId.get(peerId) ?? null;
}

export function releaseSystemAudioPeerDelivery(peerId: string): void {
  directPeerIds.delete(peerId);
  sfuPeerIds.delete(peerId);
  sfuAudienceByPeerId.delete(peerId);
  fallbackDirectPeerIds.delete(peerId);
}

/** The host hears once per share that a connected listener has no route left. */
export function notifyUnreachedSystemAudioListener(): void {
  if (!shareActive || unreachedListenerNotified) return;
  unreachedListenerNotified = true;
  bus.emit('ui:show-toast', t('system_audio.listener_unreached'));
}

/**
 * Move one failed warm direct call onto the existing SFU recovery plane.
 * The caller must then publish/send an authenticated SFU_READY handoff frame.
 */
export function promoteSystemAudioPeerDeliveryToSfu(peer: ConnectedPeer | undefined): boolean {
  if (!peer || !shareActive || !isConnected(peer)) return false;
  if (sfuPeerIds.has(peer.id)) {
    fallbackDirectPeerIds.delete(peer.id);
    return true;
  }

  const audience = peer.connectionType === 'local' ? 'all' : 'remote';
  directPeerIds.delete(peer.id);
  fallbackDirectPeerIds.delete(peer.id);
  sfuPeerIds.add(peer.id);
  sfuAudienceByPeerId.set(peer.id, audience);
  return true;
}

/** Freeze a waiting SFU participant onto a new direct call after the SFU failed. */
export function reserveSystemAudioFallbackDirect(peerId: string): void {
  fallbackDirectPeerIds.add(peerId);
}

export function endSystemAudioShareDelivery(): void {
  shareActive = false;
  directPeerIds.clear();
  sfuPeerIds.clear();
  sfuAudienceByPeerId.clear();
  fallbackDirectPeerIds.clear();
  unreachedListenerNotified = false;
}

export function getSystemAudioShareDeliverySnapshot() {
  return {
    active: shareActive,
    directPeerIds: [...directPeerIds],
    sfuPeerIds: [...sfuPeerIds],
    sfuAudiences: Object.fromEntries(sfuAudienceByPeerId),
    fallbackDirectPeerIds: [...fallbackDirectPeerIds],
  };
}
