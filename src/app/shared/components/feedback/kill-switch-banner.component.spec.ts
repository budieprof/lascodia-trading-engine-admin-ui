import { describe, it, expect } from 'vitest';
import { signal, computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EMPTY } from 'rxjs';

import { KillSwitchService, type KillSwitchReadFailure } from '@core/services/kill-switch.service';
import { AuthService } from '@core/auth/auth.service';
import { KillSwitchBannerComponent } from './kill-switch-banner.component';

describe('KillSwitchBannerComponent (failure ≠ last known state)', () => {
  function create(engaged: boolean, failure: KillSwitchReadFailure | null) {
    const enabled = signal(engaged);
    const fake = {
      isGlobalEngaged: computed(() => enabled()),
      globalReadFailure: signal(failure).asReadonly(),
      getGlobal: () => EMPTY,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: KillSwitchService, useValue: fake },
        { provide: AuthService, useValue: { hasPermission: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(KillSwitchBannerComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const failing: KillSwitchReadFailure = {
    message: 'The engine could not be reached.',
    since: Date.now(),
  };

  it('shows nothing while the switch is off and readable', () => {
    expect(create(false, null).querySelector('.banner')).toBeNull();
  });

  it('shows the engaged alert while it is engaged and readable', () => {
    const el = create(true, null);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Global Kill Switch is engaged',
    );
    expect(el.querySelector('.stale')).toBeNull();
  });

  it('says the state is unknown when reads fail and the last known state was off', () => {
    const el = create(false, failing);
    const banner = el.querySelector('[data-testid="kill-switch-unknown"]');
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.textContent).toContain('state is unknown');
    expect(banner?.textContent).toContain('The engine could not be reached.');
  });

  it('keeps the engaged alert but marks it as last known when reads fail', () => {
    const el = create(true, failing);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('.stale')?.textContent).toContain('Last known state');
    expect(el.querySelector('[data-testid="kill-switch-unknown"]')).toBeNull();
  });
});
