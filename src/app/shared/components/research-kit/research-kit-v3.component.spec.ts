import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RkChipComponent } from './rk-chip.component';
import { RkConfirmActionComponent, type RkConfirmation } from './rk-confirm-action.component';
import {
  RkNoticeComponent,
  RkPagerComponent,
  RkSegmentedComponent,
  RkSwitchComponent,
} from './rk-controls.component';
import { RkFactGridComponent } from './rk-fact-grid.component';
import { RkKpiStripComponent } from './rk-kpi-strip.component';
import { RkSplitViewComponent } from './rk-split-view.component';
import { RkStackedBarComponent } from './rk-stacked-bar.component';
import { RkTabListComponent } from './rk-tab-list.component';
import { RkTimelineComponent } from './rk-timeline.component';
import { switchState } from './rk-states';

const settle = () => new Promise((r) => setTimeout(r, 0));

@Component({
  standalone: true,
  imports: [RkConfirmActionComponent],
  template: `
    <rk-confirm-action
      #ca
      label="Halt"
      summary="Halts the decision."
      testId="halt"
      [reason]="{ min: 10 }"
      [keepOpen]="true"
      [busy]="busy()"
      [error]="error()"
      [beforeOpen]="check()"
      (confirmedWith)="got.set($event)"
    >
      <p id="extra">projected form field</p>
    </rk-confirm-action>
  `,
})
class ConfirmV3Host {
  readonly ca = viewChild.required<RkConfirmActionComponent>('ca');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly check = signal<(() => string | null) | null>(null);
  readonly got = signal<RkConfirmation | null>(null);
}

@Component({
  standalone: true,
  imports: [RkSplitViewComponent],
  template: `
    <rk-split-view [open]="true" title="Binding #5" narrowMode="page" width="wide">
      <p id="master">list</p>
      <div rkDetail><p id="detail">detail</p></div>
    </rk-split-view>
  `,
})
class PageModeHost {}

function typeInto(el: HTMLElement, selector: string, value: string): void {
  const input = el.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('Research kit v3', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it('confirm action: reason gates Confirm, projected fields render, the dialog stays open on error and closes when the write settles', async () => {
    TestBed.configureTestingModule({ imports: [ConfirmV3Host] });
    const f = TestBed.createComponent(ConfirmV3Host);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    (el.querySelector('[data-testid="halt"]') as HTMLButtonElement).click();
    f.detectChanges();
    await settle();
    const confirm = el.querySelector('[data-testid="halt-confirm"]') as HTMLButtonElement;
    expect(el.querySelector('#extra')).not.toBeNull();
    expect(el.querySelector('rk-consequences')!.textContent).toContain('Cannot be undone.');
    expect(confirm.disabled).toBe(true);
    typeInto(el, '[data-testid="halt-reason"]', 'too short');
    f.detectChanges();
    expect(confirm.disabled).toBe(true);
    typeInto(el, '[data-testid="halt-reason"]', 'the decision used a stale price');
    f.detectChanges();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    f.detectChanges();
    expect(f.componentInstance.got()).toEqual({ reason: 'the decision used a stale price' });
    // keepOpen: the caller's write runs; the dialog stays.
    f.componentInstance.busy.set(true);
    f.detectChanges();
    await settle();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    f.componentInstance.error.set('The engine refused: the decision is already halted.');
    f.componentInstance.busy.set(false);
    f.detectChanges();
    await settle();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="halt-error"]')!.textContent).toContain('already halted');
    // A retry that succeeds closes it.
    f.componentInstance.error.set(null);
    f.componentInstance.busy.set(true);
    f.detectChanges();
    await settle();
    f.componentInstance.busy.set(false);
    f.detectChanges();
    await settle();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('confirm action: a beforeOpen refusal is shown beside the button and the dialog stays closed; openDialog opens from code', async () => {
    TestBed.configureTestingModule({ imports: [ConfirmV3Host] });
    const f = TestBed.createComponent(ConfirmV3Host);
    f.componentInstance.check.set(() => 'Read the halt state first.');
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    (el.querySelector('[data-testid="halt"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.textContent).toContain('Read the halt state first.');
    f.componentInstance.check.set(null);
    f.detectChanges(); // the host's new (null) check reaches the beforeOpen input first
    f.componentInstance.ca().openDialog();
    f.detectChanges();
    await settle();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('chip, fact, KPI tile and timeline links keep their query parameters', async () => {
    TestBed.configureTestingModule({
      imports: [RkChipComponent, RkFactGridComponent, RkKpiStripComponent, RkTimelineComponent],
      providers: [provideRouter([])],
    });
    const chip = TestBed.createComponent(RkChipComponent);
    chip.componentRef.setInput('label', 'Admission #22');
    chip.componentRef.setInput('kind', 'fact');
    chip.componentRef.setInput('route', ['/a', 22]);
    chip.componentRef.setInput('queryParams', { asOf: '2026-12-01T00:00:00Z' });
    chip.componentRef.setInput('testId', 'adm-22');
    chip.detectChanges();
    await settle();
    const a = (chip.nativeElement as HTMLElement).querySelector('a')!;
    expect(a.getAttribute('href')).toContain('/a/22?asOf=2026-12-01');
    expect(a.getAttribute('data-testid')).toBe('adm-22');

    const facts = TestBed.createComponent(RkFactGridComponent);
    facts.componentRef.setInput('facts', [
      {
        label: 'Stage',
        value: 'x',
        state: switchState(false),
        route: ['/s'],
        queryParams: { v: 2 },
      },
    ]);
    facts.detectChanges();
    await settle();
    const fa = (facts.nativeElement as HTMLElement).querySelector('a')!;
    expect(fa.getAttribute('href')).toBe('/s?v=2');
    expect(fa.textContent).toContain('Switched off');

    const kpi = TestBed.createComponent(RkKpiStripComponent);
    kpi.componentRef.setInput('kpis', [
      {
        label: 'Open',
        value: 3,
        route: ['/list'],
        queryParams: { state: 'open' },
        testId: 'k-open',
      },
    ]);
    kpi.componentRef.setInput('source', 'engine status');
    kpi.componentRef.setInput('testId', 'strip');
    kpi.detectChanges();
    await settle();
    const k = kpi.nativeElement as HTMLElement;
    expect(k.querySelector('a')!.getAttribute('href')).toBe('/list?state=open');
    expect(k.querySelector('[data-testid="strip"]')).not.toBeNull();
    // A source line without an as-of says only the source.
    expect(k.querySelector('.prov')!.textContent!.trim()).toBe('engine status');

    const tl = TestBed.createComponent(RkTimelineComponent);
    tl.componentRef.setInput('items', [
      {
        id: 1,
        at: null,
        title: 'Charged',
        details: ['source key k1', 'month 2026-12'],
        links: [
          { text: 'Charge #31', route: ['/c', 31], queryParams: { asOf: 'x' }, testId: 'tl-c' },
          { text: 'Admission #22', route: ['/a', 22] },
        ],
      },
    ]);
    tl.detectChanges();
    await settle();
    const t = tl.nativeElement as HTMLElement;
    expect(t.querySelectorAll('.detail')).toHaveLength(2);
    expect(t.querySelector('[data-testid="tl-c"]')!.getAttribute('href')).toBe('/c/31?asOf=x');
    expect(t.textContent).toContain('time not recorded');
  });

  it('tab list: ARIA tabs with arrows, groups and counts; segmented, switch, pager and notice', async () => {
    TestBed.configureTestingModule({
      imports: [
        RkTabListComponent,
        RkSegmentedComponent,
        RkSwitchComponent,
        RkPagerComponent,
        RkNoticeComponent,
      ],
    });
    const tabs = TestBed.createComponent(RkTabListComponent);
    tabs.componentRef.setInput('label', 'Views');
    tabs.componentRef.setInput('idPrefix', 'v');
    tabs.componentRef.setInput('tabs', [
      { id: 'a', label: 'Alternatives', group: 'Result' },
      { id: 'd', label: 'Divergence', group: 'Result', count: 2 },
      { id: 'x', label: 'Export', group: 'Data' },
    ]);
    tabs.componentRef.setInput('value', 'a');
    tabs.detectChanges();
    const tEl = tabs.nativeElement as HTMLElement;
    expect(tEl.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Views');
    expect(tEl.querySelectorAll('.divider')).toHaveLength(1);
    expect(tEl.querySelector('#v-a')!.getAttribute('aria-selected')).toBe('true');
    tEl
      .querySelector('[role="tablist"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    tabs.detectChanges();
    expect(tabs.componentInstance.value()).toBe('d');
    expect(tEl.querySelector('#v-d')!.textContent).toContain('2');

    const seg = TestBed.createComponent(RkSegmentedComponent);
    seg.componentRef.setInput('label', 'Window');
    seg.componentRef.setInput('options', [
      { value: '30', label: '30 d' },
      { value: '90', label: '90 d' },
    ]);
    seg.componentRef.setInput('value', '30');
    seg.detectChanges();
    const buttons = (seg.nativeElement as HTMLElement).querySelectorAll('button');
    buttons[1].click();
    seg.detectChanges();
    expect(seg.componentInstance.value()).toBe('90');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');

    const sw = TestBed.createComponent(RkSwitchComponent);
    sw.componentRef.setInput('label', 'Live updates');
    sw.componentRef.setInput('controlled', true);
    let asked: boolean | null = null;
    sw.componentInstance.toggled.subscribe((v) => (asked = v));
    sw.detectChanges();
    const swb = (sw.nativeElement as HTMLElement).querySelector(
      '[role="switch"]',
    ) as HTMLButtonElement;
    expect(swb.textContent).toContain('Live updates');
    swb.click();
    sw.detectChanges();
    expect(asked).toBe(true);
    expect(swb.getAttribute('aria-checked')).toBe('false'); // controlled: the caller flips it

    const pager = TestBed.createComponent(RkPagerComponent);
    pager.componentRef.setInput('page', 2);
    pager.componentRef.setInput('size', 25);
    pager.componentRef.setInput('total', 88);
    pager.componentRef.setInput('noun', 'studies');
    let page = 0;
    pager.componentInstance.pageChange.subscribe((p) => (page = p));
    pager.detectChanges();
    const pEl = pager.nativeElement as HTMLElement;
    expect(pEl.textContent).toContain('26–50 of 88 studies');
    expect(pEl.textContent).toContain('Page 2 of 4');
    (pEl.querySelectorAll('button')[1] as HTMLButtonElement).click();
    expect(page).toBe(3);

    const notice = TestBed.createComponent(RkNoticeComponent);
    notice.componentRef.setInput('tone', 'warn');
    notice.componentRef.setInput('title', 'Stale');
    notice.detectChanges();
    expect((notice.nativeElement as HTMLElement).querySelector('[role="status"]')).not.toBeNull();
    notice.componentRef.setInput('urgent', true);
    notice.detectChanges();
    expect((notice.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
  });

  it('stacked bar: shares of the positive whole, negatives listed not drawn, zero total says so', async () => {
    TestBed.configureTestingModule({ imports: [RkStackedBarComponent] });
    const f = TestBed.createComponent(RkStackedBarComponent);
    f.componentRef.setInput('parts', [
      { key: 'e', label: 'Explore', value: 1, testId: 'p-e' },
      { key: 'c', label: 'Challenge', value: 3 },
      { key: 'r', label: 'Refund', value: -1 },
    ]);
    f.componentRef.setInput('unit', 'h');
    f.componentRef.setInput('title', 'Budget');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.seg')).toHaveLength(2);
    expect(el.querySelector('[data-testid="p-e"]')!.textContent).toContain('25 %');
    expect(el.textContent).toContain('4 h in all');
    expect(el.textContent).toContain('Negative parts are listed, not drawn');
    f.componentRef.setInput('parts', [{ key: 'z', label: 'Zero', value: 0 }]);
    f.detectChanges();
    expect(el.textContent).toContain('Nothing to show');
  });

  it('split view: page mode below the side-panel width replaces the list and is not modal', async () => {
    TestBed.configureTestingModule({ imports: [PageModeHost] });
    const f = TestBed.createComponent(PageModeHost);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBeNull();
    expect(el.querySelector('.scrim')).toBeNull();
    expect(dialog.textContent).toContain('Back to the list');
    expect(el.querySelector('.split')!.getAttribute('style')).toContain('560px');
  });
});
