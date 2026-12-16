/**
 * Line diffs (revision diff of the study document and the feature program) and a three-way line merge
 * (multi-tab conflicts: preserve both edits). Myers' O(ND) algorithm on lines, bounded so a pathological
 * pair falls back to "everything changed" instead of freezing the tab.
 */
import { deepEqual } from './json-source';

export type DiffOp = 'equal' | 'insert' | 'delete';

export interface DiffLine {
  op: DiffOp;
  text: string;
  /** 1-based line in the old text (equal/delete). */
  oldLine: number | null;
  /** 1-based line in the new text (equal/insert). */
  newLine: number | null;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface DiffSummary {
  added: number;
  removed: number;
  identical: boolean;
}

export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

const MAX_EDIT_DISTANCE = 4000;

/** The edit script between two line arrays (common prefix/suffix trimmed first). */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  )
    suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  const middle = myers(am, bm);
  const out: DiffLine[] = [];
  let oi = 0;
  let ni = 0;
  const push = (op: DiffOp, text: string) => {
    out.push({
      op,
      text,
      oldLine: op === 'insert' ? null : ++oi,
      newLine: op === 'delete' ? null : ++ni,
    });
  };
  for (let i = 0; i < pre; i++) push('equal', a[i]);
  for (const [op, text] of middle) push(op, text);
  for (let i = a.length - suf; i < a.length; i++) push('equal', a[i]);
  return out;
}

function myers(a: string[], b: string[]): [DiffOp, string][] {
  const n = a.length;
  const m = b.length;
  if (n === 0) return b.map((t) => ['insert', t]);
  if (m === 0) return a.map((t) => ['delete', t]);
  const max = n + m;
  if (max > MAX_EDIT_DISTANCE * 4)
    return [
      ...a.map((t): [DiffOp, string] => ['delete', t]),
      ...b.map((t): [DiffOp, string] => ['insert', t]),
    ];
  const offset = max;
  const v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= Math.min(max, MAX_EDIT_DISTANCE); d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
    if (found) break;
  }
  if (!found)
    return [
      ...a.map((t): [DiffOp, string] => ['delete', t]),
      ...b.map((t): [DiffOp, string] => ['insert', t]),
    ];
  // Backtrack.
  const ops: [DiffOp, string][] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vv[offset + k - 1] < vv[offset + k + 1]) ? k + 1 : k - 1;
    const prevX = vv[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push(['equal', a[x - 1]]);
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) ops.push(['insert', b[y - 1]]);
      else ops.push(['delete', a[x - 1]]);
    }
    x = prevX;
    y = prevY;
  }
  return ops.reverse();
}

export function summarize(lines: readonly DiffLine[]): DiffSummary {
  const added = lines.filter((l) => l.op === 'insert').length;
  const removed = lines.filter((l) => l.op === 'delete').length;
  return { added, removed, identical: added === 0 && removed === 0 };
}

/**
 * Groups a diff into unified-diff hunks with `context` unchanged lines around each change.
 *
 * Works on a FULL edit script (`diffLines`: every line, equal ones included) and on a SPARSE one (the engine's
 * proposal diff, `SourceDiff.Of`: changed lines only, each with its own line number). Each line's position on both
 * sides is derived from the invariant of an edit script — before any line, `old − new` = deletes − inserts so far —
 * so an insert knows the old line it follows and a delete the new line it follows, even when no equal line is given.
 * Lines that are not contiguous in the files (a gap of unchanged lines the script does not carry) never share a hunk.
 * Within a run of changes, deletions come before insertions (unified-diff order).
 *
 * Header semantics are unified diff's: `@@ -oldStart,oldCount +newStart,newCount @@`, and a side with no lines in the
 * hunk (count 0) names the line BEFORE the change (0 at the start of the file) — `@@ -0,0 +1,2 @@` adds two lines to an
 * empty file, `@@ -5,0 +6,1 @@` inserts one line after old line 5.
 */
export function toHunks(lines: readonly DiffLine[], context = 3): DiffHunk[] {
  if (!lines.length) return [];
  // 1. Lines before each line, on each side (the invariant above), then contiguous segments.
  let inserts = 0;
  let deletes = 0;
  const placed = lines.map((l) => {
    let oldBefore: number;
    let newBefore: number;
    if (l.op === 'equal') {
      oldBefore = (l.oldLine ?? 1) - 1;
      newBefore = (l.newLine ?? 1) - 1;
    } else if (l.op === 'insert') {
      newBefore = (l.newLine ?? 1) - 1;
      oldBefore = newBefore - inserts + deletes;
      inserts++;
    } else {
      oldBefore = (l.oldLine ?? 1) - 1;
      newBefore = oldBefore - deletes + inserts;
      deletes++;
    }
    return { line: l, oldBefore, newBefore };
  });
  const segments: (typeof placed)[] = [];
  for (const p of placed) {
    const seg = segments[segments.length - 1];
    const prev = seg?.[seg.length - 1];
    const contiguous =
      prev &&
      p.oldBefore === prev.oldBefore + (prev.line.op === 'insert' ? 0 : 1) &&
      p.newBefore === prev.newBefore + (prev.line.op === 'delete' ? 0 : 1);
    if (contiguous) seg.push(p);
    else segments.push([p]);
  }

  const hunks: DiffHunk[] = [];
  for (const seg of segments) {
    // 2. Unified order inside each run of changes: deletions first.
    const ordered: DiffLine[] = [];
    let run: DiffLine[] = [];
    const flush = () => {
      ordered.push(
        ...run.filter((l) => l.op === 'delete'),
        ...run.filter((l) => l.op === 'insert'),
      );
      run = [];
    };
    for (const p of seg) {
      if (p.line.op === 'equal') {
        flush();
        ordered.push(p.line);
      } else run.push(p.line);
    }
    flush();
    const segOld = seg[0].oldBefore;
    const segNew = seg[0].newBefore;
    // Position (lines before, each side) of every ordered line, walking from the segment start.
    const pos: { oldBefore: number; newBefore: number }[] = [];
    let o = segOld;
    let n = segNew;
    for (const l of ordered) {
      pos.push({ oldBefore: o, newBefore: n });
      if (l.op !== 'insert') o++;
      if (l.op !== 'delete') n++;
    }
    // 3. Hunks inside the segment: changes with `context` equal lines around, merged within 2 × context.
    const changed = ordered.map((l) => l.op !== 'equal');
    let i = 0;
    while (i < ordered.length) {
      if (!changed[i]) {
        i++;
        continue;
      }
      const start = Math.max(0, i - context);
      let end = i;
      while (end < ordered.length) {
        let next = end + 1;
        while (next < ordered.length && !changed[next]) next++;
        // Equal lines between the two changes: next − end − 1; merged when their contexts would touch.
        if (next < ordered.length && next - end - 1 <= 2 * context) end = next;
        else break;
      }
      const stop = Math.min(ordered.length, end + context + 1);
      const slice = ordered.slice(start, stop);
      const oldCount = slice.filter((l) => l.op !== 'insert').length;
      const newCount = slice.filter((l) => l.op !== 'delete').length;
      const first = pos[start];
      hunks.push({
        oldStart: oldCount > 0 ? first.oldBefore + 1 : first.oldBefore,
        oldCount,
        newStart: newCount > 0 ? first.newBefore + 1 : first.newBefore,
        newCount,
        lines: slice,
      });
      i = stop;
    }
  }
  return hunks;
}

// ── Structural diff of two JSON values (the normalized plans) ───────────────

export interface ValueChange {
  /** Dotted path (`target.horizonBars`, `learners[1].l2`). */
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before: unknown;
  after: unknown;
}

/** Leaf-level differences between two plain JSON values (arrays of objects with an `id` are matched by id). */
export function diffValues(before: unknown, after: unknown, path = ''): ValueChange[] {
  if (deepEqual(before, after)) return [];
  const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
  if (isObj(before) && isObj(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((k) => {
      const p = path ? `${path}.${k}` : k;
      if (!(k in before))
        return [{ path: p, kind: 'added' as const, before: undefined, after: after[k] }];
      if (!(k in after))
        return [{ path: p, kind: 'removed' as const, before: before[k], after: undefined }];
      return diffValues(before[k], after[k], p);
    });
  }
  if (Array.isArray(before) && Array.isArray(after) && keyed(before) && keyed(after)) {
    const ids = [...new Set([...before.map(idOf), ...after.map(idOf)])];
    return ids.flatMap((id) => {
      const b = before.find((x) => idOf(x) === id);
      const a = after.find((x) => idOf(x) === id);
      const p = `${path}[${id}]`;
      if (b === undefined)
        return [{ path: p, kind: 'added' as const, before: undefined, after: a }];
      if (a === undefined)
        return [{ path: p, kind: 'removed' as const, before: b, after: undefined }];
      return diffValues(b, a, p);
    });
  }
  return [{ path: path || '(document)', kind: 'changed', before, after }];
}

function idOf(v: unknown): string {
  return String((v as Record<string, unknown>)['id']);
}

function keyed(arr: unknown[]): boolean {
  if (
    !arr.every(
      (x) =>
        !!x &&
        typeof x === 'object' &&
        !Array.isArray(x) &&
        typeof (x as Record<string, unknown>)['id'] === 'string',
    )
  )
    return false;
  return new Set(arr.map(idOf)).size === arr.length;
}

// ── Three-way merge (diff3 on lines) ────────────────────────────────────────

export interface MergeConflict {
  /** 1-based line in the base where the conflicting region starts. */
  baseLine: number;
  base: string[];
  mine: string[];
  theirs: string[];
}

export interface MergeResult {
  /** Merged text when clean; with conflict markers otherwise (never used silently). */
  text: string;
  clean: boolean;
  conflicts: MergeConflict[];
}

interface Chunk {
  baseStart: number;
  baseEnd: number;
  lines: string[];
}

/** Changed regions of `other` relative to `base` as [baseStart, baseEnd) → replacement lines. */
function changeChunks(base: string[], other: string[]): Chunk[] {
  const ops = diffLines(base.join('\n'), other.join('\n'));
  const chunks: Chunk[] = [];
  let bi = 0;
  let cur: Chunk | null = null;
  for (const op of ops) {
    if (op.op === 'equal') {
      if (cur) {
        chunks.push(cur);
        cur = null;
      }
      bi++;
    } else if (op.op === 'delete') {
      cur ??= { baseStart: bi, baseEnd: bi, lines: [] };
      bi++;
      cur.baseEnd = bi;
    } else {
      cur ??= { baseStart: bi, baseEnd: bi, lines: [] };
      cur.lines.push(op.text);
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/**
 * Merges two edits of the same base. Changes to different regions combine; identical changes merge once;
 * overlapping different changes are conflicts — reported, never resolved by picking a side.
 */
export function mergeThreeWay(baseText: string, mineText: string, theirsText: string): MergeResult {
  if (mineText === theirsText) return { text: mineText, clean: true, conflicts: [] };
  if (baseText === mineText) return { text: theirsText, clean: true, conflicts: [] };
  if (baseText === theirsText) return { text: mineText, clean: true, conflicts: [] };
  const base = splitLines(baseText);
  const mine = changeChunks(base, splitLines(mineText));
  const theirs = changeChunks(base, splitLines(theirsText));
  const out: string[] = [];
  const conflicts: MergeConflict[] = [];
  let bi = 0;
  let i = 0;
  let j = 0;
  const overlaps = (a: Chunk, b: Chunk): boolean => {
    if (a.baseStart === b.baseStart) return true;
    if (a.baseStart === a.baseEnd) return b.baseStart < a.baseStart && a.baseStart < b.baseEnd;
    if (b.baseStart === b.baseEnd) return a.baseStart < b.baseStart && b.baseStart < a.baseEnd;
    return a.baseStart < b.baseEnd && b.baseStart < a.baseEnd;
  };
  while (i < mine.length || j < theirs.length) {
    const a = mine[i];
    const b = theirs[j];
    let take: 'a' | 'b' | 'both';
    if (a && b && overlaps(a, b)) take = 'both';
    else if (a && (!b || a.baseStart <= b.baseStart)) take = 'a';
    else take = 'b';
    if (take === 'both') {
      // Grow the region while further chunks overlap it.
      let start = Math.min(a.baseStart, b.baseStart);
      let end = Math.max(a.baseEnd, b.baseEnd);
      const ma: Chunk[] = [a];
      const tb: Chunk[] = [b];
      i++;
      j++;
      for (let grew = true; grew;) {
        grew = false;
        while (i < mine.length && mine[i].baseStart < end) {
          ma.push(mine[i]);
          end = Math.max(end, mine[i].baseEnd);
          i++;
          grew = true;
        }
        while (j < theirs.length && theirs[j].baseStart < end) {
          tb.push(theirs[j]);
          end = Math.max(end, theirs[j].baseEnd);
          j++;
          grew = true;
        }
      }
      start = Math.min(start, ...ma.map((c) => c.baseStart), ...tb.map((c) => c.baseStart));
      while (bi < start) out.push(base[bi++]);
      const side = (chunks: Chunk[]) => {
        const lines: string[] = [];
        let p = start;
        for (const c of chunks) {
          while (p < c.baseStart) lines.push(base[p++]);
          lines.push(...c.lines);
          p = c.baseEnd;
        }
        while (p < end) lines.push(base[p++]);
        return lines;
      };
      const mineLines = side(ma);
      const theirLines = side(tb);
      if (mineLines.join('\n') === theirLines.join('\n')) {
        out.push(...mineLines);
      } else {
        const baseLines = base.slice(start, end);
        conflicts.push({
          baseLine: start + 1,
          base: baseLines,
          mine: mineLines,
          theirs: theirLines,
        });
        out.push('<<<<<<< this tab', ...mineLines, '=======', ...theirLines, '>>>>>>> saved draft');
      }
      bi = end;
      continue;
    }
    const c = take === 'a' ? a : b;
    if (take === 'a') i++;
    else j++;
    while (bi < c.baseStart) out.push(base[bi++]);
    out.push(...c.lines);
    bi = c.baseEnd;
  }
  while (bi < base.length) out.push(base[bi++]);
  const trailing = mineText.endsWith('\n') || theirsText.endsWith('\n') ? '\n' : '';
  return { text: out.join('\n') + trailing, clean: conflicts.length === 0, conflicts };
}
