/**
 * The Inter instances the font tools compare, in a module of its own because
 * font-files.mts imports app-face-digits.mts and both need them.
 */

/**
 * The Inter instances at which two Inter files must draw a code point alike,
 * and at which the digits' tnum glyphs must be the same glyphs and share one
 * advance: the default (opsz 14, wght 400) and every corner of opsz 14 and 32
 * with wght 100, 400, 700 and 900.
 */
export const INTER_INSTANCES: readonly (readonly (readonly [string, number])[])[] = [
  [],
  ...[100, 400, 700, 900].flatMap((wght) =>
    [14, 32].map(
      (opsz) =>
        [
          ['wght', wght],
          ['opsz', opsz],
        ] as const,
    ),
  ),
];
