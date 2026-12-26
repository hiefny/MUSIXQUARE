/**
 * @vitest-environment jsdom
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

let appDocument: Document;
let appSource: string;
let appStylesheet: string;
let playbackActionsStylesheet: string;
let desktopStylesheet: string;
let settingsSource: string;
let appRuntimeSource: string;
let platformSource: string;
let youtubeIframeSource: string;

function declarationsForSelector(selector: string): string[] {
  const rulePattern = /([^{}]+)\{([^{}]*)\}/gu;
  const declarations: string[] = [];

  for (const match of appStylesheet.matchAll(rulePattern)) {
    const selectors = (match[1] ?? '')
      .replace(/\/\*[\s\S]*?\*\//gu, '')
      .split(',')
      .map((candidate) =>
        candidate.replace(/\s+/gu, ' ').replace(/\( /gu, '(').replace(/ \)/gu, ')').trim(),
      );
    if (selectors.includes(selector)) declarations.push(match[2] ?? '');
  }

  return declarations;
}

beforeAll(() => {
  appSource = readFileSync(resolve('index.html'), 'utf8');
  appDocument = new DOMParser().parseFromString(appSource, 'text/html');
  appStylesheet = readFileSync(resolve('css/style.css'), 'utf8');
  playbackActionsStylesheet = readFileSync(resolve('css/playback-actions.css'), 'utf8');
  desktopStylesheet = readFileSync(resolve('css/desktop.css'), 'utf8');
  settingsSource = readFileSync(resolve('src/ui/settings.ts'), 'utf8');
  appRuntimeSource = readFileSync(resolve('src/app.ts'), 'utf8');
  platformSource = readFileSync(resolve('src/core/platform.ts'), 'utf8');
  youtubeIframeSource = readFileSync(resolve('src/youtube/iframe.ts'), 'utf8');
});

describe('the hint that scrolls to Media', () => {
  it('stops with room for the shadow under the button where the scroller ends at the window edge', () => {
    expect(playbackActionsStylesheet).toMatch(
      /@media \(min-width: 720px\) \{\s*\.play-action-buttons #btn-media-source \{\s*scroll-margin-bottom: 24px;/,
    );
  });
});

describe('control names and states in the app markup (hint and name copy rule)', () => {
  const byId = (id: string) => appDocument.getElementById(id);

  it('names the room password switch by its visible section title', () => {
    for (const id of ['room-password-toggle', 'desktop-room-password-toggle']) {
      const toggle = byId(id);
      const titleId = toggle?.getAttribute('aria-labelledby') ?? '';
      expect(toggle?.getAttribute('role'), id).toBe('switch');
      expect(toggle?.getAttribute('aria-checked'), id).toBe('false');
      expect(toggle?.hasAttribute('aria-pressed'), id).toBe(false);
      expect(toggle?.hasAttribute('aria-label'), id).toBe(false);
      expect(byId(titleId)?.getAttribute('data-i18n'), id).toBe('connect.room_password_title');
      expect(
        byId(titleId)
          ?.closest('.section-header-row')
          ?.contains(toggle ?? null),
        id,
      ).toBe(true);
    }
  });

  it('keeps toggle names fixed and names cycling or next-action buttons by their mode', () => {
    const key = (id: string) => byId(id)?.getAttribute('data-i18n-aria-label');
    // Two-state toggles: a fixed name with aria-pressed.
    expect(key('btn-shuffle')).toBe('player.shuffle_mode');
    expect(byId('btn-shuffle')?.getAttribute('aria-pressed')).toBe('false');
    expect(key('btn-fullscreen')).toBe('player.fullscreen');
    expect(byId('btn-fullscreen')?.getAttribute('aria-pressed')).toBe('false');
    expect(key('vol-icon-btn')).toBe('player.toggle_mute');
    expect(key('demo-vol-icon-btn')).toBe('player.toggle_mute');
    // Repeat cycles three modes: its name is the mode, without aria-pressed.
    expect(key('btn-repeat')).toBe('player.repeat_off_aria');
    expect(byId('btn-repeat')?.hasAttribute('aria-pressed')).toBe(false);
    // Play names what a press does now, like its icon.
    expect(key('play-btn')).toBe('player.play_aria');
    expect(
      appDocument.querySelector('[data-demo-play]')?.getAttribute('data-i18n-aria-label'),
    ).toBe('player.play_aria');
    expect(appDocument.querySelector('[data-demo-play]')?.hasAttribute('aria-pressed')).toBe(false);
    // The settings language chip says what it does, with its visible Select.
    expect(key('btn-language-select')).toBe('settings.language_manual_aria');
  });

  it('labels groups by their visible titles and keeps badge text as its own name', () => {
    const demoRoles = appDocument.querySelector('.demo-role-segmented');
    const titleId = demoRoles?.getAttribute('aria-labelledby') ?? '';
    expect(demoRoles?.hasAttribute('aria-label')).toBe(false);
    expect(byId(titleId)?.getAttribute('data-i18n')).toBe('setup.what_sound');
    expect(byId(titleId)?.closest('[data-demo-panel="2"]')).not.toBeNull();

    const badges = [...appDocument.querySelectorAll('.feature-badge')];
    expect(badges.length).toBeGreaterThan(0);
    expect(badges.filter((badge) => badge.hasAttribute('aria-label'))).toEqual([]);

    expect(byId('setup-host-qr')?.getAttribute('data-i18n-aria-label')).toBe(
      'connect.invite_qr_aria',
    );
  });

  it('gives runtime-named controls the data they are named from', () => {
    const eq = [...appDocument.querySelectorAll<HTMLInputElement>('.eq-slider')];
    expect(eq.map((slider) => slider.dataset.eqFreq)).toEqual([
      '60Hz',
      '230Hz',
      '910Hz',
      '3.6kHz',
      '14kHz',
    ]);
    // A locked volume group explains itself through a hidden description.
    for (const id of ['volume-control-group', 'demo-volume-control-group']) {
      const reason = byId(`${id}-reason`);
      expect(reason?.hasAttribute('hidden'), id).toBe(true);
      expect(byId(id)?.contains(reason ?? null), id).toBe(true);
    }
    const pauseHint = byId('ob-carousel-pause-hint');
    expect(pauseHint?.hasAttribute('hidden')).toBe(true);
    expect(pauseHint?.getAttribute('data-i18n')).toBe('setup.carousel_pause');
  });
});

describe('app UX markup contract', () => {
  it('keeps the hidden status texts of Connect inside the body that scrolls them', () => {
    // Placed against the pane, they gave it a height of its own, and it stayed
    // scrolled after a phone was turned back from the compact layout.
    expect(appSource).toMatch(/<span class="sr-only" id="room-password-status"><\/span>/u);
    expect(appStylesheet).toMatch(/#tab-connect > \.tab-body \{\s*position: relative;\s*\}/u);
  });

  it('keeps the identity chip and primary actions free of decorative glow artifacts', () => {
    expect(appDocument.querySelector('#role-badge .role-dot')).toBeNull();
    expect(appDocument.querySelector('.nav-blur-halo')).toBeNull();
    expect(appStylesheet).not.toContain('.role-dot');
    expect(appStylesheet).not.toContain('.nav-blur-halo');

    for (const selector of [
      '.invite-code-value.copied',
      '.btn-playlist-select',
      '.playlist-entry.is-removal-selected::before',
      '.dialog-primary',
      '.btn-ob-primary',
      '#setup-role-grid .ch-opt.selected',
      '.chat-youtube-btn',
    ]) {
      expect(declarationsForSelector(selector).join('\n'), selector).not.toMatch(
        /(?:box|text)-shadow:\s*[^;]*(?:rgba|var\()/u,
      );
    }
  });

  it('restores a durable account room before locale URL projection', () => {
    const restoreIndex = appRuntimeSource.indexOf(
      "safeInit('Account login return path', restoreAccountLoginReturnPath)",
    );
    const i18nIndex = appRuntimeSource.indexOf(
      "runBootstrapStepAsync(bootstrapReadiness, 'I18n', initI18n",
    );

    expect(restoreIndex).toBeGreaterThanOrEqual(0);
    expect(i18nIndex).toBeGreaterThan(restoreIndex);
  });

  // Owner decision (2026-10-28): the demo tour's exits for a guest who cannot
  // end it (its visible exit, Escape and Back) open the same [Stay | Leave]
  // confirmation an unused Back opens, through the Back guard.
  it('routes a request to leave the room to the Back guard confirmation', () => {
    expect(appRuntimeSource).toContain(
      "bus.on('ui:request-leave-session', controller.requestLeave);",
    );
  });

  it('lists the privacy policy before the terms in the login legal links, as Google does', () => {
    const links = [...appDocument.querySelectorAll<HTMLAnchorElement>('#account-legal-links a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/privacy', '/terms']);
    expect(links.map((link) => link.dataset.i18n)).toEqual(['account.privacy', 'account.terms']);
  });

  it('leaves the install steps out of Help in the installed app only', () => {
    const installTitles = [...appDocument.querySelectorAll('[data-i18n="help.install_app"]')];
    expect(installTitles).toHaveLength(2);
    for (const title of installTitles) {
      expect(title.closest('.help-block')?.classList.contains('help-install-block')).toBe(true);
    }
    expect(appDocument.querySelectorAll('.help-install-block')).toHaveLength(2);
    expect(appStylesheet).toMatch(
      /html\.standalone \.help-install-block\s*\{\s*display:\s*none;\s*\}/u,
    );
  });

  it('keeps the phone and desktop copies of the connect panel and Help the same', () => {
    // index.html writes both twice; a part added to one copy belongs in the other.
    const contentOf = (selector: string): string => {
      const copy = appDocument.querySelector(selector)!.cloneNode(true) as Element;
      for (const element of copy.querySelectorAll('*')) {
        for (const name of ['id', 'aria-labelledby', 'aria-describedby', 'aria-controls']) {
          const value = element.getAttribute(name);
          if (value !== null) {
            element.setAttribute(
              name,
              value.replace(/^(?:desktop|connect)-/u, '').replace(/-mobile$/u, ''),
            );
          }
        }
        // The copies' only different look: how the divider under Help is inset.
        element.classList.replace('divider-narrower', 'divider-narrow');
      }
      return copy.innerHTML
        .replace(/\s+/gu, ' ')
        .replace(/ ?([<>]) ?/gu, '$1')
        .trim();
    };
    const connect = contentOf('#tab-connect > .tab-body');
    expect(connect).toContain('room-password-toggle');
    expect(contentOf('#desktop-connect-content')).toBe(connect);
    const help = contentOf('#tab-guide > .tab-body');
    expect(help).toContain('data-i18n-html="legal.content_html"');
    expect(contentOf('#settings-subtab-panel-help > .desktop-help-section')).toBe(help);
  });

  it('draws the EQ bars with the shared slider track, so their ends are round too', () => {
    for (const engine of ['-webkit-slider-runnable-track', '-moz-range-track']) {
      expect(declarationsForSelector(`input[type='range']::${engine}`)[0]).toContain(
        'border-radius: 100px;',
      );
      const own = declarationsForSelector(`input[type='range'].eq-slider::${engine}`).join('');
      expect(own, engine).not.toMatch(/border-radius|height|background|transition/u);
    }
    // The bars are turned a quarter, so right-to-left keeps their fill direction.
    expect(readFileSync(resolve('css/rtl.css'), 'utf8')).toContain(
      "input[type='range']:not(.eq-slider)",
    );
  });

  it('uses stable cutout question icons on help titles without changing navigation icons', () => {
    const icons = [...appDocument.querySelectorAll<SVGElement>('.help-question-icon')];
    const compactNavPath = appDocument.querySelector('#btn-help-compact path')?.getAttribute('d');
    const bottomNavPath = appDocument.querySelector('#nav-guide path')?.getAttribute('d');
    const outlineNavPath =
      'M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z';
    const cutoutPath =
      'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM11 18h2v-2h-2v2zm1-12c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z';

    expect(icons).toHaveLength(2);
    expect(compactNavPath).toBe(outlineNavPath);
    expect(bottomNavPath).toBe(outlineNavPath);
    expect(appDocument.querySelector('#btn-help-compact circle')).toBeNull();
    expect(appDocument.querySelector('#nav-guide circle')).toBeNull();
    for (const icon of icons) {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
      expect(icon.getAttribute('focusable')).toBe('false');
      expect(icon.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(icon.querySelectorAll('circle')).toHaveLength(0);
      expect(icon.querySelectorAll('path')).toHaveLength(1);
      expect(icon.querySelector('path')?.getAttribute('class')).toBe('help-question-icon-cutout');
      expect(icon.querySelector('path')?.getAttribute('fill-rule')).toBe('evenodd');
      expect(icon.querySelector('path')?.getAttribute('clip-rule')).toBe('evenodd');
      expect(icon.querySelector('path')?.getAttribute('d')).toBe(cutoutPath);
      expect(icon.querySelector('path')?.getAttribute('d')).not.toBe(compactNavPath);
    }
    expect(appStylesheet).toMatch(
      /\.help-title svg\s*\{[^}]*display:\s*block;[^}]*flex:\s*none;[^}]*width:\s*22px;[^}]*height:\s*22px;[^}]*fill:\s*var\(--primary\);/u,
    );
    expect(appStylesheet).toMatch(
      /\.help-question-icon-cutout\s*\{[^}]*fill:\s*var\(--primary-filled\);/u,
    );
    expect(appStylesheet).not.toContain('.help-question-icon-mark');
  });

  it('puts the Beta badge under the System audio label where both do not fit on one line', () => {
    const row = declarationsForSelector('.file-select-btn .media-source-label-row').join('\n');
    expect(row).toContain('flex-wrap: wrap;');
    expect(row).toContain('gap: 4px 16px;');
    // Under the words the badge starts where they do.
    expect(
      declarationsForSelector('.file-select-btn .media-source-beta-badge').join('\n'),
    ).not.toContain('margin-inline-start: auto');
    expect(appStylesheet).not.toMatch(
      /\[aria-busy='true'\] \.media-source-beta-badge\s*\{[^}]*display:\s*none/u,
    );
  });

  it('expresses the intentional theme-specific play-action elevation through a semantic token', () => {
    expect(appStylesheet).toMatch(/:root\s*\{[^}]*--play-action-surface:\s*var\(--surface-2\);/u);
    expect(appStylesheet).toMatch(
      /html\[data-theme='light'\]\s*\{[^}]*--play-action-surface:\s*var\(--surface-1\);/u,
    );
    expect(declarationsForSelector('.chat-preview-btn').join('\n')).toContain(
      'background: var(--play-action-surface);',
    );
    expect(declarationsForSelector('.file-select-btn').join('\n')).toContain(
      'background: var(--play-action-surface);',
    );

    const lightChatRules = declarationsForSelector("[data-theme='light'] .chat-preview-btn");
    const lightMediaRules = declarationsForSelector("[data-theme='light'] .file-select-btn");
    const enabled = ":not(:disabled):not([aria-disabled='true']):not([aria-busy='true'])";
    for (const button of [
      `.chat-preview-btn${enabled}`,
      `.file-select-btn${enabled}:not(.unsupported)`,
    ]) {
      const hover = declarationsForSelector(`:where(html[data-hover-pointer]) ${button}:hover`);
      expect(hover.join(' ')).toContain('background: var(--play-action-surface-hover)');
    }
    expect([...lightChatRules, ...lightMediaRules].join(' ')).not.toMatch(
      /background:\s*#fff(?:fff)?/iu,
    );
    // Hover belongs to the runtime hover gate, so a tap leaves no latched
    // hover surface to reset on touch screens.
    expect(appStylesheet).not.toContain(':hover:not(:active)');
  });

  it('makes the visualizer itself the accessible mode control and removes the settings row', () => {
    const visualizer = appDocument.getElementById('visualizerCanvas');

    expect(visualizer?.getAttribute('role')).toBe('button');
    expect(visualizer?.getAttribute('tabindex')).toBe('0');
    // Its name carries the current mode, so a press cycles modes without
    // aria-pressed (hint and name copy rule, cycling controls).
    expect(visualizer?.hasAttribute('aria-pressed')).toBe(false);
    expect(visualizer?.getAttribute('aria-labelledby')).toBe(
      'visualizer-accessible-label visualizer-current-mode',
    );
    expect(visualizer?.getAttribute('aria-describedby')).toBe('visualizer-mode-hint');
    expect(appDocument.getElementById('visualizer-current-mode')?.getAttribute('data-i18n')).toBe(
      'player.visualizer_circular',
    );
    expect(appDocument.getElementById('grid-visualizer')).toBeNull();
    expect(settingsSource).not.toContain('musixquare-viz-mode');
    expect(appStylesheet).toMatch(
      /#visualizerCanvas\s*\{[\s\S]*?cursor:\s*pointer;[\s\S]*?touch-action:\s*manipulation;/u,
    );
    expect(appStylesheet).toMatch(
      /#visualizerCanvas:focus-visible\s*\{[\s\S]*?outline:\s*2px solid var\(--primary\);[\s\S]*?outline-offset:\s*-[1-9]\d*px;/u,
    );
  });

  it('uses native buttons for every invite-code copy action', () => {
    const inviteActions = [...appDocument.querySelectorAll('.invite-code-container')];

    expect(inviteActions).toHaveLength(3);
    expect(inviteActions.every((element) => element.tagName === 'BUTTON')).toBe(true);
    expect(inviteActions.every((element) => element.getAttribute('type') === 'button')).toBe(true);
  });

  it('gives the read-only host room code an accessible name', () => {
    const code = appDocument.getElementById('setup-code');
    const labelId = code?.getAttribute('aria-labelledby');

    expect(labelId).toBe('setup-host-code-label');
    expect(appDocument.getElementById(labelId ?? '')?.getAttribute('data-i18n')).toBe(
      'setup.enter_code_connect',
    );
  });

  // The page under a window, the toast included, is inert. The window's
  // hidden status repeats each toast for screen readers (src/ui/toast.ts), so
  // a failed press in a window that stays open is still answered.
  it.each([
    'setup-overlay',
    'demo-overlay',
    'media-source-overlay',
    'youtube-url-overlay',
    'dialog-overlay',
    'signaling-recovery-overlay',
    'account-dialog-overlay',
    'administrator-permissions-overlay',
    'language-dialog-overlay',
    'playlist-slots-overlay',
    'playlist-transfer-overlay',
    'manual-sync-overlay',
  ])('gives %s one hidden status that repeats toasts', (id) => {
    const overlay = appDocument.getElementById(id)!;
    const echoes = overlay.querySelectorAll('[data-toast-echo]');
    expect(echoes).toHaveLength(1);
    const status = echoes[0]!;
    // A screen reader stays inside the modal element itself.
    const modal = overlay.matches('[aria-modal="true"]')
      ? overlay
      : (overlay.querySelector('[aria-modal="true"]') ?? overlay);
    expect(modal.contains(status)).toBe(true);
    expect(status.closest('[aria-hidden="true"], [hidden]')).toBe(
      overlay.getAttribute('aria-hidden') === 'true' ? overlay : null,
    );
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(status.classList.contains('sr-only')).toBe(true);
    expect(status.textContent).toBe('');
  });

  it('keeps setup and media actions on the compact pre-audit surface', () => {
    const joinInput = appDocument.getElementById('setup-join-code');
    const localFile = appDocument.getElementById('btn-local-file');
    const fileInput = appDocument.getElementById('file-input') as HTMLInputElement | null;
    const mediaSourceOverlay = appDocument.getElementById('media-source-overlay');
    const systemAudio = appDocument.getElementById('btn-system-audio');
    const mainSync = appDocument.getElementById('btn-sync');
    const mainMedia = appDocument.getElementById('btn-media-source');
    const compactNavLabels = [
      ['nav-playlist', 'nav.playlist'],
      ['nav-connect', 'nav.connect'],
      ['nav-settings', 'nav.settings'],
    ] as const;

    expect(joinInput?.getAttribute('aria-describedby')).toBe('setup-guest-error');
    expect(appDocument.getElementById('setup-room-type-info')).toBeNull();
    expect(appDocument.getElementById('center-role-guide')).toBeNull();
    expect(appDocument.getElementById('media-local-file-description')).toBeNull();
    expect(appDocument.getElementById('media-system-audio-limits')).toBeNull();
    expect(localFile?.hasAttribute('aria-describedby')).toBe(false);
    expect(fileInput?.hidden).toBe(true);
    expect(mediaSourceOverlay?.contains(fileInput)).toBe(true);
    expect(systemAudio?.hasAttribute('aria-describedby')).toBe(false);
    expect(mainSync?.querySelector('.play-action-label')?.getAttribute('data-i18n')).toBe(
      'player.sync_compact',
    );
    expect(mainSync?.getAttribute('data-i18n-aria-label')).toBe('player.sync_aria');
    expect(
      mainMedia
        ?.querySelector('.play-action-media-content .play-action-label')
        ?.getAttribute('data-i18n'),
    ).toBe('player.play_media_compact');
    expect(
      mainMedia
        ?.querySelector('.play-action-stop-content .play-action-label')
        ?.getAttribute('data-i18n'),
    ).toBe('system_audio.stop');
    expect(mainMedia?.getAttribute('data-i18n-aria-label')).toBe('player.play_media');
    for (const [id, fullKey] of compactNavLabels) {
      const navButton = appDocument.getElementById(id);
      expect(navButton?.getAttribute('data-i18n-aria-label')).toBe(fullKey);
      expect(navButton?.getAttribute('aria-label')).toBeTruthy();
    }
    expect(appStylesheet).toMatch(
      /\.file-select-btn\s*\{[\s\S]*?height:\s*72px;[\s\S]*?padding:\s*0 20px;/u,
    );
    expect(playbackActionsStylesheet).toMatch(
      /\.play-action-buttons :is\(#btn-sync, #btn-media-source\)\s*\{[^}]*min-height:\s*56px;[^}]*height:\s*auto;[^}]*padding:\s*0;/u,
    );
    expect(playbackActionsStylesheet).toMatch(
      /\.play-actions-row\s*\{[^}]*--play-action-gap:\s*10px;[^}]*--play-action-padding-x:\s*14px;[^}]*--play-action-icon-size:\s*20px;[^}]*gap:\s*var\(--play-action-gap\);/u,
    );
    expect(playbackActionsStylesheet).toContain(
      'width: calc((100% - var(--play-action-gap)) / 2);',
    );
    expect(playbackActionsStylesheet).toContain(
      'width: calc(var(--play-action-slot-width, 100%) * 2 + var(--play-action-gap));',
    );
    expect(playbackActionsStylesheet).toMatch(
      /\.play-action-buttons\[data-sharing='true'\] \.play-action-stop-content\s*\{[^}]*width:\s*calc\(var\(--play-action-slot-width, 0px\) \* 2 \+ var\(--play-action-gap\)\);[^}]*min-width:\s*100%;/u,
    );
    expect(playbackActionsStylesheet).toMatch(
      /\.play-action-buttons:not\(\[data-motion-ready\]\)\[data-sharing='true'\] #btn-sync\s*\{\s*display:\s*none;/u,
    );
    expect(playbackActionsStylesheet).toMatch(
      /\.play-action-buttons:not\(\[data-motion-ready\]\) :is\(#btn-sync, #btn-media-source\),\s*\.play-action-buttons:not\(\[data-motion-ready\]\) :is\(#btn-sync, #btn-media-source\) > span\s*\{\s*transition:\s*none;/u,
    );
    expect(desktopStylesheet).toMatch(
      /\.play-action-buttons\s*\{[^}]*width:\s*calc\(160px \* 2 \+ var\(--play-action-gap\)\);[^}]*gap:\s*var\(--play-action-gap\);/u,
    );
    expect(playbackActionsStylesheet).toMatch(
      /\.play-action-buttons\s*\{[^}]*--play-action-padding-x:\s*16px;[^}]*--play-action-icon-size:\s*22px;/u,
    );
  });

  it('keeps the iOS audio primer rooted on trailing-slash invite documents', () => {
    const primer = appDocument.getElementById('silent-trigger');
    const source = primer?.getAttribute('src');

    expect(source).toBe('/dummy_audio.mp3');
    expect(new URL(source ?? '', 'https://musixquare.com/123456/').pathname).toBe(
      '/dummy_audio.mp3',
    );
  });

  it('connects each settings subtab button to a stable panel and exposes selection', () => {
    const buttons = [
      ...appDocument.querySelectorAll<HTMLButtonElement>('.subtab-pill[data-subtab]'),
    ];

    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      const panelId = button.getAttribute('aria-controls');
      const panel = appDocument.getElementById(panelId ?? '');
      expect(button.type).toBe('button');
      expect(panel?.dataset.panel).toBe(button.dataset.subtab);
      expect(button.getAttribute('aria-pressed')).toBe(
        button.classList.contains('active') ? 'true' : 'false',
      );
    }
  });

  it('exposes demo step selection without an invalid mixed-action tablist', () => {
    const navigation = appDocument.querySelector('.demo-step-nav');
    const steps = [...appDocument.querySelectorAll<HTMLElement>('[data-demo-step]')];
    const next = appDocument.querySelector('[data-demo-next]');

    // A label is read only with a role to carry it.
    expect(navigation?.getAttribute('role')).toBe('group');
    expect(navigation?.contains(next)).toBe(true);
    expect(steps).toHaveLength(3);
    expect(steps.map((step) => step.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(steps.every((step) => !step.hasAttribute('aria-selected'))).toBe(true);
  });

  it('gives the demo track list its rows as list items', () => {
    const list = appDocument.querySelector('.demo-track-list');
    expect(list?.getAttribute('role')).toBe('list');
    const rows = [...(list?.children ?? [])];
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.getAttribute('role') === 'listitem')).toBe(true);
  });

  it('marks the tab, section and help titles as headings', () => {
    const levels = (selector: string) =>
      [...appDocument.querySelectorAll(selector)]
        // The playlist's own name is the label of the button around it, and
        // the header keeps a heading of its own beside that button.
        .filter((title) => !title.closest('button'))
        .map((title) => [title.getAttribute('role'), title.getAttribute('aria-level')].join(' '));
    expect(levels('.tab-title')).toEqual(Array(4).fill('heading 2'));
    for (const selector of ['.section-title', '.help-title']) {
      expect(levels(selector).length).toBeGreaterThan(0);
      expect(new Set(levels(selector)), selector).toEqual(new Set(['heading 3']));
    }
  });

  it('names every tab, and the tab list, also where only the icons show', () => {
    const list = appDocument.querySelector('[role="tablist"].bottom-nav');
    expect(list?.getAttribute('data-i18n-aria-label')).toBe('nav.main_menu');
    const names = [...(list?.querySelectorAll('[role="tab"]') ?? [])]
      // Help leaves the icon row for the button beside the role badge.
      .filter((tab) => tab.id !== 'nav-guide')
      .map((tab) => tab.getAttribute('data-i18n-aria-label'));
    expect(names).toEqual(['nav.home', 'nav.playlist', 'nav.connect', 'nav.settings']);
  });

  it('keeps decoration and descriptions out of a read-through', () => {
    const pictures = [
      ...appDocument.querySelectorAll('.help-title svg, .ob-icon-circle svg, .wordmark-decor svg'),
    ];
    expect(pictures.length).toBeGreaterThan(14);
    expect(pictures.every((picture) => picture.closest('svg[aria-hidden], div[aria-hidden]'))).toBe(
      true,
    );
    // Hidden, they are still read with the control that points at them.
    for (const id of [
      'visualizer-accessible-label',
      'visualizer-current-mode',
      'visualizer-mode-hint',
      'chat-copy-hint',
      'manual-sync-range-hint',
    ]) {
      expect(appDocument.getElementById(id)?.hidden, id).toBe(true);
    }
  });

  it("folds the current demo step's hidden number so its label sits at the pill's centre", () => {
    // Owner decision 2026-11-05, from pictures: each step label starts with
    // its number, so the number shown on the dots (capped at 1em) folds its
    // width away on the current step. A step collapsing to a dot takes the
    // width back only after its label has faded, so the fading label stays
    // in place.
    const number = declarationsForSelector(
      '.demo-step-nav button:not(.demo-step-next)::before',
    ).join('');
    expect(number).toMatch(/max-width:\s*1em;/u);
    expect(number).toMatch(/overflow:\s*hidden;/u);
    expect(number).toMatch(/transition:\s*max-width 0\.16s ease,\s*opacity 0\.16s ease;/u);
    expect(
      declarationsForSelector('.demo-step-nav button.active:not(.demo-step-next)::before').join(''),
    ).toMatch(/max-width:\s*0;/u);
    const collapsing = declarationsForSelector(
      '.demo-step-nav button.is-collapsing:not(.demo-step-next)::before',
    ).join('');
    expect(collapsing).toMatch(/opacity:\s*0;/u);
    expect(collapsing).not.toMatch(/max-width:/u);
    // The width waits out the label's 0.16s fade, then takes 0.16s: the dot
    // has its whole number back when src/demo/mode.ts drops is-collapsing.
    expect(collapsing).toMatch(/transition-delay:\s*0\.16s, 0s;/u);
    expect(declarationsForSelector('.demo-step-nav button span').join('')).toMatch(
      /transition:\s*max-width 0\.24s cubic-bezier\(0\.4, 0, 0\.2, 1\),\s*opacity 0\.16s ease;/u,
    );
    expect(readFileSync(resolve('src/demo/mode.ts'), 'utf8')).toMatch(
      /const DEMO_STEP_COLLAPSE_MS = 320;/u,
    );
  });

  it("hands an opening demo step's number to its label at once, so the number never shows twice", () => {
    // Owner decision 2026-11-05, from frame pictures: as a dot opened, its
    // number took 0.16s to fade while the label's own number faded in beside
    // it, so the pill showed the number twice for up to 100 ms. On the
    // current step the number now goes at once, and the label is whole from
    // the first frame: at least 1ch wide, its first character, the tabular
    // digit, stands where the number stood, and its max-width unrolls the
    // rest (its size, weight and line box ease with it, below); its opacity
    // does not transition.
    const current = '.demo-step-nav button.active:not(.demo-step-next)';
    const number = declarationsForSelector(`${current}::before`).join('');
    expect(number).toMatch(/max-width:\s*0;/u);
    expect(number).toMatch(/transition:\s*none;/u);
    const label = declarationsForSelector(`${current} span`).join('');
    expect(label).toMatch(/min-width:\s*1ch;/u);
    expect(label).toMatch(
      /transition-property:\s*max-width, font-size, font-weight, line-height;/u,
    );
    expect(label).not.toMatch(/transition:/u);
    expect(declarationsForSelector('.demo-step-nav button.active span').join('')).toMatch(
      /opacity:\s*1;/u,
    );
    // The collapse stays as approved: src/demo/mode.ts takes .active off a
    // collapsing step, so its number and label run the base transitions
    // again, the label's 0.24s width and 0.16s fade and the number's width
    // after that fade.
    const collapsingNumber = declarationsForSelector(
      '.demo-step-nav button.is-collapsing:not(.demo-step-next)::before',
    ).join('');
    expect(collapsingNumber).not.toMatch(/transition(?:-property|-duration)?:/u);
    const collapsingLabel = declarationsForSelector(
      '.demo-step-nav button.is-collapsing span',
    ).join('');
    expect(collapsingLabel).toMatch(/max-width:\s*0;/u);
    expect(collapsingLabel).toMatch(/opacity:\s*0;/u);
    expect(collapsingLabel).not.toMatch(/(?:min-width|transition[a-z-]*):/u);
  });

  it("eases an opening demo step's number from the dot's size and weight into the pill's", () => {
    // Owner decision 2026-11-06, from frame pictures (option D): the label a
    // dot hands its number to waited at the pill's 13px and the selected
    // weight, so in the press frame the number jumped from the dot's 14px at
    // the unselected weight. A hidden step label now waits at the dot
    // number's size and weight, so the press frame draws the number as the
    // dot did, and it eases into the pill's size and the selected weight
    // while the label unrolls, on the unroll's 0.24s curve. A label that
    // folds away eases back toward them while it fades. Reduced motion
    // snaps them through the global transition-duration rule.
    const valueOf = (declarations: string, property: string): string | undefined =>
      new RegExp(`(?:^|[;{\\s])${property}:\\s*([^;]+);`, 'u').exec(declarations)?.[1]?.trim();
    const step = '.demo-step-nav button:not(.demo-step-next)';
    const number = declarationsForSelector(`${step}::before`).join('');
    const resting = declarationsForSelector(`${step} span`).join('');
    expect(valueOf(resting, 'font-size')).toBe('14px');
    expect(valueOf(resting, 'font-size')).toBe(valueOf(number, 'font-size'));
    expect(valueOf(resting, 'font-weight')).toBe('var(--font-weight-unselected)');
    expect(valueOf(resting, 'font-weight')).toBe(valueOf(number, 'font-weight'));
    expect(resting).toMatch(
      /transition:\s*max-width 0\.24s cubic-bezier\(0\.4, 0, 0\.2, 1\),\s*opacity 0\.16s ease,\s*font-size 0\.24s cubic-bezier\(0\.4, 0, 0\.2, 1\),\s*font-weight 0\.24s cubic-bezier\(0\.4, 0, 0\.2, 1\),\s*line-height 0\.24s cubic-bezier\(0\.4, 0, 0\.2, 1\);/u,
    );
    // The current step's label takes the pill's size, weight and line box,
    // and eases only its width, size, weight and line box, all on the
    // unroll's curve.
    const current = declarationsForSelector(
      '.demo-step-nav button.active:not(.demo-step-next) span',
    ).join('');
    expect(valueOf(current, 'font-size')).toBe('inherit');
    expect(valueOf(current, 'font-weight')).toBe('var(--font-weight-selected)');
    expect(declarationsForSelector('.demo-step-nav button.active').join('')).toMatch(
      /font-weight:\s*var\(--font-weight-selected\);/u,
    );
    expect(valueOf(current, 'transition-property')).toBe(
      'max-width, font-size, font-weight, line-height',
    );
    expect(valueOf(current, 'transition-duration')).toBe('0.24s');
    expect(valueOf(current, 'transition-timing-function')).toBe('cubic-bezier(0.4, 0, 0.2, 1)');
    expect(current).not.toMatch(/(?:transition|transition-delay|opacity):/u);
    // A folding label runs the resting transitions back to the number's
    // size, weight and line box; nothing else sizes, weights or sets the
    // line box of a step label, so on the wide tour too the label eases from
    // 14px into the pill's clamp(13px, 1vw, 15px), and the next button's
    // label keeps the pill's.
    expect(
      declarationsForSelector('.demo-step-nav button.is-collapsing span').join(''),
    ).not.toMatch(/(?:font-size|font-weight|line-height):/u);
    const sizedLabels = [appStylesheet, desktopStylesheet].flatMap((sheet) =>
      [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
        .map(([, selectors = '', body = '']) => ({
          selectors: selectors.replace(/\/\*[\s\S]*?\*\//gu, '').trim(),
          body,
        }))
        .filter(
          ({ selectors, body }) =>
            /\.demo-step-nav\b[^,]*\bspan\b/u.test(selectors) &&
            /(?:font-size|font-weight|line-height):/u.test(body),
        )
        .map(({ selectors }) => selectors),
    );
    expect(sizedLabels).toEqual([
      '.demo-step-nav button:not(.demo-step-next) span',
      '.demo-step-nav button.active:not(.demo-step-next) span',
    ]);
    expect(readFileSync(resolve('src/demo/mode.ts'), 'utf8')).toMatch(
      /const DEMO_STEP_COLLAPSE_MS = 320;/u,
    );
  });

  it("keeps an opening demo step's number on the dot number's line box in the press frame", () => {
    // Review of the 9.0.40 train: with the size and weight matched, the
    // waiting label still took the button's line-height 1.2 while the dot's
    // number has line-height 1. Both boxes are centred in the button, and
    // where the box lands decides how the baseline rounds, so at several
    // common widths (320, 430, 1000, 1280) the press frame drew the number
    // 1 CSS px above the dot and the unrolling label then eased it back
    // down. A hidden step label now also waits on the number's line box and
    // eases into the pill's (the button's line-height) with the rest.
    const valueOf = (declarations: string, property: string): string | undefined =>
      new RegExp(`(?:^|[;{\\s])${property}:\\s*([^;]+);`, 'u').exec(declarations)?.[1]?.trim();
    const step = '.demo-step-nav button:not(.demo-step-next)';
    const number = declarationsForSelector(`${step}::before`).join('');
    const resting = declarationsForSelector(`${step} span`).join('');
    expect(valueOf(number, 'line-height')).toBe('1');
    expect(valueOf(resting, 'line-height')).toBe(valueOf(number, 'line-height'));
    expect(resting).toMatch(/line-height 0\.24s cubic-bezier\(0\.4, 0, 0\.2, 1\)/u);
    // The pill's label takes the button's line box, as it did before 9.0.40.
    expect(valueOf(declarationsForSelector('.demo-step-nav button').join(''), 'line-height')).toBe(
      '1.2',
    );
    const current = declarationsForSelector(
      '.demo-step-nav button.active:not(.demo-step-next) span',
    ).join('');
    expect(valueOf(current, 'line-height')).toBe('inherit');
    expect(valueOf(current, 'transition-property')?.split(/,\s*/u)).toContain('line-height');
  });

  it('keeps one playlist add action without duplicating it in the empty state', () => {
    expect(appDocument.querySelectorAll('#btn-add-media')).toHaveLength(1);
    expect(appDocument.querySelector('#playlist-ui .list-empty-state button')).toBeNull();
  });

  it('keeps explanatory disabled actions focus-visible without expanding compact halos', () => {
    const largeActions = ['#btn-sync', '#btn-media-source'];
    const compactActions = ['#btn-add-media', '#btn-repeat', '#btn-shuffle'];

    for (const selector of [...largeActions, ...compactActions]) {
      const button = appDocument.querySelector<HTMLButtonElement>(selector);
      expect(button?.tagName, selector).toBe('BUTTON');
      expect(button?.hasAttribute('disabled'), selector).toBe(false);

      const disabledRule = declarationsForSelector(`${selector}[aria-disabled='true']`);
      expect(disabledRule, `${selector} disabled style`).toHaveLength(1);
      expect(disabledRule[0]).toMatch(/opacity:\s*var\(--unavailable-opacity\)\s*;/u);

      // Keyboard focus sits behind the keyboard gate (src/ui/hover-pointer.ts).
      const focusRule = declarationsForSelector(
        `:where(html:not([data-keyboard-navigation='off'])) ${selector}[aria-disabled='true']:focus-visible`,
      );
      expect(focusRule, `${selector} focus-visible style`).toHaveLength(1);
      expect(focusRule[0]).toMatch(/opacity:\s*1\s*;/u);
    }

    // Hover sits behind the runtime hover gate (src/ui/hover-pointer.ts).
    const gated = (selector: string, state: string) =>
      state === 'hover'
        ? `:where(html[data-hover-pointer]) ${selector}[aria-disabled='true']:hover`
        : `${selector}[aria-disabled='true']:${state}`;
    // Sync and Media take their states from css/playback-actions.css alone.
    for (const selector of largeActions) {
      for (const state of ['hover', 'active']) {
        expect(declarationsForSelector(gated(selector, state)), selector).toEqual([]);
      }
    }
    expect(playbackActionsStylesheet).toMatch(
      /:is\(#btn-sync, #btn-media-source\)\[aria-disabled='true'\]:hover \{\s*background: var\(--play-action-surface\);\s*\}/u,
    );
    expect(playbackActionsStylesheet).toMatch(
      /:is\(#btn-sync, #btn-media-source\)\[aria-disabled='true'\]:active \{\s*background: var\(--play-action-surface\);\s*transform: none;\s*\}/u,
    );

    for (const selector of compactActions) {
      for (const state of ['hover', 'active']) {
        const rules = declarationsForSelector(gated(selector, state));
        expect(rules, `${selector} ${state} style`).toHaveLength(1);
        expect(rules[0]).toMatch(/background:\s*transparent\s*;/u);
        expect(rules[0]).not.toContain('var(--surface-2)');
        if (state === 'active') expect(rules[0]).toMatch(/transform:\s*none\s*;/u);
      }
    }
  });

  it('keeps the chat composer bottom-aligned with a small optical lift for send', () => {
    expect(appStylesheet).toMatch(/\.chat-input-wrapper\s*\{[\s\S]*?align-items:\s*flex-end;/u);
    expect(appStylesheet).toMatch(/\.chat-send-btn\s*\{[\s\S]*?margin-bottom:\s*2px;/u);
    expect(appDocument.getElementById('chat-input')?.getAttribute('dir')).toBe('auto');
    expect(appDocument.getElementById('chat-pinned-notice-label')?.getAttribute('dir')).toBe(
      'auto',
    );
    expect(appDocument.getElementById('chat-pinned-notice-text')?.getAttribute('dir')).toBe('auto');
  });

  it('leaves the message two fifths of the closed chat line', () => {
    // Written out: with repeat() Chromium cuts a short message beside free room.
    expect(
      declarationsForSelector('.chat-preview-text:not([data-i18n])')
        .join('\n')
        .replace(/\s+/gu, ' '),
    ).toContain(`grid-template-columns: ${Array(5).fill('minmax(0, max-content)').join(' ')}`);
    expect(declarationsForSelector('.chat-preview-label').join('\n')).toContain(
      'grid-column: 1 / span 3',
    );
    expect(declarationsForSelector('.chat-preview-message').join('\n')).toContain(
      'grid-column: 4 / span 2',
    );
  });

  it('breaks chat text inside a word only when the word is longer than the line', () => {
    for (const selector of [
      '.chat-yt-title',
      '.chat-input',
      '.chat-bubble',
      '.chat-pinned-notice-text',
    ]) {
      const text = declarationsForSelector(selector).join('\n');
      expect(text, selector).toContain('overflow-wrap: anywhere');
      expect(text, selector).not.toContain('break-all');
      // Safari before 15.4 and Chromium 79 do not know `anywhere`.
      expect(text, selector).toContain('word-break: break-word');
    }
    // The Korean rule takes word-break for itself, so its fallback is here.
    expect(declarationsForSelector('html:lang(ko) .chat-bubble').join('\n')).toMatch(
      /overflow-wrap: break-word;\s*overflow-wrap: anywhere;/u,
    );
  });

  it('keeps Korean words whole in Help, the chat and a full notice', () => {
    for (const selector of [
      '.help-desc',
      '.chat-bubble',
      '.chat-input',
      '.chat-yt-title',
      '.chat-pinned-notice-text',
      '#dialog-overlay.dialog-reading .dialog-message',
    ]) {
      expect(declarationsForSelector(`html:lang(ko) ${selector}`).join('\n'), selector).toContain(
        'word-break: keep-all;',
      );
    }
  });

  it('draws the edge of the open chat sheet over its messages in contrast themes', () => {
    const edge = declarationsForSelector('.chat-drawer.open::after').join('\n');
    expect(edge).toContain('border: 1px solid CanvasText');
    expect(edge).toContain('pointer-events: none');
  });

  it('keeps the command list inside a short chat sheet', () => {
    const list = appStylesheet.match(/\.chat-cmd-suggest\s*\{([^}]*)\}/u)?.[1] ?? '';
    // Handle row 36px (16px above and below its 4px bar), composer 58px
    // (10px, a 40px line, 6px and the 2px underline), 4px between them.
    expect(list.replace(/\s+/gu, ' ')).toContain(
      '--chat-cmd-room: min( calc( var(--chat-live-height, var(--chat-snap-height)) - 98px - var(--safe-bottom) - var(--safe-nav-bottom, 0px) ), calc( var(--app-height, 100dvh) - var(--keyboard-view-top, 0px) - var(--keyboard-overlap, 0px) - 62px - var(--safe-nav-bottom, 0px) ) );',
    );
    expect(list).toMatch(
      /max-height:\s*min\(var\(--chat-cmd-fit, 234px\), var\(--chat-cmd-room\)\);/u,
    );
    // A list that fills the sheet hides the message text beside its corners.
    expect(list).toContain('clamp(0px, calc(234px - var(--chat-cmd-room)), 5px)');
    for (const [, shadow = ''] of appStylesheet.matchAll(
      /\.chat-cmd-suggest[^{}]*\{[^}]*?box-shadow:([^;]*);/gu,
    )) {
      expect(shadow).toContain('var(--chat-cmd-rim)');
    }
    expect(list).toMatch(/bottom:\s*calc\(100% \+ 4px\);/u);
    expect(list).toMatch(/overflow-y:\s*auto;/u);
  });

  it('puts a command description below its usage when its longest word does not fit beside it', () => {
    const row = declarationsForSelector('.chat-cmd-item').join('\n');
    const description = declarationsForSelector('.chat-cmd-desc').join('\n');
    expect(row).toContain('flex-wrap: wrap');
    expect(declarationsForSelector('.chat-cmd-usage').join('\n')).toContain('white-space: nowrap');
    // The zero basis leaves the longest word as the width that decides.
    expect(description).toContain('flex: 1 1 0');
    expect(description).toContain('overflow-wrap: break-word');
    expect(description).not.toContain('min-width');
  });

  it('paints the command list over the round button that goes to the newest message', () => {
    const layer = (name: string) => {
      const rule = appStylesheet.match(new RegExp(`\\n  \\.${name}\\s*\\{([^}]*)\\}`, 'u'))?.[1];
      return Number(rule?.match(/z-index:\s*(\d+);/u)?.[1]);
    };
    expect(layer('chat-cmd-suggest')).toBeGreaterThan(layer('chat-scroll-down-btn'));
  });

  it('uses content-sized wrappers for every collapsible audio control panel', () => {
    for (const id of ['woofer-cutoff-control', 'reverb-sliders-area', 'eq-sliders-area']) {
      const panel = appDocument.getElementById(id);
      // The settings Advanced panels are the shared downward reveal, closed
      // until their chip opens them.
      expect(panel?.classList.contains('reveal-panel'), id).toBe(true);
      expect(panel?.classList.contains('reverb-sliders-area'), id).toBe(true);
      expect(panel?.classList.contains('collapsed'), id).toBe(true);
      expect(panel?.children).toHaveLength(1);
      expect(panel?.firstElementChild?.classList.contains('collapsible-slider-content')).toBe(true);
    }
    expect(appStylesheet).not.toMatch(/#reverb-sliders-area:not\(\.collapsed\)[^{]*\{/u);
  });

  it('opens and closes every downward reveal on the one settings Advanced motion', () => {
    const declarationMap = (body: string | undefined): Record<string, string> => {
      const map: Record<string, string> = {};
      for (const part of (body ?? '').replace(/\/\*[\s\S]*?\*\//gu, '').split(';')) {
        const colon = part.indexOf(':');
        if (colon < 0) continue;
        map[part.slice(0, colon).trim()] = part
          .slice(colon + 1)
          .replace(/\s+/gu, ' ')
          .trim();
      }
      return map;
    };
    const rules = (selector: string) => declarationsForSelector(selector).map(declarationMap);
    const curve = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    const motion = [
      `grid-template-rows 0.35s ${curve}`,
      'opacity 0.25s ease',
      `padding-top 0.35s ${curve}`,
      `padding-bottom 0.35s ${curve}`,
      `margin-top 0.35s ${curve}`,
    ].join(', ');

    // Opening shows the content at once; closing keeps it visible until the
    // rows have folded, and only then hides it.
    const [open, reducedOpen, ...extraOpen] = rules('.reveal-panel');
    expect(open).toEqual({
      display: 'grid',
      'grid-template-rows': '1fr',
      overflow: 'hidden',
      opacity: '1',
      visibility: 'visible',
      transition: `${motion}, visibility 0s`,
    });
    const [closed, reducedClosed, ...extraClosed] = rules('.reveal-panel.collapsed');
    expect(closed).toEqual({
      'grid-template-rows': '0fr',
      opacity: '0',
      'padding-top': '0',
      'padding-bottom': '0',
      'margin-top': '0',
      'pointer-events': 'none',
      visibility: 'hidden',
      transition: `${motion}, visibility 0s 0.35s`,
    });
    expect(rules('.reveal-panel > *')).toEqual([
      { 'min-height': '0', 'min-width': '0', overflow: 'visible' },
    ]);
    // A locked Advanced panel dims like its buttons and still folds away.
    expect(rules('.reveal-panel.host-ctrl-locked:not(.collapsed)')).toEqual([
      { opacity: 'var(--unavailable-opacity)' },
    ]);
    expect(rules('.host-ctrl-locked')[0]).toMatchObject({
      opacity: 'var(--unavailable-opacity)',
    });
    // Under reduced motion every reveal and the device chevron change at once.
    expect(reducedOpen).toEqual({ transition: 'none !important' });
    expect(reducedClosed).toEqual({ transition: 'none !important' });
    expect([...extraOpen, ...extraClosed]).toEqual([]);
    expect(appStylesheet).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.reveal-panel,\s*\.reveal-panel\.collapsed,\s*\.device-expand-toggle svg \{\s*transition: none !important;\s*\}\s*\}/u,
    );

    // Each place keeps only its open spacing; .collapsed folds it to 0.
    // The settings panels reach 5px past their sliders on both sides, so a
    // slider's focus ring is not clipped; padding keeps the sliders in place.
    expect(rules('.reverb-sliders-area')).toEqual([{ padding: '24px 5px 0', margin: '0 -5px' }]);
    expect(rules('.device-sublist-reveal')).toEqual([{ 'padding-bottom': '16px' }]);
    // The track list's reveal reaches 4px past the list on the top and both
    // sides, so a sub-row's focus ring is not clipped; padding puts the list
    // back where it was, and those 4px leave taps to the parent row.
    expect(rules('.sub-playlist-reveal')).toEqual([
      { padding: '4px 4px 16px', margin: '-4px -4px 0', 'pointer-events': 'none' },
    ]);
    expect(rules('.sub-playlist-reveal:not(.collapsed) > .sub-playlist')).toEqual([
      { 'pointer-events': 'auto' },
    ]);
    const [deviceList] = rules('.device-sublist');
    expect(deviceList).toMatchObject({ padding: '0', margin: '0' });
    expect(deviceList).not.toHaveProperty('transition');
    expect(rules('.sub-playlist')[0]).toMatchObject({
      padding: '0',
      margin: '0',
      transition: 'opacity 0.18s ease',
    });

    // One reveal rule: no second grid-row motion and no display toggle that
    // would snap the device list.
    const allStylesheets = readdirSync(resolve('css'))
      .filter((name) => name.endsWith('.css'))
      .map((name) => readFileSync(resolve('css', name), 'utf8'))
      .join('\n');
    expect(allStylesheets.match(/grid-template-rows:\s*0fr/gu)).toHaveLength(1);
    expect(allStylesheets).not.toMatch(/\.device-sublist\[hidden\]/u);

    // The playlist's dimming and reduced-motion rules reach the track list
    // through its reveal, so they never fight the reveal's own opacity.
    expect(appStylesheet).not.toMatch(/\.playlist-entry[.\w-]*\s*>\s*\.sub-playlist(?![-\w])/u);
    expect(
      rules('.playlist-entry.is-reorder-source > .sub-playlist-reveal > .sub-playlist'),
    ).toEqual([{ opacity: '0.28' }]);
    // A row lifted by the keyboard has no ghost, so it is the one shown full.
    const keyboardRow = '.playlist-ul.is-keyboard-reordering .playlist-entry.is-reorder-source';
    expect(rules(`${keyboardRow} > .track-item`)).toEqual([
      { opacity: '1', background: 'var(--surface-2)' },
      // Windows contrast themes drop the surface; an outline takes its place.
      { outline: '1px solid CanvasText', 'outline-offset': '-1px' },
    ]);
    expect(rules(`${keyboardRow} > .sub-playlist-reveal > .sub-playlist`)).toEqual([
      { opacity: '1' },
    ]);
    expect(
      declarationsForSelector('.playlist-entry > .sub-playlist-reveal > .sub-playlist'),
    ).toHaveLength(1);
    expect(appStylesheet).toMatch(
      /\.playlist-exit-layer :is\(\.sub-playlist-reveal, \.expand-toggle\) \{\s*display: none;\s*\}/u,
    );
  });

  it('uses the official centered contenteditable for manual sync without an auto column', () => {
    const overlay = appDocument.getElementById('manual-sync-overlay');
    const editor = appDocument.getElementById('manual-sync-value');

    expect(overlay?.querySelector('#auto-sync-value')).toBeNull();
    expect(overlay?.querySelector('[data-i18n="player.auto_sync_label"]')).toBeNull();
    expect(editor?.tagName).toBe('DIV');
    expect(editor?.getAttribute('contenteditable')).toBe('true');
    expect(editor?.getAttribute('role')).toBe('textbox');
    expect(editor?.getAttribute('inputmode')).toBe('text');
    expect(editor?.getAttribute('enterkeyhint')).toBe('done');
    expect(editor?.getAttribute('aria-describedby')).toBe(
      'manual-sync-range-hint manual-sync-direction-hint',
    );
    // The panel says which way + and - move the sound, in view and on each nudge.
    const directionHint = appDocument.getElementById('manual-sync-direction-hint');
    expect(directionHint?.getAttribute('data-i18n')).toBe('player.manual_sync_hint');
    expect(directionHint?.classList.contains('sr-only')).toBe(false);
    expect(appStylesheet).toMatch(
      /@media \(max-height: 420px\) \{[^@]*\.sync-direction-hint\s*\{\s*display:\s*none;\s*\}/u,
    );
    for (const nudge of overlay?.querySelectorAll('.sync-nudge-btn') ?? []) {
      expect(nudge.getAttribute('aria-describedby')).toBe('manual-sync-direction-hint');
      expect(nudge.getAttribute('aria-label')).toBe(`${nudge.textContent} ms`);
    }
    expect(appDocument.getElementById('manual-sync-range-hint')?.textContent).toContain(
      '-9999 … +9999 ms',
    );
    expect(appDocument.getElementById('manual-sync-range-hint')?.hidden).toBe(true);
    expect(editor?.classList.contains('chat-input')).toBe(true);
    expect(editor?.parentElement?.classList.contains('chat-input-wrapper')).toBe(true);
    expect(declarationsForSelector('.sync-manual-input-wrapper').join('\n')).toMatch(
      /margin-bottom:\s*20px;\s*padding-bottom:\s*0;/u,
    );
    expect(appStylesheet).toMatch(/\.sync-manual-input\s*\{[\s\S]*?text-align:\s*center;/u);
    expect(appStylesheet).toMatch(/\.sync-manual-input\s*\{[\s\S]*?padding-block:\s*8px;/u);
  });

  it('draws the manual sync window as a shared dialog with its title and message', () => {
    const panel = appDocument.querySelector('#manual-sync-overlay > [role="dialog"]')!;
    const title = appDocument.getElementById('manual-sync-title')!;
    const hint = appDocument.getElementById('manual-sync-direction-hint')!;
    const field = panel.querySelector('.sync-manual-input-wrapper')!;

    expect([...panel.classList]).toEqual(['dialog', 'sync-glass-panel']);
    // The visible title names the window.
    expect(panel.getAttribute('aria-labelledby')).toBe(title.id);
    expect(panel.hasAttribute('aria-label')).toBe(false);
    expect(title.className).toBe('dialog-title');
    expect(title.getAttribute('data-i18n')).toBe('player.manual_sync_label');
    expect(title.parentElement?.className).toBe('dialog-header');
    // The message stands between the title and the field, and keeps its own
    // line breaks (pre-wrap), so the markup must not add any.
    expect(title.parentElement?.nextElementSibling).toBe(hint);
    expect(hint.nextElementSibling).toBe(field);
    expect([...hint.classList]).toEqual(['dialog-message', 'sync-direction-hint']);
    expect(hint.textContent).toBe(hint.textContent?.trim());
    // Type, colour and side stay the shared dialog's.
    for (const selector of ['.sync-direction-hint', '.sync-scroll-body > .dialog-header']) {
      expect(declarationsForSelector(selector).join('\n'), selector).not.toMatch(
        /font|color|line-height|text-align|align-items|justify-content/u,
      );
    }
    // The panel has its own entrance: .dialog's would play on top of it and
    // hold the closing panel visible.
    const own = declarationsForSelector('.sync-glass-panel')[0];
    expect(own).toContain('animation: none;');
    expect(appStylesheet.search(/^ {2}\.sync-glass-panel \{/mu)).toBeGreaterThan(
      appStylesheet.search(/^ {2}\.dialog \{/mu),
    );
    expect(own).not.toMatch(/background|border|width|overflow/u);
  });

  it('names what Enter does on the phone keyboard', () => {
    const hint = (id: string) => appDocument.getElementById(id)?.getAttribute('enterkeyhint');
    expect(hint('chat-input')).toBe('send');
    expect(hint('youtube-url-input')).toBe('search');
  });

  it('keeps the intentional contenteditable URL field and fixed-scale app surface', () => {
    const youtubeField = appDocument.getElementById('youtube-url-input');
    const youtubeSearch = appDocument.getElementById('youtube-search-btn');
    const youtubeInputWrapper = youtubeField?.closest('.yt-search-input-wrapper');
    expect(youtubeField?.tagName).toBe('DIV');
    expect(youtubeField?.getAttribute('contenteditable')).toBe('true');
    expect(youtubeField?.getAttribute('dir')).toBe('auto');
    expect(youtubeField?.getAttribute('aria-describedby')).toBe('youtube-preview-status');
    // The line under the box announces search progress and failure by itself.
    const youtubeStatus = appDocument.getElementById('youtube-preview-status');
    expect(youtubeStatus?.getAttribute('role')).toBe('status');
    expect(youtubeStatus?.getAttribute('aria-live')).toBe('polite');
    expect(youtubeStatus?.getAttribute('aria-atomic')).toBe('true');
    // A phone keyboard neither rewrites a name nor hides that Enter searches.
    expect(youtubeField?.getAttribute('autocorrect')).toBe('off');
    expect(youtubeField?.getAttribute('autocapitalize')).toBe('off');
    expect(youtubeField?.getAttribute('spellcheck')).toBe('false');
    expect(youtubeField?.getAttribute('enterkeyhint')).toBe('search');
    expect(youtubeInputWrapper?.contains(youtubeSearch ?? null)).toBe(true);
    expect(youtubeSearch?.tagName).toBe('BUTTON');
    expect((youtubeSearch as HTMLButtonElement | null)?.type).toBe('button');
    expect((youtubeSearch as HTMLButtonElement | null)?.disabled).toBe(true);
    expect(youtubeSearch?.getAttribute('aria-controls')).toBe('youtube-search-results');
    expect(youtubeSearch?.getAttribute('data-i18n-aria-label')).toBe('youtube.search_button');
    expect(appStylesheet).toMatch(
      /\.yt-search-input-wrapper\s*\{[\s\S]*?display:\s*flex;[\s\S]*?border-bottom:\s*2px solid var\(--surface-3\);/u,
    );
    expect(appStylesheet).toMatch(
      /\.yt-search-input-wrapper \.yt-intro-text\s*\{[\s\S]*?text-align:\s*start;[\s\S]*?border-bottom:\s*0;/u,
    );
    expect(appStylesheet).toMatch(
      /\.yt-search-submit-btn:not\(:disabled\)\s*\{[\s\S]*?color:\s*var\(--primary\);/u,
    );
    expect(appStylesheet).toMatch(
      /#youtube-url-overlay \.setup-join-area\s*\{[\s\S]*?text-align:\s*start;/u,
    );

    const viewport = appDocument.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    expect(viewport?.content).toContain('width=device-width');
    expect(viewport?.content).toContain('minimum-scale=1');
    expect(viewport?.content).toContain('maximum-scale=1');
    expect(viewport?.content).toContain('user-scalable=no');
    expect(platformSource).toContain("'gesturestart'");
    expect(platformSource).toContain("'gesturechange'");
    expect(platformSource).toContain("'gestureend'");
    expect(platformSource).toContain('preventIOSPinchZoom();');
    expect(declarationsForSelector('*').join('\n')).toMatch(/touch-action:\s*manipulation\s*;/u);
    for (const selector of ['html', 'body', '*']) {
      expect(declarationsForSelector(selector).join('\n')).not.toMatch(/touch-action:\s*none\b/u);
    }
  });

  it('keeps Space as the only unmodified single-key playback shortcut', () => {
    const shortcutSource = readFileSync(resolve('src/ui/keyboard-shortcuts.ts'), 'utf8');

    expect(shortcutSource).toContain("event.code === 'Space'");
    expect(shortcutSource).not.toMatch(/\.key === ['"][pPsScC]['"]/u);
  });

  it('publishes a cached-navigation launch as degraded bootstrap readiness', () => {
    expect(appRuntimeSource).toContain('NAVIGATION_SOURCE_EVENT');
    expect(appRuntimeSource).toContain(
      "bootstrapReadiness.recordFallback('CachedNavigation', 'orchestration')",
    );
    expect(appRuntimeSource).toContain(
      "document.documentElement.dataset.mxqrNavigationSource === 'cache-fallback'",
    );
    expect(appRuntimeSource).toContain("detail?.source === 'cache-fallback'");
  });

  it('announces a controller-confirmed update only after bootstrap is ready', () => {
    const completionCheck = appRuntimeSource.indexOf('if (updateCompletion)');
    const readinessPublish = appRuntimeSource.lastIndexOf(
      'publishBootstrapReadiness();',
      completionCheck,
    );

    expect(completionCheck).toBeGreaterThanOrEqual(0);
    expect(readinessPublish).toBeGreaterThanOrEqual(0);
    expect(completionCheck).toBeGreaterThan(readinessPublish);
    expect(appRuntimeSource).toContain('sessionStorage.removeItem(UPDATE_COMPLETION_KEY)');
    expect(appRuntimeSource).toContain('showToast(updateCompletion)');
  });

  // Owner decision (2026-10-28): Close, Back and Escape on the lazy-feature
  // recovery dialog are a choice, so declining shows no error toast after it
  // (it read like an error after a choice). Real failures keep theirs: a
  // dialog that cannot open shows its own message as a toast (showDialog's
  // fallback), and a failed presentation or a reload that returns to the
  // stale document show error.network_generic.
  it('shows no error toast after a deliberate decline of the lazy-feature recovery', () => {
    const recoveryStart = appRuntimeSource.indexOf('const runLazyFeatureRecovery');
    const recoveryEnd = appRuntimeSource.indexOf('\n// bootstrap.js', recoveryStart);
    const recoverySource = appRuntimeSource.slice(recoveryStart, recoveryEnd);
    const hook = (name: string, next: string) =>
      recoverySource.slice(recoverySource.indexOf(`${name}(`), recoverySource.indexOf(`${next}(`));

    expect(recoverySource).toContain("return result.action === 'ok' ? 'accept' : 'decline';");
    expect(hook('onDeclined', 'onRecovered')).not.toContain('showToast');
    expect(hook('onRecovered', 'onPresentationFailure')).toContain(
      "showToast(t('error.network_generic'))",
    );
    expect(recoverySource.slice(recoverySource.indexOf('onPresentationFailure('))).toContain(
      "showToast(t('error.network_generic'))",
    );
  });

  it('turns a terminal lazy-feature failure into an explicit reload action', () => {
    const recoveryStart = appRuntimeSource.indexOf('const runLazyFeatureRecovery');
    const recoveryEnd = appRuntimeSource.indexOf('\n// bootstrap.js', recoveryStart);
    const recoverySource = appRuntimeSource.slice(recoveryStart, recoveryEnd);
    const presentStart = recoverySource.indexOf('async present(');
    const presentSource = recoverySource.slice(
      presentStart,
      recoverySource.indexOf('\n  reload(', presentStart),
    );
    const connectBoundaryStart = appRuntimeSource.indexOf("safeInit('Connect'");
    const connectBoundaryEnd = appRuntimeSource.indexOf(
      "safeInit('CustomScrollbars'",
      connectBoundaryStart,
    );
    const connectBoundary = appRuntimeSource.slice(connectBoundaryStart, connectBoundaryEnd);
    const announcementBoundaryStart = appRuntimeSource.indexOf("safeInit('AnnouncementPolling'");
    const announcementBoundaryEnd = appRuntimeSource.indexOf(
      "safeInit('ProRoomBranding'",
      announcementBoundaryStart,
    );
    const announcementBoundary = appRuntimeSource.slice(
      announcementBoundaryStart,
      announcementBoundaryEnd,
    );

    expect(appRuntimeSource).toContain("bus.on('app:lazy-feature-load-failed'");
    expect(appRuntimeSource).toContain("buttonText: t('common.refresh')");
    // Owner decision 2026-10-11: the recovery dialog keeps opening in rooms
    // and uses its own copy instead of the waiting-worker update dialog's
    // title and message.
    expect(recoverySource).toContain("title: t('dialog.feature_refresh_title')");
    // Offline room guidance: a feature that failed while the browser reported
    // no network was not removed by an update, so the same dialog, with the
    // same title and actions, names the network instead. The record is the
    // one of the moment the feature failed (core/lazy-feature-failure.ts).
    expect(presentSource).toMatch(
      /wasOfflineLazyFeatureFailure\([\w.]+\)\s*\?\s*'error\.network_issue'\s*:\s*'dialog\.feature_refresh_msg'/u,
    );
    expect(presentSource).not.toContain("message: t('dialog.feature_refresh_msg')");
    expect(recoverySource).toContain("buttonText: t('common.refresh')");
    expect(recoverySource).not.toContain('dialog.sw_update_');
    // Owner decision 2026-10-28, reversing 2026-10-11 decision 7: Close sits
    // on the left of Refresh. Closing declines like Back, so only that feature
    // stays unopened and the room stays as it is.
    expect(recoverySource).toContain("secondaryText: t('common.close')");
    expect(recoverySource).toContain("return result.action === 'ok' ? 'accept' : 'decline';");
    // No abort signal or room check that would hide or retract it in a room
    // the way the waiting-worker update dialog was before 2026-10-17.
    expect(recoverySource).not.toMatch(/signal:|appRole|Deferred/u);
    expect(appRuntimeSource).toContain("scheduleDocumentReload(t('dialog.refreshing_session')");
    expect(recoverySource).toContain("showToast(t('error.network_generic'))");
    expect(recoverySource.match(/reportLazyFeatureLoadFailure\(/gu)).toHaveLength(1);
    expect(connectBoundary).toContain("bus.emit('app:lazy-feature-load-failed', 'connect', ");
    expect(connectBoundary).not.toContain('loading = null');
    expect(appRuntimeSource).not.toContain(
      "import { initAnnouncementPolling } from './ui/announcement.ts'",
    );
    expect(announcementBoundary).toContain("import('./ui/announcement.ts')");
    expect(announcementBoundary).toContain('subscribeRoomAuthorityLifecycle(loadIfActive)');
    expect(announcementBoundary).toContain("getRoomContext().role !== 'idle'");
    expect(announcementBoundary).toContain(
      "bus.emit('app:lazy-feature-load-failed', 'announcement', ",
    );
    expect(announcementBoundary).not.toContain('loading = null');
  });

  // Offline room guidance: the Connect runtime and the announcement poller
  // latch a failed import for the document and report it again on every later
  // trigger. Wrapped when it fails, the latched error keeps the network state
  // of that moment: a chunk that failed offline still names the network after
  // the network returns, and one that failed online keeps the update copy when
  // it is triggered again offline. app.ts has no seam for these boundaries, so
  // this is a source contract.
  it.each([
    ['connect', "safeInit('Connect'", "safeInit('CustomScrollbars'"],
    ['announcement', "safeInit('AnnouncementPolling'", "safeInit('ProRoomBranding'"],
  ])(
    'keeps the network state of the moment the latched %s feature failed',
    (feature, start, end) => {
      const boundaryStart = appRuntimeSource.indexOf(start);
      const boundary = appRuntimeSource.slice(
        boundaryStart,
        appRuntimeSource.indexOf(end, boundaryStart),
      );
      const reportLatched = `bus.emit('app:lazy-feature-load-failed', '${feature}', loadFailure)`;

      expect(boundary).toContain(`loadFailure = createLazyFeatureLoadError('${feature}', error)`);
      // The first report and every later one carry that same latched error.
      expect(boundary.split(reportLatched)).toHaveLength(3);
      expect(boundary).not.toContain(
        `bus.emit('app:lazy-feature-load-failed', '${feature}', error)`,
      );
    },
  );

  it('places settings sync last in General and keeps one lock around every Audio section', () => {
    const generalPanel = appDocument.querySelector<HTMLElement>(
      '.settings-subtab-panel[data-panel="general"]',
    );
    const audioPanel = appDocument.querySelector<HTMLElement>(
      '.settings-subtab-panel[data-panel="audio"]',
    );
    const roleSection = audioPanel?.querySelector('#grid-standard')?.closest('.section-group');
    const syncSection = appDocument.getElementById('settings-sync-section');
    const reverbSection = audioPanel?.querySelector('#grid-reverb')?.closest('.section-group');

    expect(generalPanel?.contains(syncSection)).toBe(true);
    expect(audioPanel?.contains(syncSection)).toBe(false);
    expect(syncSection?.closest('.youtube-settings-disabled-wrap')).toBeNull();
    expect(roleSection?.closest('.youtube-settings-disabled-wrap')).not.toBeNull();
    expect(reverbSection?.closest('.youtube-settings-disabled-wrap')).not.toBeNull();
    expect(roleSection?.closest('.youtube-settings-disabled-wrap')).toBe(
      reverbSection?.closest('.youtube-settings-disabled-wrap'),
    );

    const generalSections = [...(generalPanel?.querySelectorAll('.section-group') ?? [])];
    expect(generalSections.at(-1)).toBe(syncSection);

    const audioLock = audioPanel?.querySelector('.youtube-settings-disabled-wrap');
    const audioSections = [...(audioPanel?.querySelectorAll('.section-group') ?? [])];
    expect(audioPanel?.querySelectorAll('.youtube-settings-disabled-wrap')).toHaveLength(1);
    expect(audioSections.length).toBeGreaterThan(1);
    expect(audioSections.every((section) => audioLock?.contains(section))).toBe(true);
  });

  it('shows settings-sync indicators only on the three synchronized effect headers', () => {
    const removedLegacySurface = [appSource, appStylesheet, settingsSource].join('\n');
    expect(removedLegacySurface).not.toContain('badge-host-ctrl');
    expect(removedLegacySurface).not.toContain('settings.host_ctrl');
    expect(removedLegacySurface).not.toContain('settings.self_ctrl');

    const roleSection = appDocument.getElementById('grid-standard')?.closest('.section-group');
    expect(roleSection?.querySelector('[data-settings-sync-indicator]')).toBeNull();

    const expectedEffectTitles = [
      'settings-reverb-title',
      'settings-eq-title',
      'settings-virtual-effects-title',
    ];
    const indicators = [
      ...appDocument.querySelectorAll<HTMLElement>('[data-settings-sync-indicator]'),
    ];
    expect(indicators).toHaveLength(expectedEffectTitles.length);
    expect(
      indicators.map(
        (indicator) =>
          indicator.closest('.section-header-row')?.querySelector<HTMLElement>('.section-title')
            ?.id,
      ),
    ).toEqual(expectedEffectTitles);
    for (const indicator of indicators) {
      expect(indicator.tagName).toBe('BUTTON');
      expect((indicator as HTMLButtonElement).type).toBe('button');
      // Shown only while sync is on, so its name is the feature and the tap
      // toast says that it is on.
      expect(indicator.getAttribute('data-i18n-aria-label')).toBe('settings.sync_settings');
      expect(indicator.hasAttribute('hidden')).toBe(true);
      expect(indicator.parentElement?.classList.contains('settings-sync-indicator-slot')).toBe(
        true,
      );
    }

    const indicatorSlotRule = appStylesheet.match(
      /\.settings-sync-indicator-slot\s*\{([^}]*)\}/,
    )?.[1];
    expect(indicatorSlotRule).toMatch(/position:\s*relative\s*;/);
    expect(indicatorSlotRule).toMatch(/width:\s*32px\s*;/);
    expect(indicatorSlotRule).toMatch(/height:\s*0\s*;/);
    expect(indicatorSlotRule).toMatch(/flex:\s*0\s+0\s+32px\s*;/);
    expect(indicatorSlotRule).toMatch(/align-self:\s*center\s*;/);

    const indicatorRule = appStylesheet.match(/\.settings-sync-indicator\s*\{([^}]*)\}/)?.[1];
    expect(indicatorRule).toMatch(/position:\s*absolute\s*;/);
    expect(indicatorRule).toMatch(/top:\s*50%\s*;/);
    expect(indicatorRule).toMatch(/transform:\s*translateY\(-50%\)\s*;/);
    expect(indicatorRule).toMatch(/width:\s*32px\s*;/);
    expect(indicatorRule).toMatch(/height:\s*32px\s*;/);

    const hiddenIndicatorRule = appStylesheet.match(
      /\.settings-sync-indicator\[hidden\]\s*\{([^}]*)\}/,
    )?.[1];
    expect(hiddenIndicatorRule).toMatch(/display:\s*none\s*;/);
  });

  it('keeps every settings-sync icon backed by direct non-empty SVG geometry', () => {
    const onButton = appDocument.querySelector<HTMLButtonElement>(
      '#grid-settings-sync [data-settings-sync="on"]',
    );
    const icons = [
      onButton?.querySelector<SVGSVGElement>(':scope > svg'),
      ...[...appDocument.querySelectorAll<HTMLElement>('[data-settings-sync-indicator]')].map(
        (indicator) => indicator.querySelector<SVGSVGElement>(':scope > svg'),
      ),
    ];

    expect(icons).toHaveLength(4);
    const pathData = icons.map((icon) => {
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(icon?.querySelector(':scope > use, :scope > defs, :scope > symbol')).toBeNull();
      const paths = icon?.querySelectorAll<SVGPathElement>(':scope > path[d]');
      expect(paths).toHaveLength(1);
      return paths?.item(0).getAttribute('d')?.trim();
    });
    expect(pathData.every(Boolean)).toBe(true);
    expect(new Set(pathData).size).toBe(1);
  });

  it('associates every settings description with its own control group', () => {
    const descriptions = [
      [
        '#grid-lang',
        'settings-language-title',
        'settings-language-description',
        'settings.language_desc',
      ],
      ['#grid-theme', 'settings-theme-title', 'settings-theme-description', 'settings.theme_desc'],
      [
        '#grid-ui-sounds',
        'settings-ui-sounds-title',
        'settings-ui-sounds-description',
        'settings.ui_sounds_desc',
      ],
      [
        '#grid-settings-sync',
        'settings-sync-title',
        'settings-sync-description',
        'settings.sync_settings_desc',
      ],
      [
        '#grid-standard',
        'settings-role-title',
        'settings-role-description',
        'settings.role_center_desc',
      ],
      [
        '#grid-reverb',
        'settings-reverb-title',
        'settings-reverb-description',
        'settings.reverb_desc',
      ],
      ['#grid-eq', 'settings-eq-title', 'settings-eq-description', 'settings.eq_desc'],
      [
        '#grid-virtual-effects',
        'settings-virtual-effects-title',
        'settings-virtual-effects-description',
        'settings.virtual_effects_desc',
      ],
    ] as const;

    for (const [controlSelector, titleId, descriptionId, translationKey] of descriptions) {
      const control = appDocument.querySelector<HTMLElement>(controlSelector);
      const description = appDocument.getElementById(descriptionId);

      expect(description?.getAttribute('data-i18n'), descriptionId).toBe(translationKey);
      expect(control?.getAttribute('role'), controlSelector).toBe('group');
      expect(control?.getAttribute('aria-labelledby'), controlSelector).toBe(titleId);
      expect(control?.getAttribute('aria-describedby'), controlSelector).toBe(descriptionId);
      expect(control?.closest('.section-group'), controlSelector).toBe(
        description?.closest('.section-group'),
      );
    }

    expect(appDocument.querySelectorAll('#tab-settings .settings-option-description')).toHaveLength(
      descriptions.length,
    );
  });

  it('keeps the virtual effects in one independent-toggle group without legacy grids', () => {
    expect(appDocument.querySelectorAll('#grid-virtual-effects')).toHaveLength(1);
    expect(appDocument.querySelector('#grid-surround')).toBeNull();
    expect(appDocument.querySelector('#grid-vbass')).toBeNull();
    expect(appDocument.querySelector('#grid-exciter')).toBeNull();

    const controls = [
      ...appDocument.querySelectorAll<HTMLButtonElement>(
        '#grid-virtual-effects [data-virtual-effect]',
      ),
    ];
    expect(controls.map((control) => control.dataset.virtualEffect)).toEqual([
      'bass',
      'treble',
      'surround',
      'off',
    ]);
    expect(controls.every((control) => control.type === 'button')).toBe(true);
    expect(controls.every((control) => control.hasAttribute('aria-pressed'))).toBe(true);
  });

  it('announces the currently selected device role from the role control group', () => {
    const title = appDocument.getElementById('settings-role-title');
    const description = appDocument.getElementById('settings-role-description');
    const roleGroup = appDocument.getElementById('grid-standard');

    expect(title).not.toBeNull();
    expect(description?.getAttribute('data-i18n')).toBe('settings.role_center_desc');
    expect(description?.getAttribute('aria-live')).toBe('polite');
    expect(description?.getAttribute('aria-atomic')).toBe('true');
    expect(roleGroup?.getAttribute('role')).toBe('group');
    expect(roleGroup?.getAttribute('aria-labelledby')).toBe('settings-role-title');
    expect(roleGroup?.getAttribute('aria-describedby')).toBe('settings-role-description');
  });

  it('preserves role-description line breaks with supporting-copy spacing', () => {
    const roleDescriptionRule = appStylesheet.match(
      /\.settings-option-description\.settings-role-description\s*\{([^}]*)\}/,
    )?.[1];

    expect(roleDescriptionRule).toBeDefined();
    expect(roleDescriptionRule).toMatch(/white-space:\s*pre-line\s*;/);
    expect(roleDescriptionRule).toMatch(/margin-bottom:\s*24px\s*;/);
  });

  it('lets Japanese and Chinese lines under a field wrap inside unbroken runs', () => {
    // keep-all forbids breaks inside a Japanese or Chinese run, so a long
    // sentence such as the PRO room-full detail would be clipped by the setup
    // area without the same override the other keep-all setup copy uses.
    // Owner decision (2026-11-03): the setup code line, the dialog hint and the
    // YouTube status line share one line rule, and the override covers all
    // three in ja, zh-Hans and zh-Hant.
    const sharedLine = appStylesheet.match(
      /:is\(\.setup-inline-error, \.dialog-hint, \.yt-preview-meta\) \{([^}]*)\}/u,
    )?.[1];
    expect(sharedLine).toBeDefined();
    expect(sharedLine).toMatch(/word-break:\s*keep-all\s*;/);
    expect(sharedLine).toMatch(/overflow-wrap:\s*anywhere\s*;/);
    for (const lang of ['ja', 'zh-Hans', 'zh-Hant']) {
      for (const line of ['.setup-inline-error', '.dialog-hint', '.yt-preview-meta']) {
        const rules = declarationsForSelector(`html:lang(${lang}) ${line}`).join('\n');
        expect(rules, `${lang} ${line}`).toMatch(/word-break:\s*normal\s*;/);
        expect(rules, `${lang} ${line}`).toMatch(/overflow-wrap:\s*anywhere\s*;/);
        expect(rules, `${lang} ${line}`).toMatch(/line-break:\s*strict\s*;/);
      }
    }
  });

  it('lets Japanese and Chinese setup, slide and tour copy wrap inside unbroken runs', () => {
    for (const lang of ['ja', 'zh-Hans', 'zh-Hant']) {
      for (const copy of [
        '.setup-header-text p',
        '.ob-slide .ob-desc',
        '.demo-step-copy p',
        '.demo-step-body',
      ]) {
        const rules = declarationsForSelector(`html:lang(${lang}) ${copy}`).join('\n');
        expect(rules, `${lang} ${copy}`).toMatch(/word-break:\s*normal\s*;/);
        expect(rules, `${lang} ${copy}`).toMatch(/line-break:\s*strict\s*;/);
      }
    }
  });

  it('keeps settings descriptions on the desktop title and control inset', () => {
    const descriptionRule = desktopStylesheet.match(
      /\.settings-option-description\s*\{([^}]*)\}/,
    )?.[1];

    expect(descriptionRule).toBeDefined();
    expect(descriptionRule).toMatch(/margin:\s*-8px\s+20px\s+16px\s*;/);

    expect(appStylesheet).not.toMatch(
      /#youtube-settings-disabled-wrap\s*>\s*\.section-group:last-of-type/,
    );
    expect(desktopStylesheet).not.toMatch(
      /#youtube-settings-disabled-wrap\s*>\s*\.section-group:last-of-type/,
    );
  });

  it('lets components own their shape without a global button exclusion list', () => {
    const scannerShapeRules = declarationsForSelector('.setup-qr-scan-button');

    expect(appStylesheet).not.toMatch(/button:not\(\.ch-opt\)/u);
    expect(appStylesheet).toMatch(/--radius-pill:\s*999px\s*;/u);
    for (const selector of ['.file-select-btn', '.accent-action-btn', '.leave-session-btn']) {
      expect(declarationsForSelector(selector).join('\n'), selector).toMatch(
        /border-radius:\s*var\(--radius-pill\)\s*;/u,
      );
    }
    expect(scannerShapeRules.some((rule) => /border-radius:\s*0\s*;/u.test(rule))).toBe(true);
    expect(youtubeIframeSource).toMatch(
      /overlay\.style\.cssText\s*=\s*`[\s\S]*?border:0;border-radius:0;padding:0;/u,
    );
  });

  it('preserves the row-hover transition from track number to reorder grip on hybrid input', () => {
    expect(appStylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\)\s+\.playlist-reorder-handle:hover\s*\{\s*color:\s*var\(--primary\);/,
    );
    expect(appStylesheet).not.toMatch(/@media\s*\([^)]*hover:\s*hover\)/);
    expect(appStylesheet).toMatch(
      /\.track-item:hover\s+\.playlist-reorder-handle\s+\.track-idx\s*\{[^}]*opacity:\s*0/,
    );
    expect(appStylesheet).toMatch(
      /\.track-item:hover\s+\.playlist-reorder-handle\s+\.playlist-reorder-grip\s*\{[^}]*opacity:\s*1/,
    );
  });

  it('gives the enabled play button a pointer cursor while keeping aria-disabled not-allowed', () => {
    expect(declarationsForSelector('.play-fab').join('\n')).toMatch(/cursor:\s*pointer\s*;/u);
    expect(declarationsForSelector(".play-fab[aria-disabled='true']").join('\n')).toMatch(
      /cursor:\s*not-allowed\s*;/u,
    );
  });
});
