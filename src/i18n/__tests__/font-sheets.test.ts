/**
 * The app's generated font sheets in css/fonts/app/ (scripts/fonts/build-font-sheets.mts).
 *
 * The range edits make each script come from exactly one family, so the
 * browser never picks a second family for it and the Korean and English UIs
 * draw the same content with the same faces:
 * - Inter draws every code point its cmap has inside its Google subset ranges,
 *   and, from its symbol faces (owner decision 2026-11-17), the symbols the
 *   full Inter has that its Google subsets lack (※ ― ‥ ‰ ‼ → ≤ ≈ ★ ...), each
 *   face declaring its cmap. Those code points are cut from the four CJK
 *   families by Inter's cmap, never by its declared ranges, so a mark no Inter
 *   face has (the soft hyphen) stays in the CJK families instead of falling to
 *   a device font.
 * - Hangul Pretendard draws is only in MUSIXQUARE Hangul (owner decision
 *   2026-11-02), the Hangul it lacks only in Noto Sans KR, and kana only in
 *   Noto Sans JP.
 * - Invisible and space marks Inter's subsets lack belong to no CJK family.
 * - A CJK face declares only what its file draws, so no character makes the
 *   browser download a shard that cannot draw it.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildFontSheets, readCheckOption } from '../../../scripts/fonts/build-font-sheets.mts';
import {
  fontCodePoints,
  formatUnicodeRange,
  openFontFile,
  parseFontFaceRules,
  parseUnicodeRange,
  readFontSources,
  readHangulFaces,
  type FontFaceRule,
} from '../../../scripts/fonts/font-files.mts';
import { APP_FONT_SHEETS } from '../app-font-contract.ts';

const ROOT = resolve('.');
const GENERATED_SHEETS = APP_FONT_SHEETS.filter(({ path }) => path.startsWith('css/fonts/app/'));
const CJK_SHEET_IDS = ['font-noto-kr', 'font-noto-jp', 'font-noto-sc', 'font-noto-tc'] as const;

type Range = readonly [number, number];
const HANGUL: readonly Range[] = [
  [0x1100, 0x11ff],
  [0x3130, 0x318f],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xd7b0, 0xd7ff],
];
const KANA: readonly Range[] = [
  [0x3040, 0x30ff],
  [0x31f0, 0x31ff],
  [0xff66, 0xff9f],
];
const INVISIBLE: readonly Range[] = [
  [0x200b, 0x200f],
  [0x202f, 0x202f],
  [0x2060, 0x2064],
  [0xfeff, 0xfeff],
];
/**
 * Inside Inter's declared ranges, missing from every Inter face, drawn by Noto
 * Sans KR: the soft hyphen, which the full Inter lacks too. Since the symbol
 * faces (owner decision 2026-11-17), Inter draws the other marks the Google
 * subsets lack and its ranges claim (‐ ― ‖ ‡ ‥ ‰ ‵ ※ ‼ ⁂ and more).
 */
const MARKS_INTER_LACKS = [0x00ad];
/**
 * Inter's symbol faces, cut from the full Inter (fonts/inter-symbol-faces.json),
 * in sheet order after Google's seven, with the number of code points each
 * declares: its cmap.
 */
const SYMBOL_FACES = [
  ['inter-symbols-spaces.woff2', 15],
  ['inter-symbols-punctuation.woff2', 49],
  ['inter-symbols-arrows.woff2', 34],
  ['inter-symbols-math.woff2', 19],
  ['inter-symbols-letterlike.woff2', 55],
  ['inter-symbols-fractions.woff2', 59],
  ['inter-symbols-shapes.woff2', 49],
] as const;

const inRanges = (codePoint: number, ranges: readonly Range[]): boolean =>
  ranges.some(([start, end]) => codePoint >= start && codePoint <= end);

const isHangul = (codePoint: number): boolean =>
  inRanges(codePoint, HANGUL) || /\p{Script=Hangul}/u.test(String.fromCodePoint(codePoint));

const isKana = (codePoint: number): boolean =>
  inRanges(codePoint, KANA) ||
  /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(String.fromCodePoint(codePoint));

function sheetPath(id: string): string {
  const sheet = APP_FONT_SHEETS.find((entry) => entry.id === id);
  if (!sheet) throw new Error(`Unknown app font sheet ${id}`);
  return sheet.path;
}

async function readRules(id: string): Promise<readonly FontFaceRule[]> {
  return parseFontFaceRules(await readFile(join(ROOT, sheetPath(id)), 'utf8'));
}

async function declaredCodePoints(id: string): Promise<Set<number>> {
  const declared = new Set<number>();
  for (const rule of await readRules(id)) {
    for (const codePoint of parseUnicodeRange(rule.unicodeRange ?? '')) declared.add(codePoint);
  }
  return declared;
}

/** Code points a sheet's faces really draw: each file's cmap inside its own declared range. */
async function drawnCodePoints(id: string): Promise<Set<number>> {
  const drawn = new Set<number>();
  for (const rule of await readRules(id)) {
    const declared = parseUnicodeRange(rule.unicodeRange ?? '');
    const file = resolve(dirname(join(ROOT, sheetPath(id))), rule.url);
    for (const codePoint of fontCodePoints(await openFontFile(file))) {
      if (declared.has(codePoint)) drawn.add(codePoint);
    }
  }
  return drawn;
}

describe('generated app font sheets', () => {
  it('are the generator output byte for byte', async () => {
    const built = await buildFontSheets(ROOT);
    expect(built.map(({ path }) => path)).toEqual(GENERATED_SHEETS.map(({ path }) => path));
    for (const { path, css } of built) {
      expect(await readFile(join(ROOT, path), 'utf8'), path).toBe(css);
    }
  }, 60_000);

  it('declare one family per sheet with the numbered CJK shards only', async () => {
    const counts: Record<string, number> = {};
    for (const sheet of GENERATED_SHEETS) {
      const rules = await readRules(sheet.id);
      expect(new Set(rules.map(({ family }) => family)), sheet.path).toEqual(
        new Set([sheet.family]),
      );
      counts[sheet.id] = rules.length;
    }
    // Inter: Google's seven subsets and the seven symbol faces. The symbol
    // faces empty Noto Sans KR #113 (▲ ▶) and Noto Sans SC #91 (‐ ‑ ‒ ― ‖ ‡ ‥ ‰
    // ‵ ‼ ⁉ ⁴), which are dropped.
    expect(counts).toEqual({
      'font-inter': 14,
      'font-hangul': 87,
      'font-noto-kr': 52,
      'font-noto-jp': 120,
      'font-noto-sc': 94,
      'font-noto-tc': 98,
      'font-noto-thai': 1,
    });
    for (const id of [...CJK_SHEET_IDS, 'font-hangul']) {
      for (const rule of await readRules(id)) expect(rule.file, id).toMatch(/\.\d+\.woff2$/u);
    }
  });

  it("declare in MUSIXQUARE Hangul only Hangul, each face its own cmap, with its file's box as descriptors", async () => {
    const record = await readHangulFaces(ROOT);
    const rules = await readRules('font-hangul');
    expect(rules.map(({ file }) => file)).toEqual(record.faces.map(({ file }) => file));
    for (const [index, rule] of rules.entries()) {
      expect(rule.unicodeRange, rule.file).toBe(record.faces[index]?.unicodeRange);
      const declared = parseUnicodeRange(rule.unicodeRange ?? '');
      expect(
        [...declared].filter((codePoint) => !isHangul(codePoint)),
        rule.file,
      ).toEqual([]);
      const file = resolve(dirname(join(ROOT, sheetPath('font-hangul'))), rule.url);
      expect(
        [...fontCodePoints(await openFontFile(file))].sort((a, b) => a - b),
        rule.file,
      ).toEqual([...declared].sort((a, b) => a - b));
      expect(Object.fromEntries(rule.declarations), rule.file).toEqual({
        'font-family': "'MUSIXQUARE Hangul'",
        'font-style': 'normal',
        'font-weight': '45 930',
        'font-display': 'swap',
        'size-adjust': '100%',
        'ascent-override': '95.21%',
        'descent-override': '24.12%',
        'line-gap-override': '0%',
        src: `url(../../../fonts/app/hangul/${rule.file}) format('woff2')`,
        'unicode-range': rule.unicodeRange,
      });
    }
  }, 60_000);

  it("keep Google's Inter ranges, one face per recorded subset, then the symbol faces, each declaring its cmap", async () => {
    const { inter } = await readFontSources(ROOT);
    const rules = await readRules('font-inter');
    expect(rules.map(({ file }) => file)).toEqual([
      ...inter.faces.map(({ file }) => file),
      ...SYMBOL_FACES.map(([file]) => file),
    ]);
    const google = new Set<number>();
    for (const face of inter.faces) {
      const rule = rules.find(({ file }) => file === face.file);
      expect(rule?.unicodeRange, face.file).toBe(face.unicodeRange);
      const file = join(ROOT, inter.directory, face.file);
      for (const codePoint of fontCodePoints(await openFontFile(file))) google.add(codePoint);
    }
    for (const [file, count] of SYMBOL_FACES) {
      const rule = rules.find((entry) => entry.file === file);
      expect(rule?.url, file).toBe(`../../../fonts/app/inter-symbols/${file}`);
      const declared = [...parseUnicodeRange(rule?.unicodeRange ?? '')].sort((a, b) => a - b);
      expect(declared, file).toHaveLength(count);
      const cmap = fontCodePoints(
        await openFontFile(resolve(dirname(join(ROOT, sheetPath('font-inter'))), rule?.url ?? '')),
      );
      expect(
        [...cmap].sort((a, b) => a - b),
        file,
      ).toEqual(declared);
      // Only what no Google subset has: those keep Google's files and ranges.
      expect(
        declared.filter((codePoint) => google.has(codePoint)),
        file,
      ).toEqual([]);
    }
  }, 60_000);

  it("give Latin, Cyrillic and Greek to Inter alone, cut by Inter's cmap", async () => {
    // 1,622 code points of Google's subsets and 280 of the symbol faces.
    const interDrawn = await drawnCodePoints('font-inter');
    expect(interDrawn.size).toBe(1_902);
    for (const id of CJK_SHEET_IDS) {
      const declared = await declaredCodePoints(id);
      const overlap = [...interDrawn].filter((codePoint) => declared.has(codePoint));
      expect(
        overlap.map((codePoint) => codePoint.toString(16)),
        id,
      ).toEqual([]);
    }
    // A cut by Inter's declared ranges would drop these to a device font chosen by html lang.
    const korean = await declaredCodePoints('font-noto-kr');
    expect(MARKS_INTER_LACKS.filter((codePoint) => !korean.has(codePoint))).toEqual([]);
    expect(MARKS_INTER_LACKS.filter((codePoint) => interDrawn.has(codePoint))).toEqual([]);
  }, 60_000);

  it('give Hangul to MUSIXQUARE Hangul, the Hangul it lacks to Noto Sans KR and kana to Noto Sans JP only, by script, and invisible marks to none', async () => {
    const declared = Object.fromEntries(
      await Promise.all(
        CJK_SHEET_IDS.map(async (id) => [id, [...(await declaredCodePoints(id))]] as const),
      ),
    ) as Record<(typeof CJK_SHEET_IDS)[number], number[]>;
    const hangulFamily = await declaredCodePoints('font-hangul');
    const korean = new Set(declared['font-noto-kr']);
    const japanese = new Set(declared['font-noto-jp']);
    const hex = (codePoints: readonly number[]): string[] =>
      codePoints.map((codePoint) => codePoint.toString(16));

    for (const id of CJK_SHEET_IDS) {
      const codePoints = declared[id];
      expect(codePoints.length, id).toBeGreaterThan(0);
      expect(hex(codePoints.filter((codePoint) => inRanges(codePoint, INVISIBLE))), id).toEqual([]);
      // Hangul and kana by block or by script property: ㈜ and ㉠ are Hangul
      // outside the Hangul blocks, ㋖ and ㌔ kana outside the kana blocks. A
      // character the owning families lack stays where it is.
      expect(hex(codePoints.filter((codePoint) => hangulFamily.has(codePoint))), id).toEqual([]);
      if (id !== 'font-noto-kr') {
        expect(
          hex(codePoints.filter((codePoint) => isHangul(codePoint) && korean.has(codePoint))),
          id,
        ).toEqual([]);
      }
      if (id !== 'font-noto-jp') {
        expect(
          hex(codePoints.filter((codePoint) => isKana(codePoint) && japanese.has(codePoint))),
          id,
        ).toEqual([]);
      }
    }
    // Noto Sans KR keeps exactly the 98 Hangul characters Pretendard lacks:
    // archaic compatibility jamo, and parenthesized and circled Hangul but ㈜.
    expect(formatUnicodeRange(declared['font-noto-kr'].filter(isHangul))).toBe(
      'U+3165-318C, U+318E, U+3200-321B, U+3260-327B, U+327E',
    );
    expect(declared['font-noto-jp'].some((codePoint) => inRanges(codePoint, KANA))).toBe(true);
    // The characters the review measured mixing families, and a halfwidth jamo.
    for (const [character, owner] of [
      ['㈜', hangulFamily],
      ['\u{FFA1}', hangulFamily],
      ['㉠', korean],
      ['㉨', korean],
    ] as const) {
      const codePoint = character.codePointAt(0) ?? 0;
      expect(owner.has(codePoint), character).toBe(true);
      for (const id of CJK_SHEET_IDS) {
        if (owner === korean && id === 'font-noto-kr') continue;
        expect(declared[id].includes(codePoint), `${id} ${character}`).toBe(false);
      }
      if (owner === korean) expect(hangulFamily.has(codePoint), character).toBe(false);
    }
    for (const character of ['㋖', '㋡', '㌔', '㌢']) {
      const codePoint = character.codePointAt(0) ?? 0;
      expect(japanese.has(codePoint), character).toBe(true);
      for (const id of ['font-noto-kr', 'font-noto-sc', 'font-noto-tc'] as const) {
        expect(declared[id].includes(codePoint), `${id} ${character}`).toBe(false);
      }
      expect(hangulFamily.has(codePoint), character).toBe(false);
    }
  });

  it('declare in each CJK face only the code points its file draws', async () => {
    // Google's CJK ranges claim characters some shards do not draw: emoji,
    // regional indicators, and a few Thai, Arabic, Hebrew and Devanagari
    // letters. With the four CJK families in every UI's stack, the browser
    // would download such a shard for nothing and then move on to the next
    // family: 👍 in the Korean or English UI would fetch a 70 KB Traditional
    // Chinese shard, ❤ a Simplified and a Traditional one.
    const claimed: Record<string, { count: number; first: string[] }> = {};
    for (const id of CJK_SHEET_IDS) {
      const entry = { count: 0, first: [] as string[] };
      for (const rule of await readRules(id)) {
        const file = resolve(dirname(join(ROOT, sheetPath(id))), rule.url);
        const drawn = fontCodePoints(await openFontFile(file));
        for (const codePoint of parseUnicodeRange(rule.unicodeRange ?? '')) {
          if (drawn.has(codePoint)) continue;
          entry.count += 1;
          if (entry.first.length < 5) {
            entry.first.push(`${rule.file} U+${codePoint.toString(16).toUpperCase()}`);
          }
        }
      }
      claimed[id] = entry;
    }
    expect(claimed).toEqual(
      Object.fromEntries(CJK_SHEET_IDS.map((id) => [id, { count: 0, first: [] }])),
    );
  }, 60_000);

  it('cover every Hangul syllable in MUSIXQUARE Hangul by cmap and range, and none in Noto Sans KR', async () => {
    const drawn = await drawnCodePoints('font-hangul');
    const korean = await declaredCodePoints('font-noto-kr');
    const missing: string[] = [];
    const doubled: string[] = [];
    for (let codePoint = 0xac00; codePoint <= 0xd7a3; codePoint += 1) {
      if (!drawn.has(codePoint)) missing.push(codePoint.toString(16));
      if (korean.has(codePoint)) doubled.push(codePoint.toString(16));
    }
    expect(missing).toEqual([]);
    expect(doubled).toEqual([]);
  }, 60_000);

  it('keep the Thai face of the Google sheet as it is', async () => {
    const [thai, ...others] = await readRules('font-noto-thai');
    expect(others).toEqual([]);
    const google = parseFontFaceRules(
      await readFile(join(ROOT, 'css/fonts/noto-thai.css'), 'utf8'),
    ).filter((rule) => parseUnicodeRange(rule.unicodeRange ?? '').has(0x0e01));
    expect(google).toHaveLength(1);
    expect(thai?.file).toBe(google[0]?.file);
    expect(thai && Object.fromEntries(thai.declarations)).toEqual({
      ...Object.fromEntries(google[0]?.declarations ?? []),
      src: google[0]?.declarations.get('src')?.replace('../../fonts/', '../../../fonts/'),
    });
  });

  it('point every face at a self-hosted WOFF2 file and name its license', async () => {
    for (const sheet of GENERATED_SHEETS) {
      const css = await readFile(join(ROOT, sheet.path), 'utf8');
      const license = /License: (fonts\/[A-Z_]+_LICENSE\.txt) \(SIL OFL 1\.1\)/u.exec(css)?.[1];
      expect(license, sheet.path).toBeDefined();
      await expect(readFile(join(ROOT, license ?? ''), 'utf8')).resolves.toContain(
        'SIL OPEN FONT LICENSE',
      );
      expect(css, sheet.path).toContain('Generated by scripts/fonts/build-font-sheets.mts');
      for (const rule of parseFontFaceRules(css)) {
        expect(rule.url, sheet.path).not.toMatch(/^(?:https?:)?\/\//u);
        const bytes = await readFile(resolve(dirname(join(ROOT, sheet.path)), rule.url));
        expect(bytes.subarray(0, 4).toString('latin1'), rule.url).toBe('wOF2');
      }
    }
  });
});

describe('the font sheet generator options', () => {
  it('takes --check alone, so a mistyped or unsupported option writes nothing', () => {
    expect(readCheckOption([])).toBe(false);
    expect(readCheckOption(['--check'])).toBe(true);
    for (const argument of ['--record', '--chek', 'check']) {
      expect(() => readCheckOption([argument]), argument).toThrow(argument);
    }
  });
});
