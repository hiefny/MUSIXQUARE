import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomAudioDecoder, EncodedPacket } from 'mediabunny';
import { registerIncrementalAudioDecoders } from '../wasm-decoders.ts';

const mocks = vi.hoisted(() => ({
  registered: [] as (new () => object)[],
  decode: vi.fn(),
  reset: vi.fn(async () => undefined),
  free: vi.fn(async () => undefined),
}));

vi.mock('@wasm-audio-decoders/flac', () => ({
  FLACDecoderWebWorker: class {
    ready = Promise.resolve();
    decodeFrames = mocks.decode;
    reset = mocks.reset;
    free = mocks.free;
  },
}));

vi.mock('../worker-call.ts', () => ({
  decoderWorkerCall: (_worker: unknown, result: Promise<unknown>) => result,
}));

vi.mock('mediabunny', () => ({
  CustomAudioDecoder: class {},
  registerDecoder: (decoder: new () => object) => mocks.registered.push(decoder),
  AudioSample: class {
    duration: number;
    constructor(options: { data: Float32Array; numberOfChannels: number; sampleRate: number }) {
      Object.assign(this, options);
      this.duration = options.data.length / options.numberOfChannels / options.sampleRate;
    }
  },
}));

const RATE = 1000;
const FRAMES = 100;
const SECONDS = FRAMES / RATE;

registerIncrementalAudioDecoders();

async function createFlac() {
  const FlacDecoder = mocks.registered.find((candidate) =>
    (candidate as unknown as { supports(codec: string): boolean }).supports('flac'),
  );
  const decoder = new FlacDecoder!() as CustomAudioDecoder;
  const onSample = vi.fn();
  const onError = vi.fn();
  Object.assign(decoder, {
    config: { codec: 'flac', sampleRate: RATE, numberOfChannels: 1 },
    onSample,
    onError,
  });
  await decoder.init();
  const decode = async (index: number, result: object): Promise<void> => {
    mocks.decode.mockResolvedValueOnce(result);
    await decoder.decode({
      timestamp: index * SECONDS,
      duration: SECONDS,
      data: new Uint8Array([index]),
    } as EncodedPacket);
  };
  const played = () =>
    onSample.mock.calls.map(([sample]) => [
      Math.round(sample.timestamp / SECONDS),
      sample.data.length,
      sample.data[0],
    ]);
  return { decoder, decode, played, onError };
}

const good = () => ({
  errors: [],
  samplesDecoded: FRAMES,
  sampleRate: RATE,
  channelData: [new Float32Array(FRAMES).fill(1)],
});
const broken = () => ({
  ...good(),
  channelData: [new Float32Array(FRAMES).fill(300)],
  errors: [{ message: 'lost sync' }],
});
const empty = () => ({ ...good(), samplesDecoded: 0, channelData: [new Float32Array(0)] });

beforeEach(() => vi.clearAllMocks());

describe('damaged packets of the incremental FLAC decoder', () => {
  it.each([
    ['an error', broken],
    ['no samples', empty],
  ])('plays a packet that decodes to %s as silence of its length', async (_name, damaged) => {
    const { decode, played, onError } = await createFlac();
    await decode(0, good());
    await decode(1, damaged());
    // The packets after the damage are readable only for a decoder that started over.
    expect(mocks.reset).toHaveBeenCalledOnce();
    expect(played()).toEqual([[0, FRAMES, 1]]);
    await decode(2, good());
    expect(played()).toEqual([
      [0, FRAMES, 1],
      [1, FRAMES, 0],
      [2, FRAMES, 1],
    ]);
    expect(onError).not.toHaveBeenCalled();
    expect(mocks.free).not.toHaveBeenCalled();
  });

  it('keeps the length of a track whose last packets are damaged', async () => {
    const { decoder, decode, played } = await createFlac();
    await decode(0, good());
    await decode(1, broken());
    await decoder.flush();
    expect(played()).toEqual([
      [0, FRAMES, 1],
      [1, FRAMES, 0],
    ]);
  });

  it('gives the track up after three damaged seconds in a row, without any silence before', async () => {
    const { decode, played, onError } = await createFlac();
    for (let index = 0; index < 29; index++) await decode(index, broken());
    await decode(29, good());
    expect(onError).not.toHaveBeenCalled();
    expect(played()).toHaveLength(30);
    for (let index = 30; index < 62; index++) await decode(index, broken());
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('lost sync'));
    expect(mocks.free).toHaveBeenCalledOnce();
    expect(played()).toHaveLength(30);
  });
});
