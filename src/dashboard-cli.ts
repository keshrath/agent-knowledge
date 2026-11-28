// =============================================================================
// agent-knowledge — `npx agent-knowledge dashboard [--no-open]`
//
// Prints the web dashboard's URL and opens it in the browser. The dashboard is
// served by the REST holder (any running agent-knowledge MCP process); when
// none runs, this process serves it until Ctrl+C.
// =============================================================================

import { spawn } from 'node:child_process';
import type { RestLeader } from './rest-server.js';

async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}health`, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

/** Opens `url` in the default browser, without waiting for it. */
function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: true })
    .on('error', () => console.error(`Open ${url} in a browser.`))
    .unref();
}

/**
 * `serve` starts this process serving the port (the MCP entry's REST leader); it is called
 * only when no other process answers there.
 */
export async function runDashboard(
  port: number,
  argv: string[],
  serve: () => Promise<RestLeader>,
): Promise<void> {
  const url = `http://127.0.0.1:${port}/`;
  if (!(await answers(url))) {
    const leader = await serve();
    for (let i = 0; i < 50 && !leader.server; i++) await new Promise((r) => setTimeout(r, 100));
    if (!leader.server) {
      console.error(`Port ${port} is taken by something that is not agent-knowledge.`);
      process.exit(1);
    }
    console.error('No agent-knowledge server was running: serving it here until Ctrl+C.');
  }
  console.error(`agent-knowledge dashboard: ${url}`);
  if (!argv.includes('--no-open')) openBrowser(url);
}
