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
import { QUALIFY_AUTO_PREVIEW_MS } from '../../components/qualify-panel/qualify-panel.component';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { realtimeStub } from '../../testing/realtime-stub';
import { BindingsPageComponent } from './bindings-page.component';
import type { ResearchBinding } from '../../types/deploy.types';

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

const BINDING: ResearchBinding = {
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
  activeLive: null,
  revisions: [],
  replicas: [],
};

const INSPECTOR = {
  bindingId: 61,
  pineAlias: 'binding:eurusd-trend',
  usage: 'Required',
  usageMeaning: 'New entries are refused without a score.',
  outputs: {},
  outputMeanings: {},
  confidenceDefinition: 'Predicted-class probability: max(p, 1 − p).',
  estimator: 'Gbm',
  calibration: 'Platt',
  decisionThreshold: 0.6,
  calibrationWindowEce: 0.02,
  calibrationWindowBrier: 0.2,
  calibrationRows: 400,
  liveResolved: 0,
  liveEce: null,
  coverage: {},
  effectiveLive: null,
  effectivePaper: null,
  availabilityRule: 'readable from the close',
};

const REFUSED_RECORD = {
  revisionId: null,
  status: 'Refused',
  phase: 'Paper',
  qualification: {
    phase: 'Paper',
    releaseId: 88,
    refusals: ['Shadow gate: 3 shadow decisions; 50 needed.'],
    shadow: {
      releaseId: 88,
      fromUtc: null,
      toUtc: '2026-12-15T00:00:00Z',
      decisions: 3,
      scored: 3,
      coverage: 1,
      late: 0,
      lateFraction: 0,
      inferenceP50Ms: 1,
      inferenceP95Ms: 2,
      psi: 0.01,
      psiReference: 'calibration window',
      resolved: 0,
      meanPredicted: 0.5,
      observedRate: null,
      calibrationDrift: null,
      brier: null,
      champion: {
        kind: 'none',
        revisionId: null,
        releaseId: null,
        matched: 0,
        candidateOnly: 3,
        championOnly: 0,
        disagreement: null,
        meanAbsoluteDelta: null,
        matchedResolved: 0,
        candidateBrier: null,
        championBrier: null,
        beatsChampion: null,
      },
      platform: null,
      verdict: 'Fail',
      problems: ['3 shadow decisions; 50 needed'],
    },
    strategies: [],
  },
  expectedReplicas: [],
};

describe('BindingsPageComponent (W6 model bindings)', () => {
  let fixture: ComponentFixture<BindingsPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let rt: ReturnType<typeof realtimeStub>;

  function setup(...permissions: string[]): void {
    rt = realtimeStub();
    TestBed.configureTestingModule({
      imports: [BindingsPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(
          ...(permissions.length ? permissions : ['studio.read', 'studio.bind', 'studio.release']),
        ),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        // The qualify dialog's automatic evidence read is a real timer: off here (its own spec covers it).
        { provide: QUALIFY_AUTO_PREVIEW_MS, useValue: null },
        rt.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BindingsPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const req = (path: string, method = 'GET'): TestRequest =>
    http.expectOne((r) => r.method === method && r.url.split('?')[0] === `${BASE}${path}`);
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function type(target: HTMLElement | null, value: string): void {
    const input = target as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  function choose(target: HTMLElement | null, value: string): void {
    const select = target as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }
  function detailRequests(b: ResearchBinding = BINDING): void {
    req(`/bindings/${b.id}`).flush(ok(b));
    req(`/bindings/${b.id}/inspector`).flush(ok(INSPECTOR));
    req(`/bindings/${b.id}/decisions`).flush(ok([]));
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));

  afterEach(() => http.verify());

  it('lists the organisation’s bindings with their scope and usage', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    req('/bindings').flush(ok([BINDING]));
    await render();
    const table = q('rs-bindings-table')!;
    expect(table.textContent).toContain('binding:eurusd-trend');
    expect(table.textContent).toContain('Required');
    expect(q('rs-binding-new')).not.toBeNull();
  });

  it('a binding push tickles a quiet list re-read (Staged column); a failed re-read keeps the list', async () => {
    setup();
    req('/bindings').flush(ok([BINDING]));
    await render();
    rt.push('researchStudioBindingRevision', {
      bindingId: BINDING.id,
      revisionId: 10,
      state: 'Staged',
      summary: 'staged',
    });
    req('/bindings').flush(fail('busy', '-11'));
    await render();
    expect(q('rs-bindings-table')).not.toBeNull();
    expect(q('rs-panel-error')).toBeNull();
    // …and says so: the rows are from the last successful read.
    expect(q('rs-bindings-stale')!.textContent).toContain('Could not refresh');
    rt.push('researchStudioBindingRevision', { nothing: true });
    http.expectNone((r) => r.url.endsWith('/bindings'));
  });

  it('says empty only for an empty list, and shows a refusal as an error', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-panel-empty')).not.toBeNull();
    fixture.componentInstance.load();
    req('/bindings').flush(fail('The bindings could not be listed.', '-11'));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('The bindings could not be listed.');
    expect(q('rs-panel-empty')).toBeNull();
  });

  it('shows forbidden for a 403 and hides creation without studio.bind', async () => {
    setup('studio.read');
    req('/bindings').flush(
      { status: false, message: 'denied', responseCode: '-403', data: null },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(q('rs-binding-new')).toBeNull();
  });

  it('creates a binding with the contract the form states, then opens it', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    q('rs-binding-new')!.click();
    await render();
    type(q('rs-binding-alias'), 'eurusd-trend');
    type(q('rs-binding-trial'), '501');
    choose(q('rs-binding-scope'), 'org');
    (q('rs-binding-usage-Required') as HTMLInputElement).click();
    await render();
    q('rs-binding-create')!.click();
    await render();
    const post = req('/bindings', 'POST');
    expect(post.request.body).toMatchObject({
      alias: 'eurusd-trend',
      trialId: 501,
      usage: 'Required',
      strategyId: null,
    });
    post.flush(ok(61, 'Binding created'));
    req('/bindings').flush(ok([BINDING]));
    await render();
    detailRequests();
    await render();
    expect(q('rs-binding-detail')).not.toBeNull();
    expect(el.textContent).toContain('It has no model until a release qualifies into it.');
  });

  it('never defaults to the organisation scope: no strategy in context means an explicit choice', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    q('rs-binding-new')!.click();
    await render();
    expect((q('rs-binding-scope') as HTMLSelectElement).value).toBe('');
    type(q('rs-binding-alias'), 'eurusd-trend');
    type(q('rs-binding-trial'), '501');
    await render();
    q('rs-binding-create')!.click();
    await render();
    http.expectNone((r) => r.method === 'POST');
    expect(q('rs-binding-form')!.textContent).toContain('Choose a scope');
  });

  it('starts at one strategy when a strategy is in context (the list filter)', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    type(q('rs-bindings-strategy'), '42');
    await render();
    // The strategy filter re-reads the list once typing pauses (450 ms debounce).
    await new Promise((r) => setTimeout(r, 500));
    const filtered = req('/bindings');
    expect(filtered.request.urlWithParams).toContain('strategyId=42');
    filtered.flush(ok([]));
    await render();
    q('rs-binding-new')!.click();
    await render();
    expect((q('rs-binding-scope') as HTMLSelectElement).value).toBe('strategy');
    type(q('rs-binding-alias'), 'eurusd-trend');
    type(q('rs-binding-trial'), '501');
    await render();
    q('rs-binding-create')!.click();
    await render();
    const post = req('/bindings', 'POST');
    expect(post.request.body).toMatchObject({ strategyId: 42, trialId: 501 });
    post.flush(fail('stop here', '-11'));
    await render();
  });

  it('with a strategy filter marks the organisation binding its own overrides, and links the study it serves', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    type(q('rs-bindings-strategy'), '42');
    await render();
    await new Promise((r) => setTimeout(r, 500));
    const own = {
      ...BINDING,
      id: 70,
      strategyId: 42,
      scope: 'strategy:42',
      isOrganisationScope: false,
      readByStrategy: true,
      studyId: 7,
    };
    const org = {
      ...BINDING,
      id: 71,
      isOrganisationScope: true,
      readByStrategy: false,
      studyId: null,
    };
    req('/bindings').flush(ok([own, org]));
    await render();
    expect(q('rs-bindings-strategy-note')!.textContent).toContain(
      "Strategy #42's own bindings and the organisation's",
    );
    expect(q('rs-binding-overridden-71')!.textContent).toContain('overridden');
    expect(q('rs-binding-overridden-70')).toBeNull();
    expect(q('rs-binding-study-70')!.getAttribute('href')).toBe('/research-studio/7');
    expect(q('rs-binding-study-71')).toBeNull();
  });

  it('shows the engine’s words when creation is refused, and keeps the form', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    q('rs-binding-new')!.click();
    await render();
    type(q('rs-binding-alias'), 'eurusd-trend');
    type(q('rs-binding-trial'), '501');
    choose(q('rs-binding-scope'), 'org');
    await render();
    q('rs-binding-create')!.click();
    await render();
    req('/bindings', 'POST').flush(fail('A binding with this alias already exists.', '-11'));
    await render();
    expect(q('rs-binding-create-error')!.textContent).toContain('already exists');
    expect(q('rs-binding-form')).not.toBeNull();
  });

  it('a refused qualification shows the record with its failed gates, not a generic error', async () => {
    setup();
    req('/bindings').flush(ok([BINDING]));
    await render();
    (q('rs-binding-open-61') as HTMLButtonElement).click();
    await render();
    detailRequests();
    await render();
    q('rs-qualify-open')!.click();
    await render();
    // The dialog reads what may be qualified (engine GET bindings/{id}/candidates, gap closure 2026-12-23).
    http
      .expectOne((r) => r.url.includes('/bindings/61/candidates'))
      .flush(
        ok({
          bindingId: 61,
          alias: BINDING.alias,
          symbol: BINDING.symbol,
          timeframe: BINDING.timeframe,
          targetKey: BINDING.targetKey,
          taskType: 'Classification',
          candidates: [
            {
              releaseId: 88,
              studyId: 5,
              studyName: 'Compression',
              revisionId: 12,
              revisionNumber: 3,
              runId: 40,
              trialId: 77,
              learnerId: 'logistic',
              candidateKey: 'candidate/linear',
              symbol: BINDING.symbol,
              timeframe: BINDING.timeframe,
              status: 'Shadow',
              bundleHash: 'abc123',
              parityPassed: true,
              qualifiesFor: ['Paper'],
              servingPhases: [],
              refusal: null,
              createdAtUtc: '2026-12-20T10:00:00Z',
            },
          ],
        }),
      );
    await render();
    type(q('rs-qualify-release'), '88');
    type(q('rs-reason'), 'Shadow week complete');
    await render();
    q('rs-reason-confirm')!.click();
    await render();
    const post = req('/bindings/61/qualify', 'POST');
    expect(post.request.body).toMatchObject({
      releaseId: 88,
      phase: 'Paper',
      expectedVersion: 3,
      reason: 'Shadow week complete',
    });
    post.flush(fail('Shadow gate: 3 shadow decisions; 50 needed.', '-11', REFUSED_RECORD));
    await render();
    // The detail re-reads quietly (it keeps the panel and its result).
    req('/bindings/61').flush(ok(BINDING));
    req('/bindings').flush(ok([BINDING]));
    await render();
    expect(q('rs-qualify-result-refused')).not.toBeNull();
    expect(q('rs-qualification-gates')!.textContent).toMatch(/Shadow/i);
    expect(q('rs-qualify-result-refused')!.textContent).toContain('3 shadow decisions; 50 needed');
  });

  it('leads with the list figures under one as-of, links a strategy scope, and narrows the table to search', async () => {
    setup();
    req('/bindings').flush(
      ok([
        BINDING,
        {
          ...BINDING,
          id: 62,
          alias: 'gbpusd-mr',
          symbol: 'GBPUSD',
          strategyId: 42,
          scope: 'strategy:42',
        },
      ]),
    );
    await render();
    expect(q('rs-bl-kpi-total')!.textContent).toContain('2');
    expect(el.textContent).toContain('as of');
    expect(el.textContent).toContain('UTC');
    const link = q('rs-binding-strategy-62') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/strategies/42');
    type(q('rs-bindings-search'), 'gbpusd');
    await render();
    expect(q('rs-bindings-table')!.textContent).toContain('binding:gbpusd-mr');
    expect(q('rs-bindings-table')!.textContent).not.toContain('binding:eurusd-trend');
  });

  it('without studio.bind the New button is disabled and names the permission (not silently gone)', async () => {
    setup('studio.read');
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-binding-new')).toBeNull();
    expect((q('rs-binding-new-locked') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('studio.bind');
  });

  it('the alias preflight opens on demand', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-alias-source')).toBeNull();
    q('rs-alias-open')!.click();
    await render();
    expect(q('rs-alias-source')).not.toBeNull();
  });
});
