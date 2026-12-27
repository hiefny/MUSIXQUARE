import { expect, test, type Page, type Route } from '@playwright/test';
import { waitForBootstrapReady } from './helpers/bootstrap.ts';
import { waitForAppFonts } from './helpers/wait.ts';

// Owner decision (2026-12-27): an account without a nickname can sign out in
// the window that asks for the first one, because the account window, where
// Sign out is, opens only for an account that has a nickname. These rows use
// the built app with synthetic account answers.

test.use({ serviceWorkers: 'block', colorScheme: 'dark', viewport: { width: 390, height: 844 } });

type Answer = (route: Route) => Promise<void>;

interface AccountState {
  signedIn: boolean;
  nickname: string;
  logout: Answer;
  profile: Answer;
  calls: string[];
}

const later = () => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  return { waiting, release };
};

/** Opens the app in Korean with an account; without a nickname its window opens by itself. */
async function openAccount(
  page: Page,
  nickname: string,
  language: 'ko' | 'ar' = 'ko',
): Promise<AccountState> {
  const state: AccountState = {
    signedIn: true,
    nickname,
    logout: async (route) => {
      state.signedIn = false;
      await route.fulfill({ json: { ok: true } });
    },
    profile: (route) => route.fulfill({ status: 409, json: { error: 'NICKNAME_TAKEN' } }),
    calls: [],
  };
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/session')
      return route.fulfill({
        json: state.signedIn
          ? {
              configured: true,
              authenticated: true,
              account: { nickname: state.nickname, profileComplete: state.nickname !== '' },
              statsScope: 'a'.repeat(43),
            }
          : { configured: true, authenticated: false, account: null, statsScope: null },
      });
    if (url.pathname === '/api/auth/logout' || url.pathname === '/api/auth/profile') {
      state.calls.push(url.pathname);
      return url.pathname.endsWith('logout') ? state.logout(route) : state.profile(route);
    }
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ status: 503, json: { error: 'LOCAL_FIXTURE_UNAVAILABLE' } });
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
    return route.continue();
  });
  await page.addInitScript((code) => {
    localStorage.setItem('musixquare-lang', code);
    localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
    localStorage.setItem('musixquare-app-used-v1', '1');
    localStorage.setItem('musixquare-keep-open-seen-v1', '1');
  }, language);
  await page.goto('/');
  return state;
}

const overlay = (page: Page) => page.locator('#dialog-overlay');
const field = (page: Page) => page.locator('#dialog-overlay .dialog-input');
const line = (page: Page) => page.locator('#dialog-input-hint');
const exit = (page: Page) => page.locator('#btn-dialog-secondary');
const ok = (page: Page) => page.locator('#btn-dialog-ok');
const signOut = (page: Page) => page.locator('#btn-dialog-link');

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document
        .getElementById('dialog-overlay')!
        .getAnimations({ subtree: true })
        .every((animation) => ['finished', 'idle'].includes(animation.playState)),
    undefined,
    { timeout: 10_000 },
  );
}

/** The account window, which the header's name opens in a room. */
async function openAccountWindow(page: Page): Promise<void> {
  await page.evaluate(() =>
    (
      window as unknown as { __MUSIXQUARE_BUS__: { emit(event: string): void } }
    ).__MUSIXQUARE_BUS__.emit('account:open'),
  );
  await expect(page.locator('#account-dialog-overlay')).toHaveClass(/\bshow\b/);
}

test('signs out from the window that asks for the first nickname', async ({ page }) => {
  const state = await openAccount(page, '');
  await expect(signOut(page)).toHaveText('로그아웃');
  await expect(exit(page)).toHaveText('나중에');
  await field(page).click();
  await page.keyboard.type('Studio3');

  // While the server answers, the window waits: nothing in it can be used,
  // Back and Escape do not close it, and the typed name stays.
  const answer = later();
  const done = state.logout;
  state.logout = async (route) => {
    await answer.waiting;
    await done(route);
  };
  await signOut(page).click();
  await expect(line(page)).toHaveText('잠시만요...');
  for (const button of [exit(page), ok(page), signOut(page)]) await expect(button).toBeDisabled();
  await field(page).click();
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveText('Studio3');
  await expect(overlay(page)).toHaveClass(/\bshow\b/);

  answer.release();
  await expect(overlay(page)).not.toHaveClass(/\bshow\b/);
  expect(state.calls).toEqual(['/api/auth/logout']);

  // The account window offers to sign in, and no nickname is asked for again,
  // also after the app is opened anew.
  await openAccountWindow(page);
  await expect(page.locator('#btn-account-google')).toBeVisible();
  await expect(overlay(page)).not.toHaveClass(/\bshow\b/);
  const sessionRead = page.waitForResponse('**/api/auth/session');
  await page.reload();
  await sessionRead;
  await waitForBootstrapReady(page);
  await expect(overlay(page)).not.toHaveClass(/\bshow\b/);
});

test('keeps the window for another try when signing out fails', async ({ page }) => {
  const state = await openAccount(page, '');
  const done = state.logout;
  state.logout = (route) =>
    route.fulfill({ status: 503, json: { error: 'AUTH_TEMPORARILY_UNAVAILABLE' } });
  await expect(signOut(page)).toBeVisible();
  await settled(page);
  // A name that is taken is said in red under the field first.
  await field(page).click();
  await page.keyboard.type('Studio3');
  await ok(page).click();
  await expect(line(page)).toHaveClass(/\berror\b/);

  await signOut(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#toast')).toContainText('로그아웃하지 못했어요');
  await expect(overlay(page)).toHaveClass(/\bshow\b/);
  await expect(signOut(page)).toBeFocused();
  for (const button of [exit(page), ok(page), signOut(page)]) await expect(button).toBeEnabled();
  await expect(line(page)).toHaveText('12자 이내로 입력해 주세요');
  await expect(line(page)).not.toHaveClass(/\berror\b/);
  await expect(field(page)).toHaveText('Studio3');

  state.logout = done;
  await page.keyboard.press('Enter');
  await expect(overlay(page)).not.toHaveClass(/\bshow\b/);
  expect(state.calls).toEqual(['/api/auth/profile', '/api/auth/logout', '/api/auth/logout']);
});

test('cannot sign out while the nickname is being saved', async ({ page }) => {
  const state = await openAccount(page, '');
  const answer = later();
  state.profile = async (route) => {
    await answer.waiting;
    state.nickname = 'Studio3';
    await route.fulfill({
      json: {
        configured: true,
        authenticated: true,
        account: { nickname: 'Studio3', profileComplete: true },
        statsScope: 'a'.repeat(43),
      },
    });
  };
  await field(page).click();
  await page.keyboard.type('Studio3');
  await ok(page).click();
  await expect(signOut(page)).toBeDisabled();
  await settled(page);
  // The locked link looks like the locked pair above it.
  const opacity = (id: string) =>
    page.locator(id).evaluate((element) => getComputedStyle(element).opacity);
  expect(await opacity('#btn-dialog-link')).toBe(await opacity('#btn-dialog-ok'));
  expect(Number(await opacity('#btn-dialog-link'))).toBeLessThan(1);
  answer.release();
  await expect(overlay(page)).not.toHaveClass(/\bshow\b/);
  expect(state.calls).toEqual(['/api/auth/profile']);

  // An account with a nickname signs out in the account window instead.
  await openAccountWindow(page);
  await expect(page.locator('#btn-account-logout')).toBeVisible();
  await page.locator('#btn-account-title-edit').click();
  await expect(field(page)).toHaveText('Studio3');
  await expect(exit(page)).toHaveText('취소');
  await expect(signOut(page)).toBeHidden();
});

test('reaches Sign out last by keyboard, in either writing direction', async ({ page }) => {
  await openAccount(page, '', 'ar');
  await expect(field(page)).toBeFocused();
  await expect(signOut(page)).toHaveText('تسجيل الخروج');
  for (const next of [exit(page), ok(page), signOut(page), field(page)]) {
    await page.keyboard.press('Tab');
    await expect(next).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(signOut(page)).toBeFocused();
});

// A phone's keyboard covers the page (src/core/platform.ts) and leaves the
// window the rest. 253px is an iPhone SE's keyboard, 300px a small Android's.
for (const [width, height, keyboard] of [
  [360, 640, 300],
  [320, 568, 253],
] as const) {
  test(`shows Sign out whole at ${width} by ${height}, also above the keyboard`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openAccount(page, '');
    await expect(signOut(page)).toBeVisible();
    await waitForAppFonts(page);
    for (const overlap of [0, keyboard]) {
      await page.locator('html').evaluate((element, covered) => {
        element.classList.toggle('keyboard-open', covered > 0);
        element.style.setProperty('--keyboard-overlap', `${covered}px`);
      }, overlap);
      await settled(page);
      const layout = await page.evaluate(() => {
        const box = (element: Element | Range) => {
          const { top, bottom } = element.getBoundingClientRect();
          return { top, bottom };
        };
        const panel = document.querySelector('#dialog-overlay .dialog')!;
        // As the window opens: focusing its field can have scrolled it.
        panel.scrollTop = 0;
        const text = document.createRange();
        text.selectNodeContents(document.getElementById('btn-dialog-link')!);
        return {
          panel: box(panel),
          parts: {
            field: box(document.querySelector('#dialog-overlay .dialog-input')!),
            line: box(document.getElementById('dialog-input-hint')!),
            exit: box(document.getElementById('btn-dialog-secondary')!),
            ok: box(document.getElementById('btn-dialog-ok')!),
            signOut: box(text),
          },
        };
      });
      expect(layout.panel.top).toBeGreaterThanOrEqual(0);
      expect(layout.panel.bottom).toBeLessThanOrEqual(height - overlap);
      for (const [name, part] of Object.entries(layout.parts)) {
        expect(part.top, `${name} at ${overlap}`).toBeGreaterThanOrEqual(layout.panel.top);
        expect(part.bottom, `${name} at ${overlap}`).toBeLessThanOrEqual(layout.panel.bottom);
      }
      // The small text never sits on the window's own edge.
      expect(layout.parts.signOut.bottom).toBeLessThanOrEqual(layout.panel.bottom - 4);
    }
  });
}
