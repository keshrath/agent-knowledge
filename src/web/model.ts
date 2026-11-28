// =============================================================================
// agent-knowledge web — what the views draw, and where they get it
//
// The dashboard reads it from the REST API, the MCP Apps widget from the MCP
// tools; each normalises to these shapes, so the views are the same.
// =============================================================================

export interface Entry {
  path: string;
  title: string;
  tags: string[];
  updated: string;
  category: string;
  snapshot?: boolean;
  evergreen?: boolean;
  author?: string | null;
  confidence?: string;
  maturity?: string;
  access_count?: number;
}

export interface Link {
  /** The entry at the other end. */
  path: string;
  title: string | null;
  rel: string;
  /** `out`: this entry links to it; `in`: it links here; null when the host does not say. */
  direction: 'out' | 'in' | null;
  origin: string | null;
  /** The entry at the other end is gone (an edge can outlive its entry). */
  missing: boolean;
}

export interface EntryPage {
  entry: Entry;
  /** The Markdown body, frontmatter dropped. */
  body: string;
  links: Link[];
  /** A session snapshot's session, and whether its transcript is on this machine. */
  session: { id: string; onMachine: boolean } | null;
  lastAccessed: string | null;
}

export interface EntryHit {
  path: string;
  title: string;
  category: string;
  excerpt: string;
  score: number;
}

export interface SessionHit {
  sessionId: string;
  project: string;
  name: string;
  role: string;
  timestamp: string | null;
  excerpt: string;
}

export interface Hits {
  entries: EntryHit[];
  sessions: SessionHit[];
}

export interface Session {
  sessionId: string;
  project: string;
  name: string;
  startTime: string;
  endTime: string;
  branch: string;
  messageCount: number;
  userMessageCount: number;
  preview: string;
}

export interface Summary {
  name: string;
  meta: Omit<Session, 'sessionId' | 'project' | 'name'> & { cwd?: string };
  topicCount: number;
  topics: Array<{ timestamp: string | null; content: string }>;
  toolsUsed: string[];
  filesModified: string[];
  gitCommits: string[];
  errorPatterns: string[];
  urlsAccessed: string[];
  packagesChanged: string[];
}

/** What the views ask for; the dashboard and the widget each implement it. */
export interface Api {
  entry(path: string): Promise<EntryPage>;
  search(query: string): Promise<Hits>;
  sessions(offset: number, limit: number): Promise<{ sessions: Session[]; total: number }>;
  summary(sessionId: string, project?: string): Promise<Summary>;
}

/** Where a click goes; each host maps it to its own navigation. */
export interface Nav {
  entry(path: string): void;
  session(sessionId: string, project?: string): void;
  search(query: string): void;
  back?(): void;
}

/** The session id a snapshot's frontmatter names (`session: <id>`), or null. */
export function snapshotSession(content: string): string | null {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  const m = fm && /^session:\s*["']?([\w-]+)["']?\s*$/m.exec(fm[1]!);
  return m ? m[1]! : null;
}
