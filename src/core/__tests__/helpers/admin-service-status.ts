import { vi } from 'vitest';

// Every dashboard load first reads the service status. For a test that is about
// another part, the service is up; all other requests go to its own answers.
export function stubFetchWithServiceUp(
  answer: (input: string, init?: RequestInit) => Response | Promise<Response>,
): void {
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) =>
    input === '/api/admin/service-status'
      ? Response.json({ serviceStatus: { enabled: false, revision: 0 } })
      : answer(input, init),
  );
}
