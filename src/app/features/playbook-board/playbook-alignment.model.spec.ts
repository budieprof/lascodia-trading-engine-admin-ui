import { parseAlignmentTable, reportAgeDays } from './playbook-alignment.model';

describe('playbook alignment report', () => {
  const md = [
    '# Playbook ↔ Patient Trader alignment — EURUSD H1, 2026-11-28',
    '',
    '| Measure | since 2026-10-25 | last 30 days |',
    '|---|---|---|',
    '| fill: with LLM | 100.0% | 100.0% |',
    '| n filled | 28 | 19 |',
    '',
    'No alert: alignment within the thresholds.',
  ].join('\n');

  it('reads the first table back into a header and rows', () => {
    const t = parseAlignmentTable(md)!;
    expect(t.header).toEqual(['Measure', 'since 2026-10-25', 'last 30 days']);
    expect(t.rows).toEqual([
      ['fill: with LLM', '100.0%', '100.0%'],
      ['n filled', '28', '19'],
    ]);
  });

  it('answers null without a table', () => {
    expect(parseAlignmentTable('# just a title')).toBeNull();
    expect(parseAlignmentTable('')).toBeNull();
    expect(parseAlignmentTable(null)).toBeNull();
  });

  it('measures the age in whole days', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(reportAgeDays('2026-11-28T06:17:00Z', now)).toBe(2);
    expect(Number.isNaN(reportAgeDays('not a date', now))).toBe(true);
  });
});
