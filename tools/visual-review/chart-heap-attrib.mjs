// Offline only. Attributes retained heap between two or more snapshots of ONE
// session (same V8 object IDs), in time order. Diagnostic, never the bar.
//
// Every node gets one category:
//   - intrinsic V8 bookkeeping by its own type (code-type nodes, hidden classes,
//     descriptor/transition arrays, WeakArrayLists, keyed by the edge that holds
//     them, such as dependent_code or script_list);
//   - strings by type;
//   - native (Blink) nodes, which Runtime.getHeapUsage does not count;
//   - everything else by owner: the deepest tagged ancestor on one shortest
//     strong path from the root. Tags come from constructor names (ours from
//     src/app, Angular, rxjs, zone.js, Lightweight Charts), Playwright's
//     page-side globals (__pw*, __playwright*) and the GC root groups.
//
// Usage: node chart-heap-attrib.mjs [--labels=20,60,80] a.heapsnapshot.gz b... > out.json
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readSnapshot } from './chart-heap-read.mjs';

const ROOT = join(import.meta.dirname, '..', '..');

function walk(dir, test, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const file = join(dir, entry);
    if (statSync(file).isDirectory()) walk(file, test, out);
    else if (test(file)) out.push(file);
  }
  return out;
}

function classNames(files) {
  const names = new Set();
  for (const file of files)
    for (const m of readFileSync(file, 'utf8').matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g))
      names.add(m[1]);
  return names;
}

/** Constructor-name sets per owner tag, read from the sources on disk. */
export function ownerSets(root = ROOT) {
  const nm = (p) => join(root, 'node_modules', p);
  const lwc = walk(nm('lightweight-charts/dist'), (f) => f.endsWith('.mjs'));
  return [
    ['app', classNames(walk(join(root, 'src/app'), (f) => f.endsWith('.ts') && !f.endsWith('.spec.ts')))],
    ['angular', classNames(walk(nm('@angular'), (f) => /fesm2022\/.*\.mjs$/.test(f)))],
    ['rxjs', classNames(walk(nm('rxjs/dist/esm/internal'), (f) => f.endsWith('.js')))],
    ['zone.js', classNames(walk(nm('zone.js/fesm2015'), (f) => /zone\.js$/.test(f)))],
    ['lightweight-charts', classNames([...lwc, ...walk(nm('fancy-canvas'), (f) => f.endsWith('.mjs'))])],
  ];
}

const STRING_TYPES = new Set(['string', 'concatenated string', 'sliced string']);
// Edges whose holder identifies the V8 list kind.
const LIST_EDGES = new Set([
  'dependent_code',
  'script_list',
  'transitions',
  'prototype_users',
  'descriptors',
  'feedback_vector',
  'raw_transitions',
  'weak_cell',
]);
const V8_HIDDEN =
  /^system \/ (DescriptorArray|TransitionArray|PrototypeInfo|FeedbackCell|FeedbackMetadata|ClosureFeedbackCellArray|EnumCache|AllocationSite|PropertyCell|WeakFixedArray|WeakArrayList|ScopeInfo|ArrayBoilerplateDescription|ObjectBoilerplateDescription|Script|SharedFunctionInfo|ScriptContextTable|NameDictionary|NumberDictionary|SwissNameDictionary)/;

export async function analyse(files, labels, sets = ownerSets()) {
  const lookup = new Map();
  for (const [tag, names] of sets) for (const n of names) if (!lookup.has(n)) lookup.set(n, tag);
  const results = [];
  let previous; // id -> self size of the previous snapshot
  let previousMax = 0;
  const pairs = [];
  for (let s = 0; s < files.length; s++) {
    const snap = await readSnapshot(files[s]);
    const { nodes, edges, strings } = snap;
    const { node_fields, node_types, edge_fields, edge_types } = snap.snapshot.meta;
    const width = node_fields.length;
    const stride = edge_fields.length;
    const count = nodes.length / width;
    const f = (key) => node_fields.indexOf(key);
    const [oType, oName, oId, oSize, oEdges] = ['type', 'name', 'id', 'self_size', 'edge_count'].map(f);
    const type = (i) => node_types[0][nodes[i * width + oType]];
    const rawName = (i) => strings[nodes[i * width + oName]];
    const id = (i) => nodes[i * width + oId];
    const size = (i) => nodes[i * width + oSize];
    const eType = (k) => edge_types[0][edges[k]];
    const eName = (k) => (['element', 'hidden'].includes(eType(k)) ? '[' + edges[k + 1] + ']' : strings[edges[k + 1]]);
    const offsets = new Uint32Array(count + 1);
    for (let i = 0; i < count; i++) offsets[i + 1] = offsets[i] + nodes[i * width + oEdges] * stride;

    // One shortest strong path per node, breadth first from the root.
    const parentEdge = new Uint32Array(count); // edge index + 1
    const parentNode = new Int32Array(count).fill(-1);
    const tagIds = [];
    const tagIndex = new Map();
    const intern = (tag) => {
      let t = tagIndex.get(tag);
      if (t === undefined) {
        t = tagIds.length;
        tagIds.push(tag);
        tagIndex.set(tag, t);
      }
      return t;
    };
    const owner = new Uint16Array(count);
    owner[0] = intern('(unreached)');
    const queue = new Uint32Array(count);
    const seen = new Uint8Array(count);
    seen[0] = 1;
    let end = 1;
    for (let p = 0; p < end; p++) {
      const i = queue[p];
      for (let k = offsets[i]; k < offsets[i + 1]; k += stride) {
        const t = eType(k);
        if (t === 'weak' || t === 'shortcut') continue;
        const child = edges[k + 2] / width;
        if (seen[child]) continue;
        seen[child] = 1;
        parentEdge[child] = k + 1;
        parentNode[child] = i;
        queue[end++] = child;
        const ty = type(child);
        const name = rawName(child);
        const edge = strings[edges[k + 1]] ?? '';
        let tag;
        if (i === 0 || parentNode[i] === 0) {
          // GC root groups and the per-context globals.
          if (/^\(/.test(name)) tag = 'root ' + name;
          else if (/^Window/.test(name) || /global/i.test(name)) tag = 'global ' + name.slice(0, 60);
        }
        if (!tag && t === 'property' && /^__pw|^__playwright|^__injected/.test(edge)) tag = 'playwright';
        if (!tag && ty === 'object') {
          // esbuild names some classes `_Name` in the development build.
          const ctor = name.split(' ')[0];
          tag = lookup.get(ctor) ?? lookup.get(ctor.replace(/^_+/, ''));
        }
        owner[child] = tag !== undefined ? intern(tag) : owner[i];
      }
    }
    const unreached = intern('(unreached)');
    for (let i = 1; i < count; i++) if (!seen[i]) owner[i] = unreached;

    const label = (i) => {
      const ty = type(i);
      if (STRING_TYPES.has(ty)) return ty;
      if (ty === 'number' || ty === 'bigint' || ty === 'symbol') return ty;
      const name = rawName(i) ?? '';
      return ty + ' | ' + (ty === 'closure' ? name.slice(0, 50) : name.replace(/0x[0-9a-f]+/g, '').slice(0, 70));
    };
    const viaEdge = (i) => (parentEdge[i] ? strings[edges[parentEdge[i] - 1 + 1]] : '');
    const category = (i) => {
      const ty = type(i);
      if (ty === 'native') return 'native (not in usedSize)';
      if (STRING_TYPES.has(ty)) return 'strings';
      const name = rawName(i) ?? '';
      if (ty === 'object shape') return 'v8 hidden classes (maps)';
      if (ty === 'code' || (ty === 'hidden' && V8_HIDDEN.test(name)) || (ty === 'array' && /^\(/.test(name) === false && name.startsWith('system /'))) {
        const via = viaEdge(i);
        const base = name.replace(/^system \/ /, '').replace(/ \/.*$/, '').replace(/0x[0-9a-f]+/g, '').slice(0, 40);
        return 'v8 ' + base + (LIST_EDGES.has(via) ? ' via ' + via : '');
      }
      return 'owner ' + tagIds[owner[i]];
    };
    const path = (i, hops = 12) => {
      const parts = [];
      let n = i;
      for (let h = 0; h < hops && n > 0 && parentEdge[n]; h++) {
        const k = parentEdge[n] - 1;
        const p = parentNode[n];
        const pn = (rawName(p) ?? '').replace(/0x[0-9a-f]+/g, '').slice(0, 48);
        parts.unshift(pn + '.' + eName(k));
        n = p;
      }
      return (n > 0 ? '… ' : '') + parts.join(' → ') + ' → ' + label(i);
    };

    const byCategory = {};
    const byConstructor = {};
    const byBoth = {};
    const add = (group, key, bytes) => {
      const row = (group[key] ??= { count: 0, bytes: 0 });
      row.count++;
      row.bytes += bytes;
    };
    const current = new Map();
    let maxId = 0;
    const grown = [];
    const fresh = {};
    for (let i = 1; i < count; i++) {
      const bytes = size(i);
      const c = category(i);
      const l = label(i);
      add(byCategory, c, bytes);
      add(byConstructor, l, bytes);
      add(byBoth, c + ' || ' + l, bytes);
      const nid = id(i);
      current.set(nid, bytes);
      if (nid > maxId) maxId = nid;
      if (previous) {
        const before = previous.get(nid);
        if (before !== undefined && bytes - before >= 256)
          grown.push({ id: nid, category: c, label: l, before, after: bytes, path: path(i) });
        if (before === undefined && nid > previousMax) {
          const key = c + ' || ' + l;
          const row = (fresh[key] ??= { count: 0, bytes: 0, examplePath: path(i) });
          row.count++;
          row.bytes += bytes;
        }
      }
    }
    if (previous)
      pairs.push({
        from: labels[s - 1],
        to: labels[s],
        grownSameId: grown.sort((a, b) => b.after - b.before - (a.after - a.before)).slice(0, 40),
        newSurvivors: Object.entries(fresh)
          .sort((a, b) => b[1].bytes - a[1].bytes)
          .slice(0, 60)
          .map(([key, r]) => ({ key, ...r })),
        newSurvivorsByCategory: Object.entries(
          Object.entries(fresh).reduce((acc, [key, r]) => {
            const c = key.split(' || ')[0];
            acc[c] = acc[c] ?? { count: 0, bytes: 0 };
            acc[c].count += r.count;
            acc[c].bytes += r.bytes;
            return acc;
          }, {}),
        ).sort((a, b) => b[1].bytes - a[1].bytes),
      });
    results.push({ label: labels[s], nodes: count, byCategory, byConstructor, byBoth });
    previous = current;
    previousMax = maxId;
  }
  // Rows across snapshots, sorted by the largest absolute change first-to-last.
  const table = (field, limit) => {
    const keys = new Set(results.flatMap((r) => Object.keys(r[field])));
    return [...keys]
      .map((key) => {
        const counts = results.map((r) => r[field][key]?.count ?? 0);
        const bytes = results.map((r) => r[field][key]?.bytes ?? 0);
        return { key, counts, bytes, deltas: bytes.slice(1).map((b, n) => b - bytes[n]) };
      })
      .filter((r) => r.deltas.some((d) => d !== 0) || r.counts.some((c, n) => c !== r.counts[0]))
      .sort((a, b) => Math.max(...b.deltas.map(Math.abs)) - Math.max(...a.deltas.map(Math.abs)))
      .slice(0, limit);
  };
  const totals = results.map((r) =>
    Object.values(r.byCategory).reduce((a, x) => a + x.bytes, 0) - (r.byCategory['native (not in usedSize)']?.bytes ?? 0),
  );
  return {
    labels,
    jsBytesExcludingNative: totals,
    byCategory: table('byCategory', 200),
    byConstructor: table('byConstructor', 60),
    byCategoryAndConstructor: table('byBoth', 80),
    pairs,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  const labels = (args.find((a) => a.startsWith('--labels='))?.slice(9).split(',') ?? files).map(String);
  if (files.length < 2) throw new Error('Expected at least two snapshots of one session');
  console.log(JSON.stringify(await analyse(files, labels), null, 1));
}
