import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { declareSignalIo } from '@shared/testing/jit-signal-io';
import { AuthService } from '@core/auth/auth.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { StrategiesService } from '@core/services/strategies.service';
import { ChartIconComponent } from '../../icons/chart-icon.component';
import { LayerGroupsMenuComponent } from '../../overlays/layer-groups-menu.component';
import { ChartOverlaySettings } from './chart-overlay-settings';
import { ChartOverlaysMenuComponent } from './chart-overlays-menu.component';

declareSignalIo(ChartIconComponent, { inputs: ['name', 'size'] });
declareSignalIo(LayerGroupsMenuComponent, {
  inputs: ['groups', 'inDialog'],
  outputs: ['groupsChange'],
});
const MODELS = ['showVolume', 'sessionBreaks', 'showTradeTimeline'];
declareSignalIo(ChartOverlaysMenuComponent, {
  inputs: [
    'open',
    'pickerStyles',
    'strategyPicker',
    'fadeScripts',
    'overlayCount',
    'tradeTimelineInfo',
    'blackoutTitle',
    'deltaOn',
    'autoAnalysis',
    'autoAnalysisOn',
    'autoAnalysisLayers',
    'footprintRowUnit',
    'footprintRowChoices',
    'orderFlowFeed',
    'consolidatableSources',
    ...MODELS,
  ],
  outputs: [
    ...MODELS.map((m) => `${m}Change`),
    'menuToggle',
    'strategyLookedUp',
    'eventsToggle',
    'eventImpactCycle',
    'deltaToggle',
    'autoAnalysisToggle',
    'autoLayerToggle',
    'scorecard',
    'volumeProfileModePick',
    'consolidatedSourceToggle',
  ],
});

const TEMPLATE = readFileSync(
  resolve(
    process.cwd(),
    'src/app/features/chart-analysis/pages/chart-analysis-page/chart-overlays-menu.component.html',
  ),
  'utf8',
);

// U13 / US02b: the overlays menu shows the active-overlay count from its input and asks the page to open it.
describe('ChartOverlaysMenuComponent (US02b inputs/outputs)', () => {
  it('shows the active-overlay count and asks the page to open its menu', async () => {
    await resolveJitResources({ 'chart-overlays-menu.component.html': TEMPLATE });
    TestBed.configureTestingModule({
      imports: [ChartOverlaysMenuComponent],
      providers: [{ provide: ChartOverlaySettings, useValue: new ChartOverlaySettings() }],
    });
    const fixture = TestBed.createComponent(ChartOverlaysMenuComponent);
    const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);
    set('open', false);
    set('overlayCount', 3);
    set('showVolume', true);
    set('sessionBreaks', false);
    set('showTradeTimeline', false);
    set('tradeTimelineInfo', null);
    set('blackoutTitle', '');
    set('deltaOn', false);
    set('autoAnalysis', { trendlines: false, htfLevels: false, autoFib: false });
    set('autoAnalysisOn', false);
    set('autoAnalysisLayers', []);
    set('footprintRowUnit', 'points');
    set('footprintRowChoices', []);
    set('orderFlowFeed', { mdSources: signal(null), sourceNotEntitled: () => null });
    set('consolidatableSources', []);
    const toggled: Event[] = [];
    fixture.componentInstance.menuToggle.subscribe((e) => toggled.push(e));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector('[data-testid="overlays-button"]') as HTMLButtonElement;
    expect(button.classList).toContain('active');
    expect(el.querySelector('.tb-badge')!.textContent!.trim()).toBe('3');
    expect(el.querySelector('.tb-overlays-menu')).toBeNull();
    button.click();
    expect(toggled).toHaveLength(1);
    expect(toggled[0]).toBeInstanceOf(MouseEvent);
  });

  it('says the count on the button in its name too', async () => {
    const { fixture } = await openMenu();
    const name = () =>
      (fixture.componentInstance as unknown as { buttonName(): string }).buttonName();
    expect(name()).toBe('Chart overlays');
    fixture.componentRef.setInput('overlayCount', 3);
    expect(name()).toBe('Chart overlays, 3 on');
  });

  async function openMenu() {
    await resolveJitResources({ 'chart-overlays-menu.component.html': TEMPLATE });
    const overlays = new ChartOverlaySettings();
    TestBed.configureTestingModule({
      imports: [ChartOverlaysMenuComponent],
      providers: [
        { provide: ChartOverlaySettings, useValue: overlays },
        {
          provide: AuthService,
          useValue: {
            hasPermission: (key: string) => key === 'strategies.read',
            storageIdentity: signal({ tenantId: 1, userKey: 'u1' }),
          },
        },
        { provide: AccountScopeService, useValue: { accountIdsKey: signal('71') } },
        { provide: StrategiesService, useValue: { getById: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ChartOverlaysMenuComponent);
    const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);
    set('open', true);
    set('overlayCount', 0);
    set('showVolume', true);
    set('sessionBreaks', false);
    set('showTradeTimeline', false);
    set('tradeTimelineInfo', null);
    set('blackoutTitle', 'Shade the news blackout around high-impact events');
    set('deltaOn', false);
    set('autoAnalysis', { trendlines: false, htfLevels: false, autoFib: false });
    set('autoAnalysisOn', false);
    set('autoAnalysisLayers', []);
    set('footprintRowUnit', 'points');
    set('footprintRowChoices', []);
    const mdSources = signal<{ sourceId: string; displayName: string }[] | null>(null);
    const refusal = signal<string | null>(null);
    set('orderFlowFeed', { mdSources, sourceNotEntitled: () => refusal() });
    set('consolidatableSources', []);
    return { fixture, overlays, mdSources, refusal };
  }

  it('releases the phone insets when the toolbar unfolds with Chart overlays open', async () => {
    const { fixture } = await openMenu();
    const el = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('pickerStyles', { left: '4px', right: '4px' });
    fixture.detectChanges();
    const anchor = el.querySelector<HTMLElement>('.tb-menu-anchor')!;
    const popup = el.querySelector<HTMLElement>('.tb-overlays-menu')!;
    expect(anchor.style.position).toBe('static');
    expect(popup.style.left).toBe('4px');
    expect(popup.style.right).toBe('4px');
    fixture.componentRef.setInput('pickerStyles', null);
    fixture.detectChanges();
    expect(el.querySelector('.tb-overlays-menu')).toBe(popup);
    expect(anchor.style.position).toBe('');
    expect(popup.style.left).toBe('');
    expect(popup.style.right).toBe('');
  });

  it('only replaces the old input when supplied with picker data and restores a hidden selection', async () => {
    const { fixture, overlays } = await openMenu();
    const el = fixture.nativeElement as HTMLElement;
    overlays.showPositions.set(true);
    overlays.setStrategyFilter({ ids: [9999] });
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('[data-testid="paper-strategy-filter"]')?.value).toBe(
      '9999',
    );
    expect(el.querySelector('[data-testid="strategy-filter"]')).toBeNull();
    fixture.componentRef.setInput('strategyPicker', {
      symbol: 'EURUSD',
      candidates: [{ id: 1208, name: 'Breakout' }],
      chip: 'Strategy #9999 · not found or hidden',
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="paper-strategy-filter"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="strategy-filter"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[aria-label="Only this strategy #1208"]')!.click();
    fixture.detectChanges();
    expect(overlays.strategyFilter()).toEqual({ ids: [1208] });
    expect(el.querySelector('app-strategy-picker')).toBeNull();
    const restore = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Restore previous filter'),
    );
    restore!.click();
    fixture.detectChanges();
    expect(overlays.strategyFilter()).toEqual({ ids: [9999] });
    expect(TestBed.inject(StrategiesService).getById).not.toHaveBeenCalled();
  });

  it('updates sources and entitlements without replacing the page’s feed', async () => {
    const { fixture, overlays, mdSources, refusal } = await openMenu();
    overlays.toggleOrderFlow('heatmap');
    fixture.autoDetectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const source = () =>
      el.querySelector<HTMLOptionElement>('[data-testid="of-source"] option[value="broker"]');
    expect(source()).toBeNull();

    mdSources.set([{ sourceId: 'broker', displayName: 'Broker' }]);
    await fixture.whenStable();
    expect(source()?.disabled).toBe(false);

    refusal.set('not entitled');
    await fixture.whenStable();
    expect(source()?.disabled).toBe(true);
    expect(source()?.textContent).toContain('not entitled');
  });

  it('open, a trade layer switches on the overlay settings themselves', async () => {
    const { fixture, overlays } = await openMenu();
    const events: string[] = [];
    fixture.componentInstance.eventsToggle.subscribe(() => events.push('events'));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const row = (text: string) =>
      [...el.querySelectorAll('button')].find((b) =>
        b.textContent!.includes(text),
      ) as HTMLButtonElement;
    row('Open positions').click();
    expect(overlays.showPositions()).toBe(true);
    row('Economic events').click();
    expect(events).toEqual(['events']);
  });

  it('names a remembered market-data source while the list loads and after', async () => {
    const { fixture, overlays, mdSources } = await openMenu();
    overlays.toggleOrderFlow('heatmap');
    overlays.setOrderFlowSource('broker');
    fixture.autoDetectChanges();
    const shown = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLSelectElement>('[data-testid="of-source"]')!
        .selectedOptions[0].textContent!.trim();
    expect(shown()).toBe('broker (not in the list)');
    mdSources.set([
      { sourceId: 'other', displayName: 'Other' },
      { sourceId: 'broker', displayName: 'Broker' },
    ]);
    await fixture.whenStable();
    expect(shown()).toBe('Broker');
  });
});
