import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ReplayStatusComponent } from './replay-status.component';
import { replayStatus, type ReplayStatusInput } from './replay-status';

const T = Date.parse('2026-09-14T13:00:00Z');
const input: ReplayStatusInput = {
  tickMode: false,
  tickSourceId: null,
  resolution: '60',
  intrabarSource: '1',
  intrabarOn: true,
  intrabarNote: null,
  forming: false,
  playing: true,
  speed: 10,
  clockMs: T,
  lastClosedMs: T - 3_600_000,
};

function render(s: ReplayStatusInput | null) {
  const fixture = TestBed.createComponent(ReplayStatusComponent);
  fixture.componentRef.setInput('status', s ? replayStatus(s) : null);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const text = (id: string) =>
    el.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() ?? null;
  return { fixture, el, text };
}

describe('ReplayStatusComponent (C23)', () => {
  it('shows the badge, clock, last closed bar, speed and source in words', () => {
    const { text } = render(input);
    expect(text('replay-badge')).toBe('SIMULATION');
    expect(text('replay-clock')).toBe('2026-09-14 13:00 UTC');
    expect(text('replay-last-closed')).toBe('2026-09-14 12:00 UTC');
    expect(text('replay-speed')).toBe('Playing · 10 steps/s');
    expect(text('replay-source')).toBe('1h rebuilt from 1-minute bars');
  });

  it('prints the tick clock to the millisecond and uses the page’s clock when given', () => {
    const { fixture, text } = render({
      ...input,
      tickMode: true,
      tickSourceId: 'src',
      clockMs: T + 5_123,
    });
    expect(text('replay-clock')).toBe('2026-09-14 13:00:05.123 UTC');
    fixture.componentRef.setInput(
      'formatTime',
      (ms: number, precise: boolean) => `${precise ? 'P' : 'B'}${ms}`,
    );
    fixture.detectChanges();
    expect(text('replay-clock')).toBe(`P${T + 5_123}`);
    expect(text('replay-last-closed')).toBe(`B${T - 3_600_000}`);
  });

  it('uses the linked pane’s own closed bar while sharing the precise tick clock', () => {
    const { fixture, el, text } = render({ ...input, tickMode: true, clockMs: T + 123 });
    fixture.componentRef.setInput('overlay', true);
    fixture.componentRef.setInput('linkedResolution', '4h');
    fixture.detectChanges();
    expect(el.classList.contains('overlay')).toBe(true);
    expect(text('replay-clock')).toBe('2026-09-14 13:00:00.123 UTC');
    expect(text('replay-last-closed')).toBe('not known');
    expect(text('replay-source')).toBe('Whole 4h bars · linked');
    fixture.componentRef.setInput('linkedClosedMs', T - 5 * 3_600_000);
    fixture.detectChanges();
    expect(text('replay-last-closed')).toBe('2026-09-14 08:00 UTC');
  });

  it('says "not known" rather than leaving a blank', () => {
    const { text } = render({ ...input, lastClosedMs: null });
    expect(text('replay-last-closed')).toBe('not known');
  });

  it('renders nothing outside replay', () => {
    const { el } = render(null);
    expect(el.querySelector('[data-testid="replay-status"]')).toBeNull();
  });
});
