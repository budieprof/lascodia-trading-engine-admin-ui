// Offline only. Supply heap-{1,2,3}.heapsnapshot.gz from ONE mocked chart feed
// in time order. V8 IDs belong to one isolate. Keep raw files out of Git.
// Shallow sizes, native allocations and Runtime.getHeapUsage have different
// accounting. This report is diagnostic and never decides CH-0.sustained.
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { orderedHashMapCapacity } from './chart-heap-math.mjs';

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
  'ChartSessionStore',
  'ChartWorkspaceSync',
  'AnimationRendererFactory',
  'BaseAnimationRenderer',
  'HttpRequest',
  'HttpParams',
  'HttpHeaders',
  'HttpContext',
  'Observable',
  'ConsumerObserver',
  'CandleFeedService',
  'WarmSessionBook',
  'ChartReplayRuns',
  'ReplayScriptSessions',
  'EventMarksRenderer',
  'TradeLinkRenderer',
  'TradeMarksPrimitive',
  'Map',
  'Set',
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
  'blink::DevToolsSession',
  'blink::InspectorNetworkAgent',
  'blink::NetworkResourcesData',
  'blink::NetworkResourcesData::ResourceData',
  'XMLHttpRequest',
  'EventListener',
  'V8EventListener',
  'ResizeObserver',
  'TextMetrics',
]);
const tracked = new Map([
  ['system / Context', ['TRACKED_LVIEWS', 'handledEventElements']],
  ['AnimationRendererFactory', ['_rendererCache']],
  ['LabelMetrics', ['widths']],
  ['ChartScriptEngine', ['formingByKey', 'resyncing', 'runsInFlight']],
  ['LiveRerunScheduler', ['state']],
  ['ScriptLayers', ['renderers', 'given']],
  ['ChartHostComponent', ['computedCache', 'tradingDates']],
  ['ChartAnalysisPageComponent', ['subscribedSymbols', 'calendars', 'panelFactsMemo']],
  ['ChartScheduler', ['jobs']],
  ['CandleFeedService', ['cache', 'learning', 'gridCalendars', 'adjustments', 'syntheticBuilds']],
  ['ReplayScriptSessions', ['held', 'pending', 'unaligned']],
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

// Chromium emits each top-level section on its own line. Stream the two
// large integer sections into flat arrays and skip traces, scopes and source
// locations. Parsing the complete dump as JSON can exceed a gigabyte.
async function readSnapshot(file) {
  const source = createReadStream(file);
  const input = file.endsWith('.gz') ? source.pipe(createGunzip()) : source;
  source.on('error', (error) => input.destroy(error));
  let header;
  let pending = '';
  let section = '';
  let index = 0;
  const result = {};
  for await (const chunk of input.setEncoding('utf8')) {
    pending += chunk;
    if (!header) {
      const newline = pending.indexOf('\n');
      if (newline < 0) continue;
      header = JSON.parse(pending.slice(0, newline).replace(/,$/, '}')).snapshot;
      result.snapshot = header;
      pending = pending.slice(newline + 1);
    }
    while (pending.length && section !== 'strings') {
      if (!section) {
        const start = /^,?\s*"([a-z_]+)":\[/.exec(pending);
        if (!start) {
          if (pending.length > 128) throw new Error('Unexpected V8 snapshot section');
          break;
        }
        section = start[1];
        pending = pending.slice(start[0].length);
        if (section === 'strings') break;
        if (section === 'nodes' || section === 'edges') {
          const field = section === 'nodes' ? 'node' : 'edge';
          result[section] = new Uint32Array(
            header[field + '_count'] * header.meta[field + '_fields'].length,
          );
          index = 0;
        }
      }
      const end = pending.indexOf(']');
      const limit = end < 0 ? pending.lastIndexOf(',') : end;
      if (limit < 0) break;
      const values = result[section];
      if (values && limit) {
        const slice = JSON.parse('[' + pending.slice(0, limit) + ']');
        for (const n of slice) {
          if (n !== n >>> 0) throw new Error('Snapshot integer out of bounds');
          values[index++] = n;
        }
      }
      pending = pending.slice(limit + 1);
      if (end < 0) break;
      if (values && index !== values.length) throw new Error('Incomplete ' + section);
      section = '';
      pending = pending.replace(/^,/, '');
    }
  }
  if (section !== 'strings' || !result.nodes || !result.edges)
    throw new Error('Incomplete snapshot');
  result.strings = JSON.parse('{"strings":[' + pending).strings;
  return result;
}

async function sample(file, index) {
  const snap = await readSnapshot(file);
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
  const constructors = Object.create(null);
  const constructorPaths = Object.create(null);
  const groups = {};
  const instructions = new Map();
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
  function parent(k) {
    let lo = 0;
    let hi = count;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid] > k) hi = mid;
      else lo = mid;
    }
    return lo;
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
      i = parent(k);
    }
    if (result.at(-1)?.startsWith('.')) result.push('…');
    return result.reverse().join(' → ').replaceAll(' → .', '.');
  }

  // Name a function only for a direct closure.code → Code.instruction_stream
  // chain. A closure somewhere higher up the graph can be an unrelated owner.
  function recordStream(i, size) {
    const stream = incoming[i] - 1;
    const code = stream >= 0 ? parent(stream) : -1;
    const reference = code >= 0 ? incoming[code] - 1 : -1;
    const fn = reference >= 0 ? parent(reference) : -1;
    const direct =
      fn >= 0 &&
      type(fn) === 'closure' &&
      edgeName(reference) === 'code' &&
      edgeName(stream) === 'instruction_stream' &&
      /^[\w$]{1,80}$/.test(name(fn));
    const retainingPath = path(i);
    const row = instructions.get(retainingPath) ?? {
      functionName: direct ? name(fn) : null,
      retainingPath,
      count: 0,
      selfBytes: 0,
    };
    row.count++;
    row.selfBytes += size;
    instructions.set(retainingPath, row);
  }

  for (let i = 0; i < count; i++) {
    const t = type(i);
    const n = name(i);
    const size = bytes(i);
    add(totals, t, size);
    if (
      (t === 'object' && watchedObjects.has(n.replace(/^_/, ''))) ||
      (t === 'native' && watchedNative.has(n)) ||
      (t === 'code' &&
        /^system \/ (InstructionStream|FeedbackVector|BytecodeArray|Code)$/.test(n)) ||
      n === 'system / WeakArrayList'
    ) {
      add(watched, n, size);
      if (index === 2 && !paths[n]) paths[n] = path(i);
    }
    // Count other JS constructors too. Replacing every instance between
    // samples defeats an ID-only comparison even if the population grows.
    if (t === 'object' && /^[\w$]{1,80}$/.test(n)) {
      add(constructors, n, size);
      if (index === 2 && !constructorPaths[n]) constructorPaths[n] = path(i);
    }
    const properties =
      t === 'object' &&
      tracked.get(n.startsWith('system / Context') ? 'system / Context' : n.replace(/^_/, ''));
    if (properties) {
      for (let k = offsets[i]; k < offsets[i + 1]; k += stride) {
        const label = edgeName(k);
        if (!properties.includes(label)) continue;
        const map = target(k);
        if (!['Map', 'Set', 'WeakMap'].includes(name(map))) continue;
        for (let j = offsets[map]; j < offsets[map + 1]; j += stride) {
          if (edgeName(j) !== 'table') continue;
          const table = target(j);
          const stats = (tables[label] ??= { edges: 0, selfBytes: 0 });
          stats.edges += length(table);
          stats.selfBytes += bytes(table);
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
        if (t === 'code' && n === 'system / InstructionStream') recordStream(i, size);
        if (['array', 'closure', 'object'].includes(t)) add(groups, path(i), size);
      }
    }
  }
  return {
    totals,
    watched,
    tables,
    constructors,
    ...(index === 2
      ? {
          groups,
          constructorPaths,
          instructions: [...instructions.values()].sort((a, b) => b.selfBytes - a.selfBytes),
        }
      : {}),
  };
}

const samples = [];
for (const file of files) samples.push(await sample(file, samples.length));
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
          // Backing capacity when the bytes match one V8 Map table exactly.
          ...(field === 'tables' ? { mapCapacity: selfBytes.map((b) => orderedHashMapCapacity(b)) } : {}),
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
      growingObjects: Object.fromEntries(
        Object.entries(rows('constructors'))
          .filter(([, row]) => row.deltaBytes > 0 || row.counts[2] > row.counts[0])
          .map(([name, row]) => [name, { ...row, examplePath: samples[2].constructorPaths[name] }]),
      ),
      survivors,
      survivorPaths: samples[2].groups,
      survivingInstructionStreams: samples[2].instructions,
      paths,
    },
    null,
    2,
  ),
);
