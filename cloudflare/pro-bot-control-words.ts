/**
 * The basic player commands in the app languages other than Korean and English.
 *
 * BOT runs a plan only when the request itself asks for it, and the checks in
 * pro-bot.ts read English and Korean. A request that holds nothing but the words
 * below is read there as its English form. Any other word ("don't", "in ten
 * minutes", "two", a title) leaves the request to those checks, so a missing word
 * costs a refusal and never a wrong action.
 *
 * Case, accents and nuktas do not matter, "-" and "'" count as spaces, and the
 * longest entry wins ("停止播放" is a stop although "播放" is a play). Turkish nouns in
 * -ma are left out, because "karıştırma" also means "do not shuffle".
 */
type WordKind =
  | 'play' // starts the music
  | 'put' // starts the music only together with the word for it
  | 'pause'
  | 'next'
  | 'shuffle'
  | 'repeat'
  | 'on'
  | 'off'
  | 'music'
  | 'track'
  | 'all'
  | 'one' // only in "repeat one"
  | 'ask' // "can you", so the question mark is no question
  | 'silent';

const WORDS: Readonly<Record<WordKind, string>> = {
  play: `
    reproduce|reproducir|reproduzca|toca|tocar|toque|inicia|iniciar|inicie|reanuda|reanudar|continúa|continuar|continue|sigue|reproduz|reproduza|reproduzir|retoma|retome|retomar
    joue|jouer|jouez|démarre|démarrer|démarrez|reprends|reprendre|reprenez|continuer|continuez|riproduci|riprodurre|suona|suonare|avvia|avviare|fai partire|riprendi|riprendere
    spiel|spiele|spielen|abspielen|weiterspielen|starte|starten|start|fortsetzen|speel|spelen|afspelen|draai|hervat|hervatten|ga verder|mach weiter
    spela|spela upp|starta|fortsätt|återuppta|spill|spill av|fortsett|gjenoppta|spil|afspil|fortsæt|genoptag|soita|soittaa|toista|käynnistä|jatka
    graj|zagraj|zagrać|puść|puścić|odtwarzaj|odtwórz|odtworzyć|wznów|wznowić|kontynuuj|hraj|zahraj|přehraj|přehrát|pusť|pusťte|pustit|spusť|spustit|pokračuj
    играй|играть|запусти|запустите|запустить|продолжи|продолжай|продолжить|возобнови|возобновить|грай|запустити|продовж|продовжуй|продовжити|віднови|відновити|възпроизведи|свири|продължи|възобнови
    παίξε|παίξτε|ξεκίνα|ξεκίνησε|συνέχισε|συνεχίστε|redă|cântă|continuă|reia|játszd|játssz|indítsd|folytasd
    çal|çalar|oynat|oynatır|başlat|devam|devam et|putar|putarkan|mainkan|setel|mulai|mulakan|lanjut|lanjutkan|sambung|teruskan|play|patugtugin|tugtugin|magpatugtog|simulan|ituloy
    phát|phát tiếp|tiếp tục|tiếp tục phát|เล่น|เล่นต่อ|เล่นต่อไป|เริ่ม|เริ่มเล่น|再生|再開|流して|続けて|播放|继续|繼續|继续播放|繼續播放|开始播放|開始播放|恢复播放|恢復播放
    شغل|شغلي|ابدأ|استأنف|أكمل|تابع|נגן|נגני|תנגן|השמע|תשמיע|המשך|תמשיך|پخش کن|پخش کنید|بزن|شروع|ادامه بده
    چلاؤ|چلائیں|چلا دو|بجاؤ|بجائیں|بجا دو|پلے|جاری رکھو|جاری رکھیں|चलाओ|चलाएं|चलाएँ|चलाइए|चला दो|बजाओ|बजाएं|बजाएँ|बजाइए|बजा दो|प्ले|शुरू|सुरू|जारी रखो|जारी रखें|वाजवा|वाजव|सुरू ठेवा
    চালাও|চালান|বাজাও|বাজান|প্লে|শুরু|চালিয়ে যাও|চালিয়ে যান|ਚਲਾਓ|ਚਲਾ ਦਿਓ|ਵਜਾਓ|ਵਜਾ ਦਿਓ|ਪਲੇ|ਸ਼ੁਰੂ|ਜਾਰੀ ਰੱਖੋ|વગાડો|ચલાવો|પ્લે|શરૂ|ચાલુ રાખો
    போடு|போடுங்கள்|போடுங்க|இயக்கு|இயக்கவும்|இயக்குங்கள்|ப்ளே|தொடர்|தொடரவும்|ప్లే|కొనసాగించు|కొనసాగించండి|ಪ್ಲೇ|ನುಡಿಸು|ನುಡಿಸಿ|ಮುಂದುವರಿಸಿ|പ്ലേ|തുടരുക|തുടരൂ`,
  put: `
    pon|poner|ponga|põe|coloca|coloque|colocar|bota|mets|mettre|mettez|lance|lancer|lancez|metti|mettere|mach|mache|schalte|schalt|setz|setze|zet|schakel|sätt|sett|sæt|laita|kytke
    поставь|поставьте|поставить|постав|поставте|поставити|постави|сложи|βάλε|βάλτε|pune|tedd|かけて|放|بگذار|بذار|שים|שימי|תשים|لگاؤ|لگائیں|لگا دو|लगाओ|लगाएं|लगाएँ|लगा दो|लाव|लावा|ਲਗਾਓ|ਲਾਓ|લગાવો
    పెట్టు|పెట్టండి|వేయి|వేయండి|ಹಾಕು|ಹಾಕಿ|വെക്കൂ|ഇടൂ`,
  pause: `
    pausa|pausar|pause|pauser|pausez|para|pare|parar|detén|detener|detenga|arrête|arrêter|arrêtez|stoppe|ferma|fermare|stoppa|interrompi
    pausiere|pausieren|stopp|stoppen|halte|halt|anhalten|pauzeer|pauzeren|pauze|stil|stop|paus|på paus|på pause|stanna|stans|tauko|tauolle|tauota|keskeytä|pysäytä|lopeta
    pauza|pauzuj|zapauzuj|pauzę|wstrzymaj|wstrzymać|zatrzymaj|zatrzymać|pozastav|pozastavit|zastav|zastavit|pauzu|пауза|паузу|останови|остановите|остановить|приостанови|стоп|зупини|зупиніть|зупинити|призупини|спри|спрете
    παύση|σταμάτα|σταμάτησε|σταματήστε|pauză|oprește|opri|szünet|szüneteltesd|állítsd|duraklat|duraklatır|durdur|durdurur|dur|jeda|jedakan|hentikan|berhenti|ihinto|itigil|tigil
    tạm dừng|tạm ngưng|dừng|dừng lại|ngừng|หยุด|หยุดชั่วคราว|หยุดเล่น|พัก|一時停止|止めて|停止|ストップ|やめて|暂停|暫停|停止播放|暂停播放|暫停播放|停
    أوقف|أوقفي|وقف|توقف|إيقاف|השהה|השהי|השהיה|עצור|עצרי|תעצור|הפסק|תפסיק|مکث|متوقف|نگه دار
    روکو|روکیں|روک دو|پاز|रोको|रोकें|रोकिए|रोक दो|पॉज|थांब|थांबा|थांबव|थांबवा|विराम|থামাও|থামান|বিরতি|পজ|ਰੋਕੋ|ਰੋਕ ਦਿਓ|ਵਿਰਾਮ|ਪੌਜ਼|થોભાવો|રોકો|અટકાવો|પૉઝ|પોઝ
    நிறுத்து|நிறுத்தவும்|நிறுத்துங்கள்|நிறுத்துங்க|இடைநிறுத்து|இடைநிறுத்தவும்|ఆపు|ఆపండి|ఆపివేయి|ఆపివేయండి|పాజ్|ನಿಲ್ಲಿಸು|ನಿಲ್ಲಿಸಿ|ವಿರಾಮಗೊಳಿಸಿ|ಪಾಸ್|നിർത്തുക|നിർത്തൂ|പോസ്`,
  next: `
    siguiente|próxima|próximo|para la siguiente|para a próxima|para o próximo|seguinte|salta|saltar|omite|omitir|pula|pular|pule|cambia de canción|cambia de tema|muda de música|troca de música
    suivant|suivante|prochain|prochaine|passe cette chanson|saute|sauter|change de chanson|change de musique|prossimo|prossima|successivo|successiva|cambia canzone|cambia brano
    nächste|nächster|nächsten|nächstes|überspringe|überspringen|volgende|volgend|overslaan|sla over|nästa|hoppa över|byt låt|neste|næste|hopp over|spring over|seuraava|seuraavaan|ohita|vaihda kappaletta
    następny|następna|następną|następnego|następnej|kolejny|kolejna|kolejną|pomiń|další|přeskoč|přeskočit|следующий|следующую|следующая|следующему|следующей|дальше|пропусти|пропустить
    наступний|наступну|наступна|наступного|наступної|далі|пропустити|следващ|следваща|следващата|следващия|следващият|следващото|прескочи|пропусни
    επόμενο|παράλειψε|άλλαξε τραγούδι|următoarea|următorul|următoare|sari peste|következő|következőt|következőre|ugord át|sonraki|sıradaki|atla
    berikutnya|selanjutnya|seterusnya|lewati|ganti lagu|langkau|tukar lagu|susunod|laktawan|skip|tiếp theo|bài tiếp theo|bài kế tiếp|kế tiếp|bài tiếp|bài sau|bỏ qua|chuyển bài|qua bài|ถัดไป|ต่อไป|ข้าม|เปลี่ยนเพลง
    次|次の|スキップ|飛ばして|下一首|下一曲|下一个|下一個|下一项|下一項|下首|切歌|跳过|跳過|换歌|換歌|التالي|التالية|تخط|تخطي|הבא|הבאה|דלג|דלגי|بعدی|رد کن|عوض کن
    اگلا|اگلے|چھوڑ دو|अगला|अगले|छोड़ो|छोड़ दो|स्किप|पुढील|पुढचे|पुढचं|वगळा|পরের|পরবর্তী|স্কিপ|ਅਗਲਾ|ਅਗਲੇ|ਸਕਿੱਪ|આગળનું|આગલું|આગળનો|આગલો|પછીનું|સ્કિપ
    அடுத்த|அடுத்தது|ஸ்கிப்|తదుపరి|తర్వాతి|తరువాతి|స్కిప్|ಮುಂದಿನ|ಸ್ಕಿಪ್|അടുത്ത|സ്കിപ്പ്`,
  shuffle: `
    shuffle|aleatorio|aleatoria|aleatório|aleatória|reproducción aleatoria|reprodução aleatória|modo aleatorio|modo aleatório|orden aleatorio|ordem aleatória|aléatoire|lecture aléatoire|casuale|riproduzione casuale
    zufallswiedergabe|zufallsmodus|zufällige wiedergabe|willekeurige volgorde|willekeurig afspelen|blandning|blandningen|blanda|slumpvis uppspelning|tilfeldig rekkefølge|tilfeldig avspilling|blanding|bland|tilfældig afspilning|tilfældig rækkefølge|satunnaistoisto|satunnaistoiston
    losowe odtwarzanie|odtwarzanie losowe|tryb losowy|losowo|náhodné přehrávání|přehrávání náhodné|zamíchej|перемешивание|перемешай|случайный порядок|случайное воспроизведение|вперемешку
    перемішування|перемішай|випадковий порядок|випадкове відтворення|разбъркване|разбъркването|разбъркай|случаен ред|случайно възпроизвеждане|τυχαία αναπαραγωγή|τυχαία σειρά|ανακάτεψε
    redare aleatorie|redarea aleatorie|aleatoriu|amestecă|véletlenszerű lejátszás|véletlenszerű lejátszást|keverés|keverést|karıştır|karıştırmayı|karışık|karışık çal|karışık çalmayı|rastgele|rastgele çal
    acak|rawak|pemutaran acak|putar acak|ngẫu nhiên|phát ngẫu nhiên|xáo trộn|สุ่ม|เล่นแบบสุ่ม|เล่นสุ่ม|แบบสุ่ม|シャッフル|シャッフル再生|随机|隨機|随机播放|隨機播放|随机模式|隨機模式
    عشوائي|العشوائي|عشوائيا|التشغيل العشوائي|الوضع العشوائي|ערבוב|הערבוב|ערבב|תערבב|تصادفی|پخش تصادفی|شافل|شفل|शफ़ल|शफल|यादृच्छिक क्रम|শাফল|ਸ਼ਫਲ|ਬੇਤਰਤੀਬ ਕ੍ਰਮ|શફલ|கலக்கு|ஷஃபிள்|షఫుల్|ಷಫಲ್|ಶಫಲ್|ഷഫിൾ`,
  repeat: `
    repite|repetir|repetición|repita|repete|repetição|répète|répéter|répétition|en boucle|ripeti|ripetere|ripetizione|wiederhole|wiederholen|wiederholung|wiedergabe wiederholen|herhaal|herhalen|herhaling
    upprepa|upprepning|repetera|gjenta|gjentakelse|gentag|gentagelse|toisto|toista uudelleen|powtarzaj|powtórz|powtarzanie|opakuj|opakovat|opakování|повтор|повторяй|повторять|повторение|повторюй|повторення|повтаряй|повтаряне
    επανάλαβε|επανάληψη|repetă|repetare|repetarea|ismételd|ismétlés|ismétlést|tekrarla|tekrar|tekrarı|tekrarlamayı|ulangi|ulang|pengulangan|ulitin|repeat
    lặp|lặp lại|phát lặp lại|ซ้ำ|เล่นซ้ำ|วนซ้ำ|リピート|リピート再生|繰り返し|繰り返して|循环|循環|循环播放|循環播放|重复|重複|重复播放|重複播放|كرر|تكرار|التكرار|חזור על|חזרה|החזרה|تکرار
    دہراؤ|دہرائیں|रिपीट|दोहराओ|दोहराएं|दोहराएँ|पुनरावृत्ती|রিপিট|পুনরাবৃত্তি|ਰਿਪੀਟ|ਦੁਹਰਾਓ|રિપીટ|પુનરાવર્તન|ரிப்பீட்|மீண்டும் இயக்கு|రిపీట్|ರಿಪೀಟ್|ಪುನರಾವರ್ತಿಸಿ|റിപ്പീറ്റ്|ആവർത്തിക്കുക`,
  on: `
    activa|activar|active|activer|activez|ativa|ativar|ative|attiva|attivare|enciende|encender|liga|ligar|ligue|allume|allumer|accendi|an|ein|einschalten|anmachen|aktiviere|aktivieren|aan|aanzetten|inschakelen
    på|aktivera|aktiver|aktivér|päälle|käyttöön|włącz|włączyć|zapni|zapněte|zapnout|включи|включите|включить|увімкни|увімкніть|увімкнути|ввімкни|пусни|пуснете
    ενεργοποίησε|ενεργοποιήστε|activează|pornește|be|aç|açar|etkinleştir|aktifkan|nyalakan|hidupkan|pasang|pasangkan|buksan|bật|mở|เปิด|on|オン|つけて|有効|打开|打開|开启|開啟|启用|啟用|开|開
    فعل|הפעל|הפעילי|תפעיל|روشن|فعال|آن|چالو|चालू|ऑन|চালু|অন|ਚਾਲੂ|ਆਨ|ચાલુ|ઑન|ઓન|ஆன்|ఆన్|ಆನ್|ഓൺ`,
  off: `
    desactiva|desactivar|désactive|désactiver|désactivez|desativa|desativar|desative|disattiva|disattivare|quita|apaga|desliga|desligar|desligue|éteins|éteindre|coupe|couper|spegni|spegnere|togli
    aus|ausschalten|ausmachen|deaktiviere|deaktivieren|uit|uitzetten|uitschakelen|av|fra|inaktivera|deaktiver|deaktivér|sluk|sammuta|pois|pois päältä|pois käytöstä|wyłącz|wyłączyć|vypni|vypněte|vypnout
    выключи|выключите|выключить|отключи|отключить|вимкни|вимкніть|вимкнути|изключи|κλείσε|απενεργοποίησε|απενεργοποιήστε|dezactivează|închide|ki|kapat|kapatır
    nonaktifkan|nyahaktifkan|matikan|tutup|patayin|off|tắt|ปิด|オフ|切って|解除|無効|关闭|關閉|关掉|關掉|关|關|取消|停用|أطفئ|عطل|ألغ|כבה|כבי|תכבה|בטל|خاموش|قطع|غیرفعال|غیر فعال
    آف|بند|बंद|ऑफ|বন্ধ|অফ|ਬੰਦ|ਆਫ|બંધ|ઑફ|ઓફ|ஆஃப்|முடக்கு|முடக்கவும்|ఆఫ్|ಆಫ್|ഓഫ്`,
  music: `
    música|reproducción|reprodução|musique|lecture|musica|riproduzione|musik|wiedergabe|muziek|weergave|musiken|musikken|musikk|uppspelningen|afspilningen|avspillingen|musiikki|musiikkia|musiikin
    muzykę|muzyka|muzyki|odtwarzanie|hudbu|hudba|muziku|přehrávání|музыку|музыка|воспроизведение|музику|музика|відтворення|музиката|възпроизвеждането|μουσική|αναπαραγωγή
    muzică|muzica|redarea|zenét|zene|lejátszást|müziği|müzik|çalmayı|musiknya|muzik|pemutaran|musika|music|tugtog|nhạc|bản nhạc|ดนตรี|เพลง|音楽|音乐|音樂
    موسيقى|الموسيقى|تشغيل|التشغيل|מוזיקה|המוזיקה|מוסיקה|המוסיקה|השמעה|ההשמעה|موسیقی|موزیک|پخش|آهنگ|میوزک|संगीत|म्यूजिक|म्यूझिक|সঙ্গীত|সংগীত|মিউজিক|গান|ਸੰਗੀਤ|સંગીત|இசை|இசையை|సంగీతం|సంగీతాన్ని|మ్యూజిక్|ಸಂಗೀತ|ಸಂಗೀತವನ್ನು|സംഗീതം`,
  track: `
    canción|pista|tema|faixa|canção|chanson|morceau|piste|titre|canzone|traccia|brano|pezzo|lied|stück|titel|song|track|nummer|liedje|låt|låten|sång|sången|spår|spåret|sang|sangen|låta|spor|sporet|nummeret|kappale|kappaleen|kappaleeseen|biisi|biisin
    utwór|utworu|piosenkę|piosenka|piosenki|kawałek|skladbu|skladba|písničku|písnička|píseň|песню|песня|песне|трек|треку|пісню|пісня|пісні|песен|песента|парче|парчето|τραγούδι|κομμάτι
    melodia|melodie|piesa|piesă|számot|szám|számra|dalt|dal|dalra|şarkı|şarkıyı|şarkıya|parça|parçayı|parçaya|lagu|lagunya|trek|media|kanta|kantang|bài hát|bài hát này|bài này|เพลงนี้|รายการ|曲|この曲|トラック|この|歌|歌曲|这首歌|這首歌|这首|這首
    أغنية|الأغنية|مقطع|المقطع|שיר|השיר|לשיר|רצועה|הרצועה|קטע|ترانه|قطعه|گانا|گانے|ٹریک|गाना|गाने|गीत|ट्रैक|ट्रॅक|गाणे|गाणं|গানটি|গানটা|গানে|ট্র্যাক|ਗਾਣਾ|ਗਾਣੇ|ਗੀਤ|ਟਰੈਕ|ગીત|ગાણું|ટ્રૅક|ટ્રેક
    பாட்டு|பாட்டை|பாடல்|பாடலை|பாடலுக்கு|டிராக்|పాట|పాటను|పాటకు|ట్రాక్|ಹಾಡು|ಹಾಡನ್ನು|ಹಾಡಿಗೆ|ಟ್ರ್ಯಾಕ್|പാട്ട്|പാട്ടിലേക്ക്|ഗാനം|ട്രാക്ക്`,
  all: `
    todo|toda|todas|todos|canciones|pistas|lista|playlist|tudo|músicas|faixas|tout|toute|toutes|tous|chansons|morceaux|pistes|liste|tutto|tutta|tutti|tutte|brani|canzoni|alle|alles|lieder|songs|tracks|ganze|nummers|hele|sange|sangene|alla|låtar|låtarna|allt|sånger|kaikki|kappaleet
    wszystko|wszystkie|utwory|całą|listę|vše|všechno|všechny|skladby|celý|seznam|все|всё|весь|список|песни|плейлист|всі|усі|увесь|всички|όλα|όλη|όλες|λίστα|τραγούδια|toate|melodiile|piesele|összes|összeset|minden|bütün|tüm|tümünü|hepsini|şarkıları|listeyi
    semua|lahat|tất cả|danh sách|ทั้งหมด|ทุกเพลง|全曲|すべて|全部|全ての曲|すべての曲|所有|列表|全部歌曲|الكل|كل|الأغاني|القائمة|הכל|כל|השירים|הרשימה|همه|آهنگ‌ها|سب|सभी|सब|सगळी|गाणी|सर्व|সব|সবগুলো|ਸਾਰੇ|બધા|எல்லா|அனைத்து|అన్ని|ಎಲ್ಲಾ|എല്ലാ`,
  one: `
    una|uno|una canción|uma|une|un|una canzone|eins|een|et|yhtä|jeden|jedną|jednu|одну|один|една|ένα|o melodie|bir|satu|isa|một|một bài|เพลงเดียว|1曲|一曲|1曲だけ|单曲|單曲|一首|واحدة|אחד|یک|ایک|एक|একটি|এক|ਇੱਕ|એક|ஒரு|ఒక|ಒಂದು|ഒരു`,
  ask: `
    puedes|podrías|pode|poderia|você pode|você poderia|peux tu|pourrais tu|tu peux|tu pourrais|pouvez vous|pourriez vous|puoi|potresti|kannst du|könntest du|kun je|kan je|kunt u|zou je|kan du|voisitko|możesz|mógłbyś|mogłabyś|můžeš|můžete
    можешь|можете|можеш|μπορείς|poți|tudnád|mısın|misin|musun|müsün|bisa|boleh|くれる|くれますか|もらえる|もらえますか|できる|يمكنك|هل يمكنك|אתה יכול|אפשר|می‌توانی|میتونی`,
  silent: `
    el|la|los|las|lo|le|les|l|d|de|du|des|die|das|der|den|dem|dit|deze|het|il|i|gli|o|a|os|as|al|allo|del|della|da|à|au|aux|to|det|az|η|το|τη|την|τα|της|ang|ng|na|sa|en|em|in|su|ab|af|op|modus|modo|mode|mod|modalità|mód|tryb|režim|режим
    esta|este|essa|esse|cette|ce|questa|questo|diese|dieses|diesen|dieser|denne|dette|den här|tämä|ten|tę|tuto|tuhle|эту|этот|цю|цей|тази|този|αυτό|această|ezt|bu|ini|ito|itong|này|هذه|هذا|הזה|הזאת|این|یہ|اس|यह|इस|हे|এই|ਇਹ|ਇਸ|આ|இந்த|ఈ|ಈ|ഈ
    pasa|pasar|ve|vai|passe|passer|va|passa|passa alla|vai alla|salta alla|vete|geh|gehe|spring|springe|wechsle|zum|zur|ga|naar|gå|hoppa|byt|till|stäng|hopp|bytt|skift|til|slå|siirry|vaihda|przejdź|do|přejdi|на|к|до|в|към|перейди|переключи|переключись|перемкни|премини|мини|κάνε|πήγαινε|στο|σε|treci|sari|mergi|pe|ugorj|kapcsold|meg
    geç|geçer|ke|lompat|pindah|pergi|chuyển|qua|chuyển sang|ไป|ไปที่|ข้ามไป|进|切到|切换到|切換到|跳到|换到|換到|انتقل|إلى|מעבר|עבור|עברי|תעבור|את|برو|به|را|رو|جاؤ|جائیں|جاو|پر|کو|जाओ|जाएं|जाएँ|पर|को|जा|যাও|যান|ਜਾਓ|ਤੇ|ਨੂੰ|જાઓ|પર|செல்|செல்லவும்|వెళ్లు|వెళ్ళు|వెళ్లండి|ಹೋಗಿ|പോകുക|പോകൂ
    por favor|porfa|porfavor|s il te plaît|s il vous plaît|stp|svp|bitte|mal|per favore|per piacere|alsjeblieft|alstublieft|graag|snälla|tack|takk|tak|vær så snill|kiitos|proszę|prosím|пожалуйста|будь ласка|моля|παρακαλώ|te rog|vă rog|kérlek|kérem|lütfen|tolong|dong|ya|sila|nga|paki|naman
    hãy|làm ơn|đi|nhé|giúp tôi|giúp mình|chế độ|ช่วย|กรุณา|หน่อย|ให้หน่อย|ครับ|ค่ะ|คะ|นะ|โหมด|การ|ที|を|に|へ|で|して|にして|モード|ください|下さい|てください|お願い|お願いします|ね|よ|请|請|帮我|幫我|给我|給我|麻烦|麻煩|把|吧|一下|谢谢|謝謝|模式|了
    من فضلك|لو سمحت|مؤقتا|مؤقت|وضع|בבקשה|מצב|لطفا|کن|کنید|کرو|کریں|کر دو|پلیز|مہربانی کرکے|عارضی طور پر|कृपया|प्लीज़|करो|करें|कर दो|करा|कर|द्या|कीजिए|প্লিজ|দয়া করে|করো|করুন|কর|দাও|দিন|ਕਿਰਪਾ ਕਰਕੇ|ਪਲੀਜ਼|ਕਰੋ|ਦਿਓ|કૃપા કરીને|પ્લીઝ|કરો
    தயவுசெய்து|ப்ளீஸ்|செய்|செய்யவும்|செய்யுங்கள்|దయచేసి|ప్లీజ్|చేయి|చేయండి|చెయ్యి|చెయ్యండి|ದಯವಿಟ್ಟು|ಪ್ಲೀಸ್|ಮಾಡಿ|ಮಾಡು|ദയവായി|പ്ലീസ്|ചെയ്യുക|ചെയ്യൂ|താൽക്കാലികമായി`,
};

/** Accents, short vowels, hamzas, nuktas and joiners that people often leave out. */
const OPTIONAL_MARK_RE =
  /[\u0300-\u036F\u064B-\u0655\u0640\u093C\u09BC\u0A3C\u0ABC\u200B-\u200D\uFE0F]/gu;
/** Scripts written without spaces: a word may begin right after another one. */
const UNSPACED_LETTER_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}ー]/u;
const WORD_CHARACTER_RE = /[\p{L}\p{M}\p{N}]/u;

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(OPTIONAL_MARK_RE, '')
    .replace(/[يى]/gu, 'ی')
    .replace(/ك/gu, 'ک')
    .replace(/['’\-\s]+/gu, ' ')
    .trim();
}

const KIND_BY_WORD: ReadonlyMap<string, WordKind> = new Map(
  (Object.entries(WORDS) as [WordKind, string][]).flatMap(([kind, words]) =>
    words.split(/[|\n]/u).flatMap((word) => {
      const folded = fold(word);
      return folded ? [[folded, kind] as const] : [];
    }),
  ),
);
const LONGEST_WORD = Math.max(...Array.from(KIND_BY_WORD.keys(), (word) => word.length));

function isUnspaced(character: string | undefined): boolean {
  return character !== undefined && UNSPACED_LETTER_RE.test(character);
}

/** Every kind of word the request holds, or null when it holds another word. */
function readWordKinds(prompt: string): Set<WordKind> | null {
  const text = fold(prompt);
  const kinds = new Set<WordKind>();
  let index = 0;
  while (index < text.length) {
    if (/[\s.!~,،、。！～…?？¿؟]/u.test(text.charAt(index))) {
      index += 1;
      continue;
    }
    let length = Math.min(LONGEST_WORD, text.length - index);
    for (; length > 0; length -= 1) {
      const end = index + length;
      if (!KIND_BY_WORD.has(text.slice(index, end))) continue;
      const next = text.charAt(end);
      if (!WORD_CHARACTER_RE.test(next) || isUnspaced(text[end - 1]) || isUnspaced(next)) break;
    }
    const kind = KIND_BY_WORD.get(text.slice(index, index + length));
    if (!kind) return null;
    kinds.add(kind);
    index += length;
  }
  return kinds;
}

/**
 * The English form of a basic player command in another app language, such as
 * "pause the music" for "Pausa la música", or null when the request is no such
 * command or says anything beside it.
 */
export function readForeignControl(prompt: string): string | null {
  const kinds = readWordKinds(prompt);
  if (!kinds || (/[?？¿؟]/u.test(prompt) && !kinds.has('ask'))) return null;
  const starts = kinds.has('on') || kinds.has('play');
  const stops = kinds.has('off') || kinds.has('pause');
  const namesMusic = kinds.has('music') || kinds.has('track') || kinds.has('all');
  if (kinds.has('shuffle') || kinds.has('repeat')) {
    if ((kinds.has('shuffle') && kinds.has('repeat')) || kinds.has('next') || (starts && stops)) {
      return null;
    }
    // "Play one random song" asks for one track, not for a mode of the whole room.
    if (kinds.has('shuffle') && kinds.has('one')) return null;
    if (kinds.has('shuffle')) return stops ? 'turn off shuffle' : 'turn on shuffle';
    if (stops) return 'turn off repeat';
    if (kinds.has('all')) return 'repeat all songs';
    return kinds.has('one') || kinds.has('track') ? 'repeat this song' : 'turn on repeat';
  }
  if (kinds.has('one')) return null;
  if (kinds.has('next')) return stops || kinds.has('all') ? null : 'play the next track';
  if (kinds.has('pause')) return kinds.has('play') || kinds.has('off') ? null : 'pause the music';
  if (kinds.has('off')) return starts || !namesMusic ? null : 'pause the music';
  if (kinds.has('play')) return 'play the music';
  return namesMusic && (kinds.has('on') || kinds.has('put')) ? 'play the music' : null;
}

export const controlWordsForTests = { fold, words: WORDS };
