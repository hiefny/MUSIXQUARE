/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

let aboutDocument: Document;
let aboutStyles: string;
let editorialBaseStyles: string;
let aboutRuntime: string;
let landingI18n: string;

beforeAll(() => {
  const source = readFileSync(resolve('.workshop/landing/landing.html'), 'utf8');
  aboutDocument = new DOMParser().parseFromString(source, 'text/html');
  aboutStyles = readFileSync(resolve('public/editorial-about.css'), 'utf8');
  editorialBaseStyles = readFileSync(resolve('public/editorial-base.css'), 'utf8');
  aboutRuntime = readFileSync(resolve('.workshop/landing/main.ts'), 'utf8');
  landingI18n = readFileSync(resolve('browser/classic-runtime/landing-i18n.ts'), 'utf8');
});

describe('About page current UI contract', () => {
  it('prints the numbers of the clock card at full strength while they fade', () => {
    expect(aboutRuntime).toMatch(/\.style\.opacity = /);
    expect(aboutStyles.slice(aboutStyles.indexOf('@media print'))).toMatch(
      /\.lp-sync__timecode,\s*\.lp-sync__peer-tc\s*\{\s*opacity: 1 !important;/,
    );
  });

  it('sends light pictures in the size each screen shows', () => {
    const pictures = [...aboutDocument.querySelectorAll('img[src^="/landing/"]')];
    expect(pictures.map((picture) => picture.getAttribute('src'))).toEqual([
      '/landing/hero-1179.webp',
      '/landing/left-600.webp',
      '/landing/laptop-1200.webp',
      '/landing/right-600.webp',
    ]);
    for (const picture of pictures) {
      const candidates = (picture.getAttribute('srcset') ?? '').split(', ');
      expect(candidates).toHaveLength(2);
      expect(picture.getAttribute('sizes')).toBeTruthy();
      for (const candidate of candidates) {
        const [path, width] = candidate.split(' ');
        const file = readFileSync(resolve(`public${path}`));
        expect(file.subarray(8, 12).toString('ascii'), path).toBe('WEBP');
        expect(file.length, path).toBeLessThan(60 * 1024);
        // The lossy WebP frame header holds the width in its low 14 bits.
        expect(`${file.readUInt16LE(26) & 0x3fff}w`, path).toBe(width);
      }
    }
  });

  it('renders the current flat chat and rectangular pinned notice from first paint', () => {
    const chat = aboutDocument.querySelector('.lp-chat');

    expect(chat?.classList.contains('lp-chat--flat')).toBe(true);
    expect(aboutRuntime).not.toContain('initChatMorph');
    expect(aboutStyles).toMatch(
      /\.lp-chat--flat \.lp-chat-bubble\s*\{[^}]*border-radius:\s*var\(--radius-m\);/su,
    );
    expect(aboutStyles).toMatch(
      /\.lp-chat--flat \.lp-chat-bubble--pin\s*\{[^}]*border:\s*0;[^}]*border-radius:\s*0;/su,
    );
  });

  it('shows three synchronized peers without the generated example caption', () => {
    const peerRows = [...aboutDocument.querySelectorAll('.lp-sync__rows > div')];

    expect(peerRows.map((row) => row.querySelector('dt')?.textContent?.trim())).toEqual([
      'peer-1',
      'peer-2',
      'peer-3',
    ]);
    expect(aboutDocument.querySelector('[data-i18n="sync.meta"]')).toBeNull();
  });

  it('centers the wordmark body independently of its Q tail without resizing it', () => {
    expect(editorialBaseStyles).toMatch(
      /\.lp-logo svg,\s*\.lp-logo \.editorial-wordmark\s*\{[^}]*transform:\s*translateY\(0\.6px\);/su,
    );
    expect(editorialBaseStyles).toMatch(
      /\.lp-logo svg,\s*\.editorial-wordmark\s*\{[^}]*width:\s*132px;[^}]*height:\s*16px;/su,
    );
  });

  it('uses centered filled speaker glyphs instead of rounded wave strokes', () => {
    const standin = aboutDocument.querySelector('.lp-standin');
    const sounds = [...(standin?.querySelectorAll<SVGGElement>('.lp-standin__sound') ?? [])];

    expect(standin?.textContent).not.toContain('SILENT');
    expect(standin?.querySelector('.lp-standin__eq')).toBeNull();
    expect(sounds).toHaveLength(2);
    expect(sounds.map((sound) => sound.getAttribute('transform'))).toEqual([
      'translate(67 283) scale(2.1)',
      'translate(203 283) scale(2.1)',
    ]);
    expect(standin?.querySelectorAll('.lp-standin__sound-glyph')).toHaveLength(2);
    expect(standin?.querySelector('.lp-standin__speaker, .lp-standin__wave')).toBeNull();
    expect(aboutStyles).toMatch(
      /\.lp-standin__sound-glyph\s*\{[^}]*fill:\s*var\(--primary\);[^}]*stroke:\s*none;/su,
    );
  });

  it('keeps invite and footer geometry aligned with the current editorial shell', () => {
    const cta = aboutDocument.querySelector('.lp-cta');
    const ctaDivider = cta?.previousElementSibling;

    expect(aboutStyles).toMatch(/\.lp-copy-link\s*\{[^}]*border-radius:\s*999px;/su);
    // Long languages widen the button up to the column and keep off its round ends.
    expect(aboutStyles).toMatch(
      /\.lp-copy-link\s*\{[^}]*min-width:\s*100%;[^}]*max-width:\s*calc\(100vw - 2 \* var\(--pad-x\)\);[^}]*padding:\s*8px 20px;/su,
    );
    expect(aboutStyles).toMatch(/\.lp-copy-link svg\s*\{\s*display:\s*inline-block;/su);
    expect(ctaDivider?.matches('hr.lp-divider.lp-divider--full')).toBe(true);
    expect(aboutDocument.querySelectorAll('.lp-divider--full')).toHaveLength(1);
    expect(aboutStyles).toMatch(
      /\.lp-divider--full\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;[^}]*border-top-color:\s*var\(--divider\);/su,
    );
    expect(aboutStyles).toMatch(
      /\.lp-footer\s*\{[^}]*max-width:\s*var\(--max-w\);[^}]*margin-inline:\s*auto;/su,
    );
    expect(aboutStyles).toMatch(/\.lp-footer__inner\s*\{[^}]*max-width:\s*none;/su);
    expect(aboutDocument.querySelector('.lp-lang-divider')).toBeNull();
    expect(aboutStyles).toMatch(/\.lp-footer \.static-lang-trigger\s*\{[^}]*border:\s*0;/su);
    expect(aboutStyles).toMatch(
      /\.lp-footer \.static-lang-trigger:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--primary\);/su,
    );
  });

  it('keeps joining and synchronization copy neutral across room types', () => {
    expect(landingI18n).toContain("'code.h2': '여섯 자리 숫자만<br>있으면 돼요'");
    expect(landingI18n).toContain(
      '방을 열고 여섯 자리 숫자만 공유해요. 브라우저만 있으면 누구나 몇 초 안에 참여할 수 있어요.',
    );
    expect(landingI18n).toContain("'sync.h2': '네트워크를 넘어<br>프레임 단위로 정확하게'");
    expect(landingI18n).toContain('각 기기가 지연을 측정하고 칼같이 정렬해요.');
    expect(landingI18n).not.toMatch(
      /'(?:code\.lead|sync\.lead|sync\.transport_value)':\s*'[^']*\bPRO\b[^']*'/giu,
    );
    expect(aboutDocument.querySelector('[data-i18n="code.lead"]')?.textContent).not.toMatch(
      /\bPRO\b/iu,
    );
    expect(aboutDocument.querySelector('[data-i18n="sync.lead"]')?.textContent).not.toMatch(
      /\bPRO\b/iu,
    );
  });

  it('names the transmitting device in the Korean system-audio warning', () => {
    expect(landingI18n).toContain('송신 중인 기기를 포함해 최대 4대');
    expect(landingI18n).toContain('송신 중인 기기의 볼륨을 낮춰 주세요');
  });

  it('gives the closing title of tall scripts its own line height and no tracking', () => {
    // .lp-cta .lp-h2 in the later sheet sets 0.95, where their lines overlap.
    expect(aboutStyles).toMatch(/\.lp-cta \.lp-h2\s*\{[^}]*line-height:\s*0\.95;/u);
    expect(editorialBaseStyles).toMatch(
      /:is\(\.lp-h1, \.lp-h2, \.lp-cta \.lp-h2\)\s*\{\s*letter-spacing:\s*0;\s*line-height:\s*1\.2;/u,
    );
  });

  it('leaves joined scripts without letter spacing in the small labels too', () => {
    const rule = /:is\(([^{]*?)\)\s*:is\(([^{]*\.lp-specs dt[^{]*)\{\s*letter-spacing:\s*0;/u.exec(
      editorialBaseStyles.slice(editorialBaseStyles.indexOf('/* The small labels')),
    );
    for (const language of ['hi', 'mr', 'bn', 'pa', 'ar', 'fa', 'ur']) {
      expect(rule?.[1]).toContain(`:lang(${language})`);
    }
    for (const label of ['.lp-sync__label', '.lp-chat-pin__label', '.lp-chat-sender']) {
      expect(rule?.[2]).toContain(label);
    }
  });

  it('sizes the Japanese, Tamil and Malayalam titles so their longest words fit at 320px', () => {
    // Width of the longest title word in font sizes, as Chromium draws it.
    const column = 320 - 2 * 24;
    for (const [selector, longestWord] of [
      // Seven letters that keep-all holds together, each 0.94 wide (size-adjust).
      [':lang(ja) .lp-h1', 6.58],
      [':is(:lang(ta), :lang(ml)) .lp-h1', 6.71],
      [':lang(ta) .lp-h2', 11.88],
      [':lang(ml) .lp-h2', 11.02],
      [':lang(ta) .lp-cta .lp-h2', 8.42],
      [':is(:lang(te), :lang(ml)) .lp-cta .lp-h2', 5.17],
    ] as const) {
      const start = editorialBaseStyles.indexOf(`\n${selector} {`);
      expect(start, selector).toBeGreaterThan(0);
      const rule = editorialBaseStyles.slice(start, editorialBaseStyles.indexOf('}', start));
      const vw = /font-size:\s*min\(([\d.]+)vw,/u.exec(rule)?.[1];
      expect((Number(vw) / 100) * 320 * longestWord, selector).toBeLessThanOrEqual(column);
    }
  });
});
