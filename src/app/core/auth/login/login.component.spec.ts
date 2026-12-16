import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ThemeService } from '@core/theme/theme.service';
import { AuthService } from '../auth.service';
import { BffSessionService } from '../bff-session.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  it('shows a delayed sign-in refusal and re-enables the form without another click', async () => {
    const result = new Subject<{ status: false; message: string }>();
    const loginAdmin = vi.fn(() => result);
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { mode: 'legacy', loginAdmin } },
        { provide: BffSessionService, useValue: {} },
        { provide: ThemeService, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const enter = (selector: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    enter('#username', 'test-user');
    enter('#adminPassword', 'test-password');
    const submit = el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    submit.click();
    await fixture.whenStable();
    expect(loginAdmin).toHaveBeenCalledWith('test-user', 'test-password');
    expect(submit.disabled).toBe(true);

    result.next({ status: false, message: 'Sign-in refused' });
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Sign-in refused');
    expect(submit.disabled).toBe(false);
  });
});
