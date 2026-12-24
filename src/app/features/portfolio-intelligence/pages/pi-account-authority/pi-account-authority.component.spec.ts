import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountAuthorityPageComponent } from './pi-account-authority.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import {
  piAccountAuthority,
  piAccountAuthorityEvaluation,
} from '../../testing/pi-observe-fixtures';
import { piAccountContext } from '../../services/pi-account-context';
import { PiAccountContext } from '../../services/pi-account-context';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiAccountAuthorityPageComponent (PI-6 per-account P3)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAccountAuthorityPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('60 trading days and 20 episodes progress, scorecard comparisons, ceilings, demotion reasons, evaluations', async () => {
    s = setupPi(PiAccountAuthorityPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne(`${PI_URL}/accounts/7/authority`).flush(ok(piAccountAuthority()));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/authority/evaluations`))
      .flush(ok(paged([piAccountAuthorityEvaluation()])));
    await s.render();
    expect(s.q('pi-p3-days')!.textContent).toContain('42 of 60');
    expect(s.q('pi-p3-days')!.textContent).toContain('not yet');
    expect(s.q('pi-p3-episodes')!.textContent).toContain('21 of 20');
    expect(s.q('pi-p3-c-p3.beatsIncumbent')!.textContent).toContain('140.00');
    // the engine's numbers beside the text: a single bar, and a compound criterion's every part
    // Money bars name the engine's currency (contract §6), the as-of is the engine's clock (not the console's).
    expect(s.q('pi-p3-bar-p3.beatsIncumbent-incrementalNet')!.textContent).toContain('140 > 0 USD');
    expect(s.el.textContent).toContain('as of 22 Dec 2026, 10:25 UTC');
    expect(s.q('pi-p3-bar-p3.drawdown-drawdownDepthChange')!.textContent).toContain(
      '-0.2 ≤ 0 percentage points',
    );
    expect(s.q('pi-p3-bar-p3.drawdown-drawdownDurationChange')!.textContent).toContain('met');
    // demotion: `met` = triggered
    expect(s.q('pi-p3-demote-demote.outOfBounds')!.textContent).toContain('Triggered');
    expect(s.q('pi-p3-demote-demote.capacity')).toBeNull();
    expect(s.q('pi-p3-switch')!.textContent).toContain('Govern off');
    expect(s.q('pi-p3-demotion')!.textContent).toContain('outside its registered bounds');
    expect(s.q('pi-p3-eval-15')!.textContent).toContain('demoted');
    expect(s.q('pi-p3-eval-15')!.textContent).toContain('outside its registered bounds');
    // P3 not earned and demoted: in words, no live banner.
    expect(s.q('pi-p3-live')!.textContent).toContain('P3 not earned');
    expect(s.q('pi-live-state')).toBeNull();
    expect(s.q('pi-p3-demoted')!.textContent).toContain('Demoted');
  });

  it('P3 earned: a labelled live-account banner, not a pill in the heading', async () => {
    s = setupPi(PiAccountAuthorityPageComponent, { permissions: ['portfolio.read'] });
    const a = piAccountAuthority();
    s.http
      .expectOne(`${PI_URL}/accounts/7/authority`)
      .flush(ok({ ...a, current: { ...a.current, p3Eligible: true, demoted: false } }));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/authority/evaluations`))
      .flush(ok(paged([])));
    await s.render();
    expect(s.q('pi-live-state')!.textContent).toContain('Live account: changes may be applied');
    expect(s.el.querySelector('#pi-p3-h .pill')).toBeNull();
    expect(s.q('pi-p3-demoted')).toBeNull();
  });

  it('without numeric bars the progress says so — the bar text is never parsed', async () => {
    s = setupPi(PiAccountAuthorityPageComponent, { permissions: ['portfolio.read'] });
    const a = piAccountAuthority();
    const textOnly = a.current.criteria.map(({ key, statement, measured, bar, met }) => ({
      key,
      statement,
      measured,
      bar,
      met,
    }));
    s.http
      .expectOne(`${PI_URL}/accounts/7/authority`)
      .flush(ok({ ...a, current: { ...a.current, criteria: textOnly } }));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/authority/evaluations`))
      .flush(ok(paged([])));
    await s.render();
    expect(s.q('pi-p3-days')!.textContent).toContain('no numeric bar');
    expect(s.q('pi-p3-episodes')!.textContent).toContain('no numeric bar');
  });

  it('Σ realised effect carries the account currency; links to the objective ceiling and the organisation authority', async () => {
    s = setupPi(PiAccountAuthorityPageComponent, {
      permissions: ['portfolio.read'],
      providers: [{ provide: PiAccountContext, useValue: piAccountContext(7, 'Real9', 'USD') }],
    });
    s.http.expectOne(`${PI_URL}/accounts/7/authority`).flush(ok(piAccountAuthority()));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/authority/evaluations`))
      .flush(ok(paged([piAccountAuthorityEvaluation()])));
    await s.render();
    expect(s.q('pi-p3-effect')!.textContent).toContain('+140.00');
    expect(s.el.textContent).toContain('USD');
    expect(s.q('pi-p3-eval-15')!.textContent).toContain('+140.00 USD');
    expect(s.el.querySelector('a[href="/portfolio-intelligence/authority"]')).not.toBeNull();
    expect(s.q('pi-p3-latest')!.textContent).toContain('was P3');
  });

  it('an older engine (no currency, no computedAtUtc): the account context labels money; the as-of is the read time', async () => {
    s = setupPi(PiAccountAuthorityPageComponent, {
      permissions: ['portfolio.read'],
      providers: [{ provide: PiAccountContext, useValue: piAccountContext(7, 'Real9', 'EUR') }],
    });
    const a = piAccountAuthority({ currency: undefined, computedAtUtc: undefined });
    a.current.criteria = a.current.criteria.map((c) => ({
      ...c,
      currency: undefined,
      parts: c.parts?.map((p) => ({ ...p, currency: undefined })) ?? c.parts,
    }));
    s.http.expectOne(`${PI_URL}/accounts/7/authority`).flush(ok(a));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/authority/evaluations`))
      .flush(ok(paged([piAccountAuthorityEvaluation()])));
    await s.render();
    expect(s.q('pi-p3-bar-p3.beatsIncumbent-incrementalNet')!.textContent).toContain('140 > 0 EUR');
    expect(s.el.textContent).toContain('read time');
  });
});
