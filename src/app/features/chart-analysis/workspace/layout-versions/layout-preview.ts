import { firstValueFrom, timeout, type Observable } from 'rxjs';

import type { ResponseData } from '@core/api/api.types';
import type { ChartLayoutDto } from '@core/services/chart-layouts.service';
import { SIDE_PANE_LABEL } from '../modes/chart-mode';
import { DISPLAY_WORKSPACE_VERSION, isWorkspaceState } from '../workspace-state';

/**
 * C15 · a layout's preview, for the layout menu: what opening it would show, in words, before switching. Read with
 * `GET chart/layouts/{id}` (list rows carry no state). Nothing here changes a layout.
 */
export interface PreviewLine {
  label: string;
  value: string;
}

export type LayoutPreview =
  | {
      state: 'ready';
      id: number;
      name: string;
      saved: string;
      lines: PreviewLine[];
      /** E.g. saved by a newer console. */
      notes: string[];
    }
  | { state: 'unavailable'; id: number; name: string; reason: string };

function savedText(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || !Number.isFinite(d.getTime())) return 'Saved at an unknown time';
  return `Saved ${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The preview of a layout read with its state. `modeName`: the mode the operator last put it in (mode library). */
export function previewOf(dto: ChartLayoutDto, modeName: string | null): LayoutPreview {
  const s = dto.state;
  if (s === null || s === undefined)
    return {
      state: 'ready',
      id: dto.id,
      name: dto.name,
      saved: savedText(dto.updatedAt),
      lines: [{ label: 'Chart', value: 'The default chart (nothing saved in it yet)' }],
      notes: [],
    };
  if (!isWorkspaceState(s))
    return {
      state: 'unavailable',
      id: dto.id,
      name: dto.name,
      reason: 'Its saved settings could not be read by this console.',
    };
  const studies = s.indicators ?? [];
  const scripts = s.scripts ?? [];
  const charts = 1 + (s.charts?.length ?? 0);
  const lines: PreviewLine[] = [
    { label: 'Symbol', value: s.symbol ?? 'Not saved (opens on the default symbol)' },
    { label: 'Interval', value: s.resolution ?? 'Not saved (default interval)' },
    { label: 'Style', value: s.style ?? 'Candles (default)' },
    {
      label: 'Studies',
      value: studies.length
        ? `${plural(studies.length, 'study', 'studies')}: ${studies
            .slice(0, 3)
            .map((i) => i.defId)
            .join(', ')}${studies.length > 3 ? '…' : ''}`
        : 'None',
    },
    {
      label: 'Pine scripts',
      value: scripts.length
        ? `${plural(scripts.length, 'script')}: ${scripts
            .slice(0, 3)
            .map((x) => x.name)
            .join(', ')}${scripts.length > 3 ? '…' : ''}`
        : 'None',
    },
    {
      label: 'Charts',
      value:
        charts === 1
          ? 'One chart'
          : `${charts} charts (${s.charts!.map((c) => `${c.symbol} ${c.resolution}`).join(', ')})`,
    },
    { label: 'Side pane', value: SIDE_PANE_LABEL[s.panel?.sidePane ?? 'none'] ?? 'Unknown' },
    { label: 'Mode', value: modeName ?? 'No mode' },
  ];
  if (s.dock?.editorText)
    lines.push({
      label: 'Pine editor',
      value: `Unsaved buffer, ${plural(s.dock.editorText.split('\n').length, 'line')}`,
    });
  const notes: string[] = [];
  if (s.v > DISPLAY_WORKSPACE_VERSION)
    notes.push(
      `Saved by a newer console (layout version ${s.v}): some settings are not shown here, and are kept.`,
    );
  return {
    state: 'ready',
    id: dto.id,
    name: dto.name,
    saved: savedText(dto.updatedAt),
    lines,
    notes,
  };
}

/**
 * Loads previews on demand (hover or focus of a layout row) and keeps them per layout version, so a menu opened twice
 * reads each layout once. Only `GET chart/layouts/{id}`.
 */
export class LayoutPreviewLoader {
  private readonly cache = new Map<number, { version: number; dto: ChartLayoutDto }>();

  private readonly pending = new Map<
    number,
    { version: number; read: Promise<ResponseData<ChartLayoutDto> | null> }
  >();

  constructor(private readonly get: (id: number) => Observable<ResponseData<ChartLayoutDto>>) {}

  async load(row: ChartLayoutDto, modeName: string | null): Promise<LayoutPreview> {
    const hit = this.cache.get(row.id);
    if (hit && hit.version === row.version) return previewOf(hit.dto, modeName);
    let task = this.pending.get(row.id);
    if (!task || task.version !== row.version) {
      task = {
        version: row.version,
        read: firstValueFrom(this.get(row.id).pipe(timeout(5000))).catch(() => null),
      };
      this.pending.set(row.id, task);
    }
    const res = await task.read;
    // A delayed answer must not refill a deleted entry or overwrite a newer version.
    if (this.pending.get(row.id) === task) {
      this.pending.delete(row.id);
      if (res?.status && res.data && res.data.id === row.id)
        this.cache.set(row.id, { version: res.data.version, dto: res.data });
    }
    if (!res)
      return {
        state: 'unavailable',
        id: row.id,
        name: row.name,
        reason: 'The engine could not be reached.',
      };
    if (!res.status || !res.data || res.data.id !== row.id)
      return {
        state: 'unavailable',
        id: row.id,
        name: row.name,
        reason:
          res.responseCode === '-14'
            ? 'This layout no longer exists (deleted elsewhere).'
            : res.message || 'The layout could not be read.',
      };
    return previewOf(res.data, modeName);
  }

  /** A layout was deleted or changed here: read it again next time. */
  forget(id: number): void {
    this.cache.delete(id);
    this.pending.delete(id);
  }
}
