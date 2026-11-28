// =============================================================================
// agent-knowledge — Request guard (every HTTP request)
//
//   - Host must exactly equal one of the loopback names with the server's
//     port (localhost:P, 127.0.0.1:P, [::1]:P), plus the bound host when the
//     operator binds elsewhere. Defeats DNS rebinding.
//   - An Origin (only browsers send one) is rejected, loopback ones included,
//     except the server's own (http:// + the Host just checked) on the calls
//     the web dashboard it serves makes: reads, deleting an entry and Sync now.
//     So no other page, on any origin, gets an answer or changes anything; and
//     the dashboard itself cannot write entries or post events. No CORS
//     headers. The pane, the hooks and agent-tasks send no Origin.
//   - Requests with a body on POST/PUT/PATCH/DELETE must be application/json,
//     so CORS-safelisted form posts never reach a handler.
// =============================================================================

import type { IncomingMessage, ServerResponse } from 'node:http';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** The requests the web dashboard makes: any read, an entry's delete, Sync now. */
function isDashboardCall(method: string | undefined, url: string | undefined): boolean {
  const path = (url ?? '/').split('?')[0]!;
  if (method === 'GET' || method === 'HEAD') return true;
  if (method === 'DELETE') return /^\/api\/knowledge\/[^/]+$/.test(path);
  return method === 'POST' && path === '/api/knowledge/sync';
}

/** Apply the policy; true when the request was answered (rejected). */
export type RequestGuard = (req: IncomingMessage, res: ServerResponse) => boolean;

function reject(res: ServerResponse, status: number, error: string): void {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify({ error }));
}

export function createRequestGuard(port: number, bindHost = '127.0.0.1'): RequestGuard {
  const names = new Set(LOOPBACK);
  if (!['0.0.0.0', '::', '[::]'].includes(bindHost)) {
    names.add(bindHost.includes(':') && !bindHost.startsWith('[') ? `[${bindHost}]` : bindHost);
  }
  const hosts = new Set([...names].map((h) => `${h.toLowerCase()}:${port}`));

  const checkHost = (host: string | undefined) => !!host && hosts.has(host.toLowerCase());

  return (req, res) => {
    if (!checkHost(req.headers.host)) {
      reject(res, 403, 'Forbidden host');
      return true;
    }
    const origin = req.headers.origin;
    if (
      origin !== undefined &&
      !(
        origin.toLowerCase() === `http://${req.headers.host!.toLowerCase()}` &&
        isDashboardCall(req.method, req.url)
      )
    ) {
      reject(res, 403, 'Forbidden origin');
      return true;
    }
    const length = req.headers['content-length'];
    const hasBody =
      (length !== undefined && length !== '0') || req.headers['transfer-encoding'] !== undefined;
    const type = String(req.headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (MUTATING.has(req.method ?? '') && hasBody && type !== 'application/json') {
      reject(res, 415, 'Content-Type must be application/json');
      return true;
    }
    return false;
  };
}
