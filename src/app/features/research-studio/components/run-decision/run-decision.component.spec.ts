import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { TrialDecision } from '../../types/examples.types';
import { RunDecisionComponent } from './run-decision.component';

const URL = 'http://test/api/v1/lascodia-trading-engine/research-studio/trials/501/decisions/';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const fail = (message: string, responseCode = '-11') => ({
  data: null,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

function decision(index: number): TrialDecision {
  return {
    trialId: 501,
    trialKey: 'candidate/linear',
    runId: 44,
    runKind: 'FinalEvaluation',
    studyId: 7,
    revisionId: 902,
    revisionNumber: 2,
    symbol: 'EURUSD',
    timeframe: 'H1',
    decisionIndex: index,
    decisionTimeUtc: '2024-03-04T10:00:00Z',
    barOpenUtc: '2024-03-04T09:00:00Z',
    bars: [],
    decisionBarPosition: 0,
    barsNote: 'Bars are withheld past the sealed window.',
    barsWithheldReason: null,
    features: [
      {
        name: 'compression',
        value: 0.704139,
        withheld: false,
        withheldReason: null,
        sets: ['candidate'],
      },
      {
        name: 'depth',
        value: null,
        withheld: true,
        withheldReason: 'licensed input (rule #4)',
        sets: ['candidate'],
      },
    ],
    trace: null,
    traceMatchesRunLabel: null,
    traceNote: null,
    folds: [{ fold: 0, role: 'test', exclusionReason: null }],
    prediction: null,
    predictionReason: 'No stored prediction: the decision was in no test partition.',
    verification: {
      method: 'digests',
      foldRowDigestsMatched: true,
      dataSnapshotsMatched: true,
      runtimeMatched: true,
      runtimeChanged: false,
      runRuntime: null,
      currentRuntime: null,
      predictionRescored: false,
      fromCache: false,
      rebuiltAtUtc: '2026-12-16T10:00:00Z',
    },
  };
}

describe('RunDecisionComponent (review fix, finding 3)', () => {
  let fixture: ComponentFixture<RunDecisionComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  afterEach(() => http?.verify());

  function setup(decisionIndex: number): void {
    TestBed.configureTestingModule({
      imports: [RunDecisionComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions('studio.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RunDecisionComponent);
    fixture.componentRef.setInput('decisionRef', {
      trialId: 501,
      decisionIndex,
      decisionTimeUtc: null,
    });
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  async function answer(index: number, body: object | null): Promise<string> {
    const req = http.expectOne((r) => r.url.startsWith(URL + index));
    req.flush(body);
    await settle();
    fixture.detectChanges();
    return req.request.urlWithParams;
  }

  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`);

  it('reads the run decision, with withheld columns named and no prediction explained', async () => {
    setup(30);
    expect(q('rs-rd-loading')).not.toBeNull();
    const url = await answer(30, ok(decision(30)));
    expect(url).toContain('barsBefore=60');
    expect(q('rs-rd-title')!.textContent).toContain('final evaluation #44 · revision 2');
    expect(q('rs-rd-features')!.textContent).toContain('0.704139');
    expect(q('rs-rd-features')!.textContent).toContain('withheld — licensed input (rule #4)');
    expect(q('rs-rd-prediction')!.textContent).toContain('No prediction');
    expect(el.textContent).toContain('in no test partition');
    expect(el.textContent).toContain('Bars are withheld past the sealed window.');
  });

  it('shows a refusal in place, and a new decision clears it (never a stale error)', async () => {
    setup(31);
    await answer(
      31,
      fail('holdout.sealed: these rows reach the unspent holdout [2024-01-01, 2025-01-01).'),
    );
    expect(q('rs-rd-refusal-holdoutSealed')!.textContent).toContain('unspent holdout');
    fixture.componentRef.setInput('decisionRef', {
      trialId: 501,
      decisionIndex: 30,
      decisionTimeUtc: null,
    });
    fixture.detectChanges();
    expect(q('rs-rd-refusal-holdoutSealed')).toBeNull();
    await answer(30, ok(decision(30)));
    expect(q('rs-rd-refusal-holdoutSealed')).toBeNull();
    expect(q('rs-rd-title')).not.toBeNull();
  });

  it('re-review B1: a decision served on a newer runtime says proven identical and shows both runtimes', async () => {
    setup(30);
    const d = decision(30);
    await answer(
      30,
      ok({
        ...d,
        verification: {
          ...d.verification,
          runtimeMatched: false,
          runtimeChanged: true,
          runRuntime: 'rt:1.0.0+1a82020c/710d9be1bd04',
          currentRuntime: 'rt:1.0.0+5ee8844a/3eddec9be670',
        },
      }),
    );
    const v = q('rs-rd-verification')!;
    expect(v.textContent).toContain('Served on a newer engine runtime — proven identical');
    expect(v.classList.contains('ok')).toBe(true);
    expect(q('rs-rd-runtime-change')!.textContent).toContain('rt:1.0.0+1a82020c/710d9be1bd04');
    expect(q('rs-rd-runtime-change')!.textContent).toContain('rt:1.0.0+5ee8844a/3eddec9be670');
  });

  it('re-review B1: an unverified refusal names the failed proof', async () => {
    setup(31);
    await answer(
      31,
      fail(
        'examples.unverified: storedPredictions: fold 1’s stored model does not re-score the row.',
      ),
    );
    expect(q('rs-rd-failed-proof')!.textContent).toContain('Stored predictions');
    expect(q('rs-rd-refusal-unverified')!.textContent).toContain('does not re-score the row');
  });

  it('classifies an invisible trial as not found (no retry offered)', async () => {
    setup(30);
    await answer(30, fail('Trial not found', '-14'));
    const r = q('rs-rd-refusal-notFound')!;
    expect(r).not.toBeNull();
    expect(r.querySelector('button')).toBeNull();
  });
});
