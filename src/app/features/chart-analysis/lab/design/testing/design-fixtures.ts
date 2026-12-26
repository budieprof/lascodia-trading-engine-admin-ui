import type { ChartSelection } from '../../chart-lab.contracts';
import { emptyDraft, type DesignDraft } from '../design-record.logic';

/** Test fixtures for the P2-E design-record specs. */
export const FROM = Date.UTC(2026, 10, 2, 0, 0);
export const TO = Date.UTC(2026, 10, 9, 0, 0);
export const NOW = Date.UTC(2026, 11, 26, 12, 0);

export const SELECTION: ChartSelection = {
  schema: 'chart-selection/1',
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromMs: FROM,
  toMs: TO,
  priceLow: null,
  priceHigh: null,
  clockCutoffMs: TO,
  strategyIds: [9],
  note: null,
  capturedAtMs: TO,
  digest: '0123456789abcdef',
};

/** A complete draft the engine would accept. */
export function filledDraft(): DesignDraft {
  const d = emptyDraft();
  d.title = 'London open fade';
  d.mechanism = 'Overnight inventory is unwound in the first hour of London.';
  d.decisionAction = 'Add a London-open fade to the playbook';
  d.currentDefault = 'No London-open rule';
  d.noPrecedentReason = 'No prior test of this window';
  d.rivals = [
    { explanation: 'Spread widening at the open', prediction: 'no reversal after costs' },
  ];
  d.observation = 'Reversal size after the first hour';
  d.falsifier = 'No reversal beyond the spread';
  d.mechanismPrediction = 'a reversal larger than the spread';
  d.cheapestControl = 'Same window on a non-London session';
  for (const k of ['pointInTime', 'data', 'controls', 'executionModel', 'effectiveSample'] as const)
    d.feasibility[k] = { available: 'yes', note: 'stored candles' };
  d.computeSeconds = '120';
  d.cheaperFirst = 'Checked the stored attribution first';
  d.primaryComparison = 'Fade vs no rule';
  d.usefulEffect = '0.2 R';
  d.uncertaintyMethod = 'block bootstrap';
  d.searchAllowance = 'at most 20 attempts';
  d.stoppingRule = 'stop after the allowance';
  d.outcomes = [
    { if: 'beats by 0.2 R', action: 'adopt the fade' },
    { if: 'otherwise', action: 'keep the default' },
  ];
  return d;
}
