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

// Tracker U2 (2026-12-24): a tall confirmation pushed Confirm below a 720 px screen. jsdom lays nothing out, so this
// pins the structure and the rules that make the body the one scrolling part; e2e/confirm-dialog-scroll.spec.ts
// checks the real layout in Chromium.
describe('ConfirmDialogComponent (short screens)', () => {
  const realResizeObserver = globalThis.ResizeObserver;
  let resizeCallbacks: Array<() => void> = [];

  afterEach(() => {
    globalThis.ResizeObserver = realResizeObserver;
    resizeCallbacks = [];
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  function render(fixtureSetup?: () => void) {
    fixtureSetup?.();
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.componentRef.setInput('title', 'Post this reopening event?');
    fixture.componentRef.setInput('message', 'A long explanation. '.repeat(40));
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  /** Every rule the component injected (emulated encapsulation adds attribute selectors). */
  function styleText(): string {
    return [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  }

  function rule(selector: string): string {
    const css = styleText();
    const re = new RegExp(`\\.${selector}(\\[[^\\]]+\\])?\\s*\\{([^}]*)\\}`, 'g');
    return [...css.matchAll(re)].map((m) => m[2]).join(';');
  }

  it('keeps the header and the actions outside the body, in order', () => {
    const { root } = render();
    const dialog = root.querySelector('[role="dialog"]')!;
    expect([...dialog.children].map((c) => c.className)).toEqual([
      'dialog-header',
      'dialog-body',
      'dialog-actions',
    ]);
    expect(dialog.querySelector('.dialog-body .dialog-actions')).toBeNull();
    expect(dialog.querySelector('.dialog-body h3')).toBeNull();
  });

  it('bounds the dialog to the overlay and lets only the body scroll', () => {
    render();
    expect(rule('overlay')).toMatch(/padding:/);
    const dialog = rule('dialog');
    expect(dialog).toMatch(/max-height:\s*100%/);
    expect(dialog).toMatch(/display:\s*flex/);
    expect(dialog).toMatch(/flex-direction:\s*column/);
    const body = rule('dialog-body');
    expect(body).toMatch(/overflow-y:\s*auto/);
    expect(body).toMatch(/min-height:\s*0/);
    expect(styleText()).toMatch(/\.dialog-actions[^{]*\{[^}]*flex:\s*none/);
  });

  it('keeps the initial focus on the safe button', async () => {
    const { root } = render();
    const cancel = root.querySelector<HTMLButtonElement>('.dialog-actions .btn-secondary')!;
    expect(cancel.hasAttribute('data-autofocus')).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
  });

  it('gives an overflowing body a Tab stop, and a short one none', () => {
    const { fixture, root } = render(() => {
      globalThis.ResizeObserver = class {
        constructor(private readonly cb: ResizeObserverCallback) {
          resizeCallbacks.push(() => this.cb([], this as unknown as ResizeObserver));
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    });
    const body = root.querySelector<HTMLElement>('.dialog-body')!;
    expect(body.hasAttribute('tabindex')).toBe(false);

    let scrollHeight = 900;
    Object.defineProperty(body, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(body, 'clientHeight', { configurable: true, get: () => 400 });
    resizeCallbacks.forEach((cb) => cb());
    fixture.detectChanges();
    expect(body.getAttribute('tabindex')).toBe('0');

    scrollHeight = 400;
    resizeCallbacks.forEach((cb) => cb());
    fixture.detectChanges();
    expect(body.hasAttribute('tabindex')).toBe(false);
  });

  it('returns focus to the trigger when it closes', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Post event';
    document.body.appendChild(trigger);
    trigger.focus();
    const { fixture, root } = render();
    const cancel = root.querySelector<HTMLButtonElement>('.btn-secondary')!;
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
    fixture.componentRef.setInput('open', false);
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);
  });
});
