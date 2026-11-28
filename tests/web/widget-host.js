/* global document, window, URLSearchParams */
// A minimal MCP Apps host for the widget's screenshots (widget-shoot.ts), on the official
// ext-apps AppBridge: the real widget in a sandboxed iframe, fed one tool result; its tool
// calls go to a real server through window.__callTool.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

const params = new URLSearchParams(window.location.search);
const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
const tool = params.get('tool');
const args = JSON.parse(params.get('args') ?? '{}');
document.documentElement.dataset.theme = theme;
window.__links = [];

const panel = document.getElementById('panel');
const frame = document.createElement('iframe');
frame.setAttribute('sandbox', 'allow-scripts');
frame.title = tool;
panel.append(frame);

const bridge = new AppBridge(
  null,
  { name: 'ak-harness', version: '0.0.0' },
  { openLinks: {}, serverTools: {}, logging: {} },
  { hostContext: { theme, displayMode: 'inline', platform: 'web' } },
);
bridge.oncalltool = ({ name, arguments: a = {} }) => window.__callTool(name, a);
bridge.onopenlink = async ({ url }) => (window.__links.push(url), {});
bridge.onsizechange = ({ height }) => {
  if (height) frame.style.height = `${Math.ceil(height)}px`;
};
bridge.oninitialized = async () => {
  await bridge.sendToolInput({ arguments: args });
  await bridge.sendToolResult(await window.__callTool(tool, args));
  panel.dataset.ready = '1';
};
await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
frame.srcdoc = window.WIDGET_HTML;
