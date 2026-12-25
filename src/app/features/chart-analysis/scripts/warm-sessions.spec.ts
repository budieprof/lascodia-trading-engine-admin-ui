import { describe, expect, it } from 'vitest';

import type { ScriptSessionFrame } from '@core/api/scripting.types';
import type { PineScriptOutputs } from '@shared/pine-chart/model/pine-outputs.types';
import type { ChartScriptResult } from './chart-script.model';
import { markUnconfirmed } from './realtime-truth';
import {
  WarmSessionBook,
  applyFrame,
  drawingsOf,
  formingIndexOf,
  mergeBars,
} from './warm-sessions';

const H = 3_600_000;
const T0 = Date.UTC(2026, 9, 9, 0);

/** Raw engine outputs (the wire shape the normaliser reads) for bars [first, first+values.length). */
function rawOutputs(first: number, values: number[], extra: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    bars: { firstIndex: first, times: values.map((_, i) => T0 + (first + i) * H), timeframe: '60' },
    plots: [
      {
        id: 0,
        title: 'SMA',
        plotNumber: 0,
        style: 'line',
        lineStyle: 'solid',
        lineWidth: 1,
        offset: 0,
        display: ['all'],
        color: '#2962FFFF',
        values,
      },
    ],
    ...extra,
  };
}

function outputs(first: number, values: number[]): PineScriptOutputs {
  return {
    schemaVersion: 1,
    bars: { firstIndex: first, times: values.map((_, i) => T0 + (first + i) * H), timeframe: '60' },
    plots: [
      {
        id: 0,
        title: 'SMA',
        plotNumber: 0,
        style: 'line',
        lineStyle: 'solid',
        lineWidth: 1,
        offset: 0,
        display: ['all'],
        forceOverlay: false,
        trackPrice: false,
        histBase: 0,
        join: false,
        color: '#2962FFFF',
        colors: null,
        values,
      },
    ],
    markers: [],
    candles: [],
    backgrounds: [],
    barColors: [],
    hlines: [],
    fills: [],
    labels: [],
    lines: [],
    boxes: [],
    polylines: [],
    linefills: [],
    tables: [],
    alertConditions: [{ id: 0, title: 'Cross', message: 'x' }],
    alerts: [],
    droppedAlerts: 0,
    logs: [],
    droppedLogs: 0,
  };
}

function bar(i: number, c: number) {
  return { t: T0 + i * H, o: c, h: c, l: c, c, v: 1 };
}

function result(values: number[]): ChartScriptResult {
  return {
    title: 'SMA',
    kind: 'indicator',
    overlay: true,
    compile: null,
    inputs: [],
    diagnostics: [],
    error: null,
    errorAt: null,
    errorUnit: null,
    errorStack: [],
    strategy: null,
    run: {
      compile: null,
      bars: values.map((v, i) => bar(i, v)),
      outputs: outputs(0, values),
      report: null,
      trace: [],
      profile: [],
      runtimeError: null,
      elapsedMs: 5,
    },
    session: {
      id: 's1',
      warm: true,
      delta: false,
      fromBar: 0,
      barIndex: values.length - 1,
      lastBarForming: true,
      seq: 0,
    },
  };
}

function frame(
  seq: number,
  fromBar: number,
  values: number[],
  over: Partial<ScriptSessionFrame> = {},
): ScriptSessionFrame {
  return {
    sessionId: 's1',
    seq,
    fromBar,
    barIndex: fromBar + values.length - 1,
    lastBarForming: true,
    bars: values.map((v, i) => bar(fromBar + i, v)),
    outputsDelta: rawOutputs(fromBar, values) as never,
    reset: false,
    ...over,
  };
}

describe('WarmSessionBook', () => {
  it('routes consecutive frames to their script, asks a resync after a gap and ignores repeats', () => {
    const book = new WarmSessionBook();
    book.attach('mine:7', result([1, 2, 3]).session, 1000);

    expect(book.decide(frame(1, 2, [3.5]))).toEqual({ kind: 'apply', key: 'mine:7' });
    book.applied('mine:7', frame(1, 2, [3.5]), 2000);
    expect(book.decide(frame(1, 2, [3.5]))).toEqual({ kind: 'ignore' });
    expect(book.decide(frame(4, 2, [3.6]))).toEqual({
      kind: 'resync',
      key: 'mine:7',
      sessionId: 's1',
      sinceSeq: 1,
    });
    expect(book.decide({ ...frame(2, 0, []), sessionId: 'other' })).toEqual({ kind: 'ignore' });
    expect(book.decide(frame(2, 0, [], { reset: true, note: 'idle' }))).toEqual({
      kind: 'ended',
      key: 'mine:7',
      note: 'idle',
    });
  });

  it('a run without a warm session detaches the script; a new session replaces the old one', () => {
    const book = new WarmSessionBook();
    book.attach('k', result([1]).session, 0);
    const replaced = book.attach(
      'k',
      {
        id: 's2',
        warm: true,
        delta: false,
        fromBar: 0,
        barIndex: 0,
        lastBarForming: false,
        seq: 3,
      },
      10,
    );
    expect(replaced?.sessionId).toBe('s1');
    expect(book.keyOf('s1')).toBeNull();
    expect(book.get('k')?.seq).toBe(3);

    const gone = book.attach(
      'k',
      {
        id: null,
        warm: false,
        delta: false,
        fromBar: 0,
        barIndex: 0,
        lastBarForming: false,
        seq: 0,
        note: 'off',
      },
      20,
    );
    expect(gone?.sessionId).toBe('s2');
    expect(book.get('k')).toBeNull();
  });

  it('a session is live while it has been heard from recently', () => {
    const book = new WarmSessionBook();
    book.attach('k', result([1]).session, 1000);
    expect(book.isLive('k', 50_000, 60_000)).toBe(true);
    expect(book.isLive('k', 70_000, 60_000)).toBe(false);
    book.touch('k', 70_000);
    expect(book.isLive('k', 70_000, 60_000)).toBe(true);
  });
});

describe('applyFrame', () => {
  it('replaces the run from the frame’s first bar: the forming bar confirmed and a new one forming', () => {
    const r = result([1, 2, 3]);
    // Bar 2 (forming) closed at 3.4; bar 3 forms at 3.6.
    const next = applyFrame(r, frame(1, 2, [3.4, 3.6]))!.result;

    expect(next.run!.bars.map((b) => b.c)).toEqual([1, 2, 3.4, 3.6]);
    expect(next.run!.outputs!.plots[0].values).toEqual([1, 2, 3.4, 3.6]);
    expect(next.run!.outputs!.bars.firstIndex).toBe(0);
    expect(next.run!.outputs!.bars.times).toHaveLength(4);
    expect(next.session).toBe(r.session);
    // The run it came from is untouched (the chart's previous copy stays valid until replaced).
    expect(r.run!.outputs!.plots[0].values).toEqual([1, 2, 3]);
  });

  it('a frame that would leave a hole is refused (resync instead)', () => {
    expect(applyFrame(result([1, 2, 3]), frame(1, 5, [9]))).toBeNull();
  });

  it('an empty frame keeps the bars and takes the whole-exported state', () => {
    const next = applyFrame(result([1, 2, 3]), {
      ...frame(1, 3, []),
      outputsDelta: rawOutputs(3, [], { labels: [] }) as never,
    })!.result;
    expect(next.run!.outputs!.plots[0].values).toEqual([1, 2, 3]);
  });
});

describe('applyFrame — SS-I5 patch frames', () => {
  const label = (id: number, text: string, bar = 0) => ({
    id,
    x: { value: bar, barIndex: bar, time: T0 + bar * H },
    y: 1,
    text,
    color: '#FF0000FF',
    textColor: '#FFFFFFFF',
    createdBar: bar,
  });
  const alert = (bar: number) => ({
    source: 'alertcondition',
    message: `a${bar}`,
    barIndex: bar,
    isRealtime: true,
    isConfirmed: false,
  });

  /** A run of 3 bars holding labels 1-3 and two alerts, as the engine sent them. */
  function labelled() {
    const raw = rawOutputs(0, [1, 2, 3], {
      labels: [label(1, 'one'), label(2, 'two'), label(3, 'forming', 2)],
      alerts: [alert(0), alert(1)],
    });
    const full = frame(1, 2, [3], { outputsDelta: raw as never });
    return applyFrame(result([1, 2, 3]), full)!;
  }

  it('folds changed drawings by id, drops the removed ones and appends the new alerts', () => {
    const first = labelled();
    const patch = frame(2, 2, [3.2], {
      patch: true,
      outputsDelta: rawOutputs(2, [3.2], {
        labels: [label(3, 'moved', 2), label(4, 'new', 2)],
        alerts: [alert(2)],
      }) as never,
      removed: { labels: [2] },
      alertsRetained: 3,
    });
    const next = applyFrame(first.result, patch, first.drawings)!;
    const out = next.result.run!.outputs!;
    expect(out.labels.map((l) => [l.id, l.text])).toEqual([
      [1, 'one'],
      [3, 'moved'],
      [4, 'new'],
    ]);
    expect(out.alerts.map((a) => a.message)).toEqual(['a0', 'a1', 'a2']);
    expect(out.plots[0].values).toEqual([1, 2, 3.2]);
    expect(next.drawings.labels.map((l) => l.id)).toEqual([1, 3, 4]);
  });

  it('trims alerts to what the run keeps', () => {
    const first = labelled();
    const patch = frame(2, 2, [3], {
      patch: true,
      outputsDelta: rawOutputs(2, [3], { alerts: [alert(2)] }) as never,
      alertsRetained: 2,
    });
    expect(
      applyFrame(first.result, patch, first.drawings)!.result.run!.outputs!.alerts.map(
        (a) => a.message,
      ),
    ).toEqual(['a1', 'a2']);
  });

  it('folds into the drawings as sent, not the faded copies on the chart', () => {
    const first = labelled();
    // The chart marks the forming bar's label unconfirmed (faded) — what scriptRuns holds.
    const shown = {
      ...first.result,
      run: { ...first.result.run!, outputs: markUnconfirmed(first.result.run!.outputs!, 2) },
    };
    expect(shown.run.outputs.labels[2].color).not.toBe('#FF0000FF');
    // The bar closes; the label is unchanged, so the patch does not resend it.
    const patch = frame(2, 2, [3, 4], {
      patch: true,
      outputsDelta: rawOutputs(2, [3, 4]) as never,
      lastBarForming: true,
    });
    const next = applyFrame(shown, patch, first.drawings)!;
    expect(next.result.run!.outputs!.labels[2].color).toBe('#FF0000FF');
  });

  it('a patch without the drawings it applies to is refused (resync instead)', () => {
    const first = labelled();
    expect(applyFrame(first.result, frame(2, 2, [3], { patch: true }), null)).toBeNull();
  });

  it('a full frame replaces the drawings whole', () => {
    const first = labelled();
    const full = frame(2, 2, [3], {
      outputsDelta: rawOutputs(2, [3], { labels: [label(9, 'only')] }) as never,
    });
    const next = applyFrame(first.result, full, first.drawings)!;
    expect(next.result.run!.outputs!.labels.map((l) => l.id)).toEqual([9]);
    expect(next.drawings).toEqual(drawingsOf(next.result.run!.outputs));
  });
});

describe('mergeBars / formingIndexOf', () => {
  it('a re-sent bar replaces the old copy', () => {
    expect(mergeBars([bar(0, 1), bar(1, 2)], [bar(1, 2.5), bar(2, 3)]).map((b) => b.c)).toEqual([
      1, 2.5, 3,
    ]);
    expect(mergeBars([bar(0, 1)], []).map((b) => b.c)).toEqual([1]);
  });

  it('the forming bar is the run’s last when the engine says the last bar forms', () => {
    expect(formingIndexOf(result([1, 2, 3]), true)).toBe(2);
    expect(formingIndexOf(result([1, 2, 3]), false)).toBeNull();
  });
});
