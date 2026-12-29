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

import { By } from '@angular/platform-browser';

import { DataTabComponent, SYMBOL_DEBOUNCE_MS } from './data-tab.component';
import {
  DATA_SOURCES_DEBOUNCE_MS,
  DataSourcesComponent,
} from '../data-sources/data-sources.component';
import { storedHistoryText } from '../../model/data-coverage';
import { DataTableComponent } from '@shared/components/data-table/data-table.component';
import type { PagedData } from '@core/api/api.types';
import type { StudyDataSource } from '../../types/data.types';
import type { ResearchStudyDetail, ResearchStudyRun } from '../../research-studio.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const fail = (message: string, responseCode: string, data: unknown = null) => ({
  data,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const STUDY_JSON = `{
  // kept
  "schemaVersion": 1,
  "name": "s",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "features": { "sets": { "control": ["m"] } },
  "target": { "type": "longBarrierFirst" },
  "learners": [ { "id": "lin", "type": "Logistic" } ],
  "evaluation": { "costs": { "spreadPips": 1 } }
}`;

const SOURCES = {
  instruments: [
    {
      symbol: 'EURUSD',
      assetClass: 'FxMajor',
      priceBasis: 'bid',
      source: 'mt5:ea',
      settlementCurrency: 'USD',
      calendar: 'fx-24x5',
      timeZone: 'UTC',
      pipSize: 0.0001,
      status: 'Active',
      coverage: { H1: { firstUtc: '2015-01-01T00:00:00Z', lastUtc: '2026-12-15T00:00:00Z' } },
    },
  ],
  sideInputKinds: ['economic'],
  economicCountries: ['US'],
  externalDependencies: ['Exchange depth needs a depth vendor.'],
};

function study(extra: Partial<ResearchStudyDetail> = {}): ResearchStudyDetail {
  return {
    id: 7,
    name: 's',
    description: null,
    draftStudyJson: STUDY_JSON,
    draftFeatureSource: '',
    draftVersion: 3,
    latestRevisionNumber: 1,
    forkedFromStudyId: null,
    forkedFromRevisionId: null,
    isArchived: false,
    createdBy: 'e2e',
    createdAtUtc: '2026-12-01T00:00:00Z',
    updatedAtUtc: '2026-12-01T00:00:00Z',
    revisions: [],
    trialCount: 1,
    ...extra,
  };
}

function run(id: number, status: ResearchStudyRun['status'] = 'Completed'): ResearchStudyRun {
  return {
    id,
    researchStudyId: 7,
    researchStudyRevisionId: 900,
    revisionNumber: 1,
    kind: 'Development',
    researchHoldoutEvaluationId: null,
    status,
    stage: 'done',
    progressDone: 1,
    progressTotal: 1,
    progressMessage: null,
    queuedBy: 'e2e',
    queuedAtUtc: '2026-12-15T09:00:00Z',
    startedAtUtc: null,
    completedAtUtc: null,
    cancelRequestedAtUtc: null,
    attempt: 1,
    errorCode: null,
    errorMessage: null,
    fitsExecuted: 1,
    fitsReused: 0,
    summary: null,
    trials: [],
  };
}

const SNAPSHOT = {
  id: 1,
  symbol: 'EURUSD',
  timeframe: 'H1',
  source: 'mt5:ea',
  priceBasis: 'bid',
  feed: 'mt5:ea',
  assetClass: 'FxMajor',
  settlementCurrency: 'USD',
  calendar: 'fx-24x5',
  timeZone: 'UTC',
  calendarDigest: null,
  firstBarUtc: '2017-01-01T00:00:00Z',
  lastBarUtc: '2023-12-29T23:00:00Z',
  developmentCutoffUtc: '2024-01-01T00:00:00Z',
  warmupBars: 250,
  decisionBars: 40000,
  gaps: 2,
  weekendGaps: 300,
  contentHash: 'abcdefabcdefabcdef',
  sourceHash: null,
  inputsDigest: null,
  identity: null,
  coverage: null,
  costs: null,
  corrections: ['2021-03: candle content changed since an earlier snapshot'],
  instrumentEvents: null,
  loadedAtUtc: '2026-12-15T09:00:00Z',
};

const REPLAY = {
  id: 1,
  runId: 41,
  scenarioId: 'wide',
  scenario: { id: 'wide', spreadPips: 3 },
  result: {
    scenario: { id: 'wide', spreadPips: 3 },
    costs: [],
    trials: [
      {
        trialKey: 'tk1',
        key: 'control/lin',
        rows: 12,
        repriced: 12,
        dropped: 0,
        replay: {
          threshold: 0.6,
          model: {
            policy: 'model',
            opportunities: 12,
            trades: 5,
            wins: 3,
            netR: 0.4,
            netRPerTrade: 0.08,
            netRPerOpportunity: 0.03,
            maxDrawdownR: 1,
            acceptanceRate: 0.4,
          },
          takeAll: {
            policy: 'takeAll',
            opportunities: 12,
            trades: 12,
            wins: 6,
            netR: 1,
            netRPerTrade: 0.08,
            netRPerOpportunity: 0.08,
            maxDrawdownR: 3,
            acceptanceRate: 1,
          },
          idle: {
            policy: 'idle',
            opportunities: 12,
            trades: 0,
            wins: 0,
            netR: 0,
            netRPerTrade: 0,
            netRPerOpportunity: 0,
            maxDrawdownR: 0,
            acceptanceRate: 0,
          },
          randomMatched: {
            draws: 10,
            meanNetR: 0,
            p05NetR: -1,
            p95NetR: 1,
            shareAtLeastModel: 0.3,
          },
          gainVsTakeAll: -0.6,
          gainVsRandomMean: 0.4,
          gainVsIdle: 0.4,
          changedDecisionIndexes: [],
        },
        baseNetR: 2,
        scenarioNetR: 0.4,
      },
    ],
    note: 'Stored scores, no refit.',
  },
  dataHash: 'abcabcabcabc',
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
};

describe('DataTabComponent (W3 data & costs)', () => {
  let fixture: ComponentFixture<DataTabComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(
    opts: { runs?: ResearchStudyRun[]; study?: ResearchStudyDetail; permissions?: string[] } = {},
  ): void {
    TestBed.configureTestingModule({
      imports: [DataTabComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(
          ...(opts.permissions ?? ['studio.read', 'studio.edit', 'studio.run']),
        ),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DataTabComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('study', opts.study ?? study());
    fixture.componentRef.setInput('studyJson', STUDY_JSON);
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('runs', opts.runs ?? []);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const req = (path: string, method = 'GET'): TestRequest =>
    http.expectOne((r) => r.method === method && r.url.split('?')[0] === `${BASE}${path}`);
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  /** Presses the confirmation dialog's "Replay and record". */
  function confirmReplay(): void {
    const btn = [...el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === 'Replay and record',
    );
    expect(btn, 'the replay confirmation').toBeTruthy();
    btn!.click();
    fixture.detectChanges();
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  function catalog(): void {
    req('/target-catalog').flush(
      ok({
        taskTypes: ['binary'],
        families: [],
        binaryLearners: [],
        valueLearners: [],
        expressionIdentifiers: {},
        expressionFutureOperators: {},
        expressionFunctions: {},
        sideInputKinds: ['economic'],
        sideInputFields: { economic: ['CPI'] },
        financingModes: ['engineSwap'],
        featureTypes: ['float'],
        notes: [],
      }),
    );
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));

  afterEach(() => http.verify());

  /** The data-sources panel (its grid adapter is driven directly: jsdom paints only part of an auto-height grid). */
  const sources = () =>
    fixture.debugElement.query(By.directive(DataSourcesComponent))
      .componentInstance as DataSourcesComponent;

  it('lets the keyboard reach the side input snapshots', async () => {
    setup({ runs: [run(41)] });
    sourcesReq().flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(
      ok({
        runId: 41,
        snapshots: [SNAPSHOT],
        sideInputs: [{ id: 1, inputId: 'Calendar', contentHash: 'sample' }],
      }),
    );
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expectTableFocus(q('rs-run-dataset')!.querySelector('table'), 'Side input snapshots');
  });

  it('names the keyboard stop for each feed', async () => {
    setup({ runs: [run(41)] });
    sourcesReq().flush(ok(SOURCES));
    catalog();
    const coverage = {
      feed: 'Example',
      symbol: 'EURUSD',
      timeframe: 'H1',
      calendar: 'fx-24x5',
      warmupBars: 0,
      present: 20,
      closedSlots: 0,
      missingSlots: 0,
      staleBars: 0,
      presentWhileClosed: 0,
      recordedSpreadBars: 0,
      sessions: [],
      longestMissing: [],
    };
    req('/runs/41/dataset').flush(
      ok({
        runId: 41,
        snapshots: [{ ...SNAPSHOT, coverage }],
        sideInputs: [],
      }),
    );
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expectTableFocus(q('rs-feed-coverage'), 'Feed coverage for Example EURUSD H1');
  });

  it('renders the data sources in the shared server-paged grid with the external dependencies', async () => {
    setup();
    expect(el.querySelector('[data-testid="rs-data-sources"] app-data-table')).not.toBeNull();
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    await render();
    expect(q('rs-data-tab')).not.toBeNull();
    expect(sources().last()!.instruments[0].source).toBe('mt5:ea');
    expect(q('rs-ds-external')!.textContent).toContain('Exchange depth needs a depth vendor.');
    // The column chooser of the compact grid.
    expect(q('table-columns')).not.toBeNull();
  });

  it('re-review B5: each row shows its own stored history, "none stored" only when the engine says so, in server order', async () => {
    setup();
    const row = SOURCES.instruments[0];
    req('/data-sources').flush(
      ok({
        ...SOURCES,
        pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 3 },
        instruments: [
          row,
          {
            ...row,
            symbol: 'EURUSDm',
            coverage: {
              M1: { firstUtc: null, lastUtc: null },
              H1: { firstUtc: null, lastUtc: null },
            },
          },
          { ...row, symbol: 'AEURUSD', coverage: null },
        ],
      }),
    );
    catalog();
    await render();
    // The grid page keeps the engine's order; each row's history comes from its own coverage.
    let page: PagedData<StudyDataSource> | null = null;
    sources()
      .fetch({ currentPage: 1, itemCountPerPage: 50 })
      .subscribe((p) => (page = p));
    req('/data-sources').flush(
      ok({
        ...SOURCES,
        pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 3 },
        instruments: [
          row,
          {
            ...row,
            symbol: 'EURUSDm',
            coverage: {
              M1: { firstUtc: null, lastUtc: null },
              H1: { firstUtc: null, lastUtc: null },
            },
          },
          { ...row, symbol: 'AEURUSD', coverage: null },
        ],
      }),
    );
    const rows = page!.data;
    expect(rows.map((r) => r.symbol)).toEqual(['EURUSD', 'EURUSDm', 'AEURUSD']);
    expect(storedHistoryText(rows[0])).toBe('H1: Jan 2015 → 15 Dec 2026');
    expect(storedHistoryText(rows[1])).toBe('none stored');
    expect(storedHistoryText(rows[2])).toBe('not reported by this engine');
    expect(page!.pager.totalItemCount).toBe(3);
    expect(el.textContent).not.toContain('on the study');
  });

  it('gaps round 2: exactly the engine’s sort keys are sortable; the engine is asked to sort and the page is told', async () => {
    setup();
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    await render();
    const sortable = sources()
      .columns()
      .filter((c) => c.sortable)
      .map((c) => c.colId);
    expect(sortable).toEqual(['symbol', 'timeframes', 'coverage', 'lastUpdate']);
    expect(
      sources()
        .columns()
        .find((c) => c.colId === 'lastUpdate')!.headerName,
    ).toBe('Last candle on H1 (UTC)');
    const told: unknown[] = [];
    fixture.componentInstance.sourceSortChanged.subscribe((s) => told.push(s));

    // The grid's header sort (what a click on "Last candle" sets), read through the grid's own request.
    const table = fixture.debugElement.query(By.directive(DataTableComponent))
      .componentInstance as DataTableComponent<StudyDataSource>;
    table.currentPage.set(2);
    table.sortBy.set('lastUpdate');
    table.sortDirection.set('desc');
    sources().reload();
    const sorted = req('/data-sources');
    expect(sorted.request.urlWithParams).toContain('currentPage=2');
    expect(sorted.request.urlWithParams).toContain('sortBy=lastUpdate');
    expect(sorted.request.urlWithParams).toContain('sortDirection=desc');
    expect(sorted.request.urlWithParams).toContain('sortTimeframe=H1');
    sorted.flush(
      ok({ ...SOURCES, pager: { currentPage: 2, itemCountPerPage: 25, totalItemCount: 30 } }),
    );
    await render();
    expect(told).toEqual([{ by: 'lastUpdate', direction: 'desc', timeframe: 'H1' }]);
    expect(q('rs-ds-sorted')!.textContent).toContain('last candle on H1, newest first');

    // Another timeframe: the headers say it and the engine sorts again on it.
    sources().setTimeframe('D1');
    await render();
    expect(
      sources()
        .columns()
        .find((c) => c.colId === 'coverage')!.headerName,
    ).toBe('Stored span on D1 (days)');
    const again = req('/data-sources');
    expect(again.request.urlWithParams).toContain('sortTimeframe=D1');
    again.flush(
      ok({ ...SOURCES, pager: { currentPage: 2, itemCountPerPage: 25, totalItemCount: 30 } }),
    );
    await render();
    expect(told.at(-1)).toEqual({ by: 'lastUpdate', direction: 'desc', timeframe: 'D1' });

    // A column the engine cannot sort is never sent as a key.
    sources()
      .fetch({ currentPage: 1, itemCountPerPage: 25, sortBy: 'pipSize', sortDirection: 'asc' })
      .subscribe();
    const unsorted = req('/data-sources');
    expect(unsorted.request.urlWithParams).not.toContain('sortBy');
    expect(unsorted.request.urlWithParams).not.toContain('sortTimeframe');
    unsorted.flush(ok(SOURCES));
    await render();
    expect(told.at(-1)).toEqual({ by: null, direction: null, timeframe: 'D1' });
    expect(q('rs-ds-sorted')).toBeNull();
  });

  it('gaps round 2: the URL’s sort seeds the grid’s first request', async () => {
    TestBed.configureTestingModule({
      imports: [DataTabComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.edit', 'studio.run'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DataTabComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('study', study());
    fixture.componentRef.setInput('studyJson', STUDY_JSON);
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('runs', []);
    fixture.componentRef.setInput('sourceSort', {
      by: 'coverage',
      direction: null,
      timeframe: 'H4',
    });
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    const first = req('/data-sources');
    // No direction in the URL: the engine's default for the key (desc for coverage), shown on the header.
    expect(first.request.urlWithParams).toContain('sortBy=coverage');
    expect(first.request.urlWithParams).toContain('sortDirection=desc');
    expect(first.request.urlWithParams).toContain('sortTimeframe=H4');
    first.flush(ok(SOURCES));
    catalog();
    await render();
    expect(sources().timeframe()).toBe('H4');
    expect(q('rs-ds-sorted')!.textContent).toContain('stored span on H4, longest first');
  });

  it('says empty only for a successful answer with nothing in it', async () => {
    setup();
    req('/data-sources').flush(ok({ ...SOURCES, instruments: [], externalDependencies: [] }));
    catalog();
    await render();
    const ds = q('rs-data-sources')!;
    expect(ds.querySelector('.empty-title')!.textContent).toContain('No instrument');
    expect(ds.querySelector('[data-testid="rs-panel-error"]')).toBeNull();
  });

  it('shows a refusal as an error, never as empty', async () => {
    setup();
    req('/data-sources').flush(fail('The sources could not be listed.', '-11'));
    catalog();
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('The sources could not be listed.');
    expect(q('rs-panel-empty')).toBeNull();
  });

  it('shows a 403 as forbidden (no Retry) and a 503 -503 as disabled by an operator', async () => {
    setup();
    req('/data-sources').flush(
      { status: false, message: 'denied', responseCode: '-403', data: null },
      { status: 403, statusText: 'Forbidden' },
    );
    catalog();
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(q('rs-panel-forbidden')!.querySelector('button')).toBeNull();

    // Refresh after a forbidden answer (the data-sources panel's own reload).
    sources().reload();
    await render();
    req('/data-sources').flush(
      fail("Research Studio 'previews' is disabled by a platform operator.", '-503'),
      { status: 503, statusText: 'Service Unavailable' },
    );
    await render();
    expect(q('rs-panel-disabled')!.textContent).toContain('disabled by a platform operator');
  });

  it('reads the selected run’s dataset: identity, coverage and correction notices — no per-run read', async () => {
    setup({
      runs: [
        {
          ...run(41),
          listSummary: {
            taskType: 'binary',
            trials: 2,
            bestTrialKey: 'a/b',
            bestTrialId: 9,
            bestBrierSkill: 0.02,
            bestPooledBrier: 0.2,
            usableRowsCommon: 100,
            labelledRows: 90,
            eventRate: 0.4,
            comparisons: 1,
            warnings: 0,
            dataKey: 'datakey0123456789',
            streams: [
              {
                symbol: 'EURUSD',
                barsContentHash: 'barshash0123456789',
                inputsDigest: 'inputs0123456789',
              },
            ],
            ablations: [],
            ablationVariantSets: [],
            estimatedSeconds: null,
            wallSeconds: null,
            cpuSeconds: null,
            peakWorkingSetMb: null,
          },
        },
      ],
    });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [SNAPSHOT], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-run-dataset')!.textContent).toContain('EURUSD H1');
    expect(q('rs-rd-corrections')!.textContent).toContain('candle content changed');
    // W11c: the runs list's listSummary carries the stream keys; GET runs/{id} is never read.
    expect(q('rs-rd-stream-keys')!.textContent).toContain('barshash01234567');
    http.expectNone((r) => r.url.endsWith('/runs/41'));
  });

  it('replays an ad-hoc cost scenario over the stored scores and lists the result', async () => {
    setup({ runs: [run(41)] });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    const cs = q('rs-cost-scenarios')!;
    const id = cs.querySelector<HTMLInputElement>('[data-testid="rs-cs-adhoc-id"]')!;
    id.value = 'wide';
    id.dispatchEvent(new Event('input'));
    const spread = cs.querySelector<HTMLInputElement>('[data-testid="rs-cs-adhoc-spread"]')!;
    spread.value = '3';
    spread.dispatchEvent(new Event('input'));
    await render();
    const replay = cs.querySelector<HTMLButtonElement>('[data-testid="rs-cs-replay"]')!;
    expect(replay.disabled).toBe(false);
    replay.click();
    await render();
    // Kit §10: the replay is persisted and audited — one click opens the confirmation, nothing is sent yet.
    http.expectNone((r) => r.method === 'POST' && r.url.endsWith('/runs/41/cost-scenarios'));
    expect(el.querySelector('[role="dialog"]')!.textContent).toContain('recorded trial');
    confirmReplay();
    const post = req('/runs/41/cost-scenarios', 'POST');
    expect(post.request.body).toEqual({
      scenarios: [expect.objectContaining({ id: 'wide', spreadPips: 3 })],
    });
    post.flush(ok([REPLAY]));
    req('/runs/41/cost-scenarios').flush(ok([REPLAY]));
    await render();
    expect(q('rs-cs-results')!.textContent).toContain('control/lin');
    expect(q('rs-cs-results')!.textContent).toContain('wide');
  });

  it('shows a data.corrected refusal in the engine’s words, marked as corrected data', async () => {
    setup({ runs: [run(41)] });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    const cs = q('rs-cost-scenarios')!;
    const id = cs.querySelector<HTMLInputElement>('[data-testid="rs-cs-adhoc-id"]')!;
    id.value = 'wide';
    id.dispatchEvent(new Event('input'));
    const spread = cs.querySelector<HTMLInputElement>('[data-testid="rs-cs-adhoc-spread"]')!;
    spread.value = '3';
    spread.dispatchEvent(new Event('input'));
    await render();
    cs.querySelector<HTMLButtonElement>('[data-testid="rs-cs-replay"]')!.click();
    await render();
    confirmReplay();
    req('/runs/41/cost-scenarios', 'POST').flush(
      fail(
        'data.corrected: EURUSD H1 changed since run 41 (2021-03); an as-traded replay never sees a revision.',
        'data.corrected',
      ),
    );
    await render();
    const refusal = q('rs-cs-refusal')!;
    expect(refusal.textContent).toContain('Data corrected since the run.');
    expect(refusal.textContent).toContain('EURUSD H1 changed since run 41');
  });

  it('offers no replay without studio.run, nor to a read-only share recipient', async () => {
    setup({ runs: [run(41)], permissions: ['studio.read'] });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-cs-replay')).toBeNull();
  });

  it('a share recipient (canWrite false) cannot replay even with studio.run', async () => {
    setup({
      runs: [run(41)],
      study: study({
        access: {
          level: 'Shared',
          rights: [],
          wholeStudy: true,
          revisionIds: [],
          runIds: [],
          canWrite: false,
          canManage: false,
        },
      }),
    });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-cs-replay')).toBeNull();
  });

  it('an archived study offers no replay (one write gate: archived is read-only)', async () => {
    setup({ runs: [run(41)], study: study({ isArchived: true }) });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-cs-replay')).toBeNull();
  });

  it('names each run with its date and revision, and a run reference opens it in Runs & results', async () => {
    setup({ runs: [{ ...run(41), completedAtUtc: '2026-12-15T14:05:00Z' }] });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    const opened: unknown[] = [];
    fixture.componentInstance.openRun.subscribe((e) => opened.push(e));
    const option = q('rs-cs-run')!.querySelectorAll('option')[1];
    expect(option!.textContent).toContain('rev 1');
    expect(option!.textContent).toContain('15 Dec 2026, 14:05 UTC');
    q('rs-rd-open-run')!.click();
    expect(opened).toEqual([{ runId: 41 }]);
  });

  it('has an in-page nav to its five sections', async () => {
    setup({ runs: [] });
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    await render();
    const nav = el.querySelector('nav[aria-label="Data and costs sections"]')!;
    expect([...nav.querySelectorAll('button')].map((b) => b.textContent!.trim())).toEqual([
      'Inputs',
      'Costs',
      'Cost replay',
      'What a run read',
      'Instruments',
    ]);
    q('rs-data-nav-replay')!.click();
    expect(document.activeElement?.id).toBe('rs-data-sec-replay');
  });

  // ── Usability review 2026-12-16 (Major #1): server-side search and paging, no 1,000 cap ──

  const PAGED = (
    symbols: string[],
    total: number,
    page = 1,
    per = 50,
    filter: string | null = null,
  ) =>
    ok({
      ...SOURCES,
      instruments: symbols.map((symbol) => ({ ...SOURCES.instruments[0], symbol, coverage: null })),
      pager: { currentPage: page, itemCountPerPage: per, totalItemCount: total, filter },
    });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const sourcesReq = () =>
    http.expectOne((r) => r.method === 'GET' && r.url.startsWith(`${BASE}/data-sources`));

  it('asks the engine for the first page (the grid’s 25) and shows "N of total"; the grid pages on the engine', async () => {
    setup();
    const first = sourcesReq();
    expect(first.request.url).toContain('currentPage=1');
    expect(first.request.url).toContain('itemCountPerPage=25');
    expect(first.request.url).not.toContain('search=');
    first.flush(PAGED(['AUDCAD', 'AUDCHF'], 1234, 1, 25));
    catalog();
    await render();
    expect(q('rs-ds-count')!.textContent).toContain('1–2 of 1,234 instrument(s)');
    expect(q('rs-data-sources')!.textContent).toContain('Showing 1–25 of 1,234');
    (
      el.querySelector(
        '[data-testid="rs-data-sources"] button[aria-label="Next page"]',
      ) as HTMLButtonElement
    ).click();
    const next = sourcesReq();
    expect(next.request.url).toContain('currentPage=2');
    next.flush(PAGED(['EURUSD'], 1234, 2, 25));
    await render();
    expect(q('rs-ds-count')!.textContent).toContain('26–26 of 1,234');
  });

  it('searches on the server from the grid’s box (debounced), aborts the previous search and resets to page 1', async () => {
    setup();
    sourcesReq().flush(PAGED(['AUDCAD'], 1234, 1, 25));
    catalog();
    await render();
    const box = el.querySelector(
      '[data-testid="rs-data-sources"] input[aria-label="Search within table"]',
    ) as HTMLInputElement;
    box.value = 'EUR';
    box.dispatchEvent(new Event('input'));
    await wait(DATA_SOURCES_DEBOUNCE_MS + 30);
    const firstSearch = sourcesReq();
    expect(firstSearch.request.url).toContain('search=EUR');
    box.value = 'EUR/USD';
    box.dispatchEvent(new Event('input'));
    await wait(DATA_SOURCES_DEBOUNCE_MS + 30);
    expect(firstSearch.cancelled).toBe(true);
    const second = sourcesReq();
    expect(second.request.url).toContain('search=EUR%2FUSD');
    expect(second.request.url).toContain('currentPage=1');
    second.flush(PAGED(['EURUSD'], 1, 1, 25, 'EUR/USD'));
    await render();
    expect(sources().last()!.instruments[0].symbol).toBe('EURUSD');
    expect(q('rs-ds-count')!.textContent).toContain('matching “EUR/USD”');
  });

  it('says "no instrument matches" only from the engine’s answer for that search', async () => {
    setup();
    sourcesReq().flush(PAGED(['AUDCAD'], 3, 1, 25));
    catalog();
    await render();
    const box = el.querySelector(
      '[data-testid="rs-data-sources"] input[aria-label="Search within table"]',
    ) as HTMLInputElement;
    box.value = 'ZZZ';
    box.dispatchEvent(new Event('input'));
    await wait(DATA_SOURCES_DEBOUNCE_MS + 30);
    sourcesReq().flush(PAGED([], 0, 1, 25, 'ZZZ'));
    await render();
    expect(q('rs-data-sources')!.querySelector('.empty-title')!.textContent).toContain(
      'No instrument matches “ZZZ”',
    );
  });

  it('keeps reading an older engine’s whole list (no pager), paged here and said so', async () => {
    setup();
    sourcesReq().flush(
      ok({
        ...SOURCES,
        instruments: ['EURUSD', 'GBPUSD', 'USDJPY'].map((symbol) => ({
          ...SOURCES.instruments[0],
          symbol,
        })),
      }),
    );
    catalog();
    await render();
    expect(q('rs-ds-count')!.textContent).toContain('1–3 of 3');
    expect(q('rs-ds-count')!.textContent).toContain('paged here');
  });

  it('suggests context-series symbols from an engine search (debounced, previous aborted, no cap)', async () => {
    setup();
    sourcesReq().flush(PAGED(['AUDCAD'], 1234));
    catalog();
    await render();
    const editor = fixture.debugElement.query(By.css('app-rs-inputs-editor'));
    editor.triggerEventHandler('symbolQuery', 'US');
    await wait(SYMBOL_DEBOUNCE_MS + 30);
    const first = http.expectOne((r) => r.url.includes('search=US'));
    editor.triggerEventHandler('symbolQuery', 'USDCH');
    await wait(SYMBOL_DEBOUNCE_MS + 30);
    expect(first.cancelled).toBe(true);
    const second = http.expectOne((r) => r.url.includes('search=USDCH'));
    expect(second.request.url).toContain('itemCountPerPage=25');
    second.flush(PAGED(['USDCHF'], 1, 1, 25, 'USDCH'));
    await render();
    const options = [...el.querySelectorAll('[data-testid="rs-in-symbols"] option')].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(options).toEqual(['USDCHF']);
    expect(q('rs-in-symbols-status')!.textContent).toContain('1 instrument(s) match “USDCH”');
  });

  it('names economic countries and describes side-input fields from the catalogue', async () => {
    setup();
    sourcesReq().flush(PAGED(['EURUSD'], 1));
    req('/target-catalog').flush(
      ok({
        taskTypes: ['binary'],
        families: [],
        binaryLearners: [],
        valueLearners: [],
        expressionIdentifiers: {},
        expressionFutureOperators: {},
        expressionFunctions: {},
        sideInputKinds: ['economic'],
        sideInputFields: { economic: ['NFP'] },
        sideInputFieldDescriptions: {
          economic: { NFP: 'Non Farm Payrolls (monthly change, thousands)' },
        },
        economicCountryNames: { US: 'United States (USD)', EU: 'Euro area (EUR)' },
        financingModes: [],
        featureTypes: [],
        notes: [],
      }),
    );
    await render();
    const editor = fixture.debugElement.query(By.css('app-rs-inputs-editor')).componentInstance as {
      countries: () => string[];
      fieldLabel: (k: string, f: string) => string;
      countryLabel: (c: string) => string;
    };
    expect(editor.countries()).toEqual(['EU', 'US']);
    expect(editor.fieldLabel('economic', 'NFP')).toBe(
      'NFP — Non Farm Payrolls (monthly change, thousands)',
    );
    expect(editor.countryLabel('US')).toBe('US — United States (USD)');
  });

  it('reads per-session FEED coverage from `coverage` and the rest from `inputsCoverage`', async () => {
    setup({ runs: [run(41)] });
    sourcesReq().flush(ok(SOURCES));
    catalog();
    const FEED = {
      feed: 'mt5:ea',
      symbol: 'EURUSD',
      timeframe: 'H1',
      calendar: 'fx-24x5',
      warmupBars: 250,
      present: 1000,
      closedSlots: 10,
      missingSlots: 3,
      staleBars: 0,
      presentWhileClosed: 0,
      recordedSpreadBars: 0,
      sessions: [{ session: 'London', expected: 400, present: 398, missing: 2, stale: 0 }],
      longestMissing: [],
      publication: 'close',
    };
    req('/runs/41/dataset').flush(
      ok({
        runId: 41,
        snapshots: [
          {
            ...SNAPSHOT,
            corrections: null,
            coverage: FEED,
            inputsCoverage: {
              sideInputs: [],
              context: [],
              contextCoverage: [{ ...FEED, symbol: 'USDCHF', sessions: [] }],
              featureValues: [],
              contextExcludedRows: 4,
              costUnavailableRows: 0,
              providerReads: 0,
            },
          },
        ],
        sideInputs: [],
      }),
    );
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-rd-no-sessions')).toBeNull();
    expect(q('rs-run-dataset')!.textContent).toContain('London');
    expect(q('rs-rd-inputs')!.textContent).toContain('4 row(s) excluded for stale context');
    expect(el.querySelectorAll('[data-testid="rs-feed-coverage"]').length).toBe(2);
  });

  it('says corrections are engine-detected; a studio.manage holder declares a data problem by quarantine', async () => {
    setup({ runs: [run(41)], permissions: ['studio.read', 'studio.manage'] });
    sourcesReq().flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [SNAPSHOT], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-rd-corrections')!.textContent).toContain('Correction detected by the engine');
    expect(q('rs-rd-declare')!.textContent).toContain('detected by the engine only');
    expect(q('rs-rd-declare')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/governance',
    );
    q('rs-rd-quarantine-1')!.click();
    await render();
    const reason = q('rs-reason') as HTMLTextAreaElement;
    reason.value = 'Broker re-sent March 2021 candles with wrong highs';
    reason.dispatchEvent(new Event('input'));
    await render();
    q('rs-reason-confirm')!.click();
    const post = http.expectOne(`${BASE}/ops/quarantines`);
    expect(post.request.body).toEqual({
      snapshotId: 1,
      cause: 'badData',
      reason: 'Broker re-sent March 2021 candles with wrong highs',
    });
    post.flush(
      ok(
        {
          quarantineId: 5,
          snapshotId: 1,
          contentHash: 'abc',
          symbol: 'EURUSD',
          timeframe: 'H1',
          cause: 'BadData',
          reason: 'r',
          affected: {
            runIds: [41],
            trialIds: [],
            releaseIds: [],
            activeBindingRevisionIds: [],
            spentHoldoutIds: [],
            studyIds: [7],
          },
        },
        'Snapshot quarantined',
      ),
    );
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [SNAPSHOT], sideInputs: [] }));
    await render();
    expect(q('rs-rd-notice')!.textContent).toContain('Quarantine #5');
    expect(q('rs-rd-notice')!.textContent).toContain('1 run(s)');
  });

  it('offers no quarantine without studio.manage and says who can', async () => {
    setup({ runs: [run(41)], permissions: ['studio.read'] });
    sourcesReq().flush(ok(SOURCES));
    catalog();
    req('/runs/41/dataset').flush(ok({ runId: 41, snapshots: [SNAPSHOT], sideInputs: [] }));
    req('/runs/41/cost-scenarios').flush(ok([]));
    await render();
    expect(q('rs-rd-quarantine-1')).toBeNull();
    expect(q('rs-rd-declare')!.textContent).toContain('needs studio.manage');
  });

  it('reads the study symbol’s stored history on request (the paged list carries none)', async () => {
    setup();
    sourcesReq().flush(PAGED(['EURUSD'], 1));
    catalog();
    await render();
    q('rs-ds-study-coverage-load')!.click();
    const detail = http.expectOne(`${BASE}/data-sources?symbol=EURUSD`);
    detail.flush(ok({ ...SOURCES, pager: null }));
    await render();
    expect(q('rs-ds-study-coverage')!.textContent).toContain('Stored history of EURUSD');
    expect(q('rs-ds-study-coverage')!.textContent).toContain('H1');
  });
});
