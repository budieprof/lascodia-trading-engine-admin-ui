/**
 * Display words for the decision-benchmark pages (benchmark, benchmark/runs/:id). Pure: `ri-view-benchmark.spec.ts`.
 * The engine sends enum NAMES (`Offline`, `RelatedWork`, `MisleadingTitle`); these read them as words and never invent
 * a figure: a run without a completion time has no duration ("still running"), a missing rate is "rate not recorded".
 */
import { duration, type RkState } from '@shared/components/research-kit';

import type { ResearchBenchmarkRun } from '../types/ri-judgment.types';
import { riState } from './ri-states';

const VARIANT_WORDS: Record<string, string> = {
  Paraphrase: 'Paraphrase',
  RenamedFeatures: 'Renamed features',
  MisleadingTitle: 'Misleading title',
  DifferentTarget: 'Different target',
  RestrictedExactMatch: 'Restricted exact match',
  NoMatchControl: 'No-match control',
};

/** "MisleadingTitle" → "Misleading title" (unknown names are kept as sent). */
export function variantWords(v: string): string {
  return VARIANT_WORDS[v] ?? v;
}

/** The run's mode as words (DTO names `Offline` / `RealModel`, command words `offline` / `realModel`). */
export function modeWords(m: string | null | undefined): string {
  switch ((m ?? '').toLowerCase()) {
    case 'offline':
      return 'Offline (recorded)';
    case 'realmodel':
      return 'Real model (sealed)';
    default:
      return m ?? '—';
  }
}

/** The retrieval under test as words. */
export function retrievalWords(r: string | null | undefined): string {
  switch ((r ?? '').toLowerCase()) {
    case 'relatedwork':
      return 'Related work (RI-8)';
    case 'memorysearch':
      return 'Memory search (A2 baseline)';
    default:
      return r ?? '—';
  }
}

/** Start → completion as a duration; null while running (never 0). */
export function runDuration(
  r: Pick<ResearchBenchmarkRun, 'startedAtUtc' | 'completedAtUtc'>,
): string | null {
  if (!r.completedAtUtc) return null;
  const s = (new Date(r.completedAtUtc).getTime() - new Date(r.startedAtUtc).getTime()) / 1000;
  return Number.isFinite(s) && s >= 0 ? duration(s) : null;
}

/** The run's state chip (the kit vocabulary). */
export function runState(status: string): RkState {
  return riState('benchmarkRun', status);
}

/** Exit criteria as a chip: met / not met (a run still running has not met them yet). */
export function exitState(r: Pick<ResearchBenchmarkRun, 'exitCriteriaMet' | 'status'>): RkState {
  if (r.exitCriteriaMet) return { tone: 'ok', label: 'Exit criteria met' };
  if (r.status === 'Running') return { tone: 'neutral', label: 'Exit criteria: not yet scored' };
  return { tone: 'warn', label: 'Exit criteria not met' };
}

/** The top-five rate of a run as a 0–100 figure for the trend bars; null when the engine sent no rate. */
export function topFivePct(r: Pick<ResearchBenchmarkRun, 'metrics'>): number | null {
  const v = r.metrics?.topFiveRate;
  return v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1000) / 10;
}

/** The exit bar's top-five threshold — a PLAN DEFAULT (engine exit criteria: top five ≥ 90 %, no merge, no disclosure). */
export const TOP_FIVE_BAR_PCT = 90;
