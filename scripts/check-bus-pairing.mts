#!/usr/bin/env node
/**
 * check-bus-pairing.mts
 *
 * Static guard for EventBus emit/listen pairing.
 *
 * The bus is compile-time type-safe through src/core/events.ts EventMap, so
 * event names and payloads are guaranteed valid.
 * What TypeScript cannot see is whether an emitted event has any LISTENER, or
 * whether a listener waits for an event nobody emits. This guard closes that
 * runtime mismatch gap.
 *
 * It uses existence-pairing analysis:
 *   - DEAD EMIT     : bus.emit('x') exists, but no .on('x') in production code.
 *   - ORPHAN LISTEN : .on('x') exists, but no bus.emit('x') in production code.
 *   - UNUSED NAME   : the event list declares 'x', but nothing emits or listens.
 *
 * Scope / deliberate limitations (honest, not magic):
 *   - Only hand-authored domain events ("domain:action", i.e. contains ':' and
 *     does NOT start with 'state:'). The auto-derived state:* events legitimately
 *     have no listener most of the time, so including them would be pure noise.
 *   - Only string-literal event names. Dynamic names (template/variable) are
 *     skipped. Domain events in this repo are always literals.
 *   - Test files (__tests__, *.test.ts, *.spec.ts) are excluded from BOTH sets,
 *     so a test-only listener cannot mask a real production dead emit.
 *   - This is EXISTENCE pairing, not timing. Whether a listener is registered
 *     before the emit fires is out of scope (and not a pairing bug).
 *
 * Known-intentional or accepted cases go in ALLOWLIST below, each with a reason.
 *
 * Exit code: 0 if clean (modulo allowlist), 1 if findings remain.
 */

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { lineOf, readProductionSources, stripComments } from './lib/guard-source-files.mts';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');

// ── Allowlist ────────────────────────────────────────────────────
// Events intentionally unpaired in production. Format: name -> reason.
const ALLOWLIST = new Map<string, string>([
  // 'example:event', 'reason it is intentionally unpaired',
]);

// ── Matchers ─────────────────────────────────────────────────────
// \s* spans newlines, so multiline emit(\n 'name') is caught.
const EMIT_RE = /\bbus\.emit\(\s*['"]([^'"]+)['"]/g;
const LISTEN_RE = /\.(?:on|once)\(\s*['"]([^'"]+)['"]/g;

// The hand-authored events: one quoted key per line of BaseEventMap.
const EVENT_LIST_FILE = 'src/types/index.ts';
const EVENT_LIST_RE = /\binterface BaseEventMap \{\r?\n([\s\S]*?)\r?\n\}/;
const EVENT_KEY_RE = /^ {2}['"]([^'"]+)['"]\??:/gm;

const isDomainEvent = (name: string): boolean => name.includes(':') && !name.startsWith('state:');

function collect(
  text: string,
  file: string,
  expression: RegExp,
  target: Map<string, string[]>,
): void {
  expression.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = expression.exec(text))) {
    const name = match[1];
    if (!name) continue;
    if (!isDomainEvent(name)) continue;
    const location = `${file}:${lineOf(text, match.index)}`;
    const locations = target.get(name);
    if (locations) locations.push(location);
    else target.set(name, [location]);
  }
}

const emits = new Map<string, string[]>();
const listens = new Map<string, string[]>();

// Comments go first: event names in doc comments (e.g. the "bus.emit('audo:ready')"
// typo example in events.ts) are not call sites.
const sources = readProductionSources(ROOT, ['src']);
for (const [file, source] of sources) {
  const text = stripComments(source);
  collect(text, file, EMIT_RE, emits);
  collect(text, file, LISTEN_RE, listens);
}

const emitNames = new Set(emits.keys());
const listenNames = new Set(listens.keys());

const deadEmits = [...emitNames].filter((n) => !listenNames.has(n) && !ALLOWLIST.has(n)).sort();
const orphanListeners = [...listenNames]
  .filter((n) => !emitNames.has(n) && !ALLOWLIST.has(n))
  .sort();

const eventList = EVENT_LIST_RE.exec(stripComments(sources.get(EVENT_LIST_FILE) ?? ''))?.[1] ?? '';
const declaredNames = [...eventList.matchAll(EVENT_KEY_RE)]
  .map((match) => match[1] ?? '')
  .filter(isDomainEvent);
if (!declaredNames.length) {
  console.error(`No events found in BaseEventMap of ${EVENT_LIST_FILE}.`);
  process.exit(1);
}
const unusedNames = declaredNames
  .filter((n) => !emitNames.has(n) && !listenNames.has(n) && !ALLOWLIST.has(n))
  .sort();

// ── Report ───────────────────────────────────────────────────────
const pad = (value: string): string => `  ${value}`;
console.log('── EventBus pairing check ──────────────────────────────');
console.log(
  `domain events: ${declaredNames.length} declared, ${emitNames.size} emitted, ${listenNames.size} listened` +
    (ALLOWLIST.size ? `, ${ALLOWLIST.size} allowlisted` : ''),
);
console.log('');

if (deadEmits.length) {
  console.log(`DEAD EMITS (emitted, no production listener): ${deadEmits.length}`);
  for (const n of deadEmits) {
    console.log(pad(`'${n}'`));
    for (const loc of emits.get(n) ?? []) console.log(pad(pad(`emit  ${loc}`)));
  }
  console.log('');
}

if (orphanListeners.length) {
  console.log(`ORPHAN LISTENERS (listened, no production emitter): ${orphanListeners.length}`);
  for (const n of orphanListeners) {
    console.log(pad(`'${n}'`));
    for (const loc of listens.get(n) ?? []) console.log(pad(pad(`on    ${loc}`)));
  }
  console.log('');
}

if (unusedNames.length) {
  console.log(`UNUSED NAMES (declared, neither emitted nor listened): ${unusedNames.length}`);
  for (const n of unusedNames) console.log(pad(`'${n}'`));
  console.log('');
}

if (!deadEmits.length && !orphanListeners.length && !unusedNames.length) {
  console.log('OK — every domain event is paired (or allowlisted).');
  process.exit(0);
}

console.log(`Total findings: ${deadEmits.length + orphanListeners.length + unusedNames.length}`);
process.exit(1);
