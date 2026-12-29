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

import { TargetEditorComponent, typedNumber } from './target-editor.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { buildStudyModel } from '../../model/study-model';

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
  // the target is edited here; this comment must survive an applied edit
  "schemaVersion": 1,
  "name": "s",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "features": { "sets": { "control": ["m"] } },
  "target": { "type": "longBarrierFirst", "horizonBars": 24 },
  "learners": [ { "id": "lin", "type": "Logistic" } ]
}`;

const CATALOG = {
  taskTypes: ['binary', 'regression', 'ranking'],
  families: [
    {
      type: 'longBarrierFirst',
      family: 'barrier',
      taskTypes: ['binary'],
      description: 'ATR barriers',
      parameters: ['atrPeriod', 'profitAtr', 'stopAtr', 'horizonBars'],
      defaultClassMap: { '0': 'noEvent', '1': 'profit first' },
    },
    {
      type: 'longForwardReturnValue',
      family: 'forwardReturn',
      taskTypes: ['regression'],
      description: 'Net forward return',
      parameters: ['horizonBars'],
      defaultClassMap: null,
    },
  ],
  binaryLearners: [],
  valueLearners: [],
  expressionIdentifiers: { close: 'decision close' },
  expressionFutureOperators: { fwd_close: 'close k bars later' },
  expressionFunctions: { abs: 1 },
  sideInputKinds: [],
  sideInputFields: {},
  financingModes: [],
  featureTypes: [],
  notes: ['Class 1 of a binary target is always the declared event.'],
};

const PREVIEW = {
  valid: true,
  diagnostics: [],
  symbol: 'EURUSD',
  taskType: 'binary',
  classMap: { '1': 'profit first' },
  labels: { outcomes: { Profit: 1 }, labelled: 1, eventRate: 1, meanNetR: 2 },
  rows: [
    {
      decisionIndex: 30,
      anchorUtc: '2020-03-03T07:00:00Z',
      earliestEntryUtc: '2020-03-03T08:00:00Z',
      entryPrice: 1.1012,
      profitBarrier: 1.1052,
      stopBarrier: 1.0992,
      eventLevel: null,
      expiryUtc: '2020-03-04T08:00:00Z',
      path: [],
      outcome: 'Profit',
      label: 1,
      className: 'profit first',
      value: null,
      netR: 2,
      reason: 'profit barrier touched first',
      finalObservationUtc: '2020-03-03T11:00:00Z',
      costs: { entrySpread: 0.0001, slippage: 0, commission: 0, financing: 0 },
    },
  ],
  separation: null,
  costs: null,
  truncated: false,
  note: 'Development data only.',
};

describe('TargetEditorComponent (W4 targets)', () => {
  let fixture: ComponentFixture<TargetEditorComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let edits: VisualEdit[];
  let replaced: string[];

  function setup(
    opts: { json?: string; dirty?: boolean; readOnly?: boolean; permissions?: string[] } = {},
  ): void {
    TestBed.configureTestingModule({
      imports: [TargetEditorComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...(opts.permissions ?? ['studio.read', 'studio.edit'])),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TargetEditorComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('studyJson', opts.json ?? STUDY_JSON);
    fixture.componentRef.setInput('featureSource', '//@version=6');
    fixture.componentRef.setInput('draftVersion', 3);
    fixture.componentRef.setInput('dirty', opts.dirty ?? false);
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    edits = [];
    replaced = [];
    fixture.componentInstance.edit.subscribe((e) => edits.push(e));
    fixture.componentInstance.draftReplaced.subscribe((t) => replaced.push(t));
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
  function confirmSave(): void {
    const btn = [...el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === 'Save the target',
    );
    expect(btn, 'the save confirmation').toBeTruthy();
    btn!.click();
    fixture.detectChanges();
  }
  async function stageHorizon(v: string): Promise<void> {
    const h = q('rs-te-horizon') as HTMLInputElement;
    h.value = v;
    h.dispatchEvent(new Event('input'));
    await render();
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));

  afterEach(() => http.verify());

  it('lets the keyboard reach each expression vocabulary table', async () => {
    setup({ json: STUDY_JSON.replace('longBarrierFirst', 'customExpression') });
    const family = {
      type: 'customExpression',
      family: 'expression',
      description: 'Expression',
      taskTypes: ['binary'],
      parameters: ['expression'],
      defaultClassMap: null,
    };
    req('/target-catalog').flush(ok({ ...CATALOG, families: [...CATALOG.families, family] }));
    await render();
    const tables = el.querySelectorAll('details .grid2 table');
    expectTableFocus(tables[0], 'Expression identifiers');
    expectTableFocus(tables[1], 'Future operators');
    expectTableFocus(tables[2], 'Function arity');
  });

  it('renders the catalogue-driven editor with the document’s target', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    expect(q('rs-target-editor')!.textContent).toContain('longBarrierFirst');
    expect((q('rs-te-horizon') as HTMLInputElement).value).toBe('24');
    expect((q('rs-te-save-only') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('Class 1 of a binary target is always the declared event.');
  });

  it('shows the catalogue failure classes distinctly (error, forbidden, disabled)', async () => {
    setup();
    req('/target-catalog').flush(fail('catalogue unavailable', '-11'));
    await render();
    expect(q('rs-panel-error')).not.toBeNull();
    fixture.componentInstance.loadCatalog();
    req('/target-catalog').flush(
      { status: false, message: 'denied', responseCode: '-403', data: null },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    fixture.componentInstance.loadCatalog();
    req('/target-catalog').flush(fail("'previews' is disabled by a platform operator", '-503'), {
      status: 503,
      statusText: 'Service Unavailable',
    });
    await render();
    expect(q('rs-panel-disabled')).not.toBeNull();
  });

  it('saves a staged target alone with the draft’s edit token, then asks the page to reload the draft', async () => {
    setup();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    await stageHorizon('48');
    const save = q('rs-te-save-only') as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    save.click();
    await render();
    // Kit §10: saving the server draft is confirmed first — the click alone sends nothing.
    http.expectNone((r) => r.method === 'PUT');
    expect(el.querySelector('[role="dialog"]')!.textContent).toContain('target.edited');
    confirmSave();
    const put = req('/studies/7/draft/target', 'PUT');
    expect(put.request.body).toEqual({
      draftVersion: 3,
      target: { type: 'longBarrierFirst', horizonBars: 48 },
    });
    put.flush(ok(4, 'Target saved'));
    await render();
    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toContain('draft v4');
  });

  it('enables "Save target only" on the keystroke, before any blur (review: the first click was lost)', async () => {
    setup();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    const h = q('rs-te-horizon') as HTMLInputElement;
    h.focus();
    h.value = '36';
    h.dispatchEvent(new Event('input')); // no change / blur event
    await render();
    expect(document.activeElement).toBe(h);
    expect((q('rs-te-save-only') as HTMLButtonElement).disabled).toBe(false);
    expect((q('rs-te-apply') as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps the last good number while the typed text is not a number yet', () => {
    const parse = (raw: string) => (raw.trim() === '' ? null : Number(raw));
    const fake = (value: string, badInput: boolean) =>
      ({ target: { value, validity: { badInput } } }) as unknown as Event;
    expect(typedNumber(fake('', true), parse)).toBeUndefined();
    expect(typedNumber(fake('48', false), parse)).toBe(48);
    expect(typedNumber(fake('', false), parse)).toBeNull();
  });

  it('a stale draft version is refused in the engine’s words and nothing is replaced', async () => {
    setup();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    await stageHorizon('48');
    (q('rs-te-save-only') as HTMLButtonElement).click();
    await render();
    confirmSave();
    req('/studies/7/draft/target', 'PUT').flush(
      fail('The draft changed since you opened it.', '-11', 5),
    );
    await render();
    expect(q('rs-te-message')!.textContent).toContain('The draft changed since you opened it.');
    expect(replaced).toHaveLength(0);
  });

  it('will not save the target alone while the draft has other unsaved edits', async () => {
    setup({ dirty: true });
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    await stageHorizon('48');
    expect((q('rs-te-save-only') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('the draft has other unsaved edits');
    // Applying to the draft is one byte-preserving edit instead.
    (q('rs-te-apply') as HTMLButtonElement).click();
    await render();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).toContain('"horizonBars": 48');
    expect(edits[0].text).toContain('this comment must survive an applied edit');
  });

  it('traces the staged target with the engine and lists its decisions', async () => {
    setup();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    await stageHorizon('48');
    (q('rs-te-preview') as HTMLButtonElement).click();
    const post = req('/studies/7/target-preview', 'POST');
    const body = post.request.body as { studyJson: string; take: number; draftVersion: number };
    expect(body.studyJson).toMatch(/"horizonBars":\s*48/);
    expect(body.take).toBe(20);
    expect(body.draftVersion).toBe(3);
    post.flush(
      ok({
        ...PREVIEW,
        draftVersion: 3,
        timing: {
          serverMilliseconds: 900,
          budgetMilliseconds: 250,
          overBudget: true,
          ifOverBudget: 'asynchronousPreview',
          traceId: 't1',
        },
        rows: [
          {
            ...PREVIEW.rows[0],
            atr: 0.0021,
            resolveIndex: 3,
            resolveBarOpenUtc: '2020-03-03T10:00:00Z',
            inputs: [],
          },
        ],
      }),
    );
    await render();
    expect(q('rs-te-rows')!.textContent).toContain('Profit');
    expect(q('rs-te-rows')!.textContent).toContain('0.002100');
    expect(q('rs-te-over-budget')!.textContent).toContain('900 ms against a 250 ms budget');
  });

  it('drops a late preview answer for an older draft', async () => {
    setup();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    (q('rs-te-preview') as HTMLButtonElement).click();
    req('/studies/7/target-preview', 'POST').flush(ok({ ...PREVIEW, draftVersion: 2 }));
    await render();
    expect(q('rs-te-rows')).toBeNull();
  });

  it('is read-only for a share recipient: no apply, save or edit', async () => {
    setup({ readOnly: true });
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    expect(q('rs-te-apply')).toBeNull();
    expect(q('rs-te-save-only')).toBeNull();
    expect((q('rs-te-horizon') as HTMLInputElement).readOnly).toBe(true);
    // Target previews are audited commands: not offered on a read-only study either.
    expect(q('rs-te-preview')).toBeNull();
    expect(q('rs-te-preview-refusal')!.textContent).toContain('read-only');
  });

  it('labels the preview columns with their units and links the stored inspection', async () => {
    setup();
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    const opened: number[] = [];
    fixture.componentInstance.openInspection.subscribe((id) => opened.push(id));
    (q('rs-te-preview') as HTMLButtonElement).click();
    req('/studies/7/target-preview', 'POST').flush(
      ok({ ...PREVIEW, draftVersion: 3, inspectionId: 12 }),
    );
    await render();
    expect(q('rs-te-rows')!.textContent).toContain('ATR (price)');
    expect(q('rs-te-rows')!.textContent).toContain('Entry (price)');
    (q('rs-te-open-inspection') as HTMLButtonElement).click();
    expect(opened).toEqual([12]);
  });
  // ── Build › Target (owner decision 2026-12-23): the visual form's features, ported ─────────

  async function withModel(text = STUDY_JSON, diagnostics: unknown[] = []): Promise<void> {
    fixture.componentRef.setInput('studyJson', text);
    fixture.componentRef.setInput('model', buildStudyModel(text));
    fixture.componentRef.setInput('diagnostics', diagnostics);
    req('/target-catalog').flush(ok(CATALOG));
    await render();
  }

  it('says per member whether it is written (explicit) or the engine default (inherited), and resets to default', async () => {
    setup();
    await withModel();
    expect(q('rs-te-meta-horizonBars')!.textContent).toContain('explicit');
    expect(q('rs-te-meta-atrPeriod')!.textContent).toContain('inherited: 14');
    q('rs-te-reset-horizonBars')!.click();
    await render();
    expect(q('rs-te-meta-horizonBars')!.textContent).toContain('inherited: 24');
    q('rs-te-apply')!.click();
    expect(edits).toHaveLength(1);
    expect(edits[0].text).not.toContain('horizonBars');
    // Only that member went: the comment and the rest of the document stay byte for byte.
    expect(edits[0].text).toContain(
      '// the target is edited here; this comment must survive an applied edit',
    );
    expect(edits[0].text).toContain('"type": "longBarrierFirst"');
  });

  it('refuses a value outside the schema’s range: the field says why and Apply / Save stay disabled', async () => {
    setup();
    await withModel();
    await stageHorizon('0');
    expect(q('rs-te-range-horizonBars')!.textContent).toContain(
      'Horizon (bars) must be at least 1',
    );
    expect((q('rs-te-horizon') as HTMLInputElement).getAttribute('aria-invalid')).toBe('true');
    expect((q('rs-te-apply') as HTMLButtonElement).disabled).toBe(true);
    await stageHorizon('2001');
    expect(q('rs-te-range-horizonBars')!.textContent).toContain('at most 2000');
    await stageHorizon('48');
    expect(q('rs-te-range-horizonBars')).toBeNull();
    expect((q('rs-te-apply') as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the engine’s diagnostics at their member, and the rest of the target’s once above', async () => {
    setup();
    await withModel(STUDY_JSON, [
      {
        severity: 'Error',
        code: 'target.horizon',
        message: 'Horizon exceeds the data.',
        path: '$.target.horizonBars',
      },
      { severity: 'Warning', code: 'target.x', message: 'Target note.', path: '$.target' },
    ]);
    expect(q('rs-te-diag-horizonBars')!.textContent).toContain('Horizon exceeds the data.');
    expect(q('rs-te-diags')!.textContent).toContain('Target note.');
    expect(q('rs-te-diags')!.textContent).not.toContain('Horizon exceeds');
  });

  it('a member written in a form the editor cannot show is source-only: locked, linked to the source, never overwritten', async () => {
    const text = STUDY_JSON.replace('"horizonBars": 24', '"horizonBars": "24"');
    setup();
    const lines: number[] = [];
    fixture.componentInstance.revealSource.subscribe((l) => lines.push(l));
    await withModel(text);
    expect((q('rs-te-horizon') as HTMLInputElement).readOnly).toBe(true);
    q('rs-te-source-horizonBars')!.click();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBeGreaterThan(1);
    // Another change is applied around it: the source-only member stays as written.
    const atr = el.querySelector<HTMLInputElement>('input[placeholder="14"]')!;
    atr.value = '20';
    atr.dispatchEvent(new Event('input'));
    await render();
    q('rs-te-apply')!.click();
    expect(edits[0].text).toContain('"horizonBars": "24"');
    expect(edits[0].text).toContain('"atrPeriod": 20');
    // "Save target only" would send the member-only target without it: refused with the reason.
    expect(el.textContent).toContain('written in a form this editor cannot show');
  });

  it('shows entry, both barriers on one bar and expiry as fixed (read-only) values', async () => {
    setup();
    await withModel();
    const fixed = q('rs-te-locked')!;
    expect((q('rs-te-locked-entry') as HTMLInputElement).value).toBe('nextOpen');
    expect((q('rs-te-locked-simultaneous') as HTMLInputElement).value).toBe('stopFirst');
    expect((q('rs-te-locked-timeout') as HTMLInputElement).value).toBe('negative');
    expect([...fixed.querySelectorAll('input')].every((i) => i.readOnly)).toBe(true);
    expect(fixed.textContent).toContain('Expiry');
  });

  // Both boxes fell back to their first option while the document said something else.
  it('shows the task and target the document has, also one the catalogue does not list', async () => {
    const json = (target: string) => STUDY_JSON.replace('"type": "longBarrierFirst"', target);
    setup({ json: json('"type": "longForwardReturnValue", "taskType": "regression"') });
    req('/target-catalog').flush(ok(CATALOG));
    await render();
    expect((q('rs-te-type') as HTMLSelectElement).value).toBe('longForwardReturnValue');
    expect((q('rs-te-task') as HTMLSelectElement).value).toBe('regression');

    fixture.componentRef.setInput('studyJson', json('"type": "retiredTarget"'));
    await render();
    expect((q('rs-te-type') as HTMLSelectElement).selectedOptions[0].textContent).toBe(
      'retiredTarget (not in the list)',
    );
  });
});
