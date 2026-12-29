#!/usr/bin/env node
/**
 * List the App texts whose English changed after their translation was last
 * written, per language:
 *
 *   node scripts/list-stale-translations.mts [language code ...]
 *
 * It only reads. For each key it takes the commit that last wrote the
 * translation and compares the English text of that commit with today's. Many
 * of these changes are wording only, so a person decides which translations
 * still say the old meaning; nothing fails on this list. Edits that are not
 * committed yet count as the newest change. Plural forms and the About page
 * are not part of it.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { LANGUAGE_OPTIONS } from '../src/i18n/locales.ts';
import { parseSource, propertyNameText, unwrapExpression } from './lib/guard-ast.mts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNCOMMITTED = '0'.repeat(40);
const EXCERPT_LENGTH = 160;

interface DictionaryText {
  readonly value: string;
  readonly firstLine: number;
  readonly lastLine: number;
}

export interface StaleTranslation {
  readonly key: string;
  /** The English text when the translation was last written; null when there was none. */
  readonly englishThen: string | null;
  readonly englishNow: string;
  readonly translation: string;
}

/** The texts written in one dictionary file; keys it takes from English are not written there. */
function dictionaryTexts(code: string, source: string): Map<string, DictionaryText> {
  const file = parseSource(`src/i18n/${code}.ts`, source);
  const texts = new Map<string, DictionaryText>();
  const exported = file.statements.find(ts.isExportAssignment)?.expression;
  if (!exported) return texts;
  let dictionary = unwrapExpression(exported);
  if (ts.isIdentifier(dictionary)) {
    const { text: name } = dictionary;
    const declaration = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((entry) => ts.isIdentifier(entry.name) && entry.name.text === name);
    if (!declaration?.initializer) return texts;
    dictionary = unwrapExpression(declaration.initializer);
  }
  if (!ts.isObjectLiteralExpression(dictionary)) return texts;
  const lineAt = (position: number): number => file.getLineAndCharacterOfPosition(position).line;
  for (const property of dictionary.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const value = unwrapExpression(property.initializer);
    texts.set(propertyNameText(property.name), {
      value: ts.isStringLiteralLike(value) ? value.text : value.getText(file),
      firstLine: lineAt(property.getStart(file)),
      lastLine: lineAt(property.end),
    });
  }
  return texts;
}

/** The commit that last wrote each line, and when. */
function lineCommits(blame: string): { readonly commit: string; readonly time: number }[] {
  const times = new Map<string, number>();
  const commits: string[] = [];
  for (const line of blame.split('\n')) {
    const header = /^([0-9a-f]{40}) \d+ \d+/u.exec(line)?.[1];
    if (header) commits.push(header);
    const time = /^committer-time (\d+)$/u.exec(line)?.[1];
    if (time) times.set(commits.at(-1)!, Number(time));
  }
  return commits.map((commit) => ({
    commit,
    time: commit === UNCOMMITTED ? Number.POSITIVE_INFINITY : times.get(commit)!,
  }));
}

export function listStaleTranslations(
  codes: readonly string[],
  root: string = repoRoot,
): Map<string, StaleTranslation[]> {
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
    throw new Error('This needs the full history: run git fetch --unshallow first.');
  }
  const workingText = (code: string): string =>
    readFileSync(path.join(root, `src/i18n/${code}.ts`), 'utf8');
  const englishByCommit = new Map<string, Map<string, DictionaryText>>();
  const englishAt = (commit: string): Map<string, DictionaryText> => {
    let texts = englishByCommit.get(commit);
    if (!texts) {
      let source = '';
      try {
        source = git('show', `${commit}:src/i18n/en.ts`);
      } catch {
        // The translation is older than the English file.
      }
      texts = dictionaryTexts('en', source);
      englishByCommit.set(commit, texts);
    }
    return texts;
  };
  const english = dictionaryTexts('en', workingText('en'));
  englishByCommit.set(UNCOMMITTED, english);

  const result = new Map<string, StaleTranslation[]>();
  for (const code of codes) {
    const commits = lineCommits(
      git('blame', '--line-porcelain', '-w', '--', `src/i18n/${code}.ts`),
    );
    const stale: StaleTranslation[] = [];
    for (const [key, text] of dictionaryTexts(code, workingText(code))) {
      const englishNow = english.get(key)?.value;
      const written = commits
        .slice(text.firstLine, text.lastLine + 1)
        .reduce((newest, line) => (line.time > newest.time ? line : newest));
      const englishThen = englishAt(written.commit).get(key)?.value ?? null;
      if (englishNow === undefined || englishThen === englishNow) continue;
      stale.push({ key, englishThen, englishNow, translation: text.value });
    }
    result.set(code, stale);
  }
  return result;
}

/** One line of a text, starting shortly before the place where it differs from the other. */
function excerpt(text: string, other: string): string {
  let start = 0;
  while (start < text.length && text[start] === other[start]) start += 1;
  start = text.length > EXCERPT_LENGTH ? Math.max(0, start - 40) : 0;
  const end = start + EXCERPT_LENGTH;
  const part = text.slice(start, end).replaceAll('\n', '\\n');
  return `${start > 0 ? '...' : ''}${part}${end < text.length ? '...' : ''}`;
}

function main(): void {
  const translated = LANGUAGE_OPTIONS.map(({ code }) => code).filter((code) => code !== 'en');
  const requested = process.argv.slice(2);
  const unknown = requested.filter((code) => !translated.some((known) => known === code));
  if (unknown.length > 0) {
    throw new Error(`Unknown language: ${unknown.join(', ')}. Known: ${translated.join(', ')}`);
  }
  const lists = listStaleTranslations(requested.length > 0 ? requested : translated);
  for (const [code, stale] of lists) {
    console.log(`${code}: ${stale.length} texts whose English changed later`);
    for (const { key, englishThen, englishNow, translation } of stale) {
      console.log(`  ${key}`);
      console.log(
        `    English then: ${englishThen === null ? '(none)' : excerpt(englishThen, englishNow)}`,
      );
      console.log(`    English now:  ${excerpt(englishNow, englishThen ?? '')}`);
      console.log(`    ${code}: ${excerpt(translation, '')}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
