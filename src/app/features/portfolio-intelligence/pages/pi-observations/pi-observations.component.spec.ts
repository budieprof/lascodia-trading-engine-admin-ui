import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiObservationsPageComponent } from './pi-observations.component';
import { PI_URL, ok } from '../../testing/pi-fixtures';
import { piCommissionOutcome, piObservation } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNTS = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';

describe('PiObservationsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiObservationsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  /** The account picker reads the account list once; refused here, so it falls back to the id box. */
  function refuseAccounts(t: PiSetup<PiObservationsPageComponent>) {
    for (const r of t.http.match(ACCOUNTS))
      r.flush({ status: false, data: null, message: 'no', responseCode: '-403' });
  }

  it("every number with the engine's unit (money in the scope currency, shares and changes as %), sentinel notes beside it; the as-of is the engine clock", async () => {
    s = setupPi(PiObservationsPageComponent);
    refuseAccounts(s);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(
        ok([
          piObservation({
            numbers: {
              netLoss: -120.5,
              share: 0.25,
              ddChange: -0.1,
              flagged: 1,
              controlDrawdownPct: -1,
              mystery: 3,
            },
            numberUnits: {
              netLoss: 'accountCurrency',
              share: 'share',
              ddChange: 'fractionChange',
              flagged: 'flag',
              controlDrawdownPct: 'percent',
              mystery: 'unspecified',
            },
            numberNotes: { controlDrawdownPct: '−1 = no control available' },
            currency: 'EUR',
          }),
        ]),
      );
    await s.render();
    expect(s.q('pi-obs-page')!.textContent).toContain('as of 22 Dec 2026, 09:30 UTC');
    s.fixture.componentInstance.select(s.fixture.componentInstance.rows()[0]);
    await s.render();
    const fp = 'fp-0a1b2c3d4e5f60718293';
    const n = (k: string) => s!.q(`pi-obs-n-${fp}-${k}`)!.textContent!;
    expect(n('netLoss')).toContain('EUR');
    expect(n('share')).toContain('25');
    expect(n('share')).toContain('%');
    expect(n('ddChange')).toContain('−10');
    expect(n('flagged')).toContain('yes');
    expect(n('controlDrawdownPct')).toContain('no control available');
    expect(s.q('pi-obs-units-' + fp)!.textContent).toContain('names no unit');
  });

  it('a dense table with KPIs; the drawer holds evidence and fingerprint; commissioning is confirmed and reports the engine outcome', async () => {
    s = setupPi(PiObservationsPageComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
    });
    refuseAccounts(s);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(ok([piObservation({ evidenceRefs: ['comparison:91', 'free text'] })]));
    await s.render();
    const fp = 'fp-0a1b2c3d4e5f60718293';
    expect(s.q('pi-obs-' + fp)!.textContent).toContain('6 of 9 proposed entries');
    expect(s.q('pi-obs-' + fp)!.textContent).toContain('Little capital reaches a member');
    expect(s.q('pi-obs-kpi-total')!.textContent).toContain('1');
    // The full record sits in the drawer.
    expect(s.q('pi-obs-fp-' + fp)).toBeNull();
    s.fixture.componentInstance.select(s.fixture.componentInstance.rows()[0]);
    await s.render();
    expect(s.q('pi-obs-fp-' + fp)!.textContent).toContain(fp);
    expect(s.q('pi-obs-rivals-' + fp)!.textContent).toContain('minimum lot rounding');
    const ev = s.q('pi-obs-evidence-' + fp)!;
    expect(ev.querySelector('a')!.getAttribute('href')).toContain(
      '/portfolio-intelligence/comparisons/91',
    );
    expect(ev.textContent).toContain('free text');
    (s.q('pi-obs-commission-' + fp) as HTMLButtonElement).click();
    await s.render();
    s.http.expectNone(`${PI_URL}/commissions`);
    s.fixture.componentInstance.commission();
    const post = s.http.expectOne(`${PI_URL}/commissions`);
    expect(post.request.body).toEqual({
      tradingAccountId: 7,
      portfolioBacktestRunId: null,
      observationFingerprint: fp,
    });
    post.flush(
      ok(
        piCommissionOutcome({
          action: 'RefuseLoop',
          status: 'RefusedLoop',
          reason: 'the last commission of this class failed and the evidence has not grown',
        }),
      ),
    );
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(ok([piObservation({ commissionId: 501, commissionStatus: 'RefusedLoop' })]));
    await s.render();
    expect(s.q('pi-obs-notice')!.textContent).toContain('Loop refused');
    expect(s.q('pi-obs-notice')!.textContent).toContain('evidence has not grown');
    expect(s.q('pi-obs-notice-link')!.textContent).toContain('#501');
  });

  it('a commission hidden from the reader is reported without a status or a link (U136)', async () => {
    s = setupPi(PiObservationsPageComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
    });
    refuseAccounts(s);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(ok([piObservation()]));
    await s.render();
    s.fixture.componentInstance.select(s.fixture.componentInstance.rows()[0]);
    s.fixture.componentInstance.commission();
    s.http.expectOne(`${PI_URL}/commissions`).flush(
      ok(
        piCommissionOutcome({
          commissionId: null,
          commissionLink: 'withheld',
          action: 'Replay',
          status: null,
          reason: 'the same observation was already commissioned: no new commission',
          created: false,
          investigationId: null,
          researchQuestionId: null,
        }),
      ),
    );
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(ok([piObservation({ commissionLink: 'withheld' })]));
    await s.render();
    const notice = s.q('pi-obs-notice')!.textContent!;
    expect(notice).toContain('already commissioned: no new commission.');
    expect(notice).not.toMatch(/status|null/);
    expect(s.q('pi-obs-notice-link')).toBeNull();
  });

  it('a reader has no commission action; an engine without PI-4 is not available yet', async () => {
    s = setupPi(PiObservationsPageComponent, { permissions: ['portfolio.read'] });
    refuseAccounts(s);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush('', { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-obs-unavailable')!.textContent).toContain('Not available yet');
  });

  it('filters come from the URL; a bad backtest id is refused visibly, never ignored', async () => {
    s = setupPi(PiObservationsPageComponent, {
      permissions: ['portfolio.read'],
      query: { accountId: '7', backtestId: '12' },
    });
    refuseAccounts(s);
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/observations`));
    expect(req.request.url).toContain('tradingAccountId=7');
    expect(req.request.url).toContain('portfolioBacktestRunId=12');
    req.flush(ok([]));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    const c = s.fixture.componentInstance;
    c.backtestText = 'abc';
    c.apply();
    await s.render();
    expect(s.q('pi-obs-bad-filter')!.textContent).toContain('not a portfolio backtest id');
    s.http.expectNone((r) => r.url.startsWith(`${PI_URL}/observations`));
  });

  it('engine 5381633de: a withheld commission link says "hidden from you"; none says "Not commissioned"', async () => {
    s = setupPi(PiObservationsPageComponent, { permissions: ['portfolio.read'] });
    refuseAccounts(s);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(
        ok([
          piObservation({ fingerprint: 'fp-a', commissionLink: 'withheld' }),
          piObservation({ fingerprint: 'fp-b', commissionLink: 'none' }),
        ]),
      );
    await s.render();
    expect(s.q('pi-obs-withheld-fp-a')!.textContent).toContain('hidden from you');
    expect(s.q('pi-obs-no-commission-fp-b')!.textContent).toContain('Not commissioned');
  });
});
