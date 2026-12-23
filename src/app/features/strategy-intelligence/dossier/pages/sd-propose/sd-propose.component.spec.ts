import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { SdProposePageComponent } from './sd-propose.component';
import {
  SD_URL,
  sdRefusedRehabilitation,
  sdRehabilitation,
  sdRetirement,
} from '../../testing/dossier-fixtures';

const API = 'http://test/api/v1/lascodia-trading-engine';

const dialogButton = (el: HTMLElement, text: string) =>
  [...el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

describe('SdProposePageComponent (POST rehabilitations, smx.manage)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<SdProposePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(): Promise<void> {
    s = setupPi(SdProposePageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      query: { retirementId: '501' },
    });
    s.http.expectOne(`${SD_URL}/retirements/501`).flush(ok(sdRetirement()));
    await s.render();
  }

  async function fillAndConfirm(): Promise<void> {
    typeInto(
      s!.q('sd-p-premise'),
      'Gate the compression entry on the London session only, where it held.',
    );
    (s!.q('sd-p-change-Scope') as HTMLInputElement).click();
    await s!.render();
    (s!.q('sd-p-review-btn') as HTMLButtonElement).click();
    await s!.render();
    const go = dialogButton(s!.el, 'Propose');
    expect(go.disabled).toBe(true); // the typed word is missing
    typeInto(s!.el.ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'PROPOSE');
    await s!.render();
    expect(go.disabled).toBe(false);
    go.click();
    await s!.render();
  }

  it('says it creates a NEW paused draft; validated in place; confirmed with PROPOSE; the exact body', async () => {
    await open();
    expect(s!.q('sd-p-new-draft')!.textContent).toContain('never reactivates');
    expect(s!.q('sd-p-review')!.textContent).toContain('Mechanism failed');
    (s!.q('sd-p-review-btn') as HTMLButtonElement).click();
    await s!.render();
    expect(s!.el.textContent).toContain('State the new premise in at least 30 characters.');
    await fillAndConfirm();
    const post = s!.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SD_URL}/rehabilitations`,
    );
    expect(post.request.body).toMatchObject({
      retirementRecordId: 501,
      premiseChanges: ['Scope'],
      candidate: null,
      reconstructionBacktestRunId: null,
    });
    expect(post.request.body.idempotencyKey).toMatch(/^rehab-501-/);
    post.flush(
      ok(
        sdRehabilitation(),
        'Candidate strategy #77 created (Draft, Paused): the full gate stack decides.',
      ),
    );
    await s!.render();
    expect(s!.q('sd-p-notice')!.textContent).toContain('Draft, Paused');
    expect(s!.q('sd-p-outcome')!.querySelector('a[href="/strategies/77"]')).not.toBeNull();
  });

  it('a refusal (-11) is shown with every eligibility check the engine recorded', async () => {
    await open();
    await fillAndConfirm();
    s!.http
      .expectOne((r) => r.method === 'POST')
      .flush({
        status: false,
        responseCode: '-11',
        message: 'An identical configuration is a reactivation.',
        data: sdRefusedRehabilitation(),
      });
    await s!.render();
    expect(s!.q('sd-p-notice')!.className).toContain('notice--info'); // a refusal is a result, never red
    expect(s!.q('sd-p-notice')!.textContent).toContain('reactivation');
    expect(s!.q('sd-elig-changes-what-trades')!.textContent).toContain('Failed');
  });

  it('pickers: the account comes from trading-account/list, the runs from backtest/list of the retired strategy; the body is the ids', async () => {
    s = setupPi(SdProposePageComponent, {
      permissions: ['smx.read', 'smx.manage', 'accounts.read', 'strategies.read'],
      query: { retirementId: '501' },
    });
    s.http.expectOne(`${SD_URL}/retirements/501`).flush(ok(sdRetirement()));
    await s.render();
    (s.q('sd-p-change-AccountContext') as HTMLInputElement).click();
    (s.q('sd-p-change-CorrectedData') as HTMLInputElement).click();
    await s.render();

    const acct = s.q('sd-p-account') as HTMLInputElement;
    expect(acct.getAttribute('role')).toBe('combobox');
    acct.dispatchEvent(new Event('focus'));
    await s.render();
    const list = s.http.expectOne((r) => r.url === `${API}/trading-account/list`);
    expect(list.request.method).toBe('POST');
    list.flush(
      ok({
        data: [
          {
            id: 7,
            accountName: 'Exness Real9',
            accountId: '5551',
            brokerName: 'Exness',
            accountType: 'Real',
            currency: 'USD',
          },
          {
            id: 9,
            accountName: 'Trial9',
            accountId: '5552',
            brokerName: 'Exness',
            accountType: 'Demo',
            currency: 'USD',
          },
        ],
        pager: {
          totalItemCount: 2,
          currentPage: 1,
          itemCountPerPage: 200,
          pageNo: 1,
          pageSize: 200,
          filter: null,
        },
      }),
    );
    await s.render();
    typeInto(acct, 'trial');
    await s.render();
    expect(s.q('sd-p-account-option-7')).toBeNull();
    s.q('sd-p-account-option-9')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await s.render();
    expect(acct.value).toBe('9');
    expect(s.q('sd-p-account-note')!.textContent).toContain('Trial9 · #9');

    const recon = s.q('sd-p-recon') as HTMLInputElement;
    recon.dispatchEvent(new Event('focus'));
    await s.render();
    const runs = s.http.expectOne((r) => r.url === `${API}/backtest/list`);
    expect(runs.request.body.filter).toEqual({ strategyId: sdRetirement().strategyId });
    expect(runs.request.body.sortDirection).toBe('desc');
    runs.flush(
      ok({
        data: [
          {
            id: 880,
            strategyId: sdRetirement().strategyId,
            symbol: 'EURUSD',
            timeframe: 'H1',
            fromDate: '2026-01-01T00:00:00Z',
            toDate: '2026-06-30T00:00:00Z',
            status: 'Completed',
          },
        ],
        pager: {
          totalItemCount: 1,
          currentPage: 1,
          itemCountPerPage: 50,
          pageNo: 1,
          pageSize: 50,
          filter: null,
        },
      }),
    );
    await s.render();
    recon.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await s.render();
    recon.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await s.render();
    expect(recon.value).toBe('880');

    await fillAndConfirm();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SD_URL}/rehabilitations`,
    );
    expect(post.request.body.tradingAccountId).toBe(9);
    expect(post.request.body.reconstructionBacktestRunId).toBe(880);
    post.flush(ok(sdRehabilitation()));
    await s.render();
  });

  it('a picker without its permission names it and stays a typed-id box (no read is made)', async () => {
    await open();
    (s!.q('sd-p-change-AccountContext') as HTMLInputElement).click();
    await s!.render();
    const acct = s!.q('sd-p-account') as HTMLInputElement;
    acct.dispatchEvent(new Event('focus'));
    await s!.render();
    expect(s!.q('sd-p-account-note')!.textContent).toContain('accounts.read');
    typeInto(acct, '7');
    await s!.render();
    s!.http.expectNone((r) => r.url.includes('/trading-account/list'));
    await fillAndConfirm();
    const post = s!.http.expectOne((r) => r.method === 'POST');
    expect(post.request.body.tradingAccountId).toBe(7);
    post.flush(ok(sdRehabilitation()));
    await s!.render();
  });

  it('a failed list read shows the engine’s words and Retry, never an empty list', async () => {
    s = setupPi(SdProposePageComponent, {
      permissions: ['smx.read', 'smx.manage', 'accounts.read'],
      query: { retirementId: '501' },
    });
    s.http.expectOne(`${SD_URL}/retirements/501`).flush(ok(sdRetirement()));
    await s.render();
    (s.q('sd-p-change-AccountContext') as HTMLInputElement).click();
    await s.render();
    (s.q('sd-p-account') as HTMLInputElement).dispatchEvent(new Event('focus'));
    await s.render();
    s.http
      .expectOne((r) => r.url === `${API}/trading-account/list`)
      .flush({
        status: false,
        responseCode: '-11',
        message: 'Account directory unavailable.',
        data: null,
      });
    await s.render();
    const note = s.q('sd-p-account-note')!;
    expect(note.textContent).toContain('Account directory unavailable.');
    expect(note.textContent).toContain('type the id instead');
    expect(note.querySelector('button')!.textContent).toContain('Retry');
    expect(s.el.textContent).not.toContain('No trading accounts you can see');
  });

  it('script, regime and session overrides are sent as the engine reads them (null inherits, {} removes)', async () => {
    await open();
    (s!.q('sd-p-script-replace') as HTMLInputElement).click();
    await s!.render();
    typeInto(s!.q('sd-p-script-source'), '//@version=6\nstrategy("London only")');
    typeInto(s!.q('sd-p-script-inputs'), '{"len": 14}');
    (s!.q('sd-p-regime-remove') as HTMLInputElement).click();
    await s!.render();
    expect(s!.q('sd-p-regime')!.textContent).toContain('trades in every regime');
    await fillAndConfirm();
    const post = s!.http.expectOne((r) => r.method === 'POST');
    expect(post.request.body.candidate).toEqual({
      symbol: null,
      timeframe: null,
      parametersJson: null,
      scriptSource: '//@version=6\nstrategy("London only")',
      scriptInputsJson: '{"len": 14}',
      regimeGateJson: '{}',
      sessionFilterJson: null,
    });
    post.flush(ok(sdRehabilitation()));
    await s!.render();
  });

  it('a replaced session filter that the engine would refuse blocks the proposal with its reason', async () => {
    await open();
    (s!.q('sd-p-session-replace') as HTMLInputElement).click();
    await s!.render();
    expect(s!.q('sd-p-session-editor')).not.toBeNull();
    s!.fixture.componentInstance.draft.sessionFilterJson = '{"sessionStartUtc": "08:00"}';
    s!.fixture.componentInstance.edited();
    await s!.render();
    expect(s!.q('sd-p-problems')!.textContent).toContain(
      'A session window needs both sessionStartUtc and sessionEndUtc.',
    );
    expect(s!.q('sd-p-blocked')!.textContent).toContain('Complete the checklist');
  });

  it('a 400 lists its field errors; without smx.manage there is no form', async () => {
    await open();
    await fillAndConfirm();
    s!.http
      .expectOne((r) => r.method === 'POST')
      .flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { Premise: ['too short'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await s!.render();
    expect(s!.q('sd-p-notice')!.textContent).toContain('Premise: too short');
    teardown(s);
    s = setupPi(SdProposePageComponent, { permissions: ['smx.read'] });
    await s.render();
    expect(s.q('sd-p-forbidden')).not.toBeNull();
    expect(s.q('sd-p-form')).toBeNull();
  });
});
