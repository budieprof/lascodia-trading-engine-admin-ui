import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SD_URL, sdComparison, sdDesignWire } from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdComparePageComponent } from './sd-compare.component';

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
    });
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
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${SD_URL}/designs/31/compare/30?`))
      .flush(ok(sdComparison({ sideBySideJson: '{"weird":1}' })));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-trades-unavailable')).not.toBeNull();
  });

  it('without a window nothing runs: the rule difference shows and the trades ask for a window', async () => {
    s = setupSd(SdComparePageComponent, { params: { designId: '31', otherId: '30' } });
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-compare-trades')!.textContent).toContain('Choose a development window');
    expect((s.q('sd-cmp-run') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('sd-cmp-problem')).toBeNull();
  });
});
