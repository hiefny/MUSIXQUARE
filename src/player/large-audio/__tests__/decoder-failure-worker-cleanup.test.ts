import { readFile } from 'node:fs/promises';
import NodeWorker from '@eshaz/web-worker';
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input } from 'mediabunny';
import { describe, expect, it, vi } from 'vitest';
import { openLargeAudioTrack } from '../index.ts';
import type { LargeAudioTrack } from '../../file-playback-resource.ts';
import { useRealDecoderRuntime } from './__helpers__/real-decoder-runtime.ts';

const workers = useRealDecoderRuntime();

async function aacFixture(corrupt: boolean): Promise<Blob> {
  const bytes = await readFile('e2e/fixtures/large-audio-chirp-lc-stereo.m4a');
  if (corrupt) {
    let corrupted = false;
    for (let offset = 0; offset + 8 <= bytes.length;) {
      const size = bytes.readUInt32BE(offset);
      if (size < 8) break;
      if (bytes.toString('ascii', offset + 4, offset + 8) === 'mdat') {
        // Preserve the valid container and sample table; only encoded audio is
        // corrupt. FAAD's actual worker resolves its normal errors[] response.
        bytes.fill(0xff, offset + 8, offset + size);
        corrupted = true;
        break;
      }
      offset += size;
    }
    expect(corrupted).toBe(true);
  }
  return new Blob([new Uint8Array(bytes)]);
}

async function flacFixture(corrupt: boolean): Promise<Blob> {
  const bytes = await readFile('e2e/fixtures/large-audio-chirp.flac');
  if (corrupt) {
    const input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(new Blob([new Uint8Array(bytes)])),
    });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) throw new Error('FLAC fixture has no audio track');
      let offset = 0;
      for await (const packet of new EncodedPacketSink(track).packets()) {
        offset = bytes.indexOf(packet.data, offset);
        expect(offset).toBeGreaterThan(0);
        // Keep the demuxable frame headers and metadata, but damage actual coded
        // samples so libFLAC itself reports a lost-sync error in its worker.
        bytes.fill(0xff, offset + 10, offset + packet.data.length);
        offset += packet.data.length;
      }
      expect(offset).toBe(bytes.length);
    } finally {
      input.dispose();
    }
  }
  return new Blob([new Uint8Array(bytes)]);
}

async function expectWorkersRetired(): Promise<void> {
  expect(workers.length).toBeGreaterThan(0);
  await vi.waitFor(() => expect(workers.every((worker) => worker.terminated)).toBe(true), {
    timeout: 3_000,
  });
}

describe('real decoder worker retirement through Mediabunny', () => {
  it('retires valid AAC probe and prepared-reader workers after disposal', async () => {
    let track: LargeAudioTrack | undefined;
    try {
      track = await openLargeAudioTrack(await aacFixture(false));
      await track.prepare(0);
    } finally {
      track?.dispose();
    }
    await expectWorkersRetired();
  });

  it('retires a worker after real corrupt AAC data rejects opening', async () => {
    await expect(openLargeAudioTrack(await aacFixture(true))).rejects.toThrow(
      'Invalid number of channels',
    );
    await expectWorkersRetired();
  });

  it('retires a valid FLAC prepared-reader worker after disposal', async () => {
    let track: LargeAudioTrack | undefined;
    try {
      track = await openLargeAudioTrack(await flacFixture(false));
      await track.prepare(0);
    } finally {
      track?.dispose();
    }
    await expectWorkersRetired();
  });

  it('goes on with a new worker when the first one is lost while the file plays', async () => {
    const track = await openLargeAudioTrack(await flacFixture(false));
    const starts: number[][] = [];
    const context = {
      currentTime: 0,
      createBufferSource: () => {
        let when = 0;
        return {
          connect() {},
          disconnect() {},
          start: (at: number) => (when = at),
          stop: (at?: number) => at !== undefined && starts.push([when, at]),
        };
      },
    };
    const onerror = vi.fn();
    // The device sleeps after the prepared second: the first worker does not
    // answer that call, and its deadline is overdue on waking.
    let frames = 0;
    let overdue = false;
    const wait = globalThis.setTimeout;
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      run: () => void,
      ms?: number,
    ) => {
      const delay = overdue && ms === 15_000 ? 0 : ms;
      if (delay === 0) overdue = false;
      return wait(run, delay);
    }) as typeof setTimeout);
    const send = NodeWorker.prototype.postMessage;
    const post = vi.spyOn(NodeWorker.prototype, 'postMessage').mockImplementation(function (
      this: Worker,
      message: unknown,
    ) {
      const { command } = message as { command: string };
      if (this === workers[0] && command === 'decodeFrames' && ++frames > 15) {
        overdue = true;
      } else send.call(this, message);
    });
    try {
      await track.prepare(0);
      expect(workers).toHaveLength(1);
      const playback = track.createPlayback({
        context: context as unknown as AudioContext,
        destination: {} as AudioNode,
        when: 0,
        offset: 0,
        onended: vi.fn(),
        onerror,
      });
      await vi.waitFor(() => expect(starts.at(-1)?.[1]).toBeCloseTo(track.duration, 5), {
        timeout: 5_000,
      });
      expect(onerror).not.toHaveBeenCalled();
      expect(workers).toHaveLength(2);
      // The audio that was scheduled before and the audio after it meet exactly.
      for (let index = 1; index < starts.length; index++) {
        expect(starts[index]![0]).toBeCloseTo(starts[index - 1]![1], 5);
      }
      playback.stop();
    } finally {
      post.mockRestore();
      timer.mockRestore();
      track.dispose();
    }
    await expectWorkersRetired();
  });

  it('retires a worker after real corrupt FLAC data rejects preparation', async () => {
    const track = await openLargeAudioTrack(await flacFixture(true));
    try {
      await expect(track.prepare(0)).rejects.toThrow('FLAC__STREAM_DECODER_ERROR_STATUS_LOST_SYNC');
    } finally {
      track.dispose();
    }
    await expectWorkersRetired();
  });
});
