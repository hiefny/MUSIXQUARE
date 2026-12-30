/**
 * The notice of a page that cannot be shown, in the visitor's language: an
 * address that does not exist (public/404.html) and a page the browser cannot
 * reach without internet (OFFLINE_PAGE in browser/service-worker.ts). The root
 * says which; the page itself holds the English.
 */

import { applyNoticeLanguage, loadNoticeFaces } from '../notice-window.ts';

(() => {
  type NoticeCopy = Readonly<
    Record<string, readonly [title: string, message: string, action: string]>
  >;

  const notFound: NoticeCopy = {
    en: [
      'Page not found',
      "The address may have changed, or the page doesn't exist.\nPlease check the address again.",
      'Back to MUSIXQUARE',
    ],
    ko: [
      '페이지를 찾을 수 없어요',
      '주소가 바뀌었거나 없는 페이지예요.\n주소를 다시 확인해 주세요.',
      'MUSIXQUARE로 돌아가기',
    ],
    ja: [
      'ページが見つかりません',
      'アドレスが変更されたか、ページが存在しない可能性があります。\nアドレスをもう一度確認してください。',
      'MUSIXQUAREに戻る',
    ],
    'zh-hans': [
      '未找到页面',
      '网址可能已更改，或页面不存在。\n请再次检查网址。',
      '返回 MUSIXQUARE',
    ],
    'zh-hant': [
      '找不到頁面',
      '網址可能已變更，或頁面不存在。\n請再次檢查網址。',
      '返回 MUSIXQUARE',
    ],
    es: [
      'Página no encontrada',
      'Es posible que la dirección haya cambiado o que la página no exista.\nRevisa la dirección de nuevo.',
      'Volver a MUSIXQUARE',
    ],
    'pt-br': [
      'Página não encontrada',
      'O endereço pode ter mudado ou a página não existe.\nConfira o endereço novamente.',
      'Voltar ao MUSIXQUARE',
    ],
    fr: [
      'Page introuvable',
      'L’adresse a peut-être changé ou la page n’existe pas.\nVérifiez de nouveau l’adresse.',
      'Retour à MUSIXQUARE',
    ],
    de: [
      'Seite nicht gefunden',
      'Die Adresse hat sich möglicherweise geändert oder die Seite existiert nicht.\nBitte prüfe die Adresse noch einmal.',
      'Zurück zu MUSIXQUARE',
    ],
    nl: [
      'Pagina niet gevonden',
      'Het adres is misschien gewijzigd of de pagina bestaat niet.\nControleer het adres nog eens.',
      'Terug naar MUSIXQUARE',
    ],
    it: [
      'Pagina non trovata',
      'L’indirizzo potrebbe essere cambiato o la pagina non esiste.\nVerifica di nuovo l’indirizzo.',
      'Torna a MUSIXQUARE',
    ],
    pl: [
      'Nie znaleziono strony',
      'Adres mógł się zmienić albo strona nie istnieje.\nSprawdź adres jeszcze raz.',
      'Wróć do MUSIXQUARE',
    ],
    ru: [
      'Страница не найдена',
      'Возможно, адрес изменился или такой страницы нет.\nПроверьте адрес ещё раз.',
      'Вернуться в MUSIXQUARE',
    ],
    tr: [
      'Sayfa bulunamadı',
      'Adres değişmiş olabilir ya da böyle bir sayfa yok.\nAdresi tekrar kontrol et.',
      'MUSIXQUARE’e dön',
    ],
    id: [
      'Halaman tidak ditemukan',
      'Alamatnya mungkin sudah berubah atau halamannya tidak ada.\nPeriksa alamatnya lagi.',
      'Kembali ke MUSIXQUARE',
    ],
    vi: [
      'Không tìm thấy trang',
      'Địa chỉ có thể đã thay đổi hoặc trang không tồn tại.\nVui lòng kiểm tra lại địa chỉ.',
      'Quay lại MUSIXQUARE',
    ],
    th: ['ไม่พบหน้านี้', 'ที่อยู่เว็บอาจเปลี่ยนไป หรือหน้านี้ไม่มีอยู่\nตรวจสอบที่อยู่เว็บอีกครั้ง', 'กลับไปที่ MUSIXQUARE'],
    hi: [
      'पेज नहीं मिला',
      'हो सकता है कि पता बदल गया हो या यह पेज मौजूद न हो।\nकृपया पता फिर से जाँचें।',
      'MUSIXQUARE पर वापस जाएँ',
    ],
    bn: [
      'পেজটি পাওয়া যায়নি',
      'ঠিকানাটি হয়তো বদলে গেছে অথবা পেজটি নেই।\nঠিকানাটি আবার পরীক্ষা করুন।',
      'MUSIXQUARE-এ ফিরে যান',
    ],
    ta: [
      'பக்கம் கிடைக்கவில்லை',
      'முகவரி மாறியிருக்கலாம் அல்லது அந்தப் பக்கம் இல்லாமல் இருக்கலாம்.\nமுகவரியை மீண்டும் சரிபார்க்கவும்.',
      'MUSIXQUARE-க்குத் திரும்பு',
    ],
    te: [
      'పేజీ కనబడలేదు',
      'చిరునామా మారి ఉండవచ్చు లేదా ఆ పేజీ లేకపోవచ్చు.\nచిరునామాను మళ్లీ తనిఖీ చేయండి.',
      'MUSIXQUAREకి తిరిగి వెళ్లు',
    ],
    ms: [
      'Halaman tidak ditemui',
      'Alamatnya mungkin telah berubah atau halaman ini tidak wujud.\nSila semak alamatnya sekali lagi.',
      'Kembali ke MUSIXQUARE',
    ],
    fil: [
      'Hindi nakita ang page',
      'Maaaring nagbago ang address o wala ang page na ito.\nPakisuri muli ang address.',
      'Bumalik sa MUSIXQUARE',
    ],
    ar: [
      'لم يُعثر على الصفحة',
      'ربما تغيّر العنوان أو أن الصفحة غير موجودة.\nيرجى التحقق من العنوان مجددًا.',
      'العودة إلى MUSIXQUARE',
    ],
    ur: [
      'صفحہ نہیں ملا',
      'ہو سکتا ہے پتہ بدل گیا ہو یا یہ صفحہ موجود نہ ہو۔\nپتہ دوبارہ چیک کریں۔',
      'MUSIXQUARE پر واپس جائیں',
    ],
    he: [
      'הדף לא נמצא',
      'ייתכן שהכתובת השתנתה או שהדף לא קיים.\nיש לבדוק שוב את הכתובת.',
      'חזרה ל-MUSIXQUARE',
    ],
    uk: [
      'Сторінку не знайдено',
      'Можливо, адреса змінилася або такої сторінки немає.\nПеревірте адресу ще раз.',
      'Повернутися до MUSIXQUARE',
    ],
    ro: [
      'Pagina nu a fost găsită',
      'Este posibil ca adresa să se fi schimbat sau ca pagina să nu existe.\nVerifică din nou adresa.',
      'Înapoi la MUSIXQUARE',
    ],
    cs: [
      'Stránka nenalezena',
      'Adresa se mohla změnit nebo stránka neexistuje.\nZnovu zkontrolujte adresu.',
      'Zpět do MUSIXQUARE',
    ],
    el: [
      'Η σελίδα δεν βρέθηκε',
      'Η διεύθυνση μπορεί να έχει αλλάξει ή η σελίδα να μην υπάρχει.\nΕλέγξτε ξανά τη διεύθυνση.',
      'Επιστροφή στο MUSIXQUARE',
    ],
    fa: [
      'صفحه پیدا نشد',
      'شاید نشانی تغییر کرده باشد یا این صفحه وجود نداشته باشد.\nنشانی را دوباره بررسی کنید.',
      'بازگشت به MUSIXQUARE',
    ],
    mr: [
      'पेज सापडले नाही',
      'पत्ता बदलला असेल किंवा हे पेज अस्तित्वात नसेल.\nकृपया पत्ता पुन्हा तपासा.',
      'MUSIXQUARE वर परत जा',
    ],
    gu: [
      'પેજ મળ્યું નથી',
      'કદાચ સરનામું બદલાયું છે અથવા આ પેજ અસ્તિત્વમાં નથી.\nકૃપા કરીને સરનામું ફરી તપાસો.',
      'MUSIXQUARE પર પાછા જાઓ',
    ],
    kn: [
      'ಪುಟ ಕಂಡುಬಂದಿಲ್ಲ',
      'ವಿಳಾಸ ಬದಲಾಗಿರಬಹುದು ಅಥವಾ ಈ ಪುಟ ಅಸ್ತಿತ್ವದಲ್ಲಿ ಇಲ್ಲದಿರಬಹುದು.\nದಯವಿಟ್ಟು ವಿಳಾಸವನ್ನು ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ.',
      'MUSIXQUAREಗೆ ಹಿಂತಿರುಗಿ',
    ],
    ml: [
      'പേജ് കണ്ടെത്തിയില്ല',
      'വിലാസം മാറിയിരിക്കാം, അല്ലെങ്കിൽ ഇങ്ങനെയൊരു പേജ് ഇല്ല.\nവിലാസം വീണ്ടും പരിശോധിക്കുക.',
      'MUSIXQUARE-ലേക്ക് മടങ്ങുക',
    ],
    pa: [
      'ਪੰਨਾ ਨਹੀਂ ਮਿਲਿਆ',
      'ਹੋ ਸਕਦਾ ਹੈ ਕਿ ਪਤਾ ਬਦਲ ਗਿਆ ਹੋਵੇ ਜਾਂ ਇਹ ਪੰਨਾ ਮੌਜੂਦ ਨਾ ਹੋਵੇ।\nਕਿਰਪਾ ਕਰਕੇ ਪਤਾ ਦੁਬਾਰਾ ਵੇਖੋ।',
      'MUSIXQUARE ’ਤੇ ਵਾਪਸ ਜਾਓ',
    ],
    sv: [
      'Sidan hittades inte',
      'Adressen kan ha ändrats, eller så finns inte sidan.\nKontrollera adressen igen.',
      'Tillbaka till MUSIXQUARE',
    ],
    da: [
      'Siden blev ikke fundet',
      'Adressen kan være ændret, eller siden findes ikke.\nKontrollér adressen igen.',
      'Tilbage til MUSIXQUARE',
    ],
    nb: [
      'Fant ikke siden',
      'Adressen kan være endret, eller siden finnes ikke.\nSjekk adressen på nytt.',
      'Tilbake til MUSIXQUARE',
    ],
    fi: [
      'Sivua ei löytynyt',
      'Osoite on ehkä muuttunut tai sivua ei ole olemassa.\nTarkista osoite uudelleen.',
      'Takaisin MUSIXQUAREen',
    ],
    hu: [
      'Az oldal nem található',
      'Lehet, hogy megváltozott a cím, vagy az oldal nem létezik.\nEllenőrizd újra a címet.',
      'Vissza a MUSIXQUARE-hez',
    ],
    bg: [
      'Страницата не е намерена',
      'Адресът може да е променен или страницата да не съществува.\nПровери адреса отново.',
      'Обратно към MUSIXQUARE',
    ],
  };
  const offline: NoticeCopy = {
    en: ["You're offline", 'Check your internet connection\nand try again.', 'Retry'],
    ko: ['인터넷에 연결되지 않았어요', '인터넷 연결을 확인하고\n다시 시도해 주세요.', '다시 시도'],
    ja: ['オフラインです', 'インターネット接続を確認して、\nもう一度お試しください。', '再試行'],
    'zh-hans': ['未连接到互联网', '请检查互联网连接，\n然后重试。', '重试'],
    'zh-hant': ['未連線至網際網路', '請檢查網際網路連線，\n然後再試一次。', '重試'],
    es: [
      'Sin conexión a internet',
      'Revisa tu conexión a internet\ne inténtalo de nuevo.',
      'Reintentar',
    ],
    'pt-br': [
      'Você está offline',
      'Verifique sua conexão com a internet e tente novamente.',
      'Tentar de novo',
    ],
    fr: [
      'Vous êtes hors ligne',
      'Vérifiez votre connexion Internet,\npuis réessayez.',
      'Réessayer',
    ],
    de: [
      'Du bist offline',
      'Bitte prüfe deine Internetverbindung\nund versuche es erneut.',
      'Wiederholen',
    ],
    nl: ['Je bent offline', 'Controleer je internetverbinding\nen probeer het opnieuw.', 'Opnieuw'],
    it: ['Sei offline', 'Verifica la connessione internet\ne riprova.', 'Riprova'],
    pl: ['Jesteś offline', 'Sprawdź połączenie internetowe\ni spróbuj ponownie.', 'Ponów próbę'],
    ru: ['Вы не в сети', 'Проверьте подключение к интернету и попробуйте ещё раз.', 'Повторить'],
    tr: ['Çevrimdışısın', 'İnternet bağlantını kontrol edip\ntekrar dene.', 'Tekrar dene'],
    id: ['Anda sedang offline', 'Periksa koneksi internet Anda,\nlalu coba lagi.', 'Coba lagi'],
    vi: ['Bạn đang ngoại tuyến', 'Vui lòng kiểm tra kết nối internet\nrồi thử lại.', 'Thử lại'],
    th: ['คุณออฟไลน์อยู่', 'ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต\nแล้วลองอีกครั้ง', 'ลองอีกครั้ง'],
    hi: ['आप ऑफ़लाइन हैं', 'कृपया अपना इंटरनेट कनेक्शन जाँचें\nऔर फिर कोशिश करें।', 'फिर कोशिश करें'],
    bn: ['আপনি অফলাইনে আছেন', 'আপনার ইন্টারনেট সংযোগ পরীক্ষা করে\nআবার চেষ্টা করুন।', 'আবার চেষ্টা করুন'],
    ta: ['இணைய இணைப்பு இல்லை', 'இணைய இணைப்பைச் சரிபார்த்து, மீண்டும் முயலவும்.', 'மீண்டும் முயல்க'],
    te: ['మీరు ఆఫ్‌లైన్‌లో ఉన్నారు', 'మీ ఇంటర్నెట్ కనెక్షన్‌ను తనిఖీ చేసి,\nమళ్లీ ప్రయత్నించండి.', 'మళ్లీ ప్రయత్నించు'],
    ms: ['Anda di luar talian', 'Sila periksa sambungan internet anda dan cuba lagi.', 'Cuba lagi'],
    fil: ['Offline ka', 'Suriin ang koneksyon mo sa internet at subukan muli.', 'Subukan muli'],
    ar: [
      'أنت غير متصل بالإنترنت',
      'يرجى التحقق من اتصالك بالإنترنت\nثم المحاولة مرة أخرى.',
      'إعادة المحاولة',
    ],
    ur: [
      'آپ آف لائن ہیں',
      'اپنا انٹرنیٹ کنکشن چیک کریں\nاور دوبارہ کوشش کریں۔',
      'دوبارہ کوشش کریں',
    ],
    he: ['אין חיבור לאינטרנט', 'יש לבדוק את החיבור לאינטרנט\nולנסות שוב.', 'ניסיון חוזר'],
    uk: ['Ви не в мережі', 'Перевірте інтернет-з’єднання\nта спробуйте ще раз.', 'Повторити'],
    ro: ['Ești offline', 'Verifică conexiunea la internet\nși încearcă din nou.', 'Reîncearcă'],
    cs: ['Jste offline', 'Zkontrolujte připojení k internetu\na zkuste to znovu.', 'Zkusit znovu'],
    el: [
      'Είστε εκτός σύνδεσης',
      'Ελέγξτε τη σύνδεσή σας στο διαδίκτυο και δοκιμάστε ξανά.',
      'Επανάληψη',
    ],
    fa: ['آفلاین هستید', 'اتصال اینترنت را بررسی کنید\nو دوباره تلاش کنید.', 'تلاش دوباره'],
    mr: ['तुम्ही ऑफलाइन आहात', 'तुमचे इंटरनेट कनेक्शन तपासा\nआणि पुन्हा प्रयत्न करा.', 'पुन्हा प्रयत्न करा'],
    gu: ['તમે ઑફલાઇન છો', 'તમારું ઇન્ટરનેટ જોડાણ તપાસો\nઅને ફરી પ્રયાસ કરો.', 'ફરી પ્રયાસ કરો'],
    kn: ['ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವಿಲ್ಲ', 'ನಿಮ್ಮ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ,\nಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ'],
    ml: ['നിങ്ങൾ ഓഫ്‌ലൈനാണ്', 'ഇന്റർനെറ്റ് ബന്ധം പരിശോധിച്ച്\nവീണ്ടും ശ്രമിക്കുക.', 'വീണ്ടും ശ്രമിക്കുക'],
    pa: ['ਤੁਸੀਂ ਔਫ਼ਲਾਈਨ ਹੋ', 'ਆਪਣਾ ਇੰਟਰਨੈੱਟ ਕਨੈਕਸ਼ਨ ਵੇਖੋ\nਅਤੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।', 'ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ'],
    sv: ['Du är offline', 'Kontrollera internetanslutningen\noch försök igen.', 'Försök igen'],
    da: ['Du er offline', 'Kontrollér din internetforbindelse,\nog prøv igen.', 'Prøv igen'],
    nb: ['Du er frakoblet', 'Sjekk internettilkoblingen,\nog prøv igjen.', 'Prøv igjen'],
    fi: ['Olet offline-tilassa', 'Tarkista internetyhteys\nja yritä uudelleen.', 'Yritä taas'],
    hu: [
      'Nincs internetkapcsolat',
      'Ellenőrizd az internetkapcsolatot,\nmajd próbáld újra.',
      'Újra',
    ],
    bg: ['Няма интернет връзка', 'Провери интернет връзката си\nи опитай отново.', 'Нов опит'],
  };

  const code = applyNoticeLanguage();
  const isOffline = document.documentElement.getAttribute('data-notice') === 'offline';
  const copy = (isOffline ? offline : notFound)[code];
  if (copy) {
    ['notice-title', 'notice-message', 'notice-action'].forEach((id, index) => {
      const element = document.getElementById(id);
      const text = copy[index];
      if (element && text) element.textContent = text;
    });
    document.title = `${copy[0]} · MUSIXQUARE`;
  }
  // A link to the same address would drop what follows its "#".
  if (isOffline) {
    document.getElementById('notice-action')?.addEventListener('click', (event) => {
      event.preventDefault();
      window.location.reload();
    });
  }
  loadNoticeFaces(code);
})();
