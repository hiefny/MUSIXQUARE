/** The health answer that the live checks of the Developer API and PRO room Workers expect. */

export interface ServiceHealth {
  service: string;
  workerVersionId?: string;
}

/** Checks a `/health` answer. `label` starts every error message. */
export async function readServiceHealth(
  response: Response,
  { label, service }: { readonly label: string; readonly service: string },
): Promise<ServiceHealth> {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${label} health HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`${label} health returned invalid JSON`);
  }
  const health = (
    payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  ) as Record<string, unknown>;
  if (
    health.ok !== true ||
    health.service !== service ||
    (health.workerVersionId !== undefined && typeof health.workerVersionId !== 'string')
  ) {
    throw new Error(`${label} health returned an invalid service envelope`);
  }
  return {
    service,
    ...(typeof health.workerVersionId === 'string'
      ? { workerVersionId: health.workerVersionId }
      : {}),
  };
}
