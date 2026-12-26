(() => {
  type CompletionTranslation = readonly [
    success: string,
    close: string,
    htmlLang: string,
    cancelled: string,
    error: string,
    expired: string,
    back: string,
  ];
  type CompletionTranslations = Readonly<Record<string, CompletionTranslation>> & {
    readonly en: CompletionTranslation;
  };

  const completionUrl = new URL(window.location.href);
  // The App Worker draws this same window for a sign-in step that could not go
  // back to the app (accountSignInProblemPage in cloudflare/account-auth.ts).
  const problem = document.documentElement.getAttribute('data-account-problem');
  const marker = problem ? 'error' : completionUrl.searchParams.get('accountAuth');
  const accountClient = completionUrl.searchParams.get('accountClient');
  const outcome = marker === 'cancelled' || marker === 'error' ? marker : 'success';
  // One completion is announced through three fallback channels. Keep one
  // nonce across all of them so the source tab can distinguish duplicate
  // delivery from a genuinely later account change.
  const refreshId = `result:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
  const message = {
    type: 'refresh',
    accountAuth: outcome,
    id: refreshId,
    accountClient,
  };
  // Mirrored across standalone classic scripts by account-pulse-contract.test.ts.
  const syncChannel = 'mxqr-account-v1';
  const storageKey = 'mxqr-account-refresh';
  const translations: CompletionTranslations = {
    en: [
      'Sign-in complete. You may close this window.',
      'Close',
      'en',
      'Sign-in was cancelled.',
      "Couldn't sign in. Please try again.",
      'Sign-in took too long. Please try again.',
      'Back to MUSIXQUARE',
    ],
    ko: [
      '로그인이 완료됐어요. 이 창을 닫아도 돼요.',
      '닫기',
      'ko',
      '로그인이 취소됐어요.',
      '로그인하지 못했어요. 다시 시도해 주세요.',
      '로그인 시간이 지났어요. 다시 시도해 주세요.',
      'MUSIXQUARE로 돌아가기',
    ],
    ja: [
      'ログインが完了しました。\nこのウィンドウを閉じても大丈夫です。',
      '閉じる',
      'ja',
      'ログインがキャンセルされました。',
      'ログインできませんでした。\nもう一度お試しください。',
      'ログインの有効時間が過ぎました。\nもう一度お試しください。',
      'MUSIXQUAREに戻る',
    ],
    'zh-hans': [
      '登录已完成。现在可以关闭此窗口。',
      '关闭',
      'zh-Hans',
      '已取消登录。',
      '登录失败，请重试。',
      '登录已超时，请重试。',
      '返回 MUSIXQUARE',
    ],
    'zh-hant': [
      '登入已完成。現在可以關閉此視窗。',
      '關閉',
      'zh-Hant',
      '已取消登入。',
      '無法登入，請再試一次。',
      '登入已逾時，請再試一次。',
      '返回 MUSIXQUARE',
    ],
    es: [
      'Inicio de sesión completado. Puedes cerrar esta ventana.',
      'Cerrar',
      'es',
      'Se canceló el inicio de sesión.',
      'No se pudo iniciar sesión. Inténtalo de nuevo.',
      'El inicio de sesión tardó demasiado. Inténtalo de nuevo.',
      'Volver a MUSIXQUARE',
    ],
    'pt-br': [
      'Login concluído. Você pode fechar esta janela.',
      'Fechar',
      'pt-BR',
      'O login foi cancelado.',
      'Não foi possível entrar. Tente novamente.',
      'O login demorou demais. Tente novamente.',
      'Voltar ao MUSIXQUARE',
    ],
    fr: [
      'Connexion réussie. Vous pouvez fermer cette fenêtre.',
      'Fermer',
      'fr',
      'La connexion a été annulée.',
      'Connexion impossible. Réessayez.',
      'La connexion a pris trop de temps. Réessayez.',
      'Retour à MUSIXQUARE',
    ],
    de: [
      'Anmeldung abgeschlossen. Du kannst dieses Fenster schließen.',
      'Schließen',
      'de',
      'Die Anmeldung wurde abgebrochen.',
      'Anmeldung fehlgeschlagen. Versuche es erneut.',
      'Die Anmeldung hat zu lange gedauert. Versuche es erneut.',
      'Zurück zu MUSIXQUARE',
    ],
    nl: [
      'Inloggen voltooid. Je kunt dit venster sluiten.',
      'Sluiten',
      'nl',
      'Het inloggen is geannuleerd.',
      'Inloggen mislukt. Probeer het opnieuw.',
      'Het inloggen duurde te lang. Probeer het opnieuw.',
      'Terug naar MUSIXQUARE',
    ],
    it: [
      'Accesso completato. Puoi chiudere questa finestra.',
      'Chiudi',
      'it',
      'Accesso annullato.',
      'Accesso non riuscito. Riprova.',
      'L’accesso ha richiesto troppo tempo. Riprova.',
      'Torna a MUSIXQUARE',
    ],
    pl: [
      'Logowanie zakończone. Możesz zamknąć to okno.',
      'Zamknij',
      'pl',
      'Logowanie anulowano.',
      'Nie udało się zalogować. Spróbuj ponownie.',
      'Logowanie trwało zbyt długo. Spróbuj ponownie.',
      'Wróć do MUSIXQUARE',
    ],
    ru: [
      'Вход выполнен. Это окно можно закрыть.',
      'Закрыть',
      'ru',
      'Вход отменён.',
      'Не удалось войти. Попробуйте ещё раз.',
      'Вход занял слишком много времени. Попробуйте ещё раз.',
      'Вернуться в MUSIXQUARE',
    ],
    tr: [
      'Oturum açma tamamlandı. Bu pencereyi kapatabilirsin.',
      'Kapat',
      'tr',
      'Oturum açma iptal edildi.',
      'Oturum açılamadı. Lütfen tekrar dene.',
      'Oturum açma çok uzun sürdü. Lütfen tekrar dene.',
      'MUSIXQUARE’e dön',
    ],
    id: [
      'Berhasil masuk. Anda dapat menutup jendela ini.',
      'Tutup',
      'id',
      'Proses masuk dibatalkan.',
      'Tidak dapat masuk. Coba lagi.',
      'Proses masuk terlalu lama. Coba lagi.',
      'Kembali ke MUSIXQUARE',
    ],
    vi: [
      'Đăng nhập hoàn tất. Bạn có thể đóng cửa sổ này.',
      'Đóng',
      'vi',
      'Đã hủy đăng nhập.',
      'Không thể đăng nhập. Vui lòng thử lại.',
      'Đăng nhập mất quá nhiều thời gian. Vui lòng thử lại.',
      'Quay lại MUSIXQUARE',
    ],
    th: [
      'เข้าสู่ระบบเรียบร้อยแล้ว ปิดหน้าต่างนี้ได้เลย',
      'ปิด',
      'th',
      'ยกเลิกการเข้าสู่ระบบแล้ว',
      'เข้าสู่ระบบไม่ได้ ลองอีกครั้ง',
      'หมดเวลาเข้าสู่ระบบแล้ว ลองอีกครั้ง',
      'กลับไปที่ MUSIXQUARE',
    ],
    hi: [
      'साइन इन पूरा हुआ। अब आप यह विंडो बंद कर सकते हैं।',
      'बंद करें',
      'hi-IN',
      'साइन इन रद्द कर दिया गया।',
      'साइन इन नहीं हो सका। कृपया फिर से कोशिश करें।',
      'साइन इन में बहुत समय लग गया। कृपया फिर से कोशिश करें।',
      'MUSIXQUARE पर वापस जाएँ',
    ],
    bn: [
      'সাইন-ইন সম্পন্ন হয়েছে। এখন এই উইন্ডোটি বন্ধ করতে পারেন।',
      'বন্ধ করুন',
      'bn-BD',
      'সাইন-ইন বাতিল করা হয়েছে।',
      'সাইন ইন করা যায়নি। আবার চেষ্টা করুন।',
      'সাইন ইন করতে বেশি সময় লেগেছে। আবার চেষ্টা করুন।',
      'MUSIXQUARE-এ ফিরে যান',
    ],
    ta: [
      'உள்நுழைவு முடிந்தது. இப்போது இந்தச் சாளரத்தை மூடலாம்.',
      'மூடு',
      'ta-IN',
      'உள்நுழைவு ரத்துசெய்யப்பட்டது.',
      'உள்நுழைய முடியவில்லை. மீண்டும் முயலவும்.',
      'உள்நுழைய அதிக நேரம் ஆனது. மீண்டும் முயலவும்.',
      'MUSIXQUARE-க்குத் திரும்பு',
    ],
    te: [
      'సైన్ ఇన్ పూర్తయింది. ఇప్పుడు ఈ విండోను మూసివేయవచ్చు.',
      'మూసివేయి',
      'te-IN',
      'సైన్ ఇన్ రద్దయింది.',
      'సైన్ ఇన్ చేయడం సాధ్యపడలేదు. మళ్లీ ప్రయత్నించండి.',
      'సైన్ ఇన్‌కు ఎక్కువ సమయం పట్టింది. మళ్లీ ప్రయత్నించండి.',
      'MUSIXQUAREకి తిరిగి వెళ్లు',
    ],
    ms: [
      'Log masuk selesai. Anda boleh menutup tetingkap ini.',
      'Tutup',
      'ms-MY',
      'Log masuk dibatalkan.',
      'Tidak dapat log masuk. Sila cuba lagi.',
      'Log masuk mengambil masa terlalu lama. Sila cuba lagi.',
      'Kembali ke MUSIXQUARE',
    ],
    fil: [
      'Tapos na ang pag-sign in. Maaari mo nang isara ang window na ito.',
      'Isara',
      'fil-PH',
      'Kinansela ang pag-sign in.',
      'Hindi makapag-sign in. Pakisubukan ulit.',
      'Masyadong natagalan ang pag-sign in. Pakisubukan ulit.',
      'Bumalik sa MUSIXQUARE',
    ],
    ar: [
      'اكتمل تسجيل الدخول. يمكنك إغلاق هذه النافذة الآن.',
      'إغلاق',
      'ar',
      'أُلغي تسجيل الدخول.',
      'تعذّر تسجيل الدخول. يُرجى المحاولة مرة أخرى.',
      'استغرق تسجيل الدخول وقتًا طويلًا. يُرجى المحاولة مرة أخرى.',
      'العودة إلى MUSIXQUARE',
    ],
    ur: [
      'سائن اِن مکمل ہو گیا۔ اب آپ یہ ونڈو بند کر سکتے ہیں۔',
      'بند کریں',
      'ur-PK',
      'سائن اِن منسوخ کر دیا گیا۔',
      'سائن اِن نہیں ہو سکا۔ براہِ کرم دوبارہ کوشش کریں۔',
      'سائن اِن میں بہت زیادہ وقت لگ گیا۔ براہِ کرم دوبارہ کوشش کریں۔',
      'MUSIXQUARE پر واپس جائیں',
    ],
    he: [
      'ההתחברות הושלמה. אפשר לסגור את החלון הזה.',
      'סגירה',
      'he-IL',
      'ההתחברות בוטלה.',
      'לא הצלחנו להתחבר. נסו שוב.',
      'ההתחברות ארכה יותר מדי זמן. נסו שוב.',
      'חזרה ל-MUSIXQUARE',
    ],
    uk: [
      'Вхід завершено. Тепер це вікно можна закрити.',
      'Закрити',
      'uk-UA',
      'Вхід скасовано.',
      'Не вдалося ввійти. Спробуйте ще раз.',
      'Вхід тривав надто довго. Спробуйте ще раз.',
      'Повернутися до MUSIXQUARE',
    ],
    ro: [
      'Autentificarea s-a încheiat. Poți închide această fereastră.',
      'Închide',
      'ro-RO',
      'Autentificarea a fost anulată.',
      'Autentificarea nu a reușit. Încearcă din nou.',
      'Autentificarea a durat prea mult. Încearcă din nou.',
      'Înapoi la MUSIXQUARE',
    ],
    cs: [
      'Přihlášení je dokončeno. Toto okno můžete zavřít.',
      'Zavřít',
      'cs-CZ',
      'Přihlášení bylo zrušeno.',
      'Přihlášení se nezdařilo. Zkuste to znovu.',
      'Přihlášení trvalo příliš dlouho. Zkuste to znovu.',
      'Zpět do MUSIXQUARE',
    ],
    el: [
      'Η σύνδεση ολοκληρώθηκε. Μπορείτε να κλείσετε αυτό το παράθυρο.',
      'Κλείσιμο',
      'el-GR',
      'Η σύνδεση ακυρώθηκε.',
      'Δεν ήταν δυνατή η σύνδεση. Δοκιμάστε ξανά.',
      'Η σύνδεση διήρκεσε πολύ. Δοκιμάστε ξανά.',
      'Επιστροφή στο MUSIXQUARE',
    ],
    fa: [
      'ورود انجام شد. اکنون می‌توانید این پنجره را ببندید.',
      'بستن',
      'fa-IR',
      'ورود لغو شد.',
      'ورود انجام نشد. لطفاً دوباره تلاش کنید.',
      'ورود بیش از حد طول کشید. لطفاً دوباره تلاش کنید.',
      'بازگشت به MUSIXQUARE',
    ],
    mr: [
      'साइन इन पूर्ण झाले. आता तुम्ही ही विंडो बंद करू शकता.',
      'बंद करा',
      'mr-IN',
      'साइन इन रद्द झाले.',
      'साइन इन करता आले नाही. कृपया पुन्हा प्रयत्न करा.',
      'साइन इन करण्यास खूप वेळ लागला. कृपया पुन्हा प्रयत्न करा.',
      'MUSIXQUARE वर परत जा',
    ],
    gu: [
      'સાઇન ઇન પૂર્ણ થયું. હવે તમે આ વિન્ડો બંધ કરી શકો છો.',
      'બંધ કરો',
      'gu-IN',
      'સાઇન ઇન રદ થયું.',
      'સાઇન ઇન થઈ શક્યું નહીં. કૃપા કરીને ફરી પ્રયાસ કરો.',
      'સાઇન ઇન કરવામાં ઘણો સમય લાગ્યો. કૃપા કરીને ફરી પ્રયાસ કરો.',
      'MUSIXQUARE પર પાછા જાઓ',
    ],
    kn: [
      'ಸೈನ್ ಇನ್ ಪೂರ್ಣಗೊಂಡಿದೆ. ಈಗ ನೀವು ಈ ವಿಂಡೋವನ್ನು ಮುಚ್ಚಬಹುದು.',
      'ಮುಚ್ಚಿ',
      'kn-IN',
      'ಸೈನ್ ಇನ್ ರದ್ದಾಗಿದೆ.',
      'ಸೈನ್ ಇನ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'ಸೈನ್ ಇನ್ ಮಾಡಲು ತುಂಬಾ ಸಮಯ ಹಿಡಿಯಿತು. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'MUSIXQUAREಗೆ ಹಿಂತಿರುಗಿ',
    ],
    ml: [
      'സൈൻ ഇൻ പൂർത്തിയായി. ഇനി ഈ വിൻഡോ അടയ്ക്കാം.',
      'അടയ്ക്കുക',
      'ml-IN',
      'സൈൻ ഇൻ റദ്ദാക്കി.',
      'സൈൻ ഇൻ ചെയ്യാനായില്ല. വീണ്ടും ശ്രമിക്കുക.',
      'സൈൻ ഇൻ ചെയ്യാൻ കൂടുതൽ സമയമെടുത്തു. വീണ്ടും ശ്രമിക്കുക.',
      'MUSIXQUARE-ലേക്ക് മടങ്ങുക',
    ],
    pa: [
      'ਸਾਈਨ ਇਨ ਪੂਰਾ ਹੋ ਗਿਆ ਹੈ। ਹੁਣ ਤੁਸੀਂ ਇਹ ਵਿੰਡੋ ਬੰਦ ਕਰ ਸਕਦੇ ਹੋ।',
      'ਬੰਦ ਕਰੋ',
      'pa-IN',
      'ਸਾਈਨ ਇਨ ਰੱਦ ਕਰ ਦਿੱਤਾ ਗਿਆ।',
      'ਸਾਈਨ ਇਨ ਨਹੀਂ ਹੋ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
      'ਸਾਈਨ ਇਨ ਕਰਨ ਵਿੱਚ ਬਹੁਤ ਸਮਾਂ ਲੱਗ ਗਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
      'MUSIXQUARE ’ਤੇ ਵਾਪਸ ਜਾਓ',
    ],
    sv: [
      'Inloggningen är klar. Du kan stänga det här fönstret.',
      'Stäng',
      'sv-SE',
      'Inloggningen avbröts.',
      'Det gick inte att logga in. Försök igen.',
      'Inloggningen tog för lång tid. Försök igen.',
      'Tillbaka till MUSIXQUARE',
    ],
    da: [
      'Login er gennemført. Du kan lukke dette vindue.',
      'Luk',
      'da-DK',
      'Login blev annulleret.',
      'Det var ikke muligt at logge ind. Prøv igen.',
      'Login tog for lang tid. Prøv igen.',
      'Tilbage til MUSIXQUARE',
    ],
    nb: [
      'Innloggingen er fullført. Du kan lukke dette vinduet.',
      'Lukk',
      'nb-NO',
      'Innloggingen ble avbrutt.',
      'Kunne ikke logge inn. Prøv igjen.',
      'Innloggingen tok for lang tid. Prøv igjen.',
      'Tilbake til MUSIXQUARE',
    ],
    fi: [
      'Kirjautuminen onnistui. Voit sulkea tämän ikkunan.',
      'Sulje',
      'fi-FI',
      'Kirjautuminen peruutettiin.',
      'Kirjautuminen epäonnistui. Yritä uudelleen.',
      'Kirjautuminen kesti liian kauan. Yritä uudelleen.',
      'Takaisin MUSIXQUAREen',
    ],
    hu: [
      'A bejelentkezés befejeződött. Bezárhatod ezt az ablakot.',
      'Bezárás',
      'hu-HU',
      'A bejelentkezés megszakadt.',
      'Nem sikerült bejelentkezni. Próbáld újra.',
      'A bejelentkezés túl sokáig tartott. Próbáld újra.',
      'Vissza a MUSIXQUARE-hez',
    ],
    bg: [
      'Входът е завършен. Можеш да затвориш този прозорец.',
      'Затваряне',
      'bg-BG',
      'Входът бе отменен.',
      'Входът не бе успешен. Опитай отново.',
      'Входът отне твърде много време. Опитай отново.',
      'Обратно към MUSIXQUARE',
    ],
  };

  const matchLanguage = (value: unknown): string | null => {
    const normalized = String(value || '')
      .trim()
      .replace(/_/g, '-')
      .toLowerCase();
    if (!normalized || normalized === 'system') return null;
    if (normalized === 'zh-hans' || normalized.startsWith('zh-hans-')) return 'zh-hans';
    if (normalized === 'zh-hant' || normalized.startsWith('zh-hant-')) return 'zh-hant';
    if (normalized.startsWith('zh')) {
      return /(?:tw|hk|mo|hant)/.test(normalized) ? 'zh-hant' : 'zh-hans';
    }
    if (normalized === 'pt' || normalized.startsWith('pt-')) return 'pt-br';
    if (normalized === 'in' || normalized.startsWith('in-')) return 'id';
    if (normalized === 'iw' || normalized.startsWith('iw-')) return 'he';
    if (normalized === 'no' || normalized.startsWith('no-')) return 'nb';
    if (normalized === 'tl' || normalized.startsWith('tl-')) return 'fil';
    const [primary] = normalized.split('-');
    return primary && Object.prototype.hasOwnProperty.call(translations, primary) ? primary : null;
  };

  let savedLanguage = null;
  try {
    savedLanguage = localStorage.getItem('musixquare-lang');
  } catch {
    /* Language storage is optional in restricted browsing contexts. */
  }
  const systemLanguages = navigator.languages?.length
    ? navigator.languages
    : [navigator.language || ''];
  const key =
    matchLanguage(savedLanguage) || systemLanguages.map(matchLanguage).find(Boolean) || 'en';
  const translated = translations[key] ?? translations.en;
  const completionMessage = document.getElementById('account-complete-message');
  const closeButton = document.getElementById('account-complete-close');
  if (!completionMessage || !closeButton) {
    throw new Error('Account completion document is missing its required controls.');
  }
  document.documentElement.lang = translated[2];
  document.documentElement.dir =
    key === 'ar' || key === 'fa' || key === 'he' || key === 'ur' ? 'rtl' : 'ltr';
  completionMessage.textContent =
    problem === 'expired'
      ? translated[5]
      : outcome === 'cancelled'
        ? translated[3]
        : outcome === 'error'
          ? translated[4]
          : translated[0];
  closeButton.textContent = problem ? translated[6] : translated[1];

  // A problem page belongs to no login a tab still waits for by name: that tab
  // reads the session when this window closes.
  if (!problem) {
    try {
      window.opener?.postMessage(message, window.location.origin);
    } catch {
      /* The opener may have closed or use an incompatible origin. */
    }
    try {
      const channel = new BroadcastChannel(syncChannel);
      channel.postMessage(message);
      channel.close();
    } catch {
      /* BroadcastChannel is optional on older or restricted browsers. */
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(message));
    } catch {
      /* Cross-tab storage signaling is best-effort. */
    }
  }

  const close = () => window.close();
  closeButton.addEventListener('click', (event) => {
    close();
    if (!problem) return;
    // A sign-in without a popup used the app's own window, which a script may
    // not close: that one goes on to the app instead.
    event.preventDefault();
    if (!window.closed) window.location.replace('/');
  });
  // Successful popup authentication is already reflected in the source tab,
  // so finish unobtrusively. Keep cancellation and failure explanations open
  // until the user dismisses them instead of flashing the message for 250 ms.
  if (outcome === 'success') window.setTimeout(close, 250);

  // The app's faces for the window: Inter, MUSIXQUARE Hangul and Noto through
  // the app's stacks, from the sheets every page outside the app links
  // (src/i18n/public-font-urls.ts). They are added only now, with the
  // completion message out: a stylesheet the parser meets would hold this
  // deferred script back until it loaded. Each is added for print, and they
  // turn to every medium together once all have loaded: while a sheet for
  // the screen loads, WebKit holds the page's rendering (its frames, and so
  // the text's capped wait in account-complete.css), and the app's stacks
  // applied before first.css names their faces made Chromium hold its frames
  // for about 60 ms (a slow first load, where stacks.css comes first; a sheet
  // that fails leaves the others for print). rest.css declares the faces of the
  // languages whose own script first.css lacks (restFontSheetInHead in
  // src/i18n/public-font-contract.ts; src/ui/__tests__/account-complete.test.ts
  // holds this copy). No Han order script: only the Japanese and Chinese
  // copies hold Han or kana, and their html lang puts their own family first.
  // The text waits invisible (account-complete.css) until the root carries
  // data-mxqr-fonts: 'app' once the sheets have loaded and the faces the
  // next frame's layout asks for are ready, 'device' at once if a sheet fails
  // and, in the success window, before it closes itself (below).
  // That sheet ships as written and the message waits for it, as for this
  // script (compiled minified), so its notes are here: its root reads
  // var(--font-sans) over the device's fonts, which draw until these sheets
  // load and wherever they cannot. The wordmark's fallback text, the message
  // and the button label wait in no colour, a 600 ms CSS animation, so the cap
  // holds without this script; the card, the wordmark and the button draw at
  // once. The mark ends the wait, and without it the text shows when the wait
  // ends, in the device's fonts until the faces arrive.
  const ownFacesInRest = [
    'ja',
    'zh-hans',
    'zh-hant',
    'th',
    'hi',
    'bn',
    'ta',
    'te',
    'ar',
    'ur',
    'he',
    'fa',
    'mr',
    'gu',
    'kn',
    'ml',
    'pa',
  ];
  const fontSheets = ['/web-fonts/first.css', '/web-fonts/stacks.css'];
  if (ownFacesInRest.indexOf(key) !== -1) fontSheets.push('/web-fonts/rest.css');
  const root = document.documentElement;
  const markFonts = (faces: 'app' | 'device') => {
    if (!root.hasAttribute('data-mxqr-fonts')) root.setAttribute('data-mxqr-fonts', faces);
  };
  const awaitFaces = () => {
    if (!('fonts' in document)) {
      markFonts('app');
      return;
    }
    // The next frame lays the text out with the app's stacks, which asks for
    // exactly the faces it draws with. WebKit starts those loads only after
    // that frame, so ready is read a frame later, and settles once they have
    // loaded or failed.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.fonts.ready.then(
          () => markFonts('app'),
          () => markFonts('device'),
        );
      }),
    );
  };
  const links: HTMLLinkElement[] = [];
  let pendingSheets = fontSheets.length;
  for (const href of fontSheets) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.media = 'print';
    link.addEventListener('load', () => {
      pendingSheets -= 1;
      if (pendingSheets > 0) return;
      for (const sheet of links) sheet.media = 'all';
      awaitFaces();
    });
    link.addEventListener('error', () => markFonts('device'));
    links.push(link);
    document.head.appendChild(link);
  }
  // The success window closes itself 250 ms after its message (above), and
  // its text shows first: 200 ms after the message the wait ends with what
  // has loaded, frames before the close, in the device's fonts if the faces
  // are not ready. A late sheet does not end it sooner, as the app tab has
  // often cached the faces, which then come with the sheet. This runs on the
  // close's clock, not in the sheet: a CSS animation's clock starts at the
  // first frame that draws it, which can come well after the message
  // (docs/design/resource-ownership-registry.md, RO-54).
  if (outcome === 'success') window.setTimeout(() => markFonts('device'), 200);
})();
