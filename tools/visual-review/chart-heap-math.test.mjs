import assert from 'node:assert/strict';
import test from 'node:test';
import {
  orderedHashMapBytes,
  orderedHashMapCapacity,
  simulateOrderedHash,
} from './chart-heap-math.mjs';

test('table bytes recorded for TRACKED_LVIEWS are V8 capacities 4096 and 8192', () => {
  assert.equal(orderedHashMapBytes(4096), 57_364);
  assert.equal(orderedHashMapBytes(8192), 114_708);
  assert.equal(orderedHashMapCapacity(57_364), 4096);
  assert.equal(orderedHashMapCapacity(114_708), 8192);
  // The empty-ish 76-byte tables in the chart are capacity 4.
  assert.equal(orderedHashMapCapacity(76), 4);
  assert.equal(orderedHashMapCapacity(1234), null);
});

// A registry of ~2,110 live views with ~40 views replaced per layout switch,
// the turnover measured in heap-angular-views.json.
function churn(live, turnover, switches) {
  const ops = Array.from({ length: live }, () => 'add');
  for (let s = 0; s < switches; s++) {
    for (let i = 0; i < turnover; i++) ops.push('remove');
    for (let i = 0; i < turnover; i++) ops.push('add');
  }
  return simulateOrderedHash(ops);
}

test('a steady registry above half of 4096 doubles once, then stays bounded', () => {
  const capacities = new Set(churn(2110, 40, 10_000).capacities.slice(2110));
  // One step from 4096 to 8192, never further, over 10,000 switches.
  assert.deepEqual([...capacities].sort((a, b) => a - b), [4096, 8192]);
  const final = churn(2110, 40, 10_000);
  assert.equal(final.capacity, 8192);
  assert.equal(final.live, 2110);
});

test('the same churn below half of 4096 never doubles', () => {
  const run = churn(2000, 40, 10_000);
  assert.equal(
    run.capacities.slice(2000).reduce((a, b) => Math.max(a, b)),
    4096,
  );
});

test('a registry that really grows keeps doubling', () => {
  const ops = Array.from({ length: 20_000 }, () => 'add');
  assert.equal(simulateOrderedHash(ops).capacity, 32_768);
});
