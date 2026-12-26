// Offline only. Maps SharedFunctionInfo addresses from a --trace-opt capture
// (chart-heap-gctrace.mjs topRepeatSfis) to function names and source
// positions using V8's --log-code file (CHART_HEAP_V8LOG). The trace prints
// tagged pointers (address + 1); the log prints raw addresses. Moves are
// followed through sfi-move. Diagnostic only.
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const CREATION = /^code-creation,JS,-?\d+,\d+,(0x[0-9a-f]+),\d+,("(?:[^"]|"")*"|[^,]*),(0x[0-9a-f]+),/;

/** Parse one code-creation line: { code, name, sfi } or undefined. */
export function codeCreation(line) {
  const m = CREATION.exec(line);
  if (!m) return undefined;
  return { code: m[1], name: m[2].replace(/^"|"$/g, '').replace(/""/g, '"'), sfi: m[3] };
}

export const untag = (tagged) => '0x' + (BigInt(tagged) - 1n).toString(16);

/** Read the log once; returns sfi address -> Set of "name @ url:offset". */
export async function sfiIndex(file) {
  const bySfi = new Map(); // raw sfi -> record
  const byCode = new Map(); // code addr -> record
  const scripts = new Map();
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.startsWith('code-creation,JS,')) {
      const row = codeCreation(line);
      if (!row) continue;
      let rec = bySfi.get(row.sfi);
      if (!rec || rec.name !== row.name) {
        rec = { name: row.name, script: null, start: null, end: null };
        bySfi.set(row.sfi, rec);
      }
      byCode.set(row.code, rec);
    } else if (line.startsWith('code-source-info,')) {
      const [, code, script, start, end] = line.split(',');
      const rec = byCode.get(code);
      if (rec && rec.script === null) Object.assign(rec, { script, start: +start, end: +end });
    } else if (line.startsWith('sfi-move,')) {
      const [, from, to] = line.split(',');
      const rec = bySfi.get(from);
      if (rec) bySfi.set(to, rec);
    } else if (line.startsWith('script-source,')) {
      const [, id, url] = line.split(',', 3);
      scripts.set(id, url);
    }
  }
  return { bySfi, scripts };
}

/** First line of source for a record, read from the served build on disk. */
function snippet(root, url, start) {
  if (!root || !url?.startsWith('http')) return null;
  const file = join(root, new URL(url).pathname);
  if (!existsSync(file)) return null;
  const text = readFileSync(file, 'utf8');
  return text.slice(start, start + 140).split('\n')[0];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [log, gctrace, root] = process.argv.slice(2);
  const [trace] = JSON.parse(readFileSync(gctrace, 'utf8'));
  const { bySfi, scripts } = await sfiIndex(log);
  const describe = (tagged) => {
    const rec = bySfi.get(untag(tagged));
    if (!rec) return null;
    const url = scripts.get(rec.script) ?? null;
    return { name: rec.name, url, start: rec.start, source: snippet(root, url, rec.start) };
  };
  const out = trace.intervals.map((i) =>
    i.topRepeatSfis.map(([k, n]) => {
      const [sfi, ...fn] = k.split(' ');
      return { sfi, repeats: n, traced: fn.join(' '), ...describe(sfi) };
    }),
  );
  console.log(JSON.stringify(out, null, 1));
}
