import { describe, expect, it } from 'vitest';

import { CaptionPrimitive } from './caption-primitive';
import {
  BADGE_GAP,
  CAPTION_RIGHT_MARGIN,
  badgeColour,
  badgeWidth,
  drawCaptionRows,
  drawCaptions,
  formatUtcMs,
  layoutCaptionRows,
  wrapCaptionText,
  formatUtcShort,
  shortInstance,
} from './canvas-text';

/** A 2D context that records what is written: each character 6 px wide. */
class FakeCtx {
  font = '';
  textBaseline = 'alphabetic';
  fillStyle = '#000';
  strokeStyle = '#000';
  lineWidth = 1;
  readonly texts: { text: string; x: number; y: number; fill: string }[] = [];
  readonly rects: { x: number; y: number; w: number; h: number }[] = [];
  readonly strokes: { x: number; y: number; w: number; h: number; colour: string }[] = [];
  private readonly stack: { fillStyle: string; strokeStyle: string; textBaseline: string }[] = [];
  save(): void {
    this.stack.push({
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      textBaseline: this.textBaseline,
    });
  }
  restore(): void {
    const s = this.stack.pop();
    if (s) Object.assign(this, s);
  }
  measureText(t: string): { width: number } {
    return { width: t.length * 6 };
  }
  fillText(text: string, x: number, y: number): void {
    this.texts.push({ text, x, y, fill: this.fillStyle });
  }
  fillRect(x: number, y: number, w: number, h: number): void {
    this.rects.push({ x, y, w, h });
  }
  strokeRect(x: number, y: number, w: number, h: number): void {
    this.strokes.push({ x, y, w, h, colour: this.strokeStyle });
  }
}

function fakeCtx() {
  const fake = new FakeCtx();
  return {
    ctx: fake as unknown as CanvasRenderingContext2D,
    texts: fake.texts,
    rects: fake.rects,
    strokes: fake.strokes,
  };
}

/** Draws a primitive into a fake target of the given size. */
function drawPrimitive(p: CaptionPrimitive, width = 1200, height = 400) {
  const f = fakeCtx();
  const view = p.paneViews()[0];
  const target = {
    useMediaCoordinateSpace: (
      fn: (s: {
        context: CanvasRenderingContext2D;
        mediaSize: { width: number; height: number };
      }) => void,
    ) => fn({ context: f.ctx, mediaSize: { width, height } }),
  };
  (view.renderer().draw as (t: unknown) => void)(target);
  return f;
}

describe('canvas-text: plain captions unchanged (C27)', () => {
  it('drawCaptions writes each line at the left edge, stacked up from bottom, with no badge', () => {
    const f = fakeCtx();
    drawCaptions(f.ctx, ['a', 'bb'], 100, false);
    expect(f.texts.map((t) => [t.text, t.x, t.y])).toEqual([
      ['a', 8, 76],
      ['bb', 8, 92],
    ]);
    expect(f.texts.every((t) => t.fill === '#50535e')).toBe(true);
    expect(f.rects.map((r) => r.w)).toEqual([6 + 8, 12 + 8]);
    expect(f.strokes).toEqual([]);
  });

  it('drawCaptions draws nothing for no lines', () => {
    const f = fakeCtx();
    drawCaptions(f.ctx, [], 100, true);
    expect(f.texts).toEqual([]);
  });

  it('the formatters other pages import are unchanged', () => {
    const t = Date.parse('2026-10-16T08:00:12.345Z');
    expect(formatUtcShort(t)).toBe('16 Oct 08:00 UTC');
    expect(formatUtcMs(t)).toBe('08:00:12.345 UTC');
    expect(shortInstance('LASC-MULTI-ABCDEFG-849480')).toBe('LASC-MULTI…849480');
    expect(shortInstance('EA-1')).toBe('EA-1');
  });
});

describe('canvas-text: state badges', () => {
  it('a state row starts with its badge word in an outlined box, the text after it', () => {
    const f = fakeCtx();
    drawCaptionRows(
      f.ctx,
      [{ text: 'Trades: not entitled', badge: 'NOT ENTITLED', tone: 'stop' }],
      100,
      true,
    );
    const w = badgeWidth(f.ctx, 'NOT ENTITLED');
    expect(w).toBe(12 * 6 + 8);
    expect(f.texts.map((t) => t.text)).toEqual(['NOT ENTITLED', 'Trades: not entitled']);
    expect(f.texts[1].x).toBe(8 + w + BADGE_GAP);
    expect(f.strokes).toHaveLength(1);
    expect(f.strokes[0].colour).toBe(badgeColour('stop', true));
    // the plate covers the badge and the text
    expect(f.rects[0].w).toBe(w + BADGE_GAP + 'Trades: not entitled'.length * 6 + 8);
  });

  it('colour is never the only signal: every tone has a word, and quiet text keeps the plain colour', () => {
    const f = fakeCtx();
    drawCaptionRows(
      f.ctx,
      [{ text: 'Depth: loading…', badge: 'LOADING', tone: 'quiet' }],
      100,
      false,
    );
    expect(f.texts[0].text).toBe('LOADING');
    expect(f.texts[1].fill).toBe('#50535e');
    expect(badgeWidth(f.ctx, null)).toBe(0);
    expect(
      new Set([badgeColour('stop', false), badgeColour('warn', false), badgeColour(null, false)])
        .size,
    ).toBe(3);
  });
});

describe('CaptionPrimitive (C27)', () => {
  it('price pane: badges each state line, keeps the words', () => {
    const p = new CaptionPrimitive('price', () => false);
    p.setLines([
      'Broker DOM depth — EA1, sampled every 5 min',
      'Trades unavailable — not entitled. Your organisation is not entitled to the cme-trades feed.',
      'Depth history starts 16 Oct 08:00 UTC (order books are kept 7 days)',
    ]);
    expect(p.captionRows().map((r) => r.badge)).toEqual([null, 'NOT ENTITLED', 'PARTIAL']);
    const f = drawPrimitive(p);
    expect(f.texts.map((t) => t.text)).toEqual([
      'Broker DOM depth — EA1, sampled every 5 min',
      'NOT ENTITLED',
      'Trades unavailable — not entitled. Your organisation is not entitled to the cme-trades feed.',
      'PARTIAL',
      'Depth history starts 16 Oct 08:00 UTC (order books are kept 7 days)',
    ]);
  });

  it('order-flow pane: the title has no badge, a note that is a state does', () => {
    const p = new CaptionPrimitive('pane', () => true);
    p.setLines([
      'Tick delta (CVD) — estimated (tick rule)',
      'unavailable — HTTP 502',
      'from the first bar of the window',
    ]);
    const f = drawPrimitive(p);
    expect(f.texts.map((t) => t.text)).toEqual([
      'Tick delta (CVD) — estimated (tick rule)',
      'UNAVAILABLE',
      'unavailable — HTTP 502',
      'from the first bar of the window',
    ]);
    expect(f.texts[0].x).toBe(8);
    expect(f.texts[3].fill).toBe('#787b86');
  });

  it('order-flow pane: notes wrap to the next line when they do not fit', () => {
    const p = new CaptionPrimitive('pane', () => false);
    p.setLines(['T', 'x'.repeat(40), 'y'.repeat(40)]);
    const f = drawPrimitive(p, 400);
    const [, first, second] = f.texts;
    expect(first.y).toBe(6);
    expect(second.y).toBe(21);
    expect(second.x).toBe(8);
  });

  it('nothing is drawn without lines; the same lines do not ask for a redraw', () => {
    const p = new CaptionPrimitive('price', () => false);
    let asked = 0;
    p.attached({ requestUpdate: () => asked++ });
    expect(drawPrimitive(p).texts).toEqual([]);
    p.setLines(['a']);
    p.setLines(['a']);
    expect(asked).toBe(1);
    p.setLines([]);
    expect(asked).toBe(2);
    expect(drawPrimitive(p).texts).toEqual([]);
  });
});

describe('canvas-text: captions wrap to the pane instead of being cut off', () => {
  const measure = (t: string) => t.length * 6;
  const LONG =
    'CME basis not estimated yet for this window: futures prices sit at their premium to spot';

  it('wrapCaptionText keeps every word, in order, each line within the width', () => {
    const lines = wrapCaptionText(measure, LONG, 120);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe(LONG);
    for (const l of lines) expect(measure(l)).toBeLessThanOrEqual(120);
  });

  it('wrapCaptionText: a line that fits, no width, or a bad width is one line', () => {
    expect(wrapCaptionText(measure, 'short line', 300)).toEqual(['short line']);
    expect(wrapCaptionText(measure, LONG)).toEqual([LONG]);
    expect(wrapCaptionText(measure, LONG, 0)).toEqual([LONG]);
    expect(wrapCaptionText(measure, LONG, Number.NaN)).toEqual([LONG]);
  });

  it('wrapCaptionText: a word wider than the width gets its own line, never cut or ellipsised', () => {
    const word = 'LASC-MULTI-ABCDEFGHIJKLMNOP-849480';
    const lines = wrapCaptionText(measure, `from ${word} only`, 60);
    expect(lines).toEqual(['from', word, 'only']);
    expect(lines.join(' ')).not.toContain('…');
  });

  it('a long badged row at 320 px wraps into n lines: no word lost, badge on the first line only', () => {
    const f = fakeCtx();
    const row = { text: LONG, badge: 'NOT BASIS-ADJUSTED', tone: 'warn' as const };
    const lead = badgeWidth(f.ctx, row.badge) + BADGE_GAP;
    const max = 320 - 8 - CAPTION_RIGHT_MARGIN - lead;
    const placed = layoutCaptionRows(f.ctx, [row], 8, 320);
    const n = placed.length;
    expect(n).toBe(wrapCaptionText(measure, LONG, max).length);
    expect(n).toBeGreaterThan(1);
    expect(placed.map((p) => p.text).join(' ')).toBe(LONG);
    expect(placed.filter((p) => p.first)).toHaveLength(1);
    for (const p of placed) {
      expect(p.x).toBe(8 + lead);
      expect(8 + lead + measure(p.text)).toBeLessThanOrEqual(320 - CAPTION_RIGHT_MARGIN);
    }

    drawCaptionRows(f.ctx, [row], 100, false, 8, 320);
    // the badge once, then the n text lines, stacked upwards from the bottom like rows
    expect(f.texts.map((t) => t.text)).toEqual([row.badge, ...placed.map((p) => p.text)]);
    expect(f.strokes).toHaveLength(1);
    const lines = f.texts.slice(1);
    lines.forEach((t, i) => {
      expect(t.x).toBe(8 + lead);
      expect(t.y).toBe(100 - (n - 1 - i) * 16 - 8);
      expect(t.fill).toBe(badgeColour('warn', false));
    });
    // the badge sits on the first (top) line
    expect(f.strokes[0].y).toBe(lines[0].y - 6.5 + 0.5);
  });

  it('wrapped lines of several rows stack in row order', () => {
    const f = fakeCtx();
    drawCaptionRows(
      f.ctx,
      [
        { text: 'first row fits', badge: null, tone: null },
        { text: LONG, badge: null, tone: null },
      ],
      200,
      true,
      8,
      320,
    );
    const ys = f.texts.map((t) => t.y);
    expect(f.texts[0].text).toBe('first row fits');
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(ys.at(-1)).toBe(192);
    expect(
      f.texts
        .slice(1)
        .map((t) => t.text)
        .join(' '),
    ).toBe(LONG);
  });

  it('a row that fits is drawn exactly as without a width', () => {
    const rows = [
      { text: 'Broker DOM depth — EA1, sampled every 5 min', badge: null, tone: null },
      { text: 'Depth: loading…', badge: 'LOADING', tone: 'quiet' as const },
    ];
    const a = fakeCtx();
    const b = fakeCtx();
    drawCaptionRows(a.ctx, rows, 100, false);
    drawCaptionRows(b.ctx, rows, 100, false, 8, 1440);
    expect(b.texts).toEqual(a.texts);
    expect(b.rects).toEqual(a.rects);
    expect(b.strokes).toEqual(a.strokes);
  });

  it('drawCaptions keeps its signature and wraps with the optional width', () => {
    const plain = fakeCtx();
    drawCaptions(plain.ctx, [LONG], 100, false);
    expect(plain.texts.map((t) => t.text)).toEqual([LONG]);
    const narrow = fakeCtx();
    drawCaptions(narrow.ctx, [LONG], 100, false, 8, 320);
    expect(narrow.texts.length).toBeGreaterThan(1);
    expect(narrow.texts.map((t) => t.text).join(' ')).toBe(LONG);
  });

  it('the price-pane caption passes its pane width: a 320 px pane wraps, no word lost', () => {
    const p = new CaptionPrimitive('price', () => false);
    p.setLines([LONG]);
    const f = drawPrimitive(p, 320);
    expect(f.texts[0].text).toBe('NOT BASIS-ADJUSTED');
    expect(f.texts.length).toBeGreaterThan(2);
    expect(
      f.texts
        .slice(1)
        .map((t) => t.text)
        .join(' '),
    ).toBe(LONG);
  });
});
