/**
 * Inject local PeerJS server config into the page before app JS runs.
 * Uses the existing __MUSIXQUARE_PEER_SERVER__ hook in src/network/peer.ts.
 */
import type { Page } from '@playwright/test';
import { E2E_PEER_PORT } from '../config.ts';

const PEER_CONFIG = {
  host: '127.0.0.1',
  port: E2E_PEER_PORT,
  path: '/',
  secure: false,
  key: 'peerjs',
};

/** Only the local server, for a test whose page must look like a first visit. */
export async function useLocalPeerServer(page: Page): Promise<void> {
  await page.addInitScript((config) => {
    (window as unknown as Record<string, unknown>).__MUSIXQUARE_PEER_SERVER__ = config;
  }, PEER_CONFIG);
}

export async function injectPeerServer(page: Page): Promise<void> {
  await page.addInitScript((config) => {
    (window as unknown as Record<string, unknown>).__MUSIXQUARE_PEER_SERVER__ = config;
    try {
      localStorage.setItem('musixquare-demo-prompt-seen-v1', '1');
      localStorage.setItem('musixquare-app-used-v1', '1');
      localStorage.setItem('musixquare-keep-open-seen-v1', '1');
    } catch {
      // Init scripts also run on opaque documents such as about:blank, where
      // localStorage is intentionally unavailable.
    }

    type Getter = (path: string) => unknown;
    const stateHook = '__MUSIXQUARE_GET_STATE__';
    const projectionHook = '__MUSIXQUARE_GET_PLAYBACK_PROJECTION__';
    const win = window as unknown as Record<string, unknown>;
    let rawGetState: Getter | undefined;

    const projectPlayback = (): string | undefined => {
      if (!rawGetState) return undefined;

      const mode = rawGetState('playback.mode');
      const activity = rawGetState('playback.activity');
      const lifecycle = rawGetState('playback.lifecycle');
      const isReceivingSystemAudio = rawGetState('systemAudio.isReceiving');
      const meta = rawGetState('player.currentTrackMeta') as
        { systemAudioPlaceholder?: boolean } | null | undefined;

      if (mode === 'youtube') return 'PLAYING_YOUTUBE';
      if (
        mode === 'system-audio' ||
        isReceivingSystemAudio === true ||
        meta?.systemAudioPlaceholder === true
      ) {
        return 'PLAYING_SYSTEM_AUDIO';
      }

      if (mode === 'file') {
        if (activity === 'playing' || lifecycle === 'PLAYING') return 'PLAYING_AUDIO';
        if (activity === 'paused' || lifecycle === 'PAUSED' || lifecycle === 'READY') {
          return 'PAUSED';
        }
        return 'IDLE';
      }

      if (lifecycle === 'PLAYING') return 'PLAYING_AUDIO';
      if (lifecycle === 'PAUSED' || lifecycle === 'READY') return 'PAUSED';
      return 'IDLE';
    };

    const projectedGetState: Getter = (path) => {
      if (!rawGetState) {
        if (path === 'files.current' || path === 'network.hostConn') return null;
        return undefined;
      }
      return rawGetState(path);
    };

    Object.defineProperty(win, stateHook, {
      configurable: true,
      get: () => projectedGetState,
      set: (value: unknown) => {
        rawGetState = typeof value === 'function' ? (value as Getter) : undefined;
      },
    });

    win[projectionHook] = projectPlayback;
  }, PEER_CONFIG);
}
