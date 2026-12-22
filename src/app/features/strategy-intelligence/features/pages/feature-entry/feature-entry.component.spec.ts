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
import { FC_URL, fcDiagnosticEntry, fcEntry } from '../../testing/feature-fixtures';

const dialogButton = (text: string) =>
  [...document.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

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
    expect(s!.el.textContent).toContain('The Studio revision id is a positive whole number.');
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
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
      idempotencyKey: null,
    });
    post.flush(ok(83, 'Evaluation Queued'));
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    expect(s!.q('fc-e-eval-notice')!.textContent).toContain('Evaluation Queued (evaluation #83)');
  });

  it('a diagnostic feature: warned in place, and the engine’s refusal is shown in its own words', async () => {
    open('44', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/44`).flush(ok(fcDiagnosticEntry()));
    await s!.render();
    expect(s!.q('fc-e-diagnostic-note')!.textContent).toContain(
      'refuses to evaluate it as a predictor',
    );
    expect(s!.q('fc-e-predictor')!.textContent).toContain('not applicable');
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    s!.http
      .expectOne((r) => r.method === 'POST')
      .flush(
        ok(
          84,
          'Evaluation Refused: the candidate is DIAGNOSTIC (it depends on observations after the decision time) and is never evaluated as a predictor (FR-X12); evaluate its predictor variant instead',
        ),
      );
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/44`).flush(ok(fcDiagnosticEntry()));
    await s!.render();
    const n = s!.q('fc-e-eval-notice')!;
    expect(n.className).toContain('notice--warn');
    expect(n.textContent).toContain('the candidate is DIAGNOSTIC');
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
