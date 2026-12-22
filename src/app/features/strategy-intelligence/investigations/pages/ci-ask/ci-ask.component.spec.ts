import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { CiAskPageComponent } from './ci-ask.component';
import { CI_URL, ciInvestigation } from '../../testing/investigation-fixtures';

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
    expect(s.q('ci-a-form')).toBeNull();
  });

  it('validated in place, confirmed with INVESTIGATE, sends only the strategy, question and key', async () => {
    s = setupPi(CiAskPageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      query: { strategyId: '1209' },
    });
    await s.render();
    expect((s.q('ci-a-strategy') as HTMLInputElement).value).toBe('1209');
    (s.q('ci-a-review') as HTMLButtonElement).click();
    await s.render();
    expect(s.el.textContent).toContain('at least 10 characters');
    typeInto(s.q('ci-a-question'), 'Why has it weakened since November?');
    await s.render();
    (s.q('ci-a-review') as HTMLButtonElement).click();
    await s.render();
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
    expect(s.q('ci-a-notice')!.textContent).toContain('ExecutionCostOnly: ActionsApplied');
    expect(s.q('ci-a-open')!.getAttribute('href')).toBe('/strategy-intelligence/investigations/71');
  });

  it('a refusal is shown in the engine words (-11 off, -14 hidden strategy)', async () => {
    s = setupPi(CiAskPageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      query: { strategyId: '1209' },
    });
    await s.render();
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
    expect(n.getAttribute('role')).toBe('alert');
  });
});
