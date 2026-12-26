import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { compileClassicRuntimeForBrowserTest } from './classic-runtime-test-asset.ts';

const eventScript = compileClassicRuntimeForBrowserTest('events/event.js');
const themeScript = compileClassicRuntimeForBrowserTest('events/theme.js');
const eventHtml = readFileSync(resolve('public/events/index.html'), 'utf8');
const eventCss = readFileSync(resolve('public/events/event.css'), 'utf8');
const CODE = 'MXQ-7KDP9-V2MQ4-XR8CW-H3N6T';
const SCOPE = 'A'.repeat(43);

const openWindows: JSDOM[] = [];
afterEach(() => {
  for (const dom of openWindows.splice(0)) dom.window.close();
});

type Answer = Response | Error | Promise<Response>;

function session(overrides: Record<string, unknown> = {}, status = 'active'): Response {
  return Response.json({
    campaign: { slug: 'example-2026', status, title: 'MUSIXQUARE EXAMPLE' },
    account: { authenticated: true, profileComplete: true, statsScope: SCOPE },
    redemption: null,
    ...overrides,
  });
}
const signedOut = { account: { authenticated: false, profileComplete: false } };
const noProfile = {
  account: { authenticated: true, profileComplete: false, statsScope: SCOPE },
};
const failure = (error: string, status: number) => Response.json({ error }, { status });

/** The real page with the compiled runtime; `answer` stands in for the server. */
function openEventPage(answer: (path: string) => Answer, isIos = false) {
  const navigation = vi.fn();
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => {
    if (error.message.includes('navigation')) navigation();
  });
  const dom = new JSDOM(eventHtml, {
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    url: 'https://musixquare.com/events/example-2026',
    virtualConsole,
  });
  openWindows.push(dom);
  const fetchMock = vi.fn(async (path: string) => {
    const result = await answer(path);
    if (result instanceof Error) throw result;
    return result;
  });
  const popup = {
    closed: false,
    opener: null,
    location: { replace: vi.fn() },
    focus: vi.fn(),
    close: vi.fn(),
  };
  const openWindow = vi.fn(() => popup);
  Object.assign(dom.window, { fetch: fetchMock, open: openWindow });
  Object.assign(dom.window, { CSS: { supports: () => isIos } });
  // Like a browser and unlike jsdom, a disabled control never takes the focus.
  const focus = dom.window.HTMLElement.prototype.focus;
  dom.window.HTMLElement.prototype.focus = function (options) {
    if (!this.matches(':disabled')) focus.call(this, options);
  };
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new dom.window.Event('close'));
  };
  dom.window.eval(eventScript);
  const doc = dom.window.document;
  return {
    dom,
    doc,
    fetchMock,
    popup,
    openWindow,
    navigation,
    view: () => doc.documentElement.dataset.view,
    el: <T extends HTMLElement = HTMLElement>(id: string) => doc.getElementById(id) as T,
    text: (id: string) => doc.getElementById(id)?.textContent?.trim(),
    pulse: (extra: Record<string, unknown> = {}) =>
      dom.window.dispatchEvent(
        new dom.window.MessageEvent('message', {
          origin: 'https://musixquare.com',
          data: { type: 'refresh', id: 'refresh:event-page-0001', ...extra },
        }),
      ),
  };
}

async function submitCode(answer: () => Answer, prepare?: (doc: Document) => void) {
  const page = openEventPage((path) => (path.endsWith('/session') ? session() : answer()));
  await vi.waitFor(() => expect(page.view()).toBe('redeem'));
  prepare?.(page.doc);
  page.el<HTMLInputElement>('redeem-code').value = CODE;
  page.el('redeem-submit').focus();
  page.el('redeem-submit').click();
  return page;
}

describe('a refused redeem code', () => {
  it.each<[string, () => Answer, string]>([
    ['a wrong code', () => failure('REDEEM_CODE_INVALID', 404), '리딤 코드를 확인해 주세요.'],
    [
      'a passing server fault',
      () => failure('PRO_GRANT_UNAVAILABLE', 503),
      '연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.',
    ],
    [
      'too many requests',
      () => failure('PRO_GRANT_RATE_LIMITED', 429),
      '지금 요청이 많아요. 1분쯤 뒤에 다시 시도해 주세요.',
    ],
    [
      'no connection',
      () => new TypeError('offline'),
      '연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.',
    ],
  ])('keeps the code and puts the cursor back into the field after %s', async (_, answer, text) => {
    const page = await submitCode(answer);
    await vi.waitFor(() => expect(page.text('redeem-message')).toBe(text));
    const input = page.el<HTMLInputElement>('redeem-code');
    expect(page.view()).toBe('redeem');
    expect(input.value).toBe(CODE);
    expect(input.disabled).toBe(false);
    expect(page.doc.activeElement).toBe(input);
    expect(page.el<HTMLButtonElement>('redeem-submit').disabled).toBe(false);
  });

  it('names a withdrawn room instead of telling that every room is gone', async () => {
    const page = await submitCode(() => failure('PRO_GRANT_UNAVAILABLE', 409));
    await vi.waitFor(() => expect(page.view()).toBe('notice'));
    expect(page.text('notice-title')).toBe('이 PRO 방을 사용할 수 없어요');
    expect(page.doc.querySelector('#notice-message a')?.getAttribute('href')).toBe(
      'mailto:contact@musixquare.com',
    );
    expect(page.el('notice-open-app').hidden).toBe(false);
    expect(page.el('notice-retry').hidden).toBe(true);
  });

  it.each([
    [327, 46],
    [270, 0],
  ])('scrolls the step only as far as the error needs (bottom %i)', async (bottom, scrolled) => {
    const page = await submitCode(
      () => failure('REDEEM_CODE_INVALID', 404),
      (doc) => {
        const place = (element: Element, edge: number) => {
          element.getBoundingClientRect = () => ({ bottom: edge }) as DOMRect;
        };
        place(doc.querySelector('[data-step="redeem"] .step-scroll')!, 281);
        place(doc.getElementById('redeem-message')!, bottom);
      },
    );
    await vi.waitFor(() => expect(page.text('redeem-message')).not.toBe(''));
    expect(page.doc.querySelector('[data-step="redeem"] .step-scroll')!.scrollTop).toBe(scrolled);
  });
});

describe('a cancelled redeem code', () => {
  it('is not called used and names where to ask', async () => {
    const page = await submitCode(() => failure('REDEEM_CODE_REVOKED', 409));
    await vi.waitFor(() => expect(page.view()).toBe('used'));
    expect(page.text('used-title')).toBe('더 이상 사용할 수 없는 코드예요');
    expect(page.text('used-message')).toBe(
      '취소된 코드예요. 도움이 필요하면 contact@musixquare.com으로 문의해 주세요.',
    );
  });

  it('leaves the text of a used code as it was', async () => {
    const page = await submitCode(() => failure('REDEEM_CODE_USED', 409));
    await vi.waitFor(() => expect(page.view()).toBe('used'));
    expect(page.text('used-title')).toBe('아쉽게도 이미 사용된 코드예요');
    expect(page.text('used-message')).toBe('다른 리딤 코드가 있다면 다시 입력해 주세요.');
  });
});

describe('typing a redeem code', () => {
  async function openCodeField() {
    const page = openEventPage((path) =>
      path.endsWith('/session') ? session() : failure('REDEEM_CODE_INVALID', 404),
    );
    await vi.waitFor(() => expect(page.view()).toBe('redeem'));
    const input = page.el<HTMLInputElement>('redeem-code');
    const { InputEvent, CompositionEvent, KeyboardEvent } = page.dom.window;
    return {
      page,
      input,
      type(text: string, isComposing = false) {
        input.setRangeText(text, input.selectionStart!, input.selectionEnd!, 'end');
        input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing }));
      },
      endComposition: () =>
        input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })),
      enter: (keyCode: number) =>
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', keyCode, bubbles: true, cancelable: true }),
        ),
    };
  }

  it('keeps the caret where a missing small letter goes in', async () => {
    const { input, type } = await openCodeField();
    input.value = 'MXQ-7KDP9';
    input.setSelectionRange(4, 4);
    type('a');
    type('b');
    expect(input.value).toBe('MXQ-AB7KDP9');
    expect(input.selectionStart).toBe(6);
    type(' ');
    expect(input.value).toBe('MXQ-AB7KDP9');
    expect(input.selectionStart).toBe(6);
  });

  it('leaves text alone while an input method composes it', async () => {
    const { input, type, endComposition } = await openCodeField();
    input.value = 'MXQ-7KDP9';
    input.setSelectionRange(4, 4);
    type('ab', true);
    expect(input.value).toBe('MXQ-ab7KDP9');
    endComposition();
    expect(input.value).toBe('MXQ-AB7KDP9');
    expect(input.selectionStart).toBe(6);
  });

  it('does not submit on the Enter that confirms composed text in Safari', async () => {
    const { page, input, enter } = await openCodeField();
    input.value = 'MXQ-7KDP9';
    enter(229);
    expect(input.disabled).toBe(false);
    expect(page.fetchMock).toHaveBeenCalledOnce();
    enter(13);
    expect(page.fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('the nickname dialog of the event page', () => {
  async function saveNickname(answer: () => Answer, typed = 'Listener') {
    let saved = false;
    const page = openEventPage((path) =>
      path.endsWith('/session') ? session(saved ? {} : noProfile) : answer(),
    );
    const dialog = page.el<HTMLDialogElement>('nickname-dialog');
    await vi.waitFor(() => expect(dialog.open).toBe(true));
    page.el<HTMLInputElement>('nickname-input').value = typed;
    page.el('nickname-submit').focus();
    page
      .el('nickname-form')
      .dispatchEvent(new page.dom.window.Event('submit', { bubbles: true, cancelable: true }));
    return { page, dialog, markSaved: () => (saved = true) };
  }

  it('puts the cursor back into the field when the nickname is taken', async () => {
    const { page } = await saveNickname(() => failure('NICKNAME_TAKEN', 409));
    await vi.waitFor(() =>
      expect(page.text('nickname-message')).toBe('이미 사용 중인 닉네임이에요.'),
    );
    expect(page.doc.activeElement).toBe(page.el('nickname-input'));
    expect(page.el<HTMLButtonElement>('nickname-submit').disabled).toBe(false);
  });

  it('saves the nickname without the spaces a keyboard left around it', async () => {
    const { page } = await saveNickname(() => failure('NICKNAME_TAKEN', 409), ' Listener\u00a0');
    await vi.waitFor(() =>
      expect(page.text('nickname-message')).toBe('이미 사용 중인 닉네임이에요.'),
    );
    expect(page.fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/profile',
      expect.objectContaining({ body: JSON.stringify({ nickname: 'Listener' }) }),
    );
  });

  it('asks for a nickname when only spaces were typed', async () => {
    const { page } = await saveNickname(() => failure('NICKNAME_INVALID', 400), '  ');
    expect(page.text('nickname-message')).toBe('닉네임을 입력해 주세요.');
  });

  it('holds Escape while the nickname is being saved and then moves on', async () => {
    let finish!: (response: Response) => void;
    const { page, dialog, markSaved } = await saveNickname(
      () => new Promise<Response>((done) => (finish = done)),
    );
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const escape = () => {
      const event = new page.dom.window.Event('cancel', { cancelable: true });
      dialog.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(escape()).toBe(true);
    // A browser may close the dialog without asking on a repeated Escape.
    dialog.close();
    expect(dialog.open).toBe(true);

    markSaved();
    finish(Response.json({ authenticated: true }));
    await vi.waitFor(() => expect(page.view()).toBe('redeem'));
    expect(dialog.open).toBe(false);
    expect(page.text('toast')).toBe('닉네임을 설정했어요');
  });

  it('lets Escape close the dialog again once a save has failed', async () => {
    const { page, dialog } = await saveNickname(() => failure('SERVER_ERROR', 500));
    await vi.waitFor(() =>
      expect(page.text('nickname-message')).toContain('닉네임을 설정하지 못했어요'),
    );
    const event = new page.dom.window.Event('cancel', { cancelable: true });
    dialog.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    dialog.close();
    expect(dialog.open).toBe(false);
  });
});

describe('event page notices', () => {
  it.each<[string, () => Answer, string, string, boolean]>([
    [
      'an unknown event',
      () => failure('CAMPAIGN_NOT_FOUND', 404),
      '이벤트를 찾을 수 없어요',
      '받은 주소가 맞는지 확인해 주세요.',
      false,
    ],
    [
      'too many requests',
      () => failure('PRO_GRANT_RATE_LIMITED', 429),
      '지금 요청이 많아요',
      '1분쯤 뒤에 다시 시도해 주세요.',
      true,
    ],
    [
      'a server fault',
      () => failure('PRO_GRANT_UNAVAILABLE', 503),
      '이벤트를 불러오지 못했어요',
      '잠시 후 다시 시도해 주세요.',
      true,
    ],
    [
      'no connection',
      () => new TypeError('offline'),
      '이벤트를 불러오지 못했어요',
      '연결을 확인한 뒤 다시 시도해 주세요.',
      true,
    ],
  ])('tells the reason of %s', async (_, answer, title, message, retryable) => {
    const page = openEventPage(answer);
    await vi.waitFor(() => expect(page.view()).toBe('notice'));
    expect(page.text('notice-title')).toBe(title);
    expect(page.text('notice-message')).toBe(message);
    expect(page.el('notice-retry').hidden).toBe(!retryable);
    expect(page.el('notice-open-app').hidden).toBe(retryable);
    expect(page.el('notice-sign-in').hidden).toBe(true);
  });

  it.each([
    ['ended', signedOut, true],
    ['paused', signedOut, true],
    ['scheduled', signedOut, false],
    ['ended', {}, false],
  ])('offers sign-in for an earlier room on a %s event', async (status, account, offered) => {
    const page = openEventPage(() => session(account, status));
    await vi.waitFor(() => expect(page.view()).toBe('notice'));
    expect(page.el('notice-sign-in').hidden).toBe(!offered);
  });

  it('keeps the login view after the event ended until the person has signed in', async () => {
    let answer = () => session(signedOut, 'ended');
    const page = openEventPage(() => answer());
    await vi.waitFor(() => expect(page.view()).toBe('notice'));
    page.el('notice-sign-in').click();
    expect(page.view()).toBe('login');
    expect(page.text('login-description')).toBe('방을 받은 계정으로 로그인해 주세요.');

    page.pulse();
    await vi.waitFor(() => expect(page.fetchMock).toHaveBeenCalledTimes(2));
    await new Promise((done) => setTimeout(done, 20));
    expect(page.view()).toBe('login');

    answer = () => session({}, 'ended');
    page.pulse();
    await vi.waitFor(() => expect(page.view()).toBe('notice'));
    expect(page.el('notice-sign-in').hidden).toBe(true);
    expect(page.el('notice-open-app').hidden).toBe(false);
  });
});

describe('the event page after a redemption', () => {
  const redeemed = (setupRequired: boolean) => ({
    redemption: { status: 'redeemed', roomCode: '000100', roomGeneration: 0, setupRequired },
  });
  const guide = (doc: Document) =>
    [...doc.querySelectorAll('#setup-guide li')].map((row) => row.textContent!.trim());

  it('describes the setup without a password step, on the page and in the script', async () => {
    const page = openEventPage(() => session(redeemed(true)));
    const written = guide(page.doc);
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    expect(guide(page.doc)).toEqual([
      '방 설정 시작하기를 눌러요.',
      'MUSIXQUARE에서 시작하기를 선택해요.',
      '계정을 확인하고 등록을 누르면 바로 시작해요.',
      '이후에는 000100번 방으로 입장해요.',
      '방 암호는 원하면 나중에 연결 탭에서 켤 수 있어요.',
    ]);
    expect(written.map((row) => row.replace('000000', '000100').replace(/\s+/gu, ' '))).toEqual(
      guide(page.doc),
    );
  });

  it('describes the invite screen that the button of a started room opens', async () => {
    const page = openEventPage(() => session(redeemed(false)));
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    expect(guide(page.doc)).toEqual(['MUSIXQUARE로 이동해요.', '시작하기를 눌러 입장해요.']);
    expect(page.text('success-room-inline')).toBe('000100');
  });

  it('opens a fresh setup link on a device whose clock runs ahead', async () => {
    const page = openEventPage((path) =>
      path.endsWith('/session')
        ? session(redeemed(true))
        : Response.json({
            roomCode: '000100',
            roomGeneration: 0,
            setupRequired: true,
            activationUrl: 'https://musixquare.com/000100#pro-claim=v1.claim.sig',
            expiresAt: Date.now() - 60_000,
          }),
    );
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    page.el('open-room').click();
    await vi.waitFor(() => expect(page.el<HTMLButtonElement>('open-room').disabled).toBe(false));
    expect(page.navigation).toHaveBeenCalledOnce();
    expect(page.text('toast')).toBe('');
  });

  it('names a room number that could not be copied in a sentence that fits any number', async () => {
    const page = openEventPage(() =>
      session({
        redemption: {
          status: 'redeemed',
          roomCode: '000102',
          roomGeneration: 0,
          setupRequired: true,
        },
      }),
    );
    Object.defineProperty(page.doc, 'execCommand', { value: () => false });
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    page.el('copy-room').click();
    await vi.waitFor(() => expect(page.text('toast')).toBe('방 번호는 000102번이에요'));
  });

  it('holds the toast above the buttons of the step, also when the step changes', async () => {
    let current = session(redeemed(true));
    const page = openEventPage(() => current);
    const height = (step: string, value: number) =>
      Object.defineProperty(
        page.doc.querySelector(`[data-step="${step}"] .step-actions`),
        'offsetHeight',
        { value },
      );
    height('success', 94);
    height('login', 128);
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    const lift = () => page.el('toast').style.getPropertyValue('--step-actions-height');
    page.el('copy-room').click();
    await vi.waitFor(() => expect(page.text('toast')).not.toBe(''));
    expect(lift()).toBe('94px');
    current = session(signedOut);
    page.pulse();
    await vi.waitFor(() => expect(page.view()).toBe('login'));
    expect(lift()).toBe('128px');
    expect(eventCss).toMatch(/\.toast \{[^}]*bottom: calc\(var\(--step-actions-height/u);

    // A shorter button row leaves the toast where it is, and the next toast measures again.
    current = session(redeemed(true));
    page.pulse({ id: 'refresh:event-page-0002' });
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    expect(lift()).toBe('128px');
    page.el('copy-room').click();
    await vi.waitFor(() => expect(lift()).toBe('94px'));
  });

  it('holds the toast at the end of the header on a phone held sideways', () => {
    const low = eventCss.slice(eventCss.indexOf('@media (max-height: 440px)'));
    expect(low).toMatch(
      /\n {2}\.toast \{\s*top: calc\(var\(--safe-top\) \+ 32px\);\s*right: [^;]*;\s*bottom: auto;\s*left: auto;/u,
    );
  });

  it('tells a refused setup link apart from too many requests', async () => {
    const page = openEventPage((path) =>
      path.endsWith('/session') ? session(redeemed(true)) : failure('PRO_GRANT_RATE_LIMITED', 429),
    );
    await vi.waitFor(() => expect(page.view()).toBe('success'));
    page.el('open-room').click();
    await vi.waitFor(() =>
      expect(page.text('toast')).toBe('지금 요청이 많아요\n1분쯤 뒤에 다시 시도해 주세요'),
    );
  });
});

describe('signing in on the event page', () => {
  it('shows the Google mark only while the button signs in with Google', async () => {
    let current = session(noProfile);
    const page = openEventPage(() => current);
    const asksNickname = () => page.el('account-action').classList.contains('is-nickname');
    await vi.waitFor(() => expect(page.view()).toBe('login'));
    expect(page.text('account-action-label')).toBe('닉네임 설정하기');
    expect(asksNickname()).toBe(true);
    // Hidden without giving up its place, which keeps the label centered.
    expect(eventCss).toMatch(
      /\.google-button\.is-nickname \.google-mark \{\s*visibility: hidden;\s*\}/u,
    );
    current = session(signedOut);
    page.pulse();
    await vi.waitFor(() => expect(page.text('account-action-label')).toBe('Google로 계속하기'));
    expect(asksNickname()).toBe(false);
  });

  it('brings the open login window forward instead of starting a second sign-in', async () => {
    const page = openEventPage(() => session(signedOut));
    await vi.waitFor(() => expect(page.view()).toBe('login'));
    const action = page.el<HTMLButtonElement>('account-action');
    action.click();
    expect(page.openWindow).toHaveBeenCalledOnce();
    page.popup.focus.mockClear();

    expect(action.disabled).toBe(false);
    expect(page.text('account-action-label')).toBe('로그인 창을 확인해 주세요');
    action.click();
    expect(page.popup.focus).toHaveBeenCalledOnce();
    expect(page.openWindow).toHaveBeenCalledOnce();
    expect(page.popup.location.replace).toHaveBeenCalledOnce();
  });

  it.each([
    ['a finished sign-in', { accountAuth: 'success' }, () => session(), 'redeem'],
    ['a sign-in that left no session', {}, () => session(signedOut), 'login'],
  ])('starts no second sign-in while it checks %s', async (_, pulse, answer, view) => {
    let finish: ((response: Response) => void) | undefined;
    let signingIn = false;
    const page = openEventPage(() =>
      signingIn ? new Promise<Response>((done) => (finish = done)) : session(signedOut),
    );
    await vi.waitFor(() => expect(page.view()).toBe('login'));
    const action = page.el<HTMLButtonElement>('account-action');
    action.click();
    signingIn = true;
    page.pulse(pulse);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));

    action.click();
    expect(page.openWindow).toHaveBeenCalledOnce();
    expect(action.disabled).toBe(true);

    finish?.(answer());
    await vi.waitFor(() => expect(action.disabled).toBe(false));
    expect(page.view()).toBe(view);
    expect(page.text('account-action-label')).toBe('Google로 계속하기');
  });
});

describe('the zoom of iOS into the code field', () => {
  const OPEN = 'width=device-width, initial-scale=1, viewport-fit=cover';
  const HELD = OPEN + ', maximum-scale=1';
  const viewport = (doc: Document) =>
    doc.querySelector('meta[name="viewport"]')!.getAttribute('content');

  async function openRedeem(isIos: boolean, answer: () => Answer = () => session()) {
    const page = openEventPage((path) => (path.endsWith('/session') ? session() : answer()), isIos);
    expect(viewport(page.doc)).toBe(OPEN);
    const input = page.el<HTMLInputElement>('redeem-code');
    await vi.waitFor(() => expect(page.doc.activeElement).toBe(input));
    const pointer = (type: string) => input.dispatchEvent(new page.dom.window.Event(type));
    return { ...page, input, pointer };
  }

  it('is held off only while the field has the focus, so the page keeps its pinch zoom', async () => {
    const { doc, input, pointer } = await openRedeem(true);
    expect(viewport(doc)).toBe(HELD);
    input.blur();
    expect(viewport(doc)).toBe(OPEN);

    pointer('pointerdown');
    expect(viewport(doc)).toBe(HELD);
    // A scroll that starts on the field cancels the tap.
    pointer('pointercancel');
    expect(viewport(doc)).toBe(OPEN);

    input.focus();
    pointer('pointercancel');
    expect(viewport(doc)).toBe(HELD);
  });

  it('is free again while a sent code is checked and held after a refusal', async () => {
    let refuse: ((response: Response) => void) | undefined;
    const { doc, dom, input, pointer } = await openRedeem(
      true,
      () => new Promise<Response>((done) => (refuse = done)),
    );
    input.value = CODE;
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(refuse).toBeTypeOf('function'));
    expect(viewport(doc)).toBe(OPEN);
    pointer('pointerdown');
    expect(viewport(doc)).toBe(OPEN);

    refuse?.(failure('REDEEM_CODE_INVALID', 404));
    await vi.waitFor(() => expect(input.disabled).toBe(false));
    input.blur();
    input.focus();
    expect(viewport(doc)).toBe(HELD);
  });

  it('changes nothing in other browsers', async () => {
    const { doc, pointer } = await openRedeem(false);
    pointer('pointerdown');
    expect(viewport(doc)).toBe(OPEN);
  });
});

describe('the event page before its first paint', () => {
  function openTheme(stored: Record<string, string>) {
    const dom = new JSDOM(eventHtml, {
      runScripts: 'outside-only',
      url: 'https://musixquare.com/events/example-2026',
    });
    openWindows.push(dom);
    for (const [key, value] of Object.entries(stored)) dom.window.localStorage.setItem(key, value);
    dom.window.eval(themeScript);
    return dom.window.document;
  }

  it.each([
    ['on', 'more'],
    ['off', 'normal'],
    [null, null],
  ])('follows the contrast choice %s of the app', (stored, applied) => {
    const doc = openTheme(stored === null ? {} : { 'musixquare-contrast': stored });
    expect(doc.documentElement.getAttribute('data-contrast')).toBe(applied);
  });
});

describe('focus of a new event step', () => {
  it('draws no ring around a title', () => {
    expect(eventCss).toMatch(/\.stage-copy h1:focus \{\s*outline: none;\s*\}/u);
  });

  it('shows the step at once with reduced motion, so the focus can enter it', () => {
    const reduced = eventCss.slice(eventCss.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/^[^@]*@media[^@]*\.step \{\s*transition-property: none;\s*\}/u);
  });
});
