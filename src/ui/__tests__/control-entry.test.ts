/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { log } from '../../core/log.ts';
import { installBrowserControls } from '../control-entry.ts';

vi.mock('../control-runtime.ts', () => {
  throw new Error('unavailable implementation with private details');
});

it('returns a bounded error without disclosing the reason for a failed control import', async () => {
  const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
  installBrowserControls();
  const result = await window.mx!.room.get();
  expect(result).toMatchObject({
    ok: false,
    error: { code: 'CONTROL_UNAVAILABLE', retryable: false },
  });
  expect(JSON.stringify(result)).not.toContain('private details');
  // The local console keeps the reason, without the command's parameters.
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    '[Control] Browser command failed',
    expect.any(Error),
  );
});
