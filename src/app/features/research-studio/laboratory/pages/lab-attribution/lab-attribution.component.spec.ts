import { TestBed } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LabInvestigationContext } from '../../services/lab-investigation-context';
import {
  LAB_URL,
  labAttribution,
  labCoalitionsDto,
  labInvestigation,
  labRunningInvestigation,
} from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabAttributionTabComponent, sdCompareRoute } from './lab-attribution.component';

describe('LabAttributionTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabAttributionTabComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  async function show(inv: unknown, id = 21) {
    s = setupLab(LabAttributionTabComponent, { investigationId: id, stubCharts: true });
    TestBed.inject(LabInvestigationContext).load();
    s.http.expectOne(`${LAB_URL}/investigations/${id}`).flush(ok(inv));
    await s.render();
    return s;
  }

  it('shares with order ranges, residual, efficiency, first loss on a timeline, links (hidden labelled), coalitions', async () => {
    const t = await show(labInvestigation());
    t.http.expectOne(`${LAB_URL}/attributions/7`).flush(ok(labAttribution()));
    t.http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(ok(labCoalitionsDto()));
    await t.render();
    // ONE table (the mini-chart's own, open on the table), largest loss first, one precision.
    expect(t.q('lab-attr-shares-rows')).toBeNull();
    expect(t.q('lab-attr-share-0')!.textContent).toContain('spread');
    expect(t.q('lab-attr-share-0')!.textContent).toContain('−0.200 R to −0.150 R');
    expect(t.q('lab-attr-share-5')!.textContent).toContain('stop');
    expect(t.q('lab-attr-efficiency')!.textContent).toContain('Shares sum to the total');
    expect(t.q('lab-attr-residual')!.textContent).toContain('+0.019 R');
    expect(t.q('lab-attr-stage')!.textContent).toContain('Cost survival');
    expect(t.q('lab-attr-responsible')!.textContent).toContain('spread');
    expect(t.q('lab-attr-known-rule')!.textContent).toContain('Matches the known-rule diagnosis');
    expect(t.q('lab-attr-tl-first')!.textContent).toContain('Fill price differs');
    expect(t.q('lab-attr-tl-chain-0')!.textContent).toContain('Next entry blocked');
    expect(t.q('lab-link-divergence')!.textContent).toContain('Hidden from you or does not exist');
    expect(t.q('lab-link-chains')!.textContent).toContain('none');
    expect(t.q('lab-link-sd-compare')).not.toBeNull();
    expect(t.q('lab-attr-coalition-table')).not.toBeNull();
    expect(t.q('lab-attr-coalitions')!.textContent).toContain('64');
    expect(t.q('lab-attr-coalitions')!.textContent).toContain('64 coalitions — scroll the table');
    // Steps first, a "#" instead of a raw mask, one precision.
    expect(t.q('lab-attr-coalition-0')!.textContent).toContain('idealised');
    expect(t.q('lab-attr-coalition-0')!.textContent).toContain('0.210 R');
    expect(t.q('lab-attr-coalition-63')!.textContent).toContain('realistic');
    expect(t.el.textContent).toContain('1 R');
  });

  it('no attribution on the investigation is its own empty state (no read)', async () => {
    const t = await show(labRunningInvestigation(), 22);
    expect(t.q('lab-attr-none')).not.toBeNull();
  });

  it('a refused attribution shows its code and reason; a missing step is named', async () => {
    const t = await show(labInvestigation());
    t.http.expectOne(`${LAB_URL}/attributions/7`).flush(
      ok(
        labAttribution({
          status: 'Refused',
          sharesJson: null,
          firstLossJson: null,
          refusalJson: { Code: 'protected-window', Reason: 'The window overlaps confirmation.' },
          interventionsJson: {
            Players: [],
            Missing: [{ Id: 'entry', HeldAt: 'realistic', Reason: 'K7 delay not available' }],
          },
        }),
      ),
    );
    t.http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(ok([]));
    await t.render();
    expect(t.q('lab-attr-refusal')!.textContent).toContain('protected-window');
    expect(t.q('lab-attr-missing')!.textContent).toContain('K7 delay not available');
    expect(t.q('lab-attr-shares')!.textContent).toContain('No share was recorded');
  });

  it('-14 on the attribution reads hidden-or-missing', async () => {
    const t = await show(labInvestigation());
    t.http.expectOne(`${LAB_URL}/attributions/7`).flush(refused('Not found', '-14'));
    t.http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(refused('Not found', '-14'));
    await t.render();
    expect(t.el.textContent).toContain('This attribution is hidden from you or does not exist.');
  });

  it('the SD comparison reference becomes the builder compare route with its window', () => {
    expect(sdCompareRoute('strategy-discovery/designs/31/compare/30?fromUtc=a&toUtc=b')).toEqual({
      route: ['/research-studio/builder', 31, 'compare', 30],
      queryParams: { from: 'a', to: 'b' },
    });
    expect(sdCompareRoute('nonsense')).toBeNull();
  });
});
