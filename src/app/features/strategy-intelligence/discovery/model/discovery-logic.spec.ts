import { describe, expect, it } from 'vitest';

import {
  admissionsHeadline,
  asOfIso,
  basesOf,
  contentOf,
  exhausted,
  isMonth,
  sharesProblem,
  totalProblem,
  isDiscoveryKind,
  isPolicyChange,
} from './discovery-logic';
import { dqAdmission, dqReportContent, dqStatus } from '../testing/discovery-fixtures';

describe('discovery shares (MIRRORS DiscoveryQueueRules.SharesRefusal)', () => {
  it('accepts a split that sums to 1, refuses anything else with the engine words', () => {
    expect(sharesProblem(0.2, 0.5, 0.3)).toBeNull();
    expect(sharesProblem(0.2, 0.5, 0.31)).toBe(
      'the three discovery shares must sum to 1 (they sum to 1.01)',
    );
    expect(sharesProblem(-0.1, 0.8, 0.3)).toBe('the explore share must be in [0, 1]');
    expect(sharesProblem(0.2, 1.2, -0.4)).toBe('the challenge share must be in [0, 1]');
    expect(sharesProblem(NaN, 0.5, 0.5)).toBe('the explore share must be in [0, 1]');
    expect(sharesProblem(1, 0, 0)).toBeNull();
  });

  it('monthly totals are whole numbers within the engine bounds (0 = derived)', () => {
    expect(totalProblem('discoveryMonthlyTrials', null)).toBeNull();
    expect(totalProblem('discoveryMonthlyTrials', 0)).toBeNull();
    expect(totalProblem('discoveryMonthlyTrials', 10_000_001)).toContain('[0, 10000000]');
    expect(totalProblem('discoveryMonthlyComputeSeconds', 1.5)).toContain('whole number');
  });
});

describe('discovery views', () => {
  it('reads the bases of an admission, verified or failed with evidence', () => {
    const b = basesOf(dqAdmission().bases);
    expect(b.map((x) => [x.basis, x.verified])).toEqual([
      ['newData', false],
      ['correctedAssumption', false],
      ['materialControl', false],
    ]);
    expect(basesOf('nope')).toEqual([]);
  });

  it('flags an exhausted queue from the engine headroom', () => {
    const q = dqStatus().queues;
    expect(exhausted(q[2].headroom)).toBe(true);
    expect(exhausted(q[0].headroom)).toBe(false);
  });

  it('zero admissions is presented as a valid outcome', () => {
    expect(admissionsHeadline(dqReportContent())).toMatch(
      /^No strategy was admitted this month — a valid outcome/,
    );
    expect(admissionsHeadline(dqReportContent({ admissions: 2, noAdmissions: false }))).toMatch(
      /^2 strategy handoff/,
    );
    expect(contentOf({ nope: 1 })).toBeNull();
  });

  it('month and asOf inputs', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(asOfIso('2026-12-10T09:00')).toBe('2026-12-10T09:00:00.000Z');
    expect(asOfIso('')).toBeNull();
  });

  it('realtime: every discovery kind, the policy change included, comes on smxDiscoveryActivity', () => {
    expect(isDiscoveryKind('discovery.admitted')).toBe(true);
    expect(isDiscoveryKind('discovery.reportPublished')).toBe(true);
    expect(isDiscoveryKind('discovery.policy.changed')).toBe(true);
    // RI's own policy.changed (intel.read audience) is not a discovery kind any more
    expect(isDiscoveryKind('policy.changed')).toBe(false);
    expect(isPolicyChange('discovery.policy.changed')).toBe(true);
    expect(isPolicyChange('policy.changed')).toBe(false);
    expect(isPolicyChange('discovery.admitted')).toBe(false);
    expect(isDiscoveryKind(null)).toBe(false);
  });
});
