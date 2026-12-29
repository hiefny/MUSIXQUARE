#!/usr/bin/env node
/**
 * Build the shipped Noto Sans KR shards: Google's v40 shards without the
 * Korean locl lookup.
 *
 * Every Google shard registers locl for the KOR language system of every
 * script, so with html lang="ko" a mark such as U+203C next to Hangul takes a
 * Korean form it does not take in any other UI. Removing that one lookup
 * makes the Korean and the English UI shape every character alike.
 *
 *   npm run generate:noto-kr -- --source <folder with Google's shards> [--record]
 *   npm run generate:noto-kr -- --check
 *
 * With --source, each downloaded shard must match its source digest in
 * fonts/font-sources.json. The harfbuzz subsetter (subset-font on harfbuzzjs)
 * re-encodes it with its whole cmap (keepAllGlyphs) and every GSUB and GPOS
 * feature except locl, which drops only the Korean forms that locl alone
 * produced. The copy is checked before it is written:
 * - its cmap equals the source's;
 * - every mapped character keeps the source's advance, extents and outline
 *   at wght 400 and 700;
 * - every mapped character shapes in the copy with the Korean and the
 *   English language exactly as the source shapes it with locl turned off,
 *   at the default instance and at wght 400 and 700 (the weights the app
 *   draws; the default instance is Thin, where variation deltas are zero):
 *   alone in Hangul and Latin runs, horizontally and vertically, with the
 *   optional halt, palt, vrt2, vhal and vpal features, and next to two other
 *   characters of the shard (four shards also registered locl for Latin text
 *   in every language; it no longer applies there either);
 * - no locl lookup is left, and no feature is added;
 * - the copyright (name ID 0) and the license description and URL (name IDs
 *   13 and 14) equal the source's: the copies are modified OFL fonts served
 *   with no license file beside them.
 * The copy must then equal the recorded shipped digest. --record writes new
 * shipped digests (a first build, or a deliberate toolchain change) together
 * with the tool versions. The run writes nothing until every copy has passed;
 * then it also removes the shards the record no longer lists.
 *
 * --check needs no download: it verifies the shipped files against the record
 * and that none of them carries locl.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as hb from 'harfbuzzjs';
import subsetFont from 'subset-font';

import {
  FONT_SOURCES_PATH,
  NOTO_SANS_KR_DIRECTORY,
  digestOf,
  fontCodePoints,
  fontLayoutFeatures,
  openFontBytes,
  readFontSources,
  sameDigest,
  verifyShippedFontFiles,
  writeFontSources,
  type RecordedFontFace,
} from './font-files.mts';
import { toolVersions } from './generator-inputs.mts';

const TOOL_PACKAGES = ['subset-font', 'harfbuzzjs', 'fontverter', 'wawoff2'] as const;
const WEIGHTS = [400, 700] as const;
/** The copyright, license description and license URL name records the copy keeps. */
const PRESERVED_NAME_IDS = [0, 13, 14] as const;
const SHAPING_SCRIPTS = ['Hang', 'Latn'] as const;
const SHAPING_DIRECTIONS = [hb.Direction.LTR, hb.Direction.TTB] as const;

interface GlyphSnapshot {
  readonly advance: number;
  readonly extents: string;
  readonly outline: string;
}

class FontView {
  readonly #font: hb.Font;
  readonly #outlines = new Map<number, string>();

  constructor(face: hb.Face, weight?: number) {
    this.#font = new hb.Font(face);
    if (weight !== undefined) this.#font.setVariations([new hb.Variation('wght', weight)]);
  }

  outline(glyph: number): string {
    let outline = this.#outlines.get(glyph);
    if (outline === undefined) {
      outline = this.#font.glyphToPath(glyph);
      this.#outlines.set(glyph, outline);
    }
    return outline;
  }

  glyph(codePoint: number): GlyphSnapshot | null {
    const glyph = this.#font.nominalGlyph(codePoint);
    if (glyph === undefined) return null;
    return {
      advance: this.#font.glyphHAdvance(glyph),
      extents: JSON.stringify(this.#font.glyphExtents(glyph) ?? null),
      outline: this.outline(glyph),
    };
  }

  /** Shaped glyphs compared by outline and position, never by glyph id. */
  shape(
    text: string,
    script: string,
    direction: hb.Direction,
    language: string,
    features: readonly hb.Feature[] = [],
  ): string {
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.setDirection(direction);
    buffer.setScript(script);
    buffer.setLanguage(language);
    hb.shape(this.#font, buffer, [...features]);
    return JSON.stringify(
      buffer
        .getGlyphInfosAndPositions()
        .map(({ codepoint, xAdvance, yAdvance, xOffset, yOffset }) => [
          this.outline(codepoint),
          xAdvance,
          yAdvance,
          xOffset,
          yOffset,
        ]),
    );
  }
}

function sameSet<T>(left: ReadonlySet<T>, right: ReadonlySet<T>): boolean {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

/** Features a browser applies only on request (font-feature-settings, text-spacing-trim). */
const OPTIONAL_FEATURES = [
  ['halt', hb.Direction.LTR],
  ['palt', hb.Direction.LTR],
  ['vrt2', hb.Direction.TTB],
  ['vhal', hb.Direction.TTB],
  ['vpal', hb.Direction.TTB],
] as const;

interface ShapingCase {
  readonly text: string;
  readonly script: string;
  readonly direction: hb.Direction;
  readonly features: readonly hb.Feature[];
}

/**
 * Every character alone in Hangul and Latin runs, both directions, with the
 * default features and with each optional feature, and next to two other
 * characters of the shard in a Hangul run.
 */
function shapingCases(codePoints: ReadonlySet<number>): ShapingCase[] {
  const sorted = [...codePoints].sort((left, right) => left - right);
  const partners = [sorted[0], sorted[Math.floor(sorted.length / 2)]].flatMap((codePoint) =>
    codePoint === undefined ? [] : [String.fromCodePoint(codePoint)],
  );
  const cases: ShapingCase[] = [];
  for (const codePoint of sorted) {
    const text = String.fromCodePoint(codePoint);
    for (const script of SHAPING_SCRIPTS) {
      for (const direction of SHAPING_DIRECTIONS)
        cases.push({ text, script, direction, features: [] });
    }
    for (const [tag, direction] of OPTIONAL_FEATURES) {
      cases.push({ text, script: 'Hang', direction, features: [new hb.Feature(tag, 1)] });
    }
    for (const partner of partners) {
      for (const pair of [`${text}${partner}`, `${partner}${text}`]) {
        cases.push({ text: pair, script: 'Hang', direction: hb.Direction.LTR, features: [] });
      }
    }
  }
  return cases;
}

/** Throws unless the copy draws and shapes every character like the source without Korean. */
async function compareCopy(
  file: string,
  source: Uint8Array,
  copy: Uint8Array,
): Promise<readonly string[]> {
  const sourceFace = await openFontBytes(source);
  const copyFace = await openFontBytes(copy);
  const codePoints = fontCodePoints(sourceFace);
  if (!sameSet(codePoints, fontCodePoints(copyFace))) throw new Error(`${file}: cmap changed`);

  for (const weight of WEIGHTS) {
    const before = new FontView(sourceFace, weight);
    const after = new FontView(copyFace, weight);
    for (const codePoint of codePoints) {
      if (JSON.stringify(before.glyph(codePoint)) !== JSON.stringify(after.glyph(codePoint))) {
        throw new Error(`${file}: U+${codePoint.toString(16)} changed at wght ${weight}`);
      }
    }
  }

  const withoutLocl = new hb.Feature('locl', 0);
  const cases = shapingCases(codePoints);
  // The default instance and the weights the app draws: GPOS variation deltas
  // are zero at the default (Thin), so only wght 400 and 700 exercise them.
  for (const weight of [undefined, ...WEIGHTS]) {
    const before = new FontView(sourceFace, weight);
    const after = new FontView(copyFace, weight);
    const instance = weight === undefined ? 'the default instance' : `wght ${weight}`;
    for (const { text, script, direction, features } of cases) {
      const expected = before.shape(text, script, direction, 'en', [withoutLocl, ...features]);
      for (const language of ['en', 'ko']) {
        if (after.shape(text, script, direction, language, features) !== expected) {
          const layout = direction === hb.Direction.TTB ? 'vertical' : 'horizontal';
          const requested = features.map((feature) => feature.tag).join(', ') || 'default features';
          const codes = [...text].map((character) => character.codePointAt(0)?.toString(16));
          throw new Error(
            `${file}: U+${codes.join(' U+')} shapes differently in a ${layout} ${script} run with ${language} (${requested}, ${instance})`,
          );
        }
      }
    }
  }

  for (const nameId of PRESERVED_NAME_IDS) {
    if (nameRecords(sourceFace, nameId) !== nameRecords(copyFace, nameId)) {
      throw new Error(`${file}: name ID ${nameId} differs from the source`);
    }
  }

  const sourceFeatures = fontLayoutFeatures(sourceFace);
  const copyFeatures = fontLayoutFeatures(copyFace);
  if (copyFeatures.has('locl')) throw new Error(`${file}: locl is still present`);
  const added = [...copyFeatures].filter((feature) => !sourceFeatures.has(feature));
  if (added.length) throw new Error(`${file}: features added: ${added.join(', ')}`);
  // The subsetter drops a feature whose lookups reached only glyphs that
  // locl alone produced; the shaping comparison above shows it was inert.
  return [...sourceFeatures].filter((feature) => feature !== 'locl' && !copyFeatures.has(feature));
}

/** A face's records of one name ID, by language. */
function nameRecords(face: hb.Face, nameId: number): string {
  return JSON.stringify(
    face
      .listNames()
      .filter((entry) => entry.nameId === nameId)
      .map(({ language }) => [language, face.getName(nameId, language)])
      .sort(([left = ''], [right = '']) => left.localeCompare(right)),
  );
}

async function buildCopy(source: Uint8Array): Promise<Buffer> {
  const features = [...fontLayoutFeatures(await openFontBytes(source))].filter(
    (feature) => feature !== 'locl',
  );
  return subsetFont(source, null, {
    keepAllGlyphs: true,
    keepFeatures: features,
    preserveNameIds: [...PRESERVED_NAME_IDS],
    targetFormat: 'woff2',
  });
}

/**
 * Build every recorded shard's copy from the downloads in sourceFolder, then
 * write the copies and the record. A shard that fails a check, or whose copy
 * differs from its recorded digest without record, stops the run before
 * anything is written.
 */
export async function buildNotoSansKr(
  repoRoot: string,
  sourceFolder: string,
  record: boolean,
): Promise<void> {
  const sources = await readFontSources(repoRoot);
  const family = sources.notoSansKr;
  // The run removes what the record does not list from this folder.
  if (family.directory !== NOTO_SANS_KR_DIRECTORY) {
    throw new Error(
      `${FONT_SOURCES_PATH} records the Noto Sans KR shards in ${family.directory}, not ${NOTO_SANS_KR_DIRECTORY}`,
    );
  }
  const directory = path.join(repoRoot, NOTO_SANS_KR_DIRECTORY);
  const faces: RecordedFontFace[] = [];
  const writes: { readonly file: string; readonly bytes: Uint8Array }[] = [];
  const mismatches: string[] = [];
  for (const face of family.faces) {
    const source = await readFile(path.join(sourceFolder, face.file));
    const sourceDigest = digestOf(source);
    if (!sameDigest(sourceDigest, face.source)) {
      throw new Error(`${face.file}: the download differs from its recorded source digest`);
    }
    const copy = await buildCopy(source);
    const dropped = await compareCopy(face.file, source, copy);
    const shipped = digestOf(copy);
    if (face.shipped && !record && !sameDigest(face.shipped, shipped)) {
      mismatches.push(face.file);
      continue;
    }
    writes.push({ file: face.file, bytes: copy });
    faces.push({ ...face, shipped });
    console.log(
      `#${face.subset.padStart(3)} ${String(face.source.bytes).padStart(6)} B -> ${String(shipped.bytes).padStart(6)} B` +
        (dropped.length ? `  (inert features dropped: ${dropped.join(', ')})` : ''),
    );
  }
  if (mismatches.length) {
    throw new Error(
      `The rebuilt copies differ from their recorded shipped digests: ${mismatches.join(', ')}. ` +
        'Nothing was written. The toolchain changed; to accept the copies after review, run ' +
        `npm run generate:noto-kr -- --source "${sourceFolder}" --record.`,
    );
  }
  await mkdir(directory, { recursive: true });
  for (const { file, bytes } of writes) await writeFile(path.join(directory, file), bytes);
  const expected = new Set(faces.map(({ file }) => file));
  for (const file of await readdir(directory)) {
    if (expected.has(file)) continue;
    await rm(path.join(directory, file));
    console.log(`Removed ${NOTO_SANS_KR_DIRECTORY}/${file}, which the record does not list.`);
  }
  const changed = faces.some(
    (face, index) => face.shipped?.sha256 !== family.faces[index]?.shipped?.sha256,
  );
  if (record || changed) {
    await writeFontSources(repoRoot, {
      ...sources,
      tools: await toolVersions(repoRoot, TOOL_PACKAGES),
      notoSansKr: { ...family, faces },
    });
  }
  const total = faces.reduce((sum, face) => sum + (face.shipped?.bytes ?? 0), 0);
  console.log(`Wrote ${faces.length} Noto Sans KR shards without locl (${total} B).`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      record: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
    },
  });
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (values.check) {
    const failures = await verifyShippedFontFiles(repoRoot, undefined, ['notoSansKr']);
    if (failures.length) {
      console.error(
        `Noto Sans KR check failed:\n${failures.map((line) => `  - ${line}`).join('\n')}`,
      );
      process.exitCode = 1;
      return;
    }
    console.log('Noto Sans KR shards match their record and carry no locl.');
    return;
  }
  if (!values.source)
    throw new Error('Pass --source <folder with the downloaded shards> or --check');
  await buildNotoSansKr(repoRoot, path.resolve(values.source), values.record);
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
