import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiRecordPageComponent } from './mi-record.component';
import { MI_URL, miRecord, miStatusOff } from '../../testing/market-fixtures';
import { dialogButton, setupMi } from '../../testing/market-testbed';

describe('MiRecordPageComponent (SX-2 one record)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiRecordPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('the original beside its three later views; disagreement marked; dimensions with source; related links', async () => {
    s = await setupMi(MiRecordPageComponent, { status: miStatusOff(), params: { id: '9' } });
    s.http.expectOne(`${MI_URL}/regime-records/9`).flush(ok(miRecord()));
    await s.render();
    expect(s.q('mi-record-title')!.textContent).toContain('Trending at');
    expect(s.q('mi-view-recorded')!.textContent).toContain('never changes');
    expect(s.q('mi-view-501')!.textContent).toContain('Hindsight');
    expect(s.q('mi-view-agrees-501')!.textContent).toContain('disagrees');
    expect(s.q('mi-view-agrees-502')!.textContent).toContain('agrees');
    expect(s.q('mi-view-503')!.textContent).toContain('Operator');
    expect(s.q('mi-dim-liquidity')!.textContent).toContain('rebuilt as-of');
    expect(s.q('mi-dim-crossMarket')!.textContent).toContain('unknown: fewer than three symbols');
    // Gap G3: the exact judgement and the other consumers of this classification, by its key.
    expect(s.q('mi-record-judgement-link')!.getAttribute('href')).toContain(
      'classificationKey=EURUSD%7CH1%7C7781',
    );
    expect(s.q('mi-record-classification-link')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/records?classificationKey=',
    );
    // smx.read only: the write is refused by name
    expect(s.q('mi-record-add-denied')!.textContent).toContain('smx.manage');
    expect(s.q('mi-record-add-start')).toBeNull();
  });

  it('-14 is hidden; with an as-of it adds "or recorded after the as-of you chose"', async () => {
    s = await setupMi(MiRecordPageComponent, {
      status: miStatusOff(),
      params: { id: '9' },
      query: { asOf: '2026-12-01T00:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-records/9?`));
    expect(req.request.url).toContain('asOf=');
    req.flush(refused('Regime record not found', '-14'));
    await s.render();
    expect(s.q('mi-rec-hidden')!.textContent).toContain('recorded after the as-of you chose');
    expect(s.q('mi-rec-hidden-now')).not.toBeNull();
  });

  it('smx.manage adds an Operator view (allowed while off): ONE POST, then a re-read', async () => {
    s = await setupMi(MiRecordPageComponent, {
      status: miStatusOff(),
      params: { id: '9' },
      permissions: ['smx.read', 'smx.manage'],
    });
    s.http.expectOne(`${MI_URL}/regime-records/9`).flush(ok(miRecord()));
    await s.render();
    const start = s.q('mi-record-add-start') as HTMLButtonElement;
    expect(start.disabled).toBe(true); // nothing typed yet, and no error shown before typing
    expect(s.el.textContent).not.toContain('Write a note');
    typeInto(s.q('mi-record-add-note'), 'Chop after the headline.');
    await s.render();
    expect(start.disabled).toBe(false);
    start.click();
    await s.render();
    dialogButton(s.el, 'Add the view')!.click();
    await s.render();
    const post = s.http.expectOne(`${MI_URL}/regime-records/9/interpretations`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      regime: null,
      note: 'Chop after the headline.',
      idempotencyKey: expect.stringMatching(/^mi-view:/),
    });
    post.flush(ok(777));
    await s.render();
    s.http.expectOne(`${MI_URL}/regime-records/9`).flush(ok(miRecord()));
    await s.render();
    expect(s.q('mi-record-added')!.textContent).toContain('#777');
  });
});
