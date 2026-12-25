import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiStatusPageComponent } from './ei-status.component';
import { EI_URL, eiPassResult, eiStatus } from '../../testing/execution-fixtures';

const button = (el: HTMLElement, text: string) =>
  [...el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

describe('EiStatusPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiStatusPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it("the backlog age is the engine's (to its read time), never the console clock", async () => {
    s = setupPi(EiStatusPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${EI_URL}/status`).flush(
      ok(
        eiStatus({
          outboxOldestPendingAtUtc: '2026-12-21T08:57:00Z',
          outboxBacklogAgeSeconds: 180,
          atUtc: '2026-12-21T09:00:00Z',
        }),
      ),
    );
    await s.render();
    const b = s.q('ei-st-backlog')!.textContent!;
    expect(b).toContain('oldest waiting 3 min 00 s');
    expect(b).not.toContain('age not sent');
  });

  it('switches, capture, backlog (parked called out), limitations; the pass disabled without smx.admin', async () => {
    s = setupPi(EiStatusPageComponent, { permissions: ['smx.read'] });
    expect(s.q('rk-skeleton-facts')).not.toBeNull();
    s.http.expectOne(`${EI_URL}/status`).flush(ok(eiStatus()));
    await s.render();
    expect(s.q('ei-st-enabled')!.textContent).toContain('Switched on');
    expect(s.q('ei-st-enabled')!.textContent).toContain('your organisation');
    expect(s.q('ei-st-capture')!.textContent).toContain('off');
    expect(s.q('ei-st-backlog')!.textContent).toContain('1 parked');
    expect(s.q('ei-st-limitations')!.textContent).toContain('market depth');
    // shown, disabled, with the key it needs — never silently gone
    expect((s.q('ei-st-analyse-start') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('ei-st-analyse-why')!.textContent).toContain('smx.admin');
    // the bars in effect, with their source, layered key (linked to Engine Config) and the engine floor
    expect(s.q('ei-st-bar-excess')!.textContent).toContain('25 %');
    expect(s.q('ei-st-bar-excess')!.textContent).toContain('plan default');
    expect(s.q('ei-st-bar-fills')!.textContent).toContain('≥ 40 · your organisation');
    expect(s.q('ei-st-bar-fills')!.textContent).toContain('floor 30');
    const key = s.q('ei-st-bar-fills')!.querySelector('a')!;
    expect(key.textContent).toContain('Smx:ExecutionIntelligence:MinFillsForMateriality');
    expect(key.getAttribute('href')).toContain('/engine-config?search=');
    // counts link to their lists
    expect(s.q('ei-st-counts')!.querySelector('a')!.getAttribute('href')).toContain('chains');
  });

  it('forbidden names smx.read; an error is its own state', async () => {
    s = setupPi(EiStatusPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(`${EI_URL}/status`)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('rs-panel-forbidden')!.textContent).toContain('smx.read');
  });

  it('smx.admin runs the pass after typing ANALYSE; the result (with its total) is shown and the status re-read', async () => {
    s = setupPi(EiStatusPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne(`${EI_URL}/status`).flush(ok(eiStatus()));
    await s.render();
    expect(s.q('ei-st-analyse-why')).toBeNull();
    s.q('ei-st-analyse-start')!.click();
    await s.render();
    const run = button(s.el, 'Run the pass');
    expect(run.disabled).toBe(true);
    typeInto(s.el.ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'ANALYSE');
    await s.render();
    expect(run.disabled).toBe(false);
    run.click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${EI_URL}/admin/analyse`,
    );
    post.flush(ok(eiPassResult(), 'Pass complete.'));
    await s.render();
    s.http.expectOne(`${EI_URL}/status`).flush(ok(eiStatus()));
    await s.render();
    expect(s.q('ei-st-notice')!.textContent).toContain('Pass complete.');
    expect(s.q('ei-st-result')!.textContent).toContain('3 written of 20 examined');
    expect(s.q('ei-st-result')!.textContent).toContain('8');
  });

  it('switched off: "Run the pass" is disabled naming the switch and the reason — no dialog, no typing, no call', async () => {
    s = setupPi(EiStatusPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http
      .expectOne(`${EI_URL}/status`)
      .flush(ok(eiStatus({ enabled: false, workerEnabled: false, source: 'default' })));
    await s.render();
    const start = s.q('ei-st-analyse-start') as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(s.q('ei-st-analyse-why')!.textContent).toContain('Switched off by an operator');
    expect(s.q('ei-st-analyse-why')!.textContent).toContain('organisation');
    expect(s.el.querySelector('h2')!.textContent).toContain('Switched off by an operator');
    expect(start.getAttribute('aria-describedby')).toBe('ei-st-analyse-off');
    expect(s.q('ei-st-analyse-off')!.textContent).toContain(
      'off for the organisation (default; worker off)',
    );
    start.click();
    await s.render();
    expect(s.el.ownerDocument.querySelector('[data-testid="typed-confirm"]')).toBeNull();
    s.http.expectNone((r) => r.method === 'POST');
  });

  it('a pass refused anyway (-11: switched off since the status was read) shows the engine’s words', async () => {
    s = setupPi(EiStatusPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne(`${EI_URL}/status`).flush(ok(eiStatus()));
    await s.render();
    expect(s.q('ei-st-analyse-off')).toBeNull();
    s.q('ei-st-analyse-start')!.click();
    await s.render();
    typeInto(s.el.ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'ANALYSE');
    await s.render();
    button(s.el, 'Run the pass').click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'POST')
      .flush(refused('Execution intelligence is off for the organisation (default).', '-11'));
    await s.render();
    expect(s.q('ei-st-notice')!.textContent).toContain('is off for the organisation');
    expect(s.q('ei-st-result')).toBeNull();
    // the status is re-read: the action now says why it is unavailable
    s.http.expectOne(`${EI_URL}/status`).flush(ok(eiStatus({ enabled: false })));
    await s.render();
    expect((s.q('ei-st-analyse-start') as HTMLButtonElement).disabled).toBe(true);
  });
});
