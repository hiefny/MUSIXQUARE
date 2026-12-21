import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import type { Invoke, Parameters } from '../src/control/client.ts';
import { CONTROL_API_VERSION, failure } from '../src/control/protocol.ts';
import { createMcpHandler } from './mx/mcp.mts';
import { createProClient } from './mx/pro.mts';

const help = `MUSIXQUARE control · V${CONTROL_API_VERSION}

  node scripts/mx.mts browser [--url=http://127.0.0.1:3000/]
      Keep an isolated browser open. Enter one command per line, exit with Ctrl+D or exit.
      room create   | room join 123456 | queue add https://youtu.be/dEmO12aBc34
      playback play | playback seek 30 | audio volume 40 | settings theme dark

  node scripts/mx.mts getCapabilities
  node scripts/mx.mts playback get
  node scripts/mx.mts queue.add '{"videoId":"dEmO12aBc34","name":"Sample"}'
      PRO uses MXQR_ROOM and MXQR_API_KEY from the environment. Never pass a key as an argument.
      For a retry use --idempotency-key=... with the original arguments and key.

  node scripts/mx.mts mcp [--browser] [--allow=room.create,playback.play]
      MCP stdio starts read-only. Only explicitly listed actions are enabled.
`;

function record(value: unknown): value is Parameters {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCommand(
  line: string,
  target: 'browser' | 'pro',
): { command: string; params: Parameters } {
  if (line.startsWith('{')) {
    const parsed: unknown = JSON.parse(line);
    if (
      record(parsed) &&
      typeof parsed.command === 'string' &&
      (parsed.params === undefined || record(parsed.params))
    ) {
      return { command: parsed.command, params: parsed.params ?? {} };
    }
    throw new Error('Expected command and params.');
  }
  const [word = '', second = '', ...tail] = line.split(/\s+/);
  const grouped = [
    'audio',
    'queue',
    'settings',
    'playback',
    'media',
    'room',
    'playlists',
    'commands',
  ].includes(word);
  const command =
    word === 'status'
      ? target === 'browser'
        ? 'getState'
        : 'room.get'
      : grouped
        ? word + '.' + second
        : word;
  const raw = grouped ? tail.join(' ') : [second, ...tail].join(' ').trim();
  if (!raw) return { command, params: {} };
  if (raw.startsWith('{')) {
    const body: unknown = JSON.parse(line.slice(line.indexOf('{')));
    if (!record(body)) throw new Error('Expected a JSON object.');
    return { command, params: body };
  }
  const short = new Map([
    ['room.join', 'code'],
    ['queue.add', 'url'],
    ['playback.seek', 'positionSeconds'],
    ['playback.playItem', 'queueItemId'],
    ['queue.remove', 'queueItemId'],
    ['commands.get', 'commandId'],
    ['playlists.select', 'playlist'],
    ['playlists.getQueue', 'playlist'],
    ['audio.volume', 'percent'],
    ['audio.channel', 'channel'],
    ['audio.eq', 'preset'],
    ['settings.theme', 'mode'],
  ]);
  const key = short.get(command);
  if (!key || /\s/.test(raw)) throw new Error('Supply named arguments as a JSON object.');
  const value = ['positionSeconds', 'playlist', 'percent'].includes(key) ? Number(raw) : raw;
  if (typeof value === 'number' && !Number.isFinite(value))
    throw new Error('Expected a finite number.');
  return { command, params: { [key]: value } };
}

export async function runLine(line: string, target: 'browser' | 'pro', invoke: Invoke) {
  try {
    const { command, params } = parseCommand(line.trim(), target);
    return await invoke(command, params);
  } catch {
    return failure('INVALID_REQUEST', 'Expected a command followed by named JSON arguments.');
  }
}

async function main(argv: string[]) {
  if (!argv.length || ['-h', '--help', 'help'].includes(argv[0] ?? '')) {
    console.log(help);
    return;
  }
  const mcp = argv[0] === 'mcp';
  const target = argv[0] === 'browser' || (mcp && argv.includes('--browser')) ? 'browser' : 'pro';
  const option = (name: string) =>
    argv.find((arg) => arg.startsWith(name + '='))?.slice(name.length + 1);
  const address = option('--url');
  if (address !== undefined && target !== 'browser')
    throw new Error('Only the isolated browser accepts --url.');
  const key = option('--idempotency-key');
  if (argv.filter((arg) => arg.startsWith('--idempotency-key=')).length > 1)
    throw new Error('Supply one idempotency key.');
  const allow = option('--allow')?.split(',') ?? [];
  if (mcp || target === 'browser') {
    for (const arg of argv.slice(1)) {
      if (mcp && (arg === '--browser' || arg.startsWith('--allow='))) continue;
      if (target === 'browser' && arg.startsWith('--url=')) continue;
      throw new Error('Invalid launch option. Run with --help for examples.');
    }
  }
  const browser =
    target === 'browser'
      ? await (await import('./mx/browser.mts')).openBrowserSession(address)
      : null;
  try {
    const pro = browser
      ? null
      : createProClient({
          roomCode: process.env.MXQR_ROOM ?? '',
          apiKey: process.env.MXQR_API_KEY ?? '',
        });
    const invoke: Invoke =
      browser?.invoke ??
      ((name, params) =>
        pro!.invoke(name, params, key !== undefined ? { idempotencyKey: key } : {}));
    if (!browser && !mcp) {
      const line = argv.filter((arg) => !arg.startsWith('--idempotency-key=')).join(' ');
      const result = await runLine(line, target, invoke);
      console.log(JSON.stringify(result));
      if (!result.ok) process.exitCode = 1;
      return;
    }
    const handle = mcp ? createMcpHandler(target, invoke, allow) : null;
    const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
    if (!handle && process.stdin.isTTY)
      console.error('MUSIXQUARE · try getCapabilities, room create, status or exit');
    for await (const line of input) {
      if (!handle) {
        if (line.trim() === 'exit') break;
        if (line.trim()) console.log(JSON.stringify(await runLine(line, target, invoke)));
        continue;
      }
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        console.log(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error' },
          }),
        );
        continue;
      }
      const result = await handle(message);
      if (result !== undefined) console.log(JSON.stringify(result));
    }
  } finally {
    await browser?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    // Do not log launch URLs, credentials or browser process diagnostics on stdio.
    const message =
      error instanceof Error &&
      /^(Set MXQR_|Use the MUSIXQUARE|Only the isolated|Invalid launch|Unsupported tool)/.test(
        error.message,
      )
        ? error.message
        : 'Control startup failed. Check the app version, Chromium installation and options.';
    console.error(message);
    process.exitCode = 1;
  });
}
