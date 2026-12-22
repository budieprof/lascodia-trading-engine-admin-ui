import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { settle, typeInto } from '../../testing/ri-fixtures';
import { RiTypedConfirmComponent } from './ri-typed-confirm.component';

@Component({
  standalone: true,
  imports: [RiTypedConfirmComponent],
  template: `<app-ri-typed-confirm word="REVOKE" [(typed)]="typed" />`,
})
class HostComponent {
  readonly typed = signal('');
}

describe('RiTypedConfirmComponent', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it('shows the word, labels the field and two-way binds what is typed', async () => {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    const input = el.querySelector('[data-testid="ri-typed-confirm"]') as HTMLInputElement;
    const label = el.querySelector(`label[for="${input.id}"]`)!;
    expect(label.textContent).toContain('REVOKE');
    typeInto(input, 'REVOKE');
    f.detectChanges();
    expect(f.componentInstance.typed()).toBe('REVOKE');
  });
});
