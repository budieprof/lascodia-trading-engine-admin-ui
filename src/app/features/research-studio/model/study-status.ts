/**
 * Status display (plan §9 console "Status"): clearly distinguish preview, historical, sealed test, shadow,
 * paper and active release; show stale, unavailable and missing-data states separately from a negative
 * prediction. One vocabulary for every place a number is shown, so a probability is never read out of context.
 */
import type { ReleaseStatus, ResearchModelScore, ResearchStudyRun } from '../research-studio.types';
import type { ScoreRecord } from '../types/deploy.types';

export type EvidenceStage =
  | 'preview'
  | 'historical'
  | 'sealedTest'
  | 'shadow'
  | 'paper'
  | 'activeRelease'
  | 'releaseCandidate'
  | 'releaseEnded';

export interface StageInfo {
  label: string;
  description: string;
  tone: 'neutral' | 'info' | 'caution' | 'live' | 'ended';
}

export const STAGE_INFO: Record<EvidenceStage, StageInfo> = {
  preview: {
    label: 'Preview',
    description:
      'Features and target on a bounded development window. Nothing is fitted; no probability exists.',
    tone: 'neutral',
  },
  historical: {
    label: 'Historical (development)',
    description:
      'Out-of-sample scores of chronological development folds. Selection on these is exploratory.',
    tone: 'info',
  },
  sealedTest: {
    label: 'Sealed test (holdout)',
    description:
      'The single final evaluation on the reserved dates. Spent once for the whole study family.',
    tone: 'caution',
  },
  releaseCandidate: {
    label: 'Release candidate',
    description: 'A frozen refit being built or validated; nothing reads it yet.',
    tone: 'info',
  },
  shadow: {
    label: 'Shadow',
    description: 'Scores live decisions for the record only; no strategy reads them.',
    tone: 'info',
  },
  paper: {
    label: 'Paper',
    description: 'Paper sessions of strategies calling the alias read it; live sessions do not.',
    tone: 'caution',
  },
  activeRelease: {
    label: 'Active release',
    description: 'Paper and live sessions of strategies calling the alias read this bundle.',
    tone: 'live',
  },
  releaseEnded: {
    label: 'Ended release',
    description: 'Superseded, rolled back, withdrawn or rejected: no session reads it.',
    tone: 'ended',
  },
};

export function runStage(run: Pick<ResearchStudyRun, 'kind'>): EvidenceStage {
  return run.kind === 'FinalEvaluation' ? 'sealedTest' : 'historical';
}

/**
 * Re-review B7: the release status badge and the evidence-stage chip said the same word side by side ("Shadow Shadow").
 * The chip is shown only when it adds something (Building → "Release candidate", Released → "Active release", …).
 */
export function releaseStageChipNeeded(status: ReleaseStatus | string): boolean {
  return STAGE_INFO[releaseStage(status)].label.toLowerCase() !== status.toLowerCase();
}

export function releaseStage(status: ReleaseStatus | string): EvidenceStage {
  switch (status) {
    case 'Building':
    case 'Validated':
      return 'releaseCandidate';
    case 'Shadow':
      return 'shadow';
    case 'Paper':
      return 'paper';
    case 'Released':
      return 'activeRelease';
    default:
      return 'releaseEnded';
  }
}

export type ScoreState =
  'scored' | 'stale' | 'missingData' | 'warmingUp' | 'barGap' | 'unavailable' | 'pending';

export interface ScoreReading {
  state: ScoreState;
  label: string;
  detail: string;
  /** Always the engine's own quality flags (W11c: release scores and decision records both carry them). */
  source: 'engine';
  /** Every engine flag on the score (a score can be late AND have a gap). */
  flags: string[];
}

export const SCORE_STATE_LABEL: Record<ScoreState, string> = {
  scored: 'Scored',
  stale: 'Stale',
  missingData: 'Missing data',
  warmingUp: 'Insufficient history',
  barGap: 'Bar gap',
  unavailable: 'Unavailable',
  pending: 'Not resolved yet',
};

/** Engine score quality flags (`ResearchModelScore.QualityFlags`) → the one state shown, most severe first. */
export const QUALITY_FLAG_STATE: Readonly<Record<string, { state: ScoreState; detail: string }>> = {
  FeatureNa: {
    state: 'missingData',
    detail: 'A feature input was na at the decision: no probability is used.',
  },
  ShortHistory: {
    state: 'warmingUp',
    detail: 'The release had less history than its feature program needs (window not filled).',
  },
  BarGap: {
    state: 'barGap',
    detail: 'A bar was missing before the decision: the inputs span a gap.',
  },
  Late: {
    state: 'stale',
    detail: 'Recorded after the decision expired (the next bar’s close): na for any live decision.',
  },
};
const FLAG_ORDER = ['FeatureNa', 'ShortHistory', 'BarGap', 'Late'] as const;

/**
 * Reads engine quality flags (an EMPTY list is the engine saying "no quality problem"). The console never infers a
 * state from timings or reason text any more: the engine flags every recorded score (W11c).
 */
export function readQualityFlags(
  flags: readonly string[] | null | undefined,
  calibrated: number | null,
  abstainReason?: string | null,
): ScoreReading {
  const list = [...(flags ?? [])];
  const first = FLAG_ORDER.find((f) => list.includes(f));
  const unknown = list.filter((f) => !(f in QUALITY_FLAG_STATE));
  if (first) {
    const q = QUALITY_FLAG_STATE[first];
    const extra = list.filter((f) => f !== first);
    const reason = abstainReason?.trim();
    return {
      state: q.state,
      label: SCORE_STATE_LABEL[q.state],
      detail: [
        q.detail,
        reason ? `Engine: ${reason}` : '',
        extra.length ? `Also flagged: ${extra.join(', ')}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      source: 'engine',
      flags: list,
    };
  }
  if (calibrated == null || abstainReason?.trim())
    return {
      state: 'unavailable',
      label: SCORE_STATE_LABEL.unavailable,
      detail: abstainReason?.trim() || 'No probability was recorded for this decision.',
      source: 'engine',
      flags: list,
    };
  return {
    state: 'scored',
    label: SCORE_STATE_LABEL.scored,
    detail: `Probability ${calibrated.toFixed(4)}.${unknown.length ? ` Flags: ${unknown.join(', ')}.` : ''}`,
    source: 'engine',
    flags: list,
  };
}

/** A binding decision's score record: engine flags only (the record always carries them). */
export function readScoreRecord(
  r: Pick<ScoreRecord, 'qualityFlags' | 'calibrated' | 'abstainReason'>,
): ScoreReading {
  return readQualityFlags(r.qualityFlags, r.calibrated, r.abstainReason);
}

/**
 * How to read one recorded release score: the engine's quality flags decide the state. An abstention is never shown as
 * a low probability — missing data, insufficient history, a bar gap and a late score are their own states.
 */
export function readScore(s: ResearchModelScore): ScoreReading {
  return readQualityFlags(s.qualityFlags, s.calibrated, s.abstainReason);
}

export function formatDelay(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  if (ms < 86_400_000) return `${(ms / 3_600_000).toFixed(1)} h`;
  return `${(ms / 86_400_000).toFixed(1)} d`;
}

/** Whether a probability should be read as a positive or a NEGATIVE prediction at a threshold (vs no prediction). */
export function predictionSign(
  calibrated: number | null,
  threshold: number,
): 'positive' | 'negative' | 'none' {
  if (calibrated == null) return 'none';
  return calibrated >= threshold ? 'positive' : 'negative';
}

export type PreviewState = 'none' | 'loading' | 'current' | 'stale' | 'unavailable' | 'noData';

export interface PreviewReading {
  state: PreviewState;
  label: string;
  detail: string;
}

/** The chart's state: current, stale (the draft changed since), unavailable (errors), or no data in range. */
export function readPreview(
  p: {
    valid: boolean;
    times: readonly string[];
    note: string | null;
    diagnostics: readonly { severity: string; message: string }[];
  } | null,
  opts: { loading: boolean; stale: boolean },
): PreviewReading {
  if (opts.loading && !p) return { state: 'loading', label: 'Running preview…', detail: '' };
  if (!p)
    return {
      state: 'none',
      label: 'No preview yet',
      detail: 'Run a preview to see the features and the target on development data.',
    };
  const errors = p.diagnostics.filter((d) => d.severity === 'Error');
  if (!p.times.length && errors.length)
    return {
      state: 'unavailable',
      label: 'Preview unavailable',
      detail: errors.map((e) => e.message).join(' '),
    };
  if (!p.times.length)
    return {
      state: 'noData',
      label: 'No data in range',
      detail: p.note ?? 'No closed candles are stored for this window.',
    };
  if (opts.stale)
    return {
      state: 'stale',
      label: 'Stale',
      detail:
        'The draft changed since this preview; the chart shows the previous version until the new one arrives.',
    };
  return { state: 'current', label: 'Current', detail: p.note ?? '' };
}
