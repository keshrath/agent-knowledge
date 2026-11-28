#!/usr/bin/env node
// =============================================================================
// agent-knowledge — MCP stdio entry point
//
// Serves the MCP tools over stdio. The process that holds the REST port
// (AGENT_KNOWLEDGE_PORT, default 3423) serves the REST API and the web
// dashboard and runs the background indexer; the others retry the port and
// take over when its holder exits. `agent-knowledge dashboard` opens the
// dashboard (dashboard-cli.ts).
// =============================================================================

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';
import { DEFAULT_PORT, serveRestWhenFree, type RestLeader } from './rest-server.js';
import { runDashboard } from './dashboard-cli.js';
import { backgroundIndex, closeVectorStore } from './sessions/indexer.js';
import { warmKnowledgeIndex } from './knowledge/search.js';
import { warmSessionIndex } from './sessions/search.js';
import { getConfig } from './types.js';
import { ensureRepo } from './knowledge/git.js';

const port = parseInt(process.env.AGENT_KNOWLEDGE_PORT || String(DEFAULT_PORT), 10);

/**
 * Serves REST (and the web dashboard) whenever this process holds the port; the holder also
 * warms the search indexes and runs the background indexer.
 */
async function serveRest(): Promise<RestLeader> {
  // The knowledge folder exists (cloned from the remote the first time) before anything reads it.
  const config = getConfig();
  const repo = await ensureRepo(config.memoryDir, config.gitUrl);
  console.error(`[knowledge] Repo init: ${repo.message}`);

  const rest = serveRestWhenFree(port, 5_000, () => {
    // The searches the plugin's lifecycle and the pane send land on warm indexes.
    warmKnowledgeIndex(getConfig().memoryDir)
      .then(() => warmSessionIndex())
      .catch((err) => console.error('[knowledge] warming the search indexes failed:', err));
    setTimeout(
      () =>
        backgroundIndex().catch((bgErr) =>
          console.error('[knowledge] Background index failed:', bgErr),
        ),
      5000,
    ).unref();
  });
  process.on('exit', () => {
    rest.close();
    closeVectorStore();
  });
  return rest;
}

async function main() {
  await serveRest();
  const server = createServer();
  await server.connect(new StdioServerTransport());
}

if (process.argv[2] === 'dashboard') {
  runDashboard(port, process.argv.slice(3), serveRest).catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  main().catch(console.error);
}
