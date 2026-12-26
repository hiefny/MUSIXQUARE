import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('connected-device list layout', () => {
  it('matches administrator and connected-device rows to the playlist row rail', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const rootRules = stylesheet.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '';
    const playlistRowRules = stylesheet.match(/\.track-item\s*\{([^}]*)\}/)?.[1] ?? '';
    const memberRowRules = stylesheet.match(/\.device-row\s*\{([^}]*)\}/)?.[1] ?? '';
    const deviceSubrowRules = stylesheet.match(/\.device-subrow\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(rootRules).toContain('--list-row-height: 56px');
    expect(playlistRowRules).toContain('min-height: var(--list-row-height)');
    expect(memberRowRules).toContain('padding: 12px 16px');
    expect(memberRowRules).toContain('min-height: var(--list-row-height)');
    expect(deviceSubrowRules).toContain('min-height: 44px');
    // The 44px is a border box: the first universal rule gives every element
    // border-box sizing, and no rule in the app sheets picks another box.
    const universalRules = stylesheet.match(/^\s*\*\s*\{([^}]*)\}/m)?.[1] ?? '';
    expect(universalRules).toContain('box-sizing: border-box');
    for (const path of [
      'css/style.css',
      'css/desktop.css',
      'css/rtl.css',
      'css/playback-actions.css',
    ]) {
      const sheet = await readFile(path, 'utf8');
      const otherBoxes = [...sheet.matchAll(/box-sizing:\s*([^;}]+)/gu)]
        .map((match) => match[1]!.trim())
        .filter((value) => value !== 'border-box');
      expect(otherBoxes, path).toEqual([]);
    }
  });

  it('gives the small row buttons a finger-sized target that stops before the next one', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const target =
      stylesheet.match(
        /\.d-actions > button::before,\s*\.btn-kick-physical-device::before\s*\{([^}]*)\}/,
      )?.[1] ?? '';
    expect(target).toContain('height: 44px');
    // Half the gap on each side: neighbours meet and never overlap.
    expect(target).toContain('left: calc(var(--member-action-gap, 8px) / -2)');
    expect(target).toContain('right: calc(var(--member-action-gap, 8px) / -2)');
    expect(stylesheet).toMatch(/\.d-actions\s*\{[^}]*gap: var\(--member-action-gap\)/);
    // On a phone the crown, which grants at one tap, stands 8px from the X.
    expect(stylesheet).toMatch(
      /@media \(max-width: 420px\) \{\s*\.device-row\s*\{[^}]*\}[\s\S]{0,120}?\.d-actions\s*\{\s*--member-action-gap: 8px;/,
    );
    // On the narrowest ones the names need the width more. This rule comes
    // after the one above, or it would not apply.
    const narrowest = stylesheet.search(
      /@media \(max-width: 374px\) \{\s*\.d-actions\s*\{\s*--member-action-gap: 6px;/,
    );
    expect(narrowest).toBeGreaterThan(stylesheet.indexOf('--member-action-gap: 8px;'));
  });

  it('gives the numbers and the administrators above them one column', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    for (const [digits, width] of [
      ['2', '28px'],
      ['3', '38px'],
    ]) {
      expect(stylesheet).toMatch(
        new RegExp(
          `\\.administrator-list\\[data-order-digits='${digits}'\\],\\s*\\.device-list\\[data-order-digits='${digits}'\\]\\s*\\{\\s*--device-order-width: ${width};`,
        ),
      );
    }
    for (const selector of ['\\.d-order', '\\.administrator-crown']) {
      expect(stylesheet).toMatch(
        new RegExp(`\\n  ${selector}\\s*\\{[^}]*width: var\\(--device-order-width, 24px\\)`),
      );
    }
  });

  it('keeps the wide PIN field to the rooms that can show the digits', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet).toMatch(/\n {2}\.room-password-code\s*\{[^}]*min-width: 150px/);
    expect(stylesheet).toMatch(
      /html\[data-pro-room\] \.room-password-code\s*\{\s*min-width: 136px;/,
    );
  });

  it('never cuts off the code that tells two devices of one person apart', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const nameRules = stylesheet.match(/\.device-sub-name\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(nameRules).toContain('overflow-wrap: anywhere');
    expect(nameRules).not.toMatch(/nowrap|ellipsis|overflow: hidden/);
  });

  it('ends longer numbers on the side of the name in both reading directions', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const rtl = await readFile('css/rtl.css', 'utf8');
    expect(stylesheet).toMatch(
      /\.device-list\[data-order-digits\] \.d-order\s*\{\s*text-align: end;\s*\}/,
    );
    // The number itself always reads left to right, so in a right-to-left row,
    // where the name is on its left, the same side is its start.
    expect(rtl).toMatch(/\.d-order,[^{}]*\)\s*\{\s*direction: ltr;/);
    expect(rtl).toMatch(
      /html\[dir='rtl'\] \.device-list\[data-order-digits\] \.d-order\s*\{\s*text-align: start;\s*\}/,
    );
  });

  it('keeps authorized physical-device removal visible before hover', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const kickButtonRules =
      stylesheet.match(/\.btn-kick-device,\s*\.btn-kick-physical-device\s*\{([^}]*)\}/)?.[1] ?? '';

    // Visible on every input without a pointer-specific override, and nothing
    // dims it, so no rule restores an opacity on row hover; hover only colors
    // it (src/ui/hover-pointer.ts owns when hover applies).
    expect(kickButtonRules).toContain('color: var(--text-muted)');
    expect(kickButtonRules).not.toContain('opacity');
    expect(stylesheet).not.toMatch(/\.device-(?:row|subrow):hover \.btn-kick-[\w-]+\s*\{/);
    expect(stylesheet).not.toMatch(/@media \(pointer: coarse\)/);
    expect(stylesheet).toMatch(
      /:where\(html\[data-hover-pointer\]\) \.device-subrow:hover \.btn-kick-physical-device:hover\s*\{[^}]*color:\s*var\(--danger-foreground\);/s,
    );
    // Keyboard focus colors it and the member kick icon in one rule of their
    // own, apart from the gated hover rules, behind the keyboard gate
    // (src/ui/hover-pointer.ts).
    expect(stylesheet).toMatch(
      /(?:\}|\*\/)\s*:where\(html:not\(\[data-keyboard-navigation='off'\]\)\) \.btn-kick-device:focus-visible,\s*:where\(html:not\(\[data-keyboard-navigation='off'\]\)\) \.btn-kick-physical-device:focus-visible\s*\{\s*color:\s*var\(--danger-foreground\);\s*\}/,
    );
  });
});
