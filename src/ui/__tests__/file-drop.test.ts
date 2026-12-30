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

/** The texts of the last window, with each reason above the names it stands for. */
function shownWindow(): Record<string, unknown> {
  const options = mockedShowDialog.mock.lastCall?.[0];
  if (typeof options !== 'object') throw new Error('No window was shown');
  const { title, message, sections, buttonText, secondaryText } = options;
  const text = (value: typeof title) => {
    if (value === undefined) return undefined;
    // An open window follows a language change, so it must read its texts again.
    if (typeof value !== 'function') throw new Error(`A fixed text in the window: ${value}`);
    return value();
  };
  return {
    title: text(title),
    message: text(message),
    leftOut: sections?.().map(({ heading, lines }) => [heading, ...lines]),
    buttons: [text(secondaryText), text(buttonText)],
  };
}
const line = (name: string) => `\u2068${name}\u2069`;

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
    expect(shownWindow()).toEqual({
      title: 'dialog.file_drop.title',
      message: 'dialog.file_drop.message:2',
      leftOut: undefined,
      buttons: ['common.cancel', 'common.ok'],
    });
    expect(mockedShowDialog.mock.lastCall?.[0]).toMatchObject({ defaultFocus: 'secondary' });
    await vi.waitFor(() => expect(selected).toHaveBeenCalledTimes(1));
    expect(selected.mock.calls[0]?.[0]).toEqual(files);
    expect(selected.mock.calls[0]?.[0]).not.toBe(files);
  });

  it('says in the question how many files a mixed drop leaves out, and names them', async () => {
    const audio = new File(['a'], 'one.flac', { type: 'audio/flac' });
    const video = new File(['v'], 'clip.mp4', { type: 'video/mp4' });
    const documentFile = new File(['d'], 'notes.pdf', { type: 'application/pdf' });
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);

    dispatchDrag('drop', makeTransfer([audio, video, documentFile]));

    expect(shownWindow()).toMatchObject({
      message: 'dialog.file_drop.message:1\ndialog.file_drop.unsupported_notice:2',
      leftOut: [['dialog.files_not_added.unsupported', line('clip.mp4'), line('notes.pdf')]],
    });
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

    expect(shownWindow()).toMatchObject({ message: 'dialog.file_drop.message:2' });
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

  it('asks nothing about a drop that holds no audio, and names its files', async () => {
    mockedShowDialog.mockResolvedValue({ action: 'ok' });
    const selected = vi.fn();
    bus.on('app:files-selected', selected);
    const video = new File(['v'], 'clip.mp4', { type: 'video/mp4' });
    const image = new File(['i'], 'cover.png', { type: 'image/png' });

    dispatchDrag('drop', makeTransfer([video, image]));

    expect(shownWindow()).toEqual({
      title: 'dialog.files_not_added.title:2',
      message: undefined,
      leftOut: [['dialog.files_not_added.unsupported', line('clip.mp4'), line('cover.png')]],
      buttons: [undefined, 'common.close'],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockedShowDialog).toHaveBeenCalledOnce();
    expect(selected).not.toHaveBeenCalled();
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
    expect(shownWindow()).toMatchObject({ message: 'dialog.file_drop.message:1' });
    expect(selected.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ name: 'track.webm', type: 'audio/webm' }),
    ]);
  });

  it('ignores drags that hold no file', () => {
    const textEvent = dispatchDrag('drop', makeTransfer([], { types: ['text/plain'] }));
    expect(textEvent.defaultPrevented).toBe(false);
    expect(mockedShowDialog).not.toHaveBeenCalled();
  });

  it.each([
    {
      dropped: 'a folder alone',
      files: [new File([], 'Album')],
      leftOut: [['dialog.files_not_added.folder', line('Album')]],
    },
    {
      dropped: 'a folder beside a file that cannot be added',
      files: [new File([], 'Album'), new File(['i'], 'a.png', { type: 'image/png' })],
      leftOut: [
        ['dialog.files_not_added.unsupported', line('a.png')],
        ['dialog.files_not_added.folder', line('Album')],
      ],
    },
  ])('names $dropped', async ({ files, leftOut }) => {
    const selected = vi.fn();
    bus.on('app:files-selected', selected);
    mockedShowDialog.mockResolvedValue({ action: 'ok' });

    const event = dispatchDrag('drop', makeTransfer(files, { directoryIndexes: [0] }));

    expect(event.defaultPrevented).toBe(true);
    expect(shownWindow()).toMatchObject({
      title: `dialog.files_not_added.title:${files.length}`,
      leftOut,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selected).not.toHaveBeenCalled();

    // The next drop is not taken for one that still waits for an answer.
    dispatchDrag('drop', makeTransfer([new File(['a'], 'one.mp3', { type: 'audio/mpeg' })]));
    expect(shownWindow()).toMatchObject({ title: 'dialog.file_drop.title' });
  });

  it.each([
    {
      beside: 'a file that cannot be added',
      others: [new File(['i'], 'cover.png', { type: 'image/png' })],
      notices: ['dialog.file_drop.unsupported_notice:1', 'dialog.file_drop.folder_notice'],
      leftOut: [
        ['dialog.files_not_added.unsupported', line('cover.png')],
        ['dialog.files_not_added.folder', line('Album')],
      ],
    },
    {
      beside: 'nothing else',
      others: [],
      notices: ['dialog.file_drop.folder_notice'],
      leftOut: [['dialog.files_not_added.folder', line('Album')]],
    },
  ])(
    'says in the question that a folder is left out beside $beside, and names it',
    async ({ others, notices, leftOut }) => {
      const audio = new File(['a'], 'one.flac', { type: 'audio/flac' });
      mockedShowDialog.mockResolvedValue({ action: 'ok' });
      const selected = vi.fn();
      bus.on('app:files-selected', selected);

      dispatchDrag(
        'drop',
        makeTransfer([new File([], 'Album'), audio, ...others], { directoryIndexes: [0] }),
      );

      expect(shownWindow()).toMatchObject({
        message: ['dialog.file_drop.message:1', ...notices].join('\n'),
        leftOut,
      });
      await vi.waitFor(() => expect(selected).toHaveBeenCalledWith([audio]));
      expect(mockedShowDialog).toHaveBeenCalledOnce();
    },
  );
});
