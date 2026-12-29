import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { listStaleTranslations } from '../../../scripts/list-stale-translations.mts';

let root = '';

function git(...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function write(code: string, texts: Record<string, string>): void {
  const lines = Object.entries(texts).map(([key, value]) => `  '${key}':\n    '${value}',\n`);
  writeFileSync(
    join(root, `src/i18n/${code}.ts`),
    `const ${code} = {\n${lines.join('')}};\nexport default ${code};\n`,
  );
}

function commit(): void {
  git('add', '.');
  git('commit', '--no-gpg-sign', '-m', 'texts');
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = '';
});

describe('translations whose English changed later', { timeout: 30_000 }, () => {
  it('lists a key until its translation is written again', () => {
    root = mkdtempSync(join(tmpdir(), 'mxqr-stale-translations-'));
    mkdirSync(join(root, 'src/i18n'), { recursive: true });
    git('init');
    write('en', { lost: 'Other devices left', restored: 'Play', kept: 'Close' });
    write('de', { lost: 'Andere weg', restored: 'Start', kept: 'Zu' });
    commit();
    expect(listStaleTranslations(['de'], root).get('de')).toEqual([]);

    write('en', { lost: 'This device left', restored: 'Go', kept: 'Close' });
    commit();
    write('en', { lost: 'This device left', restored: 'Play', kept: 'Close' });
    commit();
    expect(listStaleTranslations(['de'], root).get('de')).toEqual([
      {
        key: 'lost',
        englishThen: 'Other devices left',
        englishNow: 'This device left',
        translation: 'Andere weg',
      },
    ]);

    // An edit that is not committed yet already counts, in either language.
    write('en', { lost: 'This device left', restored: 'Play', kept: 'Hide' });
    write('de', { lost: 'Dieses weg', restored: 'Start', kept: 'Zu' });
    expect(
      listStaleTranslations(['de'], root)
        .get('de')
        ?.map(({ key }) => key),
    ).toEqual(['kept']);
  });
});
