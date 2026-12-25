import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDesignDetailPageComponent } from './ri-design-detail.component';
import { RI_URL, ok, refused } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riDesign, riDesignSummary } from '../../testing/ri-fixtures-design';

const DESIGN = `${RI_URL}/designs/3`;

describe('RiDesignDetailPageComponent (GET designs/{id})', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/designs/3'): Promise<void> {
    p = await routedPage(RiDesignDetailPageComponent, 'designs/:id', url, ['intel.read']);
  }

  it('leads with the record: title, status in words, checks, trail of related records', async () => {
    await open();
    p.http.expectOne(DESIGN).flush(ok(riDesign()));
    await p.render();
    const shell = p.q('ri-dd-summary')!;
    expect(shell.querySelector('h2')!.textContent).toContain(
      'Compression vs momentum on EURUSD H1',
    );
    expect(p.q('ri-dd-status')!.textContent).toContain('Frozen');
    expect(shell.textContent).toContain('2 of 2 checks passed');
    const trail = [...p.el().querySelectorAll('nav[aria-label="Related records"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(trail).toContain('/research-studio/intelligence/programmes/3');
    expect(trail).toContain('/research-studio/intelligence/questions/41');
    expect(trail).toContain('/research-studio/intelligence/investigations/21');
    expect(p.q('ri-dd-precedent')!.textContent).toContain('breakout-2025');
    expect(p.q('ri-dd-rivals')!.textContent).toContain('Volatility regime');
    expect(p.q('ri-dd-outcomes')!.textContent).toContain('Adopt compression');
    expect(p.q('ri-dd-checks')!.textContent).toContain('distinct-actions');
    // Frozen time is UTC and says so; estimates are grouped with their units.
    expect(shell.textContent).toContain('22 Dec 2026, 08:00 UTC');
    expect(shell.textContent).toContain('40,000');
    // The rail links the mandate, the Designer run and the Critic passes of the investigation.
    const rail = [...p.q('ri-dd-links')!.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(rail).toContain('/research-studio/intelligence/mandates/12');
    expect(rail).toContain('/research-studio/intelligence/agents/77');
    expect(rail).toContain('/research-studio/intelligence/design?investigationId=21');
  });

  it('a failed check is listed first and the section says so; a hidden precedent is never guessed', async () => {
    await open();
    p.http.expectOne(DESIGN).flush(
      ok(
        riDesign({
          precedentHidden: true,
          precedentDescriptorId: null,
          summary: riDesignSummary({ precedentKey: null }),
          checks: [
            { key: 'rivals', passed: true, detail: 'ok' },
            { key: 'feasible', passed: false, detail: 'No data for the window.' },
          ],
        }),
      ),
    );
    await p.render();
    const rows = p.q('ri-dd-checks')!.querySelectorAll('tbody tr');
    expect(rows[0].textContent).toContain('feasible');
    expect(rows[0].textContent).toContain('failed');
    expect(p.q('ri-dd-precedent')!.textContent).toContain('sealed or private');
    expect(p.el().textContent).not.toContain('descriptor #31');
  });

  it('a hidden or missing design reads the same; a bad id calls nothing', async () => {
    await open();
    p.http.expectOne(DESIGN).flush(refused('Not found.', '-14'));
    await p.render();
    expect(p.q('rs-panel-notFound')!.textContent).toContain('Hidden from you or does not exist');
    TestBed.resetTestingModule();
    await open('/ri/designs/x');
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
  });
});
