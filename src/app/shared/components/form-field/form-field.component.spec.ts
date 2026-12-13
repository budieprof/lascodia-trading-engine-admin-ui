import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { describe, expect, it } from 'vitest';
import { FormFieldComponent, FormFieldControlDirective } from './form-field.component';

@Component({
  imports: [FormFieldComponent, FormFieldControlDirective, ReactiveFormsModule],
  template: `
    <app-form-field label="Quantity" hint="In lots" [required]="required()" [control]="control()">
      <input appFormFieldControl [formControl]="control()" />
    </app-form-field>
  `,
})
class FieldHostComponent {
  readonly required = signal(false);
  readonly control = signal(new FormControl('', [Validators.required, Validators.min(1)]));
}

describe('FormFieldComponent', () => {
  function render() {
    const fixture = TestBed.createComponent(FieldHostComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, input: root.querySelector('input')! };
  }

  it('labels the projected control', () => {
    const { input } = render();
    expect(input.labels?.[0].querySelector('.label')?.textContent?.trim()).toBe('Quantity');
  });

  it('only shows the required marker and aria-required when requested', () => {
    const { fixture, root, input } = render();
    expect(root.querySelector('.required')).toBeNull();
    expect(input.hasAttribute('aria-required')).toBe(false);
    fixture.componentInstance.required.set(true);
    fixture.detectChanges();
    expect(root.querySelector('.required')?.textContent).toBe('*');
    expect(input.getAttribute('aria-required')).toBe('true');
  });

  it('shows the hint instead of an error for an untouched invalid control', () => {
    const { root, input } = render();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBe(root.querySelector('.hint')!.id);
  });

  it('reads an already touched control on replacement and stops following the old one', () => {
    const { fixture, root } = render();
    const old = fixture.componentInstance.control();
    const next = new FormControl('', Validators.required);
    next.markAsTouched();
    fixture.componentInstance.control.set(next);
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Required');
    old.setValue('3');
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Required');
    next.reset();
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('updates the error and its accessible description on blur, edit and correction', () => {
    const { fixture, root, input } = render();
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('Required');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(alert!.id);
    expect(root.querySelector('.hint')).toBeNull();

    fixture.componentInstance.control().setValue('0');
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Must be at least 1');
    fixture.componentInstance.control().setValue('2');
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe(root.querySelector('.hint')!.id);
  });
});
