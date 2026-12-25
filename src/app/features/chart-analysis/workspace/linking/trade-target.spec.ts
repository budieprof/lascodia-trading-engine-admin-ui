import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TRADABLE_PANES,
  TRADE_ACTION_LABELS,
  paneName,
  requestMatchesTarget,
  resolveTradeTarget,
  type AccountChoice,
  type TradeAction,
  type TradeTargetInput,
} from './trade-target';

// C14 (P1-LINK): a trading action uses only the explicitly selected instrument and account, on the explicitly selected
// pane. Every other case is refused with words. The resolver is pure: these specs import nothing that can trade.

const ACTIONS = Object.keys(TRADE_ACTION_LABELS) as TradeAction[];

const input = (over: Partial<TradeTargetInput> = {}): TradeTargetInput => ({
  action: 'submit-ticket',
  origin: 'operator',
  source: { id: 'main', symbol: 'EURUSD' },
  selection: {
    activePaneId: 'main',
    instrument: 'EURUSD',
    account: { id: 27, chosenBy: 'ticket' },
  },
  accountsInScope: [27, 31],
  ...over,
});

const withSelection = (sel: Partial<TradeTargetInput['selection']>, over = {}) => {
  const base = input(over);
  return { ...base, selection: { ...base.selection, ...sel } };
};

describe('resolveTradeTarget — the allowed case', () => {
  it('allows the explicitly selected instrument and account on the active main chart', () => {
    expect(resolveTradeTarget(input())).toEqual({
      ok: true,
      paneId: 'main',
      symbol: 'EURUSD',
      accountId: 27,
    });
  });

  it('allows an account chosen in the console scope', () => {
    const r = resolveTradeTarget(withSelection({ account: { id: 31, chosenBy: 'scope' } }));
    expect(r).toMatchObject({ ok: true, accountId: 31 });
  });

  it('allows every action under the same conditions', () => {
    for (const action of ACTIONS) expect(resolveTradeTarget(input({ action })).ok).toBe(true);
  });

  it('compares instruments by trimmed upper case only, and returns the selected spelling untouched', () => {
    const r = resolveTradeTarget(
      withSelection({ instrument: ' eurusd ' }, { source: { id: 'main', symbol: 'EURUSD' } }),
    );
    expect(r).toMatchObject({ ok: true, symbol: 'eurusd' });
  });

  it('allows a panel when the caller lists it as tradable', () => {
    const r = resolveTradeTarget(
      input({
        source: { id: 'p2', symbol: 'GBPUSD' },
        selection: {
          activePaneId: 'p2',
          instrument: 'GBPUSD',
          account: { id: 27, chosenBy: 'ticket' },
        },
        tradablePanes: ['main', 'p2'],
      }),
    );
    expect(r).toMatchObject({ ok: true, paneId: 'p2', symbol: 'GBPUSD' });
  });
});

describe('resolveTradeTarget — every refusal, with words', () => {
  const refused = (i: TradeTargetInput) => {
    const r = resolveTradeTarget(i);
    if (r.ok) throw new Error('expected a refusal');
    expect(r.reason.length).toBeGreaterThan(20);
    return r;
  };

  it('refuses an action that came through a link group', () => {
    const r = refused(input({ origin: 'link' }));
    expect(r.code).toBe('linked-origin');
    expect(r.reason).toContain('never the trade');
  });

  it('refuses when no pane is selected', () => {
    expect(refused(withSelection({ activePaneId: null })).code).toBe('no-active-pane');
  });

  it('refuses an action from a pane other than the selected one, naming both', () => {
    const r = refused(withSelection({ activePaneId: 'p1' }));
    expect(r.code).toBe('not-active-pane');
    expect(r.reason).toContain('the main chart');
    expect(r.reason).toContain('chart p1');
  });

  it('refuses a split panel by default, even when it is selected', () => {
    const r = refused(
      input({
        source: { id: 'p1', symbol: 'GBPUSD' },
        selection: {
          activePaneId: 'p1',
          instrument: 'GBPUSD',
          account: { id: 27, chosenBy: 'ticket' },
        },
      }),
    );
    expect(r.code).toBe('pane-not-tradable');
    expect(DEFAULT_TRADABLE_PANES).toEqual(['main']);
  });

  it('refuses a pane that shows no instrument', () => {
    expect(refused(input({ source: { id: 'main', symbol: null } })).code).toBe('no-instrument');
    expect(refused(input({ source: { id: 'main', symbol: '   ' } })).code).toBe('no-instrument');
  });

  it('refuses a synthetic spread or ratio', () => {
    const r = refused(input({ source: { id: 'main', symbol: 'EURUSD', synthetic: true } }));
    expect(r.code).toBe('synthetic');
  });

  it('refuses during Bar Replay', () => {
    const r = refused(input({ source: { id: 'main', symbol: 'EURUSD', replay: true } }));
    expect(r.code).toBe('replay');
    expect(r.reason).toContain('simulation');
  });

  it('refuses when no instrument was selected for trading', () => {
    expect(refused(withSelection({ instrument: null })).code).toBe('no-selected-instrument');
    expect(refused(withSelection({ instrument: '' })).code).toBe('no-selected-instrument');
  });

  it('refuses when a linked symbol switch changed the chart under an open ticket', () => {
    const r = refused(input({ source: { id: 'main', symbol: 'GBPUSD' } }));
    expect(r.code).toBe('instrument-mismatch');
    expect(r.reason).toContain('EURUSD');
    expect(r.reason).toContain('GBPUSD');
  });

  it('refuses when no account is selected, or the id is not valid', () => {
    expect(refused(withSelection({ account: null })).code).toBe('no-account');
    for (const id of [0, -3, 1.5, Number.NaN])
      expect(refused(withSelection({ account: { id, chosenBy: 'ticket' } })).code).toBe(
        'no-account',
      );
  });

  it('refuses an account nobody chose (filled in as the only live one)', () => {
    const r = refused(withSelection({ account: { id: 27, chosenBy: 'sole' } }));
    expect(r.code).toBe('account-not-chosen');
    expect(r.reason).toContain('27');
  });

  it('refuses an unknown choice value (fails closed)', () => {
    const r = refused(withSelection({ account: { id: 27, chosenBy: 'guess' as AccountChoice } }));
    expect(r.code).toBe('account-not-chosen');
  });

  it('refuses an account outside the current scope', () => {
    const r = refused(input({ accountsInScope: [31] }));
    expect(r.code).toBe('account-out-of-scope');
    expect(refused(input({ accountsInScope: [] })).code).toBe('account-out-of-scope');
  });

  it('names the action in every refusal', () => {
    for (const action of ACTIONS) {
      const r = resolveTradeTarget(input({ action, origin: 'link' }));
      expect(!r.ok && r.reason.startsWith(TRADE_ACTION_LABELS[action])).toBe(true);
    }
  });

  it('checks in a fixed order: the first failing rule answers', () => {
    const everythingWrong = input({
      origin: 'link',
      source: { id: 'p1', symbol: null, synthetic: true, replay: true },
      selection: { activePaneId: null, instrument: null, account: null },
      accountsInScope: [],
    });
    expect(refused(everythingWrong).code).toBe('linked-origin');
    expect(refused({ ...everythingWrong, origin: 'operator' }).code).toBe('no-active-pane');
  });
});

describe('resolveTradeTarget — exhaustive: allowed only when every condition holds', () => {
  it('allows exactly one combination of the boolean conditions', () => {
    let allowed = 0;
    let total = 0;
    for (const operator of [true, false])
      for (const active of [true, false])
        for (const tradable of [true, false])
          for (const notSynthetic of [true, false])
            for (const notReplay of [true, false])
              for (const sameSymbol of [true, false])
                for (const explicit of [true, false])
                  for (const inScope of [true, false]) {
                    total++;
                    const r = resolveTradeTarget({
                      action: 'open-ticket',
                      origin: operator ? 'operator' : 'link',
                      source: {
                        id: 'main',
                        symbol: 'EURUSD',
                        synthetic: !notSynthetic,
                        replay: !notReplay,
                      },
                      selection: {
                        activePaneId: active ? 'main' : 'p1',
                        instrument: sameSymbol ? 'EURUSD' : 'USDJPY',
                        account: { id: 27, chosenBy: explicit ? 'ticket' : 'sole' },
                      },
                      accountsInScope: inScope ? [27] : [31],
                      tradablePanes: tradable ? ['main'] : [],
                    });
                    if (r.ok) allowed++;
                  }
    expect(total).toBe(256);
    expect(allowed).toBe(1);
  });
});

describe('resolveTradeTarget — purity', () => {
  it('does not change its input', () => {
    const i = input();
    const copy = JSON.parse(JSON.stringify(i));
    resolveTradeTarget(i);
    expect(i).toEqual(copy);
  });

  it('gives the same answer twice', () => {
    expect(resolveTradeTarget(input())).toEqual(resolveTradeTarget(input()));
  });
});

describe('requestMatchesTarget', () => {
  const target = resolveTradeTarget(input());

  it('passes a request for the target account and symbol', () => {
    expect(requestMatchesTarget({ tradingAccountId: 27, symbol: 'eurusd' }, target)).toBeNull();
  });

  it('refuses another account, another symbol, or no request', () => {
    expect(requestMatchesTarget({ tradingAccountId: 31, symbol: 'EURUSD' }, target)).toContain(
      'account 31',
    );
    expect(requestMatchesTarget({ tradingAccountId: 27, symbol: 'GBPUSD' }, target)).toContain(
      'GBPUSD',
    );
    expect(requestMatchesTarget(null, target)).toContain('no order');
  });

  it('passes a refused target’s reason through', () => {
    const refused = resolveTradeTarget(input({ origin: 'link' }));
    expect(requestMatchesTarget({ tradingAccountId: 27, symbol: 'EURUSD' }, refused)).toBe(
      !refused.ok ? refused.reason : '',
    );
  });

  it('does not change the request', () => {
    const req = { tradingAccountId: 27, symbol: 'EURUSD' };
    requestMatchesTarget(req, target);
    expect(req).toEqual({ tradingAccountId: 27, symbol: 'EURUSD' });
  });
});

describe('paneName', () => {
  it('names the main chart and a panel', () => {
    expect(paneName('main')).toBe('the main chart');
    expect(paneName('p3')).toBe('chart p3');
  });
});
