import { expectTableFocus } from '../../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { riMandate } from '../../testing/ri-fixtures';
import { RiBudgetComponent } from './ri-budget.component';

describe('RiBudgetComponent (spent vs remaining)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiBudgetComponent>;
  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('lets the keyboard reach budget use', () => {
    const m = riMandate();
    TestBed.configureTestingModule({ imports: [RiBudgetComponent] });
    fixture = TestBed.createComponent(RiBudgetComponent);
    fixture.componentRef.setInput('budget', m.budget);
    fixture.componentRef.setInput('spent', m.spent);
    fixture.detectChanges();
    expectTableFocus(fixture.nativeElement.querySelector('table'), 'Mandate budgets');
  });

  it('shows each dimension with a labelled meter and the words', () => {
    const m = riMandate();
    TestBed.configureTestingModule({ imports: [RiBudgetComponent] });
    fixture = TestBed.createComponent(RiBudgetComponent);
    fixture.componentRef.setInput('budget', m.budget);
    fixture.componentRef.setInput('spent', m.spent);
    fixture.componentRef.setInput('reserved', m.reserved);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const compute = el.querySelector('[data-testid="ri-budget-computeSeconds"]')!;
    // 5400 + 900 of 7200 = 88 % → warn.
    expect(compute.textContent).toContain('88 %');
    expect(compute.querySelector('.tone-warn')).not.toBeNull();
    expect(compute.querySelector('meter')!.getAttribute('aria-label')).toContain(
      'Compute used 88 %',
    );
    expect(compute.textContent).toContain('left');
    const trials = el.querySelector('[data-testid="ri-budget-trials"]')!;
    expect(trials.textContent).toContain('12 spent + 2 reserved of 40');
  });

  it('a dimension without a budget says so', () => {
    TestBed.configureTestingModule({ imports: [RiBudgetComponent] });
    fixture = TestBed.createComponent(RiBudgetComponent);
    const zero = { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 };
    fixture.componentRef.setInput('budget', zero);
    fixture.componentRef.setInput('spent', zero);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="ri-budget-llmTokens"]')!.textContent).toContain(
      'no budget',
    );
    expect(el.querySelector('meter')).toBeNull();
  });
});
