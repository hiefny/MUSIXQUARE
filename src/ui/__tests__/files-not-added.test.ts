/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_DICTIONARIES, type TranslationDictionary } from '../../i18n/catalogs.ts';
import { closeDialog } from '../dialog.ts';
import {
  fileNotAddedSections,
  filesNotAdded,
  showFilesNotAdded,
  type FileNotAdded,
  type FileNotAddedReason,
} from '../files-not-added.ts';

const REASONS = Object.keys(APP_DICTIONARIES.ko).filter(
  (key) => key.startsWith('dialog.files_not_added.') && key !== 'dialog.files_not_added.title',
);

/** A file name as the window shows it: apart from the direction of the UI's text. */
const line = (name: string) => `\u2068${name}\u2069`;
const file = (name: string, reason: FileNotAddedReason): FileNotAdded => ({ name, reason });

describe('the reasons and the file names under them', () => {
  it('says a reason that several files share once, above all of their names', () => {
    expect(
      fileNotAddedSections([
        file('1.wav', 'storageFull'),
        file('2.wav', 'interrupted'),
        file('3.wav', 'playlistFull'),
        file('4.wav', 'storageFull'),
        file('4.wav', 'storageFull'),
      ]),
    ).toEqual([
      {
        heading: 'Not enough PRO room storage',
        lines: [line('1.wav'), line('4.wav'), line('4.wav')],
      },
      { heading: 'Upload interrupted', lines: [line('2.wav')] },
      { heading: 'Playlist full', lines: [line('3.wav')] },
    ]);
  });

  it('names a decomposed (NFD) file composed (NFC), as its upload row does', () => {
    for (const name of ['밤의 드라이브.mp3', 'Fête.mp3']) {
      const decomposed = name.normalize('NFD');
      expect(decomposed).not.toBe(name);
      expect(fileNotAddedSections([file(decomposed, 'empty')])[0]!.lines).toEqual([line(name)]);
    }
  });

  it('keeps the order inside a name that starts with a number or a bracket in a right-to-left UI', () => {
    const names = ['01 - Song.mp3', '01. My Song (live).mp3', '(Remix) Song.mp3'];
    expect(fileNotAddedSections(names.map((name) => file(name, 'interrupted')))[0]!.lines).toEqual([
      '\u206801 - Song.mp3\u2069',
      '\u206801. My Song (live).mp3\u2069',
      '\u2068(Remix) Song.mp3\u2069',
    ]);
  });

  it('gives a whole selection one reason', () => {
    expect(filesNotAdded([new File([], 'a.png'), { name: 'Folder' }], 'unsupported')).toEqual([
      file('a.png', 'unsupported'),
      file('Folder', 'unsupported'),
    ]);
  });
});

describe('the reasons in every language', () => {
  const each = (visit: (language: string, texts: TranslationDictionary) => string[]) =>
    Object.entries(APP_DICTIONARIES).flatMap(([language, texts]) => visit(language, texts));

  it('is a short heading on one line without a final mark', () => {
    expect(REASONS).toHaveLength(15);
    expect(
      each((language, texts) =>
        REASONS.filter((key) => {
          const text = texts[key] ?? '';
          return (
            !text ||
            text !== text.trim() ||
            /[\n:：]|[.,。．،।۔!?！？]$/u.test(text) ||
            text.length > 44
          );
        }).map((key) => `${language}.${key}: ${texts[key]}`),
      ),
    ).toEqual([]);
  });

  it('gives every reason words of its own', () => {
    expect(
      each((language, texts) =>
        new Set(REASONS.map((key) => texts[key])).size === REASONS.length ? [] : [language],
      ),
    ).toEqual([]);
  });

  it('leaves the count to the title', () => {
    expect(
      each((language, texts) => [
        ...(texts['dialog.files_not_added.title']!.split('{{count}}').length === 2
          ? []
          : [`${language}.title`]),
        ...REASONS.filter((key) => texts[key]!.includes('{{')).map((key) => `${language}.${key}`),
      ]),
    ).toEqual([]);
  });
});

describe('the window', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <div id="dialog-overlay" aria-hidden="true">
        <div role="dialog" aria-labelledby="dialog-title">
          <h2 id="dialog-title"></h2>
          <div class="dialog-message" id="dialog-message"></div>
          <button id="btn-dialog-secondary" hidden></button>
          <button id="btn-dialog-ok"></button>
          <button id="btn-dialog-link" hidden></button>
        </div>
      </div>`;
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const byId = (id: string) => document.getElementById(id) as HTMLButtonElement;

  it('counts the files in the title and sets each reason above its names', async () => {
    const closed = showFilesNotAdded([
      file('cover.png', 'unsupported'),
      file('<b>live</b>.flac', 'tooLarge'),
      file('words.pdf', 'unsupported'),
    ]);
    const message = byId('dialog-message');
    expect(byId('dialog-title').textContent).toBe("3 files couldn't be added");
    expect(message.textContent).toBe(
      `Unsupported format\n${line('cover.png')}\n${line('words.pdf')}\n\nOver 200 MB\n${line('<b>live</b>.flac')}`,
    );
    expect([...message.querySelectorAll('strong')].map((heading) => heading.textContent)).toEqual([
      'Unsupported format',
      'Over 200 MB',
    ]);
    expect(message.querySelector('b')).toBeNull();
    expect(byId('btn-dialog-ok').textContent).toBe('Close');
    expect(byId('btn-dialog-secondary').hidden).toBe(true);
    closeDialog('ok');
    await expect(closed).resolves.toEqual({ action: 'ok' });
  });

  it('offers to try again beside Close only when that can help', async () => {
    const closed = showFilesNotAdded([file('1.wav', 'interrupted')], { canRetry: true });
    expect(byId('dialog-title').textContent).toBe("1 file couldn't be added");
    expect(byId('btn-dialog-ok').textContent).toBe('Retry');
    expect(byId('btn-dialog-secondary').hidden).toBe(false);
    expect(byId('btn-dialog-secondary').textContent).toBe('Close');
    closeDialog('secondary');
    await expect(closed).resolves.toEqual({ action: 'secondary' });
  });
});
