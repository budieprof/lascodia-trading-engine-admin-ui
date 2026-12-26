import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Injector } from '@angular/core';

import { ChartPrefsService } from '../chart-prefs.service';
import { DEFAULT_LAYER_GROUPS } from '../../overlays/layer-groups';
import type { ModeTarget } from './chart-mode';
import { MODES_PREF_KEY } from './mode-library';
import { ModeStore } from './mode-store.service';

const PLAIN: ModeTarget = { display: {}, layerGroups: DEFAULT_LAYER_GROUPS, sidePane: 'none' };

function make(initial: string | null = null) {
  const store = new Map<string, string>();
  if (initial) store.set(MODES_PREF_KEY, initial);
  const prefs = {
    getItem: vi.fn((k: string) => store.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void store.set(k, v)),
  };
  const injector = Injector.create({
    providers: [
      { provide: ChartPrefsService, useValue: prefs },
      { provide: ModeStore, useClass: ModeStore },
    ],
  });
  return { modes: injector.get(ModeStore), prefs, store };
}

describe('ModeStore (C09)', () => {
  beforeEach(() => localStorage.clear());

  it('switching returns the state to apply and the state before, and remembers the layout’s mode', () => {
    const { modes, store } = make();
    const r = modes.switchTo(7, 'trading', PLAIN)!;
    expect(r.before).toBe(PLAIN);
    expect(r.after.sidePane).toBe('details');
    expect(r.after.display.fit).toBe('orders');
    expect(modes.activeFor(7)?.id).toBe('trading');
    expect(modes.activeFor(8)).toBeNull();
    expect(JSON.parse(store.get(MODES_PREF_KEY)!).activeByLayout).toEqual({ '7': 'trading' });
  });

  it('an unknown mode does nothing', () => {
    const { modes, prefs } = make();
    expect(modes.switchTo(1, 'u_missing', PLAIN)).toBeNull();
    expect(prefs.setItem).not.toHaveBeenCalled();
  });

  it('reports the differences from the active mode, and none after Update', () => {
    const { modes } = make();
    const { after } = modes.switchTo(1, 'clean', PLAIN)!;
    const changed = { ...after, sidePane: 'news' as const };
    expect(modes.differences(1, changed).map((d) => d.key)).toEqual(['sidePane']);
    modes.saveCurrentInto('clean', changed);
    expect(modes.isCustomised('clean')).toBe(true);
    expect(modes.differences(1, changed)).toEqual([]);
    modes.reset('clean');
    expect(modes.isCustomised('clean')).toBe(false);
  });

  it('save as new makes the layout’s mode, based on the mode it was in', () => {
    const { modes } = make();
    modes.switchTo(1, 'strategy', PLAIN);
    const r = modes.saveAsNew(1, 'My strategy', PLAIN);
    if (!('mode' in r)) throw new Error(r.error);
    expect(r.mode.baseId).toBe('strategy');
    expect(modes.activeFor(1)?.id).toBe(r.mode.id);
  });

  it('a deleted layout loses only its entry; the unsaved layout’s mode moves to its id', () => {
    const { modes } = make();
    modes.switchTo(1, 'clean', PLAIN);
    modes.switchTo(2, 'trading', PLAIN);
    modes.layoutRemoved(1);
    expect(modes.activeFor(1)).toBeNull();
    expect(modes.activeFor(2)?.id).toBe('trading');
    modes.switchTo(null, 'research', PLAIN);
    modes.layoutSaved(9);
    expect(modes.activeFor(9)?.id).toBe('research');
  });

  it('keeps the deleted layout’s active mode when a replacement id is assigned', () => {
    const { modes } = make();
    modes.switchTo(7, 'technical', PLAIN);
    modes.switchTo(3, 'trading', PLAIN);
    modes.layoutDeletedElsewhere(7);
    expect(modes.activeFor(null)?.id).toBe('technical');
    modes.layoutSaved(21);
    expect(modes.activeFor(21)?.id).toBe('technical');
    expect(modes.activeFor(7)).toBeNull();
    expect(modes.activeFor(null)).toBeNull();
    expect(modes.activeFor(3)?.id).toBe('trading');
  });

  it('reads the stored library and re-reads it after hydration', () => {
    const { modes, store } = make('{"v":1,"activeByLayout":{"3":"clean"}}');
    expect(modes.activeFor(3)?.id).toBe('clean');
    store.set(MODES_PREF_KEY, '{"v":1,"activeByLayout":{"3":"trading"}}');
    modes.reload();
    expect(modes.activeFor(3)?.id).toBe('trading');
  });
});
