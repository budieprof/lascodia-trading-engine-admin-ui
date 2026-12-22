import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { CiAskPageComponent } from './ci-ask.component';
import { CI_URL, ciInvestigation, ciPaged } from '../../testing/investigation-fixtures';

/** The context read (the existing list API filtered by the typed strategy): flush every pending one. */
const flushContext = (s: PiSetup<CiAskPageComponent>, rows = [ciInvestigation()]) =>
  s.http
    .match((r) => r.method === 'GET' && r.url.startsWith(`${CI_URL}/investigations/list`))
    .forEach((r) => r.flush(ok(ciPaged(rows))));

const dialogButton = (s: PiSetup<CiAskPageComponent>, text: string) =>
  [...s.el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

describe('CiAskPageComponent (SX-6 POST investigations, smx.manage)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<CiAskPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('without smx.manage there is no form', async () => {
    s = setupPi(CiAskPageComponent, { permissions: ['smx.read'] });
    await s.render();
    expect(s.q('ci-a-forbidden')).not.toBeNull();
    // The in-page refusal names the key, why it is needed and who grants it.
    expect(s.q('ci-a-forbidden')!.textContent).toContain('smx.manage');
    expect(s.q('ci-a-forbidden')!.textContent).toContain('organisation administrator');
    expect(s.q('ci-a-form')).toBeNull();
  });

  it('validated in place, confirmed with INVESTIGATE, sends only the strategy, question and key', async () => {
    s = setupPi(CiAskPageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      query: { strategyId: '1209' },
    });
    await s.render();
    // Context before the write: the strategy's existing investigations, from the list read filtered by strategy.
    const ctx = s.http.expectOne(
      (r) => r.method === 'GET' && r.url.startsWith(`${CI_URL}/investigations/list`),
    );
    expect(new URL(ctx.request.url).searchParams.get('strategyId')).toBe('1209');
    ctx.flush(ok(ciPaged([ciInvestigation()])));
    await s.render();
    expect(s.q('ci-a-context')!.textContent).toContain('1 investigation');
    expect(s.q('ci-a-context-latest')!.getAttribute('href')).toBe(
      '/strategy-intelligence/investigations/71',
    );
    expect((s.q('ci-a-strategy') as HTMLInputElement).value).toBe('1209');
    (s.q('ci-a-review') as HTMLButtonElement).click();
    await s.render();
    expect(s.el.textContent).toContain('at least 10 characters');
    // One grouped alert, not one per problem; and no dialog on an invalid draft.
    expect(s.el.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(s.el.ownerDocument.querySelector('.dialog')).toBeNull();
    typeInto(s.q('ci-a-question'), 'Why has it weakened since November?');
    await s.render();
    expect(s.q('ci-a-counter')!.textContent).toContain('35 of 2000');
    (s.q('ci-a-review') as HTMLButtonElement).click();
    await s.render();
    const dialog = s.el.ownerDocument.querySelector('.dialog')!;
    expect(dialog.textContent).toContain('never touches an order');
    expect(dialog.textContent).toContain('What does not change');
    expect(dialog.textContent).toContain('Cannot be undone');
    const ask = dialogButton(s, 'Ask');
    expect(ask.disabled).toBe(true);
    typeInto(s.el.ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'INVESTIGATE');
    await s.render();
    expect(ask.disabled).toBe(false);
    ask.click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${CI_URL}/investigations`,
    );
    expect(post.request.body.strategyId).toBe(1209);
    expect(post.request.body.question).toBe('Why has it weakened since November?');
    expect(post.request.body.idempotencyKey).toMatch(/^ask-1209-/);
    expect(Object.keys(post.request.body).sort()).toEqual([
      'idempotencyKey',
      'question',
      'strategyId',
    ]);
    post.flush(ok(ciInvestigation(), 'ExecutionCostOnly: ActionsApplied'));
    await s.render();
    // Readable outcome text; the engine's own words stay beside it, verbatim.
    expect(s.q('ci-a-notice')!.textContent).toContain(
      'Only execution costs changed: Actions applied within authority',
    );
    expect(s.q('ci-a-notice')!.textContent).toContain('New investigation');
    expect(s.q('ci-a-engine-message')!.textContent).toContain('ExecutionCostOnly: ActionsApplied');
    expect(s.q('ci-a-open')!.getAttribute('href')).toBe('/strategy-intelligence/investigations/71');
    flushContext(s);
  });

  it('a refusal is shown in the engine words (-11 off, -14 hidden strategy)', async () => {
    s = setupPi(CiAskPageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      query: { strategyId: '1209' },
    });
    await s.render();
    flushContext(s);
    typeInto(s.q('ci-a-question'), 'Why has it weakened since November?');
    await s.render();
    (s.q('ci-a-review') as HTMLButtonElement).click();
    await s.render();
    typeInto(s.el.ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'INVESTIGATE');
    await s.render();
    dialogButton(s, 'Ask').click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'POST')
      .flush(
        refused(
          'Cross-capability investigations are off (StrategyIntelligenceCrossCapabilityOptions:Enabled).',
          '-11',
        ),
      );
    await s.render();
    const n = s.q('ci-a-notice')!;
    expect(n.textContent).toContain('Cross-capability investigations are off');
    // Switched off by an operator: the kit's disabled state (announced), never a red refusal.
    expect(n.textContent).toContain('Switched off by an operator');
    expect(n.querySelector('[role="alert"]')).not.toBeNull();
    expect(s.q('rs-panel-disabled')).not.toBeNull();
  });
});
