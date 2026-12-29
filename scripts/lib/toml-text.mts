/**
 * Reading quotes and comments in a TOML line, shared by the guards that read
 * the Worker configurations as text. They do not use Wrangler's own parser:
 * the scheduled drift audit runs them without installing any package.
 * src/core/__tests__/wrangler-toml-readers.test.ts compares them with it.
 */

/** The line without its comment; a `#` inside either kind of quotes stays. */
export function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quote === '"') {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (character === "'") quote = null;
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === '#') return line.slice(0, index);
  }
  return line;
}

/**
 * Parse a one-line string, or an array of them, in double or single quotes.
 * Everything else that TOML allows, such as inline tables and multi-line
 * strings, throws, so the caller refuses it.
 */
export function parseTomlStrings(value: string): unknown {
  return JSON.parse(
    value
      .replace(/"(?:\\.|[^"\\])*"|'([^']*)'/gu, (quoted, literal: string | undefined) =>
        literal === undefined ? quoted : JSON.stringify(literal),
      )
      .replace(/,\s*\]$/u, ']'),
  );
}
