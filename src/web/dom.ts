// =============================================================================
// agent-knowledge web — XSS-safe DOM builder (dashboard and MCP Apps widget)
//
// Untrusted strings only ever become text nodes or attribute values: there is
// no HTML-string path anywhere in src/web. `href` takes http(s),
// mailto and in-page `#` links only; inline `on*` attributes are refused.
// =============================================================================

export const SAFE_HREF = /^(https?:|mailto:|#)/i;
const SVG_NS = 'http://www.w3.org/2000/svg';

export type Child = Node | string | number | null | undefined | false | Child[];
export interface Props {
  class?: string | null | Array<string | false | null | undefined>;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>;
  dataset?: Record<string, string>;
  style?: Partial<Record<string, string>>;
  [attr: string]: unknown;
}

function apply(el: Element, props: Props | null | undefined): void {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') {
      el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : String(v));
    } else if (k === 'on') {
      for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) {
        el.addEventListener(ev, fn);
      }
    } else if (k === 'dataset') {
      Object.assign((el as HTMLElement).dataset, v);
    } else if (k === 'style') {
      // CSSOM, not the style attribute: the dashboard's CSP has no 'unsafe-inline'.
      for (const [p, val] of Object.entries(v as Record<string, string>)) {
        (el as HTMLElement).style.setProperty(p, val);
      }
    } else if (/^on/i.test(k)) {
      throw new Error(`inline handler "${k}" not allowed; use on:{}`);
    } else if (k === 'href') {
      if (SAFE_HREF.test(String(v))) el.setAttribute('href', String(v));
    } else if (v === true) {
      // A DOM property where there is one (disabled, hidden, checked), else a bare attribute.
      if (k in el) (el as unknown as Record<string, unknown>)[k] = true;
      else el.setAttribute(k, '');
    } else if (typeof v === 'number' || typeof v === 'string') {
      el.setAttribute(k, String(v));
    }
  }
}

export function append<T extends Node>(el: T, ...children: Child[]): T {
  for (const c of children.flat(Infinity as 1) as Child[]) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** h('div', { class: 'row', on: { click } }, 'text', child, [more]) */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, props);
  return append(el, ...children);
}

/** An SVG element; attributes as given (numbers stringified), children appended. */
export function s(tag: string, attrs?: Props | null, ...children: Child[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, attrs);
  return append(el, ...children);
}

export function mount(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  append(el, ...children);
}
