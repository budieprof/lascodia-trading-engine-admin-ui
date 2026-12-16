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

import { DataTabComponent } from './data-tab.component';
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

  it('renders the data sources with their identity and the external dependencies', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    req('/data-sources').flush(ok(SOURCES));
    catalog();
    await render();
    expect(q('rs-data-tab')).not.toBeNull();
    expect(q('rs-data-sources')!.textContent).toContain('EURUSD');
    expect(q('rs-data-sources')!.textContent).toContain('mt5:ea');
    expect(q('rs-ds-external')!.textContent).toContain('Exchange depth needs a depth vendor.');
  });

  it('says empty only for a successful answer with nothing in it', async () => {
    setup();
    req('/data-sources').flush(ok({ ...SOURCES, instruments: [], externalDependencies: [] }));
    catalog();
    await render();
    expect(q('rs-panel-empty')).not.toBeNull();
    expect(q('rs-panel-error')).toBeNull();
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

    // Retry after a disabled answer (the data-sources reload).
    fixture.componentInstance.loadSources();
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
});
