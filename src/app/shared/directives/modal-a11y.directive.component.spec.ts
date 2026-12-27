import { describe, it, expect, afterEach } from 'vitest';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ModalA11yDirective } from './modal-a11y.directive';

@Component({
  standalone: true,
  imports: [ModalA11yDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button id="trigger" type="button">open</button>
    @if (open()) {
      <div
        id="dlg"
        role="dialog"
        appModalA11y
        (dismiss)="dismissed = dismissed + 1; open.set(false)"
      >
        <button id="first" type="button">first</button>
        <button id="safe" type="button" data-autofocus>cancel</button>
        @if (menu()) {
          <div appModalA11y [appModalA11yTrap]="false" (dismiss)="menu.set(false)">
            <button id="option" type="button">pick</button>
          </div>
        }
        <button id="last" type="button">confirm</button>
      </div>
    }
    @if (inner()) {
      <div
        id="inner"
        role="dialog"
        appModalA11y
        (dismiss)="innerDismissed = innerDismissed + 1; inner.set(false)"
      >
        <button id="inner-btn" type="button">ok</button>
      </div>
    }
  `,
})
class HostComponent {
  readonly open = signal(false);
  readonly inner = signal(false);
  readonly menu = signal(false);
  dismissed = 0;
  innerDismissed = 0;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

const press = (target: EventTarget, key: string, shiftKey = false) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
  );

describe('ModalA11yDirective', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function openDialog() {
    const fixture = TestBed.configureTestingModule({ imports: [HostComponent] }).createComponent(
      HostComponent,
    );
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('#trigger') as HTMLButtonElement).focus();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await tick();
    return { fixture, el };
  }

  it('moves focus to the [data-autofocus] element when it opens', async () => {
    const { el } = await openDialog();
    expect(document.activeElement).toBe(el.querySelector('#safe'));
  });

  it('dismisses on Escape even when focus is outside the dialog, exactly once', async () => {
    const { fixture, el } = await openDialog();
    (el.querySelector('#trigger') as HTMLButtonElement).focus();
    press(document.body, 'Escape');
    expect(fixture.componentInstance.dismissed).toBe(1);
  });

  it('dismisses once when Escape is pressed inside (host + document listeners)', async () => {
    const { fixture, el } = await openDialog();
    press(el.querySelector('#safe')!, 'Escape');
    expect(fixture.componentInstance.dismissed).toBe(1);
  });

  it('returns focus to the trigger when it closes', async () => {
    const { fixture, el } = await openDialog();
    press(el.querySelector('#safe')!, 'Escape');
    fixture.detectChanges();
    expect(el.querySelector('#dlg')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('#trigger'));
  });

  it('closes a native modal dialog before it hands focus back', async () => {
    @Component({
      imports: [ModalA11yDirective],
      changeDetection: ChangeDetectionStrategy.OnPush,
      template: `
        <button id="trigger" type="button">open</button>
        @if (open()) {
          <dialog open appModalA11y><button type="button">inside</button></dialog>
        }
      `,
    })
    class NativeHost {
      readonly open = signal(false);
    }
    const fixture = TestBed.createComponent(NativeHost);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    fixture.detectChanges();
    const trigger = el.querySelector<HTMLElement>('#trigger')!;
    trigger.focus();
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await tick();
    const order: string[] = [];
    el.querySelector('dialog')!.close = () => void order.push('closed');
    trigger.addEventListener('focus', () => order.push('focus back'));
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(order).toEqual(['closed', 'focus back']);
    el.remove();
  });

  it('lets Tab exit a nested menu without releasing the parent dialog’s focus trap', async () => {
    const { fixture, el } = await openDialog();
    fixture.componentInstance.menu.set(true);
    fixture.detectChanges();
    // jsdom has no layout. Give the buttons visible rectangles for focus navigation.
    for (const button of el.querySelectorAll('#dlg button')) {
      Object.defineProperty(button, 'getClientRects', { value: () => [new DOMRect()] });
    }
    const option = el.querySelector<HTMLButtonElement>('#option')!;
    option.focus();
    expect(press(option, 'Tab')).toBe(true);
    const last = el.querySelector<HTMLButtonElement>('#last')!;
    last.focus();
    expect(press(last, 'Tab')).toBe(false);
    expect(document.activeElement).toBe(el.querySelector('#first'));
    press(document.activeElement!, 'Escape');
    fixture.detectChanges();
    expect(el.querySelector('#option')).toBeNull();
    expect(el.querySelector('#dlg')).not.toBeNull();
  });

  it('only the topmost dialog answers Escape', async () => {
    const { fixture, el } = await openDialog();
    fixture.componentInstance.inner.set(true);
    fixture.detectChanges();
    await tick();
    press(el.querySelector('#inner-btn')!, 'Escape');
    fixture.detectChanges();
    expect(el.querySelector('#inner')).toBeNull();
    expect(fixture.componentInstance.innerDismissed).toBe(1);
    expect(fixture.componentInstance.dismissed).toBe(0);
    expect(el.querySelector('#dlg')).not.toBeNull();
  });
});
