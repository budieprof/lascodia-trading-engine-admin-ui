import { describe, expect, it } from 'vitest';

import { emptyEventDraft } from './ri-stopping';
import {
  EVENT_FIELDS,
  attention,
  fieldFilled,
  kindFields,
  newest,
  otherFields,
  subjectLabel,
} from './ri-view-stops';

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

  it('newest instant and readable subjects', () => {
    expect(newest([null, '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'])).toBe(
      '2026-12-02T00:00:00Z',
    );
    expect(newest([])).toBeNull();
    expect(subjectLabel('investigation:21')).toBe('Investigation #21');
    expect(subjectLabel('catalogue/x')).toBe('catalogue/x');
    expect(attention(0)).toBeUndefined();
    expect(attention(2, 'bad')).toBe('bad');
  });
});
