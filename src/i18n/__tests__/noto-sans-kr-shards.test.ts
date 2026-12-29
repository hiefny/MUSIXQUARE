/**
 * The builder of the shipped Noto Sans KR shards
 * (scripts/fonts/build-noto-kr-nolocl.mts) writes nothing until every copy has
 * passed, and then leaves only the recorded shards in their folder, so a
 * refused run cannot leave new and old shards mixed.
 */
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildNotoSansKr } from '../../../scripts/fonts/build-noto-kr-nolocl.mts';
import {
  FONT_SOURCES_PATH,
  digestOf,
  readFontSources,
  writeFontSources,
  type RecordedFontFace,
} from '../../../scripts/fonts/font-files.mts';

const ROOT = resolve('.');
const DIRECTORY = 'fonts/noto/noto-sans-kr';
const LEFTOVER = 'an-older-build.0.woff2';

describe('the Noto Sans KR shard builder', () => {
  const roots: string[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  });

  /**
   * A repository that records two shards, with an older build's file in their
   * folder and the "downloads" beside it: the two smallest committed shards.
   * The first has no shipped digest yet, the second one no build gives.
   */
  async function smallRepository(directory = DIRECTORY) {
    const root = await mkdtemp(join(tmpdir(), 'noto-kr-'));
    roots.push(root);
    const downloads = join(root, 'downloads');
    await mkdir(downloads);
    await mkdir(join(root, DIRECTORY), { recursive: true });
    await writeFile(join(root, DIRECTORY, LEFTOVER), 'old');
    const sources = await readFontSources(ROOT);
    const smallest = [...sources.notoSansKr.faces]
      .sort((left, right) => (left.shipped?.bytes ?? 0) - (right.shipped?.bytes ?? 0))
      .slice(0, 2);
    const faces: RecordedFontFace[] = [];
    for (const face of smallest) {
      await copyFile(join(ROOT, DIRECTORY, face.file), join(downloads, face.file));
      faces.push({
        ...face,
        source: digestOf(await readFile(join(downloads, face.file))),
        shipped: faces.length ? { sha256: '0'.repeat(64), bytes: 1 } : null,
      });
    }
    await writeFontSources(root, {
      ...sources,
      notoSansKr: { ...sources.notoSansKr, directory, faces },
    });
    for (const tool of Object.keys(sources.tools)) {
      const manifest = join('node_modules', tool, 'package.json');
      await mkdir(dirname(join(root, manifest)), { recursive: true });
      await copyFile(join(ROOT, manifest), join(root, manifest));
    }
    return { root, downloads, files: faces.map(({ file }) => file) };
  }

  it('writes nothing when one copy differs from its record, then replaces the folder with --record', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { root, downloads, files } = await smallRepository();
    const recorded = await readFile(join(root, FONT_SOURCES_PATH), 'utf8');

    await expect(buildNotoSansKr(root, downloads, false)).rejects.toThrow(
      `differ from their recorded shipped digests: ${files[1]}. Nothing was written. The toolchain changed; to accept the copies after review, run npm run generate:noto-kr -- --source "${downloads}" --record.`,
    );
    expect(await readdir(join(root, DIRECTORY))).toEqual([LEFTOVER]);
    expect(await readFile(join(root, FONT_SOURCES_PATH), 'utf8')).toBe(recorded);

    await buildNotoSansKr(root, downloads, true);
    expect((await readdir(join(root, DIRECTORY))).sort()).toEqual([...files].sort());
    for (const face of (await readFontSources(root)).notoSansKr.faces) {
      expect(face.shipped).toEqual(digestOf(await readFile(join(root, DIRECTORY, face.file))));
    }
  }, 60_000);

  it('refuses a record that names another folder, which it would empty', async () => {
    const { root, downloads } = await smallRepository('fonts');
    await expect(buildNotoSansKr(root, downloads, true)).rejects.toThrow(
      'records the Noto Sans KR shards in fonts, not fonts/noto/noto-sans-kr',
    );
    expect(await readdir(join(root, DIRECTORY))).toEqual([LEFTOVER]);
  });
});
