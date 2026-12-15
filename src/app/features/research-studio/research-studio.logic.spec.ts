import {
  comparisonVerdict,
  coverageText,
  isNegativeControl,
  isReleasableTrial,
  isReleaseTerminal,
  phaseText,
  releaseActions,
  documentDiagnostics,
  errorCount,
  isTerminal,
  newIdempotencyKey,
  outcomeRows,
  pineDiagnostics,
  replaySentences,
} from './research-studio.logic';
import type { ComparisonResult, ReplayResult, StudyDiagnostic } from './research-studio.types';

const diag = (over: Partial<StudyDiagnostic>): StudyDiagnostic => ({
  severity: 'Error',
  code: 'x',
  message: 'm',
  path: '$.target.horizonBars',
  ...over,
});

const cmp = (pooled: number | null, lo: number | null, hi: number | null): ComparisonResult => ({
  learnerId: 'linear',
  controlSet: 'control',
  candidateSet: 'candidate',
  brierDelta: {
    folds: 8,
    foldsImproved: 5,
    meanFoldDelta: pooled,
    pooledDelta: pooled,
    ciLow: lo,
    ciHigh: hi,
    blockBars: 24,
    resamples: 1000,
  },
});

describe('research-studio logic', () => {
  it('routes located Pine diagnostics to the editor and everything else to the document list', () => {
    const d = [
      diag({ path: 'features.pine', line: 3, column: 5, severity: 'Warning' }),
      diag({ path: 'features.pine', line: null }),
      diag({}),
    ];
    const pine = pineDiagnostics(d);
    expect(pine).toHaveLength(1);
    expect(pine[0]).toMatchObject({ line: 3, column: 5, endColumn: 6, severity: 'warning' });
    expect(documentDiagnostics(d)).toHaveLength(2);
    expect(errorCount(d)).toBe(2);
  });

  it('calls a comparison better or worse only when the whole interval is on one side of zero', () => {
    expect(comparisonVerdict(cmp(-0.002, -0.003, -0.001)).verdict).toBe('better');
    expect(comparisonVerdict(cmp(0.002, 0.001, 0.003)).verdict).toBe('worse');
    expect(comparisonVerdict(cmp(-0.001, -0.003, 0.001)).verdict).toBe('inconclusive');
    expect(comparisonVerdict(cmp(-0.001, null, null)).verdict).toBe('inconclusive');
    expect(comparisonVerdict(cmp(null, null, null)).verdict).toBe('unavailable');
  });

  it('describes a filter against taking everything, matched random thinning and staying idle', () => {
    const policy = (trades: number, netR: number) => ({
      policy: 'p',
      opportunities: 100,
      trades,
      wins: 0,
      netR,
      netRPerTrade: trades ? netR / trades : 0,
      netRPerOpportunity: netR / 100,
      maxDrawdownR: 0,
      acceptanceRate: trades / 100,
    });
    const r: ReplayResult = {
      threshold: 0.6,
      model: policy(40, 2),
      takeAll: policy(100, -16),
      idle: policy(0, 0),
      randomMatched: { draws: 200, meanNetR: -6.4, p05NetR: -12, p95NetR: 0, shareAtLeastModel: 0.03 },
      gainVsTakeAll: 18,
      gainVsRandomMean: 8.4,
      gainVsIdle: 2,
      changedDecisionIndexes: [],
    };
    const s = replaySentences(r);
    expect(s[1]).toContain('+18.00R');
    expect(s[2]).toContain('+8.40R');
    expect(s[2]).toContain('3% of random draws');
    expect(s[3]).toContain('+2.00R');
  });

  it('orders outcomes and recognises terminal run states', () => {
    expect(outcomeRows({ Timeout: 2, Profit: 1, Weird: 3 }).map((r) => r.outcome)).toEqual(['Profit', 'Timeout', 'Weird']);
    expect(isTerminal('Completed')).toBe(true);
    expect(isTerminal('Running')).toBe(false);
  });

  it('makes distinct idempotency keys', () => {
    const now = new Date(0);
    expect(newIdempotencyKey(now, () => 0.1)).not.toBe(newIdempotencyKey(now, () => 0.2));
  });

  it('offers release actions the engine allows for each status', () => {
    expect(releaseActions('Building')).toEqual(['Withdrawn']);
    expect(releaseActions('Validated')).toEqual(['Shadow', 'Withdrawn']);
    expect(releaseActions('Shadow')).toEqual(['Paper', 'Withdrawn']);
    expect(releaseActions('Paper')).toEqual(['Released', 'Withdrawn']);
    expect(releaseActions('Released')).toEqual(['Rollback', 'Withdrawn']);
    for (const s of ['Superseded', 'RolledBack', 'Withdrawn', 'Rejected']) {
      expect(releaseActions(s)).toEqual([]);
      expect(isReleaseTerminal(s)).toBe(true);
    }
    expect(isReleaseTerminal('Shadow')).toBe(false);
  });

  it('releases only fitted candidates, never blends or negative controls', () => {
    expect(isReleasableTrial({ learnerType: 'Logistic', learnerId: 'linear' })).toBe(true);
    expect(isReleasableTrial({ learnerType: 'Logistic', learnerId: 'linear.3' })).toBe(true);
    expect(isReleasableTrial({ learnerType: 'Ensemble', learnerId: 'ens:blend' })).toBe(false);
    expect(isReleasableTrial({ learnerType: 'Logistic', learnerId: 'linear~shuffled' })).toBe(false);
    expect(isNegativeControl({ learnerId: 'linear~shuffled' })).toBe(true);
  });

  it('formats release coverage and phase counts', () => {
    expect(coverageText(null)).toBe('no decisions yet');
    const stats = {
      decisions: 200, scored: 190, abstained: 10, coverage: 0.95, resolved: 150, baseRate: 0.4, brier: 0.23,
      meanCalibrated: 0.41, firstDecisionUtc: null, lastDecisionUtc: null, byPhase: { Paper: 40, Shadow: 160 },
    };
    expect(coverageText(stats)).toBe('190 of 200 scored (95.0%)');
    expect(coverageText({ ...stats, decisions: 0 })).toBe('no decisions yet');
    expect(phaseText(stats.byPhase)).toBe('Shadow 160 · Paper 40');
    expect(phaseText({})).toBe('—');
  });
});
