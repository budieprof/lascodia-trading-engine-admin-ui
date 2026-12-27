import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  untracked,
} from '@angular/core';
import type { Subscription } from 'rxjs';

import { ScriptDiffComponent } from '@features/scripting/shared/script-diff.component';
import { formatBarTime } from '@shared/pine-chart/core/format';
import type { ChartScriptResult } from '../chart-script.model';
import {
  compareRuns,
  compareSides,
  revisionLabel,
  type RevisionReader,
  type RevisionSide,
  type RunComparison,
  type ScriptRevision,
} from './revision-compare';

/** The "on the chart now" side's id in the pickers. */
export const CURRENT = 'current';

type SideState =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; side: RevisionSide };

/**
 * C25: two revisions of the script on the chart compared in their own pane — the source line by line (the shared
 * `app-script-diff`), the input overrides and the name, then what their runs drew differently when the page holds a
 * run of both. Reads the engine's version history through a {@link RevisionReader} (GETs only); restores nothing,
 * runs nothing, writes nothing.
 */
@Component({
  selector: 'app-pine-revision-compare',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScriptDiffComponent],
  template: `
    <section class="rc" aria-label="Compare revisions">
      <header class="rc__bar">
        <label>
          Before
          <select
            aria-label="Before"
            [value]="beforeId()"
            (change)="pick('before', $any($event.target).value)"
          >
            @for (o of options(); track o.id) {
              <option [value]="o.id" [selected]="o.id === beforeId()">{{ o.label }}</option>
            }
          </select>
        </label>
        <label>
          After
          <select
            aria-label="After"
            [value]="afterId()"
            (change)="pick('after', $any($event.target).value)"
          >
            @for (o of options(); track o.id) {
              <option [value]="o.id" [selected]="o.id === afterId()">{{ o.label }}</option>
            }
          </select>
        </label>
        <span class="muted" role="status">{{ listNote() }}</span>
      </header>

      @if (!reader()) {
        <p class="muted">{{ noHistoryText() }}</p>
      }

      @if (pair(); as p) {
        <p class="rc__summary">{{ summary() }}</p>
        @if (p.before.source !== null && p.after.source !== null) {
          <app-script-diff
            [before]="p.before.source"
            [after]="p.after.source"
            [beforeLabel]="p.before.label"
            [afterLabel]="p.after.label"
            [beforeInputs]="p.before.inputs ?? {}"
            [afterInputs]="p.after.inputs ?? {}"
            [beforeName]="p.before.name"
            [afterName]="p.after.name"
            maxHeight="320px"
          />
        }

        <h4 class="rc__h">Outputs</h4>
        @switch (runs().state) {
          @case ('compared') {
            @if (compared(); as c) {
              <p class="muted">Compared on the {{ c.commonBars }} bars both runs hold.</p>
              <table class="rc__table">
                <tbody>
                  @for (d of c.plots; track d.title) {
                    <tr>
                      <td>{{ d.title }}</td>
                      <td>
                        @if (d.differing === 0) {
                          same on every bar
                        } @else {
                          differs on {{ d.differing }} of {{ d.common }} bars, first
                          {{ time(d.firstMs!) }} {{ timezone() }}
                        }
                      </td>
                    </tr>
                  }
                  @for (t of c.onlyBefore; track t) {
                    <tr>
                      <td>{{ t }}</td>
                      <td class="muted">only in {{ p.before.label }}</td>
                    </tr>
                  }
                  @for (t of c.onlyAfter; track t) {
                    <tr>
                      <td>{{ t }}</td>
                      <td class="muted">only in {{ p.after.label }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              @if (c.metrics.length) {
                <table class="rc__table">
                  <tbody>
                    @for (m of c.metrics; track m.label) {
                      <tr>
                        <td>{{ m.label }}</td>
                        <td class="mono">{{ num(m.before) }}</td>
                        <td class="mono">{{ num(m.after) }}</td>
                        <td class="mono">
                          {{
                            m.delta === null
                              ? 'not reported'
                              : (m.delta > 0 ? '+' : '') + num(m.delta)
                          }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            }
          }
          @default {
            <p class="muted">{{ runsReason() }}</p>
          }
        }
      } @else if (sideNote(); as n) {
        <p [class]="n.error ? 'err' : 'muted'">{{ n.text }}</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-height: 0;
      overflow: auto;
    }
    .rc {
      padding: 6px 10px;
      font-size: 12px;
    }
    .rc__bar {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      margin-bottom: 6px;
    }
    .rc__bar label {
      display: flex;
      gap: 4px;
      align-items: center;
    }
    .rc__summary {
      margin: 4px 0;
    }
    .rc__h {
      margin: 10px 0 4px;
      font-size: 12px;
    }
    .rc__table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 6px;
    }
    .rc__table td {
      padding: 2px 6px 2px 0;
      border-bottom: 1px solid var(--border);
    }
    .mono {
      font-family: var(--font-mono, monospace);
    }
    .muted {
      color: var(--text-muted);
    }
    .err {
      color: var(--loss, #d70015);
    }
  `,
})
export class RevisionComparePaneComponent {
  /** The script's history (`chartScriptRevisionReader` / `strategyRevisionReader`); null: it has none. */
  readonly reader = input<RevisionReader | null>(null);
  /** The script as it is on the chart now, with the chart's run; null: nothing on the chart. */
  readonly current = input<RevisionSide | null>(null);
  /** Runs of stored revisions the page made (by version id); the engine stores none. */
  readonly revisionRuns = input<ReadonlyMap<number, ChartScriptResult>>(new Map());
  readonly timezone = input('UTC');
  readonly noHistoryText = input(
    'This script has no stored history: only a saved script or an engine strategy keeps versions.',
  );

  // Invalidate cached data as soon as the input changes. The load effect
  // may not have unsubscribed the previous reader yet when a reply arrives.
  private perReader<T>(initial: T) {
    return linkedSignal({ source: this.reader, computation: () => initial });
  }

  protected readonly revisions = this.perReader<ScriptRevision[] | null>(null);
  protected readonly listError = this.perReader<string | null>(null);
  protected readonly beforeId = this.perReader<string>(CURRENT);
  protected readonly afterId = this.perReader<string>(CURRENT);
  private readonly sides = this.perReader<ReadonlyMap<string, SideState>>(new Map());

  private listSub: Subscription | null = null;
  private readonly sideSubs = new Map<string, Subscription>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.reset());
    effect(() => {
      const reader = this.reader();
      untracked(() => this.load(reader));
    });
  }

  protected readonly options = computed(() => {
    const out: { id: string; label: string }[] = [];
    if (this.current()) out.push({ id: CURRENT, label: 'On the chart now' });
    for (const r of this.revisions() ?? [])
      out.push({
        id: String(r.versionId),
        label: `${revisionLabel(r)} · ${r.action}${r.at ? ' · ' + this.iso(r.at) : ''}`,
      });
    return out;
  });

  protected readonly listNote = computed(() => {
    if (!this.reader()) return '';
    if (this.listError()) return `History not loaded: ${this.listError()}`;
    const list = this.revisions();
    if (list === null) return 'Loading the history…';
    return list.length
      ? `${list.length} stored version${list.length === 1 ? '' : 's'}`
      : 'No stored versions yet.';
  });

  private sideOf(id: string): SideState | null {
    if (id === CURRENT) {
      const c = this.current();
      return c ? { state: 'ready', side: c } : null;
    }
    const s = this.sides().get(id);
    if (!s) return null;
    if (s.state !== 'ready') return s;
    const run = this.revisionRuns().get(Number(id));
    return run ? { state: 'ready', side: { ...s.side, result: run } } : s;
  }

  protected readonly pair = computed(() => {
    const b = this.sideOf(this.beforeId());
    const a = this.sideOf(this.afterId());
    return b?.state === 'ready' && a?.state === 'ready' ? { before: b.side, after: a.side } : null;
  });

  protected readonly sideNote = computed((): { text: string; error: boolean } | null => {
    for (const id of [this.beforeId(), this.afterId()]) {
      const s = this.sideOf(id);
      if (s?.state === 'error') return { text: `Version not loaded: ${s.message}`, error: true };
      if (s?.state === 'loading') return { text: 'Loading the version…', error: false };
    }
    if (!this.current() && !this.revisions()?.length) return null;
    return { text: 'Pick two versions to compare.', error: false };
  });

  protected readonly summary = computed(() => {
    const p = this.pair();
    if (!p) return '';
    if (this.beforeId() === this.afterId()) return 'The same version is picked on both sides.';
    return compareSides(p.before, p.after).summary;
  });

  protected readonly runs = computed<RunComparison>(() => {
    const p = this.pair();
    return p ? compareRuns(p.before.result, p.after.result) : { state: 'missing', reason: '' };
  });

  protected readonly compared = computed(() => {
    const r = this.runs();
    return r.state === 'compared' ? r : null;
  });

  protected readonly runsReason = computed(() => {
    const r = this.runs();
    return r.state === 'compared' ? '' : r.reason;
  });

  protected pick(which: 'before' | 'after', id: string): void {
    (which === 'before' ? this.beforeId : this.afterId).set(id);
    this.ensure(id);
  }

  protected time(ms: number): string {
    return formatBarTime(ms, this.timezone());
  }

  protected iso(at: string): string {
    const ms = Date.parse(at);
    return Number.isFinite(ms) ? `${formatBarTime(ms, this.timezone())} ${this.timezone()}` : at;
  }

  protected num(v: number | null): string {
    return v === null ? 'not reported' : String(Math.round(v * 100) / 100);
  }

  private load(reader: RevisionReader | null): void {
    this.reset();
    if (!reader) return;
    this.listSub = reader.list().subscribe({
      next: (list) => {
        if (reader !== this.reader()) return;
        this.revisions.set(list);
        // Default: the newest stored version that is not the current state, against the chart now.
        const before = list.find((r) => !r.isCurrent) ?? list[0];
        if (before) this.pick('before', String(before.versionId));
        if (!this.current() && list.length) {
          const after = list.find((r) => r !== before) ?? before;
          this.pick('after', String(after.versionId));
        }
      },
      error: (e: unknown) => {
        if (reader !== this.reader()) return;
        this.revisions.set([]);
        this.listError.set(e instanceof Error ? e.message : 'The history could not be loaded.');
      },
    });
  }

  private ensure(id: string): void {
    const reader = this.reader();
    if (id === CURRENT || !reader || this.sides().has(id)) return;
    const rev = this.revisions()?.find((r) => String(r.versionId) === id);
    if (!rev) return;
    this.setSide(reader, id, { state: 'loading' });
    this.sideSubs.set(
      id,
      reader.side(rev).subscribe({
        next: (side) => this.setSide(reader, id, { state: 'ready', side }),
        error: (e: unknown) =>
          this.setSide(reader, id, {
            state: 'error',
            message: e instanceof Error ? e.message : 'The version could not be loaded.',
          }),
      }),
    );
  }

  private setSide(reader: RevisionReader, id: string, s: SideState): void {
    if (reader !== this.reader()) return;
    const next = new Map(this.sides());
    next.set(id, s);
    this.sides.set(next);
  }

  private reset(): void {
    this.listSub?.unsubscribe();
    this.listSub = null;
    for (const s of this.sideSubs.values()) s.unsubscribe();
    this.sideSubs.clear();
  }
}
