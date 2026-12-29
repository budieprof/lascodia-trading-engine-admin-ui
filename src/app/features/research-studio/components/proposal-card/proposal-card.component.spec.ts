import { expectTableFocus } from '../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { acceptOffer, type AcceptOffer } from '../../model/governance';
import type { ResearchProposal } from '../../types/governance.types';
import { ProposalCardComponent } from './proposal-card.component';

const DIFF = [
  '--- studyJson (base)',
  '+++ studyJson (proposed)',
  '@@ -12 "horizonBars": 24',
  '@@ +12 "horizonBars": 48',
  '--- featureSource (unchanged)',
].join('\n');

function proposal(extra: Partial<ResearchProposal> = {}): ResearchProposal {
  return {
    id: 31,
    studyId: 7,
    baseRevisionId: 902,
    origin: 'Assistant',
    initiatedBy: 'assistant',
    onBehalfOfAdminUserId: 1,
    scheduleId: null,
    generatorName: 'assistant-horizon',
    generatorVersion: '1.2',
    reason: 'Try horizon 48',
    sourceDiff: DIFF,
    analysis: null,
    trialBudget: 4,
    computeBudgetSeconds: 600,
    queueRun: true,
    plannedTrials: 6,
    plannedFits: 18,
    estimatedSeconds: 300,
    status: 'Proposed',
    revisionId: null,
    runId: null,
    actualSeconds: null,
    decidedBy: null,
    decidedAtUtc: null,
    decisionNote: null,
    createdAtUtc: '2026-12-15T10:00:00Z',
    expiresAtUtc: '2099-01-01T00:00:00Z',
    version: 1,
    proposedStudyJson: null,
    proposedFeatureSource: null,
    ...extra,
  };
}

describe('ProposalCardComponent — an approval card, decided only by a person', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<ProposalCardComponent>;
  let el: HTMLElement;
  const events: { accept: number[]; reject: number[]; run: number[] } = {
    accept: [],
    reject: [],
    run: [],
  };

  function setup(
    p: ResearchProposal,
    perms: { canEdit?: boolean; canRun?: boolean; writable?: boolean } = {},
    revisions: { id: number; revisionNumber: number }[] = [],
  ): AcceptOffer {
    events.accept = [];
    events.reject = [];
    events.run = [];
    const offer = acceptOffer(p, { canEdit: true, canRun: true, writable: true, ...perms });
    TestBed.configureTestingModule({ imports: [ProposalCardComponent] });
    fixture = TestBed.createComponent(ProposalCardComponent);
    fixture.componentRef.setInput('proposal', p);
    fixture.componentRef.setInput('offer', offer);
    fixture.componentRef.setInput('revisions', revisions);
    fixture.componentInstance.accept.subscribe((x) => events.accept.push(x.id));
    fixture.componentInstance.reject.subscribe((x) => events.reject.push(x.id));
    fixture.componentInstance.openRun.subscribe((id) => events.run.push(id));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    return offer;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => TestBed.resetTestingModule());

  it('lets the keyboard reach the proposed budget comparison', () => {
    setup(proposal());
    expectTableFocus(el.querySelector('table.budget'), 'Proposal budgets');
  });

  it('shows origin, on-behalf-of, generator, reason, base, expiry and the requested run', () => {
    setup(proposal());
    const card = q('rs-proposal-31')!;
    expect(card.querySelector('h4')!.textContent).toContain('Proposal #31 — Assistant');
    expect(card.textContent).toContain('on behalf of user #1');
    expect(card.textContent).toContain('assistant-horizon 1.2');
    expect(card.textContent).toContain('Try horizon 48');
    // an old answer without the name / a base not in the study's list: the id, said so
    expect(card.textContent).toContain('revision id #902');
    expect(card.textContent).toContain('Expires');
    expect(card.textContent).toContain('requested on acceptance');
    expect(card.textContent).toContain('Proposed');
  });

  it('review fix: names the person and the revision NUMBERS, not ids', () => {
    setup(
      { ...proposal(), onBehalfOfDisplayName: 'Ana Lovelace', revisionId: 903 } as ResearchProposal,
      {},
      [
        { id: 902, revisionNumber: 2 },
        { id: 903, revisionNumber: 3 },
      ],
    );
    expect(q('rs-proposal-on-behalf')!.textContent).toBe('Ana Lovelace');
    expect(q('rs-proposal-base')!.textContent!.trim()).toBe('revision 2');
    expect(el.textContent).toContain('Revision 3 frozen.');
    expect(el.textContent).not.toContain('user #1');
    expect(el.textContent).not.toContain('902');
  });

  it('measures the plan against its own budgets and marks an overrun', () => {
    setup(proposal());
    const rows = el.querySelectorAll('table.budget tbody tr');
    expect(rows[0].textContent).toContain('6 (18 fits)');
    expect(rows[0].querySelector('.bar')!.classList.contains('bar--over')).toBe(true);
    expect(rows[0].querySelector('.bar')!.getAttribute('aria-label')).toContain('150%');
    expect(rows[1].textContent).toContain('300 s estimated');
    expect(rows[1].querySelector('.bar')!.classList.contains('bar--over')).toBe(false);
  });

  it('opens the diff of an open proposal: changed sections diffed, unchanged ones named', () => {
    setup(proposal());
    const details = el.querySelector('details.diff') as HTMLDetailsElement;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('featureSource: unchanged.');
    expect(details.querySelector('app-rs-diff-view')).not.toBeNull();
  });

  it('says when no diff was recorded', () => {
    setup(proposal({ sourceDiff: '' }));
    expect(el.textContent).toContain('No diff recorded.');
  });

  it('accept and run with studio.edit + studio.run; each button emits once', () => {
    setup(proposal());
    const accept = q('rs-proposal-accept-31')!;
    expect(accept.textContent).toContain('Accept and run');
    accept.click();
    q('rs-proposal-reject-31')!.click();
    expect(events.accept).toEqual([31]);
    expect(events.reject).toEqual([31]);
  });

  it('without studio.run it offers a freeze-only accept and says so', () => {
    const offer = setup(proposal(), { canRun: false });
    expect(offer.queueRun).toBe(false);
    expect(q('rs-proposal-accept-31')!.textContent).toContain('Accept (freeze only)');
    expect(el.querySelector('.note')!.textContent).toContain('freezes the revision only');
  });

  it('without studio.edit, or on a read-only study, it offers nothing and says why', () => {
    setup(proposal(), { canEdit: false });
    expect(q('rs-proposal-accept-31')).toBeNull();
    expect(q('rs-proposal-reject-31')).toBeNull();
    expect(el.querySelector('.note--warn')!.textContent).toContain('needs studio.edit');
    TestBed.resetTestingModule();
    setup(proposal(), { writable: false });
    expect(q('rs-proposal-accept-31')).toBeNull();
    expect(el.textContent).toContain('read-only or quarantined');
  });

  it('a decided proposal offers nothing and shows the decision, revision and its run', () => {
    setup(
      proposal({
        status: 'Accepted',
        decidedBy: 'Ana',
        decidedAtUtc: '2026-12-15T11:00:00Z',
        decisionNote: 'go',
        revisionId: 903,
        runId: 42,
        actualSeconds: 120,
      }),
    );
    expect(q('rs-proposal-accept-31')).toBeNull();
    expect(el.textContent).toContain('Decided by Ana');
    expect(el.textContent).toContain('— go');
    expect(el.textContent).toContain('Revision id #903 frozen.');
    expect(el.textContent).toContain('120 s used');
    expect((el.querySelector('details.diff') as HTMLDetailsElement).open).toBe(false);
    (
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent!.includes('Open run #42'),
      ) as HTMLElement
    ).click();
    expect(events.run).toEqual([42]);
  });

  it('an expired, undecided proposal says so and offers nothing', () => {
    setup(proposal({ expiresAtUtc: '2020-01-01T00:00:00Z' }));
    expect(el.textContent).toContain('Expired (undecided)');
    expect(q('rs-proposal-accept-31')).toBeNull();
    expect(q('rs-proposal-reject-31')).toBeNull();
  });
});
