// =============================================================================
// agent-knowledge — the web dashboard's files (GET /, /app.js, /app.css)
//
// Built into dist/web by src/web/build.mjs. Read per request (a few KB), so a
// rebuild shows on reload. A strict CSP: only this origin's script, style and
// fetches; no inline script, no frames, no forms.
// =============================================================================

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HttpError, type RouteHandler } from './http.js';

/** Where the built web files are: the same relative path from src/transport and dist/transport. */
export const WEB_DIR = fileURLToPath(new URL('../../dist/web/', import.meta.url));

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function asset(file: string, type: string): RouteHandler {
  return (_req, res) => {
    let body: Buffer;
    try {
      body = readFileSync(WEB_DIR + file);
    } catch {
      throw new HttpError(404, 'The dashboard is not built: run npm run build');
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  };
}

/** The dashboard's routes: path → handler. */
export const WEB_ROUTES: Array<[string, RouteHandler]> = [
  ['/', asset('index.html', 'text/html; charset=utf-8')],
  ['/app.js', asset('app.js', 'text/javascript; charset=utf-8')],
  ['/app.css', asset('app.css', 'text/css; charset=utf-8')],
];
