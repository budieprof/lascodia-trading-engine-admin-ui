import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { TestBed } from '@angular/core/testing';

import { PiTypedConfirmComponent } from './pi-typed-confirm.component';
import { settle, typeInto } from '../../testing/pi-fixtures';

describe('PiTypedConfirmComponent', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it('shows the word, labels the field and reports what was typed', async () => {
    TestBed.configureTestingModule({ imports: [PiTypedConfirmComponent] });
    const f = TestBed.createComponent(PiTypedConfirmComponent);
    f.componentRef.setInput('word', 'CHANGE');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Type CHANGE to confirm');
    const input = el.querySelector('[data-testid="pi-typed-confirm"]') as HTMLInputElement;
    expect(el.querySelector('label')!.getAttribute('for')).toBe(input.id);
    typeInto(input, 'CHANGE');
    await settle();
    expect(f.componentInstance.typed()).toBe('CHANGE');
  });
});
