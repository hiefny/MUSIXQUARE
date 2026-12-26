import { applyNoticeLanguage, loadNoticeFaces } from '../notice-window.ts';

(() => {
  type CompletionTranslation = readonly [
    done: string,
    mayClose: string,
    close: string,
    cancelled: string,
    error: string,
    failed: string,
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
      'Sign-in complete',
      'You may close this window.',
      'Close',
      'Sign-in cancelled',
      'Sign-in error',
      "Couldn't sign in. Please try again.",
      'Sign-in took too long. Please try again.',
      'Back to MUSIXQUARE',
    ],
    ko: [
      '로그인 완료',
      '이 창을 닫아도 돼요.',
      '닫기',
      '로그인 취소',
      '로그인 오류',
      '로그인하지 못했어요. 다시 시도해 주세요.',
      '로그인 시간이 지났어요. 다시 시도해 주세요.',
      'MUSIXQUARE로 돌아가기',
    ],
    ja: [
      'ログイン完了',
      'このウィンドウを閉じても大丈夫です。',
      '閉じる',
      'ログインがキャンセルされました',
      'ログインエラー',
      'ログインできませんでした。\nもう一度お試しください。',
      'ログインの有効時間が過ぎました。\nもう一度お試しください。',
      'MUSIXQUAREに戻る',
    ],
    'zh-hans': [
      '登录完成',
      '现在可以关闭此窗口。',
      '关闭',
      '已取消登录',
      '登录出错',
      '登录失败，请重试。',
      '登录已超时，请重试。',
      '返回 MUSIXQUARE',
    ],
    'zh-hant': [
      '登入完成',
      '現在可以關閉此視窗。',
      '關閉',
      '已取消登入',
      '登入錯誤',
      '無法登入，請再試一次。',
      '登入已逾時，請再試一次。',
      '返回 MUSIXQUARE',
    ],
    es: [
      'Inicio de sesión completado',
      'Puedes cerrar esta ventana.',
      'Cerrar',
      'Inicio de sesión cancelado',
      'Error al iniciar sesión',
      'No se pudo iniciar sesión. Inténtalo de nuevo.',
      'El inicio de sesión tardó demasiado. Inténtalo de nuevo.',
      'Volver a MUSIXQUARE',
    ],
    'pt-br': [
      'Login concluído',
      'Você pode fechar esta janela.',
      'Fechar',
      'Login cancelado',
      'Erro no login',
      'Não foi possível entrar. Tente novamente.',
      'O login demorou demais. Tente novamente.',
      'Voltar ao MUSIXQUARE',
    ],
    fr: [
      'Connexion réussie',
      'Vous pouvez fermer cette fenêtre.',
      'Fermer',
      'Connexion annulée',
      'Erreur de connexion',
      'Connexion impossible. Réessayez.',
      'La connexion a pris trop de temps. Réessayez.',
      'Retour à MUSIXQUARE',
    ],
    de: [
      'Anmeldung abgeschlossen',
      'Du kannst dieses Fenster schließen.',
      'Schließen',
      'Anmeldung abgebrochen',
      'Anmeldefehler',
      'Anmeldung fehlgeschlagen. Versuche es erneut.',
      'Die Anmeldung hat zu lange gedauert. Versuche es erneut.',
      'Zurück zu MUSIXQUARE',
    ],
    nl: [
      'Inloggen voltooid',
      'Je kunt dit venster sluiten.',
      'Sluiten',
      'Inloggen geannuleerd',
      'Fout bij inloggen',
      'Inloggen mislukt. Probeer het opnieuw.',
      'Het inloggen duurde te lang. Probeer het opnieuw.',
      'Terug naar MUSIXQUARE',
    ],
    it: [
      'Accesso completato',
      'Puoi chiudere questa finestra.',
      'Chiudi',
      'Accesso annullato',
      'Errore di accesso',
      'Accesso non riuscito. Riprova.',
      'L’accesso ha richiesto troppo tempo. Riprova.',
      'Torna a MUSIXQUARE',
    ],
    pl: [
      'Logowanie zakończone',
      'Możesz zamknąć to okno.',
      'Zamknij',
      'Logowanie anulowano',
      'Błąd logowania',
      'Nie udało się zalogować. Spróbuj ponownie.',
      'Logowanie trwało zbyt długo. Spróbuj ponownie.',
      'Wróć do MUSIXQUARE',
    ],
    ru: [
      'Вход выполнен',
      'Это окно можно закрыть.',
      'Закрыть',
      'Вход отменён',
      'Ошибка входа',
      'Не удалось войти. Попробуйте ещё раз.',
      'Вход занял слишком много времени. Попробуйте ещё раз.',
      'Вернуться в MUSIXQUARE',
    ],
    tr: [
      'Oturum açıldı',
      'Bu pencereyi kapatabilirsin.',
      'Kapat',
      'Oturum açma iptal edildi',
      'Oturum açma hatası',
      'Oturum açılamadı. Lütfen tekrar dene.',
      'Oturum açma çok uzun sürdü. Lütfen tekrar dene.',
      'MUSIXQUARE’e dön',
    ],
    id: [
      'Berhasil masuk',
      'Anda dapat menutup jendela ini.',
      'Tutup',
      'Proses masuk dibatalkan',
      'Kesalahan saat masuk',
      'Tidak dapat masuk. Coba lagi.',
      'Proses masuk terlalu lama. Coba lagi.',
      'Kembali ke MUSIXQUARE',
    ],
    vi: [
      'Đăng nhập hoàn tất',
      'Bạn có thể đóng cửa sổ này.',
      'Đóng',
      'Đã hủy đăng nhập',
      'Lỗi đăng nhập',
      'Không thể đăng nhập. Vui lòng thử lại.',
      'Đăng nhập mất quá nhiều thời gian. Vui lòng thử lại.',
      'Quay lại MUSIXQUARE',
    ],
    th: [
      'เข้าสู่ระบบเรียบร้อยแล้ว',
      'ปิดหน้าต่างนี้ได้เลย',
      'ปิด',
      'ยกเลิกการเข้าสู่ระบบแล้ว',
      'เข้าสู่ระบบผิดพลาด',
      'เข้าสู่ระบบไม่ได้ ลองอีกครั้ง',
      'หมดเวลาเข้าสู่ระบบแล้ว ลองอีกครั้ง',
      'กลับไปที่ MUSIXQUARE',
    ],
    hi: [
      'साइन-इन पूरा हुआ',
      'अब आप यह विंडो बंद कर सकते हैं।',
      'बंद करें',
      'साइन-इन रद्द कर दिया गया',
      'साइन-इन में गड़बड़ी',
      'साइन इन नहीं हो सका। कृपया फिर से कोशिश करें।',
      'साइन इन में बहुत समय लग गया। कृपया फिर से कोशिश करें।',
      'MUSIXQUARE पर वापस जाएँ',
    ],
    bn: [
      'সাইন-ইন সম্পন্ন হয়েছে',
      'এখন এই উইন্ডোটি বন্ধ করতে পারেন।',
      'বন্ধ করুন',
      'সাইন-ইন বাতিল করা হয়েছে',
      'সাইন-ইনে সমস্যা',
      'সাইন ইন করা যায়নি। আবার চেষ্টা করুন।',
      'সাইন ইন করতে বেশি সময় লেগেছে। আবার চেষ্টা করুন।',
      'MUSIXQUARE-এ ফিরে যান',
    ],
    ta: [
      'உள்நுழைவு முடிந்தது',
      'இப்போது இந்தச் சாளரத்தை மூடலாம்.',
      'மூடு',
      'உள்நுழைவு ரத்தானது',
      'உள்நுழைவுப் பிழை',
      'உள்நுழைய முடியவில்லை. மீண்டும் முயலவும்.',
      'உள்நுழைய அதிக நேரம் ஆனது. மீண்டும் முயலவும்.',
      'MUSIXQUARE-க்குத் திரும்பு',
    ],
    te: [
      'సైన్-ఇన్ పూర్తయింది',
      'ఇప్పుడు ఈ విండోను మూసివేయవచ్చు.',
      'మూసివేయి',
      'సైన్-ఇన్ రద్దయింది',
      'సైన్-ఇన్ లోపం',
      'సైన్ ఇన్ చేయడం సాధ్యపడలేదు. మళ్లీ ప్రయత్నించండి.',
      'సైన్ ఇన్‌కు ఎక్కువ సమయం పట్టింది. మళ్లీ ప్రయత్నించండి.',
      'MUSIXQUAREకి తిరిగి వెళ్లు',
    ],
    ms: [
      'Log masuk selesai',
      'Anda boleh menutup tetingkap ini.',
      'Tutup',
      'Log masuk dibatalkan',
      'Ralat log masuk',
      'Tidak dapat log masuk. Sila cuba lagi.',
      'Log masuk mengambil masa terlalu lama. Sila cuba lagi.',
      'Kembali ke MUSIXQUARE',
    ],
    fil: [
      'Tapos na ang pag-sign in',
      'Maaari mo nang isara ang window na ito.',
      'Isara',
      'Kinansela ang pag-sign in',
      'Error sa pag-sign in',
      'Hindi makapag-sign in. Pakisubukan ulit.',
      'Masyadong natagalan ang pag-sign in. Pakisubukan ulit.',
      'Bumalik sa MUSIXQUARE',
    ],
    ar: [
      'اكتمل تسجيل الدخول',
      'يمكنك إغلاق هذه النافذة الآن.',
      'إغلاق',
      'أُلغي تسجيل الدخول',
      'خطأ في تسجيل الدخول',
      'تعذّر تسجيل الدخول. يُرجى المحاولة مرة أخرى.',
      'استغرق تسجيل الدخول وقتًا طويلًا. يُرجى المحاولة مرة أخرى.',
      'العودة إلى MUSIXQUARE',
    ],
    ur: [
      'سائن ان مکمل ہو گیا',
      'اب آپ یہ ونڈو بند کر سکتے ہیں۔',
      'بند کریں',
      'سائن ان منسوخ کر دیا گیا',
      'سائن ان میں خرابی',
      'سائن اِن نہیں ہو سکا۔ براہِ کرم دوبارہ کوشش کریں۔',
      'سائن اِن میں بہت زیادہ وقت لگ گیا۔ براہِ کرم دوبارہ کوشش کریں۔',
      'MUSIXQUARE پر واپس جائیں',
    ],
    he: [
      'ההתחברות הושלמה',
      'אפשר לסגור את החלון הזה.',
      'סגירה',
      'ההתחברות בוטלה',
      'שגיאה בהתחברות',
      'לא הצלחנו להתחבר. נסו שוב.',
      'ההתחברות ארכה יותר מדי זמן. נסו שוב.',
      'חזרה ל-MUSIXQUARE',
    ],
    uk: [
      'Вхід завершено',
      'Тепер це вікно можна закрити.',
      'Закрити',
      'Вхід скасовано',
      'Помилка входу',
      'Не вдалося ввійти. Спробуйте ще раз.',
      'Вхід тривав надто довго. Спробуйте ще раз.',
      'Повернутися до MUSIXQUARE',
    ],
    ro: [
      'Autentificare reușită',
      'Poți închide această fereastră.',
      'Închide',
      'Autentificare anulată',
      'Eroare la autentificare',
      'Autentificarea nu a reușit. Încearcă din nou.',
      'Autentificarea a durat prea mult. Încearcă din nou.',
      'Înapoi la MUSIXQUARE',
    ],
    cs: [
      'Přihlášení dokončeno',
      'Toto okno můžete zavřít.',
      'Zavřít',
      'Přihlášení zrušeno',
      'Chyba při přihlášení',
      'Přihlášení se nezdařilo. Zkuste to znovu.',
      'Přihlášení trvalo příliš dlouho. Zkuste to znovu.',
      'Zpět do MUSIXQUARE',
    ],
    el: [
      'Η σύνδεση ολοκληρώθηκε',
      'Μπορείτε να κλείσετε αυτό το παράθυρο.',
      'Κλείσιμο',
      'Η σύνδεση ακυρώθηκε',
      'Σφάλμα σύνδεσης',
      'Δεν ήταν δυνατή η σύνδεση. Δοκιμάστε ξανά.',
      'Η σύνδεση διήρκεσε πολύ. Δοκιμάστε ξανά.',
      'Επιστροφή στο MUSIXQUARE',
    ],
    fa: [
      'ورود انجام شد',
      'اکنون می‌توانید این پنجره را ببندید.',
      'بستن',
      'ورود لغو شد',
      'خطای ورود',
      'ورود انجام نشد. لطفاً دوباره تلاش کنید.',
      'ورود بیش از حد طول کشید. لطفاً دوباره تلاش کنید.',
      'بازگشت به MUSIXQUARE',
    ],
    mr: [
      'साइन इन पूर्ण झाले',
      'आता तुम्ही ही विंडो बंद करू शकता.',
      'बंद करा',
      'साइन इन रद्द झाले',
      'साइन इन करताना त्रुटी',
      'साइन इन करता आले नाही. कृपया पुन्हा प्रयत्न करा.',
      'साइन इन करण्यास खूप वेळ लागला. कृपया पुन्हा प्रयत्न करा.',
      'MUSIXQUARE वर परत जा',
    ],
    gu: [
      'સાઇન ઇન પૂર્ણ થયું',
      'હવે તમે આ વિન્ડો બંધ કરી શકો છો.',
      'બંધ કરો',
      'સાઇન ઇન રદ થયું',
      'સાઇન ઇનમાં ભૂલ',
      'સાઇન ઇન થઈ શક્યું નહીં. કૃપા કરીને ફરી પ્રયાસ કરો.',
      'સાઇન ઇન કરવામાં ઘણો સમય લાગ્યો. કૃપા કરીને ફરી પ્રયાસ કરો.',
      'MUSIXQUARE પર પાછા જાઓ',
    ],
    kn: [
      'ಸೈನ್ ಇನ್ ಪೂರ್ಣಗೊಂಡಿದೆ',
      'ಈಗ ನೀವು ಈ ವಿಂಡೋವನ್ನು ಮುಚ್ಚಬಹುದು.',
      'ಮುಚ್ಚಿ',
      'ಸೈನ್ ಇನ್ ರದ್ದಾಗಿದೆ',
      'ಸೈನ್ ಇನ್ ದೋಷ',
      'ಸೈನ್ ಇನ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'ಸೈನ್ ಇನ್ ಮಾಡಲು ತುಂಬಾ ಸಮಯ ಹಿಡಿಯಿತು. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      'MUSIXQUAREಗೆ ಹಿಂತಿರುಗಿ',
    ],
    ml: [
      'സൈൻ ഇൻ പൂർത്തിയായി',
      'ഇനി ഈ വിൻഡോ അടയ്ക്കാം.',
      'അടയ്ക്കുക',
      'സൈൻ ഇൻ റദ്ദാക്കി',
      'സൈൻ ഇൻ പിശക്',
      'സൈൻ ഇൻ ചെയ്യാനായില്ല. വീണ്ടും ശ്രമിക്കുക.',
      'സൈൻ ഇൻ ചെയ്യാൻ കൂടുതൽ സമയമെടുത്തു. വീണ്ടും ശ്രമിക്കുക.',
      'MUSIXQUARE-ലേക്ക് മടങ്ങുക',
    ],
    pa: [
      'ਸਾਈਨ ਇਨ ਪੂਰਾ ਹੋ ਗਿਆ',
      'ਹੁਣ ਤੁਸੀਂ ਇਹ ਵਿੰਡੋ ਬੰਦ ਕਰ ਸਕਦੇ ਹੋ।',
      'ਬੰਦ ਕਰੋ',
      'ਸਾਈਨ ਇਨ ਰੱਦ ਹੋ ਗਿਆ',
      'ਸਾਈਨ ਇਨ ਵਿੱਚ ਗੜਬੜ',
      'ਸਾਈਨ ਇਨ ਨਹੀਂ ਹੋ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
      'ਸਾਈਨ ਇਨ ਕਰਨ ਵਿੱਚ ਬਹੁਤ ਸਮਾਂ ਲੱਗ ਗਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
      'MUSIXQUARE ’ਤੇ ਵਾਪਸ ਜਾਓ',
    ],
    sv: [
      'Inloggningen är klar',
      'Du kan stänga det här fönstret.',
      'Stäng',
      'Inloggningen avbröts',
      'Inloggningsfel',
      'Det gick inte att logga in. Försök igen.',
      'Inloggningen tog för lång tid. Försök igen.',
      'Tillbaka till MUSIXQUARE',
    ],
    da: [
      'Login gennemført',
      'Du kan lukke dette vindue.',
      'Luk',
      'Login annulleret',
      'Loginfejl',
      'Det var ikke muligt at logge ind. Prøv igen.',
      'Login tog for lang tid. Prøv igen.',
      'Tilbage til MUSIXQUARE',
    ],
    nb: [
      'Innlogging fullført',
      'Du kan lukke dette vinduet.',
      'Lukk',
      'Innlogging avbrutt',
      'Innloggingsfeil',
      'Kunne ikke logge inn. Prøv igjen.',
      'Innloggingen tok for lang tid. Prøv igjen.',
      'Tilbake til MUSIXQUARE',
    ],
    fi: [
      'Kirjautuminen onnistui',
      'Voit sulkea tämän ikkunan.',
      'Sulje',
      'Kirjautuminen peruutettiin',
      'Kirjautumisvirhe',
      'Kirjautuminen epäonnistui. Yritä uudelleen.',
      'Kirjautuminen kesti liian kauan. Yritä uudelleen.',
      'Takaisin MUSIXQUAREen',
    ],
    hu: [
      'Sikeres bejelentkezés',
      'Bezárhatod ezt az ablakot.',
      'Bezárás',
      'Bejelentkezés megszakítva',
      'Bejelentkezési hiba',
      'Nem sikerült bejelentkezni. Próbáld újra.',
      'A bejelentkezés túl sokáig tartott. Próbáld újra.',
      'Vissza a MUSIXQUARE-hez',
    ],
    bg: [
      'Входът е завършен',
      'Можеш да затвориш този прозорец.',
      'Затваряне',
      'Входът бе отменен',
      'Грешка при входа',
      'Входът не бе успешен. Опитай отново.',
      'Входът отне твърде много време. Опитай отново.',
      'Обратно към MUSIXQUARE',
    ],
  };

  // The app waits for this answer, so it leaves first and needs nothing from the
  // page: while the App Worker is updated, this script can meet the page of
  // another version. A problem page belongs to no login a tab still waits for by
  // name: that tab reads the session when this window closes.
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

  const code = applyNoticeLanguage();
  const [done, mayClose, closeLabel, cancelled, error, failed, expired, back] =
    translations[code] ?? translations.en;
  const write = (id: string, text: string): HTMLElement | null => {
    const element = document.getElementById(id);
    if (element) element.textContent = text;
    return element;
  };
  write(
    'account-complete-title',
    outcome === 'success' ? done : outcome === 'cancelled' ? cancelled : error,
  );
  write(
    'account-complete-message',
    problem === 'expired' ? expired : outcome === 'error' ? failed : mayClose,
  );
  const closeButton = write('account-complete-close', problem ? back : closeLabel);

  const close = () => window.close();
  closeButton?.addEventListener('click', (event) => {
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

  // The font sheets are added only now, with the completion message out: a
  // stylesheet the parser meets would hold this deferred script back until it
  // loaded.
  const markFonts = loadNoticeFaces(code);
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
