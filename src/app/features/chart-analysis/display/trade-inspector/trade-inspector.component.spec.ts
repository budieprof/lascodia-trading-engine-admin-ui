import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { TradeInspectorComponent } from './trade-inspector.component';
import {
  ACCOUNT_SUBJECT,
  CHAIN,
  CLOSED_POSITION,
  DOSSIER,
  LIFECYCLE,
  MODEL,
  ORDER,
  REGIME,
  REJECTIONS,
  SIGNAL,
  STORY,
  TIMELINE,
} from './trade-inspector.fixtures';
import type { TradeInspectorSubject } from './trade-inspector.types';

const env = (data: unknown) => ({ data, status: true, message: null, responseCode: '00' });
const paged = (rows: unknown[]) => ({ data: rows, pager: { totalItemCount: rows.length } });

const ROUTES: [RegExp, unknown][] = [
  [/^\/position\/501\/lifecycle/, LIFECYCLE],
  [/^\/position\/501$/, CLOSED_POSITION],
  [
    /^\/order\/9001\/timing$/,
    {
      orderId: 9001,
      signalTriggeredAt: null,
      signalGeneratedAt: null,
      orderPlacedAt: null,
      orderFilledAt: null,
    },
  ],
  [/^\/order\/9001$/, ORDER],
  [/^\/trade-signal\/4401\/story$/, STORY],
  [/^\/trade-signal\/4401\/rejections/, paged(REJECTIONS)],
  [/^\/trade-signal\/4401$/, SIGNAL],
  [/^\/market-intelligence\/regime-records\/list/, paged([REGIME])],
  [/^\/ml-model\/31$/, MODEL],
  [/^\/strategy-intelligence\/dossier\/77\?asOf=/, DOSSIER],
  [/^\/execution-intelligence\/chains\/9001$/, { chain: CHAIN, revisions: [] }],
  [/^\/strategy\/77\/parity\/timeline\?/, TIMELINE],
];

const ALL = [
  'orders.read',
  'signals.read',
  'access.trader',
  'smx.read',
  'ml.read',
  'strategies.read',
];

function setup(subject: TradeInspectorSubject = ACCOUNT_SUBJECT, grants = ALL) {
  const get = vi.fn((path: string) => {
    const hit = ROUTES.find(([re]) => re.test(path));
    return of(
      hit ? env(hit[1]) : { data: null, status: false, message: 'no fixture', responseCode: '-1' },
    );
  });
  const write = vi.fn(() => {
    throw new Error('the inspector must not write');
  });
  TestBed.configureTestingModule({
    imports: [TradeInspectorComponent],
    providers: [
      provideRouter([]),
      provideAuthWithPermissions(...grants),
      {
        provide: ApiService,
        useValue: { get, post: write, put: write, patch: write, delete: write },
      },
    ],
  });
  const fixture = TestBed.createComponent(TradeInspectorComponent);
  fixture.componentRef.setInput('subject', subject);
  fixture.componentRef.setInput('currentSubject', () => subject);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as
      HTMLButtonElement | undefined;
  const tab = (name: string) => {
    button(name)!.click();
    fixture.detectChanges();
  };
  return { fixture, root, get, write, button, tab, cmp: fixture.componentInstance };
}

afterEach(() => TestBed.resetTestingModule());

describe('TradeInspectorComponent', () => {
  it('shows the trade with its source, ids and outcome, each value’s kind in words', () => {
    const { root } = setup();
    const text = root.textContent ?? '';
    expect(text).toContain('Account · EURUSD');
    expect(text).toContain('Account #17 · broker position');
    expect(text).toContain('BP-88');
    expect(text).toContain('+150.00 USD');
    expect(text).toContain('+1.50R');
    expect(root.querySelector('[data-section="outcome"] .kind')?.textContent?.trim()).toBe(
      'realised',
    );
  });

  it('reads with GET only and offers no trading action', () => {
    const { root, get, write, tab } = setup();
    expect(get).toHaveBeenCalled();
    for (const t of ['Decision', 'Execution']) tab(t);
    expect(write).not.toHaveBeenCalled();
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).toEqual([
      'Close',
      'Trade',
      'Decision',
      'Execution',
      'Alternative exit',
      'Go to the first mismatched candle',
    ]);
  });

  it('C19: the Alternative exit tab is research only and sends nothing by itself', () => {
    const { root, write, tab } = setup();
    tab('Alternative exit');
    // Without lab permissions it explains what is needed; nothing is sent either way.
    expect(root.querySelector('[data-testid="exit-replay-no-access"]')).not.toBeNull();
    expect(write).not.toHaveBeenCalled();
  });

  it('reconstructs the decision with the gaps labelled and permission-checked links', () => {
    const { root, tab } = setup();
    tab('Decision');
    const text = root.textContent ?? '';
    expect(text).toContain(
      'Unavailable on this engine: no decision record with observed condition values is stored',
    );
    expect(text).toContain('At max open positions');
    expect(text).toContain('Trending');
    const links = [...root.querySelectorAll('[data-section="links"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toContain(
      '/strategy-intelligence/dossier/strategies/77?asOf=2026-10-08T10:00:00.000Z',
    );
    expect(links).toContain('/strategy-intelligence/execution/chains/9001');
  });

  it('blocks a stale RouterLink before the next render and preserves allowed navigation', () => {
    const { root, tab, fixture, write } = setup();
    let current: TradeInspectorSubject | null = ACCOUNT_SUBJECT;
    fixture.componentRef.setInput('currentSubject', () => current);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    tab('Decision');
    const dossier = root.querySelector<HTMLAnchorElement>('[data-section="links"] a')!;
    dossier.click();
    expect(navigate).toHaveBeenCalledOnce();
    current = null;
    dossier.click();
    const openTab = new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true });
    dossier.dispatchEvent(openTab);
    expect(openTab.defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
  });

  it('names the key a hidden link needs', () => {
    const { root, tab } = setup(ACCOUNT_SUBJECT, [
      'orders.read',
      'signals.read',
      'strategies.read',
    ]);
    tab('Decision');
    const text = root.querySelector('[data-section="links"]')?.textContent ?? '';
    expect(text).toContain('Execution investigation (SX-5 chain) · needs smx.read');
    // Nothing was asked of an SX read the person cannot make.
    expect(root.textContent).toContain('Needs smx.read');
  });

  it('navigates to the first mismatched candle', () => {
    const { tab, button, cmp } = setup();
    const go = vi.fn();
    cmp.goToCandle.subscribe(go);
    tab('Execution');
    button('Go to the first mismatched candle')!.click();
    expect(go).toHaveBeenCalledWith(Date.parse('2026-10-08T10:00:00Z'));
  });

  it('closes on Close and on Escape, and keeps pointer events off the chart', () => {
    const { root, button, cmp, fixture } = setup();
    const closed = vi.fn();
    cmp.closed.subscribe(closed);
    button('Close')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(2);
    const leaked = vi.fn();
    root.parentElement?.addEventListener('pointerdown', leaked);
    root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(leaked).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('loads a new subject afresh', () => {
    const { fixture, root, get } = setup();
    get.mockClear();
    fixture.componentRef.setInput('subject', {
      source: 'replay',
      symbol: 'GBPUSD',
    } satisfies TradeInspectorSubject);
    fixture.detectChanges();
    expect(get).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Replay · GBPUSD');
  });
});
