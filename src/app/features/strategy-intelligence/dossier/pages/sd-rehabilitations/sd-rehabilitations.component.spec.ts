import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { SdRehabilitationsPageComponent } from './sd-rehabilitations.component';
import { SD_URL, sdRehabilitation } from '../../testing/dossier-fixtures';

describe('SdRehabilitationsPageComponent (CG-X8 filters)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<SdRehabilitationsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('deep link by retirement review and candidate sends retirementId and candidateStrategyId', async () => {
    s = setupPi(SdRehabilitationsPageComponent, {
      permissions: ['smx.read'],
      query: { retirementId: '501', candidateStrategyId: '77' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/rehabilitations/list?`));
    expect(req.request.url).toContain('retirementId=501');
    expect(req.request.url).toContain('candidateStrategyId=77');
    req.flush(ok(paged([sdRehabilitation()])));
    await s.render();
    expect(s.q('sd-h-row-71')).not.toBeNull();
  });

  it('a malformed filter id is refused without a call', async () => {
    s = setupPi(SdRehabilitationsPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne((r) => r.url.startsWith(`${SD_URL}/rehabilitations/list?`))
      .flush(ok(paged([])));
    await s.render();
    typeInto(s.q('sd-h-retirement'), 'x');
    await s.render();
    s.fixture.componentInstance.load();
    await s.render();
    expect(s.el.textContent).toContain('The retirement review id is a positive whole number.');
  });
});
