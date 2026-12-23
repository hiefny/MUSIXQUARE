import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { distTagFor, readPackageManifest } from './lib/mx-package.mts';

/**
 * Reads the public registry before a publish: the version must be new, and the package
 * must exist, because npm trusts a workflow only for a package that already exists.
 * Prints the dist-tag and, in GitHub Actions, writes it as the output dist_tag.
 */
export async function publishedVersions(
  name: string,
  get: typeof fetch = fetch,
): Promise<string[]> {
  const response = await get(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
    headers: { accept: 'application/vnd.npm.install-v1+json', 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) {
    throw new Error(
      'The package is not on npm yet. The owner publishes the first version by hand.',
    );
  }
  if (!response.ok) throw new Error(`The npm registry answered HTTP ${response.status}.`);
  const body = (await response.json()) as { versions?: Record<string, unknown> };
  if (typeof body.versions !== 'object' || body.versions === null) {
    throw new Error('The npm registry answer has no version list.');
  }
  return Object.keys(body.versions);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { name, version } = readPackageManifest(
    resolve(fileURLToPath(new URL('..', import.meta.url))),
  );
  const tag = distTagFor(version, await publishedVersions(name));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `dist_tag=${tag}\n`);
  console.log(`[mx-package] ${name}@${version} is new and gets the dist-tag ${tag}.`);
}
