import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { MinedFeaturesComponent } from './mined-features.component';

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

/** Copy-as-draft rewrites the saved document as plain JSON: the console only offers it for strict JSON. */
const STRICT_JSON = JSON.stringify(
  { schemaVersion: 1, name: 's', dataset: { symbol: 'EURUSD', timeframe: 'H1' } },
  null,
  2,
);

const FEATURE = {
  id: 12,
  name: 'sma10-close',
  symbol: 'EURUSD',
  timeframe: 'H1',
  status: 'Promoted',
  expressionJson: '{}',
  expressionHash: 'h',
  expressionDigest: 'd',
  nodeCount: 5,
  depth: 3,
  lookback: 10,
  trainingIc: 0.05,
  validationIc: 0.03,
  liveIc: null,
  forwardReturnHorizonBars: 24,
  minedAt: '2026-11-01T00:00:00Z',
  promotedAt: null,
  retiredAt: null,
  translatable: true,
  translationNote: null,
  evaluatorVersion: 'symbolic/3',
};

const COPIED = {
  studyId: 7,
  draftVersion: 4,
  outputName: 'sma10_close',
  translation: 'pine',
  reason: null,
  verifiedBars: 2000,
  maxRelativeError: 1e-12,
  provenance: {
    source: 'symbolic',
    sourceId: 12,
    sourceName: 'sma10-close',
    sourceSymbol: 'EURUSD',
    sourceTimeframe: 'H1',
    originalHash: 'h',
    expressionDigest: 'd',
    expressionJson: '{}',
    evaluatorVersion: 'symbolic/3',
    translation: 'pine',
    statusAtCopy: 'Promoted',
    copiedAtUtc: '2026-12-15T00:00:00Z',
  },
  draftStudyJson: '{}',
  draftFeatureSource: '',
  textPreserving: false,
  insertions: [] as { step: number; offset: number; text: string }[],
};

describe('MinedFeaturesComponent (W4 copy as draft)', () => {
  let fixture: ComponentFixture<MinedFeaturesComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let replaced: string[];

  function setup(
    opts: { dirty?: boolean; readOnly?: boolean; studyJson?: string; permissions?: string[] } = {},
  ): void {
    TestBed.configureTestingModule({
      imports: [MinedFeaturesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...(opts.permissions ?? ['studio.read', 'studio.edit'])),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MinedFeaturesComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('studyJson', opts.studyJson ?? STRICT_JSON);
    fixture.componentRef.setInput('draftVersion', 3);
    fixture.componentRef.setInput('dirty', opts.dirty ?? false);
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    replaced = [];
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
  /** Kit §10: a copy writes on the server — open the confirmation, check nothing was sent, then confirm. */
  async function confirmCopy(testId: string, confirmLabel: string): Promise<void> {
    (q(testId) as HTMLButtonElement).click();
    await render();
    http.expectNone((r) => r.method === 'POST');
    const btn = [...el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === confirmLabel,
    );
    expect(btn, confirmLabel).toBeTruthy();
    btn!.click();
    await render();
  }
  async function list(
    answer: unknown = ok([FEATURE]),
    init?: { status: number; statusText: string },
  ): Promise<TestRequest> {
    q('rs-mf-load')!.click();
    await render();
    const r = req('/mined-features');
    r.flush(answer as object, init);
    await render();
    return r;
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => http.verify());

  it('lists mined features of the study’s market, filtered on the engine', async () => {
    setup();
    const r = await list();
    expect(r.request.urlWithParams).toContain('symbol=EURUSD');
    expect(r.request.urlWithParams).toContain('timeframe=H1');
    expect(q('rs-mined-features')!.textContent).toContain('#12 sma10-close');
    expect(el.textContent).toContain('Pine (verified on copy)');
  });

  it('distinguishes empty, error and forbidden', async () => {
    setup();
    await list(ok([]));
    expect(q('rs-panel-empty')).not.toBeNull();
    await list(fail('Symbolic features are unavailable.', '-11'));
    expect(q('rs-panel-error')!.textContent).toContain('unavailable');
    await list(
      { status: false, message: 'denied', responseCode: '-403', data: null },
      { status: 403, statusText: 'Forbidden' },
    );
    expect(q('rs-panel-forbidden')).not.toBeNull();
  });

  it('copies into this study with the draft version and asks the page to adopt the new draft', async () => {
    setup();
    await list();
    const copy = q('rs-mf-copy-12') as HTMLButtonElement;
    expect(copy.disabled).toBe(false);
    await confirmCopy('rs-mf-copy-12', 'Copy into the saved draft');
    const post = req('/mined-features/12/copy-as-draft', 'POST');
    expect(post.request.body).toEqual({ studyId: 7, draftVersion: 3, outputName: null });
    post.flush(ok(COPIED));
    await render();
    expect(replaced).toHaveLength(1);
    expect(q('rs-mf-result')!.textContent).toMatch(/2000|2,000/);
  });

  it('does not copy into the study while the draft has unsaved edits', async () => {
    setup({ dirty: true });
    await list();
    expect((q('rs-mf-copy-12') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('Copy into this study:');
    // Copying as a new study does not touch this draft.
    expect((q('rs-mf-copy-new-12') as HTMLButtonElement).disabled).toBe(false);
  });

  it('copies into a document with comments (text-preserving) and proves the round trip', async () => {
    const before = '{\n  // kept\n  "schemaVersion": 1,\n}';
    setup({ studyJson: before });
    await list();
    const copy = q('rs-mf-copy-12') as HTMLButtonElement;
    expect(copy.disabled).toBe(false);
    await confirmCopy('rs-mf-copy-12', 'Copy into the saved draft');
    const insertion = {
      step: 1,
      offset: before.indexOf('\n}'),
      text: '\n  "features": { "metadata": {} },',
    };
    const after =
      before.slice(0, insertion.offset) + insertion.text + before.slice(insertion.offset);
    req('/mined-features/12/copy-as-draft', 'POST').flush(
      ok({ ...COPIED, draftStudyJson: after, textPreserving: true, insertions: [insertion] }),
    );
    await render();
    expect(q('rs-mf-result')!.textContent).toContain('1 insertion(s)');
    expect(q('rs-mf-result')!.textContent).not.toContain('adopted');
    expect(replaced).toHaveLength(1);
  });

  it('says so when the engine text is not the local text plus its insertions', async () => {
    setup({ studyJson: '{ "a": 1 }' });
    await list();
    await confirmCopy('rs-mf-copy-12', 'Copy into the saved draft');
    req('/mined-features/12/copy-as-draft', 'POST').flush(
      ok({
        ...COPIED,
        draftStudyJson: '{ "b": 2 }',
        textPreserving: true,
        insertions: [{ step: 1, offset: 1, text: 'x' }],
      }),
    );
    await render();
    expect(q('rs-mf-result')!.textContent).toContain('engine’s saved text is adopted');
  });

  it('shows the engine’s refusal and replaces nothing', async () => {
    setup();
    await list();
    await confirmCopy('rs-mf-copy-12', 'Copy into the saved draft');
    req('/mined-features/12/copy-as-draft', 'POST').flush(
      fail('The draft changed since you opened it.', '-11', 5),
    );
    await render();
    expect(q('rs-mf-refusal')!.textContent).toContain('The draft changed');
    expect(replaced).toHaveLength(0);
  });

  it('review fix: says which context series the copy declared (step 3) and proves the round trip', async () => {
    const before = '{\n  "dataset": { "contextSeries": [] },\n}';
    setup({ studyJson: before });
    await list();
    await confirmCopy('rs-mf-copy-12', 'Copy into the saved draft');
    const s1 = { step: 1, offset: before.indexOf('\n}'), text: '\n  "features": {},' };
    const t1 = before.slice(0, s1.offset) + s1.text + before.slice(s1.offset);
    const s3 = {
      step: 3,
      offset: t1.indexOf('[]') + 1,
      text: '{ "id": "usdchf", "symbol": "USDCHF", "timeframe": "H1" }',
    };
    const after = t1.slice(0, s3.offset) + s3.text + t1.slice(s3.offset);
    req('/mined-features/12/copy-as-draft', 'POST').flush(
      ok({
        ...COPIED,
        translation: 'native',
        draftStudyJson: after,
        textPreserving: true,
        insertions: [s3, s1],
        contextSeriesAdded: [{ id: 'usdchf', symbol: 'USDCHF', timeframe: 'H1' }],
        contextSeriesAlreadyDeclared: [],
      }),
    );
    await render();
    const text = q('rs-mf-result')!.textContent!;
    expect(text).toContain('Added context series USDCHF H1');
    expect(text).toContain('so the feature can read it');
    expect(text).not.toContain('adopted');
    expect(replaced[0]).toContain('USDCHF H1');
  });

  it('review fix: copying the same feature twice shows the engine’s refusal — nothing changed', async () => {
    setup();
    await list();
    await confirmCopy('rs-mf-copy-12', 'Copy into the saved draft');
    req('/mined-features/12/copy-as-draft', 'POST').flush(
      fail('Mined feature #12 is already in this draft (output “sma10_close”).', '-11'),
    );
    await render();
    expect(q('rs-mf-refusal')!.textContent).toContain('already in this draft');
    expect(q('rs-mf-refusal')!.textContent).toContain('Nothing was changed.');
    expect(replaced).toHaveLength(0);
  });

  it('copies as a new study and opens it in the Feature studio', async () => {
    setup();
    const router = TestBed.inject(Router);
    const nav: unknown[] = [];
    router.navigate = ((commands: unknown[], extras: unknown) => {
      nav.push(commands, extras);
      return Promise.resolve(true);
    }) as Router['navigate'];
    await list();
    await confirmCopy('rs-mf-copy-new-12', 'Create the study');
    const post = req('/mined-features/12/copy-as-draft', 'POST');
    expect(post.request.body).toEqual({ name: 'Mined feature sma10-close', outputName: null });
    post.flush(ok({ ...COPIED, studyId: 99 }));
    await render();
    expect(nav[0]).toEqual(['/research-studio', 99]);
    expect(nav[1]).toEqual({ queryParams: { tab: 'featureStudio', section: 'diagnostics' } });
  });

  it('offers no copy without studio.edit', async () => {
    setup({ permissions: ['studio.read'] });
    await list();
    expect(q('rs-mf-copy-12')).toBeNull();
    expect(el.textContent).toContain('Copying needs studio.edit.');
  });

  it('lists on its first visit (active), not before', async () => {
    setup();
    http.expectNone((r) => r.url.includes('/mined-features'));
    fixture.componentRef.setInput('active', true);
    fixture.detectChanges();
    await render();
    req('/mined-features').flush(ok([FEATURE]));
    await render();
    expect(q('rs-mined-features')!.textContent).toContain('#12 sma10-close');
  });

  it('a read-only study offers no "Copy as a new study"', async () => {
    setup({ readOnly: true });
    await list();
    expect(q('rs-mf-copy-new-12')).toBeNull();
  });
});
