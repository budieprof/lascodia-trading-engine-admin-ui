import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { ChartPrefsService } from '../../workspace/chart-prefs.service';
import { DrawingStore } from '../drawing-store.service';
import { DEFAULT_STYLE, TOOLS, type Drawing, type DrawingKind } from '../model';
import { behaviorFor } from '../tools/registry';
import { DrawingToolbarComponent } from './drawing-toolbar.component';

/** A tool with on / off settings, and one without, from the registry itself. */
const withToggles = TOOLS.find((t) =>
  (behaviorFor(t.kind)?.options ?? []).some((o) => o.type === 'bool'),
)!.kind;
const withoutToggles = TOOLS.find(
  (t) => !(behaviorFor(t.kind)?.options ?? []).some((o) => o.type === 'bool'),
)!.kind;

const drawing = (kind: DrawingKind): Drawing => ({
  id: 'd1',
  kind,
  symbol: 'EURUSD',
  resolution: '60',
  points: [
    { time: 1, price: 1 },
    { time: 2, price: 2 },
    { time: 3, price: 3 },
  ],
  style: { ...DEFAULT_STYLE },
  locked: false,
  createdAt: 0,
});

describe('DrawingToolbarComponent — quick options (C13 contextual editing)', () => {
  let fixture: ComponentFixture<DrawingToolbarComponent>;
  let store: { readability: boolean; updateOptions: ReturnType<typeof vi.fn> };

  function mount(d: Drawing, readability = true): void {
    store = { readability, updateOptions: vi.fn() };
    TestBed.configureTestingModule({
      imports: [DrawingToolbarComponent],
      providers: [
        { provide: DrawingStore, useValue: store },
        { provide: ChartPrefsService, useValue: { setItem: vi.fn(), getItem: () => null } },
      ],
    });
    fixture = TestBed.createComponent(DrawingToolbarComponent);
    fixture.componentRef.setInput('drawing', d);
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => TestBed.resetTestingModule());

  it('keeps Options out of the legacy toolbar', () => {
    mount(drawing(withToggles), false);
    expect(el().querySelector('[data-testid="dt-quick"]')).toBeNull();
  });

  it('no Options button for a tool without on / off settings', () => {
    mount(drawing(withoutToggles));
    expect(el().querySelector('[data-testid="dt-quick"]')).toBeNull();
  });

  it('lists the tool’s own toggles with their state in words, and flips one as an option edit', () => {
    mount(drawing(withToggles));
    el().querySelector<HTMLButtonElement>('[data-testid="dt-quick"]')!.click();
    fixture.detectChanges();
    const items = [...el().querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')];
    expect(items.length).toBeGreaterThan(0);
    const first = items[0];
    const key = first.getAttribute('data-testid')!.replace('dt-quick-', '');
    const on = first.getAttribute('aria-checked') === 'true';
    expect(first.textContent).toContain(on ? 'on' : 'off');
    first.click();
    expect(store.updateOptions).toHaveBeenCalledWith('d1', { [key]: !on });
  });
});
