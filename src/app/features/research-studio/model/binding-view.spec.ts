import { describe, expect, it } from 'vitest';

import type { BindingRevision, ResearchBinding } from '../types/deploy.types';
import {
  ROLLBACK_LIVE_WORD,
  bindingHistory,
  bindingMatches,
  bindingUtc,
  bindingsSummary,
  decisionRevisionText,
  phaseView,
  predecessorText,
  replicaCount,
  revisionRef,
  revisionState,
  rollbackPlan,
  scopeOf,
  stagedText,
  usageState,
} from './binding-view';

function rev(extra: Partial<BindingRevision> = {}): BindingRevision {
  return {
    id: 9,
    revisionNumber: 1,
    phase: 'Live',
    kind: 'Qualification',
    status: 'Active',
    releaseId: 80,
    trialId: 501,
    bundleHash: 'b'.repeat(64),
    runtimeContract: 'bundle:v2',
    effectiveFromUtc: '2026-12-10T00:00:00Z',
    effectiveToUtc: null,
    predecessorRevisionId: null,
    qualification: null,
    replicaSummary: null,
    reason: 'first live',
    createdBy: 'e2e',
    createdAtUtc: '2026-12-09T00:00:00Z',
    stageDeadlineUtc: null,
    resolvedAtUtc: '2026-12-10T00:00:00Z',
    replicas: [],
    ...extra,
  };
}

const LIVE = rev();
function binding(extra: Partial<ResearchBinding> = {}): ResearchBinding {
  return {
    id: 61,
    alias: 'eurusd-trend',
    pineAlias: 'binding:eurusd-trend',
    strategyId: null,
    scope: 'org',
    symbol: 'EURUSD',
    timeframe: 'H1',
    targetKey: 'longBarrierFirst/24#abc',
    outputs: {},
    usage: 'Required',
    decisionThreshold: 0.6,
    description: null,
    isArchived: false,
    version: 3,
    createdBy: 'e2e',
    createdAtUtc: '2026-12-15T10:00:00Z',
    activePaper: null,
    activeLive: LIVE,
    revisions: [LIVE],
    replicas: [],
    ...extra,
  };
}

describe('binding-view', () => {
  it('formats engine instants in UTC (zone-less = UTC) and says "—" when missing', () => {
    expect(bindingUtc('2026-12-10T00:00:00')).toBe('10 Dec 2026, 00:00 UTC');
    expect(bindingUtc(null)).toBe('—');
  });

  it('maps states to kit tones: Required usage is the attention one', () => {
    expect(revisionState('Active').tone).toBe('ok');
    expect(revisionState('Staged').tone).toBe('info');
    expect(revisionState('Failed').tone).toBe('bad');
    expect(revisionState('RolledBack').label).toBe('Rolled back');
    expect(usageState('Required').tone).toBe('warn');
    expect(usageState('DisplayOnly').label).toBe('Display only');
  });

  it('links a strategy scope to the strategy', () => {
    expect(scopeOf({ strategyId: 42 })).toEqual({ label: 'Strategy #42', route: '/strategies/42' });
    expect(scopeOf({ strategyId: null }).route).toBeNull();
  });

  it('resolves a predecessor id to the revision number people read', () => {
    const r2 = rev({ id: 10, revisionNumber: 2, predecessorRevisionId: 9 });
    const b = binding({ revisions: [LIVE, r2] });
    expect(revisionRef(r2)).toBe('rev 2 · #10');
    expect(predecessorText(b, r2)).toBe('Live rev 1 · #9');
    expect(predecessorText(b, rev({ predecessorRevisionId: 77 }))).toBe(
      '#77 (not in this binding)',
    );
    expect(predecessorText(b, LIVE)).toBe('none');
    expect(decisionRevisionText(b, { bindingRevisionId: 10 })).toBe('Live rev 2 · #10');
    expect(decisionRevisionText(b, { bindingRevisionId: null })).toBe('none');
  });

  it('a phase card says what is effective, since when, and that Required abstains with nothing', () => {
    const b = binding();
    const live = phaseView(b, 'Live');
    expect(live.state.label).toBe('Active rev 1');
    expect(live.since).toContain('since 10 Dec 2026, 00:00 UTC');
    const paper = phaseView(b, 'Paper');
    expect(paper.state.tone).toBe('bad');
    expect(paper.abstains).toBe(true);
    expect(paper.since).toContain('Required reads abstain');
    const staged = rev({
      id: 12,
      revisionNumber: 2,
      phase: 'Paper',
      status: 'Staged',
      effectiveFromUtc: null,
    });
    const p2 = phaseView(binding({ revisions: [LIVE, staged] }), 'Paper');
    expect(p2.state.label).toBe('Staged rev 2');
    expect(p2.wait?.text).toContain('No replica has reported yet');
  });

  it('merges both phases into one history, newest first, never-effective said', () => {
    const staged = rev({
      id: 12,
      revisionNumber: 2,
      phase: 'Paper',
      status: 'Staged',
      effectiveFromUtc: null,
      resolvedAtUtc: null,
      createdAtUtc: '2026-12-16T00:00:00Z',
    });
    const items = bindingHistory(binding({ revisions: [LIVE, staged] }));
    expect(items.map((i) => i.id)).toEqual([12, 9]);
    expect(items[0].detail).toContain('never effective');
    expect(items[1].detail).toContain('→ now');
    expect(items[1].testId).toBe('rs-binding-history-9');
  });

  it('summarises the list from the rows sent', () => {
    const staged = rev({ id: 12, status: 'Staged', stageDeadlineUtc: '2026-12-20T00:00:00Z' });
    const s = bindingsSummary([
      binding(),
      binding({
        id: 62,
        activeLive: null,
        revisions: [staged],
        replicas: [{ state: 'Pending' } as never],
      }),
      binding({ id: 63, isArchived: true }),
    ]);
    expect(s.total).toBe(3);
    expect(s.archived).toBe(1);
    expect(s.live).toBe(1);
    expect(s.staged).toBe(1);
    expect(s.earliestDeadline).toBe('2026-12-20T00:00:00Z');
    expect(s.requiredWithoutLive).toBe(1);
    expect(s.replicasNotLoaded).toBe(1);
  });

  it('searches alias, market and target; counts replicas; names the staged revision', () => {
    const b = binding();
    expect(bindingMatches(b, 'EURUSD h1')).toBe(true);
    expect(bindingMatches(b, 'gbp')).toBe(false);
    expect(replicaCount(b)).toBeNull();
    expect(stagedText(b)).toBeNull();
  });

  it('a Live rollback with nothing to restore says Required reads abstain and live strategies are affected', () => {
    const plan = rollbackPlan(binding(), 'Live');
    expect(plan.changes.join(' ')).toContain('Required reads abstain');
    expect(plan.changes.join(' ')).toContain('Every live strategy reading binding:eurusd-trend');
    expect(plan.unchanged.length).toBeGreaterThan(0);
    expect(ROLLBACK_LIVE_WORD).toBe('ROLLBACK');
  });
});
