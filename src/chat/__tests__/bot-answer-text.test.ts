/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BOT_ANSWER_TEXTS,
  botAnswer,
  readBotAnswer,
  type BotAnswerCode,
} from '../../../cloudflare/pro-bot-answers.ts';
import { proBotInternalsForTests } from '../../../cloudflare/pro-bot.ts';
import { APP_DICTIONARIES } from '../../i18n/catalogs.ts';
import { setLanguageMode, t } from '../../i18n/index.ts';
import { localizeBotAnswer } from '../bot-answer-text.ts';

const CODES = Object.keys(BOT_ANSWER_TEXTS) as BotAnswerCode[];

async function useLanguage(language: keyof typeof APP_DICTIONARIES): Promise<void> {
  setLanguageMode(language);
  const loaded = APP_DICTIONARIES[language]['chat.bot_paused'];
  await vi.waitFor(() => expect(t('chat.bot_paused')).toBe(loaded));
}

describe('BOT answers in the language of the device', () => {
  afterEach(() => useLanguage('en'));

  it.each(CODES)('reads back what the Workers write for %s', (code) => {
    for (const request of ['지워줘', 'remove it', '全部削除して']) {
      const language = request === '지워줘' ? 'ko' : 'en';
      for (const number of [1, 12]) {
        const text = botAnswer(request, code, number, 2);
        expect(text).not.toMatch(/[{}]/u);
        const usesNumber = BOT_ANSWER_TEXTS[code][language].includes('{n}');
        expect(readBotAnswer(text)).toEqual({
          language,
          parts: [{ code, number: usesNumber ? number : 0 }],
        });
      }
    }
  });

  it('words an answer in the app language and leaves the words of the model alone', async () => {
    await useLanguage('ja');
    expect(localizeBotAnswer('Playlist cleared.')).toBe('プレイリストを空にしました');
    expect(localizeBotAnswer('트랙 3개를 삭제했어요.')).toBe('トラックを3件削除しました');
    expect(localizeBotAnswer(botAnswer('play', 'playing_track_in_playlist', 34, 2))).toBe(
      'トラック34を再生します',
    );
    expect(localizeBotAnswer('Repeat all is on. Shuffle is off.')).toBe(
      '全トラックのリピートが有効です\nシャッフルは無効です',
    );
    for (const text of ['Playback paused. Anything else?', 'Jazz began in New Orleans.', '']) {
      expect(localizeBotAnswer(text)).toBe(text);
    }

    expect(localizeBotAnswer('Playback control permission required.')).toBe(
      '再生操作権限が必要です',
    );

    await useLanguage('en');
    const english = botAnswer('play', 'playing_track_in_playlist', 34, 2);
    expect(localizeBotAnswer(english)).toBe(english);
    expect(localizeBotAnswer('일시정지했어요.')).toBe('Playback paused');
    expect(localizeBotAnswer('재생 중인 미디어가 없어요.')).toBe('No media playing');
    expect(localizeBotAnswer('마지막 미디어가 끝났어요.')).toBe('The last media item has ended');
  });

  it('shows the help after a refused deletion in the app language, with both of its sentences', async () => {
    const { normalizePlanForExecution } = proBotInternalsForTests;
    const plan = { intent: 'remove_items', queueItemIds: ['a'], answer: 'ok' };
    await useLanguage('ja');
    for (const request of ['첫눈 발라드 지워줘', 'remove the Drake one']) {
      const help = normalizePlanForExecution(request, plan).answer ?? '';
      expect(localizeBotAnswer(help), request).toBe(
        `${t('chat.bot_remove_by_number')}\n${t('chat.bot_clear_hint')}`,
      );
      // A playlist that does not play cannot be cleared by voice.
      const other = normalizePlanForExecution(request, plan, false).answer ?? '';
      expect(localizeBotAnswer(other), request).toBe(t('chat.bot_remove_by_number'));
    }
    expect(localizeBotAnswer(normalizePlanForExecution('add nothing', plan).answer ?? '')).toBe(
      t('chat.bot_not_run'),
    );
  });

  it('suggests only a request that BOT understands, in every language', () => {
    const { explicitlyRequestsQueueClear } = proBotInternalsForTests;
    const quoted = (text: string) =>
      [...text.matchAll(/["“「]([^"”」]+)["”」]/gu)].map((match) => match[1] ?? '');
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      // Owner decision 2026-12-29: these answers are one short sentence.
      expect(quoted(dictionary['chat.bot_not_run']), language).toEqual([]);
      expect(quoted(dictionary['chat.bot_remove_by_number']), language).toEqual([]);
      const [clear = ''] = quoted(dictionary['chat.bot_clear_hint']);
      expect(explicitlyRequestsQueueClear(clear), `${language}: ${clear}`).toBe(true);
    }
  });
});
