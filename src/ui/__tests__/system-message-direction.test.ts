/**
 * @vitest-environment jsdom
 *
 * A notice in the chat reads in the direction of the app's language, also when
 * it opens with a name or a word in another script. Names, track titles and
 * commands keep their own direction inside it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { getAvailableCommands, executeCommand, parseCommand } from '../../chat/commands.ts';
import { announceSystemMessageLocally } from '../../chat/protocol.ts';
import { announceTracksAddedLocally } from '../../chat/queue-events.ts';
import { getDisplayedLanguage, setLanguageMode, t } from '../../i18n/index.ts';
import { addSystemChatMessage, upsertBotChatMessage } from '../chat-render.ts';

const RTL_LANGUAGES = ['ar', 'fa', 'he', 'ur'] as const;

async function switchLanguage(code: string): Promise<void> {
  setLanguageMode(code);
  await vi.waitFor(() => expect(getDisplayedLanguage()).toBe(code));
}

function lastText(): HTMLElement {
  return [...document.querySelectorAll<HTMLElement>('#chat-messages .chat-text')].at(-1)!;
}

function isolated(element: HTMLElement): string[] {
  return [...element.querySelectorAll('bdi')].map((part) => part.textContent ?? '');
}

describe('chat notices in right-to-left languages', () => {
  beforeEach(() => {
    resetState();
    bus.clear();
    document.body.innerHTML = '<div id="chat-messages"></div>';
    bus.on('chat:system-message', (text, options) => addSystemChatMessage(text, options));
  });

  afterEach(async () => {
    clearAllManagedTimers();
    bus.clear();
    await switchLanguage('en');
  });

  it.each(RTL_LANGUAGES)(
    'reads a notice that opens with a Latin name in %s order',
    async (code) => {
      await switchLanguage(code);
      announceSystemMessageLocally('chat.tracks_added_named', {
        name: 'HOST',
        count: 3,
        title: '1. Track (Live)',
      });

      expect(lastText().dir).toBe('rtl');
      expect(isolated(lastText()).sort()).toEqual(['1. Track (Live)', 'HOST']);
      // Copied text holds no invisible marks.
      expect(lastText().textContent).toBe(
        t('chat.tracks_added_named', { name: 'HOST', count: 3, title: '1. Track (Live)' }),
      );
    },
  );

  it('keeps the order when the row of one person counts another file', async () => {
    await switchLanguage('ar');
    announceTracksAddedLocally('HOST', 1, '99 Tracks.mp3');
    announceTracksAddedLocally('HOST', 1, 'Second.mp3');

    expect(document.querySelectorAll('#chat-messages .chat-text')).toHaveLength(1);
    expect(isolated(lastText()).sort()).toEqual(['99 Tracks', 'HOST']);
    expect(lastText().textContent).toBe(
      t('chat.tracks_added_named', { name: 'HOST', count: 2, title: '99 Tracks' }),
    );
  });

  it('keeps a left-to-right notice in order when it opens with an Arabic name', async () => {
    await switchLanguage('ko');
    announceSystemMessageLocally('chat.peer_connected', { name: 'سارة' });
    expect(lastText().dir).toBe('ltr');
    expect(isolated(lastText())).toEqual(['سارة']);
  });

  it.each(RTL_LANGUAGES)(
    'keeps the slash of a command and the # of a number first in %s',
    async (code) => {
      await switchLanguage(code);
      setState('network.appRole', 'host');

      executeCommand(parseCommand('/help')!);
      const help = isolated(lastText());
      const usages = getAvailableCommands()
        .map(({ usage }) => usage)
        .filter((usage) => usage !== t('chat.cmd_u_help'));
      expect(help).toEqual(expect.arrayContaining([...usages, '/users', '#1']));

      executeCommand(parseCommand('/kick')!);
      expect(isolated(lastText())).toEqual([t('chat.cmd_u_kick')]);
      executeCommand(parseCommand('/kick #7')!);
      expect(isolated(lastText())).toEqual(['#7']);
      executeCommand(parseCommand('/unknowncommand')!);
      expect(isolated(lastText())).toEqual(['/unknowncommand']);
    },
  );

  it('keeps the untranslated debug text left to right', async () => {
    await switchLanguage('ar');
    addSystemChatMessage('SYSTEM DEBUG INFO\n[App] 1', { heading: true, dir: 'ltr' });
    expect(lastText().dir).toBe('ltr');
  });

  it.each(['fa', 'he', 'ur'] as const)(
    'gives a fixed BOT reply in %s a right-to-left first letter',
    async (code) => {
      await switchLanguage(code);
      upsertBotChatMessage('request-1', 'typing');
      upsertBotChatMessage('request-1', 'complete', t('chat.bot_failed'));
      // dir="auto" reads the direction from the first strong character.
      expect(lastText().dir).toBe('auto');
      expect(lastText().textContent).toMatch(/^\u200f/u);
    },
  );
});
