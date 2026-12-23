import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { strategyMarketLinks, type MarketLink } from '../../model/market-links';
import { MiRelatedLinksComponent } from './mi-related-links.component';

@Component({
  standalone: true,
  imports: [MiRelatedLinksComponent],
  template: `<app-mi-related-links [links]="links()" testId="host-market" />`,
})
class HostComponent {
  readonly links = signal<readonly MarketLink[]>(
    strategyMarketLinks(
      { strategyId: 42, symbol: 'EURUSD', timeframe: 'H1', asOf: '2026-12-22T15:00:00.000Z' },
      'host-market',
    ),
  );
}

function render(canSee: boolean) {
  TestBed.configureTestingModule({
    imports: [HostComponent],
    providers: [provideRouter([]), provideAuthWithPermissions(...(canSee ? ['smx.read'] : []))],
  });
  if (!canSee) {
    // The double answers every path; a person without smx.read cannot open the market area.
    const fake = TestBed.inject(AuthService) as unknown as Record<string, unknown>;
    fake['canSeePath'] = (url: string) => !url.startsWith('/strategy-intelligence/market');
  }
  const f = TestBed.createComponent(HostComponent);
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement };
}

describe('MiRelatedLinksComponent', () => {
  it('links into the market pages with every filter in the query', () => {
    const { el } = render(true);
    const nav = el.querySelector('[data-testid="host-market"]')!;
    expect(nav.getAttribute('aria-label')).toBe('Market intelligence');
    const rec = el.querySelector('[data-testid="host-market-records"]')!.getAttribute('href')!;
    expect(rec).toContain('/strategy-intelligence/market/records?');
    expect(rec).toContain('strategyId=42');
    expect(rec).toContain('symbol=EURUSD');
    expect(rec).toContain('timeframe=H1');
    expect(rec).toContain('asOf=2026-12-22T15:00:00.000Z');
    expect(
      el.querySelector('[data-testid="host-market-declines"]')!.getAttribute('href'),
    ).toContain('/strategy-intelligence/market/declines?strategyId=42');
    expect(
      el.querySelector('[data-testid="host-market-comparisons"]')!.getAttribute('href'),
    ).toContain('/strategy-intelligence/market/comparisons?strategyId=42');
  });

  it('renders nothing for a person who cannot open the market area, or without links', () => {
    const { el } = render(false);
    expect(el.querySelector('[data-testid="host-market"]')).toBeNull();
    TestBed.resetTestingModule();
    const again = render(true);
    again.f.componentInstance.links.set([]);
    again.f.detectChanges();
    expect(again.el.querySelector('[data-testid="host-market"]')).toBeNull();
  });
});
