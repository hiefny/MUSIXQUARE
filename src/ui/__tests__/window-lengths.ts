/**
 * The lengths css/style.css gives every window of the app, read the way
 * src/ui/dialog-fit.ts moves them: `--dialog-dock-x` and `--dialog-dock-y` are
 * 0 for a card and 1 for a window at the edges of the screen, where
 * `--dialog-squeeze` then rises from 0px at full size to 100px at the smallest.
 */
import type { Root } from 'postcss';

export interface WindowShape {
  readonly dockX?: number;
  readonly dockY?: number;
  readonly squeeze?: number;
}

export const CARD: WindowShape = {};
export const DOCKED: WindowShape = { dockX: 1, dockY: 1 };
export const SMALLEST: WindowShape = { ...DOCKED, squeeze: 100 };

export interface WindowLengths {
  /** The shared lengths by name, as the sheet writes them. */
  readonly declared: ReadonlyMap<string, string>;
  /** A value of the sheet as a window of this shape has it, on a screen without safe areas. */
  at(value: string, shape: WindowShape): string;
}

/** The rule every kind of window takes its lengths from. */
const WINDOWS = '.bootstrap-failure,.noscript-fallback,.dialog-overlay,.manual-sync-overlay';

/** A sum of a plain number, pixels and per cent. */
interface Amount {
  number: number;
  px: number;
  percent: number;
}

const amount = (part: Partial<Amount>): Amount => ({ number: 0, px: 0, percent: 0, ...part });

/** What a length says, or null for a value that is not one. */
function evaluate(text: string): Amount | null {
  const tokens = text.match(/-?[\d.]+(?:px|%)?|[a-z]+\(|[()+*,/-]|\S/gu) ?? [];
  let at = 0;
  const failed = new Error('not a length');
  const atom = (): Amount => {
    const token = tokens[at++] ?? '';
    const literal = /^(-?[\d.]+)(px|%)?$/u.exec(token);
    if (literal) {
      const value = Number(literal[1]);
      if (literal[2] === undefined) return amount({ number: value });
      return amount(literal[2] === 'px' ? { px: value } : { percent: value });
    }
    if (!['(', 'calc(', 'max(', 'min('].includes(token)) throw failed;
    const values = [sum()];
    while (tokens[at] === ',') {
      at += 1;
      values.push(sum());
    }
    if (tokens[at++] !== ')') throw failed;
    if (values.length === 1) return values[0]!;
    if (values.some(({ percent }) => percent !== 0)) throw failed;
    const pick = token === 'max(' ? Math.max : Math.min;
    return amount({
      number: pick(...values.map(({ number }) => number)),
      px: pick(...values.map(({ px }) => px)),
    });
  };
  const product = (): Amount => {
    let value = atom();
    while (tokens[at] === '*' || tokens[at] === '/') {
      const divide = tokens[at++] === '/';
      let other = atom();
      if (other.px !== 0 || other.percent !== 0) [value, other] = [other, value];
      const factor = divide ? 1 / other.number : other.number;
      value = {
        number: value.number * factor,
        px: value.px * factor,
        percent: value.percent * factor,
      };
    }
    return value;
  };
  const sum = (): Amount => {
    const value = product();
    while (tokens[at] === '+' || tokens[at] === '-') {
      const sign = tokens[at++] === '+' ? 1 : -1;
      const other = product();
      value.number += sign * other.number;
      value.px += sign * other.px;
      value.percent += sign * other.percent;
    }
    return value;
  };
  try {
    const value = sum();
    return at === tokens.length ? value : null;
  } catch (error) {
    if (error === failed) return null;
    throw error;
  }
}

/** Splits a value at the spaces outside its parentheses. */
function parts(value: string): string[] {
  const found = [''];
  let depth = 0;
  for (const character of value.trim().replace(/\s+/gu, ' ')) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ' ' && depth === 0) found.push('');
    else found[found.length - 1] += character;
  }
  return found;
}

const round = (value: number): number => Math.round(value * 100) / 100 || 0;

export function windowLengths(sheet: Root): WindowLengths {
  const declared = new Map<string, string>();
  sheet.walkRules((rule) => {
    if (rule.selectors.join() !== WINDOWS) return;
    rule.walkDecls(/^--dialog-/u, ({ prop, value }) => void declared.set(prop, value));
  });
  return {
    declared,
    at(value, { dockX = 0, dockY = 0, squeeze = 0 }) {
      const given = new Map([
        ['--dialog-dock-x', String(dockX)],
        ['--dialog-dock-y', String(dockY)],
        ['--dialog-squeeze', `${squeeze}px`],
      ]);
      let resolved = value;
      for (let last = ''; last !== resolved;) {
        last = resolved;
        resolved = resolved.replace(
          /var\((--[\w-]+)(?:,\s*[^()]*)?\)/gu,
          (reference, name: string) =>
            given.get(name) ??
            (name.startsWith('--safe-') ? '0px' : (declared.get(name) ?? reference)),
        );
      }
      return parts(resolved)
        .map((part) => {
          const length = evaluate(part);
          if (!length) return part;
          const { number, px, percent } = length;
          if (percent !== 0) return px === 0 ? `${round(percent)}%` : part;
          return /px|%/u.test(part) ? `${round(px)}px` : String(round(number));
        })
        .join(' ');
    },
  };
}
