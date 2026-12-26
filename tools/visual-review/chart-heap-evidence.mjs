// Offline only. Condense one HEAP long-run directory (tmp/heap-long) into the
// small evidence JSON committed under docs/chart-impl/evidence. Inputs per
// case: <case>.log.gz (Playwright list output + captured renderer trace),
// <case>.gctrace.json (chart-heap-gctrace.mjs) and, for chart cases,
// <case>.snapshots.json (chart-heap.mjs). Nothing is adjusted or subtracted.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const [dir, ...cases] = process.argv.slice(2);
if (!dir || !cases.length) throw new Error('Usage: chart-heap-evidence.mjs <dir> <case>...');
const read = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
const pick = (object, keys) => Object.fromEntries(keys.filter((k) => k in object).map((k) => [k, object[k]]));

const out = {};
for (const name of cases) {
  const log = gunzipSync(readFileSync(join(dir, name + '.log.gz'))).toString('utf8');
  const samples = log
    .split('\n')
    .filter((line) => /^\{"elapsedMs":/.test(line))
    .map((line) => JSON.parse(line));
  const heap = samples.map((s) => s.heap);
  const result = /^\s+[✓✘]\s+\d+ .*$/m.exec(log)?.[0].trim() ?? null;
  const [trace] = read(name + '.gctrace.json');
  const row = {
    result,
    heap,
    deltaBytes: heap[2] - heap[0],
    monotonic: heap[0] < heap[1] && heap[1] < heap[2],
    samples: samples.map((s) =>
      pick(s, ['elapsedMs', 'gcAt', 'ticks', 'requests', 'lastKey', 'resources', 'dom', 'pending', 'pollFailures', 'replay']),
    ),
    embedderHeapUsedSize: samples.map((s) => s.usage.embedderHeapUsedSize),
  };
  if (trace) {
    row.v8SpacesAfterForcedGc = {
      note: 'V8 --trace-gc-verbose after the last collection of each CDP collectGarbage; KB resolution',
      used: Object.fromEntries(
        ['old', 'code', 'trusted', 'largeObject', 'trustedLargeObject', 'all'].map((k) => [
          k,
          trace.samples.map((s) => s.spaces[k] ?? null),
        ]),
      ),
      deltaBytes: pick(trace.deltaBytes, ['old', 'code', 'trusted', 'largeObject', 'trustedLargeObject', 'all']),
    };
    row.tierUp = trace.intervals.map((i, n) => ({
      interval: ['warm-up to 10 min', '10 to 20 min', '20 to 30 min'][n],
      compiled: i.compiled,
      firstTimeCompiles: i.firstTimeCompiles,
      repeatCompiles: i.repeatCompiles,
      topRepeats: i.topRepeats.slice(0, 5),
      deopts: i.deopts,
      dependentDeopts: i.dependentDeopts,
      dependentReasons: i.dependentReasons,
    }));
  }
  if (existsSync(join(dir, name + '.snapshots.json'))) {
    const snap = read(name + '.snapshots.json');
    const changed = (rows) =>
      Object.fromEntries(
        Object.entries(rows)
          .filter(([, r]) => r.deltaBytes || r.counts[0] !== r.counts[2])
          .map(([k, r]) => [k, pick(r, ['counts', 'selfBytes', 'deltaBytes', 'mapCapacity'])]),
      );
    row.snapshot = {
      note: 'Shallow bytes per V8 snapshot node type and watched names, at 10, 20 and 30 min after forced GC',
      totals: Object.fromEntries(
        Object.entries(snap.totals).map(([k, r]) => [k, { selfBytes: r.selfBytes, deltaBytes: r.deltaBytes }]),
      ),
      watchedChanged: changed(snap.watched),
      tablesChanged: changed(snap.tables),
      growingConstructors: Object.fromEntries(
        Object.entries(snap.growingObjects)
          .sort((a, b) => b[1].deltaBytes - a[1].deltaBytes)
          .slice(0, 10)
          .map(([k, r]) => [k, { counts: r.counts, deltaBytes: r.deltaBytes, examplePath: r.examplePath }]),
      ),
      survivors: snap.survivors,
      survivorPaths: Object.entries(snap.survivorPaths)
        .sort((a, b) => b[1].selfBytes - a[1].selfBytes)
        .slice(0, 8)
        .map(([path, r]) => ({ path, ...r })),
      survivingInstructionStreams: {
        count: snap.survivingInstructionStreams.reduce((a, s) => a + s.count, 0),
        selfBytes: snap.survivingInstructionStreams.reduce((a, s) => a + s.selfBytes, 0),
        top: snap.survivingInstructionStreams.slice(0, 8),
      },
      paths: pick(snap.paths, ['TRACKED_LVIEWS', 'system / WeakArrayList', 'system / InstructionStream']),
    };
  }
  out[name] = row;
}
console.log(JSON.stringify(out, null, 1));
