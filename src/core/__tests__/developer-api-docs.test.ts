import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { actions, reads } from '../../../cloudflare/developer-api-catalog.ts';
import { DeveloperApiRateLimiter } from '../../../cloudflare/developer-api-worker.ts';
import { PLAYLIST_MAX_ITEMS } from '../../../cloudflare/pro-room-queue-mode.ts';

const endpoints = [
  ...Object.entries(reads).map(([name, { path }]) => ({
    method: 'GET',
    path: '/rooms/{roomCode}' + path,
    name,
  })),
  ...Object.keys(actions).map((name) => ({
    method: 'POST',
    path: '/rooms/{roomCode}/commands/' + name,
    name,
  })),
];

const DOC_PATH = '.workshop/developers/developers.html';
const OPENAPI_PATH = 'public/developers/openapi.yaml';
const WORKER_PATH = 'cloudflare/developer-api-worker.ts';
/** The rules that the public API, the private API server and the PRO room share. */
const RULES_PATH = 'cloudflare/developer-api-rules.ts';
const PRO_ROOM_WORKER_PATH = 'cloudflare/pro-room-worker.ts';

const PUBLIC_ERROR_CONTRACT = [
  ['API_DISABLED', 503, true],
  ['API_NOT_CONFIGURED', 503, true],
  ['ASSET_CAPACITY_EXCEEDED', 409, false],
  ['BACKEND_UNAVAILABLE', 503, true],
  ['BROWSER_ORIGIN_FORBIDDEN', 403, false],
  ['COMMAND_CAPACITY_EXCEEDED', 409, false],
  ['COORDINATOR_INCOMPATIBLE', 409, false],
  ['DEVELOPER_API_AUTHORITY_STALE', 409, false],
  ['FORBIDDEN', 403, false],
  ['HTTPS_REQUIRED', 403, false],
  ['IDEMPOTENCY_CONFLICT', 409, false],
  ['IDEMPOTENCY_KEY_REQUIRED', 400, false],
  ['INTERNAL_RESPONSE_INVALID', 503, true],
  ['INVALID_REQUEST', 400, false],
  ['NOT_FOUND', 404, false],
  ['NO_MEDIA', 409, false],
  ['PLAYLIST_CAPACITY_EXCEEDED', 409, false],
  ['PLAYLIST_REVISION_CONFLICT', 409, false],
  ['QUEUE_MODE_REVISION_CONFLICT', 409, false],
  ['RATE_LIMITED', 429, true],
  ['RESERVATION_CAPACITY_EXCEEDED', 409, false],
  ['ROOM_QUOTA_EXCEEDED', 409, false],
  ['ROOM_SLEEPING', 409, false],
  ['ROOM_STATE_CAPACITY_EXCEEDED', 409, false],
  ['UNAUTHORIZED', 401, false],
  ['UNSUPPORTED_API_VERSION', 400, false],
  ['UPLOAD_INCOMPLETE', 409, true],
  ['UPLOAD_MISMATCH', 409, false],
] as const;

function extractDeclarationBlock(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  expect(startIndex).toBeGreaterThanOrEqual(0);
  expect(endIndex).toBeGreaterThan(startIndex);
  return source.slice(startIndex + start.length, endIndex);
}

/** Counts how many requests one operation lets through in one window. */
async function allowedRequests(operation: string, key: (index: number) => string | null) {
  let buckets: unknown;
  const limiter = new DeveloperApiRateLimiter({
    storage: {
      get: async (name: string) => (name === 'buckets' ? structuredClone(buckets) : undefined),
      put: async (name: string, value: unknown) => {
        if (name === 'buckets') buckets = structuredClone(value);
      },
    },
  } as never);
  for (let count = 0; ; count += 1) {
    const keyId = key(count);
    const response = await limiter.fetch(
      new Request('https://developer-api-rate.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation, ...(keyId ? { keyId, roomGeneration: 0 } : {}) }),
      }),
    );
    if (!((await response.json()) as { allowed: boolean }).allowed) return count;
  }
}

describe('Developer API public documentation', () => {
  it('uses the shared policy-page shell and canonical public URL', async () => {
    const html = await readFile(DOC_PATH, 'utf8');

    expect(html).toContain('<link rel="canonical" href="https://musixquare.com/developers">');
    expect(html).toContain('<link rel="stylesheet" href="/web-fonts/first.css" vite-ignore />');
    expect(html).toContain('<link rel="stylesheet" href="/legal-pages.css">');
    expect(html).toContain('<header class="policy-header">');
    expect(html).toContain('<main class="policy-shell">');
    expect(html).toContain('<article class="policy-doc">');
    expect(html).toContain('<footer class="policy-footer">');
    expect(html).toContain('href="/developers/openapi.yaml"');
    expect(html).toContain('<h1>Developer API</h1>');
    expect(html).not.toMatch(/private beta/i);
  });

  it('documents every enabled public route and the server-only security boundary', async () => {
    const html = await readFile(DOC_PATH, 'utf8');
    for (const { method, path } of endpoints) {
      expect(html).toContain(
        `<span class="api-method">${method}</span><span class="api-path">${path}</span>`,
      );
    }
    expect(html).toContain('<code>https://api.musixquare.com</code>');
    expect(html).toContain("const baseUrl = 'https://api.musixquare.com';");
    expect(html).not.toMatch(/api\.musixquare\.com\/v\d+/);
    expect(html).toContain("baseUrl + '/rooms/' + roomCode + path");
    expect(html).toContain('<code>Musixquare-Version: 2</code>');
    expect(html).toContain("'Musixquare-Version': '2'");
    expect(html).toContain('window.mx');
    expect(html).toContain('Keep your existing valid room key');
    expect(html).toContain('return result.data;');
    expect(html).toContain('server-to-server API');
    expect(html).toContain('Calls made directly from browser pages are rejected');
    expect(html).toContain('Authority and attribution');
    expect(html).toContain('highest-privilege room credential within its assigned scopes');
    expect(html).toContain('separately identify the requesting user');
    expect(html).toMatch(
      /Require explicit confirmation for destructive or broadly scoped\s+actions/,
    );
    expect(html).toContain('Every mutation requires a unique <code>Idempotency-Key</code>');
    expect(html).toContain('directly to a short-lived signed R2 URL');
  });

  it('says where a key comes from before how to send it', async () => {
    const html = await readFile(DOC_PATH, 'utf8');
    const section = html.split('id="authentication"')[1]?.split('</details>')[0] ?? '';
    const request = section.indexOf('href="mailto:contact@musixquare.com"');

    expect(request).toBeGreaterThan(-1);
    expect(section.indexOf('Authorization: Bearer')).toBeGreaterThan(request);
    expect(section).toContain('Never include an existing key in an email.');
  });

  it('contains placeholders rather than a deployable Developer API credential', async () => {
    const html = await readFile(DOC_PATH, 'utf8');
    const liveKeyPattern = /mxqr_live_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}/;

    expect(html).not.toMatch(liveKeyPattern);
    expect(html).toContain('mxqr_live_&lt;key-id&gt;.&lt;secret&gt;');
    expect(html).not.toContain("const roomCode = '000001'");
  });

  it('says that selecting the active playlist changes nothing', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    const sentence = 'Selecting the playlist that is already active changes nothing and ends as ';
    expect(html).toContain(sentence + '<code>already_applied</code>.');
    expect(spec).toContain(sentence + 'already_applied.');
  });

  it('publishes an OpenAPI 3.1 contract for the same route surface', async () => {
    const spec = await readFile(OPENAPI_PATH, 'utf8');
    const paths = [...spec.matchAll(/^ {2}(\/\S+):$/gm)].map((m) => m[1]);
    expect(paths.sort()).toEqual(['/health', ...endpoints.map((e) => e.path)].sort());
    const health = spec.split('  /health:\n')[1]?.split(/^ {2}\//m)[0];
    expect(health).not.toContain('ApiVersion');
    expect(spec).toContain(
      '    ApiVersion:\n      name: Musixquare-Version\n      in: header\n      required: false',
    );
    expect(spec).toContain("schema: { type: string, enum: ['2'], default: '2' }");
    expect(spec).toContain("schema: { type: string, const: '2' }");
    for (const { path, method, name } of endpoints) {
      const operation = spec.split('  ' + path + ':\n')[1]?.split(/^ {2}\/|^components:/m)[0];
      expect(operation).toContain('    ' + method.toLowerCase() + ':');
      expect(operation?.match(/#\/components\/parameters\/ApiVersion'/g)).toHaveLength(1);
      expect(operation).toContain(
        "Musixquare-Version: { $ref: '#/components/headers/ApiVersion' }",
      );
      expect(operation).toContain('x-command: ' + name + '\n');
      expect(operation).toContain('required: [ok, command, data]');
      expect(operation).toContain('command: { const: ' + name + ' }');
      expect(operation).toContain("data: { $ref: '#/components/schemas/");
      if (method === 'POST') expect(operation).toContain('requestBody:');
    }
    expect(spec).toContain('required: [ok, error]');
    expect(spec).toContain('ok: { const: false }');

    expect(spec).toMatch(/^openapi: 3\.1\.0/m);
    expect(spec).toMatch(/^ {2}version: 2\.0\.0$/m);
    expect(spec).not.toContain('schemaVersion');
    expect(spec).not.toMatch(/^ {8}version: /m);
    expect(spec).toContain('operationId: listPlaylists');
    expect(spec).toContain('operationId: getPlaylistQueue');
    expect(spec).toContain('operationId: deleteQueueItem');
    expect(spec).toContain('command: { const: playlists.select }');
    expect(spec).not.toMatch(/^ {2}version: .*beta/im);
    expect(spec).toContain('url: https://api.musixquare.com');
    expect(spec).toContain('developerApiKey: []');
    expect(spec).toContain('highest-privilege room credential within its assigned scopes');
    expect(spec).toContain('MUSIXQUARE does not verify the human requester');
    expect(spec).toContain('must confirm destructive or broadly scoped actions explicitly');
    expect(spec).toContain('Idempotency-Key');
    expect(spec).toContain('queueItemIds');
    expect(spec).toContain('sha256:');
    expect(spec).not.toContain('/internal/');
  });

  it('closes the request schemas and leaves every response open to new fields', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    const schemas = new Map(
      [
        ...spec
          .slice(spec.indexOf('\n  schemas:\n'), spec.indexOf('\n  responses:\n'))
          .matchAll(/^ {4}(\w+):\n((?: {5,}.*\n)+)/gm),
      ].map((match) => [match[1] ?? '', match[2] ?? '']),
    );
    const requests = new Set<string>();
    const collect = (source: string): void => {
      for (const [, name = ''] of source.matchAll(/#\/components\/schemas\/(\w+)/g)) {
        if (requests.has(name)) continue;
        requests.add(name);
        collect(schemas.get(name) ?? '');
      }
    };
    const bodies = [...spec.matchAll(/^ {6}requestBody:\n(?: {7,}.*\n)+/gm)].map(([body]) => body);
    expect(bodies).toHaveLength(Object.keys(actions).length);
    bodies.forEach(collect);

    const closed = 'additionalProperties: false\n';
    let closedInRequests = 0;
    for (const name of requests) {
      const schema = schemas.get(name) ?? '';
      const objects = schema.match(/type: object\n/g)?.length ?? 0;
      const strict = schema.split(closed).length - 1;
      if (name === 'EmptyArguments') expect(schema).toContain('maxProperties: 0');
      else expect(strict, name).toBe(objects);
      closedInRequests += strict;
    }
    // Nothing else in the file may refuse a field that a later release adds.
    expect(closedInRequests).toBeGreaterThan(0);
    expect(spec.split(closed)).toHaveLength(closedInRequests + 1);

    expect(html).toContain('Ignore new optional response fields you do not recognize.');
    expect(spec).toMatch(/ignore response fields you do not\s+recognize/);
  });

  it('states the limits that the rate limiter and the room apply', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    const onPage = extractDeclarationBlock(
      html,
      '<details class="policy-accordion" id="limits-and-supported-media">',
      '</details>',
    );
    const inSpec = extractDeclarationBlock(spec, '  description: |\n', '  contact:\n');
    vi.useFakeTimers({ now: new Date('2026-12-01T00:00:00.000Z'), toFake: ['Date'] });
    try {
      const perKey = (operation: string) => allowedRequests(operation, () => 'k'.repeat(16));
      const perRoom = (operation: string) =>
        allowedRequests(operation, (index) => String(index).padStart(16, '0'));
      const minute = [
        'authenticated-read',
        'authenticated-command',
        'authenticated-queue-write',
      ] as const;
      const hour = [
        'authenticated-media-upload-create',
        'authenticated-media-upload-complete',
      ] as const;
      const [reads, commands, edits] = await Promise.all(minute.map(perKey));
      const [roomReads, roomCommands, roomEdits] = await Promise.all(minute.map(perRoom));
      const [uploads, completions] = await Promise.all(hour.map(perKey));
      const [roomUploads, roomCompletions] = await Promise.all(hour.map(perRoom));
      const ingress = await allowedRequests('ingress-read', () => null);
      for (const source of [onPage, inSpec].map((text) => text.replace(/\s+/g, ' '))) {
        expect(source).toContain(
          `Per minute, a key can make ${reads} reads (including command polling), ${commands} playback, effect, playlist-selection or queue-mode commands, and ${edits} queue edits.`,
        );
        expect(source).toContain(
          `All keys of a room together can make ${roomReads}, ${roomCommands} and ${roomEdits}.`,
        );
        expect(source).toMatch(
          new RegExp(
            `${uploads} new (?:upload )?reservations and ${completions} completion requests`,
          ),
        );
        expect(source).toMatch(
          new RegExp(`of a room together (?:can make )?${roomUploads} and ${roomCompletions}\\.`),
        );
        expect(source).toContain(`one IP address together are limited to ${ingress} a minute`);
        for (const header of ['RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset']) {
          expect(source).toContain(header);
        }
      }
    } finally {
      vi.useRealTimers();
    }
    const items = PLAYLIST_MAX_ITEMS.toLocaleString('en-US');
    expect(onPage).toContain(`Up to ${items} items in each of the three`);
    expect(html).toContain(`A playlist cannot hold more than ${items} items.`);
  });

  it('keeps the internal authority design aligned with the public API principal', async () => {
    const [identityDesign, proDesign] = await Promise.all([
      readFile('docs/design/account-identity-and-room-authority.md', 'utf8'),
      readFile('docs/design/pro-room-architecture-and-operations.md', 'utf8'),
    ]);
    expect(identityDesign).toContain('separate server-to-server principal');
    expect(proDesign).toMatch(/independent room-authoritative\s+principals/);
    for (const design of [identityDesign, proDesign]) {
      expect(design).not.toMatch(
        /BOT and\s+Developer API commands are checked as the initiating room member/,
      );
    }
  });

  it('distinguishes available key scopes from live room authority and documents both 503 bodies', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    for (const source of [html, spec]) {
      expect(source).toContain('authority generation');
      expect(source).toContain('SERVICE_MAINTENANCE');
      expect(source).toContain('SERVICE_MAINTENANCE_STATUS_UNAVAILABLE');
      expect(source).toContain('Retry-After');
    }
    const maintenance = extractDeclarationBlock(spec, '    ServiceMaintenance:\n', '    Error:\n');
    expect(maintenance).toContain(
      'required: [error, maintenance, revision, activatedAt, settlesAt]',
    );
    expect(maintenance).toContain('maintenance: { const: true }');
    const unavailable = spec.slice(spec.indexOf('    Unavailable:\n'));
    expect(unavailable).toContain('oneOf:');
    for (const schema of ['Error', 'ServiceMaintenance']) {
      expect(unavailable).toContain(`$ref: '#/components/schemas/${schema}'`);
    }
    expect(spec.match(/'503': \{ \$ref: '#\/components\/responses\/Unavailable' \}/g)).toHaveLength(
      endpoints.length,
    );
  });

  it('keeps the larger returned thumbnail limit separate from write metadata', async () => {
    const spec = await readFile(OPENAPI_PATH, 'utf8');
    const outputs = extractDeclarationBlock(spec, '    QueueItem:\n', '    Room:\n');
    const inputs = extractDeclarationBlock(
      spec,
      '    YouTubeQueueItemCreate:\n',
      '    MediaUploadReservation:\n',
    );
    expect(outputs.match(/thumbnail: .*maxLength: 2048 /g)).toHaveLength(2);
    expect(
      inputs.match(/thumbnail:\n +type: string\n +minLength: 1\n +maxLength: 512\n/g),
    ).toHaveLength(2);
  });

  it('names only picture hosts that the app may load', async () => {
    const [html, spec, appWorker] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
      readFile('cloudflare/app-worker.ts', 'utf8'),
    ]);
    const appPolicy = appWorker.split('\n').find((line) => line.includes('https://i.ytimg.com'));
    const pictureSources = /img-src ([^;]+);/.exec(appPolicy ?? '')?.[1]?.split(' ');
    const onPage = extractDeclarationBlock(html, 'The optional <code>thumbnail</code>', '</dd>');
    const inSpec = extractDeclarationBlock(
      spec,
      'Address of the picture that lock screens',
      '    YouTubeQueueItemBatchCreate:\n',
    );
    for (const source of [onPage, inSpec]) {
      const hosts = source.match(/https:\/\/[a-z.]+[a-z]/g);
      expect(hosts).toEqual(['https://i.ytimg.com', 'https://img.youtube.com']);
      expect(pictureSources).toEqual(expect.arrayContaining(hosts ?? []));
    }
  });

  it('documents persistent room-wide effects, scopes, ranges, and partial commands', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);

    expect(html).toContain('<code>effects:read</code>');
    expect(html).toContain('<code>effects:control</code>');
    expect(html).toContain('/rooms/{roomCode}/effects');
    expect(html).toContain("submit('audio.setEffects'");
    expect(html).toContain('every supplied nested object must contain at least one field');
    expect(html).toContain('persisted across PRO room sleep/wake cycles and client reconnects');
    expect(html).toMatch(
      /applied directly by the room server even while the\s+runtime is sleeping/,
    );
    expect(html).toContain('there is no browser coordinator');
    expect(spec).toContain(
      'Playback and effect commands are authorized and applied by the PRO room server',
    );
    expect(html).not.toMatch(/effect command still requires an awake room/i);

    for (const example of [
      'mixPercent: 40',
      '{ mixPercent: 0 }',
      '[0, -2, 0, 4, 6]',
      '[0, 0, 0, 0, 0]',
      'on value is <code>60</code>; off is\n              <code>0</code>',
      'on value is <code>120</code>; neutral/off is <code>100</code>',
      'virtualTreble: { enabled: true }',
      'No extra effects version header is needed',
      '<code>enabled</code> is a boolean',
    ]) {
      expect(html).toContain(example);
    }
    expect(html).toContain('YouTube playback is unaffected');
    expect(html).toContain('<code>decaySeconds</code> 0.1&ndash;10,');
    expect(spec.match(/decaySeconds: .*minimum: 0\.1, maximum: 10 /g)).toHaveLength(2);
    expect(html).toContain('do not control device-local volume, channel roles');

    expect(spec).toContain('operationId: getEffects');
    expect(spec).toContain('EffectsState:');
    expect(spec).toContain('RoomEffects:');
    expect(spec).not.toContain('EffectsStateV2:');
    expect(spec).not.toContain('RoomEffectsV2:');
    expect(spec).toContain('EffectsArguments:');
    expect(spec).toContain('EffectsPatch:');
    expect(spec).toContain('command: { const: audio.setEffects }');
    expect(spec).toContain('minProperties: 1');
    expect(spec).toContain('required: [view, roomCode, revision, updatedAtMs, effects]');
    expect(spec).toContain(
      'required: [reverb, equalizer, virtualBass, virtualSurround, virtualTreble]',
    );
    expect(spec).toContain('virtualTreble: { $ref:');
    expect(spec).not.toContain('X-MXQR-Effects-Version');
    expect(spec).not.toContain('EffectsVersion:');
    const effects = extractDeclarationBlock(
      spec,
      'operationId: getEffects\n',
      'operationId: getQueueMode\n',
    );
    expect(effects).toContain('Always includes virtualTreble');
    expect(effects).toContain('IfNoneMatch');
    expect(effects).toContain("'304': { $ref: '#/components/responses/NotModified' }");
    expect(spec).toContain('    NotModified:\n      description: Representation is unchanged.');
    expect(spec).toContain(
      'required: [mixPercent, decaySeconds, preDelaySeconds, lowCutPercent, highCutPercent]',
    );
    expect(spec).toContain('items: { type: number, minimum: -12, maximum: 12 }');
    expect(spec).toContain('strengthPercent: { type: number, minimum: 0, maximum: 100 }');
    expect(spec).toContain('widthPercent: { type: number, minimum: 0, maximum: 200 }');
    // The seek bound the Workers, the App and the control tool also hold.
    expect(spec).toContain('positionSeconds: { type: number, minimum: 0, maximum: 315360000 }');
    expect(html).toContain('between 0 and 315360000.');
    expect(await readFile('cloudflare/pro-room-session-contract.ts', 'utf8')).toContain(
      'PLAYBACK_MAX_POSITION_SECONDS = 10 * 365 * 24 * 60 * 60;',
    );
    expect(await readFile(RULES_PATH, 'utf8')).toContain(
      '<= PRO_ROOM_PLAYBACK_MAX_POSITION_SECONDS',
    );
    for (const path of [PRO_ROOM_WORKER_PATH, 'src/pro-room/api.ts']) {
      expect(await readFile(path, 'utf8')).toContain('> PRO_ROOM_PLAYBACK_MAX_POSITION_SECONDS');
    }
    expect(await readFile('src/ui/control-runtime.ts', 'utf8')).toContain('> 315_360_000');
    expect(await readFile('scripts/mx/tools.mts', 'utf8')).toContain('maximum: 315360000 ');

    const numberedHeadings = [...html.matchAll(/<h2>(\d+)\./g)].map((match) => Number(match[1]));
    expect(numberedHeadings).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('documents optimistic, explicit queue-mode control without exposing shuffle order', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);

    expect(html).toContain('/rooms/{roomCode}/queue-mode');
    expect(html).toContain('Every queue mode update supplies the desired state');
    expect(html).toContain('<code>409 QUEUE_MODE_REVISION_CONFLICT</code>');
    expect(html).toContain('work while the PRO room is sleeping');
    expect(html).toContain('The exact shuffle order is server-owned and intentionally hidden');
    expect(html).toContain("repeatMode: 'all'");
    expect(html).toContain('baseRevision: queueMode.revision');

    expect(spec).toContain('operationId: getQueueMode');
    expect(spec).toContain('operationId: updateQueueMode');
    expect(spec).toContain('QueueModeState:');
    expect(spec).toContain('QueueModeUpdate:');
    expect(spec).toContain('required: [baseRevision, repeatMode, shuffleEnabled]');
    expect(spec).toContain('repeatMode: { enum: [off, all, one] }');
    expect(spec).toContain('Requires playback:read');
    expect(spec).toContain('Requires playback:control');
    expect(spec).toContain('QUEUE_MODE_REVISION_CONFLICT');
    expect(spec).not.toMatch(/^\s+shuffleOrder:/m);
  });

  it('documents exact YouTube sub-item reads and playback.playItem control in both references', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);

    for (const field of [
      'youtubeSubIndex',
      'youtubeVideoId',
      'youtubeSubItemCount',
      'youtubeEntrySubIndex',
    ]) {
      expect(html).toContain(`<code>${field}</code>`);
      expect(spec).toContain(`${field}:`);
    }
    expect(html).toContain("submit('playback.playItem'");
    expect(html).toContain('clients do not send one');
    expect(spec).toContain('the server derives and validates the video ID');
    expect(spec).toContain('minimum: 0');
    expect(spec).toContain('maximum: 4999');
  });

  it('documents atomic YouTube batches and bounded non-atomic audio upload concurrency', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);

    expect(html).toContain('/rooms/{roomCode}/commands/queue.addBatch');
    expect(html).toContain('Atomically add 1&ndash;100 YouTube items');
    expect(html).toContain('whichever comes first: 100 items or a 128 KiB');
    expect(html).toContain('A manifest accepts 1&ndash;5,000 IDs, preserves duplicates');
    expect(html).toContain('Math.min(2, pending.length)');
    expect(html).toContain('Multi-file audio upload is intentionally not atomic');
    expect(spec).toContain('operationId: addYouTubeQueueItemsBatch');
    expect(spec).toContain('YouTubeQueueItemBatchCreate:');
    expect(spec).toContain('maxItems: 100');
    expect(spec).toContain('whichever is reached first: 100 items or a 128 KiB');
    expect(spec).toContain('videoIds: [playlistId]');
    expect(spec).toContain('maxItems: 5000');
    expect(spec).toContain('Duplicates are significant and preserved');
  });

  it('distinguishes full clear, credential-owned cleanup, and one-item deletion', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);

    expect(html).toContain("submit('queue.clear', { confirm: true }, clearKey)");
    expect(html).toContain("submit('queue.clearOwned', { confirm: true }, cleanupKey)");
    expect(html).toContain("method: 'POST'");
    expect(html).toContain("'Idempotency-Key': key");
    expect(spec).toContain('confirm: { const: true }');
    expect(spec.match(/#\/components\/schemas\/ConfirmArguments'/g)).toHaveLength(2);
    expect(html).toContain('clearedQueue.currentQueueItemId); // null');
    expect(html).toContain('clearedQueue.items.length); // 0');
    expect(html).toContain('Tracks from participants and other keys remain.');
    expect(html).toContain('removes tracks added by');

    expect(spec).toContain('operationId: clearQueue');
    expect(spec).toContain('operationId: deleteQueueItemsOwnedByCurrentApiKey');
    expect(spec).toContain('operationId: deleteQueueItem');
    expect(spec).toContain('Atomically stops current playback');
    expect(spec).toContain('currentQueueItemId set to null');
    expect(spec).toContain("- $ref: '#/components/parameters/IdempotencyKey'");
  });

  it('documents privacy-preserving queue provenance as a required field', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);

    for (const value of ['participant', 'current_api_key', 'another_api_key']) {
      expect(html).toContain(`<code>${value}</code>`);
      expect(spec).toContain(value);
    }
    expect(html).toContain('<code>addedBy</code> is always present');
    expect(html).not.toMatch(/addedBy<\/code>[^.]*optional/i);
    expect(html).toMatch(/Raw API key IDs\s+are/);
    expect(spec).toContain('QueueItemAddedBy:');
    expect(spec).toContain("addedBy: { $ref: '#/components/schemas/QueueItemAddedBy' }");
    expect(spec).toContain('required: [queueItemId, kind, name, addedBy]');
    expect(spec).toContain('required: [queueItemId, kind, name, byteLength, addedBy]');
    expect(spec).not.toContain('consumers must treat an omitted value as participant');
  });

  it('publishes the complete runtime error and asynchronous command result catalogs', async () => {
    const [html, spec, worker] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
      readFile(WORKER_PATH, 'utf8'),
    ]);

    const errorMessages = extractDeclarationBlock(
      worker,
      'const ERROR_MESSAGES = Object.freeze({',
      '\n});',
    );
    const runtimeErrorCodes = [...errorMessages.matchAll(/^\s{2}([A-Z][A-Z0-9_]+):/gm)]
      .map((match) => match[1])
      .sort();
    expect(runtimeErrorCodes).toEqual(PUBLIC_ERROR_CONTRACT.map(([code]) => code).sort());

    for (const [code, status, retryable] of PUBLIC_ERROR_CONTRACT) {
      expect(html).toContain(`data-api-error-code="${code}"`);
      expect(html).toContain(
        `<dt><code>${code}</code> &middot; ${status} &middot; retryable: ${retryable}</dt>`,
      );
      expect(spec).toContain(`        - ${code}`);
      expect(spec).toContain(`        ${code}: { httpStatus: ${status}, retryable: ${retryable} }`);
    }

    const resultCodesBlock = extractDeclarationBlock(
      await readFile(RULES_PATH, 'utf8'),
      'const COMMAND_RESULT_CODES: ReadonlySet<unknown> = new Set([',
      '\n]);',
    );
    const runtimeResultCodes = [...resultCodesBlock.matchAll(/'([a-z_]+)'/g)].map(
      (match) => match[1],
    );
    const documentedResultCodes = [...html.matchAll(/data-command-result-code="([a-z_]+)"/g)].map(
      (match) => match[1],
    );
    expect(documentedResultCodes).toEqual(runtimeResultCodes);
    for (const code of runtimeResultCodes) expect(spec).toContain(`        - ${code}`);

    expect(html).toContain('Other immediate non-2xx responses use the uppercase codes below');
    expect(html).toContain('inspect its lowercase <code>resultCode</code>');
    expect(spec).toContain("code: { $ref: '#/components/schemas/ApiErrorCode' }");
    expect(spec).toContain("resultCode: { $ref: '#/components/schemas/CommandResultCode' }");
  });

  it('marks every code that current rooms do not send as reserved', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    const markedInSpec = [...spec.matchAll(/^ +x-legacy-values:\s*\[([^\]]+)\]$/gm)]
      .flatMap((match) => (match[1] ?? '').match(/\w+/g) ?? [])
      .sort();
    const reservedOnPage = [
      ...html.matchAll(
        /data-(?:api-error|command-result)-code="(\w+)">\s*<dt>.*<\/dt>\s*<dd>Reserved value/g,
      ),
    ]
      .map((match) => match[1])
      .sort();

    expect(reservedOnPage).toEqual([
      'COORDINATOR_INCOMPATIBLE',
      'NO_MEDIA',
      'ROOM_SLEEPING',
      'coordinator_changed',
      'coordinator_incompatible',
      'coordinator_unavailable',
      'stale_queue',
    ]);
    expect(markedInSpec).toEqual(reservedOnPage);
  });

  it('documents the replay receipt window the PRO room Worker keeps for each request kind', async () => {
    const [html, spec, proRoomWorker] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
      readFile(PRO_ROOM_WORKER_PATH, 'utf8'),
    ]);
    const valueOf = (name: string): number => {
      const expression = new RegExp(`^const ${name} = ([\\d_ *]+);$`, 'm').exec(proRoomWorker)?.[1];
      expect(expression, name).toBeDefined();
      return (expression ?? '')
        .split('*')
        .map((factor) => Number(factor.trim().replaceAll('_', '')))
        .reduce((product, factor) => product * factor, 1);
    };
    // Developer mutations keep a 24-hour receipt in their shared ledger,
    // except an upload reservation, whose receipt ends when its signed PUT URL
    // expires. Commands keep their own receipt for the command retention
    // window, counted from acceptance.
    const mutationHours = valueOf('IDEMPOTENCY_TTL_MS') / (60 * 60 * 1000);
    const commandMinutes = valueOf('DEVELOPER_COMMAND_RETENTION_MS') / (60 * 1000);
    const uploadDefaultMinutes = valueOf('PRESIGN_TTL_SECONDS') / 60;
    expect(mutationHours).toBe(24);
    expect(commandMinutes).toBe(10);
    expect(uploadDefaultMinutes).toBe(10);

    const reserveHandler = extractDeclarationBlock(
      proRoomWorker,
      'async handleInternalDeveloperMediaUploadCreate(',
      'async handleInternalDeveloperMediaUploadComplete(',
    );
    const signedUrlLimits = [
      ...reserveHandler.matchAll(
        /configuredNumber\(this\.env\.PRESIGN_TTL_SECONDS, PRESIGN_TTL_SECONDS, (\d+), (\d+)\)/gu,
      ),
    ];
    expect(signedUrlLimits).toHaveLength(1);
    const uploadMaxMinutes = Number(signedUrlLimits[0]?.[2]) / 60;
    expect(uploadMaxMinutes).toBe(60);
    expect(reserveHandler).toContain('const uploadExpiresAtMs = nowMs + presignTtl * 1000;');
    expect(reserveHandler).toMatch(
      /this\.storeIdempotency\([^)]*\b201,\s*uploadExpiresAtMs,?\s*\)/u,
    );

    const mutationKey = extractDeclarationBlock(
      spec,
      '    IdempotencyKey:\n',
      '    CommandIdempotencyKey:\n',
    );
    const commandKey = extractDeclarationBlock(
      spec,
      '    CommandIdempotencyKey:\n',
      '    UploadIdempotencyKey:\n',
    );
    const uploadKey = extractDeclarationBlock(
      spec,
      '    UploadIdempotencyKey:\n',
      '    CommandId:\n',
    );
    expect(mutationKey).toContain(`${mutationHours}-hour replay receipt`);
    const capacity = valueOf('DEVELOPER_MUTATION_IDEMPOTENCY_MAX_ITEMS');
    for (const source of [mutationKey, uploadKey, html]) {
      expect(source).toContain(`${capacity} slots`);
      expect(source).toContain('AI BOT');
    }
    expect(mutationKey).toContain('ROOM_STATE_CAPACITY_EXCEEDED');
    expect(commandKey).toContain('name: Idempotency-Key');
    expect(commandKey).toContain(`${commandMinutes}-minute replay receipt`);
    expect(commandKey).toContain('COMMAND_CAPACITY_EXCEEDED');
    expect(commandKey).toContain('neither the key nor the commandId is');
    expect(commandKey).not.toMatch(/\bhour\b/u);
    expect(commandKey).not.toMatch(/poll[^.]*instead of resending/u);
    expect(uploadKey).toContain('name: Idempotency-Key');
    expect(uploadKey).toContain('until the signed PUT URL expires at the reservation');
    expect(uploadKey).toContain(`${uploadDefaultMinutes} minutes after the`);
    expect(uploadKey).toContain(`never more than ${uploadMaxMinutes} minutes`);
    expect(uploadKey).toContain('ROOM_STATE_CAPACITY_EXCEEDED');
    expect(uploadKey).not.toMatch(/\bhour\b/u);

    const createCommand = extractDeclarationBlock(spec, 'operationId: play\n', 'requestBody:');
    const createUpload = extractDeclarationBlock(
      spec,
      'operationId: createMediaUpload\n',
      'requestBody:',
    );
    expect(createCommand).toContain("- $ref: '#/components/parameters/CommandIdempotencyKey'");
    expect(createUpload).toContain("- $ref: '#/components/parameters/UploadIdempotencyKey'");
    expect(spec.match(/#\/components\/parameters\/CommandIdempotencyKey'/g)).toHaveLength(7);
    expect(spec.match(/#\/components\/parameters\/UploadIdempotencyKey'/g)).toHaveLength(1);
    expect(spec.match(/#\/components\/parameters\/IdempotencyKey'/g)?.length).toBeGreaterThan(0);

    // The guide states the same windows and never promises that a key is
    // remembered without limit.
    const playbackSection = extractDeclarationBlock(
      html,
      '<details class="policy-accordion" id="control-playback">',
      '</details>',
    );
    const uploadSection = extractDeclarationBlock(
      html,
      '<details class="policy-accordion" id="upload-audio">',
      '</details>',
    );
    const commandCapacity = extractDeclarationBlock(
      html,
      '<div data-api-error-code="COMMAND_CAPACITY_EXCEEDED">',
      '</div>',
    );
    expect(html).not.toMatch(/never\s+repeats/u);
    expect(playbackSection).toMatch(
      new RegExp(
        `key is remembered for ${commandMinutes} minutes from when the command was\\s+accepted`,
        'u',
      ),
    );
    expect(playbackSection).toMatch(
      /neither the key nor the command is guaranteed to be remembered/u,
    );
    expect(playbackSection).toMatch(
      /upload reservation's key is remembered only until its signed/u,
    );
    expect(playbackSection).toMatch(new RegExp(`for\\s+${mutationHours} hours`, 'u'));
    expect(uploadSection).toMatch(/remembered only until its signed upload URL expires at/u);
    expect(uploadSection).toContain(
      `${uploadDefaultMinutes} minutes after the reservation by default`,
    );
    expect(uploadSection).toContain(`never more than ${uploadMaxMinutes} minutes`);
    expect(uploadSection).toContain(`remembered for ${mutationHours} hours`);
    for (const source of [uploadKey, uploadSection]) {
      expect(source.replace(/<\/?code>/g, '').replace(/\s+/g, ' ')).toContain(
        'After UPLOAD_MISMATCH the reservation is gone, and the same key creates a new one.',
      );
    }
    expect(commandCapacity).toContain(`${commandMinutes}-minute command replay window is full`);
    for (const source of [commandKey, commandCapacity]) {
      expect(source.replace(/\s+/g, ' ')).toContain(
        'Part of the window is kept for keys with few recent commands and for AI BOT',
      );
    }
    // The deadline in a receipt is not the end of that window.
    const deadlineSeconds = valueOf('DEVELOPER_COMMAND_TTL_MS') / 1000;
    const receipt = extractDeclarationBlock(
      spec,
      '    CommandStatus:\n',
      '    CommandResultCode:\n',
    );
    expect(playbackSection).toContain(`${deadlineSeconds} seconds after it was accepted`);
    expect(receipt).toContain(`${deadlineSeconds} seconds after it was accepted`);
    expect(receipt).toContain(`can be read for ${commandMinutes} minutes`);
    expect(commandCapacity).toContain(`for up to ${commandMinutes} minutes`);
  });

  it('names every audio type that the Workers accept for an upload', async () => {
    const [html, spec, rules] = await Promise.all(
      [DOC_PATH, OPENAPI_PATH, RULES_PATH].map((path) => readFile(path, 'utf8')),
    );
    const onPage = extractDeclarationBlock(html ?? '', 'id="upload-audio">', '<dl>');
    const inSpec = extractDeclarationBlock(
      spec ?? '',
      '    MediaUploadCreate:\n',
      '    MediaUploadReservation:\n',
    );
    const extensions = (text: string) =>
      [...text.matchAll(/[ >]\.([a-z0-9]+)\b/g)].map((match) => match[1]);

    const accepted = [
      ...extractDeclarationBlock(rules ?? '', 'const AUDIO_EXTENSIONS = new Set([', ']);').matchAll(
        /'([a-z0-9]+)'/g,
      ),
    ].map((match) => match[1]);
    expect(accepted).not.toHaveLength(0);
    expect(extensions(onPage)).toEqual(accepted);
    expect(extensions(inSpec)).toEqual(accepted);
    for (const source of [onPage, inSpec]) {
      for (const text of [
        'audio/',
        'application/ogg',
        'application/octet-stream',
        ';codecs=opus',
        'audio/webm',
        'cannot consist of spaces only',
      ]) {
        expect(source).toContain(text);
      }
    }
  });

  it('says which playlist adding, uploading and clearing act on', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    for (const [command, onPage, inSpec] of [
      ['queue.add', 'the end of the active playlist', 'the end of the active playlist'],
      ['queue.addBatch', 'the end of the active playlist', 'to the active playlist'],
      ['queue.clear', 'from the active playlist', 'from the active playlist'],
      ['queue.clearOwned', 'from the active playlist', 'from the active playlist'],
      [
        'media.completeUpload',
        'to the playlist that was active when you reserved it',
        'to the playlist that was active when the upload was reserved',
      ],
    ] as const) {
      const route = `/rooms/{roomCode}/commands/${command}`;
      const entry = extractDeclarationBlock(
        html,
        `<span class="api-path">${route}</span>`,
        '</dd>',
      );
      const operation = extractDeclarationBlock(spec, `  ${route}:\n`, 'parameters:');
      expect(entry.replace(/\s+/g, ' '), command).toContain(onPage);
      expect(operation.replace(/\s+/g, ' '), command).toContain(inSpec);
    }
    // The room answers a queue change sent again from the playlist it changed.
    for (const source of [html, spec]) {
      expect(source.replace(/\s+/g, ' ')).toContain(
        'playlist that the request changed, even if another playlist is active by then',
      );
    }
    expect(html).toContain('Its items in the other playlists stay.');
    expect(spec).toContain('Its items in the other playlists stay;');
  });

  it('says that only an active room answers and which states are reserved', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    const room = extractDeclarationBlock(spec, '    Room:\n', '    Playback:\n');
    expect(room).toContain('unactivated and suspended are reserved values');
    expect(room.match(/404 NOT_FOUND instead/g)).toHaveLength(2);
    expect(spec).toContain('dispatched is a reserved value');
    const entry = extractDeclarationBlock(
      html,
      '<span class="api-path">/rooms/{roomCode}</span>',
      '</dd>',
    );
    expect(entry).toContain('suspended or not activated yet');
    expect(entry).toContain('<code>404 NOT_FOUND</code>');
  });

  it('documents authority-fence conflicts on every authenticated read', async () => {
    const spec = await readFile(OPENAPI_PATH, 'utf8');
    const authenticatedReads = [
      ...spec.matchAll(/^ {4}get:\n([\s\S]*?)(?=^ {2}\/|^ {4}(?:put|post|delete):|^components:)/gm),
    ]
      .map((match) => match[1] ?? '')
      .filter((operation) => !operation.includes('operationId: getHealth'));
    expect(authenticatedReads).toHaveLength(Object.keys(reads).length);
    for (const operation of authenticatedReads) {
      expect(operation).toContain("'409': { $ref: '#/components/responses/Conflict' }");
    }
  });

  it('sends a key from before a change of authority to the address that issues keys', async () => {
    const [html, spec] = await Promise.all([
      readFile(DOC_PATH, 'utf8'),
      readFile(OPENAPI_PATH, 'utf8'),
    ]);
    const entry = extractDeclarationBlock(
      html,
      '<div data-api-error-code="DEVELOPER_API_AUTHORITY_STALE">',
      '</div>',
    );
    const explanation = extractDeclarationBlock(
      spec,
      'DEVELOPER_API_AUTHORITY_STALE means',
      'IDEMPOTENCY_KEY_REQUIRED means',
    );
    expect(entry).toContain('Request a new key from <a href="mailto:contact@musixquare.com">');
    expect(explanation.replace(/\s+/g, ' ')).toContain(
      'request a new key from contact@musixquare.com.',
    );
    for (const text of [entry, explanation]) expect(text).not.toMatch(/\boperator\b/i);
  });

  it('links to the Developer API page from each shared document footer', async () => {
    const files = [
      '.workshop/privacy/privacy.html',
      '.workshop/terms/terms.html',
      '.workshop/faq/faq.html',
    ];

    for (const file of files) {
      const html = await readFile(file, 'utf8');
      expect(html).toContain('<a href="/developers">Developers</a>');
    }
  });
});
