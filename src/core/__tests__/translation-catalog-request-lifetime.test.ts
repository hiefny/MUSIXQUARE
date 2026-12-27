import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare } from 'miniflare';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { localWorkerdPort } from './helpers/local-workerd-port.ts';

/**
 * The canonical catalog lookup (currentTranslationEntry in
 * cloudflare/translation-community-catalog.ts) in actual workerd request
 * contexts.
 *
 * Every suggestion request of a language shares one catalog read, and workerd
 * settles a promise only inside the request that created it. The page aborts a
 * running list read when the visitor changes the language or leaves, so the
 * request that started the catalog read can end mid-read. Before the fix every
 * later lookup of that language in the isolate was rejected: the list, a
 * submission and the admin review all failed until the isolate was replaced.
 *
 * A service binding stands in for the assets and holds the first manifest read
 * until it is released. The entry Worker cancels the request marked
 * cancellable when told to, as a client abort would. Every step waits for an
 * observed state instead of a time margin.
 */

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const catalogSource = fileURLToPath(
  new URL('../../../cloudflare/translation-community-catalog.ts', import.meta.url),
);
const appDate = readFileSync(
  new URL('../../../cloudflare/wrangler.app.toml', import.meta.url),
  'utf8',
).match(/compatibility_date = "([^"]+)"/)![1]!;

const ENTRY_SCRIPT = `
let cancelRequested = false;
export default { async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/cancel') {
    cancelRequested = true;
    return new Response('ok');
  }
  const cancellable = url.searchParams.has('cancellable');
  url.search = '';
  const controller = new AbortController();
  let settled = false;
  const operation = env.APP.fetch(new Request(url, { signal: controller.signal }))
    .then(async (response) => new Response(await response.text(), response))
    .catch(() => new Response('lookup request failed', { status: 502 }))
    .finally(() => { settled = true; });
  if (!cancellable) return operation;
  while (!settled && !cancelRequested) await new Promise((resolve) => setTimeout(resolve, 5));
  if (settled) return operation;
  cancelRequested = false;
  controller.abort();
  return new Response('cancelled', { status: 499 });
} };
`;

// /lookup counts a call before it awaits the shared read.
const APP_SHIM = `
import { currentTranslationEntry } from ${JSON.stringify(catalogSource)};
let entered = 0;
export default { async fetch(request, env) {
  if (new URL(request.url).pathname === '/state') return Response.json({ entered });
  entered += 1;
  try {
    const entry = await currentTranslationEntry(env, 'es', 'app', 'player.play');
    return Response.json({ current: entry && entry.current });
  } catch (error) {
    return Response.json({ error: error.code || 'UNEXPECTED' }, { status: error.status || 500 });
  }
} };
`;

const ASSETS_SCRIPT = `
let missing = false;
let holdFirst = false;
let reads = 0;
let holding = false;
let released = false;
const json = (value, status = 200) => Response.json(value, { status });
export default { async fetch(request) {
  const { pathname } = new URL(request.url);
  if (pathname === '/__hold') {
    holdFirst = true;
    return json({});
  }
  if (pathname === '/__release') {
    released = true;
    return json({});
  }
  if (pathname === '/__missing') {
    missing = true;
    return json({});
  }
  if (pathname === '/__state') return json({ reads, holding });
  if (pathname === '/translation-catalogs.json') {
    reads += 1;
    if (holdFirst && reads === 1) {
      holding = true;
      const giveUpAt = Date.now() + 10000;
      while (!released && Date.now() < giveUpAt) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      holding = false;
    }
    if (missing) return json({ error: 'missing' }, 404);
    return json({ version: 1, locales: { es: '/assets/translation-catalog-es-AbCd1234.json' } });
  }
  return json({
    locale: { code: 'es' },
    entries: [{ id: 'app:player.play', surface: 'app', key: 'player.play',
      sourceEn: 'Play', sourceKo: '재생', current: 'Reproducir' }],
  });
} };
`;

const FOUND = { status: 200, body: { current: 'Reproducir' } };
const UNAVAILABLE = { status: 503, body: { error: 'TRANSLATIONS_UNAVAILABLE' } };

type LocalService = { fetch(input: string, init?: RequestInit): Promise<Response> };

let appScript: string;
let runtime: Miniflare | undefined;

beforeAll(async () => {
  const bundled = await build({
    absWorkingDir: repository,
    stdin: { resolveDir: repository, loader: 'ts', contents: APP_SHIM },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
  });
  appScript = bundled.outputFiles[0]!.text;
}, 30_000);

afterEach(async () => {
  await runtime?.dispose();
  runtime = undefined;
}, 30_000);

async function until(what: string, condition: () => Promise<boolean>) {
  const giveUpAt = Date.now() + 5_000;
  while (!(await condition())) {
    if (Date.now() > giveUpAt) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function harness() {
  const worker = (name: string, script: string, serviceBindings?: Record<string, string>) => ({
    name,
    modules: true,
    compatibilityDate: appDate,
    script,
    ...(serviceBindings ? { serviceBindings } : {}),
    outboundService: () => new Response('External network disabled', { status: 502 }),
  });
  runtime = new Miniflare(
    convertV4MiniflareOptions({
      port: await localWorkerdPort(),
      log: new Log(LogLevel.NONE),
      workers: [
        worker('entry', ENTRY_SCRIPT, { APP: 'app' }),
        worker('app', appScript, { ASSETS: 'assets' }),
        worker('assets', ASSETS_SCRIPT),
      ],
    }),
  );
  await runtime.ready;
  const app = (await runtime.getWorker('app')) as unknown as LocalService;
  const assets = (await runtime.getWorker('assets')) as unknown as LocalService;
  const tell = async (command: 'hold' | 'release' | 'missing') => {
    await (await assets.fetch(`http://assets/__${command}`)).text();
  };
  const assetsState = async () =>
    (await (await assets.fetch('http://assets/__state')).json()) as {
      reads: number;
      holding: boolean;
    };
  return {
    tell,
    async cancel() {
      await (await runtime!.dispatchFetch('http://localhost/cancel')).text();
    },
    async lookup(cancellable = false) {
      const response = await runtime!.dispatchFetch(
        `http://localhost/lookup${cancellable ? '?cancellable' : ''}`,
      );
      const body = await response.text();
      return { status: response.status, body: body.startsWith('{') ? JSON.parse(body) : body };
    },
    async manifestReads() {
      return (await assetsState()).reads;
    },
    async untilHolding() {
      await until('the first manifest read to be held', async () => (await assetsState()).holding);
    },
    async untilEntered(calls: number) {
      await until(`${calls} lookups to start`, async () => {
        const state = (await (await app.fetch('http://app/state')).json()) as { entered: number };
        return state.entered === calls;
      });
    },
  };
}

describe('translation catalog read across workerd requests', () => {
  it('reads again after the request that started the read is cancelled', async () => {
    const test = await harness();
    await test.tell('hold');
    const creator = test.lookup(true);
    await test.untilHolding();
    await test.cancel();
    expect(await creator).toEqual({ status: 499, body: 'cancelled' });
    await test.tell('release');

    expect(await test.lookup()).toEqual(FOUND);
    // The recovered catalog is kept: nothing reads the manifest again.
    expect(await test.lookup()).toEqual(FOUND);
    expect(await test.manifestReads()).toBe(2);
  });

  it('recovers a lookup that was awaiting the shared read when its creator was cancelled', async () => {
    const test = await harness();
    await test.tell('hold');
    const creator = test.lookup(true);
    await test.untilHolding();
    const waiter = test.lookup();
    await test.untilEntered(2);
    await test.cancel();
    expect(await creator).toEqual({ status: 499, body: 'cancelled' });
    await test.tell('release');

    expect(await waiter).toEqual(FOUND);
    expect(await test.lookup()).toEqual(FOUND);
    expect(await test.manifestReads()).toBe(2);
  });

  it('shares one read between concurrent lookups, a failed one included', async () => {
    const test = await harness();
    await test.tell('hold');
    await test.tell('missing');
    const creator = test.lookup();
    await test.untilHolding();
    const waiter = test.lookup();
    await test.untilEntered(2);
    await test.tell('release');

    expect(await creator).toEqual(UNAVAILABLE);
    expect(await waiter).toEqual(UNAVAILABLE);
    expect(await test.manifestReads()).toBe(1);
  });
});
