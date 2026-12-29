#!/usr/bin/env node
/**
 * Tells CI whether a pull request changes documents only, so that ci.yml can
 * leave out the jobs that documents cannot affect.
 *
 * Documents are the files under docs/ and the Markdown files in the root
 * folder. The answer is yes only when every changed path was read and is one of
 * them; when the list cannot be read, the answer is no and CI runs everything.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export function isDocumentPath(path: string): boolean {
  return path.startsWith('docs/') || /^[^/]+\.md$/u.test(path);
}

function git(repository: string, args: string[]): string {
  return execFileSync('git', args, { cwd: repository, encoding: 'utf8' });
}

/**
 * Lists what the checked-out pull request merge commit changes against its
 * first parent, the current base branch. Renames are off, so a file moved into
 * docs/ is also listed at the path that it left.
 */
export function pullRequestPaths(repository: string, pullRequestHeadSha: string): string[] {
  const mergedHead = git(repository, ['rev-parse', '--verify', 'HEAD^2']).trim();
  if (!pullRequestHeadSha || mergedHead !== pullRequestHeadSha) {
    throw new Error('The checkout is not the merge commit of this pull request head.');
  }
  return git(repository, ['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'])
    .split('\0')
    .filter(Boolean);
}

export function isDocsOnlyChange(repository: string, pullRequestHeadSha: string): boolean {
  let paths: string[];
  try {
    paths = pullRequestPaths(repository, pullRequestHeadSha);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.log(`[docs-only] The changed files could not be read; CI runs everything. ${reason}`);
    return false;
  }
  const others = paths.filter((path) => !isDocumentPath(path));
  const docsOnly = paths.length > 0 && others.length === 0;
  console.log(
    `[docs-only] ${paths.length} changed paths, ${others.length} outside the documents: ` +
      (docsOnly ? 'CI skips the build and browser jobs.' : 'CI runs everything.'),
  );
  return docsOnly;
}

function runCli(): void {
  const docsOnly = isDocsOnlyChange(process.cwd(), process.env.PULL_REQUEST_HEAD_SHA ?? '');
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `docs_only=${docsOnly}\n`);
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) runCli();
