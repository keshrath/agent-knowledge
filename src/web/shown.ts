// =============================================================================
// agent-knowledge web — which view a tool result is (the MCP Apps widget)
//
// The tools answer JSON text; hosts need not say which tool a result came
// from, so the view is picked from its shape (tests/web/widget.test.ts pins
// this against real results of every tool and action).
// =============================================================================

import type { Entry, EntryPage, Hits, Session, SessionHit, Summary } from './model.js';
import { snapshotSession } from './model.js';

export type Json = Record<string, unknown>;

/** What a tool result is, from its shape (hosts need not say which tool it came from). */
export type Shown =
  | { view: 'list'; entries: Entry[] }
  | { view: 'entry'; page: EntryPage }
  | { view: 'search'; hits: Hits }
  | { view: 'sessions'; sessions: Session[]; total: number }
  | { view: 'summary'; summary: Summary }
  | { view: 'saved'; path: string; git: string; links: string[] }
  | { view: 'deleted'; deleted: boolean }
  | { view: 'synced'; pull: string; push: string }
  | { view: 'text'; text: string };

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function entryPage(r: Json): EntryPage {
  const entry = r.entry as Entry & { content?: string };
  const related = Array.isArray(r.related) ? (r.related as Json[]) : [];
  const session = snapshotSession(str(r.content));
  return {
    entry: { ...entry, maturity: str((r.score as Json | undefined)?.maturity) || undefined },
    body: entry.content ?? '',
    links: related.map((l) => ({
      path: str(l.path),
      title: null,
      rel: str(l.rel_type),
      direction: l.direction === 'in' || l.direction === 'out' ? l.direction : null,
      origin: null,
      missing: false,
    })),
    // The tool does not say whether the transcript is here: the summary call says it.
    session: session ? { id: session, onMachine: true } : null,
    lastAccessed: null,
  };
}

function sessionHits(list: unknown): SessionHit[] {
  return (Array.isArray(list) ? (list as Json[]) : []).map((s) => ({
    sessionId: str(s.id),
    project: str(s.project),
    name: str(s.name) || str(s.project),
    role: str(s.role),
    timestamp: str(s.timestamp) || null,
    excerpt: str(s.excerpt),
  }));
}

/** The view for a tool's JSON result. */
export function shownOf(result: unknown, text = ''): Shown {
  if (Array.isArray(result)) {
    return {
      view: 'list',
      entries: result.filter((e) => isObj(e) && typeof e.path === 'string') as unknown as Entry[],
    };
  }
  if (!isObj(result)) return { view: 'text', text };
  const r = result;
  if (isObj(r.entry) && typeof r.content === 'string') return { view: 'entry', page: entryPage(r) };
  if (typeof r.mode === 'string' && Array.isArray(r.knowledge) && Array.isArray(r.sessions)) {
    return {
      view: 'search',
      hits: {
        entries: (r.knowledge as Json[]).map((k) => ({
          path: str(k.path),
          title: str(k.title) || str(k.path),
          category: str(k.category),
          excerpt: str(k.excerpt),
          score: Number(k.score) || 0,
        })),
        sessions: sessionHits(r.sessions),
      },
    };
  }
  if (Array.isArray(r.sessions) && typeof r.total === 'number') {
    return { view: 'sessions', sessions: r.sessions as Session[], total: r.total };
  }
  if (isObj(r.meta) && Array.isArray(r.topics))
    return { view: 'summary', summary: r as unknown as Summary };
  if (typeof r.path === 'string' && isObj(r.git)) {
    const links = Array.isArray(r.autoLinked)
      ? (r.autoLinked as Json[]).map((l) => str(l.target))
      : [];
    return { view: 'saved', path: r.path, git: str(r.git.message), links };
  }
  if (typeof r.deleted === 'boolean') return { view: 'deleted', deleted: r.deleted };
  if (isObj(r.pull) && isObj(r.push))
    return { view: 'synced', pull: str(r.pull.message), push: str(r.push.message) };
  return { view: 'text', text };
}

function textOf(res: { content?: Array<{ type: string; text?: string }> }): string {
  return (res.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n');
}

export function parseResult(res: {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}): Shown {
  const text = textOf(res);
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON: shown as text
  }
  if (
    res.isError ||
    (isObj(json) && typeof json.error === 'string' && Object.keys(json).length === 1)
  ) {
    throw new Error(
      isObj(json) && typeof json.error === 'string' ? json.error : text || 'The tool failed',
    );
  }
  return shownOf(json, text);
}
