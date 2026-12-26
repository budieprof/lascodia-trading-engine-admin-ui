import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';

import { NotificationService } from '@core/notifications/notification.service';
import { ToastContainerComponent } from './toast-container.component';

describe('ToastContainerComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('a click closes an ordinary toast; a sticky one closes only with its button', () => {
    TestBed.configureTestingModule({
      imports: [ToastContainerComponent],
      providers: [provideRouter([])],
    });
    const notify = TestBed.inject(NotificationService);
    const fixture = TestBed.createComponent(ToastContainerComponent);
    const host = fixture.nativeElement as HTMLElement;
    const toasts = () => Array.from(host.querySelectorAll<HTMLElement>('.toast'));
    notify.info('plain');
    notify.stickyError('ticket 6724');
    fixture.detectChanges();
    expect(toasts()).toHaveLength(2);

    toasts().forEach((t) => t.click());
    fixture.detectChanges();
    expect(toasts().map((t) => t.querySelector('.toast-message')?.textContent?.trim())).toEqual([
      'ticket 6724',
    ]);

    host.querySelector<HTMLButtonElement>('.toast-close')?.click();
    fixture.detectChanges();
    expect(toasts()).toHaveLength(0);
  });
});
