import { describe, expect, it, vi } from 'vitest';
import { RecordingContext } from '@shared/pine-chart/testing/recording-context';
import { DisplayFrame } from './display-frame';
import type { DisplayMark } from './mark-model';
import { paintTradeMarks, TradeMarksPrimitive } from './trade-marks-primitive';

const pane = { width: 640, height: 360 };
const palette = { surface: '#fff', ink: '#111', selection: '#235' };
const mark: DisplayMark = {
  id: 'a',
  recordId: 17,
  color: '#732',
  kind: 'entry',
  source: 'paper',
  sourceClass: 'paper',
  symbol: 'EURUSD',
  timeMs: 42,
  price: 1.151,
  barSide: 'above',
  side: 'buy',
  open: false,
  compact: '1.151',
  label: 'Buy 1.151',
};

describe('trade marks primitive', () => {
  it('publishes exactly the painted boxes with the original records and no line hit', () => {
    const frame = new DisplayFrame(true);
    const broker: DisplayMark = { ...mark, id: 'broker', source: 'closed', sourceClass: 'broker' };
    frame.setRecords([mark, { ...mark, id: 'b' }, broker]);
    frame.setFocus({ selected: 'a' });
    frame.setPriceTags([
      {
        id: 'tag',
        x: 640,
        y: 101,
        width: 55,
        height: 16,
        side: 'right',
        text: 'SL',
        priority: 1,
        timeMs: 0,
      },
    ]);
    const result = frame.placed({
      ...pane,
      from: 0,
      to: 100,
      head: 100,
      barSpacing: 8,
      pixelRatio: 1,
      referenceY: [10, 110],
      project: (m) => ({ x: m === broker ? 400 : 140, y: 100, index: 90 }),
      measure: (text) => ({ text, width: text.length * 6 }),
      obstacles: [],
      obstacleRevision: 0,
    });
    const ctx = new RecordingContext();
    const hits = paintTradeMarks(ctx.asCtx(), pane, result, palette);
    expect(hits.map((h) => h.type)).toEqual(['cluster', 'mark']);
    expect(hits[0].cluster.primary.mark).toBe(mark);
    expect(hits[1].cluster.primary.mark).toBe(broker);
    expect(ctx.texts().map((t) => t.text)).toEqual(['2▲', '▲ 1.151']);
    expect(ctx.rects().map((r) => r.style)).toEqual([palette.surface, broker.color]);
    for (const [i, hit] of hits.entries()) {
      expect(ctx.rects()[i]).toMatchObject({ x: hit.x, y: hit.y, w: hit.width, h: hit.height });
    }
  });

  it('clears hits and releases the update callback on detach', () => {
    const publish = vi.fn(),
      requestUpdate = vi.fn();
    const primitive = new TradeMarksPrimitive(
      () => null,
      () => palette,
      publish,
    );
    primitive.attached({ requestUpdate });
    primitive.refresh();
    primitive.detached();
    primitive.refresh();
    expect(requestUpdate).toHaveBeenCalledOnce();
    expect(publish).toHaveBeenCalledExactlyOnceWith([]);
  });
});
