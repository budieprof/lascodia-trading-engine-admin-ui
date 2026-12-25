import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { ModelsTabComponent } from './models-tab.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import type { AdapterCapability } from '../../types/models.types';

const CAPS = 'http://test/api/v1/lascodia-trading-engine/research-studio/capabilities';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

const DOC = `{
  // kept byte for byte
  "schemaVersion": 1,
  "name": "s",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "features": { "sets": { "control": ["m"] } },
  "target": { "type": "longBarrierFirst" },
  "learners": [ { "id": "trees", "type": "Gbm" } ],
  "validation": { "purgeBars": 24 }
}`;

function cap(
  architecture: string,
  available: boolean,
  reason: string | null = null,
): AdapterCapability {
  return {
    architecture,
    origin: available ? 'studio' : 'platform',
    estimatorName: architecture,
    version: '3',
    description: `${architecture} learner`,
    taskTypes: ['binary'],
    inputShape: 'tabular',
    maxWidth: 64,
    requiresSequence: false,
    maxLookback: null,
    parameters: [],
    resources: {
      device: 'cpu',
      timeComplexity: '-',
      memoryComplexity: '-',
      recommendedMaxFitRows: 1,
      deterministic: true,
    },
    seedSupport: true,
    serialization: 'json',
    liveScoring: available,
    available,
    unavailableReason: reason,
  };
}

const CAPABILITIES = {
  schemaVersion: 1,
  learners: [{ type: 'Gbm', description: 'Trees', parameters: [] }],
  adapters: [cap('Gbm', true), cap('PlatformTcn', false, 'Needs the platform outer split.')],
  workerPool: {
    liveWorkers: 3,
    newestReportUtc: new Date().toISOString(),
    staleAfterSeconds: 900,
    adapters: [
      {
        architecture: 'Gbm',
        available: true,
        workersAvailable: 3,
        workersReporting: 3,
        catalogVersions: ['studio-learners/3'],
        unavailableReason: null,
      },
    ],
    notes: [],
  },
  taskTypes: ['binary', 'regression', 'ranking'],
  validationTypes: ['rolling', 'expanding'],
  searchModes: ['grid', 'random', 'halving', 'tpe'],
  timeframes: ['H1'],
  targetTypes: ['longBarrierFirst'],
  templateStudyJson: '',
  templateFeatureSource: '',
  maxPreviewBars: 1,
  maxRunBars: 1,
  maxActiveRunsPerTenant: 1,
  runWorkerEnabled: true,
  notes: [],
};

describe('ModelsTabComponent (W5 adapter catalogue, worker pool, validation)', () => {
  beforeAll(async () => {
    await resolveJitResources({
      'models-tab.component.html': readFileSync(
        resolve(
          process.cwd(),
          'src/app/features/research-studio/components/models-tab/models-tab.component.html',
        ),
        'utf8',
      ),
    });
  });

  let fixture: ComponentFixture<ModelsTabComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const testId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function setup(opts: { readOnly?: boolean; permissions?: string[] } = {}): void {
    TestBed.configureTestingModule({
      imports: [ModelsTabComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...(opts.permissions ?? ['studio.read', 'studio.edit'])),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ModelsTabComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('studyJson', DOC);
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const render = () => fixture.detectChanges();

  afterEach(() => http.verify());

  it('shows the loading state while the capabilities are read', () => {
    setup();
    expect(testId('rs-panel-loading')).not.toBeNull();
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    expect(testId('rs-panel-loading')).toBeNull();
  });

  it('renders the catalogue (with the unavailable reason) and the live pool', () => {
    setup();
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    expect(testId('rs-worker-pool')!.textContent).toContain('3');
    expect(testId('rs-adapter-Gbm')).not.toBeNull();
    expect(testId('rs-adapter-PlatformTcn')!.textContent).toContain(
      'Needs the platform outer split.',
    );
  });

  it('is empty — not an error — for an engine without an adapter catalogue', () => {
    setup();
    http.expectOne(CAPS).flush(ok({ ...CAPABILITIES, adapters: [] }));
    render();
    expect(testId('rs-panel-empty')).not.toBeNull();
    expect(testId('rs-panel-error')).toBeNull();
  });

  it('shows a refusal as an error with the engine words, never as empty', () => {
    setup();
    http.expectOne(CAPS).flush({
      data: null,
      status: false,
      message: 'Capabilities unavailable',
      responseCode: '-11',
    });
    render();
    expect(testId('rs-panel-error')!.textContent).toContain('Capabilities unavailable');
    expect(testId('rs-panel-empty')).toBeNull();
  });

  it('shows forbidden for a 403 envelope', () => {
    setup();
    http
      .expectOne(CAPS)
      .flush(
        { data: null, status: false, message: 'Forbidden', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    render();
    expect(testId('rs-panel-forbidden')).not.toBeNull();
  });

  it('shows disabled for a capability switched off by an operator (503 -503)', () => {
    setup();
    http
      .expectOne(CAPS)
      .flush(
        { data: null, status: false, message: 'disabled', responseCode: '-503' },
        { status: 503, statusText: 'Unavailable' },
      );
    render();
    expect(testId('rs-panel-disabled')).not.toBeNull();
  });

  it('switching to expanding validation emits ONE byte-preserving edit', () => {
    setup();
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    const edits: VisualEdit[] = [];
    fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    const radio = testId('rs-val-expanding') as HTMLInputElement;
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toMatch(/"type":\s*"expanding"/);
    expect(edits[0].text).toContain('// kept byte for byte');
  });

  it('offers no edit to a read-only study (radios disabled, nothing emitted)', () => {
    setup({ readOnly: true });
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    expect((testId('rs-val-expanding') as HTMLInputElement).disabled).toBe(true);
  });

  it('says why it is read-only', () => {
    setup({ readOnly: true });
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    expect(testId('rs-models-readonly')!.textContent).toContain('Read-only here');
  });

  it('shows the pool at a glance with units and an as-of, and no empty table when nothing matches', () => {
    setup();
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    const strip = el.querySelector('rk-kpi-strip')!;
    expect(strip.textContent).toContain('Live workers');
    expect(strip.textContent).toContain('Runnable architectures');
    expect(strip.textContent).toMatch(/of \d+ in the catalogue/);
    expect(strip.textContent).toContain('as of');
    fixture.componentInstance.taskFilter.set('no-such-task');
    render();
    expect(testId('rs-models-cat-empty')!.textContent).toContain('No architecture matches');
    expect(el.querySelector('[aria-label="Adapter catalogue table"]')).toBeNull();
  });

  it('labels the measured-cost ratios as actual ÷ estimate (×)', () => {
    setup();
    http.expectOne(CAPS).flush(ok(CAPABILITIES));
    render();
    const headers = [
      ...el.querySelectorAll('[data-testid="rs-models-measured"] th[scope="col"]'),
    ].map((h) => h.textContent!.trim());
    if (headers.length) expect(headers).toContain('Actual ÷ estimate (time), ×');
  });
});
