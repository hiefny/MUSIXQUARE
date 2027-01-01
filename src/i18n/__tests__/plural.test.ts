/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PLURAL_PARAM_BY_KEY, pluralMessagesForTests as PLURAL_MESSAGES } from '../plural.ts';

async function loadTranslator(language: string) {
  vi.resetModules();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  Object.defineProperty(navigator, 'languages', {
    value: [language],
    configurable: true,
  });
  Object.defineProperty(navigator, 'language', {
    value: language,
    configurable: true,
  });

  const i18n = await import('../index.ts');
  await i18n.initI18n();
  return i18n.t;
}

describe('count-sensitive translations', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('registers every audited count-sensitive message', () => {
    expect(Object.keys(PLURAL_PARAM_BY_KEY)).toHaveLength(24);
  });

  it('uses natural English singular and plural copy for all count-sensitive messages', async () => {
    const t = await loadTranslator('en-US');

    const cases = [
      ['connect.device_list', { count: 1 }, '1 Connected Device'],
      ['connect.device_list', { count: 2 }, '2 Connected Devices'],
      ['connect.administrator_list', { count: 1 }, '1 Administrator'],
      ['connect.administrator_list', { count: 2 }, '2 Administrators'],
      [
        'demo.session_body_connected',
        { count: 1 },
        '1 device is connected right now.\nSet a role for this device.',
      ],
      [
        'demo.session_body_connected',
        { count: 2 },
        '2 devices are connected right now.\nSet a role for each device.',
      ],
      ['chat.cmd_slowmode_on', { sec: 1 }, 'Slow mode: 1 second between messages'],
      ['chat.cmd_slowmode_on', { sec: 2 }, 'Slow mode: 2 seconds between messages'],
      ['chat.cmd_slowmode_wait', { sec: 1 }, 'Wait 1 second before sending'],
      ['chat.cmd_slowmode_wait', { sec: 2 }, 'Wait 2 seconds before sending'],
      ['toast.added_tracks', { count: 1 }, '1 track added'],
      ['toast.added_tracks', { count: 2 }, '2 tracks added'],
      ['chat.peers_connected', { count: 1 }, '1 person joined'],
      ['chat.peers_connected', { count: 12 }, '12 people joined'],
      ['chat.peers_disconnected', { count: 1 }, '1 person left'],
      ['chat.peers_disconnected', { count: 12 }, '12 people left'],
      ['toast.devices_disconnected', { count: 1 }, '1 device disconnected'],
      ['toast.devices_disconnected', { count: 12 }, '12 devices disconnected'],
      ['toast.deleted_tracks', { count: 1 }, 'Deleted 1 track'],
      ['toast.deleted_tracks', { count: 2 }, 'Deleted 2 tracks'],
      ['chat.tracks_added', { name: 'Alex', count: 1 }, 'Alex added 1 track'],
      ['chat.tracks_added', { name: 'Alex', count: 2 }, 'Alex added 2 tracks'],
      [
        'chat.tracks_added_named',
        { name: 'Alex', count: 1, title: 'First' },
        'Alex added 1 track, including First',
      ],
      [
        'chat.tracks_added_named',
        { name: 'Alex', count: 2, title: 'First' },
        'Alex added 2 tracks, including First',
      ],
      ['dialog.file_drop.message', { count: 1 }, 'Add 1 file?'],
      ['dialog.file_drop.message', { count: 2 }, 'Add 2 files?'],
      ['dialog.file_drop.supported_message', { count: 1 }, 'Add 1 supported file?'],
      ['dialog.file_drop.supported_message', { count: 2 }, 'Add 2 supported files?'],
      ['dialog.files_not_added.title', { count: 1 }, "1 file couldn't be added"],
      ['dialog.files_not_added.title', { count: 2 }, "2 files couldn't be added"],
      ['pro.join_rate_limited', { count: 1 }, 'Too many join attempts\nTry again in 1 minute'],
      ['pro.join_rate_limited', { count: 10 }, 'Too many join attempts\nTry again in 10 minutes'],
      [
        'dialog.room_password_rate_limited',
        { count: 1 },
        'You entered the wrong password too many times\nTry again in 1 minute',
      ],
      [
        'dialog.room_password_rate_limited',
        { count: 10 },
        'You entered the wrong password too many times\nTry again in 10 minutes',
      ],
    ] as const;

    for (const [key, params, expected] of cases) {
      expect(t(key, params)).toBe(expected);
    }
  });

  it('selects Russian one, few and many forms, including compound counts', async () => {
    const t = await loadTranslator('ru-RU');

    expect(t('dialog.file_drop.message', { count: 1 })).toBe('Добавить 1 файл?');
    expect(t('dialog.file_drop.message', { count: 2 })).toBe('Добавить 2 файла?');
    expect(t('dialog.file_drop.message', { count: 5 })).toBe('Добавить 5 файлов?');
    expect(t('dialog.file_drop.message', { count: 11 })).toBe('Добавить 11 файлов?');
    expect(t('dialog.file_drop.message', { count: 14 })).toBe('Добавить 14 файлов?');
    expect(t('dialog.file_drop.message', { count: 21 })).toBe('Добавить 21 файл?');
    expect(t('dialog.file_drop.message', { count: 22 })).toBe('Добавить 22 файла?');
    expect(t('dialog.file_drop.message', { count: 25 })).toBe('Добавить 25 файлов?');

    expect(t('toast.added_tracks', { count: 1 })).toBe('Добавлен 1 материал');
    expect(t('toast.added_tracks', { count: 2 })).toBe('Добавлено 2 материала');
    expect(t('toast.added_tracks', { count: 5 })).toBe('Добавлено 5 материалов');
    expect(t('toast.deleted_tracks', { count: 1 })).toBe('Удалён 1 материал');
    expect(t('toast.deleted_tracks', { count: 2 })).toBe('Удалено 2 материала');
    expect(t('toast.deleted_tracks', { count: 5 })).toBe('Удалено 5 материалов');
    expect(t('toast.deleted_tracks', { count: 21 })).toBe('Удалён 21 материал');

    expect(t('connect.administrator_list', { count: 1 })).toBe('1 администратор');
    expect(t('connect.administrator_list', { count: 2 })).toBe('2 администратора');
    expect(t('connect.administrator_list', { count: 5 })).toBe('5 администраторов');
    expect(t('connect.administrator_list', { count: 11 })).toBe('11 администраторов');
    expect(t('connect.administrator_list', { count: 21 })).toBe('21 администратор');

    expect(t('chat.tracks_added', { name: 'Alex', count: 1 })).toBe('Добавлен 1 материал (Alex)');
    expect(t('chat.tracks_added', { name: 'Alex', count: 2 })).toBe('Добавлено 2 материала (Alex)');
    expect(t('chat.tracks_added', { name: 'Alex', count: 11 })).toBe(
      'Добавлено 11 материалов (Alex)',
    );
    expect(t('chat.tracks_added', { name: 'Alex', count: 21 })).toBe('Добавлен 21 материал (Alex)');
  });

  it('selects Polish one, few and many forms using Polish cardinal rules', async () => {
    const t = await loadTranslator('pl-PL');

    expect(t('toast.added_tracks', { count: 1 })).toBe('Dodano 1 materiał');
    expect(t('toast.added_tracks', { count: 2 })).toBe('Dodano 2 materiały');
    expect(t('toast.added_tracks', { count: 5 })).toBe('Dodano 5 materiałów');
    expect(t('toast.added_tracks', { count: 12 })).toBe('Dodano 12 materiałów');
    expect(t('toast.added_tracks', { count: 14 })).toBe('Dodano 14 materiałów');
    expect(t('toast.added_tracks', { count: 21 })).toBe('Dodano 21 materiałów');
    expect(t('toast.added_tracks', { count: 22 })).toBe('Dodano 22 materiały');
    expect(t('toast.added_tracks', { count: 25 })).toBe('Dodano 25 materiałów');
    expect(t('toast.deleted_tracks', { count: 1 })).toBe('Usunięto 1 materiał');
    expect(t('toast.deleted_tracks', { count: 22 })).toBe('Usunięto 22 materiały');
    expect(t('toast.deleted_tracks', { count: 25 })).toBe('Usunięto 25 materiałów');

    expect(t('chat.tracks_added', { name: 'Alex', count: 1 })).toBe('Alex: dodano 1 materiał');
    expect(t('chat.tracks_added', { name: 'Alex', count: 2 })).toBe('Alex: dodano 2 materiały');
    expect(t('chat.tracks_added', { name: 'Alex', count: 12 })).toBe('Alex: dodano 12 materiałów');
    expect(t('dialog.file_drop.supported_message', { count: 21 })).toBe(
      'Dodać 21 obsługiwanych plików?',
    );
    expect(t('dialog.files_not_added.title', { count: 1 })).toBe('Nie udało się dodać 1 pliku');
    expect(t('dialog.files_not_added.title', { count: 22 })).toBe('Nie udało się dodać 22 plików');
  });

  it('uses Romanian singular, few fallback, and de-bearing other forms at numeric boundaries', async () => {
    const t = await loadTranslator('ro-RO');

    expect(t('connect.device_list', { count: 0 })).toBe('0 dispozitive conectate');
    expect(t('connect.device_list', { count: 1 })).toBe('1 dispozitiv conectat');
    expect(t('connect.device_list', { count: 2 })).toBe('2 dispozitive conectate');
    expect(t('connect.device_list', { count: 19 })).toBe('19 dispozitive conectate');
    expect(t('connect.device_list', { count: 20 })).toBe('20 de dispozitive conectate');
    expect(t('connect.device_list', { count: 21 })).toBe('21 de dispozitive conectate');
    expect(t('connect.device_list', { count: 100 })).toBe('100 de dispozitive conectate');
    expect(t('connect.device_list', { count: 101 })).toBe('101 dispozitive conectate');
    expect(t('connect.device_list', { count: 119 })).toBe('119 dispozitive conectate');
    expect(t('connect.device_list', { count: 120 })).toBe('120 de dispozitive conectate');

    expect(t('chat.cmd_slowmode_wait', { sec: 1 })).toBe('Așteaptă 1 secundă înainte de a trimite');
    expect(t('chat.cmd_slowmode_wait', { sec: 2 })).toBe('Așteaptă 2 secunde înainte de a trimite');
    expect(t('chat.cmd_slowmode_wait', { sec: 20 })).toBe(
      'Așteaptă 20 de secunde înainte de a trimite',
    );
    expect(t('chat.tracks_added_named', { name: 'Alex', count: 20, title: 'Prima' })).toBe(
      'Alex a adăugat 20 de piste, inclusiv Prima',
    );

    // The singular has its own form; twenty and up take the "de" plural.
    expect(t('toast.deleted_tracks', { count: 1 })).toBe('1 pistă ștearsă');
    expect(t('toast.deleted_tracks', { count: 20 })).toBe('20 de piste șterse');
    expect(t('dialog.files_not_added.title', { count: 2 })).toBe(
      '2 fișiere nu au putut fi adăugate',
    );
    expect(t('dialog.files_not_added.title', { count: 20 })).toBe(
      '20 de fișiere nu au putut fi adăugate',
    );
  });

  it('selects Arabic zero, one, two, few, many, and other forms without losing placeholders', async () => {
    const t = await loadTranslator('ar-SA');

    expect(t('dialog.file_drop.message', { count: 0 })).toBe('هل تريد إضافة 0 من الملفات؟');
    expect(t('dialog.file_drop.message', { count: 1 })).toBe('هل تريد إضافة 1 ملف؟');
    expect(t('dialog.file_drop.message', { count: 2 })).toBe('هل تريد إضافة ملفين؟');
    expect(t('dialog.file_drop.message', { count: 3 })).toBe('هل تريد إضافة 3 ملفات؟');
    expect(t('dialog.file_drop.message', { count: 11 })).toBe('هل تريد إضافة 11 ملفًا؟');
    expect(t('dialog.file_drop.message', { count: 100 })).toBe('هل تريد إضافة 100 من الملفات؟');
    expect(t('chat.tracks_added_named', { name: 'ليلى', count: 2, title: 'الأولى' })).toBe(
      'أضاف ليلى مقطعين، منهما الأولى',
    );
  });

  it('writes one Gujarati or Punjabi track or file as a sentence, not as a count label', async () => {
    const gu = await loadTranslator('gu-IN');
    expect(gu('toast.added_tracks', { count: 1 })).toBe('1 ટ્રૅક ઉમેર્યો');
    expect(gu('dialog.file_drop.message', { count: 1 })).toBe('1 ફાઇલ ઉમેરવી છે?');
    const pa = await loadTranslator('pa-IN');
    expect(pa('toast.added_tracks', { count: 1 })).toBe('1 ਟਰੈਕ ਜੋੜਿਆ ਗਿਆ');
    expect(pa('dialog.file_drop.message', { count: 1 })).toBe('1 ਫ਼ਾਈਲ ਜੋੜਨੀ ਹੈ?');
  });

  it('reads naturally with one BOT track and one listening hour', async () => {
    const ptBr = await loadTranslator('pt-BR');
    expect(ptBr('chat.bot_added_tracks', { count: 1 })).toBe('Faixas adicionadas pelo BOT: 1');
    const hi = await loadTranslator('hi-IN');
    expect(hi('account.stats_hours_minutes_value', { hours: 1, minutes: 5 })).toBe('1 घं. 5 मि.');
    const ur = await loadTranslator('ur-PK');
    expect(ur('account.stats_hours_minutes_value', { hours: 1, minutes: 5 })).toBe('1 گھنٹہ 5 منٹ');
    expect(ur('account.stats_hours_minutes_value', { hours: 2, minutes: 5 })).toBe('2 گھنٹے 5 منٹ');
  });

  it('uses singular copy in Urdu, Hebrew, and Nordic locales while retaining neutral fallbacks', async () => {
    // Swedish and Norwegian "spår"/"spor" do not change, so they show the
    // singular on a noun that does.
    const cases = [
      ['ur-PK', 'toast.deleted_tracks', '1 ٹریک حذف ہوا', '2 ٹریک حذف ہوئے'],
      ['he-IL', 'toast.deleted_tracks', 'נמחקה 1 רצועה', 'נמחקו 2 רצועות'],
      ['sv-SE', 'dialog.file_drop.message', 'Lägg till 1 fil?', 'Lägg till 2 filer?'],
      ['da-DK', 'toast.deleted_tracks', '1 nummer blev slettet', '2 numre blev slettet'],
      ['nb-NO', 'dialog.file_drop.message', 'Vil du legge til 1 fil?', 'Vil du legge til 2 filer?'],
      ['fi-FI', 'toast.deleted_tracks', 'Poistettiin 1 kappale', 'Poistettiin 2 kappaletta'],
    ] as const;

    for (const [locale, key, singular, plural] of cases) {
      const t = await loadTranslator(locale);
      expect(t(key, { count: 1 }), locale).toBe(singular);
      expect(t(key, { count: 2 }), locale).toBe(plural);
    }
  });

  it('keeps invariant Korean counter copy for both singular and plural counts', async () => {
    const t = await loadTranslator('ko-KR');

    expect(t('dialog.file_drop.message', { count: 1 })).toBe('파일 1개를 추가할까요?');
    expect(t('dialog.file_drop.message', { count: 5 })).toBe('파일 5개를 추가할까요?');
  });

  it('inflects the PRO join wait in minutes across plural systems', async () => {
    const cases = [
      ['ko-KR', 1, '입장 시도가 너무 많아요\n1분 후에 다시 시도해 주세요'],
      ['ko-KR', 10, '입장 시도가 너무 많아요\n10분 후에 다시 시도해 주세요'],
      ['de-DE', 1, 'Zu viele Beitrittsversuche\nVersuche es in 1 Minute erneut'],
      ['de-DE', 2, 'Zu viele Beitrittsversuche\nVersuche es in 2 Minuten erneut'],
      ['ru-RU', 1, 'Слишком много попыток войти в комнату\nПовторите попытку через 1 минуту'],
      ['ru-RU', 3, 'Слишком много попыток войти в комнату\nПовторите попытку через 3 минуты'],
      ['ru-RU', 10, 'Слишком много попыток войти в комнату\nПовторите попытку через 10 минут'],
      ['ru-RU', 21, 'Слишком много попыток войти в комнату\nПовторите попытку через 21 минуту'],
      ['pl-PL', 1, 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za 1 minutę'],
      ['pl-PL', 2, 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za 2 minuty'],
      ['pl-PL', 5, 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za 5 minut'],
      ['pl-PL', 22, 'Zbyt wiele prób dołączenia\nSpróbuj ponownie za 22 minuty'],
      ['ro-RO', 1, 'Prea multe încercări de intrare\nReîncearcă peste 1 minut'],
      ['ro-RO', 2, 'Prea multe încercări de intrare\nReîncearcă peste 2 minute'],
      ['ro-RO', 20, 'Prea multe încercări de intrare\nReîncearcă peste 20 de minute'],
      ['ar-SA', 2, 'محاولات الانضمام كثيرة جدًا\nحاول مرة أخرى بعد دقيقتين'],
      ['ar-SA', 3, 'محاولات الانضمام كثيرة جدًا\nحاول مرة أخرى بعد 3 دقائق'],
      ['ar-SA', 11, 'محاولات الانضمام كثيرة جدًا\nحاول مرة أخرى بعد 11 دقيقة'],
      ['cs-CZ', 1, 'Příliš mnoho pokusů o připojení\nZkuste to znovu za 1 min'],
      ['cs-CZ', 5, 'Příliš mnoho pokusů o připojení\nZkuste to znovu za 5 min'],
    ] as const;

    for (const locale of new Set(cases.map(([caseLocale]) => caseLocale))) {
      const t = await loadTranslator(locale);
      for (const [caseLocale, count, expected] of cases) {
        if (caseLocale !== locale) continue;
        expect(t('pro.join_rate_limited', { count }), `${locale} ${count}`).toBe(expected);
      }
    }
  });

  it('inflects the Standard wrong-password wait in minutes across plural systems', async () => {
    const cases = [
      ['ko-KR', 1, '암호를 여러 번 틀렸어요\n1분 후에 다시 시도해 주세요'],
      ['ko-KR', 10, '암호를 여러 번 틀렸어요\n10분 후에 다시 시도해 주세요'],
      ['de-DE', 1, 'Du hast das Passwort zu oft falsch eingegeben\nVersuche es in 1 Minute erneut'],
      [
        'de-DE',
        2,
        'Du hast das Passwort zu oft falsch eingegeben\nVersuche es in 2 Minuten erneut',
      ],
      ['ru-RU', 1, 'Вы слишком много раз ввели неверный пароль\nПовторите попытку через 1 минуту'],
      ['ru-RU', 3, 'Вы слишком много раз ввели неверный пароль\nПовторите попытку через 3 минуты'],
      ['ru-RU', 10, 'Вы слишком много раз ввели неверный пароль\nПовторите попытку через 10 минут'],
      [
        'ru-RU',
        21,
        'Вы слишком много раз ввели неверный пароль\nПовторите попытку через 21 минуту',
      ],
      ['pl-PL', 1, 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za 1 minutę'],
      ['pl-PL', 2, 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za 2 minuty'],
      ['pl-PL', 5, 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za 5 minut'],
      ['pl-PL', 22, 'Zbyt wiele razy wpisano nieprawidłowe hasło\nSpróbuj ponownie za 22 minuty'],
      ['ro-RO', 1, 'Ai introdus parola greșită de prea multe ori\nReîncearcă peste 1 minut'],
      ['ro-RO', 2, 'Ai introdus parola greșită de prea multe ori\nReîncearcă peste 2 minute'],
      ['ro-RO', 20, 'Ai introdus parola greșită de prea multe ori\nReîncearcă peste 20 de minute'],
      ['ar-SA', 2, 'أدخلت كلمة مرور خاطئة مرات كثيرة جدًا\nحاول مرة أخرى بعد دقيقتين'],
      ['ar-SA', 3, 'أدخلت كلمة مرور خاطئة مرات كثيرة جدًا\nحاول مرة أخرى بعد 3 دقائق'],
      ['ar-SA', 11, 'أدخلت كلمة مرور خاطئة مرات كثيرة جدًا\nحاول مرة أخرى بعد 11 دقيقة'],
      ['cs-CZ', 1, 'Příliš mnohokrát jste zadali nesprávné heslo\nZkuste to znovu za 1 min'],
      ['cs-CZ', 5, 'Příliš mnohokrát jste zadali nesprávné heslo\nZkuste to znovu za 5 min'],
    ] as const;

    for (const locale of new Set(cases.map(([caseLocale]) => caseLocale))) {
      const t = await loadTranslator(locale);
      for (const [caseLocale, count, expected] of cases) {
        if (caseLocale !== locale) continue;
        expect(t('dialog.room_password_rate_limited', { count }), `${locale} ${count}`).toBe(
          expected,
        );
      }
    }
  });

  it('keeps Thai classifiers intact through the other fallback', async () => {
    const t = await loadTranslator('th-TH');

    const cases = [
      ['toast.deleted_tracks', { count: 2 }, 'ลบ 2 รายการแล้ว'],
      ['connect.device_list', { count: 2 }, 'อุปกรณ์ที่เชื่อมต่อ 2 เครื่อง'],
      ['connect.administrator_list', { count: 2 }, 'ผู้ดูแล 2 คน'],
      [
        'demo.session_body_connected',
        { count: 2 },
        'ขณะนี้มีอุปกรณ์เชื่อมต่อ 2 เครื่อง\nตั้งค่าบทบาทให้แต่ละอุปกรณ์',
      ],
      ['chat.cmd_slowmode_on', { sec: 2 }, 'โหมดช้า: 2 วินาทีระหว่างข้อความ'],
      ['chat.cmd_slowmode_wait', { sec: 2 }, 'รอ 2 วินาทีก่อนส่ง'],
      ['chat.tracks_added', { name: 'Alex', count: 2 }, 'Alex เพิ่ม 2 รายการ'],
      [
        'chat.tracks_added_named',
        { name: 'Alex', count: 2, title: 'รายการแรก' },
        'Alex เพิ่ม 2 รายการ รวมถึง รายการแรก',
      ],
      ['toast.added_tracks', { count: 2 }, 'เพิ่ม 2 รายการแล้ว'],
      ['dialog.file_drop.message', { count: 2 }, 'เพิ่มไฟล์ 2 ไฟล์ไหม?'],
      ['dialog.file_drop.supported_message', { count: 2 }, 'เพิ่มไฟล์ที่รองรับ 2 ไฟล์ไหม?'],
      ['dialog.files_not_added.title', { count: 2 }, 'เพิ่มไฟล์ 2 ไฟล์ไม่สำเร็จ'],
    ] as const;

    for (const [key, params, expected] of cases) expect(t(key, params)).toBe(expected);
  });

  it('keeps Indonesian nouns invariant after cardinal numbers through the other fallback', async () => {
    const t = await loadTranslator('id-ID');

    const cases = [
      ['toast.deleted_tracks', { count: 2 }, '2 media dihapus'],
      ['connect.device_list', { count: 2 }, '2 perangkat tersambung'],
      ['connect.administrator_list', { count: 2 }, '2 admin'],
      [
        'demo.session_body_connected',
        { count: 2 },
        '2 perangkat sedang tersambung.\nAtur peran untuk setiap perangkat.',
      ],
      ['chat.cmd_slowmode_on', { sec: 2 }, 'Mode lambat: jeda 2 dtk antarpesan'],
      ['chat.cmd_slowmode_wait', { sec: 2 }, 'Tunggu 2 dtk sebelum mengirim'],
      ['chat.tracks_added', { name: 'Alex', count: 2 }, 'Alex menambahkan 2 media'],
      [
        'chat.tracks_added_named',
        { name: 'Alex', count: 2, title: 'Pertama' },
        'Alex menambahkan 2 media, termasuk Pertama',
      ],
      ['toast.added_tracks', { count: 2 }, '2 media ditambahkan'],
      ['dialog.file_drop.message', { count: 2 }, 'Tambahkan 2 file?'],
      ['dialog.file_drop.supported_message', { count: 2 }, 'Tambahkan 2 file yang didukung?'],
      ['dialog.files_not_added.title', { count: 2 }, '2 file tidak dapat ditambahkan'],
    ] as const;

    for (const [key, params, expected] of cases) expect(t(key, params)).toBe(expected);
  });

  it('keeps Turkish nouns singular after cardinal numbers through the other fallback', async () => {
    const t = await loadTranslator('tr-TR');

    const cases = [
      ['toast.deleted_tracks', { count: 2 }, '2 medya öğesi silindi'],
      ['connect.device_list', { count: 2 }, '2 bağlı cihaz'],
      ['connect.administrator_list', { count: 2 }, '2 yönetici'],
      [
        'demo.session_body_connected',
        { count: 2 },
        'Şu anda 2 cihaz bağlı.\nHer cihaz için bir rol belirle.',
      ],
      ['chat.cmd_slowmode_on', { sec: 2 }, 'Yavaş mod: Mesajlar arasında 2 saniye'],
      ['chat.cmd_slowmode_wait', { sec: 2 }, 'Göndermeden önce 2 saniye bekle'],
      ['chat.tracks_added', { name: 'Alex', count: 2 }, 'Alex 2 medya öğesi ekledi'],
      [
        'chat.tracks_added_named',
        { name: 'Alex', count: 2, title: 'İlk' },
        'Alex 2 medya öğesi ekledi; bunlardan biri İlk',
      ],
      ['toast.added_tracks', { count: 2 }, '2 medya öğesi eklendi'],
      ['dialog.file_drop.message', { count: 2 }, '2 dosya eklensin mi?'],
      ['dialog.file_drop.supported_message', { count: 2 }, 'Desteklenen 2 dosya eklensin mi?'],
      ['dialog.files_not_added.title', { count: 2 }, '2 dosya eklenemedi'],
    ] as const;

    for (const [key, params, expected] of cases) expect(t(key, params)).toBe(expected);
  });

  it('defines every singular form and every Slavic few/many form', () => {
    const singularLocales = ['en', 'de', 'es', 'fr', 'it', 'nl', 'pt-br'] as const;
    // The hours of the account window are short units there, the same for every number.
    const keys = (
      Object.keys(PLURAL_PARAM_BY_KEY) as Array<keyof typeof PLURAL_PARAM_BY_KEY>
    ).filter((key) => key !== 'account.stats_hours_minutes_value');

    for (const locale of singularLocales) {
      for (const key of keys) expect(PLURAL_MESSAGES[locale]?.[key]?.one).toBeTruthy();
    }
    for (const locale of ['pl', 'ru'] as const) {
      for (const key of keys) {
        expect(PLURAL_MESSAGES[locale]?.[key]?.one).toBeTruthy();
        expect(PLURAL_MESSAGES[locale]?.[key]?.few).toBeTruthy();
        expect(PLURAL_MESSAGES[locale]?.[key]?.many).toBeTruthy();
      }
    }
  });

  it('preserves each count placeholder in every plural variant', () => {
    for (const [locale, messages] of Object.entries(PLURAL_MESSAGES)) {
      for (const [key, variants] of Object.entries(messages || {})) {
        const parameter = PLURAL_PARAM_BY_KEY[key as keyof typeof PLURAL_PARAM_BY_KEY];
        for (const [form, value] of Object.entries(variants || {}) as Array<[string, string]>) {
          const placeholders = [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]);
          // The Arabic dual is one word for two of a thing, so it has no number.
          expect(
            placeholders.filter((placeholder) => placeholder === parameter),
            `${locale}.${key}.${form}`,
          ).toEqual(locale === 'ar' && form === 'two' ? [] : [parameter]);
          if (key === 'chat.tracks_added' || key === 'chat.tracks_added_named') {
            expect(placeholders, `${locale}.${key}.${form}`).toContain('name');
          }
          if (key === 'chat.tracks_added_named') {
            expect(placeholders, `${locale}.${key}.${form}`).toContain('title');
          }
        }
      }
    }
  });
});
