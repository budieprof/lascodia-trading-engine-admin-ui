// Offline only. Summarises a CDP HeapProfiler sampling profile taken after a
// forced GC (retained allocations since startSampling) by allocation stack.
// Frames in the served development build are mapped to their source module
// through esbuild's "// src/…" / "// node_modules/…" markers. Diagnostic only.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Marker lines per served file: sorted [lineNumber, module] pairs. */
function markers(root, url, cache) {
  if (!root || !/^https?:/.test(url)) return null;
  if (cache.has(url)) return cache.get(url);
  const file = join(root, new URL(url).pathname);
  let rows = null;
  if (existsSync(file)) {
    rows = [];
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, n) => {
        const m = /^\/\/ ((?:src|node_modules)\/\S+)$/.exec(line);
        if (m) rows.push([n, m[1]]);
      });
  }
  cache.set(url, rows);
  return rows;
}

export function moduleOf(root, frame, cache = new Map()) {
  const rows = markers(root, frame.url, cache);
  if (!rows) return frame.url ? frame.url.replace(/^.*\//, '') : '(native)';
  let found = '(chunk header)';
  for (const [line, mod] of rows) {
    if (line > frame.lineNumber) break;
    found = mod;
  }
  return found;
}

export function owner(mod) {
  if (mod.startsWith('src/app/')) return 'app';
  if (/node_modules\/(@angular|zone\.js|rxjs|tslib)\//.test(mod)) return 'angular/zone/rxjs';
  if (/node_modules\/(lightweight-charts|fancy-canvas)\//.test(mod)) return 'lightweight-charts';
  if (mod.startsWith('node_modules/')) return 'other library';
  if (mod === '(native)' || mod === '(chunk header)') return mod;
  return 'harness or other script';
}

export function summarise(profile, root) {
  const cache = new Map();
  const byId = new Map();
  const parent = new Map();
  const walk = (node, up) => {
    byId.set(node.id, node);
    if (up) parent.set(node.id, up.id);
    for (const child of node.children ?? []) walk(child, node);
  };
  walk(profile.head);
  const bytes = new Map();
  for (const s of profile.samples ?? []) bytes.set(s.nodeId, (bytes.get(s.nodeId) ?? 0) + s.size);
  // Allocation sites: the stack from the allocating frame outwards.
  const stacks = [];
  for (const [id, size] of bytes) {
    const frames = [];
    for (let n = id; n !== undefined && frames.length < 14; n = parent.get(n)) {
      const f = byId.get(n).callFrame;
      if (f.functionName === '(root)') break;
      const mod = moduleOf(root, f, cache);
      frames.push({ fn: f.functionName || '(anonymous)', module: mod, owner: owner(mod), line: f.lineNumber + 1 });
    }
    // Attribute to the innermost frame that is not a builtin or the profiler root.
    const site = frames.find((f) => f.owner !== '(native)') ?? frames[0];
    stacks.push({ bytes: size, owner: site?.owner ?? '(native)', site, frames });
  }
  stacks.sort((a, b) => b.bytes - a.bytes);
  const total = stacks.reduce((a, s) => a + s.bytes, 0);
  const byOwner = {};
  const bySite = {};
  for (const s of stacks) {
    byOwner[s.owner] = (byOwner[s.owner] ?? 0) + s.bytes;
    const key = s.site ? s.site.owner + ' | ' + s.site.module + ' | ' + s.site.fn : '(none)';
    bySite[key] = (bySite[key] ?? 0) + s.bytes;
  }
  return {
    note: 'Sampled retained allocations (interval 4 KiB, after forced GC); bytes are sample estimates',
    totalBytes: total,
    byOwner: Object.entries(byOwner).sort((a, b) => b[1] - a[1]),
    bySite: Object.entries(bySite)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40),
    topStacks: stacks.slice(0, 25),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, root] = process.argv.slice(2);
  console.log(JSON.stringify(summarise(JSON.parse(readFileSync(file, 'utf8')), root), null, 1));
}
