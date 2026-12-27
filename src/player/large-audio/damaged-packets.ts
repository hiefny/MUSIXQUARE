import type { EncodedPacket } from 'mediabunny';

/** Longest damaged stretch that plays as silence. More than this is no isolated damage. */
export const MAX_DAMAGED_SECONDS = 3;

/**
 * Packets the decoder could not read, held until the next readable one. The
 * decoder goes on after them, so they become silence of their own length and
 * the rest of the track stays on the room's timeline. Holding them keeps a
 * track without any readable audio from starting as silence.
 */
export class DamagedPackets {
  private packets: EncodedPacket[] = [];
  private error: unknown = null;

  get pending(): boolean {
    return this.packets.length > 0;
  }

  /** Throws the decoder's error once the damage has gone on for too long. */
  hold(packet: EncodedPacket, error: unknown = this.error): void {
    this.error = error;
    this.packets.push(packet);
    if (packet.timestamp + packet.duration - this.packets[0].timestamp > MAX_DAMAGED_SECONDS) {
      throw error;
    }
  }

  /** Hands over the held packets and forgets them. */
  take(): EncodedPacket[] {
    const packets = this.packets;
    this.packets = [];
    this.error = null;
    return packets;
  }
}
