# Dashboard

agent-knowledge has a web dashboard for every host without the Claude Code `/knowledge` pane: Codex, Cursor, OpenCode, Aider, or just a browser. The same views render inline in MCP Apps hosts (Claude Desktop, claude.ai, VS Code) as a widget.

## Opening it

```bash
npx agent-knowledge dashboard            # prints the URL and opens the browser
npx agent-knowledge dashboard --no-open  # prints it only
```

The address is `http://127.0.0.1:3423/` (`AGENT_KNOWLEDGE_PORT` changes the port). The REST server serves it, and that server runs inside whichever agent-knowledge MCP process holds the port: while any agent session with agent-knowledge is open, the dashboard is up, and when that session exits another one takes the port over. When none runs, `agent-knowledge dashboard` serves it from its own process until Ctrl+C. `GET /api/overview` names the address as `dashboard_url`; the Claude Code pane links it as **Open in browser**.

### Codex CLI

`~/.codex/config.toml` (or `.codex/config.toml` in a trusted project):

```toml
[mcp_servers.agent-knowledge]
command = "npx"
args = ["-y", "agent-knowledge"]
startup_timeout_sec = 30
```

or `codex mcp add agent-knowledge -- npx -y agent-knowledge`. Then open the dashboard beside the terminal.

## Views

| Tab          | What it shows                                                                                                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Browse**   | Every curated entry, newest first; the categories with their counts (session snapshots last); **Find** over titles, paths and tags (every word must match). `/` jumps to Find.                                         |
| **Entry**    | The body as Markdown, its facts (category, updated, maturity, author, reads) and tags, its links both ways as a graph and a list, **Delete** with a confirmation. A snapshot opens its session.                        |
| **Search**   | Entries ranked first, then the past-session messages that match, the words searched for marked; a session hit opens its summary.                                                                                       |
| **Sessions** | The sessions on this machine, newest first, by project and first prompt; the ones where nothing was asked folded. Each opens a summary: prompts, files, commits, errors, tools.                                        |
| **Health**   | Counts, entries per category (a bar opens its category) and entries updated per week (12 weeks), git with **Sync now**, recent events, and the link analysis: the most linked entries and those with one link or none. |

The page polls `/api/overview` every 3 seconds: an entry written by another session appears (marked for a moment), an open entry follows its file (an edit shows, a delete elsewhere returns to Browse), and when the server goes away the header says **Offline** and the page reconnects by itself. Routes are in the URL (`#/entry/notes%2Fx.md`, `#/search?q=…`), so Back and links work.

![Browse, light](images/dashboard/browse-light.png)
![An entry with its links, dark](images/dashboard/entry-dark.png)
![Health](images/dashboard/health-light.png)
![Search, dark](images/dashboard/search-dark.png)
![Sessions](images/dashboard/sessions-light.png)

<p>
  <img src="images/dashboard/browse-mobile.png" width="260" alt="Browse at phone width">
  <img src="images/dashboard/entry-mobile.png" width="260" alt="An entry at phone width">
</p>

## MCP Apps widget

`knowledge`, `knowledge_search` and `knowledge_session` point MCP Apps hosts at `ui://agent-knowledge/app.html` (mime `text/html;profile=mcp-app`). The widget picks its view from the result: an entry list, an entry (with its links), search hits, sessions, a session summary, or a short receipt for a write, delete or sync. Clicking an entry or a session calls the tool again through the host, with **Back**. It is one self-contained page (no network requests) and takes the host's theme.

![Widget: search](images/dashboard/widget-search-light.png)
![Widget: an entry, dark](images/dashboard/widget-entry-dark.png)

## Security

- Loopback only; the request guard checks the `Host` header against DNS rebinding.
- An `Origin` header is refused unless it is the server's own (`http://` + the host it was reached on), and then only for what the dashboard does: reads, deleting an entry, Sync now. No other page can read an answer or change anything, and the dashboard itself cannot write entries. Bodies of changing requests must be `application/json`.
- The page is served with a strict Content Security Policy (`default-src 'none'`, scripts, styles and fetches from its own origin only, no frames).
- Entry bodies are Markdown files anyone may have written: they are parsed into nodes and built as DOM text, never as HTML. Raw HTML shows as text, images as their alt text, and only `http(s)`, `mailto` and links to other entries stay links (`javascript:`, `data:` and other schemes are dropped).

## Development

The browser code lives in `src/web/` (TypeScript with its own `tsconfig.json`, bundled by esbuild in `src/web/build.mjs` into `dist/web/`; `npm run build` runs it).

```bash
npm run e2e:web                                # Playwright over every flow (scratch knowledge base and port)
npx tsx tests/web/shoot.ts [outDir]           # dashboard screenshots
npx tsx tests/web/widget-shoot.ts [outDir]    # widget screenshots in an AppBridge host
```
