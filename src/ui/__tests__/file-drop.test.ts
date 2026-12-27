/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { resetState, setState } from '../../core/state.ts';
import type { DataConnection } from '../../types/index.ts';
import { showDialog } from '../dialog.ts';
import { __resetGlobalFileDropForTests, initGlobalFileDrop } from '../file-drop.ts';
import { showToast } from '../toast.ts';

vi.mock('../dialog.ts', () => ({
  showDialog: vi.fn(),
}));

vi.mock('../toast.ts', () => ({
  showToast: vi.fn(),
}));

vi.mock('../../i18n/index.ts', () => ({
  t: vi.fn((key: string, params?: Record<string, unknown>) =>
    params?.count === undefined ? key : `${key}:${String(params.count)}`,
  ),
}));

const mockedShowDialog = vi.mocked(showDialog);

function makeTransfer(
  files: readonly File[],
  options: {
    types?: readonly string[];
    directoryIndexes?: readonly number[];
    nullItemIndexes?: readonly number[];
  } = {},
): DataTransfer {
  const directoryIndexes = new Set(options.directoryIndexes ?? []);
  const nullItemIndexes = new Set(options.nullItemIndexes ?? []);
  return {
    files,
    items: files.map((file, index) => ({
      kind: 'file',
      type: file.type,
      getAsFile: () => (nullItemIndexes.has(index) ? null : file),
      webkitGetAsEntry: () => ({
        isDirectory: directoryIndexes.has(index),
        name: file.name,
      }),
    })),
    types: options.types ?? ['Files'],
    dropEffect: 'none',
  } as unknown as DataTransfer;
}

function dispatchDrag(type: 'dragenter' | 'dragover' | 'drop', dataTransfer: DataTransfer): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  document.dispatchEvent(event);
  return event;
}

function enableActiveHost(): void {
  setState('setup.sessionStarted', true);
  setState('network.appRole', 'host');
  setState('network.hostConn', null);
  setState('demo.active', false);
  setState('demo.loading', false);
}

beforeEach(() => {
  __resetGlobalFileDropForTests();
  resetState();
  bus.clear();
  vi.clearAllMocks();
  document.body.innerHTML = '';
  enableActiveHost();
  initGlobalFileDrop();
});

afterEach(() => {
  __resetGlobalFileDropForTests();
  bus.clear();
  document.body.innerHTML = '';
});

describe('global local-file drop', () => {
  it('accepts dragover only for an eligible host and shields cross-origin iframes', () => {
    const transfer = makeTransfer([new File(['a'], 'one.flac', { type: 'audio/flac' })]);
    const feedback = document.getElementById('file-drop-feedback');

    expect(feedback).not.toBeNull();
    expect(feedback?.getAttribute('aria-hidden')).toBe('true');
    const eligibleEvent = dispatchDrag('dragover', transfer);

    expect(eligibleEvent.defaultPrevented).toBe(true);
    expect(transfer.dropEffect).toBe('copy');
    expect(document.documentElement.classList.contains('file-drop-drag-active')).toBe(true);
    expect(feedback?.classList.contains('is-visible')).toBe(true);
    expect(feedback?.getAttribute('aria-hidden')).toBe('true');

    setState('network.appRole', 'guest');
    const blockedEvent = dispatchDrag('dragover', transfer);
    expect(blockedEvent.defaultPrevented).toBe(true);
    expect(transfer.dropEffect).toBe('none');
    expect(feedback?.classList.contains('is-visible')).toBe(false);
    expect(feedback?.getAttribute('aria-hidden')).toBe('true');

    dispatchDrag('drop', transfer);
    expect(document.documentElement.classList.contains('file-drop-drag-active')).toBe(false);
    expect(feedback?.classList.contains('is-visible')).toBe(false);
  });

  it('accepts dropped files from a PRO member with asset.upload capability', () => {
    setState('network.appRole', 'guest');
    setState('network.hostConn', { open: true, peer: 'coordinator' } as DataConnection);
    setState('room.context', {
      kind: 'pro',
      roomId: '000001',
      role: 'member',
      coordinatorId: 'coordinator',
      epoch: 1,
      snapshotRevision: 1,
      capabilities: ['asset.upload'],
    });
    const transfer = makeTransfer([new File(['a'], 'one.flac', { type: 'audio/flac' })]);

    dispatchDrag('dragover', transfer);

    expect(transfer.dropEffect).toBe('copy');
    expect(document.getElementById('file-drop-feedback')?.classList.contains('is-visible')).toBe(
      true,
    );
  });

  it('clears the visual feedback when an external drag is cancelled without a drop event', () => {
    vi.useFakeTimers();
    try {
      const transfer = makeTransfer([new File(['a'], 'one.flac', { type: 'audio/flac' })]);
      dispatchDrag('dragover', transfer);

      const feedback = document.getElementById('file-drop-feedback');
      expect(feedback?.classList.contains('is-visible')).toBe(true);

      vi.advanceTimersByTime(1500);

      expect(document.documentElement.classList.contains('file-drop-drag-active')).toBe(false);
      expect(feedback?.classList.contains('is-visible')).toBe(false);
      expect(feedback?.getAttribute('aria-hidden')).toBe('true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the visual feedback immediately when the drag leaves the document', () => {
    const transfer = makeTransfer([new File(['a'], 'one.flac', { type: 'audio/flac' })]);
    dispatchDrag('dragover', transfer);
    expect(document.getElementById('file-drop-feedback')?.classList.contains('is-visible')).toBe(
      true,
    );

    const leaveEvent = new Event('dragleave', { bubbles: true, cancelable: true });
    Object.defineProperty(leaveEvent, 'relatedTarget', { value: null });
    document.dispatchEvent(leaveEvent);

    expect(document.documentElement.classList.contains('file-drop-drag-active')).toBe(false);
    expect(document.getElementById('file-drop-feedback')?.classList.contains('is-visible')).toBe(
      false,
    );
  });

  it('confirms the accepted track count, then reuses the existing file-selection event', async () => {
    const files = [
      new File(['a'], 'one.flac', { type: 'audio/flac' }),
      new File(['b'], 'two.wav', { type: 'audio/wav' }),
    ];
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    const transfer = makeTransfer(files);
    const event = dispatchDrag('drop', transfer);

    expect(event.defaultPrevented).toBe(true);
    expect(mockedShowDialog).toHaveBeenCalledWith({
      title: 'dialog.file_drop.title',
      message: 'dialog.file_drop.message:2',
      buttonText: 'common.ok',
      secondaryText: 'common.cancel',
      defaultFocus: 'secondary',
    });
    await vi.waitFor(() => expect(selected).toHaveBeenCalledTimes(1));
    expect(selected.mock.calls[0]?.[0]).toEqual(files);
    expect(selected.mock.calls[0]?.[0]).not.toBe(files);
  });

  it('reports excluded files in a mixed drop and emits only audio candidates', async () => {
    const audio = new File(['a'], 'one.flac', { type: 'audio/flac' });
    const video = new File(['v'], 'clip.mp4', { type: 'video/mp4' });
    const documentFile = new File(['d'], 'notes.pdf', { type: 'application/pdf' });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([audio, video, documentFile]));

    expect(mockedShowDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'dialog.file_drop.message:1\ndialog.file_drop.unsupported_notice:2',
      }),
    );
    await vi.waitFor(() => expect(selected).toHaveBeenCalledWith([audio]));
  });

  it('recovers FileList entries when DataTransferItem.getAsFile returns null', async () => {
    const files = [
      new File(['a'], 'cloud.flac', { type: 'audio/flac' }),
      new File(['b'], 'local.wav', { type: 'audio/wav' }),
    ];
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer(files, { nullItemIndexes: [0] }));

    expect(mockedShowDialog).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'dialog.file_drop.message:2' }),
    );
    await vi.waitFor(() => expect(selected).toHaveBeenCalledWith(files));
  });

  it('does not add files when the user chooses No', async () => {
    mockedShowDialog.mockResolvedValue({ action: 'secondary' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.mp3', { type: 'audio/mpeg' })]));

    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(selected).not.toHaveBeenCalled();
  });

  it.each([
    ['initial setup', () => setState('setup.sessionStarted', false)],
    ['guest role', () => setState('network.appRole', 'guest')],
    ['demo mode', () => setState('demo.active', true)],
    [
      'registered overlay',
      () => {
        document.body.innerHTML = '<div id="setup-overlay" class="active"></div>';
      },
    ],
    [
      'dialog overlay',
      () => {
        document.body.innerHTML = '<div id="dialog-overlay" class="show"></div>';
      },
    ],
    [
      'language dialog overlay',
      () => {
        document.body.innerHTML = '<div id="language-dialog-overlay" class="show"></div>';
      },
    ],
    [
      'manual sync overlay',
      () => {
        document.body.innerHTML = '<div id="manual-sync-overlay" class="show"></div>';
      },
    ],
    [
      'dynamic YouTube overlay',
      () => {
        document.body.innerHTML = '<div id="youtube-ios-sync-overlay"></div>';
      },
    ],
    [
      'debug overlay',
      () => {
        document.body.innerHTML = '<div class="debug-memory-overlay"></div>';
      },
    ],
  ])('blocks addition on %s while still preventing browser navigation', (_label, arrange) => {
    arrange();
    const event = dispatchDrag(
      'drop',
      makeTransfer([new File(['a'], 'one.flac', { type: 'audio/flac' })]),
    );

    expect(event.defaultPrevented).toBe(true);
    expect(mockedShowDialog).not.toHaveBeenCalled();
  });

  it('takes files dropped on the open media window, which closes', async () => {
    document.body.innerHTML = '<div id="media-source-overlay" class="active"></div>';
    const mediaWindow = document.getElementById('media-source-overlay')!;
    // The window closes inside a transition, after the dialog is shown.
    const close = vi.fn(() => queueMicrotask(() => mediaWindow.classList.remove('active')));
    bus.on('ui:close-media-source', close);
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);
    const file = new File(['a'], 'one.flac', { type: 'audio/flac' });
    const transfer = makeTransfer([file]);

    dispatchDrag('dragover', transfer);
    expect(transfer.dropEffect).toBe('copy');
    expect(close).not.toHaveBeenCalled();
    dispatchDrag('drop', transfer);

    expect(close).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith([file]));
  });

  it('leaves the media window alone when a dialog lies over it', () => {
    document.body.innerHTML =
      '<div id="media-source-overlay" class="active"></div><div id="dialog-overlay" class="show"></div>';
    const close = vi.fn();
    bus.on('ui:close-media-source', close);

    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.flac', { type: 'audio/flac' })]));

    expect(close).not.toHaveBeenCalled();
    expect(mockedShowDialog).not.toHaveBeenCalled();
  });

  it('rechecks host eligibility after the asynchronous confirmation', async () => {
    let resolveDialog: ((result: { action: string }) => void) | undefined;
    mockedShowDialog.mockReturnValue(
      new Promise((resolve) => {
        resolveDialog = resolve;
      }),
    );
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.wav', { type: 'audio/wav' })]));
    setState('network.appRole', 'guest');
    resolveDialog?.({ action: 'ok' });

    await Promise.resolve();
    expect(selected).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'the permission was taken away', leave: false, toasts: 1 },
    { name: 'the person left the room', leave: true, toasts: 0 },
  ])('answers OK with $toasts notice when $name meanwhile', async ({ leave, toasts }) => {
    const context = {
      kind: 'pro' as const,
      roomId: '000001',
      role: 'member' as const,
      coordinatorId: null,
      epoch: 1,
      snapshotRevision: 1,
    };
    setState('room.context', { ...context, capabilities: ['asset.upload'] });
    let resolveDialog!: (result: { action: string }) => void;
    mockedShowDialog.mockReturnValue(
      new Promise((resolve) => {
        resolveDialog = resolve;
      }),
    );
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.wav', { type: 'audio/wav' })]));
    setState('room.context', { ...context, capabilities: [] });
    if (leave) setState('setup.sessionStarted', false);
    resolveDialog({ action: 'ok' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(selected).not.toHaveBeenCalled();
    expect(vi.mocked(showToast).mock.calls).toEqual(
      Array.from({ length: toasts }, () => ['toast.media_management_required']),
    );
  });

  it('does not add when an overlay opens while confirmation is pending', async () => {
    let resolveDialog: ((result: { action: string }) => void) | undefined;
    mockedShowDialog.mockReturnValue(
      new Promise((resolve) => {
        resolveDialog = resolve;
      }),
    );
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.wav', { type: 'audio/wav' })]));
    document.body.innerHTML = '<div id="language-dialog-overlay" class="show"></div>';
    resolveDialog?.({ action: 'ok' });

    await Promise.resolve();
    expect(selected).not.toHaveBeenCalled();
  });

  it('suppresses a second drop while a confirmation is already open', async () => {
    let resolveDialog: ((result: { action: string }) => void) | undefined;
    mockedShowDialog.mockReturnValue(
      new Promise((resolve) => {
        resolveDialog = resolve;
      }),
    );

    const transfer = makeTransfer([new File(['a'], 'one.wav', { type: 'audio/wav' })]);
    dispatchDrag('drop', transfer);
    dispatchDrag('drop', transfer);

    expect(mockedShowDialog).toHaveBeenCalledTimes(1);
    resolveDialog?.({ action: 'secondary' });
    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledTimes(1));

    mockedShowDialog.mockResolvedValue({ action: 'secondary' });
    dispatchDrag('drop', transfer);
    await vi.waitFor(() => expect(mockedShowDialog).toHaveBeenCalledTimes(2));
  });

  it('routes all-unsupported drops straight to the shared rejection path', () => {
    const selected = vi.fn();
    bus.on('app:files-selected', selected);
    const video = new File(['v'], 'clip.mp4', { type: 'video/mp4' });
    const image = new File(['i'], 'cover.png', { type: 'image/png' });

    dispatchDrag('drop', makeTransfer([video, image]));

    expect(mockedShowDialog).not.toHaveBeenCalled();
    expect(selected).toHaveBeenCalledWith([video, image]);
  });

  it('asks about a dropped .webm that holds only audio', async () => {
    // An EBML header, then a segment whose only track is audio.
    const bytes = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x8a, 0x16, 0x54, 0xae, 0x6b, 0x85,
      0xae, 0x83, 0x83, 0x81, 0x02,
    ]);
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([new File([bytes], 'track.webm', { type: 'video/webm' })]));

    await vi.waitFor(() => expect(selected).toHaveBeenCalledTimes(1));
    expect(mockedShowDialog).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'dialog.file_drop.message:1' }),
    );
    expect(selected.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ name: 'track.webm', type: 'audio/webm' }),
    ]);
  });

  it('ignores non-file drags and drops directory entries', () => {
    const textTransfer = makeTransfer([], { types: ['text/plain'] });
    const textEvent = dispatchDrag('drop', textTransfer);
    expect(textEvent.defaultPrevented).toBe(false);

    const folder = new File([], 'Album', { type: '' });
    const folderEvent = dispatchDrag('drop', makeTransfer([folder], { directoryIndexes: [0] }));
    expect(folderEvent.defaultPrevented).toBe(true);
    expect(mockedShowDialog).not.toHaveBeenCalled();
  });

  it.each([
    ['a folder alone', [new File([], 'Album')]],
    [
      'a folder beside a file that cannot be added',
      [new File([], 'Album'), new File(['i'], 'a.png', { type: 'image/png' })],
    ],
  ])('says how to add the files of %s', async (_label, files) => {
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer(files, { directoryIndexes: [0] }));

    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledExactlyOnceWith('toast.folders_not_added'),
    );
    expect(mockedShowDialog).not.toHaveBeenCalled();
    expect(selected).not.toHaveBeenCalled();

    // The next drop is not taken for one that still waits for an answer.
    mockedShowDialog.mockResolvedValue({ action: 'secondary' });
    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.mp3', { type: 'audio/mpeg' })]));
    expect(mockedShowDialog).toHaveBeenCalledOnce();
  });

  it('names the folder that a mixed drop leaves out', async () => {
    const audio = new File(['a'], 'one.flac', { type: 'audio/flac' });
    const image = new File(['i'], 'cover.png', { type: 'image/png' });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag(
      'drop',
      makeTransfer([new File([], 'Album'), audio, image], { directoryIndexes: [0] }),
    );

    expect(mockedShowDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'dialog.file_drop.message:1\ndialog.file_drop.unsupported_notice:1\ndialog.file_drop.folder_notice',
      }),
    );
    await vi.waitFor(() => expect(selected).toHaveBeenCalledWith([audio]));
    expect(showToast).not.toHaveBeenCalled();
  });
});
