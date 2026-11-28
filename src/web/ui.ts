// agent-knowledge web — small presentational pieces shared by every view.

import { h, type Child } from './dom.js';
import { catColor } from './format.js';

export function catChip(category: string): HTMLElement {
  return h(
    'span',
    { class: 'chip cat', style: { '--cat': catColor(category) } },
    h('span', { class: 'swatch', 'aria-hidden': 'true' }),
    category,
  );
}

export function badge(text: string, tone = '', title?: string): HTMLElement {
  return h('span', { class: ['badge', tone], title }, text);
}

export function card(title: string | null, aside: Child, ...body: Child[]): HTMLElement {
  return h(
    'section',
    { class: 'card' },
    title ? h('header', { class: 'card-head' }, h('h2', null, title), aside) : null,
    body,
  );
}

export function tile(label: string, value: string, hint?: string): HTMLElement {
  return h(
    'div',
    { class: 'tile' },
    h('div', { class: 'tile-label' }, label),
    h('div', { class: 'tile-value' }, value),
    hint ? h('div', { class: 'tile-hint' }, hint) : null,
  );
}

export function empty(title: string, hint?: Child): HTMLElement {
  return h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, title), hint ?? null);
}

export function button(
  label: Child,
  onClick: (e: Event) => void,
  opts: { kind?: string; title?: string; label?: string } = {},
): HTMLButtonElement {
  return h(
    'button',
    {
      type: 'button',
      class: ['btn', opts.kind],
      title: opts.title,
      'aria-label': opts.label,
      on: { click: onClick },
    },
    label,
  );
}

/** A row that opens something: one button, so the keyboard reaches it and Enter opens it. */
export function rowButton(
  onOpen: () => void,
  title: Child,
  meta: Child,
  extra?: Child,
  label?: string,
): HTMLElement {
  return h(
    'li',
    { class: 'row-item' },
    h(
      'button',
      { type: 'button', class: 'row', on: { click: onOpen }, 'aria-label': label },
      h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, title), extra ?? null),
      h('span', { class: 'row-meta' }, meta),
    ),
  );
}

export function spinner(label = 'Loading…'): HTMLElement {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spin' }), label);
}

export function errorBox(message: string): HTMLElement {
  return h('div', { class: 'alert danger', role: 'alert' }, message);
}

/** The text with each word of `query` marked where it occurs (any case), as nodes. */
export function marked(text: string, query: string): Child[] {
  const words = [
    ...new Set(
      query
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 1),
    ),
  ];
  if (words.length === 0) return [text];
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const any = new RegExp('(' + escaped.join('|') + ')', 'gi');
  return text.split(any).map((part, i) => (i % 2 ? h('mark', null, part) : part));
}
