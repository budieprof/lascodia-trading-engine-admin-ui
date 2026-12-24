import { TestBed } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LabInvestigationContext } from '../../services/lab-investigation-context';
import { LAB_URL, labInvestigation, labTrials } from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabTrialsTabComponent } from './lab-trials.component';

const TRIALS = `${LAB_URL}/investigations/21/trials?currentPage=1&itemCountPerPage=50`;

describe('LabTrialsTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabTrialsTabComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  it('every trial, refused ones included, with producer key and ledger state', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials())));
    await s.render();
    expect(s.q('lab-trial-5001')!.textContent).toContain('lab:21:coalition:0');
    expect(s.q('lab-trial-ledger-0')!.textContent).toContain('Awaiting backfill');
    expect(s.q('lab-trial-ledger-1')!.textContent).toContain('Captured');
    expect(s.q('lab-trial-ledger-2')!.textContent).toContain('No trial — refused');
    expect(s.q('lab-trial-refusal-2')!.textContent).toContain('protected-window');
    expect(s.q('lab-trial-5001')!.textContent).toContain('Attribution coalition');
  });

  it('an empty page says trials appear as it evaluates; a refusal is an error', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged([])));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-empty"]')!.textContent).toContain(
      'Trials appear',
    );
    teardownLab(s);
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(refused('denied', '-403'));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-forbidden"]')).not.toBeNull();
  });

  it('re-reads on the refresh clock only while the investigation is live', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials())));
    TestBed.inject(LabInvestigationContext).load();
    s.http.expectOne(`${LAB_URL}/investigations/21`).flush(ok(labInvestigation()));
    await s.render();
    s.poll.tick();
    s.http.expectNone(TRIALS);
    TestBed.inject(LabInvestigationContext).load();
    s.http
      .expectOne(`${LAB_URL}/investigations/21`)
      .flush(ok(labInvestigation({ status: 'Running' })));
    await s.render();
    s.poll.tick();
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials())));
  });
});
