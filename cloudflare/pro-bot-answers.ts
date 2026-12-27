/**
 * What BOT says itself, in the two languages the Workers write.
 *
 * The text is what the room stores and what every device receives, so it is also
 * how a device knows which answer it is: an exact match is shown in the language
 * of that device (src/chat/bot-answer-text.ts), and an answer the model wrote, or
 * a text of another version, is shown as it came. `{n}` is a count or a position,
 * `{s}` the plural s that goes with it and `{p}` the number of a playlist.
 */
export const BOT_ANSWER_TEXTS = {
  not_run: {
    ko: '요청을 실행하지 않았어요. "재즈 두 트랙 추가해줘"나 "다음 트랙 틀어줘"처럼 말해 보세요.',
    en: 'I did not run that action. Try a request like "add two jazz tracks" or "play the next track".',
  },
  no_results: {
    ko: '맞는 트랙을 찾지 못했어요. 제목과 가수를 함께 적어 주세요.',
    en: 'No matching track found. Include both the title and the artist.',
  },
  media_permission: {
    ko: '미디어 관리 권한이 필요해요.',
    en: 'Media management permission required.',
  },
  playback_permission: {
    ko: '재생 제어 권한이 필요해요.',
    en: 'Playback control permission required.',
  },
  playlist_full: { ko: '재생목록이 가득 찼어요.', en: 'The playlist is full.' },
  no_tracks: { ko: '재생할 트랙이 없어요.', en: 'No tracks to play.' },
  nothing_playing: { ko: '재생 중인 미디어가 없어요.', en: 'No media playing.' },
  list_ended: { ko: '마지막 미디어가 끝났어요.', en: 'The last media item has ended.' },
  remove_by_number: {
    ko: '일부 트랙만 지우려면 번호로 알려 주세요. "3번 트랙 지워줘"처럼 말하면 돼요.',
    en: 'To remove only some tracks, tell me their numbers, for example "remove track 3".',
  },
  clear_hint: {
    ko: '모두 지우려면 "재생목록 비워줘"라고 말해 주세요.',
    en: 'To remove all of them, say "clear the playlist".',
  },
  track_missing: {
    ko: '재생목록에 해당 순번의 트랙이 없어요.',
    en: 'That track number is not in the playlist.',
  },
  track_missing_in_playlist: {
    ko: '재생목록 {p}에 해당 순번의 트랙이 없어요.',
    en: 'That track number is not in playlist {p}.',
  },
  playlist_missing: {
    ko: '해당 재생목록을 찾을 수 없어요.',
    en: 'That playlist is not available.',
  },
  removed: { ko: '트랙 {n}개를 삭제했어요.', en: 'Removed {n} track{s}.' },
  cleared: {
    ko: '트랙 {n}개를 삭제해 재생목록을 비웠어요.',
    en: 'Cleared the playlist and removed {n} track{s}.',
  },
  list_empty: { ko: '재생목록이 이미 비어 있어요.', en: 'The playlist was already empty.' },
  playing: { ko: '재생할게요.', en: 'Starting playback.' },
  playing_track: { ko: '{n}번 트랙을 재생할게요.', en: 'Playing track {n}.' },
  playing_track_in_playlist: {
    ko: '재생목록 {p}의 {n}번 트랙을 재생할게요.',
    en: 'Playing track {n} of playlist {p}.',
  },
  playing_item: {
    ko: '플레이리스트의 {n}번째 영상을 재생할게요.',
    en: 'Playing item {n} in the playlist.',
  },
  paused: { ko: '일시정지했어요.', en: 'Playback paused.' },
  next: { ko: '다음 트랙으로 넘길게요.', en: 'Skipping to the next track.' },
  shuffle_on: { ko: '셔플 재생이 켜졌어요.', en: 'Shuffle is on.' },
  shuffle_off: { ko: '셔플 재생이 꺼졌어요.', en: 'Shuffle is off.' },
  repeat_all: { ko: '전체 반복 재생이 켜졌어요.', en: 'Repeat all is on.' },
  repeat_one: { ko: '현재 트랙 반복 재생이 켜졌어요.', en: 'Repeat current track is on.' },
  repeat_off: { ko: '반복 재생이 꺼졌어요.', en: 'Repeat is off.' },
  treble_on: { ko: '가상 트레블이 켜졌어요.', en: 'Virtual treble is on.' },
  treble_off: { ko: '가상 트레블이 꺼졌어요.', en: 'Virtual treble is off.' },
} as const satisfies Record<string, { ko: string; en: string }>;

export type BotAnswerCode = keyof typeof BOT_ANSWER_TEXTS;

/** The answer in the language of the request: Korean or, for all others, English. */
export function botAnswer(
  request: string,
  code: BotAnswerCode,
  number = 0,
  playlistNumber = 0,
): string {
  return BOT_ANSWER_TEXTS[code][/[\uAC00-\uD7AF]/u.test(request) ? 'ko' : 'en']
    .replace('{n}', String(number))
    .replace('{s}', number === 1 ? '' : 's')
    .replace('{p}', String(playlistNumber));
}

interface BotAnswerPart {
  code: BotAnswerCode;
  number: number;
}

/** The answers a text consists of, or null when it holds anything else. */
export function readBotAnswer(
  text: string,
): { language: 'ko' | 'en'; parts: BotAnswerPart[] } | null {
  for (const language of ['ko', 'en'] as const) {
    const parts: BotAnswerPart[] = [];
    let rest = text;
    while (rest) {
      const first = readFirstBotAnswer(rest, language);
      if (!first) break;
      parts.push(first.part);
      rest = rest.slice(first.length);
    }
    if (!rest && parts.length > 0) return { language, parts };
  }
  return null;
}

function readFirstBotAnswer(
  text: string,
  language: 'ko' | 'en',
): { part: BotAnswerPart; length: number } | null {
  for (const code of Object.keys(BOT_ANSWER_TEXTS) as BotAnswerCode[]) {
    const pattern = BOT_ANSWER_TEXTS[code][language]
      .replace(/[.*+?^$()|[\]\\]/gu, '\\$&')
      .replace('{n}', '(?<n>\\d{1,5})')
      .replace('{s}', 's?')
      .replace('{p}', '\\d{1,5}');
    const match = new RegExp(`^${pattern}(?: |$)`, 'u').exec(text);
    if (match) {
      return { part: { code, number: Number(match.groups?.n ?? 0) }, length: match[0].length };
    }
  }
  return null;
}
