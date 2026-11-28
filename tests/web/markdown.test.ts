// =============================================================================
// The web views' Markdown: entry bodies are files anyone (or any agent) wrote, so
// nothing in them may become HTML or a script link. The parser is pure; the
// DOM it builds is checked in the browser by tests/web/dashboard.pw.ts.
// =============================================================================

import { describe, expect, it } from 'vitest';
import {
  inlineText,
  parseInline,
  parseMarkdown,
  resolveEntryHref,
  type Block,
  type Inline,
} from '../../src/web/markdown.js';
import { ago, plainExcerpt } from '../../src/web/format.js';
import { snapshotSession } from '../../src/web/model.js';

/** Every inline node in the blocks, nested ones too. */
function inlines(blocks: Block[]): Inline[] {
  const out: Inline[] = [];
  const walk = (nodes: Inline[]) => {
    for (const n of nodes) {
      out.push(n);
      if ('c' in n) walk(n.c);
    }
  };
  for (const b of blocks) {
    if (b.t === 'heading' || b.t === 'para') walk(b.c);
    else if (b.t === 'list') b.items.forEach((i) => walk(i.c));
    else if (b.t === 'table') [b.head, ...b.rows].flat().forEach(walk);
    else if (b.t === 'quote') out.push(...inlines(b.c));
  }
  return out;
}

const hrefs = (md: string) =>
  inlines(parseMarkdown(md, 'notes/x.md')).flatMap((n) => (n.t === 'link' ? [n.href] : []));

describe('safe Markdown', () => {
  it('keeps raw HTML as the text it is', () => {
    const md = '<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">';
    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.t)).toEqual(['para', 'para']);
    const text = inlines(blocks)
      .map((n) => ('v' in n ? n.v : ''))
      .join('');
    expect(text).toContain('<script>alert(1)</script>');
    expect(text).toContain('<img src=x onerror="alert(2)">');
  });

  it('drops every link scheme but http(s) and mailto, keeping the words', () => {
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      'java\tscript:alert(1)',
      'javascript&#58;alert(1)',
      'data:text/html,<b>x</b>',
      'vbscript:msgbox',
      'file:///etc/passwd',
      '//evil.example/x',
    ]) {
      const blocks = parseMarkdown(`[click me](${href})`);
      const nodes = inlines(blocks);
      expect(
        nodes.some((n) => n.t === 'link' || n.t === 'entry'),
        href,
      ).toBe(false);
      expect(inlineText(nodes.filter((n) => n.t === 'text'))).toContain('click me');
    }
  });

  it('keeps http(s) and mailto links, autolinks and bare URLs', () => {
    expect(hrefs('[a](https://example.com/a) [b](mailto:me@example.com)')).toEqual([
      'https://example.com/a',
      'mailto:me@example.com',
    ]);
    expect(hrefs('<https://example.com/b> and https://example.com/c.')).toEqual([
      'https://example.com/b',
      'https://example.com/c',
    ]);
  });

  it('turns a relative .md link into a link to that entry', () => {
    const nodes = inlines(parseMarkdown('[x](../decisions/y.md) [z](./z.md#part)', 'notes/a.md'));
    expect(nodes.flatMap((n) => (n.t === 'entry' ? [n.path] : []))).toEqual([
      'decisions/y.md',
      'notes/z.md',
    ]);
  });

  it('never resolves an entry link out of the knowledge base', () => {
    expect(resolveEntryHref('../../etc/passwd.md', 'notes/a.md')).toBeNull();
    expect(resolveEntryHref('/abs/x.md', 'notes/a.md')).toBeNull();
    expect(resolveEntryHref('https://x/y.md', 'notes/a.md')).toBeNull();
    expect(resolveEntryHref('decisions/y.md', 'notes/a.md')).toBe('decisions/y.md');
    expect(resolveEntryHref('y.md', 'notes/a.md')).toBe('notes/y.md');
  });

  it('shows an image as its alt text, fetching nothing', () => {
    const nodes = inlines(parseMarkdown('![a chart](https://tracker.example/p.png)'));
    expect(nodes.some((n) => n.t === 'link')).toBe(false);
    expect(inlineText(nodes.filter((n) => n.t === 'text'))).toBe('a chart');
  });
});

describe('Markdown blocks', () => {
  it('parses headings, lists, tasks, code, quotes, tables and rules', () => {
    const md = [
      '# Title',
      '',
      'One line',
      'joined.',
      '',
      '- a',
      '  - b',
      '- [x] done',
      '',
      '1. first',
      '',
      '```ts',
      'const x = "<b>";',
      '```',
      '',
      '> quoted',
      '',
      '| A | B |',
      '| - | - |',
      '| 1 | 2 \\| 3 |',
      '',
      '---',
    ].join('\n');
    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.t)).toEqual([
      'heading',
      'para',
      'list',
      'list',
      'code',
      'quote',
      'table',
      'hr',
    ]);
    expect(inlineText((blocks[1] as Extract<Block, { t: 'para' }>).c)).toBe('One line joined.');
    const list = blocks[2] as Extract<Block, { t: 'list' }>;
    expect(list.items.map((i) => [i.depth, i.task])).toEqual([
      [0, null],
      [1, null],
      [0, true],
    ]);
    expect((blocks[3] as Extract<Block, { t: 'list' }>).ordered).toBe(true);
    expect(blocks[4]).toEqual({ t: 'code', lang: 'ts', v: 'const x = "<b>";' });
    const table = blocks[6] as Extract<Block, { t: 'table' }>;
    expect(table.rows[0]!.map(inlineText)).toEqual(['1', '2 | 3']);
  });

  it('parses emphasis without breaking snake_case words', () => {
    expect(parseInline('**bold** *it* ~~gone~~ `co*de*`').map((n) => n.t)).toEqual([
      'strong',
      'text',
      'em',
      'text',
      'del',
      'text',
      'code',
    ]);
    expect(parseInline('snake_case_name stays')).toEqual([
      { t: 'text', v: 'snake_case_name stays' },
    ]);
  });

  it('reads a body full of lone delimiters in linear time', () => {
    for (const lone of ['*a ', '_a ', '~~a ', '[a ', '**a ']) {
      const started = performance.now();
      const [para] = parseMarkdown(lone.repeat(20_000));
      expect(performance.now() - started).toBeLessThan(500);
      expect(inlineText((para as Extract<Block, { t: 'para' }>).c)).toBe(
        lone.repeat(20_000).trim(),
      );
    }
  });
});

describe('format helpers', () => {
  it('says a day as today, yesterday or days ago', () => {
    const now = Date.parse('2026-11-27T15:00:00Z');
    expect(ago('2026-11-27', now)).toBe('today');
    expect(ago('2026-11-26', now)).toBe('yesterday');
    expect(ago('2026-11-24', now)).toBe('3 days ago');
    expect(ago('2026-11-27T14:30:00Z', now)).toBe('30 min ago');
  });

  it('cleans Markdown out of an excerpt', () => {
    expect(plainExcerpt('See [the decision](../d.md) and `code`')).toBe(
      'See the decision and code',
    );
  });

  it('reads a snapshot session id from its frontmatter', () => {
    expect(snapshotSession('---\ntitle: x\nsession: abc-123\n---\nbody')).toBe('abc-123');
    expect(snapshotSession('no frontmatter\nsession: abc')).toBeNull();
  });
});
