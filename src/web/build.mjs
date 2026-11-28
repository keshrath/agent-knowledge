/* global process, console */
// =============================================================================
// agent-knowledge web — build (npm run build runs it after tsc)
//
//   dist/web/index.html, app.js, app.css  the dashboard the REST server serves at /
//   dist/web/widget.html                  the MCP Apps widget: one self-contained page
//                                         (inline JS and CSS, no requests), so every
//                                         host's default sandbox CSP lets it run
// =============================================================================
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const OUT = join(here, '..', '..', 'dist', 'web');

// zod (pulled in by ext-apps through the MCP SDK) re-exports ~40 locale bundles via
// `z.locales`; the widget needs only the English messages.
const zodEnglishOnly = {
  name: 'zod-english-only',
  setup(b) {
    b.onResolve({ filter: /\/locales\/index\.js$/ }, (a) =>
      /[\\/]zod[\\/]/.test(a.importer)
        ? { path: resolve(a.resolveDir, a.path), namespace: 'zod-locales' }
        : undefined,
    );
    b.onLoad({ filter: /.*/, namespace: 'zod-locales' }, (a) => ({
      contents: `export { default as en } from ${JSON.stringify(a.path.replace(/index\.js$/, 'en.js').replace(/\\/g, '/'))};`,
      resolveDir: dirname(a.path),
    }));
  },
};

async function bundle(entry) {
  const r = await build({
    entryPoints: [join(here, entry)],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    write: false,
    legalComments: 'none',
    plugins: [zodEnglishOnly],
  });
  return r.outputFiles[0].text;
}

export function css() {
  return readFileSync(join(here, 'styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cg fill='%237c3aed'%3E%3Ccircle cx='6' cy='7' r='2.6'/%3E%3Ccircle cx='18' cy='6' r='2.2'/%3E%3Ccircle cx='12' cy='17' r='3'/%3E%3C/g%3E%3Cpath d='M6 7L18 6M6 7L12 17M18 6L12 17' stroke='%237c3aed' stroke-width='1.5' opacity='.55'/%3E%3C/svg%3E";

function head(title, extra) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
${extra}
</head>`;
}

export async function buildDashboard() {
  return {
    'index.html': `${head(
      'agent-knowledge',
      `<link rel="icon" href="${ICON}">\n<link rel="stylesheet" href="app.css">\n<script src="app.js" defer></script>`,
    )}
<body>
<noscript>The agent-knowledge dashboard needs JavaScript.</noscript>
</body>
</html>
`,
    'app.js': await bundle('dashboard.ts'),
    'app.css': css(),
  };
}

export async function buildWidget() {
  const js = await bundle('widget.ts');
  const style = css();
  if (/<\/script/i.test(js) || /<\/style/i.test(style)) {
    throw new Error('unescaped closing tag in an inline asset');
  }
  return `${head('agent-knowledge', `<style>${style}</style>`)}
<body class="widget">
<main id="root"></main>
<script>${js}</script>
</body>
</html>
`;
}

export async function buildWeb(out = OUT) {
  mkdirSync(out, { recursive: true });
  const files = { ...(await buildDashboard()), 'widget.html': await buildWidget() };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = await buildWeb();
  console.error(
    `web: ${Object.entries(files)
      .map(([n, t]) => `${n} ${(t.length / 1024).toFixed(1)} KB`)
      .join(', ')}`,
  );
}
