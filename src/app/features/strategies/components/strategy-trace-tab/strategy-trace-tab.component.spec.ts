import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { StrategiesService } from '@core/services/strategies.service';
import { blockedSignal, partialFillSignal, trace } from './strategy-trace.fixtures';
import { StrategyTraceTabComponent } from './strategy-trace-tab.component';
import type { StrategyTrace } from './strategy-trace.types';

function mount(answer: unknown, inputs: { signalId?: number; orderId?: number } = {}) {
  const getTrace = vi.fn().mockReturnValue(answer);
  TestBed.configureTestingModule({
    imports: [StrategyTraceTabComponent],
    providers: [provideRouter([]), { provide: StrategiesService, useValue: { getTrace } }],
  });
  const fixture = TestBed.createComponent(StrategyTraceTabComponent);
  fixture.componentRef.setInput('strategyId', 10);
  if (inputs.signalId) fixture.componentRef.setInput('signalId', inputs.signalId);
  if (inputs.orderId) fixture.componentRef.setInput('orderId', inputs.orderId);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, getTrace };
}

const ok = (data: StrategyTrace) =>
  of({ status: true, data, message: 'Successful', responseCode: '00' });

describe('StrategyTraceTabComponent (UI4 operator trace)', () => {
  it('shows a blocked strategy: the verdict in plain words, no order, and the risk reason', () => {
    const t = trace({ signals: [blockedSignal()] });
    const { el, getTrace } = mount(ok(t));

    expect(getTrace).toHaveBeenCalledWith(10, { signalId: null, orderId: null });
    const verdict = el.querySelector('[data-testid="trace-verdict"]')!;
    expect(verdict.textContent).toContain('Blocked');
    expect(verdict.textContent).toContain('This is why the strategy is not trading.');
    expect(verdict.textContent).toContain('Daily drawdown limit of 3% reached');
    const chain = el.querySelector('[data-testid="trace-chain"]')!;
    expect(chain.textContent).toContain('Account risk check (Tier 2): blocked');
    expect(chain.textContent).toContain('Ends: Blocked');
    expect(chain.querySelector('table.deals')).toBeNull();
    expect(chain.querySelector('a[href="/trading-accounts/101"]')).not.toBeNull();
    expect(chain.querySelector('a[href="/trade-signals/500"]')).not.toBeNull();
  });

  it('shows a partial fill: both deals, the position link and the EA command correlation id', () => {
    const { el } = mount(ok(trace({ signals: [partialFillSignal()], focusOrderId: 700 })), {
      orderId: 700,
    });

    const chain = el.querySelector('[data-signal="600"]')!;
    expect(chain.textContent).toContain('Position open');
    const rows = chain.querySelectorAll('table.deals tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('111');
    expect(rows[1].textContent).toContain('112');
    expect(chain.querySelector('table.deals caption')!.textContent).toContain('partial fill');
    expect(chain.querySelector('a[href="/positions/800"]')).not.toBeNull();
    expect(chain.querySelector('a[href="/orders/700"]')).not.toBeNull();
    expect(chain.textContent).toContain('deal-review-700');
    expect(chain.textContent).toContain('ord-700');
    // Focused on one chain: the "trace only this signal" link is not offered again.
    expect(chain.textContent).not.toContain('trace only this signal');
    expect(el.textContent).toContain('Showing the chain of order #700 only.');
  });

  it('lists missing inputs and the checks that held a signal back', () => {
    const t = trace({
      signals: [],
      totalSignals: 0,
      verdict: {
        state: 'MissingInputs',
        summary: 'No signal yet. Missing input: the price feed may be stalled.',
        tone: 'warn',
        at: null,
        signalId: null,
        orderId: null,
        positionId: null,
      },
      evaluation: {
        ...trace().evaluation,
        missingInputs: [
          'The newest closed H1 candle of EURUSD opened 2026-12-12 12:00 UTC (2 days ago) — the price feed may be stalled.',
        ],
        recentChecks: [
          {
            at: '2026-12-14T11:55:00Z',
            tier: 'generation',
            source: 'StrategyWorker',
            stage: 'StrategySessionFilter',
            outcome: 'Rejected',
            passed: false,
            plainReason: "Outside the strategy's trading session window.",
            detail: 'outside_session_window',
            tradingAccountId: null,
          },
        ],
      },
    });
    const { el } = mount(ok(t));

    expect(el.querySelector('[data-testid="trace-missing"]')!.textContent).toContain(
      'price feed may be stalled',
    );
    expect(el.querySelector('[data-testid="trace-checks"]')!.textContent).toContain(
      "Outside the strategy's trading session window.",
    );
    expect(el.textContent).toContain('Missing inputs');
    expect(el.textContent).toContain('No signal to trace.');
  });

  it('says what is hidden when the caller may not read orders', () => {
    const { el } = mount(
      ok(
        trace({
          hidden: [
            'Orders, account checks, broker deals, EA commands and positions are hidden: you may not read orders on any account.',
          ],
        }),
      ),
    );
    expect(el.querySelector('[data-testid="trace-hidden"]')!.textContent).toContain(
      'you may not read orders',
    );
  });

  it('shows a refusal in the engine words, from an envelope or an HTTP 403 body', () => {
    const refusal = {
      status: false,
      data: null,
      message: 'The strategy trace needs the signals.read permission.',
      responseCode: '-403',
    };
    const envelope = mount(of(refusal));
    expect(envelope.el.querySelector('[data-testid="trace-error"]')!.textContent).toContain(
      'You may not see this trace: The strategy trace needs the signals.read permission.',
    );
    TestBed.resetTestingModule();
    const http = mount(throwError(() => ({ status: 403, error: refusal })));
    expect(http.el.querySelector('[data-testid="trace-error"]')!.textContent).toContain(
      'signals.read',
    );
  });
});
