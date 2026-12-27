import type { Bar } from '../../datafeed/candle-feed.service';
import type { ChartDisplayData } from '../../display/chart-display-layer';
import type { InspectorRecord } from '../../display/inspector/inspector-model';
import { includesMark } from '../../display/strategy-filter/strategy-filter';
import { admits, isLive, type InformationCut } from '../../replay/cut/information-cut';
import type { DataWindowSection } from '../value-providers';
import { toCsv } from '../snapshot';

export type ExportTarget = 'png' | 'copy' | 'csv';

export interface ExportContext {
  symbol: string;
  interval: string;
  style: string;
  source: string;
  zone: string;
  cut: InformationCut;
}

export interface FillAccess {
  display: ChartDisplayData;
  accounts: readonly number[];
  closed: boolean;
  paper: boolean;
  tradesVisible: boolean;
}

export interface ExportChoices {
  fills: boolean;
  accounts: boolean;
  sizes: boolean;
  money: boolean;
  notes: boolean;
  scripts: boolean;
}

export const PRIVATE_DEFAULTS: Readonly<ExportChoices> = Object.freeze({
  fills: false,
  accounts: false,
  sizes: false,
  money: false,
  notes: false,
  scripts: false,
});

// Free text can repeat any of the other fields.
export function choicesFor(options: ExportChoices): ExportChoices {
  const accounts = options.fills && options.accounts;
  const sizes = options.fills && options.sizes;
  const money = options.fills && options.money;
  return { ...options, accounts, sizes, money, notes: accounts && sizes && money && options.notes };
}

export interface ExportFill {
  time: number;
  price: number;
  source: string;
  leg: 'entry' | 'exit';
  side: 'buy' | 'sell';
  account?: number;
  lots?: number;
  pnl?: number;
  currency?: string;
  note?: string;
}

const instant = (time: number) =>
  Number.isFinite(time) && Number.isFinite(new Date(time).getTime());

/** Only legs actually painted on this chart can enter a review. Never parse a
 * label, join an entry to its outcome or forward an inspector/record id. */
export function exportFills(
  ctx: ExportContext,
  access: FillAccess,
  painted: readonly InspectorRecord[],
): ExportFill[] {
  const { display, accounts, closed, paper, tradesVisible } = access;
  if (!tradesVisible) return [];
  const fills: ExportFill[] = [];
  const seen = new Set<string>();
  for (const record of painted) {
    const { mark, accountId } = record;
    const { id, symbol, timeMs, price, side, kind, source } = mark;
    const filter = display.preferences.strategyFilter;
    if (
      display.records.get(id) !== record ||
      seen.has(id) ||
      symbol !== ctx.symbol ||
      !instant(timeMs) ||
      !admits(ctx.cut, timeMs) ||
      price == null ||
      !Number.isFinite(price) ||
      (side !== 'buy' && side !== 'sell') ||
      (kind !== 'entry' && kind !== 'exit') ||
      display.preferences.density?.[source] === 'off' ||
      (filter && !includesMark(filter, mark, display.unavailable))
    )
      continue;
    if (!isLive(ctx.cut)) {
      if (source !== 'replay' || mark.sourceClass !== 'replay') continue;
    } else if (source === 'closed') {
      if (!closed || accountId == null || !accounts.includes(accountId)) continue;
    } else if (source === 'paper') {
      if (
        !paper ||
        !display.strategiesReadable ||
        mark.strategyId == null ||
        display.unavailable.has(mark.strategyId)
      )
        continue;
    } else continue;
    seen.add(id);
    // P&L and exit notes can exist on BOTH inspector records. Release them
    // only on a matching, observable exit.
    const exit = kind === 'exit' && record.exit?.timeMs === timeMs;
    fills.push({
      time: timeMs,
      price,
      leg: kind,
      side,
      source: source === 'closed' && mark.sourceClass === 'paper' ? 'closed paper' : source,
      account: source === 'closed' ? accountId : undefined,
      lots:
        mark.quantityUnit === 'lots' && Number.isFinite(mark.quantity) ? mark.quantity : undefined,
      pnl: exit && Number.isFinite(record.pnl) ? record.pnl : undefined,
      currency: exit && /^[A-Z]{3}$/.test(record.currency ?? '') ? record.currency : undefined,
      note: exit ? record.reason : undefined,
    });
  }
  return fills.sort((a, b) => a.time - b.time);
}

export interface ExportBar extends Pick<
  Bar,
  'time' | 'open' | 'high' | 'low' | 'close' | 'volume'
> {
  values: readonly (number | null)[];
}

export interface PriceFrame {
  bars: readonly ExportBar[];
  columns: readonly { name: string; script: boolean }[];
}

/** The host supplies its already replay-limited, plotted UTC bars. Use only
 * known providers. No fallback to a display-clock time, formatted text, script
 * label or a value computed for a different logical index. */
export function priceFrame(
  cut: InformationCut,
  bars: readonly Bar[],
  values?: (index: number) => readonly DataWindowSection[],
): PriceFrame {
  const columns: PriceFrame['columns'][number][] = [];
  const keys = new Map<string, number>();
  const rows: ExportBar[] = [];
  for (const [index, bar] of bars.entries()) {
    const { time, open, high, low, close, volume } = bar;
    if (!instant(time) || !admits(cut, time)) continue;
    const row: (number | null)[] = [];
    for (const section of values?.(index) ?? []) {
      const script = section.id.startsWith('script:');
      if (!script && !section.id.startsWith('study:')) continue;
      section.rows.forEach(({ raw, label }, slot) => {
        if (raw === undefined) return;
        const key = JSON.stringify([section.id, slot]);
        let col = keys.get(key);
        if (col === undefined) {
          col = columns.length;
          keys.set(key, col);
          columns.push({
            script,
            name: script ? 'Pine plot ' + (col + 1) : section.title + ' · ' + label,
          });
        }
        row[col] = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
      });
    }
    rows.push({ time, open, high, low, close, volume, values: row });
  }
  return { bars: rows, columns };
}

export interface ExportReport extends PriceFrame {
  context: ExportContext;
  fills: readonly ExportFill[];
}

export function reportContext(ctx: ExportContext) {
  return {
    symbol: ctx.symbol,
    interval: ctx.interval,
    style: ctx.style,
    source: ctx.source || 'Source unknown',
    'chart time zone': ctx.zone,
    replay: isLive(ctx.cut) ? 'Off' : 'On · ' + ctx.cut.basis,
    'cutoff (UTC, exclusive)': isLive(ctx.cut)
      ? 'Live · no cutoff'
      : new Date(ctx.cut.until).toISOString(),
  };
}

/** Redact before either renderer receives the rows, including auxiliary fields. */
export function redact(report: ExportReport, choices: ExportChoices): ExportReport {
  const opt = choicesFor(choices);
  const columns = report.columns.flatMap((col, i) => (opt.scripts || !col.script ? [i] : []));
  return {
    context: report.context,
    columns: columns.map((i) => report.columns[i]),
    bars: report.bars.map((b) => ({ ...b, values: columns.map((i) => b.values[i] ?? null) })),
    fills: !opt.fills
      ? []
      : report.fills.map(
          ({ time, price, source, leg, side, account, lots, pnl, currency, note }) => ({
            time,
            price,
            source,
            leg,
            side,
            ...(opt.accounts ? { account } : {}),
            ...(opt.sizes ? { lots } : {}),
            ...(opt.money ? { pnl, currency } : {}),
            ...(opt.notes ? { note } : {}),
          }),
        ),
  };
}

type Cell = string | number | null | undefined;
// RFC 4180 quoting alone does not prevent spreadsheet formula interpretation.
// Preserve numeric values (including negative plots and realised losses).
function spreadsheet(value: Cell): Cell {
  return typeof value === 'string' && /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(value)
    ? "'" + value
    : value;
}

export function reportCsv(report: ExportReport): string {
  const { bars, fills, context, columns } = report;
  const meta = reportContext(context);
  const tail = Object.values(meta);
  const fillColumns = (
    ['source', 'leg', 'side', 'price', 'account', 'lots', 'pnl', 'currency', 'note'] as const
  ).filter((key) => fills.some((f) => f[key] != null));
  const rows: Cell[][] = [
    [
      'time (UTC)',
      'open',
      'high',
      'low',
      'close',
      'volume',
      ...columns.map((c) => c.name),
      'row',
      ...Object.keys(meta),
      ...fillColumns.map((k) => 'fill ' + k),
    ],
  ];
  for (const bar of bars)
    rows.push([
      new Date(bar.time).toISOString(),
      bar.open,
      bar.high,
      bar.low,
      bar.close,
      bar.volume,
      ...bar.values,
      'bar',
      ...tail,
      ...fillColumns.map(() => null),
    ]);
  for (const fill of fills)
    rows.push([
      new Date(fill.time).toISOString(),
      ...new Array(5 + columns.length).fill(null),
      'fill',
      ...tail,
      ...fillColumns.map((k) => fill[k]),
    ]);
  return toCsv(rows.map((row) => row.map(spreadsheet)));
}
