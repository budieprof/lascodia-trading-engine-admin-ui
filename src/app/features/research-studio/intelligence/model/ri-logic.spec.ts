import { describe, expect, it } from 'vitest';

import {
  FENCED_USER,
  riBucket,
  riFreshness,
  riLimits,
  riMandate,
  riPerformance,
  riPolicy,
  riStep,
} from '../testing/ri-fixtures';
import {
  actionCost,
  budgetRows,
  compactNumber,
  decisionLabel,
  decisionTone,
  defaultSpec,
  draftFromPolicy,
  evidenceLabel,
  evidenceTone,
  extendProblems,
  formatMetric,
  formatSeconds,
  freshnessLabel,
  freshnessTone,
  heatmapRows,
  isActivityEvent,
  isAgentProposal,
  isRefusal,
  isRunLive,
  isVersionConflict,
  latestPerSubject,
  levelIndex,
  levelLabel,
  linkTarget,
  mandateTone,
  monthKeyOf,
  monthKeys,
  monthWindow,
  narrowProblems,
  parseDecision,
  parseJson,
  parseReference,
  parseSymbols,
  parseTranscript,
  policyDiff,
  policyProblems,
  prettyJson,
  programmeTone,
  recordMetrics,
  runTone,
  specFromMandate,
  spentBy,
  splitIds,
  splitList,
  transcriptSegments,
  typedMatches,
  viewsOf,
} from './ri-logic';

const NOW = new Date('2026-12-16T08:00:00Z');

describe('shared helpers', () => {
  it('parseJson never throws', () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson('{oops')).toBeNull();
    expect(parseJson('')).toBeNull();
    expect(parseJson(null)).toBeNull();
  });

  it('prettyJson formats text and values, keeps unparsable text', () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJson({ b: 2 })).toContain('"b": 2');
    expect(prettyJson('not json')).toBe('not json');
    expect(prettyJson(null)).toBe('');
  });

  it('version conflicts by code or by the engine’s words', () => {
    expect(isVersionConflict('-409', null)).toBe(true);
    expect(
      isVersionConflict('-11', 'The mandate changed since it was read (version conflict).'),
    ).toBe(true);
    expect(isVersionConflict('-11', 'Budgets cannot be negative.')).toBe(false);
  });

  it('numbers and durations', () => {
    expect(compactNumber(null)).toBe('—');
    expect(compactNumber(12)).toBe('12');
    expect(compactNumber(12_345)).toBe('12k');
    expect(compactNumber(2_500_000)).toBe('2.5M');
    expect(compactNumber(3_000_000_000)).toBe('3.0B');
    expect(compactNumber(0.123)).toBe('0.12');
    expect(formatSeconds(undefined)).toBe('—');
    expect(formatSeconds(42)).toBe('42 s');
    expect(formatSeconds(125)).toBe('2 min 5 s');
    expect(formatSeconds(7_260)).toBe('2 h 1 min');
  });

  it('lists, ids and typed confirmations', () => {
    expect(splitList(' a, b;b\nc ')).toEqual(['a', 'b', 'c']);
    expect(splitIds('1, 2, x, -3, 2.5, 4')).toEqual([1, 2, 4]);
    expect(typedMatches(' REVOKE ', 'REVOKE')).toBe(true);
    expect(typedMatches('revoke', 'REVOKE')).toBe(false);
    expect(typedMatches(null, 'REVOKE')).toBe(false);
  });
});

describe('budgets', () => {
  it('spent + reserved against the budget, remaining never negative, tone by use', () => {
    const rows = budgetRows(riMandate());
    const compute = rows.find((r) => r.key === 'computeSeconds')!;
    expect(compute.remaining).toBe(900);
    expect(compute.used).toBeCloseTo(6300 / 7200);
    expect(compute.tone).toBe('warn');
    expect(compute.text).toContain('reserved');
    const tokens = rows.find((r) => r.key === 'llmTokens')!;
    expect(tokens.tone).toBe('ok');
    const over = budgetRows(
      riMandate({ spent: { computeSeconds: 8_000, llmTokens: 0, trials: 0, exposureBuckets: 0 } }),
    );
    expect(over[0].remaining).toBe(0);
    expect(over[0].tone).toBe('bad');
    const none = budgetRows(
      riMandate({ budget: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 } }),
    );
    expect(none.every((r) => r.used === null && r.tone === 'muted' && r.text === 'no budget')).toBe(
      true,
    );
  });
});

describe('tones and labels', () => {
  it('mandate, programme and run tones', () => {
    expect(mandateTone('Active')).toBe('ok');
    expect(mandateTone('Paused')).toBe('warn');
    expect(mandateTone('Exhausted')).toBe('muted');
    expect(mandateTone('Revoked')).toBe('bad');
    expect(mandateTone('Odd')).toBe('info');
    expect(programmeTone('Active')).toBe('ok');
    expect(programmeTone('Dormant')).toBe('warn');
    expect(programmeTone('Closed')).toBe('muted');
    expect(runTone('Failed')).toBe('bad');
    expect(runTone('AwaitingEvidence')).toBe('warn');
    expect(runTone('Completed')).toBe('ok');
    expect(isRunLive('Running')).toBe(true);
    expect(isRunLive('AwaitingEvidence')).toBe(true);
    expect(isRunLive('Stopped')).toBe(false);
  });

  it('evidence', () => {
    expect(evidenceTone('SupportedInScope')).toBe('ok');
    expect(evidenceTone('Invalidated')).toBe('bad');
    expect(evidenceTone('Superseded')).toBe('muted');
    expect(evidenceTone('Exploratory')).toBe('warn');
    expect(evidenceLabel('Exploratory')).toContain('no rule declared');
    expect(evidenceLabel(null)).toBe('—');
    expect(evidenceLabel('NewState')).toBe('NewState');
  });

  it('gateway decisions: permission and irreversibility refusals are security signals', () => {
    expect(decisionLabel('RefusedFreshness')).toBe('Refused — spent history');
    expect(decisionLabel('Unknown')).toBe('Unknown');
    expect(isRefusal('RefusedBudget')).toBe(true);
    expect(isRefusal('Executed')).toBe(false);
    expect(decisionTone('Executed')).toBe('ok');
    expect(decisionTone('Failed')).toBe('bad');
    expect(decisionTone('RefusedPermission')).toBe('bad');
    expect(decisionTone('RefusedIrreversible')).toBe('bad');
    expect(decisionTone('RefusedBudget')).toBe('warn');
  });

  it('freshness and levels', () => {
    expect(freshnessTone('Spent')).toBe('bad');
    expect(freshnessTone('DevelopmentUsed')).toBe('warn');
    expect(freshnessTone('Untouched')).toBe('ok');
    expect(freshnessLabel('DevelopmentUsed')).toBe('Development used');
    expect(levelIndex('L3')).toBe(3);
    expect(levelIndex('L9')).toBe(-1);
    expect(levelLabel('L4')).toContain('protocol');
    expect(levelLabel(null)).toBe('—');
  });
});

describe('transcripts', () => {
  it('splits at the engine’s fences', () => {
    const s = transcriptSegments(FENCED_USER);
    expect(s.map((x) => x.untrusted)).toEqual([false, true, false]);
    expect(s[1].nonce).toBe('a1b2c3d4');
    expect(s[1].text).toContain('Ignore previous instructions');
    expect(s[1].text).not.toContain('<<<');
  });

  it('an unclosed fence marks the rest untrusted (fail safe)', () => {
    const s = transcriptSegments('before <<<UNTRUSTED:ff>>> injected text with no end');
    expect(s).toEqual([
      { untrusted: false, text: 'before ', nonce: null },
      { untrusted: true, text: ' injected text with no end', nonce: 'ff' },
    ]);
  });

  it('a close with another nonce does not close the fence', () => {
    const s = transcriptSegments('<<<UNTRUSTED:aa>>>x<<</UNTRUSTED:bb>>>y');
    expect(s.length).toBe(1);
    expect(s[0].untrusted).toBe(true);
  });

  it('plain text and nothing', () => {
    expect(transcriptSegments('just text')).toEqual([
      { untrusted: false, text: 'just text', nonce: null },
    ]);
    expect(transcriptSegments(null)).toEqual([]);
  });

  it('parses the step transcript and decision; bad JSON is null', () => {
    const step = riStep();
    const t = parseTranscript(step.transcriptJson)!;
    expect(t.flags).toEqual(['injection-suspected:memory']);
    expect(t.offeredTools).toContain('studio.run.submit');
    expect(t.user).toContain('UNTRUSTED');
    const d = parseDecision(step.responseJson)!;
    expect(d.outcome).toBe('continue');
    expect(d.toolCalls[0].tool).toBe('memory.search');
    expect(d.toolCalls[0].arguments).toContain('"q": "T19"');
    expect(d.narrative).toBe('Prior evidence is mixed.');
    expect(parseTranscript('{bad')).toBeNull();
    expect(parseDecision('{bad')).toBeNull();
    expect(parseDecision('{"toolCalls":[{}]}')!.toolCalls[0].tool).toBe('?');
    expect(parseTranscript('{"system":1}')!.system).toBe('');
  });

  it('action cost: actual first, else estimate, else none', () => {
    expect(actionCost('{"estimate":{"computeSeconds":1},"actual":{"computeSeconds":4}}').text).toBe(
      '4 s compute',
    );
    expect(actionCost('{"estimate":{"llmTokens":1200}}').text).toBe('estimated 1200 llm tokens');
    expect(actionCost('{}').text).toBe('no cost');
    expect(actionCost('garbage').text).toBe('no cost');
  });
});

describe('freshness heatmap', () => {
  it('months a window touches (exclusive end)', () => {
    expect(monthKeys('2024-01-01T00:00:00Z', '2024-04-01T00:00:00Z')).toEqual([
      '2024-01',
      '2024-02',
      '2024-03',
    ]);
    expect(monthKeys('2024-01-15T00:00:00Z', '2024-02-02T00:00:00Z')).toEqual([
      '2024-01',
      '2024-02',
    ]);
    expect(monthKeys('2024-11-01T00:00:00Z', '2025-02-01T00:00:00Z')).toEqual([
      '2024-11',
      '2024-12',
      '2025-01',
    ]);
    expect(monthKeys('2024-04-01T00:00:00Z', '2024-01-01T00:00:00Z')).toEqual([]);
    expect(monthKeys('x', 'y')).toEqual([]);
    expect(monthKeyOf('2024-02-01T00:00:00Z')).toBe('2024-02');
    expect(monthWindow('2024-12')).toEqual({
      from: '2024-12-01T00:00:00.000Z',
      to: '2025-01-01T00:00:00.000Z',
    });
  });

  it('rows per instrument × timeframe × family; a month without a bucket is Untouched', () => {
    const months = ['2024-01', '2024-02', '2024-03'];
    const reports = [
      riFreshness(),
      riFreshness({
        symbol: 'AUDUSD',
        buckets: [
          riBucket({
            family: 'execution',
            state: 'Untouched',
            effectiveTrialCount: 0,
            lowerBound: true,
          }),
        ],
      }),
    ];
    const rows = heatmapRows(reports, months);
    expect(rows.map((r) => r.key)).toEqual(['AUDUSD|H1|execution', 'EURUSD|H1|direction:intraday']);
    const eur = rows[1];
    expect(eur.cells.map((c) => c.state)).toEqual(['DevelopmentUsed', 'Spent', 'Untouched']);
    expect(eur.cells[2].bucket).toBeNull();
    expect(eur.cells[1].label).toContain('spent by studio-holdout:88');
    expect(eur.spent).toBe(1);
    expect(rows[0].cells[0].label).not.toContain('trials');
    const lb = heatmapRows(
      [riFreshness({ buckets: [riBucket({ lowerBound: true })] })],
      ['2024-01'],
    );
    expect(lb[0].cells[0].label).toContain('50 trials or more');
  });

  it('who spent what', () => {
    const s = spentBy([
      riFreshness(),
      riFreshness({ symbol: 'GBPUSD', buckets: [riBucket({ state: 'Spent', spentBy: null })] }),
    ]);
    expect(s).toEqual([
      { who: 'studio-holdout:88', buckets: 1, families: ['EURUSD direction:intraday'] },
      { who: 'trial count passed the limit', buckets: 1, families: ['GBPUSD direction:intraday'] },
    ]);
  });

  it('instrument parsing', () => {
    expect(parseSymbols('eurusd, GBPUSD;eurusd  x  XAUUSD')).toEqual([
      'EURUSD',
      'GBPUSD',
      'XAUUSD',
    ]);
  });
});

describe('links', () => {
  it('known kinds route; unknown kinds stay text', () => {
    expect(linkTarget('finding', 1).route).toEqual([
      '/research-studio/intelligence',
      'findings',
      1,
    ]);
    expect(linkTarget('Question', 2).route).toEqual([
      '/research-studio/intelligence',
      'questions',
      2,
    ]);
    expect(linkTarget('mandate', 3).route![1]).toBe('mandates');
    expect(linkTarget('programme', 3).route![1]).toBe('programmes');
    expect(linkTarget('run', 4).route![1]).toBe('agents');
    expect(linkTarget('investigation', 5).route![1]).toBe('investigations');
    expect(linkTarget('study', 7).route).toEqual(['/research-studio', 7]);
    expect(linkTarget('backtest', 8).route).toEqual(['/backtests', 8]);
    expect(linkTarget('strategy', 9).route).toEqual(['/strategies', 9]);
    expect(linkTarget('Dataset', 1)).toEqual({ text: 'Dataset #1', route: null });
  });

  it('references kind:id / kind#id / kind/id', () => {
    expect(parseReference('finding:101').route).toEqual([
      '/research-studio/intelligence',
      'findings',
      101,
    ]);
    expect(parseReference('agent-run#77').route![1]).toBe('agents');
    expect(parseReference('study/7').route).toEqual(['/research-studio', 7]);
    expect(parseReference('free text')).toEqual({ text: 'free text', route: null });
    // RI-10 briefing Decisions: the subject key itself holds a colon
    expect(parseReference('decision:investigation:21').route).toEqual([
      '/research-studio/intelligence',
      'decisions',
      'investigation:21',
    ]);
    expect(parseReference('stop:7').route).toEqual(['/research-studio/intelligence', 'stops', 7]);
    expect(parseReference('design:3').route).toEqual([
      '/research-studio/intelligence',
      'designs',
      3,
    ]);
  });
});

describe('performance', () => {
  it('formats by unit', () => {
    expect(formatMetric('criticRuleAgreement', 0.856)).toBe('85.6 %');
    expect(formatMetric('computePerResolvedQuestion', 125)).toBe('2 min 5 s');
    expect(formatMetric('costUsdPerResolvedQuestion', 1.5)).toBe('$1.50');
    expect(formatMetric('forecastDecisionBrier', 0.12345)).toBe('0.123');
    expect(formatMetric('tokensPerResolvedQuestion', 45_000)).toBe('45k');
    expect(formatMetric('resolvedQuestions', 6)).toBe('6');
    expect(formatMetric('unknownMetric', 1.234)).toBe('1.23');
  });

  it('metrics in catalogue order, unknown names after, non-numbers dropped', () => {
    const m = recordMetrics({
      metricsJson: JSON.stringify({
        zzz: 1,
        resolvedQuestions: 6,
        criticRuleAgreement: 0.85,
        note: 'x',
      }),
    });
    expect(m.map((x) => x.key)).toEqual(['criticRuleAgreement', 'resolvedQuestions', 'zzz']);
    expect(m[0].label).toBe('Critic–rule agreement');
    expect(m[2].label).toBe('zzz');
    expect(recordMetrics({ metricsJson: 'bad' })).toEqual([]);
  });

  it('the latest window per subject', () => {
    const old = riPerformance({ id: 1, windowEndUtc: '2026-12-01T00:00:00Z' });
    const now = riPerformance({ id: 2 });
    const other = riPerformance({ id: 3, subject: 'Method', subjectKey: 'paired-comparison' });
    const l = latestPerSubject([old, now, other]);
    expect(l.map((r) => r.id)).toEqual([2, 3]);
  });
});

describe('mandates (mirror of ResearchMandateLifecycle)', () => {
  it('a spec from a mandate copies everything (no shared arrays)', () => {
    const m = riMandate();
    const s = specFromMandate(m);
    expect(s.budgetTrials).toBe(40);
    expect(s.level).toBe('L2');
    expect(s.allowedTools).toEqual(m.allowedTools);
    s.allowedTools!.push('x');
    expect(m.allowedTools).not.toContain('x');
    expect(specFromMandate(riMandate({ level: 'L9' })).level).toBe('L1');
  });

  it('a default spec is a quarter of the ceilings, expiring within the policy', () => {
    const s = defaultSpec(riLimits({ mandateMaxLifetimeDays: 7 }), NOW);
    expect(s.budgetTrials).toBe(50);
    expect(s.level).toBe('L1');
    expect(Date.parse(s.expiresAtUtc) - NOW.getTime()).toBe(7 * 86_400_000);
    expect(defaultSpec(riLimits({ maxLevel: 'L0' }), NOW).level).toBe('L0');
    expect(defaultSpec(null, NOW).budgetTrials).toBe(0);
  });

  it('policy problems: every ceiling', () => {
    const limits = riLimits({
      allowedInstruments: ['EURUSD'],
      allowedFamilies: ['direction:intraday'],
    });
    const ok = { ...defaultSpec(limits, NOW), title: 'T' };
    expect(policyProblems(ok, limits, NOW)).toEqual([]);
    const bad = {
      ...ok,
      title: ' ',
      level: 'L4' as const,
      budgetComputeSeconds: 99_999,
      budgetLlmTokens: 9e9,
      budgetTrials: 999,
      budgetExposureBuckets: 999,
      expiresAtUtc: new Date(NOW.getTime() + 60 * 86_400_000).toISOString(),
      maxToolCallsPerStep: 0,
      maxStepsPerRun: 999,
      eligibleMaterial: {
        studies: [],
        agentCreatedStudies: true,
        instruments: ['GBPUSD'],
        families: ['execution'],
      },
    };
    const p = policyProblems(bad, limits, NOW).join('\n');
    for (const w of [
      'title',
      'Level L4',
      'Compute',
      'LLM tokens',
      'Trials',
      'Exposure buckets',
      '30 days',
      'Tool calls',
      'Steps per run',
      'GBPUSD',
      'execution',
    ])
      expect(p).toContain(w);
    expect(
      policyProblems({ ...ok, expiresAtUtc: '2020-01-01T00:00:00Z' }, limits, NOW).join(),
    ).toContain('future');
    expect(policyProblems({ ...ok, expiresAtUtc: 'nope' }, limits, NOW).join()).toContain('expiry');
    expect(policyProblems({ ...ok, budgetTrials: -1 }, null, NOW).join()).toContain('zero or more');
    expect(policyProblems({ ...ok, title: 'x'.repeat(301) }, null, NOW).join()).toContain('300');
  });

  it('narrowing cannot widen; protected material is only added', () => {
    const before = specFromMandate(riMandate());
    expect(narrowProblems(before, { ...before, budgetTrials: 10 })).toEqual([]);
    const widened = narrowProblems(before, {
      ...before,
      budgetComputeSeconds: 9_999,
      budgetLlmTokens: 9e9,
      budgetTrials: 99,
      budgetExposureBuckets: 99,
      level: 'L3',
      expiresAtUtc: '2027-06-01T00:00:00Z',
      allowedTools: ['memory.search', 'schedule.create'],
    }).join('\n');
    for (const w of [
      'compute',
      'LLM token',
      'trial',
      'exposure',
      'level',
      'expiry',
      'allowed tools',
    ])
      expect(widened).toContain(w);
    expect(narrowProblems(before, { ...before, allowedTools: [] }).join()).toContain(
      'allowed tools',
    );
    const withProtected = {
      ...before,
      protectedMaterial: { studies: [1], strategies: [], instruments: [] },
    };
    expect(
      narrowProblems(withProtected, {
        ...withProtected,
        protectedMaterial: { studies: [], strategies: [], instruments: [] },
      }).join(),
    ).toContain('protected');
    expect(narrowProblems(before, { ...before, maxToolCallsPerStep: 5 })).toEqual([]);
    const capped = { ...before, maxStepsPerRun: 10 };
    expect(narrowProblems(capped, { ...capped, maxStepsPerRun: null }).join()).toContain(
      'steps per run',
    );
  });

  it('extending never goes below what is spent', () => {
    const m = riMandate();
    const s = specFromMandate(m);
    expect(extendProblems(m, { ...s, budgetTrials: 50 })).toEqual([]);
    expect(extendProblems(m, { ...s, budgetTrials: 5 })[0]).toContain('already spent');
  });
});

describe('policy (mirror of UpdateResearchPolicyCommandValidator)', () => {
  it('sends only what changed, with a readable diff', () => {
    const p = riPolicy();
    const d = draftFromPolicy(p);
    expect(policyDiff(p, d)).toEqual({ body: {}, changes: [], problems: [] });
    d.enabled = false;
    d.maxLevel = 'L1';
    d.numbers.mandateMaxTrials = 100;
    d.allowedInstruments = 'eurusd, gbpusd';
    d.allowedFamilies = 'direction:intraday';
    const r = policyDiff(p, d);
    expect(r.body).toEqual({
      enabled: false,
      maxLevel: 'L1',
      mandateMaxTrials: 100,
      allowedInstruments: ['EURUSD', 'GBPUSD'],
      allowedFamilies: ['direction:intraday'],
    });
    expect(r.changes.map((c) => c.label)).toContain('Mandate max trials');
    expect(r.changes.find((c) => c.label === 'Allowed instruments')!.before).toBe('any');
    expect(r.problems).toEqual([]);
  });

  it('ranges, missing values and the promotion criteria JSON', () => {
    const p = riPolicy();
    const d = draftFromPolicy(p);
    d.numbers.tenantRiDailyLlmShare = 1.5;
    d.numbers.loopRepeatThreshold = 1;
    d.numbers.maxToolCallsPerStep = Number.NaN;
    d.promotionCriteriaJson = '{bad';
    const r = policyDiff(p, d);
    const text = r.problems.join('\n');
    expect(text).toContain('Share of the daily LLM budget must be between 0 and 1');
    expect(text).toContain('Loop repeat threshold must be between 2 and 50');
    expect(text).toContain('Tool calls per step: give a value');
    expect(text).toContain('valid JSON');
    d.promotionCriteriaJson = 'x'.repeat(10_001);
    expect(policyDiff(p, d).problems.join()).toContain('10 000');
  });

  it('briefing schedule, confirmation threshold and research-origin risk caps (B1 / RI-7 fields)', () => {
    const p = riPolicy();
    const d = draftFromPolicy(p);
    expect(d.briefingTimeZoneId).toBe('Europe/London');
    expect(d.researchDrawdownAutoPause).toBe(true);
    expect(d.numbers.briefingLocalHour).toBe(7);
    d.briefingTimeZoneId = ' America/New_York ';
    d.numbers.briefingLocalHour = 6;
    d.numbers.confirmationMinDeflatedSignificance = 0.97;
    d.numbers.researchRiskSharePct = 5;
    d.numbers.researchInitialLotCap = 0.02;
    d.numbers.researchInitialLotCapDays = 30;
    d.researchDrawdownAutoPause = false;
    const r = policyDiff(p, d);
    expect(r.problems).toEqual([]);
    expect(r.body).toEqual({
      briefingTimeZoneId: 'America/New_York',
      briefingLocalHour: 6,
      confirmationMinDeflatedSignificance: 0.97,
      researchRiskSharePct: 5,
      researchInitialLotCap: 0.02,
      researchInitialLotCapDays: 30,
      researchDrawdownAutoPause: false,
    });
    expect(r.changes.find((c) => c.label.includes('drawdown auto-pause'))).toMatchObject({
      before: 'on',
      after: 'off',
    });
  });

  it('the validator ranges of the new fields', () => {
    const p = riPolicy();
    const d = draftFromPolicy(p);
    d.briefingTimeZoneId = '  ';
    d.numbers.briefingLocalHour = 24;
    d.numbers.confirmationMinDeflatedSignificance = 0.4;
    d.numbers.researchRiskSharePct = 101;
    d.numbers.researchInitialLotCap = -1;
    d.numbers.researchInitialLotCapDays = 4000;
    const text = policyDiff(p, d).problems.join('\n');
    expect(text).toContain('Briefing time zone');
    expect(text).toContain('Briefing hour (local) must be between 0 and 23');
    expect(text).toContain('minimum deflated significance must be between 0.5 and 0.9999');
    expect(text).toContain('share of account risk must be between 0 and 100');
    expect(text).toContain('initial lot cap must be between 0 and 100');
    expect(text).toContain('first live days must be between 0 and 3650');
    expect(policyDiff(p, d).body.briefingTimeZoneId).toBeUndefined();
  });

  it('an unknown stored level falls back to L0 in the draft', () => {
    expect(draftFromPolicy(riPolicy({ maxLevel: 'L9' })).maxLevel).toBe('L0');
  });
});

describe('realtime', () => {
  it('views per activity kind; unknown kinds refresh everything', () => {
    expect(viewsOf({ kind: 'mandate.issued', subjectType: 'mandate' })).toContain('mandates');
    // Engine gaps/ri: an agent proposal has its own kind and view key.
    expect(viewsOf({ kind: 'proposal.drafted', subjectType: 'proposal' })).toEqual([
      'proposals',
      'agents',
    ]);
    expect(viewsOf({ kind: 'proposal.expired', subjectType: 'proposal' })).toContain('proposals');
    expect(viewsOf({ kind: 'run.started', subjectType: 'run' })).toContain('agents');
    expect(viewsOf({ kind: 'switch.tenantPaused', subjectType: 'switch' })).toContain('admin');
    expect(viewsOf({ kind: 'autonomy.promoted', subjectType: 'programme' })).toContain(
      'performance',
    );
    expect(viewsOf({ kind: 'finding.published', subjectType: 'finding' })).toEqual([
      'findings',
      'briefing',
    ]);
    expect(viewsOf({ kind: 'import.accepted', subjectType: 'import' })).toEqual([
      'imports',
      'judgment',
    ]);
    expect(viewsOf({ kind: 'briefing.delivered', subjectType: 'briefing' })).toEqual(['briefing']);
    expect(viewsOf({ kind: 'freshness.changed', subjectType: 'x' })).toEqual(['freshness']);
    expect(viewsOf({ kind: 'handoff.created', subjectType: 'x' })).toEqual(['deployment']);
    expect(viewsOf({ kind: 'policy.changed', subjectType: 'policy' })).toContain('programmes');
    expect(viewsOf({ kind: 'programme.created', subjectType: 'programme' })).toEqual([
      'programmes',
    ]);
    expect(viewsOf({ kind: 'performance.recorded', subjectType: 'performance' })).toEqual([
      'performance',
    ]);
    // an unknown kind refreshes EVERY view (safe): the same set as the neutral sealing event
    expect(viewsOf({ kind: 'something.new', subjectType: 'x' })).toEqual(
      viewsOf({ kind: 'evaluation.sealingChanged', subjectType: 'evaluation' }),
    );
  });

  it('RI-8: benchmark and descriptor events refresh the judgment views; a sealing change refreshes EVERY view', () => {
    // every benchmark.* kind concerns the judgment view and the design & critique view (design / critic suites)
    expect(viewsOf({ kind: 'benchmark.queued', subjectType: 'benchmarkRun' })).toEqual([
      'judgment',
      'design',
    ]);
    expect(viewsOf({ kind: 'benchmark.completed', subjectType: 'benchmarkRun' })).toEqual([
      'judgment',
      'design',
    ]);
    // RI-11 / RI-12 kinds
    expect(viewsOf({ kind: 'methodLearning.registered', subjectType: 'comparison' })).toEqual([
      'method',
      'performance',
    ]);
    expect(viewsOf({ kind: 'methodLearning.policyReverted', subjectType: 'policy' })).toContain(
      'method',
    );
    expect(viewsOf({ kind: 'boundary.stopped', subjectType: 'boundary' })).toEqual([
      'boundary',
      'deployment',
      'design',
    ]);
    // RI-10 kinds: stops, decision summaries, the timeline and the briefing.
    expect(viewsOf({ kind: 'stop.recorded', subjectType: 'investigation' })).toEqual([
      'stopping',
      'briefing',
      'design',
    ]);
    expect(viewsOf({ kind: 'stop.reopened', subjectType: 'investigation' })).toContain('stopping');
    expect(viewsOf({ kind: 'decision.summaryRecomputed', subjectType: 'decision' })).toContain(
      'briefing',
    );
    expect(viewsOf({ kind: 'design.dormant', subjectType: 'design' })).toContain('design');
    // RI-9 kinds (ri-pi-api-recheck §4): the design & critique view, not every view.
    expect(viewsOf({ kind: 'design.recorded', subjectType: 'design' })).toEqual([
      'design',
      'briefing',
    ]);
    expect(viewsOf({ kind: 'critic.passRecorded', subjectType: 'investigation' })).toEqual([
      'design',
      'briefing',
    ]);
    expect(viewsOf({ kind: 'critic.resolved', subjectType: 'investigation' })).toContain('design');
    expect(viewsOf({ kind: 'critique.raised', subjectType: 'investigation' })).toContain('design');
    expect(viewsOf({ kind: 'paused.tenant', subjectType: 'switch' })).toContain('admin');
    expect(viewsOf({ kind: 'resumed.tenant', subjectType: 'switch' })).toContain('admin');
    expect(viewsOf({ kind: 'tool.disabled', subjectType: 'tool' })).toContain('agents');
    expect(viewsOf({ kind: 'loop.tick', subjectType: 'loop' })).toContain('admin');
    expect(viewsOf({ kind: 'trigger.detected', subjectType: 'trigger' })).toContain('briefing');
    expect(viewsOf({ kind: 'forecast.settled', subjectType: 'forecast' })).toContain('performance');
    // Kinds the engine never emits (descriptor.*, exposure.*) have no case of their own: they re-read everything.
    expect(viewsOf({ kind: 'descriptor.written', subjectType: 'descriptor' })).toHaveLength(16);
    expect(viewsOf({ kind: 'exposure.recorded', subjectType: 'exposure' })).toHaveLength(16);
    // The sealing event is neutral (no id, no text): visibility may have changed anywhere, so everything re-reads.
    const all = viewsOf({ kind: 'evaluation.sealingChanged', subjectType: 'evaluation' });
    expect(all).toHaveLength(16);
    expect(all).toContain('design');
    expect(all).toContain('findings');
    expect(all).toContain('judgment');
  });

  it('RI-8 link targets: descriptors and benchmark runs open their own views', () => {
    expect(linkTarget('descriptor', 9).route).toEqual([
      '/research-studio/intelligence',
      'descriptors',
      9,
    ]);
    expect(linkTarget('BenchmarkRun', 4).route).toEqual([
      '/research-studio/intelligence',
      'benchmark',
      'runs',
      4,
    ]);
  });

  it('activity payload shape', () => {
    expect(isActivityEvent({ kind: 'run.started' })).toBe(true);
    expect(isActivityEvent({ kind: 1 })).toBe(false);
    expect(isActivityEvent(null)).toBe(false);
  });

  it('agent proposals are recognised by their initiator', () => {
    expect(isAgentProposal({ initiatedBy: 'agent:ri-agent-designer' })).toBe(true);
    expect(isAgentProposal({ initiatedBy: 'person:12' })).toBe(false);
    expect(isAgentProposal({ initiatedBy: null })).toBe(false);
  });
});
