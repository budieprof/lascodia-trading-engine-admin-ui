import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiClassifiersPageComponent } from './mi-classifiers.component';
import { MI_URL, miStatus, miStatusOff, miVersions } from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiClassifiersPageComponent (SX-2 classifier versions)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiClassifiersPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('error rates with their denominators, the version in use marked, not-scorable kept apart, the confusion grid', async () => {
    s = await setupMi(MiClassifiersPageComponent, { status: miStatus() });
    s.http.expectOne(`${MI_URL}/classifier-versions`).flush(ok(miVersions()));
    await s.render();
    expect(s.q('mi-cls-kpi-current')!.textContent).toContain('12 %');
    expect(s.el.textContent).toContain('6 of 50 scorable');
    const table = s.q('mi-cls-table')!.textContent!;
    expect(table).toContain('in use');
    expect(table).toContain('— (none scorable)');
    expect(s.q('mi-cm-Trending-Ranging')!.textContent).toContain('4');
    expect(s.q('mi-cm-Trending-Trending')!.textContent).toContain('20');
  });

  it('empty while off says switched off; a failure is its own state', async () => {
    s = await setupMi(MiClassifiersPageComponent, { status: miStatusOff() });
    s.http.expectOne(`${MI_URL}/classifier-versions`).flush(ok([]));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain('Switched off by an operator');
    teardown(s);
    s = await setupMi(MiClassifiersPageComponent, { status: miStatus() });
    s.http.expectOne(`${MI_URL}/classifier-versions`).flush(refused('database unavailable', '-11'));
    await s.render();
    expect(s.q('rs-panel-error')!.textContent).toContain('database unavailable');
  });
});
