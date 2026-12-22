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
