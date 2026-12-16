import {
  canOpenNotebook,
  checkSummary,
  plural,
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
  releaseGate,
  releaseMinimums,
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
      randomMatched: {
        draws: 200,
        meanNetR: -6.4,
        p05NetR: -12,
        p95NetR: 0,
        shareAtLeastModel: 0.03,
      },
      gainVsTakeAll: 18,
      gainVsRandomMean: 8.4,
      gainVsIdle: 2,
      changedDecisionIndexes: [],
    };
    const s = replaySentences(r);
    expect(s[1]).toContain('+18.00 R');
    expect(s[2]).toContain('+8.40 R');
    expect(s[2]).toContain('3% of random draws');
    expect(s[3]).toContain('+2.00 R');
  });

  it('orders outcomes and recognises terminal run states', () => {
    expect(outcomeRows({ Timeout: 2, Profit: 1, Weird: 3 }).map((r) => r.outcome)).toEqual([
      'Profit',
      'Timeout',
      'Weird',
    ]);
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
    expect(isReleasableTrial({ learnerType: 'Logistic', learnerId: 'linear~shuffled' })).toBe(
      false,
    );
    expect(isNegativeControl({ learnerId: 'linear~shuffled' })).toBe(true);
  });

  it('formats release coverage and phase counts', () => {
    expect(coverageText(null)).toBe('no decisions yet');
    const stats = {
      decisions: 200,
      scored: 190,
      abstained: 10,
      coverage: 0.95,
      resolved: 150,
      baseRate: 0.4,
      brier: 0.23,
      meanCalibrated: 0.41,
      firstDecisionUtc: null,
      lastDecisionUtc: null,
      byPhase: { Paper: 40, Shadow: 160 },
    };
    expect(coverageText(stats)).toBe('190 of 200 scored (95.0%)');
    expect(coverageText({ ...stats, decisions: 0 })).toBe('no decisions yet');
    expect(phaseText(stats.byPhase)).toBe('Shadow 160 · Paper 40');
    expect(phaseText({})).toBe('—');
  });

  it('reads every symbol of a study document, primary first', () => {
    const doc = (dataset: unknown) => JSON.stringify({ schemaVersion: 1, dataset });
    expect(studySymbols(doc({ symbol: 'EURUSD', timeframe: 'H1' }))).toEqual(['EURUSD']);
    expect(
      studySymbols(
        doc({ symbol: 'EURUSD', pooledSymbols: ['GBPUSD', ' AUDUSD ', 'eurusd', '', 3] }),
      ),
    ).toEqual(['EURUSD', 'GBPUSD', 'AUDUSD']);
    expect(studySymbols(doc({ symbol: 'EURUSD', pooledSymbols: null }))).toEqual(['EURUSD']);
    expect(studySymbols('{not json')).toEqual([]);
    expect(studySymbols(null)).toEqual([]);
    expect(studySymbols(JSON.stringify({}))).toEqual([]);
    expect(isPooledStudy(['EURUSD'])).toBe(false);
    expect(isPooledStudy(['EURUSD', 'GBPUSD'])).toBe(true);
  });

  it('formats event-study horizons and reads a direction only from the whole interval', () => {
    const h = {
      horizon: 6,
      events: 40,
      clusters: 31,
      eventMeanR: 0.12,
      eventHitRate: 0.55,
      others: 900,
      otherMeanR: -0.02,
      otherHitRate: 0.48,
      delta: 0.14,
      ciLow: 0.03,
      ciHigh: 0.25,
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
    expect(eventHorizonRow({ ...h, delta: -0.1, ciLow: -0.2, ciHigh: -0.01 }).verdict).toBe(
      'lower',
    );
    expect(eventHorizonRow({ ...h, ciLow: -0.05 }).verdict).toBe('inconclusive');
    const few = eventHorizonRow({ ...h, clusters: 3, ciLow: null, ciHigh: null });
    expect(few.ci).toBe('too few clusters');
    expect(few.verdict).toBe('inconclusive');
    const none = eventHorizonRow({
      ...h,
      events: 0,
      eventMeanR: null,
      eventHitRate: null,
      delta: null,
      ciLow: null,
      ciHigh: null,
    });
    expect(none).toMatchObject({
      ci: '—',
      verdict: 'unavailable',
      eventMeanR: '—',
      eventHitRate: '—',
    });
    expect(
      eventStudyHeading({ id: 'squeeze', event: 'squeezeOn', side: 'long', onset: true }),
    ).toBe('squeeze — squeezeOn, long, onset only');
    expect(eventStudyHeading({ id: 'x', event: 'e', side: 'short', onset: false })).toBe(
      'x — e, short, every marked bar',
    );
  });

  it('offers notebook actions by status and polls while a session settles', () => {
    for (const s of ['Requested', 'Starting', 'Running']) expect(canStopNotebook(s)).toBe(true);
    for (const s of ['Stopping', 'Stopped', 'Expired', 'Failed'])
      expect(canStopNotebook(s)).toBe(false);
    for (const s of ['Requested', 'Starting', 'Stopping']) expect(isNotebookSettling(s)).toBe(true);
    for (const s of ['Running', 'Stopped', 'Expired', 'Failed'])
      expect(isNotebookSettling(s)).toBe(false);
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
    expect(
      isNotebooksDisabled(
        'The organisation already has 2 notebook(s) running or starting (limit 2).',
      ),
    ).toBe(false);
    expect(isNotebooksDisabled(null)).toBe(false);
    expect(parseNotebookMinutes('')).toEqual({ ok: true, minutes: null });
    expect(parseNotebookMinutes(null)).toEqual({ ok: true, minutes: null });
    expect(parseNotebookMinutes('90')).toEqual({ ok: true, minutes: 90 });
    expect(parseNotebookMinutes(45)).toEqual({ ok: true, minutes: 45 });
    expect(parseNotebookMinutes('1.5')).toEqual({ ok: false, minutes: null });
    expect(parseNotebookMinutes('0')).toEqual({ ok: false, minutes: null });
  });

  it('one check summary for the header and Checks: errors located apart, warnings never counted as errors', () => {
    expect(checkSummary([]).text).toBe('valid');
    const programOnly = checkSummary([diag({ path: 'features.pine', line: 4, column: 1 })]);
    expect(programOnly).toMatchObject({ errors: 1, programErrors: 1, documentErrors: 0 });
    expect(programOnly.text).toBe('1 error in the feature program');
    const docWarn = checkSummary([
      diag({ severity: 'Warning' }),
      diag({ severity: 'Warning', path: 'features.pine', line: 2 }),
    ]);
    expect(docWarn).toMatchObject({ errors: 0, warnings: 2, text: 'valid · 2 warnings' });
    const both = checkSummary([
      diag({}),
      diag({ path: 'features.pine', line: null }), // unlocated program error → document list
      diag({ path: 'features.pine', line: 9 }),
    ]);
    expect(both.text).toBe('3 errors (1 in the feature program, 2 in the study document)');
    // The header count always equals the engine's error count.
    const all = [diag({}), diag({ path: 'features.pine', line: 9 }), diag({ severity: 'Info' })];
    expect(checkSummary(all).errors).toBe(errorCount(all));
  });

  it('pluralises without "(s)"', () => {
    expect(plural(1, 'error')).toBe('1 error');
    expect(plural(0, 'error')).toBe('0 errors');
    expect(plural(2, 'candidate configuration')).toBe('2 candidate configurations');
    expect(plural(3, 'study', 'studies')).toBe('3 studies');
  });
});

describe('release gates, read before the click (review 2026-12-16: "Move to paper" enabled at 0 of 48)', () => {
  const SHADOW_REQ = ['Paper: at least 48 shadow decisions with ≥ 95 % scored (now 12, 100 %).'];
  const PAPER_REQ = [
    'Release: 7 day(s) on paper (since 2026-12-01 10:00 UTC) with ≥ 95 % scored.',
    'The strategy itself still needs its own approval and activation: a release never activates a strategy.',
  ];
  const stats = (over: Record<string, unknown> = {}) =>
    ({
      decisions: 12,
      scored: 12,
      abstained: 0,
      coverage: 1,
      resolved: 0,
      baseRate: null,
      brier: null,
      meanCalibrated: null,
      firstDecisionUtc: null,
      lastDecisionUtc: null,
      byPhase: { Shadow: 12 },
      ...over,
    }) as never;

  it('reads the engine’s stated minimums from its own sentence', () => {
    expect(releaseMinimums({ nextStepRequirements: SHADOW_REQ })).toEqual({
      shadowDecisions: 48,
      coverage: 0.95,
      paperDays: null,
    });
    expect(releaseMinimums({ nextStepRequirements: PAPER_REQ })).toEqual({
      shadowDecisions: null,
      coverage: 0.95,
      paperDays: 7,
    });
    expect(releaseMinimums({ nextStepRequirements: [] })).toEqual({
      shadowDecisions: null,
      coverage: null,
      paperDays: null,
    });
  });

  it('holds Move to paper back until 48 shadow decisions at the coverage', () => {
    const base = { status: 'Shadow', paperStartedAtUtc: null, nextStepRequirements: SHADOW_REQ };
    const none = releaseGate({ ...base, scores: null } as never, 'Paper');
    expect(none.blocked).toBe(true);
    expect(none.reason).toBe('Not yet: 48 more shadow decisions needed.');
    expect(none.facts).toContain('coverage: no decisions yet (≥ 95% must be scored)');
    const some = releaseGate({ ...base, scores: stats() } as never, 'Paper');
    expect(some.facts[0]).toBe('12 of 48 shadow decisions recorded');
    expect(some.reason).toContain('36 more shadow decisions needed');
    const lowCov = releaseGate(
      {
        ...base,
        scores: stats({ decisions: 50, scored: 40, abstained: 10, coverage: 0.8 }),
      } as never,
      'Paper',
    );
    expect(lowCov.reason).toBe('Not yet: coverage 80.0% is below 95%.');
    expect(
      releaseGate({ ...base, scores: stats({ decisions: 48, coverage: 0.97 }) } as never, 'Paper')
        .blocked,
    ).toBe(false);
    // Minimums not stated: nothing is decided here, the engine checks.
    expect(
      releaseGate({ ...base, nextStepRequirements: [], scores: null } as never, 'Paper').blocked,
    ).toBe(false);
  });

  it('holds Release back until the paper days have passed and paper decisions exist', () => {
    const now = Date.parse('2026-12-05T10:00:00Z');
    const base = {
      status: 'Paper',
      paperStartedAtUtc: '2026-12-01T10:00:00',
      nextStepRequirements: PAPER_REQ,
    };
    const early = releaseGate(
      { ...base, scores: stats({ byPhase: { Shadow: 60, Paper: 30 } }) } as never,
      'Released',
      now,
    );
    expect(early.blocked).toBe(true);
    expect(early.facts[0]).toBe('4.0 of 7 day(s) on paper');
    expect(early.reason).toBe('Not yet: 3.0 more day(s) on paper needed.');
    const later = Date.parse('2026-12-09T10:00:00Z');
    expect(
      releaseGate(
        { ...base, scores: stats({ byPhase: { Shadow: 60 } }) } as never,
        'Released',
        later,
      ).reason,
    ).toBe('Not yet: no paper decisions recorded yet.');
    const ok = releaseGate(
      { ...base, scores: stats({ byPhase: { Shadow: 60, Paper: 30 } }) } as never,
      'Released',
      later,
    );
    expect(ok.blocked).toBe(false);
    expect(ok.facts.join(' ')).toContain('checked by the engine');
  });

  it('review fix: uses the engine’s structured transitionGates — never the sentence — when they are sent', () => {
    const shadow = {
      status: 'Shadow',
      scores: null,
      paperStartedAtUtc: null,
      // a sentence that would say "met" if it were parsed: it must be ignored
      nextStepRequirements: ['Paper: at least 1 shadow decisions with ≥ 1% scored.'],
      transitionGates: [
        {
          target: 'Paper',
          met: false,
          requirements: [
            {
              key: 'shadowDecisions',
              label: 'Shadow decisions recorded',
              actual: 12,
              required: 48,
              unit: 'decisions',
              met: false,
            },
            {
              key: 'shadowCoverage',
              label: 'Shadow decisions scored',
              actual: 0.9,
              required: 0.95,
              unit: 'ratio',
              met: false,
            },
          ],
        },
      ],
    };
    const g = releaseGate(shadow as never, 'Paper');
    expect(g.blocked).toBe(true);
    expect(g.reason).toBe(
      'Not yet: 36 more shadow decisions needed; shadow decisions scored 90.0% is below 95%.',
    );
    expect(g.facts).toEqual([
      'Shadow decisions recorded: 12 of 48 decisions',
      'Shadow decisions scored: 90.0% of ≥ 95%',
    ]);
    // met gate → offered, facts still shown
    const met = releaseGate(
      {
        ...shadow,
        transitionGates: [
          {
            target: 'Paper',
            met: true,
            requirements: [
              {
                key: 'shadowDecisions',
                label: 'Shadow decisions recorded',
                actual: 50,
                required: 48,
                unit: 'decisions',
                met: true,
              },
            ],
          },
        ],
      } as never,
      'Paper',
    );
    expect(met).toEqual({
      blocked: false,
      reason: null,
      facts: ['Shadow decisions recorded: 50 of 48 decisions ✓'],
    });
    // Released: days not started + a quarantine flag listed only while it applies
    const paper = releaseGate(
      {
        status: 'Paper',
        scores: null,
        paperStartedAtUtc: null,
        nextStepRequirements: [],
        transitionGates: [
          {
            target: 'Released',
            met: false,
            requirements: [
              {
                key: 'studyNotQuarantined',
                label: 'The study is not quarantined',
                actual: 0,
                required: 1,
                unit: 'ratio',
                met: false,
              },
              {
                key: 'paperDays',
                label: 'Days on paper',
                actual: 2.25,
                required: 7,
                unit: 'days',
                met: false,
              },
              {
                key: 'paperDecisions',
                label: 'Paper decisions recorded',
                actual: 0,
                required: 1,
                unit: 'decisions',
                met: false,
              },
              {
                key: 'paperCoverage',
                label: 'Paper decisions scored',
                actual: null,
                required: 0.95,
                unit: 'ratio',
                met: false,
              },
            ],
          },
        ],
      } as never,
      'Released',
    );
    expect(paper.blocked).toBe(true);
    expect(paper.reason).toContain('not met: “The study is not quarantined”');
    expect(paper.reason).toContain('4.8 more day(s) on paper needed');
    expect(paper.reason).toContain('1 more paper decision needed');
    expect(paper.reason).toContain('paper decisions scored: nothing to measure yet (≥ 95% needed)');
    expect(paper.facts).toContain('Days on paper: 2.3 of 7 days');
    expect(paper.facts).toContain('The study is not quarantined: no');
    // a structured answer gates Shadow too (quarantine), and leaves Withdraw open
    const validated = {
      status: 'Validated',
      scores: null,
      paperStartedAtUtc: null,
      nextStepRequirements: [],
      transitionGates: [
        {
          target: 'Shadow',
          met: false,
          requirements: [
            {
              key: 'trainingDataNotQuarantined',
              label: 'The trial was not fitted on quarantined data',
              actual: 0,
              required: 1,
              unit: 'ratio',
              met: false,
            },
          ],
        },
      ],
    };
    expect(releaseGate(validated as never, 'Shadow').blocked).toBe(true);
    expect(releaseGate(validated as never, 'Withdrawn').blocked).toBe(false);
    // empty list = no forward move gated
    expect(releaseGate({ ...validated, transitionGates: [] } as never, 'Shadow').blocked).toBe(
      false,
    );
  });

  it('never gates Shadow, Withdraw or Roll back', () => {
    for (const a of ['Shadow', 'Withdrawn', 'Rollback'] as const)
      expect(
        releaseGate(
          {
            status: 'Validated',
            scores: null,
            paperStartedAtUtc: null,
            nextStepRequirements: [],
          } as never,
          a,
        ).blocked,
      ).toBe(false);
  });
});
