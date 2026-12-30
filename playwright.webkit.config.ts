import { defineConfig, devices } from '@playwright/test';
import { E2E_APP_ORIGIN, E2E_PREVIEW_COMMAND } from './e2e/config.ts';

/**
 * Small real-WebKit lane for the mobile paths that Chromium + an iPhone user
 * agent cannot validate. Keep it targeted; the full serial suite remains the
 * manually requested Chromium stress run.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: [
    'back-navigation.test.ts',
    'webkit-mobile-smoke.test.ts',
    'custom-scrollbar-timeline.test.ts',
    'custom-scrollbar-view-transition.test.ts',
    'youtube-landscape-full-bleed.test.ts',
    'playlist-title-marquee.test.ts',
    'chat-copy-tap.test.ts',
    // Undo, whole characters at the cut and the number left; its IME rows skip.
    'chat-limit.test.ts',
    'chat-undo-redo.test.ts',
    'debug-overlay-copy.test.ts',
    'maintenance-page.test.ts',
    'setup-carousel-autoplay.test.ts',
    'setup-youtube-activation.test.ts',
    'setup-qr-motion.test.ts',
    'setup-scroll-edge.test.ts',
    'app-entrance.test.ts',
    'boot-splash.test.ts',
    'app-touch-policy.test.ts',
    'wordmark-reveal.test.ts',
    'rtl-player-layout.test.ts',
    'rtl-settings-layout.test.ts',
    'component-cascade.test.ts',
    // The hover and press model on the built cascade, and the dimmed System
    // audio option an iPhone shows; its room checks skip here.
    'button-state-model.test.ts',
    'auxiliary-component-cascade.test.ts',
    'account-complete-fonts.test.ts',
    // WebKit fetched a font file twice when a preload link had asked for it.
    'font-second-visit.test.ts',
    'safe-area-layout.test.ts',
    'keyboard-focus-ring-key-turn.test.ts',
    'keyboard-focus-ring-youtube-prompt.test.ts',
    'offline-room-entry.test.ts',
    'theme-switch-motion.test.ts',
    'dialog-exit-motion.test.ts',
    // WebKit left a list row blank that had lost the focus.
    'rows-stay-drawn.test.ts',
    // The windows that stand alone share a low screen in CSS, by the rules of
    // each engine for a grid in a column.
    'window-fit.test.ts',
    'custom-scrollbar-content-size.test.ts',
    // WebKit's clamp drew its own ellipsis under a right-to-left count.
    'header-status-count.test.ts',
  ],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  use: {
    ...devices['iPhone 13'],
    baseURL: E2E_APP_ORIGIN,
    headless: true,
    // The lane validates the real WebKit UI/runtime surface, not PWA update
    // orchestration. Blocking registrations prevents an update prompt from a
    // previous test context from covering the navigation under test.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'webkit-iphone',
      use: { browserName: 'webkit' },
    },
  ],
  webServer: {
    command: E2E_PREVIEW_COMMAND,
    url: E2E_APP_ORIGIN,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
