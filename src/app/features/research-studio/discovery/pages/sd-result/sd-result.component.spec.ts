import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SdCampaignContext } from '../../services/sd-campaign-context';
import {
  SD_URL,
  sdCampaign,
  sdConfirmation,
  sdDesignWire,
  sdHandedOffReport,
  sdInsufficientEvidenceReport,
  SD_INSUFFICIENT_REASON,
  sdHandoff,
  sdReport,
  sdSettingsOn,
  sdShortlist,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdResultTabComponent } from './sd-result.component';

describe('SdResultTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdResultTabComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('recommended action first, then counterargument, effect after costs, uncertainty and what would change it', async () => {
    s = setupSd(SdResultTabComponent, { campaignId: 7, stubCharts: true });
    TestBed.inject(SdCampaignContext).state.set({
      status: 'ready',
      data: sdCampaign(),
      message: null,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7/report`).flush(ok(sdReport()));
    s.http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
    await s.render();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    await s.render();
    const sections = [...s.el.querySelectorAll('[data-testid^="sd-result-"]')].map((e) =>
      e.getAttribute('data-testid'),
    );
    expect(sections.indexOf('sd-result-action')).toBe(0);
    expect(s.q('sd-result-recommended')!.textContent).toContain('In progress');
    expect(s.q('sd-result-counter')!.textContent).toContain('2024');
    // No confirmation yet: no effect after costs, and the development figures are labelled as such.
    expect(s.q('sd-result-effect-none')!.textContent).toContain('one-time confirmation');
    expect(s.q('sd-result-dev-pooled')!.textContent).toContain('118 trades');
    expect(s.q('sd-result-counts')!.textContent).toContain('60');
    expect(s.q('sd-result-counts')!.textContent).toContain('18');
    expect(s.q('sd-result-capture')!.textContent).toContain('Confirmation needs exposure capture');
    expect(s.q('sd-result-failed')!.textContent).toContain('cost-margin');
    expect(s.q('sd-sl-101')!.textContent).toContain('Finalist');
    // The stored constraints and the sd-challenge/1 checks are read.
    expect(s.q('sd-sl-101')!.textContent).toContain('minTrades >= 100');
    expect(s.q('sd-sl-101')!.textContent).toContain('cost-stress: pass');
    expect(s.q('sd-sl-101')!.textContent).toContain('tca: not measurable');
    expect(s.q('sd-result-shortlist')!.textContent).toContain('pareto, at most 8');
    expect(s.q('sd-result-inputs')!.textContent).toContain('setup.range.length');
    expect(s.q('sd-export-copy')).not.toBeNull();
    // Download needs sd.build; Copy does not.
    expect((s.q('sd-export-download') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('sd-export-cost')).toBeNull();
  });

  it.each([
    { name: 'ended', outcome: 'Interrupted', code: 'Resume', attempts: 60, replaced: true },
    { name: 'no attempt', outcome: 'Interrupted', code: 'Resume', attempts: 0, replaced: true },
    { name: 'new advice', outcome: 'Interrupted', code: 'Stop', attempts: 60, replaced: false },
    { name: 'only paused', outcome: 'None', code: 'Resume', attempts: 60, replaced: false },
  ])(
    'an ended campaign is never told to resume or fork ($name)',
    async ({ outcome, code, attempts, replaced }) => {
      s = setupSd(SdResultTabComponent, { campaignId: 7, stubCharts: true });
      TestBed.inject(SdCampaignContext).state.set({
        status: 'ready',
        data: sdCampaign({ status: 'Interrupted', outcome }),
        message: null,
      });
      s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
      s.http.expectOne(`${SD_URL}/campaigns/7/report`).flush(
        ok(
          sdReport({
            status: 'Interrupted',
            outcome,
            outcomeReason: 'made-up engine reason',
            recommendedAction: code,
            recommendation: 'Made-up advice: resume or fork the campaign.',
            attemptsTotal: attempts,
            finalistDesignId: null,
          }),
        ),
      );
      s.http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
      await s.render();
      const text = s.q('sd-result-action')!.textContent!;
      expect(text).toContain('made-up engine reason');
      expect(/resume|fork/i.test(text)).toBe(!replaced);
      expect(text.includes('Not fully searched')).toBe(replaced);
      expect(text.includes('no right to a second search')).toBe(replaced && attempts > 0);
    },
  );

  it('confirmation and handoff records are read and shown', async () => {
    s = setupSd(SdResultTabComponent, {
      campaignId: 7,
      permissions: ['sd.read', 'sd.build'],
      stubCharts: true,
    });
    TestBed.inject(SdCampaignContext).state.set({
      status: 'ready',
      data: sdCampaign(),
      message: null,
    });
    s.http
      .expectOne(`${SD_URL}/settings`)
      .flush(ok(sdSettingsOn({ exposureCaptureEnabled: true })));
    s.http.expectOne(`${SD_URL}/campaigns/7/report`).flush(ok(sdHandedOffReport()));
    s.http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
    await s.render();
    s.http.expectOne(`${SD_URL}/confirmations/9`).flush(ok(sdConfirmation()));
    s.http.expectOne(`${SD_URL}/handoffs/4`).flush(ok(sdHandoff()));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    await s.render();
    expect(s.q('sd-result-recommended')!.textContent).toContain('Hand off');
    expect(s.q('sd-result-effect')!.textContent).toContain('probability');
    expect(s.q('sd-result-action')!.textContent).toContain('strategy #1300');
    expect(s.q('sd-result-confirmation')!.textContent).toContain('Confirmed');
    expect(s.q('sd-result-handoff')!.textContent).toContain('strategy #1300');
    expect(s.q('sd-result-capture')).toBeNull();
    expect((s.q('sd-export-download') as HTMLButtonElement).disabled).toBe(false);
    expect(s.q('sd-export-cost')!.textContent).toContain('one more look at price history');
  });

  it('InsufficientEvidence (sd-evidence/1): a neutral Defer, the missing evidence listed from the engine record, never a pass', async () => {
    s = setupSd(SdResultTabComponent, { campaignId: 7, stubCharts: true });
    TestBed.inject(SdCampaignContext).state.set({
      status: 'ready',
      data: sdCampaign({ outcome: 'InsufficientEvidence', outcomeReason: SD_INSUFFICIENT_REASON }),
      message: null,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7/report`).flush(ok(sdInsufficientEvidenceReport()));
    s.http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
    await s.render();
    for (const r of s.http.match((req) => req.url.includes('/designs/')))
      r.flush(ok(sdDesignWire()));
    await s.render();
    expect(s.q('sd-result-recommended')!.textContent).toContain(
      'Defer: the evidence was too thin to judge',
    );
    const missing = [...s.q('sd-result-missing')!.querySelectorAll('li')].map((li) =>
      li.textContent!.trim(),
    );
    expect(missing).toEqual([
      'PI-2 comparison #12 alternative 2: 4 independent episode(s) against Keep (at least 10 needed for a verdict) — next observation: 6 more episodes',
      'attempt 31: the account path cannot be reconstructed',
    ]);
    expect(s.q('sd-result-search-end')!.textContent).toContain('ReturnedNoSurvivor');
    expect(s.q('sd-result-insufficient')!.textContent).toContain('never a pass');
    // No success styling: the outcome chip is the neutral tone, never ok.
    const chip = s.q('sd-result-action')!.querySelector('rk-chip');
    expect(chip!.innerHTML).toContain('t-neutral');
    expect(chip!.innerHTML).not.toContain('t-ok');
    expect(chip!.textContent).toContain('Insufficient evidence');
  });
});
