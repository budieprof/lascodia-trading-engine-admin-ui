import { describe, expect, it } from 'vitest';

import { SOURCE_REFUSAL, piAccountAuthority, piApplication } from '../testing/pi-observe-fixtures';
import {
  applicationRefusal,
  canRevoke,
  ceilingProblems,
  claimText,
  demotionReasons,
  eligibilityView,
  memberChanges,
  membersOf,
  multiplierText,
  otherCriteria,
  p3Progress,
  recheckView,
  refusalOf,
  scorecardComparisons,
} from './pi-govern';

describe('PI-6 Govern model', () => {
  it('member multipliers from → target, flagged reduce / raise; a value above 1.0 is a violation, never clamped', () => {
    const a = piApplication();
    expect(memberChanges(a.fromMembers, a.targetMembers)).toEqual([
      {
        strategyId: 31,
        memberKey: 'eurusd-momentum',
        from: 1,
        to: 0.6,
        direction: 'reduce',
        outOfRange: false,
      },
      {
        strategyId: 32,
        memberKey: 'gbpusd-carry',
        from: 1,
        to: 1,
        direction: 'same',
        outOfRange: false,
      },
    ]);
    const bad = membersOf([
      { strategyId: 9, memberKey: 'x', baselineWeight: 0.5, multiplier: 1.2 },
    ]);
    expect(bad[0]).toMatchObject({ multiplier: 1.2, outOfRange: true });
    expect(multiplierText(0.6)).toBe('× 0.6');
    expect(multiplierText(1)).toBe('× 1.0');
    expect(multiplierText(null)).toBe('—');
  });

  it('every recheck at apply time, and the failure-behaviour response of a refusal', () => {
    const ok = recheckView(piApplication().rechecks);
    expect(ok.passed).toBe(true);
    expect(ok.items.map((i) => i.key)).toEqual(['revocation', 'costModel']);
    const refused = recheckView({
      passed: false,
      items: [
        {
          key: 'concurrent',
          statement: 'no concurrent claim',
          passed: false,
          detail: 'v5 ≠ v4',
          failureKind: 'ConcurrentCapacityClaim',
        },
      ],
      failure: 'ConcurrentCapacityClaim',
      reason: 'the allocation changed',
      response: { response: 'Supersede and queue a fresh comparison' },
    });
    expect(refused).toMatchObject({
      passed: false,
      failure: 'ConcurrentCapacityClaim',
      response: 'Supersede and queue a fresh comparison',
    });
    expect(recheckView(null)).toEqual({
      passed: null,
      items: [],
      failure: null,
      reason: null,
      response: null,
    });
  });

  it('eligibility nested under `verdict` or bare', () => {
    expect(eligibilityView(piApplication().eligibility)).toMatchObject({
      eligible: true,
      claimAfter: 0.8667,
    });
    expect(eligibilityView({ eligible: false, rules: [] }).eligible).toBe(false);
  });

  it('P3 progress against the bars the criteria state (60 days, 20 episodes), with plan defaults as the fallback', () => {
    const p = p3Progress(piAccountAuthority().current);
    expect(p.days).toEqual({ value: 42, bar: 60, met: false, share: 0.7 });
    expect(p.episodes).toMatchObject({ value: 21, bar: 20, met: true, share: 1 });
    expect(
      p3Progress({ shadowTradingDays: 10, independentEpisodes: 2, criteria: [] }).days.bar,
    ).toBe(60);
  });

  it('scorecard comparisons, other criteria and the demotion reasons that fired', () => {
    const c = piAccountAuthority().current;
    expect(scorecardComparisons(c.criteria).map((x) => x.key)).toEqual([
      'p3.beatsIncumbent',
      'p3.drawdown',
    ]);
    expect(otherCriteria(c.criteria).map((x) => x.key)).toEqual([
      'p3.prerequisite',
      'p3.ceiling.organisation',
    ]);
    expect(demotionReasons(c.demotion).map((x) => x.key)).toEqual(['demote.outOfBounds']);
  });

  it('the ceiling can only tighten; revoke only an Apply that is Proposed or Applied', () => {
    expect(ceilingProblems('P2', 'P3', 'r', 'TIGHTEN')).toEqual([
      'The ceiling can only tighten: pick a level below P2.',
    ]);
    expect(ceilingProblems('P2', 'P2', 'r', 'TIGHTEN')).toHaveLength(1);
    expect(ceilingProblems('P2', 'P1', 'r', 'TIGHTEN')).toEqual([]);
    expect(ceilingProblems('P2', 'P1', '', 'x')).toEqual([
      'Give a reason.',
      'Type TIGHTEN to confirm.',
    ]);
    expect(canRevoke({ kind: 'Apply', status: 'Applied' })).toBe(true);
    expect(canRevoke({ kind: 'Apply', status: 'Expired' })).toBe(false);
    expect(canRevoke({ kind: 'Revert', status: 'Proposed' })).toBe(false);
    expect(claimText(0.8667, 1)).toBe('0.8667 of 1.0000 (86.7 %)');
  });

  it('the source-comparison refusal is recognised and shown in the engine’s words', () => {
    expect(refusalOf(SOURCE_REFUSAL)).toEqual({ text: SOURCE_REFUSAL, sourceComparison: true });
    expect(
      refusalOf(
        'the source comparison is Deferred, not Completed: a deferred comparison is a recorded Defer decision, never an application',
      )!.sourceComparison,
    ).toBe(true);
    expect(refusalOf('capacity exceeded')).toEqual({
      text: 'capacity exceeded',
      sourceComparison: false,
    });
    expect(refusalOf('  ')).toBeNull();
    expect(
      applicationRefusal({
        status: 'Refused',
        failureKind: 'NotEligible',
        statusReason: SOURCE_REFUSAL,
      })!.sourceComparison,
    ).toBe(true);
    expect(
      applicationRefusal({ status: 'Applied', failureKind: 'None', statusReason: 'applied' }),
    ).toBeNull();
    expect(
      applicationRefusal({
        status: 'Superseded',
        failureKind: 'ConcurrentCapacityClaim',
        statusReason: null,
      })!.text,
    ).toBe('Superseded (ConcurrentCapacityClaim)');
  });
});
