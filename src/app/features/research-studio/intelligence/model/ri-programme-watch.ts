/**
 * A programme's event watches (engine B1 `ResearchProgrammeWatch`, FR-13), pure: parse the engine's `watchesJson`, the
 * editable form rows, their validation and serialisation back to the `SaveResearchProgrammeCommand.watches` body, and a
 * one-line description for tables. Specs drive it directly.
 */
import { TRIGGER_KINDS, type ProgrammeWatch, type ResearchProgramme } from '../types/ri.types';
import { parseJson, splitIds, splitList } from './ri-logic';

export const WATCH_SOURCES = ['studyRun', 'backtest', 'externalTrial'] as const;
export type WatchSource = (typeof WATCH_SOURCES)[number];

export const WATCH_SOURCE_TEXT: Record<WatchSource, string> = {
  studyRun: 'Studio runs',
  backtest: 'Backtests',
  externalTrial: 'Registered external trials',
};

/** One editable watch (text fields as typed). */
export interface WatchRow {
  kind: string;
  symbols: string;
  timeframe: string;
  family: string;
  studyIds: string;
  strategyIds: string;
  sources: string[];
  everyHours: number | null;
  note: string;
}

function asStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
function asIds(v: unknown): number[] {
  return Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
}

/** The engine's `watchesJson` (camelCase or PascalCase keys) → watches; anything unparsable → []. */
export function parseWatches(json: string | null | undefined): ProgrammeWatch[] {
  const raw = parseJson<unknown>(json);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((w): w is Record<string, unknown> => !!w && typeof w === 'object')
    .map((w) => {
      const g = (k: string) => w[k] ?? w[k.charAt(0).toUpperCase() + k.slice(1)];
      const kind = g('kind');
      return {
        kind:
          typeof kind === 'string'
            ? kind
            : typeof kind === 'number'
              ? (TRIGGER_KINDS[kind] ?? String(kind))
              : 'Periodic',
        symbols: asStrings(g('symbols')),
        timeframe: typeof g('timeframe') === 'string' ? (g('timeframe') as string) : null,
        family: typeof g('family') === 'string' ? (g('family') as string) : null,
        studyIds: asIds(g('studyIds')),
        strategyIds: asIds(g('strategyIds')),
        sources: asStrings(g('sources')),
        everyHours: Number(g('everyHours')) || 0,
        note: typeof g('note') === 'string' ? (g('note') as string) : null,
      };
    });
}

export function blankRow(): WatchRow {
  return {
    kind: 'Periodic',
    symbols: '',
    timeframe: '',
    family: '',
    studyIds: '',
    strategyIds: '',
    sources: [],
    everyHours: 24,
    note: '',
  };
}

export function rowOf(w: ProgrammeWatch): WatchRow {
  return {
    kind: String(w.kind),
    symbols: (w.symbols ?? []).join(', '),
    timeframe: w.timeframe ?? '',
    family: w.family ?? '',
    studyIds: (w.studyIds ?? []).join(', '),
    strategyIds: (w.strategyIds ?? []).join(', '),
    sources: [...(w.sources ?? [])],
    everyHours: w.everyHours ?? 0,
    note: w.note ?? '',
  };
}

/** Rows → the request's watches (trimmed, symbols upper-cased, ids parsed; every hours only for Periodic). */
export function watchesOf(rows: readonly WatchRow[]): ProgrammeWatch[] {
  return rows.map((r) => ({
    kind: r.kind,
    symbols: splitList(r.symbols).map((s) => s.toUpperCase()),
    timeframe: r.timeframe.trim() || null,
    family: r.family.trim() || null,
    studyIds: splitIds(r.studyIds),
    strategyIds: splitIds(r.strategyIds),
    sources: WATCH_SOURCES.filter((s) => r.sources.includes(s)),
    everyHours: r.kind === 'Periodic' ? Math.max(0, Math.round(Number(r.everyHours) || 0)) : 0,
    note: r.note.trim() || null,
  }));
}

/** Problems with the rows (the request is not sent while any exists). */
export function watchProblems(rows: readonly WatchRow[]): string[] {
  const p: string[] = [];
  rows.forEach((r, i) => {
    const n = `Watch ${i + 1}`;
    if (!(TRIGGER_KINDS as readonly string[]).includes(r.kind))
      p.push(`${n}: choose a trigger kind.`);
    if (r.kind === 'Periodic') {
      const h = Number(r.everyHours);
      if (!Number.isInteger(h) || h < 1 || h > 8760)
        p.push(`${n}: a periodic watch fires every 1–8760 hours.`);
    }
    if (r.kind === 'NewEvidence' && !r.sources.length)
      p.push(`${n}: choose at least one evidence source.`);
    if (r.note.length > 500) p.push(`${n}: the note is longer than 500 characters.`);
  });
  return p;
}

/** Whether the edited rows differ from the stored watches (an edit then sends them; otherwise `watches: null`). */
export function watchesChanged(
  stored: readonly ProgrammeWatch[],
  rows: readonly WatchRow[],
): boolean {
  return JSON.stringify(watchesOf(stored.map(rowOf))) !== JSON.stringify(watchesOf(rows));
}

/** One line for a table: what it watches and how often. */
export function describeWatch(w: ProgrammeWatch): string {
  const parts: string[] = [];
  if (w.symbols?.length) parts.push(w.symbols.join(', '));
  if (w.timeframe) parts.push(w.timeframe);
  if (w.family) parts.push(w.family);
  if (w.studyIds?.length) parts.push(`studies ${w.studyIds.map((x) => `#${x}`).join(', ')}`);
  if (w.strategyIds?.length)
    parts.push(`strategies ${w.strategyIds.map((x) => `#${x}`).join(', ')}`);
  if (w.sources?.length)
    parts.push(`from ${w.sources.map((s) => WATCH_SOURCE_TEXT[s as WatchSource] ?? s).join(', ')}`);
  if (w.kind === 'Periodic' && w.everyHours) parts.push(`every ${w.everyHours} h`);
  return parts.join(' · ') || 'everything in scope';
}

function utc(iso: string): string {
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * A programme's life-cycle facts, one line each (B1): a person's pause (by whom, when) is distinct from idle dormancy
 * (a trigger wakes a dormant programme, never a paused one), then the last trigger and the last restart recovery.
 */
export function programmeState(
  p: Pick<
    ResearchProgramme,
    | 'status'
    | 'pausedAtUtc'
    | 'pausedBy'
    | 'dormantSinceUtc'
    | 'lastTriggeredAtUtc'
    | 'recoveredAtUtc'
  >,
): string[] {
  const out: string[] = [];
  if (p.pausedAtUtc)
    out.push(
      `Paused by ${p.pausedBy ?? 'a person'} at ${utc(p.pausedAtUtc)} — triggers do not wake it`,
    );
  else if (p.dormantSinceUtc)
    out.push(`Dormant (idle) since ${utc(p.dormantSinceUtc)} — a trigger wakes it`);
  if (p.lastTriggeredAtUtc) out.push(`Last triggered ${utc(p.lastTriggeredAtUtc)}`);
  else out.push('Never triggered');
  if (p.recoveredAtUtc) out.push(`Recovered after a restart at ${utc(p.recoveredAtUtc)}`);
  return out;
}
