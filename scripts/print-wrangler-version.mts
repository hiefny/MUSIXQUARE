import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The version of the Wrangler that `npm ci` installed under `repoRoot`. */
export function readInstalledWranglerVersion(repoRoot: string): string {
  const packagePath = path.join(repoRoot, 'node_modules', 'wrangler', 'package.json');
  let packageJson: unknown;
  try {
    packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  } catch {
    throw new Error('Cannot read the installed Wrangler package metadata. Run npm ci.');
  }
  const version =
    typeof packageJson === 'object' && packageJson !== null && 'version' in packageJson
      ? packageJson.version
      : undefined;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error('The installed Wrangler package has an invalid version.');
  }
  return version;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  console.log(readInstalledWranglerVersion(repoRoot));
}
