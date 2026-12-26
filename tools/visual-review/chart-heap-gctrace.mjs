// Offline only. Reads the Chromium stdout captured with DEBUG=pw:browser
// from a playwright.heap.config.ts run with CHART_HEAP_GCTRACE=1, which adds
// --trace-gc --trace-gc-verbose --trace-gc-ignore-scavenger --trace-opt
// --trace-deopt to the renderer. Reports V8 space usage after each forced GC
// (CDP HeapProfiler.collectGarbage logs "low memory notification") and the
// tier-up activity between them. Diagnostic only: never decides the gate.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SPACES = {
  'Old space': 'old',
  'Code space': 'code',
  'Large object space': 'largeObject',
  'Code large object space': 'codeLargeObject',
  'Trusted space': 'trusted',
  'Trusted large object space': 'trustedLargeObject',
  'New space': 'new',
  'New large object space': 'newLargeObject',
  'All spaces': 'all',
};
const FORCED = /low memory notification/;
// Forced collections from one CDP call follow each other within milliseconds.
const GROUP_GAP_MS = 2000;

/** Strip the Playwright debug prefix and suffix from one captured line. */
export function unwrap(line) {
  return line
    .replace(/^.*?pw:browser \[pid=\d+\]\[(?:out|err)\] /, '')
    .replace(/ \+\d+m?s$/, '')
    .trimEnd();
}

/** Parse captured renderer output into forced-GC samples per isolate. */
export function parseTrace(text) {
  const isolates = new Map();
  let current; // isolate receiving the untagged --trace-opt lines
  let block; // space statistics after the last mark-compact line
  const isolate = (key) => {
    let row = isolates.get(key);
    if (!row) {
      row = { isolate: key, forced: [], activity: [newActivity()] };
      isolates.set(key, row);
    }
    return row;
  };
  for (const raw of text.split('\n')) {
    const line = unwrap(raw);
    const gc = /^\[(\d+:0x[0-9a-f]+)\]\s+(\d+) ms: (?:Incremental )?Mark-Compact/.exec(line);
    if (gc) {
      const row = isolate(gc[1]);
      current = row;
      block = FORCED.test(line) ? { ms: Number(gc[2]), spaces: {} } : undefined;
      if (block) {
        const last = row.forced.at(-1);
        if (last && block.ms - last.ms < GROUP_GAP_MS) last.collections++;
        else {
          row.forced.push({ ms: block.ms, collections: 1, spaces: {} });
          row.activity.push(newActivity());
        }
        block.target = row.forced.at(-1);
      }
      continue;
    }
    const space = /^\[(\d+:0x[0-9a-f]+)\] ([A-Za-z ]+?),\s+used:\s+(\d+) KB/.exec(line);
    if (space) {
      const name = SPACES[space[2]];
      // The final collection of a group overwrites earlier ones.
      if (block && name && isolates.get(space[1])?.forced.includes(block.target))
        block.target.spaces[name] = Number(space[3]) * 1024;
      if (space[2] === 'All spaces') block = undefined;
      continue;
    }
    if (!current) continue;
    const activity = current.activity.at(-1);
    const done = /^\[completed (?:compiling|optimizing) .*?<JSFunction ?([^ >]*) \(sfi = (0x[0-9a-f]+)\)>.*?\(target (\w+)\)/.exec(
      line,
    );
    if (done) {
      const [, fn, sfi, target] = done;
      activity.compiled[target] = (activity.compiled[target] ?? 0) + 1;
      const key = target + ' ' + sfi;
      activity.keys.push({ key, fn: fn || '(anonymous)' });
      continue;
    }
    if (/^\[bailout \(kind: /.test(line)) {
      activity.deopts++;
      const reason = /reason: ([^)]*)\)/.exec(line)?.[1] ?? 'unknown';
      activity.deoptReasons[reason] = (activity.deoptReasons[reason] ?? 0) + 1;
      continue;
    }
    if (/^\[marking dependent code .* for deoptimization/.test(line)) {
      activity.dependentDeopts++;
      const reason = /reason: (.*)\]?$/.exec(line)?.[1]?.replace(/\]$/, '') ?? 'unknown';
      activity.dependentReasons[reason] = (activity.dependentReasons[reason] ?? 0) + 1;
    }
  }
  return [...isolates.values()];
}

function newActivity() {
  return {
    compiled: {},
    keys: [],
    deopts: 0,
    deoptReasons: {},
    dependentDeopts: 0,
    dependentReasons: {},
  };
}

/**
 * Summarise one isolate. The last three forced groups are the 10, 20 and 30
 * minute samples; earlier ones are warm-up. Activity before a group happened
 * in the interval that ends at that group.
 */
export function summarise(row, samples = 3) {
  const offset = row.forced.length - samples;
  if (offset < 0) throw new Error('Expected at least ' + samples + ' forced GC groups');
  const seen = new Set();
  const intervals = row.activity.map((activity, i) => {
    let first = 0;
    let repeat = 0;
    const repeats = {};
    const bySfi = {};
    for (const { key, fn } of activity.keys) {
      if (seen.has(key)) {
        repeat++;
        repeats[fn] = (repeats[fn] ?? 0) + 1;
        const sfi = key.split(' ')[1] + ' ' + fn;
        bySfi[sfi] = (bySfi[sfi] ?? 0) + 1;
      } else {
        seen.add(key);
        first++;
      }
    }
    return {
      endsAtForcedGroup: i < row.forced.length ? i : null,
      compiled: activity.compiled,
      firstTimeCompiles: first,
      repeatCompiles: repeat,
      topRepeats: Object.entries(repeats)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8),
      // Per SharedFunctionInfo (all tiers): anonymous closures are only
      // distinguishable this way; map addresses with chart-heap-v8log.mjs.
      topRepeatSfis: Object.entries(bySfi)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 25),
      deopts: activity.deopts,
      deoptReasons: activity.deoptReasons,
      dependentDeopts: activity.dependentDeopts,
      dependentReasons: activity.dependentReasons,
    };
  });
  const measured = row.forced.slice(offset);
  const names = Object.keys(measured.at(-1).spaces);
  return {
    isolate: row.isolate,
    forcedGroups: row.forced.length,
    samples: measured.map(({ ms, collections, spaces }) => ({ ms, collections, spaces })),
    deltaBytes: Object.fromEntries(
      names.map((name) => [name, measured.at(-1).spaces[name] - measured[0].spaces[name]]),
    ),
    // Interval i ends at forced group i. Keep the two measured intervals
    // (10→20 and 20→30 minutes) and the one ending at the first sample.
    intervals: intervals.slice(offset, offset + samples),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const samples = Number(args.find((a) => a.startsWith('--samples='))?.slice(10) ?? 3);
  const files = args.filter((a) => !a.startsWith('--'));
  if (!files.length) throw new Error('Expected captured pw:browser logs');
  const text = files.map((file) => readFileSync(file, 'utf8')).join('\n');
  const rows = parseTrace(text).filter((row) => row.forced.length >= samples);
  console.log(JSON.stringify(rows.map((row) => summarise(row, samples)), null, 2));
}
