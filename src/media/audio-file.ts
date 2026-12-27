/**
 * Fast, decode-free classification for local audio-file candidates.
 *
 * A positive result means only that a file is worth passing to the browser's
 * native audio decoder. Codec/container support is still decided by
 * decodeAudioData at load time.
 */

import { isUnplayableAudioType } from './unplayable-audio.ts';
import { isAudioOnlyWebm } from './webm-tracks.ts';

const AUDIO_MIME_BY_EXTENSION: Readonly<Record<string, string>> = Object.freeze({
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  webm: 'audio/webm',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  caf: 'audio/x-caf',
});

const GENERIC_BINARY_MIME_ESSENCES = new Set([
  'application/octet-stream',
  'binary/octet-stream',
  // These legacy container labels do not tell us whether the payload is
  // audio. Let a recognized audio filename provide the more useful hint.
  'application/ogg',
  'application/x-ogg',
]);

export const AUDIO_FILE_ACCEPT = `${Object.keys(AUDIO_MIME_BY_EXTENSION)
  .map((ext) => `.${ext}`)
  .join(',')},audio/*`;

function mimeEssence(mime?: string): string {
  return typeof mime === 'string' ? (mime.split(';', 1)[0]?.trim().toLowerCase() ?? '') : '';
}

function filenameExtension(filename: string): string {
  return /\.([^.\\/]+)$/.exec(filename.trim().toLowerCase())?.[1] ?? '';
}

function audioMimeForExtension(extension: string): string {
  const mime = Object.prototype.hasOwnProperty.call(AUDIO_MIME_BY_EXTENSION, extension)
    ? AUDIO_MIME_BY_EXTENSION[extension]
    : '';
  return typeof mime === 'string' ? mime : '';
}

function inferAudioMimeFromFilename(filename: string): string {
  return audioMimeForExtension(filenameExtension(filename));
}

export function stripRecognizedAudioFileExtension(filename: string): string {
  const match = /\.([^.\\/]+)$/.exec(filename);
  if (!match || !audioMimeForExtension(match[1]!.toLowerCase())) return filename;
  return filename.slice(0, -match[0].length) || filename;
}

export function resolveAudioMime(filename: string, mime?: string): string {
  return meaningfulDeclaredMime(mime) || inferAudioMimeFromFilename(filename);
}

export function meaningfulDeclaredMime(mime?: string): string {
  const declared = typeof mime === 'string' ? mime.trim() : '';
  const essence = mimeEssence(declared);
  if (essence && !GENERIC_BINARY_MIME_ESSENCES.has(essence)) return declared;
  return '';
}

function isAudioFileCandidate(file: Pick<File, 'name' | 'type'>): boolean {
  const essence = mimeEssence(file.type);
  if (essence.startsWith('audio/')) return !isUnplayableAudioType(essence);
  if (essence && !GENERIC_BINARY_MIME_ESSENCES.has(essence)) return false;
  return inferAudioMimeFromFilename(file.name) !== '';
}

function labelledAsAudio(file: File): File {
  return new File([file], file.name, {
    type: inferAudioMimeFromFilename(file.name),
    lastModified: file.lastModified,
  });
}

/**
 * Browsers name the type of a chosen file from its extension alone: every
 * .webm is video/webm, and Firefox calls every .ogg video/ogg. Give such a
 * file its audio type, so that this device and the ones it reaches read the
 * same label. A .webm with a video track keeps the video label. Only .webm
 * files have to be read; everything else is answered at once.
 */
export function resolveContainerLabels(files: ArrayLike<File>): File[] | Promise<File[]> {
  const resolved = Array.from(files, (file) =>
    mimeEssence(file.type) === 'video/ogg' && inferAudioMimeFromFilename(file.name)
      ? labelledAsAudio(file)
      : file,
  );
  const isUnreadWebm = (file: File): boolean =>
    mimeEssence(file.type) === 'video/webm' && inferAudioMimeFromFilename(file.name) !== '';
  if (!resolved.some(isUnreadWebm)) return resolved;
  return Promise.all(
    resolved.map(async (file) =>
      isUnreadWebm(file) && (await isAudioOnlyWebm(file).catch(() => false))
        ? labelledAsAudio(file)
        : file,
    ),
  );
}

export function partitionAudioFileCandidates(files: ArrayLike<File>): {
  accepted: File[];
  rejected: File[];
} {
  const accepted: File[] = [];
  const rejected: File[] = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    if (!file) continue;
    (isAudioFileCandidate(file) ? accepted : rejected).push(file);
  }
  return { accepted, rejected };
}
