import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DataQualityChipComponent, placeDataQualityPopover } from './data-quality-chip.component';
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

  it('moves the open popover to the document body (above the chart panes) and removes it on close', async () => {
    const { fixture, chip } = setup();
    chip()!.click();
    fixture.detectChanges();
    TestBed.tick();
    await fixture.whenStable();
    const pop = document.querySelector<HTMLElement>('[data-testid="data-quality-details"]')!;
    expect(pop.parentElement).toBe(document.body);
    pop.querySelector<HTMLButtonElement>('button[aria-label="Close data quality"]')!.click();
    fixture.detectChanges();
    expect(document.querySelector('[data-testid="data-quality-details"]')).toBeNull();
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

describe('placeDataQualityPopover', () => {
  const VIEW = { width: 1000, height: 600 };
  const rect = (left: number, top: number, w = 60, h = 20) => ({
    left,
    top,
    right: left + w,
    bottom: top + h,
  });

  it('opens below the chip, left-aligned, at its content height when it fits', () => {
    expect(placeDataQualityPopover(rect(50, 100), 200, VIEW)).toEqual({
      top: 124,
      left: 50,
      width: 340,
      maxHeight: 200,
      above: false,
    });
  });

  it("flips to end at the chip's right edge when it would run past the right side (under the watchlist)", () => {
    const p = placeDataQualityPopover(rect(900, 100), 200, VIEW);
    expect(p.left).toBe(960 - 340);
    expect(p.left + p.width).toBeLessThanOrEqual(VIEW.width - 8);
  });

  it('clamps 8 px inside the right edge when even the flip would overflow', () => {
    const p = placeDataQualityPopover({ left: 990, right: 1010, top: 100, bottom: 120 }, 200, VIEW);
    expect(p.left).toBe(1000 - 8 - 340);
  });

  it('opens above the chip when it does not fit below and there is more room above', () => {
    const p = placeDataQualityPopover(rect(50, 500), 300, VIEW);
    expect(p).toEqual({ top: 500 - 4 - 300, left: 50, width: 340, maxHeight: 300, above: true });
  });

  it('caps the height to the room it has on a short viewport (the content scrolls inside)', () => {
    const p = placeDataQualityPopover(rect(50, 140), 400, { width: 1000, height: 300 });
    expect(p.above).toBe(false);
    expect(p.top).toBe(164);
    expect(p.maxHeight).toBe(300 - 8 - 164);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(300 - 8);
  });

  it('narrows to the viewport with an 8 px margin on each side', () => {
    const p = placeDataQualityPopover(rect(100, 100), 200, { width: 200, height: 600 });
    expect(p.width).toBe(184);
    expect(p.left).toBe(8);
  });

  it('assumes the height cap until the content has been measured', () => {
    const tall = { width: 1000, height: 900 };
    expect(placeDataQualityPopover(rect(50, 10), 0, tall).maxHeight).toBe(480);
  });

  it('stays inside the viewport for chips anywhere on it', () => {
    for (let x = -20; x <= 1000; x += 37) {
      for (let y = -10; y <= 600; y += 29) {
        const p = placeDataQualityPopover(rect(x, y), 350, VIEW);
        expect(p.left).toBeGreaterThanOrEqual(8);
        expect(p.left + p.width).toBeLessThanOrEqual(VIEW.width - 8);
        expect(p.top).toBeGreaterThanOrEqual(8);
        expect(p.top + p.maxHeight).toBeLessThanOrEqual(VIEW.height - 8);
      }
    }
  });
});

describe('DataQualityChipComponent placement', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('places the open popover in fixed viewport coordinates from the chip, follows resizes, and stops listening on close', () => {
    const { fixture, chip, details } = setup();
    const at = { left: 900, right: 960, top: 740, bottom: 760 };
    vi.spyOn(chip()!, 'getBoundingClientRect').mockImplementation(() => ({ ...at }) as DOMRect);
    const removed = vi.spyOn(window, 'removeEventListener');
    chip()!.click();
    fixture.detectChanges();
    const expected = placeDataQualityPopover(at, details()!.scrollHeight, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    const pop = details()!;
    expect(getComputedStyle(pop).position).toBe('fixed');
    expect(pop.style.top).toBe(`${expected.top}px`);
    expect(pop.style.left).toBe(`${expected.left}px`);
    expect(pop.style.maxHeight).toBe(`${expected.maxHeight}px`);

    at.left = 20;
    at.right = 80;
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(details()!.style.left).toBe('20px');

    pop.querySelector<HTMLButtonElement>('button[aria-label="Close data quality"]')!.click();
    fixture.detectChanges();
    expect(removed).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function), true);
  });
});
