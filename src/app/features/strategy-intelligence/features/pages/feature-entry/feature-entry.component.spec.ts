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
  }

  /** Opens the queue form: the picker lists the frozen Studio revisions (GET features/revisions) only then. */
  async function openComposer(studyId: string | null = '7') {
    s!.q('fc-e-eval-open')!.click();
    await s!.render();
    const req = s!.http.expectOne((r) => r.url.startsWith(`${FC_URL}/revisions?`));
    if (studyId) expect(req.request.urlWithParams).toContain(`studyId=${studyId}`);
    req.flush(
      ok(
        fcPaged([
          fcRevision(),
          fcRevision({ revisionId: 5, revisionNumber: 6, label: 'EURUSD H1 compression · r6' }),
        ]),
      ),
    );
    await s!.render();
  }

  it('shows every fact; equivalents are reported, never merged; trials and history', async () => {
    open('41');
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    expect(s!.q('fc-e-timing')!.textContent).toContain('Predictor');
    expect(s!.q('fc-e-meaning')!.textContent).toContain('Compressed ranges');
    expect(s!.q('fc-e-facts')!.textContent).toContain('Falsified by: No effect after conditioning');
    expect(s!.q('fc-e-reasons')!.textContent).toContain('known 0 min before the decision');
    expect(s!.q('fc-e-reasons')!.textContent).toContain('at the decision (0 min)');
    const lineage = s!.q('fc-e-lineage')!.textContent!;
    expect(lineage).toContain('zscore fitted on authorised training rows');
    // lineage: the input timeframe, lookback with its unit and the lineage version are shown
    expect(lineage).toContain('H1');
    expect(lineage).toContain('Lookback (bars)');
    expect(lineage).toContain('lineage-v1');
    expect(s!.q('fc-e-trials')!.textContent).toContain('18');
    // equivalences[] rows with their population, the novelty item's name and the equivalence id
    const eq = s!.q('fc-e-eq-symbolic:88')!.textContent!;
    expect(eq).toContain('renamed copy');
    expect(eq).toContain('+0.970');
    expect(eq).toContain('4,200');
    expect(eq).toContain('gp_tree_88');
    expect(eq).toContain('#71');
    expect(s!.q('fc-e-equivalents')!.textContent).toContain('not a merge');
    expect(s!.q('fc-e-versions')!.querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/40',
    );
    // the verdict reads the same words as the list and the detail
    expect(s!.q('fc-e-ev-81')!.textContent).toContain('Forecast only');
    expect(s!.q('fc-e-ev-81')!.textContent).toContain('−0.004500 [−0.008000, −0.001000]');
    expect(s!.q('fc-e-ev-81')!.textContent).toContain('4 of 5');
    expect(s!.q('fc-e-evidence')!.textContent).toContain('Evidence source — study');
    // operational usage and parity as labelled facts, never raw JSON; with when it became known
    const op = s!.q('fc-e-op-501')!.textContent!;
    expect(op).toContain('Release parity checks');
    expect(op).toContain('#12 · status Active');
    expect(op).not.toContain('{');
    expect(op).toContain('known');
    expect(s!.q('fc-e-study-link')!.getAttribute('href')).toBe('/research-studio/7');
    // smx.read only: the action is shown disabled with the key, and no form
    expect((s!.q('fc-e-eval-open') as HTMLButtonElement).disabled).toBe(true);
    expect(s!.q('fc-e-eval-reason')!.textContent).toContain('smx.manage');
    expect(s!.q('fc-e-eval-form')).toBeNull();
  });

  it('links the counterpart and implementation by id, the Studio revision it was read from, and says "not scanned" from the engine', async () => {
    open('41');
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(
      ok(
        fcEntry({
          counterpartFeatureKey: 'declared:fill-slippage',
          counterpartEntryId: 44,
          implementationFeatureKey: 'studio:7:missing',
          implementationEntryId: null,
          novelty: {},
          summary: {
            ...fcEntry().summary,
            equivalents: 0,
            equivalentsState: 'notScanned',
            equivalentsKnown: null,
          },
          equivalences: [],
        }),
      ),
    );
    await s!.render();
    const counterpart = s!.q('fc-e-rail-counterpart')!;
    expect(counterpart.querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/44',
    );
    const impl = s!.q('fc-e-rail-implementation')!;
    expect(impl.querySelector('a')).toBeNull();
    expect(impl.textContent).toContain('not catalogued, or hidden from you');
    const rev = s!.q('fc-e-revision-link')!;
    expect(rev.getAttribute('href')).toBe('/research-studio/7?tab=history&revision=3');
    expect(rev.textContent).toContain('revision 4');
    expect(s!.q('fc-e-not-scanned')).not.toBeNull();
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

  it('smx.manage queues an evaluation (validated, confirmed, restated) with one idempotency key', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    await openComposer();
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    expect(s!.el.textContent).toContain('Pick the Studio revision to evaluate on.');
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    expect(s!.q('fc-e-eval-rev-detail')!.textContent).toContain('feature sets: core, volatility');
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    const dialog = document.querySelector('.dialog')!.textContent!;
    expect(dialog).toContain('EURUSD H1 compression · r4');
    expect(dialog).toContain('5 windows');
    expect(dialog).toContain('Charges 2 trials to the research ledger, never loads the holdout');
    dialogButton('Queue evaluation').click();
    await s!.render();
    const post = s!.http.expectOne((r) => r.method === 'POST' && r.url === `${FC_URL}/evaluations`);
    // The idempotency key is a BODY field (RequestFeatureEvaluationCommand.IdempotencyKey, ≤ 120).
    expect(post.request.body).toEqual({
      candidateEntryId: 41,
      researchStudyRevisionId: 3,
      baseline: null,
      symbol: null,
      windows: null,
      // one key per intent (the engine is idempotent by it): a double click charges the 2 trials once
      idempotencyKey: expect.stringMatching(/^console:feature-eval:e41:/),
    });
    expect(post.request.body.idempotencyKey.length).toBeLessThanOrEqual(120);
    post.flush(ok(83, 'Evaluation Queued'));
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    expect(s!.q('fc-e-eval-notice')!.textContent).toContain('Evaluation Queued (evaluation #83)');
    // a record exists: the form closed; the next opening gets a new key
    expect(s!.q('fc-e-eval-form')).toBeNull();
  });

  it('a diagnostic feature: the engine refuses it, so the queue action is not offered and nothing is sent', async () => {
    open('44', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/44`).flush(ok(fcDiagnosticEntry()));
    await s!.render();
    expect(s!.q('fc-e-diagnostic-note')!.textContent).toContain('No evaluation can be queued');
    expect(s!.q('fc-e-diagnostic-note')!.textContent).toContain(
      'refuses to evaluate it as a predictor',
    );
    expect(s!.q('fc-e-predictor')!.textContent).toContain('not applicable');
    expect((s!.q('fc-e-eval-open') as HTMLButtonElement).disabled).toBe(true);
    expect(s!.q('fc-e-eval-reason')!.textContent).toContain('never evaluated as a predictor');
    // no picker read, no form, nothing sent
    expect(s!.q('fc-e-eval-form')).toBeNull();
    expect(s!.q('fc-e-eval-start')).toBeNull();
    s!.http.expectNone((r) => r.url.startsWith(`${FC_URL}/revisions`));
    s!.http.expectNone((r) => r.method === 'POST');
  });

  it('a diagnosticCandidate refusal (reclassified since the read) is shown in the engine’s words and links the stored Refused evaluation', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    await openComposer();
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
    expect(n.className).toContain('notice--info');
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
    await openComposer();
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
    // after a success the form closed; the same pick again is a deliberate new evaluation: a new key
    expect(s!.q('fc-e-eval-form')).toBeNull();
    await openComposer();
    typeInto(s!.q('fc-e-eval-rev'), '3');
    typeInto(s!.q('fc-e-eval-windows'), '6');
    await s!.render();
    const d = await queue();
    expect((d.request.body as { idempotencyKey: string }).idempotencyKey).not.toBe(k2);
    d.flush(ok(86, 'Evaluation Queued'));
    await s!.render();
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
  });

  it('-11 and a 400 with field errors are shown, not swallowed; a retry of the same pick keeps its key', async () => {
    open('41', ['smx.read', 'smx.manage']);
    s!.http.expectOne(`${FC_URL}/entries/41`).flush(ok(fcEntry()));
    await s!.render();
    await openComposer();
    typeInto(s!.q('fc-e-eval-rev'), '3');
    await s!.render();
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    const first = s!.http.expectOne((r) => r.method === 'POST');
    const key = first.request.body.idempotencyKey as string;
    first.flush(refused('The feature catalogue is off for this organisation.', '-11'));
    await s!.render();
    expect(s!.q('fc-e-eval-notice')!.textContent).toContain('off for this organisation');
    s!.q('fc-e-eval-start')!.click();
    await s!.render();
    dialogButton('Queue evaluation').click();
    await s!.render();
    const second = s!.http.expectOne((r) => r.method === 'POST');
    expect(second.request.body.idempotencyKey).toBe(key);
    second.flush(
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
