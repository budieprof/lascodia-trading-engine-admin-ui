import { describe, expect, it } from 'vitest';

import { riAutonomyChange, riBriefing } from '../testing/ri-fixtures';
import type { ResearchForecast } from '../types/ri.types';
import {
  briefingHeadline,
  deploymentAutonomyChanges,
  forecastRow,
  humanize,
  jsonLines,
  pageCount,
  stageEntries,
} from './ri-briefing';

describe('ri-briefing model', () => {
  it('orders stages as the loop does, drops zeros, keeps unknown stages last', () => {
    expect(stageEntries({ Closed: 3, Framed: 1, Zeta: 2, Analysing: 0, Queued: 4 })).toEqual([
      { stage: 'Framed', count: 1 },
      { stage: 'Queued', count: 4 },
      { stage: 'Closed', count: 3 },
      { stage: 'Zeta', count: 2 },
    ]);
    expect(stageEntries(null)).toEqual([]);
  });

  it('humanizes enum names', () => {
    expect(humanize('AwaitingAutonomy')).toBe('Awaiting autonomy');
    expect(humanize(null)).toBe('—');
  });

  it('words each briefing state', () => {
    expect(briefingHeadline(riBriefing()).text).toBe('2 items in this period.');
    expect(briefingHeadline(riBriefing({ nothingMaterial: true, itemCount: 0 })).text).toContain(
      'Nothing material changed',
    );
    expect(briefingHeadline(riBriefing({ status: 'Requested' })).tone).toBe('info');
    expect(
      briefingHeadline(riBriefing({ status: 'Failed', failureReason: 'LLM breaker' })).text,
    ).toContain('LLM breaker');
    expect(briefingHeadline(riBriefing({ itemCount: 1 })).text).toBe('1 item in this period.');
  });

  it('keeps demotions and L4 changes for the deployment view, newest first', () => {
    const rows = deploymentAutonomyChanges([
      riAutonomyChange({
        id: 1,
        kind: 'Promoted',
        fromLevel: 'L1',
        toLevel: 'L2',
        atUtc: '2026-12-01T00:00:00Z',
      }),
      riAutonomyChange({
        id: 2,
        kind: 'Promoted',
        fromLevel: 'L3',
        toLevel: 'L4',
        atUtc: '2026-12-02T00:00:00Z',
      }),
      riAutonomyChange({
        id: 3,
        kind: 'Demoted',
        fromLevel: 'L2',
        toLevel: 'L1',
        atUtc: '2026-12-03T00:00:00Z',
      }),
    ]);
    expect(rows.map((r) => r.id)).toEqual([3, 2]);
  });

  it('shows a forecast against its actuals once scored', () => {
    const f: ResearchForecast = {
      id: 1,
      investigationId: 21,
      forecastComputeSeconds: 600,
      forecastLlmTokens: 50_000,
      forecastExposureBuckets: 2,
      forecastDecisionChangeProbability: 0.3,
      decisionValue: 0.4,
      exploration: true,
      rank: 2,
      actualComputeSeconds: null,
      actualLlmTokens: null,
      actualExposureBuckets: null,
      decisionChanged: null,
      computeLogError: null,
      decisionBrier: null,
      createdAtUtc: '2026-12-16T00:00:00Z',
      scoredAtUtc: null,
    };
    const open = forecastRow(f);
    expect(open.rank).toBe('#2 (exploration)');
    expect(open.compute).toBe('10 min 0 s (not scored yet)');
    expect(open.scored).toBe(false);
    const done = forecastRow({
      ...f,
      actualComputeSeconds: 900,
      actualLlmTokens: 61_000,
      actualExposureBuckets: 1,
      decisionChanged: true,
      computeLogError: 0.4,
      decisionBrier: 0.49,
      scoredAtUtc: '2026-12-17T00:00:00Z',
    });
    expect(done.compute).toBe('10 min 0 s → 15 min 0 s');
    expect(done.decisionChange).toBe('30 % → changed');
    expect(done.error).toBe('log error 0.400, Brier 0.490');
  });

  it('reads JSON nodes as lines', () => {
    expect(jsonLines(['a', { b: 1 }])).toEqual(['a', '{"b":1}']);
    expect(jsonLines({ maxTrials: 40 })).toEqual(['maxTrials: 40']);
    expect(jsonLines(null)).toEqual([]);
    expect(jsonLines('')).toEqual([]);
  });

  it('counts pages', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(41, 20)).toBe(3);
  });
});
