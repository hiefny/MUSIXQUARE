import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { experimental_readRawConfig } from 'wrangler';

import { workerSurfaceFromToml } from '../../../scripts/audit-ops-drift.mts';
import {
  discoverProductionWranglerMigrationConfigs,
  parseProductionWranglerMigrations,
} from '../../../scripts/check-durable-object-migration-contract.mts';
import { stripTomlComment } from '../../../scripts/lib/toml-text.mts';

// Two guards read the Worker configurations without Wrangler, because the
// scheduled drift audit installs no package. These cases hold their reading to
// that of the parser that deploys.
const roots: string[] = [];

function deployedReading(source: string) {
  const root = mkdtempSync(join(tmpdir(), 'mxqr-wrangler-toml-'));
  roots.push(root);
  const file = join(root, 'wrangler.toml');
  writeFileSync(file, source);
  const config = experimental_readRawConfig({ config: file }).rawConfig;
  const names = (tables: readonly object[] | undefined, key: string): unknown[] =>
    (tables ?? []).map((table) => (table as Record<string, unknown>)[key]);
  const routes = (config.routes ?? []).filter((route) => typeof route !== 'string');
  return {
    worker: config.name,
    migrations: config.migrations ?? [],
    workersDev: config.workers_dev,
    // The audit sorts what has no order of its own.
    customDomains: routes
      .flatMap((route) => ('custom_domain' in route && route.custom_domain ? [route.pattern] : []))
      .sort(),
    crons: [...(config.triggers?.crons ?? [])].sort(),
    bindings: [
      ...(config.assets?.binding ? [config.assets.binding] : []),
      ...(config.version_metadata ? [config.version_metadata.binding] : []),
      ...Object.keys(config.vars ?? {}),
      ...names(config.r2_buckets, 'binding'),
      ...names(config.kv_namespaces, 'binding'),
      ...names(config.d1_databases, 'binding'),
      ...names(config.durable_objects?.bindings, 'name'),
      ...names(config.services, 'binding'),
      ...names(config.ratelimits, 'name'),
    ].sort(),
  };
}

function guardReading(source: string) {
  const surface = workerSurfaceFromToml(source);
  const contract = parseProductionWranglerMigrations(source);
  expect(contract.scriptName).toBe(surface.worker);
  return {
    worker: surface.worker,
    migrations: contract.migrations,
    workersDev: surface.workersDev,
    customDomains: surface.customDomains,
    crons: surface.crons,
    bindings: surface.bindings.map(({ name }) => name).sort(),
  };
}

/** The same settings, with every plain string in single quotes. */
function inSingleQuotes(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      const setting = stripTomlComment(line);
      return setting.replace(/"([^"\\']*)"/gu, "'$1'") + line.slice(setting.length);
    })
    .join('\n');
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('Worker configuration readers', () => {
  it.each(discoverProductionWranglerMigrationConfigs())('read %s as Wrangler does', (file) => {
    const source = readFileSync(file, 'utf8');
    const expected = deployedReading(source);
    expect(guardReading(source)).toEqual(expected);

    const respelled = inSingleQuotes(source);
    expect(respelled).not.toBe(source);
    expect(deployedReading(respelled)).toEqual(expected);
    expect(guardReading(respelled)).toEqual(expected);
  });

  it('keep a # inside either kind of quotes', () => {
    expect(stripTomlComment('a = "x # y" # note')).toBe('a = "x # y" ');
    expect(stripTomlComment("a = 'x # y' # note")).toBe("a = 'x # y' ");
    expect(stripTomlComment('a = "\\" # y" # note')).toBe('a = "\\" # y" ');
  });

  it('still refuse strings over several lines', () => {
    for (const quotes of ['"""', "'''"]) {
      const source = `name = ${quotes}worker-name${quotes}\n`;
      expect(() => parseProductionWranglerMigrations(source)).toThrow('basic string');
      expect(() => workerSurfaceFromToml(source)).toThrow('basic TOML string');
    }
  });
});
