import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureEntryPageComponent } from './feature-entry.component';
import {
  FC_URL,
  fcDiagnosticEntry,
  fcEntry,
  fcPaged,
  fcRevision,
} from '../../testing/feature-fixtures';

const dialogButton = (text: string) =>
  [...document.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

const refusedWith = (data: number, message: string) => ({
  status: false,
  data,
  message,
  responseCode: '-11',
});

describe('FeatureEntryPageComponent (five facts, versions, equivalents, evaluations, operational history)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureEntryPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(id: string, permissions = ['smx.read']) {
    s = setupPi(FeatureEntryPageComponent, {
      permissions,
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
      ],
    });
    // smx.manage: the evaluation picker lists the frozen Studio revisions (GET features/revisions)
    if (permissions.includes('smx.manage'))
      s.http
        .expectOne((r) => r.url.startsWith(`${FC_URL}/revisions?`))
        .flush(
          ok(
            fcPaged([
              fcRevision(),
              fcRevision({ revisionId: 5, revisionNumber: 6, label: 'EURUSD H1 compression · r6' }),
            ]),
          ),
        );
  }

  it('shows every fact; equivalents are reported, never merged; trials and history', async () => {
    open('41');
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    expect(s!.q('fc-e-timing')!.textContent).toContain('Predictor');
    expect(s!.q('fc-e-meaning')!.textContent).toContain('Compressed ranges');
    expect(s!.q('fc-e-reasons')!.textContent).toContain('known 0 min before the decision');
    expect(s!.q('fc-e-lineage')!.textContent).toContain(
      'zscore fitted on authorised training rows',
    );
    expect(s!.q('fc-e-trials')!.textContent).toContain('18');
    expect(s!.q('fc-e-eq-symbolic:88')!.textContent).toContain('a renamed copy');
    expect(s!.q('fc-e-equivalents')!.textContent).toContain('not a merge');
    expect(s!.q('fc-e-versions')!.querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/40',
    );
    expect(s!.q('fc-e-ev-81')!.textContent).toContain('ForecastOnly');
    expect(s!.q('fc-e-op-501')!.textContent).toContain('releaseParityChecks');
    // smx.read only: no evaluation form
    expect(s!.q('fc-e-eval-form')).toBeNull();
  });

  it('a hidden (private-study) or missing feature is not found', async () => {
    open('99');
    s!.http.expectOne(`${FC_URL}/entries/99`).flush(refused('Feature not found', '-14'));
    await s!.render();
    expect(s!.q('rs-panel-notFound')).not.toBeNull();
  });

  it('an invalid id never calls the engine', async () => {
    open('abc');
    await s!.render();
    expect(s!.q('rs-panel-notFound')).not.toBeNull();
  });

  it('smx.manage queues an evaluation (validated, confirmed) with the exact body', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    expect(s!.el.textContent).toContain('Pick the Studio revision to evaluate on.');
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    expect(s!.q('fc-e-eval-rev-detail')!.textContent).toContain('feature sets: core, volatility');
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    const post = s!.http.expectOne((r) => r.method === 'POST' && r.url === `${FC_URL}/evaluations`);
    expect(post.request.body).toEqual({
      candidateEntryId: 41,
      researchStudyRevisionId: 3,
      baseline: null,
      symbol: null,
      windows: null,
      // one key per intent (the engine is idempotent by it): a double click charges the 2 trials once
      idempotencyKey: expect.stringMatching(/^fc-eval:/),
    });
    post.flush(ok(83, 'Evaluation Queued'));
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    expect(s!.q('fc-e-eval-notice')!.textContent).toContain('Evaluation Queued (evaluation #83)');
  });

  it('a diagnostic feature: the engine refuses it, so no evaluation is offered and nothing is sent', async () => {
    open('44', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/44`).flush(ok(fcDiagnosticEntry()));
    await s!.render();
    expect(s!.q('fc-e-diagnostic-note')!.textContent).toContain('No evaluation can be queued');
    expect(s!.q('fc-e-diagnostic-note')!.textContent).toContain(
      'refuses to evaluate it as a predictor',
    );
    expect(s!.q('fc-e-predictor')!.textContent).toContain('not applicable');
    expect(s!.q('fc-e-eval-form')).toBeNull();
    expect(s!.q('fc-e-eval-start')).toBeNull();
    s!.http.expectNone((r) => r.method === 'POST');
  });

  it('a diagnosticCandidate refusal (reclassified since the read) is shown in the engine’s words', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    s!.http
      .expectOne((r) => r.method === 'POST')
      .flush(
        refusedWith(
          84,
          'features.diagnosticCandidate: the candidate depends on observations after the decision; evaluate its predictor variant',
        ),
      );
    await s!.render();
    // the refusal is stored as a Refused evaluation: the entry re-reads
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    const n = s!.q('fc-e-eval-notice')!;
    expect(n.className).toContain('notice--bad');
    expect(n.textContent).toContain('Refused (features.diagnosticCandidate)');
    expect(n.textContent).toContain('evaluate its predictor variant');
    expect(n.querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/evaluations/84',
    );
  });

  it('the idempotency key: reused on a retry of the same pick, new after an edit and after a success', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    const queue = async () => {
      s!.q('fc-e-eval-start')!.click();
      await s!.render();
      dialogButton('Queue evaluation').click();
      await s!.render();
      return s!.http.expectOne((r) => r.method === 'POST');
    };
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    const a = await queue();
    const k1 = (a.request.body as { idempotencyKey: string }).idempotencyKey;
    a.flush({}, { status: 503, statusText: 'Service Unavailable' });
    await s!.render();
    // retry of the same intent: the same key (the engine answers the evaluation it stored, never charges twice)
    const b = await queue();
    expect((b.request.body as { idempotencyKey: string }).idempotencyKey).toBe(k1);
    b.flush(refused('The feature catalogue is off for this organisation.', '-11'));
    await s!.render();
    // an edited pick is a new intent
    typeInto(s!.q('fc-e-eval-windows'), '6');
    await s!.render();
    const c = await queue();
    const k2 = (c.request.body as { idempotencyKey: string }).idempotencyKey;
    expect(k2).not.toBe(k1);
    c.flush(ok(85, 'Evaluation Queued'));
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    // after a success the same pick again is a deliberate new evaluation: a new key
    typeInto(s!.q('fc-e-eval-rev'), '3');
    typeInto(s!.q('fc-e-eval-windows'), '6');
    await s!.render();
    const d = await queue();
    expect((d.request.body as { idempotencyKey: string }).idempotencyKey).not.toBe(k2);
    d.flush(ok(86, 'Evaluation Queued'));
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
  });

  it('-11 and a 400 with field errors are shown, not swallowed', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    s!.http
      .expectOne((r) => r.method === 'POST')
      .flush(refused('The feature catalogue is off for this organisation.', '-11'));
    await s!.render();
    expect(s!.q('fc-e-eval-notice')!.textContent).toContain('off for this organisation');
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    s!.http
      .expectOne((r) => r.method === 'POST')
      .flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { windows: ['The value is not valid.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await s!.render();
    expect(s!.q('fc-e-eval-notice')!.textContent).toContain('windows: The value is not valid.');
  });
});
