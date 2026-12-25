import { TestBed } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LabInvestigationContext } from '../../services/lab-investigation-context';
import { LAB_URL, labInvestigation, labRunningInvestigation } from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabDecisionTabComponent } from './lab-decision.component';

describe('LabDecisionTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabDecisionTabComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  async function show(body: unknown, id = 21) {
    s = setupLab(LabDecisionTabComponent, { investigationId: id, stubCharts: true });
    TestBed.inject(LabInvestigationContext).load();
    s.http.expectOne(`${LAB_URL}/investigations/${id}`).flush(ok(body));
    await s.render();
    return s;
  }

  it('the decision first, the counter-evidence, the rule that applied with its facts, the stop and the finding', async () => {
    const t = await show(labInvestigation());
    expect(t.q('lab-decision-headline')!.textContent).toContain('Predictive but uneconomic');
    expect(t.q('lab-counter')!.textContent).toContain('Spread share is 71%');
    expect(t.q('lab-rule-PredictiveButUneconomic')!.className).toContain('applied');
    expect(t.q('lab-rule-NoUsefulEffect')!.className).not.toContain('applied');
    expect(t.q('lab-fact-idealised')!.textContent).toContain('0.21 R');
    expect(t.q('lab-fact-realistic')!.textContent).toContain('−0.04 R');
    // The reopen document in words: no raw enum, the reference key a link.
    expect(t.q('lab-reopen')!.textContent).toContain('Failed adoption');
    expect(t.q('lab-reopen')!.textContent).not.toContain('FailedAdoption');
    expect(t.q('lab-reopen-fact-1')!.textContent).toContain('Question #41');
    expect(t.q('lab-reopen-fact-1')!.querySelector('a')).not.toBeNull();
    expect(t.q('lab-reopen-fact-2')!.textContent).toContain('Execution');
    expect(t.q('lab-reopen-fact-4')!.textContent).toContain('Yes');
    expect(t.q('lab-reopen')!.textContent).toContain('Assumption that could change the bound');
    expect(t.q('lab-reopen')!.textContent).toContain('ri-reopen/1');
    expect(t.q('lab-counter-against')!.textContent).toContain('half the model');
    expect(t.q('lab-counter-claim')!.textContent).toContain('costs eat the effect');
    expect(t.q('lab-freshness-link-finding:77')!.textContent).toContain('Finding #77');
    // The rule-set key only as provenance.
    expect(t.q('lab-rule-applied')!.textContent).toContain('rule set lab-outcome-rules/1');
    expect(t.q('lab-rules')!.textContent).not.toContain('LabOutcomeRules');
    expect(t.q('lab-rules')!.textContent).toContain('Cost survival');
    expect(t.q('lab-rules')!.textContent).not.toContain('CostSurvival');
    // Lead with the answer: both intervals against the minimum gain, drawn.
    expect(t.q('lab-decision-chart')).not.toBeNull();
    expect(t.q('lab-fact-episodes')!.textContent).toContain('at least 30 needed');
    expect(t.q('lab-work')!.textContent).not.toContain('Tools used');
    expect(t.q('lab-stop-link')!.textContent).toContain('Stop #301');
    expect(t.q('lab-fact-finding')!.textContent).toContain('Finding #88');
    expect(t.q('lab-freshness-state')!.textContent).toContain('Fresh question');
    expect(t.q('lab-attr-link-7')).not.toBeNull();
  });

  it('while running: no outcome yet, nothing recorded is "not recorded", not empty success', async () => {
    const t = await show(labRunningInvestigation(), 22);
    expect(t.q('lab-decision-headline')!.textContent).toContain(
      'Decided when the investigation ends',
    );
    expect(t.q('lab-stop-link')!.textContent).toContain('none');
    expect(t.q('lab-cal-link-3')).not.toBeNull();
    expect(t.q('lab-decision-chart')).toBeNull();
    expect(t.q('lab-cost')!.textContent).toContain('so far');
  });

  it('a refused investigation: no outcome (refused), and no counter-evidence or reopening will follow', async () => {
    const t = await show(
      labInvestigation({
        status: 'Refused',
        outcome: null,
        outcomeFacts: null,
        counterEvidence: null,
        reopenCondition: null,
      }),
    );
    expect(t.q('lab-decision-headline')!.textContent).toContain('No outcome (refused)');
    expect(t.q('lab-decision-headline')!.textContent).not.toContain('yet');
    expect(t.q('lab-counter')!.textContent).toContain('None — refused before any trial.');
    expect(t.q('lab-reopen')!.textContent).toContain('None — refused before any trial.');
  });

  it('a withheld finding reads "hidden from you"; worth an experiment is not a discovery claim', async () => {
    const t = await show(
      labInvestigation({
        outcome: 'WorthStrategyExperiment',
        findingId: null,
        findingState: 'withheld',
      }),
    );
    expect(t.q('lab-fact-finding')!.textContent).toContain('hidden from you');
    expect(t.q('lab-decision-not-claim')!.textContent).toContain('not a discovery claim');
  });
});
