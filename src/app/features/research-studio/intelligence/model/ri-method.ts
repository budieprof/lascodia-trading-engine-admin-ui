/**
 * RI-11 method learning and RI-12 decision boundary — pure (specs drive them). The engine computes every number; the console
 * presents them: a Missing forecast is never 0, coverage and Brier are shown with their denominators, the deterministic
 * ranking's selection probability (1 / 0) is stated, and a boundary's six checks are shown in the engine's order with the
 * one that stopped the step.
 */
import type {
  BoundaryCheck,
  CalibrationBand,
  ForecastKindView,
  RegisterComparison,
  ResearchForecastScore,
  ResearchMethodFollowUp,
  ScorecardDocument,
} from '../types/ri-method.types';
import { BOUNDARY_CHECKS } from '../types/ri-method.types';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

/** Words for an enum name: `MethodChosen` → "method chosen". */
export function words(name: string | null | undefined): string {
  if (!name) return '—';
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
}

export function pct(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined || !Number.isFinite(v)
    ? '—'
    : `${(v * 100).toFixed(digits)} %`;
}

export function num(v: number | null | undefined, digits = 4): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}

export const FORECAST_LABEL: Record<string, string> = {
  DecisionChange: 'Decision change',
  Resolution: 'Resolution within the horizon',
  Durability: 'Durability of the answer',
};

export const PHASE_TONE: Record<string, Tone> = {
  Registered: 'info',
  Shadow: 'info',
  VolumeStated: 'info',
  Prospective: 'warn',
  Replication: 'warn',
  Concluded: 'muted',
};

export const CONCLUSION_TONE: Record<string, Tone> = {
  None: 'muted',
  Adopted: 'ok',
  Retained: 'info',
  StoppedForHarm: 'bad',
  Invalidated: 'bad',
};

export const FOLLOW_UP_TONE: Record<string, Tone> = {
  FirstEvidence: 'info',
  Changed: 'info',
  UncertaintyResolved: 'ok',
  Survived: 'ok',
  Overturned: 'bad',
  Invalidated: 'bad',
  Missing: 'warn',
};

export const BOUNDARY_OUTCOME_TONE: Record<string, Tone> = {
  Crossed: 'ok',
  Stopped: 'bad',
  Replayed: 'info',
};

/** A forecast score's value, in words: Missing / Ineligible are named, never shown as 0. */
export function scoreText(s: Pick<ResearchForecastScore, 'status' | 'brier' | 'reason'>): string {
  if (s.status === 'Scored') return `Brier ${num(s.brier)}`;
  return `${words(String(s.status))} — ${s.reason || 'no reason recorded'}`;
}

/** Skill against the prequential base rate: positive = better than the base rate. */
export function skillTone(skill: number | null | undefined): Tone {
  if (skill === null || skill === undefined) return 'muted';
  return skill > 0 ? 'ok' : skill < 0 ? 'bad' : 'warn';
}

/** Calibration bands that hold forecasts (empty bands are dropped), in band order. */
export function usedBands(view: Pick<ForecastKindView, 'calibration'>): CalibrationBand[] {
  return [...(view.calibration ?? [])].filter((b) => b.n > 0).sort((a, b) => a.band - b.band);
}

/** The Missing reasons of a forecast kind, most frequent first. */
export function missingReasons(
  view: Pick<ForecastKindView, 'missingReasons'>,
): { reason: string; count: number }[] {
  return Object.entries(view.missingReasons ?? {})
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

/** The follow-ups of a decision with their Missing reasons apart. */
export function followUpSplit(rows: readonly ResearchMethodFollowUp[]): {
  observed: ResearchMethodFollowUp[];
  missing: ResearchMethodFollowUp[];
} {
  return {
    observed: rows.filter((r) => r.kind !== 'Missing'),
    missing: rows.filter((r) => r.kind === 'Missing'),
  };
}

/** The scorecard's breakdown groups by dimension. */
export const BREAKDOWNS: { key: 'byFamily' | 'byMarket' | 'byMethod'; label: string }[] = [
  { key: 'byFamily', label: 'By family' },
  { key: 'byMarket', label: 'By market' },
  { key: 'byMethod', label: 'By method' },
];

/** Decisions by kind, in the engine's order, zero kinds dropped. */
export function decisionsByKind(
  doc: Pick<ScorecardDocument, 'decisionsByKind'>,
): { kind: string; count: number }[] {
  return Object.entries(doc.decisionsByKind ?? {})
    .filter(([, n]) => n > 0)
    .map(([kind, count]) => ({ kind, count }));
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** A free-form engine document (alternatives, context, registration, volume statement…) as key → text rows. */
export function rowsOf(v: unknown): { key: string; value: string }[] {
  if (Array.isArray(v))
    return v.map((x, i) => ({
      key: String(i + 1),
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  if (isObj(v))
    return Object.entries(v).map(([key, x]) => ({
      key,
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  return [];
}

/** An assignment's per-arm probabilities (`{Incumbent: 0.333, …}`), as logged. */
export function armProbabilities(v: unknown): { arm: string; p: number }[] {
  if (!isObj(v)) return [];
  return Object.entries(v)
    .filter(([, p]) => typeof p === 'number')
    .map(([arm, p]) => ({ arm, p: p as number }));
}

export const REGISTER_WORD = 'REGISTER';

export interface RegisterDraft {
  key: string;
  freshEvidenceAfterUtc: string;
}

/** MIRRORS `RegisterResearchPolicyComparisonCommandValidator` (the engine stays the authority). */
export function registerProblems(d: RegisterDraft): string[] {
  const p: string[] = [];
  const k = d.key.trim();
  if (k && (k.length > 64 || !/^[a-z0-9][a-z0-9-]*$/.test(k)))
    p.push('key: lower-case letters, digits and hyphens (≤ 64).');
  if (d.freshEvidenceAfterUtc.trim() && Number.isNaN(Date.parse(d.freshEvidenceAfterUtc.trim())))
    p.push('Fresh evidence after: a date and time (UTC).');
  return p;
}

export function registerBody(d: RegisterDraft, reason?: string): RegisterComparison {
  const k = d.key.trim();
  const f = d.freshEvidenceAfterUtc.trim();
  return {
    ...(reason !== undefined ? { reason: reason.trim() } : {}),
    key: k || null,
    freshEvidenceAfterUtc: f
      ? new Date(f.endsWith('Z') || /[+-]\d\d:\d\d$/.test(f) ? f : `${f}Z`).toISOString()
      : null,
  };
}

// ── RI-12 ──

export interface BoundaryCheckRow {
  name: string;
  /** passed | failed | not reached (after the first failure the engine stops checking). */
  state: 'passed' | 'failed' | 'not reached';
  detail: string;
  /** This check is the premise that stopped the step. */
  stopped: boolean;
}

/**
 * The six rechecks in the engine's order. A check the engine did not reach (it stops at the first failure) reads
 * "not reached", never passed; the stop check is flagged even when the engine's list is short or out of order.
 */
export function boundaryRows(b: Pick<BoundaryCheck, 'checks' | 'stopCheck'>): BoundaryCheckRow[] {
  const given = new Map<string, { passed: boolean; detail: string }>();
  if (Array.isArray(b.checks))
    for (const c of b.checks)
      if (isObj(c) && typeof c['name'] === 'string')
        given.set(c['name'] as string, {
          passed: c['passed'] === true,
          detail: typeof c['detail'] === 'string' ? (c['detail'] as string) : '',
        });
  const names = [
    ...BOUNDARY_CHECKS,
    ...[...given.keys()].filter((n) => !(BOUNDARY_CHECKS as readonly string[]).includes(n)),
  ];
  return names.map((name) => {
    const g = given.get(name);
    const stopped = b.stopCheck === name;
    return {
      name,
      state: stopped ? 'failed' : g ? (g.passed ? 'passed' : 'failed') : 'not reached',
      detail: g?.detail ?? '',
      stopped,
    };
  });
}

/** One line for a boundary check row. */
export function boundaryVerdict(
  b: Pick<BoundaryCheck, 'outcome' | 'stopCheck' | 'reason'>,
): string {
  switch (b.outcome) {
    case 'Crossed':
      return 'Crossed: every premise held; the irreversible step ran once.';
    case 'Replayed':
      return 'Replayed: the same run asked again; answered from the record, nothing new happened.';
    case 'Stopped':
      return `Stopped at ${b.stopCheck ?? 'a check'}: ${b.reason ?? 'a premise changed'} — nothing irreversible ran.`;
    default:
      return String(b.outcome);
  }
}

/**
 * What a boundary check's strategy link may claim. Only a CROSSED handoff created the strategy (as a Paused draft, the
 * RI-7 rule) — any other boundary / outcome only names it. The check never knows the strategy's CURRENT state: the label
 * says "created as", never "is".
 */
export function boundaryStrategyNote(b: {
  boundary: string;
  outcome: string;
  strategyId: number | null;
}): string | null {
  if (b.strategyId == null) return null;
  return b.boundary === 'Handoff' && b.outcome === 'Crossed'
    ? 'created as a Paused draft by this handoff'
    : null;
}
