import { describe, expect, it } from 'vitest';

import {
  riDecisionSummary,
  riOperationalStop,
  riStopSummary,
  riTimeline,
} from '../testing/ri-fixtures-stopping';
import {
  conclusionView,
  decisionItem,
  emptyEventDraft,
  eventBody,
  eventProblems,
  refRoute,
  summaryHistories,
  timelineRows,
  linkOf,
  words,
} from './ri-stopping';

describe('RI-10 stopping model', () => {
  it('keeps the scientific conclusion apart from the operational reason; an operational stop is "not assessed"', () => {
    expect(conclusionView(riStopSummary())).toEqual({
      scientific: 'rejected for scope',
      narrowest: riStopSummary().conclusionText,
      operational: null,
      notAssessed: false,
    });
    const op = conclusionView(riOperationalStop());
    expect(op.scientific).toBe('not assessed');
    expect(op.narrowest).toBeNull();
    expect(op.operational).toBe('budget expired');
    expect(op.notAssessed).toBe(true);
  });

  it('words', () => {
    expect(words('IndistinguishableAlternatives')).toBe('indistinguishable alternatives');
    expect(words(null)).toBe('—');
  });

  it('timeline rows keep the engine order and move a correction BESIDE its finding', () => {
    const rows = timelineRows(riTimeline().entries);
    const refs = rows.map((r) => r.entry.ref);
    expect(refs.indexOf('design:4')).toBeLessThan(refs.indexOf('action:5')); // amendment before the execution
    expect(refs.indexOf('critique:8')).toBeLessThan(refs.indexOf('critique:8:resolution')); // objection before resolution
    expect(refs).not.toContain('invalidation of finding:101');
    const finding = rows.find((r) => r.entry.ref === 'finding:101')!;
    expect(finding.corrections.map((c) => c.ref)).toEqual(['invalidation of finding:101']);
    expect(rows.find((r) => r.entry.kind === 'design.amendment')!.label).toBe('Amendment');
  });

  it('a correction whose finding is not on the timeline stays in place', () => {
    const rows = timelineRows([{ ...riTimeline().entries[6], concerns: 'finding:999' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('Correction');
  });

  it('refs route to their console page, or nowhere', () => {
    expect(refRoute('finding:101')).toEqual(['/research-studio/intelligence', 'findings', 101]);
    expect(refRoute('stop:7')).toEqual(['/research-studio/intelligence', 'stops', 7]);
    expect(refRoute('critique:8:resolution')).toBeNull();
    expect(refRoute('api:x')).toBeNull();
    expect(refRoute(null)).toBeNull();
  });

  it('decision summary versions group per subject, newest first, current from the engine', () => {
    const [h] = summaryHistories([
      riDecisionSummary({ id: 30, version: 1, isCurrent: false }),
      riDecisionSummary(),
    ]);
    expect(h.subjectKey).toBe('investigation:21');
    expect(h.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(h.current?.id).toBe(31);
  });

  it('a briefing Decisions item splits off "what would change this decision"', () => {
    expect(
      decisionItem('Keep it — Why: failed. What would change this decision: a new registration'),
    ).toEqual({
      decision: 'Keep it — Why: failed.',
      whatWouldChange: 'a new registration',
    });
    expect(decisionItem('plain').whatWouldChange).toBeNull();
  });

  it('the reopen event form mirrors the engine validator', () => {
    const d = emptyEventDraft();
    expect(eventProblems(d)).toEqual(['Key is required.', 'Subject ref is required.']);
    d.key = 'assumption-2026-12';
    d.subjectRef = 'assumption:costs';
    d.touches = 'question:41\n\n finding:101 ';
    d.newIndependentEvents = '-1';
    expect(eventProblems(d)).toEqual(['New independent events is a whole number ≥ 0.']);
    d.newIndependentEvents = '3';
    d.capability = 'x'.repeat(121);
    expect(eventProblems(d)).toEqual(['Capability is at most 120 characters.']);
    d.capability = '';
    expect(eventProblems(d)).toEqual([]);
    expect(eventBody(d)).toMatchObject({
      key: 'assumption-2026-12',
      kind: 'AssumptionChanged',
      subjectRef: 'assumption:costs',
      touches: ['question:41', 'finding:101'],
      newIndependentEvents: 3,
      registrationId: null,
      mechanism: null,
      succeeded: true,
    });
  });

  it('link states (engine 5381633de): withheld is never shown as "not reopened"; an older engine falls back to the id', () => {
    expect(linkOf(null, 'withheld')).toBe('withheld');
    expect(linkOf(null, 'none')).toBe('none');
    expect(linkOf(23, 'linked')).toBe('linked');
    expect(linkOf(23, undefined)).toBe('linked');
    expect(linkOf(null, undefined)).toBe('none');
  });
});
