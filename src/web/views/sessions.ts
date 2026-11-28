// agent-knowledge web — the sessions list and one session's summary.

import { h, type Child } from '../dom.js';
import { ago, clip, plural } from '../format.js';
import type { Nav, Session, Summary } from '../model.js';
import { badge, button, card, empty, rowButton } from '../ui.js';

function sessionRow(s: Session, nav: Nav): HTMLElement {
  return rowButton(
    () => nav.session(s.sessionId, s.project),
    s.name || s.project,
    [
      s.branch ? badge(s.branch, '', 'Branch') : null,
      h('span', null, plural(s.userMessageCount, 'prompt')),
      h('span', { title: s.startTime }, ago(s.startTime)),
    ],
    s.preview ? h('span', { class: 'excerpt' }, clip(s.preview, 180)) : null,
    `Open the session in ${s.name || s.project}, ${ago(s.startTime)}`,
  );
}

/**
 * Newest first; the sessions where nothing was asked folded behind one button. `more` loads the
 * next page when there is one.
 */
export function sessionsView(
  list: Session[],
  total: number,
  nav: Nav,
  more?: () => void,
): HTMLElement {
  if (list.length === 0) {
    return empty(
      'No sessions found.',
      h(
        'p',
        { class: 'muted' },
        'Sessions of Claude Code, Cursor and OpenCode on this machine show here.',
      ),
    );
  }
  const asked = list.filter((s) => s.userMessageCount > 0);
  const quiet = list.filter((s) => s.userMessageCount === 0);
  const rows = h(
    'ul',
    { class: 'rows', 'aria-label': 'Sessions' },
    asked.map((s) => sessionRow(s, nav)),
  );
  const fold = quiet.length
    ? button(
        `▸ ${plural(quiet.length, 'more session')} where nothing was asked`,
        (e) => {
          (e.currentTarget as HTMLElement).remove();
          rows.append(...quiet.map((s) => sessionRow(s, nav)));
        },
        { kind: 'ghost sm' },
      )
    : null;
  return card(
    null,
    null,
    rows,
    h(
      'div',
      { class: 'row-actions' },
      fold,
      more && list.length < total ? button('Load more', more, { kind: 'sm' }) : null,
    ),
  );
}

function section(title: string, items: string[], mono = false): Child {
  if (items.length === 0) return null;
  return card(
    title,
    h('span', { class: 'muted small' }, String(items.length)),
    h(
      'ul',
      { class: ['plain', mono && 'mono small'] },
      items.map((i) => h('li', null, i)),
    ),
  );
}

export function summaryView(sm: Summary, nav: Nav): HTMLElement {
  const m = sm.meta;
  return h(
    'article',
    { class: 'reader', 'aria-labelledby': 'session-title' },
    h(
      'header',
      { class: 'reader-head' },
      nav.back ? button('‹ Back', () => nav.back!(), { kind: 'ghost sm', label: 'Back' }) : null,
      h('div', { class: 'crumb mono small muted' }, m.cwd ?? ''),
      h('h1', { id: 'session-title', tabindex: '-1' }, sm.name),
      h(
        'div',
        { class: 'facts' },
        m.startTime ? h('span', { title: m.startTime }, `started ${ago(m.startTime)}`) : null,
        m.endTime && m.endTime !== m.startTime
          ? h('span', { title: m.endTime }, `last ${ago(m.endTime)}`)
          : null,
        m.branch ? badge(m.branch, '', 'Branch') : null,
        h('span', null, plural(m.userMessageCount, 'prompt')),
        h('span', null, plural(m.messageCount, 'message')),
      ),
    ),
    h(
      'div',
      { class: 'stack' },
      card(
        'What was asked',
        h('span', { class: 'muted small' }, String(sm.topicCount)),
        sm.topics.length
          ? h(
              'ol',
              { class: 'topics' },
              sm.topics.map((t) =>
                h(
                  'li',
                  null,
                  h(
                    'span',
                    { class: 'topic-time muted small' },
                    t.timestamp ? ago(t.timestamp) : '',
                  ),
                  h('span', { class: 'topic-text' }, clip(t.content, 400)),
                ),
              ),
            )
          : h('p', { class: 'muted small pad' }, 'Nothing was asked in this session.'),
      ),
      h(
        'div',
        { class: 'grid-2' },
        section('Files changed', sm.filesModified, true),
        section('Commits', sm.gitCommits, true),
        section('Errors seen', sm.errorPatterns, true),
        section('Links opened', sm.urlsAccessed, true),
        section('Packages changed', sm.packagesChanged, true),
        sm.toolsUsed.length
          ? card(
              'Tools used',
              h('span', { class: 'muted small' }, String(sm.toolsUsed.length)),
              h(
                'div',
                { class: 'chips' },
                sm.toolsUsed.map((t) => badge(t)),
              ),
            )
          : null,
      ),
    ),
  );
}
