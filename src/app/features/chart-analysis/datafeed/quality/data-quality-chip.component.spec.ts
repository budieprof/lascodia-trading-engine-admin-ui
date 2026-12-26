import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { DataQualityChipComponent } from './data-quality-chip.component';
import { summarise, type DataQuality, type QualityRow } from './data-quality';

const ROWS: QualityRow[] = [
  {
    id: 'feed',
    label: 'Feed',
    value: 'MT5 broker feed · Delayed 15 min',
    tone: 'warn',
    detail: 'A delayed-only licence: prices arrive late on purpose.',
    short: 'Delayed 15 min',
  },
  {
    id: 'gaps',
    label: 'Missing intervals',
    value: '1 gap · 4 bars missing · longest 4 bars',
    tone: 'warn',
    detail: null,
    short: '1 gap',
    items: ['2026-12-02 05:00 → 2026-12-02 09:00 · 4 bars missing'],
  },
  {
    id: 'volume',
    label: 'Volume',
    value: 'Volume (unit unknown)',
    tone: 'unknown',
    detail: null,
    short: 'Volume unit unknown',
  },
];

function setup(quality: DataQuality | null = summarise('EURUSD', ROWS)) {
  TestBed.configureTestingModule({ imports: [DataQualityChipComponent] });
  const fixture = TestBed.createComponent(DataQualityChipComponent);
  fixture.componentRef.setInput('quality', quality);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const chip = () => root.querySelector<HTMLButtonElement>('[data-testid="data-quality-chip"]');
  const details = () => root.querySelector<HTMLElement>('[data-testid="data-quality-details"]');
  return { fixture, root, chip, details };
}

describe('DataQualityChipComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows the worst state with a glyph and words, never colour alone', () => {
    const { chip } = setup();
    expect(chip()!.textContent!.replace(/\s+/g, ' ').trim()).toBe('▲ Delayed 15 min +1');
    expect(chip()!.dataset['tone']).toBe('warn');
    expect(chip()!.getAttribute('aria-label')).toBe(
      'Data quality of EURUSD: Delayed 15 min +1 (attention). Show details',
    );
    expect(chip()!.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the details with every row, its words, detail and listed gaps, and closes again', () => {
    const { fixture, chip, details } = setup();
    expect(details()).toBeNull();
    chip()!.click();
    fixture.detectChanges();
    const pop = details()!;
    expect(pop.getAttribute('role')).toBe('dialog');
    expect(pop.getAttribute('aria-label')).toBe('Data quality of EURUSD');
    expect(chip()!.getAttribute('aria-expanded')).toBe('true');
    const rows = pop.querySelectorAll('[data-row]');
    expect(rows.length).toBe(3);
    expect(rows[0].textContent).toContain('MT5 broker feed · Delayed 15 min');
    expect(rows[0].textContent).toContain('(attention)');
    expect(rows[0].textContent).toContain('prices arrive late on purpose');
    expect(rows[1].querySelectorAll('li').length).toBe(1);
    expect(rows[2].textContent).toContain('(unknown)');
    pop.querySelector<HTMLButtonElement>('button[aria-label="Close data quality"]')!.click();
    fixture.detectChanges();
    expect(details()).toBeNull();
  });

  it('closes on Escape through appModalA11y', async () => {
    const { fixture, chip, details } = setup();
    chip()!.click();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(details()).toBeNull();
  });

  it('reads "Data OK" when nothing needs a look', () => {
    const ok = summarise('GBPUSD', [{ ...ROWS[0], tone: 'ok', value: 'MT5 broker feed' }]);
    const { chip } = setup(ok);
    expect(chip()!.textContent!.replace(/\s+/g, ' ').trim()).toBe('● Data OK');
  });

  it('renders nothing without a model', () => {
    const { chip } = setup(null);
    expect(chip()).toBeNull();
  });

  it('makes no request and has no trading control: only its own two buttons', () => {
    const { fixture, root, chip } = setup();
    chip()!.click();
    fixture.detectChanges();
    expect(root.querySelectorAll('button').length).toBe(2);
    expect(root.querySelectorAll('input, select, form, a').length).toBe(0);
  });
});
