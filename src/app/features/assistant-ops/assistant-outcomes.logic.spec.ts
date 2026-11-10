import { describe, expect, it } from 'vitest';

import {
  evidenceLinkTarget,
  evidenceLinkText,
  expectancyTone,
  formatPct,
  formatR,
  groupLabel,
  kindLabel,
  repairSummary,
  resultLabel,
  resultTone,
  visibleGroups,
} from './assistant-outcomes.logic';
import { DRAFTS_FILTER, LESSON_STATUS_FILTERS, sourceLabel } from './assistant-ops.logic';
import type { AssistantOutcomeGroup, AssistantRepairStats } from './assistant-ops.types';

const group = (
  key: string,
  total: number,
  scored: number,
  expectancyR: number | null = null,
): AssistantOutcomeGroup => ({
  key,
  total,
  pending: 0,
  resolved: total,
  unresolvable: 0,
  scored,
  hits: 0,
  hitRate: null,
  expectancyR,
  sumR: null,
  realisedPnl: 0,
  trades: 0,
  wins: 0,
  losses: 0,
  fired: 0,
  expired: 0,
  invalidated: 0,
  fireRate: null,
  results: {},
});

describe('assistant outcomes logic', () => {
  it('formats R and percentages with a real minus and a dash for nothing', () => {
    expect(formatR(1.254)).toBe('+1.25R');
    expect(formatR(-0.8)).toBe('−0.80R');
    expect(formatR(0)).toBe('0.00R');
    expect(formatR(null)).toBe('—');
    expect(formatPct(0.625)).toBe('63%');
    expect(formatPct(null)).toBe('—');
  });

  it('labels results in plain words and only tones scored outcomes', () => {
    expect(resultLabel({ status: 'Pending', result: null, watchFate: 'Active' })).toBe('Watching');
    expect(resultLabel({ status: 'Pending', result: null, watchFate: null })).toBe('Waiting');
    expect(resultLabel({ status: 'Resolved', result: 'MissedWin', watchFate: null })).toBe(
      'Missed a winner',
    );
    expect(resultLabel({ status: 'Unresolvable', result: null, watchFate: null })).toBe(
      'Could not tell',
    );
    expect(resultTone({ status: 'Resolved', hit: true })).toBe('good');
    expect(resultTone({ status: 'Resolved', hit: false })).toBe('bad');
    expect(resultTone({ status: 'Resolved', hit: null })).toBe('muted');
    expect(resultTone({ status: 'Pending', hit: true })).toBe('muted');
    expect(expectancyTone({ expectancyR: -0.2 })).toBe('bad');
  });

  it('names kinds and groups, and keeps only groups with rows, scored first', () => {
    expect(kindLabel('stand_aside')).toBe('Stand-aside calls');
    expect(kindLabel('other')).toBe('other');
    expect(groupLabel('headless')).toBe('Patient Trader (engine-run)');
    expect(
      visibleGroups([group('a', 0, 0), group('b', 5, 1), group('c', 3, 3)]).map((g) => g.key),
    ).toEqual(['c', 'b']);
  });

  it('links evidence to the page that shows it', () => {
    expect(evidenceLinkTarget({ kind: 'conversation', id: 7 })).toEqual({
      route: '/conversations',
      queryParams: { conversation: 7 },
      label: 'conversation #7',
    });
    expect(evidenceLinkTarget({ kind: 'signal', id: 3 })?.route).toBe('/trade-signals/3');
    expect(evidenceLinkTarget({ kind: 'turnMetric', id: 9 })).toBeNull();
    expect(evidenceLinkText({ kind: 'turnMetric', id: 9, note: '3 holds' })).toBe(
      'question telemetry #9 (3 holds)',
    );
  });

  it('summarises repairs only when there were any', () => {
    const split = { attempted: 4, repaired: 1, repairRate: 0.25, stillHeld: 3, stillUnverified: 0 };
    const r: AssistantRepairStats = {
      all: split,
      operator: split,
      headless: split,
      byMethod: {},
      repairedByMethod: {},
    };
    expect(repairSummary(r)).toBe('1 of 4 objections repaired before a hold (25%)');
    expect(repairSummary({ ...r, all: { ...split, attempted: 0 } })).toBeNull();
    expect(repairSummary(undefined)).toBeNull();
  });

  it('offers a Drafts filter and names the new draft sources', () => {
    expect(LESSON_STATUS_FILTERS.map((f) => f.value)).toContain(DRAFTS_FILTER);
    expect(sourceLabel('losing_outcome')).toBe('A recommendation that lost');
    expect(sourceLabel('held_answer')).toBe('Answers held repeatedly');
  });
});
