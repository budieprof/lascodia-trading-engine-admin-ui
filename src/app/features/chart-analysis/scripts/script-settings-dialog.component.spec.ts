import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import type { ScriptInputDto, ScriptInputValues } from '@core/api/scripting.types';
import {
  SCRIPT_SETTINGS_APPLY_MS,
  ScriptSettingsDialogComponent,
  type InputPick,
} from './script-settings-dialog.component';
import type { ScriptInputTemplate } from './script-input-templates';
import { DEFAULT_DISPLAY, type ScriptDisplaySettings, type StyleOutput } from './script-display';

// A slice of "Smart Algo Signals Suite v2" as the engine compiles it (chart script #20).
const INPUTS: ScriptInputDto[] = [
  {
    id: 'Signals::Sensitivity',
    kind: 'float',
    title: 'Sensitivity',
    defaultValue: 1.3,
    minValue: 0.4,
    maxValue: 5,
    step: 0.1,
    group: 'Signals',
  },
  {
    id: 'Pullback mode (RSI-2)::Skip signals',
    kind: 'bool',
    title: 'Skip signals',
    defaultValue: true,
    inline: 'pbs1',
    group: 'Pullback mode (RSI-2)',
  },
  {
    id: 'Pullback mode (RSI-2)::#17',
    kind: 'session',
    title: '',
    defaultValue: '0600-1100',
    inline: 'pbs1',
    group: 'Pullback mode (RSI-2)',
    tooltip: 'UTC.',
  },
  {
    id: 'Display::Colour candles',
    kind: 'bool',
    title: 'Colour candles',
    defaultValue: true,
    group: 'Display',
    display: 'none',
    tooltip: "Off: the chart's own green and red candles.",
  },
  { id: 'Lines::Colour', kind: 'color', title: 'Colour', defaultValue: '#2962FFFF' },
];
const COLOUR = 'Display::Colour candles';

describe('ScriptSettingsDialogComponent', () => {
  let fixture: ComponentFixture<ScriptSettingsDialogComponent>;
  let cmp: ScriptSettingsDialogComponent;
  let host: HTMLElement;
  let changed: Mock<(values: ScriptInputValues) => void>;
  let saveDefault: Mock<(values: ScriptInputValues) => void>;
  let closed: Mock<() => void>;

  const field = (id: string) => host.querySelector(`[data-input-id="${id}"]`) as HTMLElement;
  const checkbox = (id: string) =>
    field(id).querySelector('input[type=checkbox]') as HTMLInputElement;
  const button = (text: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const tick = (id: string, on: boolean) => {
    const box = checkbox(id);
    box.checked = on;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  function render(
    start: ScriptInputValues = {},
    opts: {
      saveable?: boolean;
      inputs?: readonly ScriptInputDto[];
      before?: (cmp: ScriptSettingsDialogComponent) => void;
    } = {},
  ): void {
    TestBed.configureTestingModule({ imports: [ScriptSettingsDialogComponent] });
    fixture = TestBed.createComponent(ScriptSettingsDialogComponent);
    cmp = fixture.componentInstance;
    opts.before?.(cmp);
    fixture.componentRef.setInput('title', 'Smart Algo v2');
    fixture.componentRef.setInput('inputs', opts.inputs ?? INPUTS);
    fixture.componentRef.setInput('values', start);
    fixture.componentRef.setInput('canSaveDefault', !!opts.saveable);
    changed = vi.fn<(values: ScriptInputValues) => void>();
    saveDefault = vi.fn<(values: ScriptInputValues) => void>();
    closed = vi.fn<() => void>();
    cmp.changed.subscribe(changed);
    cmp.saveDefault.subscribe(saveDefault);
    cmp.closed.subscribe(closed);
    fixture.detectChanges();
    host = fixture.nativeElement;
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lays the inputs out as TradingView does: group headings, inline rows, tooltips', () => {
    render();
    expect(host.querySelector('.sd-title')?.textContent?.trim()).toBe('Smart Algo v2');
    const groups = [...host.querySelectorAll('.in-group')].map((g) => g.textContent?.trim());
    expect(groups).toEqual(['Signals', 'Pullback mode (RSI-2)', 'Display']);
    const inline = host.querySelector('.in-row.is-inline')!;
    expect(
      [...inline.querySelectorAll('[data-input-id]')].map((e) => e.getAttribute('data-input-id')),
    ).toEqual(['Pullback mode (RSI-2)::Skip signals', 'Pullback mode (RSI-2)::#17']);
    expect(inline.querySelector('.in-tip')?.getAttribute('title')).toBe('UTC.');
    // A display.none input still has its place in Settings (display only hides it elsewhere).
    expect(checkbox(COLOUR).checked).toBe(true);
    expect(field(COLOUR).closest('.in-row')?.querySelector('.in-tip')?.getAttribute('title')).toBe(
      "Off: the chart's own green and red candles.",
    );
  });

  it('applies a bool switched off once the edits pause, as the one override that differs', () => {
    render();
    tick(COLOUR, false);
    expect(changed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith({ [COLOUR]: false });
    expect(host.querySelector('.sd-note')?.textContent).toContain('1 changed');

    // Ticked again: back to the defaults, nothing to send.
    tick(COLOUR, true);
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).toHaveBeenLastCalledWith({});
    expect(host.querySelector('.sd-note')).toBeNull();
  });

  it('a burst of edits (a colour dragged) is one re-run', () => {
    render();
    // The palette (PC-I12) opens on its swatch; its custom colour is the one dragged.
    (field('Lines::Colour').querySelector('[data-testid="color-swatch"]') as HTMLElement).click();
    fixture.detectChanges();
    const picker = field('Lines::Colour').querySelector(
      '.cp-pop input[type=color]',
    ) as HTMLInputElement;
    for (const hex of ['#ff0000', '#ee0000', '#dd0000']) {
      picker.value = hex;
      picker.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS / 2);
    }
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledWith({ 'Lines::Colour': '#DD0000FF' });
  });

  it('opens on the values the script runs with', () => {
    render({ [COLOUR]: false });
    expect(checkbox(COLOUR).checked).toBe(false);
    expect(checkbox('Pullback mode (RSI-2)::Skip signals').checked).toBe(true);
  });

  it('Ok applies an edit still waiting and closes', () => {
    render();
    tick(COLOUR, false);
    button('Ok').click();
    expect(changed).toHaveBeenCalledWith({ [COLOUR]: false });
    expect(closed).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('Cancel puts back the values it opened with', () => {
    render({ 'Signals::Sensitivity': 2 });
    tick(COLOUR, false);
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).toHaveBeenLastCalledWith({ 'Signals::Sensitivity': 2, [COLOUR]: false });
    button('Cancel').click();
    expect(changed).toHaveBeenLastCalledWith({ 'Signals::Sensitivity': 2 });
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('Cancel with nothing applied re-runs nothing; an edit still waiting is dropped', () => {
    render();
    tick(COLOUR, false);
    (host.querySelector('.sd-x') as HTMLButtonElement).click();
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('Esc cancels, and keys never reach the chart’s shortcuts', () => {
    render();
    const page = vi.fn();
    host.addEventListener('keydown', page);
    const dialog = host.querySelector('.sd') as HTMLElement;
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(page).not.toHaveBeenCalled();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('Defaults ▾ → Reset to defaults applies none at once', () => {
    render({ [COLOUR]: false });
    button('Defaults ▾').click();
    fixture.detectChanges();
    expect(button('Save as default')).toBeUndefined(); // not a saved script
    button('Reset to defaults').click();
    fixture.detectChanges();
    expect(changed).toHaveBeenCalledWith({});
    expect(checkbox(COLOUR).checked).toBe(true);
  });

  it('Defaults ▾ → Save as default sends the overrides of a saved script', () => {
    render({ [COLOUR]: false, 'Signals::Sensitivity': 1.3 }, { saveable: true });
    button('Defaults ▾').click();
    fixture.detectChanges();
    button('Save as default').click();
    // Only what differs from the defaults (1.3 is Sensitivity's).
    expect(saveDefault).toHaveBeenCalledWith({ [COLOUR]: false });
  });

  it('values changed elsewhere replace the form’s — unless an edit here is waiting', () => {
    render();
    fixture.componentRef.setInput('values', { 'Signals::Sensitivity': 2.5 });
    fixture.detectChanges();
    const sensitivity = field('Signals::Sensitivity').querySelector('input') as HTMLInputElement;
    expect(sensitivity.value).toBe('2.5');

    tick(COLOUR, false);
    fixture.componentRef.setInput('values', { 'Signals::Sensitivity': 3 });
    fixture.detectChanges();
    expect(checkbox(COLOUR).checked).toBe(false);
    vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
    expect(changed).toHaveBeenLastCalledWith({ 'Signals::Sensitivity': 2.5, [COLOUR]: false });
    // The chart reporting back what was sent changes nothing.
    fixture.componentRef.setInput('values', { 'Signals::Sensitivity': 2.5, [COLOUR]: false });
    fixture.detectChanges();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(checkbox(COLOUR).checked).toBe(false);
  });

  it('waits for an engine strategy’s stored inputs before showing the form', () => {
    render();
    fixture.componentRef.setInput('inputs', null);
    fixture.detectChanges();
    expect(host.querySelector('app-inputs-form')).toBeNull();
    expect(host.querySelector('.sd-hint')?.textContent).toContain('Loading');
  });

  describe('Style and Visibility tabs (PC-01, PC-I4)', () => {
    const OUTPUTS: StyleOutput[] = [
      {
        key: 'plot:0',
        title: 'Basis',
        kind: 'plot',
        colors: ['rgb(41, 98, 255)'],
        lineWidth: 1,
        plotStyle: 'line',
      },
      {
        key: 'hline:0',
        title: 'Mid',
        kind: 'hline',
        colors: ['rgb(120, 123, 134)'],
        lineWidth: 1,
        plotStyle: null,
      },
    ];
    let displayChange: Mock<(d: ScriptDisplaySettings) => void>;

    function renderStyled(start: ScriptDisplaySettings = DEFAULT_DISPLAY): void {
      displayChange = vi.fn<(d: ScriptDisplaySettings) => void>();
      render(
        {},
        {
          before: (c) => {
            fixture.componentRef.setInput('display', start);
            fixture.componentRef.setInput('styleOutputs', OUTPUTS);
            fixture.componentRef.setInput('scriptKind', 'strategy');
            fixture.componentRef.setInput('overlay', true);
            fixture.componentRef.setInput('hasTables', true);
            c.displayChange.subscribe(displayChange);
          },
        },
      );
    }

    const tab = (name: string) => {
      button(name).click();
      fixture.detectChanges();
    };

    it('shows Inputs, Style and Visibility only when the page gives display settings', () => {
      renderStyled();
      const names = () => [...host.querySelectorAll('.sd-tab')].map((t) => t.textContent?.trim());
      expect(names()).toEqual(['Inputs', 'Style', 'Visibility']);
      fixture.componentRef.setInput('display', null);
      fixture.detectChanges();
      expect(names()).toEqual(['Inputs']);
    });

    it('hides an output, sets its width and the precision — applied at once, no re-run', () => {
      renderStyled();
      tab('Style');
      const style = host.querySelector('[data-testid="script-style-tab"]')!;
      const first = style.querySelector('.sd-out input[type=checkbox]') as HTMLInputElement;
      first.checked = false;
      first.dispatchEvent(new Event('change'));
      expect(displayChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ outputs: { 'plot:0': { visible: false } } }),
      );
      cmp.setOutput('plot:0', { lineWidth: 3 });
      cmp.setPrecision('2');
      expect(displayChange.mock.lastCall![0]).toMatchObject({
        precision: 2,
        outputs: { 'plot:0': { visible: false, lineWidth: 3 } },
      });
      // Checking it again needs no entry for it.
      cmp.setOutput('plot:0', { visible: true });
      expect(displayChange.mock.lastCall![0].outputs).toEqual({ 'plot:0': { lineWidth: 3 } });
      // Inputs were never re-run for any of it.
      expect(changed).not.toHaveBeenCalled();
    });

    it('recolours by the script’s own colour, keeping it as the key', () => {
      renderStyled();
      cmp.setColor('plot:0', 'rgb(41, 98, 255)', '#FF000080');
      expect(displayChange.mock.lastCall![0].outputs).toEqual({
        'plot:0': { colors: { 'rgb(41, 98, 255)': 'rgba(255, 0, 0, 0.502)' } },
      });
    });

    it('Visibility: a row off or narrowed hides the script there; a full row is no setting', () => {
      renderStyled();
      tab('Visibility');
      cmp.setRow('minutes', 59, { on: false });
      expect(displayChange.mock.lastCall![0].timeframes).toEqual({
        minutes: { on: false, from: 1, to: 59 },
      });
      cmp.setRow('minutes', 59, { on: true });
      expect(displayChange.mock.lastCall![0].timeframes).toBeNull();
      cmp.setRow('hours', 24, { from: 5, to: 2 });
      // "to" never before "from".
      expect(displayChange.mock.lastCall![0].timeframes).toEqual({
        hours: { on: true, from: 5, to: 5 },
      });
    });

    it('Cancel puts back the display settings the dialog opened with', () => {
      renderStyled({ ...DEFAULT_DISPLAY, labelsOnScale: false });
      cmp.setDisplay({ labelsOnScale: true, showTrades: false });
      cmp.cancel();
      expect(displayChange).toHaveBeenLastCalledWith({ ...DEFAULT_DISPLAY, labelsOnScale: false });
      expect(closed).toHaveBeenCalled();
    });
  });

  describe('interactive inputs (PC-I12, PC-11)', () => {
    const START = Date.UTC(2026, 0, 1);
    const CONFIRM: ScriptInputDto[] = [
      { id: 'start', kind: 'time', title: 'Start', defaultValue: START, confirm: true },
      { id: 'level', kind: 'price', title: 'Level', defaultValue: 1.1, confirm: true },
      { id: 'len', kind: 'int', title: 'Length', defaultValue: 14, confirm: true },
      { id: 'mult', kind: 'float', title: 'Multiplier', defaultValue: 2 },
    ];
    const PICKABLE = CONFIRM.map(({ confirm: _confirm, ...i }) => i as ScriptInputDto);
    const shown = (): HTMLElement => host.querySelector('.sd') as HTMLElement;
    const ids = () =>
      [...host.querySelectorAll('[data-input-id]')].map((e) => e.getAttribute('data-input-id'));

    it('picks a time or price on the chart: the dialog steps aside, then takes the value', () => {
      const picks: InputPick[] = [];
      render(
        {},
        {
          inputs: PICKABLE,
          before: (c) => {
            fixture.componentRef.setInput('pickEnabled', true);
            c.pickOnChart.subscribe((p) => picks.push(p));
          },
        },
      );
      cmp.startPick({ inputId: 'level', kind: 'price' });
      fixture.detectChanges();
      expect(picks).toEqual([{ inputId: 'level', kind: 'price' }]);
      expect(shown().classList).toContain('sd-off');
      expect(host.querySelector('.sd-backdrop')!.classList).toContain('sd-off');

      cmp.finishPick(1.25);
      fixture.detectChanges();
      expect(shown().classList).not.toContain('sd-off');
      vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
      expect(changed).toHaveBeenLastCalledWith({ level: 1.25 });

      // Esc on the chart: nothing changes.
      cmp.startPick({ inputId: 'start', kind: 'time' });
      cmp.finishPick(null);
      vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
      expect(changed).toHaveBeenCalledTimes(1);
    });

    it('retires the chart selection when the dialog leaves', () => {
      render(
        {},
        { inputs: PICKABLE, before: () => fixture.componentRef.setInput('pickEnabled', true) },
      );
      cmp.startPick({ inputId: 'level', kind: 'price' });
      const lifetime = cmp.pickLifetime;
      expect(lifetime.aborted).toBe(false);
      fixture.destroy();
      expect(lifetime.aborted).toBe(true);
      expect(changed).not.toHaveBeenCalled();
    });

    it('does not pick without a chart to pick on', () => {
      const picks: InputPick[] = [];
      render(
        {},
        { inputs: PICKABLE, before: (c) => c.pickOnChart.subscribe((p) => picks.push(p)) },
      );
      cmp.startPick({ inputId: 'level', kind: 'price' });
      expect(picks).toEqual([]);
      expect(cmp.picking()).toBeNull();
    });

    it('asks for the confirm = true inputs as the script is added — time and price on the chart first', () => {
      const picks: InputPick[] = [];
      render(
        { mult: 3 },
        {
          inputs: CONFIRM,
          before: (c) => {
            fixture.componentRef.setInput('confirm', true);
            fixture.componentRef.setInput('pickEnabled', true);
            c.pickOnChart.subscribe((p) => picks.push(p));
          },
        },
      );
      expect(picks).toEqual([{ inputId: 'start', kind: 'time' }]);
      expect(shown().classList).toContain('sd-off');
      const at = Date.UTC(2026, 8, 1, 13);
      cmp.finishPick(at);
      expect(picks.at(-1)).toEqual({ inputId: 'level', kind: 'price' });
      cmp.finishPick(1.0876);
      fixture.detectChanges();
      expect(shown().classList).not.toContain('sd-off');
      // Only what it asks to confirm, on one tab; the other inputs keep their values.
      expect(ids()).toEqual(['start', 'level', 'len']);
      expect(host.querySelectorAll('.sd-tab')).toHaveLength(1);
      expect(host.querySelector('[data-testid="script-confirm"]')).not.toBeNull();
      vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
      expect(changed).toHaveBeenLastCalledWith({ mult: 3, start: at, level: 1.0876 });
    });

    it('Cancel on the confirm prompt takes the script off the chart; a click beside it does not', () => {
      const cancelled = vi.fn();
      render(
        {},
        {
          inputs: CONFIRM,
          before: (c) => {
            fixture.componentRef.setInput('confirm', true);
            c.confirmCancelled.subscribe(cancelled);
          },
        },
      );
      // No chart to pick on: the prompt shows at once.
      expect(shown().classList).not.toContain('sd-off');
      host.querySelector('.sd-backdrop')!.dispatchEvent(new Event('pointerdown'));
      expect(closed).not.toHaveBeenCalled();
      button('Cancel').click();
      expect(cancelled).toHaveBeenCalledTimes(1);
      expect(closed).toHaveBeenCalledTimes(1);
      expect(changed).not.toHaveBeenCalled();
    });

    it('Defaults ▾ keeps the inputs as a named template, applies one and deletes one', () => {
      const saveTemplate = vi.fn();
      const deleteTemplate = vi.fn();
      const T: ScriptInputTemplate[] = [
        { name: 'Scalp', values: { 'Signals::Sensitivity': 0.8, 'Gone::input': 1 }, savedAt: 1 },
      ];
      render(
        { [COLOUR]: false },
        {
          before: (c) => {
            fixture.componentRef.setInput('templates', T);
            c.saveTemplate.subscribe(saveTemplate);
            c.deleteTemplate.subscribe(deleteTemplate);
          },
        },
      );
      const openMenu = () => {
        button('Defaults ▾').click();
        fixture.detectChanges();
      };
      openMenu();
      button('Save as template…').click();
      fixture.detectChanges();
      (host.querySelector('.sd-name input') as HTMLInputElement).value = '  Swing  ';
      host.querySelector('.sd-name')!.dispatchEvent(new Event('submit'));
      expect(saveTemplate).toHaveBeenCalledWith({ name: 'Swing', values: { [COLOUR]: false } });

      // A template is the whole set: what it does not set goes back to the default; an input the
      // script no longer declares is dropped.
      openMenu();
      button('Scalp').click();
      vi.advanceTimersByTime(SCRIPT_SETTINGS_APPLY_MS);
      expect(changed).toHaveBeenLastCalledWith({ 'Signals::Sensitivity': 0.8 });

      openMenu();
      (host.querySelector('.sd-tpl-x') as HTMLButtonElement).click();
      expect(deleteTemplate).toHaveBeenCalledWith('Scalp');
    });
  });
});
