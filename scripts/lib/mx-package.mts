import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Facts about the npm package that its build, smoke and publish checks share. */

/** Generated and git-ignored. dist/ is the App artifact, so the package never goes there. */
export const PACKAGE_OUTPUT = 'release-artifacts/npm/package';
const MANIFEST = 'scripts/mx/npm/manifest.json';
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-(?:alpha|beta|rc)\.\d+)?$/u;

export interface PackageManifest {
  readonly name: string;
  readonly version: string;
  readonly bin: Readonly<Record<string, string>>;
}

export function parsePackageVersion(version: string): {
  readonly release: readonly [number, number, number];
  readonly prerelease: boolean;
} {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`Package version ${version} is not x.y.z or x.y.z-alpha|beta|rc.n.`);
  return {
    release: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: version.includes('-'),
  };
}

export function readPackageManifest(root: string): PackageManifest {
  const manifest = JSON.parse(readFileSync(join(root, MANIFEST), 'utf8')) as PackageManifest;
  parsePackageVersion(manifest.version);
  return manifest;
}

/**
 * The dist-tag for a version that npm has not published yet. A stable version has to be
 * higher than every stable one, because this workflow always moves latest forward.
 */
export function distTagFor(version: string, published: readonly string[]): 'latest' | 'next' {
  if (published.includes(version)) throw new Error(`Version ${version} is already published.`);
  const { release, prerelease } = parsePackageVersion(version);
  if (prerelease) return 'next';
  for (const other of published) {
    const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(other);
    if (!match) continue;
    const difference = release
      .map((part, index) => part - Number(match[index + 1]))
      .find((part) => part !== 0);
    if (difference === undefined || difference < 0) {
      throw new Error(`Version ${version} is not higher than the published ${other}.`);
    }
  }
  return 'latest';
}
