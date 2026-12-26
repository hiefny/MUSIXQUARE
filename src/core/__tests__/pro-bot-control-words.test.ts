import { describe, expect, it } from 'vitest';

import {
  controlWordsForTests,
  readForeignControl,
} from '../../../cloudflare/pro-bot-control-words.ts';
import { proBotInternalsForTests } from '../../../cloudflare/pro-bot.ts';
import { LANGUAGE_OPTIONS } from '../../i18n/locales.ts';

const PLANS = [
  { intent: 'playback', playbackCommand: 'play' },
  { intent: 'playback', playbackCommand: 'pause' },
  { intent: 'playback', playbackCommand: 'next' },
  { intent: 'queue_mode', shuffleEnabled: true },
  { intent: 'queue_mode', shuffleEnabled: false },
  { intent: 'queue_mode', repeatMode: 'all' },
] as const;

/** Play, pause, next, shuffle on, shuffle off and repeat all, as people write them. */
const COMMANDS: Readonly<Record<string, readonly string[]>> = {
  ar: [
    'شغّل الموسيقى',
    'أوقف الموسيقى مؤقتًا',
    'الأغنية التالية',
    'شغل التشغيل العشوائي',
    'أوقف التشغيل العشوائي',
    'كرر كل الأغاني',
  ],
  bg: [
    'Пусни музиката',
    'Спри музиката',
    'Следващата песен',
    'Включи разбъркването',
    'Изключи разбъркването',
    'Повтаряй всички песни',
  ],
  bn: ['গান চালাও', 'গান থামাও', 'পরের গান', 'শাফল চালু করো', 'শাফল বন্ধ করো', 'সব গান রিপিট করো'],
  cs: [
    'Pusť hudbu',
    'Pozastav hudbu',
    'Další písnička',
    'Zapni náhodné přehrávání',
    'Vypni náhodné přehrávání',
    'Opakuj všechny skladby',
  ],
  da: [
    'Afspil musikken',
    'Sæt musikken på pause',
    'Næste sang',
    'Slå blanding til',
    'Slå blanding fra',
    'Gentag alle sange',
  ],
  de: [
    'Spiel die Musik ab',
    'Halte bitte die Musik an',
    'Nächstes Lied',
    'Zufallswiedergabe einschalten',
    'Schalte die Zufallswiedergabe aus',
    'Alle Lieder wiederholen',
  ],
  el: [
    'Παίξε μουσική',
    'Σταμάτα τη μουσική',
    'Επόμενο τραγούδι',
    'Ενεργοποίησε την τυχαία αναπαραγωγή',
    'Απενεργοποίησε την τυχαία αναπαραγωγή',
    'Επανάλαβε όλα τα τραγούδια',
  ],
  es: [
    'Pon música',
    '¿Puedes pausar la música?',
    'Siguiente canción',
    'Activa la reproducción aleatoria',
    'Desactiva el modo aleatorio',
    'Repite todas las canciones',
  ],
  fa: [
    'موزیک را پخش کن',
    'موسیقی را متوقف کن',
    'آهنگ بعدی',
    'پخش تصادفی را روشن کن',
    'پخش تصادفی را خاموش کن',
    'همه آهنگ‌ها را تکرار کن',
  ],
  fi: [
    'Soita musiikkia',
    'Keskeytä musiikki',
    'Seuraava kappale',
    'Laita satunnaistoisto päälle',
    'Laita satunnaistoisto pois päältä',
    'Toista uudelleen kaikki kappaleet',
  ],
  fil: [
    'Patugtugin ang musika',
    'I-pause ang musika',
    'Susunod na kanta',
    'I-on ang shuffle',
    'I-off ang shuffle',
    'I-repeat lahat ng kanta',
  ],
  fr: [
    'Mets de la musique',
    'Mets la musique en pause',
    'Chanson suivante, s’il te plaît',
    'Active la lecture aléatoire',
    'Désactive la lecture aléatoire',
    'Répète toutes les chansons',
  ],
  gu: ['ગીત વગાડો', 'સંગીત રોકો', 'આગળનું ગીત', 'શફલ ચાલુ કરો', 'શફલ બંધ કરો', 'બધા ગીત રિપીટ કરો'],
  he: [
    'תנגן מוזיקה',
    'עצור את המוזיקה',
    'השיר הבא',
    'הפעל ערבוב',
    'בטל את הערבוב',
    'חזור על כל השירים',
  ],
  hi: ['गाना चलाओ', 'गाना रोक दो', 'अगला गाना', 'शफ़ल चालू करो', 'शफल बंद कर दो', 'सभी गाने दोहराओ'],
  hu: [
    'Játssz zenét',
    'Állítsd meg a zenét',
    'Következő szám',
    'Kapcsold be a véletlenszerű lejátszást',
    'Kapcsold ki a véletlenszerű lejátszást',
    'Ismételd az összes számot',
  ],
  id: [
    'Putar musik',
    'Jeda musiknya dong',
    'Lagu berikutnya',
    'Nyalakan mode acak',
    'Matikan mode acak',
    'Ulangi semua lagu',
  ],
  it: [
    'Metti la musica',
    'Metti in pausa',
    'Prossimo brano',
    'Attiva la riproduzione casuale',
    'Disattiva la riproduzione casuale',
    'Ripeti tutte le canzoni',
  ],
  ja: [
    '音楽を再生して',
    '一時停止して',
    '次の曲',
    'シャッフルして',
    'シャッフルをオフにして',
    '全曲リピートして',
  ],
  kn: [
    'ಹಾಡು ಪ್ಲೇ ಮಾಡಿ',
    'ಸಂಗೀತ ನಿಲ್ಲಿಸಿ',
    'ಮುಂದಿನ ಹಾಡು',
    'ಷಫಲ್ ಆನ್ ಮಾಡಿ',
    'ಷಫಲ್ ಆಫ್ ಮಾಡಿ',
    'ಎಲ್ಲಾ ಹಾಡು ರಿಪೀಟ್ ಮಾಡಿ',
  ],
  ml: [
    'പാട്ട് പ്ലേ ചെയ്യുക',
    'പാട്ട് നിർത്തൂ',
    'അടുത്ത പാട്ട്',
    'ഷഫിൾ ഓൺ ചെയ്യുക',
    'ഷഫിൾ ഓഫ് ചെയ്യുക',
    'എല്ലാ പാട്ട് റിപ്പീറ്റ് ചെയ്യുക',
  ],
  mr: ['गाणे वाजवा', 'गाणे थांबवा', 'पुढील गाणे', 'शफल सुरू करा', 'शफल बंद करा', 'सर्व गाणी रिपीट करा'],
  ms: [
    'Mainkan muzik',
    'Hentikan muzik',
    'Lagu seterusnya',
    'Hidupkan mod rawak',
    'Matikan mod rawak',
    'Ulang semua lagu',
  ],
  nb: [
    'Spill av musikk',
    'Sett musikken på pause',
    'Neste sang',
    'Slå på tilfeldig rekkefølge',
    'Slå av tilfeldig rekkefølge',
    'Gjenta alle spor',
  ],
  nl: [
    'Zet muziek aan',
    'Pauzeer de muziek',
    'Volgend nummer',
    'Zet shuffle aan',
    'Zet shuffle uit',
    'Herhaal alle nummers',
  ],
  pa: ['ਗਾਣਾ ਚਲਾਓ', 'ਗਾਣਾ ਰੋਕੋ', 'ਅਗਲਾ ਗਾਣਾ', 'ਸ਼ਫਲ ਚਾਲੂ ਕਰੋ', 'ਸ਼ਫਲ ਬੰਦ ਕਰੋ', 'ਸਾਰੇ ਗਾਣੇ ਰਿਪੀਟ ਕਰੋ'],
  pl: [
    'Włącz muzykę',
    'Zatrzymaj muzykę',
    'Następny utwór',
    'Włącz losowe odtwarzanie',
    'Wyłącz odtwarzanie losowe',
    'Powtarzaj wszystkie utwory',
  ],
  'pt-br': [
    'Toque a música',
    'Pausa a música',
    'Próxima música',
    'Ative o modo aleatório',
    'Desative a ordem aleatória',
    'Repita todas as músicas',
  ],
  ro: [
    'Pune muzică',
    'Oprește muzica',
    'Următoarea melodie',
    'Activează redarea aleatorie',
    'Dezactivează redarea aleatorie',
    'Repetă toate piesele',
  ],
  ru: [
    'Включи музыку',
    'Поставь на паузу',
    'Следующий трек',
    'Включи перемешивание',
    'Выключи перемешивание',
    'Повторяй все песни',
  ],
  sv: [
    'Spela musik',
    'Pausa musiken',
    'Nästa låt',
    'Slå på blandning',
    'Stäng av blandning',
    'Upprepa alla låtar',
  ],
  ta: [
    'பாட்டு போடு',
    'பாட்டை நிறுத்து',
    'அடுத்த பாட்டு',
    'ஷஃபிள் ஆன் செய்',
    'ஷஃபிள் ஆஃப் செய்',
    'எல்லா பாடல் ரிப்பீட் செய்',
  ],
  te: ['పాట ప్లే చేయి', 'పాట ఆపు', 'తదుపరి పాట', 'షఫుల్ ఆన్ చేయి', 'షఫుల్ ఆఫ్ చేయి', 'అన్ని పాట రిపీట్ చేయి'],
  th: ['เปิดเพลงหน่อย', 'หยุดเพลง', 'เพลงถัดไป', 'เปิดสุ่มเพลง', 'ปิดเล่นแบบสุ่ม', 'เล่นซ้ำทุกเพลง'],
  tr: [
    'Müziği çal',
    'Müziği duraklat',
    'Sonraki şarkı',
    'Karıştırmayı aç',
    'Karışık çalmayı kapat',
    'Tüm şarkıları tekrarla',
  ],
  uk: [
    'Увімкни музику',
    'Постав на паузу',
    'Наступний трек',
    'Увімкни перемішування',
    'Вимкни перемішування',
    'Повторюй усі пісні',
  ],
  ur: ['گانا چلاؤ', 'گانا روکو', 'اگلا گانا', 'شفل آن کرو', 'شفل بند کرو', 'سب گانے دہراؤ'],
  vi: [
    'Mở nhạc đi',
    'Tạm dừng nhạc',
    'Bài tiếp theo',
    'Bật phát ngẫu nhiên',
    'Tắt phát ngẫu nhiên',
    'Lặp lại tất cả bài hát',
  ],
  'zh-hans': ['播放音乐', '暂停', '下一首', '随机播放', '关闭随机播放', '循环播放全部歌曲'],
  'zh-hant': ['播放音樂', '請暫停', '下一首', '隨機播放', '關閉隨機播放', '循環播放全部歌曲'],
};

describe('basic player commands in the app languages', () => {
  const { planMatchesPromptScope } = proBotInternalsForTests;

  it('covers every app language besides Korean and English', () => {
    expect(Object.keys(COMMANDS).sort()).toEqual(
      LANGUAGE_OPTIONS.map(({ code }) => code)
        .filter((code) => code !== 'ko' && code !== 'en')
        .sort(),
    );
  });

  it.each(Object.entries(COMMANDS))(
    'runs exactly the asked command in %s',
    (_language, prompts) => {
      const allowed = prompts.map((prompt) =>
        PLANS.map((plan, index) => (planMatchesPromptScope(prompt, plan) ? index : -1)).filter(
          (index) => index >= 0,
        ),
      );
      expect(allowed).toEqual(PLANS.map((_, index) => [index]));
      // A command was asked for, so an answer that only claims to have run it does not count.
      for (const prompt of prompts) {
        expect(planMatchesPromptScope(prompt, { intent: 'answer', answer: 'OK' }), prompt).toBe(
          false,
        );
      }
    },
  );

  it.each([
    'No pongas música',
    'No pauses la música',
    'Pausa la música en diez minutos',
    'Pausa la televisión',
    '¿Siguiente canción?',
    'Mach die Musik nicht aus',
    'Mach die Musik lauter',
    'Mach das Licht aus',
    'Ne mets pas la musique en pause',
    'Coupe le son',
    'Не включай музыку',
    'Не ставь на паузу',
    'Müziği durdurma',
    'Şarkıyı tekrarlama',
    'Tekrarlama',
    'Karıştırma',
    'Şarkıları karıştırma',
    'Rastgele çalma',
    'Karışık çalma',
    '随机放一首歌',
    'Toca una canción aleatoria',
    'Joue une chanson aléatoire',
    'Đừng dừng nhạc',
    'อย่าหยุดเพลง',
    '止めないで',
    '次の曲は何？',
    '不要暂停',
    '播放两首歌',
    'गाना मत रोको',
    'दो गाने चलाओ',
    'गाना कैसे चलाएं?',
    'لا توقف الموسيقى',
    'אל תעצור את המוזיקה',
    'No modo aleatorio',
    'La siguiente canción es buena',
    'Pon',
    'Apaga',
    'Muziek aan uit',
    '음악 틀어줘',
    'Do not stop the music',
  ])('reads no command in "%s"', (prompt) => {
    expect(readForeignControl(prompt)).toBeNull();
  });

  it.each([
    'Şarkıyı tekrarlama',
    'Şarkıları karıştırma',
    '随机放一首歌',
    'Toca una canción aleatoria',
    'Joue une chanson aléatoire',
  ])('changes no mode of the room for "%s"', (prompt) => {
    for (const plan of [...PLANS.slice(3), { intent: 'queue_mode', repeatMode: 'one' } as const]) {
      expect(planMatchesPromptScope(prompt, plan)).toBe(false);
    }
  });

  it('leaves a deletion to its own checks', () => {
    const prompt = 'Apagar todas as músicas';
    const { explicitlyRequestsDeletion } = proBotInternalsForTests;
    expect(explicitlyRequestsDeletion(prompt)).toBe(true);
    expect(planMatchesPromptScope(prompt, PLANS[1])).toBe(false);
  });

  it('lists each word under one kind only', () => {
    const { fold, words } = controlWordsForTests;
    const kinds = new Map<string, Set<string>>();
    for (const [kind, list] of Object.entries(words)) {
      for (const word of list.split(/[|\n]/u).map(fold).filter(Boolean)) {
        kinds.set(word, (kinds.get(word) ?? new Set()).add(kind));
      }
    }
    expect([...kinds].filter(([, of]) => of.size > 1).map(([word]) => word)).toEqual([]);
  });
});
