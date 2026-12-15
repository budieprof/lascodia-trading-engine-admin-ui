import { describe, expect, it } from 'vitest';

import {
  appendJsonItem,
  detectIndentUnit,
  formatJsonValue,
  fromEnginePath,
  nodeAt,
  nodeValue,
  parseJsonSource,
  removeJsonValue,
  renameJsonKey,
  setJsonValue,
  sourceOf,
  swapJsonItems,
  toEnginePath,
} from './json-source';

const DOC = `{
  // the worked example
  "name": "Compression",
  "seed": 1208,
  "dataset": {
    "symbol": "EURUSD",
    "warmupBars": 250.0, /* spelled with a decimal on purpose */
  },
  "learners": [
    { "id": "linear", "type": "BaggedLogistic" },
    { "id": "trees", "type": "Gbm", "rounds": 150 }
  ]
}`;

describe('parseJsonSource', () => {
  it('reads comments and trailing commas like the engine, keeping exact spans', () => {
    const p = parseJsonSource(DOC);
    expect(p.error).toBeNull();
    expect(nodeValue(p.root!)).toEqual({
      name: 'Compression',
      seed: 1208,
      dataset: { symbol: 'EURUSD', warmupBars: 250 },
      learners: [
        { id: 'linear', type: 'BaggedLogistic' },
        { id: 'trees', type: 'Gbm', rounds: 150 },
      ],
    });
    const w = nodeAt(p.root, ['dataset', 'warmupBars'])!;
    expect(DOC.slice(w.start, w.end)).toBe('250.0');
  });

  it('reports a syntax error with a 1-based line and column', () => {
    const p = parseJsonSource('{\n  "a": 1\n  "b": 2\n}');
    expect(p.root).toBeNull();
    expect(p.error).toMatchObject({ line: 3, column: 3 });
  });

  it('refuses unterminated strings, comments, bad escapes and trailing text', () => {
    for (const bad of [
      '{"a": "x',
      '{"a": 1 /* x',
      '{"a": "\\q"}',
      '{"a": 1} 2',
      '',
      '{"a": 01}',
      '[1,,2]',
    ]) {
      expect(parseJsonSource(bad).error, bad).not.toBeNull();
    }
  });

  it('keeps the last duplicate key as System.Text.Json does', () => {
    const p = parseJsonSource('{"a": 1, "a": 2}');
    expect(nodeValue(p.root!)).toEqual({ a: 2 });
  });
});

describe('edits preserve every byte they do not touch', () => {
  it('changes one scalar in place', () => {
    const out = setJsonValue(DOC, ['dataset', 'symbol'], 'GBPUSD');
    expect(out).toBe(DOC.replace('"EURUSD"', '"GBPUSD"'));
  });

  it('leaves an equal value untouched (1.50 stays 1.50)', () => {
    expect(setJsonValue(DOC, ['dataset', 'warmupBars'], 250)).toBe(DOC);
  });

  it('appends a member after a trailing comma and a comment, on its own line', () => {
    const out = setJsonValue(DOC, ['dataset', 'timeframe'], 'H4');
    expect(out).toContain(
      '"warmupBars": 250.0, /* spelled with a decimal on purpose */\n    "timeframe": "H4"',
    );
    expect(nodeValue(parseJsonSource(out).root!)).toMatchObject({
      dataset: { timeframe: 'H4', warmupBars: 250 },
    });
  });

  it('creates missing parents and appends after the last member with a comma', () => {
    const out = setJsonValue(DOC, ['target', 'horizonBars'], 24);
    const v = nodeValue(parseJsonSource(out).root!) as Record<string, unknown>;
    expect(v['target']).toEqual({ horizonBars: 24 });
    expect(out.startsWith(DOC.slice(0, DOC.lastIndexOf(']') + 1))).toBe(true);
    expect(out).toContain('  "target": {\n    "horizonBars": 24\n  }');
  });

  it('fills an empty object and an inline object in their own style', () => {
    expect(setJsonValue('{"a": {}}', ['a', 'b'], 1)).toBe('{"a": {\n  "b": 1\n}}');
    expect(setJsonValue('{"a": 1}', ['b'], 2)).toBe('{"a": 1, "b": 2}');
  });

  it('removes a member with its line, keeping comments and neighbours', () => {
    const out = removeJsonValue(DOC, ['seed']);
    expect(out).toBe(DOC.replace('  "seed": 1208,\n', ''));
    expect(parseJsonSource(out).error).toBeNull();
  });

  it('removes the last member and the only member cleanly', () => {
    const a = removeJsonValue('{\n  "a": 1,\n  "b": 2\n}', ['b']);
    expect(a).toBe('{\n  "a": 1\n}');
    expect(removeJsonValue('{"a": 1}', ['a'])).toBe('{}');
    const inline = removeJsonValue('{"a": 1, "b": 2, "c": 3}', ['b']);
    expect(inline).toBe('{"a": 1, "c": 3}');
  });

  it('removes every duplicate of a key', () => {
    const out = removeJsonValue('{"a": 1, "b": 2, "a": 3}', ['a']);
    expect(nodeValue(parseJsonSource(out).root!)).toEqual({ b: 2 });
  });

  it('appends to and removes from arrays, inline and multi-line', () => {
    const out = appendJsonItem(DOC, ['learners'], { id: 'more', type: 'Logistic' });
    const v = nodeValue(parseJsonSource(out).root!) as { learners: unknown[] };
    expect(v.learners).toHaveLength(3);
    expect(out).toContain(
      '{ "id": "trees", "type": "Gbm", "rounds": 150 },\n    {\n      "id": "more"',
    );
    const back = removeJsonValue(out, ['learners', 2]);
    expect(nodeValue(parseJsonSource(back).root!)).toEqual(nodeValue(parseJsonSource(DOC).root!));
    expect(removeJsonValue('[1, 2, 3]', [1])).toBe('[1, 3]');
  });

  it('renames a key without moving the value', () => {
    const out = renameJsonKey(DOC, ['dataset'], 'symbol', 'sym');
    expect(out).toBe(DOC.replace('"symbol": "EURUSD"', '"sym": "EURUSD"'));
    expect(() => renameJsonKey(DOC, ['dataset'], 'symbol', 'warmupBars')).toThrow();
  });

  it('swaps array items by exchanging their exact text', () => {
    const out = swapJsonItems(DOC, ['learners'], 0, 1);
    expect(sourceOf(out, ['learners', 0])).toBe('{ "id": "trees", "type": "Gbm", "rounds": 150 }');
    expect(sourceOf(out, ['learners', 1])).toBe('{ "id": "linear", "type": "BaggedLogistic" }');
  });

  it('refuses edits through the wrong container type', () => {
    expect(() => setJsonValue(DOC, ['name', 'x'], 1)).toThrow();
    expect(() => setJsonValue(DOC, ['learners', 7], {})).toThrow();
  });
});

describe('helpers', () => {
  it('formats values like hand-written JSON', () => {
    expect(formatJsonValue({ a: [1, 2], b: { c: 'x' } }, '  ', '')).toBe(
      '{\n  "a": [1, 2],\n  "b": {\n    "c": "x"\n  }\n}',
    );
    expect(formatJsonValue([], '  ', '')).toBe('[]');
  });

  it('detects the indent unit', () => {
    expect(detectIndentUnit('{\n\t"a": 1\n}')).toBe('\t');
    expect(detectIndentUnit('{\n    "a": 1\n}')).toBe('    ');
    expect(detectIndentUnit('{"a":1}')).toBe('  ');
  });

  it('maps JSON paths to engine diagnostic paths and back', () => {
    expect(toEnginePath(['learners', 1, 'l2'])).toBe('$.learners[1].l2');
    expect(fromEnginePath('$.features.sets.control')).toEqual(['features', 'sets', 'control']);
    expect(fromEnginePath('$.learners[2].search.space.l2')).toEqual([
      'learners',
      2,
      'search',
      'space',
      'l2',
    ]);
  });
});
