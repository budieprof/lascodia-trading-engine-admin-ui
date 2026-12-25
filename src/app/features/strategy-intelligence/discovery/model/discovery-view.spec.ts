import { describe, expect, it } from 'vitest';

import {
  admissionState,
  asOfInput,
  budgetCharts,
  cleanQuery,
  exhaustedResources,
  finishedMonths,
  generateAnswer,
  generateFailure,
  monthName,
  outcomeState,
  reopenState,
  reservationState,
  resourceCell,
  resourceSentence,
  sumResources,
  usedPct,
} from './discovery-view';
import { dqReportSummary, dqStatus } from '../testing/discovery-fixtures';

describe('discovery view — one resource renderer', () => {
  it('labels each resource with its unit; whole counts have no decimals; one is singular', () => {
    expect(resourceCell('computeSeconds', 20000)).toBe('5 h 33 min');
    expect(resourceCell('llmTokens', 2_000_000)).toBe('2,000,000 tokens');
    expect(resourceCell('trials', 4)).toBe('4 trials');
    expect(resourceCell('exposureBuckets', 1)).toBe('1 bucket');
    expect(resourceCell('trials', null)).toBe('—');
    expect(
      resourceSentence({ computeSeconds: 38, llmTokens: 0, trials: 1, exposureBuckets: 3 }),
    ).toBe('38 s · 0 tokens · 1 trial · 3 buckets');
  });

  it('names WHICH resource is exhausted; used % has a denominator, "—" when nothing is allotted', () => {
    const q = dqStatus().queues;
    expect(exhaustedResources(q[2].headroom)).toEqual(['compute', 'tokens', 'trials', 'buckets']);
    expect(exhaustedResources(q[0].headroom)).toEqual([]);
    expect(usedPct(q[0].charged, q[0].allotted, 'computeSeconds')).toBe('25 %');
    expect(
      usedPct(
        q[0].charged,
        { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
        'trials',
      ),
    ).toBe('—');
    expect(sumResources(q.map((x) => x.charged)).trials).toBe(450);
  });

  it('one budget chart per resource: stacked charged | open reserved | headroom, with a table and an empty sentence', () => {
    const charts = budgetCharts(dqStatus().queues);
    expect(charts.map((c) => c.key)).toEqual([
      'computeSeconds',
      'llmTokens',
      'trials',
      'exposureBuckets',
    ]);
    const compute = charts[0];
    expect(compute.unit).toBe('hours');
    const series = compute.option['series'] as { stack: string; name: string }[];
    expect(series.map((s) => s.name)).toEqual(['Charged', 'Open reserved', 'Headroom']);
    expect(new Set(series.map((s) => s.stack)).size).toBe(1);
    expect(compute.table.rows[0]).toContain('25 %');
    expect(compute.empty).toBeNull();
    const zero = { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 };
    expect(
      budgetCharts([
        { queue: 'Explore', allotted: zero, charged: zero, openReserved: zero, headroom: zero },
      ])[2].empty,
    ).toContain('for trials');
  });
});

describe('discovery view — kit tones only', () => {
  it('a refusal, a ruled-out idea and a not-material correction are results (info), never red', () => {
    expect(admissionState('Refused').tone).toBe('info');
    expect(admissionState('Admitted').tone).toBe('ok');
    expect(outcomeState('RuledOut')).toMatchObject({ tone: 'info', label: 'Ruled out' });
    expect(outcomeState('NoDecisionChange')).toMatchObject({
      tone: 'neutral',
      label: 'No decision change',
    });
    expect(outcomeState('Inconclusive').tone).toBe('warn');
    expect(outcomeState('Stopped').tone).toBe('neutral');
    expect(outcomeState('Refused').tone).toBe('neutral');
    expect(reopenState('NotMaterial')).toMatchObject({ tone: 'info', label: 'Not material' });
    expect(reopenState('AlreadyRevisited').tone).toBe('neutral');
    expect(reservationState('Reserved').tone).toBe('info');
    expect(reservationState('Settled').tone).toBe('ok');
    const tones = [
      'Supported',
      'RuledOut',
      'Inconclusive',
      'NoDecisionChange',
      'Unanswerable',
      'Stopped',
      'Refused',
    ].map((k) => outcomeState(k).tone);
    expect(tones).not.toContain('bad');
  });
});

describe('discovery view — months, regeneration answers, the query string', () => {
  it('finished months only, newest first, across a year boundary', () => {
    const jan = Date.parse('2027-01-15T00:00:00Z');
    expect(finishedMonths(jan, 3)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(finishedMonths(jan)).not.toContain('2027-01');
    expect(monthName('2026-11')).toBe('November 2026');
  });

  it('tells done, approval pending, conflict, step-up and refusal apart', () => {
    expect(
      generateAnswer(
        {
          status: true,
          data: dqReportSummary({ version: 3 }),
          message: 'Report generated.',
          responseCode: '00',
        } as never,
        '2026-11',
      ),
    ).toMatchObject({ kind: 'done', text: 'Report generated. 2026-11 is at version 3.' });
    expect(
      generateAnswer(
        { status: false, data: null, message: '', responseCode: '-202-approval' } as never,
        '2026-11',
      ).kind,
    ).toBe('pending');
    expect(
      generateAnswer(
        { status: false, data: null, message: 'busy', responseCode: '-409' } as never,
        '2026-11',
      ).kind,
    ).toBe('conflict');
    expect(
      generateAnswer(
        { status: false, data: null, message: 'not ended', responseCode: '-11' } as never,
        '2026-11',
      ),
    ).toEqual({
      kind: 'refused',
      text: 'not ended',
    });
    expect(generateFailure({ status: 401, error: { responseCode: '-401-stepup' } }).kind).toBe(
      'stepUp',
    );
    expect(generateFailure({ status: 409, error: { message: 'raced' } }).kind).toBe('conflict');
  });

  it('writes the filters without their defaults and reads an ISO as-of back into the UTC input', () => {
    expect(
      cleanQuery({ queue: 'Explore', decision: '', wouldRefuse: false, page: 1, asOf: null }),
    ).toEqual({
      queue: 'Explore',
      decision: null,
      wouldRefuse: null,
      page: null,
      asOf: null,
    });
    expect(cleanQuery({ wouldRefuse: true, page: 3 })).toEqual({ wouldRefuse: 'true', page: '3' });
    expect(asOfInput('2026-12-01T00:00:00.000Z')).toBe('2026-12-01T00:00');
    expect(asOfInput('nope')).toBe('');
  });
});
