import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { TypedConfirmComponent, typedMatches } from './typed-confirm.component';

const settle = () => new Promise((r) => setTimeout(r, 0));

@Component({
  standalone: true,
  imports: [TypedConfirmComponent],
  template: `<app-typed-confirm word="REVOKE" [(typed)]="typed" />`,
})
class HostComponent {
  readonly typed = signal('');
}

describe('TypedConfirmComponent (shared by Research and Portfolio Intelligence)', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it('shows the word, labels the field and two-way binds what is typed', async () => {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    const input = el.querySelector('[data-testid="typed-confirm"]') as HTMLInputElement;
    const label = el.querySelector(`label[for="${input.id}"]`)!;
    expect(label.textContent).toContain('Type REVOKE to confirm');
    input.value = 'REVOKE';
    input.dispatchEvent(new Event('input'));
    f.detectChanges();
    expect(f.componentInstance.typed()).toBe('REVOKE');
  });

  it('gives every instance its own id (two dialogs on one page never share a label)', () => {
    TestBed.configureTestingModule({ imports: [TypedConfirmComponent] });
    const a = TestBed.createComponent(TypedConfirmComponent);
    const b = TestBed.createComponent(TypedConfirmComponent);
    expect(a.componentInstance.id).not.toBe(b.componentInstance.id);
  });

  it('typedMatches is exact (trimmed, case-sensitive)', () => {
    expect(typedMatches(' PAUSE ', 'PAUSE')).toBe(true);
    expect(typedMatches('pause', 'PAUSE')).toBe(false);
    expect(typedMatches(null, 'PAUSE')).toBe(false);
  });
});
