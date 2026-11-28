// =============================================================================
// agent-knowledge — the MCP Apps widget (ui://agent-knowledge/app.html)
//
// Hosts that speak MCP Apps (Claude Desktop, claude.ai, VS Code, …) draw the
// results of the tools that point at it inline: entries, search hits,
// sessions. Built into dist/web/widget.html by src/web/build.mjs.
// =============================================================================

import { readFileSync } from 'node:fs';
import { WEB_DIR } from './transport/web.js';

export const WIDGET_URI = 'ui://agent-knowledge/app.html';
/** ext-apps RESOURCE_MIME_TYPE (pinned by tests/web/widget.test.ts). */
export const WIDGET_MIME = 'text/html;profile=mcp-app';
/** Tool `_meta` that points MCP Apps hosts at the widget (the nested key and the flat one). */
export const WIDGET_META = { ui: { resourceUri: WIDGET_URI }, 'ui/resourceUri': WIDGET_URI };

let cached: string | undefined;

export function widgetHtml(): string {
  cached ??= readFileSync(`${WEB_DIR}widget.html`, 'utf8');
  return cached;
}
