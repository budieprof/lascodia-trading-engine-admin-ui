import assert from 'node:assert/strict';
import test from 'node:test';
import { owner, summarise } from './chart-heap-sampling.mjs';

test('sums retained samples per allocation site and owner', () => {
  const frame = (functionName, url = '', lineNumber = 0) => ({ functionName, url, lineNumber, columnNumber: 0, scriptId: '1' });
  const profile = {
    head: {
      id: 1,
      callFrame: frame('(root)'),
      children: [
        { id: 2, callFrame: frame('caller', 'http://x/a.js', 3), children: [{ id: 3, callFrame: frame('alloc', 'http://x/a.js', 9), children: [] }] },
      ],
    },
    samples: [
      { nodeId: 3, size: 4096, ordinal: 1 },
      { nodeId: 3, size: 4096, ordinal: 2 },
      { nodeId: 2, size: 100, ordinal: 3 },
    ],
  };
  const result = summarise(profile, null);
  assert.equal(result.totalBytes, 8292);
  assert.equal(result.topStacks[0].bytes, 8192);
  assert.equal(result.topStacks[0].site.fn, 'alloc');
  assert.deepEqual(result.topStacks[0].frames.map((f) => f.fn), ['alloc', 'caller']);
  assert.equal(owner('src/app/features/chart-analysis/x.ts'), 'app');
  assert.equal(owner('node_modules/lightweight-charts/dist/lightweight-charts.production.mjs'), 'lightweight-charts');
  assert.equal(owner('node_modules/@angular/core/fesm2022/core.mjs'), 'angular/zone/rxjs');
});
