import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ReasonDialogComponent } from './reason-dialog.component';

const settle = () => new Promise((r) => setTimeout(r, 0));

function open(inputs: Record<string, unknown> = {}) {
  TestBed.configureTestingModule({ imports: [ReasonDialogComponent] });
  const f = TestBed.createComponent(ReasonDialogComponent);
  f.componentRef.setInput('open', true);
  f.componentRef.setInput('title', 'Pause admissions');
  for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const confirmed: string[] = [];
  let cancelled = 0;
  f.componentInstance.confirmed.subscribe((r) => confirmed.push(r));
  f.componentInstance.cancelled.subscribe(() => cancelled++);
  return { f, el, confirmed, cancelled: () => cancelled };
}

async function type(f: { detectChanges(): void }, el: HTMLElement, text: string) {
  const ta = el.querySelector('[data-testid="rs-reason"]') as HTMLTextAreaElement;
  ta.value = text;
  ta.dispatchEvent(new Event('input'));
  f.detectChanges();
  await settle();
  f.detectChanges();
}

describe('ReasonDialogComponent — no audited change from one click', () => {
  it('confirm stays disabled until the reason is long enough, then emits the trimmed reason', async () => {
    const { f, el, confirmed } = open();
    const btn = () => el.querySelector('[data-testid="rs-reason-confirm"]') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    await type(f, el, 'abc');
    expect(btn().disabled).toBe(true);
    await type(f, el, '  Maintenance window  ');
    expect(btn().disabled).toBe(false);
    btn().click();
    expect(confirmed).toEqual(['Maintenance window']);
  });

  it("the caller's problems keep it disabled; the engine refusal is shown in place", async () => {
    const { f, el } = open({ problems: ['Pick a release id.'], error: 'Stale version: reload.' });
    await type(f, el, 'Good reason here');
    expect(
      (el.querySelector('[data-testid="rs-reason-confirm"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(el.textContent).toContain('Pick a release id.');
    expect(el.querySelector('[data-testid="rs-reason-error"]')!.textContent).toContain(
      'Stale version',
    );
  });

  it('Escape and Cancel cancel; busy blocks both', async () => {
    const { f, el, cancelled } = open();
    const dlg = el.querySelector('[role="dialog"]') as HTMLElement;
    dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(cancelled()).toBeGreaterThanOrEqual(1);
    const before = cancelled();
    f.componentRef.setInput('busy', true);
    f.detectChanges();
    f.componentInstance.cancel();
    expect(cancelled()).toBe(before);
    expect(
      (el.querySelector('[data-testid="rs-reason-confirm"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('renders nothing while closed', () => {
    const { f, el } = open();
    f.componentRef.setInput('open', false);
    f.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('a typed word keeps confirm disabled until it matches, with no error before anything is typed', async () => {
    const { f, el, confirmed } = open({ word: 'ROLLBACK', initialFocus: 'cancel' });
    const btn = () => el.querySelector('[data-testid="rs-reason-confirm"]') as HTMLButtonElement;
    expect(el.querySelector('[data-testid="rs-reason-word"]')).not.toBeNull();
    expect(el.querySelector('.problem')).toBeNull();
    await type(f, el, 'Live model misbehaving');
    expect(btn().disabled).toBe(true);
    const word = el.querySelector('[data-testid="typed-confirm"]') as HTMLInputElement;
    word.value = 'rollback';
    word.dispatchEvent(new Event('input'));
    f.detectChanges();
    await settle();
    f.detectChanges();
    expect(btn().disabled).toBe(true);
    word.value = 'ROLLBACK';
    word.dispatchEvent(new Event('input'));
    f.detectChanges();
    await settle();
    f.detectChanges();
    expect(btn().disabled).toBe(false);
    btn().click();
    expect(confirmed).toEqual(['Live model misbehaving']);
  });

  it('initialFocus="cancel" marks Cancel as the safe autofocus; wide widens the dialog', () => {
    const { el } = open({ initialFocus: 'cancel', width: 'wide' });
    const cancel = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    )!;
    expect(cancel.hasAttribute('data-autofocus')).toBe(true);
    expect(el.querySelector('[role="dialog"]')!.classList.contains('wide')).toBe(true);
  });
});
