import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { RkMiniChartComponent } from '@shared/components/research-kit';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountScorecardPageComponent } from './pi-account-scorecard.component';
import { PiScorecardViewComponent } from '../../components/pi-scorecard-view/pi-scorecard-view.component';
import { PiAccountContext, piAccountContext } from '../../services/pi-account-context';
import { PI_URL, ok, refused } from '../../testing/pi-fixtures';
import { piScorecard } from '../../testing/pi-observe-fixtures';
import { setupPiAsync, teardown, type PiSetup } from '../../testing/pi-testbed';

const SC7 = `${PI_URL}/accounts/7/scorecard`;

describe('PiAccountScorecardPageComponent (one account, kit v2)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAccountScorecardPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(currency: string | null = null) {
    s = await setupPiAsync(
      PiAccountScorecardPageComponent,
      {
        providers: [
          { provide: PiAccountContext, useValue: piAccountContext(7, 'Real9', currency) },
        ],
      },
      [PiScorecardViewComponent, RkMiniChartComponent],
    );
    return s;
  }

  it("reads the account's scorecard and links to the organisation's scorecard and this account's decisions", async () => {
    const v = await open();
    v.http.expectOne(SC7).flush(ok(piScorecard({ tradingAccountId: 7 })));
    await v.render();
    expect(v.q('pi-sc-objective')!.textContent).toContain('preserve drawdown buffer');
    const hrefs = [...v.q('pi-acsc-links')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).toContain('/portfolio-intelligence/scorecard');
    expect(hrefs.some((h) => h?.startsWith('/portfolio-intelligence/decisions?accountId=7'))).toBe(
      true,
    );
  });

  it("labels money with the engine's account currency; from an older engine, the account context's", async () => {
    let v = await open('EUR');
    v.http.expectOne(SC7).flush(ok(piScorecard({ tradingAccountId: 7, currency: 'GBP' })));
    await v.render();
    expect(v.q('pi-sc-kpis')!.textContent).toContain('GBP');
    // The engine clock, not the console's.
    expect(v.q('pi-sc-kpis')!.textContent).toContain('as of 22 Dec 2026, 10:15 UTC');
    teardown(s);
    v = await open('EUR');
    const r = piScorecard({ tradingAccountId: 7, currency: undefined });
    v.http.expectOne(SC7).flush(
      ok({
        ...r,
        overall: {
          ...r.overall,
          incrementalNetTotal: { value: 310, n: 5, units: 'account currency' },
        },
      }),
    );
    await v.render();
    expect(v.q('pi-sc-m-netTotal')!.textContent).toContain('EUR');
    expect(v.q('pi-sc-kpis')!.textContent).toContain('EUR');
  });

  it("another organisation's account reads hidden-or-missing with a way back", async () => {
    const v = await open();
    v.http.expectOne(SC7).flush(refused('Account not found', '-14'));
    await v.render();
    const nf = v.q('rs-panel-notFound')!;
    expect(nf.textContent).toContain('Hidden from you or does not exist');
    expect(nf.querySelector('a')!.getAttribute('href')).toBe('/portfolio-intelligence');
  });
});
