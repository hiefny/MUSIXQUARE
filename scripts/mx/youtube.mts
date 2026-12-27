import type { BrowserContext } from '@playwright/test';
import type { Capabilities, Invoke } from '../../src/control/client.ts';
import { failure, type ControlResult } from '../../src/control/protocol.ts';
import { StartupError } from './startup.mts';

/**
 * YouTube allows its embedded player to play only where the person can see it, also when it is
 * muted. A page without a window reports itself visible, so the app cannot tell, and another
 * participant can start a video at any time. A session without a window therefore never loads
 * the player.
 */
export const windowlessNotice =
  'No browser window: YouTube does not play on this computer. Start again with --headed to play it in a window.';
export const windowNotice = 'Keep the window visible while YouTube plays.';

const playerHost =
  /^(?:(?:.+\.)?(?:youtube|youtube-nocookie|googlevideo)\.com|youtu\.be|s\.ytimg\.com)\.?$/;

/** Titles and still images stay open. Neither is the player. */
const isPlayerRequest = ({ origin, hostname, pathname }: URL) =>
  playerHost.test(hostname) &&
  origin !== 'https://img.youtube.com' &&
  !(origin === 'https://www.youtube.com' && pathname === '/oembed');

/** Set on the whole context, so it also covers frames, popups and the app's service worker. */
export async function blockPlayer(context: BrowserContext): Promise<void> {
  let told = false;
  try {
    await context.route(isPlayerRequest, async (route) => {
      if (!told)
        console.error(
          'A YouTube video was not played here, because this session has no window. If this session hosts the room, playback stopped for everyone.',
        );
      told = true;
      // A page that closes takes the request along. It never goes out either way.
      await route.abort().catch(() => {});
    });
  } catch {
    throw new StartupError(
      'The browser could not be kept from loading the YouTube player, so the session did not start.',
    );
  }
}

/** The answer of getCapabilities without a command that this session always refuses. */
function withoutCommand(result: ControlResult, command: string): ControlResult {
  if (!result.ok) return result;
  const data = result.data as Capabilities;
  return { ...result, data: { ...data, commands: data.commands.filter((n) => n !== command) } };
}

/** The page takes the files a person selected. A line of text cannot carry one. */
export function withoutFiles(invoke: Invoke): Invoke {
  return async (name, params) => {
    const result = await invoke(name, params);
    return name === 'getCapabilities' ? withoutCommand(result, 'queue.addFiles') : result;
  };
}

/**
 * The player of a Standard host is the clock of its room, so without one no device can play the
 * video. Anywhere else the command acts on the room and the other devices show their own player.
 */
export function withoutPlayer(invoke: Invoke): Invoke {
  return async (name, params) => {
    if (name === 'queue.add' || name === 'getCapabilities') {
      const room = await invoke('room.get');
      if (!room.ok) return room;
      const { role, kind } = room.data as { role?: unknown; kind?: unknown };
      if (role === 'host' && kind === 'standard')
        return name === 'getCapabilities'
          ? withoutCommand(await invoke(name, params), 'queue.add')
          : failure(
              'WINDOW_REQUIRED',
              'YouTube needs a browser window on the device that hosts the room. Start this tool again with --headed and create a new room.',
            );
    }
    const result = await invoke(name, params);
    if (name === 'room.create' && result.ok)
      console.error(
        'Without a window this room cannot play YouTube, and this tool cannot add local files. Start again with --headed to host.',
      );
    return result;
  };
}
