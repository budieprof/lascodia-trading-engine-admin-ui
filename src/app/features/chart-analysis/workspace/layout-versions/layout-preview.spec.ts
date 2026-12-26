import { describe, expect, it, vi } from 'vitest';
import { of, throwError } from 'rxjs';

import type { ChartLayoutDto } from '@core/services/chart-layouts.service';
import { LayoutPreviewLoader, previewOf } from './layout-preview';

const ROW: ChartLayoutDto = {
  id: 4,
  name: 'Scalping',
  isActive: false,
  version: 3,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-25T14:05:00Z',
};

const value = (p: ReturnType<typeof previewOf>, label: string) =>
  p.state === 'ready' ? p.lines.find((l) => l.label === label)?.value : undefined;

describe('layout preview (C15)', () => {
  it('reads what the layout would open on, in words', () => {
    const p = previewOf(
      {
        ...ROW,
        state: {
          v: 2,
          symbol: 'EURUSD',
          resolution: '15',
          indicators: [{ defId: 'rsi' }, { defId: 'ema' }],
          scripts: [{ name: 'Breakout' }],
          charts: [{ symbol: 'GBPUSD', resolution: '60' }],
          panel: { sidePane: 'datawindow' },
          dock: { editorText: 'a\nb\nc' },
        },
      },
      'Trading',
    );
    expect(p.state).toBe('ready');
    expect(p.state === 'ready' && p.saved).toBe('Saved 25 Dec 2026, 14:05 UTC');
    expect(value(p, 'Symbol')).toBe('EURUSD');
    expect(value(p, 'Studies')).toBe('2 studies: rsi, ema');
    expect(value(p, 'Pine scripts')).toBe('1 script: Breakout');
    expect(value(p, 'Charts')).toBe('2 charts (GBPUSD 60)');
    expect(value(p, 'Side pane')).toBe('Data window');
    expect(value(p, 'Mode')).toBe('Trading');
    expect(value(p, 'Pine editor')).toBe('Unsaved buffer, 3 lines');
  });

  it('says what is missing rather than leaving it blank', () => {
    const p = previewOf({ ...ROW, state: { v: 2 } }, null);
    expect(value(p, 'Symbol')).toContain('Not saved');
    expect(value(p, 'Studies')).toBe('None');
    expect(value(p, 'Mode')).toBe('No mode');
    expect(previewOf({ ...ROW, state: null }, null)).toMatchObject({
      state: 'ready',
      lines: [{ label: 'Chart', value: expect.stringContaining('default chart') }],
    });
    expect(previewOf({ ...ROW, state: { v: 'x' } }, null)).toMatchObject({ state: 'unavailable' });
  });

  it('notes a layout saved by a newer console', () => {
    const p = previewOf({ ...ROW, state: { v: 9 } }, null);
    expect(p.state === 'ready' && p.notes[0]).toContain('newer console');
  });

  it('shares hover and keyboard reads, and ignores late cache fills after deletion', async () => {
    const get = vi.fn(() => of({ status: true, data: ROW, message: null, responseCode: '00' }));
    const loader = new LayoutPreviewLoader(get);
    const hover = loader.load(ROW, null);
    const focus = loader.load(ROW, null);
    loader.forget(ROW.id);
    await Promise.all([hover, focus]);
    expect(get).toHaveBeenCalledOnce();
    await loader.load(ROW, null);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('reads each layout version once, and words every failure', async () => {
    const get = vi.fn(() =>
      of({
        status: true,
        data: { ...ROW, state: { v: 2, symbol: 'EURUSD' } },
        message: null,
        responseCode: '00',
      }),
    );
    const loader = new LayoutPreviewLoader(get);
    await loader.load(ROW, null);
    await loader.load(ROW, null);
    expect(get).toHaveBeenCalledTimes(1);
    await loader.load({ ...ROW, version: 4 }, null);
    expect(get).toHaveBeenCalledTimes(2);

    const gone = new LayoutPreviewLoader(() =>
      of({ status: false, data: null, message: 'x', responseCode: '-14' }),
    );
    expect(await gone.load(ROW, null)).toMatchObject({
      state: 'unavailable',
      reason: expect.stringContaining('no longer exists'),
    });
    const offline = new LayoutPreviewLoader(() => throwError(() => new Error('net')));
    expect(await offline.load(ROW, null)).toMatchObject({
      reason: 'The engine could not be reached.',
    });
  });
});
