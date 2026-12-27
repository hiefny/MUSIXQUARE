/**
 * Audio types that no supported browser can play: playlist files, which name
 * other files, MIDI scores, Windows Media and RealAudio. The app and both
 * Workers of the Developer API refuse them. Keep the list to types that can
 * never play: anything unfamiliar still goes to the decoder.
 */
const UNPLAYABLE_AUDIO_MIME_ESSENCES: ReadonlySet<string> = new Set([
  'audio/mpegurl',
  'audio/x-mpegurl',
  'audio/scpls',
  'audio/x-scpls',
  'audio/mid',
  'audio/midi',
  'audio/x-mid',
  'audio/x-midi',
  'audio/x-ms-wma',
  'audio/x-ms-wax',
  'audio/x-realaudio',
  'audio/x-pn-realaudio',
  'audio/vnd.rn-realaudio',
]);

/** `essence` is a lower-case type without parameters. */
export function isUnplayableAudioType(essence: string): boolean {
  return UNPLAYABLE_AUDIO_MIME_ESSENCES.has(essence);
}
