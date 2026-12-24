import { describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { ResearchStudyEvent } from '../../research-studio.types';
import { ActivityFeedComponent } from './activity-feed.component';

const settle = () => new Promise((r) => setTimeout(r, 0));

function ev(id: number, kind: string, extra: Partial<ResearchStudyEvent> = {}): ResearchStudyEvent {
  return {
    id,
    studyId: 7,
    kind,
    subjectType: 'run',
    subjectId: 41,
    actor: 'e2e',
    atUtc: '2026-12-15T10:00:00Z',
    summary: `${kind} summary`,
    details: null,
    ...extra,
  };
}

describe('ActivityFeedComponent (study history, 2026-12-22 redesign)', () => {
  let fixture: ComponentFixture<ActivityFeedComponent>;
  let el: HTMLElement;
  let opened: ResearchStudyEvent[] = [];

  async function setup(
    events: ResearchStudyEvent[],
    view: 'timeline' | 'table' = 'table',
  ): Promise<void> {
    opened = [];
    TestBed.configureTestingModule({
      imports: [ActivityFeedComponent],
      providers: [provideRouter([])],
    });
    fixture = TestBed.createComponent(ActivityFeedComponent);
    fixture.componentRef.setInput('events', events);
    fixture.componentInstance.open.subscribe((e) => opened.push(e));
    fixture.componentInstance.view.set(view);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  it('opens on the kit timeline: kind, summary, who, the event facts and a link to the record it names', async () => {
    await setup(
      [
        ev(1, 'run.completed', { details: { attempt: 2 } }),
        ev(5, 'binding.qualified', { subjectType: 'binding', subjectId: 61 }),
      ],
      'timeline',
    );
    expect(q('rs-act-timeline')).not.toBeNull();
    const run = q('rs-act-ev-1')!;
    expect(run.textContent).toContain('run.completed summary');
    expect(run.textContent).toContain('by e2e');
    expect(run.textContent).toContain('Attempt: 2');
    const open = q('rs-act-open-1') as HTMLAnchorElement;
    expect(open.textContent!.trim()).toBe('Open run #41');
    expect(open.getAttribute('href')).toContain('/research-studio/7');
    expect(open.getAttribute('href')).toContain('tab=results');
    expect(open.getAttribute('href')).toContain('run=41');
    expect(q('rs-act-open-5')!.getAttribute('href')).toContain('binding=61');
    // The raw JSON is only in the table view.
    expect(el.querySelector('details')).toBeNull();
  });

  it('the timeline is the default view; the table keeps the raw details', async () => {
    TestBed.configureTestingModule({
      imports: [ActivityFeedComponent],
      providers: [provideRouter([])],
    });
    const f = TestBed.createComponent(ActivityFeedComponent);
    expect(f.componentInstance.view()).toBe('timeline');
  });

  it('the timeline carries the draft-saved impact line', async () => {
    await setup(
      [
        ev(900, 'study.draftSaved', {
          subjectType: 'study',
          details: {
            draftVersion: 9,
            impact: {
              againstRevisionId: 903,
              changedStages: ['target'],
              recompute: [],
              requiresFits: true,
              bindingsTouched: 0,
            },
          },
        }),
      ],
      'timeline',
    );
    const row = q('rs-act-ev-900')!;
    expect(row.textContent).toContain('Against revision #903: target changed');
    expect(row.textContent).toContain('bindings touched: 0');
    expect(row.textContent).toContain('Draft version: 9');
    expect(row.textContent).not.toContain('Impact:');
  });

  it('a run event keeps its "Open run #N" button in the table, which asks the editor to select the run', async () => {
    await setup([ev(1, 'run.completed')]);
    const btn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open run'),
    )!;
    expect(btn.textContent!.replace(/\s+/g, ' ')).toContain('Open run #41');
    btn.click();
    expect(opened.map((e) => e.id)).toEqual([1]);
  });

  it('details read as labelled facts; the raw JSON stays behind "Raw"', async () => {
    await setup([
      ev(2, 'run.started', {
        details: { attempt: 2, worker: 'w-1', reused: false, nested: { a: 1 } },
      }),
    ]);
    const facts = q('rs-act-facts-2')!;
    expect(facts.textContent).toContain('Attempt');
    expect(facts.textContent).toContain('2');
    expect(facts.textContent).toContain('no');
    expect(facts.textContent).not.toContain('Nested');
    const raw = el.querySelector('details summary')!;
    expect(raw.textContent).toContain('Raw');
  });

  it('governance, notebook and binding events link to where their record is shown', async () => {
    await setup([
      ev(3, 'share.granted', { subjectType: 'share', subjectId: 15 }),
      ev(4, 'notebook.started', { subjectType: 'notebook', subjectId: 12 }),
      ev(5, 'binding.qualified', { subjectType: 'binding', subjectId: 61 }),
    ]);
    expect(q('rs-act-open-3')!.getAttribute('href')).toContain('tab=sharing');
    expect(q('rs-act-open-4')!.getAttribute('href')).toContain('tab=notebooks');
    expect(q('rs-act-open-5')!.getAttribute('href')).toContain('/research-studio/bindings');
    expect(q('rs-act-open-5')!.getAttribute('href')).toContain('binding=61');
  });

  it('the draft-saved impact line stays, and its impact is not repeated as facts', async () => {
    await setup([
      ev(900, 'study.draftSaved', {
        subjectType: 'study',
        details: {
          draftVersion: 9,
          impact: {
            againstRevisionId: 903,
            changedStages: ['target'],
            recompute: [],
            requiresFits: true,
            bindingsTouched: 0,
          },
        },
      }),
    ]);
    expect(q('rs-act-impact-900')!.textContent).toContain('target changed');
    expect(q('rs-act-facts-900')!.textContent).toContain('Draft version');
    expect(q('rs-act-facts-900')!.textContent).not.toContain('Impact');
  });
});
