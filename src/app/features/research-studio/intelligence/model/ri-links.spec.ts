import { describe, expect, it } from 'vitest';

import { INTEL, crumb, kindWords, related, relatedRows, riRef, riRoute, riTrail } from './ri-links';

describe('ri-links — engine reference keys become links', () => {
  it('routes the RI record kinds, including the RI-9..12 ones', () => {
    expect(riRoute('critic-pass', 4)).toEqual([INTEL, 'critic-passes', 4]);
    expect(riRoute('criticResolution', 5)).toEqual([INTEL, 'critic-resolutions', 5]);
    expect(riRoute('boundaryCheck', 6)).toEqual([INTEL, 'boundary-checks', 6]);
    expect(riRoute('comparison', 2)).toEqual([INTEL, 'method', 'comparisons', 2]);
    expect(riRoute('finding', 12)).toEqual([INTEL, 'findings', 12]);
    expect(riRoute('strategy', 9)).toEqual(['/strategies', 9]);
  });

  it('never guesses a route for an unknown kind', () => {
    expect(riRoute('weather', 1)).toBeNull();
    expect(riRef('weather:1')).toEqual({ kind: 'weather', id: '#1', route: null, query: null });
  });

  it('parses kind:id, kind#id and decision:<subject>', () => {
    expect(riRef('finding:12')?.route).toEqual([INTEL, 'findings', 12]);
    expect(riRef('run#7')?.kind).toBe('Agent run');
    expect(riRef('decision:investigation:21')).toEqual(
      expect.objectContaining({ kind: 'Decision', id: 'investigation:21' }),
    );
    expect(riRef('registration:3')?.query).toEqual({ registration: 3 });
    expect(riRef(null)).toBeNull();
  });

  it('builds the related-records trail from the ids the DTO names', () => {
    const t = riTrail([crumb('programme', 3), crumb('question', null), crumb('question', 41)], {
      kind: 'finding',
      label: '#12',
    });
    expect(t.map((c) => c.kind ?? c.label)).toEqual([
      'Research Intelligence',
      'Programme',
      'Question',
      'Finding',
    ]);
    expect(t[t.length - 1].route).toBeUndefined();
    expect(crumb('mandate', 1, { withheld: true })?.withheld).toBe(true);
  });

  it('rail rows drop missing ids', () => {
    expect(relatedRows([related('mandate', 4, 'funds it'), related('question', null)])).toEqual([
      {
        kind: 'Mandate',
        label: '#4',
        route: [INTEL, 'mandates', 4],
        query: null,
        aside: 'funds it',
      },
    ]);
    expect(kindWords('benchmarkRun')).toBe('Benchmark run');
  });
});
