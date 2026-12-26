import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate } from './chart-heap-soak.mjs';

const run = (heaps, quotesPer10 = 600) =>
  heaps.map((heap, i) => ({
    elapsedMs: (i + 1) * 600000,
    heap,
    failures: 0,
    mismatches: 0,
    dom: { documents: 4 },
    quoteFrames: { frames: 0, quotes: (i + 1) * quotesPer10 },
  }));

test('levels off only when no three-sample window of the last hour rises', () => {
  const flatEnd = [...Array.from({ length: 18 }, (_, i) => 1000 + i * 10), ...[1200, 1190, 1200, 1195, 1200, 1199, 1201]];
  const ok = evaluate(run(flatEnd), { pollFailures: [] });
  assert.equal(ok.isValid, true);
  assert.equal(ok.lastHourWindows.length, 5);
  assert.equal(ok.verdict, 'LEVELS OFF');
  assert.equal(ok.bar30.rising, true, 'the 10/20/30 bar is reported unchanged');
  const rising = evaluate(run(Array.from({ length: 25 }, (_, i) => 1000 + i)), { pollFailures: [] });
  assert.equal(rising.verdict, 'DOES NOT LEVEL OFF');
});

test('invalid when quotes are not delivered in the page or polls fail', () => {
  const heaps = Array.from({ length: 25 }, () => 1000);
  assert.equal(evaluate(run(heaps, 300), { pollFailures: [] }).verdict, 'INVALID');
  assert.equal(evaluate(run(heaps), { pollFailures: ['500 /x'] }).verdict, 'INVALID');
});
