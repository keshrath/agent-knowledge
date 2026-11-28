# agent-knowledge User Manual

## Table of Contents

1. [Overview](#1-overview)
2. [Installation](#2-installation)
3. [Configuration](#3-configuration)
4. [The /knowledge Pane](#4-the-knowledge-pane)
5. [MCP Tools Reference](#5-mcp-tools-reference)
6. [REST API Reference](#6-rest-api-reference)
7. [Knowledge Base Management](#7-knowledge-base-management)
8. [Session Search](#8-session-search)
9. [Troubleshooting](#9-troubleshooting)
10. [FAQ](#10-faq)

---

## 1. Overview

### What agent-knowledge Does

agent-knowledge is an MCP (Model Context Protocol) server that provides cross-session memory and recall for AI coding agents. It combines a git-synced knowledge base with session search, knowledge graphs, and hybrid semantic+TF-IDF search:

- **Knowledge base** -- Markdown files with YAML frontmatter stored in a git repository. Categories: `projects`, `people`, `decisions`, `workflows`, `notes`.
- **Git sync** -- automatic pull before reads, push after writes. Knowledge persists across machines.
- **Hybrid search** -- combines semantic vector similarity (via embeddings) with TF-IDF scoring for accurate retrieval.
- **Session search** -- search across past AI coding sessions from Claude Code, Cursor, and OpenCode.
- **Scoped recall** -- targeted search within domains: `errors`, `plans`, `configs`, `tools`, `files`, `decisions`.
- **Knowledge graph** -- typed edges between entries (11 relationship types including code structure) with directed BFS traversal.
- **Confidence scoring** -- entries gain maturity (`candidate` > `established` > `proven`) based on access frequency.
- **Auto-linking** -- new entries are automatically linked to similar existing entries via cosine similarity.
- **Duplicate detection** -- warns when writing entries that are similar to existing ones.
- **Session distillation** -- past sessions are auto-distilled into knowledge entries on server startup.
- **Confidence tagging** -- entries are marked `extracted` (user-written) or `inferred` (auto-distilled). Inferred entries are down-weighted in search ranking so explicit user knowledge is preferred.
- **Knowledge analysis** -- find most-connected concepts (god nodes), cross-category bridges, and isolated entries (gaps).
- **Knowledge brief** -- compact ~200 token summary of the knowledge base state for session-start orientation.
- **Pre-extracted session insights** -- distillation extracts git commits, error patterns, URLs, and package changes from session transcripts via regex (no LLM cost).
- **`/knowledge` pane** -- the knowledge base beside the conversation in Claude Code (agent-knowledge plugin).

### Architecture

agent-knowledge has two entry points:

| Entry Point      | File                  | Purpose                                                                                              |
| ---------------- | --------------------- | ---------------------------------------------------------------------------------------------------- |
| MCP stdio server | `dist/index.js`       | Communicates with the AI agent via JSON-RPC over stdin/stdout.                                       |
| REST server      | `dist/rest-server.js` | Started by the MCP process that holds the port (127.0.0.1:3423); the others take over when it exits. |
| Claude Code mod  | `plugin/hooks/`       | The `/knowledge` pane, reading the REST API.                                                         |

Internally:

```
knowledge/     Store (Markdown CRUD), search (TF-IDF), git sync, distillation, graph, scoring, consolidation, reflection
sessions/      Parser (multi-format), indexer, search, scopes, summary, adapters (Claude Code, Cursor, OpenCode)
search/        TF-IDF engine, fuzzy matching, excerpt generation
embeddings/    Provider registry (Claude/Voyage, OpenAI, Gemini, local fallback)
vectorstore/   SQLite-backed vector storage with cosine similarity, document chunking
```

No framework dependencies. Pure Node.js + TypeScript.

---

## 2. Installation

### Prerequisites

- **Node.js 20.11.0 or later**
- **npm** (comes with Node.js)
- **Git** (for knowledge base sync)

### From npm

```bash
npm install -g agent-knowledge
```

### From Source

```bash
git clone https://github.com/keshrath/agent-knowledge.git
cd agent-knowledge
npm install
npm run build
```

### npx (No Installation)

```bash
npx agent-knowledge
```

---

## 3. Configuration

### Environment Variables

| Variable                              | Default             | Description                                     |
| ------------------------------------- | ------------------- | ----------------------------------------------- |
| `AGENT_KNOWLEDGE_PORT`                | `3423`              | Local REST API port                             |
| `AGENT_KNOWLEDGE_DATA_DIR`            | (platform config)   | Override primary host data root (auto-detected) |
| `AGENT_KNOWLEDGE_GIT_URL`             | (none)              | Git remote URL for knowledge base sync          |
| `AGENT_KNOWLEDGE_MEMORY_DIR`          | `~/agent-knowledge` | Local knowledge base directory                  |
| `AGENT_KNOWLEDGE_AUTO_DISTILL`        | `true`              | Enable/disable session auto-distillation        |
| `AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS` | (none)              | Comma-separated additional session directories  |

### Claude Code Setup

Add to `~/.claude.json`:

```json
{
  "mcpServers": {
    "agent-knowledge": {
      "command": "npx",
      "args": ["agent-knowledge"]
    }
  }
}
```

The first MCP process also serves the local REST API on `127.0.0.1:3423`; in Claude Code, `/knowledge` (agent-knowledge plugin) shows the knowledge base in a pane.

### Permissions (settings.json)

```json
{
  "permissions": {
    "allow": ["mcp__agent-knowledge__*"]
  }
}
```

### Persisted Configuration

Configuration can also be set via the `knowledge_admin` tool with `action: "config"`. Persisted config is stored at a tool-agnostic location and environment variables override persisted settings.

```
knowledge_admin with action "config", git_url "https://github.com/user/memory.git"
knowledge_admin with action "config", memory_dir "/custom/path/knowledge"
knowledge_admin with action "config", auto_distill false
```

### The session lifecycle

With the Claude Code plugin installed, each session works with the knowledge base on its own; there is nothing to configure:

| When                             | What happens                                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------- |
| The conversation's first message | The model knows what the knowledge base holds, who you are (or asks you once), and the ingest state |
| Your first real prompt           | The entries that match it ride beside it; one line in the transcript names them                     |
| A compaction                     | The session is snapshotted into `sessions/<project>/`; the summary keeps what is still to be saved  |
| The session ending or `/clear`   | The session's last snapshot; open `/knowledge` panes toast it                                       |

Every part fails open: with the server down the session goes on as without the plugin. Each has a switch (`AGENT_KNOWLEDGE_AUTOWAKE`, `AGENT_KNOWLEDGE_FIRSTPROMPT_INJECT`, `AGENT_KNOWLEDGE_PRECOMPACT_NUDGE`, budgets) — see [`docs/HOOKS.md`](HOOKS.md). Hosts without the plugin (Cursor, Windsurf) keep the MCP tools; OpenCode has its own plugin.

### Persistent Memory — agent-knowledge, not host auto-memory

If your host has a per-session memory system (Claude Code writes `~/.claude/projects/*/memory/` files; Cursor has its own analogue), route durable facts to **agent-knowledge** instead:

- User preferences / feedback rules → `knowledge(action: write, category: "workflows", ..., evergreen: true)`
- User profile facts → `knowledge(action: write, category: "people", ...)`
- Project context → `knowledge(action: write, category: "projects", ...)`

Host auto-memory is machine-local and invisible to other sessions and other machines. agent-knowledge is git-synced, searchable via `knowledge_search`, shows up in wakeup, and survives machine swaps. For Claude Code specifically, add a rule to your global `~/.claude/CLAUDE.md` so Claude honors the redirect automatically:

```markdown
## Persistent memory: always agent-knowledge, never auto-memory

Every durable fact goes to agent-knowledge via `knowledge(action: write)`. Never write
to `~/.claude/projects/*/memory/` — auto-memory is machine-local and invisible to other
sessions.
```

---

## 4. The /knowledge Pane

In Claude Code (2.1.289+), the agent-knowledge plugin adds `/knowledge`: the knowledge base in a pane beside the conversation. Install it with:

```bash
claude plugin marketplace add keshrath/agent-knowledge
claude plugin install agent-knowledge@agent-knowledge
```

The pane reads the local REST API (section 6). When the server also serves its web dashboard (it names it as `dashboard_url` in `GET /api/overview`), the pane links to it: **Open in browser ↗** in the pane's head (`↗ browser` on a narrow terminal), and its address under Health.

Every picture below is from a recorded session in the real Claude Code CLI against a scratch knowledge base (`npm run manual:record`).

![The /knowledge pane: open it, open an entry, follow a link](images/manual/hero.gif)

### Opening it

| Type                 | Opens                                                                       |
| -------------------- | --------------------------------------------------------------------------- |
| `/knowledge`         | Browse, every entry newest first                                            |
| `/knowledge <words>` | Search, with the hits for the words (entries and past sessions)             |
| `/knowledge <path>`  | that entry's page; `.md` may be left off (`/knowledge decisions/rest-only`) |

The command's reply goes to the model too, so it says something only when something is wrong: nothing found for the words, no such entry, nothing answers at the port, or the pane could not be shown (then with the counts). Plain `/knowledge` shows every entry, clearing a Find or category left from before. The pane opens beside the conversation in the fullscreen layout, above the prompt otherwise; an open pane is opened afresh.

![Opening the pane](images/manual/open.gif)

### Keys

| Key                 | Does                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `1` `2` `3` `4`     | Browse, Search, Sessions, Health                                    |
| `r`                 | Refresh                                                             |
| `Tab` / `shift+Tab` | move the focus ring                                                 |
| `Enter`             | press what holds the ring (open a row, follow a link, fold, delete) |
| `↑` `↓`             | scroll the pane                                                     |
| `Esc`               | give the keyboard back to the prompt                                |
| `ctrl+x tab`        | take it again; the ring is where you left it                        |

The pane's head names it (**Knowledge**) with the counts at the right (`8 entries · 2 sessions`, or `● offline`). Under the tabs one line names each key and what it does: `Tab move · Enter open · ↑↓ scroll · Esc back to the prompt`, or `ctrl+x tab use the keyboard here` while the prompt has the keys. In a text field (Find, Search) the digits and `r` type into the field; the tab bar drops their numbers and the line says `Enter go · Tab leave the field · Esc prompt`. With the mouse (fullscreen layout), a click presses a tab, a row or a button.

The same line shows what an action is doing (`searching "zebrafish"…`) and how it went (`✓ synced with the remote`, `✗ sync failed: …`), and clears itself after a few seconds.

### Browse

![Browse](images/manual/browse.png)

Every entry, newest first. A row is a dot in its category's colour (the same colours as the category bar and Health's bars), the title and how long ago it was updated at the right; under it the category, `evergreen` for entries kept from decay, its maturity once it is past `candidate` (`established`, `proven`) and its first tags. Files at the top of the knowledge folder are under `other`; the session snapshots are their own category, `snapshots`, last in the bar and not in `all`. An entry another session writes or deletes shows on the next poll, without a key; the ring stays on the row it held, and while the pane has the keyboard the rows keep their order (a new one comes at the end). An empty knowledge base offers the next step: **Ingest &lt;project&gt; ›** puts `/knowledge-ingest <folder>` in the prompt for you to run.

![Browse, the whole screen](images/manual/browse-full.png)

The category bar narrows the list; the counts are the knowledge base's.

![A category](images/manual/category.gif)

**Find** narrows by title, path or tag (every word you type); a tag that matches comes first in the row, in the accent colour, and the list is headed **Matches** (`Matches in notes` with a category picked). When nothing matches, the ring is on **Clear the filter**.

![Find](images/manual/find.png)

![Finding by a tag](images/manual/find.gif)

A long list comes 25 rows at a time: `▸ 25 more` adds the next page and puts the ring on its first row, shown whole.

### An entry

![An entry](images/manual/entry.png)

Its title with its category's dot; under it the path, then the category, maturity, how often agents read it (reads from the pane do not count), when it was updated and who wrote it, then its tags (`#release #pane`). **Links** are its graph edges both ways: `→` it points at another entry, `←` another points at it, with the relation (`depends on`, `related to`, …) and where the link came from when it was not made by hand (`auto-link`). `Enter` on a link opens that entry; `‹` goes back the way you came, with the ring on the link you followed. Dates read as the rows read them up to a week (`2d ago`), then as the date.

![Following a link and back](images/manual/entry.gif)

The body comes under a rule, drawn as Markdown (headings, lists, emphasis), without its frontmatter (those are the facts above) and without a first heading that only repeats the title. Code is drawn apart, a dim `│` before each line: a long command that wraps continues indented, with no bar, so it never reads as a second one. Links in the text are listed with the links (`→ mentions`); a table too wide for the pane reads a row a line, each value with its header (`Owner: alice`). A long body folds after 30 lines: `▸ Show all n lines`. The page follows its file: an edit from another session shows on the next poll, said (`! notes/x.md changed elsewhere`), and an entry deleted elsewhere takes you back to the list (`! notes/x.md was deleted elsewhere`).

![Folding a long body](images/manual/fold.gif)

**Delete** is at the end of the page and asks first, with **Keep it** first and the ring on it, and **Delete notes/x.md** beside it. The question says what happens: without a git remote the file goes from this machine for good, with one the deletion is pushed too (its git history keeps it), and how many entries that link to it lose that link. A remote that refuses is said as a warning (`! deleted notes/x.md, not pushed: …`).

![Delete asks first](images/manual/confirm-delete.png)

![Deleting](images/manual/delete.gif)

### Search

![Search](images/manual/search.png)

Search finds words, and close spellings, in every entry and in past sessions (Claude Code, Cursor, OpenCode). Best matches first: **Entries**, each with its category's dot and a line of the text around the match, then **In past sessions** with the project, when, whether you asked it or the agent answered, and the line. An excerpt is the entry's text without its headings and code blocks, paragraphs, list items and table rows joined with `·`. The ring lands on the best hit; `Enter` opens it. `2` again (or `Enter` on the tab) puts the ring in the field with the last search's words, to edit. With no hit the page says so: a search typed in the field keeps the ring there to try again, and one run as `/knowledge <words>` leaves the ring on a button, so the next command you type runs as a command.

![Searching and opening a hit](images/manual/search.gif)

### Sessions

The recent sessions on this machine, newest first: the project's folder name (this session marked `(this session)`) with how long it ran at the right; under it when it started, the git branch and the first thing asked (a slash command is not a question). Sessions where nothing was asked, a `/clear` alone say, are folded behind `▸ n more where nothing was asked`. `▸ 25 more` goes on past the newest 100, loading older sessions from the server. A session opens on its summary: how many prompts, its id and how to resume it (`claude --resume <id>`), what was asked, files changed, commits, errors (in red) and the tools used. A session snapshot's page opens its session when its transcript is on this machine, and back leads to the snapshot.

![A session's summary](images/manual/session.png)

![Sessions](images/manual/sessions.gif)

### Health

![Health](images/manual/health.png)

The entries per category as bars and the entries updated in each of the last 12 weeks as a line (in the desktop app, as charts), then how many entries, session snapshots and sessions there are, whether search uses meaning too (`words and meaning: n vectors`) or words only, where the knowledge folder is and whether a git remote syncs it, whether this project's code is ingested (**Ingest &lt;project&gt; ›** when it was never, or files changed since) and, when the server serves one, the web dashboard's address. **Sync now** (shown with a remote) pulls and pushes; the ring never lands on it by itself. **Recent activity** lists what was reported, such as a session saved or a sync that failed. **Analyze links** lists the most linked entries (two links or more) and, apart from them, the ones with one link or none, fewest first, 30 at a time (`▸ 30 more`): those are the entries nothing much leads to. The folder is shown whole, wrapped when long.

![Analyzing the links](images/manual/health.gif)

### Status line, toasts and what the model sees

The status line under the prompt reads `agent-knowledge: 8 entries · 2 sessions`, from the moment a session starts; `offline` when nothing answers, `old server x on the port` when an agent-knowledge from before the pane does. While the pane is shown it says the last outcome for its 10 seconds (it may be scrolled out of view). Outcomes are marked: ✓ done, ✗ failed or refused, ! changed elsewhere, – nothing happened.

A live event (a session saved at its end) is toasted once, beside the conversation (`Session saved: demo · 2026-11-13 · fix the sync`; three at most, then `+n more`), and listed under Health. A project never ingested (`demo is not ingested yet: /knowledge-ingest adds its code to the knowledge base`), or files changed since its ingest (`demo: 4 files changed since the last ingest`), is toasted once with the conversation's first message.

![A toast](images/manual/toast.png)

The model is told, once per conversation, what the knowledge base holds (`agent-knowledge holds 8 entries · 2 sessions (projects 2, …)`), to search it before saying something is unknown, and that you browse it in `/knowledge`.

### Layouts

Docked in the fullscreen layout the pane takes the right side of the window; on a narrow window it is about 40 columns wide and its tab bar wraps between two tabs. Without the fullscreen layout it opens above the prompt.

![Docked narrow](images/manual/narrow.png)

![Above the prompt](images/manual/inline.png)

From 80 columns a row is one line: the title, its facts and its age at the right.

In the terminal an emoji is drawn in its plain form: `⚠` for `⚠️`, a thumb without its skin tone, a family as its people side by side, a keycap as its digit and a flag as its two letters (`DE`). Terminals disagree on how wide those sequences are (VS Code's terminal draws `⚠️` one column wide, Claude Code lays it out as two), and a line one column off pushes the pane's border askew; the plain forms are as wide everywhere. The desktop app draws them as they are.

### In the desktop app

In the Claude desktop app the pane is drawn natively: a head with the server's state, git sync, **Open in browser ↗** (when the server serves its dashboard), **Refresh** and **Sync now**, tiles for entries, sessions, snapshots and vectors; a side column with the tabs and the categories, each with its dot and count; the view beside it, its rows on one line. An entry's page shows its links as a graph of its neighbours above the list, and its body whole; Health draws charts of the entries per category and of those updated per week, their text and lines in the app's light or dark mode. A narrow dock (under 72 columns) stacks the side column above the view. Minimized to a widget, the pane is a glance: the counts, the categories as one bar, git and the latest activity, and a **Search** button.

### When the server is away

One agent-knowledge MCP process serves the REST API on `127.0.0.1:3423`; when its session ends another one takes the port over within a few seconds. While nothing answers, the pane says so and **Refresh** tries again (`✗ still nothing answers at http://127.0.0.1:3423 (12:04:31)`); the tabs stay, so `1`–`4` never land in the prompt, and it comes back by itself on the next poll.

![The server away](images/manual/server-down.png)

![The server away and back](images/manual/server-down.gif)

### Troubleshooting

| You see                                         | Do                                                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `The agent-knowledge server is not reachable`   | Check in `/mcp` that agent-knowledge is connected; `AGENT_KNOWLEDGE_PORT` must be the same for the pane and the server. |
| `An older agent-knowledge (1.x) holds the port` | End the sessions (or the process) still running 1.x; a current one takes the port over. Then **Refresh**.               |
| `words only: no embeddings yet`                 | Search still works; for meaning too, configure an embedding provider (section 3).                                       |
| `no remote: entries stay on this machine`       | Set `AGENT_KNOWLEDGE_GIT_URL` or make the knowledge folder a git clone.                                                 |
| `pane not shown: …` after `/knowledge`          | The window is too narrow for a docked pane; widen it or leave the fullscreen layout.                                    |

The pictures are recorded with `npm run manual:record` (needs `npm run build` and a logged-in `claude`; it makes no model calls). `npm run manual:record -- health` writes only the pictures whose name contains `health`.

---

## 5. MCP Tools Reference

agent-knowledge exposes 6 MCP tools, each with multiple actions.

### knowledge

Knowledge base CRUD, git sync, and session-start hydration.

**Actions:** `list`, `read`, `write`, `delete`, `sync`, `wakeup`

**Parameters:**

| Name              | Type   | Required | Description                                                                                                                   |
| ----------------- | ------ | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `action`          | string | Yes      | One of: `list`, `read`, `write`, `delete`, `sync`, `wakeup`                                                                   |
| `category`        | string | No       | [list/wakeup] Filter by category; [write] Target directory. One of: `projects`, `people`, `decisions`, `workflows`, `notes`   |
| `tag`             | string | No       | [list] Filter by tag                                                                                                          |
| `path`            | string | No       | [read/delete] Relative path, e.g. `projects/my-project.md`                                                                    |
| `filename`        | string | No       | [write] Filename with or without .md extension                                                                                |
| `content`         | string | No       | [write] Full Markdown content (max 1MB)                                                                                       |
| `token_budget`    | number | No       | [wakeup] Max tokens for the rendered blob (chars/4 estimate, default 800, range 50–8000)                                      |
| `sections`        | string | No       | [wakeup, v1.8.1] Comma-separated section list in priority order. See below for valid names.                                   |
| `section_budgets` | object | No       | [wakeup, v1.8.1] Per-section token budgets, e.g. `{"identity": 200, "top_weighted": 400}`. Unspecified sections share evenly. |

**Action: list**

Browse knowledge entries, optionally filtered by category or tag.

```
knowledge with action "list"
knowledge with action "list", category "projects"
knowledge with action "list", tag "architecture"
```

**Action: read**

Read an entry's content. Records an access for scoring. Returns content, score data, and related entries from the knowledge graph.

```
knowledge with action "read", path "projects/my-project.md"
```

**Action: write**

Create or update an entry. Auto-syncs to git (pull before write, push after). Auto-links to similar entries via vector search. Warns about potential duplicates.

```
knowledge with action "write", category "decisions", filename "use-jwt.md", content "---\ntags: [auth, security]\n---\n# Decision: Use JWT\n\nWe chose JWT over session cookies because..."
```

**Response includes:**

- `path`: Where the file was written.
- `git`: Push result.
- `autoLinked`: Similar entries that were auto-linked (cosine > 0.7).
- `similarEntries`: Potential duplicates found.

**Action: delete**

Remove an entry and sync to git.

```
knowledge with action "delete", path "notes/old-note.md"
```

**Action: sync**

Manual git pull + push.

```
knowledge with action "sync"
```

**Action: wakeup**

Return a token-budgeted, section-priority context bundle. Call once at session start so the agent has its world loaded before issuing any real search.

**Section-priority packing (v1.8.1):** the bundle is assembled from an ordered list of sections. Each section gets a per-section token budget; the packer fills them top-to-bottom, redistributes any unused budget to later sections, and stops once the global `token_budget` is hit.

Default section order (drag-to-reorder in a later UI pass):

1. `identity` — L0 identity from `~/agent-knowledge/identity.md` (always first).
2. `active_tasks` — placeholder pointing at agent-tasks (no in-repo task data today).
3. `recent_decisions` — newest entries in `decisions/`, up to K.
4. `known_gotchas` — entries tagged `gotcha` across any category.
5. `last_session_summary` — condensed meta of the most recent indexed session.
6. `top_weighted` — the legacy L1 logic: `recency × log(size+1)`.
7. `semantic_fallback` — pure top-weighted catch-all if earlier sections under-filled the budget.

Empty sections emit a short placeholder rather than disappearing silently, so downstream UIs keep a stable shape.

```
knowledge with action "wakeup"
knowledge with action "wakeup", token_budget 1200
knowledge with action "wakeup", category "projects"
knowledge with action "wakeup", sections "identity,recent_decisions,top_weighted"
knowledge with action "wakeup", token_budget 2000, section_budgets { "identity": 200, "recent_decisions": 400, "top_weighted": 800 }
```

**Backwards compat:** calling with only `token_budget` (+ optional `category`) and no `sections` / `section_budgets` routes to the v1.8.0 `identity + top_weighted` behaviour — the `rendered` output stays shape-compatible for existing callers.

**Response:**

- `identity` — text from `identity.md`, or a default placeholder.
- `entries` — array of `{ path, title, weight, excerpt }` from the `top_weighted` section (back-compat field).
- `sections` — array of `{ name, content, budget, used, truncated, empty }`, one per emitted section.
- `rendered` — the assembled Markdown blob ready to paste into a system prompt.
- `token_estimate` — `chars / 4`.
- `truncated` — `true` if any section was cut to fit the budget.

---

### knowledge_search

Search across sessions and knowledge entries. Supports general search and scoped recall.

**Response shape** (v1.8): `{ mode, sessions, knowledge }`.

- `mode: "general"` — hybrid TF-IDF + semantic across both sources.
- `mode: "scoped"` — sessions-only filtered recall. `knowledge` is always `[]` in this mode (scoped search is session-only by design — the response now says so instead of the v1.7 silent polymorphism).

**Parameters:**

| Name            | Type    | Required | Description                                                                                                                                 |
| --------------- | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `query`         | string  | Yes      | Search query -- supports keywords and phrases                                                                                               |
| `scope`         | string  | No       | Search scope: `errors`, `plans`, `configs`, `tools`, `files`, `decisions`, `all`. When provided, performs scoped recall in sessions only.   |
| `project`       | string  | No       | Restrict to sessions from this project                                                                                                      |
| `role`          | string  | No       | Filter by message role: `user`, `assistant`, `all` (default: all, ignored when scope is set)                                                |
| `max_results`   | number  | No       | Maximum results (default: 20)                                                                                                               |
| `ranked`        | boolean | No       | Use TF-IDF ranking (default: true, ignored when scope is set)                                                                               |
| `semantic`      | boolean | No       | Blend semantic similarity with TF-IDF (default: true)                                                                                       |
| `category`      | string  | No       | Category hint for the knowledge leg: `projects`, `people`, `decisions`, `workflows`, `notes`                                                |
| `category_mode` | string  | No       | How `category` is applied: `boost` (v1.8 default, non-matches kept but matching entries get a 1.25× boost) or `filter` (legacy hard-filter) |
| `mmr`           | boolean | No       | Apply Maximal Marginal Relevance re-ranking to knowledge hits. Default `false`. Kills near-duplicate clusters in the top-K.                 |
| `mmr_lambda`    | number  | No       | MMR tradeoff, `0`–`1` (default `0.7`). `1.0` = pure relevance; `0.0` = pure diversity.                                                      |
| `explain`       | boolean | No       | When `true`, each knowledge hit carries a `score_components` breakdown: `{bm25, decay, maturity, confidence, category_boost, mmr_penalty}`. |

**General search** (no scope):

```
knowledge_search with query "authentication error handling"
knowledge_search with query "database migration", project "backend"
knowledge_search with query "why postgres", category "decisions", mmr true, explain true
```

Returns `{ mode: "general", sessions, knowledge }` — both session matches and knowledge base matches.

**Scoped recall** (with scope):

```
knowledge_search with query "ECONNREFUSED", scope "errors"
knowledge_search with query "microservices", scope "plans"
knowledge_search with query "DATABASE_URL", scope "configs"
knowledge_search with query "comm_register", scope "tools"
knowledge_search with query "src/auth.ts", scope "files"
knowledge_search with query "JWT vs sessions", scope "decisions"
```

Scope descriptions:

| Scope       | What it searches                                   |
| ----------- | -------------------------------------------------- |
| `errors`    | Stack traces, error messages, debugging sessions   |
| `plans`     | Architecture discussions, TODOs, planning messages |
| `configs`   | Settings, environment variables, configuration     |
| `tools`     | MCP tool calls, tool results                       |
| `files`     | File paths, code references                        |
| `decisions` | Trade-offs, choices, "chose X over Y"              |
| `all`       | No filter (same as general search within sessions) |

---

### knowledge_session

Session operations.

**Parameters:**

| Name            | Type    | Required | Description                                                      |
| --------------- | ------- | -------- | ---------------------------------------------------------------- |
| `action`        | string  | Yes      | One of: `list`, `get`, `summary`                                 |
| `session_id`    | string  | Varies   | Session UUID (required for `get`, `summary`)                     |
| `project`       | string  | No       | Filter by project name (substring match)                         |
| `include_tools` | boolean | No       | [get] Include tool_use and tool_result messages (default: false) |
| `tail`          | number  | No       | [get] Only return the last N messages                            |
| `limit`         | number  | No       | [list] Max sessions (default: 20, max: 500)                      |
| `offset`        | number  | No       | [list] Skip first N sessions (default: 0)                        |

**Action: list**

Browse sessions, optionally filtered by project.

```
knowledge_session with action "list"
knowledge_session with action "list", project "backend", limit 50
```

**Action: get**

Retrieve full conversation messages for a session.

```
knowledge_session with action "get", session_id "abc-123-def"
knowledge_session with action "get", session_id "abc-123-def", include_tools true, tail 20
```

**Action: summary**

Get a quick overview of a session (topics, file paths, message counts).

```
knowledge_session with action "summary", session_id "abc-123-def"
```

---

### knowledge_admin

Admin operations for configuration, index stats, embedding management, and the v1.8 scored promoter.

**Parameters:**

| Name                 | Type    | Required | Description                                                                                         |
| -------------------- | ------- | -------- | --------------------------------------------------------------------------------------------------- |
| `action`             | string  | Yes      | One of: `status`, `config`, `rebuild_embeddings`, `prune_orphans`, `vacuum`, `promote`              |
| `git_url`            | string  | No       | [config] Git remote URL (empty string to remove)                                                    |
| `memory_dir`         | string  | No       | [config] Local knowledge base directory (empty to reset)                                            |
| `auto_distill`       | boolean | No       | [config] Enable/disable scheduled promotion (governs the promoter, not the legacy regex distiller)  |
| `vacuum`             | boolean | No       | [prune_orphans] Run VACUUM after pruning (default `true`)                                           |
| `force_vacuum`       | boolean | No       | [prune_orphans] Run VACUUM even when no orphans were pruned                                         |
| `promote_mode`       | string  | No       | [promote] `explain` (default — read-only, returns score breakdowns) or `apply` (write + git-commit) |
| `min_score`          | number  | No       | [promote] Override minScore gate (default `0.5`)                                                    |
| `min_recall_count`   | number  | No       | [promote] Override minRecallCount gate (default `2`)                                                |
| `min_unique_queries` | number  | No       | [promote] Override minUniqueQueries gate (default `2`)                                              |

**Action: status**

View vector store statistics.

```
knowledge_admin with action "status"
```

Returns total entries, knowledge entries, session entries, unique sessions, database size, provider name, and dimensions.

**Action: config**

View or update configuration. Without update params, returns current config.

```
# View config
knowledge_admin with action "config"

# Update git URL
knowledge_admin with action "config", git_url "https://github.com/user/memory.git"

# Disable auto-promotion (the v1.8 scored promoter runs on backgroundIndex)
knowledge_admin with action "config", auto_distill false
```

**Action: rebuild_embeddings**

Re-embed all knowledge entries. Useful when switching embedding providers.

```
knowledge_admin with action "rebuild_embeddings"
```

Wipes existing vectors, re-creates the store with the current provider's dimensions, and re-embeds all entries. Returns processed/failed counts.

**Action: prune_orphans**

Delete vector embeddings for sessions no longer present on disk. Optionally follows with VACUUM to reclaim pages.

```
knowledge_admin with action "prune_orphans"
knowledge_admin with action "prune_orphans", force_vacuum true
```

**Action: vacuum**

Reclaim free SQLite pages in the vector store.

```
knowledge_admin with action "vacuum"
```

**Action: promote** (v1.8)

Run the scored + gated promoter. Every project-level candidate is scored on six weighted signals (`relevance 0.30, frequency 0.24, queryDiversity 0.15, recency 0.15, consolidation 0.10, conceptualRichness 0.06`) and tested against three independent gates (`minScore`, `minRecallCount`, `minUniqueQueries` — all must pass). Candidates that pass are promoted to `projects/<id>.md`; every run drops an audit trail in `~/agent-knowledge/.dreams/YYYY-MM-DD.md`.

**Grounded rehydration**: if a candidate's source session file is no longer on disk, the promoter skips it. Prevents writing content the user has deleted.

```
# Score candidates + write the diary, DO NOT touch the KB
knowledge_admin with action "promote"

# Actually promote + git-commit
knowledge_admin with action "promote", promote_mode "apply"

# Tighten gates for a conservative run
knowledge_admin with action "promote", promote_mode "apply", min_score 0.7, min_recall_count 3
```

Returns `{ runStartedAt, runFinishedAt, mode, candidates[], promotedPaths[], skippedIds[], diaryPath, totals }`.

---

### knowledge_graph

Knowledge graph operations with temporal validity and code-structure support. Seven actions cover creation, removal, time-scoped invalidation, directed BFS traversal, and bulk ingestion for code graphs.

**Parameters:**

| Name         | Type   | Required | Description                                                                                                                        |
| ------------ | ------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `action`     | string | Yes      | One of: `link`, `unlink`, `invalidate`, `list`, `traverse`, `bulk_link`, `unlink_by_origin`                                        |
| `source`     | string | Varies   | [link/unlink/invalidate] Source entry path                                                                                         |
| `target`     | string | Varies   | [link/unlink/invalidate] Target entry path                                                                                         |
| `entry`      | string | No       | [list] Filter by entry path; [traverse] BFS start node                                                                             |
| `rel_type`   | string | Varies   | Relationship type (required for link, optional filter for unlink/invalidate/list/traverse)                                         |
| `strength`   | number | No       | [link] Edge strength 0-1 (default: 0.5)                                                                                            |
| `depth`      | number | No       | [traverse] Max traversal depth in hops (default: 2)                                                                                |
| `valid_from` | string | No       | [link] ISO date the fact became true. Null/omitted = unbounded.                                                                    |
| `valid_to`   | string | No       | [link/invalidate] ISO date the fact stopped being true. For `invalidate`, defaults to today.                                       |
| `as_of`      | string | No       | [list/traverse] Only return edges valid at this ISO date.                                                                          |
| `direction`  | string | No       | [traverse] `outbound` (source→target), `inbound` (target→source), or `both` (default — undirected).                                |
| `edges`      | array  | No       | [bulk_link] Batch of `{source, target, rel_type, strength?, origin?}` edges. Used by knowledge-ingest for code graphs.             |
| `origin`     | string | No       | [unlink_by_origin] Origin tag to delete by (e.g. `tree-sitter` to clear the code graph before re-ingest). Also accepted on `link`. |

**Relationship types:**

| Type             | Description                                                         |
| ---------------- | ------------------------------------------------------------------- |
| `related_to`     | General association                                                 |
| `supersedes`     | Entry replaces another                                              |
| `depends_on`     | Entry depends on another                                            |
| `contradicts`    | Entries have conflicting information                                |
| `specializes`    | Entry is a specific case of another                                 |
| `part_of`        | Entry is a component of another                                     |
| `alternative_to` | Entry is an alternative to another                                  |
| `builds_on`      | Entry extends or builds on another                                  |
| `calls`          | Function/method X calls Y (code structure, v1.7+, `code:` node IDs) |
| `imports`        | Module X imports Y (code structure)                                 |
| `inherits`       | Class X inherits from Y (code structure)                            |

**Action: link**

Create an edge between two entries.

```
knowledge_graph with action "link", source "projects/backend.md", target "decisions/use-jwt.md", rel_type "depends_on", strength 0.8
```

**Action: unlink**

Remove an edge.

```
knowledge_graph with action "unlink", source "projects/backend.md", target "decisions/use-jwt.md"
knowledge_graph with action "unlink", source "projects/backend.md", target "decisions/use-jwt.md", rel_type "depends_on"
```

**Action: list**

List edges, optionally filtered by entry or relationship type.

```
knowledge_graph with action "list"
knowledge_graph with action "list", entry "projects/backend.md"
knowledge_graph with action "list", rel_type "depends_on"
```

**Action: invalidate**

Set `valid_to` on one or more edges without deleting them. Preserves history for temporal queries.

```
knowledge_graph with action "invalidate", source "projects/backend.md", target "decisions/use-jwt.md"
knowledge_graph with action "invalidate", source "projects/backend.md", target "decisions/use-jwt.md", valid_to "2026-03-15"
```

**Action: traverse**

Directed BFS traversal from a starting entry. Returns a graph of connected entries.

```
knowledge_graph with action "traverse", entry "projects/backend.md"
knowledge_graph with action "traverse", entry "projects/backend.md", depth 3
knowledge_graph with action "traverse", entry "code:src/auth.ts::login", direction "inbound", rel_type "calls"
knowledge_graph with action "traverse", entry "projects/backend.md", as_of "2026-01-01"
```

**Action: bulk_link**

Batch-create edges in a single transaction. Used by `knowledge-ingest` for code graphs (hundreds to thousands of edges per ingest).

```
knowledge_graph with action "bulk_link", edges [
  { "source": "code:src/a.ts", "target": "code:src/b.ts", "rel_type": "imports", "origin": "tree-sitter" },
  ...
]
```

**Action: unlink_by_origin**

Delete every edge matching a specific `origin` tag. Used to clear stale code-graph edges before a re-ingest.

```
knowledge_graph with action "unlink_by_origin", origin "tree-sitter"
```

---

### knowledge_analyze

Analysis tools for knowledge base maintenance.

**Parameters:**

| Name               | Type   | Required | Description                                                                              |
| ------------------ | ------ | -------- | ---------------------------------------------------------------------------------------- |
| `action`           | string | Yes      | One of: `consolidate`, `reflect`, `god_nodes`, `bridges`, `gaps`, `brief`, `search_gaps` |
| `category`         | string | No       | Scan only this category (omit for all)                                                   |
| `threshold`        | number | No       | [consolidate] Similarity threshold 0-1 (default: 0.5)                                    |
| `max_entries`      | number | No       | [reflect/gaps] Max entries to include (default: 20 for reflect, 30 for gaps)             |
| `top_n`            | number | No       | [god_nodes/bridges] Max entries to return (default: 10 for god_nodes, 5 bridges)         |
| `since_days`       | number | No       | [search_gaps] Lookback window in days (default: 30)                                      |
| `min_count`        | number | No       | [search_gaps] Minimum occurrence count per merged group (default: 1)                     |
| `group_similarity` | number | No       | [search_gaps] Jaccard token similarity threshold for grouping (default: 0.7)             |

**Action: consolidate**

Find near-duplicate entries using TF-IDF similarity.

```
knowledge_analyze with action "consolidate"
knowledge_analyze with action "consolidate", category "projects", threshold 0.7
```

Returns clusters of similar entries that may be candidates for merging.

**Action: reflect**

Find entries with no graph connections and generate a structured prompt for linking them.

```
knowledge_analyze with action "reflect"
knowledge_analyze with action "reflect", category "decisions", max_entries 10
```

Returns unconnected entries and suggested relationships to investigate.

**Action: `god_nodes`**

Returns the most-connected entries in the knowledge graph, ranked by degree centrality.

| Parameter | Type   | Default | Description               |
| --------- | ------ | ------- | ------------------------- |
| `top_n`   | number | 10      | Maximum entries to return |

Returns: array of `{ path, title, category, degree, confidence }` sorted by degree descending. Entries with only auto-link edges and the `auto-distilled` tag are excluded.

**Action: `bridges`**

Returns entries that bridge different categories, ranked by betweenness centrality.

| Parameter | Type   | Default | Description               |
| --------- | ------ | ------- | ------------------------- |
| `top_n`   | number | 5       | Maximum bridges to return |

Returns: array of `{ path, title, betweenness, connects, why }`. Only entries connecting at least 2 different categories are returned.

**Action: `gaps`**

Returns entries with 0-1 graph edges (weakly connected or isolated).

| Parameter     | Type   | Default | Description               |
| ------------- | ------ | ------- | ------------------------- |
| `max_entries` | number | 30      | Maximum entries to return |

Returns: array of `{ path, title, category, degree, maturity, daysSinceAccess }` sorted with `proven` entries first (most concerning gaps), then by degree ascending.

**Action: `brief`**

Returns a compact summary of the knowledge base state (cached 1 hour, invalidated on write/delete/link/unlink).

No parameters.

Returns: `{ total_entries, total_edges, core_concepts, active_projects, recent_decisions, stale_count, gap_count, generated_at, text }`. The `text` field is a ~200 token plain-text summary suitable for injection into agent prompts.

**Action: `search_gaps`**

Returns zero-result `knowledge_search` queries grouped by similarity — the single strongest signal for "what knowledge entries should I write next?". Every `knowledge_search` call is logged to a small `query_log` SQLite table (query text scrubbed for secrets before insertion). Queries that returned zero results are merged into groups via token-set Jaccard similarity, so `"gitlab token"` and `"gitlab credentials"` collapse into one row.

| Parameter          | Type   | Default | Description                                                       |
| ------------------ | ------ | ------- | ----------------------------------------------------------------- |
| `since_days`       | number | 30      | Lookback window in days                                           |
| `min_count`        | number | 1       | Minimum occurrence count per merged group (raise to filter noise) |
| `group_similarity` | number | 0.7     | Jaccard token similarity threshold for merging queries (0-1)      |

Returns: array of `{ query, count, last_seen, similar_queries? }` sorted by count descending, then by `last_seen` descending. `query` is the most-recent query text in the group; `similar_queries` lists the other variants collapsed into the same group (omitted when the group has only one member).

```
knowledge_analyze with action "search_gaps"
knowledge_analyze with action "search_gaps", since_days 7, min_count 3
```

---

## 6. REST API Reference

The first MCP process serves a local REST API on `127.0.0.1:3423` (`AGENT_KNOWLEDGE_PORT`); the other sessions retry the port and take it over when that process exits. It is what the Claude Code plugin (the `/knowledge` pane and the session lifecycle), the opencode plugin and agent-tasks call. Loopback only: a foreign `Host` or any `Origin` header gets 403, request bodies must be `application/json`, no CORS. A `:path` with a slash is sent encoded (`projects%2Fbackend.md`).

### Health

```
GET  /health                              Status, version, uptime, entries (curated) and snapshots
```

### Knowledge Entries

```
GET     /api/overview                     entries (curated), snapshots, categories (curated), recent events (the pane)
GET     /api/knowledge                    List entries with scoring (?category=&tag=)
GET     /api/knowledge/search             Search entries (?q=&category=&max_results=&mmr=true&skip=sessions&min_terms=2&prompt=true; prompt: q is a prompt, reply-format phrases dropped)
GET     /api/knowledge/:path              Read entry content (enriched with score data; a snapshot adds session_on_machine); 404 when missing
GET     /api/knowledge/:path/links        Graph edges for an entry, each with the other end's title
DELETE  /api/knowledge/:path              Delete an entry (git synced)
POST    /api/knowledge                    Write an entry: { category, filename, content } -> 201 { path, git, autoLinks?, duplicateWarnings? }
POST    /api/knowledge/sync               git pull + push
GET     /api/analysis                     { hubs, sparse, sparse_total, offset } (?offset=&limit=30): sparse fewest links first, then by title
```

### Sessions

```
GET  /api/sessions                        Sessions, paged: { sessions, total } (?project=&limit=&offset=; limit default 50, max 500);
                                          userMessageCount = real prompts (no /commands), preview '' without one
GET  /api/sessions/search                 Search sessions (?q=&role=&max_results=&ranked=&project=&semantic=); hits carry name
GET  /api/sessions/:id/summary            Session summary (?project=); 404 when unknown
POST /api/sessions/:id/snapshot           { event: compact|end, cwd? } -> { path, prompts, messages, tools }: the session into
                                          sessions/<project>/<day>-<id>.md (path null: nothing was asked); 404 when unknown
```

### Session lifecycle

```
GET  /api/wakeup                          The wakeup bundle (?sections=identity,...&budget=) and onboarding: configured|declined|pending
GET  /api/ingest                          The folder's ingest freshness (?cwd=): state none|never|current|stale, project, counts
```

### Events

```
POST /api/events                          { kind, message } -> 201 { id, ts }: a receipt the /knowledge pane toasts (any host)
```

### Example Requests

```bash
# Health check
curl http://localhost:3423/health

# List all knowledge entries
curl http://localhost:3423/api/knowledge

# Read a specific entry
curl http://localhost:3423/api/knowledge/projects%2Fbackend.md

# Search knowledge
curl "http://localhost:3423/api/knowledge/search?q=authentication&max_results=5"

# Search sessions
curl "http://localhost:3423/api/sessions/search?q=deploy+error&role=assistant&max_results=10"

# List sessions for a project
curl "http://localhost:3423/api/sessions?project=backend&limit=20"
```

---

## 7. Knowledge Base Management

### Entry Format

Knowledge entries are Markdown files with optional YAML frontmatter:

```markdown
---
title: JWT Authentication
tags: [auth, security, jwt]
updated: 2026-04-18
confidence: extracted
evergreen: true
---

# JWT Authentication

We use JWT with refresh tokens for stateless authentication...
```

**Recognised frontmatter fields:**

| Field              | Type          | Meaning                                                                                                                                                                       |
| ------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`            | string        | Display title; derived from filename when omitted.                                                                                                                            |
| `tags`             | string[]      | Inline array form, e.g. `[auth, security]`. Filterable via `knowledge(action="list", tag=…)`.                                                                                 |
| `updated`          | string (date) | Human-readable last-edited date.                                                                                                                                              |
| `confidence`       | string        | `extracted` (user-written, 1.0× rank) or `inferred` (auto-distilled / auto-promoted, 0.85× rank).                                                                             |
| `confidence_score` | number        | Optional 0–1 float carrying a finer-grained model certainty for distilled content.                                                                                            |
| `evergreen`        | boolean       | **v1.8**: when `true`, the entry skips time-based decay in ranking AND the scored promoter appends to rather than overwrites the entry. Use for durable decisions / identity. |

### Categories

Entries are organized into categories (directories):

| Category    | Purpose                                  |
| ----------- | ---------------------------------------- |
| `projects`  | Project context, architecture, team info |
| `people`    | Team members, contacts, roles            |
| `decisions` | Architecture decisions, trade-offs       |
| `workflows` | Processes, CI/CD, deployment procedures  |
| `notes`     | General notes, observations              |

### Git Sync

The knowledge base is optionally backed by a git repository. When configured:

- `knowledge(action: "read")` does a `git pull` before reading.
- `knowledge(action: "write")` does a `git pull` before writing, then `git push` after.
- `knowledge(action: "sync")` does a manual pull + push.

Configure the git remote:

```
knowledge_admin with action "config", git_url "https://github.com/user/memory.git"
```

### Scoring and Maturity

Entries have a confidence score that increases with access:

| Maturity      | Description                            |
| ------------- | -------------------------------------- |
| `candidate`   | New entry, not yet validated           |
| `established` | Accessed multiple times, gaining trust |
| `proven`      | Frequently accessed, high confidence   |

Scores include a decay factor -- entries not accessed recently receive lower rankings in search results. The decay is based on time since last access.

### Auto-Linking

When writing a new entry, agent-knowledge automatically:

1. Generates embeddings for the content.
2. Searches for similar existing entries via vector similarity.
3. Creates `related_to` edges for entries with cosine similarity > 0.7 (up to 3 links).

Auto-linked entries appear in the write response.

### Duplicate Detection

On write, TF-IDF similarity is checked against existing entries. If similar entries are found, a `similarEntries` warning is included in the response. This helps avoid knowledge fragmentation.

### Session Distillation

On server startup (when `auto_distill` is enabled), past sessions are automatically scanned and distilled into knowledge entries. The distillation process:

1. Parses session files from all configured sources.
2. Extracts key insights, decisions, and patterns.
3. Scrubs secrets (API keys, tokens, passwords) from the content.
4. Writes distilled entries to the `projects/` category.

---

## 8. Session Search

### Supported Sources

Sessions are auto-discovered from installed AI coding tools:

| Tool        | Location                                            |
| ----------- | --------------------------------------------------- |
| Claude Code | `$AGENT_KNOWLEDGE_DATA_DIR/projects/` (JSONL files) |
| Cursor      | `~/.cursor/projects/*/agent-transcripts/` (JSONL)   |
| OpenCode    | `~/.local/share/opencode/opencode.db` (SQLite)      |

Additional roots can be added via `AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS` (comma-separated paths).

### Search Modes

**General search** finds matches across all sessions and knowledge entries:

```
knowledge_search with query "authentication"
```

**Scoped recall** targets specific domains within sessions:

```
knowledge_search with query "ECONNREFUSED", scope "errors"
```

### Ranking

Results are ranked using a hybrid approach:

1. **TF-IDF**: Term frequency-inverse document frequency scoring.
2. **Semantic**: Cosine similarity between query and document embeddings (when available).
3. **Combined**: Weighted blend of both scores (configurable via `embeddingAlpha` in config).

Set `semantic: false` to use pure TF-IDF, or `ranked: false` for regex-based matching.

### Embedding Providers

Semantic search requires an embedding provider. Supported providers (auto-detected):

| Provider      | Environment Variable   |
| ------------- | ---------------------- |
| Claude/Voyage | `ANTHROPIC_API_KEY`    |
| OpenAI        | `OPENAI_API_KEY`       |
| Gemini        | `GOOGLE_API_KEY`       |
| Local         | (fallback, no API key) |

If no provider is available, search falls back to pure TF-IDF.

---

## 9. Troubleshooting

### The /knowledge pane says the server is not reachable

**Cause:** no running session serves the REST API, or something other than agent-knowledge holds port 3423.

**Solutions:**

1. Check in `/mcp` that agent-knowledge is connected: the first MCP process serves the port, and when it exits another session takes it over within about 5 seconds.
2. If another program holds 3423, set `AGENT_KNOWLEDGE_PORT=3424` for the MCP server and the pane alike.

### Search Returns No Results

**Causes and solutions:**

- **No sessions found**: Check that `AGENT_KNOWLEDGE_DATA_DIR` points to the correct directory. Verify session files exist.
- **Embeddings not available**: Semantic search requires an API key. Check the embedding provider configuration.
- **Index not built**: Background indexing runs 5 seconds after startup. Wait for it to complete. Check stderr for `[knowledge] Background index` messages.

### Git Sync Fails

**Symptom:** Push or pull errors.

**Solutions:**

- Verify the git remote URL is correct and accessible.
- Ensure git credentials are configured (SSH keys or credential helper).
- Git operations have a 30-second timeout to prevent hangs.
- Run `knowledge(action: "sync")` manually to diagnose.

### Vector Store Issues

**Symptom:** Large database file, slow searches, or embedding errors.

**Solutions:**

- The vector store uses SQLite and can grow large with many sessions. Check size via `knowledge_admin(action: "status")`.
- If the embedding provider changes, rebuild embeddings: `knowledge_admin(action: "rebuild_embeddings")`.
- If the database is corrupted, delete `knowledge-vectors.db` and associated WAL files. Embeddings will be rebuilt on next startup.

### Memory Directory Not Found

**Symptom:** Errors about missing knowledge base directory.

**Solutions:**

- The default directory is `~/agent-knowledge/`. Create it manually or let the git clone create it.
- Override via `AGENT_KNOWLEDGE_MEMORY_DIR` or `knowledge_admin(action: "config", memory_dir: "/path")`.

---

## 10. FAQ

### Can I use this with Cursor/OpenCode?

Yes. agent-knowledge is a standard MCP server. It also auto-discovers sessions from Cursor and OpenCode installations, so you can search across all your AI coding sessions regardless of which tool created them.

### Where are knowledge entries stored?

In `~/agent-knowledge/` by default (configurable via `AGENT_KNOWLEDGE_MEMORY_DIR`). Entries are plain Markdown files with YAML frontmatter, organized in category subdirectories.

### How does git sync work?

When a git URL is configured, the knowledge directory is a git repository. Reads trigger `git pull`, writes trigger `git pull` + `git push`. This keeps the knowledge base synchronized across machines.

### What happens without an embedding provider?

Search falls back to pure TF-IDF (keyword-based). Semantic features (vector similarity, auto-linking) are disabled. The system still works well for exact and fuzzy keyword matching.

### How do I add support for another AI tool's sessions?

Implement the `SessionAdapter` interface in `src/sessions/adapters/`. The adapter registry auto-detects new adapters on startup. Each adapter defines how to find and parse session files for a specific tool.

### Can I share knowledge across machines?

Yes. Configure a git remote via `knowledge_admin(action: "config", git_url: "...")`. All writes are automatically pushed to the remote. On startup and before reads, the latest changes are pulled.

### How large can the vector store get?

The vector store grows with the number of indexed entries (knowledge + sessions). Each entry generates multiple chunks with embedding vectors. The `knowledge_admin(action: "status")` tool shows the current database size and entry counts.

### What is the difference between knowledge_search and knowledge_session?

- `knowledge_search` is for finding information: it searches across both sessions and knowledge entries, ranking results by relevance.
- `knowledge_session` is for browsing sessions: listing them, reading their messages, or getting summaries.

### How are secrets scrubbed during distillation?

The distillation process applies regex patterns to detect and remove common secret formats (API keys, tokens, passwords, connection strings) before writing knowledge entries. This prevents accidental persistence of sensitive data.

### Can I disable auto-distillation?

Yes. Set `AGENT_KNOWLEDGE_AUTO_DISTILL=false` as an environment variable, or use `knowledge_admin(action: "config", auto_distill: false)`.
