#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KO } from 'content-shield/languages/ko';
import { EN } from 'content-shield/languages/en';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = path.join(repoRoot, 'src', 'chat', 'profanity-patterns.generated.json');

export interface ProfanityPatterns {
  readonly korean: string;
  readonly english: string;
  readonly accountEnglish: string;
}

/**
 * Dictionary entries the chat filter leaves alone. Each one is an everyday word
 * (김치, 빨간, German "die") or sits inside many of them (년 in 청년, 색 in 검색,
 * 고자 in 하고자), so masking it hides far more ordinary talk than swearing.
 * Longer entries built on them (김치녀, 미친놈, 죽어라) stay in the filter.
 */
export const ORDINARY_WORDS: readonly string[] = [
  // Korean: single letters and chat abbreviations with an everyday reading
  ...['년', '색', '엿', '질', 'ㅈ', 'ㄱㅅ', 'ㅈㅈ', 'ㅁㅊ', 'ㅂㄷㅂㄷ'],
  // Korean: everyday words
  ...['거유', '걸레', '고자', '급식', '김치', '꺼져', '남창', '네 엄마', '노모', '노예'],
  ...['된장', '뒤져', '뒤지다', '뒤질', '때끼', '망가', '망할', '미쳤어', '미친', '발기'],
  ...[
    '부들부들',
    '비열한',
    '빨간',
    '빨다',
    '빨아주다',
    '사정',
    '세끼',
    '썩을',
    '애자',
    '야사',
    '에로',
  ],
  ...['왕따', '유모', '음모', '자위', '장애인', '정신나갔어', '정신병', '정액', '제정신이야'],
  ...['죽어', '직촬', '처녀', '콘대', '타락', '하드코어', '한국남자', '한남', '항문', '호로'],
  // The same words in Latin letters, and romanized entries that are words or names
  ...['aeja', 'agari', 'balgi', 'bdbd', 'biyeolhan', 'cheonyeo', 'ero', 'eumo', 'geolle'],
  ...['goja', 'gs', 'hadeukoa', 'hangmun', 'hannam', 'horo', 'inuma', 'j', 'jangaein', 'jawi'],
  ...['jejeongsiniya', 'jeongaek', 'jeongsinagasseo', 'jeongsinbyeong', 'jikchwal', 'jil', 'jn'],
  ...['jolla', 'jonna', 'jot', 'jotka', 'jugeo', 'jukeo', 'kkeojyeo', 'manga', 'manghal', 'michi'],
  ...['michin', 'michyeosseo', 'namchang', 'ne eomma', 'nimi', 'nomo', 'noye', 'nyeon'],
  ...['dwijida', 'dwijil', 'geoyu', 'ppalda', 'pparajuda', 'sajeong', 'sekki', 'ssb'],
  ...['sseogeul', 'tarak', 'ttaekki', 'wangtta', 'yasa', 'yudu', 'yumo'],
  // English entries that are plain words in English or in another app language
  ...['die', 'dik', 'ho', 'kil', 'kill', 'kok', 'mf', 'murder', 'retard', 'retards'],
  ...['tit', 'titmouse'],
];

/** Entries that are ordinary only when the text after them matches. */
const ORDINARY_BEFORE: Readonly<Record<string, string>> = {
  개년: '\\s?계획|도|간',
  닥쳐: '\\s?(?:오는|오고|온|올|왔|와)|서',
  불알: '림|아',
  새끼: '\\s?(?:손가락|손톱|발가락|발톱|고양이|강아지|곰|호랑이|사자|돼지|오리|판다|펭귄|토끼|여우|늑대|거북|(?:를\\s?)?낳)',
  섹스: '폰|텟|테트',
  시발: '점|역|택시',
  씨발: '휘',
  씹: '[는다어었으은을고히혀혔힌힐힘기던지자게습네니]',
  외퀴: '즈',
  조까: '지',
  졸라: '매(?![워운우])|[맨서대댔댄야도봐요]',
  좇: '[는아았으은을고다기던지자게습]',
  창녀: '석',
  // The Filipino "please" prefix, as in paki-play
  paki: '-',
};

/**
 * Longer ordinary words that hide an entry (전염병, 닮은꼴, 미니미, 처음경험
 * written without a space). They are matched and kept, so the entry inside is never
 * looked at. This replaces a lookbehind, which Safari before 16.4 rejects.
 */
const ORDINARY_AROUND: readonly string[] = [
  '(?:무지|번|안|조|날|베|지우|시|덮|소|공|부침|아무|찌|마|깔)개',
  '(?:[\\d두세네몇열러]개(?=같은|소리)|한개(?=같은데))',
  '(?:\\d|[몇삼사오육칠팔구십])\\s?개년',
  '(?:\\d|러)\\s?개색',
  '[가-힣]니(?=\\s?(?:엄마|미|기미|[보자]지))',
  '[가-힣][네내](?=\\s?[보자]지)',
  '[가-힣][보자]지',
  '(?:\\d\\s?시발|[다역잠동즉임출수일]시발(?=[매견라표생전송걸동행급]))',
  '(?:에밀|[를을])\\s?졸라',
  '[가-힣](?:천민|후장|은꼴|음경|유두)',
  '[전감]염병',
  '[건한]강간',
  '[세관단시기]계집',
  '[곱읽]씹',
  '[가-힣]몰카(?=[페드테트])',
  '나아가리',
  '들이닥쳐',
  '세종북',
  '연애무',
  '유니섹스',
  '[ㅇㅈ]ㅈ(?=같|까|[되된될됨됐됬])',
  '최근친',
];

/**
 * 보지 and 자지 are also the commonest forms of "see" and "sleep" (보지 마세요,
 * 뭐 보지?, 자지 않는, 여자지만). Only their use as a noun is masked.
 */
export const NOUN_ONLY_WORDS: readonly string[] = ['보지', '자지'];
const NOUN_ONLY_PATTERNS: readonly string[] = [
  '(?:[보자]지){2,}',
  '(?:개|씹|좆|[니네내]\\s?)[보자]지(?!\\s*(?:[않안못말마도는만요뭐왜든나잖러]|그래|그랬))',
  '[보자]지(?:[가를에의털년놈빨]|구멍)(?!\\s*(?:[가-힣]+\\s+)?[않안못말마])',
  '[보자]지\\s?빨[아았고]',
];

/** Insults built on ordinary entries (년, ㅈ, 미친) that the dictionary does not list. */
const INSULT_PATTERNS: readonly string[] = [
  'ㅈ(?:같은|같|까(?!지)|[되된될됨됐됬])',
  '(?:나쁜|미친|썅)\\s?년(?!도)',
  '(?:걸레|김치)년(?![도간])',
  '[이저그]\\s?년아(?!니)',
  '미친\\s놈',
];

/**
 * Phrases in which an English entry is an ordinary word of another app language:
 * Danish and Swedish "slut" (finished), as in "Sangen er slut".
 */
const ORDINARY_PHRASES: readonly string[] = ['(?:\\b(?:er|var|tar|til|till)|är)\\s+slut\\b'];

/** Too common inside a sentence, but plain abuse as a whole message. */
const WHOLE_MESSAGE_PATTERN = '^(?:보지|자지|꺼져|죽어)(?=[^가-힣]*$)';

export function buildPatterns(): ProfanityPatterns {
  const words = new Set<string>();
  const accountEnglishWords = new Set<string>();

  for (const entry of KO.words) {
    if (entry.severity < 2) continue;
    for (const variation of entry.variations ?? []) words.add(variation.toLowerCase());
  }
  for (const entry of EN.words) {
    if (entry.severity < 2) continue;
    const word = entry.word.toLowerCase();
    words.add(word);
    accountEnglishWords.add(word);
    for (const variation of entry.variations) {
      const normalized = variation.toLowerCase();
      words.add(normalized);
      accountEnglishWords.add(normalized);
    }
  }

  // An exception for a word the dictionary no longer has is a leftover.
  for (const word of [...ORDINARY_WORDS, ...NOUN_ONLY_WORDS, ...Object.keys(ORDINARY_BEFORE)]) {
    if (!words.has(word)) throw new Error(`[profanity-patterns] Not in the dictionary: ${word}`);
  }
  for (const word of [...ORDINARY_WORDS, ...NOUN_ONLY_WORDS]) words.delete(word);

  const korean: string[] = [];
  const english: string[] = [];
  for (const word of words) {
    if (!word) continue;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (/[\uAC00-\uD7AF\u3131-\u3163]/.test(word)) korean.push(escaped);
    else english.push(escaped);
  }

  const inContext = (word: string): string =>
    ORDINARY_BEFORE[word] ? `${word}(?!${ORDINARY_BEFORE[word]})` : word;

  // Longest first; the stable sort keeps source insertion order for
  // equal-length alternatives.
  korean.sort((a, b) => b.length - a.length);
  const koreanSwearing = [
    WHOLE_MESSAGE_PATTERN,
    ...NOUN_ONLY_PATTERNS,
    ...INSULT_PATTERNS,
    ...korean.map(inContext),
  ];
  english.sort((a, b) => b.length - a.length);
  const accountEnglish = [...accountEnglishWords]
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);
  return {
    // In both patterns the only capture group holds the ordinary words, which the
    // filter keeps. It comes last, so a swear word that starts at the same letter wins.
    korean: `${koreanSwearing.join('|')}|(${ORDINARY_AROUND.join('|')})`,
    english: `\\b(?:${english.map(inContext).join('|')})\\b|(${ORDINARY_PHRASES.join('|')})`,
    // Account nicknames intentionally use only the EN source, without the chat
    // exceptions. The broader chat `english` bucket also contains romanized KO
    // entries.
    accountEnglish: `\\b(?:${accountEnglish.join('|')})\\b`,
  };
}

export function generateProfanityPatternsSource(): string {
  return `${JSON.stringify(buildPatterns(), null, 2)}\n`;
}

async function main(): Promise<void> {
  const output = generateProfanityPatternsSource();
  const checkOnly = process.argv.slice(2).includes('--check');

  if (checkOnly) {
    let current = '';
    try {
      current = await readFile(outputPath, 'utf8');
    } catch {
      // Report the same actionable command for a missing or stale artifact.
    }
    if (current !== output) {
      console.error(
        '[profanity-patterns] Generated artifact is stale. Run npm run generate:profanity-patterns.',
      );
      process.exitCode = 1;
    } else {
      console.log(
        '[profanity-patterns] PASS: generated patterns match content-shield and the chat exceptions.',
      );
    }
  } else {
    await writeFile(outputPath, output, 'utf8');
    console.log(`[profanity-patterns] Wrote ${path.relative(repoRoot, outputPath)}.`);
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) await main();
