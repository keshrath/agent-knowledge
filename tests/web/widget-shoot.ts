// =============================================================================
// The MCP Apps widget in a real host (the ext-apps AppBridge, widget-host.js), fed by
// the real MCP server on the scratch fixture: screenshots of each view, light and dark,
// and a click through to an entry. Fails on a console error or a rendered script.
//   npx tsx tests/web/widget-shoot.ts [outDir]
// =============================================================================

import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ARCHITECTURE, EDGE_CASES, makeFixture } from './fixture.js';
// @ts-expect-error -- plain ESM build script without type declarations
import { buildWidget } from '../../src/web/build.mjs';

const out = path.resolve(process.argv[2] ?? 'docs/images/dashboard');
fs.mkdirSync(out, { recursive: true });

const f = makeFixture(3495);
Object.assign(process.env, f.env);
const { createServer } = await import('../../dist/server.js');
const [a, b] = InMemoryTransport.createLinkedPair();
await createServer().connect(a);
const client = new Client({ name: 'widget-shoot', version: '1' });
await client.connect(b);

const host = (
  await build({
    entryPoints: [path.join(import.meta.dirname, 'widget-host.js')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    write: false,
  })
).outputFiles[0]!.text;
const page = `<!doctype html><html><head><meta charset="utf-8"><title>widget</title><style>
:root{color-scheme:light;--page:#f4f4f6;--panel:#fff}:root[data-theme=dark]{color-scheme:dark;--page:#0f1012;--panel:#1a1b1f}
body{margin:0;padding:16px;background:var(--page)}#panel{background:var(--panel);border-radius:12px;padding:12px 14px}
iframe{width:100%;border:0;height:120px;display:block;background:transparent}</style></head>
<body><div id="panel"></div><script>window.WIDGET_HTML=${JSON.stringify(await buildWidget()).replace(/</g, '\\u003c')};</script>
<script type="module">${host}</script></body></html>`;
const harness = path.join(f.root, 'harness.html');
fs.writeFileSync(harness, page);

const browser = await chromium.launch();
const errors: string[] = [];
const SHOTS: Array<[string, string, Record<string, unknown>]> = [
  ['search', 'knowledge_search', { query: 'release' }],
  ['entry', 'knowledge', { action: 'read', path: ARCHITECTURE }],
  ['sessions', 'knowledge_session', { action: 'list', limit: 5 }],
  ['edge', 'knowledge', { action: 'read', path: EDGE_CASES }],
];
try {
  for (const theme of ['light', 'dark']) {
    for (const [name, tool, args] of SHOTS) {
      const p = await browser.newPage({
        viewport: { width: 720, height: 900 },
        deviceScaleFactor: 1,
      });
      p.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
      p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await p.exposeFunction('__callTool', (n: string, x: Record<string, unknown>) =>
        client.callTool({ name: n, arguments: x }),
      );
      const q = new URLSearchParams({ theme, tool, args: JSON.stringify(args) });
      await p.goto(`${pathToFileURL(harness).href}?${q}`);
      await p.waitForSelector('#panel[data-ready="1"]');
      const frame = p.frameLocator('#panel iframe');
      await frame.locator('h1, .row').first().waitFor();
      await p.waitForTimeout(400);
      if (name === 'edge') {
        if ((await frame.locator('.md script, .md img').count()) > 0)
          errors.push('edge: HTML rendered');
        await p.close();
        continue;
      }
      await p.locator('#panel').screenshot({ path: path.join(out, `widget-${name}-${theme}.png`) });
      if (name === 'search' && (await frame.locator('.row mark').count()) === 0)
        errors.push('search: the query is not marked in the hits');
      if (name === 'search' && theme === 'light') {
        await frame.getByRole('button', { name: 'Open Release ritual' }).click();
        await frame.locator('h1', { hasText: 'Release ritual' }).waitFor();
        await frame.getByRole('button', { name: 'Back' }).click();
        await frame.getByRole('button', { name: 'Open Release ritual' }).waitFor();
      }
      await p.close();
    }
  }
} finally {
  await browser.close();
  await client.close();
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.error(`widget shots in ${out}`);
