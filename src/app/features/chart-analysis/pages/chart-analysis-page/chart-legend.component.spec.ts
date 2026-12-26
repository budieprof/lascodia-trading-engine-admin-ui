import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { declareSignalIo } from '@shared/testing/jit-signal-io';
import { ChartMarketChipsComponent } from '../../datafeed/chart-market-chips.component';
import { ScriptStatusLineComponent } from '../../scripts/script-status-line.component';
import { MeasuredBottomDirective } from '../../chart/measured-bottom.directive';
import { ChartSessionStore } from './chart-session-store';
import { ChartLegendComponent } from './chart-legend.component';

declareSignalIo(ChartMarketChipsComponent, {
  inputs: ['view', 'chips', 'options'],
  outputs: ['switchSeries', 'adjustmentChange'],
});
declareSignalIo(ScriptStatusLineComponent, { inputs: ['row', 'expandable'], outputs: ['action'] });
declareSignalIo(MeasuredBottomDirective, { outputs: ['bottomChange'] });
declareSignalIo(ChartLegendComponent, {
  inputs: [
    'marketView',
    'symbolChips',
    'seriesOptions',
    'legend',
    'legendUp',
    'legendChange',
    'legendVolume',
    'legendVolumeUnit',
    'legendTime',
    'precision',
    'compareSeries',
    'scriptRows',
    'expandableValues',
  ],
  outputs: ['bottomChange', 'switchSeries', 'adjustmentChange', 'scriptAction'],
});

const TEMPLATE = readFileSync(
  resolve(
    process.cwd(),
    'src/app/features/chart-analysis/pages/chart-analysis-page/chart-legend.component.html',
  ),
  'utf8',
);

// US02b: the legend takes what it shows as inputs (no page slice) and the symbol/interval from the session store.
describe('ChartLegendComponent (US02b inputs)', () => {
  it('shows the series, the bar under the crosshair and its time from its inputs', async () => {
    await resolveJitResources({
      'chart-legend.component.html': TEMPLATE,
      'chart-legend.component.scss': '',
    });
    const session = { symbol: signal('EURUSD'), resolution: signal('60') };
    TestBed.configureTestingModule({
      imports: [ChartLegendComponent],
      providers: [{ provide: ChartSessionStore, useValue: session }],
    });
    const fixture = TestBed.createComponent(ChartLegendComponent);
    const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);
    set('marketView', null);
    set('symbolChips', []);
    set('seriesOptions', null);
    set('legend', {
      time: 0,
      open: 1.1,
      high: 1.2,
      low: 1.0,
      close: 1.15,
      indicators: [],
    });
    set('legendUp', true);
    set('legendChange', '+0.0500 (+4.55%)');
    set('legendVolume', '1.2K');
    set('legendVolumeUnit', 'ticks');
    set('legendTime', '2026-11-08 10:00 UTC');
    set('precision', 5);
    set('compareSeries', []);
    set('scriptRows', []);
    fixture.autoDetectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.legend-title strong')!.textContent).toBe('EURUSD');
    expect(el.querySelector('.legend-title .muted')!.textContent).toBe('1h');
    expect(el.querySelector('.legend-ohlc')!.classList).toContain('up');
    expect(el.querySelector('.legend-ohlc')!.textContent).toContain('1.15000');
    expect(el.querySelector('[data-testid="legend-change"]')!.textContent).toBe('+0.0500 (+4.55%)');
    expect(el.querySelector('.legend-time')!.textContent).toBe('2026-11-08 10:00 UTC');

    session.symbol.set('USDJPY');
    session.resolution.set('15');
    await fixture.whenStable();
    expect(el.querySelector('.legend-title strong')!.textContent).toBe('USDJPY');
    expect(el.querySelector('.legend-title .muted')!.textContent).toBe('15m');
  });
});

describe('C13 script values', () => {
  for (const pane of ['main', 'script']) {
    it(
      'expands only a long visible ' +
        pane +
        ' row and follows the crosshair without changing its data',
      () => {
        TestBed.configureTestingModule({ imports: [ScriptStatusLineComponent] });
        const fixture = TestBed.createComponent(ScriptStatusLineComponent);
        const el = fixture.nativeElement as HTMLElement;
        const values = Array.from({ length: 6 }, (_, i) => ({
          key: String(i),
          title: 'Plot ' + i,
          text: i + '.000',
          color: null,
        }));
        const row = {
          pane,
          key: 'one',
          title: 'Six plots',
          values,
          visible: true,
          inputs: '',
          note: null,
          failure: null,
        };
        const set = (name: string, value: unknown) => {
          fixture.componentRef.setInput(name, value);
          fixture.detectChanges();
        };
        const printed = () => Array.from(el.querySelectorAll('.val'), (n) => n.textContent);
        set('row', row);
        expect(printed()).toEqual(values.map((v) => v.text));
        expect(el.querySelector('.more')).toBeNull();
        set('expandable', true);
        expect(printed()).toEqual(['0.000', '1.000', '2.000']);
        const button = el.querySelector<HTMLButtonElement>('.more')!;
        expect(button.getAttribute('aria-expanded')).toBe('false');
        const actions: unknown[] = [];
        fixture.componentInstance.action.subscribe((a) => actions.push(a));
        button.click();
        fixture.detectChanges();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(printed()).toEqual(values.map((v) => v.text));
        set('row', {
          ...row,
          values: [...values, { key: 'hover', title: 'New', text: '—', color: null }],
        });
        expect(printed()).toHaveLength(7);
        expect(printed().at(-1)).toBe('—');
        button.click();
        fixture.detectChanges();
        expect(printed()).toHaveLength(3);
        set('row', { ...row, visible: false });
        expect(printed()).toEqual([]);
        expect(el.querySelector('.more')).toBeNull();
        set('row', { ...row, values: values.slice(0, 3) });
        expect(el.querySelector('.more')).toBeNull();
        expect(actions).toEqual([]);
        expect(row.values).toHaveLength(6);
      },
    );
  }
});
