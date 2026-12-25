import { describe, expect, it } from 'vitest';

import { riPerformance } from '../testing/ri-fixtures';
import {
  chartValue,
  meanOf,
  metricColumns,
  metricTrend,
  subjectWindows,
} from './ri-view-performance';

describe('ri-view-performance — every window is kept', () => {
  const recs = [
    riPerformance({
      id: 1,
      windowEndUtc: '2026-12-15T00:00:00Z',
      metricsJson: '{"criticRuleAgreement":0.7}',
    }),
    riPerformance({ id: 2, windowEndUtc: '2026-12-16T00:00:00Z' }),
    riPerformance({
      id: 3,
      subject: 'Programme',
      subjectKey: '3',
      metricsJson: '{"replicationRate":0.5}',
    }),
  ];

  it('groups windows per subject, newest first, without dropping older ones', () => {
    const g = subjectWindows(recs);
    expect(g.map((x) => x.key)).toEqual(['AgentRole|Researcher', 'Programme|3']);
    expect(g[0].windows.map((w) => w.id)).toEqual([2, 1]);
    expect(g[0].latest.id).toBe(2);
    expect(g[0].metrics['criticRuleAgreement'].text).toBe('85.0 %');
  });

  it('lists the metric columns in catalogue order with units', () => {
    const cols = metricColumns(subjectWindows(recs));
    expect(cols[0]).toEqual({
      key: 'criticRuleAgreement',
      label: 'Critic–rule agreement',
      unit: '%',
    });
    expect(cols.map((c) => c.key)).toContain('replicationRate');
  });

  it('a trend reads oldest first and says not recorded for a missing window', () => {
    const g = subjectWindows(recs)[0];
    expect(metricTrend(g, 'criticRuleAgreement').map((p) => p.text)).toEqual(['70.0 %', '85.0 %']);
    expect(metricTrend(g, 'resolvedQuestions')[0]).toEqual(
      expect.objectContaining({ value: null, text: 'not recorded' }),
    );
    expect(chartValue('criticRuleAgreement', 0.855)).toBe(85.5);
  });

  it('a mean of nothing is null, never 0', () => {
    expect(meanOf([null, undefined])).toBeNull();
    expect(meanOf([1, 3, null])).toBe(2);
  });
});
