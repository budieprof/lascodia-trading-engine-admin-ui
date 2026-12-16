import { describe, expect, it } from 'vitest';

import { replaySummaryText, scenarioRows, zeroTradeReason } from './cost-scenarios';
import type { CostScenarioReplay } from '../types/data.types';

const policy = (trades: number, netR: number, opportunities = 4580) => ({
  policy: 'p',
  opportunities,
  trades,
  wins: 0,
  netR,
  netRPerTrade: trades ? netR / trades : 0,
  netRPerOpportunity: 0,
  maxDrawdownR: 0,
  acceptanceRate: trades / opportunities,
});

function replay(
  over: { trades?: number; takeAll?: number; repriced?: number; rows?: number } = {},
) {
  const rows = over.rows ?? 4580;
  return {
    id: 9,
    runId: 8,
    scenarioId: 'stress2',
    scenario: { id: 'stress2', spreadPips: 2 },
    dataHash: '1a1a2018',
    createdBy: 'e2e',
    createdAtUtc: '2026-12-16T11:00:00Z',
    result: {
      scenario: { id: 'stress2' },
      costs: [],
      note: 'Scores reused unchanged (no refit)',
      trials: [
        {
          trialKey: 'candidate/linear',
          key: 'candidate/linear',
          rows,
          repriced: over.repriced ?? rows,
          dropped: rows - (over.repriced ?? rows),
          baseNetR: 0,
          scenarioNetR: 0,
          replay: {
            threshold: 0.6,
            model: policy(over.trades ?? 0, 0),
            takeAll: policy(over.takeAll ?? 1200, -40),
            idle: policy(0, 0),
            randomMatched: { draws: 0, meanNetR: 0, p05NetR: 0, p95NetR: 0, shareAtLeastModel: 0 },
            gainVsTakeAll: 40,
            gainVsRandomMean: 0,
            gainVsIdle: 0,
            changedDecisionIndexes: [],
          },
        },
      ],
    },
  } as unknown as CostScenarioReplay;
}

describe('cost scenario replay: why a row is all zeros', () => {
  it('says no decision reached the threshold, with the threshold and the take-all count', () => {
    const [row] = scenarioRows([replay()]);
    expect(row).toMatchObject({
      trades: 0,
      threshold: 0.6,
      opportunities: 4580,
      takeAllTrades: 1200,
    });
    const why = zeroTradeReason(row)!;
    expect(why).toContain('No decision reached the threshold 0.6 — no trades to cost');
    expect(why).toContain('Taking every opportunity would have traded 1200 times.');
    expect(why).toContain('Lower the threshold');
  });

  it('names a scenario that re-priced nothing, and an empty trial, differently', () => {
    expect(zeroTradeReason(scenarioRows([replay({ repriced: 0 })])[0])).toContain(
      'None of the 4580 decisions could be re-priced',
    );
    expect(zeroTradeReason(scenarioRows([replay({ rows: 0 })])[0])).toContain(
      'no out-of-sample predictions',
    );
  });

  it('has nothing to explain when the replay traded', () => {
    expect(zeroTradeReason(scenarioRows([replay({ trades: 12 })])[0])).toBeNull();
  });
});

describe('cost scenario replay: the engine figures (review fix 2026-12-16)', () => {
  function engineReplay() {
    const r = replay() as unknown as Record<string, unknown> & {
      result: { trials: Record<string, unknown>[] };
    };
    // The engine's per-trial figures DIFFER from the stored replay on purpose: the console must read the engine's.
    Object.assign(r.result.trials[0], {
      threshold: 0.65,
      trades: 0,
      opportunities: 4570,
      takeAllTrades: 1190,
    });
    Object.assign(r, {
      threshold: 0.65,
      thresholdKind: 'valueThreshold',
      trades: 0,
      opportunities: 4570,
      noTradesReason:
        'No stored out-of-sample score reached the threshold 0.65 on 4,570 repriced decisions: the scenario took no trades.',
    });
    return r as unknown as CostScenarioReplay;
  }

  it('reads threshold, trades, opportunities and take-all trades from the engine', () => {
    const [row] = scenarioRows([engineReplay()]);
    expect(row).toMatchObject({
      threshold: 0.65,
      opportunities: 4570,
      takeAllTrades: 1190,
      thresholdKind: 'valueThreshold',
    });
  });

  it("shows the engine's no-trades reason and names the document key to lower", () => {
    const why = zeroTradeReason(scenarioRows([engineReplay()])[0])!;
    expect(why).toMatch(
      /^No stored out-of-sample score reached the threshold 0\.65 on 4,570 repriced decisions/,
    );
    expect(why).toContain('Taking every opportunity would have traded 1190 times.');
    expect(why).toContain('Lower evaluation.valueThreshold');
  });

  it('summarises a replay from the engine, none for an old answer', () => {
    expect(replaySummaryText(engineReplay())).toBe(
      '0 trade(s) of 4570 repriced decision(s) at valueThreshold 0.65.',
    );
    expect(replaySummaryText(replay())).toBeNull();
  });
});
