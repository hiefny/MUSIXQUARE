import {
  ADTS,
  FLAC,
  MATROSKA,
  MP3,
  MP4,
  MPEG_TS,
  OGG,
  PCM_AUDIO_CODECS,
  QTFF,
  WAVE,
  WEBM,
  AdtsInputFormat,
  AudioBufferSink,
  BlobSource,
  FlacInputFormat,
  Input,
  Mp3InputFormat,
  Mp4InputFormat,
} from 'mediabunny';
import { clearManagedTimer, setManagedTimer } from '../../core/timers.ts';
import type { LargeAudioTrack } from '../file-playback-resource.ts';
import type { PcmIterator } from './bounded-playback.ts';
import { BoundedAudioTrack, PRIME_SECONDS } from './bounded-track.ts';
import { readMp3GaplessTrim } from './mp3-gapless.ts';
import { withoutLongInnerMp3Tags } from './mp3-inner-tags.ts';
import { registerIncrementalAudioDecoders } from './wasm-decoders.ts';
import { IncrementalAacDecoder } from './aac-decoder.ts';
import { readAacContainerTiming } from './aac-container-timing.ts';
import { withDamagedFlacHeadersReplaced } from './flac-damaged-headers.ts';
import { LargeAudioFormatError } from './format-error.ts';
import { withOneFreshDecoder } from './worker-call.ts';
import { guardPcmChunkBoundaries, PCM_INTERPOLATION_GUARD_FRAMES } from './pcm-chunk-guards.ts';

const ENCODED_READ_CACHE_BYTES = 2 * 1024 * 1024;
// Mediabunny's ALL_FORMATS in its own detection order, minus HLS. A local file
// is a media container, never a playlist whose demuxer fetches segments, and
// leaving the HLS demuxer unreferenced keeps its ES2021 String#replaceAll
// (Mediabunny 1.61+) out of the Chromium 79 build (guard:legacy-tv-build).
const LOCAL_AUDIO_INPUT_FORMATS = [MP4, QTFF, MATROSKA, WEBM, WAVE, OGG, FLAC, MP3, ADTS, MPEG_TS];
const COMPRESSED_SEEK_PREROLL_SECONDS = 0.5;
const AAC_SEEK_PREROLL_SECONDS = 1;

let openSequence = 0;

function aborted(): DOMException {
  return new DOMException('Large audio preparation superseded', 'AbortError');
}

/** Safari plays AIFF and CAF natively; no demuxer here reads them. */
async function isAppleContainer(blob: Blob): Promise<boolean> {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const magic = String.fromCharCode(...bytes);
  return /^(?:FORM[^]{4}AIF[FC]|caff)/.test(magic);
}

/** Open encoded bytes without allocating a complete-track AudioBuffer. */
export async function openLargeAudioTrack(
  blob: Blob,
  options: { isCurrent?: () => boolean } = {},
): Promise<LargeAudioTrack> {
  registerIncrementalAudioDecoders();
  const source = new BlobSource(blob, { maxCacheSize: ENCODED_READ_CACHE_BYTES });
  // One read can hold any part of the file, so only its start tells how far the scan got.
  let lastRead = { start: 0, end: 0 };
  source.on('read', (range) => {
    if (range.end > lastRead.end) lastRead = range;
  });
  const input = new Input({ formats: LOCAL_AUDIO_INPUT_FORMATS, source });
  const timerName = `large-audio-open-${++openSequence}`;
  const assertCurrent = (): void => {
    if (options.isCurrent?.() === false) throw aborted();
  };
  if (options.isCurrent) {
    setManagedTimer(
      timerName,
      () => {
        if (options.isCurrent?.() === false) input.dispose();
      },
      100,
      { interval: true },
    );
  }
  try {
    assertCurrent();
    if (await isAppleContainer(blob)) {
      throw new LargeAudioFormatError('Unsupported large audio container');
    }
    assertCurrent();
    const track = await input.getPrimaryAudioTrack();
    assertCurrent();
    if (!track) {
      throw new Error('This large audio track has no supported incremental decoder');
    }
    const codec = await track.getCodec();
    // Decoder availability alone does not guarantee that encoder priming,
    // random access and end padding match decodeAudioData's audible timeline.
    // Keep unverified codecs out of the bounded path instead of drifting or
    // silently allocating a complete-track PCM fallback.
    if (
      codec !== 'mp3' &&
      codec !== 'flac' &&
      codec !== 'aac' &&
      !(PCM_AUDIO_CODECS as readonly (string | null)[]).includes(codec)
    ) {
      // A codec that was not recognized can also be a damaged header.
      const name = codec ?? (await track.getInternalCodecId());
      const message = `Unsupported large audio codec: ${String(name ?? 'unknown')}`;
      throw codec !== null || name === 'alac'
        ? new LargeAudioFormatError(message)
        : new Error(message);
    }
    const aacConfig = codec === 'aac' ? await track.getDecoderConfig() : null;
    if (codec === 'aac' && !IncrementalAacDecoder.supports(codec, aacConfig)) {
      const message = 'Unsupported large AAC profile';
      throw aacConfig ? new LargeAudioFormatError(message) : new Error(message);
    }
    if (codec === 'aac') {
      const format = await input.getFormat();
      if (!(format instanceof Mp4InputFormat) && !(format instanceof AdtsInputFormat)) {
        throw new LargeAudioFormatError('Unsupported large AAC container');
      }
    }
    if (!(await track.canDecode())) {
      throw new Error('This large audio track has no supported incremental decoder');
    }
    // Some elementary-stream demuxers initialize their first-frame parser on
    // demand. Finish that mutation before asking them to scan to the end.
    const firstTimestamp = await track.getFirstTimestamp();
    const [rawDuration, encodedSampleRate, encodedNumberOfChannels] = await Promise.all([
      track.computeDuration(),
      track.getSampleRate(),
      track.getNumberOfChannels(),
    ]);
    assertCurrent();
    if (codec === 'mp3' && (await input.getFormat()) instanceof Mp3InputFormat) {
      const joined = await withoutLongInnerMp3Tags(blob, lastRead.start, assertCurrent);
      assertCurrent();
      if (joined) {
        input.dispose();
        return await openLargeAudioTrack(joined, options);
      }
    }
    if (codec === 'flac' && (await input.getFormat()) instanceof FlacInputFormat) {
      const description = (await track.getDecoderConfig())?.description;
      const repaired =
        description instanceof Uint8Array &&
        (await withDamagedFlacHeadersReplaced(
          blob,
          description,
          {
            samples: Math.round(rawDuration * encodedSampleRate),
            sampleRate: encodedSampleRate,
            lastReadStart: lastRead.start,
          },
          assertCurrent,
        ));
      assertCurrent();
      if (repaired) {
        input.dispose();
        return await openLargeAudioTrack(repaired, options);
      }
    }
    const sink = new AudioBufferSink(track);
    let sampleRate = encodedSampleRate;
    let numberOfChannels = encodedNumberOfChannels;
    if (codec === 'aac') {
      // ADTS and implicit HE-AAC metadata describe the AAC core, which may
      // decode to twice the sample rate and (with PS) two output channels.
      // Inspect one actual output buffer rather than guessing those properties.
      await withOneFreshDecoder(async () => {
        const probe = sink.buffers(firstTimestamp);
        try {
          const first = await probe.next();
          assertCurrent();
          if (first.done) throw new Error('Large AAC track contains no decoded audio');
          sampleRate = first.value.buffer.sampleRate;
          numberOfChannels = first.value.buffer.numberOfChannels;
        } finally {
          await probe.return();
        }
      });
    }
    const trim =
      codec === 'mp3' ? await readMp3GaplessTrim(blob) : { startSamples: 0, endSamples: 0 };
    // Mediabunny 1.64+ starts LAME/Lavf/Lavc-tagged MP3 packets at -(encoder
    // delay + 529) samples, the start Chromium's decodeAudioData skips too.
    // readMp3GaplessTrim counts that skip from the first decoded sample, so
    // when it applies, anchor it at the first packet to apply it once. A tag
    // only Mediabunny accepts keeps Mediabunny's start, as Chromium does.
    const anchorsMp3Trim =
      trim.startSamples > 0 && (await input.getFormat()) instanceof Mp3InputFormat;
    assertCurrent();
    const aacTiming = aacConfig
      ? await readAacContainerTiming(
          blob,
          track.number,
          (await input.getAudioTracks()).length,
          aacConfig,
          options.isCurrent,
        )
      : null;
    assertCurrent();
    const origin =
      aacTiming?.origin ??
      (anchorsMp3Trim ? firstTimestamp : Math.max(0, firstTimestamp)) +
        trim.startSamples / sampleRate;
    const duration =
      Math.min(rawDuration, aacTiming?.end ?? rawDuration) - origin - trim.endSamples / sampleRate;
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      !Number.isSafeInteger(numberOfChannels) ||
      numberOfChannels < 1 ||
      numberOfChannels > 32 ||
      !Number.isFinite(sampleRate) ||
      sampleRate <= 0
    ) {
      throw new Error('Invalid large audio track metadata');
    }
    const openReader = async function* (position: number): PcmIterator {
      // MPEG's bit reservoir and AAC's filterbank/parametric-stereo state need
      // preceding frames after random access. Decode a bounded preroll and keep
      // its timestamps; prepare discards it before the requested audible start.
      const preroll =
        codec === 'aac'
          ? AAC_SEEK_PREROLL_SECONDS
          : codec === 'mp3'
            ? COMPRESSED_SEEK_PREROLL_SECONDS
            : 0;
      const startsAt = Math.max(firstTimestamp, position + origin - preroll);
      const endsAt = origin + duration + PCM_INTERPOLATION_GUARD_FRAMES / sampleRate;
      for await (const chunk of sink.buffers(startsAt, endsAt)) {
        yield { buffer: chunk.buffer, timestamp: chunk.timestamp - origin };
      }
    };
    return new BoundedAudioTrack(
      duration,
      sampleRate,
      numberOfChannels,
      // Keep codec-frame chunks through the primed second, so preparing, cold
      // starts and stale-window recovery decode and schedule exactly as before.
      // Later PCM is merged into fewer, longer sources.
      (position) =>
        guardPcmChunkBoundaries(openReader(position), duration, position + PRIME_SECONDS),
      () => input.dispose(),
    );
  } catch (error) {
    input.dispose();
    throw error;
  } finally {
    clearManagedTimer(timerName);
  }
}
