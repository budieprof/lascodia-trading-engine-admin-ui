import { describe, expect, it } from 'vitest';

import {
  APPLY_REFUSAL,
  piAccountAuthority,
  piApplication,
  piCeiling,
  piProposalRefusal,
} from '../testing/pi-observe-fixtures';
import {
  applicationRefusal,
  barText,
  barsOf,
  ceilingSourceText,
  numericBar,
  proposalRefusalCause,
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

  it('P3 progress from the ENGINE numbers (current vs required); no numbers = not reported, never parsed from the text', () => {
    const p = p3Progress(piAccountAuthority().current);
    expect(p.days).toEqual({ value: 42, bar: 60, met: false, share: 0.7 });
    expect(p.episodes).toMatchObject({ value: 21, bar: 20, met: true, share: 1 });
    // text only (a PI-5 P2 criterion, or an older engine): nothing is read from "≥ 60"
    expect(
      p3Progress({
        criteria: [
          { key: 'p3.shadowDays', statement: 's', measured: '10', bar: '≥ 60', met: false },
        ],
      }).days,
    ).toBeNull();
  });

  it('numeric bars: single, compound (parts) and their words', () => {
    const c = piAccountAuthority().current.criteria;
    const beats = c.find((x) => x.key === 'p3.beatsIncumbent')!;
    expect(numericBar(beats)).toMatchObject({
      current: 140,
      required: 0,
      comparator: '>',
      unit: 'accountCurrency',
    });
    // The engine names the money's currency (contract §6); an older engine's bar falls back to the page's, else words.
    expect(barText(numericBar(beats)!)).toBe('140 > 0 USD');
    const old = { ...numericBar(beats)!, currency: undefined };
    expect(barText(old, 'EUR')).toBe('140 > 0 EUR');
    expect(barText(old)).toBe('140 > 0 account currency');
    const dd = c.find((x) => x.key === 'p3.drawdown')!;
    expect(numericBar(dd)).toBeNull(); // compound: no single bar
    expect(barsOf(dd).map((b) => b.name)).toEqual([
      'drawdownDepthChange',
      'drawdownDurationChange',
    ]);
    expect(barText(barsOf(dd)[0])).toBe('-0.2 ≤ 0 percentage points');
    expect(barsOf({ key: 'x', statement: '', measured: '', bar: '', met: true })).toEqual([]);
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
    // on demotion rows `met` means TRIGGERED
    expect(demotionReasons(c.demotion).map((x) => x.key)).toEqual(['demote.outOfBounds']);
  });

  it('the ceiling can only tighten, against the ceiling IN FORCE; revoke only an Apply that is Proposed or Applied', () => {
    expect(ceilingProblems(piCeiling().ceiling.inForce, 'P3', 'r', 'TIGHTEN')).toEqual([
      'The ceiling can only tighten: pick a level below P2 (the ceiling in force).',
    ]);
    // without the ceiling in force nothing is offered (never approximated)
    expect(ceilingProblems(null, 'P1', 'r', 'TIGHTEN')).toEqual([
      'The ceiling in force could not be read: nothing can be tightened until it is.',
    ]);
    expect(ceilingSourceText('notOptedIn')).toBe('not opted in to P3');
    expect(ceilingSourceText('somethingNew')).toBe('somethingNew');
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

  it('refusals are shown in the engine’s words; nothing is inferred from the text', () => {
    expect(refusalOf(APPLY_REFUSAL)).toEqual({ text: APPLY_REFUSAL });
    expect(refusalOf('capacity exceeded')).toEqual({ text: 'capacity exceeded' });
    expect(refusalOf('  ')).toBeNull();
    expect(
      applicationRefusal({
        status: 'Refused',
        failureKind: 'NotEligible',
        statusReason: APPLY_REFUSAL,
      })!.text,
    ).toBe(APPLY_REFUSAL);
    // a propose-time refusal names its cause from the recorded fields
    expect(proposalRefusalCause(piProposalRefusal())).toBe(
      'verdict InsufficientEvidence (not ShadowCandidate)',
    );
    expect(
      proposalRefusalCause(
        piProposalRefusal({ comparisonStatus: 'Deferred', proposalVerdict: null }),
      ),
    ).toBe('comparison Deferred (not Completed)');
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
