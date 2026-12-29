import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import { parseSource, unwrapExpression } from '../../../scripts/lib/guard-ast.mts';
import {
  lineOf,
  readProductionSources,
  stripComments,
} from '../../../scripts/lib/guard-source-files.mts';

const roots: string[] = [];

function tree(files: readonly string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'mxqr-guard-sources-'));
  roots.push(root);
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), `// ${file}\n`);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('production sources of the static guards', () => {
  it('reads what ships and leaves out tests, declarations and packages', () => {
    const root = tree([
      'src/ui/player.ts',
      'src/ui/panel.tsx',
      'src/app.mts',
      'src/ui/player.test.ts',
      'src/ui/player.spec.ts',
      'src/types.d.ts',
      'src/types.d.mts',
      'src/ui/__tests__/helper.ts',
      'src/node_modules/pkg/index.ts',
      'src/ui/style.css',
      'other/outside.ts',
    ]);

    const sources = readProductionSources(root, ['src']);

    expect([...sources.keys()]).toEqual(['src/app.mts', 'src/ui/panel.tsx', 'src/ui/player.ts']);
    expect(sources.get('src/ui/player.ts')).toBe('// src/ui/player.ts\n');
  });

  it('fails on a missing directory unless the guard reports it itself', () => {
    const root = tree(['src/app.ts']);
    expect(() => readProductionSources(root, ['src', 'gone'])).toThrow('gone');
    expect([
      ...readProductionSources(root, ['src', 'gone'], { allowMissingDirectories: true }).keys(),
    ]).toEqual(['src/app.ts']);
  });

  it('keeps line numbers and URLs when it blanks comments', () => {
    const text = stripComments('/* a\n b */\nopen("https://example.com"); // emit()\nsend();');
    expect(text).not.toContain('emit()');
    expect(text).toContain('https://example.com');
    expect(lineOf(text, text.indexOf('send()'))).toBe(4);
  });
});

describe('parsed sources of the static guards', () => {
  it('parses a path again when its text changed, and only then', () => {
    const clean = parseSource('src/seeded.ts', 'reload();');
    expect(parseSource('src/seeded.ts', 'reload();')).toBe(clean);

    const seeded = parseSource('src/seeded.ts', 'reload(); reload();');
    expect(seeded.statements).toHaveLength(2);
    expect(parseSource('src/seeded.ts', 'reload();').statements).toHaveLength(1);
  });

  it('opens an await only for the caller that asks for it', () => {
    const statement = parseSource('src/await.ts', '(await load())!;').statements[0]!;
    const expression = (statement as ts.ExpressionStatement).expression;
    expect(ts.isAwaitExpression(unwrapExpression(expression))).toBe(true);
    expect(ts.isCallExpression(unwrapExpression(expression, { awaited: true }))).toBe(true);
  });
});
