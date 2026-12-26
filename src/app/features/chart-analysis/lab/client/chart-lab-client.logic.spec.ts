import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import type { FreshnessReport } from '@features/research-studio/intelligence/types/ri.types';

import type { ChartSelection } from '../chart-lab.contracts';
import {
  AL2_TEXT,
  UNKNOWN_OUTCOME_TEXT,
  attributeBody,
  attributeRequestKey,
  attributionTerminal,
  isAttributionBusy,
  capabilityOf,
  capabilityText,
  chartRequestKey,
  designsOfQuestion,
  envelopeFailure,
  freshnessHeadline,
  freshnessRows,
  openBody,
  subjectChoices,
  thrownFailure,
  utcText,
  type LabProbe,
} from './chart-lab-client.logic';

export const SEL: ChartSelection = {
  schema: 'chart-selection/1',
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromMs: Date.UTC(2026, 10, 2),
  toMs: Date.UTC(2026, 10, 9),
  priceLow: null,
  priceHigh: null,
  clockCutoffMs: Date.UTC(2026, 11, 26),
  strategyIds: [1208],
  note: null,
  capturedAtMs: Date.UTC(2026, 11, 26),
  digest: '0123456789abcdef',
};

const all = () => true;

describe('chart-lab: P2-B client logic', () => {
  it('B-1: the attribute body is exact (selection window, subject, investigation, request key)', () => {
    expect(attributeBody(SEL, 1208, 21)).toEqual({
      subjectKind: 'Strategy',
      subjectId: 1208,
      fromUtc: '2026-11-02T00:00:00.000Z',
      toUtc: '2026-11-09T00:00:00.000Z',
      investigationId: 21,
      requestKey: 'chart:0123456789abcdef:Strategy:1208:1793577600000-1794182400000:i21',
    });
    expect(attributeBody(SEL, 1208, null)).not.toHaveProperty('investigationId');
  });

  it('B-1: the open body is exact (FailureAttribution over the selection, request key)', () => {
    expect(
      openBody(SEL, { questionId: 41, mandateId: 5, designRecordId: 12, strategyId: 1208 }),
    ).toEqual({
      questionId: 41,
      mandateId: 5,
      designRecordId: 12,
      kind: 'FailureAttribution',
      subjectKind: 'Strategy',
      subjectId: 1208,
      windowFromUtc: '2026-11-02T00:00:00.000Z',
      windowToUtc: '2026-11-09T00:00:00.000Z',
      requestKey: 'chart:0123456789abcdef:Strategy:1208',
    });
  });

  it('E11: the attribution key is built from the body — same body, same key; any change, a new key', () => {
    const k = attributeRequestKey(SEL, 1208, 21);
    expect(k).toBe('chart:0123456789abcdef:Strategy:1208:1793577600000-1794182400000:i21');
    expect(attributeRequestKey(SEL, 1208, 21)).toBe(k);
    expect(attributeRequestKey(SEL, 1208, null)).toBe(
      'chart:0123456789abcdef:Strategy:1208:1793577600000-1794182400000:i0',
    );
    expect(attributeRequestKey(SEL, 7, 21)).not.toBe(k);
    expect(attributeRequestKey({ ...SEL, toMs: SEL.toMs + 3_600_000 }, 1208, 21)).not.toBe(k);
    expect(attributeRequestKey({ ...SEL, digest: 'ffffffffffffffff' }, 1208, 21)).not.toBe(k);
    const longest = attributeRequestKey(
      { digest: 'ffffffffffffffff', fromMs: 99_999_999_999_999, toMs: 99_999_999_999_999 },
      999_999_999_999,
      999_999_999_999,
    );
    expect(longest).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(longest.length).toBeLessThanOrEqual(120);
  });

  it('E11: terminal statuses and the attribution-busy refusal', () => {
    expect(['Completed', 'Refused', 'Failed'].every(attributionTerminal)).toBe(true);
    expect(attributionTerminal('Running')).toBe(false);
    expect(attributionTerminal(null)).toBe(false);
    expect(
      isAttributionBusy({
        data: null,
        status: false,
        responseCode: '-11',
        message: 'attribution-busy: another request holds the key',
      }),
    ).toBe(true);
    expect(
      isAttributionBusy({
        data: null,
        status: false,
        responseCode: '-11',
        message: 'request-key-conflict: the key was used for another body',
      }),
    ).toBe(false);
    expect(
      isAttributionBusy({
        data: null,
        status: true,
        responseCode: '00',
        message: 'attribution-busy',
      }),
    ).toBe(false);
  });

  it('the request key fits the engine rule [A-Za-z0-9._:-]{1,120}', () => {
    const k = chartRequestKey('ffffffffffffffff', 'Strategy', 99999999);
    expect(k).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(k.length).toBeLessThanOrEqual(120);
  });

  it('B-2: permission first, in order, then the probe; every state is worded', () => {
    const none = () => false;
    const ready: LabProbe = { kind: 'ready' };
    expect(capabilityOf('explain', none, ready)).toEqual({
      kind: 'needs-permission',
      permission: 'lab.read',
    });
    expect(capabilityOf('explain', (k) => k === 'lab.read', ready)).toEqual({
      kind: 'needs-permission',
      permission: 'lab.investigate',
    });
    expect(capabilityOf('open', (k) => k !== 'intel.read', ready)).toEqual({
      kind: 'needs-permission',
      permission: 'intel.read',
    });
    expect(capabilityOf('freshness', none, ready)).toEqual({
      kind: 'needs-permission',
      permission: 'intel.read',
    });
    // RI-only: no laboratory probe decides it.
    expect(capabilityOf('freshness', all, { kind: 'not-on-engine' })).toEqual({ kind: 'ready' });
    expect(capabilityOf('list', all, { kind: 'not-on-engine' })).toEqual({ kind: 'not-on-engine' });
    expect(
      capabilityOf('explain', all, {
        kind: 'switched-off',
        reason: 'attribution.off: Failure attribution is off',
      }),
    ).toEqual({
      kind: 'switched-off',
      reason: 'attribution.off: Failure attribution is off',
    });

    expect(capabilityText({ kind: 'needs-permission', permission: 'lab.investigate' })).toBe(
      'Needs lab.investigate',
    );
    expect(capabilityText({ kind: 'switched-off', reason: 'paused' })).toBe('Switched off: paused');
    expect(capabilityText({ kind: 'not-on-engine' })).toContain('Not on this engine');
    expect(capabilityText({ kind: 'loading' })).toContain('Checking');
    expect(capabilityText({ kind: 'error', message: 'HTTP 500' })).toContain('could not be read');
    expect(capabilityText({ kind: 'not-available-yet', waitsFor: 'AL-2' })).toBe(AL2_TEXT);
  });

  it('B-5: "Find similar" is never ready, whatever is held or served', () => {
    for (const probe of [
      { kind: 'ready' },
      { kind: 'loading' },
      { kind: 'not-on-engine' },
    ] as LabProbe[])
      expect(capabilityOf('find-similar', all, probe)).toEqual({
        kind: 'not-available-yet',
        waitsFor: 'AL-2',
      });
    expect(AL2_TEXT).toBe("Not available yet: waits for the laboratory's scanner (AL-2)");
  });

  it('failures: plain 404 = not on engine, 503 = switched off with the message, envelopes verbatim', () => {
    expect(thrownFailure(new HttpErrorResponse({ status: 404, error: '' }), 'x')).toEqual({
      kind: 'not-on-engine',
    });
    expect(
      thrownFailure(
        new HttpErrorResponse({
          status: 503,
          error: { status: false, responseCode: '-503', message: 'Investigations are off' },
        }),
        'x',
      ),
    ).toEqual({ kind: 'switched-off', text: 'Investigations are off' });
    expect(
      thrownFailure(
        new HttpErrorResponse({
          status: 404,
          error: { status: false, responseCode: '-14', message: 'Investigation' },
        }),
        'x',
      ).kind,
    ).toBe('hidden');
    expect(
      envelopeFailure(
        {
          data: null,
          status: false,
          message: 'not-development: the window overlaps a holdout',
          responseCode: '-11',
        },
        'x',
      ),
    ).toEqual({
      kind: 'refused',
      text: 'not-development: the window overlaps a holdout',
    });
    expect(
      envelopeFailure(
        { data: null, status: false, message: '', responseCode: '-202-approval' },
        'x',
      ).kind,
    ).toBe('pending');
    expect(
      envelopeFailure({ data: null, status: false, message: 'off', responseCode: '-503' }, 'x'),
    ).toEqual({
      kind: 'switched-off',
      text: 'off',
    });
  });

  it('rule 12: a timeout, a dropped connection or a gateway failure of an attribution is "outcome unknown"', () => {
    for (const status of [0, 408, 502, 504, 500])
      expect(thrownFailure(new HttpErrorResponse({ status }), 'x', true)).toEqual({
        kind: 'unknown-outcome',
        text: UNKNOWN_OUTCOME_TEXT,
      });
    expect(thrownFailure({ name: 'TimeoutError' }, 'x', true).kind).toBe('unknown-outcome');
    // A read is never "outcome unknown".
    expect(thrownFailure(new HttpErrorResponse({ status: 0 }), 'Read failed.').kind).toBe(
      'refused',
    );
    // A refusal that came back answered is still a refusal, even for the attribution.
    expect(
      thrownFailure(
        new HttpErrorResponse({
          status: 403,
          error: { status: false, responseCode: '-403', message: 'needs lab.investigate' },
        }),
        'x',
        true,
      ),
    ).toEqual({ kind: 'refused', text: 'needs lab.investigate' });
  });

  it('B-4: trial counts are the engine numbers — the headline is maxEffectiveTrialCount, never a sum of buckets', () => {
    const report = {
      symbol: 'EURUSD',
      timeframe: 'H1',
      family: null,
      fromUtc: '2026-11-02T00:00:00Z',
      toUtc: '2026-11-09T00:00:00Z',
      state: 'DevelopmentUsed',
      maxEffectiveTrialCount: 37,
      confirmationAllowed: true,
      enforced: false,
      enforceSource: 'default',
      spentAfterTrials: 200,
      knownHistoryFromUtc: null,
      catalogVersion: 1,
      refusal: null,
      buckets: [
        {
          periodStart: '2026-11-01T00:00:00Z',
          timeframe: 'H1',
          family: 'direction:next-bar',
          state: 'DevelopmentUsed',
          trialCount: 30,
          inheritedTrialCount: 7,
          effectiveTrialCount: 37,
          exposureCount: 2,
          confirmationSpent: false,
          spentBy: null,
          spentAtUtc: null,
          lowerBound: true,
          stored: true,
        },
        {
          periodStart: '2026-11-01T00:00:00Z',
          timeframe: 'H1',
          family: 'volatility:atr',
          state: 'Untouched',
          trialCount: 0,
          inheritedTrialCount: 5,
          effectiveTrialCount: 5,
          exposureCount: 0,
          confirmationSpent: false,
          spentBy: null,
          spentAtUtc: null,
          lowerBound: false,
          stored: false,
        },
      ],
    } as FreshnessReport;
    expect(freshnessHeadline(report)).toBe(
      '37 effective trials on the most-used bucket (lower bound) · Development used',
    );
    expect(freshnessHeadline(report)).not.toContain('42');
    const rows = freshnessRows(report);
    expect(
      rows.map((r) => [
        r.family,
        r.effectiveTrialCount,
        r.trialCount,
        r.inheritedTrialCount,
        r.lowerBound,
      ]),
    ).toEqual([
      ['direction:next-bar', 37, 30, 7, true],
      ['volatility:atr', 5, 0, 5, false],
    ]);
    expect(rows[0].period).toBe('2026-11');
  });

  it('E10: designs are filtered to the question in the browser and say so only when other rows came back', () => {
    const d = (id: number, questionId: number | null) =>
      ({ id, questionId, title: `d${id}` }) as never;
    expect(designsOfQuestion([d(1, 41), d(2, 99), d(3, null)], 41)).toEqual({
      rows: [d(1, 41)],
      read: 3,
      filteredInBrowser: true,
    });
    expect(designsOfQuestion([d(1, 41)], 41).filteredInBrowser).toBe(false);
  });

  it('subjects: strategies isolated at capture first, then those isolated now, once each', () => {
    expect(subjectChoices(SEL, [7, 1208, 9])).toEqual([1208, 7, 9]);
    expect(subjectChoices(null, [])).toEqual([]);
  });

  it('times are UTC with the zone written', () => {
    expect(utcText(Date.UTC(2026, 10, 2, 9, 5))).toBe('2026-11-02 09:05 UTC');
    expect(utcText(null)).toBe('not sent');
  });
});
