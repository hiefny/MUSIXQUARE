import { createPeerJsPeer } from './peerjs-adapter.ts';
import type { TransportPeer, TransportPeerOptions } from './types.ts';

export async function createTransportPeer(
  requestedId: string | null,
  options: TransportPeerOptions,
): Promise<TransportPeer> {
  if (options.provider === 'cloudflare') {
    // Only a room needs this module, and it is the largest of the network
    // code. The room-session features, which every caller awaits first, bring
    // it along, so this import starts no request of its own.
    const { createCloudflarePeer } = await import('./cloudflare-signaling.ts');
    return createCloudflarePeer(requestedId, options);
  }
  return createPeerJsPeer(requestedId, options);
}

export type {
  PeerJsServerConfig,
  ProSignalingOptions,
  TransportAnswerOptions,
  TransportCallOptions,
  TransportDataConnection,
  TransportMediaConnection,
  TransportPeer,
  TransportPeerOptions,
  TransportProvider,
  TransportSdpTransform,
  TransportSenderTuning,
} from './types.ts';
