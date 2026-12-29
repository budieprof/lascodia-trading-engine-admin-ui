import { expectTableFocus } from '../../testing/table-focus';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { BarInspectorComponent, alignedHistory } from './bar-inspector.component';
import type { BarInspection, TargetInspection } from '../../model/bar-inspector';
import type { TargetTrace } from '../../types/data.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PREVIEW_TARGET: TargetInspection = {
  type: 'longBarrierFirst',
  source: 'preview',
  outcome: 'Profit',
  label: 1,
  className: null,
  value: null,
  netR: 2,
  unlabelledReason: null,
  reason: null,
  entryIndex: 20,
  entryUtc: '2024-01-01T20:00:00Z',
  entryPrice: null,
  profitPrice: null,
  stopPrice: null,
  eventLevel: null,
  atr: null,
  expiryUtc: null,
  horizonEndIndex: 23,
  horizonEndUtc: '2024-01-02T00:00:00Z',
  resolveIndex: null,
  engineResolveIndex: null,
  resolveBarOpenUtc: null,
  resolveUtc: null,
  path: [],
  costs: null,
  inputs: [],
};

function inspection(target: TargetInspection = PREVIEW_TARGET): BarInspection {
  return {
    index: 19,
    barOpenUtc: '2024-01-01T19:00:00.000Z',
    decisionUtc: '2024-01-01T20:00:00.000Z',
    ohlc: { open: 1.1, high: 1.101, low: 1.099, close: 1.1005 },
    inputs: [{ name: 'momentum', value: 1.9, sets: ['control'] }],
    target,
    folds: [],
    outsideFolds: true,
    inHoldout: false,
    prediction: {
      state: 'notLoaded',
      trialKey: null,
      raw: null,
      calibrated: null,
      fold: null,
      label: null,
      outcome: null,
      decision: 'none',
      reason: 'Select a trial.',
    },
  };
}

const TRACE: TargetTrace = {
  decisionIndex: 0,
  anchorUtc: '2024-01-01T20:00:00Z',
  earliestEntryUtc: '2024-01-01T20:00:00Z',
  entryPrice: 1.1021,
  profitBarrier: 1.1061,
  stopBarrier: 1.1001,
  eventLevel: null,
  expiryUtc: '2024-01-02T00:00:00Z',
  path: [],
  outcome: 'Profit',
  label: 1,
  className: 'profit first',
  value: null,
  netR: 2,
  reason: 'profit barrier touched first',
  finalObservationUtc: '2024-01-01T23:00:00Z',
  costs: null,
  atr: 0.002,
  resolveIndex: 3,
  resolveBarOpenUtc: '2024-01-01T22:00:00Z',
  inputs: [],
};

describe('BarInspectorComponent (W11c engine trace)', () => {
  let fixture: ComponentFixture<BarInspectorComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let emitted: (TargetTrace | null)[];

  function setup(permissions = ['studio.read', 'studio.edit'], ins = inspection()): void {
    TestBed.configureTestingModule({
      imports: [BarInspectorComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BarInspectorComponent);
    fixture.componentRef.setInput('inspection', ins);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('studyJson', '{"schemaVersion":1}');
    fixture.componentRef.setInput('featureSource', '//@version=6');
    fixture.componentRef.setInput('draftVersion', 3);
    emitted = [];
    fixture.componentInstance.traceLoaded.subscribe((t) => emitted.push(t));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const req = (path: string, method = 'GET'): TestRequest =>
    http.expectOne((r) => r.method === method && r.url === `${BASE}${path}`);
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await wait(0);
    fixture.detectChanges();
  }

  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => http.verify());

  it('lets the keyboard reach the inspected feature values', () => {
    setup(['studio.read']);
    expectTableFocus(el.querySelector('table'), 'Feature values on this bar');
  });

  it('reads the engine trace of the selected decision and emits it (draft version sent)', async () => {
    setup();
    expect(q('rs-insp-trace-source')!.textContent).toContain('Reading the engine');
    await wait(300);
    const post = req('/studies/7/target-preview', 'POST');
    expect(post.request.body).toMatchObject({
      fromUtc: '2024-01-01T19:00:00.000Z',
      take: 1,
      draftVersion: 3,
    });
    post.flush(
      ok({
        valid: true,
        diagnostics: [],
        draftVersion: 3,
        timing: {
          serverMilliseconds: 700,
          budgetMilliseconds: 250,
          overBudget: true,
          ifOverBudget: 'asynchronousPreview',
          traceId: 'z',
        },
        rows: [TRACE],
      }),
    );
    await render();
    expect(emitted).toEqual([TRACE]);
    expect(q('rs-insp-trace-source')!.textContent).toContain('Engine trace');
    expect(q('rs-insp-over-budget')!.textContent).toContain('700 ms');
  });

  it('shows the engine’s ATR, resolution bar and inputs from the merged inspection', async () => {
    setup(
      ['studio.read', 'studio.edit'],
      inspection({
        ...PREVIEW_TARGET,
        source: 'engine',
        atr: 0.002,
        entryPrice: 1.1021,
        profitPrice: 1.1061,
        stopPrice: 1.1001,
        resolveIndex: 22,
        resolveBarOpenUtc: '2024-01-01T22:00:00Z',
        resolveUtc: '2024-01-01T23:00:00Z',
        inputs: [
          {
            input: 'cpi',
            kind: 'sideInput',
            feed: 'econ',
            eventTimeUtc: '2024-01-01T12:30:00Z',
            availableAtUtc: '2024-01-01T12:30:05Z',
            ageMinutes: 449.9,
            state: 'Value',
            value: 3.1,
          },
          {
            input: 'late',
            kind: 'context',
            feed: 'engine.candle',
            eventTimeUtc: null,
            availableAtUtc: '2024-01-01T21:00:00Z',
            ageMinutes: null,
            state: 'Fresh',
            value: 1,
          },
        ],
      }),
    );
    await render();
    expect(q('rs-insp-atr')!.textContent).toContain('0.002000');
    expect(q('rs-insp-resolve')!.textContent).toContain(
      'at the close of the bar opening 1 Jan 22:00 → 1 Jan 23:00 UTC',
    );
    const inputs = q('rs-insp-inputs')!;
    expect(inputs.textContent).toContain('Side input');
    expect(inputs.textContent).toContain('after the decision');
    expect(el.textContent).not.toMatch(/reconstruct/i);
    await wait(300);
    req('/studies/7/target-preview', 'POST').flush(
      ok({ valid: true, diagnostics: [], rows: [TRACE] }),
    );
  });

  it('says the trace is unavailable — never reconstructs — without studio.edit', async () => {
    setup(['studio.read']);
    await wait(300);
    http.expectNone(`${BASE}/studies/7/target-preview`);
    await render();
    expect(q('rs-insp-trace-source')!.textContent).toContain('needs studio.edit');
    expect(el.textContent).not.toMatch(/reconstruct/i);
    expect(emitted).toEqual([null]);
  });

  it('a refused trace is unavailable with the engine’s words; a late answer for an older draft is dropped', async () => {
    setup();
    await wait(300);
    req('/studies/7/target-preview', 'POST').flush({
      status: false,
      data: null,
      message: 'Previews are paused',
      responseCode: '-11',
    });
    await render();
    expect(q('rs-insp-trace-source')!.textContent).toContain('Previews are paused');
    expect(emitted).toEqual([null]);

    fixture.componentRef.setInput('studyJson', '{"schemaVersion":1,"name":"x"}');
    fixture.detectChanges();
    await wait(300);
    req('/studies/7/target-preview', 'POST').flush(
      ok({ valid: true, diagnostics: [], draftVersion: 2, rows: [TRACE] }),
    );
    await render();
    expect(emitted).toEqual([null]);
  });
});

describe('alignedHistory (review fix: trace and preview chart share the program start)', () => {
  it('sends the preview history start when it is before the inspected bar', () => {
    expect(
      alignedHistory('2019-12-13T00:00:00Z', '2019-12-01T00:00:00Z', '2020-01-03T04:00:00Z'),
    ).toEqual({ historyFromUtc: '2019-12-13T00:00:00Z', dataFromUtc: '2019-12-01T00:00:00Z' });
  });
  it('never sends a history start at or after the bar (the engine would refuse it)', () => {
    expect(alignedHistory('2020-01-03T04:00:00Z', null, '2020-01-03T04:00:00Z')).toEqual({});
    expect(alignedHistory(null, null, '2020-01-03T04:00:00Z')).toEqual({});
  });
  it('drops a load start that is after the history start', () => {
    expect(
      alignedHistory('2019-12-13T00:00:00Z', '2019-12-20T00:00:00Z', '2020-01-03T04:00:00Z'),
    ).toEqual({ historyFromUtc: '2019-12-13T00:00:00Z' });
  });
});
