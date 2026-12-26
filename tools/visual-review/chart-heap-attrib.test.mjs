import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { analyse } from './chart-heap-attrib.mjs';

// root → Window → ChartHostComponent → (array) table; Window → __pwClock →
// Object; a shape → WeakArrayList via dependent_code; one string. The second
// snapshot grows the table (same id), the WeakArrayList and adds one survivor.
function graph(later) {
  const strings = [
    '',
    'Window / http://127.0.0.1',
    'ChartHostComponent',
    '(object elements)',
    'Object',
    'system / Map',
    'system / WeakArrayList',
    'host',
    'table',
    '__pwClock',
    'dependent_code',
    'shape',
    'hello',
    'label',
    'extra',
  ];
  // type, name, id, self_size, edge_count
  const rows = [
    [0, 0, 1, 0, 1], // synthetic root
    [1, 1, 3, 40, 4], // Window
    [1, 2, 5, 80, later ? 2 : 1], // ChartHostComponent
    [2, 3, 7, later ? 4096 : 1024, 0], // its table
    [1, 4, 9, 24, 0], // Playwright object
    [3, 5, 11, 40, 1], // hidden class
    [4, 6, 13, later ? 900 : 300, 0], // WeakArrayList
    [5, 12, 15, 32, 0], // string
  ];
  // Edges per node in node order: [type, name string, to node index].
  const ordered = [
    [0, 0, 1], // root → Window
    [0, 7, 2], // Window.host
    [0, 9, 4], // Window.__pwClock
    [1, 11, 5], // Window.shape
    [0, 13, 7], // Window.label
    [0, 8, 3], // host.table
    ...(later ? [[0, 14, 8]] : []), // host.extra
    [1, 10, 6], // shape.dependent_code
  ];
  if (later) rows.push([1, 4, 101, 16, 0]);
  const width = 5;
  const snapshot = {
    meta: {
      node_fields: ['type', 'name', 'id', 'self_size', 'edge_count'],
      node_types: [['synthetic', 'object', 'array', 'object shape', 'code', 'string']],
      edge_fields: ['type', 'name_or_index', 'to_node'],
      edge_types: [['property', 'internal', 'element']],
    },
    node_count: rows.length,
    edge_count: ordered.length,
  };
  const data =
    '{"snapshot":' +
    JSON.stringify(snapshot) +
    ',\n"nodes":[' +
    rows.flat().join(',') +
    '],\n"edges":[' +
    ordered.map(([t, n, to]) => [t, n, to * width]).flat().join(',') +
    '],\n"locations":[],\n"strings":' +
    JSON.stringify(strings) +
    '}';
  return gzipSync(data);
}

test('categorises V8 bookkeeping, owners and survivors between two snapshots', async (t) => {
  mkdirSync(join(process.cwd(), 'tmp'), { recursive: true });
  const dir = mkdtempSync(join(process.cwd(), 'tmp', 'mock-attrib-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [false, true].map((later, n) => {
    const file = join(dir, n + '.json.gz');
    writeFileSync(file, graph(later));
    return file;
  });
  const result = await analyse(files, ['20', '60'], [['app', new Set(['ChartHostComponent'])]]);
  const row = (key) => result.byCategory.find((r) => r.key === key);
  assert.deepEqual(row('owner app').bytes, [1104, 4192]);
  assert.deepEqual(row('v8 WeakArrayList via dependent_code').bytes, [300, 900]);
  assert.equal(row('owner playwright'), undefined, 'unchanged categories are not listed');
  const [pair] = result.pairs;
  assert.equal(pair.grownSameId[0].category, 'owner app');
  assert.match(pair.grownSameId[0].path, /ChartHostComponent\.table → array/);
  assert.equal(pair.newSurvivors[0].key, 'owner app || object | Object');
  assert.match(pair.newSurvivors[0].examplePath, /ChartHostComponent\.extra/);
});
