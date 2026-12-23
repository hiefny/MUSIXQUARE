import { program, versionText } from './program.mts';

// prettier-ignore
const note = [
  '   ████',
  '   ██',
  ' ▄▄██',
  '█████',
  '▀███▀',
];

// Ten evenly spaced samples of mx-blue in public/favicon.svg, one per half cell.
const blue = [
  ['59;130;246', '60;131;246'],
  ['62;132;246', '66;134;246'],
  ['72;138;246', '78;142;247'],
  ['84;145;247', '90;149;247'],
  ['97;154;248', '108;161;248'],
] as const;
const blue256 = [69, 69, 69, 75, 75];

const large = [
  '██████████  ██    ██  ████████  ██  ██    ██  ████████  ██    ██  ████████  ████████  ████████',
  '██  ██  ██  ██    ██  ██        ██  ▀██▄▄██▀  ██    ██  ██    ██  ██    ██  ██    ██',
  '██  ██  ██  ██    ██  ████████  ██    ████    ██    ██  ██    ██  ████████  ████████  ██████',
  '██  ██  ██  ██    ██        ██  ██  ▄██▀▀██▄  ██ ▄▄ ██  ██    ██  ██    ██  ██  ██▄',
  '██  ██  ██  ████████  ████████  ██  ██    ██  ████████  ████████  ██    ██  ██   ▀██  ████████',
  '                                                 ▀▀',
];

const medium = [
  '█▀█▀█ █  █ █▀▀▀ █ ▀▄ ▄▀ █▀▀█ █  █ █▀▀█ █▀▀█ ▀▀▀▀',
  '█ █ █ █  █ ▀▀▀█ █  ▄▀▄  █  █ █  █ █▀▀█ █▀█▀ ▀▀▀',
  '▀ ▀ ▀ ▀▀▀▀ ▀▀▀▀ ▀ ▀   ▀ ▀▀█▀ ▀▀▀▀ ▀  ▀ ▀  ▀ ▀▀▀▀',
];

const smallest = [
  '█▀█▀█ █ █ █▀▀ █ █ █ █▀█ █ █ █▀█ █▀█ ▀▀▀',
  '█ █ █ █ █ ▀▀█ █ ▄▀▄ █ █ █ █ █▀█ ██▀ ▀▀',
  '▀ ▀ ▀ ▀▀▀ ▀▀▀ ▀ ▀ ▀ ▀█▀ ▀▀▀ ▀ ▀ ▀ ▀ ▀▀▀',
];

const plain = 'MUSIXQUARE';
const width = (rows: readonly string[]) => Math.max(...rows.map((row) => row.length));
const gutter = width(note) + 3;
// Widest first. The note needs a column of its own, so the large wordmark also stands alone.
const sizes = [
  { rows: large, note: true },
  { rows: large, note: false },
  { rows: medium, note: false },
  { rows: smallest, note: false },
].map((size) => ({ ...size, width: width(size.rows) + (size.note ? gutter : 0) }));
type Size = (typeof sizes)[number];

// Each command with its description, longest first. The empty one leaves the command alone.
const commands = [
  ['browser', 'host or join a room from this terminal', 'host or join a room', 'host / join', ''],
  ['mcp --browser', 'connect an AI client', 'connect an AI client', 'AI client', ''],
  ['--help', 'all commands', 'all commands', 'commands', ''],
] as const;
const field = width(commands.map(([command]) => command)) + 3;

function paintNote(glyph: string, y: number, depth: number): string {
  const [top, bottom] = blue[y] ?? [];
  if (!glyph || depth < 8) return glyph;
  if (depth < 24) return `\x1b[38;5;${blue256[y]}m${glyph}\x1b[39m`;
  // A full cell uses ▀ with the bottom colour behind it. Partial edges stay transparent.
  return glyph.replace(/█+|▀+|▄+/g, (run) =>
    run.startsWith('█')
      ? `\x1b[38;2;${top};48;2;${bottom}m${'▀'.repeat(run.length)}\x1b[39;49m`
      : `\x1b[38;2;${run.startsWith('▄') ? bottom : top}m${run}\x1b[39m`,
  );
}

function logo(size: Size, depth: number): string[] {
  if (!size.note) return size.rows;
  return size.rows.map((row, y) => {
    const glyph = note[y] ?? '';
    return paintNote(glyph, y, depth) + ' '.repeat(gutter - glyph.length) + row;
  });
}

const indent = (columns: number, used: number) =>
  ' '.repeat(Math.min(2, Math.floor((columns - used) / 2)));

type Dim = (text: string) => string;

/** The commands with the longest descriptions that fit, or nothing when no command fits. */
function commandLines(
  available: number,
  art: number,
  { name, version, dim }: { name: string; version: string; dim: Dim },
): string[] {
  const prefix = name + ' ';
  for (const column of [1, 2, 3, 4] as const) {
    const rows = commands.map((row) => {
      const description = row[column];
      const command = description ? row[0].padEnd(field) : row[0];
      return { command, description, used: prefix.length + command.length + description.length };
    });
    const longest = Math.max(...rows.map(({ used }) => used));
    if (longest > available) continue;
    return rows.map(({ command, description, used }, i) => {
      const gap = Math.max(art, longest) - used - version.length;
      const tail = i === rows.length - 1 && gap >= 3 ? ' '.repeat(gap) + dim(version) : '';
      return dim(prefix) + command + (description && dim(description)) + tail;
    });
  }
  return [];
}

export interface BannerOptions {
  /** Bits of colour, as getColorDepth counts them. */
  depth?: number;
  /** The name in plain letters, for a terminal that cannot draw block characters. */
  ascii?: boolean;
  /** False leaves the logo alone, without the commands and the version. */
  commands?: boolean;
  name?: string;
  version?: string;
}

/** The start screen. No line is wider than the terminal, so a narrow one gets less of it. */
export function banner(
  columns: number | undefined,
  {
    depth = 1,
    ascii = false,
    commands: listed = true,
    name = program,
    version = versionText,
  }: BannerOptions = {},
): string {
  // A terminal without a known size reports none, or zero.
  const cols = columns !== undefined && Number.isInteger(columns) && columns > 0 ? columns : 80;
  const dim: Dim = (text) => (depth >= 4 ? `\x1b[2m${text}\x1b[22m` : text);
  const size = ascii ? undefined : sizes.find((candidate) => candidate.width <= cols);
  if (!size) {
    if (cols < plain.length) return '';
    const line = indent(cols, plain.length) + plain;
    const label = ascii ? version.replace('·', '-') : version;
    const fits = listed && line.length + 2 + label.length <= cols;
    return '\n' + line + (fits ? '  ' + dim(label) : '') + '\n\n';
  }
  const left = indent(cols, size.width);
  const art = logo(size, depth).map((row) => left + row);
  const under = left + (size.note ? ' '.repeat(gutter) : '');
  const lines = listed
    ? commandLines(cols - under.length, width(size.rows), { name, version, dim })
    : [];
  // The descender of the large Q already takes up the line in between.
  if (lines.length > 0 && size.rows !== large) art.push('');
  return ['', ...art, ...lines.map((line) => under + line), '', ''].join('\n');
}

/** The start screen where all that was asked for is drawn, or nothing where part would be missing. */
export function fullBanner(columns: number | undefined, options: BannerOptions): string {
  const logoOnly = banner(columns, { ...options, commands: false });
  // Without room for the artwork there is at most the plain name.
  if (!/[█▀▄]/.test(logoOnly)) return '';
  if (options.commands === false) return logoOnly;
  const screen = banner(columns, options);
  return screen === logoOnly ? '' : screen;
}

interface TerminalStream {
  isTTY?: boolean | undefined;
  columns?: number | undefined;
  getColorDepth?: ((env?: object) => number) | undefined;
}

/** What to draw on this stream, or nothing when it is not a terminal. */
export function terminalLook(
  stream: TerminalStream,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
) {
  if (!stream.isTTY) return null;
  // The old Windows console sets none of these. Under East Asian code pages it draws
  // block characters two cells wide.
  const oldConsole = platform === 'win32' && !env.WT_SESSION && !env.TERM_PROGRAM && !env.TERM;
  const ascii = oldConsole || env.TERM === 'dumb';
  const colourless = ascii || !!env.NO_COLOR || env.FORCE_COLOR === '0';
  const depth = colourless ? 1 : (stream.getColorDepth?.(env) ?? 1);
  return { columns: stream.columns, depth, ascii };
}
