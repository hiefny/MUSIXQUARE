import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettierConfig from 'eslint-config-prettier';

/**
 * What a browser writes in the language it is given. Chrome and Edge on a
 * computer come without Punjabi, so a single file asks for these and has the
 * Punjabi for them.
 */
export const LANGUAGE_FORMATS = [
  'NumberFormat',
  'DateTimeFormat',
  'DurationFormat',
  'RelativeTimeFormat',
  'ListFormat',
  'DisplayNames',
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
].map((property) => ({
  property,
  message:
    'Chrome and Edge on a computer have no Punjabi. Use src/i18n/locale-format.ts, or .workshop/landing/room-count.ts on the About page.',
}));

/**
 * A percentage put together by hand. Some languages write "%45" or "45 %". A
 * size in a style is no text: it goes to setProperty() or stands in brackets.
 */
const HAND_WRITTEN_PERCENTAGES = [
  ":not(CallExpression[callee.property.name='setProperty']) > TemplateLiteral > TemplateElement[value.cooked=/^\\s*%(?!\\))/]",
  "BinaryExpression[operator='+'] > Literal[value=/^\\s*%/]",
].map((selector) => ({
  selector,
  message: 'Use formatPercent() from src/i18n/locale-format.ts.',
}));

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettierConfig,
  {
    languageOptions: {
      parserOptions: {
        project: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
      'no-console': 'warn',
      // Application timers must be registered for lifecycle cleanup.
      'no-restricted-globals': [
        'error',
        {
          name: 'setTimeout',
          message: 'Use setManagedTimer() from core/timers.ts or delay() for awaitable delays.',
        },
        {
          name: 'setInterval',
          message: 'Use setManagedTimer(name, fn, ms, { interval: true }) from core/timers.ts.',
        },
      ],
      'no-restricted-properties': ['error', ...LANGUAGE_FORMATS],
      'no-restricted-syntax': ['error', ...HAND_WRITTEN_PERCENTAGES],
    },
  },
  {
    files: ['src/core/log.ts', 'src/core/log-capture.ts', 'src/ui/toast.ts', 'src/core/timers.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    // Managed-timer internals require the native timer APIs.
    files: ['src/core/timers.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['src/i18n/locale-format.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
  {
    // The developer's report is in English.
    files: ['src/chat/debug-console.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // Dedicated workers use their own WebWorker-only TypeScript project.
    // Keeping them in the normal lint run is important because decoder and
    // transport workers are production code, not generated assets.
    files: ['src/workers/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: './src/workers/tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Worker lifetimes are owned by their parent and do not use the window
      // timer registry.
      'no-restricted-globals': 'off',
    },
  },
  {
    // Tests have their own TypeScript project and deliberately use native
    // timers/console while exercising lifecycle and failure behavior. Keep
    // the production rules everywhere else while still linting test code for
    // unsafe constructs, undefined bindings, and unused values.
    files: ['src/**/__tests__/**/*.{cts,mts,ts,tsx}'],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.test.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
      'no-restricted-syntax': 'off',
      // Self-referential harnesses intentionally assign controllers after
      // their callbacks close over the binding, which prefer-const cannot
      // distinguish from an unnecessary mutable declaration.
      'prefer-const': 'off',
    },
  },
  {
    ignores: ['dist/', 'node_modules/'],
  },
);
