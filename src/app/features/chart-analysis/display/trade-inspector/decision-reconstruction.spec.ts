import { describe, expect, it } from 'vitest';

import { DECISION_NOTICE, decisionSections, regimeFor } from './decision-reconstruction';
import { ACCOUNT_SUBJECT, REGIME, SIGNAL, fullEvidence } from './trade-inspector.fixtures';
import {
  ok,
  unavailable,
  type InspectorSection,
  type TradeInspectorSubject,
} from './trade-inspector.types';

const section = (s: InspectorSection[], id: string) => s.find((x) => x.id === id)!;
const fields = (s: InspectorSection[], id: string) =>
  Object.fromEntries(section(s, id).fields.map((f) => [f.label, f]));

describe('decision reconstruction (C17)', () => {
  const s = decisionSections(ACCOUNT_SUBJECT, fullEvidence());

  it('states that it reads only what was recorded at the decision', () => {
    expect(section(s, 'decision').notice).toBe(DECISION_NOTICE);
    const d = fields(s, 'decision');
    expect(d['Signal'].value).toBe('#4401 · Executed');
    expect(d['Generated'].value).toBe('2026-10-08 10:00:00 UTC');
    expect(d['Triggered'].value).toBe('2026-10-08 09:59:59 UTC');
    expect(d['Revision at entry'].value).toBe('admission v2 · config bbbbbbbbbbbb');
    expect(d['Intended entry']).toMatchObject({ value: '1.10000', kind: 'intended' });
    expect(d['Intended stop'].value).toBe('1.09800');
    expect(d['Origin'].value).toBe('analyser-decision · Pullback to EMA 50');
    expect(d['Stated rationale'].value).toBe('Trend up, RSI reset');
  });

  it('labels the missing condition values as unavailable on this engine', () => {
    const entry = section(s, 'entry-conditions').fields;
    expect(entry).toEqual([
      {
        label: 'Observed values',
        value:
          'Unavailable on this engine: no decision record with observed condition values is stored',
        missing: true,
      },
    ]);
    const exit = fields(s, 'exit-conditions');
    expect(exit['Exit reason'].value).toBe('Take profit');
  });

  it('shows recorded condition values once the engine provides a decision record', () => {
    const withRecord = decisionSections(
      ACCOUNT_SUBJECT,
      fullEvidence({
        decisionRecord: ok({
          tradeSignalId: 4401,
          strategyId: 77,
          strategyRevisionId: 'r-9',
          decidedAtUtc: '2026-10-08T10:00:00Z',
          barTimeUtc: '2026-10-08T09:00:00Z',
          entryConditions: [
            { name: 'RSI(14) < 30', observed: 27.4, threshold: 30, passed: true },
            { name: 'ADX', observed: null, threshold: 20, passed: null },
          ],
          exitConditions: [],
        }),
      }),
    );
    const e = fields(withRecord, 'entry-conditions');
    expect(e['RSI(14) < 30'].value).toBe('27.4 vs 30 · passed');
    expect(e['ADX']).toMatchObject({ value: 'observed value not recorded', missing: true });
  });

  it('lists the triggered signal’s lifecycle, every rejection and the competing-signal gap', () => {
    const sig = section(s, 'signals').fields;
    expect(sig.map((f) => f.label)).toEqual([
      'Generated',
      'Position closed',
      'Rejected · account #22',
      'Competing signals',
    ]);
    expect(sig[2].value).toBe('Engine · Exposure · At max open positions');
    expect(sig[3]).toMatchObject({
      missing: true,
      value: 'Unavailable on this engine: competing signals are not recorded',
    });
  });

  it('shows each risk check with its verdict, failed ones marked in words', () => {
    const r = fields(s, 'risk');
    expect(r['Spread'].value).toBe('passed · Within 1.5 pips');
    expect(r['Exposure']).toMatchObject({
      value: 'failed · Account 22 at limit · max 3',
      tone: 'neg',
    });
  });

  it('shows the regime recorded for this signal, and words a missing classification', () => {
    const g = fields(s, 'regime');
    expect(g['Regime'].value).toBe('Trending');
    expect(g['Classifier'].value).toBe('RegimeV2 2.1');
    expect(g['Effect on the decision'].value).toBe('allowed trend entries');
    const none = decisionSections(
      ACCOUNT_SUBJECT,
      fullEvidence({ regime: ok([{ ...REGIME, regime: null }]) }),
    );
    expect(fields(none, 'regime')['Regime']).toMatchObject({
      value: 'no classification was available at the decision',
      missing: true,
    });
    expect(regimeFor([{ ...REGIME, tradeSignalId: 1 }], 4401)).toBeNull();
    const gated = decisionSections(
      ACCOUNT_SUBJECT,
      fullEvidence({ regime: unavailable('not-entitled', 'Needs smx.read') }),
    );
    expect(fields(gated, 'regime')['Regime'].value).toBe('Needs smx.read');
  });

  it('shows the model the signal names and its recorded prediction', () => {
    const m = fields(s, 'model');
    expect(m['Model'].value).toBe('#31 · v12 · TabNet');
    expect(m['Predicted direction'].value).toBe('Buy');
    expect(m['Model confidence'].value).toBe('0.64');
    const unscored = decisionSections(
      ACCOUNT_SUBJECT,
      fullEvidence({ signal: ok({ ...SIGNAL, mlModelId: null }) }),
    );
    expect(fields(unscored, 'model')['Model'].value).toBe('no model scored this signal');
  });

  it('labels a trade with no linked signal, and never reads the current strategy', () => {
    const none = decisionSections(
      ACCOUNT_SUBJECT,
      fullEvidence({ signal: unavailable('not-linked', 'no signal is linked to this trade') }),
    );
    expect(none).toHaveLength(1);
    expect(fields(none, 'decision')['Signal']).toMatchObject({
      value: 'no signal is linked to this trade',
      missing: true,
    });
  });

  it('hides lifecycle events and rejections at or after the replay head', () => {
    const cut = decisionSections(
      { ...ACCOUNT_SUBJECT, cutMs: Date.parse('2026-10-08T10:00:01Z') },
      fullEvidence(),
    );
    const labels = section(cut, 'signals').fields.map((f) => f.label);
    expect(labels).toEqual(['Generated', 'Rejections', 'Competing signals']);
    expect(fields(cut, 'exit-conditions')['Exit reason'].value).toBe('after the replay head');
  });

  it('reads a Strategy Tester trade from the run’s plotted values at its bars', () => {
    const subject: TradeInspectorSubject = {
      source: 'simulation',
      symbol: 'EURUSD',
      tester: {
        source: 'simulation',
        number: 1,
        side: 'long',
        isOpen: false,
        qty: 1,
        entry: { timeMs: 0, price: 1.1 },
        exit: { timeMs: 3_600_000, price: 1.2 },
        entrySignal: 'BBandLE',
        exitSignal: 'Close',
        exitLeg: null,
        profit: 1,
        currency: 'USD',
        initialStop: null,
        rMultiple: null,
        commission: null,
        barsHeld: 1,
        entryBarIndex: 1,
        exitBarIndex: 2,
        series: [
          {
            title: 'Basis',
            color: '#fff',
            entry: 1.05,
            exit: null,
            entryText: '1.05000',
            exitText: '—',
          },
        ],
      },
    };
    const t = decisionSections(subject, fullEvidence());
    expect(fields(t, 'entry-conditions')['Basis'].value).toBe('1.05000');
    expect(fields(t, 'exit-conditions')['Basis']).toMatchObject({
      value: 'na at this bar',
      missing: true,
    });
    expect(fields(t, 'exit-conditions')['Exit signal'].value).toBe('Close');
    expect(fields(t, 'decision')['Entry signal'].value).toBe('BBandLE');
  });

  it('says a replay trade has no strategy decision', () => {
    const r = decisionSections({ source: 'replay', symbol: 'EURUSD' }, fullEvidence());
    expect(r[0].notice).toContain('no strategy decision');
  });
});
