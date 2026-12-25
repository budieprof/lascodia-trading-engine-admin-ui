import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { StudioEntry } from '../../research-studio.entry';
import {
  ENTRY_LABEL,
  ENTRY_LABEL_READ_ONLY,
  StudioEntryLinkComponent,
  entryContext,
} from './studio-entry-link.component';

@Component({
  standalone: true,
  imports: [StudioEntryLinkComponent],
  template: `<app-rs-entry-link [entry]="entry()" [variant]="variant()" label="Old label" />`,
})
class HostComponent {
  readonly entry = signal<StudioEntry>({
    source: 'symbolic-features',
    symbol: 'GBPUSD',
    timeframe: 'H4',
    featureId: 12,
  });
  readonly variant = signal<'button' | 'link'>('button');
}

function render(...perms: string[]) {
  TestBed.configureTestingModule({
    imports: [HostComponent],
    providers: [provideRouter([]), provideAuthWithPermissions(...perms)],
  });
  const f = TestBed.createComponent(HostComponent);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  return {
    f,
    el,
    link: () => el.querySelector('[data-testid="rs-entry-link"]') as HTMLAnchorElement | null,
  };
}

describe('entryContext', () => {
  it('names the market and the record the link carries', () => {
    expect(
      entryContext({
        source: 'symbolic-features',
        symbol: 'GBPUSD',
        timeframe: 'H4',
        featureId: 12,
      }),
    ).toBe('for GBPUSD H4, feature 12');
    expect(
      entryContext({ source: 'trial-report', backtestId: 812, strategyId: 4, symbol: 'EURUSD' }),
    ).toBe('for EURUSD, backtest 812');
    expect(entryContext({ source: 'pine-strategy', strategyId: 4 })).toBe('strategy 4');
    expect(entryContext({ source: 'ml-models' })).toBe('');
  });
});

describe('StudioEntryLinkComponent — one label, one pattern', () => {
  it('with studio.edit: the fixed label (the host label is ignored), a global small button, context in the name', () => {
    const { link } = render('studio.read', 'studio.edit');
    const a = link()!;
    expect(a.textContent?.trim()).toContain(ENTRY_LABEL);
    expect(a.textContent).not.toContain('Old label');
    expect(a.classList.contains('btn')).toBe(true);
    expect(a.classList.contains('btn-sm')).toBe(true);
    // Label-in-name: the accessible name starts with the visible text.
    expect(a.getAttribute('aria-label')).toBe(`${ENTRY_LABEL} for GBPUSD H4, feature 12`);
    expect(a.getAttribute('href')).toContain('new=1');
    expect(a.getAttribute('href')).toContain('feature=12');
  });

  it('read only: says so in VISIBLE text and opens the plain list', () => {
    const { link } = render('studio.read');
    const a = link()!;
    expect(a.textContent?.trim()).toContain(ENTRY_LABEL_READ_ONLY);
    expect(a.getAttribute('aria-label')).toBe(ENTRY_LABEL_READ_ONLY);
    expect(a.getAttribute('href')).toBe('/research-studio');
  });

  it('a row action is the same button, smaller', () => {
    const { f, link } = render('studio.read', 'studio.edit');
    f.componentInstance.variant.set('link');
    f.detectChanges();
    expect(link()!.classList.contains('rs-entry--row')).toBe(true);
    expect(link()!.classList.contains('btn')).toBe(true);
  });

  it('renders nothing without studio.read', () => {
    const { link } = render();
    expect(link()).toBeNull();
  });
});
