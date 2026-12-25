import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { LANGUAGE_OPTIONS, localizedAboutPath, localizedAppPath } from '../src/i18n/locales.ts';
import {
  assertBootPreflightPinned,
  landingDictionaryPath,
  renderLocalizedAbout,
  renderLocalizedApp,
  splitLandingDictionaries,
} from './localized-html-lib.mts';

const repoRoot = process.cwd();
const distRoot = path.join(repoRoot, 'dist');
const appHtml = await readFile(path.join(distRoot, 'index.html'), 'utf8');
const aboutHtml = await readFile(path.join(distRoot, 'about.html'), 'utf8');
const landingI18nJavaScript = await readFile(path.join(distRoot, 'landing-i18n.js'), 'utf8');
const landing = splitLandingDictionaries(landingI18nJavaScript);
await mkdir(path.join(distRoot, 'landing-i18n'), { recursive: true });
await Promise.all([
  writeFile(path.join(distRoot, 'landing-i18n.js'), landing.runtime, 'utf8'),
  ...Array.from(landing.dictionaries, ([code, dictionary]) =>
    writeFile(path.join(distRoot, landingDictionaryPath(code)), dictionary, 'utf8'),
  ),
]);

for (const option of LANGUAGE_OPTIONS) {
  const localizedAbout = renderLocalizedAbout(aboutHtml, landingI18nJavaScript, option.code);
  const localizedApp = renderLocalizedApp(appHtml, option.code, localizedAbout.metadata);
  assertBootPreflightPinned(localizedApp, `[localized-html] ${localizedAppPath(option.code)}`);
  const outputDirectory =
    option.code === 'en' ? distRoot : path.join(distRoot, option.code.toLowerCase());
  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(path.join(outputDirectory, 'index.html'), localizedApp, 'utf8'),
    writeFile(path.join(outputDirectory, 'about.html'), localizedAbout.html, 'utf8'),
  ]);
  process.stdout.write(
    `[localized-html] ${localizedAppPath(option.code)} ${localizedAboutPath(option.code)}\n`,
  );
}
