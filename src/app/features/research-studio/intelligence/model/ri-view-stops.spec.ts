import { describe, expect, it } from 'vitest';

import { emptyEventDraft } from './ri-stopping';
import {
  EVENT_FIELDS,
  attention,
  fieldFilled,
  kindFields,
  newest,
  otherFields,
  stopCounts,
  subjectLabel,
  summaryCounts,
} from './ri-view-stops';
import {
  riDecisionSummary,
  riOperationalStop,
  riStopSummary,
} from '../testing/ri-fixtures-stopping';

describe('ri-view-stops — stopping view helpers', () => {
  it('guides the event form per kind without hiding any field', () => {
    expect(kindFields('AssumptionChanged')).toEqual(['assumption', 'detail']);
    const all = [...kindFields('Registration'), ...otherFields('Registration')];
    expect([...all].sort()).toEqual([...EVENT_FIELDS].sort());
    expect(kindFields('SomethingNew')).toEqual(EVENT_FIELDS);
  });

  it('an "other" field that holds a value counts as filled (so it stays shown)', () => {
    const d = emptyEventDraft();
    expect(fieldFilled(d, 'mechanism')).toBe(false);
    expect(fieldFilled({ ...d, mechanism: 'x' }, 'mechanism')).toBe(true);
    expect(fieldFilled({ ...d, correctedEvidence: true }, 'correctedEvidence')).toBe(true);
    expect(fieldFilled({ ...d, succeeded: false }, 'succeeded')).toBe(true);
  });

  it('counts stops over the rows shown only', () => {
    expect(stopCounts([riStopSummary(), riOperationalStop()])).toEqual({
      active: 2,
      reopened: 0,
      operational: 1,
      scientific: 1,
      waiting: 1,
    });
  });

  it('newest instant, readable subjects and summary counts', () => {
    expect(newest([null, '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'])).toBe(
      '2026-12-02T00:00:00Z',
    );
    expect(newest([])).toBeNull();
    expect(subjectLabel('investigation:21')).toBe('Investigation #21');
    expect(subjectLabel('catalogue/x')).toBe('catalogue/x');
    const now = new Date('2026-12-17T00:00:00Z').getTime();
    expect(summaryCounts([riDecisionSummary()], now)).toEqual({
      subjects: 1,
      current: 1,
      recent: 1,
      withNext: 1,
    });
    expect(attention(0)).toBeUndefined();
    expect(attention(2, 'bad')).toBe('bad');
  });
});
