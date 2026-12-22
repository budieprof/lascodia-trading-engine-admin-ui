/**
 * Related-record links for the RI redesign (brief §3.2–3.3): ONE resolver from an engine reference key (`finding:12`,
 * `critic-pass:4`, `decision:investigation:21`, `run#7`, …) or a `{kind, id}` pair to a console route, plus the trail
 * builder every detail page uses for its related-records trail. Unknown kinds stay text — a route is never guessed.
 * A link the engine WITHHELD is never resolved here: callers pass `withheld` and the chip reads "hidden from you or does
 * not exist". Pure: `ri-links.spec.ts` drives it.
 */
import type { RkCrumb } from '@shared/components/research-kit';

import { linkTarget, parseReference } from './ri-logic';
import { refRoute } from './ri-stopping';

export const INTEL = '/research-studio/intelligence';

export type RiRoute = (string | number)[];

/** Kinds the RI pages name, with the words a person reads ("critic-pass" → "Critic pass"). */
const KIND_WORDS: Record<string, string> = {
  finding: 'Finding',
  question: 'Question',
  mandate: 'Mandate',
  programme: 'Programme',
  run: 'Agent run',
  agentrun: 'Agent run',
  investigation: 'Investigation',
  study: 'Study',
  backtest: 'Backtest',
  strategy: 'Strategy',
  binding: 'Binding',
  proposal: 'Proposal',
  handoff: 'Handoff',
  confirmation: 'Confirmation',
  registration: 'Registration',
  descriptor: 'Descriptor',
  benchmarkrun: 'Benchmark run',
  design: 'Design record',
  stop: 'Stop',
  decision: 'Decision',
  critique: 'Critique',
  criticpass: 'Critic pass',
  criticresolution: 'Critique resolution',
  boundarycheck: 'Boundary check',
  comparison: 'Director comparison',
  scorecard: 'Published scorecard',
  methoddecision: 'Recorded decision',
  import: 'Import candidate',
  importcandidate: 'Import candidate',
  summary: 'Decision summary',
};

function norm(kind: string): string {
  return kind.toLowerCase().replace(/[-_\s]/g, '');
}

/** "critic-pass" → "Critic pass"; an unknown kind keeps its own spelling. */
export function kindWords(kind: string): string {
  return KIND_WORDS[norm(kind)] ?? kind;
}

/** The console route of a record by kind + id (null = the console has no page for it). */
export function riRoute(kind: string, id: number | string | null | undefined): RiRoute | null {
  if (id === null || id === undefined || id === '') return null;
  const k = norm(kind);
  switch (k) {
    case 'criticpass':
      return [INTEL, 'critic-passes', id];
    case 'criticresolution':
      return [INTEL, 'critic-resolutions', id];
    case 'boundarycheck':
      return [INTEL, 'boundary-checks', id];
    case 'comparison':
      return [INTEL, 'method', 'comparisons', id];
    case 'scorecard':
      return [INTEL, 'method', 'scorecards', id];
    case 'methoddecision':
      return [INTEL, 'method', 'decisions', id];
    case 'import':
    case 'importcandidate':
      return [INTEL, 'imports'];
    default:
      return linkTarget(k, id).route;
  }
}

/** Query params that make a list land on the record (lists without a detail route). */
export function riQuery(kind: string, id: number | string): Record<string, string | number> | null {
  switch (norm(kind)) {
    case 'registration':
      return { registration: id };
    case 'import':
    case 'importcandidate':
      return { candidate: id };
    case 'proposal':
      return { proposal: id };
    case 'handoff':
      return { handoff: id };
    case 'confirmation':
      return { confirmation: id };
    default:
      return null;
  }
}

export interface RiRef {
  /** Kind as read ("Finding"). */
  kind: string;
  /** "#12" or the subject key. */
  id: string;
  route: RiRoute | null;
  query: Record<string, string | number> | null;
}

/** An engine reference key → kind words + id + route. Handles `kind:id`, `kind#id`, `kind/id` and `decision:<subject>`. */
export function riRef(ref: string | null | undefined): RiRef | null {
  if (!ref) return null;
  const s = ref.trim();
  const d = /^decision:(.+)$/.exec(s);
  if (d) {
    return { kind: 'Decision', id: d[1], route: linkTarget('decision', d[1]).route, query: null };
  }
  const m = /^([A-Za-z][A-Za-z_-]*)[:#/](\d+)$/.exec(s);
  if (!m) {
    const r = refRoute(s);
    return r ? { kind: 'Record', id: s, route: r, query: null } : null;
  }
  const kind = m[1];
  const id = Number(m[2]);
  const route = riRoute(kind, id) ?? refRoute(s) ?? parseReference(s).route;
  return { kind: kindWords(kind), id: `#${id}`, route, query: riQuery(kind, id) };
}

/** One trail crumb for a related record the DTO names (null id = omitted). */
export function crumb(
  kind: string,
  id: number | string | null | undefined,
  opts: { label?: string; withheld?: boolean } = {},
): RkCrumb | null {
  if (opts.withheld) return { kind: kindWords(kind), label: '', withheld: true };
  if (id === null || id === undefined || id === '') return null;
  const route = riRoute(kind, id);
  return {
    kind: kindWords(kind),
    label: opts.label ?? `#${id}`,
    ...(route ? { route } : {}),
  };
}

/**
 * The related-records trail: "Research Intelligence › …related records… › this record". Null crumbs are dropped; the
 * last crumb (this page) is text with `aria-current="page"` (the shell does that for a crumb without a route).
 */
export function riTrail(
  related: readonly (RkCrumb | null | undefined)[],
  self: { kind: string; label: string },
): RkCrumb[] {
  const out: RkCrumb[] = [{ label: 'Research Intelligence', route: INTEL }];
  for (const c of related) if (c) out.push(c);
  out.push({ kind: kindWords(self.kind), label: self.label });
  return out;
}

/** A related-record row for the rail (`ri-rail`). */
export interface RiRelated {
  kind: string;
  label: string;
  route?: RiRoute | null;
  query?: Record<string, string | number> | null;
  /** The engine withheld it: "hidden from you or does not exist". */
  withheld?: boolean;
  /** Muted words after the link (role, relation). */
  aside?: string;
}

/** A rail row for a related record by kind + id (null id = omitted). */
export function related(
  kind: string,
  id: number | string | null | undefined,
  aside?: string,
  label?: string,
): RiRelated | null {
  if (id === null || id === undefined || id === '') return null;
  return {
    kind: kindWords(kind),
    label: label ?? `#${id}`,
    route: riRoute(kind, id),
    query: riQuery(kind, id),
    ...(aside ? { aside } : {}),
  };
}

/** Rows for the rail with the nulls dropped. */
export function relatedRows(rows: readonly (RiRelated | null | undefined)[]): RiRelated[] {
  return rows.filter((r): r is RiRelated => !!r);
}
