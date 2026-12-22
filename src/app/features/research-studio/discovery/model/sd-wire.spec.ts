import { describe, expect, it } from 'vitest';

import {
  SD_SOURCE,
  sdAttempt,
  sdDesign,
  sdDesignWire,
  sdRefusedDesignWire,
  sdReport,
  sdShortlist,
} from '../testing/sd-fixtures';
import {
  attemptOf,
  blockSpansOf,
  challengeOf,
  designOf,
  developmentOf,
  forecastOf,
  portfolioOf,
  reportOf,
  ruleDesignOf,
  selectionRuleOf,
  shortlistOf,
} from './sd-wire';

describe("designs — the stored columns keep their writers' casing", () => {
  it('the canonical design (locks array, holes `allowed`) becomes the record a revision sends', () => {
    const d = ruleDesignOf({
      ...(sdDesignWire().design as object),
      holes: [{ id: 'h1', kind: 'Exit', allowed: ['exit.time@1'] }],
    });
    expect(d.locks.locks).toEqual([{ blockId: 'entry.trigger', kind: 'Dependency' }]);
    expect(d.holes).toEqual([{ id: 'h1', kind: 'Exit', allowedCatalogueKeys: ['exit.time@1'] }]);
    // The importer's record shape reads the same.
    expect(ruleDesignOf(sdDesign()).locks.locks[0].blockId).toBe('entry.trigger');
  });
  it('a refusal stored PascalCase with numeric enums is read (problems and lock verdicts)', () => {
    const v = designOf(sdRefusedDesignWire());
    expect(v.refusal).toEqual({
      problems: [
        { code: 'SD3001', blockId: 'entry.trigger', message: 'Lock violated: rangeHigh changed.' },
      ],
      locks: [
        {
          blockId: 'entry.trigger',
          verdict: 'Violated',
          changedSymbols: ['rangeHigh'],
          splitProposal: null,
        },
      ],
    });
    expect(v.emittedSource).toBeNull();
    expect(v.blockSpans).toEqual({});
  });
  it('an adaptation record: its source-only nodes (numeric status) and equivalence', () => {
    const v = designOf(
      sdDesignWire({
        importedFromSourceHash: 'orig',
        sourceOnlyNodes: {
          SourceOnlyNodes: [
            {
              BlockId: null,
              Status: 1,
              StartLine: 3,
              EndLine: 4,
              ExactText: 'x = 1',
              Reason: 'foreign code',
            },
          ],
          Equivalent: false,
          Verdict: null,
          VerifiedWindow: null,
        },
      }),
    );
    expect(v.sourceOnlyNodes).toEqual([
      {
        blockId: null,
        status: 'SourceOnly',
        startLine: 3,
        endLine: 4,
        exactText: 'x = 1',
        reason: 'foreign code',
      },
    ]);
    expect(v.adaptation?.equivalent).toBe(false);
  });
  it("block spans come from the emitter's own markers; unmatched or malformed markers are ignored", () => {
    expect(blockSpansOf(SD_SOURCE)).toEqual({
      'setup.range': { startLine: 4, endLine: 7 },
      'entry.trigger': { startLine: 8, endLine: 11 },
    });
    expect(blockSpansOf('// @sd-block {not json\n// @sd-end x\n// @sd-block {"id":"a"}')).toEqual(
      {},
    );
    expect(blockSpansOf(null)).toEqual({});
  });
});

describe('attempts, shortlist and report', () => {
  it('sd-dev/1: pooled numbers, folds and the development window', () => {
    const a = attemptOf(sdAttempt());
    expect(a.parentAttemptIds).toEqual([100]);
    expect(a.developmentMetrics).toMatchObject({ trades: 118, netReturnPct: 4.2 });
    expect(a.developmentMetrics).not.toHaveProperty('tradeList');
    expect(a.development?.window).toEqual({
      fromUtc: '2024-01-01T00:00:00Z',
      toUtc: '2025-12-31T00:00:00Z',
    });
    expect(developmentOf(null)).toBeNull();
    expect(
      attemptOf(sdAttempt({ developmentMetrics: null, parentAttemptIds: null })).parentAttemptIds,
    ).toEqual([]);
  });
  it('shortlist: PascalCase constraints, objective metrics, the sd-challenge/1 checks, the nested rule', () => {
    const sl = shortlistOf(sdShortlist());
    const e = sl.entries[0];
    expect(e.constraints[0]).toEqual({
      key: 'minTrades',
      op: '>=',
      value: 100,
      actual: 118,
      passed: true,
    });
    expect(e.objectives).toEqual({ netReturnAfterCosts: 4.2, drawdown: 6.1 });
    expect(e.deflatedBar).toBe(0.95);
    expect(e.challenge?.checks.map((c) => c.status)).toEqual(['Pass', 'Pass', 'NotMeasurable']);
    expect(sl.rule?.finalist).toEqual({ order: ['netReturnAfterCosts'], tieBreak: 'attemptKey' });
    expect(selectionRuleOf({ schema: 'other' })).toBeNull();
    expect(challengeOf({ survived: 'yes' })).toBeNull();
  });
  it('report: no effect before confirmation; portfolio and forecast only in their assumed shape', () => {
    const r = reportOf(sdReport());
    expect(r.effectAfterCosts).toBeNull();
    expect(r.portfolio).toBeNull();
    expect(r.forecast).toBeNull();
    expect(r.finalistDevelopment?.folds).toHaveLength(2);
    expect(portfolioOf({ paths: 'x' })).toBeNull();
    expect(forecastOf({ expected: {} })).toBeNull();
  });
});
