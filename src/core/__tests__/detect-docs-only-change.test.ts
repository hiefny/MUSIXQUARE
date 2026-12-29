import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  isDocsOnlyChange,
  isDocumentPath,
  pullRequestPaths,
} from '../../../scripts/detect-docs-only-change.mts';

const directories: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'mxqr-docs-only-'));
  directories.push(directory);
  return directory;
}

/** Commits `change` on a branch and merges it, as GitHub does for a pull request. */
function mergedPullRequest(change: (repository: string) => void): {
  repository: string;
  head: string;
} {
  const repository = temporaryDirectory();
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
      cwd: repository,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  const commit = (message: string) => {
    git('add', '--all');
    git('commit', '--quiet', '-m', message);
  };
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.email', 'docs-only-test@musixquare.invalid');
  git('config', 'user.name', 'MUSIXQUARE Test');
  // A user's own rename setting must not hide the path that a file left.
  git('config', 'diff.renames', 'copies');
  write(repository, 'docs/guide.md', 'guide\n');
  write(repository, 'README.md', 'readme\n');
  write(repository, 'src/notes.md', 'a file that the App is built from\n'.repeat(20));
  commit('base');
  git('checkout', '--quiet', '-b', 'change');
  change(repository);
  commit('change');
  const head = git('rev-parse', 'HEAD');
  git('checkout', '--quiet', 'main');
  // The base branch moves on; its own change is not part of the pull request.
  write(repository, 'browser/other.ts', 'export {};\n');
  commit('base moves on');
  git('merge', '--quiet', '--no-ff', '-m', 'merge', 'change');
  return { repository, head };
}

function write(repository: string, path: string, content: string): void {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), content);
}

describe('documents-only pull requests', () => {
  it('counts docs/ and Markdown files of the root folder as documents, and nothing else', () => {
    for (const path of ['docs/a.md', 'docs/design/shot.png', 'README.md']) {
      expect(isDocumentPath(path), path).toBe(true);
    }
    for (const path of [
      'cloudflare/remote-share-ops.md',
      'scripts/mx/npm/README.md',
      'src/docs/a.md',
      'docs',
      'docs.ts',
      'LICENSE',
      'package.json',
      '.github/workflows/ci.yml',
    ]) {
      expect(isDocumentPath(path), path).toBe(false);
    }
  });

  it('answers yes for documents and no as soon as one other file changes', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const documents = mergedPullRequest((repository) => {
      write(repository, 'docs/guide.md', 'changed\n');
      write(repository, 'docs/한글 문서.md', 'new\n');
      write(repository, 'README.md', 'changed\n');
    });
    expect(pullRequestPaths(documents.repository, documents.head).sort()).toEqual([
      'README.md',
      'docs/guide.md',
      'docs/한글 문서.md',
    ]);
    expect(isDocsOnlyChange(documents.repository, documents.head)).toBe(true);

    const mixed = mergedPullRequest((repository) => {
      write(repository, 'docs/guide.md', 'changed\n');
      write(repository, 'css/style.css', 'body {}\n');
    });
    expect(isDocsOnlyChange(mixed.repository, mixed.head)).toBe(false);
  });

  it('still counts a file that moved out of src/ into docs/', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { repository, head } = mergedPullRequest((directory) => {
      write(directory, 'docs/notes.md', readFileSync(join(directory, 'src/notes.md'), 'utf8'));
      rmSync(join(directory, 'src/notes.md'));
    });
    expect(pullRequestPaths(repository, head).sort()).toEqual(['docs/notes.md', 'src/notes.md']);
    expect(isDocsOnlyChange(repository, head)).toBe(false);
  });

  it('runs everything when the list cannot be read or belongs to another commit', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { repository, head } = mergedPullRequest((directory) => {
      write(directory, 'docs/guide.md', 'changed\n');
    });
    expect(isDocsOnlyChange(repository, '')).toBe(false);
    expect(isDocsOnlyChange(repository, 'a'.repeat(40))).toBe(false);
    expect(isDocsOnlyChange(temporaryDirectory(), head)).toBe(false);
  });

  it('writes its answer to the job output, and succeeds when it cannot read the list', () => {
    const { repository, head } = mergedPullRequest((directory) => {
      write(directory, 'docs/guide.md', 'changed\n');
    });
    const output = join(temporaryDirectory(), 'output');
    for (const sha of [head, '']) {
      const run = spawnSync(process.execPath, [resolve('scripts/detect-docs-only-change.mts')], {
        cwd: repository,
        encoding: 'utf8',
        env: { ...process.env, PULL_REQUEST_HEAD_SHA: sha, GITHUB_OUTPUT: output },
      });
      expect(run.status, run.stderr).toBe(0);
    }
    expect(readFileSync(output, 'utf8')).toBe('docs_only=true\ndocs_only=false\n');
  });
});
