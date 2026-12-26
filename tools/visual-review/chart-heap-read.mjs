// Offline only. Streaming reader for V8 .heapsnapshot(.gz) files, shared by
// chart-heap.mjs and chart-heap-attrib.mjs.
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';

// Chromium emits each top-level section on its own line. Stream the two
// large integer sections into flat arrays and skip traces, scopes and source
// locations. Parsing the complete dump as JSON can exceed a gigabyte.
export async function readSnapshot(file) {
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

