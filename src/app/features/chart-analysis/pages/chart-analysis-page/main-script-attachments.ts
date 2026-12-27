import { computed, signal } from '@angular/core';
import { nextScriptAttachment } from '../../scripts/script-attachment';
import type { ChartScriptItem } from '../../scripts/chart-script.service';
import type { WorkspaceScript } from '../../workspace/workspace-state';
import type { ChartScriptRun } from './chart-analysis-page.component';
import type { PendingScript } from './chart-script-engine';

/** A layout definition can be accepted before it has a calculation on this series. */
interface WaitingDefinition {
  workspace: WorkspaceScript;
  reader?: string;
  item?: ChartScriptItem;
  refresh?: boolean;
  proposal?: ChartScriptItem;
}

export interface MainScript {
  readonly attachment: number;
  readonly key: string;
  readonly run?: ChartScriptRun;
  readonly definition?: WaitingDefinition;
  readonly pending?: PendingScript;
  /** The proposal is an editor request, never a second accepted script. */
  readonly target?: number;
}

function create(key: string): MainScript {
  return { key, attachment: nextScriptAttachment() };
}

function sameRows<T>(a: T[], b: T[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** One ordered list for the page, script engine, replay, Settings and Undo.
 * A pending addition has no workspace entry until it succeeds. A restored
 * entry keeps its accepted definition while an Update is being tried.
 */
export class MainScriptAttachments {
  private readonly entries = signal<readonly MainScript[]>([]);
  readonly rows = this.entries.asReadonly();
  private readonly results = computed(
    () => this.rows().flatMap((row) => (row.run ? [row.run] : [])),
    { equal: sameRows },
  );
  // Invalidate presentation when the saved-source status changes without
  // replacing a result. Pending-only transitions preserve the result array.
  private readonly presentation = signal(0);
  readonly runs = computed(() => {
    this.presentation();
    return [...this.results()];
  });
  invalidate(): void {
    this.presentation.update((n) => n + 1);
  }
  get waitingReader(): string | undefined {
    return this.rows().find(
      (row) =>
        row.definition &&
        !row.pending &&
        !this.rows().some((edit) => edit.pending?.update?.replaces === row.key),
    )?.definition?.reader;
  }
  readonly restoring = computed(
    () => this.rows().flatMap((row) => (row.definition ? [row.definition.workspace] : [])),
    { equal: sameRows },
  );
  readonly pending = computed<ReadonlyMap<string, PendingScript>>(() => {
    const map = new Map<string, PendingScript>();
    for (const row of this.rows()) if (row.pending) map.set(row.key, row.pending);
    return map;
  });
  readonly updates = computed<ReadonlyMap<string, string>>(() => {
    const map = new Map<string, string>();
    for (const row of this.rows()) {
      if (row.target === undefined) continue;
      const target = this.rows().find((r) => r.attachment === row.target);
      if (target && row.key !== target.key) map.set(target.key, row.key);
    }
    return map;
  });

  find(key: string): MainScript | undefined {
    return this.rows().find((r) => r.key === key);
  }
  definition(w: WorkspaceScript): WaitingDefinition | undefined {
    const current = this.find(w.key)?.definition;
    return current?.workspace === w ? current : undefined;
  }

  /** Reconcile an ordered result set while retaining first runs and their definitions.
   * A successful editor replacement gets a fresh number even for a same-key Update. */
  setRuns(runs: ChartScriptRun[], replacement?: { from: string; to: string }): void {
    this.entries.update((rows) => {
      const replaced = replacement?.from === replacement?.to ? replacement?.from : undefined;
      const byKey = new Map(rows.map((row) => [row.key, row]));
      const live = runs.map((run) => {
        const key = run.item.key;
        const prior = byKey.get(key);
        byKey.delete(key);
        if (prior?.run === run && key !== replaced) return prior;
        const { attachment } = prior && key !== replaced ? prior : create(key);
        return { key, attachment, run };
      });
      const next = [...live, ...[...byKey.values()].filter((row) => !row.run)];
      // A staged definition already has its place in the layout. The
      // order in which the requests complete cannot move its neighbours.
      if (!rows.some((row) => row.definition)) return next;
      const surviving = new Map(next.map((row) => [row.key, row]));
      const ordered: MainScript[] = [];
      for (const row of rows) {
        // The incoming key may already have its own pending slot.
        if (replacement && row.key === replacement.to && replacement.from !== replacement.to)
          continue;
        const key = row.key === replacement?.from ? replacement.to : row.key;
        const current = surviving.get(key);
        if (current) {
          ordered.push(current);
          surviving.delete(key);
        }
      }
      return [...ordered, ...surviving.values()];
    });
  }

  updateRuns(change: (runs: ChartScriptRun[]) => ChartScriptRun[]): void {
    this.setRuns(change(this.runs()));
  }

  /** Start a new layout with fresh identities, or suspend the current one
   * in place when candles are unavailable. */
  restore(scripts: WorkspaceScript[], reader?: string, keep = false): void {
    this.entries.update((rows) =>
      scripts.map((workspace) => {
        const key = workspace.key;
        const previous = keep ? rows.find((r) => r.key === key) : undefined;
        const old = previous?.definition;
        const item = old?.item ?? previous?.run?.item;
        return {
          key,
          attachment: previous?.attachment ?? nextScriptAttachment(),
          definition: {
            ...old,
            workspace,
            reader,
            item,
          },
        };
      }),
    );
  }

  stage(
    workspace: WorkspaceScript,
    reader?: string,
    item?: ChartScriptItem,
    newAttachment = false,
  ): WaitingDefinition {
    const key = workspace.key;
    const prior = newAttachment ? undefined : this.find(key);
    const definition: WaitingDefinition = {
      ...prior?.definition,
      workspace,
      reader,
      item: item ?? prior?.definition?.item,
    };
    const entry = { key, attachment: prior?.attachment ?? nextScriptAttachment(), definition };
    this.put(entry);
    return definition;
  }

  private put(next: MainScript): void {
    this.entries.update((rows) =>
      rows.some((r) => r.key === next.key)
        ? rows.map((r) => (r.key === next.key ? next : r))
        : [...rows, next],
    );
  }

  request(pending: PendingScript, replaces?: string | null): void {
    const key = pending.item.key;
    const row = this.find(key) ?? create(key);
    const target = replaces ? this.find(replaces)?.attachment : undefined;
    this.put({ ...row, pending, target });
  }

  clearTarget(key: string): void {
    const id = this.find(key)?.attachment;
    if (!this.rows().some((r) => r.target !== undefined && (r.key === key || r.target === id)))
      return;
    this.entries.update((rows) =>
      rows.map((row) =>
        row.target !== undefined && (row.key === key || row.target === id)
          ? { ...row, target: undefined }
          : row,
      ),
    );
  }

  clearPending(key?: string, keep?: ReadonlySet<string>): void {
    this.entries.update((rows) =>
      rows.flatMap((row) => {
        if (!row.pending || keep?.has(row.key) || (key !== undefined && key !== row.key))
          return [row];
        return row.run || row.definition ? [{ ...row, pending: undefined, target: undefined }] : [];
      }),
    );
  }

  remove(key: string): void {
    this.entries.update((rows) => rows.filter((row) => row.key !== key));
  }
}
