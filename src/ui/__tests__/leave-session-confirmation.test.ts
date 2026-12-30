/**
 * @vitest-environment jsdom
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ showDialog: vi.fn() }));

vi.mock('../dialog.ts', () => ({ showDialog: mocks.showDialog }));

import { resetState, setState } from '../../core/state.ts';
import { t } from '../../i18n/index.ts';
import { setActiveProRoomUploadQueue } from '../../pro-room/active-upload-queue.ts';
import type { ProRoomUploadQueue, ProRoomUploadRow } from '../../pro-room/upload-queue.ts';
import { setRoomContext } from '../../rooms/authority.ts';
import { confirmLeaveSession } from '../leave-session-confirmation.ts';

// Owner decision (2026-10-29, items 9 and 12): one "Leave room" confirmation
// for the connect tab's Leave room buttons, the logo's return home and the
// Back guard. It reads [Stay | Leave] everywhere (it read [Cancel | OK] and
// [Stay | OK] in two of them), Stay keeps the first focus on the left, and
// Leave takes the danger tone on the right. Owner decision 2026-12-29: the
// room, not the session. Owner decision 2026-12-30: under the question a second
// line says what the start screen is for, and Back asks about the room.
const read = (path: string): string => readFileSync(resolve(path), 'utf8');

/** The body the last dialog shows now. */
const shownMessage = (): string =>
  (mocks.showDialog.mock.lastCall![0] as { message: () => string }).message();

beforeEach(() => {
  resetState();
  setActiveProRoomUploadQueue(null);
  mocks.showDialog.mockReset().mockResolvedValue({ action: 'secondary' });
});

describe('the leave-session confirmation', () => {
  it.each([
    ['start-screen', () => `${t('dialog.return_home_msg')}\n${t('dialog.return_home_next')}`],
    // Browser history may lead to the landing page, another site or a blank
    // tab, so Back's body does not name a destination.
    ['history', () => `${t('dialog.leave_room_msg')}\n${t('dialog.return_home_detail')}`],
  ] as const)('asks [Stay | Leave] with the %s body', async (body, message) => {
    await confirmLeaveSession(body);

    expect(mocks.showDialog).toHaveBeenCalledExactlyOnceWith({
      title: t('dialog.return_home_title'),
      message: expect.any(Function),
      refreshOn: expect.any(Function),
      buttonText: t('common.leave'),
      secondaryText: t('common.stay'),
      defaultFocus: 'secondary',
      tone: 'danger',
    });
    expect(shownMessage()).toBe(message());
  });

  it('tells a standard host, also on the code screen, that leaving closes the room', async () => {
    setState('network.appRole', 'host');
    setState('network.sessionCode', '654321');

    await confirmLeaveSession('start-screen');
    expect(shownMessage()).toBe(
      `${t('dialog.return_home_msg')}\n${t('dialog.return_home_host_detail')}`,
    );
    await confirmLeaveSession('history');
    expect(shownMessage()).toBe(
      `${t('dialog.leave_room_msg')}\n${t('dialog.return_home_host_detail')}`,
    );
  });

  it('counts the PRO uploads that leaving cancels, and keeps the count current', async () => {
    setRoomContext({
      kind: 'pro',
      roomId: '000001',
      role: 'coordinator',
      coordinatorId: 'member-a',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: [],
    });
    const row = (phase: ProRoomUploadRow['phase']): ProRoomUploadRow => ({
      id: phase,
      batchId: 'batch',
      name: 'track.mp3',
      size: 1,
      phase,
      targetSlot: null,
    });
    let notify = (): void => undefined;
    const queue = {
      // Failed uploads are already lost and a confirming one may still be saved.
      rows: (['waiting', 'uploading', 'confirming', 'completed', 'failed'] as const).map(row),
      subscribe: (listener: () => void) => {
        notify = listener;
        return () => undefined;
      },
    };
    setActiveProRoomUploadQueue(queue as unknown as ProRoomUploadQueue);

    await confirmLeaveSession('start-screen');
    expect(shownMessage()).toBe(
      [
        t('dialog.return_home_msg'),
        t('dialog.return_home_next'),
        t('dialog.return_home_uploads', { count: 2 }),
      ].join('\n'),
    );
    await confirmLeaveSession('history');
    expect(shownMessage()).toBe(
      [
        t('dialog.leave_room_msg'),
        t('dialog.return_home_detail'),
        t('dialog.return_home_uploads', { count: 2 }),
      ].join('\n'),
    );

    const { refreshOn } = mocks.showDialog.mock.lastCall![0] as {
      refreshOn: (refresh: () => void) => () => void;
    };
    const refresh = vi.fn();
    const stop = refreshOn(refresh);
    queue.rows = [row('completed')];
    notify();
    expect(refresh).toHaveBeenCalledOnce();
    expect(shownMessage()).toBe(`${t('dialog.leave_room_msg')}\n${t('dialog.return_home_detail')}`);
    stop();
  });

  it.each([
    ['ok', true],
    ['secondary', false],
    ['back', false],
    ['superseded', false],
    ['fallback', false],
  ] as const)('answers %s as leave=%s', async (action, leave) => {
    mocks.showDialog.mockResolvedValue({ action });

    await expect(confirmLeaveSession('history')).resolves.toBe(leave);
  });

  it('is the only leave dialog, and every leave asks through it', () => {
    const callers = [
      'src/ui/connect.ts',
      'src/app.ts',
      'src/ui/player-controls.ts',
      'src/ui/setup-host.ts',
    ];
    for (const path of callers) {
      expect(read(path), path).toMatch(
        /\bconfirmLeaveSession\(\s*'(?:start-screen|history)'\s*\)/u,
      );
    }
    const sources = readdirSync(resolve('src'), { recursive: true, encoding: 'utf8' })
      .map((entry) => `src/${entry.replaceAll('\\', '/')}`)
      .filter((path) => /\.m?tsx?$/u.test(path) && !path.includes('__tests__'));
    const titled = sources.filter((path) => read(path).includes("t('dialog.return_home_title')"));
    expect(titled).toEqual(['src/ui/leave-session-confirmation.ts']);
  });
});
