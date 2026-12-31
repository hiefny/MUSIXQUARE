/**
 * The language window's own words in every language: its title, its Done button
 * and its translation link. At a press the window takes them from here, so they
 * change while the rest of the language is still on its way
 * (src/ui/language-list-loading.ts).
 *
 * A copy of the dictionaries small enough to load as the window opens.
 * __tests__/language-window-words.test.ts keeps it like them, and like the
 * window in index.html.
 */
import type { I18nKey } from './ko.ts';
import type { LanguageCode } from './locales.ts';

export const LANGUAGE_WINDOW_KEYS = [
  'settings.language_dialog_title',
  'common.done',
  'settings.help_translate',
] as const satisfies readonly I18nKey[];

export const LANGUAGE_WINDOW_WORDS: Readonly<
  Record<LanguageCode, readonly [title: string, done: string, translate: string]>
> = {
  en: ['Select Language', 'Done', 'Help translate'],
  ko: ['언어 선택', '완료', '번역 참여'],
  ja: ['言語を選択', '完了', '翻訳に協力'],
  'zh-hans': ['选择语言', '完成', '参与翻译'],
  'zh-hant': ['選擇語言', '完成', '協助翻譯'],
  es: ['Seleccionar idioma', 'Listo', 'Ayuda a traducir'],
  'pt-br': ['Selecionar idioma', 'Concluir', 'Ajude a traduzir'],
  fr: ['Choisir la langue', 'Terminé', 'Aider à traduire'],
  de: ['Sprache auswählen', 'Fertig', 'Beim Übersetzen helfen'],
  nl: ['Taal kiezen', 'Klaar', 'Help mee vertalen'],
  it: ['Scegli la lingua', 'Fatto', 'Aiutaci a tradurre'],
  pl: ['Wybierz język', 'Gotowe', 'Pomóż w tłumaczeniu'],
  ru: ['Выберите язык', 'Готово', 'Помочь с переводом'],
  tr: ['Dil seç', 'Bitti', 'Çeviriye katkıda bulun'],
  id: ['Pilih bahasa', 'Selesai', 'Bantu menerjemahkan'],
  vi: ['Chọn ngôn ngữ', 'Xong', 'Tham gia dịch'],
  th: ['เลือกภาษา', 'เสร็จ', 'ช่วยแปล'],
  hi: ['भाषा चुनें', 'हो गया', 'अनुवाद में मदद करें'],
  bn: ['ভাষা বেছে নিন', 'সম্পন্ন', 'অনুবাদে সাহায্য করুন'],
  ta: ['மொழியைத் தேர்ந்தெடு', 'முடிந்தது', 'மொழிபெயர்க்க உதவுங்கள்'],
  te: ['భాషను ఎంచుకో', 'పూర్తయింది', 'అనువాదానికి సహాయపడండి'],
  ms: ['Pilih Bahasa', 'Selesai', 'Bantu menterjemah'],
  fil: ['Pumili ng Wika', 'Tapos na', 'Tumulong sa pagsasalin'],
  ar: ['اختيار اللغة', 'تم', 'المساعدة في الترجمة'],
  ur: ['زبان منتخب کریں', 'مکمل', 'ترجمے میں مدد کریں'],
  he: ['בחירת שפה', 'סיום', 'עזרה בתרגום'],
  uk: ['Вибір мови', 'Готово', 'Допомогти з перекладом'],
  ro: ['Selectează limba', 'Gata', 'Ajută la traducere'],
  cs: ['Vyberte jazyk', 'Hotovo', 'Pomozte s překladem'],
  el: ['Επιλέξτε γλώσσα', 'Τέλος', 'Βοηθήστε στη μετάφραση'],
  fa: ['انتخاب زبان', 'انجام شد', 'کمک به ترجمه'],
  mr: ['भाषा निवडा', 'पूर्ण', 'भाषांतरात मदत करा'],
  gu: ['ભાષા પસંદ કરો', 'પૂર્ણ', 'અનુવાદમાં મદદ કરો'],
  kn: ['ಭಾಷೆಯನ್ನು ಆರಿಸಿ', 'ಮುಗಿದಿದೆ', 'ಅನುವಾದಕ್ಕೆ ಸಹಾಯ ಮಾಡಿ'],
  ml: ['ഭാഷ തിരഞ്ഞെടുക്കുക', 'പൂർത്തിയായി', 'വിവർത്തനത്തിൽ സഹായിക്കൂ'],
  pa: ['ਭਾਸ਼ਾ ਚੁਣੋ', 'ਮੁਕੰਮਲ', 'ਅਨੁਵਾਦ ਵਿੱਚ ਮਦਦ ਕਰੋ'],
  sv: ['Välj språk', 'Klart', 'Hjälp till att översätta'],
  da: ['Vælg sprog', 'Færdig', 'Hjælp med oversættelsen'],
  nb: ['Velg språk', 'Ferdig', 'Bidra til oversettelsen'],
  fi: ['Valitse kieli', 'Valmis', 'Auta kääntämään'],
  hu: ['Nyelv kiválasztása', 'Kész', 'Segíts a fordításban'],
  bg: ['Избор на език', 'Готово', 'Помогни с превода'],
};
