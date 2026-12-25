import { TestBed } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LabInvestigationContext } from '../../services/lab-investigation-context';
import { LAB_URL, labCoalitionsDto, labInvestigation, labTrials } from '../../testing/lab-fixtures';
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

  it('every trial with producer key and ledger state; a failed evaluation is still a trial', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials().slice(0, 50), 64, 1, 50)));
    await s.render();
    expect(s.q('lab-trial-5001')!.textContent).toContain('lab:21:coalition:0');
    expect(s.q('lab-trial-ledger-0')!.textContent).toContain('Awaiting backfill');
    expect(s.q('lab-trial-ledger-1')!.textContent).toContain('Captured');
    expect(s.q('lab-trial-ledger-2')!.textContent).toContain('Captured');
    expect(s.q('lab-trial-failure-2')!.textContent).toContain('timed out');
    // The outcome is its own chip: a failed trial never reads only "Captured".
    expect(s.q('lab-trial-outcome-2')!.textContent).toContain('Failed (still a trial)');
    expect(s.q('lab-trial-outcome-0')!.textContent).toContain('Measured');
    // No value on the trial DTO and no coalition join yet: said, never blank.
    expect(s.q('lab-trial-value-0')!.textContent).toContain('value not in this record');
    expect(s.q('lab-trials-pager')!.textContent).toContain('1–50 of 64');
    expect(s.q('lab-trials')!.textContent).toContain('A refused evaluation records nothing');
    expect(s.q('lab-trials-refused')).toBeNull();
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
    s.http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(ok(labCoalitionsDto()));
    s.activity.poll();
    s.http.expectNone(TRIALS);
    TestBed.inject(LabInvestigationContext).load();
    s.http
      .expectOne(`${LAB_URL}/investigations/21`)
      .flush(ok(labInvestigation({ status: 'Running' })));
    await s.render();
    s.activity.poll();
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials())));
  });

  it('a coalition trial shows its value and trades, joined from the coalition records by trial id', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials().slice(0, 50), 64, 1, 50)));
    TestBed.inject(LabInvestigationContext).load();
    s.http.expectOne(`${LAB_URL}/investigations/21`).flush(ok(labInvestigation()));
    await s.render();
    s.http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(ok(labCoalitionsDto()));
    await s.render();
    expect(s.q('lab-trial-value-0')!.textContent).toContain('0.210 R');
    expect(s.q('lab-trial-5001')!.textContent).toContain('400 trades');
    // The failed trial has no value to show.
    expect(s.q('lab-trial-value-2')!.textContent).toContain('value not in this record');
  });

  it('the page is in the address (?tpage=)', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21, query: { tpage: '2' } });
    s.http
      .expectOne(`${LAB_URL}/investigations/21/trials?currentPage=2&itemCountPerPage=50`)
      .flush(ok(paged(labTrials().slice(50), 64, 2, 50)));
    await s.render();
    expect(s.q('lab-trials-pager')!.textContent).toContain('51–64 of 64');
  });

  it('a refused investigation reads "refused before any trial: nothing recorded"', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged([])));
    TestBed.inject(LabInvestigationContext).load();
    s.http.expectOne(`${LAB_URL}/investigations/21`).flush(
      ok(
        labInvestigation({
          status: 'Refused',
          statusReason: 'A duplicate of finding #12.',
          outcome: null,
        }),
      ),
    );
    await s.render();
    expect(s.q('lab-trials-refused')!.textContent).toContain(
      'Refused before any trial: nothing recorded.',
    );
    s.http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(ok(labCoalitionsDto()));
    expect(s.q('lab-trials-refused')!.textContent).toContain('duplicate of finding #12');
    expect(s.el.querySelector('[data-testid="rs-panel-empty"]')!.textContent).toContain(
      'a refusal records nothing',
    );
  });

  it('a push about another investigation is ignored; one about this investigation re-reads', async () => {
    s = setupLab(LabTrialsTabComponent, { investigationId: 21 });
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials())));
    await s.render();
    s.activity.push('lab.investigation.completed', 'lab-investigation', 22);
    s.http.expectNone(TRIALS);
    s.activity.push('lab.investigation.completed', 'lab-investigation', 21);
    s.http.expectOne(TRIALS).flush(ok(paged(labTrials())));
  });
});
