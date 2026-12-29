/** The previous version of a committed inventory, shared by the JavaScript inventory guards. */

import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';

export function normalizeRepositoryPath(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//u, '');
}

function optionalGitText(repository: string, args: readonly string[]): string | null {
  try {
    return String(
      execFileSync('git', [...args], {
        cwd: repository,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch {
    return null;
  }
}

/**
 * The text of the inventory before its latest change: the committed one while
 * the file has uncommitted edits, otherwise the one before the commit that
 * changed it last. `null` when git holds no earlier version.
 */
export function previousInventoryText(repository: string, inventoryPath: string): string | null {
  const repositoryPath = normalizeRepositoryPath(relative(repository, inventoryPath));
  const status = optionalGitText(repository, ['status', '--porcelain', '--', repositoryPath]);
  if (status?.trim()) return optionalGitText(repository, ['show', `HEAD:${repositoryPath}`]);
  const lastChange = optionalGitText(repository, [
    'log',
    '-1',
    '--format=%H',
    '--',
    repositoryPath,
  ])?.trim();
  return lastChange
    ? optionalGitText(repository, ['show', `${lastChange}^:${repositoryPath}`])
    : null;
}
