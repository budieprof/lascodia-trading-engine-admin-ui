import type { ColDef, ValueGetterParams } from 'ag-grid-community';

import { NOT_SENT, num, utcStamp } from './rk-format';

/**
 * The dense table preset (docs/design/research-ui-kit.md §6.4) for `app-data-table` and any ag-grid: 30 px rows, a
 * 32 px header, numbers right-aligned and tabular WITH their unit in the header, instants in UTC, an em dash for a value
 * the engine did not send (never 0). Use with `<app-data-table density="compact" [columnChooser]="true" maxHeight="…">`
 * — a bounded height gives the grid its own scroller, so the header stays in view (sticky) while rows scroll.
 * Static (non-grid) tables use the global `.rk-table` class (`src/styles/_research-kit.scss`) with the same metrics.
 */

export const RK_GRID = {
  rowHeight: 30,
  headerHeight: 32,
  comfortableRowHeight: 36,
} as const;

type Getter<T> = (row: T) => unknown;

interface ColBase<T> {
  readonly header: string;
  readonly field?: string;
  readonly get?: Getter<T>;
  readonly colId?: string;
  readonly width?: number;
  readonly minWidth?: number;
  readonly maxWidth?: number;
  readonly flex?: number;
  readonly sortable?: boolean;
  readonly tooltip?: string;
  /** Hidden until the column chooser shows it. */
  readonly hide?: boolean;
}

function base<T>(c: ColBase<T>): ColDef<T> {
  const def: ColDef<T> = {
    headerName: c.header,
    headerTooltip: c.tooltip,
    sortable: c.sortable ?? false,
    hide: c.hide,
  };
  if (c.field) (def as ColDef).field = c.field;
  if (c.colId) def.colId = c.colId;
  if (c.width) def.width = c.width;
  if (c.minWidth) def.minWidth = c.minWidth;
  if (c.maxWidth) def.maxWidth = c.maxWidth;
  if (c.flex) def.flex = c.flex;
  if (c.get) {
    const get = c.get;
    def.valueGetter = (p: ValueGetterParams<T>) => (p.data ? get(p.data) : null);
  }
  return def;
}

/** A number column: right-aligned, tabular, unit in the header ("Trades (n)", "Net (USD)"). */
export function rkNumberCol<T>(c: ColBase<T> & { unit?: string; digits?: number }): ColDef<T> {
  return {
    ...base({ ...c, header: c.unit ? `${c.header} (${c.unit})` : c.header }),
    type: 'rightAligned',
    // An explicit cellClass replaces the type's, so the right-aligned classes are restated here.
    cellClass: ['ag-right-aligned-cell', 'rk-num'],
    headerClass: ['ag-right-aligned-header', 'rk-num-head'],
    width: c.width ?? 96,
    valueFormatter: (p) =>
      typeof p.value === 'number'
        ? num(p.value, c.digits)
        : p.value == null
          ? NOT_SENT
          : String(p.value),
  };
}

/** An instant column in UTC ("22 Dec 2026, 14:05 UTC"); the header says UTC once, cells drop the suffix. */
export function rkDateCol<T>(c: ColBase<T> & { withTime?: boolean }): ColDef<T> {
  return {
    ...base({ ...c, header: `${c.header} (UTC)` }),
    cellClass: 'rk-num',
    width: c.width ?? 150,
    valueFormatter: (p) =>
      typeof p.value === 'string'
        ? utcStamp(p.value, c.withTime ?? true).replace(' UTC', '')
        : NOT_SENT,
  };
}

/** A text column; null reads an em dash. */
export function rkTextCol<T>(c: ColBase<T> & { mono?: boolean }): ColDef<T> {
  return {
    ...base(c),
    cellClass: c.mono ? 'rk-mono' : undefined,
    valueFormatter: (p) => (p.value == null || p.value === '' ? NOT_SENT : String(p.value)),
  };
}
