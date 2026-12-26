import type { RegimeRecord } from '@features/strategy-intelligence/market/types/market.types';

import { isNum, msOf, price, utc } from './trade-inspector-format';
import { decisionMs, revisionField } from './trade-inspector-model';
import {
  dataOf,
  type InspectorField,
  type InspectorSection,
  type ReadState,
  type TradeEvidence,
  type TradeInspectorSubject,
} from './trade-inspector.types';

/**
 * C17: reconstruct the decision from what was recorded THEN. Pure.
 *
 * - Reads only: the signal and its story (gates = risk checks, origin, timeline), its rejections, the SX-2 regime record
 *   written for the signal, the model the signal names, the SX-4 dossier as of the decision; for a Strategy Tester trade,
 *   the run's own plotted values at the entry and exit bars.
 * - Never the strategy's current revision or parameters (`GET strategy/{id}` is not read at all).
 * - What the engine did not record is labelled missing; what no engine read offers is labelled "unavailable on this
 *   engine" (gaps C17-1 decision record, C17-2 competing signals).
 * - Bar Replay: nothing at or after the head.
 */

export const DECISION_NOTICE =
  'As recorded at the decision. The strategy’s current revision and parameters are never used to explain it.';

const missing = (label: string, value: string): InspectorField => ({ label, value, missing: true });
const rec = (label: string, value: string, note?: string): InspectorField => ({
  label,
  value,
  kind: 'recorded',
  note,
});

function stateText<T>(r: ReadState<T>, what: string): string {
  if (r.state === 'loading') return 'loading…';
  if (r.state === 'unavailable') return r.text;
  return what;
}

function visible(iso: string | null | undefined, cutMs: number | undefined): boolean {
  if (cutMs === undefined) return true;
  const t = msOf(iso);
  return t !== null && t < cutMs;
}

export function decisionSections(
  subject: TradeInspectorSubject,
  ev: TradeEvidence,
): InspectorSection[] {
  if (subject.source === 'replay')
    return [
      {
        id: 'decision',
        title: 'Decision',
        fields: [rec('Decision', 'a manual order in Bar Replay')],
        notice:
          'Replay trades are placed by hand in the browser; there is no strategy decision to reconstruct.',
      },
    ];
  if (subject.source === 'simulation') return simulationSections(subject, ev);
  return engineSections(subject, ev);
}

function simulationSections(
  subject: TradeInspectorSubject,
  _ev: TradeEvidence,
): InspectorSection[] {
  const t = subject.tester;
  const d = subject.priceDecimals ?? 5;
  if (!t)
    return [
      {
        id: 'decision',
        title: 'Decision',
        fields: [
          missing('Decision', 'the backtest fill carries no decision detail on the timeline'),
        ],
      },
    ];
  const series = t.series;
  const at = (which: 'entry' | 'exit'): InspectorField[] =>
    series === undefined
      ? [missing('Observed values', 'not read for this trade')]
      : series.length === 0
        ? [missing('Observed values', 'the script plots nothing at this bar')]
        : series.map((s) => {
            const text = which === 'entry' ? s.entryText : s.exitText;
            const value = which === 'entry' ? s.entry : s.exit;
            return value === null ? missing(s.title, 'na at this bar') : rec(s.title, text);
          });
  return [
    {
      id: 'decision',
      title: 'Decision',
      notice: 'Simulation: the strategy as run on this chart, with the inputs of that run.',
      fields: [
        rec('Revision', 'the script as run on this chart'),
        t.entrySignal
          ? rec('Entry signal', t.entrySignal)
          : missing('Entry signal', 'not recorded'),
        rec('Entry bar', `${utc(t.entry.timeMs)} · ${price(t.entry.price, d)}`),
      ],
    },
    {
      id: 'entry-conditions',
      title: 'Entry conditions · plotted values at the entry bar',
      fields: at('entry'),
    },
    {
      id: 'exit-conditions',
      title: 'Exit conditions · plotted values at the exit bar',
      fields: t.isOpen
        ? [missing('Exit', 'still open')]
        : [
            t.exitSignal || t.exitLeg
              ? rec('Exit signal', [t.exitSignal, t.exitLeg].filter(Boolean).join(' · '))
              : missing('Exit signal', 'not recorded'),
            ...at('exit'),
          ],
    },
    {
      id: 'context',
      title: 'Regime, model and risk checks',
      fields: [
        missing('Regime', 'not recorded for simulated trades'),
        missing('Model', 'not recorded for simulated trades'),
        missing('Risk checks', 'the Strategy Tester applies none'),
      ],
    },
  ];
}

function engineSections(subject: TradeInspectorSubject, ev: TradeEvidence): InspectorSection[] {
  const d = subject.priceDecimals ?? 5;
  const cut = subject.cutMs;
  const signal = dataOf(ev.signal);
  const story = dataOf(ev.story);
  const decidedMs = decisionMs(subject, ev);

  if (!signal) {
    const why =
      ev.signal.state === 'unavailable' && ev.signal.reason === 'not-linked'
        ? ev.signal.text
        : stateText(ev.signal, 'not read');
    return [
      {
        id: 'decision',
        title: 'Decision',
        notice: DECISION_NOTICE,
        fields: [missing('Signal', why), revisionField(ev.dossier, decidedMs, subject.source)],
      },
    ];
  }

  const decision: InspectorField[] = [
    rec('Signal', `#${signal.id} · ${signal.status}${signal.isManual ? ' · manual' : ''}`),
    rec('Source', String(signal.source)),
    rec('Generated', utc(msOf(signal.generatedAt))),
    story?.triggeredAt
      ? rec('Triggered', utc(msOf(story.triggeredAt)))
      : missing('Triggered', 'not recorded'),
    revisionField(ev.dossier, decidedMs, subject.source),
    { label: 'Intended entry', value: price(signal.entryPrice, d), kind: 'intended' },
    isNum(signal.stopLoss)
      ? { label: 'Intended stop', value: price(signal.stopLoss, d), kind: 'intended' }
      : missing('Intended stop', 'none on the signal'),
    isNum(signal.takeProfit)
      ? {
          label: 'Intended target',
          value: price(signal.takeProfit, d),
          kind: 'intended',
          note: isNum(signal.originalTakeProfit)
            ? `before shrinkage ${price(signal.originalTakeProfit, d)}`
            : undefined,
        }
      : missing('Intended target', 'none on the signal'),
    isNum(signal.confidence)
      ? rec('Confidence', signal.confidence.toFixed(2))
      : missing('Confidence', 'not recorded'),
  ];
  if (signal.rejectionReason) decision.push(rec('Rejection reason', signal.rejectionReason));
  if (story?.gateBypassReason) decision.push(rec('Gate bypass', story.gateBypassReason));
  if (story?.origin) {
    const o = story.origin;
    decision.push(rec('Origin', [o.kind, o.summary].filter(Boolean).join(' · ')));
    if (o.rationale)
      decision.push(rec('Stated rationale', o.rationale, 'as recorded by its origin'));
  } else if (ev.story.state !== 'ok') decision.push(missing('Origin', stateText(ev.story, '')));

  const record = dataOf(ev.decisionRecord);
  const conditions = (which: 'entry' | 'exit'): InspectorField[] => {
    if (!record) return [missing('Observed values', stateText(ev.decisionRecord, ''))];
    const rows = which === 'entry' ? record.entryConditions : record.exitConditions;
    if (!rows.length) return [missing('Observed values', 'none recorded')];
    return rows.map((c) =>
      c.observed === null
        ? missing(c.name, 'observed value not recorded')
        : rec(
            c.name,
            `${String(c.observed)}${c.threshold !== null ? ` vs ${String(c.threshold)}` : ''}` +
              (c.passed === null ? '' : c.passed ? ' · passed' : ' · failed'),
          ),
    );
  };
  const exitReason = story?.review?.closeReason;
  const exitFields = [
    ...(exitReason && visible(story?.review?.resolvedAtUtc, cut)
      ? [rec('Exit reason', exitReason)]
      : [missing('Exit reason', exitReason ? 'after the replay head' : 'not recorded')]),
    ...conditions('exit'),
  ];

  // Signals: this one's own lifecycle, every rejection that named it, and the competitors (gap).
  const signals: InspectorField[] = [];
  for (const e of (story?.timeline ?? []).filter((x) => visible(x.at, cut)))
    signals.push(rec(e.title, `${utc(msOf(e.at))}${e.detail ? ` · ${e.detail}` : ''}`));
  if (!story) signals.push(missing('Lifecycle', stateText(ev.story, '')));
  const rejections = dataOf(ev.rejections);
  if (rejections) {
    const shown = rejections.filter((r) => visible(r.createdAt, cut));
    if (!shown.length)
      signals.push(
        rec('Rejections', rejections.length ? 'none before the replay head' : 'none recorded'),
      );
    for (const r of shown)
      signals.push({
        label: `Rejected · account #${r.tradingAccountId}`,
        value: `${r.stage}${r.subStage ? ` · ${r.subStage}` : ''} · ${r.reason || 'reason not recorded'}`,
        kind: 'recorded',
        note: utc(msOf(r.createdAt)),
      });
  } else signals.push(missing('Rejections', stateText(ev.rejections, '')));
  const competitors = dataOf(ev.competitors);
  if (competitors)
    for (const c of competitors)
      signals.push(
        rec(
          `Competing #${c.tradeSignalId}`,
          `strategy #${c.strategyId} · ${c.direction} · ${c.status}${c.reason ? ` · ${c.reason}` : ''}`,
        ),
      );
  else signals.push(missing('Competing signals', stateText(ev.competitors, '')));

  // Risk checks: the story's gate verdicts.
  const risk: InspectorField[] = story
    ? story.gates.length
      ? story.gates
          .filter((g) => g.at === null || visible(g.at, cut))
          .map((g) => ({
            label: g.gate,
            value: `${g.passed ? 'passed' : 'failed'} · ${g.verdict}${g.detail ? ` · ${g.detail}` : ''}`,
            kind: 'recorded' as const,
            tone: g.passed ? undefined : ('neg' as const),
          }))
      : [missing('Risk checks', 'no gate verdicts recorded')]
    : [missing('Risk checks', stateText(ev.story, ''))];

  return [
    { id: 'decision', title: 'Decision', notice: DECISION_NOTICE, fields: decision },
    { id: 'entry-conditions', title: 'Entry conditions', fields: conditions('entry') },
    { id: 'exit-conditions', title: 'Exit conditions', fields: exitFields },
    { id: 'signals', title: 'Triggered and rejected signals', fields: signals },
    { id: 'risk', title: 'Risk checks', fields: risk },
    { id: 'regime', title: 'Market regime', fields: regimeFields(ev, signal.id) },
    { id: 'model', title: 'Model and prediction', fields: modelFields(ev, decidedMs) },
  ];
}

/** The regime the engine recorded for this signal's decision (the strategy's own consumer first). */
export function regimeFor(records: readonly RegimeRecord[], signalId: number): RegimeRecord | null {
  const mine = records.filter((r) => r.tradeSignalId === signalId);
  return mine.find((r) => r.consumerKind === 'Strategy') ?? mine[0] ?? null;
}

function regimeFields(ev: TradeEvidence, signalId: number): InspectorField[] {
  const records = dataOf(ev.regime);
  if (!records) return [missing('Regime', stateText(ev.regime, ''))];
  const r = regimeFor(records, signalId);
  if (!r) return [missing('Regime', 'no regime record was written for this decision')];
  const rows: InspectorField[] = [
    r.regime === null
      ? missing('Regime', 'no classification was available at the decision')
      : rec('Regime', String(r.regime), r.isStale ? 'stale at the decision' : undefined),
    isNum(r.confidence)
      ? rec('Confidence', r.confidence.toFixed(2))
      : missing('Confidence', 'not recorded'),
    isNum(r.stalenessSeconds)
      ? rec('Classified before the decision', `${Math.round(r.stalenessSeconds)} s`)
      : missing('Classified before the decision', 'not recorded'),
    rec('Classifier', `${r.classifier} ${r.classifierVersion}`),
  ];
  if (r.effect) rows.push(rec('Effect on the decision', r.effect));
  return rows;
}

function modelFields(ev: TradeEvidence, decidedMs: number | null): InspectorField[] {
  const signal = dataOf(ev.signal)!;
  if (signal.mlModelId === null) return [rec('Model', 'no model scored this signal')];
  const rows: InspectorField[] = [];
  const m = dataOf(ev.model);
  if (m) {
    const trainedMs = msOf(m.trainedAt);
    rows.push(
      rec(
        'Model',
        `#${m.id} · ${m.modelVersion ?? 'version not recorded'} · ${m.learnerArchitecture}`,
        trainedMs !== null && decidedMs !== null && trainedMs > decidedMs
          ? 'the model row is dated after the decision; only its id was recorded with the signal'
          : `trained ${utc(trainedMs)}`,
      ),
    );
  } else rows.push(missing('Model', `#${signal.mlModelId} · ${stateText(ev.model, '')}`));
  rows.push(
    signal.mlPredictedDirection
      ? rec('Predicted direction', String(signal.mlPredictedDirection))
      : missing('Predicted direction', 'not recorded'),
    isNum(signal.mlPredictedMagnitude)
      ? rec('Predicted magnitude', String(signal.mlPredictedMagnitude))
      : missing('Predicted magnitude', 'not recorded'),
    isNum(signal.mlConfidenceScore)
      ? rec('Model confidence', signal.mlConfidenceScore.toFixed(2))
      : missing('Model confidence', 'not recorded'),
  );
  return rows;
}
