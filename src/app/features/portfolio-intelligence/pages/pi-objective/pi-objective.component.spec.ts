import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiObjectivePageComponent } from './pi-objective.component';
import { PI_URL, ok, piObjective, piRules, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const OBJ = `${PI_URL}/accounts/7/objective`;
const HIST = `${PI_URL}/accounts/7/objective/history`;
const RULES = `${PI_URL}/accounts/7/rules`;

describe('PiObjectivePageComponent (FR-P01 objective, history, rule set)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiObjectivePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function flushAll(
    obj = piObjective(),
    hist = [piObjective(), piObjective({ id: 10, version: 1, purpose: undefined } as never)],
  ) {
    s!.http.expectOne(OBJ).flush(ok(obj));
    s!.http.expectOne(HIST).flush(ok(hist));
    s!.http.expectOne(RULES).flush(ok(piRules()));
  }

  it('shows loading, then the objective, its history and the rule set', async () => {
    s = setupPi(PiObjectivePageComponent);
    expect(s.el.querySelectorAll('[data-testid="rs-panel-loading"]').length).toBe(3);
    flushAll();
    await s.render();
    expect(s.q('pi-objective-version')!.textContent).toContain('v2');
    expect(s.q('pi-objective-purpose')!.textContent).toContain('preserve drawdown buffer');
    expect(s.q('pi-objective-constraints')!.textContent).toContain('no limit');
    expect(s.q('pi-objective-history')!.textContent).toContain('v1');
    expect(s.q('pi-rules-undeclared')!.textContent).toContain('trailingLoss');
    expect(s.q('pi-rules-current')!.textContent).toContain('17:00');
    // portfolio.read only: no edit control.
    expect(s.q('pi-objective-edit')).toBeNull();
  });

  it('amount limits carry the account currency; scope strategies are links; failure behaviours are words', async () => {
    const { piAccountContext, PiAccountContext } =
      await import('../../services/pi-account-context');
    s = setupPi(PiObjectivePageComponent, {
      providers: [
        { provide: PiAccountContext, useValue: piAccountContext(7, 'Exness Real9', 'USD') },
      ],
    });
    const base = piObjective();
    flushAll({
      ...base,
      document: {
        ...base.document,
        scope: { ...base.document.scope, allBoundMembers: false, strategyIds: [1209] },
      },
    });
    await s.render();
    expect(s.q('pi-objective-constraints')!.textContent).toContain('500.00 USD');
    expect(s.q('pi-objective-scope')!.querySelector('a')!.getAttribute('href')).toBe(
      '/strategies/1209',
    );
  });

  it("money carries the objective's / rule set's own currency (contract §7) over the account context's", async () => {
    const { piAccountContext, PiAccountContext } =
      await import('../../services/pi-account-context');
    s = setupPi(PiObjectivePageComponent, {
      providers: [
        { provide: PiAccountContext, useValue: piAccountContext(7, 'Exness Real9', 'USD') },
      ],
    });
    s.http.expectOne(OBJ).flush(ok(piObjective({ currency: 'EUR' })));
    s.http.expectOne(HIST).flush(ok([piObjective({ currency: 'EUR' })]));
    const rules = piRules();
    s.http.expectOne(RULES).flush(ok({ ...rules, current: { ...rules.current, currency: 'EUR' } }));
    await s.render();
    expect(s.q('pi-objective-constraints')!.textContent).toContain('500.00 EUR');
    expect(s.q('pi-objective-constraints')!.textContent).not.toContain('500.00 USD');
    expect(s.el.textContent).toContain('500.00 EUR');
  });

  it('rule-set history shows what each version changed against the one before', async () => {
    s = setupPi(PiObjectivePageComponent);
    const r = piRules();
    const v1 = { ...r.current, id: 1, version: 1, clockZoneId: 'Europe/London' };
    const v2 = { ...r.current, id: 2, version: 2 };
    s.http.expectOne(OBJ).flush(ok(piObjective()));
    s.http.expectOne(HIST).flush(ok([piObjective()]));
    s.http.expectOne(RULES).flush(ok({ current: v2, history: [v2, v1] }));
    await s.render();
    const diff = s.q('pi-rules-history-diff-2')!.textContent!;
    expect(diff).toContain('1 rule(s)');
    expect(diff).toContain('clockZoneId');
    expect(s.q('pi-rules-history-diff-1')!.textContent).toContain('first version');
  });

  it('a derived default before version 1 says so; an empty history is not an error', async () => {
    s = setupPi(PiObjectivePageComponent);
    s.http.expectOne(OBJ).flush(ok(piObjective({ version: 0, persisted: false })));
    s.http.expectOne(HIST).flush(ok([]));
    s.http.expectOne(RULES).flush(ok(piRules({ history: [] })));
    await s.render();
    expect(s.q('pi-objective-version')!.textContent).toContain('Derived default');
    expect(s.q('rs-panel-empty')!.textContent).toContain('derived default');
  });

  it('not-found, forbidden and error are distinct states', async () => {
    s = setupPi(PiObjectivePageComponent);
    s.http.expectOne(OBJ).flush(refused('Trading account not found', '-14'));
    s.http.expectOne(HIST).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    s.http.expectOne(RULES).flush(refused('boom', '-500'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('Trading account not found');
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
    expect(s.q('rs-panel-error')!.textContent).toContain('boom');
  });

  it('the optional edit: validated in place, diffed, reason + typed word, expectedVersion sent', async () => {
    s = setupPi(PiObjectivePageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    flushAll();
    await s.render();
    s.q('pi-objective-edit')!.click();
    await s.render();
    const review = s.q('pi-objective-review') as HTMLButtonElement;
    expect(review.disabled).toBe(true); // nothing changed yet
    typeInto(s.q('pi-objective-f-horizon'), '0');
    await s.render();
    expect(s.q('pi-objective-problem')!.textContent).toContain(
      'horizonTradingDays must be in [1, 2520]',
    );
    expect(review.disabled).toBe(true);
    typeInto(s.q('pi-objective-f-horizon'), '120');
    typeInto(s.q('pi-objective-f-purpose'), 'diversify losses');
    await s.render();
    expect(review.disabled).toBe(false);
    review.click();
    await s.render();
    expect(s.q('pi-objective-diff')!.textContent).toContain('evaluation.horizonTradingDays');
    typeInto(s.q('rs-reason'), 'Owner wants a longer horizon');
    await s.render();
    const confirm = s.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true); // the typed word is missing
    typeInto(s.q('typed-confirm'), 'CHANGE');
    await s.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await s.render();
    const put = s.http.expectOne((r) => r.method === 'PUT' && r.url === OBJ);
    expect(put.request.body.expectedVersion).toBe(2);
    expect(put.request.body.reason).toBe('Owner wants a longer horizon');
    expect(put.request.body.document.evaluation.horizonTradingDays).toBe(120);
    expect(put.request.body.document.purpose).toBe('diversify losses');
    put.flush(ok(piObjective({ version: 3, source: 'Person' })));
    await s.render();
    flushAll(piObjective({ version: 3 }));
    await s.render();
    expect(s.q('pi-objective-notice')!.textContent).toContain('version 3');
  });

  it('a stale version (-409) reloads and says the edit was not written; -11 stays in the dialog', async () => {
    s = setupPi(PiObjectivePageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    flushAll();
    await s.render();
    s.q('pi-objective-edit')!.click();
    await s.render();
    typeInto(s.q('pi-objective-f-mwc'), '1');
    await s.render();
    s.q('pi-objective-review')!.click();
    await s.render();
    typeInto(s.q('rs-reason'), 'Raise the bar a little');
    typeInto(s.q('typed-confirm'), 'CHANGE');
    await s.render();
    (s.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s.render();
    s.http.expectOne((r) => r.method === 'PUT').flush(refused('purpose is required', '-11'));
    await s.render();
    expect(s.q('rs-reason-error')!.textContent).toContain('purpose is required');
    (s.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'PUT')
      .flush(
        refused(
          'The objective changed since version 2 was read (now version 3); reload and retry.',
          '-409',
        ),
      );
    await s.render();
    flushAll(piObjective({ version: 3 }));
    await s.render();
    expect(s.q('pi-objective-notice')!.textContent).toContain('was not written');
    expect(s.q('rs-reason-dialog')).toBeNull();
  });

  it('a -202-approval is pending, not a failure', async () => {
    s = setupPi(PiObjectivePageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    flushAll();
    await s.render();
    s.q('pi-objective-edit')!.click();
    await s.render();
    typeInto(s.q('pi-objective-f-mwc'), '1');
    await s.render();
    s.q('pi-objective-review')!.click();
    await s.render();
    typeInto(s.q('rs-reason'), 'Needs a second person');
    typeInto(s.q('typed-confirm'), 'CHANGE');
    await s.render();
    (s.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'PUT')
      .flush(refused('Sent for approval.', '-202-approval'));
    await s.render();
    expect(s.q('pi-objective-notice')!.textContent).toContain('Sent for approval');
  });

  it('a push for this account reloads quietly', async () => {
    s = setupPi(PiObjectivePageComponent, { withActivity: true });
    flushAll();
    await s.render();
    s.activity.tickles.next({
      views: ['objective'],
      cause: 'push',
      event: { kind: 'objective.versioned', tradingAccountId: 8 },
    });
    s.http.expectNone(OBJ);
    s.activity.tickles.next({
      views: ['objective'],
      cause: 'push',
      event: { kind: 'objective.versioned', tradingAccountId: 7 },
    });
    flushAll(piObjective({ version: 4 }));
    await s.render();
    expect(s.q('pi-objective-version')!.textContent).toContain('v4');
  });
  it('the rule-set editor is offered only with portfolio.manage', async () => {
    s = setupPi(PiObjectivePageComponent);
    flushAll();
    await s.render();
    expect(s.q('pi-rules-edit')).toBeNull();
    teardown(s);
    s = setupPi(PiObjectivePageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    flushAll();
    await s.render();
    expect(s.q('pi-rules-edit')).not.toBeNull();
  });
});
