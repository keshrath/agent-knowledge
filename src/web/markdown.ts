// =============================================================================
// agent-knowledge web — Markdown for entry bodies, safely
//
// `parseMarkdown` turns a body into blocks and inline nodes (pure, no DOM);
// `renderMarkdown` builds DOM from them through h(), so every string from the
// file ends up as a text node: raw HTML shows as the text it is, and nothing
// is ever parsed as HTML. A link keeps its target only when it is http(s) or
// mailto (`external`) or names another entry (`entry`); any other scheme
// (javascript:, data:, vbscript:, …) is dropped and its words stay as text.
// =============================================================================

import { h, type Child } from './dom.js';

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'entry'; path: string; c: Inline[] };

export interface ListItem {
  depth: number;
  /** A task list item's box: true ticked, false open, null none. */
  task: boolean | null;
  c: Inline[];
}

export type Block =
  | { t: 'heading'; level: number; c: Inline[] }
  | { t: 'para'; c: Inline[] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'list'; ordered: boolean; items: ListItem[] }
  | { t: 'quote'; c: Block[] }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' };

const EXTERNAL = /^(https?:\/\/|mailto:)/i;
const CATEGORY_ROOT = /^(projects|people|decisions|workflows|notes|sessions)\//;

/**
 * The entry a link in `from`'s body names, or null when it names none: a relative `.md` path
 * (`../decisions/x.md`, `./y.md`, `notes/z.md#part`), resolved against `from`'s folder, or
 * from the root when it starts with a category folder.
 */
export function resolveEntryHref(href: string, from: string): string | null {
  const bare = href.split('#')[0]!.split('?')[0]!.trim();
  if (!bare.endsWith('.md') || /^[a-z][a-z0-9+.-]*:/i.test(bare) || bare.startsWith('/')) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    return null;
  }
  const base =
    CATEGORY_ROOT.test(decoded) && !decoded.startsWith('.') ? [] : from.split('/').slice(0, -1);
  const out = [...base];
  for (const part of decoded.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(part);
  }
  return out.length > 0 ? out.join('/') : null;
}

// ── Inline ──────────────────────────────────────────────────────────────────

const LINK = /^\[((?:\\.|[^\]\\])*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/;
const IMAGE = /^!\[((?:\\.|[^\]\\])*)\]\(([^)]*)\)/;
const AUTOLINK = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/i;
const BARE_URL = /^https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*_]/i;
const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|<>~]/;

function linkNode(href: string, label: Inline[], from: string): Inline[] {
  if (EXTERNAL.test(href)) return [{ t: 'link', href, c: label }];
  const path = resolveEntryHref(href, from);
  return path ? [{ t: 'entry', path, c: label }] : label;
}

/** The inline nodes of one line or paragraph. `from` is the entry the text is in. */
export function parseInline(src: string, from = ''): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', v: text });
    text = '';
  };
  const push = (...nodes: Inline[]) => {
    flush();
    out.push(...nodes);
  };
  // Where a run (`*`, `__`, …) was last found unclosed to the end: no later one closes either,
  // so a body full of lone delimiters is read once, not once per delimiter.
  const unclosed = new Map<string, number>();
  let linkEnd = -1;
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    const rest = src.slice(i);
    if (ch === '\\' && i + 1 < src.length && ESCAPABLE.test(src[i + 1]!)) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      const run = /^`+/.exec(rest)![0];
      const end = src.indexOf(run, i + run.length);
      if (end > 0) {
        push({ t: 'code', v: src.slice(i + run.length, end).trim() || ' ' });
        i = end + run.length;
        continue;
      }
      text += run;
      i += run.length;
      continue;
    }
    if (ch === '!' && src[i + 1] === '[') {
      const m = IMAGE.exec(rest);
      if (m) {
        // No image is fetched: the alt text stands in for it.
        push(...parseInline(m[1]!, from));
        i += m[0].length;
        continue;
      }
    }
    if (ch === '[') {
      if (linkEnd < i) {
        const at = src.indexOf('](', i);
        linkEnd = at < 0 ? Infinity : at;
      }
      const m = linkEnd === Infinity ? null : LINK.exec(rest);
      if (m) {
        push(...linkNode(m[2]!, parseInline(m[1]!, from), from));
        i += m[0].length;
        continue;
      }
    }
    if (ch === '<') {
      const m = AUTOLINK.exec(rest);
      if (m) {
        push({ t: 'link', href: m[1]!, c: [{ t: 'text', v: m[1]! }] });
        i += m[0].length;
        continue;
      }
    }
    if ((ch === 'h' || ch === 'H') && !/[\w/]/.test(src[i - 1] ?? '')) {
      const m = BARE_URL.exec(rest);
      if (m) {
        push({ t: 'link', href: m[0], c: [{ t: 'text', v: m[0] }] });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '*' || ch === '_' || ch === '~') {
      const run = /^([*_~])\1?/.exec(rest)![0];
      const isWordInside = ch === '_' && /\w/.test(src[i - 1] ?? '');
      const opensWord = !/\s/.test(src[i + run.length] ?? ' ');
      if (
        !isWordInside &&
        opensWord &&
        !(ch === '~' && run.length === 1) &&
        (unclosed.get(run) ?? Infinity) > i
      ) {
        const end = closing(src, i + run.length, run);
        if (end < 0) unclosed.set(run, i);
        if (end > 0) {
          const inner = parseInline(src.slice(i + run.length, end), from);
          const t = ch === '~' ? 'del' : run.length === 2 ? 'strong' : 'em';
          push({ t, c: inner });
          i = end + run.length;
          continue;
        }
      }
      text += run;
      i += run.length;
      continue;
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

/** Where the run `run` closes after `from`: not after a space, and `_` not inside a word. */
function closing(src: string, from: number, run: string): number {
  let at = src.indexOf(run, from);
  while (at > from) {
    const before = src[at - 1]!;
    const after = src[at + run.length] ?? ' ';
    const isDouble = run.length === 1 && src[at + 1] === run;
    if (!/\s/.test(before) && !(run === '_' && /\w/.test(after)) && !isDouble) return at;
    at = src.indexOf(run, at + (isDouble ? 2 : 1));
  }
  return -1;
}

// ── Blocks ──────────────────────────────────────────────────────────────────

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

function cells(line: string): string[] {
  let l = line.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|') && !l.endsWith('\\|')) l = l.slice(0, -1);
  return l.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    ITEM.test(line) ||
    QUOTE.test(line) ||
    (line.includes('|') && next !== undefined && TABLE_RULE.test(next) && next.includes('-'))
  );
}

/** The blocks of a Markdown body. `from` is the entry it is in (for its relative links). */
export function parseMarkdown(md: string, from = ''): Block[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i++]!);
      i++;
      blocks.push({ t: 'code', lang: fence[2] ?? '', v: body.join('\n') });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ t: 'heading', level: heading[1]!.length, c: parseInline(heading[2]!, from) });
      i++;
      continue;
    }
    if (HR.test(line)) {
      blocks.push({ t: 'hr' });
      i++;
      continue;
    }
    const next = lines[i + 1];
    if (line.includes('|') && next !== undefined && TABLE_RULE.test(next) && next.includes('-')) {
      const head = cells(line).map((c) => parseInline(c, from));
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
        rows.push(cells(lines[i++]!).map((c) => parseInline(c, from)));
      }
      blocks.push({ t: 'table', head, rows });
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) inner.push(QUOTE.exec(lines[i++]!)![1]!);
      blocks.push({ t: 'quote', c: parseMarkdown(inner.join('\n'), from) });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      const ordered = /\d/.test(item[2]!);
      const items: ListItem[] = [];
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]!);
        if (m) {
          const task = /^\[([ xX])\]\s+/.exec(m[3]!);
          items.push({
            depth: Math.min(3, Math.floor(m[1]!.replace(/\t/g, '  ').length / 2)),
            task: task ? task[1] !== ' ' : null,
            c: parseInline(task ? m[3]!.slice(task[0].length) : m[3]!, from),
          });
          i++;
        } else if (lines[i]!.trim() && /^\s+/.test(lines[i]!) && items.length > 0) {
          // A wrapped item's next line.
          items.at(-1)!.c.push({ t: 'text', v: ' ' }, ...parseInline(lines[i]!.trim(), from));
          i++;
        } else break;
      }
      blocks.push({ t: 'list', ordered, items });
      continue;
    }
    // Lines of a paragraph join with a space; one ending in two spaces or `\` breaks the line.
    let para = line.trim();
    let isHard = /( {2,}|\\)$/.test(line);
    i++;
    while (i < lines.length && lines[i]!.trim() && !startsBlock(lines[i]!, lines[i + 1])) {
      para = isHard
        ? `${para.replace(/\\$/, '')}\n${lines[i]!.trim()}`
        : `${para} ${lines[i]!.trim()}`;
      isHard = /( {2,}|\\)$/.test(lines[i++]!);
    }
    blocks.push({ t: 'para', c: parseInline(para, from) });
  }
  return blocks;
}

/** The plain text of inline nodes (a heading compared with the title, a label). */
export function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => ('v' in n ? n.v : inlineText(n.c))).join('');
}

// ── DOM ─────────────────────────────────────────────────────────────────────

export interface RenderOptions {
  /** A link to another entry; plain text when not given. */
  entry?: (path: string, label: Child[]) => Node;
  /** An http(s)/mailto link; a new-tab anchor when not given. */
  external?: (href: string, label: Child[]) => Node;
}

function renderInline(nodes: Inline[], o: RenderOptions): Child[] {
  return nodes.map((n): Child => {
    switch (n.t) {
      case 'text': {
        // A line break inside a paragraph stays one.
        const parts = n.v.split('\n');
        return parts.flatMap((p, k) => (k === 0 ? [p] : [h('br'), p]));
      }
      case 'code':
        return h('code', null, n.v);
      case 'strong':
        return h('strong', null, renderInline(n.c, o));
      case 'em':
        return h('em', null, renderInline(n.c, o));
      case 'del':
        return h('del', null, renderInline(n.c, o));
      case 'link': {
        const label = renderInline(n.c, o);
        return o.external
          ? o.external(n.href, label)
          : h('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer' }, label);
      }
      case 'entry': {
        const label = renderInline(n.c, o);
        return o.entry ? o.entry(n.path, label) : h('span', null, label);
      }
    }
  });
}

function renderList(b: Extract<Block, { t: 'list' }>, o: RenderOptions): HTMLElement {
  return h(
    b.ordered ? 'ol' : 'ul',
    { class: b.items.some((it) => it.task !== null) ? 'tasks' : null },
    b.items.map((it) =>
      h(
        'li',
        { class: it.depth > 0 ? `d${it.depth}` : null },
        it.task !== null
          ? h('input', {
              type: 'checkbox',
              checked: it.task,
              disabled: true,
              'aria-hidden': 'true',
            })
          : null,
        renderInline(it.c, o),
      ),
    ),
  );
}

export function renderBlocks(blocks: Block[], o: RenderOptions = {}): HTMLElement[] {
  return blocks.map((b) => {
    switch (b.t) {
      case 'heading':
        return h(`h${Math.min(6, b.level + 1)}` as 'h2', null, renderInline(b.c, o));
      case 'para':
        return h('p', null, renderInline(b.c, o));
      case 'code':
        return h(
          'pre',
          { class: 'code', dataset: b.lang ? { lang: b.lang } : {} },
          h('code', null, b.v),
        );
      case 'list':
        return renderList(b, o);
      case 'quote':
        return h('blockquote', null, renderBlocks(b.c, o));
      case 'hr':
        return h('hr');
      case 'table':
        return h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            null,
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                b.head.map((c) => h('th', null, renderInline(c, o))),
              ),
            ),
            h(
              'tbody',
              null,
              b.rows.map((r) =>
                h(
                  'tr',
                  null,
                  r.map((c) => h('td', null, renderInline(c, o))),
                ),
              ),
            ),
          ),
        );
    }
  });
}
