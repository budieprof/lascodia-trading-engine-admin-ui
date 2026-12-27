import { computed, signal } from '@angular/core';
import { nextScriptAttachment, type ScriptState } from '../../scripts/script-attachment';
import type { ChartScriptItem } from '../../scripts/chart-script.service';
import type { ChartScriptResult, ScriptBasis } from '../../scripts/chart-script.model';
import type { SeriesId } from '../../scripts/live-bar';
import type { ScriptFailure } from '../../scripts/script-run-state';
import type { WorkspaceScript } from '../../workspace/workspace-state';
import type { ChartScriptRun } from './chart-analysis-page.component';
import type { PendingScript } from './chart-script-engine';

/** A layout definition can be accepted before it has a calculation on this series. */
interface WaitingDefinition {
  readonly workspace: WorkspaceScript;
  readonly reader?: string;
  readonly item?: ChartScriptItem;
  readonly refresh?: boolean;
  readonly proposal?: ChartScriptItem;
}

/** The verified revision can still be calculating while an older result is on screen. */
export interface SavedCalculation {
  readonly item: ChartScriptItem;
  readonly series: SeriesId | null;
  readonly basis: ScriptBasis;
  readonly until: number | null | undefined;
}

type Retry =
  | { readonly kind: 'read'; readonly confirm?: ChartScriptRun }
  | { readonly kind: 'calculate'; readonly request: SavedCalculation };

interface FirstClose {
  readonly replace: boolean;
  /** A first run already has a pending definition. A changed proposal
   * for an accepted row must leave its current definition intact. */
  readonly proposal?: Pick<PendingScript, 'item' | 'values' | 'reader'>;
}

export interface MainScript {
  readonly state: ScriptState;
  readonly attachment: number;
  readonly key: string;
  readonly run?: ChartScriptRun;
  /** The last accepted window stays visible for a history-only entitlement refusal. */
  readonly held?: ChartScriptRun;
  readonly definition?: WaitingDefinition;
  readonly pending?: PendingScript;
  readonly failure?: ScriptFailure;
  readonly close?: FirstClose;
  readonly retry?: Retry;
  /** The notification this occurrence is waiting for. A recovery takes
   * over its answer by clearing this version, without cancelling a pane. */
  readonly requestedVersion?: number;
  /** A saved result invalidated for sharing can still be shown locally under its original grant. */
  readonly withheld?: { grant?: object };
  /** The proposal is an editor request, never a second accepted script. */
  readonly target?: number;
}

function create(key: string): MainScript {
  return { key, attachment: nextScriptAttachment(), state: 'current' };
}

function settled(row: MainScript): MainScript['state'] {
  if (row.failure && !row.close) return 'failed';
  if (row.retry?.kind === 'read' || (row.definition && !row.pending)) return 'reading';
  if (row.pending || row.close || row.retry) return 'calculating';
  return row.requestedVersion !== undefined ? 'reading' : 'current';
}

function sameMap<T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): boolean {
  if (a.size !== b.size) return false;
  const order = b.keys();
  for (const [key, value] of a)
    if (order.next().value !== key || b.get(key) !== value) return false;
  return true;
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
  /** Recheck the live rows after the candle and replay restoration has rendered. */
  readonly restoredSeries = signal(0);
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
  readonly pending = computed<ReadonlyMap<string, PendingScript>>(
    () => {
      const map = new Map<string, PendingScript>();
      for (const row of this.rows()) if (row.pending) map.set(row.key, row.pending);
      return map;
    },
    { equal: sameMap },
  );
  readonly updates = computed<ReadonlyMap<string, string>>(
    () => {
      const map = new Map<string, string>();
      for (const row of this.rows()) {
        if (row.target === undefined) continue;
        const target = this.rows().find((r) => r.attachment === row.target);
        if (target && row.key !== target.key) map.set(target.key, row.key);
      }
      return map;
    },
    { equal: sameMap },
  );

  readonly failures = computed<ReadonlyMap<string, ScriptFailure>>(
    () => {
      const map = new Map<string, ScriptFailure>();
      for (const row of this.rows()) if (row.failure) map.set(row.key, row.failure);
      return map;
    },
    { equal: sameMap },
  );
  readonly held = computed(() => this.rows().flatMap((row) => (row.held ? [row.held] : [])), {
    equal: sameRows,
  });

  updateDefinition(
    workspace: WorkspaceScript,
    patch: Partial<Omit<WaitingDefinition, 'workspace'>>,
  ): void {
    const row = this.find(workspace.key);
    if (!row?.definition || row.definition.workspace !== workspace) return;
    this.put({ ...row, definition: { ...row.definition, ...patch } });
  }

  updateWaitingDisplay(workspace: WorkspaceScript, display: WorkspaceScript['display']): void {
    const row = this.find(workspace.key);
    if (!row?.definition || row.definition.workspace !== workspace) return;
    if (JSON.stringify(workspace.display ?? {}) === JSON.stringify(display ?? {})) return;
    this.put({
      ...row,
      definition: { ...row.definition, workspace: { ...workspace, display } },
    });
  }

  hold(runs: ChartScriptRun[]): void {
    if (!runs.length && !this.held().length) return;
    this.entries.update((rows) =>
      rows.map((row) => {
        const held =
          row.definition &&
          runs.find((r) => r.item.key === row.key && r.reader === row.definition?.reader);
        return held === row.held ? row : { ...row, held };
      }),
    );
  }

  /** Retries belong to the current occurrence, including a restored first calculation. */
  retry(item: ChartScriptItem | undefined): Retry | undefined {
    if (!item) return;
    const row = this.find(item.key);
    return (row?.run ?? row?.pending)?.item === item ? row?.retry : undefined;
  }

  owner(item: ChartScriptItem): string | null | undefined {
    const row = this.find(item.key);
    const current = row?.run ?? row?.pending;
    return current?.item === item ? current.reader : undefined;
  }

  calculation(item: ChartScriptItem): SavedCalculation | undefined {
    const retry = this.retry(item);
    return retry?.kind === 'calculate' ? retry.request : undefined;
  }

  get hasRetries(): boolean {
    return this.rows().some((row) => row.retry);
  }

  awaitSave(key: string, version: number): void {
    const row = this.find(key);
    if (!row) return;
    const state = row.state === 'current' ? 'reading' : row.state;
    this.put({ ...row, state, requestedVersion: version });
  }

  finishSave(key: string, version: number): void {
    const row = this.find(key);
    if (row?.requestedVersion !== version) return;
    const next = { ...row, requestedVersion: undefined };
    this.put({ ...next, state: row.state === 'reading' ? settled(next) : row.state });
  }

  read(item: ChartScriptItem, confirm?: ChartScriptRun): void {
    const row = this.find(item.key);
    if (!row || (row.run ?? row.pending)?.item !== item) return;
    this.put({
      ...row,
      state: 'reading',
      retry: { kind: 'read', confirm },
      requestedVersion: undefined,
      failure: undefined,
      close: undefined,
    });
  }

  calculate(item: ChartScriptItem, request: SavedCalculation): void {
    const row = this.find(item.key);
    if (!row || (row.run ?? row.pending)?.item !== item) return;
    this.put({ ...row, state: 'calculating', retry: { kind: 'calculate', request } });
  }

  finishRetry(item: ChartScriptItem): void {
    const row = this.find(item.key);
    if (!row || !this.retry(item)) return;
    const next = { ...row, retry: undefined };
    this.put({ ...next, state: settled(next) });
  }

  withhold(key: string, result: ChartScriptResult, grant?: object): void {
    const row = this.find(key);
    if (!row?.run || row.run.result !== result) return;
    if (row.withheld && (!grant || grant === row.withheld.grant)) return;
    this.put({ ...row, withheld: { grant } });
  }

  confirm(key: string, result: ChartScriptResult): void {
    const row = this.find(key);
    if (row?.withheld && row.run?.result === result) this.put({ ...row, withheld: undefined });
  }

  withheld(key: string, result: ChartScriptResult) {
    const row = this.find(key);
    return row?.run?.result === result ? row?.withheld : undefined;
  }

  begin(key: string): void {
    const row = this.find(key);
    if (row && row.state !== 'calculating') this.put({ ...row, state: 'calculating' });
  }

  settle(key: string): void {
    const row = this.find(key);
    if (row?.state === 'calculating' && settled(row) !== row.state)
      this.put({ ...row, state: settled(row) });
  }

  fail(key: string, failure: ScriptFailure, close?: FirstClose): void {
    const row = this.find(key);
    if (row) this.put({ ...row, state: close ? 'calculating' : 'failed', failure, close });
  }

  clearFailure(key: string): void {
    const row = this.find(key);
    if (!row?.failure) return;
    const next = { ...row, failure: undefined, close: undefined };
    this.put({ ...next, state: settled(next) });
  }

  clearFailures(keep?: ReadonlySet<string>): void {
    for (const row of this.rows()) if (row.close || !keep?.has(row.key)) this.clearFailure(row.key);
  }

  find(key: string): MainScript | undefined {
    return this.rows().find((r) => r.key === key);
  }
  definition(w: WorkspaceScript): WaitingDefinition | undefined {
    const current = this.find(w.key)?.definition;
    return current?.workspace === w ? current : undefined;
  }

  /** Only a successful calculation can replace a definition. Restoring
   * a matching result from Focus never changes the attachment number. */
  land(runs: ChartScriptRun[], item: ChartScriptItem, replaced?: string): void {
    const prior = this.find(item.key);
    const expected =
      prior?.retry?.kind === 'calculate'
        ? prior.retry.request.item
        : (prior?.run ?? prior?.pending)?.item;
    // A manual replacement under the same key cannot inherit a pending
    // notification intended for the superseded proposal.
    if (prior?.requestedVersion !== undefined && expected !== item) replaced ??= item.key;
    this.setRuns(runs, replaced ? { from: replaced, to: item.key } : undefined);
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
        // A newer save can still be reading when a calculation lands.
        const { attachment, requestedVersion, retry, withheld, failure, close } =
          prior && key !== replaced ? prior : create(key);
        const current: MainScript = { key, attachment, run, state: 'current' };
        // A live run can predate the verification of this occurrence.
        // Only the verified proposal's own landing ends its retry. The
        // engine already checked the attachment and scheduler ticket.
        if (retry && (retry.kind === 'read' || retry.request.item !== run.item)) {
          const waiting = {
            ...current,
            requestedVersion,
            retry,
            withheld: withheld ?? {},
            failure,
            close,
          };
          return { ...waiting, state: settled(waiting) };
        }
        return requestedVersion === undefined
          ? current
          : { ...current, state: 'reading' as const, requestedVersion };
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
    // Settings and incremental frames update a result in place. Neither
    // completes a pending save nor clears a failure or a replay wait.
    const runs = new Map(change(this.runs()).map((run) => [run.item.key, run]));
    this.entries.update((rows) =>
      rows.map((row) => {
        const run = runs.get(row.key);
        return row.run && run && run !== row.run ? { ...row, run } : row;
      }),
    );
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
          state: 'reading' as const,
          attachment: previous?.attachment ?? nextScriptAttachment(),
          definition: {
            ...old,
            ...(previous?.retry || previous?.requestedVersion !== undefined
              ? { refresh: true }
              : {}),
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
    const entry: MainScript = {
      key,
      state: 'reading',
      attachment: prior?.attachment ?? nextScriptAttachment(),
      definition,
      held: prior?.held,
    };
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
    this.put({
      ...row,
      state: row.retry?.kind === 'read' ? 'reading' : 'calculating',
      pending,
      target,
    });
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
        if (!row.run && !row.definition) return [];
        const next = { ...row, pending: undefined, target: undefined };
        return [{ ...next, state: settled(next) }];
      }),
    );
  }

  remove(key: string): void {
    this.entries.update((rows) => rows.filter((row) => row.key !== key));
  }
}
