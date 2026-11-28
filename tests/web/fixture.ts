// =============================================================================
// A scratch knowledge base for the dashboard's e2e tests and screenshots: a
// scratch HOME, knowledge folder (a git clone of a scratch bare remote), data
// folder with graph links and a few session transcripts. Nothing reads or
// writes the real ~/agent-knowledge, and the server runs on a scratch port.
// =============================================================================

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KnowledgeGraph, type RelationshipType } from '../../dist/knowledge/graph.js';

const DAY = 86_400_000;
const day = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10);

interface Seed {
  path: string;
  title: string;
  tags: string[];
  daysAgo: number;
  body: string;
  extra?: string[];
}

export const ARCHITECTURE = 'projects/agent-knowledge.md';
export const EDGE_CASES = 'notes/markdown-edge-cases.md';

const SEEDS: Seed[] = [
  {
    path: ARCHITECTURE,
    title: 'agent-knowledge architecture',
    tags: ['architecture', 'mcp', 'typescript'],
    daysAgo: 0,
    body: `# agent-knowledge architecture

Cross-session memory for coding agents: a **git-synced** knowledge base of Markdown entries, a
links graph and search over past sessions. See [the loopback decision](../decisions/rest-loopback-only.md)
and the [release ritual](../workflows/release-ritual.md).

## Layers

- \`server.ts\` serves the six MCP tools
- \`rest-server.ts\` serves the REST API and this dashboard on 127.0.0.1
  - one process holds the port; the others take over when it exits
- \`knowledge/\` stores entries, the graph and the scores

## Search

| Leg      | Engine                | Weight |
| -------- | --------------------- | ------ |
| Lexical  | BM25 over entries     | 0.7    |
| Semantic | Local embeddings      | 0.3    |

\`\`\`ts
const hits = searchKnowledge(dir, 'release ritual', { mmr: true });
\`\`\`

> Entries are plain files: an agent or a person can edit them in any editor.
`,
  },
  {
    path: 'projects/billing-service.md',
    title: 'Billing service',
    tags: ['payments', 'postgres'],
    daysAgo: 3,
    body: 'Invoices are generated nightly at 02:00 UTC. The retry queue drains every 5 minutes.\n',
  },
  {
    path: 'projects/mobile-app.md',
    title: 'Mobile app',
    tags: ['react-native', 'release'],
    daysAgo: 12,
    body: 'Expo managed workflow. OTA updates go out from the `production` channel only.\n',
  },
  {
    path: 'people/alex-rivera.md',
    title: 'Alex Rivera',
    tags: ['team', 'payments'],
    daysAgo: 20,
    body: 'Owns the billing service. Prefers small PRs with a test per fix.\n',
  },
  {
    path: 'people/sam-chen.md',
    title: 'Sam Chen',
    tags: ['team', 'mobile'],
    daysAgo: 41,
    body: 'Mobile lead. Reviews every release candidate on a real device.\n',
  },
  {
    path: 'decisions/rest-loopback-only.md',
    title: 'REST API is loopback only',
    tags: ['security', 'rest'],
    daysAgo: 1,
    body: 'The REST server binds 127.0.0.1, checks the Host header against DNS rebinding and refuses foreign origins.\n',
  },
  {
    path: 'decisions/sqlite-over-postgres.md',
    title: 'SQLite over Postgres for local state',
    tags: ['storage'],
    daysAgo: 26,
    body: 'One file per machine, no daemon to run. WAL mode for concurrent readers.\n',
  },
  {
    path: 'decisions/bm25-hybrid-search.md',
    title: 'BM25 with semantic blending',
    tags: ['search'],
    daysAgo: 9,
    body: 'Lexical first, embeddings blended at alpha 0.3 when a provider is configured.\n',
  },
  {
    path: 'workflows/release-ritual.md',
    title: 'Release ritual',
    tags: ['release', 'ci'],
    daysAgo: 2,
    body: '1. Run the checks\n2. Bump the version in every manifest\n3. Tag and push to both remotes\n',
  },
  {
    path: 'workflows/code-review.md',
    title: 'Code review checklist',
    tags: ['review'],
    daysAgo: 16,
    body: '- [x] Tests cover the fix\n- [ ] Docs updated\n- [ ] No secrets in the diff\n',
  },
  {
    path: 'workflows/incident-response.md',
    title: 'Incident response',
    tags: ['ops', 'on-call'],
    daysAgo: 33,
    body: 'Page the on-call, open a channel, write the timeline as you go.\n',
  },
  {
    path: 'notes/postgres-tuning.md',
    title: 'Postgres tuning notes',
    tags: ['postgres', 'performance'],
    daysAgo: 6,
    body: '`work_mem` per sort, not per query. Check `pg_stat_statements` before adding indexes.\n',
  },
  {
    path: 'notes/vite-hmr-gotcha.md',
    title: 'Vite HMR loses state on circular imports',
    tags: ['vite', 'frontend'],
    daysAgo: 55,
    body: 'A circular import turns a hot update into a full reload. `vite --debug hmr` names the cycle.\n',
  },
  {
    path: EDGE_CASES,
    title: 'Markdown edge cases',
    tags: ['testing'],
    daysAgo: 70,
    body: `Raw HTML stays text: <script>window.xssProbe = 1</script> and <img src=x onerror="window.xssProbe = 2">.

[a script link](javascript:window.xssProbe=3) · [data link](data:text/html,<b>x</b>) · [vb](VBScript:x)
<https://example.com/safe> and [an entry](../decisions/sqlite-over-postgres.md).
`,
  },
  {
    path: 'sessions/web-demo/2026-11-20-sess-web-1.md',
    title: 'Polish the dashboard header',
    tags: [],
    daysAgo: 7,
    extra: ['type: session-snapshot', 'session: sess-web-1'],
    body: '# Polish the dashboard header\n\n## Asked\n\n- polish the dashboard header\n',
  },
];

/** [from, to, relation]: links of the graph; one to an entry that is gone. */
const LINKS: Array<[string, string, RelationshipType]> = [
  [ARCHITECTURE, 'decisions/rest-loopback-only.md', 'depends_on'],
  [ARCHITECTURE, 'decisions/bm25-hybrid-search.md', 'builds_on'],
  [ARCHITECTURE, 'decisions/sqlite-over-postgres.md', 'depends_on'],
  ['workflows/release-ritual.md', ARCHITECTURE, 'part_of'],
  ['notes/postgres-tuning.md', ARCHITECTURE, 'related_to'],
  ['people/alex-rivera.md', 'projects/billing-service.md', 'related_to'],
  ['projects/billing-service.md', 'decisions/sqlite-over-postgres.md', 'alternative_to'],
  ['workflows/incident-response.md', 'notes/postgres-tuning.md', 'related_to'],
  ['workflows/code-review.md', 'workflows/release-ritual.md', 'part_of'],
  [ARCHITECTURE, 'notes/old-design.md', 'supersedes'],
];

function entryText(s: Seed): string {
  return [
    '---',
    `title: ${s.title}`,
    ...(s.tags.length ? [`tags: [${s.tags.join(', ')}]`] : []),
    `updated: ${day(s.daysAgo)}`,
    ...(s.extra ?? []),
    '---',
    '',
    s.body,
  ].join('\n');
}

function session(dir: string, id: string, cwd: string, startDaysAgo: number, turns: string[][]) {
  const lines = turns.map(([role, text], i) =>
    JSON.stringify({
      type: role,
      sessionId: id,
      cwd,
      gitBranch: 'main',
      timestamp: new Date(Date.now() - startDaysAgo * DAY + i * 60_000).toISOString(),
      message: { role, content: text },
    }),
  );
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), lines.join('\n') + '\n');
}

export interface Fixture {
  root: string;
  memoryDir: string;
  dataDir: string;
  port: number;
  env: NodeJS.ProcessEnv;
  base: string;
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });

export function makeFixture(port: number): Fixture {
  const tmp = path.join(os.homedir(), '.claude', 'tmp', 'ak-web');
  fs.mkdirSync(tmp, { recursive: true });
  const root = fs.mkdtempSync(path.join(tmp, 'kb-'));
  const memoryDir = path.join(root, 'knowledge');
  const dataDir = path.join(root, 'data');
  const remote = path.join(root, 'remote.git');

  git(root, 'init', '--bare', '-b', 'main', remote);
  git(root, 'clone', remote, memoryDir);
  git(memoryDir, 'config', 'user.email', 'web-e2e@example.com');
  git(memoryDir, 'config', 'user.name', 'web e2e');
  for (const s of SEEDS) {
    const file = path.join(memoryDir, s.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, entryText(s));
  }
  git(memoryDir, 'add', '-A');
  git(memoryDir, 'commit', '-m', 'seed');
  git(memoryDir, 'push', '-u', 'origin', 'HEAD:main');

  const graph = new KnowledgeGraph(path.join(dataDir, 'knowledge-scores.db'));
  for (const [from, to, rel] of LINKS) graph.link(from, to, rel, 0.8, null, null, 'manual');
  graph.close();

  const proj = path.join(dataDir, 'projects', 'web-demo');
  fs.mkdirSync(proj, { recursive: true });
  session(proj, 'sess-web-1', '/work/web-demo', 7, [
    ['user', 'polish the dashboard header'],
    ['assistant', 'The header now shows the version and the server state.'],
    ['user', 'make the tabs keyboard accessible'],
    ['assistant', 'Tabs are links with aria-current now.'],
  ]);
  session(proj, 'sess-web-2', '/work/billing', 2, [
    ['user', 'why does the nightly invoice job retry twice?'],
    ['assistant', 'The retry queue drains every 5 minutes; the second run picks up the timeouts.'],
    ['user', 'cut the release candidate for billing'],
    ['assistant', 'Release candidate 2.4.0-rc.1 is tagged; the release ritual checks passed.'],
  ]);
  session(proj, 'sess-web-4', '/work/mobile-app', 4, [
    ['user', 'the OTA update did not reach the staging channel'],
    ['assistant', 'Updates go out from the production channel only; staging builds pin their own.'],
  ]);
  session(proj, 'sess-web-5', '/work/billing', 9, [
    ['user', 'tune the slow invoice export query'],
    [
      'assistant',
      'Added an index on invoices(customer_id, issued_at); the export runs in 1.2 s now.',
    ],
  ]);
  session(proj, 'sess-web-6', '/work/agent-knowledge', 15, [
    ['user', 'write down why the REST API is loopback only'],
    ['assistant', 'Saved decisions/rest-loopback-only.md and linked it to the architecture entry.'],
  ]);
  session(proj, 'sess-web-3', '/work/web-demo', 1, [['assistant', 'Resumed.']]);

  const home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    XDG_CONFIG_HOME: path.join(home, '.config'),
    AGENT_KNOWLEDGE_MEMORY_DIR: memoryDir,
    AGENT_KNOWLEDGE_DATA_DIR: dataDir,
    AGENT_KNOWLEDGE_PORT: String(port),
    // No provider key: no model download, BM25 alone.
    AGENT_KNOWLEDGE_EMBEDDING_PROVIDER: 'openai',
    OPENAI_API_KEY: '',
    AGENT_KNOWLEDGE_OPENAI_API_KEY: '',
    AGENT_KNOWLEDGE_GIT_URL: '',
    AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS: '',
  };
  return { root, memoryDir, dataDir, port, env, base: `http://127.0.0.1:${port}` };
}

/** Writes an entry file the way another session's agent would: straight into the folder. */
export function writeEntry(f: Fixture, rel: string, title: string, body: string): void {
  const file = path.join(f.memoryDir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, entryText({ path: rel, title, tags: ['live'], daysAgo: 0, body }));
}

/** The MCP server (dist/index.js) on the fixture: it serves REST and the dashboard. */
export async function startServer(f: Fixture): Promise<ChildProcess> {
  const child = spawn(process.execPath, [path.resolve('dist/index.js')], {
    env: f.env,
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  child.stderr!.resume();
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${f.base}/health`)).ok) return child;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`the server did not answer on ${f.base}`);
}

export async function stopServer(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((r) => child.once('exit', r));
  child.kill();
  await gone;
}
