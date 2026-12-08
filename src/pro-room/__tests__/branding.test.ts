// @vitest-environment jsdom

import { readFile } from 'node:fs/promises';
import { parse as parseCss, type AtRule } from 'postcss';
import { beforeEach, describe, expect, it } from 'vitest';
import { bus } from '../../core/events.ts';
import { COMPACT_LAYOUT_QUERY } from '../../core/layout-breakpoints.ts';
import { resetState, setState } from '../../core/state.ts';
import {
  initProRoomBranding,
  syncProRoomBrandingForTests as syncProRoomBranding,
} from '../branding.ts';

interface Point {
  x: number;
  y: number;
}

interface SubpathGeometry {
  raw: string;
  points: Point[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  signedArea: number;
  hasQuadraticCurve: boolean;
}

function readPolygonBounds(element: Element | null): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const nums = (element?.getAttribute('points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    xs.push(nums[i]!);
    ys.push(nums[i + 1]!);
  }
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

function readPathInitialX(element: Element | null): number {
  const match = (element?.getAttribute('d') ?? '').match(/^M(-?\d+(?:\.\d+)?),/);
  if (!match) throw new Error('Expected an absolute initial SVG path coordinate.');
  return Number(match[1]);
}

function parseSubpaths(d: string): SubpathGeometry[] {
  const rawSubpaths = [...d.matchAll(/M[^MZ]*Z/gi)].map((match) => match[0]);
  return rawSubpaths.map((raw) => {
    const tokens = [...raw.matchAll(/([MmLlQqZz])([^MmLlQqZz]*)/g)];
    const points: Point[] = [];
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let hasQuadraticCurve = false;

    const include = (x: number, y: number) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    };

    for (const [, cmd, rest] of tokens) {
      if (!cmd) continue;
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx;
        cy = sy;
        continue;
      }
      const nums = [...(rest ?? '').matchAll(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi)].map((m) =>
        Number(m[0]),
      );
      if (cmd === 'M' || cmd === 'm') {
        for (let i = 0; i + 1 < nums.length; i += 2) {
          cx = cmd === 'M' ? nums[i]! : cx + nums[i]!;
          cy = cmd === 'M' ? nums[i + 1]! : cy + nums[i + 1]!;
          if (i === 0) {
            sx = cx;
            sy = cy;
          }
          points.push({ x: cx, y: cy });
          include(cx, cy);
        }
      } else if (cmd === 'L' || cmd === 'l') {
        for (let i = 0; i + 1 < nums.length; i += 2) {
          cx = cmd === 'L' ? nums[i]! : cx + nums[i]!;
          cy = cmd === 'L' ? nums[i + 1]! : cy + nums[i + 1]!;
          points.push({ x: cx, y: cy });
          include(cx, cy);
        }
      } else if (cmd === 'Q' || cmd === 'q') {
        hasQuadraticCurve = true;
        for (let i = 0; i + 3 < nums.length; i += 4) {
          const qx = cmd === 'Q' ? nums[i]! : cx + nums[i]!;
          const qy = cmd === 'Q' ? nums[i + 1]! : cy + nums[i + 1]!;
          const nx = cmd === 'Q' ? nums[i + 2]! : cx + nums[i + 2]!;
          const ny = cmd === 'Q' ? nums[i + 3]! : cy + nums[i + 3]!;
          for (let step = 1; step <= 8; step += 1) {
            const t = step / 8;
            const u = 1 - t;
            const px = u * u * cx + 2 * u * t * qx + t * t * nx;
            const py = u * u * cy + 2 * u * t * qy + t * t * ny;
            points.push({ x: px, y: py });
            include(px, py);
          }
          cx = nx;
          cy = ny;
        }
      }
    }

    let area2 = 0;
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      area2 += a.x * b.y - b.x * a.y;
    }

    return {
      raw,
      points,
      minX,
      maxX,
      minY,
      maxY,
      signedArea: area2 / 2,
      hasQuadraticCurve,
    };
  });
}

beforeEach(() => {
  document.body.innerHTML = `
    <svg id="header-standard-wordmark"></svg>
    <svg id="header-pro-wordmark"></svg>
  `;
  document.documentElement.removeAttribute('data-pro-room');
  bus.clear();
  resetState();
});

describe('PRO room branding', () => {
  it('uses a dedicated one-line unified MXQR PRO wordmark instead of a generic badge', async () => {
    const markup = await readFile('index.html', 'utf8');
    const stylesheet = await readFile('css/style.css', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const standardWordmark = parsed.getElementById('header-standard-wordmark');
    const proWordmark = parsed.getElementById('header-pro-wordmark');
    const betaBadges = parsed.querySelectorAll('.media-source-beta-badge');

    expect(standardWordmark?.tagName).toBe('svg');
    expect(proWordmark?.tagName).toBe('svg');
    expect(proWordmark?.getAttribute('viewBox')).toBe('43 12 169 24');
    expect(proWordmark?.getAttribute('overflow')).toBe('visible');
    expect(Array.from(proWordmark?.children ?? []).map((child) => child.tagName)).toEqual([
      'path',
      'path',
    ]);
    expect(proWordmark?.querySelector('[transform]')).toBeNull();
    expect(proWordmark?.querySelector('text')).toBeNull();
    expect(proWordmark?.querySelector('g')).toBeNull();
    const mxqrSegment = proWordmark?.querySelector('path[data-wordmark-segment="mxqr"]');
    const proSuffix = proWordmark?.querySelector(
      'path.header-pro-suffix[data-wordmark-segment="pro"]',
    );
    expect(mxqrSegment).not.toBeNull();
    expect(proSuffix).not.toBeNull();
    expect(proSuffix?.getAttribute('fill-opacity')).toBe('0.5');
    expect(parsed.getElementById('header-pro-badge')).toBeNull();
    expect(stylesheet).toMatch(/\.header-pro-wordmark\s*{\s*display:\s*none;/);
    expect(stylesheet).toMatch(
      /html\[data-pro-room\]\s+#header-standard-wordmark\s*{\s*display:\s*none;/,
    );
    expect(stylesheet).toMatch(
      /html\[data-pro-room\]\s+\.header-pro-wordmark\s*{\s*display:\s*block;/,
    );
    expect(stylesheet).toMatch(/\.header-pro-suffix\s*\{\s*fill-opacity:\s*0\.5;/);
    expect(stylesheet).not.toMatch(/\.header-pro-suffix\s*\{\s*opacity:/);
    expect(betaBadges).toHaveLength(2);
    for (const badge of betaBadges) {
      expect(badge.classList.contains('feature-badge')).toBe(true);
    }
  });

  it('bakes the production M X Q R geometry into one coordinate space with optical X kerning and full Q and R tails', async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const standard = parsed.getElementById('header-standard-wordmark');
    const pro = parsed.getElementById('header-pro-wordmark');
    const standardChildren = standard ? Array.from(standard.children) : [];
    const mxqrD = pro?.querySelector('path[data-wordmark-segment="mxqr"]')?.getAttribute('d') ?? '';
    const subpaths = parseSubpaths(mxqrD);
    expect(subpaths).toHaveLength(6);

    const [proM, proX, proQOuter, proQInner, proROuter, proRInner] = subpaths;
    const standardMBounds = readPolygonBounds(standardChildren[0] ?? null);
    const standardXBounds = readPolygonBounds(standardChildren[4] ?? null);
    const standardQSubpaths = parseSubpaths(standardChildren[5]?.getAttribute('d') ?? '');
    const standardRSubpaths = parseSubpaths(standardChildren[8]?.getAttribute('d') ?? '');

    expect(proM?.minX).toBeCloseTo(standardMBounds.minX, 3);
    expect(proM?.maxX).toBeCloseTo(standardMBounds.maxX, 3);
    expect(proM?.minY).toBeCloseTo(standardMBounds.minY, 3);
    expect(proM?.maxY).toBeCloseTo(standardMBounds.maxY, 3);

    expect(proX?.minX).toBeCloseTo(standardXBounds.minX - 54, 3);
    expect(proX?.maxX).toBeCloseTo(standardXBounds.maxX - 54, 3);
    expect(proX?.minY).toBeCloseTo(standardXBounds.minY, 3);
    expect(proX?.maxY).toBeCloseTo(standardXBounds.maxY, 3);

    expect(proQOuter?.minX).toBeCloseTo((standardQSubpaths[0]?.minX ?? 0) - 54, 3);
    expect(proQOuter?.maxX).toBeCloseTo((standardQSubpaths[0]?.maxX ?? 0) - 54, 3);
    expect(proQOuter?.maxY).toBeCloseTo(standardQSubpaths[0]?.maxY ?? 0, 3);
    expect(proQOuter?.maxY).toBeGreaterThan(37.9);
    expect(proQInner?.minX).toBeCloseTo((standardQSubpaths[1]?.minX ?? 0) - 54, 3);
    expect(proQInner?.maxX).toBeCloseTo((standardQSubpaths[1]?.maxX ?? 0) - 54, 3);

    expect(proROuter?.minX).toBeCloseTo((standardRSubpaths[0]?.minX ?? 0) - 99, 3);
    expect(proROuter?.maxX).toBeCloseTo((standardRSubpaths[0]?.maxX ?? 0) - 99, 3);
    expect(proROuter?.maxY).toBeCloseTo(standardRSubpaths[0]?.maxY ?? 0, 3);
    expect(proROuter?.maxY).toBeGreaterThan(36.3);
    expect(proRInner?.minX).toBeCloseTo((standardRSubpaths[1]?.minX ?? 0) - 99, 3);
    expect(proRInner?.maxX).toBeCloseTo((standardRSubpaths[1]?.maxX ?? 0) - 99, 3);

    const standardI = standardChildren[3];
    const standardIEnd =
      Number(standardI?.getAttribute('x')) + Number(standardI?.getAttribute('width'));
    const standardLeftGap = standardXBounds.minX - standardIEnd;
    const standardRightGap = readPathInitialX(standardChildren[5] ?? null) - standardXBounds.maxX;
    const proLeftGap = (proX?.minX ?? 0) - (proM?.maxX ?? 0);
    const proRightGap = (proQOuter?.minX ?? 0) - (proX?.maxX ?? 0);

    expect(proLeftGap).toBeCloseTo(standardLeftGap, 2);
    expect(proRightGap).toBeCloseTo(standardRightGap, 2);
    expect(proLeftGap).toBeLessThan(3);
    expect(proRightGap).toBeLessThan(3);
  });

  it('draws boolean-unioned Google Sans PRO outlines matched to MXQR cap height and stroke weight without overlapping subpaths', async () => {
    const markup = await readFile('index.html', 'utf8');
    const parsed = new DOMParser().parseFromString(markup, 'text/html');
    const pro = parsed.getElementById('header-pro-wordmark');
    const proD = pro?.querySelector('path[data-wordmark-segment="pro"]')?.getAttribute('d') ?? '';
    const subpaths = parseSubpaths(proD);

    // P (outer + hole), R (single merged bowl+leg outer + hole), O (outer + hole): 6 contours total.
    expect(subpaths).toHaveLength(6);
    const [pOuter, pHole, rOuter, rHole, oOuter, oHole] = subpaths;

    // Outer contours wind clockwise (positive area in Y-down screen space) and holes counter-clockwise.
    expect(pOuter?.signedArea).toBeGreaterThan(0);
    expect(pHole?.signedArea).toBeLessThan(0);
    expect(rOuter?.signedArea).toBeGreaterThan(0);
    expect(rHole?.signedArea).toBeLessThan(0);
    expect(oOuter?.signedArea).toBeGreaterThan(0);
    expect(oHole?.signedArea).toBeLessThan(0);

    // P and R match MXQR's 22.5-unit cap height and ~4.5-unit stroke weight, with no stem-overlap tuck.
    expect((pOuter?.maxY ?? 0) - (pOuter?.minY ?? 0)).toBeCloseTo(22.5, 3);
    expect((rOuter?.maxY ?? 0) - (rOuter?.minY ?? 0)).toBeCloseTo(22.5, 3);
    const pStemWidth = (pHole?.minX ?? 0) - (pOuter?.minX ?? 0);
    const rStemWidth = (rHole?.minX ?? 0) - (rOuter?.minX ?? 0);
    expect(Math.abs(pStemWidth - 4.5)).toBeLessThan(0.2);
    expect(Math.abs(rStemWidth - 4.5)).toBeLessThan(0.2);
    for (const pt of pOuter?.points ?? []) {
      if (pt.y > (pHole?.maxY ?? 0) && pt.y < (pOuter?.maxY ?? 0)) {
        expect(pt.x).toBeGreaterThanOrEqual((pHole?.minX ?? 0) - 1e-3);
      }
    }

    // Round O carries quadratic Bezier curves and optical overshoot above and below the 22.5 flat cap box.
    expect(pOuter?.hasQuadraticCurve).toBe(true);
    expect(rOuter?.hasQuadraticCurve).toBe(true);
    expect(oOuter?.hasQuadraticCurve).toBe(true);
    expect(oOuter?.minY).toBeLessThan(pOuter?.minY ?? 0);
    expect(oOuter?.maxY).toBeGreaterThan(pOuter?.maxY ?? 0);
    expect(oOuter?.maxX).toBeCloseTo(209.5321, 3);
  });

  it('keeps either wordmark and collapses the compact sidebar labels at the 360px step', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    const compactRules: string[] = [];
    const root = parseCss(stylesheet);
    root.walkAtRules('media', (rule) => {
      if (rule.params === COMPACT_LAYOUT_QUERY) {
        compactRules.push(rule.toString());
      }
    });
    expect(compactRules.length).toBeGreaterThan(0);
    const compactSidebarStyles = compactRules.join('\n');

    expect(compactSidebarStyles).toMatch(
      /#app-logo\s*{\s*flex-direction:\s*row;\s*align-items:\s*center;/,
    );
    expect(compactSidebarStyles).toMatch(
      /html\[data-pro-room\]\s+#app-logo\s*\{\s*align-self:\s*flex-start;\s*margin-inline-start:\s*13px;/,
    );
    // Owner decision (2026-12-06): the header status takes the wordmark's
    // place while loading, so the compact sidebar keeps the wordmark at every
    // height above the 180px sliver. At the app's 360px short-height step
    // (the manual sync panel's spacing step) the labelled tabs give way to
    // the icon row instead (this replaces the 2026-10-28 order, where the
    // wordmark yielded first at 360px and the icon row came at 300px).
    // Any rule in the compact sidebar band that hides the wordmark or the tab
    // labels, whatever its selector list, keyed by the media step it sits in.
    const hidesWordmark: string[] = [];
    const collapsesLabels: string[] = [];
    root.walkAtRules('media', (compactMedia) => {
      if (compactMedia.params !== COMPACT_LAYOUT_QUERY) return;
      compactMedia.walkRules((rule) => {
        if (!/display:\s*none/.test(rule.toString())) return;
        const step =
          rule.parent && rule.parent !== compactMedia && rule.parent.type === 'atrule'
            ? (rule.parent as AtRule).params
            : 'always';
        const selectors = rule.selectors.map((selector) => selector.trim());
        if (selectors.some((selector) => /#app-logo$/.test(selector))) hidesWordmark.push(step);
        if (selectors.some((selector) => /\.bottom-nav button span$/.test(selector))) {
          collapsesLabels.push(step);
        }
      });
    });
    expect(hidesWordmark).toEqual(['(max-height: 180px)']);
    expect(collapsesLabels).toEqual(['(max-height: 360px)']);
    expect(compactSidebarStyles).not.toMatch(/max-height:\s*(?:370|300)px/);
  });

  it('removes the standard-room guided demo affordance from PRO rooms', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');

    expect(stylesheet).toMatch(
      /html\[data-pro-room\]\s+#btn-demo-media,\s*html\[data-pro-room\]\s+#btn-demo-media-mobile\s*\{\s*display:\s*none\s*!important;/,
    );
  });

  it('keeps the persistent-storage disclosure contextual to PRO rooms', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');

    expect(stylesheet).toMatch(/\[data-legal-standard-storage\]\s*{\s*display:\s*inline;/);
    expect(stylesheet).toMatch(/\[data-legal-pro-storage\]\s*{\s*display:\s*none;/);
    expect(stylesheet).toMatch(
      /html\[data-pro-room\]\s+\[data-legal-standard-storage\]\s*{\s*display:\s*none;/,
    );
    expect(stylesheet).toMatch(
      /html\[data-pro-room\]\s+\[data-legal-pro-storage\]\s*{\s*display:\s*inline;/,
    );
  });

  it('keeps equal PRO role badges on the primary blue identity treatment', async () => {
    const stylesheet = await readFile('css/style.css', 'utf8');
    expect(stylesheet).toMatch(
      /\.role-badge\.pro-equal\s*{\s*background:\s*var\(--primary-filled\);\s*color:\s*white;/,
    );
    expect(stylesheet).not.toContain('.role-dot');
  });

  it('stays hidden for standard and idle sessions', () => {
    syncProRoomBranding('');
    expect(document.documentElement.hasAttribute('data-pro-room')).toBe(false);

    syncProRoomBranding('123456');
    expect(document.documentElement.hasAttribute('data-pro-room')).toBe(false);
  });

  it('shows only inside the reserved PRO namespace', () => {
    syncProRoomBranding('000001');
    expect(document.documentElement.hasAttribute('data-pro-room')).toBe(true);
  });

  it('reacts to the canonical session-code state', () => {
    initProRoomBranding();

    setState('network.sessionCode', '000000');
    expect(document.documentElement.hasAttribute('data-pro-room')).toBe(true);

    setState('network.sessionCode', '654321');
    expect(document.documentElement.hasAttribute('data-pro-room')).toBe(false);
  });
});
