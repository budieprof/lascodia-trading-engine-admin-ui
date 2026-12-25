import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTrace, summarise, unwrap } from './chart-heap-gctrace.mjs';

const P = '  pw:browser [pid=1][out] ';
const iso = '[7:0xabc]';
const stats = (old, code, trusted) =>
  [
    `${iso} Old space,                  used:  ${old} KB, available:*     1 KB, committed:  9 KB`,
    `${iso} Code space,                 used:   ${code} KB, available:*     0 KB, committed:  9 KB`,
    `${iso} Trusted space,              used:   ${trusted} KB, available:*     0 KB, committed:  9 KB`,
    `${iso} All spaces,                 used:  ${old + code + trusted} KB, available:* 9 KB, committed:  9 KB`,
  ].map((line) => P + line + ' +0ms');
const forced = (ms, old, code, trusted) => [
  // CDP collectGarbage runs two reducing collections; the last one counts.
  P + `${iso}    ${ms} ms: Mark-Compact (reduce) 55.3 (78.5) -> 44.5 (48.0) MB, pooled: 0.0 MB, 18.67 / 0.06 ms (average mu = 0.994, current mu = 0.995) low memory notification; GC in old space requested +0ms`,
  ...stats(old + 5, code + 5, trusted + 5),
  P + `${iso}    ${ms + 12} ms: Mark-Compact (reduce) 44.5 (48.0) -> 44.4 (46.7) MB, pooled: 0.0 MB, 12.16 / 0.00 ms (average mu = 0.989, current mu = 0.008) low memory notification; GC in old space requested +0ms`,
  ...stats(old, code, trusted),
];
const compile = (fn, sfi, target = 'MAGLEV') =>
  P +
  `[completed compiling 0x1 <JSFunction ${fn} (sfi = ${sfi})> (target ${target}) - took 0.000, 0.093, 0.002 ms] +0ms`;

test('strips the Playwright browser prefix and suffix', () => {
  assert.equal(unwrap(P + 'hello +12ms'), 'hello');
});

test('keeps the final collection of each forced group and counts tier-up between them', () => {
  const lines = [
    ...forced(1000, 100, 10, 20), // warm-up
    compile('a', '0x1'),
    P + `${iso}    5000 ms: Incremental Mark-Compact 1 (2) -> 1 (2) MB, finalize incremental marking via stack guard; GC in old space requested +0ms`,
    ...stats(999, 999, 999), // an ordinary GC never becomes a sample
    ...forced(600000, 100, 12, 21),
    compile('a', '0x1'), // a repeat
    compile('b', '0x2', 'TURBOFAN_JS'),
    P + '[bailout (kind: deopt-eager, reason: wrong map): begin. deoptimizing 0x1 <JSFunction a (sfi = 0x1)>] +0ms',
    P + '[marking dependent code 0x1 <Code MAGLEV> (0x1 <SharedFunctionInfo a>) (opt id 1) for deoptimization, reason: embedded weak objects cleared] +0ms',
    ...forced(1200000, 99, 14, 22),
    compile('c', '0x3'),
    ...forced(1800000, 101, 16, 23),
  ].join('\n');
  const [row] = parseTrace(lines);
  assert.equal(row.forced.length, 4);
  const summary = summarise(row);
  assert.deepEqual(
    summary.samples.map((s) => [s.collections, s.spaces.old / 1024, s.spaces.code / 1024]),
    [
      [2, 100, 12],
      [2, 99, 14],
      [2, 101, 16],
    ],
  );
  assert.equal(summary.deltaBytes.code, 4 * 1024);
  assert.equal(summary.deltaBytes.old, 1024);
  const [, second, third] = summary.intervals;
  assert.deepEqual(second.compiled, { MAGLEV: 1, TURBOFAN_JS: 1 });
  assert.equal(second.firstTimeCompiles, 1);
  assert.equal(second.repeatCompiles, 1);
  assert.deepEqual(second.topRepeats, [['a', 1]]);
  assert.equal(second.deopts, 1);
  assert.deepEqual(second.dependentReasons, { 'embedded weak objects cleared': 1 });
  assert.equal(third.firstTimeCompiles, 1);
});
