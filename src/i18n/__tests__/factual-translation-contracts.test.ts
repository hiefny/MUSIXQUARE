import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

import {
  CLASSIC_RUNTIME_ASSETS,
  compileClassicRuntimeAsset,
} from '../../../scripts/classic-runtime-assets.ts';

import { APP_DICTIONARIES } from '../catalogs.ts';
import { LANGUAGE_OPTIONS, languageDirection, type LanguageCode } from '../locales.ts';
import { ONE_SENTENCE_UNDER_FIELD } from './helpers/one-sentence-under-field.ts';

type LandingDictionary = Record<string, Record<string, string>>;

const completedLanguageContracts = {
  en: [
    'supported browser',
    'supported browser',
    'computer',
    'sharing device',
    'volume',
    /frame|precis/i,
  ],
  ko: ['브라우저만 있으면', '지원되는 브라우저', '컴퓨터', '송신 중인 기기', '볼륨', /완벽|무오차/],
  ja: ['対応ブラウザ', '対応ブラウザ', 'パソコン', '共有元デバイス', '音量', /フレーム|正確/],
  'zh-hans': ['受支持浏览器', '受支持的浏览器', '电脑', '发起共享的设备', '音量', /帧|精准|准确/],
  'zh-hant': ['支援的瀏覽器', '支援的瀏覽器', '電腦', '發起分享的裝置', '音量', /幀|精準|準確/],
  es: [
    'navegador compatible',
    'navegadores compatibles',
    'computadoras',
    'dispositivo emisor',
    'volumen',
    /fotograma|precis/i,
  ],
  id: [
    'browser yang didukung',
    'browser yang didukung',
    'komputer',
    'perangkat pengirim',
    'volume',
    /frame|presisi|akurat/i,
  ],
  'pt-br': [
    'navegador compatível',
    'navegadores compatíveis',
    'computadores',
    'dispositivo transmissor',
    'volume',
    /quadro|precis/i,
  ],
  fr: [
    'navigateur compatible',
    'navigateurs compatibles',
    'ordinateur',
    'appareil émetteur',
    'volume',
    /image près|précis/i,
  ],
  de: [
    'unterstützten browser',
    'unterstützte browser',
    'computern',
    'sendenden geräts',
    'lautstärke',
    /bildgenau|framegenau|präzis/i,
  ],
  nl: [
    'ondersteunde browser',
    'ondersteunde browsers',
    'computers',
    'delende apparaat',
    'volume',
    /frame.?nauwkeurig|nauwkeurig/i,
  ],
  it: [
    'browser supportato',
    'browser supportati',
    'computer',
    'dispositivo che condivide',
    'volume',
    /fotogramm|precis/i,
  ],
  pl: [
    'obsługiwanej przeglądarki',
    'obsługiwane przeglądarki',
    'komputer',
    'urządzenia udostępniającego',
    'głośność',
    /klatk|dokładn/i,
  ],
  ru: [
    'поддерживаемым браузером',
    'поддерживаемые браузеры',
    'компьютер',
    'устройства-источника',
    'громкость',
    /покадров|кадр|точн/i,
  ],
  th: [
    'เบราว์เซอร์ที่รองรับ',
    'เบราว์เซอร์ที่รองรับ',
    'คอมพิวเตอร์',
    'เครื่องที่แชร์',
    'ลดเสียง',
    /เฟรม|แม่น|ละเอียด/i,
  ],
  tr: [
    'desteklenen bir tarayıcı',
    'desteklenen tarayıcılar',
    'bilgisayar',
    'paylaşan cihazın',
    'sesini',
    /kare|hassas|kesin/i,
  ],
  vi: [
    'trình duyệt được hỗ trợ',
    'trình duyệt được hỗ trợ',
    'máy tính',
    'thiết bị đang chia sẻ',
    'âm lượng',
    /khung hình|chính xác/i,
  ],
} as const;

async function loadLandingDictionary(): Promise<LandingDictionary> {
  const asset = CLASSIC_RUNTIME_ASSETS.find(
    (candidate) => candidate.outputPath === 'landing-i18n.js',
  );
  if (!asset) throw new Error('Classic landing i18n runtime is missing from the manifest.');
  const source = (await compileClassicRuntimeAsset(process.cwd(), asset)).code;
  const marker = /(\s+function normalizeSelection\(lang\) \{)/u;
  const windowObject: Record<string, unknown> = {};
  vm.runInNewContext(
    source.replace(marker, '\n    window.__landingI18n = i18n;\n    return;\n$1'),
    { window: windowObject },
  );
  return windowObject.__landingI18n as LandingDictionary;
}

function expectContains(value: string, fragment: string, context: string): void {
  expect(value.toLowerCase(), context).toContain(fragment.toLowerCase());
}

describe('completed translation factual contracts', () => {
  it('does not pin browser-update guidance to retired browser version floors', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      expect(dictionary['error.browser_update'], language).not.toMatch(
        /\biOS\b|\bChrome\b|15[.,]2|86\+/i,
      );
    }
  });

  it('keeps PRO join refusal copy translated and factual in every locale', () => {
    const english = APP_DICTIONARIES.en;
    const keys = [
      'pro.room_full',
      'pro.room_full_detail',
      'pro.join_rate_limited',
      'pro.join_rate_limited_later',
    ] as const;
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);

    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      // A PRO room seats 100 devices in total and keeps one of them for the
      // owner. No other number belongs in the capacity explanation.
      expect(dictionary['pro.room_full_detail'].match(/[0-9]+/gu), language).toEqual(['100']);
      expect(dictionary['pro.room_full'], language).toContain('PRO');
      // The detail is the line under pro.room_full, which already names the
      // PRO room, so it does not name it again. Owner decision 2026-11-03: the
      // shorter copy leaves no word alone on a line under the code.
      expect(dictionary['pro.room_full_detail'], language).not.toContain('PRO');
      // The wait is the server Retry-After in whole minutes; the fallback
      // has no number because the server did not provide one.
      expect(dictionary['pro.join_rate_limited'].match(/\{\{\w+\}\}/gu), language).toEqual([
        '{{count}}',
      ]);
      expect(dictionary['pro.join_rate_limited_later'], language).not.toMatch(/\{\{|[0-9]/u);
      if (language === 'en') continue;
      for (const key of keys) {
        expect(dictionary[key], `${language}.${key} English copy`).not.toBe(english[key]);
      }
    }

    expect(APP_DICTIONARIES.ko['pro.room_full']).toBe('PRO 방이 가득 찼어요');
    // Lines under a field: no final stop, one sentence per line.
    expect(APP_DICTIONARIES.ko['pro.room_full_detail']).toBe(
      '방 소유자를 포함해 100대까지 연결돼요\n한 자리는 항상 방 소유자를 위해 비워 둬요',
    );
    expect(english['pro.room_full_detail']).toBe(
      'Up to 100 devices, owner included\nThe owner always keeps one spot',
    );
    expect(APP_DICTIONARIES.ko['pro.join_rate_limited_later']).toBe(
      '입장 시도가 너무 많아요\n잠시 후 다시 시도해 주세요',
    );
    // Standard rooms keep their own host-inclusive capacity copy.
    expect(APP_DICTIONARIES.en['network.session_full_detail']).toBe(
      'This room already has the maximum of 100 connected devices, including the host.',
    );
  });

  it('says in every locale that a PRO room entry is still connecting to the server', () => {
    // The header loading bar from a PRO room entry until the room is usable
    // (owner request 2026-12-03): one short line in the locale's own word for
    // the server, ended the way the locale ends its other PRO progress lines.
    const key = 'pro.connecting_server';
    const dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>> =
      APP_DICTIONARIES;
    expect(dictionaries.ko?.[key]).toBe('서버와 연결 중...');
    expect(dictionaries.en?.[key]).toBe('Connecting to the server...');
    expect(Object.keys(dictionaries)).toHaveLength(42);

    for (const [language, dictionary] of Object.entries(dictionaries)) {
      const text = dictionary[key] ?? '';
      expect(text, `${language}.${key}`).not.toBe('');
      expect(text.trim(), `${language}.${key} spacing`).toBe(text);
      expect(text, `${language}.${key} one plain line`).not.toMatch(/[\r\n<>]|\{\{/u);
      expect(text, `${language}.${key} dash`).not.toMatch(/[–—]/u);
      const ellipsis = dictionary['pro.reconnecting']?.endsWith('…') ? '…' : '...';
      expect(text.endsWith(ellipsis), `${language}.${key} ends with ${ellipsis}`).toBe(true);
      if (language !== 'en') {
        expect(text, `${language}.${key} English copy`).not.toBe(dictionaries.en?.[key]);
      }
    }
  });

  it('gives the Standard wrong-password lockout its own copy in every locale', () => {
    const english = APP_DICTIONARIES.en;
    const keys = [
      'dialog.room_password_rate_limited',
      'dialog.room_password_rate_limited_later',
    ] as const;
    const commonPrefix = (left: string, right: string): string => {
      let index = 0;
      while (index < left.length && left[index] === right[index]) index += 1;
      return left.slice(0, index);
    };
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);

    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      // The wait is the Worker's retryAfterSeconds in whole minutes; the
      // fallback has no number because the Worker did not provide one.
      expect(
        dictionary['dialog.room_password_rate_limited'].match(/\{\{\w+\}\}/gu),
        language,
      ).toEqual(['{{count}}']);
      expect(dictionary['dialog.room_password_rate_limited_later'], language).not.toMatch(
        /\{\{|[0-9]/u,
      );
      // The lead says the password was wrong too often, not the PRO join
      // throttle's "too many join attempts".
      const standardLead = commonPrefix(
        dictionary['dialog.room_password_rate_limited'],
        dictionary['dialog.room_password_rate_limited_later'],
      );
      const proLead = commonPrefix(
        dictionary['pro.join_rate_limited'],
        dictionary['pro.join_rate_limited_later'],
      );
      expect(standardLead.trim().length, language).toBeGreaterThan(0);
      expect(dictionary['pro.join_rate_limited'], language).not.toContain(standardLead.trim());
      expect(dictionary['dialog.room_password_rate_limited'], language).not.toContain(
        proLead.trim(),
      );
      if (language === 'en') continue;
      for (const key of keys) {
        expect(dictionary[key], `${language}.${key} English copy`).not.toBe(english[key]);
      }
    }

    // Lines under the code field: no final stop, one sentence per line.
    expect(keys.map((key) => APP_DICTIONARIES.ko[key])).toEqual([
      '암호를 여러 번 틀렸어요\n{{count}}분 후에 다시 시도해 주세요',
      '암호를 여러 번 틀렸어요\n잠시 후 다시 시도해 주세요',
    ]);
    expect(keys.map((key) => english[key])).toEqual([
      'You entered the wrong password too many times\nTry again in {{count}} minutes',
      'You entered the wrong password too many times\nTry again in a little while',
    ]);
    // PRO join throttling keeps its own wording.
    expect(APP_DICTIONARIES.ko['pro.join_rate_limited']).toBe(
      '입장 시도가 너무 많아요\n{{count}}분 후에 다시 시도해 주세요',
    );
  });

  it('keeps Thai lines under a field as written and the zh and ar room-full detail in one sentence', () => {
    // Owner decision 2026-11-03: Thai marks a sentence with a space, so its
    // lines under a field stay as written until a Thai reader confirms where a
    // sentence ends. The Chinese and Arabic room-full details join both facts
    // in one sentence and keep it on one line. The room-full detail is still
    // the shorter copy, without PRO.
    const expected: Record<string, Record<string, string>> = {
      ar: {
        'pro.room_full_detail':
          'تتسع لما يصل إلى 100 جهاز، بما فيها جهاز مالك الغرفة، ويبقى مكان واحد محجوزًا له دائمًا',
      },
      th: {
        'dialog.room_password_rate_limited':
          'ใส่รหัสผ่านผิดหลายครั้งเกินไป โปรดลองอีกครั้งในอีก {{count}} นาที',
        'dialog.room_password_rate_limited_later': 'ใส่รหัสผ่านผิดหลายครั้งเกินไป โปรดลองอีกครั้งในภายหลัง',
        'pro.join_rate_limited': 'พยายามเข้าร่วมบ่อยเกินไป โปรดลองอีกครั้งในอีก {{count}} นาที',
        'pro.join_rate_limited_later': 'พยายามเข้าร่วมบ่อยเกินไป โปรดลองอีกครั้งในภายหลัง',
        'pro.room_full_detail':
          'รองรับอุปกรณ์ได้สูงสุด 100 เครื่องรวมเจ้าของห้อง และจะเว้นที่ไว้ให้เจ้าของห้องหนึ่งที่เสมอ',
      },
      'zh-hans': {
        'pro.room_full_detail': '最多可容纳 100 台设备（包括房主），并始终为房主保留一个位置',
      },
      'zh-hant': {
        'pro.room_full_detail': '最多可容納 100 台裝置（包含房主），且始終為房主保留一個位置',
      },
    };
    const pinned = Object.fromEntries(
      Object.entries(ONE_SENTENCE_UNDER_FIELD).map(([language, keys]) => [
        language,
        Object.fromEntries(
          [...keys]
            .sort()
            .map((key) => [
              key,
              (APP_DICTIONARIES as Record<string, Record<string, string>>)[language]![key],
            ]),
        ),
      ]),
    );
    expect(pinned).toEqual(expected);
  });

  it('keeps a refused room password to its first sentence in every locale', () => {
    // Owner decision 2026-11-03: a refused password is the red line under the
    // PIN boxes, under the dialog's own prompt. It keeps only the refusal (the
    // empty boxes already ask for a retry), cut from each locale's existing
    // copy rather than translated again.
    const keys = ['dialog.room_password_retry_msg', 'pro.pin_retry_message'] as const;
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      for (const key of keys) {
        const text = dictionary[key];
        expect(text.trim(), `${language}.${key}`).toBe(text);
        expect(text, `${language}.${key}`).not.toBe('');
        expect(text, `${language}.${key}`).not.toMatch(/\{\{|<|[0-9]/u);
        // It is not the prompt above the boxes.
        expect(text, `${language}.${key}`).not.toBe(dictionary['dialog.room_password_msg']);
        expect(text, `${language}.${key}`).not.toBe(dictionary['pro.pin_message']);
      }
    }
    expect(keys.map((key) => APP_DICTIONARIES.ko[key])).toEqual([
      '암호가 맞지 않아요',
      '암호가 맞지 않아요',
    ]);
    expect(keys.map((key) => APP_DICTIONARIES.en[key])).toEqual([
      'That password did not match',
      'That password did not match',
    ]);
    expect(keys.map((key) => APP_DICTIONARIES.th[key])).toEqual(['รหัสผ่านไม่ตรงกัน', 'รหัสผ่านไม่ถูกต้อง']);
    expect(keys.map((key) => APP_DICTIONARIES['zh-hans'][key])).toEqual([
      '密码不正确',
      '密码不正确',
    ]);
  });

  it('gives the update dialog an Apply action and one message per place in every locale', () => {
    const english = APP_DICTIONARIES.en;
    const messageKeys = [
      'dialog.sw_update_apply_msg',
      'dialog.sw_update_room_host_msg',
      'dialog.sw_update_room_guest_msg',
    ] as const;
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);

    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      // Owner decision 2026-10-17: the action names the result, not the reload.
      const apply = dictionary['dialog.sw_update_apply'];
      expect(apply.trim(), `${language} apply label`).toBe(apply);
      expect(apply, `${language} apply label`).not.toBe('');
      expect(apply, `${language} apply label`).not.toBe(dictionary['common.refresh']);
      // Every message opens with the same news as the existing update copy,
      // then says what applying does there: reload the page, reopen the room
      // (a host), or enter the room again (anyone else in a room). The update
      // copy is a line under the start-screen code, so it has no final stop
      // (owner decision 2026-11-03); the dialog message is body text and keeps
      // its own.
      const ready = dictionary['dialog.sw_update_msg'].split('\n')[0] ?? '';
      expect(ready, `${language} update line`).not.toMatch(/[.。．।۔]$/u);
      const consequences = new Set<string>();
      for (const key of messageKeys) {
        const lines = dictionary[key].split('\n');
        expect(lines, `${language}.${key} lines`).toHaveLength(2);
        expect(lines[0]?.replace(/[.。．।۔]$/u, ''), `${language}.${key} first line`).toBe(ready);
        const consequence = lines[1] ?? '';
        expect(consequence.trim(), `${language}.${key}`).toBe(consequence);
        expect(consequence, `${language}.${key}`).not.toBe('');
        expect(consequence, `${language}.${key}`).not.toMatch(/\{\{|<|[0-9]/u);
        consequences.add(consequence);
        if (language !== 'en') {
          expect(dictionary[key], `${language}.${key} English copy`).not.toBe(english[key]);
        }
      }
      expect(consequences.size, `${language} distinct consequences`).toBe(messageKeys.length);
    }

    // Owner-approved copy, 2026-10-17.
    expect([
      APP_DICTIONARIES.ko['dialog.sw_update_apply'],
      ...messageKeys.map((key) => APP_DICTIONARIES.ko[key]),
    ]).toEqual([
      '적용하기',
      '새 버전이 준비됐어요.\n적용하면 페이지를 새로고침해요.',
      '새 버전이 준비됐어요.\n적용하려면 방을 다시 열어야 해요.',
      '새 버전이 준비됐어요.\n적용하려면 방에 다시 입장해야 해요.',
    ]);
  });

  it('names the unit of both frequency defaults the same way in every locale', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      expect(dictionary['settings.default_120hz'].replace('120', '20'), language).toBe(
        dictionary['settings.default_20hz'],
      );
    }
  });

  it('keeps a number in front of its Latin unit in right-to-left sentences', () => {
    // Without the mark the number belongs to the sentence and "20 Hz" is drawn
    // "Hz 20". The same mark keeps 0% like the value beside it.
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      if (languageDirection(language as LanguageCode) !== 'rtl') continue;
      let amounts = 0;
      for (const [key, text] of Object.entries(dictionary)) {
        for (const match of text.matchAll(/(.?)(?<![\d.,])\d[\d.,]* (?:MB|GB|k?Hz)/gu)) {
          amounts += 1;
          expect(match[1], `${language}.${key}: ${match[0]}`).toBe('\u200e');
        }
      }
      expect(amounts, language).toBeGreaterThanOrEqual(10);
      expect(dictionary['settings.default_0pct'], language).toMatch(/\u200e0%$/u);
    }
  });

  it('names the arguments of a chat command in the language of the list', () => {
    const english = APP_DICTIONARIES.en;
    const keys = (Object.keys(english) as (keyof typeof english)[]).filter(
      (key) => key.startsWith('chat.cmd_u_') && /\[/u.test(english[key]),
    );
    for (const language of ['ar', 'fa', 'he', 'ur'] as const) {
      const dictionary = APP_DICTIONARIES[language];
      const words = (text: string) => text.replace(/^\/\w+/u, '').match(/[A-Za-z]+/gu) ?? [];
      for (const key of keys) {
        // Only what is typed as it stands may stay: on and off.
        const left = words(dictionary[key]).filter((word) => word !== 'on' && word !== 'off');
        expect(left, `${language}.${key}`).toEqual([]);
        expect(dictionary[key].split('['), `${language}.${key}`).toHaveLength(
          english[key].split('[').length,
        );
      }
      // The line under the list explains the word that the list shows.
      const participant = /\[.+\]/u.exec(dictionary['chat.cmd_u_kick'])![0];
      expect(dictionary['chat.cmd_help_target_hint'], language).toContain(participant);
    }
  });

  it('opens an Urdu device name with right-to-left text, not with the platform', () => {
    // The Connect tab takes the direction of the name from its first letter.
    for (const language of ['ar', 'fa', 'he', 'ur'] as const) {
      expect(APP_DICTIONARIES[language]['connect.device_label'], language).toMatch(
        /^(?:\p{Script=Arabic}|\p{Script=Hebrew}|\u200F)/u,
      );
    }
  });

  it('names the remote participants when it says who can listen after a failed upload', () => {
    // The first line speaks of the file only, so "they" would mean nobody here.
    const remoteParticipants = {
      ar: 'مشاركين عن بُعد',
      bg: 'Отдалечените участници',
      bn: 'দূর থেকে যুক্ত অংশগ্রহণকারীরা',
      cs: 'Vzdálení účastníci',
      da: 'Fjerndeltagere',
      el: 'Τα απομακρυσμένα μέλη',
      fa: 'شرکت‌کنندگان راه دور',
    } as const satisfies Partial<Record<LanguageCode, string>>;
    for (const [language, name] of Object.entries(remoteParticipants)) {
      const dictionary = APP_DICTIONARIES[language as keyof typeof remoteParticipants];
      for (const key of [
        'chat.remote_upload_limited_system_message',
        'chat.remote_upload_failed_system_message',
      ] as const) {
        const lines = dictionary[key].split('\n');
        expect(lines, `${language}.${key}`).toHaveLength(2);
        expect(lines[1], `${language}.${key}`).toContain(name);
      }
    }
  });

  it('gives the lazy-feature recovery dialog its own refresh copy in every locale', () => {
    const english = APP_DICTIONARIES.en;
    const titleKey = 'dialog.feature_refresh_title';
    const messageKey = 'dialog.feature_refresh_msg';
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);

    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const title = dictionary[titleKey];
      const message = dictionary[messageKey];
      for (const [key, text] of [
        [titleKey, title],
        [messageKey, message],
      ] as const) {
        // Plain dialog text: no placeholders, markup, or numbers.
        expect(text, `${language}.${key}`).not.toMatch(/\{\{|<|[0-9]/u);
        expect(text.trim(), `${language}.${key}`).toBe(text);
      }
      // The short title is one line; the message puts each of its two
      // sentences on its own line (owner decision 2026-10-15).
      expect(title, `${language}.${titleKey}`).not.toContain('\n');
      expect(message.split('\n'), `${language}.${messageKey} lines`).toHaveLength(2);
      // The message names the brand exactly once (it was updated); the short
      // title does not.
      expect(message.split('MUSIXQUARE'), `${language}.${messageKey}`).toHaveLength(2);
      expect(title, `${language}.${titleKey}`).not.toContain('MUSIXQUARE');
      // Distinct from the waiting-worker update dialog, which the recovery
      // dialog used to borrow.
      expect(title, `${language} title`).not.toBe(dictionary['dialog.sw_update_title']);
      expect(message, `${language} message`).not.toBe(dictionary['dialog.sw_update_msg']);
      // An RTL message that opened with the Latin brand would be laid out left
      // to right wherever it is rendered with dir="auto".
      if (languageDirection(language as LanguageCode) === 'rtl') {
        for (const text of [title, message]) {
          expect(text, `${language} opens with RTL script`).toMatch(
            /^(?:\p{Script=Arabic}|\p{Script=Hebrew}|\u200F)/u,
          );
        }
      }
      if (language === 'en') continue;
      expect(title, `${language}.${titleKey} English copy`).not.toBe(english[titleKey]);
      expect(message, `${language}.${messageKey} English copy`).not.toBe(english[messageKey]);
    }

    // The offline body is the network line of the entry screens as dialog text,
    // and the last line in a room says what the refresh costs there.
    const noteKeys = [
      'dialog.feature_refresh_room_host_note',
      'dialog.feature_refresh_room_guest_note',
    ] as const;
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const stop = /[.。।۔]$/u.exec(dictionary[messageKey])?.[0] ?? '';
      const offline = dictionary['dialog.feature_refresh_offline_msg'];
      expect(offline, `${language} offline body`).toBe(
        dictionary['error.network_issue']
          .split('\n')
          .map((line) => `${line}${stop}`)
          .join('\n'),
      );
      const notes = noteKeys.map((key) => dictionary[key]);
      expect(new Set(notes).size, `${language} room notes`).toBe(2);
      for (const note of notes) {
        expect(note, `${language} room note`).not.toMatch(/\{\{|<|[0-9]|\n/u);
        expect(note.trim(), `${language} room note`).toBe(note);
        expect(note.endsWith(stop), `${language} room note stop`).toBe(true);
        if (language !== 'en') {
          expect(noteKeys.map((key) => english[key])).not.toContain(note);
        }
      }
    }
    expect(noteKeys.map((key) => APP_DICTIONARIES.ko[key])).toEqual([
      '새로고침하면 방을 다시 열어야 해요.',
      '새로고침하면 방에 다시 입장해야 해요.',
    ]);

    // Owner's copy (2026-10-11). The message says the app was updated and
    // needs a refresh to keep working normally; it names no single feature.
    expect([APP_DICTIONARIES.ko[titleKey], APP_DICTIONARIES.ko[messageKey]]).toEqual([
      '새로고침이 필요해요',
      'MUSIXQUARE가 업데이트됐어요.\n정상적으로 사용하려면 새로고침이 필요해요.',
    ]);
    expect([english[titleKey], english[messageKey]]).toEqual([
      'Refresh needed',
      'MUSIXQUARE has been updated.\nRefresh to keep using it normally.',
    ]);
    // The regular update copy keeps one sentence per line, without final
    // stops: it is the line under the start-screen code (2026-11-03).
    expect([
      APP_DICTIONARIES.ko['dialog.sw_update_title'],
      APP_DICTIONARIES.ko['dialog.sw_update_msg'],
    ]).toEqual(['업데이트', '새 버전이 준비됐어요\n새로고침하면 업데이트가 적용돼요']);
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      expect(
        dictionary['dialog.sw_update_msg'].split('\n'),
        `${language} update lines`,
      ).toHaveLength(2);
    }
  });

  it('names the Connect and Settings tabs the way the bottom tabs show them', () => {
    // The short tab label is the word people look for, so the page title and
    // the guidance use it too. The sentences may inflect it, hence the stem.
    const stem = (label: string): string => [...label.toLowerCase()].slice(0, 4).join('');
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const connect = dictionary['nav.connect_compact'];
      const settings = stem(dictionary['nav.settings_compact']);
      expectContains(dictionary['nav.connect'], connect, `${language} Connect title`);
      expectContains(
        dictionary['settings.subtab.connect'],
        connect,
        `${language} Connect settings tab`,
      );
      expectContains(dictionary['nav.settings'], settings, `${language} Settings title`);
      for (const key of ['setup.change_later', 'player.play_speakers_html'] as const) {
        expectContains(dictionary[key], settings, `${language}.${key}`);
      }
    }
    expect(APP_DICTIONARIES.ja['nav.playlist']).toBe(APP_DICTIONARIES.ja['nav.playlist_compact']);
  });

  it('quotes the Sync button in the introduction by the word the button shows', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const quoted = /[“„«]([^”“»]+)[”“»]/u.exec(dictionary['setup.play_together_desc_html'])?.[1];
      if (quoted) expect(quoted, language).toBe(dictionary['player.sync_compact']);
      expect(dictionary['player.syncing_compact'], `${language} while syncing`).not.toBe(
        dictionary['player.sync_compact'],
      );
    }
  });

  it('shows the word Language in the language setting title, so a wrong pick can be undone', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      expectContains(dictionary['settings.language'], 'Language', language);
    }
  });

  it('says "device" once when it asks to remove a device whose name says it', () => {
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const noun = dictionary['connect.device_label'].split(/[\s:]/u)[0]?.toLowerCase();
      if (!noun || noun.includes('{{')) continue;
      expect(dictionary['connect.kick_message'].toLowerCase(), language).not.toContain(noun);
    }
  });

  it('calls a track by one word in the playlist window and the PRO upload lines', () => {
    const words = {
      ru: 'материал',
      pl: 'materiał',
      vi: 'mục',
      th: 'รายการ',
      tr: 'medya',
      'zh-hans': '媒体项',
      'zh-hant': '項',
    } as const;
    // Here the sentence about a switched playlist names the upload instead.
    const namesTheUpload = new Set(['ru', 'pl', 'tr']);
    for (const [language, word] of Object.entries(words)) {
      const dictionary = APP_DICTIONARIES[language as LanguageCode];
      for (const key of [
        'playlist.slot_tracks',
        'playlist.slots_subtitle',
        'pro.upload.room_capacity',
        'pro.upload.playlist_switched',
        'pro.upload.batch_progress',
        'pro.upload.batch_failed_title',
        'pro.upload.batch_failed_message',
      ] as const) {
        if (key === 'pro.upload.playlist_switched' && namesTheUpload.has(language)) continue;
        expectContains(dictionary[key], word, `${language}.${key}`);
      }
    }
  });

  it('does not call a long track a large file when it plays from the stream', () => {
    // The length and the channels choose that engine, so the file itself can be small.
    const fileSize = {
      ko: /용량|파일/u,
      en: /\bfile\b/iu,
      bg: /файл/iu,
      da: /\bfil/iu,
      hu: /fájl/iu,
      ro: /fișier/iu,
      vi: /dung lượng|tệp/iu,
      'zh-hans': /文件/u,
      'zh-hant': /檔案/u,
    } as const;
    for (const [language, pattern] of Object.entries(fileSize)) {
      const dictionary = APP_DICTIONARIES[language as LanguageCode];
      expect(dictionary['chat.large_track_playback_system_message'], language).not.toMatch(pattern);
    }
  });

  it('tells a new upload from the Retry button in the same window', () => {
    // Retry sends only the files that can still succeed, so the advice for the
    // others must not sound like that button.
    const buttonWords = {
      de: 'wiederhol',
      el: 'επαν',
      nl: 'opnieuw',
      pl: 'ponów',
      ru: 'повтор',
      uk: 'повтор',
    } as const;
    for (const [language, word] of Object.entries(buttonWords)) {
      const dictionary = APP_DICTIONARIES[language as LanguageCode];
      expect(dictionary['common.retry'].toLowerCase(), language).toContain(word);
      for (const key of ['pro.upload.playlist_switched', 'pro.upload.retry_unavailable'] as const) {
        expect(dictionary[key].toLowerCase(), `${language}.${key}`).not.toContain(word);
      }
    }
  });

  it('tells what makes Retry work after an upload that met a full room', () => {
    /** Everything after the first sentence. Thai puts a space and "please" between them. */
    const advice = (text: string) => /(?:[.。।۔]| (?=โปรด))(.+)$/u.exec(text)?.[1]?.trim();
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const deleteAndRetry = advice(dictionary['pro.upload.quota_exceeded']);
      expect(deleteAndRetry, language).toBeTruthy();
      expect(advice(dictionary['pro.upload.playlist_full']), language).toBe(deleteAndRetry);
      expect(advice(dictionary['pro.upload.room_capacity']), language).toBe(deleteAndRetry);
      const waitAndRetry = advice(dictionary['pro.upload.pending_limit']);
      expect(waitAndRetry, language).toBeTruthy();
      expect(advice(dictionary['pro.upload.room_state_limit']), language).toBe(waitAndRetry);
    }
  });

  it('names the effects on the About page the way the app settings do', async () => {
    for (const [language, landing] of Object.entries(await loadLandingDictionary())) {
      expectContains(
        landing['sync.effects_value'],
        APP_DICTIONARIES[language as LanguageCode]['settings.virtual_effects_title'],
        language,
      );
    }
  });

  it('keeps supported-browser, synchronization, and system-audio claims factual', async () => {
    const dictionaries = await loadLandingDictionary();
    expect(Object.keys(dictionaries).sort()).toEqual(
      LANGUAGE_OPTIONS.map(({ code }) => code).sort(),
    );

    for (const [language, dictionary] of Object.entries(dictionaries)) {
      expect(dictionary['code.lead'], `${language}.code.lead`).not.toMatch(/\bPRO\b/iu);
      expect(dictionary['sync.lead'], `${language}.sync.lead`).not.toMatch(/\bPRO\b/iu);
      expect(dictionary['sync.transport_value'], `${language}.sync.transport_value`).not.toMatch(
        /\bPRO\b/iu,
      );
      expect(dictionary['sync.transport_value'], language).toContain('WebRTC');
      expect(
        `${dictionary['sync.h2']} ${dictionary['sync.lead']} ${dictionary['sync.video_value']}`,
        `${language} unsupported synchronization guarantee`,
      ).not.toMatch(
        /frame[- ]?perfect|sample[- ]?accurate|zero[- ]?latency|perfect(?:ly)? synchronized/iu,
      );
      expect(dictionary['standin.feature_value'], `${language}.standin.feature_value`).toContain(
        'Beta',
      );
      // The consumer copy describes direct versus remote/relayed sharing without
      // internal routing names. Runtime duration coverage lives in system-capture-stop.test.ts.
      for (const token of ['Beta', 'Chromium']) {
        expect(dictionary['standin.caveat'], `${language}.standin.caveat ${token}`).toContain(
          token,
        );
      }
      // Device and duration limits are deliberately written as inflected number words in many
      // locales (Arabic even uses a dual noun form), so ASCII-digit matching would reject the
      // more natural translation. Their semantic values are covered by the reviewed locale
      // contracts while the browser requirement and Beta label stay machine-verifiable here.
    }

    for (const [language, contract] of Object.entries(completedLanguageContracts)) {
      const dictionary = dictionaries[language];
      const [codeBrowser, reachBrowser, computer, sharingDevice, volume, exaggeratedSync] =
        contract;

      expectContains(dictionary['code.lead'], codeBrowser, `${language}.code.lead`);
      expectContains(
        dictionary['remote.reach_value'],
        reachBrowser,
        `${language}.remote.reach_value`,
      );
      expect(dictionary['code.lead'], `${language}.code.lead`).not.toMatch(/\bPRO\b/iu);
      expect(dictionary['sync.lead'], `${language}.sync.lead`).not.toMatch(/\bPRO\b/iu);
      expect(dictionary['sync.transport_value'], `${language}.sync.transport_value`).not.toMatch(
        /\bPRO\b/iu,
      );
      expect(dictionary['sync.transport_value'], language).toContain('WebRTC');
      expect(
        `${dictionary['sync.h2']} ${dictionary['sync.video_value']}`,
        `${language} sync precision claim`,
      ).not.toMatch(exaggeratedSync);
      expectContains(
        dictionary['standin.platform_value'],
        computer,
        `${language}.standin.platform_value`,
      );
      expectContains(
        dictionary['standin.caveat'],
        sharingDevice,
        `${language}.standin.caveat sharing device`,
      );
      expectContains(dictionary['standin.caveat'], volume, `${language}.standin.caveat volume`);
    }
  });
});
