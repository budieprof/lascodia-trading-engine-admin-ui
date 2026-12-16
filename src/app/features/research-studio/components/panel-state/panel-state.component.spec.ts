import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import type { PanelState, PanelStatus } from '../../model/panel-state';
import { PanelStateComponent } from './panel-state.component';

function render(status: PanelStatus, message: string | null = null) {
  TestBed.configureTestingModule({ imports: [PanelStateComponent] });
  const f = TestBed.createComponent(PanelStateComponent);
  f.componentRef.setInput('state', { status, data: null, message } satisfies PanelState<unknown>);
  f.componentRef.setInput('emptyText', 'No bindings yet.');
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement };
}

describe('PanelStateComponent — distinct states, never "empty" on failure', () => {
  it.each(['loading', 'empty', 'error', 'forbidden', 'notFound', 'disabled'] as const)(
    '%s renders its own test id and only that one',
    (status) => {
      const { el } = render(status, 'engine words');
      expect(el.querySelector(`[data-testid="rs-panel-${status}"]`)).not.toBeNull();
      const all = el.querySelectorAll('[data-testid^="rs-panel-"]');
      expect(all.length).toBe(1);
    },
  );

  it('idle and ready render nothing', () => {
    for (const s of ['idle', 'ready'] as const) {
      TestBed.resetTestingModule();
      const { el } = render(s);
      expect(el.querySelector('[data-testid^="rs-panel-"]')).toBeNull();
    }
  });

  it('a failure is an alert with the engine words and a Retry that emits', () => {
    const { f, el } = render('error', 'database unavailable');
    const alert = el.querySelector('[data-testid="rs-panel-error"]')!;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('Could not load');
    expect(alert.textContent).toContain('database unavailable');
    let retried = 0;
    f.componentInstance.retry.subscribe(() => retried++);
    (alert.querySelector('button') as HTMLButtonElement).click();
    expect(retried).toBe(1);
  });

  it('forbidden offers no Retry (retrying cannot help); disabled names the operator', () => {
    let { el } = render('forbidden');
    expect(el.querySelector('[data-testid="rs-panel-forbidden"] button')).toBeNull();
    TestBed.resetTestingModule();
    ({ el } = render('disabled', 'runs are off'));
    expect(el.querySelector('[data-testid="rs-panel-disabled"]')!.textContent).toContain(
      'platform operator',
    );
  });

  it('empty uses the caller words and is a polite status', () => {
    const { el } = render('empty');
    const e = el.querySelector('[data-testid="rs-panel-empty"]')!;
    expect(e.textContent).toContain('No bindings yet.');
    expect(e.getAttribute('role')).toBe('status');
  });
});
