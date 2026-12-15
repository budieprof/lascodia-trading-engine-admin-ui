import { describe, expect, it } from 'vitest';

import { blockedSignal, partialFillSignal, trace } from './strategy-trace.fixtures';
import {
  chainTimeline,
  isBlockedState,
  readId,
  refusalText,
  scopeText,
  stateLabel,
  traceQuery,
} from './strategy-trace.logic';

describe('strategy trace logic (UI4)', () => {
  it('builds the trace query: an order wins over a signal, nothing = the newest signals', () => {
    expect(traceQuery(null)).toBe('');
    expect(traceQuery({ signalId: 5 })).toBe('?signalId=5');
    expect(traceQuery({ signalId: 5, orderId: 7 })).toBe('?orderId=7');
    expect(traceQuery({}, 10)).toBe('?limit=10');
  });

  it('reads only positive integer ids from the URL', () => {
    expect(readId('12')).toBe(12);
    expect(readId('0')).toBeNull();
    expect(readId('abc')).toBeNull();
    expect(readId(null)).toBeNull();
  });

  it('says the states in words and knows which ones explain a strategy that is not trading', () => {
    expect(stateLabel('BlockedBeforeSignal')).toBe('Held back before a signal');
    expect(stateLabel('PositionOpen')).toBe('Position open');
    expect(stateLabel('SomethingNew')).toBe('SomethingNew');
    expect(isBlockedState('Blocked')).toBe(true);
    expect(isBlockedState('MissingInputs')).toBe(true);
    expect(isBlockedState('PositionOpen')).toBe(false);
  });

  it('a blocked chain reads signal → Tier-2 block → terminal, with a link to the account', () => {
    const events = chainTimeline(blockedSignal());
    expect(events.map((e) => e.kind)).toEqual(['signal', 'tier2', 'terminal']);
    expect(events[1].tone).toBe('bad');
    expect(events[1].detail).toContain('Daily drawdown limit');
    expect(events[1].route).toEqual(['/trading-accounts', 101]);
    expect(events[2].title).toBe('Ends: Blocked');
    expect(events[2].route).toBeNull();
  });

  it('a partial fill reads both deals, the EA command and the position, in time order', () => {
    const events = chainTimeline(partialFillSignal());
    expect(events.map((e) => e.title)).toEqual([
      'Signal #600 generated',
      'Signal validation (Tier 1): passed',
      'Order #700: Created',
      'Order #700: Partially filled',
      'Order #700: Filled',
      'Position #800 opened',
      'EA command #9 ReportDealHistory (pending)',
      'Ends: Position open',
    ]);
    const command = events.find((e) => e.kind === 'command')!;
    expect(command.correlationId).toBe('deal-review-700');
    expect(events[0].correlationId).toBe('sig-600');
    expect(events[3].route).toEqual(['/orders', 700]);
    expect(events[events.length - 1].route).toEqual(['/positions', 800]);
  });

  it('describes the scope and the refusals', () => {
    expect(scopeText(trace())).toBe('Showing the newest 2 of 2 signal(s).');
    expect(scopeText(trace({ focusOrderId: 700 }))).toBe('Showing the chain of order #700 only.');
    expect(scopeText(trace({ signals: [], totalSignals: 0 }))).toBe(
      'This strategy has no signals yet.',
    );
    expect(refusalText('-403', 'The strategy trace needs the signals.read permission.')).toBe(
      'You may not see this trace: The strategy trace needs the signals.read permission.',
    );
    expect(refusalText('-14', 'Strategy not found')).toBe('Strategy not found');
  });
});
