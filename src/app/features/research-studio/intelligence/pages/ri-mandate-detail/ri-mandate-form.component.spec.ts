import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMandateFormComponent } from './ri-mandate-form.component';
import { specFromMandate } from '../../model/ri-logic';
import { riMandate, settle, typeInto } from '../../testing/ri-fixtures';
import type { MandateSpec } from '../../types/ri.types';

describe('RiMandateFormComponent', () => {
  beforeAll(async () => resolveJitResources());

  async function make(maxLevel = 'L2', narrow = false) {
    TestBed.configureTestingModule({ imports: [RiMandateFormComponent] });
    const fixture = TestBed.createComponent(RiMandateFormComponent);
    const emitted: MandateSpec[] = [];
    fixture.componentInstance.specChange.subscribe((s) => emitted.push(s));
    fixture.componentRef.setInput('initial', specFromMandate(riMandate()));
    fixture.componentRef.setInput('maxLevel', maxLevel);
    fixture.componentRef.setInput('narrowMode', narrow);
    fixture.componentRef.setInput('toolOptions', ['memory.search']);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, emitted };
  }

  it('seeds from the spec, emits it, and offers only levels up to the maximum', async () => {
    const { el, emitted } = await make('L2');
    expect(emitted.at(-1)!.title).toBe('Compression beyond momentum on EURUSD H1');
    const opts = [...el.querySelectorAll('[data-testid="ri-mandate-form-level"] option')].map((o) =>
      o.textContent?.trim(),
    );
    expect(opts).toEqual(['L0', 'L1', 'L2']);
    expect(
      (el.querySelector('[data-testid="ri-mandate-form-title"]') as HTMLInputElement).value,
    ).toBe('Compression beyond momentum on EURUSD H1');
    // Every input has an accessible label.
    for (const input of el.querySelectorAll('input, select, textarea'))
      expect(input.closest('label') ?? el.querySelector(`label[for="${input.id}"]`)).not.toBeNull();
  });

  it('emits the edited spec (budgets, tools, expiry in UTC)', async () => {
    const { fixture, el, emitted } = await make();
    typeInto(el.querySelector('[data-testid="ri-mandate-form-trials"]'), '12');
    typeInto(
      el.querySelector('[data-testid="ri-mandate-form-tools"]'),
      'memory.search, ledger.freshness',
    );
    typeInto(el.querySelector('[data-testid="ri-mandate-form-expires"]'), '2027-01-02T03:04');
    fixture.detectChanges();
    const last = emitted.at(-1)!;
    expect(last.budgetTrials).toBe(12);
    expect(last.allowedTools).toEqual(['memory.search', 'ledger.freshness']);
    expect(last.expiresAtUtc).toBe('2027-01-02T03:04:00.000Z');
  });

  it('narrow mode keeps eligibility read-only', async () => {
    const { el } = await make('L3', true);
    expect(el.textContent).toContain('Narrowing keeps the eligible material');
    const disabled = [...el.querySelectorAll('input')].filter((i) => i.disabled);
    expect(disabled.length).toBe(4);
  });

  it('issue mode offers programme and question pickers; a value the lists lack is named, never guessed', async () => {
    TestBed.configureTestingModule({ imports: [RiMandateFormComponent] });
    const fixture = TestBed.createComponent(RiMandateFormComponent);
    const emitted: MandateSpec[] = [];
    const searches: string[] = [];
    fixture.componentInstance.specChange.subscribe((s) => emitted.push(s));
    fixture.componentInstance.questionSearch.subscribe((s) => searches.push(s));
    const programmeSearches: string[] = [];
    let moreQ = 0;
    let moreP = 0;
    fixture.componentInstance.programmeSearch.subscribe((s) => programmeSearches.push(s));
    fixture.componentInstance.moreQuestions.subscribe(() => moreQ++);
    fixture.componentInstance.morePrograms.subscribe(() => moreP++);
    fixture.componentRef.setInput('initial', {
      ...specFromMandate(riMandate()),
      programmeId: 99,
      questionId: null,
    });
    fixture.componentRef.setInput('linkable', true);
    fixture.componentRef.setInput('programmeOptions', [
      { id: 3, label: '#3 EURUSD H1 edge programme' },
    ]);
    fixture.componentRef.setInput('questionOptions', [
      { id: 41, label: '#41 Does compression add?' },
    ]);
    fixture.componentRef.setInput(
      'questionsNote',
      '1 of 140 questions listed — show more, or narrow them with the search.',
    );
    fixture.componentRef.setInput('questionsMore', true);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const prog = el.querySelector('[data-testid="ri-mandate-form-programme"]') as HTMLSelectElement;
    expect([...prog.options].map((o) => o.textContent?.trim())).toEqual([
      'None',
      'Programme #99 — not in the list read (hidden from you, missing or not shown)',
      '#3 EURUSD H1 edge programme',
    ]);
    expect(
      el.querySelector('[data-testid="ri-mandate-form-question-note"]')!.textContent,
    ).toContain('1 of 140');
    const q = el.querySelector('[data-testid="ri-mandate-form-question"]') as HTMLSelectElement;
    q.selectedIndex = 1;
    q.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(emitted.at(-1)!.questionId).toBe(41);
    expect(emitted.at(-1)!.programmeId).toBe(99);
    typeInto(el.querySelector('[data-testid="ri-mandate-form-question-search"]'), 'momentum');
    expect(searches.at(-1)).toBe('momentum');
    // Gaps round 2: the programme list is searched on the server too, and both lists page ("Show more").
    typeInto(el.querySelector('[data-testid="ri-mandate-form-programme-search"]'), '#3');
    expect(programmeSearches.at(-1)).toBe('#3');
    expect(el.querySelector('[data-testid="ri-mandate-form-programme-more"]')).toBeNull();
    (
      el.querySelector('[data-testid="ri-mandate-form-question-more"]') as HTMLButtonElement
    ).click();
    expect(moreQ).toBe(1);
    expect(moreP).toBe(0);
    for (const input of el.querySelectorAll('input, select, textarea'))
      expect(input.closest('label') ?? el.querySelector(`label[for="${input.id}"]`)).not.toBeNull();
  });

  it('narrow / extend show the programme and question as kept, not as pickers', async () => {
    const { el } = await make('L3', true);
    expect(el.querySelector('[data-testid="ri-mandate-form-programme"]')).toBeNull();
    expect(el.querySelector('[data-testid="ri-mandate-form-links-kept"]')!.textContent).toContain(
      'programme #3',
    );
  });
});
