/**
 * The Apps-in-Toss build is retired. Its two former app-scoped origins and an
 * unrelated mini-app origin must all be refused by every live Worker.
 */
export const REJECTED_TOSS_ORIGINS = Object.freeze([
  'https://musixquare.apps.tossmini.com',
  'https://musixquare.private-apps.tossmini.com',
  'https://unrelated.apps.tossmini.com',
]);
