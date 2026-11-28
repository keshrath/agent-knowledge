// agent-knowledge web — an entry's page: body, facts, links both ways, delete.

import { h, type Child } from '../dom.js';
import { linkGraph } from '../charts.js';
import { ago, plural } from '../format.js';
import { inlineText, parseMarkdown, renderBlocks } from '../markdown.js';
import type { EntryPage, Link, Nav } from '../model.js';
import { badge, button, card, catChip } from '../ui.js';

export interface EntryOptions {
  nav: Nav;
  /** An http(s) link in the body; a new-tab anchor when not given. */
  external?: (href: string, label: Child[]) => Node;
  /** Deletes the entry; no Delete button without it. */
  remove?: () => Promise<void>;
  /** Whether the knowledge base is a git repository (what the delete box says). */
  hasGit?: boolean;
}

/** An in-page link to another entry: a real anchor (keyboard, middle click) that the nav follows. */
function entryAnchor(nav: Nav, path: string, label: Child[]): HTMLElement {
  return h(
    'a',
    {
      href: `#/entry/${encodeURIComponent(path)}`,
      class: 'entry-link',
      on: {
        click: (e) => {
          e.preventDefault();
          nav.entry(path);
        },
      },
    },
    label,
  );
}

function linkRow(l: Link, nav: Nav): HTMLElement {
  const arrow = l.direction === 'in' ? '←' : l.direction === 'out' ? '→' : '↔';
  const dir = l.direction === 'in' ? 'links here' : l.direction === 'out' ? 'links to' : 'linked';
  return h(
    'li',
    { class: ['link-row', l.missing && 'missing'] },
    h('span', { class: 'arrow', title: dir, 'aria-label': dir }, arrow),
    l.missing
      ? h('span', { class: 'link-title', title: 'This entry is gone' }, l.title ?? l.path)
      : entryAnchor(nav, l.path, [l.title ?? l.path]),
    h(
      'span',
      { class: 'link-meta' },
      [l.rel.replace(/_/g, ' '), l.origin].filter(Boolean).join(' · '),
    ),
  );
}

function deleteZone(page: EntryPage, o: EntryOptions): HTMLElement {
  const zone = h('div', { class: 'danger-zone' });
  const incoming = page.links.filter((l) => l.direction !== 'out').length;
  const ask = () => {
    const keep = button('Keep it', () => reset(), { kind: 'primary' });
    const status = h('p', { class: 'small muted', role: 'status' });
    const go = button(
      `Delete ${page.entry.path}`,
      async () => {
        go.disabled = keep.disabled = true;
        status.textContent = 'Deleting…';
        try {
          await o.remove!();
        } catch (err) {
          go.disabled = keep.disabled = false;
          status.textContent = `Not deleted: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
      { kind: 'danger' },
    );
    const box = h(
      'div',
      {
        class: 'confirm',
        role: 'alertdialog',
        'aria-modal': 'false',
        'aria-labelledby': 'confirm-title',
        'aria-describedby': 'confirm-text',
        on: { keydown: (e) => (e as KeyboardEvent).key === 'Escape' && reset() },
      },
      h('p', { id: 'confirm-title', class: 'confirm-title' }, `Delete ${page.entry.title}?`),
      h(
        'p',
        { id: 'confirm-text' },
        o.hasGit
          ? 'The file is removed and the removal committed and pushed; git keeps its history.'
          : 'The file is removed for good: this knowledge base has no git history to bring it back.',
        incoming > 0
          ? ` ${plural(incoming, 'incoming link')} ${incoming === 1 ? 'is' : 'are'} removed with it.`
          : '',
      ),
      h('div', { class: 'confirm-actions' }, keep, go),
      status,
    );
    zone.replaceChildren(box);
    keep.focus();
  };
  const open = button('Delete entry…', ask, { kind: 'ghost danger-text' });
  const reset = () => {
    zone.replaceChildren(open);
    open.focus();
  };
  zone.append(open);
  return zone;
}

export function entryView(page: EntryPage, o: EntryOptions): HTMLElement {
  const { entry } = page;
  let blocks = parseMarkdown(page.body, entry.path);
  // A body that opens by repeating the title: the page's own heading says it.
  const first = blocks[0];
  if (first?.t === 'heading' && inlineText(first.c).trim() === entry.title.trim()) {
    blocks = blocks.slice(1);
  }
  const facts: Child[] = [
    catChip(entry.category),
    entry.updated ? h('span', { title: entry.updated }, `updated ${ago(entry.updated)}`) : null,
    entry.maturity
      ? badge(
          entry.maturity,
          entry.maturity === 'proven' ? 'success' : entry.maturity === 'established' ? 'info' : '',
        )
      : null,
    entry.evergreen ? badge('evergreen', 'success', 'Exempt from decay in ranking') : null,
    entry.confidence === 'inferred' ? badge('inferred', 'warning', 'Ranked at 0.85×') : null,
    entry.author ? h('span', null, `by ${entry.author}`) : null,
    entry.access_count ? h('span', null, plural(entry.access_count, 'read')) : null,
  ];
  const outgoing = page.links.filter((l) => l.direction === 'out').length;
  const linksCard = card(
    'Links',
    h(
      'span',
      { class: 'muted small' },
      page.links.length ? `${outgoing} out · ${page.links.length - outgoing} in` : '',
    ),
    page.links.length
      ? [
          linkGraph(page, (p) => o.nav.entry(p)),
          h(
            'ul',
            { class: 'links', 'aria-label': 'Links' },
            page.links.map((l) => linkRow(l, o.nav)),
          ),
        ]
      : h(
          'p',
          { class: 'muted small' },
          'No links yet. knowledge_graph links it to other entries.',
        ),
  );
  return h(
    'article',
    { class: 'reader', 'aria-labelledby': 'entry-title' },
    h(
      'header',
      { class: 'reader-head' },
      o.nav.back
        ? button('‹ Back', () => o.nav.back!(), { kind: 'ghost sm', label: 'Back' })
        : null,
      h('div', { class: 'crumb mono small muted' }, entry.path),
      h('h1', { id: 'entry-title', tabindex: '-1' }, entry.title),
      h('div', { class: 'facts' }, facts),
      entry.tags.length
        ? h(
            'ul',
            { class: 'tags', 'aria-label': 'Tags' },
            entry.tags.map((t) => h('li', { class: 'tag' }, `#${t}`)),
          )
        : null,
      page.session
        ? h(
            'p',
            { class: 'snapshot-note' },
            'The record of a session. ',
            page.session.onMachine
              ? button('Open the session', () => o.nav.session(page.session!.id), { kind: 'sm' })
              : h('span', { class: 'muted' }, 'Its transcript is not on this machine.'),
          )
        : null,
    ),
    h(
      'div',
      { class: 'reader-grid' },
      h(
        'div',
        { class: 'md' },
        blocks.length
          ? renderBlocks(blocks, {
              entry: (path, label) => entryAnchor(o.nav, path, label),
              external: o.external,
            })
          : h('p', { class: 'muted' }, 'This entry has no body.'),
      ),
      h('aside', { class: 'reader-side' }, linksCard, o.remove ? deleteZone(page, o) : null),
    ),
  );
}
