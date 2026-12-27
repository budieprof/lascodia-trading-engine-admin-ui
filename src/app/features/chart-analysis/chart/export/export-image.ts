import { reportContext, type ExportFill, type ExportReport } from './export-data';

export const IMAGE_FILL_LIMIT = 12;

function fillText(fill: ExportFill): string {
  return [
    new Date(fill.time).toISOString(),
    fill.source,
    fill.side + ' ' + fill.leg + ' at ' + fill.price,
    fill.account == null ? '' : 'Account ' + fill.account,
    fill.lots == null ? '' : fill.lots + ' lots',
    fill.pnl == null ? '' : 'P&L ' + fill.pnl + ' ' + (fill.currency ?? '(currency unknown)'),
    fill.note?.replace(/[\r\n]+/g, ' '),
  ]
    .filter(Boolean)
    .join('   ·   ');
}

/** A new price plot, never a crop of a shared canvas. Primitives, drawings,
 * custom legends and Pine tables can all contain arbitrary private text. */
export function priceImage(report: ExportReport): string {
  const { bars, context, fills } = report;
  if (!bars.length) throw new Error('No prices');
  const canvas = document.createElement('canvas');
  const legs = fills.slice(-IMAGE_FILL_LIMIT);
  canvas.width = 1360;
  canvas.height = 644 + (legs.length ? 36 + legs.length * 26 : 0);
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas unavailable');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const ink = '#172638';
  function text(label: string, x: number, y: number, font = '17px system-ui', max = 1280) {
    c!.font = font;
    c!.fillStyle = ink;
    c!.fillText(label, x, y, max);
  }
  const meta = reportContext(context);
  text([meta.symbol, meta.interval, meta.style].join('  ·  '), 40, 48, 'bold 26px system-ui');
  text('Source ' + meta.source + '   ·   Chart time zone ' + context.zone, 40, 81);
  text(
    'Replay ' + meta.replay + '   ·   Cutoff (UTC, exclusive) ' + meta['cutoff (UTC, exclusive)'],
    40,
    111,
  );
  const start = bars[0],
    end = bars[bars.length - 1];
  const min = bars.reduce((v, b) => Math.min(v, b.low, b.open, b.close), Infinity);
  const max = bars.reduce((v, b) => Math.max(v, b.high, b.open, b.close), -Infinity);
  if (!Number.isFinite(min) || !Number.isFinite(max)) throw new Error('Invalid price');
  const left = 40,
    top = 160,
    bottom = 504,
    width = 1060;
  const step = width / bars.length;
  const body = Math.max(1, Math.min(20, step * 0.65));
  const y = (price: number) =>
    max === min ? (top + bottom) / 2 : top + ((max - price) / (max - min)) * (bottom - top);
  for (const price of new Set([max, min, end.close])) {
    if (price !== min && price !== max && (y(price) - top < 24 || bottom - y(price) < 24)) continue;
    c.fillStyle = '#c8d3df';
    c.fillRect(left, y(price), width, 1);
    text(String(price), left + width + 12, y(price) + 6, '16px monospace', 206);
  }
  bars.forEach((b, i) => {
    const x = left + (i + 0.5) * step;
    const up = b.close >= b.open;
    const color = up ? '#006959' : '#aa3140';
    c.fillStyle = color;
    c.fillRect(x - 0.5, y(b.high), 1, Math.max(1, y(b.low) - y(b.high)));
    const h = Math.max(1, Math.abs(y(b.open) - y(b.close)));
    const t = Math.min(y(b.open), y(b.close));
    c.fillRect(x - body / 2, t, body, h);
    if (up && h > 3 && body > 3) {
      c.fillStyle = '#ffffff';
      c.fillRect(x - body / 2 + 1, t + 1, body - 2, h - 2);
    }
  });
  text(new Date(start.time).toISOString(), left, 545, '16px monospace');
  text(new Date(end.time).toISOString(), left + width - 240, 545, '16px monospace');
  text(
    'Last bar   ·   Open ' +
      end.open +
      '   ·   High ' +
      end.high +
      '   ·   Low ' +
      end.low +
      '   ·   Close ' +
      end.close,
    40,
    585,
  );
  text(
    bars.length +
      ' plotted bars in UTC   ·   Rising candles are hollow   ·   Live exposure and annotations excluded',
    40,
    616,
  );
  if (legs.length) {
    text(
      'Latest ' + legs.length + ' of ' + fills.length + ' visible fills in UTC',
      40,
      654,
      'bold 17px system-ui',
    );
    legs.forEach((fill, i) => text(fillText(fill), 40, 682 + i * 26, '16px monospace'));
  }
  const png = canvas.toDataURL('image/png');
  if (!png.startsWith('data:image/png;base64,') || png.endsWith(',')) throw new Error('No image');
  return png;
}
