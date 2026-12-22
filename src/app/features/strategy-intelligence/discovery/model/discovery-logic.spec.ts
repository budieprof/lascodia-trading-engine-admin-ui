import { describe, expect, it } from 'vitest';

import {
  admissionsHeadline,
  asOfIso,
  basesOf,
  concernsDiscovery,
  contentOf,
  exhausted,
  isMonth,
  sharesProblem,
  totalProblem,
  versionsByMonth,
} from './discovery-logic';
import {
  dqAdmission,
  dqReportContent,
  dqReportSummary,
  dqStatus,
} from '../testing/discovery-fixtures';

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

  it('groups report versions by month, newest first', () => {
    const g = versionsByMonth([
      dqReportSummary({ id: 1, version: 1 }),
      dqReportSummary({ id: 2, version: 2 }),
      dqReportSummary({ id: 3, version: 1, periodStartUtc: '2026-10-01T00:00:00Z' }),
    ]);
    expect(g.map((x) => x.month)).toEqual(['2026-11', '2026-10']);
    expect(g[0].versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it('month and asOf inputs', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(asOfIso('2026-12-10T09:00')).toBe('2026-12-10T09:00:00.000Z');
    expect(asOfIso('')).toBeNull();
  });

  it('realtime: discovery.* kinds and the policy change concern the views', () => {
    expect(concernsDiscovery('discovery.admitted')).toBe(true);
    expect(concernsDiscovery('discovery.reportPublished')).toBe(true);
    expect(concernsDiscovery('policy.changed')).toBe(true);
    expect(concernsDiscovery('finding.recorded')).toBe(false);
    expect(concernsDiscovery(null)).toBe(false);
  });
});
