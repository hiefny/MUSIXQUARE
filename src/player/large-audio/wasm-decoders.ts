import {
  AudioSample,
  CustomAudioDecoder,
  registerDecoder,
  type AudioCodec,
  type EncodedPacket,
} from 'mediabunny';
import type { MPEGDecoderWebWorker } from 'mpg123-decoder';
import type { FLACDecoderWebWorker } from '@wasm-audio-decoders/flac';
import { decoderWorkerCall } from './worker-call.ts';
import { loadAudioDecoderModule, withAudioDecoderStartup } from './startup-error.ts';
import { IncrementalAacDecoder } from './aac-decoder.ts';
import { runDecoderOperation } from './decoder-operation.ts';
import { DamagedPackets } from './damaged-packets.ts';

interface DecodedPcm {
  channelData: Float32Array[];
  samplesDecoded: number;
  sampleRate: number;
  errors: readonly { message: string }[];
}

/** One frame at a time in a worker: never full-file WASM input/output arrays. */
abstract class WorkerAudioDecoder extends CustomAudioDecoder {
  protected nextTimestamp: number | null = null;
  protected closed = false;
  private readonly damaged = new DamagedPackets();

  protected findDamage(decoded: DecodedPcm): Error | null {
    return decoded.errors.length > 0 ? new Error(decoded.errors[0].message) : null;
  }

  protected async receive(
    packet: EncodedPacket,
    decoder: { reset(): Promise<void> },
    decoded: DecodedPcm,
  ): Promise<void> {
    if (this.closed) return;
    const damage = this.findDamage(decoded);
    if (damage) {
      this.damaged.hold(packet, damage);
      // Damage can leave a decoder unable to read the intact packets after it.
      await decoderWorkerCall(decoder, decoder.reset());
      return;
    }
    if (decoded.samplesDecoded === 0) {
      if (this.damaged.pending) this.damaged.hold(packet);
      return;
    }
    const channels = this.config.numberOfChannels;
    if (
      decoded.channelData.length < channels ||
      decoded.sampleRate !== this.config.sampleRate ||
      this.nextTimestamp === null
    ) {
      throw new Error('Incremental audio decoder returned invalid channels or timestamps');
    }
    this.emitDamagedAsSilence();
    const data = new Float32Array(decoded.samplesDecoded * channels);
    for (let channel = 0; channel < channels; channel++) {
      data.set(decoded.channelData[channel], channel * decoded.samplesDecoded);
    }
    this.emitPcm(data);
  }

  protected emitDamagedAsSilence(): void {
    for (const packet of this.damaged.take()) {
      const frames = Math.round(packet.duration * this.config.sampleRate);
      if (frames > 0) this.emitPcm(new Float32Array(frames * this.config.numberOfChannels));
    }
  }

  private emitPcm(data: Float32Array<ArrayBuffer>): void {
    if (this.closed || this.nextTimestamp === null) return;
    const sample = new AudioSample({
      format: 'f32-planar',
      data,
      sampleRate: this.config.sampleRate,
      numberOfChannels: this.config.numberOfChannels,
      timestamp: this.nextTimestamp,
    });
    this.nextTimestamp += sample.duration;
    this.onSample(sample);
  }
}

class IncrementalMp3Decoder extends WorkerAudioDecoder {
  private decoder: MPEGDecoderWebWorker | null = null;

  static supports(codec: AudioCodec): boolean {
    return codec === 'mp3';
  }

  async init(): Promise<void> {
    await runDecoderOperation(this, async () => {
      await withAudioDecoderStartup(async () => {
        const { MPEGDecoderWebWorker } = await loadAudioDecoderModule(
          () => import('mpg123-decoder'),
        );
        if (this.closed) return;
        this.decoder = new MPEGDecoderWebWorker({ enableGapless: false });
        await decoderWorkerCall(this.decoder, this.decoder.ready);
      });
    });
  }

  async decode(packet: EncodedPacket): Promise<void> {
    await runDecoderOperation(this, async () => {
      const decoder = this.decoder;
      if (this.closed || !decoder) return;
      this.nextTimestamp ??= packet.timestamp;
      const decoded = await decoderWorkerCall(decoder, decoder.decodeFrame(packet.data));
      await this.receive(packet, decoder, decoded);
    });
  }

  async flush(): Promise<void> {
    await runDecoderOperation(this, async () => {
      this.emitDamagedAsSilence();
      if (!this.closed && this.decoder) await decoderWorkerCall(this.decoder, this.decoder.reset());
      this.nextTimestamp = null;
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    const decoder = this.decoder;
    this.decoder = null;
    if (decoder) await decoderWorkerCall(decoder, decoder.free()).catch(() => undefined);
  }
}

class IncrementalFlacDecoder extends WorkerAudioDecoder {
  private decoder: FLACDecoderWebWorker | null = null;

  static supports(codec: AudioCodec): boolean {
    return codec === 'flac';
  }

  /** Every FLAC frame carries samples. Some damage only shows by their absence. */
  protected override findDamage(decoded: DecodedPcm): Error | null {
    return (
      super.findDamage(decoded) ??
      (decoded.samplesDecoded === 0 ? new Error('FLAC frame decoded to no samples') : null)
    );
  }

  async init(): Promise<void> {
    await runDecoderOperation(this, async () => {
      await withAudioDecoderStartup(async () => {
        const { FLACDecoderWebWorker } = await loadAudioDecoderModule(
          () => import('@wasm-audio-decoders/flac'),
        );
        if (this.closed) return;
        this.decoder = new FLACDecoderWebWorker();
        await decoderWorkerCall(this.decoder, this.decoder.ready);
      });
    });
  }

  async decode(packet: EncodedPacket): Promise<void> {
    await runDecoderOperation(this, async () => {
      const decoder = this.decoder;
      if (this.closed || !decoder) return;
      this.nextTimestamp ??= packet.timestamp;
      const decoded = await decoderWorkerCall(decoder, decoder.decodeFrames([packet.data]));
      await this.receive(packet, decoder, decoded);
    });
  }

  async flush(): Promise<void> {
    await runDecoderOperation(this, async () => {
      this.emitDamagedAsSilence();
      if (!this.closed && this.decoder) await decoderWorkerCall(this.decoder, this.decoder.reset());
      this.nextTimestamp = null;
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    const decoder = this.decoder;
    this.decoder = null;
    if (decoder) await decoderWorkerCall(decoder, decoder.free()).catch(() => undefined);
  }
}

let registered = false;

/** MP3 uses one decoder everywhere so priming is consistent in mixed-device rooms. */
export function registerIncrementalAudioDecoders(): void {
  if (registered) return;
  registerDecoder(IncrementalMp3Decoder);
  registerDecoder(IncrementalFlacDecoder);
  registerDecoder(IncrementalAacDecoder);
  registered = true;
}
