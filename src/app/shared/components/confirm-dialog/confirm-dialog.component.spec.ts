import { afterEach, describe, it, expect, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ConfirmDialogComponent } from './confirm-dialog.component';

// Review A15 (2026-11-16): one confirmation, one emit, even when the caller never sets loading.
describe('ConfirmDialogComponent (confirm latch)', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('a double confirm emits once, and the latch lifts after the fallback window', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ imports: [ConfirmDialogComponent] });
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.detectChanges();
    const dialog = fixture.componentInstance;
    let emits = 0;
    dialog.confirm.subscribe(() => emits++);

    dialog.onConfirm();
    dialog.onConfirm();
    expect(emits).toBe(1);

    vi.advanceTimersByTime(ConfirmDialogComponent.LATCH_FALLBACK_MS - 1);
    dialog.onConfirm();
    expect(emits).toBe(1);

    vi.advanceTimersByTime(1);
    dialog.onConfirm();
    expect(emits).toBe(2);
    fixture.destroy();
  });
});

describe('ConfirmDialogComponent (template)', () => {
  function render() {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.componentRef.setInput('title', 'Cancel order');
    fixture.componentRef.setInput('message', 'Cancel this pending order?');
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const confirm = vi.fn();
    const cancel = vi.fn();
    fixture.componentInstance.confirm.subscribe(confirm);
    fixture.componentInstance.cancelled.subscribe(cancel);
    return { fixture, root, confirm, cancel };
  }

  it('renders the supplied title and message', () => {
    const { root } = render();
    expect(root.querySelector('h3')?.textContent).toBe('Cancel order');
    expect(root.querySelector('p')?.textContent).toBe('Cancel this pending order?');
  });

  it('starts focus on Cancel, not on confirmation', async () => {
    const { root } = render();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(root.querySelector('.btn-secondary')),
    );
  });

  it('confirms once on a double click and enables retry when loading ends', () => {
    const { fixture, root, confirm, cancel } = render();
    const button = root.querySelector<HTMLButtonElement>('.btn-primary')!;
    button.click();
    button.click();
    fixture.detectChanges();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });

  it('cancels on Escape, but not while a request is in flight', () => {
    const { fixture, confirm, cancel } = render();
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    escape();
    expect(cancel).not.toHaveBeenCalled();
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    escape();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('names and describes the modal with the visible title and body', () => {
    const { root } = render();
    const modal = root.querySelector('[role="dialog"]')!;
    expect(modal.getAttribute('aria-modal')).toBe('true');
    expect(modal.getAttribute('aria-labelledby')).toBe(root.querySelector('h3')!.id);
    expect(modal.getAttribute('aria-describedby')).toBe(root.querySelector('.dialog-body')!.id);
  });

  it('names the safe button as the caller asks, and refuses to confirm while confirmDisabled', () => {
    const { fixture, root, confirm } = render();
    fixture.componentRef.setInput('cancelLabel', 'Keep running');
    fixture.componentRef.setInput('confirmLabel', 'Cancel run #10');
    fixture.componentRef.setInput('confirmDisabled', true);
    fixture.detectChanges();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.dialog-actions button')];
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(['Keep running', 'Cancel run #10']);
    expect(buttons[1].disabled).toBe(true);
    fixture.componentInstance.onConfirm();
    expect(confirm).not.toHaveBeenCalled();
    fixture.componentRef.setInput('confirmDisabled', false);
    fixture.detectChanges();
    expect(buttons[1].disabled).toBe(false);
    buttons[1].click();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
