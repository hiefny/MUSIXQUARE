import type { IncomingMessage, ServerResponse } from 'node:http';

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(body));
}

export function isLocalPreviewRequest(request: IncomingMessage): boolean {
  const address = request.socket.remoteAddress;
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false;
  const host = request.headers.host;
  if (host !== '127.0.0.1:4317' && host !== 'localhost:4317') return false;
  const origin = request.headers.origin;
  return (
    (!origin || origin === `http://${host}`) && request.headers['sec-fetch-site'] !== 'cross-site'
  );
}
