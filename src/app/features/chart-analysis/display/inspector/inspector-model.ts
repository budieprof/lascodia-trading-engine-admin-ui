import type { DisplayHitRegion, DisplayHits } from '../../overlays/overlay-hits';
import { timezoneOffsetMinutes } from '../../workspace/layout-store.service';
import type { DisplayMark, Obstacle, Rect } from '../mark-model';
import type { ExternalEntry } from '../exposure/exposure-model';
import type { Pane } from '../placement/placement';

export interface RecordedFill {
  readonly timeMs: number | null;
  readonly price: number | null;
}

/** Lookup by leg id, never by price or rounded bar time. Only recorded values
 * belong here. No current exchange rate or inferred external stop is used. */
export interface InspectorRecord {
  readonly mark: DisplayMark;
  readonly entry?: RecordedFill;
  readonly exit?: RecordedFill;
  readonly pips?: number;
  readonly pnl?: number;
  readonly currency?: string;
  readonly accountId?: number;
  readonly timelineSource?: string;
  readonly reason?: string;
  readonly tester?: { readonly scriptKey: string; readonly tradeIndex: number };
}

export interface InspectorContext {
  readonly zone: string;
  readonly nowMs: number;
  readonly strategiesReadable: boolean;
  /** Exclusive end of the observable bar, matching DisplayFrame. */
  readonly cutMs?: number;
  /** The symbol's price digits; absent: prices as recorded. */
  readonly priceDecimals?: number;
}

function priceText(price: number | null | undefined, decimals?: number): string {
  if (price == null || !Number.isFinite(price)) return 'price unknown';
  return decimals !== undefined && Number.isInteger(decimals) && decimals >= 0 && decimals <= 10
    ? price.toFixed(decimals)
    : String(price);
}

export interface InspectorRow {
  readonly id: string;
  readonly recordId: string;
  readonly badge: string;
  readonly summary: string;
  readonly fields: readonly { name: string; value: string }[];
  readonly strategyId?: number;
  readonly tester?: InspectorRecord['tester'];
}

/** Trade sources the full trade inspector reads (C16); annotations and external positions stay P0-only. */
const INSPECTABLE_SOURCES: ReadonlySet<string> = new Set([
  'closed',
  'account',
  'paper',
  'timeline',
  'replay',
]);

/** P1-INSP: a record the full trade inspector can explain (not an annotation or an external position). */
export function isInspectable(record: InspectorRecord | undefined): boolean {
  return !!record && (!!record.tester || INSPECTABLE_SOURCES.has(record.mark.source));
}

export const INSPECTOR_PAGE_SIZE = 50;
export interface InspectorPage {
  readonly total: number;
  readonly start: number;
  readonly index: number;
  readonly lastPage: number;
  readonly rows: readonly InspectorRow[];
}
const BADGE = {
  account: 'Account',
  external: 'External',
  paper: 'Paper',
  closed: 'Closed',
  timeline: 'Timeline',
  replay: 'Replay',
  events: 'Event',
};

function when(ms: number | null, zone: string): string {
  if (ms === null || !Number.isFinite(new Date(ms).getTime())) return 'time unknown';
  // Whole seconds read without ".000"; recorded milliseconds are kept.
  const stamp = (time: number) =>
    new Date(time)
      .toISOString()
      .replace('T', ' ')
      .slice(0, -1)
      .replace(/\.000$/, '');
  const utc = stamp(ms) + ' UTC';
  if (zone === 'UTC') return utc;
  return utc + ' · ' + stamp(ms + timezoneOffsetMinutes(zone, ms) * 60_000) + ' ' + zone;
}

function fillText(fill: RecordedFill, zone: string, decimals?: number): string {
  return priceText(fill.price, decimals) + ' · ' + when(fill.timeMs, zone);
}

function visible(fill: RecordedFill | undefined, cutMs?: number): fill is RecordedFill {
  return !!fill && (cutMs === undefined || (fill.timeMs !== null && fill.timeMs < cutMs));
}

function inspectorRow(record: InspectorRecord, context: InspectorContext): InspectorRow {
  const { mark, pips, pnl, currency, reason } = record;
  const { zone, cutMs, strategiesReadable, priceDecimals } = context;
  const fields: { name: string; value: string }[] = [];
  const strategyId = strategiesReadable ? mark.strategyId : undefined;
  if (mark.strategyId != null || mark.strategyName) {
    fields.push({
      name: 'Strategy',
      value: strategiesReadable
        ? [
            strategyId == null ? 'ID unknown' : '#' + strategyId,
            mark.strategyName || 'name unknown',
          ].join(' · ')
        : 'Hidden · needs strategies.read',
    });
  }
  if (mark.annotation) {
    fields.push({ name: 'Time', value: when(mark.timeMs, zone) });
    if (mark.price != null)
      fields.push({ name: 'Price', value: priceText(mark.price, priceDecimals) });
    return {
      id: mark.id,
      recordId: String(mark.recordId),
      summary: mark.symbol + ' · ' + mark.label,
      badge: mark.annotation.type,
      fields,
    };
  }
  if (record.accountId != null) fields.push({ name: 'Account', value: String(record.accountId) });
  const quantity = Number.isFinite(mark.quantity)
    ? mark.quantity + ' ' + (mark.quantityUnit || 'unit unknown')
    : 'quantity unknown';
  const summary =
    mark.symbol + ' · ' + (mark.side || 'side unknown') + ' ' + quantity + ' · ' + mark.kind;
  const anchor = { price: mark.price, timeMs: mark.timeMs };
  const entry = record.entry ?? (mark.kind === 'entry' ? anchor : undefined);
  const exit = record.exit ?? (mark.kind === 'exit' ? anchor : undefined);
  if (mark.kind !== 'entry' && mark.kind !== 'exit')
    fields.push({ name: 'Level', value: fillText(anchor, zone, priceDecimals) });
  if (visible(entry, cutMs))
    fields.push({ name: 'Entry', value: fillText(entry, zone, priceDecimals) });
  const canSeeExit = visible(exit, cutMs);
  if (canSeeExit) fields.push({ name: 'Exit', value: fillText(exit, zone, priceDecimals) });
  if (canSeeExit || cutMs === undefined) {
    const outcome = [];
    if (Number.isFinite(pips)) outcome.push(Number(pips!.toFixed(8)) + ' pips');
    if (Number.isFinite(pnl) && currency) outcome.push(pnl + ' ' + currency);
    if (outcome.length) fields.push({ name: 'Outcome', value: outcome.join(' · ') });
    if (reason) fields.push({ name: 'Exit reason', value: reason });
  }
  return {
    id: mark.id,
    recordId: String(mark.recordId),
    summary,
    fields,
    badge: record.tester
      ? 'Tester · backtest'
      : mark.source === mark.sourceClass
        ? BADGE[mark.source]
        : [BADGE[mark.source], mark.sourceClass].filter(Boolean).join(' · '),
    strategyId,
    tester: canSeeExit || cutMs === undefined ? record.tester : undefined,
  };
}

export function inspectorPage(
  ids: readonly string[],
  records: ReadonlyMap<string, InspectorRecord>,
  context: InspectorContext,
  page = 0,
): InspectorPage {
  const ordered: InspectorRecord[] = [];
  for (const id of new Set(ids)) {
    const row = records.get(id);
    if (row && (context.cutMs === undefined || row.mark.timeMs < context.cutMs)) ordered.push(row);
  }
  ordered.sort(
    (a, b) =>
      a.mark.timeMs - b.mark.timeMs || (a.mark.id < b.mark.id ? -1 : a.mark.id > b.mark.id ? 1 : 0),
  );
  const total = ordered.length;
  const lastPage = Math.max(0, Math.ceil(total / INSPECTOR_PAGE_SIZE) - 1);
  const index = Math.min(lastPage, Math.max(0, Math.floor(page)));
  const start = index * INSPECTOR_PAGE_SIZE;
  const rows = ordered
    .slice(start, start + INSPECTOR_PAGE_SIZE)
    .map((r) => inspectorRow(r, context));
  return { total, start, index, lastPage, rows };
}

/** The snapshot has an observation time, not an execution time. */
export function externalInspectorRow(
  entry: ExternalEntry,
  context: InspectorContext,
): InspectorRow | null {
  const { position, accountId, asOfMs } = entry;
  if (context.cutMs !== undefined && !(asOfMs < context.cutMs)) return null;
  const age = Math.floor((context.nowMs - asOfMs) / 1000);
  const ageText = Number.isFinite(age) && age >= 0 ? age + ' s ago' : 'age unknown';
  return {
    id: 'external:' + accountId + ':' + position.ticket,
    recordId: String(position.ticket),
    badge: 'External · not engine-managed',
    summary:
      position.symbol + ' · ' + (position.side || 'side unknown') + ' ' + position.volume + ' lots',
    fields: [
      { name: 'Account', value: String(accountId) },
      { name: 'Ticket', value: String(position.ticket) },
      { name: 'Magic', value: String(position.magic) },
      { name: 'Entry', value: priceText(position.entryPrice, context.priceDecimals) },
      { name: 'Protection', value: 'Not reported' },
      {
        name: 'Snapshot',
        value: when(asOfMs, context.zone) + ' · ' + ageText + (entry.stale ? ' · stale' : ''),
      },
    ],
  };
}

export function navigationTargets(hits: DisplayHits) {
  const targets: { id: string; timeMs: number; region: DisplayHitRegion }[] = [];
  for (const hit of hits.marks) {
    const { id, timeMs } = hit.cluster.primary.mark;
    targets.push({ id, timeMs, region: hit });
  }
  for (const hit of hits.lines) {
    if (!hit.line.overlayId) continue;
    targets.push({
      id: hit.line.overlayId,
      timeMs: hit.line.timeMs ?? hit.line.external?.asOfMs ?? 0,
      region: { type: 'exposure', ...hit },
    });
  }
  for (const hit of hits.edges) {
    const { id, timeMs } = hit.indicator;
    targets.push({ id, timeMs, region: hit });
  }
  return targets.sort((a, b) => a.timeMs - b.timeMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Allow a single header with Close and space to read or activate a row.
// This is a preference only. Never expand into the candle or a price tag.
function fitsInspectorHeader(space: Pane): boolean {
  return space.width >= 160 && space.height >= 104;
}

/** Move pagination and status into the scroll area before they squeeze out the rows.
 * If even the heading could take all available height, let it scroll as well. */
export function inspectorScrollArea(box: Pane): 'rows' | 'body' | 'dialog' {
  if (!fitsInspectorHeader(box)) return 'dialog';
  return box.width < 220 || box.height < 180 ? 'body' : 'rows';
}

/** Reserve the full wick, not just the projected mark. The host can set
 * max-height / max-width from this box and scroll within it. */
export function inspectorBox(
  pane: Pane,
  candle: Rect,
  desired: Pane,
  required: readonly Rect[] = [],
): Obstacle | null {
  // Cut away the full wick, then the placed price and selection boxes. Each
  // remaining rectangle is a possible side of the popover, largest usable area
  // first. Bound intermediate candidates even for a very large account.
  let spaces: Rect[] = [{ x: 0, y: 0, width: pane.width, height: pane.height }];
  const area = (r: Rect) => Math.min(desired.width, r.width) * Math.min(desired.height, r.height);
  for (const item of [candle, ...required]) {
    const gap = item === candle ? 8 : 3;
    const l = Math.floor(item.x - gap),
      r = Math.ceil(item.x + item.width + gap);
    const t = Math.floor(item.y - gap),
      b = Math.ceil(item.y + item.height + gap);
    const next: Rect[] = [];
    for (const space of spaces) {
      const { x, y, width, height } = space;
      if (l >= x + width || r <= x || t >= y + height || b <= y) {
        next.push(space);
        continue;
      }
      if (r < x + width) next.push({ x: r, y, width: x + width - r, height });
      if (l > x) next.push({ x, y, width: l - x, height });
      if (b < y + height) next.push({ x, y: b, width, height: y + height - b });
      if (t > y) next.push({ x, y, width, height: t - y });
    }
    spaces = next
      .sort(
        (a, b) =>
          Number(fitsInspectorHeader(b)) - Number(fitsInspectorHeader(a)) || area(b) - area(a),
      )
      .slice(0, 32);
  }
  const best = spaces[0];
  if (!best || !area(best)) return null;
  const width = Math.min(best.width, desired.width);
  const height = Math.min(best.height, desired.height);
  return {
    kind: 'inspector',
    x: Math.max(best.x, Math.min(Math.round(candle.x - width / 2), best.x + best.width - width)),
    y: Math.max(best.y, Math.min(Math.round(candle.y), best.y + best.height - height)),
    width,
    height,
  };
}
