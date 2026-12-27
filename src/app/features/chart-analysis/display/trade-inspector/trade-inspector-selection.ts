import { linkedSignal } from '@angular/core';
import { structuralEqual } from '@core/signals/structural-equal';
import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { ParityTimelineFill } from '@features/scripting/api/scripting-api.types';
import type { ChartPosition } from '../../overlays/trade-layer';
import type { ChartTrade } from '../../scripts/chart-script.model';
import type { InspectorRecord } from '../inspector/inspector-model';
import type { TradeInspectorSubject } from './trade-inspector.types';

interface InspectorScope<Run> {
  context: string;
  permissions: readonly string[];
  records: ReadonlyMap<string, InspectorRecord>;
  paper?: readonly PaperChartTradeDto[];
  closed?: readonly ChartPosition[];
  timeline?: readonly ParityTimelineFill[];
  run: Run | null;
}

/** A changed stop or opening order can invalidate the investigation without
 * changing a single plotted value. Compare only the selected source row. */
function selectedRow<Run>(scope: InspectorScope<Run>, subject: TradeInspectorSubject) {
  if (subject.timelineFillId)
    return scope.timeline?.filter((fill) => fill.id === subject.timelineFillId);
  if (subject.paperExecutionId != null)
    return scope.paper?.find((row) => row.id === subject.paperExecutionId);
  if (subject.positionId != null && scope.closed) {
    const paper = scope.records.get(subject.markId ?? '')?.mark.sourceClass === 'paper';
    for (let i = scope.closed.length - 1; i >= 0; i--) {
      const row = scope.closed[i];
      if (
        row.id === subject.positionId &&
        row.tradingAccountId === subject.accountId &&
        !!row.isPaper === paper
      )
        return row;
    }
  }
  return undefined;
}

function sameAccess<Run>(a: InspectorScope<Run>, b: InspectorScope<Run>): boolean {
  if (a.context !== b.context) return false;
  if (a.permissions === b.permissions) return true;
  const current = new Set(b.permissions);
  return current.size === a.permissions.length && a.permissions.every((key) => current.has(key));
}

/** Retire the selection itself when access lapses. Hiding a detail behind a
 * computed condition would reopen it on return. An identical poll preserves
 * the subject by reference so the dock does not start a second set of reads. */
export function tradeInspectorSelection<Run>(read: () => InspectorScope<Run> | null) {
  type Scope = InspectorScope<Run> | null;
  const detail = linkedSignal<Scope, { run: Run; trade: ChartTrade } | null>({
    source: read,
    computation(next, prev) {
      if (!next || !prev?.source || !prev.value || !sameAccess(prev.source, next)) return null;
      return prev.value.run === next.run ? prev.value : null;
    },
  });
  const subject = linkedSignal<Scope, TradeInspectorSubject | null>({
    source: read,
    computation(next, prev) {
      if (!next || !prev?.source || !prev.value || !sameAccess(prev.source, next)) return null;
      const { source, value } = prev;
      if (value.tester) return next.run && next.run === source.run ? value : null;
      const id = value.markId;
      if (!id || !next.records.has(id)) return null;
      if (!structuralEqual(source.records.get(id), next.records.get(id))) return null;
      return structuralEqual(selectedRow(source, value), selectedRow(next, value)) ? value : null;
    },
  });
  return { detail, subject };
}
