import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { NotebooksCardComponent } from './notebooks-card.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('NotebooksCardComponent — starting a session asks first (review 2026-12-16)', () => {
  let fixture: ComponentFixture<NotebooksCardComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('sends nothing on the first click; the confirmation names the quota, then starts', async () => {
    TestBed.configureTestingModule({
      imports: [NotebooksCardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.notebook'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebooksCardComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    http.expectOne(`${BASE}/notebooks`).flush(ok([]));
    http.expectOne(`${BASE}/notebooks/quota`).flush(ok(null));
    await render();

    (el.querySelector('[data-testid="rs-nb-start"]') as HTMLButtonElement).click();
    await render();
    http.expectNone((r) => r.method === 'POST');
    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Start a notebook session?');
    expect(dialog.textContent).toContain('quota');

    const confirm = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Start the session',
    )!;
    confirm.click();
    await render();
    const post = http.expectOne((r) => r.method === 'POST' && r.url === `${BASE}/notebooks`);
    expect(post.request.body).toEqual({});
    post.flush({ status: false, data: null, message: 'nope', responseCode: '-11' });
    await render();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });
});
