import { describe, expect, it } from 'vitest';

import { s1Coverage, s1Inputs } from '../testing/s1-fixtures';
import { contextProblems, inputsVerdict, missingFeeds } from './preview-inputs';

describe('roadmap S1 preview inputs (diagnose a missing feed)', () => {
  it('names the feed with missing slots and its longest gap by date', () => {
    const m = missingFeeds(s1Inputs());
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ feed: 'synthetic:demo', label: 'EURUSD H1', missingSlots: 120 });
    const v = inputsVerdict(s1Inputs())!;
    expect(v.tone).toBe('bad');
    expect(v.text).toContain('EURUSD H1 (synthetic:demo) is missing 120 open-market slot(s)');
    expect(v.text).toContain('2026-03-02T00:00:00Z');
  });

  it('longest first, and a context feed with gaps is listed after the primary', () => {
    const inp = s1Inputs({
      coverage: s1Coverage({
        longestMissing: [
          { fromUtc: '2026-01-05T00:00:00Z', toExclusiveUtc: '2026-01-05T04:00:00Z', slots: 4 },
          { fromUtc: '2026-03-02T00:00:00Z', toExclusiveUtc: '2026-03-07T00:00:00Z', slots: 120 },
        ],
      }),
      contextCoverage: [s1Coverage({ feed: 'synthetic:dxy', symbol: 'DXY', missingSlots: 3 })],
    });
    const m = missingFeeds(inp);
    expect(m.map((x) => x.feed)).toEqual(['synthetic:demo', 'synthetic:dxy']);
    expect(m[0].longest[0].slots).toBe(120);
    expect(inputsVerdict(inp)!.text).toContain('1 more feed(s) have gaps');
  });

  it('context alignment problems; a complete preview says so', () => {
    expect(contextProblems(s1Inputs().context).map((c) => c.id)).toEqual(['dxy']);
    const clean = s1Inputs({
      coverage: s1Coverage({ missingSlots: 0, longestMissing: [] }),
      context: [],
    });
    expect(inputsVerdict(clean)).toEqual({
      tone: 'ok',
      text: 'Every feed is complete over the preview window.',
    });
    expect(inputsVerdict(s1Inputs({ coverage: s1Coverage({ missingSlots: 0 }) }))!.tone).toBe(
      'warn',
    );
    expect(inputsVerdict(null)).toBeNull();
  });
});
