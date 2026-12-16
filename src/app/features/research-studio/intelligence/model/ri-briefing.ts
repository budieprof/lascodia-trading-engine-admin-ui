/**
 * Pure decisions of the Briefing, Investigation, Performance and Autonomous-deployment views (specs drive them
 * directly). Nothing here talks to the engine.
 */
import {
  INVESTIGATION_STAGES,
  type ResearchAutonomyChange,
  type ResearchBriefing,
  type ResearchForecast,
} from '../types/ri.types';
import { compactNumber, formatSeconds, levelIndex, type Tone } from './ri-logic';

/** `byStage` counts in the loop's own stage order (unknown stages after, alphabetically); zero stages dropped. */
export function stageEntries(
  byStage: Record<string, number> | null | undefined,
): { stage: string; count: number }[] {
  const entries = Object.entries(byStage ?? {}).filter(([, n]) => typeof n === 'number' && n > 0);
  const order = (s: string) => {
    const i = (INVESTIGATION_STAGES as readonly string[]).indexOf(s);
    return i < 0 ? 999 : i;
  };
  return entries
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([stage, count]) => ({ stage, count }));
}

/** Readable stage name (`AwaitingAutonomy` → "Awaiting autonomy"). */
export function humanize(name: string | null | undefined): string {
  if (!name) return '—';
  const s = name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface BriefingHeadline {
  tone: Tone;
  text: string;
}

/** One sentence for a briefing's state: requested / failed / nothing material / n items, and whether it was read. */
export function briefingHeadline(b: ResearchBriefing): BriefingHeadline {
  if (b.status === 'Requested')
    return { tone: 'info', text: 'Requested — the Briefing agent is building it.' };
  if (b.status === 'Failed')
    return {
      tone: 'bad',
      text: `The briefing could not be built${b.failureReason ? `: ${b.failureReason}` : '.'}`,
    };
  if (b.nothingMaterial)
    return {
      tone: 'muted',
      text: 'Nothing material changed in this period. Research ran as usual; nothing needs a look.',
    };
  return { tone: 'ok', text: `${b.itemCount} item${b.itemCount === 1 ? '' : 's'} in this period.` };
}

/** Autonomy changes that matter to deployment: every demotion, and every promotion to or demotion from L4. */
export function deploymentAutonomyChanges(
  changes: readonly ResearchAutonomyChange[],
): ResearchAutonomyChange[] {
  const l4 = levelIndex('L4');
  return changes
    .filter(
      (c) => c.kind === 'Demoted' || levelIndex(c.toLevel) === l4 || levelIndex(c.fromLevel) === l4,
    )
    .slice()
    .sort((a, b) => b.atUtc.localeCompare(a.atUtc) || b.id - a.id);
}

export interface ForecastRow {
  id: number;
  investigationId: number;
  rank: string;
  compute: string;
  tokens: string;
  buckets: string;
  decisionChange: string;
  scored: boolean;
  error: string;
}

const pair = (forecast: string, actual: string | null) =>
  actual === null ? `${forecast} (not scored yet)` : `${forecast} → ${actual}`;

/** A Director forecast against what happened (actuals arrive when it is scored). */
export function forecastRow(f: ResearchForecast): ForecastRow {
  const scored = f.scoredAtUtc !== null;
  return {
    id: f.id,
    investigationId: f.investigationId,
    rank: f.rank === null ? '—' : `#${f.rank}${f.exploration ? ' (exploration)' : ''}`,
    compute: pair(
      formatSeconds(f.forecastComputeSeconds),
      f.actualComputeSeconds === null ? null : formatSeconds(f.actualComputeSeconds),
    ),
    tokens: pair(
      compactNumber(f.forecastLlmTokens),
      f.actualLlmTokens === null ? null : compactNumber(f.actualLlmTokens),
    ),
    buckets: pair(
      String(f.forecastExposureBuckets),
      f.actualExposureBuckets === null ? null : String(f.actualExposureBuckets),
    ),
    decisionChange: pair(
      `${Math.round(f.forecastDecisionChangeProbability * 100)} %`,
      f.decisionChanged === null ? null : f.decisionChanged ? 'changed' : 'unchanged',
    ),
    scored,
    error: scored
      ? `log error ${f.computeLogError?.toFixed(3) ?? '—'}, Brier ${f.decisionBrier?.toFixed(3) ?? '—'}`
      : '—',
  };
}

/** Investigation fields that are JSON nodes (competing explanations, stop rule) as readable lines. */
export function jsonLines(v: unknown): string[] {
  if (v === null || v === undefined) return [];
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x)));
  if (typeof v === 'string') return v.trim() ? [v] : [];
  if (typeof v === 'object')
    return Object.entries(v as Record<string, unknown>).map(
      ([k, x]) => `${k}: ${typeof x === 'string' ? x : JSON.stringify(x)}`,
    );
  return [String(v)];
}

/** The total page count of a pager (at least 1). */
export function pageCount(total: number | null | undefined, size: number): number {
  return Math.max(1, Math.ceil((total ?? 0) / Math.max(1, size)));
}
