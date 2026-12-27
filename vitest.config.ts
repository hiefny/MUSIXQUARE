import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

// On Windows, running workerd alongside many TypeScript analyses can starve
// both of CPU. Keep Vitest's defaults where even watch mode (half the CPUs)
// would use fewer workers. Explicit --maxWorkers still takes precedence.
const windowsWorkerCap = 5;
const capWorkers = process.platform === 'win32' && availableParallelism() >= 2 * windowsWorkerCap;

export default defineConfig({
  test: {
    ...(capWorkers ? { maxWorkers: windowsWorkerCap } : {}),
    include: ['src/**/__tests__/**/*.test.ts'],
    exclude: ['src/**/__tests__/fixtures/**'],
    setupFiles: ['./src/core/__tests__/network-guard.setup.ts'],
    environment: 'node',
    globals: true,
    // Keep initialization calls available to assertions; Vitest 5 clears them by default.
    clearMocks: false,
    testTimeout: 15000,
    typecheck: {
      tsconfig: './tsconfig.test.json',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/__tests__/**',
        'src/types/**',
        'src/vite-env.d.ts',
        // Bootstrap and service-worker registration are browser-only entry points.
        'src/app.ts',
        'src/sw-register.ts',
        // Capability tokens are covered through Worker/API tests and real fetch/browser flows.
        'src/core/capability.ts',
        // The critical profile measures the shared context and the capture code.
        'src/audio/context.ts',
        'src/audio/system-capture.ts',
        // The demo's short track list.
        'src/demo/tracks.ts',
        // System audio requires RTCPeerConnection; the critical profile measures its receivers.
        'src/network/system-audio-host.ts',
        'src/network/system-audio-guest.ts',
        'src/network/system-audio-sfu.ts',
        'src/network/system-audio-debug.ts',
        'src/network/webrtc-audio-decoder-primer.ts',
        // Transport adapters depend on browser WebSocket/WebRTC and Cloudflare behavior.
        'src/network/transport/**',
        // Remote object storage depends on WebCrypto, fetch, and R2-style HTTP semantics.
        'src/share/**',
        // The critical profile measures the preload.
        'src/storage/preload.ts',
        // Player depends on AudioContext / AudioBufferSourceNode.
        'src/player/playback.ts',
        'src/player/transport.ts',
        // YouTube requires IFrame API / iframe state.
        'src/youtube/search.ts',
        'src/youtube/_state.ts',
        // Dedicated-worker globals are not instrumented by the Node coverage harness.
        'src/workers/sync.worker.ts',
        // Platform module-scope constants depend on navigator.
        'src/core/platform.ts',
        // Small DOM modules are coupled to browser rendering and interaction timing.
        'src/ui/copy-email.ts',
        'src/ui/large-room-warnings.ts',
        'src/ui/range-drag.ts',
        'src/ui/theme-chrome.ts',
        // Test-only / dev infrastructure.
        'src/core/session-scope.ts',
      ],
      thresholds: {
        // Node 24 broad baseline (2026-08-08): statements 79.12,
        // branches 72.72, functions 87.01, lines 82.87. Leave a small
        // instrumentation margin while making the PR job a real ratchet.
        lines: 81,
        functions: 85,
        branches: 71,
        statements: 78,
        // The largest modules of the rooms, the players and the chat keep
        // floors of their own, so a good average cannot hide them. They sit
        // about two points below a Node 24 run of 2026-12-26 with only the
        // test files that load them directly; the whole suite can only add.
        'src/player/playlist.ts': {
          statements: 80,
          branches: 73,
          functions: 84,
          lines: 83,
        },
        'src/youtube/player.ts': {
          statements: 86,
          branches: 79,
          functions: 90,
          lines: 89,
        },
        'src/youtube/iframe.ts': {
          statements: 86,
          branches: 82,
          functions: 94,
          lines: 88,
        },
        'src/ui/chat.ts': {
          statements: 88,
          branches: 80,
          functions: 90,
          lines: 91,
        },
        'src/youtube/sync.ts': {
          statements: 86,
          branches: 82,
          functions: 94,
          lines: 88,
        },
        'src/network/host.ts': {
          statements: 82,
          branches: 78,
          functions: 88,
          lines: 87,
        },
        'src/network/guest.ts': {
          statements: 79,
          branches: 71,
          functions: 88,
          lines: 85,
        },
        'src/ui/connect.ts': {
          statements: 85,
          branches: 79,
          functions: 84,
          lines: 89,
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': '/src',
    },
  },
});
