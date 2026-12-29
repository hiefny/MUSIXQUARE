/**
 * The production Workers and what each release target deploys. The deployment,
 * recovery and emergency tools read it here. The emergency tools keep their
 * own list of targets and their own order: they allow and combine the Workers
 * differently on purpose.
 */

/** Each production Worker and the configuration it deploys with. */
export const WORKER_CONFIGS = {
  'remote-share': 'cloudflare/wrangler.remote-share.toml',
  'pro-room': 'cloudflare/wrangler.pro-room.toml',
  signaling: 'cloudflare/wrangler.signaling.toml',
  'developer-api-facade': 'cloudflare/wrangler.developer-api-facade.toml',
  'developer-api': 'cloudflare/wrangler.developer-api.toml',
  app: 'cloudflare/wrangler.app.toml',
} as const;

export type WorkerTarget = keyof typeof WORKER_CONFIGS;

export function isWorkerTarget(value: unknown): value is WorkerTarget {
  return typeof value === 'string' && Object.hasOwn(WORKER_CONFIGS, value);
}

/** The Workers of each release target. */
export const RELEASE_TARGET_WORKERS = Object.freeze({
  'remote-share': ['remote-share'],
  signaling: ['signaling'],
  'pro-room': ['pro-room'],
  'developer-api': ['developer-api-facade', 'developer-api'],
  app: ['app'],
  all: ['pro-room', 'remote-share', 'signaling', 'developer-api-facade', 'developer-api', 'app'],
} satisfies Readonly<Record<string, readonly WorkerTarget[]>>);

export type ReleaseTarget = keyof typeof RELEASE_TARGET_WORKERS;

export function isReleaseTarget(value: unknown): value is ReleaseTarget {
  return typeof value === 'string' && Object.hasOwn(RELEASE_TARGET_WORKERS, value);
}
