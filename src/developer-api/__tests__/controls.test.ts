import { afterEach, describe, expect, it, vi } from 'vitest';
import { runLine } from '../../../scripts/mx.mts';
import { createMcpHandler } from '../../../scripts/mx/mcp.mts';
import { controlTools } from '../../../scripts/mx/tools.mts';
import { createProClient } from '../../../scripts/mx/pro.mts';
import { browserControls } from '../../control/browser.ts';
import { failure, singleVideoId } from '../../control/protocol.ts';
import type { Invoke } from '../../control/client.ts';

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

afterEach(() => {
  vi.unstubAllGlobals();
  success.mockClear();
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
      effects: { reverb: { mixPercent: 22 }, equalizer: { bandsDb: [0, 3, 0, 1, -1] } },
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
      result: { isError: true, structuredContent: { ok: false, error: { code: 'FORBIDDEN' } } },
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
