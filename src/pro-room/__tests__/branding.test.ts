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

function readPolygonPoints(element: Element | null): Point[] {
  const nums = (element?.getAttribute('points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const points: Point[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    points.push({ x: nums[i]!, y: nums[i + 1]! });
  }
  return points;
}

function readPolygonBounds(element: Element | null): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const points = readPolygonPoints(element);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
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

/** How many numbers each command the reader draws takes per repeat. */
const PATH_COMMAND_ARITY: ReadonlyMap<string, number> = new Map([
  ['M', 2],
  ['L', 2],
  ['Q', 4],
  ['Z', 0],
]);

interface PathCommand {
  /** The letter as written; lowercase moves from the current point. */
  letter: string;
  numbers: number[];
  /** Where the letter sits in `d`, for error messages. */
  index: number;
}

function rejectPath(d: string, index: number, problem: string): never {
  const excerpt = d.slice(Math.max(0, index - 20), index + 20);
  throw new Error(`Unreadable SVG path: ${problem} at character ${index} ("${excerpt}")`);
}

/**
 * Splits an SVG path `d` into commands, and throws on anything outside the
 * plain M, L, Q and Z commands, so no edit is read past: another command
 * letter (H, V, C and the rest), a number left over after the last full
 * pair or curve, a number after Z or before the first command, a comma
 * that is not between two numbers, or any other character.
 */
function readPathCommands(d: string): PathCommand[] {
  // One command letter, number or comma after optional SVG whitespace.
  const token = /[\t\n\f\r ]*(?:([A-Za-z])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|,)/y;
  const commands: PathCommand[] = [];
  let previous: 'command' | 'number' | 'comma' = 'command';
  let position = 0;

  const checkCount = (command: PathCommand | undefined): void => {
    if (!command) return;
    const arity = PATH_COMMAND_ARITY.get(command.letter.toUpperCase()) ?? 0;
    const count = command.numbers.length;
    if (arity === 0 && count > 0) {
      rejectPath(d, command.index, `${command.letter} takes no numbers but has ${count}`);
    }
    if (arity > 0 && (count === 0 || count % arity !== 0)) {
      rejectPath(
        d,
        command.index,
        `${command.letter} needs a multiple of ${arity} numbers but has ${count}`,
      );
    }
  };

  for (let match = token.exec(d); match; match = token.exec(d)) {
    const [, letter, number] = match;
    position = token.lastIndex;
    const index = position - (letter ?? number ?? ',').length;
    if (letter !== undefined) {
      if (!PATH_COMMAND_ARITY.has(letter.toUpperCase())) {
        rejectPath(d, index, `command ${letter} (the reader draws only M, L, Q and Z)`);
      }
      if (previous === 'comma') rejectPath(d, index, 'a comma before a command');
      checkCount(commands.at(-1));
      commands.push({ letter, numbers: [], index });
      previous = 'command';
    } else if (number !== undefined) {
      const command = commands.at(-1);
      if (!command) rejectPath(d, index, 'a number before the first command');
      command.numbers.push(Number(number));
      previous = 'number';
    } else {
      if (previous !== 'number') rejectPath(d, index, 'a comma that does not follow a number');
      previous = 'comma';
    }
  }

  const stray = d.slice(position).search(/[^\t\n\f\r ]/);
  if (stray >= 0) rejectPath(d, position + stray, 'an unexpected character');
  if (previous === 'comma') rejectPath(d, position - 1, 'a comma at the end');
  checkCount(commands.at(-1));
  return commands;
}

function describeSubpath(
  raw: string,
  points: Point[],
  hasQuadraticCurve: boolean,
): SubpathGeometry {
  let area2 = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    area2 += a.x * b.y - b.x * a.y;
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  return {
    raw,
    points,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    signedArea: area2 / 2,
    hasQuadraticCurve,
  };
}

/**
 * Reads the closed contours of an SVG path, flattening each Q curve into 8
 * points. It throws, through readPathCommands, on anything but plain M, L,
 * Q and Z commands, and on a subpath that does not start with M and close
 * with Z, so the geometry checks read every command the browser draws or
 * fail.
 */
function parseSubpaths(d: string): SubpathGeometry[] {
  const subpaths: SubpathGeometry[] = [];
  let open: { start: number; points: Point[]; hasQuadraticCurve: boolean } | undefined;
  // The current point carries across subpaths, as in the browser, so a
  // relative m after z starts from the closed subpath's start point.
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  for (const { letter: cmd, numbers: nums, index } of readPathCommands(d)) {
    if (cmd === 'M' || cmd === 'm') {
      if (open) rejectPath(d, index, 'an M before the open subpath is closed with Z');
      open = { start: index, points: [], hasQuadraticCurve: false };
    } else if (!open) {
      rejectPath(d, index, `${cmd} outside a subpath (every subpath starts with M)`);
    }
    const { points } = open;

    if (cmd === 'Z' || cmd === 'z') {
      cx = sx;
      cy = sy;
      subpaths.push(
        describeSubpath(d.slice(open.start, index + 1), points, open.hasQuadraticCurve),
      );
      open = undefined;
    } else if (cmd === 'M' || cmd === 'm') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        cx = cmd === 'M' ? nums[i]! : cx + nums[i]!;
        cy = cmd === 'M' ? nums[i + 1]! : cy + nums[i + 1]!;
        if (i === 0) {
          sx = cx;
          sy = cy;
        }
        points.push({ x: cx, y: cy });
      }
    } else if (cmd === 'L' || cmd === 'l') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        cx = cmd === 'L' ? nums[i]! : cx + nums[i]!;
        cy = cmd === 'L' ? nums[i + 1]! : cy + nums[i + 1]!;
        points.push({ x: cx, y: cy });
      }
    } else if (cmd === 'Q' || cmd === 'q') {
      open.hasQuadraticCurve = true;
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
        }
        cx = nx;
        cy = ny;
      }
    }
  }

  if (open) rejectPath(d, open.start, 'a subpath that is not closed with Z');
  return subpaths;
}

/**
 * Expects one merged MXQR contour to repeat the standard wordmark contour
 * point for point, moved along x by that letter's old offset, so an edit
 * inside a glyph fails even when its bounding box stays the same.
 */
function expectShiftedContour(
  label: string,
  merged: SubpathGeometry | undefined,
  standard: readonly Point[] | undefined,
  offsetX: number,
): void {
  const expected = standard ?? [];
  expect(expected.length, `${label} standard points`).toBeGreaterThan(0);
  expect(merged?.points, `${label} point count`).toHaveLength(expected.length);
  expected.forEach((point, index) => {
    expect(merged?.points[index]?.x, `${label} point ${index} x`).toBeCloseTo(point.x + offsetX, 3);
    expect(merged?.points[index]?.y, `${label} point ${index} y`).toBeCloseTo(point.y, 3);
  });
}

type Edge = readonly [Point, Point];

/** The closed edges of one flattened contour, without zero-length closing edges. */
function contourEdges(contour: SubpathGeometry | undefined): Edge[] {
  const points = contour?.points ?? [];
  const edges: Edge[] = [];
  points.forEach((start, index) => {
    const end = points[(index + 1) % points.length]!;
    if (start.x !== end.x || start.y !== end.y) edges.push([start, end]);
  });
  return edges;
}

function turn(origin: Point, a: Point, b: Point): number {
  return (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
}

/** True when two edges cross, touch at a point, or run along each other. */
function edgesMeet([a1, a2]: Edge, [b1, b2]: Edge): boolean {
  if (
    Math.max(a1.x, a2.x) < Math.min(b1.x, b2.x) ||
    Math.max(b1.x, b2.x) < Math.min(a1.x, a2.x) ||
    Math.max(a1.y, a2.y) < Math.min(b1.y, b2.y) ||
    Math.max(b1.y, b2.y) < Math.min(a1.y, a2.y)
  ) {
    return false;
  }
  return turn(a1, a2, b1) * turn(a1, a2, b2) <= 0 && turn(b1, b2, a1) * turn(b1, b2, a2) <= 0;
}

function formatPoint(point: Point): string {
  return `(${point.x.toFixed(3)}, ${point.y.toFixed(3)})`;
}

/** Lists every place where an edge of one contour meets an edge of a different contour. */
function findContourContacts(
  contours: readonly (readonly [string, SubpathGeometry | undefined])[],
): string[] {
  const contacts: string[] = [];
  contours.forEach(([firstLabel, first], firstIndex) => {
    for (const [secondLabel, second] of contours.slice(firstIndex + 1)) {
      for (const firstEdge of contourEdges(first)) {
        for (const secondEdge of contourEdges(second)) {
          if (edgesMeet(firstEdge, secondEdge)) {
            contacts.push(
              `${firstLabel} edge from ${formatPoint(firstEdge[0])} meets ${secondLabel} edge from ${formatPoint(secondEdge[0])}`,
            );
          }
        }
      }
    }
  });
  return contacts;
}

/** Even-odd ray test of one point against a flattened closed contour. */
function isInsideContour(point: Point, contour: SubpathGeometry | undefined): boolean {
  const points = contour?.points ?? [];
  let inside = false;
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]!;
    if (a.y > point.y !== b.y > point.y) {
      const crossingX = a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (point.x < crossingX) inside = !inside;
    }
  });
  return inside;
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

    // Bounding boxes and letter gaps miss edits inside a glyph (the M notch,
    // the X crossing, a counter corner, the R leg angle), so every merged
    // point must also match the standard wordmark moved by its old offset.
    expectShiftedContour('M', proM, readPolygonPoints(standardChildren[0] ?? null), 0);
    expectShiftedContour('X', proX, readPolygonPoints(standardChildren[4] ?? null), -54);
    expectShiftedContour('Q outline', proQOuter, standardQSubpaths[0]?.points, -54);
    expectShiftedContour('Q counter', proQInner, standardQSubpaths[1]?.points, -54);
    expectShiftedContour('R outline', proROuter, standardRSubpaths[0]?.points, -99);
    expectShiftedContour('R counter', proRInner, standardRSubpaths[1]?.points, -99);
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

    // No two subpaths overlap: each counter sits inside its own letter's
    // outline, and no flattened edge of one contour crosses or touches an
    // edge of any other contour.
    const letterContours = [
      ['P', pOuter, pHole],
      ['R', rOuter, rHole],
      ['O', oOuter, oHole],
    ] as const;
    const strayCounterPoints = letterContours.flatMap(([letter, outline, counter]) =>
      (counter?.points ?? [])
        .filter((point) => !isInsideContour(point, outline))
        .map((point) => `${letter} counter point ${formatPoint(point)}`),
    );
    expect(strayCounterPoints).toEqual([]);
    expect(
      findContourContacts([
        ['P outline', pOuter],
        ['P counter', pHole],
        ['R outline', rOuter],
        ['R counter', rHole],
        ['O outline', oOuter],
        ['O counter', oHole],
      ]),
    ).toEqual([]);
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

// The wordmark geometry tests see the outlines only through parseSubpaths,
// so it must read a path the way the browser draws it, or throw.
describe('wordmark path reader', () => {
  it('reads absolute, relative and packed M, L, Q and Z commands as the browser does', () => {
    const [lines, curve, relativeSquare] = parseSubpaths(
      'M10,10 2e1,10l0,10-10.5.5Z M 30 10 Q40,10 40,20Z m5-5l.5,0 0,.5l-.5 0z',
    );

    expect(lines?.points).toEqual([
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      { x: 20, y: 20 },
      { x: 9.5, y: 20.5 },
    ]);
    expect(lines?.hasQuadraticCurve).toBe(false);
    expect(curve?.hasQuadraticCurve).toBe(true);
    expect(curve?.points).toHaveLength(9);
    expect(curve?.points.at(-1)).toEqual({ x: 40, y: 20 });
    // The browser starts a relative m after z from the closed subpath's
    // start point (30, 10), not from the origin.
    expect(relativeSquare?.points).toEqual([
      { x: 35, y: 5 },
      { x: 35.5, y: 5 },
      { x: 35.5, y: 5.5 },
      { x: 35, y: 5.5 },
    ]);
    expect(relativeSquare).toMatchObject({
      minX: 35,
      maxX: 35.5,
      minY: 5,
      maxY: 5.5,
      signedArea: 0.25,
    });
  });

  // The browser draws an H or V leg, a curve, or lines after Z without a new
  // M, and stops drawing at a stray number, a doubled or leading comma, or
  // another character, so reading past any of these would let a changed or
  // half-erased wordmark pass. A comma just before a command (which the SVG
  // path grammar does not allow, though Chromium and WebKit skip it) and a
  // subpath without Z throw too, so the reader accepts only the plain closed
  // M, L, Q and Z contours the wordmarks use.
  it.each([
    ['an H leg', 'M0,0L10,0H20L10,10Z', /command H/],
    ['a V leg', 'M0,0L10,0V20L0,10Z', /command V/],
    ['a cubic curve', 'M0,0C5,5 10,5 10,0Z', /command C/],
    [
      'a number left after the last pair',
      'M0,0L10,0,5L10,10Z',
      /L needs a multiple of 2 numbers but has 3/,
    ],
    [
      'a number left after the last curve',
      'M0,0Q5,5 10,0 5L10,10Z',
      /Q needs a multiple of 4 numbers but has 5/,
    ],
    ['a number after Z', 'M0,0L10,0L10,10Z5M20,0L30,0L30,10Z', /Z takes no numbers but has 1/],
    ['a number before the first command', '5M0,0L10,0L10,10Z', /number before the first command/],
    ['a comma before a command', 'M0,0L10,0,L10,10Z', /comma before a command/],
    ['a doubled comma', 'M0,0L10,,0L10,10Z', /comma that does not follow a number/],
    ['a comma after a command letter', 'M,0,0L10,0L10,10Z', /comma that does not follow a number/],
    ['another character', 'M0,0L10;0L10,10Z', /unexpected character/],
    ['a line after Z with no M', 'M0,0L10,0L10,10ZL20,0L20,10Z', /L outside a subpath/],
    [
      'an M before the open subpath closes',
      'M0,0L10,0L10,10M20,0L30,0L30,10Z',
      /before the open subpath is closed with Z/,
    ],
    ['an unclosed last subpath', 'M0,0L10,0L10,10Z M20,0L30,0L30,10', /not closed with Z/],
  ])('throws on %s instead of reading past it', (_problem, d, reason) => {
    expect(() => parseSubpaths(d)).toThrow(reason);
  });
});
