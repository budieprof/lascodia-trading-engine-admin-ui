import { expectTableFocus } from '../../../testing/table-focus';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';

import {
  SD_URL,
  sdAllowance,
  sdCampaignSummary,
  sdSettings,
  sdSettingsOff,
  sdSettingsOn,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { REGIME_LABELS_LIVE_FLAG, confirmationOn } from '../../model/sd-logic';
import { SdStartPageComponent } from './sd-start.component';

const dialogButton = (el: HTMLElement, text: string) =>
  [...el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

const SPACE = {
  schema: 'sd-space/1',
  symbol: 'USDCAD',
  chartTimeframe: 'H1',
  side: 'Both',
  locks: [],
  allowed: { Exit: ['exit.time@1'] },
  methods: ['Random'],
  caps: {
    maxAttempts: 100,
    maxPerFamily: 60,
    maxFamilies: 4,
    maxChallenges: 4,
    maxFinalists: 1,
    maxComputeSeconds: 3600,
    maxElapsedHours: 12,
    controlShare: 0.15,
    unrelatedShare: 0.1,
  },
  folds: { scheme: 'time-ordered', count: 5, embargoPct: 10 },
  seedSchedule: { algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' },
};

const inDialog = (el: HTMLElement, id: string) =>
  el.ownerDocument.querySelector<HTMLInputElement>(`.dialog [data-testid="${id}"]`);

/** Fills a valid "Discover" commission and opens its dialog. */
async function openCommission(s: SdSetup<SdStartPageComponent>) {
  s.q('sd-start-open-Discover')!.click();
  await s.render();
  typeInto(s.q('sd-c-question'), '41');
  typeInto(s.q('sd-c-design'), '12');
  typeInto(s.q('sd-c-mandate'), '5');
  typeInto(s.q('sd-c-space'), JSON.stringify(SPACE));
  await s.render();
  expect(s.q('sd-c-problems')).toBeNull();
  s.q('sd-c-submit')!.click();
  await s.render();
}

function flushReads(
  s: SdSetup<SdStartPageComponent>,
  settings = sdSettingsOff(),
  campaigns = [sdCampaignSummary()],
) {
  s.http.expectOne(`${SD_URL}/settings`).flush(ok(settings));
  s.http.expectOne(`${SD_URL}/allowance`).flush(ok(sdAllowance()));
  s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/campaigns`)).flush(ok(paged(campaigns)));
}

describe('SdStartPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdStartPageComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('lets the keyboard reach the compute allowance', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read'] });
    flushReads(s);
    await s.render();
    expectTableFocus(s.q('sd-allowance-today')!.closest('table'), 'Compute allowance');
  });

  it('leads with module-off (everything ships off), lists every switch, and says confirmation needs capture', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read'] });
    flushReads(s);
    await s.render();
    expect(s.q('sd-module-off')!.textContent).toContain('switched off');
    expect(s.q('sd-module-state')!.textContent).toContain('Switched off');
    expect(s.q('sd-switch-enabled')!.textContent).toContain('StrategyDiscoveryOptions:Enabled');
    expect(s.q('sd-switch-enabled')!.textContent).toContain('StrategyDiscovery:Enabled');
    expect(s.q('sd-switch-effective-builderEnabled')!.textContent).toContain('off on the platform');
    expect(s.q('sd-switch-capture')!.textContent).toContain('Off');
    // No sd.campaign, campaigns off: commissioning says why; no switch editor without sd.admin.
    expect(s.q('sd-commission-blocked')!.textContent).toContain('sd.campaign');
    expect(s.q('sd-switch-save')).toBeNull();
    // Without intel.read the history budget names the key.
    expect(s.q('sd-history')!.textContent).toContain('intel.read');
  });

  it('a failed settings read is an error with Retry — never "off" and never empty', async () => {
    s = setupSd(SdStartPageComponent);
    s.http
      .expectOne(`${SD_URL}/settings`)
      .flush(refused('db down', '-500'), { status: 500, statusText: 'x' });
    s.http.expectOne(`${SD_URL}/allowance`).flush(ok(sdAllowance()));
    s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/campaigns`)).flush(ok(paged([])));
    await s.render();
    expect(s.q('sd-module-off')).toBeNull();
    expect(s.el.querySelector('[data-testid="rs-panel-error"]')).not.toBeNull();
  });

  it('commission: an ambiguous request stops before it is sent; a refusal shows the engine reason', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    flushReads(s, sdSettingsOn());
    await s.render();
    s.q('sd-start-open-Improve')!.click();
    await s.render();
    typeInto(s.q('sd-c-question'), '41');
    await s.render();
    expect(s.q('sd-c-problems')!.textContent).toContain('strategy to improve');
    expect((s.q('sd-c-submit') as HTMLButtonElement).disabled).toBe(true);
    typeInto(s.q('sd-c-design'), '12');
    typeInto(s.q('sd-c-mandate'), '5');
    typeInto(s.q('sd-c-parent'), '1209');
    typeInto(
      s.q('sd-c-space'),
      JSON.stringify({ schema: 'sd-space/1', symbol: 'EURUSD', chartTimeframe: 'H1' }),
    );
    await s.render();
    // The parser's required members are named before anything is sent.
    expect(s.q('sd-c-problems')!.textContent).toContain('caps');
    const space = {
      schema: 'sd-space/1',
      symbol: 'EURUSD',
      chartTimeframe: 'H1',
      side: 'Both',
      locks: [],
      allowed: { Exit: ['exit.time@1'] },
      methods: ['BaselineParent', 'Evolutionary'],
      caps: {
        maxAttempts: 240,
        maxPerFamily: 60,
        maxFamilies: 4,
        maxChallenges: 8,
        maxFinalists: 1,
        maxComputeSeconds: 14400,
        maxElapsedHours: 12,
        controlShare: 0.15,
        unrelatedShare: 0.1,
      },
      folds: { scheme: 'time-ordered', count: 5, embargoPct: 10 },
      seedSchedule: { algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' },
    };
    typeInto(s.q('sd-c-space'), JSON.stringify(space));
    await s.render();
    expect(s.q('sd-c-problems')).toBeNull();
    s.q('sd-c-submit')!.click();
    await s.render();
    inDialog(s.el, 'sd-c-label-accept')!.click();
    await s.render();
    dialogButton(s.el, 'Commission').click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns`);
    expect(post.request.body).toMatchObject({
      startingPoint: 'Improve',
      questionId: 41,
      parentStrategyId: 1209,
      designSpace: space,
      selectionRule: { schema: 'sd-select/1' },
    });
    expect(post.request.body).not.toHaveProperty('portfolioCommissionId');
    expect(post.request.body).not.toHaveProperty('designSpaceJson');
    post.flush({
      status: false,
      data: {
        campaignId: null,
        created: false,
        refusal: 'Already answered by finding #9.',
        immediateOutcome: 'StoppedDuplicate',
      },
      message: 'refused',
      responseCode: '-11',
    });
    await s.render();
    expect(s.q('sd-c-refused')!.textContent).toContain('Already answered by finding #9.');
    expect(s.q('sd-c-refused')!.textContent).toContain('already answered');
  });

  it('links to the page for prepared requests only for a person it lets in', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    flushReads(s, sdSettingsOn());
    await s.render();
    expect(s.q('sd-prepared-link')).toBeNull();
    teardownSd(s);
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign', 'intel.admin'] });
    flushReads(s, sdSettingsOn());
    await s.render();
    expect(s.q('sd-prepared-link')!.getAttribute('href')).toBe(
      '/research-studio/discover/prepared-request',
    );
  });

  it('"Fill a portfolio need" is not commissioned here: it points to Portfolio Intelligence', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    flushReads(s, sdSettingsOn());
    await s.render();
    const link = s.q('sd-start-open-PortfolioNeed') as HTMLAnchorElement;
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toContain('/portfolio-intelligence/observations');
    expect(s.q('sd-start-pi-note')!.textContent).toContain('Portfolio Intelligence commissions');
  });

  it('sd.admin changes only the changed switches, with a reason, after typing CHANGE', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.admin'] });
    flushReads(s);
    await s.render();
    const box = s
      .q('sd-switch-enabled')!
      .querySelector('input[type="checkbox"]') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await s.render();
    // No reason yet: Save is disabled, and no error is shown before anything is typed.
    expect((s.q('sd-switch-save') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('sd-switch-reason-problem')).toBeNull();
    typeInto(s.q('sd-switch-reason'), 'Opting in for the House trial');
    await s.render();
    s.q('sd-switch-save')!.click();
    await s.render();
    const save = dialogButton(s.el, 'Save switches');
    expect(save.disabled).toBe(true);
    typeInto(s.el.ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'CHANGE');
    await s.render();
    save.click();
    await s.render();
    const put = s.http.expectOne((r) => r.method === 'PUT' && r.url === `${SD_URL}/settings`);
    expect(put.request.body).toEqual({ enabled: true, reason: 'Opting in for the House trial' });
    put.flush(ok(sdSettings({ org: { enabled: true } })));
    await s.render();
    expect(s.q('sd-switch-message')!.textContent).toContain('Saved');
  });

  it('warns on the page and in the dialog, and holds Commission until the box is ticked', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    flushReads(s, sdSettingsOn());
    await s.render();
    const page = s.q('sd-label-warning')!.textContent;
    expect(page).toContain('only about the last 30 days');
    expect(page).toContain('cannot find a surviving strategy yet');
    expect(page).toContain('uses up its question');

    await openCommission(s);
    expect(inDialog(s.el, 'sd-c-label-warning')!.textContent).toContain('uses up its question');
    expect(dialogButton(s.el, 'Commission').disabled).toBe(true);
    dialogButton(s.el, 'Commission').click();
    await s.render();
    s.http.expectNone((r) => r.method === 'POST');

    inDialog(s.el, 'sd-c-label-accept')!.click();
    await s.render();
    expect(dialogButton(s.el, 'Commission').disabled).toBe(false);

    // Cancelling forgets the tick: it is asked again.
    dialogButton(s.el, 'Cancel').click();
    await s.render();
    s.q('sd-c-submit')!.click();
    await s.render();
    expect(inDialog(s.el, 'sd-c-label-accept')!.checked).toBe(false);
    expect(dialogButton(s.el, 'Commission').disabled).toBe(true);

    inDialog(s.el, 'sd-c-label-accept')!.click();
    await s.render();
    dialogButton(s.el, 'Commission').click();
    await s.render();
    s.http.expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns`);
  });

  it('once the labels are live (flag on) there is no warning and no box', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    TestBed.inject(FeatureFlagsService).set(REGIME_LABELS_LIVE_FLAG, true);
    flushReads(s, sdSettingsOn());
    await s.render();
    expect(s.q('sd-label-warning')).toBeNull();
    await openCommission(s);
    expect(inDialog(s.el, 'sd-c-label-warning')).toBeNull();
    expect(inDialog(s.el, 'sd-c-label-accept')).toBeNull();
    expect(dialogButton(s.el, 'Commission').disabled).toBe(false);
  });

  it('says that an exploratory campaign stays exploratory, before and after it is commissioned', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    TestBed.inject(FeatureFlagsService).set(REGIME_LABELS_LIVE_FLAG, true);
    flushReads(s, sdSettingsOn({ platform: { confirmationEnabled: false } }));
    await s.render();
    await openCommission(s);
    expect(inDialog(s.el, 'sd-c-confirmation-off')!.textContent).toContain(
      'also if confirmation is switched on later',
    );
    dialogButton(s.el, 'Commission').click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns`);
    post.flush(
      ok({
        campaignId: 9,
        created: true,
        refusal: null,
        immediateOutcome: null,
        confirmationWindow: { exploratory: true, reason: 'research agents are switched off' },
      }),
    );
    // The page reads its campaign list again.
    s.http
      .expectOne((q) => q.method === 'GET' && q.url.startsWith(`${SD_URL}/campaigns`))
      .flush(ok(paged([sdCampaignSummary()])));
    await s.render();
    const told = s.q('sd-c-exploratory')!.textContent;
    expect(told).toContain('stays so');
    expect(told).toContain('research agents are switched off');
    expect(told).toContain('switched on later');
  });

  it('does not speak of switching confirmation on when it is on, and shows what the engine warns of', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    TestBed.inject(FeatureFlagsService).set(REGIME_LABELS_LIVE_FLAG, true);
    flushReads(s, sdSettingsOn());
    await s.render();
    await openCommission(s);
    dialogButton(s.el, 'Commission').click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns`)
      .flush(
        ok({
          campaignId: 9,
          created: true,
          refusal: null,
          immediateOutcome: null,
          confirmationWindow: {
            exploratory: true,
            reason: 'the design record names no confirmation window',
          },
          warning: 'A confirmed rule could not be handed off as things stand.',
        }),
      );
    // The page reads its campaign list again.
    s.http
      .expectOne((q) => q.method === 'GET' && q.url.startsWith(`${SD_URL}/campaigns`))
      .flush(ok(paged([sdCampaignSummary()])));
    await s.render();
    const told = s.q('sd-c-exploratory')!.textContent;
    expect(told).toContain('stays so');
    expect(told).not.toContain('switched on later');
    expect(s.q('sd-c-warning')!.textContent).toContain('could not be handed off');
  });

  it('claims confirmation is off only when that is known', () => {
    expect(confirmationOn(null)).toBeNull();
    expect(
      confirmationOn(sdSettingsOn({ paused: true, platform: { confirmationEnabled: false } })),
    ).toBeNull();
    expect(confirmationOn(sdSettingsOn())).toBe(true);
    expect(confirmationOn(sdSettingsOn({ platform: { confirmationEnabled: false } }))).toBe(false);
    expect(confirmationOn(sdSettingsOn({ org: { confirmationEnabled: false } }))).toBe(false);
  });

  it('says nothing about exploratory campaigns when confirmation is on and the window can be confirmed', async () => {
    s = setupSd(SdStartPageComponent, { permissions: ['sd.read', 'sd.campaign'] });
    TestBed.inject(FeatureFlagsService).set(REGIME_LABELS_LIVE_FLAG, true);
    flushReads(s, sdSettingsOn());
    await s.render();
    await openCommission(s);
    expect(inDialog(s.el, 'sd-c-confirmation-off')).toBeNull();
    dialogButton(s.el, 'Commission').click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns`);
    post.flush(
      ok({
        campaignId: 9,
        created: true,
        refusal: null,
        immediateOutcome: null,
        confirmationWindow: { exploratory: false, reason: 'no month is Spent' },
      }),
    );
    // The page reads its campaign list again.
    s.http
      .expectOne((q) => q.method === 'GET' && q.url.startsWith(`${SD_URL}/campaigns`))
      .flush(ok(paged([sdCampaignSummary()])));
    await s.render();
    expect(s.q('sd-c-created')).not.toBeNull();
    expect(s.q('sd-c-exploratory')).toBeNull();
  });
});
