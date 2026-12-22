import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { readLines, runLine, serveLines } from '../../../scripts/mx.mts';
import { openBrowserSession } from '../../../scripts/mx/browser.mts';
import { createMcpHandler } from '../../../scripts/mx/mcp.mts';
import { controlTools } from '../../../scripts/mx/tools.mts';
import { createProClient } from '../../../scripts/mx/pro.mts';
import { browserControls } from '../../control/browser.ts';
import { failure, singleVideoId } from '../../control/protocol.ts';
import type { Invoke } from '../../control/client.ts';

// The session test stops at launch, so no browser starts in a unit run.
const launch = vi.hoisted(() => vi.fn());
vi.mock('@playwright/test', () => ({ chromium: { launch } }));

const apiKey = 'mxqr_live_' + 'a'.repeat(16) + '.' + 'b'.repeat(43);
const credentials = { apiKey, roomCode: '012345' };
const video = 'dEmO12aBc34';
const clientInfo = { name: 'test-client', version: '1.0.0' };
const versionKey = 'io.modelcontextprotocol/protocolVersion';
const metadata = {
  [versionKey]: '2026-07-28',
  'io.modelcontextprotocol/clientInfo': clientInfo,
  'io.modelcontextprotocol/clientCapabilities': {},
};
const request = (method: string, params: Record<string, unknown> = {}) => ({
  jsonrpc: '2.0',
  id: 1,
  method,
  params,
});
const call = (name: string, args: Record<string, unknown> = {}) =>
  request('tools/call', { name, arguments: args, _meta: metadata });
const success = vi.fn<Invoke>(async (command, params = {}) => ({
  ok: true,
  command,
  data: params,
}));

const parts = async function* (...chunks: (string | Uint8Array)[]) {
  yield* chunks;
};
const separators = '\u2028queue remove item_1\u2028playback pause\u2029exit\u2028';

afterEach(() => {
  vi.unstubAllGlobals();
  success.mockClear();
  launch.mockReset();
});

describe('shared command language', () => {
  it('parses descriptions of a single video without following links', () => {
    for (const value of [
      video,
      'https://youtu.be/' + video,
      'https://www.youtube.com/watch?v=' + video + '&list=example',
      'https://m.youtube.com/shorts/' + video,
      'https://music.youtube.com/watch?v=' + video,
    ]) {
      expect(singleVideoId(value)).toBe(video);
    }
    for (const value of [
      42,
      null,
      {},
      'https://example.org/' + video,
      'https://youtube.com.evil.invalid/watch?v=' + video,
      'http://youtu.be/' + video,
      'https://auth@youtu.be/' + video,
      'https://youtube.com/playlist?list=PL123',
      'https://youtu.be/' + video + '?x=' + 'a'.repeat(2048),
    ])
      expect(singleVideoId(value)).toBeNull();
  });

  it('calls the same named operation from a browser, terminal and structured stdin', async () => {
    const mx = browserControls(success);
    for (const response of [
      await mx.playback.seek(9.5),
      await runLine('playback seek 9.5', 'pro', success),
      await runLine('playback.seek {"positionSeconds":9.5}', 'browser', success),
      await runLine(
        '{"command":"playback.seek","params":{"positionSeconds":9.5}}',
        'browser',
        success,
      ),
    ])
      expect(response).toEqual({
        ok: true,
        command: 'playback.seek',
        data: { positionSeconds: 9.5 },
      });
    await runLine('room join 012345', 'browser', success);
    expect(success).toHaveBeenLastCalledWith('room.join', { code: '012345' });
    await runLine('status', 'browser', success);
    expect(success).toHaveBeenLastCalledWith('getState', {});
    await runLine('status', 'pro', success);
    expect(success).toHaveBeenLastCalledWith('room.get', {});
    await runLine('queue add {"name":"A  B","videoId":"dEmO12aBc34"}', 'pro', success);
    expect(success).toHaveBeenLastCalledWith('queue.add', { name: 'A  B', videoId: video });
  });

  it('rejects ambiguous argument lists and invalid data before dispatch', async () => {
    for (const line of [
      'playback seek NaN',
      'audio volume three',
      'queue clear yes please',
      '{',
      '{"params":[]}',
      'room create extra',
    ]) {
      await expect(runLine(line, 'browser', success)).resolves.toMatchObject({
        ok: false,
        error: { code: 'INVALID_REQUEST' },
      });
    }
    expect(success).not.toHaveBeenCalled();
  });
});

describe('terminal and MCP standard input', () => {
  const lines = async (input: AsyncIterable<string | Uint8Array>) => {
    const read: string[] = [];
    for await (const line of readLines(input)) read.push(line);
    return read;
  };
  // The started process answers every request itself, so no write leaves the machine.
  const echoRequest =
    'data:text/javascript,' +
    encodeURIComponent(
      'globalThis.fetch = async (address, init) => Response.json(' +
        "{ ok: true, command: 'queue.add', data: { address: String(address), " +
        "idempotencyKey: init.headers.get('Idempotency-Key'), body: init.body } }, " +
        "{ headers: { 'Musixquare-Version': '2' } });",
    );
  const toolProcess = async (launch: string[], input: string) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        echoRequest,
        fileURLToPath(new URL('../../../scripts/mx.mts', import.meta.url)),
        ...launch,
      ],
      { env: { ...process.env, MXQR_ROOM: credentials.roomCode, MXQR_API_KEY: apiKey } },
    );
    onTestFinished(() => void child.kill());
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text));
    const closed = new Promise<number | null>((done) => child.on('close', done));
    child.stdin.end(input);
    const code = await closed;
    // Every line the process wrote is one reply: an empty line fails to parse here.
    const replies = output
      .split('\n')
      .slice(0, -1)
      .map((line): unknown => JSON.parse(line));
    return { code, errors: errors.trim(), output, replies };
  };
  const mcpProcess = async (options: string[], input: string): Promise<unknown[]> => {
    const run = await toolProcess(['mcp', ...options], input);
    // A failed start leaves its reason in the report.
    expect(run.code, run.errors).toBe(0);
    return run.replies;
  };

  it('ends a line at a line feed and nowhere else', async () => {
    const title = new TextEncoder().encode('제목 하나\n');
    await expect(lines(parts('a\r\nb\u2028c\u2029d\n', 'tail'))).resolves.toEqual([
      'a',
      'b\u2028c\u2029d',
      'tail',
    ]);
    await expect(lines(parts(title.subarray(0, 2), title.subarray(2)))).resolves.toEqual([
      '제목 하나',
    ]);
    await expect(lines(parts('x\ry\r\r\n\n', '\n', 'la', 'st\r'))).resolves.toEqual([
      'x\ry\r',
      '',
      '',
      'last',
    ]);
    const long = 'x'.repeat(1000);
    await expect(
      lines(parts(...Array.from({ length: 300 }, () => long), '\nend')),
    ).resolves.toEqual([long.repeat(300), 'end']);
    await expect(lines(parts(''))).resolves.toEqual([]);
  });

  it('runs one command for a line that carries Unicode line separators', async () => {
    const url = 'https://youtu.be/' + video + separators;
    const written: unknown[] = [];
    await serveLines(
      parts(
        JSON.stringify({ command: 'queue.add', params: { url } }) + '\n',
        '\n \r\n',
        'queue add ' + url + '\n',
        'playback pause\u2028queue remove item_1\r\n',
        'status',
      ),
      'browser',
      success,
      null,
      (value) => written.push(value),
    );
    expect(success.mock.calls).toEqual([
      ['queue.add', { url }],
      ['getState', {}],
    ]);
    expect(written).toMatchObject([
      { ok: true, command: 'queue.add' },
      { ok: false, error: { code: 'INVALID_REQUEST' } },
      { ok: false, error: { code: 'INVALID_REQUEST' } },
      { ok: true, command: 'getState' },
    ]);
  });

  it('stops at exit and releases the input stream', async () => {
    const pending = ['status\nexit\nplayback', ' play\n'];
    let released = false;
    const input: AsyncIterable<string> = {
      [Symbol.asyncIterator]: () => ({
        next: async () =>
          pending.length
            ? { done: false, value: pending.shift()! }
            : { done: true, value: undefined },
        return: async () => {
          released = true;
          return { done: true, value: undefined };
        },
      }),
    };
    await serveLines(input, 'browser', success, null, () => {});
    expect(success.mock.calls).toEqual([['getState', {}]]);
    expect(released).toBe(true);
    expect(pending).toEqual([' play\n']);
  });

  it('answers each line before it reads more input', async () => {
    const repliesAtEachRead = async (
      chunks: string[],
      handle: ReturnType<typeof createMcpHandler> | null,
    ) => {
      const written: unknown[] = [];
      const counts: number[] = [];
      const input: AsyncIterable<string> = {
        [Symbol.asyncIterator]: () => ({
          next: async () => {
            counts.push(written.length);
            return chunks.length
              ? { done: false, value: chunks.shift()! }
              : { done: true, value: undefined };
          },
        }),
      };
      await serveLines(input, 'browser', success, handle, (value) => written.push(value));
      return counts;
    };
    await expect(
      repliesAtEachRead(['status\n', 'room get\nplayback', ' get\n'], null),
    ).resolves.toEqual([0, 1, 2, 3]);
    // The same holds for JSON-RPC messages: one tool call is answered before the next starts.
    const [first, second, third] = ['getState', 'room.get', 'playback.get'].map((name, index) =>
      JSON.stringify({ ...call(name), id: index + 1 }),
    );
    await expect(
      repliesAtEachRead(
        [first + '\n', second + '\n' + third!.slice(0, 9), third!.slice(9) + '\n'],
        createMcpHandler('browser', success),
      ),
    ).resolves.toEqual([0, 1, 2, 3]);
  });

  it('answers a JSON-RPC message that carries a line separator under its own id', async () => {
    const url = 'https://youtu.be/' + video + separators;
    const written: unknown[] = [];
    await serveLines(
      parts(
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
        JSON.stringify({ ...call('queue.add', { url }), id: 7 }) + '\n{\n',
      ),
      'browser',
      success,
      createMcpHandler('browser', success, ['queue.add']),
      (value) => written.push(value),
    );
    expect(written).toMatchObject([
      { id: 7, result: { isError: false, structuredContent: { data: { url } } } },
      { id: null, error: { code: -32700 } },
    ]);
    expect(success).toHaveBeenCalledExactlyOnceWith('queue.add', { url });
  });

  it('reads the real standard input of the MCP process the same way', async () => {
    // Neither message reaches the room API: ping is answered by the server itself.
    const replies = await mcpProcess(
      [],
      JSON.stringify({ ...request('ping', { note: 'a\u2028b\u2029c' }), id: 7 }) +
        '\n' +
        JSON.stringify({ ...request('ping'), id: 8 }),
    );
    expect(replies).toEqual([
      { jsonrpc: '2.0', id: 7, result: {} },
      { jsonrpc: '2.0', id: 8, result: {} },
    ]);
  });

  it('carries a retry key from an MCP tool call to the request of the started process', async () => {
    const idempotencyKey = 'retry-0123456789';
    const url = video + '\u0085\u2028\u2029';
    const run = await toolProcess(
      ['mcp', '--allow=queue.add'],
      JSON.stringify(call('queue.add', { url, idempotencyKey })) + '\n',
    );
    expect(run).toMatchObject({ code: 0, errors: '' });
    expect(run.replies).toMatchObject([
      {
        result: {
          isError: false,
          structuredContent: {
            ok: true,
            data: {
              address: 'https://api.musixquare.com/rooms/012345/commands/queue.add',
              idempotencyKey,
              body: JSON.stringify({ url }),
            },
          },
        },
      },
    ]);
    // A delivered success carries no key to send again.
    const [reply] = run.replies as { result: { structuredContent: object } }[];
    expect(Object.keys(reply!.result.structuredContent).sort()).toEqual(['command', 'data', 'ok']);
    // Each reply stays on one line for a reader that also ends lines at these characters.
    expect(run.output).not.toMatch(/[\u0085\u2028\u2029]/);
    expect(run.output.indexOf('\n')).toBe(run.output.length - 1);
  });

  it('sends the key of a one-shot command and reports a refused one by its exit code', async () => {
    const idempotencyKey = 'retry-0123456789';
    const address = 'https://api.musixquare.com/rooms/012345/commands/queue.add';
    const body = JSON.stringify({ url: video + '\u2028' });
    const keyOption = '--idempotency-key=' + idempotencyKey;
    const sent = await toolProcess(['queue.add', body, keyOption], '');
    expect(sent).toMatchObject({ code: 0, errors: '' });
    expect(sent.replies).toEqual([
      {
        ok: true,
        command: 'queue.add',
        data: { address, idempotencyKey, body },
        idempotencyKey,
      },
    ]);
    expect(sent.output).not.toMatch(/[\u0085\u2028\u2029]/);

    const generated = await toolProcess(['queue.add', body], '');
    const [own] = generated.replies as {
      idempotencyKey: string;
      data: { idempotencyKey: string };
    }[];
    expect(own?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(own?.data.idempotencyKey).toBe(own?.idempotencyKey);

    await expect(toolProcess(['constructor'], '')).resolves.toMatchObject({
      code: 1,
      replies: [{ ok: false, error: { code: 'UNKNOWN_COMMAND' } }],
    });
    await expect(
      toolProcess(['queue.add', body, keyOption, keyOption + 'x'], ''),
    ).resolves.toMatchObject({ code: 1, errors: 'Supply one idempotency key.', replies: [] });
  });
});

describe('isolated browser session', () => {
  it('starts Chromium inside its sandbox wherever the platform provides one', async () => {
    const actual = Object.getOwnPropertyDescriptor(process, 'platform')!;
    onTestFinished(() => void Object.defineProperty(process, 'platform', actual));
    for (const [platform, chromiumSandbox] of [
      ['win32', true],
      ['darwin', true],
      ['linux', false],
    ] as const) {
      Object.defineProperty(process, 'platform', { ...actual, value: platform });
      launch.mockReset().mockRejectedValueOnce(new Error('Stop before a browser starts.'));
      await expect(openBrowserSession('http://localhost:3000/')).rejects.toThrow('Stop before');
      expect(launch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ headless: true, chromiumSandbox }),
      );
      const [options] = launch.mock.calls[0] as [{ args?: string[] }];
      expect(options.args ?? []).not.toContain('--no-sandbox');
    }
  });
});

describe('minimal MCP stdio protocol', () => {
  it('supports modern discovery, older initialization and read-only defaults', async () => {
    const handler = createMcpHandler('browser', success);
    await expect(handler(request('tools/list'))).resolves.toMatchObject({
      error: { code: -32600 },
    });
    await expect(handler(request('server/discover', { _meta: metadata }))).resolves.toMatchObject({
      result: {
        resultType: 'complete',
        supportedVersions: expect.arrayContaining(['2026-07-28']),
        capabilities: { tools: {} },
      },
    });
    await expect(
      handler(request('tools/list', { _meta: { [versionKey]: 'unsupported' } })),
    ).resolves.toMatchObject({ error: { code: -32022 } });
    await expect(
      handler(
        request('initialize', { protocolVersion: '2025-11-25', clientInfo, capabilities: {} }),
      ),
    ).resolves.toMatchObject({
      result: { protocolVersion: '2025-11-25', serverInfo: { name: 'MUSIXQUARE' } },
    });
    const list = await handler(request('tools/list'));
    expect(list).toMatchObject({ result: { tools: controlTools('browser', []) } });
    expect(JSON.stringify(list)).not.toContain('room.create');
    expect(controlTools('browser', []).every((tool) => tool.annotations.readOnlyHint)).toBe(true);
    await expect(handler(request('tools/call', { name: 'room.get' }))).resolves.toMatchObject({
      result: { isError: false, structuredContent: { command: 'room.get' } },
    });
    await expect(handler(call('room.create'))).resolves.toMatchObject({ error: { code: -32602 } });
    expect(success).toHaveBeenCalledTimes(1);
  });

  it('does not execute notifications, unlisted actions or malformed arguments', async () => {
    const handler = createMcpHandler('browser', success, [
      'audio.volume',
      'playback.playItem',
      'audio.setEffects',
    ]);
    await expect(
      handler({ ...call('audio.volume', { percent: 10 }), id: undefined }),
    ).resolves.toBeUndefined();
    for (const bad of [
      call('constructor'),
      call('invoke'),
      call('queue.addFiles'),
      call('room.create'),
      call('audio.volume', { percent: 101 }),
      call('audio.volume', { percent: 10, privileged: true }),
      call('playback.playItem', { queueItemId: 'id', playlist: 1 }),
      call('audio.setEffects', { effects: {} }),
      call('audio.setEffects', { effects: { reverb: {} } }),
      call('audio.setEffects', { effects: { reverb: { decaySeconds: 500 } } }),
      call('audio.setEffects', {
        effects: { virtualBass: { strengthPercent: 100 }, equalizer: { bandsDb: [0, 1, 2] } },
      }),
    ]) {
      await expect(handler(bad)).resolves.toMatchObject({ error: { code: -32602 } });
    }
    expect(success).not.toHaveBeenCalled();
    const args = {
      effects: {
        reverb: { mixPercent: 0 },
        equalizer: { bandsDb: [0, 3, 0, 1, -1] },
        virtualTreble: { enabled: false },
      },
    };
    await expect(handler(call('audio.setEffects', args))).resolves.toMatchObject({
      result: { resultType: 'complete', isError: false, structuredContent: { data: args } },
    });
    expect(success).toHaveBeenCalledOnce();
    for (const name of [
      'media.beginUpload',
      'queue.clearOwned',
      'queue.clear',
      'invoke',
      'eval',
      'room.create',
    ]) {
      expect(() => createMcpHandler('pro', success, [name])).toThrow('Unsupported tool');
    }
  });

  it('offers a retry key on PRO writes alone and keeps it out of the command arguments', async () => {
    const idempotencyKey = 'retry-0123456789';
    const allowed = ['queue.add', 'playback.next'];
    const proWrites = [
      'playback.play',
      'playback.pause',
      'playback.next',
      'playback.seek',
      'playback.playItem',
      'audio.setEffects',
      'queue.add',
      'queue.setMode',
      'playlists.select',
    ];
    const offered = controlTools('pro', proWrites);
    expect(offered.filter((tool) => !tool.annotations.readOnlyHint)).toHaveLength(proWrites.length);
    for (const tool of offered) {
      expect(Object.hasOwn(tool.inputSchema.properties, 'idempotencyKey')).toBe(
        !tool.annotations.readOnlyHint,
      );
      expect(tool.inputSchema.required).not.toContain('idempotencyKey');
    }
    expect(JSON.stringify(controlTools('browser', allowed))).not.toContain('idempotencyKey');

    const handler = createMcpHandler('pro', success, allowed);
    await expect(handler(call('queue.add', { url: video, idempotencyKey }))).resolves.toMatchObject(
      {
        result: { isError: false, structuredContent: { data: { url: video } } },
      },
    );
    expect(success).toHaveBeenLastCalledWith('queue.add', { url: video }, { idempotencyKey });
    await handler(call('playback.next'));
    expect(success).toHaveBeenLastCalledWith('playback.next', {});
    for (const bad of [
      call('queue.add', { url: video, idempotencyKey: 'short' }),
      call('queue.add', { url: video, idempotencyKey: 7 }),
      call('queue.add', { url: video, idempotencyKey: '-' + idempotencyKey }),
      call('queue.get', { idempotencyKey }),
    ]) {
      await expect(handler(bad)).resolves.toMatchObject({ error: { code: -32602 } });
    }
    await expect(
      createMcpHandler(
        'browser',
        success,
        allowed,
      )(call('queue.add', { url: video, idempotencyKey })),
    ).resolves.toMatchObject({ error: { code: -32602 } });
    expect(success).toHaveBeenCalledTimes(2);
  });

  it('intersects key grants with operator consent and propagates a denied command as a tool error', async () => {
    const handler = createMcpHandler(
      'pro',
      async (command) =>
        command === 'getCapabilities'
          ? {
              ok: true,
              command,
              data: {
                apiVersion: 2,
                commands: [
                  'room.get',
                  'queue.clear',
                  'playback.play',
                  'playback.pause',
                  'media.beginUpload',
                ],
              },
            }
          : failure('FORBIDDEN', 'Missing scope.'),
      ['playback.play'],
    );
    const reply = await handler(call('getCapabilities'));
    expect(reply).toMatchObject({
      result: { structuredContent: { data: { commands: ['room.get', 'playback.play'] } } },
    });
    expect(JSON.stringify(reply)).not.toContain('queue.clear');
    await expect(handler(call('playback.play'))).resolves.toMatchObject({
      result: { isError: true, structuredContent: failure('FORBIDDEN', 'Missing scope.') },
    });
  });
});

describe('PRO client safety and recovery', () => {
  it('refuses invalid credentials, traversal, non-JSON data and empty retry keys before fetching', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(() => createProClient({ ...credentials, roomCode: '123456' })).toThrow('MXQR_ROOM');
    expect(() => createProClient({ ...credentials, apiKey: 'invalid' })).toThrow('MXQR_API_KEY');
    const mx = createProClient(credentials);
    for (const result of [
      await mx.commands.get('../room'),
      await mx.playlists.getQueue(0),
      await mx.invoke('constructor'),
      await mx.invoke('queue.add', { videoId: BigInt(4) }),
      await mx.invoke('playback.next', {}, { idempotencyKey: '' }),
    ])
      expect(result.ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('retains the key after an uncertain write and never automatically retries or follows redirects', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('Do not log ' + apiKey));
    vi.stubGlobal('fetch', fetch);
    const mx = createProClient(credentials);
    const result = await mx.playback.next();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      'https://api.musixquare.com/rooms/012345/commands/playback.next',
      expect.objectContaining({ method: 'POST', body: '{}', redirect: 'error' }),
    );
    expect(result).toMatchObject({
      ok: false,
      idempotencyKey: expect.any(String),
      error: { code: 'TRANSPORT_ERROR', retryable: false },
    });
    expect(JSON.stringify(result)).not.toContain(apiKey);
    expect(fetch.mock.calls[0]?.[1].headers.get('Musixquare-Version')).toBe('2');
    expect(fetch.mock.calls[0]?.[1].headers.get('Idempotency-Key')).toBe(result.idempotencyKey);
  });

  it('resends an interrupted MCP write under the key from its result', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('The reply was lost.'))
      .mockRejectedValueOnce(new Error('The reply was lost again.'))
      .mockResolvedValueOnce(
        Response.json(
          { ok: true, command: 'queue.add', data: { added: 1 } },
          { headers: { 'Musixquare-Version': '2' } },
        ),
      );
    vi.stubGlobal('fetch', fetch);
    const handler = createMcpHandler('pro', createProClient(credentials).invoke, ['queue.add']);
    const lost = await handler(call('queue.add', { url: video }));
    // The key an agent reads from the failed result is the one the request carried.
    const idempotencyKey: string = fetch.mock.calls[0]?.[1].headers.get('Idempotency-Key');
    expect(lost).toMatchObject({
      result: {
        isError: true,
        structuredContent: { error: { code: 'TRANSPORT_ERROR' }, idempotencyKey },
      },
    });
    // A resend that fails too carries the same key for the next one.
    await expect(handler(call('queue.add', { url: video, idempotencyKey }))).resolves.toEqual(lost);
    const resent = await handler(call('queue.add', { url: video, idempotencyKey }));
    expect(resent).toMatchObject({
      result: {
        isError: false,
        structuredContent: { ok: true, command: 'queue.add', data: { added: 1 } },
      },
    });
    // A delivered success carries no key to send again.
    expect(JSON.stringify(resent)).not.toContain(idempotencyKey);
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [, init] of fetch.mock.calls) {
      expect(init.headers.get('Idempotency-Key')).toBe(idempotencyKey);
      expect(init.body).toBe(JSON.stringify({ url: video }));
    }
  });

  it('sends the arguments of an MCP call in one order whatever order the model used', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('The reply was lost.'))
      .mockResolvedValueOnce(
        Response.json(
          { ok: true, command: 'audio.setEffects', data: {} },
          { headers: { 'Musixquare-Version': '2' } },
        ),
      );
    vi.stubGlobal('fetch', fetch);
    const handler = createMcpHandler('pro', createProClient(credentials).invoke, [
      'audio.setEffects',
    ]);
    const bandsDb = [3, 0, 1, 0, -1];
    await handler(
      call('audio.setEffects', {
        effects: { reverb: { mixPercent: 22, decaySeconds: 2 }, equalizer: { bandsDb } },
      }),
    );
    const idempotencyKey: string = fetch.mock.calls[0]?.[1].headers.get('Idempotency-Key');
    await handler(
      call('audio.setEffects', {
        idempotencyKey,
        effects: { equalizer: { bandsDb }, reverb: { decaySeconds: 2, mixPercent: 22 } },
      }),
    );
    expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual(
      Array(2).fill(
        '{"effects":{"equalizer":{"bandsDb":[3,0,1,0,-1]},"reverb":{"decaySeconds":2,"mixPercent":22}}}',
      ),
    );
    expect(fetch.mock.calls[1]?.[1].headers.get('Idempotency-Key')).toBe(idempotencyKey);
  });

  it.each([
    ['queue.get', '2'],
    ['room.get', '3'],
    ['room.get', null],
  ] as const)(
    'rejects a successful room response for command %s and version %s',
    async (command, version) => {
      const headers = new Headers();
      if (version) headers.set('Musixquare-Version', version);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(Response.json({ ok: true, command, data: {} }, { headers })),
      );
      await expect(createProClient(credentials).room.get()).resolves.toMatchObject({
        ok: false,
        error: { code: 'INVALID_RESPONSE' },
      });
    },
  );
});
