import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The image digest of the Playwright version named beside it. A digest wins over
 * its tag, so a new tag with the old digest would keep running the old browsers:
 * change both, here and in the workflows, when @playwright/test is updated.
 */
export const PINNED_PLAYWRIGHT_IMAGE = {
  version: '1.65.1',
  digest: 'sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579',
};

export function installedPlaywrightVersion(): string {
  const lock = JSON.parse(readFileSync(resolve('package-lock.json'), 'utf8')) as {
    packages: Record<string, { version?: string }>;
  };
  const version = lock.packages['node_modules/@playwright/test']?.version;
  if (!version || version !== lock.packages['node_modules/playwright-core']?.version) {
    throw new Error('package-lock.json does not hold one Playwright version.');
  }
  return version;
}

/** The `image:` line that every browser job must have. */
export function playwrightImageLine(): string {
  const { version, digest } = PINNED_PLAYWRIGHT_IMAGE;
  return `      image: mcr.microsoft.com/playwright:v${version}-noble@${digest}`;
}

/** Tells whoever updates Playwright where the digest of the new image comes from. */
export function playwrightImageHelp(): string {
  const tag = `v${installedPlaywrightVersion()}-noble`;
  return (
    `Every browser job in ci.yml, e2e.yml and status-monitor.yml, and PINNED_PLAYWRIGHT_IMAGE, ` +
    `must name the image ${tag} with its own digest. Read the digest with ` +
    `"docker buildx imagetools inspect mcr.microsoft.com/playwright:${tag}" (the first Digest ` +
    `line), or in the docker-content-digest header of "curl -sI -H 'Accept: ` +
    `application/vnd.oci.image.index.v1+json, ` +
    `application/vnd.docker.distribution.manifest.list.v2+json' ` +
    `https://mcr.microsoft.com/v2/playwright/manifests/${tag}".`
  );
}
