import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { appStorage } from '@core/storage/app-storage';
import { ok, paged, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import {
  LAB_URL,
  labRunningSummary,
  labSettingsOff,
  labSettingsOn,
  labSummary,
} from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LAB_FILTER_KEY, LabHomePageComponent } from './lab-home.component';

const LIST = `${LAB_URL}/investigations?currentPage=1&itemCountPerPage=25&sortBy=createdAtUtc&sortDirection=desc`;

describe('LabHomePageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabHomePageComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
    appStorage.removeItem(LAB_FILTER_KEY);
  });

  it('lists investigations with outcome, budget, closest prior result; switches read-only without lab.admin', async () => {
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    s.http.expectOne(LIST).flush(ok(paged([labSummary(), labRunningSummary()])));
    await s.render();
    expect(s.q('lab-outcome-21')!.textContent).toContain('Predictive but uneconomic');
    expect(s.q('lab-status-22')!.textContent).toContain('Running');
    expect(s.q('lab-budget-21')!.textContent).toContain('136 trials');
    expect(s.q('lab-budget-22')!.textContent).toContain('Exhausted');
    expect(s.q('lab-budget-22')!.textContent).toContain('exhausted · 0 trials');
    expect(s.q('lab-prior-21')!.textContent).toContain('Fresh question — No visible precedent');
    expect(s.q('lab-prior-22')!.textContent).toContain('sd-eval/1 recovered');
    expect(s.q('lab-kpi-live')!.textContent).toContain('1');
    expect(s.q('lab-sw-effective-enabled')!.textContent).toContain('off on the platform (master)');
    expect(s.q('lab-switches-readonly')!.textContent).toContain('lab.admin');
    expect(s.q('lab-switches-change')).toBeNull();
  });

  it('a route the engine does not serve is "not available yet" — not empty, not hidden', async () => {
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(null, { status: 404, statusText: 'Not Found' });
    s.http.expectOne(LIST).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('lab-unavailable')!.textContent).toContain('Not available yet');
    expect(s.q('lab-switches-unavailable')).not.toBeNull();
    expect(s.el.querySelector('[data-testid="rs-panel-empty"]')).toBeNull();
  });

  it('a successful empty list says who fills it; a refusal is an error, never empty', async () => {
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(ok(paged([])));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-empty"]')!.textContent).toContain(
      'agent inside a mandate',
    );
    teardownLab(s);
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(refused('switched off', '-503'));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-disabled"]')).not.toBeNull();
  });

  it('filters are sent to the engine and remembered per person (appStorage)', async () => {
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(ok(paged([labSummary()])));
    await s.render();
    const sel = s.q('lab-f-outcome') as HTMLSelectElement;
    sel.value = 'Unresolved';
    sel.dispatchEvent(new Event('change'));
    await s.render();
    s.http
      .expectOne(
        `${LAB_URL}/investigations?outcome=Unresolved&currentPage=1&itemCountPerPage=25&sortBy=createdAtUtc&sortDirection=desc`,
      )
      .flush(ok(paged([])));
    expect(JSON.parse(appStorage.getItem(LAB_FILTER_KEY) ?? '{}').outcome).toBe('Unresolved');
  });

  it('lab.admin: changing switches sends only the change, with a reason and the typed CHANGE', async () => {
    s = setupLab(LabHomePageComponent, { permissions: ['lab.read', 'lab.admin'] });
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(ok(paged([])));
    await s.render();
    s.q('lab-switches-change')!.click();
    await s.render();
    const doc = s.el.ownerDocument;
    const box = doc.querySelector(
      '[data-testid="lab-sw-input-calibrationEnabled"]',
    ) as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    typeInto(
      doc.querySelector('[data-testid="lab-switches-change-reason"]'),
      'incident 42: stop calibrations',
    );
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'CHANGE');
    await s.render();
    (doc.querySelector('[data-testid="lab-switches-change-confirm"]') as HTMLButtonElement).click();
    await s.render();
    const req = s.http.expectOne(`${LAB_URL}/settings`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      calibrationEnabled: false,
      reason: 'incident 42: stop calibrations',
      expectedVersion: 3,
    });
    req.flush(refused('Sent for approval', '-202-approval'));
    await s.render();
    expect(s.q('lab-switches-notice')!.textContent).toContain('Sent for approval');
  });

  it('a live row is re-read on the refresh clock; nothing live, nothing read', async () => {
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(ok(paged([labSummary()])));
    await s.render();
    s.activity.poll();
    s.http.expectNone(LIST);
    teardownLab(s);
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(ok(paged([labRunningSummary()])));
    await s.render();
    s.activity.poll();
    s.http.expectOne(LIST).flush(ok(paged([labRunningSummary()])));
  });

  it('a lab push re-reads the list even with nothing live; settings pushes re-read the switches', async () => {
    s = setupLab(LabHomePageComponent);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    s.http.expectOne(LIST).flush(ok(paged([labSummary()])));
    await s.render();
    s.activity.push('lab.investigation.opened', 'lab-investigation', 30);
    s.http.expectOne(LIST).flush(ok(paged([labSummary()])));
    s.activity.push('lab.settings.changed', 'lab-settings', null);
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    s.http.expectOne(LIST).flush(ok(paged([labSummary()])));
    await s.render();
    expect(s.q('lab-sw-effective-enabled')!.textContent).toContain('off on the platform');
  });
});
