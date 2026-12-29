import { defineConfig } from 'vitest/config';

/**
 * Coverage ratchet for the release and operations tooling that can change
 * production state. Keep this profile narrow: it complements the application
 * and Worker profiles without treating every repository utility as runtime.
 */
export default defineConfig({
  test: {
    setupFiles: ['./src/core/__tests__/network-guard.setup.ts'],
    include: [
      'src/core/__tests__/app-build-floor-script.test.ts',
      'src/core/__tests__/apply-translation-suggestions.test.ts',
      'src/core/__tests__/d1-migration-contract.test.ts',
      'src/core/__tests__/durable-object-migration-contract.test.ts',
      'src/core/__tests__/emergency-deploy-guard.test.ts',
      'src/core/__tests__/emergency-deploy-orchestrator.test.ts',
      'src/core/__tests__/ops-drift-audit.test.ts',
      'src/core/__tests__/release-deployment-state.test.ts',
      'src/core/__tests__/release-evidence.test.ts',
      'src/core/__tests__/release-identity.test.ts',
      'src/core/__tests__/release-manifest.test.ts',
      'src/core/__tests__/release-r2-policy-state.test.ts',
      'src/core/__tests__/release-signaling-domain-state.test.ts',
      'src/core/__tests__/release-worker-floor-state.test.ts',
    ],
    environment: 'node',
    globals: true,
    // Keep initialization calls available to assertions; Vitest 5 clears them by default.
    clearMocks: false,
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'lcov'],
      reportsDirectory: 'coverage/release-tooling',
      include: [
        'scripts/app-build-floor.mts',
        'scripts/apply-translation-suggestions.mts',
        'scripts/audit-ops-drift.mts',
        'scripts/check-d1-migration-contract.mts',
        'scripts/check-durable-object-migration-contract.mts',
        'scripts/emergency-deploy.mts',
        'scripts/guard-emergency-deploy.mts',
        'scripts/lib/bounded-response.mts',
        'scripts/lib/json.mts',
        'scripts/lib/release-targets.mts',
        'scripts/lib/toml-text.mts',
        'scripts/release-deployment-state.mts',
        'scripts/release-evidence.mts',
        'scripts/release-identity.mts',
        'scripts/release-manifest.mts',
        'scripts/release-r2-policy-state.mts',
        'scripts/release-signaling-domain-state.mts',
        'scripts/release-worker-floor-state.mts',
      ],
      thresholds: {
        // Initial Node 24 baseline (2026-08-10): statements 75.31,
        // branches 68.96, functions 86.09, lines 76.71. Two consecutive
        // focused runs produced the same counts. Keep a small instrumentation
        // margin while making these production-mutation tools shrink-only.
        statements: 74,
        branches: 68,
        functions: 85,
        lines: 75,
        // Forced update Inc 4 baseline (2026-10-26): statements 86.77,
        // branches 81.88, functions 77.77, lines 89.93. The uncovered functions are
        // the production wiring (live fetch, ws socket, clock, step summary).
        'scripts/app-build-floor.mts': {
          statements: 85,
          branches: 80,
          functions: 76,
          lines: 88,
        },
        'scripts/audit-ops-drift.mts': {
          statements: 72,
          branches: 71,
          functions: 82,
          lines: 73,
        },
        'scripts/check-d1-migration-contract.mts': {
          statements: 79,
          branches: 74,
          functions: 95,
          lines: 80,
        },
        'scripts/check-durable-object-migration-contract.mts': {
          statements: 80,
          branches: 77,
          functions: 95,
          lines: 82,
        },
        'scripts/emergency-deploy.mts': {
          statements: 81,
          branches: 82,
          functions: 82,
          lines: 81,
        },
        'scripts/guard-emergency-deploy.mts': {
          statements: 70,
          branches: 57,
          functions: 65,
          lines: 72,
        },
        // Node 24 baseline (2026-12-30): statements 89.04, branches 78.57,
        // functions 81.25, lines 92.18. The deadline and size limit of the
        // drift audit and the R2 policy recovery live here.
        'scripts/lib/bounded-response.mts': {
          statements: 87,
          branches: 77,
          functions: 80,
          lines: 91,
        },
        'scripts/release-deployment-state.mts': {
          statements: 70,
          branches: 60,
          functions: 83,
          lines: 71,
        },
        // Node 24 baseline (2026-08-30): statements 79.66, branches 63.43,
        // functions 85.71, lines 79.64. This includes paginated GitHub API
        // responses through GITHUB_OUTPUT and partial-rerun attempt provenance.
        'scripts/release-evidence.mts': {
          statements: 78,
          branches: 62,
          functions: 84,
          lines: 78,
        },
        'scripts/release-identity.mts': {
          statements: 77,
          branches: 78,
          functions: 74,
          lines: 80,
        },
        'scripts/release-manifest.mts': {
          statements: 69,
          branches: 68,
          functions: 79,
          lines: 70,
        },
        'scripts/release-r2-policy-state.mts': {
          statements: 74,
          branches: 61,
          functions: 87,
          lines: 75,
        },
        // Node 24 baseline (2026-08-26): statements 74.94, branches 73.78,
        // functions 77.77, lines 78.29. Preserve a narrow instrumentation
        // margin while keeping the Custom Domain DELETE/ownership tool gated.
        'scripts/release-signaling-domain-state.mts': {
          statements: 73,
          branches: 72,
          functions: 76,
          lines: 77,
        },
        'scripts/release-worker-floor-state.mts': {
          statements: 81,
          branches: 74,
          functions: 83,
          lines: 81,
        },
      },
    },
  },
});
