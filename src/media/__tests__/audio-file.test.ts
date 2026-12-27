/**
 * @vitest-environment jsdom
 */

import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_FILE_ACCEPT,
  partitionAudioFileCandidates,
  resolveContainerLabels,
  resolveAudioMime,
  stripRecognizedAudioFileExtension,
} from '../audio-file.ts';

const extensionCases = [
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['flac', 'audio/flac'],
  ['m4a', 'audio/mp4'],
  ['aac', 'audio/aac'],
  ['ogg', 'audio/ogg'],
  ['oga', 'audio/ogg'],
  ['opus', 'audio/opus'],
  ['webm', 'audio/webm'],
  ['aif', 'audio/aiff'],
  ['aiff', 'audio/aiff'],
  ['caf', 'audio/x-caf'],
] as const;

function descriptor(name: string, type: string): Pick<File, 'name' | 'type'> {
  return { name, type };
}

function isCandidate(name: string, type: string): boolean {
  const file = descriptor(name, type) as File;
  return partitionAudioFileCandidates([file]).accepted.length === 1;
}

function element(id: number[], ...payload: number[][]): number[] {
  const body = payload.flat();
  return [...id, 0x40 | (body.length >> 8), body.length & 0xff, ...body];
}

const TRACKS = [0x16, 0x54, 0xae, 0x6b];
const trackEntry = (type: number): number[] =>
  element([0xae], element([0xd7], [1]), element([0x83], [type]));

/** A segment of unknown length, as MediaRecorder writes it. */
function webm(...parts: number[][]): Uint8Array<ArrayBuffer> {
  const header = element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], [0x77, 0x65]));
  const segment = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  return new Uint8Array([...header, ...segment, ...parts.flat()]);
}

describe('container labels that browsers take from the extension', () => {
  const info = element([0x15, 0x49, 0xa9, 0x66], element([0x2a, 0xd7, 0xb1], [1]));
  const cluster = element([0x1f, 0x43, 0xb6, 0x75], [0, 0, 0]);

  it('reads an audio-only .webm as audio and keeps its bytes, name and date', async () => {
    const bytes = webm(info, element(TRACKS, trackEntry(2)), cluster);
    const file = new File([bytes], 'track.webm', { type: 'video/webm', lastModified: 7 });
    const [resolved] = await resolveContainerLabels([file]);

    expect(resolved).toMatchObject({ name: 'track.webm', type: 'audio/webm', lastModified: 7 });
    expect(new Uint8Array(await resolved!.arrayBuffer())).toEqual(bytes);
    expect(partitionAudioFileCandidates([resolved!]).accepted).toEqual([resolved]);
  });

  it.each([
    ['a video track', webm(element(TRACKS, trackEntry(1), trackEntry(2)))],
    ['a video track after the audio', webm(element(TRACKS, trackEntry(2), trackEntry(1)))],
    ['no track list before its media', webm(cluster, element(TRACKS, trackEntry(2)))],
    ['no audio track', webm(element(TRACKS))],
    ['other content', new Uint8Array([1, 2, 3, 4])],
    ['no content', new Uint8Array()],
  ])('keeps refusing a .webm with %s', async (_label, bytes) => {
    const file = new File([bytes], 'movie.webm', { type: 'video/webm' });
    expect(await resolveContainerLabels([file])).toEqual([file]);
    expect(partitionAudioFileCandidates([file]).rejected).toEqual([file]);
  });

  it('keeps refusing a .webm that cannot be read', async () => {
    const file = new File(['x'], 'track.webm', { type: 'video/webm' });
    vi.spyOn(file, 'slice').mockImplementation(() => {
      throw new DOMException('gone', 'NotReadableError');
    });
    expect(await resolveContainerLabels([file])).toEqual([file]);
  });

  it('answers at once for an .ogg called video and leaves other files alone', () => {
    const ogg = new File(['a'], 'track.ogg', { type: 'video/ogg' });
    const video = new File(['v'], 'movie.ogv', { type: 'video/ogg' });
    const mp4 = new File(['v'], 'mislabelled.m4a', { type: 'video/mp4' });
    const audio = new File(['a'], 'track.webm', { type: 'audio/webm' });
    const resolved = resolveContainerLabels([ogg, video, mp4, audio]) as File[];

    expect(resolved[0]).toMatchObject({ name: 'track.ogg', type: 'audio/ogg' });
    expect(resolved.slice(1)).toEqual([video, mp4, audio]);
    expect(resolved[3]).toBe(audio);
    expect(partitionAudioFileCandidates(resolved).rejected).toEqual([video, mp4]);
  });
});

describe('local audio-file candidates', () => {
  it.each(extensionCases)('accepts .%s when MIME is missing', (extension) => {
    expect(isCandidate(`track.${extension}`, '')).toBe(true);
  });

  it.each(extensionCases)('accepts .%s through generic binary MIME fallback', (extension) => {
    expect(isCandidate(`TRACK.${extension.toUpperCase()}`, 'application/octet-stream')).toBe(true);
    expect(isCandidate(`track.${extension}`, 'binary/octet-stream')).toBe(true);
  });

  it('trusts audio MIME before the extension and ignores MIME parameters', () => {
    expect(isCandidate('track.unknown', 'audio/opus')).toBe(true);
    expect(isCandidate('track.bin', ' Audio/MP4; codecs=mp4a.40.2 ')).toBe(true);
  });

  it('lets legacy Ogg application MIME fall back to a recognized audio extension', () => {
    expect(isCandidate('track.oga', 'application/ogg')).toBe(true);
    expect(isCandidate('track.ogg', 'application/x-ogg; codecs=opus')).toBe(true);
    expect(resolveAudioMime('track.oga', 'application/ogg')).toBe('audio/ogg');
  });

  it('rejects unsupported or explicitly non-audio files', () => {
    expect(isCandidate('document.pdf', '')).toBe(false);
    expect(isCandidate('cover.png', 'image/png')).toBe(false);
    expect(isCandidate('renamed.mp3', 'application/pdf')).toBe(false);
    expect(isCandidate('mislabelled.m4a', 'video/mp4')).toBe(false);
    expect(isCandidate('movie.webm', 'video/webm')).toBe(false);
  });

  it.each([
    ['list.m3u', 'audio/x-mpegurl'],
    ['list.m3u', 'audio/mpegurl'],
    ['list.pls', 'audio/x-scpls'],
    ['track.wma', 'audio/x-ms-wma'],
    ['score.mid', 'audio/mid'],
    ['score.mid', 'Audio/MIDI; charset=binary'],
    ['track.ra', 'audio/x-pn-realaudio'],
  ])('rejects %s called %s, which no browser plays', (name, type) => {
    expect(isCandidate(name, type)).toBe(false);
  });

  it.each(['constructor', '__proto__'])(
    'does not recognize inherited .%s keys as audio extensions',
    (extension) => {
      const name = `notes.${extension}`;
      for (const type of ['', 'application/octet-stream']) {
        const file = new File(['plain text'], name, { type });
        expect(partitionAudioFileCandidates([file])).toEqual({ accepted: [], rejected: [file] });
        expect(resolveAudioMime(file.name, file.type)).toBe('');
        expect(stripRecognizedAudioFileExtension(file.name)).toBe(name);
      }
      expect(resolveAudioMime(name, ' audio/custom; codecs=test ')).toBe(
        'audio/custom; codecs=test',
      );
      expect(isCandidate(name, 'audio/custom')).toBe(true);
      expect(resolveAudioMime(`notes.${extension.toUpperCase()} `)).toBe('');
    },
  );

  it.each(extensionCases)('shares the .%s extension-to-MIME fallback', (extension, mime) => {
    expect(resolveAudioMime(`TRACK.${extension.toUpperCase()}`, '')).toBe(mime);
    expect(resolveAudioMime(`track.${extension}`, 'application/octet-stream')).toBe(mime);
  });

  it('strips only suffixes recognized by the shared audio extension table', () => {
    expect(stripRecognizedAudioFileExtension('archive.mix.FLAC')).toBe('archive.mix');
    expect(stripRecognizedAudioFileExtension('Version.2')).toBe('Version.2');
    expect(stripRecognizedAudioFileExtension('.mp3')).toBe('.mp3');
  });

  it('preserves a meaningful declared MIME', () => {
    expect(resolveAudioMime('track.mp3', ' audio/custom; codecs=test ')).toBe(
      'audio/custom; codecs=test',
    );
  });

  it('partitions candidates without changing order or duplicate entries', () => {
    const audio = new File(['a'], 'track.flac', { type: 'audio/flac' });
    const image = new File(['i'], 'cover.png', { type: 'image/png' });
    const fallback = new File(['b'], 'fallback.caf', { type: '' });

    expect(partitionAudioFileCandidates([audio, image, audio, fallback])).toEqual({
      accepted: [audio, audio, fallback],
      rejected: [image],
    });
  });

  it('keeps the native file-picker hint aligned with the fallback list', () => {
    expect(AUDIO_FILE_ACCEPT).toBe(
      '.mp3,.wav,.flac,.m4a,.aac,.ogg,.oga,.opus,.webm,.aif,.aiff,.caf,audio/*',
    );
  });
});
