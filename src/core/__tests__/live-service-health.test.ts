import { describe, expect, it } from 'vitest';

import { readServiceHealth } from '../../../scripts/lib/service-health.mts';

const worker = { label: 'PRO room', service: 'musixquare-pro-room' };
const read = (body: string, status = 200) =>
  readServiceHealth(new Response(body, { status }), worker);

describe('live service health', () => {
  it('returns the service with its version only when the answer has one', async () => {
    const service = worker.service;
    await expect(read(JSON.stringify({ ok: true, service }))).resolves.toEqual({ service });
    await expect(
      read(JSON.stringify({ ok: true, service, workerVersionId: 'version' })),
    ).resolves.toEqual({ service, workerVersionId: 'version' });
  });

  it('refuses another status, text that is not JSON and an envelope of something else', async () => {
    await expect(read('down', 503)).rejects.toThrow('PRO room health HTTP 503: down');
    await expect(read('<html>')).rejects.toThrow('PRO room health returned invalid JSON');
    for (const payload of [
      null,
      [],
      { ok: false, service: worker.service },
      { ok: true, service: 'musixquare-developer-api' },
      { ok: true, service: worker.service, workerVersionId: 1 },
    ]) {
      await expect(read(JSON.stringify(payload))).rejects.toThrow(
        'PRO room health returned an invalid service envelope',
      );
    }
  });
});
