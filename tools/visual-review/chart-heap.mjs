// Offline only. Supply heap-{1,2,3}.heapsnapshot from ONE mocked chart feed
// in time order. V8 IDs belong to one isolate. Keep raw files out of Git.
// Shallow sizes, native allocations and Runtime.getHeapUsage have different
// accounting. This report is diagnostic and never decides CH-0.sustained.
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (files.length !== 3) throw new Error('Expected the 10, 20 and 30 minute snapshot paths');

const watchedObjects = new Set([
  'ChartAnalysisPageComponent',
  'ChartHostComponent',
  'TradeLayersLoader',
  'ChartDisplayLayer',
  'LabelMetrics',
  'LiveRerunScheduler',
  'ChartScheduler',
  'ScriptRenderer',
  'ScriptLayers',
  'ChartScriptEngine',
  'Subscriber',
  'SafeSubscriber',
  'OperatorSubscriber',
  'Subscription',
  'ChartUndoController',
  'UndoHistory',
  'ZoneTask',
]);
const watchedNative = new Set([
  'blink::XHRReplayData',
  'blink::NetworkResourcesData::ResourceData',
  'XMLHttpRequest',
  'EventListener',
  'V8EventListener',
  'ResizeObserver',
  'TextMetrics',
  'system / WeakArrayList',
]);
const tracked = new Map([
  ['system / Context', ['TRACKED_LVIEWS']],
  ['LabelMetrics', ['widths']],
  ['ChartScriptEngine', ['formingByKey', 'resyncing', 'runsInFlight']],
  ['LiveRerunScheduler', ['state']],
  ['ScriptLayers', ['renderers']],
  ['_ChartHostComponent', ['computedCache', 'tradingDates']],
  ['WarmSessionBook', ['byKey']],
]);
const first = new Set();
const middle = new Map();
const survivors = {};
const paths = {};
const add = (group, key, size) => {
  const row = (group[key] ??= { count: 0, selfBytes: 0 });
  row.count++;
  row.selfBytes += size;
};

function sample(file, index) {
  const snap = JSON.parse(readFileSync(file, 'utf8'));
  const { nodes, edges, strings } = snap;
  const { node_fields, node_types, edge_fields, edge_types } = snap.snapshot.meta;
  const width = node_fields.length;
  const stride = edge_fields.length;
  const count = nodes.length / width;
  const field = (key) => {
    const offset = node_fields.indexOf(key);
    if (offset < 0) throw new Error('Missing heap field ' + key);
    return (i) => nodes[i * width + offset];
  };
  const kind = field('type');
  const title = field('name');
  const id = field('id');
  const bytes = field('self_size');
  const length = field('edge_count');
  const type = (i) => node_types[0][kind(i)];
  const name = (i) => strings[title(i)];
  const edgeType = (k) => edge_types[0][edges[k]];
  const target = (k) => edges[k + 2] / width;
  const edgeName = (k) =>
    ['hidden', 'element'].includes(edgeType(k)) ? '' : strings[edges[k + 1]];
  const offsets = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) offsets[i + 1] = offsets[i] + length(i) * stride;
  const totals = {};
  const watched = {};
  const tables = {};
  const groups = {};
  const largest = {};
  // Only the final snapshot needs paths. Walk from GC roots in breadth-first
  // order, retaining one shortest path per node, excluding weak edges.
  const incoming = new Uint32Array(count);
  if (index === 2) {
    const queue = new Uint32Array(count);
    let end = 1;
    for (let p = 0; p < end; p++) {
      const i = queue[p];
      for (let k = offsets[i]; k < offsets[i + 1]; k += stride) {
        const child = target(k);
        if (!child || incoming[child] || ['weak', 'shortcut'].includes(edgeType(k))) continue;
        incoming[child] = k + 1;
        queue[end++] = child;
      }
    }
  }
  function path(i) {
    const result = [];
    for (let depth = 0; i && depth < 16; depth++) {
      // Suppress addresses, raw strings, page URLs and DOM markup.
      const label = ['object', 'native', 'code', 'closure'].includes(type(i))
        ? name(i)
            .split(/ @| \/ https?:|</)[0]
            .slice(0, 65) || type(i)
        : type(i);
      result.push(label);
      if (!incoming[i] || label === 'blink::DevToolsSession' || label.startsWith('Window')) break;
      const k = incoming[i] - 1;
      const key = edgeName(k);
      if (/^[A-Za-z_$][\w$]{0,40}$/.test(key)) result.push('.' + key);
      let lo = 0;
      let hi = count;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1;
        if (offsets[mid] > k) hi = mid;
        else lo = mid;
      }
      i = lo;
    }
    if (result.at(-1)?.startsWith('.')) result.push('…');
    return result.reverse().join(' → ').replaceAll(' → .', '.');
  }

  for (let i = 0; i < count; i++) {
    const t = type(i);
    const n = name(i);
    const size = bytes(i);
    add(totals, t, size);
    if (
      (t === 'object' && watchedObjects.has(n.replace(/^_/, ''))) ||
      (t === 'native' && watchedNative.has(n)) ||
      (t === 'code' && n === 'system / InstructionStream')
    ) {
      add(watched, n, size);
      if (index === 2 && !paths[n]) paths[n] = path(i);
    }
    const properties =
      t === 'object' && tracked.get(n.startsWith('system / Context') ? 'system / Context' : n);
    if (properties) {
      for (let k = offsets[i]; k < offsets[i + 1]; k += stride) {
        const label = edgeName(k);
        if (!properties.includes(label)) continue;
        const map = target(k);
        if (!['Map', 'Set'].includes(name(map))) continue;
        for (let j = offsets[map]; j < offsets[map + 1]; j += stride) {
          if (edgeName(j) !== 'table') continue;
          const table = target(j);
          tables[label] = { edges: length(table), selfBytes: bytes(table) };
          if (index === 2) paths[label] = path(table);
        }
      }
    }
    // Objects absent at 10 min, alive at 20 min and still live at 30 min.
    const key = id(i);
    if (!index) first.add(key);
    else if (!first.has(key)) {
      if (index === 1) middle.set(key, t);
      else if (middle.get(key) === t) {
        if (
          (n === 'system / InstructionStream' || n === 'system / WeakArrayList') &&
          size > (largest[n] ?? 0)
        ) {
          largest[n] = size;
          paths[n] = path(i);
        }
        add(survivors, t, size);
        if (['array', 'closure', 'object'].includes(t)) add(groups, path(i), size);
      }
    }
  }
  return { totals, watched, tables, ...(index === 2 ? { groups } : {}) };
}

const samples = files.map(sample);
const rows = (field) => {
  const keys = new Set(samples.flatMap((sample) => Object.keys(sample[field])));
  return Object.fromEntries(
    [...keys].sort().map((name) => {
      const values = samples.map((sample) => sample[field][name]);
      const selfBytes = values.map((v) => v?.selfBytes ?? 0);
      return [
        name,
        {
          counts: values.map((v) => v?.count ?? v?.edges ?? 0),
          selfBytes,
          deltaBytes: selfBytes[2] - selfBytes[0],
        },
      ];
    }),
  );
};
console.log(
  JSON.stringify(
    {
      totals: rows('totals'),
      watched: rows('watched'),
      tables: rows('tables'),
      survivors,
      survivorPaths: samples[2].groups,
      paths,
    },
    null,
    2,
  ),
);
