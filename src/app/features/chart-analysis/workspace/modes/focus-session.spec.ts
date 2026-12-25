import { describe, expect, it } from 'vitest';

import { DEFAULT_LAYER_GROUPS } from '../../overlays/layer-groups';
import { FocusSession, type FocusReturnPoint } from './focus-session';

const POINT: FocusReturnPoint = {
  symbol: 'EURUSD',
  resolution: '60',
  view: { barSpacing: 8, rightOffset: -40, paneHeights: [500] },
  paneOrder: ['main', 'GBPUSD-15'],
  selection: 'pos:12',
  scroll: { watchlist: 320 },
  display: { display: { fit: 'all' }, layerGroups: DEFAULT_LAYER_GROUPS, sidePane: 'details' },
  modeId: 'trading',
};

describe('FocusSession (C09)', () => {
  it('holds saving while focused and hands back the exact return point', () => {
    const f = new FocusSession();
    expect(f.holdsSave()).toBe(false);
    f.enter(POINT, 'Focused on GBPUSD', 100);
    expect(f.holdsSave()).toBe(true);
    expect(f.returnLabel()).toBe('Return to EURUSD · 60');
    expect(f.leave()).toBe(POINT);
    expect(f.holdsSave()).toBe(false);
    expect(f.leave()).toBeNull();
  });

  it('entering again keeps the first return point: one action gets all the way back', () => {
    const f = new FocusSession();
    f.enter(POINT, 'first', 100);
    f.enter({ ...POINT, symbol: 'GBPUSD' }, 'second', 200);
    expect(f.current()).toMatchObject({ label: 'second', since: 100 });
    expect(f.leave()?.symbol).toBe('EURUSD');
  });

  it('keep ends focus without a return point, so the current state saves as an edit', () => {
    const f = new FocusSession();
    f.enter(POINT, 'x');
    f.keep();
    expect(f.holdsSave()).toBe(false);
    expect(f.leave()).toBeNull();
  });
});
