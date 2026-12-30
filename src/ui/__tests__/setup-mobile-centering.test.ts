import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

async function stylesheetLayer(name: string): Promise<string> {
  const css = await readFile('css/style.css', 'utf8');
  const start = css.indexOf(`@layer ${name} {`);
  if (start < 0) throw new Error(`Missing @layer ${name}`);
  const next = css.indexOf('\n@layer ', start + 1);
  return css.slice(start, next < 0 ? undefined : next);
}

describe('phone portrait setup centering', () => {
  it('centers the visible middle block between the header and the actions', async () => {
    // The components layer gives the carousel `flex: 1`; only a later layer
    // can make it shrink to its content so the auto margins have room.
    const responsive = await stylesheetLayer('responsive');
    const blocks = [
      ...responsive.matchAll(
        /@media \(max-width: 719\.98px\) and \(orientation: portrait\) \{\n([\s\S]*?)\n {2}\}/g,
      ),
    ].map((match) => match[1] ?? '');
    const block = blocks.find((body) => body.includes('#setup-welcome-area > .ob-slider-block'));

    expect(block).toBeDefined();
    expect(block).toMatch(
      /#setup-code-area > \.setup-host-invite-stage,\s*#setup-join-area > \.setup-guest-qr-stage \{\s*margin-top: auto;\s*\}/,
    );
    expect(block).toMatch(
      /#setup-code-area > \.setup-code-area-bottom,\s*#setup-join-area > \.setup-code-area-bottom \{\s*margin-bottom: auto;\s*\}/,
    );
    expect(block).toMatch(
      /#setup-code-area > \.setup-code-area-bottom \{\s*padding-bottom: calc\(\s*0\.08 \* min\(272px, 56vw, 36vh, max\(112px, calc\(100vh - 380px\)\)\) - 4\.5px\s*\);\s*padding-bottom: calc\(\s*0\.08 \* min\(272px, 56vw, 36dvh, max\(112px, calc\(100dvh - 380px\)\)\) - 4\.5px\s*\);\s*\}/,
    );
    // The join screen's spacers count the scanner's inset instead.
    expect(block).toMatch(
      /#setup-join-area > \.setup-code-area-bottom \{\s*margin-top: 14px;\s*padding-bottom: 13px;\s*\}/,
    );
    expect(block).toMatch(
      /#setup-welcome-area > \.ob-slider-block \{\s*flex: none;\s*margin-block: auto;\s*padding-bottom: 9px;\s*\}/,
    );
  });

  it('gives up the space around the block, then QR size, before a short screen scrolls', async () => {
    const responsive = await stylesheetLayer('responsive');
    const areas = ['#setup-welcome-area', '#setup-code-area', '#setup-join-area'];
    // 24px under the header plus a 32px spacer: the shared 56px while it fits.
    expect(responsive).toMatch(
      new RegExp(
        `${areas.map((area) => `${area} > \\.setup-header-text`).join(',\\s*')} \\{\\s*order: -1;\\s*margin-bottom: 24px;`,
      ),
    );
    expect(responsive).toMatch(
      new RegExp(
        `${areas.flatMap((area) => [`${area}::before`, `${area}::after`]).join(',\\s*')} \\{\\s*content: '';\\s*flex: 0 1 32px;`,
      ),
    );
    // The way from the scanner to the code on the join screen shrinks with them:
    // 20px and the scanner's own inset of it (owner decision 2026-12-30). Their
    // shrink factor lets the scanner keep its size until they are used up.
    expect(responsive).toMatch(
      /#setup-join-area::before,\s*#setup-join-area::after \{\s*flex: 0 1000 calc\(32px \+ 0\.08 \* var\(--setup-scanner-size\)\);\s*min-height: 9px;\s*\}/,
    );
    expect(responsive).toMatch(
      /#setup-join-area > \.setup-code-gap \{\s*display: block;\s*flex: 0 1000 calc\(20px \+ 0\.08 \* var\(--setup-scanner-size\)\);\s*\}/,
    );
    expect(responsive).toMatch(
      /#setup-code-area \.setup-host-qr \{\s*width: min\(272px, 56vw, 36vh, max\(112px, calc\(100vh - 380px\)\)\);\s*width: min\(272px, 56vw, 36dvh, max\(112px, calc\(100dvh - 380px\)\)\);\s*\}/,
    );
    expect(responsive).toMatch(
      /#setup-join-area \{\s*--setup-scanner-size: min\(272px, 56vw, 36vh\);\s*\}\s*@supports \(height: 1dvh\) \{\s*#setup-join-area \{\s*--setup-scanner-size: min\(272px, 56vw, 36dvh\);\s*\}\s*\}/,
    );
    expect(responsive).toMatch(
      /#setup-join-area > \.setup-guest-qr-stage \{\s*flex: 0 1 calc\(0\.84 \* var\(--setup-scanner-size\)\);\s*grid-template-rows: 100%;\s*width: 100%;\s*min-height: 60px;\s*aspect-ratio: auto;\s*\}/,
    );
  });

  it('keeps the gaps the bottom paddings are derived from', async () => {
    // Above the block: the header's 56px margin (24px and the spacer here), ~5px of line spacing under a
    // 16px / 1.5 subtitle, and the 8% transparent inset of the QR square (a
    // two-module margin around a 21-module code) or the 84% scan button. Below
    // it: the actions' 16px top padding, the nav row's 8px margin, and ~17.5px
    // under the 32px code digits. Change them together.
    const css = await readFile('css/style.css', 'utf8');
    const invite = await readFile('src/core/invite-qr.ts', 'utf8');

    expect(css).toMatch(/\.setup-header-text \{\s*width: 100%;\s*margin-bottom: 56px;/);
    expect(css).toMatch(/\.setup-header-text p \{\s*font-size: 16px;[^}]*line-height: 1\.5;/);
    expect(css).toMatch(
      /\.ob-actions \{[^}]*padding: 16px 28px calc\(24px \+ env\(safe-area-inset-bottom, 0\)\);/,
    );
    expect(css).toMatch(/\.ob-slider-viewport \{[^}]*margin: 4px 0;/);
    expect(css).toMatch(/\.ob-nav-row \{[^}]*margin-bottom: 8px;/);
    expect(css).toMatch(
      /\.setup-host-qr \{\s*width: min\(272px, 56vw, 36vh\);\s*width: min\(272px, 56vw, 36dvh\);/,
    );
    expect(css).toMatch(
      /\.setup-guest-qr-stage \{[^}]*width: min\(272px, 56vw, 36vh\);\s*width: min\(272px, 56vw, 36dvh\);/,
    );
    expect(css).toMatch(/\.setup-qr-scan-button,\s*\.setup-qr-camera \{[^}]*width: 84%;/);
    // The picture reaches past the box, whose edge can fall between two pixels.
    expect(css).toMatch(
      /\.setup-qr-camera-view > video \{\s*position: absolute;\s*top: -1px;\s*left: -1px;\s*width: calc\(100% \+ 2px\);\s*height: calc\(100% \+ 2px\);/,
    );
    expect(css).toMatch(/\.setup-join-input \{[^}]*padding: 8px 0;\s*font-size: 32px;/);
    expect(invite).toContain('`MUSIXQUARE.COM/${code}`');
    expect(invite).toMatch(/type: 'svg',\s*margin: 2,\s*errorCorrectionLevel: 'L'/);
  });
});

describe('short phone held upright', () => {
  const block = async (query: string) =>
    (await stylesheetLayer('responsive')).split(`@media ${query} {\n`)[1]?.split('\n  }\n')[0] ??
    '';

  it('starts the greeting where the next titles start and widens only the slides', async () => {
    const css = await block(
      '(max-width: 719.98px) and (min-height: 481px) and (max-height: 620px) and (orientation: portrait)',
    );
    // Only the line ends of the greeting reach into the side.
    expect(css).toMatch(
      /#setup-welcome-area > \.setup-header-text \{\s*width: auto;\s*margin-inline-end: calc\(var\(--setup-side\) \/ -2\);\s*margin-bottom: 0;\s*\}/,
    );
    expect(css).toMatch(
      /#setup-welcome-area > \.ob-slider-block \{\s*width: auto;\s*margin-inline-start: calc\(var\(--setup-side\) \/ -2\);\s*margin-inline-end: calc\(var\(--setup-side\) \/ -2\);\s*\}/,
    );
    expect(css).not.toContain('padding-inline');
  });

  it('gives up the space under the greeting last, before the dots', async () => {
    const css = await block(
      '(max-width: 719.98px) and (min-height: 481px) and (max-height: 620px) and (orientation: portrait)',
    );
    const [, shrink, basis] =
      css.match(/#setup-welcome-area::before \{\s*flex: 0 ([\d.]+) (\d+)px;/) ?? [];
    // The 24px margin and the shared 32px spacer, shrinking as fast as the
    // 32px spacer below the slides.
    expect(Number(basis)).toBe(24 + 32);
    expect(Number(shrink) * Number(basis)).toBeCloseTo(32, 1);
  });

  it('keeps text that has no room for screen readers, whatever its language', async () => {
    const css = await readFile('css/style.css', 'utf8');
    const rule = css.match(/#setup-welcome-area\.has-no-text-room \.ob-desc \{([^}]*)\}/)?.[1];
    expect(rule).toContain('clip-path: inset(50%);');
    expect(rule).not.toMatch(/display: none|visibility: hidden/);
    expect(css).not.toMatch(/\.ob-desc:(?:is\(\s*)?:?lang\(/);
  });

  it('measures the slides at their final place under a new error line, with reduced motion too', async () => {
    // The line gives the header its margin back at the moment of measuring.
    const css = await readFile('css/style.css', 'utf8');
    const still = css.match(
      /\n {2}((?:#setup-[^{},]+,\n {2})+#setup-[^{},]+) \{\s*(?:\/\*[^*]*\*\/\s*)?transition-property: none;/,
    )?.[1];
    expect(still?.split(/,\s*/)).toEqual(
      expect.arrayContaining([
        '#setup-auto-join-area > .setup-header-text',
        '#setup-auto-join-area > .ob-slider-block',
        '#setup-auto-join-area .ob-nav-row',
      ]),
    );
  });

  it('draws the smaller picture from 660px down, below the 664px of a larger phone', async () => {
    const css = await block('(max-width: 719.98px) and (max-height: 660px)');
    expect(css).toMatch(/#setup-welcome-area \.ob-slide \.ob-icon-circle \{\s*width: 56px;/);
  });
});

describe('narrowest phones', () => {
  const narrow = async () =>
    (await stylesheetLayer('responsive'))
      .split('@media (max-width: 359.98px) {\n')[1]
      ?.split('\n  }\n')[0];

  it('gives the sides to the steps until 28px are left', async () => {
    const wider = (await stylesheetLayer('responsive')).match(
      /#setup-overlay \{\s*--setup-side: (\d+)px;\s*--setup-actions-side: (\d+)px;\s*\}/,
    );
    const sides = (await narrow())?.match(
      /#setup-overlay,\s*#media-source-overlay,\s*#youtube-url-overlay \{\s*--setup-side: clamp\((\d+)px, calc\(50vw - (\d+)px\), (\d+)px\);\s*--setup-actions-side: clamp\((\d+)px, calc\(50vw - (\d+)px\), (\d+)px\);\s*\}/,
    );
    const [least, half, most, leastActions, halfActions, mostActions] = sides!.slice(1).map(Number);
    expect([most, mostActions]).toEqual(wider!.slice(1).map(Number));
    expect([least, leastActions]).toEqual([28, 28]);
    // Nothing jumps where the narrow phones begin.
    expect([360 / 2 - half!, 360 / 2 - halfActions!]).toEqual([most, mostActions]);
  });

  it('gives the media and YouTube sheets the same sides', async () => {
    const css = await readFile('css/style.css', 'utf8');
    // 28px of the card's and 28px inside its parts make the steps' 56px.
    expect(css).toMatch(/\.setup-card \{\s*padding: 32px 28px 24px;/);
    expect(css).toMatch(/\.ob-actions \{[^}]*padding: 16px 28px calc\(/);
    expect(await narrow()).toMatch(
      /#media-source-overlay \.setup-card\.full-screen,\s*#youtube-url-overlay \.setup-card\.full-screen \{\s*padding-inline-start: calc\(var\(--setup-side\) - 28px\);\s*padding-inline-end: calc\(var\(--setup-side\) - 28px\);\s*\}/,
    );
    // The bar of the YouTube results stands on the edge of their list.
    expect(css).toMatch(
      /#youtube-url-overlay \.setup-join-area > \.cscroll-track \{\s*right: var\(--setup-side, 56px\);\s*\}/,
    );
  });

  it('gives a long button label the sides of the actions and leaves a short one in place', async () => {
    const css = await narrow();
    // What the bar may be narrower by is the difference of the two sides, so
    // a short label is as wide as the actions' own sides leave it.
    expect(css).toMatch(
      /\.setup-mobile-view > \.ob-actions \{\s*align-self: center;\s*width: auto;\s*min-width: calc\(100% - 2 \* \(var\(--setup-actions-side\) - var\(--setup-side\)\)\);\s*padding-inline-start: var\(--setup-side\);\s*padding-inline-end: var\(--setup-side\);\s*\}/,
    );
    expect(css).toMatch(
      /#setup-actions\s*> :is\(\.btn-ob-primary, \.btn-ob-secondary\) \{\s*padding-inline: 10px;/,
    );
  });
});

describe('small phone held sideways', () => {
  it('shows no welcome slides where only a cut picture would fit', async () => {
    const responsive = await stylesheetLayer('responsive');
    expect(responsive).toMatch(
      /@media \(max-width: 719\.98px\) and \(max-height: 599\.98px\) and \(orientation: landscape\) \{\s*#setup-welcome-area > \.ob-slider-block \{\s*display: none;/,
    );
  });

  it('starts the drawn QR code and scan button, not their square, where the title starts', async () => {
    const responsive = await stylesheetLayer('responsive');
    expect(responsive).toMatch(
      /#setup-code-area > \.setup-host-invite-stage,\s*#setup-join-area > \.setup-guest-qr-stage \{\s*margin-inline-start: calc\(-0\.08/,
    );
    const width = (unit: string) => `min(272px, max(96px, calc(100${unit} - 190px)))`;
    for (const unit of ['vh', 'dvh']) {
      expect(responsive).toContain(`      width: ${width(unit)};`);
      expect(responsive).toContain(`      margin-inline-start: calc(-0.08 * ${width(unit)});`);
    }
  });

  it('puts the invite code and the join code beside the QR square', async () => {
    const responsive = await stylesheetLayer('responsive');
    const block = responsive.match(
      /@media \(min-width: 480px\) and \(max-width: 719\.98px\) and \(max-height: 480px\) \{\n([\s\S]*?)\n {2}\}/,
    )?.[1];

    expect(block).toMatch(/#setup-code-area,\s*#setup-join-area \{\s*flex-flow: row wrap;/);
    expect(block).toMatch(
      /#setup-code-area > \.setup-code-area-bottom,\s*#setup-join-area > \.setup-code-area-bottom \{\s*flex: 1 1 0;\s*min-width: 0;/,
    );
  });
});
