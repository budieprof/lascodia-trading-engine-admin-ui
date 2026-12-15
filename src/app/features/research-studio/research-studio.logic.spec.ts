import {
  canOpenNotebook,
  canStopNotebook,
  eventHorizonRow,
  eventStudyHeading,
  isNotebookSettling,
  isNotebooksDisabled,
  isPooledStudy,
  notebookTone,
  parseNotebookMinutes,
  studySymbols,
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

  it('reads every symbol of a study document, primary first', () => {
    const doc = (dataset: unknown) => JSON.stringify({ schemaVersion: 1, dataset });
    expect(studySymbols(doc({ symbol: 'EURUSD', timeframe: 'H1' }))).toEqual(['EURUSD']);
    expect(studySymbols(doc({ symbol: 'EURUSD', pooledSymbols: ['GBPUSD', ' AUDUSD ', 'eurusd', '', 3] }))).toEqual([
      'EURUSD',
      'GBPUSD',
      'AUDUSD',
    ]);
    expect(studySymbols(doc({ symbol: 'EURUSD', pooledSymbols: null }))).toEqual(['EURUSD']);
    expect(studySymbols('{not json')).toEqual([]);
    expect(studySymbols(null)).toEqual([]);
    expect(studySymbols(JSON.stringify({}))).toEqual([]);
    expect(isPooledStudy(['EURUSD'])).toBe(false);
    expect(isPooledStudy(['EURUSD', 'GBPUSD'])).toBe(true);
  });

  it('formats event-study horizons and reads a direction only from the whole interval', () => {
    const h = {
      horizon: 6, events: 40, clusters: 31, eventMeanR: 0.12, eventHitRate: 0.55, others: 900,
      otherMeanR: -0.02, otherHitRate: 0.48, delta: 0.14, ciLow: 0.03, ciHigh: 0.25,
    };
    expect(eventHorizonRow(h)).toEqual({
      horizon: 6,
      events: '40 vs 900',
      clusters: 31,
      eventMeanR: '+0.120',
      otherMeanR: '-0.020',
      delta: '+0.140',
      ci: '[+0.030, +0.250]',
      eventHitRate: '55.0%',
      otherHitRate: '48.0%',
      verdict: 'higher',
    });
    expect(eventHorizonRow({ ...h, delta: -0.1, ciLow: -0.2, ciHigh: -0.01 }).verdict).toBe('lower');
    expect(eventHorizonRow({ ...h, ciLow: -0.05 }).verdict).toBe('inconclusive');
    const few = eventHorizonRow({ ...h, clusters: 3, ciLow: null, ciHigh: null });
    expect(few.ci).toBe('too few clusters');
    expect(few.verdict).toBe('inconclusive');
    const none = eventHorizonRow({ ...h, events: 0, eventMeanR: null, eventHitRate: null, delta: null, ciLow: null, ciHigh: null });
    expect(none).toMatchObject({ ci: '—', verdict: 'unavailable', eventMeanR: '—', eventHitRate: '—' });
    expect(eventStudyHeading({ id: 'squeeze', event: 'squeezeOn', side: 'long', onset: true })).toBe(
      'squeeze — squeezeOn, long, onset only',
    );
    expect(eventStudyHeading({ id: 'x', event: 'e', side: 'short', onset: false })).toBe('x — e, short, every marked bar');
  });

  it('offers notebook actions by status and polls while a session settles', () => {
    for (const s of ['Requested', 'Starting', 'Running']) expect(canStopNotebook(s)).toBe(true);
    for (const s of ['Stopping', 'Stopped', 'Expired', 'Failed']) expect(canStopNotebook(s)).toBe(false);
    for (const s of ['Requested', 'Starting', 'Stopping']) expect(isNotebookSettling(s)).toBe(true);
    for (const s of ['Running', 'Stopped', 'Expired', 'Failed']) expect(isNotebookSettling(s)).toBe(false);
    expect(canOpenNotebook({ status: 'Running', url: 'https://nb/x' })).toBe(true);
    expect(canOpenNotebook({ status: 'Running', url: null })).toBe(false);
    expect(canOpenNotebook({ status: 'Starting', url: 'https://nb/x' })).toBe(false);
    expect(notebookTone('Running')).toBe('ok');
    expect(notebookTone('Starting')).toBe('pending');
    expect(notebookTone('Failed')).toBe('bad');
    expect(notebookTone('Expired')).toBe('ended');
  });

  it('recognises the notebooks-disabled refusal and parses the optional lifetime', () => {
    expect(
      isNotebooksDisabled(
        'Managed notebooks are not enabled on this server (they need the isolated notebook launcher). The Python client works from your own environment.',
      ),
    ).toBe(true);
    expect(isNotebooksDisabled('The organisation already has 2 notebook(s) running or starting (limit 2).')).toBe(false);
    expect(isNotebooksDisabled(null)).toBe(false);
    expect(parseNotebookMinutes('')).toEqual({ ok: true, minutes: null });
    expect(parseNotebookMinutes(null)).toEqual({ ok: true, minutes: null });
    expect(parseNotebookMinutes('90')).toEqual({ ok: true, minutes: 90 });
    expect(parseNotebookMinutes(45)).toEqual({ ok: true, minutes: 45 });
    expect(parseNotebookMinutes('1.5')).toEqual({ ok: false, minutes: null });
    expect(parseNotebookMinutes('0')).toEqual({ ok: false, minutes: null });
  });
});
