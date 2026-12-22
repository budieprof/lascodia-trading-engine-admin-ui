/**
 * View helpers shared by the research-memory pages (findings, finding / question detail, freshness, dependencies) in
 * the RI redesign. Pure: `ri-view-memory.spec.ts` drives them. Nothing here derives a count of anything the engine
 * withholds; every figure is read from the rows on screen and says so.
 */
import { NOT_SENT, num, type RkState } from '@shared/components/research-kit';

import { riState } from './ri-states';

/** A record's identity keys (the engine sends one space- or comma-separated string) as a list. */
export function identityKeyList(keys: string | readonly string[] | null | undefined): string[] {
  if (!keys) return [];
  const list = typeof keys === 'string' ? keys.split(/[\s,;]+/) : [...keys];
  return [...new Set(list.map((k) => k.trim()).filter((k) => k.length > 0))];
}

/** Question priority on the engine's −100…100 scale, with a true minus. */
export function priorityText(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return NOT_SENT;
  return `${p < 0 ? '−' : p > 0 ? '+' : ''}${num(Math.abs(p))}`;
}

/** "2 verified · 1 suppressed" — numbers of a finding; zero suppressed is said, never hidden. */
export function numbersText(verified: number, suppressed: number): string {
  return `${num(verified)} verified · ${num(suppressed)} suppressed`;
}

/** The kit state of a search hit's match kind; a contradiction is always the loudest. */
export function matchState(match: string): RkState {
  switch (match) {
    case 'contradicts':
      return { tone: 'bad', label: 'Contradicts', hint: 'Always shown, never merged.' };
    case 'identity':
      return { tone: 'info', label: 'Identity key' };
    case 'linked':
      return { tone: 'info', label: 'Linked' };
    case 'lexical':
      return { tone: 'neutral', label: 'Text' };
    default:
      return { tone: 'neutral', label: match };
  }
}

/** Counts per evidence state over the rows shown ("of the n shown"). */
export function evidenceCounts(
  rows: readonly { evidenceState: string }[],
): { supported: number; rejected: number; inconclusive: number; other: number } {
  let supported = 0;
  let rejected = 0;
  let inconclusive = 0;
  for (const r of rows) {
    if (r.evidenceState === 'SupportedInScope') supported++;
    else if (r.evidenceState === 'RejectedInScope') rejected++;
    else if (r.evidenceState === 'Inconclusive') inconclusive++;
  }
  return { supported, rejected, inconclusive, other: rows.length - supported - rejected - inconclusive };
}

/** A month key `YYYY-MM` as a short column header ("Jan 24"). */
export function monthShort(key: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return key;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(m[2]) - 1] ?? m[2]} ${m[1].slice(2)}`;
}

/** The readable label of an exposure producer / actor / purpose enum (raw name kept only as a tooltip). */
export function enumWords(v: string | null | undefined): string {
  if (!v) return NOT_SENT;
  return v
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/ ([A-Z])(?=[a-z])/g, (_m, c: string) => ` ${c.toLowerCase()}`);
}

/** Re-export for templates that only need the evidence chip. */
export function evidenceChip(state: string | null | undefined): RkState {
  return riState('evidence', state);
}
