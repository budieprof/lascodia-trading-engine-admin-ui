import { describe, expect, it, vi } from 'vitest';
import { DisplayFrame, type FrameViewport } from './display-frame';
import type { DisplayMark } from './mark-model';

function mark(id: string, extra: Partial<DisplayMark> = {}): DisplayMark {
  return Object.freeze({
    id,
    recordId: id,
    source: 'paper',
    sourceClass: 'paper',
    kind: 'entry',
    symbol: 'EURUSD',
    timeMs: 100,
    price: 1.1,
    side: 'buy',
    barSide: 'below',
    strategyId: 1208,
    open: false,
    color: '#fff',
    compact: '1.1',
    label: 'Buy 1.1',
    ...extra,
  });
}
function viewport(): FrameViewport {
  return {
    from: 0,
    to: 100,
    referenceY: [120, 180],
    width: 800,
    height: 400,
    pixelRatio: 2,
    barSpacing: 8,
    head: 600,
    obstacleRevision: 0,
    obstacles: [],
    measure: (text) => ({ text, width: text.length * 6 }),
    project: vi.fn(() => ({ x: 200, y: 200, index: 100 })),
  };
}

describe('shared display frame', () => {
  it('moves price tags alone until they would cover another label', () => {
    const frame = new DisplayFrame(true);
    const view = viewport();
    const tag = {
      id: 'ask',
      timeMs: 100,
      text: 'Ask',
      priority: 1 as const,
      side: 'right' as const,
      x: 800,
      y: 210,
      width: 60,
      height: 16,
    };
    frame.setRecords([mark('trade')]);
    frame.setPriceTags([tag]);
    frame.placed(view);
    frame.setPriceTags([{ ...tag, y: 212 }]);
    expect(frame.placed(view).placed[0].box.y).toBe(204);
    expect(view.project).toHaveBeenCalledOnce();
    frame.setPriceTags([{ ...tag, width: 620 }]);
    const moved = frame.placed(view);
    expect(view.project).toHaveBeenCalledTimes(2);
    expect(moved.placed[1].box.y).toBeLessThan(200);
  });

  it('solves once for identical views and refreshes after scale, data, controls or font changes', () => {
    const frame = new DisplayFrame(true);
    const view = viewport();
    frame.setRecords([mark('1')]);
    const result = frame.placed(view);
    expect(frame.placed({ ...view })).toBe(result);
    expect(view.project).toHaveBeenCalledOnce();
    for (const next of [
      { referenceY: [120, 181] as const },
      { obstacleRevision: 1 },
      { width: 720 },
      { pixelRatio: 1 },
    ]) {
      expect(frame.placed({ ...view, ...next })).not.toBe(result);
    }
    frame.invalidate();
    frame.placed(view);
    frame.setRecords([mark('2')]);
    expect(frame.placed(view).records.map((m) => m.id)).toEqual(['2']);
    expect(view.project).toHaveBeenCalledTimes(7);
  });

  it('cuts replay and filters before projection, then reconciles visible and suppressed history', () => {
    const marks = [
      mark('1'),
      mark('2', { strategyId: 9999 }),
      mark('3', { timeMs: 120 }),
      mark('4', { source: 'timeline' }),
    ];
    const frame = new DisplayFrame(true);
    frame.setRecords(marks);
    frame.setState({ strategyFilter: { ids: [1208] }, density: { timeline: 'off' } }, 1);
    const view = { ...viewport(), cutMs: 120 };
    const result = frame.placed(view);
    expect(view.project).toHaveBeenCalledTimes(2);
    expect(result.records.map((m) => m.id)).toEqual(['1', '4']);
    expect(result.hidden).toEqual([marks[3]]);
    expect(result.placed.map((r) => r.request.id)).toEqual(['1']);
    expect(result.glyphs.get('1')?.alpha).toBe(0.35);
    expect(frame.placed({ ...view, head: 125 }).glyphs.get('1')?.alpha).toBe(1);
  });

  it('uses the selected member as the anchor and keeps its cluster bright even in marker mode', () => {
    const frame = new DisplayFrame(true);
    frame.setRecords([mark('a'), mark('b', { timeMs: 105 })]);
    frame.setState({ density: { paper: 'markers' } }, 0.75);
    frame.setFocus({ selected: 'a' });
    const result = frame.placed(viewport());
    expect(result.glyphs.get('a')).toMatchObject({ selected: true, alpha: 0.75 });
    expect(result.placed[0].request).toMatchObject({
      id: 'a',
      text: '2▲',
      timeMs: 100,
      priority: 2,
    });
  });

  it('keeps every member accessible when an obstacle fills the pane', () => {
    const frame = new DisplayFrame(true);
    frame.setRecords([mark('a'), mark('b')]);
    const result = frame.placed({
      ...viewport(),
      obstacles: [{ kind: 'pine', x: 0, y: 0, width: 800, height: 400 }],
    });
    expect(result.placed).toEqual([]);
    expect(result.hidden.map((m) => m.id)).toEqual(['a', 'b']);
  });
});

it('groups like annotations without mixing fills, taking event opacity and the replay cut independently', () => {
  const frame = new DisplayFrame(true);
  const annotation = {
    source: 'events' as const,
    sourceClass: null,
    kind: 'event' as const,
    annotation: { type: 'Rung' as const, glyph: '■' },
  };
  frame.setRecords([
    mark('a', annotation),
    mark('b', annotation),
    mark('c', { ...annotation, annotation: { type: 'Signal', glyph: '▲' } }),
    mark('d'),
    mark('future', { ...annotation, timeMs: 130 }),
  ]);
  frame.setState({}, 0, new Set(), 0.6);
  const view = { ...viewport(), cutMs: 125 };
  const shown = frame.placed(view);
  expect(shown.hidden.map((m) => m.id)).toEqual(['d']);
  expect(shown.glyphs.size).toBe(2);
  expect(shown.glyphs.get('b')?.cluster.members).toHaveLength(2);
  expect(shown.glyphs.get('c')?.alpha).toBeCloseTo(0.3);
  frame.setState({ density: { events: 'off' } }, 1);
  expect(frame.placed(view).hidden.map((m) => m.id)).toEqual(['a', 'b', 'c']);
});
