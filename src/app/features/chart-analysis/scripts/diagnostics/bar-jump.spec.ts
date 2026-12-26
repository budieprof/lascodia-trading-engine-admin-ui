import { describe, expect, it } from 'vitest';

import {
  AFTER_HEAD,
  NOT_IN_RUN,
  NO_BAR_COMPILE,
  NO_BAR_RUNTIME,
  barJump,
  barTimeOf,
  editorErrorBar,
  errorJump,
  repaintJump,
  tradeJump,
} from './bar-jump';
import { H, T0, rawReport, run } from './diagnostics.fixtures';

describe('barTimeOf', () => {
  it('reads the output window, offset by its first bar_index', () => {
    const r = run({ firstIndex: 100 }).run;
    expect(barTimeOf(r, 102)).toBe(T0 + 102 * H);
    expect(barTimeOf(r, 99)).toBeNull();
    expect(barTimeOf(r, 105)).toBeNull();
  });

  it('falls back to the bars when the run exported no outputs', () => {
    const r = run({ outputs: 'none' }).run;
    expect(barTimeOf(r, 2)).toBe(T0 + 2 * H);
    expect(barTimeOf(null, 2)).toBeNull();
    expect(barTimeOf(r, null)).toBeNull();
  });
});

describe('barJump', () => {
  it('jumps to a bar the run holds', () => {
    expect(barJump(run().run, 3)).toEqual({
      state: 'ok',
      barIndex: 3,
      timeMs: T0 + 3 * H,
      reason: null,
    });
  });

  it('says why when there is no bar, the bar is not held, or it is after the replay head', () => {
    expect(barJump(run().run, null).reason).toBe(NO_BAR_RUNTIME);
    expect(barJump(run().run, -1).state).toBe('no-bar');
    expect(barJump(run().run, 40)).toMatchObject({ state: 'not-in-run', reason: NOT_IN_RUN });
    const head = T0 + 2 * H;
    expect(barJump(run().run, 2, head).state).toBe('ok');
    // No look-ahead: a bar after the head is not offered, and its time is withheld.
    expect(barJump(run().run, 3, head)).toEqual({
      state: 'after-head',
      barIndex: 3,
      timeMs: null,
      reason: AFTER_HEAD,
    });
  });
});

describe('errorJump', () => {
  it('is null for a run that did not fail', () => {
    expect(errorJump(run())).toBeNull();
  });

  it('gives a compile error its line and no bar', () => {
    const r = run({
      diagnostics: [{ code: 'E1', severity: 'error', message: 'Bad', line: 4, column: 2 }],
    });
    const j = errorJump(r)!;
    expect(j.kind).toBe('compile');
    expect(j.line).toEqual({ line: 4, column: 2 });
    expect(j.bar).toMatchObject({ state: 'no-bar', reason: NO_BAR_COMPILE });
  });

  it('gives a runtime error its line and its bar', () => {
    const r = run({
      runtimeError: { code: 'R', message: 'Div by zero', line: 9, column: 3, barIndex: 2 },
    });
    const j = errorJump(r)!;
    expect(j.kind).toBe('runtime');
    expect(j.line).toEqual({ line: 9, column: 3 });
    expect(j.lineReason).toBeNull();
    expect(j.bar).toMatchObject({ state: 'ok', barIndex: 2, timeMs: T0 + 2 * H });
  });

  it('does not open a library line in this script, and says so', () => {
    const r = run({
      runtimeError: { code: 'R', message: 'x', line: 9, column: 3, barIndex: 2, unit: 'me/lib/1' },
    });
    const j = errorJump(r)!;
    expect(j.line).toBeNull();
    expect(j.lineReason).toContain('me/lib/1');
  });

  it('says when the runtime error names no bar or no line', () => {
    const j = errorJump(run({ runtimeError: { code: 'R', message: 'x' } }))!;
    expect(j.bar.reason).toBe(NO_BAR_RUNTIME);
    expect(j.lineReason).toContain('did not say where');
  });
});

describe('editorErrorBar', () => {
  const r = run({ runtimeError: { code: 'R', message: 'x', line: 9, column: 3, barIndex: 1 } });
  it('gives the runtime error row its bar', () => {
    expect(editorErrorBar(r, 9)).toMatchObject({ state: 'ok', barIndex: 1 });
  });
  it('gives other rows and compile errors none', () => {
    expect(editorErrorBar(r, 8)).toBeNull();
    expect(editorErrorBar(run(), 9)).toBeNull();
  });
});

describe('tradeJump', () => {
  const r = run({ report: rawReport() });

  it('uses the report bar indexes for entry and exit', () => {
    const trade = r.strategy!.trades[0];
    const j = tradeJump(trade, r);
    expect(j.entry).toMatchObject({ state: 'ok', barIndex: 1, timeMs: T0 + H });
    expect(j.exit).toMatchObject({ state: 'ok', barIndex: 3, timeMs: T0 + 3 * H });
    expect(j.exitNote).toBeNull();
  });

  it('gives an open trade no exit, in words', () => {
    const j = tradeJump(r.strategy!.trades[1], r);
    expect(j.exit).toBeNull();
    expect(j.exitNote).toContain('Open trade');
  });

  it('matches the row times to the bars when the report has no bar index', () => {
    const trade = { ...r.strategy!.trades[0], number: 99 };
    const j = tradeJump(trade, r);
    expect(j.entry).toMatchObject({ state: 'ok', barIndex: 1, timeMs: T0 + H });
  });

  it('never offers a bar after the replay head', () => {
    const j = tradeJump(r.strategy!.trades[0], r, T0 + 2 * H);
    expect(j.entry.state).toBe('ok');
    expect(j.exit).toMatchObject({ state: 'after-head', timeMs: null });
  });

  it('never changes the trade', () => {
    const trade = r.strategy!.trades[0];
    const copy = structuredClone(trade);
    tradeJump(trade, r);
    expect(trade).toEqual(copy);
  });
});

describe('repaintJump', () => {
  it('points at the closed bar that changed', () => {
    const f = { plotTitle: 'Fast', barTime: T0 + H, barIndex: 1, before: 1, after: 2 };
    expect(repaintJump(f)).toMatchObject({ state: 'ok', barIndex: 1, timeMs: T0 + H });
    expect(repaintJump(f, T0).state).toBe('after-head');
  });
});
