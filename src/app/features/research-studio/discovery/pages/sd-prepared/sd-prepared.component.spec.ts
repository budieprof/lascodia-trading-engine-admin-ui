import type { TestRequest } from '@angular/common/http/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { NO_RETRY } from '@core/api/retry.interceptor';
import { SKIP_SESSION_HANDLING } from '@core/auth/http-context';
import { ok, paged, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { sha256HexOfBytes } from '@features/scripting/shared/sha256';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { UNKNOWN_OUTCOME, type JsonObject } from '../../model/sd-prepared';
import { SD_URL, sdSettingsOn } from '../../testing/sd-fixtures';
import {
  commissionBody,
  designBody,
  designFacts,
  designRow,
  grantBody,
  grantRow,
  mandateRow,
  policyBody,
  policyRow,
  policySwitched,
  questionRow,
} from '../../testing/sd-prepared-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdPreparedPageComponent } from './sd-prepared.component';

const GRANTS = `${SD_URL}/confirmation-grants`;
const CAMPAIGNS = `${SD_URL}/campaigns`;
const RI = SD_URL.replace('strategy-discovery', 'research-intelligence');
const RIGHTS = [
  'sd.read',
  'sd.campaign',
  'intel.admin',
  'intel.read',
  'intel.register',
  'intel.mandate',
];

type S = SdSetup<SdPreparedPageComponent>;
let s: S | null = null;

const path = (r: TestRequest) => r.request.urlWithParams;
const get = (test: (url: string) => boolean) =>
  s!.http.match((r) => r.method === 'GET' && test(r.urlWithParams));
const posts = () => s!.http.match((r) => r.method !== 'GET');
const text = (id: string) => s!.q(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const press = () => s!.q('sd-p-press') as HTMLButtonElement | null;
const box = () => s!.q('sd-p-compared') as HTMLInputElement;

async function open(
  o: { permissions?: string[]; grants?: ReturnType<typeof grantRow>[]; noGrants?: boolean } = {},
): Promise<void> {
  s = setupSd(SdPreparedPageComponent, { permissions: o.permissions ?? RIGHTS });
  // The shared context reads the switches only when a page asks for it; this page reads them itself.
  await list(o);
}

async function list(
  o: { grants?: ReturnType<typeof grantRow>[]; noGrants?: boolean } = {},
): Promise<void> {
  for (const r of get((u) => u.startsWith(GRANTS) && !u.includes('mandateId='))) {
    if (o.noGrants) r.flush('', { status: 404, statusText: 'Not Found' });
    else r.flush(ok(paged(o.grants ?? [])));
  }
  await s!.render();
}

/** Chooses a file the way a browser does, and waits until it was read. */
async function choose(content: string | Uint8Array, name = 'made-up.json'): Promise<void> {
  const input = s!.q('sd-p-choose') as HTMLInputElement;
  const file = new File([content as BlobPart], name);
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  for (let i = 0; i < 50 && !s!.fixture.componentInstance.file(); i++)
    await new Promise((r) => setTimeout(r, 5));
  expect(s!.fixture.componentInstance.file(), 'the file was read').not.toBeNull();
  await s!.render();
}

interface Answers {
  grants?: ReturnType<typeof grantRow>[];
  designs?: ReturnType<typeof designRow>[];
  grant?: ReturnType<typeof grantRow>;
  paused?: boolean;
  policy?: Record<string, unknown>;
  /** Part of an address whose read fails. */
  fail?: string;
}

/** Answers every read a loaded file asks for. */
async function facts(a: Answers = {}): Promise<void> {
  for (const r of get(() => true)) {
    const u = path(r);
    if (a.fail && u.includes(a.fail)) {
      r.flush(refused('made-up failure', '-11'), { status: 400, statusText: 'Bad Request' });
    } else if (u.includes('/questions/')) r.flush(ok(questionRow));
    else if (u.endsWith('/policy')) r.flush(ok(a.policy ?? policyRow()));
    else if (u.includes('/mandates/')) r.flush(ok(mandateRow));
    else if (u.includes('/designs/list')) r.flush(ok(paged(a.designs ?? [])));
    else if (u.includes('/designs/')) r.flush(ok(designFacts()));
    else if (u.endsWith('/settings')) r.flush(ok(sdSettingsOn({ paused: a.paused ?? false })));
    else if (/confirmation-grants\/\d+$/.test(u)) r.flush(ok(a.grant ?? grantRow()));
    else r.flush(ok(paged(a.grants ?? [])));
  }
  await s!.render();
}

async function tick(): Promise<void> {
  box().click();
  await s!.render();
}

async function loaded(body: JsonObject | string, a: Answers = {}): Promise<void> {
  await choose(typeof body === 'string' ? body : JSON.stringify(body));
  await facts(a);
}

/** Loads, ticks and presses; gives the single write. */
async function sent(body: JsonObject | string, a: Answers = {}): Promise<TestRequest> {
  await loaded(body, a);
  await tick();
  press()!.click();
  await s!.render();
  const all = posts();
  expect(all).toHaveLength(1);
  return all[0];
}

beforeAll(async () => {
  await resolveJitResources();
});
afterEach(() => {
  const x = s;
  s = null;
  teardownSd(x);
});

describe('prepared request page', () => {
  it('sends the file byte for byte, and the bytes hash to the value shown', async () => {
    await open();
    // Unusual spaces, 1.0, an escape, letters beyond ASCII and another field order.
    const { mandateId, ...rest } = grantBody((b) => (b.evidence.recall.reference = 'Ü€日本 😀'));
    const file = ` {\r\n\t"mandateId" :  ${mandateId},${JSON.stringify(rest).slice(1)} \n`.replace(
      'made-up run A',
      'made-up \\u0041',
    );
    const r = await sent(file);
    expect(r.request.url).toBe(GRANTS);
    expect(r.request.body).toBe(file);
    const wire = new TextEncoder().encode(r.request.serializeBody() as string);
    expect(s!.q('sd-p-hash')!.textContent!.replace(/\s/g, '')).toBe(sha256HexOfBytes(wire));
    expect(r.request.headers.get('Content-Type')).toBe('application/json');
    r.flush(ok(12));
    await s!.render();
    await list();
    expect(text('sd-p-outcome')).toContain('Permission 12 was given.');
    const code = sha256HexOfBytes(wire).match(/.{4}/g)!.join(' ');
    expect(text('sd-p-outcome')).toContain(`Check code of the file: ${code}`);
  });

  it('keeps a number written as 1.0', async () => {
    await open();
    const file = JSON.stringify(commissionBody()).replace(
      '"controlShare":0.15',
      '"controlShare":1.0',
    );
    expect(file).toContain('1.0');
    const r = await sent(file);
    expect(r.request.url).toBe(CAMPAIGNS);
    expect(r.request.body).toBe(file);
    r.flush(ok({ campaignId: 34, created: true, refusal: null, warning: 'made-up warning' }));
    await s!.render();
    await list();
    expect(text('sd-p-outcome')).toContain('Campaign 34 was created and starts by itself.');
    expect(text('sd-p-outcome')).toContain('made-up warning');
  });

  it('loading sends nothing; the box is not ticked; no value of the request can be changed', async () => {
    await open();
    await loaded(grantBody());
    expect(posts()).toHaveLength(0);
    expect(box().checked).toBe(false);
    expect(press()!.disabled).toBe(true);
    const inputs = [...s!.el.querySelectorAll('input, textarea, select, [contenteditable]')];
    expect(inputs.map((i) => (i as HTMLInputElement).type).sort()).toEqual(['checkbox', 'file']);
    expect(text('sd-p-who')).toContain('Test User, test@example.com');
    expect(text('sd-p-who')).toContain('House (the platform’s own organisation)');
    await tick();
    expect(press()!.disabled).toBe(false);
  });

  it.each<[string, string | Uint8Array, string]>([
    ['not UTF-8', new Uint8Array([0x7b, 0xff, 0x7d]), 'cannot be read safely'],
    ['a byte-order mark', '\uFEFF{}', 'cannot be read safely'],
    ['a repeated name', '{"evidence":{},"evidence":{}}', 'cannot be read safely'],
    ['another kind', '{"a":1}', 'does not know this kind'],
    [
      'an unknown field deep inside',
      JSON.stringify(commissionBody((b) => (b.selectionRule.finalist.madeUp = 1))),
      'does not know: selectionRule.finalist.madeUp',
    ],
    [
      'no grant',
      JSON.stringify(commissionBody((b) => delete b.confirmationGrantId)),
      'names no one-time permission',
    ],
    [
      'no fill path',
      JSON.stringify(commissionBody((b) => delete b.fillPath)),
      'does not say how trades are to be filled (h1-only)',
    ],
    [
      'a parent strategy',
      JSON.stringify(commissionBody((b) => (b.parentStrategyId = 3))),
      'does not start such a campaign',
    ],
    [
      'an expired grant',
      JSON.stringify(grantBody((b) => (b.expiresAtUtc = '2001-01-01T00:00:00Z'))),
      'would already have expired',
    ],
    [
      'a design without its authors',
      JSON.stringify(designBody((b) => (b.design.title = 'Made-up'))),
      'does not say who drafted it',
    ],
    [
      'a switch with another setting in it',
      JSON.stringify(policyBody((b) => (b.maxLevel = 'L4'))),
      'does not know: maxLevel',
    ],
  ])('refuses %s: no button and nothing is sent', async (_name, content, words) => {
    await open();
    await choose(content);
    expect(text('sd-p-refusal')).toContain(words);
    expect(press()).toBeNull();
    expect(get(() => true)).toHaveLength(0);
    expect(posts()).toHaveLength(0);
  });

  it('a design needs the right to record one', async () => {
    await open({ permissions: RIGHTS.filter((k) => k !== 'intel.register') });
    await choose(JSON.stringify(designBody()));
    expect(text('sd-p-refusal')).toContain('may not record a design');
    expect(press()).toBeNull();
  });

  it('a switch needs the right to change the research settings', async () => {
    await open({ permissions: RIGHTS.filter((k) => k !== 'intel.mandate') });
    await choose(JSON.stringify(policyBody()));
    expect(text('sd-p-refusal')).toContain('may not change the research settings');
    expect(press()).toBeNull();
  });

  it('switches research on with one PUT, then reads every other setting back', async () => {
    await open({ noGrants: true });
    const file = ` ${JSON.stringify(policyBody())}\n`;
    const r = await sent(file);
    expect(r.request.method).toBe('PUT');
    expect(r.request.url).toBe(`${RI}/policy`);
    expect(r.request.body).toBe(file);
    expect(r.request.context.get(NO_RETRY)).toBe(true);
    r.flush(ok(policySwitched()));
    await s!.render();
    expect(text('sd-p-outcome')).toContain('AI research is now on.');
    expect(text('sd-p-readback')).toBe('Reading the settings again…');
    await facts({ policy: policySwitched() });
    expect(text('sd-p-readback')).toContain('All 8 other values are the same as before.');
    expect(s!.q('sd-p-outcome')!.className).toContain('notice--ok');
    expect(press()!.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it('a switch after which another setting differs is shown as a problem', async () => {
    await open();
    (await sent(policyBody())).flush(ok(policySwitched()));
    await s!.render();
    await facts({ policy: policySwitched({ mandateMaxTrials: 78 }) });
    expect(text('sd-p-readback')).toContain('mandateMaxTrials was 77 and is now 78.');
    expect(s!.q('sd-p-outcome')!.className).toContain('notice--bad');
  });

  it('a switch stays off at a level that is not the lowest, and for an older version', async () => {
    await open();
    await loaded(policyBody(), { policy: policyRow({}, { maxLevel: 'L1' }) });
    await tick();
    expect(text('sd-p-blocked')).toContain('The level set today is L1, not the lowest');
    expect(text('sd-p-summary')).not.toContain('They cannot start work on their own');
    expect(press()!.disabled).toBe(true);
    await loaded(policyBody(), { policy: policyRow({ version: 6 }) });
    await tick();
    expect(text('sd-p-blocked')).toContain('Ask for a new file.');
    expect(press()!.disabled).toBe(true);
  });

  it('a switch with no answer is unknown, and the state is read', async () => {
    await open();
    (await sent(policyBody())).error(new ProgressEvent('error'));
    await s!.render();
    await facts();
    expect(text('sd-p-outcome')).toContain(UNKNOWN_OUTCOME);
    expect(text('sd-p-aftermath')).toContain('AI research is still off');
    expect(s!.q('sd-p-readback')).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it('two presses send one request, and it cannot be sent again in any other way', async () => {
    await open();
    await loaded(grantBody());
    await tick();
    const button = press()!;
    button.click();
    button.click();
    s!.fixture.componentInstance.send();
    await s!.render();
    const all = posts();
    expect(all).toHaveLength(1);
    expect(press()!.disabled).toBe(true);
    // The paths that would send a write a second time are switched off for it.
    expect(all[0].request.context.get(NO_RETRY)).toBe(true);
    expect(all[0].request.context.get(SKIP_SESSION_HANDLING)).toBe(true);
    expect(all[0].request.headers.get('X-Skip-Auth-Retry')).toBe('1');
    all[0].flush(ok(12));
    await s!.render();
    await list();
    expect(press()!.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it('leaving the page does not cut a request that is on its way', async () => {
    await open();
    const r = await sent(grantBody());
    s!.fixture.destroy();
    expect(r.cancelled).toBe(false);
    r.flush(ok(12));
  });

  it.each<[string, (r: TestRequest) => void]>([
    ['503', (r) => r.flush('<b>x</b>', { status: 503, statusText: 'Unavailable' })],
    ['524', (r) => r.flush(null, { status: 524, statusText: 'Timeout' })],
    ['a lost connection', (r) => r.error(new ProgressEvent('timeout'))],
  ])('%s: the outcome is unknown, the list is read, nothing is sent again', async (_n, answer) => {
    await open();
    answer(await sent(grantBody()));
    await s!.render();
    expect(text('sd-p-outcome')).toContain(UNKNOWN_OUTCOME);
    expect(text('sd-p-outcome')).not.toContain('refused');
    await facts({ grants: [grantRow({ grantId: 13 })] });
    expect(text('sd-p-aftermath')).toContain('permission 13');
    expect(press()!.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it('one button opens the file chooser and never says that no file is chosen', async () => {
    await open();
    const pick = () => s!.q('sd-p-pick') as HTMLButtonElement;
    const input = s!.q('sd-p-choose') as HTMLInputElement;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    expect(input.hidden).toBe(true);
    expect(pick().textContent!.trim()).toBe('Choose the file');
    pick().click();
    expect(opened).toHaveBeenCalledOnce();
    await loaded(grantBody());
    expect(pick().textContent!.trim()).toBe('Choose another file');
    expect(text('sd-p-name')).toContain('made-up.json');
    // Empty again, so the browser reports a change for the same file too.
    expect(input.value).toBe('');
  });

  it('loading the same file again after an unknown outcome checks the list first', async () => {
    await open();
    (await sent(grantBody())).error(new ProgressEvent('error'));
    await s!.render();
    await facts();
    // An entry is there: off.
    await loaded(grantBody(), { grants: [grantRow()] });
    await tick();
    expect(text('sd-p-blocked')).toContain('Permission 12 for this work order is already open.');
    expect(press()!.disabled).toBe(true);
    // The list cannot be read: off.
    await loaded(grantBody(), { fail: 'confirmation-grants' });
    await tick();
    expect(text('sd-p-blocked')).toContain('Could not read the list of permissions.');
    expect(press()!.disabled).toBe(true);
    // No entry: the person may press.
    await loaded(grantBody());
    expect(box().checked).toBe(false);
    await tick();
    expect(press()!.disabled).toBe(false);
    expect(posts()).toHaveLength(0);
  });

  it('shows a refusal in the engine’s words, as text and never as HTML', async () => {
    await open();
    const r = await sent(grantBody());
    r.flush(refused('<img src=x onerror=alert(1)> made-up', '-403'), {
      status: 403,
      statusText: 'Forbidden',
    });
    await s!.render();
    await list();
    expect(text('sd-p-outcome')).toContain('The engine refused. Nothing was created.');
    expect(text('sd-p-outcome')).toContain('Sign in as yourself and try again.');
    expect(text('sd-p-engine')).toBe('<img src=x onerror=alert(1)> made-up');
    expect(s!.el.querySelector('img')).toBeNull();
  });

  it('shows the file’s own texts as text too', async () => {
    await open();
    await loaded(designBody((b) => (b.design.mechanism = '<b>made-up</b>')));
    expect(text('sd-p-summary')).toContain('<b>made-up</b>');
    expect(s!.q('sd-p-summary')!.querySelector('b')).toBeNull();
    expect(s!.q('sd-p-text')!.querySelector('b')).toBeNull();
  });

  it('records a design: state, checks as returned, and no way on to a campaign', async () => {
    await open();
    const r = await sent(designBody());
    expect(r.request.url).toBe(`${RI}/designs`);
    r.flush(
      ok({
        summary: { id: 81, status: 'Waiting', statusReason: 'made-up reason' },
        checks: [{ key: 'agent-review', passed: false, detail: 'not performed: made-up' }],
      }),
    );
    await s!.render();
    const said = text('sd-p-outcome')!;
    expect(said).toContain('Design 81 was recorded.');
    expect(said).toContain('This is a problem');
    expect(said).toContain('made-up reason');
    expect(said).toContain('Not passed: not performed: made-up');
    expect(s!.q('sd-p-outcome')!.className).toContain('notice--bad');
    expect(s!.q('sd-p-outcome')!.querySelector('a, button')).toBeNull();
  });

  it('a campaign: paused keeps the button off until the state was read again', async () => {
    await open();
    await loaded(commissionBody(), { paused: true });
    await tick();
    expect(text('sd-p-blocked')).toContain(
      'Discovery is paused. The pause is lifted as the last step.',
    );
    expect(press()!.disabled).toBe(true);
    s!.q('sd-p-check')!.click();
    await facts();
    expect(s!.q('sd-p-blocked')).toBeNull();
    expect(press()!.disabled).toBe(false);
  });

  it('a campaign: a failed read or a grant that is held keeps the button off', async () => {
    await open();
    await loaded(commissionBody(), { fail: '/mandates/' });
    await tick();
    expect(text('sd-p-blocked')).toContain('The engine says: made-up failure');
    expect(press()!.disabled).toBe(true);
    await loaded(commissionBody(), { grant: grantRow({ status: 'Held', heldCampaignId: 34 }) });
    await tick();
    expect(text('sd-p-blocked')).toContain('Campaign 34 already holds permission 12.');
    expect(press()!.disabled).toBe(true);
  });

  it('an engine without grants: said so, no button for a grant or a campaign, a design still goes', async () => {
    await open({ noGrants: true });
    expect(text('sd-p-grants-unknown')).toBe('This engine cannot give one-time permissions yet.');
    for (const body of [grantBody(), commissionBody()]) {
      await loaded(body);
      expect(text('sd-p-no-grants')).toContain('cannot give one-time permissions yet');
      expect(press()).toBeNull();
      expect(s!.q('sd-p-compared')).toBeNull();
    }
    await loaded(designBody());
    await tick();
    expect(press()!.disabled).toBe(false);
    expect(posts()).toHaveLength(0);
  });

  it('revoke asks once more, needs a reason and sends one request', async () => {
    await open({ grants: [grantRow(), grantRow({ grantId: 11, status: 'Revoked' })] });
    expect(s!.q('sd-p-grant-11')).toBeNull();
    s!.q('sd-p-revoke-12')!.click();
    await s!.render();
    expect(posts()).toHaveLength(0);
    expect(text('sd-p-revoke-ask')).toContain('This cannot be undone.');
    const yes = () => s!.q('sd-p-revoke-yes') as HTMLButtonElement;
    expect(yes().disabled).toBe(true);
    typeInto(s!.q('sd-p-reason'), 'made-up reason');
    await s!.render();
    const button = yes();
    button.click();
    button.click();
    await s!.render();
    const all = posts();
    expect(all).toHaveLength(1);
    expect(all[0].request.url).toBe(`${GRANTS}/12/revoke`);
    expect(all[0].request.body).toBe('{"reason":"made-up reason"}');
    all[0].flush(ok(true));
    await s!.render();
    await list();
    expect(text('sd-p-revoke-outcome')).toContain('Permission 12 was withdrawn.');
    expect(text('sd-p-grants')).toContain('There is no open permission.');
  });

  it('a revoke with no answer is unknown, and Withdraw stays off until the list was read', async () => {
    await open({ grants: [grantRow()] });
    s!.q('sd-p-revoke-12')!.click();
    await s!.render();
    typeInto(s!.q('sd-p-reason'), 'made-up reason');
    await s!.render();
    s!.q('sd-p-revoke-yes')!.click();
    posts()[0].error(new ProgressEvent('error'));
    await s!.render();
    expect(text('sd-p-revoke-outcome')).toContain(UNKNOWN_OUTCOME);
    expect((s!.q('sd-p-revoke-12') as HTMLButtonElement).disabled).toBe(true);
    s!.q('sd-p-reread')!.click();
    await list({ grants: [grantRow()] });
    expect((s!.q('sd-p-revoke-12') as HTMLButtonElement).disabled).toBe(false);
  });
});
