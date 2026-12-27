/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resetState, setState } from '../../core/state.ts';
import { MSG } from '../../core/constants.ts';
import { bus } from '../../core/events.ts';
import { t } from '../../i18n/index.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import type { DataConnection } from '../../types/index.ts';

vi.mock('../../network/peer.ts', async () => {
  const peer = await import('../../network/peer-state.ts');
  return { sendToHost: peer.sendToHost, broadcast: peer.broadcast };
});
vi.mock('../../core/log.ts', () => ({
  log: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../player-controls.ts', () => ({
  updateRoleBadge: vi.fn(),
  updateInviteCodeUI: vi.fn(),
}));
vi.mock('../../player/transport.ts', () => ({ seekTo: vi.fn() }));
vi.mock('../../youtube/oembed.ts', () => ({ fetchOEmbedTitle: vi.fn(async () => 'Mock Title') }));

let input: HTMLDivElement;
let host: DataConnection;
beforeEach(async () => {
  resetState();
  bus.clear();
  vi.clearAllMocks();
  window.matchMedia = vi
    .fn()
    .mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  document.body.innerHTML = new DOMParser().parseFromString(
    readFileSync('index.html', 'utf8'),
    'text/html',
  ).body.innerHTML;
  input = document.getElementById('chat-input') as HTMLDivElement;
  host = { peer: 'host', open: true, send: vi.fn(), close: vi.fn() } as unknown as DataConnection;
  setState('network.appRole', 'guest');
  setState('network.myId', 'guest');
  setState('network.myJoinOrder', 1);
  setState('network.hostConn', host);
  setState('network.lastKnownDeviceList', [
    { id: host.peer, label: 'HOST', isHost: true, isOp: true, joinOrder: 0, status: 'connected' },
  ]);
  (await import('../chat.ts')).initChat();
});
afterEach(() => {
  clearAllManagedTimers();
  vi.restoreAllMocks();
});

describe('Standard chat transport admission', () => {
  it.each(['ordinary', 'whisper'] as const)(
    'retains a rejected %s draft and admits an immediate exact retry',
    (kind) => {
      setState('network.slowmodeSeconds', 30);
      vi.mocked(host.send).mockImplementationOnce(() => {
        throw new DOMException('DataChannel rejected send', 'InvalidStateError');
      });
      const draft =
        kind === 'ordinary' ? 'Keep this exact draft' : '/w #0 Keep this exact private draft';
      input.textContent = draft;
      document.getElementById('btn-chat-send')!.click();
      expect(host.send).toHaveBeenCalledOnce();
      expect(input.textContent).toBe(draft);
      expect(document.querySelector('.chat-bubble.mine')).toBeNull();
      expect(document.querySelector('.chat-group.system')).not.toBeNull();
      // Same tick and same draft: a failed send must not consume dedup or slowmode.
      document.getElementById('btn-chat-send')!.click();
      expect(host.send).toHaveBeenCalledTimes(2);
      expect(input.textContent).toBe('');
      expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(1);
      if (kind === 'ordinary') {
        input.textContent = 'Slowmode applies after the admitted send';
        document.getElementById('btn-chat-send')!.click();
        expect(host.send).toHaveBeenCalledTimes(2);
        expect(input.textContent).toBe('Slowmode applies after the admitted send');
      }
    },
  );

  it.each([
    ['a send that throws', true],
    ['a link that just closed', false],
  ])('keeps an administrator notice after %s and sends it on a retry', (label, open) => {
    setState('network.isOperator', true);
    setState('network.standardRoomCapabilities', ['chat.notice']);
    if (open) {
      vi.mocked(host.send).mockImplementationOnce(() => {
        throw new DOMException('DataChannel rejected send', 'InvalidStateError');
      });
    } else {
      Object.assign(host, { open: false });
    }
    const draft = `/notice Keep this notice after ${label}`;
    input.textContent = draft;
    document.getElementById('btn-chat-send')!.click();
    expect(input.textContent).toBe(draft);
    expect(document.querySelector('.chat-group.system')?.textContent).toContain(
      t('error.connect_failed'),
    );

    Object.assign(host, { open: true });
    document.getElementById('btn-chat-send')!.click();
    expect(host.send).toHaveBeenLastCalledWith({
      type: MSG.REQUEST_CHAT_COMMAND,
      command: 'notice',
      args: [`Keep this notice after ${label}`],
    });
    expect(input.textContent).toBe('');
  });

  it('holds messages and whispers the host would drop for speed, and keeps the draft', () => {
    vi.useFakeTimers();
    // Past every message of the tests before this one.
    vi.advanceTimersByTime(600_000);
    try {
      const sent = () => vi.mocked(host.send).mock.calls.length;
      const send = (text: string) => {
        input.textContent = text;
        document.getElementById('btn-chat-send')!.click();
      };
      let count = 0;
      while (input.textContent === '' && count < 20) send(`/w #0 quick ${(count += 1)}`);
      // The host takes ten at once; fewer leave this device.
      expect(sent()).toBe(count - 1);
      expect(sent()).toBeLessThan(10);
      send('one message too many');
      expect(input.textContent).toBe('one message too many');
      expect(document.querySelectorAll('.chat-bubble.mine')).toHaveLength(sent());

      const before = sent();
      vi.advanceTimersByTime(1_000);
      document.getElementById('btn-chat-send')!.click();
      expect(sent()).toBe(before + 1);
      expect(input.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});
