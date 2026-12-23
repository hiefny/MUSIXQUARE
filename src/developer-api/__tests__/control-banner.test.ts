import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { banner, fullBanner, terminalLook } from '../../../scripts/mx/banner.mts';

const short = { name: 'musixquare', version: '1.2.3 · control API v2' };
const checkout = { name: 'node scripts/mx.mts', version: 'control API v2' };
const logo = (columns: number, depth = 1) =>
  banner(columns, { depth, commands: false }).split('\n').slice(1, -2);

// The shapes are chosen by hand. A formatter or a stray edit must not move a cell.
const withNote = [
  '     ████   ██████████  ██    ██  ████████  ██  ██    ██  ████████  ██    ██  ████████  ████████  ████████',
  '     ██     ██  ██  ██  ██    ██  ██        ██  ▀██▄▄██▀  ██    ██  ██    ██  ██    ██  ██    ██',
  '   ▄▄██     ██  ██  ██  ██    ██  ████████  ██    ████    ██    ██  ██    ██  ████████  ████████  ██████',
  '  █████     ██  ██  ██  ██    ██        ██  ██  ▄██▀▀██▄  ██ ▄▄ ██  ██    ██  ██    ██  ██  ██▄',
  '  ▀███▀     ██  ██  ██  ████████  ████████  ██  ██    ██  ████████  ████████  ██    ██  ██   ▀██  ████████',
  '                                                             ▀▀',
];
const medium = [
  '  █▀█▀█ █  █ █▀▀▀ █ ▀▄ ▄▀ █▀▀█ █  █ █▀▀█ █▀▀█ ▀▀▀▀',
  '  █ █ █ █  █ ▀▀▀█ █  ▄▀▄  █  █ █  █ █▀▀█ █▀█▀ ▀▀▀',
  '  ▀ ▀ ▀ ▀▀▀▀ ▀▀▀▀ ▀ ▀   ▀ ▀▀█▀ ▀▀▀▀ ▀  ▀ ▀  ▀ ▀▀▀▀',
];
const smallest = [
  '  █▀█▀█ █ █ █▀▀ █ █ █ █▀█ █ █ █▀█ █▀█ ▀▀▀',
  '  █ █ █ █ █ ▀▀█ █ ▄▀▄ █ █ █ █ █▀█ ██▀ ▀▀',
  '  ▀ ▀ ▀ ▀▀▀ ▀▀▀ ▀ ▀ ▀ ▀█▀ ▀▀▀ ▀ ▀ ▀ ▀ ▀▀▀',
];

describe('start screen artwork', () => {
  it('keeps every row of the note and the wordmarks', () => {
    expect(logo(120)).toEqual(withNote);
    // The large wordmark alone is the same one without the column of the note.
    expect(logo(98)).toEqual(withNote.map((row) => '  ' + row.slice(12)));
    expect(logo(60)).toEqual(medium);
    expect(logo(43)).toEqual(smallest);
    expect(logo(20)).toEqual(['  MUSIXQUARE']);
  });

  it('paints each half cell of the note in its own blue, or each row where colours are few', () => {
    const cell = (left: string, top: string, bottom: string, run: string) =>
      `${left}\x1b[38;2;${top};48;2;${bottom}m${run}\x1b[39;49m`;
    const edge = (left: string, colour: string, run: string) =>
      `${left}\x1b[38;2;${colour}m${run}\x1b[39m`;
    const notes = (depth: number) =>
      logo(120, depth).map((row, y) => row.slice(0, row.length - withNote[y]!.slice(12).length));
    expect(notes(24)).toEqual([
      cell('     ', '59;130;246', '60;131;246', '▀▀▀▀') + '   ',
      cell('     ', '62;132;246', '66;134;246', '▀▀') + '     ',
      edge('   ', '78;142;247', '▄▄') + cell('', '72;138;246', '78;142;247', '▀▀') + '     ',
      cell('  ', '84;145;247', '90;149;247', '▀▀▀▀▀') + '     ',
      edge('  ', '97;154;248', '▀') +
        cell('', '97;154;248', '108;161;248', '▀▀▀') +
        edge('', '97;154;248', '▀') +
        '     ',
      ' '.repeat(12),
    ]);
    expect(notes(8)).toEqual([
      '  \x1b[38;5;69m   ████\x1b[39m   ',
      '  \x1b[38;5;69m   ██\x1b[39m     ',
      '  \x1b[38;5;69m ▄▄██\x1b[39m     ',
      '  \x1b[38;5;75m█████\x1b[39m     ',
      '  \x1b[38;5;75m▀███▀\x1b[39m     ',
      ' '.repeat(12),
    ]);
    expect(logo(120, 4)).toEqual(withNote);
  });

  it('changes size where the next wordmark fits and centres what has no room for the indent', () => {
    const shown = (columns: number) => logo(columns).map((row) => row.trim());
    const trimmed = (rows: string[]) => rows.map((row) => row.trim());
    const alone = trimmed(withNote.map((row) => row.slice(12)));
    for (const [from, to, rows] of [
      [104, 140, trimmed(withNote)],
      [94, 103, alone],
      [48, 93, trimmed(medium)],
      [39, 47, trimmed(smallest)],
      [10, 38, ['MUSIXQUARE']],
      [1, 9, []],
    ] as const) {
      expect(shown(from), `${from} columns`).toEqual(rows);
      expect(shown(to), `${to} columns`).toEqual(rows);
    }
    for (const [columns, indent] of [
      [48, 0],
      [49, 0],
      [50, 1],
      [51, 1],
      [52, 2],
      [53, 2],
    ] as const)
      expect(logo(columns)[0]).toBe(' '.repeat(indent) + medium[0]!.trim());
  });
});

describe('start screen commands', () => {
  const lines = (columns: number, options: Parameters<typeof banner>[1] = short) =>
    banner(columns, options).split('\n');

  it('lists the commands under the wordmark with the version at the lower right', () => {
    const under = ' '.repeat(12);
    // The descender of the large Q takes the place of the empty line.
    expect(lines(120)).toEqual([
      '',
      ...withNote,
      under + 'musixquare browser         host or join a room from this terminal',
      under + 'musixquare mcp --browser   connect an AI client',
      under +
        'musixquare --help          all commands' +
        ' '.repeat(94 - 39 - 22) +
        '1.2.3 · control API v2',
      '',
      '',
    ]);
    expect(lines(80)).toEqual([
      '',
      ...medium,
      '',
      '  musixquare browser         host or join a room from this terminal',
      '  musixquare mcp --browser   connect an AI client',
      '  musixquare --help          all commands    1.2.3 · control API v2',
      '',
      '',
    ]);
  });

  it('dims all but the wordmark and the command itself', () => {
    const dim = (text: string) => `\x1b[2m${text}\x1b[22m`;
    for (const depth of [4, 8, 24])
      expect(lines(80, { ...short, depth }).slice(5, 8)).toEqual([
        `  ${dim('musixquare ')}browser         ${dim('host or join a room from this terminal')}`,
        `  ${dim('musixquare ')}mcp --browser   ${dim('connect an AI client')}`,
        `  ${dim('musixquare ')}--help          ${dim('all commands')}    ${dim(short.version)}`,
      ]);
  });

  it('shortens the descriptions, then drops them, then the commands', () => {
    const first = (columns: number, name: string) => lines(columns, { ...checkout, name })[5];
    const long = 'node scripts/mx.mts';
    expect(first(76, long)).toMatch(/^ {2}\S.* browser {9}host or join a room from this terminal$/);
    expect(first(75, long)).toMatch(/ browser {9}host or join a room$/);
    expect(first(58, long)).toMatch(/ browser {9}host or join a room$/);
    expect(first(57, long)).toMatch(/ browser {9}host \/ join$/);
    expect(first(48, long)).toMatch(/ browser {9}host \/ join$/);
    expect(first(47, long)).toBe('  node scripts/mx.mts browser');
    // 'mcp --browser' and the space before it take the last 14 of the 48 columns.
    expect(first(48, 'x'.repeat(34))).toBe('x'.repeat(34) + ' browser');
    expect(lines(48, { ...checkout, name: 'x'.repeat(35) })).toEqual(
      banner(48, { commands: false }).split('\n'),
    );
  });

  it('goes by the plain name where blocks cannot be drawn', () => {
    expect(banner(120, { ...short, ascii: true })).toBe(
      '\n  MUSIXQUARE  1.2.3 - control API v2\n\n',
    );
    expect(banner(38, short)).toBe('\n  MUSIXQUARE  1.2.3 · control API v2\n\n');
    expect(banner(35, short)).toBe('\n  MUSIXQUARE\n\n');
    expect(banner(120, { ...short, ascii: true, commands: false })).toBe('\n  MUSIXQUARE\n\n');
  });

  it('is whole only with the artwork, and with the commands where they are wanted', () => {
    for (const columns of [undefined, 39, 47, 80, 120]) {
      expect(fullBanner(columns, checkout)).toBe(banner(columns, checkout));
      const alone = { ...checkout, depth: 24, commands: false };
      expect(fullBanner(columns, alone)).toBe(banner(columns, alone));
    }
    for (const commands of [true, false]) {
      for (const columns of [38, 9]) expect(fullBanner(columns, { commands })).toBe('');
      expect(fullBanner(120, { commands, ascii: true })).toBe('');
    }
    const long = { ...checkout, name: 'x'.repeat(35) };
    expect(fullBanner(48, long)).toBe('');
    expect(fullBanner(48, { ...long, commands: false })).not.toBe('');
  });

  it('takes 80 columns for a terminal that reports no size', () => {
    for (const columns of [undefined, 0, NaN])
      expect(banner(columns, short)).toBe(banner(80, short));
  });

  it('goes by the name and version of this tool unless told otherwise', () => {
    // A checkout has no package version, so only the part of the control API is left.
    expect(banner(80)).toBe(banner(80, checkout));
  });

  it('fits every width without a throw, and has no escape sequence without colour', () => {
    const names = [short, checkout, { ...checkout, name: 'x'.repeat(200) }];
    for (let columns = 1; columns <= 140; columns++)
      for (const depth of [1, 4, 8, 24])
        for (const ascii of [false, true])
          for (const commands of [false, true])
            for (const name of names) {
              const screen = banner(columns, { ...name, depth, ascii, commands });
              const text = stripVTControlCharacters(screen);
              const widest = Math.max(...text.split('\n').map((line) => line.length));
              expect(widest).toBeLessThanOrEqual(columns);
              // Colour changes no character apart from the full cells it paints as halves.
              const colourless = banner(columns, { ...name, ascii, commands });
              expect(colourless).not.toContain('\x1b');
              if (depth < 24) expect(text).toBe(colourless);
              // eslint-disable-next-line no-control-regex
              if (ascii) expect(text).toMatch(/^[\x00-\x7f]*$/);
            }
  });
});

describe('what a terminal can show', () => {
  const terminal = (depth = 24) => ({
    isTTY: true,
    columns: 100,
    getColorDepth: vi.fn((_env?: object) => depth),
  });
  const look = (env: NodeJS.ProcessEnv, platform = 'linux', depth = 24) =>
    terminalLook(terminal(depth), env, platform);

  it('draws nothing on a stream that is not a terminal', () => {
    expect(terminalLook({ ...terminal(), isTTY: false }, {}, 'linux')).toBeNull();
    expect(terminalLook({}, { FORCE_COLOR: '3', TERM: 'xterm' }, 'linux')).toBeNull();
  });

  it('takes the width and the colours from the stream', () => {
    const stream = terminal();
    const env = { TERM: 'xterm' };
    expect(terminalLook(stream, env, 'linux')).toEqual({ columns: 100, depth: 24, ascii: false });
    expect(stream.getColorDepth).toHaveBeenCalledWith(env);
    expect(look(env, 'linux', 8)).toEqual({ columns: 100, depth: 8, ascii: false });
    expect(terminalLook({ isTTY: true }, env, 'linux')).toEqual({ depth: 1, ascii: false });
  });

  it('leaves the colours out on request', () => {
    for (const env of [{ NO_COLOR: '1' }, { NO_COLOR: '0' }, { FORCE_COLOR: '0' }])
      expect(look(env)).toEqual({ columns: 100, depth: 1, ascii: false });
    for (const env of [{ NO_COLOR: '' }, { FORCE_COLOR: '1' }]) expect(look(env)?.depth).toBe(24);
  });

  it('keeps to plain letters on a dumb terminal and in the old Windows console', () => {
    const plain = { columns: 100, depth: 1, ascii: true };
    expect(look({ TERM: 'dumb' })).toEqual(plain);
    expect(look({ TERM: 'dumb', WT_SESSION: 'a' }, 'win32')).toEqual(plain);
    expect(look({}, 'win32')).toEqual(plain);
    expect(look({})?.ascii).toBe(false);
    for (const env of [{ WT_SESSION: 'a' }, { TERM_PROGRAM: 'a' }, { TERM: 'xterm' }])
      expect(look(env, 'win32')).toEqual({ columns: 100, depth: 24, ascii: false });
  });
});
