import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiRulesEditorComponent, type RulesNotice } from './pi-rules-editor.component';
import { PI_URL, ok, piRuleSet, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const RULES = `${PI_URL}/accounts/7/rules`;

describe('PiRulesEditorComponent (PUT accounts/{id}/rules, portfolio.manage)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiRulesEditorComponent> | null = null;
  let notices: RulesNotice[] = [];
  afterEach(() => {
    teardown(s);
    s = null;
    notices = [];
  });

  async function open(current = piRuleSet()): Promise<void> {
    s = setupPi(PiRulesEditorComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
      inputs: { accountId: 7, current },
    });
    s.fixture.componentInstance.done.subscribe((n) => notices.push(n));
    await s.render();
    s.q('pi-rules-edit')!.click();
    await s.render();
  }

  async function confirm(reason: string, word = 'RULES'): Promise<void> {
    (s!.q('pi-rules-review') as HTMLButtonElement).click();
    await s!.render();
    typeInto(s!.q('rs-reason'), reason);
    typeInto(s!.q('typed-confirm'), word);
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
  }

  it('validates in place like the engine, diffs, asks a reason AND the typed word, sends the version read', async () => {
    await open();
    const review = s!.q('pi-rules-review') as HTMLButtonElement;
    expect(review.disabled).toBe(true); // nothing changed yet
    typeInto(s!.q('pi-rules-f-daily-pct'), '150');
    typeInto(s!.q('pi-rules-f-reset-time'), '25:00');
    await s!.render();
    const text = s!.el.textContent ?? '';
    expect(text).toContain('Max daily loss % must be in [0, 100].');
    expect(text).toContain('Daily reset time must be HH:mm.');
    expect(review.disabled).toBe(true);
    typeInto(s!.q('pi-rules-f-daily-pct'), '4');
    typeInto(s!.q('pi-rules-f-reset-time'), '22:00');
    await s!.render();
    expect(review.disabled).toBe(false);
    review.click();
    await s!.render();
    expect(s!.q('pi-rules-diff')!.textContent).toContain('maxDailyLossPct');
    expect(s!.q('pi-rules-diff')!.textContent).toContain('dailyReset.localTime');
    typeInto(s!.q('rs-reason'), 'Prop firm changed the daily loss');
    await s!.render();
    const go = s!.q('rs-reason-confirm') as HTMLButtonElement;
    expect(go.disabled).toBe(true); // the typed word is missing
    typeInto(s!.q('typed-confirm'), 'RULES');
    await s!.render();
    expect(go.disabled).toBe(false);
    go.click();
    await s!.render();
    const put = s!.http.expectOne((r) => r.method === 'PUT' && r.url === RULES);
    expect(put.request.body).toMatchObject({
      clockZoneId: 'America/New_York',
      reason: 'Prop firm changed the daily loss',
      expectedVersion: 1,
    });
    expect(put.request.body.rules.maxDailyLossPct).toBe(4);
    expect(put.request.body.rules.dailyReset.localTime).toBe('22:00');
    put.flush(ok(piRuleSet({ version: 2, source: 'Person' })));
    await s!.render();
    expect(notices).toEqual([{ tone: 'ok', text: 'Rule-set version 2 is in force.' }]);
    expect(s!.q('pi-rules-form')).toBeNull();
  });

  it('an empty field undeclares the rule; a derived-only rule set sends expectedVersion 0', async () => {
    await open(piRuleSet({ persisted: false, version: 1 }));
    typeInto(s!.q('pi-rules-f-total-pct'), '');
    await s!.render();
    await confirm('Not declared by the firm');
    const put = s!.http.expectOne((r) => r.method === 'PUT' && r.url === RULES);
    expect(put.request.body.rules.maxTotalLossPct).toBeNull();
    expect(put.request.body.expectedVersion).toBe(0);
    put.flush(ok(piRuleSet({ version: 2 })));
    await s!.render();
  });

  it('a stale version (-409) closes the editor and asks the host to reload; -202-approval is pending', async () => {
    await open();
    typeInto(s!.q('pi-rules-f-daily-pct'), '2');
    await s!.render();
    await confirm('Lower the daily loss');
    s!.http
      .expectOne((r) => r.method === 'PUT')
      .flush(
        refused(
          'The rule set changed since version 1 was read (now version 2); reload and retry.',
          '-409',
        ),
      );
    await s!.render();
    expect(notices[0].tone).toBe('warn');
    expect(notices[0].text).toContain('your edit was not written');

    s!.q('pi-rules-edit')!.click();
    await s!.render();
    typeInto(s!.q('pi-rules-f-daily-pct'), '2');
    await s!.render();
    await confirm('Lower the daily loss');
    s!.http
      .expectOne((r) => r.method === 'PUT')
      .flush(refused('Sent for approval', '-202-approval'));
    await s!.render();
    expect(notices[1]).toEqual({ tone: 'warn', text: 'Sent for approval' });
  });

  it('-11 stays in the dialog in the engine’s words; a 400 lists its field errors', async () => {
    await open();
    typeInto(s!.q('pi-rules-f-daily-pct'), '2');
    await s!.render();
    await confirm('Lower the daily loss');
    s!.http
      .expectOne((r) => r.method === 'PUT')
      .flush(refused("clockZoneId 'X' is not a known time zone", '-11'));
    await s!.render();
    expect(s!.q('rs-reason-error')!.textContent).toContain('is not a known time zone');
    expect(notices).toEqual([]);
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    s!.http
      .expectOne((r) => r.method === 'PUT')
      .flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { '$.rules.maxDailyLossPct': ['The JSON value could not be converted.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await s!.render();
    expect(s!.q('rs-reason-error')!.textContent).toContain(
      'rules.maxDailyLossPct: The JSON value could not be converted.',
    );
  });

  it('trading windows and trailing loss are edited in place', async () => {
    await open();
    s!.q('pi-rules-add-window')!.click();
    (s!.q('pi-rules-f-trailing') as HTMLInputElement).click();
    await s!.render();
    expect(s!.q('pi-rules-window-0')).not.toBeNull();
    expect(s!.q('pi-rules-f-trailing-pct')).not.toBeNull();
    await confirm('Window and trailing loss');
    const put = s!.http.expectOne((r) => r.method === 'PUT');
    expect(put.request.body.rules.tradingWindows).toEqual([
      { day: null, fromLocal: '00:00', toLocal: '23:59' },
    ]);
    expect(put.request.body.rules.trailingLoss).toEqual({
      pct: 10,
      basis: 'Equity',
      mode: 'Trailing',
    });
    put.flush(ok(piRuleSet({ version: 2 })));
    await s!.render();
  });
});
