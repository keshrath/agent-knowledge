// =============================================================================
// agent-knowledge web — the dashboard (http://127.0.0.1:<port>/)
//
// For every host without a Claude Code pane: Codex, Cursor, OpenCode, Aider or
// a plain browser. Reads the REST API of the same origin, polls /api/overview
// every few seconds so writes from other sessions show, and routes by hash
// (#/browse, #/entry/<path>, #/search?q=, #/sessions, #/session/<id>, #/health)
// so Back and links work.
// =============================================================================

import { h, mount, s, type Child } from './dom.js';
import { activityChart, categoryChart } from './charts.js';
import { activityWeeks, ago, catColor, CATEGORIES, plural } from './format.js';
import {
  snapshotSession,
  type Api,
  type Entry,
  type EntryPage,
  type Hits,
  type Link,
  type Nav,
  type Session,
  type SessionHit,
  type Summary,
} from './model.js';
import {
  badge,
  button,
  card,
  catChip,
  empty,
  errorBox,
  marked,
  rowButton,
  spinner,
  tile,
} from './ui.js';
import { entryView } from './views/entry.js';
import { hitsView } from './views/search.js';
import { sessionsView, summaryView } from './views/sessions.js';

const POLL_MS = 3_000;
const PAGE = 50;

interface Overview {
  version: string;
  entries: number;
  snapshots: number;
  categories: Record<string, number>;
  sessions: number;
  vectors: number;
  provider: string | null;
  memory_dir: string;
  has_git: boolean;
  events: Array<{ id: number; kind: string; message: string; ts: number }>;
}

// ── REST ────────────────────────────────────────────────────────────────────

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, method = 'GET', timeoutMs = 15_000): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new HttpError(res.status, body.error ?? `HTTP ${res.status}`);
  return body as T;
}

const enc = encodeURIComponent;

interface RawEntryPage {
  entry: Entry & { content: string };
  content: string;
  session_on_machine?: boolean;
  maturity?: string;
  access_count?: number;
  last_accessed?: string | null;
}
interface RawLink {
  source: string;
  target: string;
  rel_type: string;
  origin: string | null;
  title: string | null;
  missing: boolean;
}

const rest: Api & { list(): Promise<Entry[]> } = {
  list: () => call<Entry[]>('/api/knowledge'),
  async entry(path) {
    const [raw, links] = await Promise.all([
      call<RawEntryPage>(`/api/knowledge/${enc(path)}`),
      call<RawLink[]>(`/api/knowledge/${enc(path)}/links`).catch(() => [] as RawLink[]),
    ]);
    const session = snapshotSession(raw.content);
    return {
      entry: { ...raw.entry, maturity: raw.maturity, access_count: raw.access_count },
      body: raw.entry.content,
      links: links.map(
        (l): Link => ({
          path: l.source === path ? l.target : l.source,
          title: l.title,
          rel: l.rel_type,
          direction: l.source === path ? 'out' : 'in',
          origin: l.origin,
          missing: l.missing,
        }),
      ),
      session:
        session && raw.session_on_machine !== undefined
          ? { id: session, onMachine: raw.session_on_machine }
          : null,
      lastAccessed: raw.last_accessed ?? null,
    };
  },
  async search(q) {
    const [entries, sessions] = await Promise.all([
      call<Array<{ entry: Entry; excerpt: string; score: number }>>(
        `/api/knowledge/search?q=${enc(q)}&max_results=20`,
      ),
      call<
        Array<{
          id: string;
          project: string;
          name?: string;
          role: string;
          timestamp?: string;
          excerpt: string;
        }>
      >(`/api/sessions/search?q=${enc(q)}&max_results=20`).catch(() => []),
    ]);
    return {
      entries: entries.map((r) => ({
        path: r.entry.path,
        title: r.entry.title || r.entry.path,
        category: r.entry.category,
        excerpt: r.excerpt,
        score: r.score,
      })),
      sessions: sessions.map(
        (s): SessionHit => ({
          sessionId: s.id,
          project: s.project,
          name: s.name ?? s.project,
          role: s.role,
          timestamp: s.timestamp ?? null,
          excerpt: s.excerpt,
        }),
      ),
    };
  },
  sessions: (offset, limit) => call(`/api/sessions?offset=${offset}&limit=${limit}`),
  summary: (id, project) =>
    call<Summary>(`/api/sessions/${enc(id)}/summary${project ? `?project=${enc(project)}` : ''}`),
};

// ── State and routing ───────────────────────────────────────────────────────

type Route =
  | { view: 'browse'; cat: string; q: string }
  | { view: 'entry'; path: string }
  | { view: 'search'; q: string }
  | { view: 'sessions' }
  | { view: 'session'; id: string; project: string }
  | { view: 'health' };

function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const p = new URLSearchParams(query);
  const [view, ...rest] = path.split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : '';
  switch (view) {
    case 'entry':
      return arg ? { view: 'entry', path: arg } : { view: 'browse', cat: '', q: '' };
    case 'search':
      return { view: 'search', q: p.get('q') ?? '' };
    case 'sessions':
      return { view: 'sessions' };
    case 'session':
      return arg
        ? { view: 'session', id: arg, project: p.get('project') ?? '' }
        : { view: 'sessions' };
    case 'health':
      return { view: 'health' };
    default:
      return { view: 'browse', cat: p.get('cat') ?? '', q: p.get('q') ?? '' };
  }
}

function hashOf(r: Route): string {
  const qs = (o: Record<string, string>) => {
    const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();
    return s ? `?${s}` : '';
  };
  switch (r.view) {
    case 'browse':
      return `#/browse${qs({ cat: r.cat, q: r.q })}`;
    case 'entry':
      return `#/entry/${enc(r.path)}`;
    case 'search':
      return `#/search${qs({ q: r.q })}`;
    case 'sessions':
      return '#/sessions';
    case 'session':
      return `#/session/${enc(r.id)}${qs({ project: r.project })}`;
    case 'health':
      return '#/health';
  }
}

const state = {
  route: parseRoute(location.hash),
  overview: null as Overview | null,
  /** null: not asked yet; then whether the last poll was answered. */
  isUp: null as boolean | null,
  signature: '',
  list: null as Entry[] | null,
  /** Paths of the last listing: a row not among them is new (marked for a moment). */
  known: null as Set<string> | null,
  fresh: new Set<string>(),
  shown: PAGE,
  page: null as EntryPage | null,
  sessions: null as { sessions: Session[]; total: number } | null,
  searched: null as { q: string; hits: Hits } | null,
  summary: null as { key: string; sm: Summary } | null,
  analysis: null as Analysis | { error: string } | null,
  /** The route whose load failed, and why: drawn until the route loads. */
  failed: null as { key: string; status: number; message: string } | null,
  sync: null as string | null,
  /** The entry this page is deleting: its 404 on the poll is this delete, not one elsewhere. */
  deleting: null as string | null,
};

const go = (r: Route) => {
  location.hash = hashOf(r);
};
const nav: Nav = {
  entry: (path) => go({ view: 'entry', path }),
  session: (id, project) => go({ view: 'session', id, project: project ?? '' }),
  search: (q) => go({ view: 'search', q }),
  back: () => (history.length > 1 ? history.back() : go({ view: 'browse', cat: '', q: '' })),
};

// ── Shell ───────────────────────────────────────────────────────────────────

const TABS: Array<[Route['view'], string]> = [
  ['browse', 'Browse'],
  ['search', 'Search'],
  ['sessions', 'Sessions'],
  ['health', 'Health'],
];
const tabOf = (r: Route): Route['view'] =>
  r.view === 'entry' ? 'browse' : r.view === 'session' ? 'sessions' : r.view;

const els = {
  version: h('span', { class: 'version' }),
  state: h('span', { class: 'state', role: 'status', 'aria-live': 'polite' }),
  tabs: h('nav', { class: 'tabs', 'aria-label': 'Sections' }),
  banner: h('div', { class: 'banner-slot' }),
  view: h('main', { id: 'main', class: 'view', tabindex: '-1' }),
  toasts: h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }),
  find: h('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Find by title, path or tag',
    'aria-label': 'Find entries by title, path or tag',
    autocomplete: 'off',
  }),
  query: h('input', {
    type: 'search',
    class: 'input big',
    placeholder: 'Search entries and past sessions',
    'aria-label': 'Search entries and past sessions',
    autocomplete: 'off',
  }),
};

function logo(): SVGElement {
  return s(
    'svg',
    { viewBox: '0 0 24 24', class: 'logo', 'aria-hidden': 'true' },
    s('circle', { cx: 6, cy: 7, r: 2.6 }),
    s('circle', { cx: 18, cy: 6, r: 2.2 }),
    s('circle', { cx: 12, cy: 17, r: 3 }),
    s('path', { d: 'M6 7L18 6M6 7L12 17M18 6L12 17' }),
  );
}

function shell(): void {
  document.body.append(
    h(
      'a',
      {
        class: 'skip',
        href: '#main',
        on: { click: (e) => (e.preventDefault(), els.view.focus()) },
      },
      'Skip to content',
    ),
    h(
      'header',
      { class: 'topbar' },
      h(
        'div',
        { class: 'brand' },
        logo(),
        h('span', { class: 'name' }, 'agent-knowledge'),
        els.version,
        els.state,
      ),
      els.tabs,
    ),
    els.banner,
    els.view,
    els.toasts,
  );
}

function drawHeader(): void {
  const o = state.overview;
  els.version.textContent = o ? `v${o.version}` : '';
  els.state.className = `state ${state.isUp === null ? 'wait' : state.isUp ? 'up' : 'down'}`;
  els.state.textContent = state.isUp === null ? 'Connecting' : state.isUp ? 'Live' : 'Offline';
  els.state.title = state.isUp
    ? `Polling every ${POLL_MS / 1000} s`
    : 'The server is not answering';
  const current = tabOf(state.route);
  mount(
    els.tabs,
    TABS.map(([view, label]) =>
      h(
        'a',
        {
          href: hashOf(
            view === 'browse'
              ? { view, cat: '', q: '' }
              : view === 'search'
                ? { view, q: '' }
                : ({ view } as Route),
          ),
          class: 'tab',
          'aria-current': view === current ? 'page' : null,
        },
        label,
      ),
    ),
  );
  mount(
    els.banner,
    state.isUp === false
      ? h(
          'div',
          { class: 'banner', role: 'alert' },
          h('strong', null, `The agent-knowledge server is not answering on ${location.host}. `),
          'It runs while any agent-knowledge MCP process runs (an agent session), or start it with ',
          h('code', null, 'npx agent-knowledge dashboard'),
          '. This page reconnects by itself.',
        )
      : null,
  );
}

function toast(text: string, tone = ''): void {
  const t = h('div', { class: ['toast', tone] }, text);
  els.toasts.append(t);
  setTimeout(() => t.remove(), 6_000);
}

// ── Views ───────────────────────────────────────────────────────────────────

function matches(e: Entry, words: string[]): boolean {
  const hay = `${e.title} ${e.path} ${e.tags.join(' ')}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

function newestFirst(a: Entry, b: Entry): number {
  return (
    (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0) || a.title.localeCompare(b.title)
  );
}

function categoryNav(cat: string): HTMLElement {
  const o = state.overview;
  const counts = o?.categories ?? {};
  const cats = [
    ...CATEGORIES.filter((c) => counts[c] !== undefined),
    ...Object.keys(counts).filter((c) => !(CATEGORIES as readonly string[]).includes(c)),
  ];
  const item = (key: string, label: string, n: number | undefined, color?: string) =>
    h(
      'li',
      null,
      h(
        'a',
        {
          href: hashOf({
            view: 'browse',
            cat: key,
            q: state.route.view === 'browse' ? state.route.q : '',
          }),
          class: 'cat-link',
          'aria-label': n === undefined ? label : `${label} (${n})`,
          'aria-current': key === cat ? 'true' : null,
        },
        color
          ? h('span', { class: 'swatch', style: { '--cat': color }, 'aria-hidden': 'true' })
          : null,
        h('span', { class: ['cat-name', key && 'cap'] }, label),
        h('span', { class: 'count' }, n === undefined ? '' : n.toLocaleString('en')),
      ),
    );
  return h(
    'nav',
    { class: 'cats', 'aria-label': 'Categories' },
    h(
      'ul',
      null,
      item('', 'All entries', o?.entries),
      cats.map((c) => item(c, c, counts[c], catColor(c))),
      o?.snapshots ? item('sessions', 'snapshots', o.snapshots, catColor('sessions')) : null,
    ),
  );
}

function entryRow(e: Entry, q: string): HTMLElement {
  const row = rowButton(
    () => nav.entry(e.path),
    marked(e.title || e.path, q),
    [catChip(e.category), h('span', { title: e.updated }, ago(e.updated))],
    e.tags.length
      ? h(
          'span',
          { class: 'row-tags' },
          e.tags
            .slice(0, 4)
            .map((t) => `#${t}`)
            .join('  '),
        )
      : null,
    `Open ${e.title || e.path}`,
  );
  if (state.fresh.has(e.path)) row.classList.add('fresh');
  return row;
}

function browseView(r: Extract<Route, { view: 'browse' }>): Child {
  if (els.find.value !== r.q && document.activeElement !== els.find) els.find.value = r.q;
  const side = h(
    'aside',
    { class: 'side' },
    h('div', { class: 'find' }, els.find),
    categoryNav(r.cat),
  );
  if (!state.list)
    return h('div', { class: 'split' }, side, h('section', { class: 'content' }, spinner()));
  const words = r.q.toLowerCase().split(/\s+/).filter(Boolean);
  const all = state.list
    .filter((e) =>
      r.cat === 'sessions' ? e.snapshot : !e.snapshot && (!r.cat || e.category === r.cat),
    )
    .filter((e) => matches(e, words))
    .sort(newestFirst);
  const label =
    r.cat === 'sessions'
      ? 'Snapshots'
      : r.cat
        ? r.cat[0]!.toUpperCase() + r.cat.slice(1)
        : 'All entries';
  const list = all.slice(0, state.shown);
  return h(
    'div',
    { class: 'split' },
    side,
    h(
      'section',
      { class: 'content', 'aria-labelledby': 'list-title' },
      h(
        'header',
        { class: 'content-head' },
        h('h1', { id: 'list-title' }, words.length ? 'Matches' : label),
        h('span', { class: 'muted' }, `${plural(all.length, 'entry', 'entries')} · newest first`),
      ),
      all.length
        ? card(
            null,
            null,
            h(
              'ul',
              { class: 'rows', 'aria-label': label },
              list.map((e) => entryRow(e, r.q)),
            ),
            all.length > list.length
              ? h(
                  'div',
                  { class: 'row-actions' },
                  button(
                    `Show ${Math.min(PAGE, all.length - list.length)} more`,
                    () => {
                      state.shown += PAGE;
                      draw();
                    },
                    { kind: 'sm' },
                  ),
                  h('span', { class: 'muted small' }, `${list.length} of ${all.length}`),
                )
              : null,
          )
        : words.length
          ? empty(
              `No entry matches “${r.q}”.`,
              h(
                'p',
                { class: 'muted' },
                'Find looks at titles, paths and tags. ',
                h('a', { href: hashOf({ view: 'search', q: r.q }) }, 'Search the contents'),
                ' instead.',
              ),
            )
          : empty(
              'No entries yet.',
              h(
                'p',
                { class: 'muted' },
                'Agents write them with the knowledge tool (action "write"); the knowledge-ingest skill fills it from a codebase.',
              ),
            ),
    ),
  );
}

function searchView(r: Extract<Route, { view: 'search' }>): Child {
  if (els.query.value !== r.q && document.activeElement !== els.query) els.query.value = r.q;
  const form = h(
    'form',
    {
      class: 'search-form',
      role: 'search',
      on: {
        submit: (e) => {
          e.preventDefault();
          go({ view: 'search', q: els.query.value.trim() });
        },
      },
    },
    els.query,
    h('button', { type: 'submit', class: 'btn primary' }, 'Search'),
  );
  let body: Child;
  if (!r.q) {
    body = empty(
      'Search the knowledge base and past sessions.',
      h(
        'p',
        { class: 'muted' },
        'Ranked by BM25 with semantic blending where embeddings are on. Entries first, then the session messages that match.',
      ),
    );
  } else if (state.searched?.q !== r.q) {
    body = spinner('Searching…');
  } else {
    body = hitsView(state.searched.hits, r.q, nav);
  }
  return h(
    'section',
    { class: 'content narrow' },
    h(
      'header',
      { class: 'content-head' },
      h('h1', null, 'Search'),
      h('span', { class: 'muted' }, 'entries and past sessions'),
    ),
    form,
    body,
  );
}

function healthView(): Child {
  const o = state.overview;
  if (!o) return spinner();
  const cats = [
    ...CATEGORIES.filter((c) => o.categories[c] !== undefined),
    ...Object.keys(o.categories).filter((c) => !(CATEGORIES as readonly string[]).includes(c)),
  ];
  const weeks = state.list
    ? activityWeeks(state.list.filter((e) => !e.snapshot).map((e) => e.updated))
    : null;
  const syncOut = h('p', { class: 'small muted', role: 'status' }, state.sync ?? '');
  const syncBtn = button(
    'Sync now',
    async () => {
      syncBtn.disabled = true;
      syncOut.textContent = 'Syncing…';
      try {
        const r = await call<{
          pull: { success: boolean; message: string };
          push: { success: boolean; message: string };
        }>('/api/knowledge/sync', 'POST', 60_000);
        state.sync = `Pull: ${r.pull.message} · Push: ${r.push.message}`;
        toast(
          r.pull.success && r.push.success ? 'Synced' : 'Sync failed',
          r.pull.success && r.push.success ? 'success' : 'danger',
        );
      } catch (err) {
        state.sync = `Sync failed: ${(err as Error).message}`;
        toast('Sync failed', 'danger');
      }
      syncOut.textContent = state.sync;
      syncBtn.disabled = false;
    },
    { kind: 'primary' },
  );
  return h(
    'section',
    { class: 'content wide', 'aria-labelledby': 'health-title' },
    h(
      'header',
      { class: 'content-head' },
      h('h1', { id: 'health-title' }, 'Health'),
      h('span', { class: 'muted mono small' }, o.memory_dir),
    ),
    h(
      'div',
      { class: 'tiles' },
      tile(
        'Entries',
        o.entries.toLocaleString('en'),
        plural(cats.length, 'category', 'categories'),
      ),
      tile('Snapshots', o.snapshots.toLocaleString('en'), 'session records'),
      tile('Sessions', o.sessions.toLocaleString('en'), 'on this machine'),
      tile(
        'Embeddings',
        o.vectors.toLocaleString('en'),
        o.provider ? `${o.provider} · hybrid search` : 'BM25 only',
      ),
    ),
    h(
      'div',
      { class: 'grid-2 wide-cols' },
      card(
        'Entries per category',
        null,
        categoryChart(o.categories, cats, (c) => go({ view: 'browse', cat: c, q: '' })),
      ),
      card(
        'Activity',
        h('span', { class: 'muted small' }, 'entries updated per week'),
        weeks ? activityChart(weeks) : spinner(),
      ),
      card(
        'Git',
        badge(o.has_git ? 'repository' : 'no git', o.has_git ? 'success' : 'warning'),
        h(
          'p',
          { class: 'small' },
          o.has_git
            ? 'Every write is committed, pulled and pushed. Sync now pulls and pushes by hand.'
            : 'The knowledge folder is not a git repository: nothing is synced between machines.',
        ),
        o.has_git ? h('div', { class: 'actions' }, syncBtn) : null,
        syncOut,
      ),
      card(
        'Recent events',
        h('span', { class: 'muted small' }, 'newest first'),
        o.events.length
          ? h(
              'ul',
              { class: 'plain events' },
              [...o.events]
                .reverse()
                .map((e) =>
                  h(
                    'li',
                    null,
                    badge(e.kind),
                    h('span', { class: 'event-msg' }, e.message),
                    h('span', { class: 'muted small' }, ago(new Date(e.ts).toISOString())),
                  ),
                ),
            )
          : h(
              'p',
              { class: 'muted small' },
              'Nothing yet: writes, syncs and session snapshots show here.',
            ),
      ),
    ),
    card(
      'Links',
      h('span', { class: 'muted small' }, 'most linked, and the entries with one link or none'),
      h('div', { class: 'analysis' }, analysisView()),
    ),
  );
}

interface Analysis {
  hubs: Array<{ path: string; title: string; category: string; degree: number }>;
  sparse: Array<{ path: string; title: string; category: string; degree: number }>;
  sparse_total: number;
  offset: number;
}

async function loadAnalysis(offset = 0): Promise<void> {
  try {
    const a = await call<Analysis>(`/api/analysis?offset=${offset}&limit=30`, 'GET', 60_000);
    const before = state.analysis && 'hubs' in state.analysis ? state.analysis.sparse : [];
    state.analysis = { ...a, sparse: offset ? [...before, ...a.sparse] : a.sparse };
  } catch (err) {
    state.analysis = { error: (err as Error).message };
  }
}

function analysisView(): Child {
  const a = state.analysis;
  if (!a) return spinner('Analyzing…');
  if ('error' in a) return errorBox(`Analysis failed: ${a.error}`);
  const row = (n: Analysis['hubs'][number]) =>
    rowButton(
      () => nav.entry(n.path),
      n.title || n.path,
      [catChip(n.category), h('span', null, plural(n.degree, 'link'))],
      null,
      `Open ${n.title || n.path}`,
    );
  return h(
    'div',
    { class: 'grid-2 flat' },
    h(
      'div',
      null,
      h('h3', null, 'Most linked'),
      a.hubs.length
        ? h('ul', { class: 'rows' }, a.hubs.map(row))
        : h('p', { class: 'muted small' }, 'No entry has two links or more.'),
    ),
    h(
      'div',
      null,
      h('h3', null, `One link or none · ${a.sparse_total}`),
      a.sparse.length
        ? h('ul', { class: 'rows' }, a.sparse.map(row))
        : h('p', { class: 'muted small' }, 'Every entry is linked.'),
      a.sparse.length < a.sparse_total
        ? button(
            'More',
            async () => {
              await loadAnalysis(a.sparse.length);
              if (state.route.view === 'health') draw();
            },
            { kind: 'sm', label: 'More entries with one link or none' },
          )
        : null,
    ),
  );
}

// ── Drawing and loading ─────────────────────────────────────────────────────

let drawn = '';

function routeView(r: Route): Child {
  switch (r.view) {
    case 'browse':
      return browseView(r);
    case 'entry':
      return state.page?.entry.path === r.path
        ? h(
            'section',
            { class: 'content wide' },
            entryView(state.page, {
              nav,
              hasGit: state.overview?.has_git,
              remove: async () => {
                state.deleting = r.path;
                try {
                  await call(`/api/knowledge/${enc(r.path)}`, 'DELETE', 60_000);
                } catch (err) {
                  state.deleting = null;
                  throw err;
                }
                toast(`Deleted ${r.path}`, 'success');
                state.list = state.list?.filter((e) => e.path !== r.path) ?? null;
                go({ view: 'browse', cat: '', q: '' });
              },
            }),
          )
        : h('section', { class: 'content' }, spinner());
    case 'search':
      return searchView(r);
    case 'sessions':
      return h(
        'section',
        { class: 'content narrow' },
        h(
          'header',
          { class: 'content-head' },
          h('h1', null, 'Sessions'),
          h(
            'span',
            { class: 'muted' },
            state.sessions
              ? `${plural(state.sessions.total, 'session')} on this machine · newest first`
              : '',
          ),
        ),
        state.sessions
          ? sessionsView(
              state.sessions.sessions,
              state.sessions.total,
              nav,
              () => void loadSessions(state.sessions!.sessions.length + PAGE),
            )
          : spinner(),
      );
    case 'session':
      return h(
        'section',
        { class: 'content narrow' },
        state.summary?.key === hashOf(r) ? summaryView(state.summary.sm, nav) : spinner(),
      );
    case 'health':
      return healthView();
  }
}

function failedView(r: Route, status: number, message: string): Child {
  return h(
    'section',
    { class: 'content narrow' },
    status === 404
      ? empty(
          r.view === 'entry' ? `No entry ${r.path}.` : 'Not found.',
          h('p', null, h('a', { href: '#/browse' }, 'Back to Browse')),
        )
      : errorBox(`Could not load: ${message}`),
  );
}

/**
 * Draws the current route from state (a failed load included); the focused control is found
 * again by its label, and the tab is titled by the view's heading.
 */
function draw(): void {
  drawHeader();
  const r = state.route;
  const focused = document.activeElement;
  const label = focused && els.view.contains(focused) ? focused.getAttribute('aria-label') : null;
  const failed = state.failed?.key === hashOf(r) ? state.failed : null;
  mount(els.view, failed ? failedView(r, failed.status, failed.message) : routeView(r));
  document.title = [els.view.querySelector('h1')?.textContent, 'agent-knowledge']
    .filter(Boolean)
    .join(' · ');
  if (label) {
    const again = [...els.view.querySelectorAll<HTMLElement>('[aria-label]')].find(
      (el) => el.getAttribute('aria-label') === label,
    );
    again?.focus();
  }
}

async function loadList(): Promise<void> {
  const list = await rest.list();
  const before = state.known;
  state.known = new Set(list.map((e) => e.path));
  state.fresh = before
    ? new Set(list.filter((e) => !before.has(e.path)).map((e) => e.path))
    : new Set();
  state.list = list;
}

async function loadSessions(limit = PAGE): Promise<void> {
  state.sessions = await rest.sessions(0, limit);
  if (state.route.view === 'sessions') draw();
}

/** Loads what the route shows, then draws it; a failure is kept in state and drawn. */
async function enter(): Promise<void> {
  const r = state.route;
  const key = hashOf(r);
  const isNew = key !== drawn;
  drawn = key;
  if (isNew) {
    state.shown = PAGE;
    state.deleting = null;
  }
  state.failed = null;
  draw();
  try {
    if (r.view === 'browse' || r.view === 'health') {
      await Promise.all([
        state.list ? null : loadList(),
        r.view === 'health' && !state.analysis ? loadAnalysis() : null,
      ]);
    } else if (r.view === 'entry') {
      state.page = await rest.entry(r.path);
    } else if (r.view === 'search' && r.q && state.searched?.q !== r.q) {
      state.searched = { q: r.q, hits: await rest.search(r.q) };
    } else if (r.view === 'sessions' && !state.sessions) {
      await loadSessions();
    } else if (r.view === 'session' && state.summary?.key !== key) {
      state.summary = { key, sm: await rest.summary(r.id, r.project || undefined) };
    }
  } catch (err) {
    if (drawn !== key) return;
    if (err instanceof TypeError) {
      // No answer: the page keeps what it has, says Offline, and loads again when it is back.
      state.isUp = false;
    } else {
      const status = err instanceof HttpError ? err.status : 0;
      state.failed = { key, status, message: (err as Error).message };
    }
  }
  if (drawn !== key) return;
  draw();
  if (isNew && r.view === 'entry') els.view.querySelector<HTMLElement>('h1')?.focus();
}

// ── Live ────────────────────────────────────────────────────────────────────

const signatureOf = (o: Overview) =>
  JSON.stringify([
    o.entries,
    o.snapshots,
    o.categories,
    o.sessions,
    o.has_git,
    o.events.at(-1)?.id ?? 0,
  ]);

async function poll(): Promise<void> {
  let o: Overview;
  try {
    o = await call<Overview>('/api/overview', 'GET', 4_000);
  } catch {
    if (state.isUp !== false) {
      state.isUp = false;
      drawHeader();
    }
    return;
  }
  const wasDown = state.isUp === false;
  const seen = state.overview?.events.at(-1)?.id ?? null;
  state.isUp = true;
  state.overview = o;
  if (seen !== null)
    for (const e of o.events.filter((e) => e.id > seen)) toast(`${e.kind}: ${e.message}`);
  const sig = signatureOf(o);
  const moved = sig !== state.signature;
  const first = state.signature === '';
  state.signature = sig;
  const r = state.route;
  if (moved && !first) {
    state.list = null;
    state.sessions = null;
    state.analysis = null;
    if (r.view === 'browse' || r.view === 'health') await loadList().catch(() => undefined);
    if (r.view === 'health') await loadAnalysis();
    if (r.view === 'sessions') await loadSessions().catch(() => undefined);
  }
  if (r.view === 'entry' && state.page?.entry.path === r.path) {
    // An open entry follows its file: an edit shows, a delete elsewhere goes back to Browse.
    try {
      const page = await rest.entry(r.path);
      if (JSON.stringify(page) !== JSON.stringify(state.page)) {
        state.page = page;
        draw();
      }
    } catch (err) {
      if (
        err instanceof HttpError &&
        err.status === 404 &&
        state.route === r &&
        state.deleting !== r.path
      ) {
        toast(`${r.path} was deleted elsewhere`, 'warning');
        go({ view: 'browse', cat: '', q: '' });
      }
    }
    return;
  }
  if (moved || wasDown || first) {
    if (wasDown) void enter();
    else draw();
  } else drawHeader();
}

// ── Start ───────────────────────────────────────────────────────────────────

let findTimer: ReturnType<typeof setTimeout> | undefined;
els.find.addEventListener('input', () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(() => {
    const r = state.route;
    if (r.view !== 'browse') return;
    state.route = { ...r, q: els.find.value };
    history.replaceState(null, '', hashOf(state.route));
    drawn = hashOf(state.route);
    state.shown = PAGE;
    draw();
  }, 150);
});

document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
    e.preventDefault();
    const field =
      state.route.view === 'search' ? els.query : state.route.view === 'browse' ? els.find : null;
    if (field) field.focus();
    else go({ view: 'search', q: '' });
  }
});

window.addEventListener('hashchange', () => {
  state.route = parseRoute(location.hash);
  void enter();
});

shell();
if (!location.hash) history.replaceState(null, '', '#/browse');
void poll().then(() => enter());
setInterval(() => void poll(), POLL_MS);
