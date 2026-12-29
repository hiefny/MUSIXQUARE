/**
 * The production source files that the static guards read, so that a file can
 * never be in the scope of one guard and be missed by another.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** TypeScript that ships: no tests and no declaration files. */
function isProductionSource(relPath: string): boolean {
  if (!/\.(?:m?ts|tsx)$/u.test(relPath)) return false;
  if (/\.d\.m?ts$/u.test(relPath)) return false;
  return !/\.(?:test|spec)\.m?tsx?$/u.test(relPath);
}

function walk(directory: string, root: string, out: string[]): void {
  for (const entry of readdirSync(directory)) {
    if (entry === '__tests__' || entry === 'node_modules') continue;
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else {
      const relPath = path.relative(root, full).replace(/\\/gu, '/');
      if (isProductionSource(relPath)) out.push(relPath);
    }
  }
}

export interface ProductionSourceOptions {
  /** Read a missing directory as empty: the guard reports what it does not find. */
  readonly allowMissingDirectories?: boolean;
}

/**
 * Text of every production source under `directories`, keyed by its
 * repository-relative path with forward slashes, in path order.
 */
export function readProductionSources(
  root: string,
  directories: readonly string[],
  { allowMissingDirectories = false }: ProductionSourceOptions = {},
): Map<string, string> {
  const files: string[] = [];
  for (const directory of directories) {
    const full = path.join(root, directory);
    if (allowMissingDirectories && !existsSync(full)) continue;
    walk(full, root, files);
  }
  return new Map(
    files.sort().map((relPath) => [relPath, readFileSync(path.join(root, relPath), 'utf8')]),
  );
}

/**
 * Blank the comments, so that an example in a doc comment does not read as a
 * call. Block comments keep their newlines, so line numbers stay right, and
 * the ':' before a line comment leaves URLs ("http://") whole.
 */
export function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** The 1-based line of a text offset. */
export function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === '\n') line++;
  return line;
}
