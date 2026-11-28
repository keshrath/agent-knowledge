// agent-knowledge web — small formatting helpers shared by every view.

export const CATEGORIES = ['projects', 'people', 'decisions', 'workflows', 'notes'] as const;

/** Category colours, as the desktop pane draws them; `other`/`sessions` grey. */
const CAT_COLORS: Record<string, string> = {
  projects: '#4e8fd6',
  people: '#9a6fd6',
  decisions: '#e08a3c',
  workflows: '#3fa66b',
  notes: '#c9a227',
};
export const catColor = (c: string): string => CAT_COLORS[c] ?? '#8a8f98';

export const plural = (n: number, word: string, words = `${word}s`): string =>
  `${n.toLocaleString('en')} ${n === 1 ? word : words}`;

export const clip = (s: string, n: number): string =>
  s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;

/** A time as the pane says it: relative up to a week, then the date. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    // A day (an entry's `updated`): counted in days, against today's date here.
    const today = Date.parse(new Date(now).toISOString().slice(0, 10));
    const d = Math.round((today - t) / 86_400_000);
    if (d <= 0) return 'today';
    if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
    return new Date(t).toLocaleDateString('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }
  const s = Math.round((now - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
  return new Date(t).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** A search excerpt as words: Markdown links as their text, no backticks or emphasis marks. */
export function plainExcerpt(s: string): string {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Entries updated per week, the last `weeks` weeks, oldest first. */
export function activityWeeks(updated: string[], now = Date.now(), weeks = 12): number[] {
  const out = new Array<number>(weeks).fill(0);
  for (const u of updated) {
    const t = Date.parse(u);
    if (Number.isNaN(t)) continue;
    const age = Math.floor((now - t) / (7 * 86_400_000));
    if (age >= 0 && age < weeks) out[weeks - 1 - age]! += 1;
  }
  return out;
}
