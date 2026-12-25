import { describe, it, expect } from 'vitest';
import { KO } from 'content-shield/languages/ko';
import { EN } from 'content-shield/languages/en';
import { NOUN_ONLY_WORDS, ORDINARY_WORDS } from '../../../scripts/generate-profanity-patterns.mts';
import { filterProfanity } from '../profanity.ts';

function sourceWords(): string[] {
  const words = new Set<string>();
  for (const entry of KO.words) {
    if (entry.severity >= 2) {
      for (const variation of entry.variations ?? []) words.add(variation.toLowerCase());
    }
  }
  for (const entry of EN.words) {
    if (entry.severity >= 2) {
      words.add(entry.word.toLowerCase());
      for (const variation of entry.variations) words.add(variation.toLowerCase());
    }
  }
  return [...words].filter(Boolean);
}

// The word set is sourced from content-shield (severity >= 2). These tests
// avoid pinning the exact dictionary: they assert the filter's *behavioural
// contract* (length-preserving masking, word-boundary matching for English,
// case-insensitivity, clean-text passthrough) plus the documented Cassidy
// false-positive regression. A single strong English token is used to prove
// masking actually fires.

describe('profanity', () => {
  it('masks every selected source variation that is not a listed exception', () => {
    const exceptions = new Set([...ORDINARY_WORDS, ...NOUN_ONLY_WORDS]);
    const unmasked = sourceWords().filter((word) => {
      // Leet spellings that start or end in a symbol have no word boundary there.
      if (exceptions.has(word) || !/^[\w가-힣ㄱ-ㅣ].*[\w가-힣ㄱ-ㅣ]$|^.$/.test(word)) return false;
      return filterProfanity(`a ${word}!`) === `a ${word}!`;
    });
    expect(unmasked).toEqual([]);
  });

  it.each([
    '우와 음질 진짜 좋네요',
    '질문 있어요',
    '2026년 노래 검색해줘',
    '보라색 조명이랑 무지개색 조명',
    '방탄소년단 색소폰 솔로',
    '김치찌개랑 된장찌개 먹고 빨간 버튼 눌러요',
    '사정이 있어서 하루 세끼 급식만 먹어요',
    '한남동 가는 길',
    '스포일러니까 보지 마세요',
    '들어보지 않을래? 오늘 뭐 보지?',
    '화면을 보지를 못했어요. 아직 보지도 않았어요',
    '아직 자지 않는 사람? 왜 안 자지?',
    '여자지만 혼자지',
    '새끼손가락 걸고 새끼 고양이 보러 가요',
    '소리가 자꾸 꺼져요',
    '죽어도 못 보내',
    '미친 듯이 좋아요',
    '전염병 감염병 시발점',
    '닮은꼴 미니미 피아노예요',
    '아니 엄마가 동네 엄마들이랑 왔어요',
    '엄마를 졸라서 샀어요',
    '껌을 씹는 소리를 곱씹어 봐요',
    '꿈을 좇는 사람',
    '5개년 계획을 알리고자 해요',
    '강조까지 처음경험 개발기간 최근친구',
    'ㅇㅈ ㄱㅅ ㅈㅅ ㅈㅈ',
    'J Balvin and j-hope',
    'Die Musik ist gut, ho capito',
    'Paki-play ulit, el este pregătit, version retardée',
    '한 박자 뒤질 수 있어요',
    '동시발매 즉시발송 임시발행 출시발표',
    '동시발생 했어요',
    '두개같은데요, 3개같은데',
    '스피커 두개소리',
    '허리띠 졸라매고',
    '고양이가 새끼 낳았대',
    '재즈 섹스텟 연주, 섹스테트',
    '그만 보지 빨리 와요',
    'ㅇㅈ같은데 ㅇㅈ까지',
    '나쁜 년도 말고 이년아니고 삼년',
    'Il y a du retard sur le son, des retards',
    'Det sker tit',
    'Låten är slut',
    'Det sidste medieelement er slut',
  ])('leaves everyday talk alone: %s', (text) => {
    expect(filterProfanity(text)).toBe(text);
  });

  it.each([
    ['야 시발 뭐야', '야 ** 뭐야'],
    ['개새끼야', '***야'],
    ['이 개년아', '이 **아'],
    ['무지개새끼', '무지개**'],
    ['미친놈이 또라이네', '***이 ***네'],
    ['좆같은 소리', '*** 소리'],
    ['씹 좆', '* *'],
    ['졸라 시끄러워', '** 시끄러워'],
    ['ㅅㅂ ㅈㄴ ㄱㅅㄲ', '** ** ***'],
    ['니 엄마', '****'],
    ['니 보지', '****'],
    ['아 자지를 보지가', '아 *** ***'],
    ['보지를 빨', '*** 빨'],
    ['꺼져!', '**!'],
    ['김치녀', '***'],
    ['fuck야', '****야'],
    ['자지 빨아줘', '*****줘'],
    ['보지 빨아', '*****'],
    ['ㅈ같네 ㅈ같은', '**네 ***'],
    ['ㅈ까 ㅈ됐다', '** **다'],
    ['썅년 나쁜년', '** ***'],
    ['걸레년 김치년아', '*** ***아'],
    ['이년아', '***'],
    ['미친 년 미친 놈', '**** ****'],
    ['한 개소리', '한 ***'],
    ['졸라매워', '**매워'],
    ['you slut, tits, retarded', 'you ****, ****, ********'],
  ])('still masks swearing: %s', (text, masked) => {
    expect(filterProfanity(text)).toBe(masked);
  });

  describe('filterProfanity', () => {
    it('returns an empty string unchanged', () => {
      expect(filterProfanity('')).toBe('');
    });

    it('leaves clean text untouched', () => {
      const clean = 'hello world, how is the show going tonight';
      expect(filterProfanity(clean)).toBe(clean);
    });

    it('preserves overall length when masking (asterisk-per-char)', () => {
      const dirty = 'fuck';
      const masked = filterProfanity(dirty);
      expect(masked).toHaveLength(dirty.length);
      expect(masked).toBe('*'.repeat(dirty.length));
    });

    it('is case-insensitive for English tokens', () => {
      expect(filterProfanity('FUCK')).toBe('****');
    });

    it('masks only the matched token, not the surrounding words', () => {
      const out = filterProfanity('oh fuck that');
      expect(out.startsWith('oh ')).toBe(true);
      expect(out.endsWith(' that')).toBe(true);
      expect(out).not.toContain('fuck');
    });
  });

  describe('filter identity as the match signal', () => {
    it('keeps empty and clean text identical', () => {
      expect(filterProfanity('')).toBe('');
      expect(filterProfanity('a perfectly normal sentence')).toBe('a perfectly normal sentence');
    });

    it('does not flag legitimate words that embed a token (Cassidy regression)', () => {
      // English matching is word-boundary'd specifically so names like
      // "Cassidy" / "classic" don't trip the "ass" family.
      expect(filterProfanity('Cassidy')).toBe('Cassidy');
      expect(filterProfanity('a classic assignment')).toBe('a classic assignment');
    });

    it('detects a standalone English token', () => {
      expect(filterProfanity('what the fuck')).not.toBe('what the fuck');
    });
  });

  describe('filter match consistency', () => {
    it('matched text is changed by filterProfanity', () => {
      const dirty = 'fuck this';
      expect(filterProfanity(dirty)).not.toBe(dirty);
    });

    it('text not flagged is left identical by the filter', () => {
      const clean = 'see you at the concert';
      expect(filterProfanity(clean)).toBe(clean);
    });
  });
});
