import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MdReasonDialogComponent } from './md-reason-dialog.component';

const settle = () => new Promise((r) => setTimeout(r, 0));

@Component({
  standalone: true,
  imports: [MdReasonDialogComponent],
  template: `
    <button id="trigger" type="button">open</button>
    <app-md-reason-dialog
      [open]="open()"
      title="Pause EURUSD"
      message="Live consumers use the designated source only."
      [problems]="problems()"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="got.set($event)"
      (cancelled)="cancelled.set(cancelled() + 1)"
    >
      <input id="extra" />
    </app-md-reason-dialog>
  `,
})
class HostComponent {
  readonly open = signal(true);
  readonly problems = signal<string[]>([]);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly got = signal<string | null>(null);
  readonly cancelled = signal(0);
}

describe('MdReasonDialogComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let el: HTMLElement;

  async function setup(): Promise<void> {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    fixture.detectChanges();
    await settle();
  }

  afterEach(() => {
    el?.remove();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  const confirmBtn = () =>
    el.querySelector<HTMLButtonElement>('[data-testid="md-reason-confirm"]')!;
  const reason = () => el.querySelector<HTMLTextAreaElement>('[data-testid="md-reason"]')!;
  async function type(text: string): Promise<void> {
    reason().value = text;
    reason().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await settle();
  }

  it('is a labelled modal dialog that starts on the first field', async () => {
    // jsdom lays nothing out; appModalA11y only focuses elements with client rects.
    const rects = vi
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList);
    try {
      await setup();
      const dialog = el.querySelector('[role="dialog"]')!;
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(el.querySelector(`#${dialog.getAttribute('aria-labelledby')}`)!.textContent).toContain(
        'Pause EURUSD',
      );
      expect(document.activeElement?.id).toBe('extra');
    } finally {
      rects.mockRestore();
    }
  });

  it('confirms only with a reason of at least 5 characters, trimmed', async () => {
    await setup();
    expect(confirmBtn().disabled).toBe(true);
    await type('abc');
    expect(confirmBtn().disabled).toBe(true);
    expect(el.textContent).toContain('at least 5 characters');
    await type('  feed is late  ');
    expect(confirmBtn().disabled).toBe(false);
    confirmBtn().click();
    expect(host.got()).toBe('feed is late');
  });

  it('stays disabled while the caller reports problems or a call is in flight', async () => {
    await setup();
    await type('feed is late');
    host.problems.set(['Duration: 1 to 240']);
    fixture.detectChanges();
    expect(confirmBtn().disabled).toBe(true);
    expect(el.textContent).toContain('Duration: 1 to 240');
    host.problems.set([]);
    host.busy.set(true);
    fixture.detectChanges();
    expect(confirmBtn().disabled).toBe(true);
    expect(confirmBtn().textContent).toContain('Sending');
  });

  it('shows the engine refusal and does not cancel while busy', async () => {
    await setup();
    host.error.set('An override lasts at most 240 minutes.');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="md-reason-error"]')!.textContent).toContain(
      '240 minutes',
    );
    host.busy.set(true);
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.cancelled()).toBe(0);
    host.busy.set(false);
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.cancelled()).toBe(1);
  });

  it('starts every opening with an empty reason', async () => {
    await setup();
    await type('first reason');
    host.open.set(false);
    fixture.detectChanges();
    host.open.set(true);
    fixture.detectChanges();
    await settle();
    expect(reason().value).toBe('');
  });
});
