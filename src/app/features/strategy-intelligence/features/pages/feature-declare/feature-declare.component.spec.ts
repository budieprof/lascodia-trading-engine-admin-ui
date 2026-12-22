import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureDeclarePageComponent } from './feature-declare.component';
import { FC_URL } from '../../testing/feature-fixtures';

const dialogButton = (text: string) =>
  [...document.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

describe('FeatureDeclarePageComponent (POST declare, smx.manage; timing decided by code)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureDeclarePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('without smx.manage the form is not offered', async () => {
    s = setupPi(FeatureDeclarePageComponent, { permissions: ['smx.read'] });
    await s.render();
    expect(s.q('fc-dec-forbidden')).not.toBeNull();
    expect(s.q('fc-dec-form')).toBeNull();
  });

  it('validates in place, previews the timing class, sends {declaration} and shows the class the engine decided', async () => {
    s = setupPi(FeatureDeclarePageComponent, { permissions: ['smx.read', 'smx.manage'] });
    await s.render();
    const review = s.q('fc-dec-review') as HTMLButtonElement;
    expect(review.disabled).toBe(true);
    // no error on first paint: only a count of what is left to complete
    expect(s.el.textContent).not.toContain('Name is required.');
    expect(s.el.textContent).toContain('2 things to complete');
    expect(s.q('fc-dec-preview')!.textContent).toContain('Predictor');
    typeInto(s.q('fc-dec-name'), 'Fill slippage');
    typeInto(s.q('fc-dec-meaning'), 'Slippage at the fill explains cost.');
    const anchor = s.q('fc-dec-anchor-0') as HTMLSelectElement;
    anchor.value = [...anchor.options].find((o) => o.textContent?.trim() === 'fill')!.value;
    anchor.dispatchEvent(new Event('change'));
    await s.render();
    expect(s.q('fc-dec-preview')!.textContent).toContain('Diagnostic');
    expect(s.q('fc-dec-preview')!.textContent).toContain('after the decision time');
    expect(review.disabled).toBe(false);
    review.click();
    await s.render();
    dialogButton('Declare').click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${FC_URL}/declare`);
    expect(post.request.body.declaration).toMatchObject({
      name: 'Fill slippage',
      meaning: 'Slippage at the fill explains cost.',
      searchTrials: 0,
      lineage: {
        version: 'lineage-v1',
        inputs: [{ source: 'candle', field: 'close', anchor: 'fill', offsetMinutes: 0 }],
      },
    });
    // new optional fields are omitted from the body
    expect('registrationId' in post.request.body.declaration).toBe(false);
    post.flush(ok(44, 'Declared declared:fill-slippage v1: Diagnostic (never a predictor)'));
    await s.render();
    // the form is replaced by the success card
    expect(s.q('fc-dec-form')).toBeNull();
    const n = s.q('fc-dec-notice')!;
    expect(n.textContent).toContain('Diagnostic (never a predictor)');
    expect(n.querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/44',
    );
  });

  it('a declared search without its window is refused in place; the engine’s -11 is shown', async () => {
    s = setupPi(FeatureDeclarePageComponent, { permissions: ['smx.read', 'smx.manage'] });
    await s.render();
    typeInto(s.q('fc-dec-name'), 'Searched');
    typeInto(s.q('fc-dec-meaning'), 'A mined formula.');
    typeInto(s.q('fc-dec-trials'), '400');
    await s.render();
    expect(s.el.textContent).toContain(
      'A declared search needs symbol, timeframe and search from < search to.',
    );
    typeInto(s.q('fc-dec-trials'), '0');
    await s.render();
    (s.q('fc-dec-review') as HTMLButtonElement).click();
    await s.render();
    dialogButton('Declare').click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'POST')
      .flush(refused("'symbolic:9' is not in the catalogue", '-11'));
    await s.render();
    expect(s.q('fc-dec-error')!.textContent).toContain('is not in the catalogue');
  });
});
