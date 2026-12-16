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
});
