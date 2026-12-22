import { describe, expect, it } from 'vitest';

import { s1DraftSavedEvent, s1Impact } from '../testing/s1-fixtures';
import {
  affectedTrials,
  draftSavedImpact,
  effectCounts,
  effectText,
  holdoutAnswer,
  impactProblem,
  impactQuery,
  sideText,
} from './change-impact';

describe('roadmap S1 change impact', () => {
  it('counts trial effects in the engine order and lists the affected ones with their run', () => {
    const runs = [
      ...s1Impact().runs,
      {
        runId: 56,
        revisionNumber: 3,
        kind: 'Development',
        status: 'Completed',
        completedAtUtc: null,
        trials: [
          {
            trialId: 601,
            key: 'k',
            featureSet: 'f',
            learnerId: 'l',
            effect: 'unchanged',
            reason: '',
          },
          {
            trialId: 602,
            key: 'k',
            featureSet: 'f',
            learnerId: 'l',
            effect: 'rescore',
            reason: 'decisions only',
          },
        ],
      },
    ];
    expect(effectCounts(runs)).toEqual([
      { effect: 'unchanged', count: 1 },
      { effect: 'rescore', count: 1 },
      { effect: 'refit', count: 2 },
    ]);
    expect(affectedTrials(runs).map((t) => [t.runId, t.trialId])).toEqual([
      [55, 501],
      [55, 502],
      [56, 602],
    ]);
    expect(effectText('mayRefit')).toBe('may refit');
  });

  it('words the sides and builds the query: revision against draft or against revision', () => {
    expect(sideText(s1Impact().from)).toBe('revision 3');
    expect(sideText(s1Impact().to)).toBe('the current draft (version 9)');
    expect(impactQuery(null, 'draft')).toEqual({ fromRevisionId: null, toRevisionId: null });
    expect(impactQuery(103, 104)).toEqual({ fromRevisionId: 103, toRevisionId: 104 });
    expect(impactProblem(103, 103)).toContain('two different revisions');
    expect(impactProblem(103, 'draft')).toBeNull();
  });

  it('reads the DraftSaved impact; bindings touched is always 0; an old save has none', () => {
    expect(draftSavedImpact(s1DraftSavedEvent().details)).toEqual({
      againstRevisionId: 103,
      changedStages: ['target'],
      recompute: ['target', 'validation'],
      requiresFits: true,
      bindingsTouched: 0,
    });
    expect(draftSavedImpact({ draftVersion: 4 })).toBeNull();
    expect(draftSavedImpact(null)).toBeNull();
  });

  it('a shared-holdout refusal is shown exactly as returned', () => {
    const msg =
      'The holdout window 2026-01-01 → 2026-03-31 of EURUSD was spent by research #12. Another study’s claim on this window committed first.';
    expect(holdoutAnswer({ status: false, message: msg })).toEqual({ kind: 'error', text: msg });
    expect(
      holdoutAnswer({ status: true, message: 'Holdout reserved; final evaluation queued.' }).kind,
    ).toBe('info');
    expect(holdoutAnswer({ status: false, message: '' }).text).toBe(
      'The holdout was not reserved.',
    );
  });
});
