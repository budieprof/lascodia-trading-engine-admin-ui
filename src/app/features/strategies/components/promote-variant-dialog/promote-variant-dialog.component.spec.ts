import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { NotificationService } from '@core/notifications/notification.service';
import { AuditTrailService } from '@core/services/audit-trail.service';
import { StrategiesService } from '@core/services/strategies.service';
import { PromoteVariantDialogComponent } from './promote-variant-dialog.component';

function render() {
  const request = new Subject<never>();
  const promoteVariant = vi.fn(() => request);
  TestBed.configureTestingModule({
    imports: [PromoteVariantDialogComponent],
    providers: [
      { provide: StrategiesService, useValue: { promoteVariant } },
      { provide: AuditTrailService, useValue: {} },
      { provide: NotificationService, useValue: {} },
    ],
  });
  const fixture = TestBed.createComponent(PromoteVariantDialogComponent);
  fixture.componentRef.setInput('variant', { id: 17, name: 'Shadow' });
  const closed = vi.fn();
  fixture.componentInstance.closed.subscribe(closed);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const backdrop = el.querySelector<HTMLElement>('.modal-overlay')!;
  const cancel = el.querySelector<HTMLButtonElement>('.btn-secondary')!;
  const confirm = el.querySelector<HTMLButtonElement>('.btn-primary')!;
  const escape = () =>
    cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return { el, backdrop, cancel, confirm, escape, promoteVariant, closed, request };
}

describe('PromoteVariantDialogComponent', () => {
  it('focuses Cancel, ignores panel clicks and cancels on a direct backdrop hit', async () => {
    const { el, backdrop, cancel, promoteVariant, closed } = render();
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
    expect(backdrop.tabIndex).toBe(-1);
    el.querySelector('textarea')!.click();
    el.querySelector<HTMLElement>('[role="dialog"]')!.click();
    expect(closed).not.toHaveBeenCalled();
    backdrop.click();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(promoteVariant).not.toHaveBeenCalled();
  });

  it('cancels once on Escape without promoting', () => {
    const { escape, closed, promoteVariant } = render();
    escape();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(promoteVariant).not.toHaveBeenCalled();
  });

  it('keeps the dialog open while a promotion is pending, including on backdrop or Escape', () => {
    const { backdrop, confirm, escape, promoteVariant, closed, request } = render();
    confirm.click();
    backdrop.click();
    escape();
    expect(promoteVariant).toHaveBeenCalledExactlyOnceWith(17);
    expect(closed).not.toHaveBeenCalled();
    request.complete();
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
