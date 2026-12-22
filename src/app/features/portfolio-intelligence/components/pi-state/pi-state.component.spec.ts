import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStateComponent } from './pi-state.component';

describe('app-pi-state — the one state path of the PI area', () => {
  beforeAll(async () => resolveJitResources());
  let f: ComponentFixture<PiStateComponent> | null = null;
  afterEach(() => {
    f?.destroy();
    f = null;
  });

  function render(inputs: Record<string, unknown>): HTMLElement {
    TestBed.configureTestingModule({ imports: [PiStateComponent] });
    f = TestBed.createComponent(PiStateComponent);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  const q = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`);

  it('loading is a skeleton inside rs-panel-loading', () => {
    const el = render({ state: { status: 'loading', message: null } });
    expect(q(el, 'rs-panel-loading')).not.toBeNull();
  });

  it('unavailable keeps the page test id and prefers the page words', () => {
    const el = render({
      state: { status: 'unavailable', message: 'comparisons wording' },
      unavailableTestId: 'pi-props-unavailable',
      unavailableText: 'This engine does not serve proposals yet.',
    });
    const box = q(el, 'pi-props-unavailable')!;
    expect(box.textContent).toContain('Not available yet');
    expect(box.textContent).toContain('This engine does not serve proposals yet.');
    expect(box.textContent).not.toContain('comparisons wording');
  });

  it('not found reads hidden-or-missing (the same words for both)', () => {
    const el = render({ state: { status: 'notFound', message: null } });
    expect(el.textContent).toContain('Hidden from you or does not exist');
  });

  it('a failure is never empty: error keeps the engine words', () => {
    const el = render({ state: { status: 'error', message: 'The engine refused.' } });
    expect(q(el, 'rs-panel-error')!.textContent).toContain('The engine refused.');
    expect(q(el, 'rs-panel-empty')).toBeNull();
  });

  it('ready / idle render nothing', () => {
    const el = render({ state: { status: 'ready', message: null } });
    expect(el.textContent!.trim()).toBe('');
  });
});
