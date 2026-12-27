import { describe, expect, it, vi } from 'vitest';
import { cutAt, LIVE_CUT } from '../../replay/cut/information-cut';
import type { InspectorRecord } from '../../display/inspector/inspector-model';
import type { ChartDisplayData } from '../../display/chart-display-layer';
import {
  exportFills,
  priceFrame,
  PRIVATE_DEFAULTS,
  redact,
  reportCsv,
  type ExportContext,
  type ExportReport,
} from './export-data';

const ctx: ExportContext = {
  symbol: 'EURUSD',
  interval: '1h',
  style: 'Candles',
  zone: 'America/New_York',
  source: 'Venue, "A"',
  cut: LIVE_CUT,
};
const time = 1700000000123;
const bar = { time, open: 1.010000001, high: 1.2, low: 1, close: 1.189999999, volume: 86 };
const all = { accounts: true, fills: true, money: true, notes: true, sizes: true, scripts: true };

function record(
  id: string,
  source: 'closed' | 'paper' | 'replay' = 'closed',
  kind: 'entry' | 'exit' = 'exit',
): InspectorRecord {
  return {
    mark: {
      id,
      recordId: 'secret',
      symbol: ctx.symbol,
      source,
      sourceClass: source === 'closed' ? 'broker' : source,
      kind,
      strategyId: 99,
      timeMs: time,
      price: 1.123456789,
      side: 'sell',
      quantity: 0.737,
      quantityUnit: 'lots',
      open: false,
      label: 'account 7123 note',
      compact: 'secret',
      color: 'green',
      barSide: 'above',
    },
    accountId: 7123,
    exit: { timeMs: time, price: 1.123456789 },
    pnl: -456.78,
    currency: 'GBP',
    reason: 'private text',
  };
}

function access(...records: InspectorRecord[]) {
  return {
    tradesVisible: true,
    accounts: [7123],
    closed: true,
    paper: true,
    display: {
      context: '',
      preferences: {},
      records: new Map(records.map((r) => [r.mark.id, r])),
      unavailable: new Set<number>(),
      strategiesReadable: true,
      fit: 'all',
      units: { distanceUnit: 1, precision: 4, distanceLabel: 'pips' },
    } as ChartDisplayData,
  };
}

function report(): ExportReport {
  const records = [record('a')];
  return {
    context: ctx,
    fills: exportFills(ctx, access(...records), records),
    ...priceFrame(ctx.cut, [bar], () => [
      { id: 'study:x', title: 'EMA', rows: [{ label: 'value', value: '1.19', raw: 1.1899999991 }] },
      {
        id: 'script:secret',
        title: 'my account 7123',
        rows: [{ label: 'private text', value: 'rounded', raw: -7.77777777 }],
      },
    ]),
  };
}

describe('C39/C40 · authorised plotted data only', () => {
  it('restricts even an unredacted file to painted, current, in-scope and readable legs', () => {
    const a = record('a'),
      b = record('b', 'paper'),
      c = record('c'),
      other = record('other');
    const scope = access(a, b, c, other);
    const rows = [a, a, b, { ...c }, { ...other, accountId: 111 }, record('stale')];
    expect(exportFills(ctx, scope, rows).map((x) => x.source)).toEqual(['closed', 'paper']);
    expect(exportFills(ctx, { ...scope, accounts: [8] }, rows).map((x) => x.source)).toEqual([
      'paper',
    ]);
    expect(exportFills(ctx, { ...scope, closed: false, paper: false }, rows)).toEqual([]);
    expect(exportFills(ctx, { ...scope, tradesVisible: false }, rows)).toEqual([]);
    expect(exportFills({ ...ctx, symbol: 'GBPUSD' }, scope, rows)).toEqual([]);
    expect(
      exportFills(ctx, { ...scope, display: { ...scope.display, strategiesReadable: false } }, [b]),
    ).toEqual([]);
    expect(
      exportFills(ctx, { ...scope, display: { ...scope.display, unavailable: new Set([99]) } }, [
        b,
      ]),
    ).toEqual([]);
  });

  it('honours density, strategy isolation and live versus replay selection', () => {
    const rows = [record('a'), record('b', 'paper'), record('c', 'replay')];
    const scope = access(...rows);
    const display = {
      ...scope.display,
      preferences: { density: { closed: 'off' as const }, strategyFilter: { ids: [77] } },
    };
    expect(exportFills(ctx, { ...scope, display }, rows)).toEqual([]);
    expect(
      exportFills({ ...ctx, cut: cutAt(time + 1, 'tick') }, scope, rows).map((x) => x.source),
    ).toEqual(['replay']);
  });

  it.each(['bar', 'tick', 'intrabar'] as const)(
    'exports identical %s observations with arbitrary later values',
    (basis) => {
      const cut = cutAt(time + 1, basis);
      const context = { ...ctx, cut };
      function atHead(secret: number) {
        const earlier = record('a', 'replay', 'entry');
        const later = record('b', 'replay');
        const records = [
          { ...earlier, reason: String(secret), pnl: secret },
          { ...later, mark: { ...later.mark, timeMs: cut.until, price: secret } },
        ];
        const values = vi.fn(() => []);
        const frame = priceFrame(
          cut,
          [bar, { ...bar, time: cut.until, close: secret }, { ...bar, time: NaN }],
          values,
        );
        expect(values).toHaveBeenCalledExactlyOnceWith(0);
        const fills = exportFills(context, access(...records), records);
        expect(fills).toHaveLength(1);
        return reportCsv(redact({ context, ...frame, fills }, all));
      }
      const csv = atHead(4242);
      expect(csv).toBe(atHead(9191));
      expect(csv).not.toContain('4242');
      expect(csv).toContain('On · ' + basis);
      expect(csv).toContain(new Date(cut.until).toISOString());
    },
  );

  it('retains exact UTC, OHLCV, study and Pine numbers and names the source, clock and replay state', () => {
    const reportData = report();
    const csv = reportCsv(redact(reportData, all));
    expect(csv).toContain('time (UTC),open,high,low,close,volume,EMA · value,Pine plot 2,');
    expect(csv).toContain(
      new Date(time).toISOString() +
        ',1.010000001,1.2,1,1.189999999,86,1.1899999991,-7.77777777,bar,',
    );
    expect(csv).toContain('EURUSD,1h,Candles,"Venue, ""A""",America/New_York,Off,Live · no cutoff');
    expect(csv).toContain('closed,exit,sell,1.123456789,7123,0.737,-456.78,GBP,private text');
    expect(csv).not.toMatch(/secret|rounded|my account/);
    expect(reportData.bars[0].values[1]).toBe(-7.77777777);
  });

  it('omits private fields before either renderer sees the preview and retains no plot text', () => {
    const data = report();
    const hidden = redact(data, PRIVATE_DEFAULTS);
    expect(hidden.fills).toEqual([]);
    expect(JSON.stringify(hidden)).not.toMatch(
      /7123|secret|0\.737|456\.78|GBP|private|7\.77777777/,
    );
    expect(reportCsv(hidden)).not.toMatch(/Pine plot|fill |7123|0\.737|456\.78|GBP|private/);
    expect(redact(data, { ...PRIVATE_DEFAULTS, fills: true }).fills).toEqual([
      { time, price: 1.123456789, source: 'closed', side: 'sell', leg: 'exit' },
    ]);
  });

  it.each([
    ['accounts', '7123'],
    ['sizes', '0.737'],
    ['money', 'GBP'],
    ['notes', 'private text'],
  ] as const)('omits %s and any free text which could repeat it', (key, secret) => {
    const csv = reportCsv(redact(report(), { ...all, [key]: false }));
    expect(csv).not.toContain(secret);
    expect(csv).not.toContain('private text');
    if (key === 'money') expect(csv).not.toContain('-456.78');
    expect(csv).toContain('1.123456789');
  });

  it('does not admit free-text providers or substitute formatted numbers for absent raw values', () => {
    const frame = priceFrame(LIVE_CUT, [bar, { ...bar, time: time + 1 }], (i) => [
      { id: 'account', title: 'secret', rows: [{ label: 'account', value: 'private', raw: 7123 }] },
      {
        id: 'study:x',
        title: 'Average',
        rows: [{ label: 'value', value: 'private', raw: i ? 1.5 : undefined }],
      },
    ]);
    const csv = reportCsv(redact({ ...frame, context: ctx, fills: [] }, all));
    expect(csv).not.toMatch(/secret|account|private|7123/);
    expect(csv).toContain('86,,bar');
    expect(csv).toContain('86,1.5,bar');
  });

  it.each(['=2+2', '\t@A1', '\u200b+123', '－22', ' -123', '="hello, world"'])(
    'neutralises a spreadsheet formula in the source and exit note %j without changing negative numbers',
    (text) => {
      const data = report();
      const csv = reportCsv(
        redact(
          { ...data, context: { ...ctx, source: text }, fills: [{ ...data.fills[0], note: text }] },
          all,
        ),
      );
      expect(csv.split("'" + text.replace(/"/g, '""'))).toHaveLength(4);
      expect(csv).toContain(',-456.78,');
    },
  );
});
