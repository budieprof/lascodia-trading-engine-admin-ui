/**
 * Status display (plan §9 console "Status"): clearly distinguish preview, historical, sealed test, shadow,
 * paper and active release; show stale, unavailable and missing-data states separately from a negative
 * prediction. One vocabulary for every place a number is shown, so a probability is never read out of context.
 */
import type { ReleaseStatus, ResearchModelScore, ResearchStudyRun } from '../research-studio.types';
import { TIMEFRAME_MS } from './bar-inspector';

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
  | 'scored'
  | 'stale'
  | 'missingData'
  | 'warmingUp'
  | 'unavailable'
  | 'pending';

export interface ScoreReading {
  state: ScoreState;
  label: string;
  detail: string;
}

export const SCORE_STATE_LABEL: Record<ScoreState, string> = {
  scored: 'Scored',
  stale: 'Stale',
  missingData: 'Missing data',
  warmingUp: 'Insufficient history',
  unavailable: 'Unavailable',
  pending: 'Not resolved yet',
};

/**
 * How to read one recorded score. An abstention is never shown as a low probability: missing data (a feature
 * was na), insufficient history (the release's window not filled) and other unavailability are their own
 * states; a score computed more than one bar after its decision is STALE (it could not have been acted on).
 */
export function readScore(s: ResearchModelScore, timeframe: string): ScoreReading {
  const reason = s.abstainReason?.trim() ?? '';
  if (reason) {
    if (/\bna\b|missing|not available on this bar/i.test(reason))
      return { state: 'missingData', label: SCORE_STATE_LABEL.missingData, detail: reason };
    if (/bars of history|warm/i.test(reason))
      return { state: 'warmingUp', label: SCORE_STATE_LABEL.warmingUp, detail: reason };
    return { state: 'unavailable', label: SCORE_STATE_LABEL.unavailable, detail: reason };
  }
  if (s.calibrated == null)
    return {
      state: 'unavailable',
      label: SCORE_STATE_LABEL.unavailable,
      detail: 'No probability was recorded for this decision.',
    };
  const bar = TIMEFRAME_MS[timeframe] ?? 3_600_000;
  const delay = Date.parse(s.computedAtUtc) - Date.parse(s.decisionTimeUtc);
  if (Number.isFinite(delay) && delay > bar) {
    return {
      state: 'stale',
      label: SCORE_STATE_LABEL.stale,
      detail: `Computed ${formatDelay(delay)} after the decision (more than one ${timeframe} bar): too late to act on.`,
    };
  }
  return {
    state: 'scored',
    label: SCORE_STATE_LABEL.scored,
    detail: `Probability ${s.calibrated.toFixed(4)}.`,
  };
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
