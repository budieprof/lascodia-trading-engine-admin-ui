import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAuthorityPageComponent } from './pi-authority.component';
import { PI_URL, ok, paged, typeInto } from '../../testing/pi-fixtures';
import { piAuthority, piAuthorityEvaluation, piCeiling } from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const AU = `${PI_URL}/authority`;
const LEVEL = `${PI_URL}/admin/level`;

describe('PiAuthorityPageComponent (PI-5 P2 authority, PI-6 tighten-only ceiling)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAuthorityPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(permissions = ['portfolio.read'], ceiling: unknown = ok(piCeiling())) {
    s = setupPi(PiAuthorityPageComponent, { permissions });
    s.http.expectOne(AU).flush(ok(piAuthority()));
    s.http
      .expectOne((r) => r.url.startsWith(`${AU}/evaluations`))
      .flush(ok(paged([piAuthorityEvaluation()])));
    s.http.expectOne(LEVEL).flush(ceiling as object);
  }

  it('a level ladder (earned · ceiling in force · platform maximum), criteria as a requirement table, history in words', async () => {
    open();
    await s!.render();
    expect(s!.q('pi-au-rung-P1')!.textContent).toContain('Earned now');
    expect(s!.q('pi-au-rung-P2')!.textContent).toContain('Ceiling in force');
    expect(s!.q('pi-au-rung-P2')!.textContent).toContain('Platform maximum');
    expect(s!.q('pi-au-rung-P3')!.textContent).toContain('Above the ceiling');
    expect(s!.q('pi-au-current')!.textContent).toContain('P2 not earned');
    expect(s!.q('pi-au-c-p2.scored')!.textContent).toContain('≥ 10');
    expect(s!.q('pi-au-c-p2.scored')!.textContent).toContain('Not met');
    expect(s!.q('pi-au-calibration')!.textContent).toContain('5 of 6 intervals hit');
    // unmet criteria by their statement, never a bare engine key
    expect(s!.q('pi-au-eval-5')!.textContent).toContain('proposals scored at their horizon');
    // no ceiling section without portfolio.admin
    expect(s!.q('pi-au-ceiling')).toBeNull();
    // The as-of is the engine's computedAtUtc (contract §6), never the console clock.
    expect(s!.q('pi-au-page')!.textContent).toContain('as of 22 Dec 2026, 10:20 UTC');
    expect(s!.q('pi-au-page')!.textContent).toContain('engine clock');
  });

  it('tighten offers ONLY levels below the ceiling in force and sends the level with the reason and TIGHTEN', async () => {
    open(['portfolio.read', 'portfolio.admin']);
    await s!.render();
    const select = s!.q('pi-au-level') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['P0', 'P1']);
    expect(s!.q('pi-au-in-force-level')!.textContent!.trim()).toBe('P2');
    (s!.q('pi-au-level-open') as HTMLButtonElement).click();
    await s!.render();
    expect(s!.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(s!.el.ownerDocument.body.textContent).not.toContain('Type TIGHTEN to confirm.');
    typeInto(s!.q('rs-reason'), 'Pause live changes for the review');
    typeInto(s!.q('typed-confirm'), 'TIGHTEN');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    const put = s!.http.expectOne((r) => r.method === 'PUT' && r.url === LEVEL);
    // Contract §13: the key generated once for this dialog and the own ceiling as read (its version guard).
    expect(put.request.body).toMatchObject({
      level: 'P1',
      reason: 'Pause live changes for the review',
      expectedOwnCeiling: piCeiling().ceiling.ownCeiling,
    });
    expect(put.request.body.idempotencyKey).toMatch(/^console:pi:admin-level:/);
    put.flush(ok('P1', 'The organisation ceiling is now P1.'));
    await s!.render();
    s!.http.expectOne(AU).flush(ok(piAuthority()));
    s!.http.expectOne((r) => r.url.startsWith(`${AU}/evaluations`)).flush(ok(paged([])));
    s!.http.expectOne(LEVEL).flush(ok(piCeiling({ inForce: 'P1' })));
    await s!.render();
    expect(s!.q('pi-au-notice')!.textContent).toContain('now P1');
  });

  it('a -409 stays in the dialog as "changed since you read it — reload"; a retry reuses the same key, a new opening gets a new one', async () => {
    open(['portfolio.read', 'portfolio.admin']);
    await s!.render();
    (s!.q('pi-au-level-open') as HTMLButtonElement).click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Pause live changes for the review');
    typeInto(s!.q('typed-confirm'), 'TIGHTEN');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    const first = s!.http.expectOne((r) => r.method === 'PUT' && r.url === LEVEL);
    const key = first.request.body.idempotencyKey;
    first.flush({
      data: null,
      status: false,
      message: 'the ceiling changed',
      responseCode: '-409',
    });
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain('Changed since you read it — reload.');
    expect(s!.q('rs-reason-confirm')).not.toBeNull();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    const retry = s!.http.expectOne((r) => r.method === 'PUT' && r.url === LEVEL);
    expect(retry.request.body.idempotencyKey).toBe(key);
    retry.flush(null, { status: 409, statusText: 'Conflict' });
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain('Changed since you read it — reload.');
    (s!.q('rs-reason-cancel') as HTMLButtonElement).click();
    await s!.render();
    (s!.q('pi-au-level-open') as HTMLButtonElement).click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Pause live changes for the review');
    typeInto(s!.q('typed-confirm'), 'TIGHTEN');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    const again = s!.http.expectOne((r) => r.method === 'PUT' && r.url === LEVEL);
    expect(again.request.body.idempotencyKey).not.toBe(key);
    again.flush({ data: null, status: false, message: 'no', responseCode: '-11' });
  });

  it('an unreadable ceiling in force disables tightening and says why', async () => {
    open(['portfolio.read', 'portfolio.admin'], {
      data: null,
      status: false,
      message: 'refused',
      responseCode: '-11',
    });
    await s!.render();
    expect((s!.q('pi-au-level') as HTMLSelectElement).options.length).toBe(0);
    expect((s!.q('pi-au-level-open') as HTMLButtonElement).disabled).toBe(true);
    expect(s!.q('pi-au-level-why')!.textContent).toContain('could not be read');
  });
});
