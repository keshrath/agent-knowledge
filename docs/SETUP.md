# Setup Guide

Detailed instructions for installing, configuring, and integrating agent-knowledge with any MCP-compatible AI agent or coding assistant.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Client Setup](#client-setup)
  - [Claude Code](#claude-code)
  - [OpenCode](#opencode)
  - [Cursor](#cursor)
  - [Windsurf](#windsurf)
  - [REST API](#rest-api)
- [Session lifecycle](#session-lifecycle)
  - [Claude Code](#claude-code-1)
  - [OpenCode Plugins](#opencode-plugins)
  - [Cursor and Windsurf](#cursor-and-windsurf)
- [Knowledge Base Setup](#knowledge-base-setup)
- [Environment Variables](#environment-variables)
- [The /knowledge pane](#the-knowledge-pane)
- [Multi-Machine Sync](#multi-machine-sync)
- [Session Sources](#session-sources)
- [Session Auto-Distillation](#session-auto-distillation)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

- **Node.js 20+** (ES modules and TypeScript features)
- **Git** (for knowledge base sync)

```bash
node --version   # v20.0.0 or later
git --version
```

---

## Installation

```bash
git clone https://github.com/keshrath/agent-knowledge.git
cd agent-knowledge
npm install
npm run build
```

For development with auto-rebuild:

```bash
npm run dev
```

---

## Client Setup

agent-knowledge works with any MCP client (stdio) or HTTP client (REST API). Pick your client below.

### Claude Code

#### The plugin (recommended)

```bash
claude plugin marketplace add keshrath/agent-knowledge
claude plugin install agent-knowledge@agent-knowledge
```

It runs the MCP server (`npx agent-knowledge@^3`), adds the `knowledge-ingest` skill and a mod (Claude Code 2.1.289+): the `/knowledge` pane and the [session lifecycle](HOOKS.md). Nothing goes into `settings.json`.

Coming from 2.x, run once from the clone:

```bash
node scripts/setup.js --host=claude
```

It removes the six command hooks 2.x installed into `~/.claude/settings.json` (their scripts are gone in 3.0) and grants `mcp__agent-knowledge__*`. Remove a hand-written `agent-knowledge` entry from `~/.claude.json` as well, so the tools do not appear twice.

#### Register the MCP server alone (manual)

Without the plugin there is no pane and no lifecycle, only the tools:

```bash
claude mcp add agent-knowledge -s user \
  -e AGENT_KNOWLEDGE_MEMORY_DIR="$HOME/agent-knowledge" \
  -- node /path/to/agent-knowledge/dist/index.js
```

#### Permissions

Add to `~/.claude/settings.json`:

```json
{
  "permissions": {
    "allow": ["mcp__agent-knowledge__*"]
  }
}
```

#### Verify

```bash
claude mcp list
# Should show: agent-knowledge ... Connected
```

### OpenCode

`opencode.json` (project root) or `~/.config/opencode/opencode.json` (global):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "agent-knowledge": {
      "type": "local",
      "command": ["node", "/absolute/path/to/agent-knowledge/dist/index.js"],
      "environment": {
        "AGENT_KNOWLEDGE_MEMORY_DIR": "/home/you/agent-knowledge",
        "AGENT_KNOWLEDGE_PORT": "3423"
      }
    }
  }
}
```

### Cursor

`.cursor/mcp.json` in your project root:

```json
{
  "mcpServers": {
    "agent-knowledge": {
      "command": "node",
      "args": ["/absolute/path/to/agent-knowledge/dist/index.js"],
      "env": {
        "AGENT_KNOWLEDGE_MEMORY_DIR": "/home/you/agent-knowledge",
        "AGENT_KNOWLEDGE_PORT": "3423"
      }
    }
  }
}
```

### Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "agent-knowledge": {
      "command": "node",
      "args": ["/absolute/path/to/agent-knowledge/dist/index.js"],
      "env": {
        "AGENT_KNOWLEDGE_MEMORY_DIR": "/home/you/agent-knowledge",
        "AGENT_KNOWLEDGE_PORT": "3423"
      }
    }
  }
}
```

### REST API

If your tool doesn't support MCP, use the local REST API (served on `127.0.0.1:3423` while any session runs the MCP server; loopback only, JSON only, no `Origin` header):

```bash
# List entries
curl http://localhost:3423/api/knowledge

# Search
curl 'http://localhost:3423/api/knowledge/search?q=deployment+pipeline'

# Read an entry (the slash in the path sent encoded)
curl http://localhost:3423/api/knowledge/projects%2Fmy-project.md

# Write an entry
curl -X POST http://localhost:3423/api/knowledge \
  -H 'Content-Type: application/json' \
  -d '{"category": "notes", "filename": "my-note", "content": "---\ntitle: My Note\ntags: [example]\n---\n\nContent here."}'
```

---

## Session lifecycle

What happens around each session, beyond the tools the model calls. Support varies by client.

### Claude Code

The plugin's mod: each conversation starts knowing what the knowledge base holds, who the person is (or asks them once) and the project's ingest state; the first real prompt carries the matching entries; the session is snapshotted into `sessions/<project>/` when it is compacted and when it ends. No command hooks. See [HOOKS.md](HOOKS.md) for every part and its switches.

### OpenCode Plugins

agent-knowledge ships a first-class opencode plugin at `scripts/plugins/opencode/agent-knowledge.ts`, exposed via the `"./opencode"` subpath export. Register it by adding one line to your `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "agent-knowledge": {
      "type": "local",
      "command": ["node", "/absolute/path/to/agent-knowledge/dist/index.js"],
      "enabled": true,
      "timeout": 60000
    }
  },
  "plugin": ["agent-knowledge/opencode"]
}
```

Or let `scripts/setup.js` wire it automatically:

```bash
node scripts/setup.js --host=opencode                      # global ~/.config/opencode/opencode.json
node scripts/setup.js --host=opencode --workspace=/proj    # workspace-local opencode.json
node scripts/setup.js --host=all                           # both Claude Code and OpenCode
```

#### What the plugin does

The Claude Code lifecycle where opencode has an equivalent event:

| Claude Code (mod)                | OpenCode analog                   | Behavior                                                              |
| -------------------------------- | --------------------------------- | --------------------------------------------------------------------- |
| the context block                | `event: session.created`          | Knowledge-base toast + clears stale first-prompt marker on resume.    |
| the first real prompt            | `chat.message`                    | Searches the KB and prepends a rendered hits block to the user parts. |
| compaction: keep what is unsaved | `experimental.session.compacting` | Pushes a "save unsaved knowledge before compaction" nudge.            |
| the session snapshot at the end  | `event: session.deleted`          | Writes `~/agent-knowledge/projects/session-opencode-<slug>.md`.       |

Not here (opencode has no equivalent surface):

- The ingest freshness of the project (pair `/knowledge-ingest` by hand).
- The snapshot at compaction (opencode compaction does not expose the transcript to plugins).
- L0 identity auto-load (no context-block equivalent — put identity in `AGENTS.md` or call `knowledge(action="wakeup")` manually).

#### Environment variables

As for the Claude Code mod, all optional:

| Variable                               | Default             | Description                                             |
| -------------------------------------- | ------------------- | ------------------------------------------------------- |
| `AGENT_KNOWLEDGE_MEMORY_DIR`           | `~/agent-knowledge` | Knowledge base root.                                    |
| `AGENT_KNOWLEDGE_DATA_DIR`             | `<memory>/.data`    | Marker/cache dir (first-prompt-seen markers live here). |
| `AGENT_KNOWLEDGE_PORT`                 | `3423`              | REST port (plugin queries `/api/knowledge/search`).     |
| `AGENT_KNOWLEDGE_FIRSTPROMPT_INJECT`   | `1`                 | Set `0` / `false` / `off` to disable inject entirely.   |
| `AGENT_KNOWLEDGE_FIRSTPROMPT_BUDGET`   | `600`               | Max inject tokens (chars/4), clamped `[100, 8000]`.     |
| `AGENT_KNOWLEDGE_FIRSTPROMPT_MAX_HITS` | `2`                 | Max rendered hits, clamped `[1, 2]`.                    |

Every part fails open — errors during search, toast, session walk, or disk write are swallowed and the user is never blocked.

Combine with `AGENTS.md` instructions (see below).

### Cursor and Windsurf

Cursor and Windsurf don't support lifecycle hooks. Use rules files instead:

| Client   | Rules location        |
| -------- | --------------------- |
| Cursor   | `.cursor/rules/*.mdc` |
| Windsurf | `.windsurfrules`      |

#### Cursor Rules Setup

Create `.cursor/rules/agent-mcp-stack.mdc` with "Always Apply" mode:

```yaml
---
description: Agent MCP stack integration
globs: *
alwaysApply: true
---

# Agent MCP Stack

## Default behavior in every chat

Treat `agent-comm`, `agent-knowledge`, and `agent-tasks` as default infrastructure
for this repository. Do not wait for the user to restate this.

At the start of each new chat/session:

1. Bootstrap `agent-comm` (`comm_register`, join `general`, send one-line intent, then `comm_inbox`).
2. Use `agent-knowledge` first for recall/session context when it can help
   (especially prior decisions, errors, tool usage, and related sessions).
3. Check `agent-tasks` before creating work (`task_list`), and keep task
   state/artifacts/comments current when work spans more than one step.

If an MCP server is unavailable, report it briefly and continue with local tools;
retry MCP usage after restoring connectivity.
```

Optionally create `.cursor/rules/session-wrapup-knowledge.mdc` for session wrap-up:

```yaml
---
description: Save session learnings to knowledge base
globs: *
alwaysApply: false
---

# Session Wrap-up

Before ending a session, save non-obvious learnings to agent-knowledge:

1. `knowledge_search` for existing entries that overlap with this session's work.
2. `knowledge { action: "write" }` new entries for decisions, architecture changes, or error patterns
   that aren't already captured.
3. Link related entries together with `knowledge_graph` action `link`.

Categories: projects (project context), decisions (trade-offs made), workflows (processes),
notes (everything else).
```

#### Windsurf

Add equivalent instructions to `.windsurfrules` in your project root.

---

## Skills

agent-knowledge ships a **knowledge-ingest** skill for bootstrapping or updating the knowledge base from a codebase. The skill follows the [Agent Skills standard](https://agentskills.io) (`SKILL.md` format) and works across multiple platforms.

### Automatic installation

The Claude Code plugin carries the skill. `node scripts/setup.js` installs it to `~/.agents/skills/` for the other platforms:

| Platform    | Discovery path                           | Covered by              |
| ----------- | ---------------------------------------- | ----------------------- |
| Claude Code | the plugin                               | `claude plugin install` |
| OpenCode    | `~/.claude/skills/`, `~/.agents/skills/` | setup.js                |
| Cursor      | `~/.claude/skills/`, `~/.agents/skills/` | setup.js                |
| Codex CLI   | `~/.agents/skills/`                      | setup.js                |
| Gemini CLI  | `~/.agents/skills/`                      | setup.js                |

### Manual installation

Copy `plugin/skills/knowledge-ingest/SKILL.md` to any of these locations:

```bash
# Claude Code, OpenCode, Cursor
~/.claude/skills/knowledge-ingest/SKILL.md

# Codex CLI, Gemini CLI, OpenCode (universal)
~/.agents/skills/knowledge-ingest/SKILL.md
```

See [Ingestion Guide](INGEST.md) for usage details, supported languages, and incremental updates.

---

## Knowledge Base Setup

The knowledge base is a git repository with categorized markdown files.

### Clone existing or create new

```bash
# Clone existing
git clone https://your-git-host/agent-knowledge.git ~/agent-knowledge

# Or create new
mkdir -p ~/agent-knowledge && cd ~/agent-knowledge && git init
mkdir projects people decisions workflows notes
git add . && git commit -m "Initialize knowledge base"
git remote add origin <your-remote-url>
git push -u origin main
```

### Directory structure

```
~/agent-knowledge/
  projects/       # Project context, architecture, tech stacks
  people/         # Team members, contacts, preferences
  decisions/      # Architecture decisions, trade-offs, rationale
  workflows/      # Processes, deployment steps, runbooks
  notes/          # General notes, research, references
```

### Entry format

```markdown
---
title: My Project
tags: [typescript, react, postgres]
updated: 2026-03-25
---

# My Project

Architecture notes, deployment info, etc.
```

---

## Environment Variables

| Variable                                                  | Default             | Description                                                             |
| --------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------- |
| `AGENT_KNOWLEDGE_MEMORY_DIR`                              | `~/agent-knowledge` | Path to git-synced knowledge base                                       |
| `AGENT_KNOWLEDGE_DATA_DIR`                                | (platform config)   | Override primary host data root (adapters auto-detect otherwise)        |
| `AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS`                     | --                  | Additional session directories, comma-separated                         |
| `OPENCODE_DATA_DIR`                                       | (platform default)  | Override OpenCode data dir (default `~/.local/share/opencode`)          |
| `AGENT_KNOWLEDGE_PORT`                                    | `3423`              | Local REST API port (the Claude Code and opencode plugins, agent-tasks) |
| `AGENT_KNOWLEDGE_HOST`                                    | `127.0.0.1`         | REST bind address                                                       |
| `AGENT_KNOWLEDGE_EMBEDDING_PROVIDER`                      | `local`             | Embedding provider (local, openai, claude, gemini)                      |
| `AGENT_KNOWLEDGE_EMBEDDING_ALPHA`                         | `0.5`               | Blend weight for semantic vs TF-IDF search (0-1)                        |
| `AGENT_KNOWLEDGE_EMBEDDING_IDLE_TIMEOUT`                  | —                   | Idle timeout for embedding worker (ms)                                  |
| `AGENT_KNOWLEDGE_EMBEDDING_THREADS`                       | —                   | Number of ONNX threads for local embeddings                             |
| `AGENT_KNOWLEDGE_EMBEDDING_MODEL`                         | —                   | Model name for embedding provider                                       |
| `AGENT_KNOWLEDGE_GIT_URL`                                 | —                   | Remote git URL for knowledge base sync                                  |
| `AGENT_KNOWLEDGE_AUTO_DISTILL`                            | —                   | Enable auto-distillation of sessions (true/false)                       |
| `AGENT_KNOWLEDGE_OPENAI_API_KEY` / `OPENAI_API_KEY`       | —                   | API key for OpenAI embeddings                                           |
| `AGENT_KNOWLEDGE_ANTHROPIC_API_KEY` / `ANTHROPIC_API_KEY` | —                   | API key for Claude/Voyage embeddings                                    |
| `AGENT_KNOWLEDGE_GEMINI_API_KEY` / `GEMINI_API_KEY`       | —                   | API key for Gemini embeddings                                           |

Set in your shell profile or pass via MCP config:

```bash
export AGENT_KNOWLEDGE_MEMORY_DIR="$HOME/agent-knowledge"
```

On Windows (PowerShell):

```powershell
$env:AGENT_KNOWLEDGE_MEMORY_DIR = "$env:USERPROFILE\agent-knowledge"
```

---

## The /knowledge pane

In Claude Code (2.1.289+), install the plugin and type `/knowledge`:

```bash
claude plugin marketplace add keshrath/agent-knowledge
claude plugin install agent-knowledge@agent-knowledge
```

The pane opens beside the conversation and reads the local REST API, which the first running MCP process serves on `127.0.0.1:3423`; when that session exits, another one takes the port over. The same server serves the web dashboard at `http://127.0.0.1:3423/` (see [DASHBOARD.md](DASHBOARD.md)).

---

## Multi-Machine Sync

| Operation                             | Git Action                     | When           |
| ------------------------------------- | ------------------------------ | -------------- |
| `knowledge` action: `read`, `list`    | `git pull --rebase`            | Before reading |
| `knowledge` action: `write`, `delete` | `git add -A && commit && push` | After writing  |
| `knowledge` action: `sync`            | `git pull` then `git push`     | Manual trigger |

Ensure git credentials are configured (SSH key or credential helper):

```bash
cd ~/agent-knowledge && git pull && git push  # Should work without prompts
```

---

## Session Sources

agent-knowledge auto-discovers sessions from all major AI coding assistants. If a tool is installed on your machine, its sessions appear automatically in search results and in the `/knowledge` pane.

| Tool             | Format         | Auto-detected path                                              | Override                              |
| ---------------- | -------------- | --------------------------------------------------------------- | ------------------------------------- |
| **Claude Code**  | JSONL          | `$AGENT_KNOWLEDGE_DATA_DIR/projects/`                           | `AGENT_KNOWLEDGE_DATA_DIR`            |
| **Cursor**       | JSONL          | `~/.cursor/projects/*/agent-transcripts/`                       | `AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS` |
| **OpenCode**     | SQLite         | `~/.local/share/opencode/opencode.db`                           | `OPENCODE_DATA_DIR`                   |
| **Cline**        | JSON           | VS Code globalStorage `saoudrizwan.claude-dev/tasks/`           | --                                    |
| **Continue.dev** | JSON           | `~/.continue/sessions/`                                         | --                                    |
| **Aider**        | Markdown/JSONL | `.aider.chat.history.md` / `.aider.llm.history` in project dirs | --                                    |

### Adding extra session directories

Use the `AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS` environment variable to add session directories that are not auto-detected:

```bash
export AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS="/path/to/custom/sessions,/another/path"
```

Each path is scanned for JSONL files or Cursor-style `agent-transcripts/` subdirectories.

## Session Auto-Distillation

agent-knowledge can auto-distill session transcripts into knowledge entries. Auto-distillation reads from all discovered session sources and works with any tool whose sessions are available through the adapter system.

To manually save knowledge from any client, use `knowledge` with `action: "write"`.

---

## Troubleshooting

### Port already in use

One MCP process serves the REST API; the others wait for the port, so a port held by another agent-knowledge is normal. If something else holds it:

```bash
# Find the process
netstat -ano | findstr :3423   # Windows
lsof -i :3423                  # Linux/macOS

# Use a different port (for the MCP server and the pane alike)
export AGENT_KNOWLEDGE_PORT=3424
```

### Git authentication failures

Verify credentials work manually:

```bash
cd ~/agent-knowledge && git push
```

Set up SSH keys or a credential helper if prompted.

### MCP server not connecting

1. Check path points to `dist/index.js` (not `src/index.ts`)
2. Verify Node.js 20+ is on your PATH
3. Try running manually: `node /path/to/agent-knowledge/dist/index.js`

### No session results

Verify session data exists for at least one supported tool:

```bash
# Claude Code (JSONL)
ls ~/.claude/projects/

# Cursor (JSONL)
ls ~/.cursor/projects/*/agent-transcripts/

# OpenCode (SQLite)
ls ~/.local/share/opencode/opencode.db

# Cline (JSON) — path varies by platform
# Windows: %APPDATA%/Code/User/globalStorage/saoudrizwan.claude-dev/tasks/
# macOS:   ~/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/tasks/
# Linux:   ~/.config/Code/User/globalStorage/saoudrizwan.claude-dev/tasks/

# Continue.dev (JSON)
ls ~/.continue/sessions/

# Aider (Markdown) — check project directories
ls ~/projects/*/.aider.chat.history.md
```

If your session data is in a non-standard location, use `AGENT_KNOWLEDGE_EXTRA_SESSION_ROOTS` to point to it.

## Client Comparison

| Feature              | Claude Code | Cursor               | OpenCode      | Cline      | Continue.dev | Aider          | Windsurf       |
| -------------------- | ----------- | -------------------- | ------------- | ---------- | ------------ | -------------- | -------------- |
| MCP stdio transport  | Yes         | Yes                  | Yes           | Yes        | Yes          | --             | Yes            |
| Session reading      | Yes (JSONL) | Yes (JSONL)          | Yes (SQLite)  | Yes (JSON) | Yes (JSON)   | Yes (MD/JSONL) | --             |
| Session lifecycle    | Yes (mod)   | No                   | Yes (plugins) | No         | No           | --             | No             |
| Session auto-distill | Yes         | Yes                  | Yes           | Yes        | Yes          | Yes            | --             |
| System prompt file   | CLAUDE.md   | .cursor/rules/\*.mdc | AGENTS.md     | --         | --           | --             | .windsurfrules |
| REST API fallback    | Yes         | Yes                  | Yes           | Yes        | Yes          | Yes            | Yes            |
