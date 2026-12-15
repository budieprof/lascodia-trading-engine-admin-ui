import { describe, expect, it } from 'vitest';

import { diffLines, diffValues, mergeThreeWay, splitLines, summarize, toHunks } from './text-diff';
import { buildConflict, compareSnapshots, mergeDrafts, staleDraftVersion } from './draft-conflict';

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
