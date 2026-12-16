import { describe, expect, it } from 'vitest';

import {
  barOpenOf,
  countText,
  engineUtcMs,
  foldLabel,
  foldNumber,
  formatShowsTime,
  formatUtc,
  personText,
  rText,
  revisionByIdText,
  resolvedText,
} from './studio-format';

describe('studio time: one zone (UTC), labelled', () => {
  it('reads an engine timestamp without a zone suffix as UTC (never the browser’s local time)', () => {
    const z = Date.UTC(2026, 11, 16, 10, 55, 11);
    expect(engineUtcMs('2026-12-16T10:55:11Z')).toBe(z);
    expect(engineUtcMs('2026-12-16T10:55:11')).toBe(z);
    expect(engineUtcMs('2026-12-16T10:55:11.0000000')).toBe(z);
    expect(engineUtcMs('2026-12-16T11:55:11+01:00')).toBe(z);
    expect(engineUtcMs('2026-12-16')).toBe(Date.UTC(2026, 11, 16));
    expect(engineUtcMs(null)).toBeNull();
    expect(engineUtcMs('not a date')).toBeNull();
  });

  it('renders the same instant the same way whatever the suffix, labelled when a time is shown', () => {
    // The usability review: the list showed 10:55 (UTC) and the report 11:55:11 (browser local) for one moment.
    expect(formatUtc('2026-12-16T10:55:11Z', 'd MMM y, HH:mm:ss')).toBe(
      '16 Dec 2026, 10:55:11 UTC',
    );
    expect(formatUtc('2026-12-16T10:55:11', 'd MMM y, HH:mm:ss')).toBe('16 Dec 2026, 10:55:11 UTC');
    expect(formatUtc('2026-12-16T10:55:11Z', 'd MMM y, HH:mm')).toBe('16 Dec 2026, 10:55 UTC');
    expect(formatUtc('2026-12-16T23:30:00Z', 'd MMM y')).toBe('16 Dec 2026');
    expect(formatUtc('2026-12-16T10:55:11Z', 'HH:mm', false)).toBe('10:55');
    expect(formatUtc(null)).toBe('—');
    expect(formatShowsTime('d MMM y')).toBe(false);
    expect(formatShowsTime('d MMM, HH:mm')).toBe(true);
  });
});

describe('folds: shown 1-based everywhere', () => {
  it('maps the engine’s 0-based index to "Fold 1"', () => {
    expect(foldNumber(0)).toBe(1);
    expect(foldLabel(0)).toBe('Fold 1');
    expect(foldLabel(2)).toBe('Fold 3');
    expect(foldLabel(null)).toBe('—');
  });
});

describe('R values', () => {
  it('signs, fixes decimals and names the unit; a rounded zero is never negative', () => {
    expect(rText(2.0000000000001728)).toBe('+2.00 R');
    expect(rText(-0.5)).toBe('−0.50 R');
    expect(rText(0)).toBe('0.00 R');
    expect(rText(-0.0001)).toBe('0.00 R');
    expect(rText(1.23456, 3)).toBe('+1.235 R');
    expect(rText(null)).toBe('—');
    expect(rText(Number.NaN)).toBe('—');
  });
});

describe('label resolution, one sentence in every panel', () => {
  it('names the resolving bar’s open and its close (the engine’s resolveTimeUtc)', () => {
    expect(resolvedText('2023-04-04T07:00:00Z', '2023-04-04T08:00:00Z')).toBe(
      'at the close of the bar opening 4 Apr 07:00 → 4 Apr 08:00 UTC',
    );
    expect(resolvedText(null, '2023-04-04T08:00:00Z')).toBe(
      "at 4 Apr 08:00 UTC (the resolving bar's close)",
    );
    expect(resolvedText('2023-04-04T07:00:00Z', null)).toContain('its close is not reported');
    expect(resolvedText(null, null)).toBe('not resolved');
  });

  it('derives the open of the resolving bar from its close and the bar length', () => {
    expect(barOpenOf('2023-04-04T08:00:00Z', 3_600_000)).toBe('2023-04-04T07:00:00.000Z');
    expect(barOpenOf('2023-04-04T08:00:00Z', null)).toBeNull();
    expect(barOpenOf(null, 3_600_000)).toBeNull();
  });
});

describe('countText', () => {
  it('pluralises and has a zero form', () => {
    expect(countText(1, 'decision')).toBe('1 decision');
    expect(countText(2, 'decision')).toBe('2 decisions');
    expect(countText(0, 'decision', undefined, 'no decisions yet')).toBe('no decisions yet');
  });
});

describe('personText (review fix: names, not ids)', () => {
  it('prefers the display name, falls back to the id, then to the none text', () => {
    expect(personText('Ada Lovelace', 8)).toBe('Ada Lovelace');
    expect(personText('  ', 8)).toBe('user #8');
    expect(personText(null, null)).toBe('—');
    expect(personText(undefined, 0, 'none')).toBe('none');
  });
});

describe('revisionByIdText (review fix: numbers, not ids)', () => {
  it('names the revision number, else the id', () => {
    const revs = [{ id: 902, revisionNumber: 2 }];
    expect(revisionByIdText(revs, 902)).toBe('revision 2');
    expect(revisionByIdText(revs, 5)).toBe('revision id #5');
    expect(revisionByIdText(revs, null)).toBe('');
  });
});
