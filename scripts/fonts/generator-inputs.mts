/**
 * What the generators of fonts/app/ and of the Noto Sans KR copies read before
 * they build: their previous record and the versions of their tools.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** The installed version of each tool package, in the order given. */
export async function toolVersions(
  repoRoot: string,
  packages: readonly string[],
): Promise<Record<string, string>> {
  const versions: Record<string, string> = {};
  for (const name of packages) {
    const manifest: unknown = JSON.parse(
      await readFile(path.join(repoRoot, 'node_modules', name, 'package.json'), 'utf8'),
    );
    const version =
      typeof manifest === 'object' && manifest !== null && 'version' in manifest
        ? manifest.version
        : undefined;
    if (typeof version !== 'string') throw new Error(`Cannot read the ${name} version`);
    versions[name] = version;
  }
  return versions;
}

/**
 * The record a tool wrote before, or null when there is no such file: a first
 * build. A record that is there but cannot be read, such as one left with a
 * merge conflict, throws with the way out, because taking it for a first build
 * would accept whatever bytes the run makes.
 */
export async function readPreviousRecord<T>(
  recordPath: string,
  read: () => Promise<T>,
  wayOut: string,
): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw new Error(
      `${recordPath} cannot be read: ${error instanceof Error ? error.message : String(error)}. ` +
        `Nothing was written. Restore it, or ${wayOut}.`,
      { cause: error },
    );
  }
}
