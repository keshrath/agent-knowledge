// =============================================================================
// The web dashboard end to end (npm run e2e:web): the built server (dist/) on a
// scratch knowledge base and port (fixture.ts), driven in Chromium. Every flow:
// browse, category filter, find, read, follow a link, safe Markdown, search,
// sessions, Health, Sync, live updates, delete, keyboard, phone width, dark mode
// and the server going away and coming back.
// =============================================================================

import { expect, test, type Page } from '@playwright/test';
import { execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ARCHITECTURE,
  EDGE_CASES,
  makeFixture,
  startServer,
  stopServer,
  writeEntry,
  type Fixture,
} from './fixture.js';

test.describe.configure({ mode: 'serial' });

let f: Fixture;
let server: ChildProcess | null = null;

test.beforeAll(async () => {
  f = makeFixture(3496);
  server = await startServer(f);
});

test.afterAll(async () => {
  await stopServer(server);
});

async function open(page: Page, hash = '#/browse'): Promise<void> {
  await page.goto(`${f.base}/${hash}`);
  await expect(page.locator('.state')).toHaveText('Live');
}

const rows = (page: Page) => page.locator('.rows .row');

test('browse: every entry newest first, then a category, then find', async ({ page }) => {
  await open(page);
  await expect(page.locator('h1')).toHaveText('All entries');
  await expect(rows(page)).toHaveCount(14);
  await expect(rows(page).first()).toContainText('agent-knowledge architecture');
  await expect(page.locator('.version')).toHaveText(/^v\d+\.\d+\.\d+$/);

  await page.getByRole('link', { name: 'decisions (3)' }).click();
  await expect(page).toHaveURL(/#\/browse\?cat=decisions$/);
  await expect(page.locator('h1')).toHaveText('Decisions');
  await expect(rows(page)).toHaveCount(3);

  await page.getByRole('link', { name: 'All entries (14)' }).click();
  await page.getByLabel('Find entries by title, path or tag').fill('postgres');
  await expect(page.locator('h1')).toHaveText('Matches');
  await expect(rows(page)).toHaveCount(3);
  await page.getByLabel('Find entries by title, path or tag').fill('postgres zzz');
  await expect(page.getByText('No entry matches “postgres zzz”.')).toBeVisible();

  await page.getByRole('link', { name: 'snapshots (1)' }).click();
  await page.getByLabel('Find entries by title, path or tag').fill('');
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().click();
  await expect(page.locator('h1')).toHaveText('Polish the dashboard header');
  await page.getByRole('button', { name: 'Open the session' }).click();
  await expect(page.locator('h1')).toHaveText('web-demo');
});

test('read an entry, follow a link both ways, and come back', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Open agent-knowledge architecture' }).click();
  await expect(page).toHaveURL(new RegExp(`#/entry/${encodeURIComponent(ARCHITECTURE)}$`));
  await expect(page.locator('h1')).toHaveText('agent-knowledge architecture');
  const md = page.locator('.md');
  // The heading repeating the title is not drawn twice; the rest is real Markdown.
  await expect(md.locator('h3')).toHaveText(['Layers', 'Search']);
  await expect(md.locator('h2')).toHaveCount(0);
  await expect(md.locator('table tr')).toHaveCount(3);
  await expect(md.locator('pre code')).toContainText('searchKnowledge');
  await expect(page.locator('.facts')).toContainText('projects');
  await expect(page.locator('.tags .tag')).toHaveText(['#architecture', '#mcp', '#typescript']);

  const links = page.locator('.links .link-row');
  await expect(links).toHaveCount(6);
  await expect(page.locator('.card-head', { hasText: 'Links' })).toContainText('4 out · 2 in');
  await expect(page.locator('.links .missing')).toContainText('notes/old-design.md');
  await expect(page.locator('svg.graph .node')).toHaveCount(6);

  // A link in the body and one in the links list.
  await md.getByRole('link', { name: 'the loopback decision' }).click();
  await expect(page.locator('h1')).toHaveText('REST API is loopback only');
  await expect(page.locator('.links .link-row')).toContainText(['agent-knowledge architecture']);
  await page.locator('.links').getByRole('link', { name: 'agent-knowledge architecture' }).click();
  await expect(page.locator('h1')).toHaveText('agent-knowledge architecture');
  await page.locator('.links').getByRole('link', { name: 'Release ritual' }).click();
  await expect(page.locator('h1')).toHaveText('Release ritual');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('h1')).toHaveText('agent-knowledge architecture');
  // A graph node opens its entry too.
  await page
    .locator('svg.graph .node.clickable', { hasText: 'Postgres tuning notes' })
    .locator('circle')
    .click();
  await expect(page.locator('h1')).toHaveText('Postgres tuning notes');
});

test('an entry body never becomes HTML or a script link', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await open(page, `#/entry/${encodeURIComponent(EDGE_CASES)}`);
  const md = page.locator('.md');
  await expect(md).toContainText('<script>window.xssProbe = 1</script>');
  await expect(md).toContainText('<img src=x onerror="window.xssProbe = 2">');
  await expect(md.locator('script, img, iframe, object, embed')).toHaveCount(0);
  const hrefs = await md.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual([
    'https://example.com/safe',
    `#/entry/${encodeURIComponent('decisions/sqlite-over-postgres.md')}`,
  ]);
  await expect(md.locator('a[href="https://example.com/safe"]')).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  );
  await expect(md).toContainText('a script link');
  await md.getByText('a script link').click();
  expect(
    await page.evaluate(() => (window as unknown as { xssProbe?: number }).xssProbe),
  ).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test('search: entries, then past sessions, a session hit opening its summary', async ({ page }) => {
  await open(page);
  await page.getByRole('link', { name: 'Search', exact: true }).click();
  await expect(page.locator('h1')).toHaveText('Search');
  await page.getByLabel('Search entries and past sessions').fill('release');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/search\?q=release$/);
  const entryHits = page.getByRole('list', { name: 'Entry hits' }).locator('.row');
  await expect(entryHits.first()).toContainText('Release ritual');
  await expect(entryHits.first().locator('mark').first()).toHaveText('Release');
  const sessionHits = page.getByRole('list', { name: 'Session hits' }).locator('.row');
  await expect(sessionHits.first()).toContainText('billing');
  await sessionHits.first().click();
  await expect(page.locator('h1')).toHaveText('billing');
  await expect(page.locator('.topics li')).toHaveCount(2);

  await page.goto(`${f.base}/#/search?q=nothingmatcheszz`);
  await expect(page.getByText('Nothing found for “nothingmatcheszz”.')).toBeVisible();
});

test('sessions: newest first, the quiet ones folded, a summary', async ({ page }) => {
  await open(page, '#/sessions');
  await expect(page.locator('h1')).toHaveText('Sessions');
  await expect(page.locator('.content-head')).toContainText('6 sessions on this machine');
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page).first()).toContainText('billing');
  await page.getByRole('button', { name: /1 more session where nothing was asked/ }).click();
  await expect(rows(page)).toHaveCount(6);
  await page.getByRole('button', { name: /Open the session in mobile-app/ }).click();
  await expect(page.locator('h1')).toHaveText('mobile-app');
  await expect(page.locator('.card', { hasText: 'What was asked' })).toContainText('OTA update');
  await expect(page.locator('.facts')).toContainText('main');
});

test('health: counts, charts, git and the link analysis', async ({ page }) => {
  await open(page, '#/health');
  await expect(page.locator('.tile').first()).toContainText('14');
  await expect(page.locator('.tile', { hasText: 'Sessions' })).toContainText('6');
  await expect(page.locator('.tile', { hasText: 'Snapshots' })).toContainText('1');
  const bars = page.getByRole('list', { name: 'Entries per category' }).getByRole('button');
  await expect(bars).toHaveText([/projects\s*3/, /people\s*2/, /decisions/, /workflows/, /notes/]);
  await expect(page.getByRole('img', { name: /Entries updated per week/ })).toBeVisible();
  await expect(page.locator('.card', { hasText: 'Git' })).toContainText('repository');
  const analysis = page.locator('.analysis');
  await expect(analysis.getByText('Most linked')).toBeVisible();
  await expect(analysis.locator('.rows').first()).toContainText('agent-knowledge architecture');
  await expect(analysis).toContainText(/One link or none · \d+/);
  // A bar opens its category, by keyboard too.
  await page.getByRole('button', { name: 'workflows: 3 entries' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/browse\?cat=workflows$/);
});

test('health: the link analysis is asked once, and again only when the base moved', async ({
  page,
}) => {
  let asked = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/analysis')) asked++;
  });
  await open(page, '#/health');
  const analysis = page.locator('.analysis');
  await expect(analysis.getByText('Most linked')).toBeVisible();
  await page.waitForTimeout(7_000);
  expect(asked).toBe(1);
  const res = await fetch(`${f.base}/api/knowledge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'notes',
      filename: 'health-moved',
      content: '---\ntitle: Health moved\n---\n\nHi.',
    }),
  });
  expect(res.status).toBe(201);
  await expect(page.locator('.tile').first()).toContainText('15', { timeout: 8_000 });
  await expect(analysis.getByRole('button', { name: 'Open Health moved' })).toBeVisible();
  await expect(analysis.locator('.loading')).toHaveCount(0);
  expect(asked).toBeGreaterThan(1);
  const gone = await fetch(
    `${f.base}/api/knowledge/${encodeURIComponent('notes/health-moved.md')}`,
    {
      method: 'DELETE',
    },
  );
  expect(gone.ok).toBe(true);
});

test('a failed route stays said across polls; the tab is titled by the view', async ({ page }) => {
  await open(page, `#/entry/${encodeURIComponent(ARCHITECTURE)}`);
  await expect(page).toHaveTitle('agent-knowledge architecture · agent-knowledge');
  await page.goto(`${f.base}/#/entry/notes%2Fnope.md`);
  await expect(page.getByText('No entry notes/nope.md.')).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(page.getByText('No entry notes/nope.md.')).toBeVisible();
  await expect(page).toHaveURL(/#\/entry\/notes%2Fnope\.md$/);
  await expect(page.locator('.toast', { hasText: 'deleted elsewhere' })).toHaveCount(0);
  await page.goto(`${f.base}/#/search?q=release`);
  await expect(page).toHaveTitle('Search · agent-knowledge');
});

test('keyboard: / finds, a focused row opens with Enter, focus is visible', async ({ page }) => {
  await open(page);
  await expect(rows(page)).toHaveCount(14);
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('/');
  await expect(page.getByLabel('Find entries by title, path or tag')).toBeFocused();
  await page.keyboard.type('ritual');
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().focus();
  const outline = await rows(page)
    .first()
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(page.locator('h1')).toHaveText('Release ritual');
  await expect(page.locator('h1')).toBeFocused();
});

test('phone width: no sideways scroll, tabs and categories reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page);
  await expect(rows(page)).toHaveCount(14);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  for (const tab of ['Browse', 'Search', 'Sessions', 'Health']) {
    await expect(page.getByRole('link', { name: tab, exact: true })).toBeVisible();
  }
  await page.getByRole('link', { name: 'people (2)' }).click();
  await expect(rows(page)).toHaveCount(2);
  await rows(page).first().click();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('dark mode follows the system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [r, g, b] = bg.match(/\d+/g)!.map(Number);
  expect(r! + g! + b!).toBeLessThan(120);
  await page.emulateMedia({ colorScheme: 'light' });
  const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(
    light
      .match(/\d+/g)!
      .map(Number)
      .reduce((a, n) => a + n, 0),
  ).toBeGreaterThan(700);
});

test('live: writes from other sessions show without a reload', async ({ page }) => {
  await open(page);
  await expect(rows(page)).toHaveCount(14);
  // Through the REST API (agent-tasks' bridge): at once.
  const res = await fetch(`${f.base}/api/knowledge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'notes',
      filename: 'live-rest',
      content: '---\ntitle: Live via REST\n---\n\nHi.',
    }),
  });
  expect(res.status).toBe(201);
  await expect(page.getByRole('button', { name: 'Open Live via REST' })).toBeVisible({
    timeout: 8_000,
  });
  await expect(page.locator('.row-item.fresh')).toHaveCount(1);
  // Straight into the folder (another process's MCP write): within the overview's cache.
  writeEntry(f, 'workflows/live-file.md', 'Live via file', 'Written by another agent.');
  await expect(page.getByRole('button', { name: 'Open Live via file' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(rows(page)).toHaveCount(16);

  // An open entry follows its file.
  await page.getByRole('button', { name: 'Open Live via file' }).click();
  await expect(page.locator('.md')).toContainText('Written by another agent.');
  writeEntry(f, 'workflows/live-file.md', 'Live via file', 'Edited by another agent.');
  await expect(page.locator('.md')).toContainText('Edited by another agent.', { timeout: 8_000 });
  fs.rmSync(path.join(f.memoryDir, 'workflows', 'live-file.md'));
  await expect(page.locator('.toast', { hasText: 'was deleted elsewhere' })).toBeVisible({
    timeout: 8_000,
  });
  await expect(page.locator('h1')).toHaveText('All entries');
});

test('sync now pulls what another machine pushed', async ({ page }) => {
  const other = path.join(f.root, 'other');
  execFileSync('git', ['clone', path.join(f.root, 'remote.git'), other], { stdio: 'pipe' });
  fs.writeFileSync(
    path.join(other, 'notes', 'from-elsewhere.md'),
    '---\ntitle: From another machine\n---\n\nPulled.\n',
  );
  for (const args of [
    ['add', '-A'],
    ['-c', 'user.email=o@example.com', '-c', 'user.name=other', 'commit', '-m', 'elsewhere'],
    ['push', 'origin', 'HEAD:main'],
  ]) {
    execFileSync('git', args, { cwd: other, stdio: 'pipe' });
  }
  await open(page, '#/health');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.locator('.toast', { hasText: 'Synced' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.card', { hasText: 'Git' })).toContainText('Pull:');
  expect(fs.existsSync(path.join(f.memoryDir, 'notes', 'from-elsewhere.md'))).toBe(true);
  await page.getByRole('link', { name: 'Browse', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open From another machine' })).toBeVisible({
    timeout: 20_000,
  });
});

test('delete asks first, Keep it keeps, Delete removes and pushes', async ({ page }) => {
  const rel = 'notes/vite-hmr-gotcha.md';
  await open(page, `#/entry/${encodeURIComponent(rel)}`);
  await page.getByRole('button', { name: 'Delete entry…' }).click();
  const box = page.getByRole('alertdialog');
  await expect(box).toContainText('Delete Vite HMR loses state on circular imports?');
  await expect(box).toContainText('git keeps its history');
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete entry…' })).toBeFocused();
  await page.getByRole('button', { name: 'Delete entry…' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  expect(fs.existsSync(path.join(f.memoryDir, rel))).toBe(true);

  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { toasts: string[] }).toasts = []);
    new MutationObserver((ms) =>
      ms.forEach((m) => m.addedNodes.forEach((n) => seen.push(n.textContent ?? ''))),
    ).observe(document.querySelector('.toasts')!, { childList: true });
  });
  await page.getByRole('button', { name: 'Delete entry…' }).click();
  await page.getByRole('button', { name: `Delete ${rel}` }).click();
  await expect(page.locator('.toast', { hasText: `Deleted ${rel}` })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('h1')).toHaveText('All entries');
  expect(fs.existsSync(path.join(f.memoryDir, rel))).toBe(false);
  // Its own delete is not one from elsewhere, however long the push took.
  await page.waitForTimeout(4_000);
  const toasts = await page.evaluate(() => (window as unknown as { toasts: string[] }).toasts);
  expect(toasts.filter((t) => t.includes('deleted elsewhere'))).toEqual([]);
  const pushed = execFileSync(
    'git',
    ['--git-dir', path.join(f.root, 'remote.git'), 'log', '--name-status', '-1', 'main'],
    { encoding: 'utf8' },
  );
  expect(pushed).toContain(`D\t${rel}`);
});

test('server down: says so, keeps the page, comes back by itself', async ({ page }) => {
  await open(page);
  await expect(rows(page).first()).toBeVisible();
  await stopServer(server);
  await expect(page.locator('.state')).toHaveText('Offline', { timeout: 10_000 });
  await expect(page.getByRole('alert')).toContainText('npx agent-knowledge dashboard');
  await expect(rows(page).first()).toBeVisible();
  // A view opened while it is down waits for it, then loads by itself.
  await page.getByRole('link', { name: 'Sessions', exact: true }).click();
  await expect(page.locator('.loading')).toBeVisible();
  await expect(page.locator('.alert.danger')).toHaveCount(0);
  server = await startServer(f);
  await expect(page.locator('.state')).toHaveText('Live', { timeout: 15_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(rows(page).first()).toContainText('billing');
});
