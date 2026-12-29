import {
  ABUSE_RATE_RESPONSE_PROTOCOL,
  ABUSE_RATE_RESPONSE_PROTOCOL_HEADER,
  ABUSE_RATE_RESPONSE_RESULT_HEADER,
  SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_ENABLED_HEADER,
  SERVICE_CONTROL_STATUS_REVISION_HEADER,
  SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER,
  SERVICE_CONTROL_STATUS_VERSION_HEADER,
} from '../../../cloudflare/service-maintenance.ts';

// Some suites replace the global Response with a WebSocket-aware stand-in.
const NativeResponse = Response;

interface MaintenanceStateFixture {
  enabled: unknown;
  revision?: unknown;
  updatedAt?: unknown;
  activatedAt?: unknown;
}

/** The service-control object's answer about maintenance: versioned headers beside its JSON body. */
export function maintenanceControlResponse(
  serviceStatus: MaintenanceStateFixture,
  init: { status?: number } = {},
): Response {
  const { enabled, revision, updatedAt, activatedAt } = serviceStatus;
  return NativeResponse.json(
    { serviceStatus },
    {
      ...init,
      headers: {
        [SERVICE_CONTROL_STATUS_VERSION_HEADER]: '1',
        [SERVICE_CONTROL_STATUS_ENABLED_HEADER]:
          typeof enabled === 'boolean' ? String(Number(enabled)) : String(enabled),
        [SERVICE_CONTROL_STATUS_REVISION_HEADER]: String(revision),
        [SERVICE_CONTROL_STATUS_UPDATED_AT_HEADER]: String(updatedAt),
        [SERVICE_CONTROL_STATUS_ACTIVATED_AT_HEADER]: String(activatedAt),
      },
    },
  );
}

/** The service-control object's answer to a rate consume: its result travels in a header. */
export function abuseRateControlResponse(result: object): Response {
  return new NativeResponse(null, {
    headers: {
      [ABUSE_RATE_RESPONSE_PROTOCOL_HEADER]: ABUSE_RATE_RESPONSE_PROTOCOL,
      [ABUSE_RATE_RESPONSE_RESULT_HEADER]: JSON.stringify(result),
    },
  });
}
