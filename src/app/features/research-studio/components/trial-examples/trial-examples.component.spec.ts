import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyTrial } from '../../research-studio.types';
import type { TrialExamples } from '../../types/examples.types';
import { type ExampleRowLink, TrialExamplesComponent } from './trial-examples.component';

const EX_URL = 'http://test/api/v1/lascodia-trading-engine/research-studio/trials/501/examples';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const fail = (message: string, responseCode = '-11') => ({
  data: null,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const TRIAL = { id: 501, key: 'candidate/trees' } as unknown as ResearchStudyTrial;

function examples(o: Partial<TrialExamples> = {}): TrialExamples {
  return {
    trialId: 501,
    runId: 41,
    studyId: 7,
    revisionId: 902,
    trialKey: 'tk1',
    featureSet: 'candidate',
    learnerId: 'trees',
    learnerType: 'Gbm',
    runKind: 'Development',
    fold: 0,
    folds: [0, 1, 2],
    partition: 'fit',
    excluded: false,
    window: {
      fitStartUtc: '2017-01-01T00:00:00Z',
      calibrationStartUtc: '2019-07-01T00:00:00Z',
      testStartUtc: '2020-01-01T00:00:00Z',
      testEndUtc: '2020-07-01T00:00:00Z',
    },
    columns: [
      {
        index: 0,
        name: 'momentum',
        id: 'f.momentum',
        type: 'float',
        unit: 'price',
        min: null,
        max: null,
        origin: 'pine',
        dependsOn: [],
        datasets: ['EURUSD H1'],
        withheld: false,
        withheldReason: null,
      },
      {
        index: 1,
        name: 'depth',
        id: 'f.depth',
        type: 'float',
        unit: 'none',
        min: null,
        max: null,
        origin: 'sideInput',
        dependsOn: [],
        datasets: ['CME 6E'],
        withheld: true,
        withheldReason: 'licensed input: CME depth (rule #4)',
      },
    ],
    withheldColumns: [{ name: 'depth', reason: 'licensed input: CME depth (rule #4)' }],
    target: {
      taskType: 'binary',
      fitTarget: 'label',
      targetType: 'longBarrierFirst',
      horizonBars: 24,
      labelsShuffled: false,
      classMap: { '1': 'profit first' },
    },
    sampleWeighting: 'unweighted (Studio fits weigh every row equally)',
    lookback: null,
    preprocessing: null,
    partitionRows: 120,
    exclusions: {
      stored: {
        fitPurged: 24,
        calibrationPurged: 0,
        calibrationEmbargoed: 0,
        testEmbargoed: 24,
        unlabelled: 3,
      },
      recomputed: {
        fitPurged: 24,
        calibrationPurged: 0,
        calibrationEmbargoed: 0,
        testEmbargoed: 24,
        unlabelled: 3,
      },
      cohortSplitRows: 0,
    },
    verification: {
      method: 'digests+fitKey+storedPredictions',
      partitionRowsDigest: 'abcdef0123456789',
      foldRowDigestsMatched: true,
      foldsChecked: 3,
      dataSnapshotsMatched: true,
      runtimeMatched: true,
      fitKey: 'fold-zero-fit-key',
      fitKeyNote: null,
      testRowsChecked: 12,
      storedPredictionsMatched: true,
      rebuiltAtUtc: '2026-12-16T10:00:00Z',
      fromCache: false,
    },
    pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 120 },
    rows: [
      {
        rowId: 30,
        decisionTimeUtc: '2020-03-03T07:00:00Z',
        symbol: 'EURUSD',
        values: [0.0021, null],
        label: 1,
        targetValue: null,
        fitTarget: 1,
        netR: 2,
        outcome: 'Profit',
        resolveTimeUtc: '2020-03-03T10:00:00Z',
        sampleWeight: null,
        exclusionReason: null,
      },
      {
        rowId: 31,
        decisionTimeUtc: '2020-03-03T08:00:00Z',
        symbol: 'EURUSD',
        values: [null, null],
        label: 0,
        targetValue: null,
        fitTarget: 0,
        netR: -1,
        outcome: 'Stop',
        resolveTimeUtc: null,
        sampleWeight: null,
        exclusionReason: null,
      },
    ],
    ...o,
  };
}

describe('TrialExamplesComponent (W11d training examples)', () => {
  let fixture: ComponentFixture<TrialExamplesComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function setup(trial = TRIAL): void {
    TestBed.configureTestingModule({
      imports: [TrialExamplesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions('studio.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TrialExamplesComponent);
    fixture.componentRef.setInput('trial', trial);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  async function answer(body: unknown, match: (url: string) => boolean = () => true): Promise<URL> {
    const req = http.expectOne((r) => r.url.startsWith(EX_URL) && match(r.urlWithParams));
    req.flush(body);
    await settle();
    fixture.detectChanges();
    return new URL(req.request.urlWithParams);
  }

  afterEach(() => http.verify());

  it('loads the first fold’s fit rows, with a patient loading state, headers from columns and the verification badge', async () => {
    setup();
    expect(q('rs-ex-loading')).not.toBeNull();
    const url = await answer(ok(examples()));
    expect(url.searchParams.get('partition')).toBe('fit');
    expect(url.searchParams.get('excluded')).toBe('false');
    expect(url.searchParams.get('currentPage')).toBe('1');
    expect(url.searchParams.get('itemCountPerPage')).toBe('50');
    expect(url.searchParams.has('fold')).toBe(false);
    expect(q('rs-ex-loading')).toBeNull();
    expect(q('rs-ex-col-0')!.textContent).toContain('momentum (price)');
    expect(q('rs-ex-verification')!.textContent).toContain(
      'Verified (digests+fitKey+storedPredictions)',
    );
    expect(q('rs-ex-verification')!.textContent).toContain('3 fold(s) rebuilt');
    expect(q('rs-ex-summary')!.textContent).toContain('longBarrierFirst');
    expect(q('rs-ex-summary')!.textContent).toContain('unweighted');
    expect(q('rs-ex-page')!.textContent).toContain('Rows 1–2 of 120');
    expect(q('rs-ex-rows')!.textContent).toContain('na');
  });

  it('a withheld column is named with its rule and never shows a blank value', async () => {
    setup();
    await answer(ok(examples()));
    expect(q('rs-ex-col-1')!.textContent).toContain('withheld');
    expect(q('rs-ex-withheld')!.textContent).toContain('licensed input: CME depth (rule #4)');
    const cells = Array.from(el.querySelectorAll('td.withheld-cell'));
    expect(cells.length).toBe(2);
    expect(cells.every((c) => c.textContent!.trim() === 'withheld')).toBe(true);
  });

  it('fold, partition, excluded and paging each request the right page; excluded rows show their reason', async () => {
    setup();
    await answer(ok(examples()));
    const fold = q('rs-ex-fold') as unknown as HTMLSelectElement;
    fold.value = '2';
    fold.dispatchEvent(new Event('change'));
    let url = await answer(ok(examples({ fold: 2 })));
    expect(url.searchParams.get('fold')).toBe('2');
    const part = q('rs-ex-partition') as unknown as HTMLSelectElement;
    part.value = 'calibration';
    part.dispatchEvent(new Event('change'));
    url = await answer(ok(examples({ fold: 2, partition: 'calibration' })));
    expect(url.searchParams.get('partition')).toBe('calibration');
    q('rs-ex-next')!.click();
    url = await answer(
      ok(
        examples({
          fold: 2,
          partition: 'calibration',
          pager: { currentPage: 2, itemCountPerPage: 50, totalItemCount: 120 },
        }),
      ),
    );
    expect(url.searchParams.get('currentPage')).toBe('2');
    expect(q('rs-ex-page')!.textContent).toContain('page 2 of 3');
    const excl = q('rs-ex-excluded') as unknown as HTMLInputElement;
    excl.checked = true;
    excl.dispatchEvent(new Event('change'));
    url = await answer(
      ok(
        examples({
          fold: 2,
          partition: 'calibration',
          excluded: true,
          rows: [{ ...examples().rows[0], rowId: 77, exclusionReason: 'calibrationEmbargoed' }],
        }),
      ),
    );
    expect(url.searchParams.get('excluded')).toBe('true');
    expect(url.searchParams.get('currentPage')).toBe('1');
    expect(q('rs-ex-reason-77')!.textContent).toContain('embargoed');
  });

  it('a test row opens its prediction; a fit row its bar', async () => {
    setup();
    await answer(ok(examples()));
    const links: ExampleRowLink[] = [];
    fixture.componentInstance.openRow.subscribe((e) => links.push(e));
    q('rs-ex-row-30')!.click();
    expect(links[0]).toEqual({
      rowId: 30,
      decisionTimeUtc: '2020-03-03T07:00:00Z',
      prediction: false,
    });
    const part = q('rs-ex-partition') as unknown as HTMLSelectElement;
    part.value = 'test';
    part.dispatchEvent(new Event('change'));
    await answer(ok(examples({ partition: 'test' })));
    q('rs-ex-row-31')!.click();
    expect(links[1]).toEqual({
      rowId: 31,
      decisionTimeUtc: '2020-03-03T08:00:00Z',
      prediction: true,
    });
  });

  it('an empty partition says so (not an error)', async () => {
    setup();
    await answer(
      ok(
        examples({ rows: [], pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 0 } }),
      ),
    );
    expect(q('rs-ex-empty')!.textContent).toContain('has no fit rows');
    expect(q('rs-ex-rows')).toBeNull();
  });

  const refusals: [string, unknown, number, string][] = [
    [
      'unverified',
      fail('examples.unverified: fold 1’s rebuilt rows do not match the row digests'),
      200,
      'rebuilt rows do not match',
    ],
    [
      'holdoutSealed',
      fail('holdout.sealed: these rows reach the unspent holdout [2024-01-01, 2025-01-01)'),
      200,
      'unspent holdout',
    ],
    [
      'quarantined',
      fail('run.quarantined: run 41 is quarantined for review (#9, BadData: feed outage).'),
      200,
      'feed outage',
    ],
    [
      'dataCorrected',
      fail('data.corrected: the EURUSD data changed since run 41'),
      200,
      'changed since run 41',
    ],
    [
      'dataRights',
      fail('EURUSD H1 data is opted out of research for this organisation (dataset rule #3).'),
      200,
      'dataset rule #3',
    ],
    [
      'rights',
      fail(
        'Your access does not include study source (training examples are the feature program’s outputs).',
        '-403',
      ),
      403,
      'study source',
    ],
    ['notFound', fail('Trial not found', '-14'), 200, 'Trial not found'],
    [
      'disabled',
      fail('Research Studio previews is disabled by a platform operator.', '-503'),
      503,
      'platform operator',
    ],
    [
      'ensemble',
      fail('Trial candidate/x is an ensemble: it blends its members’ out-of-sample scores'),
      200,
      'blends',
    ],
  ];
  for (const [kind, body, status, words] of refusals) {
    it(`refusal "${kind}" has its own state with the engine’s words`, async () => {
      setup();
      const req = http.expectOne((r) => r.url.startsWith(EX_URL));
      if (status === 200) req.flush(body);
      else req.flush(body, { status, statusText: 'refused' });
      await settle();
      fixture.detectChanges();
      const state = q(`rs-ex-refusal-${kind}`);
      expect(state).not.toBeNull();
      expect(state!.textContent).toContain(words);
      expect(q('rs-ex-rows')).toBeNull();
      expect(q('rs-ex-empty')).toBeNull();
    });
  }

  it('an ensemble trial asks for a member and reads nothing', () => {
    setup({ id: 509, key: 'candidate/ens:blend' } as unknown as ResearchStudyTrial);
    expect(q('rs-ex-ensemble')).not.toBeNull();
    http.expectNone((r) => r.url.includes('/examples'));
  });
});
