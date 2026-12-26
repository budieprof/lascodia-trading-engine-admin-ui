import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

const tool = join(import.meta.dirname, 'chart-heap.mjs');

// A small mock V8 graph with a long numeric section split across gzip
// members, the same framing as the CDP capture. All IDs are synthetic.
function graph(extra, truncated = false, startId = 9) {
  const snapshot = {
    meta: {
      node_fields: ['type', 'name', 'id', 'self_size', 'edge_count'],
      node_types: [['synthetic', 'object', 'array']],
      edge_fields: ['type', 'name_or_index', 'to_node'],
      edge_types: [['property', 'internal', 'element']],
    },
    node_count: 4 + extra,
    edge_count: 3 + extra,
  };
  const nodes = [0, 0, 1, 0, 1, 1, 1, 3, 64, 1, 1, 2, 5, 32, 1, 2, 3, 7, 76, extra];
  const edges = [0, 4, 5, 0, 5, 10, 1, 6, 15];
  for (let i = 0; i < extra; i++) {
    nodes.push(1, 7, startId + i * 2, 20, 0);
    edges.push(2, i, (i + 4) * 5);
  }
  if (truncated) edges.pop();
  const strings = [
    '',
    'ChartScriptEngine',
    'Map',
    '',
    'engine',
    'formingByKey',
    'table',
    'Object',
    'Δ',
  ];
  const data =
    '{"snapshot":' +
    JSON.stringify(snapshot) +
    ',\n"nodes":[' +
    nodes.join(',') +
    '],\n"edges":[' +
    edges.join(',') +
    '],\n"locations":[],\n"strings":' +
    JSON.stringify(strings) +
    '}';
  return Buffer.concat([gzipSync(data.slice(0, 199)), gzipSync(data.slice(199))]);
}

function report(t, truncated = false, rotate = false, makeGraph = graph) {
  mkdirSync(join(process.cwd(), 'tmp'), { recursive: true });
  const dir = mkdtempSync(join(process.cwd(), 'tmp', 'mock-graph-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [1, 7000, 7001].map((n) => {
    const file = join(dir, n + '.json.gz');
    writeFileSync(file, makeGraph(n, truncated, rotate ? 9 + n * 20000 : 9));
    return file;
  });
  return JSON.parse(execFileSync(process.execPath, [tool, ...files], { stdio: 'pipe' }));
}

test('streams compressed snapshots in order and follows the table back to its script engine', (t) => {
  const result = report(t);
  assert.deepEqual(result.tables.formingByKey.counts, [1, 7000, 7001]);
  // 76 shallow bytes is exactly a V8 Map table of capacity 4 in every sample.
  assert.deepEqual(result.tables.formingByKey.mapCapacity, [4, 4, 4]);
  assert.deepEqual(result.watched.ChartScriptEngine.counts, [1, 1, 1]);
  assert.match(result.paths.formingByKey, /ChartScriptEngine\.formingByKey → Map\.table/);
  assert.equal(result.survivors.object.count, 6999);
  assert.equal(result.totals.object.deltaBytes, 7000 * 20);
});

test('refuses a truncated edge array instead of reporting a zero', (t) => {
  assert.throws(() => report(t, true), /Incomplete edges/);
});

test('reports constructor growth even when every sample has fresh object IDs', (t) => {
  const result = report(t, false, true);
  assert.equal(result.survivors.object, undefined);
  assert.deepEqual(result.growingObjects.Object.counts, [1, 7000, 7001]);
  assert.equal(result.growingObjects.Object.deltaBytes, 140000);
  assert.match(
    result.growingObjects.Object.examplePath,
    /ChartScriptEngine\.formingByKey → Map\.table/,
  );
  assert.equal(result.growingObjects.Map, undefined);
});

test('ranks surviving instruction bytes by strong path and identifies only direct code owners', (t) => {
  function compiled(n) {
    const snapshot = {
      meta: {
        node_fields: ['type', 'name', 'id', 'self_size', 'edge_count'],
        node_types: [['synthetic', 'closure', 'code']],
        edge_fields: ['type', 'name_or_index', 'to_node'],
        edge_types: [['internal', 'element', 'weak']],
      },
    };
    const strings = [
      '',
      'sync',
      '_runTo',
      'system / Code',
      'system / InstructionStream',
      'code',
      'instruction_stream',
      'metadata',
    ];
    // One old stream, four persistent new streams and one final-only stream.
    const sizes = [800, 150, 130, 230, 175, 900].slice(0, n === 1 ? 1 : n === 7000 ? 5 : 6);
    const nodes = [0, 0, 1, 0, sizes.length * 2];
    const edges = [];
    for (let i = 0; i < sizes.length; i++) {
      const start = 5 + i * 15;
      edges.push(1, i, start, 2, 5, start + 10); // shorter weak path must be ignored
    }
    for (const [i, size] of sizes.entries()) {
      const id = 3 + 6 * i;
      nodes.push(1, i === 3 ? 2 : 1, id, 32, 1, 2, 3, id + 2, 72, 1, 2, 4, id + 4, size, 0);
      edges.push(0, i === 4 ? 7 : 5, 10 + 15 * i, 0, 6, 15 + 15 * i);
    }
    snapshot.node_count = nodes.length / 5;
    snapshot.edge_count = edges.length / 3;
    const data = JSON.stringify({ snapshot, nodes, edges, strings }).replace(
      ',"nodes"',
      ',\n"nodes"',
    );
    return gzipSync(data);
  }
  const result = report(t, false, false, compiled);
  assert.deepEqual(
    result.survivingInstructionStreams.map(({ functionName, count, selfBytes }) => [
      functionName,
      count,
      selfBytes,
    ]),
    [
      ['sync', 2, 280],
      ['_runTo', 1, 230],
      [null, 1, 175],
    ],
  );
  assert.match(
    result.survivingInstructionStreams[0].retainingPath,
    /sync\.code → system \/ Code\.instruction_stream/,
  );
});
