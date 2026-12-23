import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountPickerComponent } from './pi-account-picker.component';

const LIST = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';

describe('app-pi-account-picker — a picker, with the id box as its fallback', () => {
  beforeAll(async () => resolveJitResources());
  let f: ComponentFixture<PiAccountPickerComponent> | null = null;
  let http: HttpTestingController | null = null;
  afterEach(() => {
    http?.verify();
    f?.destroy();
    f = null;
  });

  function render(value: number | null): HTMLElement {
    TestBed.configureTestingModule({
      imports: [PiAccountPickerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(PiAccountPickerComponent);
    f.componentRef.setInput('value', value);
    f.componentRef.setInput('testId', 'pi-x-account');
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('lists the accounts; choosing one emits its id, "All accounts" emits null', () => {
    const el = render(null);
    const req = http!.expectOne(LIST);
    expect(req.request.body.filter).toEqual({});
    req.flush({
      status: true,
      responseCode: '00',
      data: { data: [{ id: 7, accountName: 'Exness Real9', currency: 'USD' }], pager: {} },
    });
    f!.detectChanges();
    const sel = el.querySelector('[data-testid="pi-x-account"]') as HTMLSelectElement;
    expect(sel.tagName).toBe('SELECT');
    expect(sel.textContent).toContain('#7 Exness Real9 · USD');
    const seen: (number | null)[] = [];
    f!.componentInstance.valueChange.subscribe((v) => seen.push(v));
    f!.componentInstance.pick('7');
    f!.componentInstance.pick('');
    expect(seen).toEqual([7, null]);
  });

  it('a refused list keeps the id box (portfolio.read-only people still filter)', () => {
    const el = render(9);
    http!.expectOne(LIST).flush({ status: false, data: null, responseCode: '-403', message: 'no' });
    f!.detectChanges();
    const box = el.querySelector('[data-testid="pi-x-account"]') as HTMLInputElement;
    expect(box.tagName).toBe('INPUT');
    expect(box.value).toBe('9');
    const bad: string[] = [];
    f!.componentInstance.invalidText.subscribe((t) => bad.push(t));
    f!.componentInstance.pick('x7');
    expect(bad).toEqual(['x7']);
  });
});
