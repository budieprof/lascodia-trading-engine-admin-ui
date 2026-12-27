import { linkedSignal } from '@angular/core';
import { structuralEqual } from '@core/signals/structural-equal';
import type { ChartTrade } from '../../scripts/chart-script.model';
import type { InspectorRecord } from '../inspector/inspector-model';
import type { TradeInspectorSubject } from './trade-inspector.types';

interface InspectorScope<Run> {
  context: string;
  permissions: readonly string[];
  records: ReadonlyMap<string, InspectorRecord>;
  run: Run | null;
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
      return structuralEqual(source.records.get(id), next.records.get(id)) ? value : null;
    },
  });
  return { detail, subject };
}
