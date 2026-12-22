import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SD_URL, sdComparison, sdDesignDto, sdSettingsOn } from '../../testing/sd-fixtures';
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
    s = setupSd(SdComparePageComponent, { params: { designId: '31', otherId: '30' } });
    s.http.expectOne(`${SD_URL}/designs/31/compare/30`).flush(ok(sdComparison()));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignDto()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignDto({ designId: 30 })));
    await s.render();
    expect(s.q('sd-trades-identity')!.textContent).toContain('Fills differ');
    expect(s.q('sd-trades-first')!.textContent).toContain('second entry not filled');
    expect(s.q('sd-trades-table')!.querySelector('tr.first')).not.toBeNull();
    expect(s.q('sd-compare-diff')!.textContent).toContain('Identical');
  });

  it('an unexpected trade list is "not shown rather than guessed"', async () => {
    s = setupSd(SdComparePageComponent, { params: { designId: '31', otherId: '30' } });
    s.http
      .expectOne(`${SD_URL}/designs/31/compare/30`)
      .flush(ok(sdComparison({ sideBySideJson: '{"weird":1}' })));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignDto()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignDto({ designId: 30 })));
    await s.render();
    expect(s.q('sd-trades-unavailable')).not.toBeNull();
  });
});
