// =============================================================================
// The MCP Apps widget: its build (one self-contained page, no HTML strings in
// the sources), the tool and resource metadata hosts read, and the view each
// real tool result is drawn with (src/web/shown.ts). A scratch knowledge base;
// the server runs in this process over an in-memory transport.
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { RESOURCE_MIME_TYPE, RESOURCE_URI_META_KEY } from '@modelcontextprotocol/ext-apps/server';
import { createServer } from '../../src/server.js';
import { getKnowledgeGraph } from '../../src/knowledge/graph.js';
import { WIDGET_MIME, WIDGET_URI } from '../../src/widget.js';
import { parseResult, shownOf, type Shown } from '../../src/web/shown.js';
// @ts-expect-error -- plain ESM build script without type declarations
import { buildWeb, buildWidget } from '../../src/web/build.mjs';

const ENV_KEYS = [
  'AGENT_KNOWLEDGE_MEMORY_DIR',
  'AGENT_KNOWLEDGE_DATA_DIR',
  'AGENT_KNOWLEDGE_EMBEDDING_PROVIDER',
  'AGENT_KNOWLEDGE_GIT_URL',
] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

let root: string;
let client: Client;

type Result = { content?: Array<{ type: string; text?: string }>; isError?: boolean };
const call = async (name: string, args: Record<string, unknown>) =>
  (await client.callTool({ name, arguments: args })) as Result;
const shown = async (name: string, args: Record<string, unknown>): Promise<Shown> =>
  parseResult(await call(name, args));

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-widget-'));
  const memoryDir = path.join(root, 'knowledge');
  const dataDir = path.join(root, 'data');
  process.env.AGENT_KNOWLEDGE_MEMORY_DIR = memoryDir;
  process.env.AGENT_KNOWLEDGE_DATA_DIR = dataDir;
  process.env.AGENT_KNOWLEDGE_EMBEDDING_PROVIDER = 'openai';
  delete process.env.AGENT_KNOWLEDGE_GIT_URL;
  for (const [rel, title] of [
    ['notes/widget-alpha.md', 'Widget Alpha'],
    ['decisions/widget-beta.md', 'Widget Beta'],
  ]) {
    fs.mkdirSync(path.dirname(path.join(memoryDir, rel)), { recursive: true });
    fs.writeFileSync(
      path.join(memoryDir, rel),
      `---\ntitle: ${title}\ntags: [widget]\n---\n\nThe heron deploy recipe.\n`,
    );
  }
  getKnowledgeGraph().link('notes/widget-alpha.md', 'decisions/widget-beta.md', 'depends_on');
  const proj = path.join(dataDir, 'projects', 'demo');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(
    path.join(proj, 'sess-widget-1.jsonl'),
    ['user', 'assistant']
      .map((role, i) =>
        JSON.stringify({
          type: role,
          sessionId: 'sess-widget-1',
          cwd: '/work/demo',
          timestamp: `2026-11-01T10:00:0${i}.000Z`,
          message: { role, content: role === 'user' ? 'how do we deploy the heron?' : 'Run it.' },
        }),
      )
      .join('\n') + '\n',
  );

  await buildWeb();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(a);
  client = new Client({ name: 'widget-test', version: '1' });
  await client.connect(b);
}, 60_000);

afterAll(async () => {
  await client?.close();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    /* the scoring DB stays open in this process on Windows */
  }
});

describe('widget build', () => {
  it('is one self-contained page', async () => {
    const html: string = await buildWidget();
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import/i);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html.length).toBeLessThan(400 * 1024);
  }, 30_000);

  it('no web source builds DOM from HTML strings', () => {
    const dir = path.join(import.meta.dirname, '..', '..', 'src', 'web');
    const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' });
    for (const f of files.filter((f) => f.endsWith('.ts'))) {
      expect(fs.readFileSync(path.join(dir, f), 'utf8'), f).not.toMatch(
        /innerHTML|outerHTML|insertAdjacentHTML|document\.write|new Function|eval\(/,
      );
    }
  });
});

describe('tool and resource metadata', () => {
  it('points knowledge, knowledge_search and knowledge_session at the widget', async () => {
    const { tools } = await client.listTools();
    const meta = Object.fromEntries(tools.map((t) => [t.name, t._meta]));
    for (const t of ['knowledge', 'knowledge_search', 'knowledge_session']) {
      expect(meta[t], t).toEqual({
        ui: { resourceUri: WIDGET_URI },
        [RESOURCE_URI_META_KEY]: WIDGET_URI,
      });
    }
    for (const t of ['knowledge_graph', 'knowledge_analyze', 'knowledge_admin']) {
      expect(meta[t], t).toBeUndefined();
    }
  });

  it('serves the built widget as an MCP Apps resource', async () => {
    expect(WIDGET_MIME).toBe(RESOURCE_MIME_TYPE);
    const { resources } = await client.listResources();
    expect(resources).toMatchObject([{ uri: WIDGET_URI, mimeType: WIDGET_MIME }]);
    const read = await client.readResource({ uri: WIDGET_URI });
    const content = read.contents[0] as { mimeType: string; text: string };
    expect(content.mimeType).toBe(WIDGET_MIME);
    expect(content.text).toContain('<body class="widget">');
    await expect(client.readResource({ uri: 'ui://agent-knowledge/nope' })).rejects.toThrow();
  });
});

describe('the view of every tool result', () => {
  it('knowledge list: the entries', async () => {
    const s = await shown('knowledge', { action: 'list' });
    expect(s.view).toBe('list');
    expect(s.view === 'list' && s.entries.map((e) => e.path).sort()).toEqual([
      'decisions/widget-beta.md',
      'notes/widget-alpha.md',
    ]);
  });

  it('knowledge read: the entry, its body and its links with their direction', async () => {
    const s = await shown('knowledge', { action: 'read', path: 'notes/widget-alpha.md' });
    expect(s.view).toBe('entry');
    if (s.view !== 'entry') return;
    expect(s.page.entry.title).toBe('Widget Alpha');
    expect(s.page.body).toContain('heron deploy recipe');
    expect(s.page.links).toEqual([
      expect.objectContaining({
        path: 'decisions/widget-beta.md',
        rel: 'depends_on',
        direction: 'out',
      }),
    ]);
    const back = await shown('knowledge', { action: 'read', path: 'decisions/widget-beta.md' });
    expect(back.view === 'entry' && back.page.links[0]!.direction).toBe('in');
  });

  it('knowledge_search: entry hits and session hits', async () => {
    const s = await shown('knowledge_search', { query: 'heron deploy' });
    expect(s.view).toBe('search');
    if (s.view !== 'search') return;
    expect(s.hits.entries.map((e) => e.path)).toContain('notes/widget-alpha.md');
    expect(s.hits.sessions[0]).toMatchObject({ sessionId: 'sess-widget-1' });
  });

  it('knowledge_session list and summary', async () => {
    const list = await shown('knowledge_session', { action: 'list' });
    expect(list.view === 'sessions' && list.sessions.map((x) => x.sessionId)).toEqual([
      'sess-widget-1',
    ]);
    const sum = await shown('knowledge_session', {
      action: 'summary',
      session_id: 'sess-widget-1',
    });
    expect(sum.view === 'summary' && sum.summary.topics[0]!.content).toContain('heron');
    expect(
      (await shown('knowledge_session', { action: 'get', session_id: 'sess-widget-1' })).view,
    ).toBe('text');
  });

  it('knowledge write, delete and sync: a short receipt', async () => {
    const w = await shown('knowledge', {
      action: 'write',
      category: 'notes',
      filename: 'widget-gamma',
      content: '---\ntitle: Widget Gamma\n---\n\nNew.',
    });
    expect(w).toMatchObject({ view: 'saved', path: 'notes/widget-gamma.md' });
    expect(await shown('knowledge', { action: 'delete', path: 'notes/widget-gamma.md' })).toEqual({
      view: 'deleted',
      deleted: true,
    });
    expect((await shown('knowledge', { action: 'sync' })).view).toBe('synced');
    expect((await shown('knowledge', { action: 'wakeup' })).view).toBe('text');
  });

  it('an error result is thrown with its message, not drawn', async () => {
    await expect(shown('knowledge', { action: 'read', path: 'notes/none.md' })).rejects.toThrow(
      /File not found/,
    );
  });

  it('anything else is shown as its text', () => {
    expect(shownOf(null, 'plain words')).toEqual({ view: 'text', text: 'plain words' });
    expect(shownOf({ odd: 1 }, '{"odd":1}')).toEqual({ view: 'text', text: '{"odd":1}' });
  });
});
