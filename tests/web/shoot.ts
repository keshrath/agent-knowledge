// =============================================================================
// The dashboard's screenshots for docs/DASHBOARD.md (npm run web:shots [outDir]): the real
// server on the scratch fixture, light, dark and phone width.
// =============================================================================

import { chromium, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ARCHITECTURE, makeFixture, startServer, stopServer } from './fixture.js';

const out = path.resolve(process.argv[2] ?? 'docs/images/dashboard');
fs.mkdirSync(out, { recursive: true });

const f = makeFixture(3497);
const server = await startServer(f);
const browser = await chromium.launch();

async function shot(page: Page, hash: string, name: string, ready: string): Promise<void> {
  await page.goto(`${f.base}/${hash}`);
  await page.locator('.state.up').waitFor();
  await page.locator(ready).first().waitFor();
  await page.waitForTimeout(300);
  // The scratch folder's path names this machine's user: the docs show the default one.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.content-head .mono'))
      el.textContent = '~/agent-knowledge';
  });
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.error(`${name}.png`);
}

try {
  for (const scheme of ['light', 'dark'] as const) {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 860 },
      colorScheme: scheme,
      deviceScaleFactor: 1,
    });
    await shot(page, '#/browse', `browse-${scheme}`, '.row');
    await shot(page, `#/entry/${encodeURIComponent(ARCHITECTURE)}`, `entry-${scheme}`, '.graph');
    await shot(page, '#/search?q=release', `search-${scheme}`, '.row');
    await shot(page, '#/sessions', `sessions-${scheme}`, '.row');
    await shot(page, '#/health', `health-${scheme}`, '.analysis h3');
    await page.close();
  }
  const phone = await browser.newPage({
    viewport: { width: 375, height: 812 },
    colorScheme: 'light',
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await shot(phone, '#/browse', 'browse-mobile', '.row');
  await shot(phone, `#/entry/${encodeURIComponent(ARCHITECTURE)}`, 'entry-mobile', '.md');
  await phone.close();
} finally {
  await browser.close();
  await stopServer(server);
}
