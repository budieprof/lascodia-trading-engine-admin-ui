import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SD_URL, sdComparison, sdDesignWire, sdSettings } from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdComparePageComponent } from './sd-compare.component';

const BUILD = ['sd.read', 'sd.build'];
const isCompare = (r: { url: string }) => r.url.includes('/compare/');

describe('SdComparePageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdComparePageComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('signal vs fill identity, first changed decision, side-by-side trades with the first difference marked', async () => {
    s = setupSd(SdComparePageComponent, {
      params: { designId: '31', otherId: '30' },
      query: { from: '2024-01-01', to: '2025-12-31' },
      permissions: BUILD,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    await s.render();
    (s.q('sd-cmp-run') as HTMLButtonElement).click();
    const cmp = s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/designs/31/compare/30?`));
    expect(cmp.request.url).toBe(
      `${SD_URL}/designs/31/compare/30?fromUtc=2024-01-01T00%3A00%3A00.000Z&toUtc=2025-12-31T00%3A00%3A00.000Z`,
    );
    cmp.flush(ok(sdComparison()));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-trades-identity')!.textContent).toContain('Fills differ');
    expect(s.q('sd-trades-first')!.textContent).toContain('second entry not filled');
    expect(s.q('sd-trades-table')!.querySelector('tr.first')).not.toBeNull();
    expect(s.q('sd-compare-diff')!.textContent).toContain('Identical');
  });

  it('an unexpected trade list is "not shown rather than guessed"', async () => {
    s = setupSd(SdComparePageComponent, {
      params: { designId: '31', otherId: '30' },
      query: { from: '2024-01-01', to: '2025-12-31' },
      permissions: BUILD,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    await s.render();
    (s.q('sd-cmp-run') as HTMLButtonElement).click();
    s.http
      .expectOne((r) => r.url.startsWith(`${SD_URL}/designs/31/compare/30?`))
      .flush(ok(sdComparison({ sideBySideJson: '{"weird":1}' })));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-trades-unavailable')).not.toBeNull();
  });

  it('without a window nothing runs: the rule difference shows and the trades ask for a window', async () => {
    s = setupSd(SdComparePageComponent, {
      params: { designId: '31', otherId: '30' },
      permissions: BUILD,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-compare-trades')!.textContent).toContain('Choose a development window');
    expect((s.q('sd-cmp-run') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('sd-cmp-problem')).toBeNull();
  });

  it('dates in the address run nothing on load or on Refresh: they are shown, with the cost and a button', async () => {
    s = setupSd(SdComparePageComponent, {
      params: { designId: '31', otherId: '30' },
      query: { from: '2024-01-01', to: '2025-12-31' },
      permissions: BUILD,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    await s.render();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    s.http.expectNone(isCompare);
    expect((s.q('sd-cmp-from') as HTMLInputElement).value).toBe('2024-01-01');
    expect((s.q('sd-cmp-to') as HTMLInputElement).value).toBe('2025-12-31');
    expect(s.q('sd-cmp-cost')!.textContent).toContain('up to two of the limited looks');
    expect((s.q('sd-cmp-run') as HTMLButtonElement).disabled).toBe(false);

    (s.el.querySelector('.refresh-btn') as HTMLButtonElement).click();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    s.http.expectNone(isCompare);
  });

  it('a failed comparison is run again only from a button that repeats the cost', async () => {
    s = setupSd(SdComparePageComponent, {
      params: { designId: '31', otherId: '30' },
      query: { from: '2024-01-01', to: '2025-12-31' },
      permissions: BUILD,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    await s.render();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    (s.q('sd-cmp-run') as HTMLButtonElement).click();
    s.http.expectOne(isCompare).flush('down', { status: 500, statusText: 'Server Error' });
    await s.render();
    const again = s.q('sd-cmp-again') as HTMLButtonElement;
    expect(again.closest('rk-state')!.textContent).toContain('up to two of the limited looks');
    expect(again.closest('rk-state')!.textContent).not.toContain('Retry');
    again.click();
    s.http.expectOne(isCompare).flush(ok(sdComparison()));
  });

  it('without sd.build it says so in plain words and never asks the engine', async () => {
    s = setupSd(SdComparePageComponent, {
      params: { designId: '31', otherId: '30' },
      query: { from: '2024-01-01', to: '2025-12-31' },
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    await s.render();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-cmp-no-permission')!.textContent).toContain('sd.build');
    expect((s.q('sd-cmp-run') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('sd-compare-diff')!.textContent).toContain('Identical');
    s.fixture.componentInstance.applyWindow();
    s.http.expectNone(isCompare);
  });
});
