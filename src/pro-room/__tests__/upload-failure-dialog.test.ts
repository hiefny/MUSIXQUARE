import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { APP_DICTIONARIES, type TranslationDictionary } from '../../i18n/catalogs.ts';
import { PRO_ROOM_MAX_ASSET_BYTES } from '../contracts.ts';
import {
  describeProRoomUploadFailures,
  resolveProRoomUploadFailureDialog,
} from '../upload-failure-dialog.ts';

/** A file name as a dialog line shows it: apart from the direction of the UI's text. */
const line = (name: string) => `\u2068${name}\u2069`;

/** Each failure's reason key, which stands above the file name. */
function reasonKey(code: string | null, size: number, retryable: boolean): string {
  const [reason, ...names] = describeProRoomUploadFailures(
    [{ name: 'track.wav', size, code, retryable }],
    (key) => key,
  );
  expect(names).toEqual([line('track.wav')]);
  return reason ?? '';
}

const REASONS = [
  ['PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID', PRO_ROOM_MAX_ASSET_BYTES + 1, false, 'file_too_large'],
  ['PRO_ROOM_MEDIA_UPLOAD_SIZE_INVALID', 0, false, 'empty_file'],
  ['ROOM_QUOTA_EXCEEDED', 4, true, 'quota_exceeded'],
  ['PRO_ROOM_PLAYLIST_LIMIT_REACHED', 4, true, 'playlist_full'],
  ['PLAYLIST_CAPACITY_EXCEEDED', 4, true, 'playlist_full'],
  ['REQUEST_TOO_LARGE', 4, true, 'playlist_full'],
  ['ROOM_STATE_CAPACITY_EXCEEDED', 4, true, 'room_state_limit'],
  ['ASSET_CAPACITY_EXCEEDED', 4, true, 'room_capacity'],
  ['RESERVATION_CAPACITY_EXCEEDED', 4, true, 'pending_limit'],
  ['PRO_ROOM_PLAYLIST_SWITCHED', 4, false, 'playlist_switched'],
  ['PERMISSION_REQUIRED', 4, false, 'permission_required'],
  ['CAPABILITY_REQUIRED', 4, false, 'permission_required'],
  ['ADMINISTRATOR_REQUIRED', 4, false, 'permission_required'],
  ['RESERVATION_OWNER_REQUIRED', 4, false, 'permission_required'],
  ['ASSET_NOT_FOUND', 4, false, 'retry_unavailable'],
  ['ASSET_NOT_READY', 4, false, 'retry_unavailable'],
  ['UPLOAD_MISMATCH', 4, false, 'retry_unavailable'],
  ['UPLOAD_INCOMPLETE', 4, false, 'retry_unavailable'],
  ['PRO_ROOM_MEDIA_COMPLETE_MISMATCH', 4, false, 'retry_unavailable'],
  ['SERVICE_MAINTENANCE', 4, true, 'maintenance'],
  ['PRO_ROOM_MEDIA_UPLOAD_NETWORK', 4, true, 'failed_retryable'],
  [null, 4, true, 'failed_retryable'],
] as const;

const REASON_KEYS = [...new Set(REASONS.map(([, , , reason]) => `pro.upload.${reason}`))];

// A dialog sentence ends with its locale's full stop; Thai separates
// sentences with a space and has no final mark.
const SENTENCE_END_RE = /[.。．।۔!?！？]$/u;

describe('PRO upload failure file names', () => {
  it('names a decomposed (NFD) file composed (NFC), as its upload row does', () => {
    for (const name of ['밤의 드라이브.mp3', 'Fête.mp3']) {
      const decomposed = name.normalize('NFD');
      expect(decomposed).not.toBe(name);
      const lines = describeProRoomUploadFailures(
        [{ name: decomposed, size: 4, code: null, retryable: true }],
        (key) => key,
      );
      expect(lines.at(-1)).toBe(line(name));
    }
  });

  it('keeps the order inside a name that starts with a number or a bracket in a right-to-left UI', () => {
    const names = ['01 - Song.mp3', '01. My Song (live).mp3', '(Remix) Song.mp3'];
    expect(
      describeProRoomUploadFailures(
        names.map((name) => ({ name, size: 4, code: null, retryable: true })),
        (key) => key,
      ),
    ).toEqual([
      'pro.upload.failed_retryable',
      '\u206801 - Song.mp3\u2069',
      '\u206801. My Song (live).mp3\u2069',
      '\u2068(Remix) Song.mp3\u2069',
    ]);
  });
});

describe('PRO upload failure lines', () => {
  const translate = (key: string) => key;
  const failure = (name: string, code: string | null) => ({
    name,
    size: 4,
    code,
    retryable: code === null,
  });

  it('says a reason that several files share once, above all of their names', () => {
    expect(
      describeProRoomUploadFailures(
        [
          failure('1.wav', 'ROOM_QUOTA_EXCEEDED'),
          failure('2.wav', null),
          // Three codes, one sentence.
          failure('3.wav', 'PLAYLIST_CAPACITY_EXCEEDED'),
          failure('4.wav', 'ROOM_QUOTA_EXCEEDED'),
          failure('5.wav', 'PRO_ROOM_PLAYLIST_LIMIT_REACHED'),
          failure('4.wav', 'ROOM_QUOTA_EXCEEDED'),
        ],
        translate,
        ['6 of 9'],
      ),
    ).toEqual([
      '6 of 9',
      '',
      'pro.upload.quota_exceeded',
      line('1.wav'),
      line('4.wav'),
      line('4.wav'),
      '',
      // One file has the form of several, in the place of its turn.
      'pro.upload.failed_retryable',
      line('2.wav'),
      '',
      'pro.upload.playlist_full',
      line('3.wav'),
      line('5.wav'),
    ]);
  });

  it('puts the reason above the name while every reason differs', () => {
    expect(
      describeProRoomUploadFailures(
        [failure('1.wav', 'ROOM_QUOTA_EXCEEDED'), failure('2.wav', null)],
        translate,
      ),
    ).toEqual([
      'pro.upload.quota_exceeded',
      line('1.wav'),
      '',
      'pro.upload.failed_retryable',
      line('2.wav'),
    ]);
  });

  it('starts with the reason when nothing stands above it', () => {
    expect(
      describeProRoomUploadFailures([failure('1.wav', null), failure('2.wav', null)], translate),
    ).toEqual(['pro.upload.failed_retryable', line('1.wav'), line('2.wav')]);
  });
});

describe('PRO upload failure reasons', () => {
  it.each(REASONS)(
    'explains %s (size %s) with its own dialog sentence',
    (code, size, retryable, reason) => {
      expect(reasonKey(code, size, retryable)).toBe(`pro.upload.${reason}`);
    },
  );

  it('names only failure codes that the PRO client or Worker produces', () => {
    const source = readFileSync(resolve('src/pro-room/upload-failure-dialog.ts'), 'utf8');
    const codes = [...source.matchAll(/'([A-Z][A-Z0-9_]+)'/gu)].map((match) => match[1]!);
    // Codes without their own sentence fall back to the retryable/terminal
    // default, so the mapping does not name them.
    const defaulted = new Set<string | null>([
      null,
      'PRO_ROOM_MEDIA_COMPLETE_MISMATCH',
      'PRO_ROOM_MEDIA_UPLOAD_NETWORK',
    ]);
    expect(new Set(codes)).toEqual(
      new Set(REASONS.map(([code]) => code).filter((code) => !defaulted.has(code))),
    );
    const producers = [
      'cloudflare/pro-room-worker.ts',
      'cloudflare/service-maintenance.ts',
      'src/pro-room/api.ts',
      'src/pro-room/media-transfer.ts',
      'src/pro-room/playlist-state-manager.ts',
      'src/pro-room/upload-queue.ts',
    ]
      .map((path) => readFileSync(resolve(path), 'utf8'))
      .join('\n');
    const unproduced = codes.filter(
      (code) =>
        !new RegExp(
          `(?:Error|errorResponse)\\(\\s*'${code}'|\\berror: '${code}'|\\? '[A-Z_]+'\\s*: '${code}'`,
          'u',
        ).test(producers),
    );
    expect(unproduced).toEqual([]);
  });

  it('lists every reason as one dialog sentence in each locale', () => {
    const violations: string[] = [];
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const byKey = dictionary as TranslationDictionary;
      // The locale's own existing dialog reason sets its final punctuation.
      const ends = SENTENCE_END_RE.test(byKey['pro.upload.failed_retryable']!);
      for (const key of REASON_KEYS) {
        const text = byKey[key];
        if (typeof text !== 'string') {
          violations.push(`${language}.${key}: missing`);
          continue;
        }
        if (text.includes('\n')) violations.push(`${language}.${key}: line break`);
        if (SENTENCE_END_RE.test(text) !== ends) {
          violations.push(`${language}.${key}: final punctuation`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('words every reason so that it fits one file and several', () => {
    // "this file", "the file", "this track" or "this upload" would be wrong
    // above a list of names.
    const single = {
      en: /\b(?:this|the) (?:file|track)\b|\bthis upload\b/iu,
      ko: /이 (?:파일|트랙|업로드)/u,
      ja: /この(?:ファイル|トラック|アップロード)/u,
      de: /\bdiese[rn]? (?:Datei|Titel|Upload)\b|\bdie Datei\b/iu,
      fr: /\b(?:ce|cette|cet) (?:fichier|piste|envoi)\b|\ble fichier\b/iu,
      es: /\best[ae] (?:archivo|pista|subida)\b|\bel archivo\b/iu,
      ru: /эт(?:от|ого|у) (?:файл|трек|загрузк)|выберите файл/iu,
      'zh-hans': /[此该](?:文件|曲目|次上传)/u,
    } as const;
    const violations: string[] = [];
    for (const [language, pattern] of Object.entries(single)) {
      const dictionary: TranslationDictionary = APP_DICTIONARIES[language as keyof typeof single];
      for (const key of REASON_KEYS) {
        if (pattern.test(dictionary[key]!)) violations.push(`${language}.${key}`);
      }
    }
    expect(violations).toEqual([]);
  });
});

function createQueue() {
  return {
    retryFailedBatch: vi.fn(() => true),
    dismissFailedBatch: vi.fn(() => true),
  };
}

describe('PRO upload failure dialog ownership', () => {
  it('treats the single close button as dismissal when no failed file is retryable', async () => {
    const queue = createQueue();
    await resolveProRoomUploadFailureDialog({
      queue,
      batchId: 'batch-1',
      canRetry: false,
      show: async () => ({ action: 'ok' }),
      isCurrent: () => true,
      explainDropped: vi.fn(),
      reportPresentationFailure: vi.fn(),
    });
    expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
  });

  it.each(['fallback', 'superseded', 'close'])(
    'releases the hidden failed batch when the dialog resolves programmatically as %s',
    async (action) => {
      const queue = createQueue();

      await resolveProRoomUploadFailureDialog({
        queue,
        batchId: 'batch-1',
        show: async () => ({ action }),
        isCurrent: () => true,
        explainDropped: vi.fn(),
        reportPresentationFailure: vi.fn(),
      });

      expect(queue.retryFailedBatch).not.toHaveBeenCalled();
      expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
    },
  );

  it('reports presentation rejection and releases the hidden failed batch', async () => {
    const queue = createQueue();
    const error = new Error('dialog host unavailable');
    const reportPresentationFailure = vi.fn();

    await resolveProRoomUploadFailureDialog({
      queue,
      batchId: 'batch-1',
      show: async () => Promise.reject(error),
      isCurrent: () => true,
      explainDropped: vi.fn(),
      reportPresentationFailure,
    });

    expect(reportPresentationFailure).toHaveBeenCalledWith(error);
    expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
  });

  it('contains a presentation reporter failure without blocking batch cleanup', async () => {
    const queue = createQueue();

    await expect(
      resolveProRoomUploadFailureDialog({
        queue,
        batchId: 'batch-1',
        show: async () => Promise.reject(new Error('dialog host unavailable')),
        isCurrent: () => true,
        explainDropped: vi.fn(),
        reportPresentationFailure: () => {
          throw new Error('logger unavailable');
        },
      }),
    ).resolves.toBeUndefined();

    expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
  });

  it.each(['secondary', 'back'])(
    'dismisses the failed batch only after the explicit %s action',
    async (action) => {
      const queue = createQueue();

      await resolveProRoomUploadFailureDialog({
        queue,
        batchId: 'batch-1',
        show: async () => ({ action }),
        isCurrent: () => true,
        explainDropped: vi.fn(),
        reportPresentationFailure: vi.fn(),
      });

      expect(queue.dismissFailedBatch).toHaveBeenCalledWith('batch-1');
      expect(queue.retryFailedBatch).not.toHaveBeenCalled();
    },
  );

  it('retries only while the room keeps the files, and explains a Retry that comes too late', async () => {
    const explainDropped = vi.fn();
    const currentQueue = createQueue();
    const staleQueue = createQueue();

    await resolveProRoomUploadFailureDialog({
      queue: currentQueue,
      batchId: 'batch-current',
      show: async () => ({ action: 'ok' }),
      isCurrent: () => true,
      explainDropped,
      reportPresentationFailure: vi.fn(),
    });
    expect(explainDropped).not.toHaveBeenCalled();
    await resolveProRoomUploadFailureDialog({
      queue: staleQueue,
      batchId: 'batch-stale',
      show: async () => ({ action: 'ok' }),
      isCurrent: () => false,
      explainDropped,
      reportPresentationFailure: vi.fn(),
    });
    expect(explainDropped).toHaveBeenCalledOnce();

    expect(currentQueue.retryFailedBatch).toHaveBeenCalledWith('batch-current');
    expect(currentQueue.dismissFailedBatch).not.toHaveBeenCalled();
    expect(staleQueue.retryFailedBatch).not.toHaveBeenCalled();
    expect(staleQueue.dismissFailedBatch).toHaveBeenCalledWith('batch-stale');
  });
});
