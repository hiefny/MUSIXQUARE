/** Public control protocol. Independent of app builds and private storage records. */
export const CONTROL_API_VERSION = 2;

export type ControlResult<T = unknown> =
  | { ok: true; command: string; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        retryable: boolean;
        requestId?: string;
        /** How long the room API asks to wait before the next request. */
        retryAfterSeconds?: number;
      };
    };

export function failure(code: string, message: string): ControlResult<never> {
  return { ok: false, error: { code, message, retryable: false } };
}

/** Both words are 11 characters long like a video ID, but an embed address
 *  uses them for a playlist and a channel's live stream. */
export function isYouTubeVideoId(value: string): boolean {
  return /^(?!(?:videoseries|live_stream)$)[A-Za-z0-9_-]{11}$/.test(value);
}

/** Only extract an ID. Neither server nor SDK should fetch a user-supplied URL. */
export function singleVideoId(source: unknown): string | null {
  if (typeof source !== 'string' || source.length > 2048) return null;
  if (isYouTubeVideoId(source)) return source;
  try {
    const url = new URL(source);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    let id: string | null;
    if (url.hostname === 'youtu.be') {
      id = url.pathname.slice(1);
    } else if (
      ['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com'].includes(
        url.hostname,
      )
    ) {
      id =
        url.pathname === '/watch'
          ? url.searchParams.get('v')
          : (/^\/(?:shorts|embed|live)\/([^/]+)$/.exec(url.pathname)?.[1] ?? null);
    } else return null;
    return id && isYouTubeVideoId(id) ? id : null;
  } catch {
    return null;
  }
}
