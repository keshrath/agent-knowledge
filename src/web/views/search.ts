// agent-knowledge web — search results: entries first, then past-session messages.

import { h } from '../dom.js';
import { ago, plainExcerpt, plural } from '../format.js';
import type { Hits, Nav } from '../model.js';
import { badge, card, catChip, empty, marked, rowButton } from '../ui.js';

export function hitsView(hits: Hits, query: string, nav: Nav): HTMLElement {
  if (hits.entries.length === 0 && hits.sessions.length === 0) {
    return empty(
      `Nothing found for “${query}”.`,
      h('p', { class: 'muted' }, 'Fewer or other words find more.'),
    );
  }
  return h(
    'div',
    { class: 'stack' },
    card(
      'Entries',
      h('span', { class: 'muted small' }, plural(hits.entries.length, 'hit')),
      hits.entries.length
        ? h(
            'ul',
            { class: 'rows', 'aria-label': 'Entry hits' },
            hits.entries.map((e) =>
              rowButton(
                () => nav.entry(e.path),
                marked(e.title, query),
                [
                  catChip(e.category),
                  h('span', { class: 'score', title: 'Score' }, e.score.toFixed(2)),
                ],
                e.excerpt
                  ? h('span', { class: 'excerpt' }, marked(plainExcerpt(e.excerpt), query))
                  : null,
                `Open ${e.title}`,
              ),
            ),
          )
        : h('p', { class: 'muted small pad' }, 'No entry matches.'),
    ),
    card(
      'Past sessions',
      h('span', { class: 'muted small' }, plural(hits.sessions.length, 'message')),
      hits.sessions.length
        ? h(
            'ul',
            { class: 'rows', 'aria-label': 'Session hits' },
            hits.sessions.map((s) =>
              rowButton(
                () => nav.session(s.sessionId, s.project),
                s.name || s.project,
                [badge(s.role, s.role === 'user' ? 'info' : ''), h('span', null, ago(s.timestamp))],
                s.excerpt
                  ? h('span', { class: 'excerpt' }, marked(plainExcerpt(s.excerpt), query))
                  : null,
                `Open the session in ${s.name || s.project}`,
              ),
            ),
          )
        : h('p', { class: 'muted small pad' }, 'No session message matches.'),
    ),
  );
}
