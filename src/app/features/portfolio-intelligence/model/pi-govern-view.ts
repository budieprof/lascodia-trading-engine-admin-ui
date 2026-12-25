/**
 * PI-6 Govern — presentation helpers for the kit pages (research kit v2 migration). Pure (specs drive them). Nothing here
 * decides a governed action: the tighten-only check stays `ceilingProblems` (pi-govern), the engine decides every write.
 * Every figure carries its unit; unknown is "unknown" / "not reported", never 0; a multiplier outside [0, 1] is FLAGGED,
 * never clamped.
 */
import type { EChartsOption } from 'echarts';

import { spaced, type RkState, type RkTone } from '@shared/components/research-kit';

import type { AuthorityBarValue, AuthorityLevel } from '../types/pi-observe.types';
import type { FailureResponse, PortfolioApplication } from '../types/pi-govern.types';
import { LEVELS } from './pi-govern';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** The application / attempt statuses as kit states (glyph + word + tone). Applied = the live change: `bad` tone. */
export function applicationState(status: string | null | undefined): RkState {
  switch (status) {
    case 'Applied':
      return { tone: 'bad', label: 'Applied', hint: 'In effect on the live account.' };
    case 'Proposed':
      return { tone: 'info', label: 'Proposed', hint: 'Not applied yet: rechecked at apply time.' };
    case 'Refused':
      return { tone: 'warn', label: 'Refused', hint: 'Nothing was changed.' };
    case 'Revoked':
    case 'Reverted':
      return { tone: 'neutral', label: status };
    case 'Expired':
    case 'Superseded':
      return { tone: 'neutral', label: status };
    default:
      return { tone: 'neutral', label: status ? spaced(status) : 'Unknown' };
  }
}

/** An attempt outcome as a kit state. */
export function attemptState(outcome: string | null | undefined): RkState {
  switch (outcome) {
    case 'Applied':
      return { tone: 'bad', label: 'Applied', hint: 'Changed the live account’s allocation.' };
    case 'Reverted':
      return { tone: 'ok', label: 'Reverted' };
    case 'Recovered':
    case 'Proposed':
      return { tone: 'info', label: outcome };
    case 'Deferred':
      return { tone: 'warn', label: 'Deferred' };
    case 'Refused':
    case 'Failed':
      return { tone: 'warn', label: outcome, hint: 'Nothing was changed by this attempt.' };
    default:
      return { tone: 'neutral', label: outcome ? spaced(outcome) : 'Unknown' };
  }
}

/** "Apply" / "Revert ↺ #81" — what a row does, in words, with the application it reverts. */
export function applicationKindText(
  a: Pick<PortfolioApplication, 'kind' | 'revertsApplicationId'>,
): string {
  if (a.kind === 'Revert')
    return a.revertsApplicationId ? `Revert ↺ #${a.revertsApplicationId}` : 'Revert ↺';
  return a.kind === 'Apply' ? 'Apply' : spaced(String(a.kind ?? '—'));
}

/** A failure kind in words ("None" = no failure). */
export function failureKindText(k: string | null | undefined): string {
  if (!k || k === 'None') return 'none';
  return spaced(k);
}

/** "x of y capacity (z %)" — a claim with its capacity and share; unknown when either is missing. */
export function claimOfCapacity(
  claimed: number | null | undefined,
  capacity: number | null | undefined,
): string {
  if (
    claimed == null ||
    capacity == null ||
    !Number.isFinite(claimed) ||
    !Number.isFinite(capacity)
  )
    return 'unknown';
  const share = capacity > 0 ? ` (${((claimed / capacity) * 100).toFixed(1)} %)` : '';
  return `${claimed.toFixed(4)} of ${capacity.toFixed(4)} capacity${share}`;
}

/** Share 0..1 of a claim (for a bar); null when it cannot be computed. Never clamped above 1: the caller flags it. */
export function claimShare(
  claimed: number | null | undefined,
  capacity: number | null | undefined,
): number | null {
  if (claimed == null || capacity == null || !(capacity > 0)) return null;
  return claimed / capacity;
}

/** A multiplier's position on the FIXED 0–1 scale as a percentage width for a bar (0..100), plus the flag. */
export function multiplierBar(
  v: number | null | undefined,
): { width: number; outOfRange: boolean } | null {
  if (v == null || !Number.isFinite(v)) return null;
  const outOfRange = v < 0 || v > 1;
  return { width: Math.max(0, Math.min(1, v)) * 100, outOfRange };
}

// ── Authority ──

export interface LadderRung {
  level: AuthorityLevel;
  /** What the level allows, in words. */
  meaning: string;
  earned: boolean;
  inForce: boolean;
  platformMax: boolean;
  /** Above the ceiling in force: cannot be held whatever is earned. */
  blocked: boolean;
}

const LEVEL_MEANING: Record<AuthorityLevel, string> = {
  P0: 'Observe only',
  P1: 'Decisions recorded and scored',
  P2: 'Shadow disposition (nothing applied)',
  P3: 'Changes may be applied to live accounts',
};

/** The P0–P3 ladder with the earned level, the ceiling in force and the platform maximum marked (unknown = unmarked). */
export function levelLadder(
  earned: string | null | undefined,
  inForce: string | null | undefined,
  platformMax: string | null | undefined,
): LadderRung[] {
  const cap = LEVELS.indexOf(String(inForce ?? '') as AuthorityLevel);
  return LEVELS.map((l, i) => ({
    level: l,
    meaning: LEVEL_MEANING[l],
    earned: earned === l,
    inForce: inForce === l,
    platformMax: platformMax === l,
    blocked: cap >= 0 && i > cap,
  }));
}

/**
 * The levels the tighten control may OFFER: strictly below the ceiling in force. Unreadable ceiling → none (the control is
 * disabled with the reason). This only narrows the picker; `ceilingProblems` still checks before the dialog opens.
 */
export function tightenOptions(inForce: string | null | undefined): AuthorityLevel[] {
  const cur = LEVELS.indexOf(String(inForce ?? '') as AuthorityLevel);
  return cur < 0 ? [] : LEVELS.slice(0, cur);
}

/** The reason the tighten control is disabled, or null when it may be used. */
export function tightenDisabledReason(inForce: string | null | undefined): string | null {
  const cur = LEVELS.indexOf(String(inForce ?? '') as AuthorityLevel);
  if (cur < 0)
    return 'The ceiling in force could not be read: nothing can be tightened until it is.';
  if (cur === 0) return 'The ceiling in force is already P0: there is no lower level.';
  return null;
}

/** A bar's unit in words; `accountCurrency` becomes the account's currency when known. */
export function unitText(unit: string | null | undefined, currency: string | null = null): string {
  if (!unit) return '';
  if (unit === 'accountCurrency') return currency ?? 'account currency';
  return unit.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/**
 * Progress of a bar toward its requirement for a ≥ / > comparator (0..1, capped at 1 for the bar's width — the text keeps the
 * real figure); null for a ≤ / == comparator or a missing number (no meaningful bar: the text says it).
 */
export function barProgress(b: AuthorityBarValue): number | null {
  if (b.current === null || b.required === null) return null;
  if (b.comparator !== '>=' && b.comparator !== '>') return null;
  if (b.required <= 0) return b.met ? 1 : 0;
  return Math.max(0, Math.min(1, b.current / b.required));
}

/** The requirement state of a criterion row (met / open), or triggered for a fired demotion. */
export function criterionState(met: boolean, demotion = false): RkState {
  if (demotion)
    return met ? { tone: 'bad', label: 'Triggered' } : { tone: 'ok', label: 'Not triggered' };
  return met ? { tone: 'ok', label: 'Met' } : { tone: 'warn', label: 'Not met' };
}

// ── Failure behaviours ──

export interface FailureGroup {
  outcome: string;
  tone: RkTone;
  rows: FailureResponse[];
}

/** The catalogue grouped by outcome, in the engine's order of first appearance (never re-ranked). */
export function failureGroups(rows: readonly FailureResponse[]): FailureGroup[] {
  const groups: FailureGroup[] = [];
  for (const r of rows) {
    const key = String(r.outcome ?? '—');
    let g = groups.find((x) => x.outcome === key);
    if (!g) {
      g = { outcome: key, tone: attemptState(key).tone, rows: [] };
      groups.push(g);
    }
    g.rows.push(r);
  }
  return groups;
}

// ── Reconciliation (a stored JSON document) ──

export interface DocFacts {
  /** Scalar top-level fields as labelled facts. */
  facts: { label: string; value: string; key: string }[];
  /** Nested fields kept verbatim for the "raw engine record" expander. */
  nested: { key: string; json: string }[];
}

/** A stored document as typed facts (scalars, labelled in words) and its nested parts kept raw — never a JSON cell. */
export function docFacts(v: unknown): DocFacts {
  if (!isObj(v)) return { facts: [], nested: [] };
  const facts: DocFacts['facts'] = [];
  const nested: DocFacts['nested'] = [];
  for (const [key, x] of Object.entries(v)) {
    if (x === null || x === undefined)
      facts.push({ key, label: spaced(key), value: 'not recorded' });
    else if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean')
      facts.push({
        key,
        label: spaced(key),
        value: typeof x === 'boolean' ? (x ? 'yes' : 'no') : String(x),
      });
    else nested.push({ key, json: JSON.stringify(x, null, 2) });
  }
  return { facts, nested };
}

// ── The earned level over evaluations (a step chart; the rows the engine sent, oldest first) ──

export interface LevelPoint {
  at: string;
  level: string;
}

/**
 * An ECharts option for the earned level over evaluations: a step line on a P0–P3 category axis, oldest first (the
 * engine sends newest first). Only the evaluations given (one page) are drawn — the caller says "over the n shown".
 */
export function levelHistoryOption(points: readonly LevelPoint[]): EChartsOption {
  const ordered = [...points].reverse();
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    grid: { left: 36, right: 12, top: 12, bottom: 28, containLabel: false },
    xAxis: {
      type: 'category',
      data: ordered.map((p) => p.at.slice(0, 10)),
      boundaryGap: false,
    },
    yAxis: { type: 'category', data: [...LEVELS] },
    series: [
      {
        name: 'Earned level',
        type: 'line',
        step: 'end',
        showSymbol: true,
        symbolSize: 6,
        data: ordered.map((p) => (LEVELS.includes(p.level as AuthorityLevel) ? p.level : null)),
      },
    ],
  } as EChartsOption;
}

/** PI-6 wording for a route this engine does not serve yet (the shared message names PI-2 comparisons). */
export const GOVERN_NOT_SERVED =
  'This engine does not serve governed application (PI-6) yet. The view appears here on its own as soon as it does — nothing to do.';

/** A read state with the page's own "not available yet" sentence (every other state unchanged). */
export function withUnavailableText<T extends { status: string; message: string | null }>(
  s: T,
  text: string = GOVERN_NOT_SERVED,
): T {
  return s.status === 'unavailable' ? ({ ...s, message: text } as T) : s;
}
