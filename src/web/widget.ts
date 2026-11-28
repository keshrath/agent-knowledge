// =============================================================================
// agent-knowledge web — the MCP Apps widget (ui://agent-knowledge/app.html)
//
// Claude Desktop, claude.ai, VS Code and other MCP Apps hosts draw the results
// of knowledge, knowledge_search and knowledge_session inline with it: the
// same views as the dashboard, fed from the tools through the host. A click
// calls the tool again (an entry: knowledge read; a session: its summary) and
// the widget draws that, with Back to where it came from.
// =============================================================================

import {
  App,
  PostMessageTransport,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { h, mount, type Child } from './dom.js';
import { ago, plural } from './format.js';
import type { Api, Entry, Nav } from './model.js';
import { parseResult, type Json, type Shown } from './shown.js';
import { badge, card, catChip, empty, errorBox, rowButton, spinner } from './ui.js';
import { entryView } from './views/entry.js';
import { hitsView } from './views/search.js';
import { sessionsView, summaryView } from './views/sessions.js';

// ── Start ───────────────────────────────────────────────────────────────────

const root = document.getElementById('root')!;
const app = new App({ name: 'agent-knowledge', version: '1' }, {}, { autoResize: true });
/** What was shown before the current view: Back returns to it. */
const trail: Shown[] = [];
let current: Shown | null = null;
/** The query of the search the host ran: its words are marked in the hits. */
let asked = '';

async function tool(name: string, args: Json): Promise<Shown> {
  return parseResult(await app.callServerTool({ name, arguments: args }));
}

const api: Pick<Api, 'entry' | 'summary'> = {
  async entry(path) {
    const s = await tool('knowledge', { action: 'read', path });
    if (s.view !== 'entry') throw new Error(`No entry ${path}`);
    return s.page;
  },
  async summary(id, project) {
    const s = await tool('knowledge_session', {
      action: 'summary',
      session_id: id,
      ...(project ? { project } : {}),
    });
    if (s.view !== 'summary') throw new Error(`No session ${id}`);
    return s.summary;
  },
};

async function open(load: () => Promise<Shown>): Promise<void> {
  const from = current;
  mount(root, spinner());
  try {
    const next = await load();
    if (from) trail.push(from);
    show(next);
  } catch (err) {
    mount(
      root,
      errorBox((err as Error).message),
      from
        ? h(
            'button',
            { type: 'button', class: 'btn sm', on: { click: () => show(from) } },
            '‹ Back',
          )
        : null,
    );
  }
}

const nav: Nav = {
  entry: (path) => void open(async () => ({ view: 'entry', page: await api.entry(path) })),
  session: (id, project) =>
    void open(async () => ({ view: 'summary', summary: await api.summary(id, project) })),
  search: (query) => {
    asked = query;
    void open(() => tool('knowledge_search', { query }));
  },
  back: () => {
    const prev = trail.pop();
    if (prev) show(prev);
  },
};

function external(href: string, label: Child[]): Node {
  return h(
    'a',
    {
      href,
      rel: 'noopener noreferrer',
      on: {
        click: (e) => {
          e.preventDefault();
          void app.openLink({ url: href }).catch(() => undefined);
        },
      },
    },
    label,
  );
}

function listView(entries: Entry[]): Child {
  if (entries.length === 0) return empty('No entries.');
  const sorted = [...entries].sort(
    (a, b) => (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0),
  );
  return card(
    'Entries',
    h(
      'span',
      { class: 'muted small' },
      `${plural(entries.length, 'entry', 'entries')} · newest first`,
    ),
    h(
      'ul',
      { class: 'rows' },
      sorted
        .slice(0, 100)
        .map((e) =>
          rowButton(
            () => nav.entry(e.path),
            e.title || e.path,
            [catChip(e.category), h('span', null, ago(e.updated))],
            null,
            `Open ${e.title || e.path}`,
          ),
        ),
    ),
  );
}

function draw(s: Shown): Child {
  const withBack = trail.length > 0 ? nav : { ...nav, back: undefined };
  switch (s.view) {
    case 'list':
      return listView(s.entries);
    case 'entry':
      return entryView(s.page, { nav: withBack, external });
    case 'search':
      return hitsView(s.hits, asked, withBack);
    case 'sessions':
      return sessionsView(s.sessions, s.total, withBack);
    case 'summary':
      return summaryView(s.summary, withBack);
    case 'saved':
      return card(
        'Saved',
        badge(s.git ? 'git' : 'local', s.git ? 'success' : ''),
        h('p', null, rowButtonLink(s.path)),
        s.git ? h('p', { class: 'small muted' }, s.git) : null,
        s.links.length
          ? h(
              'p',
              { class: 'small' },
              'Linked to ',
              s.links.map((l, i) => [i ? ', ' : '', rowButtonLink(l)]),
            )
          : null,
      );
    case 'deleted':
      return card(
        s.deleted ? 'Deleted' : 'Nothing deleted',
        null,
        h(
          'p',
          { class: 'small muted' },
          s.deleted ? 'The entry and its links are gone.' : 'There was no such entry.',
        ),
      );
    case 'synced':
      return card(
        'Synced',
        null,
        h('p', { class: 'small' }, `Pull: ${s.pull}`),
        h('p', { class: 'small' }, `Push: ${s.push}`),
      );
    case 'text':
      return h('pre', { class: 'code' }, h('code', null, s.text));
  }
}

function rowButtonLink(path: string): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'linkish', on: { click: () => nav.entry(path) } },
    path,
  );
}

function show(s: Shown): void {
  current = s;
  try {
    mount(root, draw(s));
  } catch (err) {
    mount(root, errorBox(`Render error: ${(err as Error).message}`));
  }
}

function theme(hc: ReturnType<App['getHostContext']>): void {
  if (!hc) return;
  if (hc.theme) applyDocumentTheme(hc.theme);
  if (hc.styles?.variables) applyHostStyleVariables(hc.styles.variables);
  if (hc.styles?.css?.fonts) applyHostFonts(hc.styles.css.fonts);
}

app.addEventListener('hostcontextchanged', theme);
app.addEventListener('toolinput', (p) => {
  const args = p.arguments as Json | undefined;
  asked = typeof args?.query === 'string' ? args.query : '';
  if (current) return;
  const q = args?.query ?? args?.path;
  mount(root, spinner(typeof q === 'string' ? `Working on “${q}”…` : 'Working…'));
});
app.addEventListener('toolresult', (res) => {
  trail.length = 0;
  try {
    show(parseResult(res as Parameters<typeof parseResult>[0]));
  } catch (err) {
    mount(root, errorBox((err as Error).message));
  }
});
app.addEventListener('toolcancelled', () => mount(root, empty('Cancelled.')));

mount(root, spinner('Waiting for the result…'));
void app
  .connect(new PostMessageTransport(window.parent, window.parent))
  .then(() => theme(app.getHostContext()));
