import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import {
  LAB_URL,
  labInvestigation,
  labRunningInvestigation,
  labSettingsOn,
} from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabInvestigationPageComponent } from './lab-investigation.component';

describe('LabInvestigationPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabInvestigationPageComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  function open(permissions = ['lab.read'], id = '21') {
    s = setupLab(LabInvestigationPageComponent, { params: { id }, permissions });
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn()));
    return s;
  }

  it('leads with the decision figures; tabs Decision · Attribution · Trials; nothing to cancel once completed', async () => {
    const t = open(['lab.read', 'lab.investigate']);
    t.http.expectOne(`${LAB_URL}/investigations/21`).flush(ok(labInvestigation()));
    await t.render();
    expect(t.q('lab-inv-title')!.textContent).toContain('Tokyo-close drift');
    expect(t.q('lab-inv-status')!.textContent).toContain('Completed');
    expect(t.q('lab-inv-outcome')!.textContent).toContain('Predictive but uneconomic');
    // The answer first: idealised vs realistic against the minimum gain, over the episodes (cost is in the Decision tab).
    expect(t.q('lab-kpi-idealised')!.textContent).toContain('0.21 R');
    expect(t.q('lab-kpi-realistic')!.textContent).toContain('−0.04 R');
    expect(t.q('lab-kpi-gain')!.textContent).toContain('0.05 R');
    expect(t.q('lab-kpi-episodes')!.textContent).toContain('46');
    expect(t.q('lab-kpi-compute')).toBeNull();
    expect(t.el.textContent).toContain('95 %: 0.09 R to 0.33 R');
    expect(t.el.textContent).toContain('at least 30 needed');
    // The subject in words, never the raw kind.
    expect(t.el.textContent).toContain('Discovery attempt #905');
    for (const tab of ['decision', 'attribution', 'trials'])
      expect(t.q('lab-itab-' + tab)).not.toBeNull();
    expect(t.q('lab-cancel')).toBeNull();
  });

  it('cancel: a reason and the typed CANCEL, then the version read is sent; the record is read again', async () => {
    const t = open(['lab.read', 'lab.investigate'], '22');
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    await t.render();
    // A calibration's subject is the calibration run, labelled and linked.
    expect(t.el.textContent).toContain('Calibration run #3');
    expect(t.el.textContent).not.toContain('CalibrationRun');
    expect(t.q('lab-kpi-idealised')!.textContent).toContain('not yet');
    t.q('lab-cancel')!.click();
    await t.render();
    const doc = t.el.ownerDocument;
    // The safe button never says "Cancel" in a dialog about cancelling; the final step has no ellipsis.
    expect(doc.body.textContent).toContain('Keep it running');
    expect(
      (doc.querySelector('[data-testid="lab-cancel-confirm"]') as HTMLElement).textContent!.trim(),
    ).toBe('Cancel investigation');
    const confirm = doc.querySelector('[data-testid="lab-cancel-confirm"]') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(doc.querySelector('[data-testid="lab-cancel-reason"]'), 'budget needed elsewhere');
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'CANCEL');
    await t.render();
    confirm.click();
    await t.render();
    const req = t.http.expectOne(`${LAB_URL}/investigations/22/cancel`);
    expect(req.request.body).toEqual({ reason: 'budget needed elsewhere', expectedVersion: 4 });
    req.flush(ok(true));
    await t.render();
    t.http
      .expectOne(`${LAB_URL}/investigations/22`)
      .flush(ok({ ...labRunningInvestigation(), status: 'Cancelled' }));
    await t.render();
    expect(t.q('lab-inv-notice')!.textContent).toContain('Cancelled');
  });

  it('a refused cancel stays in the dialog in the engine words', async () => {
    const t = open(['lab.read', 'lab.investigate'], '22');
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    await t.render();
    t.q('lab-cancel')!.click();
    await t.render();
    const doc = t.el.ownerDocument;
    typeInto(doc.querySelector('[data-testid="lab-cancel-reason"]'), 'budget needed elsewhere');
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'CANCEL');
    await t.render();
    (doc.querySelector('[data-testid="lab-cancel-confirm"]') as HTMLButtonElement).click();
    await t.render();
    t.http
      .expectOne(`${LAB_URL}/investigations/22/cancel`)
      .flush(refused('It already completed.', '-11'));
    await t.render();
    expect(doc.querySelector('[data-testid="lab-cancel-error"]')!.textContent).toContain(
      'already completed',
    );
  });

  it('without lab.investigate a running investigation says why it cannot be cancelled', async () => {
    const t = open(['lab.read'], '22');
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    await t.render();
    expect(t.q('lab-cancel')).toBeNull();
    expect(t.q('lab-cancel-blocked')!.textContent).toContain('lab.investigate');
  });

  it('-14 reads "hidden from you or does not exist"; a plain 404 is "not available yet"', async () => {
    const t = open();
    t.http.expectOne(`${LAB_URL}/investigations/21`).flush(refused('Not found', '-14'));
    await t.render();
    expect(t.el.textContent).toContain('This investigation is hidden from you or does not exist.');
    teardownLab(s);
    const u = open();
    u.http
      .expectOne(`${LAB_URL}/investigations/21`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await u.render();
    expect(u.q('lab-unavailable')!.textContent).toContain('once the engine serves the laboratory');
  });

  it('a running investigation is re-read quietly on the refresh clock', async () => {
    const t = open(['lab.read'], '22');
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    await t.render();
    t.activity.poll();
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(refused('down', '-500'));
    await t.render();
    expect(t.q('lab-inv-stale')!.textContent).toContain('Could not refresh');
    expect(t.q('lab-inv-status')!.textContent).toContain('Running');
  });

  it('a refused investigation: refused before any trial, nothing recorded, with the engine reason', async () => {
    const t = open();
    t.http.expectOne(`${LAB_URL}/investigations/21`).flush(
      ok(
        labInvestigation({
          status: 'Refused',
          outcome: null,
          statusReason: 'A duplicate of finding #12.',
        }),
      ),
    );
    await t.render();
    expect(t.q('lab-inv-refusal')!.textContent).toContain(
      'Refused before any trial: nothing recorded.',
    );
    expect(t.q('lab-inv-refusal')!.textContent).toContain('duplicate of finding #12');
  });

  it('pushes: another investigation is ignored; this one, or a reconnect, re-reads it', async () => {
    const t = open(['lab.read'], '22');
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    await t.render();
    t.activity.push('lab.investigation.completed', 'lab-investigation', 23);
    t.http.expectNone(`${LAB_URL}/investigations/22`);
    t.activity.push('lab.investigation.completed', 'lab-investigation', 22);
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    t.activity.reconnect();
    t.http.expectOne(`${LAB_URL}/investigations/22`).flush(ok(labRunningInvestigation()));
    t.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn())); // the switches catch up too
  });
});
