/** Installed clients and the PRO service share this session protocol across app releases. */
export const proSessionSchema = {
  snapshot: 2,
  playbackResult: 1,
  settingsSync: 1,
  queueMode: 1,
} as const;

export const PRO_ROOM_FACADE_PREFIX = '/api/pro-room';
export const PRO_ROOMS_PATH = '/v1/rooms';
/** Coarse platform of the entering device; an iPad's user agent reads as a Mac. */
export const DEVICE_PLATFORM_HEADER = 'X-MXQR-Device-Platform';
export const PRO_ENTRY_POLICY_HEADERS = Object.freeze({ 'X-MXQR-Pro-Entry-Policy': 'optional-v1' });

export function proRoomPath(code: string): string {
  return `${PRO_ROOMS_PATH}/${code}`;
}

export function proRoomCodeFromPath(pathname: string): string | undefined {
  if (!pathname.startsWith(PRO_ROOMS_PATH + '/')) return undefined;
  return /^(0\d{5})(?:\/|$)/.exec(pathname.slice(PRO_ROOMS_PATH.length + 1))?.[1];
}

export function matchProRoomFacade(pathname: string) {
  if (!pathname.startsWith(PRO_ROOM_FACADE_PREFIX + '/')) return null;
  const upstreamPath = pathname.slice(PRO_ROOM_FACADE_PREFIX.length);
  const roomCode = proRoomCodeFromPath(upstreamPath);
  return roomCode ? { upstreamPath, roomCode } : null;
}
