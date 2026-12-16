import { describe, expect, it } from 'vitest';

import { diffLines, diffValues, mergeThreeWay, splitLines, summarize, toHunks } from './text-diff';
import {
  buildConflict,
  canonicalDocument,
  compareCanonical,
  compareSnapshots,
  mergeDrafts,
  staleDraftVersion,
} from './draft-conflict';
import { parseProposalDiff } from './governance';

describe('diffLines', () => {
  it('produces a minimal edit script with line numbers', () => {
    const d = diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne');
    expect(d.map((l) => `${l.op[0]}${l.text}`)).toEqual(['ea', 'db', 'iB', 'ec', 'ed', 'ie']);
    expect(d.find((l) => l.text === 'c')).toMatchObject({ oldLine: 3, newLine: 3 });
    expect(summarize(d)).toEqual({ added: 2, removed: 1, identical: false });
  });

  it('handles empty sides and CRLF', () => {
    expect(diffLines('', 'x\ny').every((l) => l.op === 'insert')).toBe(true);
    expect(diffLines('x\r\ny\r\n', 'x\ny\n').every((l) => l.op === 'equal')).toBe(true);
    expect(splitLines('a\n')).toEqual(['a']);
  });

  it('groups changes into hunks with context', () => {
    const old = Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n');
    const neu = old.replace('l3\n', 'L3\n').replace('l25', 'L25');
    const hunks = toHunks(diffLines(old, neu), 2);
    expect(hunks).toHaveLength(2);
    expect(hunks[0]).toMatchObject({ oldStart: 2, newStart: 2 });
    expect(hunks[1].lines.some((l) => l.text === 'L25')).toBe(true);
  });
});

describe('diffValues', () => {
  it('reports leaf changes and matches keyed arrays by id', () => {
    const a = { target: { horizonBars: 24 }, learners: [{ id: 'x', l2: 1 }, { id: 'y' }] };
    const b = { target: { horizonBars: 48 }, learners: [{ id: 'y' }, { id: 'x', l2: 2 }], seed: 3 };
    expect(diffValues(a, b)).toEqual([
      { path: 'learners[x].l2', kind: 'changed', before: 1, after: 2 },
      { path: 'seed', kind: 'added', before: undefined, after: 3 },
      { path: 'target.horizonBars', kind: 'changed', before: 24, after: 48 },
    ]);
  });
});

describe('mergeThreeWay', () => {
  const base = 'a\nb\nc\nd\ne';
  it('combines edits to different regions', () => {
    const r = mergeThreeWay(base, 'A\nb\nc\nd\ne', 'a\nb\nc\nd\nE');
    expect(r).toMatchObject({ clean: true, text: 'A\nb\nc\nd\nE' });
  });

  it('takes identical edits once', () => {
    expect(mergeThreeWay(base, 'a\nX\nc\nd\ne', 'a\nX\nc\nd\ne').text).toBe('a\nX\nc\nd\ne');
  });

  it('reports overlapping different edits as conflicts, never picking a side', () => {
    const r = mergeThreeWay(base, 'a\nMINE\nc\nd\ne', 'a\nTHEIRS\nc\nd\ne');
    expect(r.clean).toBe(false);
    expect(r.conflicts).toEqual([{ baseLine: 2, base: ['b'], mine: ['MINE'], theirs: ['THEIRS'] }]);
    expect(r.text).toContain('<<<<<<< this tab');
  });

  it('two insertions at the same place conflict', () => {
    const r = mergeThreeWay('a\nb', 'a\nx\nb', 'a\ny\nb');
    expect(r.clean).toBe(false);
  });
});

describe('draft conflicts', () => {
  const base = {
    studyJson: '{\n  "name": "s",\n  "seed": 1\n}',
    featureSource: 'p1\np2',
    name: 'S',
  };
  it('recognises the engine refusal and its current version', () => {
    expect(
      staleDraftVersion({
        status: false,
        data: 7,
        message:
          'The draft changed since you opened it (you have version 5, the saved draft is version 7). Reload to compare; nothing was overwritten.',
        responseCode: '-11',
      }),
    ).toBe(7);
    expect(
      staleDraftVersion({
        status: false,
        data: 0,
        message: 'Study not found',
        responseCode: '-14',
      }),
    ).toBeNull();
    expect(
      staleDraftVersion({ status: true, data: 8, message: 'Draft saved', responseCode: '00' }),
    ).toBeNull();
  });

  it('merges a document edit and a program edit from two tabs cleanly', () => {
    const mine = { ...base, studyJson: base.studyJson.replace('"seed": 1', '"seed": 2') };
    const theirs = { ...base, featureSource: 'p1\nP2' };
    const m = mergeDrafts(base, mine, theirs);
    expect(m.clean).toBe(true);
    expect(m.snapshot).toEqual({ studyJson: mine.studyJson, featureSource: 'p1\nP2', name: 'S' });
  });

  it('keeps both sides when they collide, and explains the difference', () => {
    const mine = {
      ...base,
      studyJson: base.studyJson.replace('"seed": 1', '"seed": 2'),
      name: 'Mine',
    };
    const theirs = {
      ...base,
      studyJson: base.studyJson.replace('"seed": 1', '"seed": 3'),
      name: 'Theirs',
    };
    const c = buildConflict(base, mine, theirs, 9, 'saveRefused');
    expect(c.merge.clean).toBe(false);
    expect(c.merge.nameConflict).toEqual({ mine: 'Mine', theirs: 'Theirs' });
    expect(c.merge.documentConflicts).toHaveLength(1);
    expect(c.mineVsTheirs.planChanges).toEqual([
      { path: 'seed', kind: 'changed', before: 3, after: 2 },
    ]);
    expect(c.theirsVersion).toBe(9);
  });

  it('never offers a merged document that does not parse as clean', () => {
    const b = { ...base, studyJson: '{\n  "a": 1\n}' };
    const mine = { ...b, studyJson: '{\n  "a": 1,\n  "b": 2\n}' };
    const theirs = { ...b, studyJson: '{\n  "z": 0,\n  "a": 1\n}' };
    const m = mergeDrafts(b, mine, theirs);
    expect(m.documentParses ? m.clean : !m.clean).toBe(true);
  });

  it('compares snapshots for a revision diff', () => {
    const c = compareSnapshots(base, { ...base, featureSource: 'p1\np2\np3' });
    expect(c.documentSummary.identical).toBe(true);
    expect(c.programSummary).toEqual({ added: 1, removed: 0, identical: false });
  });
});

const lines = (n: number, p = 'l') => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const header = (h: { oldStart: number; oldCount: number; newStart: number; newCount: number }) =>
  `-${h.oldStart},${h.oldCount} +${h.newStart},${h.newCount}`;

describe('toHunks: unified-diff headers (a 0-length side names the line BEFORE)', () => {
  it('insert-only, in the middle, with and without context', () => {
    const old = lines(10);
    const neu = [...old.slice(0, 5), 'NEW', ...old.slice(5)];
    const d = diffLines(old.join('\n'), neu.join('\n'));
    expect(toHunks(d, 0).map(header)).toEqual(['-5,0 +6,1']);
    expect(toHunks(d, 2).map(header)).toEqual(['-4,4 +4,5']);
  });

  it('delete-only, in the middle', () => {
    const old = lines(10);
    const neu = [...old.slice(0, 4), ...old.slice(5)];
    const d = diffLines(old.join('\n'), neu.join('\n'));
    expect(toHunks(d, 0).map(header)).toEqual(['-5,1 +4,0']);
    expect(toHunks(d, 1).map(header)).toEqual(['-4,3 +4,2']);
  });

  it('mixed (a replaced line) lists the deletion first', () => {
    const d = diffLines('a\nb\nc', 'a\nB\nc');
    const [h] = toHunks(d, 0);
    expect(header(h)).toBe('-2,1 +2,1');
    expect(h.lines.map((l) => l.op)).toEqual(['delete', 'insert']);
  });

  it('start and end of the file, and an empty side', () => {
    expect(toHunks(diffLines('a\nb', 'X\na\nb'), 0).map(header)).toEqual(['-0,0 +1,1']);
    expect(toHunks(diffLines('a\nb', 'a\nb\nZ'), 0).map(header)).toEqual(['-2,0 +3,1']);
    expect(toHunks(diffLines('a\nb', 'b'), 0).map(header)).toEqual(['-1,1 +0,0']);
    expect(toHunks(diffLines('a\nb', 'a'), 0).map(header)).toEqual(['-2,1 +1,0']);
    expect(toHunks(diffLines('', 'x\ny'), 3).map(header)).toEqual(['-0,0 +1,2']);
    expect(toHunks(diffLines('x\ny', ''), 3).map(header)).toEqual(['-1,2 +0,0']);
  });

  it('multiple hunks, with the line offsets of earlier ones carried', () => {
    const old = lines(30);
    const neu = [...old.slice(0, 3), 'INS', ...old.slice(3, 20), ...old.slice(21)];
    const h = toHunks(diffLines(old.join('\n'), neu.join('\n')), 2);
    expect(h.map(header)).toEqual(['-2,4 +2,5', '-19,5 +20,4']);
  });

  it('reads the engine’s sparse proposal diff (changed lines only) with the right positions', () => {
    // SourceDiff.Of emits the insert before the delete and no unchanged lines (review 2026-12-16: "−1,0 +48,1").
    const [doc] = parseProposalDiff(
      '--- study.json (base)\n+++ study.json (proposed)\n@@ +48 +  "seed": 4343,\n@@ -48 -  "seed": 4242,\n',
    );
    const h = toHunks(doc.lines, 0);
    expect(h.map(header)).toEqual(['-48,1 +48,1']);
    expect(h[0].lines.map((l) => l.op)).toEqual(['delete', 'insert']);
  });

  it('keeps far-apart sparse changes in separate hunks and offsets the later one', () => {
    const [doc] = parseProposalDiff(
      '--- f (base)\n+++ f (proposed)\n@@ +5 +new five\n@@ -40 -old forty\n',
    );
    // Insert after old line 4 (new line 5); old line 40 is new line 41 before its deletion.
    expect(toHunks(doc.lines, 3).map(header)).toEqual(['-4,0 +5,1', '-40,1 +40,0']);
  });
});

describe('revision diff: canonical documents', () => {
  const minified = '{"target":{"horizonBars":24},"seed":42,"features":{"sets":{"a":["x"]}}}';
  const pretty = `{
  // the person's draft, with a comment and a trailing comma
  "seed": 42,
  "features": { "sets": { "a": ["x"] } },
  "target": { "horizonBars": 48, },
}`;

  it('normalises both sides (lenient parse, sorted keys, two-space layout) before diffing', () => {
    const c = compareCanonical(
      { studyJson: minified, featureSource: '', name: '' },
      { studyJson: pretty, featureSource: '', name: '' },
    );
    expect(c.documentNormalized).toEqual({ from: true, to: true });
    expect(c.documentSummary).toEqual({ added: 1, removed: 1, identical: false });
    expect(c.document.filter((l) => l.op !== 'equal').map((l) => l.text.trim())).toEqual([
      '"horizonBars": 24',
      '"horizonBars": 48',
    ]);
    // The raw comparison is what the review saw: almost every line differs.
    const raw = compareSnapshots(
      { studyJson: minified, featureSource: '', name: '' },
      { studyJson: pretty, featureSource: '', name: '' },
    );
    expect(raw.documentSummary.added).toBeGreaterThan(3);
  });

  it('compares the raw texts, and says so, when a side does not parse', () => {
    expect(canonicalDocument('{ "a": ').parsed).toBe(false);
    const c = compareCanonical(
      { studyJson: '{ "a": ', featureSource: '', name: '' },
      { studyJson: minified, featureSource: '', name: '' },
    );
    expect(c.documentNormalized).toEqual({ from: false, to: true });
    expect(c.document.some((l) => l.text === '{ "a": ')).toBe(true);
  });
});
