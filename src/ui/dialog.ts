/**
 * MUSIXQUARE — Dialog / Modal System
 *
 * Manages: Promise-based modal dialogs with queue, focus trap, a11y.
 */

import { log } from '../core/log.ts';
import { bus } from '../core/events.ts';
import { viewportLengthToBodyCssPixels } from '../core/platform.ts';
import { clearManagedTimer, setManagedTimer } from '../core/timers.ts';
import { showToast } from './toast.ts';
import { t } from '../i18n/index.ts';
import {
  bindPlainTextDrop,
  finishOverlayExit,
  holdKeyboardPlacement,
  isInputOutsideComposition,
  normalizeEmptyContentEditable,
  refuseTextFormatting,
  onWindowBack,
  startOverlayExit,
  syncOverlayState,
  syncScrollTabStop,
  toSingleLineText,
  trackOverlayExit,
  wrapFocusWithin,
} from './dom.ts';
import { fitWindow } from './dialog-fit.ts';
import { keepDigitsInField, toAsciiDigits } from './code-digits.ts';
import { isFocusLost } from './focus-target.ts';
import { applyUserTextFontFallback } from './user-text-font.ts';
import { isKeyboardNavigation } from './hover-pointer.ts';
import { trackScrollEdges, updateScrollEdges } from './scroll-edges.ts';
import { createSelectionCheckSvg } from './selection-mark.ts';

// ─── Types ───────────────────────────────────────────────────────

/** Literal copy is stable; callbacks opt into refresh on locale changes. */
type DialogText = string | (() => string);

/** Lines of the message under a heading of their own, as file names under the reason they share. */
export interface DialogSection {
  readonly heading: string;
  readonly lines: readonly string[];
}

interface DialogOptions {
  title?: DialogText;
  message?: DialogText;
  /** Follow the message, each after an empty line. */
  sections?: () => readonly DialogSection[];
  buttonText?: DialogText;
  secondaryText?: DialogText;
  /**
   * History Back and Escape close the dialog as `back`, a cancel, by
   * default. Set false for a dialog whose primary tap is required; Back and
   * Escape then leave it open. An outside click or tap never closes a dialog
   * (owner policy, 2026-10-28).
   */
  closeOnBack?: boolean;
  defaultFocus?: 'primary' | 'secondary';
  /**
   * `danger` gives the primary action the danger look of the account window's
   * deletion button, for a primary that leaves the session (owner decision
   * 2026-10-29) or deletes the account. Only its colors change: position,
   * label and the initial focus stay.
   */
  tone?: 'danger';
  /** Scrollable, selectable copy. */
  contentLayout?: 'reading';
  /**
   * For reading copy that a person wrote: its own first letters set the
   * direction of the text. Copy in the app's words follows the app language,
   * also when it starts with a file name.
   */
  messageDirection?: 'auto';
  /** Runs synchronously inside the validated primary click/Enter gesture. */
  onPrimaryActivation?: () => void;
  /**
   * A small text action under the [exit | primary] pair, like the language
   * dialog's translate link (owner decision 2026-10-28), for a dialog whose
   * exit and primary leave one more action. It resolves `link`. Not shown
   * with `choiceStep`.
   */
  linkText?: DialogText;
  /** Runs synchronously inside the link's click/Enter gesture. */
  onLinkActivation?: () => void;
  /**
   * Does the link's work, such as a sign-out, while the dialog stays open,
   * locked and asking to wait as it is for `inputField.submit`. It resolves
   * with true to close the dialog as `link`, or with false, once it has said
   * why, to unlock the dialog for another try.
   */
  linkSubmit?: () => Promise<boolean>;
  /** Cancels a queued or active dialog without disturbing another dialog. */
  signal?: AbortSignal;
  /**
   * Re-reads callback copy whenever this subscription fires, as a locale
   * change does, so copy that depends on app state follows it while the
   * dialog is open. Returns its unsubscribe, which runs when the dialog closes.
   */
  refreshOn?: (refresh: () => void) => () => void;
  inputField?: {
    placeholder?: DialogText;
    defaultValue?: string;
    maxLength?: number;
    inputMode?: 'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search';
    pattern?: string;
    autocomplete?: string;
    splitEvery?: number;
    separator?: string;
    hint?: DialogText;
    validator?: (value: string) => string | null;
    /**
     * A refusal of the value the dialog opens with, such as a nickname the
     * server found taken or a PIN it refused (owner decision 2026-11-03): the
     * line under the field shows it in red and the field is marked invalid,
     * with no shake because nothing was typed yet. It survives a language
     * change; the first keystroke brings the hint back.
     */
    initialError?: DialogText;
    /**
     * Saves the accepted value while the dialog stays open: its actions are
     * locked and the line under the field asks to wait. It resolves with the
     * reason the value was refused, which takes that line in red with the typed
     * text kept, or with null to close the dialog as `ok`. Not for a dialog
     * with `choiceStep`.
     */
    submit?: (value: string) => Promise<DialogText | null>;
    /** Keep significant whitespace for validators and the resolved value. */
    preserveWhitespace?: boolean;
  };
  /**
   * A second page with one required single choice. The first page's primary
   * action validates the input and shows this page in place; its secondary
   * action returns to the first page with the input kept, and its primary
   * action resolves `ok` with the input value and the checked `choiceValue`.
   * That left `backText` action is a named exception to the exit-on-the-left
   * policy (owner decision 2026-10-28): the first page's exit is one step
   * back. Its one caller is the room PIN dialog (connect.ts).
   */
  choiceStep?: {
    /** Replaces the dialog title while the page is shown. */
    title: DialogText;
    /** Radio group name; unique per document while the dialog is open. */
    name: string;
    defaultValue: string;
    options: ReadonlyArray<{ value: string; label: DialogText; detail?: DialogText }>;
    buttonText: DialogText;
    backText: DialogText;
  };
}

export interface DialogResult {
  action: string;
  inputValue?: string;
  /** The checked `choiceStep` value, read before the dialog is torn down. */
  choiceValue?: string;
}

interface DialogChoiceState {
  frame: HTMLElement;
  list: HTMLElement;
  radios: HTMLInputElement[];
  value: () => string | undefined;
  focusTarget: () => HTMLInputElement | null;
  refresh: () => void;
  updateEdges: () => void;
  destroy: () => void;
}

interface DialogActiveState {
  resolve: (result: DialogResult) => void;
  prevFocus: Element | null;
  /** Behaviour, undone at close: listeners, subscriptions, the Back handler. */
  cleanup: (() => void)[];
  /**
   * The panel's look (tone, reading layout, link row, stepped page), undone
   * once the exit has settled so the closing dialog looks as the user saw it.
   */
  afterExit: (() => void)[];
}

// ─── State ───────────────────────────────────────────────────────

let _dialogActive: DialogActiveState | null = null;
let _dialogInput: HTMLElement | null = null;
let _dialogInputFocusTarget: HTMLElement | null = null;
let _dialogInputValueGetter: (() => string) | null = null;
let _dialogHint: HTMLDivElement | null = null;
let _dialogValidator: ((value: string) => string | null) | null = null;
let _dialogHintDefault = '';
let _dialogPreserveWhitespace = false;
let _dialogChoice: DialogChoiceState | null = null;
/** A closed dialog's exit still plays in the overlay; the queue waits for it. */
let _dialogExitPending = false;
const _dialogQueue: Array<{
  opts: DialogOptions | string;
  resolve: (result: DialogResult) => void;
}> = [];

// ─── Internal ────────────────────────────────────────────────────

function dialogText(text?: DialogText): string {
  return typeof text === 'function' ? text() : text || '';
}

function drainDialogQueue(): void {
  // The next dialog opens in the same overlay once the previous one's exit
  // has settled (closeDialog drains again then), with its whole entrance.
  if (_dialogActive || _dialogExitPending) return;
  const next = _dialogQueue.shift();
  if (!next) return;
  _openDialog(next.opts, next.resolve);
}

/** Runs each step, so one failing step leaves the rest to run. */
function runDialogSteps(steps: readonly (() => void)[] | undefined): void {
  steps?.forEach((step) => {
    try {
      step();
    } catch {
      /* ignore */
    }
  });
}

function setDialogInputInvalid(invalid: boolean): void {
  if (!_dialogInput) return;
  _dialogInput.setAttribute('aria-invalid', String(invalid));
  _dialogInput
    .querySelectorAll<HTMLElement>('input, [role="textbox"]')
    .forEach((input) => input.setAttribute('aria-invalid', String(invalid)));
}

export function closeDialog(action = 'close'): void {
  clearManagedTimer('dialog-focus');
  // Read the choice before cleanup or focus restoration can touch the radios.
  const choiceValue = _dialogChoice?.value();
  _dialogChoice = null;
  const overlay = document.getElementById('dialog-overlay');
  // The dialog is closed from here: the page takes input, focus and Back at
  // once. Only its panel stays on screen while its exit plays.
  let exiting = false;
  let releasePlacement: (() => void) | null = null;
  if (overlay) {
    exiting = startOverlayExit(overlay);
    // A dialog shown from here on waits for the exit in the queue.
    if (exiting) {
      _dialogExitPending = true;
      releasePlacement = holdKeyboardPlacement(overlay);
    }
    overlay.setAttribute('aria-hidden', 'true');
    syncOverlayState();
  }

  const active = _dialogActive;
  _dialogActive = null;

  runDialogSteps(active?.cleanup);

  if (active?.prevFocus && typeof (active.prevFocus as HTMLElement).focus === 'function') {
    try {
      (active.prevFocus as HTMLElement).focus();
    } catch {
      /* ignore */
    }
  }

  const rawInputValue = _dialogInputValueGetter
    ? _dialogInputValueGetter()
    : _dialogInput
      ? _dialogInput.textContent || ''
      : undefined;
  const inputValue =
    rawInputValue === undefined || _dialogPreserveWhitespace ? rawInputValue : rawInputValue.trim();
  _dialogInput = null;
  _dialogInputFocusTarget = null;
  _dialogInputValueGetter = null;
  _dialogPreserveWhitespace = false;

  if (typeof active?.resolve === 'function') {
    try {
      active.resolve({
        action,
        inputValue,
        ...(choiceValue === undefined ? {} : { choiceValue }),
      });
    } catch {
      /* ignore */
    }
  }

  // The exit starts last. Without one (reduced motion, no animation) it
  // settles before trackOverlayExit returns, after the result above.
  const afterExit = active?.afterExit;
  if (overlay && exiting) {
    trackOverlayExit(overlay, () => {
      _dialogExitPending = false;
      releasePlacement?.();
      runDialogSteps(afterExit);
      setManagedTimer('dialog-drain', drainDialogQueue, 0);
    });
    return;
  }
  runDialogSteps(afterExit);
  setManagedTimer('dialog-drain', drainDialogQueue, 0);
}

// A stepped dialog reuses both action buttons in place ("Next" becomes "OK",
// "Back" sits where "Cancel" was). Ignore action activations this soon after
// a page swap, so a double click or double tap cannot press both. The page
// behind a dialog ignores the second press for as long (ignoreSecondPress).
const STEP_SWAP_ACTION_GUARD_MS = 400;

/** How far apart the two presses of a double tap can land. */
const SECOND_PRESS_RADIUS_PX = 40;

/** The click or tap on a dialog action that closed the last dialog, or started its work. */
let _closingPress: MouseEvent | null = null;

/**
 * A closing dialog leaves the page to the next press at once. The second press
 * of a double press on its button is not one: whatever lies under the button,
 * such as another person's crown, must not get it. A press elsewhere, a later
 * one and the keyboard (no pointer detail) stay immediate.
 */
function ignoreSecondPress(event: MouseEvent): void {
  if (!_closingPress || event.detail === 0) return;
  const { timeStamp, clientX, clientY } = _closingPress;
  if (event.timeStamp - timeStamp >= STEP_SWAP_ACTION_GUARD_MS) {
    _closingPress = null;
    return;
  }
  if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > SECOND_PRESS_RADIUS_PX) {
    // The next press went elsewhere, so there is no double press left to wait for.
    _closingPress = null;
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
}

function guardPageFromSecondPress(press: MouseEvent): void {
  _closingPress = press;
  // Repeated calls keep the one listener. A double click resets a slider.
  window.addEventListener('click', ignoreSecondPress, true);
  window.addEventListener('dblclick', ignoreSecondPress, true);
}

// Relative offset (css/style.css) that keeps a stepped panel's top edge still.
const STEP_OFFSET_PROPERTY = '--dialog-step-offset';

/** Space above the field that a dialog scrolls to while the keyboard is open. */
const TYPED_FIELD_TOP_GAP_PX = 12;

/** The language list's check mark, so both selection lists read the same. */
function createChoiceCheck(): HTMLSpanElement {
  const check = document.createElement('span');
  check.className = 'dialog-choice-check';
  check.setAttribute('aria-hidden', 'true');
  check.appendChild(createSelectionCheckSvg());
  return check;
}

/**
 * Builds the hidden choice page right after the message. Each row is a native
 * radio (one Tab stop, arrow keys, checked state for assistive technology)
 * that is visually replaced by a selectable surface with an end-edge check.
 */
function createDialogChoiceStep(
  anchor: HTMLElement,
  config: NonNullable<DialogOptions['choiceStep']>,
  titleId: string,
): DialogChoiceState | null {
  if (config.options.length === 0) return null;
  const frame = document.createElement('div');
  frame.className = 'dialog-choice-frame';
  frame.hidden = true;
  const list = document.createElement('div');
  list.className = 'dialog-choice-list';
  list.setAttribute('role', 'radiogroup');
  // The page title asks the question, so it names the group.
  if (titleId) list.setAttribute('aria-labelledby', titleId);
  const radios: HTMLInputElement[] = [];
  const texts: Array<{ node: HTMLElement; text: DialogText }> = [];
  config.options.forEach((option, index) => {
    const row = document.createElement('label');
    row.className = 'dialog-choice-option';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.className = 'dialog-choice-radio';
    radio.name = config.name;
    radio.value = option.value;
    radio.checked = option.value === config.defaultValue;
    const surface = document.createElement('span');
    surface.className = 'dialog-choice-surface';
    // The radio reads the label and the detail by reference; hiding the
    // painted copy keeps a screen reader's browse mode from reading it twice.
    surface.setAttribute('aria-hidden', 'true');
    const copy = document.createElement('span');
    copy.className = 'dialog-choice-text';
    const label = document.createElement('span');
    label.className = 'dialog-choice-label';
    label.id = `dialog-choice-label-${index}`;
    // The wrapping <label> keeps the whole row clickable, but its text would
    // also fold the detail into the name. Name the radio by its label only;
    // the detail stays its description.
    radio.setAttribute('aria-labelledby', label.id);
    copy.appendChild(label);
    texts.push({ node: label, text: option.label });
    if (option.detail !== undefined) {
      const detail = document.createElement('span');
      detail.className = 'dialog-choice-detail';
      detail.id = `dialog-choice-detail-${index}`;
      radio.setAttribute('aria-describedby', detail.id);
      copy.appendChild(detail);
      texts.push({ node: detail, text: option.detail });
    }
    surface.append(copy, createChoiceCheck());
    row.append(radio, surface);
    list.appendChild(row);
    radios.push(radio);
  });
  if (!radios.some((radio) => radio.checked)) radios[0]!.checked = true;
  const edgeTop = document.createElement('span');
  edgeTop.className = 'dialog-choice-edge dialog-choice-edge-top';
  edgeTop.setAttribute('aria-hidden', 'true');
  const edgeBottom = document.createElement('span');
  edgeBottom.className = 'dialog-choice-edge dialog-choice-edge-bottom';
  edgeBottom.setAttribute('aria-hidden', 'true');
  frame.append(list, edgeTop, edgeBottom);
  anchor.after(frame);

  const refresh = () => {
    for (const { node, text } of texts) {
      node.textContent = dialogText(text);
      applyUserTextFontFallback(node, node.textContent);
    }
  };
  refresh();

  // Short landscape viewports scroll the list between the fixed title and
  // actions; fade whichever end has more options, as the language list does.
  const stopTrackingEdges = trackScrollEdges(list);

  const checked = () => radios.find((radio) => radio.checked) ?? null;
  return {
    frame,
    list,
    radios,
    value: () => checked()?.value,
    // A native radio group is one Tab stop: its checked radio.
    focusTarget: () => checked() ?? radios[0] ?? null,
    refresh,
    updateEdges: () => updateScrollEdges(list),
    destroy: () => {
      stopTrackingEdges();
      frame.remove();
    },
  };
}

function _openDialog(opts: DialogOptions | string, resolve: (result: DialogResult) => void): void {
  if (typeof opts === 'object' && opts?.signal?.aborted) {
    resolve({ action: 'superseded' });
    setManagedTimer('dialog-drain', drainDialogQueue, 0);
    return;
  }
  const overlay = document.getElementById('dialog-overlay');
  const titleEl = document.getElementById('dialog-title');
  const msgEl = document.getElementById('dialog-message');
  const okBtn = document.getElementById('btn-dialog-ok') as HTMLButtonElement | null;
  const secondaryBtn = document.getElementById('btn-dialog-secondary') as HTMLButtonElement | null;
  const linkBtn = document.getElementById('btn-dialog-link') as HTMLButtonElement | null;

  if (!overlay || !titleEl || !msgEl || !okBtn) {
    showToast(typeof opts === 'string' ? opts : dialogText(opts?.message) || t('common.info'));
    resolve({ action: 'fallback' });
    setManagedTimer('dialog-drain', drainDialogQueue, 0);
    return;
  }

  // The queue waits for an exit, so none should still play here. If one does,
  // it ends now and takes the previous dialog's look with it before the new
  // copy is written.
  finishOverlayExit(overlay);

  const o = typeof opts === 'object' && opts ? opts : { message: String(opts ?? '') };
  const title = dialogText(o.title) || t('common.info');
  const buttonText = dialogText(o.buttonText) || t('common.ok');
  const secondaryText = dialogText(o.secondaryText).trim();
  const hasSecondary = !!secondaryText;
  const defaultFocus = o.defaultFocus
    ? String(o.defaultFocus)
    : hasSecondary
      ? 'secondary'
      : 'primary';

  // These elements become runtime-owned once a dialog opens. Static bootstrap
  // translation keys must not overwrite custom copy when the i18n observer
  // translates a newly inserted element.
  titleEl.removeAttribute('data-i18n');
  okBtn.removeAttribute('data-i18n');
  secondaryBtn?.removeAttribute('data-i18n');
  titleEl.textContent = title;
  msgEl.hidden = false;
  // Keep the message separate so locale refresh never rebuilds the editor.
  const messageNode = document.createTextNode('');
  const sectionsEl = o.sections ? document.createElement('span') : null;
  msgEl.replaceChildren(messageNode, ...(sectionsEl ? [sectionsEl] : []));
  const renderMessage = () => {
    messageNode.textContent = dialogText(o.message);
    sectionsEl?.replaceChildren(
      ...(o.sections?.() ?? []).flatMap(({ heading, lines }, index) => {
        const strong = document.createElement('strong');
        strong.className = 'dialog-message-heading';
        strong.textContent = heading;
        const gap = index > 0 || messageNode.textContent ? '\n\n' : '';
        return [gap, strong, `\n${lines.join('\n')}`];
      }),
    );
    const text = `${messageNode.textContent}${sectionsEl?.textContent ?? ''}`;
    applyUserTextFontFallback(msgEl, text);
  };
  renderMessage();
  applyUserTextFontFallback(titleEl, title);

  // Input field support
  const inputCfg = typeof opts === 'object' && opts ? opts.inputField : undefined;
  const placeholder = dialogText(inputCfg?.placeholder);
  // A refusal the caller gave, of the opening value or a submitted one. It shows
  // until the first keystroke or a validator error replaces it, across
  // language changes.
  let shownRefusal: DialogText | null = null;
  // A screen reader reads the line under the field when its words change. An
  // error in the words that stand there already is read from this unseen one,
  // which ends in a space every second time so that its words change as well.
  let hintEcho: HTMLElement | null = null;
  // The value is being saved (`inputField.submit`).
  let submitting = false;
  if (inputCfg) {
    _dialogPreserveWhitespace = inputCfg.preserveWhitespace === true;
    const maxLen = inputCfg.maxLength || 0;
    const splitEvery = inputCfg.splitEvery || 0;
    if (maxLen > 0 && splitEvery > 0 && splitEvery < maxLen) {
      const group = document.createElement('div');
      group.className = 'dialog-input-split';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', placeholder || title);

      const inputs: HTMLInputElement[] = [];
      const separator = inputCfg.separator ?? '-';
      const initialDigits = (inputCfg.defaultValue || '').replace(/\D+/g, '').slice(0, maxLen);
      const distributeDigits = (digits: string, from = 0) => {
        let offset = 0;
        inputs.slice(from).forEach((input) => {
          input.value = digits.slice(offset, offset + splitEvery);
          offset += splitEvery;
        });
      };
      const focusByLength = (digits: string, from = 0) => {
        const index = Math.min(
          inputs.length - 1,
          from + Math.floor(Math.max(0, digits.length - 1) / splitEvery),
        );
        inputs[index]?.focus();
      };

      for (let offset = 0; offset < maxLen; offset += splitEvery) {
        const index = inputs.length;
        const size = Math.min(splitEvery, maxLen - offset);
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'dialog-input-segment';
        // The two segments form one logical PIN. Per-segment clear buttons
        // compete with four digits in a compact field and imply the wrong
        // clearing scope, so keep the group on its native editing controls.
        input.dataset.clearable = 'false';
        input.inputMode = inputCfg.inputMode || 'text';
        input.maxLength = size;
        if (inputCfg.pattern) input.pattern = inputCfg.pattern;
        if (inputCfg.autocomplete) input.setAttribute('autocomplete', inputCfg.autocomplete);
        input.setAttribute('aria-label', `${placeholder || title} ${index + 1}`);

        input.addEventListener('beforeinput', (e) => {
          if (e.inputType === 'insertCompositionText') return;
          if (inputCfg.inputMode === 'numeric' && e.data && /\D/.test(toAsciiDigits(e.data))) {
            e.preventDefault();
          }
        });
        const keepDigits = () => {
          const digits = keepDigitsInField(input, size);
          if (digits.length >= size) inputs[index + 1]?.focus();
        };
        input.addEventListener('input', (e) => {
          // Rewriting text an IME still composes breaks it off.
          if (isInputOutsideComposition(e)) keepDigits();
        });
        input.addEventListener('compositionend', keepDigits);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Backspace' && input.value.length === 0 && index > 0) {
            e.preventDefault();
            inputs[index - 1]?.focus();
          }
        });
        input.addEventListener('paste', (e) => {
          e.preventDefault();
          const digits = toAsciiDigits(e.clipboardData?.getData('text/plain') || '')
            .replace(/\D+/g, '')
            .slice(0, maxLen);
          if (!digits) return;
          if (digits.length === maxLen) {
            distributeDigits(digits);
            focusByLength(digits);
          } else {
            // A part goes in at the caret. What this segment cannot hold runs
            // on into the next ones, and digits it does not replace stay.
            const start = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? start;
            const before = input.value.slice(0, start);
            if (input.value.length - (end - start) + digits.length <= size) {
              input.setRangeText(digits, start, end, 'end');
            } else {
              const later = inputs.slice(index + 1).map((segment) => segment.value);
              const after = input.value.slice(end) + later.join('');
              const room = maxLen - index * splitEvery - before.length - after.length;
              const head = before + digits.slice(0, room);
              distributeDigits(head + after, index);
              focusByLength(head, index);
            }
          }
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });

        inputs.push(input);
        group.appendChild(input);
        if (offset + size < maxLen) {
          const sep = document.createElement('span');
          sep.className = 'dialog-input-separator';
          sep.textContent = separator;
          group.appendChild(sep);
        }
      }

      if (initialDigits) distributeDigits(initialDigits);

      msgEl.appendChild(group);
      _dialogInput = group;
      _dialogInputFocusTarget = inputs[0] || group;
      _dialogInputValueGetter = () => inputs.map((input) => input.value).join('');
    } else {
      const input = document.createElement('div');
      input.contentEditable = 'true';
      input.className = 'dialog-input';
      input.dir = 'auto';
      input.setAttribute('role', 'textbox');
      input.setAttribute('aria-label', placeholder || title);
      input.setAttribute('enterkeyhint', 'done');
      if (placeholder) input.setAttribute('data-placeholder', placeholder);
      if (inputCfg.inputMode) input.setAttribute('inputmode', inputCfg.inputMode);
      if (inputCfg.pattern) input.setAttribute('pattern', inputCfg.pattern);
      if (inputCfg.autocomplete) input.setAttribute('autocomplete', inputCfg.autocomplete);
      // A name is no dictionary word, so nothing may correct or underline it.
      input.setAttribute('autocorrect', 'off');
      input.setAttribute('spellcheck', 'false');
      if (inputCfg.defaultValue) input.textContent = inputCfg.defaultValue;
      applyUserTextFontFallback(input, inputCfg.defaultValue || '');
      const readPlainText = (data: DataTransfer | null): string => {
        const text = toSingleLineText(data?.getData('text/plain') || '');
        return maxLen ? text.slice(0, maxLen) : text;
      };
      input.addEventListener('paste', (e) => {
        e.preventDefault();
        document.execCommand('insertText', false, readPlainText(e.clipboardData));
      });
      bindPlainTextDrop(input, readPlainText);
      // Stray-<br> placeholder restore — shared helper, see dom.ts.
      input.addEventListener('input', (e) => {
        normalizeEmptyContentEditable(input, e);
        applyUserTextFontFallback(input, input.textContent || '');
      });
      refuseTextFormatting(input);
      if (maxLen) {
        input.addEventListener('beforeinput', (e) => {
          if (e.inputType === 'insertCompositionText') return; // Don't break IME
          const current = (input.textContent || '').length;
          const sel = window.getSelection();
          const selectedLen = sel && sel.rangeCount ? sel.toString().length : 0;
          if (e.data && current - selectedLen + e.data.length > maxLen) e.preventDefault();
        });
      }
      msgEl.appendChild(input);
      _dialogInput = input;
      _dialogInputFocusTarget = input;
      _dialogInputValueGetter = () => input.textContent || '';
    }

    const hint = document.createElement('div');
    hint.id = 'dialog-input-hint';
    hint.className = 'dialog-hint';
    hint.setAttribute('aria-live', 'polite');
    hint.setAttribute('aria-atomic', 'true');
    const initialError = dialogText(inputCfg.initialError);
    hint.textContent = initialError || dialogText(inputCfg.hint);
    applyUserTextFontFallback(hint, hint.textContent);
    msgEl.appendChild(hint);
    hintEcho = document.createElement('span');
    hintEcho.className = 'sr-only';
    hintEcho.setAttribute('aria-live', 'polite');
    hintEcho.setAttribute('aria-atomic', 'true');
    msgEl.appendChild(hintEcho);
    _dialogInput?.setAttribute('aria-describedby', hint.id);
    _dialogInput
      ?.querySelectorAll<HTMLElement>('input, [role="textbox"]')
      .forEach((input) => input.setAttribute('aria-describedby', hint.id));
    setDialogInputInvalid(false);
    if (initialError) {
      // A refusal of the opening value: the red line and the invalid field,
      // without the shake a refused submit gets.
      hint.classList.add('error');
      _dialogInput?.classList.add('invalid');
      setDialogInputInvalid(true);
      shownRefusal = inputCfg.initialError ?? null;
    }
    _dialogHint = hint;
    _dialogHintDefault = dialogText(inputCfg.hint);
    _dialogValidator = inputCfg.validator || null;
  } else {
    _dialogInput = null;
    _dialogInputFocusTarget = null;
    _dialogInputValueGetter = null;
    _dialogHint = null;
    _dialogValidator = null;
    _dialogHintDefault = '';
    _dialogPreserveWhitespace = false;
  }

  const stepCfg = typeof opts === 'object' && opts ? opts.choiceStep : undefined;
  const choice = stepCfg ? createDialogChoiceStep(msgEl, stepCfg, titleEl.id) : null;
  _dialogChoice = choice;
  let choicePageShown = false;
  // The choice page has no message, so it drops the description while shown.
  const dialogPanel = msgEl.closest<HTMLElement>('[role="dialog"]');
  dialogPanel?.setAttribute('aria-describedby', msgEl.id);

  okBtn.textContent = buttonText;
  // Set the tone before the overlay shows. Showing it makes a focused
  // main-app button inert, and the focus move computes the newly shown
  // primary action's style; a tone added after that would run the danger
  // background transition from the blue primary for its first 180 ms.
  okBtn.classList.toggle('dialog-danger', o.tone === 'danger');

  if (secondaryBtn) {
    // The static markup uses the HTML5 `hidden` attribute to avoid inline
    // styles. User-agent CSS resolves `[hidden] { display: none }`, so a
    // bare `style.display = ''` doesn't show the button — the attribute is
    // still on. Toggle the property directly; that removes the attribute and
    // also clears any stale inline display from earlier dialogs.
    secondaryBtn.hidden = !hasSecondary;
    if (hasSecondary) {
      secondaryBtn.textContent = secondaryText;
    }
  }

  const linkText = choice ? '' : dialogText(o.linkText).trim();
  const hasLink = !!linkText && !!linkBtn;
  if (linkBtn) {
    linkBtn.hidden = !hasLink;
    linkBtn.textContent = linkText;
  }

  const prevFocus = document.activeElement;

  overlay.classList.add('show');
  overlay.setAttribute('aria-hidden', 'false');
  syncOverlayState('dialog-overlay');

  const cleanup: (() => void)[] = [];
  const afterExit: (() => void)[] = [];
  if (o.tone === 'danger') {
    // Runs once the exit has settled and the overlay is hidden, so the
    // closing dialog keeps its tone and the removal runs no transition.
    afterExit.push(() => okBtn.classList.remove('dialog-danger'));
  }
  // Without a field, the copy is what scrolls on a short screen, and every
  // opening starts at the title and the first line (css/style.css).
  const copyScrolls = !inputCfg && !choice;
  const reading = o.contentLayout === 'reading' && copyScrolls;
  if (copyScrolls) {
    overlay.classList.add('dialog-copy-scroll');
    msgEl.scrollTop = 0;
    if (dialogPanel) dialogPanel.scrollTop = 0;
    // A closed dialog takes no Tab stop, though its copy is still on screen.
    cleanup.push(() => msgEl.removeAttribute('tabindex'));
    afterExit.push(() => overlay.classList.remove('dialog-copy-scroll'));
  }
  if (reading) {
    overlay.classList.add('dialog-reading');
    if (o.messageDirection) msgEl.dir = o.messageDirection;
    msgEl.tabIndex = 0;
    afterExit.push(() => {
      overlay.classList.remove('dialog-reading');
      msgEl.removeAttribute('dir');
    });
  }
  if (hasLink && linkBtn) {
    // The link takes the dialog's bottom inset from the action row.
    overlay.classList.add('dialog-with-link');
    afterExit.push(() => {
      overlay.classList.remove('dialog-with-link');
      linkBtn.hidden = true;
    });
  }
  const on = (target: EventTarget | null, type: string, handler: EventListener) => {
    if (!target) return;
    target.addEventListener(type, handler);
    cleanup.push(() => {
      try {
        target.removeEventListener(type, handler);
      } catch {
        /* ignore */
      }
    });
  };

  _dialogActive = { resolve, prevFocus, cleanup, afterExit };

  // The centred panel would re-centre when the taller choice page replaces
  // the first page, moving the title up. Keep its top edge where the first
  // page put it instead, so the title stays in place and the page grows
  // downwards; where the viewport is too short for that, move up only as far
  // as needed to keep the whole panel inside the overlay. A resize or locale
  // change re-centres it, and the next swap anchors again.
  let stepAnchorTop: number | null = null;
  const resetStepOffset = () => {
    stepAnchorTop = null;
    dialogPanel?.style.removeProperty(STEP_OFFSET_PROPERTY);
  };
  const anchorStepPanel = () => {
    // Layout offsets, not client rects: the slide-in transform may still run.
    if (dialogPanel && stepAnchorTop === null) stepAnchorTop = dialogPanel.offsetTop;
  };
  const alignStepPanel = () => {
    if (!dialogPanel || stepAnchorTop === null) return;
    // The page that just came in can need more of a low screen, or less.
    fitWindow(overlay);
    dialogPanel.style.removeProperty(STEP_OFFSET_PROPERTY);
    const overlayStyle = getComputedStyle(overlay);
    const minTop = parseFloat(overlayStyle.paddingTop) || 0;
    const maxTop =
      overlay.clientHeight -
      (parseFloat(overlayStyle.paddingBottom) || 0) -
      dialogPanel.offsetHeight;
    const top = Math.min(Math.max(stepAnchorTop, minTop), Math.max(minTop, maxTop));
    const offset = Math.round(top - dialogPanel.offsetTop);
    if (offset !== 0) dialogPanel.style.setProperty(STEP_OFFSET_PROPERTY, `${offset}px`);
  };

  if (choice) {
    // Both pages share the short-viewport spacing, so the title keeps its
    // offset inside the panel. A dialog closed from the choice page leaves
    // on that page, at its offset.
    overlay.classList.add('dialog-stepped');
    afterExit.push(() => {
      overlay.classList.remove('dialog-stepped');
      resetStepOffset();
      choice.destroy();
      msgEl.hidden = false;
      dialogPanel?.setAttribute('aria-describedby', msgEl.id);
    });
    on(window, 'resize', resetStepOffset);
    // The keyboard closing between the pages moves the panel as well.
    on(window.visualViewport, 'resize', resetStepOffset);
  }

  // With the keyboard open a sideways phone leaves less height than the
  // dialog needs, so the panel scrolls inside. Each time it is resized, put the
  // field being typed in at its top, with the line and buttons that follow it.
  const revealTypedField = () => {
    const field = _dialogInput;
    if (!dialogPanel || !field?.contains(document.activeElement)) return;
    if (!document.documentElement.classList.contains('keyboard-open')) return;
    if (dialogPanel.scrollHeight <= dialogPanel.clientHeight + 1) return;
    dialogPanel.scrollTop +=
      viewportLengthToBodyCssPixels(
        field.getBoundingClientRect().top - dialogPanel.getBoundingClientRect().top,
      ) - TYPED_FIELD_TOP_GAP_PX;
  };
  if (dialogPanel && inputCfg && typeof ResizeObserver === 'function') {
    const panelResizeObserver = new ResizeObserver(revealTypedField);
    panelResizeObserver.observe(dialogPanel);
    cleanup.push(() => panelResizeObserver.disconnect());
  }

  // The choice page swaps the title and both actions in place; the first
  // page keeps the caller's copy.
  const pageTitle = () =>
    choicePageShown && stepCfg
      ? dialogText(stepCfg.title)
      : dialogText(o.title) || t('common.info');
  const pagePrimaryText = () =>
    (choicePageShown && stepCfg ? dialogText(stepCfg.buttonText) : dialogText(o.buttonText)) ||
    t('common.ok');
  const pageSecondaryText = () =>
    (choicePageShown && stepCfg
      ? dialogText(stepCfg.backText)
      : dialogText(o.secondaryText)
    ).trim();
  const secondaryShown = () => !!secondaryBtn && !secondaryBtn.hidden;
  const applyPageCopy = () => {
    const currentTitle = pageTitle();
    titleEl.textContent = currentTitle;
    applyUserTextFontFallback(titleEl, currentTitle);
    okBtn.textContent = pagePrimaryText();
    if (secondaryBtn) {
      const currentSecondary = pageSecondaryText();
      secondaryBtn.hidden = !currentSecondary;
      if (currentSecondary) secondaryBtn.textContent = currentSecondary;
    }
    if (hasLink && linkBtn) linkBtn.textContent = dialogText(o.linkText).trim() || linkText;
  };

  const refreshCopy = () => {
    applyPageCopy();
    const inputTitle = dialogText(o.title) || t('common.info');
    renderMessage();
    if (_dialogInput && inputCfg) {
      const currentPlaceholder = dialogText(inputCfg.placeholder);
      _dialogInput.setAttribute('aria-label', currentPlaceholder || inputTitle);
      if (_dialogInput.classList.contains('dialog-input')) {
        if (currentPlaceholder) _dialogInput.setAttribute('data-placeholder', currentPlaceholder);
        else _dialogInput.removeAttribute('data-placeholder');
      }
      _dialogInput.querySelectorAll('.dialog-input-segment').forEach((input, index) => {
        input.setAttribute('aria-label', `${currentPlaceholder || inputTitle} ${index + 1}`);
      });
      _dialogHintDefault = dialogText(inputCfg.hint);
      hintEcho?.replaceChildren();
      if (_dialogHint) {
        const rawValue = _dialogInputValueGetter?.() || '';
        const value = _dialogPreserveWhitespace ? rawValue : rawValue.trim();
        const shownError = !_dialogHint.classList.contains('error')
          ? null
          : shownRefusal
            ? dialogText(shownRefusal)
            : _dialogValidator?.(value);
        _dialogHint.textContent = submitting ? t('common.wait') : shownError || _dialogHintDefault;
        applyUserTextFontFallback(_dialogHint, _dialogHint.textContent);
      }
    }
    if (choice) {
      choice.refresh();
      resetStepOffset();
      choice.updateEdges();
    }
  };
  cleanup.push(bus.on('i18n:changed', refreshCopy));
  if (o.refreshOn) cleanup.push(o.refreshOn(refreshCopy));
  if (o.signal) {
    on(o.signal, 'abort', () => {
      if (_dialogActive?.resolve === resolve) closeDialog('superseded');
    });
  }

  const showInputError = (error: string) => {
    if (_dialogHint) {
      if (_dialogHint.textContent !== error) {
        hintEcho?.replaceChildren();
        _dialogHint.textContent = error;
      } else if (hintEcho) {
        hintEcho.textContent = hintEcho.textContent === error ? `${error}\u00a0` : error;
      }
      applyUserTextFontFallback(_dialogHint, error);
      _dialogHint.classList.add('error');
    }
    _dialogInput?.classList.add('invalid');
    setDialogInputInvalid(true);
  };

  const validateInput = (): boolean => {
    if (!_dialogValidator || !_dialogInput) return true;
    const rawValue = _dialogInputValueGetter
      ? _dialogInputValueGetter()
      : _dialogInput.textContent || '';
    const val = _dialogPreserveWhitespace ? rawValue : rawValue.trim();
    const error = _dialogValidator(val);
    if (!error) return true;
    shownRefusal = null;
    showInputError(error);
    _dialogInput.classList.remove('shake');
    // Force reflow to restart animation
    void _dialogInput.offsetWidth;
    _dialogInput.classList.add('shake');
    _dialogInput.addEventListener(
      'animationend',
      () => {
        _dialogInput?.classList.remove('shake');
      },
      { once: true },
    );
    return false;
  };

  let pageSwappedAt = Number.NEGATIVE_INFINITY;
  const justSwappedPage = () =>
    choice !== null && Date.now() - pageSwappedAt < STEP_SWAP_ACTION_GUARD_MS;

  const resetPageScroll = () => {
    (dialogPanel ?? overlay).scrollTop = 0;
    if (choice) choice.list.scrollTop = 0;
  };

  // The checked row takes focus. Whether it shows a ring is the input owner's
  // answer (src/ui/hover-pointer.ts): none after a tap or click on Next, even
  // where iOS keeps focus-visible from the PIN field, and a ring for a person
  // navigating by keyboard.
  const showChoicePage = () => {
    if (!choice) return;
    choicePageShown = true;
    pageSwappedAt = Date.now();
    anchorStepPanel();
    msgEl.hidden = true;
    choice.frame.hidden = false;
    dialogPanel?.removeAttribute('aria-describedby');
    applyPageCopy();
    alignStepPanel();
    resetPageScroll();
    choice.updateEdges();
    choice.focusTarget()?.focus();
  };

  const showInputPage = () => {
    if (!choice) return;
    choicePageShown = false;
    pageSwappedAt = Date.now();
    choice.frame.hidden = true;
    msgEl.hidden = false;
    dialogPanel?.setAttribute('aria-describedby', msgEl.id);
    applyPageCopy();
    alignStepPanel();
    resetPageScroll();
    const target = (_dialogInputFocusTarget || _dialogInput || okBtn) as HTMLElement;
    target.focus({ preventScroll: true });
  };

  /** Focuses the field with its whole value selected. */
  const focusInputField = () => {
    const focusTarget = _dialogInputFocusTarget || _dialogInput;
    if (!focusTarget || !_dialogInput) return;
    focusTarget.focus({ preventScroll: false, focusVisible: false } as FocusOptions);
    if (focusTarget instanceof HTMLInputElement) {
      focusTarget.select();
    } else {
      // Select all text in contenteditable
      const sel = window.getSelection();
      if (sel && _dialogInput.textContent) {
        const range = document.createRange();
        range.selectNodeContents(_dialogInput);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  };

  /** Locks the whole dialog while `action`, the pressed button, is at work. */
  const setSubmitting = (value: boolean, action: HTMLButtonElement = okBtn) => {
    submitting = value;
    okBtn.disabled = value;
    if (secondaryBtn) secondaryBtn.disabled = value;
    if (linkBtn) linkBtn.disabled = value;
    if (value) {
      action.setAttribute('aria-busy', 'true');
      _dialogInput?.setAttribute('aria-readonly', 'true');
    } else {
      okBtn.removeAttribute('aria-busy');
      linkBtn?.removeAttribute('aria-busy');
      _dialogInput?.removeAttribute('aria-readonly');
    }
  };

  /** Writes the line under the field, where the dialog has one. */
  const writeHint = (text: string) => {
    if (!_dialogHint) return;
    _dialogHint.textContent = text;
    applyUserTextFontFallback(_dialogHint, text);
  };

  const submitInput = async (submit: (value: string) => Promise<DialogText | null>) => {
    const rawValue = _dialogInputValueGetter?.() || '';
    const typing = !!_dialogInput?.contains(document.activeElement);
    clearInputError();
    setSubmitting(true);
    writeHint(t('common.wait'));
    const refusal = await submit(_dialogPreserveWhitespace ? rawValue : rawValue.trim());
    // An abort can have closed this dialog, and another can be open by now.
    if (_dialogActive?.resolve !== resolve) return;
    if (refusal === null) {
      closeDialog('ok');
      return;
    }
    setSubmitting(false);
    shownRefusal = refusal;
    showInputError(dialogText(refusal));
    // The locked button lost the focus. A field that still has it keeps its caret.
    if (!typing) focusInputField();
  };

  const submitLink = async (button: HTMLButtonElement, submit: () => Promise<boolean>) => {
    clearInputError();
    setSubmitting(true, button);
    writeHint(t('common.wait'));
    const finished = await submit();
    // The work itself can close the dialog through its signal, and another can
    // be open by now.
    if (_dialogActive?.resolve !== resolve) return;
    if (finished) {
      closeDialog('link');
      return;
    }
    // The locked link lost the focus. Someone who went to the field meanwhile
    // stays there: the next Enter is for the name.
    const focusLost = isFocusLost();
    setSubmitting(false);
    writeHint(_dialogHintDefault);
    if (focusLost) button.focus({ preventScroll: true });
  };

  const activatePrimary = () => {
    if (submitting || justSwappedPage()) return;
    if (!choicePageShown && !validateInput()) return;
    if (choice && !choicePageShown) {
      showChoicePage();
      return;
    }
    try {
      o.onPrimaryActivation?.();
    } catch (error) {
      // Activation hooks prime optional browser capabilities. A browser API
      // failure must not trap the user in an otherwise valid dialog.
      log.debug('[Dialog] Primary activation hook failed:', error);
    }
    if (inputCfg?.submit) {
      submitInput(inputCfg.submit).catch((error) => {
        // Never keep a person in a locked dialog.
        log.warn('[Dialog] Saving the typed value failed:', error);
        if (_dialogActive?.resolve === resolve) closeDialog('close');
      });
      return;
    }
    closeDialog('ok');
  };

  const clearInputError = () => {
    shownRefusal = null;
    hintEcho?.replaceChildren();
    if (_dialogHint && _dialogHint.classList.contains('error')) {
      _dialogHint.textContent = _dialogHintDefault;
      applyUserTextFontFallback(_dialogHint, _dialogHintDefault);
      _dialogHint.classList.remove('error');
    }
    _dialogInput?.classList.remove('invalid');
    setDialogInputInvalid(false);
  };

  // Clear error on input change
  if (_dialogInput) {
    on(_dialogInput, 'input', () => {
      if (!submitting) clearInputError();
    });
    // The value on its way is the one that was accepted. The field keeps the
    // focus, so the keyboard does not leave and return while it is saved.
    on(_dialogInput, 'beforeinput', (e) => {
      if (submitting) e.preventDefault();
    });
  }
  if (inputCfg?.submit || o.linkSubmit) {
    // The closing panel keeps the locked look until its exit settles.
    afterExit.push(() => setSubmitting(false));
  }

  const done = (action: string) => closeDialog(action);
  const activateSecondary = () => {
    if (justSwappedPage()) return;
    if (choicePageShown) {
      showInputPage();
      return;
    }
    done('secondary');
  };
  const activateLink = () => {
    if (submitting) return;
    try {
      o.onLinkActivation?.();
    } catch (error) {
      log.debug('[Dialog] Link activation hook failed:', error);
    }
    if (o.linkSubmit && linkBtn) {
      submitLink(linkBtn, o.linkSubmit).catch((error) => {
        // Never keep a person in a locked dialog.
        log.warn('[Dialog] The link action failed:', error);
        if (_dialogActive?.resolve === resolve) closeDialog('close');
      });
      return;
    }
    done('link');
  };

  // History Back is a cancel, never a button: no activation hook runs, and
  // callers see `back`. The choice page steps back to the first page first.
  // Escape takes the same path through dom.ts's one Escape listener (owner
  // decision 2026-10-28).
  const backListener = new AbortController();
  cleanup.push(() => backListener.abort());
  onWindowBack(
    overlay,
    () => {
      if (o.closeOnBack === false || submitting) return true;
      if (choicePageShown) showInputPage();
      else done('back');
      return true;
    },
    backListener.signal,
  );

  if (choice) {
    // The taller choice page moves the actions down, so the second press of a
    // double press on Next can land on a row instead of OK. Keep the default
    // then. Arrow keys fire clicks with no pointer detail; they stay immediate.
    on(choice.list, 'click', (e) => {
      if (justSwappedPage() && (e as MouseEvent).detail > 0) e.preventDefault();
    });
  }
  const press = (activate: () => void) => (e: Event) => {
    activate();
    // Work the press started can close the dialog before the second press comes.
    const closing = submitting || _dialogActive?.resolve !== resolve;
    if (closing && (e as MouseEvent).detail > 0) guardPageFromSecondPress(e as MouseEvent);
  };
  on(okBtn, 'click', press(activatePrimary));
  if ((hasSecondary || choice) && secondaryBtn) {
    on(secondaryBtn, 'click', press(activateSecondary));
  }
  if (hasLink && linkBtn) on(linkBtn, 'click', press(activateLink));

  // Enter key on input confirms dialog (with validation)
  if (_dialogInput) {
    on(_dialogInput, 'keydown', (e) => {
      const ke = e as KeyboardEvent;
      if (ke.isComposing || ke.keyCode === 229) return;
      if (ke.key === 'Enter') {
        ke.preventDefault();
        // A held Enter must not run on into the next page's OK.
        if (choice && ke.repeat) return;
        activatePrimary();
      }
    });
  }

  on(window, 'keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.defaultPrevented || overlay.hasAttribute('inert')) return;
    if (ke.isComposing || ke.keyCode === 229) return;

    if (ke.key === 'Enter') {
      if (choice && ke.repeat) {
        ke.preventDefault();
        return;
      }
      const focused = document.activeElement;
      if (
        choicePageShown &&
        choice &&
        focused instanceof HTMLInputElement &&
        choice.radios.includes(focused)
      ) {
        // A radio has no Enter behavior of its own: confirm the choice.
        ke.preventDefault();
        activatePrimary();
      } else if (focused === okBtn && !okBtn.disabled) {
        ke.preventDefault();
        activatePrimary();
      } else if (
        secondaryShown() &&
        secondaryBtn &&
        focused === secondaryBtn &&
        !secondaryBtn.disabled
      ) {
        ke.preventDefault();
        activateSecondary();
      } else if (hasLink && focused === linkBtn) {
        ke.preventDefault();
        activateLink();
      }
      return;
    }

    if (ke.key === 'Tab') {
      const secondary = secondaryShown() ? secondaryBtn : null;
      const actionButtons = [secondary, okBtn];
      if (hasLink) actionButtons.push(linkBtn);
      const pageTarget =
        choicePageShown && choice
          ? choice.focusTarget()
          : copyScrolls
            ? reading || syncScrollTabStop(msgEl)
              ? msgEl
              : null
            : ((_dialogInputFocusTarget || _dialogInput) as HTMLElement | null);
      const focusables = [pageTarget, ...actionButtons].filter(
        (x): x is HTMLElement =>
          x != null && x.offsetParent !== null && !(x instanceof HTMLButtonElement && x.disabled),
      );
      if (focusables.length > 0) wrapFocusWithin(ke, focusables, overlay);
    }
  });

  // The default focus below runs in a later task. A keyboard user can have
  // moved inside the dialog before it runs (a busy main thread delays it
  // past a first Tab); that place is kept. A focus still where it was when
  // the dialog opened, or one that left the dialog, takes the default.
  const focusedAtOpen = document.activeElement;
  setManagedTimer(
    'dialog-focus',
    () => {
      if (_dialogActive?.resolve !== resolve) return;
      const active = document.activeElement;
      if (active !== focusedAtOpen && active instanceof HTMLElement && overlay.contains(active)) {
        return;
      }
      try {
        if (_dialogInput) {
          focusInputField();
        } else if (reading) {
          msgEl.focus({ preventScroll: true });
        } else {
          const pick =
            defaultFocus === 'secondary' && hasSecondary && secondaryBtn ? secondaryBtn : okBtn;
          // Where even the actions do not fit, the dialog still opens at its
          // title. A person navigating by keyboard sees the button Enter presses.
          (pick || okBtn)!.focus({ preventScroll: !isKeyboardNavigation() });
        }
      } catch {
        /* ignore */
      }
    },
    0,
  );
}

// ─── Public API ──────────────────────────────────────────────────

export function showDialog(opts: DialogOptions | string = {}): Promise<DialogResult> {
  return new Promise((resolve) => {
    _dialogQueue.push({ opts, resolve });
    drainDialogQueue();
  });
}
