/**
 * Global local-file drop entry point.
 *
 * Dropped files deliberately re-enter the same playlist pipeline as the
 * native file picker. This module owns only gesture safety and confirmation;
 * validation, queue insertion, warnings, broadcast and autoplay remain in
 * player/playlist.ts.
 */

import { bus } from '../core/events.ts';
import { log } from '../core/log.ts';
import { getState } from '../core/state.ts';
import { t } from '../i18n/index.ts';
import { partitionAudioFileCandidates, resolveContainerLabels } from '../media/audio-file.ts';
import { hasRoomCapability } from '../rooms/authority.ts';
import { showRoomCapabilityRequired } from '../rooms/permission-feedback.ts';
import { showDialog } from './dialog.ts';
import { isAnyOverlayShown } from './dom.ts';
import { fileNotAddedSections, filesNotAdded, showFilesNotAdded } from './files-not-added.ts';

type DirectoryAwareItem = DataTransferItem & {
  webkitGetAsEntry?: () => { isDirectory?: boolean; name?: string } | null;
};

let _initialized = false;
let _dropConfirmationInFlight = false;
let _fileDragShieldTimer: number | null = null;
let _fileDropFeedback: HTMLDivElement | null = null;

function ensureFileDropFeedback(): HTMLDivElement | null {
  if (_fileDropFeedback?.isConnected) return _fileDropFeedback;
  if (!document.body) return null;

  const existing = document.getElementById('file-drop-feedback');
  if (existing instanceof HTMLDivElement) {
    _fileDropFeedback = existing;
    return existing;
  }

  const feedback = document.createElement('div');
  feedback.id = 'file-drop-feedback';
  feedback.className = 'file-drop-feedback';
  feedback.setAttribute('aria-hidden', 'true');

  const icon = document.createElement('span');
  icon.className = 'file-drop-feedback-icon';
  icon.setAttribute('aria-hidden', 'true');
  feedback.appendChild(icon);
  document.body.appendChild(feedback);
  _fileDropFeedback = feedback;
  return feedback;
}

function setFileDropFeedbackVisible(visible: boolean): void {
  const feedback = visible ? ensureFileDropFeedback() : _fileDropFeedback;
  if (!feedback) return;
  feedback.classList.toggle('is-visible', visible);
}

function transferItems(dataTransfer: DataTransfer): DataTransferItem[] {
  try {
    return dataTransfer.items ? Array.from(dataTransfer.items) : [];
  } catch {
    return [];
  }
}

function hasFilePayload(dataTransfer: DataTransfer | null): dataTransfer is DataTransfer {
  if (!dataTransfer) return false;
  if (dataTransfer.files.length > 0) return true;
  if (Array.from(dataTransfer.types).includes('Files')) return true;
  return transferItems(dataTransfer).some((item) => item.kind === 'file');
}

function fileSignature(file: File): string {
  return `${file.name}\u0000${file.size}\u0000${file.type}\u0000${file.lastModified}`;
}

interface DroppedFiles {
  readonly files: File[];
  /** A browser hands over a folder without its files. */
  readonly folders: readonly { readonly name: string }[];
}

function snapshotDroppedFiles(dataTransfer: DataTransfer): DroppedFiles {
  const fallbackFiles = Array.from(dataTransfer.files);
  const fileItems = transferItems(dataTransfer).filter((item) => item.kind === 'file');
  if (fileItems.length === 0) return { files: fallbackFiles, folders: [] };

  const itemFiles: File[] = [];
  const directorySignatures = new Set<string>();
  const directoryNames = new Set<string>();
  const folders: { name: string }[] = [];
  for (const item of fileItems) {
    const entry = (item as DirectoryAwareItem).webkitGetAsEntry?.();
    const file = item.getAsFile();
    if (entry?.isDirectory) {
      folders.push({ name: entry.name || file?.name || '' });
      if (file) directorySignatures.add(fileSignature(file));
      if (entry.name) directoryNames.add(entry.name);
      continue;
    }
    if (file) itemFiles.push(file);
  }

  // `items` is more descriptive (it identifies folders), but getAsFile() can
  // return null for cloud-backed placeholders in some browsers. Merge the
  // drop-time FileList fallback without duplicating the entries both surfaces
  // expose. Descriptor counts preserve two intentionally duplicated files.
  const files = fallbackFiles.filter((file) => {
    const signature = fileSignature(file);
    return !(
      directorySignatures.has(signature) ||
      (file.type === '' && directoryNames.has(file.name))
    );
  });

  const coveredSignatures = new Map<string, number>();
  for (const file of files) {
    const signature = fileSignature(file);
    coveredSignatures.set(signature, (coveredSignatures.get(signature) ?? 0) + 1);
  }

  for (const file of itemFiles) {
    const signature = fileSignature(file);
    const covered = coveredSignatures.get(signature) ?? 0;
    if (covered > 0) {
      coveredSignatures.set(signature, covered - 1);
      continue;
    }
    files.push(file);
  }
  return { files, folders };
}

/** The media window is where files are added, so a drop on it counts too. */
function canAcceptDroppedFiles(): boolean {
  return (
    getState('setup.sessionStarted') === true &&
    hasRoomCapability('asset.upload') &&
    !getState('demo.active') &&
    !getState('demo.loading') &&
    !isAnyOverlayShown('media-source-overlay')
  );
}

function setDropEffect(dataTransfer: DataTransfer, effect: 'copy' | 'none'): void {
  try {
    dataTransfer.dropEffect = effect;
  } catch {
    // Some browsers expose a read-only DataTransfer during dragenter.
  }
}

function deactivateFileDragShield(): void {
  if (_fileDragShieldTimer !== null) {
    window.clearTimeout(_fileDragShieldTimer);
    _fileDragShieldTimer = null;
  }
  document.documentElement.classList.remove('file-drop-drag-active');
  setFileDropFeedbackVisible(false);
}

function activateFileDragShield(): void {
  document.documentElement.classList.add('file-drop-drag-active');
  if (_fileDragShieldTimer !== null) window.clearTimeout(_fileDragShieldTimer);
  // Dragover fires continuously. This watchdog also clears the shield when an
  // external drag is cancelled with Escape and no terminal drag event arrives.
  _fileDragShieldTimer = window.setTimeout(deactivateFileDragShield, 1500);
}

function handleFileDrag(event: DragEvent): void {
  if (!hasFilePayload(event.dataTransfer)) return;

  // Always suppress browser navigation for file drags, even on screens where
  // adding is unavailable. Otherwise an accidental drop can destroy a live
  // session by opening the local file in the current tab.
  event.preventDefault();
  activateFileDragShield();
  const canAccept = !_dropConfirmationInFlight && canAcceptDroppedFiles();
  setFileDropFeedbackVisible(canAccept);
  setDropEffect(event.dataTransfer, canAccept ? 'copy' : 'none');
}

function handleFileDragLeave(event: DragEvent): void {
  // Capture listeners also see child-to-child transitions. Only a null
  // relatedTarget means the drag actually left the document surface.
  if (event.relatedTarget === null) deactivateFileDragShield();
}

async function confirmDroppedFiles({ files: dropped, folders }: DroppedFiles): Promise<void> {
  try {
    const resolved = resolveContainerLabels(dropped);
    const files = resolved instanceof Promise ? await resolved : resolved;
    if (!canAcceptDroppedFiles()) return;
    const { accepted, rejected } = partitionAudioFileCandidates(files);

    // The playlist handler stays the final authority for picker overrides and
    // future emitters. What it would leave out is named here, before anything
    // is added, so a drop never opens a second window for it.
    const leftOut = [
      ...filesNotAdded(rejected, 'unsupported'),
      ...filesNotAdded(folders, 'folder'),
    ];
    if (accepted.length === 0) {
      await showFilesNotAdded(leftOut);
      return;
    }

    // The question itself says what stays out; the names stand under their
    // reasons below it (owner decision 2026-12-30).
    const question = () =>
      [
        t('dialog.file_drop.message', { count: accepted.length }),
        rejected.length > 0
          ? t('dialog.file_drop.unsupported_notice', { count: rejected.length })
          : '',
        folders.length > 0 ? t('dialog.file_drop.folder_notice') : '',
      ]
        .filter(Boolean)
        .join('\n');
    const result = await showDialog({
      title: () => t('dialog.file_drop.title'),
      message: question,
      ...(leftOut.length > 0
        ? { sections: () => fileNotAddedSections(leftOut), contentLayout: 'reading' as const }
        : {}),
      buttonText: () => t('common.ok'),
      secondaryText: () => t('common.cancel'),
      defaultFocus: 'secondary',
    });

    // The host can leave, become a guest, enter demo mode, or open another
    // overlay while the confirmation is visible. Re-check before mutating.
    if (result.action !== 'ok') return;
    if (canAcceptDroppedFiles()) {
      bus.emit('app:files-selected', accepted);
    } else if (getState('setup.sessionStarted') === true && !hasRoomCapability('asset.upload')) {
      showRoomCapabilityRequired('asset.upload');
    }
  } finally {
    _dropConfirmationInFlight = false;
  }
}

function handleFileDrop(event: DragEvent): void {
  if (!hasFilePayload(event.dataTransfer)) return;

  event.preventDefault();
  deactivateFileDragShield();
  setDropEffect(event.dataTransfer, 'none');

  if (_dropConfirmationInFlight || !canAcceptDroppedFiles()) return;

  // DataTransfer may be cleared as soon as this event returns. Snapshot every
  // File before awaiting the confirmation dialog.
  const dropped = snapshotDroppedFiles(event.dataTransfer);
  if (dropped.files.length === 0 && dropped.folders.length === 0) return;

  _dropConfirmationInFlight = true;
  bus.emit('ui:close-media-source');
  confirmDroppedFiles(dropped).catch((error) => {
    log.warn('[FileDrop] Confirmation flow failed', error);
  });
}

export function initGlobalFileDrop(): void {
  if (_initialized) return;
  _initialized = true;
  ensureFileDropFeedback();
  document.addEventListener('dragenter', handleFileDrag, true);
  document.addEventListener('dragover', handleFileDrag, true);
  document.addEventListener('dragleave', handleFileDragLeave, true);
  document.addEventListener('drop', handleFileDrop, true);
  document.addEventListener('dragend', deactivateFileDragShield, true);
}

/** @internal Test-only teardown for the document-level listeners. */
export function __resetGlobalFileDropForTests(): void {
  if (_initialized) {
    document.removeEventListener('dragenter', handleFileDrag, true);
    document.removeEventListener('dragover', handleFileDrag, true);
    document.removeEventListener('dragleave', handleFileDragLeave, true);
    document.removeEventListener('drop', handleFileDrop, true);
    document.removeEventListener('dragend', deactivateFileDragShield, true);
  }
  deactivateFileDragShield();
  _fileDropFeedback?.remove();
  _fileDropFeedback = null;
  _initialized = false;
  _dropConfirmationInFlight = false;
}
