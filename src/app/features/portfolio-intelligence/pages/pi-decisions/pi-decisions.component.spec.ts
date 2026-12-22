import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiDecisionsPageComponent } from './pi-decisions.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import { piDecision } from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const isList = (r: { url: string }) => r.url.startsWith(`${PI_URL}/decisions/list`);

describe('PiDecisionsPageComponent (PI-5 list: which decisions changed a live account)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiDecisionsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('says in words whether and when each decision was applied to the live account', async () => {
    s = setupPi(PiDecisionsPageComponent);
    s.http
      .expectOne(isList)
      .flush(
        ok(
          paged([
            piDecision({ id: 41 }),
            piDecision({ id: 42, appliedAtUtc: '2026-12-22T09:00:00Z' }),
            piDecision({ id: 43, status: 'Halted', haltedAtUtc: '2026-12-21T08:30:00Z' }),
          ]),
        ),
      );
    await s.render();
    expect(s.q('pi-dec-table')!.textContent).toContain('Live account');
    expect(s.q('pi-dec-live-41')!.textContent).toContain('Not applied (observe only)');
    const applied = s.q('pi-dec-live-42')!.textContent!;
    expect(applied).toContain('Applied to the live account');
    expect(applied).toContain('2026-12-22 09:00 UTC');
    expect(s.q('pi-dec-live-42')!.querySelector('strong')).not.toBeNull();
    expect(s.q('pi-dec-live-43')!.textContent).toContain('Halted — not applied');
    expect(s.q('pi-dec-live-43')!.textContent).toContain('2026-12-21 08:30 UTC');
  });
});
