// =============================================================================
// agent-knowledge web — charts: bars as HTML (text at its real size, bars that
// are buttons), the link graph as inline SVG; themed through CSS
// =============================================================================

import { h, s } from './dom.js';
import { catColor, clip, plural } from './format.js';
import type { EntryPage } from './model.js';

/** Entries per category as horizontal bars; a bar opens its category. */
export function categoryChart(
  counts: Record<string, number>,
  cats: string[],
  open: (cat: string) => void,
): HTMLElement {
  const max = Math.max(1, ...cats.map((c) => counts[c] ?? 0));
  return h(
    'ul',
    { class: 'bars', 'aria-label': 'Entries per category' },
    cats.map((c) => {
      const n = counts[c] ?? 0;
      return h(
        'li',
        null,
        h(
          'button',
          {
            type: 'button',
            class: 'bar',
            'aria-label': `${c}: ${plural(n, 'entry', 'entries')}`,
            on: { click: () => open(c) },
          },
          h('span', { class: 'bar-label' }, c),
          h(
            'span',
            { class: 'bar-track' },
            h('span', {
              class: 'bar-fill',
              style: { '--cat': catColor(c), width: `${Math.max(1, (100 * n) / max)}%` },
            }),
          ),
          h('span', { class: 'bar-num' }, n.toLocaleString('en')),
        ),
      );
    }),
  );
}

/** Entries updated per week, oldest left. */
export function activityChart(weeks: number[]): HTMLElement {
  const max = Math.max(1, ...weeks);
  return h(
    'figure',
    {
      class: 'activity',
      role: 'img',
      'aria-label': `Entries updated per week, oldest first: ${weeks.join(', ')}`,
    },
    h(
      'div',
      { class: 'cols' },
      weeks.map((n, i) => {
        const back = weeks.length - 1 - i;
        return h('span', {
          class: ['col', n === 0 && 'none'],
          title: `${back === 0 ? 'this week' : `${back} weeks ago`}: ${n}`,
          style: { height: n ? `${Math.max(4, (100 * n) / max)}%` : '2px' },
        });
      }),
    ),
    h(
      'figcaption',
      { class: 'axis' },
      h('span', null, `${weeks.length} weeks ago`),
      h('span', null, 'this week'),
    ),
  );
}

/** The open entry in the middle, its links around it, each edge pointing from source to target. */
export function linkGraph(page: EntryPage, open: (path: string) => void): SVGElement {
  const W = 420;
  const H = 240;
  const cx = W / 2;
  const cy = H / 2;
  const SELF = 11;
  const NODE = 6;
  const links = page.links.slice(0, 12);
  return s(
    'svg',
    {
      class: 'chart graph',
      viewBox: `0 0 ${W} ${H}`,
      width: W,
      height: H,
      role: 'img',
      'aria-label': `Links of ${page.entry.title}: ${links.length}`,
    },
    s(
      'defs',
      null,
      s(
        'marker',
        {
          id: 'ak-arrow',
          viewBox: '0 0 10 10',
          refX: 10,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: 'auto',
        },
        s('path', { d: 'M0,0L10,5L0,10z', class: 'arrow' }),
      ),
    ),
    links.map((l, i) => {
      const a = (2 * Math.PI * i) / links.length - Math.PI / 2;
      const ux = Math.cos(a);
      const uy = Math.sin(a) * (86 / 160);
      const len = Math.hypot(ux, uy);
      const [dx, dy] = [ux / len, uy / len];
      const x = cx + ux * 160;
      const y = cy + Math.sin(a) * 86;
      const near = [cx + dx * (SELF + 3), cy + dy * (SELF + 3)];
      const far = [x - dx * (NODE + 3), y - dy * (NODE + 3)];
      const [from, to] = l.direction === 'in' ? [far, near] : [near, far];
      return s(
        'g',
        {
          class: l.missing ? 'node missing' : 'node clickable',
          on: l.missing ? undefined : { click: () => open(l.path) },
        },
        s('title', null, `${l.direction === 'in' ? '←' : '→'} ${l.rel}: ${l.title ?? l.path}`),
        s('line', {
          x1: from[0]!.toFixed(1),
          y1: from[1]!.toFixed(1),
          x2: to[0]!.toFixed(1),
          y2: to[1]!.toFixed(1),
          class: 'edge',
          'marker-end': l.direction ? 'url(#ak-arrow)' : null,
        }),
        s('circle', {
          cx: x.toFixed(1),
          cy: y.toFixed(1),
          r: NODE,
          fill: l.missing ? 'none' : catColor(l.path.split('/')[0] ?? ''),
          class: 'dot',
        }),
        s(
          'text',
          {
            x: x.toFixed(1),
            y: (y + (y < cy ? -11 : 19)).toFixed(1),
            class: 'ink',
            'text-anchor': 'middle',
          },
          clip(l.title ?? l.path, 24),
        ),
      );
    }),
    s('circle', { cx, cy, r: SELF, fill: catColor(page.entry.category), class: 'dot self' }),
    s(
      'text',
      { x: cx, y: cy + 28, class: 'ink strong', 'text-anchor': 'middle' },
      clip(page.entry.title, 28),
    ),
  );
}
