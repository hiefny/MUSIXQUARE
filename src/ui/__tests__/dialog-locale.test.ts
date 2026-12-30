/** @vitest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '../../core/events.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { getLanguageMode, setLanguageMode, t } from '../../i18n/index.ts';
import { showDialog, closeDialog } from '../dialog.ts';

let language: ReturnType<typeof getLanguageMode>;
// Korean is a lazy dictionary; once loaded, switching to it is synchronous.
beforeAll(async () => {
  setLanguageMode('ko');
  await vi.dynamicImportSettled();
  setLanguageMode('en');
});

beforeEach(() => {
  closeDialog();
  clearAllManagedTimers();
  bus.clear();
  language = getLanguageMode();
  document.body.innerHTML =
    '<div id="dialog-overlay"><div role="dialog"><h2 id="dialog-title"></h2><div id="dialog-message"></div><div class="dialog-actions"><button id="btn-dialog-secondary"></button><button id="btn-dialog-ok"></button></div><button id="btn-dialog-link" hidden></button></div></div>';
  setLanguageMode('en');
});
afterEach(() => {
  closeDialog();
  clearAllManagedTimers();
  setLanguageMode(language);
  bus.clear();
});

describe('dialog locale lifetime', () => {
  it('refreshes opted-in copy and existing validation without rebuilding the focused draft', async () => {
    const listeners = bus.debug()['i18n:changed'] || 0;
    const pending = showDialog({
      title: () => t('account.nickname_title'),
      message: () => t('account.nickname_message'),
      buttonText: () => t('common.ok'),
      secondaryText: () => t('common.later'),
      inputField: {
        placeholder: () => t('account.nickname_placeholder'),
        hint: () => t('account.nickname_hint'),
        validator: () => t('account.nickname_required'),
      },
    });
    const input = document.querySelector<HTMLElement>('.dialog-input')!;
    // jsdom does not make contentEditable elements natively focusable.
    input.tabIndex = 0;
    input.textContent = 'Keep {{title}}';
    input.focus();
    document.getElementById('btn-dialog-ok')!.click();
    setLanguageMode('ko');
    expect(document.getElementById('dialog-title')?.textContent).toBe(t('account.nickname_title'));
    expect(document.getElementById('dialog-message')?.firstChild?.textContent).toBe(
      t('account.nickname_message'),
    );
    expect(document.getElementById('btn-dialog-ok')?.textContent).toBe(t('common.ok'));
    expect(document.getElementById('btn-dialog-secondary')?.textContent).toBe(t('common.later'));
    expect(input.getAttribute('data-placeholder')).toBe(t('account.nickname_placeholder'));
    expect(input.getAttribute('aria-label')).toBe(t('account.nickname_placeholder'));
    expect(document.getElementById('dialog-input-hint')?.textContent).toBe(
      t('account.nickname_required'),
    );
    expect(document.querySelector('.dialog-input')).toBe(input);
    expect(input.textContent).toBe('Keep {{title}}');
    expect(document.activeElement).toBe(input);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById('dialog-input-hint')?.textContent).toBe(
      t('account.nickname_hint'),
    );
    closeDialog('secondary');
    expect(await pending).toMatchObject({ action: 'secondary', inputValue: 'Keep {{title}}' });
    expect(bus.debug()['i18n:changed'] || 0).toBe(listeners);
  });

  // Owner decision 2026-11-03: a server refusal shown under the field (a
  // taken nickname, a refused PIN) stays until the next keystroke. A language
  // change re-reads it; it must not fall back to the hint, which the
  // validator passes for a refused nickname, or to the validator's own
  // message, which an empty PIN would get.
  it('keeps a refusal under the field across a language change until the next keystroke', async () => {
    const pending = showDialog({
      title: () => t('account.nickname_title'),
      inputField: {
        defaultValue: 'Studio3',
        hint: () => t('account.nickname_hint'),
        initialError: () => t('account.nickname_taken'),
        validator: () => null,
      },
    });
    const input = document.querySelector<HTMLElement>('.dialog-input')!;
    const hint = document.getElementById('dialog-input-hint')!;
    const english = t('account.nickname_taken');
    expect(hint.textContent).toBe(english);
    setLanguageMode('ko');
    expect(hint.textContent).toBe(t('account.nickname_taken'));
    expect(hint.textContent).not.toBe(english);
    expect(hint.classList.contains('error')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(hint.textContent).toBe(t('account.nickname_hint'));
    expect(hint.classList.contains('error')).toBe(false);
    closeDialog('secondary');
    await pending;
  });

  it('keeps a refused PIN under the empty boxes across a language change', async () => {
    const pending = showDialog({
      title: () => t('dialog.room_password_title'),
      message: () => t('dialog.room_password_msg'),
      inputField: {
        placeholder: () => t('dialog.room_password_placeholder'),
        maxLength: 8,
        splitEvery: 4,
        initialError: () => t('dialog.room_password_retry_msg'),
        validator: (value) => (/^\d{8}$/.test(value) ? null : t('connect.room_password_invalid')),
      },
    });
    const hint = document.getElementById('dialog-input-hint')!;
    setLanguageMode('ko');
    expect(hint.textContent).toBe(t('dialog.room_password_retry_msg'));
    expect(hint.classList.contains('error')).toBe(true);
    expect(document.getElementById('dialog-message')?.firstChild?.textContent).toBe(
      t('dialog.room_password_msg'),
    );
    closeDialog('secondary');
    await pending;
  });

  it('preserves literal custom copy, including text equal to a translation', async () => {
    const originalTitle = t('account.nickname_title');
    const pending = showDialog({
      title: originalTitle,
      message: 'Account Alpha',
      buttonText: 'Continue Alpha',
      secondaryText: 'Account Beta',
      inputField: { placeholder: 'Literal placeholder', hint: 'Literal hint' },
    });
    setLanguageMode('ko');
    expect(document.getElementById('dialog-title')?.textContent).toBe(originalTitle);
    expect(document.getElementById('dialog-message')?.firstChild?.textContent).toBe(
      'Account Alpha',
    );
    expect(document.getElementById('btn-dialog-ok')?.textContent).toBe('Continue Alpha');
    expect(document.getElementById('btn-dialog-secondary')?.textContent).toBe('Account Beta');
    expect(document.querySelector('.dialog-input')?.getAttribute('data-placeholder')).toBe(
      'Literal placeholder',
    );
    expect(document.getElementById('dialog-input-hint')?.textContent).toBe('Literal hint');
    closeDialog();
    await pending;
  });

  it('sets each reason a blank line below the question and re-reads them all with the locale', async () => {
    const pending = showDialog({
      title: () => t('dialog.file_drop.title'),
      message: () => t('dialog.file_drop.supported_message', { count: 2 }),
      sections: () => [
        { heading: t('dialog.files_not_added.unsupported'), lines: ['cover.png', 'notes.pdf'] },
        { heading: t('dialog.files_not_added.folder'), lines: ['Album'] },
      ],
    });
    const shown = () => document.getElementById('dialog-message')!.textContent;
    const expected = () =>
      [
        t('dialog.file_drop.supported_message', { count: 2 }),
        '',
        t('dialog.files_not_added.unsupported'),
        'cover.png',
        'notes.pdf',
        '',
        t('dialog.files_not_added.folder'),
        'Album',
      ].join('\n');
    const english = shown();
    expect(english).toBe(expected());
    setLanguageMode('ko');
    expect(shown()).toBe(expected());
    expect(shown()).not.toBe(english);
    closeDialog('secondary');
    await pending;
  });

  it('refreshes the link under the pair with the locale', async () => {
    const pending = showDialog({
      title: () => t('pro.activation_account_title'),
      buttonText: () => t('pro.activation_account_continue'),
      secondaryText: () => t('common.cancel'),
      linkText: () => t('pro.activation_account_switch'),
    });
    const link = document.getElementById('btn-dialog-link')!;
    expect(link.textContent).toBe(t('pro.activation_account_switch'));
    setLanguageMode('ko');
    expect(link.textContent).toBe(t('pro.activation_account_switch'));
    expect(link.textContent).not.toBe('Another account');
    expect(link.hidden).toBe(false);
    closeDialog('secondary');
    await expect(pending).resolves.toEqual({ action: 'secondary' });
  });

  it('re-reads callback copy when its refreshOn subscription fires, until it closes', async () => {
    let roomEntered = false;
    const refreshes = new Set<() => void>();
    const pending = showDialog({
      title: 'Update',
      message: () => (roomEntered ? 'Enter the room again' : 'Reloads the page'),
      buttonText: 'Apply',
      refreshOn: (refresh) => {
        refreshes.add(refresh);
        return () => refreshes.delete(refresh);
      },
    });
    const message = () => document.getElementById('dialog-message')?.firstChild?.textContent;
    expect(message()).toBe('Reloads the page');
    expect(refreshes.size).toBe(1);

    roomEntered = true;
    for (const refresh of [...refreshes]) refresh();
    expect(message()).toBe('Enter the room again');
    expect(document.getElementById('dialog-title')?.textContent).toBe('Update');
    expect(document.getElementById('btn-dialog-ok')?.textContent).toBe('Apply');

    closeDialog('ok');
    expect(await pending).toMatchObject({ action: 'ok' });
    expect(refreshes.size).toBe(0);
  });

  it('relabels PIN segments without changing their entered digits and unsubscribes on abort', async () => {
    const controller = new AbortController();
    const pending = showDialog({
      title: () => t('dialog.room_password_title'),
      signal: controller.signal,
      inputField: {
        placeholder: () => t('dialog.room_password_placeholder'),
        defaultValue: '12345678',
        maxLength: 8,
        splitEvery: 4,
      },
    });
    setLanguageMode('ko');
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.dialog-input-segment')];
    expect(inputs.map((input) => input.value)).toEqual(['1234', '5678']);
    expect(inputs.map((input) => input.getAttribute('aria-label'))).toEqual([
      `${t('dialog.room_password_placeholder')} 1`,
      `${t('dialog.room_password_placeholder')} 2`,
    ]);
    controller.abort();
    expect(await pending).toMatchObject({ action: 'superseded' });
    expect(bus.debug()['i18n:changed'] || 0).toBe(0);
  });
  it('relabels the choice page without rebuilding it or losing the checked option', async () => {
    // The action buttons ignore presses just after a page swap; step past it.
    let clock = 1_000_000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const afterSwap = () => {
      clock += 500;
    };
    const pending = showDialog({
      title: () => t('pro.pin_change_title'),
      message: () => t('pro.pin_change_message'),
      buttonText: () => t('dialog.step_next'),
      secondaryText: () => t('common.cancel'),
      choiceStep: {
        title: () => t('pro.pin_members_title'),
        name: 'locale-membership',
        defaultValue: 'keep_present',
        options: [
          {
            value: 'keep_present',
            label: () => t('pro.pin_members_keep'),
            detail: () => t('pro.pin_members_keep_detail'),
          },
          {
            value: 'revoke_all',
            label: () => t('pro.pin_members_reenter'),
            detail: () => t('pro.pin_members_reenter_detail'),
          },
        ],
        buttonText: () => t('common.ok'),
        backText: () => t('dialog.step_back'),
      },
    });
    document.getElementById('btn-dialog-ok')!.click();
    const radios = [...document.querySelectorAll<HTMLInputElement>('.dialog-choice-radio')];
    afterSwap();
    radios[1]!.click();
    const text = () => [
      document.getElementById('dialog-title')?.textContent,
      ...[...document.querySelectorAll('.dialog-choice-label')].map((node) => node.textContent),
      ...[...document.querySelectorAll('.dialog-choice-detail')].map((node) => node.textContent),
      document.getElementById('btn-dialog-secondary')?.textContent,
      document.getElementById('btn-dialog-ok')?.textContent,
    ];
    const expected = () => [
      t('pro.pin_members_title'),
      t('pro.pin_members_keep'),
      t('pro.pin_members_reenter'),
      t('pro.pin_members_keep_detail'),
      t('pro.pin_members_reenter_detail'),
      t('dialog.step_back'),
      t('common.ok'),
    ];
    const english = text();
    expect(english).toEqual(expected());
    setLanguageMode('ko');
    expect(text()).toEqual(expected());
    expect(text()).toEqual([
      '현재 참여자를 어떻게 할까요?',
      '그대로 두기',
      '모두 재입장',
      '다시 입장하거나, 새로 참여하는 기기만 암호를 입력하면 돼요.',
      '모두가 다시 들어와야 해요. 모르는 사람들을 한 번에 내보내려면 이 방식을 추천해요.',
      '이전',
      '확인',
    ]);
    expect(text()).not.toEqual(english);
    expect([...document.querySelectorAll('.dialog-choice-radio')]).toEqual(radios);
    expect(radios.map((radio) => radio.checked)).toEqual([false, true]);
    // Back restores the first page's copy in the new language.
    afterSwap();
    document.getElementById('btn-dialog-secondary')!.click();
    expect(document.getElementById('dialog-title')?.textContent).toBe('방 암호 변경');
    expect(document.getElementById('btn-dialog-ok')?.textContent).toBe('다음');
    expect(document.getElementById('btn-dialog-secondary')?.textContent).toBe('취소');
    afterSwap();
    document.getElementById('btn-dialog-ok')!.click();
    afterSwap();
    document.getElementById('btn-dialog-ok')!.click();
    expect(await pending).toMatchObject({ action: 'ok', choiceValue: 'revoke_all' });
    now.mockRestore();
  });
});
