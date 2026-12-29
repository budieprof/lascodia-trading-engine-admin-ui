import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { of } from 'rxjs';
import { ChartDrawingsService } from '@core/services/chart-drawings.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { ChartPrefsService } from '../../workspace/chart-prefs.service';
import {
  ChartLinkedCharts,
  type ChartLinkedChartsDeps,
} from '../../pages/chart-analysis-page/chart-linked-charts';
import { DrawingToolbarComponent } from './drawing-toolbar.component';
import { appStorage } from '@core/storage/app-storage';
import { DrawingStore } from '../drawing-store.service';
import { DEFAULT_STYLE, type Drawing } from '../model';
import { DrawingGroups } from './drawing-groups.service';
import { ObjectTreeComponent } from './object-tree.component';
import { ChartAnalysisPageComponent } from '../../pages/chart-analysis-page/chart-analysis-page.component';

@Component({
  imports: [ObjectTreeComponent, DrawingToolbarComponent],
  template: `
    <div
      class="chart-area primary"
      tabindex="-1"
      (focusin)="focus()"
      (pointerdown)="linked.activate('main')"
      (keydown)="keyboard.onKeydown($event)"
    >
      <app-drawing-object-tree resolution="60" />
      <app-drawing-toolbar [drawing]="drawing" />
    </div>
  `,
})
class TreeHostComponent {
  drawing!: Drawing;
  linked!: ChartLinkedCharts;
  keyboard!: Pick<ChartAnalysisPageComponent['keyboard'], 'onKeydown'>;
  readonly focus = vi.fn(() => this.linked.activate('main'));
}

describe('C13 and C14 · Drawings list focus on the main chart', () => {
  beforeEach(() => {
    appStorage.setIdentity({ userKey: 'u13', tenantId: 4 });
    appStorage.clear();
  });
  afterEach(() => appStorage.setIdentity(null));

  function mount(count: number) {
    TestBed.configureTestingModule({
      imports: [TreeHostComponent],
      providers: [
        DrawingStore,
        DrawingGroups,
        { provide: ChartPrefsService, useValue: { getItem: () => null, setItem: vi.fn() } },
        {
          provide: FeatureFlagsService,
          useValue: { isOn: (k: string) => k === 'chart-readability' },
        },
        { provide: RealtimeService, useValue: null },
        {
          provide: ChartDrawingsService,
          useValue: {
            list: () => of({ status: true, data: [] }),
            sync: () => of({ status: true, data: [] }),
            syncOnUnload: vi.fn(),
          },
        },
      ],
    });
    const store = TestBed.inject(DrawingStore);
    store.setScope('EURUSD', '60');
    const add = () => store.add('horizontal-line', [{ time: 1000, price: 12 }], DEFAULT_STYLE);
    const a = add(),
      b = add();
    store.selectedId.set(null);
    const linked = new ChartLinkedCharts({
      symbol: signal('EURUSD'),
      resolution: signal('60'),
      mainLink: signal(1),
      drawingStore: store,
      comparePanels: signal(
        count === 2 ? [{ id: 'linked', symbol: 'GBPUSD', resolution: '15', link: 1 }] : [],
      ),
    } as unknown as ChartLinkedChartsDeps);
    const page = Object.create(ChartAnalysisPageComponent.prototype) as ChartAnalysisPageComponent;
    Object.assign(page, {
      linked,
      drawings: store,
      readability: true,
      technicalsOpen: signal(false),
      seasonalsOpen: signal(false),
      dockTab: signal(null),
    });
    const fixture = TestBed.createComponent(TreeHostComponent);
    Object.assign(fixture.componentInstance, {
      drawing: a,
      linked,
      keyboard: page['createKeyboard'](),
    });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const toolbar = el.querySelector<HTMLButtonElement>(
      'app-drawing-toolbar button[title="Settings"]',
    )!;
    const focus = fixture.componentInstance.focus;
    function click(button: HTMLButtonElement, init: MouseEventInit = {}) {
      button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      button.focus();
      expect(document.activeElement).toBe(button);
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
      fixture.detectChanges();
    }
    const pick = (n: number, init?: MouseEventInit) =>
      click(el.querySelectorAll<HTMLButtonElement>('.ot-row')[n], init);
    const bulk = (name: string) =>
      click(
        [...el.querySelectorAll<HTMLButtonElement>('.ot-bulk button')].find(
          (b) => b.textContent?.trim() === name,
        )!,
      );
    return { store, a, b, linked, fixture, el, focus, toolbar, pick, bulk };
  }

  describe.each([1, 2])('with %i chart(s)', (count) => {
    it('keeps both drawings through Hide, focus on the toolbar and Show', () => {
      const { store, pick, bulk, toolbar, focus } = mount(count);
      pick(0);
      pick(1, { ctrlKey: true });
      bulk('Hide');
      expect(store.symbolDrawings().every((d) => d.hidden)).toBe(true);
      toolbar.focus();
      expect(focus).toHaveBeenCalledTimes(4);
      expect(store.selectedIds().size).toBe(2);
      bulk('Show');
      expect(store.symbolDrawings().every((d) => !d.hidden)).toBe(true);
    });
    it.each(['ctrlKey', 'shiftKey'])(
      'collects hidden and off-interval rows with %s',
      (modifier) => {
        const { store, pick, fixture, a, b, toolbar } = mount(count);
        store.setMany([a.id, b.id], { hidden: true });
        store.update(a.id, { visibleOn: ['15'] });
        fixture.detectChanges();
        pick(0);
        pick(1, { [modifier]: true });
        toolbar.focus();
        expect(store.selectedIds()).toEqual(new Set([a.id, b.id]));
      },
    );
    it('removes a selected off-interval row with the Delete key', () => {
      const { store, pick, fixture, a, b } = mount(count);
      store.update(b.id, { visibleOn: ['15'] });
      fixture.detectChanges();
      pick(0);
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Delete', cancelable: true, bubbles: true }),
      );
      expect(store.symbolDrawings().map((d) => d.id)).toEqual([a.id]);
    });
    it('deletes only unlocked drawings with the list button', () => {
      const { store, pick, bulk, fixture, a, b } = mount(count);
      store.update(b.id, { locked: true });
      store.update(a.id, { visibleOn: ['15'] });
      fixture.detectChanges();
      pick(0);
      pick(1, { shiftKey: true });
      bulk('Delete');
      expect(store.symbolDrawings().map((d) => d.id)).toEqual([b.id]);
    });
    it('keeps a locked drawing when its own Remove button is pressed', () => {
      const { store, el, fixture, b } = mount(count);
      store.update(b.id, { locked: true });
      fixture.detectChanges();
      const remove = el.querySelector<HTMLButtonElement>(
        'app-drawing-object-tree button.ot-icon.danger',
      )!;
      expect(remove.disabled).toBe(true);
      remove.click();
      expect(store.symbolDrawings().map((d) => d.id)).toContain(b.id);
    });
    it('explains the locked Remove action only in the Drawings list', () => {
      const { store, el, fixture, b } = mount(count);
      store.update(b.id, { locked: true });
      fixture.componentInstance.drawing = store.symbolDrawings().find((d) => d.id === b.id)!;
      fixture.detectChanges();
      const reason = 'Unlock this drawing to remove it';
      const remove = el.querySelector<HTMLButtonElement>(
        'app-drawing-object-tree button.ot-icon.danger',
      )!;
      expect.soft(remove.title).toBe(reason);
      expect.soft(remove.getAttribute('aria-label')).toContain(reason);
      const toolbar = el.querySelector<HTMLButtonElement>(
        'app-drawing-toolbar button[title="Remove"]',
      )!;
      expect(toolbar.disabled).toBe(false);
    });
  });
});
