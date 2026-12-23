import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { SdDossierPageComponent } from './sd-dossier.component';
import { SD_URL, sdDossier } from '../../testing/dossier-fixtures';

describe('SdDossierPageComponent (SX-4 per-strategy dossier)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<SdDossierPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('admission versions newest first, reviews with negative knowledge and RI-10 stop links, rehabilitations', async () => {
    s = setupPi(SdDossierPageComponent, {
      permissions: ['smx.read'],
      params: { strategyId: '42' },
    });
    s.http.expectOne(`${SD_URL}/dossier/42`).flush(ok(sdDossier()));
    await s.render();
    const versions = [...s.el.querySelectorAll('[data-testid^="sd-admission-"]')].map((a) =>
      a.getAttribute('data-testid'),
    );
    expect(versions).toEqual(['sd-admission-301', 'sd-admission-300']);
    expect(s.q('sd-adm-backfilled')).not.toBeNull();
    expect(s.q('sd-adm-hypothesis-300')!.textContent).toContain('Not stated');
    expect(s.q('sd-adm-envelope-301')!.textContent).toContain('registered prediction');
    // unknown is unknown, never 0: the backfilled envelope records no evidence-trade count
    expect(s.q('sd-adm-evidence-301')!.textContent).toContain('240 evidence trades');
    expect(s.q('sd-adm-evidence-300')!.textContent).toContain('evidence trades unknown');
    expect(s.q('sd-adm-evidence-300')!.textContent).not.toContain('0 evidence trades');
    expect(s.q('sd-adm-gaps-301')!.textContent).toContain('funding');
    expect(s.q('sd-ret-situation-501')!.textContent).toContain('Mechanism failed');
    expect(s.q('sd-ret-negative-501')!.textContent).toContain('does not precede expansion');
    expect(s.q('sd-ret-stop-7')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/stops/7',
    );
    expect(s.q('sd-ret-awaiting-502')).not.toBeNull();
    expect(s.q('sd-d-rehab-71')!.textContent).toContain('New paused draft');
    // smx.read only: no proposal action
    expect(s.q('sd-ret-propose-501')).toBeNull();
  });

  it('smx.manage is offered a proposal from a diagnosed review only; as-of is sent and shown', async () => {
    s = setupPi(SdDossierPageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      params: { strategyId: '42' },
      query: { asOf: '2026-12-20T12:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/dossier/42?`));
    expect(req.request.url).toContain('asOf=2026-12-20T12%3A00%3A00.000Z');
    req.flush(ok(sdDossier({ asOf: '2026-12-20T12:00:00Z' })));
    await s.render();
    expect(s.q('sd-d-asof-shown')!.textContent).toContain('only what was known then');
    expect(s.q('sd-ret-propose-501')!.getAttribute('href')).toContain(
      '/strategy-intelligence/dossier/rehabilitations/propose?retirementId=501',
    );
    expect(s.q('sd-ret-propose-502')).toBeNull();
  });

  it('the rail links into SX-2: regime history (symbol + timeframe), declines and comparisons of this strategy, as of the dossier', async () => {
    s = setupPi(SdDossierPageComponent, {
      permissions: ['smx.read'],
      params: { strategyId: '42' },
      query: { asOf: '2026-12-20T12:00:00.000Z' },
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${SD_URL}/dossier/42`))
      .flush(ok(sdDossier({ asOf: '2026-12-20T12:00:00.000Z' })));
    await s.render();
    const rec = s.q('sd-d-market-records')!.getAttribute('href')!;
    expect(rec).toContain('/strategy-intelligence/market/records?');
    expect(rec).toContain('strategyId=42');
    expect(rec).toContain('symbol=EURUSD');
    expect(rec).toContain('timeframe=H1');
    expect(rec).toContain('asOf=2026-12-20T12:00:00.000Z');
    expect(s.q('sd-d-market-declines')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/declines?strategyId=42',
    );
    expect(s.q('sd-d-market-comparisons')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/comparisons?strategyId=42',
    );
  });

  it('deep links the rehabilitation filters: of this strategy, the one that created it, those answering a review', async () => {
    s = setupPi(SdDossierPageComponent, {
      permissions: ['smx.read'],
      params: { strategyId: '42' },
    });
    s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/dossier/42`)).flush(ok(sdDossier()));
    await s.render();
    expect(s.q('sd-d-rehabs-of')!.getAttribute('href')).toContain(
      'rehabilitations?retiredStrategyId=42',
    );
    expect(s.q('sd-d-rehabs-created')!.getAttribute('href')).toContain(
      'rehabilitations?candidateStrategyId=42',
    );
    expect(s.q('sd-ret-rehabs-501')!.getAttribute('href')).toContain(
      'rehabilitations?retirementId=501',
    );
  });

  it('a hidden or missing strategy (-14) reads "hidden from you or does not exist"; a malformed id never calls', async () => {
    s = setupPi(SdDossierPageComponent, { permissions: ['smx.read'], params: { strategyId: '9' } });
    s.http.expectOne(`${SD_URL}/dossier/9`).flush(refused('Strategy not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('hidden from you or does not exist');
    teardown(s);
    s = setupPi(SdDossierPageComponent, { permissions: ['smx.read'], params: { strategyId: 'x' } });
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });

  it("UX gaps 2026-12-23: the engine's discovery link, names on the timeline and the unknown-count reason", async () => {
    s = setupPi(SdDossierPageComponent, {
      permissions: ['smx.read'],
      params: { strategyId: '42' },
    });
    s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/dossier/42`)).flush(ok(sdDossier()));
    await s.render();
    expect(s.q('sd-d-discovery-discovery-admission')!.getAttribute('href')).toBe(
      '/strategy-intelligence/discovery/admissions/905',
    );
    expect(s.q('sd-d-discovery-discovery-outcome')!.getAttribute('href')).toContain(
      'outcomes?investigationId=802',
    );
    expect(s.q('sd-d-discovery-none')).toBeNull();
    expect(s.el.textContent).not.toContain('the dossier carries no discovery id');
    // The rehabilitation entry is about the candidate: named as the engine names it.
    const cand = s.q('sd-d-tl-strategy-rehabilitation-71')!;
    expect(cand.textContent).toContain('EURUSD H1 compression · London (EURUSD)');
    expect(cand.getAttribute('href')).toContain('/strategy-intelligence/dossier/strategies/77');
    // The entries about the dossier's own strategy repeat no link.
    expect(s.q('sd-d-tl-strategy-admission-301')).toBeNull();
    // The engine's reason, not the console's text.
    expect(s.q('sd-adm-evidence-300')!.textContent).toContain('no evidence trial');
    expect(s.el.textContent).not.toContain('the envelope does not record how many trades');
  });

  it('UX gaps 2026-12-23: a strategy that did not come from the queues says so', async () => {
    s = setupPi(SdDossierPageComponent, {
      permissions: ['smx.read'],
      params: { strategyId: '42' },
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${SD_URL}/dossier/42`))
      .flush(ok(sdDossier({ discovery: null })));
    await s.render();
    expect(s.q('sd-d-discovery-none')!.textContent).toContain(
      'did not come from the discovery queues',
    );
  });
});
