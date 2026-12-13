import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '@core/auth/auth.service';
import { ExecutionApiService } from '../execution-api.service';
import { StrategyExecutionCardComponent } from './strategy-execution-card.component';

function edit() {
  const allowed = signal(true);
  const activeTenant = signal({ id: 9, name: 'Synthetic desk' });
  const user = signal({ passportId: 'operator' });
  const reply = new Subject<{ status: boolean; message: string }>();
  const setStrategyAlgorithm = vi.fn(() => reply);
  TestBed.configureTestingModule({
    imports: [StrategyExecutionCardComponent],
    providers: [
      { provide: ExecutionApiService, useValue: { setStrategyAlgorithm } },
      {
        provide: AuthService,
        useValue: {
          activeTenant,
          user,
          impersonation: signal(null),
          hasPermission: allowed,
          hasAnyPermission: allowed,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(StrategyExecutionCardComponent);
  fixture.componentRef.setInput('strategyId', 101);
  fixture.componentRef.setInput('current', 'TWAP');
  fixture.componentRef.setInput('currentParamsJson', '{"durationSeconds":300,"slices":4}');
  fixture.detectChanges();
  const card = fixture.componentInstance;
  card.slices.set(8);
  (fixture.nativeElement.querySelector('button.btn-primary') as HTMLButtonElement).click();
  fixture.detectChanges();
  expect(card.confirm()).toBe(true);
  return { fixture, card, activeTenant, user, allowed, reply, setStrategyAlgorithm };
}

describe('strategy execution confirmation', () => {
  it.each(['strategy', 'organisation', 'operator', 'permission', 'script', 'policy', 'edit'])(
    'refuses a stale confirmation after a change of %s',
    (change) => {
      const { fixture, card, activeTenant, user, allowed, setStrategyAlgorithm } = edit();
      if (change === 'strategy') fixture.componentRef.setInput('strategyId', 102);
      if (change === 'organisation') activeTenant.set({ id: 10, name: 'Other desk' });
      if (change === 'operator') user.set({ passportId: 'other' });
      if (change === 'permission') allowed.set(false);
      if (change === 'script') fixture.componentRef.setInput('isScript', true);
      if (change === 'policy') fixture.componentRef.setInput('currentParamsJson', null);
      if (change === 'edit') card.slices.set(12);
      // A keyboard event may reach the callback before the next render.
      card.save();
      fixture.detectChanges();
      expect(setStrategyAlgorithm).not.toHaveBeenCalled();
      expect(card.confirm()).toBe(false);
      if (change === 'policy') {
        expect(card.slices()).toBeNull();
        expect(card.minutes()).toBeNull();
      }
    },
  );

  it('names the organisation and scope, sends the reviewed policy once and ignores a late reply', () => {
    const { fixture, card, reply, setStrategyAlgorithm } = edit();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Synthetic desk');
    expect(text).toContain('101');
    expect(text).toContain('all bound accounts');
    card.save();
    card.save();
    expect(setStrategyAlgorithm).toHaveBeenCalledTimes(1);
    expect(setStrategyAlgorithm).toHaveBeenCalledWith(101, {
      algorithm: 'TWAP',
      durationSeconds: 300,
      slices: 8,
      displayQuantity: null,
    });
    fixture.componentRef.setInput('strategyId', 102);
    fixture.detectChanges();
    reply.next({ status: true, message: 'Changed 101' });
    expect(card.message()).toBeNull();
    expect(card.busy()).toBe(false);
    expect(card.slices()).toBe(4);
  });
});
