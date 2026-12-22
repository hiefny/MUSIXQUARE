/** Node-only PRO client. A credential never belongs in the page, a URL or a CLI argument. */
import { randomUUID } from 'node:crypto';
import {
  DEVELOPER_ROOMS_PREFIX,
  apiVersionHeader,
  isAction,
  isRead,
  reads,
} from '../../cloudflare/developer-api-catalog.ts';
import {
  commonControls,
  typedInvoke,
  type Parameters,
  type VideoInput,
} from '../../src/control/client.ts';
import type { ProData } from './pro-types.mts';
import { failure, type ControlResult } from '../../src/control/protocol.ts';

/** The Idempotency-Key format the public API accepts. */
export const idempotencyKeyPattern = '^[A-Za-z0-9][A-Za-z0-9._~-]{14,126}[A-Za-z0-9]$';

type ProOptions = { roomCode: string; apiKey: string };
type CallOptions = { idempotencyKey?: string; signal?: AbortSignal };
type ProResult = ControlResult & { idempotencyKey?: string };

function record(value: unknown): value is Parameters {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readPath(name: keyof typeof reads, params: Parameters): string | null {
  const keys = Object.keys(params);
  const path = reads[name].path;
  if (name === 'commands.get') {
    const { commandId } = params;
    return keys.length === 1 &&
      typeof commandId === 'string' &&
      /^cmd_[A-Za-z0-9_-]{22}$/.test(commandId)
      ? path.replace('{commandId}', commandId)
      : null;
  }
  if (name === 'playlists.getQueue') {
    const { playlist } = params;
    return keys.length === 1 && (playlist === 1 || playlist === 2 || playlist === 3)
      ? path.replace('{playlist}', String(playlist))
      : null;
  }
  return keys.length === 0 ? path : null;
}

function decode(name: string, response: Response, value: unknown): ControlResult {
  if (record(value)) {
    if (
      response.ok &&
      response.headers.get(apiVersionHeader.name) === apiVersionHeader.value &&
      value.ok === true &&
      value.command === name &&
      record(value.data)
    ) {
      return { ok: true, command: name, data: value.data };
    }
    const error = value.error;
    if (
      !response.ok &&
      record(error) &&
      typeof error.code === 'string' &&
      typeof error.message === 'string'
    ) {
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          retryable: error.retryable === true,
          ...(typeof error.requestId === 'string' ? { requestId: error.requestId } : {}),
        },
      };
    }
    if (!response.ok && value.maintenance === true)
      return failure('MAINTENANCE', 'The service is under maintenance.');
  }
  return failure('INVALID_RESPONSE', 'Check the room before repeating a write.');
}

export function createProClient({ roomCode, apiKey }: ProOptions) {
  if (typeof roomCode !== 'string' || !/^0\d{5}$/.test(roomCode))
    throw new Error('Set MXQR_ROOM to a six-digit PRO room code.');
  if (
    typeof apiKey !== 'string' ||
    !/^mxqr_live_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/.test(apiKey)
  )
    throw new Error('Set MXQR_API_KEY to a valid room-bound key.');
  const base = 'https://api.musixquare.com' + DEVELOPER_ROOMS_PREFIX + roomCode;
  const send = async (
    name: string,
    params: Parameters = {},
    options: CallOptions = {},
  ): Promise<ProResult> => {
    if (typeof name !== 'string' || (!isRead(name) && !isAction(name)))
      return failure('UNKNOWN_COMMAND', 'Unknown PRO command.');
    if (!record(params)) return failure('INVALID_REQUEST', 'Expected named arguments.');
    const path = isRead(name) ? readPath(name, params) : '/commands/' + name;
    if (path === null) return failure('INVALID_REQUEST', 'Invalid read parameters.');
    const headers = new Headers({
      authorization: 'Bearer ' + apiKey,
      accept: 'application/json',
      [apiVersionHeader.name]: apiVersionHeader.value,
    });
    const init: RequestInit = { method: 'GET', headers, redirect: 'error', cache: 'no-store' };
    if (options.signal) init.signal = options.signal;
    let idempotencyKey: string | undefined;
    if (isAction(name)) {
      idempotencyKey = options.idempotencyKey ?? randomUUID();
      if (!new RegExp(idempotencyKeyPattern).test(idempotencyKey))
        return failure('INVALID_REQUEST', 'Invalid Idempotency-Key.');
      headers.set('Content-Type', 'application/json');
      headers.set('Idempotency-Key', idempotencyKey);
      init.method = 'POST';
      try {
        init.body = JSON.stringify(params);
      } catch {
        return failure('INVALID_REQUEST', 'Expected JSON arguments.');
      }
    }
    let result: ControlResult;
    try {
      const response = await fetch(base + path, init);
      result = decode(name, response, await response.json());
    } catch {
      // Writes may already have committed. Give callers the original key, never auto-replay.
      result = failure(
        'TRANSPORT_ERROR',
        idempotencyKey
          ? 'Check state before retrying with the same idempotency key.'
          : 'Could not reach the room API.',
      );
    }
    return idempotencyKey ? { ...result, idempotencyKey } : result;
  };
  const invoke = typedInvoke<ProData, CallOptions>(send);
  const common = commonControls<ProData>(invoke);
  return {
    ...common,
    invoke,
    commands: { get: (commandId: string) => invoke('commands.get', { commandId }) },
    playlists: {
      get: () => invoke('playlists.get'),
      getQueue: (playlist: number) => invoke('playlists.getQueue', { playlist }),
      select: (playlist: number) => invoke('playlists.select', { playlist }),
    },
    queue: {
      ...common.queue,
      addBatch: (items: VideoInput[]) => invoke('queue.addBatch', { items }),
      reorder: (basePlaylistRevision: number, queueItemIds: string[]) =>
        invoke('queue.reorder', { basePlaylistRevision, queueItemIds }),
      clear: (confirmation: { confirm: true }) => invoke('queue.clear', confirmation),
      clearOwned: (confirmation: { confirm: true }) => invoke('queue.clearOwned', confirmation),
    },
    media: {
      beginUpload: (metadata: Parameters) => invoke('media.beginUpload', metadata),
      completeUpload: (assetId: string) => invoke('media.completeUpload', { assetId }),
    },
  };
}
